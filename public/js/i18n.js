/**
 * Copy for the two pages the server does not re-render: the landing form and
 * the room. The catalogue arrives in a `<script type="application/json">` tag,
 * because that is data the browser never executes, and `dangerouslySetInnerHTML`
 * is only used to serialise it. If the tag is missing the page still works, in
 * English, from the same keys.
 */
const FALLBACK = { locale: 'en', intlLocale: 'en', namespace: {} };

let cachedNode = null;
let cachedRaw = '';
let cachedPayload = FALLBACK;

function readPayload() {
  const node = document.getElementById('jb-i18n');
  if (!node) {
    cachedNode = null;
    cachedRaw = '';
    cachedPayload = FALLBACK;
    return cachedPayload;
  }
  const raw = node.textContent || '{}';
  if (node === cachedNode && raw === cachedRaw) return cachedPayload;
  cachedNode = node;
  cachedRaw = raw;
  try {
    const data = JSON.parse(raw);
    const locale = data.locale || 'en';
    cachedPayload = {
      locale,
      intlLocale: data.intlLocale || locale,
      namespace: data.room || data.landing || {},
    };
  } catch {
    cachedPayload = FALLBACK;
  }
  return cachedPayload;
}

export const i18n = readPayload();

function lookup(key) {
  let node = readPayload().namespace;
  for (const part of String(key).split('.')) {
    if (!node || typeof node !== 'object') return undefined;
    node = node[part];
  }
  return node;
}

/** `t('pause')` reads the room or landing namespace for the page's locale. */
export function t(key, fallback = '') {
  const value = lookup(key);
  return typeof value === 'string' ? value : fallback || key;
}

/** Replace `{name}` placeholders. Unknown placeholders stay visible. */
export function fill(template, values = {}) {
  return String(template).replace(/\{(\w+)\}/g, (match, key) => (
    values[key] === undefined || values[key] === null ? match : String(values[key])
  ));
}

/**
 * Pick a plural form for `count`. The catalogue stores `{one, other}` and, where
 * the language needs them, `few`/`many`/`zero`; Intl.PluralRules decides which.
 * Returns the template, ready for `fill()` with the formatted number.
 */
export function plural(key, count) {
  const forms = lookup(key);
  if (!forms || typeof forms !== 'object') return '';
  const { intlLocale } = readPayload();
  let rule = 'other';
  try {
    rule = new Intl.PluralRules(intlLocale).select(count);
  } catch {
    rule = count === 1 ? 'one' : 'other';
  }
  return forms[rule] || forms.other || '';
}

/** Digits in the reader's numbering system, where Intl supports it. */
export function formatNumber(value) {
  const { intlLocale } = readPayload();
  try {
    return new Intl.NumberFormat(intlLocale).format(value);
  } catch {
    return String(value);
  }
}
