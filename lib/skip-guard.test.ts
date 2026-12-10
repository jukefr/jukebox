import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { spawn } from 'node:child_process';
import { rm } from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { io } from 'socket.io-client';

const ROOT = path.resolve(import.meta.dirname, '..');

function findFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      if (!addr || typeof addr === 'string') {
        srv.close();
        reject(new Error('no port'));
        return;
      }
      const { port } = addr;
      srv.close(() => resolve(port));
    });
    srv.on('error', reject);
  });
}

function emitAck(socket: ReturnType<typeof io>, event: string, payload: Record<string, unknown>) {
  return new Promise<Record<string, unknown>>((resolve, reject) => {
    socket.timeout(8000).emit(event, payload, (error: Error | null, response: Record<string, unknown>) => {
      if (error) reject(error);
      else resolve(response);
    });
  });
}

describe('room service idempotent playback:skip guard', () => {
  let port = 0;
  let baseUrl = '';
  let roomsFile = '';
  let child: ReturnType<typeof spawn> | null = null;

  beforeAll(async () => {
    port = await findFreePort();
    baseUrl = `http://127.0.0.1:${port}`;
    roomsFile = path.join(os.tmpdir(), `jukebox-skip-guard-${process.pid}-${Date.now()}.json`);

    child = spawn(process.execPath, ['server/index.js'], {
      cwd: ROOT,
      env: {
        ...process.env,
        NODE_ENV: 'production',
        PORT: String(port),
        ROOM_PORT: String(port),
        ROOMS_FILE: roomsFile,
        JUKEBOX_MEDIA_FIXTURES: '1',
      },
      stdio: 'ignore',
    });

    const deadline = Date.now() + 10_000;
    while (Date.now() < deadline) {
      try {
        const resp = await fetch(`${baseUrl}/healthz`);
        if (resp.ok) return;
      } catch {
        // Wait for startup.
      }
      await new Promise((r) => setTimeout(r, 100));
    }
    throw new Error('room service did not become healthy');
  });

  afterAll(async () => {
    if (child && child.exitCode === null) {
      child.kill('SIGTERM');
      await new Promise<void>((resolve) => {
        const timer = setTimeout(() => {
          child?.kill('SIGKILL');
          resolve();
        }, 3000);
        child?.once('exit', () => {
          clearTimeout(timer);
          resolve();
        });
      });
    }
    await rm(roomsFile, { force: true });
  });

  test('ignores duplicate or stale playback:skip events carrying a previous itemId', async () => {
    const hostId = `host-skip-${Date.now()}`;
    const created = await fetch(`${baseUrl}/api/rooms`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Host', userId: hostId }),
    }).then((r) => r.json());

    const socket = io(baseUrl, { transports: ['websocket'], forceNew: true, reconnection: false });
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('socket connect timeout')), 5000);
      socket.once('connect', () => {
        clearTimeout(timer);
        resolve();
      });
    });

    try {
      const joined = await emitAck(socket, 'join', { code: created.code, userId: hostId, name: 'Host' });
      expect(joined.ok).toBe(true);

      const addA = await emitAck(socket, 'queue:add', { url: 'https://www.youtube.com/watch?v=aqz-KE-bpKQ' });
      const addB = await emitAck(socket, 'queue:add', { url: 'https://youtu.be/dQw4w9WgXcQ' });
      const addC = await emitAck(socket, 'queue:add', { url: 'https://soundcloud.com/forss/flickermood' });
      const itemA = addA.item as { id: string; title: string };
      const itemB = addB.item as { id: string; title: string };
      const itemC = addC.item as { id: string; title: string };
      expect(itemA?.id).toBeTruthy();
      expect(itemB?.id).toBeTruthy();
      expect(itemC?.id).toBeTruthy();

      // First skip for Track A advances to Track B.
      const skipA1 = await emitAck(socket, 'playback:skip', { itemId: itemA.id });
      expect(skipA1.ok).toBe(true);
      expect(skipA1.stale).toBeUndefined();
      expect(skipA1.playing).toBe(itemB.title);

      // Duplicate/retried skip carrying Track A's itemId must NOT skip Track B.
      const skipA2 = await emitAck(socket, 'playback:skip', { itemId: itemA.id });
      expect(skipA2.ok).toBe(true);
      expect(skipA2.stale).toBe(true);
      expect(skipA2.playing).toBe(itemB.title);

      // Skipping with Track B's itemId advances to Track C.
      const skipB = await emitAck(socket, 'playback:skip', { itemId: itemB.id });
      expect(skipB.ok).toBe(true);
      expect(skipB.stale).toBeUndefined();
      expect(skipB.playing).toBe(itemC.title);

      // Backwards-compatible skip without itemId still advances Track C -> null.
      const skipC = await emitAck(socket, 'playback:skip', {});
      expect(skipC.ok).toBe(true);
      expect(skipC.playing).toBeNull();
    } finally {
      socket.disconnect();
    }
  });
});
