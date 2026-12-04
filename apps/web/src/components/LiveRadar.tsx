import { useMemo, useState } from 'react';
import {
  AREA_BAND_RANGES,
  LIVE_LISTING_CHANNEL_LABEL,
  LIVE_LISTING_SOURCE_NAME,
  LIVE_SCORE_WEIGHTS,
  POPULARITY_GRADE_DOT,
  POPULARITY_GRADE_LABEL,
  dealGradeLabel,
  sigunguOf,
  type AreaBandKey,
  type LiveListingRow,
  type ListingSourceId,
} from '@prop/shared';
import { Card, DataNote, EmptyState, Field, FilterLabel, Stat, StatGrid } from './ui';
import {
  formatArea,
  formatAreaWithPyeong,
  formatCompactKrw,
  formatDate,
  formatKrwKorean,
  formatNumber,
  formatPct,
  formatPyeong,
} from '../lib/format';
import {
  DEFAULT_LIVE_FILTER,
  LIVE_AS_OF,
  LIVE_DISTRICTS,
  LIVE_RADAR_SET,
  liveResults,
  type LiveFilterState,
} from '../lib/live-listings';
import {
  POPULARITY_BY_ID,
  POPULARITY_EXCLUSION_TEXT,
  POPULARITY_THRESHOLDS,
} from '../lib/popularity';
import { tracker } from '../lib/tracker';

const CUT_OPTIONS = [
  { value: 0, label: '전체' },
  { value: 2, label: '-2% 이상 인하' },
  { value: 3, label: '-3% 이상 인하' },
  { value: 5, label: '-5% 이상 인하' },
  { value: 7, label: '-7% 이상 인하' },
];

const DISCOUNT_OPTIONS = [
  { value: 0, label: '전체' },
  { value: 3, label: '-3% 이하' },
  { value: 5, label: '-5% 이하' },
  { value: 8, label: '-8% 이하' },
  { value: 10, label: '-10% 이하' },
];

const DAYS_OPTIONS = [
  { value: 0, label: '전체' },
  { value: 3, label: '3일 이내' },
  { value: 7, label: '7일 이내' },
  { value: 14, label: '14일 이내' },
  { value: 30, label: '30일 이내' },
];

const CHANNELS: ListingSourceId[] = ['naver_land', 'daangn_realestate'];

export default function LiveRadar({ initialListingId = null }: { initialListingId?: string | null } = {}) {
  const [filter, setFilter] = useState<LiveFilterState>(DEFAULT_LIVE_FILTER);
  const [selectedId, setSelectedId] = useState<string | null>(initialListingId);

  const { rows, summary } = useMemo(() => liveResults(filter), [filter]);
  const selected = selectedId ? rows.find((row) => row.listingId === selectedId) : undefined;

  const toggleDistrict = (lawdCd: string) => {
    setFilter((current) => ({
      ...current,
      lawdCds: current.lawdCds.includes(lawdCd)
        ? current.lawdCds.filter((code) => code !== lawdCd)
        : [...current.lawdCds, lawdCd],
    }));
    setSelectedId(null);
  };

  const toggleChannel = (sourceId: ListingSourceId) => {
    setFilter((current) => ({
      ...current,
      sourceIds: current.sourceIds.includes(sourceId)
        ? current.sourceIds.filter((id) => id !== sourceId)
        : [...current.sourceIds, sourceId],
    }));
    setSelectedId(null);
  };

  const openListing = (row: LiveListingRow) => {
    const next = row.listingId === selectedId ? null : row.listingId;
    setSelectedId(next);
    if (!next) return;
    tracker.track('live_listing_click', {
      listingId: row.listingId,
      sourceId: row.sourceId,
      complexId: row.complexId ?? undefined,
      priceKrw: row.priceKrw ?? 0,
      areaM2: row.areaM2,
      discountPct: row.discountPct ?? undefined,
      cutPct: row.cutPct ?? undefined,
      liveScore: row.liveScore,
    });
  };

  return (
    <div className="space-y-4">
      <Card
        title="호가 조건"
        subtitle="지금 걸린 호가를 실거래 중위가와 비교합니다 · 실거래가 아닌 희망 가격"
        action={
          <span className="num text-[10.5px] text-ink-300">
            마지막 수집 {new Date(LIVE_AS_OF).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' })} · 관측 매물{' '}
            {formatNumber(LIVE_RADAR_SET.universe.listings)}건 · 기준월 {LIVE_RADAR_SET.universe.asOfMonth}
          </span>
        }
      >
        <div className="flex flex-wrap items-center gap-x-1 gap-y-1" role="group" aria-label="구 선택">
          <FilterLabel>구</FilterLabel>
          <button
            type="button"
            className={`chip ${filter.lawdCds.length === 0 ? 'chip-active' : ''}`}
            aria-pressed={filter.lawdCds.length === 0}
            onClick={() => setFilter((current) => ({ ...current, lawdCds: [] }))}
          >
            전체 {LIVE_DISTRICTS.length}개 구
          </button>
          {LIVE_DISTRICTS.map((row) => (
            <button
              key={row.lawdCd}
              type="button"
              className={`chip ${filter.lawdCds.includes(row.lawdCd) ? 'chip-active' : ''}`}
              aria-pressed={filter.lawdCds.includes(row.lawdCd)}
              onClick={() => toggleDistrict(row.lawdCd)}
              data-testid={`live-district-${row.lawdCd}`}
            >
              {row.sigungu}
              <span className="chip-count">{row.count}건</span>
            </button>
          ))}
        </div>

        <div className="mt-3 grid gap-3 border-t border-line-soft pt-3 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="직전 대비 인하">
            <select
              className="select"
              value={filter.minCutPct}
              onChange={(event) => {
                const value = Number(event.target.value);
                setFilter((current) => ({ ...current, minCutPct: value }));
                setSelectedId(null);
                tracker.track('live_listing_filter_change', {
                  lawdCds: filter.lawdCds,
                  areaBand: filter.areaBand,
                  tradeType: 'sale',
                  sourceIds: filter.sourceIds,
                  minDiscountPct: filter.minDiscountPct,
                  minCutPct: value,
                  maxDaysListed: filter.maxDaysListed,
                  resultCount: liveResults({ ...filter, minCutPct: value }).rows.length,
                });
              }}
              aria-label="직전 대비 인하"
              data-testid="live-cut-filter"
            >
              {CUT_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </Field>

          <Field label="시세 대비">
            <select
              className="select"
              value={filter.minDiscountPct}
              onChange={(event) => setFilter((current) => ({ ...current, minDiscountPct: Number(event.target.value) }))}
              aria-label="시세 대비 할인"
              data-testid="live-discount-filter"
            >
              {DISCOUNT_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </Field>

          <Field label="게시 기간">
            <select
              className="select"
              value={filter.maxDaysListed}
              onChange={(event) => setFilter((current) => ({ ...current, maxDaysListed: Number(event.target.value) }))}
              aria-label="게시 기간"
            >
              {DAYS_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </Field>

          <Field label="평형대">
            <select
              className="select"
              value={filter.areaBand}
              onChange={(event) =>
                setFilter((current) => ({ ...current, areaBand: event.target.value as AreaBandKey | 'all' }))
              }
              aria-label="평형대"
            >
              <option value="all">전체 면적</option>
              {(Object.entries(AREA_BAND_RANGES) as Array<[AreaBandKey, { label: string }]>).map(([key, value]) => (
                <option key={key} value={key}>
                  {value.label}
                </option>
              ))}
            </select>
          </Field>
        </div>

        <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <span className="flex flex-wrap items-center gap-x-1 gap-y-1">
            <FilterLabel>채널</FilterLabel>
            {CHANNELS.map((channel) => {
              const active = filter.sourceIds.includes(channel);
              const count = LIVE_RADAR_SET.rows.filter((row) => row.sourceId === channel).length;
              return (
                <button
                  key={channel}
                  type="button"
                  className={`chip ${active ? 'chip-active' : ''}`}
                  aria-pressed={active}
                  onClick={() => toggleChannel(channel)}
                  data-testid={`live-channel-${channel}`}
                >
                  {LIVE_LISTING_CHANNEL_LABEL[channel]}
                  <span className="chip-count">{count}건</span>
                </button>
              );
            })}
          </span>
          <label className="ml-auto flex cursor-pointer items-center gap-2 text-[11.5px] text-ink-600">
            <input
              type="checkbox"
              className="h-3.5 w-3.5 accent-accent"
              checked={filter.popularOnly}
              onChange={(event) => {
                const popularOnly = event.target.checked;
                setFilter((current) => ({ ...current, popularOnly }));
                setSelectedId(null);
                tracker.track('live_listing_filter_change', {
                  lawdCds: filter.lawdCds,
                  areaBand: filter.areaBand,
                  tradeType: 'sale',
                  sourceIds: filter.sourceIds,
                  minDiscountPct: filter.minDiscountPct,
                  minCutPct: filter.minCutPct,
                  maxDaysListed: filter.maxDaysListed,
                  resultCount: liveResults({ ...filter, popularOnly }).rows.length,
                });
              }}
              aria-label="인기 떨어지는 호가 매물 제외"
              data-testid="live-popular-only"
            />
            인기 떨어지는 매물 제외
            <span className="num text-[10px] text-ink-300">({POPULARITY_EXCLUSION_TEXT})</span>
          </label>
        </div>
      </Card>

      <StatGrid>
        <Stat label="매칭 호가" value={`${formatNumber(summary.count)}건`} hint={`인하 ${summary.cutCount}건 · 7일 내 ${summary.newCount7d}건`} testId="live-count" />
        <Stat
          label="최대 시세 대비"
          value={summary.count === 0 || summary.deepestDiscountPct === 0 ? '-' : formatPct(summary.deepestDiscountPct)}
          hint={`중위 ${formatPct(summary.medianDiscountPct)}`}
          tone={summary.deepestDiscountPct < 0 ? 'accent' : 'default'}
        />
        <Stat
          label="최대 직전 인하"
          value={summary.maxCutPct === 0 ? '-' : formatPct(summary.maxCutPct)}
          hint={`중위 ${formatPct(summary.medianCutPct)}`}
          tone={summary.maxCutPct < 0 ? 'accent' : 'default'}
        />
        <Stat
          label="급매 표시"
          value={`${summary.urgentCount}건`}
          hint={`직거래 ${summary.directCount}건 · 중위 게시 ${summary.medianDaysListed}일`}
        />
      </StatGrid>

      <Card
        title="실시간 호가 급매"
        subtitle="시세 대비 할인 40 + 직전 인하 30 + 신선도 15 + 급매 키워드 10 + 직거래 5 (100점)"
        action={
          <span className="flex flex-wrap items-center gap-3 text-[10.5px] text-ink-400">
            <span className="inline-flex items-center gap-1.5">
              <span className="dot bg-accent" aria-hidden="true" />
              인하·저렴
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="dot bg-ink-300" aria-hidden="true" />
              시세 수준
            </span>
          </span>
        }
      >
        {rows.length === 0 ? (
          <EmptyState
            title="조건에 맞는 호가가 없습니다"
            description="인하율·시세 대비 조건을 낮추거나 게시 기간을 넓혀 보세요."
          />
        ) : (
          <>
            {selected && <LiveDetail row={selected} />}

            <div className="scroll-thin -mx-1 overflow-x-auto px-1">
              <table className="w-full min-w-[1000px] border-collapse text-sm" data-testid="live-table">
                <thead>
                  <tr className="table-head">
                    <th className="px-2 py-[7px]">단지·매물</th>
                    <th className="px-2 py-[7px]">구·동</th>
                    <th className="px-2 py-[7px] text-right">면적(㎡·평)</th>
                    <th className="px-2 py-[7px] text-right">층</th>
                    <th className="px-2 py-[7px] text-right">호가</th>
                    <th className="px-2 py-[7px] text-right">시세 대비</th>
                    <th className="px-2 py-[7px] text-right">직전 대비</th>
                    <th className="px-2 py-[7px] text-right">등록</th>
                    <th className="px-2 py-[7px] text-right">점수</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => {
                    const cut = row.cutPct !== null && row.cutPct < 0;
                    return (
                      <tr
                        key={row.listingId}
                        className={`cursor-pointer border-b border-line-soft transition-colors last:border-0 hover:bg-canvas ${
                          selectedId === row.listingId ? 'bg-canvas' : ''
                        }`}
                        onClick={() => openListing(row)}
                        data-testid={`live-row-${row.listingId}`}
                      >
                        <td className="px-2 py-[7px]">
                          <span className="text-[12.5px] font-medium text-ink-800">{row.complexName}</span>
                          <span className="ml-1.5 text-[10px] text-ink-300">
                            {LIVE_LISTING_CHANNEL_LABEL[row.sourceId]}
                            {row.urgent ? ' · 급매' : ''}
                          </span>
                        </td>
                        <td className="px-2 py-[7px] text-[11.5px] text-ink-500">
                          {sigunguOf(row.lawdCd)} {row.dong}
                        </td>
                        <td className="num px-2 py-[7px] text-right text-[11.5px] text-ink-500">
                          {formatArea(row.areaM2)} <span className="text-[10px] text-ink-300">({formatPyeong(row.areaM2)})</span>
                        </td>
                        <td className="num px-2 py-[7px] text-right text-[11.5px] text-ink-500">
                          {row.floor ?? '-'}
                          {row.totalFloor ? <span className="text-[10px] text-ink-300">/{row.totalFloor}</span> : null}
                        </td>
                        <td className="num px-2 py-[7px] text-right text-[12.5px] font-semibold text-ink-900">
                          {row.priceKrw === null ? '-' : formatCompactKrw(row.priceKrw)}
                        </td>
                        <td
                          className={`num px-2 py-[7px] text-right text-[12px] font-semibold ${
                            row.discountPct !== null && row.discountPct < 0 ? 'text-accent' : 'text-ink-400'
                          }`}
                        >
                          {row.discountPct === null ? '-' : formatPct(row.discountPct)}
                        </td>
                        <td
                          className={`num px-2 py-[7px] text-right text-[12px] font-semibold ${
                            cut ? 'text-accent' : row.cutPct !== null && row.cutPct > 0 ? 'text-rose-700' : 'text-ink-400'
                          }`}
                        >
                          {row.cutPct === null ? '-' : formatPct(row.cutPct)}
                          {cut && row.cutKrw !== null ? (
                            <span className="ml-1 text-[10px] font-normal text-ink-400">{formatCompactKrw(Math.abs(row.cutKrw))}↓</span>
                          ) : null}
                        </td>
                        <td className="num px-2 py-[7px] text-right text-[11.5px] text-ink-400">
                          {row.daysListed === 0 ? '오늘' : `${row.daysListed}일`}
                        </td>
                        <td className="px-2 py-[7px] text-right">
                          <span className="inline-flex items-center gap-1.5 text-[11.5px] font-semibold text-ink-800">
                            <span className={`dot ${gradeDot(row)}`} aria-hidden="true" />
                            {row.liveScore}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <p className="mt-2 text-[10.5px] text-ink-300">
              행을 누르면 관측 이력·기준 시세·점수 근거가 열립니다. 시세 대비는 같은 단지·면적 구간 최근 6개월 중위
              매매가 기준입니다.
            </p>
          </>
        )}
      </Card>

      <details className="card group">
        <summary className="card-head cursor-pointer items-center">
          <div>
            <h2 className="card-title">호가 점수 구성</h2>
            <p className="card-sub">시세 할인 40 · 직전 인하 30 · 신선도 15 · 급매 키워드 10 · 직거래 5</p>
          </div>
          <span aria-hidden="true" className="text-[11px] text-ink-300 transition-transform group-open:rotate-180">
            ▾
          </span>
        </summary>
        <div className="card-pad">
          <div className="grid gap-x-6 gap-y-4 sm:grid-cols-2 lg:grid-cols-5">
            <WeightCard
              title="시세 할인"
              hint="단지·면적 중위가 대비"
              bands={LIVE_SCORE_WEIGHTS.marketDiscount.map((band) => ({ label: band.label, points: band.points }))}
            />
            <WeightCard
              title="직전 인하"
              hint="직전 관측 호가 대비"
              bands={LIVE_SCORE_WEIGHTS.priceCut.map((band) => ({ label: band.label, points: band.points }))}
            />
            <WeightCard
              title="신선도"
              hint="등록 후 경과일"
              bands={LIVE_SCORE_WEIGHTS.freshness.map((band) => ({ label: band.label, points: band.points }))}
            />
            <WeightCard title="급매 키워드" hint="매물 설명 기준" bands={[{ label: '급매·급처 등', points: 10 }]} />
            <WeightCard title="직거래" hint="소유주 직접 등록" bands={[{ label: '중개 수수료 없음', points: 5 }]} />
          </div>
          <DataNote>
            호가는 중개사·소유주가 붙인 희망 가격이라 실제 계약가와 다릅니다. 같은 매물을 주기적으로 다시 관측해 직전
            호가와 비교하며, 429·CAPTCHA로 수집이 막히면 그 주기의 값은 비워 두고 마지막 관측값을 유지합니다. 기준
            시세 표본이 3건 미만인 단지(동네 빌라·오피스텔 등)는 시세 대비를 계산하지 않고 직전 인하만 봅니다.
          </DataNote>
        </div>
      </details>
    </div>
  );
}

function gradeDot(row: LiveListingRow): string {
  if (row.grade === 'strong') return 'bg-emerald-500';
  if (row.grade === 'good') return 'bg-sky-500';
  if (row.grade === 'watch') return 'bg-amber-500';
  return 'bg-slate-400';
}

function LiveDetail({ row }: { row: LiveListingRow }) {
  const prices = row.priceHistory.map((point) => point.priceKrw).filter((value): value is number => value !== null);
  return (
    <div className="mb-3 rounded-md border border-line bg-canvas/70 px-3 py-2.5" data-testid="live-detail">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-[12.5px] font-semibold text-ink-900">
            {row.complexName} · {formatAreaWithPyeong(row.areaM2)} · {row.floor ?? '-'}층
          </p>
          <p className="num mt-0.5 text-[11px] text-ink-500">
            {row.priceKrw === null ? '-' : formatKrwKorean(row.priceKrw)} · 평당 {formatCompactKrw(row.pricePerPyeong)} ·{' '}
            {row.agentType === 'owner' ? '직거래' : row.agentName ?? '중개사 미표기'}
            <span className="ml-1.5 text-ink-300">({LIVE_LISTING_SOURCE_NAME[row.sourceId]}에서 수집)</span>
          </p>
        </div>
        <span className="status">
          <span className={`dot ${gradeDot(row)}`} aria-hidden="true" />
          {dealGradeLabel(row.grade)} · {row.liveScore}점
        </span>
      </div>

      <dl className="mt-2.5 grid grid-cols-2 gap-x-4 gap-y-2 border-t border-line-soft pt-2.5 text-[11px] sm:grid-cols-4">
        <div>
          <dt className="text-ink-400">기준 시세(중위)</dt>
          <dd className="num mt-0.5 text-[12px] font-semibold text-ink-800">
            {row.medianPriceKrw === null ? '표본 없음' : formatKrwKorean(row.medianPriceKrw)}
          </dd>
        </div>
        <div>
          <dt className="text-ink-400">기준 표본</dt>
          <dd className="num mt-0.5 text-[12px] font-semibold text-ink-800">{row.referenceSamples}건</dd>
        </div>
        <div>
          <dt className="text-ink-400">직전 호가</dt>
          <dd className="num mt-0.5 text-[12px] font-semibold text-ink-800">
            {row.priceHistory.length > 1 ? formatKrwKorean(row.priceHistory[row.priceHistory.length - 2]!.priceKrw ?? 0) : '-'}
          </dd>
        </div>
        <div>
          <dt className="text-ink-400">관측 최고 대비</dt>
          <dd className="num mt-0.5 text-[12px] font-semibold text-ink-800">
            {row.peakCutPct === null ? '-' : formatPct(row.peakCutPct)}
          </dd>
        </div>
      </dl>

      {row.complexId && POPULARITY_BY_ID.get(row.complexId) && (
        <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-2 border-t border-line-soft pt-2 text-[11px] sm:grid-cols-4">
          {(() => {
            const popularity = POPULARITY_BY_ID.get(row.complexId!)!;
            return (
              <>
                <div>
                  <dt className="text-ink-400">인기 등급</dt>
                  <dd className="mt-0.5 text-[12px] font-semibold text-ink-800">
                    <span className={`dot mr-1.5 ${POPULARITY_GRADE_DOT[popularity.grade]}`} aria-hidden="true" />
                    {POPULARITY_GRADE_LABEL[popularity.grade]} · {popularity.popularityScore}점
                  </dd>
                </div>
                <div>
                  <dt className="text-ink-400">입지 점수</dt>
                  <dd className="num mt-0.5 text-[12px] font-semibold text-ink-800">
                    {popularity.infraScore}점 <span className="text-[10px] font-normal text-ink-400">기준 {POPULARITY_THRESHOLDS.minInfraScore}</span>
                  </dd>
                </div>
                <div>
                  <dt className="text-ink-400">12개월 거래</dt>
                  <dd className="num mt-0.5 text-[12px] font-semibold text-ink-800">
                    {popularity.volume12m}건 <span className="text-[10px] font-normal text-ink-400">기준 {POPULARITY_THRESHOLDS.minVolume12m}</span>
                  </dd>
                </div>
                <div>
                  <dt className="text-ink-400">12개월 평당가</dt>
                  <dd className="num mt-0.5 text-[12px] font-semibold text-ink-800">{formatPct(popularity.change12mPct)}</dd>
                </div>
                {popularity.exclusionReasons.length > 0 && (
                  <p className="col-span-2 text-[10px] leading-relaxed text-amber-700 sm:col-span-4">
                    인기 필터 제외 사유 · {popularity.exclusionReasons.join(' / ')}
                  </p>
                )}
              </>
            );
          })()}
        </dl>
      )}

      {prices.length >= 2 && <PriceHistory points={prices} />}

      <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
        {row.signals.map((signal) => (
          <li key={signal.code} className="text-[10.5px] text-ink-500">
            <span className="font-medium text-ink-700">
              {signal.label} {signal.points > 0 ? `+${signal.points}` : ''}
            </span>{' '}
            · {signal.detail}
          </li>
        ))}
      </ul>
      <p className="mt-2 border-t border-line-soft pt-2 text-[10px] text-ink-400">
        확인매물일 {row.confirmedAt ? formatDate(row.confirmedAt) : '없음(직거래)'} · 등록 {formatDate(row.listedAt)} · 마지막 관측{' '}
        {new Date(row.lastSeenAt).toLocaleString('ko-KR', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })}
      </p>
    </div>
  );
}

function PriceHistory({ points }: { points: number[] }) {
  const min = Math.min(...points);
  const max = Math.max(...points);
  const width = 260;
  const height = 46;
  const coords = points.map((value, index) => {
    const x = points.length === 1 ? 0 : (index / (points.length - 1)) * width;
    const ratio = max === min ? 0.5 : (value - min) / (max - min);
    return `${x.toFixed(1)},${(height - 6 - ratio * (height - 12)).toFixed(1)}`;
  });
  return (
    <div className="mt-2.5">
      <svg width={width} height={height} role="img" aria-label="호가 관측 이력" className="overflow-visible">
        <polyline points={coords.join(' ')} fill="none" stroke="#0E7C6B" strokeWidth="1.6" />
        {coords.map((pair, index) => {
          const [x, y] = pair.split(',');
          return <circle key={index} cx={x} cy={y} r={index === coords.length - 1 ? 2.6 : 1.6} fill="#0E7C6B" />;
        })}
      </svg>
      <p className="num text-[10px] text-ink-400">
        관측 {points.length}회 · {formatCompactKrw(min)} ~ {formatCompactKrw(max)}
      </p>
    </div>
  );
}

function WeightCard({ title, hint, bands }: { title: string; hint: string; bands: Array<{ label: string; points: number }> }) {
  return (
    <div>
      <p className="text-[12px] font-semibold text-ink-800">{title}</p>
      <p className="mt-0.5 text-[10px] text-ink-400">{hint}</p>
      <ul className="num mt-1.5 space-y-0.5 border-t border-line-soft pt-1.5 text-[10.5px] text-ink-500">
        {bands.map((band) => (
          <li key={band.label} className="flex justify-between gap-2">
            <span className="truncate">{band.label}</span>
            <span className="font-medium text-ink-700">{band.points}점</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
