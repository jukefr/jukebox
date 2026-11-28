import Link from 'next/link';
import { guides } from '@/lib/guides';

export function GuideList({ limit }: { limit?: number }) {
  const list = typeof limit === 'number' ? guides.slice(0, limit) : guides;

  return (
    <div className="guide-list">
      {list.map((guide) => (
        <Link key={guide.slug} href={`/guides/${guide.slug}`} className="guide-link">
          <span className="guide-link__title">{guide.title}</span>
          <span className="guide-link__time">{guide.minutes} min</span>
          <p className="guide-link__desc">{guide.description}</p>
        </Link>
      ))}
    </div>
  );
}
