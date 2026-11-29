// The parts of the fit check that are plain code: no model is called here,
// so every rule in this file is covered by `pnpm test`.
import { readFileSync } from 'node:fs';

export const VERDICTS = ['met', 'partly', 'not_met'];

export function loadProfile(path = new URL('../profile/profile.json', import.meta.url)) {
  const profile = JSON.parse(readFileSync(path, 'utf8'));
  return { ...profile, byId: new Map(profile.lines.map((line) => [line.id, line])) };
}

// What the model sees: one profile line per row, id first.
export function profileAsText(profile) {
  return profile.lines.map((line) => `[${line.id}] ${line.text}`).join('\n');
}

/**
 * Rule 1 of the design, "evidence or silence": a requirement counts as met or
 * partly met only when the answer points at profile lines that exist. Anything
 * else becomes not_met, and the reason is kept so a run can report it.
 */
export function settle(answer, profile) {
  const problems = [];
  let verdict = answer?.verdict;
  if (!VERDICTS.includes(verdict)) {
    problems.push(`unknown verdict: ${JSON.stringify(verdict)}`);
    verdict = 'not_met';
  }

  // The model sees ids as `[id]` and often copies the brackets back.
  const given = (Array.isArray(answer?.evidence) ? answer.evidence : [])
    .map((id) => String(id).trim().replace(/^\[(.*)\]$/, '$1'));
  const evidence = given.filter((id) => profile.byId.has(id));
  const invented = given.filter((id) => !profile.byId.has(id));
  if (invented.length > 0) problems.push(`evidence not in the profile: ${invented.join(', ')}`);

  if (verdict !== 'not_met' && evidence.length === 0) {
    problems.push(`"${verdict}" without evidence`);
    verdict = 'not_met';
  }

  return {
    verdict,
    evidence: verdict === 'not_met' ? [] : evidence,
    quotes: verdict === 'not_met' ? [] : evidence.map((id) => profile.byId.get(id).text),
    problems,
  };
}

// The score is counted here, never written by the model.
export function score(results) {
  const count = (verdict) => results.filter((result) => result.verdict === verdict).length;
  return { met: count('met'), partly: count('partly'), not_met: count('not_met'), of: results.length };
}

// How often the fit check reached the verdict Stefan wrote down for the case.
export function agreement(results, expected) {
  const rows = expected.map((want, index) => ({
    id: want.id,
    expected: want.verdict,
    got: results[index]?.verdict ?? 'missing',
    agrees: results[index]?.verdict === want.verdict,
  }));
  return { rows, agreed: rows.filter((row) => row.agrees).length, of: rows.length };
}

export function validateCase(testCase) {
  const problems = [];
  if (!testCase.name) problems.push('no name');
  if (!Array.isArray(testCase.requirements) || testCase.requirements.length === 0) {
    problems.push('no requirements');
    return problems;
  }
  const seen = new Set();
  for (const requirement of testCase.requirements) {
    if (!requirement.id || seen.has(requirement.id)) problems.push(`missing or repeated id: ${requirement.id}`);
    seen.add(requirement.id);
    if (!requirement.text) problems.push(`${requirement.id}: no text`);
    if (!VERDICTS.includes(requirement.verdict)) problems.push(`${requirement.id}: verdict must be one of ${VERDICTS.join(', ')}`);
  }
  return problems;
}
