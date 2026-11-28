#!/usr/bin/env bun
/**
 * The pre-deploy gate for translations. Run it by hand (`bun run i18n:check`)
 * until the twelve catalogues are real; then move it into `verify`.
 *
 * It fails when a locale in LOCALES has no message file, when a file is missing
 * or carries keys that `messages/en.json` does not have, when array lengths
 * differ, or when a file is byte-identical to English — a copy is not a
 * translation, and shipping one claims a language the site does not speak.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { LOCALES } from '../lib/i18n/locales';

const ROOT = path.resolve(import.meta.dirname, '..');
const MESSAGES = path.join(ROOT, 'messages');

function read(locale) {
  const file = path.join(MESSAGES, `${locale}.json`);
  try {
    return { file, text: readFileSync(file, 'utf8') };
  } catch {
    return { file, text: null };
  }
}

/** Flatten to `a.b.c` → typeof, so objects, arrays and strings can be compared. */
function shape(value, prefix = '', out = new Map()) {
  if (Array.isArray(value)) {
    out.set(prefix, `array:${value.length}`);
    value.forEach((item, index) => shape(item, `${prefix}[${index}]`, out));
    return out;
  }
  if (value && typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) {
      shape(child, prefix ? `${prefix}.${key}` : key, out);
    }
    return out;
  }
  out.set(prefix, typeof value);
  return out;
}

const english = read('en');
if (!english.text) {
  console.error('i18n: messages/en.json is missing. It is the source of truth.');
  process.exit(2);
}
const englishShape = shape(JSON.parse(english.text));
const problems = [];

for (const locale of LOCALES) {
  if (locale === 'en') continue;

  const entry = read(locale);
  if (!entry.text) {
    problems.push(`${locale}: messages/${locale}.json is missing`);
    continue;
  }
  if (entry.text === english.text) {
    problems.push(`${locale}: messages/${locale}.json is a byte copy of English, not a translation`);
    continue;
  }

  let parsed;
  try {
    parsed = JSON.parse(entry.text);
  } catch (error) {
    problems.push(`${locale}: messages/${locale}.json is not valid JSON (${error.message})`);
    continue;
  }

  const localeShape = shape(parsed);
  for (const [key, type] of englishShape) {
    if (!localeShape.has(key)) {
      problems.push(`${locale}: missing key "${key}"`);
    } else if (localeShape.get(key) !== type) {
      problems.push(`${locale}: "${key}" is ${localeShape.get(key)}, English has ${type}`);
    }
  }
  for (const key of localeShape.keys()) {
    if (!englishShape.has(key)) problems.push(`${locale}: extra key "${key}"`);
  }
}

if (problems.length) {
  console.error(`i18n: ${problems.length} problem(s)\n`);
  for (const problem of problems) console.error(`  ${problem}`);
  console.error('\nTranslations are a later pass. Until then this check is expected to fail.');
  process.exit(1);
}

console.log(`i18n: ${LOCALES.length} catalogues match messages/en.json`);
