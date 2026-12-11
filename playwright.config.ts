import path from 'node:path';

import { defineConfig, devices } from '@playwright/test';

const PORT = Number(process.env.E2E_PORT ?? 3510);
const ROOM_PORT = Number(process.env.E2E_ROOM_PORT ?? 3501);
const baseURL = `http://127.0.0.1:${PORT}`;
const roomsFile = path.resolve(import.meta.dirname, '.playwright', `rooms-${PORT}.json`);

export default defineConfig({
  testDir: './e2e',
  testMatch: '**/*.e2e.ts',
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 2 : 0,
  // One room file, one room service: parallel workers would share state.
  workers: 1,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',

  use: {
    baseURL,
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    launchOptions: {
      args: ['--mute-audio'],
    },
  },

  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    { name: 'mobile', use: { ...devices['Pixel 7'] } },
  ],

  webServer: {
    // Build once, then run the launcher that owns both Next and the room
    // service. Test mode skips the real YouTube and SoundCloud players; the
    // queue, permissions and socket contract still run against the server.
    command: `rm -f ${roomsFile} && bun run build && node scripts/run-local.mjs --port ${PORT} --room-port ${ROOM_PORT}`,
    url: baseURL,
    reuseExistingServer: false,
    timeout: 240_000,
    env: {
      NODE_ENV: 'production',
      JUKEBOX_TEST_MODE: '1',
      ROOMS_FILE: roomsFile,
      JUKEBOX_MEDIA_FIXTURES: '1',
      ROOM_HOST_GRACE_MS: '1500',
      ROOM_PORT: String(ROOM_PORT),
    },
  },
});
