// The public gateway for the fit check, as a Cloudflare Worker. It holds the
// model provider's key, enforces the limits, and saves what was asked. The
// rules it applies are the same modules the local prototype and the tests use.
import cv from '../../profile/cv.json' with { type: 'json' };
import { cvToProfile } from '../../profile/cv.mjs';
import statements from '../../profile/statements.json' with { type: 'json' };
import { createClient } from '../../evals/fit-check.mjs';
import { loadEvidence, MAX_AD_CHARS } from '../lib.mjs';
import { runFit } from '../fit.mjs';
import { gapRecords } from '../gap-records.mjs';

const evidence = loadEvidence(cvToProfile(cv, statements), statements);

// A pasted ad and its result are kept this long, then Cloudflare deletes them.
export const KEEP_DAYS = 90;
// The provider's free tier allows about 33 fit checks a day on one model.
export const DAILY_CHECKS = 30;

const json = (status, body, headers = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers },
  });

const busy = (error, retryAfter = 60) => json(429, { error, retryAfter }, { 'Retry-After': String(retryAfter) });

// Tells two runs of one ad apart from two ads, in the gaps log, without the ad.
async function fingerprint(text) {
  const digest = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].slice(0, 4).map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

/**
 * What is kept: the ad and the full result for KEEP_DAYS, and the unmet
 * requirements without the ad for good. The visitor's address is used for the
 * rate limit and is never written anywhere.
 */
async function save(env, day, usedToday, shown, debug) {
  const at = new Date().toISOString();
  const id = await fingerprint(debug.ad ?? '');
  const writes = [
    env.FIT_LOG.put(`count:${day}`, String(usedToday + 1), { expirationTtl: 3 * 24 * 60 * 60 }),
    env.FIT_LOG.put(`run:${at}:${id}`, JSON.stringify({ at, ...shown, debug }), { expirationTtl: KEEP_DAYS * 24 * 60 * 60 }),
  ];
  const gaps = gapRecords(shown, at, id);
  if (gaps.length > 0) writes.push(env.FIT_LOG.put(`gaps:${at}:${id}`, JSON.stringify(gaps)));
  await Promise.all(writes);
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname !== '/api/fit') return json(404, { error: 'Not found.' });
    if (request.method !== 'POST') return json(405, { error: 'Send the ad with POST.' }, { Allow: 'POST' });

    const body = await request.text();
    if (body.length > MAX_AD_CHARS * 4 + 1000) return json(413, { error: 'That is too long to be a job ad.' });
    let ad;
    try {
      ad = JSON.parse(body).ad;
    } catch {
      return json(400, { error: 'The request was not valid JSON.' });
    }
    if (typeof ad !== 'string' || ad.trim().length < 40) return json(400, { error: 'That is too short to be a job ad.' });

    // The limits come before any model call, so the provider is not asked for
    // more than it allows and never has to answer 429.
    const visitor = request.headers.get('CF-Connecting-IP') ?? 'unknown';
    if (!(await env.PER_VISITOR.limit({ key: visitor })).success) return busy('You have run several checks in a row. Try again in a minute.');
    if (!(await env.EVERYONE.limit({ key: 'all' })).success) return busy('The free quota for this minute is used. Try again in a minute.');

    const day = new Date().toISOString().slice(0, 10);
    const usedToday = Number((await env.FIT_LOG.get(`count:${day}`)) ?? 0);
    if (usedToday >= DAILY_CHECKS) return busy("Today's free quota is used. Try again tomorrow.", 3600);

    const provider = { apiKey: env.GROQ_API_KEY, baseUrl: env.MODEL_BASE_URL, maxWaits: 0 };
    let result;
    try {
      result = await runFit(ad, {
        client: createClient({ ...provider, model: env.CHECK_MODEL }),
        extractClient: createClient({ ...provider, model: env.EXTRACT_MODEL }),
        evidence,
      });
    } catch (error) {
      if (error.status === 429) return busy('The free quota for this minute is used. Try again in a minute.');
      console.error(error);
      return json(502, { error: 'The fit check failed. Try again in a moment.' });
    }

    const { debug = {}, ...shown } = result;
    ctx.waitUntil(save(env, day, usedToday, shown, debug));
    return json(shown.error ? 400 : 200, shown);
  },
};
