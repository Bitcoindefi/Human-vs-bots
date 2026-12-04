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

export function centerOn(camera, point) {
  return { ...camera, x: point.x, y: point.y };
}

function clampAxis(value, min, max, half, slack) {
  const span = max - min;
  if (span + 2 * slack <= 2 * half) return (min + max) / 2;
  const lo = min - slack + half;
  const hi = max + slack - half;
  return Math.min(hi, Math.max(lo, value));
}

// Keep the map on screen. When the bounds fit inside the view on an axis
// the camera is centred on that axis; otherwise the view may not scroll
// past the bounds by more than `margin` CSS pixels.
export function clampPan(camera, bounds, viewport, margin = 16) {
  const halfW = viewport.width / (2 * camera.zoom);
  const halfH = viewport.height / (2 * camera.zoom);
  const slack = margin / camera.zoom;
  return {
    ...camera,
    x: clampAxis(camera.x, bounds.minX, bounds.maxX, halfW, slack),
    y: clampAxis(camera.y, bounds.minY, bounds.maxY, halfH, slack),
  };
}
