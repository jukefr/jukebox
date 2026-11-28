import type { Metadata } from 'next';
import Link from 'next/link';

import { site } from '@/site.config';
import { guideBySlug } from '@/lib/guides';
import { fill } from '@/lib/i18n/fill';
import { formatDate } from '@/lib/i18n/format';
import { Markdown } from '@/lib/i18n/markdown';
import { localePath, type Locale } from '@/lib/i18n/locales';
import type { Messages } from '@/lib/i18n/messages';
import { pageMetadata } from '@/lib/seo';
import { Article } from '@/components/article';
import { EmText } from '@/components/em-text';
import { JsonLd } from '@/components/json-ld';
import { Hero } from '@/components/hero';
import { GuideList } from '@/components/guide-list';

export type GuideSlug = keyof Messages['guides']['items'];

export function isGuideSlug(value: string): value is GuideSlug {
  return guideBySlug(value) !== undefined;
}

export function guidesMetadata(locale: Locale, t: Messages): Metadata {
  return pageMetadata({
    title: fill(t.guides.index.metaTitle, { name: site.name }),
    description: t.guides.index.metaDescription,
    path: '/guides',
    locale,
  });
}

export function GuidesBody({ locale, t }: { locale: Locale; t: Messages }) {
  const index = t.guides.index;
  return (
    <>
      <Hero
        eyebrow={index.eyebrow}
        title={<EmText text={index.title} />}
        lede={index.lede}
        actions={
          <Link href={localePath(locale, '/guides/start-a-listening-room')} className="button is-primary">
            {index.action}
          </Link>
        }
      />

      <section className="section">
        <div className="wrap">
          <GuideList locale={locale} t={t} />
        </div>
      </section>
    </>
  );
}

export function guideMetadata(locale: Locale, t: Messages, slug: GuideSlug): Metadata {
  const item = t.guides.items[slug];
  return pageMetadata({
    title: `${item.title} · ${site.name}`,
    description: item.description,
    path: `/guides/${slug}`,
    locale,
    type: 'article',
  });
}

export function GuideBody({
  locale,
  t,
  slug,
}: {
  locale: Locale;
  t: Messages;
  slug: GuideSlug;
}) {
  const guide = guideBySlug(slug);
  if (!guide) return null;

  const item = t.guides.items[slug];
  // The one guide with a code sample marks its position in the prose, so the
  // sample stays where a translator put it instead of being appended.
  const [before, after] = item.body.split('[sample]');
  const sample = 'sample' in item ? item.sample : undefined;

  return (
    <>
      <JsonLd
        data={{
          '@context': 'https://schema.org',
          '@type': 'Article',
          headline: item.title,
          description: item.description,
          inLanguage: locale,
          datePublished: guide.date,
          dateModified: guide.date,
          author: { '@type': 'Organization', name: site.name },
        }}
      />

      <Article
        title={item.title}
        description={item.description}
        meta={`${fill(t.common.minutesRead, { minutes: guide.minutes })} · ${formatDate(locale, guide.date)}`}
        backHref={localePath(locale, '/guides')}
        backLabel={t.common.allGuides}
      >
        <Markdown text={before} locale={locale} />
        {sample ? (
          <pre>
            <code>{sample}</code>
          </pre>
        ) : null}
        {after ? <Markdown text={after} locale={locale} /> : null}
      </Article>
    </>
  );
}
