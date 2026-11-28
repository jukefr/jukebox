import type { Metadata } from 'next';

import { site } from '@/site.config';
import { fill } from '@/lib/i18n/messages';
import { Markdown } from '@/lib/i18n/markdown';
import type { Locale } from '@/lib/i18n/locales';
import type { Messages } from '@/lib/i18n/messages';
import { pageMetadata } from '@/lib/seo';
import { Hero } from '@/components/hero';
import { EmText } from '@/components/em-text';

export function privacyMetadata(locale: Locale, t: Messages): Metadata {
  return pageMetadata({
    title: fill(t.privacy.metaTitle, { name: site.name }),
    description: t.privacy.metaDescription,
    path: '/privacy',
    locale,
  });
}

export function PrivacyBody({ locale, t }: { locale: Locale; t: Messages }) {
  return (
    <>
      <Hero
        eyebrow={t.privacy.eyebrow}
        title={<EmText text={t.privacy.title} />}
        lede={t.privacy.lede}
      />

      <section className="section">
        <div className="wrap--prose prose">
          <Markdown text={t.privacy.body} locale={locale} />
        </div>
      </section>
    </>
  );
}
