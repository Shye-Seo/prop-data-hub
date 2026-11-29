import { describe, expect, it } from 'vitest';
import {
  LIVE_MIN_REFERENCE_SAMPLES,
  buildLiveListingRadar,
  buildLiveListingRow,
  buildMarketReference,
  createLiveListing,
  describeLiveListingChange,
  diffListingSnapshots,
  filterLiveListings,
  hasUrgentKeyword,
  liveListingSummary,
  marketReferenceKey,
  referenceFor,
  scoreLiveListing,
  sortLiveListingRows,
  type LiveListingFilter,
  type LiveListingInput,
} from './live-listings';
import { SAMPLE_END_MONTH, buildSampleDataset } from './fixtures/sample-dataset';
import { buildSampleLiveListings } from './fixtures/live-listing-samples';
import { pricePerPyeongKrw, shiftMonth } from './metrics';
import { areaBandOf } from './radar';
import { median } from './metrics';
import type { AptTransaction, LiveListing, ListingPricePoint } from './types';

const NOW = '2026-11-29T09:00:00.000Z';

function makeDeal(overrides: Partial<AptTransaction> = {}): AptTransaction {
  return {
    dealHash: `hash-${Math.random().toString(36).slice(2, 12)}`,
    lawdCd: '26290',
    legalDongCode: '2629010900',
    dong: '문현동',
    aptName: '테스트단지',
    complexId: 'T-001',
    jibun: '',
    builtYear: 2015,
    dealMonth: '2026-09',
    dealDate: '2026-09-10',
    floor: 12,
    areaM2: 84.9,
    priceKrw: 600_000_000,
    pricePerPyeong: pricePerPyeongKrw(600_000_000, 84.9),
    dealType: '중개거래',
    canceled: false,
    sourceId: 'molit_apt_trade',
    asOfDate: '2026-09-01',
    collectedAt: '2026-10-01T02:00:00.000Z',
    sourceNote: null,
    ...overrides,
  };
}

function makeListing(overrides: Partial<LiveListingInput> = {}) {
  return createLiveListing({
    sourceId: 'naver_land',
    externalId: 'NV-1',
    complexId: 'T-001',
    complexName: '테스트단지',
    lawdCd: '26290',
    legalDongCode: '2629010900',
    dong: '문현동',
    areaM2: 84.9,
    priceKrw: 570_000_000,
    listedAt: '2026-11-25',
    agentName: '테스트공인중개사',
    description: '남향 · 급매',
    observedAt: NOW,
    ...overrides,
  });
}

function withHistory(listing: LiveListing, points: Array<{ daysAgo: number; priceKrw: number }>): LiveListing {
  const history: ListingPricePoint[] = points
    .slice()
    .sort((a, b) => b.daysAgo - a.daysAgo)
    .reduce<ListingPricePoint[]>((acc, point) => {
      const previous = acc.length > 0 ? acc[acc.length - 1]!.priceKrw : null;
      const changeKrw = previous !== null ? point.priceKrw - previous : null;
      const changePct =
        previous !== null && previous > 0 ? Number((((point.priceKrw - previous) / previous) * 100).toFixed(1)) : null;
      acc.push({
        observedAt: new Date(Date.parse(NOW) - point.daysAgo * 86_400_000).toISOString(),
        priceKrw: point.priceKrw,
        depositKrw: null,
        monthlyRentKrw: null,
        changeKrw,
        changePct,
        note: previous === null ? '최초 관측' : changeKrw !== null && changeKrw < 0 ? '인하' : '인상',
      });
      return acc;
    }, []);
  return { ...listing, priceHistory: history, lastSeenAt: NOW };
}

function reference(complexId = 'T-001', areaM2 = 84.9, priceKrw = 600_000_000) {
  return {
    complexId,
    areaBand: areaBandOf(areaM2),
    medianPriceKrw: priceKrw,
    medianPricePerPyeong: pricePerPyeongKrw(priceKrw, areaM2),
    samples: 5,
    asOfMonth: '2026-09',
  };
}

describe('실시간 호가 매물 정규화', () => {
  it('매물 키·평당가·급매 키워드·첫 관측 이력을 만든다', () => {
    const listing = makeListing();
    expect(listing.listingId).toBe('naver_land:NV-1');
    expect(listing.pricePerPyeong).toBe(pricePerPyeongKrw(570_000_000, 84.9));
    expect(listing.urgent).toBe(true);
    expect(listing.priceHistory).toHaveLength(1);
    expect(listing.priceHistory[0]?.note).toBe('최초 관측');
    expect(listing.listedAt).toBe('2026-11-25');
    expect(listing.status).toBe('active');
  });

  it('설명에 급매·급처 키워드가 없으면 급매로 보지 않는다', () => {
    expect(hasUrgentKeyword('급매 · 즉시 입주')).toBe(true);
    expect(hasUrgentKeyword('가격 조정했습니다')).toBe(true);
    expect(hasUrgentKeyword('남향 · 조용한 단지')).toBe(false);
    expect(hasUrgentKeyword(null)).toBe(false);
    expect(makeListing({ description: '남향 · 조용한 단지' }).urgent).toBe(false);
  });

  it('매매 호가가 없으면 보증금으로 평당가를 계산한다(전세·월세 매물)', () => {
    const listing = makeListing({ tradeType: 'jeonse', priceKrw: null, depositKrw: 400_000_000 });
    expect(listing.pricePerPyeong).toBe(pricePerPyeongKrw(400_000_000, 84.9));
  });
});

describe('기준 시세(단지·면적 구간 중위가)', () => {
  const deals = [
    makeDeal({ priceKrw: 610_000_000, areaM2: 84.9 }),
    makeDeal({ priceKrw: 590_000_000, areaM2: 84.97 }),
    makeDeal({ priceKrw: 600_000_000, areaM2: 84.5 }),
    // 면적 구간이 다르면(59㎡) 따로 집계된다.
    makeDeal({ priceKrw: 430_000_000, areaM2: 59.9 }),
    makeDeal({ priceKrw: 432_000_000, areaM2: 59.8 }),
    makeDeal({ priceKrw: 428_000_000, areaM2: 59.95 }),
    // 해제 거래는 제외.
    makeDeal({ priceKrw: 100_000_000, areaM2: 84.9, canceled: true }),
    // 6개월 밖(2025-12)은 제외.
    makeDeal({ priceKrw: 900_000_000, areaM2: 84.9, dealMonth: '2025-12' }),
  ];

  it('같은 단지·면적 구간의 최근 6개월 중위가를 만든다', () => {
    const set = buildMarketReference({ transactions: deals, endMonth: '2026-09' });
    const entry = set.byKey.get(marketReferenceKey('T-001', 84.9));
    expect(entry).toBeDefined();
    expect(entry?.samples).toBe(3);
    expect(entry?.medianPriceKrw).toBe(600_000_000);
    expect(entry?.asOfMonth).toBe('2026-09');

    const small = set.byKey.get(marketReferenceKey('T-001', 59.9));
    expect(small?.medianPriceKrw).toBe(430_000_000);
  });

  it('표본이 3건 미만이면 기준 시세를 만들지 않는다', () => {
    const set = buildMarketReference({ transactions: deals.slice(0, 2), endMonth: '2026-09' });
    expect(set.references).toHaveLength(0);
    expect(set.byKey.size).toBe(0);
    expect(LIVE_MIN_REFERENCE_SAMPLES).toBe(3);
  });

  it('referenceFor는 단지·면적 구간으로 찾고, 없는 조합은 undefined를 준다', () => {
    const set = buildMarketReference({ transactions: deals, endMonth: '2026-09' });
    expect(referenceFor(set.byKey, 'T-001', 84.9)?.medianPriceKrw).toBe(600_000_000);
    expect(referenceFor(set.references, 'T-001', 59.9)?.medianPriceKrw).toBe(430_000_000);
    expect(referenceFor(set.references, 'T-999', 84.9)).toBeUndefined();
    expect(referenceFor(set.references, null, 84.9)).toBeUndefined();
  });

  it('샘플 데이터셋에서 6개 구 단지의 기준 시세를 만든다', () => {
    const dataset = buildSampleDataset();
    const set = buildMarketReference({ transactions: dataset.transactions, endMonth: SAMPLE_END_MONTH });
    expect(set.references.length).toBeGreaterThan(30);
    expect(set.references.every((row) => row.samples >= 3)).toBe(true);
    expect(set.asOfMonth).toBe(SAMPLE_END_MONTH);
  });
});

describe('실시간 급매 판정', () => {
  it('기준 시세 대비 할인율과 직전 관측 대비 인하율을 계산한다', () => {
    const listing = withHistory(makeListing({ listedAt: '2026-11-05' }), [
      { daysAgo: 14, priceKrw: 600_000_000 },
      { daysAgo: 2, priceKrw: 570_000_000 },
    ]);
    const row = buildLiveListingRow(listing, reference(), NOW);
    expect(row.medianPriceKrw).toBe(600_000_000);
    expect(row.discountPct).toBe(-5);
    expect(row.cutPct).toBe(-5);
    expect(row.cutKrw).toBe(-30_000_000);
    expect(row.peakCutPct).toBe(-5);
    expect(row.daysListed).toBe(24);
    expect(row.daysSinceCut).toBe(2);
    expect(row.areaBand).toBe('60to85');
    expect(row.liveScore).toBeGreaterThanOrEqual(50);
  });

  it('여러 번 나눠 내린 매물은 관측 최고가 대비 누적 인하와 단계 인하 신호를 남긴다', () => {
    const listing = withHistory(makeListing({ listedAt: '2026-11-01' }), [
      { daysAgo: 20, priceKrw: 640_000_000 },
      { daysAgo: 12, priceKrw: 620_000_000 },
      { daysAgo: 1, priceKrw: 580_000_000 },
    ]);
    const row = buildLiveListingRow(listing, reference(), NOW);
    expect(row.cutPct).toBe(-6.5);
    expect(row.peakCutPct).toBe(-9.4);
    expect(row.signals.some((signal) => signal.code === 'step_cut')).toBe(true);
  });

  it('기준 시세가 없으면 할인율은 null이고 기준 표본 없음 신호를 남긴다', () => {
    const row = buildLiveListingRow(makeListing({ complexId: null, areaM2: 39.6, priceKrw: 168_000_000 }), undefined, NOW);
    expect(row.medianPriceKrw).toBeNull();
    expect(row.discountPct).toBeNull();
    expect(row.referenceSamples).toBe(0);
    expect(row.signals.some((signal) => signal.code === 'thin_reference')).toBe(true);
  });

  it('인하가 아니라 인상이면 인하 점수를 주지 않고 인상 문구를 남긴다', () => {
    const listing = withHistory(makeListing({ listedAt: '2026-11-10' }), [
      { daysAgo: 10, priceKrw: 550_000_000 },
      { daysAgo: 1, priceKrw: 580_000_000 },
    ]);
    const row = buildLiveListingRow(listing, reference(), NOW);
    expect(row.cutPct).toBe(5.5);
    expect(row.signals.some((signal) => signal.code === 'price_cut' && signal.points === 0)).toBe(true);
    expect(row.signals.find((signal) => signal.code === 'price_cut')?.detail).toContain('인상');
  });

  it('오래 게시된 매물은 장기 게시 신호를 받고 신선도 점수가 줄어든다', () => {
    const fresh = buildLiveListingRow(makeListing({ listedAt: '2026-11-28' }), reference(), NOW);
    const stale = buildLiveListingRow(makeListing({ externalId: 'NV-2', listedAt: '2026-08-01' }), reference(), NOW);
    expect(fresh.daysListed).toBe(1);
    expect(stale.daysListed).toBe(120);
    expect(stale.signals.some((signal) => signal.code === 'stale')).toBe(true);
    expect(fresh.liveScore).toBeGreaterThan(stale.liveScore);
  });

  it('점수는 시세 할인 40 + 인하 30 + 신선도 15 + 급매 10 + 직거래 5를 넘지 않는다', () => {
    const result = scoreLiveListing({
      discountPct: -18,
      cutPct: -8,
      peakCutPct: -12,
      daysListed: 1,
      urgent: true,
      agentType: 'owner',
      hasReference: true,
    });
    expect(result.score).toBe(100);
    expect(result.grade).toBe('strong');
    expect(result.signals.filter((signal) => signal.points > 0)).toHaveLength(5);
  });

  it('직거래 매물은 직거래 신호를 받고 중개 매물은 받지 않는다', () => {
    const direct = buildLiveListingRow(makeListing({ externalId: 'DG-1', agentName: null, agentType: 'owner' }), reference(), NOW);
    const brokered = buildLiveListingRow(makeListing(), reference(), NOW);
    expect(direct.signals.some((signal) => signal.code === 'direct_trade')).toBe(true);
    expect(brokered.signals.some((signal) => signal.code === 'direct_trade')).toBe(false);
  });

  it('레이더는 삭제된 매물을 빼고 점수순으로 정렬한다', () => {
    const cheap = withHistory(makeListing({ externalId: 'NV-CHEAP', priceKrw: 520_000_000, listedAt: '2026-11-28' }), [
      { daysAgo: 10, priceKrw: 560_000_000 },
      { daysAgo: 1, priceKrw: 520_000_000 },
    ]);
    const plain = makeListing({ externalId: 'NV-PLAIN', priceKrw: 610_000_000, listedAt: '2026-08-01', description: '조용한 단지' });
    const removed = { ...makeListing({ externalId: 'NV-OLD' }), status: 'removed' as const };
    const set = buildLiveListingRadar({
      listings: [plain, removed, cheap],
      references: [reference()],
      now: NOW,
    });
    expect(set.rows).toHaveLength(2);
    expect(set.rows[0]?.externalId).toBe('NV-CHEAP');
    expect(set.universe.listings).toBe(2);
    expect(set.universe.bySource.naver_land).toBe(2);
    expect(set.universe.referenceGroups).toBe(1);
  });
});

describe('실시간 호가 필터·요약', () => {
  const listings: LiveListing[] = [
    withHistory(makeListing({ externalId: 'A', lawdCd: '26290', priceKrw: 540_000_000, listedAt: '2026-11-28', areaM2: 84.9 }), [
      { daysAgo: 10, priceKrw: 600_000_000 },
      { daysAgo: 1, priceKrw: 540_000_000 },
    ]),
    withHistory(makeListing({ externalId: 'B', lawdCd: '26230', priceKrw: 410_000_000, listedAt: '2026-11-18', areaM2: 59.9 }), [
      { daysAgo: 12, priceKrw: 420_000_000 },
      { daysAgo: 4, priceKrw: 410_000_000 },
    ]),
    makeListing({ externalId: 'C', sourceId: 'daangn_realestate', lawdCd: '26500', complexId: null, areaM2: 39.6, priceKrw: 168_000_000, listedAt: '2026-09-01', agentType: 'owner', agentName: null, tradeType: 'sale' }),
  ];
  const set = buildLiveListingRadar({ listings, references: [reference(), reference('T-001', 59.9, 430_000_000)], now: NOW });

  it('구·면적·채널로 거른다', () => {
    expect(filterLiveListings(set.rows, { lawdCds: ['26290'] })).toHaveLength(1);
    expect(filterLiveListings(set.rows, { areaBand: 'under60' })).toHaveLength(2);
    expect(filterLiveListings(set.rows, { areaBand: '60to85' })).toHaveLength(1);
    expect(filterLiveListings(set.rows, { sourceIds: ['daangn_realestate'] })).toHaveLength(1);
    expect(filterLiveListings(set.rows, { tradeType: 'jeonse' })).toHaveLength(0);
  });

  it('시세 대비 할인율·직전 인하율 조건으로 거른다', () => {
    const deepDiscount = filterLiveListings(set.rows, { minDiscountPct: 8 });
    expect(deepDiscount.map((row) => row.externalId)).toEqual(['A']);
    const cuts = filterLiveListings(set.rows, { minCutPct: 5 });
    expect(cuts.map((row) => row.externalId)).toEqual(['A']);
  });

  it('게시 기간과 인하 관측 시점으로 거른다', () => {
    expect(filterLiveListings(set.rows, { maxDaysListed: 7 }).map((row) => row.externalId)).toEqual(['A']);
    expect(filterLiveListings(set.rows, { cutWithinDays: 2 }).map((row) => row.externalId)).toEqual(['A']);
  });

  it('요약은 인하·직거래·신규 건수와 중위 인하율을 낸다', () => {
    const summary = liveListingSummary(set.rows);
    expect(summary.count).toBe(3);
    expect(summary.cutCount).toBe(2);
    expect(summary.directCount).toBe(1);
    expect(summary.newCount7d).toBe(1);
    expect(summary.maxCutPct).toBe(-10);
    // median()은 앱 전체 관례대로 정수로 반올림한다(-10과 -2.4의 중위 -6.2 → -6).
    expect(summary.medianCutPct).toBe(-6);
    expect(summary.bySource.naver_land).toBe(2);
    expect(summary.bySource.daangn_realestate).toBe(1);
  });

  it('정렬은 점수 → 인하율 → 게시 기간 순이다', () => {
    const sorted = sortLiveListingRows(set.rows);
    expect(sorted[0]?.liveScore).toBeGreaterThanOrEqual(sorted[1]!.liveScore);
    const filter: LiveListingFilter = { minScore: 0, limit: 1, offset: 1 };
    expect(filterLiveListings(set.rows, filter)).toHaveLength(1);
  });
});

describe('수집 스냅샷 비교(인하 감지)', () => {
  const previous = [
    makeListing({ externalId: 'A', priceKrw: 600_000_000 }),
    makeListing({ externalId: 'B', priceKrw: 500_000_000 }),
    makeListing({ externalId: 'C', priceKrw: 450_000_000 }),
  ];

  it('신규·가격 변동·삭제를 나누고 관측 기록은 신규·변동만 남긴다', () => {
    const current = [
      withHistory(makeListing({ externalId: 'A', priceKrw: 570_000_000 }), [
        { daysAgo: 2, priceKrw: 600_000_000 },
        { daysAgo: 0, priceKrw: 570_000_000 },
      ]),
      makeListing({ externalId: 'B', priceKrw: 500_000_000 }),
      makeListing({ externalId: 'D', priceKrw: 380_000_000 }),
    ];
    const diff = diffListingSnapshots(previous, current, NOW);
    expect(diff.added.map((row) => row.externalId)).toEqual(['D']);
    expect(diff.changed.map((row) => row.listing.externalId)).toEqual(['A']);
    expect(diff.priceCut).toHaveLength(1);
    expect(diff.priceCut[0]?.changePct).toBe(-5);
    expect(diff.priceCut[0]?.changeKrw).toBe(-30_000_000);
    expect(diff.priceUp).toHaveLength(0);
    expect(diff.unchanged).toBe(1);
    expect(diff.removed.map((row) => row.listingId)).toEqual(['naver_land:C']);
    expect(diff.observations.map((row) => row.listingId)).toEqual(['naver_land:A', 'naver_land:D']);
    expect(diff.observations[0]?.note).toBe('인하');
    expect(diff.observations[1]?.note).toBe('최초 관측');
  });

  it('가격이 오른 경우도 기록하되 priceUp으로 나눈다', () => {
    const current = [makeListing({ externalId: 'A', priceKrw: 630_000_000 })];
    const diff = diffListingSnapshots(previous, current, NOW);
    expect(diff.priceUp).toHaveLength(1);
    expect(diff.priceUp[0]?.changePct).toBe(5);
    expect(diff.priceCut).toHaveLength(0);
    expect(diff.observations[0]?.note).toBe('인상');
  });

  it('변동 문장은 인하·인상·변동 없음으로 구분한다', () => {
    expect(describeLiveListingChange(-3.4)).toBe('직전 호가 대비 3.4% 인하');
    expect(describeLiveListingChange(2)).toBe('직전 호가 대비 2.0% 인상');
    expect(describeLiveListingChange(0)).toBe('호가 변동 없음');
  });
});

describe('실시간 호가 샘플 표본', () => {
  it('두 채널·여러 구의 매물을 만들고 같은 기준 시각이면 같은 결과를 낸다', () => {
    const first = buildSampleLiveListings({ asOf: NOW });
    const second = buildSampleLiveListings({ asOf: NOW });
    expect(first.length).toBeGreaterThanOrEqual(24);
    expect(new Set(first.map((row) => row.sourceId))).toEqual(new Set(['naver_land', 'daangn_realestate']));
    expect(new Set(first.map((row) => row.lawdCd)).size).toBeGreaterThanOrEqual(5);
    expect(first.some((row) => row.priceHistory.length >= 2)).toBe(true);
    expect(first.filter((row) => row.urgent).length).toBeGreaterThan(0);
    expect(first.map((row) => row.listingId)).toEqual(second.map((row) => row.listingId));
    expect(first.map((row) => row.priceKrw)).toEqual(second.map((row) => row.priceKrw));
  });

  it('샘플 표본으로 레이더를 만들면 점수·인하율이 모두 계산된다', () => {
    const dataset = buildSampleDataset();
    const referenceSet = buildMarketReference({ transactions: dataset.transactions, endMonth: SAMPLE_END_MONTH });
    const set = buildLiveListingRadar({
      listings: buildSampleLiveListings({ asOf: NOW }),
      references: referenceSet.references,
      now: NOW,
    });
    expect(set.rows.length).toBeGreaterThanOrEqual(24);
    expect(set.rows.some((row) => row.grade === 'strong')).toBe(true);
    expect(set.rows.some((row) => row.discountPct !== null && row.discountPct < -5)).toBe(true);
    expect(set.rows.some((row) => row.cutPct !== null && row.cutPct < 0)).toBe(true);
    expect(set.rows.every((row) => row.liveScore >= 0 && row.liveScore <= 100)).toBe(true);
    const prices = set.rows.map((row) => row.priceKrw ?? 0);
    expect(median(prices)).toBeGreaterThan(0);
    // 기준 시세 기준월이 거래 데이터의 최근월과 같다.
    expect(set.universe.asOfMonth).toBe(shiftMonth(SAMPLE_END_MONTH, 0));
  });
});
