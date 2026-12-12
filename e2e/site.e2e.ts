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

  test('landing form stays wired after client-side SPA navigation and locale switching', async ({
    page,
  }) => {
    await page.goto('/');
    await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Guides' }).click();
    await expect(page).toHaveURL(/\/guides$/);

    // Return to home via client-side Next.js <Link> and verify #entry-form still creates a room.
    await page.locator('.site-head .brand').click();
    await expect(page).toHaveURL(/\/$/);
    await page.getByLabel('Your name').fill('SpaTester');
    await page.getByRole('button', { name: 'Start a room' }).click();
    await expect(page).toHaveURL(/\/r\/[A-Z0-9]{6}$/);

    // Switch between two prefixed locales (/fr -> /de) via footer link and verify German copy & redirect.
    await page.goto('/fr');
    await page.locator('footer .lang-switch').getByRole('link', { name: 'Deutsch' }).click();
    await expect(page).toHaveURL(/\/de$/);
    await page.locator('#display-name').fill('');
    await page.locator('#create-btn').click();
    await expect(page.locator('#landing-error')).toHaveText(de.landing.nameRequired);

    await page.locator('#display-name').fill('DeutschHost');
    await page.locator('#create-btn').click();
    await expect(page).toHaveURL(/\/de\/r\/[A-Z0-9]{6}$/);
  });
});

test.describe('dark mode', () => {
  test('toggles dark mode, updates colors and theme-color, and persists across reloads and routes', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(message.text());
    });

    await page.goto('/', { waitUntil: 'networkidle' });
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');

    const toggle = page.getByRole('button', { name: en.common.theme.darkMode });
    await expect(toggle).toBeVisible();
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');

    const lightBg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);

    // Clicking the toggle must emit jukebox:theme-change exactly once (no MutationObserver echo).
    await page.evaluate(() => {
      (window as typeof window & { __themeEvents?: string[] }).__themeEvents = [];
      window.addEventListener('jukebox:theme-change', (event) => {
        const detail = (event as CustomEvent<{ theme?: string }>).detail;
        (window as typeof window & { __themeEvents?: string[] }).__themeEvents?.push(
          detail?.theme ?? '',
        );
      });
    });

    await toggle.click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');
    await expect(toggle).toHaveAttribute('title', en.common.theme.switchToLight);
    await page.waitForTimeout(50);
    expect(
      await page.evaluate(
        () => (window as typeof window & { __themeEvents?: string[] }).__themeEvents,
      ),
    ).toEqual(['dark']);

    // Home showcase swaps to dark-mode product screenshot and loads cleanly.
    const darkShowcase = page.locator('[data-slot="room-showcase"] img.theme-img--dark');
    const lightShowcase = page.locator('[data-slot="room-showcase"] img.theme-img--light');
    await expect(darkShowcase).toBeVisible();
    await expect(lightShowcase).toBeHidden();
    await expect
      .poll(() =>
        darkShowcase.evaluate((img) => (img as HTMLImageElement).complete && (img as HTMLImageElement).naturalWidth),
      )
      .toBeGreaterThan(0);

    const darkBg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    expect(darkBg).not.toBe(lightBg);

    const stored = await page.evaluate(() => localStorage.getItem('jukebox:theme'));
    expect(stored).toBe('dark');

    const themeColors = await page
      .locator('meta[name="theme-color"]')
      .evaluateAll((nodes) => nodes.map((n) => n.getAttribute('content')));
    expect(themeColors.length).toBeGreaterThan(0);
    for (const color of themeColors) expect(color).toBe('#0d1018');

    // Persists across full reload with zero console/hydration errors.
    await page.reload({ waitUntil: 'networkidle' });
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');

    // Persists across SPA navigation and locale switch.
    await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Guides' }).click();
    await expect(page).toHaveURL(/\/guides$/);
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

    await page.goto('/de/faq', { waitUntil: 'networkidle' });
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    const deToggle = page.getByRole('button', { name: de.common.theme.darkMode });
    await expect(deToggle).toHaveAttribute('aria-pressed', 'true');

    // Toggling back to light restores light stock and persists across reload.
    await deToggle.click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await expect(deToggle).toHaveAttribute('aria-pressed', 'false');
    await page.reload({ waitUntil: 'networkidle' });
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');

    expect(errors).toEqual([]);
  });

  test('follows prefers-color-scheme: dark by default, respects explicit override, and reacts to live OS changes', async ({
    browser,
  }) => {
    const context = await browser.newContext({ colorScheme: 'dark' });
    const page = await context.newPage();

    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(message.text());
    });

    await page.goto('/', { waitUntil: 'networkidle' });
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    const toggle = page.getByRole('button', { name: en.common.theme.darkMode });
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');
    expect(await page.evaluate(() => localStorage.getItem('jukebox:theme'))).toBeNull();

    // Live OS switch updates when no explicit preference is saved.
    await page.emulateMedia({ colorScheme: 'light' });
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');

    await page.emulateMedia({ colorScheme: 'dark' });
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');

    // Explicit toggle overrides dark OS preference and survives reload and OS flips.
    await toggle.click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await page.reload({ waitUntil: 'networkidle' });
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await page.emulateMedia({ colorScheme: 'light' });
    await page.emulateMedia({ colorScheme: 'dark' });
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');

    expect(errors).toEqual([]);
    await context.close();
  });

  test('applies dark mode via CSS media query even when JavaScript is disabled', async ({
    browser,
  }) => {
    const context = await browser.newContext({
      colorScheme: 'dark',
      javaScriptEnabled: false,
    });
    const page = await context.newPage();
    await page.goto('/');

    // In dark mode with JS off, computed body background should be midnight stock (dark),
    // not cotton-white light stock.
    const lightCtx = await browser.newContext({
      colorScheme: 'light',
      javaScriptEnabled: false,
    });
    const lightPage = await lightCtx.newPage();
    await lightPage.goto('/');

    const darkBg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    const lightBg = await lightPage.evaluate(() => getComputedStyle(document.body).backgroundColor);
    expect(darkBg).not.toBe(lightBg);

    await lightCtx.close();
    await context.close();
  });

  test('syncs dark mode across open tabs in the same browser context', async ({ context }) => {
    const tabA = await context.newPage();
    const tabB = await context.newPage();

    await tabA.goto('/', { waitUntil: 'networkidle' });
    await tabB.goto('/faq', { waitUntil: 'networkidle' });
    await expect(tabB.locator('html')).toHaveAttribute('data-theme', 'light');

    await tabA.getByRole('button', { name: en.common.theme.darkMode }).click();
    await expect(tabA.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(tabB.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(tabB.getByRole('button', { name: en.common.theme.darkMode })).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    await tabA.close();
    await tabB.close();
  });

  test('keeps explicit toggle override across OS flips when localStorage is blocked', async ({
    browser,
  }) => {
    const context = await browser.newContext({ colorScheme: 'dark' });
    await context.addInitScript(() => {
      Object.defineProperty(window, 'localStorage', {
        configurable: true,
        get() {
          throw new DOMException('The operation is insecure.', 'SecurityError');
        },
      });
    });
    const page = await context.newPage();

    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(message.text());
    });

    await page.goto('/faq', { waitUntil: 'networkidle' });
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

    const toggle = page.getByRole('button', { name: en.common.theme.darkMode });
    await toggle.click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');

    // Live OS scheme changes must not clobber the user's explicit in-session choice.
    await page.emulateMedia({ colorScheme: 'light' });
    await page.emulateMedia({ colorScheme: 'dark' });
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');

    expect(errors).toEqual([]);
    await context.close();
  });

  test('reverts to printable light paper and dark ink under print media when dark mode is active', async ({
    page,
  }) => {
    await page.goto('/guides/fix-embedded-playback', { waitUntil: 'networkidle' });
    const lightPrint = await page.evaluate(() => ({
      sectionBg: getComputedStyle(document.querySelector('.section')!).backgroundColor,
      h1Color: getComputedStyle(document.querySelector('h1')!).color,
      pColor: getComputedStyle(document.querySelector('.prose p')!).color,
    }));

    await page.getByRole('button', { name: en.common.theme.darkMode }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    const darkScreenBg = await page.evaluate(
      () => getComputedStyle(document.querySelector('.section')!).backgroundColor,
    );
    expect(darkScreenBg).not.toBe(lightPrint.sectionBg);

    await page.emulateMedia({ media: 'print' });
    const darkPrint = await page.evaluate(() => ({
      sectionBg: getComputedStyle(document.querySelector('.section')!).backgroundColor,
      h1Color: getComputedStyle(document.querySelector('h1')!).color,
      pColor: getComputedStyle(document.querySelector('.prose p')!).color,
    }));
    expect(darkPrint).toEqual(lightPrint);
  });

  test('header toggle stays inside 390px and 320px viewports with no overflow across long and RTL locales', async ({
    browser,
  }) => {
    for (const width of [390, 320]) {
      const context = await browser.newContext({ viewport: { width, height: 844 } });
      const page = await context.newPage();

      for (const route of ['/', '/es', '/pt', '/ar', '/ur', '/ru', '/de']) {
        await page.goto(route, { waitUntil: 'networkidle' });
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - window.innerWidth,
        );
        expect(overflow, `${route}@${width} horizontal overflow`).toBeLessThanOrEqual(0);

        const box = await page.locator('.site-head [data-theme-toggle]').boundingBox();
        expect(box, `${route}@${width} toggle box`).not.toBeNull();
        expect(box!.x, `${route}@${width} toggle left`).toBeGreaterThanOrEqual(0);
        expect(box!.x + box!.width, `${route}@${width} toggle right`).toBeLessThanOrEqual(width);

        if (width === 390 && route === '/') {
          const brandBox = await page.locator('.site-head .brand').boundingBox();
          expect(brandBox).not.toBeNull();
          expect(Math.abs(brandBox!.y + brandBox!.height / 2 - (box!.y + box!.height / 2))).toBeLessThan(8);
        }
      }

      await context.close();
    }
  });
});

test.describe('live stats dashboard', () => {
  test('renders privacy-safe aggregate counts, updates live when rooms are active, and leaks zero PII', async ({
    browser,
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(message.text());
    });

    await page.goto('/');
    await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Stats' }).click();
    await expect(page).toHaveURL(/\/stats$/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(en.stats.title);

    // Chart tabs switch cleanly and hourly data table opens.
    await page.getByRole('tab', { name: en.stats.timeline.listenersTab }).click();
    await expect(page.getByRole('tab', { name: en.stats.timeline.listenersTab })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await page.getByRole('tab', { name: en.stats.timeline.roomsTab }).click();
    await expect(page.getByRole('tab', { name: en.stats.timeline.roomsTab })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await page.getByRole('tab', { name: en.stats.timeline.tracksTab }).click();
    await page.getByText(en.stats.timeline.tableToggle).click();
    await expect(page.locator('.stats-hourly-table tbody tr')).toHaveCount(24);

    // Open a room in a second context with a distinctive display name and add a track.
    const roomContext = await browser.newContext();
    const roomPage = await roomContext.newPage();
    await roomPage.goto('/');
    await roomPage.getByLabel('Your name').fill('PrivateStatHost');
    await roomPage.getByRole('button', { name: 'Start a room' }).click();
    await expect(roomPage).toHaveURL(/\/r\/[A-Z0-9]{6}$/);
    await expect(roomPage.locator('#conn')).toContainText('Live');
    const code = roomPage.url().match(/\/r\/([A-Z0-9]{6})$/)![1];

    await roomPage.locator('#add-input').fill('https://www.youtube.com/watch?v=aqz-KE-bpKQ');
    await roomPage.locator('#add-btn').click();
    await expect(roomPage.locator('#now-title')).toHaveText('Big Buck Bunny');

    // Refresh /stats and confirm counts reflect the live room with zero private info in DOM.
    await page.getByRole('button', { name: en.stats.refresh }).click();
    await expect(async () => {
      const listeners = Number((await page.locator('[data-stat="listeners-now"]').textContent())?.replace(/,/g, '') ?? 0);
      const activeRooms = Number((await page.locator('[data-stat="active-rooms"]').textContent())?.replace(/,/g, '') ?? 0);
      const queued = Number((await page.locator('[data-stat="queued-tracks"]').textContent())?.replace(/,/g, '') ?? 0);
      expect(listeners).toBeGreaterThanOrEqual(1);
      expect(activeRooms).toBeGreaterThanOrEqual(1);
      expect(queued).toBeGreaterThanOrEqual(1);
    }).toPass({ timeout: 5000 });

    const bodyText = await page.locator('main').innerText();
    expect(bodyText).not.toContain(code);
    expect(bodyText).not.toContain('PrivateStatHost');
    expect(bodyText).not.toContain('Big Buck Bunny');

    // Localized & RTL routes render cleanly with zero console/page errors.
    await page.goto('/ar/stats', { waitUntil: 'networkidle' });
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    const arOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(arOverflow).toBeLessThanOrEqual(0);

    await roomContext.close();
    expect(errors).toEqual([]);

    // Error state shows an inline alert and recovers cleanly on Retry.
    await page.goto('/stats', { waitUntil: 'networkidle' });
    await page.route('**/api/stats', (route) =>
      route.fulfill({ status: 503, contentType: 'application/json', body: '{"error":"unavailable"}' }),
    );
    await page.getByRole('button', { name: en.stats.refresh }).click();
    await expect(page.locator('.stats-alert')).toBeVisible();
    await page.unroute('**/api/stats');
    await page.locator('.stats-alert__retry').click();
    await expect(page.locator('.stats-alert')).toHaveCount(0);
  });

  test('supports keyboard tabs, bar click pinning, singular copy, localized percents, and zero SVG clipping at scale', async ({
    page,
  }) => {
    await page.goto('/stats', { waitUntil: 'networkidle' });

    // WAI-ARIA arrow keys cycle tabs cleanly.
    const tracksTab = page.getByRole('tab', { name: en.stats.timeline.tracksTab });
    const listenersTab = page.getByRole('tab', { name: en.stats.timeline.listenersTab });
    const roomsTab = page.getByRole('tab', { name: en.stats.timeline.roomsTab });
    await tracksTab.focus();
    await page.keyboard.press('ArrowRight');
    await expect(listenersTab).toHaveAttribute('aria-selected', 'true');
    await expect(listenersTab).toBeFocused();
    await page.keyboard.press('End');
    await expect(roomsTab).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('Home');
    await expect(tracksTab).toHaveAttribute('aria-selected', 'true');

    // Click a chart bar to pin readout, move pointer away, then click again to unpin.
    const firstHit = page.locator('.stats-svg .stats-hit').first();
    await firstHit.click();
    await expect(page.locator('.stats-chart-readout__selected')).toBeVisible();
    await page.mouse.move(10, 10);
    await expect(page.locator('.stats-chart-readout__selected')).toBeVisible();
    await firstHit.click();
    await expect(page.locator('.stats-chart-readout__selected')).toHaveCount(0);

    // Large numbers must never clip outside the SVG viewBox, and room states must sum to 100%.
    await page.route('**/api/stats', async (route) => {
      const real = await route.fetch();
      const data = await real.json();
      data.live.activeRooms = 200;
      data.live.liveRooms = 200;
      data.live.playingRooms = 99;
      data.live.openIdleRooms = 101;
      data.live.standbyRooms = 0;
      data.last24h.buckets = data.last24h.buckets.map((b: Record<string, unknown>, i: number) => ({
        ...b,
        tracks: i === 23 ? 1_250_000 : 120_000 + i * 20_000,
      }));
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(data) });
    });
    await page.getByRole('button', { name: en.stats.refresh }).click();
    await expect(page.locator('.stats-panel').nth(1).locator('.stats-legend__row dd').first()).toContainText('99 (49%)');
    await expect(page.locator('.stats-panel').nth(1).locator('.stats-legend__row dd').nth(1)).toContainText('101 (51%)');

    const clipped = await page.evaluate(() => {
      const svg = document.querySelector('.stats-svg');
      if (!svg) return ['missing svg'];
      const sr = svg.getBoundingClientRect();
      const out: string[] = [];
      for (const el of svg.querySelectorAll('text')) {
        const r = el.getBoundingClientRect();
        if (r.width === 0) continue;
        if (r.left < sr.left - 1 || r.right > sr.right + 1 || r.top < sr.top - 1 || r.bottom > sr.bottom + 1) {
          out.push(el.textContent || '');
        }
      }
      return out;
    });
    expect(clipped).toEqual([]);

    // Singular grammar renders cleanly when counts equal 1.
    await page.unroute('**/api/stats');
    await page.route('**/api/stats', async (route) => {
      const real = await route.fetch();
      const data = await real.json();
      data.live.activeContributors = 1;
      data.last24h.tracksAdded = 1;
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(data) });
    });
    await page.getByRole('button', { name: en.stats.refresh }).click();
    await expect(page.locator('[data-stat="active-contributors"]')).toHaveText('1 person added songs');
    await expect(page.locator('.stats-chart-readout__legend')).toContainText('1 track queued in 24 hours');
    await page.unroute('**/api/stats');

    // Bengali locale renders localized Bengali digits for percentages (no ASCII 0-9).
    await page.goto('/bn/stats', { waitUntil: 'networkidle' });
    const bnSharePct = (await page.locator('.stats-share-block__pct').first().textContent())?.trim() ?? '';
    expect(bnSharePct).not.toMatch(/[0-9]/);
  });
});
