// What stands over the board with words on it: where a city's name tag goes in the
// 3D view (pure: node tests cover it), and the signs and flags of the player
// (createMarks), the same for both views.
// Boxes are { x, y, w, h } in CSS px of the view.

function shared(a, b) {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

// How much worse than the first choice each spot is, as a share of the tag.
const DISLIKE = { above: 0, below: 0.05, high: 0.12, roof: 0.22 };
// A tag stays where it is unless another spot is clearly better.
const STAY = 0.06;

// spots: { above, below, high, roof }, each the top left corner { x, y } of the
// tag (above the city, in front of it, a line higher, or over its roofs). Returns the name of
// the one that hides the least of the units around.
export function pickTagSpot({ w, h, spots, units = [], current = null }) {
  let best = null;
  for (const [name, at] of Object.entries(spots)) {
    if (!at) continue;
    const covered = units.reduce((sum, unit) => sum + shared({ x: at.x, y: at.y, w, h }, unit), 0);
    const score = covered / Math.max(1, w * h) + (DISLIKE[name] ?? 0) - (name === current ? STAY : 0);
    if (!best || score < best.score) best = { name, score };
  }
  return best ? best.name : null;
}

// How much of one of the units around a tag may hide before it folds down to its
// number: a city without its name is nobody's.
const HIDES = 0.45;

/** Whether a tag of w x h with its corner at { x, y } hides too much of somebody. */
export function tagHides({ w, h, at, units = [] }) {
  return !!at && units.some(unit => shared({ x: at.x, y: at.y, w, h }, unit) > unit.w * unit.h * HIDES);
}

/** Whether a tag lies under a panel of the interface: half a name says nothing. */
export const tagUnder = (tag, panels = []) => panels.some(panel => shared(tag, panel) > tag.w * tag.h * 0.12);

// A city this many px past the edge still shows some of its houses.
const REACH = 40;

/** Whether the middle of a city is out of the view: its name would lie over somebody else's land. */
export const tagPast = (x, width) => x < 0 || x > width;

/** The middle of a tag of this width, kept inside the view while its city is. */
export const tagInside = (x, w, width) => (x < -REACH || x > width + REACH || w + 12 > width ? x : Math.max(w / 2 + 6, Math.min(width - w / 2 - 6, x)));

// Under this many px per hex radius the words of a sign say nothing: only its post.
const FAR = 26;
// Where the post goes in its hex, in hex radii, so whoever stands there is still
// seen: a sign in front, by the road; a flag behind and to the left, and taller.
const POST = { cartel: { x: 0, y: 0.8 }, banderin: { x: -0.52, y: -0.05 } };

// About how much room words take, in px, without asking the page: a letter of the
// skin is some 10 px wide.
const LETTER = 10;
const wordsBox = ({ text, flag }, { x, y }) => {
  const w = text.length * LETTER + 24;
  return flag ? { x, y: y - 62, w, h: 26 } : { x: x - w / 2, y: y - 37, w, h: 26 };
};
// The tag of a city: over its roofs, with how many live there and what it lacks.
const tagBox = ({ name, idle }, at) => {
  if (!at?.visible) return null;
  const w = name.length * LETTER + (idle ? 102 : 44);
  return { x: at.x - w / 2, y: at.y - at.scale * 1.05 - 24, w, h: 26 };
};

// Room for somebody standing on a hex, by the middle of it: { x, y, scale }.
const standing = at => ({ x: at.x - at.scale * 0.45, y: at.y - at.scale * 1.15, w: at.scale * 0.9, h: at.scale * 1.45 });
// How much taller the pole may get, in px.
const LIFTS = [0, 34, 68];

/**
 * Where the flag that points at a hex goes, so that its words hide nothing: to one
 * side of the pole or the other, on a taller pole, or, with no room at all, only the
 * pole. at: the middle of the hex, { x, y, scale }; cities: [{ at, name, idle }], a
 * name goes over its city or in front of it, and nobody tells which: both are kept
 * clear; units: the middle of each hex with somebody on it; panels: boxes of the
 * interface; width: of the view. Returns { x, y, left, lift, folded }.
 */
export function flagSpot(at, text, { cities = [], units = [], panels = [], width = Infinity } = {}) {
  const w = text.length * LETTER + 29;
  // With somebody on the very hex, the pole goes beside them.
  const taken = units.some(unit => Math.hypot(unit.x - at.x, unit.y - at.y) < at.scale * 0.5);
  const x = at.x + (taken ? at.scale * 0.6 : 0);
  const solid = [...units.map(standing), ...panels];
  for (const city of cities) {
    const over = tagBox(city, city.at);
    if (over) solid.push(over, { ...over, y: city.at.y + city.at.scale * 0.45, h: 32 });
  }
  for (const lift of LIFTS) {
    for (const left of [false, true]) {
      // A few px of its edge over something hide nothing.
      const words = { x: (left ? x - w : x) + 5, y: at.y - 58 - lift, w: w - 10, h: 28 };
      if (words.x < 5 || words.x + words.w > width - 5) continue;
      if (!solid.some(box => shared(words, box) > 0)) return { x, y: at.y, left, lift, folded: false };
    }
  }
  return { x, y: at.y, left: false, lift: 0, folded: true };
}

/**
 * The player's signs and flags over the board. host: the node they go in. update(list,
 * anchor): list is [{ q, r, text, flag }], anchor(q, r) gives the middle of a hex in
 * px of the board as the renderers do; cities: [{ q, r, name, idle }], whose tags come
 * first: a sign that would lie over one keeps only its post. What they say is only
 * ever written as text.
 */
export function createMarks(host) {
  const nodes = new Map(); // 'q,r' -> { el, words, look, at }
  function make(mark) {
    const el = document.createElement('div');
    const span = document.createElement('span');
    // A flag has its ink around it, so its words go in a second cut.
    const words = mark.flag ? document.createElement('b') : span;
    if (mark.flag) span.append(words);
    el.append(span);
    host.append(el);
    return { el, words, look: '', at: '' };
  }
  return {
    update(list, anchor, cities = []) {
      const left = new Set(nodes.keys());
      const tags = list.length ? cities.map(city => tagBox(city, anchor(city.q, city.r, 0))).filter(Boolean) : [];
      for (const mark of list) {
        const id = `${mark.q},${mark.r}${mark.flag ? 'f' : ''}`;
        const at = anchor(mark.q, mark.r, 0);
        if (!at?.visible || !Number.isFinite(at.x)) continue;
        left.delete(id);
        if (!nodes.has(id)) nodes.set(id, make(mark));
        const node = nodes.get(id);
        const kind = mark.flag ? 'banderin' : 'cartel';
        const foot = { x: at.x + at.scale * POST[kind].x, y: at.y + at.scale * POST[kind].y };
        const over = tags.some(tag => shared(tag, wordsBox(mark, foot)) > 0);
        const look = `${kind}${mark.text ? '' : ' mudo'}${at.scale < FAR || over ? ' lejos' : ''}`;
        if (node.look !== look) node.el.className = node.look = look;
        if (node.words.textContent !== mark.text) node.words.textContent = mark.text;
        const to = `translate(${Math.round(foot.x)}px, ${Math.round(foot.y)}px)`;
        if (node.at !== to) node.el.style.transform = node.at = to;
      }
      for (const id of left) {
        nodes.get(id).el.remove();
        nodes.delete(id);
      }
    },
  };
}
