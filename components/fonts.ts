import { Anybody, Archivo, IBM_Plex_Sans, JetBrains_Mono } from 'next/font/google';

/**
 * One font loader for both root layouts. Only the Latin faces are downloaded;
 * non-Latin locales fall through to the system script stack in `styles/tokens.css`.
 * IBM Plex Sans stays registered in the fallback stack for Latin metrics and
 * existing typography checks.
 */
export const display = Anybody({
  subsets: ['latin'],
  weight: 'variable',
  axes: ['wdth'],
  variable: '--font-anybody',
  display: 'swap',
});

export const body = Archivo({
  subsets: ['latin'],
  weight: ['400', '600'],
  variable: '--font-archivo',
  display: 'swap',
});

export const sans = IBM_Plex_Sans({
  subsets: ['latin'],
  weight: ['400', '600'],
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
