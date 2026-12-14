// A minimal copy of the Meditations app's text/world.js rules (dateLabel, validWorld), for the Atlas build tests.
// A test checks that dateLabel gives the same labels as ../marcus/app/js/text/world.js.
export function dateLabel(e) {
  if (e.dateLabel) return e.dateLabel;
  const both = e.approx === true || e.approx === 'both';
  const from = `${both || e.approx === 'from' ? 'about ' : ''}${e.from}`;
  if (e.to === e.from || e.to === undefined) return from;
  return `${from}–${both || e.approx === 'to' ? 'about ' : ''}${e.to}`;
}
const isNum = (n) => typeof n === 'number' && Number.isFinite(n);
const isObj = (o) => o !== null && typeof o === 'object' && !Array.isArray(o);
export function validWorld(w) {
  if (!isObj(w) || !Array.isArray(w.events) || !Array.isArray(w.lines)) return null;
  if (w.phases != null && !(Array.isArray(w.phases) && w.phases.every((p) => isObj(p) && isNum(p.from) && isNum(p.to)))) return null;
  const lineOk = (l) => isObj(l) && Array.isArray(l.between) && l.between.length === 2 && l.between.every(isNum) && typeof l.place === 'string';
  const placeOk = (p) => p == null || typeof p === 'string' || (Array.isArray(p) && p.every((x) => typeof x === 'string'));
  const eventOk = (e) => isObj(e) && typeof e.id === 'string' && isNum(e.from) && (e.to == null || isNum(e.to))
    && typeof e.title === 'string' && placeOk(e.place) && (e.phase == null || typeof e.phase === 'string');
  return w.lines.every(lineOk) && w.events.every(eventOk) ? w : null;
}
