// Search eval: the scores of one golden case and of a set, and the baseline check (scripts/eval-search.mjs).
// A golden case names units (hexagrams, passages), not docs: a query is well served when the docs of the
// right unit come up, whichever of its docs (the hexagram, a line, a note) comes first.

/** The unit of a doc key: a number is the unit; an array gives its first item; else null. 0 is no unit. */
export function unitOf(key) {
  const u = typeof key === 'number' ? key : Array.isArray(key) && typeof key[0] === 'number' ? key[0] : null;
  return u ? u : null;
}

/**
 * The distinct units of the shown results, in the order shown. results: [doc, score, exact] (searchResults);
 * docs: the index docs. tagged: each unit is "book:unit" (the merged Library index), so a unit of the other
 * book keeps its place in the order and never counts as a hit.
 */
export function unitRanking(results, docs, { tagged = false } = {}) {
  const out = [];
  for (const [d] of results) {
    const doc = docs[d];
    // A doc with no unit in its key (a Greek word of Meditations) counts as the first (lowest) unit it links to.
    const u = unitOf(doc.key) ?? (Array.isArray(doc.units) ? doc.units.map(unitOf).find((x) => x != null) ?? null : null);
    if (u == null) continue;
    const id = tagged ? `${doc.book}:${u}` : u;
    if (!out.includes(id)) out.push(id);
  }
  return out;
}

/**
 * Scores of one case. c: { kind, expect, aheadOf? }; units: unitRanking(). Pass book for tagged Library units;
 * shown: how many results showed. expect lists the good answers (best first, for the reader); any of them
 * is a hit. hit@k: a good answer is in the first k units. recall10: share of expect in the first 10.
 * rr: 1 / place of the first good answer anywhere in the list (0 when none shows).
 * A 'none' case passes when nothing shows; it has no retrieval scores. A contrast also records whether its
 * single target showed ahead of its rival, independently of hit@3.
 */
export function scoreCase(c, units, shown, book) {
  if (c.kind === 'none') return { empty: shown === 0 ? 1 : 0, pass: shown === 0 };
  const id = (u) => book ? `${book}:${u}` : u;
  const expect = c.expect.map(id);
  const top = units.slice(0, 10);
  const at = (k) => (units.slice(0, k).some((u) => expect.includes(u)) ? 1 : 0);
  const first = units.findIndex((u) => expect.includes(u));
  const s = {
    hit1: at(1), hit3: at(3), hit10: at(10),
    recall10: expect.filter((u) => top.includes(u)).length / expect.length,
    rr: first < 0 ? 0 : 1 / (first + 1),
  };
  s.pass = s.hit3 === 1;
  if (c.aheadOf !== undefined) {
    const targetRank = first + 1 || null;
    const rivalRank = units.indexOf(id(c.aheadOf)) + 1 || null;
    s.order = { targetRank, rivalRank, pass: targetRank !== null && (rivalRank === null || targetRank < rivalRank) };
  }
  return s;
}

const mean = (scores, k) => scores.reduce((a, s) => a + s[k], 0) / scores.length;

/** Means of a list of scoreCase() results: retrieval scores for answerable cases, empty for 'none' cases. */
export function summarize(scores) {
  const n = scores.length;
  if (!n) return { n };
  if ('empty' in scores[0]) return { n, empty: mean(scores, 'empty') };
  return { n, hit1: mean(scores, 'hit1'), hit3: mean(scores, 'hit3'), hit10: mean(scores, 'hit10'), recall10: mean(scores, 'recall10'), mrr: mean(scores, 'rr') };
}

const KINDS = new Set(['concept', 'literal', 'zh', 'none']);

/**
 * Error messages for a golden file: empty query, bad kind, units outside 1..maxUnit or repeated, an expect on
 * a 'none' case, or an ambiguous contrast.
 */
export function validateGolden(cases, maxUnit) {
  const errors = [];
  if (!Array.isArray(cases)) return ['the file must hold a list of cases'];
  cases.forEach((c, i) => {
    const at = `case ${i + 1} (${JSON.stringify(c?.q)})`;
    if (typeof c?.q !== 'string' || !c.q.trim()) errors.push(`${at}: no query`);
    if (!KINDS.has(c?.kind)) errors.push(`${at}: kind must be one of ${[...KINDS].join(', ')}`);
    if (c?.kind === 'none') {
      if (c.expect !== undefined) errors.push(`${at}: a 'none' case has no expect`);
      if (c.aheadOf !== undefined) errors.push(`${at}: a 'none' case has no aheadOf`);
      return;
    }
    if (!Array.isArray(c?.expect) || !c.expect.length) { errors.push(`${at}: expect needs at least one unit`); return; }
    for (const u of c.expect) if (!Number.isInteger(u) || u < 1 || u > maxUnit) errors.push(`${at}: unit ${u} is not in 1..${maxUnit}`);
    if (new Set(c.expect).size !== c.expect.length) errors.push(`${at}: a unit is repeated in expect`);
    if (c.aheadOf !== undefined) {
      if (c.expect.length !== 1) errors.push(`${at}: aheadOf requires exactly one expected unit`);
      if (!Number.isInteger(c.aheadOf) || c.aheadOf < 1 || c.aheadOf > maxUnit) errors.push(`${at}: aheadOf must be a unit in 1..${maxUnit}`);
      if (c.expect.includes(c.aheadOf)) errors.push(`${at}: aheadOf must differ from the expected unit`);
    }
  });
  return errors;
}

const EPS = 1e-9;

/**
 * The ways report falls short of base: a score more than tol under the baseline, a run, kind, or score that
 * one of them lacks, or a changed case count n (a removed failing case would raise the means).
 */
export function compareBaseline(base, report, tol = 0.02) {
  const out = [];
  const pct = (x) => Math.round(x * 100);
  const runs = new Set([...Object.keys(base || {}), ...Object.keys(report || {})]);
  if (!runs.size) out.push('the baseline holds no runs');
  for (const run of runs) {
    const b = base?.[run], r = report?.[run];
    if (!b || !r) { out.push(`${run}: ${b ? 'not in this report' : 'not in the baseline'}`); continue; }
    for (const kind of new Set([...Object.keys(b), ...Object.keys(r)])) {
      const bm = b[kind], rm = r[kind];
      if (!bm || !rm) { out.push(`${run} ${kind}: ${bm ? 'not in this report' : 'not in the baseline'}`); continue; }
      if (bm.n !== rm.n) out.push(`${run} ${kind}: ${bm.n} cases in the baseline, ${rm.n} now`);
      for (const k of new Set([...Object.keys(bm), ...Object.keys(rm)])) {
        if (k === 'n') continue;
        if (typeof bm[k] !== 'number' || typeof rm[k] !== 'number') out.push(`${run} ${kind} ${k}: missing`);
        else if (rm[k] < bm[k] - tol - EPS) out.push(`${run} ${kind} ${k}: ${pct(bm[k])} -> ${pct(rm[k])}`);
      }
    }
  }
  return out;
}

/**
 * The off-topic gate of one reader surface: no unrelated question shows results (shown: those that did), and every
 * held-out answerable question shows some (empty: those that did not), except the ones on that surface's known
 * list (known.empty, docs/search-eval.md).
 */
export function offTopicPass(shown, empty, known = {}) {
  return shown.length === 0 && empty.every((q) => (known.empty || []).includes(q));
}
