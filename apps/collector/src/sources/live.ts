import type { LiveListing, ListingSourceId } from '@prop/shared';
import type { HttpClient } from '../http';

/**
 * 실시간 호가 어댑터 공통 규칙.
 *
 * 네이버 부동산·당근 부동산은 공개 API가 아니라 사이트가 쓰는 조회 경로다.
 * 그래서 (1) 호출 간격을 벌리고 (2) 지터를 섞고 (3) 차단 응답이 오면 그 실행을 접는다.
 * 차단을 우회하려는 시도(프록시 회전·캡차 해결)는 하지 않는다. 약관과 사이트 정책이 우선이다.
 */

export interface LiveListingTarget {
  sourceId: ListingSourceId;
  /** 소스가 쓰는 대상 식별자(네이버 단지번호, 당근 동네 id). */
  targetId: string;
  lawdCd?: string;
  legalDongCode?: string | null;
  dong?: string;
  /** 우리 단지 마스터와 연결된 경우 그 id. 없으면 매물의 단지명으로만 비교한다. */
  complexId?: string | null;
  complexName?: string | null;
  /** 읽을 페이지 수. 기본 2. */
  pages?: number;
}

export interface LiveListingFetchContext {
  http: HttpClient;
  now?: () => Date;
  /** 페이지 사이 추가 대기(ms). 지터는 이 값의 0~50%를 더한다. 0이면 대기하지 않는다(테스트). */
  jitterMs?: number;
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
}

export interface LiveListingSkip {
  reason: string;
  raw?: unknown;
}

export interface LiveListingFetchResult {
  sourceId: ListingSourceId;
  listings: LiveListing[];
  target: LiveListingTarget;
  pages: number;
  skipped: LiveListingSkip[];
  /** 429·403·CAPTCHA로 중단됐는지. 부분 결과는 남기되 다음 주기는 쉰다. */
  blocked: boolean;
  /** 차단 사유(있을 때만). */
  blockedReason: string | null;
  retries: number;
  asOf: string;
}

export interface LiveListingAdapter {
  sourceId: ListingSourceId;
  displayName: string;
  fetch(target: LiveListingTarget, ctx: LiveListingFetchContext): Promise<LiveListingFetchResult>;
  /** 요청 URL(또는 GraphQL이면 엔드포인트). 문서·테스트가 같은 값을 본다. */
  buildUrl(target: LiveListingTarget, page: number): string;
}

/** 사이트가 차단했을 때 던지는 오류. 수집 파이프라인은 이 오류를 실패가 아니라 '중단'으로 기록한다. */
export class ListingSourceBlockedError extends Error {
  constructor(
    readonly sourceId: ListingSourceId,
    readonly status: number | null,
    readonly url: string,
    message: string,
  ) {
    super(message);
    this.name = 'ListingSourceBlockedError';
  }
}

const DEFAULT_SLEEP = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** 차단 신호 판정. 상태 코드와 본문을 함께 본다(사이트마다 캡차 응답 형태가 다르다). */
export function detectBlocked(status: number, body: string): string | null {
  if (status === 429) return '요청 한도 초과(429)';
  if (status === 403) return '접근 거부(403)';
  const lower = body.toLowerCase();
  if (lower.includes('captcha') || lower.includes('자동입력 방지')) return 'CAPTCHA 응답';
  if (body.includes('비정상적인 접근') || lower.includes('abnormal access')) return '비정상 접근 차단';
  return null;
}

/**
 * 페이지 사이 대기 시간. 기본 간격의 0~50%를 지터로 더해 같은 시각에 여러 단지가 몰리지 않게 한다.
 * random을 주입하면 테스트에서 고정값을 쓸 수 있다.
 */
export function jitterDelay(baseMs: number, random: () => number = Math.random): number {
  if (baseMs <= 0) return 0;
  return Math.round(baseMs * (1 + random() * 0.5));
}

export async function politePause(ctx: LiveListingFetchContext): Promise<void> {
  const delay = jitterDelay(ctx.jitterMs ?? 0, ctx.random);
  if (delay <= 0) return;
  await (ctx.sleep ?? DEFAULT_SLEEP)(delay);
}

/**
 * "12억 8,500", "4,500", "1억2,000만", "128,500만원", 1280000000 같은 표기를 원 단위로 바꾼다.
 * 국내 부동산 사이트는 만원 단위를 기본으로 쓰므로, 단위가 없는 숫자는 1억 미만이면 만원으로 본다.
 */
export function parseKoreanPrice(value: string | number | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value <= 0) return null;
    return Math.round(value);
  }

  const text = value.replace(/[\s,]/g, '');
  if (!text) return null;
  const match = text.match(/^(?:(\d+(?:\.\d+)?)억)?(?:(\d+(?:\.\d+)?)만?)?(?:원)?$/);
  if (!match) return null;
  const eok = match[1] ? Number(match[1]) : 0;
  const man = match[2] ? Number(match[2]) : 0;
  if (eok > 0 || man > 0) {
    const totalMan = eok * 10_000 + man;
    // "4,500"처럼 만원 단위로만 적힌 값은 4,500만원이다. "1285000000"처럼 원 단위로 적힌 값은 그대로 쓴다.
    return Math.round(totalMan >= 1_000_000 ? totalMan : totalMan * 10_000);
  }

  const plain = Number(text.replace(/,/g, ''));
  if (!Number.isFinite(plain) || plain <= 0) return null;
  return Math.round(plain < 1_000_000 ? plain * 10_000 : plain);
}

/** 면적 문자열("84.98㎡", "84.98")에서 숫자만 뽑는다. */
export function parseAreaM2(value: string | number | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number') return Number.isFinite(value) && value > 0 ? value : null;
  const match = value.match(/(\d+(?:\.\d+)?)/);
  if (!match) return null;
  const number = Number(match[1]);
  return Number.isFinite(number) && number > 0 ? number : null;
}

/** "12/25", "고/25", "저/15" 같은 층 표기. 층을 숫자로 못 읽으면 null로 두고 총층만 살린다. */
export function parseFloorInfo(value: string | null | undefined): { floor: number | null; totalFloor: number | null } {
  if (!value) return { floor: null, totalFloor: null };
  const [floorPart, totalPart] = value.split('/');
  const floorNumber = Number(floorPart);
  const totalNumber = Number(totalPart);
  return {
    floor: Number.isFinite(floorNumber) && floorNumber > 0 ? floorNumber : null,
    totalFloor: Number.isFinite(totalNumber) && totalNumber > 0 ? totalNumber : null,
  };
}

/** "2026.11.27." 또는 "2026-11-27T..."를 YYYY-MM-DD로 맞춘다. */
export function normalizeDateString(value: string | null | undefined): string | null {
  if (!value) return null;
  const compact = value.match(/(\d{4})[.\-/](\d{1,2})[.\-/](\d{1,2})/);
  if (compact) {
    const [, year, month, day] = compact;
    return `${year}-${month!.padStart(2, '0')}-${day!.padStart(2, '0')}`;
  }
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed)) return null;
  return new Date(parsed).toISOString().slice(0, 10);
}

/** 소스가 주는 거래 유형 문자열을 공통 코드로 바꾼다. */
export function normalizeTradeType(value: string | null | undefined): 'sale' | 'jeonse' | 'monthly' {
  if (!value) return 'sale';
  const text = value.toLowerCase();
  if (text.includes('전세') || text.includes('jeonse')) return 'jeonse';
  if (text.includes('월세') || text.includes('monthly') || text.includes('rent')) return 'monthly';
  return 'sale';
}

/** 소스가 주는 매물 종류 문자열을 공통 코드로 바꾼다. */
export function normalizePropertyType(value: string | null | undefined): 'apartment' | 'officetel' | 'villa' | 'house' {
  if (!value) return 'apartment';
  const text = value.toLowerCase();
  if (text.includes('오피스텔') || text.includes('officetel')) return 'officetel';
  if (text.includes('빌라') || text.includes('villa') || text.includes('다세대') || text.includes('연립')) return 'villa';
  if (text.includes('주택') || text.includes('house') || text.includes('단독')) return 'house';
  return 'apartment';
}

/** 매물 목록에서 중복 article/listing id를 버린다(같은 매물이 페이지 경계에 걸릴 때). */
export function dedupeListings(listings: LiveListing[]): LiveListing[] {
  const seen = new Set<string>();
  const rows: LiveListing[] = [];
  for (const listing of listings) {
    if (seen.has(listing.listingId)) continue;
    seen.add(listing.listingId);
    rows.push(listing);
  }
  return rows;
}
