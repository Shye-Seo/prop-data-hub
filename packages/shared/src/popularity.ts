import { median, shiftMonth } from './metrics';
import type {
  ApartmentComplex,
  AptTransaction,
  ComplexInfra,
  ComplexPopularity,
  InfraAxisKey,
  PopularityGrade,
} from './types';

/**
 * 단지 인기·유동성 판정.
 *
 * 급매 레이더는 '싸게 나온 매물'을 찾지만, 싸다는 이유가 인기가 식어서인 경우가 많다.
 * 그래서 가격만 보지 않고 ① 입지 인프라 ② 거래 유동성 ③ 최근 12개월 가격 흐름을 함께 본다.
 * 세 축을 통과한 단지만 '인기 유지'로 두고, 화면의 '인기 떨어지는 매물 제외' 토글이 이 판정을 쓴다.
 *
 * 기준값(한 곳에서 관리):
 * - 입지 점수 55점 이상: 교통·학군·공원·생활 네 축 평균. 한 축만 좋고 나머지가 바닥인 단지는 통과하지 못한다.
 * - 최근 12개월 거래 12건 이상: 시세를 확인할 표본이 있는가. 350세대 단지 기준 연 3.4% 수준이다.
 * - 최근 12개월 평당가 변동 -6% 이상: 장기 하락 국면의 단지는 급매가 아니라 추세 하락으로 본다.
 *
 * 입지 점수는 K-apt 단지 위치와 공개 지도로 정리한 표본이다. 실서비스에서는 학교·공원·상권 POI와
 * 도시철도 도보 거리 데이터가 이 자리를 채운다.
 */

export const INFRA_AXES: InfraAxisKey[] = ['transit', 'school', 'park', 'living'];

export const INFRA_AXIS_LABEL: Record<InfraAxisKey, string> = {
  transit: '교통',
  school: '학군',
  park: '공원·산책',
  living: '생활',
};

/** 인기 필터 기본 기준. 화면 설명·문서가 같은 값을 인용한다. */
export const POPULARITY_THRESHOLDS = {
  /** 네 축 평균 점수 하한. */
  minInfraScore: 55,
  /** 최근 12개월 매매 거래 건수 하한. */
  minVolume12m: 12,
  /** 최근 12개월 평당가 변동률 하한(%). 이보다 더 떨어지면 장기 하락으로 본다. */
  minChange12mPct: -6,
} as const;

export const POPULARITY_GRADE_LABEL: Record<PopularityGrade, string> = {
  hot: '인기 높음',
  warm: '인기 유지',
  cool: '관심 낮음',
  stale: '인기 하락',
};

/** 등급 점 색. 화면이 같은 등급을 같은 색으로 보여준다. */
export const POPULARITY_GRADE_DOT: Record<PopularityGrade, string> = {
  hot: 'bg-emerald-500',
  warm: 'bg-sky-500',
  cool: 'bg-amber-500',
  stale: 'bg-slate-400',
};

/** 입지 정보가 없는 단지에 쓰는 중립값. 점수를 만들어 내지 않고 '정보 없음'으로 표시한다. */
export const NEUTRAL_INFRA: ComplexInfra = {
  transit: { score: 50, anchor: null, note: '교통 입지 정보 없음' },
  school: { score: 50, anchor: null, note: '학군 입지 정보 없음' },
  park: { score: 50, anchor: null, note: '공원·산책 입지 정보 없음' },
  living: { score: 50, anchor: null, note: '생활 편의 입지 정보 없음' },
};

export function infraOf(complex: ApartmentComplex | undefined | null): ComplexInfra {
  return complex?.infra ?? NEUTRAL_INFRA;
}

/** 네 축 평균. 축별 가중치는 같다(어느 한 축이 0이어도 평균에서 손실이 크다). */
export function infraScore(infra: ComplexInfra): number {
  const total = INFRA_AXES.reduce((sum, axis) => sum + Math.max(0, Math.min(100, infra[axis].score)), 0);
  return Math.round(total / INFRA_AXES.length);
}

function clamp01to100(value: number): number {
  return Math.max(0, Math.min(100, value));
}

function pctChange(from: number, to: number): number {
  if (from <= 0) return 0;
  return Number((((to - from) / from) * 100).toFixed(1));
}

export interface BuildPopularityParams {
  complexes: ApartmentComplex[];
  transactions: AptTransaction[];
  /** 오래된 순 월 목록. 12개월 흐름을 이 목록의 마지막 월 기준으로 계산한다. */
  months: string[];
}

export interface PopularitySet {
  entries: ComplexPopularity[];
  byComplexId: Map<string, ComplexPopularity>;
  summary: {
    complexes: number;
    passing: number;
    excluded: number;
    medianInfraScore: number;
    medianVolume12m: number;
  };
}

/**
 * 단지별 인기·유동성을 계산한다.
 * 표본이 없는 단지도 항목에서 빠지지 않는다. 빠뜨리면 화면에서 '왜 안 보이는지'를 알 수 없기 때문이다.
 */
export function computeComplexPopularity(input: {
  complex: ApartmentComplex;
  transactions: AptTransaction[];
  months: string[];
}): ComplexPopularity {
  const endMonth = input.months.at(-1) ?? '';
  const startMonth = endMonth ? shiftMonth(endMonth, -11) : '';
  const sales = input.transactions.filter(
    (row) =>
      row.complexId === input.complex.complexId &&
      !row.canceled &&
      (!startMonth || row.dealMonth >= startMonth) &&
      (!endMonth || row.dealMonth <= endMonth),
  );

  const volume12m = sales.length;
  const turnoverPct = input.complex.households > 0 ? Number(((volume12m / input.complex.households) * 100).toFixed(2)) : 0;

  // 최근 12개월을 앞 3개월과 뒤 3개월로 나눠 평당가 중위값을 비교한다.
  // 한 달 표본이 1~2건이면 그 달 값에 좌우되므로 3개월 묶음을 쓴다.
  const firstStart = startMonth;
  const firstEnd = startMonth ? shiftMonth(startMonth, 2) : '';
  const lastStart = endMonth ? shiftMonth(endMonth, -2) : '';
  const firstRows = sales.filter((row) => (!firstStart || row.dealMonth >= firstStart) && (!firstEnd || row.dealMonth <= firstEnd));
  const lastRows = sales.filter((row) => (!lastStart || row.dealMonth >= lastStart) && (!endMonth || row.dealMonth <= endMonth));
  const firstPpp = firstRows.length > 0 ? median(firstRows.map((row) => row.pricePerPyeong)) : 0;
  const lastPpp = lastRows.length > 0 ? median(lastRows.map((row) => row.pricePerPyeong)) : 0;
  const change12mPct = firstPpp > 0 && lastPpp > 0 ? pctChange(firstPpp, lastPpp) : 0;

  const infra = infraOf(input.complex);
  const infraTotal = infraScore(infra);
  const volumeScore = clamp01to100((volume12m / 36) * 100);
  const turnoverScore = clamp01to100((turnoverPct / 2.5) * 100);
  const changeScore = clamp01to100(((change12mPct + 10) / 20) * 100);
  const popularityScore = Math.round(infraTotal * 0.4 + volumeScore * 0.3 + turnoverScore * 0.15 + changeScore * 0.15);

  const liquid = volume12m >= POPULARITY_THRESHOLDS.minVolume12m;
  const infraOk = infraTotal >= POPULARITY_THRESHOLDS.minInfraScore;
  const notDeclining = change12mPct >= POPULARITY_THRESHOLDS.minChange12mPct;

  const exclusionReasons: string[] = [];
  if (!infraOk) {
    exclusionReasons.push(
      `입지 ${infraTotal}점 — 기준 ${POPULARITY_THRESHOLDS.minInfraScore}점 미만(교통·학군·공원·생활 평균)`,
    );
  }
  if (!liquid) {
    exclusionReasons.push(
      `최근 12개월 거래 ${volume12m}건 — 기준 ${POPULARITY_THRESHOLDS.minVolume12m}건 미만(유동성 부족)`,
    );
  }
  if (!notDeclining) {
    exclusionReasons.push(
      `12개월 평당가 ${change12mPct.toFixed(1)}% — 기준 ${POPULARITY_THRESHOLDS.minChange12mPct}% 미만(장기 하락)`,
    );
  }

  const grade: PopularityGrade =
    popularityScore >= 70 ? 'hot' : popularityScore >= 55 ? 'warm' : popularityScore >= 40 ? 'cool' : 'stale';

  return {
    complexId: input.complex.complexId,
    complexName: input.complex.name,
    lawdCd: input.complex.lawdCd,
    infraScore: infraTotal,
    volume12m,
    turnoverPct,
    change12mPct,
    popularityScore,
    grade,
    liquid,
    infraOk,
    exclusionReasons,
  };
}

export function buildPopularitySet(params: BuildPopularityParams): PopularitySet {
  const entries = params.complexes.map((complex) =>
    computeComplexPopularity({ complex, transactions: params.transactions, months: params.months }),
  );
  const byComplexId = new Map(entries.map((entry) => [entry.complexId, entry]));
  const passing = entries.filter((entry) => entry.exclusionReasons.length === 0);
  return {
    entries,
    byComplexId,
    summary: {
      complexes: entries.length,
      passing: passing.length,
      excluded: entries.length - passing.length,
      medianInfraScore: entries.length === 0 ? 0 : median(entries.map((entry) => entry.infraScore)),
      medianVolume12m: entries.length === 0 ? 0 : median(entries.map((entry) => entry.volume12m)),
    },
  };
}

/** '인기 떨어지는 매물 제외' 판정. 기준을 모두 넘긴 단지만 true. */
export function passesPopularityFilter(entry: ComplexPopularity | undefined | null): boolean {
  return Boolean(entry && entry.exclusionReasons.length === 0);
}

/** 필터가 몇 곳을 왜 뺐는지 화면에 한 줄로 보여주기 위한 요약. */
export function describePopularityExclusion(entries: ComplexPopularity[]): string {
  const excluded = entries.filter((entry) => entry.exclusionReasons.length > 0);
  if (excluded.length === 0) return '인기·유동성 기준을 모두 통과했습니다.';
  // 사유는 입지 → 유동성 → 가격 흐름 순으로 쌓인다. 첫 사유를 대표로 세어 합이 제외 수와 같아지게 한다.
  let infra = 0;
  let thin = 0;
  let falling = 0;
  for (const entry of excluded) {
    if (!entry.infraOk) infra += 1;
    else if (!entry.liquid) thin += 1;
    else falling += 1;
  }
  const parts = [
    infra > 0 ? `입지 미달 ${infra}곳` : '',
    thin > 0 ? `거래 얇음 ${thin}곳` : '',
    falling > 0 ? `장기 하락 ${falling}곳` : '',
  ].filter(Boolean);
  return `${excluded.length}곳 제외 — ${parts.join(' · ')}`;
}
