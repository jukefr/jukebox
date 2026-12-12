'use client';

import { useCallback, useEffect, useId, useState } from 'react';
import Link from 'next/link';

import { fill } from '@/lib/i18n/messages';
import type { Messages } from '@/lib/i18n/messages';
import { formatDate, formatNumber } from '@/lib/i18n/format';
import { localePath, type Locale } from '@/lib/i18n/locales';
import {
  formatUtcHour,
  formatUtcTime,
  isStatsSnapshot,
  sharePercent,
  type StatsBucket,
  type StatsSnapshot,
} from '@/lib/stats';

type SeriesKey = 'tracks' | 'listeners' | 'rooms';

type StatsDashboardProps = {
  locale: Locale;
  copy: Messages['stats'];
  initialStats: StatsSnapshot | null;
};

const POLL_MS = 10_000;

/**
 * Pick a clean integer y-axis step so the 4 horizontal intervals always land
 * on whole numbers and the peak bar fills most of the vertical plot area.
 */
function niceAxis(maxValue: number): { ceiling: number; ticks: number[] } {
  if (maxValue <= 4) {
    return { ceiling: 4, ticks: [0, 1, 2, 3, 4] };
  }
  const rawStep = maxValue / 4;
  const magnitude = 10 ** Math.floor(Math.log10(rawStep));
  const normalized = rawStep / magnitude;
  const candidates = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10];
  const picked = candidates.find((c) => normalized <= c) ?? 10;
  const step = Math.max(1, Math.ceil(picked * magnitude));
  return {
    ceiling: step * 4,
    ticks: [0, step, step * 2, step * 3, step * 4],
  };
}

function bucketValue(bucket: StatsBucket, series: SeriesKey): number {
  if (series === 'listeners') return bucket.peakListeners;
  if (series === 'rooms') return bucket.rooms;
  return bucket.tracks;
}

export function StatsDashboard({ locale, copy, initialStats }: StatsDashboardProps) {
  const [stats, setStats] = useState<StatsSnapshot | null>(initialStats);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(initialStats === null);
  const [series, setSeries] = useState<SeriesKey>('tracks');
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);
  const gradId = useId();
  const panelId = useId();

  const fetchLatest = useCallback(async () => {
    setRefreshing(true);
    try {
      const response = await fetch('/api/stats', { cache: 'no-store' });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const payload: unknown = await response.json();
      if (!isStatsSnapshot(payload)) throw new Error('Invalid stats payload');
      setStats(payload);
      setError(false);
    } catch {
      setError(true);
    } finally {
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    if (initialStats === null) {
      void fetchLatest();
    }

    const tick = () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      void fetchLatest();
    };

    const timer = window.setInterval(tick, POLL_MS);
    const onVisibility = () => {
      if (!document.hidden) void fetchLatest();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [fetchLatest, initialStats]);

  const fmt = (n: number) => formatNumber(locale, n);

  const buckets = stats?.last24h.buckets ?? [];
  const values = buckets.map((bucket) => bucketValue(bucket, series));
  const seriesMax = values.reduce((best, value) => (value > best ? value : best), 0);
  const peakIndex = seriesMax > 0 ? values.lastIndexOf(seriesMax) : -1;
  const seriesTotal = values.reduce((sum, value) => sum + value, 0);
  const { ceiling: yCeiling, ticks: yTicks } = niceAxis(seriesMax);

  const activeBucket = hoveredIndex !== null && buckets[hoveredIndex]
    ? buckets[hoveredIndex]
    : null;

  const seriesSummary = (() => {
    if (!stats) return '';
    if (series === 'listeners') {
      return fill(copy.timeline.listenersSummary, { count: fmt(stats.last24h.peakListeners) });
    }
    if (series === 'rooms') {
      return fill(copy.timeline.roomsSummary, { count: fmt(stats.last24h.roomsCreated) });
    }
    return fill(copy.timeline.tracksSummary, { count: fmt(stats.last24h.tracksAdded) });
  })();

  const chartAriaLabel = (() => {
    if (series === 'listeners') {
      return fill(copy.timeline.chartAriaListeners, { peak: fmt(seriesMax) });
    }
    if (series === 'rooms') {
      return fill(copy.timeline.chartAriaRooms, { total: fmt(seriesTotal), peak: fmt(seriesMax) });
    }
    return fill(copy.timeline.chartAriaTracks, { total: fmt(seriesTotal), peak: fmt(seriesMax) });
  })();

  // SVG plot dimensions (viewBox coordinates)
  const chartW = 680;
  const chartH = 256;
  const padLeft = 46;
  const padRight = 16;
  const padTop = 26;
  const padBottom = 36;
  const plotW = chartW - padLeft - padRight;
  const plotH = chartH - padTop - padBottom;
  const stepX = buckets.length > 0 ? plotW / buckets.length : plotW;
  const barW = Math.min(20, Math.max(8, stepX - 6));

  const yFor = (val: number) => padTop + plotH - (val / yCeiling) * plotH;
  const xCenterFor = (index: number) => padLeft + index * stepX + stepX / 2;

  const linePoints = buckets
    .map((bucket, index) => `${xCenterFor(index).toFixed(1)},${yFor(bucketValue(bucket, series)).toFixed(1)}`)
    .join(' ');

  const areaPath = buckets.length > 1
    ? `M ${xCenterFor(0).toFixed(1)} ${(padTop + plotH).toFixed(1)} `
      + buckets
        .map((bucket, index) => `L ${xCenterFor(index).toFixed(1)} ${yFor(bucketValue(bucket, series)).toFixed(1)}`)
        .join(' ')
      + ` L ${xCenterFor(buckets.length - 1).toFixed(1)} ${(padTop + plotH).toFixed(1)} Z`
    : '';

  const liveProvidersTotal = stats
    ? stats.live.providersNow.youtube + stats.live.providersNow.soundcloud
    : 0;
  const liveYtPct = stats ? sharePercent(stats.live.providersNow.youtube, liveProvidersTotal) : 0;
  const liveScPct = liveProvidersTotal > 0 ? 100 - liveYtPct : 0;

  const totalProvidersSum = stats
    ? stats.totals.providers.youtube + stats.totals.providers.soundcloud
    : 0;
  const totalYtPct = stats ? sharePercent(stats.totals.providers.youtube, totalProvidersSum) : 0;
  const totalScPct = totalProvidersSum > 0 ? 100 - totalYtPct : 0;

  const activeRoomsCount = stats?.live.activeRooms ?? 0;
  const playingPct = stats ? sharePercent(stats.live.playingRooms, activeRoomsCount) : 0;
  const openIdlePct = stats ? sharePercent(stats.live.openIdleRooms, activeRoomsCount) : 0;
  const standbyPct = activeRoomsCount > 0
    ? Math.max(0, 100 - playingPct - openIdlePct)
    : 0;

  const updatedLabel = stats
    ? fill(copy.updatedAt, { time: formatUtcTime(locale, stats.generatedAt) })
    : copy.loading;

  const privacyRows = [
    { label: copy.privacy.rows.counts, counted: true },
    { label: copy.privacy.rows.providers, counted: true },
    { label: copy.privacy.rows.hourly, counted: true },
    { label: copy.privacy.rows.rooms, counted: false },
    { label: copy.privacy.rows.media, counted: false },
    { label: copy.privacy.rows.identity, counted: false },
  ];

  const ledgerRows = stats
    ? [
        { label: copy.rooms.since, value: formatDate(locale, stats.totals.since) },
        { label: copy.rooms.roomsCreated, value: fmt(stats.totals.roomsCreated) },
        { label: copy.rooms.tracksAdded, value: fmt(stats.totals.tracksAdded) },
        { label: copy.rooms.songContributors, value: fmt(stats.totals.songContributors) },
        { label: copy.rooms.activeContributors, value: fmt(stats.live.activeContributors) },
        { label: copy.rooms.playlistsApproved, value: fmt(stats.totals.playlistVotesPassed) },
        { label: copy.rooms.youtubeSearches, value: fmt(stats.totals.youtubeSearches) },
        { label: copy.rooms.peakRooms, value: fmt(stats.totals.peakRooms) },
      ]
    : [];

  return (
    <div className="stats-page">
      <section className="stats-hero">
        <div className="wrap stats-hero__inner">
          <div className="stats-hero__copy">
            <h1>{copy.title}</h1>
            <p className="lede">{copy.lede}</p>

            <div className="stats-toolbar">
              <Link href={localePath(locale, '/')} className="button is-primary">
                {copy.startRoom}
              </Link>
              <button
                type="button"
                className="button"
                onClick={() => void fetchLatest()}
                disabled={refreshing}
                aria-busy={refreshing ? 'true' : undefined}
              >
                {refreshing ? copy.refreshing : copy.refresh}
              </button>
              <span className="stats-updated num" aria-live="polite">
                {updatedLabel}
              </span>
            </div>

            {error ? (
              <div className="stats-alert" role="alert">
                <p>{copy.liveUnavailable}</p>
                <button
                  type="button"
                  className="button stats-alert__retry"
                  onClick={() => void fetchLatest()}
                  disabled={refreshing}
                >
                  {copy.retry}
                </button>
              </div>
            ) : null}
          </div>

          <div className="pulse-stage" role="region" aria-label={copy.pulse.regionLabel}>
            <div className="pulse-pass pulse-pass--pink" aria-hidden="true" />
            <div className="pulse-pass pulse-pass--blue" aria-hidden="true" />

            <div className="pulse-plate">
              <div className="register-bar pulse-plate__register" aria-hidden="true">
                <span className="register-bar__pink" />
                <span className="register-bar__blue" />
              </div>

              {stats ? (
                <>
                  <div className="pulse-plate__primary">
                    <span className="pulse-plate__label">{copy.pulse.listenersNow}</span>
                    <output className="pulse-plate__hero-num num" data-stat="listeners-now">
                      {fmt(stats.live.listenersNow)}
                    </output>
                  </div>

                  <div className="pulse-plate__foot">
                    <div className="pulse-plate__metric">
                      <span className="pulse-plate__sublabel">{copy.pulse.activeRooms}</span>
                      <strong className="pulse-plate__subnum num" data-stat="active-rooms">
                        {fmt(stats.live.activeRooms)}
                      </strong>
                      <span className="pulse-plate__meta num">
                        {fill(copy.pulse.playingCount, { count: fmt(stats.live.playingRooms) })}
                      </span>
                    </div>

                    <div className="pulse-plate__metric">
                      <span className="pulse-plate__sublabel">{copy.pulse.queuedNow}</span>
                      <strong className="pulse-plate__subnum num" data-stat="queued-tracks">
                        {fmt(stats.live.queuedTracksNow)}
                      </strong>
                      <span className="pulse-plate__meta num" data-stat="active-contributors">
                        {fill(copy.pulse.contributorsCount, { count: fmt(stats.live.activeContributors) })}
                      </span>
                    </div>
                  </div>

                  {stats.live.listenersNow === 0 ? (
                    <p className="pulse-plate__quiet">{copy.pulse.quietNote}</p>
                  ) : null}
                </>
              ) : (
                <div className="pulse-plate__skeleton" aria-busy="true">
                  <span className="stats-skel stats-skel--label" />
                  <span className="stats-skel stats-skel--hero" />
                  <div className="pulse-plate__foot">
                    <span className="stats-skel stats-skel--sub" />
                    <span className="stats-skel stats-skel--sub" />
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      <section className="stats-band grain" aria-labelledby="stats-timeline-heading">
        <div className="wrap">
          <div className="stats-strip" role="region" aria-label={copy.strip.regionLabel}>
            {stats ? (
              <>
                <div className="stats-tile">
                  <span className="stats-tile__label">{copy.strip.roomsLabel}</span>
                  <strong className="stats-tile__num num" data-stat="rooms-created">
                    {fmt(stats.totals.roomsCreated)}
                  </strong>
                  <span className="stats-tile__sub num">
                    {fill(copy.strip.roomsSub, { active: fmt(stats.live.activeRooms) })}
                  </span>
                </div>

                <div className="stats-tile">
                  <span className="stats-tile__label">{copy.strip.queuedLabel}</span>
                  <strong className="stats-tile__num num" data-stat="tracks-added">
                    {fmt(stats.totals.tracksAdded)}
                  </strong>
                  <span className="stats-tile__sub num">
                    {fill(copy.strip.queuedSub, { queued: fmt(stats.live.queuedTracksNow) })}
                  </span>
                </div>

                <div className="stats-tile">
                  <span className="stats-tile__label">{copy.strip.contributorsLabel}</span>
                  <strong className="stats-tile__num num" data-stat="total-contributors">
                    {fmt(stats.totals.songContributors)}
                  </strong>
                  <span className="stats-tile__sub num">
                    {fill(copy.strip.contributorsSub, { active: fmt(stats.live.activeContributors) })}
                  </span>
                </div>

                <div className="stats-tile">
                  <span className="stats-tile__label">{copy.strip.peakLabel}</span>
                  <strong className="stats-tile__num num" data-stat="peak-listeners">
                    {fmt(stats.totals.peakListeners)}
                  </strong>
                  <span className="stats-tile__sub">{copy.strip.peakSub}</span>
                </div>
              </>
            ) : (
              Array.from({ length: 4 }).map((_, idx) => (
                <div className="stats-tile" key={idx} aria-busy="true">
                  <span className="stats-skel stats-skel--label" />
                  <span className="stats-skel stats-skel--num" />
                </div>
              ))
            )}
          </div>

          <div className="stats-chart-shell">
            <div className="stats-chart-head">
              <div className="stats-chart-head__copy">
                <h2 id="stats-timeline-heading">{copy.timeline.title}</h2>
                <p>{copy.timeline.description}</p>
              </div>

              <div className="stats-tabs" role="tablist" aria-label={copy.timeline.seriesLabel}>
                {(
                  [
                    { key: 'tracks', label: copy.timeline.tracksTab },
                    { key: 'listeners', label: copy.timeline.listenersTab },
                    { key: 'rooms', label: copy.timeline.roomsTab },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.key}
                    type="button"
                    role="tab"
                    id={`${panelId}-tab-${tab.key}`}
                    aria-selected={series === tab.key}
                    aria-controls={panelId}
                    className={`stats-tab${series === tab.key ? ' is-active' : ''}`}
                    onClick={() => {
                      setSeries(tab.key);
                      setHoveredIndex(null);
                    }}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            <div
              id={panelId}
              role="tabpanel"
              aria-labelledby={`${panelId}-tab-${series}`}
              className="stats-chart-panel"
            >
              <div className="stats-chart-readout">
                <div className="stats-chart-readout__legend">
                  <span
                    className={`stats-swatch stats-swatch--${series === 'listeners' ? 'pass2' : series === 'rooms' ? 'ink' : 'pass1'}`}
                    aria-hidden="true"
                  />
                  <span className="num">{seriesSummary}</span>
                </div>

                {activeBucket ? (
                  <div className="stats-chart-readout__selected num" aria-live="polite">
                    <span className="stats-hour-tag">
                      {fill(copy.timeline.selectedHour, {
                        hour: formatUtcHour(locale, activeBucket.hour),
                      })}
                    </span>
                    <span>
                      {series === 'listeners'
                        ? fill(copy.timeline.selectedListeners, { count: fmt(activeBucket.peakListeners) })
                        : series === 'rooms'
                          ? fill(copy.timeline.selectedRooms, { count: fmt(activeBucket.rooms) })
                          : fill(copy.timeline.selectedTracks, { count: fmt(activeBucket.tracks) })}
                    </span>
                  </div>
                ) : null}
              </div>

              {stats && buckets.length > 0 ? (
                <div
                  className="stats-svg-wrap"
                  onMouseLeave={() => setHoveredIndex(null)}
                >
                  <svg
                    className="stats-svg"
                    viewBox={`0 0 ${chartW} ${chartH}`}
                    role="img"
                    aria-label={chartAriaLabel}
                  >
                    {series === 'listeners' ? (
                      <defs>
                        <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="var(--color-accent-2)" stopOpacity="0.32" />
                          <stop offset="100%" stopColor="var(--color-accent-2)" stopOpacity="0.02" />
                        </linearGradient>
                      </defs>
                    ) : null}

                    {/* Solid 1px horizontal gridlines + integer y-axis ticks */}
                    {yTicks.map((tick) => {
                      const y = yFor(tick);
                      return (
                        <g key={tick}>
                          <line
                            x1={padLeft}
                            x2={chartW - padRight}
                            y1={y}
                            y2={y}
                            stroke="var(--color-band-rule)"
                            strokeWidth="1"
                          />
                          <text
                            x={padLeft - 10}
                            y={y + 4}
                            textAnchor="end"
                            className="stats-axis-text"
                          >
                            {fmt(Math.round(tick))}
                          </text>
                        </g>
                      );
                    })}

                    {/* Data geometry */}
                    {series === 'listeners' ? (
                      <>
                        {seriesMax > 0 && areaPath ? (
                          <path d={areaPath} fill={`url(#${gradId})`} />
                        ) : null}
                        <polyline
                          points={linePoints}
                          fill="none"
                          stroke="var(--color-accent-2)"
                          strokeWidth="2.5"
                          strokeLinejoin="miter"
                          strokeLinecap="square"
                        />
                        {buckets.map((bucket, index) => {
                          const val = bucket.peakListeners;
                          const cx = xCenterFor(index);
                          const cy = yFor(val);
                          const isSelected = hoveredIndex === index;
                          const isPeak = seriesMax > 0 && val === seriesMax;
                          return (
                            <g
                              key={bucket.hour}
                              onMouseEnter={() => setHoveredIndex(index)}
                              onClick={() => setHoveredIndex(index)}
                            >
                              {isSelected ? (
                                <line
                                  x1={cx}
                                  x2={cx}
                                  y1={padTop}
                                  y2={padTop + plotH}
                                  stroke="var(--color-band-ink)"
                                  strokeOpacity="0.35"
                                  strokeWidth="1"
                                />
                              ) : null}
                              {(isSelected || isPeak) && val > 0 ? (
                                <>
                                  <rect
                                    x={cx - 4}
                                    y={cy - 4}
                                    width="8"
                                    height="8"
                                    fill={isSelected ? 'var(--color-band-ink)' : 'var(--color-accent-2)'}
                                    stroke="var(--color-band)"
                                    strokeWidth="1.5"
                                  />
                                  {(isSelected || (hoveredIndex === null && index === peakIndex)) ? (
                                    <text
                                      x={cx}
                                      y={cy - 10}
                                      textAnchor="middle"
                                      className="stats-peak-text"
                                    >
                                      {fmt(val)}
                                    </text>
                                  ) : null}
                                </>
                              ) : null}
                              <rect
                                x={padLeft + index * stepX}
                                y={padTop}
                                width={stepX}
                                height={plotH}
                                fill="transparent"
                                className="stats-hit"
                              />
                            </g>
                          );
                        })}
                      </>
                    ) : (
                      buckets.map((bucket, index) => {
                        const val = bucketValue(bucket, series);
                        const x = xCenterFor(index) - barW / 2;
                        const y = yFor(val);
                        const h = Math.max(val > 0 ? 3 : 0, padTop + plotH - y);
                        const isSelected = hoveredIndex === index;
                        const isPeak = index === peakIndex && val > 0;
                        const barTop = padTop + plotH - h;
                        const barFill = isSelected
                          ? 'var(--color-accent-2)'
                          : series === 'rooms'
                            ? 'var(--color-band-ink)'
                            : 'var(--color-accent)';
                        return (
                          <g
                            key={bucket.hour}
                            onMouseEnter={() => setHoveredIndex(index)}
                            onClick={() => setHoveredIndex(index)}
                          >
                            {isSelected ? (
                              <rect
                                x={padLeft + index * stepX + 1}
                                y={padTop}
                                width={Math.max(1, stepX - 2)}
                                height={plotH}
                                fill="var(--color-band-ink)"
                                fillOpacity="0.08"
                              />
                            ) : null}
                            {val > 0 ? (
                              <>
                                <rect
                                  x={x}
                                  y={barTop}
                                  width={barW}
                                  height={h}
                                  fill={barFill}
                                />
                                {isPeak && !isSelected ? (
                                  <rect
                                    x={x}
                                    y={barTop}
                                    width={barW}
                                    height={Math.min(4, h)}
                                    fill="var(--color-accent-2)"
                                  />
                                ) : null}
                                {(isSelected || (hoveredIndex === null && isPeak)) ? (
                                  <text
                                    x={xCenterFor(index)}
                                    y={barTop - 7}
                                    textAnchor="middle"
                                    className="stats-peak-text"
                                  >
                                    {fmt(val)}
                                  </text>
                                ) : null}
                              </>
                            ) : (
                              <rect
                                x={x}
                                y={padTop + plotH - 2}
                                width={barW}
                                height="2"
                                fill="var(--color-band-rule)"
                              />
                            )}
                            <rect
                              x={padLeft + index * stepX}
                              y={padTop}
                              width={stepX}
                              height={plotH}
                              fill="transparent"
                              className="stats-hit"
                            />
                          </g>
                        );
                      })
                    )}

                    {/* X-axis hour labels every 4 hours + final hour */}
                    {buckets.map((bucket, index) => {
                      const showTick = index % 4 === 0 || index === buckets.length - 1;
                      if (!showTick) return null;
                      const isMid = index % 8 !== 0 && index !== buckets.length - 1;
                      return (
                        <text
                          key={bucket.hour}
                          x={xCenterFor(index)}
                          y={chartH - 10}
                          textAnchor="middle"
                          className={`stats-axis-text${isMid ? ' stats-axis-tick--mid' : ''}`}
                        >
                          {formatUtcHour(locale, bucket.hour)}
                        </text>
                      );
                    })}
                  </svg>

                  {seriesMax === 0 ? (
                    <p className="stats-chart-quiet">{copy.timeline.quietChart}</p>
                  ) : null}
                </div>
              ) : (
                <div className="stats-chart-skeleton" aria-busy="true" />
              )}

              {stats && buckets.length > 0 ? (
                <details className="stats-hourly-details">
                  <summary>{copy.timeline.tableToggle}</summary>
                  <div
                    className="table-wrap stats-hourly-table-wrap"
                    tabIndex={0}
                    role="region"
                    aria-label={copy.timeline.seriesLabel}
                  >
                    <table className="stats-hourly-table">
                      <thead>
                        <tr>
                          <th scope="col">{copy.timeline.colHour}</th>
                          <th scope="col" className="num">{copy.timeline.colTracks}</th>
                          <th scope="col" className="num">{copy.timeline.colListeners}</th>
                          <th scope="col" className="num">{copy.timeline.colRooms}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {buckets.map((bucket) => (
                          <tr key={bucket.hour}>
                            <th scope="row" className="num">
                              {formatUtcHour(locale, bucket.hour)}
                            </th>
                            <td className="num">{fmt(bucket.tracks)}</td>
                            <td className="num">{fmt(bucket.peakListeners)}</td>
                            <td className="num">{fmt(bucket.rooms)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </details>
              ) : null}
            </div>
          </div>
        </div>
      </section>

      <section className="section section--open stats-breakdowns">
        <div className="wrap grid grid--2 stats-breakdown-grid">
          <div className="stats-panel">
            <div className="stats-panel__head">
              <h2>{copy.sources.title}</h2>
              <p>{copy.sources.description}</p>
            </div>

            <div className="stats-bar-block">
              <div className="stats-bar-block__head">
                <h3>{copy.sources.activeNow}</h3>
                <span className="stats-bar-block__total num">{fmt(liveProvidersTotal)}</span>
              </div>

              {liveProvidersTotal > 0 ? (
                <>
                  <div
                    className="stats-stacked-bar"
                    role="img"
                    aria-label={fill(copy.sources.barAria, {
                      label: copy.sources.activeNow,
                      ytPercent: liveYtPct,
                      scPercent: liveScPct,
                    })}
                  >
                    {stats && stats.live.providersNow.youtube > 0 ? (
                      <span
                        className="stats-stacked-bar__seg stats-stacked-bar__seg--pass1"
                        style={{ flexGrow: stats.live.providersNow.youtube }}
                      />
                    ) : null}
                    {stats && stats.live.providersNow.soundcloud > 0 ? (
                      <span
                        className="stats-stacked-bar__seg stats-stacked-bar__seg--pass2"
                        style={{ flexGrow: stats.live.providersNow.soundcloud }}
                      />
                    ) : null}
                  </div>
                  <dl className="stats-legend">
                    <div className="stats-legend__row">
                      <dt>
                        <span className="stats-swatch stats-swatch--pass1" aria-hidden="true" />
                        <span>{copy.sources.youtube}</span>
                      </dt>
                      <dd className="num">
                        {fill(copy.sources.share, {
                          count: fmt(stats?.live.providersNow.youtube ?? 0),
                          percent: liveYtPct,
                        })}
                      </dd>
                    </div>
                    <div className="stats-legend__row">
                      <dt>
                        <span className="stats-swatch stats-swatch--pass2" aria-hidden="true" />
                        <span>{copy.sources.soundcloud}</span>
                      </dt>
                      <dd className="num">
                        {fill(copy.sources.share, {
                          count: fmt(stats?.live.providersNow.soundcloud ?? 0),
                          percent: liveScPct,
                        })}
                      </dd>
                    </div>
                  </dl>
                </>
              ) : (
                <div className="stats-bar-empty">
                  <div className="stats-stacked-bar stats-stacked-bar--empty" aria-hidden="true" />
                  <p>{copy.sources.empty}</p>
                </div>
              )}
            </div>

            <div className="stats-bar-block">
              <div className="stats-bar-block__head">
                <h3>{copy.sources.allTime}</h3>
                <span className="stats-bar-block__total num">{fmt(totalProvidersSum)}</span>
              </div>

              {totalProvidersSum > 0 ? (
                <>
                  <div
                    className="stats-stacked-bar"
                    role="img"
                    aria-label={fill(copy.sources.barAria, {
                      label: copy.sources.allTime,
                      ytPercent: totalYtPct,
                      scPercent: totalScPct,
                    })}
                  >
                    {stats && stats.totals.providers.youtube > 0 ? (
                      <span
                        className="stats-stacked-bar__seg stats-stacked-bar__seg--pass1"
                        style={{ flexGrow: stats.totals.providers.youtube }}
                      />
                    ) : null}
                    {stats && stats.totals.providers.soundcloud > 0 ? (
                      <span
                        className="stats-stacked-bar__seg stats-stacked-bar__seg--pass2"
                        style={{ flexGrow: stats.totals.providers.soundcloud }}
                      />
                    ) : null}
                  </div>
                  <dl className="stats-legend">
                    <div className="stats-legend__row">
                      <dt>
                        <span className="stats-swatch stats-swatch--pass1" aria-hidden="true" />
                        <span>{copy.sources.youtube}</span>
                      </dt>
                      <dd className="num">
                        {fill(copy.sources.share, {
                          count: fmt(stats?.totals.providers.youtube ?? 0),
                          percent: totalYtPct,
                        })}
                      </dd>
                    </div>
                    <div className="stats-legend__row">
                      <dt>
                        <span className="stats-swatch stats-swatch--pass2" aria-hidden="true" />
                        <span>{copy.sources.soundcloud}</span>
                      </dt>
                      <dd className="num">
                        {fill(copy.sources.share, {
                          count: fmt(stats?.totals.providers.soundcloud ?? 0),
                          percent: totalScPct,
                        })}
                      </dd>
                    </div>
                  </dl>
                </>
              ) : (
                <div className="stats-bar-empty">
                  <div className="stats-stacked-bar stats-stacked-bar--empty" aria-hidden="true" />
                  <p>{copy.sources.empty}</p>
                </div>
              )}
            </div>

            {stats ? (
              <div className="stats-share-pair" aria-label={copy.sources.allTimeShareLabel}>
                <div className="stats-share-block stats-share-block--pass1">
                  <span className="stats-share-block__label">{copy.sources.youtube}</span>
                  <strong className="stats-share-block__pct num">{`${totalYtPct}%`}</strong>
                  <span className="stats-share-block__count num">
                    {fmt(stats.totals.providers.youtube)}
                  </span>
                </div>
                <div className="stats-share-block stats-share-block--pass2">
                  <span className="stats-share-block__label">{copy.sources.soundcloud}</span>
                  <strong className="stats-share-block__pct num">{`${totalScPct}%`}</strong>
                  <span className="stats-share-block__count num">
                    {fmt(stats.totals.providers.soundcloud)}
                  </span>
                </div>
              </div>
            ) : null}
          </div>

          <div className="stats-panel">
            <div className="stats-panel__head">
              <h2>{copy.rooms.title}</h2>
              <p>{copy.rooms.description}</p>
            </div>

            <div className="stats-bar-block">
              <div className="stats-bar-block__head">
                <h3>{copy.rooms.stateHeading}</h3>
                <span className="stats-bar-block__total num">{fmt(activeRoomsCount)}</span>
              </div>

              {activeRoomsCount > 0 && stats ? (
                <>
                  <div
                    className="stats-stacked-bar"
                    role="img"
                    aria-label={fill(copy.rooms.stateBarAria, {
                      playing: fmt(stats.live.playingRooms),
                      openIdle: fmt(stats.live.openIdleRooms),
                      standby: fmt(stats.live.standbyRooms),
                    })}
                  >
                    {stats.live.playingRooms > 0 ? (
                      <span
                        className="stats-stacked-bar__seg stats-stacked-bar__seg--pass1"
                        style={{ flexGrow: stats.live.playingRooms }}
                      />
                    ) : null}
                    {stats.live.openIdleRooms > 0 ? (
                      <span
                        className="stats-stacked-bar__seg stats-stacked-bar__seg--pass2"
                        style={{ flexGrow: stats.live.openIdleRooms }}
                      />
                    ) : null}
                    {stats.live.standbyRooms > 0 ? (
                      <span
                        className="stats-stacked-bar__seg stats-stacked-bar__seg--neutral"
                        style={{ flexGrow: stats.live.standbyRooms }}
                      />
                    ) : null}
                  </div>
                  <dl className="stats-legend">
                    <div className="stats-legend__row">
                      <dt>
                        <span className="stats-swatch stats-swatch--pass1" aria-hidden="true" />
                        <span>{copy.rooms.playing}</span>
                      </dt>
                      <dd className="num">
                        {fill(copy.sources.share, {
                          count: fmt(stats.live.playingRooms),
                          percent: playingPct,
                        })}
                      </dd>
                    </div>
                    <div className="stats-legend__row">
                      <dt>
                        <span className="stats-swatch stats-swatch--pass2" aria-hidden="true" />
                        <span>{copy.rooms.openIdle}</span>
                      </dt>
                      <dd className="num">
                        {fill(copy.sources.share, {
                          count: fmt(stats.live.openIdleRooms),
                          percent: openIdlePct,
                        })}
                      </dd>
                    </div>
                    <div className="stats-legend__row">
                      <dt>
                        <span className="stats-swatch stats-swatch--neutral" aria-hidden="true" />
                        <span>{copy.rooms.standby}</span>
                      </dt>
                      <dd className="num">
                        {fill(copy.sources.share, {
                          count: fmt(stats.live.standbyRooms),
                          percent: standbyPct,
                        })}
                      </dd>
                    </div>
                  </dl>
                </>
              ) : (
                <div className="stats-bar-empty">
                  <div className="stats-stacked-bar stats-stacked-bar--empty" aria-hidden="true" />
                  <p>{copy.rooms.emptyRooms}</p>
                </div>
              )}
            </div>

            <div className="stats-ledger-block">
              <h3>{copy.rooms.ledgerHeading}</h3>
              {stats ? (
                <dl className="stats-ledger">
                  {ledgerRows.map((row) => (
                    <div className="stats-ledger__row" key={row.label}>
                      <dt>{row.label}</dt>
                      <dd className="num">{row.value}</dd>
                    </div>
                  ))}
                </dl>
              ) : (
                <div className="stats-chart-skeleton" aria-busy="true" />
              )}
            </div>
          </div>
        </div>
      </section>

      <section className="section section--band stats-privacy-section">
        <div className="wrap split-section">
          <div className="stats-privacy__copy">
            <h2>{copy.privacy.title}</h2>
            <p className="lede">{copy.privacy.description}</p>
            <p className="stats-privacy__note">{copy.privacy.contributorNote}</p>
            <p>
              <Link href={localePath(locale, '/privacy')} className="text-link">
                {copy.privacy.policyLink}
              </Link>
            </p>
          </div>

          <div
            className="table-wrap"
            tabIndex={0}
            role="region"
            aria-label={copy.privacy.title}
          >
            <table className="rule-table stats-privacy-table">
              <thead>
                <tr>
                  <th scope="col">{copy.privacy.colData}</th>
                  <th scope="col">{copy.privacy.colStatus}</th>
                </tr>
              </thead>
              <tbody>
                {privacyRows.map((row) => (
                  <tr key={row.label}>
                    <th scope="row">{row.label}</th>
                    <td className={row.counted ? 'rule-yes' : 'rule-no'}>
                      <span className="rule-badge">
                        {row.counted ? copy.privacy.counted : copy.privacy.never}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>
    </div>
  );
}
