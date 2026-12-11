/**
 * Minimal VOD HLS audio loader built on MediaSource Extensions.
 *
 * Safari (iOS and macOS) plays our rewritten same-origin .m3u8 natively in
 * <audio>. Chrome, Android Chrome, Edge and Firefox use this loader against
 * our same-origin /api/media/hls/<token>.json manifest so SoundCloud fMP4 HLS
 * streams play on the persistent <audio> element with instant seeking and
 * lock-screen continuity.
 */

export function canPlayNativeHls(audio) {
  if (!audio || typeof audio.canPlayType !== 'function') return false;
  return Boolean(
    audio.canPlayType('application/vnd.apple.mpegurl')
    || audio.canPlayType('audio/mpegurl'),
  );
}

export function resolveMseMime(mimeType) {
  if (typeof window.MediaSource === 'undefined') return '';
  const raw = String(mimeType || '').trim();
  const lower = raw.toLowerCase();
  const candidates = [];
  if (raw) candidates.push(raw);
  if (!lower) {
    candidates.push('audio/mp4; codecs="mp4a.40.2"', 'audio/mp4', 'audio/mpeg');
  } else if (lower.includes('audio/mp4')) {
    candidates.push('audio/mp4; codecs="mp4a.40.2"', 'audio/mp4');
  } else if (lower.includes('audio/mpeg')) {
    candidates.push('audio/mpeg');
  }
  for (const candidate of candidates) {
    try {
      if (window.MediaSource.isTypeSupported(candidate)) return candidate;
    } catch {
      // Ignore malformed MIME checks.
    }
  }
  return '';
}

/**
 * Choose how to play a proxied VOD HLS stream.
 *
 * Prefer MSE (createHlsAudioLoader) whenever MediaSource supports the stream's
 * MIME type, even on Chromium builds whose <audio>.canPlayType() reports native
 * HLS support (ENABLE_HLS_DEMUXER). Chromium's built-in HLS demuxer caps
 * lookahead at ~10s and stalls across locked-screen background throttling,
 * whereas our MSE loader prefetches manifests + initial bytes and buffers up to
 * ~8 minutes ahead. Browsers without MSE for the stream (notably iOS Safari)
 * fall back to native .m3u8, and others fall back to progressive audioUrl.
 */
export function chooseHlsPlaybackStrategy(audio, resolved) {
  if (!resolved) return 'none';
  if (resolved.manifestUrl && resolveMseMime(resolved.mimeType)) {
    return 'mse';
  }
  if (canPlayNativeHls(audio) && resolved.hlsUrl) {
    return 'native';
  }
  if (resolved.audioUrl) {
    return 'progressive';
  }
  return 'none';
}

function segmentIndexForTime(segments, seconds) {
  const target = Math.max(0, Number(seconds) || 0);
  for (let index = 0; index < segments.length; index += 1) {
    const seg = segments[index];
    if (target < seg.start + seg.duration) return index;
  }
  return Math.max(0, segments.length - 1);
}

function isTimeBuffered(sb, seconds) {
  try {
    const ranges = sb.buffered;
    for (let index = 0; index < ranges.length; index += 1) {
      if (seconds >= ranges.start(index) - 0.15 && seconds <= ranges.end(index) - 0.15) {
        return true;
      }
    }
  } catch {
    // SourceBuffer may have been removed.
  }
  return false;
}

function hasBufferedBefore(sb, time) {
  try {
    const ranges = sb.buffered;
    return Boolean(ranges && ranges.length > 0 && ranges.start(0) < time - 0.5);
  } catch {
    return false;
  }
}

function isSegmentBuffered(sb, seg) {
  if (!seg) return false;
  try {
    const ranges = sb.buffered;
    if (!ranges || ranges.length === 0) return false;
    const dur = Math.max(0, Number(seg.duration) || 0);
    const mid = seg.start + dur * 0.5;
    const edgePad = Math.min(0.6, dur * 0.35);
    const tol = Math.min(0.35, dur * 0.25);
    const checkStart = seg.start + edgePad;
    const checkEnd = Math.max(checkStart, seg.start + dur - edgePad);
    for (let index = 0; index < ranges.length; index += 1) {
      const rStart = ranges.start(index);
      const rEnd = ranges.end(index);
      if (
        rStart <= checkStart + tol
        && rEnd >= checkEnd - tol
        && rStart <= mid + tol
        && rEnd >= mid - tol
      ) {
        return true;
      }
    }
  } catch {
    // SourceBuffer may have been removed.
  }
  return false;
}

function isRangeContiguouslyBuffered(sb, fromSeconds, toSeconds) {
  try {
    const ranges = sb.buffered;
    if (!ranges || ranges.length === 0) return false;
    const targetStart = Math.max(0, Number(fromSeconds) || 0);
    const targetEnd = Math.max(targetStart, Number(toSeconds) || 0);
    for (let index = 0; index < ranges.length; index += 1) {
      if (ranges.start(index) <= targetStart + 0.6 && ranges.end(index) >= targetEnd - 0.6) {
        return true;
      }
    }
  } catch {
    // SourceBuffer may have been removed.
  }
  return false;
}

function waitForUpdateEnd(sb) {
  if (!sb.updating) return Promise.resolve();
  return new Promise((resolve) => {
    sb.addEventListener('updateend', resolve, { once: true });
  });
}

/**
 * @param {any} audio
 * @param {string} manifestUrl
 * @param {{
 *   startTime?: number,
 *   prefetchedManifest?: any,
 *   prefetchedBuffers?: Map<string, ArrayBuffer | Promise<ArrayBuffer | null>> | Record<string, ArrayBuffer | Promise<ArrayBuffer | null>> | null,
 *   onSourceAttached?: () => void,
 *   onReady?: (duration: number) => void,
 *   onError?: (reason: unknown) => void,
 *   segmentTimeoutMs?: number,
 *   manifestTimeoutMs?: number,
 *   retryDelays?: number[],
 * }} [options]
 */
export function createHlsAudioLoader(
  audio,
  manifestUrl,
  {
    startTime = 0,
    prefetchedManifest = null,
    prefetchedBuffers = null,
    onSourceAttached,
    onReady,
    onError,
    segmentTimeoutMs = 15_000,
    manifestTimeoutMs = 12_000,
    retryDelays = [400, 1200],
  } = {},
) {
  let destroyed = false;
  let controller = new AbortController();
  let mediaSource = null;
  let objectUrl = '';
  let sourceBuffer = null;
  let manifest = null;
  let initLoaded = false;
  let readyFired = false;
  let pumpRunning = false;
  let pumpRestart = false;
  let nextCursor = 0;
  let pumpStartIndex = -1;
  let activeFetchIndex = -1;
  let lastAppendedIndex = -1;
  const loaded = new Set();

  function fail(reason) {
    if (destroyed) return;
    destroy();
    if (typeof onError === 'function') onError(reason);
  }

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    controller.abort();
    audio.removeEventListener('seeking', onSeeking);
    audio.removeEventListener('timeupdate', onTimeUpdate);
    audio.removeEventListener('waiting', onTimeUpdate);
    audio.removeEventListener('stalled', onTimeUpdate);
    if (objectUrl) {
      URL.revokeObjectURL(objectUrl);
      objectUrl = '';
    }
    mediaSource = null;
    sourceBuffer = null;
  }

  async function sleep(ms, signal) {
    return new Promise((resolve, reject) => {
      if (signal.aborted) {
        reject(new DOMException('Aborted', 'AbortError'));
        return;
      }
      const timer = setTimeout(() => {
        signal.removeEventListener('abort', onAbort);
        resolve();
      }, ms);
      const onAbort = () => {
        clearTimeout(timer);
        reject(new DOMException('Aborted', 'AbortError'));
      };
      signal.addEventListener('abort', onAbort, { once: true });
    });
  }

  async function fetchWithTimeout(url, signal, timeoutMs, parseAs) {
    const attemptController = new AbortController();
    let timedOut = false;
    const onParentAbort = () => attemptController.abort();
    if (signal.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
    signal.addEventListener('abort', onParentAbort, { once: true });
    const timer = timeoutMs > 0
      ? setTimeout(() => {
        timedOut = true;
        attemptController.abort();
      }, timeoutMs)
      : null;

    try {
      const response = await fetch(url, { signal: attemptController.signal });
      if (!response.ok) {
        const err = new Error(`${parseAs === 'json' ? 'manifest' : 'segment'} status ${response.status}`);
        err.status = response.status;
        throw err;
      }
      if (parseAs === 'json') return await response.json();
      return await response.arrayBuffer();
    } catch (error) {
      if (timedOut) {
        const timeoutErr = new Error(`${parseAs === 'json' ? 'manifest' : 'segment'} timeout`);
        timeoutErr.name = 'TimeoutError';
        throw timeoutErr;
      }
      if (destroyed || signal.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }
      throw error;
    } finally {
      if (timer) clearTimeout(timer);
      signal.removeEventListener('abort', onParentAbort);
    }
  }

  async function fetchWithRetry(url, signal, { timeoutMs, parseAs }) {
    const delays = Array.isArray(retryDelays) ? retryDelays : [400, 1200];
    let lastError = null;
    for (let attempt = 0; attempt <= delays.length; attempt += 1) {
      if (destroyed || signal.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }
      try {
        return await fetchWithTimeout(url, signal, timeoutMs, parseAs);
      } catch (error) {
        if (destroyed || signal.aborted || error?.name === 'AbortError') throw error;
        lastError = error;
        const status = Number(error?.status) || 0;
        if (status >= 400 && status < 500 && status !== 408 && status !== 429) {
          throw error;
        }
      }
      if (attempt < delays.length) {
        await sleep(delays[attempt], signal);
      }
    }
    throw lastError || new Error(`${parseAs === 'json' ? 'manifest' : 'segment'} fetch failed`);
  }

  function fetchArrayBuffer(url, signal) {
    return fetchWithRetry(url, signal, { timeoutMs: segmentTimeoutMs, parseAs: 'arrayBuffer' });
  }

  async function takePrefetchedBuffer(url, signal) {
    if (!url || !prefetchedBuffers) return null;
    let entry = null;
    if (typeof prefetchedBuffers.get === 'function') {
      if (!prefetchedBuffers.has(url)) return null;
      entry = prefetchedBuffers.get(url) ?? null;
      prefetchedBuffers.delete(url);
    } else if (Object.prototype.hasOwnProperty.call(prefetchedBuffers, url)) {
      entry = prefetchedBuffers[url];
      delete prefetchedBuffers[url];
    }
    if (entry instanceof ArrayBuffer) return entry;
    if (entry && typeof entry.then === 'function') {
      if (destroyed || signal?.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }
      return await new Promise((resolve, reject) => {
        const onAbort = () => reject(new DOMException('Aborted', 'AbortError'));
        signal?.addEventListener('abort', onAbort, { once: true });
        entry.then(
          (val) => {
            signal?.removeEventListener('abort', onAbort);
            resolve(val instanceof ArrayBuffer ? val : null);
          },
          () => {
            signal?.removeEventListener('abort', onAbort);
            resolve(null);
          },
        );
      });
    }
    return null;
  }

  function reconcileLoadedWithBuffered() {
    if (!sourceBuffer || !manifest) return;
    for (const index of [...loaded]) {
      const seg = manifest.segments[index];
      if (!seg || !isSegmentBuffered(sourceBuffer, seg)) {
        loaded.delete(index);
      }
    }
  }

  async function evictBefore(cutoff) {
    if (destroyed || !sourceBuffer || !manifest) return false;
    if (cutoff <= 1 || !hasBufferedBefore(sourceBuffer, cutoff)) return false;
    await waitForUpdateEnd(sourceBuffer);
    if (destroyed || !sourceBuffer || mediaSource?.readyState === 'closed') return false;
    sourceBuffer.remove(0, cutoff);
    await waitForUpdateEnd(sourceBuffer);
    for (const index of [...loaded]) {
      const seg = manifest.segments[index];
      // Delete both fully evicted AND straddling segments whose leading audio was trimmed.
      if (!seg || seg.start < cutoff || !isSegmentBuffered(sourceBuffer, seg)) {
        loaded.delete(index);
      }
    }
    return true;
  }

  async function appendData(buffer, { timestampOffset = null } = {}) {
    if (destroyed || !sourceBuffer || !mediaSource) return false;
    await waitForUpdateEnd(sourceBuffer);
    if (destroyed || !sourceBuffer || mediaSource.readyState === 'closed') return false;

    const applyOffset = () => {
      if (timestampOffset !== null && Number.isFinite(timestampOffset)) {
        try {
          sourceBuffer.timestampOffset = timestampOffset;
        } catch {
          // Ignore browsers that disallow changing timestampOffset mid-stream.
        }
      }
    };

    const tryAppend = async () => {
      await waitForUpdateEnd(sourceBuffer);
      if (destroyed || !sourceBuffer || mediaSource?.readyState === 'closed') return false;
      applyOffset();
      sourceBuffer.appendBuffer(buffer);
      await waitForUpdateEnd(sourceBuffer);
      return true;
    };

    try {
      return await tryAppend();
    } catch (error) {
      if (error?.name !== 'QuotaExceededError') throw error;

      const currentTime = audio.currentTime || 0;
      // Try evicting played audio behind playhead (25s behind, then tighter 5s behind).
      const evictionCutoffs = [
        Math.max(0, currentTime - 25),
        Math.max(0, currentTime - 5),
      ];
      for (const cutoff of evictionCutoffs) {
        const evicted = await evictBefore(cutoff);
        if (!evicted) continue;
        try {
          return await tryAppend();
        } catch (retryError) {
          if (retryError?.name !== 'QuotaExceededError') throw retryError;
        }
      }

      // If buffer is still full but we already have forward audio buffered,
      // pause lookahead cleanly instead of crashing MSE on long mixes.
      if (
        isTimeBuffered(sourceBuffer, currentTime + 20)
        || isTimeBuffered(sourceBuffer, currentTime + 10)
        || isTimeBuffered(sourceBuffer, currentTime + 2)
      ) {
        return false;
      }
      throw error;
    }
  }

  async function loadSegment(index, signal) {
    if (destroyed || !manifest) return false;
    if (index < 0 || index >= manifest.segments.length) return false;
    if (loaded.has(index) && isSegmentBuffered(sourceBuffer, manifest.segments[index])) return true;
    loaded.delete(index);

    const seg = manifest.segments[index];
    activeFetchIndex = index;
    try {
      const prefetched = await takePrefetchedBuffer(seg.url, signal);
      if (destroyed || signal.aborted) return false;
      const data = prefetched !== null ? prefetched : await fetchArrayBuffer(seg.url, signal);
      if (destroyed || signal.aborted) return false;
      // Raw MPEG audio segments lack container timestamps; set timestampOffset
      // whenever starting/seeking (lastAppendedIndex === -1) or appending
      // out-of-sequence so audio never piles up at the wrong offset or ends early.
      const needsOffset = !manifest.initUrl
        && sourceBuffer?.mode === 'sequence'
        && (lastAppendedIndex === -1 || index !== lastAppendedIndex + 1);
      const ok = await appendData(data, { timestampOffset: needsOffset ? seg.start : null });
      if (ok) {
        loaded.add(index);
        lastAppendedIndex = index;
      }
      return ok;
    } finally {
      if (activeFetchIndex === index) activeFetchIndex = -1;
    }
  }

  function schedulePump(fromIndex) {
    if (destroyed || !manifest || !sourceBuffer) return;
    if (typeof fromIndex === 'number') {
      nextCursor = Math.max(0, Math.min(manifest.segments.length - 1, fromIndex));
    }
    if (pumpRunning) {
      pumpRestart = true;
      return;
    }
    runPump();
  }

  function maybeEndOfStream() {
    if (destroyed || !manifest || !sourceBuffer || !mediaSource) return;
    if (pumpRestart || mediaSource.readyState !== 'open' || sourceBuffer.updating) return;
    reconcileLoadedWithBuffered();
    const total = manifest.segments.length;
    if (total === 0 || !loaded.has(total - 1) || sourceBuffer.buffered.length === 0) return;

    const effectiveTime = (audio.currentTime || 0) > 0
      ? audio.currentTime
      : Math.max(0, Number(startTime) || 0);
    const playIndex = segmentIndexForTime(manifest.segments, effectiveTime);
    for (let index = playIndex; index < total; index += 1) {
      if (!loaded.has(index) || !isSegmentBuffered(sourceBuffer, manifest.segments[index])) {
        return;
      }
    }
    const lastSeg = manifest.segments[total - 1];
    const tailEnd = lastSeg ? lastSeg.start + lastSeg.duration : 0;
    if (tailEnd > 0 && !isRangeContiguouslyBuffered(sourceBuffer, effectiveTime, tailEnd)) {
      return;
    }
    try {
      mediaSource.endOfStream();
    } catch {
      // Ignore if endOfStream races with a seek or append.
    }
  }

  async function runPump() {
    if (destroyed || !manifest || !sourceBuffer || pumpRunning) return;
    pumpRunning = true;

    try {
      while (!destroyed && manifest && sourceBuffer) {
        pumpRestart = false;
        const signal = controller.signal;
        pumpStartIndex = nextCursor;

        if (manifest.initUrl && !initLoaded) {
          activeFetchIndex = nextCursor;
          try {
            const prefetchedInit = await takePrefetchedBuffer(manifest.initUrl, signal);
            if (destroyed || signal.aborted) break;
            const initData = prefetchedInit !== null
              ? prefetchedInit
              : await fetchArrayBuffer(manifest.initUrl, signal);
            if (destroyed || signal.aborted) break;
            // Keep activeFetchIndex set across appendData(initData) because
            // appending the init segment fires loadedmetadata -> audio.currentTime
            // = startTime -> onSeeking() synchronously/asynchronously.
            await appendData(initData);
            initLoaded = true;
          } finally {
            activeFetchIndex = -1;
          }
        }

        const total = manifest.segments.length;
        // Buffer generously ahead (up to ~8 minutes) so mobile lock-screen
        // playback survives OS background timer throttling.
        const maxAhead = Math.min(total, nextCursor + 48);
        let appendedAny = false;
        let pausedForQuota = false;

        for (let index = nextCursor; index < maxAhead; index += 1) {
          if (destroyed || signal.aborted || pumpRestart) break;
          if (loaded.has(index) && isSegmentBuffered(sourceBuffer, manifest.segments[index])) continue;
          loaded.delete(index);

          const ok = await loadSegment(index, signal);
          if (!ok || destroyed || signal.aborted) {
            if (!destroyed && !signal.aborted && !pumpRestart) pausedForQuota = true;
            break;
          }
          appendedAny = true;

          if (!readyFired) {
            readyFired = true;
            if (typeof onReady === 'function') onReady(manifest.duration || 0);
          }

          // Small breather while visible after the first 3 immediate segments so
          // fetches do not crowd Socket.IO traffic. Skip while hidden so locked
          // mobile browsers fill the buffer before throttling background timers.
          if (index >= nextCursor + 2 && !document.hidden) {
            await sleep(60, signal);
          }
        }

        if (destroyed || signal.aborted) break;

        if (!readyFired && loaded.size > 0) {
          readyFired = true;
          if (typeof onReady === 'function') onReady(manifest.duration || 0);
        }

        // Seal the stream once the tail segment is contiguously buffered.
        maybeEndOfStream();

        if (pausedForQuota || (!pumpRestart && !appendedAny)) break;
      }
    } catch (error) {
      if (!destroyed && error?.name !== 'AbortError') {
        fail(error);
      }
    } finally {
      pumpRunning = false;
      pumpStartIndex = -1;
      activeFetchIndex = -1;
      if (pumpRestart && !destroyed) {
        pumpRestart = false;
        runPump();
      }
    }
  }

  function safeStartIndex(seconds) {
    const target = Math.max(0, Number(seconds) || 0);
    const index = segmentIndexForTime(manifest.segments, target);
    const seg = manifest.segments[index];
    // Include the preceding segment when landing within 1.5s of a segment edge
    // so minor #EXTINF vs fMP4 PTS skew never leaves an unbuffered gap at playhead.
    if (index > 0 && seg && target - seg.start < 1.5) {
      return index - 1;
    }
    return index;
  }

  function onSeeking() {
    if (destroyed || !manifest || !sourceBuffer) return;
    reconcileLoadedWithBuffered();
    const target = audio.currentTime || 0;
    const targetIndex = segmentIndexForTime(manifest.segments, target);
    const buffered = isTimeBuffered(sourceBuffer, target);
    if (!loaded.has(targetIndex) || !buffered) {
      const startIndex = !buffered && loaded.has(targetIndex) && targetIndex > 0
        ? targetIndex - 1
        : safeStartIndex(target);
      // Do not abort our own in-flight fetch if the pump is already loading
      // init or the exact initial/target segment range (e.g. mid-track start
      // where init metadata triggers audio.currentTime = startTime). Never
      // suppress genuine forward seeks where the pump is still far behind.
      const alreadyLoadingTarget = (
        pumpRunning
        && !pumpRestart
        && pumpStartIndex >= 0
        && pumpStartIndex <= startIndex
        && activeFetchIndex >= startIndex
        && activeFetchIndex <= targetIndex
      );
      if (alreadyLoadingTarget) return;
      lastAppendedIndex = -1;
      controller.abort();
      controller = new AbortController();
      schedulePump(startIndex);
    } else if (!pumpRunning) {
      maybeEndOfStream();
    }
  }

  function onTimeUpdate() {
    if (destroyed || !manifest || !sourceBuffer || pumpRunning) return;
    reconcileLoadedWithBuffered();
    const currentIndex = segmentIndexForTime(manifest.segments, audio.currentTime || 0);
    const lookaheadEnd = Math.min(manifest.segments.length, currentIndex + 12);
    for (let index = currentIndex; index < lookaheadEnd; index += 1) {
      if (!loaded.has(index)) {
        schedulePump(index);
        return;
      }
    }
    maybeEndOfStream();
  }

  function attachManifest(loadedManifest) {
    if (destroyed) return;
    manifest = loadedManifest;

    if (!Array.isArray(manifest?.segments) || manifest.segments.length === 0) {
      throw new Error('empty HLS manifest');
    }

    const mseMime = resolveMseMime(manifest.mimeType);
    if (!mseMime) {
      throw new Error('unsupported MSE mime');
    }

    mediaSource = new window.MediaSource();
    objectUrl = URL.createObjectURL(mediaSource);

    mediaSource.addEventListener(
      'sourceopen',
      () => {
        if (destroyed || !mediaSource) return;
        try {
          sourceBuffer = mediaSource.addSourceBuffer(mseMime);
          if (Number.isFinite(manifest.duration) && manifest.duration > 0) {
            mediaSource.duration = manifest.duration;
          }
        } catch (error) {
          fail(error);
          return;
        }
        const initialIndex = safeStartIndex(startTime);
        schedulePump(initialIndex);
      },
      { once: true },
    );

    audio.addEventListener('seeking', onSeeking);
    audio.addEventListener('timeupdate', onTimeUpdate);
    audio.addEventListener('waiting', onTimeUpdate);
    audio.addEventListener('stalled', onTimeUpdate);
    audio.src = objectUrl;
    if (typeof onSourceAttached === 'function') onSourceAttached();
  }

  async function start() {
    try {
      if (Array.isArray(prefetchedManifest?.segments) && prefetchedManifest.segments.length > 0) {
        attachManifest(prefetchedManifest);
        return;
      }
      const loadedManifest = await fetchWithRetry(manifestUrl, controller.signal, {
        timeoutMs: manifestTimeoutMs,
        parseAs: 'json',
      });
      attachManifest(loadedManifest);
    } catch (error) {
      if (!destroyed && error?.name !== 'AbortError') {
        fail(error);
      }
    }
  }

  start();

  return { destroy };
}
