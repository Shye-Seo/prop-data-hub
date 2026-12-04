import { createLiveListing } from '../live-listings';
import type { LiveListing, ListingPricePoint } from '../types';
import { SAMPLE_COMPLEXES, SAMPLE_REGIONS, sampleComplexSeed } from './sample-dataset';

/**
 * 실시간 호가 데모 표본.
 *
 * 단지명·법정동·면적 구성은 샘플 데이터셋의 실제 단지 정보를 따르고, 호가·중개사·설명은
 * 화면과 인하 감지 로직을 검증하기 위한 대표 표본이다(실제 매물이 아니다).
 * 수집기가 매물을 다시 읽는 상황을 재현하려고 관측 이력(가격 변동)을 여러 점으로 넣는다.
 *
 * asOf를 넘기면 그 시각 기준으로 등록일·관측일이 계산되므로, 데모 화면에서는 호출 시각을
 * 넘겨 '오늘 등록된 매물'처럼 보이게 하고 테스트에서는 고정 시각을 넘긴다.
 */
export interface BuildSampleLiveListingsOptions {
  asOf?: Date | string;
}

interface ComplexSeedRow {
  complexId: string;
  name: string;
  lawdCd: string;
  legalDongCode: string;
  dong: string;
  areaM2: number;
  anchorPriceKrw: number;
}

function isoDaysBefore(asOf: Date, days: number, hour = 9): string {
  const date = new Date(asOf.getTime() - days * 86_400_000);
  date.setUTCHours(hour, 0, 0, 0);
  return date.toISOString();
}

function dayString(asOf: Date, days: number): string {
  return isoDaysBefore(asOf, days).slice(0, 10);
}

function regionOf(legalDongCode: string) {
  return SAMPLE_REGIONS.find((row) => row.legalDongCode === legalDongCode);
}

/** 84㎡ 기준 대표 시세를 59·84·101㎡ 비율로 환산한다. ㎡당 가격이 일정하다고 보고 계산한다. */
function priceForArea(anchorPriceKrw: number, anchorAreaM2: number, areaM2: number): number {
  const raw = (anchorPriceKrw * areaM2) / anchorAreaM2;
  return Math.round(raw / 500_000) * 500_000;
}

function historyOf(
  points: Array<{ daysAgo: number; priceKrw: number | null; depositKrw?: number | null; note: string }>,
  asOf: Date,
): ListingPricePoint[] {
  const sorted = [...points].sort((a, b) => b.daysAgo - a.daysAgo);
  let previous: number | null = null;
  return sorted.map((point) => {
    const changeKrw = previous !== null && point.priceKrw !== null ? point.priceKrw - previous : null;
    const changePct =
      previous !== null && previous > 0 && point.priceKrw !== null
        ? Number((((point.priceKrw - previous) / previous) * 100).toFixed(1))
        : null;
    const row: ListingPricePoint = {
      // 마지막 관측은 '지금'이다. 화면의 마지막 수집 시각과 마지막 관측 시각이 같아야 한다.
      observedAt: point.daysAgo === 0 ? asOf.toISOString() : isoDaysBefore(asOf, point.daysAgo, 9),
      priceKrw: point.priceKrw,
      depositKrw: point.depositKrw ?? null,
      monthlyRentKrw: null,
      changeKrw,
      changePct,
      note: point.note,
    };
    previous = point.priceKrw ?? previous;
    return row;
  });
}

/** 부산 16개 구·군 350세대 이상 단지. 호가 표본이 화면 필터(구·면적)를 모두 채우도록 권역별로 고른다. */
const NAVER_TARGETS: Array<{ complexId: string; cutPattern: 'none' | 'cut' | 'step'; priceFactor: number; daysListed: number; urgent: boolean }> = [
  { complexId: 'MOLIT-26290-001', cutPattern: 'cut', priceFactor: 1.01, daysListed: 6, urgent: true },
  { complexId: 'MOLIT-26290-002', cutPattern: 'step', priceFactor: 0.99, daysListed: 21, urgent: false },
  { complexId: 'MOLIT-26230-002', cutPattern: 'cut', priceFactor: 0.98, daysListed: 11, urgent: false },
  { complexId: 'MOLIT-26230-001', cutPattern: 'none', priceFactor: 1.03, daysListed: 2, urgent: false },
  { complexId: 'MOLIT-26260-001', cutPattern: 'step', priceFactor: 0.97, daysListed: 34, urgent: true },
  { complexId: 'MOLIT-26350-001', cutPattern: 'cut', priceFactor: 1.0, daysListed: 9, urgent: false },
  { complexId: 'MOLIT-26470-001', cutPattern: 'none', priceFactor: 1.02, daysListed: 16, urgent: false },
  { complexId: 'MOLIT-26500-001', cutPattern: 'cut', priceFactor: 0.96, daysListed: 4, urgent: true },
  { complexId: 'MOLIT-26290-006', cutPattern: 'none', priceFactor: 1.0, daysListed: 27, urgent: false },
  { complexId: 'MOLIT-26350-002', cutPattern: 'step', priceFactor: 0.95, daysListed: 44, urgent: false },
  { complexId: 'MOLIT-26260-003', cutPattern: 'none', priceFactor: 1.04, daysListed: 3, urgent: false },
  { complexId: 'MOLIT-26500-003', cutPattern: 'cut', priceFactor: 0.97, daysListed: 13, urgent: false },
  // 부산 전역 확장 권역(강서 명지 · 금정 장전·구서 · 북구 화명 · 사하 하단·당리)
  { complexId: 'MOLIT-26440-001', cutPattern: 'cut', priceFactor: 0.98, daysListed: 8, urgent: false },
  { complexId: 'MOLIT-26440-002', cutPattern: 'none', priceFactor: 1.02, daysListed: 5, urgent: false },
  { complexId: 'MOLIT-26410-001', cutPattern: 'step', priceFactor: 0.97, daysListed: 19, urgent: true },
  { complexId: 'MOLIT-26410-003', cutPattern: 'cut', priceFactor: 1.0, daysListed: 12, urgent: false },
  { complexId: 'MOLIT-26320-001', cutPattern: 'none', priceFactor: 0.99, daysListed: 6, urgent: false },
  { complexId: 'MOLIT-26320-003', cutPattern: 'cut', priceFactor: 0.97, daysListed: 10, urgent: true },
  { complexId: 'MOLIT-26380-001', cutPattern: 'cut', priceFactor: 0.98, daysListed: 7, urgent: false },
  { complexId: 'MOLIT-26380-003', cutPattern: 'none', priceFactor: 1.01, daysListed: 15, urgent: false },
  // 기장 정관·일광 · 사상 모라 · 동구 범일 · 서구 서대신 · 영도 동삼 · 중구 보수
  { complexId: 'MOLIT-26710-001', cutPattern: 'step', priceFactor: 0.96, daysListed: 22, urgent: false },
  { complexId: 'MOLIT-26710-003', cutPattern: 'none', priceFactor: 1.0, daysListed: 4, urgent: false },
  { complexId: 'MOLIT-26530-002', cutPattern: 'cut', priceFactor: 0.95, daysListed: 26, urgent: true },
  { complexId: 'MOLIT-26170-001', cutPattern: 'none', priceFactor: 1.02, daysListed: 3, urgent: false },
  { complexId: 'MOLIT-26140-001', cutPattern: 'cut', priceFactor: 0.98, daysListed: 9, urgent: false },
  { complexId: 'MOLIT-26200-002', cutPattern: 'none', priceFactor: 0.99, daysListed: 11, urgent: false },
  { complexId: 'MOLIT-26110-001', cutPattern: 'none', priceFactor: 0.93, daysListed: 30, urgent: true },
  // 인기 필터 대조 표본: 노후·거래 얇음·장기 하락 단지
  { complexId: 'MOLIT-26290-005', cutPattern: 'none', priceFactor: 0.94, daysListed: 18, urgent: true },
  { complexId: 'MOLIT-26200-001', cutPattern: 'cut', priceFactor: 0.95, daysListed: 24, urgent: false },
  { complexId: 'MOLIT-26320-002', cutPattern: 'cut', priceFactor: 0.96, daysListed: 14, urgent: false },
];

const AGENT_NAMES = ['문현공인중개사', '서면역부동산', '해운대센텀공인', '연산탑공인중개사', '광안리부동산', '동래역공인중개사'];

const NORMAL_DESCRIPTIONS = [
  '남향 · 즉시 입주 가능 · 학군 인접',
  '리모델링 완료 · 올수리 · 주차 2대',
  '역세권 도보 5분 · 채광 좋은 층',
  '조용한 단지 · 관리 상태 양호',
];

/**
 * 같은 단지에 여러 매물이 걸린 표본.
 *
 * 실시간 호가 표본(NAVER_TARGETS)은 단지마다 한 건씩이라 '단지별 변동 클러스터링'이 보이지 않는다.
 * 부산 부동산 데일리(아침 카드)가 실제로 묶을 대상을 만들기 위해 표본 단지 4곳에 이웃 매물을 더한다.
 * 인하 관측일은 1~2일 전으로 두어 데일리 창(72시간) 안의 사건으로 잡히게 한다.
 */
const NAVER_SIBLINGS: Array<{
  complexId: string;
  areaIndex: number;
  priceFactor: number;
  daysListed: number;
  pattern: 'cut' | 'step' | 'new';
  cutDaysAgo: number;
  urgent: boolean;
}> = [
  // 문현베스티움(남구, 743세대) — 60㎡ 이하에 매물이 몰려 함께 내리는 상황
  { complexId: 'MOLIT-26290-001', areaIndex: 0, priceFactor: 0.99, daysListed: 12, pattern: 'cut', cutDaysAgo: 1, urgent: true },
  { complexId: 'MOLIT-26290-001', areaIndex: 0, priceFactor: 0.972, daysListed: 21, pattern: 'cut', cutDaysAgo: 2, urgent: false },
  { complexId: 'MOLIT-26290-001', areaIndex: 0, priceFactor: 0.958, daysListed: 5, pattern: 'cut', cutDaysAgo: 1, urgent: true },
  // 광안자이(수영구, 971세대) — 나눠 내린 매물(단계 인하) 포함
  { complexId: 'MOLIT-26500-001', areaIndex: 1, priceFactor: 1.012, daysListed: 9, pattern: 'step', cutDaysAgo: 1, urgent: false },
  { complexId: 'MOLIT-26500-001', areaIndex: 1, priceFactor: 0.986, daysListed: 2, pattern: 'new', cutDaysAgo: 0, urgent: true },
  // e편한세상 화명힐스(북구, 800세대)
  { complexId: 'MOLIT-26320-003', areaIndex: 2, priceFactor: 0.982, daysListed: 14, pattern: 'cut', cutDaysAgo: 1, urgent: false },
  { complexId: 'MOLIT-26320-003', areaIndex: 2, priceFactor: 0.995, daysListed: 7, pattern: 'cut', cutDaysAgo: 2, urgent: false },
  // 명지협성휴포레(강서구, 1,664세대) — 기준 시세 대비 -7% 아래로 나온 신규 매물
  { complexId: 'MOLIT-26440-001', areaIndex: 1, priceFactor: 0.94, daysListed: 2, pattern: 'new', cutDaysAgo: 0, urgent: false },
  { complexId: 'MOLIT-26440-001', areaIndex: 0, priceFactor: 0.978, daysListed: 18, pattern: 'cut', cutDaysAgo: 1, urgent: true },
];

function buildNaverListings(asOf: Date): LiveListing[] {
  const rows: LiveListing[] = [];
  for (const [index, target] of NAVER_TARGETS.entries()) {
    const complex = SAMPLE_COMPLEXES.find((row) => row.complexId === target.complexId);
    const seed = sampleComplexSeed(target.complexId);
    if (!complex || !seed) continue;
    const region = regionOf(complex.legalDongCode);
    if (!region) continue;

    const areaM2 = seed.areaVariants[index % seed.areaVariants.length] ?? complex.representativeAreaM2;
    const basePrice = priceForArea(seed.anchorPriceKrw, complex.representativeAreaM2, areaM2);
    const currentPrice = Math.round((basePrice * target.priceFactor) / 1_000_000) * 1_000_000;
    const firstPrice = Math.round((currentPrice * (target.cutPattern === 'none' ? 1 : target.cutPattern === 'cut' ? 1.043 : 1.019)) / 1_000_000) * 1_000_000;

    const points: Array<{ daysAgo: number; priceKrw: number | null; note: string }> = [];
    if (target.cutPattern === 'cut') {
      points.push({ daysAgo: Math.max(target.daysListed, 4) + 7, priceKrw: firstPrice, note: '최초 관측' });
      points.push({ daysAgo: 3, priceKrw: currentPrice, note: '인하' });
    } else if (target.cutPattern === 'step') {
      points.push({ daysAgo: Math.max(target.daysListed, 8) + 9, priceKrw: firstPrice, note: '최초 관측' });
      points.push({ daysAgo: 12, priceKrw: Math.round((firstPrice * 0.972) / 1_000_000) * 1_000_000, note: '인하' });
      points.push({ daysAgo: 2, priceKrw: currentPrice, note: '인하' });
    } else {
      points.push({ daysAgo: target.daysListed, priceKrw: currentPrice, note: '최초 관측' });
    }

    const description = target.urgent
      ? `${NORMAL_DESCRIPTIONS[index % NORMAL_DESCRIPTIONS.length]} · 급매로 빠른 거래 원합니다`
      : NORMAL_DESCRIPTIONS[index % NORMAL_DESCRIPTIONS.length]!;

    const base = createLiveListing({
      sourceId: 'naver_land',
      externalId: `NV-${target.complexId}-${index + 1}`,
      complexId: complex.complexId,
      complexName: complex.name,
      lawdCd: complex.lawdCd,
      legalDongCode: complex.legalDongCode,
      dong: region.dong,
      tradeType: 'sale',
      propertyType: 'apartment',
      areaM2,
      floor: 3 + ((index * 7) % 18),
      totalFloor: 25 + (index % 4) * 3,
      priceKrw: currentPrice,
      listedAt: dayString(asOf, target.daysListed),
      confirmedAt: dayString(asOf, Math.min(target.daysListed, 2)),
      agentName: AGENT_NAMES[index % AGENT_NAMES.length]!,
      agentType: 'realtor',
      description,
      observedAt: isoDaysBefore(asOf, 0, 8),
    });

    rows.push({
      ...base,
      firstSeenAt: isoDaysBefore(asOf, points[0]!.daysAgo),
      lastSeenAt: asOf.toISOString(),
      priceHistory: historyOf(points, asOf),
    });
  }
  return rows;
}

function buildNaverSiblings(asOf: Date): LiveListing[] {
  const rows: LiveListing[] = [];
  for (const [index, target] of NAVER_SIBLINGS.entries()) {
    const complex = SAMPLE_COMPLEXES.find((row) => row.complexId === target.complexId);
    const seed = sampleComplexSeed(target.complexId);
    if (!complex || !seed) continue;
    const region = regionOf(complex.legalDongCode);
    if (!region) continue;

    const areaM2 = seed.areaVariants[target.areaIndex] ?? complex.representativeAreaM2;
    const basePrice = priceForArea(seed.anchorPriceKrw, complex.representativeAreaM2, areaM2);
    const currentPrice = Math.round((basePrice * target.priceFactor) / 1_000_000) * 1_000_000;

    const points: Array<{ daysAgo: number; priceKrw: number | null; note: string }> = [];
    if (target.pattern === 'cut') {
      const firstPrice = Math.round((currentPrice * 1.04) / 1_000_000) * 1_000_000;
      points.push({ daysAgo: target.daysListed + 6, priceKrw: firstPrice, note: '최초 관측' });
      points.push({ daysAgo: target.cutDaysAgo, priceKrw: currentPrice, note: '인하' });
    } else if (target.pattern === 'step') {
      // 두 번에 나눠 내린 매물: 고점 대비 -5.45%, 마지막 인하는 -1.0%(단일 인하 기준 미만).
      const firstPrice = Math.round(currentPrice / 0.9455 / 1_000_000) * 1_000_000;
      const midPrice = Math.round((firstPrice * 0.955) / 1_000_000) * 1_000_000;
      points.push({ daysAgo: target.daysListed + 9, priceKrw: firstPrice, note: '최초 관측' });
      points.push({ daysAgo: target.cutDaysAgo + 1, priceKrw: midPrice, note: '인하' });
      points.push({ daysAgo: target.cutDaysAgo, priceKrw: currentPrice, note: '인하' });
    } else {
      points.push({ daysAgo: target.daysListed, priceKrw: currentPrice, note: '최초 관측' });
    }

    const description = target.urgent
      ? `${NORMAL_DESCRIPTIONS[(index + 2) % NORMAL_DESCRIPTIONS.length]} · 급매로 빠른 거래 원합니다`
      : NORMAL_DESCRIPTIONS[(index + 2) % NORMAL_DESCRIPTIONS.length]!;

    const base = createLiveListing({
      sourceId: 'naver_land',
      externalId: `NV-${target.complexId}-S${index + 1}`,
      complexId: complex.complexId,
      complexName: complex.name,
      lawdCd: complex.lawdCd,
      legalDongCode: complex.legalDongCode,
      dong: region.dong,
      tradeType: 'sale',
      propertyType: 'apartment',
      areaM2,
      floor: 5 + ((index * 5) % 15),
      totalFloor: 22 + (index % 5) * 3,
      priceKrw: currentPrice,
      listedAt: dayString(asOf, target.daysListed),
      confirmedAt: dayString(asOf, Math.min(target.daysListed, 2)),
      agentName: AGENT_NAMES[(index + 3) % AGENT_NAMES.length]!,
      agentType: 'realtor',
      description,
      observedAt: isoDaysBefore(asOf, 0, 8),
    });

    rows.push({
      ...base,
      firstSeenAt: isoDaysBefore(asOf, points[0]!.daysAgo),
      lastSeenAt: asOf.toISOString(),
      priceHistory: historyOf(points, asOf),
    });
  }
  return rows;
}

const DAANGN_ROWS: Array<{
  dong: string;
  lawdCd: string;
  legalDongCode: string;
  complexName: string;
  propertyType: 'officetel' | 'villa' | 'house';
  areaM2: number;
  priceKrw: number;
  cut: number | null;
  daysListed: number;
  urgent: boolean;
  description: string;
  floor: number;
}> = [
  { dong: '대연동', lawdCd: '26290', legalDongCode: '2629010600', complexName: '대연동 오피스텔', propertyType: 'officetel', areaM2: 39.6, priceKrw: 168_000_000, cut: 4.2, daysListed: 5, urgent: true, description: '급매 · 즉시 입주 · 주차 가능', floor: 7 },
  { dong: '대연동', lawdCd: '26290', legalDongCode: '2629010600', complexName: '대연 빌라', propertyType: 'villa', areaM2: 52.8, priceKrw: 205_000_000, cut: null, daysListed: 12, urgent: false, description: '리모델링 · 남향 · 조용한 주택가', floor: 3 },
  { dong: '전포동', lawdCd: '26230', legalDongCode: '2623010200', complexName: '전포 오피스텔', propertyType: 'officetel', areaM2: 29.7, priceKrw: 132_000_000, cut: 6.4, daysListed: 18, urgent: true, description: '급처 · 전세 끼고 매매 · 가격 조정', floor: 11 },
  { dong: '전포동', lawdCd: '26230', legalDongCode: '2623010200', complexName: '전포 소형빌라', propertyType: 'villa', areaM2: 45.1, priceKrw: 178_000_000, cut: null, daysListed: 2, urgent: false, description: '신축급 · 풀옵션 · 역 도보 3분', floor: 2 },
  { dong: '부전동', lawdCd: '26230', legalDongCode: '2623010300', complexName: '서면 오피스텔', propertyType: 'officetel', areaM2: 34.2, priceKrw: 149_000_000, cut: 3.1, daysListed: 9, urgent: false, description: '서면역 1분 · 임대 수요 풍부', floor: 14 },
  { dong: '광안동', lawdCd: '26500', legalDongCode: '2650010400', complexName: '광안 오피스텔', propertyType: 'officetel', areaM2: 41.3, priceKrw: 232_000_000, cut: null, daysListed: 26, urgent: false, description: '바다 조망 · 주차 1대', floor: 9 },
  { dong: '남천동', lawdCd: '26500', legalDongCode: '2650010500', complexName: '남천동 빌라', propertyType: 'villa', areaM2: 58.9, priceKrw: 318_000_000, cut: 5.8, daysListed: 7, urgent: true, description: '급매 · 학군 좋음 · 올수리', floor: 3 },
  { dong: '연산동', lawdCd: '26470', legalDongCode: '2647010200', complexName: '연산 오피스텔', propertyType: 'officetel', areaM2: 36.4, priceKrw: 158_000_000, cut: 2.4, daysListed: 15, urgent: false, description: '연산역 도보 4분 · 보안 좋음', floor: 6 },
  { dong: '거제동', lawdCd: '26470', legalDongCode: '2647010100', complexName: '거제 소형빌라', propertyType: 'villa', areaM2: 44.6, priceKrw: 172_000_000, cut: null, daysListed: 4, urgent: false, description: '주차 2대 · 리모델링 완료', floor: 2 },
  { dong: '온천동', lawdCd: '26260', legalDongCode: '2626010800', complexName: '온천 오피스텔', propertyType: 'officetel', areaM2: 31.8, priceKrw: 141_000_000, cut: 7.2, daysListed: 33, urgent: true, description: '급전 · 가격 대폭 조정 · 즉시 거래', floor: 8 },
  { dong: '사직동', lawdCd: '26260', legalDongCode: '2626010900', complexName: '사직 빌라', propertyType: 'villa', areaM2: 49.5, priceKrw: 196_000_000, cut: null, daysListed: 10, urgent: false, description: '사직야구장 인근 · 조용한 주거지', floor: 3 },
  { dong: '우동', lawdCd: '26350', legalDongCode: '2635010500', complexName: '우동 오피스텔', propertyType: 'officetel', areaM2: 43.7, priceKrw: 268_000_000, cut: 3.6, daysListed: 20, urgent: false, description: '센텀 도보권 · 신축급', floor: 17 },
  { dong: '민락동', lawdCd: '26500', legalDongCode: '2650010300', complexName: '민락 빌라', propertyType: 'villa', areaM2: 55.2, priceKrw: 289_000_000, cut: 4.9, daysListed: 6, urgent: true, description: '급매 · 광안리 도보 5분', floor: 4 },
  { dong: '문현동', lawdCd: '26290', legalDongCode: '2629010900', complexName: '문현 소형빌라', propertyType: 'villa', areaM2: 42.9, priceKrw: 175_000_000, cut: null, daysListed: 1, urgent: false, description: '즉시 입주 · 주차 가능 · 풀옵션', floor: 2 },
  // 부산 전역 확장 권역의 동네 매물. 혼자 살 집 타겟에서 오피스텔·소형 빌라가 후보로 들어온다.
  { dong: '범일동', lawdCd: '26170', legalDongCode: '2617010400', complexName: '범일 오피스텔', propertyType: 'officetel', areaM2: 33.1, priceKrw: 145_000_000, cut: 4.8, daysListed: 6, urgent: true, description: '범일역 도보 3분 · 즉시 입주 · 주차 1대', floor: 12 },
  { dong: '명지동', lawdCd: '26440', legalDongCode: '2644010400', complexName: '명지 오피스텔', propertyType: 'officetel', areaM2: 36.6, priceKrw: 162_000_000, cut: null, daysListed: 9, urgent: false, description: '신도시 중심 · 신축 · 풀옵션', floor: 8 },
  { dong: '하단동', lawdCd: '26380', legalDongCode: '2638010300', complexName: '하단 빌라', propertyType: 'villa', areaM2: 50.2, priceKrw: 198_000_000, cut: 3.9, daysListed: 13, urgent: false, description: '하단역 도보 5분 · 리모델링 완료', floor: 3 },
  { dong: '장전동', lawdCd: '26410', legalDongCode: '2641010800', complexName: '장전 소형빌라', propertyType: 'villa', areaM2: 44.8, priceKrw: 188_000_000, cut: null, daysListed: 5, urgent: false, description: '부산대 도보 10분 · 주차 2대', floor: 2 },
];

function buildDaangnListings(asOf: Date): LiveListing[] {
  return DAANGN_ROWS.map((row, index) => {
    const previous = row.cut === null ? null : Math.round((row.priceKrw / (1 - row.cut / 100)) / 1_000_000) * 1_000_000;
    const points: Array<{ daysAgo: number; priceKrw: number | null; note: string }> = [];
    if (previous !== null) {
      points.push({ daysAgo: row.daysListed + 4, priceKrw: previous, note: '최초 관측' });
      points.push({ daysAgo: 1 + (index % 3), priceKrw: row.priceKrw, note: '인하' });
    } else {
      points.push({ daysAgo: row.daysListed, priceKrw: row.priceKrw, note: '최초 관측' });
    }

    const base = createLiveListing({
      sourceId: 'daangn_realestate',
      externalId: `DG-${row.lawdCd}-${String(index + 1).padStart(3, '0')}`,
      complexId: null,
      complexName: row.complexName,
      lawdCd: row.lawdCd,
      legalDongCode: row.legalDongCode,
      dong: row.dong,
      tradeType: 'sale',
      propertyType: row.propertyType,
      areaM2: row.areaM2,
      floor: row.floor,
      totalFloor: row.propertyType === 'officetel' ? row.floor + 6 : row.floor + 2,
      priceKrw: row.priceKrw,
      listedAt: dayString(asOf, row.daysListed),
      confirmedAt: null,
      agentName: null,
      agentType: 'owner',
      description: row.description,
      observedAt: isoDaysBefore(asOf, 0, 8),
    });

    return {
      ...base,
      firstSeenAt: isoDaysBefore(asOf, points[0]!.daysAgo),
      lastSeenAt: asOf.toISOString(),
      priceHistory: historyOf(points, asOf),
    };
  });
}

/** 네이버·당근 표본을 합쳐 돌려준다. 같은 asOf면 항상 같은 결과다. */
export function buildSampleLiveListings(options: BuildSampleLiveListingsOptions = {}): LiveListing[] {
  const raw = options.asOf ?? new Date();
  const asOf = typeof raw === 'string' ? new Date(raw) : raw;
  return [...buildNaverListings(asOf), ...buildNaverSiblings(asOf), ...buildDaangnListings(asOf)];
}

/** 데모 기준 시각. 화면 머리말의 '마지막 수집' 문구가 이 값을 쓴다. */
export function sampleLiveAsOf(options: BuildSampleLiveListingsOptions = {}): Date {
  const raw = options.asOf ?? new Date();
  return typeof raw === 'string' ? new Date(raw) : raw;
}
