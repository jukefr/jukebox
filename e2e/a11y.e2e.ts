import path from 'node:path';
import { createRequire } from 'node:module';

import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

// The French page speaks French, including the join dialog and the connection line, so the expected
// strings come out of the catalogue instead of being written in English here.
const require = createRequire(import.meta.url);
const fr = require('../messages/fr.json') as typeof import('../messages/en.json');

/**
 * Runs axe on a page the way a screen reader user meets it: after the client
 * script has done its first paint, so the room page is checked in its joined
 * state and not only in its skeleton state.
 */
async function audit(page: Page, url: string) {  await page.goto(url);
  await page.waitForLoadState('load');
  await page.waitForTimeout(400);

  await page.addScriptTag({ path: path.join(process.cwd(), 'node_modules/axe-core/axe.min.js') });

  const result = await page.evaluate(async () => {
    const axe = (window as unknown as { axe: { run: (doc: Document) => Promise<unknown> } }).axe;
    return (await axe.run(document)) as {
      violations: Array<{ id: string; impact?: string; nodes: Array<{ target: string[] }> }>;
    };
  });

  return result.violations.map(
    (violation) =>
      `${violation.id} (${violation.impact}) on ${violation.nodes
        .map((node) => node.target.join(' '))
        .join(', ')}`,
  );
}

test.describe('accessibility', () => {
  async function startRoom(page: Page, name: string) {
    await page.goto('/');
    await page.getByLabel('Your name').fill(name);
    await page.getByRole('button', { name: 'Start a room' }).click();
    await expect(page).toHaveURL(/\/r\/[A-Z0-9]{6}$/);
    await expect(page.locator('#conn')).toContainText('Live');
    const match = page.url().match(/\/r\/([A-Z0-9]{6})$/);
    if (!match) throw new Error('room url was not created');
    return match[1];
  }
  test('no axe violations on the home page', async ({ page }) => {
    expect(await audit(page, '/')).toEqual([]);
  });

  test('no axe violations on the faq', async ({ page }) => {
    expect(await audit(page, '/faq')).toEqual([]);
  });

  test('no axe violations on a guide with a code block', async ({ page }) => {
    expect(await audit(page, '/guides/share-a-music-queue')).toEqual([]);
  });

  test('guide code block stays accessible at 390px wide', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await audit(page, '/guides/share-a-music-queue')).toEqual([]);
  });

  test('no axe violations on a room a guest has joined', async ({ page }) => {
    const code = await startRoom(page, 'Axe host');
    const guest = await page.context().browser()!.newContext();
    const guestPage = await guest.newPage();

    await guestPage.goto(`/r/${code}`);
    await guestPage.locator('#name-input').fill('Axe guest');
    await guestPage.locator('#name-form').getByRole('button', { name: 'Join room' }).click();
    await expect(guestPage.locator('#conn')).toContainText('Live');

    expect(await audit(guestPage, guestPage.url())).toEqual([]);
    await guest.close();
  });

  test('the page keeps one main landmark', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('main')).toHaveCount(1);

    await startRoom(page, 'Axe host');
    await expect(page.locator('main')).toHaveCount(1);
  });

  test('the join dialog is announced once and the form inside it keeps its form role', async ({ page }) => {
    const code = await startRoom(page, 'Axe host');
    const guest = await page.context().browser()!.newContext();
    const guestPage = await guest.newPage();

    await guestPage.goto(`/r/${code}`);
    await expect(guestPage.locator('#name-modal')).toBeVisible();
    await expect(guestPage.getByRole('dialog')).toHaveCount(1);
    await expect(guestPage.locator('#name-form')).not.toHaveAttribute('role', 'dialog');

    await guest.close();
  });

  test('no axe violations on an arabic page', async ({ page }) => {
    expect(await audit(page, '/ar')).toEqual([]);
  });

  test('a room opened in french renders and stays clean', async ({ page }) => {
    const code = await startRoom(page, 'Axe host');
    const french = await page.context().browser()!.newContext();
    const frenchPage = await french.newPage();

    await frenchPage.goto(`/fr/r/${code}`);
    await frenchPage.locator('#name-input').fill('Invité');
    await frenchPage
      .locator('#name-form')
      .getByRole('button', { name: fr.room.joinRoom })
      .click();
    await expect(frenchPage.locator('#conn')).toContainText(new RegExp(fr.room.live));
    await expect(frenchPage.locator('#room-name')).toBeVisible();
    await expect(frenchPage.locator('#player-frame')).toHaveCount(1);
    await expect(frenchPage.locator('#add-form')).toBeVisible();
    await expect(frenchPage.locator('#notfound')).toBeHidden();
    await expect(frenchPage.locator('html')).toHaveAttribute('lang', 'fr');

    expect(await audit(frenchPage, frenchPage.url())).toEqual([]);
    await french.close();
  });

  test('no axe violations when the mini-player is open', async ({ page }) => {
    await startRoom(page, 'Axe host');
    await page.locator('#add-input').fill('https://www.youtube.com/watch?v=aqz-KE-bpKQ');
    await page.locator('#add-btn').click();
    await expect(page.locator('#now-title')).toHaveText('Big Buck Bunny');
    await page.locator('#mini-btn').click();
    await expect(page.locator('#mini-player')).toBeVisible();

    await page.addScriptTag({ path: path.join(process.cwd(), 'node_modules/axe-core/axe.min.js') });
    const violations = await page.evaluate(async () => {
      const axe = (window as unknown as { axe: { run: (doc: Document) => Promise<unknown> } }).axe;
      const result = (await axe.run(document)) as {
        violations: Array<{ id: string; impact?: string; nodes: Array<{ target: string[] }> }>;
      };
      return result.violations.map(
        (v) => `${v.id} (${v.impact}) on ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
      );
    });
    expect(violations).toEqual([]);
  });

  test('no axe violations on /styleguide and dark-stock pages', async ({ page }) => {
    expect(await audit(page, '/styleguide')).toEqual([]);

    await page.goto('/', { waitUntil: 'networkidle' });
    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
    await page.addScriptTag({ path: path.join(process.cwd(), 'node_modules/axe-core/axe.min.js') });
    const homeDarkViolations = await page.evaluate(async () => {
      const axe = (window as unknown as { axe: { run: (doc: Document) => Promise<unknown> } }).axe;
      const result = (await axe.run(document)) as {
        violations: Array<{ id: string; impact?: string; nodes: Array<{ target: string[] }> }>;
      };
      return result.violations.map(
        (v) => `${v.id} (${v.impact}) on ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
      );
    });
    expect(homeDarkViolations).toEqual([]);

    await startRoom(page, 'Dark host');
    await page.evaluate(() => {
      document.documentElement.setAttribute('data-theme', 'dark');
      const banner = document.getElementById('host-banner');
      if (banner) banner.hidden = false;
    });
    await page.addScriptTag({ path: path.join(process.cwd(), 'node_modules/axe-core/axe.min.js') });
    const roomDarkViolations = await page.evaluate(async () => {
      const axe = (window as unknown as { axe: { run: (doc: Document) => Promise<unknown> } }).axe;
      const result = (await axe.run(document)) as {
        violations: Array<{ id: string; impact?: string; nodes: Array<{ target: string[] }> }>;
      };
      return result.violations.map(
        (v) => `${v.id} (${v.impact}) on ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
      );
    });
    expect(roomDarkViolations).toEqual([]);
  });

  test('no axe violations when the presence popover is open on mobile in light, dark, and RTL', async ({ page }) => {
    const code = await startRoom(page, 'Maya Lin');
    const guestA = await page.context().browser()!.newContext({ viewport: { width: 390, height: 844 } });
    const guestB = await page.context().browser()!.newContext();
    const guestAPage = await guestA.newPage();
    const guestBPage = await guestB.newPage();

    await guestAPage.goto(`/r/${code}`);
    await guestAPage.locator('#name-input').fill('Samira Patel');
    await guestAPage.locator('#name-form').getByRole('button', { name: 'Join room' }).click();
    await expect(guestAPage.locator('#conn')).toContainText('Live');

    await guestBPage.goto(`/r/${code}`);
    await guestBPage.locator('#name-input').fill('Tessa Park');
    await guestBPage.locator('#name-form').getByRole('button', { name: 'Join room' }).click();
    await expect(guestBPage.locator('#conn')).toContainText('Live');

    await expect(guestAPage.locator('#presence .avatar.is-more')).toBeVisible();
    await guestAPage.locator('#presence .avatar.is-host').click();
    await expect(guestAPage.locator('#presence-popover')).toBeVisible();

    await guestAPage.addScriptTag({ path: path.join(process.cwd(), 'node_modules/axe-core/axe.min.js') });
    const runAxe = async (target: Page) =>
      target.evaluate(async () => {
        const axe = (window as unknown as { axe: { run: (doc: Document) => Promise<unknown> } }).axe;
        const result = (await axe.run(document)) as {
          violations: Array<{ id: string; impact?: string; nodes: Array<{ target: string[] }> }>;
        };
        return result.violations.map(
          (v) => `${v.id} (${v.impact}) on ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
        );
      });

    expect(await runAxe(guestAPage)).toEqual([]);

    // Roster popover (+1) in dark mode on mobile.
    await guestAPage.locator('#presence .avatar.is-more').click();
    await expect(guestAPage.locator('#presence-popover')).toContainText('Tessa Park');
    await guestAPage.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
    expect(await runAxe(guestAPage)).toEqual([]);

    // Arabic RTL mobile room with popover open stays inside viewport and axe-clean.
    const arContext = await page.context().browser()!.newContext({ viewport: { width: 390, height: 844 } });
    const arPage = await arContext.newPage();
    await arPage.goto(`/ar/r/${code}`);
    await arPage.locator('#name-input').fill('ليلى');
    await arPage.locator('#modal-submit').click();
    await expect(arPage.locator('#name-modal')).toBeHidden();
    await expect(arPage.locator('#presence .avatar.is-host')).toBeVisible();
    await arPage.locator('#presence .avatar.is-host').click();
    await expect(arPage.locator('#presence-popover')).toBeVisible();
    const arBox = await arPage.locator('#presence-popover').boundingBox();
    expect(arBox).not.toBeNull();
    expect(arBox!.x).toBeGreaterThanOrEqual(0);
    expect(arBox!.x + arBox!.width).toBeLessThanOrEqual(390);
    await arPage.addScriptTag({ path: path.join(process.cwd(), 'node_modules/axe-core/axe.min.js') });
    expect(await runAxe(arPage)).toEqual([]);

    await arContext.close();
    await guestA.close();
    await guestB.close();
  });

  test('no axe violations after toggling dark mode via the real header and room controls', async ({
    page,
  }) => {
    const runAxe = async () => {
      await page.addScriptTag({
        path: path.join(process.cwd(), 'node_modules/axe-core/axe.min.js'),
      });
      return page.evaluate(async () => {
        const axe = (window as unknown as { axe: { run: (doc: Document) => Promise<unknown> } }).axe;
        const result = (await axe.run(document)) as {
          violations: Array<{ id: string; impact?: string; nodes: Array<{ target: string[] }> }>;
        };
        return result.violations.map(
          (v) => `${v.id} (${v.impact}) on ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
        );
      });
    };

    await page.goto('/', { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: 'Dark mode' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    expect(await runAxe()).toEqual([]);

    await page.goto('/guides/share-a-music-queue', { waitUntil: 'networkidle' });
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    expect(await runAxe()).toEqual([]);

    await page.goto('/styleguide', { waitUntil: 'networkidle' });
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    expect(await runAxe()).toEqual([]);

    await startRoom(page, 'Dark Toggle Host');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await page.locator('#add-input').fill('https://www.youtube.com/watch?v=aqz-KE-bpKQ');
    await page.locator('#add-btn').click();
    await expect(page.locator('#now-title')).toHaveText('Big Buck Bunny');
    await page.locator('#mini-btn').click();
    await expect(page.locator('#mini-player')).toBeVisible();
    expect(await runAxe()).toEqual([]);

    // Toggle back to light inside the room and verify clean state.
    await page.getByRole('button', { name: 'Dark mode' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    expect(await runAxe()).toEqual([]);
  });

  test('no axe violations with an active playlist vote in light, dark, mobile 320px, and Arabic RTL', async ({
    page,
  }) => {
    const code = await startRoom(page, 'Vote Host');
    const guestCtx = await page.context().browser()!.newContext({ viewport: { width: 320, height: 640 } });
    const guestPage = await guestCtx.newPage();

    const runAxeOn = async (target: Page) => {
      await target.addScriptTag({
        path: path.join(process.cwd(), 'node_modules/axe-core/axe.min.js'),
      });
      return target.evaluate(async () => {
        const axe = (window as unknown as { axe: { run: (doc: Document) => Promise<unknown> } }).axe;
        const result = (await axe.run(document)) as {
          violations: Array<{ id: string; impact?: string; nodes: Array<{ target: string[] }> }>;
        };
        return result.violations.map(
          (v) => `${v.id} (${v.impact}) on ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
        );
      });
    };

    const arCtx = await page.context().browser()!.newContext({ viewport: { width: 390, height: 844 } });
    const arPage = await arCtx.newPage();

    try {
      await guestPage.goto(`/r/${code}`);
      await guestPage.locator('#name-input').fill('Mobile Voter');
      await guestPage.locator('#modal-submit').click();
      await expect(guestPage.locator('#conn')).toContainText('Live');

      await arPage.goto(`/ar/r/${code}`);
      await arPage.locator('#name-input').fill('سارة');
      await arPage.locator('#modal-submit').click();
      await expect(arPage.locator('#name-modal')).toBeHidden();
      await expect(page.locator('#presence')).toHaveAttribute('title', /سارة/);

      // Open 2 concurrent playlist votes (YouTube + SoundCloud) and cast a No vote on the second
      // so both Yes-selected and No-selected states + stacked cards are audited together.
      await page.locator('#add-input').fill('https://www.youtube.com/playlist?list=PLjukeboxtest01');
      await page.locator('#add-btn').click();
      await expect(page.locator('#playlist-votes .playlist-vote-card')).toHaveCount(1);

      await page.locator('#add-input').fill('https://soundcloud.com/forss/sets/soulhack');
      await page.locator('#add-btn').click();
      await expect(page.locator('#playlist-votes .playlist-vote-card')).toHaveCount(2);
      await expect(guestPage.locator('#playlist-votes .playlist-vote-card')).toHaveCount(2);
      await expect(arPage.locator('#playlist-votes .playlist-vote-card')).toHaveCount(2);

      await guestPage.locator('#playlist-votes .playlist-vote-card').nth(1).locator('.pv-btn--no').click();
      await expect(guestPage.locator('#playlist-votes .playlist-vote-card').nth(1).locator('.pv-btn--no')).toHaveAttribute(
        'aria-pressed',
        'true',
      );

      // Verify countdown timers are NOT inside a live region (avoiding 1s screen-reader spam).
      await expect(page.locator('#playlist-votes')).not.toHaveAttribute('aria-live', /.+/);
      await expect(page.locator('#playlist-votes .pv-timer').first()).toHaveAttribute('aria-live', 'off');
      await expect(page.locator('#playlist-votes .pv-tally-text').first()).toHaveAttribute('aria-live', 'polite');

      // Desktop light + dark.
      expect(await runAxeOn(page)).toEqual([]);
      await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
      expect(await runAxeOn(page)).toEqual([]);

      // Mobile 320px dark + zero horizontal overflow with 2 stacked vote cards.
      await guestPage.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
      const overflow320 = await guestPage.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      );
      expect(overflow320).toBeLessThanOrEqual(0);
      expect(await runAxeOn(guestPage)).toEqual([]);

      // Arabic RTL mobile 390px with 2 stacked vote cards + zero horizontal overflow.
      const arOverflow = await arPage.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      );
      expect(arOverflow).toBeLessThanOrEqual(0);
      expect(await runAxeOn(arPage)).toEqual([]);
    } finally {
      await arCtx.close();
      await guestCtx.close();
    }
  });

  test('no axe violations with the room language selector open in light, dark, mobile 320px, and Arabic RTL', async ({
    page,
  }) => {
    const code = await startRoom(page, 'Lang Axe Host');

    const runAxeOn = async (target: Page) => {
      await target.addScriptTag({
        path: path.join(process.cwd(), 'node_modules/axe-core/axe.min.js'),
      });
      return target.evaluate(async () => {
        const axe = (window as unknown as { axe: { run: (doc: Document) => Promise<unknown> } }).axe;
        const result = (await axe.run(document)) as {
          violations: Array<{ id: string; impact?: string; nodes: Array<{ target: string[] }> }>;
        };
        return result.violations.map(
          (v) => `${v.id} (${v.impact}) on ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
        );
      });
    };

    const mobileCtx = await page.context().browser()!.newContext({ viewport: { width: 320, height: 640 } });
    const mobilePage = await mobileCtx.newPage();
    const arCtx = await page.context().browser()!.newContext({ viewport: { width: 390, height: 844 } });
    const arPage = await arCtx.newPage();

    try {
      // Desktop light + dark with header popover open.
      await page.locator('.room-header [data-room-lang-toggle]').click();
      await expect(page.locator('#room-lang-popover')).toBeVisible();
      expect(await runAxeOn(page)).toEqual([]);

      await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
      expect(await runAxeOn(page)).toEqual([]);

      // Mobile 320px dark: #name-modal with #modal-lang-popover open, then joined with header popover open.
      await mobilePage.goto(`/r/${code}`);
      await expect(mobilePage.locator('#name-modal')).toBeVisible();
      await mobilePage.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
      await mobilePage.locator('#name-modal [data-room-lang-toggle]').click();
      await expect(mobilePage.locator('#modal-lang-popover')).toBeVisible();
      expect(await runAxeOn(mobilePage)).toEqual([]);
      await mobilePage.keyboard.press('Escape');
      await expect(mobilePage.locator('#modal-lang-popover')).toBeHidden();

      await mobilePage.locator('#name-input').fill('Mobile Axe');
      await mobilePage.locator('#modal-submit').click();
      await expect(mobilePage.locator('#conn')).toContainText('Live');
      await mobilePage.locator('.room-header [data-room-lang-toggle]').click();
      await expect(mobilePage.locator('#room-lang-popover')).toBeVisible();
      expect(await runAxeOn(mobilePage)).toEqual([]);

      // Arabic RTL mobile 390px: #name-modal with #modal-lang-popover open, then joined with header popover open.
      await arPage.goto(`/ar/r/${code}`);
      await expect(arPage.locator('#name-modal')).toBeVisible();
      await arPage.locator('#name-modal [data-room-lang-toggle]').click();
      await expect(arPage.locator('#modal-lang-popover')).toBeVisible();
      expect(await runAxeOn(arPage)).toEqual([]);
      await arPage.keyboard.press('Escape');
      await expect(arPage.locator('#modal-lang-popover')).toBeHidden();

      await arPage.locator('#name-input').fill('نور');
      await arPage.locator('#modal-submit').click();
      await expect(arPage.locator('#name-modal')).toBeHidden();
      await arPage.locator('.room-header [data-room-lang-toggle]').click();
      await expect(arPage.locator('#room-lang-popover')).toBeVisible();
      expect(await runAxeOn(arPage)).toEqual([]);

      // Closed room (#notfound) with header popover open in light and dark mode.
      await page.goto('/r/NOPE99');
      await expect(page.locator('#notfound')).toBeVisible();
      await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));
      await page.locator('.room-header [data-room-lang-toggle]').click();
      await expect(page.locator('#room-lang-popover')).toBeVisible();
      expect(await runAxeOn(page)).toEqual([]);
      await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
      expect(await runAxeOn(page)).toEqual([]);
    } finally {
      await arCtx.close();
      await mobileCtx.close();
    }
  });

  test('no axe violations with YouTube search results open in light, dark, mobile 320px, and Arabic RTL', async ({
    page,
  }) => {
    const code = await startRoom(page, 'Search Axe Host');

    const runAxeOn = async (target: Page) => {
      await target.addScriptTag({
        path: path.join(process.cwd(), 'node_modules/axe-core/axe.min.js'),
      });
      return target.evaluate(async () => {
        const axe = (window as unknown as { axe: { run: (doc: Document) => Promise<unknown> } }).axe;
        const result = (await axe.run(document)) as {
          violations: Array<{ id: string; impact?: string; nodes: Array<{ target: string[] }> }>;
        };
        return result.violations.map(
          (v) => `${v.id} (${v.impact}) on ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
        );
      });
    };

    // Queue one Jukebox FM track so both queued and addable states appear together in search results.
    await page.locator('#add-input').fill('https://www.youtube.com/watch?v=ytpl0000001');
    await page.locator('#add-btn').click();
    await expect(page.locator('#now-title')).toHaveText('Midnight Cruiser');

    const mobileCtx = await page.context().browser()!.newContext({ viewport: { width: 320, height: 640 } });
    const mobilePage = await mobileCtx.newPage();
    const arCtx = await page.context().browser()!.newContext({ viewport: { width: 390, height: 844 } });
    const arPage = await arCtx.newPage();

    try {
      // Desktop light + dark with results open.
      await page.locator('#add-input').fill('jukebox');
      await page.locator('#add-btn').click();
      await expect(page.locator('#search-results-list .sr-item')).toHaveCount(5);
      await expect(page.locator('#search-results-list .sr-item.is-queued')).toHaveCount(1);
      expect(await runAxeOn(page)).toEqual([]);

      await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
      expect(await runAxeOn(page)).toEqual([]);

      // Mobile 320px dark with results open and zero horizontal overflow.
      await mobilePage.goto(`/r/${code}`);
      await mobilePage.locator('#name-input').fill('Mobile Search');
      await mobilePage.locator('#modal-submit').click();
      await expect(mobilePage.locator('#conn')).toContainText('Live');
      await mobilePage.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
      await mobilePage.locator('#add-input').fill('jukebox');
      await mobilePage.locator('#add-btn').click();
      await expect(mobilePage.locator('#search-results-list .sr-item')).toHaveCount(5);

      const overflow320 = await mobilePage.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      );
      expect(overflow320).toBeLessThanOrEqual(0);
      expect(await runAxeOn(mobilePage)).toEqual([]);

      // Arabic RTL mobile 390px with search results + empty state and zero horizontal overflow.
      await arPage.goto(`/ar/r/${code}`);
      await arPage.locator('#name-input').fill('نور');
      await arPage.locator('#modal-submit').click();
      await expect(arPage.locator('#name-modal')).toBeHidden();
      await arPage.locator('#add-input').fill('jukebox');
      await arPage.locator('#add-btn').click();
      await expect(arPage.locator('#search-results-list .sr-item')).toHaveCount(5);

      const arOverflow = await arPage.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      );
      expect(arOverflow).toBeLessThanOrEqual(0);
      expect(await runAxeOn(arPage)).toEqual([]);

      await arPage.locator('#add-input').fill('zzznomatch');
      await arPage.locator('#add-btn').click();
      await expect(arPage.locator('#search-status')).toBeVisible();
      expect(await runAxeOn(arPage)).toEqual([]);
    } finally {
      await arCtx.close();
      await mobileCtx.close();
    }
  });

  test('no axe violations on /stats in light, dark, mobile, and Arabic RTL', async ({ page }) => {
    expect(await audit(page, '/stats')).toEqual([]);

    // Switch to Peak listeners line chart, open hourly table, and check dark mode.
    await page.getByRole('tab', { name: 'Peak listeners' }).click();
    await page.locator('.stats-hourly-details > summary').click();
    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
    await page.addScriptTag({ path: path.join(process.cwd(), 'node_modules/axe-core/axe.min.js') });
    const darkViolations = await page.evaluate(async () => {
      const axe = (window as unknown as { axe: { run: (doc: Document) => Promise<unknown> } }).axe;
      const result = (await axe.run(document)) as {
        violations: Array<{ id: string; impact?: string; nodes: Array<{ target: string[] }> }>;
      };
      return result.violations.map(
        (v) => `${v.id} (${v.impact}) on ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
      );
    });
    expect(darkViolations).toEqual([]);

    // Mobile 390px and Arabic RTL.
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await audit(page, '/stats')).toEqual([]);
    expect(await audit(page, '/ar/stats')).toEqual([]);
  });
});
