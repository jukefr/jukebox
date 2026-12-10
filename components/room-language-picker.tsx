'use client';

import { useEffect, useId, useRef, useState, type FocusEvent } from 'react';
import { usePathname } from 'next/navigation';

import { LOCALE_INFO, localePath, type Locale } from '@/lib/i18n/locales';
import { currentPath } from '@/components/language-switcher';

/**
 * Compact language picker for listening rooms (header bar and join modal).
 * Uses native `<a>` links so switching locales performs a clean document
 * navigation: `room.js` requests a brief presence hold and unloads its socket
 * and timers via `beforeunload`, then boots fresh in the new locale and
 * rejoins the same room with the stored local identity.
 */
export function RoomLanguagePicker({
  locale,
  locales,
  label,
  path: explicitPath,
  popoverId,
  variant = 'header',
}: {
  locale: Locale;
  locales: Locale[];
  label: string;
  path?: string;
  popoverId?: string;
  variant?: 'header' | 'modal';
}) {
  const pathname = usePathname();
  const targetPath = explicitPath ?? currentPath(pathname, locale);
  const current = LOCALE_INFO[locale];
  const fallbackId = useId();
  const resolvedPopoverId = popoverId ?? `room-lang-popover-${fallbackId}`;

  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;

    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (target && containerRef.current && !containerRef.current.contains(target)) {
        setOpen(false);
      }
    };

    // Capture phase so Escape closes the open language popover first without
    // letting room.js close an enclosing dialog such as #name-modal.
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      setOpen(false);
      triggerRef.current?.focus();
    };

    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, [open]);

  const handleBlur = (event: FocusEvent<HTMLDivElement>) => {
    if (!open) return;
    const next = event.relatedTarget as Node | null;
    if (next && containerRef.current && !containerRef.current.contains(next)) {
      setOpen(false);
    }
  };

  return (
    <div
      className={variant === 'modal' ? 'room-lang room-lang--modal' : 'room-lang'}
      ref={containerRef}
      onBlur={handleBlur}
    >
      <button
        ref={triggerRef}
        type="button"
        className="room-lang__trigger"
        data-room-lang-toggle=""
        aria-expanded={open}
        aria-controls={resolvedPopoverId}
        title={`${label} · ${current.label}`}
        onClick={() => setOpen((wasOpen) => !wasOpen)}
      >
        <svg
          className="room-lang__icon"
          width={16}
          height={16}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={1.8}
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <circle cx="12" cy="12" r="9" />
          <path d="M3 12h18" />
          <path d="M12 3a14.5 14.5 0 0 0 0 18" />
          <path d="M12 3a14.5 14.5 0 0 1 0 18" />
        </svg>
        <span className="visually-hidden">{`${label}: ${current.label} `}</span>
        <span className="room-lang__code">{locale.toUpperCase()}</span>
      </button>

      <div className="room-lang__popover" id={resolvedPopoverId} hidden={!open}>
        <div className="room-lang__head" aria-hidden="true">
          <span>{label}</span>
          <span className="room-lang__current" dir={current.dir}>
            {current.label}
          </span>
        </div>
        <ul className="room-lang__list">
          {locales.map((available) => {
            const info = LOCALE_INFO[available];
            const isCurrent = available === locale;
            return (
              <li key={available}>
                <a
                  href={localePath(available, targetPath)}
                  hrefLang={available}
                  lang={available}
                  dir={info.dir}
                  data-room-locale-link=""
                  className={isCurrent ? 'room-lang__option is-current' : 'room-lang__option'}
                  aria-current={isCurrent ? 'page' : undefined}
                  onClick={(event) => {
                    if (isCurrent) {
                      event.preventDefault();
                      setOpen(false);
                      triggerRef.current?.focus();
                    }
                  }}
                >
                  {info.label}
                </a>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
