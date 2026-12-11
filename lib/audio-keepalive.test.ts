import { describe, expect, test } from 'bun:test';

import {
  buildSilentWavBytes,
  createAudioKeepaliveController,
  isIosWebKit,
  isSafariOrIosWebKit,
  shouldHoldAudioKeepalive,
} from '../public/js/audio-keepalive.js';

function makeFakeAudio({
  asyncPlay = false,
  rejectPlay = null,
}: {
  asyncPlay?: boolean;
  rejectPlay?: Error | null;
} = {}) {
  const listeners = new Map<string, Set<() => void>>();
  let playCalls = 0;
  let pauseCalls = 0;
  let loadCalls = 0;
  let pendingResolve: (() => void) | null = null;
  let nextReject = rejectPlay;

  const audio = {
    src: '',
    loop: false,
    muted: true,
    volume: 0,
    paused: true,
    currentTime: 0,
    getAttribute(name: string) {
      return name === 'src' ? this.src : null;
    },
    removeAttribute(name: string) {
      if (name === 'src') this.src = '';
    },
    addEventListener(event: string, fn: () => void) {
      let set = listeners.get(event);
      if (!set) {
        set = new Set();
        listeners.set(event, set);
      }
      set.add(fn);
    },
    removeEventListener(event: string, fn: () => void) {
      listeners.get(event)?.delete(fn);
    },
    dispatch(event: string) {
      for (const fn of [...(listeners.get(event) || [])]) fn();
    },
    play() {
      playCalls += 1;
      if (nextReject) {
        const err = nextReject;
        nextReject = null;
        return Promise.reject(err);
      }
      if (asyncPlay) {
        return new Promise<void>((resolve) => {
          pendingResolve = () => {
            this.paused = false;
            this.dispatch('playing');
            resolve();
          };
        });
      }
      this.paused = false;
      this.dispatch('playing');
      return Promise.resolve();
    },
    pause() {
      pauseCalls += 1;
      const wasPlaying = !this.paused;
      this.paused = true;
      if (wasPlaying) {
        // Mirror real HTMLMediaElement: pause event fires asynchronously!
        queueMicrotask(() => this.dispatch('pause'));
      }
    },
    load() {
      loadCalls += 1;
    },
    simulateOsPause() {
      this.paused = true;
      this.dispatch('pause');
    },
    resolvePendingPlay() {
      const fn = pendingResolve;
      pendingResolve = null;
      fn?.();
    },
    setNextReject(err: Error | null) {
      nextReject = err;
    },
    getCounts() {
      return { playCalls, pauseCalls, loadCalls };
    },
  };

  return audio;
}

describe('audio keepalive bridge (Android Chrome MediaSession FGS protection)', () => {
  test('buildSilentWavBytes generates a >5s valid RIFF PCM WAV with digital silence', () => {
    const bytes = buildSilentWavBytes(10, 8000);
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const ascii = (offset: number, len: number) =>
      String.fromCharCode(...bytes.slice(offset, offset + len));

    expect(ascii(0, 4)).toBe('RIFF');
    expect(ascii(8, 4)).toBe('WAVE');
    expect(ascii(12, 4)).toBe('fmt ');
    expect(ascii(36, 4)).toBe('data');
    expect(view.getUint16(20, true)).toBe(1); // PCM
    expect(view.getUint16(22, true)).toBe(1); // mono
    expect(view.getUint32(24, true)).toBe(8000);
    expect(view.getUint16(34, true)).toBe(16);
    const dataSize = view.getUint32(40, true);
    expect(dataSize).toBe(10 * 8000 * 2);
    expect(bytes.byteLength).toBe(44 + dataSize);
    // Duration strictly > 5s (MediaContentType::kPersistent).
    expect(dataSize / (8000 * 2)).toBeGreaterThan(5);
    // PCM payload is all zero bytes (bit-exact silence).
    let nonZero = 0;
    for (let i = 44; i < bytes.byteLength; i += 1) {
      if (bytes[i] !== 0) nonZero += 1;
    }
    expect(nonZero).toBe(0);

    // Clamps durations <= 5s up to at least 6s.
    const clamped = buildSilentWavBytes(2, 8000);
    const clampedView = new DataView(clamped.buffer, clamped.byteOffset, clamped.byteLength);
    expect(clampedView.getUint32(40, true) / (8000 * 2)).toBe(6);
  });

  test('isIosWebKit and isSafariOrIosWebKit exclude Apple Safari/iOS WebKit while keeping Chromium, Android Chrome, Edge, and Firefox enabled', () => {
    const iphoneSafari = { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1' };
    const iphoneChrome = { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.103 Mobile/15E148 Safari/604.1' };
    const ipadDesktopUa = { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Safari/605.1.15', platform: 'MacIntel', maxTouchPoints: 5 };
    const macSafari = { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Safari/605.1.15', platform: 'MacIntel', maxTouchPoints: 0 };
    const macWkWebView = { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)', platform: 'MacIntel', maxTouchPoints: 0 };
    const macChrome = { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36', platform: 'MacIntel', maxTouchPoints: 0 };
    const macElectron = { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) App/1.0 Chrome/130.0.0.0 Electron/33.0.0 Safari/537.36', platform: 'MacIntel', maxTouchPoints: 0 };
    const macEdge = { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0', platform: 'MacIntel', maxTouchPoints: 0 };
    const macFirefox = { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:133.0) Gecko/20100101 Firefox/133.0', platform: 'MacIntel', maxTouchPoints: 0 };
    const macOpera = { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 OPR/114.0.0.0', platform: 'MacIntel', maxTouchPoints: 0 };
    const androidChrome = { userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36', platform: 'Linux armv8l', maxTouchPoints: 5 };
    const androidWebView = { userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 7; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36', platform: 'Linux armv8l', maxTouchPoints: 5 };
    const androidSamsung = { userAgent: 'Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/26.0 Chrome/125.0.0.0 Mobile Safari/537.36', platform: 'Linux armv8l', maxTouchPoints: 5 };
    const androidEdge = { userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36 EdgA/131.0.0.0', platform: 'Linux armv8l', maxTouchPoints: 5 };
    const androidFirefox = { userAgent: 'Mozilla/5.0 (Android 14; Mobile; rv:133.0) Gecko/133.0 Firefox/133.0', platform: 'Linux armv8l', maxTouchPoints: 5 };
    const linuxHeadlessChrome = { userAgent: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/131.0.0.0 Safari/537.36', platform: 'Linux x86_64', maxTouchPoints: 0 };
    const winEdge = { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0', platform: 'Win32', maxTouchPoints: 0 };

    expect(isIosWebKit(iphoneSafari)).toBe(true);
    expect(isIosWebKit(iphoneChrome)).toBe(true);
    expect(isIosWebKit(ipadDesktopUa)).toBe(true);
    expect(isIosWebKit(macSafari)).toBe(false);
    expect(isIosWebKit(macWkWebView)).toBe(false);
    expect(isIosWebKit(androidChrome)).toBe(false);
    expect(isIosWebKit(macChrome)).toBe(false);
    expect(isIosWebKit(null)).toBe(false);

    // Apple Safari / WKWebView (macOS + iOS + iPadOS) -> excluded.
    expect(isSafariOrIosWebKit(iphoneSafari)).toBe(true);
    expect(isSafariOrIosWebKit(iphoneChrome)).toBe(true);
    expect(isSafariOrIosWebKit(ipadDesktopUa)).toBe(true);
    expect(isSafariOrIosWebKit(macSafari)).toBe(true);
    expect(isSafariOrIosWebKit(macWkWebView)).toBe(true);

    // All Chromium / Android Chrome / Edge / Opera / Firefox / Electron browsers -> enabled.
    expect(isSafariOrIosWebKit(macChrome)).toBe(false);
    expect(isSafariOrIosWebKit(macElectron)).toBe(false);
    expect(isSafariOrIosWebKit(macEdge)).toBe(false);
    expect(isSafariOrIosWebKit(macFirefox)).toBe(false);
    expect(isSafariOrIosWebKit(macOpera)).toBe(false);
    expect(isSafariOrIosWebKit(androidChrome)).toBe(false);
    expect(isSafariOrIosWebKit(androidWebView)).toBe(false);
    expect(isSafariOrIosWebKit(androidSamsung)).toBe(false);
    expect(isSafariOrIosWebKit(androidEdge)).toBe(false);
    expect(isSafariOrIosWebKit(androidFirefox)).toBe(false);
    expect(isSafariOrIosWebKit(linuxHeadlessChrome)).toBe(false);
    expect(isSafariOrIosWebKit(winEdge)).toBe(false);
    expect(isSafariOrIosWebKit({ userAgent: '' })).toBe(false);
    expect(isSafariOrIosWebKit(null)).toBe(false);
  });

  test('shouldHoldAudioKeepalive bridges transitions and stops on pause, mute, or final track end', () => {
    // Active playing track -> hold.
    expect(shouldHoldAudioKeepalive({
      joined: true, hasTrack: true, roomPlaying: true, isPlaying: true, wantAudible: true,
    })).toBe(true);

    // Track 1 EOF with Track 2 queued -> hold continuously across transition!
    expect(shouldHoldAudioKeepalive({
      joined: true, hasTrack: true, roomPlaying: true, isPlaying: false,
      transitioning: true, trackEnded: true, canAdvance: true, keepaliveActive: true,
    })).toBe(true);

    // Track 2 loading even when Track 2 is the last song in queue (canAdvance === false, trackEnded === false) -> hold!
    expect(shouldHoldAudioKeepalive({
      joined: true, hasTrack: true, roomPlaying: true, isPlaying: false,
      transitioning: false, trackEnded: false, canAdvance: false, keepaliveActive: true,
    })).toBe(true);

    // Final track EOF (canAdvance === false, trackEnded === true) -> stop immediately!
    expect(shouldHoldAudioKeepalive({
      joined: true, hasTrack: true, roomPlaying: true, isPlaying: false,
      transitioning: false, trackEnded: true, canAdvance: false, keepaliveActive: true,
    })).toBe(false);

    // Explicit host pause, guest pause, explicit mute, autoMute, paused room, idle -> stop immediately!
    expect(shouldHoldAudioKeepalive({
      joined: true, hasTrack: true, roomPlaying: true, isPlaying: true, isHost: true, hostExplicitPause: true,
    })).toBe(false);
    expect(shouldHoldAudioKeepalive({
      joined: true, hasTrack: true, roomPlaying: true, isPlaying: true, isHost: false, guestLocalPause: true,
    })).toBe(false);
    expect(shouldHoldAudioKeepalive({
      joined: true, hasTrack: true, roomPlaying: true, isPlaying: true, wantAudible: false,
    })).toBe(false);
    expect(shouldHoldAudioKeepalive({
      joined: true, hasTrack: true, roomPlaying: true, isPlaying: true, autoMuted: true,
    })).toBe(false);
    expect(shouldHoldAudioKeepalive({
      joined: true, hasTrack: true, roomPlaying: false, isPlaying: false, keepaliveActive: true,
    })).toBe(false);
    expect(shouldHoldAudioKeepalive({
      testMode: true, joined: true, hasTrack: true, roomPlaying: true, isPlaying: true,
    })).toBe(false);

    // Cold load before playback starts and before any gesture -> wait for Track 1 play or gesture.
    expect(shouldHoldAudioKeepalive({
      joined: true, hasTrack: true, roomPlaying: true, isPlaying: false,
      keepaliveActive: false, hasStarted: false, hasUserGesture: false,
    })).toBe(false);
  });

  test('controller enforces muted=false, volume>0, loop=true, respects OS audio focus loss, and handles async pause/play races', async () => {
    const audio = makeFakeAudio();
    const created: Blob[] = [];
    const revoked: string[] = [];

    const ctrl = createAudioKeepaliveController({
      audio,
      navigatorObj: { userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 7) Chrome/131.0.0.0' },
      createObjectURL: (blob: Blob) => {
        created.push(blob);
        return `blob:keepalive-${created.length}`;
      },
      revokeObjectURL: (url: string) => revoked.push(url),
    });

    // Start -> attaches blob URL once with loop=true, muted=false, volume=1.
    ctrl.sync(true);
    await Promise.resolve();
    expect(ctrl.isActive()).toBe(true);
    expect(audio.loop).toBe(true);
    expect(audio.muted).toBe(false);
    expect(audio.volume).toBe(1);
    expect(audio.src).toBe('blob:keepalive-1');
    expect(created.length).toBe(1);

    // Our own stop() triggers an async pause event -> MUST NOT be misclassified as external OS pause!
    ctrl.sync(false);
    await Promise.resolve();
    expect(ctrl.isActive()).toBe(false);
    expect(ctrl.isExternallyPaused()).toBe(false);

    // Subsequent sync(true) restarts cleanly.
    ctrl.sync(true);
    await Promise.resolve();
    expect(ctrl.isActive()).toBe(true);
    const beforeOsPausePlays = audio.getCounts().playCalls;

    // External OS pause (phone call / audio focus loss) -> pauses and refuses to fight sync(true)!
    audio.simulateOsPause();
    expect(ctrl.isActive()).toBe(false);
    expect(ctrl.isExternallyPaused()).toBe(true);
    ctrl.sync(true);
    await Promise.resolve();
    expect(audio.getCounts().playCalls).toBe(beforeOsPausePlays);
    expect(ctrl.isActive()).toBe(false);

    // Real playback resume (or user gesture) clears external pause and re-engages keepalive.
    ctrl.onPlaybackResumed();
    await Promise.resolve();
    expect(ctrl.isActive()).toBe(true);
    expect(ctrl.isExternallyPaused()).toBe(false);

    // Unexpected ended event while active rewinds and restarts.
    const beforeEndedPlays = audio.getCounts().playCalls;
    audio.currentTime = 10;
    audio.paused = true;
    audio.dispatch('ended');
    await Promise.resolve();
    expect(audio.currentTime).toBe(0);
    expect(audio.getCounts().playCalls).toBe(beforeEndedPlays + 1);
    expect(ctrl.isActive()).toBe(true);

    // Dispose pauses, clears src, and revokes blob URL.
    ctrl.dispose();
    expect(ctrl.isActive()).toBe(false);
    expect(audio.src).toBe('');
    expect(revoked).toEqual(['blob:keepalive-1']);
  });

  test('handles NotAllowedError without spinning and cancels in-flight async play on stop()', async () => {
    const audio = makeFakeAudio({
      asyncPlay: true,
      rejectPlay: Object.assign(new Error('blocked'), { name: 'NotAllowedError' }),
    });
    const ctrl = createAudioKeepaliveController({
      audio,
      navigatorObj: { userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 7) Chrome/131.0.0.0' },
      createObjectURL: () => 'blob:keepalive-race',
      revokeObjectURL: () => {},
    });

    // NotAllowedError sets needsGesture so repeated sync(true) calls do not spam play().
    ctrl.sync(true);
    await Promise.resolve();
    await Promise.resolve();
    expect(ctrl.needsUserGesture()).toBe(true);
    expect(audio.getCounts().playCalls).toBe(1);
    ctrl.sync(true);
    expect(audio.getCounts().playCalls).toBe(1);

    // User gesture retries play(); while play() is pending, isStarting() is true.
    // If stop() happens before play() resolves, audio is paused on resolve.
    ctrl.onUserGesture();
    expect(ctrl.needsUserGesture()).toBe(false);
    expect(ctrl.isActive()).toBe(false);
    expect(ctrl.isStarting()).toBe(true);
    expect(audio.getCounts().playCalls).toBe(2);
    ctrl.stop();
    expect(ctrl.isStarting()).toBe(false);
    audio.resolvePendingPlay();
    await Promise.resolve();
    expect(ctrl.isActive()).toBe(false);
    expect(audio.paused).toBe(true);
    ctrl.dispose();

    // Even if an async play() resolves without firing a 'playing' event after
    // stop() bumped opToken, the resolved handler MUST still pause the audio!
    let resolveSilentPlay = null as (() => void) | null;
    const silentResolveAudio = {
      src: '',
      loop: false,
      muted: true,
      volume: 0,
      paused: true,
      pauseCalls: 0,
      getAttribute(name: string) {
        return name === 'src' ? this.src : null;
      },
      removeAttribute(name: string) {
        if (name === 'src') this.src = '';
      },
      addEventListener() {},
      removeEventListener() {},
      play() {
        return new Promise<void>((resolve) => {
          resolveSilentPlay = () => {
            this.paused = false;
            resolve();
          };
        });
      },
      pause() {
        this.pauseCalls += 1;
        this.paused = true;
      },
      load() {},
    };
    const silentCtrl = createAudioKeepaliveController({
      audio: silentResolveAudio,
      navigatorObj: { userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 7) Chrome/131.0.0.0' },
      createObjectURL: () => 'blob:silent-resolve',
      revokeObjectURL: () => {},
    });
    silentCtrl.sync(true);
    expect(silentCtrl.isStarting()).toBe(true);
    silentCtrl.stop();
    expect(silentCtrl.isStarting()).toBe(false);
    resolveSilentPlay?.();
    await Promise.resolve();
    expect(silentResolveAudio.paused).toBe(true);
    expect(silentResolveAudio.pauseCalls).toBe(1);
    silentCtrl.dispose();
  });

  test('ignores queued self-pause events when sync(false) is immediately followed by sync(true)', async () => {
    const audio = makeFakeAudio();
    const ctrl = createAudioKeepaliveController({
      audio,
      navigatorObj: { userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 7) Chrome/131.0.0.0' },
      createObjectURL: () => 'blob:keepalive-rapid',
      revokeObjectURL: () => {},
    });

    ctrl.sync(true);
    await Promise.resolve();
    expect(ctrl.isActive()).toBe(true);

    // Rapid sync(false) -> sync(true) in the same turn BEFORE the queued pause
    // event from audio.pause() flushes: must NOT misclassify as external OS pause!
    ctrl.sync(false);
    ctrl.sync(true);
    await Promise.resolve();
    await Promise.resolve();

    expect(ctrl.isExternallyPaused()).toBe(false);
    expect(ctrl.isActive()).toBe(true);
    expect(audio.paused).toBe(false);

    // A genuine OS pause afterwards STILL sets externallyPaused = true.
    audio.simulateOsPause();
    expect(ctrl.isExternallyPaused()).toBe(true);
    expect(ctrl.isActive()).toBe(false);
    ctrl.dispose();
  });

  test('no-ops cleanly on iOS WebKit and macOS Safari while running on macOS Chrome', async () => {
    const iosAudio = makeFakeAudio();
    const iosCtrl = createAudioKeepaliveController({
      audio: iosAudio,
      navigatorObj: { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1' },
      createObjectURL: () => 'blob:should-not-create',
      revokeObjectURL: () => {},
    });
    iosCtrl.sync(true, { fromGesture: true });
    expect(iosCtrl.isActive()).toBe(false);
    expect(iosCtrl.isStarting()).toBe(false);
    expect(iosAudio.getCounts().playCalls).toBe(0);
    expect(iosAudio.src).toBe('');
    iosCtrl.dispose();

    const macSafariAudio = makeFakeAudio();
    const macSafariCtrl = createAudioKeepaliveController({
      audio: macSafariAudio,
      navigatorObj: {
        userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Safari/605.1.15',
        platform: 'MacIntel',
        maxTouchPoints: 0,
      },
      createObjectURL: () => 'blob:should-not-create-mac-safari',
      revokeObjectURL: () => {},
    });
    macSafariCtrl.sync(true, { fromGesture: true });
    expect(macSafariCtrl.isActive()).toBe(false);
    expect(macSafariCtrl.isStarting()).toBe(false);
    expect(macSafariAudio.getCounts().playCalls).toBe(0);
    expect(macSafariAudio.src).toBe('');
    macSafariCtrl.dispose();

    const macChromeAudio = makeFakeAudio();
    const macChromeCtrl = createAudioKeepaliveController({
      audio: macChromeAudio,
      navigatorObj: {
        userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        platform: 'MacIntel',
        maxTouchPoints: 0,
      },
      createObjectURL: () => 'blob:mac-chrome',
      revokeObjectURL: () => {},
    });
    macChromeCtrl.sync(true, { fromGesture: true });
    await Promise.resolve();
    expect(macChromeCtrl.isActive()).toBe(true);
    expect(macChromeAudio.getCounts().playCalls).toBe(1);
    macChromeCtrl.dispose();
  });
});
