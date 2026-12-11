export const $ = (selector, root = document) => root.querySelector(selector);
export const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

const USER_KEY = 'jukebox:user-id';
const NAME_KEY = 'jukebox:name';

let memoryUserId = '';
let memoryName = '';

function safeStorageGet(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeStorageSet(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Storage can be blocked in private or embedded contexts.
  }
}

function generateUserId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  }
  return `jb-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

export function userId() {
  let id = safeStorageGet(USER_KEY) || memoryUserId;
  if (!id) {
    id = generateUserId();
    safeStorageSet(USER_KEY, id);
  }
  memoryUserId = id;
  return id;
}

export function loadName() {
  const stored = safeStorageGet(NAME_KEY);
  return (stored ?? memoryName).trim().slice(0, 24);
}

export function saveName(name) {
  const clean = String(name || '').trim().slice(0, 24);
  memoryName = clean;
  safeStorageSet(NAME_KEY, clean);
}

export function initials(name) {
  const parts = String(name || '?').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  const first = Array.from(parts[0])[0] || '';
  const last = parts.length > 1 ? Array.from(parts[parts.length - 1])[0] || '' : '';
  return (first + last).toUpperCase();
}

const AVATAR_SWATCHES = [
  { bg: 'oklch(80.25% 0.120 226.5)', fg: 'oklch(17% 0.014 265)' },
  { bg: 'oklch(81.18% 0.091 6.3)', fg: 'oklch(17% 0.014 265)' },
  { bg: 'oklch(98.6% 0.006 245)', fg: 'oklch(17% 0.014 265)' },
  { bg: 'oklch(80% 0.085 262)', fg: 'oklch(17% 0.014 265)' },
  { bg: 'oklch(87% 0.062 4)', fg: 'oklch(17% 0.014 265)' },
  { bg: 'oklch(87.5% 0.078 224)', fg: 'oklch(17% 0.014 265)' },
  { bg: 'oklch(82% 0.075 316)', fg: 'oklch(17% 0.014 265)' },
  { bg: 'oklch(94.5% 0.026 6)', fg: 'oklch(17% 0.014 265)' },
];

export function avatarColors(name) {
  let hash = 0;
  const text = String(name || '');
  for (let i = 0; i < text.length; i += 1) {
    hash = (hash * 31 + text.charCodeAt(i)) >>> 0;
  }
  const swatch = AVATAR_SWATCHES[hash % AVATAR_SWATCHES.length];
  return {
    bg: swatch.bg,
    fg: swatch.fg,
    ring: 'oklch(17% 0.014 265)',
  };
}

export function formatTime(seconds) {
  const value = Number(seconds);
  if (!Number.isFinite(value) || value < 0) return '0:00';
  const total = Math.floor(value);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hours > 0) return `${hours}:${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  return `${minutes}:${String(secs).padStart(2, '0')}`;
}

export function toast(message, { error = false, duration = 3600 } = {}) {
  const stack = $('#toast-stack');
  if (!stack) return;
  const node = document.createElement('div');
  node.className = `toast${error ? ' toast--error' : ''}`;
  node.setAttribute('role', 'status');
  node.textContent = message;
  stack.append(node);

  requestAnimationFrame(() => node.classList.add('is-visible'));
  setTimeout(() => {
    node.classList.remove('is-visible');
    setTimeout(() => node.remove(), 300);
  }, duration);
}

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Clipboard API needs a secure context; fall back for plain http.
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.append(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    return ok;
  } catch {
    return false;
  }
}

export function icon(name, size = 20) {
  const paths = {
    play: '<path d="M8 5.5v13l11-6.5-11-6.5Z" fill="currentColor" stroke="none"/>',
    pause: '<path d="M8 5v14M16 5v14" stroke-width="2.4"/>',
    cloud: '<path d="M17.5 18.5H7a4 4 0 0 1-.6-7.96A6 6 0 0 1 18 9.5a4.5 4.5 0 0 1-.5 9Z"/>',
    grip: '<circle cx="8" cy="5" r="1.4" fill="currentColor" stroke="none"/><circle cx="16" cy="5" r="1.4" fill="currentColor" stroke="none"/><circle cx="8" cy="12" r="1.4" fill="currentColor" stroke="none"/><circle cx="16" cy="12" r="1.4" fill="currentColor" stroke="none"/><circle cx="8" cy="19" r="1.4" fill="currentColor" stroke="none"/><circle cx="16" cy="19" r="1.4" fill="currentColor" stroke="none"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
    close: '<path d="m6 6 12 12M18 6 6 18"/>',
    skip: '<path d="M5 5l10 7-10 7V5Z"/><path d="M19 5v14"/>',
    volume: '<path d="M11 5 6.5 9H3v6h3.5L11 19V5Z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M18 6a8.5 8.5 0 0 1 0 12"/>',
    mute: '<path d="M11 5 6.5 9H3v6h3.5L11 19V5Z"/><path d="m16 9 5 6M21 9l-5 6"/>',
    link: '<path d="M10 13a5 5 0 0 0 7.1 0l2-2a5 5 0 0 0-7.1-7.1l-1.1 1.1"/><path d="M14 11a5 5 0 0 0-7.1 0l-2 2a5 5 0 0 0 7.1 7.1l1.1-1.1"/>',
    arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
    users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.9"/><path d="M16 3.1a4 4 0 0 1 0 7.8"/>',
    crown: '<path d="m3 8 4.5 3L12 4l4.5 7L21 8l-2 11H5L3 8Z"/>',
    check: '<path d="m5 12 5 5L20 7"/>',
    mini: '<rect x="3" y="4" width="18" height="16" rx="2"/><rect x="11" y="11" width="7" height="6" rx="1" fill="currentColor" stroke="none"/>',
    pip: '<path d="M21 9V6a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h5"/><rect x="12" y="12" width="9" height="7" rx="1.5"/>',
    expand: '<path d="M15 3h6v6"/><path d="M9 21H3v-6"/><path d="M21 3l-7 7"/><path d="M3 21l7-7"/>',
  };
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name] || ''}</svg>`;
}

