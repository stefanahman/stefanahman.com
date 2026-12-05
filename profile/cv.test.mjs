import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cvSkills, cvToProfile, formsText, ganttRows, groupByCompany, monthYear, paragraphText, periodText, yearRange, yearSpan, CV_LEVELS } from './cv.mjs';

const read = (name) => JSON.parse(readFileSync(new URL(name, import.meta.url), 'utf8'));
const cv = read('./cv.json');
const statements = read('./statements.json');

test('dates read as month and year, and an open period as present', () => {
  assert.equal(monthYear('2025-09'), 'September 2025');
  assert.equal(periodText({ from: '2025-03', to: '2025-08' }), 'March 2025 – August 2025');
  assert.equal(periodText({ from: '2025-09', to: null }), 'September 2025 – Ongoing');
  assert.throws(() => monthYear('2025-13'));
});

test('a timeline step shows the years it spans', () => {
  assert.equal(yearRange([{ from: '2025-09', to: null }, { from: '2025-03', to: '2025-08' }]), '2025 – now');
  assert.equal(yearRange([{ from: '2024-08', to: '2025-04' }]), '2024 – 2025');
  assert.equal(yearRange([{ from: '2022-01', to: '2022-06' }]), '2022');
  assert.deepEqual(yearSpan([{ from: '2025-09', to: null }, { from: '2025-03', to: '2025-08' }]), { from: 2025, to: null });
});

test("ApoEx's two roles share one step, and ApoEx System AB keeps its own", () => {
  const steps = groupByCompany(cv.experience);
  const apoex = steps.find((step) => step.company === 'ApoEx');
  assert.deepEqual(apoex.jobs.map((job) => job.role), ['Tech Lead', 'Full Stack Developer']);
  assert.equal(yearRange(apoex.periods), '2014 – 2022');
  assert.equal(steps.filter((step) => step.company.startsWith('ApoEx')).length, 2);
  assert.equal(steps.length, cv.experience.length - 1);
});

test('the Gantt has one row per company, newest start first, on one axis', () => {
  const { rows, years, now } = ganttRows(cv.experience, new Date(2026, 11, 4));
  assert.deepEqual(rows.slice(0, 3).map((row) => row.company), ['Voyage Intérieur', 'Bardo', 'Hemnet']);
  assert.equal(rows.filter((row) => row.company === 'Devbox').length, 1);
  assert.equal(years[0].year, 2014);
  assert.deepEqual(years.filter((y) => y.current).map((y) => [y.year, y.minor]), [[2026, false]]);
  for (const row of rows) {
    assert.ok(row.start >= 0 && row.end <= 100 && row.start < row.end, row.company);
    if (row.ongoing) assert.equal(row.end, now, row.company);
  }
});

test('a change inside a company is a milestone, and consulting is a light stretch', () => {
  const { rows } = ganttRows(cv.experience, new Date(2026, 11, 4));
  const byName = new Map(rows.map((row) => [row.company, row]));
  assert.deepEqual(byName.get('ApoEx').milestones.map((m) => [m.label, m.date]), [['Tech Lead', '2018-09']]);
  assert.equal(byName.get('ApoEx').segments.length, 1);
  assert.deepEqual(byName.get('Bardo').milestones.map((m) => m.label), ['Full time']);
  assert.deepEqual(byName.get('Voyage Intérieur').segments.map((segment) => segment.light), [true]);
  assert.deepEqual(byName.get('Devbox').segments.map((segment) => segment.light), [false]);
});

test('every period has a start, an end or null for ongoing, and ends after it starts', () => {
  const yearMonth = /^\d{4}-(0[1-9]|1[0-2])$/;
  for (const job of cv.experience) {
    assert.ok(job.periods.length > 0, `${job.id} has no period`);
    for (const period of job.periods) {
      assert.match(period.from, yearMonth, `${job.id} from`);
      assert.ok('to' in period, `${job.id}: write "to": null for an ongoing period`);
      if (period.to !== null) {
        assert.match(period.to, yearMonth, `${job.id} to`);
        assert.ok(period.to >= period.from, `${job.id} ends before it starts`);
      }
    }
  }
});

test('a stretch inside a full-time one stays solid, and only a real change is a milestone', () => {
  const job = (periods) => ({ id: 'x', company: 'X', role: 'Engineer', periods, paragraphs: [] });
  const { rows } = ganttRows(
    [job([
      { form: 'Full time', from: '2018-01', to: '2022-12' },
      { form: 'Part time', from: '2019-01', to: '2019-06' },
      { form: 'Full time', from: '2020-01', to: '2020-03' },
    ])],
    new Date(2026, 11, 4),
  );
  assert.equal(rows[0].segments.length, 1);
  assert.equal(rows[0].segments[0].light, false);
  assert.deepEqual(rows[0].milestones.map((m) => [m.label, m.date]), [['Part time', '2019-01']]);
});

test('a gap inside a company splits its bar, each part with rounded ends', () => {
  const job = { id: 'x', company: 'X', role: 'Engineer', paragraphs: [], periods: [
    { form: 'Full time', from: '2014-01', to: '2015-12' },
    { form: 'Contract', from: '2018-01', to: '2019-12' },
  ] };
  const { rows } = ganttRows([job], new Date(2026, 11, 4));
  assert.deepEqual(rows[0].segments.map((s) => [s.first, s.last]), [[true, true], [true, true]]);
  assert.ok(rows[0].segments.every((s) => s.end > s.start));
});

test('a period written without "to" counts as ongoing everywhere', () => {
  assert.equal(periodText({ from: '2025-09' }), 'September 2025 – Ongoing');
  assert.equal(yearRange([{ from: '2025-09' }]), '2025 – now');
  const { rows, now } = ganttRows([{ id: 'x', company: 'X', role: 'R', paragraphs: [], periods: [{ form: 'Full time', from: '2025-09' }] }], new Date(2026, 11, 4));
  assert.equal(rows[0].ongoing, true);
  assert.equal(rows[0].end, now);
});

test('the kinds of employment read oldest first, each once', () => {
  assert.equal(formsText([{ form: 'Full time', from: '2025-09' }, { form: 'Contract', from: '2025-03' }]), 'Contract, then full time');
  assert.equal(formsText([{ form: 'Contract', from: '2024-08' }]), 'Contract');
  assert.equal(formsText([{ form: 'Full time', from: '2014-09' }, { form: 'Full time', from: '2018-09' }]), 'Full time');
});

test('the CV shows a skill only at Intermediate or higher, or when it has no rating', () => {
  const shown = cvSkills(cv, statements).flatMap((group) => group.items);
  assert.equal(shown.includes('Rust'), false);
  assert.equal(shown.includes('NestJS'), false);
  assert.ok(shown.includes('TypeScript'));
  assert.ok(shown.includes('Prisma'));
  const levels = new Map(statements.skills.map((skill) => [skill.id, skill.level]));
  for (const group of cv.skills) {
    for (const item of group.items) {
      if (item.rating === null || !shown.includes(item.name)) continue;
      assert.ok(CV_LEVELS.includes(levels.get(item.rating)), item.name);
    }
  }
});

test('a rating id that does not exist is an error, not a hidden skill', () => {
  const broken = { ...cv, skills: [{ category: 'X', items: [{ name: 'Typo', rating: 's-does-not-exist' }] }] };
  assert.throws(() => cvSkills(broken, statements), /unknown rating/);
});

test('every CV paragraph becomes a line with its own id, and free time is not evidence', () => {
  const { lines } = cvToProfile(cv, statements);
  const ids = lines.map((line) => line.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const job of cv.experience) {
    for (const chunk of job.paragraphs.flat()) assert.equal(ids.includes(chunk.id), chunk.evidence !== false, chunk.id);
  }
  assert.equal(ids.includes('free-time'), false);
  assert.ok(ids.includes('summary-location'));
  assert.ok(ids.includes('skills-ai'));
  assert.ok(ids.includes('lang-swedish'));
});

test('a job paragraph names its company, so a quote stands on its own', () => {
  const { lines } = cvToProfile(cv, statements);
  const byId = new Map(lines.map((line) => [line.id, line.text]));
  assert.match(byId.get('bardo-pipeline'), /^At Bardo: I work on the event-driven pipeline/);
  assert.equal(byId.get('bardo-role'), 'Software Engineer at Bardo, Stockholm, Sweden, hybrid: full time since September 2025, contract from March 2025 to August 2025.');
  assert.equal(byId.get('career-break-role'), 'Career break from January 2022 to June 2022, travelling.');
  assert.equal(byId.has('career-break-text'), false);
  assert.equal(byId.get('lang-swedish'), 'Swedish: native.');
});

test('only a line that starts with its company goes without the prefix', () => {
  const job = (text) => ({ id: 'x', company: 'ApoEx', role: 'Developer', workplace: 'Remote', periods: [{ form: 'Full time', from: '2014-09', to: '2022-01' }], paragraphs: [[{ id: 'x-text', text }]] });
  const line = (text) => cvToProfile({ ...cv, experience: [job(text)] }, statements).lines.find((l) => l.id === 'x-text').text;
  assert.equal(line('ApoEx makes pharmacy systems.'), 'ApoEx makes pharmacy systems.');
  assert.equal(line('I left for ApoEx System AB.'), 'At ApoEx: I left for ApoEx System AB.');
});

test('a career break line that is evidence says it was the break', () => {
  const pause = { id: 'b', kind: 'break', company: 'Travelling', periods: [{ form: 'Full time', from: '2022-01', to: '2022-06' }], paragraphs: [[{ id: 'b-text', text: 'I learned to sail.' }]] };
  const byId = new Map(cvToProfile({ ...cv, experience: [pause] }, statements).lines.map((l) => [l.id, l.text]));
  assert.equal(byId.get('b-role'), 'Career break from January 2022 to June 2022, travelling.');
  assert.equal(byId.get('b-text'), 'During the career break: I learned to sail.');
});

test('the page text of a paragraph is its chunks joined', () => {
  assert.equal(paragraphText([{ id: 'a', text: 'One.' }, { id: 'b', text: 'Two.' }]), 'One. Two.');
});

test('the ids the fit check has always cited still exist', () => {
  const ids = new Set(cvToProfile(cv, statements).lines.map((line) => line.id));
  for (const id of ['summary-years', 'summary-llm', 'bardo-pipeline', 'bardo-llm', 'bardo-tools', 'bardo-stack', 'vi-onboarding', 'apoex-migration', 'savant-backend', 'skills-ai', 'kth']) assert.ok(ids.has(id), id);
});

test('the public CV holds no email address or phone number', () => {
  // Links may hold long numbers (a LinkedIn company id), so they are left out.
  const text = JSON.stringify(cv).replace(/https?:\/\/[^"\s]+/g, '');
  assert.doesNotMatch(text, /[\w.+-]+@[\w-]+\.[a-z]{2,}/i, 'an email address');
  assert.doesNotMatch(text, /\+?\d[\d\s()-]{7,}\d/, 'a phone number');
  assert.doesNotMatch(text, /mailto:|tel:/);
});

test('the privacy guard catches what it is for', () => {
  const leaks = (value) => /[\w.+-]+@[\w-]+\.[a-z]{2,}/i.test(value) || /\+?\d[\d\s()-]{7,}\d/.test(value);
  for (const leak of ['me@stefanahman.com', '070-123 45 67', '+46 70 123 45 67']) assert.ok(leaks(leak), leak);
  for (const fine of ['2025-09', 'September 2025 – Ongoing', 'Next.js · React']) assert.equal(leaks(fine), false, fine);
});
