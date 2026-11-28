import { notFound } from 'next/navigation';

import { getMessages, routeLocale, type Messages } from './messages';
import type { Locale } from './locales';

/**
 * Resolve `params.locale` for a `[locale]` route, or 404. The rule itself lives
 * in `routeLocale` with the shared i18n contract; this wrapper only adds the
 * message lookup, so a route file is two lines instead of four.
 *
 * English is served by the `(en)` group at the root, so `/en/...` must not
 * exist: it would duplicate every page and dilute its canonical URL.
 */
export async function localeContext(
  params: Promise<{ locale: string }>,
): Promise<{ locale: Locale; t: Messages }> {
  const { locale: raw } = await params;
  const locale = routeLocale(raw);
  if (!locale) notFound();
  return { locale, t: await getMessages(locale) };
}
