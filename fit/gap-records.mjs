// The gaps as plain code: no files, no Node APIs, so the Worker can use it.
const GAP_OUTCOMES = ['not_met', 'partly', 'not_stated'];

// What one run adds to the gaps log. `adId` is a short fingerprint of the ad,
// so two runs of one ad can be told apart from two ads without the ad itself.
export function gapRecords(result, at, adId) {
  return (result.results ?? [])
    .filter((item) => GAP_OUTCOMES.includes(item.outcome))
    .map((item) => ({ at, ad: adId, outcome: item.outcome, text: item.text, kind: item.kind, bonus: item.bonus === true, note: item.note ?? '' }));
}

// "Experience with AWS serverless (Lambda, SQS)" and "AWS serverless" are one gap.
export function gapKey(text) {
  return String(text)
    .toLowerCase()
    .replace(/\(.*?\)/g, ' ')
    .replace(/^(bonus:|experience (with|of|in|as)|knowledge of|familiarity with|proficiency in|ability to|strong|solid|good)\s+/g, '')
    .replace(/[^a-z0-9åäö+#. ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function collectGaps(records) {
  const gaps = new Map();
  for (const record of records) {
    if (!GAP_OUTCOMES.includes(record.outcome)) continue;
    const key = `${record.outcome}|${gapKey(record.text)}`;
    const gap = gaps.get(key) ?? { outcome: record.outcome, text: record.text, kind: record.kind, ads: new Set(), bonusAds: new Set(), notes: new Set(), lastSeen: '' };
    gap.ads.add(record.ad);
    if (record.bonus) gap.bonusAds.add(record.ad);
    if (record.note) gap.notes.add(record.note);
    if ((record.at ?? '') > gap.lastSeen) gap.lastSeen = record.at ?? '';
    gaps.set(key, gap);
  }
  return [...gaps.values()].sort((a, b) => b.ads.size - a.ads.size || a.text.localeCompare(b.text));
}

export function gapsAsMarkdown(gaps, adCount) {
  const section = (title, hint, outcome) => {
    const rows = gaps.filter((gap) => gap.outcome === outcome);
    if (rows.length === 0) return '';
    const lines = rows.map((gap) => {
      const where = gap.bonusAds.size === gap.ads.size ? 'nice-to-have' : gap.bonusAds.size > 0 ? 'required and nice-to-have' : 'required';
      const note = gap.notes.size > 0 ? ` ${[...gap.notes][0]}` : '';
      return `| ${gap.text} | ${gap.kind} | ${gap.ads.size} | ${where} | ${gap.lastSeen.slice(0, 10)} |${note} |`;
    });
    return `## ${title}\n${hint}\n\n| Asked for | Kind | Ads | As | Last seen | Note |\n| --- | --- | --- | --- | --- | --- |\n${lines.join('\n')}\n\n`;
  };
  return `# Gaps the fit check found\n\nFrom ${adCount} distinct ads. A row is something an ad asked for that the public profile could not show.\n\n`
    + section('Not shown', 'No profile line supports it. If it is true of me, the profile needs a line. If it is not, it is a real gap.', 'not_met')
    + section('Partly shown', 'A line is related but does not cover it. The note says what the model found missing.', 'partly')
    + section('Ways of working with no sentence', 'The profile has no public sentence on it. Candidates for the statement bank.', 'not_stated');
}
