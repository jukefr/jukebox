import Link from 'next/link';
import type { ReactNode } from 'react';

type ArticleProps = {
  title: string;
  description?: string;
  /** e.g. "6 min read · 28 November 2026" */
  meta?: string;
  backHref?: string;
  backLabel?: string;
  children: ReactNode;
};

export function Article({
  title,
  description,
  meta,
  backHref = '/guides',
  backLabel = 'All guides',
  children,
}: ArticleProps) {
  return (
    <div className="wrap--prose" style={{ paddingBlock: 'clamp(2.5rem, 6vw, 4.5rem)' }}>
      <Link href={backHref} className="text-link">
        ← {backLabel}
      </Link>

      <header style={{ margin: '1.5rem 0 2.5rem' }}>
        <h1 style={{ marginBottom: '0.5rem' }}>{title}</h1>
        {description ? <p className="lede">{description}</p> : null}
        {meta ? (
          <p className="mono muted" style={{ fontSize: 'var(--text-xs)', marginTop: '1rem' }}>
            {meta}
          </p>
        ) : null}
      </header>

      <div className="prose">{children}</div>
    </div>
  );
}
