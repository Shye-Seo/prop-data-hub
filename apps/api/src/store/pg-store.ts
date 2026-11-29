import {
  LIVE_PRICE_HISTORY_LIMIT,
  aggregateMonthly,
  buildRadarDealSet,
  recentMonths,
  shiftMonth,
  type AlertChannel,
  type AlertRule,
  type ApartmentComplex,
  type AptRentTransaction,
  type AptTransaction,
  type BehaviorEventRecord,
  type DeadLetterEntry,
  type LiveListing,
  type LiveListingSet,
  type ListingPricePoint,
  type ListingSourceId,
  type MacroIndicator,
  type MonthlyPricePoint,
  type AreaBandKey,
  type PipelineRun,
  type PipelineRunStatus,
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

/** pg Pool과 PGlite가 함께 만족하는 최소 인터페이스. 테스트에서 WASM PostgreSQL로 같은 SQL을 검증한다. */
export interface Queryable {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<{ rows: T[] }>;
}

interface TransactionRow {
  deal_hash: string;
  lawd_cd: string;
  legal_dong_code: string;
  dong: string;
  apt_name: string;
  complex_id: string | null;
  jibun: string | null;
  built_year: number | null;
  deal_month: string;
  deal_date: string | Date;
  floor: number | null;
  area_m2: string | number;
  price_krw: string | number;
  price_per_pyeong: string | number;
  deal_type: string;
  canceled: boolean;
  source_id: string;
  as_of_date: string | Date;
  collected_at: string | Date;
  source_note: string | null;
}

function toIsoDate(value: string | Date | null): string {
  if (!value) return '';
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return String(value).slice(0, 10);
}

function toIsoTimestamp(value: string | Date): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function mapTransaction(row: TransactionRow): AptTransaction {
  return {
    dealHash: row.deal_hash,
    lawdCd: row.lawd_cd,
    legalDongCode: row.legal_dong_code,
    dong: row.dong,
    aptName: row.apt_name,
    complexId: row.complex_id,
    jibun: row.jibun ?? '',
    builtYear: row.built_year === null ? null : Number(row.built_year),
    dealMonth: row.deal_month,
    dealDate: toIsoDate(row.deal_date),
    floor: row.floor === null ? null : Number(row.floor),
    areaM2: Number(row.area_m2),
    priceKrw: Number(row.price_krw),
    pricePerPyeong: Number(row.price_per_pyeong),
    dealType: row.deal_type,
    canceled: row.canceled,
    sourceId: row.source_id,
    asOfDate: toIsoDate(row.as_of_date),
    collectedAt: toIsoTimestamp(row.collected_at),
    sourceNote: row.source_note,
  };
}

interface RentRow {
  rent_hash: string;
  lawd_cd: string;
  legal_dong_code: string;
  dong: string;
  apt_name: string;
  complex_id: string | null;
  jibun: string | null;
  built_year: number | null;
  deal_month: string;
  deal_date: string | Date;
  floor: number | null;
  area_m2: string | number;
  deposit_krw: string | number;
  monthly_rent_krw: string | number;
  contract_type: string;
  contract_term_months: number | null;
  renewal_requested: boolean;
  source_id: string;
  as_of_date: string | Date;
  collected_at: string | Date;
  source_note: string | null;
}

function mapRent(row: RentRow): AptRentTransaction {
  return {
    rentHash: row.rent_hash,
    lawdCd: row.lawd_cd,
    legalDongCode: row.legal_dong_code,
    dong: row.dong,
    aptName: row.apt_name,
    complexId: row.complex_id,
    jibun: row.jibun ?? '',
    builtYear: row.built_year === null ? null : Number(row.built_year),
    dealMonth: row.deal_month,
    dealDate: toIsoDate(row.deal_date),
    floor: row.floor === null ? null : Number(row.floor),
    areaM2: Number(row.area_m2),
    depositKrw: Number(row.deposit_krw),
    monthlyRentKrw: Number(row.monthly_rent_krw),
    contractType: row.contract_type === 'jeonse' ? 'jeonse' : 'monthly',
    contractTermMonths: row.contract_term_months === null ? null : Number(row.contract_term_months),
    renewalRequested: row.renewal_requested,
    sourceId: row.source_id,
    asOfDate: toIsoDate(row.as_of_date),
    collectedAt: toIsoTimestamp(row.collected_at),
    sourceNote: row.source_note,
  };
}

interface AlertRuleRow {
  rule_id: string;
  name: string;
  lawd_cds: string[] | string;
  min_households: string | number;
  area_band: string;
  max_discount_pct: string | number;
  min_score: string | number;
  channels: string[] | string;
  last_matched_count: string | number;
  created_at: string | Date;
}

function toStringArray(value: string[] | string | null): string[] {
  if (Array.isArray(value)) return value;
  if (!value) return [];
  // pg는 text[]를 배열로 주지만, 드라이버에 따라 '{a,b}' 문자열로 올 수 있어 둘 다 처리한다.
  return value.replace(/^\{|\}$/g, '').split(',').map((item) => item.trim()).filter(Boolean);
}

function mapAlertRule(row: AlertRuleRow): AlertRule {
  return {
    ruleId: row.rule_id,
    name: row.name,
    lawdCds: toStringArray(row.lawd_cds),
    minHouseholds: Number(row.min_households),
    areaBand: row.area_band as AreaBandKey | 'all',
    maxDiscountPct: Number(row.max_discount_pct),
    minScore: Number(row.min_score),
    channels: toStringArray(row.channels) as AlertChannel[],
    lastMatchedCount: Number(row.last_matched_count),
    createdAt: toIsoTimestamp(row.created_at),
  };
}

export class PgStore implements Store {
  readonly kind = 'postgres' as const;

  constructor(private readonly db: Queryable) {}
  async listRegions(): Promise<Region[]> {
    const { rows } = await this.db.query<{
      legal_dong_code: string;
      lawd_cd: string;
      sido: string;
      sigungu: string;
      dong: string;
    }>('SELECT legal_dong_code, lawd_cd, sido, sigungu, dong FROM regions ORDER BY legal_dong_code');
    return rows.map((row) => ({
      legalDongCode: row.legal_dong_code,
      lawdCd: row.lawd_cd,
      sido: row.sido,
      sigungu: row.sigungu,
      dong: row.dong,
    }));
  }

  async listComplexes(): Promise<ApartmentComplex[]> {
    const { rows } = await this.db.query<{
      complex_id: string;
      name: string;
      legal_dong_code: string;
      lawd_cd: string;
      built_year: number | null;
      households: number | null;
      representative_area_m2: string | null;
    }>(
      `SELECT complex_id, name, legal_dong_code, lawd_cd, built_year, households, representative_area_m2
         FROM apartment_complexes
        ORDER BY legal_dong_code, name`,
    );
    return rows.map((row) => ({
      complexId: row.complex_id,
      name: row.name,
      legalDongCode: row.legal_dong_code,
      lawdCd: row.lawd_cd,
      builtYear: row.built_year === null ? 0 : Number(row.built_year),
      households: row.households === null ? 0 : Number(row.households),
      representativeAreaM2: row.representative_area_m2 === null ? 0 : Number(row.representative_area_m2),
    }));
  }

  async listTransactions(filter: TransactionFilter): Promise<TransactionPage> {
    const conditions: string[] = [];
    const params: unknown[] = [];
    const bind = (value: unknown): string => {
      params.push(value);
      return `$${params.length}`;
    };

    if (!filter.includeCanceled) conditions.push('t.canceled = false');
    if (filter.lawdCd) conditions.push(`t.lawd_cd = ${bind(filter.lawdCd)}`);
    if (filter.legalDongCode) conditions.push(`t.legal_dong_code = ${bind(filter.legalDongCode)}`);
    if (filter.dong) conditions.push(`r.dong = ${bind(filter.dong)}`);
    if (filter.aptName) conditions.push(`t.apt_name ILIKE ${bind(`%${filter.aptName}%`)}`);
    if (filter.complexIds && filter.complexIds.length > 0) conditions.push(`t.complex_id = ANY(${bind(filter.complexIds)}::text[])`);
    if (filter.fromMonth) conditions.push(`t.deal_month >= ${bind(filter.fromMonth)}`);
    if (filter.toMonth) conditions.push(`t.deal_month <= ${bind(filter.toMonth)}`);
    if (filter.minPriceKrw !== undefined) conditions.push(`t.price_krw >= ${bind(filter.minPriceKrw)}`);
    if (filter.maxPriceKrw !== undefined) conditions.push(`t.price_krw <= ${bind(filter.maxPriceKrw)}`);
    if (filter.minAreaM2 !== undefined) conditions.push(`t.area_m2 >= ${bind(filter.minAreaM2)}`);
    if (filter.maxAreaM2 !== undefined) conditions.push(`t.area_m2 <= ${bind(filter.maxAreaM2)}`);

    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const orderBy: Record<NonNullable<TransactionFilter['sort']>, string> = {
      deal_date_desc: 't.deal_date DESC, t.deal_hash DESC',
      price_desc: 't.price_krw DESC',
      price_asc: 't.price_krw ASC',
      ppp_desc: 't.price_per_pyeong DESC',
    };

    const limitParam = bind(filter.limit);
    const offsetParam = bind(filter.offset);

    const { rows } = await this.db.query<TransactionRow & { total_count: string }>(
      `SELECT t.*, r.dong, count(*) OVER () AS total_count
         FROM apt_transactions t
         JOIN regions r ON r.legal_dong_code = t.legal_dong_code
         ${where}
        ORDER BY ${orderBy[filter.sort ?? 'deal_date_desc']}
        LIMIT ${limitParam} OFFSET ${offsetParam}`,
      params,
    );

    return {
      rows: rows.map(mapTransaction),
      total: rows.length === 0 ? (await this.countTransactions(where, params.slice(0, params.length - 2))) : Number(rows[0]!.total_count),
    };
  }

  private async countTransactions(where: string, params: unknown[]): Promise<number> {
    const { rows } = await this.db.query<{ count: string }>(
      `SELECT count(*)::text AS count
         FROM apt_transactions t
         JOIN regions r ON r.legal_dong_code = t.legal_dong_code
         ${where}`,
      params,
    );
    return Number(rows[0]?.count ?? 0);
  }

  async monthlySeries(params: { legalDongCode?: string; lawdCd?: string; months: number }): Promise<MonthlyPricePoint[]> {
    const scope: string[] = [];
    const values: unknown[] = [];
    if (params.legalDongCode) {
      values.push(params.legalDongCode);
      scope.push(`legal_dong_code = $${values.length}`);
    } else if (params.lawdCd) {
      values.push(params.lawdCd);
      scope.push(`lawd_cd = $${values.length}`);
    }
    const scopeSql = scope.length > 0 ? `AND ${scope.join(' AND ')}` : '';
    const { rows: latestRows } = await this.db.query<{ latest: string | null }>(
      `SELECT max(deal_month) AS latest FROM apt_transactions WHERE canceled = false ${scopeSql}`,
      values,
    );
    const latest = latestRows[0]?.latest ?? shiftMonth(new Date().toISOString().slice(0, 7), -1);
    const months = recentMonths(latest, params.months);

    const { rows } = await this.db.query<{
      month: string;
      sample_count: string;
      median_price_krw: string;
      median_price_per_pyeong: string;
      median_area_m2: string;
      total_volume_krw: string;
    }>(
      `SELECT deal_month AS month,
              count(*)::text AS sample_count,
              percentile_cont(0.5) WITHIN GROUP (ORDER BY price_krw)::bigint::text AS median_price_krw,
              percentile_cont(0.5) WITHIN GROUP (ORDER BY price_per_pyeong)::bigint::text AS median_price_per_pyeong,
              round(percentile_cont(0.5) WITHIN GROUP (ORDER BY area_m2)::numeric, 1)::text AS median_area_m2,
              sum(price_krw)::bigint::text AS total_volume_krw
         FROM apt_transactions
        WHERE canceled = false
          AND deal_month BETWEEN $${values.length + 1} AND $${values.length + 2}
          ${scopeSql}
        GROUP BY deal_month
        ORDER BY deal_month`,
      [...values, months[0], months[months.length - 1]],
    );

    const byMonth = new Map(rows.map((row) => [row.month, row]));
    return months.map((month) => {
      const row = byMonth.get(month);
      return {
        month,
        sampleCount: row ? Number(row.sample_count) : 0,
        medianPriceKrw: row ? Number(row.median_price_krw) : 0,
        medianPricePerPyeong: row ? Number(row.median_price_per_pyeong) : 0,
        medianAreaM2: row ? Number(row.median_area_m2) : 0,
        totalVolumeKrw: row ? Number(row.total_volume_krw) : 0,
      };
    });
  }

  async complexMonthly(complexId: string, months: number): Promise<MonthlyPricePoint[]> {
    const { rows: latestRows } = await this.db.query<{ latest: string | null }>(
      'SELECT max(deal_month) AS latest FROM apt_transactions WHERE complex_id = $1 AND canceled = false',
      [complexId],
    );
    const latest = latestRows[0]?.latest ?? shiftMonth(new Date().toISOString().slice(0, 7), -1);
    const monthList = recentMonths(latest, months);
    const { rows } = await this.db.query<{
      month: string;
      sample_count: string;
      median_price_krw: string;
      median_price_per_pyeong: string;
      median_area_m2: string;
      total_volume_krw: string;
    }>(
      `SELECT deal_month AS month,
              count(*)::text AS sample_count,
              percentile_cont(0.5) WITHIN GROUP (ORDER BY price_krw)::bigint::text AS median_price_krw,
              percentile_cont(0.5) WITHIN GROUP (ORDER BY price_per_pyeong)::bigint::text AS median_price_per_pyeong,
              round(percentile_cont(0.5) WITHIN GROUP (ORDER BY area_m2)::numeric, 1)::text AS median_area_m2,
              sum(price_krw)::bigint::text AS total_volume_krw
         FROM apt_transactions
        WHERE canceled = false AND complex_id = $1 AND deal_month BETWEEN $2 AND $3
        GROUP BY deal_month`,
      [complexId, monthList[0], monthList[monthList.length - 1]],
    );
    const byMonth = new Map(rows.map((row) => [row.month, row]));
    return monthList.map((month) => {
      const row = byMonth.get(month);
      return {
        month,
        sampleCount: row ? Number(row.sample_count) : 0,
        medianPriceKrw: row ? Number(row.median_price_krw) : 0,
        medianPricePerPyeong: row ? Number(row.median_price_per_pyeong) : 0,
        medianAreaM2: row ? Number(row.median_area_m2) : 0,
        totalVolumeKrw: row ? Number(row.total_volume_krw) : 0,
      };
    });
  }

  async listRentTransactions(filter: RentFilter): Promise<RentPage> {
    const where: string[] = [];
    const params: unknown[] = [];
    const add = (clause: (index: number) => string, value: unknown) => {
      params.push(value);
      where.push(clause(params.length));
    };
    if (filter.lawdCd) add((index) => `r.lawd_cd = $${index}`, filter.lawdCd);
    if (filter.legalDongCode) add((index) => `r.legal_dong_code = $${index}`, filter.legalDongCode);
    if (filter.complexId) add((index) => `r.complex_id = $${index}`, filter.complexId);
    if (filter.contractType) add((index) => `r.contract_type = $${index}`, filter.contractType);
    if (filter.fromMonth) add((index) => `r.deal_month >= $${index}`, filter.fromMonth);
    if (filter.toMonth) add((index) => `r.deal_month <= $${index}`, filter.toMonth);
    const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';

    const limitIndex = params.length + 1;
    const offsetIndex = params.length + 2;
    const { rows } = await this.db.query<RentRow & { total_count: string }>(
      `SELECT r.*, g.dong, count(*) OVER ()::text AS total_count
         FROM apt_rent_transactions r
         JOIN regions g ON g.legal_dong_code = r.legal_dong_code
         ${whereSql}
        ORDER BY r.deal_date DESC, r.rent_hash DESC
        LIMIT $${limitIndex} OFFSET $${offsetIndex}`,
      [...params, filter.limit, filter.offset],
    );

    if (rows.length === 0) {
      const { rows: countRows } = await this.db.query<{ count: string }>(
        `SELECT count(*)::text AS count
           FROM apt_rent_transactions r
           JOIN regions g ON g.legal_dong_code = r.legal_dong_code
           ${whereSql}`,
        params,
      );
      return { rows: [], total: Number(countRows[0]?.count ?? 0) };
    }

    return { rows: rows.map(mapRent), total: Number(rows[0]!.total_count) };
  }

  async jeonseRatioMonthly(params: {
    lawdCd?: string;
    legalDongCode?: string;
    complexId?: string;
    months: number;
  }): Promise<JeonseRatioRow[]> {
    const where: string[] = [];
    const values: unknown[] = [];
    const add = (clause: (index: number) => string, value: unknown) => {
      values.push(value);
      where.push(clause(values.length));
    };
    if (params.complexId) add((index) => `complex_id = $${index}`, params.complexId);
    else if (params.legalDongCode) add((index) => `legal_dong_code = $${index}`, params.legalDongCode);
    else if (params.lawdCd) add((index) => `lawd_cd = $${index}`, params.lawdCd);
    const scopeSql = where.length > 0 ? `AND ${where.join(' AND ')}` : '';

    const { rows: latestRows } = await this.db.query<{ latest: string | null }>(
      `SELECT max(deal_month) AS latest FROM apt_rent_transactions WHERE contract_type = 'jeonse' ${scopeSql}`,
      values,
    );
    const latest = latestRows[0]?.latest ?? shiftMonth(new Date().toISOString().slice(0, 7), -1);
    const months = recentMonths(latest, params.months);

    const { rows } = await this.db.query<{
      month: string;
      ratio_pct: string;
      complex_count: string;
      jeonse_samples: string;
      sale_samples: string;
    }>(
      `SELECT deal_month AS month,
              round(percentile_cont(0.5) WITHIN GROUP (ORDER BY jeonse_ratio_pct)::numeric, 1)::text AS ratio_pct,
              count(DISTINCT complex_id)::text AS complex_count,
              sum(jeonse_samples)::text AS jeonse_samples,
              sum(sale_samples)::text AS sale_samples
         FROM v_jeonse_ratio_monthly
        WHERE deal_month BETWEEN $${values.length + 1} AND $${values.length + 2}
          ${scopeSql}
        GROUP BY deal_month
        ORDER BY deal_month`,
      [...values, months[0], months[months.length - 1]],
    );

    const byMonth = new Map(rows.map((row) => [row.month, row]));
    return months.map((month) => {
      const row = byMonth.get(month);
      return {
        month,
        ratioPct: row ? Number(row.ratio_pct) : 0,
        complexCount: row ? Number(row.complex_count) : 0,
        jeonseSamples: row ? Number(row.jeonse_samples) : 0,
        saleSamples: row ? Number(row.sale_samples) : 0,
      };
    });
  }

  async listMacro(params: { codes?: string[]; from?: string; to?: string }): Promise<MacroIndicator[]> {    const conditions: string[] = [];
    const values: unknown[] = [];
    if (params.codes && params.codes.length > 0) {
      values.push(params.codes);
      conditions.push(`indicator_code = ANY($${values.length}::text[])`);
    }
    if (params.from) {
      values.push(params.from);
      conditions.push(`period_date >= $${values.length}`);
    }
    if (params.to) {
      values.push(params.to);
      conditions.push(`period_date <= $${values.length}`);
    }
    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const { rows } = await this.db.query<{
      indicator_code: string;
      indicator_name: string;
      period_date: string;
      period: string;
      value: string;
      unit: string;
      source_id: string;
      as_of_date: string;
      collected_at: string;
    }>(
      `SELECT indicator_code, indicator_name, period_date, to_char(period_date, 'YYYY-MM') AS period,
              value::text AS value, unit, source_id, as_of_date, collected_at
         FROM macro_indicators
         ${where}
        ORDER BY indicator_code, period_date`,
      values,
    );
    return rows.map((row) => ({
      indicatorCode: row.indicator_code,
      indicatorName: row.indicator_name,
      periodDate: toIsoDate(row.period_date),
      period: row.period,
      value: Number(row.value),
      unit: row.unit,
      sourceId: row.source_id,
      asOfDate: toIsoDate(row.as_of_date),
      collectedAt: toIsoTimestamp(row.collected_at),
    }));
  }

  async listSources(): Promise<SourceDescriptor[]> {
    const { rows } = await this.db.query<{
      source_id: string;
      name: string;
      provider: string;
      endpoint: string;
      license: string;
      update_cycle: string;
      as_of_policy: string;
      requires_key: boolean;
    }>(
      `SELECT source_id, name, provider, endpoint, license, update_cycle, as_of_policy, requires_key
         FROM ingestion_sources ORDER BY source_id`,
    );
    return rows.map((row) => ({
      sourceId: row.source_id,
      name: row.name,
      provider: row.provider,
      endpoint: row.endpoint,
      license: row.license,
      updateCycle: row.update_cycle,
      asOfPolicy: row.as_of_policy,
      requiresKey: row.requires_key,
    }));
  }

  async listPipelineRuns(limit: number): Promise<PipelineRun[]> {
    const { rows } = await this.db.query<PipelineRunRow>(
      `SELECT * FROM pipeline_runs ORDER BY started_at DESC LIMIT $1`,
      [limit],
    );
    return rows.map(mapRun);
  }

  async getPipelineRun(runId: string): Promise<PipelineRun | null> {
    const { rows } = await this.db.query<PipelineRunRow>('SELECT * FROM pipeline_runs WHERE run_id = $1', [runId]);
    return rows[0] ? mapRun(rows[0]) : null;
  }

  async listRunTasks(runId: string): Promise<PipelineRunTask[]> {
    const { rows } = await this.db.query<{
      run_id: string;
      source_id: string;
      lawd_cd: string | null;
      period: string;
      status: PipelineRunTask['status'];
      attempts: number;
      records: number;
      error: string | null;
      updated_at: string;
    }>('SELECT * FROM pipeline_run_tasks WHERE run_id = $1 ORDER BY lawd_cd, period', [runId]);
    return rows.map((row) => ({
      runId: row.run_id,
      sourceId: row.source_id,
      lawdCd: row.lawd_cd,
      period: row.period,
      status: row.status,
      attempts: Number(row.attempts),
      records: Number(row.records),
      error: row.error,
      updatedAt: toIsoTimestamp(row.updated_at),
    }));
  }

  async listDeadLetters(): Promise<DeadLetterEntry[]> {
    const { rows } = await this.db.query<{
      id: string;
      run_id: string;
      source_id: string;
      payload: Record<string, unknown>;
      error: string;
      attempts: number;
      next_retry_at: string;
      resolved_at: string | null;
    }>(
      `SELECT id, run_id, source_id, payload, error, attempts, next_retry_at, resolved_at
         FROM dead_letter_queue ORDER BY next_retry_at`,
    );
    return rows.map((row) => ({
      id: row.id,
      runId: row.run_id,
      sourceId: row.source_id,
      payload: row.payload,
      error: row.error,
      attempts: Number(row.attempts),
      nextRetryAt: toIsoTimestamp(row.next_retry_at),
      resolvedAt: row.resolved_at ? toIsoTimestamp(row.resolved_at) : null,
    }));
  }

  /**
   * 레이더 표본. 후보(최근 lookbackMonths+기준시세 개월)와 전세 계약만 읽어 shared 계산에 넘긴다.
   * 점수·정렬 규칙을 한 곳(shared/radar.ts)에 두기 위해 SQL은 범위 축소만 담당한다.
   */
  async radarDealSet(scope: RadarScope): Promise<RadarDealSet> {
    const lawdCds = scope.lawdCds && scope.lawdCds.length > 0 ? scope.lawdCds : null;
    const scopeSql = lawdCds ? 'AND lawd_cd = ANY($1::text[])' : '';
    const scopeParams = lawdCds ? [lawdCds] : [];

    const { rows: latestRows } = await this.db.query<{ latest: string | null }>(
      `SELECT max(deal_month) AS latest FROM apt_transactions WHERE canceled = false ${scopeSql}`,
      scopeParams,
    );
    const latest = latestRows[0]?.latest ?? shiftMonth(new Date().toISOString().slice(0, 7), -1);
    const months = recentMonths(latest, scope.ratioMonths);
    const earliestMonth = shiftMonth(
      latest,
      -((scope.lookbackMonths - 1) + (scope.referenceMonths - 1)),
    );

    const transactionsSql =
      `SELECT t.*, g.dong
         FROM apt_transactions t
         JOIN regions g ON g.legal_dong_code = t.legal_dong_code
        WHERE t.canceled = false AND t.deal_month >= $1 ${lawdCds ? 'AND t.lawd_cd = ANY($2::text[])' : ''}
        ORDER BY t.deal_month`;
    const { rows: transactionRows } = await this.db.query<TransactionRow & { dong: string }>(
      transactionsSql,
      lawdCds ? [earliestMonth, lawdCds] : [earliestMonth],
    );

    const rentsSql =
      `SELECT r.*, g.dong
         FROM apt_rent_transactions r
         JOIN regions g ON g.legal_dong_code = r.legal_dong_code
        WHERE r.contract_type = 'jeonse' AND r.deal_month >= $1 ${lawdCds ? 'AND r.lawd_cd = ANY($2::text[])' : ''}`;
    const { rows: rentRows } = await this.db.query<RentRow & { dong: string }>(
      rentsSql,
      lawdCds ? [months[0], lawdCds] : [months[0]],
    );

    const complexes = (await this.listComplexes()).filter((row) => (lawdCds ? lawdCds.includes(row.lawdCd) : true));
    const regions = await this.listRegions();

    return buildRadarDealSet({
      transactions: transactionRows.map(mapTransaction),
      rents: rentRows.map(mapRent),
      complexes,
      regions,
      months,
      referenceMonths: scope.referenceMonths,
      lookbackMonths: scope.lookbackMonths,
    });
  }

  /**
   * 실시간 호가 표본. 매물·관측 이력은 live_listings / listing_price_history에서 읽고,
   * 기준 시세는 같은 단지·면적 구간 최근 6개월 중위가로 SQL에서 만든다(shared의 메모리 계산과 같은 정의).
   */
  async liveListingSet(scope: LiveListingScope): Promise<LiveListingSet> {
    const lawdCds = scope.lawdCds && scope.lawdCds.length > 0 ? scope.lawdCds : null;
    const scopeParams = lawdCds ? [lawdCds] : [];
    const scopeSql = lawdCds ? 'AND lawd_cd = ANY($1::text[])' : '';
    const referenceMonths = scope.referenceMonths ?? 6;
    const minSamples = scope.minReferenceSamples ?? 3;
    const historyLimit = scope.historyLimit ?? LIVE_PRICE_HISTORY_LIMIT;
    const now = scope.now ?? new Date().toISOString();

    const { rows: latestRows } = await this.db.query<{ latest: string | null }>(
      `SELECT max(deal_month) AS latest FROM apt_transactions WHERE canceled = false ${scopeSql}`,
      scopeParams,
    );
    const latest = latestRows[0]?.latest ?? '';
    const startMonth = latest ? shiftMonth(latest, -(referenceMonths - 1)) : '';

    let references: LiveListingSet['references'] = [];
    if (latest) {
      const referenceParams: unknown[] = [startMonth, latest];
      if (lawdCds) referenceParams.push(lawdCds);
      const lawdSql = lawdCds ? `AND lawd_cd = ANY($${referenceParams.length}::text[])` : '';
      const { rows } = await this.db.query<{
        complex_id: string;
        area_band: AreaBandKey;
        samples: string;
        median_price: string;
        median_ppp: string;
      }>(
        `SELECT complex_id,
                CASE WHEN area_m2 <= 60 THEN 'under60'
                     WHEN area_m2 <= 85 THEN '60to85'
                     WHEN area_m2 <= 115 THEN '85to115'
                     ELSE 'over115' END AS area_band,
                count(*)::text AS samples,
                percentile_cont(0.5) WITHIN GROUP (ORDER BY price_krw)::bigint::text AS median_price,
                percentile_cont(0.5) WITHIN GROUP (ORDER BY price_per_pyeong)::bigint::text AS median_ppp
           FROM apt_transactions
          WHERE canceled = false AND complex_id IS NOT NULL
            AND deal_month BETWEEN $1 AND $2 ${lawdSql}
          GROUP BY complex_id, area_band
         HAVING count(*) >= ${Number(minSamples)}`,
        referenceParams,
      );
      references = rows.map((row) => ({
        complexId: row.complex_id,
        areaBand: row.area_band,
        medianPriceKrw: Number(row.median_price),
        medianPricePerPyeong: Number(row.median_ppp),
        samples: Number(row.samples),
        asOfMonth: latest,
      }));
    }

    const listingParams: unknown[] = lawdCds ? [lawdCds] : [];
    const { rows: listingRows } = await this.db.query<{
      listing_id: string;
      source_id: string;
      external_id: string;
      complex_id: string | null;
      complex_name: string;
      lawd_cd: string;
      legal_dong_code: string | null;
      dong: string | null;
      region_dong: string | null;
      trade_type: string;
      property_type: string;
      area_m2: string;
      floor: number | null;
      total_floor: number | null;
      price_krw: string | null;
      deposit_krw: string | null;
      monthly_rent_krw: string | null;
      price_per_pyeong: string;
      listed_at: string | Date;
      confirmed_at: string | Date | null;
      agent_name: string | null;
      agent_type: string;
      urgent: boolean;
      description: string | null;
      status: string;
      first_seen_at: string | Date;
      last_seen_at: string | Date;
    }>(
      `SELECT l.*, r.dong AS region_dong
         FROM live_listings l
         LEFT JOIN regions r ON r.legal_dong_code = l.legal_dong_code
        WHERE l.status = 'active' ${lawdCds ? 'AND l.lawd_cd = ANY($1::text[])' : ''}
        ORDER BY l.last_seen_at DESC, l.listing_id`,
      listingParams,
    );

    const historyByListing = new Map<string, ListingPricePoint[]>();
    if (listingRows.length > 0) {
      const ids = listingRows.map((row) => row.listing_id);
      const { rows: historyRows } = await this.db.query<{
        listing_id: string;
        observed_at: string | Date;
        price_krw: string | number | null;
        deposit_krw: string | number | null;
        monthly_rent_krw: string | number | null;
        change_krw: string | number | null;
        change_pct: string | number | null;
        note: string | null;
      }>(
        `SELECT listing_id, observed_at, price_krw, deposit_krw, monthly_rent_krw, change_krw, change_pct, note
           FROM (
             SELECT h.*, row_number() OVER (PARTITION BY listing_id ORDER BY observed_at DESC) AS rn
               FROM listing_price_history h
              WHERE listing_id = ANY($1::text[])
           ) s
          WHERE rn <= ${Number(historyLimit)}
          ORDER BY listing_id, observed_at`,
        [ids],
      );
      for (const row of historyRows) {
        const list = historyByListing.get(row.listing_id) ?? [];
        list.push({
          observedAt: toIsoTimestamp(row.observed_at),
          priceKrw: row.price_krw === null ? null : Number(row.price_krw),
          depositKrw: row.deposit_krw === null ? null : Number(row.deposit_krw),
          monthlyRentKrw: row.monthly_rent_krw === null ? null : Number(row.monthly_rent_krw),
          changeKrw: row.change_krw === null ? null : Number(row.change_krw),
          changePct: row.change_pct === null ? null : Number(row.change_pct),
          note: row.note,
        });
        historyByListing.set(row.listing_id, list);
      }
    }

    const listings: LiveListing[] = listingRows.map((row) => ({
      listingId: row.listing_id,
      sourceId: row.source_id as ListingSourceId,
      externalId: row.external_id,
      complexId: row.complex_id,
      complexName: row.complex_name,
      lawdCd: row.lawd_cd,
      legalDongCode: row.legal_dong_code,
      dong: row.region_dong ?? row.dong ?? '',
      tradeType: row.trade_type === 'jeonse' ? 'jeonse' : row.trade_type === 'monthly' ? 'monthly' : 'sale',
      propertyType:
        row.property_type === 'officetel' || row.property_type === 'villa' || row.property_type === 'house'
          ? row.property_type
          : 'apartment',
      areaM2: Number(row.area_m2),
      floor: row.floor === null ? null : Number(row.floor),
      totalFloor: row.total_floor === null ? null : Number(row.total_floor),
      priceKrw: row.price_krw === null ? null : Number(row.price_krw),
      depositKrw: row.deposit_krw === null ? null : Number(row.deposit_krw),
      monthlyRentKrw: row.monthly_rent_krw === null ? null : Number(row.monthly_rent_krw),
      pricePerPyeong: Number(row.price_per_pyeong),
      listedAt: toIsoDate(row.listed_at),
      confirmedAt: row.confirmed_at ? toIsoDate(row.confirmed_at) : null,
      agentName: row.agent_name,
      agentType: row.agent_type === 'realtor' || row.agent_type === 'owner' ? row.agent_type : 'unknown',
      urgent: row.urgent,
      description: row.description,
      status: row.status === 'removed' ? 'removed' : 'active',
      firstSeenAt: toIsoTimestamp(row.first_seen_at),
      lastSeenAt: toIsoTimestamp(row.last_seen_at),
      priceHistory: historyByListing.get(row.listing_id) ?? [],
    }));

    const bySource: Record<ListingSourceId, number> = { naver_land: 0, daangn_realestate: 0 };
    for (const row of listings) bySource[row.sourceId] += 1;

    return { listings, references, asOfMonth: latest, generatedAt: now, bySource };
  }

  async createAlertRule(rule: AlertRule, lastMatchedCount: number): Promise<AlertRule> {
    const { rows } = await this.db.query<AlertRuleRow>(
      `INSERT INTO alert_rules
         (rule_id, name, lawd_cds, min_households, area_band, max_discount_pct, min_score, channels, last_matched_count, created_at)
       VALUES ($1, $2, $3::text[], $4, $5, $6, $7, $8::text[], $9, $10)
       ON CONFLICT (rule_id) DO UPDATE
         SET name = EXCLUDED.name,
             lawd_cds = EXCLUDED.lawd_cds,
             min_households = EXCLUDED.min_households,
             area_band = EXCLUDED.area_band,
             max_discount_pct = EXCLUDED.max_discount_pct,
             min_score = EXCLUDED.min_score,
             channels = EXCLUDED.channels,
             last_matched_count = EXCLUDED.last_matched_count,
             updated_at = now()
       RETURNING *`,
      [
        rule.ruleId,
        rule.name,
        rule.lawdCds,
        rule.minHouseholds,
        rule.areaBand,
        rule.maxDiscountPct,
        rule.minScore,
        rule.channels,
        lastMatchedCount,
        rule.createdAt,
      ],
    );
    return rows[0] ? mapAlertRule(rows[0]) : rule;
  }

  async listAlertRules(): Promise<AlertRule[]> {
    const { rows } = await this.db.query<AlertRuleRow>(
      'SELECT * FROM alert_rules ORDER BY created_at DESC, rule_id',
    );
    return rows.map(mapAlertRule);
  }

  async insertBehaviorEvents(records: BehaviorEventRecord[]): Promise<EventInsertResult> {
    if (records.length === 0) return { inserted: 0, duplicates: 0 };

    const dates = [...new Set(records.map((record) => record.occurredAt.slice(0, 10)))];
    for (const date of dates) {
      await this.db.query('SELECT ensure_behavior_partition($1::date)', [date]);
    }

    const columns = [
      'event_id',
      'name',
      'occurred_at',
      'occurred_date',
      'session_id',
      'user_pseudo_id',
      'page',
      'props',
      'schema_version',
      'app_env',
    ];
    const params: unknown[] = [];
    const tuples = records.map((record) => {
      const placeholders = [
        params.push(record.eventId),
        params.push(record.name),
        params.push(record.occurredAt),
        params.push(record.occurredAt.slice(0, 10)),
        params.push(record.sessionId),
        params.push(record.userPseudoId),
        params.push(record.page),
        params.push(JSON.stringify(record.props)),
        params.push(record.schemaVersion),
        params.push(record.appEnv),
      ];
      return `(${placeholders.map((index) => `$${index}`).join(', ')})`;
    });

    const insertSql = `INSERT INTO user_behavior_events (${columns.join(', ')})
      VALUES ${tuples.join(', ')}
      ON CONFLICT (event_id, occurred_date) DO NOTHING
      RETURNING event_id`;

    const { rows } = await this.db.query<{ event_id: string }>(insertSql, params);
    return { inserted: rows.length, duplicates: records.length - rows.length };
  }

  async listBehaviorEvents(filter: EventFilter): Promise<{ rows: BehaviorEventRecord[]; total: number }> {
    const conditions: string[] = [];
    const params: unknown[] = [];
    if (filter.name) {
      params.push(filter.name);
      conditions.push(`name = $${params.length}`);
    }
    if (filter.sessionId) {
      params.push(filter.sessionId);
      conditions.push(`session_id = $${params.length}`);
    }
    if (filter.date) {
      params.push(filter.date);
      conditions.push(`occurred_date = $${params.length}::date`);
    }
    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    params.push(filter.limit, filter.offset);
    const { rows } = await this.db.query<{
      event_id: string;
      name: BehaviorEventRecord['name'];
      occurred_at: string;
      received_at: string;
      session_id: string;
      user_pseudo_id: string;
      page: string;
      props: Record<string, unknown>;
      schema_version: string;
      app_env: string;
      total_count: string;
    }>(
      `SELECT *, count(*) OVER () AS total_count
         FROM user_behavior_events
         ${where}
        ORDER BY occurred_at DESC, event_id
        LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params,
    );

    return {
      total: rows.length === 0 ? 0 : Number(rows[0]!.total_count),
      rows: rows.map((row) => ({
        eventId: row.event_id,
        name: row.name,
        occurredAt: toIsoTimestamp(row.occurred_at),
        receivedAt: toIsoTimestamp(row.received_at),
        sessionId: row.session_id,
        userPseudoId: row.user_pseudo_id,
        page: row.page,
        props: row.props,
        schemaVersion: row.schema_version,
        appEnv: row.app_env,
      })),
    };
  }

  async eventStats(sinceIso: string): Promise<EventStats> {
    const { rows } = await this.db.query<{ name: string; total: string; sessions: string; last_received: string | null }>(
      `SELECT name, count(*)::text AS total, count(DISTINCT session_id)::text AS sessions, max(received_at) AS last_received
         FROM user_behavior_events
        WHERE occurred_at >= $1
        GROUP BY name`,
      [sinceIso],
    );
    const byName: Record<string, number> = {};
    let total = 0;
    let sessions = 0;
    let lastReceivedAt: string | null = null;
    for (const row of rows) {
      const count = Number(row.total);
      byName[row.name] = count;
      total += count;
      sessions = Math.max(sessions, Number(row.sessions));
      if (row.last_received && (!lastReceivedAt || toIsoTimestamp(row.last_received) > lastReceivedAt)) {
        lastReceivedAt = toIsoTimestamp(row.last_received);
      }
    }
    return { total, sessions, byName, lastReceivedAt };
  }

  async close(): Promise<void> {
    const candidate = this.db as unknown as { end?: () => Promise<void> };
    if (typeof candidate.end === 'function') await candidate.end();
  }
}

interface PipelineRunRow {
  run_id: string;
  source_id: string;
  job_type: PipelineRun['jobType'];
  status: PipelineRunStatus;
  started_at: string;
  finished_at: string | null;
  requested_months: number;
  task_total: number;
  task_succeeded: number;
  task_failed: number;
  records_upserted: number;
  records_skipped: number;
  retry_count: number;
  error_summary: string | null;
  triggered_by: string;
}

function mapRun(row: PipelineRunRow): PipelineRun {
  return {
    runId: row.run_id,
    sourceId: row.source_id,
    jobType: row.job_type,
    status: row.status,
    startedAt: toIsoTimestamp(row.started_at),
    finishedAt: row.finished_at ? toIsoTimestamp(row.finished_at) : null,
    requestedMonths: Number(row.requested_months),
    taskTotal: Number(row.task_total),
    taskSucceeded: Number(row.task_succeeded),
    taskFailed: Number(row.task_failed),
    recordsUpserted: Number(row.records_upserted),
    recordsSkipped: Number(row.records_skipped),
    retryCount: Number(row.retry_count),
    errorSummary: row.error_summary,
    triggeredBy: row.triggered_by,
  };
}

export { aggregateMonthly };
