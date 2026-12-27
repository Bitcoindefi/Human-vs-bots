// Pointer gesture recognizer shared by the 2D and 3D renderers. Pure state
// machine: raw pointer and wheel events in, intents out. No DOM.
//
// Events: { id, x, y, button, pointerType, shiftKey, ctrlKey, altKey } in
// client CSS px. Every method returns a list of intents:
//   { type: 'tap', x, y }
//   { type: 'pan', dx, dy, x, y }      pointer moved by dx, dy (world follows)
//   { type: 'zoom', factor, x, y }     factor > 1 zooms in, anchored at x, y
//   { type: 'rotate', delta }          radians; positive = drag right / twist clockwise
//   { type: 'tilt', delta }            radians; positive = drag down
//   { type: 'start' } / { type: 'end' } a drag or multi-touch gesture began / ended
//   { type: 'draw', phase, x, y }      while drawing is on (setDrawing): one finger or
//                                      the left button draws instead of panning.
//                                      phase: 'start', 'move', 'end', or 'lift' when a
//                                      second finger comes down to move the map

const DEG = Math.PI / 180;

export const GESTURE_DEFAULTS = Object.freeze({
  dragThresholdPx: 6,
  rotateDeadZoneDeg: 4,
  pinchDeadZone: 0.04,
  tiltDecidePx: 10,
  mouseRotateDegPerPx: 0.3,
  mouseTiltDegPerPx: 0.25,
  touchTiltDegPerPx: 0.25,
  wheelRotateDeg: 15,
});

function angleOf(a, b) {
  return Math.atan2(b.y - a.y, b.x - a.x);
}

function wrapAngle(a) {
  let v = a;
  while (v > Math.PI) v -= 2 * Math.PI;
  while (v < -Math.PI) v += 2 * Math.PI;
  return v;
}

export function wheelDelta(e) {
  const unit = e.deltaMode === 1 ? 40 : e.deltaMode === 2 ? 800 : 1;
  const raw = Number(e.deltaY) || 0;
  // Shift + wheel arrives as a horizontal scroll in some browsers.
  const value = raw !== 0 ? raw : (Number(e.deltaX) || 0);
  return value * unit;
}

export function createGestureRecognizer(options = {}) {
  const opts = { ...GESTURE_DEFAULTS, ...options };
  // What the active renderer supports. 2D: no rotate, no tilt.
  const caps = { rotate: false, tilt: false };
  let drawing = false;
  const pointers = new Map();
  let g = null;

  function setCapabilities(next = {}) {
    caps.rotate = !!next.rotate;
    caps.tilt = !!next.tilt;
  }

  /** One finger draws from now on, or pans again. What is under way ends as it began. */
  function setDrawing(on) {
    drawing = !!on;
  }

  function startTwo(out) {
    const [a, b] = [...pointers.values()];
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const dist = Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));
    const wasActive = g && g.active;
    g = {
      type: 'two',
      ids: [...pointers.keys()],
      starts: [{ ...a }, { ...b }],
      startDist: dist,
      startAngle: angleOf(a, b),
      lastMid: mid,
      lastDist: dist,
      lastAngle: angleOf(a, b),
      zooming: false,
      rotating: false,
      lock: null, // null until decided, then 'tilt' or 'free'
      active: true,
      multi: true,
    };
    if (!wasActive) out.push({ type: 'start' });
  }

  function down(e) {
    const out = [];
    pointers.set(e.id, { x: e.x, y: e.y });
    if (pointers.size === 1) {
      const isMouse = e.pointerType === 'mouse';
      const orbit = isMouse && (e.button === 1 || e.button === 2 || (e.button === 0 && (e.altKey || e.ctrlKey)));
      if (isMouse && !orbit && e.button !== 0) {
        pointers.delete(e.id);
        return out;
      }
      g = {
        type: orbit ? 'orbit' : drawing ? 'draw' : 'single',
        id: e.id,
        startX: e.x,
        startY: e.y,
        lastX: e.x,
        lastY: e.y,
        moved: false,
        active: false,
        multi: false,
      };
    } else if (pointers.size === 2) {
      if (g?.type === 'draw' && g.active) {
        out.push({ type: 'draw', phase: 'lift', x: g.lastX, y: g.lastY });
        g.active = false;
      }
      if (g && g.type === 'orbit') {
        // A mouse never sends a second pointer; ignore oddities.
        pointers.delete(e.id);
        return out;
      }
      startTwo(out);
    }
    return out;
  }

  function moveSingle(e, out) {
    const dxStart = e.x - g.startX;
    const dyStart = e.y - g.startY;
    if (!g.moved && Math.hypot(dxStart, dyStart) > opts.dragThresholdPx) {
      g.moved = true;
      g.active = true;
      if (g.type === 'draw') out.push({ type: 'draw', phase: 'start', x: g.startX, y: g.startY }, { type: 'draw', phase: 'move', x: e.x, y: e.y });
      else out.push({ type: 'start' });
      if (g.type === 'single' || g.type === 'pan') {
        out.push({ type: 'pan', dx: e.x - g.lastX, dy: e.y - g.lastY, x: e.x, y: e.y });
      } else if (g.type === 'orbit') {
        if (caps.rotate) out.push({ type: 'rotate', delta: (e.x - g.lastX) * opts.mouseRotateDegPerPx * DEG });
        if (caps.tilt) out.push({ type: 'tilt', delta: (e.y - g.lastY) * opts.mouseTiltDegPerPx * DEG });
      }
    } else if (g.moved) {
      const dx = e.x - g.lastX;
      const dy = e.y - g.lastY;
      if (dx || dy) {
        if (g.type === 'draw') out.push({ type: 'draw', phase: 'move', x: e.x, y: e.y });
        else if (g.type === 'orbit') {
          if (caps.rotate && dx) out.push({ type: 'rotate', delta: dx * opts.mouseRotateDegPerPx * DEG });
          if (caps.tilt && dy) out.push({ type: 'tilt', delta: dy * opts.mouseTiltDegPerPx * DEG });
        } else {
          out.push({ type: 'pan', dx, dy, x: e.x, y: e.y });
        }
      }
    }
    g.lastX = e.x;
    g.lastY = e.y;
  }

  function moveTwo(out) {
    const [ida, idb] = g.ids;
    const a = pointers.get(ida);
    const b = pointers.get(idb);
    if (!a || !b) return;
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const dist = Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));
    const angle = angleOf(a, b);

    if (g.lock === null) {
      const da = { x: a.x - g.starts[0].x, y: a.y - g.starts[0].y };
      const db = { x: b.x - g.starts[1].x, y: b.y - g.starts[1].y };
      const ta = Math.hypot(da.x, da.y);
      const tb = Math.hypot(db.x, db.y);
      const travel = Math.max(ta, tb);
      if (travel < opts.tiltDecidePx) return;
      // Pointer events arrive one finger at a time, so a fast swipe can move
      // one finger past the threshold before the other reports anything.
      // Wait for the second finger unless the first has clearly gone alone.
      if (Math.min(ta, tb) < opts.tiltDecidePx / 3 && travel < 3 * opts.tiltDecidePx) return;
      const vertical = Math.abs(da.y) > 2 * Math.abs(da.x) && Math.abs(db.y) > 2 * Math.abs(db.x);
      const sameDir = Math.sign(da.y) === Math.sign(db.y) && da.y !== 0;
      const steady = Math.abs(dist / g.startDist - 1) < 0.1;
      g.lock = caps.tilt && vertical && sameDir && steady ? 'tilt' : 'free';
      // Start measuring from the decision point.
      g.lastMid = g.lock === 'tilt' ? { x: (g.starts[0].x + g.starts[1].x) / 2, y: (g.starts[0].y + g.starts[1].y) / 2 } : g.lastMid;
    }

    if (g.lock === 'tilt') {
      const dy = mid.y - g.lastMid.y;
      if (dy) out.push({ type: 'tilt', delta: dy * opts.touchTiltDegPerPx * DEG });
      g.lastMid = mid;
      return;
    }

    const dx = mid.x - g.lastMid.x;
    const dy = mid.y - g.lastMid.y;
    if (dx || dy) out.push({ type: 'pan', dx, dy, x: mid.x, y: mid.y });

    if (!g.zooming && Math.abs(dist / g.startDist - 1) > opts.pinchDeadZone) {
      g.zooming = true;
      g.lastDist = g.startDist;
    }
    if (g.zooming && dist !== g.lastDist) {
      out.push({ type: 'zoom', factor: dist / g.lastDist, x: mid.x, y: mid.y });
      g.lastDist = dist;
    }

    if (caps.rotate) {
      if (!g.rotating && Math.abs(wrapAngle(angle - g.startAngle)) > opts.rotateDeadZoneDeg * DEG) {
        g.rotating = true;
        g.lastAngle = g.startAngle;
      }
      if (g.rotating) {
        const d = wrapAngle(angle - g.lastAngle);
        if (d) out.push({ type: 'rotate', delta: d });
        g.lastAngle = angle;
      }
    }
    g.lastMid = mid;
  }

  function move(e) {
    const out = [];
    if (!pointers.has(e.id) || !g) return out;
    pointers.set(e.id, { x: e.x, y: e.y });
    if (g.type === 'two') moveTwo(out);
    else if (e.id === g.id) moveSingle(e, out);
    return out;
  }

  function release(e, cancelled) {
    const out = [];
    if (!pointers.has(e.id)) return out;
    pointers.delete(e.id);
    if (!g) return out;
    if ((g.type === 'single' || g.type === 'draw') && g.id === e.id && !g.moved && !cancelled && !g.multi && pointers.size === 0) {
      out.push({ type: 'tap', x: e.x, y: e.y });
    }
    if (pointers.size === 0) {
      if (g.active) out.push(g.type === 'draw' ? { type: 'draw', phase: 'end', x: e.x, y: e.y } : { type: 'end' });
      g = null;
    } else if (pointers.size === 1) {
      // One finger left after a pinch: keep panning from here, never select.
      const [id, p] = [...pointers.entries()][0];
      g = { type: 'pan', id, startX: p.x, startY: p.y, lastX: p.x, lastY: p.y, moved: true, active: true, multi: true };
    } else {
      startTwo(out);
    }
    return out;
  }

  function wheel(e) {
    const delta = wheelDelta(e);
    if (!delta) return [];
    if (e.shiftKey && caps.rotate) {
      return [{ type: 'rotate', delta: Math.sign(delta) * opts.wheelRotateDeg * DEG }];
    }
    return [{ type: 'zoom', factor: Math.exp(-delta * 0.0015), x: e.x, y: e.y }];
  }

  function reset() {
    pointers.clear();
    g = null;
  }

  return {
    down,
    move,
    up: e => release(e, false),
    cancel: e => release(e, true),
    wheel,
    reset,
    setCapabilities,
    setDrawing,
    get activePointers() { return pointers.size; },
  };
}
