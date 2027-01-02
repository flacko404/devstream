import test from 'node:test';
import assert from 'node:assert/strict';
import { createNavigator, SCREENS, TAB_SCREENS, HOME_SCREEN, TOPIC_SCREEN } from '../www/js/navigation.js';

function historyScreens(nav) {
  return nav.getHistory().map((route) => route.screen);
}

test('starts on Home with empty history', () => {
  const nav = createNavigator();
  assert.equal(nav.getScreen(), HOME_SCREEN);
  assert.deepEqual(nav.getParams(), {});
  assert.deepEqual(nav.getHistory(), []);
  assert.equal(nav.canGoBack(), false);
  assert.equal(nav.canGoHome(), false);
});

test('navigate switches screen and records the previous one', () => {
  const nav = createNavigator();
  assert.equal(nav.navigate('explore'), true);
  assert.equal(nav.getScreen(), 'explore');
  assert.deepEqual(historyScreens(nav), ['home']);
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
  assert.deepEqual(historyScreens(nav), ['home', 'explore', 'search']);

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
  assert.deepEqual(historyScreens(nav), ['home', 'explore']);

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

test('topic routes carry params and back returns to the topics list', () => {
  const nav = createNavigator();
  nav.navigate('explore');
  assert.equal(nav.navigate(TOPIC_SCREEN, { slug: 'javascript', title: 'JavaScript' }), true);
  assert.equal(nav.getScreen(), 'topic');
  assert.deepEqual(nav.getParams(), { slug: 'javascript', title: 'JavaScript' });

  assert.equal(nav.navigate(TOPIC_SCREEN, { slug: 'javascript', title: 'JavaScript' }), false);
  assert.equal(nav.navigate(TOPIC_SCREEN, { slug: 'python', title: 'Python' }), true);
  assert.deepEqual(historyScreens(nav), ['home', 'explore', 'topic']);
  assert.deepEqual(nav.getHistory()[2].params, { slug: 'javascript', title: 'JavaScript' });

  assert.equal(nav.back(), 'topic');
  assert.deepEqual(nav.getParams(), { slug: 'javascript', title: 'JavaScript' });
  assert.equal(nav.back(), 'explore');
  assert.deepEqual(nav.getParams(), {});
  assert.equal(nav.back(), 'home');
});

test('returned params are copies so callers cannot mutate navigator state', () => {
  const nav = createNavigator();
  nav.navigate('topic', { slug: 'css' });
  const params = nav.getParams();
  params.slug = 'changed';
  assert.deepEqual(nav.getParams(), { slug: 'css' });
  const state = nav.getState();
  state.params.slug = 'mutated';
  assert.deepEqual(nav.getParams(), { slug: 'css' });
});

test('goHome resets topic params and history', () => {
  const nav = createNavigator();
  nav.navigate('explore');
  nav.navigate('topic', { slug: 'ai', title: 'AI' });
  assert.equal(nav.goHome(), true);
  assert.equal(nav.getScreen(), 'home');
  assert.deepEqual(nav.getParams(), {});
  assert.deepEqual(nav.getHistory(), []);
});

test('SCREENS includes the five tabs plus the topic sub-screen', () => {
  assert.deepEqual(TAB_SCREENS, ['home', 'explore', 'search', 'bookmarks', 'settings']);
  assert.deepEqual(SCREENS, ['home', 'explore', 'search', 'bookmarks', 'settings', 'topic']);
  assert.equal(HOME_SCREEN, 'home');
});
