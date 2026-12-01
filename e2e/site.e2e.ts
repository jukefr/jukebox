import { expect, test } from '@playwright/test';
import { createRequire } from 'node:module';

import { LOCALES } from '../lib/i18n/locales';
import { site } from '../site.config';

// Playwright's transform refuses a bare JSON import without an import attribute, so the catalogues
// are loaded the way the audit tooling loads them.
const require = createRequire(import.meta.url);
type Messages = typeof import('../messages/en.json');
const en = require('../messages/en.json') as Messages;
const de = require('../messages/de.json') as Messages;

test.describe('site shell', () => {
  test('home renders the room form and navigation', async ({ page }) => {
    await page.goto('/');

    await expect(page.getByRole('heading', { level: 1 })).toContainText('One queue');
    await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible();
    await expect(page.getByLabel('Your name')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Start a room' })).toBeVisible();
    await expect(page.locator(`footer a[href="${site.social.kofi}"]`)).toBeVisible();
  });

  test('navigation reaches a guide', async ({ page }) => {
    await page.goto('/');

    await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Guides' }).click();
    await expect(page).toHaveURL(/\/guides$/);

    await page.getByRole('link', { name: /Start a listening room/ }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Start a listening room');
  });

  test('page metadata is complete', async ({ page }) => {
    await page.goto('/guides/fix-embedded-playback');

    const title = await page.title();
    expect(title.length).toBeGreaterThan(15);
    expect(title).toContain('Fix embedded playback');

    const description = await page.locator('meta[name="description"]').getAttribute('content');
    expect(description?.length ?? 0).toBeGreaterThan(60);

    const canonical = await page.locator('link[rel="canonical"]').getAttribute('href');
    expect(canonical).toBe(new URL('/guides/fix-embedded-playback', site.domain).toString());

    const ogImage = await page.locator('meta[property="og:image"]').getAttribute('content');
    expect(ogImage).toContain('/og?title=');

    const ogType = await page.locator('meta[property="og:type"]').getAttribute('content');
    expect(ogType).toBe('article');
  });

  test('a room page is noindex and renders the room shell', async ({ page }) => {
    const response = await page.goto('/r/ABC234');

    expect(response?.status()).toBe(200);
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
    await expect(page.locator('#notfound')).toBeVisible();
  });

  test('sitemap and robots respond', async ({ request }) => {
    const sitemap = await request.get('/sitemap.xml');
    expect(sitemap.ok()).toBeTruthy();
    const sitemapText = await sitemap.text();
    expect(sitemapText).toContain('<urlset');
    expect(sitemapText).toContain('/guides/start-a-listening-room');
    expect(sitemapText).not.toContain('/r/');

    const robots = await request.get('/robots.txt');
    expect(robots.ok()).toBeTruthy();
    expect(await robots.text()).toContain('Sitemap:');
  });

  test('unknown routes return 404', async ({ page }) => {
    const response = await page.goto('/this-route-does-not-exist');
    expect(response?.status()).toBe(404);
    await expect(page.getByRole('heading', { level: 1 })).toContainText('not here');
  });

  test('ads stay off until configured', async ({ page }) => {
    await page.goto('/');

    await expect(page.locator('script[src*="adsbygoogle"]')).toHaveCount(0);
    await expect(page.getByRole('dialog', { name: 'Advertising cookies' })).toHaveCount(0);
  });

  test('the skip link is the first tab stop', async ({ page }) => {
    await page.goto('/');
    await page.keyboard.press('Tab');
    await expect(page.locator('.skip-link')).toBeFocused();
  });

  test('the faq opens and closes', async ({ page }) => {
    await page.goto('/faq');

    const question = page.getByText('Do I need an account?');
    await question.click();

    await expect(page.getByText(/Type a display name/).first()).toBeVisible();
  });

  test('no horizontal overflow', async ({ page }) => {
    await page.goto('/');
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
  });

  test('typography is IBM Plex Sans and JetBrains Mono, with no serif faces', async ({ page }) => {
    const normalize = (value: string) =>
      value.replace(/["'\\]/g, '').replace(/[\s_-]+/g, '').toLowerCase();

    const familyOf = (selector: string) =>
      page
        .locator(selector)
        .first()
        .evaluate((element) => getComputedStyle(element).fontFamily);

    const hasSerifFallback = (value: string) =>
      /(^|,\s*)(serif|georgia|times new roman)(\s*,|\s*$)/i.test(value);

    const registeredFaces = async () => {
      await page.evaluate(() => document.fonts.ready.then(() => true));
      return normalize(
        await page.evaluate(() => Array.from(document.fonts, (face) => face.family).join(' ')),
      );
    };

    await page.goto('/');
    const homeFaces = await registeredFaces();
    expect(homeFaces).toContain('ibmplexsans');
    expect(homeFaces).toContain('jetbrainsmono');
    expect(homeFaces).not.toContain('instrumentserif');

    expect(normalize(await familyOf('h1'))).toContain('ibmplexsans');
    expect(normalize(await familyOf('body'))).toContain('ibmplexsans');
    expect(hasSerifFallback(await familyOf('h1'))).toBe(false);
    expect(hasSerifFallback(await familyOf('body'))).toBe(false);

    await page.goto('/guides/fix-embedded-playback');
    expect(normalize(await registeredFaces())).not.toContain('instrumentserif');
    expect(normalize(await familyOf('h1'))).toContain('ibmplexsans');
    expect(normalize(await familyOf('.prose p'))).toContain('ibmplexsans');

    await page.goto('/styleguide');
    expect(normalize(await registeredFaces())).not.toContain('instrumentserif');
    expect(normalize(await familyOf('h1'))).toContain('ibmplexsans');
    expect(normalize(await familyOf('.cell__label'))).toContain('jetbrainsmono');
    expect(normalize(await familyOf('pre code'))).toContain('jetbrainsmono');
  });

  test('the page logs no errors', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(message.text());
    });

    await page.goto('/', { waitUntil: 'networkidle' });
    expect(errors).toEqual([]);
  });

});

test.describe('locales', () => {
  test('the root is english and left to right', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
  });

  test('a prefixed page is self describing', async ({ page }) => {
    await page.goto('/fr/faq');

    await expect(page.locator('html')).toHaveAttribute('lang', 'fr');

    const canonical = await page.locator('link[rel="canonical"]').getAttribute('href');
    expect(canonical).toBe(new URL('/fr/faq', site.domain).toString());

    const ogLocale = await page.locator('meta[property="og:locale"]').getAttribute('content');
    expect(ogLocale).toBe('fr_FR');
  });

  test('every available locale is announced with hreflang', async ({ page }) => {
    await page.goto('/faq');

    const tags = await page
      .locator('link[rel="alternate"][hreflang]')
      .evaluateAll((nodes) => nodes.map((node) => node.getAttribute('hreflang')));

    for (const locale of LOCALES) expect(tags).toContain(locale);
    expect(tags).toContain('x-default');
  });

  test('arabic reads right to left', async ({ page }) => {
    await page.goto('/ar');
    await expect(page.locator('html')).toHaveAttribute('lang', 'ar');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  });

  test('the language switcher keeps the reader on the same page', async ({ page }) => {
    await page.goto('/faq');

    // Everything on the German page is German, the switcher's own label included, so the expected
    // text comes out of the message file rather than being hard-coded in English here.
    const switcher = page.getByRole('navigation', { name: en.common.nav.language });
    await switcher.getByRole('link', { name: 'Deutsch' }).click();

    await expect(page).toHaveURL(/\/de\/faq$/);
    await expect(page.locator('html')).toHaveAttribute('lang', 'de');
    await expect(
      page
        .getByRole('navigation', { name: de.common.nav.language })
        .getByRole('link', { name: 'Deutsch' }),
    ).toHaveAttribute('aria-current', 'page');
  });

  test('a room under a locale stays noindex', async ({ page }) => {
    await page.goto('/fr/r/ABC234');
    await expect(page.locator('html')).toHaveAttribute('lang', 'fr');
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
  });
});
