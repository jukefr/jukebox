import Link from 'next/link';

import { pageMetadata } from '@/lib/seo';
import { guideBySlug, formatDate } from '@/lib/guides';
import { Article } from '@/components/article';
import { JsonLd } from '@/components/json-ld';

const guide = guideBySlug('add-a-page')!;

export const metadata = pageMetadata({
  title: `${guide.title} · ${guide.description}`,
  description: guide.description,
  path: `/guides/${guide.slug}`,
  type: 'article',
});

export default function AddPageGuide() {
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
          Every page is a folder under <code>app/</code> with a <code>page.tsx</code>. There is no
          CMS and no content pipeline. You write TSX, and the sitemap is generated from a list you
          update in one place.
        </p>

        <h2>Create the route</h2>
        <p>
          A guide lives at <code>app/guides/my-guide/page.tsx</code> and resolves to{' '}
          <code>/guides/my-guide</code>.
        </p>

        <pre>
          <code>{`import { pageMetadata } from '@/lib/seo';

export const metadata = pageMetadata({
  title: 'My guide',
  description: 'One sentence that would make sense in a search result.',
  path: '/guides/my-guide',
  type: 'article',
});

export default function Page() {
  return (
    <div className="wrap--prose" style={{ paddingBlock: '3rem' }}>
      <div className="prose">
        <h1>My guide</h1>
        <p>The first paragraph.</p>
      </div>
    </div>
  );
}`}</code>
        </pre>

        <p>
          For guides, use the shared <code>Article</code> component instead. It brings the back link,
          title block, meta line and prose wrapper.
        </p>

        <h2>Register the guide</h2>
        <p>
          Add an entry to <code>lib/guides.ts</code>. The guides index, the home page list and the
          sitemap all read from that array, so this is the only place to update.
        </p>

        <pre>
          <code>{`{
  slug: 'my-guide',
  title: 'My guide',
  description: 'One sentence for the list.',
  minutes: 4,
  date: '2026-12-01',
}`}</code>
        </pre>

        <h2>Add it to the sitemap</h2>
        <p>
          <code>app/sitemap.ts</code> maps over the guide registry for <code>/guides/*</code>.
          Static routes are listed explicitly. If you add a new top-level route, add it there too.
        </p>

        <h2>Link to it</h2>
        <p>
          A page that nothing links to is a page Google will crawl last. Add a link from a related
          guide, and from the home page if it belongs in the main path. Internal links are the
          cheapest ranking signal you control.
        </p>

        <h2>Check the metadata</h2>
        <ul>
          <li>
            <code>title</code> under about 60 characters, with the useful words first.
          </li>
          <li>
            <code>description</code> between 120 and 160 characters. It is ad copy for the search
            result, not a summary.
          </li>
          <li>
            <code>path</code> exactly matches the URL, including a trailing slash if you use one.
          </li>
        </ul>

        <h2>Run the gates</h2>
        <pre>
          <code>{`bun run typecheck
bun run copy-lint
bun run build
bun run smoke`}</code>
        </pre>

        <p>
          <code>copy-lint</code> catches the stock phrases that make copy read like a model wrote it
          under deadline. If a flagged line is deliberate, add <code>{'// copy-ok'}</code> at the
          end of the line and it is skipped.
        </p>

        <div className="callout">
          <p>
            Write the page for one reader with one problem. A post that could apply to any product
            will not rank and will not convert.
          </p>
        </div>

        <p>
          Next: <Link href="/guides/turn-on-adsense">turn on AdSense</Link> once there are enough
          pages to apply.
        </p>
      </Article>
    </>
  );
}
