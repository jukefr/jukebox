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
  rankYouTubeAudioFormats,
  rankYouTubeVideoFormats,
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
});
