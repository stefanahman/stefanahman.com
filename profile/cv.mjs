// The CV as data: what the /cv page shows, and the lines the fit check reads.
// One source, so the page and the fit check can never disagree. Plain code:
// no files and no Node APIs, so Astro, the Worker and the tests all import it.

// A skill on the CV is shown when Stefan rated it Intermediate or higher, or
// when it has no rating of its own. Novice and lower stay off the CV; the fit
// page still shows them.
export const CV_LEVELS = ['Intermediate', 'Advanced', 'Expert'];

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

// "2025-09" → "September 2025".
export function monthYear(value) {
  const [year, month] = String(value).split('-').map(Number);
  if (!year || !month || month < 1 || month > 12) throw new Error(`not a year-month: ${value}`);
  return `${MONTHS[month - 1]} ${year}`;
}

// "September 2025 – Ongoing", as the page shows it. The en dash is the range
// mark, not a sentence dash.
export function periodText(period) {
  return `${monthYear(period.from)} – ${period.to != null ? monthYear(period.to) : 'Ongoing'}`;
}

// The same period as words, for the fit check: "since September 2025".
function periodWords(period) {
  return period.to != null ? `from ${monthYear(period.from)} to ${monthYear(period.to)}` : `since ${monthYear(period.from)}`;
}

// The years a job spans, for the CV's timeline: "2025 – now", "2024 – 2025",
// or one year when it starts and ends in the same year.
export function yearRange(periods) {
  const span = yearSpan(periods);
  const from = String(span.from);
  const to = span.to === null ? 'now' : String(span.to);
  return from === to ? from : `${from} – ${to}`;
}

// The kinds of employment over a job's periods, oldest first and each once:
// "Contract", or "Contract, then full time".
export function formsText(periods) {
  const forms = [...periods].sort((a, b) => a.from.localeCompare(b.from)).map((period) => period.form);
  return [...new Set(forms)].map((form, i) => (i === 0 ? form : form.toLowerCase())).join(', then ');
}

// The first and last year as numbers; `to` is null while it is ongoing.
export function yearSpan(periods) {
  return {
    from: Math.min(...periods.map((period) => Number(period.from.slice(0, 4)))),
    to: periods.some((period) => period.to == null)
      ? null
      : Math.max(...periods.map((period) => Number(period.to.slice(0, 4)))),
  };
}

// Neighbouring jobs at the same company share one step on the timeline, like
// ApoEx's two roles. Each step carries all its periods.
export function groupByCompany(experience) {
  const steps = [];
  for (const job of experience) {
    const last = steps.at(-1);
    if (last && last.company === job.company) last.jobs.push(job);
    else steps.push({ company: job.company, url: job.url, jobs: [job] });
  }
  return steps.map((step) => ({ ...step, periods: step.jobs.flatMap((job) => job.periods) }));
}

const monthIndex = (yearMonth) => {
  const [year, month] = yearMonth.split('-').map(Number);
  return year * 12 + month - 1;
};

/**
 * The experience as rows on a time axis, for the CV's Gantt chart: one row
 * per company, the newest start first. Positions are percentages along the
 * axis, which runs from January of the first year to January after `now`.
 * An ongoing period ends at `now`. A change inside a row (a second role, or
 * contract to full time) is a milestone. Part time and consultant stretches
 * are light. Every position also comes with its month (year × 12 + month
 * − 1), so the page can lay the chart out again from the visitor's today.
 */
export function ganttRows(experience, now = new Date()) {
  const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const nowAt = now.getFullYear() * 12 + now.getMonth() + (now.getDate() - 1) / daysInMonth;
  const steps = groupByCompany(experience);
  const firstYear = Math.min(...steps.flatMap((step) => step.periods.map((period) => Number(period.from.slice(0, 4)))));
  const axisFrom = firstYear * 12;
  const axisTo = (now.getFullYear() + 1) * 12;
  const at = (month) => Math.round(((month - axisFrom) / (axisTo - axisFrom)) * 100000) / 1000;
  const light = (form) => form === 'Part time' || form === 'Consultant';
  const endOf = (period) => (period.to != null ? monthIndex(period.to) + 1 : nowAt);

  const rows = steps.map((step) => {
    const periods = step.jobs
      .flatMap((job) => job.periods.map((period) => ({ ...period, role: job.role })))
      .sort((a, b) => monthIndex(a.from) - monthIndex(b.from));
    // Cut the row at every start and end. Each piece is light only when
    // everything covering it is part time or consulting; a stretch inside a
    // full-time one stays solid. A gap, when no period covers a piece, ends
    // a bar. Touching pieces of one kind join into one.
    const cuts = [...new Set(periods.flatMap((period) => [monthIndex(period.from), endOf(period)]))].sort((a, b) => a - b);
    const segments = [];
    for (let i = 0; i < cuts.length - 1; i++) {
      const covering = periods.filter((period) => monthIndex(period.from) <= cuts[i] && endOf(period) >= cuts[i + 1]);
      if (covering.length === 0) continue;
      const isLight = covering.every((period) => light(period.form));
      const last = segments.at(-1);
      if (last && last.to === cuts[i] && last.light === isLight) last.to = cuts[i + 1];
      else segments.push({ from: cuts[i], to: cuts[i + 1], light: isLight });
    }
    const from = segments[0].from;
    const to = segments.at(-1).to;
    // A milestone marks a change: a period whose role (or, in a one-role
    // row, whose form) was not already under way the month before.
    const labelOf = (period) => (step.jobs.length > 1 ? period.role : period.form);
    const changes = periods.filter((period) => {
      const month = monthIndex(period.from);
      if (month <= from) return false;
      const before = periods.filter((other) => other !== period && monthIndex(other.from) < month && endOf(other) >= month);
      return !before.some((other) => labelOf(other) === labelOf(period));
    });
    return {
      company: step.company,
      url: step.url,
      jobs: step.jobs,
      periods,
      ongoing: periods.some((period) => period.to == null),
      from,
      toMonth: to,
      start: at(from),
      end: at(to),
      segments: segments.map((segment, i) => ({
        start: at(segment.from),
        end: at(segment.to),
        light: segment.light,
        fromMonth: segment.from,
        toMonth: segment.to,
        open: segment.to === nowAt,
        first: i === 0 || segments[i - 1].to !== segment.from,
        last: i === segments.length - 1 || segments[i + 1].from !== segment.to,
      })),
      milestones: changes.map((period) => ({
        month: monthIndex(period.from),
        at: at(monthIndex(period.from)),
        label: labelOf(period),
        date: period.from,
      })),
      note: step.jobs.map((job) => job.note).filter(Boolean).join(' · '),
    };
  });
  rows.sort((a, b) => b.from - a.from);

  const years = [];
  // A year's label sits in the middle of its column, so it names the whole
  // year, not its first of January. The year we are in is the current one;
  // counting back from it, every third year is labelled when room is short.
  const thisYear = now.getFullYear();
  for (let year = firstYear; year <= thisYear; year++) {
    years.push({ year, at: at(year * 12 + 6), current: year === thisYear, minor: (thisYear - year) % 3 !== 0 });
  }
  return { rows, years, firstYear, now: at(nowAt), yearCount: now.getFullYear() + 1 - firstYear };
}

// A paragraph is a list of chunks, each with its own id: the page joins them
// into one paragraph, and the fit check can point at a single claim.
export const paragraphText = (paragraph) => paragraph.map((chunk) => chunk.text).join(' ');

/**
 * The skill lines for the CV: each category with the items it shows. An item
 * points at a rating in statements.json, or says `"rating": null` when it has
 * none. A rating id that does not exist is an error, so a typo can't silently
 * hide a skill.
 */
export function cvSkills(cv, statements) {
  const levels = new Map(statements.skills.map((skill) => [skill.id, skill.level]));
  return cv.skills
    .map((group) => ({
      category: group.category,
      items: group.items
        .filter((item) => {
          if (item.rating === null) return true;
          if (!levels.has(item.rating)) throw new Error(`cv skill "${item.name}" points at an unknown rating: ${item.rating}`);
          return CV_LEVELS.includes(levels.get(item.rating));
        })
        .map((item) => item.name),
    }))
    .filter((group) => group.items.length > 0);
}

const slug = (text) => text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/**
 * The CV as lines with ids, for the fit check. Each chunk of a paragraph is a
 * line of its own, so a verdict can point at one claim. A chunk marked
 * `"evidence": false` (free time) is on the page but not evidence.
 */
export function cvToProfile(cv, statements) {
  const lines = [];
  const add = (id, text) => lines.push({ id, text });

  for (const chunk of cv.about.flat()) if (chunk.evidence !== false) add(chunk.id, chunk.text);

  for (const job of cv.experience) {
    // A career break is not a job: no place, no work form, no company.
    if (job.kind === 'break') {
      add(`${job.id}-role`, `Career break ${job.periods.map(periodWords).join(', ')}, travelling.`);
      for (const chunk of job.paragraphs.flat()) if (chunk.evidence !== false) add(chunk.id, `During the career break: ${chunk.text}`);
      continue;
    }
    const who = job.role ? `${job.role} at ${job.company}` : job.company;
    const where = [job.location, job.workplace.toLowerCase()].filter(Boolean).join(', ');
    const periods = job.periods.map((period) => `${period.form.toLowerCase()} ${periodWords(period)}`).join(', ');
    add(`${job.id}-role`, `${who}, ${where}: ${periods}.`);
    // A line names its company, so a quote stands on its own. A line that
    // starts with the company's name needs no prefix; a name further in
    // does not count, since it may be about something else.
    const about = (text) => (text.startsWith(job.company) ? text : `At ${job.company}: ${text}`);
    for (const chunk of job.paragraphs.flat()) if (chunk.evidence !== false) add(chunk.id, about(chunk.text));
    if (job.stack?.length) add(`${job.id}-stack`, `Stack at ${job.company}: ${job.stack.join(', ')}.`);
  }

  for (const project of cv.projects) add(project.id, `Side project ${project.name}: ${project.text} Built with ${project.stack.join(', ')}.`);
  for (const group of cvSkills(cv, statements)) add(`skills-${slug(group.category)}`, `${group.category}: ${group.items.join(', ')}.`);
  for (const school of cv.education) add(school.id, `${school.school}, from ${monthYear(school.from)} to ${monthYear(school.to)}: ${school.text}`);
  for (const language of cv.languages) add(language.id, `${language.language}: ${language.level}.`);

  const ids = new Set();
  for (const line of lines) {
    if (ids.has(line.id)) throw new Error(`duplicate cv line id: ${line.id}`);
    ids.add(line.id);
  }
  return { lines };
}
