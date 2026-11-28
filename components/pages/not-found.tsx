'use client';

import Link from 'next/link';

import { localePath } from '@/lib/i18n/locales';
import { useNotFound } from '@/components/not-found-context';

export function NotFoundBody() {
  const { locale, copy } = useNotFound();

  return (
    <div className="wrap--prose" style={{ paddingBlock: 'clamp(4rem, 10vw, 8rem)' }}>
      <p className="eyebrow">{copy.eyebrow}</p>
      <h1 style={{ marginBottom: '0.5rem' }}>{copy.title}</h1>
      <p className="lede">{copy.lede}</p>

      <div className="actions">
        <Link href={localePath(locale, '/')} className="button is-primary">
          {copy.home}
        </Link>
        <Link href={localePath(locale, '/guides')} className="button">
          {copy.guides}
        </Link>
      </div>
    </div>
  );
}
