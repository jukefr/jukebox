import qrcode from '/vendor/qrcode.mjs';
import '/vendor/sortable.min.js';
import { io } from '/socket.io/socket.io.esm.min.js';
import {
  $,
  avatarColors,
  copyText,
  formatTime,
  icon,
  initials,
  loadName,
  saveName,
  toast,
  userId,
} from './lib.js';
import { fill, formatNumber, plural, t } from './i18n.js';
import { chooseHlsPlaybackStrategy, createHlsAudioLoader } from './hls-audio.js';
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
} from './playback-guards.js';
import { createAudioKeepaliveController, shouldHoldAudioKeepalive } from './audio-keepalive.js';
import { createWakeLockController, shouldHoldWakeLock } from './wake-lock.js';
import { classifyAddInput, extractMediaUrlFromClipboard } from './link-parser.js';

// A room is /r/CODE in English and /<locale>/r/CODE everywhere else. Derive
// the locale prefix independently so invalid codes under /<locale>/r/... still
// redirect back to that locale instead of dropping to English.
const roomPath = location.pathname.match(/^\/(?:([a-z]{2})\/)?r\/([A-Za-z0-9]{4,8})\/?$/);
const docLang = (document.documentElement.lang || '').toLowerCase();
const pathLocale = roomPath?.[1]
  || location.pathname.match(/^\/([a-z]{2})(?:\/|$)/)?.[1]
  || (docLang && docLang !== 'en' ? docLang : '');
const localePrefix = pathLocale ? `/${pathLocale}` : '';
const code = (roomPath?.[2] || '').toUpperCase();
const identity = { id: userId(), name: loadName() };
const TEST_MODE = Boolean(window.__JUKEBOX_TEST__);

const els = {
  jbRoom: $('.jb-room'),
  roomName: $('#room-name'),
  roomCode: $('#room-code'),
  codeChip: $('#code-chip'),
  conn: $('#conn'),
  roomIdentity: $('.room-identity'),
  headerRight: $('.room-header-right'),
  presence: $('#presence'),
  presencePopover: $('#presence-popover'),
  main: $('#room-main'),
  hostBanner: $('#host-banner'),
  hostBannerName: $('#host-banner-name'),
  claimBtn: $('#claim-btn'),
  playlistVotes: $('#playlist-votes'),
  playerCard: $('#player-card'),
  playerFrame: $('#player-frame'),
  playerMount: $('#youtube-player'),
  nativeAudio: $('#native-audio'),
  keepaliveAudio: $('#keepalive-audio'),
  nativeVideo: $('#native-video'),
  pipVideo: $('#pip-video'),
  playerPlaceholder: $('#player-placeholder'),
  audioStage: $('#audio-stage'),
  audioBackdrop: $('#audio-backdrop'),
  audioArt: $('#audio-art'),
  audioArtWrap: $('#audio-art-wrap'),
  audioSource: $('#audio-source'),
  audioSourceIcon: $('#audio-source-icon'),
  audioSourceLabel: $('#audio-source-label'),
  soundCloudHost: $('#soundcloud-host'),
  soundBtn: $('#sound-btn'),
  playBtn: $('#play-btn'),
  muteBtn: $('#mute-btn'),
  volumeControl: $('#volume-control'),
  volumeSlider: $('#volume-slider'),
  awakeBtn: $('#awake-btn'),
  miniBtn: $('#mini-btn'),
  pipBtn: $('#pip-btn'),
  skipBtn: $('#skip-btn'),
  nowTitle: $('#now-title'),
  nowSub: $('#now-sub'),
  nowEyebrow: $('.now-eyebrow'),
  progressRow: $('#progress-row'),
  progressTrack: $('#progress-track'),
  progressFill: $('#progress-fill'),
  timeCurrent: $('#time-current'),
  timeTotal: $('#time-total'),
  miniPlayer: $('#mini-player'),
  miniProgressFill: $('#mini-progress-fill'),
  miniSoundBtn: $('#mini-sound-btn'),
  miniArtBtn: $('#mini-art-btn'),
  miniArtWrap: $('#mini-art-wrap'),
  miniArt: $('#mini-art'),
  miniTitle: $('#mini-title'),
  miniSub: $('#mini-sub'),
  miniPlayBtn: $('#mini-play-btn'),
  miniMuteBtn: $('#mini-mute-btn'),
  miniSkipBtn: $('#mini-skip-btn'),
  miniPipBtn: $('#mini-pip-btn'),
  miniExpandBtn: $('#mini-expand-btn'),
  queueList: $('#queue-list'),
  queueEmpty: $('#queue-empty'),
  queueCount: $('#queue-count'),
  queuePanel: $('.queue-panel'),
  queueBody: $('.queue-body'),
  shuffleBtn: $('#shuffle-btn'),
  qrInvite: $('#qr-invite'),
  qrCode: $('#qr-code'),
  qrHint: $('#qr-hint'),
  qrLarge: $('#qr-large'),
  qrModal: $('#qr-modal'),
  qrClose: $('#qr-close'),
  qrCopy: $('#qr-copy'),
  qrUrl: $('#qr-url'),
  qrLocalNote: $('#qr-local-note'),
  drmModal: $('#drm-modal'),
  drmClose: $('#drm-close'),
  drmTrackMeta: $('#drm-track-meta'),
  drmSuggestion: $('#drm-suggestion'),
  drmSuggestThumb: $('#drm-suggest-thumb'),
  drmSuggestTitle: $('#drm-suggest-title'),
  drmSuggestMeta: $('#drm-suggest-meta'),
  drmUseYoutube: $('#drm-use-youtube'),
  drmTip: $('#drm-tip'),
  drmCancel: $('#drm-cancel'),
  drmConfirm: $('#drm-confirm'),
  addForm: $('#add-form'),
  addInput: $('#add-input'),
  addBtn: $('#add-btn'),
  addError: $('#add-error'),
  searchResults: $('#search-results'),
  searchResultsHeading: $('#search-results-heading'),
  searchClose: $('#search-close'),
  searchStatus: $('#search-status'),
  searchResultsList: $('#search-results-list'),
  hostHint: $('#host-hint'),
  notfound: $('#notfound'),
  modal: $('#name-modal'),
  modalTitle: $('#modal-title'),
  modalRoom: $('#modal-room'),
  nameForm: $('#name-form'),
  nameInput: $('#name-input'),
  modalError: $('#modal-error'),
  modalSubmit: $('#modal-submit'),
  modalClose: $('#modal-close'),
};

if (!code) {
  location.replace(`${localePrefix}/`);
}

const socket = io({ autoConnect: false, reconnectionDelayMax: 4000 });
window.__jukeboxSocket = socket;

let room = null;
let roomInfo = null;
let joined = false;
let socketStarted = false;
let connected = false;
let nameModalMode = 'join';
let nameModalPreviousFocus = null;
let clientRole = null;
let previousQueueIds = new Set();
let firstQueueRender = true;
let lastQueueSignature = '';
let queueDragging = false;
let pendingQueueFocus = '';
let shufflePending = false;
let playlistVoteTimer = null;
const pendingPlaylistVotes = new Set();
let presencePopoverState = null;
let presenceHoverTimer = 0;
let lastPresenceTouchAt = 0;
let lastPresenceSignature = '';
let lastPresencePopoverSignature = '';
let suppressPresenceFocusOpen = false;
let dismissedPresenceButton = null;

let player = null;
let playerReady = false;
let apiPromise = null;
let scApiPromise = null;
let ensuringPlayer = false;
let currentVideoId = null;
let mediaProvider = null;
let mediaEngine = null; // 'native' | 'youtube-iframe' | 'soundcloud-iframe' | null
let scWidget = null;
let scWidgetInitialized = false;
let scLoadToken = 0;
let scReady = false;
let scPlaying = false;
let scEnded = false;
let scMuted = true;
let ytPlayerInitialized = false;
const VOLUME_KEY = 'jukebox:volume';
let storedVolume = null;
try {
  storedVolume = localStorage.getItem(VOLUME_KEY);
} catch {
  storedVolume = null;
}
const parsedVolume = storedVolume === null ? 1 : Number(storedVolume);
let mediaVolume = Number.isFinite(parsedVolume)
  ? Math.max(0, Math.min(1, parsedVolume))
  : 1;
let scPosition = 0;
let scPositionAt = performance.now();
let scStartPosition = 0;
let scDuration = 0;
let scLastForcedSeekAt = 0;
let scConsecutiveOutliers = 0;
let scLastOutlier = 0;
let scIsPreview = false;
let currentSoundCloudKey = null;
let scLoadTimer = null;
let scPauseReportTimer = null;
let scResumeTimer = null;
let scPostUnlockTimer = null;
let scHiddenResumeEpoch = 0;
let scUnlockResumeEpoch = 0;
let scPlaybackConfirmed = false;
let scUserPauseRequested = false;
let scLoadedPlaylistId = '';
let scPlaylistSounds = null;
let scExpectedSoundId = 0;
let scCurrentPlaylistIndex = -1;
let scPendingSkipIndex = null;
let scPendingSkipSeek = null;
const scPlayedPlaylistIndices = new Set();
let scHydrateTimer = null;
let scPlaylistRefreshTimer = null;
let scHasRealProgress = false;
let scAwaitingRealProgress = false;
let scPlayStartedAt = 0;
let scLastProgressAt = 0;
let scLastProgressPos = -1;
let scLoadStartedAt = 0;
let scLoadStartedWhileHidden = false;
let scHiddenStallNudgeEpoch = 0;
let scStallRecoveryCount = 0;
let ytPendingStart = null;
let ytLoadTimer = null;
let ytSwitchTimer = null;
let ytNudgeTimer = null;
let ytPostUnlockTimer = null;
let ytAwaitingVideoSwitch = false;
let ytLastLoadedVideoId = '';
let ytIsLive = false;
let ytHiddenResumeEpoch = 0;
let ytUnlockResumeEpoch = 0;
let deferredVideoFetchToken = 0;
let nativeLoadToken = 0;
let ensurePlayerToken = 0;
let nativeAudioBoundToken = 0;
let nativeAudioBoundItemId = '';
let nativeCurrentKey = '';
let nativeDurationHint = 0;
let nativeHasVideo = false;
let nativeVideoUrl = '';
let nativeHlsLoader = null;
let nativePendingSeek = null;
let nativeSyncingVideoCount = 0;
let nativeUsingFallback = false;
let nativeLoading = false;
let nativeLastGoodTime = 0;
let nativeLastProgressAt = 0;
let nativeLastProgressTime = -1;
let nativeRecoveryCount = 0;
let nativeLastRecoveryPosition = null;
let nativeRecoveryTimer = null;
let nativeBackgroundRetryTimer = null;
let nativeBackgroundRetryStep = 0;
let nativePauseDeferTimer = null;
let nativeAbortRetryTimer = null;
let nativeStableSince = 0;
let pendingNativeRetryOnVisible = false;
let pendingNativePlayOnVisible = false;
let pendingIframeReloadOnVisible = false;
let hostInterruptedPause = false;
let iframeLockRecoveryEpoch = 0;
let iframeLockRecoveryTimer = null;
let fallbackTargetKey = '';
let wasHiddenAt = document.hidden ? Date.now() : 0;
let hiddenEpoch = document.hidden ? 1 : 0;
let visibleEpoch = 0;
let lastVisibleAt = 0;
let lastPositionStateAt = 0;
let lastGuestSeekAt = 0;
let endedRetryTimer = null;
let endedRetryItemId = '';
let endedRetryCount = 0;
let pipPauseTimer = null;
let pipExitingUntil = 0;
const nativeResolveCache = new Map();
const nativeResolveInFlight = new Map();

// 10ms silent 8kHz mono 16-bit PCM WAV used to prime #native-audio inside
// a user gesture on iOS Safari before async socket/resolve calls settle.
const SILENT_PRIME_WAV =
  'data:audio/wav;base64,UklGRsQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YaAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
let nativeAudioPrimed = false;

function isNativeVideoSyncing() {
  return nativeSyncingVideoCount > 0;
}

function beginNativeVideoSync() {
  nativeSyncingVideoCount += 1;
  let released = false;
  return (delayMs = 80) => {
    if (released) return;
    released = true;
    setTimeout(() => {
      nativeSyncingVideoCount = Math.max(0, nativeSyncingVideoCount - 1);
    }, delayMs);
  };
}

function clearPipPauseTimer() {
  if (pipPauseTimer) {
    clearTimeout(pipPauseTimer);
    pipPauseTimer = null;
  }
}

function isRecentlyHidden(windowMs = 4000) {
  if (document.hidden) return true;
  return lastVisibleAt > 0 && Date.now() - lastVisibleAt < windowMs;
}

function isActiveNativeAudio() {
  return mediaEngine === 'native'
    && nativeAudioBoundToken > 0
    && nativeAudioBoundToken === nativeLoadToken
    && Boolean(room?.nowPlaying)
    && nativeAudioBoundItemId === (room.nowPlaying.id || '');
}

let miniMode = false;
let stageOutOfView = false;
let pipCanvas = null;
let pipCanvasCtx = null;
let pipCanvasTimer = 0;
let pipArtUrl = '';
let pipArtImage = null;
let pipStream = null;
let pipActive = false;

const KEEP_AWAKE_KEY = 'jukebox:keep-awake';
let keepAwakeEnabled = true;
try {
  keepAwakeEnabled = localStorage.getItem(KEEP_AWAKE_KEY) !== '0';
} catch {
  keepAwakeEnabled = true;
}

const wakeLock = createWakeLockController({
  onChange: () => {
    updateAwakeButton();
  },
});

const audioKeepalive = createAudioKeepaliveController({
  audio: els.keepaliveAudio,
});

let suppressSyncUntil = 0;
let hasStarted = false;
let skipGuard = '';
let pendingEndedItemId = '';
let pendingAudible = true;
let autoMuted = false;
let muteCommandPendingUntil = 0;
let lastObservedYtMuted = null;
let hasUserGesture = false;
let userExplicitMute = false;
let hostExplicitPause = false;
let guestLocalPause = false;
let optimisticPlayUntil = 0;
let optimisticPlayTimer = 0;
let pendingAutoplay = false;
let resumeAfterTakeover = false;
let lastMuted = null;
let lastPlayState = null;
let pillMode = null;
let stuckSince = 0;

function wantAudible() {
  return !userExplicitMute && mediaVolume > 0;
}

function primeNativeAudio() {
  if (nativeAudioPrimed || TEST_MODE || !els.nativeAudio) return;
  if (isActiveNativeAudio()) {
    if (!els.nativeAudio.paused) nativeAudioPrimed = true;
    return;
  }
  if (els.nativeAudio.getAttribute('src')) return;
  try {
    els.nativeAudio.volume = mediaVolume;
    els.nativeAudio.muted = userExplicitMute || mediaVolume <= 0;
    els.nativeAudio.src = SILENT_PRIME_WAV;
    const playPromise = els.nativeAudio.play();
    if (playPromise && typeof playPromise.then === 'function') {
      playPromise.then(() => {
        nativeAudioPrimed = true;
        if (!isActiveNativeAudio() && els.nativeAudio?.getAttribute('src') === SILENT_PRIME_WAV) {
          try {
            els.nativeAudio.pause();
          } catch {
            // Ignore pause errors on finished prime clip.
          }
        }
      }).catch(() => {
        if (!isActiveNativeAudio() && els.nativeAudio?.getAttribute('src') === SILENT_PRIME_WAV) {
          els.nativeAudio.removeAttribute('src');
        }
      });
    } else {
      nativeAudioPrimed = true;
    }
  } catch {
    // Ignore priming failures; normal playback path still runs.
  }
}

function clearOptimisticPlay() {
  optimisticPlayUntil = 0;
  if (optimisticPlayTimer) {
    clearTimeout(optimisticPlayTimer);
    optimisticPlayTimer = 0;
  }
}

function beginOptimisticPlay(windowMs = 2500) {
  clearOptimisticPlay();
  hostExplicitPause = false;
  hostInterruptedPause = false;
  optimisticPlayUntil = Date.now() + windowMs;
  optimisticPlayTimer = setTimeout(() => {
    optimisticPlayTimer = 0;
    optimisticPlayUntil = 0;
    syncWakeLock();
  }, windowMs);
}

function markUserGesture({ retryWakeLock = true, primeAudio = true } = {}) {
  hasUserGesture = true;
  if (wantAudible()) {
    pendingAudible = true;
  }
  if (primeAudio) primeNativeAudio();
  audioKeepalive.onUserGesture();
  if (retryWakeLock) wakeLock.onUserGesture();
}

function unmuteIfAutoMuted() {
  if (!playerReady || !wantAudible()) return false;
  if (!autoMuted && !mediaMuted()) return false;
  autoMuted = false;
  mediaSetMuted(false);
  return true;
}

function saveKeepAwake() {
  try {
    localStorage.setItem(KEEP_AWAKE_KEY, keepAwakeEnabled ? '1' : '0');
  } catch {
    // Storage can be unavailable in private mode.
  }
}

function updateAwakeButton() {
  if (!els.awakeBtn) return;
  const hasTrack = Boolean(room?.nowPlaying);
  els.awakeBtn.hidden = !hasTrack;
  els.awakeBtn.classList.toggle('is-active', keepAwakeEnabled);
  els.awakeBtn.setAttribute('aria-pressed', keepAwakeEnabled ? 'true' : 'false');
  const label = keepAwakeEnabled ? t('allowScreenLock') : t('keepAwake');
  els.awakeBtn.title = label;
  els.awakeBtn.setAttribute('aria-label', label);
}

function isHiddenNativeRecoveryActive() {
  return Boolean(
    document.hidden
    && room?.playback?.playing
    && !(isHost() && hostExplicitPause)
    && (isHost() || !guestLocalPause)
    && (
      nativeRecoveryTimer
      || nativeBackgroundRetryTimer
      || pendingNativeRetryOnVisible
      || nativeAbortRetryTimer
      || (isNativeMedia() && nativeLoading)
    ),
  );
}

function isKeepaliveTransitionActive() {
  if (!room?.playback?.playing) return false;
  if (isHost() && hostExplicitPause) return false;
  if (!isHost() && guestLocalPause) return false;
  if (isHiddenNativeRecoveryActive()) return true;
  if (isSoundCloudMedia() && !scEnded && scHydrateTimer) return true;
  if (isSoundCloudMedia() && scReady && !scEnded && (scAwaitingRealProgress || Boolean(scResumeTimer))) {
    return true;
  }
  return false;
}

function syncWakeLock({ fromGesture = false, transitioning = false, trackEnded = null } = {}) {
  const hasTrack = Boolean(room?.nowPlaying);
  const optimistic = optimisticPlayUntil > Date.now();
  const isPlaying = !hostExplicitPause && (optimistic || (playerReady ? mediaPlaying() : false));
  const host = isHost();
  const state = playerReady ? mediaState() : -1;
  const hostLocalPause = Boolean(
    host
    && (
      hostExplicitPause
      || (playerReady && hasStarted && !isPlaying && state === 2 && !nativeRecoveryTimer)
    ),
  );
  const ended = trackEnded !== null
    ? Boolean(trackEnded)
    : Boolean(playerReady && !isPlaying && state === 0 && !nativeRecoveryTimer);
  const canAdvance = Boolean(
    connected
    && (room?.queue?.length || 0) > 0
    && (host || (room?.participants || []).some((p) => p.isHost)),
  );
  const shouldHold = shouldHoldWakeLock({
    enabled: keepAwakeEnabled,
    joined,
    hasTrack,
    isPlaying,
    roomPlaying: Boolean(room?.playback?.playing),
    isHost: host,
    hostLocalPause,
    guestLocalPause,
    trackEnded: ended,
    canAdvance,
    hidden: document.hidden,
  });
  wakeLock.sync(shouldHold, { fromGesture });
  updateAwakeButton();
  syncAudioKeepalive({ fromGesture, transitioning, trackEnded });
}

function syncAudioKeepalive({ fromGesture = false, transitioning = false, trackEnded = null } = {}) {
  const hasTrack = Boolean(room?.nowPlaying);
  const optimistic = optimisticPlayUntil > Date.now();
  const playing = !hostExplicitPause && (optimistic || (playerReady ? mediaPlaying() : false));
  const host = isHost();
  const state = playerReady ? mediaState() : -1;
  const ended = trackEnded !== null
    ? Boolean(trackEnded)
    : Boolean(playerReady && !playing && state === 0 && !nativeRecoveryTimer);
  const canAdvance = Boolean(
    (room?.queue?.length || 0) > 0
    && (host || (room?.participants || []).some((p) => p.isHost)),
  );
  const effectiveTransitioning = Boolean(transitioning || (!ended && isKeepaliveTransitionActive()));
  const shouldHold = shouldHoldAudioKeepalive({
    testMode: TEST_MODE,
    joined,
    hasTrack,
    roomPlaying: Boolean(room?.playback?.playing),
    isPlaying: playing,
    transitioning: effectiveTransitioning,
    isHost: host,
    hostExplicitPause,
    hostInterruptedPause,
    guestLocalPause,
    wantAudible: wantAudible(),
    autoMuted,
    trackEnded: ended,
    canAdvance,
    keepaliveActive: audioKeepalive.isActive() || audioKeepalive.isStarting(),
    hasStarted,
    hasUserGesture,
  });
  audioKeepalive.sync(shouldHold, { fromGesture });
}

let clockState = { synced: false, offset: 0, outlierCount: 0, outlierAnchor: 0 };
let pendingAdd = false;
let pendingSearch = false;
let searchRequestToken = 0;
let searchState = null;
let lastAddBtnMode = 'add';

const isHost = () => Boolean(room && room.hostId === identity.id);

els.audioArt.addEventListener('error', () => {
  els.audioArtWrap.classList.add('is-missing');
});

els.audioBackdrop.addEventListener('error', () => {
  els.audioBackdrop.hidden = true;
});

if (els.miniArt) {
  els.miniArt.addEventListener('error', () => {
    els.miniArtWrap?.classList.add('is-missing');
  });
}

function cleanName(value) {
  return String(value || '').replace(/\s+/g, ' ').trim().slice(0, 24);
}

function roomInviteUrl() {
  const value = (room?.code || code || '').toUpperCase();
  return value ? `${location.origin}${localePrefix}/r/${value}` : location.href;
}

function isLocalHost() {
  return ['localhost', '127.0.0.1', '::1', '[::1]'].includes(location.hostname);
}

function qrSvgFor(value) {
  const qr = qrcode(0, 'M');
  qr.addData(value);
  qr.make();

  const count = qr.getModuleCount();
  const quiet = 4;
  const size = count + quiet * 2;
  let path = '';

  for (let row = 0; row < count; row += 1) {
    for (let col = 0; col < count; col += 1) {
      if (qr.isDark(row, col)) path += `M${col + quiet} ${row + quiet}h1v1h-1z`;
    }
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges" aria-hidden="true"><rect width="${size}" height="${size}" fill="#ffffff"/><path d="${path}" fill="#10121a"/></svg>`;
}

function renderInviteQr() {
  if (!code) return;
  try {
    const url = roomInviteUrl();
    const svg = qrSvgFor(url);
    els.qrCode.innerHTML = svg;
    els.qrLarge.innerHTML = svg;
    els.qrUrl.textContent = url;
    const local = isLocalHost();
    if (els.qrLocalNote) els.qrLocalNote.hidden = !local;
    if (els.qrHint) {
      els.qrHint.textContent = local ? t('useNetworkAddress') : t('tapToEnlarge');
      els.qrHint.classList.toggle('is-warning', local);
    }
  } catch {
    els.qrInvite.hidden = true;
  }
}

function applyRoomInfo(info) {
  if (!info) return;
  roomInfo = { ...roomInfo, ...info };
  els.roomName.textContent = info.name || t('watchParty');
  els.roomCode.textContent = info.code || code;
  document.title = `${info.name || t('watchParty')} · ${t('brand')}`;
}

function showNotFound() {
  joined = false;
  clearOptimisticPlay();
  wakeLock.release();
  closePresencePopover();
  stopPlaylistVoteTimer();
  pendingPlaylistVotes.clear();
  if (els.playlistVotes) {
    els.playlistVotes.hidden = true;
    els.playlistVotes.replaceChildren();
  }
  lastPresenceSignature = '';
  dismissedPresenceButton = null;
  els.main.hidden = true;
  els.notfound.hidden = false;
  els.modal.hidden = true;
  miniMode = false;
  if (els.miniPlayer) els.miniPlayer.hidden = true;
  els.jbRoom?.classList.remove('has-mini-player', 'is-mini-mode');
  if (els.roomIdentity) els.roomIdentity.hidden = true;
  if (els.headerRight) els.headerRight.hidden = true;
  document.title = `${t('closedTitle')} · ${t('brand')}`;
  if (socketStarted) socket.disconnect();
  if (els.qrModal) els.qrModal.hidden = true;
  if (els.drmModal) els.drmModal.hidden = true;
  closeSearchResults();
}

function setConnection(state) {
  const live = state === 'live';
  connected = live;
  els.conn.classList.toggle('is-live', live);
  els.conn.classList.toggle('is-reconnecting', !live);
  els.conn.title = live
    ? t('connectedLive')
    : state === 'connecting'
      ? t('connectingToRoom')
      : t('reconnectingToRoom');
  const label = els.conn.querySelector('.conn-label');
  if (label) label.textContent = live ? t('live') : state === 'connecting' ? t('connecting') : t('reconnecting');
  els.addBtn.disabled = !live;
  els.addInput.disabled = !live;
  els.claimBtn.disabled = !live;
  els.shuffleBtn.disabled = !live;
  if (els.playlistVotes) {
    for (const button of els.playlistVotes.querySelectorAll('.pv-btn')) {
      const voteId = button.dataset.voteId || '';
      button.disabled = !live || pendingPlaylistVotes.has(voteId);
    }
  }
  syncSearchResultsState();
}

function syncClock(serverTime) {
  if (!Number.isFinite(serverTime)) return;
  clockState = updateClockOffset(clockState, serverTime - Date.now());
}

function serverNow() {
  return Date.now() + clockState.offset;
}

function targetPosition() {
  const pb = room?.playback;
  if (!pb) return 0;
  const elapsed = pb.playing ? Math.max(0, (serverNow() - pb.at) / 1000) : 0;
  return Math.max(0, (Number(pb.position) || 0) + elapsed);
}

/* ------------------------------------------------------------------ */
/* media helpers                                                       */
/* ------------------------------------------------------------------ */

function isNativeMedia() {
  return mediaEngine === 'native';
}

function isSoundCloudMedia() {
  return mediaEngine === 'soundcloud-iframe';
}

function isYouTubeMedia() {
  return mediaEngine === 'youtube-iframe';
}

function mediaKeyFor(item) {
  if (!item) return '';
  return `${item.provider || 'youtube'}:${item.sourceId || item.videoId || ''}`;
}

function currentMediaKey() {
  if (mediaEngine === 'native') return nativeCurrentKey;
  if (mediaEngine === 'soundcloud-iframe') return `soundcloud:${currentSoundCloudKey || ''}`;
  if (mediaEngine === 'youtube-iframe') return `youtube:${currentVideoId || ''}`;
  if (fallbackTargetKey) return fallbackTargetKey;
  return '';
}

function trackProxyParams(item) {
  if (!item) return null;
  if (item.provider === 'youtube' && item.sourceId) {
    return { provider: 'youtube', id: item.sourceId };
  }
  if (item.provider === 'soundcloud' && typeof item.sourceId === 'string') {
    const match = item.sourceId.match(/^https:\/\/api\.soundcloud\.com\/tracks\/(\d{1,15})$/);
    if (match) return { provider: 'soundcloud', id: match[1] };
  }
  return null;
}

function artworkUrlFor(item) {
  if (!item) return '';
  if (typeof item.thumbnail === 'string' && item.thumbnail.startsWith('https://')) return item.thumbnail;
  if (item.provider === 'youtube' && item.sourceId) {
    return `https://i.ytimg.com/vi/${encodeURIComponent(item.sourceId)}/mqdefault.jpg`;
  }
  return '';
}

function applyYouTubeMute(muted, { setVolume = false } = {}) {
  if (!player) return;
  const targetMuted = Boolean(muted);
  muteCommandPendingUntil = Date.now() + 1500;
  lastObservedYtMuted = targetMuted;
  try {
    if (targetMuted) {
      player.mute();
    } else {
      player.unMute();
      if (setVolume) player.setVolume(volumePercent());
    }
  } catch {
    // Ignore errors while player is initializing.
  }
}

function setYouTubeParked(parked) {
  if (!els.playerMount) return;
  if (parked) {
    els.playerMount.hidden = false;
    els.playerMount.classList.add('is-parked');
    els.playerMount.inert = true;
    els.playerMount.setAttribute('aria-hidden', 'true');
  } else {
    els.playerMount.classList.remove('is-parked');
    els.playerMount.inert = false;
    els.playerMount.removeAttribute('aria-hidden');
  }
}

function ytLoadedVideoId() {
  if (!player) return '';
  try {
    const id = player.getVideoData?.()?.video_id;
    return typeof id === 'string' ? id : '';
  } catch {
    return '';
  }
}

function setSoundCloudPosition(value, force = false) {
  const now = performance.now();
  const res = reconcileSoundCloudPosition({
    next: value,
    force,
    playing: scPlaying && !scAwaitingRealProgress,
    lastPosition: scPosition,
    lastPositionAt: scPositionAt,
    now,
    lastForcedSeekAt: scLastForcedSeekAt,
    consecutiveOutliers: scConsecutiveOutliers,
    lastOutlier: scLastOutlier,
  });
  scConsecutiveOutliers = res.consecutiveOutliers;
  scLastOutlier = res.lastOutlier;
  if (!res.accepted) return false;
  scPosition = res.position;
  scPositionAt = res.positionAt;
  if (force) scLastForcedSeekAt = now;
  return true;
}

function mediaTime() {
  if (isNativeMedia()) {
    if (nativePendingSeek !== null && (!els.nativeAudio || els.nativeAudio.readyState < 1)) {
      return nativePendingSeek;
    }
    const current = els.nativeAudio?.currentTime;
    return Number.isFinite(current) ? current : 0;
  }
  if (isSoundCloudMedia()) {
    if (!scPlaying || scAwaitingRealProgress) return scPosition || 0;
    return Math.max(0, scPosition + (performance.now() - scPositionAt) / 1000);
  }
  if (!playerReady || !player) return 0;
  try {
    return player.getCurrentTime() || 0;
  } catch {
    return 0;
  }
}

function mediaDuration() {
  if (isNativeMedia()) {
    const duration = els.nativeAudio?.duration;
    if (Number.isFinite(duration) && duration > 0) return duration;
    return nativeDurationHint || 0;
  }
  if (isSoundCloudMedia()) return scDuration || 0;
  if (!playerReady || !player) return 0;
  try {
    return player.getDuration() || 0;
  } catch {
    return 0;
  }
}

function mediaPlaying() {
  if (isNativeMedia()) {
    return Boolean(els.nativeAudio && !els.nativeAudio.paused && !els.nativeAudio.ended);
  }
  if (isSoundCloudMedia()) return Boolean(scPlaying && !scAwaitingRealProgress);
  if (!playerReady || !player) return false;
  try {
    return player.getPlayerState() === 1;
  } catch {
    return false;
  }
}

function mediaState() {
  if (isNativeMedia()) {
    if (!els.nativeAudio) return -1;
    if (els.nativeAudio.ended) return 0;
    if (!els.nativeAudio.paused) return 1;
    return hasStarted ? 2 : -1;
  }
  if (isSoundCloudMedia()) {
    if (scPlaying && !scAwaitingRealProgress) return 1;
    return scEnded ? 0 : (hasStarted ? 2 : -1);
  }
  if (!playerReady || !player) return -1;
  try {
    return player.getPlayerState();
  } catch {
    return -1;
  }
}

function volumePercent() {
  return Math.round(Math.max(0, Math.min(1, mediaVolume)) * 100);
}

function saveVolume() {
  try {
    localStorage.setItem(VOLUME_KEY, String(mediaVolume));
  } catch {
    // Storage can be unavailable in private mode.
  }
}

function setVolumeControlVisible(visible) {
  if (els.volumeControl) els.volumeControl.hidden = !visible;
  if (els.muteBtn) els.muteBtn.hidden = !visible;
}

function updateVolumeControl() {
  if (!els.volumeSlider) return;
  els.volumeSlider.value = String(volumePercent());
  els.volumeSlider.style.setProperty('--volume-fill', `${volumePercent()}%`);
}

function mediaMuted() {
  if (isNativeMedia()) {
    if (!els.nativeAudio) return true;
    return Boolean(els.nativeAudio.muted || els.nativeAudio.volume === 0);
  }
  if (isSoundCloudMedia()) return scMuted;
  if (!playerReady || !player) return true;
  try {
    return player.isMuted();
  } catch {
    return true;
  }
}

function mediaSetMuted(muted) {
  const value = Boolean(muted);
  // Clicking unmute when the slider is at zero should restore an audible
  // level instead of silently staying silent.
  if (!value && mediaVolume <= 0) {
    mediaVolume = 1;
    saveVolume();
  }
  userExplicitMute = value;
  autoMuted = false;
  pendingAudible = !value;
  muteCommandPendingUntil = Date.now() + 1500;
  lastObservedYtMuted = value;
  if (!value) guestLocalPause = false;

  if (isNativeMedia()) {
    if (els.nativeAudio) {
      els.nativeAudio.volume = mediaVolume;
      els.nativeAudio.muted = value;
    }
    updateVolumeControl();
    updatePlayerChrome();
    syncAudioKeepalive({ fromGesture: !value });
    return;
  }

  if (isSoundCloudMedia()) {
    scMuted = value;
    if (scReady && scWidget) {
      try {
        scWidget.setVolume(value ? 0 : volumePercent());
      } catch {
        // The widget may still be loading.
      }
    }
    updateVolumeControl();
    updatePlayerChrome();
    syncAudioKeepalive({ fromGesture: !value });
    return;
  }

  if (!playerReady || !player) return;
  applyYouTubeMute(value, { setVolume: !value });
  updateVolumeControl();
  updatePlayerChrome();
  syncAudioKeepalive({ fromGesture: !value });
}

function mediaSetVolume(level) {
  mediaVolume = Math.max(0, Math.min(1, Number(level) || 0));
  saveVolume();
  userExplicitMute = mediaVolume <= 0;
  autoMuted = false;
  pendingAudible = mediaVolume > 0;
  muteCommandPendingUntil = Date.now() + 1500;
  lastObservedYtMuted = mediaVolume <= 0;
  if (mediaVolume > 0) guestLocalPause = false;

  if (isNativeMedia()) {
    if (els.nativeAudio) {
      els.nativeAudio.volume = mediaVolume;
      els.nativeAudio.muted = mediaVolume <= 0;
    }
    updateVolumeControl();
    updatePlayerChrome();
    syncAudioKeepalive({ fromGesture: mediaVolume > 0 });
    return;
  }

  if (isSoundCloudMedia()) {
    scMuted = mediaVolume <= 0;
    if (scReady && scWidget) {
      try {
        scWidget.setVolume(volumePercent());
      } catch {
        // The widget may still be loading.
      }
    }
    updateVolumeControl();
    updatePlayerChrome();
    syncAudioKeepalive({ fromGesture: mediaVolume > 0 });
    return;
  }

  if (!playerReady || !player) return;
  try {
    player.setVolume(volumePercent());
  } catch {
    return;
  }
  applyYouTubeMute(mediaVolume <= 0);
  updateVolumeControl();
  updatePlayerChrome();
  syncAudioKeepalive({ fromGesture: mediaVolume > 0 });
}

function clearNativeAbortRetryTimer() {
  if (nativeAbortRetryTimer) {
    clearTimeout(nativeAbortRetryTimer);
    nativeAbortRetryTimer = null;
  }
}

function attemptNativePlay({ allowAbortRetry = true } = {}) {
  if (!els.nativeAudio) return;
  const myToken = nativeLoadToken;
  const playPromise = els.nativeAudio.play();
  if (playPromise && typeof playPromise.catch === 'function') {
    playPromise.then(() => {
      nativeAudioPrimed = true;
      pendingNativePlayOnVisible = false;
      hostInterruptedPause = false;
    }).catch((error) => {
      if (myToken !== nativeLoadToken || !isActiveNativeAudio()) return;
      if (error?.name === 'NotAllowedError' && !els.nativeAudio.muted) {
        if (!shouldMuteOnPlayBlocked({ hidden: document.hidden, userExplicitMute })) {
          // Phone is locked / tab is hidden: stay unmuted and paused rather
          // than silently playing and advancing through the queue unheard,
          // and mark for immediate resume when the screen turns back on.
          pendingNativePlayOnVisible = true;
          clearOptimisticPlay();
          syncMediaSessionPlaybackState();
          updatePlayerChrome();
          syncWakeLock();
          return;
        }
        // Retry muted so playback starts and the tap-for-sound pill appears.
        autoMuted = true;
        els.nativeAudio.muted = true;
        pendingAudible = false;
        els.nativeAudio.play().catch(() => {
          clearOptimisticPlay();
          syncWakeLock();
        });
        updatePlayerChrome();
        return;
      }
      if (error?.name === 'NotAllowedError' && document.hidden) {
        pendingNativePlayOnVisible = true;
      } else if (
        error?.name === 'AbortError'
        && allowAbortRetry
        && room?.playback?.playing
        && !hostExplicitPause
        && !guestLocalPause
        && els.nativeAudio.paused
        && !els.nativeAudio.ended
      ) {
        clearNativeAbortRetryTimer();
        nativeAbortRetryTimer = setTimeout(() => {
          nativeAbortRetryTimer = null;
          if (
            myToken !== nativeLoadToken
            || !isActiveNativeAudio()
            || !room?.playback?.playing
            || hostExplicitPause
            || guestLocalPause
            || !els.nativeAudio?.paused
            || els.nativeAudio?.ended
          ) {
            return;
          }
          attemptNativePlay({ allowAbortRetry: false });
        }, 150);
        return;
      } else if (error?.name === 'NotSupportedError' && room?.nowPlaying) {
        clearOptimisticPlay();
        scheduleNativeRecovery(room.nowPlaying, {
          resumeAt: isHost() ? Math.max(mediaTime(), nativeLastGoodTime) : null,
          reason: 'not-supported',
        });
        return;
      }
      clearOptimisticPlay();
      syncMediaSessionPlaybackState();
      updatePlayerChrome();
      syncWakeLock();
    });
  }
}

function mediaPlay() {
  if (isNativeMedia()) {
    attemptNativePlay();
    syncNativeVideo(true);
    return;
  }
  if (isSoundCloudMedia()) {
    if (scReady && scWidget) {
      if (!scHasRealProgress) {
        scAwaitingRealProgress = true;
        scPlayStartedAt = Date.now();
        scLastProgressAt = Date.now();
        if (scLastProgressPos < 0) scLastProgressPos = scPosition;
      }
      try {
        if (scPendingSkipIndex !== null && typeof scWidget.skip === 'function') {
          const targetIdx = scPendingSkipIndex;
          scPendingSkipIndex = null;
          scPlayedPlaylistIndices.add(targetIdx);
          scWidget.skip(targetIdx);
          querySoundCloudMetadata(scWidget);
        } else {
          if (scLoadedPlaylistId && scCurrentPlaylistIndex >= 0) {
            scPlayedPlaylistIndices.add(scCurrentPlaylistIndex);
          }
          scWidget.play();
        }
      } catch {
        // Ignore; the play prompt stays available.
      }
    }
    return;
  }
  if (playerReady && player) {
    try {
      player.playVideo();
    } catch {
      // Ignore.
    }
  }
}

function mediaPause() {
  if (isNativeMedia()) {
    if (els.nativeAudio) els.nativeAudio.pause();
    pauseNativeVideo();
    return;
  }
  if (isSoundCloudMedia()) {
    if (scReady && scWidget) {
      try {
        scWidget.pause();
      } catch {
        // Ignore.
      }
    }
    return;
  }
  if (playerReady && player) {
    try {
      player.pauseVideo();
    } catch {
      // Ignore.
    }
  }
}

function mediaSeek(seconds) {
  const value = Math.max(0, Number(seconds) || 0);
  if (isNativeMedia()) {
    if (!els.nativeAudio) return;
    if (els.nativeAudio.readyState >= 1) {
      try {
        const dur = els.nativeAudio.duration;
        const clamped = Number.isFinite(dur) && dur > 0 ? Math.min(value, Math.max(0, dur - 0.1)) : value;
        els.nativeAudio.currentTime = clamped;
        nativeLastGoodTime = clamped;
        nativePendingSeek = null;
      } catch {
        nativePendingSeek = value;
      }
    } else {
      nativePendingSeek = value;
    }
    if (nativeHasVideo && els.nativeVideo && els.nativeVideo.readyState >= 1) {
      try {
        els.nativeVideo.currentTime = value;
      } catch {
        // Ignore video seek before ready.
      }
    }
    updateProgress();
    syncMediaSessionPosition(true);
    return;
  }
  if (isSoundCloudMedia()) {
    if (!scReady || !scWidget) return;
    scEnded = false;
    setSoundCloudPosition(value, true);
    scStartPosition = Math.min(scStartPosition, value);
    scLastProgressPos = value;
    scLastProgressAt = Date.now();
    if (scPendingSkipIndex !== null) {
      scPendingSkipSeek = value;
      updateProgress();
      return;
    }
    try {
      scWidget.seekTo(Math.round(value * 1000));
    } catch {
      return;
    }
    updateProgress();
    return;
  }
  if (!playerReady || !player || ytIsLive) return;
  try {
    player.seekTo(value, true);
  } catch {
    // Ignore.
  }
}

function hideAudioStage({ preserveSoundCloudHost = Boolean(scWidget && scWidgetInitialized) } = {}) {
  els.audioStage.hidden = true;
  els.playerFrame.classList.remove('is-audio');
  if (!preserveSoundCloudHost) els.soundCloudHost.replaceChildren();
  if (els.playerMount && !nativeHasVideo) els.playerMount.hidden = false;
}

function showAudioStage(item, { preserveSoundCloudHost = Boolean(scWidget && scWidgetInitialized) } = {}) {
  els.audioStage.hidden = false;
  els.playerFrame.classList.add('is-audio');
  if (player && ytPlayerInitialized) {
    setYouTubeParked(true);
  } else {
    setYouTubeParked(false);
    els.playerMount.hidden = true;
  }
  if (els.nativeVideo) els.nativeVideo.hidden = true;
  els.playerPlaceholder.classList.add('is-hidden');

  const artwork = artworkUrlFor(item);
  const isSc = item.provider === 'soundcloud';
  els.audioArtWrap.classList.toggle('is-missing', !artwork);
  els.audioBackdrop.hidden = !artwork;
  els.audioArt.alt = artwork ? `${item.title || (isSc ? t('soundCloudTrack') : t('youtubeVideo'))} · ${t('artwork')}` : '';

  if (artwork) {
    if (els.audioArt.getAttribute('src') !== artwork) els.audioArt.src = artwork;
    if (els.audioBackdrop.getAttribute('src') !== artwork) els.audioBackdrop.src = artwork;
  } else {
    els.audioArt.removeAttribute('src');
    els.audioBackdrop.removeAttribute('src');
  }

  const safeSourceUrl = typeof item.sourceUrl === 'string' && item.sourceUrl.startsWith('https://')
    ? item.sourceUrl
    : '';
  els.audioSource.href = safeSourceUrl || '#';
  els.audioSource.hidden = !safeSourceUrl;
  if (els.audioSourceIcon) {
    els.audioSourceIcon.innerHTML = icon(isSc ? 'cloud' : 'play', 14);
  }
  if (els.audioSourceLabel) {
    els.audioSourceLabel.textContent = isSc ? t('soundCloud') : t('youtube');
  }
  if (!preserveSoundCloudHost) els.soundCloudHost.replaceChildren();
}

/* ------------------------------------------------------------------ */
/* boot                                                                */
/* ------------------------------------------------------------------ */

async function boot() {
  if (!code) return;
  applyRoomInfo({ code, name: t('watchParty') });
  setConnection('connecting');

  let info = null;
  try {
    const response = await fetch(`/api/rooms/${code}`, { headers: { accept: 'application/json' } });
    if (response.status === 404) {
      showNotFound();
      return;
    }
    if (response.ok) info = await response.json();
  } catch {
    // The socket connection below will surface a useful error if the
    // server is unreachable.
  }

  if (info && info.exists === false) {
    showNotFound();
    return;
  }
  if (info) applyRoomInfo(info);

  if (!identity.name) {
    openNameModal('join');
  } else {
    startSocket();
  }
}

function openNameModal(mode) {
  const opener = mode === 'edit' ? document.activeElement : null;
  closePresencePopover();
  nameModalPreviousFocus = opener && opener !== document.body && document.contains(opener) ? opener : null;
  nameModalMode = mode;
  els.modal.hidden = false;
  els.modalError.hidden = true;
  els.modalTitle.textContent = mode === 'edit' ? t('changeNameTitle') : t('joinTitle');
  els.modalRoom.textContent = roomInfo?.name || room?.name || t('thisRoom');
  els.modalSubmit.textContent = mode === 'edit' ? t('saveName') : t('joinRoom');
  els.nameInput.value = identity.name || '';
  setTimeout(() => {
    if (els.modal.hidden) return;
    if (els.modal.contains(document.activeElement) && document.activeElement !== els.nameInput) return;
    els.nameInput.focus();
    els.nameInput.select();
  }, 60);
}

els.nameForm.addEventListener('submit', (event) => {
  event.preventDefault();
  const name = cleanName(els.nameInput.value);
  if (!name) {
    els.modalError.textContent = t('enterName');
    els.modalError.hidden = false;
    els.nameInput.focus();
    return;
  }

  identity.name = name;
  saveName(name);
  markUserGesture();
  els.modal.hidden = true;

  if (nameModalMode === 'edit') {
    if (joined) {
      socket.timeout(8000).emit('user:rename', { name }, (error, response) => {
        if (error) toast(t('saveNameFailedRetry'), { error: true });
        else if (!response?.ok) toast(response?.error || t('saveNameFailed'), { error: true });
      });
    } else {
      startSocket();
    }
    return;
  }

  startSocket();
});

els.nameInput.addEventListener('input', () => {
  els.modalError.hidden = true;
});

function closeNameModal() {
  if (nameModalMode === 'join' && !joined) {
    location.href = `${localePrefix}/`;
    return;
  }
  els.modal.hidden = true;
  const target = nameModalPreviousFocus;
  nameModalPreviousFocus = null;
  if (target && document.contains(target) && typeof target.focus === 'function') {
    target.focus({ preventScroll: true });
  } else if (nameModalMode === 'edit') {
    findPresenceButton({ kind: 'person', userId: identity.id })?.focus({ preventScroll: true });
  }
}

els.modalClose.addEventListener('click', closeNameModal);

let suppressModalBackdropClose = false;
els.modal.addEventListener('pointerdown', (event) => {
  suppressModalBackdropClose = event.target === els.modal
    && Boolean(document.querySelector('.room-lang__popover:not([hidden])'));
}, true);

els.modal.addEventListener('click', (event) => {
  if (event.target === els.modal) {
    if (suppressModalBackdropClose) {
      suppressModalBackdropClose = false;
      return;
    }
    closeNameModal();
  }
});

document.addEventListener('keydown', (event) => {
  if (event.defaultPrevented) return;
  if (event.key === 'Escape' && !els.modal.hidden) {
    event.preventDefault();
    closeNameModal();
  }
});

function startSocket() {
  if (socketStarted) {
    if (!socket.connected) socket.connect();
    return;
  }
  socketStarted = true;
  socket.connect();
}

/* ------------------------------------------------------------------ */
/* socket                                                              */
/* ------------------------------------------------------------------ */

socket.on('connect', () => {
  socket.emit('join', { code, userId: identity.id, name: identity.name }, (response) => {
    if (!response?.ok) {
      showNotFound();
      return;
    }
    handleJoined(response.state);
  });
});

socket.on('disconnect', () => {
  if (pendingSearch) {
    closeSearchResults();
    showAddError(t('reconnectingLong'));
  }
  setConnection('reconnecting');
  syncWakeLock();
});

socket.on('connect_error', () => {
  setConnection('reconnecting');
});

socket.on('state', (state) => {
  if (!joined || !state) return;
  room = state;
  syncClock(state.serverTime);
  render();
});

socket.on('playback', (playback) => {
  if (!room || !joined) return;
  room.playback = {
    playing: Boolean(playback?.playing),
    position: Number(playback?.position) || 0,
    at: Number(playback?.at) || Date.now(),
  };
  syncClock(playback?.serverTime);
  applyRemotePlayback();
  updatePlayerChrome();
  updateProgress();
  renderNow();
  syncWakeLock();
});

function formatNotice(notice) {
  if (!notice) return '';
  if (notice.key === 'hostAutoAssigned') {
    return fill(t('hostAutoAssigned'), { name: notice.params?.name || t('someone') });
  }
  if (notice.key === 'hostClaimed') {
    return fill(t('hostClaimed'), { name: notice.params?.name || t('someone') });
  }
  if (notice.key === 'playlistVoteStarted') {
    return fill(t('playlistVoteStarted'), { title: notice.params?.title || t('playlistFallback') });
  }
  if (notice.key === 'playlistVoteAccepted') {
    const count = Number(notice.params?.count) || 0;
    const title = notice.params?.title || t('playlistFallback');
    return fill(plural('playlistVoteAccepted', count), { count: formatNumber(count), title }) || notice.message || '';
  }
  if (notice.key === 'playlistVoteAllQueued') {
    return fill(t('playlistVoteAllQueued'), { title: notice.params?.title || t('playlistFallback') });
  }
  if (notice.key === 'playlistVoteRejected') {
    return fill(t('playlistVoteRejected'), { title: notice.params?.title || t('playlistFallback') });
  }
  if (notice.key === 'playlistVoteExpired') {
    return fill(t('playlistVoteExpired'), { title: notice.params?.title || t('playlistFallback') });
  }
  return notice.message || '';
}

socket.on('notice', (notice) => {
  const message = formatNotice(notice);
  if (!message) return;
  // The new host gets their own, friendlier toast from the role change.
  if (notice?.params?.userId && notice.params.userId === identity.id) return;
  if (!notice?.params?.userId
    && typeof notice?.message === 'string'
    && (notice.message.startsWith(`${identity.name} is now the host`)
      || notice.message.startsWith(`${identity.name} took over`))) return;
  toast(message);
});

function handleJoined(state) {
  joined = true;
  setConnection('live');
  room = state;
  syncClock(state.serverTime);
  applyRoomInfo({ code: state.code, name: state.name });
  render();

  // If the host's socket blipped, their player may have kept playing or finished
  // the track while disconnected. Report real state or advance cleanly.
  if (
    isHost()
    && playerReady
    && !nativeRecoveryTimer
    && !pendingNativeRetryOnVisible
    && !pendingIframeReloadOnVisible
    && !ytAwaitingVideoSwitch
  ) {
    const currentKey = mediaKeyFor(room?.nowPlaying);
    const currentId = room?.nowPlaying?.id || '';
    const nativeReallyEnded = Boolean(
      isActiveNativeAudio()
      && nativeCurrentKey === currentKey
      && els.nativeAudio?.ended
      && !isPrematureTrackEnd({
        currentTime: mediaTime(),
        duration: els.nativeAudio.duration,
        durationHint: nativeDurationHint,
        hasStarted,
        hidden: document.hidden,
      }),
    );
    if (nativeReallyEnded || (pendingEndedItemId && pendingEndedItemId === currentId)) {
      pendingEndedItemId = '';
      endedRetryCount = 0;
      handleEnded();
    } else if (mediaPlaying()) {
      reportPlayback(true);
    } else if (
      hasStarted
      && !hostInterruptedPause
      && !scPauseReportTimer
      && !nativePauseDeferTimer
      && (hostExplicitPause || (!document.hidden && !isRecentlyHidden()))
    ) {
      reportPlayback(false);
    }
  }
}

/* ------------------------------------------------------------------ */
/* rendering                                                           */
/* ------------------------------------------------------------------ */

function render() {
  if (!room) return;
  renderPresence();
  renderNow();
  renderQueue();
  renderShuffle();
  renderHostUi();
  renderBanner();
  renderPlaylistVotes();
  syncSearchResultsState();

  const role = isHost() ? 'host' : 'guest';
  const roleChanged = clientRole !== null && clientRole !== role;
  clientRole = role;

  const item = room.nowPlaying;
  const providerChanged = Boolean(item && mediaProvider && item.provider !== mediaProvider);
  const keyChanged = Boolean(item && mediaKeyFor(item) !== currentMediaKey());

  if (!item) {
    clearPlayer();
  } else if (!TEST_MODE) {
    if (roleChanged && isNativeMedia()) {
      const takeover = isHost() && resumeAfterTakeover;
      if (takeover) resumeAfterTakeover = false;
      if (isHost()) guestLocalPause = false;
      els.playerFrame.classList.toggle('is-guest', !isHost());
      syncMediaSessionHandlers();
      if (keyChanged) {
        loadNativeTrack(item);
      } else if (isHost() && (takeover || (room.playback?.playing && !mediaPlaying()))) {
        unmuteIfAutoMuted();
        beginOptimisticPlay(2500);
        mediaPlay();
        reportPlayback(true, { explicit: takeover });
      }
      if (isHost()) {
        toast(takeover ? t('youAreHostPaused') : t('youAreHost'));
      }
    } else if (roleChanged) {
      const takeover = isHost() && resumeAfterTakeover;
      if (takeover && !item) resumeAfterTakeover = false;
      rebuildPlayer();
      if (roleChanged && isHost()) {
        toast(takeover ? t('youAreHostPaused') : t('youAreHost'));
      }
    } else if (keyChanged || providerChanged) {
      loadNativeTrack(item);
    } else if (playerReady) {
      syncPlayer();
    } else {
      ensurePlayer();
    }
    prefetchNextTrack();
  }

  updateMiniPlayer();
  updateProgress();
  updatePlayerChrome();
  syncWakeLock();
}

function orderedParticipants() {
  const parts = [...(room?.participants || [])];
  const host = parts.find((p) => p.isHost);
  return host ? [host, ...parts.filter((p) => p !== host)] : parts;
}

function presenceMaxVisible() {
  return window.innerWidth <= 480 ? 2 : 5;
}

function avatarAriaLabel(person, self) {
  const base = person.isHost ? fill(t('hostTitle'), { name: person.name }) : person.name;
  return self ? `${base}, ${t('youBadge')}` : base;
}

function presenceTargetFromButton(button) {
  if (!button) return null;
  if (button.classList.contains('is-more')) return { kind: 'all', userId: null };
  if (button.dataset.userId) return { kind: 'person', userId: button.dataset.userId };
  return null;
}

function samePresenceTarget(a, b) {
  return Boolean(a && b && a.kind === b.kind && (a.userId || null) === (b.userId || null));
}

function findPresenceButton(target) {
  if (!target || !els.presence) return null;
  for (const button of els.presence.querySelectorAll('.avatar')) {
    if (samePresenceTarget(presenceTargetFromButton(button), target)) return button;
  }
  return null;
}

function clearPresenceHoverTimer() {
  if (presenceHoverTimer) {
    clearTimeout(presenceHoverTimer);
    presenceHoverTimer = 0;
  }
}

function syncPresenceButtonStates() {
  if (!els.presence) return;
  for (const button of els.presence.querySelectorAll('.avatar')) {
    const active = samePresenceTarget(presenceTargetFromButton(button), presencePopoverState);
    button.setAttribute('aria-expanded', active ? 'true' : 'false');
    button.classList.toggle('is-active', active);
  }
}

function closePresencePopover({ restoreFocus = false } = {}) {
  clearPresenceHoverTimer();
  const previousTarget = restoreFocus ? presencePopoverState : null;
  presencePopoverState = null;
  lastPresencePopoverSignature = '';
  if (els.presencePopover) {
    els.presencePopover.hidden = true;
    els.presencePopover.classList.remove('is-host-card');
    els.presencePopover.replaceChildren();
  }
  syncPresenceButtonStates();
  if (previousTarget) {
    suppressPresenceFocusOpen = true;
    try {
      findPresenceButton(previousTarget)?.focus({ preventScroll: true });
    } finally {
      suppressPresenceFocusOpen = false;
    }
  }
}

function schedulePresenceHoverClose() {
  clearPresenceHoverTimer();
  if (presencePopoverState?.mode !== 'hover') return;
  presenceHoverTimer = setTimeout(() => {
    presenceHoverTimer = 0;
    if (presencePopoverState?.mode === 'hover') closePresencePopover();
  }, 160);
}

function buildPresencePersonRow(person) {
  const self = person.id === identity.id;
  const row = document.createElement('div');
  row.className = 'presence-person';

  const swatch = document.createElement('span');
  swatch.className = 'presence-swatch';
  swatch.setAttribute('aria-hidden', 'true');
  const colors = avatarColors(person.name);
  swatch.style.setProperty('--avatar-bg', colors.bg);
  swatch.style.setProperty('--avatar-fg', colors.fg);
  swatch.textContent = initials(person.name);

  const info = document.createElement('div');
  info.className = 'presence-person-info';

  const name = document.createElement('p');
  name.className = 'presence-person-name';
  name.textContent = person.name;
  info.append(name);

  if (person.isHost || self) {
    const badges = document.createElement('div');
    badges.className = 'presence-badges';

    if (person.isHost) {
      const hostBadge = document.createElement('span');
      hostBadge.className = 'presence-badge presence-badge--host';
      hostBadge.innerHTML = icon('crown', 11);
      const hostText = document.createElement('span');
      hostText.textContent = t('hostBadge');
      hostBadge.append(hostText);
      badges.append(hostBadge);
    }

    if (self) {
      const selfBadge = document.createElement('span');
      selfBadge.className = 'presence-badge presence-badge--self';
      selfBadge.textContent = t('youBadge');
      badges.append(selfBadge);
    }

    info.append(badges);
  }

  row.append(swatch, info);
  return row;
}

function buildPresenceRenameFooter() {
  const foot = document.createElement('div');
  foot.className = 'presence-popover-foot';
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'button is-small presence-popover-action';
  button.textContent = t('changeNameTitle');
  button.addEventListener('click', () => {
    closePresencePopover();
    openNameModal('edit');
  });
  foot.append(button);
  return foot;
}

function renderPresencePopover() {
  if (!els.presencePopover) return;
  if (!presencePopoverState || !room) {
    lastPresencePopoverSignature = '';
    els.presencePopover.hidden = true;
    els.presencePopover.classList.remove('is-host-card');
    els.presencePopover.replaceChildren();
    syncPresenceButtonStates();
    return;
  }

  const ordered = orderedParticipants();
  const max = presenceMaxVisible();
  const refocusAction = Boolean(
    els.presencePopover.contains(document.activeElement)
    && document.activeElement?.classList?.contains('presence-popover-action'),
  );

  if (presencePopoverState.kind === 'all') {
    if (ordered.length <= max) {
      closePresencePopover();
      return;
    }

    const popoverSignature = JSON.stringify({
      kind: 'all',
      selfId: identity.id,
      participants: ordered.map((p) => [p.id, p.name, Boolean(p.isHost)]),
    });
    if (popoverSignature === lastPresencePopoverSignature && !els.presencePopover.hidden) {
      syncPresenceButtonStates();
      return;
    }

    const prevList = els.presencePopover.querySelector('.presence-popover-list');
    const prevScrollTop = prevList ? prevList.scrollTop : 0;

    const head = document.createElement('div');
    head.className = 'presence-popover-head';
    const title = document.createElement('span');
    title.textContent = t('peopleInRoom');
    const count = document.createElement('span');
    count.className = 'presence-popover-count';
    count.textContent = formatNumber(ordered.length);
    head.append(title, count);

    const list = document.createElement('ul');
    list.className = 'presence-popover-list';
    for (const person of ordered) {
      const item = document.createElement('li');
      item.append(buildPresencePersonRow(person));
      list.append(item);
    }

    const children = [head, list];
    if (ordered.some((p) => p.id === identity.id)) {
      children.push(buildPresenceRenameFooter());
    }

    lastPresencePopoverSignature = popoverSignature;
    els.presencePopover.classList.remove('is-host-card');
    els.presencePopover.replaceChildren(...children);
    els.presencePopover.hidden = false;
    if (prevScrollTop > 0) list.scrollTop = prevScrollTop;
    syncPresenceButtonStates();
    if (refocusAction) {
      els.presencePopover.querySelector('.presence-popover-action')?.focus({ preventScroll: true });
    }
    return;
  }

  const person = ordered.find((p) => p.id === presencePopoverState.userId);
  if (!person) {
    closePresencePopover();
    return;
  }

  const popoverSignature = JSON.stringify({
    kind: 'person',
    id: person.id,
    name: person.name,
    isHost: Boolean(person.isHost),
    self: person.id === identity.id,
  });
  if (popoverSignature === lastPresencePopoverSignature && !els.presencePopover.hidden) {
    syncPresenceButtonStates();
    return;
  }

  const children = [buildPresencePersonRow(person)];
  if (person.id === identity.id) {
    children.push(buildPresenceRenameFooter());
  }

  lastPresencePopoverSignature = popoverSignature;
  els.presencePopover.classList.toggle('is-host-card', Boolean(person.isHost));
  els.presencePopover.replaceChildren(...children);
  els.presencePopover.hidden = false;
  syncPresenceButtonStates();
  if (refocusAction) {
    els.presencePopover.querySelector('.presence-popover-action')?.focus({ preventScroll: true });
  }
}

function openPresencePopover(target, mode) {
  clearPresenceHoverTimer();
  presencePopoverState = {
    mode,
    kind: target.kind,
    userId: target.userId || null,
  };
  renderPresencePopover();
}

function bindPresenceEvents() {
  if (!els.presence) return;

  const markPresenceTouch = (event) => {
    if (!event.pointerType || event.pointerType === 'touch') {
      lastPresenceTouchAt = Date.now();
    }
  };
  els.presence.addEventListener('pointerdown', markPresenceTouch);
  els.presence.addEventListener('pointerup', markPresenceTouch);
  els.presence.addEventListener('touchstart', markPresenceTouch, { passive: true });
  els.presence.addEventListener('touchend', markPresenceTouch, { passive: true });

  els.presence.addEventListener('pointerover', (event) => {
    if (event.pointerType === 'touch') return;
    if (Date.now() - lastPresenceTouchAt < 500) return;
    const button = event.target.closest?.('.avatar');
    if (!button || !els.presence.contains(button)) return;
    if (event.relatedTarget && button.contains(event.relatedTarget)) return;
    if (button === dismissedPresenceButton) return;
    dismissedPresenceButton = null;
    clearPresenceHoverTimer();
    if (presencePopoverState?.mode === 'pinned') return;
    if (document.querySelector('.room-lang__popover:not([hidden])')) return;
    const target = presenceTargetFromButton(button);
    if (target) openPresencePopover(target, 'hover');
  });

  els.presence.addEventListener('pointerout', (event) => {
    if (event.pointerType === 'touch') return;
    const button = event.target.closest?.('.avatar');
    const next = event.relatedTarget;
    if (button && button === dismissedPresenceButton && (!next || !button.contains(next))) {
      dismissedPresenceButton = null;
    }
    if (presencePopoverState?.mode !== 'hover') return;
    if (next && (els.presence.contains(next) || els.presencePopover?.contains(next))) return;
    schedulePresenceHoverClose();
  });

  els.presence.addEventListener('focusin', (event) => {
    if (suppressPresenceFocusOpen) return;
    if (Date.now() - lastPresenceTouchAt < 500) return;
    const button = event.target.closest?.('.avatar');
    if (!button || !els.presence.contains(button)) return;
    if (!button.matches(':focus-visible')) return;
    clearPresenceHoverTimer();
    const target = presenceTargetFromButton(button);
    if (!target) return;
    if (presencePopoverState?.mode === 'pinned' && samePresenceTarget(presencePopoverState, target)) return;
    openPresencePopover(target, 'hover');
  });

  els.headerRight?.addEventListener('focusout', (event) => {
    if (!presencePopoverState) return;
    const next = event.relatedTarget;
    if (next && els.headerRight.contains(next)) return;
    if (presencePopoverState.mode === 'pinned' && !next) return;
    closePresencePopover();
  });

  els.headerRight?.addEventListener('keydown', (event) => {
    if (event.key !== 'Tab' || !presencePopoverState || els.presencePopover?.hidden) return;
    const action = els.presencePopover.querySelector('.presence-popover-action');
    if (!action) return;

    const activeButton = findPresenceButton(presencePopoverState);
    if (!event.shiftKey && presencePopoverState.mode === 'pinned' && document.activeElement === activeButton) {
      event.preventDefault();
      action.focus();
      return;
    }

    if (event.shiftKey && document.activeElement === action && activeButton) {
      event.preventDefault();
      suppressPresenceFocusOpen = true;
      try {
        activeButton.focus();
      } finally {
        suppressPresenceFocusOpen = false;
      }
    }
  });

  els.presence.addEventListener('click', (event) => {
    const button = event.target.closest?.('.avatar');
    if (!button || !els.presence.contains(button)) return;
    const target = presenceTargetFromButton(button);
    if (!target) return;
    if (presencePopoverState?.mode === 'pinned' && samePresenceTarget(presencePopoverState, target)) {
      dismissedPresenceButton = button;
      closePresencePopover();
    } else {
      dismissedPresenceButton = null;
      openPresencePopover(target, 'pinned');
    }
  });

  els.presencePopover?.addEventListener('pointerenter', (event) => {
    if (event.pointerType === 'touch') return;
    clearPresenceHoverTimer();
  });

  els.presencePopover?.addEventListener('pointerleave', (event) => {
    if (event.pointerType === 'touch') return;
    if (presencePopoverState?.mode !== 'hover') return;
    const next = event.relatedTarget;
    if (next && els.presence.contains(next)) return;
    schedulePresenceHoverClose();
  });

  document.addEventListener('pointerdown', (event) => {
    if (!presencePopoverState) return;
    if (els.headerRight?.contains(event.target)) return;
    closePresencePopover();
  });

  document.addEventListener('keydown', (event) => {
    if (event.defaultPrevented) return;
    if (event.key === 'Escape' && presencePopoverState) {
      event.preventDefault();
      const insidePopover = Boolean(els.presencePopover?.contains(document.activeElement));
      dismissedPresenceButton = findPresenceButton(presencePopoverState);
      closePresencePopover({ restoreFocus: insidePopover });
    }
  });
}

function renderPresence() {
  const ordered = orderedParticipants();
  const max = presenceMaxVisible();
  const visible = ordered.slice(0, max);

  els.presence.title = ordered
    .map((p) => (p.isHost ? fill(t('hostTitle'), { name: p.name }) : p.name))
    .join(', ');

  const signature = JSON.stringify({
    max,
    selfId: identity.id,
    participants: ordered.map((p) => [p.id, p.name, Boolean(p.isHost)]),
  });

  if (signature !== lastPresenceSignature) {
    const activeButton = els.presence.contains(document.activeElement)
      ? document.activeElement.closest?.('.avatar')
      : null;
    const focusTarget = presenceTargetFromButton(activeButton);

    lastPresenceSignature = signature;
    dismissedPresenceButton = null;
    els.presence.replaceChildren();

    for (const person of visible) {
      const self = person.id === identity.id;
      const node = document.createElement('button');
      node.type = 'button';
      node.className = `avatar${self ? ' is-self' : ''}${person.isHost ? ' is-host' : ''}`;
      node.dataset.userId = person.id;
      node.title = '';
      node.setAttribute('aria-controls', 'presence-popover');
      node.setAttribute('aria-expanded', 'false');
      const colors = avatarColors(person.name);
      node.style.setProperty('--avatar-bg', colors.bg);
      node.style.setProperty('--avatar-fg', colors.fg);

      const label = document.createElement('span');
      label.className = 'avatar-initials';
      label.setAttribute('aria-hidden', 'true');
      label.textContent = initials(person.name);
      node.append(label);

      if (person.isHost) {
        const crown = document.createElement('span');
        crown.className = 'crown';
        crown.setAttribute('aria-hidden', 'true');
        crown.innerHTML = icon('crown', 8);
        node.append(crown);
      }

      const srLabel = document.createElement('span');
      srLabel.className = 'visually-hidden';
      srLabel.textContent = avatarAriaLabel(person, self);
      node.append(srLabel);

      els.presence.append(node);
    }

    if (ordered.length > visible.length) {
      const hiddenCount = ordered.length - visible.length;
      const more = document.createElement('button');
      more.type = 'button';
      more.className = 'avatar is-more';
      more.title = '';
      more.setAttribute('aria-controls', 'presence-popover');
      more.setAttribute('aria-expanded', 'false');

      const count = document.createElement('span');
      count.className = 'avatar-initials';
      count.setAttribute('aria-hidden', 'true');
      count.textContent = `+${hiddenCount}`;
      more.append(count);

      const srMore = document.createElement('span');
      srMore.className = 'visually-hidden';
      srMore.textContent = fill(t('morePeopleAria'), { count: formatNumber(hiddenCount) });
      more.append(srMore);

      els.presence.append(more);
    }

    if (focusTarget) {
      suppressPresenceFocusOpen = true;
      try {
        findPresenceButton(focusTarget)?.focus({ preventScroll: true });
      } finally {
        suppressPresenceFocusOpen = false;
      }
    }
  }

  if (presencePopoverState) {
    renderPresencePopover();
  } else {
    syncPresenceButtonStates();
  }
}

function renderNow() {
  const item = room.nowPlaying;
  const host = isHost();

  if (!item) {
    els.nowTitle.textContent = t('nothingPlaying');
    els.nowSub.textContent = t('addToStart');
    els.nowEyebrow.classList.remove('is-live');
    els.progressRow.hidden = true;
    setVolumeControlVisible(false);
    els.playBtn.hidden = true;
    els.soundBtn.hidden = true;
    if (els.awakeBtn) els.awakeBtn.hidden = true;
    if (els.miniBtn) els.miniBtn.hidden = true;
    if (els.pipBtn) els.pipBtn.hidden = true;
    els.playerPlaceholder.classList.remove('is-hidden');
    document.title = `${room.name} · ${t('brand')}`;
    updateMiniPlayer();
    return;
  }

  const titleText = item.title || (item.provider === 'soundcloud' ? t('soundCloudTrack') : t('youtubeVideo'));
  els.nowTitle.textContent = titleText;
  els.nowEyebrow.classList.add('is-live');
  const meta = [];
  if (item.provider === 'soundcloud') meta.push(t('soundCloud'));
  if (item.author) meta.push(item.author);
  meta.push(fill(t('addedBy'), { name: item.addedByName || t('someone') }));
  if (!host && !room.participants.some((p) => p.isHost)) meta.push(t('hostOffline'));
  els.nowSub.textContent = meta.join(' · ');
  els.progressRow.hidden = false;
  setVolumeControlVisible(playerReady);
  els.playBtn.hidden = !host || !playerReady;
  updateAwakeButton();
  if (els.miniBtn) els.miniBtn.hidden = false;
  if (els.pipBtn) els.pipBtn.hidden = !supportsPip();
  document.title = `${titleText} · ${room.name}`;
  syncMediaSessionMetadata(item);
  updateMiniPlayer();
}

function renderShuffle() {
  const enabled = Boolean(room?.shuffle);
  els.shuffleBtn.classList.toggle('is-active', enabled);
  els.shuffleBtn.setAttribute('aria-pressed', enabled ? 'true' : 'false');
  els.shuffleBtn.title = enabled ? t('shuffleOff') : t('shuffleQueue');
  const label = els.shuffleBtn.querySelector('span');
  if (label) label.textContent = enabled ? t('shuffled') : t('shuffle');
}

function renderHostUi() {
  const host = isHost();
  els.skipBtn.hidden = !host || !room.nowPlaying;
  if (els.miniSkipBtn) els.miniSkipBtn.hidden = !host || !room.nowPlaying;
  els.hostHint.textContent = host
    ? t('youControl')
    : room.participants.some((p) => p.isHost)
      ? t('hostControls')
      : t('waitingForHost');
}

function renderBanner() {
  const hostOnline = room.participants.some((p) => p.isHost);
  const show = joined && !hostOnline;
  els.hostBanner.hidden = !show;
  if (show) {
    els.hostBannerName.textContent = room.hostName || t('host');
    els.claimBtn.hidden = isHost();
  }
}

function stopPlaylistVoteTimer() {
  if (playlistVoteTimer) {
    clearInterval(playlistVoteTimer);
    playlistVoteTimer = null;
  }
}

function updatePlaylistVoteTimers() {
  if (!els.playlistVotes || els.playlistVotes.hidden) {
    stopPlaylistVoteTimer();
    return;
  }
  const now = serverNow();
  for (const timerEl of els.playlistVotes.querySelectorAll('.pv-timer')) {
    const expiresAt = Number(timerEl.dataset.expiresAt) || 0;
    const secs = Math.max(0, Math.ceil((expiresAt - now) / 1000));
    const nextText = fill(t('playlistVoteSecondsLeft'), { seconds: formatNumber(secs) });
    if (timerEl.textContent !== nextText) {
      timerEl.textContent = nextText;
    }
  }
}

function buildPlaylistVoteCard(vote) {
  const card = document.createElement('article');
  card.className = `playlist-vote-card is-provider-${vote.provider === 'soundcloud' ? 'soundcloud' : 'youtube'}`;
  card.dataset.voteId = vote.id;

  const top = document.createElement('div');
  top.className = 'pv-top';

  const eyebrow = document.createElement('span');
  eyebrow.className = 'pv-eyebrow';
  eyebrow.textContent = t('playlistVoteEyebrow');

  const metaTags = document.createElement('div');
  metaTags.className = 'pv-meta-tags';
  const providerEl = document.createElement('span');
  providerEl.className = 'pv-provider';
  providerEl.textContent = vote.provider === 'soundcloud' ? t('soundCloud') : t('youtube');
  const countEl = document.createElement('span');
  countEl.className = 'pv-count';
  const trackCount = Number(vote.trackCount) || 0;
  countEl.textContent = fill(plural('playlistTrackCount', trackCount), { count: formatNumber(trackCount) });
  metaTags.append(providerEl, countEl);

  const timer = document.createElement('span');
  timer.className = 'pv-timer';
  timer.setAttribute('aria-live', 'off');
  timer.dataset.expiresAt = String(vote.expiresAt || 0);
  const secs = Math.max(0, Math.ceil(((Number(vote.expiresAt) || 0) - serverNow()) / 1000));
  timer.textContent = fill(t('playlistVoteSecondsLeft'), { seconds: formatNumber(secs) });

  top.append(eyebrow, metaTags, timer);

  const body = document.createElement('div');
  body.className = 'pv-body';

  if (typeof vote.thumbnail === 'string' && vote.thumbnail.startsWith('https://')) {
    const thumbWrap = document.createElement('div');
    thumbWrap.className = 'pv-thumb';
    const img = document.createElement('img');
    img.src = vote.thumbnail;
    img.alt = '';
    img.loading = 'lazy';
    img.decoding = 'async';
    img.referrerPolicy = 'no-referrer';
    img.addEventListener('error', () => thumbWrap.remove(), { once: true });
    thumbWrap.append(img);
    body.append(thumbWrap);
  }

  const copy = document.createElement('div');
  copy.className = 'pv-copy';

  const title = document.createElement('h2');
  title.className = 'pv-title';
  title.id = `pv-title-${vote.id}`;
  const displayTitle = vote.title || t('playlistFallback');
  title.textContent = displayTitle;
  title.title = displayTitle;

  const sub = document.createElement('p');
  sub.className = 'pv-sub';
  const proposedText = fill(t('playlistProposedBy'), { name: vote.proposedByName || t('someone') });
  sub.textContent = vote.author ? `${proposedText} · ${vote.author}` : proposedText;

  copy.append(title, sub);

  if (Array.isArray(vote.previewTitles) && vote.previewTitles.length > 0) {
    const preview = document.createElement('p');
    preview.className = 'pv-preview';
    preview.textContent = fill(t('playlistUpFirst'), { titles: vote.previewTitles.join(', ') });
    copy.append(preview);
  }

  body.append(copy);

  const foot = document.createElement('div');
  foot.className = 'pv-foot';

  const tallyWrap = document.createElement('div');
  tallyWrap.className = 'pv-tally';

  const tallyText = document.createElement('p');
  tallyText.className = 'pv-tally-text';
  tallyText.setAttribute('aria-live', 'polite');
  tallyText.setAttribute('aria-atomic', 'true');

  const meter = document.createElement('div');
  meter.className = 'pv-meter';
  meter.setAttribute('aria-hidden', 'true');
  const meterYes = document.createElement('span');
  meterYes.className = 'pv-meter-yes';
  const meterNo = document.createElement('span');
  meterNo.className = 'pv-meter-no';
  meter.append(meterYes, meterNo);

  tallyWrap.append(tallyText, meter);

  const actions = document.createElement('div');
  actions.className = 'pv-actions';

  const yesBtn = document.createElement('button');
  yesBtn.className = 'pv-btn pv-btn--yes';
  yesBtn.type = 'button';
  yesBtn.dataset.voteId = vote.id;
  yesBtn.dataset.choice = 'yes';
  yesBtn.title = fill(t('playlistVoteYesAria'), { title: displayTitle });
  yesBtn.setAttribute('aria-describedby', title.id);
  const yesIcon = document.createElement('span');
  yesIcon.className = 'pv-btn-icon';
  yesIcon.innerHTML = icon('check', 15);
  const yesLabel = document.createElement('span');
  yesLabel.className = 'pv-btn-label';
  yesLabel.textContent = t('playlistVoteYes');
  const yesNum = document.createElement('span');
  yesNum.className = 'pv-btn-count';
  yesBtn.append(yesIcon, yesLabel, yesNum);

  const noBtn = document.createElement('button');
  noBtn.className = 'pv-btn pv-btn--no';
  noBtn.type = 'button';
  noBtn.dataset.voteId = vote.id;
  noBtn.dataset.choice = 'no';
  noBtn.title = fill(t('playlistVoteNoAria'), { title: displayTitle });
  noBtn.setAttribute('aria-describedby', title.id);
  const noIcon = document.createElement('span');
  noIcon.className = 'pv-btn-icon';
  noIcon.innerHTML = icon('close', 15);
  const noLabel = document.createElement('span');
  noLabel.className = 'pv-btn-label';
  noLabel.textContent = t('playlistVoteNo');
  const noNum = document.createElement('span');
  noNum.className = 'pv-btn-count';
  noBtn.append(noIcon, noLabel, noNum);

  actions.append(yesBtn, noBtn);
  foot.append(tallyWrap, actions);
  card.append(top, body, foot);

  updatePlaylistVoteCard(card, vote);
  return card;
}

function updatePlaylistVoteCard(card, vote) {
  const yesCount = Number(vote.yesCount) || 0;
  const noCount = Number(vote.noCount) || 0;
  const eligibleCount = Math.max(1, Number(vote.eligibleCount) || 1);
  const needed = Math.max(1, Number(vote.needed) || 1);
  const myVote = vote.votes?.[identity.id] || '';
  const pending = pendingPlaylistVotes.has(vote.id);

  const sub = card.querySelector('.pv-sub');
  if (sub) {
    const proposedText = fill(t('playlistProposedBy'), { name: vote.proposedByName || t('someone') });
    const nextSub = vote.author ? `${proposedText} · ${vote.author}` : proposedText;
    if (sub.textContent !== nextSub) sub.textContent = nextSub;
  }

  const timer = card.querySelector('.pv-timer');
  if (timer) {
    timer.dataset.expiresAt = String(vote.expiresAt || 0);
    const secs = Math.max(0, Math.ceil(((Number(vote.expiresAt) || 0) - serverNow()) / 1000));
    const nextTimer = fill(t('playlistVoteSecondsLeft'), { seconds: formatNumber(secs) });
    if (timer.textContent !== nextTimer) timer.textContent = nextTimer;
  }

  const tallyText = card.querySelector('.pv-tally-text');
  if (tallyText) {
    const nextTally = fill(t('playlistVoteProgress'), {
      yes: formatNumber(yesCount),
      needed: formatNumber(needed),
      no: formatNumber(noCount),
      total: formatNumber(eligibleCount),
    });
    if (tallyText.textContent !== nextTally) tallyText.textContent = nextTally;
  }

  const yesPct = Math.min(100, Math.round((yesCount / eligibleCount) * 100));
  const noPct = Math.min(100 - yesPct, Math.round((noCount / eligibleCount) * 100));
  const meterYes = card.querySelector('.pv-meter-yes');
  const meterNo = card.querySelector('.pv-meter-no');
  if (meterYes) meterYes.style.width = `${yesPct}%`;
  if (meterNo) meterNo.style.width = `${noPct}%`;

  const yesBtn = card.querySelector('.pv-btn--yes');
  if (yesBtn) {
    yesBtn.classList.toggle('is-selected', myVote === 'yes');
    yesBtn.setAttribute('aria-pressed', myVote === 'yes' ? 'true' : 'false');
    yesBtn.disabled = !connected || pending;
    const countNode = yesBtn.querySelector('.pv-btn-count');
    const nextYes = formatNumber(yesCount);
    if (countNode && countNode.textContent !== nextYes) countNode.textContent = nextYes;
  }

  const noBtn = card.querySelector('.pv-btn--no');
  if (noBtn) {
    noBtn.classList.toggle('is-selected', myVote === 'no');
    noBtn.setAttribute('aria-pressed', myVote === 'no' ? 'true' : 'false');
    noBtn.disabled = !connected || pending;
    const countNode = noBtn.querySelector('.pv-btn-count');
    const nextNo = formatNumber(noCount);
    if (countNode && countNode.textContent !== nextNo) countNode.textContent = nextNo;
  }
}

function renderPlaylistVotes() {
  if (!els.playlistVotes) return;
  const votes = joined && Array.isArray(room?.playlistVotes) ? room.playlistVotes : [];
  if (votes.length === 0) {
    els.playlistVotes.hidden = true;
    els.playlistVotes.replaceChildren();
    pendingPlaylistVotes.clear();
    stopPlaylistVoteTimer();
    return;
  }

  const existingById = new Map();
  for (const node of els.playlistVotes.querySelectorAll('.playlist-vote-card')) {
    if (node.dataset.voteId) existingById.set(node.dataset.voteId, node);
  }

  const wantedIds = new Set(votes.map((vote) => vote.id));
  for (const pendingId of [...pendingPlaylistVotes]) {
    if (!wantedIds.has(pendingId)) pendingPlaylistVotes.delete(pendingId);
  }
  for (const [id, node] of existingById) {
    if (!wantedIds.has(id)) {
      node.remove();
      existingById.delete(id);
    }
  }

  votes.forEach((vote, index) => {
    let card = existingById.get(vote.id);
    if (card) {
      updatePlaylistVoteCard(card, vote);
    } else {
      card = buildPlaylistVoteCard(vote);
    }
    const currentAtSlot = els.playlistVotes.children[index];
    if (currentAtSlot !== card) {
      els.playlistVotes.insertBefore(card, currentAtSlot || null);
    }
  });

  els.playlistVotes.hidden = false;
  if (!playlistVoteTimer) {
    playlistVoteTimer = setInterval(updatePlaylistVoteTimers, 1000);
  }
}

function renderQueue() {
  if (queueDragging) return;

  const items = room.queue || [];
  const host = isHost();
  const hasNowPlaying = Boolean(room.nowPlaying);
  const signature = JSON.stringify({
    host,
    selfId: identity.id,
    hasNowPlaying,
    items: items.map((item) => [
      item.id,
      item.provider,
      item.sourceId,
      item.title || '',
      item.author || '',
      item.thumbnail || '',
      item.addedBy || '',
      item.addedByName || '',
    ]),
  });

  if (signature === lastQueueSignature && !firstQueueRender) {
    if (pendingQueueFocus) {
      const target = [...els.queueList.querySelectorAll('.queue-item')]
        .find((node) => node.dataset.id === pendingQueueFocus);
      pendingQueueFocus = '';
      if (target) {
        const handle = target.querySelector('.q-drag');
        if (handle) requestAnimationFrame(() => handle.focus());
      }
    }
    return;
  }

  const scroll = els.queueBody.scrollTop;
  const fragment = document.createDocumentFragment();

  items.forEach((item, index) => {
    const isNew = !firstQueueRender && !previousQueueIds.has(item.id);
    fragment.append(buildQueueItem(item, index, isNew, host));
  });

  els.queueList.replaceChildren(fragment);
  els.queueList.hidden = items.length === 0;
  els.queueEmpty.hidden = items.length > 0;
  els.queueCount.textContent = items.length === 0
    ? (hasNowPlaying ? t('queueCountEmpty') : t('queueCountNone'))
    : fill(plural('queueWaiting', items.length), { count: formatNumber(items.length) });
  els.queueBody.scrollTop = scroll;

  lastQueueSignature = signature;
  previousQueueIds = new Set(items.map((item) => item.id));
  firstQueueRender = false;

  if (pendingQueueFocus) {
    const target = [...els.queueList.querySelectorAll('.queue-item')]
      .find((node) => node.dataset.id === pendingQueueFocus);
    pendingQueueFocus = '';
    if (target) {
      const handle = target.querySelector('.q-drag');
      if (handle) requestAnimationFrame(() => handle.focus());
    }
  }
}

function buildQueueItem(item, index, isNew, host) {
  const li = document.createElement('li');
  li.className = `queue-item${isNew ? ' is-new' : ''}`;
  li.dataset.id = item.id;

  const itemTitle = item.title || (item.provider === 'soundcloud' ? t('soundCloudTrack') : t('youtubeVideo'));

  const drag = document.createElement('button');
  drag.className = 'q-drag';
  drag.type = 'button';
  drag.title = t('dragToReorder');
  drag.setAttribute('aria-label', fill(t('reorderAria'), { title: itemTitle }));
  drag.innerHTML = icon('grip', 14);

  const number = document.createElement('span');
  number.className = 'q-index';
  number.textContent = String(index + 1).padStart(2, '0');

  const thumb = document.createElement('div');
  thumb.className = 'q-thumb';
  thumb.title = t('dragToReorder');
  const artwork = artworkUrlFor(item);
  if (artwork) {
    const image = document.createElement('img');
    image.src = artwork;
    image.alt = '';
    image.draggable = false;
    image.loading = 'lazy';
    image.decoding = 'async';
    image.addEventListener('error', () => image.remove(), { once: true });
    thumb.append(image);
  }
  const thumbPlay = document.createElement('span');
  thumbPlay.className = 'q-thumb-play';
  thumbPlay.innerHTML = icon('play', 9);
  thumb.append(thumbPlay);
  if (item.provider === 'soundcloud') {
    const source = document.createElement('span');
    source.className = 'q-source';
    source.title = t('soundCloud');
    source.innerHTML = icon('cloud', 9);
    thumb.append(source);
  }

  const text = document.createElement('div');
  text.className = 'q-text';
  const title = document.createElement('p');
  title.className = 'q-title';
  title.textContent = item.title || (item.provider === 'soundcloud' ? t('soundCloudTrack') : t('youtubeVideo'));
  title.title = item.title || '';
  const meta = document.createElement('p');
  meta.className = 'q-meta';
  const sourceLabel = item.provider === 'soundcloud' ? `${t('soundCloud')} · ` : '';
  const addedBy = fill(t('addedBy'), { name: item.addedByName || t('someone') });
  meta.textContent = `${sourceLabel}${item.author ? `${item.author} · ` : ''}${addedBy}`;
  text.append(title, meta);

  const actions = document.createElement('div');
  actions.className = 'q-actions';

  if (host) {
    const play = document.createElement('button');
    play.className = 'q-action';
    play.type = 'button';
    play.dataset.action = 'play';
    play.title = t('playNow');
    play.setAttribute('aria-label', fill(t('playNowAria'), { title: itemTitle }));
    play.innerHTML = icon('play', 13);
    actions.append(play);
  }

  if (host || item.addedBy === identity.id) {
    const remove = document.createElement('button');
    remove.className = 'q-action q-action--remove';
    remove.type = 'button';
    remove.dataset.action = 'remove';
    remove.title = t('removeFromQueue');
    remove.setAttribute('aria-label', fill(t('removeAria'), { title: itemTitle }));
    remove.innerHTML = icon('close', 13);
    actions.append(remove);
  }

  li.append(drag, number, thumb, text, actions);
  return li;
}

els.queueList.addEventListener('click', (event) => {
  const button = event.target.closest('button[data-action]');
  if (!button) return;
  const itemId = button.closest('.queue-item')?.dataset.id;
  if (!itemId) return;

  if (button.dataset.action === 'play') {
    markUserGesture();
    socket.timeout(8000).emit('queue:play', { itemId }, (error, response) => {
      if (error) toast(t('serverSilent'), { error: true });
      else if (!response?.ok) toast(response?.error || t('playbackFailed'), { error: true });
    });
  } else if (button.dataset.action === 'remove') {
    socket.timeout(8000).emit('queue:remove', { itemId }, (error, response) => {
      if (error) toast(t('serverSilent'), { error: true });
      else if (!response?.ok) toast(response?.error || t('removeFailed'), { error: true });
    });
  }
});

function commitQueueOrder(order, { focusId = '' } = {}) {
  if (!room || queueDragging) return;

  const previous = room.queue.slice();
  const byId = new Map(previous.map((item) => [item.id, item]));
  const next = order.map((id) => byId.get(id));
  if (next.length !== previous.length || next.some((item) => !item)) {
    renderQueue();
    return;
  }

  room.queue = next;
  if (focusId) pendingQueueFocus = focusId;

  socket.timeout(8000).emit('queue:reorder', { order }, (error, response) => {
    if (!error && response?.ok) return;
    room.queue = previous;
    lastQueueSignature = '';
    if (focusId) pendingQueueFocus = focusId;
    renderQueue();
    toast(error
      ? t('serverSilent')
      : (response?.error || t('reorderFailed')), { error: true });
  });
}

els.queueList.addEventListener('keydown', (event) => {
  if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
  const handle = event.target.closest('.q-drag');
  if (!handle || queueDragging || !room) return;
  event.preventDefault();

  const itemId = handle.closest('.queue-item')?.dataset.id;
  const index = room.queue.findIndex((item) => item.id === itemId);
  const nextIndex = index + (event.key === 'ArrowUp' ? -1 : 1);
  if (index < 0 || nextIndex < 0 || nextIndex >= room.queue.length) return;

  const order = room.queue.map((item) => item.id);
  [order[index], order[nextIndex]] = [order[nextIndex], order[index]];
  commitQueueOrder(order, { focusId: itemId });
});

els.shuffleBtn.addEventListener('click', () => {
  if (!joined || !room || shufflePending) return;
  shufflePending = true;
  els.shuffleBtn.disabled = true;

  socket.timeout(8000).emit('queue:shuffle', { enabled: !room.shuffle }, (error, response) => {
    shufflePending = false;
    els.shuffleBtn.disabled = !connected;
    if (error) toast(t('serverSilent'), { error: true });
    else if (!response?.ok) toast(response?.error || t('shuffleFailed'), { error: true });
  });
});

if (window.Sortable) {
  window.Sortable.create(els.queueList, {
    animation: 160,
    handle: '.q-drag, .q-thumb',
    draggable: '.queue-item',
    ghostClass: 'queue-ghost',
    chosenClass: 'queue-chosen',
    dragClass: 'queue-drag',
    fallbackOnBody: true,
    delayOnTouchOnly: true,
    delay: 80,
    touchStartThreshold: 2,
    fallbackTolerance: 4,
    scroll: true,
    scrollSensitivity: 70,
    scrollSpeed: 14,
    bubbleScroll: true,
    onStart: () => {
      queueDragging = true;
      lastQueueSignature = '';
    },
    onEnd: (event) => {
      queueDragging = false;
      if (event.oldIndex === event.newIndex) {
        renderQueue();
        return;
      }

      const order = [...els.queueList.querySelectorAll('.queue-item')].map((node) => node.dataset.id);
      const current = room?.queue || [];
      const ids = new Set(current.map((item) => item.id));
      if (order.length !== current.length || order.some((id) => !ids.has(id))) {
        renderQueue();
        return;
      }

      commitQueueOrder(order);
    },
  });
}

/* ------------------------------------------------------------------ */
/* queue actions                                                       */
/* ------------------------------------------------------------------ */

function isYouTubeIdQueued(sourceId) {
  if (!sourceId || !room) return false;
  if (room.nowPlaying?.provider === 'youtube' && room.nowPlaying.sourceId === sourceId) {
    return true;
  }
  return Array.isArray(room.queue)
    && room.queue.some((item) => item?.provider === 'youtube' && item.sourceId === sourceId);
}

function updateAddButtonMode(classified = null) {
  if (!els.addBtn || !els.addInput) return;
  const resolved = classified || classifyAddInput(els.addInput.value);
  const mode = resolved.kind === 'search' ? 'search' : 'add';
  if (mode === lastAddBtnMode) return;
  lastAddBtnMode = mode;
  if (mode === 'search') {
    els.addBtn.innerHTML = icon('search', 19);
    const label = t('searchYoutube');
    els.addBtn.title = label;
    els.addBtn.setAttribute('aria-label', label);
  } else {
    els.addBtn.innerHTML = icon('plus', 20);
    const label = t('addToQueue');
    els.addBtn.title = label;
    els.addBtn.setAttribute('aria-label', label);
  }
}

function renderSearchItemMeta(metaNode, item, queued) {
  const parts = [];
  if (item.author) parts.push({ text: item.author, className: 'sr-meta-author', dir: 'auto' });
  if (item.live) parts.push({ text: t('searchLive'), className: 'sr-meta-tag' });
  else if (item.durationText) parts.push({ text: item.durationText, className: 'sr-meta-tag' });
  if (queued) parts.push({ text: t('searchInQueue'), className: 'sr-meta-tag sr-meta-queued' });

  metaNode.replaceChildren();
  parts.forEach((part, index) => {
    if (index > 0) {
      const sep = document.createElement('span');
      sep.className = 'sr-meta-sep';
      sep.setAttribute('aria-hidden', 'true');
      sep.textContent = ' · ';
      metaNode.append(sep);
    }
    const span = document.createElement('span');
    span.className = part.className;
    if (part.dir) span.dir = part.dir;
    span.textContent = part.text;
    metaNode.append(span);
  });
  metaNode.hidden = parts.length === 0;
}

function applySearchItemState(button, item) {
  const queued = isYouTubeIdQueued(item.sourceId);
  const title = item.title || t('youtubeVideo');
  button.classList.toggle('is-queued', queued);
  button.disabled = queued || !connected || pendingAdd;
  button.title = fill(queued ? t('searchQueuedAria') : t('searchAddAria'), { title });
  const metaNode = button.querySelector('.sr-meta');
  if (metaNode) {
    renderSearchItemMeta(metaNode, item, queued);
  }
  const actionNode = button.querySelector('.sr-action');
  if (actionNode) {
    actionNode.innerHTML = icon(queued ? 'check' : 'plus', 15);
  }
  const a11yNode = button.querySelector('.sr-a11y-action');
  if (a11yNode) {
    a11yNode.textContent = queued ? '' : `, ${t('addToQueue')}`;
  }
}

function syncSearchResultsState() {
  if (els.searchClose) els.searchClose.disabled = pendingAdd;
  if (!els.searchResults || els.searchResults.hidden || !searchState || !els.searchResultsList) return;
  const itemsById = new Map(searchState.results.map((item) => [item.sourceId, item]));
  for (const button of els.searchResultsList.querySelectorAll('.sr-item')) {
    const item = itemsById.get(button.dataset.sourceId || '');
    if (item) applySearchItemState(button, item);
  }
}

function restoreSearchAddFocus(searchButton) {
  const active = document.activeElement;
  if (active && active !== document.body && active !== document.documentElement) return;
  if (searchButton && searchButton.isConnected && !searchButton.disabled) {
    searchButton.focus();
    return;
  }
  const nextItem = els.searchResultsList?.querySelector('.sr-item:not(:disabled)');
  if (nextItem) {
    nextItem.focus();
    return;
  }
  if (els.addInput && !els.addInput.disabled) {
    els.addInput.focus();
  }
}

function closeSearchResults({ restoreFocus = false } = {}) {
  searchRequestToken += 1;
  pendingSearch = false;
  searchState = null;
  if (els.searchClose) els.searchClose.disabled = false;
  if (!pendingAdd && els.addBtn) {
    els.addBtn.classList.remove('is-loading');
  }
  if (els.searchResults) els.searchResults.hidden = true;
  if (els.searchResultsList) {
    els.searchResultsList.replaceChildren();
    els.searchResultsList.hidden = true;
  }
  if (els.searchStatus) {
    els.searchStatus.textContent = '';
    els.searchStatus.hidden = true;
    els.searchStatus.classList.remove('visually-hidden');
  }
  els.queuePanel?.classList.remove('has-search-results');
  if (restoreFocus && els.addInput && !els.addInput.disabled) {
    els.addInput.focus();
  }
}

function buildSearchResultItem(item) {
  const li = document.createElement('li');
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'sr-item';
  button.dataset.sourceId = item.sourceId || '';
  button.dataset.url = item.sourceUrl || '';

  const thumb = document.createElement('span');
  thumb.className = 'sr-thumb';
  thumb.setAttribute('aria-hidden', 'true');
  if (typeof item.thumbnail === 'string' && item.thumbnail.startsWith('https://')) {
    const img = document.createElement('img');
    img.src = item.thumbnail;
    img.alt = '';
    img.loading = 'lazy';
    img.decoding = 'async';
    img.addEventListener('error', () => img.remove(), { once: true });
    thumb.append(img);
  }

  const copy = document.createElement('span');
  copy.className = 'sr-copy';
  const title = document.createElement('span');
  title.className = 'sr-title';
  title.dir = 'auto';
  title.textContent = item.title || t('youtubeVideo');
  const meta = document.createElement('span');
  meta.className = 'sr-meta';
  copy.append(title, meta);

  const action = document.createElement('span');
  action.className = 'sr-action';
  action.setAttribute('aria-hidden', 'true');

  const a11yAction = document.createElement('span');
  a11yAction.className = 'visually-hidden sr-a11y-action';

  button.append(thumb, copy, action, a11yAction);
  applySearchItemState(button, item);
  li.append(button);
  return li;
}

function renderSearchResults() {
  if (!els.searchResults || !els.searchResultsList || !els.searchStatus || !searchState) return;
  if (els.searchResultsHeading) {
    els.searchResultsHeading.textContent = fill(t('searchResultsFor'), { query: searchState.query });
  }

  const results = searchState.results || [];
  if (results.length === 0) {
    els.searchResultsList.replaceChildren();
    els.searchResultsList.hidden = true;
    els.searchStatus.classList.remove('visually-hidden');
    els.searchStatus.textContent = fill(t('searchNoResults'), { query: searchState.query });
    els.searchStatus.hidden = false;
  } else {
    const fragment = document.createDocumentFragment();
    for (const item of results) {
      fragment.append(buildSearchResultItem(item));
    }
    els.searchResultsList.replaceChildren(fragment);
    els.searchResultsList.hidden = false;
    els.searchResultsList.scrollTop = 0;
    els.searchStatus.classList.add('visually-hidden');
    els.searchStatus.textContent = fill(plural('searchResultCount', results.length), {
      count: formatNumber(results.length),
    });
    els.searchStatus.hidden = false;
  }

  els.searchResults.hidden = false;
  els.queuePanel?.classList.add('has-search-results');
}

function submitYouTubeSearch(query) {
  if (!els.searchResults || !els.searchResultsList || !els.searchStatus) return;
  if (pendingAdd) return;
  if (!joined || !connected) {
    showAddError(t('reconnectingLong'));
    return;
  }

  const token = ++searchRequestToken;
  pendingSearch = true;
  searchState = null;
  if (els.searchClose) els.searchClose.disabled = false;
  els.addError.hidden = true;
  els.addBtn.classList.add('is-loading');

  if (els.searchResultsHeading) {
    els.searchResultsHeading.textContent = fill(t('searchResultsFor'), { query });
  }
  els.searchResultsList.replaceChildren();
  els.searchResultsList.hidden = true;
  els.searchStatus.classList.remove('visually-hidden');
  els.searchStatus.textContent = t('searchingYoutube');
  els.searchStatus.hidden = false;
  els.searchResults.hidden = false;
  els.queuePanel?.classList.add('has-search-results');

  socket.timeout(15000).emit('search:youtube', { query }, (error, response) => {
    if (token !== searchRequestToken) return;
    pendingSearch = false;
    if (!pendingAdd) els.addBtn.classList.remove('is-loading');

    if (error) {
      closeSearchResults();
      showAddError(t('serverSlow'));
      return;
    }
    if (!response?.ok) {
      closeSearchResults();
      showAddError(response?.error || t('searchFailed'));
      return;
    }

    searchState = {
      query: response.query || query,
      results: Array.isArray(response.results) ? response.results : [],
    };
    renderSearchResults();
  });
}

els.addInput.addEventListener('input', () => {
  els.addError.hidden = true;
  const classified = classifyAddInput(els.addInput.value);
  updateAddButtonMode(classified);
  if (classified.kind !== 'search' && !pendingAdd) {
    closeSearchResults();
  }
});

els.addInput.addEventListener('keydown', (event) => {
  if (event.key !== 'ArrowDown') return;
  if (!els.searchResults || els.searchResults.hidden || !els.searchResultsList) return;
  const first = els.searchResultsList.querySelector('.sr-item:not(:disabled)');
  if (!first) return;
  event.preventDefault();
  first.focus();
});

els.addInput.addEventListener('paste', (event) => {
  const current = els.addInput.value;
  const start = els.addInput.selectionStart ?? 0;
  const end = els.addInput.selectionEnd ?? current.length;
  const replacingAll = !current.trim() || (start === 0 && end === current.length);
  if (!replacingAll) return;

  const pasted = event.clipboardData?.getData('text/plain') || '';
  const extracted = extractMediaUrlFromClipboard(event.clipboardData);
  if (!extracted) return;
  if (pasted && extracted === pasted.trim() && !/[\r\n]/.test(pasted)) return;

  event.preventDefault();
  els.addInput.value = extracted;
  els.addInput.setSelectionRange(extracted.length, extracted.length);
  els.addError.hidden = true;
  if (!pendingAdd) closeSearchResults();
  updateAddButtonMode();
});

els.searchClose?.addEventListener('click', () => {
  if (!pendingAdd) closeSearchResults({ restoreFocus: true });
});

els.searchResultsList?.addEventListener('click', (event) => {
  const button = event.target.closest('.sr-item');
  if (!button || !els.searchResultsList.contains(button)) return;
  if (button.disabled || pendingAdd) return;
  const url = button.dataset.url || '';
  if (!url) return;
  submitQueueAdd(url, { viaSearch: true, searchButton: button });
});

els.searchResultsList?.addEventListener('keydown', (event) => {
  if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
  const items = [...els.searchResultsList.querySelectorAll('.sr-item:not(:disabled)')];
  if (items.length === 0) return;
  const index = items.indexOf(document.activeElement);
  event.preventDefault();
  if (event.key === 'ArrowDown') {
    const next = items[index + 1] || items[0];
    next.focus();
  } else if (index <= 0) {
    els.addInput.focus();
  } else {
    items[index - 1].focus();
  }
});

let pendingDrmAdd = null;
let drmPreviousFocus = null;

function openDrmModal(info) {
  if (!els.drmModal) return;
  closePresencePopover();
  const suggestion = info?.suggestion && info.suggestion.sourceUrl ? info.suggestion : null;
  pendingDrmAdd = {
    url: info?.url || '',
    title: info?.title || '',
    author: info?.author || '',
    suggestion,
  };
  if (els.drmTrackMeta) {
    const label = [pendingDrmAdd.title, pendingDrmAdd.author].filter(Boolean).join(' · ');
    els.drmTrackMeta.textContent = label;
    els.drmTrackMeta.hidden = !label;
  }
  if (els.drmSuggestion) {
    els.drmSuggestion.hidden = !suggestion;
  }
  if (suggestion) {
    if (els.drmSuggestThumb) {
      if (suggestion.thumbnail) {
        els.drmSuggestThumb.src = suggestion.thumbnail;
        els.drmSuggestThumb.hidden = false;
      } else {
        els.drmSuggestThumb.removeAttribute('src');
        els.drmSuggestThumb.hidden = true;
      }
    }
    if (els.drmSuggestTitle) els.drmSuggestTitle.textContent = suggestion.title || t('youtubeVideo');
    if (els.drmSuggestMeta) {
      els.drmSuggestMeta.textContent = [suggestion.author, suggestion.durationText].filter(Boolean).join(' · ');
    }
  }
  if (els.drmUseYoutube) {
    els.drmUseYoutube.classList.remove('is-loading');
    els.drmUseYoutube.disabled = false;
  }
  if (els.drmConfirm) {
    els.drmConfirm.classList.remove('is-loading');
    els.drmConfirm.disabled = false;
    els.drmConfirm.classList.toggle('is-primary', !suggestion);
    els.drmConfirm.textContent = suggestion ? t('drmWarnAddSoundCloud') : t('drmWarnAddAnyway');
  }
  if (els.drmCancel) els.drmCancel.disabled = false;
  if (els.drmClose) els.drmClose.disabled = false;
  drmPreviousFocus = document.activeElement;
  els.drmModal.hidden = false;
  setTimeout(() => (suggestion ? els.drmUseYoutube : els.drmConfirm)?.focus(), 50);
}

function closeDrmModal({ restoreFocus = true } = {}) {
  if (els.drmModal) els.drmModal.hidden = true;
  pendingDrmAdd = null;
  if (els.drmUseYoutube) {
    els.drmUseYoutube.classList.remove('is-loading');
    els.drmUseYoutube.disabled = false;
  }
  if (els.drmConfirm) {
    els.drmConfirm.classList.remove('is-loading');
    els.drmConfirm.disabled = false;
  }
  if (els.drmCancel) els.drmCancel.disabled = false;
  if (els.drmClose) els.drmClose.disabled = false;
  if (restoreFocus && drmPreviousFocus && typeof drmPreviousFocus.focus === 'function') {
    drmPreviousFocus.focus();
  }
  drmPreviousFocus = null;
}

function submitQueueAdd(
  url,
  { confirmDrm = false, viaDrmModal = false, modalButton = null, viaSearch = false, searchButton = null } = {},
) {
  if (pendingAdd) return;
  const fromModal = Boolean(confirmDrm || viaDrmModal);
  if (!joined || !connected) {
    closeDrmModal({ restoreFocus: false });
    showAddError(t('reconnectingLong'));
    return;
  }

  pendingAdd = true;
  markUserGesture();
  els.addError.hidden = true;
  if (fromModal) {
    const activeBtn = modalButton || els.drmConfirm;
    if (activeBtn) activeBtn.classList.add('is-loading');
    if (els.drmUseYoutube) els.drmUseYoutube.disabled = true;
    if (els.drmConfirm) els.drmConfirm.disabled = true;
    if (els.drmCancel) els.drmCancel.disabled = true;
    if (els.drmClose) els.drmClose.disabled = true;
  } else if (viaSearch) {
    if (searchButton) searchButton.classList.add('is-loading');
    syncSearchResultsState();
  } else {
    els.addBtn.classList.add('is-loading');
  }

  const payload = confirmDrm ? { url, confirmDrm: true } : { url };
  socket.timeout(30000).emit('queue:add', payload, (error, response) => {
    pendingAdd = false;
    if (!pendingSearch) els.addBtn.classList.remove('is-loading');
    if (searchButton) searchButton.classList.remove('is-loading');
    if (fromModal) {
      closeDrmModal({ restoreFocus: false });
    }

    if (error) {
      if (viaSearch) {
        syncSearchResultsState();
        restoreSearchAddFocus(searchButton);
      }
      showAddError(t('serverSlow'));
      return;
    }
    if (!response?.ok) {
      showAddError(response?.error || t('addFailed'));
      if (viaSearch) {
        syncSearchResultsState();
        restoreSearchAddFocus(searchButton);
      } else {
        els.addInput.focus();
        els.addInput.select();
      }
      return;
    }

    if (response.kind === 'confirm-drm') {
      openDrmModal({
        url: response.url || url,
        title: response.title || '',
        author: response.author || '',
        suggestion: response.suggestion || null,
      });
      return;
    }

    closeSearchResults();
    els.addInput.value = '';
    updateAddButtonMode();
    els.addInput.focus();

    if (response.kind === 'playlist') {
      const playlistTitle = response.title || t('playlistFallback');
      if (response.status === 'voting') {
        toast(fill(t('playlistVoteStarted'), { title: playlistTitle }));
        if (els.playlistVotes && !els.playlistVotes.hidden) {
          const rect = els.playlistVotes.getBoundingClientRect();
          if (rect.top < 0 || rect.bottom > window.innerHeight) {
            const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
            els.playlistVotes.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'nearest' });
          }
        }
      } else {
        const count = Number(response.addedCount) || 0;
        const msg = fill(plural('playlistAddedTracks', count), {
          count: formatNumber(count),
          title: playlistTitle,
        });
        toast(msg || t('added'));
      }
      return;
    }

    toast(t('added'));
  });
}

els.addForm.addEventListener('submit', (event) => {
  event.preventDefault();
  if (pendingAdd) return;
  if (!joined || !connected) {
    showAddError(t('reconnectingLong'));
    return;
  }

  const classified = classifyAddInput(els.addInput.value);
  if (classified.kind === 'empty') {
    closeSearchResults();
    els.addInput.focus();
    return;
  }

  if (classified.kind === 'url') {
    closeSearchResults();
    if (classified.url !== els.addInput.value.trim()) {
      els.addInput.value = classified.url;
    }
    submitQueueAdd(classified.url);
    return;
  }

  if (classified.kind === 'unsupported-url') {
    closeSearchResults();
    showAddError(t('unsupportedLinkError'));
    els.addInput.focus();
    els.addInput.select();
    return;
  }

  submitYouTubeSearch(classified.query);
});

els.drmCancel?.addEventListener('click', () => {
  if (!pendingAdd) closeDrmModal();
});
els.drmClose?.addEventListener('click', () => {
  if (!pendingAdd) closeDrmModal();
});
els.drmModal?.addEventListener('click', (event) => {
  if (event.target === els.drmModal && !pendingAdd) closeDrmModal();
});
els.drmUseYoutube?.addEventListener('click', () => {
  const ytUrl = pendingDrmAdd?.suggestion?.sourceUrl;
  if (!ytUrl || pendingAdd) return;
  submitQueueAdd(ytUrl, { viaDrmModal: true, modalButton: els.drmUseYoutube });
});
els.drmConfirm?.addEventListener('click', () => {
  if (!pendingDrmAdd?.url || pendingAdd) return;
  submitQueueAdd(pendingDrmAdd.url, { confirmDrm: true, viaDrmModal: true, modalButton: els.drmConfirm });
});

if (els.playlistVotes) {
  els.playlistVotes.addEventListener('click', (event) => {
    const button = event.target.closest('.pv-btn');
    if (!button || !els.playlistVotes.contains(button)) return;
    if (!joined || !connected) {
      toast(t('reconnectingLong'), { error: true });
      return;
    }

    const voteId = button.dataset.voteId || '';
    const choice = button.dataset.choice || '';
    if (!voteId || (choice !== 'yes' && choice !== 'no')) return;
    if (button.getAttribute('aria-pressed') === 'true') return;
    if (pendingPlaylistVotes.has(voteId)) return;

    pendingPlaylistVotes.add(voteId);
    renderPlaylistVotes();

    socket.timeout(10000).emit('playlist:vote', { voteId, vote: choice }, (error, response) => {
      pendingPlaylistVotes.delete(voteId);
      if (error) {
        toast(t('serverSilent'), { error: true });
      } else if (!response?.ok) {
        toast(response?.error || t('playlistVoteFailed'), { error: true });
      }
      renderPlaylistVotes();
    });
  });
}

function showAddError(message) {
  els.addError.textContent = message;
  els.addError.hidden = false;
}

els.codeChip.addEventListener('click', async () => {
  const ok = await copyText(room?.code || code);
  toast(ok ? t('codeCopied') : t('codeCopyFailed'), { error: !ok });
});

let qrPreviousFocus = null;

function openQrModal() {
  closePresencePopover();
  if (!els.qrLarge.innerHTML) renderInviteQr();
  qrPreviousFocus = document.activeElement;
  els.qrModal.hidden = false;
  setTimeout(() => els.qrClose.focus(), 50);
}

function closeQrModal() {
  els.qrModal.hidden = true;
  if (qrPreviousFocus && typeof qrPreviousFocus.focus === 'function') {
    qrPreviousFocus.focus();
  }
  qrPreviousFocus = null;
}

els.qrInvite.addEventListener('click', openQrModal);
els.qrClose.addEventListener('click', closeQrModal);

els.qrModal.addEventListener('click', (event) => {
  if (event.target === els.qrModal) closeQrModal();
});

els.qrCopy.addEventListener('click', async () => {
  const ok = await copyText(roomInviteUrl());
  toast(ok ? t('inviteCopied') : t('inviteCopyFailed'), { error: !ok });
});

document.addEventListener('keydown', (event) => {
  if (event.defaultPrevented) return;
  if (event.key === 'Escape' && els.drmModal && !els.drmModal.hidden && !pendingAdd) {
    event.preventDefault();
    closeDrmModal();
  } else if (event.key === 'Escape' && !els.qrModal.hidden) {
    event.preventDefault();
    closeQrModal();
  } else if (
    event.key === 'Escape'
    && els.modal.hidden
    && !presencePopoverState
    && els.searchResults
    && !els.searchResults.hidden
    && !pendingAdd
  ) {
    event.preventDefault();
    closeSearchResults({ restoreFocus: true });
  }
});

function handleSkipClick() {
  markUserGesture();
  const itemId = room?.nowPlaying?.id || '';
  socket.timeout(8000).emit('playback:skip', itemId ? { itemId } : {}, (error, response) => {
    if (error) toast(t('serverSilent'), { error: true });
    else if (!response?.ok) toast(response?.error || t('skipFailed'), { error: true });
  });
}

function handlePlayToggle() {
  if (!isHost() || !playerReady) return;
  markUserGesture({ retryWakeLock: false });
  if (mediaPlaying()) {
    const pausedSoundCloud = isSoundCloudMedia();
    const pausedItemId = room?.nowPlaying?.id || '';
    if (pausedSoundCloud) scUserPauseRequested = true;
    clearOptimisticPlay();
    clearYtPostUnlockTimer();
    clearScResumeTimer();
    clearScPostUnlockTimer();
    hostExplicitPause = true;
    hostInterruptedPause = false;
    mediaPause();
    syncWakeLock({ fromGesture: true });
    if (pausedSoundCloud) {
      setTimeout(() => {
        if (isHost() && !scPlaying && !scEnded && room?.nowPlaying?.id === pausedItemId) {
          reportPlayback(false, { explicit: true });
        }
      }, 250);
    }
  } else {
    unmuteIfAutoMuted();
    beginOptimisticPlay(2500);
    mediaPlay();
    reportPlayback(true, { explicit: true });
    syncWakeLock({ fromGesture: true });
  }
  setTimeout(() => {
    updatePlayerChrome();
    updateProgress();
  }, 150);
}

function handleMuteToggle() {
  if (!playerReady) return;
  markUserGesture({ retryWakeLock: false });
  const nextMuted = !mediaMuted();
  mediaSetMuted(nextMuted);
  if (!nextMuted && room?.playback?.playing && !mediaPlaying()) {
    const target = targetPosition();
    if (Math.abs(mediaTime() - target) > 1.5) mediaSeek(target);
    if (isHost()) beginOptimisticPlay(2500);
    mediaPlay();
  }
  syncWakeLock({ fromGesture: true });
}

els.skipBtn.addEventListener('click', handleSkipClick);

els.claimBtn.addEventListener('click', () => {
  markUserGesture();
  if (wantAudible()) autoMuted = false;
  els.claimBtn.disabled = true;
  resumeAfterTakeover = true;
  socket.timeout(8000).emit('host:claim', {}, (error, response) => {
    els.claimBtn.disabled = !connected;
    if (error || !response?.ok) {
      resumeAfterTakeover = false;
      toast(error ? t('serverSilent') : (response?.error || t('claimFailed')), { error: true });
    }
  });
});

els.muteBtn.addEventListener('click', handleMuteToggle);

if (els.volumeSlider) {
  els.volumeSlider.addEventListener('input', () => {
    markUserGesture({ retryWakeLock: false });
    mediaSetVolume(Number(els.volumeSlider.value) / 100);
    syncWakeLock({ fromGesture: true });
  });
  updateVolumeControl();
}

function handleSoundPromptClick() {
  if (!playerReady) return;
  markUserGesture({ retryWakeLock: false });
  guestLocalPause = false;
  hostExplicitPause = false;
  hostInterruptedPause = false;
  autoMuted = false;
  mediaSetMuted(false);
  if (room?.playback?.playing) {
    const target = targetPosition();
    if (Math.abs(mediaTime() - target) > 1.5) mediaSeek(target);
    if (isHost()) beginOptimisticPlay(2500);
    mediaPlay();
    if (isHost()) reportPlayback(true, { explicit: true });
  }
  stuckSince = 0;
  updatePlayerChrome();
  syncWakeLock({ fromGesture: true });
}

els.soundBtn.addEventListener('click', handleSoundPromptClick);
if (els.miniSoundBtn) {
  els.miniSoundBtn.addEventListener('click', handleSoundPromptClick);
}

els.playBtn.addEventListener('click', handlePlayToggle);

if (els.awakeBtn) {
  els.awakeBtn.addEventListener('click', () => {
    markUserGesture({ retryWakeLock: false });
    keepAwakeEnabled = !keepAwakeEnabled;
    saveKeepAwake();
    syncWakeLock({ fromGesture: true });
    toast(keepAwakeEnabled ? t('keepAwakeEnabled') : t('keepAwakeDisabled'));
  });
}

if (els.miniBtn) {
  els.miniBtn.addEventListener('click', () => {
    setMiniMode(!miniMode);
  });
}

if (els.pipBtn) {
  els.pipBtn.addEventListener('click', () => {
    togglePictureInPicture();
  });
}

if (els.miniPlayBtn) {
  els.miniPlayBtn.addEventListener('click', () => {
    if (!playerReady) return;
    if (isHost()) {
      handlePlayToggle();
      return;
    }
    // For guests whose audio paused locally or hit autoplay block, let mini play resume.
    markUserGesture({ retryWakeLock: false });
    guestLocalPause = false;
    mediaSetMuted(false);
    if (room?.playback?.playing) {
      const target = targetPosition();
      if (Math.abs(mediaTime() - target) > 1.5) mediaSeek(target);
      mediaPlay();
    }
    stuckSince = 0;
    updatePlayerChrome();
    syncWakeLock({ fromGesture: true });
  });
}

if (els.miniMuteBtn) {
  els.miniMuteBtn.addEventListener('click', handleMuteToggle);
}

if (els.miniSkipBtn) {
  els.miniSkipBtn.addEventListener('click', handleSkipClick);
}

if (els.miniPipBtn) {
  els.miniPipBtn.addEventListener('click', () => {
    togglePictureInPicture();
  });
}

function expandFromMini() {
  const focusInMini = Boolean(els.miniPlayer && els.miniPlayer.contains(document.activeElement));
  if (miniMode) {
    setMiniMode(false);
  }
  if (els.playerCard) {
    els.playerCard.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }
  if (focusInMini && els.miniBtn && !els.miniBtn.hidden) {
    requestAnimationFrame(() => els.miniBtn.focus());
  }
}

if (els.miniExpandBtn) {
  els.miniExpandBtn.addEventListener('click', expandFromMini);
}

if (els.miniArtBtn) {
  els.miniArtBtn.addEventListener('click', expandFromMini);
}

if (els.nativeVideo) {
  els.nativeVideo.addEventListener('click', () => {
    if (!playerReady || !isNativeMedia()) return;
    if (autoMuted && mediaMuted()) {
      handleSoundPromptClick();
      return;
    }
    if (isHost()) handlePlayToggle();
  });
}

els.progressTrack.addEventListener('click', (event) => {
  if (!isHost() || !playerReady) return;
  markUserGesture();
  const duration = mediaDuration();
  if (!duration) return;
  const rect = els.progressTrack.getBoundingClientRect();
  if (!rect.width) return;
  const ratio = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
  const seekItemId = room?.nowPlaying?.id || '';
  mediaSeek(duration * ratio);
  updateProgress();
  setTimeout(() => {
    if (isHost() && room?.nowPlaying?.id === seekItemId) {
      reportPlayback(mediaPlaying(), { explicit: true });
    }
  }, 250);
});

els.progressTrack.addEventListener('keydown', (event) => {
  if (!isHost() || !playerReady) return;
  if (
    event.key !== 'ArrowLeft'
    && event.key !== 'ArrowRight'
    && event.key !== 'PageUp'
    && event.key !== 'PageDown'
    && event.key !== 'Home'
  ) return;
  event.preventDefault();
  markUserGesture();
  const duration = mediaDuration();
  if (!duration) return;
  let nextTime;
  if (event.key === 'Home') {
    nextTime = 0;
  } else {
    const step = event.key === 'PageUp' ? 15 : event.key === 'PageDown' ? -15 : (event.key === 'ArrowRight' ? 5 : -5);
    nextTime = Math.min(duration, Math.max(0, mediaTime() + step));
  }
  const seekItemId = room?.nowPlaying?.id || '';
  mediaSeek(nextTime);
  updateProgress();
  setTimeout(() => {
    if (isHost() && room?.nowPlaying?.id === seekItemId) {
      reportPlayback(mediaPlaying(), { explicit: true });
    }
  }, 250);
});

/* ------------------------------------------------------------------ */
/* native proxied player (lock-screen + background audio + video sync) */
/* ------------------------------------------------------------------ */

function isVideoElementInPip(video) {
  if (!video) return false;
  if (document.pictureInPictureElement === video) return true;
  return video.webkitPresentationMode === 'picture-in-picture';
}

function isAnyPipActive() {
  return isVideoElementInPip(els.nativeVideo) || isVideoElementInPip(els.pipVideo);
}

function supportsPip() {
  if (!els.nativeVideo) return false;
  if (document.pictureInPictureEnabled && typeof els.nativeVideo.requestPictureInPicture === 'function') {
    return true;
  }
  if (typeof els.nativeVideo.webkitSetPresentationMode === 'function') {
    return true;
  }
  return false;
}

function pauseNativeVideo() {
  if (!els.nativeVideo || els.nativeVideo.paused) return;
  const releaseSync = beginNativeVideoSync();
  try {
    els.nativeVideo.pause();
  } finally {
    releaseSync(80);
  }
}

function attachNativeVideoIfNeeded(token = nativeLoadToken) {
  if (!isNativeMedia() || !nativeHasVideo || !nativeVideoUrl || !els.nativeVideo) return;
  const inPip = isVideoElementInPip(els.nativeVideo);
  const visible = (!document.hidden && !miniMode) || inPip;
  if (!visible) return;

  els.audioStage.hidden = true;
  els.playerFrame.classList.remove('is-audio');
  if (player && ytPlayerInitialized) {
    setYouTubeParked(true);
  } else {
    setYouTubeParked(false);
    els.playerMount.hidden = true;
  }
  els.nativeVideo.hidden = false;
  els.nativeVideo.muted = true;
  els.nativeVideo.preload = 'auto';

  if (els.nativeVideo.getAttribute('src') !== nativeVideoUrl) {
    els.nativeVideo.src = nativeVideoUrl;
    els.nativeVideo.addEventListener(
      'loadedmetadata',
      () => {
        if (token !== nativeLoadToken) return;
        syncNativeVideo(true);
      },
      { once: true },
    );
    els.nativeVideo.load();
  }
}

function clampNativeSeek(target, duration) {
  const value = Math.max(0, Number(target) || 0);
  if (!Number.isFinite(duration) || duration <= 0) return value;
  if (nativeDurationHint > 0 && duration < nativeDurationHint * 0.5) {
    return value;
  }
  const margin = duration > 2 ? 0.75 : 0.15;
  return Math.min(value, Math.max(0, duration - margin));
}

function clearNativeRecoveryTimer() {
  if (nativeRecoveryTimer) {
    clearTimeout(nativeRecoveryTimer);
    nativeRecoveryTimer = null;
  }
}

function clearNativeBackgroundRetryTimer() {
  if (nativeBackgroundRetryTimer) {
    clearTimeout(nativeBackgroundRetryTimer);
    nativeBackgroundRetryTimer = null;
  }
}

function clearIframeLockRecoveryTimer() {
  if (iframeLockRecoveryTimer) {
    clearTimeout(iframeLockRecoveryTimer);
    iframeLockRecoveryTimer = null;
  }
}

function clearNativePauseDeferTimer() {
  if (nativePauseDeferTimer) {
    clearTimeout(nativePauseDeferTimer);
    nativePauseDeferTimer = null;
  }
}

function clearEndedRetryTimer() {
  if (endedRetryTimer) {
    clearTimeout(endedRetryTimer);
    endedRetryTimer = null;
  }
}

function clearYtPostUnlockTimer() {
  if (ytPostUnlockTimer) {
    clearTimeout(ytPostUnlockTimer);
    ytPostUnlockTimer = null;
  }
}

function clearScResumeTimer() {
  if (scResumeTimer) {
    clearTimeout(scResumeTimer);
    scResumeTimer = null;
  }
}

function clearScPostUnlockTimer() {
  if (scPostUnlockTimer) {
    clearTimeout(scPostUnlockTimer);
    scPostUnlockTimer = null;
  }
}

function clearScHydrateTimer() {
  if (scHydrateTimer) {
    clearTimeout(scHydrateTimer);
    scHydrateTimer = null;
  }
}

function clearScPlaylistRefreshTimer() {
  if (scPlaylistRefreshTimer) {
    clearTimeout(scPlaylistRefreshTimer);
    scPlaylistRefreshTimer = null;
  }
}

function clearYouTubeTimers() {
  if (ytLoadTimer) {
    clearTimeout(ytLoadTimer);
    ytLoadTimer = null;
  }
  if (ytSwitchTimer) {
    clearTimeout(ytSwitchTimer);
    ytSwitchTimer = null;
  }
  if (ytNudgeTimer) {
    clearTimeout(ytNudgeTimer);
    ytNudgeTimer = null;
  }
  clearYtPostUnlockTimer();
}

function syncNativeVideo(forceSeek = false) {
  if (!isNativeMedia() || !nativeHasVideo || !els.nativeVideo || !els.nativeAudio) return;
  const inPip = isVideoElementInPip(els.nativeVideo);
  const visible = (!document.hidden && !miniMode) || inPip;

  if (!visible || els.nativeAudio.paused || els.nativeAudio.ended) {
    pauseNativeVideo();
    return;
  }

  if (nativeVideoUrl && els.nativeVideo.getAttribute('src') !== nativeVideoUrl) {
    attachNativeVideoIfNeeded();
    return;
  }

  const audioTime = els.nativeAudio.currentTime || 0;
  const videoTime = els.nativeVideo.currentTime || 0;
  const drift = audioTime - videoTime;

  if (els.nativeVideo.readyState >= 1) {
    if (forceSeek || Math.abs(drift) > 0.4) {
      try {
        els.nativeVideo.currentTime = audioTime;
        els.nativeVideo.playbackRate = 1;
      } catch {
        // Ignore seek before ready.
      }
    } else if (Math.abs(drift) > 0.12) {
      els.nativeVideo.playbackRate = drift > 0 ? 1.05 : 0.95;
    } else if (els.nativeVideo.playbackRate !== 1) {
      els.nativeVideo.playbackRate = 1;
    }
  }

  if (els.nativeVideo.paused) {
    const releaseSync = beginNativeVideoSync();
    const playPromise = els.nativeVideo.play();
    if (playPromise && typeof playPromise.finally === 'function') {
      playPromise.catch(() => {}).finally(() => {
        releaseSync(80);
      });
    } else {
      releaseSync(80);
    }
  }
}

function disposeNativeHls() {
  if (nativeHlsLoader) {
    nativeHlsLoader.destroy();
    nativeHlsLoader = null;
  }
}

function clearScPauseReportTimer() {
  if (scPauseReportTimer) {
    clearTimeout(scPauseReportTimer);
    scPauseReportTimer = null;
  }
}

function hasQueuedProvider(provider) {
  return Boolean(room?.queue?.some((entry) => entry?.provider === provider));
}

function parkSoundCloudIframe() {
  if (scLoadTimer) {
    clearTimeout(scLoadTimer);
    scLoadTimer = null;
  }
  clearScPauseReportTimer();
  clearScResumeTimer();
  clearScPostUnlockTimer();
  clearScHydrateTimer();
  scLoadToken += 1;
  if (scWidget && (scPlaying || (scReady && !scEnded))) {
    try {
      scWidget.pause();
    } catch {
      // Ignore errors while parking widget.
    }
  }
  scReady = false;
  scPlaying = false;
  scEnded = false;
  scIsPreview = false;
  scStartPosition = 0;
  scPlaybackConfirmed = false;
  scUserPauseRequested = false;
  scHasRealProgress = false;
  scAwaitingRealProgress = false;
  scPlayStartedAt = 0;
  scLastProgressAt = 0;
  scLastProgressPos = -1;
  scLoadStartedAt = 0;
  scLoadStartedWhileHidden = false;
  scPendingSkipIndex = null;
  scPendingSkipSeek = null;
  scExpectedSoundId = 0;
  currentSoundCloudKey = null;
}

function teardownSoundCloudIframe() {
  clearScPlaylistRefreshTimer();
  parkSoundCloudIframe();
  scWidget = null;
  scWidgetInitialized = false;
  scLoadedPlaylistId = '';
  scPlaylistSounds = null;
  scCurrentPlaylistIndex = -1;
  scPlayedPlaylistIndices.clear();
  els.soundCloudHost.replaceChildren();
}

function parkYouTubeIframe() {
  clearYouTubeTimers();
  if (player) {
    try {
      const st = safePlayerState();
      if (st !== 0 && st !== 2) player.pauseVideo();
    } catch {
      // Ignore errors while parking player.
    }
  }
  ytAwaitingVideoSwitch = false;
  ytPendingStart = null;
  ytIsLive = false;
  if (currentVideoId) ytLastLoadedVideoId = currentVideoId;
  currentVideoId = null;
  setYouTubeParked(true);
}

function teardownYouTubeIframe() {
  clearYouTubeTimers();
  if (player) {
    try {
      player.destroy();
    } catch {
      // Ignore.
    }
  }
  player = null;
  ytPlayerInitialized = false;
  ytAwaitingVideoSwitch = false;
  ytLastLoadedVideoId = '';
  ytPendingStart = null;
  ytIsLive = false;
  lastObservedYtMuted = null;
  currentVideoId = null;
  setYouTubeParked(false);
  els.playerMount.replaceChildren();
}

function teardownLegacyIframes({ preserveSoundCloud = false, preserveYouTube = false } = {}) {
  if (preserveSoundCloud && scWidget && scWidgetInitialized) {
    parkSoundCloudIframe();
  } else {
    teardownSoundCloudIframe();
  }
  if (preserveYouTube && player && ytPlayerInitialized) {
    parkYouTubeIframe();
  } else {
    teardownYouTubeIframe();
  }
}

function getCachedResolvedMedia(item, { audioOnly = false } = {}) {
  const key = mediaKeyFor(item);
  if (!key) return null;
  const cached = nativeResolveCache.get(key);
  if (cached && cached.expiresAt > Date.now()) {
    if (!audioOnly && cached.audioOnly && item?.provider === 'youtube' && cached.data?.ok && !cached.data?.videoUrl) {
      return null;
    }
    return cached.data;
  }
  if (cached) nativeResolveCache.delete(key);
  return null;
}

async function resolveTrackMedia(item, { forceRefresh = false, audioOnly = false } = {}) {
  const params = trackProxyParams(item);
  if (!params) return { ok: false, fallback: 'iframe' };

  const key = mediaKeyFor(item);
  const flightKey = `${key}:${audioOnly ? 1 : 0}`;
  if (!forceRefresh) {
    const cached = getCachedResolvedMedia(item, { audioOnly });
    if (cached) return cached;
    const inFlight = nativeResolveInFlight.get(flightKey)
      || (audioOnly ? nativeResolveInFlight.get(`${key}:0`) : null);
    if (inFlight) return inFlight;
  } else {
    nativeResolveCache.delete(key);
  }

  const refresh = forceRefresh ? '&refresh=1' : '';
  const audioOnlyParam = audioOnly ? '&audioOnly=1' : '';
  const query = `provider=${encodeURIComponent(params.provider)}&id=${encodeURIComponent(params.id)}${refresh}${audioOnlyParam}`;

  const job = (async () => {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 12_000);
      try {
        const response = await fetch(`/api/media/resolve?${query}`, {
          headers: { accept: 'application/json' },
          signal: controller.signal,
        });
        clearTimeout(timer);
        if (!response.ok) {
          if (response.status >= 500 && attempt === 0) {
            await new Promise((resolve) => setTimeout(resolve, 450));
            continue;
          }
          return { ok: false, fallback: 'iframe', reason: `http-${response.status}` };
        }
        const data = await response.json();
        const cacheableIframeOnly = Boolean(
          data
          && !data.ok
          && (data.reason === 'no-transcoding' || data.reason === 'live'),
        );
        if (data?.ok || cacheableIframeOnly) {
          nativeResolveCache.set(key, {
            data,
            audioOnly: Boolean(audioOnly && !data?.videoUrl),
            expiresAt: Date.now() + (data.ok ? 20 : 15) * 60_000,
          });
          while (nativeResolveCache.size > 16) {
            const oldest = nativeResolveCache.keys().next().value;
            if (oldest === undefined) break;
            nativeResolveCache.delete(oldest);
          }
        }
        return data;
      } catch {
        clearTimeout(timer);
        if (attempt === 0) {
          await new Promise((resolve) => setTimeout(resolve, 450));
          continue;
        }
        return { ok: false, fallback: 'iframe', reason: 'network-error' };
      }
    }
    return { ok: false, fallback: 'iframe', reason: 'network-error' };
  })();

  if (!forceRefresh) {
    nativeResolveInFlight.set(flightKey, job);
  }
  try {
    return await job;
  } finally {
    if (nativeResolveInFlight.get(flightKey) === job) {
      nativeResolveInFlight.delete(flightKey);
    }
  }
}

function prunePrefetchedHlsBuffers(keepKey, activeKey = mediaKeyFor(room?.nowPlaying)) {
  for (const [entryKey, cached] of nativeResolveCache) {
    if (entryKey !== keepKey && entryKey !== activeKey && cached?.data?._prefetchedBuffers) {
      cached.data._prefetchedBuffers = null;
    }
  }
}

function prefetchNextTrack() {
  if (TEST_MODE || !room?.queue?.length) return;
  const next = room.queue[0];
  if (!next) return;
  const nextKey = mediaKeyFor(next);
  prunePrefetchedHlsBuffers(nextKey);
  const wantAudioOnly = Boolean(document.hidden || miniMode);
  const cached = getCachedResolvedMedia(next, { audioOnly: wantAudioOnly });

  const warmHlsInitialBytes = (data, manifest) => {
    if (
      !manifest
      || !Array.isArray(manifest.segments)
      || manifest.segments.length === 0
      || data._prefetchingBuffers
      || mediaKeyFor(room?.queue?.[0]) !== nextKey
    ) {
      return;
    }
    const urls = [];
    if (manifest.initUrl) urls.push(manifest.initUrl);
    if (manifest.segments[0]?.url) urls.push(manifest.segments[0].url);
    if (urls.length === 0) return;

    const existing = data._prefetchedBuffers instanceof Map ? data._prefetchedBuffers : null;
    if (existing && urls.every((u) => existing.has(u))) return;

    data._prefetchingBuffers = true;
    const buffers = existing || new Map();
    data._prefetchedBuffers = buffers;
    Promise.all(
      urls.map((url) => {
        if (buffers.has(url)) return Promise.resolve();
        const fetchPromise = (async () => {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 12_000);
          try {
            const resp = await fetch(url, { signal: controller.signal });
            if (!resp.ok) return null;
            const buf = await resp.arrayBuffer();
            if (mediaKeyFor(room?.queue?.[0]) === nextKey || mediaKeyFor(room?.nowPlaying) === nextKey) {
              if (buffers.get(url) === fetchPromise) {
                buffers.set(url, buf);
              }
              return buf;
            }
            if (buffers.get(url) === fetchPromise) buffers.delete(url);
            return null;
          } catch {
            if (buffers.get(url) === fetchPromise) buffers.delete(url);
            return null;
          } finally {
            clearTimeout(timer);
          }
        })();
        buffers.set(url, fetchPromise);
        return fetchPromise;
      }),
    )
      .catch(() => {})
      .finally(() => {
        data._prefetchingBuffers = false;
      });
  };

  const prefetchHlsManifest = (data) => {
    if (
      !data?.ok
      || data.kind !== 'hls'
      || !data.manifestUrl
      || chooseHlsPlaybackStrategy(els.nativeAudio, data) !== 'mse'
    ) {
      return;
    }
    if (data._prefetchedManifest) {
      warmHlsInitialBytes(data, data._prefetchedManifest);
      return;
    }
    if (data._prefetchingManifest) return;
    data._prefetchingManifest = true;
    fetch(data.manifestUrl, { headers: { accept: 'application/json' } })
      .then((resp) => (resp.ok ? resp.json() : null))
      .then((manifest) => {
        if (Array.isArray(manifest?.segments) && manifest.segments.length > 0) {
          data._prefetchedManifest = manifest;
          warmHlsInitialBytes(data, manifest);
        }
      })
      .catch(() => {})
      .finally(() => {
        data._prefetchingManifest = false;
      });
  };
  if (cached) {
    prefetchHlsManifest(cached);
    return;
  }
  resolveTrackMedia(next, { audioOnly: wantAudioOnly })
    .then((data) => prefetchHlsManifest(data))
    .catch(() => {});
}

async function fallbackToLegacyIframe(
  item,
  {
    allowHidden = false,
    resumeAt = null,
    autoplay = false,
    isLive = false,
    initialTarget = 0,
    disableSoundCloudPlaylist = false,
  } = {},
) {
  if (!joined || !room?.nowPlaying || mediaKeyFor(room.nowPlaying) !== mediaKeyFor(item)) return;
  const loadToken = nativeLoadToken;
  const provider = item.provider;
  const keepSc = hasQueuedProvider('soundcloud');
  const keepYt = hasQueuedProvider('youtube');

  const parkHiddenNativeFallback = () => {
    teardownLegacyIframes({ preserveSoundCloud: keepSc, preserveYouTube: keepYt });
    nativeLoading = false;
    pendingNativeRetryOnVisible = true;
    scheduleNativeBackgroundRetry(item, { resumeAt });
    const holdRetry = Boolean(
      (autoplay || room?.playback?.playing)
      && !(isHost() && hostExplicitPause)
      && (isHost() || !guestLocalPause),
    );
    syncMediaSessionMetadata(item);
    syncMediaSessionHandlers();
    syncMediaSessionPlaybackState({ transitioning: holdRetry });
    syncWakeLock({ transitioning: holdRetry });
    updatePlayerChrome();
  };

  if (document.hidden && !allowHidden) {
    parkHiddenNativeFallback();
    return;
  }
  clearNativeRecoveryTimer();
  clearNativeBackgroundRetryTimer();
  clearIframeLockRecoveryTimer();
  clearNativePauseDeferTimer();
  clearNativeAbortRetryTimer();
  disposeNativeHls();
  nativeLoading = false;
  nativeAudioBoundToken = 0;
  nativeAudioBoundItemId = '';
  nativeUsingFallback = true;
  nativeHasVideo = false;
  nativeVideoUrl = '';
  nativeCurrentKey = '';
  fallbackTargetKey = mediaKeyFor(item);
  mediaEngine = null;
  playerReady = false;
  hasStarted = false;

  if (els.nativeAudio) {
    els.nativeAudio.pause();
    els.nativeAudio.removeAttribute('src');
    els.nativeAudio.load();
  }
  if (els.nativeVideo) {
    pauseNativeVideo();
    els.nativeVideo.hidden = true;
    els.nativeVideo.removeAttribute('src');
    els.nativeVideo.load();
  }

  if (provider === 'soundcloud' && !item.embedUrl) {
    teardownLegacyIframes({ preserveSoundCloud: keepSc, preserveYouTube: keepYt });
    // Keep fallbackTargetKey pinned to this item so incoming room state
    // updates do not re-enter loadNativeTrack() and cancel skipGuard.
    handlePlaybackError(t('soundcloudPlayFailed'), { provider: 'soundcloud' });
    return;
  }

  // Reuse an already-initialized iframe for the same provider so Chromium
  // keeps has_played_media_before = true on the RenderFrame and does not
  // defer the next track's media load until the tab is focused again.
  const canReuseSc = provider === 'soundcloud'
    && Boolean(scWidget)
    && scWidgetInitialized
    && typeof scWidget.load === 'function'
    && Boolean(els.soundCloudHost?.querySelector('iframe'));
  if (canReuseSc) {
    if (player && ytPlayerInitialized) {
      if (keepYt) parkYouTubeIframe();
      else teardownYouTubeIframe();
    }
    fallbackTargetKey = '';
    try {
      reuseSoundCloudPlayer(scWidget, item, {
        resumeAt,
        autoplay,
        initialTarget,
        disablePlaylist: disableSoundCloudPlaylist,
      });
    } catch {
      teardownSoundCloudIframe();
      try {
        createSoundCloudPlayer(item, {
          resumeAt,
          autoplay,
          initialTarget,
          disablePlaylist: disableSoundCloudPlaylist,
        });
      } catch {
        toast(t('playerStartFailed'), { error: true });
      }
    }
    return;
  }

  const canReuseYt = provider === 'youtube'
    && Boolean(player)
    && ytPlayerInitialized
    && typeof player.loadVideoById === 'function'
    && Boolean(els.playerMount?.querySelector('iframe'));
  if (canReuseYt) {
    if (scWidget && scWidgetInitialized) {
      if (keepSc) parkSoundCloudIframe();
      else teardownSoundCloudIframe();
    }
    fallbackTargetKey = '';
    try {
      reuseYouTubePlayer(item, { resumeAt, autoplay, isLive });
    } catch {
      teardownYouTubeIframe();
      try {
        createYouTubePlayer({ resumeAt, autoplay, isLive });
      } catch {
        toast(t('playerStartFailed'), { error: true });
      }
    }
    return;
  }

  teardownLegacyIframes({
    preserveSoundCloud: provider !== 'soundcloud' && keepSc,
    preserveYouTube: provider !== 'youtube' && keepYt,
  });

  const myEnsureToken = ++ensurePlayerToken;
  ensuringPlayer = true;
  try {
    if (provider === 'soundcloud') await loadSoundCloudApi();
    else await loadYouTubeApi();
  } catch {
    if (myEnsureToken === ensurePlayerToken) {
      ensuringPlayer = false;
      fallbackTargetKey = '';
    }
    toast(
      provider === 'soundcloud' ? t('soundcloudLoadFailed') : t('youtubeLoadFailed'),
      { error: true },
    );
    return;
  }
  if (myEnsureToken !== ensurePlayerToken || loadToken !== nativeLoadToken) return;
  ensuringPlayer = false;
  fallbackTargetKey = '';

  if (!joined || !room?.nowPlaying || mediaKeyFor(room.nowPlaying) !== mediaKeyFor(item)) return;
  if (document.hidden && !allowHidden) {
    parkHiddenNativeFallback();
    return;
  }
  try {
    if (provider === 'soundcloud') {
      createSoundCloudPlayer(item, {
        resumeAt,
        autoplay,
        initialTarget,
        disablePlaylist: disableSoundCloudPlaylist,
      });
    } else {
      createYouTubePlayer({ resumeAt, autoplay, isLive });
    }
  } catch {
    toast(t('playerStartFailed'), { error: true });
  }
}

function scheduleNativeBackgroundRetry(item, { resumeAt = null } = {}) {
  clearNativeBackgroundRetryTimer();
  if (!item || !joined || !document.hidden || mediaKeyFor(room?.nowPlaying) !== mediaKeyFor(item)) return;
  const delays = [6000, 15_000, 30_000, 60_000];
  const delay = delays[Math.min(nativeBackgroundRetryStep, delays.length - 1)];
  nativeBackgroundRetryStep += 1;
  const key = mediaKeyFor(item);
  const targetToken = nativeLoadToken;
  nativeBackgroundRetryTimer = setTimeout(() => {
    nativeBackgroundRetryTimer = null;
    if (targetToken !== nativeLoadToken || !joined || mediaKeyFor(room?.nowPlaying) !== key) return;
    if (!document.hidden) return;
    const targetResume = resumeAt !== null && resumeAt !== undefined && Number.isFinite(resumeAt)
      ? Math.max(0, resumeAt)
      : (isHost() ? Math.max(mediaTime(), nativeLastGoodTime) : null);
    loadNativeTrack(item, {
      resumeAt: targetResume,
      forceRefresh: true,
      preserveRecovery: true,
    });
  }, delay);
}

function scheduleNativeRecovery(item, { resumeAt = null, reason = 'media-error', trackPosition = null } = {}) {
  if (!item || !joined || mediaKeyFor(room?.nowPlaying) !== mediaKeyFor(item)) return;
  if (nativeRecoveryTimer) return;

  const key = mediaKeyFor(item);
  const maxRetries = 2;
  const resolvedResume = resumeAt !== null && resumeAt !== undefined && Number.isFinite(resumeAt)
    ? Math.max(0, resumeAt)
    : (isHost() ? Math.max(mediaTime(), nativeLastGoodTime) : null);

  if (nativeRecoveryCount >= maxRetries) {
    if (document.hidden) {
      // Never fall back to a throttled background iframe or skip the song
      // while the phone is locked; keep periodic background retries running
      // and recover immediately when returning to foreground or tapping Play.
      pendingNativeRetryOnVisible = true;
      scheduleNativeBackgroundRetry(item, { resumeAt: resolvedResume });
      const holdRetry = Boolean(
        room?.playback?.playing
        && !(isHost() && hostExplicitPause)
        && (isHost() || !guestLocalPause),
      );
      syncMediaSessionMetadata(item);
      syncMediaSessionHandlers();
      syncMediaSessionPlaybackState({ transitioning: holdRetry });
      syncWakeLock({ transitioning: holdRetry });
      updatePlayerChrome();
      return;
    }
    nativeResolveCache.delete(key);
    fallbackToLegacyIframe(item, { resumeAt: resolvedResume, autoplay: Boolean(room?.playback?.playing) });
    return;
  }

  const attempt = nativeRecoveryCount;
  nativeRecoveryCount += 1;
  if (trackPosition !== null && Number.isFinite(trackPosition)) {
    nativeLastRecoveryPosition = trackPosition;
  }
  nativeStableSince = 0;
  nativeResolveCache.delete(key);

  const delay = reason === 'premature-ended' ? (attempt === 0 ? 250 : 900) : (attempt === 0 ? 700 : 1800);
  const targetToken = nativeLoadToken;
  nativeRecoveryTimer = setTimeout(() => {
    nativeRecoveryTimer = null;
    if (targetToken !== nativeLoadToken || !joined || mediaKeyFor(room?.nowPlaying) !== key) return;
    loadNativeTrack(item, {
      resumeAt: resolvedResume,
      forceRefresh: true,
      preserveRecovery: true,
    });
  }, delay);
  if (document.hidden) {
    const holdRetry = Boolean(
      room?.playback?.playing
      && !(isHost() && hostExplicitPause)
      && (isHost() || !guestLocalPause),
    );
    syncMediaSessionPlaybackState({ transitioning: holdRetry });
    syncWakeLock({ transitioning: holdRetry });
  }
}

async function loadNativeTrack(
  item,
  {
    resumeAt = null,
    forceRefresh = false,
    preserveRecovery = false,
    forceRebuildIframe = false,
    disableSoundCloudPlaylist = false,
  } = {},
) {
  if (TEST_MODE || !item || !els.nativeAudio) return;

  clearNativeRecoveryTimer();
  clearNativeBackgroundRetryTimer();
  clearIframeLockRecoveryTimer();
  clearNativePauseDeferTimer();
  clearNativeAbortRetryTimer();
  clearPipPauseTimer();
  const previousKey = currentMediaKey();
  const token = ++nativeLoadToken;
  ensurePlayerToken += 1;
  ensuringPlayer = false;
  nativeAudioBoundToken = 0;
  nativeAudioBoundItemId = '';
  const key = mediaKeyFor(item);
  const host = isHost();
  const shouldPlay = Boolean(room?.playback?.playing || (resumeAfterTakeover && host));
  if (resumeAfterTakeover && host) resumeAfterTakeover = false;

  // Reset per-track guest local pause whenever advancing to a different track.
  if (!preserveRecovery && previousKey && previousKey !== key) {
    guestLocalPause = false;
  }

  // Keep initialized iframes alive across resolve and mixed-queue transitions
  // when this track or an upcoming queued track uses that provider so Chromium
  // retains has_played_media_before = true on the RenderFrame.
  const hasWarmSc = Boolean(scWidget)
    && scWidgetInitialized
    && typeof scWidget.load === 'function'
    && Boolean(els.soundCloudHost?.querySelector('iframe'));
  const hasWarmYt = Boolean(player)
    && ytPlayerInitialized
    && typeof player.loadVideoById === 'function'
    && Boolean(els.playerMount?.querySelector('iframe'));
  const keepScAcrossResolve = hasWarmSc && !(forceRebuildIframe && item.provider === 'soundcloud') && (
    ((!forceRefresh || preserveRecovery || document.hidden) && item.provider === 'soundcloud' && Boolean(item.embedUrl))
    || hasQueuedProvider('soundcloud')
  );
  const keepYtAcrossResolve = hasWarmYt && !(forceRebuildIframe && item.provider === 'youtube') && (
    ((!forceRefresh || preserveRecovery || document.hidden) && item.provider === 'youtube')
    || hasQueuedProvider('youtube')
  );
  const reusableScWidget = keepScAcrossResolve && item.provider === 'soundcloud' ? scWidget : null;
  const reusableYtPlayer = keepYtAcrossResolve && item.provider === 'youtube' ? player : null;

  teardownLegacyIframes({
    preserveSoundCloud: keepScAcrossResolve,
    preserveYouTube: keepYtAcrossResolve,
  });
  disposeNativeHls();

  mediaEngine = 'native';
  mediaProvider = item.provider;
  nativeCurrentKey = key;
  fallbackTargetKey = '';
  nativeUsingFallback = false;
  nativeLoading = Boolean(shouldPlay || room?.playback?.playing);
  nativeDurationHint = 0;
  nativeHasVideo = false;
  nativeVideoUrl = '';
  nativePendingSeek = null;
  nativeLastProgressAt = Date.now();
  nativeLastProgressTime = -1;
  playerReady = false;
  hasStarted = false;
  hostExplicitPause = false;
  hostInterruptedPause = false;
  clearOptimisticPlay();
  clearEndedRetryTimer();
  skipGuard = '';
  pendingEndedItemId = '';
  endedRetryItemId = '';
  endedRetryCount = 0;
  pendingNativeRetryOnVisible = false;
  pendingNativePlayOnVisible = false;
  pendingIframeReloadOnVisible = false;
  lastMuted = null;
  lastPlayState = null;
  pillMode = null;
  stuckSince = 0;
  ytHiddenResumeEpoch = 0;
  ytUnlockResumeEpoch = 0;
  scHiddenResumeEpoch = 0;
  scUnlockResumeEpoch = 0;

  if (!preserveRecovery) {
    nativeLastGoodTime = 0;
    nativeRecoveryCount = 0;
    nativeLastRecoveryPosition = null;
    nativeStableSince = 0;
    nativeBackgroundRetryStep = 0;
    if (!previousKey || previousKey !== key) {
      scStallRecoveryCount = 0;
      scHiddenStallNudgeEpoch = 0;
    }
  }

  // Capture initial target position BEFORE async resolve so slow resolves on
  // a brand-new track never cause the host to skip the song intro.
  const initialTarget = targetPosition();

  // Check the prefetch cache synchronously first so locked-screen and
  // background-tab transitions swap tracks without an async silence gap.
  const wantAudioOnly = Boolean(document.hidden || miniMode);
  const cachedResolved = !forceRefresh ? getCachedResolvedMedia(item, { audioOnly: wantAudioOnly }) : null;

  // Pause the previous audio immediately if we have to wait on the network so
  // its audio or ended event cannot bleed across a track switch.
  if (!cachedResolved && !els.nativeAudio.paused) {
    els.nativeAudio.pause();
  }

  if (els.nativeVideo && !isVideoElementInPip(els.nativeVideo)) {
    pauseNativeVideo();
    els.nativeVideo.hidden = true;
    els.nativeVideo.removeAttribute('src');
    els.nativeVideo.load();
  }

  els.playerFrame.classList.toggle('is-guest', !host);
  if (!isVideoElementInPip(els.nativeVideo) && !(reusableYtPlayer && cachedResolved && !cachedResolved.ok)) {
    showAudioStage(item, { preserveSoundCloudHost: keepScAcrossResolve });
  }
  updateMiniPlayer();

  const resolved = cachedResolved || await resolveTrackMedia(item, {
    forceRefresh,
    audioOnly: wantAudioOnly,
  });
  if (token !== nativeLoadToken || !joined || mediaKeyFor(room?.nowPlaying) !== key) {
    if (token === nativeLoadToken) nativeLoading = false;
    return;
  }

  const hasExplicitResume = resumeAt !== null && resumeAt !== undefined && Number.isFinite(resumeAt) && resumeAt >= 0;

  if (!resolved?.ok) {
    const allowHiddenIframe = shouldFallbackToIframeWhileHidden({
      provider: item.provider,
      reason: resolved?.reason || '',
      hasEmbedUrl: Boolean(item.embedUrl),
    });
    if (document.hidden && !allowHiddenIframe) {
      // Transient proxy/network failure while hidden: retry with backoff
      // instead of immediately giving up with 0 retries.
      scheduleNativeRecovery(item, {
        resumeAt: hasExplicitResume ? resumeAt : (host ? nativeLastGoodTime : null),
        reason: 'resolve-error',
      });
      nativeLoading = false;
      const holdRetry = Boolean(
        (shouldPlay || room?.playback?.playing)
        && !(host && hostExplicitPause)
        && (host || !guestLocalPause),
      );
      syncMediaSessionMetadata(item);
      syncMediaSessionHandlers();
      syncMediaSessionPlaybackState({ transitioning: holdRetry });
      syncWakeLock({ transitioning: holdRetry });
      updatePlayerChrome();
      return;
    }
    await fallbackToLegacyIframe(item, {
      allowHidden: allowHiddenIframe,
      resumeAt: hasExplicitResume ? resumeAt : null,
      autoplay: shouldPlay,
      isLive: resolved?.reason === 'live',
      initialTarget,
      disableSoundCloudPlaylist,
    });
    return;
  }

  // Native playback succeeded; park warm iframes only if upcoming queue tracks
  // still use that provider, otherwise tear them down cleanly.
  if (hasWarmSc || hasWarmYt) {
    teardownLegacyIframes({
      preserveSoundCloud: hasQueuedProvider('soundcloud'),
      preserveYouTube: hasQueuedProvider('youtube'),
    });
  }

  nativeDurationHint = Number(resolved.duration) || 0;
  const start = computeTrackStartPosition({
    hasExplicitResume,
    resumeAt,
    isHost: host,
    initialTarget,
    currentTarget: targetPosition(),
  });
  nativePendingSeek = start > 0.75 ? start : null;
  suppressSyncUntil = Date.now() + 1800;

  // Attempt audible playback whenever the user has not explicitly muted.
  // If the browser blocks unmuted autoplay on a visible tab, attemptNativePlay()
  // catches NotAllowedError and falls back to autoMuted = true.
  autoMuted = false;
  els.nativeAudio.volume = mediaVolume;
  els.nativeAudio.muted = userExplicitMute || mediaVolume <= 0;

  // Configure companion muted video layer; defer fetching video bytes while
  // the phone is locked or in mini-mode so background audio stays undisturbed.
  if (resolved.videoUrl && els.nativeVideo) {
    nativeHasVideo = true;
    nativeVideoUrl = resolved.videoUrl;
    if ((!document.hidden && !miniMode) || isVideoElementInPip(els.nativeVideo)) {
      attachNativeVideoIfNeeded(token);
    } else {
      els.nativeVideo.hidden = true;
      showAudioStage(item);
    }
  } else {
    nativeHasVideo = false;
    nativeVideoUrl = '';
    if (els.nativeVideo) {
      if (isVideoElementInPip(els.nativeVideo)) {
        pipExitingUntil = Date.now() + 500;
        clearPipPauseTimer();
        exitPip();
      }
      pauseNativeVideo();
      els.nativeVideo.hidden = true;
      els.nativeVideo.removeAttribute('src');
      els.nativeVideo.load();
    }
    showAudioStage(item);
  }

  const activateNativePlayback = () => {
    if (token !== nativeLoadToken || !isNativeMedia()) return;
    nativeLoading = false;
    playerReady = true;
    nativeLastProgressAt = Date.now();
    els.playerPlaceholder.classList.add('is-hidden');
    if (nativePendingSeek !== null && els.nativeAudio.readyState >= 1) {
      try {
        els.nativeAudio.currentTime = clampNativeSeek(nativePendingSeek, els.nativeAudio.duration);
        nativePendingSeek = null;
      } catch {
        // Seek will apply on loadedmetadata.
      }
    }
    const guestPaused = !isHost() && guestLocalPause;
    const hostPaused = isHost() && hostExplicitPause;
    if ((shouldPlay || room?.playback?.playing) && !guestPaused && !hostPaused) {
      attemptNativePlay();
    } else {
      els.nativeAudio.pause();
    }
    syncMediaSessionMetadata(item);
    syncMediaSessionHandlers();
    syncMediaSessionPosition(true);
    syncAudioKeepalive();
    syncPipVideoState();
    renderNow();
    updatePlayerChrome();
    updateProgress();
    prefetchNextTrack();
  };

  const withFreshCacheBust = (url) => {
    if (!url || !forceRefresh) return url;
    if (els.nativeAudio.getAttribute('src') !== url) return url;
    const sep = url.includes('?') ? '&' : '?';
    return `${url}${sep}r=${token}`;
  };

  const parkOrFallbackUnplayable = async () => {
    nativeLoading = false;
    if (document.hidden) {
      pendingNativeRetryOnVisible = true;
      scheduleNativeBackgroundRetry(item, { resumeAt: hasExplicitResume ? resumeAt : null });
      const holdRetry = Boolean(
        (shouldPlay || room?.playback?.playing)
        && !(host && hostExplicitPause)
        && (host || !guestLocalPause),
      );
      syncMediaSessionMetadata(item);
      syncMediaSessionHandlers();
      syncMediaSessionPlaybackState({ transitioning: holdRetry });
      syncWakeLock({ transitioning: holdRetry });
      updatePlayerChrome();
      return;
    }
    await fallbackToLegacyIframe(item, {
      resumeAt: hasExplicitResume ? resumeAt : null,
      autoplay: shouldPlay,
      initialTarget,
      disableSoundCloudPlaylist,
    });
  };

  if (resolved.kind === 'progressive' && resolved.audioUrl) {
    // Reject progressive codecs the current browser cannot decode (e.g. WebM Opus on iOS Safari).
    if (!canPlayProgressiveMime(els.nativeAudio, resolved.mimeType)) {
      await parkOrFallbackUnplayable();
      return;
    }
    nativeAudioBoundToken = token;
    nativeAudioBoundItemId = item.id || '';
    els.nativeAudio.src = withFreshCacheBust(resolved.audioUrl);
    els.nativeAudio.load();
    activateNativePlayback();
  } else if (resolved.kind === 'hls') {
    const hlsStrategy = chooseHlsPlaybackStrategy(els.nativeAudio, resolved);
    if (hlsStrategy === 'mse') {
      const prefetchedManifest = !forceRefresh ? resolved._prefetchedManifest || null : null;
      const prefetchedBuffers = !forceRefresh ? resolved._prefetchedBuffers || null : null;
      if (!prefetchedManifest && !els.nativeAudio.paused) els.nativeAudio.pause();
      nativeAudioBoundToken = token;
      nativeAudioBoundItemId = item.id || '';
      nativeHlsLoader = createHlsAudioLoader(els.nativeAudio, resolved.manifestUrl, {
        startTime: start,
        prefetchedManifest,
        prefetchedBuffers,
        onSourceAttached: () => {
          if (token !== nativeLoadToken || !isNativeMedia()) return;
          const guestPaused = !isHost() && guestLocalPause;
          const hostPaused = isHost() && hostExplicitPause;
          if ((shouldPlay || room?.playback?.playing) && !guestPaused && !hostPaused) {
            attemptNativePlay();
          }
        },
        onReady: (dur) => {
          if (token !== nativeLoadToken) return;
          if (dur > 0) nativeDurationHint = dur;
          activateNativePlayback();
        },
        onError: () => {
          if (token !== nativeLoadToken) return;
          nativeLoading = false;
          scheduleNativeRecovery(item, {
            resumeAt: isHost() ? Math.max(mediaTime(), nativeLastGoodTime) : null,
            reason: 'hls-error',
          });
        },
      });
    } else if (hlsStrategy === 'native') {
      nativeAudioBoundToken = token;
      nativeAudioBoundItemId = item.id || '';
      els.nativeAudio.src = withFreshCacheBust(resolved.hlsUrl);
      els.nativeAudio.load();
      activateNativePlayback();
    } else if (hlsStrategy === 'progressive') {
      nativeAudioBoundToken = token;
      nativeAudioBoundItemId = item.id || '';
      els.nativeAudio.src = withFreshCacheBust(resolved.audioUrl);
      els.nativeAudio.load();
      activateNativePlayback();
    } else {
      await parkOrFallbackUnplayable();
      return;
    }
  } else {
    await parkOrFallbackUnplayable();
    return;
  }
}

function bindNativeMediaEvents() {
  if (!els.nativeAudio) return;

  els.nativeAudio.addEventListener('loadedmetadata', () => {
    if (!isActiveNativeAudio()) return;
    if (nativePendingSeek !== null) {
      try {
        els.nativeAudio.currentTime = clampNativeSeek(nativePendingSeek, els.nativeAudio.duration);
      } catch {
        // Ignore seek errors on streaming media.
      }
      nativePendingSeek = null;
      if (isHost() && mediaPlaying()) reportPlayback(true);
    }
    syncNativeVideo(true);
    updateProgress();
    syncMediaSessionPosition(true);
  });

  els.nativeAudio.addEventListener('play', () => {
    if (!isActiveNativeAudio()) return;
    if (els.nativeAudio.readyState >= 2 || els.nativeAudio.currentTime > 0) {
      hasStarted = true;
    }
    clearNativePauseDeferTimer();
    stuckSince = 0;
    hostExplicitPause = false;
    hostInterruptedPause = false;
    pendingNativePlayOnVisible = false;
    nativeLastProgressAt = Date.now();
    clearOptimisticPlay();
    guestLocalPause = false;
    syncNativeVideo(true);
    syncPipVideoState();
    if (isHost() && nativePendingSeek === null) reportPlayback(true);
    syncMediaSessionPlaybackState();
    updatePlayerChrome();
    updateProgress();
    syncWakeLock();
    audioKeepalive.onPlaybackResumed();
  });

  els.nativeAudio.addEventListener('playing', () => {
    if (!isActiveNativeAudio()) return;
    clearNativePauseDeferTimer();
    hasStarted = true;
    stuckSince = 0;
    hostExplicitPause = false;
    hostInterruptedPause = false;
    pendingNativePlayOnVisible = false;
    nativeLastProgressAt = Date.now();
    clearOptimisticPlay();
    syncNativeVideo(false);
    syncMediaSessionPlaybackState();
    updatePlayerChrome();
    syncWakeLock();
    audioKeepalive.onPlaybackResumed();
  });

  els.nativeAudio.addEventListener('canplay', () => {
    if (!isActiveNativeAudio()) return;
    nativeLastProgressAt = Date.now();
  });

  els.nativeAudio.addEventListener('progress', () => {
    if (!isActiveNativeAudio()) return;
    nativeLastProgressAt = Date.now();
  });

  els.nativeAudio.addEventListener('pause', () => {
    if (!isActiveNativeAudio()) return;
    pauseNativeVideo();
    syncPipVideoState();
    const pausedItemId = room?.nowPlaying?.id || '';
    const myToken = nativeLoadToken;
    if (isHost() && hasStarted && !els.nativeAudio.ended) {
      if (hostExplicitPause) {
        clearNativePauseDeferTimer();
        reportPlayback(false, { explicit: true });
      } else if (
        document.hidden
        || isRecentlyHidden()
        || Date.now() < pipExitingUntil
        || nativeRecoveryTimer
        || pendingNativeRetryOnVisible
      ) {
        // Non-user OS/lock-screen/PiP interruption: do not pause all guests or
        // overwrite room.playback.playing; attempt a gentle resume and mark for
        // foreground recovery if the OS still holds audio focus.
        hostInterruptedPause = true;
        pendingNativePlayOnVisible = true;
        clearNativePauseDeferTimer();
        nativePauseDeferTimer = setTimeout(() => {
          nativePauseDeferTimer = null;
          if (
            myToken !== nativeLoadToken
            || !isActiveNativeAudio()
            || !isHost()
            || hostExplicitPause
            || !room?.playback?.playing
            || !els.nativeAudio?.paused
            || els.nativeAudio?.ended
          ) {
            return;
          }
          attemptNativePlay();
        }, 250);
      } else {
        // Visible non-explicit pause: defer briefly so transient PiP dismiss or
        // media handoff never pauses the room, while real OS pauses still sync.
        clearNativePauseDeferTimer();
        nativePauseDeferTimer = setTimeout(() => {
          nativePauseDeferTimer = null;
          if (
            myToken !== nativeLoadToken
            || !isActiveNativeAudio()
            || !isHost()
            || !els.nativeAudio?.paused
            || els.nativeAudio?.ended
            || room?.nowPlaying?.id !== pausedItemId
            || Date.now() < pipExitingUntil
            || document.hidden
            || isRecentlyHidden()
          ) {
            return;
          }
          reportPlayback(false);
        }, 300);
      }
    } else if (
      !isHost()
      && hasStarted
      && !els.nativeAudio.ended
      && room?.playback?.playing
      && !els.nativeAudio.muted
      && !document.hidden
      && !isRecentlyHidden()
      && Date.now() >= pipExitingUntil
    ) {
      // Respect explicit visible OS/headphone pause on guests instead of reclaiming audio focus.
      guestLocalPause = true;
    }
    syncMediaSessionPlaybackState();
    updatePlayerChrome();
    updateProgress();
    syncWakeLock();
  });

  els.nativeAudio.addEventListener('ended', () => {
    if (!isActiveNativeAudio() || !playerReady || !room?.nowPlaying) return;
    clearNativePauseDeferTimer();
    const current = mediaTime();
    const duration = els.nativeAudio.duration;
    const premature = isPrematureTrackEnd({
      currentTime: current,
      duration,
      durationHint: nativeDurationHint,
      hasStarted,
      hidden: document.hidden,
    });
    if (premature && shouldRecoverNativeEnd({
      premature,
      recoveryCount: nativeRecoveryCount,
      maxRecoveries: 2,
      currentTime: current,
      duration,
      lastRecoveryPosition: nativeLastRecoveryPosition,
      hidden: document.hidden,
    })) {
      scheduleNativeRecovery(room.nowPlaying, {
        resumeAt: isHost() ? Math.max(current, nativeLastGoodTime) : null,
        reason: 'premature-ended',
        trackPosition: current,
      });
      return;
    }
    const hasNextTrack = Boolean((room?.queue?.length || 0) > 0);
    clearOptimisticPlay();
    pauseNativeVideo();
    syncPipVideoState();
    // Keep the top-frame keepalive bridge and MediaSession playbackState alive
    // before advancing so Android Chrome never hits its 500ms FGS cliff and
    // iOS AVAudioSession does not suspend between songs.
    syncMediaSessionPlaybackState({ transitioning: hasNextTrack });
    syncWakeLock({ transitioning: hasNextTrack, trackEnded: true });
    if (isHost()) handleEnded();
    updatePlayerChrome();
    updateProgress();
  });

  els.nativeAudio.addEventListener('timeupdate', () => {
    if (!isActiveNativeAudio()) return;
    const current = els.nativeAudio.currentTime;
    if (!els.nativeAudio.paused && !els.nativeAudio.ended && Number.isFinite(current) && current > 0) {
      hasStarted = true;
      nativeLastGoodTime = current;
      if (Math.abs(current - nativeLastProgressTime) >= 0.05) {
        nativeLastProgressTime = current;
        nativeLastProgressAt = Date.now();
      }
      if (nativeRecoveryCount > 0) {
        if (!nativeStableSince) nativeStableSince = Date.now();
        else if (Date.now() - nativeStableSince >= 15_000) {
          nativeRecoveryCount = 0;
          nativeLastRecoveryPosition = null;
          nativeStableSince = 0;
          nativeBackgroundRetryStep = 0;
        }
      }
      const dur = mediaDuration();
      if (dur > 0 && dur - current < 60) {
        prefetchNextTrack();
      }
    }
    syncNativeVideo(false);
    syncMediaSessionPosition(false);
  });

  els.nativeAudio.addEventListener('error', () => {
    if (!isActiveNativeAudio() || nativeUsingFallback || !room?.nowPlaying) return;
    if (!els.nativeAudio.getAttribute('src')) return;
    const item = room.nowPlaying;
    scheduleNativeRecovery(item, {
      resumeAt: isHost() ? Math.max(mediaTime(), nativeLastGoodTime) : null,
      reason: 'media-error',
    });
  });

  if (els.nativeVideo) {
    els.nativeVideo.addEventListener('error', () => {
      if (!isNativeMedia() || !nativeHasVideo || !room?.nowPlaying) return;
      if (!els.nativeVideo.getAttribute('src')) return;
      nativeHasVideo = false;
      if (isVideoElementInPip(els.nativeVideo)) {
        pipExitingUntil = Date.now() + 500;
        clearPipPauseTimer();
        exitPip();
      }
      pauseNativeVideo();
      els.nativeVideo.hidden = true;
      showAudioStage(room.nowPlaying);
    });
  }

  // Forward OS Picture-in-Picture play/pause button taps back to audio & room state.
  const bindPipTransport = (videoEl) => {
    if (!videoEl) return;
    videoEl.addEventListener('play', () => {
      clearPipPauseTimer();
      if (isNativeVideoSyncing() || !isVideoElementInPip(videoEl)) return;
      if (!mediaPlaying()) {
        markUserGesture({ retryWakeLock: false, primeAudio: false });
        if (isHost()) {
          unmuteIfAutoMuted();
          beginOptimisticPlay(2500);
          mediaPlay();
          reportPlayback(true, { explicit: true });
        } else {
          guestLocalPause = false;
          unmuteIfAutoMuted();
          if (room?.playback?.playing) {
            const target = targetPosition();
            if (Math.abs(mediaTime() - target) > 1.5) mediaSeek(target);
            mediaPlay();
          }
        }
        syncWakeLock();
      }
    });
    videoEl.addEventListener('pause', () => {
      if (isNativeVideoSyncing() || !isVideoElementInPip(videoEl)) return;
      if (document.hidden || Date.now() < pipExitingUntil) return;
      // Closing PiP or locking the phone emits pause right before
      // leavepictureinpicture / visibilitychange. Defer briefly and cancel if
      // PiP exits or the page hides so dismissing PiP never pauses the room.
      clearPipPauseTimer();
      pipPauseTimer = setTimeout(() => {
        pipPauseTimer = null;
        if (
          isNativeVideoSyncing()
          || !isVideoElementInPip(videoEl)
          || !videoEl.paused
          || document.hidden
          || Date.now() < pipExitingUntil
        ) {
          return;
        }
        if (mediaPlaying()) {
          if (isHost()) {
            if (isSoundCloudMedia()) scUserPauseRequested = true;
            clearOptimisticPlay();
            clearYtPostUnlockTimer();
            clearScResumeTimer();
            clearScPostUnlockTimer();
            hostExplicitPause = true;
            mediaPause();
            reportPlayback(false, { explicit: true });
          } else {
            clearYtPostUnlockTimer();
            clearScResumeTimer();
            clearScPostUnlockTimer();
            guestLocalPause = true;
            mediaPause();
          }
          syncWakeLock();
        }
      }, 180);
    });
    videoEl.addEventListener('enterpictureinpicture', onPipStateChanged);
    videoEl.addEventListener('leavepictureinpicture', onPipStateChanged);
    videoEl.addEventListener('webkitpresentationmodechanged', onPipStateChanged);
  };

  bindPipTransport(els.nativeVideo);
  bindPipTransport(els.pipVideo);
}

/* ------------------------------------------------------------------ */
/* Media Session API (phone lock screen & OS media controls)           */
/* ------------------------------------------------------------------ */

function buildMediaSessionArtwork(item) {
  const artwork = [];
  if (item.provider === 'youtube' && item.sourceId) {
    const id = encodeURIComponent(item.sourceId);
    artwork.push(
      { src: `https://i.ytimg.com/vi/${id}/mqdefault.jpg`, sizes: '320x180', type: 'image/jpeg' },
      { src: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`, sizes: '480x360', type: 'image/jpeg' },
    );
  } else if (item.thumbnail) {
    artwork.push({ src: item.thumbnail, sizes: '500x500', type: 'image/jpeg' });
  }
  return artwork;
}

function syncMediaSessionMetadata(item) {
  if (!('mediaSession' in navigator) || typeof window.MediaMetadata !== 'function') return;
  if (!item) {
    try {
      navigator.mediaSession.metadata = null;
      navigator.mediaSession.playbackState = 'none';
    } catch {
      // Ignore browsers that reject null metadata.
    }
    return;
  }
  try {
    navigator.mediaSession.metadata = new window.MediaMetadata({
      title: item.title || (item.provider === 'soundcloud' ? t('soundCloudTrack') : t('youtubeVideo')),
      artist: item.author || (item.provider === 'soundcloud' ? t('soundCloud') : t('youtube')),
      album: room?.name || t('brand'),
      artwork: buildMediaSessionArtwork(item),
    });
  } catch {
    // Ignore unsupported MediaMetadata fields.
  }
}

function syncMediaSessionPlaybackState({ transitioning = false } = {}) {
  if (!('mediaSession' in navigator)) return;
  try {
    if (!room?.nowPlaying) {
      navigator.mediaSession.playbackState = 'none';
    } else if (transitioning || isKeepaliveTransitionActive()) {
      navigator.mediaSession.playbackState = 'playing';
    } else {
      navigator.mediaSession.playbackState = mediaPlaying() ? 'playing' : 'paused';
    }
  } catch {
    // Ignore.
  }
}

function syncMediaSessionPosition(force = false) {
  if (!('mediaSession' in navigator) || typeof navigator.mediaSession.setPositionState !== 'function') return;
  const now = Date.now();
  if (!force && now - lastPositionStateAt < 1000) return;
  lastPositionStateAt = now;

  const duration = mediaDuration();
  if (!Number.isFinite(duration) || duration <= 0) return;
  const position = Math.max(0, Math.min(duration, mediaTime()));
  try {
    navigator.mediaSession.setPositionState({
      duration,
      playbackRate: 1,
      position,
    });
  } catch {
    // Ignore transient range mismatches.
  }
}

function setSessionAction(action, handler) {
  try {
    navigator.mediaSession.setActionHandler(action, handler);
  } catch {
    // Action not supported on this browser.
  }
}

function syncMediaSessionHandlers() {
  if (!('mediaSession' in navigator)) return;
  const host = isHost();

  setSessionAction('play', () => {
    if (!room?.nowPlaying) return;
    markUserGesture({ retryWakeLock: false, primeAudio: false });
    if (pendingNativeRetryOnVisible) {
      pendingNativeRetryOnVisible = false;
      clearNativeBackgroundRetryTimer();
      nativeRecoveryCount = 0;
      nativeBackgroundRetryStep = 0;
      loadNativeTrack(room.nowPlaying, {
        resumeAt: host ? nativeLastGoodTime : null,
        forceRefresh: true,
      });
      return;
    }
    if (pendingIframeReloadOnVisible) {
      pendingIframeReloadOnVisible = false;
      nativeRecoveryCount = 0;
      loadNativeTrack(room.nowPlaying, {
        resumeAt: host ? Math.max(mediaTime(), nativeLastGoodTime) : null,
        forceRefresh: false,
        forceRebuildIframe: !document.hidden,
      });
      return;
    }
    if (!playerReady) return;
    if (host) {
      unmuteIfAutoMuted();
      beginOptimisticPlay(2500);
      mediaPlay();
      reportPlayback(true, { explicit: true });
    } else {
      guestLocalPause = false;
      unmuteIfAutoMuted();
      const target = targetPosition();
      if (Math.abs(mediaTime() - target) > 1.5) mediaSeek(target);
      mediaPlay();
    }
    updatePlayerChrome();
    syncWakeLock({ fromGesture: true });
  });

  setSessionAction('pause', () => {
    if (!room?.nowPlaying) return;
    if (host) {
      if (isSoundCloudMedia()) scUserPauseRequested = true;
      clearOptimisticPlay();
      clearYtPostUnlockTimer();
      clearScResumeTimer();
      clearScPostUnlockTimer();
      hostExplicitPause = true;
      hostInterruptedPause = false;
      mediaPause();
      if (playerReady) {
        reportPlayback(false, { explicit: true });
      } else if (joined && room?.nowPlaying?.id) {
        socket.emit('playback:update', {
          playing: false,
          position: targetPosition(),
          itemId: room.nowPlaying.id,
          explicit: true,
        });
      }
    } else {
      clearYtPostUnlockTimer();
      clearScResumeTimer();
      clearScPostUnlockTimer();
      guestLocalPause = true;
      mediaPause();
    }
    syncMediaSessionPlaybackState();
    updatePlayerChrome();
    syncWakeLock();
  });

  setSessionAction('nexttrack', host ? () => {
    if (room?.nowPlaying) handleSkipClick();
  } : null);

  setSessionAction('seekto', host ? (details) => {
    if (!playerReady || !Number.isFinite(details?.seekTime)) return;
    mediaSeek(details.seekTime);
    reportPlayback(mediaPlaying(), { explicit: true });
  } : null);

  setSessionAction('seekbackward', host ? (details) => {
    if (!playerReady) return;
    const offset = Number(details?.seekOffset) || 10;
    mediaSeek(Math.max(0, mediaTime() - offset));
    reportPlayback(mediaPlaying(), { explicit: true });
  } : null);

  setSessionAction('seekforward', host ? (details) => {
    if (!playerReady) return;
    const duration = mediaDuration();
    const offset = Number(details?.seekOffset) || 10;
    const next = duration > 0 ? Math.min(duration, mediaTime() + offset) : mediaTime() + offset;
    mediaSeek(next);
    reportPlayback(mediaPlaying(), { explicit: true });
  } : null);
}

/* ------------------------------------------------------------------ */
/* Small View Mini-Player + OS Picture-in-Picture                      */
/* ------------------------------------------------------------------ */

function maybeAttachDeferredVideo() {
  if (
    TEST_MODE
    || document.hidden
    || miniMode
    || !joined
    || !isNativeMedia()
    || !playerReady
    || nativeHasVideo
    || mediaProvider !== 'youtube'
    || !room?.nowPlaying
    || !els.nativeVideo
  ) {
    return;
  }
  const item = room.nowPlaying;
  const key = mediaKeyFor(item);
  const loadToken = nativeLoadToken;
  if (deferredVideoFetchToken === loadToken) return;
  deferredVideoFetchToken = loadToken;
  resolveTrackMedia(item, { forceRefresh: false, audioOnly: false })
    .then((data) => {
      if (
        loadToken !== nativeLoadToken
        || !isNativeMedia()
        || nativeHasVideo
        || document.hidden
        || miniMode
        || mediaKeyFor(room?.nowPlaying) !== key
      ) {
        return;
      }
      if (data?.ok && data.videoUrl) {
        nativeHasVideo = true;
        nativeVideoUrl = data.videoUrl;
        attachNativeVideoIfNeeded(loadToken);
        syncNativeVideo(true);
      }
    })
    .catch(() => {});
}

function setMiniMode(enabled) {
  const next = Boolean(enabled) && Boolean(room?.nowPlaying);
  if (miniMode === next) return;
  const focusInCard = Boolean(els.playerCard && els.playerCard.contains(document.activeElement));
  miniMode = next;
  updateMiniPlayer();
  if (miniMode && focusInCard && els.miniExpandBtn) {
    requestAnimationFrame(() => els.miniExpandBtn.focus());
  }
  if (isNativeMedia() && nativeHasVideo) {
    if (miniMode && !isVideoElementInPip(els.nativeVideo)) {
      pauseNativeVideo();
    } else {
      attachNativeVideoIfNeeded();
      if (els.nativeVideo) els.nativeVideo.preload = 'auto';
      syncNativeVideo(true);
    }
  } else if (!miniMode) {
    maybeAttachDeferredVideo();
  }
}

function updateMiniPlayer() {
  if (!els.miniPlayer) return;
  const item = room?.nowPlaying;
  if (!item) {
    miniMode = false;
    els.miniPlayer.hidden = true;
    els.jbRoom?.classList.remove('has-mini-player', 'is-mini-mode');
    if (els.playerCard) els.playerCard.inert = false;
    if (els.miniBtn) {
      els.miniBtn.hidden = true;
      els.miniBtn.classList.remove('is-active');
      els.miniBtn.setAttribute('aria-pressed', 'false');
    }
    return;
  }

  const show = Boolean(miniMode || stageOutOfView);
  els.miniPlayer.hidden = !show;
  els.jbRoom?.classList.toggle('has-mini-player', show);
  els.jbRoom?.classList.toggle('is-mini-mode', miniMode);
  if (els.playerCard) els.playerCard.inert = miniMode;

  if (els.miniBtn) {
    els.miniBtn.hidden = false;
    els.miniBtn.classList.toggle('is-active', miniMode);
    els.miniBtn.setAttribute('aria-pressed', miniMode ? 'true' : 'false');
    const label = miniMode ? t('expandPlayer') : t('miniView');
    els.miniBtn.title = label;
    els.miniBtn.setAttribute('aria-label', label);
  }

  const titleText = item.title || (item.provider === 'soundcloud' ? t('soundCloudTrack') : t('youtubeVideo'));
  if (els.miniTitle) els.miniTitle.textContent = titleText;

  const subParts = [];
  if (item.author) subParts.push(item.author);
  else subParts.push(item.provider === 'soundcloud' ? t('soundCloud') : t('youtube'));
  if (els.miniSub) els.miniSub.textContent = subParts.join(' · ');

  const artwork = artworkUrlFor(item);
  if (els.miniArtWrap && els.miniArt) {
    els.miniArtWrap.classList.toggle('is-missing', !artwork);
    if (artwork) {
      if (els.miniArt.getAttribute('src') !== artwork) els.miniArt.src = artwork;
    } else {
      els.miniArt.removeAttribute('src');
    }
  }

  const host = isHost();
  const guestNeedsPlay = !host && playerReady && (pillMode === 'play' || guestLocalPause);
  if (els.miniSkipBtn) els.miniSkipBtn.hidden = !host;
  if (els.miniPlayBtn) els.miniPlayBtn.hidden = !playerReady || (!host && !guestNeedsPlay);
  if (els.miniMuteBtn) els.miniMuteBtn.hidden = !playerReady;
  if (els.miniPipBtn) els.miniPipBtn.hidden = !supportsPip();
}

function setupStageObserver() {
  if (!els.playerCard || typeof window.IntersectionObserver !== 'function') return;
  const observer = new window.IntersectionObserver(
    (entries) => {
      const entry = entries[0];
      if (!entry) return;
      stageOutOfView = !entry.isIntersecting;
      updateMiniPlayer();
    },
    { threshold: 0.12 },
  );
  observer.observe(els.playerCard);
}

function loadPipArtworkImage(item) {
  const raw = artworkUrlFor(item);
  if (!raw) {
    pipArtUrl = '';
    pipArtImage = null;
    return;
  }
  const proxied = `/api/media/artwork?url=${encodeURIComponent(raw)}`;
  if (pipArtUrl === proxied && pipArtImage) return;
  pipArtUrl = proxied;
  pipArtImage = null;
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.onload = () => {
    if (pipArtUrl === proxied) {
      pipArtImage = img;
      drawPipCanvas();
    }
  };
  img.src = proxied;
}

function drawCoverImage(ctx, img, dx, dy, dw, dh) {
  const iw = img.naturalWidth || img.width;
  const ih = img.naturalHeight || img.height;
  if (!iw || !ih) return;
  const scale = Math.max(dw / iw, dh / ih);
  const sw = dw / scale;
  const sh = dh / scale;
  const sx = (iw - sw) / 2;
  const sy = (ih - sh) / 2;
  ctx.drawImage(img, sx, sy, sw, sh, dx, dy, dw, dh);
}

function truncateText(value, maxChars) {
  const str = String(value || '');
  return str.length > maxChars ? `${str.slice(0, maxChars - 1)}…` : str;
}

function syncPipVideoState() {
  if (!els.pipVideo || !isVideoElementInPip(els.pipVideo)) return;
  if (room?.nowPlaying) loadPipArtworkImage(room.nowPlaying);
  drawPipCanvas();
  const shouldPlay = mediaPlaying();
  if (shouldPlay && els.pipVideo.paused) {
    const releaseSync = beginNativeVideoSync();
    const p = els.pipVideo.play();
    if (p && typeof p.finally === 'function') {
      p.catch(() => {}).finally(() => {
        releaseSync(80);
      });
    } else {
      releaseSync(80);
    }
  } else if (!shouldPlay && !els.pipVideo.paused) {
    const releaseSync = beginNativeVideoSync();
    try {
      els.pipVideo.pause();
    } finally {
      releaseSync(80);
    }
  }
}

function drawPipCanvas() {
  if (!pipCanvas || !pipCanvasCtx) return;
  const ctx = pipCanvasCtx;
  const width = pipCanvas.width;
  const height = pipCanvas.height;
  const item = room?.nowPlaying;
  const themeAttr = document.documentElement.dataset.theme;
  const dark =
    themeAttr === 'dark' ||
    (themeAttr !== 'light' &&
      Boolean(window.matchMedia?.('(prefers-color-scheme: dark)')?.matches));

  // Overprint flat square stock (cotton-white light or midnight dark) with trans two-pass register bar.
  const palette = dark
    ? {
        paper: '#0d1018',
        paper2: '#181c24',
        ink: '#f5f8fc',
        muted: '#a9aeb6',
        pass1: '#5bcefa',
        pass1Ink: '#080b12',
        pass2: '#f5a9b8',
        pass2Ink: '#080b12',
        mix: '#f9eefe',
        progressFill: '#5bcefa',
      }
    : {
        paper: '#f1f5f8',
        paper2: '#e4eaf1',
        ink: '#0c0f16',
        muted: '#494d56',
        pass1: '#5bcefa',
        pass1Ink: '#0c0f16',
        pass2: '#f5a9b8',
        pass2Ink: '#0c0f16',
        mix: '#5789b5',
        progressFill: '#0e7395',
      };

  ctx.fillStyle = palette.paper;
  ctx.fillRect(0, 0, width, height);

  // Top two-pass screenprint register bar.
  const barH = 12;
  ctx.fillStyle = palette.pass2;
  ctx.fillRect(0, 0, Math.round(width * 0.56), barH);
  ctx.fillStyle = palette.pass1;
  ctx.fillRect(Math.round(width * 0.48), 0, width - Math.round(width * 0.48), barH);
  ctx.fillStyle = palette.mix;
  ctx.fillRect(Math.round(width * 0.48), 0, Math.round(width * 0.08), barH);
  ctx.fillStyle = palette.ink;
  ctx.fillRect(0, barH, width, 3);

  const artSize = 148;
  const artX = 28;
  const artY = Math.round((height - artSize) / 2) - 4;
  ctx.fillStyle = palette.pass2;
  ctx.fillRect(artX, artY, artSize, artSize);
  if (pipArtImage && pipArtImage.naturalWidth > 0) {
    drawCoverImage(ctx, pipArtImage, artX, artY, artSize, artSize);
  }
  ctx.strokeStyle = palette.ink;
  ctx.lineWidth = 3;
  ctx.strokeRect(artX, artY, artSize, artSize);

  const textX = artX + artSize + 24;
  const maxTextW = width - textX - 24;

  const badge = (item?.provider === 'soundcloud' ? t('soundCloud') : t('youtube')).toUpperCase();
  ctx.font = '700 13px system-ui, sans-serif';
  const badgeW = Math.min(maxTextW, Math.ceil(ctx.measureText(badge).width) + 18);
  ctx.fillStyle = palette.pass1;
  ctx.fillRect(textX, artY + 8, badgeW, 24);
  ctx.strokeStyle = palette.ink;
  ctx.lineWidth = 2;
  ctx.strokeRect(textX, artY + 8, badgeW, 24);
  ctx.fillStyle = palette.pass1Ink;
  ctx.fillText(badge, textX + 9, artY + 24, badgeW - 18);

  ctx.fillStyle = palette.ink;
  ctx.font = '900 21px system-ui, sans-serif';
  const titleText = (item?.title || t('nothingPlaying')).toUpperCase();
  ctx.fillText(truncateText(titleText, 24), textX, artY + 72, maxTextW);

  ctx.fillStyle = palette.muted;
  ctx.font = '600 15px system-ui, sans-serif';
  const subText = item?.author || room?.name || t('brand');
  ctx.fillText(truncateText(subText, 34), textX, artY + 102, maxTextW);

  const current = playerReady ? mediaTime() : targetPosition();
  const duration = playerReady ? mediaDuration() : 0;
  const ratio = duration > 0 ? Math.min(1, Math.max(0, current / duration)) : 0;

  ctx.fillStyle = palette.ink;
  ctx.font = '600 13px system-ui, sans-serif';
  const timeLabel = duration > 0
    ? `${formatTime(current)} / ${formatTime(duration)}`
    : formatTime(current);
  ctx.fillText(timeLabel, textX, artY + 138, maxTextW);

  const barY = height - 30;
  const barW = width - 56;
  ctx.fillStyle = palette.paper2;
  ctx.fillRect(28, barY, barW, 10);
  ctx.fillStyle = palette.progressFill;
  ctx.fillRect(28, barY, Math.round(barW * ratio), 10);
  ctx.strokeStyle = palette.ink;
  ctx.lineWidth = 2;
  ctx.strokeRect(28, barY, barW, 10);

  // Push the repainted canvas frame into the active PiP stream right away so
  // theme switches and artwork updates appear immediately instead of waiting
  // for the 1 fps capture interval.
  const pipTrack = pipStream?.getVideoTracks?.()[0];
  if (pipTrack && typeof pipTrack.requestFrame === 'function') {
    try {
      pipTrack.requestFrame();
    } catch {
      // Ignore browsers that only allow requestFrame() on captureStream(0).
    }
  }
}

function stopCanvasPip() {
  clearPipPauseTimer();
  if (pipCanvasTimer) {
    clearInterval(pipCanvasTimer);
    pipCanvasTimer = 0;
  }
  if (els.pipVideo) {
    const releaseSync = beginNativeVideoSync();
    try {
      els.pipVideo.pause();
      els.pipVideo.srcObject = null;
    } finally {
      releaseSync(120);
    }
  }
  if (pipStream) {
    for (const track of pipStream.getTracks()) track.stop();
    pipStream = null;
  }
}

async function enterPipOnVideo(videoEl) {
  if (typeof videoEl.requestPictureInPicture === 'function') {
    await videoEl.requestPictureInPicture();
    return;
  }
  if (typeof videoEl.webkitSetPresentationMode === 'function') {
    videoEl.webkitSetPresentationMode('picture-in-picture');
  }
}

async function exitPip() {
  pipExitingUntil = Date.now() + 600;
  clearPipPauseTimer();
  const releaseSync = beginNativeVideoSync();
  try {
    if (document.pictureInPictureElement && typeof document.exitPictureInPicture === 'function') {
      await document.exitPictureInPicture();
    } else if (isVideoElementInPip(els.nativeVideo) && typeof els.nativeVideo.webkitSetPresentationMode === 'function') {
      els.nativeVideo.webkitSetPresentationMode('inline');
    } else if (isVideoElementInPip(els.pipVideo) && typeof els.pipVideo.webkitSetPresentationMode === 'function') {
      els.pipVideo.webkitSetPresentationMode('inline');
    }
  } catch {
    // Ignore exit errors.
  } finally {
    releaseSync(200);
  }
  stopCanvasPip();
  onPipStateChanged();
}

async function togglePictureInPicture() {
  if (!room?.nowPlaying || !supportsPip()) return;
  if (isAnyPipActive()) {
    await exitPip();
    return;
  }

  try {
    if (isNativeMedia() && nativeHasVideo && nativeVideoUrl && els.nativeVideo) {
      if (els.nativeVideo.getAttribute('src') !== nativeVideoUrl) {
        attachNativeVideoIfNeeded();
      }
      if (els.nativeVideo.readyState >= 1) {
        if (els.nativeVideo.paused && mediaPlaying()) {
          syncNativeVideo(true);
        }
        await enterPipOnVideo(els.nativeVideo);
        onPipStateChanged();
        return;
      }
    }

    if (!els.pipVideo) return;
    if (!pipCanvas) {
      pipCanvas = document.createElement('canvas');
      pipCanvas.width = 480;
      pipCanvas.height = 270;
      pipCanvasCtx = pipCanvas.getContext('2d');
    }
    loadPipArtworkImage(room.nowPlaying);
    drawPipCanvas();

    if (typeof pipCanvas.captureStream !== 'function') {
      toast(t('pipFailed'), { error: true });
      return;
    }

    stopCanvasPip();
    pipStream = pipCanvas.captureStream(1);
    els.pipVideo.srcObject = pipStream;
    els.pipVideo.muted = true;
    await els.pipVideo.play();
    await enterPipOnVideo(els.pipVideo);

    pipCanvasTimer = setInterval(() => {
      if (!isVideoElementInPip(els.pipVideo)) {
        stopCanvasPip();
        return;
      }
      if (room?.nowPlaying) loadPipArtworkImage(room.nowPlaying);
      drawPipCanvas();
    }, 1000);
    onPipStateChanged();
  } catch {
    stopCanvasPip();
    toast(t('pipFailed'), { error: true });
  }
}

function onPipStateChanged() {
  const wasPipActive = pipActive;
  pipActive = isAnyPipActive();
  if (wasPipActive && !pipActive) {
    pipExitingUntil = Date.now() + 500;
    clearPipPauseTimer();
    // If the OS paused audio alongside dismissing PiP, resume playback automatically.
    if (
      isActiveNativeAudio()
      && room?.playback?.playing
      && !hostExplicitPause
      && !guestLocalPause
      && els.nativeAudio?.paused
      && !els.nativeAudio?.ended
    ) {
      attemptNativePlay();
    }
  }
  if (!pipActive && pipCanvasTimer) {
    stopCanvasPip();
  }
  const label = pipActive ? t('exitPictureInPicture') : t('pictureInPicture');
  for (const btn of [els.pipBtn, els.miniPipBtn]) {
    if (!btn) continue;
    btn.classList.toggle('is-active', pipActive);
    btn.setAttribute('aria-pressed', pipActive ? 'true' : 'false');
    btn.title = label;
    btn.setAttribute('aria-label', label);
  }
  if (!pipActive && (document.hidden || miniMode)) {
    pauseNativeVideo();
  }
}

/* ------------------------------------------------------------------ */
/* media players (legacy iframe fallback)                              */
/* ------------------------------------------------------------------ */
/* YouTube player                                                      */
/* ------------------------------------------------------------------ */

function loadYouTubeApi() {
  if (window.YT?.Player) return Promise.resolve();
  if (apiPromise) return apiPromise;

  apiPromise = new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      apiPromise = null;
      reject(new Error('YouTube player API timed out'));
    }, 15000);

    const ready = () => {
      clearTimeout(timeout);
      resolve();
    };

    const previous = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      if (typeof previous === 'function') previous();
      ready();
    };

    const script = document.createElement('script');
    script.src = 'https://www.youtube.com/iframe_api';
    script.async = true;
    script.onerror = () => {
      clearTimeout(timeout);
      apiPromise = null;
      reject(new Error('YouTube player API failed to load'));
    };
    document.head.append(script);
  });

  return apiPromise;
}

function loadSoundCloudApi() {
  if (window.SC?.Widget) return Promise.resolve();
  if (scApiPromise) return scApiPromise;

  scApiPromise = new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      scApiPromise = null;
      reject(new Error('SoundCloud player API timed out'));
    }, 15000);

    const script = document.createElement('script');
    script.src = 'https://w.soundcloud.com/player/api.js';
    script.async = true;
    script.onload = () => {
      clearTimeout(timeout);
      if (window.SC?.Widget) {
        resolve();
      } else {
        scApiPromise = null;
        reject(new Error('SoundCloud player API did not initialise'));
      }
    };
    script.onerror = () => {
      clearTimeout(timeout);
      scApiPromise = null;
      reject(new Error('SoundCloud player API failed to load'));
    };
    document.head.append(script);
  });

  return scApiPromise;
}

async function ensurePlayer() {
  if (TEST_MODE) return;
  if (!joined || !room?.nowPlaying || ensuringPlayer) return;
  const targetKey = mediaKeyFor(room.nowPlaying);
  if (mediaEngine === 'native' && nativeCurrentKey === targetKey) return;
  if (fallbackTargetKey && fallbackTargetKey === targetKey) return;
  if (player || scWidget) return;
  await loadNativeTrack(room.nowPlaying);
}

function scheduleYouTubeLoadTimer() {
  if (ytLoadTimer) clearTimeout(ytLoadTimer);
  const expectedVideo = currentVideoId;
  ytLoadTimer = setTimeout(() => {
    ytLoadTimer = null;
    if (isYouTubeMedia() && !playerReady && currentVideoId === expectedVideo) {
      if (document.hidden || isRecentlyHidden()) {
        recoverFromIframeLockInterrupt();
        return;
      }
      handlePlaybackError(t('youtubeLoadFailed'), { provider: 'youtube', isTimeout: true });
    }
  }, 15_000);
}

function scheduleYouTubeAutoplayNudge(expectedVideoId, attempt = 0) {
  if (ytNudgeTimer) {
    clearTimeout(ytNudgeTimer);
    ytNudgeTimer = null;
  }
  const delay = attempt === 0 ? 1500 : 2500;
  ytNudgeTimer = setTimeout(() => {
    ytNudgeTimer = null;
    if (!player || !playerReady || !isYouTubeMedia() || document.hidden) return;
    if (room?.nowPlaying?.sourceId !== expectedVideoId || currentVideoId !== expectedVideoId) return;
    if (!room?.playback?.playing || hostExplicitPause || (!isHost() && guestLocalPause)) return;
    const loadedId = ytLoadedVideoId();
    if (loadedId && loadedId !== expectedVideoId) return;
    const st = safePlayerState();
    if (st === 1) return;
    // Never mute a track that is actively buffering (3); re-check once later.
    if (st === 3) {
      if (attempt === 0) scheduleYouTubeAutoplayNudge(expectedVideoId, 1);
      return;
    }
    if (st !== -1 && st !== 5 && !(st === 2 && !hasStarted)) return;
    try {
      if (wantAudible()) autoMuted = true;
      applyYouTubeMute(true);
      player.playVideo();
    } catch {
      return;
    }
    pendingAudible = false;
    updatePlayerChrome();
  }, delay);
}

function createYouTubePlayer({ resumeAt = null, autoplay = false, isLive = false } = {}) {
  const item = room.nowPlaying;
  if (!item) return;

  clearYouTubeTimers();
  const host = isHost();
  mediaEngine = 'youtube-iframe';
  mediaProvider = 'youtube';
  nativeHasVideo = false;
  if (els.nativeVideo) els.nativeVideo.hidden = true;
  hideAudioStage();
  setYouTubeParked(false);
  els.playerMount.hidden = false;
  els.playerMount.replaceChildren();
  const mount = document.createElement('div');
  mount.id = 'yt-player';
  els.playerMount.append(mount);

  currentVideoId = item.sourceId;
  ytLastLoadedVideoId = item.sourceId;
  playerReady = false;
  ytPlayerInitialized = false;
  ytAwaitingVideoSwitch = false;
  ytIsLive = Boolean(isLive);
  ytHiddenResumeEpoch = 0;
  ytUnlockResumeEpoch = 0;
  lastObservedYtMuted = null;
  hasStarted = false;
  hostExplicitPause = false;
  hostInterruptedPause = false;
  clearOptimisticPlay();
  lastMuted = null;
  lastPlayState = null;
  pillMode = null;
  stuckSince = 0;

  const shouldPlay = Boolean(room.playback?.playing || autoplay || (resumeAfterTakeover && isHost()));
  if (resumeAfterTakeover && host) resumeAfterTakeover = false;
  pendingAutoplay = shouldPlay;
  const hasExplicitResume = resumeAt !== null && resumeAt !== undefined && Number.isFinite(resumeAt) && resumeAt >= 0;
  ytPendingStart = !ytIsLive && hasExplicitResume ? Math.max(0, resumeAt) : null;
  const start = ytIsLive ? 0 : Math.max(0, Math.floor(hasExplicitResume ? resumeAt : targetPosition()));
  const startMuted = !wantAudible() || autoMuted;
  const playerVars = {
    autoplay: shouldPlay ? 1 : 0,
    mute: startMuted ? 1 : 0,
    controls: host ? 1 : 0,
    disablekb: host ? 0 : 1,
    modestbranding: 1,
    rel: 0,
    playsinline: 1,
    iv_load_policy: 3,
    origin: location.origin,
  };
  if (!ytIsLive && start > 0) playerVars.start = start;

  player = new window.YT.Player('yt-player', {
    width: '100%',
    height: '100%',
    videoId: item.sourceId,
    playerVars,
    events: {
      onReady: onPlayerReady,
      onStateChange: onPlayerStateChange,
      onError: onPlayerError,
    },
  });

  scheduleYouTubeLoadTimer();
  els.playerFrame.classList.toggle('is-guest', !host);
  els.playerPlaceholder.classList.add('is-hidden');
  suppressSyncUntil = Date.now() + 1800;
}

function reuseYouTubePlayer(item, { resumeAt = null, autoplay = false, isLive = false } = {}) {
  if (!item || !player || !ytPlayerInitialized) {
    teardownYouTubeIframe();
    createYouTubePlayer({ resumeAt, autoplay, isLive });
    return;
  }

  clearYouTubeTimers();
  const host = isHost();
  const previousVideoId = currentVideoId || ytLoadedVideoId() || ytLastLoadedVideoId;
  mediaEngine = 'youtube-iframe';
  mediaProvider = 'youtube';
  nativeHasVideo = false;
  if (els.nativeVideo) els.nativeVideo.hidden = true;
  hideAudioStage();
  setYouTubeParked(false);
  els.playerMount.hidden = false;

  currentVideoId = item.sourceId;
  ytLastLoadedVideoId = item.sourceId;
  ytIsLive = Boolean(isLive);
  ytHiddenResumeEpoch = 0;
  ytUnlockResumeEpoch = 0;
  ytAwaitingVideoSwitch = Boolean(previousVideoId && previousVideoId !== item.sourceId);
  playerReady = !ytAwaitingVideoSwitch;
  hasStarted = false;
  hostExplicitPause = false;
  hostInterruptedPause = false;
  clearOptimisticPlay();
  skipGuard = '';
  lastMuted = null;
  lastPlayState = null;
  pillMode = null;
  stuckSince = 0;

  const shouldPlay = Boolean(room.playback?.playing || autoplay || (resumeAfterTakeover && host));
  if (resumeAfterTakeover && host) resumeAfterTakeover = false;
  pendingAutoplay = false;
  const hasExplicitResume = resumeAt !== null && resumeAt !== undefined && Number.isFinite(resumeAt) && resumeAt >= 0;
  ytPendingStart = null;
  const start = ytIsLive ? 0 : Math.max(0, hasExplicitResume ? resumeAt : targetPosition());

  player.setVolume(volumePercent());
  if (wantAudible() && !autoMuted) {
    if (player.isMuted?.()) applyYouTubeMute(false);
    else lastObservedYtMuted = false;
  } else if (!player.isMuted?.()) {
    applyYouTubeMute(true);
  } else {
    lastObservedYtMuted = true;
  }

  const loadArgs = ytIsLive
    ? { videoId: item.sourceId }
    : { videoId: item.sourceId, startSeconds: start };
  const guestPaused = !host && guestLocalPause;
  if (shouldPlay && !guestPaused) {
    player.loadVideoById(loadArgs);
  } else {
    player.cueVideoById(loadArgs);
  }

  if (ytAwaitingVideoSwitch) {
    const expectedId = item.sourceId;
    ytSwitchTimer = setTimeout(() => {
      ytSwitchTimer = null;
      if (!isYouTubeMedia() || currentVideoId !== expectedId) return;
      const loadedId = ytLoadedVideoId();
      if (!loadedId || loadedId === expectedId) {
        ytAwaitingVideoSwitch = false;
        playerReady = true;
        updatePlayerChrome();
        updateProgress();
      }
    }, 1200);
  }

  if (shouldPlay && !guestPaused) {
    scheduleYouTubeAutoplayNudge(item.sourceId, 0);
  }

  els.playerFrame.classList.toggle('is-guest', !host);
  els.playerPlaceholder.classList.add('is-hidden');
  suppressSyncUntil = Date.now() + 1800;
  syncMediaSessionMetadata(item);
  syncMediaSessionHandlers();
  syncMediaSessionPlaybackState({ transitioning: Boolean(shouldPlay && !guestPaused) });
  syncMediaSessionPosition(true);
  renderNow();
  updatePlayerChrome();
  updateProgress();
}

function soundCloudTrackApiUrl(item) {
  if (typeof item?.sourceId === 'string' && item.sourceId) return item.sourceId;
  if (typeof item?.embedUrl === 'string' && item.embedUrl) {
    try {
      return new URL(item.embedUrl).searchParams.get('url') || '';
    } catch {
      return '';
    }
  }
  return '';
}

function soundCloudNumericTrackId(item) {
  const url = soundCloudTrackApiUrl(item);
  const match = String(url || '').match(/^https:\/\/api\.soundcloud\.com\/tracks\/(\d{1,15})$/);
  return match ? Number(match[1]) : 0;
}

function buildSoundCloudEmbedUrlForApi(apiUrl) {
  const url = new URL('https://w.soundcloud.com/player/');
  url.searchParams.set('url', apiUrl);
  url.searchParams.set('visual', 'false');
  url.searchParams.set('auto_play', 'false');
  url.searchParams.set('hide_related', 'true');
  url.searchParams.set('show_comments', 'false');
  url.searchParams.set('show_user', 'true');
  url.searchParams.set('show_reposts', 'false');
  url.searchParams.set('show_teaser', 'false');
  url.searchParams.set('show_media_metadata', 'false');
  url.searchParams.set('color', '#f5a9b8');
  return url.href;
}

function hasUnhydratedSoundCloudEntries(sounds) {
  if (!Array.isArray(sounds) || sounds.length === 0) return false;
  return sounds.some(
    (s) =>
      s
      && typeof s === 'object'
      && s.policy !== 'BLOCK'
      && s.streamable !== false
      && s.playable !== false
      && !(typeof s.title === 'string' && s.title.trim())
      && !(Number.isFinite(Number(s.duration)) && Number(s.duration) > 0)
      && !(typeof s.permalink_url === 'string' && s.permalink_url),
  );
}

function scheduleSoundCloudPlaylistRefresh(widget, playlistId, attempt = 0) {
  clearScPlaylistRefreshTimer();
  if (
    !widget
    || !playlistId
    || typeof widget.getSounds !== 'function'
    || attempt >= 2
  ) {
    return;
  }
  const delayMs = attempt === 0 ? 2500 : 4000;
  scPlaylistRefreshTimer = setTimeout(() => {
    scPlaylistRefreshTimer = null;
    if (scWidget !== widget || scLoadedPlaylistId !== playlistId) return;
    try {
      widget.getSounds((sounds) => {
        if (scWidget !== widget || scLoadedPlaylistId !== playlistId) return;
        if (Array.isArray(sounds) && sounds.length > 0) {
          scPlaylistSounds = sounds;
          if (hasUnhydratedSoundCloudEntries(sounds)) {
            scheduleSoundCloudPlaylistRefresh(widget, playlistId, attempt + 1);
          }
        }
      });
    } catch {
      // Ignore refresh errors; reuseSoundCloudPlayer will re-query if needed.
    }
  }, delayMs);
}

function isWrongSoundCloudEvent(event) {
  if (!scExpectedSoundId) return false;
  const rawId = event?.soundId;
  if (rawId === undefined || rawId === null || rawId === '') return false;
  const eventSoundId = Number(rawId);
  if (!Number.isFinite(eventSoundId) || eventSoundId <= 0) return false;
  return eventSoundId !== scExpectedSoundId;
}

function applySoundCloudSoundMeta(sound) {
  if (!sound || typeof sound !== 'object') return;
  const durMs = Number(sound.duration) || 0;
  const fullMs = Number(sound.full_duration) || 0;
  if (sound.policy === 'SNIP' || (durMs > 0 && fullMs > durMs + 5000)) {
    scIsPreview = true;
    if (durMs > 0 && durMs <= 35_000) {
      scDuration = durMs / 1000;
      updateProgress();
    }
  } else if (!scIsPreview && durMs > 0) {
    scDuration = durMs / 1000;
    updateProgress();
  }
}

function querySoundCloudMetadata(widget) {
  try {
    widget.getDuration((value) => {
      if (!isSoundCloudMedia() || scWidget !== widget) return;
      const duration = Number(value);
      if (!scIsPreview && Number.isFinite(duration) && duration > 0) {
        scDuration = duration / 1000;
        updateProgress();
      }
    });
  } catch {
    // Ignore if widget does not support getDuration.
  }

  if (typeof widget.getCurrentSound === 'function') {
    try {
      widget.getCurrentSound((sound) => {
        if (!isSoundCloudMedia() || scWidget !== widget || !sound) return;
        if (scExpectedSoundId && Number.isFinite(Number(sound.id)) && Number(sound.id) > 0 && Number(sound.id) !== scExpectedSoundId) {
          return;
        }
        applySoundCloudSoundMeta(sound);
      });
    } catch {
      // Ignore if widget does not support getCurrentSound.
    }
  }
}

function resetSoundCloudTrackState(item, { autoplay = false } = {}) {
  clearScPauseReportTimer();
  clearScResumeTimer();
  clearScPostUnlockTimer();
  clearScHydrateTimer();
  const host = isHost();
  mediaEngine = 'soundcloud-iframe';
  mediaProvider = 'soundcloud';
  nativeHasVideo = false;
  playerReady = false;
  scReady = false;
  scPlaying = false;
  scEnded = false;
  scIsPreview = false;
  scConsecutiveOutliers = 0;
  scLastOutlier = 0;
  // Never pre-emptively silence SoundCloud unless the user explicitly muted or zeroed volume.
  autoMuted = false;
  scMuted = userExplicitMute || mediaVolume <= 0;
  scHasRealProgress = false;
  scAwaitingRealProgress = false;
  scPlayStartedAt = 0;
  scLastProgressAt = 0;
  scLastProgressPos = -1;
  scPendingSkipIndex = null;
  scPendingSkipSeek = null;
  scLoadStartedAt = Date.now();
  scLoadStartedWhileHidden = Boolean(document.hidden);
  setSoundCloudPosition(0, true);
  scStartPosition = 0;
  scDuration = 0;
  currentSoundCloudKey = item.sourceId || item.sourceUrl;
  scExpectedSoundId = soundCloudNumericTrackId(item);
  hasStarted = false;
  hostExplicitPause = false;
  hostInterruptedPause = false;
  clearOptimisticPlay();
  scPlaybackConfirmed = false;
  scUserPauseRequested = false;
  skipGuard = '';
  lastMuted = null;
  lastPlayState = null;
  pillMode = null;
  stuckSince = 0;

  const shouldPlay = Boolean(room.playback?.playing || autoplay || (resumeAfterTakeover && host));
  if (resumeAfterTakeover && host) resumeAfterTakeover = false;
  pendingAutoplay = shouldPlay;
  return { host, shouldPlay };
}

function startSoundCloudPlaylistIndex(
  widget,
  item,
  targetIndex,
  initialAutoplay,
  resumeAt = null,
  initialTarget = 0,
) {
  if (!isSoundCloudMedia() || scWidget !== widget) return;
  if (scLoadTimer) {
    clearTimeout(scLoadTimer);
    scLoadTimer = null;
  }

  playerReady = true;
  scReady = true;
  pendingAutoplay = false;
  lastMuted = null;
  lastPlayState = null;

  try {
    widget.setVolume(scMuted ? 0 : volumePercent());
  } catch {
    // Ignore; volume can be applied later.
  }

  const hasExplicitResume = resumeAt !== null && resumeAt !== undefined && Number.isFinite(resumeAt) && resumeAt >= 0;
  const start = computeTrackStartPosition({
    hasExplicitResume,
    resumeAt,
    isHost: isHost(),
    initialTarget,
    currentTarget: targetPosition(),
  });
  const guestPaused = !isHost() && guestLocalPause;
  const hostPaused = isHost() && hostExplicitPause;
  const wantsPlay = Boolean(room?.playback?.playing || initialAutoplay) && !guestPaused && !hostPaused;
  suppressSyncUntil = Date.now() + 1200;

  scStartPosition = start;
  setSoundCloudPosition(start, true);
  scLastProgressPos = start;
  scLastProgressAt = Date.now();
  const wasPlayedBefore = scPlayedPlaylistIndices.has(targetIndex);
  scPendingSkipSeek = (start > 1 || wasPlayedBefore) ? start : null;
  if (wantsPlay) {
    scPendingSkipIndex = null;
    scAwaitingRealProgress = true;
    scPlayStartedAt = Date.now();
    scPlayedPlaylistIndices.add(targetIndex);
  } else {
    // Live w.soundcloud.com widget.skip(index) executes l.play(l.get(index))
    // asynchronously (so calling skip() + pause() races createAudio() and leaks
    // audio in a paused room). Defer widget.skip(targetIndex) until playback starts.
    scPendingSkipIndex = targetIndex;
  }

  try {
    if (wantsPlay) {
      // Live widget.skip(index) already starts playback (l.play(l.get(index)));
      // calling widget.play() right after pauses the newly started track and
      // emits a spurious PAUSE event with soundId === scExpectedSoundId.
      widget.skip(targetIndex);
    } else {
      widget.pause();
    }
  } catch {
    scLoadedPlaylistId = '';
    scPlaylistSounds = null;
    scCurrentPlaylistIndex = -1;
    scPendingSkipIndex = null;
    scPlayedPlaylistIndices.clear();
    reuseSoundCloudPlayer(widget, item, {
      resumeAt,
      autoplay: wantsPlay,
      initialTarget,
      disablePlaylist: true,
    });
    return;
  }

  const cachedSound = Array.isArray(scPlaylistSounds) ? scPlaylistSounds[targetIndex] : null;
  if (cachedSound) applySoundCloudSoundMeta(cachedSound);
  if (wantsPlay) {
    querySoundCloudMetadata(widget);
  }

  els.playerPlaceholder.classList.add('is-hidden');
  syncMediaSessionMetadata(room?.nowPlaying);
  syncMediaSessionHandlers();
  syncMediaSessionPlaybackState({ transitioning: wantsPlay });
  syncMediaSessionPosition(true);
  syncWakeLock({ transitioning: wantsPlay });
  updatePlayerChrome();
  updateProgress();
  prefetchNextTrack();
}

function hydrateAndStartSoundCloudPlaylistTrack(
  widget,
  item,
  loadToken,
  shouldPlay,
  resumeAt = null,
  initialTarget = 0,
  { initialMount = true, attempt = 0, pokedStub = false } = {},
) {
  if (!isSoundCloudMedia() || scWidget !== widget || loadToken !== scLoadToken) return;
  const fallbackSingleTrack = () => {
    clearScHydrateTimer();
    clearScPlaylistRefreshTimer();
    scLoadedPlaylistId = '';
    scPlaylistSounds = null;
    scCurrentPlaylistIndex = -1;
    scPendingSkipIndex = null;
    scPlayedPlaylistIndices.clear();
    reuseSoundCloudPlayer(widget, item, {
      resumeAt,
      autoplay: shouldPlay,
      initialTarget,
      disablePlaylist: true,
    });
  };
  if (typeof widget.getSounds !== 'function' || typeof widget.skip !== 'function') {
    fallbackSingleTrack();
    return;
  }

  try {
    widget.getSounds((sounds) => {
      if (!isSoundCloudMedia() || scWidget !== widget || loadToken !== scLoadToken) return;
      scPlaylistSounds = Array.isArray(sounds) ? sounds : [];
      const targetIndex = findSoundCloudPlaylistSkipIndex(scPlaylistSounds, scExpectedSoundId);
      if (targetIndex < 0) {
        // SoundCloud's widget only hydrates tracks 0..4 at READY and lazily
        // batch-hydrates tracks beyond that (~20 per 500ms in compact mode, so
        // indices >= 20 can exceed a 2s passive poll). Poking widget.skip(stubIndex)
        // once triggers immediate on-demand hydration (~150ms) while scReady is
        // still false (so any premature PLAY is immediately paused by the binding).
        const stubIndex = findSoundCloudPlaylistStubIndex(scPlaylistSounds, scExpectedSoundId);
        if (attempt < 8 && stubIndex >= 0) {
          let nextPokedStub = pokedStub;
          if (!pokedStub && (stubIndex >= 20 || attempt >= 2)) {
            nextPokedStub = true;
            try {
              widget.skip(stubIndex);
            } catch {
              // Ignore hydration poke error; polling continues.
            }
          }
          clearScHydrateTimer();
          scHydrateTimer = setTimeout(() => {
            scHydrateTimer = null;
            hydrateAndStartSoundCloudPlaylistTrack(
              widget,
              item,
              loadToken,
              shouldPlay,
              resumeAt,
              initialTarget,
              { initialMount, attempt: attempt + 1, pokedStub: nextPokedStub },
            );
          }, 250);
          return;
        }
        fallbackSingleTrack();
        return;
      }
      clearScHydrateTimer();
      scCurrentPlaylistIndex = targetIndex;
      if (scLoadedPlaylistId && hasUnhydratedSoundCloudEntries(scPlaylistSounds)) {
        scheduleSoundCloudPlaylistRefresh(widget, scLoadedPlaylistId);
      }
      if (initialMount && targetIndex === 0) {
        applySoundCloudSoundMeta(scPlaylistSounds[0]);
        onSoundCloudReady(widget, shouldPlay, resumeAt, initialTarget);
      } else {
        startSoundCloudPlaylistIndex(widget, item, targetIndex, shouldPlay, resumeAt, initialTarget);
      }
    });
  } catch {
    fallbackSingleTrack();
  }
}

function reuseSoundCloudPlayer(
  widget,
  item,
  { resumeAt = null, autoplay = false, initialTarget = 0, disablePlaylist = false } = {},
) {
  const trackUrl = soundCloudTrackApiUrl(item);
  if (!widget || !trackUrl || typeof widget.load !== 'function') {
    teardownSoundCloudIframe();
    createSoundCloudPlayer(item, { resumeAt, autoplay, initialTarget, disablePlaylist });
    return;
  }

  // Fast path: when this track belongs to the playlist already loaded in the
  // warm SoundCloud widget, switch via widget.skip(index) in the same Document /
  // RenderFrameImpl so OOPIF MediaLoadDeferrer and iframe reload throttling are
  // bypassed. If the track was still a stub when READY snapped getSounds(),
  // refresh getSounds() before giving up on the warm playlist widget.
  const targetTrackId = soundCloudNumericTrackId(item);
  const canSkipInPlaylist = (
    !disablePlaylist
    && Boolean(scLoadedPlaylistId)
    && item.playlistId === scLoadedPlaylistId
    && Array.isArray(scPlaylistSounds)
    && typeof widget.skip === 'function'
  );
  const skipIndex = canSkipInPlaylist
    ? findSoundCloudPlaylistSkipIndex(scPlaylistSounds, targetTrackId)
    : -1;

  if (skipIndex >= 0) {
    const { host, shouldPlay } = resetSoundCloudTrackState(item, { autoplay });
    scLoadToken += 1;
    scCurrentPlaylistIndex = skipIndex;
    showAudioStage(item, { preserveSoundCloudHost: true });
    els.playerFrame.classList.toggle('is-guest', !host);
    startSoundCloudPlaylistIndex(widget, item, skipIndex, shouldPlay, resumeAt, initialTarget);
    return;
  }

  if (
    canSkipInPlaylist
    && typeof widget.getSounds === 'function'
    && hasSoundCloudPlaylistTrackStub(scPlaylistSounds, targetTrackId)
  ) {
    const { host, shouldPlay } = resetSoundCloudTrackState(item, { autoplay });
    const loadToken = ++scLoadToken;
    showAudioStage(item, { preserveSoundCloudHost: true });
    els.playerFrame.classList.toggle('is-guest', !host);
    scheduleSoundCloudLoadTimer();
    hydrateAndStartSoundCloudPlaylistTrack(
      widget,
      item,
      loadToken,
      shouldPlay,
      resumeAt,
      initialTarget,
      { initialMount: false },
    );
    suppressSyncUntil = Date.now() + 1800;
    updatePlayerChrome();
    updateProgress();
    return;
  }

  const { host, shouldPlay } = resetSoundCloudTrackState(item, { autoplay });
  clearScPlaylistRefreshTimer();
  scPlayedPlaylistIndices.clear();
  const loadToken = ++scLoadToken;
  const usePlaylist = (
    !disablePlaylist
    && shouldUseSoundCloudPlaylistWidget(item, room?.queue)
    && typeof widget.getSounds === 'function'
    && typeof widget.skip === 'function'
  );
  scLoadedPlaylistId = usePlaylist ? item.playlistId : '';
  scPlaylistSounds = null;
  scCurrentPlaylistIndex = -1;

  showAudioStage(item, { preserveSoundCloudHost: true });
  els.playerFrame.classList.toggle('is-guest', !host);

  widget.load(usePlaylist ? item.playlistId : trackUrl, {
    visual: false,
    auto_play: false,
    hide_related: true,
    show_comments: false,
    show_user: true,
    show_reposts: false,
    show_teaser: false,
    show_media_metadata: false,
    color: '#f5a9b8',
    callback: () => {
      if (!isSoundCloudMedia() || scWidget !== widget || loadToken !== scLoadToken) return;
      if (usePlaylist) {
        hydrateAndStartSoundCloudPlaylistTrack(widget, item, loadToken, shouldPlay, resumeAt, initialTarget);
      } else {
        if (scLoadTimer) {
          clearTimeout(scLoadTimer);
          scLoadTimer = null;
        }
        onSoundCloudReady(widget, shouldPlay, resumeAt, initialTarget);
      }
    },
  });

  scheduleSoundCloudLoadTimer();
  suppressSyncUntil = Date.now() + 1800;
  updatePlayerChrome();
  updateProgress();
}

function createSoundCloudPlayer(
  item,
  { resumeAt = null, autoplay = false, initialTarget = 0, disablePlaylist = false } = {},
) {
  if (!item?.embedUrl || !window.SC?.Widget) return;

  const { host, shouldPlay } = resetSoundCloudTrackState(item, { autoplay });
  const loadToken = ++scLoadToken;
  clearScPlaylistRefreshTimer();
  scPlayedPlaylistIndices.clear();
  scWidgetInitialized = false;
  const usePlaylist = !disablePlaylist && shouldUseSoundCloudPlaylistWidget(item, room?.queue);
  scLoadedPlaylistId = usePlaylist ? item.playlistId : '';
  scPlaylistSounds = null;
  scCurrentPlaylistIndex = -1;

  showAudioStage(item, { preserveSoundCloudHost: false });
  els.playerFrame.classList.toggle('is-guest', !host);

  const iframe = document.createElement('iframe');
  iframe.title = t('soundCloudPlayer');
  iframe.allow = 'autoplay; encrypted-media';
  iframe.setAttribute('scrolling', 'no');
  iframe.setAttribute('frameborder', 'no');
  iframe.src = usePlaylist ? buildSoundCloudEmbedUrlForApi(item.playlistId) : item.embedUrl;
  els.soundCloudHost.replaceChildren(iframe);

  const widget = window.SC.Widget(iframe);
  scWidget = widget;
  const events = window.SC.Widget.Events;
  const guard = () => isSoundCloudMedia() && scWidget === widget;
  const activeGuard = () => guard() && scReady;

  widget.bind(events.READY, () => {
    if (!guard() || loadToken !== scLoadToken) return;
    scWidgetInitialized = true;
    if (usePlaylist) {
      hydrateAndStartSoundCloudPlaylistTrack(widget, item, loadToken, shouldPlay, resumeAt, initialTarget);
    } else {
      if (scLoadTimer) {
        clearTimeout(scLoadTimer);
        scLoadTimer = null;
      }
      onSoundCloudReady(widget, shouldPlay, resumeAt, initialTarget);
    }
  });
  widget.bind(events.PLAY, (event) => {
    if (activeGuard()) {
      onSoundCloudPlay(widget, event);
    } else if (scWidget === widget) {
      // Silence ghost PLAY events emitted by a parked SoundCloud iframe
      // while another engine (native <audio> or YouTube) owns playback.
      try {
        widget.pause();
      } catch {
        // Ignore errors pausing a parked widget.
      }
    }
  });
  widget.bind(events.PAUSE, (event) => {
    if (activeGuard() && !isWrongSoundCloudEvent(event)) onSoundCloudPause(widget, event);
  });
  widget.bind(events.PLAY_PROGRESS, (event) => {
    if (activeGuard() && !isWrongSoundCloudEvent(event)) onSoundCloudProgress(event);
  });
  widget.bind(events.SEEK, () => {
    if (activeGuard()) onSoundCloudSeek(widget);
  });
  widget.bind(events.FINISH, (event) => {
    if (activeGuard() && !isWrongSoundCloudEvent(event)) onSoundCloudFinish(event);
  });
  if (events.ERROR) {
    widget.bind(events.ERROR, () => {
      if (guard()) {
        handlePlaybackError(t('soundcloudPlayFailed'), { provider: 'soundcloud' });
      }
    });
  }

  scheduleSoundCloudLoadTimer();

  suppressSyncUntil = Date.now() + 1800;
  updatePlayerChrome();
  updateProgress();
}

function recoverFromIframeLockInterrupt() {
  if (document.hidden) {
    pendingIframeReloadOnVisible = true;
    return;
  }
  if (!joined || !room?.nowPlaying || lastVisibleAt <= 0) return;
  const item = room.nowPlaying;
  const key = mediaKeyFor(item);
  const noIframeAvailable = item.provider === 'soundcloud' && !item.embedUrl;

  // User just returned from a hidden/locked screen and a queued background
  // iframe interrupt flushed right after visibilitychange: recover at most
  // once per visibility transition WITHOUT zeroing lastVisibleAt (so the 4s
  // recentlyHidden protection stays intact for any follow-up stale events).
  if (!noIframeAvailable && iframeLockRecoveryEpoch < visibleEpoch) {
    iframeLockRecoveryEpoch = visibleEpoch;
    const cached = getCachedResolvedMedia(item);
    const isDefinitiveIframe = Boolean(
      cached && !cached.ok && (cached.reason === 'no-transcoding' || cached.reason === 'live'),
    );
    loadNativeTrack(item, {
      resumeAt: isHost() ? Math.max(mediaTime(), nativeLastGoodTime) : null,
      forceRefresh: !isDefinitiveIframe,
      forceRebuildIframe: true,
      disableSoundCloudPlaylist: Boolean(scLoadedPlaylistId && scAwaitingRealProgress),
    });
    return;
  }

  // For non-embeddable tracks or repeat errors still inside the 4s grace
  // window, schedule one re-check right after the grace window expires so
  // permanent failures never stay wedged.
  if (!iframeLockRecoveryTimer) {
    const waitMs = Math.max(150, 4150 - (Date.now() - lastVisibleAt));
    const targetToken = nativeLoadToken;
    iframeLockRecoveryTimer = setTimeout(() => {
      iframeLockRecoveryTimer = null;
      if (targetToken !== nativeLoadToken || document.hidden || !joined || mediaKeyFor(room?.nowPlaying) !== key) return;
      loadNativeTrack(item, {
        resumeAt: isHost() ? Math.max(mediaTime(), nativeLastGoodTime) : null,
        forceRefresh: true,
        forceRebuildIframe: true,
      });
    }, waitMs);
  }
}

function scheduleSoundCloudLoadTimer(timeoutMs = 15000) {
  if (scLoadTimer) clearTimeout(scLoadTimer);
  scLoadTimer = setTimeout(() => {
    scLoadTimer = null;
    if (isSoundCloudMedia() && !scReady) {
      if (document.hidden || isRecentlyHidden()) {
        // Backgrounded iframes are throttled by mobile browsers; wait for the
        // page to return to the foreground instead of skipping the queue.
        recoverFromIframeLockInterrupt();
        return;
      }
      handlePlaybackError(t('soundcloudSlow'), { provider: 'soundcloud', isTimeout: true });
    }
  }, timeoutMs);
}

function onSoundCloudReady(widget, initialAutoplay, resumeAt = null, initialTarget = 0) {
  if (!isSoundCloudMedia() || scWidget !== widget) return;
  if (scLoadTimer) {
    clearTimeout(scLoadTimer);
    scLoadTimer = null;
  }

  playerReady = true;
  scReady = true;
  pendingAutoplay = false;
  lastMuted = null;
  lastPlayState = null;

  try {
    widget.setVolume(scMuted ? 0 : volumePercent());
  } catch {
    // Ignore; volume can be applied later.
  }

  const hasExplicitResume = resumeAt !== null && resumeAt !== undefined && Number.isFinite(resumeAt) && resumeAt >= 0;
  const start = computeTrackStartPosition({
    hasExplicitResume,
    resumeAt,
    isHost: isHost(),
    initialTarget,
    currentTarget: targetPosition(),
  });
  const guestPaused = !isHost() && guestLocalPause;
  const hostPaused = isHost() && hostExplicitPause;
  const wantsPlay = Boolean(room?.playback?.playing || initialAutoplay) && !guestPaused && !hostPaused;
  suppressSyncUntil = Date.now() + 1200;

  scStartPosition = start;
  setSoundCloudPosition(start, true);
  try {
    if (start > 1) widget.seekTo(Math.round(start * 1000));
    if (wantsPlay) {
      scAwaitingRealProgress = true;
      scPlayStartedAt = Date.now();
      scLastProgressAt = Date.now();
      scLastProgressPos = start;
      if (scLoadedPlaylistId && scCurrentPlaylistIndex >= 0) {
        scPlayedPlaylistIndices.add(scCurrentPlaylistIndex);
      }
      widget.play();
    } else {
      widget.pause();
    }
  } catch {
    // The play prompt remains available if the browser blocks autoplay.
  }

  querySoundCloudMetadata(widget);

  els.playerPlaceholder.classList.add('is-hidden');
  syncMediaSessionMetadata(room?.nowPlaying);
  syncMediaSessionHandlers();
  syncMediaSessionPlaybackState({ transitioning: wantsPlay });
  syncMediaSessionPosition(true);
  syncWakeLock({ transitioning: wantsPlay });
  updatePlayerChrome();
  updateProgress();
  prefetchNextTrack();
}

function onSoundCloudPlay(widget, event) {
  if (!isSoundCloudMedia()) {
    try {
      (widget || scWidget)?.pause?.();
    } catch {
      // Ignore errors pausing a parked widget.
    }
    return;
  }
  const activeWidget = widget || scWidget;
  const wrongSound = isWrongSoundCloudEvent(event);
  const host = isHost();
  const optimisticPlaying = optimisticPlayUntil > Date.now();
  const recentExplicitHostPause = Boolean(host && hostExplicitPause && !optimisticPlaying);
  const unwantedPlaylistPlay = Boolean(
    scLoadedPlaylistId
    && (
      scEnded
      || scPendingSkipIndex !== null
      || (!host && (!room?.playback?.playing || guestLocalPause))
    ),
  );
  if (recentExplicitHostPause || unwantedPlaylistPlay) {
    // Suppress unwanted SoundCloud playlist auto-advance to index+1 after
    // FINISH or while paused/reordered, and ignore stale PLAY races after
    // explicit host pause without blocking host click-to-resume before RTT.
    try {
      activeWidget?.pause?.();
    } catch {
      // Ignore errors pausing unwanted play.
    }
    return;
  }
  if (wrongSound) {
    // Distinguish a stale in-flight PLAY from a previous/auto-advanced track
    // (after widget.skip(targetIndex) already moved l.getCurrentSound() to
    // scExpectedSoundId) from widget-9.js genuinely drifting onto another track
    // (e.g. O() -> playNext() on a dynamically geo-blocked/no-stream track).
    // Calling widget.pause() blindly here would pause the newly targeted track,
    // whereas checking FIFO-ordered getCurrentSound() only pauses genuine drift.
    if (scLoadedPlaylistId && activeWidget && typeof activeWidget.getCurrentSound === 'function') {
      const loadToken = scLoadToken;
      const expectedAtEvent = scExpectedSoundId;
      try {
        activeWidget.getCurrentSound((cur) => {
          if (
            !isSoundCloudMedia()
            || scWidget !== activeWidget
            || loadToken !== scLoadToken
            || !expectedAtEvent
            || scExpectedSoundId !== expectedAtEvent
          ) {
            return;
          }
          const curId = Number(cur?.id);
          if (Number.isFinite(curId) && curId > 0 && curId !== expectedAtEvent) {
            try {
              activeWidget.pause();
            } catch {
              // Ignore errors pausing drifted playlist track.
            }
          }
        });
      } catch {
        // Ignore getCurrentSound errors.
      }
    }
    return;
  }

  if (scPendingSkipSeek !== null && activeWidget) {
    const seekTarget = scPendingSkipSeek;
    scPendingSkipSeek = null;
    setSoundCloudPosition(seekTarget, true);
    scStartPosition = seekTarget;
    scLastProgressPos = seekTarget;
    try {
      activeWidget.seekTo(Math.round(seekTarget * 1000));
    } catch {
      // Ignore seek errors right after skip.
    }
  }

  clearScPauseReportTimer();
  clearScResumeTimer();
  clearScPostUnlockTimer();
  scPlaying = true;
  scEnded = false;
  scPositionAt = performance.now();
  hostExplicitPause = false;
  scUserPauseRequested = false;

  const synthetic = isSoundCloudSyntheticPlay(event, { hasRealProgress: scHasRealProgress });
  if (synthetic) {
    // SoundCloud emits a synthetic PLAY (loadedProgress: 0, currentPosition: 0)
    // before any bytes load. Hold off clearing pendingIframeReloadOnVisible,
    // hostInterruptedPause, or wall-clock extrapolating until real PLAY_PROGRESS
    // confirms audio is decoding (so OOPIF MediaLoadDeferrer freezes are caught).
    scAwaitingRealProgress = true;
    if (!scPlayStartedAt) scPlayStartedAt = Date.now();
    scLastProgressAt = Date.now();
    if (scLastProgressPos < 0) scLastProgressPos = scPosition;
    const holdSynthetic = Boolean(host ? !hostExplicitPause : (room?.playback?.playing && !guestLocalPause));
    syncMediaSessionPlaybackState({ transitioning: holdSynthetic });
    updatePlayerChrome();
    updateProgress();
    syncWakeLock({ transitioning: holdSynthetic });
    return;
  }

  scAwaitingRealProgress = false;
  scHasRealProgress = true;
  scLastProgressAt = Date.now();
  hasStarted = true;
  hostInterruptedPause = false;
  pendingIframeReloadOnVisible = false;
  clearOptimisticPlay();
  if (isHost()) reportPlayback(true);
  syncMediaSessionPlaybackState();
  updatePlayerChrome();
  updateProgress();
  syncWakeLock();
  audioKeepalive.onPlaybackResumed();
}

function onSoundCloudPause(widget, event) {
  if (!isSoundCloudMedia()) return;
  if (scPlaying && !scAwaitingRealProgress) {
    scPosition = Math.max(0, scPosition + (performance.now() - scPositionAt) / 1000);
  }
  scPlaying = false;
  scAwaitingRealProgress = false;
  scPositionAt = performance.now();
  // SoundCloud can emit a pause while Chrome is refusing the first
  // autoplay, and it always emits a pause at relativePosition === 1 right
  // before FINISH. Classify explicit, hidden-interrupt (even before 1.5s),
  // and confirmed visible pauses separately so early hidden pauses still recover.
  const userRequested = scUserPauseRequested || hostExplicitPause;
  scUserPauseRequested = false;
  clearScPauseReportTimer();
  clearScResumeTimer();
  clearScPostUnlockTimer();
  const itemId = room?.nowPlaying?.id || '';
  const endingNow = Boolean(
    scEnded || (itemId && (skipGuard === itemId || pendingEndedItemId === itemId)),
  );
  const eventPos = Number.isFinite(event?.currentPosition) ? event.currentPosition / 1000 : -1;
  const eventRel = Number(event?.relativePosition);
  const nearEnd = (Number.isFinite(eventRel) && eventRel >= 0.98)
    || (scDuration > 0 && (scPosition >= scDuration - 3 || eventPos >= scDuration - 3))
    || (scIsPreview && scPosition >= 26 && scPosition <= 33);
  const scheduleScInterruptRecovery = (asHost) => {
    const wasHiddenPause = document.hidden;
    const targetEpoch = wasHiddenPause ? hiddenEpoch : visibleEpoch;
    const shouldAttemptResume = wasHiddenPause
      ? (hiddenEpoch > 0 && scHiddenResumeEpoch < hiddenEpoch)
      : (visibleEpoch > 0 && scUnlockResumeEpoch < visibleEpoch);
    // Defer 150ms so a pre-FINISH pause or a transient widget.skip(sameIndex)
    // interrupted PAUSE -> PLAY pair cancels this timer without dirtying
    // hostInterruptedPause / pendingIframeReloadOnVisible or restarting an ended track.
    scResumeTimer = setTimeout(() => {
      scResumeTimer = null;
      if (
        !isSoundCloudMedia()
        || scWidget !== widget
        || scPlaying
        || scEnded
        || room?.nowPlaying?.id !== itemId
        || !room?.playback?.playing
        || (asHost ? hostExplicitPause : guestLocalPause)
        || (itemId && (skipGuard === itemId || pendingEndedItemId === itemId))
      ) {
        return;
      }
      if (asHost) hostInterruptedPause = true;
      if (document.hidden) {
        pendingIframeReloadOnVisible = true;
      }
      if (!shouldAttemptResume) return;
      if (wasHiddenPause) scHiddenResumeEpoch = targetEpoch;
      else scUnlockResumeEpoch = targetEpoch;
      if (!scHasRealProgress) {
        scAwaitingRealProgress = true;
        scPlayStartedAt = Date.now();
        scLastProgressAt = Date.now();
        if (scLastProgressPos < 0) scLastProgressPos = scPosition;
      }
      try {
        if (scPendingSkipIndex !== null && typeof widget.skip === 'function') {
          const targetIdx = scPendingSkipIndex;
          scPendingSkipIndex = null;
          scPlayedPlaylistIndices.add(targetIdx);
          widget.skip(targetIdx);
          querySoundCloudMetadata(widget);
        } else {
          widget.play();
        }
      } catch {
        // Ignore; foreground recovery will resume.
      }
    }, 150);
    if (!document.hidden && isRecentlyHidden()) {
      clearScPostUnlockTimer();
      scPostUnlockTimer = setTimeout(() => {
        scPostUnlockTimer = null;
        if (
          !document.hidden
          && isSoundCloudMedia()
          && scWidget === widget
          && room?.nowPlaying?.id === itemId
          && room?.playback?.playing
          && !(asHost ? hostExplicitPause : guestLocalPause)
          && !mediaPlaying()
          && !scEnded
        ) {
          recoverFromIframeLockInterrupt();
        }
      }, 1200);
    }
  };

  const pauseAction = classifySoundCloudPause({
    isHost: isHost(),
    userRequested,
    hasStarted,
    playbackConfirmed: scPlaybackConfirmed,
    endingNow,
    nearEnd,
    hidden: document.hidden,
    recentlyHidden: isRecentlyHidden(),
    roomPlaying: Boolean(room?.playback?.playing),
    guestLocalPause,
  });

  if (pauseAction === 'report-explicit') {
    reportPlayback(false, { explicit: true });
  } else if (pauseAction === 'recover-interrupt') {
    scheduleScInterruptRecovery(isHost());
  } else if (pauseAction === 'report-deferred') {
    const deferMs = nearEnd ? 1200 : 600;
    scPauseReportTimer = setTimeout(() => {
      scPauseReportTimer = null;
      if (
        !isSoundCloudMedia()
        || scWidget !== widget
        || !isHost()
        || scPlaying
        || scEnded
        || document.hidden
        || isRecentlyHidden()
        || room?.nowPlaying?.id !== itemId
        || (itemId && (skipGuard === itemId || pendingEndedItemId === itemId))
      ) {
        return;
      }
      reportPlayback(false);
    }, deferMs);
  }
  const recoveringInterrupt = pauseAction === 'recover-interrupt';
  const endTransitioning = Boolean(
    nearEnd
    && !userRequested
    && room?.playback?.playing
    && !(isHost() ? hostExplicitPause : guestLocalPause)
    && (room?.queue?.length || 0) > 0,
  );
  const holdTransition = recoveringInterrupt || endTransitioning;
  syncMediaSessionPlaybackState({ transitioning: holdTransition });
  updatePlayerChrome();
  updateProgress();
  syncWakeLock({ transitioning: holdTransition });
}

function onSoundCloudProgress(event) {
  if (!event || !Number.isFinite(event.currentPosition)) return;
  const itemId = room?.nowPlaying?.id || '';
  if (scEnded || (itemId && (skipGuard === itemId || pendingEndedItemId === itemId))) return;
  if (isWrongSoundCloudEvent(event)) return;

  if (scPendingSkipSeek !== null && scWidget) {
    const seekTarget = scPendingSkipSeek;
    scPendingSkipSeek = null;
    setSoundCloudPosition(seekTarget, true);
    scStartPosition = seekTarget;
    scLastProgressPos = seekTarget;
    try {
      scWidget.seekTo(Math.round(seekTarget * 1000));
    } catch {
      // Ignore seek error right after skip.
    }
    return;
  }

  const pos = event.currentPosition / 1000;
  const accepted = setSoundCloudPosition(pos);
  if (!accepted) return;

  // Confirm real playback only when currentPosition genuinely advances
  // (OOPIF MediaLoadDeferrer freezes stay pinned at currentPosition === 0,
  // and mid-track stalls that keep emitting unchanged currentPosition must not
  // reset scLastProgressAt and blind the stall watchdog).
  const advanced = scPosition > 0.05 && (
    scLastProgressPos >= 0
      ? scPosition >= scLastProgressPos + 0.05
      : scPosition >= scStartPosition + 0.05
  );

  if (advanced) {
    scLastProgressPos = scPosition;
    scLastProgressAt = Date.now();
    if (scPosition >= scStartPosition + 10) {
      scStallRecoveryCount = 0;
    }
    if (
      !scPlaying
      && room?.playback?.playing
      && !(isHost() && hostExplicitPause)
      && (isHost() || !guestLocalPause)
    ) {
      scPlaying = true;
      scPositionAt = performance.now();
    }
    if (!scHasRealProgress || scAwaitingRealProgress) {
      scHasRealProgress = true;
      scAwaitingRealProgress = false;
      hasStarted = true;
      hostInterruptedPause = false;
      pendingIframeReloadOnVisible = false;
      clearOptimisticPlay();
      if (isHost() && scPlaying) reportPlayback(true);
      syncMediaSessionPlaybackState();
      updatePlayerChrome();
      syncWakeLock();
      audioKeepalive.onPlaybackResumed();
    }
  } else if (
    (scAwaitingRealProgress && (scLastProgressPos < 0 || scPosition < scLastProgressPos))
    || (!scAwaitingRealProgress && scLastProgressPos >= 0 && scPosition < scLastProgressPos - 0.5)
  ) {
    // Re-anchor to seek landing timestamp (e.g. 44.9s for a 45s seek, or an
    // accepted backward seek) without touching scLastProgressAt so only real
    // forward advancement confirms playback or resets the stall watchdog.
    scLastProgressPos = scPosition;
  }

  if (scHasRealProgress && scPosition >= scStartPosition + 1.5) {
    scPlaybackConfirmed = true;
  }
  if (scDuration > 0 && scDuration - scPosition < 60) {
    prefetchNextTrack();
  }
  syncMediaSessionPosition(false);
}

function onSoundCloudSeek(widget) {
  const itemId = room?.nowPlaying?.id || '';
  const prevPos = mediaTime();
  // SoundCloud's widget automatically rewinds to 0 right after (or just before)
  // FINISH; never treat that rewind as a user seek or emit playback:update(false)
  // while a pause defer is pending or after playback:skip has advanced the room.
  if (scEnded || (itemId && (skipGuard === itemId || pendingEndedItemId === itemId))) return;
  try {
    widget.getPosition((value) => {
      if (
        !isSoundCloudMedia()
        || scWidget !== widget
        || scEnded
        || room?.nowPlaying?.id !== itemId
        || (itemId && (skipGuard === itemId || pendingEndedItemId === itemId))
      ) {
        return;
      }
      const position = Number(value);
      const seconds = Number.isFinite(position) ? position / 1000 : NaN;
      const nearEndBeforeSeek = (scDuration > 0 && prevPos >= scDuration - 4)
        || (scIsPreview && prevPos >= 26)
        || (!scPlaying && prevPos >= 26 && prevPos <= 33);
      if (
        Number.isFinite(seconds)
        && seconds < 1.5
        && (scPauseReportTimer || nearEndBeforeSeek || (!scPlaying && (document.hidden || hostInterruptedPause)))
      ) {
        return;
      }
      if (Number.isFinite(seconds)) {
        setSoundCloudPosition(seconds, true);
        scStartPosition = Math.min(scStartPosition, seconds);
        scLastProgressPos = seconds;
      }
      updateProgress();
      if (
        isHost()
        && hasStarted
        && !scPauseReportTimer
        && (mediaPlaying() || (!document.hidden && !isRecentlyHidden() && !hostInterruptedPause))
      ) {
        reportPlayback(mediaPlaying());
      }
    });
  } catch {
    // Ignore.
  }
}

function onSoundCloudFinish(event) {
  if (!isSoundCloudMedia()) return;
  if (isWrongSoundCloudEvent(event)) return;
  clearScPauseReportTimer();
  clearScResumeTimer();
  clearScPostUnlockTimer();
  const eventPos = Number.isFinite(event?.currentPosition) ? event.currentPosition / 1000 : 0;
  const current = Math.max(mediaTime(), eventPos);
  const premature = isPrematureTrackEnd({
    currentTime: current,
    duration: scDuration,
    durationHint: 0,
    hasStarted,
    hidden: document.hidden,
  });
  const confirmedPreview = Boolean(
    scIsPreview
    || (Number(event?.relativePosition) >= 0.98 && scPlaybackConfirmed && current >= 27 && current <= 33),
  );
  scPlaying = false;
  scAwaitingRealProgress = false;
  scEnded = true;
  clearOptimisticPlay();
  if (shouldIgnoreIframeEnd({
    premature,
    hidden: document.hidden,
    recentlyHidden: isRecentlyHidden(),
    hasStarted,
    provider: 'soundcloud',
    currentTime: current,
    confirmedPreview,
  })) {
    syncMediaSessionPlaybackState();
    updatePlayerChrome();
    updateProgress();
    syncWakeLock();
    if (document.hidden || isRecentlyHidden()) recoverFromIframeLockInterrupt();
    return;
  }
  const hasNextTrack = Boolean((room?.queue?.length || 0) > 0);
  // Stop playlist widget auto-advance to index+1 immediately; Jukebox drives
  // the room queue order (including shuffles, reorders, and cross-provider hops).
  if (scLoadedPlaylistId && scWidget) {
    try {
      scWidget.pause();
    } catch {
      // Ignore errors pausing after playlist track end.
    }
  }
  syncMediaSessionPlaybackState({ transitioning: hasNextTrack });
  syncWakeLock({ transitioning: hasNextTrack, trackEnded: true });
  if (isHost()) handleEnded();
  updatePlayerChrome();
  updateProgress();
}

function onPlayerReady() {
  if (!player || !isYouTubeMedia()) return;
  if (ytLoadTimer) {
    clearTimeout(ytLoadTimer);
    ytLoadTimer = null;
  }
  if (!room?.nowPlaying || room.nowPlaying.provider !== 'youtube') return;
  if (currentVideoId !== room.nowPlaying.sourceId) {
    ytPlayerInitialized = true;
    ytAwaitingVideoSwitch = false;
    playerReady = true;
    syncPlayer();
    return;
  }
  ytPlayerInitialized = true;
  ytAwaitingVideoSwitch = false;
  playerReady = true;
  hasStarted = false;

  try {
    if (player.getVideoData?.()?.isLive === true) {
      ytIsLive = true;
    }
    player.setVolume(volumePercent());
    const wantMuted = !wantAudible() || autoMuted;
    if (!wantMuted) {
      if (player.isMuted?.()) applyYouTubeMute(false);
      else lastObservedYtMuted = false;
    } else if (!player.isMuted?.()) {
      applyYouTubeMute(true);
    } else {
      lastObservedYtMuted = true;
    }
  } catch {
    // Ignore — the player is still usable.
  }

  if (!room?.nowPlaying) return;
  const explicitStart = ytPendingStart;
  ytPendingStart = null;
  const start = ytIsLive ? 0 : (explicitStart !== null ? explicitStart : targetPosition());
  const guestPaused = !isHost() && guestLocalPause;
  const shouldPlay = Boolean(room.playback?.playing || pendingAutoplay) && !guestPaused;
  pendingAutoplay = false;

  try {
    if (!ytIsLive && Math.abs((player.getCurrentTime() || 0) - start) > 2.5) {
      player.seekTo(start, true);
    }
    if (shouldPlay) player.playVideo();
    else player.pauseVideo();
  } catch {
    // Seek/play can fail before the video is ready; the verification below retries.
  }

  if (shouldPlay) {
    scheduleYouTubeAutoplayNudge(currentVideoId, 0);
  }

  suppressSyncUntil = Date.now() + 1400;
  els.playerPlaceholder.classList.add('is-hidden');
  syncMediaSessionMetadata(room.nowPlaying);
  syncMediaSessionHandlers();
  syncMediaSessionPlaybackState({ transitioning: shouldPlay });
  syncMediaSessionPosition(true);
  renderNow();
  updatePlayerChrome();
  updateProgress();
}

function onPlayerStateChange(event) {
  if (!isYouTubeMedia()) {
    if (player && event?.data === 1) {
      try {
        player.pauseVideo();
      } catch {
        // Ignore errors pausing a parked YouTube player.
      }
    }
    return;
  }
  if (!player || !room?.nowPlaying) return;

  const loadedId = ytLoadedVideoId();
  if (loadedId && currentVideoId && loadedId !== currentVideoId) {
    // Stale event from the previous video before loadVideoById finished switching.
    return;
  }
  if (ytAwaitingVideoSwitch) {
    if (loadedId === currentVideoId || (!loadedId && (event.data === 1 || event.data === 3 || event.data === 5))) {
      ytAwaitingVideoSwitch = false;
      playerReady = true;
      if (ytSwitchTimer) {
        clearTimeout(ytSwitchTimer);
        ytSwitchTimer = null;
      }
    } else if (event.data === 0 || event.data === 2) {
      return;
    }
  }
  if (!playerReady) return;

  try {
    if (player.getVideoData?.()?.isLive === true) ytIsLive = true;
  } catch {
    // Ignore.
  }

  if (event.data === 1) {
    clearYtPostUnlockTimer();
    hasStarted = true;
    pendingIframeReloadOnVisible = false;
    audioKeepalive.onPlaybackResumed();
  } else if (event.data === 0) {
    clearYtPostUnlockTimer();
  }

  if (isHost()) {
    if (event.data === 1) {
      hostExplicitPause = false;
      hostInterruptedPause = false;
      clearOptimisticPlay();
      reportPlayback(true);
    } else if (event.data === 2) {
      clearOptimisticPlay();
      if (hasStarted) {
        if (hostExplicitPause || (!document.hidden && !isRecentlyHidden())) {
          clearYtPostUnlockTimer();
          reportPlayback(false, { explicit: hostExplicitPause });
        } else {
          // Hidden/lock-screen pause on YouTube iframe: do not pause all guests.
          hostInterruptedPause = true;
          if (document.hidden) {
            pendingIframeReloadOnVisible = true;
          }
          const itemId = room.nowPlaying.id || '';
          const pausedVideoId = currentVideoId;
          if (room.playback?.playing) {
            const shouldAttemptResume = document.hidden
              ? (hiddenEpoch > 0 && ytHiddenResumeEpoch < hiddenEpoch)
              : (visibleEpoch > 0 && ytUnlockResumeEpoch < visibleEpoch);
            if (shouldAttemptResume) {
              if (document.hidden) ytHiddenResumeEpoch = hiddenEpoch;
              else ytUnlockResumeEpoch = visibleEpoch;
              try {
                player.playVideo();
              } catch {
                // Ignore; foreground recovery will resume.
              }
            }
          }
          if (!document.hidden && isRecentlyHidden() && room.playback?.playing && safePlayerState() !== 1) {
            clearYtPostUnlockTimer();
            // Allow >300ms for a real YouTube iframe on slower connections to
            // transition 2 -> 3 -> 1 before treating it as stuck and rebuilding.
            ytPostUnlockTimer = setTimeout(() => {
              ytPostUnlockTimer = null;
              if (
                !document.hidden
                && isYouTubeMedia()
                && currentVideoId === pausedVideoId
                && room?.nowPlaying?.id === itemId
                && room?.playback?.playing
                && !hostExplicitPause
                && safePlayerState() === 2
              ) {
                recoverFromIframeLockInterrupt();
              }
            }, 1200);
          }
        }
      }
    } else if (event.data === 0) {
      clearOptimisticPlay();
      const current = mediaTime();
      const premature = isPrematureTrackEnd({
        currentTime: current,
        duration: mediaDuration(),
        durationHint: 0,
        hasStarted,
        hidden: document.hidden,
      });
      if (shouldIgnoreIframeEnd({
        premature,
        hidden: document.hidden,
        recentlyHidden: isRecentlyHidden(),
        hasStarted,
        provider: 'youtube',
        currentTime: current,
      })) {
        if (document.hidden || isRecentlyHidden()) recoverFromIframeLockInterrupt();
      } else {
        const hasNextTrack = Boolean((room?.queue?.length || 0) > 0);
        syncMediaSessionPlaybackState({ transitioning: hasNextTrack });
        syncWakeLock({ transitioning: hasNextTrack, trackEnded: true });
        handleEnded();
        updatePlayerChrome();
        updateProgress();
        return;
      }
    }
  } else if (event.data === 2) {
    if (
      hasStarted
      && !guestLocalPause
      && room.playback?.playing
      && (document.hidden || isRecentlyHidden())
    ) {
      if (document.hidden) {
        pendingIframeReloadOnVisible = true;
      }
      const itemId = room.nowPlaying.id || '';
      const pausedVideoId = currentVideoId;
      const shouldAttemptResume = document.hidden
        ? (hiddenEpoch > 0 && ytHiddenResumeEpoch < hiddenEpoch)
        : (visibleEpoch > 0 && ytUnlockResumeEpoch < visibleEpoch);
      if (shouldAttemptResume) {
        if (document.hidden) ytHiddenResumeEpoch = hiddenEpoch;
        else ytUnlockResumeEpoch = visibleEpoch;
        try {
          player.playVideo();
        } catch {
          // Ignore; foreground recovery will resume.
        }
      }
      if (!document.hidden && isRecentlyHidden() && safePlayerState() !== 1) {
        clearYtPostUnlockTimer();
        ytPostUnlockTimer = setTimeout(() => {
          ytPostUnlockTimer = null;
          if (
            !document.hidden
            && isYouTubeMedia()
            && currentVideoId === pausedVideoId
            && room?.nowPlaying?.id === itemId
            && room?.playback?.playing
            && !guestLocalPause
            && safePlayerState() === 2
          ) {
            recoverFromIframeLockInterrupt();
          }
        }, 1200);
      }
    }
  } else if (event.data === 0) {
    const hasNextTrack = Boolean((room?.queue?.length || 0) > 0);
    syncMediaSessionPlaybackState({ transitioning: hasNextTrack });
    updatePlayerChrome();
    updateProgress();
    syncWakeLock({ transitioning: hasNextTrack, trackEnded: true });
    return;
  }

  syncMediaSessionPlaybackState();
  syncMediaSessionPosition(false);
  updatePlayerChrome();
  updateProgress();
  syncWakeLock();
}

function onPlayerError(event) {
  if (!isYouTubeMedia() || !player) return;
  const loadedId = ytLoadedVideoId();
  if (loadedId && currentVideoId && loadedId !== currentVideoId) return;
  if (ytLoadTimer) {
    clearTimeout(ytLoadTimer);
    ytLoadTimer = null;
  }
  const messages = {
    2: t('videoInvalid'),
    5: t('videoNotEmbeddable'),
    100: t('videoPrivate'),
    101: t('videoEmbedBlocked'),
    150: t('videoEmbedBlocked'),
  };
  handlePlaybackError(messages[event.data] || t('videoFailed'), {
    provider: 'youtube',
    errorCode: event.data,
  });
}

function handlePlaybackError(message, { provider = mediaProvider, errorCode = 0, isTimeout = false } = {}) {
  const itemId = room?.nowPlaying?.id || '';
  const recentlyHidden = isRecentlyHidden();
  const allowSkip = shouldSkipOnIframeError({
    provider,
    errorCode,
    hasStarted,
    hidden: document.hidden,
    recentlyHidden,
    isTimeout,
  });

  if (!allowSkip) {
    if (document.hidden || recentlyHidden) {
      recoverFromIframeLockInterrupt();
    } else {
      toast(message, { error: true });
    }
    return;
  }

  if (isHost() && itemId) {
    toast(`${message} ${t('skipping')}`, { error: true });
    if (skipGuard !== itemId) {
      skipGuard = itemId;
      setTimeout(() => {
        if (skipGuard !== itemId) return;
        skipGuard = '';
        if (document.hidden || isRecentlyHidden()) {
          recoverFromIframeLockInterrupt();
          return;
        }
        if (room?.nowPlaying?.id === itemId) {
          socket.emit('playback:skip', { itemId });
        }
      }, 1600);
    }
  } else {
    toast(message, { error: true });
  }
}

function handleEnded() {
  clearScPauseReportTimer();
  clearEndedRetryTimer();
  const itemId = room?.nowPlaying?.id || '';
  if (!itemId || skipGuard === itemId) return;
  if (!connected) {
    pendingEndedItemId = itemId;
    if (socketStarted && !socket.connected) socket.connect();
    return;
  }
  if (endedRetryItemId !== itemId) {
    endedRetryItemId = itemId;
    endedRetryCount = 0;
  }
  skipGuard = itemId;
  pendingEndedItemId = itemId;
  socket.timeout(8000).emit('playback:skip', { itemId }, (error, response) => {
    if (error) {
      if (skipGuard === itemId) skipGuard = '';
      if (isHost() && room?.nowPlaying?.id === itemId && pendingEndedItemId === itemId) {
        if (!socket.connected) {
          if (socketStarted) socket.connect();
          return;
        }
        if (endedRetryCount < 3) {
          const delays = [1500, 3000, 5000];
          const delay = delays[endedRetryCount] || 5000;
          endedRetryCount += 1;
          clearEndedRetryTimer();
          endedRetryTimer = setTimeout(() => {
            endedRetryTimer = null;
            if (isHost() && room?.nowPlaying?.id === itemId && pendingEndedItemId === itemId) {
              handleEnded();
            }
          }, delay);
        }
      }
    } else if (!response?.ok) {
      if (skipGuard === itemId) skipGuard = '';
      if (pendingEndedItemId === itemId) pendingEndedItemId = '';
      endedRetryCount = 0;
      toast(response?.error || t('advanceFailed'), { error: true });
    } else if (pendingEndedItemId === itemId) {
      pendingEndedItemId = '';
      endedRetryCount = 0;
    }
  });
  setTimeout(() => {
    if (skipGuard === itemId) skipGuard = '';
  }, 4000);
}

function safePlayerState() {
  if (!player || !playerReady) return -1;
  try {
    return player.getPlayerState();
  } catch {
    return -1;
  }
}

function syncPlayer() {
  if (!room?.nowPlaying) return;
  const item = room.nowPlaying;

  if (isNativeMedia()) {
    if (nativeCurrentKey !== mediaKeyFor(item)) {
      loadNativeTrack(item);
      return;
    }
    if (!playerReady) return;
    applyRemotePlayback();
    return;
  }

  if (item.provider === 'soundcloud') {
    if (!isSoundCloudMedia() || !scWidget) {
      rebuildPlayer();
      return;
    }
    if (!playerReady) return;
    const key = item.sourceId || item.sourceUrl;
    if (currentSoundCloudKey !== key) {
      loadNativeTrack(item);
      return;
    }
    applyRemotePlayback();
    return;
  }

  if (!isYouTubeMedia() || !player) {
    rebuildPlayer();
    return;
  }
  if (!playerReady) return;

  if (currentVideoId !== item.sourceId) {
    loadNativeTrack(item);
    return;
  }

  applyRemotePlayback();
}

function applyRemotePlayback() {
  if (!playerReady || !room?.nowPlaying) return;
  if (isHost()) return;
  if (Date.now() < suppressSyncUntil) return;

  const pb = room.playback;
  const target = targetPosition();
  const now = Date.now();
  const canDriftSeek = now - lastGuestSeekAt >= 6000;

  if (isNativeMedia()) {
    if (!els.nativeAudio) return;
    const current = mediaTime();
    const duration = mediaDuration();
    const playing = mediaPlaying();
    const buffering = !els.nativeAudio.paused && (els.nativeAudio.readyState < 3 || els.nativeAudio.seeking);
    if (pb?.playing) {
      if (!guestLocalPause) {
        if (els.nativeAudio.ended) {
          // Do not rewind and replay a finished guest track while waiting for
          // the host to advance; only restart if the host seeked backwards.
          if (duration > 0 && target < duration - 4) {
            mediaSeek(target);
            lastGuestSeekAt = now;
            attemptNativePlay();
          }
        } else if (!playing) {
          if (Math.abs(current - target) > 1.5) {
            mediaSeek(target);
            lastGuestSeekAt = now;
          }
          attemptNativePlay();
        } else if (!buffering && Math.abs(current - target) > 2.5 && (canDriftSeek || Math.abs(current - target) > 15)) {
          mediaSeek(target);
          lastGuestSeekAt = now;
        }
        syncNativeVideo(false);
      }
    } else {
      if (playing) els.nativeAudio.pause();
      pauseNativeVideo();
      if (!els.nativeAudio.ended && Math.abs(current - target) > 1.5) mediaSeek(target);
    }
    applyMutePreference();
    syncAudioKeepalive();
    return;
  }

  if (isSoundCloudMedia()) {
    if (!scReady || !scWidget) return;
    const current = mediaTime();
    try {
      if (pb?.playing) {
        if (!guestLocalPause) {
          if (scAwaitingRealProgress) {
            // Waiting for real PLAY_PROGRESS after synthetic PLAY or skip:
            // never overwrite scPosition or spam seekTo() on a deferred iframe;
            // let the stall watchdog and onPageVisible() recover if frozen.
            applyMutePreference();
            syncAudioKeepalive();
            return;
          }
          if (scEnded) {
            if (scDuration > 0 && target < scDuration - 4) {
              scEnded = false;
              setSoundCloudPosition(target, true);
              scLastProgressPos = target;
              scLastProgressAt = Date.now();
              if (scPendingSkipIndex !== null) {
                scPendingSkipSeek = target;
              } else {
                scWidget.seekTo(Math.round(target * 1000));
              }
              lastGuestSeekAt = now;
              mediaPlay();
            }
          } else if (!scPlaying) {
            if (Math.abs(current - target) > 1.5) {
              setSoundCloudPosition(target, true);
              scLastProgressPos = target;
              scLastProgressAt = Date.now();
              if (scPendingSkipIndex !== null) {
                scPendingSkipSeek = target;
              } else {
                scWidget.seekTo(Math.round(target * 1000));
              }
              lastGuestSeekAt = now;
            }
            mediaPlay();
          } else if (Math.abs(current - target) > 2.5 && (canDriftSeek || Math.abs(current - target) > 15)) {
            setSoundCloudPosition(target, true);
            scLastProgressPos = target;
            scLastProgressAt = Date.now();
            scWidget.seekTo(Math.round(target * 1000));
            lastGuestSeekAt = now;
          }
        }
      } else {
        if (scPlaying || scAwaitingRealProgress) {
          scAwaitingRealProgress = false;
          scWidget.pause();
        }
        if (!scEnded && Math.abs(current - target) > 1.5) {
          setSoundCloudPosition(target, true);
          scLastProgressPos = target;
          scLastProgressAt = Date.now();
          if (scPendingSkipIndex !== null) {
            scPendingSkipSeek = target;
          } else {
            scWidget.seekTo(Math.round(target * 1000));
          }
        }
      }
    } catch {
      return;
    }
    applyMutePreference();
    syncAudioKeepalive();
    return;
  }

  if (!isYouTubeMedia() || ytAwaitingVideoSwitch) return;
  const loadedId = ytLoadedVideoId();
  if (loadedId && currentVideoId && loadedId !== currentVideoId) return;

  const state = safePlayerState();
  if (state === -1) return;

  try {
    const current = player.getCurrentTime() || 0;
    const duration = mediaDuration();
    if (pb?.playing) {
      if (!guestLocalPause) {
        if (state === 1) {
          if (!ytIsLive && Math.abs(current - target) > 2.5 && (canDriftSeek || Math.abs(current - target) > 15)) {
            player.seekTo(target, true);
            lastGuestSeekAt = now;
          }
        } else if (state === 2 || state === 5) {
          if (!ytIsLive && Math.abs(current - target) > 1.5) {
            player.seekTo(target, true);
            lastGuestSeekAt = now;
          }
          player.playVideo();
        } else if (state === 0 && !ytIsLive && duration > 0 && target < duration - 4) {
          player.seekTo(target, true);
          lastGuestSeekAt = now;
          player.playVideo();
        }
      }
    } else {
      if (state === 1) player.pauseVideo();
      if (!ytIsLive && state !== 0 && Math.abs(current - target) > 1.5) {
        player.seekTo(target, true);
      }
    }
  } catch {
    // The player may not be ready; periodic sync will try again.
    return;
  }

  applyMutePreference();
  syncAudioKeepalive();
}

function applyMutePreference() {
  if (!playerReady) return;
  const desiredMuted = !wantAudible() || autoMuted;

  if (isNativeMedia()) {
    if (!els.nativeAudio) return;
    els.nativeAudio.volume = mediaVolume;
    if (els.nativeAudio.muted !== desiredMuted) els.nativeAudio.muted = desiredMuted;
    return;
  }

  if (isSoundCloudMedia()) {
    if (!scReady || !scWidget) return;
    if (desiredMuted !== scMuted) {
      scMuted = desiredMuted;
      try {
        scWidget.setVolume(desiredMuted ? 0 : volumePercent());
      } catch {
        // Ignore.
      }
    }
    return;
  }

  if (isHost()) return;

  try {
    if (!desiredMuted) {
      if (player.isMuted()) {
        applyYouTubeMute(false, { setVolume: true });
      }
    } else if (!player.isMuted()) {
      applyYouTubeMute(true);
    }
  } catch {
    // Ignore.
  }
}

function reportPlayback(playing, { explicit = false } = {}) {
  const itemId = room?.nowPlaying?.id || '';
  if (!isHost() || !joined || !playerReady || !itemId) return;
  if (isYouTubeMedia()) {
    if (ytAwaitingVideoSwitch) return;
    const loadedId = ytLoadedVideoId();
    if (loadedId && currentVideoId && loadedId !== currentVideoId) return;
  }
  if ((skipGuard && skipGuard === itemId) || (pendingEndedItemId && pendingEndedItemId === itemId)) return;
  const position = mediaTime();
  if (!Number.isFinite(position)) return;
  const payload = { playing: Boolean(playing), position, itemId };
  if (explicit) payload.explicit = true;
  socket.emit('playback:update', payload);
}

function destroyPlayer() {
  nativeLoadToken += 1;
  ensurePlayerToken += 1;
  ensuringPlayer = false;
  clearNativeRecoveryTimer();
  clearNativeBackgroundRetryTimer();
  clearIframeLockRecoveryTimer();
  clearNativePauseDeferTimer();
  clearNativeAbortRetryTimer();
  clearEndedRetryTimer();
  clearPipPauseTimer();
  clearYouTubeTimers();
  clearScResumeTimer();
  clearScPostUnlockTimer();
  clearScHydrateTimer();
  clearScPlaylistRefreshTimer();
  ytHiddenResumeEpoch = 0;
  ytUnlockResumeEpoch = 0;
  scHiddenResumeEpoch = 0;
  scUnlockResumeEpoch = 0;
  scHiddenStallNudgeEpoch = 0;
  scStallRecoveryCount = 0;
  disposeNativeHls();
  teardownLegacyIframes();

  // Clear engine flags before resetting <audio> so stray pause/error events
  // triggered by teardown are ignored.
  mediaEngine = null;
  mediaProvider = null;
  nativeAudioBoundToken = 0;
  nativeAudioBoundItemId = '';
  nativeCurrentKey = '';
  fallbackTargetKey = '';
  nativeDurationHint = 0;
  nativeHasVideo = false;
  nativeVideoUrl = '';
  nativePendingSeek = null;
  nativeUsingFallback = false;
  nativeLoading = false;
  nativeLastGoodTime = 0;
  nativeLastProgressAt = 0;
  nativeLastProgressTime = -1;
  nativeRecoveryCount = 0;
  nativeLastRecoveryPosition = null;
  nativeStableSince = 0;
  nativeBackgroundRetryStep = 0;
  pendingNativeRetryOnVisible = false;
  pendingNativePlayOnVisible = false;
  pendingIframeReloadOnVisible = false;
  hostInterruptedPause = false;
  scMuted = userExplicitMute || mediaVolume <= 0;
  scIsPreview = false;
  scConsecutiveOutliers = 0;
  scLastOutlier = 0;
  setSoundCloudPosition(0, true);
  scDuration = 0;
  playerReady = false;
  hasStarted = false;
  hostExplicitPause = false;
  clearOptimisticPlay();
  pendingAutoplay = false;
  skipGuard = '';
  lastMuted = null;
  lastPlayState = null;
  pillMode = null;
  stuckSince = 0;

  if (els.nativeAudio) {
    els.nativeAudio.pause();
    els.nativeAudio.removeAttribute('src');
    els.nativeAudio.load();
  }
  if (els.nativeVideo) {
    pauseNativeVideo();
    els.nativeVideo.hidden = true;
    els.nativeVideo.removeAttribute('src');
    els.nativeVideo.load();
  }

  hideAudioStage({ preserveSoundCloudHost: false });
  els.playerMount.hidden = false;
  els.playerFrame.classList.remove('is-guest', 'is-audio');
  els.playBtn.hidden = true;
  setVolumeControlVisible(false);
  els.soundBtn.hidden = true;
  if (els.miniSoundBtn) els.miniSoundBtn.hidden = true;
  setProgressSeekable(false);
}

function clearPlayer() {
  if (isAnyPipActive()) exitPip();
  stopCanvasPip();
  destroyPlayer();
  audioKeepalive.stop();
  guestLocalPause = false;
  pendingEndedItemId = '';
  endedRetryItemId = '';
  endedRetryCount = 0;
  syncMediaSessionMetadata(null);
  els.playerPlaceholder.classList.remove('is-hidden');
  els.progressRow.hidden = true;
  els.nowEyebrow.classList.remove('is-live');
  els.timeCurrent.textContent = '0:00';
  els.timeTotal.textContent = '0:00';
  els.progressFill.style.width = '0%';
  if (els.miniProgressFill) els.miniProgressFill.style.width = '0%';
  updateMiniPlayer();
  syncWakeLock();
}

function rebuildPlayer() {
  // Preserve desired audible preference across role-change rebuilds instead of
  // overwriting it from a transient auto-muted guest player.
  if (wantAudible() && (!autoMuted || hasUserGesture)) {
    pendingAudible = true;
    autoMuted = false;
  } else {
    pendingAudible = false;
  }
  destroyPlayer();
  if (room?.nowPlaying) {
    ensurePlayer();
  } else {
    els.playerPlaceholder.classList.remove('is-hidden');
  }
}

/* ------------------------------------------------------------------ */
/* player chrome                                                       */
/* ------------------------------------------------------------------ */

function syncSoundPromptButton(btn, mode, iconSize) {
  if (!btn) return;
  if (!mode) {
    btn.hidden = true;
    return;
  }
  const label = mode === 'sound' ? t('tapForSound') : t('tapToPlay');
  // Translated text goes in as a text node, never through innerHTML.
  btn.replaceChildren();
  btn.insertAdjacentHTML('beforeend', icon(mode === 'sound' ? 'mute' : 'play', iconSize));
  const soundLabel = document.createElement('span');
  soundLabel.textContent = label;
  btn.append(soundLabel);
  btn.hidden = false;
}

function updatePlayerChrome() {
  if (!room?.nowPlaying || !playerReady) {
    setVolumeControlVisible(false);
    els.playBtn.hidden = true;
    els.soundBtn.hidden = true;
    if (els.miniSoundBtn) els.miniSoundBtn.hidden = true;
    if (els.miniPlayBtn) els.miniPlayBtn.hidden = true;
    if (els.miniMuteBtn) els.miniMuteBtn.hidden = true;
    return;
  }

  const muted = mediaMuted();
  // Detect manual mute/unmute clicks inside YouTube's native iframe controls
  // without letting async postMessage latency clobber pendingAudible.
  if (isYouTubeMedia() && isHost() && hasStarted && Date.now() > muteCommandPendingUntil) {
    if (lastObservedYtMuted !== null && muted !== lastObservedYtMuted) {
      userExplicitMute = muted;
      autoMuted = false;
      pendingAudible = !muted;
    }
    lastObservedYtMuted = muted;
  }
  setVolumeControlVisible(true);
  updateVolumeControl();
  if (els.miniMuteBtn) els.miniMuteBtn.hidden = false;

  if (isHost()) {
    const playing = mediaPlaying();
    els.playBtn.hidden = false;
    if (els.miniPlayBtn) els.miniPlayBtn.hidden = false;
    if (playing !== lastPlayState) {
      lastPlayState = playing;
      const playLabel = playing ? t('pause') : t('play');
      els.playBtn.innerHTML = icon(playing ? 'pause' : 'play', 19);
      els.playBtn.title = playLabel;
      els.playBtn.setAttribute('aria-label', playLabel);
      els.playBtn.classList.toggle('is-active', playing);
      if (els.miniPlayBtn) {
        els.miniPlayBtn.innerHTML = icon(playing ? 'pause' : 'play', 17);
        els.miniPlayBtn.title = playLabel;
        els.miniPlayBtn.setAttribute('aria-label', playLabel);
        els.miniPlayBtn.classList.toggle('is-active', playing);
      }
    }
  } else {
    els.playBtn.hidden = true;
    const showGuestMiniPlay = pillMode === 'play' || guestLocalPause;
    if (els.miniPlayBtn) {
      els.miniPlayBtn.hidden = !showGuestMiniPlay;
      if (showGuestMiniPlay) {
        const playLabel = t('play');
        els.miniPlayBtn.innerHTML = icon('play', 17);
        els.miniPlayBtn.title = playLabel;
        els.miniPlayBtn.setAttribute('aria-label', playLabel);
        els.miniPlayBtn.classList.remove('is-active');
      }
    }
    lastPlayState = null;
  }

  if (muted !== lastMuted) {
    lastMuted = muted;
    const muteLabel = muted ? t('unmute') : t('mute');
    els.muteBtn.innerHTML = icon(muted ? 'mute' : 'volume', 19);
    els.muteBtn.title = muteLabel;
    els.muteBtn.setAttribute('aria-label', muteLabel);
    if (els.miniMuteBtn) {
      els.miniMuteBtn.innerHTML = icon(muted ? 'mute' : 'volume', 17);
      els.miniMuteBtn.title = muteLabel;
      els.miniMuteBtn.setAttribute('aria-label', muteLabel);
    }
  }

  let mode = null;
  const wantsPlay = Boolean(room.playback?.playing);

  if (wantsPlay && Date.now() > suppressSyncUntil) {
    let notPlaying;
    if (isNativeMedia()) {
      notPlaying = !mediaPlaying();
    } else if (isSoundCloudMedia()) {
      notPlaying = !scPlaying || scAwaitingRealProgress;
    } else {
      const state = mediaState();
      notPlaying = state !== 1 && state !== 3 && state !== 0;
    }

    if (notPlaying) {
      if (!stuckSince) stuckSince = Date.now();
      if (Date.now() - stuckSince > 2500) mode = 'play';
    } else {
      stuckSince = 0;
    }
  } else {
    stuckSince = 0;
  }

  if (!mode && muted) mode = 'sound';

  if (mode !== pillMode) {
    pillMode = mode;
    syncSoundPromptButton(els.soundBtn, mode, 17);
    syncSoundPromptButton(els.miniSoundBtn, mode, 15);
  }
}

function setProgressSeekable(seekable, current = 0, duration = 0) {
  if (seekable) {
    els.progressTrack.classList.add('is-seekable');
    if (els.progressTrack.getAttribute('role') !== 'slider') {
      els.progressTrack.setAttribute('role', 'slider');
      els.progressTrack.setAttribute('aria-label', t('seekTrack'));
      els.progressTrack.removeAttribute('aria-hidden');
      els.progressTrack.title = t('seek');
      els.progressTrack.tabIndex = 0;
    }
    els.progressTrack.setAttribute('aria-valuemin', '0');
    els.progressTrack.setAttribute('aria-valuemax', String(Math.max(1, Math.round(duration))));
    els.progressTrack.setAttribute('aria-valuenow', String(Math.max(0, Math.round(current))));
    return;
  }

  els.progressTrack.classList.remove('is-seekable');
  if (els.progressTrack.hasAttribute('role')) {
    els.progressTrack.removeAttribute('role');
    els.progressTrack.removeAttribute('tabindex');
    els.progressTrack.removeAttribute('title');
    els.progressTrack.removeAttribute('aria-label');
    els.progressTrack.removeAttribute('aria-valuemin');
    els.progressTrack.removeAttribute('aria-valuemax');
    els.progressTrack.removeAttribute('aria-valuenow');
    els.progressTrack.setAttribute('aria-hidden', 'true');
  }
}

function updateProgress() {
  if (!room?.nowPlaying) {
    els.progressRow.hidden = true;
    els.progressFill.style.width = '0%';
    if (els.miniProgressFill) els.miniProgressFill.style.width = '0%';
    setProgressSeekable(false);
    return;
  }

  els.progressRow.hidden = false;
  let current = playerReady ? mediaTime() : 0;
  const duration = playerReady ? mediaDuration() : 0;

  if (!duration) current = targetPosition();
  const percent = duration > 0 ? Math.min(100, Math.max(0, (current / duration) * 100)) : 0;

  els.timeCurrent.textContent = formatTime(current);
  els.timeTotal.textContent = duration > 0 ? formatTime(duration) : '–:––'; // copy-ok
  els.progressFill.style.width = `${percent}%`;
  if (els.miniProgressFill) els.miniProgressFill.style.width = `${percent}%`;

  setProgressSeekable(isHost() && playerReady && duration > 0, current, duration);
}

/* ------------------------------------------------------------------ */
/* timers                                                              */
/* ------------------------------------------------------------------ */

if (code) {
  setInterval(() => {
    updateProgress();
    updatePlayerChrome();
    if (isNativeMedia()) syncNativeVideo(false);
  }, 500);

  setInterval(() => {
    if (!joined || !room?.nowPlaying) return;

    // Native <audio> stall/progress watchdog: recover streams that stop
    // advancing without firing an explicit error or ended event.
    if (
      isActiveNativeAudio()
      && playerReady
      && !nativeRecoveryTimer
      && !pendingNativeRetryOnVisible
      && els.nativeAudio
      && !els.nativeAudio.paused
      && !els.nativeAudio.ended
    ) {
      const current = els.nativeAudio.currentTime || 0;
      if (Math.abs(current - nativeLastProgressTime) >= 0.05) {
        nativeLastProgressTime = current;
        nativeLastProgressAt = Date.now();
      } else {
        const stallLimitMs = document.hidden ? 18_000 : 12_000;
        const stalledNetwork = els.nativeAudio.readyState < 3
          || els.nativeAudio.networkState === 2
          || els.nativeAudio.networkState === 3;
        if (nativeLastProgressAt > 0 && stalledNetwork && Date.now() - nativeLastProgressAt >= stallLimitMs) {
          nativeLastProgressAt = Date.now();
          scheduleNativeRecovery(room.nowPlaying, {
            resumeAt: isHost() ? Math.max(mediaTime(), nativeLastGoodTime) : null,
            reason: 'stalled',
          });
          return;
        }
      }
    }

    // SoundCloud iframe stall watchdog: detect deferred OOPIF loads
    // (synthetic PLAY with loadedProgress: 0) or mid-track stalls where
    // PLAY_PROGRESS stops advancing.
    if (
      isSoundCloudMedia()
      && scReady
      && !scEnded
      && room.playback?.playing
      && !(isHost() && hostExplicitPause)
      && (isHost() || !guestLocalPause)
      && (scPlaying || scAwaitingRealProgress)
    ) {
      const now = Date.now();
      const refAt = scAwaitingRealProgress ? (scPlayStartedAt || scLastProgressAt) : scLastProgressAt;
      const stallLimitMs = scAwaitingRealProgress
        ? (document.hidden ? 6000 : 8000)
        : (document.hidden ? 18_000 : 15_000);
      if (refAt > 0 && now - refAt >= stallLimitMs) {
        if (document.hidden) {
          pendingIframeReloadOnVisible = true;
          if (isHost()) hostInterruptedPause = true;
          if (hiddenEpoch > 0 && scHiddenStallNudgeEpoch < hiddenEpoch) {
            scHiddenStallNudgeEpoch = hiddenEpoch;
            scPlayStartedAt = now;
            scLastProgressAt = now;
            try {
              scWidget?.play?.();
            } catch {
              // Ignore; foreground recovery will rebuild.
            }
          }
          return;
        }
        if (scStallRecoveryCount < 1) {
          scStallRecoveryCount += 1;
          const item = room.nowPlaying;
          const cached = getCachedResolvedMedia(item);
          const isDefinitiveIframe = Boolean(
            cached && !cached.ok && cached.reason === 'no-transcoding',
          );
          loadNativeTrack(item, {
            resumeAt: isHost() ? Math.max(mediaTime(), scPosition) : null,
            forceRefresh: !isDefinitiveIframe,
            preserveRecovery: true,
            forceRebuildIframe: true,
            disableSoundCloudPlaylist: Boolean(scLoadedPlaylistId && scAwaitingRealProgress),
          });
          return;
        }
      }
    }

    if (isHost()) {
      if (
        !playerReady
        || nativeRecoveryTimer
        || pendingNativeRetryOnVisible
        || pendingIframeReloadOnVisible
        || scPauseReportTimer
        || nativePauseDeferTimer
        || ytAwaitingVideoSwitch
      ) {
        return;
      }
      if (mediaPlaying()) {
        reportPlayback(true);
      } else if (hostInterruptedPause && !hostExplicitPause) {
        return;
      } else if (!hostExplicitPause && (document.hidden || isRecentlyHidden())) {
        return;
      } else if (isSoundCloudMedia()) {
        if (hasStarted && scPlaybackConfirmed && !scEnded) reportPlayback(false);
      } else if (mediaState() === 2 && hasStarted) {
        reportPlayback(false);
      }
    } else {
      applyRemotePlayback();
    }
  }, 3500);
}

function onPageHidden() {
  if (wasHiddenAt === 0) {
    hiddenEpoch += 1;
  }
  wasHiddenAt = Date.now();
  clearYtPostUnlockTimer();
  clearScPostUnlockTimer();
  clearIframeLockRecoveryTimer();
  clearPipPauseTimer();
  clearOptimisticPlay();
  wakeLock.release();
  updateAwakeButton();
  // Pause only the companion video layer when locking the phone or switching
  // tabs; the persistent <audio> element stays playing in the background.
  if (isNativeMedia() && nativeHasVideo && !isVideoElementInPip(els.nativeVideo)) {
    pauseNativeVideo();
  }
}

function onPageVisible() {
  if (wasHiddenAt > 0) {
    lastVisibleAt = Date.now();
    visibleEpoch += 1;
    wasHiddenAt = 0;
  }
  if (socketStarted && !socket.connected) {
    socket.connect();
  }
  clearNativeBackgroundRetryTimer();
  nativeBackgroundRetryStep = 0;
  syncWakeLock();
  if (isSoundCloudMedia() && !scReady && scLoadTimer) {
    if (scLoadStartedWhileHidden && scLoadStartedAt > 0 && Date.now() - scLoadStartedAt >= 3000) {
      pendingIframeReloadOnVisible = true;
    } else if (scLoadStartedWhileHidden) {
      scheduleSoundCloudLoadTimer(3000);
    } else {
      scheduleSoundCloudLoadTimer();
    }
  }
  if (isYouTubeMedia() && !playerReady && ytLoadTimer) {
    scheduleYouTubeLoadTimer();
  }
  if ((pendingNativeRetryOnVisible || (nativeRecoveryTimer && !playerReady && isNativeMedia())) && joined && room?.nowPlaying) {
    clearNativeRecoveryTimer();
    pendingNativeRetryOnVisible = false;
    pendingNativePlayOnVisible = false;
    hostInterruptedPause = false;
    nativeRecoveryCount = 0;
    loadNativeTrack(room.nowPlaying, {
      resumeAt: isHost() ? nativeLastGoodTime : null,
      forceRefresh: true,
    });
    return;
  }
  if (pendingIframeReloadOnVisible && joined && room?.nowPlaying) {
    pendingIframeReloadOnVisible = false;
    hostInterruptedPause = false;
    const item = room.nowPlaying;
    const cached = getCachedResolvedMedia(item);
    const isDefinitiveIframe = Boolean(
      cached && !cached.ok && (cached.reason === 'no-transcoding' || cached.reason === 'live'),
    );
    loadNativeTrack(item, {
      resumeAt: isHost() ? Math.max(mediaTime(), nativeLastGoodTime) : null,
      forceRefresh: !isDefinitiveIframe,
      forceRebuildIframe: true,
      disableSoundCloudPlaylist: Boolean(scLoadedPlaylistId && scAwaitingRealProgress),
    });
    return;
  }
  if (isNativeMedia() && nativeHasVideo && !miniMode) {
    attachNativeVideoIfNeeded();
    syncNativeVideo(true);
  } else if (isNativeMedia() && !nativeHasVideo && !miniMode) {
    maybeAttachDeferredVideo();
  }
  if (
    joined
    && room?.nowPlaying
    && isSoundCloudMedia()
    && scReady
    && scAwaitingRealProgress
    && !scEnded
    && room.playback?.playing
    && !(isHost() && hostExplicitPause)
    && (isHost() || !guestLocalPause)
  ) {
    const stalledMs = scPlayStartedAt > 0 ? Date.now() - scPlayStartedAt : 0;
    if (stalledMs >= 2000) {
      recoverFromIframeLockInterrupt();
      return;
    }
    try {
      scWidget?.play?.();
    } catch {
      // Ignore; post-foreground timer below will rebuild if still stalled.
    }
    const itemId = room.nowPlaying.id || '';
    const widgetRef = scWidget;
    clearScPostUnlockTimer();
    scPostUnlockTimer = setTimeout(() => {
      scPostUnlockTimer = null;
      if (
        !document.hidden
        && isSoundCloudMedia()
        && scWidget === widgetRef
        && room?.nowPlaying?.id === itemId
        && room?.playback?.playing
        && !(isHost() && hostExplicitPause)
        && (isHost() || !guestLocalPause)
        && scAwaitingRealProgress
        && !scEnded
      ) {
        recoverFromIframeLockInterrupt();
      }
    }, 1200);
    return;
  }
  if (joined && room?.nowPlaying) {
    const needsResume = pendingNativePlayOnVisible || hostInterruptedPause;
    pendingNativePlayOnVisible = false;
    hostInterruptedPause = false;
    if (isHost()) {
      if (
        room.playback?.playing
        && !hostExplicitPause
        && playerReady
        && !mediaPlaying()
        && mediaState() !== 0
      ) {
        if (isNativeMedia() && els.nativeAudio && els.nativeAudio.readyState < 2) {
          loadNativeTrack(room.nowPlaying, {
            resumeAt: Math.max(mediaTime(), nativeLastGoodTime),
            forceRefresh: true,
          });
        } else if (needsResume || isNativeMedia() || isYouTubeMedia() || isSoundCloudMedia()) {
          beginOptimisticPlay(2500);
          mediaPlay();
        }
      }
    } else if (
      isNativeMedia()
      && room.playback?.playing
      && !guestLocalPause
      && playerReady
      && els.nativeAudio
      && els.nativeAudio.readyState < 2
      && !els.nativeAudio.ended
    ) {
      loadNativeTrack(room.nowPlaying, {
        resumeAt: null,
        forceRefresh: true,
      });
    } else {
      applyRemotePlayback();
    }
  }
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden) onPageHidden();
  else onPageVisible();
});

window.addEventListener('pagehide', onPageHidden);
window.addEventListener('pageshow', () => {
  if (!document.hidden) onPageVisible();
});
document.addEventListener('freeze', onPageHidden);
document.addEventListener('resume', () => {
  if (!document.hidden) onPageVisible();
});

window.addEventListener('online', () => {
  if (socketStarted && !socket.connected) {
    socket.connect();
  }
  if (!joined || !room?.nowPlaying) return;
  if (pendingNativeRetryOnVisible || nativeRecoveryTimer || nativeBackgroundRetryTimer) {
    clearNativeRecoveryTimer();
    clearNativeBackgroundRetryTimer();
    pendingNativeRetryOnVisible = false;
    pendingNativePlayOnVisible = false;
    nativeRecoveryCount = 0;
    nativeBackgroundRetryStep = 0;
    loadNativeTrack(room.nowPlaying, {
      resumeAt: isHost() ? Math.max(mediaTime(), nativeLastGoodTime) : null,
      forceRefresh: true,
    });
    return;
  }
  if (!document.hidden && pendingIframeReloadOnVisible) {
    pendingIframeReloadOnVisible = false;
    hostInterruptedPause = false;
    const item = room.nowPlaying;
    const cached = getCachedResolvedMedia(item);
    const isDefinitiveIframe = Boolean(
      cached && !cached.ok && (cached.reason === 'no-transcoding' || cached.reason === 'live'),
    );
    loadNativeTrack(item, {
      resumeAt: isHost() ? Math.max(mediaTime(), nativeLastGoodTime) : null,
      forceRefresh: !isDefinitiveIframe,
      forceRebuildIframe: true,
      disableSoundCloudPlaylist: Boolean(scLoadedPlaylistId && scAwaitingRealProgress),
    });
    return;
  }
  if (
    isNativeMedia()
    && room.playback?.playing
    && !hostExplicitPause
    && (isHost() || !guestLocalPause)
    && !els.nativeAudio?.ended
    && (!mediaPlaying() || (els.nativeAudio && els.nativeAudio.readyState < 2))
  ) {
    if (els.nativeAudio && els.nativeAudio.readyState < 2) {
      loadNativeTrack(room.nowPlaying, {
        resumeAt: isHost() ? Math.max(mediaTime(), nativeLastGoodTime) : null,
        forceRefresh: true,
      });
    } else {
      attemptNativePlay();
    }
  }
});

const handleGlobalUserGesture = (event) => {
  if (event?.type === 'keydown') {
    const key = event.key || '';
    if (key === 'Tab' || key === 'Escape' || key === 'Shift' || key === 'Control' || key === 'Alt' || key === 'Meta') {
      return;
    }
  }
  hasUserGesture = true;
  if (!nativeAudioPrimed && !isActiveNativeAudio()) {
    primeNativeAudio();
  }
  const onMediaControl = Boolean(
    event?.target?.closest?.('#mute-btn, #mini-mute-btn, #volume-slider, #sound-btn, #mini-sound-btn, #play-btn, #mini-play-btn, #native-video'),
  );
  if (!onMediaControl && wantAudible()) {
    pendingAudible = true;
    if (autoMuted && playerReady && mediaMuted()) {
      autoMuted = false;
      mediaSetMuted(false);
      if (room?.playback?.playing && !mediaPlaying() && !hostExplicitPause && (isHost() || !guestLocalPause)) {
        if (isHost()) beginOptimisticPlay(2500);
        mediaPlay();
      }
    } else if (
      playerReady
      && !hasStarted
      && !mediaPlaying()
      && room?.playback?.playing
      && !hostExplicitPause
      && (isHost() || !guestLocalPause)
      && !document.hidden
    ) {
      if (isHost()) beginOptimisticPlay(2500);
      mediaPlay();
    }
  }
  if (!onMediaControl && audioKeepalive.needsUserGesture()) {
    audioKeepalive.onUserGesture();
  }
  if (event?.target?.closest?.('#awake-btn, #play-btn, #mini-play-btn')) return;
  if (wakeLock.needsUserGesture()) wakeLock.onUserGesture();
};
document.addEventListener('click', handleGlobalUserGesture, { passive: true });
document.addEventListener('touchend', handleGlobalUserGesture, { passive: true });
document.addEventListener('keydown', handleGlobalUserGesture, { passive: true });

let resizeTimer = 0;
window.addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    if (joined) renderPresence();
  }, 150);
});

window.addEventListener('jukebox:theme-change', () => {
  drawPipCanvas();
});

let navigatingLocale = false;
document.addEventListener('click', (event) => {
  if (event.defaultPrevented || event.button !== 0) return;
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const link = event.target?.closest?.('a[data-room-locale-link]');
  if (!link || link.getAttribute('aria-current') === 'page') return;
  if (!joined || !socket.connected) return;
  const href = link.getAttribute('href');
  if (!href) return;

  event.preventDefault();
  if (navigatingLocale) return;
  navigatingLocale = true;
  let navigated = false;
  const go = () => {
    if (navigated) return;
    navigated = true;
    location.assign(href);
  };
  const timer = setTimeout(go, 250);
  socket.timeout(250).emit('presence:hold', {}, () => {
    clearTimeout(timer);
    go();
  });
});

window.addEventListener('beforeunload', () => {
  clearOptimisticPlay();
  audioKeepalive.dispose();
  wakeLock.dispose();
  stopCanvasPip();
  disposeNativeHls();
  socket.disconnect();
});

window.JukeboxMedia = {
  getState() {
    const item = room?.nowPlaying;
    if (!item) {
      return {
        hasTrack: false,
        roomCode: room?.code || '',
        keepAwakeEnabled,
        wakeLockActive: wakeLock.isActive(),
        wakeLockMode: wakeLock.getMode(),
        keepaliveActive: audioKeepalive.isActive(),
      };
    }

    const playing = Boolean(room.playback?.playing);
    let time = 0;
    let duration = 0;

    try {
      time = playing && playerReady && mediaPlaying() ? mediaTime() : targetPosition();
    } catch {
      time = targetPosition();
    }

    try {
      if (playerReady) duration = mediaDuration();
    } catch {
      duration = 0;
    }

    return {
      hasTrack: true,
      roomCode: room?.code || '',
      key: `${item.provider}:${item.sourceId}`,
      sourceId: item.sourceId || '',
      title: item.title || 'Untitled',
      author: item.author || '',
      provider: item.provider || 'youtube',
      engine: mediaEngine || 'none',
      miniMode,
      pipActive,
      keepAwakeEnabled,
      wakeLockActive: wakeLock.isActive(),
      wakeLockMode: wakeLock.getMode(),
      keepaliveActive: audioKeepalive.isActive(),
      playing,
      time: Number.isFinite(time) ? time : 0,
      duration: Number.isFinite(duration) ? duration : 0,
    };
  },
};

if (code) {
  updateAddButtonMode();
  window.addEventListener('pageshow', () => updateAddButtonMode());
  bindPresenceEvents();
  bindNativeMediaEvents();
  setupStageObserver();
  renderInviteQr();
  boot();
}

