import { SOURCE_IDS, createLiveListing, type LiveListing } from '@prop/shared';
import { HttpError } from '../http';
import {
  detectBlocked,
  dedupeListings,
  normalizeDateString,
  normalizePropertyType,
  normalizeTradeType,
  parseAreaM2,
  parseKoreanPrice,
  politePause,
  type LiveListingAdapter,
  type LiveListingFetchContext,
  type LiveListingFetchResult,
  type LiveListingSkip,
  type LiveListingTarget,
} from './live';

/**
 * 당근 부동산(동네 직거래·중개 매물) 어댑터.
 *
 * 당근 부동산은 웹 화면이 GraphQL로 목록을 받는다. 이 경로도 공개 API가 아니어서
 * 오퍼레이션 이름과 필드가 바뀔 수 있다. 그래서 파서는 (1) 응답의 여러 목록 형태를 받아들이고
 * (2) 모르는 필드는 건너뛰며 (3) 스키마가 바뀌면 fixture와 함께 갱신하도록 테스트를 둔다.
 *
 * 동네 단위로만 조회하고, 응답에 없는 값(중개사 확인일 등)은 비워 둔다. 추측으로 채우지 않는다.
 */

export const DAANGN_GRAPHQL_ENDPOINT = 'https://realty.daangn.com/graphql';

export const DAANGN_LISTINGS_QUERY = `query RealtyListings($input: RealtyListingsInput!) {
  realtyListings(input: $input) {
    totalCount
    edges {
      node {
        id
        title
        description
        price
        deposit
        monthlyRent
        area
        dedicatedArea
        floor
        totalFloor
        createdAt
        updatedAt
        status
        isDirectTrade
        complexName
        tradeType
        propertyType
        seller { nickname type }
        location { dongName }
      }
    }
  }
}`;

export interface DaangnRequestOptions {
  /** 당근 동네 식별자(숫자 또는 문자열). */
  regionId: string;
  page?: number;
  pageSize?: number;
  tradeType?: 'sale' | 'jeonse' | 'monthly';
}

export function buildDaangnRequestBody(options: DaangnRequestOptions): {
  query: string;
  variables: { input: Record<string, unknown> };
} {
  const tradeType = options.tradeType ?? 'sale';
  const tradeCode = tradeType === 'sale' ? 'SALE' : tradeType === 'jeonse' ? 'JEONSE' : 'MONTHLY_RENT';
  return {
    query: DAANGN_LISTINGS_QUERY,
    variables: {
      input: {
        regionId: options.regionId,
        page: options.page ?? 1,
        pageSize: options.pageSize ?? 30,
        tradeType: tradeCode,
        propertyTypes: ['APARTMENT', 'OFFICETEL', 'VILLA', 'HOUSE'],
      },
    },
  };
}

export interface DaangnNode {
  id?: string | number;
  listingId?: string | number;
  title?: string;
  description?: string | null;
  price?: string | number | null;
  deposit?: string | number | null;
  monthlyRent?: string | number | null;
  area?: string | number | null;
  dedicatedArea?: string | number | null;
  areaM2?: string | number | null;
  floor?: string | number | null;
  totalFloor?: string | number | null;
  createdAt?: string;
  updatedAt?: string;
  status?: string;
  state?: string;
  isDirectTrade?: boolean;
  directTrade?: boolean;
  complexName?: string | null;
  tradeType?: string;
  propertyType?: string;
  seller?: { nickname?: string; type?: string } | null;
  location?: { dongName?: string; dong?: string } | null;
  [key: string]: unknown;
}

export interface DaangnParseContext {
  target: LiveListingTarget;
  observedAt: string;
}

function pickNodes(payload: unknown): DaangnNode[] {
  const data = (payload as { data?: Record<string, unknown> } | null)?.data;
  if (!data) return [];
  const container = (data.realtyListings ?? data.listings ?? data.realtyListing) as
    | { edges?: Array<{ node?: DaangnNode }>; nodes?: DaangnNode[]; list?: DaangnNode[]; items?: DaangnNode[] }
    | DaangnNode[]
    | undefined;
  if (!container) return [];
  if (Array.isArray(container)) return container;
  if (Array.isArray(container.edges)) return container.edges.map((edge) => edge.node).filter((node): node is DaangnNode => Boolean(node));
  if (Array.isArray(container.nodes)) return container.nodes;
  if (Array.isArray(container.list)) return container.list;
  if (Array.isArray(container.items)) return container.items;
  return [];
}

function totalCountOf(payload: unknown): number {
  const data = (payload as { data?: Record<string, unknown> } | null)?.data;
  const container = data?.realtyListings as { totalCount?: number } | undefined;
  return typeof container?.totalCount === 'number' ? container.totalCount : 0;
}

function isRemoved(node: DaangnNode): boolean {
  const status = `${node.status ?? ''} ${node.state ?? ''}`.toUpperCase();
  return status.includes('DELETED') || status.includes('REMOVED') || status.includes('SOLD') || status.includes('CLOSED');
}

/** 숫자·문자열·"3/5"을 모두 받아 층을 뽑는다. */
function toFloor(value: string | number | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  const parsed = typeof value === 'number' ? value : Number(String(value).split('/')[0]);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

function toKrw(value: string | number | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number') return value > 0 ? Math.round(value) : null;
  return parseKoreanPrice(value);
}

/**
 * GraphQL 응답을 정규화한다. 필드가 비어 있는 매물은 이유와 함께 skipped에 남긴다.
 * 매매가(price)가 없는 전세·월세 매물은 보증금(deposit)을 기준 금액으로 쓴다.
 */
export function parseDaangnListings(payload: unknown, context: DaangnParseContext): {
  listings: LiveListing[];
  skipped: LiveListingSkip[];
  totalCount: number;
} {
  const nodes = pickNodes(payload);
  const listings: LiveListing[] = [];
  const skipped: LiveListingSkip[] = [];

  for (const node of nodes) {
    const externalId = node.id !== undefined ? String(node.id) : node.listingId !== undefined ? String(node.listingId) : '';
    if (!externalId) {
      skipped.push({ reason: 'missing_listing_id', raw: node });
      continue;
    }
    if (isRemoved(node)) {
      skipped.push({ reason: 'removed_listing', raw: node });
      continue;
    }

    const areaM2 = parseAreaM2(node.dedicatedArea ?? node.areaM2 ?? node.area);
    if (areaM2 === null) {
      skipped.push({ reason: 'missing_area', raw: node });
      continue;
    }

    const tradeType = normalizeTradeType(node.tradeType);
    const priceKrw = toKrw(node.price);
    const depositKrw = toKrw(node.deposit);
    const monthlyRentKrw = toKrw(node.monthlyRent);
    if (priceKrw === null && depositKrw === null) {
      skipped.push({ reason: 'missing_price', raw: node });
      continue;
    }

    const isDirect = node.isDirectTrade === true || node.directTrade === true || node.seller?.type === 'USER';
    const description = typeof node.description === 'string' ? node.description : null;
    const dong = node.location?.dongName ?? node.location?.dong ?? context.target.dong ?? '';

    listings.push(
      createLiveListing({
        sourceId: 'daangn_realestate',
        externalId,
        complexId: context.target.complexId ?? null,
        complexName: node.complexName ?? node.title ?? context.target.complexName ?? '동네 매물',
        lawdCd: context.target.lawdCd ?? '',
        legalDongCode: context.target.legalDongCode ?? null,
        dong,
        tradeType,
        propertyType: normalizePropertyType(node.propertyType),
        areaM2,
        floor: toFloor(node.floor),
        totalFloor: toFloor(node.totalFloor),
        priceKrw: tradeType === 'sale' ? priceKrw : null,
        depositKrw: tradeType === 'sale' ? null : depositKrw,
        monthlyRentKrw: tradeType === 'monthly' ? monthlyRentKrw : null,
        listedAt: normalizeDateString(node.createdAt) ?? undefined,
        confirmedAt: null,
        agentName: isDirect ? null : node.seller?.nickname ?? null,
        agentType: isDirect ? 'owner' : node.seller?.nickname ? 'realtor' : 'unknown',
        description,
        observedAt: context.observedAt,
      }),
    );
  }

  return { listings: dedupeListings(listings), skipped, totalCount: totalCountOf(payload) || nodes.length };
}

export const daangnRealestateAdapter: LiveListingAdapter = {
  sourceId: 'daangn_realestate',
  displayName: '당근 부동산 동네 매물',
  buildUrl(target, page) {
    return `${DAANGN_GRAPHQL_ENDPOINT}#page=${page}&region=${encodeURIComponent(target.targetId)}`;
  },
  async fetch(target, ctx): Promise<LiveListingFetchResult> {
    const now = ctx.now ?? (() => new Date());
    const observedAt = now().toISOString();
    const before = ctx.http.stats.retries;
    const pagesToRead = Math.max(1, Math.min(target.pages ?? 2, 10));
    const listings: LiveListing[] = [];
    const skipped: LiveListingSkip[] = [];
    let pages = 0;
    let blocked = false;
    let blockedReason: string | null = null;

    for (let page = 1; page <= pagesToRead; page += 1) {
      if (page > 1) await politePause(ctx);
      const body = JSON.stringify(buildDaangnRequestBody({ regionId: target.targetId, page, pageSize: 30 }));
      try {
        const response = await ctx.http.post(DAANGN_GRAPHQL_ENDPOINT, body, { accept: 'application/json' });
        pages += 1;
        const blockedSignal = detectBlocked(response.status, response.body);
        if (blockedSignal) {
          blocked = true;
          blockedReason = blockedSignal;
          break;
        }
        let payload: unknown = null;
        try {
          payload = JSON.parse(response.body);
        } catch {
          skipped.push({ reason: 'invalid_json' });
          break;
        }
        const parsed = parseDaangnListings(payload, { target, observedAt });
        listings.push(...parsed.listings);
        skipped.push(...parsed.skipped);
        if (parsed.listings.length === 0) break;
        if (parsed.listings.length < 30) break;
      } catch (error) {
        const status = error instanceof HttpError ? error.status : null;
        const message = status === 429 ? '요청 한도 초과(429)' : status === 403 ? '접근 거부(403)' : null;
        if (message) {
          blocked = true;
          blockedReason = message;
          break;
        }
        skipped.push({ reason: `http_error:${status ?? 'network'}` });
        break;
      }
    }

    return {
      sourceId: 'daangn_realestate',
      listings: dedupeListings(listings),
      target,
      pages,
      skipped,
      blocked,
      blockedReason,
      retries: ctx.http.stats.retries - before,
      asOf: observedAt,
    };
  },
};

export const DAANGN_SOURCE_ID = SOURCE_IDS.daangnRealestate;
