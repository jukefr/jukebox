#!/usr/bin/env node
/**
 * Renames the template. Rewrites the obvious values in site.config.ts and
 * package.json, then prints the remaining manual steps.
 *
 *   bun run init --name "My Site" --domain my-site.example --email hi@my-site.example
 */

import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');

function arg(name, fallback = '') {
  const index = process.argv.indexOf(`--${name}`);
  return index === -1 ? fallback : (process.argv[index + 1] ?? fallback);
}

const name = arg('name');
const domain = arg('domain');
const email = arg('email');
const tagline = arg('tagline');
const description = arg('description');
const slugArg = arg('slug');

if (!name || !domain) {
  console.error('usage: bun run init --name "My Site" --domain my-site.example [--slug my-site] [--email hi@my-site.example]');
  process.exit(1);
}

const url = domain.startsWith('http') ? domain : `https://${domain}`;
if (!/^https:\/\/[a-z0-9.-]+\.[a-z]{2,}$/i.test(url)) {
  console.error(`domain does not look valid: ${url}`);
  process.exit(1);
}

const slug = slugArg
  ? slugArg.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
  : url
      .replace(/^https?:\/\//, '')
      .replace(/[^a-z0-9]+/gi, '-')
      .replace(/^-+|-+$/g, '')
      .toLowerCase();
if (!/^[a-z0-9][a-z0-9-]{0,59}$/.test(slug)) {
  console.error(`slug does not look valid: ${slug}`);
  process.exit(1);
}

const configPath = path.join(ROOT, 'site.config.ts');
let config = await readFile(configPath, 'utf8');

const replaceLine = (source, key, value) => {
  const pattern = new RegExp(`^(\\s*${key}:\\s*)'[^']*'`, 'm');
  if (!pattern.test(source)) throw new Error(`could not find "${key}" in site.config.ts`);
  const escaped = value.replaceAll('\\', '\\\\').replaceAll("'", "\\'");
  return source.replace(pattern, (_, prefix) => `${prefix}'${escaped}'`);
};

config = replaceLine(config, 'name', name);
config = replaceLine(config, 'domain', url);
if (email) config = replaceLine(config, 'email', email);
if (tagline) config = replaceLine(config, 'tagline', tagline);
if (description) config = replaceLine(config, 'description', description);

await writeFile(configPath, config);

const packagePath = path.join(ROOT, 'package.json');
const pkg = JSON.parse(await readFile(packagePath, 'utf8'));
pkg.name = slug;
await writeFile(packagePath, `${JSON.stringify(pkg, null, 2)}\n`);

// bun.lock records the workspace name too. Leaving the template name there
// makes a finished project still look like the template it came from.
const lockPath = path.join(ROOT, 'bun.lock');
try {
  const lock = await readFile(lockPath, 'utf8');
  const next = lock.replace(/("workspaces"\s*:\s*\{\s*""\s*:\s*\{\s*"name"\s*:\s*)"[^"]*"/, `$1"${slug}"`);
  if (next !== lock) await writeFile(lockPath, next);
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}

// The template README describes the template. A new project must not ship it.
const readme = `# ${name}

${description || tagline || 'A small, ad-supported web tool.'}

Built from the web bootstrap. Read \`AGENTS.md\` before changing anything.

## Develop

\`\`\`bash
bun install
bun run dev
\`\`\`

Open <http://localhost:3000>. The site config is \`site.config.ts\`; design tokens are in
\`styles/tokens.css\`.

## Before launch

- Replace the demo home page in \`app/page.tsx\` with the real tool.
- Replace the demo guides in \`lib/guides.ts\` with pages for this product.
- Edit \`app/about\`, \`app/contact\` and the legal pages.
- Delete \`app/styleguide\` when it is no longer useful.
- Run \`bun run verify\`.
`;
await writeFile(path.join(ROOT, 'README.md'), readme);

console.log(`renamed to ${name} (${url})`);
console.log('\nnext:');
console.log('  1. replace app/page.tsx with the real home page');
console.log('  2. edit app/about, app/contact and the legal pages');
console.log('  3. delete app/styleguide and the demo counter when they are no longer useful');
console.log('  4. update lib/guides.ts and add the first real guide');
console.log('  5. bun run typecheck && bun run copy-lint && bun run build && bun run smoke');
