import type { ReactNode } from 'react';

// Bulma supplies the reset, forms and columns. This house style uses none of
// its helper classes, and the full build ships 200KB of them.
import 'bulma/css/versions/bulma-no-helpers.min.css';
import '@/styles/tokens.css';
import '@/styles/base.css';
import '@/styles/bulma-theme.css';
import '@/styles/app.css';
import '@/styles/jukebox.css';

import { availableLocales } from '@/lib/i18n/messages';
import { localePath, type Locale } from '@/lib/i18n/locales';
import type { Messages } from '@/lib/i18n/messages';
import { SiteHeader, type HeaderItem } from '@/components/site-header';
import { NotFoundProvider } from '@/components/not-found-context';
import { SiteFooter } from '@/components/site-footer';
import { Ads } from '@/components/ads';
import { Analytics } from '@/components/analytics';

/**
 * The chrome around every page, shared by the two root layouts. The layouts own
 * `<html>` because `lang` and `dir` differ per locale; everything below it is
 * identical, so it lives here once.
 *
 * The stylesheet imports live here too: both root layouts render this component,
 * so a page gets the design system without the two layouts drifting apart.
 */
export function SiteShell({
  locale,
  dir,
  t,
  children,
}: {
  locale: Locale;
  dir: 'ltr' | 'rtl';
  t: Messages;
  children: ReactNode;
}) {
  const items: HeaderItem[] = [
    { href: localePath(locale, '/'), label: t.common.nav.home, exact: true },
    { href: localePath(locale, '/guides'), label: t.common.nav.guides },
    { href: localePath(locale, '/stats'), label: t.common.nav.stats },
    { href: localePath(locale, '/faq'), label: t.common.nav.faq, optional: true },
    { href: localePath(locale, '/about'), label: t.common.nav.about, optional: true },
  ];

  return (
    <body dir={dir}>
      <a className="skip-link" href="#main">
        {t.common.skipToContent}
      </a>
      <SiteHeader items={items} label={t.common.nav.main} themeCopy={t.common.theme} />
      <main id="main">
        <NotFoundProvider locale={locale} copy={t.common.notFound}>{children}</NotFoundProvider>
      </main>
      <SiteFooter locale={locale} locales={availableLocales()} t={t} />
      <Ads />
      <Analytics />
    </body>
  );
}
