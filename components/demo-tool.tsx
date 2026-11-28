'use client';

import { useEffect, useMemo, useState } from 'react';

/**
 * Example client component. It is small on purpose: copy the pattern for
 * inputs, derived state and reset, then delete the copy when the real tool
 * exists.
 */
export function DemoTool() {
  const [text, setText] = useState('');
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => setHydrated(true), []);

  const stats = useMemo(() => {
    const trimmed = text.trim();
    const words = trimmed ? trimmed.split(/\s+/).length : 0;
    const characters = text.length;
    const sentences = trimmed ? (trimmed.match(/[.!?]+(\s|$)/g) ?? []).length : 0;
    const minutes = words ? Math.max(1, Math.round(words / 220)) : 0;
    return { words, characters, sentences, minutes };
  }, [text]);

  return (
    <div data-testid="demo-tool" data-hydrated={hydrated}>
      <div className="field">
        <label className="label" htmlFor="demo-text">
          Paste something
        </label>
        <textarea
          id="demo-text"
          className="textarea"
          value={text}
          onChange={(event) => setText(event.target.value)}
          placeholder="Paste a paragraph to count it. Nothing is uploaded."
          rows={6}
        />
        <p className="help">
          The count runs in the browser. There is no request, and reloading clears the box.
        </p>
      </div>

      <div className="grid grid--3" style={{ marginTop: '1.5rem' }}>
        <div>
          <span className="cell__label">Words</span>
          <p data-testid="stat-words" className="mono" style={{ fontSize: '1.9rem', margin: 0, color: 'var(--c-text-strong)' }}>
            {stats.words.toLocaleString()}
          </p>
        </div>
        <div>
          <span className="cell__label">Characters</span>
          <p data-testid="stat-characters" className="mono" style={{ fontSize: '1.9rem', margin: 0, color: 'var(--c-text-strong)' }}>
            {stats.characters.toLocaleString()}
          </p>
        </div>
        <div>
          <span className="cell__label">Read time</span>
          <p data-testid="stat-minutes" className="mono" style={{ fontSize: '1.9rem', margin: 0, color: 'var(--c-text-strong)' }}>
            {stats.minutes ? `${stats.minutes} min` : '0'}
          </p>
        </div>
      </div>

      <div className="actions">
        <button type="button" className="button is-small" onClick={() => setText('')} disabled={!text}>
          Clear
        </button>
      </div>
    </div>
  );
}
