import { describe, expect, test } from 'bun:test';

import {
  isPrematureTrackEnd,
  shouldFallbackToIframeWhileHidden,
  shouldIgnoreIframeEnd,
  shouldMuteOnPlayBlocked,
  shouldRecoverNativeEnd,
  shouldSkipOnIframeError,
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
});
