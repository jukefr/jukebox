'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { site } from '@/site.config';

const CONSENT_KEY = 'consent.ads.v1';

/**
 * Loads AdSense after consent, and only when ads are configured. While ads are
 * disabled this component renders nothing and ships no third-party code.
 */
export function Ads() {
  const client = process.env.NEXT_PUBLIC_ADSENSE_CLIENT;
  const enabled = site.ads.enabled && Boolean(client);
  const [ask, setAsk] = useState(false);

  useEffect(() => {
    if (!enabled) return;

    let cancelled = false;

    const load = () => {
      if (cancelled || document.querySelector('script[data-adsense]')) return;

      const script = document.createElement('script');
      script.async = true;
      script.crossOrigin = 'anonymous';
      script.dataset.adsense = 'true';
      script.src = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${encodeURIComponent(client!)}`;
      script.addEventListener('load', () => {
        for (const ad of document.querySelectorAll('ins.adsbygoogle')) {
          try {
            (window as unknown as { adsbygoogle?: unknown[] }).adsbygoogle ??= [];
            (window as unknown as { adsbygoogle: unknown[] }).adsbygoogle.push({});
          } catch {
            /* ad blocked */
          }
        }
      });
      document.head.append(script);
    };

    let choice: string | null = null;
    try {
      choice = localStorage.getItem(CONSENT_KEY);
    } catch {
      choice = null;
    }
    if (choice === 'yes') load();
    else if (choice !== 'no') setAsk(true);

    return () => {
      cancelled = true;
    };
  }, [enabled, client]);

  if (!enabled || !ask) return null;

  const decide = (value: 'yes' | 'no') => {
    try {
      localStorage.setItem(CONSENT_KEY, value);
    } catch {
      // Storage can be blocked in private or embedded contexts.
    }
    setAsk(false);
    if (value === 'yes') window.location.reload();
  };

  return (
    <div className="consent" role="dialog" aria-label="Advertising cookies">
      <p>
        This site shows ads to stay free. Ads may set cookies. <Link href="/privacy">Privacy</Link>
      </p>
      <div className="consent__actions">
        <button type="button" className="button is-small" onClick={() => decide('no')}>
          No ads
        </button>
        <button type="button" className="button is-primary is-small" onClick={() => decide('yes')}>
          Accept
        </button>
      </div>
    </div>
  );
}
