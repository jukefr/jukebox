import { describe, expect, test } from 'bun:test';
import { portRooms } from '../scripts/port-rooms.mjs';

const NOW = 1_800_000_000_000;

type PortedRoom = {
  code: string;
  name: string;
  hostName: string;
  createdAt: number;
  updatedAt: number;
  nowPlaying: { sourceId: string; title: string } | null;
  playback: { playing: boolean; position: number; at: number };
  queue: { sourceId: string }[];
  shuffle: boolean;
};
type PortResult = { rooms: PortedRoom[]; skipped: { code: string; reason: string }[] };

/** portRooms is plain JS, so the test states the shape it expects back. */
const port = (source: unknown, now = NOW): PortResult => portRooms(source, now) as PortResult;

function kateboxRoom(overrides = {}) {
  return {
    code: 'TP2RMV',
    name: "Kate's room",
    hostId: '5ab32b1e-3aa5-41b2-9e4a-867d23dd9ab8',
    hostName: 'Kate',
    createdAt: NOW - 30 * 24 * 60 * 60 * 1000,
    // Older than the 48 hour TTL: without a refresh the store drops it on load.
    updatedAt: NOW - 100 * 60 * 60 * 1000,
    nowPlaying: {
      id: 'f2054274-b3a2-4a27-aea5-28e39c55cfcc',
      provider: 'youtube',
      sourceId: 'aG_ev8SaJPQ',
      sourceUrl: 'https://www.youtube.com/watch?v=aG_ev8SaJPQ',
      embedUrl: '',
      thumbnail: 'https://i.ytimg.com/vi/aG_ev8SaJPQ/mqdefault.jpg',
      title: '2 hours of silence',
      author: 'Totofamere',
      addedBy: '5ab32b1e-3aa5-41b2-9e4a-867d23dd9ab8',
      addedByName: 'Kate',
      addedAt: NOW - 120_000,
    },
    playback: { playing: true, position: 5964.49, at: NOW - 60_000 },
    queue: [],
    shuffle: false,
    shuffleBackup: [],
    resumeOnHostReconnect: false,
    ...overrides,
  };
}

describe('portRooms', () => {
  test('keeps the code, name and host so the old link still works', () => {
    const { rooms } = port({ version: 1, rooms: [kateboxRoom()] });
    expect(rooms).toHaveLength(1);
    expect(rooms[0].code).toBe('TP2RMV');
    expect(rooms[0].name).toBe("Kate's room");
    expect(rooms[0].hostName).toBe('Kate');
    expect(rooms[0].nowPlaying?.sourceId).toBe('aG_ev8SaJPQ');
  });

  test('refreshes updatedAt so the 48 hour prune does not drop the room on load', () => {
    const { rooms } = port({ version: 1, rooms: [kateboxRoom()] });
    expect(rooms[0].updatedAt).toBe(NOW);
    expect(rooms[0].createdAt).toBe(NOW - 30 * 24 * 60 * 60 * 1000);
  });

  test('advances a playing anchor to the port moment', () => {
    const source = kateboxRoom();
    const elapsed = NOW - source.playback.at;
    const { rooms } = port({ version: 1, rooms: [source] });
    expect(rooms[0].playback.playing).toBe(true);
    expect(rooms[0].playback.position).toBeCloseTo(5964.49 + elapsed / 1000, 3);
    expect(rooms[0].playback.at).toBe(NOW);
  });

  test('caps the advanced position at the server ceiling', () => {
    const source = kateboxRoom({ playback: { playing: true, position: 0, at: NOW - 20 * 60 * 60 * 1000 } });
    const { rooms } = port({ version: 1, rooms: [source] });
    expect(rooms[0].playback.position).toBe(60 * 60 * 12);
  });

  test('pauses a room that was paused, without moving it', () => {
    const source = kateboxRoom({ playback: { playing: false, position: 42, at: NOW - 5_000 } });
    const { rooms } = port({ version: 1, rooms: [source] });
    expect(rooms[0].playback).toEqual({ playing: false, position: 42, at: NOW });
  });

  test('keeps the queue and shuffle state', () => {
    const queued = {
      provider: 'youtube',
      sourceId: 'dQw4w9WgXcQ',
      title: 'Next',
      addedBy: '5ab32b1e-3aa5-41b2-9e4a-867d23dd9ab8',
      addedByName: 'Kate',
      addedAt: NOW - 120_000,
    };
    const { rooms } = port({ version: 1, rooms: [kateboxRoom({ queue: [queued], shuffle: true })] });
    expect(rooms[0].queue).toHaveLength(1);
    expect(rooms[0].queue[0].sourceId).toBe('dQw4w9WgXcQ');
    expect(rooms[0].shuffle).toBe(true);
  });

  test('skips a room whose current video no longer validates instead of loading a broken player', () => {
    const source = kateboxRoom({ nowPlaying: { provider: 'youtube', sourceId: 'too-short' } });
    const { rooms, skipped } = port({ version: 1, rooms: [source] });
    expect(rooms).toHaveLength(0);
    expect(skipped[0].code).toBe('TP2RMV');
    expect(skipped[0].reason).toContain('not a playable');
  });

  test('skips a room with no code and reports it', () => {
    const { rooms, skipped } = port({ version: 1, rooms: [{ name: 'nameless' }] });
    expect(rooms).toHaveLength(0);
    expect(skipped[0].code).toBe('(no code)');
  });

  test('tolerates a file with no rooms', () => {
    expect(port({})).toEqual({ rooms: [], skipped: [] });
    expect(port(null)).toEqual({ rooms: [], skipped: [] });
  });
});
