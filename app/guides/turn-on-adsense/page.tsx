import Link from 'next/link';

import { pageMetadata } from '@/lib/seo';
import { guideBySlug, formatDate } from '@/lib/guides';
import { Article } from '@/components/article';
import { JsonLd } from '@/components/json-ld';

const guide = guideBySlug('turn-on-adsense')!;

export const metadata = pageMetadata({
  title: `${guide.title} · ${guide.description}`,
  description: guide.description,
  path: `/guides/${guide.slug}`,
  type: 'article',
});

export default function AdSenseGuide() {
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
          author: { '@type': 'Person', name: 'Your Name' },
        }}
      />

      <Article
        title={guide.title}
        description={guide.description}
        meta={`${guide.minutes} min read · ${formatDate(guide.date)}`}
      >
        <p>
          The template ships with ads off. Nothing from Google loads, no space is reserved and the
          consent banner stays hidden. Turning ads on is a config change and two environment
          variables.
        </p>

        <h2>Before you apply</h2>
        <p>
          AdSense reviews the site, not the code. A tool page with three sentences around it gets
          rejected, and re-applying with the same content usually fails again.
        </p>
        <ul>
          <li>At least ten pages that a stranger would find useful.</li>
          <li>Privacy policy, terms, about and contact, linked from every page.</li>
          <li>A working domain with HTTPS and no parked-page placeholder.</li>
          <li>Traffic from search, not a link dropped in a Discord once.</li>
        </ul>

        <p>
          The template already has the legal pages and the layout. The content is the part you have
          to write.
        </p>

        <h2>Add the ids</h2>
        <p>
          Create the ad units in AdSense, then set three environment variables in{' '}
          <code>/srv/fieldnote/shared/.env</code>:
        </p>

        <pre>
          <code>{`NEXT_PUBLIC_ADSENSE_CLIENT=ca-pub-0000000000000000
NEXT_PUBLIC_ADSENSE_SLOT_INLINE=1234567890
NEXT_PUBLIC_ADSENSE_SLOT_FOOTER=0987654321`}</code>
        </pre>

        <p>
          Flip <code>ads.enabled</code> to <code>true</code> in <code>site.config.ts</code>, rebuild
          and deploy. The <code>AdSlot</code> component renders nothing unless all three values are
          present.
        </p>

        <h2>Where the slots go</h2>
        <p>
          Two placements are wired: <code>inline</code> and <code>footer</code>. Put the inline slot
          after the second or third section of an article, not above the title. The footer slot is
          for the end of long guides.
        </p>

        <p>
          Do not put an ad above the main tool or between a form and its submit button. Clicking the
          wrong thing once is enough for a policy warning.
        </p>

        <h2>Consent</h2>
        <p>
          <code>components/ads.tsx</code> asks once, stores the answer under{' '}
          <code>consent.ads.v1</code>, and loads the AdSense script only after acceptance. Declining
          means no script and no cookies.
        </p>

        <p>
          If you add other tracking, put it behind the same gate. A cookie banner that appears while
          analytics is already running is worse than no banner.
        </p>

        <h2>ads.txt</h2>
        <p>
          After approval, AdSense gives you a line like this. Put it in{' '}
          <code>public/ads.txt</code> and redeploy.
        </p>

        <pre>
          <code>{`google.com, pub-0000000000000000, DIRECT, f08c47fec0942fa0`}</code>
        </pre>

        <h2>Keep the page fast</h2>
        <p>
          Ads are the largest third-party script on most sites. Check Core Web Vitals after
          enabling them, on mobile, with the ad blocker off. If LCP crosses 2.5 seconds, remove a
          slot instead of shrinking the content.
        </p>

        <h2>If you get rejected</h2>
        <ul>
          <li>Thin content: add real pages, not more words on the same page.</li>
          <li>Navigation: every page must be reachable from the header or footer.</li>
          <li>Policy pages: the privacy page must mention advertising cookies.</li>
          <li>Traffic: a site with no visitors is hard to review. Wait for search impressions.</li>
        </ul>

        <p>
          Fix the site, wait two weeks, apply again. Do not switch to a low-quality ad network in
          between; it makes the next review harder.
        </p>

        <div className="callout">
          <p>
            The point of the template is that ads are a switch, not a rewrite. If enabling them
            changes the layout, the component is wrong.
          </p>
        </div>

        <p>
          Back to <Link href="/guides/deploy-to-a-vps">deploying</Link>.
        </p>
      </Article>
    </>
  );
}
