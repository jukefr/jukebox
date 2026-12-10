import { describe, expect, test } from 'bun:test';

import { currentPath } from '@/components/language-switcher';
import { LOCALES, localePath } from '@/lib/i18n/locales';

describe('LanguageSwitcher currentPath', () => {
  test('keeps default locale paths intact', () => {
    expect(currentPath('/', 'en')).toBe('/');
    expect(currentPath('/faq', 'en')).toBe('/faq');
    expect(currentPath('/r/ABC234', 'en')).toBe('/r/ABC234');
    expect(currentPath('', 'en')).toBe('/');
  });

  test('strips the active locale prefix from pages and rooms', () => {
    expect(currentPath('/fr', 'fr')).toBe('/');
    expect(currentPath('/fr/', 'fr')).toBe('/');
    expect(currentPath('/fr/faq', 'fr')).toBe('/faq');
    expect(currentPath('/fr/r/ABC234', 'fr')).toBe('/r/ABC234');
    expect(currentPath('/ar/r/XYZ987', 'ar')).toBe('/r/XYZ987');
    expect(currentPath('/ur/r/123456', 'ur')).toBe('/r/123456');
  });

  test('does not corrupt paths that merely start with the same two letters', () => {
    expect(currentPath('/french-toast', 'fr')).toBe('/french-toast');
    expect(currentPath('/de/r/ABC234', 'fr')).toBe('/de/r/ABC234');
  });

  test('round-trips a room path across all twelve locales', () => {
    for (const from of LOCALES) {
      const fromUrl = localePath(from, '/r/ABC234');
      const stripped = currentPath(fromUrl, from);
      expect(stripped).toBe('/r/ABC234');
      for (const to of LOCALES) {
        expect(localePath(to, stripped)).toBe(to === 'en' ? '/r/ABC234' : `/${to}/r/ABC234`);
      }
    }
  });
});
