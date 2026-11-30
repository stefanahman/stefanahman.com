// A local prototype: serves the page and runs the fit check. It listens on
// this machine only and is not part of the public site.
//
//   pnpm fit     then open http://localhost:8787
//
// Every run is printed here step by step, and appended in full to
// fit/logs/<date>.jsonl, which git ignores because it holds the pasted ads.
import { createServer } from 'node:http';
import { appendFileSync, mkdirSync, readFileSync } from 'node:fs';
import { createClient } from '../evals/fit-check.mjs';
import { createBudget, MAX_AD_CHARS } from './lib.mjs';
import { loadEvidenceFromDisk } from './load.mjs';
import { runFit } from './fit.mjs';
import { gapRecords, adFingerprint } from './gaps.mjs';

const PORT = Number(process.env.FIT_PORT ?? 8787);
const client = createClient();
// The provider counts rate limits per model, so reading the ad with a second
// model keeps that step off the checking model's budget.
const extractClient = createClient({ model: process.env.EXTRACT_MODEL ?? 'openai/gpt-oss-20b' });
const evidence = loadEvidenceFromDisk();
const LOGS = new URL('./logs/', import.meta.url);
mkdirSync(LOGS, { recursive: true });
let busy = false;

// The provider allows a fixed number of tokens a minute per model. The server
// keeps its own count and turns a visitor away for a few seconds before it
// would send a request the provider must refuse.
const budget = createBudget({ limit: Number(process.env.TOKENS_PER_MINUTE ?? 8000) });
// What one step costs, learned from the largest run seen so far.
const cost = { extract: 2500, check: 4500 };

const send = (response, status, body, type = 'application/json; charset=utf-8') => {
  response.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  response.end(typeof body === 'string' ? body : JSON.stringify(body));
};

async function readBody(request) {
  let size = 0;
  const chunks = [];
  for await (const chunk of request) {
    size += chunk.length;
    if (size > MAX_AD_CHARS * 4 + 1000) throw new Error('too large');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

function log(result) {
  const now = new Date();
  const { debug = {}, ...shown } = result;
  for (const info of debug.steps ?? []) {
    const waited = info.waitedSeconds > 0 ? ` · WAITED ${info.waitedSeconds} s for the rate limit (${info.retries} retries)` : '';
    console.log(`  ${info.step.padEnd(8)} ${info.model.padEnd(22)} ${String(info.seconds).padStart(5)} s · ${info.inputTokens} in (${info.cachedTokens} cached) + ${info.outputTokens} out${waited}`);
  }
  if (shown.error) console.log(`  error: ${shown.error}`);
  else {
    const kinds = shown.results.reduce((count, item) => ({ ...count, [item.kind]: (count[item.kind] ?? 0) + 1 }), {});
    const broken = shown.results.flatMap((item) => item.problems.map((problem) => `${item.id}: ${problem}`));
    console.log(`  ${shown.results.length} requirements ${JSON.stringify(kinds)} · score ${shown.score.met}/${shown.score.of} · ${shown.run.seconds} s total`);
    for (const line of broken) console.log(`  rule stopped the model: ${line}`);
  }
  for (const info of debug.steps ?? []) {
    const tokens = info.inputTokens + info.outputTokens;
    budget.spend(info.model, tokens);
    cost[info.step] = Math.max(cost[info.step] ?? 0, tokens);
  }
  appendFileSync(new URL(`${now.toISOString().slice(0, 10)}.jsonl`, LOGS), `${JSON.stringify({ at: now.toISOString(), ...shown, debug })}\n`);
  // The feedback loop: what the profile could not show, without the ad.
  const gaps = gapRecords(shown, now.toISOString(), adFingerprint(debug.ad ?? ''));
  if (gaps.length > 0) appendFileSync(new URL('gaps.jsonl', LOGS), gaps.map((gap) => JSON.stringify(gap)).join('\n') + '\n');
}

const server = createServer(async (request, response) => {
  try {
    if (request.method === 'GET' && request.url === '/') {
      // Read on every request, so the page can be edited without a restart.
      return send(response, 200, readFileSync(new URL('./page.html', import.meta.url), 'utf8'), 'text/html; charset=utf-8');
    }

    if (request.method === 'POST' && request.url === '/api/fit') {
      if (busy) return send(response, 429, { error: 'A fit check is already running. Try again in a moment.' });
      const wait = Math.max(budget.waitFor(extractClient.model, cost.extract), budget.waitFor(client.model, cost.check));
      if (wait > 0) {
        console.log(`\nturned away: the minute's token budget is used, room again in ${wait} s`);
        return send(response, 429, { error: `The free quota for this minute is used. Try again in ${wait} seconds.`, retryAfter: wait });
      }
      busy = true;
      try {
        const { ad } = JSON.parse(await readBody(request));
        console.log(`\nfit check at ${new Date().toLocaleTimeString()} · ${String(ad ?? '').length} characters`);
        const result = await runFit(ad, { client, extractClient, evidence });
        log(result);
        const { debug, ...shown } = result;
        return send(response, shown.error ? 400 : 200, shown);
      } finally {
        busy = false;
      }
    }

    return send(response, 404, { error: 'Not found.' });
  } catch (error) {
    console.error(error);
    return send(response, 500, { error: 'The fit check failed. The terminal that runs it has the details.' });
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`fit check prototype on http://localhost:${PORT}`);
  console.log(`read the ad: ${extractClient.model} · check: ${client.model} · ${evidence.lines.length} evidence lines · logs in fit/logs/`);
});
