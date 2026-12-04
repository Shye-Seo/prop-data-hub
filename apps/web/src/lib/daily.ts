import {
  DAILY_GATE_THRESHOLDS,
  DAILY_SCORE_SUMMARY,
  DAILY_SIGNAL_LABEL,
  DAILY_TOP_CARDS,
  DAILY_WINDOW_HOURS,
  WEEKLY_WINDOW_HOURS,
  buildDailyBrief,
  buildWeeklyReport,
  renderDailyBriefMarkdown,
  renderReportJson,
  renderWeeklyReportMarkdown,
  type DailyBrief,
  type WeeklyReport,
} from '@prop/shared';
import { dataset } from './dataset';
import { LIVE_AS_OF, LIVE_RADAR_SET } from './live-listings';

/**
 * 데일리 화면(데모) 데이터.
 * 서버 라우트와 같은 shared 함수를 브라우저에서 실행하므로 화면·API·리포트 숫자가 같다.
 * 근거 링크는 appBase를 비워 두어 해시 라우트(`#radar?listing=...`)로 현재 데모 안에서 열린다.
 */
const COMPLEX_HOUSEHOLDS = Object.fromEntries(dataset.complexes.map((row) => [row.complexId, row.households]));

export const DAILY_BRIEF: DailyBrief = buildDailyBrief({
  rows: LIVE_RADAR_SET.rows,
  now: LIVE_AS_OF,
  complexHouseholds: COMPLEX_HOUSEHOLDS,
  appBase: '',
});

export const WEEKLY_REPORT: WeeklyReport = buildWeeklyReport({
  rows: LIVE_RADAR_SET.rows,
  now: LIVE_AS_OF,
  complexHouseholds: COMPLEX_HOUSEHOLDS,
  appBase: '',
});

export const DAILY_MARKDOWN = renderDailyBriefMarkdown(DAILY_BRIEF);
export const WEEKLY_MARKDOWN = renderWeeklyReportMarkdown(WEEKLY_REPORT);

export type DailyPeriod = 'day' | 'week';

export const DAILY_METHOD_SUMMARY = {
  windowHours: { day: DAILY_WINDOW_HOURS, week: WEEKLY_WINDOW_HOURS },
  gate: DAILY_GATE_THRESHOLDS,
  scoreWeights: DAILY_SCORE_SUMMARY,
  signalLabels: DAILY_SIGNAL_LABEL,
  top: DAILY_TOP_CARDS,
} as const;

/** 파일 저장용 리포트 문자열. 화면의 'JSON 저장' 버튼이 그대로 내려받는다. */
export function reportText(period: DailyPeriod): { markdown: string; json: string; filename: string } {
  const brief = period === 'week' ? WEEKLY_REPORT : DAILY_BRIEF;
  return {
    markdown: period === 'week' ? WEEKLY_MARKDOWN : DAILY_MARKDOWN,
    json: renderReportJson(brief),
    filename: `busan-${period}-${brief.generatedAt.slice(0, 10)}`,
  };
}

