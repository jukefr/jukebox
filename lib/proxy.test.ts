import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import http from 'node:http';
import { createRequire } from 'node:module';

import {
  allowedMediaHost,
  extractSoundCloudTrackId,
  makeSilentWav,
  mountMediaProxy,
  normalizeYtDlpFormats,
  parseByteRange,
  parseHlsManifest,
  pipeUpstreamResponse,
  probeStreamUrl,
  rankYouTubeAudioFormats,
  rankYouTubeVideoFormats,
  resolveYouTubeStreamUncached,
  safeArtworkUrl,
  selectYouTubeAudioFormat,
  selectYouTubeVideoFormat,
} from '../server/proxy.js';

const require = createRequire(import.meta.url);
const express = require('express') as () => http.RequestListener;

describe('media proxy helpers', () => {
  test('allowedMediaHost allows YouTube and SoundCloud CDNs and rejects everything else', () => {
    expect(allowedMediaHost('rr3---sn-abc.googlevideo.com')).toBe(true);
    expect(allowedMediaHost('googlevideo.com')).toBe(true);
    expect(allowedMediaHost('playback.media-streaming.soundcloud.cloud')).toBe(true);
    expect(allowedMediaHost('cf-media.sndcdn.com')).toBe(true);

    expect(allowedMediaHost('localhost')).toBe(false);
    expect(allowedMediaHost('127.0.0.1')).toBe(false);
    expect(allowedMediaHost('169.254.169.254')).toBe(false);
    expect(allowedMediaHost('googlevideo.com.evil.example')).toBe(false);
    expect(allowedMediaHost('evil.example')).toBe(false);
    expect(allowedMediaHost('')).toBe(false);
  });

  test('safeArtworkUrl enforces https and allowlisted artwork hosts only', () => {
    expect(safeArtworkUrl('https://i.ytimg.com/vi/aqz-KE-bpKQ/mqdefault.jpg')).toContain('i.ytimg.com');
    expect(safeArtworkUrl('https://i1.sndcdn.com/artworks-123-t500x500.jpg')).toContain('sndcdn.com');

    expect(safeArtworkUrl('http://i.ytimg.com/vi/aqz-KE-bpKQ/mqdefault.jpg')).toBe('');
    expect(safeArtworkUrl('https://user:pass@i.ytimg.com/vi/a/mqdefault.jpg')).toBe('');
    expect(safeArtworkUrl('https://i.ytimg.com:8443/vi/a/mqdefault.jpg')).toBe('');
    expect(safeArtworkUrl('https://127.0.0.1/secret.png')).toBe('');
    expect(safeArtworkUrl('https://evil.example/img.png')).toBe('');
  });

  test('extractSoundCloudTrackId extracts numeric track ids only', () => {
    expect(extractSoundCloudTrackId('https://api.soundcloud.com/tracks/293')).toBe('293');
    expect(extractSoundCloudTrackId('https://api.soundcloud.com/playlists/293')).toBeNull();
    expect(extractSoundCloudTrackId('https://evil.example/tracks/293')).toBeNull();
  });

  test('parseByteRange handles full, open-ended, suffix, and invalid ranges', () => {
    expect(parseByteRange('bytes=0-99', 1000)).toEqual({ invalid: false, start: 0, end: 99 });
    expect(parseByteRange('bytes=500-', 1000)).toEqual({ invalid: false, start: 500, end: 999 });
    expect(parseByteRange('bytes=-100', 1000)).toEqual({ invalid: false, start: 900, end: 999 });
    expect(parseByteRange('bytes=0-5000', 1000)).toEqual({ invalid: false, start: 0, end: 999 });

    expect(parseByteRange('bytes=1000-1050', 1000)).toEqual({ invalid: true });
    expect(parseByteRange('bytes=500-100', 1000)).toEqual({ invalid: true });
    expect(parseByteRange('bytes=-', 1000)).toEqual({ invalid: true });
    expect(parseByteRange('items=0-10', 1000)).toEqual({ invalid: true });
  });

  test('selectYouTubeAudioFormat prefers default-language itag 140 over dubs and webm', () => {
    const formats = [
      {
        itag: 251,
        mimeType: 'audio/webm; codecs="opus"',
        bitrate: 160000,
        url: 'https://rr1.googlevideo.com/videoplayback?id=251',
      },
      {
        itag: 140,
        mimeType: 'audio/mp4; codecs="mp4a.40.2"',
        bitrate: 130000,
        audioTrack: { audioIsDefault: false },
        url: 'https://rr1.googlevideo.com/videoplayback?id=dub',
      },
      {
        itag: 140,
        mimeType: 'audio/mp4; codecs="mp4a.40.2"',
        bitrate: 128000,
        audioTrack: { audioIsDefault: true },
        url: 'https://rr1.googlevideo.com/videoplayback?id=default',
      },
      {
        itag: 140,
        mimeType: 'audio/mp4; codecs="mp4a.40.2"',
        bitrate: 320000,
        url: 'https://evil.example/videoplayback',
      },
    ];
    const picked = selectYouTubeAudioFormat(formats);
    expect(picked?.url).toBe('https://rr1.googlevideo.com/videoplayback?id=default');
  });

  test('selectYouTubeVideoFormat prefers H.264 mp4 capped at 720p and skips non-avc1', () => {
    const formats = [
      {
        itag: 398,
        height: 720,
        mimeType: 'video/mp4; codecs="av01.0.05M.08"',
        url: 'https://rr1.googlevideo.com/av1',
      },
      {
        itag: 134,
        height: 360,
        mimeType: 'video/mp4; codecs="avc1.4D401E"',
        url: 'https://rr1.googlevideo.com/360',
      },
      {
        itag: 136,
        height: 720,
        mimeType: 'video/mp4; codecs="avc1.64001F"',
        url: 'https://rr1.googlevideo.com/720',
      },
    ];
    const picked = selectYouTubeVideoFormat(formats);
    expect(picked?.itag).toBe(136);
  });

  test('normalizeYtDlpFormats filters out HLS manifests, storyboards, and Dolby AC-3/EC-3 codecs', () => {
    const raw = [
      {
        format_id: 'sb0',
        protocol: 'mhtml',
        ext: 'mhtml',
        vcodec: 'none',
        acodec: 'none',
        url: 'https://i.ytimg.com/sb/abc',
      },
      {
        format_id: '234',
        protocol: 'm3u8_native',
        ext: 'mp4',
        vcodec: 'none',
        acodec: 'mp4a.40.2',
        url: 'https://manifest.googlevideo.com/api/manifest/hls_playlist/234',
      },
      {
        format_id: '380',
        protocol: 'https',
        ext: 'm4a',
        vcodec: 'none',
        acodec: 'ac-3',
        abr: 384,
        url: 'https://rr1.googlevideo.com/videoplayback?itag=380',
      },
      {
        format_id: '328',
        protocol: 'https',
        ext: 'm4a',
        vcodec: 'none',
        acodec: 'ec-3',
        abr: 384,
        url: 'https://rr1.googlevideo.com/videoplayback?itag=328',
      },
      {
        format_id: '140-drc',
        protocol: 'https',
        ext: 'm4a',
        vcodec: 'none',
        acodec: 'mp4a.40.2',
        abr: 129,
        language_preference: 0,
        url: 'https://rr1.googlevideo.com/videoplayback?itag=140',
      },
      {
        format_id: '139',
        protocol: 'https',
        ext: 'm4a',
        vcodec: 'none',
        acodec: 'mp4a.40.5',
        abr: 49,
        language_preference: 0,
        url: 'https://rr1.googlevideo.com/videoplayback?itag=139',
      },
      {
        format_id: '136',
        protocol: 'https',
        ext: 'mp4',
        vcodec: 'avc1.64001F',
        acodec: 'none',
        height: 720,
        url: 'https://rr1.googlevideo.com/videoplayback?itag=136',
      },
      {
        format_id: '18',
        protocol: 'https',
        ext: 'mp4',
        vcodec: 'avc1.42001E',
        acodec: 'mp4a.40.2',
        height: 360,
        url: 'https://rr1.googlevideo.com/videoplayback?itag=18',
      },
    ];

    const { adaptive, muxed } = normalizeYtDlpFormats(raw);
    const rankedAudio = rankYouTubeAudioFormats(adaptive);
    expect(rankedAudio.map((item) => item.itag)).toEqual([140, 139]);
    const rankedVideo = rankYouTubeVideoFormats(adaptive);
    expect(rankedVideo.map((item) => item.itag)).toEqual([136]);
    expect(muxed).toHaveLength(1);
    expect(muxed[0].itag).toBe(18);
  });

  test('parseHlsManifest parses init and segments and strips disallowed hosts', () => {
    const playlist = [
      '#EXTM3U',
      '#EXT-X-VERSION:7',
      '#EXT-X-TARGETDURATION:10',
      '#EXT-X-MAP:URI="https://playback.media-streaming.soundcloud.cloud/a/init.mp4"',
      '#EXTINF:9.5,',
      'https://playback.media-streaming.soundcloud.cloud/a/seg0.m4s',
      '#EXTINF:10.0,',
      'https://evil.example/ssrf.m4s',
      '#EXTINF:5.5,',
      'seg1.m4s',
      '#EXT-X-ENDLIST',
    ].join('\n');

    const manifest = parseHlsManifest(
      playlist,
      'https://playback.media-streaming.soundcloud.cloud/a/playlist.m3u8',
    );
    expect(manifest.initUrl).toBe('https://playback.media-streaming.soundcloud.cloud/a/init.mp4');
    expect(manifest.segments).toHaveLength(2);
    expect(manifest.segments[0]).toEqual({
      url: 'https://playback.media-streaming.soundcloud.cloud/a/seg0.m4s',
      start: 0,
      duration: 9.5,
    });
    expect(manifest.segments[1]).toEqual({
      url: 'https://playback.media-streaming.soundcloud.cloud/a/seg1.m4s',
      start: 9.5,
      duration: 5.5,
    });
    expect(manifest.totalDuration).toBeCloseTo(15.0, 5);
  });

  test('makeSilentWav generates a valid RIFF WAVE header', () => {
    const wav = makeSilentWav(1, 8000);
    expect(wav.subarray(0, 4).toString('ascii')).toBe('RIFF');
    expect(wav.subarray(8, 12).toString('ascii')).toBe('WAVE');
    expect(wav.length).toBe(44 + 16000);
  });
});

describe('media proxy HTTP endpoints (fixture mode)', () => {
  let server: http.Server;
  let baseUrl = '';
  const prevFixture = process.env.JUKEBOX_MEDIA_FIXTURES;

  beforeAll(async () => {
    process.env.JUKEBOX_MEDIA_FIXTURES = '1';
    const app = express();
    mountMediaProxy(app);
    server = http.createServer(app);
    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw new Error('no address');
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  afterAll(async () => {
    if (prevFixture === undefined) delete process.env.JUKEBOX_MEDIA_FIXTURES;
    else process.env.JUKEBOX_MEDIA_FIXTURES = prevFixture;
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  test('resolves and streams YouTube audio with full HTTP 206 byte-range support', async () => {
    const resolved = await fetch(`${baseUrl}/api/media/resolve?provider=youtube&id=aqz-KE-bpKQ`).then((r) =>
      r.json(),
    );
    expect(resolved.ok).toBe(true);
    expect(resolved.kind).toBe('progressive');
    expect(resolved.audioUrl).toContain('/api/media/stream');

    const head = await fetch(`${baseUrl}${resolved.audioUrl}`, { method: 'HEAD' });
    expect(head.status).toBe(200);
    expect(head.headers.get('accept-ranges')).toBe('bytes');
    const total = Number(head.headers.get('content-length'));
    expect(total).toBeGreaterThan(44);

    const partial = await fetch(`${baseUrl}${resolved.audioUrl}`, {
      headers: { range: 'bytes=0-43' },
    });
    expect(partial.status).toBe(206);
    expect(partial.headers.get('content-range')).toBe(`bytes 0-43/${total}`);
    const bytes = Buffer.from(await partial.arrayBuffer());
    expect(bytes.length).toBe(44);
    expect(bytes.subarray(0, 4).toString('ascii')).toBe('RIFF');

    const invalidRange = await fetch(`${baseUrl}${resolved.audioUrl}`, {
      headers: { range: 'bytes=99999999-' },
    });
    expect(invalidRange.status).toBe(416);
  });

  test('resolves and proxies SoundCloud HLS manifest, json, and segments', async () => {
    const resolved = await fetch(`${baseUrl}/api/media/resolve?provider=soundcloud&id=100002`).then((r) =>
      r.json(),
    );
    expect(resolved.ok).toBe(true);
    expect(resolved.kind).toBe('hls');
    expect(resolved.hlsUrl).toMatch(/^\/api\/media\/hls\/[a-f0-9]{24}\.m3u8$/);
    expect(resolved.manifestUrl).toMatch(/^\/api\/media\/hls\/[a-f0-9]{24}\.json$/);

    const m3u8 = await fetch(`${baseUrl}${resolved.hlsUrl}`);
    expect(m3u8.status).toBe(200);
    expect(m3u8.headers.get('content-type')).toContain('application/vnd.apple.mpegurl');
    const m3u8Text = await m3u8.text();
    expect(m3u8Text).toContain('#EXTM3U');
    expect(m3u8Text).toContain('/api/media/segment/');

    const json = await fetch(`${baseUrl}${resolved.manifestUrl}`).then((r) => r.json());
    expect(json.segments).toHaveLength(1);

    const seg = await fetch(`${baseUrl}${json.segments[0].url}`);
    expect(seg.status).toBe(200);
    const segBuf = Buffer.from(await seg.arrayBuffer());
    expect(segBuf.subarray(0, 4).toString('ascii')).toBe('RIFF');

    const segHead = await fetch(`${baseUrl}${json.segments[0].url}`, { method: 'HEAD' });
    expect(segHead.status).toBe(200);
    expect(segHead.headers.get('accept-ranges')).toBe('bytes');

    const segRange = await fetch(`${baseUrl}${json.segments[0].url}`, {
      headers: { range: 'bytes=0-15' },
    });
    expect(segRange.status).toBe(206);
    expect((await segRange.arrayBuffer()).byteLength).toBe(16);

    const initial = await fetch(`${baseUrl}/api/media/resolve?provider=youtube&id=aqz-KE-bpKQ`).then((r) =>
      r.json(),
    );
    await new Promise((resolve) => setTimeout(resolve, 15));
    const refreshed = await fetch(`${baseUrl}/api/media/resolve?provider=youtube&id=aqz-KE-bpKQ&refresh=1`).then((r) =>
      r.json(),
    );
    expect(refreshed.ok).toBe(true);
    expect(refreshed.audioUrl).not.toBe(initial.audioUrl);
  });

  test('pipeUpstreamResponse destroys truncated streams instead of ending cleanly', async () => {
    const srv = http.createServer(async (req, res) => {
      const expressLikeRes = Object.assign(res, {
        status(code: number) {
          res.statusCode = code;
          return res;
        },
      });
      const body = new ReadableStream({
        start(controller) {
          controller.enqueue(new Uint8Array(128));
          // Close stream early even though Content-Length declares 4096 bytes.
          controller.close();
        },
      });
      const upstream = new Response(body, {
        status: 200,
        headers: {
          'content-type': 'audio/mp4',
          'content-length': '4096',
        },
      });
      await pipeUpstreamResponse(req, expressLikeRes, upstream, new AbortController());
    });
    await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', () => resolve()));
    const addr = srv.address();
    if (!addr || typeof addr === 'string') throw new Error('no address');

    try {
      let failed = false;
      try {
        const resp = await fetch(`http://127.0.0.1:${addr.port}/truncated`);
        await resp.arrayBuffer();
      } catch {
        failed = true;
      }
      expect(failed).toBe(true);
    } finally {
      await new Promise<void>((resolve) => srv.close(() => resolve()));
    }
  });

  test('proxies allowlisted artwork with security headers and blocks SSRF/invalid parameters', async () => {
    const art = await fetch(
      `${baseUrl}/api/media/artwork?url=${encodeURIComponent('https://i.ytimg.com/vi/aqz-KE-bpKQ/mqdefault.jpg')}`,
    );
    expect(art.status).toBe(200);
    expect(art.headers.get('content-type')).toBe('image/png');
    expect(art.headers.get('x-content-type-options')).toBe('nosniff');
    expect(art.headers.get('content-security-policy')).toContain('sandbox');

    expect((await fetch(`${baseUrl}/api/media/artwork?url=${encodeURIComponent('http://127.0.0.1:3101/healthz')}`)).status).toBe(400);
    expect((await fetch(`${baseUrl}/api/media/artwork?url=${encodeURIComponent('https://evil.example/a.png')}`)).status).toBe(400);
    expect((await fetch(`${baseUrl}/api/media/resolve?provider=youtube&id=bad`)).status).toBe(400);
    expect((await fetch(`${baseUrl}/api/media/resolve?provider=soundcloud&id=notanumber`)).status).toBe(400);
    expect((await fetch(`${baseUrl}/api/media/resolve?provider=evil&id=12345678901`)).status).toBe(400);
    expect((await fetch(`${baseUrl}/api/media/hls/badtoken.m3u8`)).status).toBe(400);
    expect((await fetch(`${baseUrl}/api/media/hls/${'a'.repeat(24)}.m3u8`)).status).toBe(404);
    expect((await fetch(`${baseUrl}/api/media/segment/badtoken/0`)).status).toBe(400);
  });

  test('artwork proxy rejects image/svg+xml and oversized chunked responses in non-fixture mode', async () => {
    const prevFixtures = process.env.JUKEBOX_MEDIA_FIXTURES;
    const realFetch = globalThis.fetch;
    process.env.JUKEBOX_MEDIA_FIXTURES = '0';

    try {
      globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url === 'https://i.ytimg.com/vi/svgtest0001/mqdefault.jpg') {
          return new Response('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>', {
            status: 200,
            headers: { 'content-type': 'image/svg+xml; charset=utf-8' },
          });
        }
        if (url === 'https://i.ytimg.com/vi/bigtest0001/mqdefault.jpg') {
          // Chunked response without Content-Length exceeding MAX_ARTWORK_BYTES (2 MB).
          const chunk = new Uint8Array(512 * 1024);
          const stream = new ReadableStream({
            start(controller) {
              for (let i = 0; i < 6; i += 1) controller.enqueue(chunk);
              controller.close();
            },
          });
          return new Response(stream, {
            status: 200,
            headers: { 'content-type': 'image/jpeg' },
          });
        }
        return realFetch(input, init);
      }) as typeof fetch;

      const svgRes = await realFetch(
        `${baseUrl}/api/media/artwork?url=${encodeURIComponent('https://i.ytimg.com/vi/svgtest0001/mqdefault.jpg')}`,
      );
      expect(svgRes.status).toBe(415);

      const bigRes = await realFetch(
        `${baseUrl}/api/media/artwork?url=${encodeURIComponent('https://i.ytimg.com/vi/bigtest0001/mqdefault.jpg')}`,
      );
      expect(bigRes.status).toBe(413);

      // Redirect loop exceeding MAX_REDIRECT_HOPS must return 502 (not 404).
      globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.startsWith('https://i.ytimg.com/vi/looptest')) {
          return new Response('', {
            status: 302,
            headers: { location: 'https://i.ytimg.com/vi/looptest/mqdefault.jpg' },
          });
        }
        return realFetch(input, init);
      }) as typeof fetch;

      const loopRes = await realFetch(
        `${baseUrl}/api/media/artwork?url=${encodeURIComponent('https://i.ytimg.com/vi/looptest/mqdefault.jpg')}`,
      );
      expect(loopRes.status).toBe(502);
    } finally {
      globalThis.fetch = realFetch;
      if (prevFixtures === undefined) delete process.env.JUKEBOX_MEDIA_FIXTURES;
      else process.env.JUKEBOX_MEDIA_FIXTURES = prevFixtures;
    }
  });

  test('bypasses stale cache within 5s on refresh/403, retries 5xx streams, uses bytes=0- probes, and refreshes SC client_id on transcoding 401', async () => {
    const prevFixtures = process.env.JUKEBOX_MEDIA_FIXTURES;
    const realFetch = globalThis.fetch;
    process.env.JUKEBOX_MEDIA_FIXTURES = '0';

    try {
      const probeRanges: string[] = [];
      const ytResolveCounts = new Map<string, number>();
      let p4v1Stream403Hits = 0;
      let stream503Hits = 0;
      let scClientFetches = 0;
      let scTranscodingCalls = 0;
      const wavBytes = makeSilentWav(1, 8000);

      globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const headers = (init?.headers || {}) as Record<string, string>;

        if (url.startsWith('https://www.youtube.com/youtubei/v1/player')) {
          const parsedBody = JSON.parse(String(init?.body || '{}'));
          const vid = String(parsedBody.videoId || '');
          const clientName = parsedBody.context?.client?.clientName;
          const version = (ytResolveCounts.get(vid) || 0) + 1;
          ytResolveCounts.set(vid, version);
          if (vid === 'poTokenHttp') {
            // IOS returns a PO-token-blocked adaptive stream (206 on bytes=0-1, 403 on bytes=0-);
            // ANDROID returns a streamable adaptive stream that accepts bytes=0-.
            const audioUrl = clientName === 'IOS'
              ? 'https://rr1.googlevideo.com/audio-potoken-blocked'
              : 'https://rr1.googlevideo.com/audio-potoken-ok';
            return new Response(JSON.stringify({
              playabilityStatus: { status: 'OK' },
              videoDetails: { lengthSeconds: '120' },
              streamingData: {
                adaptiveFormats: [
                  {
                    itag: 140,
                    mimeType: 'audio/mp4; codecs="mp4a.40.2"',
                    bitrate: 128000,
                    url: audioUrl,
                  },
                ],
              },
            }), { status: 200, headers: { 'content-type': 'application/json' } });
          }
          if (vid === 'slowVidPrb1') {
            return new Response(JSON.stringify({
              playabilityStatus: { status: 'OK' },
              videoDetails: { lengthSeconds: '180' },
              streamingData: {
                adaptiveFormats: [
                  {
                    itag: 140,
                    mimeType: 'audio/mp4; codecs="mp4a.40.2"',
                    bitrate: 128000,
                    url: `https://rr1.googlevideo.com/audio-fast-v${version}`,
                  },
                  {
                    itag: 136,
                    height: 720,
                    mimeType: 'video/mp4; codecs="avc1.64001F"',
                    url: `https://rr1.googlevideo.com/video-slow-v${version}`,
                  },
                ],
              },
            }), { status: 200, headers: { 'content-type': 'application/json' } });
          }
          return new Response(JSON.stringify({
            playabilityStatus: { status: 'OK' },
            videoDetails: { lengthSeconds: '120' },
            streamingData: {
              adaptiveFormats: [
                {
                  itag: 140,
                  mimeType: 'audio/mp4; codecs="mp4a.40.2"',
                  bitrate: 128000,
                  url: `https://rr1.googlevideo.com/audio-${vid}-v${version}`,
                },
              ],
            },
          }), { status: 200, headers: { 'content-type': 'application/json' } });
        }

        if (url === 'https://rr1.googlevideo.com/audio-potoken-blocked') {
          probeRanges.push(headers.range || '');
          // Mimics real googlevideo.com PO-token behavior: tiny bounded ranges
          // (bytes=0-0, bytes=0-1) return 206, open-ended bytes=0- returns 403.
          if (headers.range === 'bytes=0-0' || headers.range === 'bytes=0-1') {
            return new Response(new Uint8Array([0, 1]), {
              status: 206,
              headers: { 'content-type': 'audio/mp4', 'content-range': 'bytes 0-1/5000' },
            });
          }
          return new Response('PO token required', { status: 403 });
        }

        if (url === 'https://rr1.googlevideo.com/audio-headPoTok01-v1') {
          probeRanges.push(`${init?.method || 'GET'}:${headers.range || ''}`);
          if (init?.method === 'HEAD') {
            return new Response('HEAD rejected', { status: 403 });
          }
          // Initial resolve probe succeeds, then URL becomes PO-token-blocked on HEAD fallback:
          // bytes=0-0 / bytes=0-1 still return 206, while bytes=0- returns 403.
          if ((ytResolveCounts.get('headPoTok01') || 0) === 1 && !probeRanges.includes('HEAD:')) {
            return new Response(new Uint8Array([0, 1]), {
              status: 206,
              headers: { 'content-type': 'audio/mp4', 'content-range': 'bytes 0-4999/5000' },
            });
          }
          if (headers.range === 'bytes=0-0' || headers.range === 'bytes=0-1') {
            return new Response(new Uint8Array([0]), {
              status: 206,
              headers: { 'content-type': 'audio/mp4', 'content-range': 'bytes 0-0/5000' },
            });
          }
          return new Response('PO token required', { status: 403 });
        }

        if (url === 'https://rr1.googlevideo.com/audio-headPoTok01-v2') {
          probeRanges.push(`${init?.method || 'GET'}:${headers.range || ''}`);
          if (init?.method === 'HEAD') {
            return new Response('HEAD rejected', { status: 403 });
          }
          return new Response(wavBytes, {
            status: 206,
            headers: {
              'content-type': 'audio/mp4',
              'content-length': String(wavBytes.length),
              'content-range': `bytes 0-${wavBytes.length - 1}/${wavBytes.length}`,
            },
          });
        }

        if (url === 'https://rr1.googlevideo.com/audio-potoken-ok') {
          probeRanges.push(headers.range || '');
          return new Response(wavBytes, {
            status: 206,
            headers: {
              'content-type': 'audio/mp4',
              'content-length': String(wavBytes.length),
              'content-range': `bytes 0-${wavBytes.length - 1}/${wavBytes.length}`,
            },
          });
        }

        if (url.startsWith('https://rr1.googlevideo.com/video-slow-')) {
          probeRanges.push(headers.range || '');
          // Simulate a very slow companion video probe (2500ms > audioOnly / budget).
          await new Promise((r) => setTimeout(r, 2500));
          return new Response(new Uint8Array([0, 1]), {
            status: 206,
            headers: { 'content-type': 'video/mp4', 'content-range': 'bytes 0-9999/10000' },
          });
        }

        if (url.startsWith('https://rr1.googlevideo.com/audio-fast-')) {
          probeRanges.push(headers.range || '');
          return new Response(new Uint8Array([0, 1]), {
            status: 206,
            headers: { 'content-type': 'audio/mp4', 'content-range': 'bytes 0-4999/5000' },
          });
        }

        if (url.startsWith('https://rr1.googlevideo.com/audio-p4refresh01-v1')) {
          if (headers.range === 'bytes=0-') {
            probeRanges.push(headers.range);
            return new Response(new Uint8Array([0, 1]), {
              status: 206,
              headers: { 'content-type': 'audio/mp4', 'content-range': 'bytes 0-4999/5000' },
            });
          }
          // Immediate 403 on actual stream within <5s of resolve!
          p4v1Stream403Hits += 1;
          return new Response('expired', { status: 403 });
        }

        if (url.startsWith('https://rr1.googlevideo.com/audio-p4refresh01-v2')) {
          if (headers.range === 'bytes=0-') {
            probeRanges.push(headers.range);
            return new Response(new Uint8Array([0, 1]), {
              status: 206,
              headers: { 'content-type': 'audio/mp4', 'content-range': `bytes 0-${wavBytes.length - 1}/${wavBytes.length}` },
            });
          }
          // First stream attempt returns 503; handleStream must retry once and succeed!
          stream503Hits += 1;
          if (stream503Hits === 1) {
            return new Response('temporary 503', { status: 503 });
          }
          return new Response(wavBytes, {
            status: 200,
            headers: { 'content-type': 'audio/wav', 'content-length': String(wavBytes.length) },
          });
        }

        if (url === 'https://soundcloud.com/') {
          scClientFetches += 1;
          return new Response(
            `<script src="https://a-v2.sndcdn.com/assets/app-${scClientFetches}.js"></script>`,
            { status: 200, headers: { 'content-type': 'text/html' } },
          );
        }

        if (url.startsWith('https://a-v2.sndcdn.com/assets/app-')) {
          const cid = `scClientIdFreshToken0000000000${scClientFetches}`;
          return new Response(`client_id:"${cid}"`, { status: 200 });
        }

        if (url.startsWith('https://api-v2.soundcloud.com/tracks/777888')) {
          return new Response(JSON.stringify({
            id: 777888,
            duration: 120_000,
            media: {
              transcodings: [
                {
                  url: 'https://api-v2.soundcloud.com/media/soundcloud:tracks:777888/stream/progressive',
                  format: { protocol: 'progressive', mime_type: 'audio/mpeg' },
                },
              ],
            },
          }), { status: 200, headers: { 'content-type': 'application/json' } });
        }

        if (url.startsWith('https://api-v2.soundcloud.com/media/soundcloud:tracks:777888/stream/progressive')) {
          scTranscodingCalls += 1;
          if (scTranscodingCalls === 1) {
            return new Response('unauthorized', { status: 401 });
          }
          return new Response(JSON.stringify({
            url: 'https://cf-media.sndcdn.com/track-777888.mp3',
          }), { status: 200, headers: { 'content-type': 'application/json' } });
        }

        return realFetch(input, init);
      }) as typeof fetch;

      // 1. P5 + bytes=0-: audioOnly=1 returns immediately without waiting 2.5s for slow video probe.
      const t0 = Date.now();
      const fastAudio = await realFetch(`${baseUrl}/api/media/resolve?provider=youtube&id=slowVidPrb1&audioOnly=1`).then((r) => r.json());
      const elapsed = Date.now() - t0;
      expect(fastAudio.ok).toBe(true);
      expect(fastAudio.audioUrl).toContain('slowVidPrb1');
      expect(elapsed).toBeLessThan(1000);
      expect(probeRanges).toContain('bytes=0-');
      expect(probeRanges).not.toContain('bytes=0-1');

      // 1b. PO-token-blocked IOS stream (206 on bytes=0-1, 403 on bytes=0-) is rejected during resolve
      //     so browser Range: bytes=0- stream succeeds instead of returning 502.
      const poResolved = await realFetch(`${baseUrl}/api/media/resolve?provider=youtube&id=poTokenHttp`).then((r) => r.json());
      expect(poResolved.ok).toBe(true);
      const poStream = await realFetch(`${baseUrl}${poResolved.audioUrl}`, {
        headers: { range: 'bytes=0-' },
      });
      expect(poStream.status).toBe(206);
      expect((await poStream.arrayBuffer()).byteLength).toBe(wavBytes.length);

      // 1c. HEAD fallback probe also uses Range: bytes=0- (not bytes=0-0) so a cached URL
      //     that becomes PO-token-blocked triggers cache refresh instead of returning stale 200.
      const headResolved = await realFetch(`${baseUrl}/api/media/resolve?provider=youtube&id=headPoTok01`).then((r) => r.json());
      expect(headResolved.ok).toBe(true);
      const headResp = await realFetch(`${baseUrl}${headResolved.audioUrl}`, { method: 'HEAD' });
      expect(headResp.status).toBe(200);
      expect(headResp.headers.get('content-length')).toBe(String(wavBytes.length));
      expect(ytResolveCounts.get('headPoTok01')).toBe(2);
      expect(probeRanges).not.toContain('GET:bytes=0-0');

      // 2. P4 + P14: initial resolve gets v1; immediate stream hits 403 -> bypasses <5s cache to v2 ->
      //    first v2 stream returns 503 -> handleStream retries once and returns 200!
      const resolved = await realFetch(`${baseUrl}/api/media/resolve?provider=youtube&id=p4refresh01`).then((r) => r.json());
      expect(resolved.ok).toBe(true);
      const streamRes = await realFetch(`${baseUrl}${resolved.audioUrl}`);
      expect(streamRes.status).toBe(200);
      const streamedBytes = Buffer.from(await streamRes.arrayBuffer());
      expect(streamedBytes.length).toBe(wavBytes.length);
      expect(p4v1Stream403Hits).toBe(1);
      expect(stream503Hits).toBe(2);

      // 3. SoundCloud transcoding 401 refreshes client_id and succeeds on retry.
      const scRes = await realFetch(`${baseUrl}/api/media/resolve?provider=soundcloud&id=777888`).then((r) => r.json());
      expect(scRes.ok).toBe(true);
      expect(scRes.kind).toBe('progressive');
      expect(scTranscodingCalls).toBe(2);
      expect(scClientFetches).toBeGreaterThanOrEqual(2);

      // 4. Visible caller resolving an audioOnly-cached YouTube track awaits the
      //    in-flight deferred video probe (within budget) and receives videoUrl.
      const deferredVid = await realFetch(`${baseUrl}/api/media/resolve?provider=youtube&id=slowVidPrb1`).then((r) => r.json());
      expect(deferredVid.ok).toBe(true);
      expect(deferredVid.audioUrl).toContain('slowVidPrb1');
      // After the 2500ms background probe completes, videoUrl is attached cleanly.
      await new Promise((r) => setTimeout(r, 1500));
      const withVideo = await realFetch(`${baseUrl}/api/media/resolve?provider=youtube&id=slowVidPrb1`).then((r) => r.json());
      expect(withVideo.ok).toBe(true);
      expect(withVideo.videoUrl).toContain('kind=video');
    } finally {
      globalThis.fetch = realFetch;
      if (prevFixtures === undefined) delete process.env.JUKEBOX_MEDIA_FIXTURES;
      else process.env.JUKEBOX_MEDIA_FIXTURES = prevFixtures;
    }
  });

  test('probeStreamUrl uses Range: bytes=0-, cancels body immediately, and rejects PO-token 403s so fallback to yt-dlp / muxed works', async () => {
    const prevFixtures = process.env.JUKEBOX_MEDIA_FIXTURES;
    const realFetch = globalThis.fetch;
    process.env.JUKEBOX_MEDIA_FIXTURES = '0';

    try {
      const seenRanges: string[] = [];
      let bodyCancelled = false;

      globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const headers = (init?.headers || {}) as Record<string, string>;

        if (url === 'https://rr1.googlevideo.com/po-token-adaptive') {
          seenRanges.push(headers.range || '');
          // Returns 206 on tiny bounded ranges like bytes=0-1, but 403 on bytes=0-.
          if (headers.range === 'bytes=0-1') {
            return new Response(new Uint8Array([0, 1]), {
              status: 206,
              headers: { 'content-type': 'audio/mp4', 'content-range': 'bytes 0-1/90000' },
            });
          }
          return new Response('Forbidden', { status: 403 });
        }

        if (url === 'https://rr1.googlevideo.com/working-muxed-18') {
          seenRanges.push(headers.range || '');
          const stream = new ReadableStream({
            start(controller) {
              controller.enqueue(new Uint8Array(64));
            },
            cancel() {
              bodyCancelled = true;
            },
          });
          return new Response(stream, {
            status: 206,
            headers: {
              'content-type': 'video/mp4',
              'content-range': 'bytes 0-123455/123456',
            },
          });
        }

        if (url.startsWith('https://www.youtube.com/youtubei/v1/player')) {
          return new Response(JSON.stringify({
            playabilityStatus: { status: 'OK' },
            videoDetails: { lengthSeconds: '210' },
            streamingData: {
              adaptiveFormats: [
                {
                  itag: 140,
                  mimeType: 'audio/mp4; codecs="mp4a.40.2"',
                  bitrate: 128000,
                  url: 'https://rr1.googlevideo.com/po-token-adaptive',
                },
              ],
              formats: [
                {
                  itag: 18,
                  mimeType: 'video/mp4; codecs="avc1.42001E, mp4a.40.2"',
                  bitrate: 500000,
                  url: 'https://rr1.googlevideo.com/working-muxed-18',
                },
              ],
            },
          }), { status: 200, headers: { 'content-type': 'application/json' } });
        }

        return realFetch(input, init);
      }) as typeof fetch;

      // 1. Direct probeStreamUrl checks: rejects PO-token 403 on bytes=0-, cancels body on 206.
      const blockedProbe = await probeStreamUrl('https://rr1.googlevideo.com/po-token-adaptive', 'TestUA');
      expect(blockedProbe.ok).toBe(false);
      expect(blockedProbe.status).toBe(403);

      const okProbe = await probeStreamUrl('https://rr1.googlevideo.com/working-muxed-18', 'TestUA');
      expect(okProbe.ok).toBe(true);
      expect(okProbe.status).toBe(206);
      expect(okProbe.contentLength).toBe(123456);
      expect(bodyCancelled).toBe(true);
      expect(seenRanges.every((r) => r === 'bytes=0-')).toBe(true);

      // 2. When InnerTube adaptive hits PO-token 403 on bytes=0-, resolveYouTubeStreamUncached
      //    falls back to yt-dlp adaptive audio when available.
      let ytDlpCalls = 0;
      const viaYtDlp = await resolveYouTubeStreamUncached('poTokenFb01', {
        ytDlpResolver: async () => {
          ytDlpCalls += 1;
          return {
            ok: true,
            provider: 'youtube',
            kind: 'progressive',
            audioStreamUrl: 'https://rr2.googlevideo.com/ytdlp-adaptive-140',
            videoStreamUrl: 'https://rr2.googlevideo.com/ytdlp-video-136',
            mimeType: 'audio/mp4; codecs="mp4a.40.2"',
            videoMimeType: 'video/mp4; codecs="avc1.64001F"',
            audioBitrate: 128000,
            audioContentLength: 4000000,
            videoContentLength: 9000000,
            userAgent: 'TestUA',
            videoUserAgent: 'TestUA',
            duration: 210,
          };
        },
      });
      expect(ytDlpCalls).toBe(1);
      expect(viaYtDlp.ok).toBe(true);
      expect(viaYtDlp.audioStreamUrl).toBe('https://rr2.googlevideo.com/ytdlp-adaptive-140');

      // 3. When yt-dlp is unavailable, resolveYouTubeStreamUncached falls back to verified muxed itag 18.
      const viaMuxed = await resolveYouTubeStreamUncached('poTokenFb02', {
        ytDlpResolver: async () => null,
      });
      expect(viaMuxed.ok).toBe(true);
      expect(viaMuxed.muxed).toBe(true);
      expect(viaMuxed.audioStreamUrl).toBe('https://rr1.googlevideo.com/working-muxed-18');
    } finally {
      globalThis.fetch = realFetch;
      if (prevFixtures === undefined) delete process.env.JUKEBOX_MEDIA_FIXTURES;
      else process.env.JUKEBOX_MEDIA_FIXTURES = prevFixtures;
    }
  });

  test('pipeUpstreamResponse destroys stalled streams after idleTimeoutMs', async () => {
    const srv = http.createServer(async (req, res) => {
      const expressLikeRes = Object.assign(res, {
        status(code: number) {
          res.statusCode = code;
          return res;
        },
      });
      const body = new ReadableStream({
        start(controller) {
          controller.enqueue(new Uint8Array(64));
          // Stall forever without closing.
        },
      });
      const upstream = new Response(body, {
        status: 200,
        headers: {
          'content-type': 'audio/mp4',
          'content-length': '4096',
        },
      });
      await pipeUpstreamResponse(req, expressLikeRes, upstream, new AbortController(), { idleTimeoutMs: 60 });
    });
    await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', () => resolve()));
    const addr = srv.address();
    if (!addr || typeof addr === 'string') throw new Error('no address');

    try {
      let failed = false;
      try {
        const resp = await fetch(`http://127.0.0.1:${addr.port}/stalled`);
        await resp.arrayBuffer();
      } catch {
        failed = true;
      }
      expect(failed).toBe(true);
    } finally {
      await new Promise<void>((resolve) => srv.close(() => resolve()));
    }
  });

  test('pipeUpstreamResponse does NOT abort healthy streams during client backpressure longer than idleTimeoutMs', async () => {
    const { EventEmitter } = await import('node:events');
    const chunks = [new Uint8Array(1024).fill(1), new Uint8Array(1024).fill(2), new Uint8Array(1024).fill(3)];
    let chunkIdx = 0;
    const body = new ReadableStream({
      pull(controller) {
        if (chunkIdx < chunks.length) {
          controller.enqueue(chunks[chunkIdx++]);
        } else {
          controller.close();
        }
      },
    });
    const upstream = new Response(body, {
      status: 200,
      headers: {
        'content-type': 'audio/mp4',
        'content-length': String(3072),
      },
    });

    const received: Buffer[] = [];
    let destroyed = false;
    let ended = false;
    let firstWrite = true;
    const emitter = new EventEmitter();
    const fakeRes = Object.assign(emitter, {
      statusCode: 200,
      destroyed: false,
      writableEnded: false,
      status(code: number) {
        this.statusCode = code;
        return this;
      },
      setHeader() {},
      write(chunk: Buffer | Uint8Array) {
        received.push(Buffer.from(chunk));
        if (firstWrite) {
          firstWrite = false;
          // Simulate browser pausing socket reads for 150ms (> 50ms idleTimeoutMs).
          setTimeout(() => emitter.emit('drain'), 150);
          return false;
        }
        return true;
      },
      end() {
        ended = true;
        this.writableEnded = true;
        emitter.emit('close');
      },
      destroy() {
        destroyed = true;
        this.destroyed = true;
        emitter.emit('close');
      },
    });

    const controller = new AbortController();
    await pipeUpstreamResponse({ method: 'GET' } as any, fakeRes as any, upstream, controller, { idleTimeoutMs: 50 });
    await new Promise((r) => setTimeout(r, 260));

    expect(destroyed).toBe(false);
    expect(controller.signal.aborted).toBe(false);
    expect(ended).toBe(true);
    expect(Buffer.concat(received).length).toBe(3072);
  });
});
