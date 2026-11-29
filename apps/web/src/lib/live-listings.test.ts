import { describe, expect, it } from 'vitest';
import { DEFAULT_LIVE_FILTER, LIVE_DISTRICTS, LIVE_RADAR_SET, liveResults } from './live-listings';

describe('화면 실시간 호가 데이터', () => {
  it('두 채널·여러 구의 호가를 만들고 점수와 인하율을 계산한다', () => {
    expect(LIVE_RADAR_SET.rows.length).toBeGreaterThanOrEqual(24);
    expect(LIVE_DISTRICTS.length).toBeGreaterThanOrEqual(5);
    expect(new Set(LIVE_RADAR_SET.rows.map((row) => row.sourceId))).toEqual(
      new Set(['naver_land', 'daangn_realestate']),
    );
    expect(LIVE_RADAR_SET.rows.some((row) => row.cutPct !== null && row.cutPct < 0)).toBe(true);
    expect(LIVE_RADAR_SET.rows.every((row) => row.liveScore >= 0 && row.liveScore <= 100)).toBe(true);
    expect(LIVE_RADAR_SET.rows.every((row) => row.priceHistory.length >= 1)).toBe(true);
    expect(LIVE_RADAR_SET.universe.asOfMonth).toBe('2026-09');
  });

  it('기본 결과는 요약과 같은 건수를 낸다', () => {
    const { rows, summary } = liveResults(DEFAULT_LIVE_FILTER);
    expect(summary.count).toBe(rows.length);
    expect(summary.maxCutPct).toBeLessThan(0);
    expect(summary.bySource.naver_land).toBeGreaterThan(0);
    expect(summary.bySource.daangn_realestate).toBeGreaterThan(0);
  });

  it('구·평형·채널·인하 조건으로 좁힌다', () => {
    const district = LIVE_DISTRICTS[0]!;
    const byDistrict = liveResults({ ...DEFAULT_LIVE_FILTER, lawdCds: [district.lawdCd] });
    expect(byDistrict.rows.length).toBeGreaterThan(0);
    expect(byDistrict.rows.every((row) => row.lawdCd === district.lawdCd)).toBe(true);

    const byBand = liveResults({ ...DEFAULT_LIVE_FILTER, areaBand: '60to85' });
    expect(byBand.rows.every((row) => row.areaBand === '60to85')).toBe(true);

    const byChannel = liveResults({ ...DEFAULT_LIVE_FILTER, sourceIds: ['daangn_realestate'] });
    expect(byChannel.rows.length).toBeGreaterThan(0);
    expect(byChannel.rows.every((row) => row.sourceId === 'daangn_realestate')).toBe(true);

    const cut = liveResults({ ...DEFAULT_LIVE_FILTER, minCutPct: 3 });
    expect(cut.rows.length).toBeGreaterThan(0);
    expect(cut.rows.every((row) => row.cutPct !== null && row.cutPct <= -3)).toBe(true);
    expect(cut.rows.length).toBeLessThanOrEqual(LIVE_RADAR_SET.rows.length);
  });

  it('시세 대비 할인 조건은 기준 시세가 있는 매물만 남긴다', () => {
    const deep = liveResults({ ...DEFAULT_LIVE_FILTER, minDiscountPct: 5 });
    expect(deep.rows.length).toBeGreaterThan(0);
    expect(deep.rows.every((row) => row.discountPct !== null && row.discountPct <= -5)).toBe(true);
    expect(deep.rows.every((row) => row.medianPriceKrw !== null)).toBe(true);
  });
});
