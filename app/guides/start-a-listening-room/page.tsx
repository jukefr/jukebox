import Link from 'next/link';

import { pageMetadata } from '@/lib/seo';
import { guideBySlug, formatDate } from '@/lib/guides';
import { Article } from '@/components/article';
import { JsonLd } from '@/components/json-ld';
import { site } from '@/site.config';

const guide = guideBySlug('start-a-listening-room')!;

export const metadata = pageMetadata({
  title: `${guide.title} · ${site.name}`,
  description: guide.description,
  path: `/guides/${guide.slug}`,
  type: 'article',
});

export default function StartRoomGuide() {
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
          A room is a shared queue plus one playback position. There is no account and no install.
          The person who creates the room is the host until they leave or hand it over.
        </p>

        <h2>Create the room</h2>
        <ol>
          <li>Open the home page and type a display name. It can be a first name or a nickname.</li>
          <li>Press <strong>Start a room</strong>. The server creates a six character code and a room name.</li>
          <li>Copy the invite link from the room header, or let someone scan the QR code.</li>
        </ol>
        <p>
          The name is stored in this browser's local storage. The room code is in the URL, so a
          refresh keeps you in the same room.
        </p>

        <h2>Join from the invite</h2>
        <p>
          The guest opens the link and gets a name prompt. They type a name and press{' '}
          <strong>Join room</strong>. They do not need the code unless they are joining from the home
          page instead of a link.
        </p>
        <p>
          Everyone in the room sees the same queue and the same now playing item. Presence in the
          header shows who is connected. The host has a small crown on their avatar.
        </p>

        <h2>Who can do what</h2>
        <p>
          Anyone can add a link, reorder the queue, turn shuffle on, and remove an item they added.
          The host can also play an item now, skip the current item, seek, and remove anyone's item.
        </p>
        <p>
          Only the host's player reports playback. A guest's player follows the server anchor and
          corrects drift. That is why every browser needs its own tap to start audio.
        </p>

        <h2>When the host leaves</h2>
        <p>
          Playback freezes at the last reported position. A banner offers <strong>Take over</strong>{' '}
          to everyone still in the room. After 30 seconds the longest present guest becomes host
          automatically. The new host presses play to resume from the frozen position.
        </p>

        <h2>What happens to the room</h2>
        <p>
          The queue and playback anchor are written to <code>data/rooms.json</code>. A server restart
          reloads the file. A room with no activity for 48 hours is removed on the next cleanup pass.
        </p>

        <p>
          Next: <Link href="/guides/share-a-music-queue">share a music queue</Link>, or read{' '}
          <Link href="/guides/fix-embedded-playback">why a track can stay silent</Link>.
        </p>
      </Article>
    </>
  );
}
