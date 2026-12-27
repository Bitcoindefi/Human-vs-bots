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
const DISLIKE = { above: 0, below: 0.05, roof: 0.22 };
// A tag stays where it is unless another spot is clearly better.
const STAY = 0.06;

// spots: { above, below, roof }, each the top left corner { x, y } of the tag
// (above the city, in front of it, or over its roofs). Returns the name of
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

/**
 * Whether the flag that points at a hex needs a taller pole, so that its words are
 * not on the name of a city. at: the foot of the flag; left: the words go to the left
 * of the pole; cities: [{ at, name, idle }], at being the middle of each one. A name
 * goes over its city or in front of it, and nobody tells which: both are kept clear.
 */
export function flagTall(at, { text, left }, cities) {
  const w = text.length * LETTER + 29;
  const flag = { x: left ? at.x - w : at.x, y: at.y - 58, w, h: 28 };
  return cities.some(city => {
    const over = tagBox(city, city.at);
    return !!over && (shared(flag, over) > 0 || shared(flag, { ...over, y: city.at.y + city.at.scale * 0.45, h: 32 }) > 0);
  });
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
