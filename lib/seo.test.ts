import { describe, expect, test } from 'bun:test';

import { pageMetadata } from './seo';
import { site } from '../site.config';

describe('pageMetadata', () => {
  test('builds an absolute canonical URL', () => {
    const meta = pageMetadata({ title: 'A page', description: 'x', path: '/guides/example' });
    expect(meta.alternates?.canonical).toBe(`${site.domain}/guides/example`);
  });

  test('keeps the root canonical clean', () => {
    const meta = pageMetadata({ title: 'Home', description: 'x', path: '/' });
    expect(meta.alternates?.canonical).toBe(`${site.domain}/`);
  });

  test('encodes the title into the generated og image url', () => {
    const meta = pageMetadata({ title: 'A & B?', description: 'x', path: '/' });
    const images = meta.openGraph?.images;
    const first = Array.isArray(images) ? images[0] : images;
    const url = typeof first === 'string' ? first : (first as { url: string }).url;
    expect(url).toContain('/og?title=');
    expect(url).toContain('A%20%26%20B%3F');
  });

  test('marks noindex pages as such', () => {
    const meta = pageMetadata({ title: 'Internal', description: 'x', path: '/styleguide', noindex: true });
    expect(meta.robots).toMatchObject({ index: false, follow: true });
  });

  test('uses article type when asked', () => {
    const meta = pageMetadata({ title: 'Guide', description: 'x', path: '/guides/x', type: 'article' });
    expect((meta.openGraph as { type?: string } | undefined)?.type).toBe('article');
  });

  test('always includes a title and description', () => {
    const meta = pageMetadata({ title: 'T', description: 'D', path: '/' });
    expect(meta.title).toBe('T');
    expect(meta.description).toBe('D');
    expect((meta.twitter as { card?: string } | undefined)?.card).toBe('summary_large_image');
  });
});
