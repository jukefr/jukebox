/**
 * Deterministic provider metadata for tests.
 *
 * The room server normally asks YouTube and SoundCloud for oEmbed data. That
 * makes the suite depend on two external services, which is a bad trade for a
 * contract test. Set JUKEBOX_MEDIA_FIXTURES=1 and these fixtures are used
 * instead. Unknown links still resolve to a stable, valid item so the queue
 * rules can be exercised without a network.
 */

const YOUTUBE = new Map([
  ['aqz-KE-bpKQ', { title: 'Big Buck Bunny', author: 'Blender Foundation' }],
  ['dQw4w9WgXcQ', { title: 'Never Gonna Give You Up', author: 'Rick Astley' }],
  ['M7lc1UVf-VE', { title: 'YouTube Developers Live', author: 'Google Developers' }],
]);

const SOUNDCLOUD = new Map([
  [
    'https://soundcloud.com/forss/flickermood',
    { id: 100001, title: 'Flickermood', author: 'Forss' },
  ],
  [
    'https://soundcloud.com/forss/soulhack',
    { id: 100002, title: 'Soulhack', author: 'Forss' },
  ],
  [
    'https://soundcloud.com/tycho/awake',
    { id: 100003, title: 'Awake', author: 'Tycho' },
  ],
]);

function stableNumber(value, min = 100000, max = 999999) {
  let hash = 0;
  for (let index = 0; index < value.length; index += 1) {
    hash = (hash * 31 + value.charCodeAt(index)) >>> 0;
  }
  return min + (hash % (max - min + 1));
}

function soundCloudEmbed(apiUrl) {
  const url = new URL('https://w.soundcloud.com/player/');
  url.searchParams.set('url', apiUrl);
  url.searchParams.set('visual', 'false');
  url.searchParams.set('auto_play', 'false');
  url.searchParams.set('hide_related', 'true');
  url.searchParams.set('show_comments', 'false');
  url.searchParams.set('show_user', 'true');
  url.searchParams.set('show_reposts', 'false');
  url.searchParams.set('show_teaser', 'false');
  url.searchParams.set('color', '#c8f56a');
  return url.href;
}

function youtubeFixture(candidate) {
  const meta = YOUTUBE.get(candidate.sourceId) || {
    title: 'YouTube video',
    author: 'YouTube',
  };
  return {
    ok: true,
    provider: 'youtube',
    sourceId: candidate.sourceId,
    sourceUrl: `https://www.youtube.com/watch?v=${candidate.sourceId}`,
    embedUrl: '',
    title: meta.title,
    author: meta.author,
    thumbnail: `https://i.ytimg.com/vi/${candidate.sourceId}/mqdefault.jpg`,
  };
}

function soundCloudFixture(candidate) {
  if (candidate.short) {
    return {
      ok: false,
      error: "That SoundCloud link couldn't be resolved in fixture mode.",
    };
  }
  if (candidate.playlist) {
    return {
      ok: false,
      error: "SoundCloud playlists aren't supported yet. Paste an individual track link.",
    };
  }

  const pageUrl = String(candidate.pageUrl || '');
  const meta = SOUNDCLOUD.get(pageUrl) || {
    id: stableNumber(pageUrl),
    title: 'SoundCloud track',
    author: 'SoundCloud',
  };
  const apiUrl = `https://api.soundcloud.com/tracks/${meta.id}`;

  return {
    ok: true,
    provider: 'soundcloud',
    sourceId: apiUrl,
    sourceUrl: pageUrl,
    embedUrl: soundCloudEmbed(apiUrl),
    title: meta.title,
    author: meta.author,
    thumbnail: `https://i1.sndcdn.com/artworks-${meta.id}-t500x500.jpg`,
  };
}

export function fixtureMedia(candidate) {
  if (!candidate) return { ok: false, error: 'That link is not supported.' };
  if (candidate.provider === 'youtube') return youtubeFixture(candidate);
  if (candidate.provider === 'soundcloud') return soundCloudFixture(candidate);
  return { ok: false, error: 'That link is not supported.' };
}
