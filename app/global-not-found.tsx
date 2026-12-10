import type { Metadata, Viewport } from 'next';

import en from '@/messages/en.json';
import { site } from '@/site.config';
import { NotFoundBody } from '@/components/pages/not-found';
import { SiteShell } from '@/components/site-shell';
import { ThemeInitScript } from '@/components/theme-script';
import { fontVariables } from '@/components/fonts';

/**
 * The 404 for a URL that matches no route at all. It cannot use a layout, so it
 * brings its own document and renders the English shell: an unmatched URL has
 * no locale to read from the path.
 */
export const metadata: Metadata = {
  title: `404 · ${site.name}`,
  robots: { index: false, follow: true },
};

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#f1f5f8' },
    { media: '(prefers-color-scheme: dark)', color: '#0d1018' },
  ],
};

export default function GlobalNotFound() {
  return (
    <html lang="en" dir="ltr" className={fontVariables} suppressHydrationWarning>
      <head>
        <ThemeInitScript />
      </head>
      <SiteShell locale="en" dir="ltr" t={en}>
        <NotFoundBody />
      </SiteShell>
    </html>
  );
}
