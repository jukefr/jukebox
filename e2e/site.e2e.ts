import { expect, test } from '@playwright/test';

import { site } from '../site.config';

test.describe('site shell', () => {
  test('home renders the room form and navigation', async ({ page }) => {
    await page.goto('/');

    await expect(page.getByRole('heading', { level: 1 })).toContainText('One queue');
    await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible();
    await expect(page.getByLabel('Your name')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Start a room' })).toBeVisible();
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
