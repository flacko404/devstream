import test from 'node:test';
import assert from 'node:assert/strict';
import { createOverlayManager } from '../www/js/overlays.js';

test('starts with nothing open', () => {
  const overlays = createOverlayManager();
  assert.equal(overlays.hasOpen(), false);
  assert.equal(overlays.top(), null);
  assert.deepEqual(overlays.getOpen(), []);
  assert.equal(overlays.closeTop(), null);
});

test('opens and closes overlays as a LIFO stack', () => {
  const overlays = createOverlayManager();
  assert.equal(overlays.open('about'), true);
  assert.equal(overlays.open('filters'), true);
  assert.deepEqual(overlays.getOpen(), ['about', 'filters']);
  assert.equal(overlays.top(), 'filters');
  assert.equal(overlays.isOpen('about'), true);

  assert.equal(overlays.closeTop(), 'filters');
  assert.equal(overlays.top(), 'about');
  assert.equal(overlays.closeTop(), 'about');
  assert.equal(overlays.hasOpen(), false);
});

test('opening an already open overlay or an empty id is ignored', () => {
  const overlays = createOverlayManager();
  overlays.open('about');
  assert.equal(overlays.open('about'), false);
  assert.equal(overlays.open(''), false);
  assert.equal(overlays.open(null), false);
  assert.deepEqual(overlays.getOpen(), ['about']);
});

test('close(id) removes a specific overlay and reports whether it existed', () => {
  const overlays = createOverlayManager();
  overlays.open('about');
  overlays.open('filters');
  assert.equal(overlays.close('about'), true);
  assert.equal(overlays.close('about'), false);
  assert.deepEqual(overlays.getOpen(), ['filters']);
});

test('subscribers get initial and updated state and can unsubscribe', () => {
  const overlays = createOverlayManager();
  const seen = [];
  const unsubscribe = overlays.subscribe((state) => seen.push(state.open.join(',')));

  overlays.open('about');
  overlays.open('filters');
  overlays.closeTop();
  unsubscribe();
  overlays.closeTop();

  assert.deepEqual(seen, ['', 'about', 'about,filters', 'about']);
});
