import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fetchYouTubeInnerTubeMeta } from './proxy.js';
import { parseYouTubePlaylistId, parseYouTubeVideoId } from '../public/js/link-parser.js';

const execFileAsync = promisify(execFile);

const VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;
const PLAYLIST_ID_RE = /^[A-Za-z0-9_-]{2,128}$/;
const PRIVATE_PLAYLIST_IDS = new Set(['WL', 'LL', 'LM']);
const INNERTUBE_WEB_CLIENT = {
  clientName: 'WEB',
  clientVersion: '2.20250101.00.00',
  hl: 'en',
  gl: 'US',
};
const INNERTUBE_WEB_UA =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

/**
 * Pull a video id out of anything that looks like a YouTube link.
 * Supports watch?v=, youtu.be/, /shorts/, /embed/, /live/, /attribution_link and bare ids.
 */
export function parseVideoUrl(input) {
  return parseYouTubeVideoId(input);
}

/**
 * Pull a YouTube playlist id out of a YouTube playlist link.
 * Supports /playlist?list=, /embed/videoseries?list=, and watch/embed/youtu.be
 * links carrying a static playlist id (PL..., OLAK5uy_..., RDCLAK5uy_..., UU...,
 * etc.) while leaving ephemeral Radio/Mix watch links (&list=RD...) as single videos.
 */
export function parsePlaylistUrl(input) {
  return parseYouTubePlaylistId(input);
}

function cleanText(value, max) {
  if (typeof value !== 'string') return '';
  return value.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

function ytText(node) {
  if (!node) return '';
  if (typeof node === 'string') return node;
  if (typeof node.simpleText === 'string') return node.simpleText;
  if (typeof node.content === 'string') return node.content;
  if (Array.isArray(node.runs)) {
    return node.runs.map((part) => (typeof part?.text === 'string' ? part.text : '')).join('');
  }
  return '';
}

function safeYouTubeThumb(value) {
  if (typeof value !== 'string') return '';
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:') return '';
    const host = url.hostname.toLowerCase();
    if (host === 'i.ytimg.com' || host.endsWith('.ytimg.com')) return url.href;
  } catch {
    // Ignore malformed thumbnail URLs.
  }
  return '';
}

function isUnavailablePlaceholder(title, author) {
  if (author) return false;
  const lower = title.trim().toLowerCase();
  return lower === '[private video]' || lower === '[deleted video]' || lower === 'private video' || lower === 'deleted video';
}

function parseTrackNode(node) {
  if (!node || typeof node !== 'object') return null;

  if (node.playlistVideoRenderer) {
    const item = node.playlistVideoRenderer;
    const videoId = typeof item.videoId === 'string' ? item.videoId : '';
    if (!VIDEO_ID_RE.test(videoId)) return null;
    if (item.isPlayable === false) return null;

    const title = cleanText(ytText(item.title), 200);
    const author = cleanText(ytText(item.shortBylineText) || ytText(item.ownerText), 120);
    if (isUnavailablePlaceholder(title, author)) return null;

    return {
      provider: 'youtube',
      sourceId: videoId,
      sourceUrl: `https://www.youtube.com/watch?v=${videoId}`,
      embedUrl: '',
      title: title || 'YouTube video',
      author,
      thumbnail: `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg`,
    };
  }

  if (node.playlistPanelVideoRenderer) {
    const item = node.playlistPanelVideoRenderer;
    const videoId = typeof item.videoId === 'string' ? item.videoId : '';
    if (!VIDEO_ID_RE.test(videoId)) return null;
    if (item.unplayableText) return null;

    const title = cleanText(ytText(item.title), 200);
    const author = cleanText(ytText(item.shortBylineText) || ytText(item.longBylineText), 120);
    if (isUnavailablePlaceholder(title, author)) return null;

    return {
      provider: 'youtube',
      sourceId: videoId,
      sourceUrl: `https://www.youtube.com/watch?v=${videoId}`,
      embedUrl: '',
      title: title || 'YouTube video',
      author,
      thumbnail: `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg`,
    };
  }

  if (node.lockupViewModel) {
    const item = node.lockupViewModel;
    const videoId = typeof item.contentId === 'string' ? item.contentId : '';
    if (!VIDEO_ID_RE.test(videoId)) return null;
    if (item.contentType && item.contentType !== 'LOCKUP_CONTENT_TYPE_VIDEO') return null;

    const meta = item.metadata?.lockupMetadataViewModel;
    const title = cleanText(ytText(meta?.title), 200);
    const rows = meta?.metadata?.contentMetadataViewModel?.metadataRows;
    const firstPart = Array.isArray(rows) ? rows[0]?.metadataParts?.[0] : null;
    const author = cleanText(ytText(firstPart?.text), 120);
    if (isUnavailablePlaceholder(title, author)) return null;

    return {
      provider: 'youtube',
      sourceId: videoId,
      sourceUrl: `https://www.youtube.com/watch?v=${videoId}`,
      embedUrl: '',
      title: title || 'YouTube video',
      author,
      thumbnail: `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg`,
    };
  }

  return null;
}

function extractContinuationToken(nodes) {
  if (!Array.isArray(nodes)) return '';
  for (const node of nodes) {
    const vmToken =
      node?.continuationItemViewModel?.continuationCommand?.innertubeCommand?.continuationCommand?.token
      || node?.continuationItemViewModel?.continuationCommand?.continuationCommand?.token;
    if (typeof vmToken === 'string' && vmToken) return vmToken;

    const rendererToken =
      node?.continuationItemRenderer?.continuationEndpoint?.continuationCommand?.token;
    if (typeof rendererToken === 'string' && rendererToken) return rendererToken;
  }
  return '';
}

function extractHeaderAuthor(data) {
  const legacy = cleanText(ytText(data?.header?.playlistHeaderRenderer?.ownerText), 120);
  if (legacy) return legacy;

  const rows =
    data?.header?.pageHeaderRenderer?.content?.pageHeaderViewModel?.metadata?.contentMetadataViewModel?.metadataRows;
  if (Array.isArray(rows)) {
    for (const row of rows) {
      const parts = Array.isArray(row?.metadataParts) ? row.metadataParts : [];
      for (const part of parts) {
        const avatarText = cleanText(ytText(part?.avatarStack?.avatarStackViewModel?.text), 120);
        if (avatarText) return avatarText.replace(/^by\s+/i, '').trim();
        const plain = cleanText(ytText(part?.text), 120);
        if (plain && /^by\s+/i.test(plain)) return plain.replace(/^by\s+/i, '').trim();
      }
    }
  }
  return '';
}

/**
 * Extract playlist metadata, playable tracks, and next continuation token from
 * an InnerTube /youtubei/v1/browse response (initial page or continuation).
 */
export function extractYouTubePlaylistPage(data) {
  if (!data || typeof data !== 'object') {
    return { error: true, title: '', author: '', thumbnail: '', tracks: [], continuation: '' };
  }

  const hasErrorAlert = Array.isArray(data.alerts)
    && data.alerts.some((entry) => entry?.alertRenderer?.type === 'ERROR');

  const title = cleanText(
    data.metadata?.playlistMetadataRenderer?.title
      || ytText(data.header?.playlistHeaderRenderer?.title)
      || data.header?.pageHeaderRenderer?.pageTitle
      || data.microformat?.microformatDataRenderer?.title,
    200,
  );
  const author = extractHeaderAuthor(data);
  const microThumbs = data.microformat?.microformatDataRenderer?.thumbnail?.thumbnails;
  const heroThumbs =
    data.header?.playlistHeaderRenderer?.playlistHeaderBanner?.heroPlaylistThumbnailRenderer?.thumbnail?.thumbnails;
  const pageHeroSources =
    data.header?.pageHeaderRenderer?.content?.pageHeaderViewModel?.heroImage?.contentPreviewImageViewModel?.image?.sources;
  const pickThumb = (list) =>
    Array.isArray(list) && list.length > 0 ? safeYouTubeThumb(list[list.length - 1]?.url) : '';
  const thumbnail = pickThumb(microThumbs) || pickThumb(heroThumbs) || pickThumb(pageHeroSources);

  const itemLists = [];
  const tabs = data.contents?.twoColumnBrowseResultsRenderer?.tabs;
  if (Array.isArray(tabs)) {
    for (const tab of tabs) {
      const sections = tab?.tabRenderer?.content?.sectionListRenderer?.contents;
      if (!Array.isArray(sections)) continue;
      for (const section of sections) {
        const inner = section?.itemSectionRenderer?.contents;
        if (!Array.isArray(inner)) continue;
        let foundNestedList = false;
        for (const entry of inner) {
          const videoList = entry?.playlistVideoListRenderer?.contents;
          if (Array.isArray(videoList)) {
            itemLists.push(videoList);
            foundNestedList = true;
          }
        }
        if (!foundNestedList) {
          itemLists.push(inner);
        }
      }
    }
  }

  const actions = Array.isArray(data.onResponseReceivedActions) ? data.onResponseReceivedActions : [];
  for (const action of actions) {
    const contItems = action?.appendContinuationItemsAction?.continuationItems;
    if (Array.isArray(contItems)) itemLists.push(contItems);
  }

  const tracks = [];
  let continuation = '';
  for (const list of itemLists) {
    for (const node of list) {
      const track = parseTrackNode(node);
      if (track) tracks.push(track);
    }
    if (!continuation) {
      continuation = extractContinuationToken(list);
    }
  }

  return {
    error: hasErrorAlert && tracks.length === 0,
    title,
    author,
    thumbnail,
    tracks,
    continuation,
  };
}

const UNAVAILABLE_AVAILABILITY = new Set([
  'private',
  'needs_auth',
  'premium_only',
  'subscriber_only',
]);

/**
 * Normalize raw `yt-dlp --flat-playlist --dump-single-json` output into our
 * standard playlist metadata shape.
 */
export function normalizeYtDlpPlaylist(playlistId, info) {
  if (!info || typeof info !== 'object' || !Array.isArray(info.entries)) return null;

  const seenIds = new Set();
  const tracks = [];
  for (const entry of info.entries) {
    if (!entry || typeof entry !== 'object') continue;
    const videoId = typeof entry.id === 'string' ? entry.id : '';
    if (!VIDEO_ID_RE.test(videoId)) continue;
    if (typeof entry.availability === 'string' && UNAVAILABLE_AVAILABILITY.has(entry.availability.toLowerCase())) {
      continue;
    }

    const title = cleanText(entry.title, 200);
    const author = cleanText(entry.channel || entry.uploader, 120);
    if (isUnavailablePlaceholder(title, author)) continue;
    if (seenIds.has(videoId)) continue;
    seenIds.add(videoId);

    tracks.push({
      provider: 'youtube',
      sourceId: videoId,
      sourceUrl: `https://www.youtube.com/watch?v=${videoId}`,
      embedUrl: '',
      title: title || 'YouTube video',
      author,
      thumbnail: `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg`,
    });
  }

  if (tracks.length === 0) return null;

  const thumbs = Array.isArray(info.thumbnails) ? info.thumbnails : [];
  const rawThumb = thumbs.length > 0 ? safeYouTubeThumb(thumbs[thumbs.length - 1]?.url) : '';

  return {
    ok: true,
    kind: 'playlist',
    provider: 'youtube',
    playlistId,
    sourceUrl: `https://www.youtube.com/playlist?list=${encodeURIComponent(playlistId)}`,
    title: cleanText(info.title, 200) || 'YouTube playlist',
    author: cleanText(info.channel || info.uploader, 120),
    thumbnail: rawThumb || tracks[0].thumbnail,
    tracks,
  };
}

async function fetchPlaylistViaYtDlp(playlistId) {
  try {
    const { stdout } = await execFileAsync(
      'yt-dlp',
      [
        '--flat-playlist',
        '--no-warnings',
        '--skip-download',
        '--dump-single-json',
        '--',
        `https://www.youtube.com/playlist?list=${playlistId}`,
      ],
      { timeout: 12000, maxBuffer: 16 * 1024 * 1024 },
    );
    const info = JSON.parse(stdout);
    return normalizeYtDlpPlaylist(playlistId, info);
  } catch {
    return null;
  }
}

/**
 * Fetch a public YouTube playlist and its tracks via YouTube's InnerTube browse
 * endpoint, following continuation pages for playlists larger than 100 tracks.
 * Falls back to `yt-dlp --flat-playlist` if InnerTube fails transiently or
 * returns an unrecognized renderer layout without an explicit ERROR alert.
 */
export async function fetchPlaylistMeta(
  playlistId,
  {
    fetchImpl = fetch,
    maxPages = 20,
    timeBudgetMs = 15000,
    ytDlpFallback = fetchImpl === fetch ? fetchPlaylistViaYtDlp : null,
  } = {},
) {
  if (typeof playlistId !== 'string' || !PLAYLIST_ID_RE.test(playlistId) || PRIVATE_PLAYLIST_IDS.has(playlistId.toUpperCase())) {
    return { ok: false, error: 'That YouTube playlist is private, removed, or unavailable.' };
  }

  const tryYtDlp = async () => {
    if (typeof ytDlpFallback !== 'function') return null;
    try {
      const res = await ytDlpFallback(playlistId);
      return res?.ok && Array.isArray(res.tracks) && res.tracks.length > 0 ? res : null;
    } catch {
      return null;
    }
  };

  const deadline = Date.now() + timeBudgetMs;
  const endpoint = 'https://www.youtube.com/youtubei/v1/browse?prettyPrint=false';
  const seenIds = new Set();
  const seenTokens = new Set();
  const tracks = [];

  let title = '';
  let author = '';
  let thumbnail = '';
  let continuation = '';

  for (let pageIndex = 0; pageIndex < maxPages; pageIndex += 1) {
    const remaining = deadline - Date.now();
    if (pageIndex > 0 && remaining <= 1000) break;

    const payload = pageIndex === 0
      ? { browseId: `VL${playlistId}`, context: { client: INNERTUBE_WEB_CLIENT } }
      : { continuation, context: { client: INNERTUBE_WEB_CLIENT } };

    let response;
    try {
      response = await fetchImpl(endpoint, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'user-agent': INNERTUBE_WEB_UA,
          accept: 'application/json',
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(Math.min(8000, Math.max(2000, remaining))),
      });
    } catch {
      if (pageIndex === 0) {
        const fallback = await tryYtDlp();
        if (fallback) return fallback;
        return { ok: false, error: "Couldn't reach YouTube to load that playlist. Try again in a moment." };
      }
      break;
    }

    if (!response.ok) {
      response.body?.cancel?.().catch(() => {});
      if (pageIndex === 0) {
        if (response.status >= 500 || response.status === 429) {
          const fallback = await tryYtDlp();
          if (fallback) return fallback;
        }
        return { ok: false, error: 'That YouTube playlist is private, removed, or unavailable.' };
      }
      break;
    }

    let data;
    try {
      data = await response.json();
    } catch {
      if (pageIndex === 0) {
        const fallback = await tryYtDlp();
        if (fallback) return fallback;
        return { ok: false, error: "Couldn't read that YouTube playlist." };
      }
      break;
    }

    const parsed = extractYouTubePlaylistPage(data);
    if (pageIndex === 0) {
      if (parsed.error) {
        return { ok: false, error: 'That YouTube playlist is private, removed, or unavailable.' };
      }
      title = parsed.title;
      author = parsed.author;
      thumbnail = parsed.thumbnail;
    }

    for (const track of parsed.tracks) {
      if (seenIds.has(track.sourceId)) continue;
      seenIds.add(track.sourceId);
      tracks.push(track);
    }

    if (!parsed.continuation || seenTokens.has(parsed.continuation)) break;
    seenTokens.add(parsed.continuation);
    continuation = parsed.continuation;
  }

  if (tracks.length === 0) {
    const fallback = await tryYtDlp();
    if (fallback) return fallback;
    return { ok: false, error: 'That YouTube playlist is empty, private, or unavailable.' };
  }

  return {
    ok: true,
    kind: 'playlist',
    provider: 'youtube',
    playlistId,
    sourceUrl: `https://www.youtube.com/playlist?list=${encodeURIComponent(playlistId)}`,
    title: title || 'YouTube playlist',
    author,
    thumbnail: thumbnail || tracks[0].thumbnail,
    tracks,
  };
}

/**
 * Fetch title and channel from YouTube's public oEmbed endpoint.
 * When oEmbed rejects with 401/403 (commonly because the uploader disabled
 * iframe embedding), fall back to InnerTube so embed-disabled public videos
 * still play through the same-origin media proxy.
 * If the network is flaky we still accept the video, just without metadata.
 */
export async function fetchVideoMeta(
  videoId,
  { fetchImpl = fetch, fallbackMeta = (id) => fetchYouTubeInnerTubeMeta(id, { fetchImpl }) } = {},
) {
  const page = `https://www.youtube.com/watch?v=${videoId}`;
  const endpoint = `https://www.youtube.com/oembed?url=${encodeURIComponent(page)}&format=json`;

  try {
    const response = await fetchImpl(endpoint, {
      signal: AbortSignal.timeout(6000),
      headers: { accept: 'application/json' },
    });

    if (response.status === 404) {
      response.body?.cancel?.().catch(() => {});
      return { ok: false, reason: 'unavailable' };
    }
    if (response.status === 401 || response.status === 403) {
      response.body?.cancel?.().catch(() => {});
      const fallback = await fallbackMeta(videoId);
      if (fallback?.ok) {
        return {
          ok: true,
          title: cleanText(fallback.title, 200) || 'YouTube video',
          author: cleanText(fallback.author, 120),
        };
      }
      return { ok: false, reason: 'unavailable' };
    }
    if (!response.ok) {
      response.body?.cancel?.().catch(() => {});
      return { ok: true, title: 'YouTube video', author: '' };
    }

    const data = await response.json();
    const title = cleanText(data?.title, 200);
    const author = cleanText(data?.author_name, 120);
    return {
      ok: true,
      title: title || 'YouTube video',
      author,
    };
  } catch {
    return { ok: true, title: 'YouTube video', author: '' };
  }
}

const MATCH_NOISE_WORDS = new Set([
  'official',
  'audio',
  'video',
  'music',
  'lyrics',
  'lyric',
  'hd',
  'hq',
  'mv',
  'feat',
  'ft',
  'prod',
  'topic',
  'vevo',
]);

const VARIANT_PENALTY_TERMS = [
  'cover',
  'karaoke',
  'reaction',
  'nightcore',
  'slowed',
  'sped up',
  'reverb',
  '8d',
  'instrumental',
  'type beat',
  'concert',
];

function normalizeMatchText(value) {
  return String(value || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

function tokenizeMatchText(value, { stripNoise = false } = {}) {
  const normalized = normalizeMatchText(value);
  const raw = normalized.match(/[\p{L}\p{N}]+/gu) || [];
  if (!stripNoise) return raw;
  const filtered = raw.filter((token) => !MATCH_NOISE_WORDS.has(token));
  return filtered.length > 0 ? filtered : raw;
}

function parseDurationTextSeconds(value) {
  const raw = String(value || '').trim();
  if (!/^\d{1,4}(?::\d{2}){1,2}$/.test(raw)) return 0;
  const parts = raw.split(':').map(Number);
  if (parts.some((n) => !Number.isFinite(n))) return 0;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return parts[0] * 3600 + parts[1] * 60 + parts[2];
}

function formatDurationSeconds(seconds) {
  const value = Number(seconds);
  if (!Number.isFinite(value) || value <= 0) return '';
  const total = Math.floor(value);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hours > 0) return `${hours}:${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  return `${minutes}:${String(secs).padStart(2, '0')}`;
}

export function extractSearchVideoCandidates(data, limit = 8) {
  const results = [];
  const seen = new Set();
  const sections =
    data?.contents?.twoColumnSearchResultsRenderer?.primaryContents?.sectionListRenderer?.contents || [];
  for (const section of sections) {
    const items = section?.itemSectionRenderer?.contents || [];
    for (const item of items) {
      const video = item?.videoRenderer;
      const videoId = typeof video?.videoId === 'string' ? video.videoId : '';
      if (!VIDEO_ID_RE.test(videoId) || seen.has(videoId)) continue;

      const overlays = Array.isArray(video.thumbnailOverlays) ? video.thumbnailOverlays : [];
      const timeOverlay = overlays.find((overlay) => overlay?.thumbnailOverlayTimeStatusRenderer)
        ?.thumbnailOverlayTimeStatusRenderer;
      if (video?.upcomingEventData || timeOverlay?.style === 'UPCOMING') continue;

      const badges = Array.isArray(video.badges) ? video.badges : [];
      const membersOnly = badges.some(
        (badge) =>
          badge?.metadataBadgeRenderer?.style === 'BADGE_STYLE_TYPE_MEMBERS_ONLY'
          || /\bmembers\s+only\b/i.test(badge?.metadataBadgeRenderer?.label || ''),
      );
      if (membersOnly) continue;

      const title = cleanText(ytText(video.title), 200);
      const author = cleanText(ytText(video.ownerText) || ytText(video.shortBylineText), 120);
      if (!title || isUnavailablePlaceholder(title, author)) continue;

      const isLiveOverlay = timeOverlay?.style === 'LIVE';
      const durationText = cleanText(
        ytText(video.lengthText) || (isLiveOverlay ? '' : ytText(timeOverlay?.text)),
        24,
      );
      const durationSec = parseDurationTextSeconds(durationText);
      const isLiveBadge = isLiveOverlay || badges.some(
        (badge) =>
          badge?.metadataBadgeRenderer?.style === 'BADGE_STYLE_TYPE_LIVE_NOW'
          || /\blive\b/i.test(badge?.metadataBadgeRenderer?.label || ''),
      );
      const live = !durationText || durationSec <= 0 || isLiveBadge;

      seen.add(videoId);
      results.push({
        videoId,
        title,
        author,
        durationText,
        durationSec,
        live,
      });
      if (results.length >= limit) return results;
    }
  }
  return results;
}

/**
 * Score candidate YouTube search results against a SoundCloud track's metadata
 * and return the best confident match (or null when no candidate is close enough).
 *
 * @param {Array<{ videoId: string, title: string, author: string, durationText?: string, durationSec?: number, live?: boolean }>} candidates
 * @param {{ title?: string, author?: string, durationSec?: number, excludeIds?: Iterable<string> | null }} [target]
 */
export function pickBestYouTubeMatch(
  candidates,
  { title = '', author = '', durationSec = 0, excludeIds = null } = {},
) {
  if (!Array.isArray(candidates) || candidates.length === 0) return null;
  const excluded = excludeIds instanceof Set ? excludeIds : new Set(excludeIds || []);

  const titleTokens = tokenizeMatchText(title, { stripNoise: true });
  const titleNorm = titleTokens.join(' ');
  if (titleTokens.length === 0) return null;

  const authorTokens = tokenizeMatchText(author, { stripNoise: true });
  const authorNorm = authorTokens.join(' ');
  const targetTitleRawNorm = normalizeMatchText(title);
  const targetDur = Number.isFinite(durationSec) && durationSec > 0 ? durationSec : 0;

  let best = null;
  let bestScore = -Infinity;

  for (const cand of candidates) {
    if (!cand || !VIDEO_ID_RE.test(String(cand.videoId || ''))) continue;
    if (excluded.has(cand.videoId)) continue;
    if (cand.live) continue;

    const candDur = Number.isFinite(cand.durationSec) && cand.durationSec > 0
      ? cand.durationSec
      : parseDurationTextSeconds(cand.durationText);
    if (candDur <= 0) continue;
    if (candDur > 1800 && targetDur <= 1200) continue;
    if (targetDur > 0 && Math.abs(candDur - targetDur) > Math.max(90, targetDur * 0.65)) {
      continue;
    }

    const candTitleTokens = tokenizeMatchText(cand.title, { stripNoise: true });
    const candTitleTokenSet = new Set(candTitleTokens);
    const candTitleNorm = candTitleTokens.join(' ');
    const candTitleRawNorm = normalizeMatchText(cand.title);
    const candAuthorTokens = tokenizeMatchText(cand.author, { stripNoise: true });
    const candAuthorTokenSet = new Set(candAuthorTokens);
    const candAuthorNorm = candAuthorTokens.join(' ');

    let matchedTitleTokens = 0;
    for (const token of titleTokens) {
      if (candTitleTokenSet.has(token)) matchedTitleTokens += 1;
    }
    const titleRatio = matchedTitleTokens / titleTokens.length;
    const titleSubstring = titleNorm.length >= 4 && candTitleNorm.includes(titleNorm);
    if (titleRatio < 0.6 && !titleSubstring) continue;

    let authorMatchChannel = false;
    let authorMatchTitle = false;
    if (authorTokens.length > 0) {
      let inChannel = 0;
      let inTitle = 0;
      for (const token of authorTokens) {
        if (candAuthorTokenSet.has(token)) inChannel += 1;
        if (candTitleTokenSet.has(token)) inTitle += 1;
      }
      authorMatchChannel = (authorNorm.length >= 3 && candAuthorNorm.includes(authorNorm))
        || (inChannel / authorTokens.length) >= 0.5;
      authorMatchTitle = (authorNorm.length >= 3 && candTitleNorm.includes(authorNorm))
        || (inTitle / authorTokens.length) >= 0.5;
    }
    const hasAuthorMatch = authorMatchChannel || authorMatchTitle;

    // Short generic titles (1-2 words) without an author match need a tight duration match.
    const durDiff = targetDur > 0 ? Math.abs(candDur - targetDur) : Infinity;
    if (authorTokens.length > 0 && !hasAuthorMatch && titleTokens.length <= 2 && durDiff > 10) {
      continue;
    }

    let score = titleRatio * 50;
    if (titleSubstring) score += 15;
    if (authorMatchChannel) score += 30;
    else if (authorMatchTitle) score += 20;

    if (/\btopic\b/i.test(cand.author || '') || /\bofficial\s+(audio|video)\b/i.test(cand.title || '')) {
      score += 8;
    }
    if (targetDur > 0) {
      if (durDiff <= 5) score += 25;
      else if (durDiff <= 15) score += 15;
      else if (durDiff <= 35) score += 5;
      else if (durDiff > 45) score -= 15;
    }

    for (const term of VARIANT_PENALTY_TERMS) {
      if (candTitleRawNorm.includes(term) && !targetTitleRawNorm.includes(term)) {
        score -= 20;
      }
    }
    if (/\blive\b/i.test(candTitleRawNorm) && !/\blive\b/i.test(targetTitleRawNorm)) {
      score -= 15;
    }

    if (score >= 45 && score > bestScore) {
      bestScore = score;
      best = {
        provider: 'youtube',
        sourceId: cand.videoId,
        sourceUrl: `https://www.youtube.com/watch?v=${cand.videoId}`,
        title: cand.title,
        author: cand.author,
        durationText: cand.durationText || '',
        thumbnail: `https://i.ytimg.com/vi/${cand.videoId}/mqdefault.jpg`,
      };
    }
  }

  return best;
}

/**
 * Search YouTube's public InnerTube endpoint for a matching playable video
 * corresponding to a DRM-only SoundCloud track. Fail-open: returns null on
 * network/parse errors or low-confidence results.
 *
 * @param {{ title?: string, author?: string, durationSec?: number, excludeIds?: Iterable<string> | null, fetchImpl?: typeof fetch }} [options]
 */
export async function searchYouTubeMatch({
  title = '',
  author = '',
  durationSec = 0,
  excludeIds = null,
  fetchImpl = fetch,
} = {}) {
  const cleanTitle = cleanText(title, 160);
  const cleanAuthor = cleanText(author, 80);
  if (!cleanTitle) return null;

  const query = cleanAuthor && !normalizeMatchText(cleanTitle).includes(normalizeMatchText(cleanAuthor))
    ? `${cleanAuthor} ${cleanTitle}`
    : cleanTitle;

  try {
    const response = await fetchImpl('https://www.youtube.com/youtubei/v1/search?prettyPrint=false', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'user-agent': INNERTUBE_WEB_UA,
        origin: 'https://www.youtube.com',
      },
      body: JSON.stringify({
        context: { client: INNERTUBE_WEB_CLIENT },
        query,
        params: 'EgIQAQ%3D%3D',
      }),
      signal: AbortSignal.timeout(3500),
    });
    if (!response.ok) {
      response.body?.cancel?.().catch(() => {});
      return null;
    }
    const data = await response.json();
    const candidates = extractSearchVideoCandidates(data, 8);
    return pickBestYouTubeMatch(candidates, {
      title: cleanTitle,
      author: cleanAuthor,
      durationSec,
      excludeIds,
    });
  } catch {
    return null;
  }
}

const SEARCH_CACHE_TTL_MS = 60_000;
const SEARCH_CACHE_MAX = 120;
const searchCache = new Map();
const searchInFlight = new Map();

export function clearSearchCache() {
  searchCache.clear();
  searchInFlight.clear();
}

function isValidSearchResponse(data) {
  if (!data || typeof data !== 'object') return false;
  if (data.error) return false;
  if (Array.isArray(data.alerts) && data.alerts.some((entry) => entry?.alertRenderer?.type === 'ERROR')) {
    return false;
  }
  return Boolean(
    data.contents
    && typeof data.contents === 'object'
    && data.contents.twoColumnSearchResultsRenderer,
  );
}

/**
 * Normalize raw `yt-dlp --flat-playlist --dump-single-json ytsearchN:<query>`
 * output into our standard search results list.
 */
export function normalizeYtDlpSearch(info, limit = 6) {
  if (!info || typeof info !== 'object' || !Array.isArray(info.entries)) return null;
  const maxResults = Math.max(1, Math.min(12, Math.floor(Number(limit) || 6)));
  const seen = new Set();
  const results = [];

  for (const entry of info.entries) {
    if (!entry || typeof entry !== 'object') continue;
    const videoId = typeof entry.id === 'string' ? entry.id : '';
    if (!VIDEO_ID_RE.test(videoId) || seen.has(videoId)) continue;

    if (typeof entry.availability === 'string' && UNAVAILABLE_AVAILABILITY.has(entry.availability.toLowerCase())) {
      continue;
    }
    const liveStatus = typeof entry.live_status === 'string' ? entry.live_status.toLowerCase() : '';
    if (liveStatus === 'is_upcoming') continue;

    const title = cleanText(entry.title, 200);
    const author = cleanText(entry.channel || entry.uploader, 120);
    if (!title || isUnavailablePlaceholder(title, author)) continue;

    const live = entry.is_live === true || liveStatus === 'is_live';
    const rawDuration = cleanText(entry.duration_string, 24) || formatDurationSeconds(entry.duration);
    const durationText = live ? '' : rawDuration;

    seen.add(videoId);
    results.push({
      provider: 'youtube',
      sourceId: videoId,
      sourceUrl: `https://www.youtube.com/watch?v=${videoId}`,
      title,
      author,
      durationText,
      live,
      thumbnail: `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg`,
    });
    if (results.length >= maxResults) break;
  }

  return results;
}

async function searchYouTubeViaYtDlp(query, limit = 6) {
  const fetchCount = Math.min(15, Math.max(limit + 4, 8));
  try {
    const { stdout } = await execFileAsync(
      'yt-dlp',
      [
        '--flat-playlist',
        '--no-warnings',
        '--skip-download',
        '--dump-single-json',
        '--',
        `ytsearch${fetchCount}:${query}`,
      ],
      { timeout: 8000, maxBuffer: 8 * 1024 * 1024 },
    );
    const info = JSON.parse(stdout);
    const results = normalizeYtDlpSearch(info, limit);
    return results ? { ok: true, results } : null;
  } catch {
    return null;
  }
}

/**
 * Search YouTube's public InnerTube endpoint for playable videos matching a
 * user query, falling back to `yt-dlp --flat-playlist ytsearchN:` when
 * InnerTube fails or returns an unrecognized/error payload (e.g. datacenter IP
 * rate limits or consent walls).
 * Returns `{ ok: true, query, results }` or `{ ok: false, error }`.
 *
 * @param {string} rawQuery
 * @param {{ limit?: number, fetchImpl?: typeof fetch, timeoutMs?: number, ytDlpFallback?: ((q: string, limit: number) => Promise<any>) | null, useCache?: boolean }} [options]
 */
export async function searchYouTubeVideos(
  rawQuery,
  {
    limit = 6,
    fetchImpl = fetch,
    timeoutMs = 5000,
    ytDlpFallback = fetchImpl === fetch ? searchYouTubeViaYtDlp : null,
    useCache = fetchImpl === fetch,
  } = {},
) {
  const query = cleanText(rawQuery, 120);
  if (!query) {
    return { ok: false, error: 'Type something to search YouTube.' };
  }

  const maxResults = Math.max(1, Math.min(12, Math.floor(Number(limit) || 6)));
  const cacheKey = `${query.toLowerCase()}::${maxResults}`;

  const cacheResults = (results) => {
    if (!useCache) return;
    if (searchCache.size >= SEARCH_CACHE_MAX) {
      const oldest = searchCache.keys().next().value;
      if (oldest !== undefined) searchCache.delete(oldest);
    }
    searchCache.set(cacheKey, {
      results,
      expiresAt: Date.now() + SEARCH_CACHE_TTL_MS,
    });
  };

  if (useCache) {
    const cached = searchCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      searchCache.delete(cacheKey);
      searchCache.set(cacheKey, cached);
      return { ok: true, query, results: cached.results.slice() };
    }
    if (cached) searchCache.delete(cacheKey);

    const pending = searchInFlight.get(cacheKey);
    if (pending) {
      const outcome = await pending;
      return outcome.ok ? { ok: true, query, results: outcome.results.slice() } : outcome;
    }
  }

  const tryYtDlp = async () => {
    if (typeof ytDlpFallback !== 'function') return null;
    try {
      const res = await ytDlpFallback(query, maxResults);
      if (res?.ok && Array.isArray(res.results)) {
        cacheResults(res.results);
        return { ok: true, results: res.results };
      }
    } catch {
      // Ignore fallback failures and surface primary error.
    }
    return null;
  };

  const task = (async () => {
    try {
      const response = await fetchImpl('https://www.youtube.com/youtubei/v1/search?prettyPrint=false', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'user-agent': INNERTUBE_WEB_UA,
          origin: 'https://www.youtube.com',
        },
        body: JSON.stringify({
          context: { client: INNERTUBE_WEB_CLIENT },
          query,
          params: 'EgIQAQ%3D%3D',
        }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!response.ok) {
        response.body?.cancel?.().catch(() => {});
        const fallback = await tryYtDlp();
        if (fallback) return fallback;
        return { ok: false, error: "Couldn't search YouTube right now. Try again in a moment." };
      }

      const data = await response.json();
      if (!isValidSearchResponse(data)) {
        const fallback = await tryYtDlp();
        if (fallback) return fallback;
        return { ok: false, error: "Couldn't search YouTube right now. Try again in a moment." };
      }

      const candidates = extractSearchVideoCandidates(data, maxResults);
      const results = candidates.map((cand) => ({
        provider: 'youtube',
        sourceId: cand.videoId,
        sourceUrl: `https://www.youtube.com/watch?v=${cand.videoId}`,
        title: cand.title,
        author: cand.author,
        durationText: cand.live ? '' : (cand.durationText || ''),
        live: Boolean(cand.live),
        thumbnail: `https://i.ytimg.com/vi/${cand.videoId}/mqdefault.jpg`,
      }));

      cacheResults(results);
      return { ok: true, results };
    } catch {
      const fallback = await tryYtDlp();
      if (fallback) return fallback;
      return { ok: false, error: "Couldn't reach YouTube to search. Try again in a moment." };
    }
  })();

  if (useCache) {
    searchInFlight.set(cacheKey, task);
    try {
      const outcome = await task;
      return outcome.ok ? { ok: true, query, results: outcome.results.slice() } : outcome;
    } finally {
      searchInFlight.delete(cacheKey);
    }
  }
  const outcome = await task;
  return outcome.ok ? { ok: true, query, results: outcome.results.slice() } : outcome;
}
