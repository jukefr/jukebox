import { describe, expect, test } from 'bun:test';
import { spawn } from 'node:child_process';
import { readFile, rm, writeFile } from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { io as ioClient } from 'socket.io-client';

import { MAX_QUEUE, RoomStore } from '../server/rooms.js';

type RoomItem = {
  id: string;
  sourceId: string;
  thumbnail?: string;
};

type RoomShape = {
  code: string;
  nowPlaying: RoomItem | null;
  queue: RoomItem[];
  shuffleBackup: string[];
  playback: { playing: boolean; position: number; at: number };
};

function makeVideoId(index: number) {
  return `vid${String(index).padStart(8, '0')}`;
}

describe('RoomStore queue limits and playback', () => {
  test('removes the old 100-item playlist cap and supports large queues', () => {
    expect(MAX_QUEUE).toBe(Infinity);
    const store = new RoomStore(path.join(os.tmpdir(), `jukebox-rooms-mem-${process.pid}.json`));
    const room = store.create({ hostId: 'host-12345678', hostName: 'Host' }) as unknown as RoomShape;

    for (let i = 0; i < 220; i += 1) {
      const id = makeVideoId(i);
      const res = store.addItem(room, {
        provider: 'youtube',
        sourceId: id,
        sourceUrl: `https://www.youtube.com/watch?v=${id}`,
        embedUrl: '',
        thumbnail: `https://i.ytimg.com/vi/${id}/mqdefault.jpg`,
        title: `Track ${i}`,
        author: 'Artist',
        addedBy: 'host-12345678',
        addedByName: 'Host',
      });
      expect(res.ok).toBe(true);
    }

    expect(room.nowPlaying?.sourceId).toBe(makeVideoId(0));
    expect(room.queue).toHaveLength(219);

    // Duplicates are still rejected even with a large queue.
    const dup = store.addItem(room, {
      provider: 'youtube',
      sourceId: makeVideoId(150),
      sourceUrl: `https://www.youtube.com/watch?v=${makeVideoId(150)}`,
      embedUrl: '',
      thumbnail: '',
      title: 'Duplicate',
      author: 'Artist',
      addedBy: 'host-12345678',
      addedByName: 'Host',
    });
    expect(dup.ok).toBe(false);

    // Shuffle and restore preserve all 219 queued tracks.
    const originalOrder = room.queue.map((item) => item.id);
    store.setShuffle(room, true);
    expect(room.queue).toHaveLength(219);
    store.setShuffle(room, false);
    expect(room.queue.map((item) => item.id)).toEqual(originalOrder);

    // Reorder works on large queues.
    const reversed = [...originalOrder].reverse();
    expect(store.reorderQueue(room, reversed)).toBe(true);
    expect(room.queue[0].id).toBe(reversed[0]);
  });

  test('does not cap long stream playback positions at 12 hours', () => {
    const store = new RoomStore(path.join(os.tmpdir(), `jukebox-rooms-pos-${process.pid}.json`));
    const room = store.create({ hostId: 'host-12345678', hostName: 'Host' });
    store.addItem(room, {
      provider: 'youtube',
      sourceId: makeVideoId(1),
      sourceUrl: `https://www.youtube.com/watch?v=${makeVideoId(1)}`,
      embedUrl: '',
      thumbnail: '',
      title: '24h mix',
      author: 'DJ',
      addedBy: 'host-12345678',
      addedByName: 'Host',
    });

    const twentyHours = 20 * 60 * 60;
    store.setPlayback(room, { playing: true, position: twentyHours });
    expect(room.playback.position).toBe(twentyHours);

    store.setPlayback(room, { playing: false, position: -5 });
    expect(room.playback.position).toBe(0);

    store.setPlayback(room, { playing: false, position: Number.NaN });
    expect(room.playback.position).toBe(0);
  });

  test('persists and reloads rooms with more than 100 tracks', async () => {
    const file = path.join(os.tmpdir(), `jukebox-rooms-persist-${process.pid}-${Date.now()}.json`);
    try {
      const store = new RoomStore(file);
      const room = store.create({ hostId: 'host-12345678', hostName: 'Host' });
      for (let i = 0; i < 130; i += 1) {
        const id = makeVideoId(i);
        store.addItem(room, {
          provider: 'youtube',
          sourceId: id,
          sourceUrl: `https://www.youtube.com/watch?v=${id}`,
          embedUrl: '',
          thumbnail: '',
          title: `Track ${i}`,
          author: 'Artist',
          addedBy: 'host-12345678',
          addedByName: 'Host',
        });
      }
      await store.saveNow();

      const reloaded = new RoomStore(file);
      await reloaded.load();
      const loadedRoom = reloaded.get(room.code) as unknown as RoomShape | null;
      expect(loadedRoom).not.toBeNull();
      expect(loadedRoom?.nowPlaying?.sourceId).toBe(makeVideoId(0));
      expect(loadedRoom?.queue).toHaveLength(129);
    } finally {
      await rm(file, { force: true });
    }
  });

  test('prunes lastPlaybackSave entries for expired rooms and serializes concurrent saveNow calls', async () => {
    const file = path.join(os.tmpdir(), `jukebox-rooms-prune-${process.pid}-${Date.now()}.json`);
    try {
      const store = new RoomStore(file);
      const expired = store.create({ hostId: 'host-12345678', hostName: 'Host' });
      const active = store.create({ hostId: 'host-87654321', hostName: 'Active' });

      store.setPlayback(expired, { playing: false, position: 10 });
      store.setPlayback(active, { playing: false, position: 5 });
      expect(store.lastPlaybackSave.has(expired.code)).toBe(true);
      expect(store.lastPlaybackSave.has(active.code)).toBe(true);

      // Mark the first room older than 48h and prune it.
      expired.updatedAt = Date.now() - 49 * 60 * 60 * 1000;
      expect(store.prune()).toBe(1);
      expect(store.get(expired.code)).toBeNull();
      expect(store.lastPlaybackSave.has(expired.code)).toBe(false);
      expect(store.lastPlaybackSave.has(active.code)).toBe(true);

      // Concurrent saveNow() calls must serialize cleanly without colliding on .tmp.
      await Promise.all([store.saveNow(), store.saveNow(), store.saveNow()]);
      const reloaded = new RoomStore(file);
      await reloaded.load();
      expect(reloaded.get(active.code)).not.toBeNull();
      expect(reloaded.get(expired.code)).toBeNull();
    } finally {
      await rm(file, { force: true });
    }
  });

  test('prunes shuffleBackup entries on advance, removeItem, and playNow and sanitizes thumbnails', () => {
    const store = new RoomStore(path.join(os.tmpdir(), `jukebox-rooms-shuffle-${process.pid}.json`));
    const room = store.create({ hostId: 'host-12345678', hostName: 'Host' }) as unknown as RoomShape;
    for (let i = 0; i < 5; i += 1) {
      const id = makeVideoId(i);
      store.addItem(room, {
        provider: 'youtube',
        sourceId: id,
        sourceUrl: `https://www.youtube.com/watch?v=${id}`,
        embedUrl: '',
        thumbnail: i === 0 ? 'javascript:alert(1)' : `https://i.ytimg.com/vi/${id}/mqdefault.jpg`,
        title: `Track ${i}`,
        author: 'Artist',
        addedBy: 'host-12345678',
        addedByName: 'Host',
      });
    }
    expect(room.nowPlaying?.thumbnail).toBe('');

    store.setShuffle(room, true);
    expect(room.shuffleBackup).toHaveLength(4);

    const removedId = room.queue[0].id;
    store.removeItem(room, removedId);
    expect(room.shuffleBackup).not.toContain(removedId);
    expect(room.shuffleBackup).toHaveLength(3);

    const playNowId = room.queue[0].id;
    store.playNow(room, playNowId);
    expect(room.shuffleBackup).not.toContain(playNowId);
    expect(room.shuffleBackup).toHaveLength(2);

    const nextUpId = room.queue[0].id;
    store.advance(room);
    expect(room.shuffleBackup).not.toContain(nextUpId);
    expect(room.shuffleBackup).toHaveLength(1);
  });

  test('normalizes legacy SoundCloud embedUrls on load and backfills playlistId without bumping updatedAt', async () => {
    const tmpFile = path.join(os.tmpdir(), `jukebox-rooms-migrate-${process.pid}-${Date.now()}.json`);
    const oldUpdatedAt = Date.now() - 60_000;
    const legacyEmbed = (id: string) =>
      `https://w.soundcloud.com/player/?url=${encodeURIComponent(`https://api.soundcloud.com/tracks/${id}`)}&visual=false&auto_play=false`;
    try {
      await writeFile(
        tmpFile,
        JSON.stringify({
          version: 1,
          rooms: [
            {
              code: 'MIGR01',
              name: 'Legacy Room',
              hostId: 'host-12345678',
              hostName: 'Host',
              createdAt: oldUpdatedAt - 10_000,
              updatedAt: oldUpdatedAt,
              nowPlaying: {
                id: 'sc-item-1',
                provider: 'soundcloud',
                sourceId: 'https://api.soundcloud.com/tracks/2277593843',
                sourceUrl: 'https://soundcloud.com/artist/track-1',
                embedUrl: legacyEmbed('2277593843'),
                thumbnail: '',
                title: 'Track 1',
                author: 'Artist',
                addedBy: 'host-12345678',
                addedByName: 'Host',
                addedAt: oldUpdatedAt,
              },
              playback: { playing: false, position: 5, at: oldUpdatedAt },
              queue: [
                {
                  id: 'sc-item-2',
                  provider: 'soundcloud',
                  sourceId: 'https://api.soundcloud.com/tracks/2277593966',
                  sourceUrl: 'https://soundcloud.com/artist/track-2',
                  embedUrl: legacyEmbed('2277593966'),
                  thumbnail: '',
                  title: 'Track 2',
                  author: 'Artist',
                  addedBy: 'host-12345678',
                  addedByName: 'Host',
                  addedAt: oldUpdatedAt,
                },
              ],
              shuffle: false,
              shuffleBackup: [],
            },
          ],
        }),
      );

      const store = new RoomStore(tmpFile);
      await store.load();
      const room = store.get('MIGR01') as unknown as {
        updatedAt: number;
        nowPlaying: { id: string; embedUrl: string; playlistId?: string; playlistIndex?: number };
        queue: Array<{ id: string; embedUrl: string; playlistId?: string; playlistIndex?: number }>;
      };
      expect(room).not.toBeNull();
      expect(room.nowPlaying.embedUrl).toContain('show_media_metadata=false');
      expect(room.queue[0].embedUrl).toContain('show_media_metadata=false');
      expect(room.updatedAt).toBe(oldUpdatedAt);

      const applied = store.applySoundCloudPlaylistMeta(room, [
        { itemId: 'sc-item-1', playlistId: 'https://api.soundcloud.com/playlists/2201396537', playlistIndex: 6 },
        { itemId: 'sc-item-2', playlistId: 'https://api.soundcloud.com/playlists/2201396537', playlistIndex: 7 },
        // Invalid playlist URL should be ignored cleanly.
        { itemId: 'sc-item-3', playlistId: 'https://evil.example/playlists/1', playlistIndex: 0 },
      ]);
      expect(applied).toBe(2);
      expect(room.nowPlaying.playlistId).toBe('https://api.soundcloud.com/playlists/2201396537');
      expect(room.nowPlaying.playlistIndex).toBe(6);
      expect(room.queue[0].playlistId).toBe('https://api.soundcloud.com/playlists/2201396537');
      expect(room.queue[0].playlistIndex).toBe(7);
      expect(room.updatedAt).toBe(oldUpdatedAt);

      // Re-applying to already-linked items is a no-op.
      const reapplied = store.applySoundCloudPlaylistMeta(room, [
        { itemId: 'sc-item-1', playlistId: 'https://api.soundcloud.com/playlists/999999', playlistIndex: 0 },
      ]);
      expect(reapplied).toBe(0);
      expect(room.nowPlaying.playlistId).toBe('https://api.soundcloud.com/playlists/2201396537');

      await store.saveNow();
      const persisted = JSON.parse(await readFile(tmpFile, 'utf8'));
      expect(persisted.rooms[0].nowPlaying.playlistId).toBe('https://api.soundcloud.com/playlists/2201396537');
      expect(persisted.rooms[0].nowPlaying.embedUrl).toContain('show_media_metadata=false');
    } finally {
      await rm(tmpFile, { force: true });
    }
  });
});

async function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      if (!addr || typeof addr === 'string') {
        srv.close(() => reject(new Error('Could not determine port')));
        return;
      }
      const { port } = addr;
      srv.close(() => resolve(port));
    });
  });
}

describe('Room server HTTP error handling, socket isolation, and offline-host safety', () => {
  test('returns JSON 400/413 on bad bodies, detaches ghosts on re-join/room-switch, and freezes offline-host removes', async () => {
    const port = await getFreePort();
    const tmpFile = path.join(os.tmpdir(), `jukebox-srv-int-${process.pid}-${Date.now()}.json`);
    const baseUrl = `http://127.0.0.1:${port}`;
    const proc = spawn(process.execPath, ['server/index.js'], {
      env: {
        ...process.env,
        ROOM_PORT: String(port),
        ROOMS_FILE: tmpFile,
        JUKEBOX_MEDIA_FIXTURES: '1',
      },
      stdio: 'ignore',
    });

    const sockets: Array<ReturnType<typeof ioClient>> = [];
    try {
      for (let i = 0; i < 50; i += 1) {
        try {
          const res = await fetch(`${baseUrl}/healthz`);
          if (res.ok) break;
        } catch {
          // Wait for startup.
        }
        await new Promise((r) => setTimeout(r, 100));
      }

      // 1. Malformed JSON returns 400 JSON; >16kb body returns 413 JSON.
      const badJson = await fetch(`${baseUrl}/api/rooms`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{not-valid-json',
      });
      expect(badJson.status).toBe(400);
      expect(await badJson.json()).toEqual({ error: 'Invalid JSON body.' });

      const bigJson = await fetch(`${baseUrl}/api/rooms`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: 'A'.repeat(20_000), userId: 'user-size-01' }),
      });
      expect(bigJson.status).toBe(413);
      expect(await bigJson.json()).toEqual({ error: 'Request body is too large.' });

      // 2. Create two rooms.
      const makeRoom = async (name: string, userId: string) => {
        const res = await fetch(`${baseUrl}/api/rooms`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ name, userId }),
        });
        expect(res.status).toBe(201);
        return (await res.json()) as { code: string };
      };
      const roomA = await makeRoom('Alice', 'alice-user-01');
      const roomB = await makeRoom('Bob', 'bob-user-02');

      const connectSock = async () => {
        const s = ioClient(baseUrl, { transports: ['websocket'] });
        sockets.push(s);
        await new Promise<void>((resolve, reject) => {
          s.once('connect', resolve);
          s.once('connect_error', reject);
        });
        return s;
      };
      const emitAck = (sock: ReturnType<typeof ioClient>, event: string, payload: unknown) =>
        new Promise<any>((resolve) => sock.emit(event, payload, resolve));

      // 3. Same-room re-join with a different userId detaches the old userId cleanly (no ghost host).
      const sock1 = await connectSock();
      const j1 = await emitAck(sock1, 'join', { code: roomA.code, userId: 'alice-user-01', name: 'Alice' });
      expect(j1.ok).toBe(true);
      const j2 = await emitAck(sock1, 'join', { code: roomA.code, userId: 'guest-user-02', name: 'Guest' });
      expect(j2.ok).toBe(true);
      expect(j2.state.participants.map((p: { id: string }) => p.id)).toEqual(['guest-user-02']);

      // 4. Guest removes nowPlaying while host is offline -> playback stays paused on the next track.
      const add1 = await emitAck(sock1, 'queue:add', { url: 'https://youtu.be/aqz-KE-bpKQ' });
      const add2 = await emitAck(sock1, 'queue:add', { url: 'https://youtu.be/dQw4w9WgXcQ' });
      expect(add1.ok).toBe(true);
      expect(add2.ok).toBe(true);

      const stateAfterRemove = new Promise<any>((resolve) => {
        sock1.once('state', resolve);
      });
      const rmRes = await emitAck(sock1, 'queue:remove', { itemId: add1.item.id });
      expect(rmRes.ok).toBe(true);
      const nextState = await stateAfterRemove;
      expect(nextState.nowPlaying?.sourceId).toBe('dQw4w9WgXcQ');
      expect(nextState.playback.playing).toBe(false);

      // 5. Claim host emits localized hostClaimed notice with userId.
      const noticePromise = new Promise<any>((resolve) => {
        sock1.once('notice', resolve);
      });
      const claimRes = await emitAck(sock1, 'host:claim', {});
      expect(claimRes.ok).toBe(true);
      const claimNotice = await noticePromise;
      expect(claimNotice).toMatchObject({
        key: 'hostClaimed',
        params: { name: 'Guest', userId: 'guest-user-02' },
      });

      // 6. Switching rooms calls socket.leave() so Room A broadcasts no longer leak to sock1.
      const leakedRoomACodes: string[] = [];
      sock1.on('state', (st: { code?: string }) => {
        if (st?.code === roomA.code) leakedRoomACodes.push(st.code);
      });
      const joinB = await emitAck(sock1, 'join', { code: roomB.code, userId: 'guest-user-02', name: 'Guest' });
      expect(joinB.ok).toBe(true);
      leakedRoomACodes.length = 0;

      const sock2 = await connectSock();
      await emitAck(sock2, 'join', { code: roomA.code, userId: 'carol-user-03', name: 'Carol' });
      await emitAck(sock2, 'queue:add', { url: 'https://soundcloud.com/forss/flickermood' });
      await new Promise((r) => setTimeout(r, 150));
      expect(leakedRoomACodes).toEqual([]);

      // 7. Stale playback:update carrying the previous track's itemId after playback:skip
      //    is ignored so the next track does not pause at 0:00.
      const roomC = await makeRoom('Dana', 'dana-user-04');
      const sock3 = await connectSock();
      await emitAck(sock3, 'join', { code: roomC.code, userId: 'dana-user-04', name: 'Dana' });
      const sc1 = await emitAck(sock3, 'queue:add', { url: 'https://soundcloud.com/forss/flickermood' });
      const sc2 = await emitAck(sock3, 'queue:add', { url: 'https://soundcloud.com/forss/soulhack' });
      expect(sc1.ok).toBe(true);
      expect(sc2.ok).toBe(true);

      const skipRes = await emitAck(sock3, 'playback:skip', { itemId: sc1.item.id });
      expect(skipRes.ok).toBe(true);

      // Emit a stale pause from track 1 after track 2 is already nowPlaying.
      sock3.emit('playback:update', { playing: false, position: 0, itemId: sc1.item.id });
      await new Promise((r) => setTimeout(r, 100));

      const rejoin = await emitAck(sock3, 'join', { code: roomC.code, userId: 'dana-user-04', name: 'Dana' });
      expect(rejoin.state.nowPlaying?.id).toBe(sc2.item.id);
      expect(rejoin.state.playback.playing).toBe(true);

      // A matching itemId still updates playback normally.
      const pausedPromise = new Promise<any>((resolve) => sock3.once('playback', resolve));
      sock3.emit('playback:update', { playing: false, position: 12.5, itemId: sc2.item.id });
      const paused = await pausedPromise;
      expect(paused.playing).toBe(false);
      expect(paused.position).toBe(12.5);
    } finally {
      for (const s of sockets) s.disconnect();
      proc.kill('SIGTERM');
      await rm(tmpFile, { force: true });
    }
  });

  test('defers host freeze across brief disconnects & presence:hold, preserves resumeOnHostReconnect, resumes on auto-promotion, and arbitrates 2-tab host sockets', async () => {
    const port = await getFreePort();
    const tmpFile = path.join(os.tmpdir(), `jukebox-srv-p10-${process.pid}-${Date.now()}.json`);
    const baseUrl = `http://127.0.0.1:${port}`;
    const proc = spawn(process.execPath, ['server/index.js'], {
      env: {
        ...process.env,
        ROOM_PORT: String(port),
        ROOMS_FILE: tmpFile,
        JUKEBOX_MEDIA_FIXTURES: '1',
        ROOM_HOST_FREEZE_MS: '250',
        ROOM_HOST_GRACE_MS: '600',
        ROOM_PRESENCE_HOLD_MS: '500',
        ROOM_HOST_PRIMARY_STALE_MS: '350',
      },
      stdio: 'ignore',
    });

    const sockets: Array<ReturnType<typeof ioClient>> = [];
    try {
      for (let i = 0; i < 50; i += 1) {
        try {
          const res = await fetch(`${baseUrl}/healthz`);
          if (res.ok) break;
        } catch {
          // Wait for startup.
        }
        await new Promise((r) => setTimeout(r, 80));
      }

      const makeRoom = async (name: string, userId: string) => {
        const res = await fetch(`${baseUrl}/api/rooms`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ name, userId }),
        });
        expect(res.status).toBe(201);
        return (await res.json()) as { code: string };
      };
      const connectSock = async () => {
        const s = ioClient(baseUrl, { transports: ['websocket'], reconnection: false });
        sockets.push(s);
        await new Promise<void>((resolve, reject) => {
          s.once('connect', resolve);
          s.once('connect_error', reject);
        });
        return s;
      };
      const emitAck = (sock: ReturnType<typeof ioClient>, event: string, payload: unknown) =>
        new Promise<any>((resolve) => sock.emit(event, payload, resolve));

      // 1. Brief host disconnect (< 250ms) and presence:hold MUST NOT freeze playback for guests.
      const room1 = await makeRoom('HostOne', 'host-one-0001');
      let hostSock = await connectSock();
      const guestSock = await connectSock();
      await emitAck(hostSock, 'join', { code: room1.code, userId: 'host-one-0001', name: 'HostOne' });
      await emitAck(guestSock, 'join', { code: room1.code, userId: 'guest-one-0001', name: 'GuestOne' });
      const t1 = await emitAck(hostSock, 'queue:add', { url: 'https://youtu.be/aqz-KE-bpKQ' });
      const t2 = await emitAck(hostSock, 'queue:add', { url: 'https://youtu.be/dQw4w9WgXcQ' });
      expect(t1.ok && t2.ok).toBe(true);

      const playbackEvents: Array<{ playing: boolean; position: number }> = [];
      guestSock.on('playback', (pb: { playing: boolean; position: number }) => playbackEvents.push(pb));

      // Brief blip: disconnect and reconnect within 80ms (< 250ms freeze grace).
      hostSock.disconnect();
      await new Promise((r) => setTimeout(r, 80));
      hostSock = await connectSock();
      const rejoinedQuick = await emitAck(hostSock, 'join', { code: room1.code, userId: 'host-one-0001', name: 'HostOne' });
      expect(rejoinedQuick.state.playback.playing).toBe(true);
      await new Promise((r) => setTimeout(r, 250));
      expect(playbackEvents.some((e) => e.playing === false)).toBe(false);

      // Locale reload (presence:hold): disconnect and reconnect within 150ms (< 500ms hold).
      await emitAck(hostSock, 'presence:hold', {});
      hostSock.disconnect();
      await new Promise((r) => setTimeout(r, 150));
      hostSock = await connectSock();
      const rejoinedHold = await emitAck(hostSock, 'join', { code: room1.code, userId: 'host-one-0001', name: 'HostOne' });
      expect(rejoinedHold.state.playback.playing).toBe(true);
      expect(playbackEvents.some((e) => e.playing === false)).toBe(false);

      // 2. Host disconnects past freeze grace (250ms) and eventually auto-promotes guest (600ms)
      //    with playback resumed automatically!
      let promotedState: any = null;
      guestSock.on('state', (st: any) => {
        if (st.hostId === 'guest-one-0001') promotedState = st;
      });
      hostSock.disconnect();
      await new Promise((r) => setTimeout(r, 320));
      expect(playbackEvents.some((e) => e.playing === false)).toBe(true);

      // Wait for auto-promotion (600ms total from disconnect) and verify playback resumes.
      await new Promise((r) => setTimeout(r, 400));
      expect(promotedState).not.toBeNull();
      expect(promotedState.hostId).toBe('guest-one-0001');
      expect(promotedState.playback.playing).toBe(true);

      // 3. Guest removes nowPlaying while host is offline after freeze -> resumeOnHostReconnect
      //    MUST be preserved so playback resumes when the host returns!
      const room2 = await makeRoom('HostTwo', 'host-two-0002');
      let host2 = await connectSock();
      const guest2 = await connectSock();
      await emitAck(host2, 'join', { code: room2.code, userId: 'host-two-0002', name: 'HostTwo' });
      await emitAck(guest2, 'join', { code: room2.code, userId: 'guest-two-0002', name: 'GuestTwo' });
      const g1 = await emitAck(guest2, 'queue:add', { url: 'https://youtu.be/aqz-KE-bpKQ' });
      const g2 = await emitAck(guest2, 'queue:add', { url: 'https://youtu.be/dQw4w9WgXcQ' });
      expect(g1.ok && g2.ok).toBe(true);

      host2.disconnect();
      await new Promise((r) => setTimeout(r, 320));
      const rmOffline = await emitAck(guest2, 'queue:remove', { itemId: g1.item.id });
      expect(rmOffline.ok).toBe(true);
      // Host reconnects before 600ms host transfer -> playback must auto-resume on track 2!
      host2 = await connectSock();
      const host2Back = await emitAck(host2, 'join', { code: room2.code, userId: 'host-two-0002', name: 'HostTwo' });
      expect(host2Back.state.nowPlaying?.id).toBe(g2.item.id);
      expect(host2Back.state.playback.playing).toBe(true);

      // 4. 2-tab host socket arbitration: Tab 2's passive playback:update is ignored while
      //    Tab 1 is active, explicit update switches authority to Tab 2, and disconnecting
      //    Tab 1 promotes Tab 2 cleanly.
      const room3 = await makeRoom('DualHost', 'dual-host-0003');
      const tab1 = await connectSock();
      const tab2 = await connectSock();
      const observer = await connectSock();
      await emitAck(tab1, 'join', { code: room3.code, userId: 'dual-host-0003', name: 'DualHost' });
      await emitAck(tab2, 'join', { code: room3.code, userId: 'dual-host-0003', name: 'DualHost' });
      await emitAck(observer, 'join', { code: room3.code, userId: 'obs-user-0003', name: 'Observer' });
      const d1 = await emitAck(tab1, 'queue:add', { url: 'https://youtu.be/aqz-KE-bpKQ' });
      expect(d1.ok).toBe(true);

      const obsUpdates: Array<{ playing: boolean; position: number }> = [];
      observer.on('playback', (pb: { playing: boolean; position: number }) => obsUpdates.push(pb));

      // Passive pause from secondary Tab 2 must be ignored.
      tab2.emit('playback:update', { playing: false, position: 0, itemId: d1.item.id });
      await new Promise((r) => setTimeout(r, 80));
      expect(obsUpdates).toEqual([]);

      // Tab 1's update is accepted.
      tab1.emit('playback:update', { playing: true, position: 14, itemId: d1.item.id });
      await new Promise((r) => setTimeout(r, 80));
      expect(obsUpdates.at(-1)).toMatchObject({ playing: true, position: 14 });

      // Explicit pause from Tab 2 switches primary host authority to Tab 2.
      tab2.emit('playback:update', { playing: false, position: 15, itemId: d1.item.id, explicit: true });
      await new Promise((r) => setTimeout(r, 80));
      expect(obsUpdates.at(-1)).toMatchObject({ playing: false, position: 15 });

      // Now Tab 1's passive heartbeat is ignored while Tab 2 owns authority (within stale window).
      const countBeforePassive = obsUpdates.length;
      tab1.emit('playback:update', { playing: true, position: 16, itemId: d1.item.id });
      await new Promise((r) => setTimeout(r, 80));
      expect(obsUpdates.length).toBe(countBeforePassive);

      // If Tab 2 goes silent past ROOM_HOST_PRIMARY_STALE_MS (e.g. frozen background tab),
      // Tab 1's passive playing:true heartbeat promotes Tab 1 cleanly without manual clicks.
      await new Promise((r) => setTimeout(r, 320));
      tab1.emit('playback:update', { playing: true, position: 19, itemId: d1.item.id });
      await new Promise((r) => setTimeout(r, 80));
      expect(obsUpdates.at(-1)).toMatchObject({ playing: true, position: 19 });

      // Closing Tab 1 automatically transfers authority back to Tab 2.
      tab1.disconnect();
      await new Promise((r) => setTimeout(r, 80));
      tab2.emit('playback:update', { playing: true, position: 22, itemId: d1.item.id });
      await new Promise((r) => setTimeout(r, 80));
      expect(obsUpdates.at(-1)).toMatchObject({ playing: true, position: 22 });
    } finally {
      for (const s of sockets) s.disconnect();
      proc.kill('SIGTERM');
      await rm(tmpFile, { force: true });
    }
  });
});
