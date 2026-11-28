'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { site } from '@/site.config';

function isActive(pathname: string, href: string) {
  if (href === '/') return pathname === '/';
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function SiteHeader() {
  const pathname = usePathname();

  return (
    <header className="site-head">
      <div className="wrap site-head__inner">
        <Link href="/" className="brand">
          <span className="brand__mark" aria-hidden="true">
            JB
          </span>
          {site.name}
        </Link>

        <nav className="site-nav" aria-label="Main">
          {site.nav.map((item, index) => (
            <Link
              key={item.href}
              href={item.href}
              className="site-nav__link"
              aria-current={isActive(pathname, item.href) ? 'page' : undefined}
              data-optional={index > 2 ? '' : undefined}
            >
              {item.label}
            </Link>
          ))}
        </nav>
      </div>
    </header>
  );
}
