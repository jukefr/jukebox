import Link from 'next/link';

import { pageMetadata } from '@/lib/seo';
import { site } from '@/site.config';
import { Hero } from '@/components/hero';

export const metadata = pageMetadata({
  title: `About · ${site.name}`,
  description: 'A shared YouTube and SoundCloud queue with server-backed rooms, no accounts, and playback in each browser.',
  path: '/about',
});

export default function AboutPage() {
  return (
    <>
      <Hero
        eyebrow="About"
        title={
          <>
            A queue for a room full of <em>different devices</em>.
          </>
        }
        lede="Jukebox keeps one queue and one playback position on the server. Every browser runs its own YouTube or SoundCloud player, so the group stays together without a shared audio stream."
      />

      <section className="section">
        <div className="wrap--prose prose">
          <h2>What it does</h2>
          <p>
            One person starts a room and shares a six character code or a link. Anyone with the link
            can add public YouTube videos and individual SoundCloud tracks. The queue, the current
            item and the playback anchor are stored on the server and pushed to every connected
            client over Socket.IO.
          </p>
          <p>
            The host's player is the clock. It reports play, pause, seek and the end of a track.
            Guests follow that anchor and correct drift. Each guest still has their own volume and
            has to tap once before the browser allows sound.
          </p>

          <h2>Why playback is not streamed</h2>
          <p>
            A shared stream would mean downloading or re-encoding provider media on the server and
            sending it to every listener. That adds bandwidth, licensing questions and a single point
            of failure. It also breaks the providers' own players. Jukebox takes the smaller path:
            the server keeps state, the browser keeps the media.
          </p>

          <h2>What is stored</h2>
          <p>
            Rooms live in a JSON file on the server, written atomically so a crash does not leave a
            half file. There is no database and no account table. Display names and the links you add
            are part of the room and are visible to anyone with the room code. A room is removed
            after 48 hours without activity.
          </p>

          <h2>What it deliberately leaves out</h2>
          <ul>
            <li>No accounts, passwords or profiles.</li>
            <li>No server-side media downloads or re-hosting.</li>
            <li>No playlists or sets. One track per link.</li>
            <li>No moderation beyond the host role. The link is the invite.</li>
            <li>No analytics or advertising while the site is being built.</li>
          </ul>

          <h2>Where it came from</h2>
          <p>
            Jukebox is a first-party rebuild of the listening-room parts of Katebox. The room server,
            queue rules and browser player were ported with the rights holder's permission. The
            notice file records the revision and the two vendored MIT libraries.
          </p>

          <p>
            Read <Link href="/guides/start-a-listening-room">how to start a room</Link> or{' '}
            <Link href="/contact">send a note</Link>.
          </p>
        </div>
      </section>
    </>
  );
}
