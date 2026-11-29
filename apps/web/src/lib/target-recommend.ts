import {
  AREA_BAND_RANGES,
  DEFAULT_TARGET,
  RADAR_SIGUNGU,
  rankForTarget,
  targetProfile,
  type AreaBandKey,
  type BuyerTargetId,
  type BuyerTargetProfile,
  type TargetRanking,
} from '@prop/shared';
import { LIVE_RADAR_SET } from './live-listings';
import { POPULARITY_BY_ID, POPULARITY_SUMMARY, POPULARITY_EXCLUSION_TEXT, POPULARITY_THRESHOLDS } from './popularity';
import { dataset } from './dataset';

/**
 * 화면(데모) 5대 타겟 추천.
 * 점수·근거 계산은 shared(rankForTarget)가 하고, 이 파일은 화면 필터 상태만 다룬다.
 */
export interface TargetFilterState {
  target: BuyerTargetId;
  /** 구·군 선택. 빈 배열이면 부산 전체. */
  lawdCds: string[];
  areaBand: AreaBandKey | 'all';
  /** 0이면 예산 조건 없음. */
  maxPriceKrw: number;
  /** 인기 떨어지는 매물(입지·유동성·가격 흐름 미달) 제외. 기본 ON. */
  popularOnly: boolean;
}

export const DEFAULT_TARGET_FILTER: TargetFilterState = {
  target: DEFAULT_TARGET,
  lawdCds: [],
  areaBand: 'all',
  maxPriceKrw: 0,
  popularOnly: true,
};

export const TARGET_LISTINGS = LIVE_RADAR_SET.rows.filter((row) => row.tradeType === 'sale');

export const TARGET_DISTRICTS = RADAR_SIGUNGU.map((row) => ({
  ...row,
  count: TARGET_LISTINGS.filter((listing) => listing.lawdCd === row.lawdCd).length,
})).filter((row) => row.count > 0);

export const TARGET_SUMMARY = {
  listings: TARGET_LISTINGS.length,
  complexes: POPULARITY_SUMMARY.complexes,
  excludedComplexes: POPULARITY_SUMMARY.excluded,
  exclusionText: POPULARITY_EXCLUSION_TEXT,
  thresholds: POPULARITY_THRESHOLDS,
};

export const BUDGET_OPTIONS = [
  { value: 0, label: '예산 전체' },
  { value: 300_000_000, label: '3억 이하' },
  { value: 450_000_000, label: '4.5억 이하' },
  { value: 600_000_000, label: '6억 이하' },
  { value: 800_000_000, label: '8억 이하' },
  { value: 1_000_000_000, label: '10억 이하' },
];

export function targetResults(filter: TargetFilterState): TargetRanking {
  const rows = TARGET_LISTINGS.filter((row) => (filter.lawdCds.length === 0 ? true : filter.lawdCds.includes(row.lawdCd)))
    .filter((row) => (filter.areaBand === 'all' ? true : row.areaBand === filter.areaBand))
    .filter((row) => (filter.maxPriceKrw > 0 ? row.priceKrw !== null && row.priceKrw <= filter.maxPriceKrw : true));

  return rankForTarget({
    rows,
    complexes: dataset.complexes,
    popularity: POPULARITY_BY_ID,
    target: filter.target,
    excludeDeclining: filter.popularOnly,
  });
}

export function targetOf(id: BuyerTargetId): BuyerTargetProfile {
  return targetProfile(id);
}

export function areaBandText(band: AreaBandKey | 'all'): string {
  return band === 'all' ? '전체 면적' : AREA_BAND_RANGES[band].label;
}
