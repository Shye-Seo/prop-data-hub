import { describe, expect, it } from 'vitest';
import {
  INFRA_AXES,
  NEUTRAL_INFRA,
  POPULARITY_THRESHOLDS,
  buildPopularitySet,
  computeComplexPopularity,
  describePopularityExclusion,
  infraOf,
  infraScore,
  passesPopularityFilter,
} from './popularity';
import { SAMPLE_COMPLEXES, SAMPLE_END_MONTH, SAMPLE_MONTHS, buildSampleDataset } from './fixtures/sample-dataset';
import { recentMonths } from './metrics';
import type { ApartmentComplex, AptTransaction, ComplexInfra } from './types';

const MONTHS = recentMonths(SAMPLE_END_MONTH, SAMPLE_MONTHS);

function makeComplex(overrides: Partial<ApartmentComplex> = {}): ApartmentComplex {
  return {
    complexId: 'T-001',
    name: '테스트단지',
    legalDongCode: '2629010900',
    lawdCd: '26290',
    builtYear: 2015,
    households: 800,
    representativeAreaM2: 84.9,
    infra: {
      transit: { score: 80, anchor: '테스트역', note: '역 도보 5분' },
      school: { score: 80, anchor: null, note: '초등학교 도보권' },
      park: { score: 80, anchor: '테스트공원', note: '공원 도보권' },
      living: { score: 80, anchor: null, note: '마트 도보권' },
    },
    ...overrides,
  };
}

function makeDeal(month: string, priceKrw: number, overrides: Partial<AptTransaction> = {}): AptTransaction {
  return {
    dealHash: `hash-${month}-${priceKrw}`,
    lawdCd: '26290',
    legalDongCode: '2629010900',
    dong: '문현동',
    aptName: '테스트단지',
    complexId: 'T-001',
    jibun: '',
    builtYear: 2015,
    dealMonth: month,
    dealDate: `${month}-10`,
    floor: 10,
    areaM2: 84.9,
    priceKrw,
    pricePerPyeong: Math.round(priceKrw / (84.9 / 3.305785)),
    dealType: '중개거래',
    canceled: false,
    sourceId: 'molit_apt_trade',
    asOfDate: `${month}-01`,
    collectedAt: `${month}-28T02:00:00.000Z`,
    sourceNote: null,
    ...overrides,
  };
}

describe('입지 인프라 점수', () => {
  it('네 축 평균으로 0~100 점수를 만든다', () => {
    const infra: ComplexInfra = {
      transit: { score: 90, anchor: null, note: '' },
      school: { score: 80, anchor: null, note: '' },
      park: { score: 70, anchor: null, note: '' },
      living: { score: 60, anchor: null, note: '' },
    };
    expect(infraScore(infra)).toBe(75);
    expect(INFRA_AXES).toHaveLength(4);
    expect(infraScore(NEUTRAL_INFRA)).toBe(50);
  });

  it('입지 정보가 없는 단지는 중립값으로 다루고 점수를 만들지 않는다', () => {
    const complex = makeComplex({ infra: undefined });
    expect(infraOf(complex)).toBe(NEUTRAL_INFRA);
    expect(infraOf(undefined)).toBe(NEUTRAL_INFRA);
  });
});

describe('단지 인기·유동성 판정', () => {
  const complex = makeComplex();

  it('최근 12개월 거래가 기준을 넘고 가격이 유지되면 통과한다', () => {
    const transactions = MONTHS.slice(-12).flatMap((month, index) =>
      Array.from({ length: 2 }, (_, slot) => makeDeal(month, 600_000_000 + index * 2_000_000, { dealHash: `ok-${month}-${slot}` })),
    );
    const entry = computeComplexPopularity({ complex, transactions, months: MONTHS });
    expect(entry.volume12m).toBe(24);
    expect(entry.infraScore).toBe(80);
    expect(entry.liquid).toBe(true);
    expect(entry.infraOk).toBe(true);
    expect(entry.exclusionReasons).toEqual([]);
    expect(passesPopularityFilter(entry)).toBe(true);
    expect(entry.turnoverPct).toBeCloseTo(3, 1);
  });

  it('거래가 얇으면 유동성 사유로 제외한다', () => {
    const transactions = MONTHS.slice(-12, -6).map((month, index) => makeDeal(month, 600_000_000, { dealHash: `thin-${index}` }));
    const entry = computeComplexPopularity({ complex, transactions, months: MONTHS });
    expect(entry.volume12m).toBe(6);
    expect(entry.liquid).toBe(false);
    expect(entry.exclusionReasons.join(' ')).toContain('유동성 부족');
    expect(passesPopularityFilter(entry)).toBe(false);
  });

  it('12개월 평당가가 기준보다 떨어지면 장기 하락으로 제외한다', () => {
    const transactions = MONTHS.slice(-12).flatMap((month, index) =>
      Array.from({ length: 2 }, (_, slot) =>
        makeDeal(month, index < 3 ? 700_000_000 : 600_000_000, { dealHash: `fall-${month}-${slot}` }),
      ),
    );
    const entry = computeComplexPopularity({ complex, transactions, months: MONTHS });
    expect(entry.change12mPct).toBeLessThan(POPULARITY_THRESHOLDS.minChange12mPct);
    expect(entry.exclusionReasons.join(' ')).toContain('장기 하락');
  });

  it('입지 점수가 기준 미만이면 입지 사유로 제외한다', () => {
    const weak = makeComplex({
      infra: {
        transit: { score: 30, anchor: null, note: '' },
        school: { score: 30, anchor: null, note: '' },
        park: { score: 30, anchor: null, note: '' },
        living: { score: 30, anchor: null, note: '' },
      },
    });
    const transactions = MONTHS.slice(-12).flatMap((month, index) =>
      Array.from({ length: 2 }, (_, slot) => makeDeal(month, 600_000_000, { dealHash: `weak-${month}-${slot}` })),
    );
    const entry = computeComplexPopularity({ complex: weak, transactions, months: MONTHS });
    expect(entry.infraOk).toBe(false);
    expect(entry.exclusionReasons.join(' ')).toContain('입지');
  });

  it('표본 데이터셋에서 통과·제외 합이 전체 단지 수와 같고 사유를 설명한다', () => {
    const dataset = buildSampleDataset();
    const set = buildPopularitySet({
      complexes: dataset.complexes,
      transactions: dataset.transactions,
      months: MONTHS,
    });
    expect(set.entries).toHaveLength(SAMPLE_COMPLEXES.length);
    expect(set.summary.passing + set.summary.excluded).toBe(SAMPLE_COMPLEXES.length);
    expect(set.summary.excluded).toBeGreaterThan(0);
    expect(describePopularityExclusion(set.entries)).toContain('제외');
    // 입지 정보 없이 통과한 단지는 없다.
    for (const entry of set.entries) {
      if (entry.exclusionReasons.length === 0) expect(entry.infraScore).toBeGreaterThanOrEqual(POPULARITY_THRESHOLDS.minInfraScore);
    }
  });
});
