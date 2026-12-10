import { describe, expect, test } from 'bun:test';

import { fetchVideoMeta } from '../server/youtube.js';
import { fetchSoundCloudMeta } from '../server/soundcloud.js';
import { fetchSoundCloudApiMeta, fetchYouTubeInnerTubeMeta } from '../server/proxy.js';
import { reviveRoom } from '../server/rooms.js';

describe('non-embeddable YouTube metadata fallback', () => {
  test('accepts embed-disabled YouTube videos when oEmbed returns 401 and InnerTube reports OK', async () => {
    const calls: string[] = [];
    const fetchImpl: typeof fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      calls.push(url);
      if (url.includes('/oembed')) {
        return new Response('Unauthorized', { status: 401 });
      }
      return new Response(
        JSON.stringify({
          playabilityStatus: { status: 'OK', playableInEmbed: false },
          videoDetails: {
            title: 'Embed-Restricted Music Video',
            author: 'Record Label Official',
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }) as typeof fetch;

    const meta = await fetchVideoMeta('dQw4w9WgXcQ', { fetchImpl });
    expect(meta).toEqual({
      ok: true,
      title: 'Embed-Restricted Music Video',
      author: 'Record Label Official',
    });
    expect(calls.some((u) => u.includes('/oembed'))).toBe(true);
    expect(calls.some((u) => u.includes('/youtubei/v1/player'))).toBe(true);
  });

  test('rejects genuinely private or login-gated YouTube videos even after InnerTube fallback', async () => {
    const fetchImpl: typeof fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/oembed')) {
        return new Response('Unauthorized', { status: 401 });
      }
      return new Response(
        JSON.stringify({
          playabilityStatus: { status: 'LOGIN_REQUIRED', reason: 'This video is private.' },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }) as typeof fetch;

    const meta = await fetchVideoMeta('dQw4w9WgXcQ', { fetchImpl });
    expect(meta).toEqual({ ok: false, reason: 'unavailable' });
  });

  test('rejects 404 YouTube videos without calling InnerTube fallback', async () => {
    let fallbackCalled = false;
    const fetchImpl = (async () =>
      new Response('Not Found', { status: 404 })) as unknown as typeof fetch;

    const meta = await fetchVideoMeta('AAAAAAAAAAA', {
      fetchImpl,
      fallbackMeta: async () => {
        fallbackCalled = true;
        return { ok: true, title: 'Should not run', author: '', playableInEmbed: false };
      },
    });
    expect(meta).toEqual({ ok: false, reason: 'unavailable' });
    expect(fallbackCalled).toBe(false);
  });

  test('fetchYouTubeInnerTubeMeta rejects malformed video IDs', async () => {
    const meta = await fetchYouTubeInnerTubeMeta('bad-id');
    expect(meta).toEqual({ ok: false, reason: 'invalid' });
  });

  test('rejects non-embeddable YouTube live streams because neither proxy nor iframe can play them', async () => {
    const fetchImpl: typeof fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/oembed')) {
        return new Response('Unauthorized', { status: 401 });
      }
      return new Response(
        JSON.stringify({
          playabilityStatus: { status: 'OK', playableInEmbed: false },
          videoDetails: {
            videoId: 'dQw4w9WgXcQ',
            title: 'Live Broadcast',
            author: 'Broadcaster',
            isLive: true,
            lengthSeconds: '0',
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }) as typeof fetch;

    const meta = await fetchVideoMeta('dQw4w9WgXcQ', { fetchImpl });
    expect(meta).toEqual({ ok: false, reason: 'unavailable' });
  });

  test('ignores InnerTube metadata responses for a mismatched videoId', async () => {
    const fetchImpl = (async () =>
      new Response(
        JSON.stringify({
          playabilityStatus: { status: 'OK' },
          videoDetails: {
            videoId: 'ZZZZZZZZZZZ',
            title: 'Wrong Video',
            author: 'Nobody',
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      )) as unknown as typeof fetch;

    const meta = await fetchYouTubeInnerTubeMeta('dQw4w9WgXcQ', { fetchImpl });
    expect(meta).toEqual({ ok: false, reason: 'unavailable' });
  });

  test('falls back to yt-dlp metadata when InnerTube is LOGIN_REQUIRED on datacenter IPs', async () => {
    const fetchImpl = (async () =>
      new Response(
        JSON.stringify({
          playabilityStatus: { status: 'LOGIN_REQUIRED', reason: 'Sign in to confirm you are not a bot' },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      )) as unknown as typeof fetch;

    const meta = await fetchYouTubeInnerTubeMeta('-rE7NPST3lM', {
      fetchImpl,
      ytDlpFallback: async (id: string) => ({
        ok: true,
        title: `Track ${id}`,
        author: 'roseboy 666',
        playableInEmbed: false,
      }),
    });
    expect(meta).toEqual({
      ok: true,
      title: 'Track -rE7NPST3lM',
      author: 'roseboy 666',
      playableInEmbed: false,
    });
  });
});

describe('non-embeddable SoundCloud metadata fallback', () => {
  test('accepts embed-disabled SoundCloud tracks when oEmbed returns 403 and API v2 resolves a streamable track', async () => {
    const fetchImpl: typeof fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('soundcloud.com/oembed')) {
        return new Response('Forbidden', { status: 403 });
      }
      if (url.includes('api-v2.soundcloud.com/resolve')) {
        return new Response(
          JSON.stringify({
            kind: 'track',
            id: 987654321,
            title: 'No-Embed Club Edit',
            embeddable_by: 'none',
            policy: 'ALLOW',
            artwork_url: 'https://i1.sndcdn.com/artworks-abc-large.jpg',
            user: { username: 'DJ Proxy' },
            media: {
              transcodings: [
                {
                  url: 'https://api-v2.soundcloud.com/media/soundcloud:tracks:987654321/stream/progressive',
                  format: { protocol: 'progressive', mime_type: 'audio/mpeg' },
                },
              ],
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      return new Response('Not Found', { status: 404 });
    }) as typeof fetch;

    const meta = await fetchSoundCloudMeta(
      {
        provider: 'soundcloud',
        pageUrl: 'https://soundcloud.com/djproxy/no-embed-club-edit',
        playlist: false,
        short: false,
      },
      {
        fetchImpl,
        fallbackMeta: (url) => fetchSoundCloudApiMeta(url, { fetchImpl, clientId: 'testclientid1234567890' }),
      },
    );

    expect(meta).toEqual({
      ok: true,
      provider: 'soundcloud',
      sourceId: 'https://api.soundcloud.com/tracks/987654321',
      sourceUrl: 'https://soundcloud.com/djproxy/no-embed-club-edit',
      embedUrl: '',
      title: 'No-Embed Club Edit',
      author: 'DJ Proxy',
      thumbnail: 'https://i1.sndcdn.com/artworks-abc-t500x500.jpg',
    });
  });

  test('falls back to API v2 when oEmbed returns 200 without an iframe embed', async () => {
    const fetchImpl: typeof fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('soundcloud.com/oembed')) {
        return new Response(JSON.stringify({ title: 'No iframe here', html: '' }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(
        JSON.stringify({
          kind: 'track',
          id: 555123,
          title: 'Direct Stream Track',
          policy: 'ALLOW',
          user: { username: 'Artist' },
          media: {
            transcodings: [
              {
                url: 'https://api-v2.soundcloud.com/media/soundcloud:tracks:555123/stream/hls',
                format: { protocol: 'hls', mime_type: 'audio/mp4; codecs="mp4a.40.2"' },
              },
            ],
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }) as typeof fetch;

    const meta = await fetchSoundCloudMeta(
      {
        provider: 'soundcloud',
        pageUrl: 'https://soundcloud.com/artist/direct-stream-track',
        playlist: false,
        short: false,
      },
      {
        fetchImpl,
        fallbackMeta: (url) => fetchSoundCloudApiMeta(url, { fetchImpl, clientId: 'testclientid1234567890' }),
      },
    );

    expect(meta.ok).toBe(true);
    if (meta.ok) {
      expect(meta.sourceId).toBe('https://api.soundcloud.com/tracks/555123');
      expect(meta.embedUrl).toBe('');
    }
  });

  test('rejects blocked or non-streamable SoundCloud tracks in API v2 fallback', async () => {
    const blockedFetch = (async () =>
      new Response(
        JSON.stringify({
          kind: 'track',
          id: 111222,
          title: 'Blocked Track',
          policy: 'BLOCK',
          media: { transcodings: [] },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      )) as unknown as typeof fetch;

    const blocked = await fetchSoundCloudApiMeta('https://soundcloud.com/a/b', {
      fetchImpl: blockedFetch,
      clientId: 'testclientid1234567890',
    });
    expect(blocked.ok).toBe(false);
  });

  test('reviveRoom preserves non-embeddable SoundCloud items with empty embedUrl and rejects tampered embedUrl', () => {
    const revived = reviveRoom({
      code: 'ABC234',
      name: 'Test room',
      hostId: 'host-12345678',
      hostName: 'Host',
      nowPlaying: {
        id: 'item-1',
        provider: 'soundcloud',
        sourceId: 'https://api.soundcloud.com/tracks/987654321',
        sourceUrl: 'https://soundcloud.com/djproxy/no-embed-club-edit',
        embedUrl: '',
        thumbnail: 'https://i1.sndcdn.com/artworks-abc-large.jpg',
        title: 'No-Embed Club Edit',
        author: 'DJ Proxy',
        addedBy: 'host-12345678',
        addedByName: 'Host',
      },
      queue: [
        {
          id: 'item-bad',
          provider: 'soundcloud',
          sourceId: 'https://api.soundcloud.com/tracks/123',
          sourceUrl: 'https://soundcloud.com/djproxy/evil',
          embedUrl: 'https://evil.example/player/?url=https://api.soundcloud.com/tracks/123',
          title: 'Bad Embed',
        },
      ],
    });

    expect(revived).not.toBeNull();
    expect(revived?.nowPlaying?.sourceId).toBe('https://api.soundcloud.com/tracks/987654321');
    expect(revived?.nowPlaying?.embedUrl).toBe('');
    expect(revived?.queue).toHaveLength(0);
  });
});
