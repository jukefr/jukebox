export type Theme = 'light' | 'dark';

export const THEME_STORAGE_KEY = 'jukebox:theme';
export const THEME_CHANGE_EVENT = 'jukebox:theme-change';

export const THEME_COLORS: Record<Theme, string> = {
  light: '#f1f5f8',
  dark: '#0d1018',
};

/**
 * Blocking inline script run inside `<head>` before first paint.
 * Reads the explicit user preference from localStorage (falling back to
 * `prefers-color-scheme: dark`), applies `data-theme` on `<html>`, and syncs
 * `<meta name="theme-color">` if present.
 */
export const THEME_BOOT_SCRIPT =
  `(function(){try{var k='${THEME_STORAGE_KEY}',d=document.documentElement,s=null;` +
  `try{s=localStorage.getItem(k)}catch(e){}` +
  `var explicit=s==='dark'||s==='light';` +
  `var dark=false;if(!explicit){try{dark=!!(window.matchMedia&&window.matchMedia('(prefers-color-scheme: dark)').matches)}catch(e){}}` +
  `var t=explicit?s:(dark?'dark':'light');` +
  `d.setAttribute('data-theme',t);` +
  `if(explicit){var c=t==='dark'?'${THEME_COLORS.dark}':'${THEME_COLORS.light}';` +
  `var ms=document.querySelectorAll('meta[name="theme-color"]');` +
  `for(var i=0;i<ms.length;i++)ms[i].setAttribute('content',c)}` +
  `}catch(e){}})();`;

export function parseTheme(value: unknown): Theme | null {
  if (value === 'light' || value === 'dark') return value;
  return null;
}

export function resolveTheme(stored: unknown, prefersDark: boolean): Theme {
  return parseTheme(stored) ?? (prefersDark ? 'dark' : 'light');
}

function safeLocalStorage(
  win: { localStorage?: Storage } | null | undefined = typeof window !== 'undefined' ? window : null,
): Storage | null {
  if (!win) return null;
  try {
    return win.localStorage ?? null;
  } catch {
    return null;
  }
}

export function readStoredTheme(
  storage?: Pick<Storage, 'getItem'> | null,
): Theme | null {
  const target = storage === undefined ? safeLocalStorage() : storage;
  if (!target) return null;
  try {
    return parseTheme(target.getItem(THEME_STORAGE_KEY));
  } catch {
    return null;
  }
}

export function writeStoredTheme(
  theme: Theme,
  storage?: Pick<Storage, 'setItem'> | null,
): boolean {
  const target = storage === undefined ? safeLocalStorage() : storage;
  if (!target) return false;
  try {
    target.setItem(THEME_STORAGE_KEY, theme);
    return true;
  } catch {
    return false;
  }
}

export function systemPrefersDark(
  win: Pick<Window, 'matchMedia'> | null | undefined = typeof window !== 'undefined'
    ? window
    : null,
): boolean {
  if (!win || typeof win.matchMedia !== 'function') return false;
  try {
    return Boolean(win.matchMedia('(prefers-color-scheme: dark)').matches);
  } catch {
    return false;
  }
}

export function syncThemeColorMeta(
  doc: Pick<Document, 'querySelectorAll'> | null | undefined,
  resolved: Theme,
  hasExplicitPreference: boolean,
): void {
  if (!doc) return;
  const metas = doc.querySelectorAll('meta[name="theme-color"]');
  for (const meta of metas) {
    if (hasExplicitPreference) {
      meta.setAttribute('content', THEME_COLORS[resolved]);
      continue;
    }
    const media = meta.getAttribute('media') || '';
    if (media.includes('prefers-color-scheme: dark')) {
      meta.setAttribute('content', THEME_COLORS.dark);
    } else if (media.includes('prefers-color-scheme: light')) {
      meta.setAttribute('content', THEME_COLORS.light);
    } else {
      meta.setAttribute('content', THEME_COLORS[resolved]);
    }
  }
}

type ApplyThemeOptions = {
  persist?: boolean;
  explicit?: boolean;
  doc?: Document | null;
  win?: Window | null;
  storage?: Pick<Storage, 'getItem' | 'setItem'> | null;
};

let activeObserver: MutationObserver | null = null;
let sessionOverride: Theme | null = null;
const listeners = new Set<() => void>();
let teardownGlobalListeners: (() => void) | null = null;

function notifyListeners(): void {
  for (const listener of listeners) {
    listener();
  }
}

function dispatchThemeChange(win: Window | null | undefined, theme: Theme): void {
  if (!win || typeof win.dispatchEvent !== 'function' || typeof CustomEvent !== 'function') return;
  win.dispatchEvent(new CustomEvent(THEME_CHANGE_EVENT, { detail: { theme } }));
}

function setDocumentThemeAttr(doc: Document, theme: Theme): void {
  if (doc.documentElement.getAttribute('data-theme') !== theme) {
    doc.documentElement.setAttribute('data-theme', theme);
    // Drain mutations synchronously so our MutationObserver never re-fires for
    // internal theme writes in the microtask queue.
    if (typeof document !== 'undefined' && doc === document) {
      activeObserver?.takeRecords();
    }
  }
}

export function applyTheme(theme: Theme, options: ApplyThemeOptions = {}): Theme {
  const usingDefaultEnv =
    options.doc === undefined && options.win === undefined && options.storage === undefined;
  const doc = options.doc !== undefined ? options.doc : typeof document !== 'undefined' ? document : null;
  const win = options.win !== undefined ? options.win : typeof window !== 'undefined' ? window : null;
  const storage =
    options.storage !== undefined ? options.storage : safeLocalStorage(win);
  const persist = options.persist ?? false;

  if (persist) {
    const persisted = writeStoredTheme(theme, storage);
    if (usingDefaultEnv) {
      sessionOverride = persisted ? null : theme;
    }
  } else if (usingDefaultEnv) {
    if (options.explicit === false) {
      sessionOverride = null;
    } else if (options.explicit === true && readStoredTheme(storage) === null) {
      sessionOverride = theme;
    }
  }

  const hasExplicit =
    options.explicit ??
    (persist || readStoredTheme(storage) !== null || (usingDefaultEnv && sessionOverride !== null));

  if (doc?.documentElement) {
    setDocumentThemeAttr(doc, theme);
    syncThemeColorMeta(doc, theme, hasExplicit);
  }

  notifyListeners();
  dispatchThemeChange(win, theme);
  return theme;
}

export function getThemeSnapshot(): Theme {
  if (typeof document === 'undefined') return 'light';
  const attr = parseTheme(document.documentElement.getAttribute('data-theme'));
  if (attr) return attr;
  return resolveTheme(readStoredTheme() ?? sessionOverride, systemPrefersDark());
}

export function getServerThemeSnapshot(): Theme {
  return 'light';
}

export function toggleTheme(): Theme {
  const current = getThemeSnapshot();
  const next: Theme = current === 'dark' ? 'light' : 'dark';
  return applyTheme(next, { persist: true, explicit: true });
}

function syncFromEnvironment(): void {
  if (typeof document === 'undefined' || typeof window === 'undefined') return;
  const explicitTheme = readStoredTheme() ?? sessionOverride;
  const resolved = resolveTheme(explicitTheme, systemPrefersDark());
  const currentAttr = parseTheme(document.documentElement.getAttribute('data-theme'));
  if (currentAttr !== resolved) {
    applyTheme(resolved, { persist: false, explicit: explicitTheme !== null });
  } else {
    syncThemeColorMeta(document, resolved, explicitTheme !== null);
  }
}

function attachGlobalListeners(): () => void {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return () => {};
  }

  const explicitTheme = readStoredTheme() ?? sessionOverride;
  const currentAttr = parseTheme(document.documentElement.getAttribute('data-theme'));
  const resolved = currentAttr ?? resolveTheme(explicitTheme, systemPrefersDark());
  if (!currentAttr) {
    document.documentElement.setAttribute('data-theme', resolved);
  }
  syncThemeColorMeta(document, resolved, explicitTheme !== null);

  const onStorage = (event: StorageEvent) => {
    if (event.key !== null && event.key !== THEME_STORAGE_KEY) return;
    sessionOverride = null;
    syncFromEnvironment();
  };

  const onPageShow = (event: PageTransitionEvent) => {
    if (event.persisted) {
      syncFromEnvironment();
    }
  };

  const mediaQuery =
    typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-color-scheme: dark)')
      : null;

  const onMediaChange = () => {
    if (readStoredTheme() !== null || sessionOverride !== null) return;
    syncFromEnvironment();
  };

  const observer =
    typeof MutationObserver !== 'undefined'
      ? new MutationObserver(() => {
          const next = getThemeSnapshot();
          const hasOverride =
            readStoredTheme() !== null ||
            sessionOverride !== null ||
            next !== (systemPrefersDark() ? 'dark' : 'light');
          syncThemeColorMeta(document, next, hasOverride);
          notifyListeners();
          dispatchThemeChange(window, next);
        })
      : null;

  activeObserver = observer;

  window.addEventListener('storage', onStorage);
  window.addEventListener('pageshow', onPageShow);
  if (mediaQuery) {
    if (typeof mediaQuery.addEventListener === 'function') {
      mediaQuery.addEventListener('change', onMediaChange);
    } else if (typeof mediaQuery.addListener === 'function') {
      mediaQuery.addListener(onMediaChange);
    }
  }
  observer?.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-theme'],
  });

  return () => {
    window.removeEventListener('storage', onStorage);
    window.removeEventListener('pageshow', onPageShow);
    if (mediaQuery) {
      if (typeof mediaQuery.removeEventListener === 'function') {
        mediaQuery.removeEventListener('change', onMediaChange);
      } else if (typeof mediaQuery.removeListener === 'function') {
        mediaQuery.removeListener(onMediaChange);
      }
    }
    observer?.disconnect();
    if (activeObserver === observer) {
      activeObserver = null;
    }
  };
}

export function subscribeTheme(listener: () => void): () => void {
  listeners.add(listener);
  if (listeners.size === 1 && !teardownGlobalListeners) {
    teardownGlobalListeners = attachGlobalListeners();
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && teardownGlobalListeners) {
      teardownGlobalListeners();
      teardownGlobalListeners = null;
    }
  };
}
