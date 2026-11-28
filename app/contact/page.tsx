import { pageMetadata } from '@/lib/seo';
import { site } from '@/site.config';
import { Hero } from '@/components/hero';
import { Article } from '@/components/article';

export const metadata = pageMetadata({
  title: `Contact · ${site.name}`,
  description: 'Report a bug, ask about the template, or suggest a missing component.',
  path: '/contact',
});

export default function ContactPage() {
  return (
    <>
      <Hero
        eyebrow="Contact"
        title={
          <>
            One address, read by a <em>person</em>.
          </>
        }
        lede="No form, no ticket system, no chat widget."
      />

      <section className="section">
        <div className="wrap--prose prose">
          <p style={{ fontSize: '1.3rem' }}>
            <a href={`mailto:${site.email}`}>{site.email}</a>
          </p>

          <h2>Good reasons to write</h2>
          <ul>
            <li>A bug in the template, with the browser and the route.</li>
            <li>A component that is missing and would be reused on more than one site.</li>
            <li>A licensing or commercial-use question.</li>
          </ul>

          <h2>What to expect</h2>
          <p>
            A few days, usually. This is a side project, not a support desk. There are no accounts to
            recover and no data to delete, because the template does not store either.
          </p>
        </div>
      </section>
    </>
  );
}
