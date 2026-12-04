import { describe, expect, it } from 'vitest';
import { DAILY_BRIEF, DAILY_MARKDOWN, WEEKLY_REPORT, WEEKLY_MARKDOWN, reportText } from './daily';

describe('화면 데일리 데이터', () => {
  it('데모 호가 표본으로 아침 카드를 만든다', () => {
    expect(DAILY_BRIEF.cards.length).toBeGreaterThan(0);
    expect(DAILY_BRIEF.cards.length).toBeLessThanOrEqual(5);
    expect(DAILY_BRIEF.overview.listingsObserved).toBeGreaterThan(0);
    expect(DAILY_BRIEF.cards.map((card) => card.rank)).toEqual(DAILY_BRIEF.cards.map((_, index) => index + 1));
  });

  it('카드마다 두 축 점수와 앱 안에서 열리는 근거 링크가 있다', () => {
    for (const card of DAILY_BRIEF.cards) {
      expect(card.opportunity.total).toBeGreaterThanOrEqual(DAILY_BRIEF.gate.minOpportunity);
      expect(card.importance.total).toBeGreaterThanOrEqual(DAILY_BRIEF.gate.minImportance);
      expect(card.opportunity.items.length).toBeGreaterThan(0);
      const listingEvidence = card.evidence.find((row) => row.kind === 'listing');
      expect(listingEvidence).toBeTruthy();
      expect(listingEvidence!.url.startsWith('/#radar?listing=')).toBe(true);
      expect(listingEvidence!.url).toContain(encodeURIComponent(listingEvidence!.listingId!));
    }
  });

  it('카드에서 빠진 후보는 이유를 남기고 카드와 중복되지 않는다', () => {
    const cardIds = new Set(DAILY_BRIEF.cards.map((card) => card.clusterId));
    for (const row of DAILY_BRIEF.rejected) {
      expect(cardIds.has(row.clusterId)).toBe(false);
      expect(['opportunity', 'importance', 'overflow']).toContain(row.reason);
      expect(row.detail.length).toBeGreaterThan(10);
    }
  });

  it('마크다운 리포트에 고지·근거 링크·계산 방법이 들어간다', () => {
    expect(DAILY_MARKDOWN).toContain('**투자 권유가 아닙니다.**');
    expect(DAILY_MARKDOWN).toContain('#radar?listing=');
    expect(DAILY_MARKDOWN).toContain('## 계산 방법');
    expect(WEEKLY_MARKDOWN).toContain('# 부산 부동산 주간');
    expect(WEEKLY_MARKDOWN).toContain('## 구별 요약');
  });

  it('주간 리포트는 7일 창과 단지 재등장을 센다', () => {
    expect(WEEKLY_REPORT.windowHours).toBe(168);
    expect(WEEKLY_REPORT.weekStart < WEEKLY_REPORT.weekEnd).toBe(true);
    expect(WEEKLY_REPORT.byDistrict.length).toBeGreaterThan(0);
    expect(WEEKLY_REPORT.overview.listingsMoved).toBeGreaterThanOrEqual(DAILY_BRIEF.overview.listingsMoved);
    expect(WEEKLY_REPORT.topComplexes.every((row) => row.appearanceDays >= 1)).toBe(true);
  });

  it('저장용 텍스트는 기간에 맞는 파일 이름과 JSON을 준다', () => {
    const day = reportText('day');
    const week = reportText('week');
    expect(day.filename).toContain('busan-day-');
    expect(week.filename).toContain('busan-week-');
    const parsed = JSON.parse(day.json);
    expect(parsed.cards.length).toBe(DAILY_BRIEF.cards.length);
    expect(parsed.disclaimer).toContain('투자 권유가 아닙니다');
  });
});
