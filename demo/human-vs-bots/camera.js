// Pure screen/world camera math for the hex map. No DOM access.
//
// camera:   { x, y, zoom }  world point shown at the centre of the viewport,
//                           and world units -> CSS pixels scale.
// viewport: { width, height, dpr }  canvas size in CSS pixels plus the
//                           device pixel ratio of the backing store.
// "Screen" points are in backing-store (device) pixels, which is what a
// pointer position times devicePixelRatio gives and what the 2D context
// draws in after a reset transform.

export const DEFAULT_LIMITS = { minZoom: 0.35, maxZoom: 2.5 };

function dprOf(viewport) {
  const dpr = Number(viewport?.dpr);
  return Number.isFinite(dpr) && dpr > 0 ? dpr : 1;
}

export function clampZoom(zoom, limits = DEFAULT_LIMITS) {
  const min = limits?.minZoom ?? DEFAULT_LIMITS.minZoom;
  const max = limits?.maxZoom ?? DEFAULT_LIMITS.maxZoom;
  if (!Number.isFinite(zoom)) return 1;
  return Math.min(max, Math.max(min, zoom));
}

export function worldToScreen(point, camera, viewport) {
  const dpr = dprOf(viewport);
  return {
    x: ((point.x - camera.x) * camera.zoom + viewport.width / 2) * dpr,
    y: ((point.y - camera.y) * camera.zoom + viewport.height / 2) * dpr,
  };
}

export function screenToWorld(point, camera, viewport) {
  const dpr = dprOf(viewport);
  return {
    x: (point.x / dpr - viewport.width / 2) / camera.zoom + camera.x,
    y: (point.y / dpr - viewport.height / 2) / camera.zoom + camera.y,
  };
}

// The 2D context transform [a, b, c, d, e, f] that draws world coordinates
// at their screen position: ctx.setTransform(...cameraTransform(cam, vp)).
export function cameraTransform(camera, viewport) {
  const dpr = dprOf(viewport);
  const scale = camera.zoom * dpr;
  return [
    scale, 0, 0, scale,
    (viewport.width / 2 - camera.x * camera.zoom) * dpr,
    (viewport.height / 2 - camera.y * camera.zoom) * dpr,
  ];
}

// Axis-aligned bounds of a list of world points, grown by `pad` on each side.
export function boundsOf(points, pad = 0) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of points || []) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  if (!Number.isFinite(minX)) return { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  return { minX: minX - pad, minY: minY - pad, maxX: maxX + pad, maxY: maxY + pad };
}

// Camera that shows the whole of `bounds` inside the viewport, centred,
// leaving `margin` CSS pixels on every side. The fit zoom may go below
// minZoom (a small screen must still be able to show the whole map) but
// never above maxZoom.
export function fitToView(bounds, viewport, margin = 16, limits = DEFAULT_LIMITS) {
  const bw = Math.max(1, bounds.maxX - bounds.minX);
  const bh = Math.max(1, bounds.maxY - bounds.minY);
  const availW = Math.max(1, viewport.width - 2 * margin);
  const availH = Math.max(1, viewport.height - 2 * margin);
  const maxZoom = limits?.maxZoom ?? DEFAULT_LIMITS.maxZoom;
  const zoom = Math.min(maxZoom, availW / bw, availH / bh);
  return {
    x: (bounds.minX + bounds.maxX) / 2,
    y: (bounds.minY + bounds.maxY) / 2,
    zoom,
  };
}

// Zoom to `nextZoom` keeping the world point under `screenPoint` fixed.
export function zoomAt(camera, screenPoint, nextZoom, viewport, limits = DEFAULT_LIMITS) {
  const dpr = dprOf(viewport);
  const zoom = clampZoom(nextZoom, limits);
  const anchor = screenToWorld(screenPoint, camera, viewport);
  return {
    x: anchor.x - (screenPoint.x / dpr - viewport.width / 2) / zoom,
    y: anchor.y - (screenPoint.y / dpr - viewport.height / 2) / zoom,
    zoom,
  };
}

// Move the view by a screen-space delta (device pixels), as a drag does:
// the world follows the pointer.
export function panBy(camera, dx, dy, viewport) {
  const dpr = dprOf(viewport);
  return {
    ...camera,
    x: camera.x - dx / dpr / camera.zoom,
    y: camera.y - dy / dpr / camera.zoom,
  };
}

// Phone Fit: on narrow viewports the whole-island fit makes hexes too small
// to tap, so raise the zoom until a hex is at least `minHexCss` CSS px wide
// and centre on `focus` (the player's capital) instead of the island
// centre. Wide viewports get the fit unchanged. minZoom still lets the
// player pinch out to the whole island.
// With `bounds` (the land bounds) the centre is then pulled toward the
// island so a capital on the coast does not leave half the screen as open
// sea: the view stays inside the land on each axis where the land is
// larger than the view, which still keeps the capital on screen.
export function tapFriendlyFit(fit, viewport, {
  minHexCss = 44,
  hexWidthWorld = Math.sqrt(3) * 34,
  narrowMaxWidth = 700,
  focus = null,
  bounds = null,
  limits = DEFAULT_LIMITS,
} = {}) {
  if (!(viewport?.width <= narrowMaxWidth)) return fit;
  const minZoom = minHexCss / hexWidthWorld;
  if (fit.zoom >= minZoom) return fit;
  const zoom = Math.min(limits?.maxZoom ?? DEFAULT_LIMITS.maxZoom, minZoom);
  const centre = focus && Number.isFinite(focus.x) && Number.isFinite(focus.y) ? focus : { x: fit.x, y: fit.y };
  if (!bounds) return { x: centre.x, y: centre.y, zoom };
  const pull = (value, min, max, half) => (max - min <= 2 * half ? (min + max) / 2 : Math.min(max - half, Math.max(min + half, value)));
  return {
    x: pull(centre.x, bounds.minX, bounds.maxX, viewport.width / (2 * zoom)),
    y: pull(centre.y, bounds.minY, bounds.maxY, viewport.height / (2 * zoom)),
    zoom,
  };
}

// The largest part of the view free of `obstacles` (rects { left, top, right,
// bottom } in CSS px of the view, for example the panels over the board) for
// something `want.width` by `want.height` in shape: the rect that lets it be
// drawn biggest, and of those the one with the most room. `gap` px stay clear
// around it. The whole view comes back when the best rect would be a sliver.
export function freeRect(viewport, obstacles, want, { gap = 10, minShare = 0.4 } = {}) {
  const { width, height } = viewport;
  const whole = { left: gap, top: gap, right: width - gap, bottom: height - gap };
  const taken = (obstacles || [])
    .map(o => ({ left: Math.max(0, o.left), top: Math.max(0, o.top), right: Math.min(width, o.right), bottom: Math.min(height, o.bottom) }))
    .filter(o => o.right > o.left && o.bottom > o.top);
  const edges = (size, a, b) => [...new Set([0, size, ...taken.flatMap(o => [o[a], o[b]])])].sort((m, n) => m - n);
  const xs = edges(width, 'left', 'right');
  const ys = edges(height, 'top', 'bottom');
  let best = null;
  for (const left of xs) for (const right of xs) {
    const w = right - left - 2 * gap;
    if (w < width * minShare) continue;
    for (const top of ys) for (const bottom of ys) {
      const h = bottom - top - 2 * gap;
      if (h < height * minShare) continue;
      if (taken.some(o => o.left < right && o.right > left && o.top < bottom && o.bottom > top)) continue;
      const scale = Math.min(w / want.width, h / want.height);
      if (!best || scale > best.scale + 1e-9 || (scale > best.scale - 1e-9 && w * h > best.area)) {
        best = { scale, area: w * h, rect: { left: left + gap, top: top + gap, right: right - gap, bottom: bottom - gap } };
      }
    }
  }
  return best ? best.rect : whole;
}

// Like freeRect, for a board with panels along several edges: a panel may
// cover a corner of the picture when that lets it be drawn clearly bigger.
// points: { x, y, weight } with x and y from 0 to 1 across the picture; each
// share of the weight under a panel costs `price` times that share of scale.
export function roomyRect(viewport, panels, want, points, { gap = 10, minShare = 0.4, price = 3.5 } = {}) {
  const total = points.reduce((sum, p) => sum + p.weight, 0);
  const strict = freeRect(viewport, panels, want, { gap, minShare });
  if (!(total > 0)) return strict;
  let best = null;
  // The strict answer first, so that a tie keeps it.
  for (let mask = (1 << panels.length) - 1; mask >= 0; mask -= 1) {
    const rect = freeRect(viewport, panels.filter((_, i) => mask & (1 << i)), want, { gap, minShare });
    const scale = Math.min((rect.right - rect.left) / want.width, (rect.bottom - rect.top) / want.height);
    const midX = (rect.left + rect.right) / 2;
    const midY = (rect.top + rect.bottom) / 2;
    let covered = 0;
    for (const p of points) {
      const x = midX + (p.x - 0.5) * want.width * scale;
      const y = midY + (p.y - 0.5) * want.height * scale;
      if (panels.some(o => x > o.left && x < o.right && y > o.top && y < o.bottom)) covered += p.weight;
    }
    const score = scale * (1 - price * covered / total);
    if (!best || score > best.score + 1e-9) best = { score, rect };
  }
  return best.score > 0 ? best.rect : strict;
}

// The camera that shows in the middle of `rect` what `camera` shows in the
// middle of the view.
export function shiftToRect(camera, viewport, rect) {
  return {
    ...camera,
    x: camera.x - ((rect.left + rect.right) / 2 - viewport.width / 2) / camera.zoom,
    y: camera.y - ((rect.top + rect.bottom) / 2 - viewport.height / 2) / camera.zoom,
  };
}

// The small shift (px) of the picture that leaves the most `points` in view
// and clear of `panels`. Every 24 px of travel has to earn one more point, so
// a view that is already good stays put.
export function clearestShift(points, panels, viewport, { reach = 72, step = 6, edge = 6, pxPerPoint = 24 } = {}) {
  let best = { x: 0, y: 0, score: -Infinity };
  for (let y = -reach; y <= reach; y += step) {
    for (let x = -reach; x <= reach; x += step) {
      let score = -Math.hypot(x, y) / pxPerPoint;
      for (const p of points) {
        const px = p.x + x;
        const py = p.y + y;
        if (px < edge || py < edge || px > viewport.width - edge || py > viewport.height - edge) continue;
        if (!panels.some(o => px > o.left - edge && px < o.right + edge && py > o.top - edge && py < o.bottom + edge)) score += 1;
      }
      if (score > best.score) best = { x, y, score };
    }
  }
  return { x: best.x, y: best.y };
}

export function centerOn(camera, point) {
  return { ...camera, x: point.x, y: point.y };
}

function axisRange(min, max, half, slack) {
  if (max - min + 2 * slack <= 2 * half) {
    const mid = (min + max) / 2;
    return { lo: mid, hi: mid };
  }
  return { lo: min - slack + half, hi: max + slack - half };
}

function clampAxis(value, min, max, half, slack, keep) {
  let { lo, hi } = axisRange(min, max, half, slack);
  // A camera that was already outside its own range (for example after
  // leaving the 3D view, which has looser limits) keeps that much overshoot
  // allowance: the view never snaps, and the allowance can only shrink as
  // the player moves back toward the map. In-range cameras clamp as before.
  if (keep) {
    const own = axisRange(min, max, keep.half, keep.slack);
    lo -= Math.max(0, own.lo - keep.value);
    hi += Math.max(0, keep.value - own.hi);
  }
  return Math.min(hi, Math.max(lo, value));
}

// Keep the map on screen. When the bounds fit inside the view on an axis
// the camera is centred on that axis; otherwise the view may not scroll
// past the bounds by more than `margin` CSS pixels.
// `keep` (optional) is the camera before this move; see clampAxis.
export function clampPan(camera, bounds, viewport, margin = 16, keep = null) {
  const halfW = viewport.width / (2 * camera.zoom);
  const halfH = viewport.height / (2 * camera.zoom);
  const slack = margin / camera.zoom;
  const valid = keep && Number.isFinite(keep.x) && Number.isFinite(keep.y) && keep.zoom > 0;
  const kx = valid ? { value: keep.x, half: viewport.width / (2 * keep.zoom), slack: margin / keep.zoom } : null;
  const ky = valid ? { value: keep.y, half: viewport.height / (2 * keep.zoom), slack: margin / keep.zoom } : null;
  return {
    ...camera,
    x: clampAxis(camera.x, bounds.minX, bounds.maxX, halfW, slack, kx),
    y: clampAxis(camera.y, bounds.minY, bounds.maxY, halfH, slack, ky),
  };
}
