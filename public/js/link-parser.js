/**
 * Smart link and room-code extraction shared by the browser (`room.js`,
 * `landing.js`) and the room server (`server/media.js`, `server/youtube.js`,
 * `server/soundcloud.js`).
 *
 * Mobile apps and chat clients frequently wrap shared URLs in boilerplate
 * phrases ("Alice invited you to listen to ...", "Listen to X on #SoundCloud\n"),
 * invisible bidi marks, Markdown brackets, or trailing punctuation. This module
 * pulls out the first valid YouTube, SoundCloud, or Jukebox room link without
 * doing any network work.
 */

const YOUTUBE_HOST = 'https://www.youtube.com/watch?v=';
const YOUTUBE_PLAYLIST_HOST = 'https://www.youtube.com/playlist?list=';

const VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;
const PLAYLIST_ID_RE = /^[A-Za-z0-9_-]{2,128}$/;
const STATIC_PLAYLIST_ID_RE = /^(?:PL|OLAK5uy_|RDCLAK5uy_|UU|FL|LP|EL|EC|PU)[A-Za-z0-9_-]{8,120}$/;

const YOUTUBE_HOSTS = new Set([
  'youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtube-nocookie.com',
  'youtu.be',
]);

const SOUNDCLOUD_SHORT_HOSTS = new Set(['on.soundcloud.com', 'snd.sc']);
const SOUNDCLOUD_PAGE_HOSTS = new Set(['soundcloud.com', 'www.soundcloud.com', 'm.soundcloud.com']);

const SOUNDCLOUD_RESERVED_ROOTS = new Set([
  'about',
  'artists',
  'charts',
  'connect',
  'creators',
  'discover',
  'download',
  'imprint',
  'jobs',
  'login',
  'logout',
  'messages',
  'mobile',
  'notifications',
  'pages',
  'people',
  'pro',
  'search',
  'session',
  'settings',
  'signin',
  'stream',
  'tags',
  'terms-of-use',
  'upload',
  'you',
]);

const SOUNDCLOUD_RESERVED_SUBPATHS = new Set([
  'albums',
  'comments',
  'followers',
  'following',
  'likes',
  'playlists',
  'popular-tracks',
  'recommended',
  'related',
  'reposts',
  'spotlight',
  'stations',
  'tracks',
]);

const REDIRECTOR_HOSTS = new Set([
  'l.messenger.com',
  'l.facebook.com',
  'lm.facebook.com',
  'l.instagram.com',
]);

const GOOGLE_REDIRECT_HOST_RE = /^(?:www\.)?google\.[a-z]{2,3}(?:\.[a-z]{2})?$/;
const OUTLOOK_SAFELINKS_RE = /\.safelinks\.protection\.outlook\.com$/;
const NON_JUKEBOX_R_HOST_RE = /(?:^|\.)(?:reddit\.com|redd\.it)$/i;

const INVISIBLE_CHARS_RE = /[\u00ad\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/g;
const UNICODE_SPACES_RE = /[\u00a0\u1680\u2000-\u200a\u202f\u205f\u3000]/g;

// Printable ASCII URL body characters. Stopping at non-ASCII characters keeps
// CJK prose ("...https://youtu.be/ID...") and emojis glued to URLs from
// corrupting video IDs or slugs.
const EXPLICIT_URL_RE = /https?:\/\/[A-Za-z0-9\-._~:/?#[\]@!$&'()*+,;=%]+/gi;
const ANY_SCHEME_URL_RE = /[a-z][a-z0-9+.-]*:\/\/[A-Za-z0-9\-._~:/?#[\]@!$&'()*+,;=%]+/gi;
const BARE_MEDIA_URL_RE =
  /(?<![A-Za-z0-9./@-])(?:(?:www\.|m\.|music\.)?youtube\.com|(?:www\.)?youtube-nocookie\.com|(?:www\.)?youtu\.be|(?:www\.|m\.|on\.)?soundcloud\.com|snd\.sc)\/[A-Za-z0-9\-._~:/?#[\]@!$&'()*+,;=%]+/gi;

const TRAILING_PUNCT_RE = /[.,!?;:'"`*~]+$/;

export function cleanPastedText(raw) {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(INVISIBLE_CHARS_RE, '')
    .replace(UNICODE_SPACES_RE, ' ');
}

function decodeHtmlAmpersands(value) {
  return String(value || '').replace(/&amp;/gi, '&');
}

function countChar(str, ch) {
  let count = 0;
  for (let i = 0; i < str.length; i += 1) {
    if (str[i] === ch) count += 1;
  }
  return count;
}

export function trimUrlPunctuation(raw) {
  let value = decodeHtmlAmpersands(String(raw || '').trim());
  while (value) {
    const before = value;
    value = value.replace(TRAILING_PUNCT_RE, '');
    if (value.endsWith(')') && countChar(value, ')') > countChar(value, '(')) {
      value = value.slice(0, -1);
    }
    if (value.endsWith(']') && countChar(value, ']') > countChar(value, '[')) {
      value = value.slice(0, -1);
    }
    if (value.endsWith('}') && countChar(value, '}') > countChar(value, '{')) {
      value = value.slice(0, -1);
    }
    if (value === before) break;
  }
  return value;
}

function stripPairedItalicUnderscores(cleaned, matchIndex, token) {
  if (!token || !token.endsWith('_') || matchIndex <= 0) return token;
  let leading = 0;
  for (let i = matchIndex - 1; i >= 0 && cleaned[i] === '_'; i -= 1) {
    leading += 1;
  }
  if (leading === 0) return token;
  const charBeforeRun = matchIndex - leading > 0 ? cleaned[matchIndex - leading - 1] : '';
  if (charBeforeRun && /[A-Za-z0-9]/.test(charBeforeRun)) return token;

  let stripped = token;
  for (let i = 0; i < leading && stripped.endsWith('_'); i += 1) {
    stripped = stripped.slice(0, -1);
  }
  return trimUrlPunctuation(stripped);
}

function parseYouTubeUrlObject(input) {
  if (typeof input !== 'string') return null;
  let value = decodeHtmlAmpersands(cleanPastedText(input).trim());
  if (!value || /\s/.test(value)) return null;

  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) value = `https://${value}`;

  let url;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
  if (url.username || url.password) return null;

  const host = url.hostname.toLowerCase().replace(/^www\./, '');
  if (!YOUTUBE_HOSTS.has(host)) return null;
  return { url, host };
}

/**
 * Unwrap known messenger/social/YouTube attribution redirect links (at most 2 hops).
 */
export function unwrapRedirectUrl(rawUrl, depth = 0) {
  if (typeof rawUrl !== 'string' || !rawUrl || depth >= 2) return null;
  let url;
  try {
    url = new URL(decodeHtmlAmpersands(cleanPastedText(rawUrl).trim()));
  } catch {
    return null;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;

  const host = url.hostname.toLowerCase();
  const bareHost = host.replace(/^www\./, '');
  const pathname = url.pathname.replace(/\/+$/, '') || '/';

  let target = '';
  if (REDIRECTOR_HOSTS.has(host)) {
    target = url.searchParams.get('u') || '';
  } else if (GOOGLE_REDIRECT_HOST_RE.test(host) && pathname === '/url') {
    target = url.searchParams.get('q') || url.searchParams.get('url') || '';
  } else if (OUTLOOK_SAFELINKS_RE.test(host) || host === 'out.reddit.com') {
    target = url.searchParams.get('url') || '';
  } else if (
    (bareHost === 'youtube.com' || host === 'm.youtube.com' || host === 'music.youtube.com')
    && pathname === '/attribution_link'
  ) {
    const u = url.searchParams.get('u') || '';
    if (u) {
      try {
        target = new URL(u, 'https://www.youtube.com').href;
      } catch {
        target = '';
      }
    }
  } else if (
    (bareHost === 'youtube.com' || host === 'm.youtube.com' || host === 'music.youtube.com')
    && pathname === '/redirect'
  ) {
    target = url.searchParams.get('q') || '';
  }

  if (!target) return null;
  target = trimUrlPunctuation(cleanPastedText(target));
  try {
    const resolved = new URL(target);
    if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') return null;
    return unwrapRedirectUrl(resolved.href, depth + 1) || resolved.href;
  } catch {
    return null;
  }
}

export function parseYouTubeVideoId(input) {
  if (typeof input !== 'string') return null;
  const trimmed = cleanPastedText(input).trim();
  if (!trimmed) return null;
  if (VIDEO_ID_RE.test(trimmed)) return trimmed;

  const parsed = parseYouTubeUrlObject(trimmed);
  if (!parsed) return null;
  const { url, host } = parsed;

  const pathname = url.pathname.replace(/\/+$/, '') || '/';

  if (pathname === '/attribution_link') {
    const unwrapped = unwrapRedirectUrl(url.href);
    return unwrapped ? parseYouTubeVideoId(unwrapped) : null;
  }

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

export function parseYouTubePlaylistId(input) {
  const parsed = parseYouTubeUrlObject(input);
  if (!parsed) return null;
  const { url, host } = parsed;

  const pathname = url.pathname.replace(/\/+$/, '') || '/';

  if (pathname === '/attribution_link') {
    const unwrapped = unwrapRedirectUrl(url.href);
    return unwrapped ? parseYouTubePlaylistId(unwrapped) : null;
  }

  const list = (url.searchParams.get('list') || '').trim();
  if (!list || !PLAYLIST_ID_RE.test(list)) return null;

  if (host !== 'youtu.be' && (pathname === '/playlist' || pathname === '/embed/videoseries')) {
    return list;
  }

  if (pathname === '/watch' || host === 'youtu.be' || /^\/embed\/[A-Za-z0-9_-]{11}$/.test(pathname)) {
    return STATIC_PLAYLIST_ID_RE.test(list) ? list : null;
  }

  return null;
}

function normalizeSoundCloudHost(hostname) {
  return hostname.toLowerCase().replace(/^www\./, '').replace(/^m\./, '');
}

export function parseSoundCloudPageUrl(input) {
  if (typeof input !== 'string') return null;
  let value = decodeHtmlAmpersands(cleanPastedText(input).trim());
  if (!value || /\s/.test(value)) return null;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) value = `https://${value}`;

  let url;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
  if (url.username || url.password) return null;

  const host = normalizeSoundCloudHost(url.hostname);
  if (!SOUNDCLOUD_PAGE_HOSTS.has(host)) return null;

  const segments = url.pathname.split('/').filter(Boolean);
  if (segments.length < 2) return null;
  if (SOUNDCLOUD_RESERVED_ROOTS.has(segments[0].toLowerCase())) return null;

  const second = segments[1].toLowerCase();
  const isSet = second === 'sets';
  if (isSet) {
    const validSet = segments.length === 3 || (segments.length === 4 && /^s-/i.test(segments[3]));
    if (!validSet) return null;
  } else {
    if (segments.length !== 2) return null;
    if (SOUNDCLOUD_RESERVED_SUBPATHS.has(second)) return null;
  }

  return {
    provider: 'soundcloud',
    pageUrl: `https://soundcloud.com/${segments.join('/')}`,
    playlist: isSet,
    short: false,
  };
}

export function parseSoundCloudUrl(input) {
  if (typeof input !== 'string') return null;
  let value = decodeHtmlAmpersands(cleanPastedText(input).trim());
  if (!value || /\s/.test(value)) return null;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) value = `https://${value}`;

  let url;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
  if (url.username || url.password) return null;

  const host = url.hostname.toLowerCase();
  if (SOUNDCLOUD_SHORT_HOSTS.has(host)) {
    const segments = url.pathname.split('/').filter(Boolean);
    if (segments.length < 1) return null;
    url.hash = '';
    return {
      provider: 'soundcloud',
      pageUrl: url.href,
      playlist: false,
      short: true,
    };
  }
  return parseSoundCloudPageUrl(url.href);
}

function youtubeVideoCandidate(videoId) {
  return {
    provider: 'youtube',
    sourceId: videoId,
    sourceUrl: `${YOUTUBE_HOST}${videoId}`,
    embedUrl: '',
    playlist: false,
    short: false,
  };
}

function youtubePlaylistCandidate(playlistId) {
  return {
    provider: 'youtube',
    playlistId,
    sourceUrl: `${YOUTUBE_PLAYLIST_HOST}${encodeURIComponent(playlistId)}`,
    playlist: true,
    short: false,
  };
}

export function parseSingleMediaUrl(input) {
  const playlistId = parseYouTubePlaylistId(input);
  if (playlistId) return youtubePlaylistCandidate(playlistId);
  const videoId = parseYouTubeVideoId(input);
  if (videoId) return youtubeVideoCandidate(videoId);
  return parseSoundCloudUrl(input);
}

function addUnique(list, seen, value) {
  if (!value || seen.has(value)) return;
  seen.add(value);
  list.push(value);
}

function pushCandidateAndUnwrapped(list, seen, token) {
  if (!token) return;
  const unwrapped = unwrapRedirectUrl(token);
  if (unwrapped) addUnique(list, seen, unwrapped);
  addUnique(list, seen, token);
}

/**
 * Pull candidate HTTP(S) and bare media URLs out of noisy pasted text.
 * Handles newline-stripped pastes where a URL is glued directly to the prior word
 * (e.g. "Listen on #SoundCloudhttps://on.soundcloud.com/abc") or another URL.
 */
export function extractCandidateUrls(raw) {
  const cleaned = cleanPastedText(raw);
  if (!cleaned.trim()) return [];

  const urls = [];
  const seen = new Set();

  for (const match of cleaned.matchAll(EXPLICIT_URL_RE)) {
    const rawToken = trimUrlPunctuation(match[0]);
    if (!rawToken) continue;

    const italicTrimmed = stripPairedItalicUnderscores(cleaned, match.index ?? 0, rawToken);
    if (italicTrimmed && italicTrimmed !== rawToken) {
      pushCandidateAndUnwrapped(urls, seen, italicTrimmed);
    }
    pushCandidateAndUnwrapped(urls, seen, rawToken);

    // If two lines were pasted into a single-line <input>, browsers strip \n
    // without adding a space, gluing "https://a.comhttps://youtu.be/ID".
    const embeddedMatches = [...rawToken.matchAll(/https?:\/\//gi)];
    if (embeddedMatches.length > 1) {
      for (let i = 0; i < embeddedMatches.length; i += 1) {
        const start = embeddedMatches[i].index;
        const end = i + 1 < embeddedMatches.length ? embeddedMatches[i + 1].index : rawToken.length;
        const part = trimUrlPunctuation(rawToken.slice(start, end));
        if (!part) continue;
        pushCandidateAndUnwrapped(urls, seen, part);
      }
    }
  }

  // Mask out all scheme://... tokens before scanning for protocol-less media
  // links so paths like "https://evil.com/youtube.com/watch?v=..." never match.
  const withoutSchemes = cleaned.replace(ANY_SCHEME_URL_RE, (m) => ' '.repeat(m.length));
  for (const match of withoutSchemes.matchAll(BARE_MEDIA_URL_RE)) {
    const bare = trimUrlPunctuation(match[0]);
    if (!bare) continue;
    const italicBare = stripPairedItalicUnderscores(withoutSchemes, match.index ?? 0, bare);
    if (italicBare && italicBare !== bare) {
      pushCandidateAndUnwrapped(urls, seen, `https://${italicBare}`);
    }
    pushCandidateAndUnwrapped(urls, seen, `https://${bare}`);
  }

  return urls;
}

/**
 * Extract HTTP(S) href URLs from pasted HTML fragments (e.g. rich links copied
 * from Safari, Mail, Notes, or chat clients).
 */
export function extractUrlsFromHtml(html) {
  if (typeof html !== 'string' || !html) return [];
  const urls = [];
  const seen = new Set();
  for (const match of html.matchAll(/href\s*=\s*(?:"([^"]+)"|'([^']+)')/gi)) {
    const raw = trimUrlPunctuation(cleanPastedText(match[1] || match[2] || ''));
    if (!/^https?:\/\//i.test(raw)) continue;
    pushCandidateAndUnwrapped(urls, seen, raw);
  }
  return urls;
}

/**
 * Parse a YouTube or SoundCloud link from either a clean URL, a bare 11-char
 * YouTube video ID, or a noisy share message pasted from a phone/chat app.
 */
export function parseMediaFromText(input) {
  if (typeof input !== 'string') return null;
  const cleaned = cleanPastedText(input).trim();
  if (!cleaned) return null;

  // Fast path for a clean direct URL or bare 11-character YouTube video ID.
  // Never match bare 11-letter words inside multi-word prose.
  const directInput = VIDEO_ID_RE.test(cleaned)
    ? cleaned
    : (!/\s/.test(cleaned) ? trimUrlPunctuation(cleaned) : cleaned);

  const directUnwrapped = /^[a-z][a-z0-9+.-]*:\/\//i.test(directInput)
    ? unwrapRedirectUrl(directInput)
    : null;
  if (directUnwrapped) {
    const candidate = parseSingleMediaUrl(directUnwrapped);
    if (candidate) return { candidate, matchedUrl: directUnwrapped };
  }

  const direct = parseSingleMediaUrl(directInput);
  if (direct) {
    return {
      candidate: direct,
      matchedUrl: VIDEO_ID_RE.test(directInput)
        ? directInput
        : (/^[a-z][a-z0-9+.-]*:\/\//i.test(directInput) ? directInput : `https://${directInput}`),
    };
  }

  const candidates = extractCandidateUrls(cleaned);
  for (const url of candidates) {
    const candidate = parseSingleMediaUrl(url);
    if (candidate) {
      return { candidate, matchedUrl: url };
    }
  }

  return null;
}

/**
 * Extract the clean YouTube or SoundCloud URL string from a pasted message, or
 * return null if none is found.
 */
export function extractMediaUrl(input) {
  const result = parseMediaFromText(input);
  return result ? result.matchedUrl : null;
}

const PLAIN_ELEVEN_WORD_RE = /^(?:[a-z]+(?:-[a-z]+)*|[A-Z]+(?:-[A-Z]+)*|[A-Z][a-z]+(?:-[A-Z]?[a-z]+)*|\d{11})$/;

function looksLikeUnsupportedUrl(value) {
  if (!value) return false;
  if (!/\s/.test(value)) {
    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) return true;
    if (/^www\.[a-z0-9-]+(?:\.[a-z0-9-]+)+/i.test(value)) return true;
    if (
      /^(?:(?:m\.|music\.)?youtube\.com|youtube-nocookie\.com|youtu\.be|(?:m\.|on\.)?soundcloud\.com|snd\.sc)(?:\/|$)/i.test(
        value,
      )
    ) {
      return true;
    }
    const slashIndex = value.indexOf('/');
    if (slashIndex > 0) {
      const host = value.slice(0, slashIndex);
      if (/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(host) && /\.[a-z]{2,24}$/i.test(host)) {
        return true;
      }
    }
  }
  return extractCandidateUrls(value).length > 0;
}

/**
 * Classify user input from the room's add/search box into:
 * - { kind: 'empty' }
 * - { kind: 'url', url, candidate }
 * - { kind: 'unsupported-url', raw }
 * - { kind: 'search', query }
 */
export function classifyAddInput(input) {
  if (typeof input !== 'string') return { kind: 'empty' };
  const cleaned = cleanPastedText(input).replace(/\s+/g, ' ').trim();
  if (!cleaned) return { kind: 'empty' };

  const media = parseMediaFromText(input);
  if (media) {
    const isBareElevenWord =
      media.candidate?.provider === 'youtube'
      && !media.candidate.playlist
      && media.matchedUrl === cleaned
      && PLAIN_ELEVEN_WORD_RE.test(cleaned);
    if (!isBareElevenWord) {
      return {
        kind: 'url',
        url: media.matchedUrl,
        candidate: media.candidate,
      };
    }
  }

  if (looksLikeUnsupportedUrl(cleaned)) {
    return { kind: 'unsupported-url', raw: cleaned };
  }

  return { kind: 'search', query: cleaned.slice(0, 120) };
}

/**
 * Extract a media URL from a browser ClipboardData object, falling back to
 * `text/uri-list` and `text/html` links when `text/plain` has no valid URL.
 */
export function extractMediaUrlFromClipboard(clipboardData) {
  if (!clipboardData || typeof clipboardData.getData !== 'function') return null;
  const plain = clipboardData.getData('text/plain') || '';
  const fromPlain = extractMediaUrl(plain);
  if (fromPlain) return fromPlain;

  const uriList = clipboardData.getData('text/uri-list') || '';
  if (uriList) {
    const nonComment = uriList
      .split(/\r?\n/)
      .filter((line) => line.trim() && !line.trim().startsWith('#'))
      .join('\n');
    const fromUri = extractMediaUrl(nonComment);
    if (fromUri) return fromUri;
  }

  const html = clipboardData.getData('text/html') || '';
  for (const href of extractUrlsFromHtml(html)) {
    const fromHref = extractMediaUrl(href);
    if (fromHref) return fromHref;
  }

  return null;
}

function extractRoomCodeFromUrlString(rawUrl) {
  let url;
  try {
    url = new URL(decodeHtmlAmpersands(rawUrl));
  } catch {
    return '';
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return '';
  if (NON_JUKEBOX_R_HOST_RE.test(url.hostname)) return '';

  const pathSix = url.pathname.match(/^(?:\/[a-z]{2})?\/r\/([A-Za-z0-9]{6})(?:\/|$)/i);
  if (pathSix) return pathSix[1].toUpperCase();

  const queryCode = (url.searchParams.get('code') || '').trim();
  if (/^[A-Za-z0-9]{6}$/.test(queryCode)) return queryCode.toUpperCase();

  return '';
}

const ROOM_LABEL_PATTERN =
  '(?:(?<![\\p{L}\\p{N}])(?:room\\s*code|code|room|invite|c[oó]digo|sala|raumcode|raum|salle|kode(?:\\s+(?:ruang|kamar))?|код(?:\\s+комнаты)?|комната|الرمز|رمز(?:\\s+الغرفة)?|کوڈ|কোড|कोड)|房间码|房间号|代码)';

const LABELED_SEP_RE = new RegExp(
  `${ROOM_LABEL_PATTERN}\\s*(?:is)?\\s*[:#=\\-\\u2013\\u2014\\uFF1A]\\s*["'\\u201c\\u2018(\\[` +
    '`]?([A-Za-z0-9](?:[\\s-]?[A-Za-z0-9]){5})(?![A-Za-z0-9])',
  'iu',
);

const LABELED_SPACE_RE = new RegExp(
  `(?<![\\p{L}\\p{N}])(?:room\\s*code|code|room|c[oó]digo|raumcode|raum|salle|sala|kode|код)\\s+(?:is\\s+)?([A-Za-z0-9]{6})(?![A-Za-z0-9])`,
  'iu',
);

/**
 * Extract a Jukebox room code from direct typing, a room URL, or a pasted
 * mobile share message like "Alice invited you to join https://box.juke.fr/r/ABC234".
 *
 * When `allowPartial` is true (live typing in the input box), short alphanumeric
 * inputs are normalized incrementally so typing "abc" yields "ABC".
 */
export function extractRoomCode(raw, { allowPartial = false } = {}) {
  const cleaned = cleanPastedText(raw).trim();
  if (!cleaned) return '';

  // 1. Explicit or redirector-wrapped URLs anywhere in the text (ignoring Reddit /r/ links).
  const candidateUrls = extractCandidateUrls(cleaned);
  for (const url of candidateUrls) {
    const fromUrl = extractRoomCodeFromUrlString(url);
    if (fromUrl) return fromUrl;
  }

  // 2. Bare/relative room paths (e.g. "box.juke.fr/r/ABC234" or "/fr/r/ABC234"),
  // after masking out any scheme URLs and Reddit mentions.
  const withoutSchemes = cleaned
    .replace(ANY_SCHEME_URL_RE, (m) => ' '.repeat(m.length))
    .replace(/(?:[A-Za-z0-9-]+\.)*(?:reddit\.com|redd\.it)\/[^\s)]+/gi, (m) => ' '.repeat(m.length));

  for (const match of withoutSchemes.matchAll(/\/r\/([A-Za-z0-9]{6})(?![A-Za-z0-9])/gi)) {
    return match[1].toUpperCase();
  }
  const bareQueryMatch = withoutSchemes.match(/[?&]code=([A-Za-z0-9]{6})(?![A-Za-z0-9])/i);
  if (bareQueryMatch) return bareQueryMatch[1].toUpperCase();

  // 3. Direct code entry (e.g. "abc234", "abc-234", "abc 234", or partial typing).
  if (/^[A-Za-z0-9\s-]+$/.test(cleaned)) {
    const compact = cleaned.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
    if (compact.length <= 6 && (allowPartial || compact.length === 6)) {
      return compact;
    }
    // Single unbroken alphanumeric token slightly longer than 6 while typing.
    if (allowPartial && !/\s/.test(cleaned) && compact.length <= 8) {
      return compact.slice(0, 6);
    }
  }

  // Direct pasted code wrapped in quotes/brackets/trailing punctuation (e.g. "HKMNPR", HKMNPR.).
  if (!allowPartial) {
    const unwrappedDirect = cleaned
      .replace(/^[\s"'`([{<\u201c\u2018\u00ab]+/, '')
      .replace(/[\s"'`)\]}>\u201d\u2019\u00bb.,!?;:]+$/, '');
    if (unwrappedDirect && /^[A-Za-z0-9\s-]+$/.test(unwrappedDirect)) {
      const compact = unwrappedDirect.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
      if (compact.length === 6) return compact;
    }
  }

  // 4. Labeled code inside a chat/share message across locales:
  // "Code: ABC234", "Room code: HK-23MN", "Código: HKMNPR", "房间码：HKMNPR".
  const labeledSeparator = cleaned.match(LABELED_SEP_RE);
  if (labeledSeparator) {
    return labeledSeparator[1].replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  }

  const labeledSpace = cleaned.match(LABELED_SPACE_RE);
  if (labeledSpace) {
    const token = labeledSpace[1];
    if (/^[A-Z0-9]{6}$/.test(token) || /\d/.test(token)) {
      return token.toUpperCase();
    }
  }

  // 5. Standalone mixed alphanumeric 6-char room code in surrounding prose
  // (requires both a letter and a digit to avoid matching ALL-CAPS English words).
  const mixedCode = cleaned.match(/(?<![A-Za-z0-9])(?=[A-Z0-9]{6}(?![A-Za-z0-9]))(?=[A-Z0-9]*\d)(?=[A-Z0-9]*[A-Z])[A-Z0-9]{6}/);
  if (mixedCode) return mixedCode[0];

  return '';
}

/**
 * Extract a room code from a browser ClipboardData object, checking plain text,
 * `text/uri-list`, and `text/html` links.
 */
export function extractRoomCodeFromClipboard(clipboardData) {
  if (!clipboardData || typeof clipboardData.getData !== 'function') return '';
  const plain = clipboardData.getData('text/plain') || '';
  const fromPlain = extractRoomCode(plain, { allowPartial: false });
  if (fromPlain.length === 6) return fromPlain;

  const uriList = clipboardData.getData('text/uri-list') || '';
  if (uriList) {
    const nonComment = uriList
      .split(/\r?\n/)
      .filter((line) => line.trim() && !line.trim().startsWith('#'))
      .join('\n');
    const fromUri = extractRoomCode(nonComment, { allowPartial: false });
    if (fromUri.length === 6) return fromUri;
  }

  const html = clipboardData.getData('text/html') || '';
  for (const href of extractUrlsFromHtml(html)) {
    const fromHref = extractRoomCode(href, { allowPartial: false });
    if (fromHref.length === 6) return fromHref;
  }

  return '';
}
