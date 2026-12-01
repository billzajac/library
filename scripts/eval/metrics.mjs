// Search eval: the scores of one golden case and of a set (scripts/eval-search.mjs runs them).
// A golden case names units (hexagrams, passages), not docs: a query is well served when the docs of the
// right unit come up, whichever of its docs (the hexagram, a line, a note) comes first.

/** The unit of a doc key: a number is the unit; an array gives its first item; else null. 0 is no unit. */
export function unitOf(key) {
  const u = typeof key === 'number' ? key : Array.isArray(key) && typeof key[0] === 'number' ? key[0] : null;
  return u ? u : null;
}

/**
 * The distinct units of the shown results, in the order shown. results: [doc, score, exact] (searchResults);
 * docs: the index docs. book: when given, docs of another book are skipped (the merged Library index).
 */
export function unitRanking(results, docs, { book } = {}) {
  const out = [];
  for (const [d] of results) {
    const doc = docs[d];
    if (book && doc.book !== book) continue;
    const u = unitOf(doc.key);
    if (u != null && !out.includes(u)) out.push(u);
  }
  return out;
}

/**
 * Scores of one case. c: { kind, expect }; units: unitRanking(); shown: how many results showed (all books).
 * hit@k: an expected unit is in the first k units (expect lists the good answers, best first). recall10: share of expect in the first 10. rr: 1 / place of the
 * first expected unit (0 when none in 10). A 'none' case scores 1 everywhere when nothing shows, else 0.
 */
export function scoreCase(c, units, shown) {
  if (c.kind === 'none') {
    const v = shown === 0 ? 1 : 0;
    return { hit1: v, hit3: v, hit10: v, recall10: v, rr: v, pass: v === 1 };
  }
  const top = units.slice(0, 10);
  const at = (k) => (units.slice(0, k).some((u) => c.expect.includes(u)) ? 1 : 0);
  const first = top.findIndex((u) => c.expect.includes(u));
  const s = {
    hit1: at(1), hit3: at(3), hit10: at(10),
    recall10: c.expect.filter((u) => top.includes(u)).length / c.expect.length,
    rr: first < 0 ? 0 : 1 / (first + 1),
  };
  s.pass = s.hit3 === 1;
  return s;
}

/** Means of a list of scoreCase() results. */
export function summarize(scores) {
  const n = scores.length;
  const mean = (k) => (n ? scores.reduce((a, s) => a + s[k], 0) / n : 0);
  return { n, hit1: mean('hit1'), hit3: mean('hit3'), hit10: mean('hit10'), recall10: mean('recall10'), mrr: mean('rr') };
}

const KINDS = new Set(['concept', 'literal', 'zh', 'none']);

/** Error messages for a golden file: bad kind, empty query, units outside 1..maxUnit, expect on a 'none' case. */
export function validateGolden(cases, maxUnit) {
  const errors = [];
  cases.forEach((c, i) => {
    const at = `case ${i + 1} (${JSON.stringify(c.q)})`;
    if (!c.q || typeof c.q !== 'string') errors.push(`${at}: no query`);
    if (!KINDS.has(c.kind)) errors.push(`${at}: kind must be one of ${[...KINDS].join(', ')}`);
    if (c.kind === 'none') {
      if (c.expect?.length) errors.push(`${at}: a 'none' case expects no units`);
      return;
    }
    if (!Array.isArray(c.expect) || !c.expect.length) errors.push(`${at}: expect needs at least one unit`);
    else for (const u of c.expect) if (!Number.isInteger(u) || u < 1 || u > maxUnit) errors.push(`${at}: unit ${u} is not in 1..${maxUnit}`);
  });
  return errors;
}
