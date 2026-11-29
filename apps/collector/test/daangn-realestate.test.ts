import { describe, expect, it } from 'vitest';
import { HttpClient } from '../src/http';
import { createLiveFixtureTransport } from '../src/fixtures/live-transport';
import { sampleDaangnResponse } from '../src/fixtures/daangn-samples';
import {
  buildDaangnRequestBody,
  daangnRealestateAdapter,
  parseDaangnListings,
} from '../src/sources/daangn-realestate';
import { jitterDelay, parseKoreanPrice, parseFloorInfo, normalizeDateString } from '../src/sources/live';
import type { LiveListingTarget } from '../src/sources/live';

const TARGET: LiveListingTarget = {
  sourceId: 'daangn_realestate',
  targetId: '1168',
  lawdCd: '26290',
  legalDongCode: '2629010600',
  dong: '대연동',
  pages: 1,
};

const OBSERVED_AT = '2026-11-29T09:00:00.000Z';

function context(fetchImpl: typeof fetch) {
  return {
    http: new HttpClient({
      fetchImpl,
      sleep: async () => {},
      retry: { maxAttempts: 3, baseDelayMs: 0, maxDelayMs: 0, jitterRatio: 0 },
    }),
    now: () => new Date(OBSERVED_AT),
  };
}

describe('당근 부동산 매물 어댑터', () => {
  it('동네·페이지·거래유형을 GraphQL 변수로 만든다', () => {
    const body = buildDaangnRequestBody({ regionId: '1168', page: 2, tradeType: 'jeonse' });
    expect(body.variables.input).toMatchObject({
      regionId: '1168',
      page: 2,
      pageSize: 30,
      tradeType: 'JEONSE',
    });
    expect(body.query).toContain('realtyListings');
  });

  it('응답을 정규화하고 거래 완료된 매물은 건너뛴다', () => {
    const parsed = parseDaangnListings(sampleDaangnResponse('1168'), { target: TARGET, observedAt: OBSERVED_AT });
    expect(parsed.listings).toHaveLength(4);
    expect(parsed.skipped.map((row) => row.reason)).toContain('removed_listing');

    const first = parsed.listings.find((row) => row.externalId === 'dr-88213');
    expect(first).toMatchObject({
      sourceId: 'daangn_realestate',
      listingId: 'daangn_realestate:dr-88213',
      complexName: '대연동 오피스텔',
      lawdCd: '26290',
      dong: '대연동',
      tradeType: 'sale',
      propertyType: 'officetel',
      areaM2: 39.6,
      floor: 7,
      totalFloor: 15,
      priceKrw: 168_000_000,
      agentType: 'owner',
      agentName: null,
      listedAt: '2026-11-24',
      confirmedAt: null,
    });
    expect(first?.urgent).toBe(true);
  });

  it('전세 매물은 보증금을 기준 금액으로 쓰고 소유주 닉네임을 값에 넣지 않는다', () => {
    const parsed = parseDaangnListings(sampleDaangnResponse('1168'), { target: TARGET, observedAt: OBSERVED_AT });
    const jeonse = parsed.listings.find((row) => row.externalId === 'dr-88215');
    expect(jeonse?.tradeType).toBe('jeonse');
    expect(jeonse?.priceKrw).toBeNull();
    expect(jeonse?.depositKrw).toBe(210_000_000);
    expect(jeonse?.agentType).toBe('realtor');
    expect(jeonse?.agentName).toBe('대연공인중개');
  });

  it('fixture 응답으로 어댑터 전체 경로를 돈다', async () => {
    const transport = createLiveFixtureTransport();
    const result = await daangnRealestateAdapter.fetch(TARGET, context(transport.fetch));
    expect(result.listings).toHaveLength(4);
    expect(result.pages).toBe(1);
    expect(result.blocked).toBe(false);
    expect(result.asOf).toBe(OBSERVED_AT);
    expect(transport.calls[0]?.method).toBe('POST');
    expect(transport.calls[0]?.source).toBe('daangn_realestate');
  });

  it('429가 계속되면 예외 대신 차단으로 끝낸다', async () => {
    const blockedFetch: typeof fetch = async () => new Response('{}', { status: 429 });
    const result = await daangnRealestateAdapter.fetch(TARGET, context(blockedFetch));
    expect(result.blocked).toBe(true);
    expect(result.blockedReason).toContain('429');
    expect(result.listings).toHaveLength(0);
  });

  it('알 수 없는 동네는 빈 목록으로 끝난다(오류 아님)', async () => {
    const transport = createLiveFixtureTransport();
    const result = await daangnRealestateAdapter.fetch({ ...TARGET, targetId: '9999' }, context(transport.fetch));
    expect(result.listings).toHaveLength(0);
    expect(result.blocked).toBe(false);
  });
});

describe('호가 파싱 유틸', () => {
  it('만원·억 단위 표기를 원으로 바꾼다', () => {
    expect(parseKoreanPrice('12억 8,500')).toBe(1_285_000_000);
    expect(parseKoreanPrice('8억')).toBe(800_000_000);
    expect(parseKoreanPrice('4,500')).toBe(45_000_000);
    expect(parseKoreanPrice('1억2,000만')).toBe(120_000_000);
    expect(parseKoreanPrice('128,500만원')).toBe(1_285_000_000);
    expect(parseKoreanPrice(168_000_000)).toBe(168_000_000);
    expect(parseKoreanPrice('1,285,000,000')).toBe(1_285_000_000);
    expect(parseKoreanPrice(null)).toBeNull();
    expect(parseKoreanPrice('0')).toBeNull();
  });

  it('층 표기에서 층·총층을 나눈다', () => {
    expect(parseFloorInfo('12/25')).toEqual({ floor: 12, totalFloor: 25 });
    expect(parseFloorInfo('고/25')).toEqual({ floor: null, totalFloor: 25 });
    expect(parseFloorInfo(null)).toEqual({ floor: null, totalFloor: null });
  });

  it('날짜 표기를 YYYY-MM-DD로 맞춘다', () => {
    expect(normalizeDateString('2026.11.27.')).toBe('2026-11-27');
    expect(normalizeDateString('2026-1-5')).toBe('2026-01-05');
    expect(normalizeDateString('2026-11-29T09:00:00.000Z')).toBe('2026-11-29');
    expect(normalizeDateString('')).toBeNull();
  });

  it('지터는 기준 간격의 0~50%를 더한다', () => {
    expect(jitterDelay(0)).toBe(0);
    expect(jitterDelay(100, () => 0)).toBe(100);
    expect(jitterDelay(100, () => 0.5)).toBe(125);
    expect(jitterDelay(1_000, () => 0.999)).toBe(1_500);
  });
});
