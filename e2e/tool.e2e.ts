import { createRequire } from 'node:module';
import path from 'node:path';

import { expect, test } from '@playwright/test';
import type { Browser, BrowserContext, Page } from '@playwright/test';
import { io as ioClient } from 'socket.io-client';

import { LOCALES } from '../lib/i18n/locales';

const require = createRequire(import.meta.url);
type Messages = typeof import('../messages/en.json');
const en = require('../messages/en.json') as Messages;
const fr = require('../messages/fr.json') as Messages;
const ar = require('../messages/ar.json') as Messages;
const de = require('../messages/de.json') as Messages;
const ur = require('../messages/ur.json') as Messages;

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

  test('toggles the small view mini-player and respects host vs guest controls', async ({ browser }) => {
    const host = await newSession(browser);
    const guest = await newSession(browser);

    const code = await startRoom(host.page, 'Host');
    await joinRoom(guest.page, code, 'Guest');

    await addLink(host.page, VIDEO_A);
    await addLink(host.page, 'https://soundcloud.com/forss/flickermood');
    await expect(host.page.locator('#now-title')).toHaveText(VIDEO_A_TITLE);

    await expect(host.page.locator('#mini-btn')).toBeVisible();
    await host.page.locator('#mini-btn').click();
    await expect(host.page.locator('.jb-room')).toHaveClass(/is-mini-mode/);
    await expect(host.page.locator('#mini-player')).toBeVisible();
    await expect(host.page.locator('#mini-title')).toHaveText(VIDEO_A_TITLE);
    await expect(host.page.locator('#mini-skip-btn')).toBeVisible();

    await guest.page.locator('#mini-btn').click();
    await expect(guest.page.locator('#mini-player')).toBeVisible();
    await expect(guest.page.locator('#mini-skip-btn')).toBeHidden();

    // Skipping from the mini-player advances both clients cleanly.
    await host.page.locator('#mini-skip-btn').click();
    await expect(host.page.locator('#mini-title')).toHaveText('Flickermood');
    await expect(guest.page.locator('#mini-title')).toHaveText('Flickermood');

    await host.page.locator('#mini-expand-btn').click();
    await expect(host.page.locator('.jb-room')).not.toHaveClass(/is-mini-mode/);

    // While guest is in mini-mode, #player-card is inert (no hidden tab stops)
    // and #host-banner stays visible and clickable if the host leaves.
    expect(
      await guest.page.evaluate(() => Boolean(document.getElementById('player-card')?.inert)),
    ).toBe(true);
    await closeSession(host.context);
    await expect(guest.page.locator('#host-banner')).toBeVisible({ timeout: 15_000 });
    await guest.page.locator('#claim-btn').click();
    await expect(guest.page.locator('#host-banner')).toBeHidden();
    await expect(guest.page.locator('#mini-skip-btn')).toBeVisible();

    await closeSession(guest.context);
  });

  test('auto-reveals the mini-player when scrolling past the stage', async ({ browser }) => {
    const host = await newSession(browser);
    await host.page.setViewportSize({ width: 390, height: 700 });
    await startRoom(host.page, 'Scroller');
    await addLink(host.page, VIDEO_A);
    for (let i = 0; i < 12; i += 1) {
      await addLink(host.page, `https://www.youtube.com/watch?v=scr${String(i).padStart(8, '0')}`);
    }
    await expect(host.page.locator('#mini-player')).toBeHidden();

    await host.page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expect(host.page.locator('#mini-player')).toBeVisible();

    await host.page.evaluate(() => window.scrollTo(0, 0));
    await expect(host.page.locator('#mini-player')).toBeHidden();

    await closeSession(host.context);
  });

  test('streams proxied audio into a real browser <audio> element with byte ranges', async ({ browser }) => {
    const host = await newSession(browser);
    await startRoom(host.page, 'Host');
    await addLink(host.page, VIDEO_A);
    await expect(host.page.locator('#now-title')).toHaveText(VIDEO_A_TITLE);

    const resolved = await host.page.request.get('/api/media/resolve?provider=youtube&id=aqz-KE-bpKQ');
    expect(resolved.ok()).toBe(true);
    const payload = await resolved.json();
    expect(payload.ok).toBe(true);
    expect(payload.audioUrl).toContain('/api/media/stream');

    const partial = await host.page.request.get(payload.audioUrl, {
      headers: { range: 'bytes=0-127' },
    });
    expect(partial.status()).toBe(206);
    expect((await partial.body()).length).toBe(128);

    // Verify the browser's persistent #native-audio element decodes the proxied stream.
    const duration = await host.page.evaluate(async (audioUrl: string) => {
      const audio = document.getElementById('native-audio') as HTMLAudioElement | null;
      if (!audio) throw new Error('missing #native-audio');
      audio.muted = true;
      audio.src = audioUrl;
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('audio metadata timed out')), 8000);
        audio.addEventListener(
          'loadedmetadata',
          () => {
            clearTimeout(timer);
            resolve();
          },
          { once: true },
        );
        audio.addEventListener(
          'error',
          () => {
            clearTimeout(timer);
            reject(new Error('audio element error'));
          },
          { once: true },
        );
        audio.load();
      });
      return audio.duration;
    }, payload.audioUrl);

    expect(duration).toBeGreaterThan(3);
    await closeSession(host.context);
  });

  test('does not skip songs when locking the phone or hitting premature ended/error while hidden', async ({ browser }) => {
    const host = await newSession(browser);

    // Strip __JUKEBOX_TEST__ on room HTML for this test so room.js runs its
    // real native <audio> player against the fixture media proxy.
    await host.page.route('**/r/*', async (route) => {
      const response = await route.fetch();
      const contentType = response.headers()['content-type'] || '';
      if (!contentType.includes('text/html')) {
        await route.fulfill({ response });
        return;
      }
      const body = (await response.text()).replace(/window\.__JUKEBOX_TEST__=true;/g, '');
      await route.fulfill({ response, body });
    });

    await startRoom(host.page, 'LockHost');
    await expect(host.page.locator('#presence .avatar')).toHaveCount(1);
    await addLink(host.page, VIDEO_A);
    await addLink(host.page, VIDEO_B);
    await addLink(host.page, 'https://soundcloud.com/forss/flickermood');

    await expect(host.page.locator('#now-title')).toHaveText(VIDEO_A_TITLE);

    // Wait for the real native <audio> element to load fixture metadata.
    await host.page.waitForFunction(() => {
      const audio = document.getElementById('native-audio') as HTMLAudioElement | null;
      const state = (window as typeof window & { JukeboxMedia?: { getState: () => { engine?: string } } }).JukeboxMedia?.getState();
      return Boolean(audio && audio.readyState >= 1 && audio.duration > 3 && state?.engine === 'native');
    }, { timeout: 10_000 });

    // Simulate locking the phone (document.hidden -> true + visibilitychange).
    await host.page.evaluate(() => {
      let locked = true;
      Object.defineProperty(document, 'hidden', {
        configurable: true,
        get: () => locked,
      });
      (window as typeof window & { __setLocked?: (v: boolean) => void }).__setLocked = (v: boolean) => {
        locked = v;
        document.dispatchEvent(new Event('visibilitychange'));
      };
      document.dispatchEvent(new Event('visibilitychange'));
    });

    // 1. Premature "ended" mid-track while locked must NOT skip the song.
    await host.page.evaluate(() => {
      const audio = document.getElementById('native-audio') as HTMLAudioElement | null;
      if (!audio) throw new Error('missing #native-audio');
      audio.currentTime = 0.4;
      audio.dispatchEvent(new Event('ended'));
    });
    await host.page.waitForTimeout(1200);
    await expect(host.page.locator('#now-title')).toHaveText(VIDEO_A_TITLE);

    // 2. Repeated stream errors while locked must NOT skip or mount a legacy iframe.
    let failResolve = true;
    await host.page.route('**/api/media/resolve*', async (route) => {
      if (failResolve) {
        await route.fulfill({
          status: 502,
          contentType: 'application/json',
          body: JSON.stringify({ ok: false, fallback: 'iframe' }),
        });
        return;
      }
      await route.continue();
    });

    await host.page.evaluate(() => {
      const audio = document.getElementById('native-audio') as HTMLAudioElement | null;
      if (!audio) throw new Error('missing #native-audio');
      audio.pause();
      audio.currentTime = 0.6;
      audio.dispatchEvent(new Event('error'));
    });
    await host.page.waitForTimeout(1600);
    await expect(host.page.locator('#now-title')).toHaveText(VIDEO_A_TITLE);
    await expect(host.page.locator('#yt-player')).toHaveCount(0);

    // 3. Returning to foreground recovers the same track natively without skipping.
    failResolve = false;
    await host.page.evaluate(() => {
      (window as typeof window & { __setLocked?: (v: boolean) => void }).__setLocked?.(false);
    });
    await host.page.waitForFunction(() => {
      const audio = document.getElementById('native-audio') as HTMLAudioElement | null;
      const state = (window as typeof window & { JukeboxMedia?: { getState: () => { engine?: string } } }).JukeboxMedia?.getState();
      return Boolean(audio && audio.readyState >= 1 && state?.engine === 'native');
    }, { timeout: 10_000 });
    await expect(host.page.locator('#now-title')).toHaveText(VIDEO_A_TITLE);

    // 4. Genuine end of track while locked STILL advances cleanly by exactly one song.
    await host.page.evaluate(() => {
      (window as typeof window & { __setLocked?: (v: boolean) => void }).__setLocked?.(true);
      const audio = document.getElementById('native-audio') as HTMLAudioElement | null;
      if (!audio) throw new Error('missing #native-audio');
      audio.currentTime = Math.max(0, audio.duration - 0.05);
      audio.dispatchEvent(new Event('play'));
      audio.dispatchEvent(new Event('ended'));
    });
    await expect(host.page.locator('#now-title')).toHaveText(VIDEO_B_TITLE, { timeout: 10_000 });

    await closeSession(host.context);
  });

  test('survives repeated mid-track EOF, stray track-switch ended events, and locked zero-position recovery without skipping', async ({ browser }) => {
    const host = await newSession(browser);

    await host.page.route('**/r/*', async (route) => {
      const response = await route.fetch();
      const contentType = response.headers()['content-type'] || '';
      if (!contentType.includes('text/html')) {
        await route.fulfill({ response });
        return;
      }
      const body = (await response.text()).replace(/window\.__JUKEBOX_TEST__=true;/g, '');
      await route.fulfill({ response, body });
    });

    let trackBMode: 'fail' | 'delay' | 'normal' = 'fail';
    let failTrackC = true;
    await host.page.route('**/api/media/resolve*', async (route) => {
      const url = route.request().url();
      if (url.includes('dQw4w9WgXcQ')) {
        if (trackBMode === 'fail') {
          await route.fulfill({
            status: 502,
            contentType: 'application/json',
            body: JSON.stringify({ ok: false, fallback: 'iframe' }),
          });
          return;
        }
        if (trackBMode === 'delay') {
          await new Promise((r) => setTimeout(r, 700));
          await route.continue();
          return;
        }
      }
      if (failTrackC && url.includes('provider=soundcloud')) {
        await route.fulfill({
          status: 502,
          contentType: 'application/json',
          body: JSON.stringify({ ok: false, fallback: 'iframe' }),
        });
        return;
      }
      if (url.includes('aqz-KE-bpKQ')) {
        const response = await route.fetch();
        const json = await response.json();
        if (json.ok) json.duration = 210;
        await route.fulfill({ response, body: JSON.stringify(json), contentType: 'application/json' });
        return;
      }
      await route.continue();
    });

    await startRoom(host.page, 'HardenedHost');
    await expect(host.page.locator('#presence .avatar')).toHaveCount(1);
    await addLink(host.page, VIDEO_A);
    await addLink(host.page, VIDEO_B);
    await addLink(host.page, 'https://soundcloud.com/forss/flickermood');
    await expect(host.page.locator('#now-title')).toHaveText(VIDEO_A_TITLE);

    await host.page.waitForFunction(() => {
      const audio = document.getElementById('native-audio') as HTMLAudioElement | null;
      return Boolean(audio && audio.readyState >= 1 && audio.duration > 3);
    }, { timeout: 10_000 });

    // 1. Repeated mid-track premature ended at 45s/210s while locked MUST NOT skip
    //    and MUST bust the stream URL cache on recovery.
    const srcBefore = await host.page.evaluate(() => {
      let locked = true;
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => locked });
      (window as typeof window & { __setLocked?: (v: boolean) => void }).__setLocked = (v: boolean) => {
        locked = v;
        document.dispatchEvent(new Event('visibilitychange'));
      };
      document.dispatchEvent(new Event('visibilitychange'));

      const audio = document.getElementById('native-audio') as HTMLAudioElement;
      const before = audio.getAttribute('src') || '';
      Object.defineProperty(audio, 'duration', { configurable: true, get: () => 210 });
      Object.defineProperty(audio, 'currentTime', { configurable: true, get: () => 45, set: () => {} });
      audio.dispatchEvent(new Event('play'));
      audio.dispatchEvent(new Event('ended'));
      return before;
    });

    await host.page.waitForTimeout(500);
    await host.page.evaluate(() => document.getElementById('native-audio')?.dispatchEvent(new Event('ended')));
    await host.page.waitForTimeout(1100);
    await host.page.evaluate(() => document.getElementById('native-audio')?.dispatchEvent(new Event('ended')));
    await host.page.waitForTimeout(400);

    await expect(host.page.locator('#now-title')).toHaveText(VIDEO_A_TITLE);
    const srcAfter = await host.page.evaluate(() => document.getElementById('native-audio')?.getAttribute('src') || '');
    expect(srcAfter).not.toBe(srcBefore);

    // 2. Advance cleanly at the genuine end of the 210s track while locked,
    //    and ensure stray ended events while Track B is uncached/resolving do NOT skip Track B.
    trackBMode = 'delay';
    await host.page.evaluate(() => {
      const audio = document.getElementById('native-audio') as HTMLAudioElement;
      Object.defineProperty(audio, 'currentTime', { configurable: true, get: () => 209.9, set: () => {} });
      audio.dispatchEvent(new Event('play'));
      audio.dispatchEvent(new Event('ended'));
    });

    await expect(host.page.locator('#now-title')).toHaveText(VIDEO_B_TITLE, { timeout: 10_000 });
    // Fire stray ended during Track B's 700ms resolve delay while audio still holds Track A's end position.
    await host.page.evaluate(() => {
      const audio = document.getElementById('native-audio') as HTMLAudioElement;
      audio.dispatchEvent(new Event('ended'));
      delete (audio as unknown as Record<string, unknown>).duration;
      delete (audio as unknown as Record<string, unknown>).currentTime;
    });
    await host.page.waitForTimeout(1000);
    await expect(host.page.locator('#now-title')).toHaveText(VIDEO_B_TITLE);

    // 3. Advance Track B -> Track C while locked with Track C failing initial resolve
    //    (room.playback.playing stays true while nativeLastGoodTime === 0 and
    //    pendingNativeRetryOnVisible === true). Stay locked longer than the 4s fixture
    //    duration so targetPosition() exceeds duration, then unlock: Track C must resume
    //    at 0s rather than seeking to duration - 0.75s and immediately ending/clearing.
    failTrackC = true;
    await host.page.waitForFunction(() => {
      const audio = document.getElementById('native-audio') as HTMLAudioElement | null;
      return Boolean(audio && audio.readyState >= 1 && audio.duration > 3);
    }, { timeout: 10_000 });
    await host.page.evaluate(() => {
      const audio = document.getElementById('native-audio') as HTMLAudioElement;
      audio.currentTime = Math.max(0, audio.duration - 0.05);
      audio.dispatchEvent(new Event('play'));
      audio.dispatchEvent(new Event('ended'));
    });
    await expect(host.page.locator('#now-title')).toHaveText('Flickermood', { timeout: 10_000 });
    await host.page.waitForTimeout(4800);
    failTrackC = false;
    await host.page.evaluate(() => {
      (window as typeof window & { __setLocked?: (v: boolean) => void }).__setLocked?.(false);
    });
    await host.page.waitForTimeout(1400);
    await expect(host.page.locator('#now-title')).toHaveText('Flickermood');
    const recoveredTime = await host.page.evaluate(
      () => (document.getElementById('native-audio') as HTMLAudioElement | null)?.currentTime ?? -1,
    );
    expect(recoveredTime).toBeGreaterThanOrEqual(0);
    expect(recoveredTime).toBeLessThan(2.5);

    await closeSession(host.context);
  });

  test('keeps the screen awake while playing with Screen Wake Lock API and toggles cleanly', async ({ browser }) => {
    const context = await browser.newContext();
    const page = await context.newPage();

    // Instrument navigator.wakeLock so we can deterministically assert every
    // request/release across headless and headed Chromium environments.
    await page.addInitScript(() => {
      const log = { requests: 0, releases: 0, active: 0 };
      (window as typeof window & { __wakeLockLog?: typeof log }).__wakeLockLog = log;
      Object.defineProperty(navigator, 'wakeLock', {
        configurable: true,
        value: {
          async request(type: string) {
            if (type !== 'screen') throw new Error(`unexpected type ${type}`);
            log.requests += 1;
            log.active += 1;
            let released = false;
            const target = new EventTarget();
            return {
              type: 'screen',
              get released() {
                return released;
              },
              addEventListener: target.addEventListener.bind(target),
              removeEventListener: target.removeEventListener.bind(target),
              async release() {
                if (released) return;
                released = true;
                log.releases += 1;
                log.active = Math.max(0, log.active - 1);
                target.dispatchEvent(new Event('release'));
              },
            };
          },
        },
      });
    });

    await startRoom(page, 'AwakeHost');
    await expect(page.locator('#awake-btn')).toBeHidden();

    // Adding a track starts playback and acquires the screen wake lock automatically.
    await addLink(page, VIDEO_A);
    await expect(page.locator('#now-title')).toHaveText(VIDEO_A_TITLE);
    await expect(page.locator('#awake-btn')).toBeVisible();
    await expect(page.locator('#awake-btn')).toHaveAttribute('aria-pressed', 'true');

    await page.waitForFunction(() => {
      const state = (window as typeof window & {
        JukeboxMedia?: { getState: () => { wakeLockActive?: boolean; wakeLockMode?: string } };
      }).JukeboxMedia?.getState();
      return state?.wakeLockActive === true && state?.wakeLockMode === 'native';
    }, { timeout: 5000 });

    // No fallback video element is created when native Screen Wake Lock works.
    await expect(page.locator('#wakelock-video')).toHaveCount(0);

    // No horizontal overflow on mobile or desktop with the new button in .now-actions.
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);

    // Clicking #awake-btn disables keep-awake and releases the sentinel.
    await page.locator('#awake-btn').click();
    await expect(page.locator('#awake-btn')).toHaveAttribute('aria-pressed', 'false');
    await page.waitForFunction(() => {
      const w = window as typeof window & {
        __wakeLockLog?: { active: number; releases: number };
        JukeboxMedia?: { getState: () => { wakeLockActive?: boolean; keepAwakeEnabled?: boolean } };
      };
      const state = w.JukeboxMedia?.getState();
      return w.__wakeLockLog?.active === 0 && state?.wakeLockActive === false && state?.keepAwakeEnabled === false;
    }, { timeout: 5000 });

    // Clicking #awake-btn again re-enables and re-acquires the sentinel.
    await page.locator('#awake-btn').click();
    await expect(page.locator('#awake-btn')).toHaveAttribute('aria-pressed', 'true');
    await page.waitForFunction(() => {
      const w = window as typeof window & {
        __wakeLockLog?: { active: number };
        JukeboxMedia?: { getState: () => { wakeLockActive?: boolean; wakeLockMode?: string } };
      };
      const state = w.JukeboxMedia?.getState();
      return w.__wakeLockLog?.active === 1 && state?.wakeLockActive === true && state?.wakeLockMode === 'native';
    }, { timeout: 5000 });

    // Hiding the page releases the wake lock; returning to foreground re-acquires it.
    await page.evaluate(() => {
      let hidden = true;
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
      (window as typeof window & { __setHidden?: (v: boolean) => void }).__setHidden = (v: boolean) => {
        hidden = v;
        document.dispatchEvent(new Event('visibilitychange'));
      };
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await page.waitForFunction(() => {
      const w = window as typeof window & { __wakeLockLog?: { active: number } };
      return w.__wakeLockLog?.active === 0;
    }, { timeout: 5000 });

    await page.evaluate(() => {
      (window as typeof window & { __setHidden?: (v: boolean) => void }).__setHidden?.(false);
    });
    await page.waitForFunction(() => {
      const w = window as typeof window & {
        __wakeLockLog?: { active: number };
        JukeboxMedia?: { getState: () => { wakeLockActive?: boolean } };
      };
      return w.__wakeLockLog?.active === 1 && w.JukeboxMedia?.getState().wakeLockActive === true;
    }, { timeout: 5000 });

    // pagehide releases wake lock even if document.hidden is still false; pageshow re-acquires.
    await page.evaluate(() => {
      window.dispatchEvent(new Event('pagehide'));
    });
    await page.waitForFunction(() => {
      const w = window as typeof window & {
        __wakeLockLog?: { active: number };
        JukeboxMedia?: { getState: () => { wakeLockActive?: boolean } };
      };
      return w.__wakeLockLog?.active === 0 && w.JukeboxMedia?.getState().wakeLockActive === false;
    }, { timeout: 5000 });

    await page.evaluate(() => {
      window.dispatchEvent(new Event('pageshow'));
    });
    await page.waitForFunction(() => {
      const w = window as typeof window & {
        __wakeLockLog?: { active: number };
        JukeboxMedia?: { getState: () => { wakeLockActive?: boolean } };
      };
      return w.__wakeLockLog?.active === 1 && w.JukeboxMedia?.getState().wakeLockActive === true;
    }, { timeout: 5000 });

    // Opt-out persists across page reload.
    await page.locator('#awake-btn').click();
    await expect(page.locator('#awake-btn')).toHaveAttribute('aria-pressed', 'false');
    await page.reload();
    await expect(page.locator('#conn')).toContainText('Live');
    await expect(page.locator('#awake-btn')).toBeVisible();
    await expect(page.locator('#awake-btn')).toHaveAttribute('aria-pressed', 'false');
    await page.waitForFunction(() => {
      const w = window as typeof window & {
        __wakeLockLog?: { active: number };
        JukeboxMedia?: { getState: () => { wakeLockActive?: boolean; keepAwakeEnabled?: boolean } };
      };
      const state = w.JukeboxMedia?.getState();
      return w.__wakeLockLog?.active === 0 && state?.wakeLockActive === false && state?.keepAwakeEnabled === false;
    }, { timeout: 5000 });

    // Re-enable before skipping so we verify track-clear release.
    await page.locator('#awake-btn').click();
    await page.waitForFunction(() => {
      const w = window as typeof window & { __wakeLockLog?: { active: number } };
      return w.__wakeLockLog?.active === 1;
    }, { timeout: 5000 });

    // Skipping the only track clears nowPlaying, releases wake lock, and hides #awake-btn.
    await page.locator('#skip-btn').click();
    await expect(page.locator('#awake-btn')).toBeHidden();
    await page.waitForFunction(() => {
      const w = window as typeof window & { __wakeLockLog?: { active: number } };
      return w.__wakeLockLog?.active === 0;
    }, { timeout: 5000 });

    await closeSession(context);
  });

  test('falls back to a decoded muted video when navigator.wakeLock is unavailable', async ({ browser }) => {
    const context = await browser.newContext();
    const page = await context.newPage();
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));

    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'wakeLock', {
        configurable: true,
        value: undefined,
      });
    });

    await startRoom(page, 'FallbackHost');
    await addLink(page, VIDEO_A);
    await expect(page.locator('#now-title')).toHaveText(VIDEO_A_TITLE);

    // Wait for the muted fallback video to actually play in Chromium.
    await page.waitForFunction(() => {
      const video = document.getElementById('wakelock-video') as HTMLVideoElement | null;
      const state = (window as typeof window & {
        JukeboxMedia?: { getState: () => { wakeLockActive?: boolean; wakeLockMode?: string } };
      }).JukeboxMedia?.getState();
      return Boolean(
        video
        && !video.paused
        && video.muted
        && video.loop
        && video.getAttribute('aria-hidden') === 'true'
        && state?.wakeLockActive === true
        && state?.wakeLockMode === 'video',
      );
    }, { timeout: 8000 });

    // Hiding the page pauses the fallback video; returning resumes it.
    await page.evaluate(() => {
      let hidden = true;
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
      (window as typeof window & { __setHidden?: (v: boolean) => void }).__setHidden = (v: boolean) => {
        hidden = v;
        document.dispatchEvent(new Event('visibilitychange'));
      };
      document.dispatchEvent(new Event('visibilitychange'));
    });

    await page.waitForFunction(() => {
      const video = document.getElementById('wakelock-video') as HTMLVideoElement | null;
      return Boolean(video && video.paused);
    }, { timeout: 5000 });

    await page.evaluate(() => {
      (window as typeof window & { __setHidden?: (v: boolean) => void }).__setHidden?.(false);
    });

    await page.waitForFunction(() => {
      const video = document.getElementById('wakelock-video') as HTMLVideoElement | null;
      return Boolean(video && !video.paused);
    }, { timeout: 5000 });

    // Verify fallback video is unoccluded (positive z-index) and passes axe-core.
    const videoMeta = await page.evaluate(() => {
      const video = document.getElementById('wakelock-video') as HTMLVideoElement | null;
      return {
        zIndex: video ? Number(getComputedStyle(video).zIndex) : -1,
        sourceCount: video ? video.querySelectorAll('source').length : 0,
      };
    });
    expect(videoMeta.zIndex).toBeGreaterThanOrEqual(0);
    expect(videoMeta.sourceCount).toBe(2);

    await page.addScriptTag({ path: path.join(process.cwd(), 'node_modules/axe-core/axe.min.js') });
    const a11yViolations = await page.evaluate(async () => {
      const axe = (window as unknown as { axe: { run: (doc: Document) => Promise<unknown> } }).axe;
      const result = (await axe.run(document)) as {
        violations: Array<{ id: string; impact?: string; nodes: Array<{ target: string[] }> }>;
      };
      return result.violations.map(
        (v) => `${v.id} (${v.impact}) on ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
      );
    });
    expect(a11yViolations).toEqual([]);

    // Toggling #awake-btn off pauses the fallback video immediately.
    await page.locator('#awake-btn').click();
    await page.waitForFunction(() => {
      const video = document.getElementById('wakelock-video') as HTMLVideoElement | null;
      return Boolean(video && video.paused);
    }, { timeout: 5000 });

    expect(errors).toEqual([]);
    await closeSession(context);
  });

  test('manages wake lock across live audio host/guest pause, codec fallthrough, and narrow desktop layout', async ({ browser }) => {
    const host = await newSession(browser);
    const guest = await newSession(browser);
    const errors: string[] = [];
    host.page.on('pageerror', (err) => errors.push(`host: ${err.message}`));
    guest.page.on('pageerror', (err) => errors.push(`guest: ${err.message}`));

    const stripTestMode = async (page: Page) => {
      await page.route('**/r/*', async (route) => {
        const response = await route.fetch();
        const contentType = response.headers()['content-type'] || '';
        if (!contentType.includes('text/html')) {
          await route.fulfill({ response });
          return;
        }
        const body = (await response.text()).replace(/window\.__JUKEBOX_TEST__=true;/g, '');
        await route.fulfill({ response, body });
      });
    };

    await stripTestMode(host.page);
    await stripTestMode(guest.page);

    // Host uses deterministic native wakeLock.
    await host.page.addInitScript(() => {
      const log = { requests: 0, releases: 0, active: 0 };
      (window as typeof window & { __wakeLockLog?: typeof log }).__wakeLockLog = log;
      Object.defineProperty(navigator, 'wakeLock', {
        configurable: true,
        value: {
          async request() {
            log.requests += 1;
            log.active += 1;
            let released = false;
            const target = new EventTarget();
            return {
              type: 'screen',
              get released() {
                return released;
              },
              addEventListener: target.addEventListener.bind(target),
              removeEventListener: target.removeEventListener.bind(target),
              async release() {
                if (released) return;
                released = true;
                log.releases += 1;
                log.active = Math.max(0, log.active - 1);
                target.dispatchEvent(new Event('release'));
              },
            };
          },
        },
      });
    });

    // Guest exercises fallback video alongside real #native-audio, forcing
    // MP4-first <source> ordering so Chromium falls through to the WebM <source>.
    await guest.page.addInitScript(() => {
      Object.defineProperty(navigator, 'wakeLock', {
        configurable: true,
        value: undefined,
      });
      const origCanPlayType = HTMLMediaElement.prototype.canPlayType;
      HTMLMediaElement.prototype.canPlayType = function patchedCanPlayType(type: string) {
        if (type.includes('avc1')) return 'maybe';
        return origCanPlayType.call(this, type);
      };
    });

    const code = await startRoom(host.page, 'LiveAwakeHost');
    await joinRoom(guest.page, code, 'LiveAwakeGuest');

    await addLink(host.page, VIDEO_A);
    await addLink(host.page, VIDEO_B);
    await expect(host.page.locator('#now-title')).toHaveText(VIDEO_A_TITLE);
    await expect(guest.page.locator('#now-title')).toHaveText(VIDEO_A_TITLE);

    // Both host and guest load real #native-audio and hold wake locks simultaneously.
    await host.page.waitForFunction(() => {
      const audio = document.getElementById('native-audio') as HTMLAudioElement | null;
      const state = (window as typeof window & {
        JukeboxMedia?: { getState: () => { engine?: string; wakeLockActive?: boolean; wakeLockMode?: string } };
      }).JukeboxMedia?.getState();
      return Boolean(audio && audio.readyState >= 1 && !audio.paused && state?.engine === 'native' && state?.wakeLockActive && state?.wakeLockMode === 'native');
    }, { timeout: 10_000 });

    await guest.page.waitForFunction(() => {
      const audio = document.getElementById('native-audio') as HTMLAudioElement | null;
      const video = document.getElementById('wakelock-video') as HTMLVideoElement | null;
      const state = (window as typeof window & {
        JukeboxMedia?: { getState: () => { engine?: string; wakeLockActive?: boolean; wakeLockMode?: string } };
      }).JukeboxMedia?.getState();
      return Boolean(
        audio
        && audio.readyState >= 1
        && !audio.paused
        && video
        && !video.paused
        && state?.engine === 'native'
        && state?.wakeLockActive
        && state?.wakeLockMode === 'video',
      );
    }, { timeout: 10_000 });

    // Fallback video must not hijack MediaSession metadata or disrupt #native-audio.
    const guestSessionTitle = await guest.page.evaluate(() => navigator.mediaSession?.metadata?.title || '');
    expect(guestSessionTitle).toBe(VIDEO_A_TITLE);

    // At 960px 2-column desktop width with all live host controls visible, .now-copy
    // stays readable and the page has zero horizontal overflow.
    await host.page.setViewportSize({ width: 960, height: 800 });
    const layout960 = await host.page.evaluate(() => {
      const copy = document.querySelector('.now-copy')?.getBoundingClientRect();
      return {
        overflow: document.documentElement.scrollWidth - window.innerWidth,
        copyWidth: copy?.width ?? 0,
      };
    });
    expect(layout960.overflow).toBeLessThanOrEqual(0);
    expect(layout960.copyWidth).toBeGreaterThanOrEqual(180);

    // Host pauses via #play-btn -> both host and guest release wake locks.
    await host.page.locator('#play-btn').click();
    await host.page.waitForFunction(() => {
      const w = window as typeof window & {
        __wakeLockLog?: { active: number };
        JukeboxMedia?: { getState: () => { wakeLockActive?: boolean } };
      };
      return w.__wakeLockLog?.active === 0 && w.JukeboxMedia?.getState().wakeLockActive === false;
    }, { timeout: 5000 });
    await guest.page.waitForFunction(() => {
      const video = document.getElementById('wakelock-video') as HTMLVideoElement | null;
      const state = (window as typeof window & {
        JukeboxMedia?: { getState: () => { wakeLockActive?: boolean } };
      }).JukeboxMedia?.getState();
      return Boolean(video && video.paused && state?.wakeLockActive === false);
    }, { timeout: 5000 });

    // Host resumes via #play-btn -> both host and guest re-acquire wake locks.
    await host.page.locator('#play-btn').click();
    await host.page.waitForFunction(() => {
      const w = window as typeof window & {
        __wakeLockLog?: { active: number };
        JukeboxMedia?: { getState: () => { wakeLockActive?: boolean } };
      };
      return w.__wakeLockLog?.active === 1 && w.JukeboxMedia?.getState().wakeLockActive === true;
    }, { timeout: 5000 });
    await guest.page.waitForFunction(() => {
      const video = document.getElementById('wakelock-video') as HTMLVideoElement | null;
      const state = (window as typeof window & {
        JukeboxMedia?: { getState: () => { wakeLockActive?: boolean } };
      }).JukeboxMedia?.getState();
      return Boolean(video && !video.paused && state?.wakeLockActive === true);
    }, { timeout: 5000 });

    // Guest explicit local pause releases ONLY guest's wake lock while host keeps playing.
    await guest.page.evaluate(() => {
      const audio = document.getElementById('native-audio') as HTMLAudioElement | null;
      if (!audio) throw new Error('missing guest #native-audio');
      audio.muted = false;
      audio.dispatchEvent(new Event('playing'));
      audio.pause();
    });
    await guest.page.waitForFunction(() => {
      const video = document.getElementById('wakelock-video') as HTMLVideoElement | null;
      const state = (window as typeof window & {
        JukeboxMedia?: { getState: () => { wakeLockActive?: boolean } };
      }).JukeboxMedia?.getState();
      return Boolean(video && video.paused && state?.wakeLockActive === false);
    }, { timeout: 5000 });
    const hostStillAwake = await host.page.evaluate(() => (window as typeof window & {
      JukeboxMedia?: { getState: () => { wakeLockActive?: boolean } };
    }).JukeboxMedia?.getState().wakeLockActive);
    expect(hostStillAwake).toBe(true);

    // Guest resuming via mute toggle (mute -> unmute) re-acquires wake lock inside gesture.
    await guest.page.locator('#mute-btn').click();
    await guest.page.locator('#mute-btn').click();
    await guest.page.waitForFunction(() => {
      const video = document.getElementById('wakelock-video') as HTMLVideoElement | null;
      const state = (window as typeof window & {
        JukeboxMedia?: { getState: () => { wakeLockActive?: boolean } };
      }).JukeboxMedia?.getState();
      return Boolean(video && !video.paused && state?.wakeLockActive === true);
    }, { timeout: 5000 });

    // Natural end of Track A with Track B queued keeps host wake lock continuous (no release).
    const releasesBeforeTrackSwitch = await host.page.evaluate(() => (window as typeof window & {
      __wakeLockLog?: { releases: number };
    }).__wakeLockLog?.releases ?? -1);
    await host.page.evaluate(() => {
      const audio = document.getElementById('native-audio') as HTMLAudioElement | null;
      if (!audio) throw new Error('missing host #native-audio');
      audio.currentTime = Math.max(0, audio.duration - 0.05);
      audio.dispatchEvent(new Event('playing'));
      audio.dispatchEvent(new Event('ended'));
    });
    await expect(host.page.locator('#now-title')).toHaveText(VIDEO_B_TITLE, { timeout: 10_000 });
    const releasesAfterTrackSwitch = await host.page.evaluate(() => (window as typeof window & {
      __wakeLockLog?: { releases: number };
    }).__wakeLockLog?.releases ?? -1);
    expect(releasesAfterTrackSwitch).toBe(releasesBeforeTrackSwitch);

    expect(errors).toEqual([]);
    await closeSession(host.context);
    await closeSession(guest.context);
  });

  test('proxy-only SoundCloud track skips cleanly on visible proxy failure even if state arrives, and holds while locked', async ({
    browser,
  }) => {
    const host = await newSession(browser);
    const errors: string[] = [];
    host.page.on('pageerror', (err) => errors.push(err.message));

    await host.page.route('**/r/*', async (route) => {
      const response = await route.fetch();
      const ct = response.headers()['content-type'] || '';
      if (!ct.includes('text/html')) {
        await route.fulfill({ response });
        return;
      }
      const body = (await response.text()).replace(/window\.__JUKEBOX_TEST__=true;/g, '');
      await route.fulfill({ response, body });
    });

    // Fail /api/media/resolve for the non-embeddable track id 100004 to test fallback behavior.
    let resolveHits = 0;
    await host.page.route('**/api/media/resolve*', async (route) => {
      const url = route.request().url();
      if (url.includes('provider=soundcloud') && url.includes('id=100004')) {
        resolveHits += 1;
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ ok: false, fallback: 'iframe', reason: 'unavailable' }),
        });
        return;
      }
      await route.continue();
    });

    // Expose document.hidden override so we can verify locked-screen hold before visible skip.
    await host.page.addInitScript(() => {
      let forcedHidden = false;
      Object.defineProperty(document, 'hidden', {
        configurable: true,
        get: () => forcedHidden,
      });
      (window as typeof window & { __setHidden?: (v: boolean) => void }).__setHidden = (v: boolean) => {
        forcedHidden = v;
        document.dispatchEvent(new Event('visibilitychange'));
      };
    });

    await startRoom(host.page, 'ProxyScHost');

    // Lock screen first -> adding a failing proxy-only SoundCloud track must HOLD without skipping.
    await host.page.evaluate(() => {
      (window as typeof window & { __setHidden?: (v: boolean) => void }).__setHidden?.(true);
    });
    await addLink(host.page, 'https://soundcloud.com/forss/no-embed');
    await addLink(host.page, VIDEO_B);
    await expect(host.page.locator('#now-title')).toHaveText('No Embed Track');
    await host.page.waitForTimeout(2200);
    await expect(host.page.locator('#now-title')).toHaveText('No Embed Track');

    // Unlock screen, let the 4s recentlyHidden grace expire, trigger a state update during
    // the 1.6s skip window (adding another track), and verify the host STILL skips cleanly.
    await host.page.evaluate(() => {
      (window as typeof window & { __setHidden?: (v: boolean) => void }).__setHidden?.(false);
    });
    const hitsAfterUnlock = resolveHits;
    await host.page.waitForTimeout(400);
    await addLink(host.page, VIDEO_A);

    await expect(host.page.locator('#now-title')).toHaveText(VIDEO_B_TITLE, { timeout: 10_000 });
    expect(resolveHits).toBeLessThanOrEqual(hitsAfterUnlock + 3);
    expect(errors).toEqual([]);
    await closeSession(host.context);
  });

  test('shows full participant name and host badge on hover and mobile tap in top right', async ({ browser }) => {
    const host = await newSession(browser);
    const mobileGuestContext = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
    });
    const mobileGuestPage = await mobileGuestContext.newPage();
    const extraGuest = await newSession(browser);

    const code = await startRoom(host.page, 'Alexandria Montgomery');
    await joinRoom(mobileGuestPage, code, 'Samira Patel');
    await joinRoom(extraGuest.page, code, '<img src=x> Charlie');

    await expect(host.page.locator('#presence .avatar')).toHaveCount(3);
    await expect(mobileGuestPage.locator('#presence .avatar')).toHaveCount(3); // 2 people + "+1"
    await expect(mobileGuestPage.locator('#presence .avatar.is-more .avatar-initials')).toHaveText('+1');
    await expect(mobileGuestPage.getByRole('button', { name: '1 more in this room' })).toBeVisible();

    // Desktop hover: hovering a guest shows their full name without the Host badge.
    const hostPopover = host.page.locator('#presence-popover');
    await expect(hostPopover).toBeHidden();

    await host.page.locator('#presence .avatar:not(.is-host)').first().hover();
    await expect(hostPopover).toBeVisible();
    await expect(hostPopover).toContainText('Samira Patel');
    await expect(hostPopover.locator('.presence-badge--host')).toHaveCount(0);

    // Desktop hover: hovering the host shows full name + Host + You badges.
    await host.page.locator('#presence .avatar.is-host').hover();
    await expect(hostPopover).toContainText('Alexandria Montgomery');
    await expect(hostPopover.locator('.presence-badge--host')).toHaveText('Host');
    await expect(hostPopover.locator('.presence-badge--self')).toHaveText('You');

    // Moving the pointer away hides a hover-opened popover.
    await host.page.locator('#room-name').hover();
    await expect(hostPopover).toBeHidden();

    // Desktop click pins the popover open even after moving the pointer away, and Escape closes it.
    await host.page.locator('#presence .avatar:not(.is-host)').first().click();
    await expect(hostPopover).toBeVisible();
    await host.page.locator('#room-name').hover();
    await host.page.waitForTimeout(250);
    await expect(hostPopover).toBeVisible();
    await host.page.keyboard.press('Escape');
    await expect(hostPopover).toBeHidden();

    // Renaming via the self popover updates the full name shown on hover/click,
    // and pressing Escape while focused inside the popover stays closed & restores focus.
    await host.page.locator('#presence .avatar.is-self').click();
    await expect(hostPopover).toBeVisible();
    await hostPopover.getByRole('button', { name: 'Change your name' }).focus();
    await host.page.keyboard.press('Escape');
    await expect(hostPopover).toBeHidden();
    await expect(host.page.locator('#presence .avatar.is-self')).toBeFocused();

    await host.page.locator('#presence .avatar.is-self').click();
    await expect(hostPopover).toBeVisible();
    await hostPopover.getByRole('button', { name: 'Change your name' }).click();
    await expect(hostPopover).toBeHidden();
    await expect(host.page.locator('#name-modal')).toBeVisible();
    await host.page.locator('#name-input').fill('Alexandria Updated');
    await host.page.locator('#modal-submit').click();
    await expect(host.page.locator('#name-modal')).toBeHidden();
    await expect(mobileGuestPage.locator('#presence')).toHaveAttribute('title', /Alexandria Updated/);

    // Mobile touch: tapping the host avatar opens the popover with full name + Host badge inside viewport.
    const mobilePopover = mobileGuestPage.locator('#presence-popover');
    await mobileGuestPage.locator('#presence .avatar.is-host').tap();
    await expect(mobilePopover).toBeVisible();
    await expect(mobilePopover).toContainText('Alexandria Updated');
    await expect(mobilePopover.locator('.presence-badge--host')).toHaveText('Host');
    await expect(mobilePopover.locator('.presence-badge--self')).toHaveCount(0);

    const hostBox = await mobilePopover.boundingBox();
    expect(hostBox).not.toBeNull();
    expect(hostBox!.x).toBeGreaterThanOrEqual(0);
    expect(hostBox!.x + hostBox!.width).toBeLessThanOrEqual(390);

    // Tapping the same avatar again toggles it closed.
    await mobileGuestPage.locator('#presence .avatar.is-host').tap();
    await expect(mobilePopover).toBeHidden();

    // Tapping "+1" on mobile shows everyone in the room (with Host badge, You badge, and XSS-safe text).
    await mobileGuestPage.locator('#presence .avatar.is-more').tap();
    await expect(mobilePopover).toBeVisible();
    await expect(mobilePopover).toContainText('Alexandria Updated');
    await expect(mobilePopover).toContainText('Samira Patel');
    await expect(mobilePopover).toContainText('<img src=x> Charlie');
    await expect(mobilePopover.locator('img')).toHaveCount(0);
    await expect(mobilePopover.locator('.presence-badge--host')).toHaveCount(1);
    await expect(mobilePopover.locator('.presence-badge--self')).toHaveCount(1);
    await expect(mobilePopover.getByRole('button', { name: 'Change your name' })).toBeVisible();

    const rosterBox = await mobilePopover.boundingBox();
    expect(rosterBox).not.toBeNull();
    expect(rosterBox!.x).toBeGreaterThanOrEqual(0);
    expect(rosterBox!.x + rosterBox!.width).toBeLessThanOrEqual(390);

    // Tapping outside closes the popover.
    await mobileGuestPage.locator('#room-name').tap();
    await expect(mobilePopover).toBeHidden();

    // Ultra-narrow 320px viewport with 24-char unbroken name stays within viewport bounds.
    await host.page.locator('#presence .avatar.is-self').click();
    await hostPopover.getByRole('button', { name: 'Change your name' }).click();
    await host.page.locator('#name-input').fill('WWWWWWWWWWWWWWWWWWWWWWWW');
    await host.page.locator('#modal-submit').click();
    await expect(mobileGuestPage.locator('#presence')).toHaveAttribute('title', /WWWWWWWWWWWWWWWWWWWWWWWW/);

    await mobileGuestPage.setViewportSize({ width: 320, height: 640 });
    await mobileGuestPage.locator('#presence .avatar.is-host').tap();
    await expect(mobilePopover).toBeVisible();
    await expect(mobilePopover).toContainText('WWWWWWWWWWWWWWWWWWWWWWWW');
    const narrowBox = await mobilePopover.boundingBox();
    expect(narrowBox).not.toBeNull();
    expect(narrowBox!.x).toBeGreaterThanOrEqual(0);
    expect(narrowBox!.x + narrowBox!.width).toBeLessThanOrEqual(320);

    // When the inspected host disconnects, the open popover closes cleanly; once Samira becomes
    // host after the grace period, tapping self shows the updated Host badge (and live updates work).
    await closeSession(host.context);
    await expect(mobilePopover).toBeHidden({ timeout: 10_000 });

    // Open Samira's own popover while takeover is pending or complete, and confirm Host badge appears.
    await mobileGuestPage.locator('#presence .avatar.is-self').tap();
    await expect(mobilePopover).toBeVisible();
    await expect(mobilePopover).toContainText('Samira Patel');
    await expect(mobilePopover.locator('.presence-badge--self')).toHaveText('You');
    await expect(mobilePopover.locator('.presence-badge--host')).toHaveText('Host', { timeout: 10_000 });

    await closeSession(mobileGuestContext);
    await closeSession(extraGuest.context);
  });

  test('presence popover preserves scroll, stays dismissed on mouse wiggle, supports keyboard Tab flow, and clears mini-player on landscape mobile', async ({
    browser,
    baseURL,
  }) => {
    const hostContext = await browser.newContext({
      viewport: { width: 1280, height: 720 },
      hasTouch: false,
      isMobile: false,
    });
    const host = { context: hostContext, page: await hostContext.newPage() };
    const code = await startRoom(host.page, 'Alexandria Host');

    const extraSockets: Array<ReturnType<typeof ioClient>> = [];
    const joinSocketGuest = async (name: string) => {
      const sock = ioClient(baseURL!, { transports: ['websocket'] });
      await new Promise<void>((resolve, reject) => {
        sock.on('connect', () => {
          sock.emit('join', { code, userId: crypto.randomUUID(), name }, (resp: { ok?: boolean; error?: string }) => {
            if (resp?.ok) resolve();
            else reject(new Error(resp?.error || 'socket join failed'));
          });
        });
        sock.on('connect_error', reject);
      });
      extraSockets.push(sock);
    };

    try {
      await joinSocketGuest('Samira Patel');
      await joinSocketGuest('🎧 DJ Nova');
      await expect(host.page.locator('#presence .avatar')).toHaveCount(3);

      // Astral Unicode / emoji names render full code points, not broken surrogates.
      await expect(host.page.locator('#presence .avatar .avatar-initials')).toHaveText(['AH', 'SP', '🎧N']);

      // Click-to-close and Escape-to-close must not re-open when pointer moves inside the same avatar.
      const hostPopover = host.page.locator('#presence-popover');
      const hostAvatar = host.page.locator('#presence .avatar.is-host');
      const hostBox = (await hostAvatar.boundingBox())!;

      await hostAvatar.click();
      await expect(hostPopover).toBeVisible();
      await hostAvatar.click();
      await expect(hostPopover).toBeHidden();
      await host.page.mouse.move(hostBox.x + 4, hostBox.y + 4);
      await host.page.mouse.move(hostBox.x + hostBox.width / 2, hostBox.y + hostBox.height / 2);
      await host.page.waitForTimeout(100);
      await expect(hostPopover).toBeHidden();

      // Leaving and re-entering the avatar re-enables hover; Escape also suppresses wiggle reopen.
      await host.page.locator('#room-name').hover();
      await hostAvatar.hover();
      await expect(hostPopover).toBeVisible();
      await host.page.keyboard.press('Escape');
      await expect(hostPopover).toBeHidden();
      await host.page.mouse.move(hostBox.x + 4, hostBox.y + 4);
      await host.page.mouse.move(hostBox.x + hostBox.width / 2, hostBox.y + hostBox.height / 2);
      await host.page.waitForTimeout(100);
      await expect(hostPopover).toBeHidden();

      // Keyboard Tab walks left-to-right in LTR, Enter pins and Tab jumps straight into
      // "Change your name", Shift+Tab returns to the avatar, and Tabbing out closes the popover.
      await host.page.locator('#room-name').hover();
      await host.page.locator('#code-chip').focus();
      const xs: number[] = [];
      for (let i = 0; i < 3; i += 1) {
        await host.page.keyboard.press('Tab');
        xs.push(
          await host.page.evaluate(() => Math.round(document.activeElement!.getBoundingClientRect().x)),
        );
      }
      expect(xs[0]).toBeLessThan(xs[1]);
      expect(xs[1]).toBeLessThan(xs[2]);

      await host.page.locator('#code-chip').focus();
      await host.page.keyboard.press('Tab'); // Host (You)
      await host.page.keyboard.press('Enter'); // pin
      await host.page.keyboard.press('Tab'); // directly into "Change your name"
      await expect(hostPopover.getByRole('button', { name: 'Change your name' })).toBeFocused();
      await host.page.keyboard.press('Shift+Tab'); // back to Host (You)
      await expect(hostAvatar).toBeFocused();
      await expect(hostPopover).toBeVisible();
      await host.page.keyboard.press('Tab'); // Change your name
      await host.page.keyboard.press('Tab'); // leave .room-header-right -> closes pinned popover
      await expect(hostPopover).toBeHidden();

      // Add 8 more guests so mobile "+N" roster is scrollable.
      for (let i = 1; i <= 8; i += 1) {
        await joinSocketGuest(`Guest Listener ${i}`);
      }
      await expect(host.page.locator('#presence .avatar')).toHaveCount(6);

      // Mobile roster scroll position & DOM nodes survive unrelated room:state updates and late joins.
      const mobileCtx = await browser.newContext({
        viewport: { width: 390, height: 844 },
        hasTouch: true,
        isMobile: true,
      });
      const mobilePage = await mobileCtx.newPage();
      await joinRoom(mobilePage, code, 'Mobile Viewer');
      await mobilePage.locator('#presence .avatar.is-more').tap();
      await expect(mobilePage.locator('#presence-popover .presence-popover-list')).toBeVisible();

      await mobilePage.evaluate(() => {
        const list = document.querySelector('#presence-popover .presence-popover-list') as HTMLElement;
        (window as unknown as { __listNode?: HTMLElement }).__listNode = list;
        list.scrollTop = 140;
      });
      await addLink(host.page, VIDEO_A);
      await expect(mobilePage.locator('#now-title')).toHaveText(VIDEO_A_TITLE);
      const afterTrack = await mobilePage.evaluate(() => {
        const list = document.querySelector('#presence-popover .presence-popover-list') as HTMLElement;
        return {
          sameNode: list === (window as unknown as { __listNode?: HTMLElement }).__listNode,
          scrollTop: list.scrollTop,
        };
      });
      expect(afterTrack.sameNode).toBe(true);
      expect(afterTrack.scrollTop).toBe(140);

      await joinSocketGuest('Late Joiner');
      await expect(mobilePage.locator('#presence-popover .presence-popover-list li')).toHaveCount(13);
      const scrollAfterJoin = await mobilePage.evaluate(
        () => (document.querySelector('#presence-popover .presence-popover-list') as HTMLElement).scrollTop,
      );
      expect(scrollAfterJoin).toBe(140);

      // Slow mobile touch (>500ms hold) still suppresses synthetic pointerover.
      await mobilePage.locator('#room-name').tap();
      await expect(mobilePage.locator('#presence-popover')).toBeHidden();
      const slowTapOpenedByHover = await mobilePage.evaluate(async () => {
        const btn = document.querySelector('#presence .avatar.is-host') as HTMLElement;
        const pop = document.querySelector('#presence-popover') as HTMLElement;
        btn.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch' }));
        await new Promise((r) => setTimeout(r, 560));
        btn.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerType: 'touch' }));
        btn.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, pointerType: 'mouse' }));
        return !pop.hidden;
      });
      expect(slowTapOpenedByHover).toBe(false);

      // Landscape mobile (640x360) with mini-player active: popover fits viewport height and
      // stacks above #mini-player so "Change your name" stays tappable.
      const landCtx = await browser.newContext({
        viewport: { width: 640, height: 360 },
        hasTouch: true,
        isMobile: true,
      });
      const landPage = await landCtx.newPage();
      await joinRoom(landPage, code, 'Landscape User');
      await landPage.locator('#mini-btn').click();
      await expect(landPage.locator('#mini-player')).toBeVisible();
      await landPage.locator('#presence .avatar.is-more').tap();
      const landPopover = landPage.locator('#presence-popover');
      const landAction = landPopover.getByRole('button', { name: 'Change your name' });
      await expect(landAction).toBeVisible();

      const landMetrics = await landPage.evaluate(() => {
        const pop = document.querySelector('#presence-popover') as HTMLElement;
        const btn = pop.querySelector('.presence-popover-action') as HTMLElement;
        const pr = pop.getBoundingClientRect();
        const br = btn.getBoundingClientRect();
        const hit = document.elementFromPoint(br.x + br.width / 2, br.y + br.height / 2);
        return {
          fitsHeight: pr.y >= 0 && pr.bottom <= window.innerHeight,
          hitInsidePopover: Boolean(hit && pop.contains(hit)),
        };
      });
      expect(landMetrics.fitsHeight).toBe(true);
      expect(landMetrics.hitInsidePopover).toBe(true);
      await landAction.tap();
      await expect(landPage.locator('#name-modal')).toBeVisible();

      await closeSession(landCtx);
      await closeSession(mobileCtx);
    } finally {
      for (const sock of extraSockets) sock.disconnect();
      await closeSession(host.context);
    }
  });

  test('room header dark mode toggle switches theme, persists across reload, and closes open presence popover', async ({
    browser,
  }) => {
    const host = await newSession(browser);
    try {
      const code = await startRoom(host.page, 'Night Owl');
      const toggle = host.page.getByRole('button', { name: 'Dark mode' });
      await expect(toggle).toBeVisible();
      await expect(host.page.locator('html')).toHaveAttribute('data-theme', 'light');
      await expect(toggle).toHaveAttribute('aria-pressed', 'false');

      // Open presence popover, then click theme toggle -> popover closes and dark mode activates.
      await host.page.locator('#presence .avatar.is-self').click();
      await expect(host.page.locator('#presence-popover')).toBeVisible();

      const lightBg = await host.page.evaluate(() =>
        getComputedStyle(document.querySelector('.jb-room')!).backgroundColor,
      );

      await toggle.click();
      await expect(host.page.locator('#presence-popover')).toBeHidden();
      await expect(host.page.locator('html')).toHaveAttribute('data-theme', 'dark');
      await expect(toggle).toHaveAttribute('aria-pressed', 'true');

      const darkBg = await host.page.evaluate(() =>
        getComputedStyle(document.querySelector('.jb-room')!).backgroundColor,
      );
      expect(darkBg).not.toBe(lightBg);

      // Persists after full reload of the listening room.
      await host.page.reload({ waitUntil: 'networkidle' });
      await expect(host.page.locator('#conn')).toContainText('Live');
      await expect(host.page.locator('html')).toHaveAttribute('data-theme', 'dark');
      await expect(toggle).toHaveAttribute('aria-pressed', 'true');

      // Active Canvas Picture-in-Picture stream repaints immediately when dark mode is toggled.
      await addLink(host.page, VIDEO_A);
      await expect(host.page.locator('#now-title')).toHaveText(VIDEO_A_TITLE);
      const pipRedraw = await host.page.evaluate(async () => {
        const pipVideo = document.getElementById('pip-video') as HTMLVideoElement | null;
        const pipBtn = document.getElementById('pip-btn') as HTMLButtonElement | null;
        const toggleBtn = document.querySelector('.room-header [data-theme-toggle]') as HTMLButtonElement | null;
        if (!pipVideo || !pipBtn || !toggleBtn) throw new Error('missing PiP elements');

        let activePip: HTMLVideoElement | null = null;
        Object.defineProperty(document, 'pictureInPictureEnabled', {
          configurable: true,
          get: () => true,
        });
        Object.defineProperty(document, 'pictureInPictureElement', {
          configurable: true,
          get: () => activePip,
        });
        pipVideo.requestPictureInPicture = async () => {
          activePip = pipVideo;
          pipVideo.dispatchEvent(new Event('enterpictureinpicture'));
          return {} as PictureInPictureWindow;
        };
        document.exitPictureInPicture = async () => {
          activePip = null;
          pipVideo.dispatchEvent(new Event('leavepictureinpicture'));
        };

        pipBtn.hidden = false;
        pipBtn.click();
        await new Promise((resolve) => setTimeout(resolve, 250));

        const sampleCorner = () => {
          const canvas = document.createElement('canvas');
          canvas.width = 480;
          canvas.height = 270;
          const ctx = canvas.getContext('2d')!;
          ctx.drawImage(pipVideo, 0, 0, 480, 270);
          const [r, g, b] = ctx.getImageData(4, 260, 1, 1).data;
          return `rgb(${r}, ${g}, ${b})`;
        };

        const darkFrame = sampleCorner();
        toggleBtn.click();
        // Check well before the 1000ms PiP timer fires to prove immediate frame push.
        await new Promise((resolve) => setTimeout(resolve, 180));
        const lightFrame = sampleCorner();
        await document.exitPictureInPicture();
        return { darkFrame, lightFrame };
      });
      expect(pipRedraw.darkFrame).toBe('rgb(13, 16, 24)');
      expect(pipRedraw.lightFrame).toBe('rgb(241, 245, 248)');

      // Mobile room header at 320px (including RTL Urdu) keeps dark toggle and presence popover inside viewport.
      for (const localePrefix of ['', '/ur']) {
        const mobileCtx = await browser.newContext({
          viewport: { width: 320, height: 640 },
          hasTouch: true,
          isMobile: true,
        });
        const mobilePage = await mobileCtx.newPage();
        await mobilePage.goto(`${localePrefix}/r/${code}`);
        await expect(mobilePage.locator('#name-modal')).toBeVisible();
        await mobilePage.locator('#name-input').fill(localePrefix ? 'عائشہ' : 'Mobile Night Owl');
        await mobilePage.locator('#modal-submit').click();
        await expect(mobilePage.locator('#name-modal')).toBeHidden();
        await expect(mobilePage.locator('#conn')).toBeVisible();

        const mobileToggle = mobilePage.locator('.room-header [data-theme-toggle]');
        await expect(mobileToggle).toBeVisible();
        const box = await mobileToggle.boundingBox();
        expect(box).not.toBeNull();
        expect(box!.x).toBeGreaterThanOrEqual(0);
        expect(box!.x + box!.width).toBeLessThanOrEqual(320);

        await mobileToggle.tap();
        await expect(mobilePage.locator('html')).toHaveAttribute('data-theme', 'dark');

        await mobilePage.locator('#presence .avatar.is-host').tap();
        await expect(mobilePage.locator('#presence-popover')).toBeVisible();
        const popBox = await mobilePage.locator('#presence-popover').boundingBox();
        expect(popBox).not.toBeNull();
        expect(popBox!.x).toBeGreaterThanOrEqual(0);
        expect(popBox!.x + popBox!.width).toBeLessThanOrEqual(320);

        const overflow = await mobilePage.evaluate(
          () => document.documentElement.scrollWidth - window.innerWidth,
        );
        expect(overflow).toBeLessThanOrEqual(0);
        await closeSession(mobileCtx);
      }
    } finally {
      await closeSession(host.context);
    }
  });

  test('supports YouTube and SoundCloud playlists with strict-majority room voting and dynamic membership', async ({
    browser,
    baseURL,
  }) => {
    const YT_PLAYLIST = 'https://www.youtube.com/playlist?list=PLjukeboxtest01';
    const YT_OVERLAP = 'https://www.youtube.com/playlist?list=PLjukeboxoverlap';
    const YT_EMPTY = 'https://www.youtube.com/playlist?list=PLjukeboxempty';
    const SC_PLAYLIST = 'https://soundcloud.com/forss/sets/soulhack';

    // 1. Solo user adds YouTube + SoundCloud playlists immediately (1 of 1 = majority).
    const solo = await newSession(browser);
    try {
      await startRoom(solo.page, 'Solo DJ');
      await expect(solo.page.locator('#presence .avatar')).toHaveCount(1);
      await addLink(solo.page, YT_PLAYLIST);
      await expect(solo.page.locator('#now-title')).toHaveText('Midnight Cruiser');
      await expect(solo.page.locator('.queue-item .q-title')).toHaveText(['Neon Horizon', 'Starlight Exit']);
      await expect(solo.page.locator('#playlist-votes')).toBeHidden();

      await addLink(solo.page, SC_PLAYLIST);
      await expect(solo.page.locator('.queue-item .q-title')).toHaveText([
        'Neon Horizon',
        'Starlight Exit',
        'Flickermood',
        'Soulhack',
        'Awake',
      ]);

      // Empty/unavailable playlist surfaces a clean error.
      await solo.page.locator('#add-input').fill(YT_EMPTY);
      await solo.page.locator('#add-btn').click();
      await expect(solo.page.locator('#add-error')).toContainText(/empty|unavailable/i);
    } finally {
      await closeSession(solo.context);
    }

    // 2. Multi-user voting: 2-person accept/reject, 3-person split->majority, 4-person tie reject,
    //    dynamic disconnect acceptance, deduplication, proposer cancel, and mini-mode visibility.
    const host = await newSession(browser);
    const guestA = await newSession(browser);
    const guestB = await newSession(browser);
    const extraSockets: Array<ReturnType<typeof ioClient>> = [];

    const joinSocketVoter = async (code: string, name: string) => {
      const sock = ioClient(baseURL!, { transports: ['websocket'] });
      await new Promise<void>((resolve, reject) => {
        sock.on('connect', () => {
          sock.emit('join', { code, userId: crypto.randomUUID(), name }, (resp: { ok?: boolean; error?: string }) => {
            if (resp?.ok) resolve();
            else reject(new Error(resp?.error || 'socket join failed'));
          });
        });
        sock.on('connect_error', reject);
      });
      extraSockets.push(sock);
      return sock;
    };

    try {
      const code = await startRoom(host.page, 'Host Voter');
      await expect(host.page.locator('#presence .avatar')).toHaveCount(1);
      await joinRoom(guestA.page, code, 'Guest Alpha');
      await expect(host.page.locator('#presence .avatar')).toHaveCount(2);

      // Multi-tab same user: second tab in guestA's context shares localStorage userId -> still 2 people in room.
      const guestATab2 = await guestA.context.newPage();
      await guestATab2.goto(`/r/${code}`);
      await expect(guestATab2.locator('#conn')).toContainText('Live');
      await expect(host.page.locator('#presence .avatar')).toHaveCount(2);

      // 2-person room: Host proposes YouTube playlist -> needs 2/2, both guest tabs sync and get a toast.
      await addLink(host.page, YT_PLAYLIST);
      await expect(host.page.locator('#playlist-votes .playlist-vote-card')).toHaveCount(1);
      await expect(guestA.page.locator('#playlist-votes .playlist-vote-card')).toHaveCount(1);
      await expect(guestATab2.locator('#playlist-votes .playlist-vote-card')).toHaveCount(1);
      await expect(guestA.page.locator('#toast-stack')).toContainText('Synthwave Night Drive');
      await expect(guestA.page.locator('#playlist-votes')).toContainText('Synthwave Night Drive');
      await expect(guestA.page.locator('#playlist-votes')).toContainText('1 of 2 yes needed');
      await expect(host.page.locator('#playlist-votes .pv-btn--yes')).toHaveAttribute('aria-pressed', 'true');
      await expect(guestA.page.locator('#playlist-votes .pv-btn--yes')).toHaveAttribute('aria-pressed', 'false');

      // Re-clicking already-selected Yes button is a no-op and keeps focus on the button.
      await host.page.locator('#playlist-votes .pv-btn--yes').click();
      await expect(host.page.locator('#playlist-votes .pv-btn--yes')).toBeFocused();
      await expect(host.page.locator('#playlist-votes .playlist-vote-card')).toHaveCount(1);

      // Closing one of guestA's two tabs must NOT drop guestA or auto-accept the vote.
      await guestATab2.close();
      await expect(host.page.locator('#presence .avatar')).toHaveCount(2);
      await expect(host.page.locator('#playlist-votes .playlist-vote-card')).toHaveCount(1);

      // Duplicate proposal while vote is open is rejected.
      await guestA.page.locator('#add-input').fill(YT_PLAYLIST);
      await guestA.page.locator('#add-btn').click();
      await expect(guestA.page.locator('#add-error')).toContainText(/already open/i);

      // Guest Alpha votes Yes -> 2/2 majority -> approved & added across both tabs.
      await guestA.page.locator('#playlist-votes .pv-btn--yes').click();
      await expect(host.page.locator('#playlist-votes')).toBeHidden();
      await expect(guestA.page.locator('#playlist-votes')).toBeHidden();
      await expect(host.page.locator('#now-title')).toHaveText('Midnight Cruiser');
      await expect(guestA.page.locator('.queue-item .q-title')).toHaveText(['Neon Horizon', 'Starlight Exit']);

      // 2-person room: Guest proposes SoundCloud playlist -> Host votes No -> immediately rejected.
      await addLink(guestA.page, SC_PLAYLIST);
      await expect(host.page.locator('#playlist-votes')).toContainText('Soulhack Sessions');
      await host.page.locator('#playlist-votes .pv-btn--no').click();
      await expect(host.page.locator('#playlist-votes')).toBeHidden();
      await expect(guestA.page.locator('#playlist-votes')).toBeHidden();
      await expect(host.page.locator('.queue-item .q-title')).toHaveText(['Neon Horizon', 'Starlight Exit']);

      // Mini-player mode: vote card stays visible and clickable; proposer switching to No cancels it.
      await guestA.page.locator('#mini-btn').click();
      await expect(guestA.page.locator('.jb-room')).toHaveClass(/is-mini-mode/);
      await addLink(host.page, SC_PLAYLIST);
      await expect(guestA.page.locator('#playlist-votes .playlist-vote-card')).toBeVisible();
      await host.page.locator('#playlist-votes .pv-btn--no').click();
      await expect(guestA.page.locator('#playlist-votes')).toBeHidden();
      await guestA.page.locator('#mini-expand-btn').click();

      // 3-person room: Host proposes SoundCloud playlist -> Guest Alpha votes No (still open) -> Guest Beta votes Yes -> passes!
      await joinRoom(guestB.page, code, 'Guest Beta');
      await addLink(host.page, SC_PLAYLIST);
      await expect(guestB.page.locator('#playlist-votes')).toContainText('1 of 2 yes needed');

      await guestA.page.locator('#playlist-votes .pv-btn--no').click();
      await expect(guestB.page.locator('#playlist-votes .playlist-vote-card')).toHaveCount(1);
      await expect(guestB.page.locator('#playlist-votes')).toContainText('1 no');

      await guestB.page.locator('#playlist-votes .pv-btn--yes').click();
      await expect(host.page.locator('#playlist-votes')).toBeHidden();
      await expect(host.page.locator('.queue-item .q-title')).toHaveText([
        'Neon Horizon',
        'Starlight Exit',
        'Flickermood',
        'Soulhack',
        'Awake',
      ]);

      // Add VIDEO_A so PLjukeboxoverlap only proposes the 2 fresh tracks.
      await addLink(host.page, VIDEO_A);
      await expect(host.page.locator('.queue-item .q-title')).toContainText([VIDEO_A_TITLE]);

      // 4-person room (Host, Guest Alpha, Guest Beta, Socket Delta): 2-2 tie is rejected (not a majority).
      const sockDelta = await joinSocketVoter(code, 'Socket Delta');
      await expect(host.page.locator('#presence')).toHaveAttribute('title', /Socket Delta/);

      await addLink(host.page, YT_OVERLAP);
      await expect(host.page.locator('#playlist-votes')).toContainText('Overlap Mix');
      await expect(host.page.locator('#playlist-votes')).toContainText('2 tracks');
      await expect(host.page.locator('#playlist-votes')).toContainText('1 of 3 yes needed');

      await guestA.page.locator('#playlist-votes .pv-btn--yes').click();
      await expect(host.page.locator('#playlist-votes')).toContainText('2 of 3 yes needed');

      await guestB.page.locator('#playlist-votes .pv-btn--no').click();
      await expect(host.page.locator('#playlist-votes .playlist-vote-card')).toHaveCount(1);

      const voteId = await host.page.locator('#playlist-votes .playlist-vote-card').getAttribute('data-vote-id');
      const tieAck = await new Promise<{ ok?: boolean; outcome?: string }>((resolve) => {
        sockDelta.emit('playlist:vote', { voteId, vote: 'no' }, resolve);
      });
      expect(tieAck.ok).toBe(true);
      expect(tieAck.outcome).toBe('rejected');
      await expect(host.page.locator('#playlist-votes')).toBeHidden();
      await expect(host.page.locator('.queue-item .q-title')).not.toContainText(['Fresh Track One']);

      // Dynamic membership: 4-person room with 2 yes votes -> undecided Socket Delta leaves -> 2/3 passes automatically!
      await addLink(host.page, YT_OVERLAP);
      await guestA.page.locator('#playlist-votes .pv-btn--yes').click();
      await expect(host.page.locator('#playlist-votes')).toContainText('2 of 3 yes needed');

      sockDelta.disconnect();
      await expect(host.page.locator('#playlist-votes')).toBeHidden({ timeout: 10_000 });
      await expect(host.page.locator('.queue-item .q-title')).toContainText(['Fresh Track One', 'Fresh Track Two']);

      // Re-submitting Overlap Mix now that every track is already in the room fails cleanly without opening a vote.
      await host.page.locator('#add-input').fill(YT_OVERLAP);
      await host.page.locator('#add-btn').click();
      await expect(host.page.locator('#add-error')).toContainText(/already in the queue/i);
      await expect(host.page.locator('#playlist-votes')).toBeHidden();
    } finally {
      for (const sock of extraSockets) sock.disconnect();
      await closeSession(host.context);
      await closeSession(guestA.context);
      await closeSession(guestB.context);
    }
  });

  test('switches languages inside a room via header picker and footer switcher while preserving room state, role, theme, and mobile layout', async ({
    browser,
  }) => {
    const host = await newSession(browser);
    const guest = await newSession(browser);

    try {
      const code = await startRoom(host.page, 'Polyglot Host');
      await joinRoom(guest.page, code, 'Polyglot Guest');
      await addLink(host.page, VIDEO_A);
      await addLink(host.page, VIDEO_B);
      await expect(host.page.locator('#now-title')).toHaveText(VIDEO_A_TITLE);
      await expect(guest.page.locator('.queue-item .q-title')).toHaveText(VIDEO_B_TITLE);

      // Enable dark mode so we also verify theme persistence across room locale transitions.
      await host.page.getByRole('button', { name: en.common.theme.darkMode }).click();
      await expect(host.page.locator('html')).toHaveAttribute('data-theme', 'dark');

      // Open presence popover, then click header language trigger -> presence closes, language popover opens.
      await host.page.locator('#presence .avatar.is-host').click();
      await expect(host.page.locator('#presence-popover')).toBeVisible();

      const langTrigger = host.page.locator('.room-header [data-room-lang-toggle]');
      const langPopover = host.page.locator('#room-lang-popover');
      await expect(langTrigger).toBeVisible();
      await expect(langTrigger).toHaveAccessibleName(new RegExp(en.common.nav.language));
      await expect(langTrigger).toHaveAttribute('aria-expanded', 'false');

      await langTrigger.click();
      await expect(host.page.locator('#presence-popover')).toBeHidden();
      await expect(langPopover).toBeVisible();
      await expect(langTrigger).toHaveAttribute('aria-expanded', 'true');
      await expect(langPopover.locator('a')).toHaveCount(LOCALES.length);
      await expect(langPopover.getByRole('link', { name: 'English' })).toHaveAttribute('aria-current', 'page');

      // Hovering a presence avatar while the language popover is open does not overlap it.
      await host.page.locator('#presence .avatar.is-host').hover();
      await host.page.waitForTimeout(100);
      await expect(host.page.locator('#presence-popover')).toBeHidden();
      await expect(langPopover).toBeVisible();

      // Clicking the already-current language closes the popover without reloading the room.
      await host.page.evaluate(() => {
        (window as typeof window & { __langMarker?: string }).__langMarker = 'alive';
      });
      await langPopover.getByRole('link', { name: 'English' }).click();
      await expect(langPopover).toBeHidden();
      await expect(langTrigger).toBeFocused();
      expect(
        await host.page.evaluate(() => (window as typeof window & { __langMarker?: string }).__langMarker),
      ).toBe('alive');

      // Escape closes the open language popover and returns focus to the trigger.
      await langTrigger.click();
      await expect(langPopover).toBeVisible();
      await host.page.keyboard.press('Escape');
      await expect(langPopover).toBeHidden();
      await expect(langTrigger).toBeFocused();

      // Host switches English -> French via header picker.
      await langTrigger.click();
      await langPopover.getByRole('link', { name: 'Français' }).click();
      await expect(host.page).toHaveURL(new RegExp(`/fr/r/${code}$`));
      await expect(host.page.locator('html')).toHaveAttribute('lang', 'fr');
      await expect(host.page.locator('html')).toHaveAttribute('dir', 'ltr');
      await expect(host.page.locator('html')).toHaveAttribute('data-theme', 'dark');
      await expect(host.page.locator('#conn')).toContainText(fr.room.live);
      await expect(host.page.locator('#room-code')).toHaveText(code);
      await expect(host.page.locator('#now-title')).toHaveText(VIDEO_A_TITLE);
      await expect(host.page.locator('.queue-item .q-title')).toHaveText(VIDEO_B_TITLE);
      await expect(host.page.locator('#skip-btn')).toBeVisible();
      await expect(host.page.locator('#host-hint')).toHaveText(fr.room.youControl);
      await expect(host.page.locator('#qr-url')).toContainText(`/fr/r/${code}`);
      await expect(host.page.locator('.room-header [data-room-lang-toggle]')).toHaveAccessibleName(
        new RegExp(fr.common.nav.language),
      );
      await expect(
        host.page
          .locator('.room-footer')
          .getByRole('navigation', { name: fr.common.nav.language })
          .getByRole('link', { name: 'Français' }),
      ).toHaveAttribute('aria-current', 'page');

      // Host switches French -> Arabic via header picker (tests [locale] -> [locale] and LTR -> RTL).
      await host.page.locator('.room-header [data-room-lang-toggle]').click();
      await host.page.locator('#room-lang-popover').getByRole('link', { name: 'العربية' }).click();
      await expect(host.page).toHaveURL(new RegExp(`/ar/r/${code}$`));
      await expect(host.page.locator('html')).toHaveAttribute('lang', 'ar');
      await expect(host.page.locator('html')).toHaveAttribute('dir', 'rtl');
      await expect(host.page.locator('html')).toHaveAttribute('data-theme', 'dark');
      await expect(host.page.locator('#conn')).toContainText(ar.room.live);
      await expect(host.page.locator('#now-title')).toHaveText(VIDEO_A_TITLE);
      await expect(host.page.locator('#skip-btn')).toBeVisible();
      await expect(host.page.locator('#qr-url')).toContainText(`/ar/r/${code}`);

      // Host switches Arabic -> English via the room footer language switcher.
      await host.page
        .locator('.room-footer')
        .getByRole('navigation', { name: ar.common.nav.language })
        .getByRole('link', { name: 'English' })
        .click();
      await expect(host.page).toHaveURL(new RegExp(`/r/${code}$`));
      await expect(host.page.locator('html')).toHaveAttribute('lang', 'en');
      await expect(host.page.locator('html')).toHaveAttribute('dir', 'ltr');
      await expect(host.page.locator('#conn')).toContainText(en.room.live);
      await expect(host.page.locator('#now-title')).toHaveText(VIDEO_A_TITLE);
      await expect(host.page.locator('#skip-btn')).toBeVisible();

      // Guest switches English -> German via header picker without being re-prompted for a name.
      await guest.page.locator('.room-header [data-room-lang-toggle]').click();
      await guest.page.locator('#room-lang-popover').getByRole('link', { name: 'Deutsch' }).click();
      await expect(guest.page).toHaveURL(new RegExp(`/de/r/${code}$`));
      await expect(guest.page.locator('html')).toHaveAttribute('lang', 'de');
      await expect(guest.page.locator('#name-modal')).toBeHidden();
      await expect(guest.page.locator('#conn')).toContainText(de.room.live);
      await expect(guest.page.locator('#now-title')).toHaveText(VIDEO_A_TITLE);
      await expect(guest.page.locator('#skip-btn')).toBeHidden();
      await expect(guest.page.locator('#host-hint')).toHaveText(de.room.hostControls);
      await expect(host.page.locator('#presence')).toHaveAttribute('title', /Polyglot Guest/);

      // Mobile 320px (LTR English + RTL Urdu) and landscape 640x360 with mini-player open:
      // zero overflow, popover inside viewport bounds, and clickable above the mini-player.
      for (const localePrefix of ['', '/ur']) {
        const mobileCtx = await browser.newContext({
          viewport: { width: 320, height: 640 },
          hasTouch: true,
          isMobile: true,
        });
        const mobilePage = await mobileCtx.newPage();
        try {
          await mobilePage.goto(`${localePrefix}/r/${code}`);
          await expect(mobilePage.locator('#name-modal')).toBeVisible();
          await mobilePage.locator('#name-input').fill(localePrefix ? 'زہرا' : 'Mobile Switcher');
          await mobilePage.locator('#modal-submit').click();
          await expect(mobilePage.locator('#name-modal')).toBeHidden();
          await expect(mobilePage.locator('#conn')).toContainText(localePrefix ? ur.room.live : en.room.live);

          const brandBox = await mobilePage.locator('.room-header .brand').boundingBox();
          const trigger = mobilePage.locator('.room-header [data-room-lang-toggle]');
          const triggerBox = await trigger.boundingBox();
          expect(brandBox).not.toBeNull();
          expect(triggerBox).not.toBeNull();
          expect(triggerBox!.x).toBeGreaterThanOrEqual(0);
          expect(triggerBox!.x + triggerBox!.width).toBeLessThanOrEqual(320);
          expect(
            Math.abs(brandBox!.y + brandBox!.height / 2 - (triggerBox!.y + triggerBox!.height / 2)),
          ).toBeLessThan(8);

          await trigger.tap();
          const popover = mobilePage.locator('#room-lang-popover');
          await expect(popover).toBeVisible();
          const popBox = await popover.boundingBox();
          expect(popBox).not.toBeNull();
          expect(popBox!.x).toBeGreaterThanOrEqual(0);
          expect(popBox!.x + popBox!.width).toBeLessThanOrEqual(320);
          expect(popBox!.y + popBox!.height).toBeLessThanOrEqual(640);

          const overflow = await mobilePage.evaluate(
            () => document.documentElement.scrollWidth - window.innerWidth,
          );
          expect(overflow).toBeLessThanOrEqual(0);

          const rowHeights = await mobilePage.evaluate(() => {
            const idRect = document.querySelector('#room-lang-popover a[lang="id"]')!.getBoundingClientRect();
            const urRect = document.querySelector('#room-lang-popover a[lang="ur"]')!.getBoundingClientRect();
            return Math.abs(idRect.height - urRect.height);
          });
          expect(rowHeights).toBeLessThanOrEqual(1);
        } finally {
          await closeSession(mobileCtx);
        }
      }

      const landCtx = await browser.newContext({
        viewport: { width: 640, height: 360 },
        hasTouch: true,
        isMobile: true,
      });
      const landPage = await landCtx.newPage();
      try {
        await joinRoom(landPage, code, 'Landscape Lang');
        await landPage.locator('#mini-btn').click();
        await expect(landPage.locator('#mini-player')).toBeVisible();
        await landPage.locator('.room-header [data-room-lang-toggle]').tap();
        const landPopover = landPage.locator('#room-lang-popover');
        await expect(landPopover).toBeVisible();

        const metrics = await landPage.evaluate(() => {
          const pop = document.querySelector('#room-lang-popover') as HTMLElement;
          const link = pop.querySelector('a[lang="es"]') as HTMLElement;
          const pr = pop.getBoundingClientRect();
          const lr = link.getBoundingClientRect();
          const hit = document.elementFromPoint(lr.x + lr.width / 2, lr.y + lr.height / 2);
          return {
            fitsViewport: pr.x >= 0 && pr.right <= window.innerWidth && pr.y >= 0 && pr.bottom <= window.innerHeight,
            hitInsidePopover: Boolean(hit && pop.contains(hit)),
          };
        });
        expect(metrics.fitsViewport).toBe(true);
        expect(metrics.hitInsidePopover).toBe(true);

        await landPopover.getByRole('link', { name: 'Español' }).tap();
        await expect(landPage).toHaveURL(new RegExp(`/es/r/${code}$`));
        await expect(landPage.locator('html')).toHaveAttribute('lang', 'es');
      } finally {
        await closeSession(landCtx);
      }
    } finally {
      await closeSession(host.context);
      await closeSession(guest.context);
    }
  });

  test('supports language switching on first-time #name-modal, closed #notfound rooms, active playlist votes, and 705px headers', async ({
    browser,
    baseURL,
  }) => {
    const YT_PLAYLIST = 'https://www.youtube.com/playlist?list=PLjukeboxtest01';
    const host = await newSession(browser);
    const guestA = await newSession(browser);
    const guestB = await newSession(browser);
    const extraSockets: Array<ReturnType<typeof ioClient>> = [];

    try {
      const code = await startRoom(host.page, 'Modal Vote Host');

      // 1. First-time guest on #name-modal can switch languages before entering a name.
      await guestA.page.goto(`/r/${code}`);
      await expect(guestA.page.locator('#name-modal')).toBeVisible();
      await expect(guestA.page.locator('#modal-title')).toHaveText(en.room.joinTitle);

      const modalLangToggle = guestA.page.locator('#name-modal [data-room-lang-toggle]');
      const modalLangPopover = guestA.page.locator('#modal-lang-popover');
      await expect(modalLangToggle).toBeVisible();
      await modalLangToggle.click();
      await expect(modalLangPopover).toBeVisible();

      // Escape closes ONLY #modal-lang-popover, keeping #name-modal open and focused on trigger.
      await guestA.page.keyboard.press('Escape');
      await expect(modalLangPopover).toBeHidden();
      await expect(guestA.page.locator('#name-modal')).toBeVisible();
      await expect(modalLangToggle).toBeFocused();

      // Clicking the dark modal backdrop while #modal-lang-popover is open closes ONLY the popover.
      await modalLangToggle.click();
      await expect(modalLangPopover).toBeVisible();
      await guestA.page.mouse.click(4, 4);
      await expect(modalLangPopover).toBeHidden();
      await expect(guestA.page.locator('#name-modal')).toBeVisible();
      await expect(guestA.page).toHaveURL(new RegExp(`/r/${code}$`));

      // Switch English -> French directly from #name-modal, then join in French.
      await modalLangToggle.click();
      await modalLangPopover.getByRole('link', { name: 'Français' }).click();
      await expect(guestA.page).toHaveURL(new RegExp(`/fr/r/${code}$`));
      await expect(guestA.page.locator('html')).toHaveAttribute('lang', 'fr');
      await expect(guestA.page.locator('#name-modal')).toBeVisible();
      await expect(guestA.page.locator('#modal-title')).toHaveText(fr.room.joinTitle);
      await guestA.page.locator('#name-input').fill('Invité Un');
      await guestA.page.locator('#modal-submit').click();
      await expect(guestA.page.locator('#name-modal')).toBeHidden();
      await expect(guestA.page.locator('#conn')).toContainText(fr.room.live);

      // 2. Active 2-user playlist vote stays open when Guest switches language mid-vote!
      await host.page.locator('#add-input').fill(YT_PLAYLIST);
      await host.page.locator('#add-btn').click();
      await expect(host.page.locator('#playlist-votes .playlist-vote-card')).toHaveCount(1);
      await expect(guestA.page.locator('#playlist-votes .playlist-vote-card')).toHaveCount(1);

      await guestA.page.locator('.room-header [data-room-lang-toggle]').click();
      await guestA.page.locator('#room-lang-popover').getByRole('link', { name: 'English' }).click();
      await expect(guestA.page).toHaveURL(new RegExp(`/r/${code}$`));
      await expect(guestA.page.locator('#conn')).toContainText(en.room.live);
      await expect(host.page.locator('#playlist-votes .playlist-vote-card')).toHaveCount(1);
      await expect(guestA.page.locator('#playlist-votes .playlist-vote-card')).toHaveCount(1);
      await expect(host.page.locator('#now-title')).toHaveText(en.room.nothingPlaying);

      // 3. Active 3-user split vote (1 yes / 1 no) stays open when Host switches language via footer!
      await joinRoom(guestB.page, code, 'Guest Two');
      await expect(guestA.page.locator('#playlist-votes .playlist-vote-card')).toHaveCount(1);
      await guestA.page.locator('#playlist-votes .pv-btn--no').click();
      await expect(host.page.locator('#playlist-votes')).toContainText('1 no');

      await host.page
        .locator('.room-footer')
        .getByRole('navigation', { name: en.common.nav.language })
        .getByRole('link', { name: 'Deutsch' })
        .click();
      await expect(host.page).toHaveURL(new RegExp(`/de/r/${code}$`));
      await expect(host.page.locator('html')).toHaveAttribute('lang', 'de');
      await expect(host.page.locator('#conn')).toContainText(de.room.live);
      await expect(host.page.locator('#playlist-votes .playlist-vote-card')).toHaveCount(1);
      await expect(host.page.locator('#playlist-votes')).toContainText('3');

      // 4. Closed / missing room (#notfound) keeps header & footer language controls accessible.
      const nfCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
      const nfPage = await nfCtx.newPage();
      try {
        await nfPage.goto('/r/NOPE99');
        await expect(nfPage.locator('#notfound')).toBeVisible();
        await expect(nfPage.locator('#notfound h1')).toHaveText(en.room.closedTitle);
        await expect(nfPage.locator('.room-footer')).toBeVisible();

        await nfPage.locator('.room-header [data-room-lang-toggle]').click();
        await expect(nfPage.locator('#room-lang-popover')).toBeVisible();
        await nfPage.locator('#room-lang-popover').getByRole('link', { name: 'Français' }).click();
        await expect(nfPage).toHaveURL(/\/fr\/r\/NOPE99$/);
        await expect(nfPage.locator('html')).toHaveAttribute('lang', 'fr');
        await expect(nfPage.locator('#notfound')).toBeVisible();
        await expect(nfPage.locator('#notfound h1')).toHaveText(fr.room.closedTitle);
        await expect(nfPage.locator('#notfound a.button')).toHaveAttribute('href', '/fr');
      } finally {
        await closeSession(nfCtx);
      }

      // 5. #name-modal language popover fits at 320x640 Arabic RTL and 640x360 landscape.
      for (const [width, height, prefix] of [
        [320, 640, '/ar'],
        [640, 360, ''],
      ] as const) {
        const mCtx = await browser.newContext({ viewport: { width, height } });
        const mPage = await mCtx.newPage();
        try {
          await mPage.goto(`${prefix}/r/${code}`);
          await expect(mPage.locator('#name-modal')).toBeVisible();
          await mPage.locator('#name-modal [data-room-lang-toggle]').click();
          const pop = mPage.locator('#modal-lang-popover');
          await expect(pop).toBeVisible();
          const box = await pop.boundingBox();
          expect(box).not.toBeNull();
          expect(box!.x).toBeGreaterThanOrEqual(0);
          expect(box!.x + box!.width).toBeLessThanOrEqual(width);
          expect(box!.y).toBeGreaterThanOrEqual(0);
          expect(box!.y + box!.height).toBeLessThanOrEqual(height);
          const overflow = await mPage.evaluate(
            () => document.documentElement.scrollWidth - window.innerWidth,
          );
          expect(overflow).toBeLessThanOrEqual(0);
        } finally {
          await closeSession(mCtx);
        }
      }

      // 6. Tablet / split-screen 705x700 with 7+ participants keeps #room-name legible.
      for (let i = 1; i <= 4; i += 1) {
        const sock = ioClient(baseURL!, { transports: ['websocket'] });
        extraSockets.push(sock);
        await new Promise<void>((resolve, reject) => {
          sock.once('connect', resolve);
          sock.once('connect_error', reject);
        });
        await new Promise<void>((resolve) => {
          sock.emit('join', { code, userId: `tablet-user-${i}-${Date.now()}`, name: `Tablet Guest ${i}` }, () => resolve());
        });
      }
      const tabCtx = await browser.newContext({ viewport: { width: 705, height: 700 } });
      const tabPage = await tabCtx.newPage();
      try {
        await joinRoom(tabPage, code, 'Tablet Viewer');
        await expect(tabPage.locator('#presence .avatar')).toHaveCount(6);
        const nameBox = await tabPage.locator('#room-name').boundingBox();
        expect(nameBox).not.toBeNull();
        expect(nameBox!.width).toBeGreaterThanOrEqual(120);
      } finally {
        await closeSession(tabCtx);
      }
    } finally {
      for (const sock of extraSockets) sock.disconnect();
      await closeSession(host.context);
      await closeSession(guestA.context);
      await closeSession(guestB.context);
    }
  });

  test('smart-parses pasted mobile share messages in the room queue and landing join form', async ({
    browser,
  }) => {
    const host = await newSession(browser);
    const guest = await newSession(browser);
    let hostClosed = false;

    try {
      const code = await startRoom(host.page, 'ShareHost');

      // 1. Pasting a multi-line phone share message into #add-input auto-cleans
      // the input to the bare URL before submit.
      await host.page.locator('#add-input').focus();
      await host.page.locator('#add-input').evaluate((el) => {
        const dt = new DataTransfer();
        dt.setData(
          'text/plain',
          'Alice invited you to listen to Big Buck Bunny on YouTube!\nhttps://youtu.be/aqz-KE-bpKQ?si=mobile123',
        );
        el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
      });
      await expect(host.page.locator('#add-input')).toHaveValue('https://youtu.be/aqz-KE-bpKQ?si=mobile123');
      await host.page.locator('#add-btn').click();
      await expect(host.page.locator('#now-title')).toHaveText(VIDEO_A_TITLE);

      // 2. Submitting a noisy SoundCloud share message directly (e.g. keyboard pasteboard
      // where newlines were stripped without whitespace) resolves and queues the track.
      await addLink(
        host.page,
        'Listen to Flickermood by Forss on #SoundCloudhttps://soundcloud.com/forss/flickermood?si=abc!',
      );
      await expect(host.page.locator('.queue-item .q-title')).toContainText(['Flickermood']);

      // 3. Submitting a noisy YouTube playlist share message queues all tracks (solo host auto-approves).
      await addLink(
        host.page,
        'Check out this playlist (https://www.youtube.com/playlist?list=PLjukeboxtest01).',
      );
      await expect(host.page.locator('.queue-item .q-title')).toContainText(['Midnight Cruiser']);

      // 4. Guest pastes a Messenger-wrapped >80-char mobile invite message into #room-code.
      await guest.page.goto('/');
      await guest.page.getByLabel('Your name').fill('ShareGuest');
      await guest.page.locator('#room-code').focus();
      await guest.page.locator('#room-code').evaluate((el, roomCode) => {
        const dt = new DataTransfer();
        const wrapped = encodeURIComponent(`https://box.juke.fr/r/${roomCode}?ref=share`);
        dt.setData(
          'text/plain',
          `Alice invited you to listen together in Jukebox!\nhttps://l.messenger.com/l.php?u=${wrapped}&h=AT0xyz`,
        );
        el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
      }, code);
      await expect(guest.page.locator('#room-code')).toHaveValue(code);
      await guest.page.locator('#join-btn').click();
      await expect(guest.page).toHaveURL(new RegExp(`/r/${code}$`));
      await expect(guest.page.locator('#conn')).toContainText('Live');
      await expect(guest.page.locator('#now-title')).toHaveText(VIDEO_A_TITLE);

      // 5. Rich HTML link paste (plain text has only the title, href carries the URL)
      // and WhatsApp markdown-wrapped link paste auto-clean in #add-input.
      await guest.page.locator('#add-input').focus();
      await guest.page.locator('#add-input').evaluate((el) => {
        const dt = new DataTransfer();
        dt.setData('text/plain', 'Never Gonna Give You Up');
        dt.setData('text/html', '<a href="https://youtu.be/dQw4w9WgXcQ?si=html1">Never Gonna Give You Up</a>');
        el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
      });
      await expect(guest.page.locator('#add-input')).toHaveValue('https://youtu.be/dQw4w9WgXcQ?si=html1');
      await guest.page.locator('#add-btn').click();
      await expect(guest.page.locator('#add-input')).toHaveValue('');
      await expect(guest.page.locator('.queue-item .q-title')).toContainText([VIDEO_B_TITLE]);

      // 6. Queue keyboard focus survives unrelated presence updates (no redundant queue DOM rebuild).
      const focusedHandle = guest.page.locator('.queue-item .q-drag').first();
      await focusedHandle.focus();
      await expect(focusedHandle).toBeFocused();

      // 7. Queue action aria-labels and hostClaimed notices are localized in non-English rooms,
      // and invalid room codes under /fr/r/... redirect back to /fr (not English /).
      const frCtx = await browser.newContext();
      const frPage = await frCtx.newPage();
      try {
        await frPage.goto('/fr/r/INVALID_TOO_LONG');
        await expect(frPage).toHaveURL(/\/fr\/?$/);

        await frPage.goto(`/fr/r/${code}`);
        await frPage.locator('#name-input').fill('Camille');
        await frPage.locator('#modal-submit').click();
        await expect(frPage.locator('#conn')).toContainText(fr.room.live);

        // Guest's focused queue drag handle stayed focused even after Camille joined.
        await expect(focusedHandle).toBeFocused();

        const firstDragLabel = await frPage.locator('.queue-item .q-drag').first().getAttribute('aria-label');
        expect(firstDragLabel).toBe(fr.room.reorderAria.replace('{title}', 'Flickermood'));

        // Host leaves -> ShareGuest claims host -> Camille sees the localized French hostClaimed toast.
        await closeSession(host.context);
        hostClosed = true;
        await expect(guest.page.locator('#host-banner')).toBeVisible({ timeout: 15_000 });
        await guest.page.locator('#claim-btn').click();
        await expect(frPage.locator('#toast-stack')).toContainText(
          fr.room.hostClaimed.replace('{name}', 'ShareGuest'),
        );
      } finally {
        await closeSession(frCtx);
      }
    } finally {
      if (!hostClosed) await closeSession(host.context);
      await closeSession(guest.context);
    }
  });

  test('advances DRM-only SoundCloud iframe tracks without pausing on post-finish rewind or background tabs', async ({ browser }) => {
    const host = await newSession(browser);
    const errors: string[] = [];
    host.page.on('pageerror', (e) => errors.push(e.message));

    try {
      // Remove __JUKEBOX_TEST__ so the real native + SoundCloud iframe fallback pipeline runs.
      await host.page.route('**/r/*', async (route) => {
        const response = await route.fetch();
        const contentType = response.headers()['content-type'] || '';
        if (!contentType.includes('text/html')) {
          await route.fulfill({ response });
          return;
        }
        const body = (await response.text()).replace(/window\.__JUKEBOX_TEST__=true;/g, '');
        await route.fulfill({ response, body });
      });

      // Return DRM-only SoundCloud response (no-transcoding -> official iframe fallback)
      // for SoundCloud tracks, while letting YouTube resolve natively so we also verify
      // clean iframe teardown when switching back to native <audio>.
      const resolveCounts = new Map<string, number>();
      await host.page.route('**/api/media/resolve*', async (route) => {
        const url = new URL(route.request().url());
        const provider = url.searchParams.get('provider') || '';
        const id = url.searchParams.get('id') || '';
        const key = `${provider}:${id}`;
        resolveCounts.set(key, (resolveCounts.get(key) || 0) + 1);
        if (provider === 'soundcloud') {
          await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({ ok: false, fallback: 'iframe', reason: 'no-transcoding' }),
          });
          return;
        }
        await route.continue();
      });

      // Stub SoundCloud widget iframe document so the test never hits the external network.
      await host.page.route('https://w.soundcloud.com/player/**', async (route) => {
        await route.fulfill({
          status: 200,
          contentType: 'text/html',
          body: '<!doctype html><html><body></body></html>',
        });
      });

      await host.page.addInitScript(() => {
        let forcedHidden = false;
        Object.defineProperty(document, 'hidden', {
          configurable: true,
          get: () => forcedHidden,
        });
        (window as typeof window & { __setHidden?: (v: boolean) => void }).__setHidden = (v: boolean) => {
          forcedHidden = v;
          document.dispatchEvent(new Event('visibilitychange'));
        };

        type ScHandler = (payload?: unknown) => void;
        type StubWidget = {
          iframe: HTMLIFrameElement;
          src: string;
          loadCalls: string[];
          playCalls: number;
          pauseCalls: number;
          paused: boolean;
          position: number;
          duration: number;
          bind: (event: string, fn: ScHandler) => void;
          load: (url: string, opts?: { callback?: () => void }) => void;
          play: () => void;
          pause: () => void;
          seekTo: (ms: number) => void;
          setVolume: (vol: number) => void;
          getDuration: (cb: (ms: number) => void) => void;
          getPosition: (cb: (ms: number) => void) => void;
          __finishLikeSoundCloud: () => void;
        };

        const widgets: StubWidget[] = [];
        const Events = {
          READY: 'ready',
          PLAY: 'play',
          PAUSE: 'pause',
          PLAY_PROGRESS: 'playProgress',
          SEEK: 'seek',
          FINISH: 'finish',
          ERROR: 'error',
        };

        const Widget = (iframe: HTMLIFrameElement): StubWidget => {
          const handlers = new Map<string, ScHandler[]>();
          const emit = (event: string, payload?: unknown) => {
            for (const fn of handlers.get(event) || []) fn(payload);
          };
          const instance: StubWidget = {
            iframe,
            src: iframe?.src || '',
            loadCalls: [],
            playCalls: 0,
            pauseCalls: 0,
            paused: true,
            position: 0,
            duration: 120_000,
            bind(event, fn) {
              const list = handlers.get(event) || [];
              list.push(fn);
              handlers.set(event, list);
            },
            load(url, opts) {
              this.loadCalls.push(url);
              this.paused = true;
              this.position = 0;
              setTimeout(() => {
                opts?.callback?.();
              }, 10);
            },
            play() {
              this.playCalls += 1;
              this.paused = false;
              emit(Events.PLAY, { currentPosition: this.position, relativePosition: this.position / this.duration });
              setTimeout(() => {
                if (this.paused) return;
                this.position = Math.max(this.position, 2500);
                emit(Events.PLAY_PROGRESS, {
                  currentPosition: this.position,
                  relativePosition: this.position / this.duration,
                });
              }, 15);
            },
            pause() {
              this.pauseCalls += 1;
              this.paused = true;
              emit(Events.PAUSE, { currentPosition: this.position, relativePosition: this.position / this.duration });
            },
            seekTo(ms) {
              this.position = ms;
              emit(Events.SEEK, { currentPosition: ms, relativePosition: ms / this.duration });
            },
            setVolume() {},
            getDuration(cb) {
              setTimeout(() => cb(this.duration), 5);
            },
            getPosition(cb) {
              const pos = this.position;
              setTimeout(() => cb(pos), 5);
            },
            __finishLikeSoundCloud() {
              // Exact event sequence emitted by w.soundcloud.com/player at track end:
              // playProgress(100%) -> pause(100%) -> finish(100%) -> async rewind seek(0).
              this.position = this.duration;
              this.paused = true;
              emit(Events.PLAY_PROGRESS, { currentPosition: this.duration, relativePosition: 1 });
              emit(Events.PAUSE, { currentPosition: this.duration, relativePosition: 1 });
              emit(Events.FINISH, { currentPosition: this.duration, relativePosition: 1 });
              setTimeout(() => {
                this.position = 0;
                emit(Events.PLAY_PROGRESS, { currentPosition: 0, relativePosition: 0 });
                emit(Events.SEEK, { currentPosition: 0, relativePosition: 0 });
              }, 2);
            },
          };
          widgets.push(instance);
          setTimeout(() => emit(Events.READY), 10);
          return instance;
        };
        (Widget as unknown as { Events: typeof Events }).Events = Events;

        (window as unknown as { SC: { Widget: typeof Widget }; __scWidgets: StubWidget[] }).SC = { Widget };
        (window as unknown as { __scWidgets: StubWidget[] }).__scWidgets = widgets;
      });

      await startRoom(host.page, 'ScHost');
      await addLink(host.page, 'https://soundcloud.com/forss/flickermood');
      await addLink(host.page, 'https://soundcloud.com/forss/soulhack');
      await addLink(host.page, 'https://soundcloud.com/tycho/awake');
      await addLink(host.page, VIDEO_A);

      await expect(host.page.locator('#now-title')).toHaveText('Flickermood');
      await host.page.waitForFunction(
        () => {
          const list = (window as unknown as { __scWidgets?: Array<{ playCalls: number; position: number }> }).__scWidgets;
          return Boolean(list && list.length === 1 && list[0].playCalls === 1 && list[0].position >= 2000);
        },
        { timeout: 10_000 },
      );

      // 1. Track 1 finishes while visible -> reuses the SAME SoundCloud iframe via widget.load()
      //    and post-finish rewind SEEK(0) MUST NOT pause Track 2.
      await host.page.evaluate(() => {
        const list = (window as unknown as { __scWidgets: Array<{ __finishLikeSoundCloud: () => void }> }).__scWidgets;
        list[0].__finishLikeSoundCloud();
      });

      await expect(host.page.locator('#now-title')).toHaveText('Soulhack', { timeout: 10_000 });
      await host.page.waitForFunction(
        () => {
          const list = (window as unknown as { __scWidgets?: Array<{ playCalls: number; loadCalls: string[]; position: number }> }).__scWidgets;
          return Boolean(list && list.length === 1 && list[0].loadCalls.length === 1 && list[0].playCalls === 2 && list[0].position >= 2000);
        },
        { timeout: 10_000 },
      );
      await host.page.waitForTimeout(250);
      const track2State = await host.page.evaluate(() => {
        const list = (window as unknown as { __scWidgets: Array<{ iframe: HTMLIFrameElement; loadCalls: string[]; playCalls: number; pauseCalls: number; paused: boolean }> }).__scWidgets;
        const domIframe = document.querySelector('#soundcloud-host iframe');
        const media = (window as unknown as { JukeboxMedia: { getState: () => { playing: boolean; engine: string } } }).JukeboxMedia.getState();
        return {
          widgetCount: list.length,
          sameIframe: domIframe === list[0].iframe,
          loadCalls: list[0].loadCalls,
          pauseCalls: list[0].pauseCalls,
          paused: list[0].paused,
          media,
        };
      });
      expect(track2State.widgetCount).toBe(1);
      expect(track2State.sameIframe).toBe(true);
      expect(track2State.loadCalls).toEqual(['https://api.soundcloud.com/tracks/100002']);
      expect(track2State.pauseCalls).toBe(0);
      expect(track2State.paused).toBe(false);
      expect(track2State.media.playing).toBe(true);
      expect(track2State.media.engine).toBe('soundcloud-iframe');

      // 2. Switch to a background tab (document.hidden = true) and finish Track 2:
      //    DRM-only Track 3 must reuse the SAME warm iframe via widget.load() synchronously
      //    from the prefetch cache and keep playing immediately while hidden.
      await host.page.evaluate(() => {
        (window as typeof window & { __setHidden?: (v: boolean) => void }).__setHidden?.(true);
        const list = (window as unknown as { __scWidgets: Array<{ __finishLikeSoundCloud: () => void }> }).__scWidgets;
        list[0].__finishLikeSoundCloud();
      });

      await expect(host.page.locator('#now-title')).toHaveText('Awake', { timeout: 10_000 });
      await host.page.waitForFunction(
        () => {
          const list = (window as unknown as { __scWidgets?: Array<{ playCalls: number; loadCalls: string[]; position: number }> }).__scWidgets;
          return Boolean(list && list.length === 1 && list[0].loadCalls.length === 2 && list[0].playCalls === 3 && list[0].position >= 2000);
        },
        { timeout: 10_000 },
      );
      await host.page.waitForTimeout(250);
      const track3State = await host.page.evaluate(() => {
        const list = (window as unknown as { __scWidgets: Array<{ iframe: HTMLIFrameElement; loadCalls: string[]; playCalls: number; pauseCalls: number; paused: boolean }> }).__scWidgets;
        const domIframe = document.querySelector('#soundcloud-host iframe');
        const media = (window as unknown as { JukeboxMedia: { getState: () => { playing: boolean; engine: string } } }).JukeboxMedia.getState();
        return {
          hidden: document.hidden,
          widgetCount: list.length,
          sameIframe: domIframe === list[0].iframe,
          loadCalls: list[0].loadCalls,
          pauseCalls: list[0].pauseCalls,
          paused: list[0].paused,
          media,
        };
      });
      expect(track3State.hidden).toBe(true);
      expect(track3State.widgetCount).toBe(1);
      expect(track3State.sameIframe).toBe(true);
      expect(track3State.loadCalls).toEqual([
        'https://api.soundcloud.com/tracks/100002',
        'https://api.soundcloud.com/tracks/100003',
      ]);
      expect(track3State.pauseCalls).toBe(0);
      expect(track3State.paused).toBe(false);
      expect(track3State.media.playing).toBe(true);
      expect(track3State.media.engine).toBe('soundcloud-iframe');
      // Prefetched no-transcoding results were cached and reused without redundant fetches.
      expect(resolveCounts.get('soundcloud:100002')).toBe(1);
      expect(resolveCounts.get('soundcloud:100003')).toBe(1);

      // 3. Advancing from SoundCloud iframe to a native proxied track tears down the iframe cleanly.
      await host.page.evaluate(() => {
        const list = (window as unknown as { __scWidgets: Array<{ __finishLikeSoundCloud: () => void }> }).__scWidgets;
        list[0].__finishLikeSoundCloud();
      });
      await expect(host.page.locator('#now-title')).toHaveText(VIDEO_A_TITLE, { timeout: 10_000 });
      await host.page.waitForFunction(
        () => document.querySelectorAll('#soundcloud-host iframe').length === 0
          && (window as unknown as { JukeboxMedia: { getState: () => { engine: string } } }).JukeboxMedia.getState().engine === 'native',
        { timeout: 10_000 },
      );

      expect(errors).toEqual([]);
    } finally {
      await closeSession(host.context);
    }
  });

  test('starts native audio unmuted on room navigation, exposes mini-mode sound prompt, auto-unmutes on gesture, and keeps guest unmuted after MediaSession pause', async ({
    browser,
  }) => {
    const host = await newSession(browser);
    const guest = await newSession(browser);
    const errors: string[] = [];
    host.page.on('pageerror', (e) => errors.push(`host: ${e.message}`));
    guest.page.on('pageerror', (e) => errors.push(`guest: ${e.message}`));

    const stripTestMode = async (page: Page) => {
      await page.route('**/r/*', async (route) => {
        const response = await route.fetch();
        const ct = response.headers()['content-type'] || '';
        if (!ct.includes('text/html')) {
          await route.fulfill({ response });
          return;
        }
        const body = (await response.text()).replace(/window\.__JUKEBOX_TEST__=true;/g, '');
        await route.fulfill({ response, body });
      });
    };

    try {
      await stripTestMode(host.page);
      await stripTestMode(guest.page);

      // Simulate strict autoplay policy on the guest's first unmuted play() so we
      // verify autoMuted fallback -> mini-mode #mini-sound-btn -> global gesture unmute.
      await guest.page.addInitScript(() => {
        const mediaSessionHandlers = new Map<string, () => void>();
        if ('mediaSession' in navigator) {
          const origSet = navigator.mediaSession.setActionHandler.bind(navigator.mediaSession);
          navigator.mediaSession.setActionHandler = ((action: MediaSessionAction, handler: MediaSessionActionHandler | null) => {
            if (handler) mediaSessionHandlers.set(action, handler as () => void);
            else mediaSessionHandlers.delete(action);
            try {
              origSet(action, handler);
            } catch {
              // Ignore unsupported actions.
            }
          }) as typeof navigator.mediaSession.setActionHandler;
        }
        (window as typeof window & { __msHandlers?: Map<string, () => void> }).__msHandlers = mediaSessionHandlers;

        let blockFirstUnmuted = true;
        const origPlay = HTMLMediaElement.prototype.play;
        HTMLMediaElement.prototype.play = function patchedPlay(this: HTMLMediaElement) {
          if (this.id === 'native-audio' && !this.muted && this.src.includes('/api/media/stream') && blockFirstUnmuted) {
            blockFirstUnmuted = false;
            return Promise.reject(new DOMException('Autoplay blocked', 'NotAllowedError'));
          }
          return origPlay.call(this);
        };
      });

      const code = await startRoom(host.page, 'AudibleHost');
      await addLink(host.page, VIDEO_A);
      await addLink(host.page, VIDEO_B);
      await expect(host.page.locator('#now-title')).toHaveText(VIDEO_A_TITLE);

      // 1. Host starts native <audio> unmuted right away (no pre-emptive mute!).
      await host.page.waitForFunction(() => {
        const audio = document.getElementById('native-audio') as HTMLAudioElement | null;
        return Boolean(audio && audio.readyState >= 1 && !audio.muted && !audio.paused);
      }, { timeout: 10_000 });

      // Reloading the host room (zero click on the new document!) must STILL attempt
      // unmuted playback instead of pre-emptively muting.
      await host.page.reload();
      await expect(host.page.locator('#conn')).toContainText('Live');
      await host.page.waitForFunction(() => {
        const audio = document.getElementById('native-audio') as HTMLAudioElement | null;
        return Boolean(audio && audio.readyState >= 1 && !audio.muted);
      }, { timeout: 10_000 });

      // 2. Guest hits NotAllowedError on unmuted play -> auto-mutes -> enters mini-mode ->
      //    #mini-sound-btn is visible & clickable even though #player-card is inert!
      await joinRoom(guest.page, code, 'AutoMuteGuest');
      await guest.page.waitForFunction(() => {
        const audio = document.getElementById('native-audio') as HTMLAudioElement | null;
        return Boolean(audio && audio.readyState >= 1 && audio.muted);
      }, { timeout: 10_000 });
      await expect(guest.page.locator('#sound-btn')).toBeVisible();

      await guest.page.locator('#mini-btn').click();
      // Clicking #mini-btn itself counts as a global user gesture -> auto-unmutes immediately!
      await guest.page.waitForFunction(() => {
        const audio = document.getElementById('native-audio') as HTMLAudioElement | null;
        return Boolean(audio && !audio.muted);
      }, { timeout: 5000 });
      await expect(guest.page.locator('#mini-sound-btn')).toBeHidden();

      // Explicit mute in mini-mode reveals #mini-sound-btn while #player-card stays inert.
      await guest.page.locator('#mini-mute-btn').click();
      await expect(guest.page.locator('#mini-sound-btn')).toBeVisible();
      expect(await guest.page.evaluate(() => Boolean(document.getElementById('player-card')?.inert))).toBe(true);

      // Clicking #mini-sound-btn unmutes cleanly.
      await guest.page.locator('#mini-sound-btn').click();
      await expect(guest.page.locator('#mini-sound-btn')).toBeHidden();
      await guest.page.waitForFunction(() => {
        const audio = document.getElementById('native-audio') as HTMLAudioElement | null;
        return Boolean(audio && !audio.muted);
      }, { timeout: 5000 });

      // 3. Guest MediaSession pause must NOT set userExplicitMute, so MediaSession play
      //    resumes audibly (and advancing to the next track stays unmuted).
      await guest.page.evaluate(() => {
        const handlers = (window as typeof window & { __msHandlers?: Map<string, () => void> }).__msHandlers;
        handlers?.get('pause')?.();
      });
      await guest.page.waitForFunction(() => {
        const audio = document.getElementById('native-audio') as HTMLAudioElement | null;
        return Boolean(audio && audio.paused && !audio.muted);
      }, { timeout: 5000 });

      await guest.page.evaluate(() => {
        const handlers = (window as typeof window & { __msHandlers?: Map<string, () => void> }).__msHandlers;
        handlers?.get('play')?.();
      });
      await guest.page.waitForFunction(() => {
        const audio = document.getElementById('native-audio') as HTMLAudioElement | null;
        return Boolean(audio && !audio.paused && !audio.muted);
      }, { timeout: 5000 });

      expect(errors).toEqual([]);
    } finally {
      await closeSession(host.context);
      await closeSession(guest.context);
    }
  });

  test('preserves warm iframes across mixed queues, guards YouTube switch/errors/buffering, and advances hidden SoundCloud Go+ 30s previews', async ({
    browser,
  }) => {
    const host = await newSession(browser);
    const errors: string[] = [];
    host.page.on('pageerror', (e) => errors.push(e.message));

    try {
      await host.page.route('**/r/*', async (route) => {
        const response = await route.fetch();
        const ct = response.headers()['content-type'] || '';
        if (!ct.includes('text/html')) {
          await route.fulfill({ response });
          return;
        }
        const body = (await response.text()).replace(/window\.__JUKEBOX_TEST__=true;/g, '');
        await route.fulfill({ response, body });
      });

      // DRM-only SoundCloud for SC tracks; native proxy for VIDEO_A & YT_FALLBACK; iframe for VIDEO_B, YT_C & YT_D.
      const YT_C = 'https://www.youtube.com/watch?v=ytpl0000001';
      const YT_D = 'https://www.youtube.com/watch?v=ytpl0000002';
      const YT_FALLBACK = 'https://www.youtube.com/watch?v=ytpl0000003';
      await host.page.route('**/api/media/resolve*', async (route) => {
        const url = new URL(route.request().url());
        const provider = url.searchParams.get('provider') || '';
        const id = url.searchParams.get('id') || '';
        if (provider === 'soundcloud') {
          await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({ ok: false, fallback: 'iframe', reason: 'no-transcoding' }),
          });
          return;
        }
        if (provider === 'youtube' && (id === 'dQw4w9WgXcQ' || id === 'ytpl0000001' || id === 'ytpl0000002')) {
          await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({ ok: false, fallback: 'iframe', reason: 'live' }),
          });
          return;
        }
        await route.continue();
      });

      await host.page.route('https://w.soundcloud.com/player/**', async (route) => {
        await route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><html><body></body></html>' });
      });

      await host.page.addInitScript(() => {
        let forcedHidden = false;
        Object.defineProperty(document, 'hidden', { configurable: true, get: () => forcedHidden });
        (window as typeof window & { __setHidden?: (v: boolean) => void }).__setHidden = (v: boolean) => {
          forcedHidden = v;
          document.dispatchEvent(new Event('visibilitychange'));
        };

        // Stub SoundCloud Widget supporting Go+ SNIP preview + pre-finish rewind seek.
        type ScFn = (payload?: unknown) => void;
        const scWidgets: Array<Record<string, unknown>> = [];
        const Events = {
          READY: 'ready',
          PLAY: 'play',
          PAUSE: 'pause',
          PLAY_PROGRESS: 'playProgress',
          SEEK: 'seek',
          FINISH: 'finish',
          ERROR: 'error',
        };
        const Widget = (iframe: HTMLIFrameElement) => {
          const handlers = new Map<string, ScFn[]>();
          const emit = (ev: string, payload?: unknown) => {
            for (const fn of handlers.get(ev) || []) fn(payload);
          };
          const inst = {
            iframe,
            loadCalls: [] as string[],
            volumes: [] as number[],
            paused: true,
            position: 0,
            duration: 180_000,
            policy: 'ALLOW',
            bind(ev: string, fn: ScFn) {
              const list = handlers.get(ev) || [];
              list.push(fn);
              handlers.set(ev, list);
            },
            load(url: string, opts?: { callback?: () => void }) {
              this.loadCalls.push(url);
              this.paused = true;
              this.position = 0;
              this.policy = url.includes('100002') ? 'SNIP' : 'ALLOW';
              this.duration = 180_000;
              setTimeout(() => opts?.callback?.(), 10);
            },
            play() {
              this.paused = false;
              emit(Events.PLAY, { currentPosition: this.position, relativePosition: 0 });
              setTimeout(() => {
                if (this.paused) return;
                this.position = 3000;
                emit(Events.PLAY_PROGRESS, { currentPosition: 3000, relativePosition: 3000 / this.duration });
              }, 15);
            },
            pause() {
              this.paused = true;
              emit(Events.PAUSE, { currentPosition: this.position, relativePosition: this.position / this.duration });
            },
            seekTo(ms: number) {
              this.position = ms;
              emit(Events.SEEK, { currentPosition: ms, relativePosition: ms / this.duration });
            },
            setVolume(vol: number) {
              this.volumes.push(vol);
            },
            getDuration(cb: (ms: number) => void) {
              setTimeout(() => cb(this.duration), 5);
            },
            getCurrentSound(cb: (s: { policy: string; duration: number; full_duration: number }) => void) {
              setTimeout(() => cb({
                policy: this.policy,
                duration: this.policy === 'SNIP' ? 30_000 : this.duration,
                full_duration: this.duration,
              }), 5);
            },
            getPosition(cb: (ms: number) => void) {
              const p = this.position;
              setTimeout(() => cb(p), 5);
            },
            __finishNormal() {
              this.position = this.duration;
              this.paused = true;
              emit(Events.PAUSE, { currentPosition: this.duration, relativePosition: 1 });
              // Pre-finish rewind SEEK(0) before FINISH must NOT pause the room!
              this.position = 0;
              emit(Events.SEEK, { currentPosition: 0, relativePosition: 0 });
              setTimeout(() => {
                emit(Events.FINISH, { currentPosition: this.duration, relativePosition: 1 });
              }, 20);
            },
            __finishGoPlusPreview30s() {
              this.position = 30_000;
              this.paused = true;
              emit(Events.PLAY_PROGRESS, { currentPosition: 30_000, relativePosition: 1 });
              emit(Events.PAUSE, { currentPosition: 30_000, relativePosition: 1 });
              emit(Events.FINISH, { currentPosition: 30_000, relativePosition: 1 });
            },
          };
          scWidgets.push(inst);
          setTimeout(() => emit(Events.READY), 10);
          return inst;
        };
        (Widget as unknown as { Events: typeof Events }).Events = Events;
        (window as unknown as { SC: { Widget: typeof Widget }; __scWidgets: unknown[] }).SC = { Widget };
        (window as unknown as { __scWidgets: unknown[] }).__scWidgets = scWidgets;

        // Stub YouTube IFrame API to verify mute:0, stale video_id filtering on reuse, and pre-ready errors.
        const ytPlayers: Array<Record<string, unknown>> = [];
        class FakeYTPlayer {
          iframe: HTMLIFrameElement;
          playerVars: Record<string, unknown>;
          events: Record<string, (ev?: unknown) => void>;
          videoId: string;
          state = -1;
          muted: boolean;
          loadCalls: string[] = [];
          muteCalls = 0;
          currentTime = 0;
          duration = 120;

          constructor(mountId: string, opts: { videoId: string; playerVars: Record<string, unknown>; events: Record<string, (ev?: unknown) => void> }) {
            this.videoId = opts.videoId;
            this.playerVars = opts.playerVars;
            this.events = opts.events;
            this.muted = opts.playerVars.mute === 1;
            const mount = document.getElementById(mountId);
            this.iframe = document.createElement('iframe');
            mount?.replaceWith(this.iframe);
            ytPlayers.push(this as unknown as Record<string, unknown>);
            if (opts.videoId === 'ytpl0000002') {
              // Emit pre-ready permanent error 100 BEFORE onReady ever fires!
              setTimeout(() => this.events.onError?.({ data: 100 }), 15);
            } else {
              setTimeout(() => this.events.onReady?.(), 15);
            }
          }
          getVideoData() {
            return { video_id: this.videoId, isLive: false };
          }
          getPlayerState() {
            return this.state;
          }
          getCurrentTime() {
            return this.currentTime;
          }
          getDuration() {
            return this.duration;
          }
          isMuted() {
            return this.muted;
          }
          mute() {
            this.muted = true;
            this.muteCalls += 1;
          }
          unMute() {
            this.muted = false;
          }
          setVolume() {}
          seekTo(t: number) {
            this.currentTime = t;
          }
          playVideo() {
            this.state = 1;
            this.events.onStateChange?.({ data: 1 });
          }
          pauseVideo() {
            this.state = 2;
            this.events.onStateChange?.({ data: 2 });
          }
          loadVideoById(arg: { videoId: string }) {
            const oldId = this.videoId;
            this.loadCalls.push(arg.videoId);
            // Fire stale Track 1 PAUSED(2) & ENDED(0) BEFORE switching videoId!
            this.state = 2;
            this.events.onStateChange?.({ data: 2 });
            this.state = 0;
            this.events.onStateChange?.({ data: 0 });
            setTimeout(() => {
              if (oldId === this.videoId) {
                this.videoId = arg.videoId;
                this.currentTime = 0;
                // Stay in BUFFERING(3) past the 1500ms autoplay nudge window so M3's
                // buffering-safe nudge check is proven not to mute an unmuted track.
                this.state = 3;
                this.events.onStateChange?.({ data: 3 });
                setTimeout(() => {
                  if (this.videoId === arg.videoId) {
                    this.state = 1;
                    this.events.onStateChange?.({ data: 1 });
                  }
                }, 1700);
              }
            }, 25);
          }
          cueVideoById(arg: { videoId: string }) {
            this.videoId = arg.videoId;
            this.state = 5;
          }
          destroy() {
            this.iframe.remove();
          }
        }
        (window as unknown as { YT: { Player: typeof FakeYTPlayer }; __ytPlayers: unknown[] }).YT = { Player: FakeYTPlayer };
        (window as unknown as { __ytPlayers: unknown[] }).__ytPlayers = ytPlayers;
      });

      await startRoom(host.page, 'MixedHost');
      // Mixed queue: DRM SC 1 -> Native YT (VIDEO_A) -> DRM SC 2 (Go+ 30s preview) -> YT iframe 1 -> YT iframe 2
      await addLink(host.page, 'https://soundcloud.com/forss/flickermood');
      await addLink(host.page, VIDEO_A);
      await addLink(host.page, 'https://soundcloud.com/forss/soulhack');
      await addLink(host.page, VIDEO_B);
      await addLink(host.page, YT_C);

      await expect(host.page.locator('#now-title')).toHaveText('Flickermood');
      await host.page.waitForFunction(() => {
        const list = (window as unknown as { __scWidgets?: Array<{ position: number; volumes: number[] }> }).__scWidgets;
        return Boolean(list && list.length === 1 && list[0].position >= 2500);
      }, { timeout: 10_000 });

      // SoundCloud starts unmuted (volume 100, never 0 before play!).
      const scInitialVols = await host.page.evaluate(
        () => (window as unknown as { __scWidgets: Array<{ volumes: number[] }> }).__scWidgets[0].volumes,
      );
      expect(scInitialVols[0]).toBe(100);

      // 1. DRM SC 1 finishes (with pre-finish rewind SEEK(0)) -> transitions to Native YT (VIDEO_A)
      //    while KEEPING the warm SoundCloud iframe parked because DRM SC 2 is queued!
      await host.page.evaluate(() => {
        (window as unknown as { __scWidgets: Array<{ __finishNormal: () => void }> }).__scWidgets[0].__finishNormal();
      });
      await expect(host.page.locator('#now-title')).toHaveText(VIDEO_A_TITLE, { timeout: 10_000 });
      await host.page.waitForFunction(() => {
        const audio = document.getElementById('native-audio') as HTMLAudioElement | null;
        return Boolean(
          audio
          && audio.readyState >= 1
          && document.querySelectorAll('#soundcloud-host iframe').length === 1,
        );
      }, { timeout: 10_000 });

      // 2. Hide tab (document.hidden = true) and finish Native YT -> DRM SC 2 MUST reuse the
      //    SAME warm SoundCloud iframe (widgetCount === 1, sameIframe === true)!
      await host.page.evaluate(() => {
        (window as typeof window & { __setHidden?: (v: boolean) => void }).__setHidden?.(true);
        const audio = document.getElementById('native-audio') as HTMLAudioElement;
        audio.currentTime = Math.max(0, audio.duration - 0.05);
        audio.dispatchEvent(new Event('play'));
        audio.dispatchEvent(new Event('ended'));
      });
      await expect(host.page.locator('#now-title')).toHaveText('Soulhack', { timeout: 10_000 });
      await host.page.waitForFunction(() => {
        const list = (window as unknown as { __scWidgets?: Array<{ loadCalls: string[]; position: number }> }).__scWidgets;
        return Boolean(list && list.length === 1 && list[0].loadCalls.length === 1 && list[0].position >= 2500);
      }, { timeout: 10_000 });

      // 3. While STILL hidden, DRM SC 2 (Go+ SNIP 30s preview) ends at 30s -> advances cleanly to YT iframe 1!
      await host.page.evaluate(() => {
        (window as unknown as { __scWidgets: Array<{ __finishGoPlusPreview30s: () => void }> }).__scWidgets[0].__finishGoPlusPreview30s();
      });
      await expect(host.page.locator('#now-title')).toHaveText(VIDEO_B_TITLE, { timeout: 10_000 });
      await host.page.waitForFunction(() => {
        const list = (window as unknown as { __ytPlayers?: Array<{ state: number; videoId: string }> }).__ytPlayers;
        return Boolean(list && list.length === 1 && list[0].videoId === 'dQw4w9WgXcQ' && list[0].state === 1);
      }, { timeout: 10_000 });

      // YouTube iframe was constructed with mute: 0 and stayed unmuted (M3)!
      const yt1Meta = await host.page.evaluate(() => {
        const p = (window as unknown as { __ytPlayers: Array<{ playerVars: { mute: number }; muted: boolean; muteCalls: number }> }).__ytPlayers[0];
        return { initMute: p.playerVars.mute, muted: p.muted, muteCalls: p.muteCalls };
      });
      expect(yt1Meta.initMute).toBe(0);
      expect(yt1Meta.muted).toBe(false);
      expect(yt1Meta.muteCalls).toBe(0);

      // 4. Advance YT iframe 1 -> YT iframe 2: reuses warm YT player, ignores stale Track 1
      //    PAUSED(2) & ENDED(0) during loadVideoById() (P2), AND does not mute during 1.7s BUFFERING (M3)!
      await host.page.evaluate(() => {
        (window as typeof window & { __setHidden?: (v: boolean) => void }).__setHidden?.(false);
        const p = (window as unknown as { __ytPlayers: Array<{ currentTime: number; duration: number; state: number; events: { onStateChange: (e: { data: number }) => void } }> }).__ytPlayers[0];
        p.currentTime = p.duration;
        p.state = 0;
        p.events.onStateChange({ data: 0 });
      });
      await host.page.waitForFunction(() => {
        const list = (window as unknown as { __ytPlayers?: Array<{ videoId: string; state: number; loadCalls: string[] }> }).__ytPlayers;
        return Boolean(list && list.length === 1 && list[0].videoId === 'ytpl0000001' && list[0].state === 1);
      }, { timeout: 10_000 });
      const yt2State = await host.page.evaluate(() => {
        const media = (window as unknown as { JukeboxMedia: { getState: () => { playing: boolean; sourceId: string } } }).JukeboxMedia.getState();
        const p = (window as unknown as { __ytPlayers: Array<{ muted: boolean; muteCalls: number }> }).__ytPlayers[0];
        return { ...media, muted: p.muted, muteCalls: p.muteCalls };
      });
      expect(yt2State.sourceId).toBe('ytpl0000001');
      expect(yt2State.playing).toBe(true);
      expect(yt2State.muted).toBe(false);
      expect(yt2State.muteCalls).toBe(0);

      // 5. Return to a native track with no YouTube tracks left -> tears down warm YT iframe,
      //    then advance to a cold YouTube track that emits permanent error 100 BEFORE onReady ->
      //    pre-ready onError is NOT dropped and auto-skips cleanly to Starlight Exit (P14)!
      await addLink(host.page, VIDEO_A);
      await host.page.locator('#skip-btn').click();
      await expect(host.page.locator('#now-title')).toHaveText(VIDEO_A_TITLE, { timeout: 10_000 });
      await host.page.waitForFunction(
        () => document.querySelectorAll('#youtube-player iframe').length === 0,
        { timeout: 10_000 },
      );

      await addLink(host.page, YT_D);
      await addLink(host.page, YT_FALLBACK);
      // Allow the 4s post-visibility grace window from step 4 to elapse so permanent
      // YouTube error 100 is evaluated in a steady foreground state.
      await host.page.waitForTimeout(2600);
      await host.page.locator('#skip-btn').click();
      await expect(host.page.locator('#now-title')).toHaveText('Starlight Exit', { timeout: 10_000 });
      await host.page.waitForFunction(() => {
        const audio = document.getElementById('native-audio') as HTMLAudioElement | null;
        return Boolean(audio && audio.readyState >= 1 && audio.src.includes('ytpl0000003'));
      }, { timeout: 10_000 });

      expect(errors).toEqual([]);
    } finally {
      await closeSession(host.context);
    }
  });

  test('protects background playback from OS hidden pauses, PiP dismiss, guest ended-replay, and recovers on online event', async ({
    browser,
  }) => {
    const host = await newSession(browser);
    const guest = await newSession(browser);
    const errors: string[] = [];
    host.page.on('pageerror', (e) => errors.push(`host: ${e.message}`));
    guest.page.on('pageerror', (e) => errors.push(`guest: ${e.message}`));

    const stripTestMode = async (page: Page) => {
      await page.route('**/r/*', async (route) => {
        const response = await route.fetch();
        const ct = response.headers()['content-type'] || '';
        if (!ct.includes('text/html')) {
          await route.fulfill({ response });
          return;
        }
        const body = (await response.text()).replace(/window\.__JUKEBOX_TEST__=true;/g, '');
        await route.fulfill({ response, body });
      });
    };

    try {
      await stripTestMode(host.page);
      await stripTestMode(guest.page);

      let failHostResolve = false;
      await host.page.route('**/api/media/resolve*', async (route) => {
        if (failHostResolve) {
          await route.fulfill({
            status: 502,
            contentType: 'application/json',
            body: JSON.stringify({ ok: false, fallback: 'iframe' }),
          });
          return;
        }
        await route.continue();
      });

      await host.page.addInitScript(() => {
        let forcedHidden = false;
        Object.defineProperty(document, 'hidden', { configurable: true, get: () => forcedHidden });
        (window as typeof window & { __setHidden?: (v: boolean) => void }).__setHidden = (v: boolean) => {
          forcedHidden = v;
          document.dispatchEvent(new Event('visibilitychange'));
        };
      });

      const code = await startRoom(host.page, 'BgHost');
      await joinRoom(guest.page, code, 'BgGuest');
      await addLink(host.page, VIDEO_A);

      await host.page.waitForFunction(() => {
        const audio = document.getElementById('native-audio') as HTMLAudioElement | null;
        return Boolean(audio && audio.readyState >= 1 && !audio.paused);
      }, { timeout: 10_000 });
      await guest.page.waitForFunction(() => {
        const audio = document.getElementById('native-audio') as HTMLAudioElement | null;
        return Boolean(audio && audio.readyState >= 1 && !audio.paused);
      }, { timeout: 10_000 });

      // Keep the 4s fixture WAV from hitting natural end while steps 1-3 exercise
      // hidden pause, PiP dismiss, and guest ended-track sync on Track 1.
      await host.page.evaluate(() => {
        const holdTimer = setInterval(() => {
          const audio = document.getElementById('native-audio') as HTMLAudioElement | null;
          if (audio && !audio.paused && audio.currentTime > 2.8) {
            audio.currentTime = 1.5;
          }
        }, 400);
        (window as typeof window & { __holdTimer?: ReturnType<typeof setInterval> }).__holdTimer = holdTimer;
      });

      // 1. Host non-user OS pause while document.hidden === true MUST NOT broadcast pause to guest!
      await host.page.evaluate(() => {
        (window as typeof window & { __setHidden?: (v: boolean) => void }).__setHidden?.(true);
        const audio = document.getElementById('native-audio') as HTMLAudioElement;
        audio.dispatchEvent(new Event('playing'));
        audio.pause();
      });
      await guest.page.waitForTimeout(450);
      const guestStillPlaying = await guest.page.evaluate(() => {
        const state = (window as unknown as { JukeboxMedia: { getState: () => { playing: boolean } } }).JukeboxMedia.getState();
        const audio = document.getElementById('native-audio') as HTMLAudioElement | null;
        return { roomPlaying: state.playing, audioPaused: Boolean(audio?.paused) };
      });
      expect(guestStillPlaying.roomPlaying).toBe(true);
      expect(guestStillPlaying.audioPaused).toBe(false);

      // Returning host to visible resumes host audio automatically (P6).
      await host.page.evaluate(() => {
        (window as typeof window & { __setHidden?: (v: boolean) => void }).__setHidden?.(false);
      });
      await host.page.waitForFunction(() => {
        const audio = document.getElementById('native-audio') as HTMLAudioElement | null;
        return Boolean(audio && !audio.paused);
      }, { timeout: 5000 });

      // 2. Dismissing PiP (video pause immediately followed by leavepictureinpicture) MUST NOT
      //    pause the room!
      await host.page.evaluate(() => {
        const pipVideo = document.getElementById('pip-video') as HTMLVideoElement;
        let inPip: Element | null = pipVideo;
        Object.defineProperty(document, 'pictureInPictureElement', {
          configurable: true,
          get: () => inPip,
        });
        pipVideo.dispatchEvent(new Event('enterpictureinpicture'));
        pipVideo.dispatchEvent(new Event('pause'));
        setTimeout(() => {
          inPip = null;
          pipVideo.dispatchEvent(new Event('leavepictureinpicture'));
        }, 30);
      });
      await host.page.waitForTimeout(300);
      const afterPipDismiss = await host.page.evaluate(() => {
        const audio = document.getElementById('native-audio') as HTMLAudioElement | null;
        const state = (window as unknown as { JukeboxMedia: { getState: () => { playing: boolean } } }).JukeboxMedia.getState();
        return { roomPlaying: state.playing, audioPaused: Boolean(audio?.paused) };
      });
      expect(afterPipDismiss.roomPlaying).toBe(true);
      expect(afterPipDismiss.audioPaused).toBe(false);

      // 3. Guest whose track naturally ended (audio.ended === true) waiting for host advance
      //    must NOT rewind & replay Track 1 on applyRemotePlayback ticks (P7).
      const guestReplayedAfterEnd = await guest.page.evaluate(async () => {
        const audio = document.getElementById('native-audio') as HTMLAudioElement;
        let playCalls = 0;
        const origPlay = audio.play.bind(audio);
        audio.play = () => {
          playCalls += 1;
          return origPlay();
        };
        Object.defineProperty(audio, 'ended', { configurable: true, get: () => true });
        Object.defineProperty(audio, 'paused', { configurable: true, get: () => true });
        await new Promise((r) => setTimeout(r, 3800));
        delete (audio as unknown as Record<string, unknown>).ended;
        delete (audio as unknown as Record<string, unknown>).paused;
        audio.play = origPlay;
        return playCalls;
      });
      expect(guestReplayedAfterEnd).toBe(0);
      await expect(host.page.locator('#now-title')).toHaveText(VIDEO_A_TITLE);

      // 4. Queued track end keeps navigator.mediaSession.playbackState === 'playing' (P5),
      //    and hidden resolve outage recovers automatically on window 'online' WITHOUT unlocking (P3+P8)!
      failHostResolve = true;
      await addLink(host.page, VIDEO_B);
      const msStateOnEnd = await host.page.evaluate(() => {
        const win = window as typeof window & {
          __holdTimer?: ReturnType<typeof setInterval>;
          __setHidden?: (v: boolean) => void;
        };
        if (win.__holdTimer) {
          clearInterval(win.__holdTimer);
          win.__holdTimer = undefined;
        }
        win.__setHidden?.(true);
        const audio = document.getElementById('native-audio') as HTMLAudioElement;
        audio.currentTime = Math.max(0, audio.duration - 0.05);
        audio.dispatchEvent(new Event('playing'));
        audio.dispatchEvent(new Event('ended'));
        return navigator.mediaSession?.playbackState || 'playing';
      });
      expect(msStateOnEnd).toBe('playing');
      await expect(host.page.locator('#now-title')).toHaveText(VIDEO_B_TITLE, { timeout: 10_000 });
      // Wait for initial hidden backoff retries to park during the outage.
      await host.page.waitForTimeout(3400);
      const parkedSrc = await host.page.evaluate(
        () => (document.getElementById('native-audio') as HTMLAudioElement | null)?.src || '',
      );
      expect(parkedSrc).not.toContain('dQw4w9WgXcQ');

      // Network comes back online while STILL hidden -> recovers Track B immediately!
      failHostResolve = false;
      await host.page.evaluate(() => {
        window.dispatchEvent(new Event('online'));
      });
      await host.page.waitForFunction(() => {
        const audio = document.getElementById('native-audio') as HTMLAudioElement | null;
        return Boolean(document.hidden && audio && audio.readyState >= 1 && audio.src.includes('dQw4w9WgXcQ'));
      }, { timeout: 10_000 });

      expect(errors).toEqual([]);
    } finally {
      await closeSession(host.context);
      await closeSession(guest.context);
    }
  });

  test('silences parked SoundCloud ghost plays, keeps YouTube nudge unmutable across tracks, preserves playing YT across hidden pause resume, and guards guest online/post-unlock/video-click paths', async ({
    browser,
  }) => {
    const host = await newSession(browser);
    const guest = await newSession(browser);
    const errors: string[] = [];
    host.page.on('pageerror', (e) => errors.push(`host: ${e.message}`));
    guest.page.on('pageerror', (e) => errors.push(`guest: ${e.message}`));

    const stripTestMode = async (page: Page) => {
      await page.route('**/r/*', async (route) => {
        const response = await route.fetch();
        const ct = response.headers()['content-type'] || '';
        if (!ct.includes('text/html')) {
          await route.fulfill({ response });
          return;
        }
        const body = (await response.text()).replace(/window\.__JUKEBOX_TEST__=true;/g, '');
        await route.fulfill({ response, body });
      });
    };

    try {
      await stripTestMode(host.page);
      await stripTestMode(guest.page);

      await host.page.route('**/api/media/resolve*', async (route) => {
        const url = new URL(route.request().url());
        const provider = url.searchParams.get('provider') || '';
        const id = url.searchParams.get('id') || '';
        if (provider === 'soundcloud') {
          await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({ ok: false, fallback: 'iframe', reason: 'no-transcoding' }),
          });
          return;
        }
        if (provider === 'youtube' && id === 'dQw4w9WgXcQ') {
          await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({ ok: false, fallback: 'iframe', reason: 'live' }),
          });
          return;
        }
        await route.continue();
      });

      await host.page.route('https://w.soundcloud.com/player/**', async (route) => {
        await route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><html><body></body></html>' });
      });

      await host.page.addInitScript(() => {
        let forcedHidden = false;
        Object.defineProperty(document, 'hidden', { configurable: true, get: () => forcedHidden });
        (window as typeof window & { __setHidden?: (v: boolean) => void }).__setHidden = (v: boolean) => {
          forcedHidden = v;
          document.dispatchEvent(new Event('visibilitychange'));
        };

        let blockNextNativeUnmuted = false;
        (window as typeof window & { __blockNextNativeUnmuted?: () => void }).__blockNextNativeUnmuted = () => {
          blockNextNativeUnmuted = true;
        };
        const origPlay = HTMLMediaElement.prototype.play;
        HTMLMediaElement.prototype.play = function patchedPlay(this: HTMLMediaElement) {
          if (this.id === 'native-audio' && !this.muted && this.src.includes('/api/media/stream') && blockNextNativeUnmuted) {
            blockNextNativeUnmuted = false;
            return Promise.reject(new DOMException('Autoplay blocked', 'NotAllowedError'));
          }
          return origPlay.call(this);
        };

        // Stub SoundCloud Widget that can emit a ghost PLAY while parked.
        type ScFn = (payload?: unknown) => void;
        const scWidgets: Array<Record<string, unknown>> = [];
        const Events = {
          READY: 'ready',
          PLAY: 'play',
          PAUSE: 'pause',
          PLAY_PROGRESS: 'playProgress',
          SEEK: 'seek',
          FINISH: 'finish',
          ERROR: 'error',
        };
        const Widget = (iframe: HTMLIFrameElement) => {
          const handlers = new Map<string, ScFn[]>();
          const emit = (ev: string, payload?: unknown) => {
            for (const fn of handlers.get(ev) || []) fn(payload);
          };
          const inst = {
            iframe,
            paused: true,
            pauseCalls: 0,
            position: 0,
            duration: 180_000,
            bind(ev: string, fn: ScFn) {
              const list = handlers.get(ev) || [];
              list.push(fn);
              handlers.set(ev, list);
            },
            load(_url: string, opts?: { callback?: () => void }) {
              this.paused = true;
              this.position = 0;
              setTimeout(() => opts?.callback?.(), 10);
            },
            play() {
              this.paused = false;
              emit(Events.PLAY, { currentPosition: this.position, relativePosition: 0 });
              setTimeout(() => {
                if (this.paused) return;
                this.position = 3000;
                emit(Events.PLAY_PROGRESS, { currentPosition: 3000, relativePosition: 3000 / this.duration });
              }, 15);
            },
            pause() {
              this.paused = true;
              this.pauseCalls += 1;
              emit(Events.PAUSE, { currentPosition: this.position, relativePosition: this.position / this.duration });
            },
            seekTo(ms: number) {
              this.position = ms;
            },
            setVolume() {},
            getDuration(cb: (ms: number) => void) {
              setTimeout(() => cb(this.duration), 5);
            },
            getPosition(cb: (ms: number) => void) {
              setTimeout(() => cb(this.position), 5);
            },
            __emitGhostPlay() {
              this.paused = false;
              emit(Events.PLAY, { currentPosition: 5000, relativePosition: 0.05 });
            },
          };
          scWidgets.push(inst);
          setTimeout(() => emit(Events.READY), 10);
          return inst;
        };
        (Widget as unknown as { Events: typeof Events }).Events = Events;
        (window as unknown as { SC: { Widget: typeof Widget }; __scWidgets: unknown[] }).SC = { Widget };
        (window as unknown as { __scWidgets: unknown[] }).__scWidgets = scWidgets;

        // Stub YouTube Player that blocks initial unmuted playVideo() so the 1.5s autoplay nudge
        // fires mute() + playVideo() (testing Bug 3), and then resumes on hidden pause (Bug 5).
        const ytPlayers: Array<Record<string, unknown>> = [];
        class FakeYTPlayer {
          iframe: HTMLIFrameElement;
          events: Record<string, (ev?: unknown) => void>;
          videoId: string;
          state = -1;
          muted: boolean;
          destroyCalls = 0;
          playVideoCalls = 0;
          loadVideoByIdCalls = 0;
          playMode: 'normal' | 'slow-resume' | 'stuck' = 'normal';
          refuseInitialUnmuted: boolean;
          currentTime = 0;
          duration = 120;

          constructor(mountId: string, opts: { videoId: string; playerVars: Record<string, unknown>; events: Record<string, (ev?: unknown) => void> }) {
            this.videoId = opts.videoId;
            this.events = opts.events;
            this.muted = opts.playerVars.mute === 1;
            const mount = document.getElementById(mountId);
            this.iframe = document.createElement('iframe');
            mount?.replaceWith(this.iframe);
            ytPlayers.push(this as unknown as Record<string, unknown>);
            // Only the initial player refuses unmuted autoplay (for Step 4);
            // rebuilt players after lock recovery resume unmuted cleanly.
            this.refuseInitialUnmuted = ytPlayers.length === 1;
            setTimeout(() => this.events.onReady?.(), 15);
          }
          getVideoData() {
            return { video_id: this.videoId, isLive: false };
          }
          getPlayerState() {
            return this.state;
          }
          getCurrentTime() {
            return this.currentTime;
          }
          getDuration() {
            return this.duration;
          }
          isMuted() {
            return this.muted;
          }
          mute() {
            this.muted = true;
          }
          unMute() {
            this.muted = false;
          }
          setVolume() {}
          seekTo(t: number) {
            this.currentTime = t;
          }
          playVideo() {
            this.playVideoCalls += 1;
            // Refuse initial unmuted autoplay so scheduleYouTubeAutoplayNudge fires at 1.5s!
            if (this.refuseInitialUnmuted && !this.muted && this.state === -1) {
              this.state = 5;
              return;
            }
            if (this.playMode === 'stuck') {
              return;
            }
            if (this.playMode === 'slow-resume') {
              this.playMode = 'normal';
              setTimeout(() => {
                this.state = 3;
                this.events.onStateChange?.({ data: 3 });
              }, 500);
              setTimeout(() => {
                this.state = 1;
                this.events.onStateChange?.({ data: 1 });
              }, 750);
              return;
            }
            this.state = 1;
            this.events.onStateChange?.({ data: 1 });
          }
          pauseVideo() {
            this.state = 2;
            this.events.onStateChange?.({ data: 2 });
          }
          loadVideoById(arg: { videoId: string }) {
            this.loadVideoByIdCalls += 1;
            this.videoId = arg.videoId;
            this.state = 1;
            this.events.onStateChange?.({ data: 1 });
          }
          cueVideoById(arg: { videoId: string }) {
            this.videoId = arg.videoId;
            this.state = 5;
          }
          destroy() {
            this.destroyCalls += 1;
            this.iframe.remove();
          }
          __emitHiddenPause() {
            this.state = 2;
            this.events.onStateChange?.({ data: 2 });
          }
          __emitPostUnlockPause(mode: 'slow-resume' | 'stuck') {
            this.playMode = mode;
            this.state = 2;
            this.events.onStateChange?.({ data: 2 });
          }
        }
        (window as unknown as { YT: { Player: typeof FakeYTPlayer }; __ytPlayers: unknown[] }).YT = { Player: FakeYTPlayer };
        (window as unknown as { __ytPlayers: unknown[] }).__ytPlayers = ytPlayers;
      });

      await guest.page.addInitScript(() => {
        let forcedHidden = false;
        Object.defineProperty(document, 'hidden', { configurable: true, get: () => forcedHidden });
        (window as typeof window & { __setHidden?: (v: boolean) => void }).__setHidden = (v: boolean) => {
          forcedHidden = v;
          document.dispatchEvent(new Event('visibilitychange'));
        };
      });

      const code = await startRoom(host.page, 'AuditHost');
      // Queue: DRM SC 1 -> Native YT (VIDEO_A) -> DRM SC 2 (keeps SC parked during VIDEO_A!) -> YT iframe (VIDEO_B) -> Native YT (ytpl0000003)
      await addLink(host.page, 'https://soundcloud.com/forss/flickermood');
      await addLink(host.page, VIDEO_A);
      await addLink(host.page, 'https://soundcloud.com/forss/soulhack');
      await addLink(host.page, VIDEO_B);
      await addLink(host.page, 'https://www.youtube.com/watch?v=ytpl0000003');

      await expect(host.page.locator('#now-title')).toHaveText('Flickermood');
      await host.page.waitForFunction(() => {
        const list = (window as unknown as { __scWidgets?: Array<{ position: number }> }).__scWidgets;
        return Boolean(list && list.length === 1 && list[0].position >= 2500);
      }, { timeout: 10_000 });

      // Skip to VIDEO_A (native) -> SC iframe stays parked because Soulhack is queued.
      await host.page.locator('#skip-btn').click();
      await expect(host.page.locator('#now-title')).toHaveText(VIDEO_A_TITLE, { timeout: 10_000 });
      await host.page.waitForFunction(() => {
        const audio = document.getElementById('native-audio') as HTMLAudioElement | null;
        return Boolean(audio && audio.readyState >= 1 && !audio.paused);
      }, { timeout: 10_000 });

      // 1. Parked SoundCloud widget emits a ghost PLAY -> MUST immediately be paused (Bug 4)!
      const ghostSilenced = await host.page.evaluate(() => {
        const w = (window as unknown as {
          __scWidgets: Array<{ paused: boolean; pauseCalls: number; __emitGhostPlay: () => void }>;
        }).__scWidgets[0];
        const before = w.pauseCalls;
        w.__emitGhostPlay();
        return { paused: w.paused, delta: w.pauseCalls - before };
      });
      expect(ghostSilenced.paused).toBe(true);
      expect(ghostSilenced.delta).toBeGreaterThanOrEqual(1);

      // Join guest on Native VIDEO_A to test Bug 6 (guest 'online' while ended) and Bug 8 (post-unlock pause).
      await joinRoom(guest.page, code, 'AuditGuest');
      await guest.page.waitForFunction(() => {
        const audio = document.getElementById('native-audio') as HTMLAudioElement | null;
        return Boolean(audio && audio.readyState >= 1 && !audio.paused);
      }, { timeout: 10_000 });

      // Keep VIDEO_A from naturally ending on host while testing guest paths.
      await host.page.evaluate(() => {
        const t = setInterval(() => {
          const audio = document.getElementById('native-audio') as HTMLAudioElement | null;
          if (audio && !audio.paused && audio.currentTime > 2.6) audio.currentTime = 1.2;
        }, 350);
        (window as typeof window & { __holdTimer?: ReturnType<typeof setInterval> }).__holdTimer = t;
      });

      // 2. Guest 'online' event while audio.ended === true MUST NOT call audio.play() (Bug 6)!
      const guestOnlinePlayCalls = await guest.page.evaluate(() => {
        const audio = document.getElementById('native-audio') as HTMLAudioElement;
        let calls = 0;
        const origPlay = audio.play.bind(audio);
        audio.play = () => {
          calls += 1;
          return origPlay();
        };
        Object.defineProperty(audio, 'ended', { configurable: true, get: () => true });
        Object.defineProperty(audio, 'paused', { configurable: true, get: () => true });
        window.dispatchEvent(new Event('online'));
        delete (audio as unknown as Record<string, unknown>).ended;
        delete (audio as unknown as Record<string, unknown>).paused;
        audio.play = origPlay;
        return calls;
      });
      expect(guestOnlinePlayCalls).toBe(0);

      // 3. Guest queued OS pause right after unlock (isRecentlyHidden) MUST NOT lock guestLocalPause = true (Bug 8)!
      await guest.page.evaluate(() => {
        const win = window as typeof window & { __setHidden?: (v: boolean) => void };
        win.__setHidden?.(true);
        win.__setHidden?.(false);
        const audio = document.getElementById('native-audio') as HTMLAudioElement;
        audio.pause();
      });
      // Next periodic sync (<= 4s) must automatically resume the guest instead of staying locally paused!
      await guest.page.waitForFunction(() => {
        const audio = document.getElementById('native-audio') as HTMLAudioElement | null;
        return Boolean(audio && !audio.paused);
      }, { timeout: 6000 });

      // 4. Advance to YouTube iframe (VIDEO_B) where unmuted playVideo is refused ->
      //    1.5s nudge auto-mutes -> updatePlayerChrome MUST NOT misclassify as userExplicitMute (Bug 3)!
      await host.page.evaluate(() => {
        const win = window as typeof window & { __holdTimer?: ReturnType<typeof setInterval> };
        if (win.__holdTimer) clearInterval(win.__holdTimer);
      });
      await host.page.locator('#skip-btn').click(); // -> Soulhack
      await expect(host.page.locator('#now-title')).toHaveText('Soulhack', { timeout: 10_000 });
      await host.page.locator('#skip-btn').click(); // -> VIDEO_B (YT iframe)
      await expect(host.page.locator('#now-title')).toHaveText(VIDEO_B_TITLE, { timeout: 10_000 });

      // Wait for 1.5s autoplay nudge to mute and start playing, then wait 600ms past a 500ms chrome poll!
      await host.page.waitForFunction(() => {
        const list = (window as unknown as { __ytPlayers?: Array<{ state: number; muted: boolean }> }).__ytPlayers;
        return Boolean(list && list.length === 1 && list[0].state === 1 && list[0].muted === true);
      }, { timeout: 5000 });
      await host.page.waitForTimeout(700);

      // Global click on non-media UI (room heading) MUST auto-unmute YouTube (fails if misclassified as userExplicitMute)!
      await host.page.locator('#room-name').click();
      await host.page.waitForFunction(() => {
        const list = (window as unknown as { __ytPlayers?: Array<{ muted: boolean }> }).__ytPlayers;
        return Boolean(list && list.length === 1 && list[0].muted === false);
      }, { timeout: 3000 });

      // 5. While hidden on YouTube iframe, OS pause triggers playVideo() which succeeds ->
      //    unlocking later MUST NOT destroy/reload the playing YouTube player (Bug 5)!
      await host.page.evaluate(() => {
        const win = window as typeof window & {
          __setHidden?: (v: boolean) => void;
          __ytPlayers: Array<{ __emitHiddenPause: () => void }>;
        };
        win.__setHidden?.(true);
        win.__ytPlayers[0].__emitHiddenPause();
      });
      await host.page.waitForTimeout(100);
      await host.page.evaluate(() => {
        (window as typeof window & { __setHidden?: (v: boolean) => void }).__setHidden?.(false);
      });
      await host.page.waitForTimeout(300);
      const ytAfterUnlock = await host.page.evaluate(() => {
        const list = (window as unknown as { __ytPlayers: Array<{ state: number; destroyCalls: number }> }).__ytPlayers;
        return { count: list.length, state: list[0].state, destroyCalls: list[0].destroyCalls };
      });
      expect(ytAfterUnlock).toEqual({ count: 1, state: 1, destroyCalls: 0 });

      // 5b. A post-unlock YouTube state=2 triggers playVideo() on unlock even after a prior
      //     hidden pause on the same track; transitioning 2 -> 3 -> 1 in 500-750ms
      //     (>300ms, <1200ms) MUST NOT destroy or rebuild the iframe!
      const playCallsBefore5b = await host.page.evaluate(() => {
        const p = (window as unknown as {
          __ytPlayers: Array<{ playVideoCalls: number; __emitPostUnlockPause: (m: 'slow-resume' | 'stuck') => void }>;
        }).__ytPlayers[0];
        const before = p.playVideoCalls;
        p.__emitPostUnlockPause('slow-resume');
        return before;
      });
      await host.page.waitForTimeout(1350);
      const ytAfterSlowResume = await host.page.evaluate(() => {
        const list = (window as unknown as {
          __ytPlayers: Array<{ state: number; destroyCalls: number; playVideoCalls: number; loadVideoByIdCalls: number }>;
        }).__ytPlayers;
        return {
          count: list.length,
          state: list[0].state,
          destroyCalls: list[0].destroyCalls,
          loadVideoByIdCalls: list[0].loadVideoByIdCalls,
          playVideoCalls: list[0].playVideoCalls,
        };
      });
      expect(ytAfterSlowResume).toEqual({
        count: 1,
        state: 1,
        destroyCalls: 0,
        loadVideoByIdCalls: 0,
        playVideoCalls: playCallsBefore5b + 1,
      });

      // 5c. A genuinely wedged post-unlock YouTube state=2 (playVideo() leaves state=2 past 1200ms)
      //     MUST wait >500ms and then trigger recoverFromIframeLockInterrupt(), tearing down the
      //     wedged iframe and rebuilding a fresh playing player cleanly!
      await host.page.evaluate(() => {
        const win = window as typeof window & {
          __setHidden?: (v: boolean) => void;
          __ytPlayers: Array<{ __emitPostUnlockPause: (m: 'slow-resume' | 'stuck') => void }>;
        };
        win.__setHidden?.(true);
        win.__setHidden?.(false);
        win.__ytPlayers[0].__emitPostUnlockPause('stuck');
      });
      await host.page.waitForTimeout(500);
      const ytMidStuck = await host.page.evaluate(() => {
        const list = (window as unknown as { __ytPlayers: Array<{ state: number; destroyCalls: number }> }).__ytPlayers;
        return { count: list.length, state: list[0].state, destroyCalls: list[0].destroyCalls };
      });
      expect(ytMidStuck).toEqual({ count: 1, state: 2, destroyCalls: 0 });
      await host.page.waitForFunction(() => {
        const list = (window as unknown as { __ytPlayers?: Array<{ state: number; destroyCalls: number; muted: boolean }> }).__ytPlayers;
        return Boolean(list && list.length === 2 && list[0].destroyCalls === 1 && list[1].state === 1 && list[1].muted === false);
      }, { timeout: 4000 });

      // 6. Advancing to the next native track starts UNMUTED (confirms userExplicitMute remained false)!
      await host.page.locator('#skip-btn').click();
      await expect(host.page.locator('#now-title')).toHaveText('Starlight Exit', { timeout: 10_000 });
      await host.page.waitForFunction(() => {
        const audio = document.getElementById('native-audio') as HTMLAudioElement | null;
        return Boolean(audio && audio.readyState >= 1 && !audio.muted && !audio.paused);
      }, { timeout: 10_000 });

      // 7. Host clicking #native-video while autoMuted MUST unmute and keep playing (Bug 7),
      //    never pause the room!
      await addLink(host.page, VIDEO_A);
      await host.page.evaluate(() => {
        (window as typeof window & { __blockNextNativeUnmuted?: () => void }).__blockNextNativeUnmuted?.();
      });
      await host.page.locator('#skip-btn').click();
      await expect(host.page.locator('#now-title')).toHaveText(VIDEO_A_TITLE, { timeout: 10_000 });
      await host.page.waitForFunction(() => {
        const audio = document.getElementById('native-audio') as HTMLAudioElement | null;
        return Boolean(audio && audio.readyState >= 1 && audio.muted && !audio.paused);
      }, { timeout: 10_000 });
      await host.page.evaluate(() => {
        const video = document.getElementById('native-video') as HTMLVideoElement;
        video.hidden = false;
        video.click();
      });
      await host.page.waitForFunction(() => {
        const audio = document.getElementById('native-audio') as HTMLAudioElement | null;
        const state = (window as unknown as { JukeboxMedia: { getState: () => { playing: boolean } } }).JukeboxMedia.getState();
        return Boolean(audio && !audio.muted && !audio.paused && state.playing);
      }, { timeout: 5000 });

      expect(errors).toEqual([]);
    } finally {
      await closeSession(host.context);
      await closeSession(guest.context);
    }
  });

  test('prefers HLS MSE with init+seg0 prefetch over Chromium native HLS and holds #keepalive-audio across locked transitions', async ({
    browser,
  }) => {
    const host = await newSession(browser);
    const errors: string[] = [];
    host.page.on('pageerror', (e) => errors.push(e.message));

    try {
      await host.page.route('**/r/*', async (route) => {
        const response = await route.fetch();
        const ct = response.headers()['content-type'] || '';
        if (!ct.includes('text/html')) {
          await route.fulfill({ response });
          return;
        }
        const body = (await response.text()).replace(/window\.__JUKEBOX_TEST__=true;/g, '');
        await route.fulfill({ response, body });
      });

      const requestedUrls: string[] = [];
      const hlsTokens = new Map<string, string>([
        ['100001', 'aaaaaaaaaaaaaaaaaaaaaaaa'],
        ['100002', 'bbbbbbbbbbbbbbbbbbbbbbbb'],
      ]);

      await host.page.route('**/api/media/resolve*', async (route) => {
        const url = new URL(route.request().url());
        const provider = url.searchParams.get('provider') || '';
        const id = url.searchParams.get('id') || '';
        const tok = provider === 'soundcloud' ? hlsTokens.get(id) : undefined;
        if (tok) {
          await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({
              ok: true,
              provider: 'soundcloud',
              kind: 'hls',
              hlsUrl: `/api/media/hls/${tok}.m3u8`,
              manifestUrl: `/api/media/hls/${tok}.json`,
              audioUrl: null,
              mimeType: 'audio/mp4; codecs="mp4a.40.2"',
              duration: 20,
            }),
          });
          return;
        }
        await route.continue();
      });

      await host.page.route('**/api/media/hls/*', async (route) => {
        const pathname = new URL(route.request().url()).pathname;
        requestedUrls.push(pathname);
        const match = pathname.match(/^\/api\/media\/hls\/([a-f0-9]{24})\.json$/);
        if (match) {
          const tok = match[1];
          await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({
              mimeType: 'audio/mp4; codecs="mp4a.40.2"',
              duration: 20,
              initUrl: `/api/media/segment/${tok}/init`,
              segments: [
                { url: `/api/media/segment/${tok}/0`, start: 0, duration: 10 },
                { url: `/api/media/segment/${tok}/1`, start: 10, duration: 10 },
              ],
            }),
          });
          return;
        }
        await route.fulfill({ status: 418, body: 'unexpected m3u8 fetch' });
      });

      await host.page.route('**/api/media/segment/*/*', async (route) => {
        const pathname = new URL(route.request().url()).pathname;
        requestedUrls.push(pathname);
        const buf = Buffer.alloc(16);
        if (pathname.endsWith('/0')) {
          buf.writeDoubleLE(0, 0);
          buf.writeDoubleLE(10, 8);
        } else if (pathname.endsWith('/1')) {
          buf.writeDoubleLE(10, 0);
          buf.writeDoubleLE(20, 8);
        }
        await route.fulfill({
          status: 200,
          contentType: 'audio/mp4',
          body: buf,
        });
      });

      await host.page.addInitScript(() => {
        let forcedHidden = false;
        Object.defineProperty(document, 'hidden', { configurable: true, get: () => forcedHidden });
        (window as typeof window & { __setHidden?: (v: boolean) => void }).__setHidden = (v: boolean) => {
          forcedHidden = v;
          document.dispatchEvent(new Event('visibilitychange'));
        };

        const mediaSessionHandlers = new Map<string, () => void>();
        if ('mediaSession' in navigator) {
          const origSet = navigator.mediaSession.setActionHandler.bind(navigator.mediaSession);
          navigator.mediaSession.setActionHandler = ((action: MediaSessionAction, handler: MediaSessionActionHandler | null) => {
            if (handler) mediaSessionHandlers.set(action, handler as () => void);
            else mediaSessionHandlers.delete(action);
            try {
              origSet(action, handler);
            } catch {
              // Ignore unsupported actions.
            }
          }) as typeof navigator.mediaSession.setActionHandler;
        }
        (window as typeof window & { __msHandlers?: Map<string, () => void> }).__msHandlers = mediaSessionHandlers;

        // Simulate Chromium Android ENABLE_HLS_DEMUXER where canPlayType reports native HLS support.
        const origCanPlayType = HTMLMediaElement.prototype.canPlayType;
        HTMLMediaElement.prototype.canPlayType = function patchedCanPlayType(this: HTMLMediaElement, type: string) {
          if (type.includes('mpegurl')) return 'maybe';
          return origCanPlayType.call(this, type);
        };

        // Minimal MSE mock for #native-audio only (leaves #keepalive-audio running on real Chromium WAV decoding!).
        type Range = [number, number];
        class FakeMediaSource {
          readyState = 'open';
          duration = 0;
          private listeners = new Map<string, Set<() => void>>();

          static isTypeSupported(mime: string) {
            return mime.includes('audio/mp4') || mime.includes('audio/mpeg');
          }

          addEventListener(event: string, fn: () => void) {
            let set = this.listeners.get(event);
            if (!set) {
              set = new Set();
              this.listeners.set(event, set);
            }
            set.add(fn);
            if (event === 'sourceopen') {
              setTimeout(() => {
                for (const cb of [...(this.listeners.get('sourceopen') || [])]) cb();
              }, 5);
            }
          }

          addSourceBuffer() {
            const ranges: Range[] = [];
            return {
              mode: 'segments',
              timestampOffset: 0,
              updating: false,
              get buffered() {
                return {
                  get length() {
                    return ranges.length;
                  },
                  start(i: number) {
                    return ranges[i][0];
                  },
                  end(i: number) {
                    return ranges[i][1];
                  },
                };
              },
              addEventListener() {},
              appendBuffer(buf: ArrayBuffer) {
                if (buf.byteLength >= 16) {
                  const view = new Float64Array(buf);
                  const next: Range = [view[0], view[1]];
                  const last = ranges[ranges.length - 1];
                  if (last && next[0] <= last[1] + 0.1) last[1] = Math.max(last[1], next[1]);
                  else ranges.push(next);
                }
              },
              remove() {},
            };
          }

          endOfStream() {
            this.readyState = 'ended';
          }
        }
        (window as unknown as { MediaSource: typeof FakeMediaSource }).MediaSource = FakeMediaSource;

        const origCreateObjectURL = URL.createObjectURL.bind(URL);
        const mseBlobUrls = new Set<string>();
        URL.createObjectURL = (obj: Blob | MediaSource) => {
          if (obj instanceof FakeMediaSource) {
            const url = `blob:fake-mse-${mseBlobUrls.size + 1}`;
            mseBlobUrls.add(url);
            return url;
          }
          return origCreateObjectURL(obj as Blob);
        };

        // Drive #native-audio playback state for fake-mse blob URLs while keeping #keepalive-audio 100% real.
        let fakeNativePlaying = false;
        let fakeNativeEnded = false;
        let fakeNativeTime = 0;
        const origPlay = HTMLMediaElement.prototype.play;
        const origPause = HTMLMediaElement.prototype.pause;
        const srcDesc = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'src');

        const isFakeNative = (el: HTMLMediaElement) => el.id === 'native-audio' && mseBlobUrls.has(el.getAttribute('src') || '');

        Object.defineProperty(HTMLAudioElement.prototype, 'paused', {
          configurable: true,
          get() {
            if (isFakeNative(this)) return !fakeNativePlaying;
            return Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'paused')!.get!.call(this);
          },
        });
        Object.defineProperty(HTMLAudioElement.prototype, 'ended', {
          configurable: true,
          get() {
            if (isFakeNative(this)) return fakeNativeEnded;
            return Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'ended')!.get!.call(this);
          },
        });
        Object.defineProperty(HTMLAudioElement.prototype, 'duration', {
          configurable: true,
          get() {
            if (isFakeNative(this)) return 20;
            return Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'duration')!.get!.call(this);
          },
        });
        Object.defineProperty(HTMLAudioElement.prototype, 'currentTime', {
          configurable: true,
          get() {
            if (isFakeNative(this)) return fakeNativeTime;
            return Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'currentTime')!.get!.call(this);
          },
          set(v: number) {
            if (isFakeNative(this)) {
              fakeNativeTime = v;
              return;
            }
            Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'currentTime')!.set!.call(this, v);
          },
        });
        Object.defineProperty(HTMLAudioElement.prototype, 'readyState', {
          configurable: true,
          get() {
            if (isFakeNative(this)) return 4;
            return Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'readyState')!.get!.call(this);
          },
        });
        if (srcDesc?.set) {
          Object.defineProperty(HTMLAudioElement.prototype, 'src', {
            configurable: true,
            get() {
              return srcDesc.get!.call(this);
            },
            set(v: string) {
              if (this.id === 'native-audio' && mseBlobUrls.has(v)) {
                this.setAttribute('src', v);
                fakeNativeEnded = false;
                fakeNativeTime = 0;
                return;
              }
              srcDesc.set!.call(this, v);
            },
          });
        }

        HTMLMediaElement.prototype.play = function patchedPlay(this: HTMLMediaElement) {
          if (isFakeNative(this)) {
            fakeNativePlaying = true;
            fakeNativeEnded = false;
            setTimeout(() => {
              if (!fakeNativePlaying) return;
              this.dispatchEvent(new Event('play'));
              this.dispatchEvent(new Event('playing'));
              fakeNativeTime = Math.max(fakeNativeTime, 2);
              this.dispatchEvent(new Event('timeupdate'));
            }, 5);
            return Promise.resolve();
          }
          return origPlay.call(this);
        };
        HTMLMediaElement.prototype.pause = function patchedPause(this: HTMLMediaElement) {
          if (isFakeNative(this)) {
            const wasPlaying = fakeNativePlaying;
            fakeNativePlaying = false;
            if (wasPlaying) {
              setTimeout(() => this.dispatchEvent(new Event('pause')), 0);
            }
            return;
          }
          return origPause.call(this);
        };

        (window as typeof window & { __finishFakeNative?: () => void }).__finishFakeNative = () => {
          const audio = document.getElementById('native-audio') as HTMLAudioElement;
          fakeNativeTime = 20;
          fakeNativePlaying = false;
          fakeNativeEnded = true;
          audio.dispatchEvent(new Event('ended'));
        };

        // Observe whether #keepalive-audio EVER pauses unexpectedly during the Track 1 -> Track 2 transition.
        (window as typeof window & { __keepalivePauseEvents?: number }).__keepalivePauseEvents = 0;
        document.addEventListener('DOMContentLoaded', () => {
          const ka = document.getElementById('keepalive-audio');
          ka?.addEventListener('pause', () => {
            const w = window as typeof window & { __keepalivePauseEvents?: number };
            w.__keepalivePauseEvents = (w.__keepalivePauseEvents || 0) + 1;
          });
        });
      });

      await startRoom(host.page, 'HlsHost');
      await addLink(host.page, 'https://soundcloud.com/forss/flickermood');
      await addLink(host.page, 'https://soundcloud.com/forss/soulhack');

      await expect(host.page.locator('#now-title')).toHaveText('Flickermood', { timeout: 10_000 });

      // Wait for Track 1 MSE playback, real #keepalive-audio (>5s WAV, unmuted, volume > 0),
      // AND Track 2's manifest + init + segment/0 prefetch to finish!
      await host.page.waitForFunction(() => {
        const nativeEl = document.getElementById('native-audio') as HTMLAudioElement | null;
        const ka = document.getElementById('keepalive-audio') as HTMLAudioElement | null;
        const state = (window as unknown as { JukeboxMedia?: { getState: () => { keepaliveActive?: boolean } } }).JukeboxMedia?.getState();
        return Boolean(
          nativeEl
          && (nativeEl.getAttribute('src') || '').startsWith('blob:fake-mse-')
          && !nativeEl.paused
          && ka
          && !ka.paused
          && !ka.muted
          && ka.volume > 0
          && ka.duration > 5
          && state?.keepaliveActive === true,
        );
      }, { timeout: 10_000 });

      // Wait until Track 2's manifest + init + seg0 are prefetched while Track 1 is playing.
      await expect.poll(
        () =>
          requestedUrls.includes('/api/media/hls/bbbbbbbbbbbbbbbbbbbbbbbb.json')
          && requestedUrls.includes('/api/media/segment/bbbbbbbbbbbbbbbbbbbbbbbb/init')
          && requestedUrls.includes('/api/media/segment/bbbbbbbbbbbbbbbbbbbbbbbb/0'),
        { timeout: 10_000 },
      ).toBe(true);

      // Verify .m3u8 was NEVER used even though canPlayType('application/vnd.apple.mpegurl') === 'maybe'!
      expect(requestedUrls.filter((u) => u.endsWith('.m3u8'))).toEqual([]);

      // Reset pause counter, lock screen, and finish Track 1 -> Track 2 MUST start from prefetched
      // init+seg0 with ZERO refetch and ZERO pause interruption on #keepalive-audio!
      await host.page.evaluate(() => {
        const w = window as typeof window & {
          __keepalivePauseEvents?: number;
          __setHidden?: (v: boolean) => void;
          __finishFakeNative?: () => void;
        };
        w.__keepalivePauseEvents = 0;
        w.__setHidden?.(true);
        w.__finishFakeNative?.();
      });

      await expect(host.page.locator('#now-title')).toHaveText('Soulhack', { timeout: 10_000 });
      await expect.poll(
        () => requestedUrls.includes('/api/media/segment/bbbbbbbbbbbbbbbbbbbbbbbb/1'),
        { timeout: 10_000 },
      ).toBe(true);

      const transitionSnapshot = await host.page.evaluate(() => {
        const ka = document.getElementById('keepalive-audio') as HTMLAudioElement | null;
        const w = window as typeof window & { __keepalivePauseEvents?: number };
        const state = (window as unknown as { JukeboxMedia: { getState: () => { keepaliveActive: boolean } } }).JukeboxMedia.getState();
        return {
          hidden: document.hidden,
          keepalivePaused: Boolean(ka?.paused),
          keepaliveMuted: Boolean(ka?.muted),
          keepaliveVolume: ka?.volume ?? 0,
          keepaliveDuration: ka?.duration ?? 0,
          keepalivePauseEvents: w.__keepalivePauseEvents || 0,
          keepaliveActive: state.keepaliveActive,
        };
      });
      expect(transitionSnapshot.hidden).toBe(true);
      expect(transitionSnapshot.keepalivePaused).toBe(false);
      expect(transitionSnapshot.keepaliveMuted).toBe(false);
      expect(transitionSnapshot.keepaliveVolume).toBeGreaterThan(0);
      expect(transitionSnapshot.keepaliveDuration).toBeGreaterThan(5);
      expect(transitionSnapshot.keepalivePauseEvents).toBe(0);
      expect(transitionSnapshot.keepaliveActive).toBe(true);
      // Track 2's manifest, init, and seg0 were fetched exactly once (consumed from prefetch cache).
      expect(requestedUrls.filter((u) => u === '/api/media/hls/bbbbbbbbbbbbbbbbbbbbbbbb.json')).toHaveLength(1);
      expect(requestedUrls.filter((u) => u === '/api/media/segment/bbbbbbbbbbbbbbbbbbbbbbbb/init')).toHaveLength(1);
      expect(requestedUrls.filter((u) => u === '/api/media/segment/bbbbbbbbbbbbbbbbbbbbbbbb/0')).toHaveLength(1);
      expect(requestedUrls.filter((u) => u.endsWith('.m3u8'))).toEqual([]);

      // Explicit MediaSession pause while hidden pauses #keepalive-audio immediately; play resumes it.
      await host.page.evaluate(() => {
        const handlers = (window as typeof window & { __msHandlers?: Map<string, () => void> }).__msHandlers;
        handlers?.get('pause')?.();
      });
      await host.page.waitForFunction(() => {
        const ka = document.getElementById('keepalive-audio') as HTMLAudioElement | null;
        return Boolean(ka && ka.paused);
      }, { timeout: 5000 });

      await host.page.evaluate(() => {
        const handlers = (window as typeof window & { __msHandlers?: Map<string, () => void> }).__msHandlers;
        handlers?.get('play')?.();
      });
      await host.page.waitForFunction(() => {
        const ka = document.getElementById('keepalive-audio') as HTMLAudioElement | null;
        return Boolean(ka && !ka.paused);
      }, { timeout: 5000 });

      // Final track in queue ends -> #keepalive-audio stops immediately (never leaks after last song).
      await host.page.evaluate(() => {
        (window as typeof window & { __finishFakeNative?: () => void }).__finishFakeNative?.();
      });
      await host.page.waitForFunction(() => {
        const ka = document.getElementById('keepalive-audio') as HTMLAudioElement | null;
        return Boolean(ka && ka.paused);
      }, { timeout: 5000 });

      expect(errors).toEqual([]);
    } finally {
      await closeSession(host.context);
    }
  });

  test('uses SoundCloud playlist widget.skip() across reordered hidden transitions, closes early hidden pause dead zone, and catches synthetic PLAY freezes', async ({
    browser,
  }) => {
    const host = await newSession(browser);
    const errors: string[] = [];
    host.page.on('pageerror', (e) => errors.push(e.message));

    try {
      await host.page.route('**/r/*', async (route) => {
        const response = await route.fetch();
        const ct = response.headers()['content-type'] || '';
        if (!ct.includes('text/html')) {
          await route.fulfill({ response });
          return;
        }
        const body = (await response.text()).replace(/window\.__JUKEBOX_TEST__=true;/g, '');
        await route.fulfill({ response, body });
      });

      await host.page.route('**/api/media/resolve*', async (route) => {
        const url = new URL(route.request().url());
        if (url.searchParams.get('provider') === 'soundcloud') {
          await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({ ok: false, fallback: 'iframe', reason: 'no-transcoding' }),
          });
          return;
        }
        await route.continue();
      });

      await host.page.route('https://w.soundcloud.com/player/**', async (route) => {
        await route.fulfill({
          status: 200,
          contentType: 'text/html',
          body: '<!doctype html><html><body></body></html>',
        });
      });

      await host.page.addInitScript(() => {
        let forcedHidden = false;
        Object.defineProperty(document, 'hidden', { configurable: true, get: () => forcedHidden });
        (window as typeof window & { __setHidden?: (v: boolean) => void }).__setHidden = (v: boolean) => {
          forcedHidden = v;
          document.dispatchEvent(new Event('visibilitychange'));
        };

        const mediaSessionHandlers = new Map<string, () => void>();
        if ('mediaSession' in navigator) {
          const origSet = navigator.mediaSession.setActionHandler.bind(navigator.mediaSession);
          navigator.mediaSession.setActionHandler = ((action: MediaSessionAction, handler: MediaSessionActionHandler | null) => {
            if (handler) mediaSessionHandlers.set(action, handler as () => void);
            else mediaSessionHandlers.delete(action);
            try {
              origSet(action, handler);
            } catch {
              // Ignore unsupported actions.
            }
          }) as typeof navigator.mediaSession.setActionHandler;
        }
        (window as typeof window & { __msHandlers?: Map<string, () => void> }).__msHandlers = mediaSessionHandlers;

        type ScFn = (payload?: unknown) => void;
        const playlistSoundsFull = [
          { id: 100001, title: 'Flickermood', duration: 180_000, full_duration: 180_000, policy: 'ALLOW', streamable: true, playable: true },
          { id: 100002, title: 'Soulhack', duration: 180_000, full_duration: 180_000, policy: 'ALLOW', streamable: true, playable: true },
          { id: 100003, title: 'Awake', duration: 180_000, full_duration: 180_000, policy: 'ALLOW', streamable: true, playable: true },
        ];
        const scWidgets: Array<Record<string, unknown>> = [];
        let freezeNextSingleLoad = false;
        (window as typeof window & { __freezeNextSingleLoad?: (v: boolean) => void }).__freezeNextSingleLoad = (v: boolean) => {
          freezeNextSingleLoad = v;
        };

        const Events = {
          READY: 'ready',
          PLAY: 'play',
          PAUSE: 'pause',
          PLAY_PROGRESS: 'playProgress',
          SEEK: 'seek',
          FINISH: 'finish',
          ERROR: 'error',
        };

        const Widget = (iframe: HTMLIFrameElement) => {
          const handlers = new Map<string, ScFn[]>();
          const emit = (ev: string, payload?: unknown) => {
            for (const fn of handlers.get(ev) || []) fn(payload);
          };
          const initialUrl = new URL(iframe.src).searchParams.get('url') || '';
          const isPlaylistInit = initialUrl.includes('/playlists/');
          const trackIdFromUrl = (u: string) => {
            const m = u.match(/\/tracks\/(\d+)/);
            return m ? Number(m[1]) : 100001;
          };

          const inst = {
            iframe,
            initialSrc: iframe.src,
            initialUrl,
            isPlaylist: isPlaylistInit,
            getSoundsCalls: 0,
            currentIndex: 0,
            currentSoundId: isPlaylistInit ? playlistSoundsFull[0].id : trackIdFromUrl(initialUrl),
            audioCreated: true,
            loadCalls: [] as string[],
            skipCalls: [] as number[],
            seekCalls: [] as number[],
            playCalls: 0,
            pauseCalls: 0,
            spuriousInterruptPauses: 0,
            spuriousTargetPauses: 0,
            paused: true,
            position: 0,
            duration: 180_000,
            frozenOopif: false,
            suppressNextProgress: false,
            emitStaleAutoAdvancePlayAfterNextSkip: false,
            bind(ev: string, fn: ScFn) {
              const list = handlers.get(ev) || [];
              list.push(fn);
              handlers.set(ev, list);
            },
            getSounds(cb: (s: Array<Record<string, unknown>>) => void) {
              this.getSoundsCalls += 1;
              // Mirror real SoundCloud lazy playlist hydration: on the very first
              // getSounds() at READY, index 2 (Awake) is an unhydrated stub; later
              // getSounds() calls return the hydrated track!
              const list = !this.isPlaylist
                ? []
                : this.getSoundsCalls === 1
                  ? [
                      playlistSoundsFull[0],
                      playlistSoundsFull[1],
                      { id: playlistSoundsFull[2].id, playable: true },
                    ]
                  : playlistSoundsFull;
              setTimeout(() => cb(list), 5);
            },
            _startActiveSound() {
              this.paused = false;
              const sid = this.currentSoundId;
              // Emit synthetic PLAY (loadedProgress: 0, currentPosition: 0) just like real SoundCloud widget!
              emit(Events.PLAY, {
                soundId: sid,
                loadedProgress: 0,
                currentPosition: this.position,
                relativePosition: this.position / this.duration,
              });
              if (this.frozenOopif) {
                // OOPIF MediaLoadDeferrer freeze: repeated 0-progress ticks, zero loaded bytes!
                setTimeout(() => {
                  if (!this.frozenOopif || this.paused) return;
                  emit(Events.PLAY_PROGRESS, {
                    soundId: sid,
                    loadedProgress: 0,
                    currentPosition: 0,
                    relativePosition: 0,
                  });
                }, 30);
                return;
              }
              if (this.suppressNextProgress) {
                this.suppressNextProgress = false;
                return;
              }
              setTimeout(() => {
                if (this.paused || this.currentSoundId !== sid) return;
                this.position = Math.max(this.position + 300, 2500);
                emit(Events.PLAY_PROGRESS, {
                  soundId: sid,
                  loadedProgress: 0.25,
                  currentPosition: this.position,
                  relativePosition: this.position / this.duration,
                });
              }, 15);
            },
            skip(index: number) {
              // Mirror real widget-9.js (case c.SKIP: l.play(l.get(t))):
              // skip() pauses any previous active sound, moves cursor, AND starts playing immediately!
              this.skipCalls.push(index);
              if (this.audioCreated && !this.paused) {
                const prevId = this.currentSoundId;
                this.paused = true;
                emit(Events.PAUSE, {
                  soundId: prevId,
                  currentPosition: this.position,
                  relativePosition: this.position / this.duration,
                });
              }
              this.currentIndex = index;
              this.currentSoundId = playlistSoundsFull[index]?.id || 100001;
              this.audioCreated = true;
              this.position = 0;
              this._startActiveSound();
              if (this.emitStaleAutoAdvancePlayAfterNextSkip) {
                this.emitStaleAutoAdvancePlayAfterNextSkip = false;
                // Mirror live widget-9.js race proven in Chromium: an in-flight
                // postMessage(PLAY, { soundId: 100002 }) from playNext() arrives
                // right AFTER widget.skip(2) already moved l.getCurrentSound() to 100003!
                // If onSoundCloudPlay called widget.pause() on wrongSound, it would
                // pause Track 2 (100003) dead at pos 0!
                setTimeout(() => {
                  emit(Events.PLAY, {
                    soundId: 100002,
                    loadedProgress: 0,
                    currentPosition: 0,
                    relativePosition: 0,
                  });
                }, 2);
              }
            },
            load(url: string, opts?: { callback?: () => void }) {
              this.loadCalls.push(url);
              this.isPlaylist = url.includes('/playlists/');
              this.getSoundsCalls = 0;
              this.currentIndex = 0;
              this.currentSoundId = this.isPlaylist ? playlistSoundsFull[0].id : trackIdFromUrl(url);
              this.audioCreated = true;
              this.position = 0;
              this.paused = true;
              this.frozenOopif = !this.isPlaylist && freezeNextSingleLoad;
              if (this.frozenOopif) freezeNextSingleLoad = false;
              setTimeout(() => opts?.callback?.(), 10);
            },
            play() {
              this.playCalls += 1;
              // Mirror live widget-9.js A(e): calling play() while already playing
              // calls this.pause(null, { interrupted: true }) on the active sound first!
              if (this.audioCreated && !this.paused) {
                this.spuriousInterruptPauses += 1;
                emit(Events.PAUSE, {
                  soundId: this.currentSoundId,
                  currentPosition: this.position,
                  relativePosition: this.position / this.duration,
                });
              }
              this.audioCreated = true;
              this._startActiveSound();
            },
            pause() {
              this.pauseCalls += 1;
              // Mirror live widget-9.js l.pause(l.getCurrentSound()):
              // no-op if async createAudio() hasn't attached this.audio yet;
              // otherwise pauses the CURRENT sound (even if a stale PLAY triggered it!).
              if (!this.audioCreated || this.paused) return;
              if (this.currentSoundId === 100003 && this.position === 0) {
                this.spuriousTargetPauses += 1;
              }
              this.paused = true;
              emit(Events.PAUSE, {
                soundId: this.currentSoundId,
                currentPosition: this.position,
                relativePosition: this.position / this.duration,
              });
            },
            seekTo(ms: number) {
              this.seekCalls.push(ms);
              this.position = ms;
              emit(Events.SEEK, { soundId: this.currentSoundId, currentPosition: ms, relativePosition: ms / this.duration });
            },
            setVolume() {},
            getDuration(cb: (ms: number) => void) {
              setTimeout(() => cb(this.duration), 5);
            },
            getCurrentSound(cb: (s: { id: number; duration: number; full_duration: number; policy: string }) => void) {
              setTimeout(() => cb({
                id: this.currentSoundId,
                duration: this.duration,
                full_duration: this.duration,
                policy: 'ALLOW',
              }), 5);
            },
            getPosition(cb: (ms: number) => void) {
              const p = this.position;
              setTimeout(() => cb(p), 5);
            },
            __finishAndAutoAdvanceWrongTrack() {
              const finishedId = this.currentSoundId;
              const nextIdx = this.currentIndex + 1;
              const nextSound = playlistSoundsFull[nextIdx];
              this.position = this.duration;
              this.paused = true;
              emit(Events.PAUSE, { soundId: finishedId, currentPosition: this.duration, relativePosition: 1 });
              emit(Events.FINISH, { soundId: finishedId, currentPosition: this.duration, relativePosition: 1 });
              // Mirror live widget-9.js d(e) -> playNext(): cursor advances to index+1
              // immediately, while createAudio().then(() => audio.play()) resolves async
              // (so synchronous scWidget.pause() on FINISH can miss audioCreated === false!).
              if (nextSound) {
                this.currentIndex = nextIdx;
                this.currentSoundId = nextSound.id;
                this.position = 0;
                this.audioCreated = false;
                this.emitStaleAutoAdvancePlayAfterNextSkip = true;
                setTimeout(() => {
                  if (this.currentSoundId !== nextSound.id) return;
                  this.audioCreated = true;
                  this.paused = false;
                  emit(Events.PLAY, {
                    soundId: nextSound.id,
                    loadedProgress: 0,
                    currentPosition: 0,
                    relativePosition: 0,
                  });
                }, 3);
              }
            },
            __emitEarlyHiddenPauseBeforeConfirmation() {
              // Emit OS pause at 0.4s (< 1.5s scPlaybackConfirmed threshold!).
              this.position = 400;
              this.paused = true;
              emit(Events.PAUSE, { soundId: this.currentSoundId, currentPosition: 400, relativePosition: 400 / this.duration });
            },
          };

          scWidgets.push(inst);
          // Delay initial playlist widget READY by 1.6s to verify onSoundCloudReady does NOT issue a spurious seekTo()!
          const readyDelay = scWidgets.length === 1 ? 1600 : 10;
          setTimeout(() => emit(Events.READY), readyDelay);
          return inst;
        };
        (Widget as unknown as { Events: typeof Events }).Events = Events;
        (window as unknown as { SC: { Widget: typeof Widget }; __scWidgets: unknown[] }).SC = { Widget };
        (window as unknown as { __scWidgets: unknown[] }).__scWidgets = scWidgets;
      });

      await startRoom(host.page, 'ScPlHost');
      // 1. Add SoundCloud playlist (3 tracks: Flickermood [0], Soulhack [1], Awake [2]).
      await addLink(host.page, 'https://soundcloud.com/forss/sets/soulhack');
      await expect(host.page.locator('#now-title')).toHaveText('Flickermood', { timeout: 10_000 });

      // Wait for delayed READY (1.6s) + real PLAY_PROGRESS + real #keepalive-audio!
      await host.page.waitForFunction(() => {
        const list = (window as unknown as { __scWidgets?: Array<{ position: number; isPlaylist: boolean }> }).__scWidgets;
        const ka = document.getElementById('keepalive-audio') as HTMLAudioElement | null;
        return Boolean(
          list
          && list.length === 1
          && list[0].isPlaylist
          && list[0].position >= 2000
          && ka
          && !ka.paused
          && !ka.muted
          && ka.volume > 0
          && ka.duration > 5,
        );
      }, { timeout: 10_000 });

      const initSnap = await host.page.evaluate(() => {
        const w = (window as unknown as {
          __scWidgets: Array<{ initialSrc: string; initialUrl: string; seekCalls: number[]; loadCalls: string[] }>;
        }).__scWidgets[0];
        return { initialSrc: w.initialSrc, initialUrl: w.initialUrl, seekCalls: w.seekCalls, loadCalls: w.loadCalls };
      });
      expect(initSnap.initialUrl).toBe('https://api.soundcloud.com/playlists/200001');
      expect(initSnap.initialSrc).toContain('show_media_metadata=false');
      // No spurious seekTo() despite 1.6s delayed READY!
      expect(initSnap.seekCalls).toEqual([]);
      expect(initSnap.loadCalls).toEqual([]);

      // 1b. Host pause -> resume on an active SoundCloud playlist track MUST work
      //     (even when widget PLAY fires synchronously before Socket.IO playback round-trip returns!).
      await host.page.locator('#play-btn').click();
      await host.page.waitForFunction(() => {
        const w = (window as unknown as { __scWidgets?: Array<{ paused: boolean }> }).__scWidgets?.[0];
        const ka = document.getElementById('keepalive-audio') as HTMLAudioElement | null;
        const btn = document.getElementById('play-btn');
        return Boolean(w?.paused && ka?.paused && btn && !btn.classList.contains('is-active'));
      }, { timeout: 5000 });
      await host.page.waitForTimeout(120);
      await host.page.locator('#play-btn').click();
      await host.page.waitForFunction(() => {
        const w = (window as unknown as { __scWidgets?: Array<{ paused: boolean }> }).__scWidgets?.[0];
        const ka = document.getElementById('keepalive-audio') as HTMLAudioElement | null;
        const btn = document.getElementById('play-btn');
        return Boolean(w && !w.paused && ka && !ka.paused && btn?.classList.contains('is-active'));
      }, { timeout: 5000 });

      // 2. Reorder queue so Awake (playlistIndex 2, initially an unhydrated stub at READY!) plays BEFORE Soulhack.
      await host.page.evaluate(async () => {
        const sock = (window as unknown as { __jukeboxSocket: { emit: (e: string, p: unknown, cb: (r: unknown) => void) => void } }).__jukeboxSocket;
        const ids = [...document.querySelectorAll('#queue-list .queue-item')].map((el) => (el as HTMLElement).dataset.id);
        await new Promise((resolve) => sock.emit('queue:reorder', { order: ids.reverse() }, resolve));
      });
      await expect(host.page.locator('#queue-list .queue-item .q-title').first()).toHaveText('Awake', { timeout: 5000 });

      // 3. Lock screen and finish Track 1 (with unwanted playlist auto-advance to index 1):
      //    Awake (index 2, stub at READY) MUST refresh getSounds(), start via in-document
      //    widget.skip(2) with ZERO widget.load() calls and ZERO spurious skip+play interrupt pauses,
      //    and #keepalive-audio stays active continuously!
      await host.page.evaluate(() => {
        const win = window as typeof window & {
          __setHidden?: (v: boolean) => void;
          __scWidgets: Array<{ __finishAndAutoAdvanceWrongTrack: () => void; suppressNextProgress: boolean }>;
        };
        win.__setHidden?.(true);
        // Suppress immediate 2.5s progress on Awake so step 4 can test early <1.5s hidden pause!
        win.__scWidgets[0].suppressNextProgress = true;
        win.__scWidgets[0].__finishAndAutoAdvanceWrongTrack();
      });

      await expect(host.page.locator('#now-title')).toHaveText('Awake', { timeout: 10_000 });
      await host.page.waitForFunction(() => {
        const list = (window as unknown as { __scWidgets?: Array<{ skipCalls: number[]; paused: boolean; currentSoundId: number }> }).__scWidgets;
        return Boolean(list && list.length === 1 && list[0].skipCalls.includes(2) && list[0].currentSoundId === 100003 && !list[0].paused);
      }, { timeout: 10_000 });
      // Wait briefly past the stale in-flight PLAY(100002) timer to confirm Track 2 (100003) was NEVER paused!
      await host.page.waitForTimeout(80);

      const skipSnap = await host.page.evaluate(() => {
        const list = (window as unknown as {
          __scWidgets: Array<{
            skipCalls: number[];
            loadCalls: string[];
            playCalls: number;
            spuriousInterruptPauses: number;
            spuriousTargetPauses: number;
            getSoundsCalls: number;
            paused: boolean;
            currentSoundId: number;
          }>;
        }).__scWidgets;
        const ka = document.getElementById('keepalive-audio') as HTMLAudioElement | null;
        return {
          widgetCount: list.length,
          skipCalls: list[0].skipCalls,
          loadCalls: list[0].loadCalls,
          playCallsBeforeEarlyPause: list[0].playCalls,
          spuriousInterruptPauses: list[0].spuriousInterruptPauses,
          spuriousTargetPauses: list[0].spuriousTargetPauses,
          getSoundsCalls: list[0].getSoundsCalls,
          paused: list[0].paused,
          currentSoundId: list[0].currentSoundId,
          keepalivePaused: Boolean(ka?.paused),
        };
      });
      expect(skipSnap.widgetCount).toBe(1);
      expect(skipSnap.skipCalls).toEqual([2]);
      expect(skipSnap.loadCalls).toEqual([]);
      expect(skipSnap.spuriousInterruptPauses).toBe(0);
      expect(skipSnap.spuriousTargetPauses).toBe(0);
      expect(skipSnap.paused).toBe(false);
      expect(skipSnap.currentSoundId).toBe(100003);
      expect(skipSnap.getSoundsCalls).toBeGreaterThanOrEqual(2);
      expect(skipSnap.keepalivePaused).toBe(false);

      // 4. Early hidden pause at 0.4s (BEFORE 1.5s scPlaybackConfirmed!) MUST NOT fall into a dead zone:
      //    scheduleScInterruptRecovery(true) retries widget.play() after 150ms!
      await host.page.evaluate(() => {
        const w = (window as unknown as { __scWidgets: Array<{ __emitEarlyHiddenPauseBeforeConfirmation: () => void }> }).__scWidgets[0];
        w.__emitEarlyHiddenPauseBeforeConfirmation();
      });
      await host.page.waitForFunction((prevPlays: number) => {
        const list = (window as unknown as { __scWidgets?: Array<{ playCalls: number; position: number }> }).__scWidgets;
        return Boolean(list && list[0].playCalls > prevPlays && list[0].position >= 2000);
      }, skipSnap.playCallsBeforeEarlyPause, { timeout: 5000 });

      // 5. Synthetic PLAY (loadedProgress: 0, currentPosition: 0) OOPIF freeze on a non-playlist track:
      //    must NOT fake-extrapolate progress while hidden, and MUST rebuild immediately on unlock!
      await addLink(host.page, 'https://soundcloud.com/forss/custom-frozen');
      await host.page.evaluate(async () => {
        const w = window as typeof window & {
          __freezeNextSingleLoad?: (v: boolean) => void;
          __jukeboxSocket: { emit: (e: string, p: unknown, cb: (r: unknown) => void) => void };
        };
        w.__freezeNextSingleLoad?.(true);
        const items = [...document.querySelectorAll('#queue-list .queue-item')];
        const frozenId = (items[items.length - 1] as HTMLElement)?.dataset.id;
        await new Promise((resolve) => w.__jukeboxSocket.emit('queue:play', { itemId: frozenId }, resolve));
      });
      await expect(host.page.locator('#now-title')).toHaveText('SoundCloud track', { timeout: 10_000 });
      await host.page.waitForTimeout(2200);

      // While frozen at synthetic PLAY (loadedProgress: 0), progress MUST NOT fake-advance past 0:00.
      const frozenSnap = await host.page.evaluate(() => {
        const list = (window as unknown as { __scWidgets: Array<{ frozenOopif: boolean; loadCalls: string[] }> }).__scWidgets;
        return {
          widgetCount: list.length,
          frozenOopif: list[0].frozenOopif,
          timeCurrent: document.getElementById('time-current')?.textContent || '',
        };
      });
      expect(frozenSnap.widgetCount).toBe(1);
      expect(frozenSnap.frozenOopif).toBe(true);
      expect(frozenSnap.timeCurrent).toBe('0:00');

      // Unlock screen -> onPageVisible detects stalled scAwaitingRealProgress (>= 2s) and rebuilds iframe!
      await host.page.evaluate(() => {
        (window as typeof window & { __setHidden?: (v: boolean) => void }).__setHidden?.(false);
      });
      await host.page.waitForFunction(() => {
        const list = (window as unknown as { __scWidgets?: Array<{ position: number; paused: boolean }> }).__scWidgets;
        return Boolean(list && list.length === 2 && !list[1].paused && list[1].position >= 2000);
      }, { timeout: 10_000 });

      // 6. MediaSession pause pauses BOTH SoundCloud widget AND #keepalive-audio immediately!
      await host.page.evaluate(() => {
        const handlers = (window as typeof window & { __msHandlers?: Map<string, () => void> }).__msHandlers;
        handlers?.get('pause')?.();
      });
      await host.page.waitForFunction(() => {
        const list = (window as unknown as { __scWidgets?: Array<{ paused: boolean }> }).__scWidgets;
        const ka = document.getElementById('keepalive-audio') as HTMLAudioElement | null;
        return Boolean(list && list[1]?.paused && ka && ka.paused);
      }, { timeout: 5000 });

      expect(errors).toEqual([]);
    } finally {
      await closeSession(host.context);
    }
  });

  test('preserves audio keepalive across synthetic PLAY on auto-joined rooms, sequential SoundCloud FINISH->skip(1) races, and hidden transient proxy retries', async ({
    browser,
  }) => {
    const host = await newSession(browser);
    const guest = await newSession(browser);
    const errors: string[] = [];
    host.page.on('pageerror', (e) => errors.push(`host: ${e.message}`));
    guest.page.on('pageerror', (e) => errors.push(`guest: ${e.message}`));

    try {
      const stripTestMode = async (page: Page) => {
        await page.route('**/r/*', async (route) => {
          const response = await route.fetch();
          const ct = response.headers()['content-type'] || '';
          if (!ct.includes('text/html')) {
            await route.fulfill({ response });
            return;
          }
          const body = (await response.text()).replace(/window\.__JUKEBOX_TEST__=true;/g, '');
          await route.fulfill({ response, body });
        });
      };

      const installSoundCloudWidgetStub = async (page: Page, { autoJoinName = '', delayKeepalivePlayMs = 0 } = {}) => {
        await page.route('https://w.soundcloud.com/player/**', async (route) => {
          await route.fulfill({
            status: 200,
            contentType: 'text/html',
            body: '<!doctype html><html><body></body></html>',
          });
        });

        await page.addInitScript(({ autoJoinName: joinName, delayKeepalivePlayMs: kaDelay }) => {
          if (joinName) {
            try {
              localStorage.setItem('jukebox:name', joinName);
            } catch {
              // Ignore storage errors.
            }
          }
          let forcedHidden = false;
          Object.defineProperty(document, 'hidden', { configurable: true, get: () => forcedHidden });
          (window as typeof window & { __setHidden?: (v: boolean) => void }).__setHidden = (v: boolean) => {
            forcedHidden = v;
            document.dispatchEvent(new Event('visibilitychange'));
          };

          const kaStats = { playCalls: 0, pauseCalls: 0, pauseEvents: 0 };
          (window as typeof window & { __kaStats?: typeof kaStats }).__kaStats = kaStats;
          document.addEventListener('DOMContentLoaded', () => {
            const ka = document.getElementById('keepalive-audio') as HTMLAudioElement | null;
            if (!ka) return;
            ka.addEventListener('pause', () => {
              kaStats.pauseEvents += 1;
            });
            const origPlay = ka.play.bind(ka);
            const origPause = ka.pause.bind(ka);
            if (kaDelay > 0) {
              // Simulate a slow async HTMLAudioElement.play() Promise on a zero-gesture
              // auto-joined room so syncWakeLock() runs while keepalive is still in-flight!
              let fakeKaPaused = true;
              Object.defineProperty(ka, 'paused', { configurable: true, get: () => fakeKaPaused });
              ka.play = () => {
                kaStats.playCalls += 1;
                return new Promise<void>((resolve) => {
                  setTimeout(() => {
                    fakeKaPaused = false;
                    ka.dispatchEvent(new Event('playing'));
                    resolve();
                  }, kaDelay);
                });
              };
              ka.pause = () => {
                kaStats.pauseCalls += 1;
                if (!fakeKaPaused) {
                  fakeKaPaused = true;
                  queueMicrotask(() => ka.dispatchEvent(new Event('pause')));
                }
              };
            } else {
              ka.play = () => {
                kaStats.playCalls += 1;
                return origPlay();
              };
              ka.pause = () => {
                kaStats.pauseCalls += 1;
                return origPause();
              };
            }
          });

          type ScFn = (payload?: unknown) => void;
          const fillerTracks = Array.from({ length: 53 }, (_, i) => ({
            id: 900000 + i,
            playable: true,
          }));
          const awakeFull = { id: 100003, title: 'Awake', duration: 180_000, full_duration: 180_000, policy: 'ALLOW', streamable: true, playable: true };
          const playlistSoundsFull = [
            { id: 100001, title: 'Flickermood', duration: 180_000, full_duration: 180_000, policy: 'ALLOW', streamable: true, playable: true },
            { id: 100002, title: 'Soulhack', duration: 180_000, full_duration: 180_000, policy: 'ALLOW', streamable: true, playable: true },
            ...fillerTracks,
            awakeFull, // index 55: mirrors large (>50-track) playlist stub that only hydrates on skip(55) poke!
          ];
          const scWidgets: Array<Record<string, unknown>> = [];
          const Events = {
            READY: 'ready',
            PLAY: 'play',
            PAUSE: 'pause',
            PLAY_PROGRESS: 'playProgress',
            SEEK: 'seek',
            FINISH: 'finish',
            ERROR: 'error',
          };

          const Widget = (iframe: HTMLIFrameElement) => {
            const handlers = new Map<string, ScFn[]>();
            const emit = (ev: string, payload?: unknown) => {
              for (const fn of handlers.get(ev) || []) fn(payload);
            };
            const initialUrl = new URL(iframe.src).searchParams.get('url') || '';
            const isPlaylistInit = initialUrl.includes('/playlists/');
            const inst = {
              isPlaylist: isPlaylistInit,
              currentIndex: 0,
              currentSoundId: playlistSoundsFull[0].id,
              audioCreated: true,
              awakeHydrated: false,
              loadCalls: [] as string[],
              skipCalls: [] as number[],
              paused: true,
              position: 0,
              duration: 180_000,
              holdSyntheticPlayOnly: Boolean(kaDelay > 0),
              bind(ev: string, fn: ScFn) {
                const list = handlers.get(ev) || [];
                list.push(fn);
                handlers.set(ev, list);
              },
              getSounds(cb: (s: Array<Record<string, unknown>>) => void) {
                const list = !this.isPlaylist
                  ? []
                  : playlistSoundsFull.map((entry, idx) => (
                      idx === 55 && !this.awakeHydrated
                        ? { id: entry.id, playable: true }
                        : entry
                    ));
                setTimeout(() => cb(list), 5);
              },
              _startActiveSound() {
                this.paused = false;
                this.audioCreated = true;
                const sid = this.currentSoundId;
                emit(Events.PLAY, {
                  soundId: sid,
                  loadedProgress: 0,
                  currentPosition: this.position,
                  relativePosition: this.position / this.duration,
                });
                if (this.holdSyntheticPlayOnly) return;
                setTimeout(() => {
                  if (this.paused || this.currentSoundId !== sid) return;
                  this.position = Math.max(this.position + 300, 2500);
                  emit(Events.PLAY_PROGRESS, {
                    soundId: sid,
                    loadedProgress: 0.25,
                    currentPosition: this.position,
                    relativePosition: this.position / this.duration,
                  });
                }, 15);
              },
              skip(index: number) {
                this.skipCalls.push(index);
                // Mirror live widget-9.js A(e): if the target sound is ALREADY playing
                // (e.g. sequential auto-advance before skip(1)), skip(1) emits interrupted
                // PAUSE(soundId) immediately followed by PLAY(soundId)!
                if (this.audioCreated && !this.paused) {
                  const prevId = this.currentSoundId;
                  this.paused = true;
                  emit(Events.PAUSE, {
                    soundId: prevId,
                    currentPosition: this.position,
                    relativePosition: this.position / this.duration,
                  });
                }
                this.currentIndex = index;
                this.currentSoundId = playlistSoundsFull[index]?.id || 100001;
                this.position = 0;
                // Mirror live widget-9.js on an unhydrated stub (index 55):
                // skip(55) hydrates the track in ~30ms without starting audio playback!
                if (index === 55 && !this.awakeHydrated) {
                  this.paused = true;
                  setTimeout(() => {
                    this.awakeHydrated = true;
                  }, 30);
                  return;
                }
                this._startActiveSound();
              },
              load(url: string, opts?: { callback?: () => void }) {
                this.loadCalls.push(url);
                setTimeout(() => opts?.callback?.(), 10);
              },
              play() {
                this._startActiveSound();
              },
              pause() {
                if (!this.audioCreated || this.paused) return;
                this.paused = true;
                emit(Events.PAUSE, {
                  soundId: this.currentSoundId,
                  currentPosition: this.position,
                  relativePosition: this.position / this.duration,
                });
              },
              seekTo(ms: number) {
                this.position = ms;
              },
              setVolume() {},
              getDuration(cb: (ms: number) => void) {
                setTimeout(() => cb(this.duration), 5);
              },
              getCurrentSound(cb: (s: { id: number; duration: number; full_duration: number; policy: string }) => void) {
                setTimeout(() => cb({
                  id: this.currentSoundId,
                  duration: this.duration,
                  full_duration: this.duration,
                  policy: 'ALLOW',
                }), 5);
              },
              getPosition(cb: (ms: number) => void) {
                setTimeout(() => cb(this.position), 5);
              },
              __finishSequentialWithMissedPause() {
                const finishedId = this.currentSoundId;
                const nextSound = playlistSoundsFull[this.currentIndex + 1];
                this.position = this.duration;
                this.paused = true;
                emit(Events.PAUSE, { soundId: finishedId, currentPosition: this.duration, relativePosition: 1 });
                emit(Events.FINISH, { soundId: finishedId, currentPosition: this.duration, relativePosition: 1 });
                // Simulate scWidget.pause() missing async createAudio(): audioCreated becomes true
                // and index 1 starts playing BEFORE skip(1) arrives so skip(1) emits PAUSE(100002)->PLAY(100002)!
                if (nextSound) {
                  this.currentIndex += 1;
                  this.currentSoundId = nextSound.id;
                  this.position = 0;
                  this.audioCreated = false;
                  setTimeout(() => {
                    if (this.currentSoundId !== nextSound.id) return;
                    this.audioCreated = true;
                    this.paused = false;
                    emit(Events.PLAY, {
                      soundId: nextSound.id,
                      loadedProgress: 0,
                      currentPosition: 0,
                      relativePosition: 0,
                    });
                  }, 1);
                }
              },
              __simulateInternalDriftToWrongTrack(targetIdx: number) {
                // Mirror live widget-9.js O() -> playNext() on a geo-blocked/no-stream track:
                // BOTH l.getCurrentSound() AND PLAY event move to the unintended track!
                const next = playlistSoundsFull[targetIdx];
                if (!next) return;
                this.currentIndex = targetIdx;
                this.currentSoundId = next.id;
                this.audioCreated = true;
                this.paused = false;
                this.position = 0;
                emit(Events.PLAY, {
                  soundId: next.id,
                  loadedProgress: 0.1,
                  currentPosition: 0,
                  relativePosition: 0,
                });
              },
            };
            scWidgets.push(inst);
            setTimeout(() => emit(Events.READY), 10);
            return inst;
          };
          (Widget as unknown as { Events: typeof Events }).Events = Events;
          (window as unknown as { SC: { Widget: typeof Widget }; __scWidgets: unknown[] }).SC = { Widget };
          (window as unknown as { __scWidgets: unknown[] }).__scWidgets = scWidgets;
        }, { autoJoinName, delayKeepalivePlayMs });
      };

      await stripTestMode(host.page);
      await stripTestMode(guest.page);

      let resolveMode: 'sc-iframe' | 'native-transient-fail' = 'sc-iframe';
      let failTrack2 = true;
      let track2HiddenResolveAttempts = 0;

      const makeSilentWav = (seconds = 15, sampleRate = 8000) => {
        const numSamples = seconds * sampleRate;
        const dataSize = numSamples * 2;
        const buf = Buffer.alloc(44 + dataSize);
        buf.write('RIFF', 0, 'ascii');
        buf.writeUInt32LE(36 + dataSize, 4);
        buf.write('WAVE', 8, 'ascii');
        buf.write('fmt ', 12, 'ascii');
        buf.writeUInt32LE(16, 16);
        buf.writeUInt16LE(1, 20);
        buf.writeUInt16LE(1, 22);
        buf.writeUInt32LE(sampleRate, 24);
        buf.writeUInt32LE(sampleRate * 2, 28);
        buf.writeUInt16LE(2, 32);
        buf.writeUInt16LE(16, 34);
        buf.write('data', 36, 'ascii');
        buf.writeUInt32LE(dataSize, 40);
        return buf;
      };
      const wavBody = makeSilentWav(15, 8000);

      await host.page.route('**/api/media/stream-test/*.wav', async (route) => {
        await route.fulfill({
          status: 200,
          contentType: 'audio/wav',
          body: wavBody,
        });
      });

      const handleResolve = async (route: Parameters<Parameters<Page['route']>[1]>[0]) => {
        const url = new URL(route.request().url());
        const provider = url.searchParams.get('provider');
        const id = url.searchParams.get('id');
        if (resolveMode === 'sc-iframe' && provider === 'soundcloud') {
          await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({ ok: false, fallback: 'iframe', reason: 'no-transcoding' }),
          });
          return;
        }
        if (resolveMode === 'native-transient-fail' && provider === 'youtube') {
          if (id === 'aqz-KE-bpKQ') {
            await route.fulfill({
              status: 200,
              contentType: 'application/json',
              body: JSON.stringify({
                ok: true,
                kind: 'progressive',
                audioUrl: '/api/media/stream-test/t1.wav',
                mimeType: 'audio/wav',
                duration: 15,
              }),
            });
            return;
          }
          if (id === 'dQw4w9WgXcQ') {
            if (url.searchParams.get('audioOnly') === '1') {
              track2HiddenResolveAttempts += 1;
            }
            if (failTrack2) {
              // Add a real async delay so mid-await socket/render updates run while
              // loadNativeTrack is awaiting resolveTrackMedia()!
              await new Promise((resolve) => setTimeout(resolve, 150));
              await route.fulfill({
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify({ ok: false, fallback: 'iframe', reason: 'track-500' }),
              });
              return;
            }
            await route.fulfill({
              status: 200,
              contentType: 'application/json',
              body: JSON.stringify({
                ok: true,
                kind: 'progressive',
                audioUrl: '/api/media/stream-test/t2.wav',
                mimeType: 'audio/wav',
                duration: 15,
              }),
            });
            return;
          }
        }
        await route.continue();
      };

      await host.page.route('**/api/media/resolve*', handleResolve);
      await guest.page.route('**/api/media/resolve*', handleResolve);

      await installSoundCloudWidgetStub(host.page);
      await installSoundCloudWidgetStub(guest.page, { autoJoinName: 'AutoGuest', delayKeepalivePlayMs: 120 });

      const roomCode = await startRoom(host.page, 'SeqHost');
      await addLink(host.page, 'https://soundcloud.com/forss/sets/soulhack');
      await expect(host.page.locator('#now-title')).toHaveText('Flickermood', { timeout: 10_000 });
      await host.page.waitForFunction(() => {
        const list = (window as unknown as { __scWidgets?: Array<{ position: number }> }).__scWidgets;
        const ka = document.getElementById('keepalive-audio') as HTMLAudioElement | null;
        return Boolean(list?.[0] && list[0].position >= 2000 && ka && !ka.paused);
      }, { timeout: 10_000 });

      // Part A: Auto-joined zero-gesture guest receives synthetic PLAY (loadedProgress: 0)
      // while #keepalive-audio.play() Promise is still in-flight (120ms delay).
      // syncWakeLock({ transitioning: true }) MUST NOT cancel/abort keepalive startup!
      await guest.page.goto(`/r/${roomCode}`);
      await expect(guest.page.locator('#conn')).toContainText('Live', { timeout: 10_000 });
      await expect(guest.page.locator('#now-title')).toHaveText('Flickermood', { timeout: 10_000 });
      await guest.page.waitForFunction(() => {
        const ka = document.getElementById('keepalive-audio') as HTMLAudioElement | null;
        const state = (window as unknown as { JukeboxMedia?: { getState: () => { keepaliveActive?: boolean } } }).JukeboxMedia?.getState();
        return Boolean(ka && !ka.paused && state?.keepaliveActive === true);
      }, { timeout: 5000 });
      const guestSnap = await guest.page.evaluate(() => {
        const stats = (window as unknown as { __kaStats: { playCalls: number; pauseCalls: number; pauseEvents: number } }).__kaStats;
        const ka = document.getElementById('keepalive-audio') as HTMLAudioElement | null;
        return {
          playCalls: stats.playCalls,
          pauseCalls: stats.pauseCalls,
          pauseEvents: stats.pauseEvents,
          keepalivePaused: Boolean(ka?.paused),
        };
      });
      expect(guestSnap.playCalls).toBeGreaterThanOrEqual(1);
      expect(guestSnap.pauseCalls).toBe(0);
      expect(guestSnap.pauseEvents).toBe(0);
      expect(guestSnap.keepalivePaused).toBe(false);

      // Part B: Sequential natural FINISH on index 0 while hidden where scWidget.pause()
      // misses async createAudio() -> skip(1) triggers interrupted PAUSE(100002)->PLAY(100002).
      // Soulhack MUST play cleanly, keepalive AND MediaSession.playbackState MUST NOT drop
      // (even across SoundCloud's pre-FINISH PAUSE(rel=1) event!), and unlock MUST NOT rebuild iframe!
      await host.page.evaluate(() => {
        const w = window as typeof window & {
          __setHidden?: (v: boolean) => void;
          __kaStats: { pauseEvents: number; pauseCalls: number };
          __msPausedDrops?: number;
          __scWidgets: Array<{ __finishSequentialWithMissedPause: () => void }>;
        };
        w.__kaStats.pauseEvents = 0;
        w.__kaStats.pauseCalls = 0;
        w.__msPausedDrops = 0;
        if ('mediaSession' in navigator) {
          const proto = Object.getPrototypeOf(navigator.mediaSession);
          const desc = Object.getOwnPropertyDescriptor(proto, 'playbackState');
          if (desc?.set && desc?.get) {
            Object.defineProperty(navigator.mediaSession, 'playbackState', {
              configurable: true,
              get() {
                return desc.get!.call(this);
              },
              set(val: MediaSessionPlaybackState) {
                if (val === 'paused') {
                  w.__msPausedDrops = (w.__msPausedDrops || 0) + 1;
                }
                desc.set!.call(this, val);
              },
            });
          }
        }
        w.__setHidden?.(true);
        w.__scWidgets[0].__finishSequentialWithMissedPause();
      });

      await expect(host.page.locator('#now-title')).toHaveText('Soulhack', { timeout: 10_000 });
      await host.page.waitForFunction(() => {
        const list = (window as unknown as { __scWidgets?: Array<{ skipCalls: number[]; paused: boolean; position: number; currentSoundId: number }> }).__scWidgets;
        return Boolean(
          list
          && list.length === 1
          && list[0].skipCalls.includes(1)
          && list[0].currentSoundId === 100002
          && !list[0].paused
          && list[0].position >= 2000,
        );
      }, { timeout: 10_000 });

      // Unlock screen -> must NOT spuriously rebuild the warm playlist iframe!
      await host.page.evaluate(() => {
        (window as typeof window & { __setHidden?: (v: boolean) => void }).__setHidden?.(false);
      });
      await host.page.waitForTimeout(200);
      const seqSnap = await host.page.evaluate(() => {
        const list = (window as unknown as { __scWidgets: Array<{ skipCalls: number[]; paused: boolean }> }).__scWidgets;
        const stats = (window as unknown as { __kaStats: { pauseEvents: number } }).__kaStats;
        const w = window as typeof window & { __msPausedDrops?: number };
        const ka = document.getElementById('keepalive-audio') as HTMLAudioElement | null;
        return {
          widgetCount: list.length,
          skipCalls: list[0].skipCalls,
          paused: list[0].paused,
          keepalivePaused: Boolean(ka?.paused),
          keepalivePauseEvents: stats.pauseEvents,
          msPausedDrops: w.__msPausedDrops || 0,
        };
      });
      expect(seqSnap.widgetCount).toBe(1);
      expect(seqSnap.skipCalls).toEqual([1]);
      expect(seqSnap.paused).toBe(false);
      expect(seqSnap.keepalivePaused).toBe(false);
      expect(seqSnap.keepalivePauseEvents).toBe(0);
      expect(seqSnap.msPausedDrops).toBe(0);

      // Part B2: Genuine widget-9.js drift (O() -> playNext() moving BOTH getCurrentSound() and PLAY
      // onto an unintended track while room still expects 100002) MUST be paused immediately!
      await host.page.evaluate(() => {
        const list = (window as unknown as {
          __scWidgets: Array<{ __simulateInternalDriftToWrongTrack: (idx: number) => void }>;
        }).__scWidgets;
        list[0].__simulateInternalDriftToWrongTrack(55);
      });
      await host.page.waitForFunction(() => {
        const list = (window as unknown as { __scWidgets?: Array<{ paused: boolean; currentSoundId: number }> }).__scWidgets;
        return Boolean(list?.[0] && list[0].currentSoundId === 100003 && list[0].paused);
      }, { timeout: 5000 });

      // Part B3: Large-playlist (>50-track) on-demand stub hydration: Awake sits at stub index 55
      // and ONLY hydrates after widget.skip(55) poke! Playing Awake MUST poke skip(55), hydrate it,
      // and play it in the SAME playlist widget with ZERO widget.load() fallback!
      await host.page.evaluate(async () => {
        const sock = (window as unknown as { __jukeboxSocket: { emit: (e: string, p: unknown, cb: (r: unknown) => void) => void } }).__jukeboxSocket;
        const items = [...document.querySelectorAll('#queue-list .queue-item')];
        const awake = items.find((el) => el.querySelector('.q-title')?.textContent?.includes('Awake')) as HTMLElement | undefined;
        await new Promise((resolve) => sock.emit('queue:play', { itemId: awake?.dataset.id }, resolve));
      });
      await expect(host.page.locator('#now-title')).toHaveText('Awake', { timeout: 10_000 });
      await host.page.waitForFunction(() => {
        const list = (window as unknown as {
          __scWidgets?: Array<{ awakeHydrated: boolean; currentSoundId: number; paused: boolean; position: number }>;
        }).__scWidgets;
        return Boolean(list?.[0] && list[0].awakeHydrated && list[0].currentSoundId === 100003 && !list[0].paused && list[0].position >= 2000);
      }, { timeout: 10_000 });
      const stubHydrateSnap = await host.page.evaluate(() => {
        const list = (window as unknown as {
          __scWidgets: Array<{ loadCalls: string[]; skipCalls: number[]; awakeHydrated: boolean }>;
        }).__scWidgets;
        return {
          widgetCount: list.length,
          loadCalls: list[0].loadCalls,
          skipCalls: list[0].skipCalls,
          awakeHydrated: list[0].awakeHydrated,
        };
      });
      expect(stubHydrateSnap.widgetCount).toBe(1);
      expect(stubHydrateSnap.loadCalls).toEqual([]);
      expect(stubHydrateSnap.awakeHydrated).toBe(true);
      expect(stubHydrateSnap.skipCalls.filter((idx) => idx === 55)).toHaveLength(2);

      // Part C: Hidden transient proxy resolve-error -> scheduleNativeRecovery -> scheduleNativeBackgroundRetry:
      // #keepalive-audio AND navigator.mediaSession.playbackState MUST stay 'playing' across retries,
      // INCLUDING when a concurrent room:state render/syncWakeLock runs MID-AWAIT during resolveTrackMedia!
      resolveMode = 'native-transient-fail';
      await addLink(host.page, 'https://www.youtube.com/watch?v=aqz-KE-bpKQ');
      await addLink(host.page, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');
      // Play Big Buck Bunny (native WAV) right away.
      await host.page.evaluate(async () => {
        const sock = (window as unknown as { __jukeboxSocket: { emit: (e: string, p: unknown, cb: (r: unknown) => void) => void } }).__jukeboxSocket;
        const items = [...document.querySelectorAll('#queue-list .queue-item')];
        const bbb = items.find((el) => el.querySelector('.q-title')?.textContent?.includes('Big Buck Bunny')) as HTMLElement | undefined;
        await new Promise((resolve) => sock.emit('queue:play', { itemId: bbb?.dataset.id }, resolve));
      });
      await expect(host.page.locator('#now-title')).toHaveText('Big Buck Bunny', { timeout: 10_000 });
      await host.page.waitForFunction(() => {
        const nativeEl = document.getElementById('native-audio') as HTMLAudioElement | null;
        const ka = document.getElementById('keepalive-audio') as HTMLAudioElement | null;
        return Boolean(nativeEl && !nativeEl.paused && ka && !ka.paused);
      }, { timeout: 10_000 });

      // Lock screen, reset counters, and skip to Track 2!
      await host.page.evaluate(async () => {
        const w = window as typeof window & {
          __setHidden?: (v: boolean) => void;
          __kaStats: { pauseEvents: number };
          __msPausedDrops?: number;
          __jukeboxSocket: { emit: (e: string, p: unknown, cb: (r: unknown) => void) => void };
        };
        w.__kaStats.pauseEvents = 0;
        w.__msPausedDrops = 0;
        w.__setHidden?.(true);
        const items = [...document.querySelectorAll('#queue-list .queue-item')];
        const rick = items.find((el) => el.querySelector('.q-title')?.textContent?.includes('Never Gonna Give You Up')) as HTMLElement | undefined;
        await new Promise((resolve) => w.__jukeboxSocket.emit('queue:play', { itemId: rick?.dataset.id }, resolve));
      });

      await expect(host.page.locator('#now-title')).toHaveText('Never Gonna Give You Up', { timeout: 10_000 });
      // Trigger a room state update from guest MID-AWAIT during hidden resolve retries so
      // host render() -> syncWakeLock() runs while loadNativeTrack awaits resolveTrackMedia()!
      await guest.page.evaluate(async () => {
        const sock = (window as unknown as { __jukeboxSocket: { emit: (e: string, p: unknown, cb: (r: unknown) => void) => void } }).__jukeboxSocket;
        await new Promise((resolve) => sock.emit('queue:shuffle', { enabled: true }, resolve));
      });
      // Wait through attempts 1 (immediate), 2 (+700ms), and 3 (+1800ms -> enters scheduleNativeBackgroundRetry)!
      await expect.poll(() => track2HiddenResolveAttempts, { timeout: 10_000 }).toBeGreaterThanOrEqual(3);
      await host.page.waitForTimeout(200);

      const duringRetrySnap = await host.page.evaluate(() => {
        const ka = document.getElementById('keepalive-audio') as HTMLAudioElement | null;
        const w = window as typeof window & {
          __kaStats: { pauseEvents: number };
          __msPausedDrops?: number;
        };
        return {
          hidden: document.hidden,
          keepalivePaused: Boolean(ka?.paused),
          keepalivePauseEvents: w.__kaStats.pauseEvents,
          msPlaybackState: 'mediaSession' in navigator ? navigator.mediaSession.playbackState : 'playing',
          msPausedDuringRetry: w.__msPausedDrops || 0,
        };
      });
      expect(duringRetrySnap.hidden).toBe(true);
      expect(duringRetrySnap.keepalivePaused).toBe(false);
      expect(duringRetrySnap.keepalivePauseEvents).toBe(0);
      expect(duringRetrySnap.msPlaybackState).toBe('playing');
      expect(duringRetrySnap.msPausedDuringRetry).toBe(0);

      // Network recovers while STILL hidden -> next attempt succeeds and plays Track 2 with zero keepalive drops!
      failTrack2 = false;
      await host.page.evaluate(() => {
        window.dispatchEvent(new Event('online'));
      });
      await host.page.waitForFunction(() => {
        const nativeEl = document.getElementById('native-audio') as HTMLAudioElement | null;
        const ka = document.getElementById('keepalive-audio') as HTMLAudioElement | null;
        return Boolean(
          nativeEl
          && (nativeEl.getAttribute('src') || '').includes('/api/media/stream-test/t2.wav')
          && !nativeEl.paused
          && ka
          && !ka.paused,
        );
      }, { timeout: 10_000 });

      const afterRecoverySnap = await host.page.evaluate(() => {
        const w = window as typeof window & {
          __kaStats: { pauseEvents: number };
          __msPausedDrops?: number;
        };
        return {
          keepalivePauseEvents: w.__kaStats.pauseEvents,
          msPausedDuringRetry: w.__msPausedDrops || 0,
        };
      });
      expect(afterRecoverySnap.keepalivePauseEvents).toBe(0);
      expect(afterRecoverySnap.msPausedDuringRetry).toBe(0);
      expect(errors).toEqual([]);
    } finally {
      await closeSession(guest.context);
      await closeSession(host.context);
    }
  });

  test('warns before adding standalone DRM-only SoundCloud tracks and lets users accept YouTube match, keep SoundCloud, or cancel', async ({
    browser,
  }) => {
    const host = await newSession(browser);
    const errors: string[] = [];
    host.page.on('pageerror', (e) => errors.push(e.message));

    try {
      await startRoom(host.page, 'Kay');

      // 1. Non-DRM SoundCloud track queues immediately with no DRM modal.
      await host.page.fill('#add-input', 'https://soundcloud.com/forss/flickermood');
      await host.page.click('#add-btn');
      await expect(host.page.locator('#now-title')).toContainText('Flickermood');
      await expect(host.page.locator('#drm-modal')).toBeHidden();

      // 2. Standalone DRM SoundCloud track WITH a YouTube proposal opens the modal before queuing.
      const drmUrl = 'https://soundcloud.com/fixture/drm-track-solo';
      await host.page.fill('#add-input', drmUrl);
      await host.page.click('#add-btn');

      await expect(host.page.locator('#drm-modal')).toBeVisible();
      await expect(host.page.locator('#drm-title')).toContainText('screen is off');
      await expect(host.page.locator('#drm-body')).toContainText('DRM');
      await expect(host.page.locator('#drm-track-meta')).toBeVisible();
      await expect(host.page.locator('#drm-suggestion')).toBeVisible();
      await expect(host.page.locator('#drm-suggest-title')).toContainText('Never Gonna Give You Up');
      await expect(host.page.locator('#drm-suggest-meta')).toContainText('Rick Astley · 3:33');
      await expect(host.page.locator('#drm-use-youtube')).toBeVisible();
      await expect(host.page.locator('#drm-confirm')).toContainText('Add SoundCloud anyway');
      // Nothing added to the queue yet.
      await expect(host.page.locator('#queue-list .queue-item')).toHaveCount(0);

      // 3. Cancel closes modal, preserves input URL, and leaves queue unchanged.
      await host.page.click('#drm-cancel');
      await expect(host.page.locator('#drm-modal')).toBeHidden();
      await expect(host.page.locator('#add-input')).toHaveValue(drmUrl);
      await expect(host.page.locator('#queue-list .queue-item')).toHaveCount(0);

      // 4. Re-submit and press Escape -> also cancels cleanly.
      await host.page.click('#add-btn');
      await expect(host.page.locator('#drm-modal')).toBeVisible();
      await host.page.keyboard.press('Escape');
      await expect(host.page.locator('#drm-modal')).toBeHidden();
      await expect(host.page.locator('#queue-list .queue-item')).toHaveCount(0);

      // 5. Re-submit and deny proposal ("Add SoundCloud anyway") -> queues the original SoundCloud track.
      await host.page.click('#add-btn');
      await expect(host.page.locator('#drm-modal')).toBeVisible();
      await host.page.click('#drm-confirm');
      await expect(host.page.locator('#drm-modal')).toBeHidden();
      await expect(host.page.locator('#add-input')).toHaveValue('');
      await expect(host.page.locator('#queue-list .queue-item')).toHaveCount(1);
      await expect(host.page.locator('#queue-list .queue-item').first()).toContainText('SoundCloud');

      // 6. Second DRM track WITH YouTube proposal -> accept proposal ("Use YouTube version") queues YouTube track instead!
      await host.page.fill('#add-input', 'https://soundcloud.com/fixture/drm-track-accept-yt');
      await host.page.click('#add-btn');
      await expect(host.page.locator('#drm-modal')).toBeVisible();
      await expect(host.page.locator('#drm-suggestion')).toBeVisible();
      await host.page.click('#drm-use-youtube');
      await expect(host.page.locator('#drm-modal')).toBeHidden();
      await expect(host.page.locator('#add-input')).toHaveValue('');
      await expect(host.page.locator('#queue-list .queue-item')).toHaveCount(2);
      await expect(host.page.locator('#queue-list .queue-item').nth(1)).toContainText('Never Gonna Give You Up');

      // 7. DRM track with NO YouTube match hides suggestion card and falls back to primary "Add anyway".
      await host.page.fill('#add-input', 'https://soundcloud.com/fixture/drm-track-nomatch');
      await host.page.click('#add-btn');
      await expect(host.page.locator('#drm-modal')).toBeVisible();
      await expect(host.page.locator('#drm-suggestion')).toBeHidden();
      await expect(host.page.locator('#drm-confirm')).toContainText('Add anyway');
      await host.page.click('#drm-cancel');
      await expect(host.page.locator('#drm-modal')).toBeHidden();

      // 8. SoundCloud playlist containing DRM tracks is rejected cleanly (while non-DRM SoundCloud playlists still work).
      await host.page.fill('#add-input', 'https://soundcloud.com/fixture/sets/drm-album');
      await host.page.click('#add-btn');
      await expect(host.page.locator('#drm-modal')).toBeHidden();
      await expect(host.page.locator('#add-error')).toBeVisible();
      await expect(host.page.locator('#add-error')).toContainText('DRM');
      await expect(host.page.locator('#queue-list .queue-item')).toHaveCount(2);

      // Non-DRM SoundCloud playlist still queues normally.
      await host.page.fill('#add-input', 'https://soundcloud.com/forss/sets/soulhack');
      await host.page.click('#add-btn');
      await expect(host.page.locator('#add-error')).toBeHidden();
      await expect(host.page.locator('#queue-list .queue-item')).toHaveCount(4);

      expect(errors).toEqual([]);
    } finally {
      await closeSession(host.context);
    }
  });

  test('searches YouTube from the room input, queues results across clients, updates queued badges live, and handles keyboard and errors', async ({
    browser,
  }) => {
    const host = await newSession(browser);
    const guest = await newSession(browser);
    const errors: string[] = [];
    host.page.on('pageerror', (e) => errors.push(e.message));
    guest.page.on('pageerror', (e) => errors.push(e.message));

    try {
      const code = await startRoom(host.page, 'SearchHost');
      await joinRoom(guest.page, code, 'SearchGuest');

      // 1. Typing a search query switches #add-btn to Search YouTube; pressing Enter lists matches.
      await expect(host.page.locator('#add-btn')).toHaveAttribute('aria-label', en.room.addToQueue);
      await host.page.locator('#add-input').fill('rick astley');
      await expect(host.page.locator('#add-btn')).toHaveAttribute('aria-label', en.room.searchYoutube);
      await host.page.locator('#add-input').press('Enter');

      await expect(host.page.locator('#search-results')).toBeVisible();
      await expect(host.page.locator('#search-results-heading')).toContainText('rick astley');
      const rickResult = host.page.locator('#search-results-list .sr-item').first();
      await expect(rickResult).toContainText('Never Gonna Give You Up');
      await expect(rickResult).toContainText('Rick Astley · 3:33');

      // 2. Clicking a search result queues it on both clients, closes results, and resets input + button.
      await rickResult.click();
      await expect(host.page.locator('#search-results')).toBeHidden();
      await expect(host.page.locator('#add-input')).toHaveValue('');
      await expect(host.page.locator('#add-btn')).toHaveAttribute('aria-label', en.room.addToQueue);
      await expect(host.page.locator('#now-title')).toHaveText(VIDEO_B_TITLE);
      await expect(guest.page.locator('#now-title')).toHaveText(VIDEO_B_TITLE);

      // 3. Guest searches multiple results and navigates with ArrowDown, ArrowUp, and Escape.
      await guest.page.locator('#add-input').fill('jukebox');
      await guest.page.locator('#add-btn').click();
      await expect(guest.page.locator('#search-results-list .sr-item')).toHaveCount(5);

      await guest.page.locator('#add-input').focus();
      await guest.page.keyboard.press('ArrowDown');
      await expect(guest.page.locator('#search-results-list .sr-item').nth(0)).toBeFocused();
      await guest.page.keyboard.press('ArrowDown');
      await expect(guest.page.locator('#search-results-list .sr-item').nth(1)).toBeFocused();
      await guest.page.keyboard.press('ArrowUp');
      await expect(guest.page.locator('#search-results-list .sr-item').nth(0)).toBeFocused();
      await guest.page.keyboard.press('ArrowUp');
      await expect(guest.page.locator('#add-input')).toBeFocused();
      await guest.page.keyboard.press('Escape');
      await expect(guest.page.locator('#search-results')).toBeHidden();

      // 4. Live queued-state update: while guest views search results, host queues one of the videos.
      await guest.page.locator('#add-btn').click();
      const firstJukebox = guest.page.locator('#search-results-list .sr-item').nth(0);
      const secondJukebox = guest.page.locator('#search-results-list .sr-item').nth(1);
      await expect(firstJukebox).toBeEnabled();

      await addLink(host.page, 'https://www.youtube.com/watch?v=ytpl0000001');
      await expect(firstJukebox).toBeDisabled();
      await expect(firstJukebox).toHaveClass(/is-queued/);
      await expect(firstJukebox).toContainText(en.room.searchInQueue);
      await expect(secondJukebox).toBeEnabled();

      // Guest queues the second track from the still-open results.
      await secondJukebox.click();
      await expect(guest.page.locator('#search-results')).toBeHidden();
      await expect(host.page.locator('#queue-list .queue-item .q-title')).toHaveText([
        'Midnight Cruiser',
        'Neon Horizon',
      ]);

      // 5. Live stream results show the Live label; close button hides results and restores focus.
      await host.page.locator('#add-input').fill('developers live');
      await host.page.locator('#add-btn').click();
      await expect(host.page.locator('#search-results-list .sr-item').first()).toContainText('Google Developers · Live');
      await host.page.locator('#search-close').click();
      await expect(host.page.locator('#search-results')).toBeHidden();
      await expect(host.page.locator('#add-input')).toBeFocused();

      // 6. Plain 11-letter word ("soundgarden") searches YouTube instead of failing as a bare video ID.
      await host.page.locator('#add-input').fill('soundgarden');
      await host.page.locator('#add-btn').click();
      await expect(host.page.locator('#search-results')).toBeVisible();
      await expect(host.page.locator('#search-status')).toContainText('No YouTube results for "soundgarden".');
      await expect(host.page.locator('#add-error')).toBeHidden();

      // 7. Unsupported URL shows an error instead of searching YouTube.
      await host.page.locator('#add-input').fill('https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT');
      await host.page.locator('#add-btn').click();
      await expect(host.page.locator('#search-results')).toBeHidden();
      await expect(host.page.locator('#add-error')).toContainText('YouTube or SoundCloud');

      // 8. Search error closes results and reports the error cleanly.
      await host.page.locator('#add-input').fill('__search_error__');
      await host.page.locator('#add-btn').click();
      await expect(host.page.locator('#search-results')).toBeHidden();
      await expect(host.page.locator('#add-error')).toBeVisible();

      // 9. When adding a picked result fails via keyboard, results stay open and focus recovers cleanly.
      await host.page.locator('#add-input').fill('__search_add_fail__');
      await host.page.locator('#add-btn').click();
      await expect(host.page.locator('#search-results-list .sr-item')).toHaveCount(2);
      await host.page.locator('#add-input').focus();
      await host.page.keyboard.press('ArrowDown');
      await expect(host.page.locator('#search-results-list .sr-item').nth(0)).toBeFocused();
      await host.page.keyboard.press('Enter');
      await expect(host.page.locator('#add-error')).toContainText(/unavailable|private/i);
      await expect(host.page.locator('#search-results')).toBeVisible();
      await expect(host.page.locator('#search-results-list .sr-item').nth(0)).toBeFocused();
      await host.page.locator('#search-results-list .sr-item').nth(1).click();
      await expect(host.page.locator('#search-results')).toBeHidden();
      await expect(host.page.locator('#queue-list .queue-item .q-title').last()).toHaveText(VIDEO_A_TITLE);

      // 10. Escape closes higher-priority overlays (presence popover / rename modal) without closing open search results.
      await host.page.locator('#add-input').fill('jukebox');
      await host.page.locator('#add-btn').click();
      await expect(host.page.locator('#search-results')).toBeVisible();
      await host.page.locator('#presence button').first().click();
      await expect(host.page.locator('#presence-popover')).toBeVisible();
      await host.page.keyboard.press('Escape');
      await expect(host.page.locator('#presence-popover')).toBeHidden();
      await expect(host.page.locator('#search-results')).toBeVisible();

      await host.page.locator('#presence button').first().click();
      await host.page.locator('#presence-popover button').first().click();
      await expect(host.page.locator('#name-modal')).toBeVisible();
      await host.page.keyboard.press('Escape');
      await expect(host.page.locator('#name-modal')).toBeHidden();
      await expect(host.page.locator('#search-results')).toBeVisible();

      // 11. Typing a valid or unsupported link while search results are open closes the stale results immediately.
      await host.page.locator('#add-input').fill('https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT');
      await expect(host.page.locator('#search-results')).toBeHidden();
      await expect(host.page.locator('#add-btn')).toHaveAttribute('aria-label', en.room.addToQueue);

      await host.page.locator('#add-input').fill('jukebox');
      await host.page.locator('#add-btn').click();
      await expect(host.page.locator('#search-results')).toBeVisible();
      await host.page.locator('#add-input').fill('https://www.youtube.com/watch?v=ytpl0000003');
      await expect(host.page.locator('#search-results')).toBeHidden();
      await expect(host.page.locator('#add-btn')).toHaveAttribute('aria-label', en.room.addToQueue);

      expect(errors).toEqual([]);
    } finally {
      await closeSession(host.context);
      await closeSession(guest.context);
    }
  });
});
