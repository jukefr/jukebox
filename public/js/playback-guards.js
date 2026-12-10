/**
 * Pure playback-safety guards shared by public/js/room.js and unit tests.
 *
 * Locking a phone triggers background throttling, hardware video-decoder
 * suspension, and transient radio/network blips. These helpers keep those
 * interrupts from being mistaken for natural track endings or fatal errors
 * that would skip songs in the room queue.
 */

/**
 * Return true when an "ended" / "finish" event arrived too early to be a
 * genuine end of the current track.
 */
export function isPrematureTrackEnd({
  currentTime = 0,
  duration = 0,
  durationHint = 0,
  hasStarted = true,
  hidden = false,
} = {}) {
  const cur = Number.isFinite(currentTime) && currentTime > 0 ? currentTime : 0;
  const dur = Number.isFinite(duration) && duration > 0 ? duration : 0;
  const hint = Number.isFinite(durationHint) && durationHint > 0 ? durationHint : 0;
  const knownDuration = Math.max(dur, hint);

  if (knownDuration > 0) {
    if (!hasStarted && cur < 0.5 && knownDuration > 1) return true;
    const tolerance = Math.min(8, Math.max(2.5, knownDuration * 0.04));
    return knownDuration - cur > tolerance;
  }

  if (!hasStarted && cur < 1) return true;
  if (hidden && cur < 1) return true;
  return false;
}

/**
 * Decide whether a native <audio> premature-ended event should trigger stream
 * recovery / hold / fallback instead of advancing the room queue.
 *
 * @param {{
 *   premature?: boolean,
 *   recoveryCount?: number,
 *   maxRecoveries?: number,
 *   currentTime?: number,
 *   duration?: number,
 *   lastRecoveryPosition?: number | null,
 *   hidden?: boolean,
 * }} [options]
 */
export function shouldRecoverNativeEnd({
  premature = false,
  recoveryCount = 0,
  maxRecoveries = 2,
  currentTime = 0,
  duration = 0,
  lastRecoveryPosition = null,
  hidden = false,
} = {}) {
  if (!premature) return false;
  const cur = Number.isFinite(currentTime) && currentTime > 0 ? currentTime : 0;
  const dur = Number.isFinite(duration) && duration > 0 ? duration : 0;

  // Never advance/skip on a premature track end while the phone is locked;
  // scheduleNativeRecovery retries up to maxRecoveries and then holds until
  // foreground or lock-screen Play.
  if (hidden) return true;

  // If the <audio> container itself reports substantial remaining duration,
  // this is a mid-stream drop, never a metadata mismatch — recover or fall
  // back rather than skipping.
  const containerTolerance = dur > 0 ? Math.min(8, Math.max(2.5, dur * 0.04)) : 0;
  const containerStillHasAudio = dur > 0 && dur - cur > containerTolerance;
  if (containerStillHasAudio) return true;

  // When visible and the container itself ended at the exact same timestamp
  // (>= 10s) after a fresh retry (only durationHint was larger), accept that
  // the actual media file ends there rather than looping.
  if (
    recoveryCount >= 1
    && lastRecoveryPosition !== null
    && Number.isFinite(lastRecoveryPosition)
    && cur >= 10
    && Math.abs(cur - lastRecoveryPosition) < 1.5
  ) {
    return false;
  }

  // Otherwise always route through recovery (which retries up to maxRecoveries
  // and then falls back to iframe when visible) instead of skipping mid-song.
  void maxRecoveries;
  return true;
}

/**
 * Decide whether a legacy iframe error (YouTube or SoundCloud) should
 * automatically skip the track for the room.
 *
 * Never auto-skip while the page is hidden (screen locked / backgrounded) or
 * immediately after waking from lock, and never auto-skip transient
 * HTML5/decoder errors after a track already started.
 */
export function shouldSkipOnIframeError({
  provider = 'youtube',
  errorCode = 0,
  hasStarted = false,
  hidden = false,
  recentlyHidden = false,
  isTimeout = false,
} = {}) {
  if (hidden || recentlyHidden) return false;

  if (provider === 'youtube') {
    // 2 = invalid parameter, 100 = private/deleted, 101/150 = embed blocked.
    const permanentCodes = new Set([2, 100, 101, 150]);
    if (permanentCodes.has(Number(errorCode))) return true;
    // Code 5 (HTML5 player error) or unknown errors after playback already
    // started are transient decoder/focus interrupts, not unplayable tracks.
    if (hasStarted) return false;
    return Number(errorCode) === 5;
  }

  if (provider === 'soundcloud') {
    if (hasStarted) return false;
    return Boolean(isTimeout || !hasStarted);
  }

  return !hasStarted;
}

/**
 * Decide whether an iframe ENDED / FINISH event should be ignored rather than
 * advancing the room queue.
 */
export function shouldIgnoreIframeEnd({
  premature = false,
  hidden = false,
  recentlyHidden = false,
  hasStarted = true,
  provider = 'youtube',
  currentTime = 0,
} = {}) {
  if (!premature) return false;
  if (hidden || recentlyHidden || !hasStarted) return true;
  if (provider === 'youtube') return true;
  const cur = Number.isFinite(currentTime) && currentTime > 0 ? currentTime : 0;
  // Allow visible SoundCloud Go+ 30-second previews to advance when the widget
  // reports full track duration but stops cleanly at 30s.
  if (provider === 'soundcloud' && cur >= 27 && cur <= 33) return false;
  return true;
}

/**
 * Decide whether a NotAllowedError on audio.play() should fall back to muted
 * playback. When the phone is locked, muting silently would let playback burn
 * through the queue unheard.
 */
export function shouldMuteOnPlayBlocked({ hidden = false, userExplicitMute = false } = {}) {
  if (userExplicitMute) return true;
  return !hidden;
}

/**
 * Decide whether a failed native media resolve should still mount the
 * provider's official iframe while the tab is hidden (e.g. a desktop
 * background tab).
 *
 * Only allow hidden iframe fallback when the proxy definitively reports that
 * the track requires the official iframe (DRM-only SoundCloud tracks with an
 * embedUrl, or YouTube live streams). Transient proxy/network errors and
 * non-embeddable tracks still hold until the page returns to the foreground so
 * a locked phone never skips songs.
 */
export function shouldFallbackToIframeWhileHidden({
  provider = 'youtube',
  reason = '',
  hasEmbedUrl = false,
} = {}) {
  if (provider === 'soundcloud') {
    return reason === 'no-transcoding' && Boolean(hasEmbedUrl);
  }
  if (provider === 'youtube') {
    return reason === 'live';
  }
  return false;
}
