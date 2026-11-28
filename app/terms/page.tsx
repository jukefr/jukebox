import { pageMetadata } from '@/lib/seo';
import { site } from '@/site.config';
import { Hero } from '@/components/hero';

export const metadata = pageMetadata({
  title: `Terms · ${site.name}`,
  description: 'The short terms for using Jukebox: your room, your links, no warranty, and the host role.',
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
            You may use Jukebox for personal listening rooms at no cost. There is no account to
            create and no subscription. The service is provided as a convenience, not as a storage
            product.
          </p>

          <h2>Your room</h2>
          <p>
            You are responsible for the links you add and the name you use. Anyone with the room
            code can see the queue and the display names of people in the room. Do not put private
            information in a display name.
          </p>
          <p>
            A room is temporary. It expires after 48 hours without activity, and the operator may
            remove a room that is used for abuse or that creates a legal problem.
          </p>

          <h2>Third-party media</h2>
          <p>
            Jukebox embeds players and metadata from YouTube and SoundCloud. It does not host, copy or
            re-stream their media. Your use of a video or track is between you and the provider.
            Respect their terms and the rights of the people who made the work.
          </p>

          <h2>Acceptable use</h2>
          <p>Do not use a room to:</p>
          <ul>
            <li>distribute malware, phishing links or fraudulent pages;</li>
            <li>harass another person or flood a room with unwanted links;</li>
            <li>infringe copyright or bypass a provider's access controls;</li>
            <li>impersonate a person or organisation in order to deceive.</li>
          </ul>

          <h2>The host role</h2>
          <p>
            The person who creates a room can control playback and remove any item. The role can move
            to another person when the host leaves. The host role is not a moderation appointment and
            does not give anyone rights over another person's content.
          </p>

          <h2>No warranty</h2>
          <p>
            The site is provided as is, without warranty of any kind. A provider can change its
            embed rules at any time, and a link that worked yesterday can fail today. Test a room
            before you rely on it for an event.
          </p>

          <h2>Limitation of liability</h2>
          <p>
            To the extent permitted by law, the operator is not liable for indirect or consequential
            loss arising from use of the site, including a room that expires, a track that will not
            play, or a queue that is changed by another person in the room.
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
