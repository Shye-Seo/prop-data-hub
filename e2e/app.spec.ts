import { expect, test, type Page } from '@playwright/test';

interface TrackedEvent {
  eventId: string;
  name: string;
  props: Record<string, unknown>;
  sessionId: string;
}

async function events(page: Page): Promise<TrackedEvent[]> {
  return page.evaluate(() => (window as unknown as { __propAnalytics?: { getEvents: () => TrackedEvent[] } }).__propAnalytics?.getEvents() ?? []);
}

async function waitForEvent(page: Page, name: string, predicate?: (event: TrackedEvent) => boolean) {
  await expect
    .poll(async () => {
      const list = await events(page);
      return list.filter((event) => event.name === name && (!predicate || predicate(event))).length;
    }, { timeout: 8_000 })
    .toBeGreaterThan(0);
}

async function openApp(page: Page) {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: '시장 개요' })).toBeVisible();
}

async function navigateTo(page: Page, label: RegExp) {
  await page.locator('aside').getByRole('button', { name: label }).click();
}

/** 운영용 화면은 메뉴에 걸려 있지 않다. 주소로 직접 연다. */
async function openOperatorRoute(page: Page, hash: string) {
  await page.goto(`/#${hash}`);
}

test.beforeEach(async ({ page }) => {
  await openApp(page);
});

test('개요 화면이 KPI·차트·지표 기준일을 렌더링한다', async ({ page }) => {
  await expect(page.getByText('관측 거래').first()).toBeVisible();
  await expect(page.getByText('최근월 중위 매매가')).toBeVisible();
  await expect(page.getByRole('img', { name: /지역별 중위 매매가/ })).toBeVisible();
  await expect(page.getByText('최근 갱신 현황')).toBeVisible();
  await expect(page.getByText('한국은행 월간 지표', { exact: false }).first()).toBeVisible();

  // 차트에는 지역 3개의 선이 그려진다.
  const polylines = page.locator('svg[aria-label*="지역별 중위 매매가"] polyline');
  expect(await polylines.count()).toBeGreaterThanOrEqual(3);

  const list = await events(page);
  expect(list.some((event) => event.name === 'page_view' && event.props.route === '/overview')).toBeTruthy();
});

test('지역 필터를 바꾸면 화면과 region_filter_change 이벤트가 함께 바뀐다', async ({ page }) => {
  await page.getByRole('button', { name: '남구 대연동' }).click();
  await expect(page.getByText('대연동 중위 매매가 추이')).toBeVisible();
  await waitForEvent(page, 'region_filter_change', (event) => event.props.dong === '대연동');
  const filtered = (await events(page)).filter((event) => event.name === 'region_filter_change');
  expect(filtered.at(-1)?.props.lawdCd).toBe('26290');
  expect(Number(filtered.at(-1)?.props.resultCount)).toBeGreaterThan(0);
});

test('실거래 탐색에서 단지·면적 필터와 CSV 저장이 동작한다', async ({ page }) => {
  await navigateTo(page, /실거래 탐색/);
  await expect(page.getByRole('heading', { name: '실거래 탐색' })).toBeVisible();

  await page.getByLabel('단지 선택').selectOption({ label: '문현베스티움' });
  await page.getByRole('button', { name: /60~85㎡/ }).click();
  await expect.poll(async () => page.locator('[data-testid="transaction-table"] tbody tr').count()).toBeGreaterThan(0);

  const rows = page.locator('[data-testid="transaction-table"] tbody tr');
  const count = await rows.count();
  for (let index = 0; index < Math.min(count, 5); index += 1) {
    await expect(rows.nth(index)).toContainText('문현베스티움');
  }
  // 전용면적은 ㎡와 평을 함께 보여준다(84.98㎡ (25.7평)).
  await expect(rows.first()).toContainText(/㎡ \(\d+(\.\d+)?평\)/);

  await waitForEvent(page, 'region_filter_change', (event) => event.props.complexId === 'MOLIT-26290-001');

  const downloadPromise = page.waitForEvent('download');
  await page.getByTestId('export-csv').click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/prop-data-hub-transactions-\d{4}-\d{2}-\d{2}\.csv/);
  await waitForEvent(page, 'funnel_step_complete', (event) => event.props.step === 'report_export');
  await expect(page.getByRole('status')).toContainText('CSV로 저장');
});

test('단지 비교에서 3개까지 추가되고 평당가 차트가 갱신된다', async ({ page }) => {
  await navigateTo(page, /단지 비교/);
  await expect(page.getByRole('heading', { name: '단지 비교' })).toBeVisible();

  const chartPolylines = page.locator('svg[aria-label*="평당가 추이 비교"] polyline');
  expect(await chartPolylines.count()).toBe(2);

  await page.getByLabel('문현경동리인 비교에 추가').check();
  await expect.poll(async () => chartPolylines.count()).toBe(3);
  await waitForEvent(page, 'complex_compare_add', (event) => event.props.compareCount === 3);

  await page.getByLabel('오션파라곤 비교에 추가').click();
  await expect(page.getByText('비교는 최대 3개 단지까지 가능합니다', { exact: false })).toBeVisible();

  const summary = page.locator('table').filter({ hasText: '최근월 평당가' });
  await expect(summary).toContainText('문현베스티움');
  await expect(summary).toContainText('문현경동리인');
});

test('금리 시뮬레이터가 입력에 따라 상환액을 다시 계산하고 이벤트를 남긴다', async ({ page }) => {
  await navigateTo(page, /금리 민감도/);
  await expect(page.getByRole('heading', { name: '금리 민감도' })).toBeVisible();

  const monthlyTile = page.getByText('월 상환액', { exact: true }).first().locator('..');
  const monthlyBefore = await monthlyTile.innerText();

  await page.getByLabel('대출 금리').fill('6');
  await page.getByLabel('상환 기간').selectOption('30');
  await expect.poll(async () => page.getByLabel('대출 금리').inputValue()).toBe('6');

  await waitForEvent(page, 'rate_scenario_adjust', (event) => Number(event.props.annualRatePct) === 6);
  const monthlyAfter = await monthlyTile.innerText();
  expect(monthlyAfter).not.toBe(monthlyBefore);
  await expect(page.getByText('금리 구간별 월 상환액')).toBeVisible();
  await expect(page.locator('svg[aria-label*="금리 구간별 월 상환액"] polyline')).toHaveCount(1);
});

test('수집 파이프라인 콘솔에서 출처 확인·실행·DLQ 재시도가 동작한다', async ({ page }) => {
  await openOperatorRoute(page, 'pipeline');
  await expect(page.getByRole('heading', { name: '수집 파이프라인' })).toBeVisible();

  const runRows = page.locator('[data-testid="run-table"] tbody tr');
  expect(await runRows.count()).toBeGreaterThanOrEqual(5);

  await page.getByRole('button', { name: '출처 확인 →' }).first().click();
  await waitForEvent(page, 'pipeline_source_inspect', (event) => event.props.panel === 'sources');

  await runRows.first().click();
  await expect(page.getByText('실행 상세', { exact: false }).first()).toBeVisible();
  await waitForEvent(page, 'pipeline_source_inspect', (event) => event.props.panel === 'run_detail');
  await expect(page.getByTestId('task-table')).toContainText('성공');
  await expect(page.getByTestId('task-table')).toContainText('실패');

  const runsBefore = await runRows.count();
  await page.getByTestId('simulate-run').click();
  await expect.poll(async () => page.locator('[data-testid="run-table"] tbody tr').count()).toBe(runsBefore + 1);
  await waitForEvent(page, 'pipeline_source_inspect', (event) => event.props.panel === 'runs');

  await page.getByRole('button', { name: '재시도' }).first().click();
  await expect(page.getByText('해결', { exact: false }).first()).toBeVisible();
  await waitForEvent(page, 'pipeline_source_inspect', (event) => event.props.panel === 'dlq');
});

test('행동 이벤트 화면에서 퍼널·스트림·스키마가 실시간으로 갱신된다', async ({ page }) => {
  await openOperatorRoute(page, 'events');
  await expect(page.getByRole('heading', { name: '행동 이벤트' })).toBeVisible();

  const funnel = page.getByTestId('funnel').locator('li');
  await expect(funnel).toHaveCount(5);
  await expect(page.getByTestId('funnel')).toContainText('대시보드 진입');
  await expect(page.getByTestId('funnel')).toContainText('분석 리포트 저장');

  const before = Number(await page.getByTestId('total-events').innerText().then((text) => text.replace(/[^0-9]/g, '')));
  expect(before).toBeGreaterThan(0);

  await page.getByRole('button', { name: '+ 단지 비교 추가' }).click();
  await expect
    .poll(async () => Number((await page.getByTestId('total-events').innerText()).replace(/[^0-9]/g, '')))
    .toBeGreaterThan(before);

  await expect(page.getByTestId('event-stream')).toContainText('단지 비교 추가');
  await expect(page.getByText('최근 수집 예시')).toBeVisible();
  await page.getByLabel('스키마 이벤트 선택').selectOption('rate_scenario_adjust');
  await expect(page.getByText('annualRatePct, termMonths, repayment', { exact: false })).toBeVisible();
});

test('새로고침 후에도 로컬 이벤트 스트림이 유지된다', async ({ page }) => {
  await openOperatorRoute(page, 'events');
  await page.getByRole('button', { name: '+ 지역 조건 변경' }).click();
  const before = Number((await page.getByTestId('total-events').innerText()).replace(/[^0-9]/g, ''));
  expect(before).toBeGreaterThan(0);

  await page.reload();
  await expect(page.getByRole('heading', { name: '행동 이벤트' })).toBeVisible();
  await expect
    .poll(async () => Number((await page.getByTestId('total-events').innerText()).replace(/[^0-9]/g, '')))
    .toBeGreaterThanOrEqual(before);
});

test('모바일 뷰포트에서도 탐색과 차트가 깨지지 않는다', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await expect(page.getByRole('heading', { name: '시장 개요' })).toBeVisible();
  await page.getByRole('button', { name: '개요', exact: true }).count();
  await page.getByRole('navigation', { name: '화면 이동' }).getByRole('button', { name: '금리' }).click();
  await expect(page.getByRole('heading', { name: '금리 민감도' })).toBeVisible();
  const chart = page.locator('svg[aria-label*="금리 구간별 월 상환액"]');
  await expect(chart).toBeVisible();
  const box = await chart.boundingBox();
  expect(box?.width ?? 0).toBeLessThanOrEqual(390);
});

test('메인 화면 내비게이션에는 제품 화면만 걸려 있다', async ({ page }) => {
  const nav = page.getByRole('navigation', { name: '주요 화면' });
  for (const label of ['시장 개요', '실거래 탐색', '단지 비교', '구별 리스크', '급매 레이더', '전세 안전진단', '입주 현금 계산', '전고점 하락률', '금리 민감도']) {
    await expect(nav.getByRole('button', { name: new RegExp(label) })).toBeVisible();
  }
  // 수집 파이프라인·행동 이벤트·API 문서·지표 정의서는 메뉴에 없다(주소로만 접근).
  for (const hidden of ['수집 파이프라인', '행동 이벤트', 'API 문서', '지표 정의서']) {
    await expect(nav.getByRole('button', { name: new RegExp(hidden) })).toHaveCount(0);
  }
  // 하단 이벤트 인스펙터도 제품 화면에서는 내려갔다.
  await expect(page.getByTestId('inspector')).toHaveCount(0);
  // 수집은 계속된다 — 매물 클릭 이벤트는 운영 화면에서 확인할 수 있다.
  await navigateTo(page, /실거래 탐색/);
  await page.locator('[data-testid="transaction-table"] tbody tr').first().click();
  await waitForEvent(page, 'listing_click', (event) => event.props.source === 'explore_table');
  await expect(page.getByTestId('deal-detail')).toContainText('계약');

  await page.getByTestId('save-listing').click();
  await waitForEvent(page, 'listing_save', (event) => event.props.action === 'add');
  await expect(page.getByRole('status')).toContainText('관심에 담았습니다');
});

test('부산 데일리가 두 축 카드·빠진 후보·리포트 미리보기를 보여준다', async ({ page }) => {
  await navigateTo(page, /부산 데일리/);
  await expect(page.getByRole('heading', { name: '부산 부동산 데일리' })).toBeVisible();
  await expect(page.getByRole('heading', { name: '오늘의 카드' })).toBeVisible();
  await expect(page.getByText('투자 권유가 아닙니다', { exact: false }).first()).toBeVisible();

  const cards = page.locator('[data-testid^="daily-card-"]');
  await expect.poll(async () => cards.count()).toBeGreaterThan(0);
  const cardCount = await cards.count();
  expect(cardCount).toBeLessThanOrEqual(5);
  await expect(cards.first()).toContainText('매수 기회');
  await expect(cards.first()).toContainText('시장 중요도');
  await expect(cards.first()).toContainText('근거');

  // 점수 근거는 접혀 있다가 펼치면 항목별 배점이 보인다.
  await cards.first().getByText('점수 근거').first().click();
  await expect(cards.first()).toContainText('시세 대비 할인');

  await waitForEvent(page, 'daily_brief_view', (event) => event.props.window === 'day' && Number(event.props.cardCount) > 0);

  // 카드에서 빠진 후보는 왜 빠졌는지 표로 남는다.
  const rejected = page.locator('[data-testid="daily-rejected-table"] tbody tr');
  if ((await rejected.count()) > 0) {
    await expect(rejected.first()).toContainText(/기준|상위/);
  }

  // 근거 링크는 실시간 호가 탭의 해당 매물을 바로 연다.
  const firstEvidence = cards.first().getByRole('link').first();
  const href = await firstEvidence.getAttribute('href');
  expect(href).toContain('#radar?listing=');
  await firstEvidence.click();
  await expect(page).toHaveURL(/#radar\?listing=/);
  await expect(page.getByText('호가 조건')).toBeVisible();
  await expect(page.getByTestId('live-detail')).toContainText('기준 시세(중위)');
  await waitForEvent(page, 'daily_card_click', (event) => Number(event.props.rank) >= 1);

  // 주간 탭은 구별 요약이 있는 리포트로 바뀌고 마크다운을 내려받을 수 있다.
  await navigateTo(page, /부산 데일리/);
  await page.getByTestId('daily-period-week').click();
  await expect(page.getByRole('heading', { name: '주간 리포트' })).toBeVisible();
  await expect(page.getByTestId('daily-markdown')).toContainText('# 부산 부동산 주간');
  await waitForEvent(page, 'daily_brief_view', (event) => event.props.window === 'week');

  const downloadPromise = page.waitForEvent('download');
  await page.getByTestId('daily-download-md').click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/busan-week-\d{4}-\d{2}-\d{2}\.md/);
});

test('구별 리스크 화면이 전세가율·이상 거래 배지와 상세 신호를 보여준다', async ({ page }) => {
  await navigateTo(page, /구별 리스크/);
  await expect(page.getByRole('heading', { name: '구별 리스크' })).toBeVisible();
  await expect(page.getByText('중위 전세가율', { exact: true })).toBeVisible();
  await expect(page.getByText('고위험 단지', { exact: true })).toBeVisible();
  await expect(page.getByText('대표 전용면적(84㎡·25평) 구간 기준', { exact: false })).toBeVisible();

  for (const label of ['구별 중위 평당가', '구별 중위 전세가율', '구별 12개월 거래량']) {
    const chart = page.locator(`svg[aria-label*="${label}"]`);
    await expect(chart).toBeVisible();
    expect(await chart.locator('rect').count()).toBeGreaterThanOrEqual(3);
  }
  await expect(page.locator('svg[aria-label*="전세가율 추이"] polyline').first()).toBeVisible();

  const rows = page.locator('[data-testid="risk-table"] tbody tr');
  await expect(rows).toHaveCount(61);
  await expect(rows.first()).toContainText('%');

  await page.getByTestId('risk-row-MOLIT-26290-005').click();
  await expect(page.getByText('문현현대 상세')).toBeVisible();
  await expect(page.getByText('전세가율', { exact: true }).first()).toBeVisible();
  await expect(page.getByText('매매 중위', { exact: false }).first()).toBeVisible();
  await waitForEvent(page, 'listing_click', (event) => event.props.source === 'risk');

  // 수영구만 보기
  await page.getByRole('button', { name: '수영구', exact: true }).click();
  await expect(rows).toHaveCount(4);
  await expect(page.getByText('삼익비치타운').first()).toBeVisible();
});

test('급매 레이더가 350세대 필터·세대수 토글·알림 규칙 미리보기를 제공한다', async ({ page }) => {
  await navigateTo(page, /급매 레이더/);
  await expect(page.getByRole('heading', { name: '급매 레이더' })).toBeVisible();
  await expect(page.getByText('레이더 조건')).toBeVisible();

  const rows = page.locator('[data-testid="radar-table"] tbody tr');
  await expect.poll(async () => rows.count()).toBeGreaterThan(0);
  const largeOnly = await rows.count();
  await expect(rows.first()).toContainText('세대');
  // 레이더 표도 전용면적 옆에 평 환산을 붙인다.
  await expect(rows.first()).toContainText(/㎡ \(\d+(\.\d+)?평\)/);

  // 세대수 토글을 끄면 350세대 미만 단지의 급매까지 늘어난다.
  await page.getByTestId('radar-large-only').uncheck();
  await expect.poll(async () => rows.count()).toBeGreaterThan(largeOnly);
  await expect(page.getByTestId('radar-table')).toContainText('가야KTe편한세상');
  await page.getByTestId('radar-large-only').check();
  await expect.poll(async () => page.getByTestId('radar-table').innerText()).not.toContain('가야KTe편한세상');

  // 행을 누르면 근거가 열리고 listing_click(source=radar)이 기록된다.
  await rows.first().click();
  await expect(page.getByTestId('radar-detail')).toContainText('기준 시세(중위)');
  await waitForEvent(page, 'listing_click', (event) => event.props.source === 'radar');

  // 구 조건을 바꾸면 800ms 뒤 radar_filter_change가 남는다.
  await page.getByTestId('radar-district-26230').click();
  await waitForEvent(
    page,
    'radar_filter_change',
    (event) => Array.isArray(event.props.lawdCds) && (event.props.lawdCds as string[]).includes('26230'),
  );

  // 알림 규칙 저장 → 카카오 알림톡·웹훅 payload 미리보기 + alert_rule_create 이벤트
  await page.getByTestId('radar-rule-name').fill('부산진구 급매');
  await page.getByTestId('radar-save-rule').click();
  await expect(page.getByTestId('radar-preview')).toContainText('PROP_RADAR_DEAL_01');
  await expect(page.getByTestId('radar-preview')).toContainText('부산진구 급매');
  await waitForEvent(page, 'alert_rule_create', (event) => Number(event.props.matchedCount) >= 0);
  await expect(page.getByTestId('radar-rule-list')).toContainText('부산진구 급매');
});

test('급매 레이더의 실시간 호가 탭이 시세 대비·직전 인하와 관측 이력을 보여준다', async ({ page }) => {
  await navigateTo(page, /급매 레이더/);
  await expect(page.getByRole('heading', { name: '급매 레이더' })).toBeVisible();

  await page.getByTestId('radar-tab-live').click();
  await expect(page.getByText('호가 조건')).toBeVisible();
  await expect(page.getByText('실거래가 아닌 희망 가격')).toBeVisible();

  const rows = page.locator('[data-testid="live-table"] tbody tr');
  await expect.poll(async () => rows.count()).toBeGreaterThan(0);
  const all = await rows.count();
  await expect(rows.first()).toContainText('%');
  await expect(page.getByTestId('live-table')).toContainText('중개 매물');
  await expect(page.getByTestId('live-table')).toContainText('동네 직거래');

  // 인하 조건을 걸면 결과가 줄고, 남은 행은 모두 -3% 이하 인하다.
  await page.getByTestId('live-cut-filter').selectOption('3');
  await expect.poll(async () => rows.count()).toBeGreaterThan(0);
  const cutRows = await rows.count();
  expect(cutRows).toBeLessThanOrEqual(all);
  await waitForEvent(
    page,
    'live_listing_filter_change',
    (event) => Number(event.props.minCutPct) === 3,
  );

  // 인기(입지·유동성·가격 흐름) 기준을 켜면 기준 미달 단지의 호가가 빠진다.
  await page.getByTestId('live-popular-only').check();
  await expect.poll(async () => rows.count()).toBeLessThan(cutRows);
  await page.getByTestId('live-popular-only').uncheck();
  await expect.poll(async () => rows.count()).toBe(cutRows);

  // 행을 누르면 기준 시세·직전 호가·관측 이력·점수 근거가 열린다.
  await rows.first().click();
  await expect(page.getByTestId('live-detail')).toContainText('기준 시세(중위)');
  await expect(page.getByTestId('live-detail')).toContainText('직전 호가');
  await expect(page.getByTestId('live-detail')).toContainText('관측');
  await waitForEvent(page, 'live_listing_click', (event) => Boolean(event.props.listingId));

  // 채널 필터는 한 채널만 남긴다.
  await page.getByTestId('live-channel-daangn_realestate').click();
  await expect.poll(async () => rows.count()).toBeGreaterThan(0);
  await expect(page.getByTestId('live-table')).toContainText('동네 직거래');

  // 실거래 탭으로 돌아오면 기존 레이더 화면이 그대로 있다.
  await page.getByTestId('radar-tab-closed').click();
  await expect(page.getByText('레이더 조건')).toBeVisible();
  await expect(page.getByTestId('radar-table')).toBeVisible();
});

test('5대 타겟 추천이 타겟별 순위·이유와 인기 필터를 제공한다', async ({ page }) => {
  await navigateTo(page, /급매 레이더/);
  await page.getByTestId('radar-tab-target').click();
  await expect(page.getByText('타겟 추천 조건')).toBeVisible();

  // 5개 타겟 칩이 모두 있고 기본은 반려견 가구다.
  for (const id of ['pet', 'family', 'single', 'newlywed', 'long_term']) {
    await expect(page.getByTestId(`target-chip-${id}`)).toBeVisible();
  }
  await expect(page.getByTestId('target-chip-pet')).toHaveAttribute('aria-pressed', 'true');

  const rows = page.locator('[data-testid^="target-row-"]');
  await expect.poll(async () => rows.count()).toBeGreaterThan(0);
  await expect(page.getByTestId('target-list')).toContainText('공원·산책');
  await expect(page.getByTestId('target-list')).toContainText('인기');

  // 1순위를 누르면 지표별 점수와 근거가 열린다.
  await page.getByTestId('target-row-1').click();
  await expect(page.getByTestId('target-detail')).toContainText('지표별 반영 점수');
  await expect(page.getByTestId('target-detail')).toContainText('교통');
  await waitForEvent(page, 'live_listing_click', (event) => Boolean(event.props.listingId));

  // 타겟을 바꾸면 순위가 다시 계산되고 이벤트가 남는다.
  await page.getByTestId('target-chip-single').click();
  await expect(page.getByTestId('target-chip-single')).toHaveAttribute('aria-pressed', 'true');
  await waitForEvent(page, 'target_recommend_change', (event) => event.props.target === 'single');
  await expect(page.getByTestId('target-detail')).toHaveCount(0);

  // 인기 필터를 끄면 후보가 늘어난다.
  const filtered = Number((await page.getByTestId('target-count').innerText()).replace(/[^0-9]/g, ''));
  await page.getByTestId('target-popular-only').uncheck();
  await expect
    .poll(async () => Number((await page.getByTestId('target-count').innerText()).replace(/[^0-9]/g, '')))
    .toBeGreaterThan(filtered);

  // 구·군 조건을 걸면 그 구의 매물만 남는다.
  await page.getByTestId('target-district-26320').click();
  await expect.poll(async () => rows.count()).toBeGreaterThan(0);
  await expect(page.getByTestId('target-list')).toContainText('북구');
});

test('API 문서에서 OpenAPI 오퍼레이션과 스키마를 열람하고 Mock 응답을 실행한다', async ({ page }) => {
  await openOperatorRoute(page, 'api');
  await expect(page.getByRole('heading', { name: 'API 문서' })).toBeVisible();
  await expect(page.getByText('OpenAPI 1.4.0', { exact: false })).toBeVisible();

  await page.getByRole('button', { name: /\/api\/v1\/rents/ }).click();
  await expect(page.getByRole('paragraph').filter({ hasText: '전월세 실거래 조회' })).toBeVisible();
  await page.getByTestId('run-mock').click();
  await expect(page.getByTestId('mock-response')).toContainText('"mock": true');
  await expect(page.getByTestId('mock-response')).toContainText('depositKrw');
  await waitForEvent(page, 'api_doc_mock_run', (event) => event.props.endpoint === '/api/v1/rents');

  await page.getByRole('tab', { name: '스키마·ERD' }).click();
  await expect(page.getByTestId('schema-table')).toContainText('deposit_krw');
  await expect(page.getByTestId('schema-table')).toContainText('contract_type');
  await expect(page.getByText('apt_rent_transactions.complex_id', { exact: false }).first()).toBeVisible();
});

test('전세 안전진단이 전세가율·최우선변제·HUG 가입 가능성을 판정한다', async ({ page }) => {
  await navigateTo(page, /전세 안전진단/);
  await expect(page.getByRole('heading', { name: '전세 안전진단' })).toBeVisible();

  await page.getByTestId('jeonse-complex').selectOption('MOLIT-26290-001');
  await page.getByTestId('jeonse-band').selectOption('60to85');
  await expect(page.getByText(/84\.9\d㎡ \(25\.\d평\)/).first()).toBeVisible();

  await page.getByTestId('jeonse-deposit').fill('40000');
  await page.getByTestId('jeonse-senior').fill('0');
  await expect(page.getByTestId('jeonse-verdict')).toContainText('전세가율');
  await expect(page.getByTestId('jeonse-verdict')).toContainText('%');
  await expect(page.getByTestId('jeonse-verdict')).toContainText('HUG 보증 가능 금액');

  // 부산 최우선변제 기준(8,500만원 이하)을 넘는 보증금은 대상이 아니다.
  await expect(page.getByText('최우선변제 대상 아님').first()).toBeVisible();
  await expect(page.getByText('보증금 8,500만원 이하').first()).toBeVisible();

  // 6억 보증금은 지방 HUG 한도 5억을 넘어 가입 불가 사유가 뜬다.
  await page.getByTestId('jeonse-deposit').fill('60000');
  await expect(page.getByTestId('jeonse-verdict')).toContainText('가입 불가');
  await expect(page.getByText('보증금이 5억원 한도를 넘습니다').first()).toBeVisible();

  await waitForEvent(
    page,
    'jeonse_safety_check',
    (event) => event.props.complexId === 'MOLIT-26290-001' && event.props.hugEligible === false,
  );
});

test('입주 현금 계산이 취득세·중개보수·DSR 대출 한도를 합산하고 생애최초 감면을 반영한다', async ({ page }) => {
  await navigateTo(page, /입주 현금 계산/);
  await expect(page.getByRole('heading', { name: '입주 현금 계산' })).toBeVisible();

  await page.getByTestId('cash-complex').selectOption('MOLIT-26290-001');
  await page.getByTestId('cash-price').fill('62800');
  await page.getByTestId('cash-income').fill('6000');

  await expect(page.getByTestId('cash-result')).toContainText('입주에 필요한 자기자본');
  await expect(page.getByTestId('cash-result')).toContainText('취득세 합계');
  await expect(page.getByTestId('cash-result')).toContainText('중개보수');
  await expect(page.getByText('LTV 한도', { exact: true })).toBeVisible();
  await expect(page.getByText('DSR 한도', { exact: true })).toBeVisible();
  await expect(page.getByText(/84\.9\d㎡ \(25\.\d평\)/).first()).toBeVisible();

  const before = await page.getByTestId('cash-result').innerText();
  await page.getByTestId('cash-first-time').check();
  await expect.poll(async () => page.getByTestId('cash-result').innerText()).not.toBe(before);
  await waitForEvent(page, 'cash_plan_calculate', (event) => event.props.firstTimeBuyer === true);
});

test('전고점 하락률 랭킹이 350세대+ 단지를 ㎡ (평) 기준으로 비교하고 필터·상세를 제공한다', async ({ page }) => {
  await navigateTo(page, /전고점 하락률/);
  await expect(page.getByRole('heading', { name: '전고점 대비 하락률', exact: true })).toBeVisible();

  const rows = page.locator('[data-testid="drawdown-table"] tbody tr');
  await expect.poll(async () => rows.count()).toBe(54);
  await expect(page.getByTestId('drawdown-count')).toContainText('54곳');
  await expect(rows.first()).toContainText(/㎡ \(\d+(\.\d+)?평\)/);
  await expect(rows.first()).toContainText('%');

  // 수영구만 보기 → 350세대 이상 4곳
  await page.getByTestId('drawdown-district-26500').click();
  await expect.poll(async () => rows.count()).toBe(4);
  await expect(page.getByTestId('drawdown-table')).toContainText('수영구');
  await waitForEvent(
    page,
    'drawdown_filter_change',
    (event) => Array.isArray(event.props.lawdCds) && (event.props.lawdCds as string[]).includes('26500'),
  );

  await page.getByTestId('drawdown-band').selectOption('60to85');
  await expect.poll(async () => rows.count()).toBe(4);

  await rows.first().click();
  await expect(page.getByTestId('drawdown-detail')).toContainText('전고점');
  await expect(page.getByTestId('drawdown-detail')).toContainText('평당가 낙폭');
  await waitForEvent(page, 'listing_click', (event) => event.props.source === 'drawdown');
});
