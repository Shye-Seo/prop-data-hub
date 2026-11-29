import { describe, expect, it } from 'vitest';
import {
  BUYER_TARGETS,
  DEFAULT_TARGET,
  liquidityScore,
  newnessScore,
  popularityLabel,
  rankForTarget,
  scaleScore,
  scoreTarget,
  targetProfile,
  valueScore,
  type TargetMetricKey,
} from './target-recommend';
import { buildPopularitySet } from './popularity';
import { buildSampleDataset, SAMPLE_END_MONTH, SAMPLE_MONTHS } from './fixtures/sample-dataset';
import { buildSampleLiveListings } from './fixtures/live-listing-samples';
import { buildLiveListingRadar, buildMarketReference } from './live-listings';
import { recentMonths } from './metrics';
import type { ApartmentComplex, LiveListingRow } from './types';

const NOW = '2026-11-29T09:00:00.000Z';
const MONTHS = recentMonths(SAMPLE_END_MONTH, SAMPLE_MONTHS);

function makeComplex(overrides: Partial<ApartmentComplex> = {}): ApartmentComplex {
  return {
    complexId: 'T-001',
    name: '테스트단지',
    legalDongCode: '2629010900',
    lawdCd: '26290',
    builtYear: 2018,
    households: 1200,
    representativeAreaM2: 84.9,
    infra: {
      transit: { score: 90, anchor: '테스트역', note: '역 도보 3분' },
      school: { score: 88, anchor: '테스트초', note: '초품아' },
      park: { score: 92, anchor: '테스트공원', note: '공원 도보 2분' },
      living: { score: 84, anchor: null, note: '마트 도보 5분' },
    },
    ...overrides,
  };
}

function makeRow(overrides: Partial<LiveListingRow> = {}): LiveListingRow {
  return {
    listingId: 'naver_land:T-1',
    sourceId: 'naver_land',
    externalId: 'T-1',
    complexId: 'T-001',
    complexName: '테스트단지',
    lawdCd: '26290',
    legalDongCode: '2629010900',
    dong: '문현동',
    tradeType: 'sale',
    propertyType: 'apartment',
    areaM2: 84.9,
    floor: 10,
    totalFloor: 20,
    priceKrw: 600_000_000,
    depositKrw: null,
    monthlyRentKrw: null,
    pricePerPyeong: 23_400_000,
    listedAt: '2026-11-20',
    confirmedAt: '2026-11-21',
    agentName: '테스트공인중개사',
    agentType: 'realtor',
    urgent: false,
    description: null,
    status: 'active',
    firstSeenAt: '2026-11-20T09:00:00.000Z',
    lastSeenAt: NOW,
    priceHistory: [],
    areaBand: '60to85',
    medianPriceKrw: 620_000_000,
    medianPricePerPyeong: 24_000_000,
    referenceSamples: 8,
    discountPct: -3.2,
    cutPct: null,
    cutKrw: null,
    peakCutPct: null,
    daysListed: 9,
    daysSinceCut: null,
    liveScore: 55,
    grade: 'good',
    signals: [],
    asOf: NOW,
    ...overrides,
  };
}

describe('타겟 프로파일', () => {
  it('5대 타겟이 정해진 순서와 가중치 합 100으로 존재한다', () => {
    expect(BUYER_TARGETS.map((row) => row.id)).toEqual(['pet', 'family', 'single', 'newlywed', 'long_term']);
    for (const profile of BUYER_TARGETS) {
      const total = Object.values(profile.weights).reduce((sum, value) => sum + value, 0);
      expect(total).toBe(100);
      expect(profile.label.length).toBeGreaterThan(0);
      expect(profile.emoji.length).toBeGreaterThan(0);
    }
    expect(DEFAULT_TARGET).toBe('pet');
    expect(targetProfile('single').id).toBe('single');
    expect(targetProfile('nope' as never).id).toBe('pet');
  });

  it('타겟별 최우선 지표가 요구사항과 같다', () => {
    const top = (keyword: TargetMetricKey) => (profile: (typeof BUYER_TARGETS)[number]) =>
      Math.max(...BUYER_TARGETS.map((row) => row.weights[keyword])) === profile.weights[keyword];
    const pet = BUYER_TARGETS.find((row) => row.id === 'pet')!;
    const family = BUYER_TARGETS.find((row) => row.id === 'family')!;
    const single = BUYER_TARGETS.find((row) => row.id === 'single')!;
    expect(top('park')(pet)).toBe(true);
    expect(top('school')(family)).toBe(true);
    expect(top('transit')(single)).toBe(true);
    expect(family.weights.scale).toBeGreaterThanOrEqual(10);
    expect(BUYER_TARGETS.find((row) => row.id === 'newlywed')!.weights.value).toBeGreaterThanOrEqual(20);
    expect(BUYER_TARGETS.find((row) => row.id === 'long_term')!.weights.scale).toBeGreaterThanOrEqual(18);
  });
});

describe('지표 정규화', () => {
  it('준공연도·세대수·거래량·가격 메리트를 0~100으로 만든다', () => {
    expect(newnessScore(1980)).toBeLessThan(newnessScore(2000));
    expect(newnessScore(2025)).toBe(100);
    expect(scaleScore(300)).toBeLessThan(scaleScore(1000));
    expect(scaleScore(5000)).toBe(100);
    expect(liquidityScore(0)).toBe(0);
    expect(liquidityScore(18)).toBe(50);
    expect(liquidityScore(40)).toBe(100);
    expect(valueScore(-12, null)).toBeGreaterThan(valueScore(-3, null));
    expect(valueScore(-3, -6)).toBeGreaterThan(valueScore(-3, null));
  });
});

describe('타겟 점수·이유', () => {
  it('타겟에 따라 같은 매물의 점수와 근거가 달라진다', () => {
    const parkHeavy = makeComplex({
      infra: {
        transit: { score: 40, anchor: null, note: '버스 중심' },
        school: { score: 40, anchor: null, note: '학군 보통' },
        park: { score: 98, anchor: '수변공원', note: '수변 산책로 도보 2분' },
        living: { score: 60, anchor: null, note: '마트 차량 5분' },
      },
    });
    const row = makeRow();
    const pet = scoreTarget({ listing: row, complex: parkHeavy }, targetProfile('pet'));
    const family = scoreTarget({ listing: row, complex: parkHeavy }, targetProfile('family'));
    expect(pet.score).toBeGreaterThan(family.score);
    expect(pet.reasons[0]).toContain('수변 산책로');
    expect(pet.components.map((row) => row.key)).toEqual([
      'park',
      'school',
      'transit',
      'living',
      'areaFit',
      'newness',
      'scale',
      'liquidity',
      'value',
    ]);
    expect(pet.components.find((item) => item.key === 'park')!.points).toBeGreaterThan(
      family.components.find((item) => item.key === 'park')!.points,
    );
  });

  it('약한 축은 주의 문구로 남긴다', () => {
    const noSchool = makeComplex({
      infra: {
        transit: { score: 80, anchor: null, note: '' },
        school: { score: 30, anchor: null, note: '학군 취약' },
        park: { score: 80, anchor: null, note: '' },
        living: { score: 80, anchor: null, note: '' },
      },
    });
    const result = scoreTarget({ listing: makeRow(), complex: noSchool }, targetProfile('family'));
    expect(result.cautions.length).toBeGreaterThan(0);
    expect(result.cautions.join(' ')).toContain('학군');
  });
});

describe('타겟 추천 순위', () => {
  const dataset = buildSampleDataset();
  const popularity = buildPopularitySet({
    complexes: dataset.complexes,
    transactions: dataset.transactions,
    months: MONTHS,
  });
  const references = buildMarketReference({ transactions: dataset.transactions, endMonth: SAMPLE_END_MONTH });
  const radar = buildLiveListingRadar({
    listings: buildSampleLiveListings({ asOf: NOW }),
    references: references.references,
    now: NOW,
  });

  it('부산 16개 구·군 호가에 대해 타겟별 순위를 매긴다', () => {
    expect(radar.rows.length).toBeGreaterThanOrEqual(40);
    expect(new Set(radar.rows.map((row) => row.lawdCd)).size).toBe(16);
    for (const profile of BUYER_TARGETS) {
      const ranking = rankForTarget({
        rows: radar.rows,
        complexes: dataset.complexes,
        popularity: popularity.byComplexId,
        target: profile.id,
        excludeDeclining: true,
      });
      expect(ranking.items.length).toBeGreaterThan(10);
      expect(ranking.items[0]!.rank).toBe(1);
      expect(ranking.items[0]!.targetScore).toBeGreaterThanOrEqual(ranking.items.at(-1)!.targetScore);
      for (const item of ranking.items) {
        expect(item.reasons.length).toBeGreaterThan(0);
        expect(item.targetScore).toBeGreaterThanOrEqual(0);
        expect(item.targetScore).toBeLessThanOrEqual(100);
        expect(item.popularity?.exclusionReasons ?? []).toEqual([]);
      }
    }
  });

  it('인기 필터를 켜면 기준 미달 단지의 매물만 빠진다', () => {
    const off = rankForTarget({
      rows: radar.rows,
      complexes: dataset.complexes,
      popularity: popularity.byComplexId,
      target: 'pet',
    });
    const on = rankForTarget({
      rows: radar.rows,
      complexes: dataset.complexes,
      popularity: popularity.byComplexId,
      target: 'pet',
      excludeDeclining: true,
    });
    expect(on.universe.excludedByPopularity).toBeGreaterThan(0);
    expect(on.items.length).toBe(off.items.length - on.universe.excludedByPopularity);
    const keptIds = new Set(on.items.map((item) => item.listingId));
    for (const item of off.items) {
      const entry = item.complexId ? popularity.byComplexId.get(item.complexId) : undefined;
      if (entry && entry.exclusionReasons.length > 0) expect(keptIds.has(item.listingId)).toBe(false);
    }
  });

  it('혼자 살 집은 소형, 아이 키우는 집은 중대형 비중이 더 높다', () => {
    const single = rankForTarget({
      rows: radar.rows,
      complexes: dataset.complexes,
      popularity: popularity.byComplexId,
      target: 'single',
      limit: 8,
    });
    const family = rankForTarget({
      rows: radar.rows,
      complexes: dataset.complexes,
      popularity: popularity.byComplexId,
      target: 'family',
      limit: 8,
    });
    const medianArea = (items: typeof single.items) =>
      [...items.map((item) => item.areaM2)].sort((a, b) => a - b)[Math.floor(items.length / 2)]!;
    expect(medianArea(single.items)).toBeLessThan(medianArea(family.items));
  });

  it('인기 등급 문구를 붙인다', () => {
    const entry = popularity.byComplexId.get('MOLIT-26290-001');
    expect(popularityLabel(entry)).toContain('인기');
    expect(popularityLabel(undefined)).toBe('인기 정보 없음');
  });
});
