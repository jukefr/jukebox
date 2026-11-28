import { describe, expect, test } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { site } from '../site.config';
import { guides, guideBySlug } from './guides';
import { formatDate } from './i18n/format';
import sitemap from '../app/sitemap';
import robots from '../app/robots';

const ROOT = path.resolve(import.meta.dirname, '..');

/**
 * Map a public href to the file that should render it. Every page lives in the
 * `(en)` route group now, so English is served from the unprefixed URL while the
 * same body is reused under `app/[locale]`.
 */
function routeFile(href: string) {
  if (href === '/') return path.join(ROOT, 'app/(en)/page.tsx');
  return path.join(ROOT, 'app/(en)', href.replace(/^\//, ''), 'page.tsx');
}

describe('guides registry', () => {
  test('lists the three listening-room guides', () => {
    expect(guides.map((guide) => guide.slug)).toEqual([
      'start-a-listening-room',
      'share-a-music-queue',
      'fix-embedded-playback',
    ]);
  });

  test('slugs are unique', () => {
    const slugs = guides.map((guide) => guide.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
  });

  test('slugs are url safe', () => {
    for (const guide of guides) {
      expect(guide.slug).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
    }
  });

  test('every guide is rendered by the slug route', () => {
    const page = path.join(ROOT, 'app/(en)/guides/[slug]/page.tsx');
    expect(existsSync(page)).toBe(true);
    const source = readFileSync(page, 'utf8');
    expect(source).toContain('generateStaticParams');
  });

  test('every guide has a sane read time and date', () => {
    for (const guide of guides) {
      expect(guide.minutes).toBeGreaterThan(0);
      expect(guide.minutes).toBeLessThan(60);
      expect(Number.isNaN(new Date(`${guide.date}T00:00:00Z`).getTime())).toBe(false);
    }
  });

  test('guideBySlug finds an entry and returns undefined otherwise', () => {
    expect(guideBySlug(guides[0].slug)).toEqual(guides[0]);
    expect(guideBySlug('does-not-exist')).toBeUndefined();
  });

  test('formatDate is stable, readable and per locale', () => {
    expect(formatDate('en', '2026-11-28')).toBe('28 November 2026');
    expect(formatDate('de', '2026-11-28')).toBe('28. November 2026');
  });
});

describe('navigation', () => {
  test('every nav and footer link has a route file', () => {
    const hrefs = [
      ...site.nav.map((item) => item.href),
      ...site.footer.product.map((item) => item.href),
      ...site.footer.legal.map((item) => item.href),
    ];

    for (const href of new Set(hrefs)) {
      expect(existsSync(routeFile(href)), `missing route for ${href}`).toBe(true);
    }
  });

  test('nav hrefs are root relative', () => {
    for (const item of site.nav) expect(item.href.startsWith('/')).toBe(true);
  });
});

describe('sitemap', () => {
  const entries = sitemap();
  const urls = entries.map((entry) => entry.url);

  test('contains every static page', () => {
    for (const href of ['/', '/guides', '/faq', '/about', '/contact', '/privacy', '/terms']) {
      expect(urls).toContain(new URL(href, site.domain).toString());
    }
  });

  test('contains every guide', () => {
    for (const guide of guides) {
      expect(urls).toContain(new URL(`/guides/${guide.slug}`, site.domain).toString());
    }
  });

  test('excludes the style guide', () => {
    expect(urls.some((url) => url.includes('/styleguide'))).toBe(false);
  });

  test('excludes temporary rooms in every locale', () => {
    expect(urls.some((url) => new URL(url).pathname.split('/').includes('r'))).toBe(false);
  });

  test('has no duplicate urls', () => {
    expect(new Set(urls).size).toBe(urls.length);
  });
});

describe('robots', () => {
  test('points at the sitemap and blocks the style guide', () => {
    const config = robots();
    expect(config.sitemap).toBe(new URL('/sitemap.xml', site.domain).toString());
    const rules = Array.isArray(config.rules) ? config.rules : [config.rules];
    expect(JSON.stringify(rules)).toContain('/styleguide');
  });
});
