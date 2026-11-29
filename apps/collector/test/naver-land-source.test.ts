import { describe, expect, it } from 'vitest';
import { HttpClient } from '../src/http';
import { createLiveFixtureTransport } from '../src/fixtures/live-transport';
import { sampleNaverArticles } from '../src/fixtures/naver-land-samples';
import {
  buildNaverArticleUrl,
  naverLandAdapter,
  parseNaverArticles,
} from '../src/sources/naver-land';
import type { LiveListingTarget } from '../src/sources/live';

const TARGET: LiveListingTarget = {
  sourceId: 'naver_land',
  targetId: '111601',
  lawdCd: '26290',
  legalDongCode: '2629010900',
  dong: '문현동',
  complexId: 'MOLIT-26290-001',
  complexName: '문현베스티움',
  pages: 1,
};

const OBSERVED_AT = '2026-11-29T09:00:00.000Z';

function context(fetchImpl: typeof fetch, overrides: Partial<ConstructorParameters<typeof HttpClient>[0]> = {}) {
  return {
    http: new HttpClient({ fetchImpl, sleep: async () => {}, retry: { maxAttempts: 3, baseDelayMs: 0, maxDelayMs: 0, jitterRatio: 0 }, ...overrides }),
    now: () => new Date(OBSERVED_AT),
  };
}

describe('네이버 부동산 매물 어댑터', () => {
  it('단지번호·페이지 파라미터로 조회 URL을 만든다', () => {
    const url = new URL(buildNaverArticleUrl(TARGET, 2));
    expect(url.origin).toBe('https://new.land.naver.com');
    expect(url.pathname).toBe('/api/articles/complex/111601');
    expect(url.searchParams.get('page')).toBe('2');
    expect(url.searchParams.get('tradeType')).toBe('A1');
    expect(url.searchParams.get('complexNo')).toBe('111601');
  });

  it('응답을 정규화하고 면적·가격이 없는 매물은 건너뛴다', () => {
    const parsed = parseNaverArticles(sampleNaverArticles('111601'), {
      target: TARGET,
      observedAt: OBSERVED_AT,
      fallbackComplexName: '문현베스티움',
    });

    // 표본 7건 중 면적이 0인 상가 1건은 건너뛴다.
    expect(parsed.listings).toHaveLength(6);
    expect(parsed.skipped.map((row) => row.reason)).toContain('missing_area');

    const sale = parsed.listings.find((row) => row.externalId === '2612345678');
    expect(sale).toMatchObject({
      sourceId: 'naver_land',
      listingId: 'naver_land:2612345678',
      complexId: 'MOLIT-26290-001',
      complexName: '문현베스티움',
      lawdCd: '26290',
      dong: '문현동',
      tradeType: 'sale',
      propertyType: 'apartment',
      areaM2: 84.98,
      floor: 12,
      totalFloor: 29,
      priceKrw: 1_285_000_000,
      depositKrw: null,
      agentName: '문현공인중개사',
      agentType: 'realtor',
      confirmedAt: '2026-11-27',
      listedAt: '2026-11-21',
    });
    expect(sale?.urgent).toBe(true);
    expect(sale?.priceHistory).toHaveLength(1);
    expect(sale?.lastSeenAt).toBe(OBSERVED_AT);
    expect(sale?.pricePerPyeong).toBe(Math.round(1_285_000_000 / (84.98 / 3.305785)));
  });

  it('전세 매물은 보증금으로, 직거래 표기는 소유주 매물로 읽는다', () => {
    const parsed = parseNaverArticles(sampleNaverArticles('111601'), { target: TARGET, observedAt: OBSERVED_AT });
    const jeonse = parsed.listings.find((row) => row.externalId === '2612345682');
    expect(jeonse?.tradeType).toBe('jeonse');
    expect(jeonse?.priceKrw).toBeNull();
    expect(jeonse?.depositKrw).toBe(420_000_000);

    const direct = parsed.listings.find((row) => row.externalId === '2612345683');
    expect(direct?.agentType).toBe('owner');
    expect(direct?.agentName).toBeNull();
    expect(direct?.urgent).toBe(true);
  });

  it('fixture 응답으로 어댑터 전체 경로를 돈다', async () => {
    const transport = createLiveFixtureTransport();
    const result = await naverLandAdapter.fetch(TARGET, context(transport.fetch));
    expect(result.listings).toHaveLength(6);
    expect(result.pages).toBe(1);
    expect(result.blocked).toBe(false);
    expect(result.blockedReason).toBeNull();
    expect(result.retries).toBe(0);
    expect(result.asOf).toBe(OBSERVED_AT);
    expect(transport.calls.every((call) => call.source === 'naver_land')).toBe(true);
  });

  it('429는 HTTP 재시도로 넘기고, 끝까지 막히면 부분 결과로 중단한다', async () => {
    const retryTransport = createLiveFixtureTransport({ blockOnce: 'naver_land' });
    const retried = await naverLandAdapter.fetch(TARGET, context(retryTransport.fetch));
    expect(retried.blocked).toBe(false);
    expect(retried.retries).toBe(1);
    expect(retried.listings).toHaveLength(6);

    const blockedFetch: typeof fetch = async () => new Response('{}', { status: 429 });
    const blocked = await naverLandAdapter.fetch(TARGET, context(blockedFetch));
    expect(blocked.blocked).toBe(true);
    expect(blocked.blockedReason).toContain('429');
    expect(blocked.listings).toHaveLength(0);
    expect(blocked.skipped.some((row) => row.reason.includes('http_error'))).toBe(true);
  });

  it('CAPTCHA 본문은 차단으로 판정한다', async () => {
    const transport = createLiveFixtureTransport({ captcha: true });
    const result = await naverLandAdapter.fetch(TARGET, context(transport.fetch));
    expect(result.blocked).toBe(true);
    expect(result.blockedReason).toBe('CAPTCHA 응답');
  });
});
