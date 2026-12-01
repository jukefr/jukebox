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
    <footer className="site-foot">
      <div className="wrap">
        <div className="site-foot__top">
          <div>
            <Link href={localePath(locale, '/')} className="brand">
              {site.name}
            </Link>
            <p className="footer-note">{t.common.tagline}</p>
          </div>

          <div>
            <h2>{t.common.footer.product}</h2>
            <ul>
              {product.map((item) => (
                <li key={item.href}>
                  <Link href={localePath(locale, item.href)}>{item.label}</Link>
                </li>
              ))}
            </ul>
          </div>

          <div>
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

          <div>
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
          <a href="https://commons.wikimedia.org/wiki/File:Audio_mixer_close_up.jpg" rel="noopener noreferrer">
            Lchader
          </a>{' '}
          (CC BY-SA 4.0, Wikimedia Commons).
        </p>
      </div>
    </footer>
  );
}
