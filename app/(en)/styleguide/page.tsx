import Link from 'next/link';

import { pageMetadata } from '@/lib/seo';
import { site } from '@/site.config';
import { JsonLd } from '@/components/json-ld';
import { SectionHead as SiteHead } from '@/components/section-head';

export const metadata = pageMetadata({
  title: `Style guide, ${site.name}`,
  description: 'The components, tokens and patterns used across Jukebox.',
  path: '/styleguide',
  noindex: true,
});

const colours = [
  { name: 'paper', value: 'var(--color-paper)' },
  { name: 'paper 2', value: 'var(--color-paper-2)' },
  { name: 'paper 3', value: 'var(--color-paper-3)' },
  { name: 'ink', value: 'var(--color-ink)' },
  { name: 'muted', value: 'var(--color-muted)' },
  { name: 'rule', value: 'var(--color-rule)' },
  { name: 'pass 1 (trans blue)', value: 'var(--color-accent)' },
  { name: 'pass 2 (trans pink)', value: 'var(--color-accent-2)' },
  { name: 'overprint mix', value: 'var(--color-mix)' },
  { name: 'error', value: 'var(--color-error)' },
  { name: 'success', value: 'var(--color-success)' },
];

function Swatch({ name, value }: { name: string; value: string }) {
  return (
    <div>
      <div
        style={{
          background: value,
          height: 56,
          border: 'var(--rule-ink) solid var(--color-ink)',
        }}
      />
      <p style={{ fontSize: 'var(--text-sm)', marginTop: 'var(--space-xs)' }}>{name}</p>
      <p className="mono muted" style={{ fontSize: 'var(--text-xs)' }}>
        {value}
      </p>
    </div>
  );
}

function Head({ children }: { children: React.ReactNode }) {
  return <SiteHead title={children} layout="stack" />;
}

export default function StyleGuidePage() {
  return (
    <div className="styleguide-root">
      <JsonLd
        data={{
          '@context': 'https://schema.org',
          '@type': 'WebPage',
          name: 'Style guide',
          isPartOf: { '@type': 'WebSite', name: site.name, url: site.domain },
        }}
      />

      <div id="top" className="wrap" style={{ paddingBlock: 'var(--space-2xl) var(--space-xl)' }}>
        <h1 style={{ marginBottom: 'var(--space-md)' }}>Style guide</h1>
        <p className="lede">
          The locked Overprint system for Jukebox. If a page needs something that is not here, add it
          here first.
        </p>

        <p className="muted" style={{ fontSize: 'var(--text-sm)', marginTop: 'var(--space-md)' }}>
          Internal reference, not in the sitemap. Cotton-white stock (light) with trans blue and
          trans pink passes is default; midnight stock (dark) is supported.
        </p>
      </div>

      <section className="section">
        <div className="wrap">
          <Head>Colour</Head>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))',
              gap: 'var(--space-md)',
            }}
          >
            {colours.map((colour) => (
              <Swatch key={colour.name} {...colour} />
            ))}
          </div>
          <p className="muted" style={{ marginTop: 'var(--space-md)' }}>
            Two screenprint ink passes on cotton-white stock. Change values in{' '}
            <code>styles/tokens.css</code>, not in a component.
          </p>
        </div>
      </section>

      <section className="section">
        <div className="wrap">
          <Head>Type</Head>
          <div className="grid grid--2">
            <div className="cell">
              <span className="cell__label">Display: Anybody</span>
              <p
                style={{
                  fontFamily: 'var(--font-display)',
                  fontWeight: 900,
                  fontStretch: 'var(--display-stretch)',
                  textTransform: 'uppercase',
                  fontSize: 'var(--text-3xl)',
                  lineHeight: 1.02,
                  letterSpacing: 'var(--tracking-display)',
                  color: 'var(--color-ink)',
                }}
              >
                Headlines carry the page
              </p>
              <p
                style={{
                  fontFamily: 'var(--font-display)',
                  fontWeight: 900,
                  fontStretch: 'var(--display-stretch)',
                  textTransform: 'uppercase',
                  fontSize: 'var(--text-lg)',
                  color: 'var(--color-ink)',
                }}
              >
                Subheadings stay wide and upright.
              </p>
            </div>
            <div className="cell">
              <span className="cell__label">Body: Archivo</span>
              <p>
                Body copy sits at 1rem with 1.55 line height. Long text is capped at 65 characters.
                Never justify it, never centre more than two lines.
              </p>
              <span className="cell__label" style={{ marginTop: 'var(--space-md)' }}>
                Outlier: JetBrains Mono
              </span>
              <p className="mono" style={{ fontSize: 'var(--text-sm)' }}>
                Mono is reserved for room codes and code blocks via <code>--font-outlier</code>.
              </p>
            </div>
          </div>
        </div>
      </section>

      <section className="section">
        <div className="wrap">
          <Head>Buttons</Head>
          <div className="actions">
            <button type="button" className="button is-primary">
              Primary action
            </button>
            <button type="button" className="button">
              Secondary
            </button>
            <button type="button" className="button is-ghost">
              Ghost
            </button>
            <button type="button" className="button is-small">
              Small
            </button>
            <button type="button" className="button" disabled>
              Disabled
            </button>
          </div>
          <p className="muted" style={{ marginTop: 'var(--space-md)' }}>
            One primary button per screen. Flat square ink controls, 48px tall on marketing pages.
          </p>
        </div>
      </section>

      <section className="section">
        <div className="wrap">
          <Head>Forms</Head>
          <div className="grid grid--2">
            <div className="cell">
              <div className="field">
                <label className="label" htmlFor="sg-text">
                  Text input
                </label>
                <div className="control">
                  <input id="sg-text" className="input" type="text" placeholder="example.com" />
                </div>
                <p className="help">Help text explains the format, not the obvious.</p>
              </div>
              <div className="field">
                <label className="label" htmlFor="sg-select">
                  Select
                </label>
                <div className="select is-fullwidth">
                  <select id="sg-select" defaultValue="one">
                    <option value="one">First option</option>
                    <option value="two">Second option</option>
                  </select>
                </div>
              </div>
              <div className="field">
                <label className="checkbox">
                  <input type="checkbox" defaultChecked /> Remember this choice
                </label>
              </div>
            </div>
            <div className="cell">
              <div className="field">
                <label className="label" htmlFor="sg-area">
                  Textarea
                </label>
                <textarea id="sg-area" className="textarea" rows={5} placeholder="Paste something" />
              </div>
              <p className="muted">
                Inputs sit square in a 2px ink outline with a crisp focus ring. Default framework
                shadows are removed.
              </p>
            </div>
          </div>
        </div>
      </section>

      <section className="section">
        <div className="wrap">
          <Head>Layout</Head>
          <div className="grid grid--3">
            <div className="cell">
              <h3>Four-pixel press bar</h3>
              <p>Ink press bars open each major band; hairlines part rows cleanly.</p>
            </div>
            <div className="cell">
              <h3>Two-pass fills</h3>
              <p>
                Trans blue and pink print flat over white stock, crossing to periwinkle where they
                meet.
              </p>
            </div>
            <div className="cell">
              <h3>One breakpoint</h3>
              <p>Single column below 60rem. Everything else aligns to twelve columns.</p>
            </div>
          </div>

          <div className="grid grid--2" style={{ marginTop: 'var(--space-lg)' }}>
            <div className="cell">
              <h3>Card</h3>
              <p className="muted">A card is a link. If it is not clickable, use a cell.</p>
              <a className="card" href="#top">
                <h3>Card title</h3>
                <p>One sentence about what the reader gets.</p>
                <span className="card__meta">Guide, 5 min</span>
              </a>
            </div>
            <div className="cell">
              <h3>Callout and tag</h3>
              <p>
                <span className="tag tag--accent">accent</span>{' '}
                <span className="tag">neutral</span>
              </p>
              <div className="callout">
                <p>A callout is for one aside per section. More than that is decoration.</p>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="section">
        <div className="wrap--prose">
          <Head>Prose</Head>
          <div className="prose">
            <p>
              This is the reading width for guides. It stays between 60 and 65 characters so the eye
              does not lose the line on the way back.
            </p>
            <h2>Section heading</h2>
            <p>
              A section heading has space above it. Do not add horizontal rules between paragraphs.
            </p>
            <h3>Subheading</h3>
            <p>
              Subheadings are smaller than section headings. Body links are{' '}
              <a href="#top">ink with a sky-blue underline</a> that turns solid on hover.
            </p>
            <ul>
              <li>Lists use accent markers.</li>
              <li>Each item is one line if possible.</li>
            </ul>
            <blockquote>
              <p>Pull quotes are for a sentence worth slowing down for, not for restating a heading.</p>
            </blockquote>
            <pre>
              <code>{`export function example() {
  return 'code blocks use the mono face';
}`}</code>
            </pre>
            <table>
              <thead>
                <tr>
                  <th>Thing</th>
                  <th>Value</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>Reading width</td>
                  <td>65ch</td>
                </tr>
                <tr>
                  <td>Body size</td>
                  <td>1rem in prose</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <section className="section">
        <div className="wrap--prose">
          <Head>Ad slot</Head>
          <div className="ad-slot">
            <span className="ad-slot__label">Advertisement</span>
            <div
              style={{
                border: 'var(--rule-hair) dashed var(--color-rule)',
                padding: 'var(--space-lg)',
                color: 'var(--color-muted)',
                fontFamily: 'var(--font-outlier)',
                fontSize: 'var(--text-xs)',
              }}
            >
              728 × 90 or responsive
            </div>
          </div>
          <p className="muted">
            The real component renders nothing while ads are disabled. Never place a slot above the
            main tool or between a form and its submit button.
          </p>
        </div>
      </section>

      <section className="section">
        <div className="wrap">
          <Head>Voice</Head>
          <div className="grid grid--2">
            <div className="cell">
              <h3>Write like this</h3>
              <ul style={{ paddingInlineStart: 'var(--space-md)', color: 'var(--color-muted)' }}>
                <li>Name the failure, then the fix.</li>
                <li>Use a number when you have one.</li>
                <li>Short sentences are allowed. So are long ones.</li>
                <li>Trust the reader to draw the conclusion.</li>
              </ul>
            </div>
            <div className="cell">
              <h3>Not this</h3>
              <ul style={{ paddingInlineStart: 'var(--space-md)', color: 'var(--color-muted)' }}>
                <li>Fast, simple and intuitive.</li>
                <li>Three adjectives where one noun would do.</li>
                <li>A closing line that repeats the paragraph.</li>
                <li>Bold labels on every list item.</li>
              </ul>
            </div>
          </div>
        </div>
      </section>

      <div className="wrap" style={{ paddingBottom: 'var(--space-2xl)' }}>
        <p className="muted" style={{ fontSize: 'var(--text-sm)' }}>
          Questions about a component go to <Link href="/contact">{site.email}</Link>.
        </p>
      </div>
    </div>
  );
}
