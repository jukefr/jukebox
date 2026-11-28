import type { Metadata } from 'next';

import { site } from '@/site.config';
import { fill } from '@/lib/i18n/messages';
import { Markdown } from '@/lib/i18n/markdown';
import type { Locale } from '@/lib/i18n/locales';
import type { Messages } from '@/lib/i18n/messages';
import { pageMetadata } from '@/lib/seo';
import { Hero } from '@/components/hero';
import { EmText } from '@/components/em-text';

export function contactMetadata(locale: Locale, t: Messages): Metadata {
  return pageMetadata({
    title: fill(t.contact.metaTitle, { name: site.name }),
    description: t.contact.metaDescription,
    path: '/contact',
    locale,
  });
}

export function ContactBody({ locale, t }: { locale: Locale; t: Messages }) {
  return (
    <>
      <Hero
        eyebrow={t.contact.eyebrow}
        title={<EmText text={t.contact.title} />}
        lede={t.contact.lede}
      />

      <section className="section">
        <div className="wrap--prose prose">
          <p style={{ fontSize: '1.3rem' }}>
            <a href={`mailto:${site.email}`} dir="ltr">
              {site.email}
            </a>
          </p>
          <Markdown text={t.contact.body} locale={locale} />
        </div>
      </section>
    </>
  );
}
