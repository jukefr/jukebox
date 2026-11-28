import type { Metadata } from 'next';

import { site } from '@/site.config';
import { fill } from '@/lib/i18n/messages';
import { Markdown } from '@/lib/i18n/markdown';
import type { Locale } from '@/lib/i18n/locales';
import type { Messages } from '@/lib/i18n/messages';
import { pageMetadata } from '@/lib/seo';
import { Hero } from '@/components/hero';
import { EmText } from '@/components/em-text';

export function termsMetadata(locale: Locale, t: Messages): Metadata {
  return pageMetadata({
    title: fill(t.terms.metaTitle, { name: site.name }),
    description: t.terms.metaDescription,
    path: '/terms',
    locale,
  });
}

export function TermsBody({ locale, t }: { locale: Locale; t: Messages }) {
  return (
    <>
      <Hero eyebrow={t.terms.eyebrow} title={<EmText text={t.terms.title} />} lede={t.terms.lede} />

      <section className="section">
        <div className="wrap--prose prose">
          <Markdown text={t.terms.body} locale={locale} />
        </div>
      </section>
    </>
  );
}
