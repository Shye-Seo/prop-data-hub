import { useEffect, useMemo, useState } from 'react';
import {
  DAILY_GATE_THRESHOLDS,
  DAILY_SIGNAL_CODES,
  DAILY_SIGNAL_LABEL,
  DAILY_TOP_CARDS,
  formatKstDateTime,
  formatKrwKorean,
  formatPct,
  type DailyCard,
  type DailyScoreBreakdown,
} from '@prop/shared';
import { Card, DataNote, EmptyState, Stat, StatGrid } from '../components/ui';
import { DAILY_BRIEF, DAILY_METHOD_SUMMARY, WEEKLY_REPORT, reportText, type DailyPeriod } from '../lib/daily';
import { formatNumber } from '../lib/format';
import { tracker } from '../lib/tracker';

const PERIODS: Array<{ key: DailyPeriod; label: string; description: string }> = [
  { key: 'day', label: '오늘', description: '최근 72시간' },
  { key: 'week', label: '주간', description: '최근 7일' },
];

function downloadFile(filename: string, text: string, type: string) {
  const blob = new Blob([text], { type });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

/** 점수 한 축. 총점 막대와 항목별 근거를 접어서 보여준다. */
function ScoreBlock({ label, breakdown, tone }: { label: string; breakdown: DailyScoreBreakdown; tone: 'opportunity' | 'importance' }) {
  const bar = tone === 'opportunity' ? 'bg-accent' : 'bg-ink-900';
  return (
    <div className="min-w-0">
      <div className="flex items-baseline justify-between gap-2">
        <span className="label">{label}</span>
        <span className="num text-[13px] font-semibold text-ink-900" data-testid={`daily-${tone}-score`}>
          {breakdown.total}
          <span className="text-[10px] font-normal text-ink-300">/100</span>
        </span>
      </div>
      <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-canvas" role="img" aria-label={`${label} ${breakdown.total}점`}>
        <span className={`block h-full ${bar}`} style={{ width: `${breakdown.total}%` }} />
      </div>
      <details className="mt-2">
        <summary className="cursor-pointer text-[10.5px] text-ink-400 hover:text-ink-700">점수 근거</summary>
        <ul className="mt-1.5 space-y-1">
          {breakdown.items.map((item) => (
            <li key={item.key} className="flex gap-2 text-[10.5px] leading-relaxed text-ink-500">
              <span className="num w-9 shrink-0 text-right font-medium text-ink-700">
                {item.points}/{item.maxPoints}
              </span>
              <span className="min-w-0">
                <span className="font-medium text-ink-700">{item.label}</span> — {item.detail}
              </span>
            </li>
          ))}
        </ul>
      </details>
    </div>
  );
}

function CardBody({ card }: { card: DailyCard }) {
  const trackClick = () => {
    tracker.track('daily_card_click', {
      rank: card.rank,
      clusterId: card.clusterId,
      complexName: card.complexName,
      sigungu: card.sigungu,
      opportunity: card.opportunity.total,
      importance: card.importance.total,
      listingCount: card.listingCount,
    });
  };

  return (
    <article
      className="card"
      data-testid={`daily-card-${card.rank}`}
      onClick={() => trackClick()}
    >
      <div className="flex flex-wrap items-start gap-3 border-b border-line px-4 py-3">
        <span className="num flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-ink-900 text-[11px] font-semibold text-white">
          {card.rank}
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="text-[13.5px] font-semibold leading-snug text-ink-900">{card.headline}</h3>
          <p className="mt-1 text-[11.5px] leading-relaxed text-ink-500">{card.summary}</p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-line px-4 py-2 text-[10.5px] text-ink-400">
        <span>
          {card.sigungu} {card.dong}
        </span>
        <span>{card.areaLabel}</span>
        <span>매물 {card.listingCount}건 · {card.channelLabel}</span>
        {card.priceKrw !== null && <span className="num">현재 호가 {formatKrwKorean(card.priceKrw)}</span>}
      </div>

      <div className="grid gap-x-6 gap-y-3 px-4 py-3 sm:grid-cols-2">
        <div className="flex flex-wrap gap-x-5 gap-y-1 text-[11px]">
          <span className="text-ink-400">
            호가 변동{' '}
            <span className="num font-medium text-ink-900">{card.deepestCutPct === null ? '-' : formatPct(card.deepestCutPct)}</span>
          </span>
          <span className="text-ink-400">
            시세 대비{' '}
            <span className="num font-medium text-ink-900">
              {card.deepestDiscountPct === null ? '기준 없음' : formatPct(card.deepestDiscountPct)}
            </span>
          </span>
          <span className="text-ink-400">
            인하 합계{' '}
            <span className="num font-medium text-ink-900">
              {card.totalCutKrw > 0 ? formatKrwKorean(card.totalCutKrw) : '-'}
            </span>
          </span>
        </div>
        <div className="grid grid-cols-2 gap-4">
          <ScoreBlock label="매수 기회" breakdown={card.opportunity} tone="opportunity" />
          <ScoreBlock label="시장 중요도" breakdown={card.importance} tone="importance" />
        </div>
      </div>

      <div className="border-t border-line px-4 py-3">
        <p className="label mb-1.5">근거</p>
        <ul className="space-y-1">
          {card.evidence.map((row, index) => (
            <li key={`${row.label}-${index}`} className="text-[11px] leading-relaxed">
              <a
                className="text-ink-600 underline decoration-line decoration-1 underline-offset-2 hover:text-ink-900"
                href={row.url}
                onClick={() => trackClick()}
              >
                {row.label}
              </a>
            </li>
          ))}
        </ul>
        <p className="mt-2 text-[10.5px] leading-relaxed text-ink-300">{card.caveats.join(' · ')}</p>
      </div>
    </article>
  );
}

export default function Daily() {
  const [period, setPeriod] = useState<DailyPeriod>('day');
  const report = period === 'week' ? WEEKLY_REPORT : DAILY_BRIEF;
  const text = useMemo(() => reportText(period), [period]);

  useEffect(() => {
    tracker.track('daily_brief_view', {
      window: period,
      windowHours: period === 'week' ? DAILY_METHOD_SUMMARY.windowHours.week : DAILY_METHOD_SUMMARY.windowHours.day,
      lawdCds: [],
      cardCount: report.cards.length,
      rejectedCount: report.rejected.length,
    });
  }, [period, report.cards.length, report.rejected.length]);

  const isWeek = period === 'week';

  return (
    <div className="space-y-4">
      <Card
        title={isWeek ? '주간 리포트' : '오늘의 카드'}
        subtitle={
          isWeek
            ? '최근 7일 호가 신호를 같은 규칙으로 다시 세고, 구별 요약과 여러 날 등장한 단지를 더합니다.'
            : '최근 72시간 호가 신호를 단지·면적별로 묶고, 매수 기회와 시장 중요도 두 축을 모두 넘은 변화만 남깁니다.'
        }
        action={
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex rounded-md border border-line p-0.5" role="group" aria-label="기간">
              {PERIODS.map((row) => (
                <button
                  key={row.key}
                  type="button"
                  onClick={() => setPeriod(row.key)}
                  aria-pressed={period === row.key}
                  data-testid={`daily-period-${row.key}`}
                  className={`rounded px-2.5 py-1 text-[11px] transition-colors ${
                    period === row.key ? 'bg-ink-900 font-medium text-white' : 'text-ink-500 hover:text-ink-900'
                  }`}
                >
                  {row.label}
                  <span className="ml-1 text-[9.5px] opacity-70">{row.description}</span>
                </button>
              ))}
            </div>
            <button
              type="button"
              className="rounded-md border border-line px-2.5 py-1 text-[11px] text-ink-600 hover:bg-canvas"
              onClick={() => downloadFile(`${text.filename}.md`, text.markdown, 'text/markdown;charset=utf-8')}
              data-testid="daily-download-md"
            >
              마크다운 저장
            </button>
            <button
              type="button"
              className="rounded-md border border-line px-2.5 py-1 text-[11px] text-ink-600 hover:bg-canvas"
              onClick={() => downloadFile(`${text.filename}.json`, text.json, 'application/json;charset=utf-8')}
              data-testid="daily-download-json"
            >
              JSON 저장
            </button>
          </div>
        }
      >
        <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 text-[11px] text-ink-400">
          <span>
            {isWeek
              ? `${WEEKLY_REPORT.weekStart} ~ ${WEEKLY_REPORT.weekEnd}`
              : `${DAILY_BRIEF.date} 아침 기준`}{' '}
            · 생성 {formatKstDateTime(report.generatedAt)}
          </span>
          <span aria-hidden="true" className="hidden h-3 w-px bg-line sm:block" />
          <span>{report.scopeLabel}</span>
          <span aria-hidden="true" className="hidden h-3 w-px bg-line sm:block" />
          <span>카드 {report.cards.length}장 · 통과 기준 {report.gate.minOpportunity}/{report.gate.minImportance}점</span>
        </div>
        <DataNote>
          {report.disclaimer}
        </DataNote>
      </Card>

      <StatGrid>
        <Stat
          label="관측 매물"
          value={`${formatNumber(report.overview.listingsObserved)}건`}
          hint={`움직인 매물 ${report.overview.listingsMoved}건`}
          testId="daily-observed"
        />
        <Stat
          label="움직인 단지"
          value={`${report.overview.complexesMoved}곳`}
          hint={`${report.overview.districtsMoved}개 구·군 · 클러스터 ${report.overview.clusters}개`}
        />
        <Stat
          label="카드 통과"
          value={`${report.cards.length}장`}
          hint={`기회 미달 ${report.gate.failedOpportunity} · 중요도 미달 ${report.gate.failedImportance}`}
          tone="accent"
          testId="daily-passed"
        />
        <Stat
          label="인하 폭"
          value={formatPct(report.overview.medianCutPct)}
          hint={`최대 ${formatPct(report.overview.largestCutPct)} · 합계 ${formatKrwKorean(report.overview.totalCutKrw)}`}
        />
      </StatGrid>

      <div className="grid gap-3 xl:grid-cols-2">
        {report.cards.length === 0 ? (
          <div className="xl:col-span-2">
            <EmptyState
              title={isWeek ? '이번 주에는 카드 기준을 넘은 변화가 없습니다' : '오늘은 카드 기준을 넘은 변화가 없습니다'}
              description="아래 빠진 후보에서 왜 카드가 되지 못했는지 확인할 수 있습니다. 기준을 낮추면 후보가 카드로 올라옵니다."
            />
          </div>
        ) : (
          report.cards.map((card) => <CardBody key={card.clusterId} card={card} />)
        )}
      </div>

      <Card
        title="카드에서 빠진 후보"
        subtitle={`두 축 중 하나라도 기준(${report.gate.minOpportunity}점·${report.gate.minImportance}점)에 못 미치거나, 상위 ${DAILY_TOP_CARDS}장 밖으로 밀린 클러스터입니다.`}
        action={
          <span className="num text-[10.5px] text-ink-300">
            클러스터 {report.gate.clusters}개 · 통과 {report.gate.passed} · 상위 밖 {report.gate.overflow}
          </span>
        }
      >
        {report.rejected.length === 0 ? (
          <EmptyState title="빠진 후보가 없습니다" description="이번 창의 모든 클러스터가 카드로 올라왔습니다." />
        ) : (
          <div className="scroll-thin -mx-1 overflow-x-auto px-1">
            <table className="w-full min-w-[760px] border-collapse text-sm" data-testid="daily-rejected-table">
              <thead>
                <tr className="table-head">
                  <th className="px-2 py-[7px]">단지·면적</th>
                  <th className="px-2 py-[7px]">구·군</th>
                  <th className="px-2 py-[7px] text-right">매물</th>
                  <th className="px-2 py-[7px] text-right">매수 기회</th>
                  <th className="px-2 py-[7px] text-right">시장 중요도</th>
                  <th className="px-2 py-[7px]">빠진 이유</th>
                </tr>
              </thead>
              <tbody>
                {report.rejected.map((row) => (
                  <tr key={row.clusterId} className="border-b border-line/70 last:border-0">
                    <td className="px-2 py-[7px]">
                      <span className="font-medium text-ink-800">{row.complexName}</span>
                      <span className="ml-1 text-[10.5px] text-ink-400">{row.areaLabel}</span>
                    </td>
                    <td className="px-2 py-[7px] text-ink-600">{row.sigungu}</td>
                    <td className="num px-2 py-[7px] text-right text-ink-700">{row.listingCount}</td>
                    <td className="num px-2 py-[7px] text-right text-ink-700">{row.opportunity}</td>
                    <td className="num px-2 py-[7px] text-right text-ink-700">{row.importance}</td>
                    <td className="px-2 py-[7px] text-[11px] leading-relaxed text-ink-400">{row.detail}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card
        title="리포트 미리보기"
        subtitle="같은 리포트를 발행 파일(마크다운)로 내려받습니다. 근거 링크와 '투자 권유 아님' 고지가 함께 들어갑니다."
        action={
          <span className="num text-[10.5px] text-ink-300">{text.filename}.md</span>
        }
      >
        <div className="flex flex-wrap gap-1.5">
          {DAILY_SIGNAL_CODES.map((code) => (
            <span key={code} className="chip">
              {DAILY_SIGNAL_LABEL[code]} <span className="num font-medium text-ink-700">{report.overview.bySignal[code]}</span>
            </span>
          ))}
          <span className="chip">
            급매 키워드 <span className="num font-medium text-ink-700">{report.overview.urgentListings}</span>
          </span>
          <span className="chip">
            시세 기준 없음 <span className="num font-medium text-ink-700">{report.overview.thinReferenceListings}</span>
          </span>
        </div>
        <pre
          className="scroll-thin mt-3 max-h-[420px] overflow-auto rounded-md border border-line bg-canvas/60 p-3 text-[10.5px] leading-relaxed text-ink-600"
          data-testid="daily-markdown"
        >
          {text.markdown}
        </pre>
        <DataNote>
          매수 기회 = {DAILY_METHOD_SUMMARY.scoreWeights.opportunity.description} · 시장 중요도 ={' '}
          {DAILY_METHOD_SUMMARY.scoreWeights.importance.description}. 두 축 기준{' '}
          {DAILY_GATE_THRESHOLDS.minOpportunity}점·{DAILY_GATE_THRESHOLDS.minImportance}점을 모두 넘은 클러스터만 카드가 됩니다.
        </DataNote>
      </Card>
    </div>
  );
}
