import type { Metadata } from 'next';
import { site } from '@/site.config';

type PageMeta = {
  title: string;
  description: string;
  /** Absolute path, e.g. "/guides/wifi-qr-code". Used for the canonical URL. */
  path: string;
  /** Set to true for pages that must not be indexed. */
  noindex?: boolean;
  type?: 'website' | 'article';
};

/**
 * Builds a complete Metadata object: canonical URL, Open Graph, Twitter card
 * and a generated image at /og?title=...
 */
export function pageMetadata({ title, description, path, noindex, type = 'website' }: PageMeta): Metadata {
  const url = new URL(path, site.domain).toString();
  const ogImage = `${site.domain}/og?title=${encodeURIComponent(title)}`;

  return {
    title,
    description,
    alternates: { canonical: url },
    robots: noindex
      ? { index: false, follow: true }
      : { index: true, follow: true, 'max-image-preview': 'large' },
    openGraph: {
      type,
      url,
      title,
      description,
      siteName: site.name,
      locale: site.locale === 'en' ? 'en_US' : site.locale,
      images: [{ url: ogImage, width: 1200, height: 630, alt: title }],
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
      images: [ogImage],
    },
  };
}
