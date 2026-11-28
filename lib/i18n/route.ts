import { notFound } from 'next/navigation';

import { DEFAULT_LOCALE, parseLocale, type Locale } from './locales';
import { getMessages, type Messages } from './messages';

/**
 * Resolve `params.locale` for a `[locale]` route, or 404. English is served by
 * the `(en)` group at the root, so `/en/...` must not exist either: it would be
 * a duplicate of every page.
 */
export async function localeContext(
  params: Promise<{ locale: string }>,
): Promise<{ locale: Locale; t: Messages }> {
  const { locale: raw } = await params;
  const locale = parseLocale(raw);
  if (!locale || locale === DEFAULT_LOCALE) notFound();
  return { locale, t: await getMessages(locale) };
}
