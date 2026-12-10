import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fetchYouTubeInnerTubeMeta } from './proxy.js';

const execFileAsync = promisify(execFile);

const VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;
const PLAYLIST_ID_RE = /^[A-Za-z0-9_-]{2,128}$/;
const STATIC_PLAYLIST_ID_RE = /^(?:PL|OLAK5uy_|RDCLAK5uy_|UU|FL|LP|EL|EC|PU)[A-Za-z0-9_-]{8,120}$/;
const PRIVATE_PLAYLIST_IDS = new Set(['WL', 'LL', 'LM']);
const YOUTUBE_HOSTS = new Set([
  'youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtube-nocookie.com',
  'youtu.be',
]);
const INNERTUBE_WEB_CLIENT = {
  clientName: 'WEB',
  clientVersion: '2.20250101.00.00',
  hl: 'en',
  gl: 'US',
};
const INNERTUBE_WEB_UA =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function parseYouTubeUrl(input) {
  if (typeof input !== 'string') return null;
  let value = input.trim();
  if (!value) return null;

  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) value = `https://${value}`;

  let url;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;

  const host = url.hostname.toLowerCase().replace(/^www\./, '');
  if (!YOUTUBE_HOSTS.has(host)) return null;
  return { url, host };
}

/**
 * Pull a video id out of anything that looks like a YouTube link.
 * Supports watch?v=, youtu.be/, /shorts/, /embed/, /live/ and bare ids.
 */
export function parseVideoUrl(input) {
  if (typeof input !== 'string') return null;
  const trimmed = input.trim();
  if (!trimmed) return null;
  if (VIDEO_ID_RE.test(trimmed)) return trimmed;

  const parsed = parseYouTubeUrl(trimmed);
  if (!parsed) return null;
  const { url, host } = parsed;

  const pathname = url.pathname.replace(/\/+$/, '') || '/';

  if (host === 'youtu.be') {
    const id = pathname.split('/').filter(Boolean)[0];
    return id && VIDEO_ID_RE.test(id) ? id : null;
  }

  if (pathname === '/watch') {
    const id = url.searchParams.get('v');
    return id && VIDEO_ID_RE.test(id) ? id : null;
  }

  const match = pathname.match(/^\/(?:embed|shorts|live|v)\/([A-Za-z0-9_-]{11})(?:\/|$)/);
  return match ? match[1] : null;
}

/**
 * Pull a YouTube playlist id out of a YouTube playlist link.
 * Supports /playlist?list=, /embed/videoseries?list=, and watch/embed/youtu.be
 * links carrying a static playlist id (PL..., OLAK5uy_..., RDCLAK5uy_..., UU...,
 * etc.) while leaving ephemeral Radio/Mix watch links (&list=RD...) as single videos.
 */
export function parsePlaylistUrl(input) {
  const parsed = parseYouTubeUrl(input);
  if (!parsed) return null;
  const { url, host } = parsed;

  const list = (url.searchParams.get('list') || '').trim();
  if (!list || !PLAYLIST_ID_RE.test(list)) return null;

  const pathname = url.pathname.replace(/\/+$/, '') || '/';

  if (host !== 'youtu.be' && (pathname === '/playlist' || pathname === '/embed/videoseries')) {
    return list;
  }

  if (pathname === '/watch' || host === 'youtu.be' || /^\/embed\/[A-Za-z0-9_-]{11}$/.test(pathname)) {
    return STATIC_PLAYLIST_ID_RE.test(list) ? list : null;
  }

  return null;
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
      return { ok: false, reason: 'unavailable' };
    }
    if (response.status === 401 || response.status === 403) {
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
