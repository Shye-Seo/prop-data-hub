import {
  SAMPLE_END_MONTH,
  buildLiveListingRadar,
  buildMarketReference,
  buildSampleLiveListings,
  filterLiveListings,
  liveListingSummary,
  sigunguOf,
  type AreaBandKey,
  type LiveListingRow,
  type LiveListingSummary,
  type ListingSourceId,
} from '@prop/shared';
import { dataset } from './dataset';
import { POPULARITY_BY_ID, passesPopularityFilter } from './popularity';

/**
 * 화면(데모) 실시간 호가 데이터.
 * 서버와 같은 shared 함수로 계산하고, 수집기는 같은 모양의 값을 API로 내려준다.
 * 표본의 등록일·관측일은 화면을 연 시점 기준으로 만들어 '최근에 나온 매물'이 보이게 한다.
 */
const NOW = new Date().toISOString();

const referenceSet = buildMarketReference({
  transactions: dataset.transactions,
  endMonth: SAMPLE_END_MONTH,
});

export const LIVE_RADAR_SET = buildLiveListingRadar({
  listings: buildSampleLiveListings({ asOf: NOW }),
  references: referenceSet.references,
  now: NOW,
});

/** 마지막 수집 시각 표기. 데모는 화면 로드 시각을 수집 시각으로 본다. */
export const LIVE_AS_OF = NOW;

export const LIVE_DISTRICTS = [...new Set(LIVE_RADAR_SET.rows.map((row) => row.lawdCd))].map((lawdCd) => ({
  lawdCd,
  sigungu: sigunguOf(lawdCd),
  count: LIVE_RADAR_SET.rows.filter((row) => row.lawdCd === lawdCd).length,
}));

export interface LiveFilterState {
  lawdCds: string[];
  areaBand: AreaBandKey | 'all';
  sourceIds: ListingSourceId[];
  /** 직전 호가 대비 최소 인하율(%p). 0이면 조건 없음. */
  minCutPct: number;
  /** 시세 대비 최소 할인율(%p). */
  minDiscountPct: number;
  /** 등록 후 N일 이내. 0이면 조건 없음. */
  maxDaysListed: number;
  /** 입지·유동성·가격 흐름 기준을 통과한 단지의 매물만 본다. */
  popularOnly: boolean;
}

export const DEFAULT_LIVE_FILTER: LiveFilterState = {
  lawdCds: [],
  areaBand: 'all',
  sourceIds: [],
  minCutPct: 0,
  minDiscountPct: 0,
  maxDaysListed: 0,
  popularOnly: false,
};

export interface LiveResult {
  rows: LiveListingRow[];
  summary: LiveListingSummary;
}

export function liveResults(filter: LiveFilterState): LiveResult {
  const scoped = filter.popularOnly
    ? LIVE_RADAR_SET.rows.filter((row) => !row.complexId || passesPopularityFilter(POPULARITY_BY_ID.get(row.complexId)))
    : LIVE_RADAR_SET.rows;
  const rows = filterLiveListings(scoped, {
    lawdCds: filter.lawdCds,
    areaBand: filter.areaBand,
    tradeType: 'sale',
    sourceIds: filter.sourceIds,
    minCutPct: filter.minCutPct,
    minDiscountPct: filter.minDiscountPct,
    maxDaysListed: filter.maxDaysListed,
  });
  return { rows, summary: liveListingSummary(rows) };
}
