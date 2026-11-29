import {
  POPULARITY_THRESHOLDS,
  buildPopularitySet,
  describePopularityExclusion,
  passesPopularityFilter,
  type ComplexPopularity,
} from '@prop/shared';
import { MONTHS, dataset } from './dataset';

/**
 * 화면(데모) 인기·유동성 판정.
 *
 * API·테스트와 같은 shared 함수(buildPopularitySet)를 브라우저에서 한 번만 실행한다.
 * 표본 단지 59곳의 12개월 거래·평당가 흐름·입지 점수를 묶어 인기 등급을 만든다.
 */
export const POPULARITY_SET = buildPopularitySet({
  complexes: dataset.complexes,
  transactions: dataset.transactions,
  months: MONTHS,
});

export const POPULARITY_BY_ID: Map<string, ComplexPopularity> = POPULARITY_SET.byComplexId;

export const POPULARITY_SUMMARY = POPULARITY_SET.summary;

export const POPULARITY_EXCLUSION_TEXT = describePopularityExclusion(POPULARITY_SET.entries);

export { POPULARITY_THRESHOLDS, passesPopularityFilter };
export type { ComplexPopularity };
