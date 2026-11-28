import { Fragment } from 'react';

/**
 * Renders the one bit of inline markup a translated headline may carry: an
 * `*emphasis*` span. The full Markdown renderer emits block elements, which are
 * not allowed inside an <h1>, so headings use this instead.
 */
export function EmText({ text }: { text: string }) {
  const parts = text.split(/(\*[^*]+\*)/g).filter(Boolean);
  return (
    <>
      {parts.map((part, index) =>
        part.startsWith('*') && part.endsWith('*') && part.length > 2 ? (
          <em key={index}>{part.slice(1, -1)}</em>
        ) : (
          <Fragment key={index}>{part}</Fragment>
        ),
      )}
    </>
  );
}
