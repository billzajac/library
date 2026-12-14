// A minimal copy of the Meditations app's text/notes.js srcLabel, for the Atlas build tests.
export function srcLabel(src) {
  const id = String(src?.id ?? '');
  const i = id.indexOf(':');
  const kind = i < 0 ? id : id.slice(0, i);
  const key = i < 0 ? '' : id.slice(i + 1);
  if (kind === 'ha') { const [life, ...place] = key.split('.'); return `Historia Augusta, ${life[0].toUpperCase()}${life.slice(1)} ${place.join('.')}`; }
  if (kind === 'hhs') { const [juan, para] = key.split('.'); return `Hou Hanshu, juan ${juan}, paragraph ${para}`; }
  return id;
}
