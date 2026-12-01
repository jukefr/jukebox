import { Figtree, IBM_Plex_Sans, Instrument_Sans, JetBrains_Mono } from 'next/font/google';

/**
 * One font loader for both root layouts. Only the Latin faces are downloaded;
 * non-Latin locales fall through to the system script stack in `styles/tokens.css`.
 */
export const display = Instrument_Sans({
  subsets: ['latin'],
  weight: ['400', '500'],
  variable: '--font-instrument-sans',
  display: 'swap',
});

export const body = Figtree({
  subsets: ['latin'],
  weight: ['400', '500'],
  variable: '--font-figtree',
  display: 'swap',
});

export const sans = IBM_Plex_Sans({
  subsets: ['latin'],
  weight: ['400', '500'],
  variable: '--font-plex-sans',
  display: 'swap',
});

export const mono = JetBrains_Mono({
  subsets: ['latin'],
  weight: ['400', '500'],
  variable: '--font-jetbrains-mono',
  display: 'swap',
});

export const fontVariables = `${display.variable} ${body.variable} ${sans.variable} ${mono.variable}`;
