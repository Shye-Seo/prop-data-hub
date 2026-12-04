import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildServer } from '../src/server';
import { MemoryStore } from '../src/store/memory-store';

describe('데일리 API', () => {
  let server: FastifyInstance;

  beforeAll(async () => {
    server = await buildServer({ store: new MemoryStore(), corsOrigin: '*' });
    await server.ready();
  });

  afterAll(async () => {
    await server.close();
  });

  it('브리핑을 카드·요약·게이트·고지와 함께 돌려준다', async () => {
    const response = await server.inject({ method: 'GET', url: '/api/v1/daily/brief' });
    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(body.windowHours).toBe(72);
    expect(body.scopeLabel).toContain('부산');
    expect(body.cards.length).toBeLessThanOrEqual(5);
    expect(body.gate.minOpportunity).toBe(30);
    expect(body.gate.minImportance).toBe(30);
    expect(body.disclaimer).toContain('투자 권유가 아닙니다');
    expect(body.note).toContain('실거래가');
    expect(body.scoreWeights.opportunity.maxPoints).toBe(100);
    expect(body.universe.listings).toBeGreaterThan(0);

    for (const card of body.cards) {
      expect(card.headline.length).toBeGreaterThan(10);
      expect(card.opportunity.total).toBeGreaterThanOrEqual(30);
      expect(card.importance.total).toBeGreaterThanOrEqual(30);
      expect(card.evidence.some((row: { kind: string; url: string }) => row.kind === 'listing' && row.url.includes('#radar?listing='))).toBe(true);
      expect(card.caveats[0]).toContain('실거래가가 아닙니다');
    }

    // 통과하지 못한 후보는 이유와 함께 남는다(카드가 5장이면 넘친 후보가 있을 수 있다).
    for (const row of body.rejected) {
      expect(['opportunity', 'importance', 'overflow']).toContain(row.reason);
      expect(row.detail.length).toBeGreaterThan(5);
    }
  });

  it('구 필터와 창·게이트를 쿼리로 조절한다', async () => {
    const response = await server.inject({
      method: 'GET',
      url: '/api/v1/daily/brief?lawdCds=26290&windowHours=24&top=2&minOpportunity=10&minImportance=10',
    });
    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.windowHours).toBe(24);
    expect(body.lawdCds).toEqual(['26290']);
    expect(body.scopeLabel).toBe('1개 구·군');
    expect(body.cards.length).toBeLessThanOrEqual(2);
    for (const card of body.cards) expect(card.sigungu).toBe('남구');
  });

  it('markdown 형식은 발행용 텍스트를 그대로 돌려준다', async () => {
    const response = await server.inject({ method: 'GET', url: '/api/v1/daily/report?format=markdown' });
    expect(response.statusCode).toBe(200);
    expect(response.headers['content-type']).toContain('text/markdown');
    expect(response.body).toContain('# 부산 부동산 데일리');
    expect(response.body).toContain('**투자 권유가 아닙니다.**');
    expect(response.body).toContain('## 계산 방법');
  });

  it('주간 리포트는 7일 창과 구별 요약을 담는다', async () => {
    const response = await server.inject({ method: 'GET', url: '/api/v1/daily/report?period=week' });
    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.windowHours).toBe(168);
    expect(body.weekStart).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(Array.isArray(body.byDistrict)).toBe(true);
    expect(Array.isArray(body.topComplexes)).toBe(true);
    expect(body.definition).toContain('7일');
    expect(JSON.parse(body.json).weekEnd).toBe(body.weekEnd);

    const markdown = await server.inject({ method: 'GET', url: '/api/v1/daily/report?period=week&format=markdown' });
    expect(markdown.statusCode).toBe(200);
    expect(markdown.body).toContain('# 부산 부동산 주간');
  });

  it('점수·게이트 정의를 조회할 수 있다', async () => {
    const response = await server.inject({ method: 'GET', url: '/api/v1/daily/method' });
    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.windowHours).toEqual({ day: 72, week: 168 });
    expect(body.signalLabels.price_cut).toBe('호가 인하');
    expect(body.scoreWeights.importance.description).toContain('구 확산');
  });

  it('잘못된 쿼리는 400으로 거절한다', async () => {
    const badLawd = await server.inject({ method: 'GET', url: '/api/v1/daily/brief?lawdCds=2629' });
    expect(badLawd.statusCode).toBe(400);
    const badWindow = await server.inject({ method: 'GET', url: '/api/v1/daily/brief?windowHours=1' });
    expect(badWindow.statusCode).toBe(400);
    const badFormat = await server.inject({ method: 'GET', url: '/api/v1/daily/report?format=pdf' });
    expect(badFormat.statusCode).toBe(400);
  });
});
