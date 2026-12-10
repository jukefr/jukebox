'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

import { site } from '@/site.config';
import { ThemeToggle, type ThemeCopy } from '@/components/theme-toggle';

export type HeaderItem = {
  /** Already locale-prefixed, e.g. "/fr/guides". */
  href: string;
  label: string;
  /** The home link must match exactly, or every page under it is "current". */
  exact?: boolean;
  /** The last items may be hidden on narrow screens. */
  optional?: boolean;
};

function isActive(pathname: string, item: HeaderItem) {
  if (item.exact) return pathname === item.href;
  return pathname === item.href || pathname.startsWith(`${item.href}/`);
}

export function SiteHeader({
  items,
  label,
  themeCopy,
}: {
  items: HeaderItem[];
  label: string;
  themeCopy: ThemeCopy;
}) {
  const pathname = usePathname();

  return (
    <header className="site-head">
      <div className="wrap site-head__inner">
        <Link href={items[0]?.href ?? '/'} className="brand">
          {site.name}
        </Link>

        <div className="site-head__controls">
          <nav className="site-nav" aria-label={label}>
            {items.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className="site-nav__link"
                aria-current={isActive(pathname, item) ? 'page' : undefined}
                data-optional={item.optional ? '' : undefined}
              >
                {item.label}
              </Link>
            ))}
          </nav>

          <ThemeToggle copy={themeCopy} />
        </div>
      </div>
    </header>
  );
}
