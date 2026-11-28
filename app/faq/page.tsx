import Link from 'next/link';

import { pageMetadata } from '@/lib/seo';
import { site } from '@/site.config';
import { Hero } from '@/components/hero';
import { JsonLd } from '@/components/json-ld';

const faqs = [
  {
    q: 'How do I rename the site?',
    a: 'Run bun run init with a name, domain and email. It rewrites site.config.ts and package.json. Then replace the home page copy and the about page.',
  },
  {
    q: 'Why Bun instead of npm?',
    a: 'Bun installs faster and runs the scripts without a separate tool. Next itself does not care. If you prefer npm, delete bun.lock and run npm install.',
  },
  {
    q: 'Why Bulma instead of Tailwind?',
    a: 'Bulma gives forms, columns and a reset that can be themed with CSS variables. The bridge file is small, and there are no utility classes to memorise.',
  },
  {
    q: 'Will every site look the same?',
    a: 'They share type, spacing, borders and form behaviour. Accent colour, illustrations and the home page change per project. Consistent is not identical.',
  },
  {
    q: 'Does the template work without JavaScript?',
    a: 'Pages render on the server, so the content, links and forms are there without JavaScript. The demo counter and the ad consent gate need it. Core content never does.',
  },
  {
    q: 'Can I deploy to Vercel instead of a VPS?',
    a: 'Yes. Remove output: standalone from next.config.ts, connect the repo, and Vercel will build it. The deploy script is only for SSH targets.',
  },
  {
    q: 'What about analytics?',
    a: 'Set site.analytics.scriptSrc to a Plausible or Umami script. Nothing loads while it is empty. Put it behind the same consent gate as ads if you use cookies.',
  },
  {
    q: 'How do I add a second language?',
    a: 'Add a [locale] segment under app/ and move the pages inside it. Keep the canonical URLs and sitemap in sync. Do not ship a language switcher until the second language has real content.',
  },
];

export const metadata = pageMetadata({
  title: `FAQ · ${site.name}`,
  description: 'Renaming, Bun, Bulma, ads, analytics and deployment questions about the starter.',
  path: '/faq',
});

export default function FaqPage() {
  return (
    <>
      <JsonLd
        data={{
          '@context': 'https://schema.org',
          '@type': 'FAQPage',
          mainEntity: faqs.map((item) => ({
            '@type': 'Question',
            name: item.q,
            acceptedAnswer: { '@type': 'Answer', text: item.a },
          })),
        }}
      />

      <Hero
        eyebrow="FAQ"
        title={
          <>
            Questions before you <em>copy it</em>.
          </>
        }
        lede="If an answer does not fit the project, fork the template. It is small enough to change."
      />

      <section className="section">
        <div className="wrap--prose">
          <div className="faq">
            {faqs.map((item) => (
              <details key={item.q}>
                <summary>{item.q}</summary>
                <p>{item.a}</p>
              </details>
            ))}
          </div>

          <p style={{ marginTop: '2rem' }}>
            Something missing? <Link href="/contact">Send a note</Link>.
          </p>
        </div>
      </section>
    </>
  );
}
