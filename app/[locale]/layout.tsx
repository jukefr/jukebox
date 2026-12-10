import type { Metadata, Viewport } from 'next';
import { notFound } from 'next/navigation';

import { site } from '@/site.config';
import {
  DEFAULT_LOCALE,
  LOCALE_INFO,
  parseLocale,
  localePath,
} from '@/lib/i18n/locales';
import { availableLocales, getMessages } from '@/lib/i18n/messages';
import { languageAlternates } from '@/lib/i18n/locales';
import { SiteShell } from '@/components/site-shell';
import { ThemeInitScript } from '@/components/theme-script';
import { fontVariables } from '@/components/fonts';

type LocaleLayoutProps = {
  params: Promise<{ locale: string }>;
  children: React.ReactNode;
};

/** Only locales with a message file get a route. English is served by (en). */
export function generateStaticParams() {
  return availableLocales()
    .filter((locale) => locale !== DEFAULT_LOCALE)
    .map((locale) => ({ locale }));
}

/** Anything not prerendered is not a locale, so let it 404. */
export const dynamicParams = false;

export async function generateMetadata({ params }: LocaleLayoutProps): Promise<Metadata> {
  const { locale: raw } = await params;
  const locale = parseLocale(raw);
  if (!locale) return {};

  const t = await getMessages(locale);

  return {
    metadataBase: new URL(site.domain),
    title: {
      default: `${site.name} · ${t.common.tagline}`,
      template: '%s',
    },
    description: t.common.description,
    alternates: {
      canonical: new URL(localePath(locale, '/'), site.domain).toString(),
      languages: languageAlternates('/', site.domain, availableLocales()),
    },
    applicationName: site.name,
    authors: [{ name: site.author }],
    creator: site.author,
    publisher: site.author,
    formatDetection: { telephone: false },
    openGraph: {
      type: 'website',
      siteName: site.name,
      locale: LOCALE_INFO[locale].ogLocale,
      title: `${site.name} · ${t.common.tagline}`,
      description: t.common.description,
      url: new URL(localePath(locale, '/'), site.domain).toString(),
    },
    twitter: {
      card: 'summary_large_image',
      title: `${site.name} · ${t.common.tagline}`,
      description: t.common.description,
    },
  };
}

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#f1f5f8' },
    { media: '(prefers-color-scheme: dark)', color: '#0d1018' },
  ],
};

export default async function LocaleRootLayout({ params, children }: LocaleLayoutProps) {
  const { locale: raw } = await params;
  const locale = parseLocale(raw);
  if (!locale || locale === DEFAULT_LOCALE) notFound();

  const t = await getMessages(locale);
  const dir = LOCALE_INFO[locale].dir;

  return (
    <html lang={locale} dir={dir} className={fontVariables} suppressHydrationWarning>
      <head>
        <ThemeInitScript />
      </head>
      <SiteShell locale={locale} dir={dir} t={t}>
        {children}
      </SiteShell>
    </html>
  );
}
