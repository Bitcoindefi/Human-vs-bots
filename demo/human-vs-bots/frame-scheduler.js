// Render on demand. invalidate() coalesces any number of calls into one
// requestAnimationFrame; nothing runs while idle. Pure: raf, caf and the
// clock are injected, so node tests drive it with a fake raf.
//
// render(info) gets { time, requestedAt, backToBack }: requestedAt is when
// the first invalidate() of this frame came in, and backToBack is true when
// that request arrived within `backToBackMs` of the previous frame (a drag,
// pinch or tween keeps frames running). The 3D perf watchdog samples
// time - requestedAt only for back-to-back frames.

export function createFrameScheduler({ raf, caf = () => {}, render, now = () => 0, backToBackMs = 24 } = {}) {
  if (typeof raf !== 'function') throw new TypeError('raf is required');
  if (typeof render !== 'function') throw new TypeError('render is required');
  let handle = null;
  let requestedAt = 0;
  let lastFrameEnd = -Infinity;
  let disposed = false;
  let frames = 0;
  let requests = 0;

  function frame() {
    handle = null;
    if (disposed) return;
    const time = now();
    const info = { time, requestedAt, backToBack: requestedAt - lastFrameEnd <= backToBackMs };
    try {
      render(info);
    } finally {
      frames += 1;
      lastFrameEnd = now();
    }
  }

  return {
    invalidate() {
      if (disposed || handle !== null) return false;
      requestedAt = now();
      requests += 1;
      handle = raf(frame);
      if (handle === undefined) handle = true;
      return true;
    },
    // Render right now (used once after a renderer switch), cancelling any
    // pending frame so the same state is not drawn twice.
    flush() {
      if (disposed) return;
      if (handle !== null && handle !== true) caf(handle);
      handle = null;
      requestedAt = now();
      frame();
    },
    dispose() {
      disposed = true;
      if (handle !== null && handle !== true) caf(handle);
      handle = null;
    },
    get pending() { return handle !== null; },
    get frameCount() { return frames; },
    get requestCount() { return requests; },
  };
}
