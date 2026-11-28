import type { Metadata } from 'next';

import { site } from '@/site.config';
import { fill } from '@/lib/i18n/messages';
import { Markdown } from '@/lib/i18n/markdown';
import type { Locale } from '@/lib/i18n/locales';
import type { Messages } from '@/lib/i18n/messages';
import { pageMetadata } from '@/lib/seo';
import { Hero } from '@/components/hero';
import { EmText } from '@/components/em-text';
import { JsonLd } from '@/components/json-ld';

export function faqMetadata(locale: Locale, t: Messages): Metadata {
  return pageMetadata({
    title: fill(t.faq.metaTitle, { name: site.name }),
    description: t.faq.metaDescription,
    path: '/faq',
    locale,
  });
}

export function FaqBody({ locale, t }: { locale: Locale; t: Messages }) {
  const f = t.faq;
  const items = [
    f.items.account,
    f.items.add,
    f.items.muted,
    f.items.controls,
    f.items.duration,
    f.items.limits,
    f.items.phone,
    f.items.qr,
    f.items.nojs,
    f.items.ads,
  ];

  return (
    <>
      <JsonLd
        data={{
          '@context': 'https://schema.org',
          '@type': 'FAQPage',
          inLanguage: locale,
          mainEntity: items.map((item) => ({
            '@type': 'Question',
            name: item.q,
            acceptedAnswer: { '@type': 'Answer', text: item.a },
          })),
        }}
      />

      <Hero eyebrow={f.eyebrow} title={<EmText text={f.title} />} lede={f.lede} />

      <section className="section">
        <div className="wrap--prose">
          <div className="faq">
            {items.map((item) => (
              <details key={item.q}>
                <summary>{item.q}</summary>
                <p>{item.a}</p>
              </details>
            ))}
          </div>

          <div style={{ marginTop: '2rem' }}>
            <Markdown text={f.missing} locale={locale} />
          </div>
        </div>
      </section>
    </>
  );
}
