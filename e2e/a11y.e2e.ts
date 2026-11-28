import path from 'node:path';

import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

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
});
