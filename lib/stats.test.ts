import { describe, expect, test } from 'bun:test';
import { spawn } from 'node:child_process';
import { readFile, rm, writeFile } from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { io as ioClient } from 'socket.io-client';

import { RoomStore } from '../server/rooms.js';
import {
  STATS_BUCKET_COUNT,
  STATS_HOUR_MS,
  StatsTracker,
  floorUtcHour,
  makeContributorSalt,
  recordRoomContributor,
} from '../server/stats.js';
import {
  formatAxisTick,
  formatUtcHour,
  formatUtcTime,
  isStatsSnapshot,
  selectPlural,
  sharePercent,
  sharePercents,
} from './stats';

const ROOT = path.resolve(import.meta.dirname, '..');

function makeVideoId(index: number) {
  return `sts${String(index).padStart(8, '0')}`;
}

async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      if (!addr || typeof addr === 'string') {
        srv.close(() => reject(new Error('no port')));
        return;
      }
      const { port } = addr;
      srv.close(() => resolve(port));
    });
  });
}

async function waitForHealth(port: number, timeoutMs = 15_000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/healthz`);
      if (res.ok) return;
    } catch {
      /* waiting */
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`room server on :${port} did not start`);
}

function emitAck<T = Record<string, unknown>>(
  socket: ReturnType<typeof ioClient>,
  event: string,
  payload: unknown,
  timeout = 10_000,
): Promise<T> {
  return new Promise((resolve, reject) => {
    socket.timeout(timeout).emit(event, payload, (error: unknown, response: T) => {
      if (error) reject(new Error(`${event} timed out`));
      else resolve(response);
    });
  });
}

function waitConnect(socket: ReturnType<typeof ioClient>) {
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('socket connect timeout')), 8000);
    socket.once('connect', () => {
      clearTimeout(timer);
      resolve();
    });
  });
}

describe('lib/stats helpers', () => {
  test('sharePercent handles zero totals and rounds cleanly', () => {
    expect(sharePercent(0, 0)).toBe(0);
    expect(sharePercent(5, 0)).toBe(0);
    expect(sharePercent(1, 3)).toBe(33);
    expect(sharePercent(2, 3)).toBe(67);
    expect(sharePercent(10, 10)).toBe(100);
  });

  test('sharePercents distributes largest remainders so positive totals always sum to 100', () => {
    expect(sharePercents([0, 0, 0])).toEqual([0, 0, 0]);
    expect(sharePercents([99, 101, 0])).toEqual([49, 51, 0]);
    expect(sharePercents([1, 1, 1])).toEqual([34, 33, 33]);
    expect(sharePercents([995, 5, 0])).toEqual([100, 0, 0]);
    for (const parts of [[99, 101, 0], [505, 495, 0], [1, 1, 1], [5, 2, 7]]) {
      const pcts = sharePercents(parts);
      expect(pcts.reduce((a, b) => a + b, 0)).toBe(100);
      parts.forEach((p, idx) => {
        if (p === 0) expect(pcts[idx]).toBe(0);
      });
    }
  });

  test('formatAxisTick and selectPlural format localized ticks and singular/plural forms', () => {
    expect(formatAxisTick('en', 1200)).toBe('1,200');
    expect(formatAxisTick('en', 1_600_000)).toBe('1.6m');
    expect(formatAxisTick('bn', 68)).toBe('৬৮');
    const forms = { one: '{count} track', other: '{count} tracks' };
    expect(selectPlural('en', forms, 0)).toBe('{count} tracks');
    expect(selectPlural('en', forms, 1)).toBe('{count} track');
    expect(selectPlural('en', forms, 2)).toBe('{count} tracks');
    expect(selectPlural('fr', { one: '{count} salon', other: '{count} salons' }, 0)).toBe('{count} salon');
    expect(selectPlural('fr', { one: '{count} salon', other: '{count} salons' }, 1)).toBe('{count} salon');
    expect(selectPlural('fr', { one: '{count} salon', other: '{count} salons' }, 2)).toBe('{count} salons');
  });

  test('formatUtcTime and formatUtcHour format deterministically in UTC', () => {
    expect(formatUtcTime('en', '2026-12-12T07:05:33.000Z')).toBe('07:05');
    expect(formatUtcHour('en', '2026-12-12T19:00:00.000Z')).toBe('19:00');
    expect(formatUtcTime('en', 'not-a-date')).toBe('');
  });

  test('isStatsSnapshot validates good snapshots and rejects malformed ones', () => {
    const tracker = new StatsTracker(Date.UTC(2026, 11, 12, 10, 30, 0));
    const snap = tracker.snapshot({ rooms: new Map(), presence: new Map(), isEntryActive: () => false });
    expect(isStatsSnapshot(snap)).toBe(true);
    expect(isStatsSnapshot(null)).toBe(false);
    expect(isStatsSnapshot({})).toBe(false);
    expect(isStatsSnapshot({ ...snap, generatedAt: 'not-a-date' })).toBe(false);
    expect(isStatsSnapshot({ ...snap, privacy: undefined })).toBe(false);
    expect(isStatsSnapshot({ ...snap, privacy: { ...snap.privacy, cookies: true } })).toBe(false);
    expect(isStatsSnapshot({ ...snap, totals: { ...snap.totals, since: 'not-a-day' } })).toBe(false);
    expect(isStatsSnapshot({ ...snap, live: { ...snap.live, listenersNow: -1 } })).toBe(false);
    expect(isStatsSnapshot({ ...snap, last24h: { ...snap.last24h, buckets: [{ hour: 'x', tracks: -2, rooms: 0, peakListeners: 0 }] } })).toBe(false);
  });
});

describe('StatsTracker and RoomStore privacy-preserving accounting', () => {
  test('counts rooms, tracks, providers, and deduplicates per-room contributors with isolated salts', async () => {
    const file = path.join(os.tmpdir(), `jukebox-stats-unit-${process.pid}-${Date.now()}.json`);
    const store = new RoomStore(file);
    try {
      const roomA = store.create({ hostId: 'user-alice-1234', hostName: 'SecretAlice' });
      const roomB = store.create({ hostId: 'user-alice-1234', hostName: 'SecretAlice' });

      // Room A and Room B must have distinct random salts (never linkable across rooms).
      expect(roomA.contributorSalt).toMatch(/^[a-f0-9]{32}$/);
      expect(roomB.contributorSalt).toMatch(/^[a-f0-9]{32}$/);
      expect(roomA.contributorSalt).not.toBe(roomB.contributorSalt);

      // Alice adds 2 YouTube tracks in room A -> counts once as contributor.
      store.addItem(roomA, {
        provider: 'youtube',
        sourceId: makeVideoId(1),
        sourceUrl: `https://www.youtube.com/watch?v=${makeVideoId(1)}`,
        embedUrl: '',
        thumbnail: '',
        title: 'Private Song Title 1',
        author: 'Hidden Artist',
        addedBy: 'user-alice-1234',
        addedByName: 'SecretAlice',
      });
      store.addItem(roomA, {
        provider: 'youtube',
        sourceId: makeVideoId(2),
        sourceUrl: `https://www.youtube.com/watch?v=${makeVideoId(2)}`,
        embedUrl: '',
        thumbnail: '',
        title: 'Private Song Title 2',
        author: 'Hidden Artist',
        addedBy: 'user-alice-1234',
        addedByName: 'SecretAlice',
      });

      // Duplicate track is rejected and must NOT increment totals.
      const dup = store.addItem(roomA, {
        provider: 'youtube',
        sourceId: makeVideoId(2),
        sourceUrl: `https://www.youtube.com/watch?v=${makeVideoId(2)}`,
        embedUrl: '',
        thumbnail: '',
        title: 'Private Song Title 2',
        author: 'Hidden Artist',
        addedBy: 'user-bob-567890',
        addedByName: 'SecretBob',
      });
      expect(dup.ok).toBe(false);

      // Bob adds a SoundCloud track in room A -> 2nd contributor in room A.
      store.addItem(roomA, {
        provider: 'soundcloud',
        sourceId: 'https://api.soundcloud.com/tracks/123456',
        sourceUrl: 'https://soundcloud.com/artist/track-one',
        embedUrl: '',
        thumbnail: '',
        title: 'Secret SoundCloud Track',
        author: 'SC Artist',
        addedBy: 'user-bob-567890',
        addedByName: 'SecretBob',
      });

      // Alice adds a track in room B -> counted independently inside room B with an unrelated digest.
      store.addItem(roomB, {
        provider: 'youtube',
        sourceId: makeVideoId(3),
        sourceUrl: `https://www.youtube.com/watch?v=${makeVideoId(3)}`,
        embedUrl: '',
        thumbnail: '',
        title: 'Room B Song',
        author: 'Artist',
        addedBy: 'user-alice-1234',
        addedByName: 'SecretAlice',
      });
      expect(roomA.contributorDigests[0]).not.toBe(roomB.contributorDigests[0]);

      const snap = store.statsSnapshot();
      expect(snap.live.activeRooms).toBe(2);
      expect(snap.live.standbyRooms).toBe(2);
      expect(snap.live.queuedTracksNow).toBe(4);
      expect(snap.live.activeContributors).toBe(3);
      expect(snap.live.providersNow).toEqual({ youtube: 3, soundcloud: 1 });
      expect(snap.totals.roomsCreated).toBe(2);
      expect(snap.totals.tracksAdded).toBe(4);
      expect(snap.totals.songContributors).toBe(3);
      expect(snap.totals.providers).toEqual({ youtube: 3, soundcloud: 1 });
      expect(snap.last24h.buckets).toHaveLength(STATS_BUCKET_COUNT);
      expect(snap.last24h.tracksAdded).toBe(4);
      expect(snap.last24h.roomsCreated).toBe(2);

      // Save to disk and verify stats block contains ZERO PII or identifiers.
      await store.saveNow();
      const persisted = JSON.parse(await readFile(file, 'utf8'));
      const statsJson = JSON.stringify(persisted.stats);
      expect(statsJson).not.toContain(roomA.code);
      expect(statsJson).not.toContain(roomB.code);
      expect(statsJson).not.toContain('SecretAlice');
      expect(statsJson).not.toContain('SecretBob');
      expect(statsJson).not.toContain('user-alice-1234');
      expect(statsJson).not.toContain('user-bob-567890');
      expect(statsJson).not.toContain('Private Song Title');
      expect(statsJson).not.toContain('Secret SoundCloud Track');
      expect(statsJson).not.toContain(roomA.contributorSalt);

      // Expire room A -> its salt and digests are deleted, while cumulative integer totals remain.
      roomA.updatedAt = Date.now() - 49 * 60 * 60 * 1000;
      expect(store.prune()).toBe(1);
      const afterPrune = store.statsSnapshot();
      expect(afterPrune.live.activeRooms).toBe(1);
      expect(afterPrune.live.activeContributors).toBe(1);
      expect(afterPrune.totals.roomsCreated).toBe(2);
      expect(afterPrune.totals.tracksAdded).toBe(4);
      expect(afterPrune.totals.songContributors).toBe(3);
    } finally {
      if (store.saveTimer) {
        clearTimeout(store.saveTimer);
        store.saveTimer = null;
      }
      if (store.saving) await store.saving.catch(() => {});
      await rm(file, { force: true });
    }
  });

  test('seeds honest baseline stats when loading a legacy rooms.json without a stats block', async () => {
    const file = path.join(os.tmpdir(), `jukebox-stats-legacy-${process.pid}-${Date.now()}.json`);
    const now = Date.now();
    const store = new RoomStore(file);
    try {
      await writeFile(
        file,
        JSON.stringify({
          version: 1,
          rooms: [
            {
              code: 'LEG001',
              name: "Legacy's room",
              hostId: 'legacy-host-0001',
              hostName: 'Legacy',
              createdAt: now - 3 * STATS_HOUR_MS,
              updatedAt: now - 10_000,
              nowPlaying: {
                id: 'leg-1',
                provider: 'youtube',
                sourceId: makeVideoId(10),
                sourceUrl: `https://www.youtube.com/watch?v=${makeVideoId(10)}`,
                embedUrl: '',
                thumbnail: '',
                title: 'Legacy YT',
                author: 'A',
                addedBy: 'legacy-host-0001',
                addedByName: 'Legacy',
                addedAt: now - 2 * STATS_HOUR_MS,
              },
              playback: { playing: false, position: 0, at: now - 10_000 },
              queue: [
                {
                  id: 'leg-2',
                  provider: 'soundcloud',
                  sourceId: 'https://api.soundcloud.com/tracks/555555',
                  sourceUrl: 'https://soundcloud.com/legacy/song',
                  embedUrl: '',
                  thumbnail: '',
                  title: 'Legacy SC',
                  author: 'B',
                  addedBy: 'legacy-guest-0002',
                  addedByName: 'Guest',
                  addedAt: now - STATS_HOUR_MS,
                },
              ],
              shuffle: false,
              shuffleBackup: [],
            },
          ],
        }),
      );

      await store.load();
      const snap = store.statsSnapshot({ now });
      expect(snap.live.activeRooms).toBe(1);
      expect(snap.live.queuedTracksNow).toBe(2);
      expect(snap.live.activeContributors).toBe(2);
      expect(snap.totals.roomsCreated).toBe(1);
      expect(snap.totals.tracksAdded).toBe(2);
      expect(snap.totals.songContributors).toBe(2);
      expect(snap.totals.providers).toEqual({ youtube: 1, soundcloud: 1 });
      expect(snap.last24h.tracksAdded).toBe(2);
      expect(snap.last24h.roomsCreated).toBe(1);
    } finally {
      if (store.saveTimer) {
        clearTimeout(store.saveTimer);
        store.saveTimer = null;
      }
      if (store.saving) await store.saving.catch(() => {});
      await rm(file, { force: true });
    }
  });

  test('recordRoomContributor stops incrementing once the per-room digest cap is reached', () => {
    const digests = Array.from({ length: 10_000 }, (_, i) => i.toString(16).padStart(16, '0'));
    const room = { contributorSalt: makeContributorSalt(), contributorDigests: digests };
    expect(recordRoomContributor(room, 'brand-new-user-12345')).toBe(false);
    expect(room.contributorDigests).toHaveLength(10_000);
  });

  test('recordListenersSnapshot preserves hourly peaks across UTC hour rollovers after listeners leave', () => {
    const hour14 = Date.UTC(2026, 11, 12, 14, 50, 0);
    const hour15Mid = Date.UTC(2026, 11, 12, 15, 10, 0);
    const hour15Late = Date.UTC(2026, 11, 12, 15, 55, 0);
    const tracker = new StatsTracker(hour14);

    expect(tracker.recordListenersSnapshot(10, 3, hour14)).toBe(true);
    // Steady-state sample within same hour should not trigger unnecessary saves.
    expect(tracker.recordListenersSnapshot(10, 3, hour14 + 60_000)).toBe(false);
    // Sample after UTC hour rollover records the ongoing peak into hour 15.
    expect(tracker.recordListenersSnapshot(10, 3, hour15Mid)).toBe(true);

    // Even after everyone disconnects before 15:55, both hour 14 and hour 15 retain peak 10.
    const snap = tracker.snapshot({
      rooms: new Map(),
      presence: new Map(),
      isEntryActive: () => false,
      now: hour15Late,
    });
    const b14 = snap.last24h.buckets.find((b) => b.hour === '2026-12-12T14:00:00.000Z');
    const b15 = snap.last24h.buckets.find((b) => b.hour === '2026-12-12T15:00:00.000Z');
    expect(b14?.peakListeners).toBe(10);
    expect(b15?.peakListeners).toBe(10);
    expect(snap.last24h.peakListeners).toBe(10);
  });

  test('prunes hourly buckets older than 24 hours and clamps invalid persisted fields', () => {
    const now = Date.UTC(2026, 11, 12, 15, 20, 0);
    const currentHour = floorUtcHour(now);
    const tracker = new StatsTracker(now);
    tracker.load(
      {
        version: 1,
        since: 'not-a-date',
        totals: {
          roomsCreated: -5,
          tracksAdded: Number.NaN,
          songContributors: 4.9,
          youtubeTracksAdded: 3,
          soundcloudTracksAdded: 2,
          peakListeners: -10,
        },
        hourly: [
          { hour: currentHour - 30 * STATS_HOUR_MS, tracks: 99, rooms: 9, peakListeners: 99 },
          { hour: currentHour - 2 * STATS_HOUR_MS, tracks: 7, rooms: 1, peakListeners: 4 },
        ],
      },
      new Map(),
      now,
    );

    const snap = tracker.snapshot({ rooms: new Map(), presence: new Map(), isEntryActive: () => false, now });
    expect(snap.totals.since).toBe('2026-12-12');
    expect(snap.totals.roomsCreated).toBe(0);
    expect(snap.totals.tracksAdded).toBe(5);
    expect(snap.totals.songContributors).toBe(4);
    expect(snap.totals.peakListeners).toBe(0);
    expect(snap.last24h.tracksAdded).toBe(7);
    expect(snap.last24h.roomsCreated).toBe(1);
    expect(snap.last24h.peakListeners).toBe(4);
    expect(snap.last24h.buckets).toHaveLength(24);
  });
});

describe('Room server GET /api/stats integration and zero-PII contract', () => {
  test('tracks live listeners, rooms, tracks, searches, and restart persistence with zero PII leakage', async () => {
    const port = await freePort();
    const roomsFile = path.join(os.tmpdir(), `jukebox-stats-srv-${process.pid}-${Date.now()}.json`);
    const base = `http://127.0.0.1:${port}`;

    const startServer = () =>
      spawn(process.execPath, ['server/index.js'], {
        cwd: ROOT,
        env: {
          ...process.env,
          NODE_ENV: 'production',
          ROOM_PORT: String(port),
          ROOM_HOST: '127.0.0.1',
          ROOMS_FILE: roomsFile,
          JUKEBOX_MEDIA_FIXTURES: '1',
          ROOM_HOST_GRACE_MS: '1500',
        },
        stdio: 'ignore',
      });

    const stopServer = (child: ReturnType<typeof spawn>) =>
      new Promise<void>((resolve) => {
        if (child.exitCode !== null) {
          resolve();
          return;
        }
        const timer = setTimeout(() => {
          child.kill('SIGKILL');
          resolve();
        }, 5000);
        child.once('exit', () => {
          clearTimeout(timer);
          resolve();
        });
        child.kill('SIGTERM');
      });

    let srv = startServer();
    try {
      await waitForHealth(port);

      // Fresh server starts cleanly at zero with Cache-Control: no-store.
      const emptyRes = await fetch(`${base}/api/stats`);
      expect(emptyRes.status).toBe(200);
      expect(emptyRes.headers.get('cache-control')).toContain('no-store');
      const emptyStats = await emptyRes.json();
      expect(isStatsSnapshot(emptyStats)).toBe(true);
      expect(emptyStats.live.listenersNow).toBe(0);
      expect(emptyStats.live.activeRooms).toBe(0);

      // Create a room with distinctive private-looking strings.
      const hostId = 'priv-host-99887766';
      const guestId = 'priv-guest-11223344';
      const created = await fetch(`${base}/api/rooms`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: 'ConfidentialAlice', userId: hostId }),
      }).then((r) => r.json());
      const code = created.code as string;

      const hostTab1 = ioClient(base, { transports: ['websocket'], forceNew: true, reconnection: false });
      const hostTab2 = ioClient(base, { transports: ['websocket'], forceNew: true, reconnection: false });
      const guestSock = ioClient(base, { transports: ['websocket'], forceNew: true, reconnection: false });
      await Promise.all([waitConnect(hostTab1), waitConnect(hostTab2), waitConnect(guestSock)]);

      const joinRes = await emitAck<{ ok: boolean; state: Record<string, unknown> }>(hostTab1, 'join', {
        code,
        userId: hostId,
        name: 'ConfidentialAlice',
      });
      expect(joinRes.ok).toBe(true);
      // Internal contributor metadata must NEVER leak into roomState.
      expect('contributorSalt' in joinRes.state).toBe(false);
      expect('contributorDigests' in joinRes.state).toBe(false);

      await emitAck(hostTab2, 'join', { code, userId: hostId, name: 'ConfidentialAlice' });
      await emitAck(guestSock, 'join', { code, userId: guestId, name: 'ConfidentialBob' });

      // 2 tabs for host + 1 tab for guest => 2 live listeners (deduplicated per user in room).
      const joinedStats = await fetch(`${base}/api/stats`).then((r) => r.json());
      expect(joinedStats.live.listenersNow).toBe(2);
      expect(joinedStats.live.activeRooms).toBe(1);
      expect(joinedStats.live.liveRooms).toBe(1);
      expect(joinedStats.live.openIdleRooms).toBe(1);
      expect(joinedStats.live.playingRooms).toBe(0);

      // Search YouTube and add YouTube + SoundCloud tracks from both participants.
      const searchRes = await emitAck<{ ok: boolean }>(guestSock, 'search:youtube', { query: 'rick astley' });
      expect(searchRes.ok).toBe(true);
      await emitAck(guestSock, 'queue:add', { url: 'https://www.youtube.com/watch?v=aqz-KE-bpKQ' });
      await emitAck(hostTab1, 'queue:add', { url: 'https://soundcloud.com/forss/flickermood' });
      await emitAck(guestSock, 'queue:add', { url: 'https://youtu.be/dQw4w9WgXcQ' });

      const activeRaw = await fetch(`${base}/api/stats`).then((r) => r.text());
      const activeStats = JSON.parse(activeRaw);
      expect(activeStats.live.playingRooms).toBe(1);
      expect(activeStats.live.openIdleRooms).toBe(0);
      expect(activeStats.live.queuedTracksNow).toBe(3);
      expect(activeStats.live.activeContributors).toBe(2);
      expect(activeStats.live.providersNow).toEqual({ youtube: 2, soundcloud: 1 });
      expect(activeStats.totals.roomsCreated).toBe(1);
      expect(activeStats.totals.tracksAdded).toBe(3);
      expect(activeStats.totals.songContributors).toBe(2);
      expect(activeStats.totals.youtubeSearches).toBe(1);
      expect(activeStats.totals.peakListeners).toBe(2);
      expect(activeStats.totals.providers).toEqual({ youtube: 2, soundcloud: 1 });

      // Strict privacy audit: none of the sensitive strings may appear anywhere in /api/stats.
      for (const forbidden of [
        code,
        'ConfidentialAlice',
        'ConfidentialBob',
        hostId,
        guestId,
        'Big Buck Bunny',
        'Never Gonna Give You Up',
        'Flickermood',
        'aqz-KE-bpKQ',
        'dQw4w9WgXcQ',
        'rick astley',
        'contributorSalt',
        'contributorDigests',
      ]) {
        expect(activeRaw).not.toContain(forbidden);
      }

      hostTab1.disconnect();
      hostTab2.disconnect();
      guestSock.disconnect();
      await new Promise((r) => setTimeout(r, 150));

      const afterLeave = await fetch(`${base}/api/stats`).then((r) => r.json());
      expect(afterLeave.live.listenersNow).toBe(0);
      expect(afterLeave.live.standbyRooms).toBe(1);
      expect(afterLeave.totals.peakListeners).toBe(2);

      // Restart server and confirm aggregate counters survive cleanly.
      await stopServer(srv);
      srv = startServer();
      await waitForHealth(port);

      const restarted = await fetch(`${base}/api/stats`).then((r) => r.json());
      expect(restarted.live.activeRooms).toBe(1);
      expect(restarted.live.queuedTracksNow).toBe(3);
      expect(restarted.totals.roomsCreated).toBe(1);
      expect(restarted.totals.tracksAdded).toBe(3);
      expect(restarted.totals.songContributors).toBe(2);
      expect(restarted.totals.youtubeSearches).toBe(1);
      expect(restarted.totals.peakListeners).toBe(2);
    } finally {
      await stopServer(srv);
      await rm(roomsFile, { force: true });
    }
  });
});
