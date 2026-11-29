import { describe, expect, it } from 'vitest';
import { BUYER_TARGETS } from '@prop/shared';
import {
  BUDGET_OPTIONS,
  DEFAULT_TARGET_FILTER,
  TARGET_DISTRICTS,
  TARGET_LISTINGS,
  TARGET_SUMMARY,
  targetResults,
} from './target-recommend';

describe('화면 타겟 추천', () => {
  it('부산 16개 구·군 호가에 대해 기본 타겟(반려견) 순위를 만든다', () => {
    const ranking = targetResults(DEFAULT_TARGET_FILTER);
    expect(TARGET_LISTINGS.length).toBeGreaterThanOrEqual(40);
    expect(TARGET_DISTRICTS.length).toBe(16);
    expect(ranking.target.id).toBe('pet');
    expect(ranking.items.length).toBeGreaterThan(0);
    expect(ranking.items[0]!.rank).toBe(1);
    expect(ranking.items[0]!.targetScore).toBeGreaterThanOrEqual(ranking.items.at(-1)!.targetScore);
    expect(ranking.items[0]!.reasons.length).toBeGreaterThan(0);
    expect(TARGET_SUMMARY.exclusionText.length).toBeGreaterThan(0);
  });

  it('5개 타겟 모두 결과를 내고 1순위가 달라진다', () => {
    const firsts = BUYER_TARGETS.map((profile) => targetResults({ ...DEFAULT_TARGET_FILTER, target: profile.id }).items[0]);
    for (const item of firsts) expect(item).toBeDefined();
    expect(new Set(firsts.map((item) => item!.listingId)).size).toBeGreaterThan(1);
  });

  it('인기 필터를 끄면 결과가 늘고, 켜면 기준 미달 단지가 빠진다', () => {
    const on = targetResults({ ...DEFAULT_TARGET_FILTER, popularOnly: true });
    const off = targetResults({ ...DEFAULT_TARGET_FILTER, popularOnly: false });
    expect(on.universe.excludedByPopularity).toBeGreaterThan(0);
    expect(on.items.length).toBe(off.items.length - on.universe.excludedByPopularity);
  });

  it('구·평형·예산 조건으로 좁힌다', () => {
    const scoped = targetResults({ ...DEFAULT_TARGET_FILTER, lawdCds: ['26320'] });
    expect(scoped.items.every((item) => item.lawdCd === '26320')).toBe(true);

    const band = targetResults({ ...DEFAULT_TARGET_FILTER, areaBand: 'under60' });
    expect(band.items.every((item) => item.areaM2 <= 60)).toBe(true);

    const budget = targetResults({ ...DEFAULT_TARGET_FILTER, maxPriceKrw: 450_000_000 });
    expect(budget.items.every((item) => item.priceKrw !== null && item.priceKrw <= 450_000_000)).toBe(true);
    expect(BUDGET_OPTIONS.length).toBeGreaterThan(3);
  });
});
