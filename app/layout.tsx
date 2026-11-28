import type { Metadata, Viewport } from 'next';
import { IBM_Plex_Sans, Instrument_Serif, JetBrains_Mono } from 'next/font/google';

import 'bulma/css/bulma.min.css';
import '@/styles/tokens.css';
import '@/styles/bulma-theme.css';
import '@/styles/app.css';
import '@/styles/jukebox.css';

import { site } from '@/site.config';
import { SiteHeader } from '@/components/site-header';
import { SiteFooter } from '@/components/site-footer';
import { Ads } from '@/components/ads';
import { Analytics } from '@/components/analytics';

const sans = IBM_Plex_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  variable: '--font-plex-sans',
  display: 'swap',
});

const serif = Instrument_Serif({
  subsets: ['latin'],
  weight: '400',
  style: ['normal', 'italic'],
  variable: '--font-instrument-serif',
  display: 'swap',
});

const mono = JetBrains_Mono({
  subsets: ['latin'],
  weight: ['400', '600'],
  variable: '--font-jetbrains-mono',
  display: 'swap',
});

export const metadata: Metadata = {
  metadataBase: new URL(site.domain),
  title: {
    default: `${site.name} · ${site.tagline}`,
    template: '%s',
  },
  description: site.description,
  applicationName: site.name,
  authors: [{ name: site.author }],
  creator: site.author,
  publisher: site.author,
  formatDetection: { telephone: false },
  openGraph: {
    type: 'website',
    siteName: site.name,
    locale: site.locale === 'en' ? 'en_US' : site.locale,
    title: `${site.name} · ${site.tagline}`,
    description: site.description,
    url: site.domain,
  },
  twitter: {
    card: 'summary_large_image',
    title: `${site.name} · ${site.tagline}`,
    description: site.description,
  },
};

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: dark)', color: '#17181c' },
    { media: '(prefers-color-scheme: light)', color: '#f6f2e9' },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang={site.locale} data-theme={site.theme} className={`${sans.variable} ${serif.variable} ${mono.variable}`}>
      <body>
        <a className="skip-link" href="#main">
          Skip to content
        </a>
        <SiteHeader />
        <main id="main">{children}</main>
        <SiteFooter />
        <Ads />
        <Analytics />
      </body>
    </html>
  );
}
