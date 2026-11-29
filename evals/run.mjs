// Runs the fit check on every case and reports agreement with the verdicts
// written in the case, plus what the run cost in tokens.
//
//   pnpm eval               one requirement at a time
//   pnpm eval --parallel    all requirements of a case at once, to test rate limits
//   pnpm eval --batch       one call per case: the profile is sent once
//   pnpm eval rocket        only cases whose file name contains "rocket"
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { loadProfile, score, agreement, validateCase } from './lib.mjs';
import { createClient, checkRequirement, checkAll } from './fit-check.mjs';

const args = process.argv.slice(2);
const parallel = args.includes('--parallel');
const batch = args.includes('--batch');
const filter = args.find((arg) => !arg.startsWith('--'));

function loadCases() {
  const cases = [];
  for (const dir of ['./cases/', './cases/private/']) {
    const url = new URL(dir, import.meta.url);
    if (!existsSync(url)) continue;
    for (const name of readdirSync(url).filter((file) => file.endsWith('.json')).sort()) {
      if (filter && !name.includes(filter)) continue;
      const testCase = JSON.parse(readFileSync(new URL(name, url), 'utf8'));
      const problems = validateCase(testCase);
      if (problems.length > 0) throw new Error(`${dir}${name}: ${problems.join('; ')}`);
      cases.push({ file: `${dir}${name}`, ...testCase });
    }
  }
  return cases;
}

const profile = loadProfile();
const client = createClient();
const cases = loadCases();
if (cases.length === 0) throw new Error('no cases found');

console.log(`model ${client.model} · ${profile.lines.length} profile lines · ${batch ? 'one call per case' : parallel ? 'parallel' : 'one at a time'}\n`);

let totalAgreed = 0;
let totalOf = 0;

for (const testCase of cases) {
  const started = Date.now();
  const check = (requirement) => checkRequirement(requirement, profile, client);
  const results = [];
  if (batch) {
    results.push(...(await checkAll(testCase.requirements, profile, client)));
  } else if (parallel) {
    results.push(...(await Promise.all(testCase.requirements.map(check))));
  } else {
    for (const requirement of testCase.requirements) results.push(await check(requirement));
  }
  const seconds = (Date.now() - started) / 1000;

  const compared = agreement(results, testCase.requirements);
  const counted = score(results);
  totalAgreed += compared.agreed;
  totalOf += compared.of;

  console.log(`## ${testCase.name}  (${testCase.file})`);
  for (const [index, row] of compared.rows.entries()) {
    const result = results[index];
    const mark = row.agrees ? 'ok  ' : 'DIFF';
    console.log(`${mark} ${row.id.padEnd(14)} expected ${row.expected.padEnd(8)} got ${row.got.padEnd(8)} ${result.evidence.join(', ')}`);
    if (!row.agrees && result.note) console.log(`     note: ${result.note}`);
    for (const problem of result.problems) console.log(`     rule: ${problem}`);
  }

  const sum = (key) => results.reduce((total, result) => total + (result.usage[key] ?? 0), 0);
  const input = sum('prompt_tokens');
  const output = sum('completion_tokens');
  const cached = results.reduce((total, result) => total + (result.usage.prompt_tokens_details?.cached_tokens ?? 0), 0);
  const retries = results.reduce((total, result) => total + result.retries, 0);
  console.log(`\nfit: ${counted.met} met, ${counted.partly} partly, ${counted.not_met} not met, of ${counted.of}`);
  console.log(`agreement: ${compared.agreed} of ${compared.of}`);
  console.log(`tokens: ${input} in + ${output} out = ${input + output}, about ${Math.round((input + output) / results.length)} per requirement`);
  console.log(`cached: ${cached} of ${input} input tokens came from the provider's prompt cache`);
  console.log(`time: ${seconds.toFixed(1)} s, ${retries} retries after a rate limit\n`);
}

console.log(`total agreement: ${totalAgreed} of ${totalOf}`);
