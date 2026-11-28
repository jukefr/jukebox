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
    if (document.querySelector(`script[${marker}]`)) return;

    const script = document.createElement('script');
    script.type = 'module';
    script.src = src;
    script.setAttribute(marker, '');
    document.body.append(script);
  }, [src]);

  return null;
}
