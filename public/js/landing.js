import { $, loadName, saveName, userId } from './lib.js';
import { t } from './i18n.js';
import { extractRoomCode, extractRoomCodeFromClipboard } from './link-parser.js';

function matchRoomLink() {
  const match = location.search.match(/[?&]code=([a-z0-9]{4,8})/i);
  return match ? match[1].toUpperCase() : '';
}

function initLanding() {
  const form = $('#entry-form');
  const nameInput = $('#display-name');
  const codeInput = $('#room-code');
  const errorEl = $('#landing-error');
  const createBtn = $('#create-btn');
  const joinBtn = $('#join-btn');

  if (!form || !nameInput || !codeInput || !errorEl || !createBtn || !joinBtn) return;
  if (form.dataset.jbBound === '1') return;
  form.dataset.jbBound = '1';

  // The landing form posts to the API and then redirects; the redirect has to
  // land in the same language the visitor is reading.
  const currentLocalePrefix = () => {
    const lang = document.documentElement.lang || 'en';
    return lang === 'en' ? '' : `/${lang}`;
  };

  const savedName = loadName();
  if (savedName && !nameInput.value) nameInput.value = savedName;

  // Do not focus a field on load: it steals the first tab stop from the skip
  // link and pops the on-screen keyboard on phones before anyone has tapped.
  // Focus only after the visitor taps the entry card itself, never a control.
  function preferredField() {
    if (!loadName() && !nameInput.value.trim()) return nameInput;
    return matchRoomLink() ? nameInput : codeInput;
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

  const presetCode = matchRoomLink();
  if (presetCode && !codeInput.value) codeInput.value = presetCode;

  nameInput.addEventListener('input', clearError);

  codeInput.addEventListener('paste', (event) => {
    const extracted = extractRoomCodeFromClipboard(event.clipboardData);
    if (extracted.length === 6) {
      event.preventDefault();
      codeInput.value = extracted;
      clearError();
    }
  });

  codeInput.addEventListener('input', () => {
    const raw = codeInput.value;
    const normalized = extractRoomCode(raw, { allowPartial: true });
    if (normalized) {
      if (raw !== normalized) codeInput.value = normalized;
    } else if (/^[A-Za-z0-9\s-]{0,8}$/.test(raw)) {
      const compact = raw.replace(/[^a-z0-9]/gi, '').toUpperCase().slice(0, 6);
      if (raw !== compact) codeInput.value = compact;
    }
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

    const localePrefix = currentLocalePrefix();

    if (intent === 'join') {
      const code = extractRoomCode(codeInput.value, { allowPartial: false });
      if (code.length !== 6) {
        showError(t('badCode'));
        codeInput.focus();
        return;
      }
      codeInput.value = code;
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
}

initLanding();
window.addEventListener('jukebox:vanilla-mount', (event) => {
  if (event?.detail?.src === '/js/landing.js') {
    initLanding();
  }
});
