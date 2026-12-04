import { describe, expect, it } from 'vitest';
import {
  DAILY_DEEP_DISCOUNT_PCT,
  DAILY_MIN_CUT_PCT,
  DAILY_NEW_LISTING_DAYS,
  DAILY_WINDOW_HOURS,
  clusterDailySignals,
  dailyChannelLabel,
  extractDailySignals,
  representativeSignal,
} from './daily-signals';
import { buildLiveListingRow, buildMarketReference } from './live-listings';
import type {
  AptTransaction,
  LiveListing,
  LiveListingRow,
  ListingPricePoint,
  ListingSourceId,
  MarketReferenceEntry,
} from './types';

const NOW = '2026-12-03T09:00:00+09:00';
const NOW_MS = Date.parse(NOW);

function isoDaysAgo(days: number, hour = 9): string {
  return new Date(NOW_MS - days * 86_400_000 + (hour - 9) * 3_600_000).toISOString();
}

function dayString(daysAgo: number): string {
  return isoDaysAgo(daysAgo).slice(0, 10);
}

interface ObservationInput {
  daysAgo: number;
  priceKrw: number;
}

interface ListingInput {
  id?: string;
  complexId?: string | null;
  complexName?: string;
  lawdCd?: string;
  areaM2?: number;
  priceKrw: number;
  /** 오래된 순. 마지막 점의 가격이 priceKrw와 같아야 한다. */
  observations: ObservationInput[];
  listedDaysAgo?: number;
  urgent?: boolean;
  sourceId?: ListingSourceId;
  agentType?: 'realtor' | 'owner' | 'unknown';
}

/** 실제 파이프라인과 같은 경로로 행을 만든다(관측 이력 → buildLiveListingRow). */
function makeRow(input: ListingInput, reference?: MarketReferenceEntry): LiveListingRow {
  const history: ListingPricePoint[] = [];
  let previous: number | null = null;
  for (const point of [...input.observations].sort((a, b) => b.daysAgo - a.daysAgo)) {
    const changeKrw = previous === null ? null : point.priceKrw - previous;
    const changePct =
      previous !== null && previous > 0 ? Number((((point.priceKrw - previous) / previous) * 100).toFixed(1)) : null;
    history.push({
      observedAt: point.daysAgo === 0 ? NOW : isoDaysAgo(point.daysAgo),
      priceKrw: point.priceKrw,
      depositKrw: null,
      monthlyRentKrw: null,
      changeKrw,
      changePct,
      note: changePct === null ? '최초 관측' : changePct < 0 ? '인하' : '인상',
    });
    previous = point.priceKrw;
  }

  const sourceId = input.sourceId ?? 'naver_land';
  const first = history[0]!;
  const listing: LiveListing = {
    listingId: `${sourceId}:${input.id ?? 'L-1'}`,
    sourceId,
    externalId: input.id ?? 'L-1',
    complexId: input.complexId === undefined ? 'C-1' : input.complexId,
    complexName: input.complexName ?? '테스트단지',
    lawdCd: input.lawdCd ?? '26290',
    legalDongCode: null,
    dong: '문현동',
    tradeType: 'sale',
    propertyType: 'apartment',
    areaM2: input.areaM2 ?? 84.9,
    floor: 10,
    totalFloor: 20,
    priceKrw: input.priceKrw,
    depositKrw: null,
    monthlyRentKrw: null,
    pricePerPyeong: 0,
    listedAt: dayString(input.listedDaysAgo ?? Math.max(...input.observations.map((row) => row.daysAgo))),
    confirmedAt: null,
    agentName: null,
    agentType: input.agentType ?? 'realtor',
    urgent: input.urgent ?? false,
    description: null,
    status: 'active',
    firstSeenAt: first.observedAt,
    lastSeenAt: NOW,
    priceHistory: history,
  };
  return buildLiveListingRow(listing, reference, NOW);
}

function reference(overrides: Partial<MarketReferenceEntry> = {}): MarketReferenceEntry {
  return {
    complexId: 'C-1',
    areaBand: '60to85',
    medianPriceKrw: 500_000_000,
    medianPricePerPyeong: 19_000_000,
    samples: 8,
    asOfMonth: '2026-09',
    ...overrides,
  };
}

describe('데일리 신호 추출', () => {
  it('창 안의 -1.5% 이상 인하를 호가 인하 신호로 뽑는다', () => {
    const row = makeRow({ priceKrw: 480_000_000, observations: [{ daysAgo: 12, priceKrw: 500_000_000 }, { daysAgo: 1, priceKrw: 480_000_000 }] });
    const signals = extractDailySignals([row], { now: NOW });
    expect(signals).toHaveLength(1);
    expect(signals[0]!.code).toBe('price_cut');
    expect(signals[0]!.changePct).toBe(-4);
    expect(signals[0]!.changeKrw).toBe(-20_000_000);
    expect(signals[0]!.previousPriceKrw).toBe(500_000_000);
    expect(signals[0]!.detectedAt).toBe(isoDaysAgo(1));
    expect(signals[0]!.magnitudePct).toBe(4);
    expect(signals[0]!.sigungu).toBe('남구');
  });

  it('창(72시간) 밖의 인하는 오늘 사건으로 세지 않는다', () => {
    const row = makeRow({ priceKrw: 480_000_000, observations: [{ daysAgo: 20, priceKrw: 500_000_000 }, { daysAgo: 4, priceKrw: 480_000_000 }] });
    expect(extractDailySignals([row], { now: NOW })).toEqual([]);
    expect(DAILY_WINDOW_HOURS).toBe(72);
  });

  it('-1.5% 미만의 작은 인하도 고점 대비 -5% 이상이면 단계 인하로 남긴다', () => {
    const row = makeRow({
      priceKrw: 472_000_000,
      observations: [
        { daysAgo: 25, priceKrw: 500_000_000 },
        { daysAgo: 2, priceKrw: 475_000_000 },
        { daysAgo: 1, priceKrw: 472_000_000 },
      ],
    });
    const signals = extractDailySignals([row], { now: NOW });
    expect(signals).toHaveLength(1);
    expect(signals[0]!.code).toBe('step_cut');
    expect(Math.abs(signals[0]!.changePct!)).toBeLessThan(DAILY_MIN_CUT_PCT);
    expect(signals[0]!.peakCutPct).toBe(-5.6);
    expect(signals[0]!.magnitudePct).toBe(5.6);
  });

  it('이번 창에 처음 관측된 급매는 신규 급매 신호가 된다', () => {
    const row = makeRow({
      priceKrw: 430_000_000,
      listedDaysAgo: 2,
      urgent: true,
      observations: [{ daysAgo: 2, priceKrw: 430_000_000 }],
    });
    const signals = extractDailySignals([row], { now: NOW });
    expect(signals.map((signal) => signal.code)).toEqual(['new_urgent']);
    expect(signals[0]!.detectedAt).toBe(isoDaysAgo(2));
  });

  it('등록 7일이 지난 매물을 처음 봤다면 신규 매물로 세지 않는다', () => {
    const row = makeRow({
      priceKrw: 430_000_000,
      listedDaysAgo: 30,
      urgent: true,
      observations: [{ daysAgo: 1, priceKrw: 430_000_000 }],
    });
    expect(extractDailySignals([row], { now: NOW })).toEqual([]);
    expect(DAILY_NEW_LISTING_DAYS).toBe(7);
  });

  it('신규 저가 매물은 급매 키워드보다 우선해 저가 신호로 센다', () => {
    const withoutReference = makeRow({
      priceKrw: 460_000_000,
      listedDaysAgo: 3,
      urgent: true,
      observations: [{ daysAgo: 1, priceKrw: 460_000_000 }],
    });
    const withReference = makeRow(
      {
        priceKrw: 460_000_000,
        listedDaysAgo: 3,
        urgent: true,
        observations: [{ daysAgo: 1, priceKrw: 460_000_000 }],
      },
      reference(),
    );
    expect(extractDailySignals([withoutReference], { now: NOW })[0]!.code).toBe('new_urgent');

    const signals = extractDailySignals([withReference], { now: NOW });
    expect(signals).toHaveLength(1);
    expect(signals[0]!.code).toBe('deep_discount');
    expect(signals[0]!.discountPct).toBe(-8);
    expect(DAILY_DEEP_DISCOUNT_PCT).toBe(7);
  });

  it('매물 하나는 가장 강한 사건 하나로만 센다', () => {
    // 인하와 급매 키워드를 함께 가진 매물도 신호는 하나다.
    const row = makeRow({
      priceKrw: 470_000_000,
      listedDaysAgo: 2,
      urgent: true,
      observations: [{ daysAgo: 10, priceKrw: 500_000_000 }, { daysAgo: 1, priceKrw: 470_000_000 }],
    });
    const signals = extractDailySignals([row], { now: NOW });
    expect(signals).toHaveLength(1);
    expect(signals[0]!.code).toBe('price_cut');
    expect(signals[0]!.urgent).toBe(true);
  });

  it('전세·월세 매물과 삭제 매물은 대상이 아니다', () => {
    const rent = makeRow({ priceKrw: 300_000_000, observations: [{ daysAgo: 10, priceKrw: 320_000_000 }, { daysAgo: 1, priceKrw: 300_000_000 }] });
    const removed = { ...makeRow({ priceKrw: 480_000_000, observations: [{ daysAgo: 10, priceKrw: 500_000_000 }, { daysAgo: 1, priceKrw: 480_000_000 }] }), status: 'removed' as const };
    const jeonse = { ...rent, tradeType: 'jeonse' as const };
    expect(extractDailySignals([jeonse, removed], { now: NOW })).toEqual([]);
  });
});

describe('데일리 클러스터링', () => {
  const sharedComplexRows = [
    makeRow({ id: 'A', priceKrw: 480_000_000, observations: [{ daysAgo: 10, priceKrw: 500_000_000 }, { daysAgo: 1, priceKrw: 480_000_000 }] }),
    makeRow({ id: 'B', priceKrw: 470_000_000, urgent: true, observations: [{ daysAgo: 9, priceKrw: 500_000_000 }, { daysAgo: 2, priceKrw: 470_000_000 }] }),
    makeRow({ id: 'C', lawdCd: '26290', complexId: 'C-2', complexName: '옆단지', priceKrw: 390_000_000, observations: [{ daysAgo: 9, priceKrw: 400_000_000 }, { daysAgo: 1, priceKrw: 390_000_000 }] }),
    makeRow({ id: 'D', lawdCd: '26350', complexId: 'C-3', complexName: '다른구단지', priceKrw: 700_000_000, observations: [{ daysAgo: 9, priceKrw: 740_000_000 }, { daysAgo: 1, priceKrw: 700_000_000 }] }),
  ];

  it('같은 단지·면적의 신호를 하나로 묶고 채널·총 인하액을 합산한다', () => {
    const signals = extractDailySignals(sharedComplexRows, { now: NOW });
    const clusters = clusterDailySignals(signals);
    const main = clusters.find((cluster) => cluster.complexId === 'C-1' && cluster.areaBand === '60to85')!;
    expect(main.listingCount).toBe(2);
    expect(main.channels).toEqual(['naver_land']);
    expect(main.deepestCutPct).toBe(-6);
    expect(main.totalCutKrw).toBe(20_000_000 + 30_000_000);
    expect(main.urgentCount).toBe(1);
    expect(main.primaryCode).toBe('price_cut');
    expect(representativeSignal(main).changePct).toBe(-6);
  });

  it('같은 구에서 함께 움직인 다른 단지 수를 붙인다', () => {
    const clusters = clusterDailySignals(extractDailySignals(sharedComplexRows, { now: NOW }));
    const main = clusters.find((cluster) => cluster.complexId === 'C-1')!;
    const other = clusters.find((cluster) => cluster.complexId === 'C-2')!;
    const far = clusters.find((cluster) => cluster.complexId === 'C-3')!;
    expect(main.districtComplexCount).toBe(1);
    expect(other.districtComplexCount).toBe(1);
    expect(far.districtComplexCount).toBe(0);
  });

  it('신호가 나타난 날짜를 중복 없이 남긴다', () => {
    const clusters = clusterDailySignals(extractDailySignals(sharedComplexRows, { now: NOW }));
    const main = clusters.find((cluster) => cluster.complexId === 'C-1')!;
    expect(main.appearanceDays).toEqual([isoDaysAgo(2).slice(0, 10), isoDaysAgo(1).slice(0, 10)].sort());
    expect(main.firstDetectedAt).toBe(isoDaysAgo(2));
    expect(main.lastDetectedAt).toBe(isoDaysAgo(1));
  });

  it('세대수 기준정보가 있으면 클러스터에 붙는다', () => {
    const clusters = clusterDailySignals(extractDailySignals(sharedComplexRows, { now: NOW }), {
      householdsByComplexId: { 'C-1': 743 },
    });
    expect(clusters.find((cluster) => cluster.complexId === 'C-1')!.households).toBe(743);
    expect(clusters.find((cluster) => cluster.complexId === 'C-2')!.households).toBeNull();
  });

  it('채널 라벨은 매물 성격으로 보여준다', () => {
    expect(dailyChannelLabel(['naver_land'])).toBe('중개 매물');
    expect(dailyChannelLabel(['daangn_realestate'])).toBe('동네 직거래');
    expect(dailyChannelLabel(['naver_land', 'daangn_realestate'])).toBe('중개·직거래');
  });
});

describe('기준 시세와 신호 연결', () => {
  it('기준 시세 표본이 있으면 할인율이 신호에 실린다', () => {
    const transactions: AptTransaction[] = [];
    const referenceSet = buildMarketReference({ transactions, endMonth: '2026-09' });
    expect(referenceSet.references).toHaveLength(0);

    const row = makeRow(
      { priceKrw: 460_000_000, observations: [{ daysAgo: 10, priceKrw: 480_000_000 }, { daysAgo: 1, priceKrw: 460_000_000 }] },
      reference({ medianPriceKrw: 500_000_000, samples: 5 }),
    );
    const signals = extractDailySignals([row], { now: NOW });
    expect(signals[0]!.discountPct).toBe(-8);
    expect(signals[0]!.referenceSamples).toBe(5);
  });
});
