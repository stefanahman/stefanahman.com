// How much do results change when nothing else does? Runs each model step
// several times on one ad and reports what differed.
//
//   pnpm fit:stability [runs] [word]     uses the most recent ad in fit/logs/,
//                                         or the most recent one containing `word`
import { readdirSync, readFileSync } from 'node:fs';
import { createClient } from '../evals/fit-check.mjs';
import { fitScore } from './lib.mjs';
import { loadEvidenceFromDisk } from './load.mjs';
import { extractRequirements, checkRequirements } from './fit.mjs';
import { gapKey } from './gaps.mjs';

const RUNS = Number(process.argv[2] ?? 5);
const WORD = process.argv[3];
const LOGS = new URL('./logs/', import.meta.url);
const logged = readdirSync(LOGS).filter((name) => name.endsWith('.jsonl')).sort()
  .flatMap((name) => readFileSync(new URL(name, LOGS), 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line)))
  .filter((run) => run.debug?.ad && (!WORD || run.debug.ad.includes(WORD)));
if (logged.length === 0) throw new Error('no logged ad in fit/logs/: run a fit check first');
const ad = logged.at(-1).debug.ad;

const checkClient = createClient();
const extractClient = createClient({ model: process.env.EXTRACT_MODEL ?? 'openai/gpt-oss-20b' });
const evidence = loadEvidenceFromDisk();
console.log(`ad of ${ad.length} characters · ${RUNS} runs per step\n`);

console.log(`## Reading the ad (${extractClient.model})`);
const lists = [];
for (let run = 0; run < RUNS; run += 1) {
  const { requirements } = await extractRequirements(ad, extractClient);
  lists.push(requirements);
  const kinds = requirements.reduce((count, item) => ({ ...count, [item.kind]: (count[item.kind] ?? 0) + 1 }), {});
  const bundled = requirements.filter((item) => item.kind === 'way_of_working' && /,| and | och /i.test(item.text));
  console.log(`run ${run + 1}: ${requirements.length} requirements, ${requirements.filter((item) => item.bonus).length} nice-to-haves ${JSON.stringify(kinds)}`
    + (bundled.length ? ` · BUNDLED: ${bundled.map((item) => `"${item.text}"`).join(', ')}` : ' · no bundled ways of working'));
}
const seenIn = new Map();
for (const list of lists) for (const key of new Set(list.map((item) => gapKey(item.text)))) seenIn.set(key, (seenIn.get(key) ?? 0) + 1);
const always = [...seenIn.values()].filter((count) => count === RUNS).length;
console.log(`\n${seenIn.size} different requirements were listed across the runs, and ${always} of them in every run.`);
console.log('listed only sometimes:');
for (const [key, count] of [...seenIn].filter(([, count]) => count < RUNS).sort((a, b) => b[1] - a[1])) console.log(`  ${count}/${RUNS}  ${key}`);

console.log(`\n## Checking one fixed list (${checkClient.model})`);
const fixed = lists[0];
const outcomes = fixed.map(() => []);
for (let run = 0; run < RUNS; run += 1) {
  const { results } = await checkRequirements(fixed, checkClient, evidence);
  results.forEach((result, index) => outcomes[index].push(result.outcome));
  const score = fitScore(results);
  console.log(`run ${run + 1}: ${score.met} of ${score.of} met, ${score.partly} partly · nice-to-haves ${score.bonus.met} of ${score.bonus.of}`);
}
const flipped = fixed.map((item, index) => ({ item, seen: outcomes[index] })).filter(({ seen }) => new Set(seen).size > 1);
console.log(`\n${fixed.length - flipped.length} of ${fixed.length} requirements got the same answer in every run.`);
console.log('changed between runs:');
for (const { item, seen } of flipped) console.log(`  ${item.text.slice(0, 50).padEnd(50)} ${seen.join(', ')}`);
