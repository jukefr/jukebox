import Link from 'next/link';

import { pageMetadata } from '@/lib/seo';
import { guideBySlug, formatDate } from '@/lib/guides';
import { Article } from '@/components/article';
import { JsonLd } from '@/components/json-ld';
import { site } from '@/site.config';

const guide = guideBySlug('share-a-music-queue')!;

export const metadata = pageMetadata({
  title: `${guide.title} · ${site.name}`,
  description: guide.description,
  path: `/guides/${guide.slug}`,
  type: 'article',
});

export default function ShareQueueGuide() {
  return (
    <>
      <JsonLd
        data={{
          '@context': 'https://schema.org',
          '@type': 'Article',
          headline: guide.title,
          description: guide.description,
          datePublished: guide.date,
          dateModified: guide.date,
          author: { '@type': 'Organization', name: site.name },
        }}
      />

      <Article
        title={guide.title}
        description={guide.description}
        meta={`${guide.minutes} min read · ${formatDate(guide.date)}`}
      >
        <p>
          The queue is the part everyone touches. The rules are small, but they explain most of the
          confusion in a busy room.
        </p>

        <h2>Add a link</h2>
        <p>
          Paste a YouTube watch, share, shorts or live link. A bare eleven character video id also
          works. For SoundCloud, paste one track page, not a set or playlist.
        </p>
        <pre>
          <code>{`https://www.youtube.com/watch?v=aqz-KE-bpKQ
https://youtu.be/dQw4w9WgXcQ
https://soundcloud.com/forss/flickermood`}</code>
        </pre>
        <p>
          The server asks the provider for the title, author and artwork. No API key is involved. The
          first item in an empty room starts playing immediately. Later items wait in the queue.
        </p>
        <p>
          A duplicate is rejected by provider and source id, not by the exact URL. A share link with
          tracking parameters is still the same track.
        </p>

        <h2>Reorder by drag or keyboard</h2>
        <p>
          Drag the grip or the artwork to move an item. On a phone, press and hold briefly before you
          drag. The focused grip also responds to <kbd>ArrowUp</kbd> and <kbd>ArrowDown</kbd>, which
          is the only way to reorder from a keyboard.
        </p>
        <p>
          The new order is sent to the server and pushed to every client. If the queue changed while
          you were dragging, the server rejects the stale order and the list snaps back.
        </p>

        <h2>Shuffle</h2>
        <p>
          Shuffle randomises the waiting queue and keeps the old order in memory. Turning it off
          restores that order. Items added while shuffle is on sit at the end of the restored queue.
          Dragging an item by hand exits shuffle and keeps the order you chose.
        </p>

        <h2>Remove an item</h2>
        <p>
          A guest can remove anything they added. The host can remove anything. Removing the current
          item advances to the next one. Removing a queued item leaves the current track alone.
        </p>

        <h2>Limits</h2>
        <ul>
          <li>100 items per room, including the current one.</li>
          <li>15 adds per person per minute per room.</li>
          <li>Rooms expire after 48 hours without activity.</li>
        </ul>
        <p>
          The limits are there to keep one person from filling the queue or hammering a provider's
          oEmbed endpoint. They are not a moderation system. Treat the room link like a party invite.
        </p>

        <p>
          Next: <Link href="/guides/fix-embedded-playback">fix embedded playback</Link>, or go back
          to <Link href="/guides/start-a-listening-room">starting a room</Link>.
        </p>
      </Article>
    </>
  );
}
