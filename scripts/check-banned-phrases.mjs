// Fails the build if any *published* writing post, or the CV's text in
// profile/cv.json (page copy on /cv and /about), violates the mechanically
// checkable voice rules: em-dashes (rule 3) and the banned phrases listed in
// scripts/banned-phrases.txt (rule 5 in .claude/rules/writing-style.md points
// here). One entry per line: /.../i lines are regexes, others case-insensitive
// literals, # lines are comments. Vetoed words in voice-corrections.md are
// judgment-level and deliberately not enforced here.

import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

const WRITING_DIR = 'src/content/writing';
const CV_FILE = 'profile/cv.json';
// Fields in cv.json that hold data, not prose.
const CV_DATA_KEYS = new Set(['id', 'url', 'from', 'to', 'rating', 'form', 'kind']);
const PHRASES_FILE = 'scripts/banned-phrases.txt';

const phrases = await readFile(PHRASES_FILE, 'utf-8');

const checks = [[/—/, 'rule 3: em-dash']];
for (const raw of phrases.split('\n')) {
  const line = raw.trim();
  if (!line || line.startsWith('#')) continue;
  const asRegex = line.match(/^\/(.+)\/(\w*)$/);
  if (asRegex) {
    checks.push([new RegExp(asRegex[1], asRegex[2]), `rule 5: ${line}`]);
  } else {
    checks.push([
      new RegExp(line.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'),
      `rule 5: "${line}"`,
    ]);
  }
}

const files = (await readdir(WRITING_DIR)).filter(
  (f) => f.endsWith('.md') || f.endsWith('.mdx'),
);
const offenders = [];

for (const file of files) {
  const content = await readFile(join(WRITING_DIR, file), 'utf-8');
  const fm = content.match(/^---\n([\s\S]*?)\n---/);

  // Drafts don't ship; the review loop catches them before publish.
  if (fm && /^draft:\s*true\s*$/m.test(fm[1])) continue;

  const body = fm ? content.slice(fm[0].length) : content;
  const lines = body.split('\n');

  lines.forEach((line, i) => {
    for (const [re, label] of checks) {
      if (re.test(line)) {
        offenders.push(`${file}:${i + 1} — ${label}\n    ${line.trim()}`);
      }
    }
  });
}

// Every prose string in the CV, with where it sits: experience.3.paragraphs.0.1.text.
const cv = JSON.parse(await readFile(CV_FILE, 'utf-8'));
const cvTexts = [];
(function walk(value, path) {
  if (typeof value === 'string') cvTexts.push([path.join('.'), value]);
  else if (Array.isArray(value)) value.forEach((item, i) => walk(item, [...path, i]));
  else if (value && typeof value === 'object') {
    for (const [key, item] of Object.entries(value)) if (!CV_DATA_KEYS.has(key)) walk(item, [...path, key]);
  }
})(cv, []);
for (const [path, text] of cvTexts) {
  for (const [re, label] of checks) {
    if (re.test(text)) offenders.push(`${CV_FILE} ${path} — ${label}\n    ${text}`);
  }
}

if (offenders.length > 0) {
  console.error('\nVoice rule violations in published posts or the CV:');
  for (const o of offenders) console.error(`  ${o}`);
  console.error('\nSee .claude/rules/writing-style.md. Fix or set draft: true.\n');
  process.exit(1);
}

console.log(
  `✓ ${files.length} posts and ${cvTexts.length} CV texts checked against ${checks.length} voice rules.`,
);
