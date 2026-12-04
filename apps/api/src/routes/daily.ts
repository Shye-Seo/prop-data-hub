import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  DAILY_GATE_THRESHOLDS,
  DAILY_METHOD,
  DAILY_SCORE_SUMMARY,
  DAILY_SIGNAL_LABEL,
  DAILY_TOP_CARDS,
  DAILY_WINDOW_HOURS,
  WEEKLY_WINDOW_HOURS,
  WEEKLY_METHOD,
  buildDailyBrief,
  buildLiveListingRadar,
  buildWeeklyReport,
  renderDailyBriefMarkdown,
  renderReportJson,
  renderWeeklyReportMarkdown,
  type DailyBrief,
  type WeeklyReport,
} from '@prop/shared';
import type { Store } from '../store/types';
import { lawdCdSchema, sendValidationError } from './validation';

const lawdListSchema = z
  .string()
  .optional()
  .transform((value) => (value ? value.split(',').map((code) => code.trim()).filter(Boolean) : undefined))
  .refine((codes) => !codes || codes.every((code) => lawdCdSchema.safeParse(code).success), {
    message: 'lawdCds는 5자리 시군구 코드를 쉼표로 구분해야 합니다',
  })
  .transform((codes) => (codes ? [...new Set(codes)].slice(0, 16) : undefined));

const briefQuerySchema = z.object({
  lawdCds: lawdListSchema,
  windowHours: z.coerce.number().int().min(24).max(168).default(DAILY_WINDOW_HOURS),
  top: z.coerce.number().int().min(1).max(10).default(DAILY_TOP_CARDS),
  minOpportunity: z.coerce.number().int().min(0).max(100).default(DAILY_GATE_THRESHOLDS.minOpportunity),
  minImportance: z.coerce.number().int().min(0).max(100).default(DAILY_GATE_THRESHOLDS.minImportance),
  format: z.enum(['json', 'markdown']).default('json'),
});

const reportQuerySchema = briefQuerySchema.extend({
  period: z.enum(['day', 'week']).default('day'),
});

/**
 * 부산 부동산 데일리 API.
 *
 * 점수·선별·문장은 packages/shared/src/daily-brief.ts 한 곳에 있고, 라우트는
 * (1) 요청 검증 (2) 스토어에서 호가 표본·단지 세대수 조회 (3) shared 함수 실행 (4) JSON/마크다운 응답만 맡는다.
 * 같은 함수를 웹 데모와 리포트 스크립트가 쓰므로 화면·API·발행물의 숫자가 일치한다.
 */
export async function registerDailyRoutes(server: FastifyInstance, store: Store): Promise<void> {
  async function buildSet(lawdCds: string[] | undefined) {
    const [set, complexes] = await Promise.all([
      store.liveListingSet({ lawdCds }),
      store.listComplexes(),
    ]);
    const radar = buildLiveListingRadar({
      listings: set.listings,
      references: set.references,
      now: set.generatedAt,
    });
    const complexHouseholds = Object.fromEntries(complexes.map((row) => [row.complexId, row.households]));
    return { radar, complexHouseholds };
  }

  server.get<{ Querystring: Record<string, string> }>('/api/v1/daily/brief', async (request, reply) => {
    const parsed = briefQuerySchema.safeParse(request.query ?? {});
    if (!parsed.success) return sendValidationError(reply, parsed.error);
    const query = parsed.data;

    const { radar, complexHouseholds } = await buildSet(query.lawdCds);
    const brief = buildDailyBrief({
      rows: radar.rows,
      now: radar.universe.generatedAt,
      windowHours: query.windowHours,
      top: query.top,
      minOpportunity: query.minOpportunity,
      minImportance: query.minImportance,
      lawdCds: query.lawdCds,
      complexHouseholds,
      appBase: '',
    });

    if (query.format === 'markdown') {
      reply.type('text/markdown; charset=utf-8').header('cache-control', 'no-store');
      return renderDailyBriefMarkdown(brief);
    }

    return {
      ...brief,
      universe: radar.universe,
      scoreWeights: DAILY_SCORE_SUMMARY,
      signalLabels: DAILY_SIGNAL_LABEL,
      definition: DAILY_METHOD,
      note:
        '호가는 중개사·소유주가 붙인 희망 가격이며 실거래가가 아닙니다. ' +
        '카드는 매수 기회·시장 중요도 두 축 기준을 모두 넘은 클러스터만 담고, 통과하지 못한 후보는 rejected에 이유와 함께 남깁니다.',
    };
  });

  server.get<{ Querystring: Record<string, string> }>('/api/v1/daily/report', async (request, reply) => {
    const parsed = reportQuerySchema.safeParse(request.query ?? {});
    if (!parsed.success) return sendValidationError(reply, parsed.error);
    const query = parsed.data;

    const { radar, complexHouseholds } = await buildSet(query.lawdCds);
    const common = {
      rows: radar.rows,
      now: radar.universe.generatedAt,
      top: query.top,
      minOpportunity: query.minOpportunity,
      minImportance: query.minImportance,
      lawdCds: query.lawdCds,
      complexHouseholds,
      appBase: '',
    };

    const sendMarkdown = (markdown: string) => {
      reply
        .type('text/markdown; charset=utf-8')
        .header('content-disposition', `inline; filename="busan-${query.period}-${radar.universe.generatedAt.slice(0, 10)}.md"`)
        .header('cache-control', 'no-store');
      return markdown;
    };

    const withMeta = <T extends DailyBrief | WeeklyReport>(report: T, definition: string) => ({
      ...report,
      universe: radar.universe,
      scoreWeights: DAILY_SCORE_SUMMARY,
      definition,
      json: renderReportJson(report),
      note: 'json 필드는 파일로 저장할 수 있는 같은 리포트의 JSON 문자열입니다.',
    });

    if (query.period === 'week') {
      const weekly = buildWeeklyReport(common);
      if (query.format === 'markdown') return sendMarkdown(renderWeeklyReportMarkdown(weekly));
      return withMeta(weekly, WEEKLY_METHOD);
    }

    const daily = buildDailyBrief({ ...common, windowHours: query.windowHours });
    if (query.format === 'markdown') return sendMarkdown(renderDailyBriefMarkdown(daily));
    return withMeta(daily, DAILY_METHOD);
  });

  server.get('/api/v1/daily/method', async () => ({
    windowHours: { day: DAILY_WINDOW_HOURS, week: WEEKLY_WINDOW_HOURS },
    gate: DAILY_GATE_THRESHOLDS,
    scoreWeights: DAILY_SCORE_SUMMARY,
    method: { day: DAILY_METHOD, week: WEEKLY_METHOD },
    signalLabels: DAILY_SIGNAL_LABEL,
  }));
}
