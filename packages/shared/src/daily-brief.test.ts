import { describe, expect, it } from 'vitest';
import {
  DAILY_DISCLAIMER,
  DAILY_GATE_THRESHOLDS,
  DAILY_SCORE_SUMMARY,
  DAILY_TOP_CARDS,
  buildDailyBrief,
  buildDailyCards,
  buildWeeklyReport,
  renderDailyBriefMarkdown,
  renderReportJson,
  renderWeeklyReportMarkdown,
  scoreDailyImportance,
  scoreDailyOpportunity,
  selectDailyStories,
} from './daily-brief';
import { clusterDailySignals, extractDailySignals } from './daily-signals';
import { buildLiveListingRow } from './live-listings';
import type {
  LiveListing,
  LiveListingRow,
  ListingSourceId,
  MarketReferenceEntry,
} from './types';

const NOW = '2026-12-03T09:00:00+09:00';
const NOW_MS = Date.parse(NOW);

function isoDaysAgo(days: number): string {
  return new Date(NOW_MS - days * 86_400_000).toISOString();
}

function dayString(daysAgo: number): string {
  return isoDaysAgo(daysAgo).slice(0, 10);
}

interface RowInput {
  id: string;
  complexId?: string | null;
  complexName?: string;
  lawdCd?: string;
  areaM2?: number;
  priceKrw: number;
  previousPriceKrw?: number;
  daysAgo: number;
  listedDaysAgo?: number;
  urgent?: boolean;
  sourceId?: ListingSourceId;
  agentType?: 'realtor' | 'owner' | 'unknown';
  reference?: MarketReferenceEntry | null;
}

function makeRow(input: RowInput): LiveListingRow {
  const previous = input.previousPriceKrw ?? null;
  const observedAt = isoDaysAgo(input.daysAgo);
  const changeKrw = previous !== null ? input.priceKrw - previous : null;
  const changePct = previous !== null && previous > 0 ? Number((((input.priceKrw - previous) / previous) * 100).toFixed(1)) : null;
  const sourceId = input.sourceId ?? 'naver_land';
  const listing: LiveListing = {
    listingId: `${sourceId}:${input.id}`,
    sourceId,
    externalId: input.id,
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
    listedAt: dayString(input.listedDaysAgo ?? input.daysAgo + 5),
    confirmedAt: null,
    agentName: null,
    agentType: input.agentType ?? 'realtor',
    urgent: input.urgent ?? false,
    description: null,
    status: 'active',
    firstSeenAt: previous !== null ? isoDaysAgo(input.daysAgo + 8) : observedAt,
    lastSeenAt: NOW,
    priceHistory: [
      ...(previous !== null
        ? [
            {
              observedAt: isoDaysAgo(input.daysAgo + 8),
              priceKrw: previous,
              depositKrw: null,
              monthlyRentKrw: null,
              changeKrw: null,
              changePct: null,
              note: '최초 관측',
            },
          ]
        : []),
      {
        observedAt,
        priceKrw: input.priceKrw,
        depositKrw: null,
        monthlyRentKrw: null,
        changeKrw,
        changePct,
        note: changePct === null ? '최초 관측' : '인하',
      },
    ],
  };
  return buildLiveListingRow(listing, input.reference ?? undefined, NOW);
}

function reference(medianPriceKrw = 500_000_000, samples = 8): MarketReferenceEntry {
  return {
    complexId: 'C-1',
    areaBand: '60to85',
    medianPriceKrw,
    medianPricePerPyeong: 19_000_000,
    samples,
    asOfMonth: '2026-09',
  };
}

function clusterOf(rows: LiveListingRow[], households?: Record<string, number>) {
  return clusterDailySignals(extractDailySignals(rows, { now: NOW }), { householdsByComplexId: households });
}

describe('두 축 점수', () => {
  it('매수 기회 점수는 할인·인하 폭·급매·신규·직거래를 합산한다', () => {
    const rows = [
      makeRow({ id: 'A', priceKrw: 480_000_000, previousPriceKrw: 500_000_000, daysAgo: 1, urgent: true, reference: reference() }),
      makeRow({
        id: 'B',
        priceKrw: 460_000_000,
        daysAgo: 1,
        listedDaysAgo: 2,
        agentType: 'owner',
        sourceId: 'daangn_realestate',
        reference: reference(),
      }),
    ];
    const cluster = clusterOf(rows)[0]!;
    const score = scoreDailyOpportunity(cluster);
    expect(score.total).toBe(30 + 20 + 10 + 10 + 5);
    expect(score.items.map((item) => item.key)).toEqual(['discount', 'cut', 'urgent', 'new_listing', 'direct']);
    expect(score.items.find((item) => item.key === 'discount')!.points).toBe(30);
    expect(score.total).toBeLessThanOrEqual(DAILY_SCORE_SUMMARY.opportunity.maxPoints);
  });

  it('기준 시세가 없으면 할인 항목은 0점이고 이유를 남긴다', () => {
    const cluster = clusterOf([makeRow({ id: 'A', priceKrw: 480_000_000, previousPriceKrw: 500_000_000, daysAgo: 1 })])[0]!;
    const score = scoreDailyOpportunity(cluster);
    expect(score.items.find((item) => item.key === 'discount')!.points).toBe(0);
    expect(score.items.find((item) => item.key === 'discount')!.detail).toContain('3건 미만');
  });

  it('시장 중요도 점수는 가격 깊이가 아니라 넓이·표본·규모·신선도를 본다', () => {
    // 한 건이 크게 내렸지만 그 단지 하나만 움직인 경우
    const single = clusterOf([
      makeRow({ id: 'A', priceKrw: 440_000_000, previousPriceKrw: 500_000_000, daysAgo: 0, reference: reference() }),
    ], { 'C-1': 1664 })[0]!;
    const singleScore = scoreDailyImportance(single, NOW);
    const singleOpportunity = scoreDailyOpportunity(single);
    expect(singleOpportunity.items.find((item) => item.key === 'discount')!.points).toBe(38);
    expect(singleScore.items.find((item) => item.key === 'width')!.points).toBe(0);
    expect(singleScore.total).toBe(0 + 0 + 10 + 15 + 10); // 확산·폭 0, 표본 10(8건), 신선도 15, 규모 10

    // 여러 단지가 함께 조금씩 움직인 경우
    const broad = clusterOf([
      makeRow({ id: 'A', lawdCd: '26500', complexId: 'C-1', priceKrw: 490_000_000, previousPriceKrw: 500_000_000, daysAgo: 1 }),
      makeRow({ id: 'B', lawdCd: '26500', complexId: 'C-1', priceKrw: 490_000_000, previousPriceKrw: 500_000_000, daysAgo: 1 }),
      makeRow({ id: 'C', lawdCd: '26500', complexId: 'C-1', priceKrw: 490_000_000, previousPriceKrw: 500_000_000, daysAgo: 1 }),
      makeRow({ id: 'D', lawdCd: '26500', complexId: 'C-2', complexName: '옆단지', priceKrw: 400_000_000, previousPriceKrw: 408_000_000, daysAgo: 1 }),
      makeRow({ id: 'E', lawdCd: '26500', complexId: 'C-3', complexName: '옆단지2', priceKrw: 400_000_000, previousPriceKrw: 408_000_000, daysAgo: 1 }),
      makeRow({ id: 'F', lawdCd: '26500', complexId: 'C-4', complexName: '옆단지3', priceKrw: 400_000_000, previousPriceKrw: 408_000_000, daysAgo: 1 }),
    ])[0]!;
    const broadScore = scoreDailyImportance(broad, NOW);
    expect(broadScore.items.find((item) => item.key === 'spread')!.points).toBe(18);
    expect(broadScore.items.find((item) => item.key === 'width')!.points).toBe(16);
    expect(broadScore.total).toBeGreaterThan(singleScore.total);
  });
});

describe('두 축 게이트와 순위', () => {
  function passableRows(prefix: string, lawdCd: string): LiveListingRow[] {
    return [
      makeRow({
        id: `${prefix}-A`,
        complexId: `C-${prefix}`,
        complexName: `단지${prefix}`,
        lawdCd,
        priceKrw: 470_000_000,
        previousPriceKrw: 500_000_000,
        daysAgo: 1,
        urgent: true,
        reference: reference(500_000_000, 8),
      }),
    ];
  }

  it('두 축 기준을 모두 넘은 것만 카드 후보가 되고, 상위 N 밖은 overflow로 센다', () => {
    const rows: LiveListingRow[] = [];
    const districts = ['26290', '26500', '26350', '26230', '26260', '26410', '26320'];
    districts.forEach((lawdCd, index) => {
      rows.push(...passableRows(`P${index}`, lawdCd));
    });
    const selection = selectDailyStories(clusterOf(rows, Object.fromEntries(districts.map((_, index) => [`C-P${index}`, 1200]))), {
      now: NOW,
    });
    expect(selection.passed).toHaveLength(DAILY_TOP_CARDS);
    expect(selection.gate.passed).toBe(DAILY_TOP_CARDS);
    expect(selection.gate.overflow).toBe(districts.length - DAILY_TOP_CARDS);
    expect(selection.rejected.filter((row) => row.reason === 'overflow')).toHaveLength(districts.length - DAILY_TOP_CARDS);
  });

  it('기회는 높지만 중요도가 낮은 후보는 카드가 아니라 이유와 함께 남는다', () => {
    const rows = [
      makeRow({
        id: 'VILLA',
        complexId: null,
        complexName: '동네 빌라',
        priceKrw: 440_000_000,
        previousPriceKrw: 500_000_000,
        daysAgo: 1,
        urgent: true,
        sourceId: 'daangn_realestate',
        agentType: 'owner',
      }),
    ];
    const selection = selectDailyStories(clusterOf(rows), { now: NOW });
    expect(selection.passed).toHaveLength(0);
    const rejected = selection.rejected[0]!;
    expect(rejected.reason).toBe('importance');
    expect(rejected.opportunity).toBeGreaterThanOrEqual(DAILY_GATE_THRESHOLDS.minOpportunity);
    expect(rejected.importance).toBeLessThan(DAILY_GATE_THRESHOLDS.minImportance);
    expect(rejected.detail).toContain('시장 중요도');
  });

  it('중요도는 높지만 기회 점수가 낮은 후보도 카드가 되지 않는다', () => {
    const rows = [
      makeRow({
        id: 'TINY',
        priceKrw: 492_000_000,
        previousPriceKrw: 500_000_000,
        daysAgo: 1,
        reference: reference(500_000_000, 12),
      }),
    ];
    const selection = selectDailyStories(clusterOf(rows, { 'C-1': 1664 }), { now: NOW });
    expect(selection.passed).toHaveLength(0);
    expect(selection.rejected[0]!.reason).toBe('opportunity');
  });

  it('순위는 두 점수의 최솟값(약한 고리) 순이다', () => {
    // A: 한 건이 크게 내렸지만(기회 높음) 단지 하나만 움직여 중요도가 낮다.
    // B: 인하는 작지만 3건이 함께 내려(중요도 높음) 기회·중요도가 고르다.
    const rows = [
      makeRow({
        id: 'A-1',
        complexId: 'C-A',
        complexName: 'A단지',
        lawdCd: '26290',
        priceKrw: 460_000_000,
        previousPriceKrw: 500_000_000,
        daysAgo: 1,
        urgent: true,
        reference: reference(500_000_000, 12),
      }),
      ...[1, 2, 3].map((index) =>
        makeRow({
          id: `B-${index}`,
          complexId: 'C-B',
          complexName: 'B단지',
          lawdCd: '26500',
          priceKrw: 465_000_000,
          previousPriceKrw: 500_000_000,
          daysAgo: 1,
          reference: reference(500_000_000, 12),
        }),
      ),
    ];
    const selection = selectDailyStories(clusterOf(rows, { 'C-A': 500, 'C-B': 900 }), { now: NOW });
    expect(selection.passed).toHaveLength(2);
    const [first, second] = selection.passed;
    expect(first!.cluster.complexName).toBe('B단지');
    expect(first!.opportunity.total).toBeLessThan(second!.opportunity.total);
    expect(first!.bottleneck).toBeGreaterThan(second!.bottleneck);
  });
});

describe('카드와 리포트', () => {
  function sampleBrief() {
    const rows = [
      makeRow({ id: 'A', priceKrw: 470_000_000, previousPriceKrw: 500_000_000, daysAgo: 1, urgent: true, reference: reference() }),
      makeRow({ id: 'B', priceKrw: 468_000_000, previousPriceKrw: 500_000_000, daysAgo: 1, reference: reference() }),
    ];
    return buildDailyBrief({ rows, now: NOW, complexHouseholds: { 'C-1': 900 }, appBase: 'https://example.test/app' });
  }

  it('카드마다 순위·제목·요약·두 축 점수·근거 링크·유의를 채운다', () => {
    const brief = sampleBrief();
    expect(brief.cards).toHaveLength(1);
    const card = brief.cards[0]!;
    expect(card.rank).toBe(1);
    expect(card.headline).toContain('테스트단지');
    expect(card.headline).toContain('매물 2건');
    expect(card.summary).toContain('기준 시세');
    expect(card.opportunity.total).toBeGreaterThan(0);
    expect(card.importance.total).toBeGreaterThan(0);
    expect(card.evidence.some((row) => row.kind === 'listing' && row.url.startsWith('https://example.test/app/#radar?listing='))).toBe(true);
    expect(card.evidence.some((row) => row.kind === 'source')).toBe(true);
    expect(card.caveats[0]).toContain('실거래가가 아닙니다');
  });

  it('appBase가 비면 같은 페이지 해시 라우트로 열어 하위 경로 배포에서도 사이트를 벗어나지 않는다', () => {
    const rows = [
      makeRow({ id: 'A', priceKrw: 470_000_000, previousPriceKrw: 500_000_000, daysAgo: 1, urgent: true, reference: reference() }),
      makeRow({ id: 'B', priceKrw: 468_000_000, previousPriceKrw: 500_000_000, daysAgo: 1, reference: reference() }),
    ];
    const brief = buildDailyBrief({ rows, now: NOW, complexHouseholds: { 'C-1': 900 }, appBase: '' });
    const listing = brief.cards[0]?.evidence.find((row) => row.kind === 'listing');
    expect(listing?.url.startsWith('#radar?listing=')).toBe(true);
    expect(listing?.url.startsWith('/')).toBe(false);
  });

  it('마크다운 리포트에 고지·근거 링크·빠진 후보·계산 방법이 들어간다', () => {
    const brief = sampleBrief();
    const markdown = renderDailyBriefMarkdown(brief);
    expect(markdown).toContain('# 부산 부동산 데일리 — 2026-12-03');
    expect(markdown).toContain('**투자 권유가 아닙니다.**');
    expect(markdown).toContain(DAILY_DISCLAIMER);
    expect(markdown).toContain('## 오늘의 카드');
    expect(markdown).toContain('매수 기회 점수');
    expect(markdown).toContain('시장 중요도 점수');
    expect(markdown).toContain('#radar?listing=');
    expect(markdown).toContain('## 계산 방법');
    expect(markdown).toContain('호가는 희망 가격이며 실거래가가 아닙니다');
  });

  it('통과한 후보가 없으면 빈 리포트를 만들고 그 사실을 문장으로 남긴다', () => {
    const brief = buildDailyBrief({ rows: [], now: NOW });
    expect(brief.cards).toHaveLength(0);
    expect(brief.overview.listingsObserved).toBe(0);
    expect(brief.gate.clusters).toBe(0);
    const markdown = renderDailyBriefMarkdown(brief);
    expect(markdown).toContain('두 축 기준을 모두 넘은 변화가 없습니다');
    expect(markdown).toContain('**투자 권유가 아닙니다.**');
  });

  it('JSON 리포트는 같은 객체를 그대로 직렬화한다', () => {
    const brief = sampleBrief();
    const parsed = JSON.parse(renderReportJson(brief));
    expect(parsed).toEqual(brief);
    expect(parsed.schemaVersion).toBe(brief.schemaVersion);
  });

  it('카드 순위는 1부터 연속이고 상위 5장을 넘지 않는다', () => {
    const rows: LiveListingRow[] = [];
    for (let index = 0; index < 8; index += 1) {
      rows.push(
        makeRow({
          id: `R${index}`,
          complexId: `C-${index}`,
          complexName: `단지${index}`,
          lawdCd: ['26290', '26500', '26350', '26230', '26260', '26410', '26320', '26380'][index]!,
          priceKrw: 470_000_000,
          previousPriceKrw: 500_000_000,
          daysAgo: 1,
          urgent: true,
          reference: reference(),
        }),
      );
    }
    const brief = buildDailyBrief({ rows, now: NOW, complexHouseholds: Object.fromEntries(rows.map((_, index) => [`C-${index}`, 900])) });
    expect(brief.cards.length).toBeLessThanOrEqual(DAILY_TOP_CARDS);
    expect(brief.cards.map((card) => card.rank)).toEqual(brief.cards.map((_, index) => index + 1));
    expect(brief.rejected.length).toBeGreaterThan(0);
  });
});

describe('주간 리포트', () => {
  it('7일 창으로 다시 세고, 여러 날 등장한 단지를 표시한다', () => {
    const rows = [
      makeRow({ id: 'D1', priceKrw: 470_000_000, previousPriceKrw: 500_000_000, daysAgo: 1, urgent: true, reference: reference() }),
      makeRow({ id: 'D2', priceKrw: 465_000_000, previousPriceKrw: 500_000_000, daysAgo: 3, urgent: true, reference: reference() }),
      // 5일 전: 데일리(72시간)에는 안 잡히지만 주간에는 잡힌다.
      makeRow({ id: 'W1', complexId: 'C-9', complexName: '주간단지', lawdCd: '26500', priceKrw: 480_000_000, previousPriceKrw: 500_000_000, daysAgo: 5, urgent: true, reference: reference() }),
      // 8일 전: 주간에도 잡히지 않는다.
      makeRow({ id: 'OLD', complexId: 'C-8', complexName: '지난단지', lawdCd: '26350', priceKrw: 480_000_000, previousPriceKrw: 500_000_000, daysAgo: 8, urgent: true, reference: reference() }),
    ];
    const daily = buildDailyBrief({ rows, now: NOW, complexHouseholds: { 'C-1': 900, 'C-9': 900, 'C-8': 900 } });
    const weekly = buildWeeklyReport({ rows, now: NOW, complexHouseholds: { 'C-1': 900, 'C-9': 900, 'C-8': 900 } });

    expect(daily.overview.bySignal.price_cut).toBe(2);
    expect(weekly.overview.bySignal.price_cut).toBe(3);
    expect(weekly.weekStart).toBe('2026-11-26');
    expect(weekly.weekEnd).toBe('2026-12-03');

    const active = weekly.topComplexes.find((row) => row.complexName === '테스트단지')!;
    expect(active.appearanceDays).toBe(2);
    expect(weekly.topComplexes.some((row) => row.complexName === '지난단지')).toBe(false);

    const district = weekly.byDistrict.find((row) => row.lawdCd === '26290')!;
    expect(district.listingsMoved).toBe(2);
    expect(district.complexesMoved).toBe(1);
    expect(weekly.byDistrict.some((row) => row.lawdCd === '26350')).toBe(false);

    const markdown = renderWeeklyReportMarkdown(weekly);
    expect(markdown).toContain('# 부산 부동산 주간 — 2026-11-26 ~ 2026-12-03');
    expect(markdown).toContain('## 구별 요약');
    expect(markdown).toContain('## 자주 등장한 단지');
    expect(markdown).toContain('**투자 권유가 아닙니다.**');
  });

  it('카드가 없어도 주간 리포트 형식을 유지한다', () => {
    const weekly = buildWeeklyReport({ rows: [], now: NOW });
    expect(weekly.cards).toEqual([]);
    const markdown = renderWeeklyReportMarkdown(weekly);
    expect(markdown).toContain('이번 주에는 두 축 기준을 모두 넘은 변화가 없었습니다');
    expect(markdown).toContain('## 고지');
  });
});
