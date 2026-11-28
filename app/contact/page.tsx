import Link from 'next/link';

import { pageMetadata } from '@/lib/seo';
import { site } from '@/site.config';
import { Hero } from '@/components/hero';

export const metadata = pageMetadata({
  title: `Contact · ${site.name}`,
  description: 'Report a room bug, a broken link, or a licensing question. One address, read by a person.',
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
            <li>A room that will not create or join, with the room code and the time.</li>
            <li>A link that is accepted but never plays, with the URL and the provider.</li>
            <li>A queue or host role that behaves differently from the guide.</li>
            <li>A privacy, licensing or takedown question.</li>
          </ul>

          <h2>What to include</h2>
          <p>
            The room code, the browser and version, and whether you were host or guest. Do not send a
            password or an API key, because Jukebox does not use either. If the problem is a specific
            track, the URL is enough.
          </p>

          <h2>What to expect</h2>
          <p>
            A few days, usually. This is a small project, not a support desk. Rooms are temporary and
            there are no accounts to recover.
          </p>

          <p>
            The <Link href="/faq">FAQ</Link> covers the common playback and host questions first.
          </p>
        </div>
      </section>
    </>
  );
}
