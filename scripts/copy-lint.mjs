#!/usr/bin/env node
/**
 * Flags stock AI phrases in user-facing copy. This is a blunt instrument on
 * purpose: it catches the lines most people skip on a second read.
 *
 * Add "// copy-ok" to the end of a line to exempt it.
 *
 *   bun run copy-lint
 */

import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
// The room and landing copy lives in messages/*.json now, and the two browser
// modules still hold comments and a placeholder glyph. Both are checked: a word
// the lint bans is banned wherever a reader can meet it.
const TARGETS = ['app', 'components', 'lib', 'messages', 'public/js', 'site.config.ts'];

const RULES = [
  { label: 'em dash', pattern: /—/ },
  { label: 'en dash', pattern: /–/ },
  { label: 'curly quotes', pattern: /[“”‘’]/ },
  { label: 'delve', pattern: /\bdelv(e|es|ed|ing)\b/i },
  { label: 'seamless', pattern: /\bseamless(ly)?\b/i },
  { label: 'elevate', pattern: /\belevat(e|ing|ion)\b/i },
  { label: 'unlock', pattern: /\bunlock(s|ed|ing)?\b/i },
  { label: 'leverage', pattern: /\bleverag(e|ing)\b/i },
  { label: 'game changer', pattern: /\bgame[- ]chang(er|ing)\b/i },
  { label: 'revolutionise', pattern: /\brevolutioni[sz]/i },
  { label: 'cutting edge', pattern: /\bcutting[- ]edge\b/i },
  { label: 'ever-evolving', pattern: /\bever[- ]evolving\b/i },
  { label: "in today's world", pattern: /\bin today'?s\b/i },
  { label: 'not just', pattern: /\bnot just\b/i },
  { label: "isn't just", pattern: /\bisn'?t just\b/i },
  { label: 'testament to', pattern: /\btestament to\b/i },
  { label: 'tapestry', pattern: /\btapestry\b/i },
  { label: 'embark', pattern: /\bembark(s|ed|ing)?\b/i },
  { label: 'unleash', pattern: /\bunleash(es|ed|ing)?\b/i },
  { label: 'supercharge', pattern: /\bsupercharg(e|es|ed|ing)\b/i },
  { label: 'empower', pattern: /\bempower(s|ed|ing|ment)?\b/i },
  { label: 'dive into', pattern: /\bdive into\b/i },
  { label: 'comprehensive guide', pattern: /\bcomprehensive guide\b/i },
  { label: 'future looks bright', pattern: /\bfuture looks bright\b/i },
  { label: 'robust', pattern: /\brobust\b/i },
  { label: 'crucial', pattern: /\bcrucial\b/i },
  { label: 'pivotal', pattern: /\bpivotal\b/i },
  { label: 'vibrant', pattern: /\bvibrant\b/i },
  { label: 'boasts', pattern: /\bboasts?\b/i },
  { label: 'serves as', pattern: /\bserves? as\b/i },
  { label: 'internal org name', pattern: /\b(GrindApp|GrindCraft|Grindset)\b/ },
  { label: 'personal name', pattern: /\bKay Jullien\b/ },

];

async function* walk(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(full);
    else if (/\.(tsx?|mdx?|json|js)$/.test(entry.name)) yield full;
  }
}

const findings = [];

for (const target of TARGETS) {
  const full = path.join(ROOT, target);
  const files = target.endsWith('.ts') ? [full] : walk(full);

  for await (const file of files) {
    const rel = path.relative(ROOT, file);
    const lines = (await readFile(file, 'utf8')).split('\n');

    lines.forEach((line, index) => {
      if (line.includes('copy-ok')) return;
      if (/^\s*(\/\/|\*|\/\*)/.test(line)) return;

      for (const rule of RULES) {
        if (rule.pattern.test(line)) {
          findings.push({
            file: rel,
            line: index + 1,
            rule: rule.label,
            text: line.trim().slice(0, 110),
          });
          break;
        }
      }
    });
  }
}

if (!findings.length) {
  console.log('copy-lint: clean');
  process.exit(0);
}

console.error(`copy-lint: ${findings.length} flagged ${findings.length === 1 ? 'line' : 'lines'}\n`);
for (const finding of findings) {
  console.error(`${finding.file}:${finding.line}  [${finding.rule}]`);
  console.error(`  ${finding.text}`);
}
console.error('\nRewrite the line, or add "// copy-ok" if it is deliberate.');
process.exit(1);
