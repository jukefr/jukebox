import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'bun:test';

import {
  THEME_BOOT_SCRIPT,
  THEME_CHANGE_EVENT,
  THEME_COLORS,
  THEME_STORAGE_KEY,
  applyTheme,
  parseTheme,
  readStoredTheme,
  resolveTheme,
  syncThemeColorMeta,
  systemPrefersDark,
  writeStoredTheme,
} from './theme';

function makeMeta(media: string | null, content: string) {
  const attrs = new Map<string, string>();
  if (media !== null) attrs.set('media', media);
  attrs.set('content', content);
  return {
    getAttribute(name: string) {
      return attrs.get(name) ?? null;
    },
    setAttribute(name: string, value: string) {
      attrs.set(name, value);
    },
  };
}

function makeFakeDom(options: {
  stored?: string | null;
  throwStorage?: boolean;
  prefersDark?: boolean;
  hasMatchMedia?: boolean;
  throwMatchMedia?: boolean;
} = {}) {
  const htmlAttrs = new Map<string, string>();
  const metas = [
    makeMeta('(prefers-color-scheme: light)', THEME_COLORS.light),
    makeMeta('(prefers-color-scheme: dark)', THEME_COLORS.dark),
  ];
  const store = new Map<string, string>();
  if (typeof options.stored === 'string') {
    store.set(THEME_STORAGE_KEY, options.stored);
  }

  const localStorage = options.throwStorage
    ? {
        getItem() {
          throw new Error('SecurityError');
        },
        setItem() {
          throw new Error('QuotaExceededError');
        },
      }
    : {
        getItem(key: string) {
          return store.has(key) ? store.get(key)! : null;
        },
        setItem(key: string, value: string) {
          store.set(key, String(value));
        },
      };

  const documentElement = {
    getAttribute(name: string) {
      return htmlAttrs.get(name) ?? null;
    },
    setAttribute(name: string, value: string) {
      htmlAttrs.set(name, value);
    },
  };

  const doc = {
    documentElement,
    querySelectorAll(selector: string) {
      return selector === 'meta[name="theme-color"]' ? metas : [];
    },
  };

  const dispatched: Array<{ type: string; detail?: unknown }> = [];
  const win: Record<string, unknown> = {
    dispatchEvent(event: { type: string; detail?: unknown }) {
      dispatched.push(event);
      return true;
    },
  };
  if (options.hasMatchMedia !== false) {
    win.matchMedia = options.throwMatchMedia
      ? () => {
          throw new Error('matchMedia blocked');
        }
      : (query: string) => ({
          matches: query === '(prefers-color-scheme: dark)' ? Boolean(options.prefersDark) : false,
        });
  }

  return { doc, win, localStorage, metas, store, htmlAttrs, dispatched };
}

function extractDeclarations(css: string, anchor: string): string {
  const start = css.indexOf(anchor);
  if (start === -1) throw new Error(`Missing CSS anchor: ${anchor}`);
  const open = css.indexOf('{', start + anchor.length);
  let depth = 0;
  let end = -1;
  for (let i = open; i < css.length; i += 1) {
    if (css[i] === '{') depth += 1;
    else if (css[i] === '}') {
      depth -= 1;
      if (depth === 0) {
        end = i;
        break;
      }
    }
  }
  if (end === -1) throw new Error(`Unclosed CSS block for: ${anchor}`);
  return css
    .slice(open + 1, end)
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .join('\n');
}

describe('theme helpers', () => {
  test('parseTheme accepts only light or dark', () => {
    expect(parseTheme('light')).toBe('light');
    expect(parseTheme('dark')).toBe('dark');
    expect(parseTheme('')).toBeNull();
    expect(parseTheme('DARK')).toBeNull();
    expect(parseTheme('system')).toBeNull();
    expect(parseTheme(null)).toBeNull();
    expect(parseTheme(undefined)).toBeNull();
    expect(parseTheme(42)).toBeNull();
  });

  test('resolveTheme lets explicit storage override system preference', () => {
    expect(resolveTheme('light', true)).toBe('light');
    expect(resolveTheme('dark', false)).toBe('dark');
    expect(resolveTheme(null, true)).toBe('dark');
    expect(resolveTheme(null, false)).toBe('light');
    expect(resolveTheme('garbage', true)).toBe('dark');
    expect(resolveTheme('garbage', false)).toBe('light');
  });

  test('readStoredTheme and writeStoredTheme handle throwing or missing storage', () => {
    const ok = makeFakeDom();
    expect(readStoredTheme(ok.localStorage)).toBeNull();
    expect(writeStoredTheme('dark', ok.localStorage)).toBe(true);
    expect(readStoredTheme(ok.localStorage)).toBe('dark');

    ok.store.set(THEME_STORAGE_KEY, 'not-a-theme');
    expect(readStoredTheme(ok.localStorage)).toBeNull();

    const blocked = makeFakeDom({ throwStorage: true });
    expect(readStoredTheme(blocked.localStorage)).toBeNull();
    expect(writeStoredTheme('dark', blocked.localStorage)).toBe(false);
    expect(readStoredTheme(null)).toBeNull();
    expect(writeStoredTheme('light', null)).toBe(false);
  });

  test('systemPrefersDark handles missing or throwing matchMedia', () => {
    expect(systemPrefersDark({ matchMedia: () => ({ matches: true } as MediaQueryList) })).toBe(true);
    expect(systemPrefersDark({ matchMedia: () => ({ matches: false } as MediaQueryList) })).toBe(false);
    expect(systemPrefersDark(null)).toBe(false);
    expect(
      systemPrefersDark({
        matchMedia() {
          throw new Error('blocked');
        },
      }),
    ).toBe(false);
  });

  test('syncThemeColorMeta overrides on explicit preference and restores for system mode', () => {
    const { doc, metas } = makeFakeDom();

    syncThemeColorMeta(doc as unknown as Document, 'dark', true);
    expect(metas[0].getAttribute('content')).toBe(THEME_COLORS.dark);
    expect(metas[1].getAttribute('content')).toBe(THEME_COLORS.dark);

    syncThemeColorMeta(doc as unknown as Document, 'light', true);
    expect(metas[0].getAttribute('content')).toBe(THEME_COLORS.light);
    expect(metas[1].getAttribute('content')).toBe(THEME_COLORS.light);

    syncThemeColorMeta(doc as unknown as Document, 'dark', false);
    expect(metas[0].getAttribute('content')).toBe(THEME_COLORS.light);
    expect(metas[1].getAttribute('content')).toBe(THEME_COLORS.dark);

    const single = makeMeta(null, THEME_COLORS.light);
    syncThemeColorMeta(
      { querySelectorAll: () => [single] } as unknown as Document,
      'dark',
      false,
    );
    expect(single.getAttribute('content')).toBe(THEME_COLORS.dark);
  });

  test('applyTheme updates DOM, storage, meta, and dispatches change event', () => {
    const env = makeFakeDom();
    applyTheme('dark', {
      persist: true,
      doc: env.doc as unknown as Document,
      win: env.win as unknown as Window,
      storage: env.localStorage,
    });

    expect(env.htmlAttrs.get('data-theme')).toBe('dark');
    expect(env.store.get(THEME_STORAGE_KEY)).toBe('dark');
    expect(env.metas[0].getAttribute('content')).toBe(THEME_COLORS.dark);
    expect(env.dispatched).toHaveLength(1);
    expect(env.dispatched[0].type).toBe(THEME_CHANGE_EVENT);
    expect(env.dispatched[0].detail).toEqual({ theme: 'dark' });
  });
});

describe('THEME_BOOT_SCRIPT', () => {
  function runBoot(options: Parameters<typeof makeFakeDom>[0] = {}) {
    const env = makeFakeDom(options);
    const fn = new Function('window', 'document', 'localStorage', THEME_BOOT_SCRIPT);
    fn(env.win, env.doc, env.localStorage);
    return env;
  }

  test('applies stored dark theme over light OS preference', () => {
    const env = runBoot({ stored: 'dark', prefersDark: false });
    expect(env.htmlAttrs.get('data-theme')).toBe('dark');
    expect(env.metas[0].getAttribute('content')).toBe(THEME_COLORS.dark);
    expect(env.metas[1].getAttribute('content')).toBe(THEME_COLORS.dark);
  });

  test('applies stored light theme over dark OS preference', () => {
    const env = runBoot({ stored: 'light', prefersDark: true });
    expect(env.htmlAttrs.get('data-theme')).toBe('light');
    expect(env.metas[0].getAttribute('content')).toBe(THEME_COLORS.light);
    expect(env.metas[1].getAttribute('content')).toBe(THEME_COLORS.light);
  });

  test('follows dark OS preference when no preference is stored', () => {
    const env = runBoot({ prefersDark: true });
    expect(env.htmlAttrs.get('data-theme')).toBe('dark');
    expect(env.metas[0].getAttribute('content')).toBe(THEME_COLORS.light);
    expect(env.metas[1].getAttribute('content')).toBe(THEME_COLORS.dark);
  });

  test('defaults to light when no preference is stored and OS is light', () => {
    const env = runBoot({ prefersDark: false });
    expect(env.htmlAttrs.get('data-theme')).toBe('light');
  });

  test('ignores invalid stored values and falls back to OS preference', () => {
    const env = runBoot({ stored: 'midnight', prefersDark: true });
    expect(env.htmlAttrs.get('data-theme')).toBe('dark');
  });

  test('survives blocked localStorage, missing matchMedia, and throwing matchMedia', () => {
    const blocked = runBoot({ throwStorage: true, prefersDark: true });
    expect(blocked.htmlAttrs.get('data-theme')).toBe('dark');

    const noMedia = runBoot({ hasMatchMedia: false });
    expect(noMedia.htmlAttrs.get('data-theme')).toBe('light');

    const throwingMedia = runBoot({ throwMatchMedia: true });
    expect(throwingMedia.htmlAttrs.get('data-theme')).toBe('light');
  });
});

describe('dark theme CSS parity', () => {
  const root = path.resolve(import.meta.dirname, '..');

  test('tokens.css keeps explicit [data-theme=dark] and prefers-color-scheme dark blocks identical and screen-scoped', () => {
    const css = readFileSync(path.join(root, 'styles/tokens.css'), 'utf8');
    expect(css).toContain("@media screen {\n  [data-theme='dark']");
    expect(css).toContain('@media screen and (prefers-color-scheme: dark)');
    const explicit = extractDeclarations(css, "[data-theme='dark']");
    const media = extractDeclarations(css, ":root:not([data-theme='light'])");
    expect(explicit.length).toBeGreaterThan(200);
    expect(media).toBe(explicit);
  });

  test('bulma-theme.css keeps explicit [data-theme=dark] and prefers-color-scheme dark blocks identical and screen-scoped', () => {
    const css = readFileSync(path.join(root, 'styles/bulma-theme.css'), 'utf8');
    expect(css).toContain("@media screen {\n  [data-theme='dark']");
    expect(css).toContain('@media screen and (prefers-color-scheme: dark)');
    const explicit = extractDeclarations(css, "[data-theme='dark']");
    const media = extractDeclarations(css, ":root:not([data-theme='light'])");
    expect(explicit.length).toBeGreaterThan(100);
    expect(media).toBe(explicit);
  });
});
