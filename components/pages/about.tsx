import type { Metadata } from 'next';

import { site } from '@/site.config';
import { fill } from '@/lib/i18n/messages';
import { Markdown } from '@/lib/i18n/markdown';
import type { Locale } from '@/lib/i18n/locales';
import type { Messages } from '@/lib/i18n/messages';
import { pageMetadata } from '@/lib/seo';
import { Hero } from '@/components/hero';
import { EmText } from '@/components/em-text';

export function aboutMetadata(locale: Locale, t: Messages): Metadata {
  return pageMetadata({
    title: fill(t.about.metaTitle, { name: site.name }),
    description: t.about.metaDescription,
    path: '/about',
    locale,
  });
}

export function AboutBody({ locale, t }: { locale: Locale; t: Messages }) {
  return (
    <>
      <Hero eyebrow={t.about.eyebrow} title={<EmText text={t.about.title} />} lede={t.about.lede} />

      <section className="section">
        <div className="wrap--prose prose">
          <Markdown text={t.about.body} locale={locale} />
        </div>
      </section>
    </>
  );
}
