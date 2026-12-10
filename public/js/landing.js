import { $, loadName, saveName, userId } from './lib.js';
import { t } from './i18n.js';

// The landing form posts to the API and then redirects; the redirect has to
// land in the same language the visitor is reading.
const lang = document.documentElement.lang || 'en';
const localePrefix = lang === 'en' ? '' : `/${lang}`;

const form = $('#entry-form');
const nameInput = $('#display-name');
const codeInput = $('#room-code');
const errorEl = $('#landing-error');
const createBtn = $('#create-btn');
const joinBtn = $('#join-btn');

const savedName = loadName();
if (savedName) nameInput.value = savedName;

// Do not focus a field on load: it steals the first tab stop from the skip
// link and pops the on-screen keyboard on phones before anyone has tapped.
// Focus only after the visitor taps the entry card itself, never a control.
function preferredField() {
  if (!savedName) return nameInput;
  return matchRoomLink(location.search) ? nameInput : codeInput;
}

form.addEventListener('pointerdown', (event) => {
  if (event.target.closest('input, button, a, label, select, textarea, summary')) return;
  preferredField().focus();
});

function showError(message) {
  errorEl.textContent = message;
  errorEl.hidden = false;
}

function clearError() {
  errorEl.hidden = true;
  errorEl.textContent = '';
}

function normalizeCode(raw) {
  const linkMatch = String(raw).match(/\/r\/([a-z0-9]{4,8})/i);
  if (linkMatch) return linkMatch[1].toUpperCase();
  return String(raw).replace(/[^a-z0-9]/gi, '').toUpperCase().slice(0, 6);
}

function matchRoomLink() {
  const match = location.search.match(/[?&]code=([a-z0-9]{4,8})/i);
  return match ? match[1].toUpperCase() : '';
}

const presetCode = matchRoomLink();
if (presetCode) codeInput.value = presetCode;

nameInput.addEventListener('input', clearError);
codeInput.addEventListener('input', () => {
  const normalized = normalizeCode(codeInput.value);
  if (codeInput.value !== normalized) codeInput.value = normalized;
  clearError();
});

codeInput.addEventListener('keydown', (event) => {
  if (event.key !== 'Enter') return;
  event.preventDefault();
  joinBtn.click();
});

let submitting = false;

async function submitEntry(intent) {
  if (submitting) return;
  clearError();

  const name = nameInput.value.replace(/\s+/g, ' ').trim().slice(0, 24);
  if (!name) {
    showError(t('nameRequired'));
    nameInput.focus();
    return;
  }

  saveName(name);

  if (intent === 'join') {
    const code = normalizeCode(codeInput.value);
    if (code.length !== 6) {
      showError(t('badCode'));
      codeInput.focus();
      return;
    }
    location.href = `${localePrefix}/r/${code}`;
    return;
  }

  submitting = true;
  createBtn.classList.add('is-loading');
  joinBtn.disabled = true;

  try {
    const response = await fetch('/api/rooms', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name, userId: userId() }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.code) {
      throw new Error(data.error || t('createFailed'));
    }
    location.href = `${localePrefix}/r/${data.code}`;
  } catch (error) {
    submitting = false;
    createBtn.classList.remove('is-loading');
    joinBtn.disabled = false;
    showError(error.message || t('serverUnreachable'));
  }
}

form.addEventListener('submit', (event) => {
  event.preventDefault();
  const intent = event.submitter?.value === 'join' ? 'join' : 'create';
  submitEntry(intent);
});

window.__jbLandingReady = true;
if (window.__jbPendingEntrySubmit) {
  const pendingIntent = window.__jbPendingEntrySubmit;
  delete window.__jbPendingEntrySubmit;
  submitEntry(pendingIntent);
}
