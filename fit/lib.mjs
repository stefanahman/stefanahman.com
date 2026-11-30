// The parts of the fit check that are plain code. No model, no files, no Node
// APIs: this module runs the same in Node and in a Cloudflare Worker, and every
// rule in it is covered by `pnpm test`.
import { settle } from '../evals/rules.mjs';

export const KINDS = ['skill', 'fact', 'language', 'way_of_working', 'condition'];
export const MAX_AD_CHARS = 12000;
export const MAX_REQUIREMENTS = 24;

const JUDGED = ['met', 'partly', 'not_met'];

/**
 * Everything a verdict may rest on, as one list of lines with ids: the CV
 * lines, and Stefan's own public statements. A skill he rated "None" is left
 * out, because "I don't know this" is never evidence for a requirement.
 *
 * `text` is what the model reads, kept short. `display` is what the page
 * shows under a verdict, where a skill's rating is spelled out.
 */
export function loadEvidence(profile, statements) {
  const meaning = new Map(statements.skillLevels.map((level) => [level.label, level.meaning]));
  const lines = [
    ...profile.lines.map((line) => ({ id: line.id, group: 'cv', text: line.text })),
    ...statements.skills
      .filter((skill) => skill.level !== 'None')
      .map((skill) => ({
        id: skill.id,
        group: 'skill',
        text: `${skill.text}. Own rating: ${skill.level}.`,
        display: `${skill.text}. Own rating: ${skill.level} (${meaning.get(skill.level)}).`,
      })),
    ...statements.facts.map((fact) => ({ id: fact.id, group: 'fact', text: `${fact.text}: yes. ${fact.evidence}` })),
    ...statements.languages.map((language) => ({ id: language.id, group: 'language', text: `${language.language}: ${language.level}.` })),
    ...statements.waysOfWorking.best.map((way) => wayLine(way, 'best')),
    ...statements.waysOfWorking.also.map((way) => wayLine(way, 'also')),
  ];
  return {
    lines,
    byId: new Map(lines.map((line) => [line.id, line])),
    // Said once in the prompt, so no skill line has to repeat it.
    levelKey: statements.skillLevels.filter((level) => level.label !== 'None').map((level) => `${level.label}: ${level.meaning}.`).join(' '),
    conditions: statements.conditions,
  };
}

// A way of working in Stefan's own words. When his sentence does not name the
// topic outright, `about` says what it is about, so the model can match an
// ad's requirement to it. The page shows only his sentence.
function wayLine(way, tier) {
  return { id: way.id, group: 'way', tier, text: way.about ? `${way.about}. In his words: ${way.text}` : way.text, display: way.text };
}

// The lines the model reads. Ways of working are only sent when the ad asks about one.
export function evidenceAsText(evidence, { withWays = true } = {}) {
  return evidence.lines
    .filter((line) => withWays || line.group !== 'way')
    .map((line) => `[${line.id}] ${line.text}`)
    .join('\n');
}

// A pasted ad is untrusted text: cut it to a fixed length before anything else.
export function prepareAd(ad) {
  const text = String(ad ?? '').replace(/\u0000/g, '').trim();
  return { text: text.slice(0, MAX_AD_CHARS), cut: text.length > MAX_AD_CHARS };
}

/**
 * What the model returned as requirements, made safe: known kinds only, ids
 * given here, and a fixed upper count. `anyOf` marks alternatives ("a
 * background as X, Y or Z"): items that share a value form one group. A group
 * of one is not a group.
 */
export function cleanRequirements(raw) {
  const list = (Array.isArray(raw) ? raw : [])
    .filter((item) => typeof item?.text === 'string' && item.text.trim().length > 0)
    .slice(0, MAX_REQUIREMENTS)
    .map((item, index) => {
      const bonus = item.bonus === true || /^bonus:/i.test(item.text.trim());
      return {
        id: `r${index + 1}`,
        text: item.text.trim().replace(/^bonus:\s*/i, '').slice(0, 300),
        kind: KINDS.includes(item.kind) ? item.kind : 'skill',
        // A nice-to-have: reported, and kept out of the main score.
        bonus,
        // A list of nice-to-haves is not a set of alternatives.
        anyOf: !bonus && typeof item.anyOf === 'string' && /^[a-z0-9]{1,8}$/i.test(item.anyOf) ? item.anyOf.toLowerCase() : null,
      };
    });

  const size = new Map();
  for (const item of list) if (item.anyOf) size.set(item.anyOf, (size.get(item.anyOf) ?? 0) + 1);
  return list.map((item) => ({ ...item, anyOf: item.anyOf && size.get(item.anyOf) > 1 ? item.anyOf : null }));
}

/**
 * Turns the model's answer for one requirement into what the page shows.
 * - A condition is never judged: the answer is "let's talk".
 * - A way of working is never scored: it is quoted in Stefan's words, or
 *   reported as not stated.
 * - Everything else follows "evidence or silence", and a way-of-working
 *   sentence can't stand in as evidence for a skill.
 */
export function settleRequirement(requirement, answer, evidence) {
  if (requirement.kind === 'condition') {
    return { ...requirement, outcome: 'lets_talk', quotes: [], evidence: [], problems: [] };
  }

  const scope = { byId: new Map([...evidence.byId].filter(([, line]) => (requirement.kind === 'way_of_working') === (line.group === 'way'))) };
  const shown = (ids) => ids.map((id) => scope.byId.get(id)).map((line) => line.display ?? line.text);

  if (requirement.kind === 'way_of_working') {
    const given = (Array.isArray(answer?.evidence) ? answer.evidence : []).map((id) => String(id).trim().replace(/^\[(.*)\]$/, '$1'));
    const line = given.map((id) => scope.byId.get(id)).find(Boolean);
    return line
      ? { ...requirement, outcome: 'in_his_words', tier: line.tier, quotes: [line.display ?? line.text], evidence: [line.id], problems: [] }
      : { ...requirement, outcome: 'not_stated', quotes: [], evidence: [], problems: [] };
  }

  const settled = settle(answer, scope);
  return { ...requirement, outcome: settled.verdict, quotes: shown(settled.evidence), evidence: settled.evidence, problems: settled.problems };
}

// An "any one of" group is as good as its best member.
export function groupOutcome(members) {
  return JUDGED.find((outcome) => members.some((member) => member.outcome === outcome)) ?? null;
}

/**
 * Counted in code, and only over what can be judged: skills, facts and
 * languages. A group of alternatives counts once, with its best outcome.
 * Nice-to-haves are counted apart, so they can neither lift nor lower the
 * score for what the ad requires.
 */
export function fitScore(results) {
  const required = count(results.filter((result) => !result.bonus));
  const bonus = count(results.filter((result) => result.bonus));
  return { ...required, bonus: { met: bonus.met, partly: bonus.partly, of: bonus.of } };
}

function count(results) {
  const judged = results.filter((result) => JUDGED.includes(result.outcome));
  const groups = new Map();
  const units = [];
  for (const result of judged) {
    if (!result.anyOf) units.push(result.outcome);
    else groups.set(result.anyOf, [...(groups.get(result.anyOf) ?? []), result]);
  }
  for (const members of groups.values()) units.push(groupOutcome(members));

  const tally = (outcome) => units.filter((unit) => unit === outcome).length;
  return { met: tally('met'), partly: tally('partly'), not_met: tally('not_met'), of: units.length };
}

/**
 * Keeps count of the tokens sent to each model in the last minute, so the
 * server can say "try again in N seconds" itself and the provider never has
 * to answer 429. `limit` is the provider's tokens per minute for one model.
 */
export function createBudget({ limit = 8000, windowMs = 60000, now = () => Date.now() } = {}) {
  const spent = new Map();
  const recent = (model) => {
    const kept = (spent.get(model) ?? []).filter((entry) => now() - entry.at < windowMs);
    spent.set(model, kept);
    return kept;
  };
  return {
    spend(model, tokens) {
      recent(model).push({ at: now(), tokens });
    },
    used(model) {
      return recent(model).reduce((total, entry) => total + entry.tokens, 0);
    },
    // Seconds until `tokens` more would fit for this model. 0 means now.
    waitFor(model, tokens) {
      const entries = recent(model);
      let total = entries.reduce((sum, entry) => sum + entry.tokens, 0);
      if (total + tokens <= limit) return 0;
      for (const entry of entries) {
        total -= entry.tokens;
        if (total + tokens <= limit) return Math.max(1, Math.ceil((entry.at + windowMs - now()) / 1000));
      }
      return Math.ceil(windowMs / 1000);
    },
  };
}
