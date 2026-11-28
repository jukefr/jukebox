import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

async function openTool(page: Page) {
  await page.goto('/');
  // React takes over the server-rendered markup after hydration. Filling before
  // that point is a classic race: the state resets to the server value.
  await expect(page.getByTestId('demo-tool')).toHaveAttribute('data-hydrated', 'true');
}

test.describe('demo tool', () => {
  test('counts words and characters as you type', async ({ page }) => {
    await openTool(page);

    const input = page.getByLabel('Paste something');
    await input.fill('one two three');

    await expect(page.getByTestId('stat-words')).toHaveText('3');
    await expect(page.getByTestId('stat-characters')).toHaveText('13');
    await expect(page.getByTestId('stat-minutes')).toHaveText('1 min');
  });

  test('clears back to zero', async ({ page }) => {
    await openTool(page);

    const input = page.getByLabel('Paste something');
    await input.fill('something');
    await page.getByRole('button', { name: 'Clear' }).click();

    await expect(input).toHaveValue('');
    await expect(page.getByTestId('stat-words')).toHaveText('0');
  });

  test('the counter is not server rendered with stale values', async ({ page }) => {
    await openTool(page);
    await expect(page.getByTestId('stat-words')).toHaveText('0');
  });
});
