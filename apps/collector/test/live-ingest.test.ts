import { describe, expect, it } from 'vitest';
import { sampleDaangnResponse } from '../src/fixtures/daangn-samples';
import { sampleNaverArticles } from '../src/fixtures/naver-land-samples';
import { MemorySink } from '../src/sink';
import { HttpClient } from '../src/http';
import { SAMPLE_LIVE_TARGETS, runLiveListingIngestion, type LiveIngestionOptions } from '../src/live/ingest';
import { naverLandAdapter } from '../src/sources/naver-land';
import { daangnRealestateAdapter } from '../src/sources/daangn-realestate';

const NOW = '2026-11-29T09:00:00.000Z';

interface MutableFixtureOptions {
  /** 첫 매물 호가를 바꾼다(원). */
  naverFirstPriceWon?: number;
  /** 이 매물번호를 응답에서 뺀다(삭제 재현). */
  omitArticleNo?: string;
  /** 네이버 응답을 429로 고정한다. */
  blockNaver?: boolean;
}

/** 실행 사이에 값을 바꿔 두 번째 수집(인하·삭제)을 재현하는 응답기. */
function createMutableFetch() {
  const options: MutableFixtureOptions = {};
  const fetchImpl: typeof fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const parsed = new URL(url);
    if (parsed.hostname === 'new.land.naver.com') {
      if (options.blockNaver) return new Response('{}', { status: 429 });
      const page = Number(parsed.searchParams.get('page') ?? 1);
      const base = sampleNaverArticles('111601', page);
      let articles = base.articleList;
      if (options.omitArticleNo) articles = articles.filter((row) => row.articleNo !== options.omitArticleNo);
      if (options.naverFirstPriceWon !== undefined) {
        const price = `${Math.floor(options.naverFirstPriceWon / 100_000_000)}억 ${Math.round((options.naverFirstPriceWon % 100_000_000) / 10_000).toLocaleString('en-US')}`;
        articles = articles.map((row) =>
          row.articleNo === '2612345678' ? { ...row, dealOrWarrantPrc: price } : row,
        );
      }
      return new Response(JSON.stringify({ articleList: articles, articleCount: articles.length, page }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }
    if (parsed.hostname === 'realty.daangn.com') {
      const body = JSON.parse(String(init?.body ?? '{}')) as { variables?: { input?: { regionId?: string; page?: number } } };
      return new Response(JSON.stringify(sampleDaangnResponse(body.variables?.input?.regionId ?? '', body.variables?.input?.page ?? 1)), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }
    return new Response('not found', { status: 404 });
  };
  return { fetch: fetchImpl, options };
}

function deps(sink: MemorySink, fetchImpl: typeof fetch, nowIso = NOW) {
  return {
    sink,
    http: new HttpClient({
      fetchImpl,
      sleep: async () => {},
      retry: { maxAttempts: 3, baseDelayMs: 0, maxDelayMs: 0, jitterRatio: 0 },
    }),
    now: () => new Date(nowIso),
  };
}

/** 두 번째 실행은 관측 시각이 달라야 한다(같은 시각이면 이력이 한 번만 남는다). */
const LATER = '2026-11-29T09:10:00.000Z';

const BASE_OPTIONS: LiveIngestionOptions = {
  targets: SAMPLE_LIVE_TARGETS,
  adapters: [naverLandAdapter, daangnRealestateAdapter],
  triggeredBy: 'test',
  jitterMs: 0,
  now: () => new Date(NOW),
};

describe('실시간 호가 수집 실행', () => {
  it('채널별 실행·태스크를 남기고 신규 매물을 적재한다', async () => {
    const sink = new MemorySink();
    const fixture = createMutableFetch();
    const summary = await runLiveListingIngestion({ ...BASE_OPTIONS }, deps(sink, fixture.fetch));

    expect(summary.runs).toHaveLength(2);
    expect(summary.runs.map((run) => run.sourceId).sort()).toEqual(['daangn_realestate', 'naver_land']);
    expect(summary.runs.every((run) => run.status === 'succeeded')).toBe(true);
    expect(summary.tasks).toHaveLength(2);
    expect(summary.listings).toHaveLength(10);
    expect(summary.newListings).toBe(10);
    expect(summary.priceCuts).toBe(0);
    expect(summary.removed).toBe(0);
    expect(summary.recordsUpserted).toBe(10);
    expect(sink.liveListings.size).toBe(10);
    expect(sink.listingObservations.size).toBe(10);
    expect(sink.runs.size).toBe(2);
  });

  it('두 번째 실행에서 내린 호가를 인하로 기록한다', async () => {
    const sink = new MemorySink();
    const fixture = createMutableFetch();
    await runLiveListingIngestion({ ...BASE_OPTIONS }, deps(sink, fixture.fetch));

    // 12억 8,500만원 → 12억 1,000만원(-5.8%)
    fixture.options.naverFirstPriceWon = 1_210_000_000;
    const second = await runLiveListingIngestion(
      { ...BASE_OPTIONS, now: () => new Date(LATER) },
      deps(sink, fixture.fetch, LATER),
    );

    expect(second.priceCuts).toBe(1);
    expect(second.priceUps).toBe(0);
    expect(second.newListings).toBe(0);
    // 첫 실행의 '최초 관측'과 두 번째 실행의 '인하'가 함께 있다. 마지막 관측을 본다.
    const observation = [...sink.listingObservations.values()]
      .filter((row) => row.listingId === 'naver_land:2612345678')
      .at(-1);
    expect(observation?.note).toBe('인하');
    expect(observation?.previousPriceKrw).toBe(1_285_000_000);
    expect(observation?.changePct).toBe(-5.8);

    const stored = sink.liveListings.get('naver_land:2612345678');
    expect(stored?.priceKrw).toBe(1_210_000_000);
    expect(stored?.priceHistory.map((point) => point.priceKrw)).toEqual([1_285_000_000, 1_210_000_000]);
  });

  it('응답에서 사라진 매물은 삭제로 표시하고 이력을 남긴다', async () => {
    const sink = new MemorySink();
    const fixture = createMutableFetch();
    await runLiveListingIngestion({ ...BASE_OPTIONS }, deps(sink, fixture.fetch));

    fixture.options.omitArticleNo = '2612345679';
    const second = await runLiveListingIngestion(
      { ...BASE_OPTIONS, now: () => new Date(LATER) },
      deps(sink, fixture.fetch, LATER),
    );
    expect(second.removed).toBe(1);
    expect(sink.liveListings.get('naver_land:2612345679')?.status).toBe('removed');
    expect(await sink.listLiveListings('naver_land')).toHaveLength(5);
  });

  it('차단된 채널은 실행을 부분 성공으로 남기고 DLQ에 넣지 않는다', async () => {
    const sink = new MemorySink();
    const fixture = createMutableFetch();
    fixture.options.blockNaver = true;
    const summary = await runLiveListingIngestion({ ...BASE_OPTIONS }, deps(sink, fixture.fetch));

    expect(summary.blockedTargets).toBe(1);
    expect(summary.failures[0]).toMatchObject({ sourceId: 'naver_land', blocked: true });
    const naverRun = summary.runs.find((run) => run.sourceId === 'naver_land');
    expect(naverRun?.status).toBe('failed');
    expect(naverRun?.errorSummary).toContain('blocked');
    expect(sink.deadLetters.size).toBe(0);
    const daangnRun = summary.runs.find((run) => run.sourceId === 'daangn_realestate');
    expect(daangnRun?.status).toBe('succeeded');
  });

  it('적재 오류는 태스크 실패와 DLQ로 남긴다', async () => {
    class FlakySink extends MemorySink {
      failNext = true;
      override async upsertLiveListings(
        ...args: Parameters<MemorySink['upsertLiveListings']>
      ): ReturnType<MemorySink['upsertLiveListings']> {
        if (this.failNext) {
          this.failNext = false;
          throw new Error('db down');
        }
        return super.upsertLiveListings(...args);
      }
    }
    const sink = new FlakySink();
    const fixture = createMutableFetch();
    const summary = await runLiveListingIngestion({ ...BASE_OPTIONS }, deps(sink, fixture.fetch));

    expect(summary.failures.some((row) => row.error.includes('db down'))).toBe(true);
    expect(sink.deadLetters.size).toBe(1);
    const [entry] = [...sink.deadLetters.values()];
    expect(entry?.payload).toMatchObject({ targetId: '111601' });
    expect(summary.runs.find((run) => run.sourceId === 'naver_land')?.status).toBe('failed');
  });
});
