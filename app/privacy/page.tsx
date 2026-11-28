import { pageMetadata } from '@/lib/seo';
import { site } from '@/site.config';
import { Hero } from '@/components/hero';

export const metadata = pageMetadata({
  title: `Privacy · ${site.name}`,
  description: 'What a room stores, what stays in your browser, and what YouTube, SoundCloud and the host see.',
  path: '/privacy',
});

export default function PrivacyPage() {
  return (
    <>
      <Hero
        eyebrow="Privacy"
        title={
          <>
            A room stores the <em>queue, not a profile</em>.
          </>
        }
        lede="Last updated 28 November 2026."
      />

      <section className="section">
        <div className="wrap--prose prose">
          <h2>What the server stores</h2>
          <p>
            When you create or join a room, the server writes the room code, room name, your display
            name, a random user id for this browser, the links in the queue, who added each link, and
            the current playback position. It also records when the room was created and last
            updated.
          </p>
          <p>
            That data lives in a JSON file on the server. It is visible to anyone who has the room
            code or link. There is no separate account record and no email address attached to a
            room.
          </p>

          <h2>How long it lasts</h2>
          <p>
            A room is removed after 48 hours without activity. A server restart reloads the file, so
            the room can survive a deploy. Removing a queue item deletes it from the file on the next
            write.
          </p>

          <h2>What stays in your browser</h2>
          <p>The room page uses local storage for four things:</p>
          <ul>
            <li>
              <code>jukebox:user-id</code>, a random id so a reconnect is still you.
            </li>
            <li>
              <code>jukebox:name</code>, the display name you typed.
            </li>
            <li>
              <code>jukebox:volume</code>, your per-device volume level.
            </li>
            <li>
              <code>consent.ads.v1</code>, only if an advertising consent banner is shown.
            </li>
          </ul>
          <p>
            You can clear these through your browser's site-data settings. Clearing the user id means
            the room sees you as a new guest.
          </p>

          <h2>YouTube and SoundCloud</h2>
          <p>
            Playback uses the providers' official embedded players. When a player loads, YouTube or
            SoundCloud may receive your IP address, user agent and the track you opened, and may set
            its own cookies or local storage. Jukebox does not control those players. Their privacy
            policies apply.
          </p>
          <p>
            The server also asks the providers' public oEmbed endpoints for a title, author and
            artwork when a link is added. That request contains the track URL, not your identity.
          </p>

          <h2>Advertising and analytics</h2>
          <p>
            Advertising is off in this build. If it is enabled later, Google AdSense loads only after
            you accept the consent banner. Google and its partners may set cookies or use device
            identifiers to measure and personalise ads. Declining means the script is not loaded.
          </p>
          <p>
            No analytics script is configured. If one is added, it will be listed in{' '}
            <code>site.config.ts</code> and should sit behind the same consent choice.
          </p>

          <h2>Server logs</h2>
          <p>
            The hosting provider records standard request data: IP address, user agent, requested URL
            and time. The logs are used for security and uptime. They are not joined to room data to
            build a profile.
          </p>

          <h2>Your rights</h2>
          <p>
            Because rooms are keyed by a random id and expire, there is usually nothing to export.
            For a deletion or access question, write to <a href={`mailto:${site.email}`}>{site.email}</a>{' '}
            with the room code and the display name. If the room is still active, the operator can
            remove it.
          </p>

          <h2>Children</h2>
          <p>
            The site is not directed at children under 13 and does not knowingly collect information
            from them.
          </p>

          <h2>Changes</h2>
          <p>
            If this policy changes, the date at the top changes with it. Material changes will be
            noted on the <a href="/about">about page</a>.
          </p>
        </div>
      </section>
    </>
  );
}
