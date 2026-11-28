import { site } from '@/site.config';

export function Analytics() {
  const { scriptSrc, websiteId } = site.analytics;
  if (!scriptSrc) return null;

  return (
    <>
      <script async src={scriptSrc} data-website-id={websiteId || undefined} />
      {scriptSrc.includes('plausible') ? (
        <script
          dangerouslySetInnerHTML={{
            __html: `window.plausible=window.plausible||function(){(plausible.q=plausible.q||[]).push(arguments)}${
              websiteId ? `;plausible.init&&plausible.init({domain:'${websiteId}'})` : ''
            }`,
          }}
        />
      ) : null}
    </>
  );
}
