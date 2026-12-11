import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { Readable } from 'node:stream';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const YOUTUBE_ID_RE = /^[A-Za-z0-9_-]{11}$/;
const SOUNDCLOUD_ID_RE = /^\d{1,15}$/;
const HLS_TOKEN_RE = /^[a-f0-9]{24}$/;

const STREAM_CACHE_TTL_MS = 25 * 60_000;
const SC_STREAM_CACHE_TTL_MS = 12 * 60_000;
const HLS_CACHE_TTL_MS = 4 * 60 * 60_000;
const CLIENT_ID_TTL_MS = 6 * 60 * 60_000;
const MAX_CACHE_ENTRIES = 200;
const MAX_ARTWORK_BYTES = 2 * 1024 * 1024;
const MAX_REDIRECT_HOPS = 3;

const BROWSER_UA =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const INNERTUBE_CLIENTS = [
  {
    name: 'IOS',
    userAgent:
      'com.google.ios.youtube/20.10.4 (iPhone16,2; U; CPU iOS 18_3_2 like Mac OS X;)',
    client: {
      clientName: 'IOS',
      clientVersion: '20.10.4',
      deviceMake: 'Apple',
      deviceModel: 'iPhone16,2',
      osName: 'iPhone',
      osVersion: '18.3.2.22D82',
      hl: 'en',
      gl: 'US',
    },
  },
  {
    name: 'ANDROID',
    userAgent: 'com.google.android.youtube/20.10.38 (Linux; U; Android 14) gzip',
    client: {
      clientName: 'ANDROID',
      clientVersion: '20.10.38',
      androidSdkVersion: 34,
      hl: 'en',
      gl: 'US',
    },
  },
];

// Minimal 1x1 purple PNG for fixture artwork requests.
const FIXTURE_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2ZkAAAAASUVORK5CYII=',
  'base64',
);

const streamCache = new Map();
const hlsCache = new Map();
const scDrmCache = new Map();
const inFlightStreams = new Map();
const inFlightRefreshes = new Map();
let scClientIdCache = { value: '', expiresAt: 0 };
let scClientIdInFlight = null;
let fixtureWavCache = null;

const ALLOWED_ARTWORK_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/avif',
]);

function useFixtures() {
  return process.env.JUKEBOX_MEDIA_FIXTURES === '1';
}

function pruneMap(map) {
  const now = Date.now();
  for (const [key, entry] of map) {
    if (entry.expiresAt <= now) map.delete(key);
  }
  while (map.size > MAX_CACHE_ENTRIES) {
    const oldest = map.keys().next().value;
    if (oldest === undefined) break;
    map.delete(oldest);
  }
}

function getCached(map, key) {
  const entry = map.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    map.delete(key);
    return null;
  }
  // Touch LRU order so active long-running tracks stay cached.
  map.delete(key);
  map.set(key, entry);
  return entry;
}

function setCached(map, key, entry) {
  map.set(key, entry);
  pruneMap(map);
}

/**
 * Validate upstream media CDN hostnames so proxied URLs can never point to
 * internal networks or arbitrary third-party domains.
 */
export function allowedMediaHost(hostname) {
  const host = String(hostname || '').toLowerCase();
  if (!host) return false;
  return (
    host === 'googlevideo.com'
    || host.endsWith('.googlevideo.com')
    || host === 'soundcloud.cloud'
    || host.endsWith('.soundcloud.cloud')
    || host === 'sndcdn.com'
    || host.endsWith('.sndcdn.com')
    || host === 'soundcloud.com'
    || host.endsWith('.soundcloud.com')
  );
}

function safeUpstreamMediaUrl(raw) {
  if (typeof raw !== 'string' || !raw) return '';
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:') return '';
    if (url.username || url.password) return '';
    if (url.port && url.port !== '443') return '';
    if (!allowedMediaHost(url.hostname)) return '';
    return url.href;
  } catch {
    return '';
  }
}

/**
 * Fetch an allowlisted upstream media URL while validating every redirect hop
 * so a 3xx redirect can never escape the CDN allowlist.
 */
async function fetchAllowed(rawUrl, init = {}) {
  let current = safeUpstreamMediaUrl(rawUrl);
  if (!current) throw new Error('Disallowed upstream URL');

  const effectiveInit = init.signal ? init : { ...init, signal: AbortSignal.timeout(15_000) };

  for (let hop = 0; hop <= MAX_REDIRECT_HOPS; hop += 1) {
    const response = await fetch(current, { ...effectiveInit, redirect: 'manual' });
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      response.body?.cancel().catch(() => {});
      if (!location || hop === MAX_REDIRECT_HOPS) {
        throw new Error('Too many upstream redirects');
      }
      const next = safeUpstreamMediaUrl(new URL(location, current).href);
      if (!next) throw new Error('Disallowed upstream redirect target');
      current = next;
      continue;
    }
    return response;
  }
  throw new Error('Upstream redirect loop');
}

function parseTotalLength(response) {
  const contentRange = response.headers.get('content-range') || '';
  const match = contentRange.match(/\/(\d+)$/);
  if (match) {
    const total = Number(match[1]);
    if (Number.isFinite(total) && total > 0) return total;
  }
  const contentLength = Number(response.headers.get('content-length') || 0);
  return Number.isFinite(contentLength) && contentLength > 0 ? contentLength : 0;
}

/**
 * Verify that an upstream media URL actually streams with Range: bytes=0-
 * (catches YouTube PO-token 403s that still appear as status=OK in InnerTube).
 * Bounded probes like Range: bytes=0-1 cannot be used here because
 * googlevideo.com returns 206 Partial Content for tiny bounded ranges even on
 * PO-token-blocked adaptive streams, then rejects the browser's Range: bytes=0-
 * stream request with 403. We cancel response.body immediately after headers.
 */
export async function probeStreamUrl(url, userAgent) {
  try {
    const response = await fetchAllowed(url, {
      method: 'GET',
      headers: {
        'user-agent': userAgent || BROWSER_UA,
        range: 'bytes=0-',
      },
      signal: AbortSignal.timeout(5000),
    });
    const contentType = (response.headers.get('content-type') || '').toLowerCase();
    const contentLength = parseTotalLength(response);
    await response.body?.cancel().catch(() => {});

    const statusOk = response.status === 200 || response.status === 206;
    const typeOk =
      !contentType
      || contentType.startsWith('audio/')
      || contentType.startsWith('video/')
      || contentType.startsWith('application/octet-stream');
    return {
      ok: statusOk && typeOk,
      status: response.status,
      contentType,
      contentLength,
    };
  } catch {
    return { ok: false, status: 0, contentType: '', contentLength: 0 };
  }
}

export function safeArtworkUrl(raw) {
  if (typeof raw !== 'string' || !raw) return '';
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:') return '';
    if (url.username || url.password) return '';
    if (url.port && url.port !== '443') return '';
    const host = url.hostname.toLowerCase();
    if (
      host === 'i.ytimg.com'
      || host.endsWith('.ytimg.com')
      || host === 'sndcdn.com'
      || host.endsWith('.sndcdn.com')
    ) {
      return url.href;
    }
  } catch {
    // Malformed URL.
  }
  return '';
}

export function extractSoundCloudTrackId(sourceId) {
  if (typeof sourceId !== 'string') return null;
  const match = sourceId.match(/^https:\/\/api\.soundcloud\.com\/tracks\/(\d{1,15})$/);
  return match ? match[1] : null;
}

/**
 * Generate a valid silent PCM WAV buffer for deterministic fixture mode tests.
 */
export function makeSilentWav(seconds = 4, sampleRate = 8000) {
  const numSamples = Math.max(1, Math.floor(seconds * sampleRate));
  const dataSize = numSamples * 2;
  const buffer = Buffer.alloc(44 + dataSize);
  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write('WAVE', 8);
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20); // PCM
  buffer.writeUInt16LE(1, 22); // mono
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(dataSize, 40);
  return buffer;
}

function getFixtureWav() {
  if (!fixtureWavCache) fixtureWavCache = makeSilentWav(4, 8000);
  return fixtureWavCache;
}

/**
 * Parse an RFC 7233 single byte range header against a known byte length.
 */
export function parseByteRange(rangeHeader, totalLength) {
  if (!rangeHeader || typeof rangeHeader !== 'string') return null;
  const match = rangeHeader.trim().match(/^bytes=(\d*)-(\d*)$/i);
  if (!match) return { invalid: true };
  const [, startText, endText] = match;
  if (!startText && !endText) return { invalid: true };

  let start;
  let end;
  if (!startText) {
    const suffix = Number(endText);
    if (!Number.isFinite(suffix) || suffix <= 0) return { invalid: true };
    start = Math.max(0, totalLength - suffix);
    end = totalLength - 1;
  } else {
    start = Number(startText);
    end = endText ? Number(endText) : totalLength - 1;
    if (!Number.isFinite(start) || !Number.isFinite(end)) return { invalid: true };
    if (start >= totalLength || start < 0 || end < start) return { invalid: true };
    end = Math.min(end, totalLength - 1);
  }
  return { invalid: false, start, end };
}

function isBrowserUnsupportedAudioCodec(mimeOrCodec) {
  const value = String(mimeOrCodec || '').toLowerCase();
  return value.includes('ac-3') || value.includes('ec-3') || value.includes('dtse') || value.includes('dtsx');
}

/**
 * Rank universal audio stream candidates from YouTube formats.
 * Prefers default-language itag 140 (AAC M4A) so iOS Safari, Android Chrome,
 * Firefox and desktop browsers all play it natively with byte-range seeking.
 */
export function rankYouTubeAudioFormats(adaptiveFormats = [], formats = []) {
  const candidates = [...adaptiveFormats, ...formats].filter((item) => {
    if (!item || typeof item.url !== 'string') return false;
    if (!safeUpstreamMediaUrl(item.url)) return false;
    const mime = String(item.mimeType || '').toLowerCase();
    if (!mime.startsWith('audio/')) return false;
    if (isBrowserUnsupportedAudioCodec(mime)) return false;
    return true;
  });
  if (candidates.length === 0) return [];

  const isDefaultAudio = (item) => !item.audioTrack || item.audioTrack.audioIsDefault === true;
  const preferredPool = candidates.some(isDefaultAudio)
    ? candidates.filter(isDefaultAudio)
    : candidates;

  const score = (item) => {
    const mime = String(item.mimeType || '').toLowerCase();
    let base = 0;
    if (item.itag === 140) base = 4000;
    else if (mime.startsWith('audio/mp4')) base = 3000;
    else if (mime.startsWith('audio/webm')) base = 1500;
    else base = 500;
    const bitrate = Math.min(320, Math.round((Number(item.bitrate) || 0) / 1000));
    return base + bitrate;
  };

  return [...preferredPool].sort((a, b) => score(b) - score(a));
}

export function selectYouTubeAudioFormat(adaptiveFormats = [], formats = []) {
  return rankYouTubeAudioFormats(adaptiveFormats, formats)[0] || null;
}

/**
 * Rank companion H.264 MP4 video streams (capped at 720p) for visible
 * YouTube video playback and Picture-in-Picture.
 */
export function rankYouTubeVideoFormats(adaptiveFormats = [], formats = []) {
  const candidates = [...adaptiveFormats, ...formats].filter((item) => {
    if (!item || typeof item.url !== 'string') return false;
    if (!safeUpstreamMediaUrl(item.url)) return false;
    const mime = String(item.mimeType || '').toLowerCase();
    return mime.startsWith('video/mp4') && mime.includes('avc1');
  });
  if (candidates.length === 0) return [];

  const preferredOrder = new Map([
    [136, 4],
    [135, 3],
    [134, 2],
    [133, 1],
  ]);

  return [...candidates].sort((a, b) => {
    const pa = preferredOrder.get(a.itag) || 0;
    const pb = preferredOrder.get(b.itag) || 0;
    if (pa !== pb) return pb - pa;
    const ha = Number(a.height) || 0;
    const hb = Number(b.height) || 0;
    const aCapped = ha > 0 && ha <= 720 ? 1 : 0;
    const bCapped = hb > 0 && hb <= 720 ? 1 : 0;
    if (aCapped !== bCapped) return bCapped - aCapped;
    return hb - ha;
  });
}

export function selectYouTubeVideoFormat(adaptiveFormats = [], formats = []) {
  return rankYouTubeVideoFormats(adaptiveFormats, formats)[0] || null;
}

/**
 * Normalize raw yt-dlp JSON format entries into validated progressive HTTPS
 * audio/video candidates (filtering out HLS manifests, storyboards, and
 * non-browser Dolby audio codecs).
 */
export function normalizeYtDlpFormats(rawFormats = []) {
  const adaptive = [];
  const muxed = [];

  for (const fmt of rawFormats) {
    if (!fmt || typeof fmt.url !== 'string') continue;
    const protocol = String(fmt.protocol || 'https').toLowerCase();
    if (protocol !== 'https' && protocol !== 'http') continue;
    if (!safeUpstreamMediaUrl(fmt.url)) continue;

    const vcodec = String(fmt.vcodec || 'none').toLowerCase();
    const acodec = String(fmt.acodec || 'none').toLowerCase();
    const ext = String(fmt.ext || '').toLowerCase();
    const itag = Number.parseInt(String(fmt.format_id || '0'), 10) || 0;
    const bitrate = Math.round((Number(fmt.abr || fmt.tbr || 0)) * 1000);
    const height = Number(fmt.height) || 0;
    const userAgent = fmt.http_headers?.['User-Agent'] || BROWSER_UA;
    const note = String(fmt.format_note || '');
    const isDefaultLang =
      typeof fmt.language_preference === 'number'
        ? fmt.language_preference >= 0
        : !fmt.language || /\(default\)|original/i.test(note);

    if (vcodec === 'none' && acodec !== 'none') {
      if (isBrowserUnsupportedAudioCodec(acodec)) continue;
      let mimeType = '';
      if (acodec.startsWith('mp4a')) mimeType = `audio/mp4; codecs="${fmt.acodec}"`;
      else if (acodec.startsWith('opus') || acodec.startsWith('vorbis')) {
        mimeType = `audio/webm; codecs="${fmt.acodec}"`;
      } else if (ext === 'm4a') {
        mimeType = 'audio/mp4';
      } else if (ext === 'webm') {
        mimeType = 'audio/webm';
      } else {
        continue;
      }
      adaptive.push({
        url: fmt.url,
        itag,
        height: 0,
        bitrate,
        mimeType,
        audioTrack: { audioIsDefault: isDefaultLang },
        userAgent,
      });
    } else if (vcodec.startsWith('avc1') && acodec === 'none' && ext === 'mp4') {
      adaptive.push({
        url: fmt.url,
        itag,
        height,
        bitrate,
        mimeType: `video/mp4; codecs="${fmt.vcodec}"`,
        userAgent,
      });
    } else if (vcodec.startsWith('avc1') && acodec.startsWith('mp4a') && ext === 'mp4') {
      muxed.push({
        url: fmt.url,
        itag,
        height,
        bitrate,
        mimeType: `video/mp4; codecs="${fmt.vcodec}, ${fmt.acodec}"`,
        userAgent,
      });
    }
  }

  return { adaptive, muxed };
}

/**
 * Parse a VOD HLS playlist into its init segment and timed media segments.
 */
export function parseHlsManifest(playlistText, baseUrl) {
  const lines = String(playlistText || '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  let initUrl = '';
  let targetDuration = 10;
  let version = 3;
  let pendingDuration = 0;
  let cursor = 0;
  const segments = [];

  for (const line of lines) {
    if (line.startsWith('#EXT-X-VERSION:')) {
      const parsed = Number(line.slice('#EXT-X-VERSION:'.length));
      if (Number.isFinite(parsed) && parsed > 0) version = parsed;
    } else if (line.startsWith('#EXT-X-TARGETDURATION:')) {
      const parsed = Number(line.slice('#EXT-X-TARGETDURATION:'.length));
      if (Number.isFinite(parsed) && parsed > 0) targetDuration = parsed;
    } else if (line.startsWith('#EXT-X-MAP:')) {
      const match = line.match(/URI="([^"]+)"/);
      if (match) {
        try {
          const resolved = new URL(match[1], baseUrl).href;
          initUrl = safeUpstreamMediaUrl(resolved);
        } catch {
          initUrl = '';
        }
      }
    } else if (line.startsWith('#EXTINF:')) {
      const dur = Number(line.slice('#EXTINF:'.length).split(',')[0]);
      pendingDuration = Number.isFinite(dur) && dur > 0 ? dur : 0;
    } else if (!line.startsWith('#')) {
      try {
        const resolved = safeUpstreamMediaUrl(new URL(line, baseUrl).href);
        if (!resolved) continue;
        const duration = pendingDuration || targetDuration;
        segments.push({ url: resolved, start: cursor, duration });
        cursor += duration;
      } catch {
        // Skip invalid segment URI.
      }
      pendingDuration = 0;
    }
  }

  return {
    initUrl,
    segments,
    totalDuration: cursor,
    targetDuration,
    version,
  };
}

function buildRewrittenM3u8(token, manifest) {
  const lines = [
    '#EXTM3U',
    `#EXT-X-VERSION:${manifest.version || 7}`,
    `#EXT-X-TARGETDURATION:${Math.ceil(manifest.targetDuration || 10)}`,
    '#EXT-X-MEDIA-SEQUENCE:0',
    '#EXT-X-PLAYLIST-TYPE:VOD',
  ];
  if (manifest.initUrl || manifest.fixtureInit) {
    lines.push(`#EXT-X-MAP:URI="/api/media/segment/${token}/init"`);
  }
  manifest.segments.forEach((seg, index) => {
    lines.push(`#EXTINF:${seg.duration.toFixed(6)},`);
    lines.push(`/api/media/segment/${token}/${index}`);
  });
  lines.push('#EXT-X-ENDLIST');
  return `${lines.join('\n')}\n`;
}

const VIDEO_PROBE_BUDGET_MS = 1200;

async function findStreamableCandidate(candidates, fallbackUa, limit = 4) {
  for (const item of candidates.slice(0, limit)) {
    const ua = item.userAgent || fallbackUa || BROWSER_UA;
    const probe = await probeStreamUrl(item.url, ua);
    if (probe.ok) return { item, ua, probe };
  }
  return null;
}

async function resolveCompanionVideo(videoPromise, { audioOnly = false } = {}) {
  if (!videoPromise) return { workingVideo: null, pendingVideoPromise: null };
  if (audioOnly) {
    return { workingVideo: null, pendingVideoPromise: videoPromise };
  }
  const sentinel = Symbol('video-probe-budget');
  let timer = null;
  const settled = await Promise.race([
    videoPromise,
    new Promise((resolve) => {
      timer = setTimeout(() => resolve(sentinel), VIDEO_PROBE_BUDGET_MS);
      timer.unref?.();
    }),
  ]);
  if (timer) clearTimeout(timer);
  if (settled === sentinel) {
    return { workingVideo: null, pendingVideoPromise: videoPromise };
  }
  return { workingVideo: settled, pendingVideoPromise: null };
}

async function resolveYouTubeInnerTube(videoId, { audioOnly = false } = {}) {
  let muxedFallback = null;

  for (const cfg of INNERTUBE_CLIENTS) {
    try {
      const response = await fetch('https://www.youtube.com/youtubei/v1/player?prettyPrint=false', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'user-agent': cfg.userAgent,
        },
        body: JSON.stringify({
          videoId,
          context: { client: cfg.client },
        }),
        signal: AbortSignal.timeout(8000),
      });
      if (!response.ok) {
        response.body?.cancel?.().catch(() => {});
        continue;
      }

      const data = await response.json();
      const status = data?.playabilityStatus?.status;
      if (status !== 'OK') continue;

      const details = data?.videoDetails || {};
      const lengthSeconds = Number(details.lengthSeconds) || 0;
      if (details.isLive === true || (details.isLiveContent && lengthSeconds <= 0)) {
        return { ok: false, fallback: 'iframe', reason: 'live' };
      }

      const adaptive = Array.isArray(data?.streamingData?.adaptiveFormats)
        ? data.streamingData.adaptiveFormats
        : [];
      const formats = Array.isArray(data?.streamingData?.formats)
        ? data.streamingData.formats
        : [];

      const audioCandidates = rankYouTubeAudioFormats(adaptive, formats);
      const videoCandidates = rankYouTubeVideoFormats(adaptive, formats);
      const audioPromise = findStreamableCandidate(audioCandidates, cfg.userAgent, 3);
      const videoPromise = videoCandidates.length > 0
        ? findStreamableCandidate(videoCandidates, cfg.userAgent, 2)
        : null;
      const workingAudio = await audioPromise;
      if (workingAudio) {
        const { workingVideo, pendingVideoPromise } = await resolveCompanionVideo(videoPromise, { audioOnly });
        const duration = lengthSeconds > 0
          ? lengthSeconds
          : Math.round((Number(workingAudio.item.approxDurationMs) || 0) / 1000);

        return {
          ok: true,
          provider: 'youtube',
          kind: 'progressive',
          audioStreamUrl: workingAudio.item.url,
          videoStreamUrl: workingVideo?.item.url || '',
          mimeType: workingAudio.item.mimeType || 'audio/mp4',
          videoMimeType: workingVideo?.item.mimeType || '',
          audioContentLength: workingAudio.probe.contentLength || Number(workingAudio.item.contentLength) || 0,
          videoContentLength: workingVideo?.probe.contentLength || Number(workingVideo?.item.contentLength) || 0,
          userAgent: workingAudio.ua,
          videoUserAgent: workingVideo?.ua || workingAudio.ua,
          duration,
          _pendingVideoPromise: pendingVideoPromise,
        };
      }
      // Audio failed; ignore background companion video probe errors.
      videoPromise?.catch(() => {});

      // Keep a verified muxed MP4 (e.g. itag 18: 128kbps AAC + 360p H.264) as a
      // zero-dependency fallback if yt-dlp cannot supply adaptive audio.
      if (!muxedFallback) {
        const muxedCandidates = formats.filter((item) => {
          if (!item || typeof item.url !== 'string' || !safeUpstreamMediaUrl(item.url)) return false;
          const mime = String(item.mimeType || '').toLowerCase();
          return mime.startsWith('video/mp4') && mime.includes('mp4a');
        });
        const workingMuxed = await findStreamableCandidate(muxedCandidates, cfg.userAgent, 2);
        if (workingMuxed) {
          const duration = lengthSeconds > 0
            ? lengthSeconds
            : Math.round((Number(workingMuxed.item.approxDurationMs) || 0) / 1000);
          muxedFallback = {
            ok: true,
            muxed: true,
            provider: 'youtube',
            kind: 'progressive',
            audioStreamUrl: workingMuxed.item.url,
            videoStreamUrl: workingMuxed.item.url,
            mimeType: workingMuxed.item.mimeType || 'video/mp4',
            videoMimeType: workingMuxed.item.mimeType || 'video/mp4',
            audioContentLength: workingMuxed.probe.contentLength || Number(workingMuxed.item.contentLength) || 0,
            videoContentLength: workingMuxed.probe.contentLength || Number(workingMuxed.item.contentLength) || 0,
            userAgent: workingMuxed.ua,
            videoUserAgent: workingMuxed.ua,
            duration,
          };
        }
      }
    } catch {
      // Try next InnerTube client.
    }
  }
  return muxedFallback;
}

async function resolveYouTubeFormatsFromYtDlpInfo(info, { audioOnly = false } = {}) {
  if (!info || info.is_live) {
    return info?.is_live ? { ok: false, fallback: 'iframe', reason: 'live' } : null;
  }
  const { adaptive, muxed } = normalizeYtDlpFormats(Array.isArray(info?.formats) ? info.formats : []);
  const audioCandidates = rankYouTubeAudioFormats(adaptive);
  const videoCandidates = rankYouTubeVideoFormats(adaptive);
  const audioPromise = findStreamableCandidate(audioCandidates, BROWSER_UA, 4);
  const videoPromise = videoCandidates.length > 0
    ? findStreamableCandidate(videoCandidates, BROWSER_UA, 3)
    : null;
  const workingAudio = await audioPromise;
  if (workingAudio) {
    const { workingVideo, pendingVideoPromise } = await resolveCompanionVideo(videoPromise, { audioOnly });
    return {
      ok: true,
      provider: 'youtube',
      kind: 'progressive',
      audioStreamUrl: workingAudio.item.url,
      videoStreamUrl: workingVideo?.item.url || '',
      mimeType: workingAudio.item.mimeType || 'audio/mp4',
      videoMimeType: workingVideo?.item.mimeType || '',
      audioBitrate: Number(workingAudio.item.bitrate) || 0,
      audioContentLength: workingAudio.probe.contentLength || 0,
      videoContentLength: workingVideo?.probe.contentLength || 0,
      userAgent: workingAudio.ua,
      videoUserAgent: workingVideo?.ua || workingAudio.ua,
      duration: Number(info?.duration) || 0,
      _pendingVideoPromise: pendingVideoPromise,
    };
  }
  videoPromise?.catch(() => {});

  const workingMuxed = await findStreamableCandidate(muxed, BROWSER_UA, 2);
  if (workingMuxed) {
    return {
      ok: true,
      muxed: true,
      provider: 'youtube',
      kind: 'progressive',
      audioStreamUrl: workingMuxed.item.url,
      videoStreamUrl: workingMuxed.item.url,
      mimeType: workingMuxed.item.mimeType || 'video/mp4',
      videoMimeType: workingMuxed.item.mimeType || 'video/mp4',
      audioContentLength: workingMuxed.probe.contentLength || 0,
      videoContentLength: workingMuxed.probe.contentLength || 0,
      userAgent: workingMuxed.ua,
      videoUserAgent: workingMuxed.ua,
      duration: Number(info?.duration) || 0,
    };
  }

  return null;
}

async function fetchYtDlpVideoInfo(videoId) {
  const { stdout } = await execFileAsync(
    'yt-dlp',
    [
      '--no-playlist',
      '--no-warnings',
      '--skip-download',
      '--dump-single-json',
      '--',
      `https://www.youtube.com/watch?v=${videoId}`,
    ],
    { timeout: 15000, maxBuffer: 8 * 1024 * 1024 },
  );
  return JSON.parse(stdout);
}

async function resolveYouTubeViaYtDlp(videoId, { audioOnly = false } = {}) {
  try {
    const info = await fetchYtDlpVideoInfo(videoId);
    return await resolveYouTubeFormatsFromYtDlpInfo(info, { audioOnly });
  } catch {
    return null;
  }
}

const RESTRICTED_YT_AVAILABILITIES = new Set([
  'private',
  'needs_auth',
  'subscriber_only',
  'premium_only',
]);

async function fetchYouTubeYtDlpMeta(videoId) {
  try {
    const info = await fetchYtDlpVideoInfo(videoId);
    if (!info || (info.id && info.id !== videoId)) {
      return { ok: false, reason: 'unavailable' };
    }
    if (info.is_live === true || info.live_status === 'is_live') {
      return { ok: false, reason: 'live' };
    }
    const availability = String(info.availability || '').toLowerCase();
    if (availability && RESTRICTED_YT_AVAILABILITIES.has(availability)) {
      return { ok: false, reason: 'unavailable' };
    }

    // Warm the stream cache from this yt-dlp JSON so playback starts immediately
    // without spawning yt-dlp a second time on /api/media/resolve.
    const cacheKey = `youtube:${videoId}`;
    if (!getCached(streamCache, cacheKey)) {
      const resolved = await resolveYouTubeFormatsFromYtDlpInfo(info);
      if (resolved?.ok) {
        const { _pendingVideoPromise, ...cleanResolved } = resolved;
        const now = Date.now();
        const entry = {
          ...cleanResolved,
          createdAt: now,
          refreshedAt: 0,
          expiresAt: now + STREAM_CACHE_TTL_MS,
        };
        setCached(streamCache, cacheKey, entry);
        attachDeferredVideo(entry, _pendingVideoPromise);
      }
    }

    const title = typeof info.title === 'string' ? info.title : '';
    const author =
      typeof info.uploader === 'string' && info.uploader
        ? info.uploader
        : (typeof info.channel === 'string' ? info.channel : '');
    return {
      ok: true,
      title,
      author,
      playableInEmbed: false,
    };
  } catch {
    return { ok: false, reason: 'unavailable' };
  }
}

/**
 * Resolve a YouTube stream without reading or writing the stream cache.
 *
 * @param {string} videoId
 * @param {{ audioOnly?: boolean, ytDlpResolver?: (id: string, opts?: { audioOnly?: boolean }) => Promise<any> }} [options]
 */
export async function resolveYouTubeStreamUncached(
  videoId,
  { audioOnly = false, ytDlpResolver = resolveYouTubeViaYtDlp } = {},
) {
  const inner = await resolveYouTubeInnerTube(videoId, { audioOnly });
  if (inner && inner.ok === false && inner.reason === 'live') {
    return inner;
  }
  // If InnerTube returned a verified adaptive stream, use it immediately.
  if (inner?.ok && !inner.muxed) {
    return inner;
  }

  // Otherwise try yt-dlp for full-quality adaptive audio + 720p video.
  const ytdlp = await ytDlpResolver(videoId, { audioOnly });
  if (ytdlp && ytdlp.ok === false && ytdlp.reason === 'live') {
    return ytdlp;
  }
  if (ytdlp?.ok) {
    // Prefer a verified 128kbps muxed AAC+video stream over a low-bitrate
    // audio-only fallback (e.g. itag 139 48kbps) when high-bitrate adaptive failed.
    if (inner?.ok && inner.muxed && !ytdlp.videoStreamUrl && (ytdlp.audioBitrate || 0) < 96_000) {
      return inner;
    }
    return ytdlp;
  }

  if (inner?.ok) return inner;

  return {
    ok: false,
    fallback: 'iframe',
    reason: 'unavailable',
  };
}

/**
 * Fetch public YouTube track metadata via InnerTube mobile clients, falling
 * back to yt-dlp (which uses the host's configured JS runtime & cookies on
 * datacenter IPs where unauthenticated InnerTube hits LOGIN_REQUIRED).
 * Used when YouTube's /oembed endpoint returns 401/403 because the uploader
 * disabled iframe embedding (the media proxy can still stream it).
 *
 * @param {string} videoId
 * @param {{ fetchImpl?: typeof fetch, ytDlpFallback?: (id: string) => Promise<any> }} [options]
 */
export async function fetchYouTubeInnerTubeMeta(
  videoId,
  { fetchImpl = fetch, ytDlpFallback } = {},
) {
  if (!YOUTUBE_ID_RE.test(String(videoId || ''))) {
    return { ok: false, reason: 'invalid' };
  }
  for (const cfg of INNERTUBE_CLIENTS) {
    try {
      const response = await fetchImpl('https://www.youtube.com/youtubei/v1/player?prettyPrint=false', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'user-agent': cfg.userAgent,
        },
        body: JSON.stringify({
          videoId,
          context: { client: cfg.client },
        }),
        signal: AbortSignal.timeout(8000),
      });
      if (!response.ok) {
        response.body?.cancel?.().catch(() => {});
        continue;
      }

      const data = await response.json();
      const status = data?.playabilityStatus?.status;
      if (status !== 'OK') continue;

      const details = data?.videoDetails || {};
      if (details.videoId && details.videoId !== videoId) continue;
      const lengthSeconds = Number(details.lengthSeconds) || 0;
      if (details.isLive === true || (details.isLiveContent && lengthSeconds <= 0)) {
        return { ok: false, reason: 'live' };
      }
      const title = typeof details.title === 'string' ? details.title : '';
      const author = typeof details.author === 'string' ? details.author : '';
      return {
        ok: true,
        title,
        author,
        playableInEmbed: data?.playabilityStatus?.playableInEmbed !== false,
      };
    } catch {
      // Try next InnerTube client.
    }
  }

  const runYtDlp =
    typeof ytDlpFallback === 'function'
      ? ytDlpFallback
      : (fetchImpl === fetch && !useFixtures() ? fetchYouTubeYtDlpMeta : null);
  if (runYtDlp) {
    const fallback = await runYtDlp(videoId);
    if (fallback?.ok) return fallback;
    if (fallback?.reason === 'live') return fallback;
  }

  return { ok: false, reason: 'unavailable' };
}

function attachDeferredVideo(entry, pendingVideoPromise) {
  if (!entry || !pendingVideoPromise) return;
  const job = pendingVideoPromise
    .then((workingVideo) => {
      if (!workingVideo?.item?.url) return;
      if (!entry.videoStreamUrl) {
        entry.videoStreamUrl = workingVideo.item.url;
        entry.videoMimeType = workingVideo.item.mimeType || '';
        entry.videoContentLength = workingVideo.probe.contentLength || Number(workingVideo.item.contentLength) || 0;
        entry.videoUserAgent = workingVideo.ua || entry.userAgent;
      }
    })
    .catch(() => {})
    .finally(() => {
      if (entry._pendingVideoPromise === job) {
        entry._pendingVideoPromise = null;
      }
    });
  entry._pendingVideoPromise = job;
}

async function resolveYouTubeStream(videoId, { bypassCache = false, failedUrl = '', audioOnly = false } = {}) {
  const cacheKey = `youtube:${videoId}`;
  const cached = getCached(streamCache, cacheKey);
  const cachedMatchesFailed = Boolean(
    failedUrl && cached && (cached.audioStreamUrl === failedUrl || cached.videoStreamUrl === failedUrl),
  );
  const recentlyRefreshed = Boolean(cached?.refreshedAt && Date.now() - cached.refreshedAt < 1200);
  if (cached && (!bypassCache || (!cachedMatchesFailed && recentlyRefreshed))) {
    if (!audioOnly && !cached.videoStreamUrl && cached._pendingVideoPromise) {
      let timer = null;
      await Promise.race([
        cached._pendingVideoPromise,
        new Promise((resolve) => {
          timer = setTimeout(resolve, VIDEO_PROBE_BUDGET_MS);
          timer.unref?.();
        }),
      ]);
      if (timer) clearTimeout(timer);
    }
    return cached;
  }

  if (useFixtures()) {
    const now = Date.now();
    const entry = {
      ok: true,
      fixture: true,
      provider: 'youtube',
      kind: 'progressive',
      mimeType: 'audio/wav',
      videoMimeType: '',
      duration: 4,
      createdAt: now,
      refreshedAt: bypassCache ? now : 0,
      expiresAt: now + STREAM_CACHE_TTL_MS,
    };
    setCached(streamCache, cacheKey, entry);
    return entry;
  }

  if (bypassCache) {
    if (inFlightRefreshes.has(cacheKey)) {
      return inFlightRefreshes.get(cacheKey);
    }
  } else if (inFlightStreams.has(cacheKey)) {
    return inFlightStreams.get(cacheKey);
  }

  const job = (async () => {
    const resolved = await resolveYouTubeStreamUncached(videoId, { audioOnly });
    if (!resolved || !resolved.ok) {
      return {
        ok: false,
        fallback: 'iframe',
        reason: resolved?.reason || 'unavailable',
      };
    }
    const { _pendingVideoPromise, ...cleanResolved } = resolved;
    const now = Date.now();
    const entry = {
      ...cleanResolved,
      createdAt: now,
      refreshedAt: bypassCache ? now : 0,
      expiresAt: now + STREAM_CACHE_TTL_MS,
    };
    setCached(streamCache, cacheKey, entry);
    attachDeferredVideo(entry, _pendingVideoPromise);
    return entry;
  })();

  const flightMap = bypassCache ? inFlightRefreshes : inFlightStreams;
  flightMap.set(cacheKey, job);
  try {
    return await job;
  } finally {
    if (flightMap.get(cacheKey) === job) flightMap.delete(cacheKey);
  }
}

async function getSoundCloudClientId(forceRefresh = false) {
  if (!forceRefresh && scClientIdCache.value && scClientIdCache.expiresAt > Date.now()) {
    return scClientIdCache.value;
  }
  if (!forceRefresh && scClientIdInFlight) {
    return scClientIdInFlight;
  }

  const job = (async () => {
    try {
      const home = await fetch('https://soundcloud.com/', {
        headers: { 'user-agent': BROWSER_UA, accept: 'text/html' },
        signal: AbortSignal.timeout(8000),
      });
      if (!home.ok) {
        home.body?.cancel?.().catch(() => {});
        return '';
      }
      const html = await home.text();
      const scripts = [
        ...html.matchAll(/<script[^>]+src="(https:\/\/a-v2\.sndcdn\.com\/assets\/[^"]+\.js)"/g),
      ].map((match) => match[1]);

      for (const scriptUrl of scripts.reverse()) {
        try {
          const response = await fetch(scriptUrl, {
            headers: { 'user-agent': BROWSER_UA },
            signal: AbortSignal.timeout(6000),
          });
          if (!response.ok) {
            response.body?.cancel?.().catch(() => {});
            continue;
          }
          const js = await response.text();
          const match =
            js.match(/client_id:"([A-Za-z0-9]{20,40})"/)
            || js.match(/client_id=([A-Za-z0-9]{20,40})/);
          if (match) {
            scClientIdCache = {
              value: match[1],
              expiresAt: Date.now() + CLIENT_ID_TTL_MS,
            };
            return match[1];
          }
        } catch {
          // Try the next asset bundle.
        }
      }
      return '';
    } catch {
      return '';
    } finally {
      if (scClientIdInFlight === job) scClientIdInFlight = null;
    }
  })();

  scClientIdInFlight = job;
  return job;
}

function chooseSoundCloudTranscoding(transcodings = []) {
  const valid = transcodings.filter((item) => item?.url && item?.format?.protocol);
  if (valid.length === 0) return null;

  const full = valid.filter((item) => !item.snipped);
  const pool = full.length > 0 ? full : valid;

  const progressiveMp3 = pool.find(
    (item) =>
      item.format.protocol === 'progressive'
      && String(item.format.mime_type || '').includes('audio/mpeg'),
  );
  if (progressiveMp3) return progressiveMp3;

  const progressiveAny = pool.find((item) => item.format.protocol === 'progressive');
  if (progressiveAny) return progressiveAny;

  const hlsMp4 = pool
    .filter(
      (item) =>
        item.format.protocol === 'hls'
        && String(item.format.mime_type || '').includes('audio/mp4'),
    )
    .sort((a, b) => {
      const rank = (item) => (item.quality === 'hq' ? 3 : item.preset === 'aac_160k' ? 2 : 1);
      return rank(b) - rank(a);
    })[0];
  if (hlsMp4) return hlsMp4;

  const hlsMp3 = pool.find(
    (item) =>
      item.format.protocol === 'hls'
      && String(item.format.mime_type || '').includes('audio/mpeg'),
  );
  if (hlsMp3) return hlsMp3;

  return null;
}

async function fetchSoundCloudTrackMedia(trackId) {
  let clientId = await getSoundCloudClientId(false);
  if (!clientId) {
    return { ok: false, fallback: 'iframe', reason: 'no-client-id' };
  }

  let trackResponse = await fetch(
    `https://api-v2.soundcloud.com/tracks/${trackId}?client_id=${encodeURIComponent(clientId)}`,
    { headers: { 'user-agent': BROWSER_UA, accept: 'application/json' }, signal: AbortSignal.timeout(8000) },
  );
  if (trackResponse.status === 401 || trackResponse.status === 403) {
    trackResponse.body?.cancel?.().catch(() => {});
    clientId = await getSoundCloudClientId(true);
    if (!clientId) return { ok: false, fallback: 'iframe', reason: 'no-client-id' };
    trackResponse = await fetch(
      `https://api-v2.soundcloud.com/tracks/${trackId}?client_id=${encodeURIComponent(clientId)}`,
      { headers: { 'user-agent': BROWSER_UA, accept: 'application/json' }, signal: AbortSignal.timeout(8000) },
    );
  }
  if (!trackResponse.ok) {
    trackResponse.body?.cancel?.().catch(() => {});
    return { ok: false, fallback: 'iframe', reason: `track-${trackResponse.status}` };
  }

  const track = await trackResponse.json();
  const transcoding = chooseSoundCloudTranscoding(track?.media?.transcodings || []);
  if (!transcoding) {
    return { ok: false, fallback: 'iframe', reason: 'no-transcoding' };
  }

  const safeTranscodingUrl = safeUpstreamMediaUrl(transcoding.url);
  if (!safeTranscodingUrl) {
    return { ok: false, fallback: 'iframe', reason: 'invalid-transcoding-url' };
  }
  const sep = safeTranscodingUrl.includes('?') ? '&' : '?';
  let resolveResp = await fetchAllowed(
    `${safeTranscodingUrl}${sep}client_id=${encodeURIComponent(clientId)}`,
    { headers: { 'user-agent': BROWSER_UA, accept: 'application/json' }, signal: AbortSignal.timeout(8000) },
  );
  if (resolveResp.status === 401 || resolveResp.status === 403) {
    resolveResp.body?.cancel?.().catch(() => {});
    clientId = await getSoundCloudClientId(true);
    if (!clientId) return { ok: false, fallback: 'iframe', reason: 'no-client-id' };
    resolveResp = await fetchAllowed(
      `${safeTranscodingUrl}${sep}client_id=${encodeURIComponent(clientId)}`,
      { headers: { 'user-agent': BROWSER_UA, accept: 'application/json' }, signal: AbortSignal.timeout(8000) },
    );
  }
  if (!resolveResp.ok) {
    resolveResp.body?.cancel?.().catch(() => {});
    return { ok: false, fallback: 'iframe', reason: `media-${resolveResp.status}` };
  }

  const mediaPayload = await resolveResp.json();
  const resolvedUrl = safeUpstreamMediaUrl(mediaPayload?.url);
  if (!resolvedUrl) {
    return { ok: false, fallback: 'iframe', reason: 'invalid-media-url' };
  }

  const rawDurationMs = transcoding.snipped
    ? (Number(transcoding.duration) || 0)
    : (Number(track?.duration) || Number(transcoding.duration) || 0);
  const duration = Math.max(0, rawDurationMs / 1000);
  const mimeType = transcoding.format.mime_type || 'audio/mpeg';

  if (transcoding.format.protocol === 'progressive') {
    return {
      ok: true,
      provider: 'soundcloud',
      kind: 'progressive',
      audioStreamUrl: resolvedUrl,
      mimeType,
      userAgent: BROWSER_UA,
      duration,
    };
  }

  // HLS playlist: fetch and rewrite segment URLs through our same-origin proxy.
  const m3u8Response = await fetchAllowed(resolvedUrl, {
    headers: { 'user-agent': BROWSER_UA },
    signal: AbortSignal.timeout(8000),
  });
  if (!m3u8Response.ok) {
    m3u8Response.body?.cancel?.().catch(() => {});
    return { ok: false, fallback: 'iframe', reason: `hls-${m3u8Response.status}` };
  }
  const m3u8Text = await m3u8Response.text();
  const manifest = parseHlsManifest(m3u8Text, resolvedUrl);
  if (manifest.segments.length === 0) {
    return { ok: false, fallback: 'iframe', reason: 'empty-hls' };
  }

  return {
    ok: true,
    provider: 'soundcloud',
    kind: 'hls',
    manifest,
    mimeType,
    duration: transcoding.snipped
      ? (manifest.totalDuration || duration)
      : (duration || manifest.totalDuration),
  };
}

/**
 * Resolve a public SoundCloud track URL via SoundCloud's API v2 when oEmbed
 * refuses the track because embedding is disabled. Only tracks with streamable
 * transcodings that the media proxy can play are accepted.
 */
export async function fetchSoundCloudApiMeta(pageUrl, { fetchImpl = fetch, clientId: providedClientId = '' } = {}) {
  let clientId = providedClientId || (await getSoundCloudClientId(false));
  if (!clientId) {
    return { ok: false, error: 'That SoundCloud track is private, removed, or not embeddable.' };
  }

  const requestResolve = (cid) =>
    fetchImpl(
      `https://api-v2.soundcloud.com/resolve?url=${encodeURIComponent(pageUrl)}&client_id=${encodeURIComponent(cid)}`,
      {
        headers: { 'user-agent': BROWSER_UA, accept: 'application/json' },
        signal: AbortSignal.timeout(8000),
      },
    );

  let response;
  try {
    response = await requestResolve(clientId);
    if ((response.status === 401 || response.status === 403) && !providedClientId) {
      response.body?.cancel?.().catch(() => {});
      clientId = await getSoundCloudClientId(true);
      if (!clientId) {
        return { ok: false, error: 'That SoundCloud track is private, removed, or not embeddable.' };
      }
      response = await requestResolve(clientId);
    }
  } catch {
    return { ok: false, error: "Couldn't reach SoundCloud. Try again in a moment." };
  }

  if (!response.ok) {
    response.body?.cancel?.().catch(() => {});
    return { ok: false, error: 'That SoundCloud track is private, removed, or unavailable.' };
  }

  let track;
  try {
    track = await response.json();
  } catch {
    return { ok: false, error: "Couldn't read that SoundCloud track." };
  }

  if (track?.kind === 'playlist') {
    return { ok: false, isPlaylist: true, error: 'That link is a SoundCloud playlist.' };
  }

  const trackId = String(track?.id ?? '');
  if (track?.kind !== 'track' || !SOUNDCLOUD_ID_RE.test(trackId)) {
    return { ok: false, error: 'That SoundCloud track is private, removed, or unavailable.' };
  }
  if (track?.policy === 'BLOCK') {
    return { ok: false, error: 'That SoundCloud track is blocked from streaming.' };
  }

  const transcoding = chooseSoundCloudTranscoding(track?.media?.transcodings || []);
  if (!transcoding) {
    return { ok: false, error: 'That SoundCloud track is not streamable.' };
  }

  const rawArtwork = String(track.artwork_url || track.user?.avatar_url || '').replace(
    /-large\.jpg$/i,
    '-t500x500.jpg',
  );

  return {
    ok: true,
    provider: 'soundcloud',
    sourceId: `https://api.soundcloud.com/tracks/${trackId}`,
    sourceUrl: pageUrl,
    embedUrl: '',
    title: typeof track.title === 'string' ? track.title : '',
    author: typeof track.user?.username === 'string'
      ? track.user.username
      : (typeof track.user?.full_name === 'string' ? track.user.full_name : ''),
    thumbnail: safeArtworkUrl(rawArtwork),
  };
}

function cleanMetaText(value, max) {
  if (typeof value !== 'string') return '';
  return value.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

function buildSoundCloudEmbedUrl(apiUrl) {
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

function normalizeSoundCloudTrackUrl(track) {
  const raw = typeof track?.permalink_url === 'string' ? track.permalink_url.trim() : '';
  if (raw) {
    try {
      const url = new URL(raw);
      if (url.protocol === 'http:' || url.protocol === 'https:') {
        const host = url.hostname.toLowerCase().replace(/^www\./, '').replace(/^m\./, '');
        if (host === 'soundcloud.com') {
          const segments = url.pathname.split('/').filter(Boolean);
          if (segments.length === 2 && segments[1].toLowerCase() !== 'sets') {
            return `https://soundcloud.com/${segments[0]}/${segments[1]}`;
          }
          if (segments.length === 3 && segments[1].toLowerCase() !== 'sets' && /^s-/i.test(segments[2])) {
            return `https://soundcloud.com/${segments[0]}/${segments[1]}`;
          }
        }
      }
    } catch {
      // Fall through to permalink synthesis.
    }
  }
  const userSlug = typeof track?.user?.permalink === 'string' ? track.user.permalink.trim() : '';
  const trackSlug = typeof track?.permalink === 'string' ? track.permalink.trim() : '';
  if (userSlug && trackSlug && !userSlug.includes('/') && !trackSlug.includes('/') && trackSlug.toLowerCase() !== 'sets') {
    return `https://soundcloud.com/${userSlug}/${trackSlug}`;
  }
  return '';
}

function normalizeSoundCloudPlaylistUrl(rawUrl, fallbackUrl) {
  for (const candidate of [rawUrl, fallbackUrl]) {
    if (typeof candidate !== 'string' || !candidate.trim()) continue;
    try {
      const url = new URL(candidate.trim());
      if (url.protocol !== 'http:' && url.protocol !== 'https:') continue;
      const host = url.hostname.toLowerCase().replace(/^www\./, '').replace(/^m\./, '');
      if (host !== 'soundcloud.com') continue;
      const segments = url.pathname.split('/').filter(Boolean);
      if (segments.length >= 3 && segments[1].toLowerCase() === 'sets') {
        return `https://soundcloud.com/${segments.join('/')}`;
      }
    } catch {
      // Ignore malformed candidate.
    }
  }
  return typeof fallbackUrl === 'string' ? fallbackUrl : '';
}

/**
 * Resolve a public SoundCloud playlist (set) via SoundCloud's API v2 and
 * hydrate any stub track entries in batches while preserving playlist order.
 */
export async function fetchSoundCloudPlaylistApi(
  pageUrl,
  { fetchImpl = fetch, clientId: providedClientId = '', timeBudgetMs = 15000 } = {},
) {
  const deadline = Date.now() + timeBudgetMs;
  let clientId = providedClientId || (await getSoundCloudClientId(false));
  if (!clientId) {
    return { ok: false, error: "Couldn't reach SoundCloud. Try again in a moment." };
  }

  const requestResolve = (cid) =>
    fetchImpl(
      `https://api-v2.soundcloud.com/resolve?url=${encodeURIComponent(pageUrl)}&client_id=${encodeURIComponent(cid)}`,
      {
        headers: { 'user-agent': BROWSER_UA, accept: 'application/json' },
        signal: AbortSignal.timeout(8000),
      },
    );

  let response;
  try {
    response = await requestResolve(clientId);
    if ((response.status === 401 || response.status === 403) && !providedClientId) {
      response.body?.cancel?.().catch(() => {});
      clientId = await getSoundCloudClientId(true);
      if (!clientId) {
        return { ok: false, error: 'That SoundCloud playlist is private, removed, or unavailable.' };
      }
      response = await requestResolve(clientId);
    }
  } catch {
    return { ok: false, error: "Couldn't reach SoundCloud. Try again in a moment." };
  }

  if (!response.ok) {
    response.body?.cancel?.().catch(() => {});
    return { ok: false, error: 'That SoundCloud playlist is private, removed, or unavailable.' };
  }

  let playlist;
  try {
    playlist = await response.json();
  } catch {
    return { ok: false, error: "Couldn't read that SoundCloud playlist." };
  }

  const playlistId = String(playlist?.id ?? '');
  if (playlist?.kind !== 'playlist' || !SOUNDCLOUD_ID_RE.test(playlistId)) {
    return { ok: false, error: 'That SoundCloud playlist is private, removed, or unavailable.' };
  }

  const rawTracks = Array.isArray(playlist.tracks) ? playlist.tracks : [];
  if (rawTracks.length === 0) {
    return { ok: false, error: 'That SoundCloud playlist is empty, private, or unavailable.' };
  }

  // SoundCloud API v2 returns full track payloads for the first few entries and
  // stub `{ id }` records for the rest. Hydrate stubs in batches of 50.
  const stubIds = [];
  const seenStubs = new Set();
  for (const entry of rawTracks) {
    const id = String(entry?.id ?? '');
    if (!SOUNDCLOUD_ID_RE.test(id)) continue;
    const isFull = typeof entry?.title === 'string' && Array.isArray(entry?.media?.transcodings);
    if (!isFull && !seenStubs.has(id)) {
      seenStubs.add(id);
      stubIds.push(id);
    }
  }

  const hydratedById = new Map();
  const batches = [];
  for (let i = 0; i < stubIds.length; i += 50) {
    batches.push(stubIds.slice(i, i + 50));
  }

  const secretToken = typeof playlist.secret_token === 'string' && playlist.secret_token.trim()
    ? playlist.secret_token.trim()
    : '';

  const hydrateBatch = async (ids) => {
    const remaining = deadline - Date.now();
    if (remaining <= 1000) return;
    try {
      const secretParams = secretToken
        ? `&playlistId=${encodeURIComponent(playlistId)}&playlistSecretToken=${encodeURIComponent(secretToken)}`
        : '';
      const batchResp = await fetchImpl(
        `https://api-v2.soundcloud.com/tracks?ids=${encodeURIComponent(ids.join(','))}${secretParams}&client_id=${encodeURIComponent(clientId)}`,
        {
          headers: { 'user-agent': BROWSER_UA, accept: 'application/json' },
          signal: AbortSignal.timeout(Math.min(8000, Math.max(2000, remaining))),
        },
      );
      if (!batchResp.ok) {
        batchResp.body?.cancel?.().catch(() => {});
        return;
      }
      const items = await batchResp.json();
      if (!Array.isArray(items)) return;
      for (const item of items) {
        const id = String(item?.id ?? '');
        if (SOUNDCLOUD_ID_RE.test(id)) hydratedById.set(id, item);
      }
    } catch {
      // Partial hydration failure still keeps already-resolved tracks.
    }
  };

  for (let i = 0; i < batches.length; i += 4) {
    if (deadline - Date.now() <= 1000) break;
    await Promise.all(batches.slice(i, i + 4).map(hydrateBatch));
  }

  const tracks = [];
  const seenSources = new Set();
  const playlistApiUrl = `https://api.soundcloud.com/playlists/${playlistId}`;
  const playlistEmbeddable = !secretToken
    && playlist.sharing !== 'private'
    && (!playlist.embeddable_by || playlist.embeddable_by === 'all');

  for (let rawIndex = 0; rawIndex < rawTracks.length; rawIndex += 1) {
    const entry = rawTracks[rawIndex];
    const id = String(entry?.id ?? '');
    if (!SOUNDCLOUD_ID_RE.test(id)) continue;
    const full = hydratedById.get(id) || entry;
    if (!full || typeof full.title !== 'string') continue;
    if (full.policy === 'BLOCK') continue;
    const embeddable = !full.embeddable_by || full.embeddable_by === 'all';
    const transcodings = Array.isArray(full?.media?.transcodings) ? full.media.transcodings : [];
    const hasProxyStream = Boolean(chooseSoundCloudTranscoding(transcodings));
    // Keep embeddable tracks that only expose DRM-encrypted HLS (e.g.
    // cbc-encrypted-hls / ctr-encrypted-hls) so playback falls back cleanly
    // to SoundCloud's official iframe widget, matching single-track behavior.
    if (!hasProxyStream && !(embeddable && full.streamable !== false && transcodings.length > 0)) {
      continue;
    }

    const sourceUrl = normalizeSoundCloudTrackUrl(full);
    if (!sourceUrl) continue;

    const sourceId = `https://api.soundcloud.com/tracks/${id}`;
    if (seenSources.has(sourceId)) continue;
    seenSources.add(sourceId);

    const rawArtwork = String(full.artwork_url || full.user?.avatar_url || '').replace(
      /-large\.jpg$/i,
      '-t500x500.jpg',
    );
    tracks.push({
      provider: 'soundcloud',
      sourceId,
      sourceUrl,
      embedUrl: embeddable ? buildSoundCloudEmbedUrl(sourceId) : '',
      title: cleanMetaText(full.title, 200) || 'SoundCloud track',
      author: cleanMetaText(full.user?.username || full.user?.full_name, 120),
      thumbnail: safeArtworkUrl(rawArtwork),
      drmOnly: !hasProxyStream,
      ...(playlistEmbeddable && embeddable
        ? { playlistId: playlistApiUrl, playlistIndex: rawIndex }
        : {}),
    });
  }

  if (tracks.length === 0) {
    return { ok: false, error: 'That SoundCloud playlist has no playable tracks.' };
  }

  const rawPlaylistArt = String(playlist.artwork_url || playlist.user?.avatar_url || '').replace(
    /-large\.jpg$/i,
    '-t500x500.jpg',
  );

  return {
    ok: true,
    kind: 'playlist',
    provider: 'soundcloud',
    playlistId: `https://api.soundcloud.com/playlists/${playlistId}`,
    sourceUrl: normalizeSoundCloudPlaylistUrl(playlist.permalink_url, pageUrl),
    title: cleanMetaText(playlist.title, 200) || 'SoundCloud playlist',
    author: cleanMetaText(playlist.user?.username || playlist.user?.full_name, 120),
    thumbnail: safeArtworkUrl(rawPlaylistArt) || tracks[0].thumbnail,
    tracks,
  };
}

const SOUNDCLOUD_TRACK_URL_RE = /^https:\/\/api\.soundcloud\.com\/tracks\/(\d{1,15})$/;
const SOUNDCLOUD_PLAYLIST_URL_RE = /^https:\/\/api\.soundcloud\.com\/playlists\/(\d{1,15})$/;

/**
 * Inspect whether a SoundCloud track only exposes DRM-encrypted transcodings
 * (e.g. cbc-encrypted-hls / ctr-encrypted-hls) that cannot be streamed through
 * our native media proxy, along with its duration in seconds (used to score
 * optional YouTube match proposals). Fail-open on network/API errors.
 */
export async function inspectSoundCloudTrackDrm(
  sourceIdOrTrackId,
  { fetchImpl = fetch, clientId = '' } = {},
) {
  const raw = String(sourceIdOrTrackId || '').trim();
  const trackId = SOUNDCLOUD_ID_RE.test(raw)
    ? raw
    : (raw.match(SOUNDCLOUD_TRACK_URL_RE)?.[1] || '');
  if (!trackId) return { drmOnly: false, durationSec: 0 };

  const isDefaultFetch = fetchImpl === fetch && !clientId;
  if (useFixtures() && isDefaultFetch) return { drmOnly: false, durationSec: 0 };

  if (isDefaultFetch) {
    const cachedDrm = getCached(scDrmCache, trackId);
    if (cachedDrm !== null) {
      return {
        drmOnly: Boolean(cachedDrm.drmOnly),
        durationSec: Number(cachedDrm.durationSec) || 0,
      };
    }
    const cachedStream = getCached(streamCache, `soundcloud:${trackId}`);
    if (cachedStream?.ok) {
      return { drmOnly: false, durationSec: Number(cachedStream.duration) || 0 };
    }
  }

  let activeClientId = clientId || await getSoundCloudClientId(false);
  if (!activeClientId) return { drmOnly: false, durationSec: 0 };

  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const resp = await fetchImpl(
        `https://api-v2.soundcloud.com/tracks/${trackId}?client_id=${encodeURIComponent(activeClientId)}`,
        {
          headers: { 'user-agent': BROWSER_UA, accept: 'application/json' },
          signal: AbortSignal.timeout(5000),
        },
      );
      if ((resp.status === 401 || resp.status === 403) && attempt === 0 && !clientId) {
        resp.body?.cancel?.().catch(() => {});
        activeClientId = await getSoundCloudClientId(true);
        if (!activeClientId) return { drmOnly: false, durationSec: 0 };
        continue;
      }
      if (!resp.ok) {
        resp.body?.cancel?.().catch(() => {});
        return { drmOnly: false, durationSec: 0 };
      }
      const track = await resp.json();
      const transcodings = Array.isArray(track?.media?.transcodings) ? track.media.transcodings : [];
      const hasProxyStream = Boolean(chooseSoundCloudTranscoding(transcodings));
      const drmOnly = !hasProxyStream && transcodings.length > 0;
      const rawMs = Number(track?.full_duration) || Number(track?.duration) || 0;
      const durationSec = rawMs > 0 ? Math.round(rawMs / 1000) : 0;
      if (isDefaultFetch) {
        setCached(scDrmCache, trackId, { drmOnly, durationSec, expiresAt: Date.now() + 15 * 60_000 }, 128);
      }
      return { drmOnly, durationSec };
    } catch {
      return { drmOnly: false, durationSec: 0 };
    }
  }
  return { drmOnly: false, durationSec: 0 };
}

export async function isSoundCloudTrackDrmOnly(sourceIdOrTrackId, options = {}) {
  const info = await inspectSoundCloudTrackDrm(sourceIdOrTrackId, options);
  return Boolean(info.drmOnly);
}

/**
 * Pure selector for picking the best public, embeddable SoundCloud album or
 * playlist shared by at least two tracks in a room.
 *
 * Ranking order:
 * 1. Official albums (`is_album === true`) beat general playlists.
 * 2. More newly matched unlinked tracks (`unlinkedMatches.length`).
 * 3. More total matched room tracks (`totalRoomHits`, must be >= 2).
 * 4. Smaller playlist size (`tracks.length`), so a 15-track album beats a
 *    400-track "Likes" compilation.
 */
export function pickBestSharedSoundCloudPlaylist(
  candidates,
  allTrackIds,
  remainingTrackIds,
  { maxIndex = 500 } = {},
) {
  if (!Array.isArray(candidates) || candidates.length === 0) return null;
  const allSet = allTrackIds instanceof Set ? allTrackIds : new Set(allTrackIds || []);
  const remainingSet = remainingTrackIds instanceof Set ? remainingTrackIds : new Set(remainingTrackIds || []);
  if (allSet.size < 2 || remainingSet.size === 0) return null;

  let best = null;
  for (const pl of candidates) {
    if (!pl || typeof pl !== 'object' || pl.kind !== 'playlist') continue;
    const id = String(pl.id ?? '');
    if (!SOUNDCLOUD_ID_RE.test(id)) continue;
    if (pl.sharing === 'private') continue;
    if (pl.embeddable_by && pl.embeddable_by !== 'all') continue;
    if (!Array.isArray(pl.tracks) || pl.tracks.length < 2) continue;

    const limit = Math.min(pl.tracks.length, Math.max(0, Number(maxIndex) || 500));
    const seenAll = new Set();
    const unlinkedMatches = [];
    const seenUnlinked = new Set();

    for (let index = 0; index < limit; index += 1) {
      const tid = String(pl.tracks[index]?.id ?? '');
      if (!SOUNDCLOUD_ID_RE.test(tid)) continue;
      if (allSet.has(tid)) seenAll.add(tid);
      if (remainingSet.has(tid) && !seenUnlinked.has(tid)) {
        seenUnlinked.add(tid);
        unlinkedMatches.push({ trackId: tid, playlistIndex: index });
      }
    }

    if (seenAll.size < 2 || unlinkedMatches.length === 0) continue;

    const candidate = {
      playlistId: `https://api.soundcloud.com/playlists/${id}`,
      isAlbum: Boolean(pl.is_album),
      totalHits: seenAll.size,
      unlinkedMatches,
      trackCount: pl.tracks.length,
    };

    if (!best) {
      best = candidate;
      continue;
    }

    const better =
      (candidate.isAlbum !== best.isAlbum && candidate.isAlbum)
      || (candidate.isAlbum === best.isAlbum && (
        candidate.unlinkedMatches.length > best.unlinkedMatches.length
        || (
          candidate.unlinkedMatches.length === best.unlinkedMatches.length
          && (
            candidate.totalHits > best.totalHits
            || (candidate.totalHits === best.totalHits && candidate.trackCount < best.trackCount)
          )
        )
      ));

    if (better) best = candidate;
  }

  return best;
}

/**
 * Backfill `playlistId` and `playlistIndex` for legacy or individually queued
 * SoundCloud items in a room that share a public, embeddable album or playlist.
 *
 * Returns `{ itemId, playlistId, playlistIndex }[]` for items that had no
 * `playlistId` yet. Never throws; returns `[]` on fixture mode or API failure.
 */
export async function backfillSoundCloudPlaylistMeta(
  items,
  { fetchImpl = fetch, clientId = '', maxSeeds = 8, maxIndex = 500 } = {},
) {
  if (!Array.isArray(items) || items.length < 2) return [];
  if (useFixtures() && fetchImpl === fetch && !clientId) return [];

  const eligible = [];
  for (const item of items) {
    if (!item || item.provider !== 'soundcloud' || !item.embedUrl || typeof item.id !== 'string') continue;
    const match = String(item.sourceId || '').match(SOUNDCLOUD_TRACK_URL_RE);
    if (!match) continue;
    eligible.push({ item, trackId: match[1] });
  }
  if (eligible.length < 2) return [];

  const unlinkedByTrackId = new Map();
  const existingPlaylistIds = new Set();
  const allTrackIds = new Set();

  for (const { item, trackId } of eligible) {
    allTrackIds.add(trackId);
    if (item.playlistId) {
      const plMatch = String(item.playlistId).match(SOUNDCLOUD_PLAYLIST_URL_RE);
      if (plMatch) existingPlaylistIds.add(plMatch[1]);
    } else {
      let list = unlinkedByTrackId.get(trackId);
      if (!list) {
        list = [];
        unlinkedByTrackId.set(trackId, list);
      }
      list.push(item);
    }
  }
  if (unlinkedByTrackId.size === 0) return [];

  let activeClientId = clientId || await getSoundCloudClientId();
  if (!activeClientId) return [];

  const fetchScJson = async (urlBuilder) => {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      if (!activeClientId) return null;
      try {
        const resp = await fetchImpl(urlBuilder(activeClientId), {
          headers: { 'user-agent': BROWSER_UA, accept: 'application/json' },
          signal: AbortSignal.timeout(8000),
        });
        if ((resp.status === 401 || resp.status === 403) && attempt === 0 && !clientId) {
          resp.body?.cancel?.().catch(() => {});
          activeClientId = await getSoundCloudClientId(true);
          continue;
        }
        if (!resp.ok) {
          resp.body?.cancel?.().catch(() => {});
          return null;
        }
        return await resp.json();
      } catch {
        return null;
      }
    }
    return null;
  };

  const remainingTrackIds = new Set(unlinkedByTrackId.keys());
  const updates = [];

  const applyWinner = (winner) => {
    if (!winner) return;
    for (const { trackId, playlistIndex } of winner.unlinkedMatches) {
      const matchedItems = unlinkedByTrackId.get(trackId) || [];
      for (const item of matchedItems) {
        updates.push({
          itemId: item.id,
          playlistId: winner.playlistId,
          playlistIndex,
        });
      }
      remainingTrackIds.delete(trackId);
    }
  };

  // Phase 1: Match unlinked tracks against any public embeddable playlist
  // already referenced by other items in the same room.
  for (const plId of existingPlaylistIds) {
    if (remainingTrackIds.size === 0) break;
    const pl = await fetchScJson(
      (cid) => `https://api-v2.soundcloud.com/playlists/${plId}?client_id=${encodeURIComponent(cid)}`,
    );
    const winner = pickBestSharedSoundCloudPlaylist(
      pl ? [pl] : [],
      allTrackIds,
      remainingTrackIds,
      { maxIndex },
    );
    applyWinner(winner);
  }

  // Phase 2: Discover shared albums (preferred) or public playlists for
  // remaining unlinked SoundCloud tracks.
  let seedsTried = 0;
  for (const seedTrackId of [...remainingTrackIds]) {
    if (remainingTrackIds.size === 0 || seedsTried >= maxSeeds) break;
    if (!remainingTrackIds.has(seedTrackId)) continue;
    seedsTried += 1;

    const albumsData = await fetchScJson(
      (cid) => `https://api-v2.soundcloud.com/tracks/${seedTrackId}/albums?client_id=${encodeURIComponent(cid)}&limit=10`,
    );
    let winner = pickBestSharedSoundCloudPlaylist(
      Array.isArray(albumsData?.collection) ? albumsData.collection : [],
      allTrackIds,
      remainingTrackIds,
      { maxIndex },
    );

    if (!winner) {
      const playlistsData = await fetchScJson(
        (cid) => `https://api-v2.soundcloud.com/tracks/${seedTrackId}/playlists_without_albums?client_id=${encodeURIComponent(cid)}&limit=10`,
      );
      winner = pickBestSharedSoundCloudPlaylist(
        Array.isArray(playlistsData?.collection) ? playlistsData.collection : [],
        allTrackIds,
        remainingTrackIds,
        { maxIndex },
      );
    }

    applyWinner(winner);
  }

  return updates;
}

/**
 * Refresh signed SoundCloud HLS segment URLs in-place so multi-hour tracks
 * continue streaming seamlessly even after upstream CDN signatures expire.
 */
async function refreshSoundCloudHlsManifest(manifest) {
  if (!manifest?.trackId) return false;
  if (manifest.refreshing) return manifest.refreshing;

  const job = (async () => {
    try {
      const fresh = await fetchSoundCloudTrackMedia(manifest.trackId);
      if (!fresh.ok || fresh.kind !== 'hls' || !fresh.manifest?.segments?.length) {
        return false;
      }
      manifest.initUrl = fresh.manifest.initUrl;
      manifest.segments = fresh.manifest.segments;
      manifest.totalDuration = fresh.manifest.totalDuration;
      manifest.targetDuration = fresh.manifest.targetDuration;
      manifest.version = fresh.manifest.version;
      manifest.expiresAt = Date.now() + HLS_CACHE_TTL_MS;
      return true;
    } catch {
      return false;
    } finally {
      manifest.refreshing = null;
    }
  })();

  manifest.refreshing = job;
  return job;
}

async function resolveSoundCloudStream(trackId, { bypassCache = false, failedUrl = '' } = {}) {
  const cacheKey = `soundcloud:${trackId}`;
  const cached = getCached(streamCache, cacheKey);
  const cachedMatchesFailed = Boolean(failedUrl && cached && cached.audioStreamUrl === failedUrl);
  const recentlyRefreshed = Boolean(cached?.refreshedAt && Date.now() - cached.refreshedAt < 1200);
  if (cached && (!bypassCache || (!cachedMatchesFailed && recentlyRefreshed))) {
    return cached;
  }

  if (useFixtures()) {
    const now = Date.now();
    if (trackId === '100002') {
      const token = randomBytes(12).toString('hex');
      const wav = getFixtureWav();
      const manifest = {
        fixture: true,
        fixtureInit: Buffer.alloc(0),
        fixtureSegments: [wav],
        initUrl: '',
        segments: [{ url: '', start: 0, duration: 4 }],
        totalDuration: 4,
        targetDuration: 4,
        version: 7,
        mimeType: 'audio/wav',
        expiresAt: now + HLS_CACHE_TTL_MS,
      };
      setCached(hlsCache, token, manifest);
      const entry = {
        ok: true,
        fixture: true,
        provider: 'soundcloud',
        kind: 'hls',
        token,
        mimeType: 'audio/wav',
        duration: 4,
        createdAt: now,
        refreshedAt: bypassCache ? now : 0,
        expiresAt: now + SC_STREAM_CACHE_TTL_MS,
      };
      setCached(streamCache, cacheKey, entry);
      return entry;
    }

    const entry = {
      ok: true,
      fixture: true,
      provider: 'soundcloud',
      kind: 'progressive',
      mimeType: 'audio/wav',
      duration: 4,
      createdAt: now,
      refreshedAt: bypassCache ? now : 0,
      expiresAt: now + SC_STREAM_CACHE_TTL_MS,
    };
    setCached(streamCache, cacheKey, entry);
    return entry;
  }

  if (bypassCache) {
    if (inFlightRefreshes.has(cacheKey)) {
      return inFlightRefreshes.get(cacheKey);
    }
  } else if (inFlightStreams.has(cacheKey)) {
    return inFlightStreams.get(cacheKey);
  }

  const job = (async () => {
    const fetched = await fetchSoundCloudTrackMedia(trackId);
    if (!fetched.ok) return fetched;

    if (fetched.kind === 'progressive') {
      const now = Date.now();
      const entry = {
        ...fetched,
        createdAt: now,
        refreshedAt: bypassCache ? now : 0,
        expiresAt: now + SC_STREAM_CACHE_TTL_MS,
      };
      setCached(streamCache, cacheKey, entry);
      return entry;
    }

    const now = Date.now();
    const token = randomBytes(12).toString('hex');
    setCached(hlsCache, token, {
      ...fetched.manifest,
      trackId,
      mimeType: fetched.mimeType,
      refreshing: null,
      expiresAt: now + HLS_CACHE_TTL_MS,
    });

    const entry = {
      ok: true,
      provider: 'soundcloud',
      kind: 'hls',
      token,
      mimeType: fetched.mimeType,
      duration: fetched.duration,
      createdAt: now,
      refreshedAt: bypassCache ? now : 0,
      expiresAt: now + SC_STREAM_CACHE_TTL_MS,
    };
    setCached(streamCache, cacheKey, entry);
    return entry;
  })();

  const flightMap = bypassCache ? inFlightRefreshes : inFlightStreams;
  flightMap.set(cacheKey, job);
  try {
    return await job;
  } finally {
    if (flightMap.get(cacheKey) === job) flightMap.delete(cacheKey);
  }
}

function validateTrackParams(provider, id) {
  if (provider === 'youtube') {
    return YOUTUBE_ID_RE.test(String(id || '')) ? { provider: 'youtube', id: String(id) } : null;
  }
  if (provider === 'soundcloud') {
    return SOUNDCLOUD_ID_RE.test(String(id || '')) ? { provider: 'soundcloud', id: String(id) } : null;
  }
  return null;
}

function sendBufferWithRange(req, res, buffer, contentType) {
  const total = buffer.length;
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Content-Type', contentType);
  res.setHeader('Cache-Control', 'private, max-age=300, no-transform');

  const rangeHeader = req.headers.range;
  if (rangeHeader) {
    const parsed = parseByteRange(rangeHeader, total);
    if (!parsed || parsed.invalid) {
      res.setHeader('Content-Range', `bytes */${total}`);
      res.status(416).end();
      return;
    }
    const slice = buffer.subarray(parsed.start, parsed.end + 1);
    res.status(206);
    res.setHeader('Content-Range', `bytes ${parsed.start}-${parsed.end}/${total}`);
    res.setHeader('Content-Length', String(slice.length));
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    res.end(slice);
    return;
  }

  res.status(200);
  res.setHeader('Content-Length', String(total));
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  res.end(buffer);
}

const UPSTREAM_CONNECT_TIMEOUT_MS = 12_000;
const UPSTREAM_IDLE_TIMEOUT_MS = 20_000;

async function fetchWithConnectTimeout(runFetch, controller, timeoutMs = UPSTREAM_CONNECT_TIMEOUT_MS) {
  let timedOut = false;
  const timer = timeoutMs > 0
    ? setTimeout(() => {
      timedOut = true;
      if (!controller.signal.aborted) controller.abort();
    }, timeoutMs)
    : null;
  timer?.unref?.();
  try {
    return await runFetch(controller.signal);
  } catch (error) {
    if (timedOut) {
      const timeoutErr = new Error('Upstream connect timeout');
      timeoutErr.name = 'TimeoutError';
      throw timeoutErr;
    }
    throw error;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function pipeUpstreamResponse(
  req,
  res,
  upstream,
  controller,
  { idleTimeoutMs = UPSTREAM_IDLE_TIMEOUT_MS } = {},
) {
  let nodeStream = null;
  let idleTimer = null;
  let waitingForDrain = false;
  let streamEnded = false;
  const clearIdleTimer = () => {
    if (idleTimer) {
      clearTimeout(idleTimer);
      idleTimer = null;
    }
  };
  const armIdleTimer = () => {
    clearIdleTimer();
    if (!idleTimeoutMs || idleTimeoutMs <= 0 || waitingForDrain || streamEnded) return;
    idleTimer = setTimeout(() => {
      idleTimer = null;
      if (waitingForDrain || streamEnded) return;
      if (!controller.signal.aborted) controller.abort();
      if (nodeStream && !nodeStream.destroyed) nodeStream.destroy();
      if (!res.writableEnded) res.destroy();
    }, idleTimeoutMs);
    idleTimer.unref?.();
  };
  const onDrain = () => {
    if (!waitingForDrain) return;
    waitingForDrain = false;
    if (streamEnded || res.destroyed || res.writableEnded) return;
    if (nodeStream && !nodeStream.destroyed) {
      armIdleTimer();
      nodeStream.resume();
    }
  };
  const cleanup = () => {
    waitingForDrain = false;
    clearIdleTimer();
    res.off('drain', onDrain);
    if (!res.writableEnded && !controller.signal.aborted) controller.abort();
    if (nodeStream && !nodeStream.destroyed) nodeStream.destroy();
  };
  res.once('close', cleanup);

  res.status(upstream.status);
  const contentType = upstream.headers.get('content-type');
  const contentLength = upstream.headers.get('content-length');
  const contentRange = upstream.headers.get('content-range');
  const acceptRanges = upstream.headers.get('accept-ranges');

  if (contentType) res.setHeader('Content-Type', contentType);
  if (contentLength) res.setHeader('Content-Length', contentLength);
  if (contentRange) res.setHeader('Content-Range', contentRange);
  res.setHeader('Accept-Ranges', acceptRanges || 'bytes');
  res.setHeader('Cache-Control', 'private, max-age=300, no-transform');

  if (req.method === 'HEAD' || !upstream.body) {
    clearIdleTimer();
    upstream.body?.cancel().catch(() => {});
    res.end();
    return;
  }

  const expectedLength = Number(contentLength || 0);
  let bytesSent = 0;
  nodeStream = Readable.fromWeb(upstream.body);
  armIdleTimer();
  nodeStream.on('data', (chunk) => {
    bytesSent += chunk.length;
    if (res.destroyed || res.writableEnded) {
      cleanup();
      return;
    }
    const canContinue = res.write(chunk);
    if (!canContinue) {
      // Client TCP socket is backpressured (browser buffered ahead or paused):
      // pause upstream reads and disarm the upstream idle timer until drain so
      // long songs and paused streams are never killed by client backpressure.
      waitingForDrain = true;
      clearIdleTimer();
      nodeStream.pause();
      res.once('drain', onDrain);
    } else {
      armIdleTimer();
    }
  });
  nodeStream.on('error', () => {
    streamEnded = true;
    waitingForDrain = false;
    clearIdleTimer();
    res.off('drain', onDrain);
    // Destroy rather than end cleanly so the browser recognizes a truncated
    // stream instead of firing a premature "ended" event mid-song.
    if (!res.writableEnded) res.destroy();
  });
  nodeStream.on('end', () => {
    streamEnded = true;
    waitingForDrain = false;
    clearIdleTimer();
    res.off('drain', onDrain);
    if (expectedLength > 0 && bytesSent < expectedLength) {
      if (!res.writableEnded) res.destroy();
      return;
    }
    if (!res.writableEnded) res.end();
  });
  res.on('error', () => {
    streamEnded = true;
    waitingForDrain = false;
    clearIdleTimer();
    res.off('drain', onDrain);
    nodeStream.destroy();
  });
}

/**
 * Mount same-origin media proxy routes onto the room Express app.
 * Only validated YouTube video IDs, numeric SoundCloud track IDs,
 * server-issued HLS tokens, and allowlisted thumbnail hosts are proxied.
 */
export function mountMediaProxy(app) {
  app.get('/api/media/resolve', async (req, res) => {
    const params = validateTrackParams(req.query?.provider, req.query?.id);
    if (!params) {
      return res.status(400).json({ ok: false, error: 'Invalid media parameters.' });
    }
    const bypassCache = req.query?.refresh === '1';
    const audioOnly = req.query?.audioOnly === '1';

    try {
      const resolved = params.provider === 'youtube'
        ? await resolveYouTubeStream(params.id, { bypassCache, audioOnly })
        : await resolveSoundCloudStream(params.id, { bypassCache });

      if (!resolved.ok) {
        return res.json({
          ok: false,
          fallback: resolved.fallback || 'iframe',
          reason: resolved.reason || 'unavailable',
        });
      }

      if (resolved.kind === 'hls') {
        const isMpeg = String(resolved.mimeType || '').includes('audio/mpeg');
        const refreshSuffix = bypassCache ? `?v=${Date.now()}` : '';
        return res.json({
          ok: true,
          provider: resolved.provider,
          kind: 'hls',
          hlsUrl: `/api/media/hls/${resolved.token}.m3u8${refreshSuffix}`,
          manifestUrl: `/api/media/hls/${resolved.token}.json${refreshSuffix}`,
          audioUrl: isMpeg ? `/api/media/hls/${resolved.token}.mp3${refreshSuffix}` : null,
          mimeType: resolved.mimeType,
          duration: resolved.duration || 0,
        });
      }

      const rev = bypassCache ? Date.now() : (resolved.createdAt || Date.now());
      return res.json({
        ok: true,
        provider: resolved.provider,
        kind: 'progressive',
        audioUrl: `/api/media/stream?provider=${params.provider}&id=${encodeURIComponent(params.id)}&kind=audio&v=${rev}`,
        videoUrl: resolved.videoStreamUrl
          ? `/api/media/stream?provider=${params.provider}&id=${encodeURIComponent(params.id)}&kind=video&v=${rev}`
          : null,
        mimeType: resolved.mimeType,
        videoMimeType: resolved.videoMimeType || '',
        duration: resolved.duration || 0,
      });
    } catch (error) {
      console.error('[media:resolve]', error?.message || error);
      return res.json({ ok: false, fallback: 'iframe', reason: 'error' });
    }
  });

  const handleStream = async (req, res) => {
    const params = validateTrackParams(req.query?.provider, req.query?.id);
    const kind = req.query?.kind === 'video' ? 'video' : 'audio';
    if (!params) {
      return res.status(400).json({ error: 'Invalid media parameters.' });
    }

    try {
      let resolved = params.provider === 'youtube'
        ? await resolveYouTubeStream(params.id)
        : await resolveSoundCloudStream(params.id);

      if (!resolved.ok || resolved.kind !== 'progressive') {
        return res.status(404).json({ error: 'Stream unavailable.' });
      }

      if (resolved.fixture) {
        if (kind === 'video') return res.status(404).json({ error: 'Video stream unavailable.' });
        return sendBufferWithRange(req, res, getFixtureWav(), 'audio/wav');
      }

      let upstreamUrl = kind === 'video' ? resolved.videoStreamUrl : resolved.audioStreamUrl;
      let upstreamUa = kind === 'video' ? (resolved.videoUserAgent || resolved.userAgent) : resolved.userAgent;
      if (!upstreamUrl) {
        return res.status(404).json({ error: 'Requested stream track unavailable.' });
      }

      let activeController = null;
      let clientClosed = false;
      const abortActive = () => {
        clientClosed = true;
        if (!res.writableEnded && activeController && !activeController.signal.aborted) {
          activeController.abort();
        }
      };
      res.once('close', abortActive);

      const fetchStreamOnce = async (targetUrl, ua, controller, { method, range } = {}) => {
        const headers = { 'user-agent': ua || BROWSER_UA };
        const effectiveRange = range !== undefined ? range : req.headers.range;
        if (effectiveRange) headers.range = String(effectiveRange);
        return fetchWithConnectTimeout(
          (signal) => fetchAllowed(targetUrl, {
            method: method || (req.method === 'HEAD' ? 'HEAD' : 'GET'),
            headers,
            signal,
          }),
          controller,
        );
      };

      const fetchStreamWithRetry = async (targetUrl, ua, opts = {}) => {
        let lastError = null;
        for (let attempt = 0; attempt < 2; attempt += 1) {
          if (clientClosed || res.destroyed || res.writableEnded) {
            throw new DOMException('Aborted', 'AbortError');
          }
          const controller = new AbortController();
          activeController = controller;
          try {
            const resp = await fetchStreamOnce(targetUrl, ua, controller, opts);
            if (resp.status >= 500 && attempt === 0) {
              resp.body?.cancel().catch(() => {});
              await new Promise((resolve) => setTimeout(resolve, 200));
              continue;
            }
            return { upstream: resp, controller };
          } catch (error) {
            if (clientClosed || res.destroyed || res.writableEnded) throw error;
            if (error?.name === 'AbortError') throw error;
            lastError = error;
            if (attempt === 0) {
              await new Promise((resolve) => setTimeout(resolve, 200));
              continue;
            }
          }
        }
        throw lastError || new Error('Upstream stream fetch failed');
      };

      const sendHeadFromRangeProbe = (probeResp, fallbackType) => {
        const total = parseTotalLength(probeResp);
        const type = probeResp.headers.get('content-type') || fallbackType || 'audio/mp4';
        probeResp.body?.cancel().catch(() => {});
        res.setHeader('Accept-Ranges', 'bytes');
        res.setHeader('Content-Type', type);
        res.setHeader('Cache-Control', 'private, max-age=300, no-transform');
        if (req.headers.range && total > 0) {
          const parsed = parseByteRange(req.headers.range, total);
          if (!parsed || parsed.invalid) {
            res.setHeader('Content-Range', `bytes */${total}`);
            return res.status(416).end();
          }
          res.status(206);
          res.setHeader('Content-Range', `bytes ${parsed.start}-${parsed.end}/${total}`);
          res.setHeader('Content-Length', String(parsed.end - parsed.start + 1));
          return res.end();
        }
        res.status(200);
        if (total > 0) res.setHeader('Content-Length', String(total));
        return res.end();
      };

      let { upstream, controller } = await fetchStreamWithRetry(upstreamUrl, upstreamUa);

      // Some YouTube edge nodes reject HEAD with 403/405 even when GET Range works.
      // Use Range: bytes=0- (not bytes=0-0) because googlevideo.com answers tiny
      // bounded ranges with 206 even on PO-token-blocked streams; sendHeadFromRangeProbe
      // cancels response.body right after headers.
      if (req.method === 'HEAD' && (upstream.status === 403 || upstream.status === 405)) {
        upstream.body?.cancel().catch(() => {});
        const probed = await fetchStreamWithRetry(upstreamUrl, upstreamUa, {
          method: 'GET',
          range: 'bytes=0-',
        });
        if (probed.upstream.ok || probed.upstream.status === 206) {
          const fallbackType = kind === 'video' ? resolved.videoMimeType : resolved.mimeType;
          return sendHeadFromRangeProbe(probed.upstream, fallbackType);
        }
        upstream = probed.upstream;
        controller = probed.controller;
      }

      // Signed URLs can expire before our cache TTL; force-refresh once on 403/410.
      if (upstream.status === 403 || upstream.status === 410) {
        const expiredUrl = upstreamUrl;
        upstream.body?.cancel().catch(() => {});
        if (clientClosed || res.destroyed || res.writableEnded) return undefined;
        resolved = params.provider === 'youtube'
          ? await resolveYouTubeStream(params.id, {
            bypassCache: true,
            failedUrl: expiredUrl,
            audioOnly: kind === 'audio',
          })
          : await resolveSoundCloudStream(params.id, { bypassCache: true, failedUrl: expiredUrl });
        if (clientClosed || res.destroyed || res.writableEnded) return undefined;
        upstreamUrl = kind === 'video' ? resolved.videoStreamUrl : resolved.audioStreamUrl;
        upstreamUa = kind === 'video' ? (resolved.videoUserAgent || resolved.userAgent) : resolved.userAgent;
        if (!resolved.ok || !upstreamUrl) {
          return res.status(502).json({ error: 'Upstream stream expired.' });
        }
        if (req.method === 'HEAD') {
          const probed = await fetchStreamWithRetry(upstreamUrl, upstreamUa, {
            method: 'GET',
            range: 'bytes=0-',
          });
          if (probed.upstream.ok || probed.upstream.status === 206) {
            const fallbackType = kind === 'video' ? resolved.videoMimeType : resolved.mimeType;
            return sendHeadFromRangeProbe(probed.upstream, fallbackType);
          }
          upstream = probed.upstream;
          controller = probed.controller;
        } else {
          const refreshed = await fetchStreamWithRetry(upstreamUrl, upstreamUa);
          upstream = refreshed.upstream;
          controller = refreshed.controller;
        }
      }

      if (!upstream.ok && upstream.status !== 206) {
        upstream.body?.cancel().catch(() => {});
        return res.status(upstream.status === 416 ? 416 : 502).end();
      }

      return await pipeUpstreamResponse(req, res, upstream, controller);
    } catch (error) {
      if (error?.name === 'AbortError' || res.writableEnded) return undefined;
      console.error('[media:stream]', error?.message || error);
      if (!res.headersSent) return res.status(502).json({ error: 'Stream proxy error.' });
      return undefined;
    }
  };

  app.get('/api/media/stream', handleStream);
  app.head('/api/media/stream', handleStream);

  app.get('/api/media/hls/:file', async (req, res) => {
    const file = String(req.params.file || '');
    const match = file.match(/^([a-f0-9]{24})\.(m3u8|json|mp3)$/);
    if (!match) return res.status(400).json({ error: 'Invalid HLS manifest.' });

    const [, token, ext] = match;
    const manifest = getCached(hlsCache, token);
    if (!manifest) return res.status(404).json({ error: 'Manifest expired.' });

    if (ext === 'm3u8') {
      res.setHeader('Content-Type', 'application/vnd.apple.mpegurl; charset=utf-8');
      res.setHeader('Cache-Control', 'private, max-age=120, no-transform');
      return res.send(buildRewrittenM3u8(token, manifest));
    }

    if (ext === 'json') {
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'private, max-age=120');
      return res.json({
        mimeType: manifest.mimeType || 'audio/mp4; codecs="mp4a.40.2"',
        duration: manifest.totalDuration || 0,
        initUrl: manifest.initUrl || manifest.fixtureInit ? `/api/media/segment/${token}/init` : null,
        segments: manifest.segments.map((seg, index) => ({
          url: `/api/media/segment/${token}/${index}`,
          start: seg.start,
          duration: seg.duration,
        })),
      });
    }

    // Sequential MPEG audio concat for legacy MP3 HLS playlists on browsers without MP3 MSE.
    if (!manifest.fixture && !String(manifest.mimeType || '').includes('audio/mpeg')) {
      return res.status(415).json({ error: 'Not an MPEG HLS stream.' });
    }
    res.setHeader('Content-Type', 'audio/mpeg');
    res.setHeader('Cache-Control', 'private, max-age=120, no-transform');
    const clientController = new AbortController();
    res.once('close', () => {
      if (!res.writableEnded) clientController.abort();
    });
    const fetchConcatSegment = async (url) => {
      const segController = new AbortController();
      const onClientAbort = () => segController.abort();
      clientController.signal.addEventListener('abort', onClientAbort, { once: true });
      try {
        const resp = await fetchWithConnectTimeout(
          (signal) => fetchAllowed(url, { headers: { 'user-agent': BROWSER_UA }, signal }),
          segController,
        );
        return { resp, segController, onClientAbort };
      } catch (err) {
        clientController.signal.removeEventListener('abort', onClientAbort);
        throw err;
      }
    };
    const readConcatBody = async ({ resp, segController, onClientAbort }) => {
      let readTimer = null;
      const armReadTimer = () => {
        if (readTimer) clearTimeout(readTimer);
        readTimer = setTimeout(() => {
          readTimer = null;
          if (!segController.signal.aborted) segController.abort();
        }, UPSTREAM_IDLE_TIMEOUT_MS);
        readTimer.unref?.();
      };
      try {
        if (!resp.body) return Buffer.alloc(0);
        const reader = resp.body.getReader();
        const chunks = [];
        try {
          for (;;) {
            armReadTimer();
            const { done, value } = await reader.read();
            if (done) break;
            if (value) chunks.push(Buffer.from(value));
          }
        } finally {
          reader.releaseLock();
        }
        return Buffer.concat(chunks);
      } finally {
        if (readTimer) clearTimeout(readTimer);
        clientController.signal.removeEventListener('abort', onClientAbort);
      }
    };
    let completed = true;
    try {
      for (let index = 0; index < manifest.segments.length; index += 1) {
        if (clientController.signal.aborted || res.writableEnded) {
          completed = false;
          break;
        }
        if (manifest.fixture && manifest.fixtureSegments?.[index]) {
          res.write(manifest.fixtureSegments[index]);
          continue;
        }
        let seg = manifest.segments[index];
        let segFetch;
        try {
          segFetch = await fetchConcatSegment(seg.url);
        } catch (err) {
          if (clientController.signal.aborted || res.writableEnded) throw err;
          await new Promise((resolve) => setTimeout(resolve, 200));
          segFetch = await fetchConcatSegment(seg.url);
        }
        if ((segFetch.resp.status === 403 || segFetch.resp.status === 410) && await refreshSoundCloudHlsManifest(manifest)) {
          segFetch.resp.body?.cancel().catch(() => {});
          clientController.signal.removeEventListener('abort', segFetch.onClientAbort);
          seg = manifest.segments[index];
          if (!seg) {
            completed = false;
            break;
          }
          segFetch = await fetchConcatSegment(seg.url);
        } else if (segFetch.resp.status >= 500) {
          segFetch.resp.body?.cancel().catch(() => {});
          clientController.signal.removeEventListener('abort', segFetch.onClientAbort);
          await new Promise((resolve) => setTimeout(resolve, 200));
          segFetch = await fetchConcatSegment(seg.url);
        }
        if (!segFetch.resp.ok) {
          segFetch.resp.body?.cancel().catch(() => {});
          clientController.signal.removeEventListener('abort', segFetch.onClientAbort);
          completed = false;
          break;
        }
        const chunk = await readConcatBody(segFetch);
        if (!clientController.signal.aborted && !res.writableEnded) {
          const canContinue = res.write(chunk);
          if (!canContinue) {
            await new Promise((resolve) => {
              const done = () => {
                res.off('drain', done);
                res.off('close', done);
                res.off('error', done);
                resolve();
              };
              res.once('drain', done);
              res.once('close', done);
              res.once('error', done);
            });
          }
        }
      }
      if (!res.writableEnded) {
        if (completed) res.end();
        else res.destroy();
      }
    } catch {
      if (!res.writableEnded) res.destroy();
    }
    return undefined;
  });

  const handleSegment = async (req, res) => {
    const token = String(req.params.token || '');
    const part = String(req.params.part || '');
    if (!HLS_TOKEN_RE.test(token)) {
      return res.status(400).json({ error: 'Invalid segment token.' });
    }
    const manifest = getCached(hlsCache, token);
    if (!manifest) {
      return res.status(404).json({ error: 'Segment expired.' });
    }

    if (manifest.fixture) {
      if (part === 'init') {
        return sendBufferWithRange(req, res, manifest.fixtureInit || Buffer.alloc(0), 'audio/mp4');
      }
      const index = Number(part);
      if (!Number.isInteger(index) || index < 0 || index >= manifest.segments.length) {
        return res.status(404).json({ error: 'Segment out of range.' });
      }
      return sendBufferWithRange(
        req,
        res,
        manifest.fixtureSegments?.[index] || getFixtureWav(),
        manifest.mimeType || 'audio/wav',
      );
    }

    const resolveSegmentUrl = () => {
      if (part === 'init') return manifest.initUrl || '';
      if (/^\d+$/.test(part)) {
        const index = Number(part);
        if (index >= 0 && index < manifest.segments.length) {
          return manifest.segments[index].url || '';
        }
      }
      return '';
    };

    let upstreamUrl = resolveSegmentUrl();
    if (!upstreamUrl || !safeUpstreamMediaUrl(upstreamUrl)) {
      return res.status(404).json({ error: 'Segment not found.' });
    }

    let activeController = null;
    let clientClosed = false;
    res.once('close', () => {
      clientClosed = true;
      if (!res.writableEnded && activeController && !activeController.signal.aborted) {
        activeController.abort();
      }
    });
    const fetchSegmentAttempt = (targetUrl) => {
      const controller = new AbortController();
      activeController = controller;
      const headers = { 'user-agent': BROWSER_UA };
      if (req.headers.range) headers.range = String(req.headers.range);
      return fetchWithConnectTimeout(
        (sig) => fetchAllowed(targetUrl, {
          method: req.method === 'HEAD' ? 'HEAD' : 'GET',
          headers,
          signal: sig,
        }),
        controller,
      ).then((upstream) => ({ upstream, controller }));
    };
    const fetchSegmentWithRetry = async (targetUrl) => {
      let lastError = null;
      for (let attempt = 0; attempt < 2; attempt += 1) {
        if (clientClosed || res.destroyed || res.writableEnded) {
          throw new DOMException('Aborted', 'AbortError');
        }
        try {
          const result = await fetchSegmentAttempt(targetUrl);
          if (result.upstream.status >= 500 && attempt === 0) {
            result.upstream.body?.cancel().catch(() => {});
            await new Promise((resolve) => setTimeout(resolve, 200));
            continue;
          }
          return result;
        } catch (error) {
          if (clientClosed || res.destroyed || res.writableEnded) throw error;
          if (error?.name === 'AbortError') throw error;
          lastError = error;
          if (attempt === 0) {
            await new Promise((resolve) => setTimeout(resolve, 200));
            continue;
          }
        }
      }
      throw lastError || new Error('Segment fetch failed');
    };
    try {
      let { upstream, controller } = await fetchSegmentWithRetry(upstreamUrl);
      if ((upstream.status === 403 || upstream.status === 410) && await refreshSoundCloudHlsManifest(manifest)) {
        upstream.body?.cancel().catch(() => {});
        if (clientClosed || res.destroyed || res.writableEnded) return undefined;
        upstreamUrl = resolveSegmentUrl();
        if (!upstreamUrl || !safeUpstreamMediaUrl(upstreamUrl)) {
          return res.status(502).end();
        }
        const refreshed = await fetchSegmentWithRetry(upstreamUrl);
        upstream = refreshed.upstream;
        controller = refreshed.controller;
      }
      if (!upstream.ok && upstream.status !== 206) {
        upstream.body?.cancel().catch(() => {});
        return res.status(upstream.status === 416 ? 416 : 502).end();
      }
      return await pipeUpstreamResponse(req, res, upstream, controller);
    } catch (error) {
      if (error?.name === 'AbortError' || res.writableEnded) return undefined;
      if (!res.headersSent) return res.status(502).end();
      return undefined;
    }
  };

  app.get('/api/media/segment/:token/:part', handleSegment);
  app.head('/api/media/segment/:token/:part', handleSegment);

  app.get('/api/media/artwork', async (req, res) => {
    const safeUrl = safeArtworkUrl(req.query?.url);
    if (!safeUrl) {
      return res.status(400).json({ error: 'Invalid artwork URL.' });
    }

    if (useFixtures()) {
      res.setHeader('Content-Type', 'image/png');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
      res.setHeader('Cache-Control', 'public, max-age=3600');
      return res.end(FIXTURE_PNG);
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 6000);
    const abortOnClose = () => {
      if (!res.writableEnded && !controller.signal.aborted) controller.abort();
    };
    res.once('close', abortOnClose);

    try {
      let current = safeUrl;
      let response = null;
      for (let hop = 0; hop <= MAX_REDIRECT_HOPS; hop += 1) {
        response = await fetch(current, {
          redirect: 'manual',
          headers: { 'user-agent': BROWSER_UA, accept: 'image/*' },
          signal: controller.signal,
        });
        if (response.status >= 300 && response.status < 400) {
          const location = response.headers.get('location');
          response.body?.cancel().catch(() => {});
          if (!location || hop === MAX_REDIRECT_HOPS) return res.status(502).end();
          const next = safeArtworkUrl(new URL(location, current).href);
          if (!next) return res.status(403).end();
          current = next;
          continue;
        }
        break;
      }

      if (!response || !response.ok) {
        response?.body?.cancel().catch(() => {});
        return res.status(404).end();
      }

      const rawType = response.headers.get('content-type') || '';
      const mimeType = rawType.split(';')[0].trim().toLowerCase();
      if (!ALLOWED_ARTWORK_TYPES.has(mimeType)) {
        response.body?.cancel().catch(() => {});
        return res.status(415).end();
      }
      const declaredLength = Number(response.headers.get('content-length') || 0);
      if (declaredLength > MAX_ARTWORK_BYTES) {
        response.body?.cancel().catch(() => {});
        return res.status(413).end();
      }

      const chunks = [];
      let totalBytes = 0;
      if (response.body && typeof response.body.getReader === 'function') {
        const reader = response.body.getReader();
        while (true) {
          if (controller.signal.aborted || res.writableEnded) {
            reader.cancel().catch(() => {});
            return undefined;
          }
          const { done, value } = await reader.read();
          if (done) break;
          totalBytes += value.byteLength;
          if (totalBytes > MAX_ARTWORK_BYTES) {
            reader.cancel().catch(() => {});
            return res.status(413).end();
          }
          chunks.push(Buffer.from(value));
        }
      } else {
        const fallbackBuf = Buffer.from(await response.arrayBuffer());
        if (fallbackBuf.length > MAX_ARTWORK_BYTES) {
          return res.status(413).end();
        }
        chunks.push(fallbackBuf);
      }

      if (res.writableEnded || res.destroyed) return undefined;
      const buf = Buffer.concat(chunks);
      res.setHeader('Content-Type', mimeType);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
      res.setHeader('Cache-Control', 'public, max-age=3600');
      return res.end(buf);
    } catch {
      if (!res.headersSent && !res.writableEnded) return res.status(502).end();
      return undefined;
    } finally {
      clearTimeout(timeout);
      res.off('close', abortOnClose);
    }
  });
}
