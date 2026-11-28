import type { ReactNode } from 'react';

import { localePath, type Locale } from '@/lib/i18n/locales';
import type { Messages } from '@/lib/i18n/messages';
import { VanillaScript } from '@/components/vanilla-script';

type RoomMessages = Messages['room'];

const icons: Record<string, ReactNode> = {
  copy: (
    <>
      <rect x="9" y="9" width="12" height="12" rx="2" />
      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
    </>
  ),
  users: (
    <>
      <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
      <circle cx="9" cy="7" r="4" />
      <path d="M22 21v-2a4 4 0 0 0-3-3.9" />
      <path d="M16 3.1a4 4 0 0 1 0 7.8" />
    </>
  ),
  play: <path d="M8 5.5v13l11-6.5-11-6.5Z" fill="currentColor" stroke="none" />,
  skip: (
    <>
      <path d="M5 5l10 7-10 7V5Z" />
      <path d="M19 5v14" />
    </>
  ),
  volume: (
    <>
      <path d="M11 5 6.5 9H3v6h3.5L11 19V5Z" />
      <path d="M15.5 8.5a5 5 0 0 1 0 7" />
      <path d="M18 6a8.5 8.5 0 0 1 0 12" />
    </>
  ),
  mute: (
    <>
      <path d="M11 5 6.5 9H3v6h3.5L11 19V5Z" />
      <path d="m16 9 5 6M21 9l-5 6" />
    </>
  ),
  plus: <path d="M12 5v14M5 12h14" />,
  shuffle: (
    <>
      <path d="M3 7h3.5c1.2 0 2.3.6 3 1.6l5 7c.7 1 1.8 1.6 3 1.6H21" />
      <path d="M3 17h3.5c1.2 0 2.3-.6 3-1.6l5-7c.7-1 1.8-1.6 3-1.6H21" />
      <path d="m18 4 3 3-3 3" />
      <path d="m18 14 3 3-3 3" />
    </>
  ),
  qr: (
    <>
      <rect x="3" y="3" width="7" height="7" rx="1" />
      <rect x="14" y="3" width="7" height="7" rx="1" />
      <rect x="3" y="14" width="7" height="7" rx="1" />
      <path d="M14 14h3v3h-3zM20 20h1" />
    </>
  ),
  expand: (
    <>
      <path d="M15 3h6v6" />
      <path d="M9 21H3v-6" />
      <path d="M21 3l-7 7" />
      <path d="M3 21l7-7" />
    </>
  ),
  close: <path d="m6 6 12 12M18 6 6 18" />,
  cloud: (
    <path d="M17.5 18.5H7a4 4 0 0 1-.6-7.96A6 6 0 0 1 18 9.5a4.5 4.5 0 0 1-.5 9Z" />
  ),
  link: (
    <>
      <path d="M10 13a5 5 0 0 0 7.1 0l2-2a5 5 0 0 0-7.1-7.1l-1.1 1.1" />
      <path d="M14 11a5 5 0 0 0-7.1 0l-2 2a5 5 0 0 0 7.1 7.1l1.1-1.1" />
    </>
  ),
};

function Icon({ name, size = 18 }: { name: keyof typeof icons; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {icons[name]}
    </svg>
  );
}

export function JukeboxRoom({ locale, t }: { locale: Locale; t: RoomMessages }) {
  return (
    <div className="jb-room">
      {process.env.NEXT_PUBLIC_JUKEBOX_TEST === '1' ? (
        <script dangerouslySetInnerHTML={{ __html: 'window.__JUKEBOX_TEST__=true;' }} />
      ) : null}

      <header className="room-header">
        <a className="brand" href={localePath(locale, '/')}>
          <span className="brand__mark" aria-hidden="true">
            JB
          </span>
          <span className="brand-name">{t.brand}</span>
        </a>

        <div className="room-identity">
          {/* The room name is the page's subject, so it is the h1. It stays inside
              the header bar rather than becoming a title line of its own. */}
          <h1 className="room-name" id="room-name">
            {t.listeningRoom}
          </h1>
          <button className="code-chip" id="code-chip" type="button" title={t.copyRoomCode}>
            <span id="room-code">······</span>
            <Icon name="copy" size={13} />
          </button>
          <span className="conn is-live" id="conn" title={t.connected}>
            <span className="conn-dot" />
            <span className="conn-label">{t.live}</span>
          </span>
        </div>

        <div className="room-header-right">
          <div className="presence" id="presence" role="group" aria-label={t.peopleInRoom} />
        </div>
      </header>

      {/* A div, not a second <main>: the root layout already provides the main
          landmark and this page renders inside it. */}
      <div className="room-main" id="room-main">
        <section className="stage">
          <div className="host-banner" id="host-banner" hidden>
            <span className="host-banner-icon" aria-hidden="true">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <path d="M12 8v5" />
                <path d="M12 16.5v.5" />
                <circle cx="12" cy="12" r="9" />
              </svg>
            </span>
            {/* The name is its own node because the room script replaces it with
                the departing host's display name, as text, never as markup. */}
            <p>
              <strong id="host-banner-name">{t.host}</strong>{' '}
              <span id="host-banner-text">{t.hostAway}</span>
            </p>
            <button className="button is-primary is-small" id="claim-btn" type="button">
              {t.takeOver}
            </button>
          </div>

          <div className="player-card">
            <div className="player-frame" id="player-frame">
              <div className="youtube-player" id="youtube-player" />

              <div className="audio-stage" id="audio-stage" hidden>
                <img className="audio-backdrop" id="audio-backdrop" alt="" aria-hidden="true" />
                <span className="audio-vignette" aria-hidden="true" />
                <div className="audio-art-wrap" id="audio-art-wrap">
                  <img className="audio-art" id="audio-art" alt="" />
                  <span className="audio-art-note" aria-hidden="true">
                    <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M9 18V5l10-2v13" />
                      <circle cx="6" cy="18" r="3" />
                      <circle cx="16" cy="16" r="3" />
                    </svg>
                  </span>
                </div>
                <a className="audio-source" id="audio-source" href="#" target="_blank" rel="noopener noreferrer">
                  <Icon name="cloud" size={14} />
                  <span>{t.soundCloud}</span>
                </a>
                <div className="sc-host" id="soundcloud-host" aria-hidden="true" />
              </div>

              <div className="player-placeholder" id="player-placeholder">
                <div className="placeholder-art" aria-hidden="true">
                  <span className="placeholder-halo" />
                  <span className="placeholder-play">
                    <Icon name="play" size={26} />
                  </span>
                </div>
                <p className="placeholder-title">{t.stageYours}</p>
                <p className="placeholder-sub">{t.stageSub}</p>
              </div>

              <button className="sound-pill" id="sound-btn" type="button" hidden>
                <Icon name="mute" size={17} />
                <span>{t.tapForSound}</span>
              </button>
            </div>

            <div className="now-bar">
              <div className="now-copy">
                <span className="now-eyebrow">
                  <span className="now-dot" /> {t.nowPlaying}
                </span>
                <h2 id="now-title">{t.nothingPlaying}</h2>
                <p id="now-sub">{t.addToStart}</p>
              </div>
              <div className="now-actions">
                <button className="icon-btn" id="play-btn" type="button" title={t.pause} aria-label={t.pause} hidden>
                  <Icon name="play" size={19} />
                </button>
                <div className="volume-control" id="volume-control" hidden>
                  <button className="icon-btn" id="mute-btn" type="button" title={t.mute} aria-label={t.mute}>
                    <Icon name="volume" size={19} />
                  </button>
                  <div className="volume-popover">
                    <Icon name="volume" size={15} />
                    <input
                      className="volume-slider"
                      id="volume-slider"
                      type="range"
                      min="0"
                      max="100"
                      step="1"
                      defaultValue="100"
                      aria-label={t.volume}
                    />
                  </div>
                </div>
                <button className="button is-small skip-btn" id="skip-btn" type="button" hidden>
                  <Icon name="skip" size={16} />
                  <span>{t.skip}</span>
                </button>
              </div>
            </div>

            <div className="progress-row" id="progress-row" hidden>
              <span className="time" id="time-current">
                0:00
              </span>
              <div className="progress-track" id="progress-track" aria-hidden="true">
                <div className="progress-fill" id="progress-fill" />
              </div>
              <span className="time" id="time-total">
                0:00
              </span>
            </div>
          </div>
        </section>

        <aside className="queue-panel">
          <div className="queue-head">
            <div>
              <h2>{t.upNext}</h2>
              <p id="queue-count">{t.noVideosYet}</p>
            </div>
            <button
              className="shuffle-btn"
              id="shuffle-btn"
              type="button"
              aria-pressed="false"
              title={t.shuffleQueue}
            >
              <Icon name="shuffle" size={13} />
              <span>{t.shuffle}</span>
            </button>
          </div>

          <button
            className="qr-invite"
            id="qr-invite"
            type="button"
          >
            <span className="qr-frame" aria-hidden="true">
              <span className="qr-inner" id="qr-code" />
            </span>
            <span className="qr-copy">
              <strong>{t.scanToJoin}</strong>
              <span aria-hidden="true">{t.scanHint}</span>
              <span className="qr-hint" id="qr-hint" aria-hidden="true">
                {t.tapToEnlarge}
              </span>
            </span>
            <Icon name="expand" size={16} />
            <span className="visually-hidden">{t.showLargerQr}</span>
          </button>

          <form className="add-form" id="add-form" noValidate>
            <input
              className="input"
              id="add-input"
              placeholder={t.linkPlaceholder}
              autoComplete="off"
              spellCheck={false}
              inputMode="url"
              aria-label={t.linkLabel}
            />
            <button
              className="button is-primary add-btn"
              id="add-btn"
              type="submit"
              title={t.addToQueue}
              aria-label={t.addToQueue}
            >
              <Icon name="plus" size={20} />
            </button>
          </form>
          <p className="form-error add-error" id="add-error" role="alert" hidden />

          <div className="queue-body">
            <ol className="queue-list" id="queue-list" />
            <div className="queue-empty" id="queue-empty">
              <div className="empty-art" aria-hidden="true">
                <span />
                <span />
                <span />
                <Icon name="play" size={22} />
              </div>
              <h3>{t.queueEmptyTitle}</h3>
              <p>{t.queueEmptyBody}</p>
            </div>
          </div>

          <div className="queue-foot">
            <span className="queue-foot-icon" aria-hidden="true">
              <Icon name="users" size={16} />
            </span>
            <p>
              <strong>{t.everyoneCanAdd}</strong>{' '}
              <span id="host-hint">{t.hostControls}</span>
            </p>
          </div>
        </aside>
      </div>

      <footer className="room-footer">
        <span>{t.footerNote}</span>
        <a className="queue-source" href="https://github.com/kazuhikoarase/qrcode-generator" target="_blank" rel="noopener noreferrer">
          {t.qrCredit}
        </a>
      </footer>

      <div className="notfound" id="notfound" hidden>
        <div className="notfound-card">
          <h1>{t.closedTitle}</h1>
          <p>{t.closedBody}</p>
          <a className="button is-primary" href={localePath(locale, '/')}>
            {t.startNewRoom}
          </a>
        </div>
      </div>

      <div className="modal-backdrop" id="name-modal" hidden>
        {/* role=dialog lives on the wrapper, because it is not allowed on a form. */}
        <div className="modal-card" role="dialog" aria-modal="true" aria-labelledby="modal-title">
          <button className="modal-close" id="modal-close" type="button" aria-label={t.close}>
            <Icon name="close" size={16} />
          </button>
          <span className="modal-mark" aria-hidden="true">
            <Icon name="users" size={26} />
          </span>
          <h2 id="modal-title">{t.joinTitle}</h2>
          <p className="modal-sub" id="modal-sub">
            {t.joiningPrefix} <strong id="modal-room">{t.thisRoom}</strong>
            {t.joiningSuffix}
          </p>
          <form className="modal-fields" id="name-form" noValidate>
            <label className="field-label" htmlFor="name-input">
              {t.yourName}
            </label>
            <input
              className="input"
              id="name-input"
              maxLength={24}
              autoComplete="nickname"
              spellCheck={false}
              required
              placeholder={t.namePlaceholder}
            />
            <p className="form-error" id="modal-error" role="alert" hidden />
            <button className="button is-primary" id="modal-submit" type="submit">
              {t.joinRoom}
            </button>
          </form>
        </div>
      </div>

      <div className="modal-backdrop" id="qr-modal" hidden>
        <div className="modal-card qr-modal-card" role="dialog" aria-modal="true" aria-labelledby="qr-title">
          <button className="modal-close" id="qr-close" type="button" aria-label={t.close}>
            <Icon name="close" size={16} />
          </button>
          <span className="modal-mark" aria-hidden="true">
            <Icon name="qr" size={24} />
          </span>
          <h2 id="qr-title">{t.scanToJoin}</h2>
          <p className="modal-sub">{t.scanHint}</p>
          <div className="qr-large-frame" aria-hidden="true">
            <div className="qr-large-inner" id="qr-large" />
          </div>
          <div className="qr-modal-link">
            <span id="qr-url" />
            <button className="button is-small" id="qr-copy" type="button">
              {t.copyLink}
            </button>
          </div>
          <p className="qr-local-note" id="qr-local-note" hidden>
            {t.qrLocalBefore} <code>localhost</code>. {t.qrLocalAfter}
          </p>
        </div>
      </div>

      <div className="toast-stack" id="toast-stack" aria-live="polite" />

      <VanillaScript src="/js/room.js" />
    </div>
  );
}
