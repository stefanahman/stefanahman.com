// The Worker with everything outside it faked: the rate limiters, the KV
// store and the model provider. No network and no Cloudflare account.
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import worker, { KEEP_DAYS, DAILY_CHECKS } from './index.mjs';

const AD = 'We are hiring a Ruby developer who cares about quality. Experience with payment systems is required.';
const realFetch = globalThis.fetch;
let providerCalls;

function fakeProvider(replies) {
  providerCalls = [];
  globalThis.fetch = async (url, init) => {
    providerCalls.push({ url, body: JSON.parse(init.body), auth: init.headers.Authorization });
    const reply = replies[providerCalls.length - 1];
    if (reply.status) return new Response('{"error":"rate limited"}', { status: reply.status });
    return Response.json({ choices: [{ message: { content: JSON.stringify(reply) } }], usage: { prompt_tokens: 100, completion_tokens: 50 } });
  };
}

function fakeEnv({ visitorOk = true, everyoneOk = true, usedToday } = {}) {
  const store = new Map();
  const puts = [];
  if (usedToday !== undefined) store.set(`count:${new Date().toISOString().slice(0, 10)}`, String(usedToday));
  return {
    store,
    puts,
    limited: [],
    GROQ_API_KEY: 'test-key',
    MODEL_BASE_URL: 'https://provider.test/v1',
    CHECK_MODEL: 'check-model',
    EXTRACT_MODEL: 'extract-model',
    PER_VISITOR: { limit: async ({ key }) => ({ success: visitorOk, key }) },
    EVERYONE: { limit: async () => ({ success: everyoneOk }) },
    FIT_LOG: {
      get: async (key) => store.get(key) ?? null,
      put: async (key, value, options = {}) => { store.set(key, value); puts.push({ key, value, options }); },
    },
  };
}

async function call(env, { method = 'POST', path = '/api/fit', body = JSON.stringify({ ad: AD }) } = {}) {
  const pending = [];
  const request = new Request(`https://stefanahman.com${path}`, { method, body: method === 'POST' ? body : undefined, headers: { 'CF-Connecting-IP': '203.0.113.7' } });
  const response = await worker.fetch(request, env, { waitUntil: (promise) => pending.push(promise) });
  await Promise.all(pending);
  return { status: response.status, data: await response.json(), headers: response.headers };
}

const goodReplies = [
  { requirements: [{ text: 'Ruby', kind: 'skill', bonus: false, anyOf: null }, { text: 'Payment systems', kind: 'skill', bonus: false, anyOf: null }, { text: 'Cares about quality', kind: 'way_of_working', bonus: false, anyOf: null }] },
  { results: [{ id: 'r1', verdict: 'met', evidence: ['s-ruby'], note: '' }, { id: 'r2', verdict: 'not_met', evidence: [], note: '' }, { id: 'r3', verdict: 'stated', evidence: ['w-quality'], note: '' }] },
];

beforeEach(() => fakeProvider(goodReplies));
afterEach(() => { globalThis.fetch = realFetch; });

test('a fit check answers, and the page gets no debug data', async () => {
  const env = fakeEnv();
  const { status, data } = await call(env);
  assert.equal(status, 200);
  assert.deepEqual(data.results.map((item) => item.outcome), ['met', 'not_met', 'in_his_words']);
  assert.equal(data.score.met, 1);
  assert.equal(data.debug, undefined);
  assert.equal(providerCalls.length, 2);
  assert.equal(providerCalls[0].url, 'https://provider.test/v1/chat/completions');
  assert.deepEqual(providerCalls.map((item) => item.body.model), ['extract-model', 'check-model']);
  assert.equal(providerCalls[0].auth, 'Bearer test-key');
});

test('the ad and result are saved for 90 days, the gaps without the ad, and never the visitor address', async () => {
  const env = fakeEnv();
  await call(env);
  const run = env.puts.find((put) => put.key.startsWith('run:'));
  const gaps = env.puts.find((put) => put.key.startsWith('gaps:'));
  const count = env.puts.find((put) => put.key.startsWith('count:'));
  assert.equal(run.options.expirationTtl, KEEP_DAYS * 24 * 60 * 60);
  assert.match(run.value, /Ruby developer who cares about quality/);
  assert.equal(gaps.options.expirationTtl, undefined);
  assert.deepEqual(JSON.parse(gaps.value).map((gap) => [gap.outcome, gap.text]), [['not_met', 'Payment systems']]);
  assert.doesNotMatch(gaps.value, /We are hiring/);
  assert.equal(count.value, '1');
  assert.doesNotMatch(JSON.stringify(env.puts), /203\.0\.113\.7/);
});

test('a visitor over the limit is turned away before any model call', async () => {
  const { status, data, headers } = await call(fakeEnv({ visitorOk: false }));
  assert.equal(status, 429);
  assert.match(data.error, /several checks in a row/);
  assert.equal(headers.get('Retry-After'), '60');
  assert.equal(providerCalls.length, 0);
});

test('the shared minute budget turns a request away before any model call', async () => {
  const { status, data } = await call(fakeEnv({ everyoneOk: false }));
  assert.equal(status, 429);
  assert.match(data.error, /quota for this minute/);
  assert.equal(providerCalls.length, 0);
});

test("the day's quota turns a request away before any model call", async () => {
  const { status, data } = await call(fakeEnv({ usedToday: DAILY_CHECKS }));
  assert.equal(status, 429);
  assert.match(data.error, /Today's free quota/);
  assert.equal(providerCalls.length, 0);
});

test('a 429 from the provider becomes "try again", without waiting and without saving', async () => {
  fakeProvider([{ status: 429 }]);
  const env = fakeEnv();
  const { status, data } = await call(env);
  assert.equal(status, 429);
  assert.match(data.error, /Try again in a minute/);
  assert.equal(providerCalls.length, 1);
  assert.equal(env.puts.length, 0);
});

test('bad requests are refused before the limits are spent', async () => {
  const env = fakeEnv();
  assert.equal((await call(env, { method: 'GET' })).status, 405);
  assert.equal((await call(env, { path: '/api/other' })).status, 404);
  assert.equal((await call(env, { body: 'not json' })).status, 400);
  assert.equal((await call(env, { body: JSON.stringify({ ad: 'hi' }) })).status, 400);
  assert.equal((await call(env, { body: JSON.stringify({ ad: 'x'.repeat(60000) }) })).status, 413);
  assert.equal(providerCalls.length, 0);
  assert.equal(env.puts.length, 0);
});
