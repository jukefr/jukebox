#!/usr/bin/env node
/**
 * Port a Katebox rooms.json into Jukebox's room file.
 *
 * Jukebox's room store is a port of Katebox's, so the shape is the same and
 * `reviveRoom` already validates both. The differences this handles are time:
 *
 * - `updatedAt` is refreshed, because the store prunes rooms untouched for 48
 *   hours at load and a file copied over days later would vanish immediately.
 * - a playing anchor is advanced to the port moment, so a room that was paused
 *   mid-video resumes where the listeners left it instead of rewinding to the
 *   timestamp of the copy.
 * - rooms whose current video no longer validates are dropped rather than
 *   loaded as a broken player.
 *
 * Usage:
 *   node scripts/port-rooms.mjs <katebox-rooms.json> [--out data/rooms.json]
 *   node scripts/port-rooms.mjs <katebox-rooms.json> --now 1795894014195
 *
 * Anything it cannot port is reported, never silently merged.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { reviveRoom } from '../server/rooms.js';

const MAX_POSITION = 60 * 60 * 12;

/**
 * @param {unknown} source parsed Katebox rooms.json
 * @param {number} now the port moment, injected so this is testable
 * @returns {{ rooms: object[], skipped: { code: string, reason: string }[] }}
 */
export function portRooms(source, now = Date.now()) {
  const rooms = [];
  const skipped = [];
  const entries = Array.isArray(source?.rooms) ? source.rooms : [];

  for (const entry of entries) {
    const room = reviveRoom(entry);
    if (!room) {
      skipped.push({
        code: typeof entry?.code === 'string' ? entry.code : '(no code)',
        reason: 'the room could not be revived',
      });
      continue;
    }

    // A room with a current video the validator rejected would load as an
    // empty player, which looks like data loss on the page. Say so instead.
    if (entry?.nowPlaying && !room.nowPlaying) {
      skipped.push({ code: room.code, reason: 'the current video is not a playable YouTube or SoundCloud item' });
      continue;
    }

    if (room.playback.playing && room.nowPlaying) {
      const elapsed = Math.max(0, (now - room.playback.at) / 1000);
      room.playback = {
        playing: true,
        position: Math.min(room.playback.position + elapsed, MAX_POSITION),
        at: now,
      };
    } else {
      room.playback = { ...room.playback, playing: false, at: now };
    }

    room.updatedAt = now;
    rooms.push(room);
  }

  const seen = new Set();
  const deduped = [];
  for (const room of rooms) {
    if (seen.has(room.code)) {
      skipped.push({ code: room.code, reason: 'a later room reused this code' });
      continue;
    }
    seen.add(room.code);
    deduped.push(room);
  }

  return { rooms: deduped, skipped };
}

async function main(argv) {
  const args = argv.slice(2);
  const positional = [];
  let out = 'data/rooms.json';
  let now = Date.now();

  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === '--out') {
      out = args[i + 1];
      i += 1;
    } else if (args[i] === '--now') {
      now = Number(args[i + 1]);
      i += 1;
    } else {
      positional.push(args[i]);
    }
  }

  const [input] = positional;
  if (!input || !out) {
    console.error('usage: node scripts/port-rooms.mjs <katebox-rooms.json> [--out data/rooms.json] [--now <ms>]');
    process.exit(1);
  }

  if (!Number.isFinite(now)) {
    console.error('--now must be a millisecond timestamp');
    process.exit(1);
  }

  const source = JSON.parse(await fs.readFile(input, 'utf8'));
  const { rooms, skipped } = portRooms(source, now);

  await fs.mkdir(path.dirname(out), { recursive: true });
  await fs.writeFile(out, `${JSON.stringify({ version: 1, rooms }, null, 0)}\n`);

  for (const room of rooms) {
    console.log(`ported ${room.code} · ${room.name} · host ${room.hostName} · ${room.nowPlaying ? room.nowPlaying.title : 'nothing playing'}`);
  }
  for (const skip of skipped) {
    console.warn(`skipped ${skip.code}: ${skip.reason}`);
  }
  console.log(`${rooms.length} room(s) written to ${out}`);
}

if (import.meta.main) {
  await main(process.argv);
}
