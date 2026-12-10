/**
 * Screen Wake Lock controller with muted-video fallback for mobile browsers.
 *
 * Keeps the device screen from auto-locking while a room is actively playing
 * so playback continues even if the browser or OS would otherwise suspend
 * background media. Uses the standard Screen Wake Lock API when available and
 * falls back to a tiny, looping, muted, video-only <video> element on older
 * iOS Safari, in-app WebViews, or plain-HTTP LAN connections where
 * navigator.wakeLock is unavailable or denied.
 */

// 16x16 1fps 10-second blank H.264 Constrained Baseline video-only MP4 (no audio track).
export const FALLBACK_VIDEO_MP4 = 'data:video/mp4;base64,'
  + 'AAAAIGZ0eXBpc29tAAACAGlzb21pc28yYXZjMW1wNDEAAAMmbW9vdgAAAGxtdmhkAAAAAAAA'
  + 'AAAAAAAAAAAD6AAAJxAAAQAAAQAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAABAAAAAAAA'
  + 'AAAAAAAAAABAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAgAAAnV0cmFrAAAAXHRr'
  + 'aGQAAAADAAAAAAAAAAAAAAABAAAAAAAAJxAAAAAAAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAA'
  + 'AAAAAAABAAAAAAAAAAAAAAAAAABAAAAAABAAAAAQAAAAAAAkZWR0cwAAABxlbHN0AAAAAAAA'
  + 'AAEAACcQAAAAAAABAAAAAAHtbWRpYQAAACBtZGhkAAAAAAAAAAAAAAAAAABAAAACgABVxAAA'
  + 'AAAALWhkbHIAAAAAAAAAAHZpZGUAAAAAAAAAAAAAAABWaWRlb0hhbmRsZXIAAAABmG1pbmYA'
  + 'AAAUdm1oZAAAAAEAAAAAAAAAAAAAACRkaW5mAAAAHGRyZWYAAAAAAAAAAQAAAAx1cmwgAAAA'
  + 'AQAAAVhzdGJsAAAAuHN0c2QAAAAAAAAAAQAAAKhhdmMxAAAAAAAAAAEAAAAAAAAAAAAAAAAA'
  + 'AAAAABAAEABIAAAASAAAAAAAAAABDExhdmMgbGlieDI2NAAAAAAAAAAAAAAAAAAAAAAAAAAA'
  + 'GP//AAAALmF2Y0MBQsAe/+EAFmdCwB7ZHsBEAAADAAQAAAMACDxYuSABAAVoy4PLIAAAABBw'
  + 'YXNwAAAAAQAAAAEAAAAUYnRydAAAAAAAAAJGAAAAAAAAABhzdHRzAAAAAAAAAAEAAAAKAABA'
  + 'AAAAABRzdHNzAAAAAAAAAAEAAAABAAAAHHN0c2MAAAAAAAAAAQAAAAEAAAAKAAAAAQAAADxz'
  + 'dHN6AAAAAAAAAAAAAAAKAAAChQAAAAoAAAAKAAAACQAAAAkAAAAJAAAACQAAAAkAAAAJAAAA'
  + 'CQAAABRzdGNvAAAAAAAAAAEAAANWAAAAPXVkdGEAAAA1bWV0YQAAAAAAAAAhaGRscgAAAAAA'
  + 'AAAAbWRpcmFwcGwAAAAAAAAAAAAAAAAIaWxzdAAAAAhmcmVlAAAC4G1kYXQAAAJvBgX//2vc'
  + 'Rem95tlIt5Ys2CDZI+7veDI2NCAtIGNvcmUgMTY1IHIzMjIyIGIzNTYwNWEgLSBILjI2NC9N'
  + 'UEVHLTQgQVZDIGNvZGVjIC0gQ29weWxlZnQgMjAwMy0yMDI1IC0gaHR0cDovL3d3dy52aWRl'
  + 'b2xhbi5vcmcveDI2NC5odG1sIC0gb3B0aW9uczogY2FiYWM9MCByZWY9MyBkZWJsb2NrPTE6'
  + 'MDowIGFuYWx5c2U9MHgxOjB4MTExIG1lPWhleCBzdWJtZT03IHBzeT0xIHBzeV9yZD0xLjAw'
  + 'OjAuMDAgbWl4ZWRfcmVmPTEgbWVfcmFuZ2U9MTYgY2hyb21hX21lPTEgdHJlbGxpcz0xIDh4'
  + 'OGRjdD0wIGNxbT0wIGRlYWR6b25lPTIxLDExIGZhc3RfcHNraXA9MSBjaHJvbWFfcXBfb2Zm'
  + 'c2V0PS0yIHRocmVhZHM9MSBsb29rYWhlYWRfdGhyZWFkcz0xIHNsaWNlZF90aHJlYWRzPTAg'
  + 'bnI9MCBkZWNpbWF0ZT0xIGludGVybGFjZWQ9MCBibHVyYXlfY29tcGF0PTAgY29uc3RyYWlu'
  + 'ZWRfaW50cmE9MCBiZnJhbWVzPTAgd2VpZ2h0cD0wIGtleWludD0xMCBrZXlpbnRfbWluPTEg'
  + 'c2NlbmVjdXQ9NDAgaW50cmFfcmVmcmVzaD0wIHJjX2xvb2thaGVhZD0xMCByYz1jcmYgbWJ0'
  + 'cmVlPTEgY3JmPTIzLjAgcWNvbXA9MC42MCBxcG1pbj0wIHFwbWF4PTY5IHFwc3RlcD00IGlw'
  + 'X3JhdGlvPTEuNDAgYXE9MToxLjAwAIAAAAAOZYiEBf///w9FAAFXn4AAAAAGQZo4C/qAAAAA'
  + 'BkGaVAL+oAAAAAVBmmAX9QAAAAVBmoAX9QAAAAVBmqAX9QAAAAVBmsAX9QAAAAVBmuAX9QAA'
  + 'AAVBmwAW9QAAAAVBmyAV9Q==';

// 16x16 1fps 10-second blank VP8 video-only WebM (no audio track).
export const FALLBACK_VIDEO_WEBM = 'data:video/webm;base64,'
  + 'GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQJChYECGFOAZwEAAAAAAAK2EU2bdLpN'
  + 'u4tTq4QVSalmU6yBoU27i1OrhBZUrmtTrIHGTbuMU6uEElTDZ1OsggEiTbuMU6uEHFO7a1Os'
  + 'ggKg7AEAAAAAAABZAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA'
  + 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAVSalmoCrX'
  + 'sYMPQkBNgIRMYXZmV0GETGF2ZkSJiEDDiAAAAAAAFlSua9euAQAAAAAAAE7XgQFzxYgAAAAA'
  + 'AAAAAZyBACK1nIN1bmSIgQCGhVZfVlA4g4EBI+ODhDuaygDgkLCBELqBEJqBAlWwhFW5gQFV'
  + '7oEA7AEAAAAAAAACAAASVMNn0HNzzWPAi2PFiAAAAAAAAAABZ8iYRaOHRU5DT0RFUkSHi0xh'
  + 'dmMgbGlidnB4Z8ihRaOIRFVSQVRJT05Eh5MwMDowMDoxMC4wMDAwMDAwMDAAH0O2dUCv54EA'
  + 'o6OBAACAEAIAnQEqEAAQAABHCIWFiJmEiAICAAwNYAD+/6tQgKOZgQPoALEBAAEQEAAYADA/'
  + '9AwAAAD+/6tQgKOZgQfQALEBAAEQEAAYADA/9AwAAAD+/6tQgKOZgQu4ALEBAAEQEAAYADA/'
  + '9AwAAAD+/6tQgKOZgQ+gALEBAAEQEAAYADA/9AwAAAD+/6tQgKOZgROIALEBAAEQEAAYADA/'
  + '9AwAAAD+/6tQgB9DtnXv54IXcKOZgQAAALEBAAEQEAAYADA/9AwAAAD+/6tQgKOYgQPoAJEB'
  + 'AAEQEBRgAMD/0DAAAP7/q1CAo5mBB9AAsQEAARAQABgAMD/0DAAAAP7/q1CAo5mBC7gAsQEA'
  + 'ARAQABgAMD/0DAAAAP7/q1CAHFO7a5G7j7OBALeK94EB8YIBd/CBAw==';

/**
 * Decide whether the app should hold a screen wake lock right now.
 *
 * Holds while the user has keep-awake enabled, is in a room with an active
 * track, the tab is visible, and playback is active (or loading/buffering
 * while the room anchor is playing and the user has not paused locally).
 */
export function shouldHoldWakeLock({
  enabled = true,
  joined = false,
  hasTrack = false,
  isPlaying = false,
  roomPlaying = false,
  isHost = false,
  hostLocalPause = false,
  guestLocalPause = false,
  trackEnded = false,
  canAdvance = true,
  hidden = false,
} = {}) {
  if (!enabled || !joined || !hasTrack || hidden) return false;
  if (isPlaying) return true;
  if (trackEnded && !canAdvance) return false;
  if (!roomPlaying) return false;
  if (isHost) return !hostLocalPause;
  return !guestLocalPause;
}

function defaultCreateFallbackVideo(documentObj) {
  if (!documentObj || typeof documentObj.createElement !== 'function') return null;
  const video = documentObj.createElement('video');
  video.id = 'wakelock-video';
  video.className = 'wakelock-video';
  video.muted = true;
  video.loop = true;
  video.playsInline = true;
  video.preload = 'auto';
  video.tabIndex = -1;
  video.disablePictureInPicture = true;
  video.disableRemotePlayback = true;
  video.setAttribute('aria-hidden', 'true');
  video.setAttribute('muted', '');
  video.setAttribute('loop', '');
  video.setAttribute('playsinline', '');
  video.setAttribute('webkit-playsinline', '');
  video.setAttribute('disablepictureinpicture', '');
  video.setAttribute('disableremoteplayback', '');

  const canMp4 = typeof video.canPlayType === 'function'
    && Boolean(video.canPlayType('video/mp4; codecs="avc1.42E01E"'));
  const canWebm = typeof video.canPlayType === 'function'
    && Boolean(video.canPlayType('video/webm; codecs="vp8"'));

  const sources = canMp4 || !canWebm
    ? [
      { type: 'video/mp4', src: FALLBACK_VIDEO_MP4 },
      { type: 'video/webm', src: FALLBACK_VIDEO_WEBM },
    ]
    : [
      { type: 'video/webm', src: FALLBACK_VIDEO_WEBM },
      { type: 'video/mp4', src: FALLBACK_VIDEO_MP4 },
    ];

  if (typeof video.append === 'function') {
    for (const entry of sources) {
      const source = documentObj.createElement('source');
      source.type = entry.type;
      source.src = entry.src;
      video.append(source);
    }
  } else {
    video.src = sources[0].src;
  }

  documentObj.body?.append(video);
  return video;
}

/**
 * Create a Screen Wake Lock controller that manages native WakeLockSentinel
 * acquisition/release and falls back to a tiny muted video when unavailable.
 *
 * @param {{
 *   navigatorObj?: { wakeLock?: { request?: (type: string) => Promise<any> } } | null,
 *   documentObj?: { hidden?: boolean, createElement?: (tag: string) => any, body?: { append?: (node: any) => void } | null } | null,
 *   createFallbackVideo?: (doc: any) => any,
 *   onChange?: (state: { active: boolean, mode: string, needsGesture: boolean }) => void,
 *   reacquireDelayMs?: number,
 * }} [options]
 */
export function createWakeLockController({
  navigatorObj = typeof navigator !== 'undefined' ? navigator : null,
  documentObj = typeof document !== 'undefined' ? document : null,
  createFallbackVideo = defaultCreateFallbackVideo,
  onChange = () => {},
  reacquireDelayMs = 3000,
} = {}) {
  let desired = false;
  let sentinel = null;
  let fallbackVideo = null;
  let fallbackActive = false;
  let token = 0;
  let inFlightToken = 0;
  let needsGesture = false;
  let nativeFailedInGesture = false;
  let destroyed = false;
  let reacquireTimer = null;
  let sentinelAcquiredAt = 0;
  let rapidReleaseCount = 0;

  function clearReacquireTimer() {
    if (reacquireTimer) {
      clearTimeout(reacquireTimer);
      reacquireTimer = null;
    }
  }

  function scheduleAutoReacquire() {
    clearReacquireTimer();
    if (destroyed || !desired || isHidden() || isActive() || isInFlight()) return;
    if (rapidReleaseCount >= 2) return;
    const delay = Math.max(0, Number(reacquireDelayMs) || 0);
    reacquireTimer = setTimeout(() => {
      reacquireTimer = null;
      if (destroyed || !desired || isHidden() || isActive() || isInFlight()) return;
      acquire({ fromGesture: false });
    }, delay);
    reacquireTimer?.unref?.();
  }

  const isHidden = () => Boolean(documentObj?.hidden);
  const hasNativeWakeLock = () => Boolean(
    navigatorObj?.wakeLock && typeof navigatorObj.wakeLock.request === 'function',
  );
  const hasLiveSentinel = () => Boolean(sentinel && sentinel.released !== true);
  const hasLiveFallback = () => Boolean(fallbackActive && (!fallbackVideo || !fallbackVideo.paused));
  const isActive = () => hasLiveSentinel() || hasLiveFallback();
  const isInFlight = () => inFlightToken > 0 && inFlightToken === token;
  const getMode = () => (hasLiveSentinel() ? 'native' : (hasLiveFallback() ? 'video' : 'none'));

  let lastNotifiedActive = false;
  let lastNotifiedMode = 'none';
  let lastNotifiedNeedsGesture = false;

  function emitChange(force = false) {
    const active = isActive();
    const mode = getMode();
    if (
      !force
      && active === lastNotifiedActive
      && mode === lastNotifiedMode
      && needsGesture === lastNotifiedNeedsGesture
    ) return;
    lastNotifiedActive = active;
    lastNotifiedMode = mode;
    lastNotifiedNeedsGesture = needsGesture;
    try {
      onChange({ active, mode, needsGesture });
    } catch {
      // Ignore subscriber errors.
    }
  }

  function reconcileState() {
    let changed = false;
    if (sentinel && sentinel.released === true) {
      sentinel = null;
      changed = true;
    }
    if (fallbackActive && fallbackVideo && fallbackVideo.paused === true) {
      fallbackActive = false;
      changed = true;
    }
    if (changed) {
      if (desired && !destroyed && !isHidden()) {
        needsGesture = true;
        scheduleAutoReacquire();
      }
      emitChange();
    }
  }

  function ensureFallbackVideo() {
    if (fallbackVideo) return fallbackVideo;
    const video = createFallbackVideo(documentObj);
    if (!video) return null;
    fallbackVideo = video;
    video.addEventListener?.('pause', () => {
      if (!fallbackActive) return;
      fallbackActive = false;
      if (desired && !destroyed && !isHidden()) {
        needsGesture = true;
      }
      emitChange();
    });
    // Rewind before the 10-second loop boundary so iOS Safari never hits a
    // loop stall that drops its display-sleep assertion.
    video.addEventListener?.('timeupdate', () => {
      if (!fallbackActive || !desired || destroyed || isHidden()) return;
      if (Number.isFinite(video.currentTime) && video.currentTime > 6) {
        try {
          video.currentTime = 0;
        } catch {
          // Ignore seek errors while buffering.
        }
      }
    });
    video.addEventListener?.('ended', () => {
      if (!fallbackActive || !desired || destroyed || isHidden()) return;
      try {
        video.currentTime = 0;
        const replay = video.play?.();
        if (replay && typeof replay.catch === 'function') {
          replay.catch(() => {
            if (!fallbackActive) return;
            fallbackActive = false;
            if (desired && !destroyed && !isHidden()) needsGesture = true;
            emitChange();
          });
        }
      } catch {
        fallbackActive = false;
        if (desired && !destroyed && !isHidden()) needsGesture = true;
        emitChange();
      }
    });
    return fallbackVideo;
  }

  function stopFallbackVideo() {
    const wasActive = fallbackActive;
    fallbackActive = false;
    if (fallbackVideo) {
      try {
        if (!fallbackVideo.paused) fallbackVideo.pause();
      } catch {
        // Ignore pause errors.
      }
    }
    return wasActive;
  }

  function releaseHeld() {
    clearReacquireTimer();
    token += 1;
    inFlightToken = 0;
    needsGesture = false;
    rapidReleaseCount = 0;

    const currentSentinel = sentinel;
    sentinel = null;
    if (currentSentinel && typeof currentSentinel.release === 'function') {
      try {
        const res = currentSentinel.release();
        if (res && typeof res.catch === 'function') res.catch(() => {});
      } catch {
        // Ignore release errors.
      }
    }

    stopFallbackVideo();
    emitChange();
  }

  function startFallbackVideo(myToken) {
    if (myToken !== token || !desired || destroyed || isHidden()) return;
    const video = ensureFallbackVideo();
    if (!video || typeof video.play !== 'function') {
      if (myToken === token) {
        inFlightToken = 0;
        fallbackActive = false;
        needsGesture = true;
        emitChange();
      }
      return;
    }

    let playResult;
    try {
      playResult = video.play();
    } catch {
      if (myToken === token) {
        inFlightToken = 0;
        fallbackActive = false;
        needsGesture = true;
        emitChange();
      }
      return;
    }

    if (playResult && typeof playResult.then === 'function') {
      playResult.then(
        () => {
          if (myToken !== token || !desired || destroyed || isHidden()) {
            try {
              video.pause();
            } catch {
              // Ignore.
            }
            return;
          }
          inFlightToken = 0;
          if (video.paused === true) {
            fallbackActive = false;
            needsGesture = true;
            emitChange();
            return;
          }
          fallbackActive = true;
          needsGesture = false;
          emitChange();
        },
        () => {
          if (myToken !== token) return;
          inFlightToken = 0;
          fallbackActive = false;
          needsGesture = true;
          emitChange();
        },
      );
    } else {
      if (myToken !== token || !desired || destroyed || isHidden()) {
        try {
          video.pause();
        } catch {
          // Ignore.
        }
        return;
      }
      inFlightToken = 0;
      if (video.paused === true) {
        fallbackActive = false;
        needsGesture = true;
        emitChange();
        return;
      }
      fallbackActive = true;
      needsGesture = false;
      emitChange();
    }
  }

  function acquire({ fromGesture = false } = {}) {
    if (destroyed || !desired || isHidden()) return;
    if (isActive() || isInFlight()) return;

    const myToken = ++token;
    inFlightToken = myToken;

    // Skip directly to the synchronous muted-video fallback when native Wake
    // Lock is unavailable or previously failed inside a user gesture (keeps
    // iOS Safari user activation intact).
    if (!hasNativeWakeLock() || (fromGesture && nativeFailedInGesture)) {
      startFallbackVideo(myToken);
      return;
    }

    let requestPromise;
    try {
      requestPromise = navigatorObj.wakeLock.request('screen');
    } catch {
      if (fromGesture) nativeFailedInGesture = true;
      startFallbackVideo(myToken);
      return;
    }

    if (!requestPromise || typeof requestPromise.then !== 'function') {
      if (fromGesture) nativeFailedInGesture = true;
      startFallbackVideo(myToken);
      return;
    }

    requestPromise.then(
      (acquiredSentinel) => {
        if (!acquiredSentinel || acquiredSentinel.released === true) {
          if (myToken !== token || !desired || destroyed || isHidden()) return;
          if (fromGesture) nativeFailedInGesture = true;
          startFallbackVideo(myToken);
          return;
        }
        if (myToken !== token || !desired || destroyed || isHidden()) {
          if (typeof acquiredSentinel.release === 'function') {
            try {
              const res = acquiredSentinel.release();
              if (res && typeof res.catch === 'function') res.catch(() => {});
            } catch {
              // Ignore.
            }
          }
          return;
        }

        inFlightToken = 0;
        nativeFailedInGesture = false;
        clearReacquireTimer();
        stopFallbackVideo();
        sentinel = acquiredSentinel;
        sentinelAcquiredAt = Date.now();
        needsGesture = false;

        if (typeof acquiredSentinel.addEventListener === 'function') {
          acquiredSentinel.addEventListener(
            'release',
            () => {
              if (sentinel !== acquiredSentinel) return;
              sentinel = null;
              const heldMs = Date.now() - sentinelAcquiredAt;
              if (heldMs < 10_000) {
                rapidReleaseCount += 1;
              } else {
                rapidReleaseCount = 0;
              }
              if (desired && !destroyed && !isHidden()) {
                needsGesture = true;
                scheduleAutoReacquire();
              }
              emitChange();
            },
            { once: true },
          );
        }

        emitChange();
      },
      () => {
        if (myToken !== token || !desired || destroyed || isHidden()) return;
        if (fromGesture) nativeFailedInGesture = true;
        startFallbackVideo(myToken);
      },
    );
  }

  return {
    sync(shouldHold, { fromGesture = false } = {}) {
      if (destroyed) return;
      reconcileState();
      const next = Boolean(shouldHold) && !isHidden();
      const wasDesired = desired;
      desired = next;

      if (!next) {
        if (wasDesired || isActive() || inFlightToken) {
          releaseHeld();
        }
        return;
      }

      if (isActive() || isInFlight()) return;
      if (needsGesture && !fromGesture && wasDesired) return;
      acquire({ fromGesture });
    },

    onUserGesture() {
      if (destroyed || !desired || isHidden()) return;
      reconcileState();
      if (isActive() || isInFlight()) return;
      if (!needsGesture) return;
      clearReacquireTimer();
      rapidReleaseCount = 0;
      acquire({ fromGesture: true });
    },

    release() {
      desired = false;
      releaseHeld();
    },

    isActive,
    getMode,
    needsUserGesture: () => Boolean(
      needsGesture || (desired && !destroyed && !isHidden() && !isActive() && !isInFlight()),
    ),

    dispose() {
      if (destroyed) return;
      destroyed = true;
      desired = false;
      releaseHeld();
      if (fallbackVideo) {
        try {
          fallbackVideo.removeAttribute?.('src');
          fallbackVideo.replaceChildren?.();
          fallbackVideo.load?.();
          fallbackVideo.remove?.();
        } catch {
          // Ignore teardown errors.
        }
        fallbackVideo = null;
      }
    },
  };
}
