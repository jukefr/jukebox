import { fetchPlaylistMeta, fetchVideoMeta } from './youtube.js';
import {
  fetchSoundCloudMeta,
  fetchSoundCloudPlaylist,
  resolveSoundCloudPage,
} from './soundcloud.js';
import { fixtureMedia } from './fixtures.js';
import { parseMediaFromText } from '../public/js/link-parser.js';

const USE_FIXTURES = process.env.JUKEBOX_MEDIA_FIXTURES === '1';

function safeThumbnail(value) {
  if (typeof value !== 'string') return '';
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:') return '';
    const host = url.hostname.toLowerCase();
    if (host === 'i.ytimg.com' || host.endsWith('.ytimg.com') || host === 'sndcdn.com' || host.endsWith('.sndcdn.com')) {
      return url.href;
    }
  } catch {
    // Ignore malformed thumbnail URLs.
  }
  return '';
}

/**
 * Parse a YouTube video/playlist or SoundCloud track/playlist URL — including
 * noisy mobile/chat share messages — without doing any network work.
 * SoundCloud short links are resolved later.
 */
export function parseMediaUrl(input) {
  return parseMediaFromText(input)?.candidate ?? null;
}

/**
 * Fetch title/artwork/embed details for a parsed candidate.
 * Returns either a single track object:
 *   { ok, provider, sourceId, sourceUrl, embedUrl, title, author, thumbnail }
 * or a playlist object:
 *   { ok, kind: 'playlist', provider, playlistId, sourceUrl, title, author, thumbnail, tracks }
 * or { ok: false, error }.
 */
export async function fetchMediaMeta(candidate) {
  if (!candidate) return { ok: false, error: 'That link is not supported.' };
  if (USE_FIXTURES) return fixtureMedia(candidate);

  if (candidate.provider === 'youtube' && candidate.playlist) {
    return fetchPlaylistMeta(candidate.playlistId);
  }

  if (candidate.provider === 'youtube') {
    const meta = await fetchVideoMeta(candidate.sourceId);
    if (!meta.ok) {
      return { ok: false, error: 'That video is private, removed, or unavailable.' };
    }
    return {
      ok: true,
      provider: 'youtube',
      sourceId: candidate.sourceId,
      sourceUrl: candidate.sourceUrl,
      embedUrl: '',
      title: meta.title,
      author: meta.author,
      thumbnail: safeThumbnail(`https://i.ytimg.com/vi/${candidate.sourceId}/mqdefault.jpg`),
    };
  }

  if (candidate.provider === 'soundcloud') {
    const page = await resolveSoundCloudPage(candidate);
    if (!page) {
      return { ok: false, error: "That SoundCloud link couldn't be resolved." };
    }
    if (page.playlist) {
      return fetchSoundCloudPlaylist(page);
    }
    const meta = await fetchSoundCloudMeta(page);
    if (!meta.ok && meta.isPlaylist && meta.pageUrl) {
      return fetchSoundCloudPlaylist({
        provider: 'soundcloud',
        pageUrl: meta.pageUrl,
        playlist: true,
        short: false,
      });
    }
    return meta;
  }

  return { ok: false, error: 'That link is not supported.' };
}
