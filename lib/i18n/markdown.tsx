import type { ReactNode } from 'react';
import Link from 'next/link';

import { localePath, type Locale } from './locales';

/**
 * A deliberately small Markdown subset, for prose that translators edit.
 *
 * Long copy that lives in a translation file has to be readable by someone
 * editing a JSON string, so it is written as Markdown rather than JSX. This
 * renderer understands only what the house style uses, and it builds React
 * elements directly: no HTML string is ever injected, so a mistranslation
 * cannot introduce markup.
 *
 * Supported:
 *   ## Heading         (also ###)
 *   - list item
 *   1. list item
 *   > callout
 *   blank line = new paragraph
 *   **bold**  *italic*  `code`  [text](/path)
 */
export function Markdown({ text, locale }: { text: string; locale: Locale }) {
  return <>{renderBlocks(text.split(/\n{2,}/), locale)}</>;
}

type Block = { kind: 'h2' | 'h3' | 'p' | 'callout'; text: string } | { kind: 'ul' | 'ol'; items: string[] };

function classify(chunk: string): Block {
  const lines = chunk.split('\n').map((line) => line.trim()).filter(Boolean);
  if (lines.length === 1) {
    const heading = lines[0].match(/^(#{2,3})\s+(.*)$/);
    if (heading) return { kind: heading[1].length === 2 ? 'h2' : 'h3', text: heading[2] };
  }
  if (lines.every((line) => /^[-*]\s+/.test(line))) {
    return { kind: 'ul', items: lines.map((line) => line.replace(/^[-*]\s+/, '')) };
  }
  if (lines.every((line) => /^\d+[.)]\s+/.test(line))) {
    return { kind: 'ol', items: lines.map((line) => line.replace(/^\d+[.)]\s+/, '')) };
  }
  if (lines.length && lines.every((line) => line.startsWith('>'))) {
    return { kind: 'callout', text: lines.map((line) => line.replace(/^>\s?/, '')).join(' ') };
  }
  return { kind: 'p', text: lines.join(' ') };
}

function renderBlocks(chunks: string[], locale: Locale): ReactNode[] {
  return chunks.map((chunk, index) => {
    const block = classify(chunk);
    switch (block.kind) {
      case 'h2':
        return <h2 key={index}>{renderInline(block.text, locale)}</h2>;
      case 'h3':
        return <h3 key={index}>{renderInline(block.text, locale)}</h3>;
      case 'callout':
        return (
          <div className="callout" key={index}>
            <p>{renderInline(block.text, locale)}</p>
          </div>
        );
      case 'ul':
        return (
          <ul key={index}>
            {block.items.map((item, itemIndex) => (
              <li key={itemIndex}>{renderInline(item, locale)}</li>
            ))}
          </ul>
        );
      case 'ol':
        return (
          <ol key={index}>
            {block.items.map((item, itemIndex) => (
              <li key={itemIndex}>{renderInline(item, locale)}</li>
            ))}
          </ol>
        );
      default:
        return <p key={index}>{renderInline(block.text, locale)}</p>;
    }
  });
}

const INLINE = /(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`|\[[^\]]+\]\([^)\s]+\))/g;

function renderInline(text: string, locale: Locale): ReactNode[] {
  return text.split(INLINE).filter(Boolean).map((part, index) => {
    if (part.startsWith('**') && part.endsWith('**')) return <strong key={index}>{part.slice(2, -2)}</strong>;
    if (part.startsWith('`') && part.endsWith('`')) return <code key={index}>{part.slice(1, -1)}</code>;
    if (part.startsWith('*') && part.endsWith('*')) return <em key={index}>{part.slice(1, -1)}</em>;

    const link = part.match(/^\[([^\]]+)\]\(([^)\s]+)\)$/);
    if (link) {
      const [, label, href] = link;
      // An internal link is written without its locale prefix; the renderer adds
      // the reader's prefix, so a translated page never links back to English.
      return href.startsWith('/') ? (
        <Link key={index} href={localePath(locale, href)}>
          {label}
        </Link>
      ) : (
        <a key={index} href={href} rel="noopener noreferrer">
          {label}
        </a>
      );
    }

    return part;
  });
}
