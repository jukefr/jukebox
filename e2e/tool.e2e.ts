import { expect, test } from '@playwright/test';
import type { Browser, BrowserContext, Page } from '@playwright/test';

const ROOM_URL = /\/r\/([A-Z0-9]{6})$/;

const VIDEO_A = 'https://www.youtube.com/watch?v=aqz-KE-bpKQ';
const VIDEO_B = 'https://youtu.be/dQw4w9WgXcQ';
const VIDEO_A_TITLE = 'Big Buck Bunny';
const VIDEO_B_TITLE = 'Never Gonna Give You Up';

async function newSession(browser: Browser) {
  const context = await browser.newContext();
  const page = await context.newPage();
  return { context, page };
}

async function startRoom(page: Page, name: string) {
  await page.goto('/');
  await page.getByLabel('Your name').fill(name);
  await page.getByRole('button', { name: 'Start a room' }).click();
  await expect(page).toHaveURL(ROOM_URL);
  await expect(page.locator('#conn')).toContainText('Live');
  const match = page.url().match(ROOM_URL);
  if (!match) throw new Error('room url was not created');
  return match[1];
}

async function joinRoom(page: Page, code: string, name: string) {
  await page.goto(`/r/${code}`);
  await expect(page.locator('#name-modal')).toBeVisible();
  await page.locator('#name-input').fill(name);
  await page.locator('#name-form').getByRole('button', { name: 'Join room' }).click();
  await expect(page.locator('#conn')).toContainText('Live');
  await expect(page.locator('#name-modal')).toBeHidden();
}

async function addLink(page: Page, url: string) {
  await page.locator('#add-input').fill(url);
  await page.locator('#add-btn').click();
  await expect(page.locator('#add-input')).toHaveValue('');
}

async function closeSession(context: BrowserContext) {
  await context.close();
}

test.describe('listening room', () => {
  test('creates a room and lets a guest join from the invite', async ({ browser }) => {
    const host = await newSession(browser);
    const guest = await newSession(browser);

    const code = await startRoom(host.page, 'Host');

    await expect(host.page.locator('#room-code')).toHaveText(code);
    await expect(host.page.locator('#qr-code svg')).toHaveCount(1);

    await joinRoom(guest.page, code, 'Guest');

    await expect(host.page.locator('#presence')).toHaveAttribute('title', /Host.*Guest/);
    await expect(guest.page.locator('#presence')).toHaveAttribute('title', /Host.*Guest/);
    await expect(guest.page.locator('#host-hint')).toContainText('The host controls playback');

    await closeSession(host.context);
    await closeSession(guest.context);
  });

  test('keeps the queue in sync across clients and enforces host permissions', async ({ browser }) => {
    const host = await newSession(browser);
    const guest = await newSession(browser);

    const code = await startRoom(host.page, 'Host');
    await joinRoom(guest.page, code, 'Guest');

    await addLink(guest.page, VIDEO_A);
    await expect(host.page.locator('#now-title')).toHaveText(VIDEO_A_TITLE);
    await expect(guest.page.locator('#now-title')).toHaveText(VIDEO_A_TITLE);

    await addLink(host.page, VIDEO_B);
    await expect(guest.page.locator('.queue-item .q-title')).toHaveText(VIDEO_B_TITLE);
    await expect(host.page.locator('.queue-item .q-title')).toHaveText(VIDEO_B_TITLE);

    const playB = host.page.getByRole('button', { name: `Play ${VIDEO_B_TITLE} now` });
    const removeBAsHost = host.page.getByRole('button', { name: `Remove ${VIDEO_B_TITLE} from queue` });
    await expect(playB).toBeVisible();
    await expect(removeBAsHost).toBeVisible();

    await expect(
      guest.page.getByRole('button', { name: `Play ${VIDEO_B_TITLE} now` }),
    ).toHaveCount(0);
    await expect(
      guest.page.getByRole('button', { name: `Remove ${VIDEO_B_TITLE} from queue` }),
    ).toHaveCount(0);

    await guest.page.locator('#add-input').fill(VIDEO_A);
    await guest.page.locator('#add-btn').click();
    await expect(guest.page.locator('#add-error')).toContainText('already in the queue');

    await host.page.getByRole('button', { name: `Remove ${VIDEO_B_TITLE} from queue` }).click();
    await expect(guest.page.locator('.queue-item .q-title')).toHaveCount(0);

    await closeSession(host.context);
    await closeSession(guest.context);
  });

  test('reconnects a guest without losing the room', async ({ browser }) => {
    const host = await newSession(browser);
    const guest = await newSession(browser);

    const code = await startRoom(host.page, 'Host');
    await joinRoom(guest.page, code, 'Guest');
    await addLink(host.page, VIDEO_B);
    await expect(guest.page.locator('#now-title')).toHaveText(VIDEO_B_TITLE);

    await guest.page.evaluate(() => {
      const socket = (window as typeof window & {
        __jukeboxSocket?: { io?: { engine?: { close: () => void } } };
      }).__jukeboxSocket;
      socket?.io?.engine?.close();
    });

    await expect(guest.page.locator('#conn')).toContainText('Reconnecting');
    await expect(guest.page.locator('#conn')).toContainText('Live', { timeout: 15_000 });
    await expect(guest.page.locator('#now-title')).toHaveText(VIDEO_B_TITLE);

    await closeSession(host.context);
    await closeSession(guest.context);
  });

  test('reorders the queue from the keyboard', async ({ browser }) => {
    const host = await newSession(browser);
    const guest = await newSession(browser);

    const code = await startRoom(host.page, 'Host');
    await joinRoom(guest.page, code, 'Guest');

    await addLink(host.page, VIDEO_A);
    await expect(host.page.locator('#now-title')).toHaveText(VIDEO_A_TITLE);
    await addLink(host.page, VIDEO_B);
    await addLink(host.page, 'https://soundcloud.com/forss/flickermood');

    await expect(host.page.locator('.queue-item .q-title')).toHaveText([
      VIDEO_B_TITLE,
      'Flickermood',
    ]);
    expect(
      await host.page.evaluate(() => Boolean((window as typeof window & { Sortable?: unknown }).Sortable)),
    ).toBe(true);

    const firstHandle = host.page.locator('.queue-item .q-drag').first();
    await firstHandle.focus();
    await host.page.keyboard.press('ArrowDown');

    await expect(host.page.locator('.queue-item .q-title')).toHaveText([
      'Flickermood',
      VIDEO_B_TITLE,
    ]);
    await expect(guest.page.locator('.queue-item .q-title')).toHaveText([
      'Flickermood',
      VIDEO_B_TITLE,
    ]);

    await closeSession(host.context);
    await closeSession(guest.context);
  });

  test('room typography is IBM Plex Sans and JetBrains Mono, with no serif faces', async ({ browser }) => {
    const host = await newSession(browser);

    const normalize = (value: string) =>
      value.replace(/["'\\]/g, '').replace(/[\s_-]+/g, '').toLowerCase();

    const familyOf = (selector: string) =>
      host.page
        .locator(selector)
        .first()
        .evaluate((element) => getComputedStyle(element).fontFamily);

    const hasSerifFallback = (value: string) =>
      /(^|,\s*)(serif|georgia|times new roman)(\s*,|\s*$)/i.test(value);

    await startRoom(host.page, 'Host');
    await addLink(host.page, VIDEO_A);
    await expect(host.page.locator('#now-title')).toHaveText(VIDEO_A_TITLE);
    await host.page.evaluate(() => document.fonts.ready.then(() => true));

    const faces = normalize(
      await host.page.evaluate(() => Array.from(document.fonts, (face) => face.family).join(' ')),
    );
    expect(faces).toContain('ibmplexsans');
    expect(faces).toContain('jetbrainsmono');
    expect(faces).not.toContain('instrumentserif');

    expect(normalize(await familyOf('body'))).toContain('ibmplexsans');
    expect(normalize(await familyOf('#now-title'))).toContain('ibmplexsans');
    expect(normalize(await familyOf('.queue-head h2'))).toContain('ibmplexsans');
    expect(normalize(await familyOf('.now-eyebrow'))).toContain('jetbrainsmono');
    expect(normalize(await familyOf('.queue-head p'))).toContain('jetbrainsmono');
    expect(hasSerifFallback(await familyOf('#now-title'))).toBe(false);
    expect(hasSerifFallback(await familyOf('.queue-head h2'))).toBe(false);

    await closeSession(host.context);
  });

  test('hands the host role to the guest when the host leaves', async ({ browser }) => {
    const host = await newSession(browser);
    const guest = await newSession(browser);

    const code = await startRoom(host.page, 'Host');
    await joinRoom(guest.page, code, 'Guest');
    await addLink(host.page, VIDEO_A);
    await expect(guest.page.locator('#now-title')).toHaveText(VIDEO_A_TITLE);

    await closeSession(host.context);

    await expect(guest.page.locator('#host-banner')).toBeVisible({ timeout: 15_000 });
    await guest.page.getByRole('button', { name: 'Take over' }).click();

    await expect(guest.page.locator('#host-banner')).toBeHidden();
    await expect(guest.page.locator('#host-hint')).toContainText('You control playback');
    await expect(guest.page.locator('#presence')).toHaveAttribute('title', /Guest.*host/);

    await closeSession(guest.context);
  });
});
