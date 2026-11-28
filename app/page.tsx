import Link from 'next/link';

import { pageMetadata } from '@/lib/seo';
import { site } from '@/site.config';
import { guides, formatDate } from '@/lib/guides';
import { Hero } from '@/components/hero';
import { SectionHead } from '@/components/section-head';
import { GuideList } from '@/components/guide-list';
import { DemoTool } from '@/components/demo-tool';
import { AdSlot } from '@/components/ad-slot';
import { JsonLd } from '@/components/json-ld';

export const metadata = pageMetadata({
  title: `${site.name} · ${site.tagline}`,
  description: site.description,
  path: '/',
});

export default function HomePage() {
  return (
    <>
      <JsonLd
        data={{
          '@context': 'https://schema.org',
          '@type': 'WebSite',
          name: site.name,
          url: site.domain,
          description: site.description,
          inLanguage: site.locale,
        }}
      />

      <Hero
        eyebrow="Starter kit, v0.1"
        title={
          <>
            Small sites, <em>built to last</em>.
          </>
        }
        lede="Groundwork is what I copy before starting a tool: Bun and Next.js at the base, Bulma underneath, and one set of tokens so every site looks like it came from the same person. SEO, consent and the deploy script are already in."
        actions={
          <>
            <Link href="/guides/deploy-to-a-vps" className="button is-primary">
              Read the deploy guide
            </Link>
            <Link href="/styleguide" className="button is-ghost">
              Open the style guide
            </Link>
          </>
        }
        aside={
          <dl>
            <dt>Stack</dt>
            <dd>Bun · Next 16 · Bulma 1</dd>
            <dt>Pages</dt>
            <dd>12 routes, one layout</dd>
            <dt>Ads</dt>
            <dd>Off until you add a client id</dd>
            <dt>Deploy</dt>
            <dd>rsync, systemd, Caddy</dd>
          </dl>
        }
      />

      <section className="section">
        <div className="wrap">
          <SectionHead
            title="What is already in the box"
            description="The parts that take an afternoon to rebuild on every new project, written once."
          />

          <div className="grid grid--3">
            <div className="cell">
              <span className="cell__label">01</span>
              <h3>One config file</h3>
              <p>
                <code>site.config.ts</code> holds the name, domain, nav, footer, ad slots and
                analytics. Pages read it, so a rename is one edit.
              </p>
            </div>
            <div className="cell">
              <span className="cell__label">02</span>
              <h3>Tokens, not one-off CSS</h3>
              <p>
                Colour, type and spacing live in <code>styles/tokens.css</code>. Bulma is bridged to
                those tokens, so its forms and columns already look like the rest.
              </p>
            </div>
            <div className="cell">
              <span className="cell__label">03</span>
              <h3>The boring parts</h3>
              <p>
                Canonical URLs, sitemap, robots, JSON-LD, generated OG images and a consent gate ship
                with the first page.
              </p>
            </div>
          </div>
        </div>
      </section>

      <section className="section">
        <div className="wrap">
          <SectionHead
            title="A client component to copy"
            description="Local state, derived values, no request. Delete the demo when the real tool exists."
          />

          <div className="grid grid--2">
            <div className="cell">
              <span className="cell__label">Pattern</span>
              <h3>Input, derived numbers, reset</h3>
              <p style={{ marginBottom: '1rem' }}>
                The counter is one file. It reads from a textarea, computes the stats with{' '}
                <code>useMemo</code>, and renders them in the same hairline grid used across the
                site.
              </p>
              <p style={{ marginBottom: 0 }}>
                Copy <code>components/demo-tool.tsx</code> when a page needs interactivity, then
                replace the maths. Everything else stays a server component.
              </p>
            </div>
            <div className="cell" style={{ background: 'var(--c-surface)' }}>
              <DemoTool />
            </div>
          </div>
        </div>
      </section>

      <AdSlot slot="inline" />

      <section className="section">
        <div className="wrap">
          <SectionHead
            title="Guides"
            description="Short notes on the three things every new site needs."
            action={
              <Link href="/guides" className="text-link">
                All guides
              </Link>
            }
          />
          <GuideList />
        </div>
      </section>

      <section className="section">
        <div className="wrap">
          <SectionHead
            title="Questions worth asking before you copy it"
            description="If these answers do not fit the project, fork the template instead of fighting it."
            action={
              <Link href="/faq" className="text-link">
                Full FAQ
              </Link>
            }
          />

          <div className="faq">
            <details>
              <summary>Why Bun and not npm?</summary>
              <p>
                Bun installs faster and runs the scripts without a second runtime. Next itself is
                unchanged, so nothing breaks if you switch back to npm later.
              </p>
            </details>
            <details>
              <summary>Why Bulma instead of Tailwind?</summary>
              <p>
                Bulma gives forms, columns and a sensible reset without a build step or utility
                soup. The theme layer in <code>styles/bulma-theme.css</code> is small enough to read
                in one sitting.
              </p>
            </details>
            <details>
              <summary>Will every site look the same?</summary>
              <p>
                They will share type, spacing, borders and the way forms behave. The accent colour
                and the home page change per project. That is the point: recognition, not clones.
              </p>
            </details>
            <details>
              <summary>What does it cost to run?</summary>
              <p>
                A small VPS is enough for a dozen low-traffic sites. Static pages can also go on
                Vercel or Cloudflare Pages, but the deploy script here assumes SSH.
              </p>
            </details>
          </div>
        </div>
      </section>

      <section className="section">
        <div className="wrap">
          <div className="grid grid--2">
            <div className="cell">
              <h2 style={{ marginBottom: '0.4rem' }}>Copy, rename, ship</h2>
              <p style={{ color: 'var(--c-muted)', margin: 0 }}>
                Four commands get you a running site. The init script rewrites the name, domain and
                email in the config and package file.
              </p>
            </div>
            <div className="cell" style={{ background: 'var(--c-bg-deep)' }}>
              <pre style={{ margin: 0 }}>
                <code>{`git clone <repo> my-site
cd my-site
bun install
bun run init --name "My Site" --domain my-site.example
bun run dev`}</code>
              </pre>
            </div>
          </div>
        </div>
      </section>

      <p className="wrap mono muted" style={{ fontSize: 'var(--text-xs)', paddingBottom: '2rem' }}>
        Last updated {formatDate(guides[0].date)}. Built with {site.name}.
      </p>
    </>
  );
}
