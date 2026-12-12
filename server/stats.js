import { createHmac, randomBytes } from 'node:crypto';

export const STATS_HOUR_MS = 60 * 60 * 1000;
export const STATS_BUCKET_COUNT = 24;
export const ROOM_RETENTION_HOURS = 48;

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const DIGEST_RE = /^[a-f0-9]{16}$/;
const SALT_RE = /^[a-f0-9]{32}$/;
const MAX_ROOM_CONTRIBUTORS = 10_000;

export function utcDayString(ms = Date.now()) {
  const safe = Number.isFinite(ms) ? ms : Date.now();
  return new Date(safe).toISOString().slice(0, 10);
}

export function floorUtcHour(ms = Date.now()) {
  const safe = Number.isFinite(ms) ? ms : Date.now();
  return Math.floor(safe / STATS_HOUR_MS) * STATS_HOUR_MS;
}

function nonNegInt(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : fallback;
}

export function makeContributorSalt() {
  return randomBytes(16).toString('hex');
}

export function hashRoomContributor(salt, userId) {
  if (typeof salt !== 'string' || !salt) return '';
  if (typeof userId !== 'string') return '';
  const trimmed = userId.trim();
  if (!trimmed || trimmed === 'unknown') return '';
  return createHmac('sha256', salt).update(trimmed).digest('hex').slice(0, 16);
}

/**
 * Normalize per-room contributor digests. Each room holds its own ephemeral
 * 128-bit random salt and truncated HMAC digests so we can count distinct
 * contributors inside that room without linking anyone across rooms. Both the
 * salt and digests disappear automatically when the room expires after 48h.
 */
export function initRoomContributors(raw, items = []) {
  const salt = typeof raw?.contributorSalt === 'string' && SALT_RE.test(raw.contributorSalt)
    ? raw.contributorSalt
    : makeContributorSalt();

  const digests = [];
  const seen = new Set();

  if (Array.isArray(raw?.contributorDigests)) {
    for (const entry of raw.contributorDigests) {
      if (typeof entry === 'string' && DIGEST_RE.test(entry) && !seen.has(entry)) {
        seen.add(entry);
        digests.push(entry);
        if (digests.length >= MAX_ROOM_CONTRIBUTORS) break;
      }
    }
  }

  for (const item of items) {
    if (digests.length >= MAX_ROOM_CONTRIBUTORS) break;
    const digest = hashRoomContributor(salt, item?.addedBy);
    if (digest && !seen.has(digest)) {
      seen.add(digest);
      digests.push(digest);
    }
  }

  return { contributorSalt: salt, contributorDigests: digests };
}

export function recordRoomContributor(room, userId) {
  if (!room || typeof room !== 'object') return false;
  if (typeof room.contributorSalt !== 'string' || !SALT_RE.test(room.contributorSalt)) {
    room.contributorSalt = makeContributorSalt();
  }
  if (!Array.isArray(room.contributorDigests)) {
    room.contributorDigests = [];
  }
  const digest = hashRoomContributor(room.contributorSalt, userId);
  if (!digest) return false;
  if (room.contributorDigests.includes(digest)) return false;
  if (room.contributorDigests.length >= MAX_ROOM_CONTRIBUTORS) return false;
  room.contributorDigests.push(digest);
  return true;
}

/**
 * Privacy-preserving aggregate stats tracker.
 *
 * Stores only plain integer counters, a coarse UTC start day (YYYY-MM-DD), and
 * 24 UTC hourly aggregate buckets. Never stores user IDs, hashes, display
 * names, room codes, room names, track titles, URLs, search queries, or IPs.
 */
export class StatsTracker {
  constructor(now = Date.now()) {
    this.since = utcDayString(now);
    this.totals = {
      roomsCreated: 0,
      tracksAdded: 0,
      songContributors: 0,
      playlistVotesPassed: 0,
      youtubeTracksAdded: 0,
      soundcloudTracksAdded: 0,
      youtubeSearches: 0,
      peakListeners: 0,
      peakRooms: 0,
    };
    /** @type {Map<number, { tracks: number, rooms: number, peakListeners: number }>} */
    this.hourly = new Map();
  }

  #ensureBucket(hourMs) {
    let bucket = this.hourly.get(hourMs);
    if (!bucket) {
      bucket = { tracks: 0, rooms: 0, peakListeners: 0 };
      this.hourly.set(hourMs, bucket);
    }
    return bucket;
  }

  pruneHourly(now = Date.now()) {
    const currentHour = floorUtcHour(now);
    const earliest = currentHour - (STATS_BUCKET_COUNT - 1) * STATS_HOUR_MS;
    const latest = currentHour + STATS_HOUR_MS;
    for (const hour of [...this.hourly.keys()]) {
      if (hour < earliest || hour > latest) {
        this.hourly.delete(hour);
      }
    }
  }

  /**
   * Load persisted aggregate stats from disk, or seed honest initial counts
   * from already-loaded rooms when upgrading an older rooms.json.
   *
   * @param {unknown} rawStats
   * @param {Map<string, object>} loadedRooms
   * @param {number} now
   * @returns {boolean} true if initial stats were synthesized and should be saved
   */
  load(rawStats, loadedRooms = new Map(), now = Date.now()) {
    this.hourly.clear();
    const currentHour = floorUtcHour(now);
    const earliestWindow = currentHour - (STATS_BUCKET_COUNT - 1) * STATS_HOUR_MS;

    if (rawStats && typeof rawStats === 'object') {
      const totals = rawStats.totals && typeof rawStats.totals === 'object' ? rawStats.totals : {};
      const youtubeTracksAdded = nonNegInt(totals.youtubeTracksAdded);
      const soundcloudTracksAdded = nonNegInt(totals.soundcloudTracksAdded);
      const tracksAdded = Math.max(nonNegInt(totals.tracksAdded), youtubeTracksAdded + soundcloudTracksAdded);

      this.since = typeof rawStats.since === 'string' && DAY_RE.test(rawStats.since)
        ? rawStats.since
        : utcDayString(now);

      this.totals = {
        roomsCreated: Math.max(nonNegInt(totals.roomsCreated), loadedRooms.size),
        tracksAdded,
        songContributors: nonNegInt(totals.songContributors),
        playlistVotesPassed: nonNegInt(totals.playlistVotesPassed),
        youtubeTracksAdded,
        soundcloudTracksAdded,
        youtubeSearches: nonNegInt(totals.youtubeSearches),
        peakListeners: nonNegInt(totals.peakListeners),
        peakRooms: Math.max(nonNegInt(totals.peakRooms), loadedRooms.size),
      };

      if (Array.isArray(rawStats.hourly)) {
        for (const entry of rawStats.hourly) {
          if (!entry || typeof entry !== 'object') continue;
          const rawHour = typeof entry.hour === 'string' ? Date.parse(entry.hour) : Number(entry.hour);
          if (!Number.isFinite(rawHour)) continue;
          const hour = floorUtcHour(rawHour);
          if (hour < earliestWindow || hour > currentHour + STATS_HOUR_MS) continue;
          const bucket = this.#ensureBucket(hour);
          bucket.tracks = Math.max(bucket.tracks, nonNegInt(entry.tracks));
          bucket.rooms = Math.max(bucket.rooms, nonNegInt(entry.rooms));
          bucket.peakListeners = Math.max(bucket.peakListeners, nonNegInt(entry.peakListeners));
        }
      }
      this.pruneHourly(now);
      return false;
    }

    // Legacy rooms.json with no stats block: seed honest baseline totals from
    // currently active rooms without retaining any identifiers.
    let earliestCreated = now;
    let tracksAdded = 0;
    let youtubeTracksAdded = 0;
    let soundcloudTracksAdded = 0;
    let songContributors = 0;

    for (const room of loadedRooms.values()) {
      if (Number.isFinite(room.createdAt) && room.createdAt > 0 && room.createdAt < earliestCreated) {
        earliestCreated = room.createdAt;
      }
      if (Number.isFinite(room.createdAt)) {
        const roomHour = floorUtcHour(room.createdAt);
        if (roomHour >= earliestWindow && roomHour <= currentHour) {
          this.#ensureBucket(roomHour).rooms += 1;
        }
      }

      if (Array.isArray(room.contributorDigests)) {
        songContributors += room.contributorDigests.length;
      }

      const items = [
        ...(room.nowPlaying ? [room.nowPlaying] : []),
        ...(Array.isArray(room.queue) ? room.queue : []),
      ];
      for (const item of items) {
        tracksAdded += 1;
        if (item.provider === 'soundcloud') soundcloudTracksAdded += 1;
        else youtubeTracksAdded += 1;

        if (Number.isFinite(item.addedAt)) {
          const itemHour = floorUtcHour(item.addedAt);
          if (itemHour >= earliestWindow && itemHour <= currentHour) {
            this.#ensureBucket(itemHour).tracks += 1;
          }
        }
      }
    }

    this.since = utcDayString(loadedRooms.size > 0 ? earliestCreated : now);
    this.totals = {
      roomsCreated: loadedRooms.size,
      tracksAdded,
      songContributors,
      playlistVotesPassed: 0,
      youtubeTracksAdded,
      soundcloudTracksAdded,
      youtubeSearches: 0,
      peakListeners: 0,
      peakRooms: loadedRooms.size,
    };
    this.pruneHourly(now);
    return loadedRooms.size > 0;
  }

  recordRoomCreated(activeRoomCount, now = Date.now()) {
    const hour = floorUtcHour(now);
    this.totals.roomsCreated += 1;
    this.totals.peakRooms = Math.max(this.totals.peakRooms, nonNegInt(activeRoomCount));
    this.#ensureBucket(hour).rooms += 1;
    this.pruneHourly(now);
  }

  recordTracksAdded({ youtube = 0, soundcloud = 0, newContributors = 0 }, now = Date.now()) {
    const yt = nonNegInt(youtube);
    const sc = nonNegInt(soundcloud);
    const added = yt + sc;
    const contributors = nonNegInt(newContributors);
    if (added === 0 && contributors === 0) return;

    this.totals.youtubeTracksAdded += yt;
    this.totals.soundcloudTracksAdded += sc;
    this.totals.tracksAdded += added;
    this.totals.songContributors += contributors;

    if (added > 0) {
      const hour = floorUtcHour(now);
      this.#ensureBucket(hour).tracks += added;
      this.pruneHourly(now);
    }
  }

  recordPlaylistVotePassed() {
    this.totals.playlistVotesPassed += 1;
  }

  recordYoutubeSearch() {
    this.totals.youtubeSearches += 1;
  }

  /**
   * Record a concurrent listener observation. Returns true only when an all-time
   * or current-hour peak increased, avoiding unnecessary disk writes.
   */
  recordListenersSnapshot(listenersNow, activeRoomCount = 0, now = Date.now()) {
    const listeners = nonNegInt(listenersNow);
    const rooms = nonNegInt(activeRoomCount);
    let changed = false;

    if (listeners > this.totals.peakListeners) {
      this.totals.peakListeners = listeners;
      changed = true;
    }
    if (rooms > this.totals.peakRooms) {
      this.totals.peakRooms = rooms;
      changed = true;
    }
    if (listeners > 0) {
      const hour = floorUtcHour(now);
      const bucket = this.#ensureBucket(hour);
      if (listeners > bucket.peakListeners) {
        bucket.peakListeners = listeners;
        changed = true;
      }
      this.pruneHourly(now);
    }
    return changed;
  }

  toJSON(now = Date.now()) {
    this.pruneHourly(now);
    const hourly = [...this.hourly.entries()]
      .sort((a, b) => a[0] - b[0])
      .filter(([, bucket]) => bucket.tracks > 0 || bucket.rooms > 0 || bucket.peakListeners > 0)
      .map(([hour, bucket]) => ({
        hour,
        tracks: bucket.tracks,
        rooms: bucket.rooms,
        peakListeners: bucket.peakListeners,
      }));

    return {
      version: 1,
      since: this.since,
      totals: { ...this.totals },
      hourly,
    };
  }

  /**
   * Produce the public, strictly aggregate stats payload for GET /api/stats.
   */
  snapshot({ rooms, presence, isEntryActive, now = Date.now() }) {
    let listenersNow = 0;
    let activeRooms = 0;
    let liveRooms = 0;
    let playingRooms = 0;
    let openIdleRooms = 0;
    let standbyRooms = 0;
    let queuedTracksNow = 0;
    let activeContributors = 0;
    let ytNow = 0;
    let scNow = 0;

    const checkActive = typeof isEntryActive === 'function' ? isEntryActive : () => false;

    for (const room of rooms.values()) {
      activeRooms += 1;

      const roomPresence = presence?.get(room.code);
      let roomListeners = 0;
      if (roomPresence) {
        for (const entry of roomPresence.values()) {
          if (checkActive(entry)) roomListeners += 1;
        }
      }

      listenersNow += roomListeners;
      if (roomListeners > 0) {
        liveRooms += 1;
        if (room.nowPlaying && room.playback?.playing) {
          playingRooms += 1;
        } else {
          openIdleRooms += 1;
        }
      } else {
        standbyRooms += 1;
      }

      if (room.nowPlaying) {
        queuedTracksNow += 1;
        if (room.nowPlaying.provider === 'soundcloud') scNow += 1;
        else ytNow += 1;
      }
      if (Array.isArray(room.queue)) {
        for (const item of room.queue) {
          queuedTracksNow += 1;
          if (item?.provider === 'soundcloud') scNow += 1;
          else ytNow += 1;
        }
      }

      if (Array.isArray(room.contributorDigests)) {
        activeContributors += room.contributorDigests.length;
      }
    }

    const currentHour = floorUtcHour(now);
    const startHour = currentHour - (STATS_BUCKET_COUNT - 1) * STATS_HOUR_MS;
    const buckets = [];
    let tracks24h = 0;
    let rooms24h = 0;
    let peakListeners24h = 0;

    for (let i = 0; i < STATS_BUCKET_COUNT; i += 1) {
      const hourMs = startHour + i * STATS_HOUR_MS;
      const stored = this.hourly.get(hourMs);
      const tracks = stored ? stored.tracks : 0;
      const roomsCreated = stored ? stored.rooms : 0;
      const peakListeners = hourMs === currentHour
        ? Math.max(stored ? stored.peakListeners : 0, listenersNow)
        : (stored ? stored.peakListeners : 0);

      tracks24h += tracks;
      rooms24h += roomsCreated;
      if (peakListeners > peakListeners24h) peakListeners24h = peakListeners;

      buckets.push({
        hour: new Date(hourMs).toISOString(),
        tracks,
        rooms: roomsCreated,
        peakListeners,
      });
    }

    const peakListeners = Math.max(this.totals.peakListeners, listenersNow);
    const peakRooms = Math.max(this.totals.peakRooms, activeRooms);
    const songContributors = Math.max(this.totals.songContributors, activeContributors);
    const totalYoutube = Math.max(this.totals.youtubeTracksAdded, ytNow);
    const totalSoundcloud = Math.max(this.totals.soundcloudTracksAdded, scNow);
    const totalTracksAdded = Math.max(this.totals.tracksAdded, totalYoutube + totalSoundcloud);

    return {
      generatedAt: new Date(now).toISOString(),
      privacy: {
        aggregateOnly: true,
        retentionHours: ROOM_RETENTION_HOURS,
        cookies: false,
        personalData: false,
      },
      live: {
        listenersNow,
        activeRooms,
        liveRooms,
        playingRooms,
        openIdleRooms,
        standbyRooms,
        queuedTracksNow,
        activeContributors,
        providersNow: {
          youtube: ytNow,
          soundcloud: scNow,
        },
      },
      totals: {
        since: this.since,
        roomsCreated: Math.max(this.totals.roomsCreated, activeRooms),
        tracksAdded: totalTracksAdded,
        songContributors,
        playlistVotesPassed: this.totals.playlistVotesPassed,
        youtubeSearches: this.totals.youtubeSearches,
        peakListeners,
        peakRooms,
        providers: {
          youtube: totalYoutube,
          soundcloud: totalSoundcloud,
        },
      },
      last24h: {
        tracksAdded: tracks24h,
        roomsCreated: rooms24h,
        peakListeners: peakListeners24h,
        buckets,
      },
    };
  }
}
