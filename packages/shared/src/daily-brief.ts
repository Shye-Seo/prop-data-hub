import { formatAreaM2AndPyeong, formatKrwKorean, formatPct, median } from './metrics';
import { getSourceDescriptor } from './sources';
import {
  DAILY_MIN_CUT_PCT,
  DAILY_WINDOW_HOURS,
  DAILY_STEP_CUT_PCT,
  DAILY_DEEP_DISCOUNT_PCT,
  DAILY_NEW_LISTING_DAYS,
  DAILY_SIGNAL_CODES,
  DAILY_SIGNAL_LABEL,
  WEEKLY_WINDOW_HOURS,
  clusterDailySignals,
  dailyChannelLabel,
  extractDailySignals,
  representativeSignal,
} from './daily-signals';
import type {
  DailyBrief,
  DailyCard,
  DailyCluster,
  DailyEvidence,
  DailyGateStats,
  DailyRejectedCandidate,
  DailyScoreBreakdown,
  DailyScoreItem,
  DailySignalCode,
  LiveListingRow,
  WeeklyComplexRow,
  WeeklyDistrictRow,
  WeeklyReport,
} from './types';

/**
 * 부산 부동산 데일리 — 두 축 점수, 카드 선별, 마크다운/JSON 리포트.
 *
 * 왜 점수를 두 번 매기나:
 * - 매수 기회 점수(Pass A)는 "이 매물이 지금 살 만한가"를 본다. 시세 할인·인하 폭·급매·직거래.
 * - 시장 중요도 점수(Pass B)는 "오늘 이 변화가 시장에서 의미가 있는가"를 본다. 구 확산·클러스터 폭·금액·신선도.
 *   가격 깊이를 일부러 입력에서 뺐다. 두 축이 같은 값을 보면 점수를 두 번 매기는 의미가 없고,
 *   "한 건이 크게 내린 매물"이 매일 1등이 된다.
 * - 두 축은 서로 다른 기준(기본 40점·35점)을 모두 넘어야 카드가 된다. 한 축만 큰 후보는
 *   카드가 아니라 '빠진 후보' 표에 이유와 함께 남긴다. 사용자가 왜 빠졌는지 볼 수 있어야 신뢰가 생긴다.
 * - 순위는 두 점수의 **최솟값**(약한 고리)으로 정한다. 68·42와 55·55가 있으면 후자가 먼저다.
 *   한쪽만 튀는 이야기보다 양쪽이 고른 이야기가 '오늘 의미 있는 변화'에 가깝다.
 *
 * 발행물이므로 문장 규칙도 이 파일에 둔다:
 * - 호가는 희망 가격이고 실거래가가 아니라는 문장을 카드·리포트·고지에서 뺀 적 없다.
 * - 카드마다 근거 링크(앱 매물 화면 + 원천 데이터 경로)를 붙인다. 링크 없는 수치는 쓰지 않는다.
 * - 모든 리포트에 '투자 권유 아님' 고지를 고정 문구로 넣는다.
 */

/** 데일리 카드 수. 아침에 읽는 분량을 5장으로 고정한다. */
export const DAILY_TOP_CARDS = 5;

/** 두 축 게이트 기본값. */
export const DAILY_GATE_THRESHOLDS = {
  /** 매수 기회 점수 하한. 시세 대비 -5% 할인 또는 -3% 인하 + 급매·신규·직거래 중 하나. */
  minOpportunity: 30,
  /** 시장 중요도 점수 하한. 단지 규모·기준 표본·신선도 기본점(20~35)에 구 확산이나 클러스터 폭이 더해져야 한다. */
  minImportance: 30,
} as const;

/** 리포트 JSON 스키마 버전. 필드가 바뀌면 올린다. */
export const DAILY_REPORT_SCHEMA_VERSION = '1.0.0';

/** 배포된 데모 주소. 리포트의 근거 링크가 이 주소의 앱 화면을 가리킨다. */
export const DAILY_APP_BASE = 'https://shye-seo.github.io/prop-data-hub';

/**
 * 원천 데이터를 사람이 직접 확인할 수 있는 공개 화면.
 * 수집 엔드포인트(SOURCE_CATALOG)는 API 경로라 {complexNo} 같은 자리표시자가 있어 리포트 링크로 쓰지 않는다.
 */
export const DAILY_SOURCE_PUBLIC_URL: Record<'naver_land' | 'daangn_realestate', string> = {
  naver_land: 'https://new.land.naver.com/',
  daangn_realestate: 'https://realty.daangn.com/',
};

/** 고정 고지. 문구를 바꾸면 테스트·README도 함께 바꾼다. */
export const DAILY_DISCLAIMER =
  '이 리포트는 공개 데이터를 정리한 정보 제공 자료이며 투자 권유가 아닙니다. ' +
  '호가는 중개사·소유주가 붙인 희망 가격으로 실거래가가 아니고, 기준 시세는 같은 단지·면적 구간 최근 6개월 ' +
  '실거래가 3건 이상일 때만 계산합니다. 매수·매도 결정과 그 결과는 이용자 본인의 판단과 책임입니다.';

/** 계산 방법. 카드가 왜 올라왔는지 리포트마다 같은 문장으로 남긴다. */
export const DAILY_METHOD =
  `신호는 최근 ${DAILY_WINDOW_HOURS}시간 관측에서 직전 호가 대비 ${DAILY_MIN_CUT_PCT}% 이상 인하, ` +
  `관측 최고가 대비 ${DAILY_STEP_CUT_PCT}% 이상 단계 인하, 이번 창에 처음 관측된 등록 ${DAILY_NEW_LISTING_DAYS}일 이내 ` +
  `급매·저가(시세 대비 ${DAILY_DEEP_DISCOUNT_PCT}% 이하) 매물입니다. 같은 단지·같은 면적 구간의 신호를 하나로 묶고, ` +
  '매수 기회(시세 할인 40·인하 폭 30·급매/신규 20·직거래 5)와 시장 중요도(구 확산 25·클러스터 폭 25·기준 표본 15·신선도 15·단지 규모 10·채널 교차 5)를 ' +
  `서로 다른 입력으로 따로 계산해 두 축 기준(${DAILY_GATE_THRESHOLDS.minOpportunity}점·${DAILY_GATE_THRESHOLDS.minImportance}점)을 ` +
  '모두 넘은 것만 카드로 올립니다. 순위는 두 점수의 최솟값 순입니다.';

export const WEEKLY_METHOD =
  `주간 리포트는 최근 ${WEEKLY_WINDOW_HOURS}시간(7일) 창에 같은 규칙을 적용하고, 같은 단지가 신호를 낸 날짜 수를 함께 셉니다. ` +
  '데일리와 같은 함수·같은 기준 시세를 쓰므로 주중 카드와 주간 카드의 숫자가 어긋나지 않습니다.';

export const DAILY_OPPORTUNITY_WEIGHTS = {
  discount: [
    { thresholdPct: -15, points: 40, label: '-15% 이하' },
    { thresholdPct: -12, points: 38, label: '-12% 이하' },
    { thresholdPct: -10, points: 34, label: '-10% 이하' },
    { thresholdPct: -8, points: 30, label: '-8% 이하' },
    { thresholdPct: -7, points: 26, label: '-7% 이하' },
    { thresholdPct: -5, points: 16, label: '-5% 이하' },
    { thresholdPct: -3, points: 8, label: '-3% 이하' },
  ],
  cut: [
    { thresholdPct: -7, points: 30, label: '-7% 이하' },
    { thresholdPct: -5, points: 26, label: '-5% 이하' },
    { thresholdPct: -3, points: 20, label: '-3% 이하' },
    { thresholdPct: -1.5, points: 12, label: '-1.5% 이하' },
  ],
  urgent: { points: 10, label: '급매 키워드' },
  newListing: { points: 10, label: '신규 등록' },
  direct: { points: 5, label: '직거래' },
} as const;

export const DAILY_IMPORTANCE_WEIGHTS = {
  spread: [
    { threshold: 7, points: 25, label: '구 내 7개 단지 이상' },
    { threshold: 5, points: 21, label: '구 내 5개 단지 이상' },
    { threshold: 3, points: 18, label: '구 내 3개 단지 이상' },
    { threshold: 2, points: 10, label: '구 내 2개 단지' },
  ],
  width: [
    { threshold: 5, points: 25, label: '매물 5건 이상' },
    { threshold: 4, points: 21, label: '매물 4건' },
    { threshold: 3, points: 16, label: '매물 3건' },
    { threshold: 2, points: 10, label: '매물 2건' },
  ],
  reference: [
    { threshold: 10, points: 15, label: '표본 10건 이상' },
    { threshold: 5, points: 10, label: '표본 5건 이상' },
    { threshold: 3, points: 5, label: '표본 3건 이상' },
  ],
  freshness: [
    { maxHours: 12, points: 15, label: '12시간 이내' },
    { maxHours: 24, points: 13, label: '24시간 이내' },
    { maxHours: 48, points: 9, label: '48시간 이내' },
    { maxHours: 72, points: 5, label: '72시간 이내' },
  ],
  scale: [
    { threshold: 1_000, points: 10, label: '1,000세대 이상' },
    { threshold: 700, points: 7, label: '700세대 이상' },
    { threshold: 350, points: 4, label: '350세대 이상' },
  ],
  channels: { both: 5, label: '중개·직거래 동시' },
} as const;

/** 점수 구성 요약. API 응답·지표 정의서가 같은 표를 인용한다. */
export const DAILY_SCORE_SUMMARY = {
  opportunity: {
    label: '매수 기회',
    maxPoints: 100,
    description: '시세 할인 40 + 인하 폭 30 + 급매/신규 20 + 직거래 5',
  },
  importance: {
    label: '시장 중요도',
    maxPoints: 100,
    description: '구 확산 25 + 클러스터 폭 25 + 기준 표본 15 + 신선도 15 + 단지 규모 10 + 채널 교차 5',
  },
} as const;

function clamp(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value)));
}

function pct(value: number): number {
  return Number(value.toFixed(1));
}

function toMs(value: string): number {
  const text = value.length === 10 ? `${value}T00:00:00Z` : value;
  const ms = Date.parse(text);
  return Number.isFinite(ms) ? ms : 0;
}

/** KST 표기(YYYY-MM-DD). 서버 시간대와 무관하게 같은 값을 낸다. */
export function formatKstDate(iso: string): string {
  const ms = toMs(iso) + 9 * 3_600_000;
  return new Date(ms).toISOString().slice(0, 10);
}

/** KST 표기(YYYY-MM-DD HH:mm). */
export function formatKstDateTime(iso: string): string {
  const ms = toMs(iso) + 9 * 3_600_000;
  const text = new Date(ms).toISOString();
  return `${text.slice(0, 10)} ${text.slice(11, 16)}`;
}

function hoursSince(iso: string, now: string): number {
  return Math.max(0, (toMs(now) - toMs(iso)) / 3_600_000);
}

function topBand<T extends { points: number }>(bands: readonly T[]): T {
  return bands[0]!;
}

function maxPointsOf(bands: ReadonlyArray<{ points: number }>): number {
  return topBand(bands).points;
}

/** 같은 단지·면적의 대표 인하 폭. 단계 인하는 고점 대비 폭이 더 크므로 둘 중 큰 값을 쓴다. */
function cutDepthOf(cluster: DailyCluster): number | null {
  const values = [cluster.deepestCutPct, cluster.peakCutPct].filter((value): value is number => value !== null);
  if (values.length === 0) return null;
  return Math.min(...values);
}

/**
 * Pass A — 매수 기회 점수.
 * 가격·급매·직거래만 본다. 구 확산·클러스터 폭은 보지 않는다(그건 Pass B의 입력).
 */
export function scoreDailyOpportunity(cluster: DailyCluster): DailyScoreBreakdown {
  const items: DailyScoreItem[] = [];
  let total = 0;

  const discount = cluster.deepestDiscountPct;
  if (discount !== null) {
    const band = DAILY_OPPORTUNITY_WEIGHTS.discount.find((row) => discount <= row.thresholdPct);
    const points = band?.points ?? 0;
    total += points;
    items.push({
      key: 'discount',
      label: '시세 대비 할인',
      points,
      maxPoints: maxPointsOf(DAILY_OPPORTUNITY_WEIGHTS.discount),
      detail: band
        ? `기준 시세(같은 단지·면적 최근 6개월 중위가) 대비 ${formatPct(discount)} — ${band.label}`
        : `기준 시세 대비 ${formatPct(discount)}로 할인 구간에 들지 않습니다.`,
    });
  } else {
    items.push({
      key: 'discount',
      label: '시세 대비 할인',
      points: 0,
      maxPoints: maxPointsOf(DAILY_OPPORTUNITY_WEIGHTS.discount),
      detail: '같은 단지·면적 실거래가 3건 미만이라 기준 시세를 만들지 못했습니다.',
    });
  }

  const cut = cutDepthOf(cluster);
  if (cut !== null) {
    const band = DAILY_OPPORTUNITY_WEIGHTS.cut.find((row) => cut <= row.thresholdPct);
    const points = band?.points ?? 0;
    total += points;
    items.push({
      key: 'cut',
      label: '호가 인하 폭',
      points,
      maxPoints: maxPointsOf(DAILY_OPPORTUNITY_WEIGHTS.cut),
      detail: `직전 관측·관측 최고가 대비 최대 ${formatPct(cut)} — ${band?.label ?? '기준 미만'}`,
    });
  } else {
    items.push({
      key: 'cut',
      label: '호가 인하 폭',
      points: 0,
      maxPoints: maxPointsOf(DAILY_OPPORTUNITY_WEIGHTS.cut),
      detail: '이번 창의 호가 인하가 없습니다(신규 매물 신호).',
    });
  }

  const urgentPoints = cluster.urgentCount > 0 ? DAILY_OPPORTUNITY_WEIGHTS.urgent.points : 0;
  total += urgentPoints;
  items.push({
    key: 'urgent',
    label: '급매 키워드',
    points: urgentPoints,
    maxPoints: DAILY_OPPORTUNITY_WEIGHTS.urgent.points,
    detail:
      cluster.urgentCount > 0
        ? `매물 설명에 급매·급처 키워드 ${cluster.urgentCount}건`
        : '급매·급처 키워드가 없습니다.',
  });

  const newPoints = cluster.newCount > 0 ? DAILY_OPPORTUNITY_WEIGHTS.newListing.points : 0;
  total += newPoints;
  items.push({
    key: 'new_listing',
    label: '신규 등록',
    points: newPoints,
    maxPoints: DAILY_OPPORTUNITY_WEIGHTS.newListing.points,
    detail:
      cluster.newCount > 0
        ? `이번 창에 처음 관측된 매물 ${cluster.newCount}건 (등록 ${DAILY_NEW_LISTING_DAYS}일 이내)`
        : '이번 창 신규 매물이 없습니다.',
  });

  const directPoints = cluster.ownerCount > 0 ? DAILY_OPPORTUNITY_WEIGHTS.direct.points : 0;
  total += directPoints;
  items.push({
    key: 'direct',
    label: '직거래',
    points: directPoints,
    maxPoints: DAILY_OPPORTUNITY_WEIGHTS.direct.points,
    detail:
      cluster.ownerCount > 0
        ? `소유주 직접 등록 ${cluster.ownerCount}건 — 중개 수수료가 없고 조건 협상 여지가 있습니다.`
        : '소유주 직접 등록 매물이 없습니다.',
  });

  return { total: clamp(total), items };
}

/**
 * Pass B — 시장 중요도 점수.
 * 가격 깊이(할인·인하 폭)를 입력에서 뺀다. 대신 넓이·금액·신선도·채널을 본다.
 * 그래야 "한 건의 큰 인하"와 "여러 단지가 함께 움직인 변화"를 다른 축에서 비교할 수 있다.
 */
export function scoreDailyImportance(cluster: DailyCluster, now: string): DailyScoreBreakdown {
  const items: DailyScoreItem[] = [];
  let total = 0;

  const spreadBand = DAILY_IMPORTANCE_WEIGHTS.spread.find((row) => cluster.districtComplexCount >= row.threshold);
  const spreadPoints = spreadBand?.points ?? 0;
  total += spreadPoints;
  items.push({
    key: 'spread',
    label: '구 단위 확산',
    points: spreadPoints,
    maxPoints: maxPointsOf(DAILY_IMPORTANCE_WEIGHTS.spread),
    detail:
      cluster.districtComplexCount > 0
        ? `같은 ${cluster.sigungu}에서 이번 창에 호가가 움직인 다른 단지 ${cluster.districtComplexCount}곳`
        : `같은 ${cluster.sigungu}에서 함께 움직인 다른 단지가 없습니다.`,
  });

  const widthBand = DAILY_IMPORTANCE_WEIGHTS.width.find((row) => cluster.listingCount >= row.threshold);
  const widthPoints = widthBand?.points ?? 0;
  total += widthPoints;
  items.push({
    key: 'width',
    label: '클러스터 폭',
    points: widthPoints,
    maxPoints: maxPointsOf(DAILY_IMPORTANCE_WEIGHTS.width),
    detail: `같은 단지·면적 구간에서 함께 움직인 매물 ${cluster.listingCount}건 — ${widthBand?.label ?? '1건'}`,
  });

  const maxSamples = Math.max(0, ...cluster.signals.map((signal) => signal.referenceSamples));
  const sampleBand = DAILY_IMPORTANCE_WEIGHTS.reference.find((row) => maxSamples >= row.threshold);
  const samplePoints = sampleBand?.points ?? 0;
  total += samplePoints;
  items.push({
    key: 'reference',
    label: '기준 표본',
    points: samplePoints,
    maxPoints: maxPointsOf(DAILY_IMPORTANCE_WEIGHTS.reference),
    detail:
      maxSamples > 0
        ? ` 기준 시세를 만든 같은 단지·면적 최근 6개월 실거래 ${maxSamples}건 — ${sampleBand?.label ?? '3건 미만'}`.trim()
        : '기준 시세를 만들 실거래 표본이 없습니다(3건 미만).',
  });

  const hours = hoursSince(cluster.lastDetectedAt, now);
  const freshBand = DAILY_IMPORTANCE_WEIGHTS.freshness.find((row) => hours <= row.maxHours);
  const freshPoints = freshBand?.points ?? 0;
  total += freshPoints;
  items.push({
    key: 'freshness',
    label: '신선도',
    points: freshPoints,
    maxPoints: maxPointsOf(DAILY_IMPORTANCE_WEIGHTS.freshness),
    detail: `마지막 신호 ${formatKstDateTime(cluster.lastDetectedAt)} (${Math.round(hours)}시간 전) — ${freshBand?.label ?? '3일 초과'}`,
  });

  const channelPoints = cluster.channels.length > 1 ? DAILY_IMPORTANCE_WEIGHTS.channels.both : 0;
  total += channelPoints;
  items.push({
    key: 'channels',
    label: '채널 교차',
    points: channelPoints,
    maxPoints: DAILY_IMPORTANCE_WEIGHTS.channels.both,
    detail:
      cluster.channels.length > 1
        ? '중개 매물과 동네 직거래가 같은 방향으로 움직였습니다.'
        : `${dailyChannelLabel(cluster.channels)}만 움직였습니다.`,
  });

  const scaleBand = DAILY_IMPORTANCE_WEIGHTS.scale.find((row) => (cluster.households ?? 0) >= row.threshold);
  const scalePoints = scaleBand?.points ?? 0;
  total += scalePoints;
  items.push({
    key: 'scale',
    label: '단지 규모',
    points: scalePoints,
    maxPoints: maxPointsOf(DAILY_IMPORTANCE_WEIGHTS.scale),
    detail:
      cluster.households !== null
        ? `${cluster.complexName} ${cluster.households.toLocaleString('ko-KR')}세대 — ${scaleBand?.label ?? '350세대 미만'}`
        : '직거래 매물이거나 단지 기준정보가 없어 세대수를 확인하지 못했습니다.',
  });

  return { total: clamp(total), items };
}

export interface SelectDailyStoriesParams {
  now: string;
  top?: number;
  minOpportunity?: number;
  minImportance?: number;
}

export interface ScoredCluster {
  cluster: DailyCluster;
  opportunity: DailyScoreBreakdown;
  importance: DailyScoreBreakdown;
  /** 두 점수의 최솟값. 순위 기준(약한 고리). */
  bottleneck: number;
}

export interface DailySelection {
  passed: ScoredCluster[];
  rejected: DailyRejectedCandidate[];
  gate: DailyGateStats;
}

/**
 * 두 축 게이트를 적용해 카드 후보를 고른다.
 * 통과한 것을 '최솟값 → 중요도 → 기회' 순으로 정렬하고, 상위 N 밖은 overflow로 남긴다.
 */
export function selectDailyStories(clusters: DailyCluster[], params: SelectDailyStoriesParams): DailySelection {
  const top = params.top ?? DAILY_TOP_CARDS;
  const minOpportunity = params.minOpportunity ?? DAILY_GATE_THRESHOLDS.minOpportunity;
  const minImportance = params.minImportance ?? DAILY_GATE_THRESHOLDS.minImportance;

  const scored: ScoredCluster[] = clusters.map((cluster) => {
    const opportunity = scoreDailyOpportunity(cluster);
    const importance = scoreDailyImportance(cluster, params.now);
    return { cluster, opportunity, importance, bottleneck: Math.min(opportunity.total, importance.total) };
  });

  const passedScored = scored
    .filter((row) => row.opportunity.total >= minOpportunity && row.importance.total >= minImportance)
    .sort(
      (a, b) =>
        b.bottleneck - a.bottleneck ||
        b.importance.total - a.importance.total ||
        b.opportunity.total - a.opportunity.total ||
        a.cluster.clusterId.localeCompare(b.cluster.clusterId),
    );

  const passed = passedScored.slice(0, top);
  const rejected: DailyRejectedCandidate[] = [];

  for (const row of scored) {
    const { cluster, opportunity, importance } = row;
    let reason: DailyRejectedCandidate['reason'] | null = null;
    let detail = '';
    if (opportunity.total < minOpportunity) {
      reason = 'opportunity';
      detail = `매수 기회 ${opportunity.total}점 < 기준 ${minOpportunity}점 — ${opportunity.items
        .filter((item) => item.points === 0)
        .map((item) => item.label)
        .slice(0, 2)
        .join(', ')}에서 점수를 얻지 못했습니다.`;
    } else if (importance.total < minImportance) {
      reason = 'importance';
      detail = `시장 중요도 ${importance.total}점 < 기준 ${minImportance}점 — ${importance.items
        .filter((item) => item.points === 0)
        .map((item) => item.label)
        .slice(0, 2)
        .join(', ')}에서 점수를 얻지 못했습니다.`;
    } else if (!passed.includes(row)) {
      reason = 'overflow';
      detail = `두 축을 통과했지만 오늘 카드 상위 ${top}장에 들지 못했습니다(약한 고리 ${row.bottleneck}점).`;
    }
    if (!reason) continue;
    rejected.push({
      clusterId: cluster.clusterId,
      complexName: cluster.complexName,
      sigungu: cluster.sigungu,
      areaLabel: cluster.areaLabel,
      listingCount: cluster.listingCount,
      opportunity: opportunity.total,
      importance: importance.total,
      reason,
      detail,
    });
  }

  rejected.sort((a, b) => Math.min(b.opportunity, b.importance) - Math.min(a.opportunity, a.importance));

  const gate: DailyGateStats = {
    clusters: clusters.length,
    passed: passed.length,
    failedOpportunity: scored.filter((row) => row.opportunity.total < minOpportunity).length,
    failedImportance: scored.filter(
      (row) => row.opportunity.total >= minOpportunity && row.importance.total < minImportance,
    ).length,
    overflow: scored.filter(
      (row) =>
        row.opportunity.total >= minOpportunity &&
        row.importance.total >= minImportance &&
        !passed.includes(row),
    ).length,
    minOpportunity,
    minImportance,
  };

  return { passed, rejected, gate };
}

function appListingUrl(appBase: string, listingId: string): string {
  const hash = `#radar?listing=${encodeURIComponent(listingId)}`;
  const base = appBase.replace(/\/+$/, '');
  // appBase가 없으면 지금 보고 있는 페이지의 해시 라우트로 연다. `/#radar...`처럼 슬래시로 시작하면
  // GitHub Pages 하위 경로(/prop-data-hub/)에서 사이트 루트로 나가 404가 된다.
  return base ? `${base}/${hash}` : hash;
}

function evidenceFor(cluster: DailyCluster, appBase: string): DailyEvidence[] {
  const evidence: DailyEvidence[] = cluster.signals.slice(0, 5).map((signal) => ({
    kind: 'listing',
    label:
      `${cluster.complexName} ${formatAreaM2AndPyeong(signal.areaM2)} · ${formatKstDateTime(signal.detectedAt)} 관측 · ` +
      (signal.changePct !== null ? formatPct(signal.changePct) : '신규 관측') +
      (signal.discountPct !== null ? ` · 시세 대비 ${formatPct(signal.discountPct)}` : ''),
    url: appListingUrl(appBase, signal.listingId),
    listingId: signal.listingId,
    sourceId: signal.sourceId,
    observedAt: signal.detectedAt,
  }));

  const sources = [...new Set(cluster.signals.map((signal) => signal.sourceId))];
  for (const sourceId of sources) {
    const descriptor = getSourceDescriptor(sourceId);
    if (!descriptor) continue;
    evidence.push({
      kind: 'source',
      label: `원천: ${descriptor.name} · ${descriptor.provider}`,
      url: DAILY_SOURCE_PUBLIC_URL[sourceId],
      listingId: null,
      sourceId,
      observedAt: null,
    });
  }
  return evidence;
}

function caveatsFor(cluster: DailyCluster): string[] {
  const caveats: string[] = ['호가는 희망 가격이며 실거래가가 아닙니다.'];
  if (cluster.signals.every((signal) => signal.discountPct === null)) {
    caveats.push('같은 단지·면적 실거래가 3건 미만이라 시세 대비 할인율을 계산하지 못했습니다.');
  }
  if (cluster.listingCount === 1) {
    caveats.push('이 단지·면적에서 함께 움직인 매물이 1건뿐이라 확산으로 보지 않았습니다.');
  }
  if (cluster.channels.length === 1 && cluster.channels[0] === 'daangn_realestate') {
    caveats.push('동네 직거래 매물은 중개사 확인을 거치지 않았습니다.');
  }
  if (cluster.signals.some((signal) => signal.daysListed > 30)) {
    caveats.push('등록 30일이 지난 매물이 포함되어 있어 이번 창의 변화와 누적 상태가 섞여 있습니다.');
  }
  return caveats;
}

function headlineFor(cluster: DailyCluster): string {
  const area = cluster.areaLabel;
  const signal = representativeSignal(cluster);
  if (cluster.primaryCode === 'price_cut') {
    if (cluster.listingCount > 1) {
      return `${cluster.complexName} ${area} — 매물 ${cluster.listingCount}건 호가 인하 (최대 ${formatPct(cluster.deepestCutPct ?? 0)})`;
    }
    const amount = signal.changeKrw !== null ? formatKrwKorean(Math.abs(signal.changeKrw)) : '호가';
    return `${cluster.complexName} ${area} — ${amount} 인하 (${formatPct(signal.changePct ?? 0)})`;
  }
  if (cluster.primaryCode === 'step_cut') {
    return `${cluster.complexName} ${area} — 관측 최고가 대비 ${formatPct(cluster.peakCutPct ?? 0)} 단계 인하`;
  }
  const kind = cluster.primaryCode === 'new_urgent' ? '신규 급매' : '신규 저가 매물';
  const discount = cluster.deepestDiscountPct;
  return `${cluster.complexName} ${area} — ${kind}${discount !== null ? ` (시세 대비 ${formatPct(discount)})` : ''}`;
}

function summaryFor(cluster: DailyCluster): string {
  const signal = representativeSignal(cluster);
  const parts: string[] = [];
  const priceSignals = cluster.signals.filter((row) => row.changeKrw !== null && row.changeKrw < 0);
  if (cluster.listingCount > 1) {
    const biggest = priceSignals.reduce<number | null>(
      (best, row) => (best === null || Math.abs(row.changeKrw!) > best ? Math.abs(row.changeKrw!) : best),
      null,
    );
    parts.push(
      `같은 단지·면적 구간에서 매물 ${cluster.listingCount}건이 이번 창에 신호를 냈습니다` +
        (cluster.deepestCutPct !== null
          ? `(가장 큰 인하 ${formatPct(cluster.deepestCutPct)}${biggest !== null ? `, ${formatKrwKorean(biggest)}` : ''}).`
          : '.'),
    );
  } else if (cluster.primaryCode === 'new_urgent' || cluster.primaryCode === 'deep_discount') {
    parts.push('이번 창에 처음 관측된 신규 매물입니다.');
  } else {
    parts.push('매물 1건이 최근 관측에서 움직였습니다.');
  }
  if (cluster.listingCount === 1 && signal.changePct !== null && signal.changeKrw !== null) {
    const previous = signal.previousPriceKrw ?? (signal.currentPriceKrw !== null ? signal.currentPriceKrw - signal.changeKrw : null);
    parts.push(
      `직전 호가 ${previous !== null ? formatKrwKorean(previous) : '-'}에서 ` +
        `${formatKrwKorean(signal.currentPriceKrw ?? 0)}으로 ${formatKrwKorean(Math.abs(signal.changeKrw))} 내렸습니다(${formatPct(signal.changePct)}).`,
    );
  } else if (cluster.listingCount === 1 && signal.currentPriceKrw !== null) {
    parts.push(`현재 호가 ${formatKrwKorean(signal.currentPriceKrw)}입니다.`);
  }
  if (cluster.deepestDiscountPct !== null) {
    const samples = Math.max(...cluster.signals.map((row) => row.referenceSamples));
    parts.push(`기준 시세(같은 단지·면적 최근 6개월 중위가, 표본 ${samples}건) 대비 ${formatPct(cluster.deepestDiscountPct)}입니다.`);
  }
  if (cluster.districtComplexCount > 0) {
    parts.push(`같은 ${cluster.sigungu}에서 함께 움직인 단지가 ${cluster.districtComplexCount}곳 더 있습니다.`);
  }
  return parts.join(' ');
}

/** 선별 결과를 카드로 바꾼다. 카드 문장도 여기 한 곳에서 만든다. */
export function buildDailyCards(selection: DailySelection, appBase: string = DAILY_APP_BASE): DailyCard[] {
  return selection.passed.map((row, index) => {
    const { cluster, opportunity, importance } = row;
    const signal = representativeSignal(cluster);
    return {
      rank: index + 1,
      clusterId: cluster.clusterId,
      headline: headlineFor(cluster),
      summary: summaryFor(cluster),
      sigungu: cluster.sigungu,
      dong: cluster.dong,
      complexName: cluster.complexName,
      areaLabel: cluster.areaLabel,
      listingCount: cluster.listingCount,
      channelLabel: dailyChannelLabel(cluster.channels),
      direction: cluster.primaryCode === 'price_cut' || cluster.primaryCode === 'step_cut' ? 'down' : 'new',
      deepestCutPct: cluster.deepestCutPct ?? cluster.peakCutPct,
      deepestDiscountPct: cluster.deepestDiscountPct,
      totalCutKrw: cluster.totalCutKrw,
      priceKrw: signal.currentPriceKrw,
      previousPriceKrw: signal.previousPriceKrw,
      opportunity,
      importance,
      evidence: evidenceFor(cluster, appBase),
      caveats: caveatsFor(cluster),
    };
  });
}

export interface BuildDailyBriefParams {
  rows: LiveListingRow[];
  now: string;
  windowHours?: number;
  top?: number;
  minOpportunity?: number;
  minImportance?: number;
  lawdCds?: string[];
  /** 단지 세대수. 없으면 단지 규모 항목이 0점이 된다. */
  complexHouseholds?: Record<string, number>;
  scopeLabel?: string;
  appBase?: string;
}

function emptyBySignal(): Record<DailySignalCode, number> {
  return { price_cut: 0, step_cut: 0, new_urgent: 0, deep_discount: 0 };
}

function overviewOf(params: {
  rows: LiveListingRow[];
  clusters: DailyCluster[];
  signals: ReturnType<typeof extractDailySignals>;
  passed: number;
}) {
  const { rows, clusters, signals, passed } = params;
  const cuts = signals
    .filter((signal) => signal.changePct !== null && signal.changePct < 0)
    .map((signal) => signal.changePct!);
  const bySignal = emptyBySignal();
  for (const signal of signals) bySignal[signal.code] += 1;
  const totalCutKrw = clusters.reduce((sum, cluster) => sum + cluster.totalCutKrw, 0);
  return {
    listingsObserved: rows.filter((row) => row.status === 'active' && row.tradeType === 'sale').length,
    listingsMoved: new Set(signals.map((signal) => signal.listingId)).size,
    complexesMoved: new Set(clusters.map((cluster) => cluster.complexKey)).size,
    districtsMoved: new Set(signals.map((signal) => signal.lawdCd)).size,
    newListings: signals.filter((signal) => signal.code === 'new_urgent' || signal.code === 'deep_discount').length,
    urgentListings: signals.filter((signal) => signal.urgent).length,
    thinReferenceListings: signals.filter((signal) => signal.discountPct === null).length,
    clusters: clusters.length,
    passed,
    medianCutPct: cuts.length > 0 ? pct(median(cuts)) : 0,
    largestCutPct: cuts.length > 0 ? Math.min(...cuts) : 0,
    totalCutKrw,
    bySignal,
  };
}

/**
 * 데일리 브리핑을 만든다. 순수 함수라 같은 입력이면 같은 리포트가 나온다
 * (라우트·스크립트·데모가 같은 함수를 쓴다).
 */
export function buildDailyBrief(params: BuildDailyBriefParams): DailyBrief {
  const windowHours = params.windowHours ?? DAILY_WINDOW_HOURS;
  const activeRows = params.lawdCds && params.lawdCds.length > 0
    ? params.rows.filter((row) => params.lawdCds!.includes(row.lawdCd))
    : params.rows;
  const signals = extractDailySignals(activeRows, { now: params.now, windowHours });
  const clusters = clusterDailySignals(signals, { householdsByComplexId: params.complexHouseholds });
  const selection = selectDailyStories(clusters, {
    now: params.now,
    top: params.top,
    minOpportunity: params.minOpportunity,
    minImportance: params.minImportance,
  });
  const cards = buildDailyCards(selection, params.appBase ?? DAILY_APP_BASE);

  return {
    schemaVersion: DAILY_REPORT_SCHEMA_VERSION,
    date: formatKstDate(params.now),
    generatedAt: params.now,
    windowHours,
    scopeLabel: params.scopeLabel ?? (params.lawdCds && params.lawdCds.length > 0 ? `${params.lawdCds.length}개 구·군` : '부산 16개 구·군'),
    lawdCds: params.lawdCds ?? [],
    overview: overviewOf({ rows: activeRows, clusters, signals, passed: cards.length }),
    cards,
    rejected: selection.rejected,
    gate: selection.gate,
    method: DAILY_METHOD,
    disclaimer: DAILY_DISCLAIMER,
  };
}

export interface BuildWeeklyReportParams extends Omit<BuildDailyBriefParams, 'windowHours'> {}

/** 주간 리포트. 데일리와 같은 추출·점수를 7일 창으로 다시 돌린다. */
export function buildWeeklyReport(params: BuildWeeklyReportParams): WeeklyReport {
  const windowHours = WEEKLY_WINDOW_HOURS;
  const activeRows = params.lawdCds && params.lawdCds.length > 0
    ? params.rows.filter((row) => params.lawdCds!.includes(row.lawdCd))
    : params.rows;
  const signals = extractDailySignals(activeRows, { now: params.now, windowHours });
  const clusters = clusterDailySignals(signals, { householdsByComplexId: params.complexHouseholds });
  const selection = selectDailyStories(clusters, {
    now: params.now,
    top: params.top,
    minOpportunity: params.minOpportunity,
    minImportance: params.minImportance,
  });
  const cards = buildDailyCards(selection, params.appBase ?? DAILY_APP_BASE);

  const byDistrictMap = new Map<string, WeeklyDistrictRow>();
  for (const cluster of clusters) {
    const row = byDistrictMap.get(cluster.lawdCd) ?? {
      lawdCd: cluster.lawdCd,
      sigungu: cluster.sigungu,
      listingsMoved: 0,
      complexesMoved: 0,
      passed: 0,
      medianCutPct: 0,
      deepestCutPct: 0,
      totalCutKrw: 0,
    };
    row.listingsMoved += cluster.listingCount;
    row.complexesMoved += 1;
    row.totalCutKrw += cluster.totalCutKrw;
    if (cluster.deepestCutPct !== null) row.deepestCutPct = Math.min(row.deepestCutPct, cluster.deepestCutPct);
    byDistrictMap.set(cluster.lawdCd, row);
  }
  for (const row of byDistrictMap.values()) {
    const districtClusters = clusters.filter((cluster) => cluster.lawdCd === row.lawdCd);
    const cuts = districtClusters.map((cluster) => cluster.deepestCutPct).filter((value): value is number => value !== null);
    row.medianCutPct = cuts.length > 0 ? pct(median(cuts)) : 0;
    row.passed = selection.passed.filter((entry) => entry.cluster.lawdCd === row.lawdCd).length;
  }
  const byDistrict = [...byDistrictMap.values()].sort(
    (a, b) => b.listingsMoved - a.listingsMoved || a.lawdCd.localeCompare(b.lawdCd),
  );

  const complexMap = new Map<string, WeeklyComplexRow & { days: Set<string> }>();
  for (const cluster of clusters) {
    const key = `${cluster.complexKey}|${cluster.areaBand}`;
    const row = complexMap.get(key) ?? {
      complexName: cluster.complexName,
      sigungu: cluster.sigungu,
      areaLabel: cluster.areaLabel,
      appearanceDays: 0,
      listingsMoved: 0,
      deepestCutPct: null,
      totalCutKrw: 0,
      days: new Set<string>(),
    };
    cluster.appearanceDays.forEach((day) => row.days.add(day));
    row.listingsMoved += cluster.listingCount;
    row.totalCutKrw += cluster.totalCutKrw;
    if (cluster.deepestCutPct !== null) {
      row.deepestCutPct = row.deepestCutPct === null ? cluster.deepestCutPct : Math.min(row.deepestCutPct, cluster.deepestCutPct);
    }
    complexMap.set(key, row);
  }
  const topComplexes: WeeklyComplexRow[] = [...complexMap.values()]
    .map((row) => ({
      complexName: row.complexName,
      sigungu: row.sigungu,
      areaLabel: row.areaLabel,
      appearanceDays: row.days.size,
      listingsMoved: row.listingsMoved,
      deepestCutPct: row.deepestCutPct,
      totalCutKrw: row.totalCutKrw,
    }))
    .sort(
      (a, b) =>
        b.appearanceDays - a.appearanceDays ||
        b.listingsMoved - a.listingsMoved ||
        a.complexName.localeCompare(b.complexName),
    )
    .slice(0, 8);

  const end = toMs(params.now);
  return {
    schemaVersion: DAILY_REPORT_SCHEMA_VERSION,
    weekStart: formatKstDate(new Date(end - windowHours * 3_600_000).toISOString()),
    weekEnd: formatKstDate(params.now),
    generatedAt: params.now,
    windowHours,
    scopeLabel: params.scopeLabel ?? (params.lawdCds && params.lawdCds.length > 0 ? `${params.lawdCds.length}개 구·군` : '부산 16개 구·군'),
    lawdCds: params.lawdCds ?? [],
    overview: overviewOf({ rows: activeRows, clusters, signals, passed: cards.length }),
    cards,
    rejected: selection.rejected,
    gate: selection.gate,
    byDistrict,
    topComplexes,
    method: WEEKLY_METHOD,
    disclaimer: DAILY_DISCLAIMER,
  };
}

function markdownLink(label: string, url: string): string {
  return `[${label.replace(/[[\]]/g, '')}](${url})`;
}

function scoreTable(title: string, breakdown: DailyScoreBreakdown): string[] {
  const lines = [`**${title} ${breakdown.total}/100**`, '', '| 항목 | 점수 | 근거 |', '| --- | ---: | --- |'];
  for (const item of breakdown.items) {
    lines.push(`| ${item.label} | ${item.points}/${item.maxPoints} | ${item.detail.replaceAll('|', '/')} |`);
  }
  lines.push('');
  return lines;
}

function overviewTable(overview: DailyBrief['overview']): string[] {
  const signalText = DAILY_SIGNAL_CODES.map((code) => `${DAILY_SIGNAL_LABEL[code]} ${overview.bySignal[code]}건`).join(' · ');
  return [
    '| 항목 | 값 |',
    '| --- | --- |',
    `| 관측 매물 | ${overview.listingsObserved}건 |`,
    `| 움직인 매물 | ${overview.listingsMoved}건 (신규 ${overview.newListings}건 · 급매 키워드 ${overview.urgentListings}건) |`,
    `| 움직인 단지 | ${overview.complexesMoved}곳 · ${overview.districtsMoved}개 구·군 |`,
    `| 신호 | ${signalText} |`,
    `| 클러스터 | ${overview.clusters}개 · 카드 통과 ${overview.passed}장 |`,
    `| 인하 폭 | 중위 ${formatPct(overview.medianCutPct)} · 최대 ${formatPct(overview.largestCutPct)} |`,
    `| 인하 금액 합계 | ${formatKrwKorean(overview.totalCutKrw)} |`,
    `| 시세 기준 없음 | ${overview.thinReferenceListings}건(실거래 3건 미만) |`,
    '',
  ];
}

/** 카드 한 장을 마크다운으로. 화면·리포트가 같은 순서(제목 → 숫자 → 점수 → 근거 → 유의)를 쓴다. */
export function renderDailyCardMarkdown(card: DailyCard): string {
  const lines: string[] = [];
  lines.push(`### ${card.rank}. ${card.headline}`);
  lines.push('');
  lines.push(card.summary);
  lines.push('');
  lines.push(
    `- 지역: ${card.sigungu} ${card.dong} · 매물 ${card.listingCount}건 · ${card.channelLabel}` +
      (card.priceKrw !== null ? ` · 현재 호가 ${formatKrwKorean(card.priceKrw)}` : ''),
  );
  if (card.deepestCutPct !== null) lines.push(`- 호가 변동: ${formatPct(card.deepestCutPct)}`);
  if (card.deepestDiscountPct !== null) lines.push(`- 시세 대비: ${formatPct(card.deepestDiscountPct)}`);
  if (card.totalCutKrw > 0) lines.push(`- 인하 금액 합계: ${formatKrwKorean(card.totalCutKrw)}`);
  lines.push(`- 점수: 매수 기회 ${card.opportunity.total}점 · 시장 중요도 ${card.importance.total}점`);
  lines.push('');
  lines.push(...scoreTable('매수 기회 점수', card.opportunity));
  lines.push(...scoreTable('시장 중요도 점수', card.importance));
  lines.push('근거 링크');
  lines.push('');
  for (const evidence of card.evidence) {
    lines.push(`- ${markdownLink(evidence.label, evidence.url)}`);
  }
  lines.push('');
  lines.push('유의');
  lines.push('');
  for (const caveat of card.caveats) lines.push(`- ${caveat}`);
  lines.push('');
  return lines.join('\n');
}

/** 데일리 리포트 마크다운. 발행물 형식(머리 → 요약 → 카드 → 빠진 후보 → 방법 → 고지). */
export function renderDailyBriefMarkdown(brief: DailyBrief): string {
  const lines: string[] = [];
  lines.push(`# 부산 부동산 데일리 — ${brief.date}`);
  lines.push('');
  lines.push(
    `> ${brief.date} 기준 최근 ${brief.windowHours}시간 · ${brief.scopeLabel} · 관측 매물 ${brief.overview.listingsObserved}건 중 ` +
      `${brief.overview.listingsMoved}건이 움직였고, 두 축 기준을 모두 넘은 ${brief.cards.length}장을 골랐습니다.`,
  );
  lines.push('>');
  lines.push(`> **투자 권유가 아닙니다.** ${brief.disclaimer}`);
  lines.push('');
  lines.push('## 한눈에');
  lines.push('');
  lines.push(...overviewTable(brief.overview));
  lines.push('## 오늘의 카드');
  lines.push('');
  if (brief.cards.length === 0) {
    lines.push('오늘은 매수 기회·시장 중요도 두 축 기준을 모두 넘은 변화가 없습니다. 아래 빠진 후보에서 이유를 확인할 수 있습니다.');
    lines.push('');
  }
  for (const card of brief.cards) {
    lines.push(renderDailyCardMarkdown(card));
  }
  if (brief.rejected.length > 0) {
    lines.push('## 오늘 카드에서 빠진 후보');
    lines.push('');
    lines.push('| 단지 | 지역 | 매물 | 매수 기회 | 시장 중요도 | 빠진 이유 |');
    lines.push('| --- | --- | ---: | ---: | ---: | --- |');
    for (const row of brief.rejected.slice(0, 8)) {
      lines.push(
        `| ${row.complexName} ${row.areaLabel} | ${row.sigungu} | ${row.listingCount} | ${row.opportunity} | ${row.importance} | ${row.detail.replaceAll('|', '/')} |`,
      );
    }
    lines.push('');
  }
  lines.push('## 계산 방법');
  lines.push('');
  lines.push(brief.method);
  lines.push('');
  lines.push(
    `게이트: 매수 기회 ${brief.gate.minOpportunity}점 · 시장 중요도 ${brief.gate.minImportance}점. ` +
      `이번 창 클러스터 ${brief.gate.clusters}개 중 기회 미달 ${brief.gate.failedOpportunity}개, 중요도 미달 ${brief.gate.failedImportance}개, 상위 밖 ${brief.gate.overflow}개.`,
  );
  lines.push('');
  lines.push('## 고지');
  lines.push('');
  lines.push(brief.disclaimer);
  lines.push('');
  return lines.join('\n');
}

/** 주간 리포트 마크다운. */
export function renderWeeklyReportMarkdown(report: WeeklyReport): string {
  const lines: string[] = [];
  lines.push(`# 부산 부동산 주간 — ${report.weekStart} ~ ${report.weekEnd}`);
  lines.push('');
  lines.push(
    `> 최근 ${report.windowHours}시간(7일) · ${report.scopeLabel} · 움직인 단지 ${report.overview.complexesMoved}곳 · 카드 ${report.cards.length}장`,
  );
  lines.push('>');
  lines.push(`> **투자 권유가 아닙니다.** ${report.disclaimer}`);
  lines.push('');
  lines.push('## 한눈에');
  lines.push('');
  lines.push(...overviewTable(report.overview));
  if (report.byDistrict.length > 0) {
    lines.push('## 구별 요약');
    lines.push('');
    lines.push('| 구·군 | 움직인 매물 | 단지 | 카드 | 인하 중위 | 최대 인하 | 인하 금액 |');
    lines.push('| --- | ---: | ---: | ---: | ---: | ---: | ---: |');
    for (const row of report.byDistrict) {
      lines.push(
        `| ${row.sigungu} | ${row.listingsMoved} | ${row.complexesMoved} | ${row.passed} | ${formatPct(row.medianCutPct)} | ${formatPct(row.deepestCutPct)} | ${formatKrwKorean(row.totalCutKrw)} |`,
      );
    }
    lines.push('');
  }
  lines.push('## 이번 주 카드');
  lines.push('');
  if (report.cards.length === 0) {
    lines.push('이번 주에는 두 축 기준을 모두 넘은 변화가 없었습니다.');
    lines.push('');
  }
  for (const card of report.cards) {
    lines.push(renderDailyCardMarkdown(card));
  }
  if (report.topComplexes.length > 0) {
    lines.push('## 자주 등장한 단지');
    lines.push('');
    lines.push('| 단지 | 지역 | 신호 일수 | 움직인 매물 | 최대 인하 | 인하 금액 |');
    lines.push('| --- | --- | ---: | ---: | ---: | ---: |');
    for (const row of report.topComplexes) {
      lines.push(
        `| ${row.complexName} ${row.areaLabel} | ${row.sigungu} | ${row.appearanceDays}일 | ${row.listingsMoved} | ${row.deepestCutPct === null ? '-' : formatPct(row.deepestCutPct)} | ${formatKrwKorean(row.totalCutKrw)} |`,
      );
    }
    lines.push('');
  }
  lines.push('## 계산 방법');
  lines.push('');
  lines.push(report.method);
  lines.push('');
  lines.push('## 고지');
  lines.push('');
  lines.push(report.disclaimer);
  lines.push('');
  return lines.join('\n');
}

/** JSON 리포트. 파일로 저장하거나 API가 그대로 내려준다. */
export function renderReportJson(report: DailyBrief | WeeklyReport): string {
  return `${JSON.stringify(report, null, 2)}\n`;
}

