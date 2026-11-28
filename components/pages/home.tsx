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
        eyebrow={h.hero.eyebrow}
        title={<EmText text={h.hero.title} />}
        lede={h.hero.lede}
        actions={
          <>
            <a href="#start" className="button is-primary">
              {h.hero.start}
            </a>
            <Link href={localePath(locale, '/guides/start-a-listening-room')} className="button is-ghost">
              {h.hero.how}
            </Link>
          </>
        }
        aside={
          <dl>
            <dt>{h.facts.roomsLabel}</dt>
            <dd>{h.facts.roomsValue}</dd>
            <dt>{h.facts.queueLabel}</dt>
            <dd>{h.facts.queueValue}</dd>
            <dt>{h.facts.accountsLabel}</dt>
            <dd>{h.facts.accountsValue}</dd>
            <dt>{h.facts.playbackLabel}</dt>
            <dd>{h.facts.playbackValue}</dd>
          </dl>
        }
      />

      <section className="section" id="start">
        <div className="wrap">
          <div className="grid grid--2">
            <div>
              <SectionHead title={h.start.title} description={h.start.description} />
              <p className="muted" style={{ maxWidth: '52ch' }}>
                {h.start.note}
              </p>
            </div>

            <form className="entry-card" id="entry-form" noValidate>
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
        </div>
      </section>

      <section className="section">
        <div className="wrap">
          <SectionHead title={h.knowledge.title} description={h.knowledge.description} />

          <div className="grid grid--3">
            {([h.knowledge.one, h.knowledge.two, h.knowledge.three]).map((cell) => (
              <div className="cell" key={cell.label}>
                <span className="cell__label">{cell.label}</span>
                <h3>{cell.title}</h3>
                <p>{cell.body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <AdSlot slot="inline" />

      <section className="section">
        <div className="wrap">
          <SectionHead title={h.rules.title} description={h.rules.description} />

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
                    <td>{row.host}</td>
                    <td>{row.guest}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <section className="section">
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

      <section className="section">
        <div className="wrap">
          <SectionHead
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
      </section>

      <p className="wrap mono muted" style={{ fontSize: 'var(--text-xs)', paddingBottom: '2rem' }}>
        {fill(h.updated, { date: formatDate(locale, guides[0].date), name: site.name })}
      </p>

      {/* The landing form's validation copy is the one thing here the server
          cannot re-render; it arrives as data for public/js/landing.js. */}
      <BrowserMessages id="jb-i18n" messages={{ locale, landing: t.landing }} />
      <VanillaScript src="/js/landing.js" />
    </>
  );
}
