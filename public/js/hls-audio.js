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
  const candidates = [];
  if (mimeType) candidates.push(mimeType);
  if (String(mimeType || '').includes('audio/mp4')) {
    candidates.push('audio/mp4; codecs="mp4a.40.2"', 'audio/mp4');
  } else if (String(mimeType || '').includes('audio/mpeg')) {
    candidates.push('audio/mpeg');
  } else {
    candidates.push('audio/mp4; codecs="mp4a.40.2"', 'audio/mp4', 'audio/mpeg');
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

function waitForUpdateEnd(sb) {
  if (!sb.updating) return Promise.resolve();
  return new Promise((resolve) => {
    sb.addEventListener('updateend', resolve, { once: true });
  });
}

export function createHlsAudioLoader(
  audio,
  manifestUrl,
  { startTime = 0, prefetchedManifest = null, onSourceAttached, onReady, onError } = {},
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

  async function fetchArrayBuffer(url, signal) {
    const delays = [400, 1200];
    let lastError = null;
    for (let attempt = 0; attempt <= delays.length; attempt += 1) {
      if (destroyed || signal.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }
      try {
        const response = await fetch(url, { signal });
        if (response.ok) return response.arrayBuffer();
        lastError = new Error(`segment status ${response.status}`);
        if (response.status >= 400 && response.status < 500 && response.status !== 408 && response.status !== 429) {
          throw lastError;
        }
      } catch (error) {
        if (destroyed || signal.aborted || error?.name === 'AbortError') throw error;
        lastError = error;
      }
      if (attempt < delays.length) {
        await sleep(delays[attempt], signal);
      }
    }
    throw lastError || new Error('segment fetch failed');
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

    try {
      applyOffset();
      sourceBuffer.appendBuffer(buffer);
      await waitForUpdateEnd(sourceBuffer);
      return true;
    } catch (error) {
      if (error?.name !== 'QuotaExceededError') throw error;
      // Evict played audio more than 25 seconds behind the playhead and retry.
      const currentTime = audio.currentTime || 0;
      const keepFrom = Math.max(0, currentTime - 25);
      if (keepFrom > 1) {
        await waitForUpdateEnd(sourceBuffer);
        if (destroyed || !sourceBuffer) return false;
        sourceBuffer.remove(0, keepFrom);
        await waitForUpdateEnd(sourceBuffer);
        for (const index of [...loaded]) {
          const seg = manifest.segments[index];
          if (seg && seg.start + seg.duration <= keepFrom) loaded.delete(index);
        }
        applyOffset();
        sourceBuffer.appendBuffer(buffer);
        await waitForUpdateEnd(sourceBuffer);
        return true;
      }
      // If nothing behind the playhead can be evicted yet but we already have
      // generous forward buffer (>= 20s), pause lookahead instead of crashing.
      if (isTimeBuffered(sourceBuffer, currentTime + 20)) {
        return false;
      }
      throw error;
    }
  }

  async function loadSegment(index, signal) {
    if (destroyed || !manifest) return false;
    if (index < 0 || index >= manifest.segments.length) return false;
    if (loaded.has(index)) return true;

    const seg = manifest.segments[index];
    const data = await fetchArrayBuffer(seg.url, signal);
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
    const total = manifest.segments.length;
    if (total === 0 || !loaded.has(total - 1) || sourceBuffer.buffered.length === 0) return;

    const effectiveTime = (audio.currentTime || 0) > 0
      ? audio.currentTime
      : Math.max(0, Number(startTime) || 0);
    const playIndex = segmentIndexForTime(manifest.segments, effectiveTime);
    for (let index = playIndex; index < total; index += 1) {
      if (!loaded.has(index)) return;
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

        if (manifest.initUrl && !initLoaded) {
          const initData = await fetchArrayBuffer(manifest.initUrl, signal);
          if (destroyed || signal.aborted) break;
          await appendData(initData);
          initLoaded = true;
        }

        const total = manifest.segments.length;
        // Buffer generously ahead (up to ~8 minutes) so mobile lock-screen
        // playback survives OS background timer throttling.
        const maxAhead = Math.min(total, nextCursor + 48);
        let appendedAny = false;
        let pausedForQuota = false;

        for (let index = nextCursor; index < maxAhead; index += 1) {
          if (destroyed || signal.aborted || pumpRestart) break;
          if (loaded.has(index)) continue;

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
    const target = audio.currentTime || 0;
    const targetIndex = segmentIndexForTime(manifest.segments, target);
    const buffered = isTimeBuffered(sourceBuffer, target);
    if (!loaded.has(targetIndex) || !buffered) {
      const startIndex = !buffered && loaded.has(targetIndex) && targetIndex > 0
        ? targetIndex - 1
        : safeStartIndex(target);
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
      const response = await fetch(manifestUrl, { signal: controller.signal });
      if (!response.ok) throw new Error(`manifest status ${response.status}`);
      const loadedManifest = await response.json();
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
