import type { Metadata } from 'next';

import { site } from '@/site.config';
import { availableLocales, fill } from '@/lib/i18n/messages';
import { intlLocale } from '@/lib/i18n/format';
import type { Locale } from '@/lib/i18n/locales';
import type { Messages } from '@/lib/i18n/messages';
import { pageMetadata } from '@/lib/seo';
import { JukeboxRoom } from '@/components/jukebox-room';
import { BrowserMessages } from '@/components/browser-messages';

export function roomMetadata(locale: Locale, t: Messages, code: string): Metadata {
  const upper = code.toUpperCase();
  return pageMetadata({
    title: fill(t.room.metaTitle, { code: upper, name: site.name }),
    description: t.room.metaDescription,
    path: `/r/${upper}`,
    locale,
    // Rooms are private, temporary and carry a guessable code. They must never
    // be indexed, in English or in any other language.
    noindex: true,
  });
}

export function RoomBody({
  locale,
  t,
  code,
}: {
  locale: Locale;
  t: Messages;
  code: string;
}) {
  const roomPath = `/r/${encodeURIComponent(code.toUpperCase())}`;

  return (
    <>
      {/*
        The room's copy is handed to public/js/room.js here, once. `locale` and
        `intlLocale` travel with it so the client can pluralise numbers with the
        reader's rules instead of guessing from the script.
      */}
      <BrowserMessages
        id="jb-i18n"
        messages={{ locale, intlLocale: intlLocale(locale), room: t.room }}
      />
      <JukeboxRoom
        locale={locale}
        locales={availableLocales()}
        languageLabel={t.common.nav.language}
        roomPath={roomPath}
        t={t.room}
        themeCopy={t.common.theme}
      />
    </>
  );
}
