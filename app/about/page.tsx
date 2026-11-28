import Link from 'next/link';

import { pageMetadata } from '@/lib/seo';
import { site } from '@/site.config';
import { Hero } from '@/components/hero';

export const metadata = pageMetadata({
  title: `About · ${site.name}`,
  description: 'Why the template exists, what it deliberately leaves out, and the stack choices behind it.',
  path: '/about',
});

export default function AboutPage() {
  return (
    <>
      <Hero
        eyebrow="About"
        title={
          <>
            A base for sites that <em>pay their rent</em>.
          </>
        }
        lede="Groundwork is the starting point for small, ad-supported tools. It exists so that every new project begins with the same type, the same forms, the same metadata and the same deploy."
      />

      <section className="section">
        <div className="wrap--prose prose">
          <h2>Why it exists</h2>
          <p>
            Starting from an empty Next app means relearning the same decisions: where the tokens
            live, how the canonical URL is built, which pages AdSense expects, how the deploy script
            should behave when a release fails. Those decisions are not interesting. Making them
            twice is how projects end up looking like ten different people built them.
          </p>
          <p>
            This template locks the boring decisions in place and leaves the interesting ones, which
            are the tool itself and the writing, to each project.
          </p>

          <h2>Stack choices</h2>
          <p>
            <strong>Bun</strong> because installs are fast and the scripts run without a second
            runtime. <strong>Next.js</strong> because server rendering, metadata, sitemaps and image
            generation are already solved. <strong>Bulma</strong> because it is a stylesheet, not a
            component library: forms, columns and a reset, no build step and no runtime.
          </p>
          <p>
            The theme layer is around 200 lines. If you cannot read it in one sitting, it is too
            clever.
          </p>

          <h2>What is deliberately missing</h2>
          <ul>
            <li>No database. Most tools in this family store nothing.</li>
            <li>No auth. Accounts add support work and a privacy policy you have to honour.</li>
            <li>No CMS. Content is TSX in the repo, reviewed like code.</li>
            <li>No component library on top of Bulma. Two systems fighting is worse than one.</li>
            <li>No analytics by default. Add it when a decision depends on the number.</li>
          </ul>

          <h2>Who it is for</h2>
          <p>
            One person shipping several small sites. The template assumes you will rename it, delete
            the demo page and write the real copy. It also assumes you will keep the header, the
            footer and the tokens, because that is where the coherence comes from.
          </p>

          <p>
            <Link href="/guides/deploy-to-a-vps">Start with the deploy guide</Link> or{' '}
            <Link href="/styleguide">look at the components</Link>.
          </p>
        </div>
      </section>
    </>
  );
}
