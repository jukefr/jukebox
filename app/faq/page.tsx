import Link from 'next/link';

import { pageMetadata } from '@/lib/seo';
import { site } from '@/site.config';
import { Hero } from '@/components/hero';
import { JsonLd } from '@/components/json-ld';

const faqs = [
  {
    q: 'Do I need an account?',
    a: 'No. Type a display name, start a room or open a room link, and you are in. The name and a random user id stay in this browser.',
  },
  {
    q: 'What can I add to a room?',
    a: 'Public YouTube videos and individual SoundCloud tracks. SoundCloud sets, playlists and private tracks are rejected. YouTube videos that do not allow embedding will fail in the player.',
  },
  {
    q: 'Why does every browser start muted?',
    a: 'Browsers block audio until the page has had a real click or tap. Each player starts muted and shows a tap-for-sound button. Press it once per device, then playback follows the room.',
  },
  {
    q: 'Who controls playback?',
    a: 'The host. They can play, pause, seek, skip and play a queued item now. Guests can add, reorder, shuffle and remove their own items. If the host leaves, a guest can take over.',
  },
  {
    q: 'How long does a room last?',
    a: 'The room file is written to disk, so a restart does not empty the queue. A room is removed after 48 hours without activity.',
  },
  {
    q: 'How many items can a room hold?',
    a: '100 items including the current one, and 15 adds per person per minute per room. The limits are per room, not per account.',
  },
  {
    q: 'Can I use it on my phone?',
    a: 'Yes. Open the invite link, type a name and join. The QR code in the room is the quickest way in. Each device has its own volume and its own tap-to-play prompt.',
  },
  {
    q: 'Why does the QR code not work from my phone?',
    a: 'A QR code that points at localhost only works on the machine running the server. Use your network address on the same Wi-Fi, or the public HTTPS address. The QR modal warns when the address is local.',
  },
  {
    q: 'Does it work without JavaScript?',
    a: 'The guides and legal pages render on the server and are readable without JavaScript. A room needs JavaScript for the socket connection, the queue and the players.',
  },
  {
    q: 'Are there ads?',
    a: 'Not in this build. If advertising is enabled later, it loads only after you accept the consent banner. Declining keeps the script off the page.',
  },
];

export const metadata = pageMetadata({
  title: `FAQ · ${site.name}`,
  description: 'Accounts, supported links, muted players, host controls, room limits and QR codes.',
  path: '/faq',
});

export default function FaqPage() {
  return (
    <>
      <JsonLd
        data={{
          '@context': 'https://schema.org',
          '@type': 'FAQPage',
          mainEntity: faqs.map((item) => ({
            '@type': 'Question',
            name: item.q,
            acceptedAnswer: { '@type': 'Answer', text: item.a },
          })),
        }}
      />

      <Hero
        eyebrow="FAQ"
        title={
          <>
            Questions before you <em>send the link</em>.
          </>
        }
        lede="The short answers. Each guide goes one level deeper."
      />

      <section className="section">
        <div className="wrap--prose">
          <div className="faq">
            {faqs.map((item) => (
              <details key={item.q}>
                <summary>{item.q}</summary>
                <p>{item.a}</p>
              </details>
            ))}
          </div>

          <p style={{ marginTop: '2rem' }}>
            Something missing? <Link href="/contact">Send a note</Link>, or read{' '}
            <Link href="/guides/fix-embedded-playback">the playback guide</Link>.
          </p>
        </div>
      </section>
    </>
  );
}
