// The feedback loop: every requirement the fit check could not show, so the
// profile can be improved where ads keep asking.
//
//   pnpm fit:gaps     prints the list and writes fit/logs/gaps.md
//
// It reads fit/logs/gaps.jsonl, which the server appends to on every run. A
// record there holds one requirement as the model worded it, without the ad,
// so this list can be read and shared without anyone's ad in it. The ads are
// saved too, in the daily log beside it.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const LOGS = new URL('./logs/', import.meta.url);
export * from './gap-records.mjs';
import { collectGaps, gapsAsMarkdown } from './gap-records.mjs';

export const adFingerprint = (ad) => createHash('sha1').update(String(ad)).digest('hex').slice(0, 8);

if (import.meta.url === `file://${process.argv[1]}`) {
  const file = new URL('gaps.jsonl', LOGS);
  const records = existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line)) : [];
  const markdown = gapsAsMarkdown(collectGaps(records), new Set(records.map((record) => record.ad)).size);
  writeFileSync(new URL('gaps.md', LOGS), markdown);
  console.log(markdown);
}
