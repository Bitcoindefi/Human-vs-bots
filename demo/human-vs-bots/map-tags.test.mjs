import assert from 'node:assert/strict';
import test from 'node:test';

import { pickTagSpot } from './map-tags.js';

const tag = { w: 100, h: 20, spots: { above: { x: 0, y: 0 }, below: { x: 0, y: 100 }, roof: { x: 0, y: 30 } } };

test('a tag stands above its city unless that hides a unit', () => {
  assert.equal(pickTagSpot(tag), 'above');
  const behind = { x: 60, y: -20, w: 30, h: 40 };
  assert.equal(pickTagSpot({ ...tag, units: [behind] }), 'below');
  // Units behind and in front: the tag goes over the roofs.
  assert.equal(pickTagSpot({ ...tag, units: [behind, { x: 10, y: 90, w: 60, h: 40 }] }), 'roof');
});

test('a tag does not jump for a small gain', () => {
  const sliver = { x: 95, y: 0, w: 30, h: 20 };
  assert.equal(pickTagSpot({ ...tag, units: [sliver], current: 'above' }), 'above');
  assert.equal(pickTagSpot({ ...tag, current: 'below' }), 'below');
  assert.equal(pickTagSpot({ ...tag, spots: {} }), null);
});
