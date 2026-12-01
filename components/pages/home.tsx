import type { Metadata } from 'next';
import Link from 'next/link';

import { site } from '@/site.config';
import { guides } from '@/lib/guides';
import { fill } from '@/lib/i18n/messages';
import { formatDate } from '@/lib/i18n/format';
import { localePath, type Locale } from '@/lib/i18n/locales';
import type { Messages } from '@/lib/i18n/messages';
import { pageMetadata } from '@/lib/seo';
import { Hero } from '@/components/hero';
import { EmText } from '@/components/em-text';
import { SectionHead } from '@/components/section-head';
import { GuideList } from '@/components/guide-list';
import { AdSlot } from '@/components/ad-slot';
import { JsonLd } from '@/components/json-ld';
import { BrowserMessages } from '@/components/browser-messages';
import { VanillaScript } from '@/components/vanilla-script';

export function homeMetadata(locale: Locale, t: Messages): Metadata {
  return pageMetadata({
    title: fill(t.home.metaTitle, { name: site.name }),
    description: t.home.metaDescription,
    path: '/',
    locale,
  });
}

export function HomeBody({ locale, t }: { locale: Locale; t: Messages }) {
  const h = t.home;
  const yes = h.rules.yes;
  const no = h.rules.no;

  const rules = [
    { action: h.rules.addLink, host: yes, guest: yes },
    { action: h.rules.reorder, host: yes, guest: yes },
    { action: h.rules.removeOwn, host: yes, guest: yes },
    { action: h.rules.removeAny, host: yes, guest: no },
    { action: h.rules.playback, host: yes, guest: no },
    { action: h.rules.takeover, host: h.rules.notNeeded, guest: yes },
  ];

  const facts = [
    { label: h.facts.roomsLabel, value: h.facts.roomsValue },
    { label: h.facts.queueLabel, value: h.facts.queueValue },
    { label: h.facts.accountsLabel, value: h.facts.accountsValue },
    { label: h.facts.playbackLabel, value: h.facts.playbackValue },
  ];

  return (
    <>
      <JsonLd
        data={{
          '@context': 'https://schema.org',
          '@type': 'WebApplication',
          name: site.name,
          url: site.domain,
          inLanguage: locale,
          description: t.common.description,
          applicationCategory: 'EntertainmentApplication',
          operatingSystem: 'Any',
          isAccessibleForFree: true,
          offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
          featureList: [...h.features],
        }}
      />

      <Hero
        posture="counter"
        title={<EmText text={h.hero.title} />}
        lede={h.hero.lede}
        actions={
          <Link href={localePath(locale, '/guides/start-a-listening-room')} className="button is-ghost">
            {h.hero.how}
          </Link>
        }
        aside={
          <div id="start">
            <form className="entry-card" id="entry-form" noValidate>
              <h2 className="entry-card__title">{h.start.title}</h2>

              <div className="entry-card__field">
                <label className="field-label" htmlFor="display-name">
                  {h.start.nameLabel}
                </label>
                <input
                  className="input"
                  id="display-name"
                  name="name"
                  maxLength={24}
                  placeholder={h.start.namePlaceholder}
                  autoComplete="nickname"
                  spellCheck={false}
                  required
                />
              </div>

              <button className="button is-primary" id="create-btn" type="submit" value="create">
                {h.start.create}
              </button>

              <div className="entry-or">
                <span>{h.start.or}</span>
              </div>

              <div className="entry-join">
                <input
                  className="input"
                  id="room-code"
                  maxLength={64}
                  placeholder={h.start.codePlaceholder}
                  autoComplete="off"
                  spellCheck={false}
                  aria-label={h.start.codeLabel}
                />
                <button className="button" id="join-btn" type="submit" value="join">
                  {h.start.join}
                </button>
              </div>

              <p className="form-error" id="landing-error" role="alert" hidden />
              <p className="entry-fineprint">{h.start.fineprint}</p>
            </form>
          </div>
        }
      />

      <section className="showcase-section" aria-label={h.hero.eyebrow}>
        <div className="wrap">
          <figure
            className="showcase-frame"
            data-slot="room-showcase"
            data-kind="product"
            data-alt="Live Jukebox listening room playing a SoundCloud track beside a shared queue and QR invite"
          >
            <img
              src="/images/room-desktop.png"
              width={2880}
              height={1680}
              sizes="(min-width: 90rem) 1312px, 100vw"
              alt="Live Jukebox listening room playing a SoundCloud track beside a shared queue and QR invite"
              fetchPriority="high"
            />
          </figure>

          <div className="showcase-notes">
            <p>{h.start.description}</p>
            <p>{h.start.note}</p>
          </div>

          <dl className="facts-strip">
            {facts.map((fact) => (
              <div className="facts-strip__item" key={fact.label}>
                <dt>{fact.label}</dt>
                <dd>{fact.value}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      <section className="section section--open">
        <div className="wrap product-split">
          <div className="product-split__copy">
            <SectionHead layout="stack" title={h.knowledge.title} description={h.knowledge.description} />

            <ul className="feature-rows feature-rows--compact">
              {[h.knowledge.one, h.knowledge.two, h.knowledge.three].map((cell) => (
                <li className="feature-rows__item" key={cell.title}>
                  <h3>{cell.title}</h3>
                  <p>{cell.body}</p>
                </li>
              ))}
            </ul>
          </div>

          <figure
            className="product-shot product-shot--invite"
            data-slot="room-invite"
            data-kind="product"
            data-alt="Live Jukebox room showing the scan-to-join QR modal with room invite URL over a playing SoundCloud track and mixed YouTube queue"
          >
            <img
              src="/images/room-invite.png"
              width={2560}
              height={1640}
              sizes="(min-width: 60rem) 56vw, 100vw"
              alt="Live Jukebox room showing the scan-to-join QR modal with room invite URL over a playing SoundCloud track and mixed YouTube queue"
              loading="lazy"
            />
          </figure>
        </div>
      </section>

      <AdSlot slot="inline" />

      <section className="section section--band">
        <div className="wrap rules-split">
          <figure
            className="photo-frame photo-frame--console"
            data-slot="console-photo"
            data-alt="Close-up of dark audio mixing console faders lit in low nocturnal light"
          >
            <img
              src="/images/photos/audio-mixer-close-up-1920.jpg"
              width={1920}
              height={1280}
              sizes="(min-width: 60rem) 40vw, 100vw"
              alt="Close-up of dark audio mixing console faders lit in low nocturnal light"
              loading="lazy"
            />
          </figure>

          <div className="rules-split__body">
            <SectionHead layout="stack" title={h.rules.title} description={h.rules.description} />

            <div className="table-wrap">
              <table className="rule-table">
                <thead>
                  <tr>
                    <th scope="col">{h.rules.action}</th>
                    <th scope="col">{h.rules.host}</th>
                    <th scope="col">{h.rules.guest}</th>
                  </tr>
                </thead>
                <tbody>
                  {rules.map((row) => (
                    <tr key={row.action}>
                      <th scope="row">{row.action}</th>
                      <td className={row.host === yes ? 'rule-yes' : undefined}>{row.host}</td>
                      <td className={row.guest === yes ? 'rule-yes' : undefined}>{row.guest}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </section>

      <section className="section section--open">
        <div className="wrap">
          <SectionHead
            title={h.guides.title}
            description={h.guides.description}
            action={
              <Link href={localePath(locale, '/guides')} className="text-link">
                {h.guides.all}
              </Link>
            }
          />
          <GuideList locale={locale} t={t} />
        </div>
      </section>

      <section className="section section--faq">
        <div className="wrap split-section">
          <SectionHead
            layout="stack"
            title={h.faq.title}
            description={h.faq.description}
            action={
              <Link href={localePath(locale, '/faq')} className="text-link">
                {h.faq.all}
              </Link>
            }
          />

          <div className="faq">
            {[h.faq.account, h.faq.add, h.faq.audio, h.faq.duration].map((item) => (
              <details key={item.q}>
                <summary>{item.q}</summary>
                <p>{item.a}</p>
              </details>
            ))}
          </div>
        </div>

        <p className="wrap updated-note">
          {fill(h.updated, { date: formatDate(locale, guides[0].date), name: site.name })}
        </p>
      </section>

      {/* The landing form's validation copy is the one thing here the server
          cannot re-render; it arrives as data for public/js/landing.js. */}
      <BrowserMessages id="jb-i18n" messages={{ locale, landing: t.landing }} />
      <VanillaScript src="/js/landing.js" />
      <VanillaScript src="/js/ribbon-surface.js" />
    </>
  );
}
