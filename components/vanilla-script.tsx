'use client';

import { useEffect } from 'react';

type VanillaScriptProps = {
  src: string;
};

/**
 * Loads a browser module after React has hydrated. The room script writes the
 * QR SVG and opens the name dialog on load, which is a hydration mismatch if it
 * runs before React claims the server markup.
 */
export function VanillaScript({ src }: VanillaScriptProps) {
  useEffect(() => {
    const marker = `data-vanilla-${src.replace(/[^a-z0-9]/gi, '')}`;
    if (document.querySelector(`script[${marker}]`)) {
      // Browser ES modules only execute once per document. When Next.js mounts
      // a fresh page tree via client-side navigation (e.g. /guides -> /), notify
      // the already-loaded module so it can bind to the new DOM elements.
      window.dispatchEvent(new CustomEvent('jukebox:vanilla-mount', { detail: { src } }));
      return;
    }

    const script = document.createElement('script');
    script.type = 'module';
    script.src = src;
    script.setAttribute(marker, '');
    document.body.append(script);
  }, [src]);

  return null;
}
