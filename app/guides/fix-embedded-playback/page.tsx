import Link from 'next/link';

import { pageMetadata } from '@/lib/seo';
import { guideBySlug, formatDate } from '@/lib/guides';
import { Article } from '@/components/article';
import { JsonLd } from '@/components/json-ld';
import { site } from '@/site.config';

const guide = guideBySlug('fix-embedded-playback')!;

export const metadata = pageMetadata({
  title: `${guide.title} · ${site.name}`,
  description: guide.description,
  path: `/guides/${guide.slug}`,
  type: 'article',
});

export default function PlaybackGuide() {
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
          Most playback complaints come from the browser, not the queue. Here are the common ones in
          the order worth checking.
        </p>

        <h2>The room is playing, but this browser is silent</h2>
        <p>
          Browsers block audio until the page has had a real click or tap. Jukebox starts every
          player muted and shows a <strong>Tap for sound</strong> pill over the stage. Press it once
          on each device. After that, play and pause follow the room.
        </p>
        <p>
          The volume slider is per device and remembered in local storage. Check it before you blame
          the track.
        </p>

        <h2>YouTube says the owner does not allow embedding</h2>
        <p>
          Some videos are restricted to the YouTube page. The room cannot override that. The host's
          player reports the error and skips to the next item after a moment. If the whole queue is
          restricted, add a different upload of the same video or use a SoundCloud track.
        </p>
        <p>
          Private, removed and age-restricted videos fail the same way. A video that plays in a
          normal tab can still refuse an iframe.
        </p>

        <h2>A SoundCloud link is rejected</h2>
        <p>
          Sets and playlists are not supported. Use the individual track page. A private or
          non-embeddable track is rejected when the server asks for its oEmbed data. The queue reports
          which of the two happened in the form error.
        </p>

        <h2>The host tab closed</h2>
        <p>
          Playback freezes when the host disconnects. The queue stays. A guest can press{' '}
          <strong>Take over</strong> and press play to resume from the frozen position. After 30
          seconds the longest present guest is made host automatically.
        </p>

        <h2>Phone cannot open the invite</h2>
        <p>
          A QR code that points at <code>localhost</code> or <code>127.0.0.1</code> only works on the
          machine that runs the server. Use the machine's network address on the same Wi-Fi, or the
          public HTTPS address. The QR modal warns when the address is local.
        </p>

        <h2>SoundCloud needs one more tap</h2>
        <p>
          The SoundCloud widget is an iframe. Some browsers need a second interaction after the
          first tap, especially on iOS. If the track loads but does not start, press the play control
          once. The room will keep it in sync after that.
        </p>

        <h2>Still stuck</h2>
        <p>
          Skip the item and add it again. If it fails twice, it is almost certainly the source, not
          the room. The <Link href="/faq">FAQ</Link> has the shorter version of these answers.
        </p>

        <p>
          Back to <Link href="/guides/share-a-music-queue">sharing a music queue</Link>.
        </p>
      </Article>
    </>
  );
}
