import Link from 'next/link';

import { pageMetadata } from '@/lib/seo';
import { site } from '@/site.config';
import { Hero } from '@/components/hero';
import { GuideList } from '@/components/guide-list';

export const metadata = pageMetadata({
  title: `Guides · ${site.name}`,
  description: 'Start a room, share a YouTube and SoundCloud queue, and fix the common embedded playback problems.',
  path: '/guides',
});

export default function GuidesPage() {
  return (
    <>
      <Hero
        eyebrow="Guides"
        title={
          <>
            The room, <em>step by step</em>.
          </>
        }
        lede="Three notes on running a listening room: how to start one, how the shared queue behaves, and why a track sometimes stays silent."
        actions={
          <Link href="/guides/start-a-listening-room" className="button is-primary">
            Start with a room
          </Link>
        }
      />

      <section className="section">
        <div className="wrap">
          <GuideList />
        </div>
      </section>
    </>
  );
}
