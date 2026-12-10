'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

import {
  DEFAULT_LOCALE,
  LOCALE_INFO,
  localePath,
  type Locale,
} from '@/lib/i18n/locales';

/**
 * Every locale is a link to the page you are already reading, in that language.
 * The path is taken from `usePathname` and its locale prefix stripped, so the
 * switcher works on the home page, a guide and a room alike.
 */
export function currentPath(pathname: string, locale: Locale): string {
  if (locale === DEFAULT_LOCALE) return pathname || '/';
  const prefix = `/${locale}`;
  if (pathname === prefix) return '/';
  if (pathname.startsWith(`${prefix}/`)) return pathname.slice(prefix.length);
  return pathname || '/';
}

export function LanguageSwitcher({
  locale,
  locales,
  label,
  path: explicitPath,
  fullReload = false,
}: {
  locale: Locale;
  locales: Locale[];
  label: string;
  path?: string;
  fullReload?: boolean;
}) {
  const pathname = usePathname();
  const path = explicitPath ?? currentPath(pathname, locale);

  return (
    <nav className="lang-switch" aria-label={label}>
      <ul>
        {locales.map((available) => {
          const info = LOCALE_INFO[available];
          const href = localePath(available, path);
          const isCurrent = available === locale;
          return (
            <li key={available}>
              {fullReload ? (
                <a
                  href={href}
                  hrefLang={available}
                  lang={available}
                  dir={info.dir}
                  data-room-locale-link=""
                  aria-current={isCurrent ? 'page' : undefined}
                  onClick={isCurrent ? (event) => event.preventDefault() : undefined}
                >
                  {info.label}
                </a>
              ) : (
                <Link
                  href={href}
                  hrefLang={available}
                  lang={available}
                  dir={info.dir}
                  aria-current={isCurrent ? 'page' : undefined}
                >
                  {info.label}
                </Link>
              )}
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
