import { randomUUID } from 'node:crypto';

export const DEFAULT_VOTE_TTL_MS = 60_000;
export const MAX_ACTIVE_VOTES_PER_ROOM = 5;

/**
 * Compute strict-majority voting status against the set of users currently
 * logged into the room.
 *
 * Strict majority (> 50%): `needed = Math.floor(eligibleCount / 2) + 1`.
 * - 1 user:  needs 1 yes
 * - 2 users: needs 2 yes (1 no makes majority impossible -> rejected)
 * - 3 users: needs 2 yes (2 no makes majority impossible -> rejected)
 * - 4 users: needs 3 yes (2 no / tie makes majority impossible -> rejected)
 * - 5 users: needs 3 yes (3 no makes majority impossible -> rejected)
 */
export function evaluateTally(votesMap, onlineUserIds) {
  const online = onlineUserIds instanceof Set ? onlineUserIds : new Set(onlineUserIds || []);
  const eligibleCount = online.size;
  if (eligibleCount === 0) {
    return {
      status: 'empty',
      eligibleCount: 0,
      needed: 1,
      yesCount: 0,
      noCount: 0,
      activeVotes: {},
    };
  }

  const needed = Math.floor(eligibleCount / 2) + 1;
  let yesCount = 0;
  let noCount = 0;
  const activeVotes = {};

  for (const userId of online) {
    const choice = votesMap?.get(userId);
    if (choice === 'yes') {
      yesCount += 1;
      activeVotes[userId] = 'yes';
    } else if (choice === 'no') {
      noCount += 1;
      activeVotes[userId] = 'no';
    }
  }

  let status = 'open';
  if (yesCount >= needed) {
    status = 'accepted';
  } else if (eligibleCount - noCount < needed) {
    status = 'rejected';
  }

  return {
    status,
    eligibleCount,
    needed,
    yesCount,
    noCount,
    activeVotes,
  };
}

function serializeVote(entry, tally) {
  return {
    id: entry.id,
    provider: entry.provider,
    playlistId: entry.playlistId,
    sourceUrl: entry.sourceUrl,
    title: entry.title,
    author: entry.author,
    thumbnail: entry.thumbnail,
    trackCount: entry.tracks.length,
    previewTitles: entry.tracks.slice(0, 3).map((track) => track.title),
    proposedBy: entry.proposedBy,
    proposedByName: entry.proposedByName,
    createdAt: entry.createdAt,
    expiresAt: entry.expiresAt,
    yesCount: tally.yesCount,
    noCount: tally.noCount,
    eligibleCount: tally.eligibleCount,
    needed: tally.needed,
    votes: tally.activeVotes,
  };
}

export class PlaylistVoteManager {
  constructor({
    ttlMs = DEFAULT_VOTE_TTL_MS,
    maxPerRoom = MAX_ACTIVE_VOTES_PER_ROOM,
    onExpire = (_code, _vote) => {},
  } = {}) {
    this.ttlMs = Number.isFinite(ttlMs) && ttlMs > 0 ? ttlMs : DEFAULT_VOTE_TTL_MS;
    this.maxPerRoom = Number.isFinite(maxPerRoom) && maxPerRoom > 0 ? maxPerRoom : MAX_ACTIVE_VOTES_PER_ROOM;
    this.onExpire = typeof onExpire === 'function' ? onExpire : () => {};
    /** code -> Map<voteId, voteEntry> */
    this.byRoom = new Map();
  }

  #roomMap(code, create = false) {
    let map = this.byRoom.get(code);
    if (!map && create) {
      map = new Map();
      this.byRoom.set(code, map);
    }
    return map;
  }

  #removeEntry(code, voteId) {
    const map = this.byRoom.get(code);
    if (!map) return null;
    const entry = map.get(voteId);
    if (!entry) return null;
    if (entry.timer) {
      clearTimeout(entry.timer);
      entry.timer = null;
    }
    map.delete(voteId);
    if (map.size === 0) this.byRoom.delete(code);
    return entry;
  }

  propose(code, proposal, onlineUserIds) {
    const online = onlineUserIds instanceof Set ? onlineUserIds : new Set(onlineUserIds || []);
    if (!proposal?.proposedBy || !online.has(proposal.proposedBy)) {
      return { ok: false, error: 'You are not in this room.' };
    }
    if (!proposal.provider || !proposal.playlistId) {
      return { ok: false, error: 'That playlist could not be queued.' };
    }
    if (!Array.isArray(proposal.tracks) || proposal.tracks.length === 0) {
      return { ok: false, error: 'That playlist has no new tracks to add.' };
    }

    const existing = this.#roomMap(code, false);
    if (existing) {
      for (const item of existing.values()) {
        if (item.provider === proposal.provider && item.playlistId === proposal.playlistId) {
          return { ok: false, error: 'A vote for this playlist is already open.' };
        }
      }
      if (existing.size >= this.maxPerRoom) {
        return { ok: false, error: 'Too many playlist votes are open right now. Finish one first.' };
      }
    }

    const now = Date.now();
    const votes = new Map([[proposal.proposedBy, 'yes']]);
    const entry = {
      id: randomUUID(),
      provider: proposal.provider,
      playlistId: proposal.playlistId,
      sourceUrl: proposal.sourceUrl || '',
      title: proposal.title || 'Playlist',
      author: proposal.author || '',
      thumbnail: proposal.thumbnail || '',
      tracks: proposal.tracks,
      proposedBy: proposal.proposedBy,
      proposedByName: proposal.proposedByName || 'Someone',
      createdAt: now,
      expiresAt: now + this.ttlMs,
      votes,
      timer: null,
    };

    const tally = evaluateTally(votes, online);
    if (tally.status === 'accepted') {
      return {
        ok: true,
        outcome: 'accepted',
        vote: entry,
        publicVote: serializeVote(entry, tally),
        tally,
      };
    }

    const roomMap = this.#roomMap(code, true);
    entry.timer = setTimeout(() => {
      const removed = this.#removeEntry(code, entry.id);
      if (removed) this.onExpire(code, removed);
    }, this.ttlMs);
    entry.timer.unref?.();
    roomMap.set(entry.id, entry);

    return {
      ok: true,
      outcome: 'open',
      vote: entry,
      publicVote: serializeVote(entry, tally),
      tally,
    };
  }

  castVote(code, voteId, userId, choice, onlineUserIds) {
    if (choice !== 'yes' && choice !== 'no') {
      return { ok: false, error: 'Invalid vote.' };
    }
    const online = onlineUserIds instanceof Set ? onlineUserIds : new Set(onlineUserIds || []);
    if (!online.has(userId)) {
      return { ok: false, error: 'You are not in this room.' };
    }

    const map = this.byRoom.get(code);
    const entry = map?.get(voteId);
    if (!entry) {
      return { ok: false, error: 'That playlist vote has already ended.' };
    }

    const changed = entry.votes.get(userId) !== choice;
    entry.votes.set(userId, choice);
    const tally = evaluateTally(entry.votes, online);

    if (tally.status !== 'open') {
      this.#removeEntry(code, voteId);
      return {
        ok: true,
        outcome: tally.status,
        changed,
        vote: entry,
        publicVote: serializeVote(entry, tally),
        tally,
      };
    }

    return {
      ok: true,
      outcome: 'open',
      changed,
      vote: entry,
      publicVote: serializeVote(entry, tally),
      tally,
    };
  }

  reconcile(code, onlineUserIds) {
    const map = this.byRoom.get(code);
    if (!map || map.size === 0) return [];

    const online = onlineUserIds instanceof Set ? onlineUserIds : new Set(onlineUserIds || []);
    const resolved = [];

    for (const entry of [...map.values()]) {
      const tally = evaluateTally(entry.votes, online);
      if (tally.status !== 'open') {
        this.#removeEntry(code, entry.id);
        resolved.push({ outcome: tally.status, vote: entry, tally });
      }
    }

    return resolved;
  }

  renameUser(code, userId, name) {
    const map = this.byRoom.get(code);
    if (!map) return false;
    let changed = false;
    for (const entry of map.values()) {
      if (entry.proposedBy === userId) {
        entry.proposedByName = name;
        changed = true;
      }
    }
    return changed;
  }

  listPublic(code, onlineUserIds) {
    const map = this.byRoom.get(code);
    if (!map || map.size === 0) return [];
    const online = onlineUserIds instanceof Set ? onlineUserIds : new Set(onlineUserIds || []);
    return [...map.values()]
      .sort((a, b) => a.createdAt - b.createdAt)
      .map((entry) => serializeVote(entry, evaluateTally(entry.votes, online)));
  }

  clearRoom(code) {
    const map = this.byRoom.get(code);
    if (!map) return;
    for (const entry of map.values()) {
      if (entry.timer) {
        clearTimeout(entry.timer);
        entry.timer = null;
      }
    }
    this.byRoom.delete(code);
  }

  clearAll() {
    for (const code of [...this.byRoom.keys()]) {
      this.clearRoom(code);
    }
  }
}
