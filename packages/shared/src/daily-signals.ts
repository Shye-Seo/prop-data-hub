import { AREA_BAND_RANGES, areaBandOf, sigunguOf } from './radar';
import type {
  AreaBandKey,
  DailyCluster,
  DailySignal,
  DailySignalCode,
  ListingSourceId,
  LiveListingRow,
} from './types';

/**
 * 부산 부동산 데일리 — 신호 추출과 클러스터링.
 *
 * 실시간 호가 레이더(`live-listings.ts`)는 "지금 걸린 매물이 시세보다 싼가"를 매물 단위로 점수화한다.
 * 이 모듈은 그 위에서 **오늘 무엇이 움직였는가**만 남긴다. 매일 아침 같은 형식으로 발행하려면
 * (1) 사건을 시간 창으로 자르고 (2) 같은 단지·면적의 사건을 묶고 (3) 두 축 점수로 걸러야 한다.
 * 점수는 `daily-brief.ts`에 있고, 여기서는 사건의 사실만 만든다.
 *
 * 판단 기준(모두 이 파일 한 곳):
 * - 창: 데일리 72시간, 주간 168시간. 수집이 10분 주기여도 주말·수집 중단(429·CAPTCHA)으로
 *   하루가 비면 24시간 창은 사건을 통째로 놓친다. 그래서 사흘을 기본으로 두고, 리포트 머리에 창을 적는다.
 * - 호가 인하: 직전 관측 대비 -1.5% 이하. 0.5~1%대 흔들림은 협상 여지가 아니라 반올림 수준이라 뺀다.
 * - 단계 인하: 이번 창의 인하가 -1.5% 미만이어도 관측 최고가 대비 -5% 이하면 남긴다(나눠 내린 매물).
 * - 신규 급매: 이번 창에 **처음 관측**되고, 등록 7일 이내이며, 급매 키워드가 있거나 시세 대비 -7% 이하.
 *   오래 걸려 있던 매물을 수집기가 처음 본 경우(수집 시작 직후)는 '신규 매물'이 아니라 '새로 발견'이므로
 *   등록일 조건을 함께 본다.
 * - 매물 하나는 가장 강한 사건 하나로만 센다. 같은 매물이 '인하'와 '급매'로 두 번 세어지면
 *   클러스터 폭이 부풀려져 중요도 점수가 왜곡된다.
 * - 인상은 카드 신호로 세지 않는다. 이 발행물은 매수자용이라 인상은 '기회'가 아니고, 인상만으로 클러스터를 만들면
 *   '오늘 살 만한 변화'가 흐려진다. 인상 관측은 listing_price_history와 레이더 화면(`호가 인상`)에 그대로 남는다.
 *
 * 호가는 중개사·소유주가 붙인 희망 가격이며 실거래가가 아니다. 이 구분은 리포트 문구까지 유지한다.
 */

/** 데일리 기본 창. 주말·수집 중단을 견디는 사흘. */
export const DAILY_WINDOW_HOURS = 72;

/** 주간 창. 7일. */
export const WEEKLY_WINDOW_HOURS = 168;

/** 호가 변동으로 볼 최소 인하율(%p). */
export const DAILY_MIN_CUT_PCT = 1.5;

/** 나눠 내린 매물을 잡는 관측 최고가 대비 인하율(%p). */
export const DAILY_STEP_CUT_PCT = 5;

/** 신규 저가 매물로 볼 기준 시세 대비 할인율(%p). */
export const DAILY_DEEP_DISCOUNT_PCT = 7;

/** 신규 매물로 인정하는 등록 경과일. */
export const DAILY_NEW_LISTING_DAYS = 7;

/** 신호 이름. 화면·리포트·테스트가 같은 문구를 쓴다. */
export const DAILY_SIGNAL_LABEL: Record<DailySignalCode, string> = {
  price_cut: '호가 인하',
  step_cut: '단계 인하',
  new_urgent: '신규 급매',
  deep_discount: '신규 저가',
};

/** 신호 코드 순서. 요약 표의 행 순서를 고정한다. */
export const DAILY_SIGNAL_CODES: DailySignalCode[] = ['price_cut', 'step_cut', 'new_urgent', 'deep_discount'];

export function dailyAreaLabel(band: AreaBandKey): string {
  return AREA_BAND_RANGES[band].label;
}

function toMs(value: string | null | undefined): number | null {
  if (!value) return null;
  const text = value.length === 10 ? `${value}T00:00:00Z` : value;
  const ms = Date.parse(text);
  return Number.isFinite(ms) ? ms : null;
}

function hoursBetween(fromIso: string, toIso: string): number {
  const from = toMs(fromIso);
  const to = toMs(toIso);
  if (from === null || to === null) return 0;
  return Math.max(0, (to - from) / 3_600_000);
}

/** 매물의 관측 이력을 시간순으로 정렬한다(샘플·DB 모두 오래된 순이지만 방어적으로 다시 세운다). */
export function sortedListingHistory(row: LiveListingRow) {
  return [...row.priceHistory].sort((a, b) => a.observedAt.localeCompare(b.observedAt));
}

interface RecentCut {
  index: number;
  observedAt: string;
  changePct: number;
  previousPriceKrw: number | null;
  currentPriceKrw: number | null;
}

/** 창 안에서 마지막으로 관측된 인하 지점. 창 밖의 인하는 오늘 사건이 아니다. */
function lastCutWithin(row: LiveListingRow, windowStartMs: number, nowMs: number): RecentCut | null {
  const history = sortedListingHistory(row);
  for (let index = history.length - 1; index >= 0; index -= 1) {
    const point = history[index]!;
    if (point.changePct === null || point.changePct >= 0) continue;
    const observedMs = toMs(point.observedAt);
    if (observedMs === null || observedMs < windowStartMs || observedMs > nowMs) continue;
    return {
      index,
      observedAt: point.observedAt,
      changePct: point.changePct,
      previousPriceKrw: index > 0 ? history[index - 1]!.priceKrw : null,
      currentPriceKrw: point.priceKrw,
    };
  }
  return null;
}

function baseSignal(row: LiveListingRow, code: DailySignalCode): Omit<DailySignal, 'detectedAt' | 'magnitudePct'> {
  return {
    code,
    listingId: row.listingId,
    sourceId: row.sourceId,
    complexId: row.complexId,
    complexName: row.complexName,
    lawdCd: row.lawdCd,
    sigungu: sigunguOf(row.lawdCd),
    dong: row.dong,
    areaBand: areaBandOf(row.areaM2),
    areaM2: row.areaM2,
    propertyType: row.propertyType,
    agentType: row.agentType,
    previousPriceKrw: null,
    currentPriceKrw: row.priceKrw,
    changeKrw: null,
    changePct: null,
    peakCutPct: row.peakCutPct,
    discountPct: row.discountPct,
    referenceSamples: row.referenceSamples,
    daysListed: row.daysListed,
    urgent: row.urgent,
  };
}

export interface ExtractDailySignalsParams {
  now: string;
  windowHours?: number;
}

/**
 * 레이더 행에서 창 안의 사건을 뽑는다. 정렬은 사건 시각 → 매물 ID로 고정해
 * 같은 입력이면 리포트 문장까지 같은 순서가 나오게 한다.
 */
export function extractDailySignals(rows: LiveListingRow[], params: ExtractDailySignalsParams): DailySignal[] {
  const windowHours = params.windowHours ?? DAILY_WINDOW_HOURS;
  const nowMs = toMs(params.now);
  if (nowMs === null) return [];
  const windowStartMs = nowMs - windowHours * 3_600_000;
  const signals: DailySignal[] = [];

  for (const row of rows) {
    if (row.status !== 'active' || row.tradeType !== 'sale') continue;

    const cut = lastCutWithin(row, windowStartMs, nowMs);
    if (cut) {
      const magnitude = Math.abs(cut.changePct);
      const stepCut = row.peakCutPct;
      if (magnitude >= DAILY_MIN_CUT_PCT) {
        signals.push({
          ...baseSignal(row, 'price_cut'),
          detectedAt: cut.observedAt,
          magnitudePct: Number(magnitude.toFixed(1)),
          previousPriceKrw: cut.previousPriceKrw,
          currentPriceKrw: cut.currentPriceKrw,
          changeKrw:
            cut.previousPriceKrw !== null && cut.currentPriceKrw !== null ? cut.currentPriceKrw - cut.previousPriceKrw : null,
          changePct: Number(cut.changePct.toFixed(1)),
        });
        continue;
      }
      if (stepCut !== null && stepCut <= -DAILY_STEP_CUT_PCT) {
        signals.push({
          ...baseSignal(row, 'step_cut'),
          detectedAt: cut.observedAt,
          magnitudePct: Number(Math.abs(stepCut).toFixed(1)),
          previousPriceKrw: cut.previousPriceKrw,
          currentPriceKrw: cut.currentPriceKrw,
          changeKrw:
            cut.previousPriceKrw !== null && cut.currentPriceKrw !== null ? cut.currentPriceKrw - cut.previousPriceKrw : null,
          changePct: Number(cut.changePct.toFixed(1)),
        });
        continue;
      }
    }

    // 가격 사건이 창 안에 없으면, 이번 창에 처음 관측된 신규 매물만 남긴다.
    if (hoursBetween(row.firstSeenAt, params.now) > windowHours) continue;
    if (row.daysListed > DAILY_NEW_LISTING_DAYS) continue;

    if (row.discountPct !== null && row.discountPct <= -DAILY_DEEP_DISCOUNT_PCT) {
      signals.push({
        ...baseSignal(row, 'deep_discount'),
        detectedAt: row.firstSeenAt,
        magnitudePct: Number(Math.abs(row.discountPct).toFixed(1)),
      });
      continue;
    }
    if (row.urgent) {
      signals.push({
        ...baseSignal(row, 'new_urgent'),
        detectedAt: row.firstSeenAt,
        magnitudePct: row.discountPct !== null ? Number(Math.abs(row.discountPct).toFixed(1)) : 0,
      });
    }
  }

  return signals.sort((a, b) => a.detectedAt.localeCompare(b.detectedAt) || a.listingId.localeCompare(b.listingId));
}

/** 단지 식별 키. 직거래 매물은 complexId가 없어 구·단지명으로 묶는다. */
export function complexKeyOf(signal: Pick<DailySignal, 'complexId' | 'lawdCd' | 'complexName'>): string {
  return signal.complexId ?? `${signal.lawdCd}:${signal.complexName}`;
}

function pct(value: number): number {
  return Number(value.toFixed(1));
}

/**
 * 신호를 (단지, 면적 구간)으로 묶는다.
 *
 * 같은 단지의 여러 매물이 같은 주에 내려가면 매물 하나의 인하보다 시장 신호가 크다.
 * 클러스터에는 같은 구에서 함께 움직인 다른 단지 수를 붙여, 중요도 점수가 '넓게 퍼진 변화'를
 * 읽을 수 있게 한다(단지 하나의 큰 인하와 구 전체의 작은 인하는 다른 사건이다).
 */
export function clusterDailySignals(
  signals: DailySignal[],
  options: { householdsByComplexId?: Record<string, number> } = {},
): DailyCluster[] {
  const groups = new Map<string, DailySignal[]>();
  for (const signal of signals) {
    const key = `${complexKeyOf(signal)}|${signal.areaBand}`;
    const list = groups.get(key);
    if (list) list.push(signal);
    else groups.set(key, [signal]);
  }

  // 구 단위 확산: 같은 구에서 가격이 움직인 단지 집합.
  const districtComplexes = new Map<string, Set<string>>();
  for (const signal of signals) {
    if (signal.code !== 'price_cut' && signal.code !== 'step_cut') continue;
    const set = districtComplexes.get(signal.lawdCd) ?? new Set<string>();
    set.add(complexKeyOf(signal));
    districtComplexes.set(signal.lawdCd, set);
  }

  const clusters: DailyCluster[] = [];
  for (const [key, members] of groups) {
    const sorted = [...members].sort((a, b) => b.magnitudePct - a.magnitudePct || a.listingId.localeCompare(b.listingId));
    const first = sorted[0]!;
    const order: DailySignalCode[] = ['price_cut', 'step_cut', 'deep_discount', 'new_urgent'];
    const primaryCode = order.find((code) => sorted.some((signal) => signal.code === code)) ?? first.code;
    const priceSignals = sorted.filter((signal) => signal.code === 'price_cut' || signal.code === 'step_cut');
    const cuts = priceSignals.map((signal) => signal.changePct).filter((value): value is number => value !== null && value < 0);
    const peaks = sorted.map((signal) => signal.peakCutPct).filter((value): value is number => value !== null && value < 0);
    const discounts = sorted
      .map((signal) => signal.discountPct)
      .filter((value): value is number => value !== null);
    const totalCutKrw = priceSignals.reduce((sum, signal) => {
      if (signal.changeKrw !== null && signal.changeKrw < 0) return sum + Math.abs(signal.changeKrw);
      return sum;
    }, 0);
    const complexKey = complexKeyOf(first);
    const detected = sorted.map((signal) => signal.detectedAt).sort();
    const appearanceDays = [...new Set(detected.map((value) => value.slice(0, 10)))].sort();

    clusters.push({
      clusterId: key,
      complexKey,
      complexId: first.complexId,
      complexName: first.complexName,
      lawdCd: first.lawdCd,
      sigungu: first.sigungu,
      dong: first.dong,
      areaBand: first.areaBand,
      areaLabel: dailyAreaLabel(first.areaBand),
      signals: sorted,
      listingCount: sorted.length,
      channels: [...new Set(sorted.map((signal) => signal.sourceId))].sort() as ListingSourceId[],
      primaryCode,
      urgentCount: sorted.filter((signal) => signal.urgent).length,
      ownerCount: sorted.filter((signal) => signal.agentType === 'owner').length,
      newCount: sorted.filter((signal) => signal.code === 'new_urgent' || signal.code === 'deep_discount').length,
      deepestCutPct: cuts.length > 0 ? pct(Math.min(...cuts)) : null,
      peakCutPct: peaks.length > 0 ? pct(Math.min(...peaks)) : null,
      deepestDiscountPct: discounts.length > 0 ? pct(Math.min(...discounts)) : null,
      totalCutKrw,
      households: first.complexId ? (options.householdsByComplexId?.[first.complexId] ?? null) : null,
      districtComplexCount: Math.max(0, (districtComplexes.get(first.lawdCd)?.size ?? 1) - 1),
      firstDetectedAt: detected[0]!,
      lastDetectedAt: detected.at(-1)!,
      appearanceDays,
    });
  }

  return clusters.sort(
    (a, b) =>
      b.listingCount - a.listingCount ||
      (a.deepestCutPct ?? 0) - (b.deepestCutPct ?? 0) ||
      a.clusterId.localeCompare(b.clusterId),
  );
}

/** 채널 라벨. 리포트·화면이 소스 이름 대신 매물 성격으로 보여준다. */
export function dailyChannelLabel(channels: ListingSourceId[]): string {
  if (channels.length === 0) return '채널 미상';
  if (channels.length > 1) return '중개·직거래';
  return channels[0] === 'naver_land' ? '중개 매물' : '동네 직거래';
}

/** 클러스터의 대표 매물. 카드의 가격·근거 링크가 이 매물을 가리킨다. */
export function representativeSignal(cluster: DailyCluster): DailySignal {
  const priceFirst = cluster.signals.find((signal) => signal.code === 'price_cut' || signal.code === 'step_cut');
  return priceFirst ?? cluster.signals[0]!;
}

