import type { Metadata, Viewport } from 'next';

import en from '@/messages/en.json';
import { site } from '@/site.config';
import { SiteShell } from '@/components/site-shell';
import { ThemeInitScript } from '@/components/theme-script';
import { fontVariables } from '@/components/fonts';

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
    { media: '(prefers-color-scheme: light)', color: '#f1f5f8' },
    { media: '(prefers-color-scheme: dark)', color: '#0d1018' },
  ],
};

export default function EnglishRootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" dir="ltr" className={fontVariables} suppressHydrationWarning>
      <head>
        <ThemeInitScript />
      </head>
      <SiteShell locale="en" dir="ltr" t={en}>
        {children}
      </SiteShell>
    </html>
  );
}
