// The hour of the day on the 3D board. A turn is a day: the morning comes in with
// it, the light goes gold as the player's people run out of things to do, and it is
// night while the others play, with the windows lit. The paper of the unknown, the
// borders and the marks on the ground take no light, so none of the colours that
// say something ever changes. Imported only by render3d.js.
//
// It never blinks: the light goes from one hour to another at its own pace, and
// when days are closed one after another the nights get shallow. The sun stays on
// one side and the shadows only lean, or half the board would jump at every dawn.

import * as THREE from 'three';
import { sky } from './vida3d.js';

const look = (sun, power, dir, up, down, air, night) => ({ sun: new THREE.Color(sun), power, dir: new THREE.Vector3(...dir).normalize(), up: new THREE.Color(up), down: new THREE.Color(down), air, night });
const HOURS = [
  [0, look('#ffe6c4', 1.9, [-0.3, 1, 0.5], '#d9e8ff', '#4a4438', 1.42, 0)],
  [0.35, look('#fff3dc', 2.05, [-0.42, 1.06, 0.4], '#dbeafe', '#4a4232', 1.42, 0)],
  [1, look('#ffc98a', 2.15, [-0.66, 0.88, 0.3], '#efe0d8', '#54432f', 1.36, 0.22)],
  [2, look('#a9bcf2', 1.2, [-0.55, 0.98, 0.42], '#aabce6', '#343a4c', 1.24, 1)],
];
/** With motion off it is always the same clear hour. */
export const NOON = 0.35;
const TO_NIGHT = 2700; // ms from the last order to the dead of night
const TO_DAY = 1700;
const DRIFT = 1500; // along the day, for all of it
const SOON = 7000; // two nights closer than this: the second one is only dusk
const DUSK = 1.35;

/** The light at an hour (0 to 2), written on `out`. */
export function lightAt(hour, out) {
  const i = Math.max(1, HOURS.findIndex(([h]) => h >= hour));
  const [from, a] = HOURS[i - 1];
  const [to, b] = HOURS[i];
  const t = Math.min(1, Math.max(0, (hour - from) / (to - from)));
  out.sun.copy(a.sun).lerp(b.sun, t);
  out.up.copy(a.up).lerp(b.up, t);
  out.down.copy(a.down).lerp(b.down, t);
  out.dir.copy(a.dir).lerp(b.dir, t).normalize();
  for (const name of ['power', 'air', 'night']) out[name] = a[name] + (b[name] - a[name]) * t;
  return out;
}

const fresh = () => look('#ffffff', 0, [0, 1, 0], '#ffffff', '#ffffff', 0, 0);

/** turns: whether the sun may lean (its shadows are drawn again as it does). */
export function createDaylight({ sun, hemi, turns = true }) {
  const now = fresh();
  const from = fresh();
  const to = fresh();
  let hour = null; // where it is going
  let start = 0;
  let ms = 1;
  let going = false;
  let lastNight = -Infinity;
  let radius = 40;

  function copy(a, b) {
    for (const name of ['sun', 'up', 'down', 'dir']) a[name].copy(b[name]);
    for (const name of ['power', 'air', 'night']) a[name] = b[name];
  }
  function apply(leans) {
    sun.color.copy(now.sun);
    sun.intensity = now.power;
    hemi.color.copy(now.up);
    hemi.groundColor.copy(now.down);
    hemi.intensity = now.air;
    sky.uNight.value = now.night;
    if (leans) sun.position.copy(sun.target.position).addScaledVector(now.dir, radius);
  }

  return {
    /** True while it changes: the shadows go with it. */
    get moving() { return going; },
    /** A new board: the sun over it, where it is now. */
    aim() { apply(true); },
    update(wanted, time, on) {
      let next = on ? wanted : NOON;
      // Few steps along the day: one order more does not move the sun.
      if (next < 2) next = Math.round(next * 8) / 8;
      if (next !== hour) {
        const night = next >= 2;
        const first = hour === null;
        if (night) {
          if (time - lastNight < SOON) next = DUSK;
          lastNight = time;
        }
        const dawn = hour >= DUSK && !night;
        hour = night ? wanted : next;
        copy(from, now);
        lightAt(next, to);
        start = time;
        ms = first || !on ? 0 : night ? TO_NIGHT : dawn ? TO_DAY : DRIFT;
        going = true;
      }
      if (!going) return;
      const t = ms > 0 ? Math.min(1, (time - start) / ms) : 1;
      const k = t * t * (3 - 2 * t);
      now.sun.copy(from.sun).lerp(to.sun, k);
      now.up.copy(from.up).lerp(to.up, k);
      now.down.copy(from.down).lerp(to.down, k);
      now.dir.copy(from.dir).lerp(to.dir, k).normalize();
      for (const name of ['power', 'air', 'night']) now[name] = from[name] + (to[name] - from[name]) * k;
      apply(turns || ms === 0);
      if (t >= 1) going = false;
    },
  };
}
