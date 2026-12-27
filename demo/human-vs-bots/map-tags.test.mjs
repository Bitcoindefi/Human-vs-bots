import assert from 'node:assert/strict';
import test from 'node:test';

import { createMarks, flagTall, pickTagSpot } from './map-tags.js';

const tag = { w: 100, h: 20, spots: { above: { x: 0, y: 0 }, below: { x: 0, y: 100 }, roof: { x: 0, y: 30 } } };

test('a tag stands above its city unless that hides a unit', () => {
  assert.equal(pickTagSpot(tag), 'above');
  const behind = { x: 60, y: -20, w: 30, h: 40 };
  assert.equal(pickTagSpot({ ...tag, units: [behind] }), 'below');
  // Units behind and in front: the tag goes over the roofs.
  assert.equal(pickTagSpot({ ...tag, units: [behind, { x: 10, y: 90, w: 60, h: 40 }] }), 'roof');
});

test('the flag of a hex gets a taller pole rather than lie on the name of a city', () => {
  const city = (x, y, idle = false) => ({ at: { x, y, scale: 40, visible: true }, name: 'Haven', idle });
  const flag = { text: 'SETTLE HERE', left: true };
  // The name in front of the city, at the height of the words.
  assert.equal(flagTall({ x: 200, y: 300 }, flag, [city(90, 230)]), true);
  // The same city with the words on the other side, one further up, and none.
  assert.equal(flagTall({ x: 200, y: 300 }, { ...flag, left: false }, [city(90, 230)]), false);
  assert.equal(flagTall({ x: 200, y: 300 }, flag, [city(90, 120)]), false);
  assert.equal(flagTall({ x: 200, y: 300 }, flag, []), false);
  // One with nothing to do has a longer tag, and one off the board has none.
  assert.equal(flagTall({ x: 200, y: 300 }, { ...flag, left: false }, [city(130, 230, true)]), true);
  assert.equal(flagTall({ x: 200, y: 300 }, flag, [{ ...city(90, 230), at: null }]), false);
});

test('a tag does not jump for a small gain', () => {
  const sliver = { x: 95, y: 0, w: 30, h: 20 };
  assert.equal(pickTagSpot({ ...tag, units: [sliver], current: 'above' }), 'above');
  assert.equal(pickTagSpot({ ...tag, current: 'below' }), 'below');
  assert.equal(pickTagSpot({ ...tag, spots: {} }), null);
});

// A host that only remembers what was put in it.
function paper() {
  const made = tag => {
    const node = { tag, className: '', textContent: '', style: {}, children: [], append(...kids) { for (const kid of kids) { kid.parent = node; node.children.push(kid); } }, remove() { node.parent.children = node.parent.children.filter(kid => kid !== node); } };
    // Anything written as markup is a mistake.
    Object.defineProperty(node, 'innerHTML', { set() { throw new Error('the words of the player are text'); } });
    return node;
  };
  return { host: made('host'), document: { createElement: made } };
}

test('signs and flags of the player: words only as text, and off the board when they are gone', () => {
  const { host, document } = paper();
  const before = globalThis.document;
  globalThis.document = document;
  try {
    const marks = createMarks(host);
    const anchor = (scale, visible = true) => (q, r) => ({ x: q * 100, y: r * 100, scale, visible });
    const list = [{ q: 1, r: 2, text: '<img src=x onerror=alert(1)>' }, { q: 3, r: 1, text: '', flag: true }];
    marks.update(list, anchor(60));
    assert.deepEqual(host.children.map(node => node.className), ['cartel', 'banderin mudo']);
    assert.equal(host.children[0].children[0].textContent, '<img src=x onerror=alert(1)>');
    const { transform } = host.children[0].style;
    marks.update(list, anchor(60));
    assert.equal(host.children.length, 2);
    assert.equal(host.children[0].style.transform, transform);
    marks.update(list, anchor(20));
    assert.ok(host.children.every(node => node.className.includes('lejos')));
    // Over the tag of a city there is only room for the post.
    marks.update([{ q: 1, r: 0, text: 'Paso' }], anchor(40), [{ q: 1, r: 1, name: 'Haven' }]);
    assert.ok(!host.children[0].className.includes('lejos'));
    marks.update([{ q: 1, r: 0, text: 'Paso' }], (q, r) => ({ x: 100, y: 100 + r * 50, scale: 40, visible: true }), [{ q: 1, r: 1, name: 'Haven' }]);
    assert.ok(host.children[0].className.includes('lejos'));
    // The tag of an idle city is longer: it says so.
    const beside = (q, r) => ({ x: q * 95, y: 100 + r * 50, scale: 40, visible: true });
    for (const idle of [false, true]) {
      marks.update([{ q: 1, r: 0, text: 'Paso' }], beside, [{ q: 0, r: 1, name: 'Haven', idle }]);
      assert.equal(host.children[0].className.includes('lejos'), idle);
    }
    // The words change; the other one was taken down.
    marks.update([{ q: 1, r: 2, text: 'Paso' }], anchor(60));
    assert.deepEqual(host.children.map(node => node.children[0].textContent), ['Paso']);
    marks.update([{ q: 1, r: 2, text: 'Paso' }], anchor(60, false));
    assert.equal(host.children.length, 0);
  } finally {
    globalThis.document = before;
  }
});
