/**
 * Persistent top-frame silent audio bridge for Chromium / Android Chrome.
 *
 * On Android Chrome, MediaSessionImpl::RemovePlayer() drops audio focus to
 * INACTIVE as soon as Track 1 ends or swaps, triggering MediaSessionHelper's
 * 500ms foreground-service teardown (and Android 12+ throws
 * ForegroundServiceStartNotAllowedException if Chrome tries to restart the FGS
 * from the background). Keeping a >5s looping silent WAV playing on a
 * dedicated top-frame <audio> element (muted = false, volume > 0) while room
 * playback is active ensures:
 * - normal_players_ never empties across track transitions or iframe reloads,
 * - MediaSessionImpl::ComputeFrameForRouting() keeps lock-screen controls
 *   routed to Jukebox instead of w.soundcloud.com,
 * - explicit user/lock-screen/OS pauses and queue endings pause the bridge
 *   immediately so it never fights intentional pauses or OS audio focus.
 */

const MIN_PERSISTENT_SECONDS = 6;

/**
 * Build a valid 16-bit mono PCM WAV buffer filled with digital silence (0x0000).
 * Duration is clamped to >= 6s so Chromium classifies the <audio> element as
 * MediaContentType::kPersistent (threshold > 5s).
 */
export function buildSilentWavBytes(seconds = 10, sampleRate = 8000) {
  const safeSeconds = Math.max(MIN_PERSISTENT_SECONDS, Number(seconds) || 10);
  const safeRate = Math.max(8000, Math.round(Number(sampleRate) || 8000));
  const numSamples = Math.floor(safeSeconds * safeRate);
  const dataSize = numSamples * 2;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeAscii = (offset, text) => {
    for (let i = 0; i < text.length; i += 1) {
      view.setUint8(offset + i, text.charCodeAt(i));
    }
  };

  writeAscii(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeAscii(8, 'WAVE');
  writeAscii(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, safeRate, true);
  view.setUint32(28, safeRate * 2, true); // byte rate
  view.setUint16(32, 2, true); // block align
  view.setUint16(34, 16, true); // bits per sample
  writeAscii(36, 'data');
  view.setUint32(40, dataSize, true);

  return new Uint8Array(buffer);
}

/**
 * Detect iOS / iPadOS WebKit where a second looping <audio> element can hijack
 * Control Center's Now Playing scrubber and is unnecessary for Android's FGS cliff.
 *
 * @param {{ userAgent?: string, platform?: string, maxTouchPoints?: number } | null} [nav]
 */
export function isIosWebKit(nav = typeof navigator !== 'undefined' ? navigator : null) {
  if (!nav) return false;
  const ua = String(nav.userAgent || '');
  if (/iP(?:hone|ad|od)/i.test(ua)) return true;
  if (nav.platform === 'MacIntel' && Number(nav.maxTouchPoints) > 1) return true;
  return false;
}

/**
 * Detect Apple Safari (macOS) and iOS / iPadOS WebKit, where a 10s looping
 * silent <audio> can hijack Now Playing / Control Center and is not needed for
 * Android Chrome's 500ms foreground-service cliff.
 *
 * Keeps keepalive enabled on all Chromium / Android Chrome / Edge / Opera /
 * Firefox browsers (including Chrome/Edge/Firefox on macOS).
 *
 * @param {{ userAgent?: string, platform?: string, maxTouchPoints?: number } | null} [nav]
 */
export function isSafariOrIosWebKit(nav = typeof navigator !== 'undefined' ? navigator : null) {
  if (!nav) return false;
  if (isIosWebKit(nav)) return true;
  const ua = String(nav.userAgent || '');
  if (/(?:Chrome|Chromium|CriOS|Edg|EdgA|EdgiOS|OPR|Opera|Firefox|FxiOS|SamsungBrowser|Android|Silk|Vivaldi|YaBrowser|UCBrowser|Electron)/i.test(ua)) {
    return false;
  }
  if (/Safari/i.test(ua)) return true;
  // macOS WKWebView / standalone Web Apps can omit Safari/ while still running Apple WebKit.
  if (/Macintosh/i.test(ua) && /AppleWebKit/i.test(ua)) return true;
  return false;
}

/**
 * Pure decision helper for whether the audio keepalive bridge should run now.
 */
export function shouldHoldAudioKeepalive({
  testMode = false,
  joined = false,
  hasTrack = false,
  roomPlaying = false,
  isPlaying = false,
  transitioning = false,
  isHost = false,
  hostExplicitPause = false,
  hostInterruptedPause = false,
  guestLocalPause = false,
  wantAudible = true,
  autoMuted = false,
  trackEnded = false,
  canAdvance = false,
  keepaliveActive = false,
  hasStarted = false,
  hasUserGesture = false,
} = {}) {
  if (testMode || !joined || !hasTrack) return false;
  if (!wantAudible || autoMuted) return false;
  if (isHost && hostExplicitPause) return false;
  if (!isHost && guestLocalPause) return false;
  if (trackEnded && !canAdvance) return false;
  if (transitioning) return true;
  if (isPlaying) return true;
  if (roomPlaying && (keepaliveActive || hasStarted || hasUserGesture || hostInterruptedPause)) {
    return true;
  }
  return false;
}

/**
 * Manage a dedicated <audio> keepalive bridge element.
 *
 * @param {{
 *   audio?: HTMLAudioElement | any | null,
 *   navigatorObj?: Navigator | any | null,
 *   createObjectURL?: ((blob: Blob) => string) | null,
 *   revokeObjectURL?: ((url: string) => void) | null,
 *   wavSeconds?: number,
 * }} [options]
 */
export function createAudioKeepaliveController({
  audio = null,
  navigatorObj = typeof navigator !== 'undefined' ? navigator : null,
  createObjectURL = typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function'
    ? (blob) => URL.createObjectURL(blob)
    : null,
  revokeObjectURL = typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function'
    ? (url) => URL.revokeObjectURL(url)
    : null,
  wavSeconds = 10,
} = {}) {
  const disabled = !audio || isSafariOrIosWebKit(navigatorObj);
  let destroyed = false;
  let desired = false;
  let active = false;
  let inFlight = false;
  let expectedPaused = true;
  let externallyPaused = false;
  let needsGesture = false;
  let pendingSelfPauses = 0;
  let blobUrl = '';
  let opToken = 0;

  function ensureSource() {
    if (!audio || disabled) return false;
    if (!blobUrl) {
      if (typeof createObjectURL !== 'function' || typeof Blob === 'undefined') return false;
      const bytes = buildSilentWavBytes(wavSeconds, 8000);
      blobUrl = createObjectURL(new Blob([bytes], { type: 'audio/wav' }));
    }
    audio.loop = true;
    audio.muted = false;
    audio.volume = 1;
    if (audio.src !== blobUrl && audio.getAttribute?.('src') !== blobUrl) {
      audio.src = blobUrl;
    }
    return true;
  }

  function pauseInternal() {
    expectedPaused = true;
    active = false;
    inFlight = false;
    if (!audio) return;
    try {
      if (!audio.paused) {
        pendingSelfPauses += 1;
        audio.pause();
      }
    } catch {
      pendingSelfPauses = Math.max(0, pendingSelfPauses - 1);
      // Ignore pause errors during teardown.
    }
  }

  function startInternal() {
    if (destroyed || disabled || !desired || !audio) return;
    if (!ensureSource()) return;
    if (!audio.paused && active) return;
    if (inFlight) return;

    const myToken = ++opToken;
    expectedPaused = false;
    inFlight = true;
    audio.loop = true;
    audio.muted = false;
    audio.volume = 1;

    let playResult;
    try {
      playResult = audio.play();
    } catch (error) {
      if (myToken !== opToken) return;
      inFlight = false;
      active = false;
      expectedPaused = true;
      if (error?.name === 'NotAllowedError') needsGesture = true;
      return;
    }

    if (playResult && typeof playResult.then === 'function') {
      playResult.then(
        () => {
          if (!desired || destroyed) {
            if (myToken === opToken) inFlight = false;
            pauseInternal();
            return;
          }
          if (myToken !== opToken) return;
          inFlight = false;
          if (audio.paused) {
            active = false;
            return;
          }
          active = true;
          needsGesture = false;
          externallyPaused = false;
        },
        (error) => {
          if (myToken !== opToken) return;
          inFlight = false;
          active = false;
          expectedPaused = true;
          if (error?.name === 'NotAllowedError') needsGesture = true;
        },
      );
    } else {
      inFlight = false;
      if (!desired || destroyed) {
        pauseInternal();
        return;
      }
      active = !audio.paused;
      if (active) {
        needsGesture = false;
        externallyPaused = false;
      }
    }
  }

  const onPlay = () => {
    if (destroyed || disabled) return;
    if (!desired) {
      pauseInternal();
      return;
    }
    active = true;
    needsGesture = false;
    externallyPaused = false;
  };

  const onPause = () => {
    if (destroyed || disabled) return;
    if (pendingSelfPauses > 0) {
      pendingSelfPauses -= 1;
      if (audio.paused) active = false;
      return;
    }
    // Ignore stale queued pause events if audio has already resumed playing.
    if (!audio.paused) return;
    active = false;
    if (expectedPaused || !desired) return;
    // The browser or OS paused our keepalive element (e.g. phone call,
    // headphone unplug, or another media app taking audio focus). Do not
    // fight OS focus in a loop; wait until playback or the user resumes.
    externallyPaused = true;
    expectedPaused = true;
    opToken += 1;
    inFlight = false;
  };

  const onEnded = () => {
    if (destroyed || disabled || !desired || externallyPaused || expectedPaused) return;
    try {
      audio.currentTime = 0;
    } catch {
      // Ignore seek errors on loop restart.
    }
    startInternal();
  };

  if (!disabled && typeof audio.addEventListener === 'function') {
    audio.addEventListener('playing', onPlay);
    audio.addEventListener('pause', onPause);
    audio.addEventListener('ended', onEnded);
  }

  return {
    sync(shouldHold, { fromGesture = false } = {}) {
      if (destroyed || disabled) return;
      const next = Boolean(shouldHold);
      desired = next;
      if (!next) {
        opToken += 1;
        externallyPaused = false;
        needsGesture = false;
        pauseInternal();
        return;
      }
      if (fromGesture) {
        externallyPaused = false;
        needsGesture = false;
      }
      if (externallyPaused || needsGesture) return;
      if (!active || audio.paused) {
        startInternal();
      }
    },

    onPlaybackResumed() {
      if (destroyed || disabled) return;
      externallyPaused = false;
      needsGesture = false;
      if (desired && (!active || audio.paused)) {
        startInternal();
      }
    },

    onUserGesture() {
      if (destroyed || disabled) return;
      externallyPaused = false;
      needsGesture = false;
      if (desired && (!active || audio.paused)) {
        startInternal();
      }
    },

    stop() {
      if (destroyed || disabled) return;
      desired = false;
      externallyPaused = false;
      needsGesture = false;
      opToken += 1;
      pauseInternal();
    },

    isActive() {
      return Boolean(!destroyed && !disabled && active && audio && !audio.paused);
    },

    isStarting() {
      return Boolean(!destroyed && !disabled && desired && inFlight && !externallyPaused && !needsGesture);
    },

    isExternallyPaused() {
      return externallyPaused;
    },

    needsUserGesture() {
      return Boolean(!destroyed && !disabled && needsGesture);
    },

    dispose() {
      if (destroyed) return;
      destroyed = true;
      desired = false;
      externallyPaused = false;
      needsGesture = false;
      pendingSelfPauses = 0;
      opToken += 1;
      pauseInternal();
      if (!disabled && audio) {
        audio.removeEventListener?.('playing', onPlay);
        audio.removeEventListener?.('pause', onPause);
        audio.removeEventListener?.('ended', onEnded);
        try {
          audio.removeAttribute?.('src');
          audio.load?.();
        } catch {
          // Ignore teardown errors.
        }
      }
      if (blobUrl && typeof revokeObjectURL === 'function') {
        try {
          revokeObjectURL(blobUrl);
        } catch {
          // Ignore revoke errors.
        }
        blobUrl = '';
      }
    },
  };
}
