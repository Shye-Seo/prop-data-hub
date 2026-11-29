import {
  diffListingSnapshots,
  type LiveListing,
  type PipelineRun,
  type PipelineRunStatus,
  type PipelineRunTask,
} from '@prop/shared';
import type { PipelineDeps } from '../pipeline';
import type { LiveListingAdapter, LiveListingTarget } from '../sources/live';

/**
 * 실시간 호가 수집 실행.
 *
 * 단지·동네 단위로 호가를 읽고, 직전 수집 상태와 비교해 인하·인상·삭제를 가른다.
 * 실거래 파이프라인(월 단위, 실패 시 DLQ 재시도)과 달리 (1) 실행 단위가 월이 아니라 '실행 시각'이고
 * (2) 429·CAPTCHA 차단은 재시도하지 않고 다음 주기로 미루며 (3) 삭제된 매물은 행을 지우지 않고 표시만 한다.
 */

export interface LiveIngestionOptions {
  targets: LiveListingTarget[];
  adapters?: LiveListingAdapter[];
  jobType?: 'incremental' | 'manual';
  triggeredBy: string;
  /** 요청 사이 지터 기준(ms). 기본 800ms. 0이면 대기 없음(테스트). */
  jitterMs?: number;
  now?: () => Date;
  idFactory?: () => string;
}

export interface LiveIngestionFailure {
  sourceId: string;
  targetId: string;
  error: string;
  blocked: boolean;
}

export interface LiveIngestionSummary {
  runs: PipelineRun[];
  tasks: PipelineRunTask[];
  listings: LiveListing[];
  recordsUpserted: number;
  newListings: number;
  priceCuts: number;
  priceUps: number;
  removed: number;
  blockedTargets: number;
  failures: LiveIngestionFailure[];
  asOf: string;
}

function formatRunId(now: Date, source: string, idFactory?: () => string): string {
  if (idFactory) return idFactory();
  const stamp = now.toISOString().replace(/[-:]/g, '').replace('T', '_').slice(0, 15);
  const suffix = Math.random().toString(36).slice(2, 6);
  return `run_${stamp}_${source}_${suffix}`;
}

function finalizeStatus(total: number, failed: number): PipelineRunStatus {
  if (total === 0) return 'failed';
  if (failed === 0) return 'succeeded';
  if (failed === total) return 'failed';
  return 'partial';
}

/**
 * 어댑터별로 실행을 하나씩 남긴다(pipeline_runs.source_id가 하나이므로).
 * 같은 실행 안에서도 대상(단지·동네)마다 태스크를 남겨 어느 곳이 막혔는지 실행 상세에서 보인다.
 */
export async function runLiveListingIngestion(
  options: LiveIngestionOptions,
  deps: PipelineDeps,
): Promise<LiveIngestionSummary> {
  const now = options.now ?? (() => new Date());
  const startedAt = now();
  const asOf = startedAt.toISOString();
  const period = asOf.slice(0, 7);
  const adapters = options.adapters ?? [];
  const runs: PipelineRun[] = [];
  const tasks: PipelineRunTask[] = [];
  const listings: LiveListing[] = [];
  const failures: LiveIngestionFailure[] = [];
  let recordsUpserted = 0;
  let newListings = 0;
  let priceCuts = 0;
  let priceUps = 0;
  let removed = 0;
  let blockedTargets = 0;

  for (const adapter of adapters) {
    const targets = options.targets.filter((target) => target.sourceId === adapter.sourceId);
    if (targets.length === 0) continue;

    const runId = formatRunId(startedAt, adapter.sourceId, options.idFactory);
    const run: PipelineRun = {
      runId,
      sourceId: adapter.sourceId,
      jobType: options.jobType ?? 'incremental',
      status: 'running',
      startedAt: asOf,
      finishedAt: null,
      requestedMonths: 1,
      taskTotal: targets.length,
      taskSucceeded: 0,
      taskFailed: 0,
      recordsUpserted: 0,
      recordsSkipped: 0,
      retryCount: 0,
      errorSummary: null,
      triggeredBy: options.triggeredBy,
    };
    await deps.sink.startRun(run);

    let runRecords = 0;
    let runSkipped = 0;
    let runRetries = 0;
    let runFailed = 0;

    for (const target of targets) {
      const taskBase = { runId, sourceId: adapter.sourceId, lawdCd: target.lawdCd ?? null, period };
      try {
        const result = await adapter.fetch(target, {
          http: deps.http,
          now,
          jitterMs: options.jitterMs ?? 800,
        });
        runRetries += result.retries;
        runSkipped += result.skipped.length;
        listings.push(...result.listings);

        const previous = await deps.sink.listLiveListings(adapter.sourceId);
        const diff = diffListingSnapshots(previous, result.listings, result.asOf);
        const upserted = await deps.sink.upsertLiveListings(
          result.listings,
          diff.observations,
          diff.removed.map((row) => row.listingId),
        );
        recordsUpserted += upserted.inserted + upserted.updated;
        runRecords += upserted.inserted + upserted.updated;
        newListings += diff.added.length;
        priceCuts += diff.priceCut.length;
        priceUps += diff.priceUp.length;
        removed += diff.removed.length;

        if (result.blocked) {
          blockedTargets += 1;
          runFailed += 1;
          failures.push({
            sourceId: adapter.sourceId,
            targetId: target.targetId,
            error: `blocked: ${result.blockedReason ?? '차단 응답'}`,
            blocked: true,
          });
          const task: PipelineRunTask = {
            ...taskBase,
            status: 'failed',
            attempts: 1,
            records: upserted.inserted + upserted.updated,
            error: `blocked: ${result.blockedReason ?? '차단 응답'} — 다음 주기로 미룹니다`,
            updatedAt: now().toISOString(),
          };
          tasks.push(task);
          await deps.sink.saveTask(task);
          deps.logger?.(`[${adapter.sourceId}] ${target.targetId} 차단: ${result.blockedReason} → 이번 실행에서 중단`);
          continue;
        }

        const task: PipelineRunTask = {
          ...taskBase,
          status: 'succeeded',
          attempts: 1,
          records: upserted.inserted + upserted.updated,
          error: null,
          updatedAt: now().toISOString(),
        };
        tasks.push(task);
        await deps.sink.saveTask(task);
        deps.logger?.(
          `[${adapter.sourceId}] ${target.targetId} ${result.listings.length}건 수집 (신규 ${diff.added.length}, 인하 ${diff.priceCut.length}, 삭제 ${diff.removed.length}, 건너뜀 ${result.skipped.length})`,
        );
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        runFailed += 1;
        failures.push({ sourceId: adapter.sourceId, targetId: target.targetId, error: message, blocked: false });
        const task: PipelineRunTask = {
          ...taskBase,
          status: 'failed',
          attempts: 1,
          records: 0,
          error: message,
          updatedAt: now().toISOString(),
        };
        tasks.push(task);
        await deps.sink.saveTask(task);
        await deps.sink.enqueueDeadLetter({
          id: `dlq_live_${runId}_${target.targetId}`.slice(0, 120),
          runId,
          sourceId: adapter.sourceId,
          payload: { targetId: target.targetId, lawdCd: target.lawdCd ?? null },
          error: message,
          attempts: 1,
          nextRetryAt: new Date(now().getTime() + (deps.deadLetterRetryDelayMs ?? 600_000)).toISOString(),
          resolvedAt: null,
        });
        deps.logger?.(`[${adapter.sourceId}] ${target.targetId} 실패: ${message} → DLQ`);
      }
    }

    const finished: PipelineRun = {
      ...run,
      status: finalizeStatus(run.taskTotal, runFailed),
      finishedAt: now().toISOString(),
      taskSucceeded: run.taskTotal - runFailed,
      taskFailed: runFailed,
      recordsUpserted: runRecords,
      recordsSkipped: runSkipped,
      retryCount: runRetries,
      errorSummary: failures.length === 0 ? null : failures.slice(0, 3).map((row) => `${row.targetId}: ${row.error}`).join(' | '),
    };
    await deps.sink.finishRun(finished);
    runs.push(finished);
  }

  return {
    runs,
    tasks,
    listings,
    recordsUpserted,
    newListings,
    priceCuts,
    priceUps,
    removed,
    blockedTargets,
    failures,
    asOf,
  };
}

/**
 * 데모 CLI가 쓰는 표본 대상.
 * 실서비스에서는 네이버 단지번호·당근 동네 id를 단지 마스터와 매핑해 넘긴다
 * (README '미연결·확인 필요' 참고). 여기 값은 fixture 응답과 짝을 이루는 표본이다.
 */
export const SAMPLE_LIVE_TARGETS: LiveListingTarget[] = [
  {
    sourceId: 'naver_land',
    targetId: '111601',
    lawdCd: '26290',
    legalDongCode: '2629010900',
    dong: '문현동',
    complexId: 'MOLIT-26290-001',
    complexName: '문현베스티움',
    pages: 1,
  },
  {
    sourceId: 'daangn_realestate',
    targetId: '1168',
    lawdCd: '26290',
    legalDongCode: '2629010600',
    dong: '대연동',
    pages: 1,
  },
];
