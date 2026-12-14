// The Atlas, Meditations part: the pure helpers (text toggle, map projection, fan-out of close points, events by
// place) and the section renderer. No absolute imports, so Node can import this file in tests; atlas.js passes in
// its h(), s() and fill() helpers. Text goes into the page through textContent only.

const STATES = ['both', 'tao', 'yi', 'med'];

/** The text state for a value from the URL or a button: one of both, tao, yi, med. `both` is the state for All. */
export const normText = (v) => (STATES.includes(v) ? v : 'both');

/** Whether a block marked `data-texts="<texts>"` shows in `state`. No marks: every state. `both` shows everything. */
export const shows = (texts, state) => !texts || state === 'both' || texts.split(/\s+/).includes(state);
