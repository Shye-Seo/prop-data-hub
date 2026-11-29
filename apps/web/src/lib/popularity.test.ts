import { describe, expect, it } from 'vitest';
import { POPULARITY_BY_ID, POPULARITY_EXCLUSION_TEXT, POPULARITY_SET, POPULARITY_SUMMARY, passesPopularityFilter } from './popularity';
import { SAMPLE_COMPLEXES } from '@prop/shared';

describe('화면 인기·유동성 판정', () => {
  it('모든 표본 단지의 인기 판정을 만들고 통과·제외를 나눈다', () => {
    expect(POPULARITY_SET.entries).toHaveLength(SAMPLE_COMPLEXES.length);
    expect(POPULARITY_SUMMARY.passing + POPULARITY_SUMMARY.excluded).toBe(SAMPLE_COMPLEXES.length);
    expect(POPULARITY_SUMMARY.excluded).toBeGreaterThan(0);
    expect(POPULARITY_EXCLUSION_TEXT).toContain('제외');
    for (const entry of POPULARITY_SET.entries) {
      expect(entry.popularityScore).toBeGreaterThanOrEqual(0);
      expect(entry.popularityScore).toBeLessThanOrEqual(100);
      expect(passesPopularityFilter(entry)).toBe(entry.exclusionReasons.length === 0);
    }
  });

  it('입지·유동성·가격 흐름이 모두 기준을 넘는 단지만 통과한다', () => {
    const passed = [...POPULARITY_BY_ID.values()].filter((entry) => entry.exclusionReasons.length === 0);
    expect(passed.length).toBeGreaterThan(0);
    for (const entry of passed) {
      expect(entry.infraScore).toBeGreaterThanOrEqual(POPULARITY_SET.entries.length > 0 ? 55 : 0);
      expect(entry.volume12m).toBeGreaterThanOrEqual(12);
      expect(entry.change12mPct).toBeGreaterThanOrEqual(-6);
    }
  });
});
