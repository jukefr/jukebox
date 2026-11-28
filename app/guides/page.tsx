import Link from 'next/link';

import { pageMetadata } from '@/lib/seo';
import { site } from '@/site.config';
import { Hero } from '@/components/hero';
import { GuideList } from '@/components/guide-list';

export const metadata = pageMetadata({
  title: `Guides · ${site.name}`,
  description: 'Deploy a Next site to a VPS, add a page without breaking the sitemap, and turn on AdSense without wrecking Core Web Vitals.',
  path: '/guides',
});

export default function GuidesPage() {
  return (
    <>
      <Hero
        eyebrow="Guides"
        title={
          <>
            The parts that are <em>easy to get wrong</em>.
          </>
        }
        lede="Three notes on shipping this stack: the deploy, the page template, and the ad switch. Each one assumes you have already copied the repo."
        actions={
          <Link href="/styleguide" className="button">
            Style guide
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
