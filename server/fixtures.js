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
  ['ytpl0000001', { title: 'Midnight Cruiser', author: 'Jukebox FM' }],
  ['ytpl0000002', { title: 'Neon Horizon', author: 'Jukebox FM' }],
  ['ytpl0000003', { title: 'Starlight Exit', author: 'Jukebox FM' }],
  ['ytpl0000004', { title: 'Fresh Track One', author: 'Jukebox FM' }],
  ['ytpl0000005', { title: 'Fresh Track Two', author: 'Jukebox FM' }],
]);

const YOUTUBE_PLAYLISTS = new Map([
  [
    'PLjukeboxtest01',
    {
      title: 'Synthwave Night Drive',
      author: 'Jukebox FM',
      videoIds: ['ytpl0000001', 'ytpl0000002', 'ytpl0000003'],
    },
  ],
  [
    'PLjukeboxoverlap',
    {
      title: 'Overlap Mix',
      author: 'Jukebox FM',
      videoIds: ['aqz-KE-bpKQ', 'ytpl0000004', 'ytpl0000005'],
    },
  ],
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
  [
    'https://soundcloud.com/forss/no-embed',
    { id: 100004, title: 'No Embed Track', author: 'Forss', embeddable: false },
  ],
]);

const SOUNDCLOUD_PLAYLISTS = new Map([
  [
    'https://soundcloud.com/forss/sets/soulhack',
    {
      id: 200001,
      title: 'Soulhack Sessions',
      author: 'Forss',
      urls: [
        'https://soundcloud.com/forss/flickermood',
        'https://soundcloud.com/forss/soulhack',
        'https://soundcloud.com/tycho/awake',
      ],
    },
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
  url.searchParams.set('show_media_metadata', 'false');
  url.searchParams.set('color', '#f5a9b8');
  return url.href;
}

function makeYouTubeTrack(videoId, fallbackTitle = 'YouTube video', fallbackAuthor = 'YouTube') {
  const meta = YOUTUBE.get(videoId) || {
    title: fallbackTitle,
    author: fallbackAuthor,
  };
  return {
    provider: 'youtube',
    sourceId: videoId,
    sourceUrl: `https://www.youtube.com/watch?v=${videoId}`,
    embedUrl: '',
    title: meta.title,
    author: meta.author,
    thumbnail: `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg`,
  };
}

function makeSoundCloudTrack(pageUrl, fallbackIndex = 0) {
  const meta = SOUNDCLOUD.get(pageUrl) || {
    id: stableNumber(pageUrl),
    title: fallbackIndex ? `SoundCloud track ${fallbackIndex}` : 'SoundCloud track',
    author: 'SoundCloud',
  };
  const apiUrl = `https://api.soundcloud.com/tracks/${meta.id}`;
  const isDrmFixture = /\/drm-/i.test(pageUrl);
  return {
    provider: 'soundcloud',
    sourceId: apiUrl,
    sourceUrl: pageUrl,
    embedUrl: meta.embeddable === false ? '' : soundCloudEmbed(apiUrl),
    title: meta.title,
    author: meta.author,
    thumbnail: `https://i1.sndcdn.com/artworks-${meta.id}-t500x500.jpg`,
    ...(isDrmFixture ? { drmOnly: true } : {}),
  };
}

function youtubeFixture(candidate) {
  if (candidate.playlist) {
    const playlistId = String(candidate.playlistId || '');
    if (playlistId === 'PLjukeboxempty' || playlistId === 'WL' || playlistId === 'LL') {
      return { ok: false, error: 'That YouTube playlist is empty, private, or unavailable.' };
    }
    const preset = YOUTUBE_PLAYLISTS.get(playlistId);
    let title;
    let author;
    let tracks;
    if (preset) {
      title = preset.title;
      author = preset.author;
      tracks = preset.videoIds.map((id) => makeYouTubeTrack(id));
    } else {
      const base = stableNumber(playlistId, 100000, 899999);
      title = `YouTube playlist ${playlistId.slice(0, 12)}`;
      author = 'YouTube';
      tracks = [1, 2, 3].map((i) =>
        makeYouTubeTrack(`pl${String(base + i).padStart(9, '0').slice(-9)}`, `Playlist track ${i}`, 'YouTube'),
      );
    }
    return {
      ok: true,
      kind: 'playlist',
      provider: 'youtube',
      playlistId,
      sourceUrl: `https://www.youtube.com/playlist?list=${encodeURIComponent(playlistId)}`,
      title,
      author,
      thumbnail: tracks[0].thumbnail,
      tracks,
    };
  }

  if (candidate.sourceId === 'unavail0001') {
    return { ok: false, error: 'That video is private, removed, or unavailable.' };
  }

  return {
    ok: true,
    ...makeYouTubeTrack(candidate.sourceId),
  };
}

function soundCloudFixture(candidate) {
  if (candidate.short) {
    return {
      ok: false,
      error: "That SoundCloud link couldn't be resolved in fixture mode.",
    };
  }

  const pageUrl = String(candidate.pageUrl || '');

  if (candidate.playlist) {
    if (pageUrl.endsWith('/sets/empty-set')) {
      return { ok: false, error: 'That SoundCloud playlist is empty, private, or unavailable.' };
    }
    const preset = SOUNDCLOUD_PLAYLISTS.get(pageUrl);
    let playlistId;
    let title;
    let author;
    let tracks;
    if (preset) {
      playlistId = preset.id;
      title = preset.title;
      author = preset.author;
      tracks = preset.urls.map((url) => makeSoundCloudTrack(url));
    } else {
      const base = stableNumber(pageUrl, 200100, 899999);
      playlistId = base;
      title = 'SoundCloud playlist';
      author = 'SoundCloud';
      tracks = [1, 2, 3].map((i) =>
        makeSoundCloudTrack(`https://soundcloud.com/fixture/track-${base + i}`, i),
      );
    }
    const isDrmPlaylist = /\/sets\/drm-/i.test(pageUrl);
    const playlistApiUrl = `https://api.soundcloud.com/playlists/${playlistId}`;
    const playlistTracks = tracks.map((track, index) => ({
      ...track,
      ...(isDrmPlaylist ? { drmOnly: true } : {}),
      ...(track.embedUrl ? { playlistId: playlistApiUrl, playlistIndex: index } : {}),
    }));
    return {
      ok: true,
      kind: 'playlist',
      provider: 'soundcloud',
      playlistId: playlistApiUrl,
      sourceUrl: pageUrl,
      title,
      author,
      thumbnail: playlistTracks[0].thumbnail,
      tracks: playlistTracks,
    };
  }

  return {
    ok: true,
    ...makeSoundCloudTrack(pageUrl),
  };
}

const YOUTUBE_SEARCH_FIXTURES = [
  { id: 'aqz-KE-bpKQ', title: 'Big Buck Bunny', author: 'Blender Foundation', durationText: '9:56', live: false },
  { id: 'dQw4w9WgXcQ', title: 'Never Gonna Give You Up', author: 'Rick Astley', durationText: '3:33', live: false },
  { id: 'M7lc1UVf-VE', title: 'YouTube Developers Live', author: 'Google Developers', durationText: '', live: true },
  { id: 'ytpl0000001', title: 'Midnight Cruiser', author: 'Jukebox FM', durationText: '3:45', live: false },
  { id: 'ytpl0000002', title: 'Neon Horizon', author: 'Jukebox FM', durationText: '4:12', live: false },
  { id: 'ytpl0000003', title: 'Starlight Exit', author: 'Jukebox FM', durationText: '3:28', live: false },
  { id: 'ytpl0000004', title: 'Fresh Track One', author: 'Jukebox FM', durationText: '2:55', live: false },
  { id: 'ytpl0000005', title: 'Fresh Track Two', author: 'Jukebox FM', durationText: '3:18', live: false },
];

function formatSearchFixture(entry) {
  return {
    provider: 'youtube',
    sourceId: entry.id,
    sourceUrl: `https://www.youtube.com/watch?v=${entry.id}`,
    title: entry.title,
    author: entry.author,
    durationText: entry.live ? '' : entry.durationText,
    live: Boolean(entry.live),
    thumbnail: `https://i.ytimg.com/vi/${entry.id}/mqdefault.jpg`,
  };
}

export function fixtureYouTubeSearch(rawQuery, limit = 6) {
  const query = typeof rawQuery === 'string'
    ? rawQuery.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120)
    : '';
  if (!query) {
    return { ok: false, error: 'Type something to search YouTube.' };
  }
  const maxResults = Math.max(1, Math.min(12, Math.floor(Number(limit) || 6)));

  if (/^__search_error__$/i.test(query)) {
    return { ok: false, error: "Couldn't search YouTube right now. Try again in a moment." };
  }
  if (/^__search_add_fail__$/i.test(query)) {
    return {
      ok: true,
      query,
      results: [
        formatSearchFixture({
          id: 'unavail0001',
          title: 'Private Fixture Video',
          author: 'Jukebox Tests',
          durationText: '2:10',
          live: false,
        }),
        formatSearchFixture(YOUTUBE_SEARCH_FIXTURES[0]),
      ].slice(0, maxResults),
    };
  }
  if (/no[-_ ]?results|zzznomatch/i.test(query)) {
    return { ok: true, query, results: [] };
  }

  const tokens = query.toLowerCase().split(/\s+/).filter(Boolean);
  const matches = YOUTUBE_SEARCH_FIXTURES.filter((entry) => {
    const haystack = `${entry.title} ${entry.author}`.toLowerCase();
    return tokens.every((token) => haystack.includes(token));
  });

  return {
    ok: true,
    query,
    results: matches.slice(0, maxResults).map(formatSearchFixture),
  };
}

export function fixtureYouTubeSuggestion(sourceUrl, excludeIds = new Set()) {
  const url = String(sourceUrl || '');
  if (!/\/drm-/i.test(url) || /\/drm-[^/]*nomatch/i.test(url)) return null;
  const candidateId = 'dQw4w9WgXcQ';
  if (excludeIds.has(candidateId)) return null;
  return {
    provider: 'youtube',
    sourceId: candidateId,
    sourceUrl: `https://www.youtube.com/watch?v=${candidateId}`,
    title: 'Never Gonna Give You Up',
    author: 'Rick Astley',
    durationText: '3:33',
    thumbnail: `https://i.ytimg.com/vi/${candidateId}/mqdefault.jpg`,
  };
}

export function fixtureMedia(candidate) {
  if (!candidate) return { ok: false, error: 'That link is not supported.' };
  if (candidate.provider === 'youtube') return youtubeFixture(candidate);
  if (candidate.provider === 'soundcloud') return soundCloudFixture(candidate);
  return { ok: false, error: 'That link is not supported.' };
}
