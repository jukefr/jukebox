import { describe, expect, test } from 'bun:test';

import {
  FALLBACK_VIDEO_MP4,
  FALLBACK_VIDEO_WEBM,
  createWakeLockController,
  shouldHoldWakeLock,
} from '../public/js/wake-lock.js';

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason?: unknown) => void;
}

function deferred<T = void>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function createFakeSentinel() {
  const listeners = new Map<string, Set<() => void>>();
  let released = false;
  let releaseCalls = 0;

  return {
    get released() {
      return released;
    },
    get releaseCalls() {
      return releaseCalls;
    },
    addEventListener(event: string, fn: () => void) {
      let set = listeners.get(event);
      if (!set) {
        set = new Set();
        listeners.set(event, set);
      }
      set.add(fn);
    },
    fireExternalRelease() {
      released = true;
      for (const fn of [...(listeners.get('release') || [])]) {
        listeners.get('release')?.delete(fn);
        fn();
      }
    },
    async release() {
      releaseCalls += 1;
      released = true;
      for (const fn of [...(listeners.get('release') || [])]) {
        listeners.get('release')?.delete(fn);
        fn();
      }
    },
  };
}

function createFakeVideo(playImpl?: () => Promise<void> | void) {
  const listeners = new Map<string, Set<() => void>>();
  let paused = true;
  let playCalls = 0;
  let pauseCalls = 0;
  let removed = false;
  let childrenCleared = false;
  let currentTime = 0;

  const video = {
    get paused() {
      return paused;
    },
    set paused(v: boolean) {
      paused = v;
    },
    get currentTime() {
      return currentTime;
    },
    set currentTime(v: number) {
      currentTime = v;
    },
    get playCalls() {
      return playCalls;
    },
    get pauseCalls() {
      return pauseCalls;
    },
    get removed() {
      return removed;
    },
    get childrenCleared() {
      return childrenCleared;
    },
    addEventListener(event: string, fn: () => void) {
      let set = listeners.get(event);
      if (!set) {
        set = new Set();
        listeners.set(event, set);
      }
      set.add(fn);
    },
    dispatch(event: string) {
      for (const fn of [...(listeners.get(event) || [])]) fn();
    },
    play() {
      playCalls += 1;
      const result = playImpl ? playImpl() : Promise.resolve();
      if (result && typeof (result as Promise<void>).then === 'function') {
        return (result as Promise<void>).then(() => {
          paused = false;
        });
      }
      paused = false;
      return result;
    },
    pause() {
      pauseCalls += 1;
      paused = true;
      for (const fn of [...(listeners.get('pause') || [])]) fn();
    },
    fireExternalPause() {
      paused = true;
      for (const fn of [...(listeners.get('pause') || [])]) fn();
    },
    removeAttribute() {},
    replaceChildren() {
      childrenCleared = true;
    },
    load() {},
    remove() {
      removed = true;
    },
  };

  return video;
}

const flush = () => new Promise((r) => setTimeout(r, 0));

describe('shouldHoldWakeLock', () => {
  test('holds while active and visible, releases when paused, hidden, empty, or opted out', () => {
    expect(shouldHoldWakeLock({
      enabled: true,
      joined: true,
      hasTrack: true,
      isPlaying: true,
      roomPlaying: true,
      isHost: true,
      hidden: false,
    })).toBe(true);

    // Holds across track transitions / buffering while room playback is active.
    expect(shouldHoldWakeLock({
      enabled: true,
      joined: true,
      hasTrack: true,
      isPlaying: false,
      roomPlaying: true,
      isHost: true,
      hostLocalPause: false,
      hidden: false,
    })).toBe(true);
    expect(shouldHoldWakeLock({
      enabled: true,
      joined: true,
      hasTrack: true,
      isPlaying: false,
      roomPlaying: true,
      isHost: false,
      guestLocalPause: false,
      hidden: false,
    })).toBe(true);

    // Opt-out, hidden, unjoined, or empty room releases wake lock.
    expect(shouldHoldWakeLock({ enabled: false, joined: true, hasTrack: true, isPlaying: true, roomPlaying: true })).toBe(false);
    expect(shouldHoldWakeLock({ enabled: true, joined: false, hasTrack: true, isPlaying: true, roomPlaying: true })).toBe(false);
    expect(shouldHoldWakeLock({ enabled: true, joined: true, hasTrack: false, isPlaying: true, roomPlaying: true })).toBe(false);
    expect(shouldHoldWakeLock({ enabled: true, joined: true, hasTrack: true, isPlaying: true, roomPlaying: true, hidden: true })).toBe(false);

    // Room paused or local pause releases wake lock.
    expect(shouldHoldWakeLock({ enabled: true, joined: true, hasTrack: true, isPlaying: false, roomPlaying: false, isHost: true })).toBe(false);
    expect(shouldHoldWakeLock({ enabled: true, joined: true, hasTrack: true, isPlaying: false, roomPlaying: true, isHost: true, hostLocalPause: true })).toBe(false);
    expect(shouldHoldWakeLock({ enabled: true, joined: true, hasTrack: true, isPlaying: false, roomPlaying: true, isHost: false, guestLocalPause: true })).toBe(false);

    // Track end holds across queued transition when advance is possible,
    // and releases when queue is empty or client/host cannot advance.
    expect(shouldHoldWakeLock({ enabled: true, joined: true, hasTrack: true, isPlaying: false, roomPlaying: true, isHost: true, trackEnded: true, canAdvance: true })).toBe(true);
    expect(shouldHoldWakeLock({ enabled: true, joined: true, hasTrack: true, isPlaying: false, roomPlaying: true, isHost: true, trackEnded: true, canAdvance: false })).toBe(false);
    expect(shouldHoldWakeLock({ enabled: true, joined: true, hasTrack: true, isPlaying: false, roomPlaying: true, isHost: false, trackEnded: true, canAdvance: false })).toBe(false);
  });
});

describe('embedded fallback video data URIs', () => {
  test('contain valid MP4 and WebM headers', () => {
    const mp4Bytes = Buffer.from(FALLBACK_VIDEO_MP4.split(',')[1], 'base64');
    expect(mp4Bytes.subarray(4, 8).toString('ascii')).toBe('ftyp');

    const webmBytes = Buffer.from(FALLBACK_VIDEO_WEBM.split(',')[1], 'base64');
    expect(webmBytes[0]).toBe(0x1a);
    expect(webmBytes[1]).toBe(0x45);
    expect(webmBytes[2]).toBe(0xdf);
    expect(webmBytes[3]).toBe(0xa3);
  });
});

describe('createWakeLockController', () => {
  test('acquires and releases native Screen Wake Lock without creating fallback video', async () => {
    const sentinel = createFakeSentinel();
    let requestCalls = 0;
    let fallbackCreated = false;
    const events: Array<{ active: boolean; mode: string }> = [];

    const controller = createWakeLockController({
      navigatorObj: {
        wakeLock: {
          request: async (type: string) => {
            expect(type).toBe('screen');
            requestCalls += 1;
            return sentinel;
          },
        },
      },
      documentObj: { hidden: false },
      createFallbackVideo: () => {
        fallbackCreated = true;
        return createFakeVideo();
      },
      onChange: (state: { active: boolean; mode: string }) => events.push(state),
    });

    controller.sync(true);
    // Repeated calls while in-flight must not spawn duplicate requests.
    controller.sync(true);
    await flush();

    expect(requestCalls).toBe(1);
    expect(fallbackCreated).toBe(false);
    expect(controller.isActive()).toBe(true);
    expect(controller.getMode()).toBe('native');
    expect(events.at(-1)).toMatchObject({ active: true, mode: 'native' });

    // Repeated calls while active must be a no-op.
    controller.sync(true);
    await flush();
    expect(requestCalls).toBe(1);

    controller.sync(false);
    await flush();

    expect(sentinel.releaseCalls).toBe(1);
    expect(controller.isActive()).toBe(false);
    expect(controller.getMode()).toBe('none');
    expect(controller.needsUserGesture()).toBe(false);
  });

  test('releases late-resolving sentinel if cancelled or re-toggled while request is in flight', async () => {
    const req1 = deferred<ReturnType<typeof createFakeSentinel>>();
    const req2 = deferred<ReturnType<typeof createFakeSentinel>>();
    const sent1 = createFakeSentinel();
    const sent2 = createFakeSentinel();
    const queue = [req1.promise, req2.promise];

    const controller = createWakeLockController({
      navigatorObj: {
        wakeLock: {
          request: () => queue.shift()!,
        },
      },
      documentObj: { hidden: false },
    });

    controller.sync(true);
    controller.sync(false);
    controller.sync(true);

    // First stale request resolves after toggle off/on — must be released immediately.
    req1.resolve(sent1);
    await flush();
    expect(sent1.releaseCalls).toBe(1);
    expect(controller.isActive()).toBe(false);

    // Second request resolves — must become active.
    req2.resolve(sent2);
    await flush();
    expect(sent2.releaseCalls).toBe(0);
    expect(controller.isActive()).toBe(true);
    expect(controller.getMode()).toBe('native');
  });

  test('releases on document.hidden and re-acquires when returning to foreground', async () => {
    const sentinels = [createFakeSentinel(), createFakeSentinel()];
    let idx = 0;
    const doc = { hidden: false };

    const controller = createWakeLockController({
      navigatorObj: {
        wakeLock: {
          request: async () => sentinels[idx++],
        },
      },
      documentObj: doc,
    });

    controller.sync(true);
    await flush();
    expect(controller.isActive()).toBe(true);

    doc.hidden = true;
    controller.sync(false);
    await flush();
    expect(sentinels[0].releaseCalls).toBe(1);
    expect(controller.isActive()).toBe(false);

    doc.hidden = false;
    controller.sync(true);
    await flush();
    expect(idx).toBe(2);
    expect(controller.isActive()).toBe(true);
    expect(controller.getMode()).toBe('native');
  });

  test('handles external OS sentinel release without looping and re-acquires on user gesture', async () => {
    const sentinels = [createFakeSentinel(), createFakeSentinel()];
    let idx = 0;

    const controller = createWakeLockController({
      navigatorObj: {
        wakeLock: {
          request: async () => sentinels[idx++],
        },
      },
      documentObj: { hidden: false },
    });

    controller.sync(true);
    await flush();
    expect(controller.isActive()).toBe(true);

    sentinels[0].fireExternalRelease();
    expect(controller.isActive()).toBe(false);
    expect(controller.needsUserGesture()).toBe(true);

    // Non-gesture sync while desired stayed true must not spam retries.
    controller.sync(true);
    await flush();
    expect(idx).toBe(1);

    // User gesture cleanly re-acquires.
    controller.onUserGesture();
    await flush();
    expect(idx).toBe(2);
    expect(controller.isActive()).toBe(true);
  });

  test('falls back to muted video synchronously when navigator.wakeLock is unavailable', async () => {
    const video = createFakeVideo();
    const doc = { hidden: false };

    const controller = createWakeLockController({
      navigatorObj: {},
      documentObj: doc,
      createFallbackVideo: () => video,
    });

    controller.sync(true);
    // Video play was started synchronously inside sync() — critical for iOS gesture activation.
    expect(video.playCalls).toBe(1);
    await flush();

    expect(controller.isActive()).toBe(true);
    expect(controller.getMode()).toBe('video');

    doc.hidden = true;
    controller.sync(false);
    expect(video.paused).toBe(true);
    expect(controller.isActive()).toBe(false);

    doc.hidden = false;
    controller.sync(true);
    await flush();
    expect(video.playCalls).toBe(2);
    expect(controller.isActive()).toBe(true);
  });

  test('falls back to muted video when native wakeLock rejects, and uses synchronous video retry on subsequent gesture', async () => {
    let failVideo = true;
    let nativeCalls = 0;
    const video = createFakeVideo(() => (failVideo ? Promise.reject(new Error('NotAllowedError')) : Promise.resolve()));

    const controller = createWakeLockController({
      navigatorObj: {
        wakeLock: {
          request: async () => {
            nativeCalls += 1;
            throw new Error('NotAllowedError');
          },
        },
      },
      documentObj: { hidden: false },
      createFallbackVideo: () => video,
    });

    // First attempt on load: native fails -> video fails -> awaits gesture.
    controller.sync(true);
    await flush();
    expect(nativeCalls).toBe(1);
    expect(video.playCalls).toBe(1);
    expect(controller.isActive()).toBe(false);
    expect(controller.needsUserGesture()).toBe(true);

    // Repeated non-gesture sync does not spam.
    controller.sync(true);
    await flush();
    expect(nativeCalls).toBe(1);
    expect(video.playCalls).toBe(1);

    // First user gesture: native still rejects (marks nativeFailedInGesture) -> video fails once more.
    controller.onUserGesture();
    await flush();
    expect(nativeCalls).toBe(2);
    expect(video.playCalls).toBe(2);

    // Second user gesture: skips doomed async native wakeLock and invokes video.play() synchronously.
    failVideo = false;
    controller.onUserGesture();
    expect(nativeCalls).toBe(2);
    expect(video.playCalls).toBe(3);
    await flush();
    expect(controller.isActive()).toBe(true);
    expect(controller.getMode()).toBe('video');
  });

  test('pauses fallback video if sync(false) happens before play() promise resolves, and cleans up on dispose()', async () => {
    const playDeferred = deferred<void>();
    const video = createFakeVideo(() => playDeferred.promise);

    const controller = createWakeLockController({
      navigatorObj: {},
      documentObj: { hidden: false },
      createFallbackVideo: () => video,
    });

    controller.sync(true);
    controller.sync(false);
    playDeferred.resolve();
    await flush();

    expect(video.paused).toBe(true);
    expect(controller.isActive()).toBe(false);

    controller.dispose();
    expect(video.removed).toBe(true);
    expect(video.childrenCleared).toBe(true);

    // Sync after dispose is ignored.
    const callsBefore = video.playCalls;
    controller.sync(true);
    expect(video.playCalls).toBe(callsBefore);
  });

  test('reconciles silently released sentinels, already-released requests, and paused fallback videos', async () => {
    const silentSentinel = {
      released: false,
      addEventListener() {},
      async release() {
        this.released = true;
      },
    };
    const alreadyReleased = {
      released: true,
      addEventListener() {},
      async release() {},
    };
    const freshSentinel = createFakeSentinel();
    const queue = [silentSentinel, freshSentinel];
    const events: Array<{ active: boolean; mode: string; needsGesture: boolean }> = [];

    const controller = createWakeLockController({
      navigatorObj: {
        wakeLock: {
          request: async () => queue.shift()!,
        },
      },
      documentObj: { hidden: false },
      onChange: (state: { active: boolean; mode: string; needsGesture: boolean }) => events.push(state),
    });

    controller.sync(true);
    await flush();
    expect(controller.isActive()).toBe(true);

    // OS drops sentinel without firing 'release'.
    silentSentinel.released = true;
    expect(controller.isActive()).toBe(false);
    expect(controller.getMode()).toBe('none');
    expect(controller.needsUserGesture()).toBe(true);

    // User gesture reconciles stale state and acquires a fresh sentinel.
    controller.onUserGesture();
    await flush();
    expect(controller.isActive()).toBe(true);
    expect(controller.getMode()).toBe('native');

    // If native request resolves with an already-released sentinel, fall back to video.
    const fallbackVideo = createFakeVideo();
    const fallbackController = createWakeLockController({
      navigatorObj: {
        wakeLock: {
          request: async () => alreadyReleased,
        },
      },
      documentObj: { hidden: false },
      createFallbackVideo: () => fallbackVideo,
    });
    fallbackController.sync(true);
    await flush();
    expect(fallbackController.isActive()).toBe(true);
    expect(fallbackController.getMode()).toBe('video');

    // If video.play() resolves while video is already paused, do not falsely report active.
    const pausedVideo = createFakeVideo();
    pausedVideo.play = () => Promise.resolve(); // leaves paused = true
    const needsGestureEvents: boolean[] = [];
    const pausedController = createWakeLockController({
      navigatorObj: {},
      documentObj: { hidden: false },
      createFallbackVideo: () => pausedVideo,
      onChange: (state: { needsGesture: boolean }) => needsGestureEvents.push(state.needsGesture),
    });
    pausedController.sync(true);
    await flush();
    expect(pausedController.isActive()).toBe(false);
    expect(pausedController.needsUserGesture()).toBe(true);
    expect(needsGestureEvents).toContain(true);
  });

  test('rewinds fallback video before loop boundary on timeupdate and replays on ended', async () => {
    const video = createFakeVideo();
    const controller = createWakeLockController({
      navigatorObj: {},
      documentObj: { hidden: false },
      createFallbackVideo: () => video,
    });

    controller.sync(true);
    await flush();
    expect(controller.isActive()).toBe(true);

    video.currentTime = 7.2;
    video.dispatch('timeupdate');
    expect(video.currentTime).toBe(0);

    const callsBeforeEnded = video.playCalls;
    video.currentTime = 10;
    video.dispatch('ended');
    expect(video.currentTime).toBe(0);
    expect(video.playCalls).toBe(callsBeforeEnded + 1);
  });

  test('default fallback video creates ordered <source> elements for codec fallthrough', async () => {
    const appendedSources: Array<{ type: string; src: string }> = [];
    const appendedToBody: unknown[] = [];

    const makeMockDoc = (mp4Support: string, webmSupport: string) => ({
      hidden: false,
      body: {
        append(node: unknown) {
          appendedToBody.push(node);
        },
      },
      createElement(tag: string) {
        if (tag === 'source') {
          return { tag: 'source', type: '', src: '' };
        }
        return {
          id: '',
          className: '',
          muted: false,
          loop: false,
          playsInline: false,
          preload: '',
          tabIndex: 0,
          disablePictureInPicture: false,
          disableRemotePlayback: false,
          paused: true,
          setAttribute() {},
          addEventListener() {},
          canPlayType(mime: string) {
            return mime.includes('mp4') ? mp4Support : webmSupport;
          },
          append(source: { type: string; src: string }) {
            appendedSources.push(source);
          },
          play() {
            this.paused = false;
            return Promise.resolve();
          },
          pause() {
            this.paused = true;
          },
          removeAttribute() {},
          replaceChildren() {},
          load() {},
          remove() {},
        };
      },
    });

    const mp4First = createWakeLockController({
      navigatorObj: {},
      documentObj: makeMockDoc('probably', 'probably'),
    });
    mp4First.sync(true);
    await flush();
    expect(appendedSources.map((s) => s.type)).toEqual(['video/mp4', 'video/webm']);
    expect(appendedToBody.length).toBe(1);

    appendedSources.length = 0;
    const webmFirst = createWakeLockController({
      navigatorObj: {},
      documentObj: makeMockDoc('', 'probably'),
    });
    webmFirst.sync(true);
    await flush();
    expect(appendedSources.map((s) => s.type)).toEqual(['video/webm', 'video/mp4']);
  });

  test('automatically reacquires after a non-hidden OS release with rapid-release backoff', async () => {
    const sentinels = [createFakeSentinel(), createFakeSentinel(), createFakeSentinel(), createFakeSentinel()];
    let idx = 0;

    const controller = createWakeLockController({
      navigatorObj: {
        wakeLock: {
          request: async () => sentinels[idx++],
        },
      },
      documentObj: { hidden: false },
      reacquireDelayMs: 25,
    });

    try {
      controller.sync(true);
      await flush();
      expect(idx).toBe(1);
      expect(controller.isActive()).toBe(true);

      // External OS release while visible: immediately reports inactive/needsGesture,
      // then automatically reacquires after reacquireDelayMs without user gesture.
      sentinels[0].fireExternalRelease();
      expect(controller.isActive()).toBe(false);
      expect(controller.needsUserGesture()).toBe(true);

      await new Promise((r) => setTimeout(r, 60));
      expect(idx).toBe(2);
      expect(controller.isActive()).toBe(true);

      // Second immediate OS release (e.g. Low Power Mode): caps auto-retries so it never loops.
      sentinels[1].fireExternalRelease();
      await new Promise((r) => setTimeout(r, 60));
      expect(idx).toBe(2);
      expect(controller.isActive()).toBe(false);
      expect(controller.needsUserGesture()).toBe(true);

      // Explicit user gesture resets rapid-release cap and acquires again.
      controller.onUserGesture();
      await flush();
      expect(idx).toBe(3);
      expect(controller.isActive()).toBe(true);
    } finally {
      controller.dispose();
    }
  });
});
