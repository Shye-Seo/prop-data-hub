import { SOURCE_IDS, createLiveListing, type LiveListing } from '@prop/shared';
import { HttpError } from '../http';
import {
  detectBlocked,
  dedupeListings,
  normalizeDateString,
  normalizePropertyType,
  normalizeTradeType,
  parseAreaM2,
  parseFloorInfo,
  parseKoreanPrice,
  politePause,
  type LiveListingAdapter,
  type LiveListingFetchContext,
  type LiveListingFetchResult,
  type LiveListingSkip,
  type LiveListingTarget,
} from './live';

/**
 * 네이버 부동산 단지별 매물 어댑터.
 *
 * 사이트가 쓰는 조회 경로(new.land.naver.com/api)를 그대로 쓴다. 공개 API가 아니므로
 * 응답 필드가 예고 없이 바뀔 수 있고, 호출이 잦으면 429·CAPTCHA로 막힌다.
 * 그래서 여기서는 (1) 단지 단위로만 조회하고 (2) 페이지 사이에 지터를 넣고
 * (3) 차단 응답이 오면 부분 결과만 남기고 그 실행을 끝낸다.
 * 우회(프록시·캡차 해결)는 하지 않는다.
 */

export const NAVER_ARTICLE_ENDPOINT = 'https://new.land.naver.com/api/articles/complex';

/** 네이버 거래유형 코드. 매매 A1, 전세 B1, 월세 B2. */
const TRADE_TYPE_CODE: Record<'sale' | 'jeonse' | 'monthly', string> = {
  sale: 'A1',
  jeonse: 'B1',
  monthly: 'B2',
};

export interface NaverParsedArticle {
  articleNo?: string | number;
  articleName?: string;
  complexNo?: string | number;
  complexName?: string;
  dealOrWarrantPrc?: string | number;
  warrantPrc?: string | number;
  dealPrice?: string | number;
  area1?: string | number;
  area2?: string | number;
  floorInfo?: string;
  articleConfirmYmd?: string;
  articleRegistrationDate?: string;
  realtorName?: string;
  cpName?: string;
  articleFeatureDesc?: string;
  tradeTypeName?: string;
  realEstateTypeName?: string;
  priceChangeYn?: string;
  [key: string]: unknown;
}

export interface NaverParseContext {
  target: LiveListingTarget;
  observedAt: string;
  /** 단지명이 응답에 없을 때 쓸 이름. */
  fallbackComplexName?: string;
}

/**
 * 조회 URL. page 외에도 사이트가 요구하는 필터 파라미터를 그대로 넣는다.
 * 값이 비어 있으면 사이트가 기본값으로 처리한다.
 */
export function buildNaverArticleUrl(target: LiveListingTarget, page = 1, tradeType: 'sale' | 'jeonse' | 'monthly' = 'sale'): string {
  const params = new URLSearchParams({
    realEstateType: 'APT:OPST:VL:DDDH',
    tradeType: TRADE_TYPE_CODE[tradeType],
    tag: ':',
    rentPriceMin: '0',
    rentPriceMax: '900000000',
    priceMin: '0',
    priceMax: '900000000',
    areaMin: '0',
    areaMax: '900000000',
    showArticle: 'false',
    sameAddressGroup: 'false',
    priceType: 'RETAIL',
    page: String(page),
    complexNo: target.targetId,
    type: 'list',
  });
  return `${NAVER_ARTICLE_ENDPOINT}/${encodeURIComponent(target.targetId)}?${params.toString()}`;
}

/**
 * 응답 articleList를 정규화한다.
 *
 * 호가는 `dealOrWarrantPrc`(매매 "12억 8,500", 전세 "4억 2,000") 문자열이 기본이고,
 * 일부 응답은 `dealPrice`(만원 단위 숫자)를 준다. 둘 중 읽히는 값을 쓴다.
 * 매물 설명에 '직거래'가 있으면 소유주 매물로 본다(중개 매물에는 붙지 않는 표현이다).
 */
export function parseNaverArticles(payload: unknown, context: NaverParseContext): {
  listings: LiveListing[];
  skipped: LiveListingSkip[];
  totalCount: number;
} {
  const body = payload as { articleList?: unknown; articleCount?: unknown } | null;
  const list = Array.isArray(body?.articleList) ? (body!.articleList as NaverParsedArticle[]) : [];
  const listings: LiveListing[] = [];
  const skipped: LiveListingSkip[] = [];

  for (const article of list) {
    const externalId = article.articleNo !== undefined ? String(article.articleNo) : '';
    if (!externalId) {
      skipped.push({ reason: 'missing_article_no', raw: article });
      continue;
    }

    const areaM2 = parseAreaM2(article.area2 ?? article.area1);
    if (areaM2 === null) {
      skipped.push({ reason: 'missing_area', raw: article });
      continue;
    }

    const tradeType = normalizeTradeType(article.tradeTypeName);
    const isRent = tradeType !== 'sale';
    const rawPrice = isRent ? (article.warrantPrc ?? article.dealOrWarrantPrc) : (article.dealPrice ?? article.dealOrWarrantPrc);
    const priceKrw = parseKoreanPrice(rawPrice);
    if (priceKrw === null) {
      skipped.push({ reason: 'missing_price', raw: article });
      continue;
    }

    const floor = parseFloorInfo(article.floorInfo);
    const description = typeof article.articleFeatureDesc === 'string' ? article.articleFeatureDesc : null;
    const isDirect = description ? /직거래/.test(description) : false;
    const agentName = typeof article.realtorName === 'string' ? article.realtorName : typeof article.cpName === 'string' ? article.cpName : null;

    const rawComplexName =
      (typeof article.complexName === 'string' && article.complexName) ||
      context.fallbackComplexName ||
      (typeof article.articleName === 'string' ? article.articleName.replace(/\s*\d+(\.\d+)?㎡?.*$/, '') : '') ||
      context.target.complexName ||
      '이름 미상 단지';

    listings.push(
      createLiveListing({
        sourceId: 'naver_land',
        externalId,
        complexId: context.target.complexId ?? null,
        complexName: rawComplexName,
        lawdCd: context.target.lawdCd ?? '',
        legalDongCode: context.target.legalDongCode ?? null,
        dong: context.target.dong ?? '',
        tradeType,
        propertyType: normalizePropertyType(article.realEstateTypeName),
        areaM2,
        floor: floor.floor,
        totalFloor: floor.totalFloor,
        priceKrw: isRent ? null : priceKrw,
        depositKrw: isRent ? priceKrw : null,
        monthlyRentKrw: null,
        listedAt: normalizeDateString(article.articleRegistrationDate) ?? normalizeDateString(article.articleConfirmYmd) ?? undefined,
        confirmedAt: normalizeDateString(article.articleConfirmYmd),
        agentName: isDirect ? null : agentName,
        agentType: isDirect ? 'owner' : agentName ? 'realtor' : 'unknown',
        description,
        observedAt: context.observedAt,
      }),
    );
  }

  return {
    listings: dedupeListings(listings),
    skipped,
    totalCount: typeof body?.articleCount === 'number' ? body.articleCount : list.length,
  };
}

async function fetchPage(
  target: LiveListingTarget,
  page: number,
  ctx: LiveListingFetchContext,
  observedAt: string,
): Promise<{ result: ReturnType<typeof parseNaverArticles>; blocked: string | null; status: number | null; url: string }> {
  const url = buildNaverArticleUrl(target, page);
  try {
    const response = await ctx.http.get(url);
    const blocked = detectBlocked(response.status, response.body);
    if (blocked) return { result: { listings: [], skipped: [], totalCount: 0 }, blocked, status: response.status, url };
    let payload: unknown = null;
    try {
      payload = JSON.parse(response.body);
    } catch {
      return {
        result: { listings: [], skipped: [{ reason: 'invalid_json' }], totalCount: 0 },
        blocked: null,
        status: response.status,
        url,
      };
    }
    return {
      result: parseNaverArticles(payload, { target, observedAt, fallbackComplexName: target.complexName ?? undefined }),
      blocked: null,
      status: response.status,
      url,
    };
  } catch (error) {
    const status = error instanceof HttpError ? error.status : null;
    // 429·403은 재시도해도 같은 응답이 오는 경우가 많다. 다음 주기로 미룬다.
    const blocked = status === 429 ? '요청 한도 초과(429)' : status === 403 ? '접근 거부(403)' : null;
    return {
      result: { listings: [], skipped: [{ reason: `http_error:${status ?? 'network'}` }], totalCount: 0 },
      blocked,
      status,
      url,
    };
  }
}

export const naverLandAdapter: LiveListingAdapter = {
  sourceId: 'naver_land',
  displayName: '네이버 부동산 단지 매물',
  buildUrl(target, page) {
    return buildNaverArticleUrl(target, page);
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
      const { result, blocked: pageBlocked } = await fetchPage(target, page, ctx, observedAt);
      pages += 1;
      listings.push(...result.listings);
      skipped.push(...result.skipped);
      if (pageBlocked) {
        blocked = true;
        blockedReason = pageBlocked;
        break;
      }
      if (result.listings.length === 0) break;
      // 페이지 크기를 응답이 알려주지 않으므로 30건 미만이면 마지막 페이지로 본다.
      if (result.listings.length < 30) break;
    }

    return {
      sourceId: 'naver_land',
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

export const NAVER_LAND_SOURCE_ID = SOURCE_IDS.naverLand;
