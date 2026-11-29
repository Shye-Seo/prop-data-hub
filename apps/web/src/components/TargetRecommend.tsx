import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AREA_BAND_RANGES,
  BUYER_TARGETS,
  POPULARITY_GRADE_DOT,
  POPULARITY_GRADE_LABEL,
  popularityLabel,
  type AreaBandKey,
  type BuyerTargetId,
  type TargetRecommendation,
} from '@prop/shared';
import { Card, DataNote, EmptyState, Field, FilterLabel, Stat, StatGrid } from './ui';
import {
  formatAreaWithPyeong,
  formatCompactKrw,
  formatKrwKorean,
  formatNumber,
  formatPct,
} from '../lib/format';
import {
  BUDGET_OPTIONS,
  DEFAULT_TARGET_FILTER,
  TARGET_DISTRICTS,
  TARGET_SUMMARY,
  targetResults,
  type TargetFilterState,
} from '../lib/target-recommend';
import { tracker } from '../lib/tracker';

const AREA_OPTIONS = Object.entries(AREA_BAND_RANGES) as Array<[AreaBandKey, { label: string }]>;

/**
 * 5대 타겟 맞춤 추천.
 *
 * 타겟을 고르면 같은 호가 매물이라도 순위와 이유가 달라진다. 점수·근거는 shared가 계산하고,
 * 이 화면은 조건·순위·근거를 보여주기만 한다. 인기 필터는 기본 ON이다.
 */
export default function TargetRecommend() {
  const [filter, setFilter] = useState<TargetFilterState>(DEFAULT_TARGET_FILTER);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const initial = useRef(true);

  const ranking = useMemo(() => targetResults(filter), [filter]);
  const selected = selectedId ? ranking.items.find((item) => item.listingId === selectedId) : undefined;
  const profile = ranking.target;
  const top = ranking.items[0];

  // 조건이 바뀌면 600ms 뒤 target_recommend_change 이벤트를 남긴다(다른 화면과 같은 디바운스 규칙).
  useEffect(() => {
    if (initial.current) {
      initial.current = false;
      return;
    }
    const timer = window.setTimeout(() => {
      tracker.track('target_recommend_change', {
        target: filter.target,
        popularOnly: filter.popularOnly,
        lawdCds: filter.lawdCds,
        areaBand: filter.areaBand,
        maxPriceKrw: filter.maxPriceKrw,
        resultCount: ranking.items.length,
        topScore: top?.targetScore,
      });
    }, 600);
    return () => window.clearTimeout(timer);
  }, [filter, ranking.items.length, top?.targetScore]);

  const toggleDistrict = (lawdCd: string) => {
    setFilter((current) => ({
      ...current,
      lawdCds: current.lawdCds.includes(lawdCd)
        ? current.lawdCds.filter((code) => code !== lawdCd)
        : [...current.lawdCds, lawdCd],
    }));
    setSelectedId(null);
  };

  const pickTarget = (target: BuyerTargetId) => {
    setFilter((current) => ({ ...current, target }));
    setSelectedId(null);
  };

  const openRow = (row: TargetRecommendation) => {
    const next = row.listingId === selectedId ? null : row.listingId;
    setSelectedId(next);
    if (!next) return;
    tracker.track('live_listing_click', {
      listingId: row.listingId,
      sourceId: 'naver_land',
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
        title="타겟 추천 조건"
        subtitle="같은 호가라도 사는 사람에 따라 먼저 볼 지표가 다릅니다 · 순위와 이유를 함께 보여줍니다"
        action={
          <span className="num text-[10.5px] text-ink-300">
            호가 {formatNumber(TARGET_SUMMARY.listings)}건 · 단지 {TARGET_SUMMARY.complexes}곳 · 인기 기준 미달{' '}
            {TARGET_SUMMARY.excludedComplexes}곳
          </span>
        }
      >
        <div className="flex flex-wrap items-center gap-x-1 gap-y-1" role="group" aria-label="타겟 선택">
          <FilterLabel>타겟</FilterLabel>
          {BUYER_TARGETS.map((row) => {
            const active = filter.target === row.id;
            return (
              <button
                key={row.id}
                type="button"
                className={`chip ${active ? 'chip-active' : ''}`}
                aria-pressed={active}
                onClick={() => pickTarget(row.id)}
                data-testid={`target-chip-${row.id}`}
              >
                <span aria-hidden="true">{row.emoji}</span>
                {row.label}
              </button>
            );
          })}
          <span className="ml-auto hidden pl-2 text-[10.5px] text-ink-400 sm:block">{profile.tagline}</span>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-x-1 gap-y-1 border-t border-line-soft pt-3" role="group" aria-label="구 선택">
          <FilterLabel>구·군</FilterLabel>
          <button
            type="button"
            className={`chip ${filter.lawdCds.length === 0 ? 'chip-active' : ''}`}
            aria-pressed={filter.lawdCds.length === 0}
            onClick={() => {
              setFilter((current) => ({ ...current, lawdCds: [] }));
              setSelectedId(null);
            }}
          >
            부산 전체 {TARGET_DISTRICTS.length}개 구·군
          </button>
          {TARGET_DISTRICTS.map((row) => (
            <button
              key={row.lawdCd}
              type="button"
              className={`chip ${filter.lawdCds.includes(row.lawdCd) ? 'chip-active' : ''}`}
              aria-pressed={filter.lawdCds.includes(row.lawdCd)}
              onClick={() => toggleDistrict(row.lawdCd)}
              data-testid={`target-district-${row.lawdCd}`}
            >
              {row.sigungu}
              <span className="chip-count">{row.count}건</span>
            </button>
          ))}
        </div>

        <div className="mt-3 grid gap-3 border-t border-line-soft pt-3 sm:grid-cols-2 lg:grid-cols-3">
          <Field label="평형대">
            <select
              className="select"
              value={filter.areaBand}
              onChange={(event) => setFilter((current) => ({ ...current, areaBand: event.target.value as AreaBandKey | 'all' }))}
              aria-label="타겟 평형대"
              data-testid="target-band"
            >
              <option value="all">전체 면적</option>
              {AREA_OPTIONS.map(([key, value]) => (
                <option key={key} value={key}>
                  {value.label}
                </option>
              ))}
            </select>
          </Field>

          <Field label="예산">
            <select
              className="select"
              value={filter.maxPriceKrw}
              onChange={(event) => setFilter((current) => ({ ...current, maxPriceKrw: Number(event.target.value) }))}
              aria-label="예산"
              data-testid="target-budget"
            >
              {BUDGET_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </Field>

          <Field label="인기 매물" hint="기본 ON">
            <label className="flex h-9 cursor-pointer items-center gap-2 rounded-md border border-line bg-white px-2.5">
              <input
                type="checkbox"
                className="h-3.5 w-3.5 accent-accent"
                checked={filter.popularOnly}
                onChange={(event) => {
                  setFilter((current) => ({ ...current, popularOnly: event.target.checked }));
                  setSelectedId(null);
                }}
                aria-label="인기 떨어지는 매물 제외"
                data-testid="target-popular-only"
              />
              <span className="text-[12px] text-ink-700">인기 떨어지는 매물 제외</span>
            </label>
          </Field>
        </div>

        <p className="mt-2 text-[10.5px] leading-relaxed text-ink-400" data-testid="target-popular-note">
          인기 기준: 입지 {TARGET_SUMMARY.thresholds.minInfraScore}점 이상 · 최근 12개월 거래{' '}
          {TARGET_SUMMARY.thresholds.minVolume12m}건 이상 · 12개월 평당가 {TARGET_SUMMARY.thresholds.minChange12mPct}% 이상.
          {' '}
          {TARGET_SUMMARY.exclusionText}
        </p>
      </Card>

      <StatGrid>
        <Stat
          label="추천 매물"
          value={`${formatNumber(ranking.items.length)}건`}
          hint={
            ranking.universe.excludedByPopularity > 0
              ? `인기 필터로 ${ranking.universe.excludedByPopularity}건 제외`
              : '인기 필터 통과'
          }
          testId="target-count"
        />
        <Stat
          label="1순위 점수"
          value={top ? `${top.targetScore}점` : '-'}
          hint={top ? `${top.complexName} · ${top.sigungu}` : '조건에 맞는 매물 없음'}
          tone="accent"
        />
        <Stat
          label="중위 점수"
          value={ranking.items.length === 0 ? '-' : `${Math.round(ranking.items[Math.floor(ranking.items.length / 2)]!.targetScore)}점`}
          hint={`${profile.emoji} ${profile.label} 기준`}
        />
        <Stat
          label="인기 필터"
          value={filter.popularOnly ? 'ON' : 'OFF'}
          hint={`대상 단지 ${TARGET_SUMMARY.complexes}곳 중 ${TARGET_SUMMARY.excludedComplexes}곳 기준 미달`}
        />
      </StatGrid>

      <Card
        title={`${profile.emoji} ${profile.label} 추천`}
        subtitle={`${profile.tagline} · ${profile.priority}`}
        action={
          <span className="flex flex-wrap items-center gap-3 text-[10.5px] text-ink-400">
            <span className="inline-flex items-center gap-1.5">
              <span className="dot bg-emerald-500" aria-hidden="true" />
              인기 높음·유지
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="dot bg-slate-400" aria-hidden="true" />
              인기 정보 없음
            </span>
          </span>
        }
      >
        {ranking.items.length === 0 ? (
          <EmptyState
            title="조건에 맞는 추천이 없습니다"
            description="구·평형·예산 조건을 넓히거나 인기 필터를 끄고 다시 확인해 보세요."
          />
        ) : (
          <>
            {selected && <TargetDetail item={selected} />}

            <ul className="divide-y divide-line-soft" data-testid="target-list">
              {ranking.items.slice(0, 12).map((item) => (
                <li key={item.listingId}>
                  <button
                    type="button"
                    className={`w-full px-1 py-2.5 text-left transition-colors hover:bg-canvas ${
                      selectedId === item.listingId ? 'bg-canvas' : ''
                    }`}
                    onClick={() => openRow(item)}
                    data-testid={`target-row-${item.rank}`}
                  >
                    <div className="flex flex-wrap items-start gap-x-2 gap-y-1">
                      <span className="num mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-[5px] border border-line bg-white text-[10.5px] font-semibold text-ink-600">
                        {item.rank}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                          <span className="text-[12.5px] font-semibold text-ink-900">{item.complexName}</span>
                          <span className="text-[10.5px] text-ink-400">
                            {item.sigungu} {item.dong}
                            {item.households > 0 ? ` · ${formatNumber(item.households)}세대` : ''}
                            {item.builtYear > 0 ? ` · ${item.builtYear}년` : ''}
                          </span>
                        </div>
                        <p className="num mt-0.5 text-[11px] text-ink-500">
                          {formatAreaWithPyeong(item.areaM2)} · {item.priceKrw === null ? '호가 없음' : formatKrwKorean(item.priceKrw)}
                          {item.discountPct !== null ? ` · 시세 대비 ${formatPct(item.discountPct)}` : ''}
                          {item.cutPct !== null && item.cutPct < 0 ? ` · 직전 ${formatPct(item.cutPct)}` : ''}
                        </p>
                        <ul className="mt-1 space-y-0.5">
                          {item.reasons.slice(0, 2).map((reason) => (
                            <li key={reason} className="text-[10.5px] leading-relaxed text-ink-600">
                              · {reason}
                            </li>
                          ))}
                        </ul>
                      </div>
                      <div className="flex shrink-0 flex-col items-end gap-1">
                        <span className="num text-[15px] font-semibold text-ink-900">
                          {item.targetScore}
                          <span className="ml-0.5 text-[10px] font-normal text-ink-400">점</span>
                        </span>
                        <span className="inline-flex items-center gap-1 text-[10px] text-ink-400">
                          <span className={`dot ${POPULARITY_GRADE_DOT[item.popularity?.grade ?? 'cool']}`} aria-hidden="true" />
                          {item.popularity ? POPULARITY_GRADE_LABEL[item.popularity.grade] : '인기 정보 없음'}
                        </span>
                        <InfraChips item={item} />
                      </div>
                    </div>
                  </button>
                </li>
              ))}
            </ul>
            <p className="mt-2 text-[10.5px] text-ink-300">
              순위는 {profile.label} 가중치로 다시 계산됩니다. 12건까지 보여주며, 행을 누르면 지표별 점수와 주의할 점이 열립니다.
            </p>
          </>
        )}
      </Card>

      <details className="card group">
        <summary className="card-head cursor-pointer items-center">
          <div>
            <h2 className="card-title">타겟별 가중치</h2>
            <p className="card-sub">9개 지표를 타겟마다 다른 비중으로 합산합니다(합 100)</p>
          </div>
          <span aria-hidden="true" className="text-[11px] text-ink-300 transition-transform group-open:rotate-180">
            ▾
          </span>
        </summary>
        <div className="card-pad">
          <div className="scroll-thin -mx-1 overflow-x-auto px-1">
            <table className="w-full min-w-[680px] border-collapse text-[11px]">
              <thead>
                <tr className="table-head">
                  <th className="px-2 py-[6px] text-left">타겟</th>
                  {['공원·산책', '학군', '교통', '생활', '면적', '신축', '규모', '유동성', '가격'].map((label) => (
                    <th key={label} className="px-2 py-[6px] text-right">
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {BUYER_TARGETS.map((row) => (
                  <tr key={row.id} className="border-b border-line-soft last:border-0">
                    <td className="px-2 py-[7px] text-[11.5px] font-medium text-ink-800">
                      <span aria-hidden="true">{row.emoji}</span> {row.label}
                    </td>
                    {(['park', 'school', 'transit', 'living', 'areaFit', 'newness', 'scale', 'liquidity', 'value'] as const).map((key) => (
                      <td key={key} className="num px-2 py-[7px] text-right text-ink-600">
                        {row.weights[key]}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <DataNote>
            입지 점수는 K-apt 단지 위치와 공개 지도(도시철도역·초등학교·공원·상권)를 기준으로 정리한 표본입니다. 실서비스에서는
            학교·공원·상권 POI와 역 도보 거리 데이터로 계산합니다. 호가는 중개사·소유주가 붙인 희망 가격이라 실거래가와 다르며,
            시세 대비는 같은 단지·면적 구간 최근 6개월 중위 매매가를 기준으로 합니다. 추천은 계약 전 확인을 돕는 지표이지
            투자 권유가 아닙니다.
          </DataNote>
        </div>
      </details>
    </div>
  );
}

function InfraChips({ item }: { item: TargetRecommendation }) {
  const rows: Array<{ key: string; label: string; score: number }> = [
    { key: 'transit', label: '교통', score: item.infra.transit.score },
    { key: 'school', label: '학군', score: item.infra.school.score },
    { key: 'park', label: '공원', score: item.infra.park.score },
    { key: 'living', label: '생활', score: item.infra.living.score },
  ];
  return (
    <span className="num hidden gap-x-1.5 text-[9.5px] text-ink-300 sm:flex">
      {rows.map((row) => (
        <span key={row.key}>
          {row.label} {row.score}
        </span>
      ))}
    </span>
  );
}

function TargetDetail({ item }: { item: TargetRecommendation }) {
  return (
    <div className="mb-3 rounded-md border border-line bg-canvas/70 px-3 py-2.5" data-testid="target-detail">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-[12.5px] font-semibold text-ink-900">
            {item.rank}순위 · {item.complexName} · {formatAreaWithPyeong(item.areaM2)}
          </p>
          <p className="num mt-0.5 text-[11px] text-ink-500">
            {item.priceKrw === null ? '호가 없음' : formatKrwKorean(item.priceKrw)} · 평당 {formatCompactKrw(item.pricePerPyeong)} ·{' '}
            {item.sigungu} {item.dong}
          </p>
        </div>
        <span className="status">
          {popularityLabel(item.popularity)} · 타겟 {item.targetScore}점
        </span>
      </div>

      <dl className="mt-2.5 grid grid-cols-2 gap-x-4 gap-y-2 border-t border-line-soft pt-2.5 text-[11px] sm:grid-cols-4">
        {(['transit', 'school', 'park', 'living'] as const).map((key) => (
          <div key={key}>
            <dt className="text-ink-400">
              {key === 'transit' ? '교통' : key === 'school' ? '학군' : key === 'park' ? '공원·산책' : '생활'} {item.infra[key].score}
            </dt>
            <dd className="mt-0.5 text-[11px] leading-relaxed text-ink-700">{item.infra[key].note}</dd>
          </div>
        ))}
      </dl>

      <div className="mt-2.5 border-t border-line-soft pt-2">
        <p className="label mb-1">지표별 반영 점수</p>
        <ul className="grid gap-x-4 gap-y-1 sm:grid-cols-3">
          {item.components
            .filter((row) => row.weight > 0)
            .map((row) => (
              <li key={row.key} className="flex items-baseline justify-between gap-2 text-[10.5px] text-ink-500">
                <span className="truncate">
                  {row.label} <span className="text-ink-300">×{row.weight}</span>
                </span>
                <span className="num shrink-0 font-medium text-ink-700">
                  {row.metric}점 → {row.points.toFixed(1)}
                </span>
              </li>
            ))}
        </ul>
      </div>

      {item.cautions.length > 0 && (
        <ul className="mt-2 border-t border-line-soft pt-2">
          {item.cautions.map((caution) => (
            <li key={caution} className="text-[10.5px] leading-relaxed text-amber-700">
              주의 · {caution}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
