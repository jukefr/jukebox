import { describe, expect, test } from 'bun:test';

import {
  canPlayProgressiveMime,
  classifySoundCloudPause,
  computeTrackStartPosition,
  findSoundCloudPlaylistSkipIndex,
  findSoundCloudPlaylistStubIndex,
  hasSoundCloudPlaylistTrackStub,
  isPrematureTrackEnd,
  isSoundCloudSyntheticPlay,
  reconcileSoundCloudPosition,
  shouldFallbackToIframeWhileHidden,
  shouldIgnoreIframeEnd,
  shouldMuteOnPlayBlocked,
  shouldRecoverNativeEnd,
  shouldSkipOnIframeError,
  shouldUseSoundCloudPlaylistWidget,
  updateClockOffset,
} from '../public/js/playback-guards.js';

describe('playback guards (lock-screen anti-skip)', () => {
  describe('isPrematureTrackEnd', () => {
    test('treats natural end of short and long tracks as non-premature', () => {
      // 4-second fixture WAV reaching end
      expect(isPrematureTrackEnd({ currentTime: 4.0, duration: 4.0, durationHint: 4.0, hasStarted: true })).toBe(false);
      expect(isPrematureTrackEnd({ currentTime: 3.5, duration: 4.0, durationHint: 4.0, hasStarted: true })).toBe(false);
      // 3m30s track finishing within 8s tolerance
      expect(isPrematureTrackEnd({ currentTime: 205, duration: 210, durationHint: 210, hasStarted: true })).toBe(false);
      // 1-hour mix finishing near the end
      expect(isPrematureTrackEnd({ currentTime: 3594, duration: 3600, durationHint: 3600, hasStarted: true })).toBe(false);
      // 30s SoundCloud snipped preview finishing at 29s
      expect(isPrematureTrackEnd({ currentTime: 29, duration: 30, durationHint: 30, hasStarted: true })).toBe(false);
    });

    test('flags mid-track EOF, truncated streams, and zero-second ended events as premature', () => {
      // Mid-song stream drop when phone locks
      expect(isPrematureTrackEnd({ currentTime: 45, duration: 210, durationHint: 210, hasStarted: true, hidden: true })).toBe(true);
      // Truncated HTTP stream where <audio>.duration collapsed to 45s while hint is 210s
      expect(isPrematureTrackEnd({ currentTime: 45, duration: 45, durationHint: 210, hasStarted: true, hidden: true })).toBe(true);
      // 4s track that never started and fired ended at 0.0s
      expect(isPrematureTrackEnd({ currentTime: 0, duration: 4, durationHint: 4, hasStarted: false, hidden: true })).toBe(true);
      // Unknown duration firing ended before playing or at 0s while locked
      expect(isPrematureTrackEnd({ currentTime: 0, duration: 0, durationHint: 0, hasStarted: false, hidden: false })).toBe(true);
      expect(isPrematureTrackEnd({ currentTime: 0.2, duration: 0, durationHint: 0, hasStarted: true, hidden: true })).toBe(true);
      // Unknown duration after real playback is accepted
      expect(isPrematureTrackEnd({ currentTime: 180, duration: 0, durationHint: 0, hasStarted: true, hidden: true })).toBe(false);
    });
  });

  describe('shouldRecoverNativeEnd', () => {
    test('never skips on premature end while locked, and routes mid-container drops to recovery/fallback', () => {
      expect(shouldRecoverNativeEnd({ premature: false, recoveryCount: 0, currentTime: 210, duration: 210 })).toBe(false);
      expect(shouldRecoverNativeEnd({ premature: true, recoveryCount: 0, currentTime: 45, duration: 210, lastRecoveryPosition: null })).toBe(true);
      expect(shouldRecoverNativeEnd({ premature: true, recoveryCount: 1, currentTime: 120, duration: 210, lastRecoveryPosition: 45 })).toBe(true);

      // While locked (hidden), NEVER skip even on repeated EOF at the same mid-track timestamp or after max retries.
      expect(shouldRecoverNativeEnd({ premature: true, recoveryCount: 1, currentTime: 45.2, duration: 210, lastRecoveryPosition: 45, hidden: true })).toBe(true);
      expect(shouldRecoverNativeEnd({ premature: true, recoveryCount: 1, currentTime: 45.2, duration: 45.2, lastRecoveryPosition: 45, hidden: true })).toBe(true);
      expect(shouldRecoverNativeEnd({ premature: true, recoveryCount: 3, currentTime: 45, duration: 210, lastRecoveryPosition: 20, hidden: true })).toBe(true);
      expect(shouldRecoverNativeEnd({ premature: true, recoveryCount: 3, currentTime: 0.1, duration: 0, lastRecoveryPosition: 0, hidden: true })).toBe(true);

      // While visible, if <audio>.duration still says substantial audio remains (45s of 210s),
      // route to recovery/fallback instead of skipping even if it repeated at 45s.
      expect(shouldRecoverNativeEnd({ premature: true, recoveryCount: 1, currentTime: 45.2, duration: 210, lastRecoveryPosition: 45, hidden: false })).toBe(true);
      expect(shouldRecoverNativeEnd({ premature: true, recoveryCount: 3, currentTime: 45, duration: 210, lastRecoveryPosition: 20, hidden: false })).toBe(true);

      // Verified visible metadata mismatch: container itself ended at 180s both times (only durationHint was larger).
      expect(shouldRecoverNativeEnd({ premature: true, recoveryCount: 1, currentTime: 180.2, duration: 180.2, lastRecoveryPosition: 180, hidden: false })).toBe(false);

      // Verified hidden metadata mismatch after exhausting maxRecoveries fresh retries:
      // container itself ended at the exact same timestamp (>= 10s), breaking any infinite loop.
      expect(shouldRecoverNativeEnd({ premature: true, recoveryCount: 2, maxRecoveries: 2, currentTime: 180.2, duration: 180.2, lastRecoveryPosition: 180, hidden: true })).toBe(false);
      // Still refuses to skip while hidden if container still has remaining audio.
      expect(shouldRecoverNativeEnd({ premature: true, recoveryCount: 2, maxRecoveries: 2, currentTime: 180.2, duration: 210, lastRecoveryPosition: 180, hidden: true })).toBe(true);
    });
  });

  describe('shouldSkipOnIframeError', () => {
    test('never auto-skips any iframe error or timeout while hidden or right after returning to foreground', () => {
      expect(shouldSkipOnIframeError({ provider: 'youtube', errorCode: 5, hasStarted: true, hidden: true })).toBe(false);
      expect(shouldSkipOnIframeError({ provider: 'youtube', errorCode: 100, hasStarted: false, hidden: true })).toBe(false);
      expect(shouldSkipOnIframeError({ provider: 'youtube', errorCode: 150, hasStarted: false, hidden: true })).toBe(false);
      expect(shouldSkipOnIframeError({ provider: 'soundcloud', hasStarted: false, hidden: true, isTimeout: true })).toBe(false);
      expect(shouldSkipOnIframeError({ provider: 'soundcloud', hasStarted: true, hidden: true })).toBe(false);
      // Queued timeout / error flushing right after unlock must NOT auto-skip.
      expect(shouldSkipOnIframeError({ provider: 'soundcloud', hasStarted: false, hidden: false, recentlyHidden: true, isTimeout: true })).toBe(false);
      expect(shouldSkipOnIframeError({ provider: 'youtube', errorCode: 100, hasStarted: false, hidden: false, recentlyHidden: true })).toBe(false);
    });

    test('does not auto-skip transient decoder errors after playback already started', () => {
      expect(shouldSkipOnIframeError({ provider: 'youtube', errorCode: 5, hasStarted: true, hidden: false })).toBe(false);
      expect(shouldSkipOnIframeError({ provider: 'soundcloud', hasStarted: true, hidden: false })).toBe(false);
    });

    test('still auto-skips genuinely unplayable tracks when visible', () => {
      expect(shouldSkipOnIframeError({ provider: 'youtube', errorCode: 100, hasStarted: false, hidden: false })).toBe(true);
      expect(shouldSkipOnIframeError({ provider: 'youtube', errorCode: 101, hasStarted: false, hidden: false })).toBe(true);
      expect(shouldSkipOnIframeError({ provider: 'youtube', errorCode: 150, hasStarted: false, hidden: false })).toBe(true);
      expect(shouldSkipOnIframeError({ provider: 'youtube', errorCode: 2, hasStarted: false, hidden: false })).toBe(true);
      expect(shouldSkipOnIframeError({ provider: 'soundcloud', hasStarted: false, hidden: false, isTimeout: true })).toBe(true);
    });
  });

  describe('shouldIgnoreIframeEnd', () => {
    test('ignores premature iframe ENDED/FINISH while hidden, right after returning to foreground, or mid-video on YouTube', () => {
      expect(shouldIgnoreIframeEnd({ premature: false, hidden: true, provider: 'youtube', currentTime: 210 })).toBe(false);
      expect(shouldIgnoreIframeEnd({ premature: true, hidden: true, provider: 'youtube', currentTime: 45 })).toBe(true);
      expect(shouldIgnoreIframeEnd({ premature: true, hidden: false, recentlyHidden: true, provider: 'youtube', currentTime: 45 })).toBe(true);
      expect(shouldIgnoreIframeEnd({ premature: true, hidden: false, recentlyHidden: false, hasStarted: true, provider: 'youtube', currentTime: 45 })).toBe(true);
      expect(shouldIgnoreIframeEnd({ premature: true, hidden: false, recentlyHidden: true, hasStarted: true, provider: 'soundcloud', currentTime: 30 })).toBe(true);
      expect(shouldIgnoreIframeEnd({ premature: true, hidden: false, recentlyHidden: false, hasStarted: true, provider: 'soundcloud', currentTime: 80 })).toBe(true);
      // Visible SoundCloud Go+ 30-second preview reaching 30s advances cleanly.
      expect(shouldIgnoreIframeEnd({ premature: true, hidden: false, recentlyHidden: false, hasStarted: true, provider: 'soundcloud', currentTime: 30 })).toBe(false);
      // Confirmed SoundCloud Go+ 30s preview (SNIP / relativePosition=1) also advances while hidden or recentlyHidden.
      expect(shouldIgnoreIframeEnd({ premature: true, hidden: true, recentlyHidden: false, hasStarted: true, provider: 'soundcloud', currentTime: 30, confirmedPreview: true })).toBe(false);
      expect(shouldIgnoreIframeEnd({ premature: true, hidden: false, recentlyHidden: true, hasStarted: true, provider: 'soundcloud', currentTime: 29.8, confirmedPreview: true })).toBe(false);
      // Still ignores mid-track drop at 12s even if confirmedPreview were somehow set.
      expect(shouldIgnoreIframeEnd({ premature: true, hidden: true, hasStarted: true, provider: 'soundcloud', currentTime: 12, confirmedPreview: true })).toBe(true);
    });
  });

  describe('shouldMuteOnPlayBlocked', () => {
    test('blocks silent auto-mute when phone is locked while preserving visible autoplay fallback', () => {
      expect(shouldMuteOnPlayBlocked({ hidden: true, userExplicitMute: false })).toBe(false);
      expect(shouldMuteOnPlayBlocked({ hidden: false, userExplicitMute: false })).toBe(true);
      expect(shouldMuteOnPlayBlocked({ hidden: true, userExplicitMute: true })).toBe(true);
    });
  });

  describe('shouldFallbackToIframeWhileHidden', () => {
    test('allows hidden iframe fallback only for definitive iframe-only tracks', () => {
      expect(shouldFallbackToIframeWhileHidden({ provider: 'soundcloud', reason: 'no-transcoding', hasEmbedUrl: true })).toBe(true);
      expect(shouldFallbackToIframeWhileHidden({ provider: 'soundcloud', reason: 'no-transcoding', hasEmbedUrl: false })).toBe(false);
      expect(shouldFallbackToIframeWhileHidden({ provider: 'soundcloud', reason: 'unavailable', hasEmbedUrl: true })).toBe(false);
      expect(shouldFallbackToIframeWhileHidden({ provider: 'soundcloud', reason: 'track-500', hasEmbedUrl: true })).toBe(false);
      expect(shouldFallbackToIframeWhileHidden({ provider: 'soundcloud', reason: '', hasEmbedUrl: true })).toBe(false);
      expect(shouldFallbackToIframeWhileHidden({ provider: 'youtube', reason: 'live', hasEmbedUrl: false })).toBe(true);
      expect(shouldFallbackToIframeWhileHidden({ provider: 'youtube', reason: 'unavailable', hasEmbedUrl: false })).toBe(false);
      expect(shouldFallbackToIframeWhileHidden({ provider: 'youtube', reason: '', hasEmbedUrl: false })).toBe(false);
    });
  });

  describe('canPlayProgressiveMime', () => {
    test('detects unsupported WebM Opus on iOS Safari while accepting MP4/MPEG/WAV', () => {
      const iosSafariAudio = {
        canPlayType(mime: string) {
          if (mime.includes('webm') || mime.includes('opus')) return '';
          if (mime.includes('mp4') || mime.includes('mpeg') || mime.includes('wav')) return 'probably';
          return '';
        },
      };
      expect(canPlayProgressiveMime(iosSafariAudio, 'audio/webm; codecs="opus"')).toBe(false);
      expect(canPlayProgressiveMime(iosSafariAudio, 'audio/webm')).toBe(false);
      expect(canPlayProgressiveMime(iosSafariAudio, 'audio/mp4; codecs="mp4a.40.2"')).toBe(true);
      expect(canPlayProgressiveMime(iosSafariAudio, 'audio/mpeg')).toBe(true);
      expect(canPlayProgressiveMime(iosSafariAudio, 'audio/wav')).toBe(true);
      expect(canPlayProgressiveMime(iosSafariAudio, '')).toBe(true);
      expect(canPlayProgressiveMime(null, 'audio/webm')).toBe(true);
    });
  });

  describe('updateClockOffset', () => {
    test('rejects single sleep-delayed outliers and re-anchors on sustained clock jumps', () => {
      let state = updateClockOffset(undefined, 100);
      expect(state.synced).toBe(true);
      expect(state.offset).toBe(100);

      // Normal jitter smooths gently.
      state = updateClockOffset(state, 150);
      expect(state.offset).toBeCloseTo(110, 5);

      // Single 15s delayed packet after phone wake must NOT corrupt offset.
      const beforeOutlier = state.offset;
      state = updateClockOffset(state, beforeOutlier - 15_000);
      expect(state.offset).toBe(beforeOutlier);
      expect(state.outlierCount).toBe(1);

      // Normal packet resets outlier counter.
      state = updateClockOffset(state, beforeOutlier + 20);
      expect(state.outlierCount).toBe(0);

      // 3 consecutive samples agreeing around +60s re-anchor (genuine OS clock jump).
      state = updateClockOffset(state, 60_000);
      expect(state.offset).toBeLessThan(1000);
      state = updateClockOffset(state, 60_100);
      expect(state.offset).toBeLessThan(1000);
      state = updateClockOffset(state, 60_050);
      expect(state.offset).toBe(60_050);
      expect(state.outlierCount).toBe(0);
    });
  });

  describe('reconcileSoundCloudPosition', () => {
    test('never locks out permanently after a >1s buffering stall and still blocks stale post-seek events', () => {
      // Buffering stall: lastPosition was 40s at t=1000ms, widget buffered for 3.5s,
      // then resumed PLAY_PROGRESS at 40.2s at t=4500ms.
      const afterStall = reconcileSoundCloudPosition({
        next: 40.2,
        force: false,
        playing: true,
        lastPosition: 40.0,
        lastPositionAt: 1000,
        now: 4500,
      });
      expect(afterStall.accepted).toBe(true);
      expect(afterStall.position).toBe(40.2);
      expect(afterStall.positionAt).toBe(4500);

      // Stale pre-seek PLAY_PROGRESS right after a forced seek to 80s is rejected.
      const stalePostSeek = reconcileSoundCloudPosition({
        next: 12.0,
        force: false,
        playing: true,
        lastPosition: 80.0,
        lastPositionAt: 5000,
        now: 5400,
        lastForcedSeekAt: 5000,
      });
      expect(stalePostSeek.accepted).toBe(false);
      expect(stalePostSeek.position).toBe(80.0);

      // Two consecutive consistent progress events outside seek grace self-heal.
      const o1 = reconcileSoundCloudPosition({
        next: 50.0,
        force: false,
        playing: true,
        lastPosition: 80.0,
        lastPositionAt: 10_000,
        now: 10_500,
        lastForcedSeekAt: 1000,
        consecutiveOutliers: 0,
        lastOutlier: 0,
      });
      expect(o1.accepted).toBe(false);
      expect(o1.consecutiveOutliers).toBe(1);

      const o2 = reconcileSoundCloudPosition({
        next: 50.3,
        force: false,
        playing: true,
        lastPosition: 80.0,
        lastPositionAt: 10_000,
        now: 10_800,
        lastForcedSeekAt: 1000,
        consecutiveOutliers: o1.consecutiveOutliers,
        lastOutlier: o1.lastOutlier,
      });
      expect(o2.accepted).toBe(true);
      expect(o2.position).toBe(50.3);
    });
  });

  describe('computeTrackStartPosition', () => {
    test('keeps fresh host tracks at 0 after throttled loads while preserving mid-track resumes and guest sync', () => {
      // Fresh host track: initialTarget was 0.08s before throttled 2.8s iframe load -> MUST return 0!
      expect(computeTrackStartPosition({
        hasExplicitResume: false,
        isHost: true,
        initialTarget: 0.08,
        currentTarget: 2.9,
      })).toBe(0);

      // Host resuming a mid-track room anchor (e.g. reload at 45s) keeps initialTarget.
      expect(computeTrackStartPosition({
        hasExplicitResume: false,
        isHost: true,
        initialTarget: 45,
        currentTarget: 47,
      })).toBe(45);

      // Explicit resumeAt always wins for recovery.
      expect(computeTrackStartPosition({
        hasExplicitResume: true,
        resumeAt: 82.5,
        isHost: true,
        initialTarget: 0.1,
        currentTarget: 90,
      })).toBe(82.5);

      // Guests always join at the live currentTarget.
      expect(computeTrackStartPosition({
        hasExplicitResume: false,
        isHost: false,
        initialTarget: 0.1,
        currentTarget: 3.4,
      })).toBe(3.4);
    });
  });

  describe('isSoundCloudSyntheticPlay', () => {
    test('flags synthetic loadedProgress=0 / zero-position PLAY before real progress and accepts real resumes', () => {
      expect(isSoundCloudSyntheticPlay({ loadedProgress: 0, currentPosition: 0 }, { hasRealProgress: false })).toBe(true);
      expect(isSoundCloudSyntheticPlay({ loadedProgress: 0, currentPosition: 500 }, { hasRealProgress: false })).toBe(true);
      expect(isSoundCloudSyntheticPlay({ currentPosition: 0, relativePosition: 0 }, { hasRealProgress: false })).toBe(true);
      expect(isSoundCloudSyntheticPlay(undefined, { hasRealProgress: false })).toBe(true);

      // Real mid-track play with loaded bytes or prior real progress is not synthetic.
      expect(isSoundCloudSyntheticPlay({ loadedProgress: 0.3, currentPosition: 12000 }, { hasRealProgress: false })).toBe(false);
      expect(isSoundCloudSyntheticPlay({ loadedProgress: 0, currentPosition: 0 }, { hasRealProgress: true })).toBe(false);
    });
  });

  describe('classifySoundCloudPause', () => {
    test('recovers hidden and recently-hidden pauses even before 1.5s confirmation on both host and guest', () => {
      // Previously fell into the host dead zone (< 1.5s, playbackConfirmed === false)!
      expect(classifySoundCloudPause({
        isHost: true,
        userRequested: false,
        hasStarted: false,
        playbackConfirmed: false,
        endingNow: false,
        nearEnd: false,
        hidden: true,
        recentlyHidden: false,
        roomPlaying: true,
      })).toBe('recover-interrupt');

      expect(classifySoundCloudPause({
        isHost: true,
        userRequested: false,
        hasStarted: true,
        playbackConfirmed: false,
        endingNow: false,
        nearEnd: false,
        hidden: false,
        recentlyHidden: true,
        roomPlaying: true,
      })).toBe('recover-interrupt');

      // Early guest hidden pause also recovers cleanly.
      expect(classifySoundCloudPause({
        isHost: false,
        hasStarted: false,
        hidden: true,
        roomPlaying: true,
        guestLocalPause: false,
        nearEnd: false,
      })).toBe('recover-interrupt');

      // Explicit pause on host reports immediately; visible confirmed OS pause defers.
      expect(classifySoundCloudPause({
        isHost: true,
        userRequested: true,
        hasStarted: true,
        hidden: true,
        roomPlaying: true,
      })).toBe('report-explicit');

      expect(classifySoundCloudPause({
        isHost: true,
        userRequested: false,
        hasStarted: true,
        playbackConfirmed: true,
        hidden: false,
        recentlyHidden: false,
        roomPlaying: true,
      })).toBe('report-deferred');

      // Pre-FINISH nearEnd pauses and visible pre-confirmation autoplay refusals are ignored.
      expect(classifySoundCloudPause({
        isHost: true,
        hidden: true,
        nearEnd: true,
        roomPlaying: true,
      })).toBe('ignore');
      expect(classifySoundCloudPause({
        isHost: true,
        hasStarted: false,
        playbackConfirmed: false,
        hidden: false,
        recentlyHidden: false,
        roomPlaying: true,
      })).toBe('ignore');
    });
  });

  describe('SoundCloud playlist widget skip helpers', () => {
    const playlistId = 'https://api.soundcloud.com/playlists/200001';
    const makeItem = (id: number, playlistIndex: number, overrides: Record<string, unknown> = {}) => ({
      provider: 'soundcloud',
      sourceId: `https://api.soundcloud.com/tracks/${id}`,
      embedUrl: `https://w.soundcloud.com/player/?url=https%3A%2F%2Fapi.soundcloud.com%2Ftracks%2F${id}`,
      playlistId,
      playlistIndex,
      ...overrides,
    });

    test('shouldUseSoundCloudPlaylistWidget enables playlist mode across the default <500 window and honors explicit maxIndex overrides', () => {
      const t0 = makeItem(100001, 0);
      const t1 = makeItem(100002, 1);
      const t55 = makeItem(100055, 55);
      const t499 = makeItem(100499, 499);
      const t500 = makeItem(100500, 500);
      const single = makeItem(100099, 0, { playlistId: '' });

      expect(shouldUseSoundCloudPlaylistWidget(t0, [t1])).toBe(true);
      expect(shouldUseSoundCloudPlaylistWidget(t0, [t55])).toBe(true);
      expect(shouldUseSoundCloudPlaylistWidget(t55, [t0])).toBe(true);
      expect(shouldUseSoundCloudPlaylistWidget(t55, [t499])).toBe(true);
      expect(shouldUseSoundCloudPlaylistWidget(t0, [])).toBe(false);
      expect(shouldUseSoundCloudPlaylistWidget(t0, [t500])).toBe(false);
      expect(shouldUseSoundCloudPlaylistWidget(t500, [t0])).toBe(false);
      expect(shouldUseSoundCloudPlaylistWidget(single, [t1])).toBe(false);
      expect(shouldUseSoundCloudPlaylistWidget(makeItem(100001, 0, { embedUrl: '' }), [t1])).toBe(false);
      // Explicit maxIndex override (including 0) is still honored.
      expect(shouldUseSoundCloudPlaylistWidget(t0, [t55], { maxIndex: 50 })).toBe(false);
      expect(shouldUseSoundCloudPlaylistWidget(t55, [t0], { maxIndex: 50 })).toBe(false);
      expect(shouldUseSoundCloudPlaylistWidget(t0, [t1], { maxIndex: 50 })).toBe(true);
      expect(shouldUseSoundCloudPlaylistWidget(t0, [t1], { maxIndex: 0 })).toBe(false);
    });

    test('findSoundCloudPlaylistSkipIndex locates hydrated playable tracks and rejects stubs, playable:false, and blocked tracks', () => {
      const sounds = Array.from({ length: 65 }, (_, idx) => (
        idx < 50
          ? { id: 100000 + idx, title: `Track ${idx}`, duration: 180_000, policy: 'ALLOW', streamable: true, playable: true }
          : { id: 100000 + idx, playable: true } // lazy-paginated unhydrated stub
      ));
      sounds[5] = { id: 100005, title: 'Blocked Track', duration: 180_000, policy: 'BLOCK', streamable: true, playable: false };
      sounds[6] = { id: 100006, title: 'Unstreamable', duration: 180_000, policy: 'ALLOW', streamable: false, playable: true };
      sounds[7] = { id: 100007, playable: true }; // unhydrated stub inside window
      sounds[8] = { id: 100008, title: 'Not Playable', duration: 180_000, policy: 'ALLOW', streamable: true, playable: false };
      // Hydrated track past index 50 (e.g. after SoundCloud batch hydration completes in compact widget).
      sounds[60] = { id: 100060, title: 'Track 60', duration: 180_000, policy: 'ALLOW', streamable: true, playable: true };

      expect(findSoundCloudPlaylistSkipIndex(sounds, 100000)).toBe(0);
      expect(findSoundCloudPlaylistSkipIndex(sounds, 100029)).toBe(29);
      expect(findSoundCloudPlaylistSkipIndex(sounds, 100049)).toBe(49);
      expect(findSoundCloudPlaylistSkipIndex(sounds, 100060)).toBe(60);
      // Explicit maxIndex option (including 0) is still honored.
      expect(findSoundCloudPlaylistSkipIndex(sounds, 100060, { maxIndex: 50 })).toBe(-1);
      expect(findSoundCloudPlaylistSkipIndex(sounds, 100000, { maxIndex: 0 })).toBe(-1);
      // Unhydrated stubs (whether at index 7 or >= 50) return -1 (triggering refresh/fallback).
      expect(findSoundCloudPlaylistSkipIndex(sounds, 100050)).toBe(-1);
      expect(findSoundCloudPlaylistSkipIndex(sounds, 100055)).toBe(-1);
      expect(findSoundCloudPlaylistSkipIndex(sounds, 100007)).toBe(-1);
      // Blocked, unstreamable, or playable === false -> -1.
      expect(findSoundCloudPlaylistSkipIndex(sounds, 100005)).toBe(-1);
      expect(findSoundCloudPlaylistSkipIndex(sounds, 100006)).toBe(-1);
      expect(findSoundCloudPlaylistSkipIndex(sounds, 100008)).toBe(-1);
      expect(findSoundCloudPlaylistSkipIndex([], 100000)).toBe(-1);

      // findSoundCloudPlaylistStubIndex & hasSoundCloudPlaylistTrackStub distinguish stubs from hydrated or blocked entries.
      expect(findSoundCloudPlaylistStubIndex(sounds, 100007)).toBe(7);
      expect(findSoundCloudPlaylistStubIndex(sounds, 100055)).toBe(55);
      expect(findSoundCloudPlaylistStubIndex(sounds, 100055, { maxIndex: 50 })).toBe(-1);
      expect(findSoundCloudPlaylistStubIndex(sounds, 100007, { maxIndex: 0 })).toBe(-1);
      expect(findSoundCloudPlaylistStubIndex(sounds, 100000)).toBe(-1);
      expect(findSoundCloudPlaylistStubIndex(sounds, 100005)).toBe(-1);
      expect(findSoundCloudPlaylistStubIndex(sounds, 100008)).toBe(-1);
      expect(findSoundCloudPlaylistStubIndex(sounds, 999999)).toBe(-1);
      expect(hasSoundCloudPlaylistTrackStub(sounds, 100007)).toBe(true);
      expect(hasSoundCloudPlaylistTrackStub(sounds, 100055)).toBe(true);
      expect(hasSoundCloudPlaylistTrackStub(sounds, 100000)).toBe(false);
      expect(hasSoundCloudPlaylistTrackStub(sounds, 100005)).toBe(false);
      expect(hasSoundCloudPlaylistTrackStub(sounds, 100008)).toBe(false);
      expect(hasSoundCloudPlaylistTrackStub(sounds, 999999)).toBe(false);
    });
  });
});
