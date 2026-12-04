/**
 * 부산 부동산 데일리 리포트 생성기.
 *
 * 수집된 호가 표본(실서비스에서는 live_listings + listing_price_history)을 읽어
 * 아침 카드 5장(데일리)과 주간 리포트를 마크다운·JSON으로 저장한다.
 *
 * 지금은 키·DB 없이 같은 계산을 확인할 수 있도록 번들 표본(fixtures)을 쓴다.
 * 실서비스에서는 `--source=api --api-base=http://localhost:8080`으로 API의
 * /api/v1/daily/report 응답을 그대로 저장하는 경로를 붙이면 된다(아래 TODO).
 *
 * 사용:
 *   pnpm report:daily                          # 오늘 09:00 KST 기준, reports/에 저장
 *   pnpm report:daily -- --now=2026-12-03T09:00:00+09:00 --out=reports
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { SAMPLE_END_MONTH, buildSampleDataset } from '../packages/shared/src/fixtures/sample-dataset';
import { buildSampleLiveListings } from '../packages/shared/src/fixtures/live-listing-samples';
import { buildLiveListingRadar, buildMarketReference } from '../packages/shared/src/live-listings';
import {
  DAILY_APP_BASE,
  DAILY_TOP_CARDS,
  buildDailyBrief,
  buildWeeklyReport,
  formatKstDate,
  renderDailyBriefMarkdown,
  renderReportJson,
  renderWeeklyReportMarkdown,
} from '../packages/shared/src/daily-brief';

interface Options {
  now: string;
  outDir: string;
  top: number;
  appBase: string;
}

function parseArgs(argv: string[]): Options {
  const options: Options = {
    now: new Date().toISOString(),
    outDir: 'reports',
    top: DAILY_TOP_CARDS,
    appBase: DAILY_APP_BASE,
  };
  for (const arg of argv) {
    const [key, value] = arg.replace(/^--/, '').split('=');
    if (key === 'now' && value) options.now = value;
    if (key === 'out' && value) options.outDir = value;
    if (key === 'top' && value) options.top = Number(value);
    if (key === 'app-base' && value) options.appBase = value;
  }
  return options;
}

function main() {
  const options = parseArgs(process.argv.slice(2));
  const nowMs = Date.parse(options.now);
  if (!Number.isFinite(nowMs)) {
    console.error(`--now 값을 읽을 수 없습니다: ${options.now}`);
    process.exit(1);
  }
  const now = new Date(nowMs).toISOString();

  const dataset = buildSampleDataset();
  const referenceSet = buildMarketReference({ transactions: dataset.transactions, endMonth: SAMPLE_END_MONTH });
  const radar = buildLiveListingRadar({
    listings: buildSampleLiveListings({ asOf: now }),
    references: referenceSet.references,
    now,
  });
  const complexHouseholds = Object.fromEntries(dataset.complexes.map((row) => [row.complexId, row.households]));

  const brief = buildDailyBrief({
    rows: radar.rows,
    now,
    top: options.top,
    complexHouseholds,
    appBase: options.appBase,
  });
  const weekly = buildWeeklyReport({
    rows: radar.rows,
    now,
    top: options.top,
    complexHouseholds,
    appBase: options.appBase,
  });

  mkdirSync(options.outDir, { recursive: true });
  const date = formatKstDate(now);
  const files = {
    dailyMarkdown: join(options.outDir, `${date}-busan-daily.md`),
    dailyJson: join(options.outDir, `${date}-busan-daily.json`),
    weeklyMarkdown: join(options.outDir, `${date}-busan-weekly.md`),
    weeklyJson: join(options.outDir, `${date}-busan-weekly.json`),
  };

  writeFileSync(files.dailyMarkdown, renderDailyBriefMarkdown(brief), 'utf8');
  writeFileSync(files.dailyJson, renderReportJson(brief), 'utf8');
  writeFileSync(files.weeklyMarkdown, renderWeeklyReportMarkdown(weekly), 'utf8');
  writeFileSync(files.weeklyJson, renderReportJson(weekly), 'utf8');

  console.log(`부산 부동산 데일리 ${date} (창 ${brief.windowHours}시간)`);
  console.log(`관측 매물 ${brief.overview.listingsObserved}건 · 움직인 매물 ${brief.overview.listingsMoved}건 · 클러스터 ${brief.overview.clusters}개`);
  console.log(`카드 ${brief.cards.length}장 (통과 기준 ${brief.gate.minOpportunity}/${brief.gate.minImportance}점, 빠진 후보 ${brief.rejected.length}개)`);
  for (const card of brief.cards) {
    console.log(`  ${card.rank}. ${card.headline} — 기회 ${card.opportunity.total} · 중요도 ${card.importance.total}`);
  }
  console.log(`주간 ${weekly.weekStart}~${weekly.weekEnd} · 카드 ${weekly.cards.length}장 · 구 ${weekly.byDistrict.length}개`);
  console.log('저장:');
  for (const path of Object.values(files)) console.log(`  ${path}`);
}

main();
