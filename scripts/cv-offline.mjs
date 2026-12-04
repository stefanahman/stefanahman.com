// The offline CV: the built /cv page with its private parts filled in, as
// one self-contained HTML file and an A4 PDF. Nothing here is published.
//
//   pnpm cv:offline
//
// The private parts live in .local/cv/ (gitignored), one HTML file each:
//   contact.html       <li> items, added to the contact links
//   availability.html  a <p>, added under the contact links
//   projects.html      what replaces the side projects list
// The page marks where each goes: <template data-private="NAME"> for an
// addition, data-offline="NAME" on a section whose list is replaced.
// Output, also in .local/: Stefan-Ahman-CV.html and Stefan-Ahman-CV.pdf.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const TEMPLATE = /<template data-private="([a-z-]+)"[^>]*><\/template>/g;
const SECTION_LIST = /(<section\b[^>]*\bdata-offline="([a-z-]+)"[^>]*>[\s\S]*?)<ul\b[^>]*>[\s\S]*?<\/ul>/g;

/**
 * Fills the page's private slots from `parts` (name → HTML), inlines the
 * stylesheets from `styles` (href → CSS) and drops every script, so the file
 * opens anywhere and reports to no one. Throws when a slot has no part, when
 * a part still says TODO, or when a slot is left over.
 */
export function fillOffline(html, parts, styles = {}) {
  const part = (name) => {
    if (!(name in parts)) throw new Error(`no private part for "${name}": add .local/cv/${name}.html`);
    if (/TODO/.test(parts[name])) throw new Error(`.local/cv/${name}.html still says TODO`);
    return parts[name].trim();
  };
  let out = html
    .replace(TEMPLATE, (_, name) => part(name))
    .replace(SECTION_LIST, (_, head, name) => head.replace(/\s+data-offline="[a-z-]+"/, '') + part(name))
    .replace(/<link\b[^>]*rel="stylesheet"[^>]*>/g, (tag) => {
      const href = tag.match(/href="([^"]+)"/)?.[1];
      if (!href || !(href in styles)) throw new Error(`no stylesheet for ${href}`);
      return `<style>${styles[href]}</style>`;
    })
    .replace(/<script\b[\s\S]*?<\/script>/g, '');
  if (/data-private=|data-offline=/.test(out)) throw new Error('a private slot was left unfilled');
  return out;
}

function main() {
  const root = new URL('../', import.meta.url);
  const at = (path) => fileURLToPath(new URL(path, root));
  const page = at('dist/cv/index.html');
  if (!existsSync(page)) throw new Error('dist/cv/index.html is missing: run astro build first');
  const html = readFileSync(page, 'utf8');

  const names = new Set([...html.matchAll(TEMPLATE)].map((m) => m[1]));
  for (const m of html.matchAll(/data-offline="([a-z-]+)"/g)) names.add(m[1]);
  const parts = {};
  for (const name of names) {
    const file = at(`.local/cv/${name}.html`);
    if (existsSync(file)) parts[name] = readFileSync(file, 'utf8');
  }
  const styles = {};
  for (const m of html.matchAll(/<link\b[^>]*rel="stylesheet"[^>]*href="(\/[^"]+)"/g)) {
    styles[m[1]] = readFileSync(at(`dist${m[1]}`), 'utf8');
  }

  const htmlOut = at('.local/Stefan-Ahman-CV.html');
  writeFileSync(htmlOut, fillOffline(html, parts, styles));
  console.log(`wrote .local/Stefan-Ahman-CV.html (${names.size} private parts)`);

  try {
    execFileSync('shot-scraper', ['pdf', htmlOut, '--format', 'a4', '--wait', '300', '-o', at('.local/Stefan-Ahman-CV.pdf')], { stdio: 'inherit' });
  } catch {
    console.log('shot-scraper failed or is missing: open the HTML file and print it to PDF');
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
