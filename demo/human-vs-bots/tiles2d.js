// The close view of the flat map as a set of square pictures, drawn when they
// come into view and kept: moving the map only copies them. While some are
// missing (just after a zoom, or at an edge that comes in) the caller shows its
// picture of the whole map, and a few are added per frame. Used by render2d.js.

const SIZE = 512;
// Time for new pictures in one frame, in ms. There is always one.
const BUDGET = 6;

// paint(c, box, scale): draws the world part `box`, { x0, y0, x1, y1 }, into a
// context already moved and scaled to world units.
export function createTiles({ paint, makeCanvas = () => document.createElement('canvas'), now = () => performance.now() }) {
  const tiles = new Map(); // 'i,j' -> canvas
  const spare = [];
  let scale = 0;

  function drop(id) {
    if (spare.length < 8) spare.push(tiles.get(id));
    tiles.delete(id);
  }

  function clear() {
    for (const id of [...tiles.keys()]) drop(id);
  }

  // Draws the part `box` of a tile, in whole pixels of it.
  function redraw(canvas, i, j, { x0, y0, x1, y1 }) {
    const c = canvas.getContext('2d');
    c.save();
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.beginPath();
    c.rect(x0, y0, x1 - x0, y1 - y0);
    c.clip();
    c.clearRect(x0, y0, x1 - x0, y1 - y0);
    const left = i * SIZE;
    const top = j * SIZE;
    c.setTransform(scale, 0, 0, scale, -left, -top);
    paint(c, { x0: (left + x0) / scale, y0: (top + y0) / scale, x1: (left + x1) / scale, y1: (top + y1) / scale }, scale);
    c.restore();
  }

  return {
    clear,
    // Draws the parts of the kept pictures inside these world boxes again.
    refresh(boxes) {
      for (const [id, canvas] of tiles) {
        const [i, j] = id.split(',').map(Number);
        for (const b of boxes) {
          const part = {
            x0: Math.max(0, Math.floor(b.x0 * scale) - i * SIZE),
            y0: Math.max(0, Math.floor(b.y0 * scale) - j * SIZE),
            x1: Math.min(SIZE, Math.ceil(b.x1 * scale) - i * SIZE),
            y1: Math.min(SIZE, Math.ceil(b.y1 * scale) - j * SIZE),
          };
          if (part.x0 < part.x1 && part.y0 < part.y1) redraw(canvas, i, j, part);
        }
      }
    },
    // Copies the pictures into `c` (in canvas pixels), with the world origin at
    // x, y and `px` pixels per world unit. under() draws what shows while some
    // are missing. Returns true while there is more to add.
    draw(c, { x, y, px, width, height }, under) {
      const moved = px !== scale;
      if (moved) {
        clear();
        scale = px;
      }
      // Whole pixels, so a picture is copied as it is.
      const left = Math.round(x);
      const top = Math.round(y);
      const [i0, i1] = [Math.floor(-left / SIZE), Math.floor((width - 1 - left) / SIZE)];
      const [j0, j1] = [Math.floor(-top / SIZE), Math.floor((height - 1 - top) / SIZE)];
      for (const id of [...tiles.keys()]) {
        const [i, j] = id.split(',').map(Number);
        if (i < i0 - 1 || i > i1 + 1 || j < j0 - 1 || j > j1 + 1) drop(id);
      }
      const wanted = [];
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) if (!tiles.has(`${i},${j}`)) wanted.push([i, j]);
      // Not in the middle of a zoom: the next frame has another scale.
      if (!moved && wanted.length) {
        const [ci, cj] = [(i0 + i1) / 2, (j0 + j1) / 2];
        wanted.sort((a, b) => Math.hypot(a[0] - ci, a[1] - cj) - Math.hypot(b[0] - ci, b[1] - cj));
        const start = now();
        do {
          const [i, j] = wanted.shift();
          const canvas = spare.pop() || makeCanvas();
          if (canvas.width !== SIZE) canvas.width = SIZE;
          if (canvas.height !== SIZE) canvas.height = SIZE;
          redraw(canvas, i, j, { x0: 0, y0: 0, x1: SIZE, y1: SIZE });
          tiles.set(`${i},${j}`, canvas);
        } while (wanted.length && now() - start < BUDGET);
      }
      if (wanted.length) under();
      c.save();
      c.setTransform(1, 0, 0, 1, 0, 0);
      for (const [id, canvas] of tiles) {
        const [i, j] = id.split(',').map(Number);
        if (i >= i0 && i <= i1 && j >= j0 && j <= j1) c.drawImage(canvas, left + i * SIZE, top + j * SIZE);
      }
      c.restore();
      return wanted.length > 0;
    },
  };
}
