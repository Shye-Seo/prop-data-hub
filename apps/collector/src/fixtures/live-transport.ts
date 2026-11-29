import { sampleDaangnResponse } from './daangn-samples';
import { sampleNaverArticles } from './naver-land-samples';

export interface LiveFixtureTransportOptions {
  /** 첫 호출을 429로 실패시킬 채널. 재시도·중단 경로를 재현한다. */
  blockOnce?: 'naver_land' | 'daangn_realestate' | null;
  /** 200 응답이지만 본문이 CAPTCHA 안내인 경우. */
  captcha?: boolean;
  /** 네이버 단지번호별 빈 응답(등록되지 않은 단지) 재현. */
  emptyComplexNos?: string[];
}

export interface LiveFixtureTransport {
  fetch: typeof fetch;
  calls: Array<{ source: 'naver_land' | 'daangn_realestate'; url: string; method: string; page: number }>;
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8' } });
}

function html(body: string, status = 200): Response {
  return new Response(body, { status, headers: { 'content-type': 'text/html; charset=utf-8' } });
}

/**
 * 실제 사이트를 부르지 않고 어댑터 전체 경로(URL 구성 → 정규화 → 차단 판정)를 돌리는 응답기.
 * 키·쿠키 없이도 수집 CLI가 같은 코드 경로를 지나게 하는 것이 목적이다.
 */
export function createLiveFixtureTransport(options: LiveFixtureTransportOptions = {}): LiveFixtureTransport {
  const calls: LiveFixtureTransport['calls'] = [];
  let blocked = false;

  const fetchImpl: typeof fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const method = init?.method ?? 'GET';
    const parsed = new URL(url);
    const isNaver = parsed.hostname === 'new.land.naver.com';
    const isDaangn = parsed.hostname === 'realty.daangn.com';
    const source = isNaver ? 'naver_land' : 'daangn_realestate';

    if (!isNaver && !isDaangn) {
      return html('not found', 404);
    }

    if (options.blockOnce === source && !blocked) {
      blocked = true;
      calls.push({ source, url, method, page: Number(parsed.searchParams.get('page') ?? 1) });
      return json({ error: 'too_many_requests' }, 429);
    }

    if (isNaver) {
      const complexNo = decodeURIComponent(parsed.pathname.split('/').pop() ?? '');
      const page = Number(parsed.searchParams.get('page') ?? 1);
      calls.push({ source, url, method, page });
      if (options.captcha) {
        return html('<html><body>자동입력 방지 CAPTCHA</body></html>');
      }
      if ((options.emptyComplexNos ?? []).includes(complexNo)) {
        return json({ articleList: [], articleCount: 0, page });
      }
      return json(sampleNaverArticles(complexNo, page));
    }

    let body: { variables?: { input?: { regionId?: string; page?: number } } } = {};
    try {
      body = JSON.parse(String(init?.body ?? '{}'));
    } catch {
      body = {};
    }
    const regionId = body.variables?.input?.regionId ?? '';
    const page = body.variables?.input?.page ?? 1;
    calls.push({ source, url, method, page });
    if (options.captcha) {
      return html('<html><body>비정상적인 접근이 감지되었습니다.</body></html>');
    }
    return json(sampleDaangnResponse(String(regionId), page));
  };

  return { fetch: fetchImpl, calls };
}
