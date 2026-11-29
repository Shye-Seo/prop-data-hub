import pg from 'pg';
import { RADAR_SIGUNGU, SOURCE_CATALOG, SAMPLE_COMPLEXES, SAMPLE_END_MONTH, SAMPLE_REGIONS } from '@prop/shared';
import { HttpClient } from './http';
import { TokenBucketLimiter } from './rate-limiter';
import { MemorySink, type IngestionSink } from './sink';
import { PgSink } from './db/pg-sink';
import {
  runEcosIngestion,
  runMolitIngestion,
  runMolitRentIngestion,
  retryMolitDeadLetter,
  retryMolitRentDeadLetter,
  type PipelineDeps,
} from './pipeline';
import { createFixtureTransport } from './fixtures/transport';
import { createLiveFixtureTransport } from './fixtures/live-transport';
import { naverLandAdapter } from './sources/naver-land';
import { daangnRealestateAdapter } from './sources/daangn-realestate';
import { SAMPLE_LIVE_TARGETS, runLiveListingIngestion } from './live/ingest';
import type { LiveListingTarget } from './sources/live';

/**
 * 수집 워커 CLI.
 *
 *   pnpm --filter @prop/collector once                 # 로컬 시뮬레이션(샘플 데이터, 키 불필요)
 *   pnpm --filter @prop/collector once -- --live       # 실제 공공데이터 API 호출(키 필요)
 *   pnpm --filter @prop/collector once -- --rent      # 전월세 실거래도 함께 수집(전세가율 원천)
 *   pnpm --filter @prop/collector once -- --live-listings  # 실시간 호가 수집(네이버·당근) + 인하 감지
 *   pnpm --filter @prop/collector once -- --retry-dlq  # 시뮬레이션에서 실패한 건 재시도
 *
 * 환경변수는 .env.example을 참고한다.
 */
interface CliOptions {
  live: boolean;
  retryDlq: boolean;
  months: number;
  lawdCds: string[];
  json: boolean;
  /** 전월세 수집도 함께 실행한다. 전세가율 화면은 이 결과를 읽는다. */
  rent: boolean;
  /** 실시간 호가(네이버·당근) 수집도 실행한다. */
  liveListings: boolean;
}

function parseArgs(argv: string[]): CliOptions {
  const getValue = (flag: string): string | undefined => {
    const index = argv.findIndex((arg) => arg === flag || arg.startsWith(`${flag}=`));
    if (index === -1) return undefined;
    const arg = argv[index]!;
    return arg.includes('=') ? arg.split('=').slice(1).join('=') : argv[index + 1];
  };

  return {
    live: argv.includes('--live'),
    retryDlq: argv.includes('--retry-dlq'),
    months: Number(getValue('--months') ?? 6),
    // 기본값은 레이더 대상 6개 구다. --lawdCd=26230,26290 처럼 좁혀 실행할 수 있다.
    lawdCds: (getValue('--lawdCd') ?? RADAR_SIGUNGU.map((row) => row.lawdCd).join(',')).split(',').map((value) => value.trim()),
    json: argv.includes('--json'),
    rent: argv.includes('--rent'),
    liveListings: argv.includes('--live-listings'),
  };
}

/**
 * 실서비스 대상 매핑. 네이버 단지번호와 당근 동네 id는 사이트에서만 쓰는 값이라
 * 단지 마스터(complexId)와 짝을 지어 환경변수로 넘긴다.
 *   NAVER_COMPLEX_TARGETS="111601,26290,2629010900,문현동,MOLIT-26290-001,문현베스티움;..."
 *   DAANGN_REGION_TARGETS="1168,26290,2629010600,대연동,,대연동"
 */
function parseLiveTargets(value: string | undefined, sourceId: LiveListingTarget['sourceId']): LiveListingTarget[] {
  if (!value) return [];
  return value
    .split(';')
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry) => {
      const [targetId, lawdCd, legalDongCode, dong, complexId, complexName] = entry.split(',').map((part) => part.trim());
      return {
        sourceId,
        targetId: targetId ?? '',
        lawdCd: lawdCd || undefined,
        legalDongCode: legalDongCode || null,
        dong: dong || undefined,
        complexId: complexId || null,
        complexName: complexName || null,
        pages: 1,
      };
    })
    .filter((target) => target.targetId.length > 0);
}

async function resolveSink(): Promise<{ sink: IngestionSink; close: () => Promise<void> }> {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    return { sink: new MemorySink(), close: async () => {} };
  }
  const pool = new pg.Pool({ connectionString: databaseUrl, max: 4 });
  return {
    sink: new PgSink({
      query: async <T = Record<string, unknown>>(sql: string, params?: unknown[]) => {
        const result = await pool.query(sql, params as unknown[]);
        return { rows: result.rows as T[] };
      },
    }),
    close: async () => {
      await pool.end();
    },
  };
}

async function main(): Promise<void> {
  const options = parseArgs(process.argv.slice(2));
  const { sink, close } = await resolveSink();
  const logger = options.json ? undefined : (message: string) => console.log(message);

  const molitSource = SOURCE_CATALOG.find((source) => source.sourceId === 'molit_apt_trade')!;
  const molitRentSource = SOURCE_CATALOG.find((source) => source.sourceId === 'molit_apt_rent')!;
  const ecosSource = SOURCE_CATALOG.find((source) => source.sourceId === 'ecos_rates')!;
  const fixture = createFixtureTransport({
    hardFailures: options.live ? [] : [{ lawdCd: '26350', dealMonth: '2026-08' }],
    transientFailures: options.live ? [] : [{ lawdCd: '26290', dealMonth: '2026-09' }],
  });

  if (options.retryDlq && !(sink instanceof MemorySink)) {
    console.log('DLQ 재시도는 DB 적재 건에 대해 운영 잡(EventBridge + 워커)에서 처리합니다. CLI는 시뮬레이션(메모리) 모드만 지원합니다.');
  }

  const http = new HttpClient({
    fetchImpl: options.live ? fetch : fixture.fetch,
    beforeRequest: () => limiter.acquire(),
    retry: { maxAttempts: 4, baseDelayMs: options.live ? 500 : 0, maxDelayMs: 8_000, jitterRatio: 0.2 },
  });
  const limiter = new TokenBucketLimiter({
    ratePerSecond: Number(process.env.MOLIT_REQUESTS_PER_SECOND ?? 5),
  });

  const deps: PipelineDeps = { sink, http, logger };

  const liveFixture = createLiveFixtureTransport();
  const liveHttp = new HttpClient({
    fetchImpl: options.live ? fetch : liveFixture.fetch,
    beforeRequest: () => liveLimiter.acquire(),
    retry: { maxAttempts: 3, baseDelayMs: options.live ? 1_500 : 0, maxDelayMs: 20_000, jitterRatio: 0.3 },
  });
  const liveLimiter = new TokenBucketLimiter({
    // 단지·동네 순차 호출 + 페이지 사이 지터. 사이트 차단을 피하려고 초당 1회 이하로 묶는다.
    ratePerSecond: Number(process.env.LIVE_LISTINGS_REQUESTS_PER_SECOND ?? 0.8),
  });

  const molitResult = await runMolitIngestion(
    {
      endpoint: options.live ? molitSource.endpoint : 'https://apis.data.go.kr/1613000/RTMSDataSvcAptTradeDev/getRTMSDataSvcAptTradeDev',
      serviceKey: options.live ? requireEnv('MOLIT_SERVICE_KEY') : 'fixture-key',
      regions: SAMPLE_REGIONS,
      lawdCds: options.lawdCds,
      endMonth: SAMPLE_END_MONTH,
      months: options.months,
      jobType: 'incremental',
      triggeredBy: options.live ? 'cli:live' : 'cli:fixture',
      numOfRows: 100,
      maxPages: 20,
    },
    deps,
  );

  const rentResult = options.rent
    ? await runMolitRentIngestion(
        {
          endpoint: options.live ? molitRentSource.endpoint : 'https://apis.data.go.kr/1613000/RTMSDataSvcAptRent/getRTMSDataSvcAptRent',
          serviceKey: options.live ? requireEnv('MOLIT_SERVICE_KEY') : 'fixture-key',
          regions: SAMPLE_REGIONS,
          lawdCds: options.lawdCds,
          endMonth: SAMPLE_END_MONTH,
          months: options.months,
          jobType: 'incremental',
          triggeredBy: options.live ? 'cli:live' : 'cli:fixture',
        },
        deps,
      )
    : null;

  const ecosResult = await runEcosIngestion(
    {
      endpoint: options.live ? ecosSource.endpoint : 'https://ecos.bok.or.kr/api',
      apiKey: options.live ? requireEnv('ECOS_API_KEY') : 'fixture-key',
      endMonth: SAMPLE_END_MONTH,
      months: options.months,
      jobType: 'incremental',
      triggeredBy: options.live ? 'cli:live' : 'cli:fixture',
    },
    deps,
  );

  const liveTargets = options.live
    ? [
        ...parseLiveTargets(process.env.NAVER_COMPLEX_TARGETS, 'naver_land'),
        ...parseLiveTargets(process.env.DAANGN_REGION_TARGETS, 'daangn_realestate'),
      ]
    : SAMPLE_LIVE_TARGETS;

  const liveResult = options.liveListings
    ? await runLiveListingIngestion(
        {
          targets: liveTargets,
          adapters: [naverLandAdapter, daangnRealestateAdapter],
          jobType: 'incremental',
          triggeredBy: options.live ? 'cli:live' : 'cli:fixture',
          // 실서비스에서는 페이지 사이 1.2초 + 지터, 시뮬레이션은 대기 없이 돌린다.
          jitterMs: options.live ? 1_200 : 0,
        },
        { sink, http: liveHttp, logger },
      )
    : null;

  let retryResult: Array<{ id: string; resolved: boolean; error?: string }> = [];
  if (options.retryDlq && sink instanceof MemorySink) {
    for (const entry of sink.deadLetters.values()) {
      if (entry.resolvedAt) continue;
      const isRent = entry.sourceId === 'molit_apt_rent';
      const retryDeps = { ...deps, http: new HttpClient({ fetchImpl: createFixtureTransport().fetch }) };
      const result = isRent
        ? await retryMolitRentDeadLetter(
            entry,
            {
              endpoint: 'https://apis.data.go.kr/1613000/RTMSDataSvcAptRent/getRTMSDataSvcAptRent',
              serviceKey: 'fixture-key',
              regions: SAMPLE_REGIONS,
            },
            retryDeps,
          )
        : await retryMolitDeadLetter(
            entry,
            {
              endpoint: 'https://apis.data.go.kr/1613000/RTMSDataSvcAptTradeDev/getRTMSDataSvcAptTradeDev',
              serviceKey: 'fixture-key',
              regions: SAMPLE_REGIONS,
            },
            retryDeps,
          );
      retryResult.push({ id: entry.id, resolved: result.resolved, error: result.error });
    }
  }

  const summary = {
    mode: options.live ? 'live' : 'fixture',
    sink: sink instanceof MemorySink ? 'memory' : 'postgres',
    molit: {
      runId: molitResult.run.runId,
      status: molitResult.run.status,
      tasks: `${molitResult.run.taskSucceeded}/${molitResult.run.taskTotal} succeeded`,
      recordsUpserted: molitResult.run.recordsUpserted,
      recordsSkipped: molitResult.run.recordsSkipped,
      retries: molitResult.run.retryCount,
      errorSummary: molitResult.run.errorSummary,
      dealCount: molitResult.dealCount,
      canceledCount: molitResult.canceledCount,
    },
    rent: rentResult
      ? {
          runId: rentResult.run.runId,
          status: rentResult.run.status,
          tasks: `${rentResult.run.taskSucceeded}/${rentResult.run.taskTotal} succeeded`,
          recordsUpserted: rentResult.run.recordsUpserted,
          recordsSkipped: rentResult.run.recordsSkipped,
          jeonseCount: rentResult.jeonseCount,
          monthlyCount: rentResult.monthlyCount,
        }
      : null,
    ecos: {
      runId: ecosResult.run.runId,
      status: ecosResult.run.status,
      recordsUpserted: ecosResult.run.recordsUpserted,
      retries: ecosResult.run.retryCount,
    },
    liveListings: liveResult
      ? {
          runs: liveResult.runs.map((run) => ({ runId: run.runId, sourceId: run.sourceId, status: run.status, tasks: `${run.taskSucceeded}/${run.taskTotal}` })),
          listings: liveResult.listings.length,
          recordsUpserted: liveResult.recordsUpserted,
          newListings: liveResult.newListings,
          priceCuts: liveResult.priceCuts,
          priceUps: liveResult.priceUps,
          removed: liveResult.removed,
          blockedTargets: liveResult.blockedTargets,
          failures: liveResult.failures,
        }
      : null,
    deadLetters: sink instanceof MemorySink ? [...sink.deadLetters.values()] : 'see /api/v1/pipeline/dlq',
    retryResult,
    sampleComplexes: SAMPLE_COMPLEXES.length,
  };

  if (options.json) {
    console.log(JSON.stringify(summary, null, 2));
  } else {
    console.log('\n=== 수집 파이프라인 결과 ===');
    console.log(`모드: ${summary.mode} · 스토어: ${summary.sink}`);
    console.log(`MOLIT ${summary.molit.runId}: ${summary.molit.status} (${summary.molit.tasks}, ${summary.molit.recordsUpserted}건 반영, 재시도 ${summary.molit.retries})`);
    if (summary.molit.errorSummary) console.log(`실패 요약: ${summary.molit.errorSummary}`);
    if (summary.rent) {
      console.log(
        `MOLIT 전월세 ${summary.rent.runId}: ${summary.rent.status} (${summary.rent.tasks}, ${summary.rent.recordsUpserted}건 반영, 전세 ${summary.rent.jeonseCount}·월세 ${summary.rent.monthlyCount})`,
      );
    }
    console.log(`ECOS ${summary.ecos.runId}: ${summary.ecos.status} (${summary.ecos.recordsUpserted}건 반영)`);
    if (summary.liveListings) {
      const live = summary.liveListings;
      console.log(
        `실시간 호가: 매물 ${live.listings}건 (신규 ${live.newListings}, 인하 ${live.priceCuts}, 인상 ${live.priceUps}, 삭제 ${live.removed}, 차단 ${live.blockedTargets})`,
      );
      for (const run of live.runs) console.log(`  ${run.sourceId} ${run.runId}: ${run.status} (${run.tasks})`);
    }
    console.log(`DLQ: ${Array.isArray(summary.deadLetters) ? summary.deadLetters.length : 'API에서 조회'}건`);
    if (retryResult.length > 0) console.log(`재시도: ${JSON.stringify(retryResult)}`);
  }

  await close();
}

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`${name} 환경변수가 없습니다. .env.example을 참고해 설정하세요.`);
  }
  return value;
}

main().catch((error) => {
  console.error(`수집 실패: ${(error as Error).message}`);
  process.exit(1);
});
