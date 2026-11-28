import { pageMetadata } from '@/lib/seo';
import { site } from '@/site.config';
import { Hero } from '@/components/hero';

export const metadata = pageMetadata({
  title: `Terms · ${site.name}`,
  description: 'The short terms for using this site: as-is, no warranty, and acceptable use.',
  path: '/terms',
});

export default function TermsPage() {
  return (
    <>
      <Hero
        eyebrow="Terms"
        title={
          <>
            The <em>short version</em>.
          </>
        }
        lede="Last updated 28 November 2026."
      />

      <section className="section">
        <div className="wrap--prose prose">
          <h2>Using the site</h2>
          <p>
            You may use this site for personal and commercial work at no cost. No account is
            required.
          </p>

          <h2>Your content</h2>
          <p>
            You keep the rights to anything you enter. Because the tools run in the browser, the
            operator never receives a copy and cannot recover or delete it.
          </p>

          <h2>Acceptable use</h2>
          <p>Do not use the site to create or distribute:</p>
          <ul>
            <li>malware, phishing pages or fraudulent forms;</li>
            <li>content that infringes someone else's rights;</li>
            <li>material that impersonates a person or organisation in order to deceive.</li>
          </ul>

          <h2>No warranty</h2>
          <p>
            The site is provided as is, without warranty of any kind. Test anything you generate
            before you print it, publish it or rely on it.
          </p>

          <h2>Limitation of liability</h2>
          <p>
            To the extent permitted by law, the operator is not liable for indirect or consequential
            loss arising from use of the site.
          </p>

          <h2>Advertising</h2>
          <p>
            Pages may show third-party ads when advertising is enabled. Advertisers are responsible
            for their own content. See the <a href="/privacy">privacy policy</a> for how consent and
            cookies work.
          </p>

          <h2>Changes</h2>
          <p>
            These terms may be updated. The date above changes when they do. Continued use after a
            change means you accept the new version.
          </p>

          <h2>Contact</h2>
          <p>
            Questions go to <a href={`mailto:${site.email}`}>{site.email}</a> or the{' '}
            <a href="/contact">contact page</a>.
          </p>
        </div>
      </section>
    </>
  );
}
