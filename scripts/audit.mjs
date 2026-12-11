#!/usr/bin/env node
/**
 * The audit gate. Not a linter: this measures the deployed site.
 *
 *   bun run audit https://qr.juke.fr
 *   bun run audit https://box.juke.fr --json
 *   bun run audit https://qr.juke.fr --no-lighthouse     # axe/metadata only, ~1 minute
 *
 * It walks the site's own sitemap, and for every page checks what `verify` cannot see: axe across
 * two viewports, one and only one heading, a canonical URL, hreflang coverage for every advertised
 * locale, and the headers and redirects the host actually sends. Then it asks Lighthouse for its
 * four scores on a sample of pages.
 *
 * Two rules make that affordable once a site speaks twelve languages. The sitemap is 10 routes × 12
 * locales, not 10 pages, and a Lighthouse run costs about 17 seconds, so:
 *
 *   - axe runs on every page in the sitemap, at both viewports, from one navigation per page.
 *   - Lighthouse runs on one page per route shape in the default locale (both viewports) and on
 *     each translated locale's home page (mobile). That is the axis that catches a layout broken by
 *     a long German word or an RTL page whose switcher fell off the edge, without pretending that
 *     240 Lighthouse runs are a good use of an afternoon.
 *
 * Exits non-zero on an axe violation, a heading problem, a missing canonical, an hreflang gap, or a
 * Lighthouse accessibility/SEO score below 100. Performance is *reported*, never gated: it moves
 * with the machine it runs on, and a gate that fails on a busy laptop teaches people to ignore it.
 *
 * Requires the project's own devDependencies (`playwright` or `playwright-core`, `axe-core`) and,
 * for the score table only, a `lighthouse` binary — `bunx lighthouse` is fine.
 */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const LOCALES = ['en', 'zh', 'hi', 'es', 'ar', 'fr', 'bn', 'pt', 'id', 'ur', 'ru', 'de'];
const VIEWPORTS = [
  { name: 'mobile', width: 390, height: 844, mobile: true },
  { name: 'desktop', width: 1366, height: 900, mobile: false },
];

const args = process.argv.slice(2);
const base = args.find((a) => a.startsWith('http'));
const asJson = args.includes('--json');
const skipLighthouse = args.includes('--no-lighthouse');

if (!base) {
  console.error('usage: bun run audit <https://example.com> [--json] [--no-lighthouse]');
  process.exit(2);
}

const origin = new URL(base).origin;
const problems = [];
const notes = [];

function fail(message) {
  problems.push(message);
}

function note(message) {
  notes.push(message);
}

async function loadPlaywright() {
  for (const name of ['playwright', 'playwright-core']) {
    try {
      return await import(name);
    } catch {
      /* try the next one */
    }
  }
  throw new Error('audit needs playwright or playwright-core in devDependencies');
}

async function axeSource() {
  // axe-core's own browser build, taken from wherever the package is installed.
  let main = 'axe-core';
  try {
    const resolved = import.meta.resolve('axe-core');
    if (resolved.startsWith('file:')) main = new URL('./axe.min.js', resolved).href;
  } catch {
    throw new Error('audit needs axe-core in devDependencies');
  }
  return readFile(new URL(main), 'utf8');
}

/** The sitemap is the list of pages that matter; anything not in it is not indexed and not audited. */
async function sitemapPaths() {
  const response = await fetch(`${origin}/sitemap.xml`);
  if (!response.ok) throw new Error(`sitemap.xml returned ${response.status}`);
  const xml = await response.text();
  const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => new URL(match[1]));
  // Keep only the origin's own URLs, and keep the path relative for reporting.
  return [...new Set(locs.filter((url) => url.origin === origin).map((url) => url.pathname))].sort();
}

/** A sitemap path split into its locale prefix and the rest of the route. */
function splitLocale(path) {
  const segments = path.split('/').filter(Boolean);
  const first = segments[0];
  if (first && first !== 'en' && LOCALES.includes(first)) {
    return { locale: first, route: `/${segments.slice(1).join('/')}`.replace(/\/$/, '') || '/' };
  }
  return { locale: 'en', route: path };
}

/**
 * A route shape collapses a family of pages: `/guides/wifi-qr-code` and `/guides/print-a-qr-code`
 * are one shape, `/guides/:`. The first segment is kept so the table still reads as a site map.
 */
function routeShape(route) {
  const segments = route.split('/').filter(Boolean);
  if (segments.length <= 1) return `/${segments[0] ?? ''}`;
  return `/${segments[0]}/:`;
}

function sample(paths) {
  const englishByShape = new Map();
  const translatedHomes = new Map();

  for (const path of paths) {
    const { locale, route } = splitLocale(path);
    if (locale === 'en') {
      const shape = routeShape(route);
      // Prefer the shallowest example of each shape, so `/guides` wins over `/guides/x`.
      const current = englishByShape.get(shape);
      if (!current || route.length < current.route.length) englishByShape.set(shape, { path, route });
    } else if (route === '/') {
      translatedHomes.set(locale, path);
    }
  }

  return [
    // Every route shape in the default locale, both viewports.
    ...[...englishByShape.values()].map((entry) => ({ path: entry.path, viewports: ['mobile', 'desktop'] })),
    // One translated page per locale: the home page is the one every locale has.
    ...[...translatedHomes.values()].map((path) => ({ path, viewports: ['mobile'] })),
  ];
}

async function headerReport() {
  const response = await fetch(`${origin}/`, { redirect: 'manual' });
  const headers = response.headers;
  const required = {
    'strict-transport-security': /max-age=[1-9]/,
    'x-content-type-options': /nosniff/,
    'referrer-policy': /./,
    'permissions-policy': /./,
  };
  for (const [name, pattern] of Object.entries(required)) {
    const value = headers.get(name);
    if (!value) fail(`missing header: ${name}`);
    else if (!pattern.test(value)) fail(`header ${name} does not look right: ${value}`);
  }
  if (headers.get('x-powered-by')) fail(`X-Powered-By leaks the stack: ${headers.get('x-powered-by')}`);
  if (headers.get('server')) note(`Server header present: ${headers.get('server')}`);

  // Plain http has to move to https, permanently, in one hop.
  if (origin.startsWith('https://')) {
    const insecure = await fetch(origin.replace('https://', 'http://'), { redirect: 'manual' }).catch(() => null);
    if (!insecure) note('http:// did not answer (fine behind a host that refuses the port)');
    else if (![301, 308].includes(insecure.status)) fail(`http:// answered ${insecure.status}, expected 301 or 308`);
  }

  const missing = await fetch(`${origin}/this-page-should-not-exist-${Date.now()}`, { redirect: 'manual' });
  if (missing.status !== 404) fail(`an unknown path answered ${missing.status}, expected 404`);
}

async function pageReport(page, path, axeSourceText, advertisedLocales) {
  const url = new URL(path, origin).toString();
  const result = { path, viewports: {}, h1: 0, canonical: null, hreflang: [], robots: null, og: false };

  // One navigation per page, then axe at each viewport size. Resizing after load is enough because
  // the layout differences are CSS; navigating twice would double the load for the same evidence.
  try {
    const response = await page.goto(url, { waitUntil: 'load', timeout: 45000 });
    if (response && !response.ok()) fail(`${path} answered ${response.status()}`);
  } catch (error) {
    fail(`${path} did not load: ${String(error.message).split('\n')[0]}`);
    return result;
  }

  result.h1 = await page.evaluate(() => document.querySelectorAll('h1').length);
  result.canonical = await page.evaluate(
    () => document.querySelector('link[rel="canonical"]')?.getAttribute('href') ?? null,
  );
  result.robots = await page.evaluate(
    () => document.querySelector('meta[name="robots"]')?.getAttribute('content') ?? null,
  );
  result.og = await page.evaluate(() => Boolean(document.querySelector('meta[property="og:image"]')));
  result.hreflang = await page.evaluate(() =>
    [...document.querySelectorAll('link[rel="alternate"][hreflang]')].map((link) =>
      link.getAttribute('hreflang'),
    ),
  );

  for (const viewport of VIEWPORTS) {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    try {
      await page.addScriptTag({ content: axeSourceText });
      const violations = await page.evaluate(async () => {
        const results = await window.axe.run(document, {
          runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'] },
        });
        return results.violations.map((violation) => ({
          id: violation.id,
          impact: violation.impact,
          help: violation.help,
          nodes: violation.nodes.map((node) => node.target.join(' ')).slice(0, 4),
        }));
      });
      result.viewports[viewport.name] = violations;
      for (const violation of violations) {
        fail(`${path} [${viewport.name}] axe ${violation.id} (${violation.impact}): ${violation.nodes.join(', ')}`);
      }
    } catch (error) {
      fail(`${path} [${viewport.name}] axe did not run: ${String(error.message).split('\n')[0]}`);
    }
  }

  if (result.h1 !== 1) fail(`${path} has ${result.h1} h1 elements, exactly one is required`);
  if (!result.canonical) fail(`${path} has no canonical link`);
  else if (!result.canonical.startsWith(origin)) fail(`${path} canonical points elsewhere: ${result.canonical}`);
  if (!result.og) fail(`${path} has no og:image`);
  if (/noindex/.test(result.robots ?? '')) note(`${path} is noindex (${result.robots}) — fine if deliberate`);

  // hreflang has to name every locale the sitemap advertises, plus x-default, and nothing else.
  // Deriving the expectation from the sitemap is what lets this run against a site that has not
  // translated everything yet: there the only advertised locale is English, and that is correct.
  const expected = [...advertisedLocales, 'x-default'];
  const present = new Set(result.hreflang);
  for (const tag of expected) if (!present.has(tag)) fail(`${path} has no hreflang for ${tag}`);
  for (const tag of present) {
    if (tag === 'x-default') continue;
    if (!LOCALES.includes(tag)) fail(`${path} advertises hreflang ${tag}, which is not a configured locale`);
    else if (!advertisedLocales.includes(tag)) {
      fail(`${path} advertises hreflang ${tag}, but the sitemap has no translated page for it`);
    }
  }

  return result;
}

function lighthouse(url, viewport) {
  const out = join(dir, `${viewport.name}-${Buffer.from(url).toString('hex').slice(-24)}.json`);
  const flags = [
    'lighthouse',
    url,
    '--output=json',
    `--output-path=${out}`,
    '--quiet',
    '--chrome-flags=--headless=new --no-sandbox --mute-audio',
    ...(viewport.mobile ? ['--form-factor=mobile'] : ['--preset=desktop']),
  ];
  // `bunx` fetches lighthouse on demand, so the gate does not drag a 40MB dependency into every
  // project that never runs it. Set CHROME_PATH if the browser is not the one Playwright manages.
  const run = spawnSync('bunx', flags, { encoding: 'utf8', env: process.env });
  if (run.status !== 0 || !existsSync(out)) return null;
  return out;
}

const dir = await mkdtemp(join(tmpdir(), 'audit-'));
const { chromium } = await loadPlaywright();
const axeSourceText = await axeSource();
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || undefined,
  args: ['--no-sandbox', '--mute-audio'],
});

const report = { origin, generatedAt: new Date().toISOString(), pages: [], scores: {}, headers: {}, problems, notes };

try {
  await headerReport();

  const paths = await sitemapPaths();
  // A locale counts as advertised when the sitemap carries a page under its prefix.
  const advertisedLocales = ['en', ...LOCALES.filter((locale) => locale !== 'en' && paths.some((path) => splitLocale(path).locale === locale))];

  const context = await browser.newContext();
  const page = await context.newPage();
  let done = 0;
  for (const path of paths) {
    report.pages.push(await pageReport(page, path, axeSourceText, advertisedLocales));
    done += 1;
    if (process.stdout.isTTY) process.stdout.write(`\raxe ${done}/${paths.length}`);
  }
  if (process.stdout.isTTY) process.stdout.write('\n');
  await context.close();

  const targets = skipLighthouse ? [] : sample(paths);
  if (!skipLighthouse && !asJson) {
    console.log(`lighthouse: ${targets.length} runs, about ${Math.round(targets.length * 17 / 60)} minutes`);
  }
  for (const target of targets) {
    const url = new URL(target.path, origin).toString();
    report.scores[target.path] = {};
    for (const viewport of VIEWPORTS.filter((entry) => target.viewports.includes(entry.name))) {
      const file = lighthouse(url, viewport);
      if (!file) {
        note(`lighthouse did not run for ${target.path} [${viewport.name}] — is it installed? (bunx lighthouse --version)`);
        continue;
      }
      const json = JSON.parse(await readFile(file, 'utf8'));
      const categories = json.categories ?? {};
      report.scores[target.path][viewport.name] = Object.fromEntries(
        Object.entries(categories).map(([key, value]) => [key, Math.round((value.score ?? 0) * 100)]),
      );
      for (const key of ['accessibility', 'seo']) {
        const score = report.scores[target.path][viewport.name][key];
        if (typeof score === 'number' && score < 100) {
          fail(`lighthouse ${key} ${score} on ${target.path} [${viewport.name}]`);
        }
      }
    }
  }
} finally {
  await browser.close();
  await rm(dir, { recursive: true, force: true });
}

if (asJson) {
  console.log(JSON.stringify(report, null, 2));
} else {
  console.log(`\n${origin} — ${report.pages.length} pages from sitemap.xml`);
  console.log(
    `locales advertised by the sitemap: ${[...new Set(report.pages.flatMap((entry) => entry.hreflang))]
      .filter((tag) => tag !== 'x-default')
      .join(' ')}`,
  );

  console.log('page'.padEnd(34) + 'view  perf  a11y   bp  seo');
  for (const [path, scores] of Object.entries(report.scores)) {
    for (const viewport of VIEWPORTS) {
      const score = scores[viewport.name];
      if (!score) continue;
      console.log(
        path.padEnd(34) +
          viewport.name.padEnd(6) +
          String(score.performance ?? '—').padStart(4) +
          String(score.accessibility ?? '—').padStart(6) +
          String(score['best-practices'] ?? '—').padStart(5) +
          String(score.seo ?? '—').padStart(5),
      );
    }
  }

  const axeCount = report.pages.reduce(
    (total, entry) => total + Object.values(entry.viewports).reduce((sum, list) => sum + list.length, 0),
    0,
  );
  console.log(`\naxe: ${axeCount} violation types across ${report.pages.length} pages × 2 viewports`);
  if (notes.length) console.log(`notes:\n${notes.map((line) => `  · ${line}`).join('\n')}`);
  if (problems.length) {
    console.log(`\n${problems.length} problem(s):\n${problems.map((line) => `  ✗ ${line}`).join('\n')}`);
  } else {
    console.log('\nall gates passed');
  }
}

process.exit(problems.length ? 1 : 0);
