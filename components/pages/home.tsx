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

const HALLMARK_SLOTS_SCRIPT = `window.hallmarkSlots=(m)=>{for(const[k,v]of Object.entries(m)){const s=document.querySelector('[data-slot="'+k+'"]');if(!s)continue;const im=new Image();im.src=typeof v==='string'?v:v.src;im.alt=(typeof v==='object'&&v.alt)||s.dataset.alt||'';s.querySelectorAll(':scope > img').forEach((o)=>o.remove());s.prepend(im);}};document.querySelectorAll('[data-slot] img').forEach((i)=>{if(i.complete&&!i.naturalWidth&&getComputedStyle(i).display!=='none')i.remove();else i.addEventListener('error',()=>i.remove(),{once:true});});const ef=document.getElementById('entry-form');if(ef&&!window.__jbEntryGuard){window.__jbEntryGuard=true;ef.addEventListener('submit',(e)=>{if(window.__jbLandingReady)return;e.preventDefault();window.__jbPendingEntrySubmit=e.submitter&&e.submitter.value==='join'?'join':'create';});}`;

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

  const ruleCellClass = (value: string) => {
    if (value === yes) return 'rule-yes';
    if (value === no) return 'rule-no';
    return 'rule-neutral';
  };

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
        posture="stage"
        title={<EmText text={h.hero.title} />}
        lede={h.hero.lede}
        actions={
          <Link href={localePath(locale, '/guides/start-a-listening-room')} className="button is-ghost">
            {h.hero.how}
          </Link>
        }
        aside={
          <div id="start" className="ticket-stage">
            <div className="ticket-pass ticket-pass--pink" aria-hidden="true" />
            <div className="ticket-pass ticket-pass--blue" aria-hidden="true" />
            <form className="entry-card" id="entry-form" noValidate>
              <div className="entry-card__head">
                <h2 className="entry-card__title">{h.start.title}</h2>
              </div>

              <div className="entry-card__body">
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
                    maxLength={512}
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
              </div>
            </form>
          </div>
        }
      />

      <section className="showcase-section grain" aria-label={h.hero.eyebrow}>
        <div className="wrap">
          <div className="showcase-stage">
            <div className="register-bar" aria-hidden="true">
              <span className="register-bar__pink" />
              <span className="register-bar__blue" />
            </div>
            <figure
              className="showcase-frame"
              data-slot="room-showcase"
              data-kind="product"
              data-alt="Live Jukebox listening room playing a track beside a shared queue and QR invite"
            >
              <img
                src="/images/room-desktop.png"
                className="theme-img--light"
                width={2880}
                height={1680}
                sizes="(min-width: 90rem) 1312px, 100vw"
                alt="Live Jukebox listening room playing a track beside a shared queue and QR invite"
                fetchPriority="high"
              />
              <img
                src="/images/room-desktop-dark.png"
                className="theme-img--dark"
                width={2880}
                height={1680}
                sizes="(min-width: 90rem) 1312px, 100vw"
                alt="Live Jukebox listening room playing a track beside a shared queue and QR invite"
                loading="lazy"
              />
            </figure>
          </div>

          <div className="showcase-notes">
            <p>{h.start.description}</p>
            <p>{h.start.note}</p>
          </div>

          <dl className="spec-ledger">
            {facts.map((fact) => (
              <div className="spec-ledger__row" key={fact.label}>
                <dt>{fact.label}</dt>
                <dd>{fact.value}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      <section className="section section--open workflow-section">
        <div className="wrap product-split">
          <div className="product-split__copy">
            <SectionHead layout="stack" title={h.knowledge.title} description={h.knowledge.description} />

            <ol className="workflow-bills">
              {[h.knowledge.one, h.knowledge.two, h.knowledge.three].map((cell) => (
                <li className="workflow-bills__item" key={cell.title}>
                  <div className="workflow-bills__copy">
                    <h3>{cell.title}</h3>
                    <p>{cell.body}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>

          <div className="product-split__media">
            <figure
              className="product-shot product-shot--invite"
              data-slot="room-invite"
              data-kind="product"
              data-alt="Live Jukebox room showing the scan-to-join QR modal with room invite URL over a playing queue"
            >
              <img
                src="/images/room-invite.png"
                className="theme-img--light"
                width={2560}
                height={1640}
                sizes="(min-width: 60rem) 56vw, 100vw"
                alt="Live Jukebox room showing the scan-to-join QR modal with room invite URL over a playing queue"
                loading="lazy"
              />
              <img
                src="/images/room-invite-dark.png"
                className="theme-img--dark"
                width={2560}
                height={1640}
                sizes="(min-width: 60rem) 56vw, 100vw"
                alt="Live Jukebox room showing the scan-to-join QR modal with room invite URL over a playing queue"
                loading="lazy"
              />
            </figure>
          </div>
        </div>
      </section>

      <AdSlot slot="inline" />

      <section className="section section--band rules-section">
        <div className="wrap rules-split">
          <figure
            className="photo-frame photo-frame--overprint grain"
            data-slot="turntable-photo"
            data-alt="Two turntable tonearms resting over a spinning vinyl record printed through a pink overprint pass"
          >
            <img
              src="/images/photos/groove-and-needle-in-close-embrace-from-beginning-to-end-1920.jpg"
              width={1920}
              height={768}
              sizes="(min-width: 60rem) 42vw, 100vw"
              alt="Two turntable tonearms resting over a spinning vinyl record"
              loading="lazy"
            />
          </figure>

          <div className="rules-split__body">
            <SectionHead layout="stack" title={h.rules.title} description={h.rules.description} />

            <div className="table-wrap" tabIndex={0} role="region" aria-label={h.rules.title}>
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
                      <td className={ruleCellClass(row.host)}>
                        <span className="rule-badge">{row.host}</span>
                      </td>
                      <td className={ruleCellClass(row.guest)}>
                        <span className="rule-badge">{row.guest}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </section>

      <section className="section section--open guides-section">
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

      <section className="section section--band section--faq">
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
      <script dangerouslySetInnerHTML={{ __html: HALLMARK_SLOTS_SCRIPT }} />
    </>
  );
}
