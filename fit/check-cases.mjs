// Graded cases for the checking step: a fixed list of requirements, each with
// the outcome Stefan expects from his own statements. Runs the check several
// times and reports how often it agrees, so a prompt change can be measured.
//
//   pnpm fit:cases [runs]     cases in fit/cases/private/, which git ignores
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { createClient } from '../evals/fit-check.mjs';
import { loadEvidenceFromDisk } from './load.mjs';
import { checkRequirements } from './fit.mjs';

const RUNS = Number(process.argv[2] ?? 3);
const DIR = new URL('./cases/private/', import.meta.url);
const files = existsSync(DIR) ? readdirSync(DIR).filter((name) => name.endsWith('.json')).sort() : [];
if (files.length === 0) throw new Error('no cases in fit/cases/private/');

const client = createClient();
const evidence = loadEvidenceFromDisk();
let agreed = 0;
let total = 0;

for (const name of files) {
  const testCase = JSON.parse(readFileSync(new URL(name, DIR), 'utf8'));
  const requirements = testCase.requirements.map((item, index) => ({ id: `r${index + 1}`, text: item.text, kind: item.kind, bonus: item.bonus === true, anyOf: null }));
  const seen = requirements.map(() => []);
  for (let run = 0; run < RUNS; run += 1) {
    const { results } = await checkRequirements(requirements, client, evidence);
    results.forEach((result, index) => seen[index].push(result.outcome));
  }
  console.log(`## ${testCase.name} (${name}) · ${RUNS} runs`);
  testCase.requirements.forEach((item, index) => {
    const hits = seen[index].filter((outcome) => outcome === item.expect).length;
    agreed += hits;
    total += RUNS;
    const mark = hits === RUNS ? 'ok  ' : hits === 0 ? 'MISS' : 'FLIP';
    console.log(`${mark} ${String(hits).padStart(1)}/${RUNS}  ${item.text.slice(0, 52).padEnd(52)} expect ${item.expect.padEnd(12)} got ${seen[index].join(', ')}`);
  });
  console.log('');
}
console.log(`agreement: ${agreed} of ${total} answers (${Math.round((100 * agreed) / total)}%)`);
