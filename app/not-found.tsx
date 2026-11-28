import Link from 'next/link';

import { site } from '@/site.config';

export const metadata = {
  title: `Page not found · ${site.name}`,
  robots: { index: false, follow: true },
};

export default function NotFound() {
  return (
    <div className="wrap--prose" style={{ paddingBlock: 'clamp(4rem, 10vw, 8rem)' }}>
      <p className="eyebrow">404</p>
      <h1 style={{ marginBottom: '0.5rem' }}>That page is not here.</h1>
      <p className="lede">
        It may have moved, or the link may be wrong. The guides are a good place to restart.
      </p>

      <div className="actions">
        <Link href="/" className="button is-primary">
          Open the home page
        </Link>
        <Link href="/guides" className="button">
          Browse guides
        </Link>
      </div>
    </div>
  );
}
