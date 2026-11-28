import Link from 'next/link';

import { pageMetadata } from '@/lib/seo';
import { site } from '@/site.config';
import { JsonLd } from '@/components/json-ld';
import { SectionHead as SiteHead } from '@/components/section-head';

export const metadata = pageMetadata({
  title: `Style guide · ${site.name}`,
  description: 'The components, tokens and patterns every site in this family shares.',
  path: '/styleguide',
  noindex: true,
});

const colours = [
  { name: 'bg', value: 'var(--c-bg)' },
  { name: 'bg deep', value: 'var(--c-bg-deep)' },
  { name: 'surface', value: 'var(--c-surface)' },
  { name: 'surface alt', value: 'var(--c-surface-alt)' },
  { name: 'line', value: 'var(--c-line)' },
  { name: 'text', value: 'var(--c-text)' },
  { name: 'muted', value: 'var(--c-muted)' },
  { name: 'accent', value: 'var(--c-accent)' },
  { name: 'pink', value: 'var(--c-pink)' },
  { name: 'warn', value: 'var(--c-warn)' },
  { name: 'danger', value: 'var(--c-danger)' },
  { name: 'ok', value: 'var(--c-ok)' },
];

function Swatch({ name, value }: { name: string; value: string }) {
  return (
    <div>
      <div
        style={{
          background: value,
          height: 56,
          border: '1px solid var(--c-line)',
          borderRadius: 'var(--radius-sm)',
        }}
      />
      <p className="mono" style={{ fontSize: 'var(--text-xs)', margin: '0.4rem 0 0' }}>
        {name}
      </p>
      <p className="mono muted" style={{ fontSize: '0.68rem', margin: 0 }}>
        {value}
      </p>
    </div>
  );
}

function Head({ children }: { children: React.ReactNode }) {
  return <SiteHead title={children} />;
}

export default function StyleGuidePage() {
  return (
    <>
      <JsonLd
        data={{
          '@context': 'https://schema.org',
          '@type': 'WebPage',
          name: 'Style guide',
          isPartOf: { '@type': 'WebSite', name: site.name, url: site.domain },
        }}
      />

      <div id="top" className="wrap" style={{ paddingBlock: 'clamp(2.5rem, 6vw, 4rem)' }}>
        <p className="eyebrow">Internal</p>
        <h1 style={{ maxWidth: '18ch', marginBottom: '0.4rem' }}>Style guide</h1>
        <p className="lede">
          The house style for every site in this family. If a page needs something that is not here,
          add it here first.
        </p>

        <p className="mono muted" style={{ fontSize: 'var(--text-xs)', marginTop: '1rem' }}>
          noindex · not in the sitemap · light and dark both supported
        </p>
      </div>

      <section className="section">
        <div className="wrap">
          <Head>Colour</Head>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fill, minmax(120px, 1fr))',
              gap: '1rem',
            }}
          >
            {colours.map((colour) => (
              <Swatch key={colour.name} {...colour} />
            ))}
          </div>
          <p className="muted" style={{ marginTop: '1rem', fontSize: '0.9rem' }}>
            One accent per site. If everything is accented, nothing is. Change the value in{' '}
            <code>styles/tokens.css</code>, not in a component.
          </p>
        </div>
      </section>

      <section className="section">
        <div className="wrap">
          <Head>Type</Head>
          <div className="grid grid--2">
            <div className="cell">
              <span className="cell__label">Heading · IBM Plex Sans</span>
              <p
                style={{
                  fontFamily: 'var(--font-sans)',
                  fontWeight: 400,
                  fontSize: '2.6rem',
                  lineHeight: 1.04,
                  letterSpacing: '-0.02em',
                  color: 'var(--c-text-strong)',
                  margin: 0,
                }}
              >
                Headlines carry the page
              </p>
              <p
                style={{
                  fontFamily: 'var(--font-sans)',
                  fontWeight: 600,
                  fontSize: '1.12rem',
                  color: 'var(--c-text-strong)',
                  margin: '0.9rem 0 0',
                }}
              >
                Subheadings use a smaller size and a heavier weight.
              </p>
            </div>
            <div className="cell">
              <span className="cell__label">Body · IBM Plex Sans</span>
              <p style={{ margin: 0 }}>
                Body copy sits at 1rem with 1.6 line height. Long text is capped at 66 characters.
                Never justify it, never centre more than two lines.
              </p>
              <span
                className="cell__label"
                style={{ margin: '1.4rem 0 var(--sp-2)' }}
              >
                Label and code · JetBrains Mono
              </span>
              <p className="mono" style={{ margin: 0, fontSize: 'var(--text-sm)' }}>
                Mono for labels, numbers and anything you would type.
              </p>
              <p className="mono" style={{ margin: '0.8rem 0 0', fontSize: 'var(--text-sm)' }}>
                <code>--font-mono</code> holds the family.
              </p>
            </div>
          </div>
        </div>
      </section>

      <section className="section">
        <div className="wrap">
          <Head>Buttons</Head>
          <div className="actions" style={{ marginTop: 0 }}>
            <button className="button is-primary">Primary action</button>
            <button className="button">Secondary</button>
            <button className="button is-ghost">Ghost</button>
            <button className="button is-small">Small</button>
            <button className="button" disabled>
              Disabled
            </button>
          </div>
          <p className="muted" style={{ marginTop: '1rem', fontSize: '0.9rem' }}>
            One primary button per screen. Buttons are 44px tall, square corners, mono label.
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
              <p className="muted" style={{ fontSize: '0.9rem', margin: 0 }}>
                Inputs use the surface colour, a 1px border and an accent focus ring. Bulma's default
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
              <span className="cell__label">01</span>
              <h3>Hairline grid</h3>
              <p>One pixel gaps in the line colour. No shadows, no floating cards.</p>
            </div>
            <div className="cell">
              <span className="cell__label">02</span>
              <h3>Cells, not cards</h3>
              <p>Padding is consistent. A cell can hold text, a number or a form.</p>
            </div>
            <div className="cell">
              <span className="cell__label">03</span>
              <h3>One breakpoint</h3>
              <p>Single column below 900px. Everything else is fluid.</p>
            </div>
          </div>

          <div className="grid grid--2" style={{ marginTop: '1rem' }}>
            <div className="cell">
              <h3>Card</h3>
              <p className="muted" style={{ marginBottom: '1rem' }}>
                A card is a link. If it is not clickable, use a cell.
              </p>
              <a className="card" href="#top">
                <span className="card__meta">
                  <span>Guide</span>
                  <span>5 min</span>
                </span>
                <h3 style={{ marginBottom: '0.3rem' }}>Card title</h3>
                <p>One sentence about what the reader gets.</p>
              </a>
            </div>
            <div className="cell">
              <h3>Callout and tag</h3>
              <p>
                <span className="tag tag--accent">accent</span>{' '}
                <span className="tag">neutral</span>
              </p>
              <div className="callout" style={{ marginTop: '1rem' }}>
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
              This is the reading width for guides. It stays between 60 and 70 characters so the eye
              does not lose the line on the way back.
            </p>
            <h2>Section heading</h2>
            <p>
              A section heading has a rule above it. It is the only divider in prose. Do not add
              horizontal rules between paragraphs.
            </p>
            <h3>Subheading</h3>
            <p>
              Subheadings are smaller than section headings and heavier than body copy. Headings
              and body share one sans family, so size and weight separate the levels. Body links
              are <a href="#top">accent coloured</a> with an offset underline.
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
                  <td>66ch</td>
                </tr>
                <tr>
                  <td>Body size</td>
                  <td>1.02rem in prose</td>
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
                border: '1px dashed var(--c-line)',
                padding: '1.5rem',
                color: 'var(--c-faint)',
                fontFamily: 'var(--font-mono)',
                fontSize: 'var(--text-xs)',
              }}
            >
              728 × 90 or responsive
            </div>
          </div>
          <p className="muted" style={{ fontSize: '0.9rem' }}>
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
              <ul style={{ paddingLeft: '1.1rem', color: 'var(--c-muted)' }}>
                <li>Name the failure, then the fix.</li>
                <li>Use a number when you have one.</li>
                <li>Short sentences are allowed. So are long ones.</li>
                <li>Leave the reader's intelligence alone.</li>
              </ul>
            </div>
            <div className="cell">
              <h3>Not this</h3>
              <ul style={{ paddingLeft: '1.1rem', color: 'var(--c-muted)' }}>
                <li>“Seamless, powerful and intuitive.”{/* copy-ok: example of what not to write */}</li>
                <li>Three adjectives where one noun would do.</li>
                <li>A closing line that repeats the paragraph.</li>
                <li>Bold labels on every list item.</li>
              </ul>
            </div>
          </div>
        </div>
      </section>

      <div className="wrap" style={{ paddingBottom: '3rem' }}>
        <p className="mono muted" style={{ fontSize: 'var(--text-xs)' }}>
          Questions about a component go to <Link href="/contact">{site.email}</Link>.
        </p>
      </div>
    </>
  );
}
