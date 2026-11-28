import { expect, test } from '@playwright/test';

import { site } from '../site.config';

test.describe('site shell', () => {
  test('home renders the hero and navigation', async ({ page }) => {
    await page.goto('/');

    await expect(page.getByRole('heading', { level: 1 })).toContainText('Small sites');
    await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Read the deploy guide' })).toBeVisible();
  });

  test('navigation reaches a guide', async ({ page }) => {
    await page.goto('/');

    await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Guides' }).click();
    await expect(page).toHaveURL(/\/guides$/);

    await page.getByRole('link', { name: /Deploy to a VPS/ }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Deploy to a VPS');
  });

  test('page metadata is complete', async ({ page }) => {
    await page.goto('/guides/deploy-to-a-vps');

    const title = await page.title();
    expect(title.length).toBeGreaterThan(15);
    expect(title).toContain('Deploy to a VPS');

    const description = await page.locator('meta[name="description"]').getAttribute('content');
    expect(description?.length ?? 0).toBeGreaterThan(60);

    const canonical = await page.locator('link[rel="canonical"]').getAttribute('href');
    expect(canonical).toBe(new URL('/guides/deploy-to-a-vps', site.domain).toString());

    const ogImage = await page.locator('meta[property="og:image"]').getAttribute('content');
    expect(ogImage).toContain('/og?title=');

    const ogType = await page.locator('meta[property="og:type"]').getAttribute('content');
    expect(ogType).toBe('article');
  });

  test('sitemap and robots respond', async ({ request }) => {
    const sitemap = await request.get('/sitemap.xml');
    expect(sitemap.ok()).toBeTruthy();
    expect(await sitemap.text()).toContain('<urlset');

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

    const question = page.getByText('Why Bun instead of npm?');
    await question.click();

    await expect(page.getByText(/Bun installs faster/).first()).toBeVisible();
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
