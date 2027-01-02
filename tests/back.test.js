import test from 'node:test';
import assert from 'node:assert/strict';
import { createNavigator } from '../www/js/navigation.js';
import { createOverlayManager } from '../www/js/overlays.js';
import { BACK_ACTIONS, handleBack, resolveBack } from '../www/js/back.js';

function setup({ initial } = {}) {
  const navigator = createNavigator(initial ? { initial } : undefined);
  const overlays = createOverlayManager();
  let minimized = 0;
  const minimize = () => {
    minimized += 1;
  };
  return {
    navigator,
    overlays,
    minimize,
    pressBack: () => handleBack({ overlays, navigator, minimize }),
    minimizedCount: () => minimized,
  };
}

test('back on Home with no overlay and no history minimizes the app', () => {
  const app = setup();
  assert.equal(app.pressBack(), BACK_ACTIONS.MINIMIZE);
  assert.equal(app.minimizedCount(), 1);
  assert.equal(app.navigator.getScreen(), 'home');
});

test('back closes an open dialog before anything else', () => {
  const app = setup();
  app.navigator.navigate('explore');
  app.navigator.navigate('settings');
  app.overlays.open('about');

  assert.equal(app.pressBack(), BACK_ACTIONS.CLOSE_OVERLAY);
  assert.equal(app.overlays.hasOpen(), false);
  assert.equal(app.navigator.getScreen(), 'settings');
  assert.deepEqual(app.navigator.getHistory().map((r) => r.screen), ['home', 'explore']);
  assert.equal(app.minimizedCount(), 0);
});

test('back closes stacked overlays one at a time', () => {
  const app = setup();
  app.overlays.open('about');
  app.overlays.open('filters');

  assert.equal(app.pressBack(), BACK_ACTIONS.CLOSE_OVERLAY);
  assert.deepEqual(app.overlays.getOpen(), ['about']);
  assert.equal(app.pressBack(), BACK_ACTIONS.CLOSE_OVERLAY);
  assert.equal(app.overlays.hasOpen(), false);
  assert.equal(app.pressBack(), BACK_ACTIONS.MINIMIZE);
});

test('back goes to the previous screen when history exists', () => {
  const app = setup();
  app.navigator.navigate('explore');
  app.navigator.navigate('search');

  assert.equal(app.pressBack(), BACK_ACTIONS.GO_BACK);
  assert.equal(app.navigator.getScreen(), 'explore');
  assert.deepEqual(app.navigator.getHistory().map((r) => r.screen), ['home']);
  assert.equal(app.minimizedCount(), 0);
});

test('back returns to Home when on another screen with no history', () => {
  const app = setup({ initial: 'settings' });
  assert.equal(app.navigator.getScreen(), 'settings');
  assert.equal(app.navigator.getHistory().length, 0);

  assert.equal(app.pressBack(), BACK_ACTIONS.GO_HOME);
  assert.equal(app.navigator.getScreen(), 'home');
  assert.deepEqual(app.navigator.getHistory(), []);
  assert.equal(app.minimizedCount(), 0);
});

test('minimize only happens on Home after history is exhausted', () => {
  const app = setup();
  app.navigator.navigate('explore');
  app.navigator.navigate('settings');

  assert.equal(app.pressBack(), BACK_ACTIONS.GO_BACK);
  assert.equal(app.navigator.getScreen(), 'explore');
  assert.equal(app.pressBack(), BACK_ACTIONS.GO_BACK);
  assert.equal(app.navigator.getScreen(), 'home');
  assert.equal(app.minimizedCount(), 0);
  assert.equal(app.pressBack(), BACK_ACTIONS.MINIMIZE);
  assert.equal(app.minimizedCount(), 1);
});

test('back retraces a path that revisits Home via the tab bar', () => {
  const app = setup();
  app.navigator.navigate('explore');
  app.navigator.navigate('home');

  assert.equal(app.pressBack(), BACK_ACTIONS.GO_BACK);
  assert.equal(app.navigator.getScreen(), 'explore');
  assert.equal(app.pressBack(), BACK_ACTIONS.GO_BACK);
  assert.equal(app.navigator.getScreen(), 'home');
  assert.equal(app.pressBack(), BACK_ACTIONS.MINIMIZE);
});

test('resolveBack reports what would happen without changing state', () => {
  const app = setup();
  app.navigator.navigate('settings');
  app.overlays.open('about');

  assert.deepEqual(resolveBack(app), { action: 'close-overlay', overlay: 'about' });
  assert.equal(app.overlays.hasOpen(), true);

  app.overlays.closeTop();
  assert.deepEqual(resolveBack(app), { action: 'go-back', screen: 'home' });
  assert.equal(app.navigator.getScreen(), 'settings');

  app.navigator.back();
  assert.deepEqual(resolveBack(app), { action: 'minimize' });
});

test('handleBack works without a minimize callback', () => {
  const navigator = createNavigator();
  const overlays = createOverlayManager();
  assert.equal(handleBack({ overlays, navigator }), BACK_ACTIONS.MINIMIZE);
});

test('back from a topic: overlay first, then topic route, then Explore, then Home', () => {
  const app = setup();
  app.navigator.navigate('explore');
  app.navigator.navigate('topic', { slug: 'javascript', title: 'JavaScript' });
  app.overlays.open('about');

  assert.equal(app.pressBack(), BACK_ACTIONS.CLOSE_OVERLAY);
  assert.equal(app.navigator.getScreen(), 'topic');

  assert.equal(app.pressBack(), BACK_ACTIONS.GO_BACK);
  assert.equal(app.navigator.getScreen(), 'explore');
  assert.equal(app.pressBack(), BACK_ACTIONS.GO_BACK);
  assert.equal(app.navigator.getScreen(), 'home');
  assert.equal(app.pressBack(), BACK_ACTIONS.MINIMIZE);
  assert.equal(app.minimizedCount(), 1);
});

test('full back-button sequence follows the documented priority order', () => {
  const app = setup();
  const trace = [];

  app.navigator.navigate('explore');
  app.navigator.navigate('bookmarks');
  app.overlays.open('about');
  app.overlays.open('confirm');

  trace.push([app.pressBack(), app.navigator.getScreen(), app.overlays.getOpen().join(',')]);
  trace.push([app.pressBack(), app.navigator.getScreen(), app.overlays.getOpen().join(',')]);
  trace.push([app.pressBack(), app.navigator.getScreen(), app.navigator.getHistory().map((r) => r.screen).join(',')]);
  trace.push([app.pressBack(), app.navigator.getScreen(), app.navigator.getHistory().map((r) => r.screen).join(',')]);
  trace.push([app.pressBack(), app.navigator.getScreen(), app.minimizedCount()]);

  assert.deepEqual(trace, [
    ['close-overlay', 'bookmarks', 'about'],
    ['close-overlay', 'bookmarks', ''],
    ['go-back', 'explore', 'home'],
    ['go-back', 'home', ''],
    ['minimize', 'home', 1],
  ]);
});
