import Link from 'next/link';

import { guides } from '@/lib/guides';
import { fill } from '@/lib/i18n/messages';
import { localePath, type Locale } from '@/lib/i18n/locales';
import type { Messages } from '@/lib/i18n/messages';

export function GuideList({
  locale,
  t,
  limit,
}: {
  locale: Locale;
  t: Messages;
  limit?: number;
}) {
  const list = typeof limit === 'number' ? guides.slice(0, limit) : guides;

  return (
    <div className="guide-list">
      {list.map((guide) => {
        const item = t.guides.items[guide.slug as keyof Messages['guides']['items']];
        return (
          <Link
            key={guide.slug}
            href={localePath(locale, `/guides/${guide.slug}`)}
            className="guide-link"
          >
            <span className="guide-link__title">{item.title}</span>
            <span className="guide-link__time">{fill(t.common.minutes, { minutes: guide.minutes })}</span>
            <p className="guide-link__desc">{item.description}</p>
          </Link>
        );
      })}
    </div>
  );
}
