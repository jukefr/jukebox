import type { ReactNode } from 'react';

import { localePath, type Locale } from '@/lib/i18n/locales';
import type { Messages } from '@/lib/i18n/messages';
import { LanguageSwitcher } from '@/components/language-switcher';
import { RoomLanguagePicker } from '@/components/room-language-picker';
import { ThemeToggle, type ThemeCopy } from '@/components/theme-toggle';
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
  search: (
    <>
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.5-3.5" />
    </>
  ),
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
  mini: (
    <>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <rect x="11" y="11" width="7" height="6" rx="1" fill="currentColor" stroke="none" />
    </>
  ),
  pip: (
    <>
      <path d="M21 9V6a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h5" />
      <rect x="12" y="12" width="9" height="7" rx="1.5" />
    </>
  ),
  sun: (
    <>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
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
  alert: (
    <>
      <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z" />
      <path d="M12 9v4" />
      <path d="M12 17h.01" />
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

export function JukeboxRoom({
  locale,
  locales,
  languageLabel,
  roomPath,
  t,
  themeCopy,
}: {
  locale: Locale;
  locales: Locale[];
  languageLabel: string;
  roomPath: string;
  t: RoomMessages;
  themeCopy: ThemeCopy;
}) {
  return (
    <div className="jb-room">
      {process.env['JUKEBOX_TEST_MODE'] === '1' ? (
        <script dangerouslySetInnerHTML={{ __html: 'window.__JUKEBOX_TEST__=true;' }} />
      ) : null}

      <header className="room-header">
        <a className="brand" href={localePath(locale, '/')}>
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
          <span className="conn is-reconnecting" id="conn" title={t.connectingToRoom}>
            <span className="conn-dot" />
            <span className="conn-label">{t.connecting}</span>
          </span>
        </div>

        <div className="room-header-right">
          <div className="presence" id="presence" role="group" aria-label={t.peopleInRoom} />
          <div className="presence-popover" id="presence-popover" hidden />
        </div>

        <div className="room-header-actions">
          <RoomLanguagePicker
            locale={locale}
            locales={locales}
            label={languageLabel}
            path={roomPath}
            popoverId="room-lang-popover"
          />
          <ThemeToggle copy={themeCopy} variant="room" />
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

          <div
            className="playlist-votes"
            id="playlist-votes"
            role="region"
            aria-label={t.playlistVotesRegion}
            hidden
          />

          <div className="player-card" id="player-card">
            <div className="player-frame" id="player-frame">
              <div className="youtube-player" id="youtube-player" />
              <audio className="native-audio" id="native-audio" preload="auto" />
              <audio className="keepalive-audio" id="keepalive-audio" loop preload="auto" aria-hidden="true" />
              <video className="native-video" id="native-video" playsInline muted preload="auto" hidden />
              <video className="pip-video" id="pip-video" playsInline muted aria-hidden="true" />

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
                  <span id="audio-source-icon" aria-hidden="true">
                    <Icon name="cloud" size={14} />
                  </span>
                  <span id="audio-source-label">{t.soundCloud}</span>
                </a>
              </div>
              <div className="sc-host" id="soundcloud-host" aria-hidden="true" />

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
                <button
                  className="icon-btn is-active"
                  id="awake-btn"
                  type="button"
                  title={t.allowScreenLock}
                  aria-label={t.allowScreenLock}
                  aria-pressed="true"
                  hidden
                >
                  <Icon name="sun" size={18} />
                </button>
                <button
                  className="icon-btn"
                  id="mini-btn"
                  type="button"
                  title={t.miniView}
                  aria-label={t.miniView}
                  aria-pressed="false"
                  hidden
                >
                  <Icon name="mini" size={18} />
                </button>
                <button
                  className="icon-btn"
                  id="pip-btn"
                  type="button"
                  title={t.pictureInPicture}
                  aria-label={t.pictureInPicture}
                  aria-pressed="false"
                  hidden
                >
                  <Icon name="pip" size={18} />
                </button>
                <button className="button is-small skip-btn" id="skip-btn" type="button" hidden>
                  <Icon name="skip" size={16} />
                  <span>{t.skip}</span>
                </button>
              </div>
            </div>

            <div className="progress-row" id="progress-row" dir="ltr" hidden>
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
              inputMode="search"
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

          <div
            className="search-results"
            id="search-results"
            role="region"
            aria-label={t.searchResultsRegion}
            hidden
          >
            <div className="sr-head">
              <span className="sr-heading" id="search-results-heading">
                {t.searchResultsRegion}
              </span>
              <button
                className="sr-close"
                id="search-close"
                type="button"
                title={t.closeSearch}
                aria-label={t.closeSearch}
              >
                <Icon name="close" size={14} />
              </button>
            </div>
            <p className="sr-status" id="search-status" role="status" aria-live="polite" hidden />
            <ul className="sr-list" id="search-results-list" hidden />
          </div>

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

      <div className="notfound" id="notfound" hidden>
        <div className="notfound-card">
          <h1>{t.closedTitle}</h1>
          <p>{t.closedBody}</p>
          <a className="button is-primary" href={localePath(locale, '/')}>
            {t.startNewRoom}
          </a>
        </div>
      </div>

      <footer className="room-footer">
        <div className="room-footer-meta">
          <span>{t.footerNote}</span>
          <a className="queue-source" href="https://github.com/kazuhikoarase/qrcode-generator" target="_blank" rel="noopener noreferrer">
            {t.qrCredit}
          </a>
        </div>
        <div className="room-footer-lang">
          <span className="room-footer-lang-label" aria-hidden="true">
            {languageLabel}
          </span>
          <LanguageSwitcher
            locale={locale}
            locales={locales}
            label={languageLabel}
            path={roomPath}
            fullReload
          />
        </div>
      </footer>

      <div className="modal-backdrop" id="name-modal" hidden>
        {/* role=dialog lives on the wrapper, because it is not allowed on a form. */}
        <div className="modal-card" role="dialog" aria-modal="true" aria-labelledby="modal-title">
          <div className="modal-top-actions">
            <RoomLanguagePicker
              locale={locale}
              locales={locales}
              label={languageLabel}
              path={roomPath}
              popoverId="modal-lang-popover"
              variant="modal"
            />
            <button className="modal-close" id="modal-close" type="button" aria-label={t.close}>
              <Icon name="close" size={16} />
            </button>
          </div>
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

      <div className="modal-backdrop" id="drm-modal" hidden>
        <div
          className="modal-card drm-modal-card"
          role="dialog"
          aria-modal="true"
          aria-labelledby="drm-title"
          aria-describedby="drm-body"
        >
          <button className="modal-close" id="drm-close" type="button" aria-label={t.close}>
            <Icon name="close" size={16} />
          </button>
          <span className="modal-mark drm-modal-mark" aria-hidden="true">
            <Icon name="alert" size={24} />
          </span>
          <h2 id="drm-title">{t.drmWarnTitle}</h2>
          <p className="drm-track-meta" id="drm-track-meta" hidden />
          <p className="modal-sub" id="drm-body">{t.drmWarnBody}</p>
          <div className="drm-suggestion" id="drm-suggestion" hidden>
            <p className="drm-suggest-eyebrow">{t.drmSuggestEyebrow}</p>
            <div className="drm-suggest-row">
              <img className="drm-suggest-thumb" id="drm-suggest-thumb" alt="" />
              <div className="drm-suggest-copy">
                <p className="drm-suggest-title" id="drm-suggest-title" />
                <p className="drm-suggest-meta" id="drm-suggest-meta" />
              </div>
            </div>
            <button className="button is-primary" id="drm-use-youtube" type="button">
              {t.drmUseYoutube}
            </button>
          </div>
          <p className="drm-tip" id="drm-tip">{t.drmWarnTip}</p>
          <div className="modal-actions">
            <button className="button" id="drm-cancel" type="button">
              {t.drmWarnCancel}
            </button>
            <button className="button is-primary" id="drm-confirm" type="button">
              {t.drmWarnAddAnyway}
            </button>
          </div>
        </div>
      </div>

      <div className="mini-player" id="mini-player" role="region" aria-label={t.miniPlayer} hidden>
        <div className="mini-progress" dir="ltr" aria-hidden="true">
          <div className="mini-progress-fill" id="mini-progress-fill" />
        </div>
        <button className="mini-sound-bar" id="mini-sound-btn" type="button" hidden>
          <Icon name="mute" size={15} />
          <span>{t.tapForSound}</span>
        </button>
        <div className="mini-player-inner">
          <button
            className="mini-art-btn"
            id="mini-art-btn"
            type="button"
            title={t.expandPlayer}
            aria-label={t.expandPlayer}
          >
            <span className="mini-art-wrap is-missing" id="mini-art-wrap">
              <img className="mini-art" id="mini-art" alt="" />
              <span className="mini-art-note" aria-hidden="true">
                <Icon name="play" size={15} />
              </span>
            </span>
          </button>
          <div className="mini-copy">
            <p className="mini-title" id="mini-title">{t.nothingPlaying}</p>
            <p className="mini-sub" id="mini-sub">{t.addToStart}</p>
          </div>
          <div className="mini-actions">
            <button className="icon-btn mini-icon-btn" id="mini-play-btn" type="button" title={t.pause} aria-label={t.pause} hidden>
              <Icon name="play" size={17} />
            </button>
            <button className="icon-btn mini-icon-btn" id="mini-mute-btn" type="button" title={t.mute} aria-label={t.mute} hidden>
              <Icon name="volume" size={17} />
            </button>
            <button className="icon-btn mini-icon-btn" id="mini-skip-btn" type="button" title={t.skip} aria-label={t.skip} hidden>
              <Icon name="skip" size={16} />
            </button>
            <button className="icon-btn mini-icon-btn" id="mini-pip-btn" type="button" title={t.pictureInPicture} aria-label={t.pictureInPicture} aria-pressed="false" hidden>
              <Icon name="pip" size={16} />
            </button>
            <button className="icon-btn mini-icon-btn" id="mini-expand-btn" type="button" title={t.expandPlayer} aria-label={t.expandPlayer}>
              <Icon name="expand" size={16} />
            </button>
          </div>
        </div>
      </div>

      <div className="toast-stack" id="toast-stack" aria-live="polite" />

      <VanillaScript src="/js/room.js" />
    </div>
  );
}
