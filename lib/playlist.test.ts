import { describe, expect, test } from 'bun:test';
import { spawn } from 'node:child_process';
import { rm } from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { io as ioClient } from 'socket.io-client';

import {
  extractYouTubePlaylistPage,
  fetchPlaylistMeta,
  normalizeYtDlpPlaylist,
  parsePlaylistUrl,
  pickBestYouTubeMatch,
  searchYouTubeMatch,
} from '../server/youtube.js';
import {
  backfillSoundCloudPlaylistMeta,
  fetchSoundCloudPlaylistApi,
  isSoundCloudTrackDrmOnly,
  pickBestSharedSoundCloudPlaylist,
} from '../server/proxy.js';
import {
  fetchSoundCloudPlaylist,
  parseSoundCloudCandidate,
} from '../server/soundcloud.js';
import { parseMediaUrl } from '../server/media.js';
import { fixtureMedia } from '../server/fixtures.js';
import { RoomStore } from '../server/rooms.js';
import { evaluateTally, PlaylistVoteManager } from '../server/playlist-votes.js';

describe('YouTube playlist URL parsing', () => {
  test('parses explicit playlist and embed videoseries URLs across YouTube hosts', () => {
    expect(parsePlaylistUrl('https://www.youtube.com/playlist?list=PLrAXtmErZgOeiKm4sgNOknGvNjby9efdf')).toBe(
      'PLrAXtmErZgOeiKm4sgNOknGvNjby9efdf',
    );
    expect(parsePlaylistUrl('https://music.youtube.com/playlist?list=OLAK5uy_kset8DisdE7LSD4TNjEVvrKRTmG7a56sY')).toBe(
      'OLAK5uy_kset8DisdE7LSD4TNjEVvrKRTmG7a56sY',
    );
    expect(parsePlaylistUrl('m.youtube.com/playlist?list=RDCLAK5uy_kmPRjHDECIcuVwnKsx2Ng7fyNgFKWNJFs')).toBe(
      'RDCLAK5uy_kmPRjHDECIcuVwnKsx2Ng7fyNgFKWNJFs',
    );
    expect(parsePlaylistUrl('https://www.youtube-nocookie.com/embed/videoseries?list=PL1234567890abcdef')).toBe(
      'PL1234567890abcdef',
    );
    // Trailing slashes and /embed/<videoId>?list=<static> should also parse as playlists.
    expect(parsePlaylistUrl('https://www.youtube.com/playlist/?list=PL1234567890abcdef')).toBe(
      'PL1234567890abcdef',
    );
    expect(parsePlaylistUrl('https://www.youtube.com/watch/?v=dQw4w9WgXcQ&list=PL1234567890abcdef')).toBe(
      'PL1234567890abcdef',
    );
    expect(parsePlaylistUrl('https://www.youtube.com/embed/videoseries/?list=PL1234567890abcdef')).toBe(
      'PL1234567890abcdef',
    );
    expect(parsePlaylistUrl('https://www.youtube.com/embed/dQw4w9WgXcQ?list=PL1234567890abcdef')).toBe(
      'PL1234567890abcdef',
    );
  });

  test('parses watch and youtu.be URLs with static playlist ids as playlists', () => {
    const watchPl = parseMediaUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=PL1234567890abcdef');
    expect(watchPl).toMatchObject({
      provider: 'youtube',
      playlist: true,
      playlistId: 'PL1234567890abcdef',
    });

    const shortPl = parseMediaUrl('https://youtu.be/dQw4w9WgXcQ?list=OLAK5uy_abcdefghijkl');
    expect(shortPl).toMatchObject({
      provider: 'youtube',
      playlist: true,
      playlistId: 'OLAK5uy_abcdefghijkl',
    });
  });

  test('keeps ephemeral Radio/Mix and personal WL/LL watch links as single videos', () => {
    const radioMix = parseMediaUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=RDdQw4w9WgXcQ');
    expect(radioMix).toMatchObject({
      provider: 'youtube',
      playlist: false,
      sourceId: 'dQw4w9WgXcQ',
    });

    const watchLater = parseMediaUrl('https://www.youtube.com/watch?v=aqz-KE-bpKQ&list=WL');
    expect(watchLater).toMatchObject({
      provider: 'youtube',
      playlist: false,
      sourceId: 'aqz-KE-bpKQ',
    });

    const liked = parseMediaUrl('https://www.youtube.com/watch?v=aqz-KE-bpKQ&list=LL');
    expect(liked).toMatchObject({
      provider: 'youtube',
      playlist: false,
      sourceId: 'aqz-KE-bpKQ',
    });
  });

  test('rejects non-YouTube and malformed playlist links', () => {
    expect(parsePlaylistUrl('https://example.com/playlist?list=PL1234567890abcdef')).toBeNull();
    expect(parsePlaylistUrl('https://www.youtube.com/playlist?list=bad!id')).toBeNull();
    expect(parsePlaylistUrl('https://www.youtube.com/playlist')).toBeNull();
    expect(parsePlaylistUrl('')).toBeNull();
  });
});

describe('YouTube InnerTube playlist extraction and pagination', () => {
  test('extracts modern lockupViewModel pages, paginates continuations, deduplicates, and filters unavailable entries', async () => {
    const requests: Array<Record<string, unknown>> = [];
    const fetchImpl: typeof fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body || '{}')) as Record<string, unknown>;
      requests.push(body);

      if (body.browseId === 'VLPLtestLockup001') {
        return new Response(
          JSON.stringify({
            metadata: { playlistMetadataRenderer: { title: 'Late Night Synth' } },
            header: {
              pageHeaderRenderer: {
                content: {
                  pageHeaderViewModel: {
                    metadata: {
                      contentMetadataViewModel: {
                        metadataRows: [
                          {
                            metadataParts: [
                              {
                                avatarStack: {
                                  avatarStackViewModel: { text: { content: 'by Jukebox Curated' } },
                                },
                              },
                            ],
                          },
                        ],
                      },
                    },
                  },
                },
              },
            },
            contents: {
              twoColumnBrowseResultsRenderer: {
                tabs: [
                  {
                    tabRenderer: {
                      content: {
                        sectionListRenderer: {
                          contents: [
                            {
                              itemSectionRenderer: {
                                contents: [
                                  {
                                    lockupViewModel: {
                                      contentId: 'vid00000001',
                                      contentType: 'LOCKUP_CONTENT_TYPE_VIDEO',
                                      metadata: {
                                        lockupMetadataViewModel: {
                                          title: { content: 'First Synth Track' },
                                          metadata: {
                                            contentMetadataViewModel: {
                                              metadataRows: [{ metadataParts: [{ text: { content: 'Artist A' } }] }],
                                            },
                                          },
                                        },
                                      },
                                    },
                                  },
                                  {
                                    lockupViewModel: {
                                      contentId: 'vid00000002',
                                      contentType: 'LOCKUP_CONTENT_TYPE_VIDEO',
                                      metadata: {
                                        lockupMetadataViewModel: {
                                          title: { content: '[Private video]' },
                                        },
                                      },
                                    },
                                  },
                                  {
                                    lockupViewModel: {
                                      contentId: 'vid00000001',
                                      contentType: 'LOCKUP_CONTENT_TYPE_VIDEO',
                                      metadata: {
                                        lockupMetadataViewModel: {
                                          title: { content: 'Duplicate of First' },
                                        },
                                      },
                                    },
                                  },
                                  {
                                    continuationItemViewModel: {
                                      continuationCommand: {
                                        innertubeCommand: {
                                          continuationCommand: { token: 'page-2-token' },
                                        },
                                      },
                                    },
                                  },
                                ],
                              },
                            },
                            // Unrelated outer section continuation must be ignored in favor of itemSectionRenderer.
                            {
                              continuationItemViewModel: {
                                continuationCommand: {
                                  innertubeCommand: {
                                    continuationCommand: { token: 'unrelated-section-token' },
                                  },
                                },
                              },
                            },
                          ],
                        },
                      },
                    },
                  },
                ],
              },
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }

      if (body.continuation === 'page-2-token') {
        return new Response(
          JSON.stringify({
            onResponseReceivedActions: [
              {
                appendContinuationItemsAction: {
                  continuationItems: [
                    {
                      lockupViewModel: {
                        contentId: 'vid00000003',
                        contentType: 'LOCKUP_CONTENT_TYPE_VIDEO',
                        metadata: {
                          lockupMetadataViewModel: {
                            title: { content: 'Second Page Track' },
                            metadata: {
                              contentMetadataViewModel: {
                                metadataRows: [{ metadataParts: [{ text: { content: 'Artist B' } }] }],
                              },
                            },
                          },
                        },
                      },
                    },
                    // Repeating the same continuation token must not loop infinitely.
                    {
                      continuationItemViewModel: {
                        continuationCommand: {
                          innertubeCommand: {
                            continuationCommand: { token: 'page-2-token' },
                          },
                        },
                      },
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }

      return new Response('Not found', { status: 404 });
    }) as typeof fetch;

    const result = await fetchPlaylistMeta('PLtestLockup001', { fetchImpl });
    expect(result.ok).toBe(true);
    if (!result.ok || !('tracks' in result) || !result.tracks) throw new Error('expected ok with tracks');
    expect(result.kind).toBe('playlist');
    expect(result.title).toBe('Late Night Synth');
    expect(result.author).toBe('Jukebox Curated');
    expect(result.tracks).toHaveLength(2);
    expect(result.tracks.map((t) => t.sourceId)).toEqual(['vid00000001', 'vid00000003']);
    expect(result.tracks[0].title).toBe('First Synth Track');
    expect(result.tracks[1].author).toBe('Artist B');
    expect(requests).toHaveLength(2);
    expect(requests[1].continuation).toBe('page-2-token');
  });

  test('extracts legacy playlistVideoRenderer format and skips isPlayable:false entries', () => {
    const parsed = extractYouTubePlaylistPage({
      header: {
        playlistHeaderRenderer: {
          title: { simpleText: 'Classic List' },
          ownerText: { runs: [{ text: 'DJ Legacy' }] },
        },
      },
      contents: {
        twoColumnBrowseResultsRenderer: {
          tabs: [
            {
              tabRenderer: {
                content: {
                  sectionListRenderer: {
                    contents: [
                      {
                        itemSectionRenderer: {
                          contents: [
                            {
                              playlistVideoListRenderer: {
                                contents: [
                                  {
                                    playlistVideoRenderer: {
                                      videoId: 'aqz-KE-bpKQ',
                                      title: { runs: [{ text: 'Big Buck Bunny' }] },
                                      shortBylineText: { runs: [{ text: 'Blender' }] },
                                      isPlayable: true,
                                    },
                                  },
                                  {
                                    playlistVideoRenderer: {
                                      videoId: 'dQw4w9WgXcQ',
                                      title: { simpleText: 'Blocked Entry' },
                                      isPlayable: false,
                                    },
                                  },
                                  {
                                    continuationItemRenderer: {
                                      continuationEndpoint: {
                                        continuationCommand: { token: 'legacy-next' },
                                      },
                                    },
                                  },
                                ],
                              },
                            },
                          ],
                        },
                      },
                    ],
                  },
                },
              },
            },
          ],
        },
      },
    });

    expect(parsed.error).toBe(false);
    expect(parsed.title).toBe('Classic List');
    expect(parsed.author).toBe('DJ Legacy');
    expect(parsed.tracks).toHaveLength(1);
    expect(parsed.tracks[0].sourceId).toBe('aqz-KE-bpKQ');
    expect(parsed.continuation).toBe('legacy-next');
  });

  test('rejects private/missing YouTube playlists and personal WL/LL lists', async () => {
    const wl = await fetchPlaylistMeta('WL');
    expect(wl.ok).toBe(false);

    const errFetch = (async () =>
      new Response(
        JSON.stringify({
          alerts: [{ alertRenderer: { type: 'ERROR', text: { runs: [{ text: 'The playlist does not exist.' }] } } }],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      )) as unknown as typeof fetch;

    const missing = await fetchPlaylistMeta('PL0000000000000000', { fetchImpl: errFetch });
    expect(missing.ok).toBe(false);
  });

  test('falls back to yt-dlp flat-playlist when InnerTube returns unrecognized layout or 5xx, but not on ERROR alert', async () => {
    let fallbackCalls = 0;
    const ytDlpFallback = async (id: string) => {
      fallbackCalls += 1;
      return normalizeYtDlpPlaylist(id, {
        title: 'Fallback Playlist',
        channel: 'Fallback Channel',
        entries: [
          { id: 'vid00000011', title: 'Track Alpha', channel: 'Artist A' },
          { id: 'vid00000012', title: '[Private video]', availability: 'private' },
          { id: 'vid00000011', title: 'Duplicate Track Alpha', channel: 'Artist A' },
          { id: 'vid00000013', title: 'Track Beta', uploader: 'Artist B' },
        ],
      });
    };

    // Unrecognized 200 payload with no ERROR alert triggers fallback.
    const emptyFetch = (async () =>
      new Response(JSON.stringify({ contents: {} }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })) as unknown as typeof fetch;
    const recovered = await fetchPlaylistMeta('PLfallback000001', {
      fetchImpl: emptyFetch,
      ytDlpFallback,
    });
    expect(recovered.ok).toBe(true);
    if (!recovered.ok || !('tracks' in recovered) || !recovered.tracks) throw new Error('expected ok');
    expect(recovered.title).toBe('Fallback Playlist');
    expect(recovered.tracks.map((t) => t.sourceId)).toEqual(['vid00000011', 'vid00000013']);
    expect(fallbackCalls).toBe(1);

    // Explicit InnerTube ERROR alert must NOT invoke yt-dlp fallback.
    const alertFetch = (async () =>
      new Response(
        JSON.stringify({
          alerts: [{ alertRenderer: { type: 'ERROR', text: { simpleText: 'This playlist does not exist.' } } }],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      )) as unknown as typeof fetch;
    const errRes = await fetchPlaylistMeta('PLmissing0000001', {
      fetchImpl: alertFetch,
      ytDlpFallback,
    });
    expect(errRes.ok).toBe(false);
    expect(fallbackCalls).toBe(1);
  });
});

describe('SoundCloud playlist resolution and stub hydration', () => {
  test('hydrates stub tracks in original playlist order, keeps non-embeddable tracks, and filters blocked tracks', async () => {
    const fetchImpl: typeof fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('api-v2.soundcloud.com/resolve')) {
        return new Response(
          JSON.stringify({
            kind: 'playlist',
            id: 555000,
            title: 'Sunset Club Set',
            permalink_url: 'https://soundcloud.com/dj/sets/sunset-club?si=track',
            artwork_url: 'https://i1.sndcdn.com/artworks-set-large.jpg',
            user: { username: 'DJ Sunset' },
            tracks: [
              {
                id: 101,
                kind: 'track',
                title: 'Opening Track',
                permalink_url: 'https://soundcloud.com/dj/opening-track',
                policy: 'ALLOW',
                embeddable_by: 'all',
                artwork_url: 'https://i1.sndcdn.com/artworks-101-large.jpg',
                user: { username: 'Artist One' },
                media: {
                  transcodings: [
                    {
                      url: 'https://api-v2.soundcloud.com/media/101/stream/progressive',
                      format: { protocol: 'progressive', mime_type: 'audio/mpeg' },
                    },
                  ],
                },
              },
              { id: 102, kind: 'track' },
              { id: 103, kind: 'track' },
              { id: 104, kind: 'track' },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }

      if (url.includes('api-v2.soundcloud.com/tracks?ids=')) {
        // Deliberately return tracks OUT OF ORDER to verify order preservation.
        return new Response(
          JSON.stringify([
            {
              id: 104,
              kind: 'track',
              title: 'No-Embed Closer',
              permalink_url: 'https://soundcloud.com/dj/no-embed-closer',
              policy: 'ALLOW',
              embeddable_by: 'none',
              user: { username: 'Artist Four' },
              media: {
                transcodings: [
                  {
                    url: 'https://api-v2.soundcloud.com/media/104/stream/hls',
                    format: { protocol: 'hls', mime_type: 'audio/mp4' },
                  },
                ],
              },
            },
            {
              id: 103,
              kind: 'track',
              title: 'Blocked Geo Track',
              permalink_url: 'https://soundcloud.com/dj/blocked',
              policy: 'BLOCK',
              media: { transcodings: [] },
            },
            {
              id: 102,
              kind: 'track',
              title: 'Middle Groove',
              permalink_url: 'https://soundcloud.com/dj/middle-groove',
              policy: 'MONETIZE',
              embeddable_by: 'all',
              user: { username: 'Artist Two' },
              media: {
                transcodings: [
                  {
                    url: 'https://api-v2.soundcloud.com/media/102/stream/progressive',
                    format: { protocol: 'progressive', mime_type: 'audio/mpeg' },
                  },
                ],
              },
            },
          ]),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }

      return new Response('Not Found', { status: 404 });
    }) as typeof fetch;

    const result = await fetchSoundCloudPlaylistApi('https://soundcloud.com/dj/sets/sunset-club', {
      fetchImpl,
      clientId: 'testclientid1234567890',
    });

    expect(result.ok).toBe(true);
    if (!result.ok || !('tracks' in result) || !result.tracks) throw new Error('expected ok with tracks');
    expect(result.kind).toBe('playlist');
    expect(result.title).toBe('Sunset Club Set');
    expect(result.author).toBe('DJ Sunset');
    expect(result.playlistId).toBe('https://api.soundcloud.com/playlists/555000');
    expect(result.sourceUrl).toBe('https://soundcloud.com/dj/sets/sunset-club');
    expect(result.tracks.map((t) => t.sourceId)).toEqual([
      'https://api.soundcloud.com/tracks/101',
      'https://api.soundcloud.com/tracks/102',
      'https://api.soundcloud.com/tracks/104',
    ]);
    expect(result.tracks[0].embedUrl).toContain('https://w.soundcloud.com/player/');
    expect(result.tracks[0].playlistId).toBe('https://api.soundcloud.com/playlists/555000');
    expect(result.tracks[0].playlistIndex).toBe(0);
    expect(result.tracks[1].playlistId).toBe('https://api.soundcloud.com/playlists/555000');
    expect(result.tracks[1].playlistIndex).toBe(1);
    expect(result.tracks[2].embedUrl).toBe('');
    // Non-embeddable track does not advertise widget playlist provenance.
    expect(result.tracks[2].playlistId).toBeUndefined();
    expect(result.tracks[2].playlistIndex).toBeUndefined();
  });

  test('keeps embeddable DRM-only SoundCloud tracks for iframe fallback while dropping non-embeddable DRM tracks', async () => {
    const fetchImpl: typeof fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('api-v2.soundcloud.com/resolve')) {
        return new Response(
          JSON.stringify({
            kind: 'playlist',
            id: 555099,
            title: 'Encrypted HLS Album',
            permalink_url: 'https://soundcloud.com/artist/sets/encrypted-album',
            user: { username: 'Artist' },
            tracks: [
              {
                id: 301,
                kind: 'track',
                title: 'Embeddable DRM Track',
                permalink_url: 'https://soundcloud.com/artist/embeddable-drm',
                policy: 'MONETIZE',
                streamable: true,
                embeddable_by: 'all',
                user: { username: 'Artist' },
                media: {
                  transcodings: [
                    {
                      url: 'https://api-v2.soundcloud.com/media/301/stream/cbc-encrypted-hls',
                      format: { protocol: 'cbc-encrypted-hls', mime_type: 'audio/mp4; codecs="mp4a.40.2"' },
                    },
                  ],
                },
              },
              {
                id: 302,
                kind: 'track',
                title: 'Private-Embed DRM Track',
                permalink_url: 'https://soundcloud.com/artist/private-drm',
                policy: 'MONETIZE',
                streamable: true,
                embeddable_by: 'me',
                user: { username: 'Artist' },
                media: {
                  transcodings: [
                    {
                      url: 'https://api-v2.soundcloud.com/media/302/stream/ctr-encrypted-hls',
                      format: { protocol: 'ctr-encrypted-hls', mime_type: 'audio/mp4; codecs="mp4a.40.2"' },
                    },
                  ],
                },
              },
              {
                id: 303,
                kind: 'track',
                title: 'Unstreamable Track',
                permalink_url: 'https://soundcloud.com/artist/unstreamable',
                policy: 'ALLOW',
                streamable: false,
                embeddable_by: 'all',
                user: { username: 'Artist' },
                media: {
                  transcodings: [
                    {
                      url: 'https://api-v2.soundcloud.com/media/303/stream/cbc-encrypted-hls',
                      format: { protocol: 'cbc-encrypted-hls', mime_type: 'audio/mp4; codecs="mp4a.40.2"' },
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      return new Response('Not Found', { status: 404 });
    }) as typeof fetch;

    const result = await fetchSoundCloudPlaylistApi('https://soundcloud.com/artist/sets/encrypted-album', {
      fetchImpl,
      clientId: 'testclientid1234567890',
    });

    expect(result.ok).toBe(true);
    if (!result.ok || !('tracks' in result) || !result.tracks) throw new Error('expected ok with tracks');
    expect(result.tracks).toHaveLength(1);
    expect(result.tracks[0].sourceId).toBe('https://api.soundcloud.com/tracks/301');
    expect(result.tracks[0].embedUrl).toContain('https://w.soundcloud.com/player/');
    expect(result.tracks[0].drmOnly).toBe(true);
  });

  test('treats SoundCloud embeddable_by:me as proxy-only and forwards secret_token to stub hydration', async () => {
    const requestedUrls: string[] = [];
    const fetchImpl: typeof fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      requestedUrls.push(url);
      if (url.includes('api-v2.soundcloud.com/resolve')) {
        return new Response(
          JSON.stringify({
            kind: 'playlist',
            id: 777001,
            secret_token: 's-SecretTok99',
            title: 'Private Link Set',
            permalink_url: 'https://soundcloud.com/dj/sets/private-link-set/s-SecretTok99',
            user: { username: 'DJ Secret' },
            tracks: [{ id: 201, kind: 'track' }],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      if (url.includes('api-v2.soundcloud.com/tracks?ids=')) {
        return new Response(
          JSON.stringify([
            {
              id: 201,
              kind: 'track',
              title: 'Owner Embed Only',
              permalink_url: 'https://soundcloud.com/dj/owner-embed-only',
              policy: 'ALLOW',
              embeddable_by: 'me',
              user: { username: 'DJ Secret' },
              media: {
                transcodings: [
                  {
                    url: 'https://api-v2.soundcloud.com/media/201/stream/progressive',
                    format: { protocol: 'progressive', mime_type: 'audio/mpeg' },
                  },
                ],
              },
            },
          ]),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      return new Response('Not Found', { status: 404 });
    }) as typeof fetch;

    const result = await fetchSoundCloudPlaylistApi('https://soundcloud.com/dj/sets/private-link-set/s-SecretTok99', {
      fetchImpl,
      clientId: 'testclientid1234567890',
    });
    expect(result.ok).toBe(true);
    if (!result.ok || !result.tracks) throw new Error('expected ok');
    expect(result.tracks).toHaveLength(1);
    expect(result.tracks[0].embedUrl).toBe('');
    // Private secret_token playlists must not store playlistId provenance on tracks.
    expect(result.tracks[0].playlistId).toBeUndefined();
    const batchCall = requestedUrls.find((u) => u.includes('/tracks?ids='));
    expect(batchCall).toContain('playlistId=777001');
    expect(batchCall).toContain('playlistSecretToken=s-SecretTok99');

    // A playlist marked sharing: 'private' without secret_token also omits playlistId provenance.
    const privateFetch: typeof fetch = (async () =>
      new Response(
        JSON.stringify({
          kind: 'playlist',
          id: 777002,
          title: 'Private Without Token',
          sharing: 'private',
          embeddable_by: 'all',
          tracks: [
            {
              id: 880001,
              title: 'Hidden Song',
              permalink_url: 'https://soundcloud.com/dj/hidden-song',
              embeddable_by: 'all',
              streamable: true,
              user: { username: 'DJ' },
              media: {
                transcodings: [
                  {
                    url: 'https://api-v2.soundcloud.com/media/soundcloud:tracks:880001/stream/hls',
                    format: { protocol: 'hls', mime_type: 'audio/mp4; codecs="mp4a.40.2"' },
                  },
                ],
              },
            },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      )) as unknown as typeof fetch;
    const privRes = await fetchSoundCloudPlaylistApi('https://soundcloud.com/dj/sets/private-no-token', {
      fetchImpl: privateFetch,
      clientId: 'testclientid1234567890',
    });
    expect(privRes.ok).toBe(true);
    if (!privRes.ok || !privRes.tracks) throw new Error('expected ok');
    expect(privRes.tracks[0].embedUrl).toContain('show_media_metadata=false');
    expect(privRes.tracks[0].playlistId).toBeUndefined();
  });

  test('resolves SoundCloud short links redirecting to a set into a playlist', async () => {
    const fetchImpl: typeof fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === 'https://on.soundcloud.com/shortset') {
        return new Response('', {
          status: 302,
          headers: { location: 'https://soundcloud.com/forss/sets/soulhack?si=abc' },
        });
      }
      if (url.startsWith('https://soundcloud.com/forss/sets/soulhack')) {
        return new Response('ok', { status: 200 });
      }
      return new Response('Not found', { status: 404 });
    }) as typeof fetch;

    const candidate = parseSoundCloudCandidate('https://on.soundcloud.com/shortset');
    expect(candidate?.short).toBe(true);

    let receivedUrl = '';
    const res = await fetchSoundCloudPlaylist(candidate, {
      fetchImpl,
      playlistMeta: async (resolvedUrl: string) => {
        receivedUrl = resolvedUrl;
        return {
          ok: true,
          kind: 'playlist',
          provider: 'soundcloud',
          playlistId: 'https://api.soundcloud.com/playlists/200001',
          sourceUrl: resolvedUrl,
          title: 'Soulhack Sessions',
          author: 'Forss',
          thumbnail: '',
          tracks: [],
        };
      },
    });
    expect(res.ok).toBe(true);
    expect(receivedUrl).toBe('https://soundcloud.com/forss/sets/soulhack');
  });

  test('fixture mode returns deterministic YouTube and SoundCloud playlists', () => {
    const yt = fixtureMedia(parseMediaUrl('https://www.youtube.com/playlist?list=PLjukeboxtest01'));
    expect(yt.ok).toBe(true);
    expect('kind' in yt && yt.kind).toBe('playlist');

    const sc = fixtureMedia(parseMediaUrl('https://soundcloud.com/forss/sets/soulhack'));
    expect(sc.ok).toBe(true);
    expect('kind' in sc && sc.kind).toBe('playlist');
    if (sc.ok && 'tracks' in sc && Array.isArray(sc.tracks)) {
      const scTracks = sc.tracks as Array<{ playlistId?: string; playlistIndex?: number }>;
      expect(scTracks[0].playlistId).toBe('https://api.soundcloud.com/playlists/200001');
      expect(scTracks[0].playlistIndex).toBe(0);
      expect(scTracks[2].playlistIndex).toBe(2);
    }

    const empty = fixtureMedia(parseMediaUrl('https://www.youtube.com/playlist?list=PLjukeboxempty'));
    expect(empty.ok).toBe(false);
  });

  test('RoomStore persists valid SoundCloud playlist provenance and drops invalid values on reload', async () => {
    const file = path.join(os.tmpdir(), `jukebox-sc-pl-meta-${process.pid}-${Date.now()}.json`);
    try {
      const store = new RoomStore(file);
      const room = store.create({ hostId: 'host-12345678', hostName: 'Host' }) as unknown as {
        code: string;
        nowPlaying: { sourceId: string; playlistId?: string; playlistIndex?: number } | null;
        queue: Array<{ sourceId: string; playlistId?: string; playlistIndex?: number }>;
      };

      store.addItems(room, [
        {
          provider: 'soundcloud',
          sourceId: 'https://api.soundcloud.com/tracks/100001',
          sourceUrl: 'https://soundcloud.com/forss/flickermood',
          embedUrl: 'https://w.soundcloud.com/player/?url=https%3A%2F%2Fapi.soundcloud.com%2Ftracks%2F100001',
          playlistId: 'https://api.soundcloud.com/playlists/200001',
          playlistIndex: 0,
          thumbnail: '',
          title: 'Flickermood',
          author: 'Forss',
          addedBy: 'host-12345678',
          addedByName: 'Host',
        },
        {
          provider: 'soundcloud',
          sourceId: 'https://api.soundcloud.com/tracks/100002',
          sourceUrl: 'https://soundcloud.com/forss/soulhack',
          embedUrl: 'https://w.soundcloud.com/player/?url=https%3A%2F%2Fapi.soundcloud.com%2Ftracks%2F100002',
          playlistId: 'https://evil.example/playlists/1',
          playlistIndex: 1,
          thumbnail: '',
          title: 'Soulhack',
          author: 'Forss',
          addedBy: 'host-12345678',
          addedByName: 'Host',
        },
        {
          provider: 'soundcloud',
          sourceId: 'https://api.soundcloud.com/tracks/100003',
          sourceUrl: 'https://soundcloud.com/tycho/awake',
          embedUrl: 'https://w.soundcloud.com/player/?url=https%3A%2F%2Fapi.soundcloud.com%2Ftracks%2F100003',
          playlistId: 'https://api.soundcloud.com/playlists/200001',
          playlistIndex: -1,
          thumbnail: '',
          title: 'Awake',
          author: 'Tycho',
          addedBy: 'host-12345678',
          addedByName: 'Host',
        },
      ]);

      expect(room.nowPlaying?.playlistId).toBe('https://api.soundcloud.com/playlists/200001');
      expect(room.nowPlaying?.playlistIndex).toBe(0);
      expect(room.queue[0].playlistId).toBeUndefined();
      expect(room.queue[1].playlistId).toBeUndefined();

      await store.saveNow();
      const reloaded = new RoomStore(file);
      await reloaded.load();
      const loadedRoom = reloaded.get(room.code) as unknown as typeof room;
      expect(loadedRoom.nowPlaying?.playlistId).toBe('https://api.soundcloud.com/playlists/200001');
      expect(loadedRoom.nowPlaying?.playlistIndex).toBe(0);
      expect(loadedRoom.queue[0].playlistId).toBeUndefined();
      expect(loadedRoom.queue[1].playlistId).toBeUndefined();
    } finally {
      await rm(file, { force: true });
    }
  });
});

describe('RoomStore.addItems batch queuing', () => {
  test('starts playback on empty room, skips duplicates, supports shuffle, and survives reload', async () => {
    const file = path.join(os.tmpdir(), `jukebox-playlist-store-${process.pid}-${Date.now()}.json`);
    try {
      const store = new RoomStore(file);
      const room = store.create({ hostId: 'host-12345678', hostName: 'Host' }) as unknown as {
        code: string;
        nowPlaying: { sourceId: string } | null;
        playback: { playing: boolean };
        queue: Array<{ sourceId: string }>;
      };

      const firstBatch = store.addItems(room, [
        {
          provider: 'youtube',
          sourceId: 'ytpl0000001',
          sourceUrl: 'https://www.youtube.com/watch?v=ytpl0000001',
          embedUrl: '',
          thumbnail: 'https://i.ytimg.com/vi/ytpl0000001/mqdefault.jpg',
          title: 'Track 1',
          author: 'Artist',
          addedBy: 'host-12345678',
          addedByName: 'Host',
        },
        {
          provider: 'soundcloud',
          sourceId: 'https://api.soundcloud.com/tracks/100004',
          sourceUrl: 'https://soundcloud.com/forss/no-embed',
          embedUrl: '',
          thumbnail: 'https://i1.sndcdn.com/artworks-100004-t500x500.jpg',
          title: 'No Embed SC',
          author: 'Forss',
          addedBy: 'host-12345678',
          addedByName: 'Host',
        },
        {
          provider: 'youtube',
          sourceId: 'ytpl0000001', // intra-batch duplicate
          sourceUrl: 'https://www.youtube.com/watch?v=ytpl0000001',
          embedUrl: '',
          thumbnail: '',
          title: 'Dup Track 1',
          author: 'Artist',
          addedBy: 'host-12345678',
          addedByName: 'Host',
        },
      ]);

      expect(firstBatch.ok).toBe(true);
      expect(firstBatch.added).toHaveLength(2);
      expect(firstBatch.skipped).toBe(1);
      expect(room.nowPlaying?.sourceId).toBe('ytpl0000001');
      expect(room.playback.playing).toBe(true);
      expect(room.queue).toHaveLength(1);

      // Re-adding overlapping items skips existing nowPlaying + queue items.
      const secondBatch = store.addItems(room, [
        {
          provider: 'youtube',
          sourceId: 'ytpl0000001',
          sourceUrl: 'https://www.youtube.com/watch?v=ytpl0000001',
          embedUrl: '',
          thumbnail: '',
          title: 'Already Playing',
          author: 'Artist',
          addedBy: 'guest-12345678',
          addedByName: 'Guest',
        },
        {
          provider: 'youtube',
          sourceId: 'ytpl0000002',
          sourceUrl: 'https://www.youtube.com/watch?v=ytpl0000002',
          embedUrl: '',
          thumbnail: '',
          title: 'New Track 2',
          author: 'Artist',
          addedBy: 'guest-12345678',
          addedByName: 'Guest',
        },
      ]);
      expect(secondBatch.added).toHaveLength(1);
      expect(secondBatch.skipped).toBe(1);
      expect(room.queue).toHaveLength(2);

      // Shuffle on + batch add + restore preserves all items cleanly.
      store.setShuffle(room, true);
      store.addItems(room, [
        {
          provider: 'youtube',
          sourceId: 'ytpl0000003',
          sourceUrl: 'https://www.youtube.com/watch?v=ytpl0000003',
          embedUrl: '',
          thumbnail: '',
          title: 'New Track 3',
          author: 'Artist',
          addedBy: 'guest-12345678',
          addedByName: 'Guest',
        },
      ]);
      expect(room.queue).toHaveLength(3);
      store.setShuffle(room, false);
      expect(room.queue.map((i: { sourceId: string }) => i.sourceId)).toEqual([
        'https://api.soundcloud.com/tracks/100004',
        'ytpl0000002',
        'ytpl0000003',
      ]);

      await store.saveNow();
      const reloaded = new RoomStore(file);
      await reloaded.load();
      const loaded = reloaded.get(room.code);
      expect(loaded?.nowPlaying?.sourceId).toBe('ytpl0000001');
      expect(loaded?.queue).toHaveLength(3);
    } finally {
      await rm(file, { force: true });
    }
  });

  test('filterFreshItems deduplicates against large queues and intra-batch duplicates in linear time', () => {
    const store = new RoomStore(path.join(os.tmpdir(), `jukebox-fresh-${process.pid}.json`));
    const room = store.create({ hostId: 'host-12345678', hostName: 'Host' });
    const seed = Array.from({ length: 2000 }, (_, i) => ({
      provider: 'youtube',
      sourceId: `sd${String(i).padStart(9, '0')}`,
      sourceUrl: `https://www.youtube.com/watch?v=sd${String(i).padStart(9, '0')}`,
      embedUrl: '',
      thumbnail: '',
      title: `Seed ${i}`,
      author: 'Artist',
      addedBy: 'host-12345678',
      addedByName: 'Host',
    }));
    store.addItems(room, seed);

    const incoming = [
      ...seed.slice(0, 1500),
      { provider: 'youtube', sourceId: 'new00000001', title: 'Fresh 1' },
      { provider: 'youtube', sourceId: 'new00000001', title: 'Fresh 1 dup' },
      { provider: 'youtube', sourceId: 'new00000002', title: 'Fresh 2' },
    ];
    const startedAt = Date.now();
    const fresh = store.filterFreshItems(room, incoming);
    expect(Date.now() - startedAt).toBeLessThan(200);
    expect(fresh.map((item: { sourceId: string }) => item.sourceId)).toEqual(['new00000001', 'new00000002']);
  });
});

describe('PlaylistVoteManager strict majority rules', () => {
  const sampleProposal = (overrides: Record<string, unknown> = {}) => ({
    provider: 'youtube',
    playlistId: 'PLjukeboxtest01',
    sourceUrl: 'https://www.youtube.com/playlist?list=PLjukeboxtest01',
    title: 'Synthwave Night Drive',
    author: 'Jukebox FM',
    thumbnail: 'https://i.ytimg.com/vi/ytpl0000001/mqdefault.jpg',
    tracks: [
      {
        provider: 'youtube',
        sourceId: 'ytpl0000001',
        sourceUrl: 'https://www.youtube.com/watch?v=ytpl0000001',
        embedUrl: '',
        title: 'Midnight Cruiser',
        author: 'Jukebox FM',
        thumbnail: 'https://i.ytimg.com/vi/ytpl0000001/mqdefault.jpg',
      },
    ],
    proposedBy: 'u1',
    proposedByName: 'Alice',
    ...overrides,
  });

  test('evaluateTally enforces strict majority (> 50%) for room sizes 0 through 6', () => {
    expect(evaluateTally(new Map(), new Set()).status).toBe('empty');

    // N = 1 -> needs 1
    expect(evaluateTally(new Map([['u1', 'yes']]), new Set(['u1']))).toMatchObject({
      status: 'accepted',
      needed: 1,
    });

    // N = 2 -> needs 2; 1 yes + 0 no is open; 1 yes + 1 no (tie) is rejected
    expect(evaluateTally(new Map([['u1', 'yes']]), new Set(['u1', 'u2']))).toMatchObject({
      status: 'open',
      needed: 2,
    });
    expect(evaluateTally(new Map([['u1', 'yes'], ['u2', 'no']]), new Set(['u1', 'u2']))).toMatchObject({
      status: 'rejected',
      needed: 2,
    });
    expect(evaluateTally(new Map([['u1', 'yes'], ['u2', 'yes']]), new Set(['u1', 'u2']))).toMatchObject({
      status: 'accepted',
      needed: 2,
    });

    // N = 3 -> needs 2; 1 yes + 1 no stays open; 2 yes accepted; 2 no rejected
    expect(evaluateTally(new Map([['u1', 'yes'], ['u2', 'no']]), new Set(['u1', 'u2', 'u3']))).toMatchObject({
      status: 'open',
      needed: 2,
    });
    expect(evaluateTally(new Map([['u1', 'yes'], ['u2', 'no'], ['u3', 'yes']]), new Set(['u1', 'u2', 'u3']))).toMatchObject({
      status: 'accepted',
      needed: 2,
    });
    expect(evaluateTally(new Map([['u1', 'yes'], ['u2', 'no'], ['u3', 'no']]), new Set(['u1', 'u2', 'u3']))).toMatchObject({
      status: 'rejected',
      needed: 2,
    });

    // N = 4 -> needs 3; 2 yes + 2 no (tie) is rejected; 2 yes + 1 no stays open; 3 yes accepted
    expect(evaluateTally(new Map([['u1', 'yes'], ['u2', 'yes'], ['u3', 'no']]), new Set(['u1', 'u2', 'u3', 'u4']))).toMatchObject({
      status: 'open',
      needed: 3,
    });
    expect(
      evaluateTally(new Map([['u1', 'yes'], ['u2', 'yes'], ['u3', 'no'], ['u4', 'no']]), new Set(['u1', 'u2', 'u3', 'u4'])),
    ).toMatchObject({
      status: 'rejected',
      needed: 3,
    });
    expect(
      evaluateTally(new Map([['u1', 'yes'], ['u2', 'yes'], ['u3', 'yes']]), new Set(['u1', 'u2', 'u3', 'u4'])),
    ).toMatchObject({
      status: 'accepted',
      needed: 3,
    });

    // N = 5 -> needs 3; 2 no stays open; 3 no rejected
    expect(
      evaluateTally(new Map([['u1', 'yes'], ['u2', 'no'], ['u3', 'no']]), new Set(['u1', 'u2', 'u3', 'u4', 'u5'])),
    ).toMatchObject({
      status: 'open',
      needed: 3,
    });
    expect(
      evaluateTally(
        new Map([['u1', 'yes'], ['u2', 'no'], ['u3', 'no'], ['u4', 'no']]),
        new Set(['u1', 'u2', 'u3', 'u4', 'u5']),
      ),
    ).toMatchObject({
      status: 'rejected',
      needed: 3,
    });

    // N = 6 -> needs 4; 3 no (tie possible at best) rejected immediately
    expect(
      evaluateTally(
        new Map([['u1', 'yes'], ['u2', 'no'], ['u3', 'no'], ['u4', 'no']]),
        new Set(['u1', 'u2', 'u3', 'u4', 'u5', 'u6']),
      ),
    ).toMatchObject({
      status: 'rejected',
      needed: 4,
    });
  });

  test('solo proposer auto-accepts without leaving an open vote', () => {
    const manager = new PlaylistVoteManager({ ttlMs: 10_000 });
    const res = manager.propose('ROOM01', sampleProposal(), new Set(['u1']));
    expect(res.ok).toBe(true);
    if (!res.ok) throw new Error('expected ok');
    expect(res.outcome).toBe('accepted');
    expect(manager.listPublic('ROOM01', new Set(['u1']))).toHaveLength(0);
    manager.clearAll();
  });

  test('supports vote switching, proposer cancellation, and rejects duplicate active proposals', () => {
    const manager = new PlaylistVoteManager({ ttlMs: 10_000 });
    const online = new Set(['u1', 'u2', 'u3']);

    const proposed = manager.propose('ROOM01', sampleProposal(), online);
    expect(proposed.ok).toBe(true);
    if (!proposed.ok || !proposed.vote) throw new Error('expected ok with vote');
    expect(proposed.outcome).toBe('open');
    const voteId = proposed.vote.id;

    // Duplicate active proposal for same playlist is rejected.
    const dup = manager.propose('ROOM01', sampleProposal({ proposedBy: 'u2', proposedByName: 'Bob' }), online);
    expect(dup.ok).toBe(false);

    // Offline user cannot vote.
    const offlineVote = manager.castVote('ROOM01', voteId, 'outsider', 'yes', online);
    expect(offlineVote.ok).toBe(false);

    // Bob votes no -> 1 yes, 1 no out of 3 -> still open.
    const bobNo = manager.castVote('ROOM01', voteId, 'u2', 'no', online);
    expect(bobNo.ok && bobNo.outcome).toBe('open');

    // Bob changes mind to yes -> 2 yes out of 3 -> accepted!
    const bobYes = manager.castVote('ROOM01', voteId, 'u2', 'yes', online);
    expect(bobYes.ok && bobYes.outcome).toBe('accepted');

    // After ending, another vote on same voteId fails cleanly, and re-proposing is allowed.
    expect(manager.castVote('ROOM01', voteId, 'u3', 'yes', online).ok).toBe(false);

    // Proposer can cancel in a 2-person room by switching their own vote to no.
    const twoUsers = new Set(['u1', 'u2']);
    const p2 = manager.propose('ROOM01', sampleProposal(), twoUsers);
    expect(p2.ok && p2.outcome).toBe('open');
    if (!p2.ok || !p2.vote) throw new Error('expected ok with vote');
    const cancel = manager.castVote('ROOM01', p2.vote.id, 'u1', 'no', twoUsers);
    expect(cancel.ok && cancel.outcome).toBe('rejected');

    manager.clearAll();
  });

  test('reconciles active votes dynamically when users join, leave, or reconnect', () => {
    const manager = new PlaylistVoteManager({ ttlMs: 10_000 });

    // 4 users: u1 proposes (yes=1), u2 votes yes (yes=2, needs 3).
    const four = new Set(['u1', 'u2', 'u3', 'u4']);
    const p1 = manager.propose('ROOM01', sampleProposal(), four);
    if (!p1.ok || !p1.vote) throw new Error('expected ok with vote');
    expect(manager.castVote('ROOM01', p1.vote.id, 'u2', 'yes', four)).toMatchObject({ ok: true, outcome: 'open' });

    // u4 leaves -> 3 online (u1=yes, u2=yes, u3=undecided), needed=2 -> accepted!
    const resolvedAccept = manager.reconcile('ROOM01', new Set(['u1', 'u2', 'u3']));
    expect(resolvedAccept).toHaveLength(1);
    expect(resolvedAccept[0].outcome).toBe('accepted');

    // 3 users: u1 proposes (yes=1), u2 votes no (no=1). u3 leaves -> 2 online (1 yes, 1 no) -> rejected!
    const three = new Set(['u1', 'u2', 'u3']);
    const p2 = manager.propose('ROOM01', sampleProposal({ playlistId: 'PLsecond00001' }), three);
    if (!p2.ok || !p2.vote) throw new Error('expected ok with vote');
    manager.castVote('ROOM01', p2.vote.id, 'u2', 'no', three);
    const resolvedReject = manager.reconcile('ROOM01', new Set(['u1', 'u2']));
    expect(resolvedReject).toHaveLength(1);
    expect(resolvedReject[0].outcome).toBe('rejected');

    // User joins mid-vote -> eligibleCount and needed reflect new online set; reconnecting user keeps vote.
    const two = new Set(['u1', 'u2']);
    const p3 = manager.propose('ROOM01', sampleProposal({ playlistId: 'PLthird000001' }), two);
    if (!p3.ok || !p3.vote) throw new Error('expected ok with vote');
    const afterJoin = manager.listPublic('ROOM01', new Set(['u1', 'u2', 'u3']));
    expect(afterJoin[0]).toMatchObject({ eligibleCount: 3, needed: 2, yesCount: 1 });

    // u1 disconnects temporarily (only u2 & u3 online -> yesCount=0, still open), then u1 reconnects and u3 votes yes!
    expect(manager.reconcile('ROOM01', new Set(['u2', 'u3']))).toHaveLength(0);
    expect(manager.listPublic('ROOM01', new Set(['u2', 'u3']))[0]).toMatchObject({ yesCount: 0, eligibleCount: 2, needed: 2 });
    expect(manager.listPublic('ROOM01', new Set(['u1', 'u2', 'u3']))[0]).toMatchObject({ yesCount: 1, eligibleCount: 3, needed: 2 });
    expect(manager.castVote('ROOM01', p3.vote.id, 'u3', 'yes', new Set(['u1', 'u2', 'u3']))).toMatchObject({
      ok: true,
      outcome: 'accepted',
    });

    manager.clearAll();
  });

  test('enforces max active votes per room and expires votes after ttlMs', async () => {
    const expired: string[] = [];
    const manager = new PlaylistVoteManager({
      ttlMs: 80,
      maxPerRoom: 2,
      onExpire: (_code: string, vote: { id: string }) => {
        expired.push(vote.id);
      },
    });
    const online = new Set(['u1', 'u2']);

    const v1 = manager.propose('ROOM01', sampleProposal({ playlistId: 'PLcap00000001' }), online);
    const v2 = manager.propose('ROOM01', sampleProposal({ playlistId: 'PLcap00000002' }), online);
    const v3 = manager.propose('ROOM01', sampleProposal({ playlistId: 'PLcap00000003' }), online);
    expect(v1.ok).toBe(true);
    expect(v2.ok).toBe(true);
    expect(v3.ok).toBe(false);

    await new Promise((resolve) => setTimeout(resolve, 140));
    expect(expired).toHaveLength(2);
    expect(manager.listPublic('ROOM01', online)).toHaveLength(0);

    // Missing playlistId is rejected, and re-voting same choice reports changed:false.
    expect(manager.propose('ROOM01', sampleProposal({ playlistId: '' }), online).ok).toBe(false);
    const open = manager.propose('ROOM01', sampleProposal({ playlistId: 'PLidem0000001' }), online);
    if (!open.ok || !open.vote) throw new Error('expected ok');
    const sameVote = manager.castVote('ROOM01', open.vote.id, 'u1', 'yes', online);
    expect(sameVote).toMatchObject({ ok: true, outcome: 'open', changed: false });

    manager.clearAll();
  });
});

async function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      if (!addr || typeof addr === 'string') {
        srv.close();
        reject(new Error('no port'));
        return;
      }
      const { port } = addr;
      srv.close(() => resolve(port));
    });
    srv.on('error', reject);
  });
}

describe('Room server playlist vote integration (multi-tab & real TTL expiration)', () => {
  test('counts multi-tab same userId once, notifies other listeners, and expires votes over Socket.IO', async () => {
    const port = await getFreePort();
    const roomsFile = path.join(os.tmpdir(), `jukebox-vote-int-${process.pid}-${Date.now()}.json`);
    const base = `http://127.0.0.1:${port}`;
    const child = spawn(process.execPath, ['server/index.js'], {
      cwd: path.resolve(import.meta.dirname, '..'),
      env: {
        ...process.env,
        NODE_ENV: 'production',
        ROOM_PORT: String(port),
        ROOM_HOST: '127.0.0.1',
        ROOMS_FILE: roomsFile,
        JUKEBOX_MEDIA_FIXTURES: '1',
        ROOM_PLAYLIST_VOTE_MS: '350',
      },
      stdio: 'ignore',
    });

    const sockets: Array<ReturnType<typeof ioClient>> = [];
    try {
      const deadline = Date.now() + 10_000;
      while (Date.now() < deadline) {
        try {
          const r = await fetch(`${base}/healthz`);
          if (r.ok) break;
        } catch {
          // Server still starting.
        }
        await new Promise((resolve) => setTimeout(resolve, 100));
      }

      const hostId = 'host-int-0001';
      const guestId = 'guest-int-0001';
      const created = await fetch(`${base}/api/rooms`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: 'Host', userId: hostId }),
      }).then((r) => r.json() as Promise<{ code: string }>);

      const joinClient = async (userId: string, name: string) => {
        const sock = ioClient(base, { transports: ['websocket'], forceNew: true, reconnection: false });
        sockets.push(sock);
        await new Promise<void>((resolve, reject) => {
          sock.once('connect', resolve);
          sock.once('connect_error', reject);
        });
        const joinRes = await new Promise<{ ok: boolean; state: { participants: unknown[] } }>((resolve) => {
          sock.emit('join', { code: created.code, userId, name }, resolve);
        });
        expect(joinRes.ok).toBe(true);
        return { sock, state: joinRes.state };
      };

      const host = await joinClient(hostId, 'Host');
      const guestTab1 = await joinClient(guestId, 'Guest');
      const guestTab2 = await joinClient(guestId, 'Guest');
      expect(guestTab2.state.participants).toHaveLength(2);

      const guestNotices: Array<{ key?: string; message?: string }> = [];
      guestTab1.sock.on('notice', (n: { key?: string; message?: string }) => guestNotices.push(n));

      // Propose playlist -> needs 2/2 (not 3, because guest's 2 tabs share one userId).
      const addAck = await new Promise<{ ok: boolean; status?: string; vote?: { eligibleCount: number; needed: number } }>((resolve) => {
        host.sock.emit('queue:add', { url: 'https://www.youtube.com/playlist?list=PLjukeboxtest01' }, resolve);
      });
      expect(addAck.ok).toBe(true);
      expect(addAck.status).toBe('voting');
      expect(addAck.vote?.eligibleCount).toBe(2);
      expect(addAck.vote?.needed).toBe(2);

      // Closing 1 of guest's 2 tabs must NOT drop guest or auto-accept the vote.
      guestTab2.sock.disconnect();
      await new Promise((resolve) => setTimeout(resolve, 120));
      expect(guestNotices.some((n) => n.key === 'playlistVoteStarted')).toBe(true);
      expect(guestNotices.some((n) => n.key === 'playlistVoteAccepted')).toBe(false);

      // Wait for real ROOM_PLAYLIST_VOTE_MS=350 expiration -> notice emitted & room stays empty.
      await new Promise((resolve) => setTimeout(resolve, 420));
      expect(guestNotices.some((n) => n.key === 'playlistVoteExpired')).toBe(true);

      const roomInfo = await fetch(`${base}/api/rooms/${created.code}`).then((r) => r.json() as Promise<{ videos: number }>);
      expect(roomInfo.videos).toBe(0);
    } finally {
      for (const s of sockets) s.disconnect();
      child.kill('SIGTERM');
      await new Promise((resolve) => {
        child.once('exit', resolve);
        setTimeout(resolve, 1500);
      });
      await rm(roomsFile, { force: true });
    }
  });

  test('presence:hold keeps an open playlist vote intact across locale reload and expires if the user never returns', async () => {
    const port = await getFreePort();
    const roomsFile = path.join(os.tmpdir(), `jukebox-hold-int-${process.pid}-${Date.now()}.json`);
    const base = `http://127.0.0.1:${port}`;
    const child = spawn(process.execPath, ['server/index.js'], {
      cwd: path.resolve(import.meta.dirname, '..'),
      env: {
        ...process.env,
        NODE_ENV: 'production',
        ROOM_PORT: String(port),
        ROOM_HOST: '127.0.0.1',
        ROOMS_FILE: roomsFile,
        JUKEBOX_MEDIA_FIXTURES: '1',
        ROOM_PLAYLIST_VOTE_MS: '10000',
        ROOM_PRESENCE_HOLD_MS: '350',
      },
      stdio: 'ignore',
    });

    const sockets: Array<ReturnType<typeof ioClient>> = [];
    try {
      const deadline = Date.now() + 10_000;
      while (Date.now() < deadline) {
        try {
          const r = await fetch(`${base}/healthz`);
          if (r.ok) break;
        } catch {
          // Server still starting.
        }
        await new Promise((resolve) => setTimeout(resolve, 100));
      }

      const hostId = 'host-hold-0001';
      const guestId = 'guest-hold-0001';
      const created = await fetch(`${base}/api/rooms`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: 'Host', userId: hostId }),
      }).then((r) => r.json() as Promise<{ code: string }>);

      const joinClient = async (userId: string, name: string) => {
        const sock = ioClient(base, { transports: ['websocket'], forceNew: true, reconnection: false });
        sockets.push(sock);
        await new Promise<void>((resolve, reject) => {
          sock.once('connect', resolve);
          sock.once('connect_error', reject);
        });
        const joinRes = await new Promise<{
          ok: boolean;
          state: { participants: unknown[]; playlistVotes: Array<{ id: string; eligibleCount: number }> };
        }>((resolve) => {
          sock.emit('join', { code: created.code, userId, name }, resolve);
        });
        expect(joinRes.ok).toBe(true);
        return { sock, state: joinRes.state };
      };

      const host = await joinClient(hostId, 'Host');
      const guest = await joinClient(guestId, 'Guest');
      const hostNotices: Array<{ key?: string }> = [];
      host.sock.on('notice', (n: { key?: string }) => hostNotices.push(n));

      const addAck = await new Promise<{ ok: boolean; status?: string; vote?: { id: string } }>((resolve) => {
        host.sock.emit('queue:add', { url: 'https://www.youtube.com/playlist?list=PLjukeboxtest01' }, resolve);
      });
      expect(addAck.ok).toBe(true);
      expect(addAck.status).toBe('voting');

      // 1. Guest requests presence:hold, disconnects, and rejoins quickly -> vote MUST stay open.
      const holdAck = await new Promise<{ ok: boolean }>((resolve) => {
        guest.sock.emit('presence:hold', {}, resolve);
      });
      expect(holdAck.ok).toBe(true);
      guest.sock.disconnect();
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(hostNotices.some((n) => n.key === 'playlistVoteAccepted')).toBe(false);

      const guestRejoined = await joinClient(guestId, 'Guest');
      expect(guestRejoined.state.participants).toHaveLength(2);
      expect(guestRejoined.state.playlistVotes).toHaveLength(1);
      expect(guestRejoined.state.playlistVotes[0].eligibleCount).toBe(2);

      // 2. Guest requests presence:hold, disconnects, and NEVER returns -> hold expires after 350ms and reconciles!
      const holdAck2 = await new Promise<{ ok: boolean }>((resolve) => {
        guestRejoined.sock.emit('presence:hold', {}, resolve);
      });
      expect(holdAck2.ok).toBe(true);
      guestRejoined.sock.disconnect();

      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(hostNotices.some((n) => n.key === 'playlistVoteAccepted')).toBe(false);

      await new Promise((resolve) => setTimeout(resolve, 400));
      expect(hostNotices.some((n) => n.key === 'playlistVoteAccepted')).toBe(true);
    } finally {
      for (const s of sockets) s.disconnect();
      child.kill('SIGTERM');
      await new Promise((resolve) => {
        child.once('exit', resolve);
        setTimeout(resolve, 1500);
      });
      await rm(roomsFile, { force: true });
    }
  });
});

describe('SoundCloud legacy playlist backfill', () => {
  test('pickBestSharedSoundCloudPlaylist prefers official albums, then more matches, then smaller sets, and skips private/non-embeddable', () => {
    const allIds = new Set(['101', '102', '103']);
    const remaining = new Set(['101', '102', '103']);
    const candidates = [
      // Private album must be skipped.
      {
        kind: 'playlist',
        id: 1,
        is_album: true,
        sharing: 'private',
        embeddable_by: 'all',
        tracks: [{ id: 101 }, { id: 102 }, { id: 103 }],
      },
      // Non-embeddable playlist must be skipped.
      {
        kind: 'playlist',
        id: 2,
        is_album: true,
        sharing: 'public',
        embeddable_by: 'none',
        tracks: [{ id: 101 }, { id: 102 }, { id: 103 }],
      },
      // Huge compilation playlist (50 tracks) matching all 3 tracks.
      {
        kind: 'playlist',
        id: 3,
        is_album: false,
        sharing: 'public',
        embeddable_by: 'all',
        tracks: [{ id: 101 }, { id: 102 }, { id: 103 }, ...Array.from({ length: 47 }, (_, i) => ({ id: 9000 + i }))],
      },
      // Official 15-track album matching all 3 tracks -> must win over compilation.
      {
        kind: 'playlist',
        id: 4,
        is_album: true,
        sharing: 'public',
        embeddable_by: 'all',
        tracks: [
          { id: 8001 },
          { id: 8002 },
          { id: 101 },
          { id: 102 },
          { id: 8003 },
          { id: 103 },
        ],
      },
    ];

    const winner = pickBestSharedSoundCloudPlaylist(candidates, allIds, remaining);
    expect(winner).not.toBeNull();
    expect(winner?.playlistId).toBe('https://api.soundcloud.com/playlists/4');
    expect(winner?.unlinkedMatches).toEqual([
      { trackId: '101', playlistIndex: 2 },
      { trackId: '102', playlistIndex: 3 },
      { trackId: '103', playlistIndex: 5 },
    ]);

    // Single-track hit must never match.
    const singleHit = pickBestSharedSoundCloudPlaylist(
      [
        {
          kind: 'playlist',
          id: 9,
          is_album: false,
          sharing: 'public',
          embeddable_by: 'all',
          tracks: [{ id: 101 }, { id: 9999 }],
        },
      ],
      allIds,
      remaining,
    );
    expect(singleHit).toBeNull();
  });

  test('backfillSoundCloudPlaylistMeta links legacy album tracks in one album lookup and skips unrelated singles', async () => {
    const requestedUrls: string[] = [];
    const fetchImpl: typeof fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      requestedUrls.push(url);
      if (url.includes('/tracks/2277593843/albums')) {
        return new Response(
          JSON.stringify({
            collection: [
              {
                kind: 'playlist',
                id: 2201396537,
                is_album: true,
                sharing: 'public',
                embeddable_by: 'all',
                tracks: [
                  { id: 2277593873 },
                  { id: 2277593825 },
                  { id: 2277593843 },
                  { id: 2277593966 },
                ],
              },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      return new Response(JSON.stringify({ collection: [] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }) as unknown as typeof fetch;

    const embed = (id: string) =>
      `https://w.soundcloud.com/player/?url=${encodeURIComponent(`https://api.soundcloud.com/tracks/${id}`)}&show_media_metadata=false`;

    const updates = await backfillSoundCloudPlaylistMeta(
      [
        { id: 'a', provider: 'soundcloud', sourceId: 'https://api.soundcloud.com/tracks/2277593843', embedUrl: embed('2277593843') },
        { id: 'b', provider: 'soundcloud', sourceId: 'https://api.soundcloud.com/tracks/2277593966', embedUrl: embed('2277593966') },
        { id: 'c', provider: 'soundcloud', sourceId: 'https://api.soundcloud.com/tracks/999999999', embedUrl: embed('999999999') },
      ],
      { fetchImpl, clientId: 'testclientid1234567890' },
    );

    expect(updates).toEqual([
      { itemId: 'a', playlistId: 'https://api.soundcloud.com/playlists/2201396537', playlistIndex: 2 },
      { itemId: 'b', playlistId: 'https://api.soundcloud.com/playlists/2201396537', playlistIndex: 3 },
    ]);
    // Track 'b' was matched by track 'a's album lookup so it must NOT trigger a redundant lookup.
    expect(requestedUrls.some((u) => u.includes('/tracks/2277593966/'))).toBe(false);
  });

  test('backfillSoundCloudPlaylistMeta links a newly added single track to an existing room playlist via Phase 1', async () => {
    const fetchImpl: typeof fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/playlists/777777?')) {
        return new Response(
          JSON.stringify({
            kind: 'playlist',
            id: 777777,
            is_album: false,
            sharing: 'public',
            embeddable_by: 'all',
            tracks: [{ id: 1001 }, { id: 1002 }, { id: 1003 }],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      return new Response(JSON.stringify({ collection: [] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }) as unknown as typeof fetch;

    const embed = (id: string) =>
      `https://w.soundcloud.com/player/?url=${encodeURIComponent(`https://api.soundcloud.com/tracks/${id}`)}&show_media_metadata=false`;

    const updates = await backfillSoundCloudPlaylistMeta(
      [
        {
          id: 'existing-linked',
          provider: 'soundcloud',
          sourceId: 'https://api.soundcloud.com/tracks/1001',
          embedUrl: embed('1001'),
          playlistId: 'https://api.soundcloud.com/playlists/777777',
          playlistIndex: 0,
        },
        {
          id: 'new-single',
          provider: 'soundcloud',
          sourceId: 'https://api.soundcloud.com/tracks/1003',
          embedUrl: embed('1003'),
        },
      ],
      { fetchImpl, clientId: 'testclientid1234567890' },
    );

    expect(updates).toEqual([
      { itemId: 'new-single', playlistId: 'https://api.soundcloud.com/playlists/777777', playlistIndex: 2 },
    ]);
  });

  test('isSoundCloudTrackDrmOnly detects DRM-only tracks, allows non-DRM streams, and fails open on errors', async () => {
    const fetchImpl: typeof fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/tracks/111?')) {
        return new Response(
          JSON.stringify({
            media: {
              transcodings: [
                { url: 'https://api-v2.soundcloud.com/media/111/a', format: { protocol: 'ctr-encrypted-hls', mime_type: 'audio/mp4' } },
                { url: 'https://api-v2.soundcloud.com/media/111/b', format: { protocol: 'cbc-encrypted-hls', mime_type: 'audio/mp4' } },
              ],
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      if (url.includes('/tracks/222?')) {
        return new Response(
          JSON.stringify({
            media: {
              transcodings: [
                { url: 'https://api-v2.soundcloud.com/media/222/a', format: { protocol: 'hls', mime_type: 'audio/mp4; codecs="mp4a.40.2"' } },
              ],
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      return new Response('err', { status: 503 });
    }) as unknown as typeof fetch;

    expect(
      await isSoundCloudTrackDrmOnly('https://api.soundcloud.com/tracks/111', {
        fetchImpl,
        clientId: 'testclientid1234567890',
      }),
    ).toBe(true);
    expect(
      await isSoundCloudTrackDrmOnly('222', {
        fetchImpl,
        clientId: 'testclientid1234567890',
      }),
    ).toBe(false);
    expect(
      await isSoundCloudTrackDrmOnly('333', {
        fetchImpl,
        clientId: 'testclientid1234567890',
      }),
    ).toBe(false);
    expect(await isSoundCloudTrackDrmOnly('not-a-track', { fetchImpl, clientId: 'testclientid1234567890' })).toBe(false);
  });

  test('pickBestYouTubeMatch prefers close official audio, skips covers/dramas/duplicates, and searchYouTubeMatch parses InnerTube', async () => {
    const match = pickBestYouTubeMatch(
      [
        { videoId: 'drama000001', title: 'Unrelated 2h Drama Episode', author: 'ShortTV', durationText: '2:15:56', durationSec: 8156, live: false },
        { videoId: 'cover000002', title: 'PE TU VAS GUERIR (Nightcore Slowed Cover)', author: 'Random', durationText: '2:29', durationSec: 149, live: false },
        { videoId: 'Ty09755piSs', title: 'PE TU VAS GUÉRIR', author: 'Linton', durationText: '2:29', durationSec: 149, live: false },
      ],
      { title: 'PE TU VAS GUÉRIR', author: 'Linton', durationSec: 149 },
    );
    expect(match?.sourceId).toBe('Ty09755piSs');
    expect(match?.sourceUrl).toBe('https://www.youtube.com/watch?v=Ty09755piSs');

    // Excluding the only good match returns null instead of suggesting a drama or bad cover.
    const excluded = pickBestYouTubeMatch(
      [
        { videoId: 'drama000001', title: 'Unrelated 2h Drama Episode', author: 'ShortTV', durationText: '2:15:56', durationSec: 8156, live: false },
        { videoId: 'Ty09755piSs', title: 'PE TU VAS GUÉRIR', author: 'Linton', durationText: '2:29', durationSec: 149, live: false },
      ],
      { title: 'PE TU VAS GUÉRIR', author: 'Linton', durationSec: 149, excludeIds: new Set(['Ty09755piSs']) },
    );
    expect(excluded).toBeNull();

    // InnerTube search response parsing + fail-open on HTTP error.
    const okFetch: typeof fetch = (async () =>
      new Response(
        JSON.stringify({
          contents: {
            twoColumnSearchResultsRenderer: {
              primaryContents: {
                sectionListRenderer: {
                  contents: [
                    {
                      itemSectionRenderer: {
                        contents: [
                          {
                            videoRenderer: {
                              videoId: 'Ty09755piSs',
                              title: { runs: [{ text: 'PE TU VAS GUÉRIR' }] },
                              ownerText: { runs: [{ text: 'Linton' }] },
                              lengthText: { simpleText: '2:29' },
                            },
                          },
                        ],
                      },
                    },
                  ],
                },
              },
            },
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      )) as unknown as typeof fetch;

    const found = await searchYouTubeMatch({
      title: 'PE TU VAS GUÉRIR',
      author: 'Linton',
      durationSec: 149,
      fetchImpl: okFetch,
    });
    expect(found?.sourceId).toBe('Ty09755piSs');
    expect(found?.durationText).toBe('2:29');

    const failFetch: typeof fetch = (async () => new Response('err', { status: 500 })) as unknown as typeof fetch;
    expect(await searchYouTubeMatch({ title: 'PE TU VAS GUÉRIR', author: 'Linton', fetchImpl: failFetch })).toBeNull();
  });
});
