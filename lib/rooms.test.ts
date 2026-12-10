import { describe, expect, test } from 'bun:test';
import { spawn } from 'node:child_process';
import { rm } from 'node:fs/promises';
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
});
