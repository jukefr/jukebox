import { formatNumber, intlLocale } from '@/lib/i18n/format';
import type { Locale } from '@/lib/i18n/locales';

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

export type StatsBucket = {
  hour: string;
  tracks: number;
  rooms: number;
  peakListeners: number;
};

export type StatsSnapshot = {
  generatedAt: string;
  privacy: {
    aggregateOnly: true;
    retentionHours: number;
    cookies: false;
    personalData: false;
  };
  live: {
    listenersNow: number;
    activeRooms: number;
    liveRooms: number;
    playingRooms: number;
    openIdleRooms: number;
    standbyRooms: number;
    queuedTracksNow: number;
    activeContributors: number;
    providersNow: {
      youtube: number;
      soundcloud: number;
    };
  };
  totals: {
    since: string;
    roomsCreated: number;
    tracksAdded: number;
    songContributors: number;
    playlistVotesPassed: number;
    youtubeSearches: number;
    peakListeners: number;
    peakRooms: number;
    providers: {
      youtube: number;
      soundcloud: number;
    };
  };
  last24h: {
    tracksAdded: number;
    roomsCreated: number;
    peakListeners: number;
    buckets: StatsBucket[];
  };
};

function isNonNegNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function isValidIsoDate(value: unknown): value is string {
  return typeof value === 'string' && !Number.isNaN(Date.parse(value));
}

function isValidDayString(value: unknown): value is string {
  if (typeof value !== 'string' || !DAY_RE.test(value)) return false;
  return !Number.isNaN(Date.parse(`${value}T00:00:00Z`));
}

export function isStatsSnapshot(value: unknown): value is StatsSnapshot {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Record<string, unknown>;
  if (!isValidIsoDate(candidate.generatedAt)) return false;

  const privacy = candidate.privacy as Record<string, unknown> | undefined;
  const live = candidate.live as Record<string, unknown> | undefined;
  const totals = candidate.totals as Record<string, unknown> | undefined;
  const last24h = candidate.last24h as Record<string, unknown> | undefined;
  if (!privacy || typeof privacy !== 'object') return false;
  if (
    privacy.aggregateOnly !== true
    || !isNonNegNumber(privacy.retentionHours)
    || privacy.cookies !== false
    || privacy.personalData !== false
  ) {
    return false;
  }
  if (!live || typeof live !== 'object') return false;
  if (!totals || typeof totals !== 'object') return false;
  if (!last24h || typeof last24h !== 'object') return false;

  const liveProviders = live.providersNow as Record<string, unknown> | undefined;
  const totalProviders = totals.providers as Record<string, unknown> | undefined;
  if (!liveProviders || !totalProviders) return false;

  if (
    !isNonNegNumber(live.listenersNow)
    || !isNonNegNumber(live.activeRooms)
    || !isNonNegNumber(live.liveRooms)
    || !isNonNegNumber(live.playingRooms)
    || !isNonNegNumber(live.openIdleRooms)
    || !isNonNegNumber(live.standbyRooms)
    || !isNonNegNumber(live.queuedTracksNow)
    || !isNonNegNumber(live.activeContributors)
    || !isNonNegNumber(liveProviders.youtube)
    || !isNonNegNumber(liveProviders.soundcloud)
  ) {
    return false;
  }

  if (
    !isValidDayString(totals.since)
    || !isNonNegNumber(totals.roomsCreated)
    || !isNonNegNumber(totals.tracksAdded)
    || !isNonNegNumber(totals.songContributors)
    || !isNonNegNumber(totals.playlistVotesPassed)
    || !isNonNegNumber(totals.youtubeSearches)
    || !isNonNegNumber(totals.peakListeners)
    || !isNonNegNumber(totals.peakRooms)
    || !isNonNegNumber(totalProviders.youtube)
    || !isNonNegNumber(totalProviders.soundcloud)
  ) {
    return false;
  }

  if (
    !isNonNegNumber(last24h.tracksAdded)
    || !isNonNegNumber(last24h.roomsCreated)
    || !isNonNegNumber(last24h.peakListeners)
    || !Array.isArray(last24h.buckets)
  ) {
    return false;
  }

  return last24h.buckets.every((bucket) => {
    if (!bucket || typeof bucket !== 'object') return false;
    const b = bucket as Record<string, unknown>;
    return (
      typeof b.hour === 'string'
      && isNonNegNumber(b.tracks)
      && isNonNegNumber(b.rooms)
      && isNonNegNumber(b.peakListeners)
    );
  });
}

/**
 * Fetch the live aggregate snapshot from the loopback room service during SSR.
 * Returns null if the room service is restarting or unreachable so the page
 * renders cleanly with its unavailable state instead of crashing.
 */
export async function fetchServerStats(): Promise<StatsSnapshot | null> {
  const host = process.env.ROOM_HOST || '127.0.0.1';
  const port = process.env.ROOM_PORT || '3101';
  const url = `http://${host}:${port}/api/stats`;

  try {
    const response = await fetch(url, {
      cache: 'no-store',
      signal: AbortSignal.timeout(1500),
    });
    if (!response.ok) return null;
    const data: unknown = await response.json();
    return isStatsSnapshot(data) ? data : null;
  } catch {
    return null;
  }
}

/** Format an ISO UTC timestamp as HH:MM UTC deterministically across SSR and client. */
export function formatUtcTime(locale: Locale, iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat(intlLocale(locale), {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone: 'UTC',
  }).format(date);
}

/** Format an ISO UTC hour bucket as HH:00 deterministically across SSR and client. */
export function formatUtcHour(locale: Locale, iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat(intlLocale(locale), {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone: 'UTC',
  }).format(date);
}

/** Compute an integer share percentage (0..100) cleanly without NaN. */
export function sharePercent(part: number, total: number): number {
  if (!Number.isFinite(part) || !Number.isFinite(total) || total <= 0) return 0;
  return Math.round((part / total) * 100);
}

/**
 * Distribute integer percentages across parts using largest-remainder rounding
 * so positive totals always sum to exactly 100 and zero parts always stay 0.
 */
export function sharePercents(parts: number[]): number[] {
  const safe = parts.map((v) => (Number.isFinite(v) && v > 0 ? v : 0));
  const total = safe.reduce((sum, v) => sum + v, 0);
  if (total <= 0) return safe.map(() => 0);

  const exact = safe.map((v) => (v / total) * 100);
  const floors = exact.map((v) => Math.floor(v));
  let remainder = 100 - floors.reduce((sum, v) => sum + v, 0);

  const order = exact
    .map((v, index) => ({ index, frac: v - floors[index], weight: safe[index] }))
    .filter((entry) => entry.weight > 0)
    .sort((a, b) => b.frac - a.frac || b.weight - a.weight || a.index - b.index);

  for (let i = 0; i < remainder && i < order.length; i += 1) {
    floors[order[i].index] += 1;
  }
  return floors;
}

/** Format chart axis / peak numbers compactly above 10,000 so wide counts stay legible. */
export function formatAxisTick(locale: Locale, value: number): string {
  if (!Number.isFinite(value)) return '0';
  if (value >= 10_000) {
    return new Intl.NumberFormat(intlLocale(locale), {
      notation: 'compact',
      maximumFractionDigits: 1,
    }).format(value);
  }
  return formatNumber(locale, Math.round(value));
}

export type PluralForms = {
  one: string;
  other: string;
};

/** Pick the grammatical plural form (`one` / `other`) for a localized count. */
export function selectPlural(locale: Locale, forms: PluralForms, count: number): string {
  try {
    const rule = new Intl.PluralRules(intlLocale(locale)).select(count);
    if (rule === 'one') return forms.one;
  } catch {
    if (count === 1) return forms.one;
  }
  return forms.other;
}
