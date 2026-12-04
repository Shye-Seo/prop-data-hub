import type { EventName } from './constants';

export interface Region {
  /** 시군구 5자리 코드(국토교통부 실거래가 API의 LAWD_CD). 예: 부산 남 26290 */
  lawdCd: string;
  /** 법정동 10자리 코드(행정표준코드 법정동 목록). 예: 문현동 2629010900 */
  legalDongCode: string;
  sido: string;
  sigungu: string;
  dong: string;
}

export interface ApartmentComplex {
  /** 국토교통부 단지 식별자(aptSeq). 실거래 응답에는 없어 단지명+법정동으로 매핑한다. */
  complexId: string;
  name: string;
  legalDongCode: string;
  lawdCd: string;
  builtYear: number;
  households: number;
  /** 대표 전용면적(㎡). 비교 화면에서 기준 면적으로 쓴다. */
  representativeAreaM2: number;
  /**
   * 입지 인프라(교통·학군·공원·생활). K-apt 단지 위치와 공개 지도로 정리한 표본이며,
   * 실서비스에서는 입지 POI 데이터가 이 자리를 채운다. 없으면 인기 판정에서 '정보 없음'으로 다룬다.
   */
  infra?: ComplexInfra;
}

/** 입지 인프라 축. 점수는 0~100이고 note는 화면에 그대로 쓰는 한 줄 근거다. */
export type InfraAxisKey = 'transit' | 'school' | 'park' | 'living';

export interface InfraAxis {
  /** 0~100. 같은 축 안에서 상대 비교가 되도록 정리한 표본 점수. */
  score: number;
  /** 축의 대표 지명(역·학교·공원·상권). 없으면 null. */
  anchor: string | null;
  /** 화면에 그대로 보여주는 한 줄 근거. */
  note: string;
}

export interface ComplexInfra {
  transit: InfraAxis;
  school: InfraAxis;
  park: InfraAxis;
  living: InfraAxis;
}

/** 인기 등급. 거래 유동성·입지·가격 흐름을 합쳐 매긴다. */
export type PopularityGrade = 'hot' | 'warm' | 'cool' | 'stale';

/** 단지 단위 인기·유동성 판정 결과. */
export interface ComplexPopularity {
  complexId: string;
  complexName: string;
  lawdCd: string;
  /** 네 축 평균(0~100). */
  infraScore: number;
  /** 최근 12개월 매매 거래 건수(해제 제외). */
  volume12m: number;
  /** 12개월 거래량 ÷ 세대수 × 100. */
  turnoverPct: number;
  /** 최근 12개월 평당가 변동률(%). */
  change12mPct: number;
  /** 0~100. 입지 40 + 거래량 30 + 회전율 15 + 가격 흐름 15. */
  popularityScore: number;
  grade: PopularityGrade;
  /** 최근 12개월 거래 기준을 넘겼는가(시세를 확인할 표본이 있는가). */
  liquid: boolean;
  /** 입지 점수가 기준 이상인가. */
  infraOk: boolean;
  /** 인기 하락으로 제외할 사유. 통과하면 빈 배열. */
  exclusionReasons: string[];
}

export interface AptTransaction {
  /** 거래 단위 멱등 해시. 같은 거래는 재수집해도 이 값이 같다. */
  dealHash: string;
  lawdCd: string;
  legalDongCode: string;
  dong: string;
  aptName: string;
  complexId: string | null;
  jibun: string;
  builtYear: number | null;
  /** 계약 연월(YYYY-MM). 월 단위 집계·파티셔닝 기준. */
  dealMonth: string;
  /** 계약일(YYYY-MM-DD). 계약일이 비어 있으면 월의 1일로 보정하고 source_note에 남긴다. */
  dealDate: string;
  floor: number | null;
  /** 전용면적(㎡) */
  areaM2: number;
  /** 거래금액(원). API는 만원 단위 문자열을 주므로 파서에서 원으로 환산한다. */
  priceKrw: number;
  /** 평당가(원/평). 조회 시 계산하지만 정렬·인덱스를 위해 저장한다. */
  pricePerPyeong: number;
  dealType: string;
  /** 계약 해제 여부. 'O'면 집계에서 제외한다. */
  canceled: boolean;
  sourceId: string;
  /** 원천 데이터의 기준 시점(계약 연월 기준일). */
  asOfDate: string;
  collectedAt: string;
  sourceNote: string | null;
}

export type RentContractType = 'jeonse' | 'monthly';

/**
 * 아파트 전월세 실거래(국토교통부 getRTMSDataSvcAptRent).
 * 전세 계약은 monthly_rent_krw가 0이고, 월세 계약은 보증금과 월세를 함께 저장한다.
 */
export interface AptRentTransaction {
  /** 전월세 거래 단위 멱등 해시. 같은 계약은 재수집해도 값이 같다. */
  rentHash: string;
  lawdCd: string;
  legalDongCode: string;
  dong: string;
  aptName: string;
  complexId: string | null;
  jibun: string;
  builtYear: number | null;
  dealMonth: string;
  dealDate: string;
  floor: number | null;
  /** 전용면적(㎡) */
  areaM2: number;
  /** 보증금(원). API는 만원 단위 문자열을 주므로 파서에서 원으로 환산한다. */
  depositKrw: number;
  /** 월세(원). 전세는 0. */
  monthlyRentKrw: number;
  contractType: RentContractType;
  contractTermMonths: number | null;
  /** 갱신요구권 사용 여부. 계약 갱신 비중을 보는 지표로 쓴다. */
  renewalRequested: boolean;
  sourceId: string;
  asOfDate: string;
  collectedAt: string;
  sourceNote: string | null;
}

export interface MacroIndicator {
  indicatorCode: string;
  /** 예: 한국은행 기준금리 */
  indicatorName: string;
  /** 월 단위 기준일(YYYY-MM-DD). 월간 지표는 말일로 맞춘다. */
  periodDate: string;
  period: string;
  value: number;
  unit: string;
  sourceId: string;
  asOfDate: string;
  collectedAt: string;
}

export type PipelineRunStatus = 'queued' | 'running' | 'succeeded' | 'partial' | 'failed';

export interface PipelineRun {
  runId: string;
  sourceId: string;
  jobType: 'backfill' | 'incremental' | 'manual';
  status: PipelineRunStatus;
  startedAt: string;
  finishedAt: string | null;
  requestedMonths: number;
  taskTotal: number;
  taskSucceeded: number;
  taskFailed: number;
  recordsUpserted: number;
  recordsSkipped: number;
  retryCount: number;
  errorSummary: string | null;
  triggeredBy: string;
}

export interface PipelineRunTask {
  runId: string;
  sourceId: string;
  lawdCd: string | null;
  period: string;
  status: 'pending' | 'running' | 'succeeded' | 'failed';
  attempts: number;
  records: number;
  error: string | null;
  updatedAt: string;
}

export interface DeadLetterEntry {
  id: string;
  runId: string;
  sourceId: string;
  payload: Record<string, unknown>;
  error: string;
  attempts: number;
  nextRetryAt: string;
  resolvedAt: string | null;
}

export interface SourceDescriptor {
  sourceId: string;
  name: string;
  provider: string;
  endpoint: string;
  license: string;
  updateCycle: string;
  /** 데이터가 실제로 반영되는 시점. 수집 시점과 구분해 표시한다. */
  asOfPolicy: string;
  requiresKey: boolean;
}

export interface BehaviorEventInput {
  eventId?: string;
  name: EventName;
  occurredAt: string;
  sessionId: string;
  userPseudoId: string;
  page: string;
  props: Record<string, unknown>;
}

export interface BehaviorEventRecord extends Required<Pick<BehaviorEventInput, 'eventId'>> {
  name: EventName;
  occurredAt: string;
  receivedAt: string;
  sessionId: string;
  userPseudoId: string;
  page: string;
  props: Record<string, unknown>;
  schemaVersion: string;
  appEnv: string;
}

export interface FunnelStepAggregate {
  stepKey: string;
  stepLabel: string;
  stepIndex: number;
  users: number;
  sessions: number;
  events: number;
  conversionFromPrevious: number;
  conversionFromStart: number;
}

export type RiskLevel = 'low' | 'moderate' | 'high' | 'critical';

export type RiskSignalCode =
  | 'jeonse_ratio_high'
  | 'jeonse_ratio_warning'
  | 'recent_price_drop'
  | 'twelve_month_decline'
  | 'price_anomaly'
  | 'thin_liquidity';

export interface RiskSignal {
  code: RiskSignalCode;
  level: RiskLevel;
  label: string;
  /** 화면과 리포트에 그대로 쓰는 근거 문장. */
  detail: string;
}

/** 단지 단위 전세가율·이상치 리스크 평가 결과. */
export interface ComplexRiskAssessment {
  complexId: string;
  complexName: string;
  lawdCd: string;
  sigungu: string;
  dong: string;
  /** 최근월 전세 중위가 ÷ 최근월 매매 중위가 × 100 */
  jeonseRatioPct: number;
  jeonseMedianKrw: number;
  saleMedianKrw: number;
  latestPricePerPyeong: number;
  /** 매매가 − 전세가(원). 전세가율이 높을수록 작다. */
  gapKrw: number;
  change6mPct: number;
  change12mPct: number;
  volume12m: number;
  anomalyCount: number;
  /** 0~100. 높을수록 위험. */
  score: number;
  level: RiskLevel;
  signals: RiskSignal[];
  asOfMonth: string;
}

/** 구(시군구) 단위 비교 뷰의 한 행. */
export interface RegionRiskSummary {
  lawdCd: string;
  sigungu: string;
  complexCount: number;
  medianPricePerPyeong: number;
  medianJeonseRatioPct: number;
  volume12m: number;
  anomalyCount: number;
  highRiskCount: number;
  averageScore: number;
  jeonseRatioTrend: Array<{ month: string; ratioPct: number }>;
}

export interface PriceAnomaly {
  dealHash: string;
  complexId: string | null;
  aptName: string;
  dong: string;
  dealDate: string;
  priceKrw: number;
  pricePerPyeong: number;
  /** 단지·최근 12개월 중위 평당가. */
  referencePpp: number;
  deviationPct: number;
  /** modified z-score(MAD 기준). 표본이 작으면 null. */
  modifiedZ: number | null;
  kind: 'sharp_drop' | 'outlier_high' | 'outlier_low';
}

/** 전용면적 구간 키. 레이더·알림 규칙·이벤트 속성이 같은 이름을 쓴다. */
export type AreaBandKey = 'under60' | '60to85' | '85to115' | 'over115';

export type DealGrade = 'strong' | 'good' | 'watch' | 'marginal';

export type DealSignalCode =
  | 'discount'
  | 'discount_check'
  | 'jeonse_ratio'
  | 'liquidity'
  | 'scale'
  | 'direct_trade';

/** 매물 점수 근거. 화면은 이 문장을 그대로 보여준다. */
export interface DealSignal {
  code: DealSignalCode;
  label: string;
  points: number;
  detail: string;
}

/**
 * 급매 레이더의 매물 단위 결과.
 * 모든 금액은 원, 면적은 ㎡, 할인율은 기준 시세(같은 단지·면적 구간 최근 6개월 중위가) 대비 %다.
 */
export interface RadarDeal {
  dealHash: string;
  complexId: string;
  complexName: string;
  lawdCd: string;
  sigungu: string;
  dong: string;
  households: number;
  builtYear: number;
  areaM2: number;
  areaBand: AreaBandKey;
  floor: number | null;
  dealDate: string;
  dealMonth: string;
  priceKrw: number;
  pricePerPyeong: number;
  /** 같은 단지·면적 구간 최근 6개월 중위 매매가(해당 거래 제외). */
  medianPriceKrw: number;
  medianPricePerPyeong: number;
  /** 기준 시세 표본 수. minReferenceSamples 미만인 거래는 목록에서 빠진다. */
  referenceSamples: number;
  /** (거래가 − 기준 시세) ÷ 기준 시세 × 100. 음수면 저평가. */
  discountPct: number;
  /** 단지·면적 구간 전세가율(%). 전세 표본이 없으면 null. */
  jeonseRatioPct: number | null;
  /** 매매가 − 전세보증금(해당 면적 환산). 계산 불가면 null. */
  gapKrw: number | null;
  /** 같은 단지·면적 구간 최근 3개월 거래 건수. */
  volume3m: number;
  dealScore: number;
  grade: DealGrade;
  signals: DealSignal[];
  dealType: string;
  /** 거래 기준월. */
  asOfMonth: string;
}

export type AlertChannel = 'kakao_alimtalk' | 'webhook';

/** 사용자가 저장하는 맞춤 알림 규칙. */
export interface AlertRule {
  ruleId: string;
  name: string;
  lawdCds: string[];
  minHouseholds: number;
  areaBand: AreaBandKey | 'all';
  maxDiscountPct: number;
  minScore: number;
  channels: AlertChannel[];
  createdAt: string;
  /** 마지막 미리보기에서 규칙에 걸린 매물 수. 서버가 저장 시점 값을 남긴다. */
  lastMatchedCount?: number;
}

/** 알림 규칙 생성 입력(ruleId·createdAt은 서버/화면이 채운다). */
export interface AlertRuleDraft {
  name: string;
  lawdCds: string[];
  minHouseholds?: number;
  areaBand?: AreaBandKey | 'all';
  maxDiscountPct?: number;
  minScore?: number;
  channels?: AlertChannel[];
}

/** 카카오 알림톡(SENS)·웹훅 payload 미리보기. 실제 발송은 하지 않는다. */
export interface AlertPreview {
  rule: AlertRule;
  condition: string;
  matchedCount: number;
  sample: RadarDeal[];
  channels: string[];
  kakao: {
    channel: 'kakao_alimtalk';
    provider: string;
    templateCode: string;
    templateName: string;
    recipientType: string;
    variables: Record<string, string>;
    message: string;
    buttons: Array<{ type: string; name: string; linkMobile: string; linkPc: string }>;
  };
  webhook: {
    channel: 'webhook';
    method: 'POST';
    url: string;
    headers: Record<string, string>;
    body: Record<string, unknown>;
  };
  previewOnly: boolean;
  note: string;
}

export interface MonthlyPricePoint {
  month: string;
  sampleCount: number;
  medianPriceKrw: number;
  medianPricePerPyeong: number;
  medianAreaM2: number;
  totalVolumeKrw: number;
}

/** 실시간 호가 수집 채널. DB의 ingestion_sources.source_id와 같은 값을 쓴다. */
export type ListingSourceId = 'naver_land' | 'daangn_realestate';

export type ListingTradeType = 'sale' | 'jeonse' | 'monthly';

export type ListingPropertyType = 'apartment' | 'officetel' | 'villa' | 'house';

export type ListingStatus = 'active' | 'removed';

/** 매물 호가 관측 한 점. 인하·인상 판정의 원천이다. */
export interface ListingPricePoint {
  observedAt: string;
  /** 매매 호가(원). 전세·월세면 null. */
  priceKrw: number | null;
  depositKrw: number | null;
  monthlyRentKrw: number | null;
  /** 직전 관측 대비 변동액(원). 첫 관측이면 null. */
  changeKrw: number | null;
  /** 직전 관측 대비 변동률(%). 음수가 인하. */
  changePct: number | null;
  note: string | null;
}

/**
 * 실시간 호가 매물(정규화 결과).
 *
 * 실거래가(계약 후 1~2개월 뒤 공개)와 달리 호가는 지금 시장의 의향 가격이라
 * 같은 매물을 반복 관측해 '직전 대비 인하'를 잡는다. 그래서 firstSeenAt/lastSeenAt와
 * priceHistory가 실거래 타입과 달리 매물의 일부다.
 */
export interface LiveListing {
  /** 소스별 매물 식별자를 합친 안정 키(`${sourceId}:${externalId}`). */
  listingId: string;
  sourceId: ListingSourceId;
  externalId: string;
  complexId: string | null;
  complexName: string;
  lawdCd: string;
  legalDongCode: string | null;
  dong: string;
  tradeType: ListingTradeType;
  propertyType: ListingPropertyType;
  areaM2: number;
  floor: number | null;
  totalFloor: number | null;
  priceKrw: number | null;
  depositKrw: number | null;
  monthlyRentKrw: number | null;
  /** 호가 기준 평당가(원/평). 매매 호가가 없으면 보증금 기준으로 계산한다. */
  pricePerPyeong: number;
  /** 매물 등록일(YYYY-MM-DD). 소스가 등록일을 주지 않으면 최초 관측일. */
  listedAt: string;
  /** 중개사 확인매물일(YYYY-MM-DD). 직거래·동네 매물은 null. */
  confirmedAt: string | null;
  agentName: string | null;
  agentType: 'realtor' | 'owner' | 'unknown';
  /** 매물 설명의 급매·급처 키워드 판정 결과. */
  urgent: boolean;
  /** 매물 설명 원문(판정 근거 확인용, 화면에는 요약만 보여준다). */
  description: string | null;
  status: ListingStatus;
  firstSeenAt: string;
  lastSeenAt: string;
  /** 최근 관측 이력(오래된 순). API는 최대 12개만 내려준다. */
  priceHistory: ListingPricePoint[];
}

/** 수집 실행이 남기는 호가 관측 기록. listing_price_history 테이블 한 행에 대응한다. */
export interface ListingPriceObservation {
  listingId: string;
  observedAt: string;
  priceKrw: number | null;
  depositKrw: number | null;
  monthlyRentKrw: number | null;
  previousPriceKrw: number | null;
  changeKrw: number | null;
  changePct: number | null;
  note: string | null;
}

/** 기준 시세(같은 단지·면적 구간 최근 N개월 중위 매매가). */
export interface MarketReferenceEntry {
  complexId: string;
  areaBand: AreaBandKey;
  medianPriceKrw: number;
  medianPricePerPyeong: number;
  samples: number;
  asOfMonth: string;
}

export type LiveListingSignalCode =
  | 'market_discount'
  | 'price_cut'
  | 'freshness'
  | 'step_cut'
  | 'urgent_keyword'
  | 'direct_trade'
  | 'stale'
  | 'thin_reference';

/** 호가 매물 점수 근거. 화면은 이 문장을 그대로 보여준다. */
export interface LiveListingSignal {
  code: LiveListingSignalCode;
  label: string;
  points: number;
  detail: string;
}

/** 실시간 호가 레이더의 매물 단위 결과. */
export interface LiveListingRow extends LiveListing {
  areaBand: AreaBandKey;
  /** 같은 단지·면적 구간 최근 6개월 중위 매매가(원). 표본 부족이면 null. */
  medianPriceKrw: number | null;
  medianPricePerPyeong: number | null;
  referenceSamples: number;
  /** (호가 − 기준 시세) ÷ 기준 시세 × 100. 음수면 시세보다 싸다. */
  discountPct: number | null;
  /** 직전 관측 대비 변동률(%). 음수가 인하. */
  cutPct: number | null;
  cutKrw: number | null;
  /** 관측 이력상 최고 호가 대비 변동률(%). 음수가 인하. */
  peakCutPct: number | null;
  daysListed: number;
  /** 마지막 인하가 관측된 뒤 지난 일수. 인하 이력이 없으면 null. */
  daysSinceCut: number | null;
  liveScore: number;
  grade: DealGrade;
  signals: LiveListingSignal[];
  /** 수집 시각(마지막 관측). */
  asOf: string;
}

export interface LiveListingUniverse {
  /** 스코프 안에서 훑은 매물 수(중복 제거 후). */
  listings: number;
  /** 호가가 있는 매매 매물 수(점수 대상). */
  saleListings: number;
  /** 기준 시세를 만들 수 있었던 (단지, 면적 구간) 수. */
  referenceGroups: number;
  /** 기준 시세 표본이 부족해 할인율을 계산하지 못한 매물 수. */
  thinReferenceListings: number;
  /** 채널별 매물 수. */
  bySource: Record<ListingSourceId, number>;
  asOfMonth: string;
  generatedAt: string;
}

/** 스토어가 읽어 넘기는 실시간 호가 표본. 점수·필터는 shared 함수가 계산한다. */
export interface LiveListingSet {
  listings: LiveListing[];
  references: MarketReferenceEntry[];
  asOfMonth: string;
  generatedAt: string;
  bySource: Record<ListingSourceId, number>;
}

/**
 * 부산 부동산 데일리의 신호 종류.
 * 매물 하나는 가장 강한 사건 하나로만 세어 같은 매물이 여러 카드에 중복 등장하지 않게 한다.
 */
export type DailySignalCode = 'price_cut' | 'step_cut' | 'new_urgent' | 'deep_discount';

/** 매물 단위 변화 신호. 모두 호가 관측(희망 가격)이며 실거래가가 아니다. */
export interface DailySignal {
  code: DailySignalCode;
  listingId: string;
  sourceId: ListingSourceId;
  complexId: string | null;
  complexName: string;
  lawdCd: string;
  sigungu: string;
  dong: string;
  areaBand: AreaBandKey;
  areaM2: number;
  propertyType: ListingPropertyType;
  agentType: 'realtor' | 'owner' | 'unknown';
  /** 사건이 관측된 시점. 가격 신호는 인하 관측 시각, 신규 신호는 최초 관측 시각. */
  detectedAt: string;
  /** 인하 직전 호가. 신규 매물이면 null. */
  previousPriceKrw: number | null;
  currentPriceKrw: number | null;
  changeKrw: number | null;
  /** 직전 관측 대비 변동률(%). 음수가 인하. */
  changePct: number | null;
  /** 관측 최고 호가 대비 변동률(%). 음수가 인하. */
  peakCutPct: number | null;
  /** 기준 시세 대비 할인율(%). 기준 표본이 3건 미만이면 null. */
  discountPct: number | null;
  referenceSamples: number;
  daysListed: number;
  urgent: boolean;
  /** 신호의 크기(%p). 가격 신호는 인하 폭, 신규 신호는 할인 폭 또는 0. */
  magnitudePct: number;
}

/** 같은 단지·같은 면적 구간에서 함께 움직인 신호 묶음. */
export interface DailyCluster {
  clusterId: string;
  /** 단지 식별자. 직거래 매물은 complexId가 없어 `lawdCd:단지명`을 쓴다. */
  complexKey: string;
  complexId: string | null;
  complexName: string;
  lawdCd: string;
  sigungu: string;
  dong: string;
  areaBand: AreaBandKey;
  areaLabel: string;
  signals: DailySignal[];
  listingCount: number;
  channels: ListingSourceId[];
  primaryCode: DailySignalCode;
  urgentCount: number;
  ownerCount: number;
  /** 이번 창 안에 처음 관측된 매물 수. */
  newCount: number;
  /** 가장 큰 직전 대비 인하율(음수). 가격 신호가 없으면 null. */
  deepestCutPct: number | null;
  /** 가장 큰 관측 최고가 대비 인하율(음수). */
  peakCutPct: number | null;
  /** 가장 큰 기준 시세 대비 할인율(음수). 기준 표본이 없으면 null. */
  deepestDiscountPct: number | null;
  /** 이번 창에서 내린 금액 합계(원, 양수). */
  totalCutKrw: number;
  /** 단지 세대수. 직거래 매물·기준정보 없음이면 null. */
  households: number | null;
  /** 같은 구에서 이번 창에 움직인 다른 단지 수(자기 자신 제외). */
  districtComplexCount: number;
  firstDetectedAt: string;
  lastDetectedAt: string;
  /** 이번 창에서 신호가 나타난 날짜(YYYY-MM-DD) 목록. 주간 리포트의 재등장 일수에 쓴다. */
  appearanceDays: string[];
}

/** 점수 한 항목. 화면·리포트에 그대로 보여주는 근거다. */
export interface DailyScoreItem {
  key: string;
  label: string;
  points: number;
  maxPoints: number;
  detail: string;
}

export interface DailyScoreBreakdown {
  /** 0~100. */
  total: number;
  items: DailyScoreItem[];
}

/** 리포트 카드의 근거 한 줄. url은 앱 화면 또는 원천 데이터 경로다. */
export interface DailyEvidence {
  kind: 'listing' | 'source';
  label: string;
  url: string;
  listingId: string | null;
  sourceId: ListingSourceId | null;
  observedAt: string | null;
}

/** 아침 요약 카드 한 장. */
export interface DailyCard {
  rank: number;
  clusterId: string;
  headline: string;
  summary: string;
  sigungu: string;
  dong: string;
  complexName: string;
  areaLabel: string;
  listingCount: number;
  channelLabel: string;
  direction: 'down' | 'new';
  deepestCutPct: number | null;
  deepestDiscountPct: number | null;
  totalCutKrw: number;
  /** 대표 매물의 현재 호가. */
  priceKrw: number | null;
  /** 대표 매물의 인하 전 호가. 신규 매물이면 null. */
  previousPriceKrw: number | null;
  opportunity: DailyScoreBreakdown;
  importance: DailyScoreBreakdown;
  evidence: DailyEvidence[];
  caveats: string[];
}

/** 두 축 게이트 통과 현황. 카드에서 빠진 후보를 이유와 함께 남긴다. */
export interface DailyGateStats {
  clusters: number;
  passed: number;
  failedOpportunity: number;
  failedImportance: number;
  overflow: number;
  minOpportunity: number;
  minImportance: number;
}

/** 오늘 카드에 들지 못한 후보. 왜 빠졌는지 한 줄로 남긴다. */
export interface DailyRejectedCandidate {
  clusterId: string;
  complexName: string;
  sigungu: string;
  areaLabel: string;
  listingCount: number;
  opportunity: number;
  importance: number;
  reason: 'opportunity' | 'importance' | 'overflow';
  detail: string;
}

/** 데일리 브리핑 한 부. JSON·마크다운·화면이 같은 객체를 쓴다. */
export interface DailyBrief {
  schemaVersion: string;
  date: string;
  generatedAt: string;
  windowHours: number;
  scopeLabel: string;
  lawdCds: string[];
  overview: {
    listingsObserved: number;
    listingsMoved: number;
    complexesMoved: number;
    districtsMoved: number;
    newListings: number;
    urgentListings: number;
    thinReferenceListings: number;
    clusters: number;
    passed: number;
    medianCutPct: number;
    largestCutPct: number;
    totalCutKrw: number;
    bySignal: Record<DailySignalCode, number>;
  };
  cards: DailyCard[];
  rejected: DailyRejectedCandidate[];
  gate: DailyGateStats;
  method: string;
  disclaimer: string;
}

/** 주간 리포트의 구별 요약 행. */
export interface WeeklyDistrictRow {
  lawdCd: string;
  sigungu: string;
  listingsMoved: number;
  complexesMoved: number;
  passed: number;
  medianCutPct: number;
  deepestCutPct: number;
  totalCutKrw: number;
}

/** 주간 리포트에서 여러 날 등장한 단지. */
export interface WeeklyComplexRow {
  complexName: string;
  sigungu: string;
  areaLabel: string;
  appearanceDays: number;
  listingsMoved: number;
  deepestCutPct: number | null;
  totalCutKrw: number;
}

/** 주간 요약 리포트. 데일리 JSON을 다시 세지 않고 같은 원본에서 만든다. */
export interface WeeklyReport {
  schemaVersion: string;
  weekStart: string;
  weekEnd: string;
  generatedAt: string;
  windowHours: number;
  scopeLabel: string;
  lawdCds: string[];
  overview: DailyBrief['overview'];
  cards: DailyCard[];
  rejected: DailyRejectedCandidate[];
  gate: DailyGateStats;
  byDistrict: WeeklyDistrictRow[];
  topComplexes: WeeklyComplexRow[];
  method: string;
  disclaimer: string;
}
