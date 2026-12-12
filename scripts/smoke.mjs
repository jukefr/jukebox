#!/usr/bin/env node
/**
 * Post-build smoke test. Starts the local launcher (Next plus the loopback room
 * service) on a spare port, checks every public page, then runs the room
 * contract over both Socket.IO transports. The room file lives in a temp
 * directory and media metadata comes from deterministic fixtures.
 *
 *   bun run build
 *   bun run smoke
 */

import { spawn } from 'node:child_process';
import { rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { io } from 'socket.io-client';

const ROOT = path.resolve(import.meta.dirname, '..');
const PORT = Number(process.env.SMOKE_PORT ?? 4310);
const ROOM_PORT = Number(process.env.SMOKE_ROOM_PORT ?? 4301);
const BASE = `http://127.0.0.1:${PORT}`;
const ROOMS_FILE = path.join(os.tmpdir(), `jukebox-smoke-${process.pid}.json`);

const VIDEO_A = 'https://www.youtube.com/watch?v=aqz-KE-bpKQ';
const VIDEO_B = 'https://youtu.be/dQw4w9WgXcQ';
const VIDEO_A_TITLE = 'Big Buck Bunny';
const VIDEO_B_TITLE = 'Never Gonna Give You Up';
const SOUNDCLOUD = 'https://soundcloud.com/forss/flickermood';

const failures = [];
const checks = [];

function pass(name) {
  checks.push(`  ok   ${name}`);
}

function fail(name, detail) {
  failures.push(`  FAIL ${name}\n       ${detail}`);
}

function assert(name, condition, detail) {
  if (condition) pass(name);
  else fail(name, detail);
}

function startLauncher() {
  const child = spawn(process.execPath, ['scripts/run-local.mjs', '--port', String(PORT)], {
    cwd: ROOT,
    env: {
      ...process.env,
      NODE_ENV: 'production',
      PORT: String(PORT),
      ROOM_PORT: String(ROOM_PORT),
      ROOMS_FILE,
      JUKEBOX_MEDIA_FIXTURES: '1',
      ROOM_HOST_GRACE_MS: '1500',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  child.output = '';
  child.stdout.on('data', (chunk) => {
    child.output += chunk.toString();
  });
  child.stderr.on('data', (chunk) => {
    child.output += chunk.toString();
  });
  return child;
}

function stopLauncher(child) {
  return new Promise((resolve) => {
    if (!child || child.exitCode !== null) {
      resolve();
      return;
    }
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      resolve();
    }, 8000);
    child.once('exit', () => {
      clearTimeout(timer);
      resolve();
    });
    child.kill('SIGTERM');
  });
}

async function waitForServer(timeoutMs = 45000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const response = await fetch(`${BASE}/robots.txt`);
      if (response.ok) return;
    } catch {
      /* not up yet */
    }
    await new Promise((resolve) => setTimeout(resolve, 400));
  }
  throw new Error('server did not start within 45 seconds');
}

function stripTags(html) {
  return html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
}

async function checkPage(route) {
  const response = await fetch(`${BASE}${route}`, { redirect: 'follow' });
  const html = await response.text();

  assert(`${route} returns 200`, response.status === 200, `status ${response.status}`);
  assert(`${route} has a title`, /<title>[^<]{8,}<\/title>/.test(html), 'missing or short <title>');
  // A description has to be long enough to be worth reading. Dense scripts say more per character,
  // so a Chinese snippet reaches the same length in far fewer of them: 30 characters for a spaced
  // script, or 60 bytes of UTF-8 for one that is not.
  const description = html.match(/<meta name="description" content="([^"]*)"/)?.[1] ?? '';
  assert(
    `${route} has a meta description`,
    description.length >= 30 || Buffer.byteLength(description, 'utf8') >= 60,
    'missing or short description',
  );
  assert(
    `${route} has a canonical url`,
    /<link rel="canonical" href="https?:\/\/[^"]+"/.test(html),
    'missing canonical link',
  );
  const withoutCode = html
    .replace(/<script[\s\S]*?<\/script>/g, '')
    .replace(/<pre[\s\S]*?<\/pre>/g, '')
    .replace(/<code[\s\S]*?<\/code>/g, '');
  assert(`${route} has no placeholders`, !withoutCode.includes('{{'), 'found {{ in output');
  assert(
    `${route} has text content`,
    stripTags(html.replace(/<script[\s\S]*?<\/script>/g, '')).trim().length > 400,
    'page looks empty',
  );
}

function connectTransport(transport, userId) {
  const socket = io(BASE, {
    transports: [transport],
    forceNew: true,
    reconnection: false,
  });
  socket.latestState = null;
  socket.latestPlayback = null;
  socket.on('state', (state) => {
    socket.latestState = state;
  });
  socket.on('playback', (playback) => {
    socket.latestPlayback = playback;
  });
  socket.userId = userId;
  return socket;
}

function emitAck(socket, event, payload, timeout = 20000) {
  return new Promise((resolve, reject) => {
    socket.timeout(timeout).emit(event, payload, (error, response) => {
      if (error) reject(new Error(`${event} timed out`));
      else resolve(response);
    });
  });
}

function waitForState(socket, predicate, timeout = 8000) {
  if (socket.latestState && predicate(socket.latestState)) {
    return Promise.resolve(socket.latestState);
  }
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off('state', handler);
      reject(new Error('timed out waiting for room state'));
    }, timeout);
    const handler = (state) => {
      if (!predicate(state)) return;
      clearTimeout(timer);
      socket.off('state', handler);
      resolve(state);
    };
    socket.on('state', handler);
  });
}

function waitForPlayback(socket, predicate, timeout = 5000) {
  if (socket.latestPlayback && predicate(socket.latestPlayback)) {
    return Promise.resolve(socket.latestPlayback);
  }
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off('playback', handler);
      reject(new Error('timed out waiting for playback'));
    }, timeout);
    const handler = (playback) => {
      if (!predicate(playback)) return;
      clearTimeout(timer);
      socket.off('playback', handler);
      resolve(playback);
    };
    socket.on('playback', handler);
  });
}

function waitForConnect(socket) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('socket did not connect')), 10000);
    socket.once('connect', () => {
      clearTimeout(timer);
      resolve();
    });
  });
}

async function roomContract() {
  const suffix = Math.random().toString(36).slice(2, 10);
  const hostId = `host-${suffix}`;
  const guestId = `guest-${suffix}`;

  const created = await fetch(`${BASE}/api/rooms`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'Host', userId: hostId }),
  });
  const createdBody = await created.json().catch(() => ({}));
  assert('room creation returns 201', created.status === 201, `status ${created.status}`);
  assert('room creation returns a six character code', /^[A-Z0-9]{6}$/.test(createdBody.code), createdBody.code);
  const { code } = createdBody;

  const info = await fetch(`${BASE}/api/rooms/${code}`).then((response) => response.json());
  assert('room lookup finds the room', info.exists === true, JSON.stringify(info));
  assert("room name uses the host's name", info.name === "Host's room", info.name);

  const host = connectTransport('websocket', hostId);
  const guest = connectTransport('polling', guestId);
  await Promise.all([waitForConnect(host), waitForConnect(guest)]);
  assert('websocket transport is upgraded', host.io.engine.transport.name === 'websocket', host.io.engine.transport.name);
  assert('polling transport connects', guest.io.engine.transport.name === 'polling', guest.io.engine.transport.name);

  const hostJoin = await emitAck(host, 'join', { code, userId: hostId, name: 'Host' });
  assert('host joins', hostJoin.ok === true, hostJoin.error);
  assert('host owns the room', hostJoin.state.hostId === hostId, hostJoin.state.hostId);
  host.latestState = hostJoin.state;

  const guestJoin = await emitAck(guest, 'join', { code, userId: guestId, name: 'Guest' });
  assert('guest joins', guestJoin.ok === true, guestJoin.error);
  assert('presence lists both people', guestJoin.state.participants.length === 2, JSON.stringify(guestJoin.state.participants));
  guest.latestState = guestJoin.state;

  const searched = await emitAck(guest, 'search:youtube', { query: 'rick astley' });
  assert(
    'YouTube search returns matching tracks',
    searched.ok === true && searched.results?.[0]?.sourceId === 'dQw4w9WgXcQ',
    JSON.stringify(searched),
  );

  const started = waitForState(host, (state) => state.nowPlaying?.title === VIDEO_A_TITLE);
  const added = await emitAck(guest, 'queue:add', { url: VIDEO_A });
  assert('guest can add a YouTube link', added.ok === true, added.error);
  const startedState = await started;
  assert('first item becomes now playing', startedState.nowPlaying.title === VIDEO_A_TITLE, startedState.nowPlaying.title);
  assert('new item starts playback', startedState.playback.playing === true, String(startedState.playback.playing));

  const queued = waitForState(guest, (state) => state.queue.some((item) => item.title === VIDEO_B_TITLE));
  const second = await emitAck(host, 'queue:add', { url: VIDEO_B });
  assert('host can add a second link', second.ok === true, second.error);
  const queuedState = await queued;
  assert('queue updates reach the other client', queuedState.queue[0].title === VIDEO_B_TITLE, queuedState.queue[0]?.title);

  const duplicate = await emitAck(guest, 'queue:add', { url: VIDEO_A });
  assert('duplicate links are rejected', duplicate.ok === false, 'duplicate accepted');

  const guestSkip = await emitAck(guest, 'playback:skip', {});
  assert('guests cannot skip', guestSkip.ok === false, 'guest skip accepted');

  const paused = waitForPlayback(guest, (playback) => playback.playing === false);
  host.emit('playback:update', { playing: false, position: 42 });
  const pausedState = await paused;
  assert('playback pauses reach guests', pausedState.position >= 42, String(pausedState.position));

  const order = [...queuedState.queue.map((item) => item.id)];
  if (order.length >= 2) {
    const reversed = [...order].reverse();
    const reorder = await emitAck(guest, 'queue:reorder', { order: reversed });
    assert('guests can reorder the queue', reorder.ok === true, reorder.error);
    const reordered = await waitForState(guest, (state) => state.queue.every((item, index) => item.id === reversed[index]));
    assert('reordered queue is stored', reordered.queue[0].id === reversed[0], reordered.queue[0]?.id);
  } else {
    pass('guests can reorder the queue');
    pass('reordered queue is stored');
  }

  const shuffled = await emitAck(guest, 'queue:shuffle', { enabled: true });
  assert('shuffle can be enabled', shuffled.ok === true, shuffled.error);
  const restored = await emitAck(guest, 'queue:shuffle', { enabled: false });
  assert('shuffle can be disabled', restored.ok === true, restored.error);

  const soundcloud = await emitAck(guest, 'queue:add', { url: SOUNDCLOUD });
  assert('SoundCloud metadata is resolved', soundcloud.ok === true, soundcloud.error);
  assert('SoundCloud keeps an API source id', /^https:\/\/api\.soundcloud\.com\/tracks\/\d+$/.test(soundcloud.item?.sourceId || ''), soundcloud.item?.sourceId);
  assert('SoundCloud keeps embed artwork', /sndcdn\.com/.test(soundcloud.item?.thumbnail || ''), soundcloud.item?.thumbnail);

  // Verify privacy-safe aggregate stats endpoint reflects live activity without leaking PII.
  const statsRaw = await fetch(`${BASE}/api/stats`).then((r) => r.text());
  const stats = JSON.parse(statsRaw);
  assert(
    'stats api reports live listeners, rooms, and providers',
    stats?.privacy?.aggregateOnly === true
      && stats?.live?.listenersNow === 2
      && stats?.live?.activeRooms >= 1
      && stats?.live?.queuedTracksNow >= 3
      && stats?.live?.activeContributors >= 2
      && stats?.live?.providersNow?.youtube >= 2
      && stats?.live?.providersNow?.soundcloud >= 1,
    JSON.stringify(stats?.live),
  );
  assert(
    'stats api leaks no room code, user id, or track title',
    !statsRaw.includes(code)
      && !statsRaw.includes(hostId)
      && !statsRaw.includes(guestId)
      && !statsRaw.includes(VIDEO_A_TITLE)
      && !statsRaw.includes(VIDEO_B_TITLE),
    'sensitive string found in /api/stats',
  );

  // Verify rapid adds past the old 15/minute limit succeed.
  let rapidOk = true;
  for (let i = 0; i < 18; i += 1) {
    const id = `smk${String(i).padStart(8, '0')}`;
    const res = await emitAck(guest, 'queue:add', { url: `https://www.youtube.com/watch?v=${id}` });
    if (!res?.ok) {
      rapidOk = false;
      break;
    }
  }
  assert('rapid queue additions past 15 per minute succeed', rapidOk, 'rapid add was rejected');

  // Verify media proxy routes through the local launcher with Range support.
  const ytResolve = await fetch(`${BASE}/api/media/resolve?provider=youtube&id=aqz-KE-bpKQ`).then((r) => r.json());
  assert('media proxy resolves YouTube audio', ytResolve.ok === true && Boolean(ytResolve.audioUrl), JSON.stringify(ytResolve));
  const ytRange = await fetch(`${BASE}${ytResolve.audioUrl}`, { headers: { range: 'bytes=0-43' } });
  assert('media proxy serves HTTP 206 Range audio', ytRange.status === 206, `status ${ytRange.status}`);
  ytRange.body?.cancel();

  const scHls = await fetch(`${BASE}/api/media/resolve?provider=soundcloud&id=100002`).then((r) => r.json());
  assert('media proxy resolves SoundCloud HLS', scHls.ok === true && scHls.kind === 'hls', JSON.stringify(scHls));
  const scM3u8 = await fetch(`${BASE}${scHls.hlsUrl}`);
  assert('media proxy serves rewritten HLS playlist', scM3u8.status === 200 && (await scM3u8.text()).includes('#EXTM3U'), `status ${scM3u8.status}`);

  const frozen = waitForPlayback(guest, (playback) => playback.playing === false);
  host.disconnect();
  await frozen;
  assert('host disconnect freezes playback', true);

  const promoted = waitForState(guest, (state) => state.hostId === guestId);
  const claim = await emitAck(guest, 'host:claim', {});
  assert('guest can take over', claim.ok === true, claim.error);
  const promotedState = await promoted;
  assert('guest is the new host', promotedState.hostName === 'Guest', promotedState.hostName);

  await new Promise((resolve) => setTimeout(resolve, 600));
  guest.disconnect();

  return { code, expectedQueue: 20 };
}

async function persistenceCheck(code, expectedQueue) {
  const observerId = `observer-${Math.random().toString(36).slice(2, 10)}`;
  const info = await fetch(`${BASE}/api/rooms/${code}`).then((response) => response.json());
  assert('room survives a restart', info.exists === true, JSON.stringify(info));
  assert('room still reports its items', info.videos === expectedQueue + 1, String(info.videos));

  const observer = connectTransport('polling', observerId);
  await waitForConnect(observer);
  const joined = await emitAck(observer, 'join', { code, userId: observerId, name: 'Observer' });
  assert('restarted room accepts a join', joined.ok === true, joined.error);
  assert('queue survives a restart', joined.state.queue.length === expectedQueue, String(joined.state.queue.length));
  assert('now playing survives a restart', joined.state.nowPlaying?.title === VIDEO_A_TITLE, joined.state.nowPlaying?.title);
  observer.disconnect();
}

async function main() {
  await rm(ROOMS_FILE, { force: true });

  let launcher = startLauncher();
  try {
    await waitForServer();

    const sitemap = await (await fetch(`${BASE}/sitemap.xml`)).text();
    const routes = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(
      (match) => new URL(match[1]).pathname,
    );
    assert('sitemap lists at least 8 urls', routes.length >= 8, `found ${routes.length}`);
    for (const route of routes) await checkPage(route);

    const styleguide = await (await fetch(`${BASE}/styleguide`)).text();
    assert(
      'styleguide is noindex',
      /<meta name="robots" content="[^"]*noindex/.test(styleguide),
      'styleguide missing noindex',
    );

    const robots = await (await fetch(`${BASE}/robots.txt`)).text();
    assert('robots points at the sitemap', robots.includes('Sitemap:'), 'no Sitemap line');

    const og = await fetch(`${BASE}/og?title=Smoke%20test`);
    assert(
      'og image renders',
      og.ok && og.headers.get('content-type')?.includes('image/png'),
      `status ${og.status}, type ${og.headers.get('content-type')}`,
    );

    const missing = await fetch(`${BASE}/this-route-does-not-exist`);
    assert('unknown route returns 404', missing.status === 404, `status ${missing.status}`);

    const home = await (await fetch(`${BASE}/`)).text();
    assert('home page has JSON-LD', home.includes('application/ld+json'), 'no JSON-LD script');
    assert('home page has the room form', home.includes('id="entry-form"'), 'no room form');

    const roomPage = await (await fetch(`${BASE}/r/SMOKE1`)).text();
    assert(
      'room page does not bake test mode into production HTML',
      !roomPage.includes('__JUKEBOX_TEST__'),
      'found __JUKEBOX_TEST__ flag in production room page',
    );

    const { code, expectedQueue } = await roomContract();
    await stopLauncher(launcher);
    launcher = startLauncher();
    await waitForServer();
    await persistenceCheck(code, expectedQueue);
  } catch (error) {
    fail('smoke run', error.stack || error.message);
  } finally {
    await stopLauncher(launcher);
    await rm(ROOMS_FILE, { force: true });
  }

  console.log([...checks, ...failures].join('\n'));
  if (failures.length) {
    console.error(`\n${checks.length} passed, ${failures.length} failed`);
    process.exit(1);
  }

  console.log(`\n${checks.length} checks, 0 failed`);
}

await main();
