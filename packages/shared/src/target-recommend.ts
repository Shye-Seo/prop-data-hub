import { formatAreaM2AndPyeong } from './metrics';
import { areaBandOf, sigunguOf } from './radar';
import { POPULARITY_GRADE_LABEL, infraOf, passesPopularityFilter } from './popularity';
import type {
  ApartmentComplex,
  AreaBandKey,
  ComplexInfra,
  ComplexPopularity,
  LiveListingRow,
} from './types';

/**
 * 5대 타겟 맞춤 추천.
 *
 * 같은 매물이라도 누가 사느냐에 따라 값이 다르다. 반려견 가구에게는 산책로가, 아이 키우는 집에는
 * 초품아·학군이, 혼자 사는 집에는 역세권·생활편의가 먼저다. 이 모듈은 타겟마다 9개 지표의
 * 가중치를 달리 두고 100점으로 환산해 순위를 매긴다. 근거(reasons)는 화면에 문장으로 그대로 나간다.
 *
 * 지표는 모두 0~100으로 정규화한다.
 * - 입지 4축(공원·학군·교통·생활): 단지 인프라 점수 그대로
 * - 면적 적합도: 타겟이 선호하는 전용면적 구간
 * - 신축성: 준공연도
 * - 규모: 세대수
 * - 유동성: 최근 12개월 매매 거래 건수
 * - 가격 메리트: 시세 대비 할인율 + 직전 호가 인하
 *
 * '인기 떨어지는 매물 제외'가 켜져 있으면 입지·유동성·가격 흐름 기준(popularity.ts)을
 * 통과하지 못한 단지의 매물은 순위에서 빠진다.
 */

export type BuyerTargetId = 'pet' | 'family' | 'single' | 'newlywed' | 'long_term';

export type TargetMetricKey =
  | 'park'
  | 'school'
  | 'transit'
  | 'living'
  | 'areaFit'
  | 'newness'
  | 'scale'
  | 'liquidity'
  | 'value';

export const TARGET_METRIC_LABEL: Record<TargetMetricKey, string> = {
  park: '공원·산책',
  school: '학군',
  transit: '교통',
  living: '생활',
  areaFit: '면적 적합',
  newness: '신축성',
  scale: '단지 규모',
  liquidity: '거래 유동성',
  value: '가격 메리트',
};

export interface BuyerTargetProfile {
  id: BuyerTargetId;
  emoji: string;
  label: string;
  /** 칩 아래 한 줄 설명. */
  tagline: string;
  /** 추천 카드 머리에 쓰는 우선순위 문장. */
  priority: string;
  /** 9개 지표 가중치(합 100). */
  weights: Record<TargetMetricKey, number>;
  /** 전용면적 구간별 적합도. */
  areaFit: Record<AreaBandKey, number>;
  /** 이 점수 아래로 떨어지면 카드에 주의 문구를 붙인다. */
  cautionBelow: number;
}

export const BUYER_TARGETS: BuyerTargetProfile[] = [
  {
    id: 'pet',
    emoji: '🐶',
    label: '반려견 가구',
    tagline: '공원·산책로·수변 접근이 먼저',
    priority: '공원·산책 34 · 생활 15 · 교통 13 · 면적 12 · 규모·신축 16 · 가격 6',
    weights: { park: 34, living: 15, transit: 13, areaFit: 12, newness: 8, scale: 8, value: 6, school: 2, liquidity: 2 },
    areaFit: { under60: 70, '60to85': 100, '85to115': 90, over115: 80 },
    cautionBelow: 60,
  },
  {
    id: 'family',
    emoji: '👶',
    label: '아이 키우는 집',
    tagline: '초품아·학군·대단지·안전 보행',
    priority: '학군 30 · 공원 16 · 규모 14 · 교통 12 · 생활 10 · 면적 10 · 신축 4',
    weights: { park: 16, school: 30, transit: 12, living: 10, areaFit: 10, newness: 4, scale: 14, value: 2, liquidity: 2 },
    areaFit: { under60: 55, '60to85': 92, '85to115': 100, over115: 85 },
    cautionBelow: 60,
  },
  {
    id: 'single',
    emoji: '🧍',
    label: '혼자 살 집',
    tagline: '역세권·직주근접·소형·생활인프라',
    priority: '교통 30 · 생활 22 · 면적 20 · 가격 12 · 신축 8 · 공원·규모 6',
    weights: { park: 3, school: 1, transit: 30, living: 22, areaFit: 20, newness: 8, scale: 3, value: 12, liquidity: 1 },
    areaFit: { under60: 100, '60to85': 92, '85to115': 45, over115: 20 },
    cautionBelow: 60,
  },
  {
    id: 'newlywed',
    emoji: '💑',
    label: '신혼부부',
    tagline: '59~84㎡·준신축·교통·가성비',
    priority: '가격 24 · 면적 22 · 신축 18 · 교통 16 · 생활 10 · 학군 6',
    weights: { park: 3, school: 6, transit: 16, living: 10, areaFit: 22, newness: 18, scale: 0, value: 24, liquidity: 1 },
    areaFit: { under60: 80, '60to85': 100, '85to115': 85, over115: 50 },
    cautionBelow: 62,
  },
  {
    id: 'long_term',
    emoji: '📈',
    label: '장기적 관점',
    tagline: '대단지·브랜드·학군·역세권·하방경직성',
    priority: '규모 20 · 유동성 18 · 학군 18 · 교통 16 · 공원 10 · 생활 8 · 가격 6 · 신축 4',
    weights: { park: 10, school: 18, transit: 16, living: 8, areaFit: 0, newness: 4, scale: 20, value: 6, liquidity: 18 },
    areaFit: { under60: 60, '60to85': 95, '85to115': 100, over115: 80 },
    cautionBelow: 62,
  },
];

export const DEFAULT_TARGET: BuyerTargetId = 'pet';

export function targetProfile(id: BuyerTargetId): BuyerTargetProfile {
  return BUYER_TARGETS.find((row) => row.id === id) ?? BUYER_TARGETS[0]!;
}

/** 준공연도 → 신축성 점수. 1985년 이전은 15점, 2025년 이후는 100점. */
export function newnessScore(builtYear: number): number {
  const score = ((builtYear - 1985) / 40) * 100;
  return Math.round(Math.max(15, Math.min(100, score)));
}

/** 세대수 → 규모 점수. 300세대 40점, 1,000세대 78점, 2,000세대 이상 100점. */
export function scaleScore(households: number): number {
  if (households <= 0) return 0;
  const score = 40 + Math.log10(households / 300) * 72;
  return Math.round(Math.max(30, Math.min(100, score)));
}

/** 최근 12개월 거래 건수 → 유동성 점수. 36건 이상은 만점. */
export function liquidityScore(volume12m: number): number {
  return Math.round(Math.max(0, Math.min(100, (volume12m / 36) * 100)));
}

/** 시세 대비 할인율·직전 인하 → 가격 메리트 점수. */
export function valueScore(discountPct: number | null, cutPct: number | null): number {
  const discount = discountPct ?? 0;
  let base: number;
  if (discount <= -12) base = 100;
  else if (discount <= -10) base = 92;
  else if (discount <= -8) base = 84;
  else if (discount <= -6) base = 74;
  else if (discount <= -4) base = 62;
  else if (discount <= -2) base = 52;
  else if (discount <= 0) base = 45;
  else base = Math.max(20, 45 - discount * 4);
  const cut = cutPct ?? 0;
  const cutBonus = cut <= -7 ? 12 : cut <= -5 ? 9 : cut <= -3 ? 6 : cut < 0 ? 3 : 0;
  return Math.round(Math.max(0, Math.min(100, base + cutBonus)));
}

function areaFitDetail(areaM2: number, band: AreaBandKey, target: BuyerTargetProfile): string {
  const bandLabel: Record<AreaBandKey, string> = {
    under60: '소형(60㎡ 이하)',
    '60to85': '59~84㎡',
    '85to115': '85~115㎡',
    over115: '115㎡ 초과',
  };
  return `${formatAreaM2AndPyeong(areaM2)} — ${target.label} 선호 ${bandLabel[band]} 구간`;
}

export interface TargetCandidate {
  listing: LiveListingRow;
  complex?: ApartmentComplex;
  popularity?: ComplexPopularity;
}

export interface TargetComponent {
  key: TargetMetricKey;
  label: string;
  weight: number;
  /** 0~100 정규화 값. */
  metric: number;
  /** 가중 반영 점수(가중치 × metric ÷ 100). */
  points: number;
  detail: string;
}

export interface TargetScoreResult {
  score: number;
  components: TargetComponent[];
  /** 왜 이 타겟에 맞는지, 기여가 큰 순서의 한 줄 근거. */
  reasons: string[];
  /** 이 타겟에는 약한 부분. */
  cautions: string[];
}

/** 매물 하나를 타겟 기준으로 점수화한다. */
export function scoreTarget(candidate: TargetCandidate, target: BuyerTargetProfile): TargetScoreResult {
  const { listing } = candidate;
  const infra: ComplexInfra = infraOf(candidate.complex);
  const band = areaBandOf(listing.areaM2);
  const volume12m = candidate.popularity?.volume12m ?? 0;
  const builtYear = candidate.complex?.builtYear ?? 0;
  const households = candidate.complex?.households ?? 0;

  const metrics: Array<{ key: TargetMetricKey; metric: number; detail: string }> = [
    { key: 'park', metric: infra.park.score, detail: `공원·산책 ${infra.park.score}점 · ${infra.park.note}` },
    { key: 'school', metric: infra.school.score, detail: `학군 ${infra.school.score}점 · ${infra.school.note}` },
    { key: 'transit', metric: infra.transit.score, detail: `교통 ${infra.transit.score}점 · ${infra.transit.note}` },
    { key: 'living', metric: infra.living.score, detail: `생활 ${infra.living.score}점 · ${infra.living.note}` },
    { key: 'areaFit', metric: target.areaFit[band], detail: areaFitDetail(listing.areaM2, band, target) },
    {
      key: 'newness',
      metric: builtYear > 0 ? newnessScore(builtYear) : 45,
      detail: builtYear > 0 ? `${builtYear}년 준공 — 신축성 ${newnessScore(builtYear)}점` : '준공연도 정보 없음',
    },
    {
      key: 'scale',
      metric: households > 0 ? scaleScore(households) : 0,
      detail: households > 0 ? `${households.toLocaleString('ko-KR')}세대 — 규모 ${scaleScore(households)}점` : '세대수 정보 없음',
    },
    {
      key: 'liquidity',
      metric: liquidityScore(volume12m),
      detail: `최근 12개월 거래 ${volume12m}건 — 유동성 ${liquidityScore(volume12m)}점`,
    },
    {
      key: 'value',
      metric: valueScore(listing.discountPct, listing.cutPct),
      detail: `시세 대비 ${listing.discountPct === null ? '비교 불가' : `${listing.discountPct.toFixed(1)}%`}${
        listing.cutPct !== null && listing.cutPct < 0 ? ` · 직전 ${listing.cutPct.toFixed(1)}% 인하` : ''
      }`,
    },
  ];

  const components: TargetComponent[] = metrics.map((row) => {
    const weight = target.weights[row.key];
    return {
      key: row.key,
      label: TARGET_METRIC_LABEL[row.key],
      weight,
      metric: Math.round(row.metric),
      points: Number(((weight * row.metric) / 100).toFixed(1)),
      detail: row.detail,
    };
  });

  const score = Math.round(components.reduce((sum, row) => sum + row.points, 0));
  const reasons = components
    .filter((row) => row.weight >= 6)
    .sort((a, b) => b.points - a.points || b.metric - a.metric)
    .slice(0, 3)
    .map((row) => row.detail);
  const cautions = components
    .filter((row) => row.weight >= 10 && row.metric < target.cautionBelow)
    .sort((a, b) => b.weight - a.weight)
    .slice(0, 2)
    .map((row) => `${row.label} ${row.metric}점 — 이 타겟 기준(가중치 ${row.weight})에서는 약합니다.`);

  return { score, components, reasons, cautions };
}

export interface TargetRecommendation {
  listingId: string;
  complexId: string | null;
  complexName: string;
  lawdCd: string;
  sigungu: string;
  dong: string;
  areaM2: number;
  areaBand: AreaBandKey;
  priceKrw: number | null;
  pricePerPyeong: number;
  discountPct: number | null;
  cutPct: number | null;
  liveScore: number;
  households: number;
  builtYear: number;
  targetScore: number;
  rank: number;
  reasons: string[];
  cautions: string[];
  components: TargetComponent[];
  infra: ComplexInfra;
  popularity: ComplexPopularity | undefined;
}

export interface RankTargetParams {
  rows: LiveListingRow[];
  complexes: ApartmentComplex[];
  popularity?: Map<string, ComplexPopularity>;
  target: BuyerTargetId | BuyerTargetProfile;
  /** 인기 떨어지는 매물(입지·유동성·가격 흐름 미달)을 뺀다. */
  excludeDeclining?: boolean;
  limit?: number;
}

export interface TargetRanking {
  target: BuyerTargetProfile;
  items: TargetRecommendation[];
  universe: {
    /** 점수 대상 매물 수. */
    listings: number;
    /** 인기 필터로 뺀 매물 수. */
    excludedByPopularity: number;
    /** 인기 필터로 뺀 단지 수. */
    excludedComplexes: number;
    /** 입지 정보가 없어 인기 판정을 하지 못한 매물 수. */
    missingInfra: number;
  };
}

/**
 * 타겟별 추천 순위.
 * 점수가 같으면 시세 대비 할인율이 큰 매물, 그다음 등록이 최근인 매물을 앞세운다.
 */
export function rankForTarget(params: RankTargetParams): TargetRanking {
  const target = typeof params.target === 'string' ? targetProfile(params.target) : params.target;
  const complexById = new Map(params.complexes.map((complex) => [complex.complexId, complex]));
  const excludedComplexes = new Set<string>();
  let excludedByPopularity = 0;
  let missingInfra = 0;

  const items: TargetRecommendation[] = [];
  for (const row of params.rows) {
    const complex = row.complexId ? complexById.get(row.complexId) : undefined;
    const popularity = row.complexId ? params.popularity?.get(row.complexId) : undefined;
    // 동네 직거래·오피스텔처럼 단지 단위 인기 판정이 없는 매물은 빼지 않고 '정보 없음'으로 남긴다.
    // 인기 필터는 판정이 실패한 단지만 거른다.
    if (params.excludeDeclining && popularity && !passesPopularityFilter(popularity)) {
      excludedByPopularity += 1;
      if (row.complexId) excludedComplexes.add(row.complexId);
      continue;
    }
    if (!complex?.infra) missingInfra += 1;
    const scored = scoreTarget({ listing: row, complex, popularity }, target);
    items.push({
      listingId: row.listingId,
      complexId: row.complexId,
      complexName: row.complexName,
      lawdCd: row.lawdCd,
      sigungu: sigunguOf(row.lawdCd),
      dong: row.dong,
      areaM2: row.areaM2,
      areaBand: areaBandOf(row.areaM2),
      priceKrw: row.priceKrw,
      pricePerPyeong: row.pricePerPyeong,
      discountPct: row.discountPct,
      cutPct: row.cutPct,
      liveScore: row.liveScore,
      households: complex?.households ?? 0,
      builtYear: complex?.builtYear ?? 0,
      targetScore: scored.score,
      rank: 0,
      reasons: scored.reasons,
      cautions: scored.cautions,
      components: scored.components,
      infra: infraOf(complex),
      popularity,
    });
  }

  items.sort(
    (a, b) =>
      b.targetScore - a.targetScore ||
      (a.discountPct ?? 0) - (b.discountPct ?? 0) ||
      b.liveScore - a.liveScore ||
      a.listingId.localeCompare(b.listingId),
  );
  const limited = typeof params.limit === 'number' ? items.slice(0, params.limit) : items;
  limited.forEach((item, index) => {
    item.rank = index + 1;
  });

  return {
    target,
    items: limited,
    universe: {
      listings: params.rows.length,
      excludedByPopularity,
      excludedComplexes: excludedComplexes.size,
      missingInfra,
    },
  };
}

/** 카드 배지에 쓰는 인기 등급 문구. */
export function popularityLabel(entry: ComplexPopularity | undefined): string {
  return entry ? POPULARITY_GRADE_LABEL[entry.grade] : '인기 정보 없음';
}
