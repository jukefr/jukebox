import { describe, expect, test } from 'bun:test';
import { rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { MAX_QUEUE, RoomStore } from '../server/rooms.js';

type RoomItem = {
  id: string;
  sourceId: string;
};

type RoomShape = {
  code: string;
  nowPlaying: RoomItem | null;
  queue: RoomItem[];
  playback: { playing: boolean; position: number; at: number };
};

function makeVideoId(index: number) {
  return `vid${String(index).padStart(8, '0')}`;
}

describe('RoomStore queue limits and playback', () => {
  test('removes the old 100-item playlist cap and supports large queues', () => {
    expect(MAX_QUEUE).toBe(Infinity);
    const store = new RoomStore(path.join(os.tmpdir(), `jukebox-rooms-mem-${process.pid}.json`));
    const room = store.create({ hostId: 'host-12345678', hostName: 'Host' }) as unknown as RoomShape;

    for (let i = 0; i < 220; i += 1) {
      const id = makeVideoId(i);
      const res = store.addItem(room, {
        provider: 'youtube',
        sourceId: id,
        sourceUrl: `https://www.youtube.com/watch?v=${id}`,
        embedUrl: '',
        thumbnail: `https://i.ytimg.com/vi/${id}/mqdefault.jpg`,
        title: `Track ${i}`,
        author: 'Artist',
        addedBy: 'host-12345678',
        addedByName: 'Host',
      });
      expect(res.ok).toBe(true);
    }

    expect(room.nowPlaying?.sourceId).toBe(makeVideoId(0));
    expect(room.queue).toHaveLength(219);

    // Duplicates are still rejected even with a large queue.
    const dup = store.addItem(room, {
      provider: 'youtube',
      sourceId: makeVideoId(150),
      sourceUrl: `https://www.youtube.com/watch?v=${makeVideoId(150)}`,
      embedUrl: '',
      thumbnail: '',
      title: 'Duplicate',
      author: 'Artist',
      addedBy: 'host-12345678',
      addedByName: 'Host',
    });
    expect(dup.ok).toBe(false);

    // Shuffle and restore preserve all 219 queued tracks.
    const originalOrder = room.queue.map((item) => item.id);
    store.setShuffle(room, true);
    expect(room.queue).toHaveLength(219);
    store.setShuffle(room, false);
    expect(room.queue.map((item) => item.id)).toEqual(originalOrder);

    // Reorder works on large queues.
    const reversed = [...originalOrder].reverse();
    expect(store.reorderQueue(room, reversed)).toBe(true);
    expect(room.queue[0].id).toBe(reversed[0]);
  });

  test('does not cap long stream playback positions at 12 hours', () => {
    const store = new RoomStore(path.join(os.tmpdir(), `jukebox-rooms-pos-${process.pid}.json`));
    const room = store.create({ hostId: 'host-12345678', hostName: 'Host' });
    store.addItem(room, {
      provider: 'youtube',
      sourceId: makeVideoId(1),
      sourceUrl: `https://www.youtube.com/watch?v=${makeVideoId(1)}`,
      embedUrl: '',
      thumbnail: '',
      title: '24h mix',
      author: 'DJ',
      addedBy: 'host-12345678',
      addedByName: 'Host',
    });

    const twentyHours = 20 * 60 * 60;
    store.setPlayback(room, { playing: true, position: twentyHours });
    expect(room.playback.position).toBe(twentyHours);

    store.setPlayback(room, { playing: false, position: -5 });
    expect(room.playback.position).toBe(0);

    store.setPlayback(room, { playing: false, position: Number.NaN });
    expect(room.playback.position).toBe(0);
  });

  test('persists and reloads rooms with more than 100 tracks', async () => {
    const file = path.join(os.tmpdir(), `jukebox-rooms-persist-${process.pid}-${Date.now()}.json`);
    try {
      const store = new RoomStore(file);
      const room = store.create({ hostId: 'host-12345678', hostName: 'Host' });
      for (let i = 0; i < 130; i += 1) {
        const id = makeVideoId(i);
        store.addItem(room, {
          provider: 'youtube',
          sourceId: id,
          sourceUrl: `https://www.youtube.com/watch?v=${id}`,
          embedUrl: '',
          thumbnail: '',
          title: `Track ${i}`,
          author: 'Artist',
          addedBy: 'host-12345678',
          addedByName: 'Host',
        });
      }
      await store.saveNow();

      const reloaded = new RoomStore(file);
      await reloaded.load();
      const loadedRoom = reloaded.get(room.code) as unknown as RoomShape | null;
      expect(loadedRoom).not.toBeNull();
      expect(loadedRoom?.nowPlaying?.sourceId).toBe(makeVideoId(0));
      expect(loadedRoom?.queue).toHaveLength(129);
    } finally {
      await rm(file, { force: true });
    }
  });
});
