import Link from 'next/link';

import { site } from '@/site.config';
import { fill } from '@/lib/i18n/messages';
import { localePath, type Locale } from '@/lib/i18n/locales';
import type { Messages } from '@/lib/i18n/messages';
import { LanguageSwitcher } from '@/components/language-switcher';

export function SiteFooter({
  locale,
  locales,
  t,
}: {
  locale: Locale;
  locales: Locale[];
  t: Messages;
}) {
  const year = new Date().getFullYear();

  const product = [
    { href: '/', label: t.common.nav.home },
    { href: '/stats', label: t.common.nav.stats },
    { href: '/guides', label: t.common.nav.guides },
    { href: '/faq', label: t.common.nav.faq },
    ...(locale === 'en' ? [{ href: '/styleguide', label: t.common.nav.styleguide }] : []),
  ];

  const legal = [
    { href: '/privacy', label: t.common.nav.privacy },
    { href: '/terms', label: t.common.nav.terms },
    { href: '/contact', label: t.common.nav.contact },
    { href: '/about', label: t.common.nav.about },
  ];

  return (
    <footer className="site-foot grain">
      <div className="wrap">
        <div className="site-foot__mast">
          <Link href={localePath(locale, '/')} className="site-foot__wordmark">
            {site.name}
          </Link>
          <p className="footer-note">{t.common.tagline}</p>
        </div>

        <div className="site-foot__links">
          <div className="site-foot__group">
            <h2>{t.common.footer.product}</h2>
            <ul>
              {product.map((item) => (
                <li key={item.href}>
                  <Link href={localePath(locale, item.href)}>{item.label}</Link>
                </li>
              ))}
            </ul>
          </div>

          <div className="site-foot__group">
            <h2>{t.common.footer.site}</h2>
            <ul>
              {legal.map((item) => (
                <li key={item.href}>
                  <Link href={localePath(locale, item.href)}>{item.label}</Link>
                </li>
              ))}
              {site.social.github ? (
                <li>
                  <a href={site.social.github} rel="noopener noreferrer">
                    {t.common.footer.github}
                  </a>
                </li>
              ) : null}
              {site.social.kofi ? (
                <li>
                  <a href={site.social.kofi} rel="noopener noreferrer">
                    {t.common.footer.kofi}
                  </a>
                </li>
              ) : null}
            </ul>
          </div>

          <div className="site-foot__group site-foot__group--lang">
            <h2>{t.common.nav.language}</h2>
            <LanguageSwitcher locale={locale} locales={locales} label={t.common.nav.language} />
          </div>
        </div>

        <div className="site-foot__bottom">
          <span>{fill(t.common.footer.copyright, { year, name: site.name })}</span>
          <span>{t.common.footer.builtWith}</span>
        </div>

        <p className="site-foot__credits" data-credits="">
          Photograph:{' '}
          <a
            href="https://commons.wikimedia.org/wiki/File:Groove_and_needle_in_close_embrace_from_beginning_to_end.jpg"
            rel="noopener noreferrer"
          >
            Franz van Duns
          </a>{' '}
          (CC BY-SA 4.0, Wikimedia Commons).
        </p>
      </div>
    </footer>
  );
}
