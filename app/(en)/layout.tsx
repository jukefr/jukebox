import type { Metadata, Viewport } from 'next';

import en from '@/messages/en.json';
import { site } from '@/site.config';
import { SiteShell } from '@/components/site-shell';
import { sans, mono } from '@/components/fonts';

/**
 * The English root layout. Its sibling `app/[locale]/layout.tsx` is the other
 * root layout; the two exist because `<html lang>` and `dir` are per locale and
 * one layout cannot vary them.
 */

export const metadata: Metadata = {
  metadataBase: new URL(site.domain),
  title: {
    default: `${site.name} · ${en.common.tagline}`,
    template: '%s',
  },
  description: en.common.description,
  applicationName: site.name,
  authors: [{ name: site.author }],
  creator: site.author,
  publisher: site.author,
  formatDetection: { telephone: false },
  openGraph: {
    type: 'website',
    siteName: site.name,
    locale: 'en_US',
    title: `${site.name} · ${en.common.tagline}`,
    description: en.common.description,
    url: site.domain,
  },
  twitter: {
    card: 'summary_large_image',
    title: `${site.name} · ${en.common.tagline}`,
    description: en.common.description,
  },
};

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: dark)', color: '#17181c' },
    { media: '(prefers-color-scheme: light)', color: '#f6f2e9' },
  ],
};

export default function EnglishRootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" dir="ltr" data-theme={site.theme} className={`${sans.variable} ${mono.variable}`}>
      <SiteShell locale="en" dir="ltr" t={en}>
        {children}
      </SiteShell>
    </html>
  );
}
