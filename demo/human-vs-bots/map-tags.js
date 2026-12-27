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

/**
 * The player's signs and flags over the board. host: the node they go in. update(list,
 * anchor): list is [{ q, r, text, flag }], anchor(q, r) gives the middle of a hex in
 * px of the board as the renderers do. What they say is only ever written as text.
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
    update(list, anchor) {
      const left = new Set(nodes.keys());
      for (const mark of list) {
        const id = `${mark.q},${mark.r}${mark.flag ? 'f' : ''}`;
        const at = anchor(mark.q, mark.r, 0);
        if (!at?.visible || !Number.isFinite(at.x)) continue;
        left.delete(id);
        if (!nodes.has(id)) nodes.set(id, make(mark));
        const node = nodes.get(id);
        const kind = mark.flag ? 'banderin' : 'cartel';
        const look = `${kind}${mark.text ? '' : ' mudo'}${at.scale < FAR ? ' lejos' : ''}`;
        if (node.look !== look) node.el.className = node.look = look;
        if (node.words.textContent !== mark.text) node.words.textContent = mark.text;
        const to = `translate(${Math.round(at.x + at.scale * POST[kind].x)}px, ${Math.round(at.y + at.scale * POST[kind].y)}px)`;
        if (node.at !== to) node.el.style.transform = node.at = to;
      }
      for (const id of left) {
        nodes.get(id).el.remove();
        nodes.delete(id);
      }
    },
  };
}
