#!/usr/bin/env node
/**
 * Post-build smoke test. Starts the production server on a spare port, checks
 * every URL in the sitemap plus the special routes, then stops the server.
 *
 *   bun run build
 *   bun run smoke
 */

import { spawn } from 'node:child_process';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const PORT = Number(process.env.SMOKE_PORT ?? 4310);
const BASE = `http://127.0.0.1:${PORT}`;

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

async function waitForServer(timeoutMs = 30000) {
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
  throw new Error('server did not start within 30 seconds');
}

function stripTags(html) {
  return html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
}

async function checkPage(route) {
  const response = await fetch(`${BASE}${route}`, { redirect: 'follow' });
  const html = await response.text();

  assert(`${route} returns 200`, response.status === 200, `status ${response.status}`);
  assert(`${route} has a title`, /<title>[^<]{8,}<\/title>/.test(html), 'missing or short <title>');
  assert(
    `${route} has a meta description`,
    /<meta name="description" content="[^"]{30,}"/.test(html),
    'missing or short description',
  );
  assert(
    `${route} has a canonical url`,
    /<link rel="canonical" href="https?:\/\/[^"]+"/.test(html),
    'missing canonical link',
  );
  // {{ is legitimate inside a code sample (think style={{...}}), so strip
  // scripts and code blocks before looking for unrendered template markers.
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

const server = spawn('bun', ['run', 'start'], {
  cwd: ROOT,
  env: { ...process.env, PORT: String(PORT), NODE_ENV: 'production' },
  stdio: ['ignore', 'pipe', 'pipe'],
});

let serverLog = '';
server.stdout.on('data', (chunk) => {
  serverLog += chunk.toString();
});
server.stderr.on('data', (chunk) => {
  serverLog += chunk.toString();
});

try {
  await waitForServer();

  const sitemap = await (await fetch(`${BASE}/sitemap.xml`)).text();
  const routes = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(
    (match) => new URL(match[1]).pathname,
  );

  assert('sitemap lists at least 8 urls', routes.length >= 8, `found ${routes.length}`);

  for (const route of routes) {
    await checkPage(route);
  }

  const styleguide = await (await fetch(`${BASE}/styleguide`)).text();
  assert(
    'styleguide is noindex',
    /<meta name="robots" content="[^"]*noindex/.test(styleguide),
    'styleguide missing noindex',
  );

  const robots = await (await fetch(`${BASE}/robots.txt`)).text();
  assert('robots points at the sitemap', robots.includes('Sitemap:'), 'no Sitemap line');

  const og = await fetch(`${BASE}/og?title=Smoke%20test`);
  assert('og image renders', og.ok && og.headers.get('content-type')?.includes('image/png'),
    `status ${og.status}, type ${og.headers.get('content-type')}`);

  const missing = await fetch(`${BASE}/this-route-does-not-exist`);
  assert('unknown route returns 404', missing.status === 404, `status ${missing.status}`);

  const home = await (await fetch(`${BASE}/`)).text();
  assert('home page has JSON-LD', home.includes('application/ld+json'), 'no JSON-LD script');
} catch (error) {
  fail('smoke run', error.message);
} finally {
  server.kill('SIGTERM');
}

console.log([...checks, ...failures].join('\n'));
if (failures.length) {
  console.error(`\n${checks.length} passed, ${failures.length} failed`);
  if (serverLog.trim()) console.error(`\nserver log:\n${serverLog.trim()}`);
  process.exit(1);
}

console.log(`\n${checks.length} checks, 0 failed`);
process.exit(0);
