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
});
