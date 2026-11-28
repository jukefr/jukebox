import { pageMetadata } from '@/lib/seo';
import { site } from '@/site.config';
import { Hero } from '@/components/hero';

export const metadata = pageMetadata({
  title: `Privacy · ${site.name}`,
  description: 'What this site stores, what advertising does when it is enabled, and how to remove local preferences.',
  path: '/privacy',
});

export default function PrivacyPage() {
  return (
    <>
      <Hero
        eyebrow="Privacy"
        title={
          <>
            Short, because the site <em>stores almost nothing</em>.
          </>
        }
        lede="Last updated 28 November 2026."
      />

      <section className="section">
        <div className="wrap--prose prose">
          <h2>What this site collects</h2>
          <p>
            Nothing you type into a tool is sent to a server. Interactive tools run in your browser,
            and the values stay on the page until you reload it.
          </p>

          <h2>What is stored on your device</h2>
          <p>
            The site may save interface preferences in <code>localStorage</code>, for example the
            last theme or the state of a form control. Advertising consent is stored under{' '}
            <code>consent.ads.v1</code> so the banner does not reappear on every page.
          </p>
          <p>
            You can clear both through your browser's site-data settings. Nothing is synced to an
            account, because there are no accounts.
          </p>

          <h2>Advertising</h2>
          <p>
            If ads are enabled, Google AdSense is loaded only after you accept the consent banner.
            Google and its partners may set cookies or use device identifiers to measure and
            personalise advertising. Declining means the script is not loaded.
          </p>
          <p>
            Google describes its handling of partner data in the{' '}
            <a href="https://policies.google.com/technologies/partner-sites" rel="noopener">
              Google privacy and terms
            </a>
            . Personalised advertising can be controlled at{' '}
            <a href="https://adssettings.google.com" rel="noopener">
              adssettings.google.com
            </a>
            .
          </p>

          <h2>Analytics</h2>
          <p>
            If an analytics script is configured, it is listed in <code>site.config.ts</code>. The
            template defaults to none. Any analytics added later should sit behind the same consent
            gate as advertising.
          </p>

          <h2>Server logs</h2>
          <p>
            The hosting provider records standard request data: IP address, user agent, requested URL
            and time. The logs are used for security and uptime, not for profiles.
          </p>

          <h2>Third parties</h2>
          <p>
            Fonts are served from this domain through Next.js font optimisation. Depending on the
            configuration, the only third parties are Google AdSense and the analytics provider you
            choose.
          </p>

          <h2>Your rights</h2>
          <p>
            Because the server stores nothing about you, there is usually nothing to export or
            delete. For questions, write to <a href={`mailto:${site.email}`}>{site.email}</a>.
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
