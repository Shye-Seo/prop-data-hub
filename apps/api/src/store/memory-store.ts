import {
  LIVE_PRICE_HISTORY_LIMIT,
  aggregateMonthly,
  aggregateRatioSeries,
  buildMarketReference,
  buildRadarDealSet,
  buildSampleDataset,
  buildSampleLiveListings,
  isCountableTransaction,
  jeonseRatioSeries,
  recentMonths,
  shiftMonth,
  type AlertRule,
  type ApartmentComplex,
  type AptRentTransaction,
  type AptTransaction,
  type BehaviorEventRecord,
  type DeadLetterEntry,
  type LiveListing,
  type LiveListingSet,
  type ListingSourceId,
  type MacroIndicator,
  type MonthlyPricePoint,
  type PipelineRun,
  type PipelineRunTask,
  type RadarDealSet,
  type Region,
  type SourceDescriptor,
} from '@prop/shared';
import type {
  EventFilter,
  EventInsertResult,
  EventStats,
  JeonseRatioRow,
  LiveListingScope,
  RentFilter,
  RadarScope,
  RentPage,
  Store,
  TransactionFilter,
  TransactionPage,
} from './types';

/** 데이터가 없을 때(개발·테스트·데모) 쓰는 인메모리 스토어. 샘플 데이터셋을 그대로 적재한다. */
export class MemoryStore implements Store {
  readonly kind = 'memory' as const;

  private transactions: AptTransaction[];
  private readonly rentTransactions: AptRentTransaction[];
  private readonly regions: Region[];
  private readonly complexes: ApartmentComplex[];
  private readonly macro: MacroIndicator[];
  private readonly sources: SourceDescriptor[];
  private readonly runs: PipelineRun[];
  private readonly runTasks: PipelineRunTask[];
  private readonly deadLetters: DeadLetterEntry[];
  private readonly events: BehaviorEventRecord[] = [];
  private readonly eventIds = new Set<string>();
  private readonly alertRules = new Map<string, AlertRule>();
  private radarCache = new Map<string, RadarDealSet>();
  private readonly liveListings: LiveListing[];
  private liveCache = new Map<string, LiveListingSet>();

  constructor(seed = buildSampleDataset()) {
    this.transactions = [...seed.transactions];
    this.rentTransactions = seed.rentTransactions;
    this.regions = seed.regions;
    this.complexes = seed.complexes;
    this.macro = seed.macro;
    this.sources = seed.sources;
    this.runs = seed.pipelineRuns;
    this.runTasks = seed.runTasks;
    this.deadLetters = seed.deadLetters;
    // 실시간 호가는 '지금' 기준 표본이라 스토어를 만들 때 한 번 생성한다.
    this.liveListings = buildSampleLiveListings();
  }

  async listRegions(): Promise<Region[]> {
    return [...this.regions];
  }

  async listComplexes(): Promise<ApartmentComplex[]> {
    return [...this.complexes];
  }

  async listTransactions(filter: TransactionFilter): Promise<TransactionPage> {
    const filtered = this.transactions.filter((row) => {
      if (!filter.includeCanceled && row.canceled) return false;
      if (filter.lawdCd && row.lawdCd !== filter.lawdCd) return false;
      if (filter.legalDongCode && row.legalDongCode !== filter.legalDongCode) return false;
      if (filter.dong && row.dong !== filter.dong) return false;
      if (filter.aptName && !row.aptName.includes(filter.aptName)) return false;
      if (filter.complexIds && filter.complexIds.length > 0 && (!row.complexId || !filter.complexIds.includes(row.complexId))) {
        return false;
      }
      if (filter.fromMonth && row.dealMonth < filter.fromMonth) return false;
      if (filter.toMonth && row.dealMonth > filter.toMonth) return false;
      if (filter.minPriceKrw !== undefined && row.priceKrw < filter.minPriceKrw) return false;
      if (filter.maxPriceKrw !== undefined && row.priceKrw > filter.maxPriceKrw) return false;
      if (filter.minAreaM2 !== undefined && row.areaM2 < filter.minAreaM2) return false;
      if (filter.maxAreaM2 !== undefined && row.areaM2 > filter.maxAreaM2) return false;
      return true;
    });

    const sorters: Record<NonNullable<TransactionFilter['sort']>, (a: AptTransaction, b: AptTransaction) => number> = {
      deal_date_desc: (a, b) => b.dealDate.localeCompare(a.dealDate) || b.dealHash.localeCompare(a.dealHash),
      price_desc: (a, b) => b.priceKrw - a.priceKrw,
      price_asc: (a, b) => a.priceKrw - b.priceKrw,
      ppp_desc: (a, b) => b.pricePerPyeong - a.pricePerPyeong,
    };
    const sorter = sorters[filter.sort ?? 'deal_date_desc'];
    const sorted = [...filtered].sort(sorter);

    return {
      total: sorted.length,
      rows: sorted.slice(filter.offset, filter.offset + filter.limit),
    };
  }

  async monthlySeries(params: { legalDongCode?: string; lawdCd?: string; months: number }): Promise<MonthlyPricePoint[]> {
    const months = this.resolveMonths(params.months);
    const scoped = this.transactions.filter((row) => {
      if (params.legalDongCode) return row.legalDongCode === params.legalDongCode;
      if (params.lawdCd) return row.lawdCd === params.lawdCd;
      return true;
    });
    return aggregateMonthly(scoped, months);
  }

  async complexMonthly(complexId: string, months: number): Promise<MonthlyPricePoint[]> {
    const monthList = this.resolveMonths(months);
    return aggregateMonthly(
      this.transactions.filter((row) => row.complexId === complexId),
      monthList,
    );
  }

  async listRentTransactions(filter: RentFilter): Promise<RentPage> {
    const filtered = this.rentTransactions
      .filter((row) => (filter.lawdCd ? row.lawdCd === filter.lawdCd : true))
      .filter((row) => (filter.legalDongCode ? row.legalDongCode === filter.legalDongCode : true))
      .filter((row) => (filter.complexId ? row.complexId === filter.complexId : true))
      .filter((row) => (filter.contractType ? row.contractType === filter.contractType : true))
      .filter((row) => (filter.fromMonth ? row.dealMonth >= filter.fromMonth : true))
      .filter((row) => (filter.toMonth ? row.dealMonth <= filter.toMonth : true))
      .sort((a, b) => b.dealDate.localeCompare(a.dealDate) || b.rentHash.localeCompare(a.rentHash));
    return { total: filtered.length, rows: filtered.slice(filter.offset, filter.offset + filter.limit) };
  }

  /**
   * 월별 전세가율. 단지별로 같은 면적 구간(대표 면적)의 비율을 구한 뒤 월마다 중위값을 낸다.
   * PostgreSQL 구현은 v_jeonse_ratio_monthly 뷰를 쓴다(정의는 init.sql 참고).
   */
  async jeonseRatioMonthly(params: {
    lawdCd?: string;
    legalDongCode?: string;
    complexId?: string;
    months: number;
  }): Promise<JeonseRatioRow[]> {
    const monthList = this.resolveMonths(params.months);
    const complexes = this.complexes.filter((complex) => {
      if (params.complexId) return complex.complexId === params.complexId;
      if (params.legalDongCode) return complex.legalDongCode === params.legalDongCode;
      if (params.lawdCd) return complex.lawdCd === params.lawdCd;
      return true;
    });
    const seriesList = complexes.map((complex) =>
      jeonseRatioSeries(
        this.rentTransactions.filter((row) => row.complexId === complex.complexId),
        this.transactions.filter((row) => row.complexId === complex.complexId),
        monthList,
        { complexId: complex.complexId, areaM2: complex.representativeAreaM2 },
      ),
    );
    const aggregated = aggregateRatioSeries(seriesList, { minContributors: complexes.length <= 1 ? 1 : 2 });
    return aggregated.map((row, index) => ({
      month: row.month,
      ratioPct: row.ratioPct,
      complexCount: seriesList.filter((series) => (series[index]?.ratioPct ?? 0) > 0).length,
      jeonseSamples: seriesList.reduce((sum, series) => sum + (series[index]?.jeonseSamples ?? 0), 0),
      saleSamples: seriesList.reduce((sum, series) => sum + (series[index]?.saleSamples ?? 0), 0),
    }));
  }

  async listMacro(params: { codes?: string[]; from?: string; to?: string }): Promise<MacroIndicator[]> {
    return this.macro
      .filter((row) => (params.codes && params.codes.length > 0 ? params.codes.includes(row.indicatorCode) : true))
      .filter((row) => (params.from ? row.periodDate >= params.from : true))
      .filter((row) => (params.to ? row.periodDate <= params.to : true))
      .sort((a, b) => a.indicatorCode.localeCompare(b.indicatorCode) || a.periodDate.localeCompare(b.periodDate));
  }

  async listSources(): Promise<SourceDescriptor[]> {
    return [...this.sources];
  }

  async listPipelineRuns(limit: number): Promise<PipelineRun[]> {
    return [...this.runs].sort((a, b) => b.startedAt.localeCompare(a.startedAt)).slice(0, limit);
  }

  async getPipelineRun(runId: string): Promise<PipelineRun | null> {
    return this.runs.find((run) => run.runId === runId) ?? null;
  }

  async listRunTasks(runId: string): Promise<PipelineRunTask[]> {
    return this.runTasks.filter((task) => task.runId === runId);
  }

  async listDeadLetters(): Promise<DeadLetterEntry[]> {
    return [...this.deadLetters].sort((a, b) => a.nextRetryAt.localeCompare(b.nextRetryAt));
  }

  /**
   * 레이더 표본. 인메모리에서는 샘플 데이터 전체로 계산하고, 같은 범위(scope)는 결과를 재사용한다.
   * 필터·정렬은 호출 쪽이 shared.filterRadarDeals로 적용하므로 여기서는 점수 계산까지만 한다.
   */
  async radarDealSet(scope: RadarScope): Promise<RadarDealSet> {
    const key = `${(scope.lawdCds ?? []).join(',')}|${scope.referenceMonths}|${scope.lookbackMonths}|${scope.ratioMonths}`;
    const cached = this.radarCache.get(key);
    if (cached) return cached;

    const latest = this.transactions
      .filter(isCountableTransaction)
      .map((row) => row.dealMonth)
      .sort()
      .at(-1) ?? shiftMonth(new Date().toISOString().slice(0, 7), -1);
    const months = recentMonths(latest, scope.ratioMonths);
    const lawdSet = scope.lawdCds && scope.lawdCds.length > 0 ? new Set(scope.lawdCds) : null;

    const set = buildRadarDealSet({
      transactions: this.transactions.filter((row) => (lawdSet ? lawdSet.has(row.lawdCd) : true)),
      rents: this.rentTransactions.filter((row) => (lawdSet ? lawdSet.has(row.lawdCd) : true)),
      complexes: this.complexes.filter((row) => (lawdSet ? lawdSet.has(row.lawdCd) : true)),
      regions: this.regions,
      months,
      referenceMonths: scope.referenceMonths,
      lookbackMonths: scope.lookbackMonths,
    });
    if (this.radarCache.size > 8) this.radarCache.clear();
    this.radarCache.set(key, set);
    return set;
  }

  /**
   * 실시간 호가 표본. 샘플 매물을 (구) 범위로 자르고, 기준 시세는 샘플 실거래에서 6개월 중위가로 만든다.
   * 서버(PgStore)는 같은 값을 DB에서 읽으므로 점수 계산은 라우트가 shared 함수로 한 번만 한다.
   */
  async liveListingSet(scope: LiveListingScope): Promise<LiveListingSet> {
    const now = scope.now ?? new Date().toISOString();
    const key = `${(scope.lawdCds ?? []).join(',')}|${now.slice(0, 10)}|${scope.referenceMonths ?? 6}|${scope.minReferenceSamples ?? 3}`;
    const cached = this.liveCache.get(key);
    if (cached) return cached;

    const lawdSet = scope.lawdCds && scope.lawdCds.length > 0 ? new Set(scope.lawdCds) : null;
    const latestMonth = this.transactions
      .filter((row) => !row.canceled)
      .map((row) => row.dealMonth)
      .sort()
      .at(-1);
    const referenceSet = buildMarketReference({
      transactions: this.transactions.filter((row) => (lawdSet ? lawdSet.has(row.lawdCd) : true)),
      endMonth: latestMonth,
      referenceMonths: scope.referenceMonths ?? 6,
      minSamples: scope.minReferenceSamples ?? 3,
    });

    const historyLimit = scope.historyLimit ?? LIVE_PRICE_HISTORY_LIMIT;
    const listings = this.liveListings
      .filter((row) => (lawdSet ? lawdSet.has(row.lawdCd) : true))
      .map((row) => ({ ...row, priceHistory: row.priceHistory.slice(-historyLimit) }));
    const bySource: Record<ListingSourceId, number> = { naver_land: 0, daangn_realestate: 0 };
    for (const row of listings) bySource[row.sourceId] += 1;

    const set: LiveListingSet = {
      listings,
      references: referenceSet.references,
      asOfMonth: referenceSet.asOfMonth || latestMonth || '',
      generatedAt: now,
      bySource,
    };
    if (this.liveCache.size > 8) this.liveCache.clear();
    this.liveCache.set(key, set);
    return set;
  }

  async createAlertRule(rule: AlertRule, lastMatchedCount: number): Promise<AlertRule> {
    const record = { ...rule, lastMatchedCount };
    this.alertRules.set(rule.ruleId, record);
    return record;
  }

  async listAlertRules(): Promise<AlertRule[]> {
    return [...this.alertRules.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async insertBehaviorEvents(records: BehaviorEventRecord[]): Promise<EventInsertResult> {
    let inserted = 0;
    let duplicates = 0;
    for (const record of records) {
      if (this.eventIds.has(record.eventId)) {
        duplicates += 1;
        continue;
      }
      this.eventIds.add(record.eventId);
      this.events.push(record);
      inserted += 1;
    }
    return { inserted, duplicates };
  }

  async listBehaviorEvents(filter: EventFilter): Promise<{ rows: BehaviorEventRecord[]; total: number }> {
    const filtered = this.events
      .filter((row) => (filter.name ? row.name === filter.name : true))
      .filter((row) => (filter.sessionId ? row.sessionId === filter.sessionId : true))
      .filter((row) => (filter.date ? row.occurredAt.slice(0, 10) === filter.date : true))
      .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));
    return { total: filtered.length, rows: filtered.slice(filter.offset, filter.offset + filter.limit) };
  }

  async eventStats(sinceIso: string): Promise<EventStats> {
    const scoped = this.events.filter((row) => row.occurredAt >= sinceIso);
    const byName: Record<string, number> = {};
    for (const row of scoped) byName[row.name] = (byName[row.name] ?? 0) + 1;
    return {
      total: scoped.length,
      sessions: new Set(scoped.map((row) => row.sessionId)).size,
      byName,
      lastReceivedAt: scoped.length === 0 ? null : scoped[scoped.length - 1]!.receivedAt,
    };
  }

  /** 데모·테스트에서 최신 월 기준으로 기간을 계산한다. */
  private resolveMonths(count: number): string[] {
    const counted = this.transactions.filter(isCountableTransaction);
    const latest = counted.map((row) => row.dealMonth).sort().at(-1) ?? shiftMonth(new Date().toISOString().slice(0, 7), -1);
    return recentMonths(latest, count);
  }

  async close(): Promise<void> {
    // 인메모리 스토어는 정리할 자원이 없다.
  }
}
