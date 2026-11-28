import type { Metadata } from 'next';

import en from '@/messages/en.json';
import { site } from '@/site.config';
import { NotFoundBody } from '@/components/pages/not-found';
import { SiteShell } from '@/components/site-shell';
import { sans, mono } from '@/components/fonts';

/**
 * The 404 for a URL that matches no route at all. It cannot use a layout, so it
 * brings its own document and renders the English shell: an unmatched URL has
 * no locale to read from the path.
 */
export const metadata: Metadata = {
  title: `404 · ${site.name}`,
  robots: { index: false, follow: true },
};

export default function GlobalNotFound() {
  return (
    <html lang="en" dir="ltr" data-theme={site.theme} className={`${sans.variable} ${mono.variable}`}>
      <SiteShell locale="en" dir="ltr" t={en}>
        <NotFoundBody />
      </SiteShell>
    </html>
  );
}
