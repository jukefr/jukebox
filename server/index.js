import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { Server } from 'socket.io';
import { RoomStore, normalizeCode } from './rooms.js';
import { fetchMediaMeta, parseMediaUrl } from './media.js';
import {
  backfillSoundCloudPlaylistMeta,
  inspectSoundCloudTrackDrm,
  mountMediaProxy,
} from './proxy.js';
import { fixtureYouTubeSearch, fixtureYouTubeSuggestion } from './fixtures.js';
import { searchYouTubeMatch, searchYouTubeVideos } from './youtube.js';
import { DEFAULT_VOTE_TTL_MS, PlaylistVoteManager } from './playlist-votes.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const PORT = Number(process.env.ROOM_PORT || process.env.PORT) || 3101;
const HOST = process.env.ROOM_HOST || '127.0.0.1';
const ROOMS_FILE = process.env.ROOMS_FILE || path.join(ROOT, 'data', 'rooms.json');
const HOST_GRACE_MS = Number(process.env.ROOM_HOST_GRACE_MS) || 30_000;
const HOST_FREEZE_GRACE_MS = process.env.ROOM_HOST_FREEZE_MS !== undefined
  ? Math.max(0, Number(process.env.ROOM_HOST_FREEZE_MS) || 0)
  : Math.min(5_000, Math.floor(HOST_GRACE_MS / 2));
const HOST_PRIMARY_STALE_MS = Number(process.env.ROOM_HOST_PRIMARY_STALE_MS) || 12_000;
const PLAYLIST_VOTE_TTL_MS = Number(process.env.ROOM_PLAYLIST_VOTE_MS) || DEFAULT_VOTE_TTL_MS;
const PRESENCE_HOLD_MS = Number(process.env.ROOM_PRESENCE_HOLD_MS) || 6_000;

const store = new RoomStore(ROOMS_FILE);
await store.load();

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '16kb' }));
app.use((err, req, res, next) => {
  if (err && (err.type === 'entity.parse.failed' || err instanceof SyntaxError)) {
    return res.status(400).json({ error: 'Invalid JSON body.' });
  }
  if (err && err.type === 'entity.too.large') {
    return res.status(413).json({ error: 'Request body is too large.' });
  }
  return next(err);
});

function cleanName(value) {
  if (typeof value !== 'string') return '';
  return value
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 24);
}

function cleanUserId(value) {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(value) ? value : null;
}

app.get('/healthz', (req, res) => {
  res.json({ ok: true, rooms: store.rooms.size });
});

app.get('/api/stats', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json(store.statsSnapshot({ presence, isEntryActive }));
});

app.post('/api/rooms', (req, res) => {
  const name = cleanName(req.body?.name);
  const userId = cleanUserId(req.body?.userId);
  if (!name) return res.status(400).json({ error: 'Please tell us your name first.' });
  if (!userId) return res.status(400).json({ error: 'Something went wrong. Please reload the page.' });

  const room = store.create({ hostId: userId, hostName: name });
  return res.status(201).json({ code: room.code, name: room.name });
});

app.get('/api/rooms/:code', (req, res) => {
  const room = store.get(req.params.code);
  if (!room) return res.status(404).json({ exists: false });
  return res.json({
    exists: true,
    code: room.code,
    name: room.name,
    hostName: room.hostName,
    videos: room.queue.length + (room.nowPlaying ? 1 : 0),
  });
});

mountMediaProxy(app);

app.use((req, res) => {
  res.status(404).json({ error: 'Not found' });
});

const server = http.createServer(app);
const io = new Server(server, {
  pingInterval: 25_000,
  pingTimeout: 30_000,
  maxHttpBufferSize: 10 * 1024 * 1024,
});

/** code -> Map<userId, { userId, name, sockets:Set, activeHostSocketId, joinedAt, heldUntil, holdTimer }> */
const presence = new Map();
/** code -> timeout for promoting a new host */
const hostTimers = new Map();
/** code -> timeout for freezing playback after a brief host disconnect */
const hostFreezeTimers = new Map();
/** room codes currently running SoundCloud playlist metadata backfill */
const playlistBackfillInFlight = new Set();

function roomNeedsSoundCloudPlaylistBackfill(room) {
  if (!room) return false;
  const items = [
    ...(room.nowPlaying ? [room.nowPlaying] : []),
    ...(Array.isArray(room.queue) ? room.queue : []),
  ];
  let scWithEmbed = 0;
  let unlinked = 0;
  for (const item of items) {
    if (item?.provider !== 'soundcloud' || !item.embedUrl) continue;
    scWithEmbed += 1;
    if (!item.playlistId) unlinked += 1;
  }
  return scWithEmbed >= 2 && unlinked >= 1;
}

async function migrateRoomSoundCloudPlaylists(code) {
  if (process.env.JUKEBOX_MEDIA_FIXTURES === '1' || shuttingDown) return 0;
  const room = store.get(code);
  if (!room || !roomNeedsSoundCloudPlaylistBackfill(room)) return 0;
  if (playlistBackfillInFlight.has(code)) return 0;
  playlistBackfillInFlight.add(code);
  try {
    const items = [
      ...(room.nowPlaying ? [room.nowPlaying] : []),
      ...room.queue,
    ];
    const updates = await backfillSoundCloudPlaylistMeta(items);
    if (updates.length === 0 || shuttingDown) return 0;
    const current = store.get(code);
    if (!current) return 0;
    const applied = store.applySoundCloudPlaylistMeta(current, updates);
    if (applied > 0) {
      console.log(`[rooms] Backfilled SoundCloud playlist metadata for ${code} (${applied} ${applied === 1 ? 'track' : 'tracks'})`);
      if (presence.has(code)) {
        broadcastState(current);
      }
    }
    return applied;
  } catch (error) {
    console.warn(`[rooms] SoundCloud playlist backfill failed for ${code}: ${error?.message || error}`);
    return 0;
  } finally {
    playlistBackfillInFlight.delete(code);
  }
}

async function migrateLoadedRoomsSoundCloudPlaylists() {
  if (process.env.JUKEBOX_MEDIA_FIXTURES === '1') return;
  for (const code of [...store.rooms.keys()]) {
    if (shuttingDown) break;
    await migrateRoomSoundCloudPlaylists(code);
  }
}

const channel = (code) => `room:${code}`;

function getPresence(code) {
  let map = presence.get(code);
  if (!map) {
    map = new Map();
    presence.set(code, map);
  }
  return map;
}

function clearEntryHold(entry) {
  if (!entry) return;
  if (entry.holdTimer) {
    clearTimeout(entry.holdTimer);
    entry.holdTimer = null;
  }
  entry.heldUntil = 0;
}

function clearRoomHolds(code) {
  const map = presence.get(code);
  if (!map) return;
  for (const entry of map.values()) clearEntryHold(entry);
}

function isEntryActive(entry) {
  return Boolean(entry && (entry.sockets.size > 0 || (entry.heldUntil && entry.heldUntil > Date.now())));
}

function countLiveListeners() {
  let total = 0;
  for (const room of store.rooms.values()) {
    const map = presence.get(room.code);
    if (!map) continue;
    for (const entry of map.values()) {
      if (isEntryActive(entry)) total += 1;
    }
  }
  return total;
}

function isUserOnline(code, userId) {
  const entry = presence.get(code)?.get(userId);
  return Boolean(entry && entry.sockets.size > 0);
}

function onlineUserIds(code) {
  const map = presence.get(code);
  const ids = new Set();
  if (!map) return ids;
  for (const entry of map.values()) {
    if (isEntryActive(entry)) ids.add(entry.userId);
  }
  return ids;
}

const playlistVotes = new PlaylistVoteManager({
  ttlMs: PLAYLIST_VOTE_TTL_MS,
  onExpire: (code, vote) => {
    const room = store.get(code);
    if (!room) return;
    broadcastState(room);
    emitLocalizedNotice(
      room,
      'playlistVoteExpired',
      { title: vote.title },
      `Playlist vote timed out: ${vote.title} was not added.`,
    );
  },
});

function publicParticipants(room) {
  const map = presence.get(room.code);
  if (!map) return [];
  return [...map.values()]
    .filter((entry) => isEntryActive(entry))
    .sort((a, b) => a.joinedAt - b.joinedAt)
    .map((entry) => ({
      id: entry.userId,
      name: entry.name,
      isHost: entry.userId === room.hostId,
    }));
}

function roomState(room) {
  return {
    code: room.code,
    name: room.name,
    hostId: room.hostId,
    hostName: room.hostName,
    createdAt: room.createdAt,
    nowPlaying: room.nowPlaying,
    playback: room.playback,
    queue: room.queue,
    shuffle: Boolean(room.shuffle),
    participants: publicParticipants(room),
    playlistVotes: playlistVotes.listPublic(room.code, onlineUserIds(room.code)),
    serverTime: Date.now(),
  };
}

function broadcastState(room) {
  io.to(channel(room.code)).emit('state', roomState(room));
}

function broadcastPlayback(room) {
  io.to(channel(room.code)).emit('playback', {
    ...room.playback,
    serverTime: Date.now(),
  });
}

function emitLocalizedNotice(room, key, params, message) {
  io.to(channel(room.code)).emit('notice', { key, params, message });
}

function emitLocalizedNoticeToOthers(socket, room, key, params, message) {
  socket.to(channel(room.code)).emit('notice', { key, params, message });
}

function commitApprovedPlaylist(room, vote) {
  const wasEmpty = !room.nowPlaying;
  const hadResumeIntent = Boolean(room.resumeOnHostReconnect || room.playback.playing);
  const enriched = vote.tracks.map((track) => ({
    ...track,
    addedBy: vote.proposedBy,
    addedByName: vote.proposedByName,
  }));
  const result = store.addItems(room, enriched);
  if (result.added.length > 0) {
    store.recordPlaylistVotePassed();
  }
  if (wasEmpty && result.added.length > 0 && !isUserOnline(room.code, room.hostId)) {
    if (hadResumeIntent) room.resumeOnHostReconnect = true;
    store.setPlayback(room, {
      playing: false,
      position: 0,
      preserveResumeOnHostReconnect: hadResumeIntent,
    });
  }
  if (vote.provider === 'soundcloud' && result.added.length > 0 && roomNeedsSoundCloudPlaylistBackfill(room)) {
    void migrateRoomSoundCloudPlaylists(room.code);
  }
  return {
    addedCount: result.added.length,
    skippedCount: result.skipped,
    items: result.added,
    notice: result.added.length > 0
      ? {
          key: 'playlistVoteAccepted',
          params: { title: vote.title, count: result.added.length },
          message: `Playlist approved: added ${result.added.length} ${result.added.length === 1 ? 'track' : 'tracks'} from ${vote.title}.`,
        }
      : {
          key: 'playlistVoteAllQueued',
          params: { title: vote.title },
          message: `Playlist approved, but every track from ${vote.title} is already in the queue.`,
        },
  };
}

function reconcilePlaylistVotes(room) {
  const resolved = playlistVotes.reconcile(room.code, onlineUserIds(room.code));
  const notices = [];
  for (const item of resolved) {
    if (item.outcome === 'accepted') {
      const commit = commitApprovedPlaylist(room, item.vote);
      notices.push(commit.notice);
    } else if (item.outcome === 'rejected') {
      notices.push({
        key: 'playlistVoteRejected',
        params: { title: item.vote.title },
        message: `Playlist declined: ${item.vote.title} was not added.`,
      });
    }
  }
  return notices;
}

function flushNotices(room, notices) {
  for (const notice of notices) {
    emitLocalizedNotice(room, notice.key, notice.params, notice.message);
  }
}

function clearHostTimer(code) {
  const timer = hostTimers.get(code);
  if (timer) {
    clearTimeout(timer);
    hostTimers.delete(code);
  }
}

function clearHostFreezeTimer(code) {
  const timer = hostFreezeTimers.get(code);
  if (timer) {
    clearTimeout(timer);
    hostFreezeTimers.delete(code);
  }
}

function freezePlayback(room) {
  clearHostFreezeTimer(room.code);
  if (!room.playback.playing) return;
  const elapsed = (Date.now() - room.playback.at) / 1000;
  room.playback = {
    playing: false,
    position: Math.max(0, room.playback.position + Math.max(0, elapsed)),
    at: Date.now(),
  };
  room.resumeOnHostReconnect = true;
  store.touch(room);
  broadcastPlayback(room);
}

function scheduleHostFreeze(code, delayMs = HOST_FREEZE_GRACE_MS) {
  clearHostFreezeTimer(code);
  const room = store.get(code);
  if (!room || !room.playback.playing || isUserOnline(code, room.hostId)) return;
  if (delayMs <= 0) {
    freezePlayback(room);
    return;
  }
  const timer = setTimeout(() => {
    hostFreezeTimers.delete(code);
    const current = store.get(code);
    if (!current || isUserOnline(code, current.hostId)) return;
    freezePlayback(current);
  }, delayMs);
  timer.unref?.();
  hostFreezeTimers.set(code, timer);
}

function scheduleHostTransfer(code) {
  clearHostTimer(code);
  const timer = setTimeout(() => {
    hostTimers.delete(code);
    const room = store.get(code);
    if (!room || isUserOnline(code, room.hostId)) return;

    const candidates = [...getPresence(code).values()]
      .filter((entry) => entry.sockets.size > 0)
      .sort((a, b) => a.joinedAt - b.joinedAt);

    if (candidates.length === 0) return;

    clearHostFreezeTimer(code);
    const shouldResume = Boolean(room.resumeOnHostReconnect || room.playback.playing);
    const next = candidates[0];
    if (!next.activeHostSocketId || !next.sockets.has(next.activeHostSocketId)) {
      next.activeHostSocketId = next.sockets.values().next().value || null;
      next.lastActiveHostUpdateAt = Date.now();
    }
    room.hostId = next.userId;
    room.hostName = next.name;
    room.resumeOnHostReconnect = false;
    if (shouldResume && room.nowPlaying && !room.playback.playing) {
      store.setPlayback(room, { playing: true, position: room.playback.position });
    } else {
      store.touch(room);
    }
    broadcastState(room);
    emitLocalizedNotice(room, 'hostAutoAssigned', { name: next.name, userId: next.userId }, `${next.name} is now the host.`);
  }, HOST_GRACE_MS);
  timer.unref?.();
  hostTimers.set(code, timer);
}

function socketContext(socket) {
  const { code, userId } = socket.data || {};
  if (!code || !userId) return null;
  const room = store.get(code);
  const entry = presence.get(code)?.get(userId);
  if (!room || !entry || !entry.sockets.has(socket.id)) return null;
  const isHost = room.hostId === userId;
  return {
    room,
    userId,
    name: entry.name,
    entry,
    isHost,
    isPrimaryHostSocket: Boolean(
      isHost && (!entry.activeHostSocketId || entry.activeHostSocketId === socket.id || entry.sockets.size <= 1),
    ),
  };
}

function expireHeldPresence(code, userId) {
  const map = presence.get(code);
  const entry = map?.get(userId);
  if (!entry) return;
  const liveBeforeExpire = countLiveListeners();
  if (liveBeforeExpire > 0) {
    store.recordListenersSnapshot(liveBeforeExpire);
  }
  clearEntryHold(entry);
  if (entry.sockets.size > 0) return;

  map.delete(userId);
  if (map.size === 0) presence.delete(code);

  const room = store.get(code);
  if (!room) return;

  if (room.hostId === userId && !isUserOnline(code, userId)) {
    freezePlayback(room);
    scheduleHostTransfer(code);
  }

  const notices = reconcilePlaylistVotes(room);
  broadcastState(room);
  flushNotices(room, notices);
}

function attachSocket(socket, room, { userId, name }) {
  const oldCode = socket.data?.code;
  const oldUserId = socket.data?.userId;
  if (oldCode && (oldCode !== room.code || (oldUserId && oldUserId !== userId))) {
    if (socket.data) socket.data.holdOnDisconnect = 0;
    detachSocket(socket);
  }

  socket.data = { code: room.code, userId, holdOnDisconnect: 0 };
  const map = getPresence(room.code);
  let entry = map.get(userId);
  if (entry) {
    clearEntryHold(entry);
    entry.name = name;
    entry.sockets.add(socket.id);
    if (!entry.activeHostSocketId || !entry.sockets.has(entry.activeHostSocketId)) {
      entry.activeHostSocketId = socket.id;
      entry.lastActiveHostUpdateAt = Date.now();
    }
  } else {
    entry = {
      userId,
      name,
      sockets: new Set([socket.id]),
      activeHostSocketId: socket.id,
      lastActiveHostUpdateAt: Date.now(),
      joinedAt: Date.now(),
      heldUntil: 0,
      holdTimer: null,
    };
    map.set(userId, entry);
  }
  playlistVotes.renameUser(room.code, userId, name);

  socket.join(channel(room.code));
  if (room.hostId === userId) {
    room.hostName = name;
    clearHostFreezeTimer(room.code);
    clearHostTimer(room.code);
    if (room.resumeOnHostReconnect) {
      room.resumeOnHostReconnect = false;
      if (room.nowPlaying) {
        store.setPlayback(room, { playing: true, position: room.playback.position });
        broadcastPlayback(room);
      }
    }
  } else if (!isUserOnline(room.code, room.hostId)) {
    scheduleHostTransfer(room.code);
  }
  const notices = reconcilePlaylistVotes(room);
  store.recordListenersSnapshot(countLiveListeners());
  store.touch(room);
  return notices;
}

function detachSocket(socket) {
  const { code, userId, holdOnDisconnect } = socket.data || {};
  socket.data = {};
  if (!code || !userId) return;
  const liveBeforeDetach = countLiveListeners();
  if (liveBeforeDetach > 0) {
    store.recordListenersSnapshot(liveBeforeDetach);
  }
  socket.leave(channel(code));

  const map = presence.get(code);
  const entry = map?.get(userId);
  let held = false;
  if (entry) {
    entry.sockets.delete(socket.id);
    if (entry.activeHostSocketId === socket.id) {
      entry.activeHostSocketId = entry.sockets.values().next().value || null;
      entry.lastActiveHostUpdateAt = Date.now();
    }
    if (entry.sockets.size === 0) {
      if (holdOnDisconnect && Date.now() <= holdOnDisconnect && store.get(code)) {
        held = true;
        clearEntryHold(entry);
        entry.heldUntil = Date.now() + PRESENCE_HOLD_MS;
        entry.holdTimer = setTimeout(() => {
          expireHeldPresence(code, userId);
        }, PRESENCE_HOLD_MS);
        entry.holdTimer.unref?.();
      } else {
        clearEntryHold(entry);
        map.delete(userId);
      }
    }
  }
  if (map && map.size === 0) presence.delete(code);

  const room = store.get(code);
  if (!room) return;

  if (held) return;

  if (room.hostId === userId && !isUserOnline(code, userId)) {
    scheduleHostFreeze(code);
    scheduleHostTransfer(code);
  }

  const notices = reconcilePlaylistVotes(room);
  broadcastState(room);
  flushNotices(room, notices);
}

io.on('connection', (socket) => {
  const recentSearches = [];
  const SEARCH_WINDOW_MS = 10_000;
  const SEARCH_MAX_PER_WINDOW = 20;

  socket.on('join', (payload, ack) => {
    const respond = typeof ack === 'function' ? ack : () => {};
    const code = normalizeCode(payload?.code);
    const name = cleanName(payload?.name);
    const userId = cleanUserId(payload?.userId);
    const room = store.get(code);
    if (!room) return respond({ ok: false, error: 'This room no longer exists.' });
    if (!name) return respond({ ok: false, error: 'Please choose a name first.' });
    if (!userId) return respond({ ok: false, error: 'Something went wrong. Please reload.' });

    const notices = attachSocket(socket, room, { userId, name });

    respond({ ok: true, state: roomState(room) });
    broadcastState(room);
    flushNotices(room, notices);
    return undefined;
  });

  socket.on('presence:hold', (payload, ack) => {
    const respond = typeof ack === 'function' ? ack : () => {};
    const ctx = socketContext(socket);
    if (!ctx) return respond({ ok: false });
    socket.data.holdOnDisconnect = Date.now() + PRESENCE_HOLD_MS;
    return respond({ ok: true });
  });

  socket.on('user:rename', (payload, ack) => {
    const respond = typeof ack === 'function' ? ack : () => {};
    const ctx = socketContext(socket);
    const name = cleanName(payload?.name);
    if (!ctx) return respond({ ok: false, error: 'You are not in this room.' });
    if (!name) return respond({ ok: false, error: 'Please choose a name.' });

    const entry = presence.get(ctx.room.code)?.get(ctx.userId);
    if (entry) entry.name = name;
    if (ctx.room.hostId === ctx.userId) {
      ctx.room.hostName = name;
      store.touch(ctx.room);
    }
    playlistVotes.renameUser(ctx.room.code, ctx.userId, name);
    broadcastState(ctx.room);
    return respond({ ok: true });
  });

  socket.on('search:youtube', async (payload, ack) => {
    const respond = typeof ack === 'function' ? ack : () => {};
    const ctx = socketContext(socket);
    if (!ctx) return respond({ ok: false, error: 'Reconnect and try again.' });

    const { room: initialRoom } = ctx;
    const query = typeof payload?.query === 'string'
      ? payload.query.slice(0, 1024).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120)
      : '';
    if (!query) {
      return respond({ ok: false, error: 'Type something to search YouTube.' });
    }

    const now = Date.now();
    while (recentSearches.length > 0 && now - recentSearches[0] >= SEARCH_WINDOW_MS) {
      recentSearches.shift();
    }
    if (recentSearches.length >= SEARCH_MAX_PER_WINDOW) {
      return respond({ ok: false, error: 'Too many searches at once. Wait a second and try again.' });
    }
    recentSearches.push(now);

    try {
      const result = process.env.JUKEBOX_MEDIA_FIXTURES === '1'
        ? fixtureYouTubeSearch(query, 6)
        : await searchYouTubeVideos(query, { limit: 6 });

      const activeCtx = socketContext(socket);
      if (!activeCtx || activeCtx.room.code !== initialRoom.code) {
        return respond({ ok: false, error: 'You left the room.' });
      }
      if (result?.ok) {
        store.recordYoutubeSearch();
      }
      return respond(result);
    } catch (error) {
      console.error('[search:youtube]', error);
      return respond({ ok: false, error: "Couldn't search YouTube right now. Try again in a moment." });
    }
  });

  socket.on('queue:add', async (payload, ack) => {
    const respond = typeof ack === 'function' ? ack : () => {};
    const ctx = socketContext(socket);
    if (!ctx) return respond({ ok: false, error: 'Reconnect and try again.' });

    const { room: initialRoom } = ctx;
    const url = typeof payload?.url === 'string' ? payload.url.trim().slice(0, 4096) : '';
    const candidate = parseMediaUrl(url);
    if (!candidate) {
      return respond({ ok: false, error: 'Paste a YouTube or SoundCloud link.' });
    }

    try {
      const meta = await fetchMediaMeta(candidate);
      if (!meta.ok) {
        return respond({ ok: false, error: meta.error || 'That link is private, removed, or unavailable.' });
      }
      const activeCtx = socketContext(socket);
      if (!activeCtx || activeCtx.room.code !== initialRoom.code) {
        return respond({ ok: false, error: 'You left the room.' });
      }
      const { room, userId, name } = activeCtx;

      if (meta.kind === 'playlist') {
        if (
          meta.provider === 'soundcloud'
          && Array.isArray(meta.tracks)
          && meta.tracks.some((track) => track.drmOnly)
        ) {
          return respond({
            ok: false,
            error: 'This SoundCloud playlist contains DRM-protected tracks and cannot be added as a playlist right now. Add individual tracks or a YouTube playlist instead.',
          });
        }

        const freshTracks = store.filterFreshItems(room, meta.tracks);
        if (freshTracks.length === 0) {
          return respond({ ok: false, error: 'Every track in that playlist is already in the queue.' });
        }

        const proposal = playlistVotes.propose(
          room.code,
          {
            provider: meta.provider,
            playlistId: meta.playlistId,
            sourceUrl: meta.sourceUrl,
            title: meta.title,
            author: meta.author,
            thumbnail: meta.thumbnail,
            tracks: freshTracks,
            proposedBy: userId,
            proposedByName: name,
          },
          onlineUserIds(room.code),
        );
        if (!proposal.ok) {
          return respond({ ok: false, error: proposal.error });
        }

        if (proposal.outcome === 'accepted') {
          const commit = commitApprovedPlaylist(room, proposal.vote);
          broadcastState(room);
          return respond({
            ok: true,
            kind: 'playlist',
            status: 'added',
            title: meta.title,
            addedCount: commit.addedCount,
            skippedCount: commit.skippedCount,
          });
        }

        broadcastState(room);
        emitLocalizedNoticeToOthers(
          socket,
          room,
          'playlistVoteStarted',
          { title: meta.title },
          `Vote started to add ${meta.title}.`,
        );
        return respond({
          ok: true,
          kind: 'playlist',
          status: 'voting',
          title: meta.title,
          vote: proposal.publicVote,
        });
      }

      if (store.hasSource(room, meta.provider, meta.sourceId)) {
        return respond({ ok: false, error: "That's already in the queue." });
      }

      const confirmDrm = Boolean(payload?.confirmDrm);
      let prematchedPlaylistId = '';
      let prematchedPlaylistIndex = null;
      let peerPlaylistUpdates = [];

      if (!confirmDrm && meta.provider === 'soundcloud' && meta.embedUrl) {
        const drmInfo = meta.drmOnly
          ? { drmOnly: true, durationSec: 0 }
          : await inspectSoundCloudTrackDrm(meta.sourceId);
        if (drmInfo.drmOnly) {
          const existingItems = [
            ...(room.nowPlaying ? [room.nowPlaying] : []),
            ...room.queue,
          ];
          const hasExistingSoundCloud = existingItems.some(
            (entry) => entry?.provider === 'soundcloud' && Boolean(entry.embedUrl),
          );
          if (hasExistingSoundCloud) {
            const pendingId = '__pending_drm_check__';
            const matches = await backfillSoundCloudPlaylistMeta([
              ...existingItems,
              {
                id: pendingId,
                provider: 'soundcloud',
                sourceId: meta.sourceId,
                embedUrl: meta.embedUrl,
              },
            ]);
            const selfMatch = matches.find((entry) => entry.itemId === pendingId);
            if (selfMatch) {
              prematchedPlaylistId = selfMatch.playlistId;
              prematchedPlaylistIndex = selfMatch.playlistIndex;
              peerPlaylistUpdates = matches.filter((entry) => entry.itemId !== pendingId);
            }
          }

          if (!prematchedPlaylistId) {
            const existingYtIds = new Set(
              existingItems
                .filter((entry) => entry?.provider === 'youtube' && entry.sourceId)
                .map((entry) => entry.sourceId),
            );
            const suggestion = process.env.JUKEBOX_MEDIA_FIXTURES === '1'
              ? fixtureYouTubeSuggestion(meta.sourceUrl, existingYtIds)
              : await searchYouTubeMatch({
                  title: meta.title,
                  author: meta.author,
                  durationSec: drmInfo.durationSec,
                  excludeIds: existingYtIds,
                });

            const latestCtx = socketContext(socket);
            if (!latestCtx || latestCtx.room.code !== initialRoom.code) {
              return respond({ ok: false, error: 'You left the room.' });
            }
            if (store.hasSource(latestCtx.room, meta.provider, meta.sourceId)) {
              return respond({ ok: false, error: "That's already in the queue." });
            }

            return respond({
              ok: true,
              kind: 'confirm-drm',
              url,
              title: meta.title,
              author: meta.author,
              suggestion,
            });
          }

          const latestCtx = socketContext(socket);
          if (!latestCtx || latestCtx.room.code !== initialRoom.code) {
            return respond({ ok: false, error: 'You left the room.' });
          }
          if (store.hasSource(latestCtx.room, meta.provider, meta.sourceId)) {
            return respond({ ok: false, error: "That's already in the queue." });
          }
        }
      }

      const wasEmpty = !room.nowPlaying;
      const hadResumeIntent = Boolean(room.resumeOnHostReconnect || room.playback.playing);
      if (peerPlaylistUpdates.length > 0) {
        store.applySoundCloudPlaylistMeta(room, peerPlaylistUpdates);
      }
      const result = store.addItem(room, {
        provider: meta.provider,
        sourceId: meta.sourceId,
        sourceUrl: meta.sourceUrl,
        embedUrl: meta.embedUrl,
        thumbnail: meta.thumbnail,
        playlistId: prematchedPlaylistId,
        playlistIndex: prematchedPlaylistIndex,
        title: meta.title,
        author: meta.author,
        addedBy: userId,
        addedByName: name,
      });
      if (!result.ok) return respond({ ok: false, error: result.error });

      if (wasEmpty && !isUserOnline(room.code, room.hostId)) {
        if (hadResumeIntent) room.resumeOnHostReconnect = true;
        store.setPlayback(room, {
          playing: false,
          position: 0,
          preserveResumeOnHostReconnect: hadResumeIntent,
        });
      }

      broadcastState(room);
      if (meta.provider === 'soundcloud' && roomNeedsSoundCloudPlaylistBackfill(room)) {
        void migrateRoomSoundCloudPlaylists(room.code);
      }
      return respond({ ok: true, kind: 'track', item: result.item });
    } catch (error) {
      console.error('[queue:add]', error);
      return respond({ ok: false, error: 'Something went wrong while adding that link.' });
    }
  });

  socket.on('playlist:vote', (payload, ack) => {
    const respond = typeof ack === 'function' ? ack : () => {};
    const ctx = socketContext(socket);
    if (!ctx) return respond({ ok: false, error: 'Reconnect and try again.' });

    const voteId = typeof payload?.voteId === 'string' ? payload.voteId : '';
    const choice = payload?.vote === 'yes' ? 'yes' : payload?.vote === 'no' ? 'no' : '';
    if (!voteId || !choice) {
      return respond({ ok: false, error: 'Invalid vote.' });
    }

    const res = playlistVotes.castVote(
      ctx.room.code,
      voteId,
      ctx.userId,
      choice,
      onlineUserIds(ctx.room.code),
    );
    if (!res.ok) return respond({ ok: false, error: res.error });

    if (res.outcome === 'accepted') {
      const commit = commitApprovedPlaylist(ctx.room, res.vote);
      broadcastState(ctx.room);
      flushNotices(ctx.room, [commit.notice]);
      return respond({
        ok: true,
        outcome: 'accepted',
        addedCount: commit.addedCount,
        skippedCount: commit.skippedCount,
      });
    }

    if (res.outcome === 'rejected') {
      broadcastState(ctx.room);
      emitLocalizedNotice(
        ctx.room,
        'playlistVoteRejected',
        { title: res.vote.title },
        `Playlist declined: ${res.vote.title} was not added.`,
      );
      return respond({ ok: true, outcome: 'rejected' });
    }

    if (res.changed) {
      broadcastState(ctx.room);
    }
    return respond({ ok: true, outcome: 'open', vote: res.publicVote });
  });

  socket.on('queue:remove', (payload, ack) => {
    const respond = typeof ack === 'function' ? ack : () => {};
    const ctx = socketContext(socket);
    if (!ctx) return respond({ ok: false });
    const itemId = typeof payload?.itemId === 'string' ? payload.itemId : '';
    const { room, userId, isHost } = ctx;
    const item = room.queue.find((entry) => entry.id === itemId)
      || (room.nowPlaying?.id === itemId ? room.nowPlaying : null);
    if (!item) return respond({ ok: false, error: 'That video is already gone.' });
    if (!isHost && item.addedBy !== userId) {
      return respond({ ok: false, error: 'Only the host can remove videos they did not add.' });
    }
    const hadResumeIntent = Boolean(room.resumeOnHostReconnect || room.playback.playing);
    const removed = store.removeItem(room, itemId);
    if (removed.removed === 'current' && room.nowPlaying && !isUserOnline(room.code, room.hostId)) {
      if (hadResumeIntent) room.resumeOnHostReconnect = true;
      store.setPlayback(room, {
        playing: false,
        position: 0,
        preserveResumeOnHostReconnect: hadResumeIntent,
      });
    }
    broadcastState(room);
    return respond({ ok: true });
  });

  socket.on('queue:reorder', (payload, ack) => {
    const respond = typeof ack === 'function' ? ack : () => {};
    const ctx = socketContext(socket);
    if (!ctx) return respond({ ok: false });
    const order = Array.isArray(payload?.order) ? payload.order : null;
    if (!order) return respond({ ok: false, error: 'That queue order was invalid.' });
    if (!store.reorderQueue(ctx.room, order)) {
      return respond({ ok: false, error: 'The queue changed while you were dragging. Try again.' });
    }
    broadcastState(ctx.room);
    return respond({ ok: true, shuffle: Boolean(ctx.room.shuffle) });
  });

  socket.on('queue:shuffle', (payload, ack) => {
    const respond = typeof ack === 'function' ? ack : () => {};
    const ctx = socketContext(socket);
    if (!ctx) return respond({ ok: false });
    store.setShuffle(ctx.room, Boolean(payload?.enabled));
    broadcastState(ctx.room);
    return respond({ ok: true, shuffle: Boolean(ctx.room.shuffle) });
  });

  socket.on('queue:play', (payload, ack) => {
    const respond = typeof ack === 'function' ? ack : () => {};
    const ctx = socketContext(socket);
    if (!ctx) return respond({ ok: false });
    if (!ctx.isHost) return respond({ ok: false, error: 'Only the host can change what is playing.' });
    ctx.entry.activeHostSocketId = socket.id;
    ctx.entry.lastActiveHostUpdateAt = Date.now();
    const itemId = typeof payload?.itemId === 'string' ? payload.itemId : '';
    if (!store.playNow(ctx.room, itemId)) {
      return respond({ ok: false, error: 'That video is no longer in the queue.' });
    }
    broadcastState(ctx.room);
    return respond({ ok: true });
  });

  socket.on('playback:update', (payload) => {
    const ctx = socketContext(socket);
    if (!ctx || !ctx.isHost) return;
    const now = Date.now();
    if (payload?.explicit === true) {
      ctx.entry.activeHostSocketId = socket.id;
      ctx.entry.lastActiveHostUpdateAt = now;
    } else if (!ctx.isPrimaryHostSocket) {
      const primarySilent = now - (ctx.entry.lastActiveHostUpdateAt || 0) >= HOST_PRIMARY_STALE_MS;
      if (payload?.playing === true && primarySilent) {
        ctx.entry.activeHostSocketId = socket.id;
        ctx.entry.lastActiveHostUpdateAt = now;
      } else {
        return;
      }
    } else {
      ctx.entry.lastActiveHostUpdateAt = now;
    }
    const expectedItemId = typeof payload?.itemId === 'string' && payload.itemId ? payload.itemId : '';
    if (expectedItemId && ctx.room.nowPlaying?.id !== expectedItemId) return;
    const position = Number(payload?.position);
    store.setPlayback(ctx.room, {
      playing: Boolean(payload?.playing),
      position: Number.isFinite(position) ? position : 0,
    });
    broadcastPlayback(ctx.room);
  });

  socket.on('playback:skip', (payload, ack) => {
    const respond = typeof ack === 'function' ? ack : () => {};
    const ctx = socketContext(socket);
    if (!ctx) return respond({ ok: false });
    if (!ctx.isHost) return respond({ ok: false, error: 'Only the host can skip.' });
    ctx.entry.activeHostSocketId = socket.id;
    ctx.entry.lastActiveHostUpdateAt = Date.now();
    const expectedItemId = typeof payload?.itemId === 'string' && payload.itemId ? payload.itemId : '';
    if (expectedItemId && ctx.room.nowPlaying?.id !== expectedItemId) {
      return respond({ ok: true, stale: true, playing: ctx.room.nowPlaying?.title || null });
    }
    const next = store.advance(ctx.room);
    broadcastState(ctx.room);
    return respond({ ok: true, playing: next?.title || null });
  });

  socket.on('host:claim', (payload, ack) => {
    const respond = typeof ack === 'function' ? ack : () => {};
    const ctx = socketContext(socket);
    if (!ctx) return respond({ ok: false });
    if (ctx.room.hostId === ctx.userId) {
      return respond({ ok: true, alreadyHost: true });
    }
    if (isUserOnline(ctx.room.code, ctx.room.hostId)) {
      return respond({ ok: false, error: 'The host is still here.' });
    }

    clearHostFreezeTimer(ctx.room.code);
    clearHostTimer(ctx.room.code);
    const shouldResume = Boolean(ctx.room.resumeOnHostReconnect || ctx.room.playback.playing);
    ctx.entry.activeHostSocketId = socket.id;
    ctx.entry.lastActiveHostUpdateAt = Date.now();
    ctx.room.hostId = ctx.userId;
    ctx.room.hostName = ctx.name;
    ctx.room.resumeOnHostReconnect = false;
    if (shouldResume && ctx.room.nowPlaying && !ctx.room.playback.playing) {
      store.setPlayback(ctx.room, { playing: true, position: ctx.room.playback.position });
    } else {
      store.touch(ctx.room);
    }
    broadcastState(ctx.room);
    emitLocalizedNotice(ctx.room, 'hostClaimed', { name: ctx.name, userId: ctx.userId }, `${ctx.name} took over as host.`);
    return respond({ ok: true });
  });

  socket.on('disconnect', () => {
    detachSocket(socket);
  });
});

const cleanup = setInterval(() => {
  const removed = store.prune();
  if (removed > 0) {
    for (const code of [...presence.keys()]) {
      if (!store.get(code)) {
        clearRoomHolds(code);
        presence.delete(code);
        clearHostFreezeTimer(code);
        clearHostTimer(code);
        playlistVotes.clearRoom(code);
      }
    }
    for (const code of [...playlistVotes.byRoom.keys()]) {
      if (!store.get(code)) {
        playlistVotes.clearRoom(code);
      }
    }
  }
}, 30 * 60_000);
cleanup.unref?.();

const listenerPeakSample = setInterval(() => {
  const live = countLiveListeners();
  if (live > 0) {
    store.recordListenersSnapshot(live);
  }
}, 60_000);
listenerPeakSample.unref?.();

let shuttingDown = false;
server.listen(PORT, HOST, () => {
  console.log(`Jukebox room service listening on http://${HOST}:${PORT}`);
  void migrateLoadedRoomsSoundCloudPlaylists();
});

async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`\n${signal} received, saving rooms...`);
  clearInterval(cleanup);
  clearInterval(listenerPeakSample);
  const liveAtShutdown = countLiveListeners();
  if (liveAtShutdown > 0) {
    store.recordListenersSnapshot(liveAtShutdown);
  }
  for (const code of [...hostFreezeTimers.keys()]) clearHostFreezeTimer(code);
  for (const code of [...hostTimers.keys()]) clearHostTimer(code);
  for (const code of [...presence.keys()]) clearRoomHolds(code);
  playlistVotes.clearAll();
  try {
    await store.saveNow();
  } catch (error) {
    console.error(`Could not save rooms: ${error.message}`);
  }
  io.close();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1500).unref();
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
