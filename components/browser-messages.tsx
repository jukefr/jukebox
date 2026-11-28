/**
 * Hands a message namespace to the vanilla scripts on the page.
 *
 * The payload is a `<script type="application/json">`, not an inline executable
 * script: the browser never runs it, so a translation cannot introduce code, and
 * `<` is escaped so a message can never close the tag early. The client reads it
 * once with `JSON.parse` and caches the result (see `public/js/i18n.js`).
 */
export function BrowserMessages({
  id,
  messages,
}: {
  id: string;
  messages: Record<string, unknown>;
}) {
  const json = JSON.stringify(messages).replace(/</g, '\\u003c');
  return <script type="application/json" id={id} dangerouslySetInnerHTML={{ __html: json }} />;
}
