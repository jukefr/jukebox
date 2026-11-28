import { describe, expect, test } from 'bun:test';

import {
  DEFAULT_LOCALE,
  LOCALES,
  LOCALE_INFO,
  isLocale,
  languageAlternates,
  localeInfo,
  localePath,
  parseLocale,
} from './locales';

const DOMAIN = 'https://box.juke.fr';

describe('localePath', () => {
  test('the default locale has no prefix', () => {
    expect(localePath('en', '/')).toBe('/');
    expect(localePath('en', '/faq')).toBe('/faq');
  });

  test('other locales get one', () => {
    expect(localePath('fr', '/')).toBe('/fr');
    expect(localePath('fr', '/faq')).toBe('/fr/faq');
    expect(localePath('fr')).toBe('/fr');
  });

  test('a path without a leading slash still works', () => {
    expect(localePath('de', 'guides')).toBe('/de/guides');
  });

  test('a room keeps its locale prefix', () => {
    expect(localePath('fr', '/r/ABC234')).toBe('/fr/r/ABC234');
    expect(localePath('en', '/r/ABC234')).toBe('/r/ABC234');
  });
});

describe('languageAlternates', () => {
  const alternates = languageAlternates('/faq', DOMAIN, [...LOCALES]);

  test('lists every locale as an absolute URL', () => {
    for (const locale of LOCALES) {
      expect(alternates[locale]).toBe(new URL(localePath(locale, '/faq'), DOMAIN).toString());
      expect(alternates[locale].startsWith(DOMAIN)).toBe(true);
    }
  });

  test('includes x-default pointing at the default locale', () => {
    expect(alternates['x-default']).toBe(`${DOMAIN}/faq`);
  });

  test('has one entry per locale plus x-default', () => {
    expect(Object.keys(alternates)).toHaveLength(LOCALES.length + 1);
  });

  test('only the default locale omits the prefix', () => {
    const prefixed = Object.entries(alternates).filter(([key]) => key !== 'x-default' && key !== 'en');
    for (const [locale, url] of prefixed) {
      expect(new URL(url).pathname.startsWith(`/${locale}`)).toBe(true);
    }
  });
});

describe('parseLocale', () => {
  test('accepts the twelve', () => {
    for (const locale of LOCALES) expect(parseLocale(locale)).toBe(locale);
  });

  test('rejects anything else', () => {
    expect(parseLocale('xx')).toBeNull();
    expect(parseLocale('EN')).toBeNull();
    expect(parseLocale('fr-FR')).toBeNull();
  });

  test('an absent value is the default locale', () => {
    expect(parseLocale(undefined)).toBe(DEFAULT_LOCALE);
  });
});

describe('locale metadata', () => {
  test('isLocale narrows', () => {
    expect(isLocale('ar')).toBe(true);
    expect(isLocale('ar_SA')).toBe(false);
  });

  test('every locale has a label, a direction and an og locale', () => {
    for (const locale of LOCALES) {
      const info = localeInfo(locale);
      expect(info.label.length).toBeGreaterThan(0);
      expect(['ltr', 'rtl']).toContain(info.dir);
      expect(info.ogLocale).toMatch(/^[a-z]{2}_[A-Z]{2}$/);
    }
  });

  test('Arabic and Urdu are the right-to-left languages', () => {
    const rtl = LOCALES.filter((locale) => LOCALE_INFO[locale].dir === 'rtl');
    expect([...rtl].sort()).toEqual(['ar', 'ur']);
  });

  test('labels are endonyms, not English names', () => {
    expect(localeInfo('de').label).toBe('Deutsch');
    expect(localeInfo('ar').label).toBe('العربية');
    expect(localeInfo('zh').label).toBe('中文');
  });
});
