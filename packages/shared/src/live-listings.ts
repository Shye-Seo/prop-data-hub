import { median, pricePerPyeongKrw, shiftMonth } from './metrics';
import { AREA_BAND_RANGES, DEAL_GRADE_THRESHOLDS, dealGradeFromScore, areaBandOf } from './radar';
import type {
  AptTransaction,
  AreaBandKey,
  DealGrade,
  LiveListing,
  LiveListingRow,
  LiveListingSignal,
  LiveListingUniverse,
  ListingPriceObservation,
  ListingPricePoint,
  ListingPropertyType,
  ListingSourceId,
  ListingTradeType,
  MarketReferenceEntry,
} from './types';

/**
 * 실시간 호가 레이더.
 *
 * 실거래 레이더(`radar.ts`)가 계약 후 1~2개월 늦게 공개되는 체결가를 보는 반면,
 * 이 모듈은 지금 걸려 있는 호가를 본다. 두 축을 함께 봐야 "지금 이 매물이 시세보다 싼가"와
 * "이 매물이 방금 가격을 내렸는가"를 같은 화면에서 판단할 수 있다.
 *
 * 판단 기준(모두 이 파일 한 곳):
 * - 기준 시세: 같은 단지·같은 면적 구간의 최근 6개월 중위 매매가(해제 제외). 표본 3건 미만이면 기준 없음.
 * - 시세 대비 할인율: (호가 − 기준 시세) ÷ 기준 시세 × 100. 음수면 기준 시세보다 싸다.
 * - 직전 인하율: 같은 매물의 직전 관측 호가 대비 변동률(%). 음수가 인하.
 * - 관측 최고가 대비: 관측 이력 중 최고 호가 대비 변동률(%). 여러 번 나눠 내린 경우를 잡는다.
 * - 점수: 시세 할인 40 + 직전 인하 30 + 신선도 15 + 급매 키워드 10 + 직거래 5 = 100점.
 *
 * 호가는 중개사가 붙인 희망 가격이라 실거래가가 아니다. 화면·API·문서 모두 이 구분을 유지한다.
 */

/** 화면의 채널 라벨. 소스 이름 대신 매물 성격으로 보여준다(내부 구현 노출 최소화). */
export const LIVE_LISTING_CHANNEL_LABEL: Record<ListingSourceId, string> = {
  naver_land: '중개 매물',
  daangn_realestate: '동네 직거래',
};

/** 매물 상세에서만 쓰는 수집 채널 이름. 표·필터에는 쓰지 않는다. */
export const LIVE_LISTING_SOURCE_NAME: Record<ListingSourceId, string> = {
  naver_land: '네이버 부동산',
  daangn_realestate: '당근 부동산',
};

/** 기준 시세를 만들 때 보는 개월 수. 실거래 레이더와 같은 6개월을 쓴다. */
export const LIVE_REFERENCE_MONTHS = 6;

/** 기준 시세를 인정하는 최소 표본 수. radar.ts의 기본값과 맞춘다. */
export const LIVE_MIN_REFERENCE_SAMPLES = 3;

/** API가 내려주는 매물별 관측 이력 상한. 전체 이력은 listing_price_history에 남는다. */
export const LIVE_PRICE_HISTORY_LIMIT = 12;

/** 급매로 보는 매물 설명 키워드. 공백·특수문자를 지운 설명에서 찾는다. */
export const URGENT_KEYWORDS = ['급매', '급처', '급전', '급하게', '빠른입주', '즉시입주', '가격인하', '가격조정', '조건부'];

/**
 * 점수 배점표. 상한을 더하면 100점이다.
 * 배점을 바꾸면 화면 설명·README·테스트가 함께 바뀌어야 하므로 여기 한 곳에 둔다.
 */
export const LIVE_SCORE_WEIGHTS = {
  marketDiscount: [
    { thresholdPct: -15, points: 40, label: '-15% 이하' },
    { thresholdPct: -10, points: 34, label: '-10% 이하' },
    { thresholdPct: -7, points: 28, label: '-7% 이하' },
    { thresholdPct: -5, points: 20, label: '-5% 이하' },
    { thresholdPct: -3, points: 10, label: '-3% 이하' },
  ],
  priceCut: [
    { thresholdPct: -7, points: 30, label: '-7% 이하' },
    { thresholdPct: -5, points: 26, label: '-5% 이하' },
    { thresholdPct: -3, points: 20, label: '-3% 이하' },
    { thresholdPct: -1.5, points: 10, label: '-1.5% 이하' },
  ],
  freshness: [
    { maxDays: 3, points: 15, label: '3일 이내' },
    { maxDays: 7, points: 12, label: '7일 이내' },
    { maxDays: 14, points: 7, label: '14일 이내' },
    { maxDays: 30, points: 3, label: '30일 이내' },
  ],
  urgent: { points: 10, label: '급매 키워드' },
  direct: { points: 5, label: '직거래' },
} as const;

export const LIVE_SCORE_SUMMARY = {
  marketDiscount: { maxPoints: 40, description: '같은 단지·면적 구간 최근 6개월 중위 매매가 대비 호가 할인율' },
  priceCut: { maxPoints: 30, description: '직전 관측 호가 대비 인하율(반복 관측으로 잡은 인하)' },
  freshness: { maxPoints: 15, description: '매물 등록 후 경과일 — 최근에 나온 매물일수록 높다' },
  urgent: { maxPoints: 10, description: '매물 설명의 급매·급처 등 키워드' },
  direct: { maxPoints: 5, description: '직거래 매물 — 중개 수수료가 없고 협상 여지가 있다' },
} as const;

/** 레이더 필터 기본값. 화면 시작 상태와 API 기본값이 같은 값을 쓴다. */
export const DEFAULT_LIVE_LISTING_FILTER = {
  areaBand: 'all' as const,
  tradeType: 'sale' as const,
  minDiscountPct: 0,
  minCutPct: 0,
  maxDaysListed: 0,
  minScore: 0,
};

function pct(value: number): number {
  return Number(value.toFixed(1));
}

function daysBetween(fromIso: string, toIso: string): number {
  const from = Date.parse(fromIso.length === 10 ? `${fromIso}T00:00:00Z` : fromIso);
  const to = Date.parse(toIso.length === 10 ? `${toIso}T00:00:00Z` : toIso);
  if (!Number.isFinite(from) || !Number.isFinite(to)) return 0;
  return Math.max(0, Math.floor((to - from) / 86_400_000));
}

export function liveListingId(sourceId: ListingSourceId, externalId: string): string {
  return `${sourceId}:${externalId}`;
}

export function marketReferenceKey(complexId: string, areaM2: number): string {
  return `${complexId}:${areaBandOf(areaM2)}`;
}

/** 매물 설명에서 급매 키워드를 찾는다. 설명이 없으면 false. */
export function hasUrgentKeyword(description: string | null | undefined): boolean {
  if (!description) return false;
  const normalized = description.replace(/[\s.,·\-_\/()[\]{}!?~'"“”‘’]/g, '');
  return URGENT_KEYWORDS.some((keyword) => normalized.includes(keyword.replace(/\s/g, '')));
}

function listingPricePerPyeong(input: {
  priceKrw: number | null;
  depositKrw: number | null;
  areaM2: number;
}): number {
  const basis = input.priceKrw && input.priceKrw > 0 ? input.priceKrw : input.depositKrw && input.depositKrw > 0 ? input.depositKrw : 0;
  if (basis <= 0 || input.areaM2 <= 0) return 0;
  return pricePerPyeongKrw(basis, input.areaM2);
}

export interface LiveListingInput {
  sourceId: ListingSourceId;
  externalId: string;
  complexId?: string | null;
  complexName: string;
  lawdCd: string;
  legalDongCode?: string | null;
  dong: string;
  tradeType?: ListingTradeType;
  propertyType?: ListingPropertyType;
  areaM2: number;
  floor?: number | null;
  totalFloor?: number | null;
  priceKrw?: number | null;
  depositKrw?: number | null;
  monthlyRentKrw?: number | null;
  listedAt?: string;
  confirmedAt?: string | null;
  agentName?: string | null;
  agentType?: 'realtor' | 'owner' | 'unknown';
  description?: string | null;
  status?: 'active' | 'removed';
  /** 관측 시각. 없으면 호출 시각. */
  observedAt?: string;
  /** 직전 관측 대비 변동(어댑터가 이미 알고 있는 경우). */
  previousPriceKrw?: number | null;
}

/**
 * 어댑터가 읽은 원시 값으로 정규화 매물을 만든다.
 * 평당가·급매 키워드·관측 이력(첫 점)처럼 파생값을 한 곳에서 계산해 어댑터마다 달라지지 않게 한다.
 */
export function createLiveListing(input: LiveListingInput): LiveListing {
  const observedAt = input.observedAt ?? new Date().toISOString();
  const listedAt = input.listedAt?.slice(0, 10) ?? observedAt.slice(0, 10);
  const priceKrw = input.priceKrw ?? null;
  const depositKrw = input.depositKrw ?? null;
  const monthlyRentKrw = input.monthlyRentKrw ?? null;
  const previousPriceKrw = input.previousPriceKrw ?? null;
  const changeKrw = previousPriceKrw !== null && priceKrw !== null ? priceKrw - previousPriceKrw : null;
  const changePct =
    previousPriceKrw !== null && previousPriceKrw > 0 && priceKrw !== null
      ? pct(((priceKrw - previousPriceKrw) / previousPriceKrw) * 100)
      : null;

  return {
    listingId: liveListingId(input.sourceId, input.externalId),
    sourceId: input.sourceId,
    externalId: input.externalId,
    complexId: input.complexId ?? null,
    complexName: input.complexName,
    lawdCd: input.lawdCd,
    legalDongCode: input.legalDongCode ?? null,
    dong: input.dong,
    tradeType: input.tradeType ?? 'sale',
    propertyType: input.propertyType ?? 'apartment',
    areaM2: input.areaM2,
    floor: input.floor ?? null,
    totalFloor: input.totalFloor ?? null,
    priceKrw,
    depositKrw,
    monthlyRentKrw,
    pricePerPyeong: listingPricePerPyeong({ priceKrw, depositKrw, areaM2: input.areaM2 }),
    listedAt,
    confirmedAt: input.confirmedAt ? input.confirmedAt.slice(0, 10) : null,
    agentName: input.agentName ?? null,
    agentType: input.agentType ?? (input.agentName ? 'realtor' : 'unknown'),
    urgent: hasUrgentKeyword(input.description),
    description: input.description ?? null,
    status: input.status ?? 'active',
    firstSeenAt: observedAt,
    lastSeenAt: observedAt,
    priceHistory: [
      {
        observedAt,
        priceKrw,
        depositKrw,
        monthlyRentKrw,
        changeKrw,
        changePct,
        note: previousPriceKrw === null ? '최초 관측' : changePct !== null && changePct < 0 ? '인하' : '인상',
      },
    ],
  };
}

export interface BuildMarketReferenceParams {
  transactions: AptTransaction[];
  /** 기준월. 없으면 거래 중 가장 최근 계약월. */
  endMonth?: string;
  referenceMonths?: number;
  minSamples?: number;
}

export interface MarketReferenceSet {
  references: MarketReferenceEntry[];
  byKey: Map<string, MarketReferenceEntry>;
  asOfMonth: string;
}

/**
 * (단지, 면적 구간)별 기준 시세를 만든다.
 *
 * 실거래 레이더는 거래마다 그 거래를 뺀 중위가를 계산하지만, 호가 매물에는 뺄 거래가 없다.
 * 그래서 같은 단지·같은 면적 구간의 최근 N개월 중위 매매가를 그대로 기준 시세로 쓴다.
 */
export function buildMarketReference(params: BuildMarketReferenceParams): MarketReferenceSet {
  const referenceMonths = params.referenceMonths ?? LIVE_REFERENCE_MONTHS;
  const minSamples = params.minSamples ?? LIVE_MIN_REFERENCE_SAMPLES;
  const countable = params.transactions.filter((row) => !row.canceled && row.complexId);
  const latest = params.endMonth ?? [...countable.map((row) => row.dealMonth)].sort().at(-1) ?? '';
  const startMonth = latest ? shiftMonth(latest, -(referenceMonths - 1)) : '';

  const groups = new Map<string, AptTransaction[]>();
  for (const row of countable) {
    if (!latest) continue;
    if (row.dealMonth < startMonth || row.dealMonth > latest) continue;
    const key = marketReferenceKey(row.complexId!, row.areaM2);
    const list = groups.get(key);
    if (list) list.push(row);
    else groups.set(key, [row]);
  }

  const references: MarketReferenceEntry[] = [];
  const byKey = new Map<string, MarketReferenceEntry>();
  for (const [key, rows] of groups) {
    if (rows.length < minSamples) continue;
    const first = rows[0]!;
    const entry: MarketReferenceEntry = {
      complexId: first.complexId!,
      areaBand: areaBandOf(first.areaM2),
      medianPriceKrw: median(rows.map((row) => row.priceKrw)),
      medianPricePerPyeong: median(rows.map((row) => row.pricePerPyeong)),
      samples: rows.length,
      asOfMonth: latest,
    };
    if (entry.medianPriceKrw <= 0) continue;
    references.push(entry);
    byKey.set(key, entry);
  }

  return { references, byKey, asOfMonth: latest };
}

export function referenceFor(
  references: MarketReferenceEntry[] | Map<string, MarketReferenceEntry>,
  complexId: string | null,
  areaM2: number,
): MarketReferenceEntry | undefined {
  if (!complexId) return undefined;
  const key = marketReferenceKey(complexId, areaM2);
  return references instanceof Map ? references.get(key) : references.find((row) => `${row.complexId}:${row.areaBand}` === key);
}

export interface LiveListingScoreInput {
  /** 기준 시세 대비 할인율(%). 음수가 싸다. 기준 시세가 없으면 null. */
  discountPct: number | null;
  /** 직전 관측 대비 변동률(%). 음수가 인하. */
  cutPct: number | null;
  /** 관측 최고 호가 대비 변동률(%). */
  peakCutPct: number | null;
  daysListed: number;
  urgent: boolean;
  agentType: 'realtor' | 'owner' | 'unknown';
  hasReference: boolean;
}

export interface LiveListingScoreResult {
  score: number;
  grade: DealGrade;
  signals: LiveListingSignal[];
}

/**
 * 호가 매물 점수. 근거(signals)를 화면에 그대로 보여주므로 점수만으로 판단하지 않게 한다.
 * 기준 시세가 없으면 할인 항목은 0점이고 '기준 표본 없음' 신호를 남긴다.
 */
export function scoreLiveListing(input: LiveListingScoreInput): LiveListingScoreResult {
  const signals: LiveListingSignal[] = [];
  let score = 0;

  if (input.discountPct !== null) {
    const band = LIVE_SCORE_WEIGHTS.marketDiscount.find((row) => input.discountPct! <= row.thresholdPct);
    if (band) {
      score += band.points;
      signals.push({
        code: 'market_discount',
        label: '시세 대비 저렴',
        points: band.points,
        detail: `기준 시세(같은 단지·면적 최근 6개월 중위가) 대비 ${input.discountPct.toFixed(1)}% (배점 ${band.points})`,
      });
    } else {
      signals.push({
        code: 'market_discount',
        label: '시세 수준',
        points: 0,
        detail: `기준 시세 대비 ${input.discountPct.toFixed(1)}% — 할인 매물로 보지 않습니다.`,
      });
    }
  } else {
    signals.push({
      code: 'thin_reference',
      label: '기준 표본 없음',
      points: 0,
      detail: '같은 단지·면적 구간 최근 6개월 매매 표본이 3건 미만이라 시세 비교를 하지 못했습니다.',
    });
  }

  if (input.cutPct !== null && input.cutPct < 0) {
    const band = LIVE_SCORE_WEIGHTS.priceCut.find((row) => input.cutPct! <= row.thresholdPct);
    if (band) {
      score += band.points;
      signals.push({
        code: 'price_cut',
        label: '호가 인하',
        points: band.points,
        detail: `직전 관측 호가 대비 ${input.cutPct.toFixed(1)}% 인하 (배점 ${band.points})`,
      });
    }
  } else if (input.cutPct !== null && input.cutPct > 0) {
    signals.push({
      code: 'price_cut',
      label: '호가 인상',
      points: 0,
      detail: `직전 관측 호가 대비 +${input.cutPct.toFixed(1)}% — 인하가 아니라 인상입니다.`,
    });
  }

  if (input.peakCutPct !== null && input.cutPct !== null && input.peakCutPct < input.cutPct - 0.5) {
    // 직전 한 번은 조용했지만 관측 최고가에서는 더 내린 경우(단계 인하)를 따로 알린다.
    signals.push({
      code: 'step_cut',
      label: '단계 인하 누적',
      points: 0,
      detail: `관측 최고 호가 대비 ${input.peakCutPct.toFixed(1)}% — 한 번에 내린 폭보다 누적 인하가 큽니다.`,
    });
  }

  const fresh = LIVE_SCORE_WEIGHTS.freshness.find((row) => input.daysListed <= row.maxDays);
  if (fresh) {
    score += fresh.points;
    signals.push({
      code: 'freshness',
      label: '최근 등록',
      points: fresh.points,
      detail: `등록 ${input.daysListed}일 경과 (배점 ${fresh.points})`,
    });
  } else {
    signals.push({
      code: 'stale',
      label: '장기 게시',
      points: 0,
      detail: `등록 ${input.daysListed}일 경과 — 오래 걸린 매물은 가격 협상 여지가 있지만 급매 신호는 약합니다.`,
    });
  }

  if (input.urgent) {
    score += LIVE_SCORE_WEIGHTS.urgent.points;
    signals.push({
      code: 'urgent_keyword',
      label: '급매 키워드',
      points: LIVE_SCORE_WEIGHTS.urgent.points,
      detail: `매물 설명에 급매·급처 등 키워드가 있습니다 (배점 ${LIVE_SCORE_WEIGHTS.urgent.points}).`,
    });
  }

  if (input.agentType === 'owner') {
    score += LIVE_SCORE_WEIGHTS.direct.points;
    signals.push({
      code: 'direct_trade',
      label: '직거래',
      points: LIVE_SCORE_WEIGHTS.direct.points,
      detail: `소유주 직접 등록 — 중개 수수료가 없고 조건 협상 여지가 있습니다 (배점 ${LIVE_SCORE_WEIGHTS.direct.points}).`,
    });
  }

  const capped = Math.min(100, Math.round(score));
  return { score: capped, grade: dealGradeFromScore(capped), signals };
}

function sortedHistory(listing: LiveListing): ListingPricePoint[] {
  return [...listing.priceHistory].sort((a, b) => a.observedAt.localeCompare(b.observedAt));
}

function lastPointWith(listing: LiveListing, predicate: (point: ListingPricePoint) => boolean): ListingPricePoint | undefined {
  const history = sortedHistory(listing);
  for (let index = history.length - 1; index >= 0; index -= 1) {
    if (predicate(history[index]!)) return history[index];
  }
  return undefined;
}

export interface BuildLiveListingRadarParams {
  listings: LiveListing[];
  references: MarketReferenceEntry[] | Map<string, MarketReferenceEntry>;
  /** 기준 시각(ISO). 등록 경과일·인하 경과일 계산에 쓴다. */
  now: string;
  minReferenceSamples?: number;
}

export interface LiveListingRadarSet {
  rows: LiveListingRow[];
  universe: LiveListingUniverse;
}

/** 매물 하나를 레이더 행으로 만든다(기준 시세·인하율·점수 계산). */
export function buildLiveListingRow(
  listing: LiveListing,
  reference: MarketReferenceEntry | undefined,
  now: string,
): LiveListingRow {
  const history = sortedHistory(listing);
  const last = history.at(-1);
  const previous = history.length > 1 ? history[history.length - 2]! : undefined;
  const observedPrices = history.map((point) => point.priceKrw).filter((value): value is number => value !== null && value > 0);
  const referencePrice = reference?.medianPriceKrw ?? null;
  const currentPrice = last?.priceKrw ?? listing.priceKrw;

  const discountPct =
    referencePrice && referencePrice > 0 && currentPrice !== null
      ? pct(((currentPrice - referencePrice) / referencePrice) * 100)
      : null;

  const cutPct =
    previous && previous.priceKrw !== null && currentPrice !== null && currentPrice > 0 && previous.priceKrw > 0
      ? pct(((currentPrice - previous.priceKrw) / previous.priceKrw) * 100)
      : null;
  const cutKrw =
    previous && previous.priceKrw !== null && currentPrice !== null ? currentPrice - previous.priceKrw : null;

  const peakPrice = observedPrices.length > 0 ? Math.max(...observedPrices) : null;
  const peakCutPct =
    peakPrice && peakPrice > 0 && currentPrice !== null ? pct(((currentPrice - peakPrice) / peakPrice) * 100) : null;

  const daysListed = daysBetween(listing.listedAt, now);
  const lastCut = lastPointWith(listing, (point) => point.changePct !== null && point.changePct < 0);
  const daysSinceCut = lastCut ? daysBetween(lastCut.observedAt, now) : null;

  const { score, grade, signals } = scoreLiveListing({
    discountPct,
    cutPct,
    peakCutPct,
    daysListed,
    urgent: listing.urgent,
    agentType: listing.agentType,
    hasReference: referencePrice !== null,
  });

  return {
    ...listing,
    areaBand: areaBandOf(listing.areaM2),
    medianPriceKrw: referencePrice,
    medianPricePerPyeong: reference?.medianPricePerPyeong ?? null,
    referenceSamples: reference?.samples ?? 0,
    discountPct,
    cutPct,
    cutKrw,
    peakCutPct,
    daysListed,
    daysSinceCut,
    liveScore: score,
    grade,
    signals,
    asOf: listing.lastSeenAt,
  };
}

/** 레이더 행 정렬. 점수 → 인하율이 큰 순 → 등록이 최근인 순. */
export function sortLiveListingRows(rows: LiveListingRow[]): LiveListingRow[] {
  return [...rows].sort(
    (a, b) =>
      b.liveScore - a.liveScore ||
      (a.cutPct ?? 0) - (b.cutPct ?? 0) ||
      a.daysListed - b.daysListed ||
      a.listingId.localeCompare(b.listingId),
  );
}

/**
 * 실시간 호가 레이더 표본. 삭제(status=removed)된 매물은 빠진다.
 * 스토어(메모리·PostgreSQL)가 매물과 기준 시세를 읽어 넘기고, 계산은 이 함수 하나가 한다.
 */
export function buildLiveListingRadar(params: BuildLiveListingRadarParams): LiveListingRadarSet {
  const referenceMap =
    params.references instanceof Map
      ? params.references
      : new Map(params.references.map((row) => [`${row.complexId}:${row.areaBand}`, row]));

  const active = params.listings.filter((row) => row.status === 'active');
  const rows: LiveListingRow[] = [];
  let thinReferenceListings = 0;

  for (const listing of active) {
    const reference = referenceFor(referenceMap, listing.complexId, listing.areaM2);
    const row = buildLiveListingRow(listing, reference, params.now);
    if (row.medianPriceKrw === null) thinReferenceListings += 1;
    rows.push(row);
  }

  const asOfMonth = [...referenceMap.values()].map((row) => row.asOfMonth).sort().at(-1) ?? '';
  const bySource: Record<ListingSourceId, number> = { naver_land: 0, daangn_realestate: 0 };
  for (const row of active) bySource[row.sourceId] += 1;

  return {
    rows: sortLiveListingRows(rows),
    universe: {
      listings: active.length,
      saleListings: active.filter((row) => row.tradeType === 'sale' && row.priceKrw !== null).length,
      referenceGroups: referenceMap.size,
      thinReferenceListings,
      bySource,
      asOfMonth,
      generatedAt: params.now,
    },
  };
}

export interface LiveListingFilter {
  lawdCds?: string[];
  areaBand?: AreaBandKey | 'all';
  tradeType?: ListingTradeType | 'all';
  sourceIds?: ListingSourceId[];
  /** 시세 대비 최소 할인율(%p). 5면 -5% 이하만. */
  minDiscountPct?: number;
  /** 직전 대비 최소 인하율(%p). 3이면 -3% 이하만. */
  minCutPct?: number;
  /** 등록 후 N일 이내 매물만. 0이면 조건 없음. */
  maxDaysListed?: number;
  /** 인하가 N일 이내에 관측된 매물만. 0이면 조건 없음. */
  cutWithinDays?: number;
  /** 관측 최고가 대비 이 %p 이상 내린 매물만. */
  minPeakCutPct?: number;
  onlyUrgent?: boolean;
  onlyDirect?: boolean;
  minScore?: number;
  limit?: number;
  offset?: number;
}

/** 필터 적용. 정렬은 점수 → 인하율 → 최근 등록 순. */
export function filterLiveListings(rows: LiveListingRow[], filter: LiveListingFilter = {}): LiveListingRow[] {
  const lawdCds = filter.lawdCds && filter.lawdCds.length > 0 ? new Set(filter.lawdCds) : null;
  const sourceIds = filter.sourceIds && filter.sourceIds.length > 0 ? new Set(filter.sourceIds) : null;
  const areaBand = filter.areaBand ?? 'all';
  const tradeType = filter.tradeType ?? 'all';

  return sortLiveListingRows(rows.filter((row) => (lawdCds ? lawdCds.has(row.lawdCd) : true)))
    .filter((row) => areaBand === 'all' || row.areaBand === areaBand)
    .filter((row) => tradeType === 'all' || row.tradeType === tradeType)
    .filter((row) => (sourceIds ? sourceIds.has(row.sourceId) : true))
    .filter((row) => {
      const min = filter.minDiscountPct ?? 0;
      if (min <= 0) return true;
      return row.discountPct !== null && row.discountPct <= -min;
    })
    .filter((row) => {
      const min = filter.minCutPct ?? 0;
      if (min <= 0) return true;
      return row.cutPct !== null && row.cutPct <= -min;
    })
    .filter((row) => {
      const days = filter.maxDaysListed ?? 0;
      return days <= 0 ? true : row.daysListed <= days;
    })
    .filter((row) => {
      const days = filter.cutWithinDays ?? 0;
      if (days <= 0) return true;
      return row.daysSinceCut !== null && row.daysSinceCut <= days;
    })
    .filter((row) => {
      const min = filter.minPeakCutPct ?? 0;
      if (min <= 0) return true;
      return row.peakCutPct !== null && row.peakCutPct <= -min;
    })
    .filter((row) => (filter.onlyUrgent ? row.urgent : true))
    .filter((row) => (filter.onlyDirect ? row.agentType === 'owner' : true))
    .filter((row) => row.liveScore >= (filter.minScore ?? 0))
    .slice(filter.offset ?? 0, (filter.offset ?? 0) + (filter.limit ?? Number.POSITIVE_INFINITY));
}

export interface LiveListingSummary {
  count: number;
  /** 직전 관측 대비 내린 매물 수. */
  cutCount: number;
  directCount: number;
  urgentCount: number;
  /** 등록 7일 이내. */
  newCount7d: number;
  medianCutPct: number;
  /** 가장 큰 인하율(음수). */
  maxCutPct: number;
  medianDiscountPct: number;
  /** 가장 큰 시세 대비 할인율(음수). */
  deepestDiscountPct: number;
  medianDaysListed: number;
  bySource: Record<string, number>;
}

export function liveListingSummary(rows: LiveListingRow[]): LiveListingSummary {
  const cuts = rows.map((row) => row.cutPct).filter((value): value is number => value !== null);
  const discounts = rows.map((row) => row.discountPct).filter((value): value is number => value !== null);
  const bySource: Record<string, number> = {};
  for (const row of rows) bySource[row.sourceId] = (bySource[row.sourceId] ?? 0) + 1;

  return {
    count: rows.length,
    cutCount: rows.filter((row) => row.cutPct !== null && row.cutPct < 0).length,
    directCount: rows.filter((row) => row.agentType === 'owner').length,
    urgentCount: rows.filter((row) => row.urgent).length,
    newCount7d: rows.filter((row) => row.daysListed <= 7).length,
    medianCutPct: cuts.length === 0 ? 0 : pct(median(cuts)),
    maxCutPct: cuts.length === 0 ? 0 : Math.min(...cuts),
    medianDiscountPct: discounts.length === 0 ? 0 : pct(median(discounts)),
    deepestDiscountPct: discounts.length === 0 ? 0 : Math.min(...discounts),
    medianDaysListed: rows.length === 0 ? 0 : median(rows.map((row) => row.daysListed)),
    bySource,
  };
}

/** 수집기가 직전 상태로 들고 있는 최소 정보. 전체 매물 행을 다시 읽지 않아도 인하 판정이 된다. */
export type ListingSnapshot = Pick<LiveListing, 'listingId' | 'priceKrw' | 'depositKrw' | 'lastSeenAt'>;

export interface ListingChange {
  listing: LiveListing;
  previousPriceKrw: number | null;
  currentPriceKrw: number | null;
  changeKrw: number | null;
  changePct: number | null;
}

export interface ListingSnapshotDiff {
  added: LiveListing[];
  changed: ListingChange[];
  priceCut: ListingChange[];
  priceUp: ListingChange[];
  removed: Array<{ listingId: string; lastSeenAt: string }>;
  unchanged: number;
  /** 이번 관측에서 DB에 남길 행. 최초 관측·가격 변동만 포함한다. */
  observations: ListingPriceObservation[];
}

/**
 * 직전 수집 결과와 이번 수집 결과를 비교한다.
 *
 * 수집기가 같은 매물을 10분마다 다시 읽으므로, 값이 같을 때 이력을 쌓으면 테이블만 커진다.
 * 그래서 관측 기록은 '처음 본 매물'과 '가격이 바뀐 매물'에만 남기고,
 * 사라진 매물은 삭제 대신 status=removed로 두어 이력이 끊기지 않게 한다.
 */
export function diffListingSnapshots(
  previous: ListingSnapshot[],
  current: LiveListing[],
  observedAt: string,
): ListingSnapshotDiff {
  const previousById = new Map(previous.map((row) => [row.listingId, row]));
  const currentIds = new Set(current.map((row) => row.listingId));
  const added: LiveListing[] = [];
  const changed: ListingChange[] = [];
  const observations: ListingPriceObservation[] = [];
  let unchanged = 0;

  for (const listing of current) {
    const before = previousById.get(listing.listingId);
    if (!before) {
      added.push(listing);
      observations.push({
        listingId: listing.listingId,
        observedAt,
        priceKrw: listing.priceKrw,
        depositKrw: listing.depositKrw,
        monthlyRentKrw: listing.monthlyRentKrw,
        previousPriceKrw: null,
        changeKrw: null,
        changePct: null,
        note: '최초 관측',
      });
      continue;
    }

    const beforePrice = before.priceKrw;
    const afterPrice = listing.priceKrw;
    if (beforePrice === afterPrice && before.depositKrw === listing.depositKrw) {
      unchanged += 1;
      continue;
    }

    const changeKrw = beforePrice !== null && afterPrice !== null ? afterPrice - beforePrice : null;
    const changePct =
      beforePrice !== null && beforePrice > 0 && afterPrice !== null
        ? pct(((afterPrice - beforePrice) / beforePrice) * 100)
        : null;
    const entry: ListingChange = {
      listing,
      previousPriceKrw: beforePrice,
      currentPriceKrw: afterPrice,
      changeKrw,
      changePct,
    };
    changed.push(entry);
    observations.push({
      listingId: listing.listingId,
      observedAt,
      priceKrw: afterPrice,
      depositKrw: listing.depositKrw,
      monthlyRentKrw: listing.monthlyRentKrw,
      previousPriceKrw: beforePrice,
      changeKrw,
      changePct,
      note: changePct !== null && changePct < 0 ? '인하' : changePct !== null && changePct > 0 ? '인상' : '조건 변경',
    });
  }

  const removed = previous
    .filter((row) => !currentIds.has(row.listingId))
    .map((row) => ({ listingId: row.listingId, lastSeenAt: row.lastSeenAt }));

  return {
    added,
    changed,
    priceCut: changed.filter((row) => row.changeKrw !== null && row.changeKrw < 0),
    priceUp: changed.filter((row) => row.changeKrw !== null && row.changeKrw > 0),
    removed,
    unchanged,
    observations,
  };
}

/** 알림·카드에 쓰는 한 줄 문장. */
export function describeLiveListingChange(changePct: number): string {
  if (changePct < 0) return `직전 호가 대비 ${Math.abs(changePct).toFixed(1)}% 인하`;
  if (changePct > 0) return `직전 호가 대비 ${changePct.toFixed(1)}% 인상`;
  return '호가 변동 없음';
}

/** 화면·문서에서 쓰는 등급 라벨. radar.ts와 같은 등급 체계를 쓴다. */
export function liveListingGradeLabel(grade: DealGrade): string {
  if (grade === 'strong') return '지금 문의';
  if (grade === 'good') return '검토';
  if (grade === 'watch') return '관찰';
  return '기준 미달';
}

/** 면적 구간 라벨. 호가 화면 필터 칩이 radar.ts와 같은 문구를 쓴다. */
export function liveAreaBandLabel(band: AreaBandKey | 'all'): string {
  return band === 'all' ? '전체 면적' : AREA_BAND_RANGES[band].label;
}

export { DEAL_GRADE_THRESHOLDS as LIVE_GRADE_THRESHOLDS };
