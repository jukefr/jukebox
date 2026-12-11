import { describe, expect, test } from 'bun:test';
import { spawn } from 'node:child_process';
import { rm } from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { io as ioClient } from 'socket.io-client';

import { fixtureYouTubeSearch } from '../server/fixtures.js';
import {
  clearSearchCache,
  extractSearchVideoCandidates,
  normalizeYtDlpSearch,
  searchYouTubeVideos,
} from '../server/youtube.js';

async function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      if (!addr || typeof addr === 'string') {
        srv.close(() => reject(new Error('Could not determine port')));
        return;
      }
      const { port } = addr;
      srv.close(() => resolve(port));
    });
  });
}

describe('YouTube search parsing and InnerTube client', () => {
  test('extractSearchVideoCandidates parses videos and live streams while skipping upcoming, members-only, and duplicates', () => {
    const payload = {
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
                          videoId: 'not-valid',
                          title: { runs: [{ text: 'Bad ID' }] },
                          lengthText: { simpleText: '1:00' },
                        },
                      },
                      {
                        videoRenderer: {
                          videoId: 'upcom000001',
                          title: { runs: [{ text: 'Upcoming Premiere' }] },
                          ownerText: { runs: [{ text: 'Artist' }] },
                          upcomingEventData: { startTime: '1999999999' },
                        },
                      },
                      {
                        videoRenderer: {
                          videoId: 'membr000001',
                          title: { runs: [{ text: 'Members Stream' }] },
                          ownerText: { runs: [{ text: 'Artist' }] },
                          lengthText: { simpleText: '12:00' },
                          badges: [
                            {
                              metadataBadgeRenderer: {
                                style: 'BADGE_STYLE_TYPE_MEMBERS_ONLY',
                                label: 'Members only',
                              },
                            },
                          ],
                        },
                      },
                      {
                        videoRenderer: {
                          videoId: 'K0HSD_i2DvA',
                          title: { runs: [{ text: 'Daft Punk - Around The World' }] },
                          ownerText: { runs: [{ text: 'Daft Punk' }] },
                          lengthText: { simpleText: '4:02' },
                        },
                      },
                      {
                        // Duplicate of previous videoId must be skipped.
                        videoRenderer: {
                          videoId: 'K0HSD_i2DvA',
                          title: { runs: [{ text: 'Duplicate entry' }] },
                          ownerText: { runs: [{ text: 'Daft Punk' }] },
                          lengthText: { simpleText: '4:02' },
                        },
                      },
                      {
                        videoRenderer: {
                          videoId: 'rFZHOHl-L8A',
                          title: { runs: [{ text: 'lofi hip hop radio' }] },
                          ownerText: { runs: [{ text: 'Lofi Girl' }] },
                          badges: [
                            {
                              metadataBadgeRenderer: {
                                style: 'BADGE_STYLE_TYPE_LIVE_NOW',
                                label: 'LIVE',
                              },
                            },
                          ],
                        },
                      },
                      {
                        videoRenderer: {
                          videoId: 'priv0000001',
                          title: { simpleText: '[Private video]' },
                        },
                      },
                      {
                        videoRenderer: {
                          videoId: 'upcom000002',
                          title: { runs: [{ text: 'Upcoming Overlay Premiere' }] },
                          ownerText: { runs: [{ text: 'Artist' }] },
                          thumbnailOverlays: [
                            {
                              thumbnailOverlayTimeStatusRenderer: {
                                style: 'UPCOMING',
                                text: { simpleText: 'UPCOMING' },
                              },
                            },
                          ],
                        },
                      },
                      {
                        videoRenderer: {
                          videoId: 'l2DSBJU3_Ok',
                          title: { runs: [{ text: '200 Hour Rain Sounds' }] },
                          ownerText: { runs: [{ text: 'Sleep Channel' }] },
                          lengthText: { simpleText: '200:00:00' },
                        },
                      },
                      {
                        videoRenderer: {
                          videoId: 'dwDns8x3Jb4',
                          title: { runs: [{ text: 'Around the World (Official Audio)' }] },
                          shortBylineText: { runs: [{ text: 'Daft Punk' }] },
                          lengthText: { simpleText: '7:10' },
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
    };

    const all = extractSearchVideoCandidates(payload, 8);
    expect(all).toEqual([
      {
        videoId: 'K0HSD_i2DvA',
        title: 'Daft Punk - Around The World',
        author: 'Daft Punk',
        durationText: '4:02',
        durationSec: 242,
        live: false,
      },
      {
        videoId: 'rFZHOHl-L8A',
        title: 'lofi hip hop radio',
        author: 'Lofi Girl',
        durationText: '',
        durationSec: 0,
        live: true,
      },
      {
        videoId: 'l2DSBJU3_Ok',
        title: '200 Hour Rain Sounds',
        author: 'Sleep Channel',
        durationText: '200:00:00',
        durationSec: 720000,
        live: false,
      },
      {
        videoId: 'dwDns8x3Jb4',
        title: 'Around the World (Official Audio)',
        author: 'Daft Punk',
        durationText: '7:10',
        durationSec: 430,
        live: false,
      },
    ]);

    expect(extractSearchVideoCandidates(payload, 2)).toHaveLength(2);
    expect(extractSearchVideoCandidates(null, 6)).toEqual([]);
  });

  test('searchYouTubeVideos handles results, empty lists, validation, and upstream failures', async () => {
    expect(await searchYouTubeVideos('   ')).toEqual({
      ok: false,
      error: 'Type something to search YouTube.',
    });

    let capturedBody = '';
    const okFetch: typeof fetch = (async (_url: RequestInfo | URL, init?: RequestInit) => {
      capturedBody = String(init?.body || '');
      return new Response(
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
                              videoId: 'K0HSD_i2DvA',
                              title: { runs: [{ text: 'Daft Punk - Around The World' }] },
                              ownerText: { runs: [{ text: 'Daft Punk' }] },
                              lengthText: { simpleText: '4:02' },
                            },
                          },
                          {
                            videoRenderer: {
                              videoId: 'rFZHOHl-L8A',
                              title: { runs: [{ text: 'lofi hip hop radio' }] },
                              ownerText: { runs: [{ text: 'Lofi Girl' }] },
                              badges: [
                                {
                                  metadataBadgeRenderer: {
                                    style: 'BADGE_STYLE_TYPE_LIVE_NOW',
                                    label: 'LIVE',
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
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }) as unknown as typeof fetch;

    const ok = await searchYouTubeVideos('  daft   punk ', { limit: 6, fetchImpl: okFetch });
    expect(ok).toEqual({
      ok: true,
      query: 'daft punk',
      results: [
        {
          provider: 'youtube',
          sourceId: 'K0HSD_i2DvA',
          sourceUrl: 'https://www.youtube.com/watch?v=K0HSD_i2DvA',
          title: 'Daft Punk - Around The World',
          author: 'Daft Punk',
          durationText: '4:02',
          live: false,
          thumbnail: 'https://i.ytimg.com/vi/K0HSD_i2DvA/mqdefault.jpg',
        },
        {
          provider: 'youtube',
          sourceId: 'rFZHOHl-L8A',
          sourceUrl: 'https://www.youtube.com/watch?v=rFZHOHl-L8A',
          title: 'lofi hip hop radio',
          author: 'Lofi Girl',
          durationText: '',
          live: true,
          thumbnail: 'https://i.ytimg.com/vi/rFZHOHl-L8A/mqdefault.jpg',
        },
      ],
    });
    expect(JSON.parse(capturedBody)).toMatchObject({
      query: 'daft punk',
      params: 'EgIQAQ%3D%3D',
    });

    const emptyFetch: typeof fetch = (async () =>
      new Response(
        JSON.stringify({
          contents: {
            twoColumnSearchResultsRenderer: {
              primaryContents: {
                sectionListRenderer: {
                  contents: [
                    {
                      itemSectionRenderer: {
                        contents: [{ backgroundPromoRenderer: {} }],
                      },
                    },
                  ],
                },
              },
            },
          },
        }),
        {
          status: 200,
          headers: { 'content-type': 'application/json' },
        },
      )) as unknown as typeof fetch;
    expect(await searchYouTubeVideos('no match query', { fetchImpl: emptyFetch })).toEqual({
      ok: true,
      query: 'no match query',
      results: [],
    });

    // Malformed/consent payload without twoColumnSearchResultsRenderer must NOT masquerade as ok empty results.
    const consentFetch: typeof fetch = (async () =>
      new Response(JSON.stringify({ contents: {} }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })) as unknown as typeof fetch;
    expect(await searchYouTubeVideos('daft punk', { fetchImpl: consentFetch })).toMatchObject({
      ok: false,
    });

    // When InnerTube fails (e.g. 429 on datacenter IP) or returns an error payload, yt-dlp fallback succeeds.
    const errorFetch: typeof fetch = (async () =>
      new Response('Rate limited', { status: 429 })) as unknown as typeof fetch;
    expect(await searchYouTubeVideos('daft punk', { fetchImpl: errorFetch })).toMatchObject({
      ok: false,
    });

    const fallbackResults = [
      {
        provider: 'youtube',
        sourceId: 'K0HSD_i2DvA',
        sourceUrl: 'https://www.youtube.com/watch?v=K0HSD_i2DvA',
        title: 'Daft Punk - Around The World',
        author: 'Daft Punk',
        durationText: '4:02',
        live: false,
        thumbnail: 'https://i.ytimg.com/vi/K0HSD_i2DvA/mqdefault.jpg',
      },
    ];
    expect(
      await searchYouTubeVideos('daft punk', {
        fetchImpl: errorFetch,
        ytDlpFallback: async () => ({ ok: true, results: fallbackResults }),
      }),
    ).toEqual({
      ok: true,
      query: 'daft punk',
      results: fallbackResults,
    });
    expect(
      await searchYouTubeVideos('daft punk', {
        fetchImpl: consentFetch,
        ytDlpFallback: async () => ({ ok: true, results: fallbackResults }),
      }),
    ).toEqual({
      ok: true,
      query: 'daft punk',
      results: fallbackResults,
    });

    const throwFetch: typeof fetch = (async () => {
      throw new Error('network down');
    }) as unknown as typeof fetch;
    expect(await searchYouTubeVideos('daft punk', { fetchImpl: throwFetch })).toMatchObject({
      ok: false,
    });
  });

  test('normalizeYtDlpSearch filters channels/upcoming/restricted items and formats durations and live streams', () => {
    expect(normalizeYtDlpSearch(null)).toBeNull();
    const normalized = normalizeYtDlpSearch(
      {
        entries: [
          { id: 'UCSJ4gkVC6NrvII8umztf0Ow', title: 'Lofi Girl', channel: 'Lofi Girl' }, // 24-char channel ID
          { id: 'upcom000001', title: 'Premiere', channel: 'Artist', live_status: 'is_upcoming' },
          { id: 'membr000001', title: 'Members Only', channel: 'Artist', availability: 'subscriber_only' },
          { id: 'rFZHOHl-L8A', title: 'lofi hip hop radio', channel: 'Lofi Girl', live_status: 'is_live' },
          { id: 'K0HSD_i2DvA', title: 'Around The World', uploader: 'Daft Punk', duration: 242 },
          { id: 'K0HSD_i2DvA', title: 'Duplicate', uploader: 'Daft Punk', duration: 242 },
          { id: 'l2DSBJU3_Ok', title: '200 Hour Rain', channel: 'Sleep', duration: 720000 },
        ],
      },
      6,
    );
    expect(normalized).toEqual([
      {
        provider: 'youtube',
        sourceId: 'rFZHOHl-L8A',
        sourceUrl: 'https://www.youtube.com/watch?v=rFZHOHl-L8A',
        title: 'lofi hip hop radio',
        author: 'Lofi Girl',
        durationText: '',
        live: true,
        thumbnail: 'https://i.ytimg.com/vi/rFZHOHl-L8A/mqdefault.jpg',
      },
      {
        provider: 'youtube',
        sourceId: 'K0HSD_i2DvA',
        sourceUrl: 'https://www.youtube.com/watch?v=K0HSD_i2DvA',
        title: 'Around The World',
        author: 'Daft Punk',
        durationText: '4:02',
        live: false,
        thumbnail: 'https://i.ytimg.com/vi/K0HSD_i2DvA/mqdefault.jpg',
      },
      {
        provider: 'youtube',
        sourceId: 'l2DSBJU3_Ok',
        sourceUrl: 'https://www.youtube.com/watch?v=l2DSBJU3_Ok',
        title: '200 Hour Rain',
        author: 'Sleep',
        durationText: '200:00:00',
        live: false,
        thumbnail: 'https://i.ytimg.com/vi/l2DSBJU3_Ok/mqdefault.jpg',
      },
    ]);
  });

  test('searchYouTubeVideos caches hits, deduplicates concurrent calls with caller query casing, and does not cache failures', async () => {
    clearSearchCache();
    let calls = 0;
    let releaseFetch: (() => void) | null = null;
    const gate = new Promise<void>((resolve) => {
      releaseFetch = resolve;
    });

    const slowFetch: typeof fetch = (async () => {
      calls += 1;
      await gate;
      return new Response(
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
                              videoId: 'K0HSD_i2DvA',
                              title: { runs: [{ text: 'Around The World' }] },
                              ownerText: { runs: [{ text: 'Daft Punk' }] },
                              lengthText: { simpleText: '4:02' },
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
      );
    }) as unknown as typeof fetch;

    const p1 = searchYouTubeVideos('Daft Punk', { fetchImpl: slowFetch, useCache: true });
    const p2 = searchYouTubeVideos('daft punk', { fetchImpl: slowFetch, useCache: true });
    releaseFetch!();
    const [r1, r2] = await Promise.all([p1, p2]);
    expect(calls).toBe(1);
    expect(r1.ok).toBe(true);
    expect(r2.ok).toBe(true);
    expect(r1.query).toBe('Daft Punk');
    expect(r2.query).toBe('daft punk');
    // Mutating one caller's returned array must not corrupt the cached entry.
    r1.results?.pop();

    const r3 = await searchYouTubeVideos('DAFT PUNK', { fetchImpl: slowFetch, useCache: true });
    expect(calls).toBe(1);
    expect(r3.query).toBe('DAFT PUNK');
    expect(r3.results).toHaveLength(1);

    // Failures must never be cached.
    let errCalls = 0;
    const flakyFetch: typeof fetch = (async () => {
      errCalls += 1;
      return new Response('err', { status: 503 });
    }) as unknown as typeof fetch;
    expect((await searchYouTubeVideos('flaky query', { fetchImpl: flakyFetch, useCache: true })).ok).toBe(false);
    expect((await searchYouTubeVideos('flaky query', { fetchImpl: flakyFetch, useCache: true })).ok).toBe(false);
    expect(errCalls).toBe(2);
    clearSearchCache();
  });

  test('fixtureYouTubeSearch returns deterministic tracks, live streams, empty sets, and error triggers', () => {
    expect(fixtureYouTubeSearch('')).toMatchObject({ ok: false });
    expect(fixtureYouTubeSearch('__search_error__')).toMatchObject({ ok: false });
    expect(fixtureYouTubeSearch('zzznomatch')).toEqual({ ok: true, query: 'zzznomatch', results: [] });

    const rick = fixtureYouTubeSearch('rick astley');
    expect(rick.ok).toBe(true);
    expect(rick.results).toHaveLength(1);
    expect(rick.results?.[0]).toMatchObject({
      provider: 'youtube',
      sourceId: 'dQw4w9WgXcQ',
      title: 'Never Gonna Give You Up',
      author: 'Rick Astley',
      durationText: '3:33',
      live: false,
    });

    const live = fixtureYouTubeSearch('developers live');
    expect(live.ok).toBe(true);
    expect(live.results?.[0]).toMatchObject({
      sourceId: 'M7lc1UVf-VE',
      live: true,
      durationText: '',
    });

    const jukebox = fixtureYouTubeSearch('jukebox', 3);
    expect(jukebox.ok).toBe(true);
    expect(jukebox.results).toHaveLength(3);
  });
});

describe('Room server search:youtube Socket.IO contract', () => {
  test('requires room membership, returns YouTube results, queues picked results, and enforces rate limit', async () => {
    const port = await getFreePort();
    const tmpFile = path.join(os.tmpdir(), `jukebox-search-int-${process.pid}-${Date.now()}.json`);
    const baseUrl = `http://127.0.0.1:${port}`;
    const proc = spawn(process.execPath, ['server/index.js'], {
      env: {
        ...process.env,
        ROOM_PORT: String(port),
        ROOMS_FILE: tmpFile,
        JUKEBOX_MEDIA_FIXTURES: '1',
      },
      stdio: 'ignore',
    });

    const sockets: Array<ReturnType<typeof ioClient>> = [];
    try {
      for (let i = 0; i < 50; i += 1) {
        try {
          const res = await fetch(`${baseUrl}/healthz`);
          if (res.ok) break;
        } catch {
          // Wait for startup.
        }
        await new Promise((r) => setTimeout(r, 100));
      }

      const created = await fetch(`${baseUrl}/api/rooms`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: 'Searcher', userId: 'searcher-01' }),
      });
      expect(created.status).toBe(201);
      const { code } = (await created.json()) as { code: string };

      const sock = ioClient(baseUrl, { transports: ['websocket'] });
      sockets.push(sock);
      await new Promise<void>((resolve, reject) => {
        sock.once('connect', resolve);
        sock.once('connect_error', reject);
      });
      const emitAck = (event: string, payload: unknown) =>
        new Promise<any>((resolve) => sock.emit(event, payload, resolve));

      // Unjoined sockets are rejected.
      const unjoined = await emitAck('search:youtube', { query: 'rick astley' });
      expect(unjoined.ok).toBe(false);

      // Join room.
      const joined = await emitAck('join', { code, userId: 'searcher-01', name: 'Searcher' });
      expect(joined.ok).toBe(true);

      // Empty query rejected.
      const empty = await emitAck('search:youtube', { query: '   ' });
      expect(empty.ok).toBe(false);

      // Matching query returns results that can be added directly with queue:add.
      const found = await emitAck('search:youtube', { query: 'rick astley' });
      expect(found.ok).toBe(true);
      expect(found.results).toHaveLength(1);
      expect(found.results[0].sourceId).toBe('dQw4w9WgXcQ');

      const added = await emitAck('queue:add', { url: found.results[0].sourceUrl });
      expect(added.ok).toBe(true);
      expect(added.item.sourceId).toBe('dQw4w9WgXcQ');

      // Error trigger returns ok: false cleanly.
      const errRes = await emitAck('search:youtube', { query: '__search_error__' });
      expect(errRes.ok).toBe(false);

      // Rate limit triggers after 20 searches in 10 seconds (2 already sent above: found + errRes).
      let limited = false;
      for (let i = 0; i < 20; i += 1) {
        const res = await emitAck('search:youtube', { query: 'jukebox' });
        if (!res.ok && /too many/i.test(String(res.error || ''))) {
          limited = true;
          break;
        }
      }
      expect(limited).toBe(true);
    } finally {
      for (const s of sockets) s.disconnect();
      proc.kill('SIGTERM');
      await new Promise((r) => setTimeout(r, 150));
      await rm(tmpFile, { force: true });
    }
  });
});
