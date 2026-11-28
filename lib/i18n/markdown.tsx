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
 *   ``` fenced code block (language tag is kept as data-lang)
 *   blank line = new paragraph
 *   **bold**  *italic*  `code`  [text](/path)
 *
 * An internal link is written without a locale prefix, because the renderer
 * adds the reader's prefix. A link to a page that exists only in the default
 * locale is written with a leading `!`: `[Style guide](!/styleguide)`.
 */
export function Markdown({ text, locale }: { text: string; locale: Locale }) {
  return <>{renderBlocks(parse(text), locale)}</>;
}

/** Inline Markdown only, for a heading or a label that is already wrapped. */
export function MarkdownInline({ text, locale }: { text: string; locale: Locale }) {
  return <>{renderInline(text, locale)}</>;
}

type Block =
  | { kind: 'h2' | 'h3' | 'p' | 'callout'; text: string }
  | { kind: 'ul' | 'ol'; items: string[] }
  | { kind: 'pre'; text: string; lang?: string };

/**
 * Splits the text into blocks. Fenced code is collected first, line by line, so
 * a snippet that contains blank lines or `#` comments survives intact. Runs of
 * plain lines are grouped into one chunk for `classify`.
 */
function parse(text: string): Block[] {
  const blocks: Block[] = [];
  const lines = text.split('\n');
  let paragraph: string[] = [];

  const flush = () => {
    if (!paragraph.length) return;
    blocks.push(classify(paragraph.join('\n')));
    paragraph = [];
  };

  for (let index = 0; index < lines.length; index += 1) {
    const open = lines[index].match(/^```([\w-]*)\s*$/);
    if (open) {
      flush();
      const code: string[] = [];
      for (index += 1; index < lines.length && !/^```\s*$/.test(lines[index]); index += 1) {
        code.push(lines[index]);
      }
      blocks.push({ kind: 'pre', text: code.join('\n'), lang: open[1] || undefined });
      continue;
    }

    if (!lines[index].trim()) {
      flush();
      continue;
    }

    paragraph.push(lines[index]);
  }

  flush();
  return blocks;
}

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

function renderBlocks(blocks: Block[], locale: Locale): ReactNode[] {
  return blocks.map((block, index) => {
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
      case 'pre':
        return (
          <pre key={index}>
            <code data-lang={block.lang}>{block.text}</code>
          </pre>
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
      if (href.startsWith('!')) {
        // A page that only exists in the default locale, such as /styleguide.
        return (
          <Link key={index} href={href.slice(1)}>
            {label}
          </Link>
        );
      }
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
