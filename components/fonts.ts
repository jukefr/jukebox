import { IBM_Plex_Sans, JetBrains_Mono } from 'next/font/google';

/**
 * One font loader for both root layouts. The `[locale]` layout serves eleven
 * non-Latin scripts, but those come from the system font stack in
 * `styles/tokens.css`; only the Latin faces are downloaded.
 */
export const sans = IBM_Plex_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  variable: '--font-plex-sans',
  display: 'swap',
});

export const mono = JetBrains_Mono({
  subsets: ['latin'],
  weight: ['400', '600'],
  variable: '--font-jetbrains-mono',
  display: 'swap',
});
