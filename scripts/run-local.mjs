#!/usr/bin/env node
/**
 * Local launcher for Jukebox.
 *
 * Next serves the site. The room service listens on a loopback port and owns
 * the API, Socket.IO and the JSON room file. Next rewrites /api/rooms and
 * /socket.io to that loopback service; this launcher also proxies the
 * WebSocket upgrade so Socket.IO can leave long-polling behind.
 *
 *   node scripts/run-local.mjs              # production build, port 3000
 *   node scripts/run-local.mjs --dev        # next dev, same room service
 *   node scripts/run-local.mjs --port 3210 --room-port 3101
 */

import { spawn } from 'node:child_process';
import { createServer, request as httpRequest } from 'node:http';
import net from 'node:net';
import path from 'node:path';

import next from 'next';

const ROOT = path.resolve(import.meta.dirname, '..');
const args = process.argv.slice(2);

function argValue(name, fallback) {
  const index = args.indexOf(`--${name}`);
  if (index !== -1 && args[index + 1]) return args[index + 1];
  return fallback;
}

const dev = args.includes('--dev');
const hostname = argValue('hostname', process.env.JUKEBOX_HOST || '127.0.0.1');
const port = Number(argValue('port', process.env.PORT || 3000));
const roomPort = Number(argValue('room-port', process.env.ROOM_PORT || 3101));
const roomsFile = process.env.ROOMS_FILE || path.join(ROOT, 'data', 'rooms.json');

process.env.NODE_ENV = dev ? 'development' : 'production';
process.env.ROOM_PORT = String(roomPort);

const room = spawn(process.execPath, ['server/index.js'], {
  cwd: ROOT,
  env: {
    ...process.env,
    NODE_ENV: 'production',
    PORT: String(roomPort),
    ROOM_PORT: String(roomPort),
    ROOMS_FILE: roomsFile,
  },
  stdio: 'inherit',
});

let exiting = false;
let app;
let server;

function stopRoom() {
  if (room.exitCode === null) room.kill('SIGTERM');
}

function shutdown(signal) {
  if (exiting) return;
  exiting = true;
  console.log(`\n${signal} received, stopping Jukebox...`);
  stopRoom();
  server?.close();
  app?.close().catch(() => {});
  setTimeout(() => process.exit(0), 3000).unref();
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('exit', stopRoom);

async function waitForRoom(timeoutMs = 20000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (room.exitCode !== null) {
      throw new Error(`room service exited with code ${room.exitCode}`);
    }
    try {
      const response = await fetch(`http://127.0.0.1:${roomPort}/healthz`);
      if (response.ok) return;
    } catch {
      /* not listening yet */
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error('room service did not start within 20 seconds');
}

function proxyUpgrade(req, socket, head) {
  const upstream = net.connect(roomPort, '127.0.0.1');
  let connected = false;

  upstream.on('connect', () => {
    connected = true;
    const lines = [`${req.method} ${req.url} HTTP/1.1`];
    for (let index = 0; index < req.rawHeaders.length; index += 2) {
      lines.push(`${req.rawHeaders[index]}: ${req.rawHeaders[index + 1]}`);
    }
    upstream.write(`${lines.join('\r\n')}\r\n\r\n`);
    if (head?.length) upstream.write(head);
    socket.pipe(upstream);
    upstream.pipe(socket);
  });

  upstream.on('error', () => socket.destroy());
  socket.on('error', () => upstream.destroy());
  socket.on('close', () => {
    if (connected) upstream.destroy();
  });
}

function isRoomPath(url = '') {
  return url === '/api/rooms'
    || url.startsWith('/api/rooms?')
    || url.startsWith('/api/rooms/')
    || url === '/api/media'
    || url.startsWith('/api/media?')
    || url.startsWith('/api/media/')
    || url === '/api/stats'
    || url.startsWith('/api/stats?')
    || url === '/healthz'
    || url.startsWith('/healthz?')
    || url === '/socket.io'
    || url.startsWith('/socket.io/')
    || url.startsWith('/socket.io?');
}

function proxyHttp(req, res) {
  const upstream = httpRequest(
    {
      host: '127.0.0.1',
      port: roomPort,
      path: req.url,
      method: req.method,
      headers: { ...req.headers, host: `127.0.0.1:${roomPort}` },
    },
    (response) => {
      res.writeHead(response.statusCode || 502, response.headers);
      response.on('error', () => {
        if (!res.writableEnded) res.destroy();
      });
      response.on('aborted', () => {
        if (!res.writableEnded) res.destroy();
      });
      response.pipe(res);
    },
  );

  upstream.on('error', () => {
    if (!res.headersSent) {
      res.writeHead(502, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: 'Room service is not available.' }));
    } else if (!res.writableEnded) {
      res.destroy();
    }
  });
  res.on('close', () => {
    if (!res.writableEnded) upstream.destroy();
  });
  req.pipe(upstream);
}

try {
  await waitForRoom();

  server = createServer((req, res) => {
    if (isRoomPath(req.url)) {
      proxyHttp(req, res);
      return;
    }
    app.getRequestHandler()(req, res);
  });

  server.on('upgrade', (req, socket, head) => {
    if (req.url?.startsWith('/socket.io/')) {
      proxyUpgrade(req, socket, head);
      return;
    }
    app.getUpgradeHandler()(req, socket, head);
  });

  app = next({ dev, dir: ROOT, hostname, port, httpServer: server });
  await app.prepare();

  server.listen(port, hostname, () => {
    console.log(`Jukebox is listening on http://${hostname}:${port} (room service :${roomPort})`);
  });
} catch (error) {
  console.error(error);
  stopRoom();
  process.exit(1);
}
