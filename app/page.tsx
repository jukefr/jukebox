import Link from 'next/link';

import { pageMetadata } from '@/lib/seo';
import { site } from '@/site.config';
import { guides, formatDate } from '@/lib/guides';
import { Hero } from '@/components/hero';
import { SectionHead } from '@/components/section-head';
import { GuideList } from '@/components/guide-list';
import { AdSlot } from '@/components/ad-slot';
import { JsonLd } from '@/components/json-ld';
import { VanillaScript } from '@/components/vanilla-script';

export const metadata = pageMetadata({
  title: `${site.name} · Shared YouTube and SoundCloud queues`,
  description: site.description,
  path: '/',
});

export default function HomePage() {
  return (
    <>
      <JsonLd
        data={{
          '@context': 'https://schema.org',
          '@type': 'WebApplication',
          name: site.name,
          url: site.domain,
          description: site.description,
          applicationCategory: 'EntertainmentApplication',
          operatingSystem: 'Any',
          isAccessibleForFree: true,
          offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
          featureList: [
            'Shared YouTube and SoundCloud queue',
            'One-link rooms with no account required',
            'Host-controlled playback with browser-side players',
            'Rooms persist for 48 hours of inactivity',
          ],
        }}
      />

      <Hero
        eyebrow="Shared listening rooms"
        title={
          <>
            One queue. <em>Everyone in the room</em>.
          </>
        }
        lede="Start a room, send the link, and add YouTube videos or SoundCloud tracks. The host starts playback; every browser plays its own copy, so each person sets their own volume."
        actions={
          <>
            <a href="#start" className="button is-primary">
              Start a room
            </a>
            <Link href="/guides/start-a-listening-room" className="button is-ghost">
              How a room works
            </Link>
          </>
        }
        aside={
          <dl>
            <dt>Rooms</dt>
            <dd>Expire after 48 hours of inactivity</dd>
            <dt>Queue</dt>
            <dd>100 items, 15 adds per minute</dd>
            <dt>Accounts</dt>
            <dd>None</dd>
            <dt>Playback</dt>
            <dd>Every browser plays its own copy</dd>
          </dl>
        }
      />

      <section className="section" id="start">
        <div className="wrap">
          <div className="grid grid--2">
            <div>
              <SectionHead
                title="Start or join"
                description="Pick a display name, start a room, then send the link. A guest opens the same link and types a name."
              />
              <p className="muted" style={{ maxWidth: '52ch' }}>
                The room code is six characters. The invite link and the QR code in the room both
                point at the same address, so a phone can join without typing.
              </p>
            </div>

            <form className="entry-card" id="entry-form" noValidate>
              <label className="field-label" htmlFor="display-name">
                Your name
              </label>
              <input
                className="input"
                id="display-name"
                name="name"
                maxLength={24}
                placeholder="What should we call you?"
                autoComplete="nickname"
                spellCheck={false}
                required
              />

              <button className="button is-primary" id="create-btn" type="submit" value="create">
                Start a room
              </button>

              <div className="entry-or">
                <span>or join with a code</span>
              </div>

              <div className="entry-join">
                <input
                  className="input"
                  id="room-code"
                  maxLength={64}
                  placeholder="ABC123"
                  autoComplete="off"
                  spellCheck={false}
                  aria-label="Room code"
                />
                <button className="button" id="join-btn" type="submit" value="join">
                  Join room
                </button>
              </div>

              <p className="form-error" id="landing-error" role="alert" hidden />
              <p className="entry-fineprint">No account. No download. The queue lives on the server.</p>
            </form>
          </div>
        </div>
      </section>

      <section className="section">
        <div className="wrap">
          <SectionHead
            title="Three things to know"
            description="The rest is the queue."
          />

          <div className="grid grid--3">
            <div className="cell">
              <span className="cell__label">01</span>
              <h3>Anyone can add</h3>
              <p>
                Paste a public YouTube video or an individual SoundCloud track. Titles and artwork
                come from the providers' public oEmbed data, so there is no API key to manage.
              </p>
            </div>
            <div className="cell">
              <span className="cell__label">02</span>
              <h3>Everyone sees the queue</h3>
              <p>
                Adds, removals, drag order and shuffle are stored on the server and pushed to every
                open client. The host can remove any item; a guest can remove their own.
              </p>
            </div>
            <div className="cell">
              <span className="cell__label">03</span>
              <h3>Playback stays local</h3>
              <p>
                The server keeps a playback anchor. The host reports play, pause and seek. Each
                browser runs its own YouTube or SoundCloud player and corrects drift.
              </p>
            </div>
          </div>
        </div>
      </section>

      <AdSlot slot="inline" />

      <section className="section">
        <div className="wrap">
          <SectionHead
            title="Host rules, in one table"
            description="The room role travels with the browser's local identity, not with an account."
          />

          <div className="table-wrap">
            <table className="rule-table">
              <thead>
                <tr>
                  <th scope="col">Action</th>
                  <th scope="col">Host</th>
                  <th scope="col">Guest</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <th scope="row">Add a link</th>
                  <td>Yes</td>
                  <td>Yes</td>
                </tr>
                <tr>
                  <th scope="row">Reorder or shuffle</th>
                  <td>Yes</td>
                  <td>Yes</td>
                </tr>
                <tr>
                  <th scope="row">Remove their own item</th>
                  <td>Yes</td>
                  <td>Yes</td>
                </tr>
                <tr>
                  <th scope="row">Remove anyone's item</th>
                  <td>Yes</td>
                  <td>No</td>
                </tr>
                <tr>
                  <th scope="row">Play, pause, seek, skip</th>
                  <td>Yes</td>
                  <td>No</td>
                </tr>
                <tr>
                  <th scope="row">Take over when the host leaves</th>
                  <td>Not needed</td>
                  <td>Yes</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <section className="section">
        <div className="wrap">
          <SectionHead
            title="Guides"
            description="Three notes for the first room."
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
            title="Questions worth asking first"
            description="Short answers before you send the link."
            action={
              <Link href="/faq" className="text-link">
                Full FAQ
              </Link>
            }
          />

          <div className="faq">
            <details>
              <summary>Do I need an account?</summary>
              <p>
                No. Type a display name, start or open a room, and you are in. The name and a local
                user id stay in this browser's storage.
              </p>
            </details>
            <details>
              <summary>What can I add?</summary>
              <p>
                Public YouTube videos and individual SoundCloud tracks. SoundCloud sets and
                playlists are rejected; paste one track at a time.
              </p>
            </details>
            <details>
              <summary>Why does each browser play its own audio?</summary>
              <p>
                Browsers block autoplay with sound, and a shared stream would need a server to mix
                and host audio. Each browser runs the official player, starts muted, and shows a
                tap-to-play prompt. The host's playback state is the anchor.
              </p>
            </details>
            <details>
              <summary>How long does a room last?</summary>
              <p>
                The room file is written to disk, so a restart does not empty the queue. A room is
                removed after 48 hours without activity.
              </p>
            </details>
          </div>
        </div>
      </section>

      <p className="wrap mono muted" style={{ fontSize: 'var(--text-xs)', paddingBottom: '2rem' }}>
        Last updated {formatDate(guides[0].date)}. Built with {site.name}.
      </p>

      <VanillaScript src="/js/landing.js" />
    </>
  );
}
