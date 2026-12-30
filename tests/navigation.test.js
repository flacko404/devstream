import test from 'node:test';
import assert from 'node:assert/strict';
import { createNavigator, SCREENS, HOME_SCREEN } from '../www/js/navigation.js';

test('starts on Home with empty history', () => {
  const nav = createNavigator();
  assert.equal(nav.getScreen(), HOME_SCREEN);
  assert.deepEqual(nav.getHistory(), []);
  assert.equal(nav.canGoBack(), false);
  assert.equal(nav.canGoHome(), false);
});

test('navigate switches screen and records the previous one', () => {
  const nav = createNavigator();
  assert.equal(nav.navigate('explore'), true);
  assert.equal(nav.getScreen(), 'explore');
  assert.deepEqual(nav.getHistory(), ['home']);
  assert.equal(nav.canGoBack(), true);
  assert.equal(nav.canGoHome(), true);
});

test('navigate ignores the current screen and unknown screens', () => {
  const nav = createNavigator();
  assert.equal(nav.navigate('home'), false);
  assert.equal(nav.navigate('nope'), false);
  assert.deepEqual(nav.getHistory(), []);
  assert.equal(nav.getScreen(), 'home');
});

test('back pops history in reverse order', () => {
  const nav = createNavigator();
  nav.navigate('explore');
  nav.navigate('search');
  nav.navigate('settings');
  assert.deepEqual(nav.getHistory(), ['home', 'explore', 'search']);

  assert.equal(nav.back(), 'search');
  assert.equal(nav.getScreen(), 'search');
  assert.equal(nav.back(), 'explore');
  assert.equal(nav.back(), 'home');
  assert.equal(nav.back(), null);
  assert.equal(nav.getScreen(), 'home');
  assert.deepEqual(nav.getHistory(), []);
});

test('visiting a screen again still records history so back retraces the path', () => {
  const nav = createNavigator();
  nav.navigate('explore');
  nav.navigate('home');
  assert.equal(nav.getScreen(), 'home');
  assert.deepEqual(nav.getHistory(), ['home', 'explore']);

  assert.equal(nav.back(), 'explore');
  assert.equal(nav.getScreen(), 'explore');
});

test('goHome returns to Home and clears history', () => {
  const nav = createNavigator();
  nav.navigate('explore');
  nav.navigate('settings');
  assert.equal(nav.goHome(), true);
  assert.equal(nav.getScreen(), 'home');
  assert.deepEqual(nav.getHistory(), []);
  assert.equal(nav.canGoBack(), false);
});

test('goHome does nothing when already at Home with no history', () => {
  const nav = createNavigator();
  assert.equal(nav.goHome(), false);
});

test('subscribers receive state and can unsubscribe', () => {
  const nav = createNavigator();
  const seen = [];
  const unsubscribe = nav.subscribe((state) => seen.push(state.screen));

  nav.navigate('bookmarks');
  nav.navigate('settings');
  nav.back();
  unsubscribe();
  nav.navigate('search');

  assert.deepEqual(seen, ['home', 'bookmarks', 'settings', 'bookmarks']);
});

test('supports a custom screen list and rejects a home outside it', () => {
  const nav = createNavigator({ screens: ['home', 'profile'], home: 'home' });
  assert.equal(nav.navigate('profile'), true);
  assert.equal(nav.navigate('settings'), false);
  assert.equal(nav.back(), 'home');

  assert.throws(() => createNavigator({ screens: ['a', 'b'], home: 'home' }));
});

test('can start on a non-Home screen with no history', () => {
  const nav = createNavigator({ initial: 'settings' });
  assert.equal(nav.getScreen(), 'settings');
  assert.equal(nav.getHome(), 'home');
  assert.equal(nav.canGoBack(), false);
  assert.equal(nav.canGoHome(), true);
  assert.equal(nav.goHome(), true);
  assert.equal(nav.getScreen(), 'home');
  assert.throws(() => createNavigator({ initial: 'missing' }));
});

test('SCREENS lists the five Phase 1 tabs', () => {
  assert.deepEqual(SCREENS, ['home', 'explore', 'search', 'bookmarks', 'settings']);
  assert.equal(HOME_SCREEN, 'home');
});
