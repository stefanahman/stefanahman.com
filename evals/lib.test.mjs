import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { loadProfile, settle, score, agreement, validateCase, profileAsText } from './lib.mjs';

const profile = loadProfile();

test('every profile line has a unique id and text', () => {
  assert.equal(profile.byId.size, profile.lines.length);
  for (const line of profile.lines) {
    assert.match(line.id, /^[a-z0-9-]+$/);
    assert.ok(line.text.trim().length > 0, line.id);
  }
});

test('the model sees every line with its id', () => {
  const text = profileAsText(profile);
  for (const line of profile.lines) assert.ok(text.includes(`[${line.id}] ${line.text}`));
});

test('met with real evidence stays met and carries the quoted lines', () => {
  const result = settle({ verdict: 'met', evidence: ['lang-swedish'] }, profile);
  assert.equal(result.verdict, 'met');
  assert.deepEqual(result.quotes, ['Swedish: native.']);
  assert.deepEqual(result.problems, []);
});

test('an id copied with its brackets still counts', () => {
  const result = settle({ verdict: 'met', evidence: ['[lang-swedish]'] }, profile);
  assert.equal(result.verdict, 'met');
  assert.deepEqual(result.evidence, ['lang-swedish']);
});

test('met without evidence becomes not_met', () => {
  const result = settle({ verdict: 'met', evidence: [] }, profile);
  assert.equal(result.verdict, 'not_met');
  assert.match(result.problems[0], /without evidence/);
});

test('evidence that is not in the profile does not count', () => {
  const result = settle({ verdict: 'met', evidence: ['kubernetes-expert'] }, profile);
  assert.equal(result.verdict, 'not_met');
  assert.equal(result.problems.length, 2);
});

test('invented ids are dropped but real ones still count', () => {
  const result = settle({ verdict: 'partly', evidence: ['made-up', 'lang-english'] }, profile);
  assert.equal(result.verdict, 'partly');
  assert.deepEqual(result.evidence, ['lang-english']);
  assert.equal(result.problems.length, 1);
});

test('an unknown verdict or a broken answer becomes not_met', () => {
  assert.equal(settle({ verdict: 'perfect fit', evidence: ['lang-english'] }, profile).verdict, 'not_met');
  assert.equal(settle(undefined, profile).verdict, 'not_met');
});

test('not_met never carries quotes', () => {
  const result = settle({ verdict: 'not_met', evidence: ['lang-english'] }, profile);
  assert.deepEqual(result.quotes, []);
});

test('the score is counted from the results', () => {
  const results = [{ verdict: 'met' }, { verdict: 'met' }, { verdict: 'partly' }, { verdict: 'not_met' }];
  assert.deepEqual(score(results), { met: 2, partly: 1, not_met: 1, of: 4 });
});

test('agreement compares verdicts in order', () => {
  const expected = [{ id: 'a', verdict: 'met' }, { id: 'b', verdict: 'not_met' }, { id: 'c', verdict: 'met' }];
  const got = agreement([{ verdict: 'met' }, { verdict: 'met' }], expected);
  assert.equal(got.agreed, 1);
  assert.equal(got.of, 3);
  assert.equal(got.rows[2].got, 'missing');
});

test('every committed case is well formed', () => {
  const dir = new URL('./cases/', import.meta.url);
  const files = readdirSync(dir).filter((name) => name.endsWith('.json'));
  assert.ok(files.length > 0);
  for (const name of files) {
    const testCase = JSON.parse(readFileSync(new URL(name, dir), 'utf8'));
    assert.deepEqual(validateCase(testCase), [], name);
  }
});
