import { describe, expect, test } from 'bun:test';

import { chooseHlsPlaybackStrategy, createHlsAudioLoader, resolveMseMime } from '../public/js/hls-audio.js';

type Range = [number, number];

function makeTimeRanges(ranges: Range[]) {
  return {
    get length() {
      return ranges.length;
    },
    start(index: number) {
      return ranges[index][0];
    },
    end(index: number) {
      return ranges[index][1];
    },
  };
}

function mergeRanges(ranges: Range[], next: Range): Range[] {
  const all = [...ranges, next].sort((a, b) => a[0] - b[0]);
  const merged: Range[] = [];
  for (const r of all) {
    const last = merged[merged.length - 1];
    if (last && r[0] <= last[1] + 0.05) {
      last[1] = Math.max(last[1], r[1]);
    } else {
      merged.push([r[0], r[1]]);
    }
  }
  return merged;
}

function subtractRange(ranges: Range[], start: number, end: number): Range[] {
  const out: Range[] = [];
  for (const [rs, re] of ranges) {
    if (re <= start || rs >= end) {
      out.push([rs, re]);
    } else {
      if (rs < start) out.push([rs, start]);
      if (re > end) out.push([end, re]);
    }
  }
  return out;
}

function makeFakeEnv({
  quotaFailAfterAppends = Infinity,
  persistQuotaAfterEvict = false,
  segmentRangeForBuffer = (buf: ArrayBuffer): Range | null => {
    const view = new Float64Array(buf);
    return view.length >= 2 ? [view[0], view[1]] : null;
  },
}: {
  quotaFailAfterAppends?: number;
  persistQuotaAfterEvict?: boolean;
  segmentRangeForBuffer?: (buf: ArrayBuffer) => Range | null;
} = {}) {
  const audioListeners = new Map<string, Set<() => void>>();
  const audio = {
    currentTime: 0,
    src: '',
    addEventListener(event: string, fn: () => void) {
      let set = audioListeners.get(event);
      if (!set) {
        set = new Set();
        audioListeners.set(event, set);
      }
      set.add(fn);
    },
    removeEventListener(event: string, fn: () => void) {
      audioListeners.get(event)?.delete(fn);
    },
    dispatch(event: string) {
      for (const fn of [...(audioListeners.get(event) || [])]) fn();
    },
  };

  let ranges: Range[] = [];
  let appendCount = 0;
  let endOfStreamCalls = 0;
  const removedCalls: Range[] = [];
  let quotaBlocked = false;

  const sbListeners = new Map<string, Set<() => void>>();
  const sourceBuffer = {
    mode: 'segments',
    timestampOffset: 0,
    updating: false,
    get buffered() {
      return makeTimeRanges(ranges);
    },
    setRanges(next: Range[]) {
      ranges = next;
    },
    addEventListener(event: string, fn: () => void) {
      let set = sbListeners.get(event);
      if (!set) {
        set = new Set();
        sbListeners.set(event, set);
      }
      set.add(fn);
    },
    appendBuffer(buf: ArrayBuffer) {
      if (quotaBlocked || appendCount >= quotaFailAfterAppends) {
        quotaBlocked = true;
        throw new DOMException('Quota exceeded', 'QuotaExceededError');
      }
      appendCount += 1;
      const segRange = segmentRangeForBuffer(buf);
      if (segRange) {
        ranges = mergeRanges(ranges, segRange);
      }
    },
    remove(start: number, end: number) {
      removedCalls.push([start, end]);
      ranges = subtractRange(ranges, start, end);
      if (!persistQuotaAfterEvict) {
        quotaBlocked = false;
      }
    },
  };

  class FakeMediaSource {
    readyState = 'open';
    duration = 0;
    listeners = new Map<string, Set<() => void>>();

    static isTypeSupported(mime: string) {
      return mime.includes('audio/mp4') || mime.includes('audio/mpeg');
    }

    addEventListener(event: string, fn: () => void) {
      let set = this.listeners.get(event);
      if (!set) {
        set = new Set();
        this.listeners.set(event, set);
      }
      set.add(fn);
      if (event === 'sourceopen') {
        queueMicrotask(() => {
          for (const cb of [...(this.listeners.get('sourceopen') || [])]) cb();
        });
      }
    }

    addSourceBuffer() {
      return sourceBuffer;
    }

    endOfStream() {
      endOfStreamCalls += 1;
      this.readyState = 'ended';
    }
  }

  return {
    audio,
    sourceBuffer,
    FakeMediaSource,
    getEndOfStreamCalls: () => endOfStreamCalls,
    getRemovedCalls: () => removedCalls,
    getAppendCount: () => appendCount,
    clearQuotaBlock: () => {
      quotaBlocked = false;
      quotaFailAfterAppends = Infinity;
    },
  };
}

function makeSegmentBytes(start: number, end: number) {
  const buf = new ArrayBuffer(16);
  const view = new Float64Array(buf);
  view[0] = start;
  view[1] = end;
  return buf;
}

async function withMockBrowserGlobals(
  FakeMediaSource: unknown,
  fetchImpl: typeof fetch,
  run: () => Promise<void>,
) {
  const g = globalThis as Record<string, unknown>;
  const prevWindow = g.window;
  const prevDocument = g.document;
  const prevFetch = globalThis.fetch;
  const prevCreateObjectURL = URL.createObjectURL;
  const prevRevokeObjectURL = URL.revokeObjectURL;

  g.window = { MediaSource: FakeMediaSource };
  g.document = { hidden: true };
  globalThis.fetch = fetchImpl;
  URL.createObjectURL = () => 'blob:hls-test';
  URL.revokeObjectURL = () => {};

  try {
    await run();
  } finally {
    if (prevWindow === undefined) delete g.window;
    else g.window = prevWindow;
    if (prevDocument === undefined) delete g.document;
    else g.document = prevDocument;
    globalThis.fetch = prevFetch;
    URL.createObjectURL = prevCreateObjectURL;
    URL.revokeObjectURL = prevRevokeObjectURL;
  }
}

describe('HLS MSE audio loader hardening (P8 + P9)', () => {
  test('pauses lookahead gracefully on QuotaExceededError after currentTime > 26s and resumes on timeupdate', async () => {
    const manifest = {
      mimeType: 'audio/mp4; codecs="mp4a.40.2"',
      duration: 120,
      initUrl: null,
      segments: Array.from({ length: 12 }, (_, i) => ({
        url: `/seg/${i}`,
        start: i * 10,
        duration: 10,
      })),
    };
    const env = makeFakeEnv({
      quotaFailAfterAppends: 8,
      persistQuotaAfterEvict: true,
    });
    env.audio.currentTime = 45;

    const errors: unknown[] = [];
    const fetchedUrls: string[] = [];

    await withMockBrowserGlobals(
      env.FakeMediaSource,
      (async (input: RequestInfo | URL) => {
        const url = String(input);
        fetchedUrls.push(url);
        const idx = Number(url.split('/').pop());
        return new Response(makeSegmentBytes(idx * 10, (idx + 1) * 10), { status: 200 });
      }) as typeof fetch,
      async () => {
        const loader = createHlsAudioLoader(env.audio as unknown as HTMLAudioElement, '/manifest.json', {
          startTime: 0,
          prefetchedManifest: manifest,
          onError: (err) => errors.push(err),
          retryDelays: [5],
        });
        try {
          await new Promise((r) => setTimeout(r, 40));
          // Must NOT crash MSE even though eviction still hit QuotaExceededError at currentTime=45 (>26s).
          expect(errors).toEqual([]);
          expect(env.getRemovedCalls().length).toBeGreaterThanOrEqual(1);
          expect(env.getAppendCount()).toBe(8);

          // Once buffer frees up, timeupdate resumes pumping and seals endOfStream.
          env.clearQuotaBlock();
          env.audio.currentTime = 75;
          env.audio.dispatch('timeupdate');
          await new Promise((r) => setTimeout(r, 40));
          expect(errors).toEqual([]);
          expect(env.getEndOfStreamCalls()).toBe(1);
        } finally {
          loader.destroy();
        }
      },
    );
  });

  test('reconciles straddling/auto-evicted segments and blocks premature endOfStream when buffered has a hole', async () => {
    const manifest = {
      mimeType: 'audio/mp4; codecs="mp4a.40.2"',
      duration: 40,
      initUrl: null,
      segments: [
        { url: '/seg/0', start: 0, duration: 10 },
        { url: '/seg/1', start: 10, duration: 10 },
        { url: '/seg/2', start: 20, duration: 10 },
        { url: '/seg/3', start: 30, duration: 10 },
      ],
    };
    const env = makeFakeEnv();
    const fetchedIndices: number[] = [];

    await withMockBrowserGlobals(
      env.FakeMediaSource,
      (async (input: RequestInfo | URL) => {
        const idx = Number(String(input).split('/').pop());
        fetchedIndices.push(idx);
        return new Response(makeSegmentBytes(idx * 10, (idx + 1) * 10), { status: 200 });
      }) as typeof fetch,
      async () => {
        const loader = createHlsAudioLoader(env.audio as unknown as HTMLAudioElement, '/manifest.json', {
          startTime: 0,
          prefetchedManifest: manifest,
          retryDelays: [5],
        });
        try {
          await new Promise((r) => setTimeout(r, 30));
          expect(fetchedIndices).toEqual([0, 1, 2, 3]);
          expect(env.getEndOfStreamCalls()).toBe(1);

          // Simulate browser MSE GC auto-evicting segment 1 while segment 0 and 2..3 remain.
          env.sourceBuffer.setRanges([[0, 10], [20, 40]]);
          fetchedIndices.length = 0;

          // Seeking into the evicted segment 1 must re-fetch it (was previously stuck in `loaded`).
          env.audio.currentTime = 15;
          env.audio.dispatch('seeking');
          await new Promise((r) => setTimeout(r, 30));
          expect(fetchedIndices).toContain(1);
        } finally {
          loader.destroy();
        }
      },
    );
  });

  test('does not abort its own in-flight initial segment fetch when loadedmetadata seeks to startTime', async () => {
    const manifest = {
      mimeType: 'audio/mp4; codecs="mp4a.40.2"',
      duration: 60,
      initUrl: '/init.mp4',
      segments: Array.from({ length: 6 }, (_, i) => ({
        url: `/seg/${i}`,
        start: i * 10,
        duration: 10,
      })),
    };
    const env = makeFakeEnv();
    let seg3Aborts = 0;
    let seg3Fetches = 0;

    await withMockBrowserGlobals(
      env.FakeMediaSource,
      (async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url === '/init.mp4') {
          return new Response(new ArrayBuffer(0), { status: 200 });
        }
        const idx = Number(url.split('/').pop());
        if (idx === 3) {
          seg3Fetches += 1;
          await new Promise<void>((resolve, reject) => {
            const t = setTimeout(resolve, 35);
            init?.signal?.addEventListener('abort', () => {
              clearTimeout(t);
              seg3Aborts += 1;
              reject(new DOMException('Aborted', 'AbortError'));
            }, { once: true });
          });
        }
        return new Response(makeSegmentBytes(idx * 10, (idx + 1) * 10), { status: 200 });
      }) as typeof fetch,
      async () => {
        const loader = createHlsAudioLoader(env.audio as unknown as HTMLAudioElement, '/manifest.json', {
          startTime: 35,
          prefetchedManifest: manifest,
          retryDelays: [5],
        });
        try {
          // Wait until init appended and seg 3 is actively in-flight, then trigger the
          // loadedmetadata seek to startTime=35 that room.js performs on mid-track start.
          await new Promise((r) => setTimeout(r, 12));
          env.audio.currentTime = 35;
          env.audio.dispatch('seeking');
          await new Promise((r) => setTimeout(r, 70));

          expect(seg3Aborts).toBe(0);
          expect(seg3Fetches).toBe(1);
        } finally {
          loader.destroy();
        }
      },
    );
  });

  test('retries manifest and segment fetches on timeout and 503 instead of failing immediately', async () => {
    const manifest = {
      mimeType: 'audio/mp4; codecs="mp4a.40.2"',
      duration: 10,
      initUrl: null,
      segments: [{ url: '/seg/0', start: 0, duration: 10 }],
    };
    const env = makeFakeEnv();
    let manifestAttempts = 0;
    let segAttempts = 0;
    let readyDuration = 0;
    const errors: unknown[] = [];

    await withMockBrowserGlobals(
      env.FakeMediaSource,
      (async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url === '/manifest.json') {
          manifestAttempts += 1;
          if (manifestAttempts === 1) {
            return new Response('busy', { status: 503 });
          }
          return new Response(JSON.stringify(manifest), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          });
        }
        segAttempts += 1;
        if (segAttempts === 1) {
          // Hang until attempt timeout aborts this fetch.
          await new Promise<void>((_, reject) => {
            init?.signal?.addEventListener('abort', () => {
              reject(new DOMException('Aborted', 'AbortError'));
            }, { once: true });
          });
        }
        return new Response(makeSegmentBytes(0, 10), { status: 200 });
      }) as typeof fetch,
      async () => {
        const loader = createHlsAudioLoader(env.audio as unknown as HTMLAudioElement, '/manifest.json', {
          onReady: (dur) => {
            readyDuration = dur;
          },
          onError: (err) => errors.push(err),
          manifestTimeoutMs: 40,
          segmentTimeoutMs: 30,
          retryDelays: [10, 10],
        });
        try {
          await new Promise((r) => setTimeout(r, 140));
          expect(errors).toEqual([]);
          expect(manifestAttempts).toBe(2);
          expect(segAttempts).toBe(2);
          expect(readyDuration).toBe(10);
        } finally {
          loader.destroy();
        }
      },
    );
  });

  test('aborts earlier segment fetch and jumps immediately on forward seek far ahead', async () => {
    const manifest = {
      mimeType: 'audio/mp4; codecs="mp4a.40.2"',
      duration: 600,
      initUrl: null,
      segments: Array.from({ length: 60 }, (_, i) => ({
        url: `/seg/${i}`,
        start: i * 10,
        duration: 10,
      })),
    };
    const env = makeFakeEnv();
    const fetchedIndices: number[] = [];
    let seg1Aborted = false;

    await withMockBrowserGlobals(
      env.FakeMediaSource,
      (async (input: RequestInfo | URL, init?: RequestInit) => {
        const idx = Number(String(input).split('/').pop());
        fetchedIndices.push(idx);
        if (idx === 1) {
          await new Promise<void>((resolve, reject) => {
            const t = setTimeout(resolve, 200);
            init?.signal?.addEventListener('abort', () => {
              clearTimeout(t);
              seg1Aborted = true;
              reject(new DOMException('Aborted', 'AbortError'));
            }, { once: true });
          });
        }
        return new Response(makeSegmentBytes(idx * 10, (idx + 1) * 10), { status: 200 });
      }) as typeof fetch,
      async () => {
        const loader = createHlsAudioLoader(env.audio as unknown as HTMLAudioElement, '/manifest.json', {
          startTime: 0,
          prefetchedManifest: manifest,
          retryDelays: [5],
        });
        try {
          // Wait until seg 1 is actively in-flight, then seek forward to 555s (seg 55)!
          await new Promise((r) => setTimeout(r, 20));
          env.audio.currentTime = 555;
          env.audio.dispatch('seeking');
          await new Promise((r) => setTimeout(r, 50));

          expect(seg1Aborted).toBe(true);
          expect(fetchedIndices).toContain(55);
        } finally {
          loader.destroy();
        }
      },
    );
  });

  test('does not abort init/initial pump when seeking fires synchronously during init appendBuffer, and fetches short tail segments', async () => {
    const manifest = {
      mimeType: 'audio/mp4; codecs="mp4a.40.2"',
      duration: 20.3,
      initUrl: '/init.mp4',
      segments: [
        { url: '/seg/0', start: 0, duration: 10 },
        { url: '/seg/1', start: 10, duration: 10 },
        { url: '/seg/2', start: 20, duration: 0.3 },
      ],
    };
    const env = makeFakeEnv();
    const fetched: string[] = [];
    let initSeekTriggered = false;
    const origAppend = env.sourceBuffer.appendBuffer.bind(env.sourceBuffer);
    env.sourceBuffer.appendBuffer = (buf: ArrayBuffer) => {
      origAppend(buf);
      if (buf.byteLength === 0 && !initSeekTriggered) {
        initSeekTriggered = true;
        // Fire loadedmetadata-style seek synchronously during appendData(initData).
        env.audio.currentTime = 15;
        env.audio.dispatch('seeking');
      }
    };

    await withMockBrowserGlobals(
      env.FakeMediaSource,
      (async (input: RequestInfo | URL) => {
        const url = String(input);
        fetched.push(url);
        if (url === '/init.mp4') return new Response(new ArrayBuffer(0), { status: 200 });
        const idx = Number(url.split('/').pop());
        const seg = manifest.segments[idx];
        return new Response(makeSegmentBytes(seg.start, seg.start + seg.duration), { status: 200 });
      }) as typeof fetch,
      async () => {
        const loader = createHlsAudioLoader(env.audio as unknown as HTMLAudioElement, '/manifest.json', {
          startTime: 15,
          prefetchedManifest: manifest,
          retryDelays: [5],
        });
        try {
          await new Promise((r) => setTimeout(r, 60));
          expect(initSeekTriggered).toBe(true);
          // Init was only fetched once (never aborted/restarted by its own loadedmetadata seek).
          expect(fetched.filter((u) => u === '/init.mp4').length).toBe(1);
          // Short 0.3s tail segment (seg 2) MUST actually be fetched and appended before endOfStream!
          expect(fetched).toContain('/seg/1');
          expect(fetched).toContain('/seg/2');
          expect(env.getEndOfStreamCalls()).toBe(1);
        } finally {
          loader.destroy();
        }
      },
    );
  });

  test('chooseHlsPlaybackStrategy prefers MSE over Chromium native HLS and preserves iOS Safari / Firefox fallbacks', async () => {
    const resolvedMp4 = {
      hlsUrl: '/api/media/hls/abc.m3u8',
      manifestUrl: '/api/media/hls/abc.json',
      audioUrl: null,
      mimeType: 'audio/mp4; codecs="mp4a.40.2"',
    };
    const resolvedMp3 = {
      hlsUrl: '/api/media/hls/mp3.m3u8',
      manifestUrl: '/api/media/hls/mp3.json',
      audioUrl: '/api/media/hls/mp3.mp3',
      mimeType: 'audio/mpeg',
    };
    const resolvedWav = {
      hlsUrl: '/api/media/hls/wav.m3u8',
      manifestUrl: '/api/media/hls/wav.json',
      audioUrl: null,
      mimeType: 'audio/wav',
    };

    const chromiumAudio = {
      canPlayType(mime: string) {
        return mime.includes('mpegurl') ? 'maybe' : '';
      },
    };
    const firefoxAudio = {
      canPlayType() {
        return '';
      },
    };

    const g = globalThis as Record<string, unknown>;
    const prevWindow = g.window;
    try {
      // Chromium Android: canPlayNativeHls === true AND MSE supports mp4 & mpeg -> MUST choose MSE!
      g.window = {
        MediaSource: {
          isTypeSupported: (mime: string) => mime.includes('audio/mp4') || mime.includes('audio/mpeg'),
        },
      };
      expect(chooseHlsPlaybackStrategy(chromiumAudio, resolvedMp4)).toBe('mse');
      expect(chooseHlsPlaybackStrategy(chromiumAudio, resolvedMp3)).toBe('mse');
      // Explicit non-MP4/MPEG MIME (e.g. fixture audio/wav) must NOT falsely match audio/mp4 MSE.
      expect(resolveMseMime('audio/wav')).toBe('');
      expect(chooseHlsPlaybackStrategy(chromiumAudio, resolvedWav)).toBe('native');

      // iOS Safari: no window.MediaSource, native .m3u8 supported -> falls back to native.
      g.window = {};
      expect(chooseHlsPlaybackStrategy(chromiumAudio, resolvedMp4)).toBe('native');
      expect(chooseHlsPlaybackStrategy(chromiumAudio, resolvedMp3)).toBe('native');

      // Firefox: MSE supports audio/mp4 but NOT audio/mpeg, no native HLS -> mp4 uses MSE, mp3 uses progressive concat.
      g.window = {
        MediaSource: {
          isTypeSupported: (mime: string) => mime.includes('audio/mp4'),
        },
      };
      expect(chooseHlsPlaybackStrategy(firefoxAudio, resolvedMp4)).toBe('mse');
      expect(chooseHlsPlaybackStrategy(firefoxAudio, resolvedMp3)).toBe('progressive');
      expect(chooseHlsPlaybackStrategy(firefoxAudio, resolvedWav)).toBe('none');
    } finally {
      if (prevWindow === undefined) delete g.window;
      else g.window = prevWindow;
    }
  });

  test('consumes prefetched init and initial segment ArrayBuffers without refetching them over HTTP', async () => {
    const manifest = {
      mimeType: 'audio/mp4; codecs="mp4a.40.2"',
      duration: 20,
      initUrl: '/init.mp4',
      segments: [
        { url: '/seg/0', start: 0, duration: 10 },
        { url: '/seg/1', start: 10, duration: 10 },
      ],
    };
    const env = makeFakeEnv();
    const fetchedUrls: string[] = [];
    let readyDuration = 0;

    const prefetchedBuffers = new Map<string, ArrayBuffer>([
      ['/init.mp4', new ArrayBuffer(0)],
      ['/seg/0', makeSegmentBytes(0, 10)],
    ]);

    await withMockBrowserGlobals(
      env.FakeMediaSource,
      (async (input: RequestInfo | URL) => {
        const url = String(input);
        fetchedUrls.push(url);
        if (url === '/seg/1') return new Response(makeSegmentBytes(10, 20), { status: 200 });
        throw new Error(`unexpected fetch: ${url}`);
      }) as typeof fetch,
      async () => {
        const loader = createHlsAudioLoader(env.audio as unknown as HTMLAudioElement, '/manifest.json', {
          startTime: 0,
          prefetchedManifest: manifest,
          prefetchedBuffers,
          onReady: (dur) => {
            readyDuration = dur;
          },
          retryDelays: [5],
        });
        try {
          await new Promise((r) => setTimeout(r, 40));
          expect(readyDuration).toBe(20);
          // Only /seg/1 should hit HTTP; /init.mp4 and /seg/0 came from prefetchedBuffers.
          expect(fetchedUrls).toEqual(['/seg/1']);
          // Consumed entries are freed from the Map immediately.
          expect(prefetchedBuffers.size).toBe(0);
          expect(env.getEndOfStreamCalls()).toBe(1);
        } finally {
          loader.destroy();
        }
      },
    );
  });

  test('awaits in-flight prefetched Promise buffers without duplicate fetches and falls back if a prefetch Promise resolves null', async () => {
    const manifest = {
      mimeType: 'audio/mp4; codecs="mp4a.40.2"',
      duration: 20,
      initUrl: '/init.mp4',
      segments: [
        { url: '/seg/0', start: 0, duration: 10 },
        { url: '/seg/1', start: 10, duration: 10 },
      ],
    };
    const env = makeFakeEnv();
    const fetchedUrls: string[] = [];
    let readyDuration = 0;

    let resolveInit: ((b: ArrayBuffer | null) => void) | null = null;
    const prefetchedBuffers = new Map<string, ArrayBuffer | Promise<ArrayBuffer | null>>([
      ['/init.mp4', new Promise<ArrayBuffer | null>((r) => { resolveInit = r; })],
      // Failed prefetch Promise resolves null -> loader must fall back to HTTP fetch!
      ['/seg/0', Promise.resolve(null)],
    ]);

    await withMockBrowserGlobals(
      env.FakeMediaSource,
      (async (input: RequestInfo | URL) => {
        const url = String(input);
        fetchedUrls.push(url);
        if (url === '/seg/0') return new Response(makeSegmentBytes(0, 10), { status: 200 });
        if (url === '/seg/1') return new Response(makeSegmentBytes(10, 20), { status: 200 });
        throw new Error(`unexpected fetch: ${url}`);
      }) as typeof fetch,
      async () => {
        const loader = createHlsAudioLoader(env.audio as unknown as HTMLAudioElement, '/manifest.json', {
          startTime: 0,
          prefetchedManifest: manifest,
          prefetchedBuffers,
          onReady: (dur) => {
            readyDuration = dur;
          },
          retryDelays: [5],
        });
        try {
          await new Promise((r) => setTimeout(r, 15));
          resolveInit?.(new ArrayBuffer(0));
          await new Promise((r) => setTimeout(r, 40));
          expect(readyDuration).toBe(20);
          // /init.mp4 came from the in-flight Promise (no duplicate HTTP fetch); /seg/0 fell back to HTTP cleanly.
          expect(fetchedUrls).toEqual(['/seg/0', '/seg/1']);
          expect(prefetchedBuffers.size).toBe(0);
          expect(env.getEndOfStreamCalls()).toBe(1);
        } finally {
          loader.destroy();
        }
      },
    );
  });
});
