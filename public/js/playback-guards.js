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

  // If the <audio> container itself reports substantial remaining duration,
  // this is a mid-stream drop, never a metadata mismatch — recover or fall
  // back rather than skipping.
  const containerTolerance = dur > 0 ? Math.min(8, Math.max(2.5, dur * 0.04)) : 0;
  const containerStillHasAudio = dur > 0 && dur - cur > containerTolerance;
  if (containerStillHasAudio) return true;

  const sameContainerEnd = (
    lastRecoveryPosition !== null
    && Number.isFinite(lastRecoveryPosition)
    && cur >= 10
    && Math.abs(cur - lastRecoveryPosition) < 1.5
  );

  // While locked (hidden), retry up to maxRecoveries and never skip on a
  // zero/unknown duration or mid-container drop. Only accept EOF when the
  // container itself repeatedly ended at the exact same timestamp (>= 10s)
  // across maxRecoveries fresh retries (only durationHint was larger).
  if (hidden) {
    if (dur > 0 && recoveryCount >= maxRecoveries && sameContainerEnd) {
      return false;
    }
    return true;
  }

  // When visible and the container itself ended at the exact same timestamp
  // (>= 10s) after a fresh retry (only durationHint was larger), accept that
  // the actual media file ends there rather than looping.
  if (recoveryCount >= 1 && sameContainerEnd) {
    return false;
  }

  // Otherwise always route through recovery (which retries up to maxRecoveries
  // and then falls back to iframe when visible) instead of skipping mid-song.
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
  confirmedPreview = false,
} = {}) {
  if (!premature) return false;
  if (!hasStarted) return true;
  const cur = Number.isFinite(currentTime) && currentTime > 0 ? currentTime : 0;
  // Confirmed SoundCloud Go+ 30-second previews (policy SNIP or relativePosition === 1)
  // advance cleanly even when the tab is hidden or just returned to the foreground.
  if (provider === 'soundcloud' && confirmedPreview && cur >= 27 && cur <= 33) {
    return false;
  }
  if (hidden || recentlyHidden) return true;
  if (provider === 'youtube') return true;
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

/**
 * Check whether an HTMLAudioElement can play a progressive audio MIME type
 * (guards iOS Safari against unplayable audio/webm Opus streams).
 */
export function canPlayProgressiveMime(audio, mimeType) {
  if (!audio || typeof audio.canPlayType !== 'function') return true;
  const raw = String(mimeType || '').trim();
  if (!raw) return true;
  try {
    if (audio.canPlayType(raw)) return true;
    const base = raw.split(';')[0].trim();
    if (base && base !== raw && audio.canPlayType(base)) return true;
    return false;
  } catch {
    return true;
  }
}

/**
 * Smooth server clock offset while rejecting single sleep/throttle outliers
 * (e.g. a Socket.IO message queued while the phone was suspended). If 3
 * consecutive samples agree within 1.5s in a new range, treat it as a real
 * device clock adjustment and re-anchor.
 */
export function updateClockOffset(state, sample) {
  const prev = state || {
    synced: false,
    offset: 0,
    outlierCount: 0,
    outlierAnchor: 0,
  };
  if (!Number.isFinite(sample)) return prev;
  if (!prev.synced) {
    return {
      synced: true,
      offset: sample,
      outlierCount: 0,
      outlierAnchor: 0,
    };
  }
  const delta = sample - prev.offset;
  if (Math.abs(delta) > 3000) {
    const consistentWithOutlier = prev.outlierCount > 0 && Math.abs(sample - prev.outlierAnchor) <= 1500;
    const nextCount = consistentWithOutlier ? prev.outlierCount + 1 : 1;
    if (nextCount >= 3) {
      return {
        synced: true,
        offset: sample,
        outlierCount: 0,
        outlierAnchor: 0,
      };
    }
    return {
      synced: true,
      offset: prev.offset,
      outlierCount: nextCount,
      outlierAnchor: sample,
    };
  }
  const clampedStep = Math.max(-500, Math.min(500, delta * 0.2));
  return {
    synced: true,
    offset: prev.offset + clampedStep,
    outlierCount: 0,
    outlierAnchor: 0,
  };
}

/**
 * Reconcile an incoming SoundCloud PLAY_PROGRESS timestamp without locking out
 * after a buffering stall > 1s.
 *
 * Rejects genuine backward jumps relative to the last real widget position
 * right after a seek or while playing, while accepting positions at/ahead of
 * lastPosition even when wall-clock extrapolation drifted ahead during a stall.
 */
export function reconcileSoundCloudPosition({
  next = 0,
  force = false,
  playing = false,
  lastPosition = 0,
  lastPositionAt = 0,
  now = 0,
  lastForcedSeekAt = 0,
  consecutiveOutliers = 0,
  lastOutlier = 0,
} = {}) {
  const cleanNext = Math.max(0, Number(next) || 0);
  if (force || !playing) {
    return {
      accepted: true,
      position: cleanNext,
      positionAt: now,
      consecutiveOutliers: 0,
      lastOutlier: 0,
    };
  }

  const elapsed = Math.max(0, (now - lastPositionAt) / 1000);
  const extrapolated = lastPosition + elapsed;
  const recentSeek = lastForcedSeekAt > 0 && now - lastForcedSeekAt < 2500;

  // Reject genuine backward jumps (e.g. stale pre-seek PLAY_PROGRESS),
  // or impossible forward teleports beyond extrapolated + 4s.
  // Importantly, compare backward jumps against lastPosition (not extrapolated)
  // so a buffering stall > 1s never permanently locks out subsequent progress!
  const backwardJump = cleanNext < lastPosition - (recentSeek ? 0.5 : 1.0);
  const forwardJump = cleanNext > extrapolated + 4.0;

  if (!backwardJump && !forwardJump) {
    return {
      accepted: true,
      position: cleanNext,
      positionAt: now,
      consecutiveOutliers: 0,
      lastOutlier: 0,
    };
  }

  // Self-heal if 2 consecutive progress events corroborate the new timeline
  // (e.g. after an unannounced widget seek or codec resync).
  if (
    !recentSeek
    && consecutiveOutliers >= 1
    && cleanNext >= lastOutlier - 0.25
    && cleanNext <= lastOutlier + 2.5
  ) {
    return {
      accepted: true,
      position: cleanNext,
      positionAt: now,
      consecutiveOutliers: 0,
      lastOutlier: 0,
    };
  }

  return {
    accepted: false,
    position: lastPosition,
    positionAt: lastPositionAt,
    consecutiveOutliers: consecutiveOutliers + 1,
    lastOutlier: cleanNext,
  };
}

/**
 * Compute the initial start/seek position for a track after an async resolve
 * or iframe load completes.
 *
 * For the host, fresh tracks whose initial target captured BEFORE async loading
 * was < 1.5s always start at 0 so throttled background loads never issue a
 * spurious seekTo() that skips the intro. Guests always join at currentTarget.
 */
export function computeTrackStartPosition({
  hasExplicitResume = false,
  resumeAt = 0,
  isHost = false,
  initialTarget = 0,
  currentTarget = 0,
} = {}) {
  if (hasExplicitResume) {
    return Math.max(0, Number(resumeAt) || 0);
  }
  const initial = Math.max(0, Number(initialTarget) || 0);
  if (isHost) {
    return initial < 1.5 ? 0 : initial;
  }
  return Math.max(0, Number(currentTarget) || 0);
}

/**
 * Return true when a SoundCloud widget PLAY event looks like the synthetic
 * pre-buffer event emitted immediately on widget.play() before any audio has
 * loaded or advanced (e.g. when Chromium's OOPIF MediaLoadDeferrer freezes a
 * hidden iframe track at loadedProgress === 0, currentPosition === 0).
 */
export function isSoundCloudSyntheticPlay(event, { hasRealProgress = false } = {}) {
  if (hasRealProgress) return false;
  if (!event || typeof event !== 'object') return true;
  const hasLoadedField = event.loadedProgress !== undefined && event.loadedProgress !== null;
  const loaded = Number(event.loadedProgress);
  const pos = Number(event.currentPosition);
  if (hasLoadedField && Number.isFinite(loaded) && loaded <= 0) return true;
  const hasPos = Number.isFinite(pos) && pos > 0;
  const hasLoaded = hasLoadedField && Number.isFinite(loaded) && loaded > 0;
  return !hasLoaded && !hasPos;
}

/**
 * Classify a SoundCloud widget PAUSE event so hidden/recently-hidden OS pauses
 * are recovered even BEFORE 1.5s of playback confirmation (closing the host
 * and guest early-pause dead zone), while visible pre-confirmation autoplay
 * refusals and pre-FINISH pauses do not pause the room.
 *
 * Returns one of:
 * - 'ignore'
 * - 'report-explicit'
 * - 'report-deferred'
 * - 'recover-interrupt'
 */
export function classifySoundCloudPause({
  isHost = false,
  userRequested = false,
  hasStarted = false,
  playbackConfirmed = false,
  endingNow = false,
  nearEnd = false,
  hidden = false,
  recentlyHidden = false,
  roomPlaying = false,
  guestLocalPause = false,
} = {}) {
  if (endingNow) return 'ignore';
  if (isHost) {
    if (userRequested) return hasStarted ? 'report-explicit' : 'ignore';
    if (hidden || recentlyHidden) {
      return !nearEnd && roomPlaying ? 'recover-interrupt' : 'ignore';
    }
    if (hasStarted && playbackConfirmed) return 'report-deferred';
    return 'ignore';
  }
  if (!guestLocalPause && !nearEnd && roomPlaying && (hidden || recentlyHidden)) {
    return 'recover-interrupt';
  }
  return 'ignore';
}

const SOUNDCLOUD_PLAYLIST_API_RE = /^https:\/\/api\.soundcloud\.com\/playlists\/\d{1,15}$/;

function normalizeSoundCloudMaxIndex(maxIndex) {
  const numeric = Number(maxIndex);
  return Number.isFinite(numeric) ? Math.max(0, numeric) : 500;
}

/**
 * Decide whether a SoundCloud iframe mount should load the track's parent
 * playlist URL so subsequent transitions stay in the same Document via
 * widget.skip(index), bypassing OOPIF MediaLoadDeferrer and iframe reload.
 *
 * Enabled for SoundCloud playlist tracks within the supported widget window
 * (< maxIndex, default 500) when at least one upcoming queued track shares the
 * same playlist within that window.
 */
export function shouldUseSoundCloudPlaylistWidget(item, queue = [], { maxIndex = 500 } = {}) {
  const safeMax = normalizeSoundCloudMaxIndex(maxIndex);
  if (!item || item.provider !== 'soundcloud' || !item.embedUrl) return false;
  if (typeof item.playlistId !== 'string' || !SOUNDCLOUD_PLAYLIST_API_RE.test(item.playlistId)) {
    return false;
  }
  if (!Number.isInteger(item.playlistIndex) || item.playlistIndex < 0 || item.playlistIndex >= safeMax) {
    return false;
  }
  if (!Array.isArray(queue) || queue.length === 0) return false;
  return queue.some(
    (entry) =>
      entry
      && entry.provider === 'soundcloud'
      && Boolean(entry.embedUrl)
      && entry.playlistId === item.playlistId
      && Number.isInteger(entry.playlistIndex)
      && entry.playlistIndex >= 0
      && entry.playlistIndex < safeMax,
  );
}

function isHydratedSoundCloudWidgetTrack(sound) {
  if (!sound || typeof sound !== 'object') return false;
  return Boolean(
    (typeof sound.title === 'string' && sound.title.trim())
    || (Number.isFinite(Number(sound.duration)) && Number(sound.duration) > 0)
    || (typeof sound.permalink_url === 'string' && sound.permalink_url),
  );
}

/**
 * Find the safe widget.skip(index) target for a SoundCloud track inside the
 * sounds array returned by widget.getSounds().
 *
 * Guards against SoundCloud's lazy playlist pagination by rejecting unhydrated
 * stub entries (tracks beyond the initial 5 hydrated at READY until batch
 * hydration completes), blocked/unstreamable tracks, and playable === false
 * entries (which widget-9.js silently skips to the next playable track).
 */
export function findSoundCloudPlaylistSkipIndex(sounds, targetTrackId, { maxIndex = 500 } = {}) {
  if (!Array.isArray(sounds) || sounds.length === 0) return -1;
  const numericId = Number(targetTrackId);
  if (!Number.isFinite(numericId) || numericId <= 0) return -1;
  const limit = Math.min(sounds.length, normalizeSoundCloudMaxIndex(maxIndex));
  for (let index = 0; index < limit; index += 1) {
    const sound = sounds[index];
    if (!sound || typeof sound !== 'object') continue;
    if (Number(sound.id) !== numericId) continue;
    if (!isHydratedSoundCloudWidgetTrack(sound)) return -1;
    if (sound.policy === 'BLOCK' || sound.streamable === false || sound.playable === false) return -1;
    return index;
  }
  return -1;
}

/**
 * Find the index of targetTrackId in widget.getSounds() when it is present as a
 * not-yet-hydrated stub (SoundCloud initially returns full metadata for only
 * the first 5 playlist entries at READY and lazily hydrates tracks beyond that).
 */
export function findSoundCloudPlaylistStubIndex(sounds, targetTrackId, { maxIndex = 500 } = {}) {
  if (!Array.isArray(sounds) || sounds.length === 0) return -1;
  const numericId = Number(targetTrackId);
  if (!Number.isFinite(numericId) || numericId <= 0) return -1;
  const limit = Math.min(sounds.length, normalizeSoundCloudMaxIndex(maxIndex));
  for (let index = 0; index < limit; index += 1) {
    const sound = sounds[index];
    if (!sound || typeof sound !== 'object') continue;
    if (Number(sound.id) !== numericId) continue;
    if (sound.policy === 'BLOCK' || sound.streamable === false || sound.playable === false) return -1;
    return isHydratedSoundCloudWidgetTrack(sound) ? -1 : index;
  }
  return -1;
}

/**
 * Return true when targetTrackId exists in widget.getSounds() as a not-yet-
 * hydrated stub (SoundCloud initially returns full metadata for only the first
 * 5 playlist entries at READY and batch-hydrates the rest asynchronously).
 */
export function hasSoundCloudPlaylistTrackStub(sounds, targetTrackId, { maxIndex = 500 } = {}) {
  return findSoundCloudPlaylistStubIndex(sounds, targetTrackId, { maxIndex }) >= 0;
}
