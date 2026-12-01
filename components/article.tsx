import Link from 'next/link';
import type { ReactNode } from 'react';

type ArticleProps = {
  title: string;
  description?: string;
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
    <div className="wrap--prose section section--flush" style={{ paddingBlock: 'var(--space-2xl)' }}>
      <Link href={backHref} className="text-link">
        {backLabel}
      </Link>

      <header style={{ marginBlock: 'var(--space-lg) var(--space-xl)' }}>
        <h1 style={{ marginBottom: 'var(--space-sm)' }}>{title}</h1>
        {description ? <p className="lede">{description}</p> : null}
        {meta ? (
          <p className="muted" style={{ fontSize: 'var(--text-sm)', marginTop: 'var(--space-md)' }}>
            {meta}
          </p>
        ) : null}
      </header>

      <div className="prose">{children}</div>
    </div>
  );
}
