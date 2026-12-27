// Draws the mounted portraits (retratos.js) with the renderer of the board: one
// at most in each frame, on a picture of its own that is read back without
// waiting and shown in the canvas of the card. The board never notices: every
// setting touched is put back. Loaded by render3d.js and nobody else.

import * as THREE from 'three';

import { createFilter } from './filtro.js';
import { rad } from './hecho.js';
import { boardModels } from './models3d.js';
import { desk } from './retratos.js';
import { figureOf } from './sujetos.js';

const IN_FLIGHT = 3; // pictures on their way back from the graphics card
const UP = new THREE.Vector3(0, 1, 0);

// One light for all: a high key from the left, little fill, a rim from behind.
// They follow the camera, so every face is shaded from the same side.
export function createStudio() {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(20, 1, 0.05, 60);
  const sky = new THREE.HemisphereLight('#dbeafe', '#6a604c', 1.35);
  const keyLight = new THREE.DirectionalLight('#fff4e0', 2.5);
  const rim = new THREE.DirectionalLight('#cfe2ff', 0.9);
  scene.add(sky, keyLight, keyLight.target, rim, rim.target);
  const target = new THREE.Vector3();
  const right = new THREE.Vector3();
  const back = new THREE.Vector3();
  let onStage = null;

  return {
    scene,
    camera,
    stage(figure, alarm) {
      if (onStage !== figure.group) {
        if (onStage) scene.remove(onStage);
        scene.add(figure.group);
        onStage = figure.group;
      }
      const { at, half, fov, yaw, pitch, deep = 3 * half } = figure.frame;
      const away = half / Math.tan(rad(fov / 2));
      target.set(...at);
      back.set(Math.sin(rad(yaw)) * Math.cos(rad(pitch)), Math.sin(rad(pitch)), Math.cos(rad(yaw)) * Math.cos(rad(pitch)));
      camera.fov = fov;
      camera.near = Math.max(0.02, away - deep);
      camera.far = away + deep;
      camera.position.copy(target).addScaledVector(back, away);
      camera.lookAt(target);
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld(true);
      right.crossVectors(UP, back).normalize();
      keyLight.position.copy(target).addScaledVector(right, -2.6).addScaledVector(UP, 3).addScaledVector(back, 2.6);
      rim.position.copy(target).addScaledVector(right, 3).addScaledVector(UP, 1).addScaledVector(back, -2);
      keyLight.target.position.copy(target);
      rim.target.position.copy(target);
      keyLight.color.set(alarm ? '#ffb38a' : '#fff4e0');
      sky.intensity = alarm ? 0.9 : 1.35;
    },
  };
}

function createPress(renderer) {
  const gl = renderer.getContext();
  const studio = createStudio();
  const filter = createFilter();
  const pictures = new Map(); // side in pixels -> the figure, before the print
  const prints = new Map(); // side in pixels -> the print, before it is read
  const figures = new Map();
  const jobs = [];
  const free = [];
  const clear = new THREE.Color();
  let lib = null;

  function target(map, side, options) {
    if (!map.has(side)) {
      // The sizes in use at a time are few: two cards and the list.
      if (map.size >= 6) {
        const [oldest, stale] = map.entries().next().value;
        stale.dispose();
        map.delete(oldest);
      }
      map.set(side, new THREE.WebGLRenderTarget(side, side, options()));
    }
    return map.get(side);
  }
  const pictureOf = side => target(pictures, side, () => ({ type: THREE.UnsignedByteType, colorSpace: THREE.SRGBColorSpace, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthTexture: new THREE.DepthTexture(side, side, THREE.UnsignedIntType) }));
  const printOf = side => target(prints, side, () => ({ type: THREE.UnsignedByteType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false }));

  function figureFor(subject) {
    const now = boardModels();
    if (now !== lib) { // another board: its models are other copies
      figures.clear();
      lib = now;
    }
    if (!figures.has(subject)) {
      const figure = figureOf(subject, lib);
      if (!figure) return null;
      figures.set(subject, figure);
      // A city changes its face with every building: the old ones go.
      const towns = [...figures.keys()].filter(name => name.startsWith('city-') || name.startsWith('place-'));
      if (towns.length > 10) {
        figures.get(towns[0]).group.traverse(node => { if (node.isMesh) node.geometry.dispose(); });
        figures.delete(towns[0]);
      }
    }
    return figures.get(subject);
  }

  // Everything the board had set, taken back after the drawing.
  function borrow(work) {
    const { autoClear, localClippingEnabled } = renderer;
    const shadows = renderer.shadowMap.needsUpdate;
    const into = renderer.getRenderTarget();
    const alpha = renderer.getClearAlpha();
    renderer.getClearColor(clear);
    const { calls, triangles, points, lines } = renderer.info.render;
    renderer.shadowMap.needsUpdate = false;
    renderer.localClippingEnabled = true;
    renderer.autoClear = true;
    renderer.setClearColor(0x000000, 0);
    try {
      work();
    } finally {
      renderer.setRenderTarget(into);
      renderer.setClearColor(clear, alpha);
      renderer.autoClear = autoClear;
      renderer.localClippingEnabled = localClippingEnabled;
      renderer.shadowMap.needsUpdate = shadows;
      Object.assign(renderer.info.render, { calls, triangles, points, lines });
    }
  }

  // Starts reading the print: the picture arrives a frame or two later.
  function send(order) {
    const { size } = order;
    const job = free.pop() || { buffer: gl.createBuffer(), bytes: 0, size: 0, pixels: null };
    const bytes = size * size * 4;
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, job.buffer);
    if (job.bytes !== bytes) gl.bufferData(gl.PIXEL_PACK_BUFFER, bytes, gl.STREAM_READ);
    job.bytes = bytes;
    gl.readPixels(0, 0, size, size, gl.RGBA, gl.UNSIGNED_BYTE, 0);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    if (job.size !== size) job.pixels = new ImageData(size, size);
    job.size = size;
    job.fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    jobs.push(Object.assign(job, { order }));
  }

  return {
    get waiting() { return jobs.length > 0; },
    get full() { return jobs.length >= IN_FLIGHT; },
    /** Shows the pictures that have arrived. */
    collect() {
      while (jobs.length) {
        const job = jobs[0];
        const status = gl.clientWaitSync(job.fence, gl.SYNC_FLUSH_COMMANDS_BIT, 0);
        if (status === gl.TIMEOUT_EXPIRED) return;
        jobs.shift();
        gl.deleteSync(job.fence);
        gl.bindBuffer(gl.PIXEL_PACK_BUFFER, job.buffer);
        gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, job.pixels.data);
        gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
        job.order.slot.show(job.pixels, job.order);
        job.order = null;
        free.push(job);
      }
    },
    /** Draws what `order` asks for; false while the board has not loaded that model. */
    draw(order) {
      const { slot, subject, mood, seconds, progress, size, sharp } = order;
      const figure = figureFor(subject);
      if (!figure) return false;
      figure.pose(mood, seconds, progress);
      const picture = pictureOf(size * (sharp ? 2 : 1));
      const print = printOf(size);
      const lit = figure.eye ? figure.eye(mood, seconds) : true;
      studio.stage(figure, figure.alarm?.(mood));
      filter.set(picture, figure, { size, css: slot.px, camera: studio.camera, seconds, eye: lit === false ? 'off' : mood === 'think' ? 'amber' : 'red' });
      borrow(() => {
        renderer.setRenderTarget(picture);
        renderer.render(studio.scene, studio.camera);
        renderer.setRenderTarget(print);
        renderer.render(filter.scene, filter.camera);
        send(order);
      });
      return true;
    },
    dispose() {
      for (const map of [pictures, prints]) for (const t of map.values()) { t.depthTexture?.dispose(); t.dispose(); }
      filter.dispose();
      for (const job of [...jobs, ...free]) gl.deleteBuffer(job.buffer);
      jobs.length = 0;
    },
  };
}

let press = null;
let board = null;

function leave() {
  board?.domElement.removeEventListener('webglcontextlost', leave);
  press = null;
  board = null;
  desk.painter = null;
}

function step(now) {
  if (!press || board.getContext().isContextLost()) return;
  press.collect();
  if (press.full) return;
  const order = desk.next(now);
  if (order && !press.draw(order)) order.slot.wait(now);
}

/** Draws one of the mounted portraits, the one that has waited longest. render3d.js calls it at the end of every frame. */
export function paint(renderer, now) {
  if (board !== renderer) {
    leave();
    board = renderer;
    press = createPress(renderer);
    board.domElement.addEventListener('webglcontextlost', leave);
    // Between frames of the board (it stops when nothing moves) the desk asks
    // for the drawings that are due.
    desk.painter = { step, get waiting() { return press?.waiting; } };
  }
  desk.painted(now);
  step(now);
}
