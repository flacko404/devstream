import { createStorage } from './storage.js';
import { createThemeManager } from './theme.js';
import { createNavigator, TOPIC_SCREEN } from './navigation.js';
import { createOverlayManager } from './overlays.js';
import { handleBack, BACK_ACTIONS } from './back.js';
import { openDatabase, DatabaseVersionError } from './data/db.js';
import { createArticleCache } from './data/article-cache.js';
import { createSettingsStore } from './data/settings.js';
import { createHttpClient } from './api/http.js';
import { createDevtoClient } from './api/devto.js';
import { createFeedController } from './services/feed.js';
import { createSearchSession } from './services/search.js';
import { runDiagnostics } from './services/diagnostics.js';
import { TOPICS, findTopic } from './topics.js';
import {
  renderArticleList,
  renderEmptyState,
  renderSkeletons,
} from './ui/articles.js';
import { describeStatus } from './ui/status.js';

const THEME_LABELS = {
  light: 'Switch to dark theme',
  dark: 'Switch to light theme',
};

function getNativeApp() {
  try {
    return window.Capacitor && window.Capacitor.Plugins
      ? window.Capacitor.Plugins.App || null
      : null;
  } catch (error) {
    return null;
  }
}

function getCapacitorHttp() {
  try {
    return window.Capacitor && window.Capacitor.Plugins
      ? window.Capacitor.Plugins.CapacitorHttp || null
      : null;
  } catch (error) {
    return null;
  }
}

function prefersDark() {
  try {
    return typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-color-scheme: dark)').matches;
  } catch (error) {
    return false;
  }
}

function isNetworkOnline() {
  try {
    return !(window.navigator && window.navigator.onLine === false);
  } catch (error) {
    return true;
  }
}

const storage = createStorage();
const theme = createThemeManager({
  storage,
  systemPrefersDark: prefersDark,
  apply(nextTheme) {
    document.documentElement.setAttribute('data-theme', nextTheme);
  },
});

const navigator = createNavigator();
const overlays = createOverlayManager();
const nativeApp = getNativeApp();
const http = createHttpClient({ isOnline: isNetworkOnline });
const devto = createDevtoClient({ http });

/* ---------------------------------------------------------------- Theme */

const themeToggle = document.getElementById('theme-toggle');
const themeOptions = document.querySelectorAll('[data-theme-option]');

themeToggle.addEventListener('click', () => {
  theme.toggle();
});

themeOptions.forEach((button) => {
  button.addEventListener('click', () => {
    theme.set(button.dataset.themeOption);
  });
});

theme.subscribe((currentTheme) => {
  themeToggle.setAttribute('aria-label', THEME_LABELS[currentTheme]);
  themeOptions.forEach((button) => {
    const active = button.dataset.themeOption === currentTheme;
    button.classList.toggle('is-active', active);
    button.setAttribute('aria-pressed', String(active));
  });
});

theme.init();

/* ------------------------------------------------------------- Elements */

const navButtons = document.querySelectorAll('[data-nav]');
const screens = document.querySelectorAll('[data-screen]');
const main = document.getElementById('main');

const banner = document.getElementById('status-banner');
const bannerText = document.getElementById('status-banner-text');
const bannerRetry = document.getElementById('status-banner-retry');

const homeTabs = document.querySelectorAll('[data-feed-tab]');
const homeRefresh = document.getElementById('home-refresh');
const homeNote = document.getElementById('home-note');
const homeFeed = document.getElementById('home-feed');
const homeFooter = document.getElementById('home-footer');

const topicList = document.getElementById('topic-list');
const topicBack = document.getElementById('topic-back');
const topicRefresh = document.getElementById('topic-refresh');
const topicTitle = document.getElementById('topic-title');
const topicNote = document.getElementById('topic-note');
const topicFeed = document.getElementById('topic-feed');
const topicFooter = document.getElementById('topic-footer');

const searchForm = document.getElementById('search-form');
const searchInput = document.getElementById('search-input');
const searchSubmit = document.getElementById('search-submit');
const searchNote = document.getElementById('search-note');
const searchResults = document.getElementById('search-results');
const searchFooter = document.getElementById('search-footer');

const diagnosticsRun = document.getElementById('diagnostics-run');
const diagnosticsCopy = document.getElementById('diagnostics-copy');
const diagnosticsStatus = document.getElementById('diagnostics-status');
const diagnosticsOutput = document.getElementById('diagnostics-output');

/* ----------------------------------------------------------- App state */

let cache = null;
let homeFeeds = null;
let activeHomeTab = 'popular';
let topicController = null;
let topicUnsubscribe = null;
let lastTopicKey = null;
let searchSession = null;
let lastScreen = null;

if (searchSubmit) {
  searchSubmit.disabled = true;
}

/* -------------------------------------------------------- Render helpers */

function renderFeedNote(element, text) {
  if (!element) return;
  element.textContent = text || '';
  element.hidden = !text;
}

function feedNoteText(state) {
  if (state.fromCache && state.items.length > 0) {
    return state.request === 'initial'
      ? 'Showing cached articles · updating…'
      : 'Showing cached articles.';
  }
  if (state.request === 'initial' && state.items.length > 0) {
    return 'Updating…';
  }
  return '';
}

function searchNoteText(state) {
  if (!state.searched && !state.request) {
    return 'Search by keyword, tag or author.';
  }
  if (state.request === 'search') {
    return 'Searching…';
  }
  if (state.mode === 'local') {
    return 'Offline results from locally cached articles.';
  }
  if (state.mode === 'network' && state.items.length > 0) {
    return `Results for “${state.query}”`;
  }
  return '';
}

function renderFeedList(container, state, options = {}) {
  if (!container) return;
  const {
    loading = false,
    emptyTitle = 'No articles found',
    emptyText = 'Try refreshing in a moment.',
    errorTitle = 'Couldn’t load articles',
    errorText = 'Check your connection and try again.',
  } = options;
  const items = Array.isArray(state.items) ? state.items : [];

  if (loading) {
    renderSkeletons(document, container, 3);
    return;
  }
  if (items.length > 0) {
    renderArticleList(document, container, items);
    return;
  }
  if (state.error) {
    renderEmptyState(document, container, {
      icon: '!',
      title: errorTitle,
      text: errorText,
    });
    return;
  }
  renderEmptyState(document, container, { icon: '◌', title: emptyTitle, text: emptyText });
}

function renderFooter(footer, state, onLoadMore) {
  if (!footer) return;
  footer.textContent = '';

  if (state.request === 'more') {
    const loading = document.createElement('p');
    loading.className = 'muted';
    loading.textContent = 'Loading more…';
    footer.appendChild(loading);
    return;
  }

  if (state.hasMore && !state.request) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'button button-secondary button-small';
    button.textContent = 'Load more';
    button.addEventListener('click', onLoadMore);
    footer.appendChild(button);
  }
}

function renderHome(state) {
  if (!homeFeed) return;
  const items = state.items || [];
  const loading =
    (state.request === 'initial' && items.length === 0) ||
    (!state.loaded && !state.offline && !state.error);
  const offlineEmpty = state.offline && items.length === 0;

  renderFeedList(homeFeed, state, {
    loading,
    emptyTitle: offlineEmpty ? 'No cached articles' : 'No articles found',
    emptyText: offlineEmpty
      ? 'Connect to the internet to load articles.'
      : 'Try refreshing in a moment.',
  });
  renderFeedNote(homeNote, feedNoteText(state));
  renderFooter(homeFooter, state, () => {
    const controller = homeFeeds && homeFeeds[activeHomeTab];
    if (controller) controller.loadMore();
  });
  homeFeed.setAttribute('aria-busy', String(Boolean(state.request)));
  if (homeRefresh) {
    homeRefresh.disabled = Boolean(state.request);
  }
}

function renderTopic(state) {
  if (!topicFeed) return;
  const items = state.items || [];
  const loading =
    (state.request === 'initial' && items.length === 0) ||
    (!state.loaded && !state.offline && !state.error);
  const offlineEmpty = state.offline && items.length === 0;

  renderFeedList(topicFeed, state, {
    loading,
    emptyTitle: offlineEmpty ? 'No cached articles for this topic' : 'No articles found',
    emptyText: offlineEmpty
      ? 'Connect to the internet to load articles.'
      : 'Try refreshing in a moment.',
  });
  renderFeedNote(topicNote, feedNoteText(state));
  renderFooter(topicFooter, state, () => {
    if (topicController) topicController.loadMore();
  });
  topicFeed.setAttribute('aria-busy', String(Boolean(state.request)));
  if (topicRefresh) {
    topicRefresh.disabled = Boolean(state.request);
  }
}

function renderSearch(state) {
  if (!searchResults) return;
  const loading = state.request === 'search' && state.items.length === 0;
  const modeLocal = state.mode === 'local';

  renderFeedList(searchResults, state, {
    loading,
    emptyTitle: modeLocal ? 'No cached matches' : state.searched ? 'No results' : 'Search DEV.to',
    emptyText: modeLocal
      ? 'No locally cached articles match this search. Connect to search DEV.to.'
      : state.searched
        ? 'Try different keywords.'
        : 'Find articles by keyword, tag or author.',
    errorTitle: 'Couldn’t search DEV.to',
    errorText: 'Check your connection and try again.',
  });
  renderFeedNote(searchNote, searchNoteText(state));
  renderFooter(searchFooter, state, () => {
    if (searchSession) searchSession.loadMore();
  });
  searchResults.setAttribute('aria-busy', String(Boolean(state.request)));
  if (searchSubmit) {
    searchSubmit.disabled = Boolean(state.request);
  }
}

/* ---------------------------------------------------------------- Topics */

function renderTopics() {
  if (!topicList) return;
  topicList.textContent = '';
  for (const topic of TOPICS) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'topic-item';

    const name = document.createElement('span');
    name.className = 'topic-name';
    name.textContent = topic.name;

    const slug = document.createElement('span');
    slug.className = 'topic-slug';
    slug.textContent = `#${topic.slug}`;

    button.appendChild(name);
    button.appendChild(slug);
    button.addEventListener('click', () => {
      navigator.navigate(TOPIC_SCREEN, { slug: topic.slug, title: topic.name });
    });
    topicList.appendChild(button);
  }
}

function leaveTopic() {
  if (topicUnsubscribe) {
    topicUnsubscribe();
    topicUnsubscribe = null;
  }
  topicController = null;
}

function openTopic(params) {
  leaveTopic();

  const slug = typeof params.slug === 'string' ? params.slug.trim().toLowerCase() : '';
  const known = findTopic(slug);
  const title =
    typeof params.title === 'string' && params.title.trim()
      ? params.title.trim()
      : known
        ? known.name
        : slug || 'Topic';
  if (topicTitle) topicTitle.textContent = title;

  if (!slug) {
    if (topicNote) renderFeedNote(topicNote, '');
    if (topicFooter) topicFooter.textContent = '';
    renderEmptyState(document, topicFeed, {
      icon: '⌕',
      title: 'Topic not found',
      text: 'Go back and pick a topic from Explore.',
    });
    updateBanner();
    return;
  }

  const controller = createFeedController({
    feed: { type: 'tag', tag: slug },
    fetchPage: (page) => devto.getByTag({ tag: slug, ...page }),
    cache,
    isOnline: isNetworkOnline,
  });
  topicController = controller;
  topicUnsubscribe = controller.subscribe((state) => {
    if (topicController !== controller) return;
    renderTopic(state);
    updateBanner();
  });
  controller.ensureLoaded();
}

/* ---------------------------------------------------------------- Banner */

function activeStatusSource() {
  const screen = navigator.getScreen();
  if (screen === 'home') {
    return homeFeeds ? homeFeeds[activeHomeTab].getState() : null;
  }
  if (screen === TOPIC_SCREEN) {
    return topicController ? topicController.getState() : null;
  }
  if (screen === 'search') {
    return searchSession ? searchSession.getState() : null;
  }
  return null;
}

function activeController() {
  const screen = navigator.getScreen();
  if (screen === 'home') {
    return homeFeeds ? homeFeeds[activeHomeTab] : null;
  }
  if (screen === TOPIC_SCREEN) {
    return topicController;
  }
  if (screen === 'search') {
    return searchSession;
  }
  return null;
}

function maybeRetryOffline(controller) {
  if (!controller || !isNetworkOnline()) return;
  const state = controller.getState();
  if (state.offline && !state.request) {
    controller.retry();
  }
}

function updateBanner() {
  if (!banner || !bannerText) return;
  const state = activeStatusSource();
  const onlineNow = isNetworkOnline();
  const staleOffline = Boolean(state && state.offline) && onlineNow;
  const offline = Boolean(state && state.offline) && !onlineNow;
  const error = state && !offline && !staleOffline ? state.error : null;

  const status = describeStatus({
    offline,
    error,
    itemCount: state && state.items ? state.items.length : 0,
    local: Boolean(state && state.mode === 'local'),
  });

  if (!status) {
    banner.hidden = true;
    bannerText.textContent = '';
    if (bannerRetry) bannerRetry.hidden = true;
    return;
  }

  banner.hidden = false;
  banner.dataset.tone = status.tone;
  bannerText.textContent = status.text;
  if (bannerRetry) {
    bannerRetry.hidden = !status.canRetry;
  }
}

if (bannerRetry) {
  bannerRetry.addEventListener('click', () => {
    const controller = activeController();
    if (controller) controller.retry();
  });
}

/* ---------------------------------------------------------- Diagnostics */

let diagnosticsRunning = false;

if (diagnosticsRun) {
  diagnosticsRun.addEventListener('click', async () => {
    if (diagnosticsRunning) return;
    diagnosticsRunning = true;
    diagnosticsRun.disabled = true;
    if (diagnosticsCopy) diagnosticsCopy.disabled = true;
    if (diagnosticsStatus) diagnosticsStatus.textContent = 'Running diagnostics…';
    try {
      const result = await runDiagnostics({
        fetchFn: (url, init) => window.fetch(url, init),
        capacitorHttp: getCapacitorHttp(),
        isOnline: isNetworkOnline,
      });
      const text = JSON.stringify(result, null, 2);
      if (diagnosticsOutput) diagnosticsOutput.value = text;
      if (diagnosticsStatus) {
        diagnosticsStatus.textContent = 'Diagnostics complete. Copy the results below to share them.';
      }
      if (diagnosticsCopy) diagnosticsCopy.disabled = !text;
    } catch (error) {
      const message = error && error.message ? error.message : String(error);
      if (diagnosticsOutput) diagnosticsOutput.value = `Diagnostics failed: ${message}`;
      if (diagnosticsStatus) diagnosticsStatus.textContent = 'Diagnostics failed to run.';
      if (diagnosticsCopy) diagnosticsCopy.disabled = false;
    } finally {
      diagnosticsRunning = false;
      diagnosticsRun.disabled = false;
    }
  });
}

if (diagnosticsCopy) {
  diagnosticsCopy.addEventListener('click', async () => {
    const text = diagnosticsOutput ? diagnosticsOutput.value : '';
    if (!text) return;
    let copied = false;
    try {
      if (window.navigator && window.navigator.clipboard && typeof window.navigator.clipboard.writeText === 'function') {
        await window.navigator.clipboard.writeText(text);
        copied = true;
      }
    } catch (error) {
      copied = false;
    }
    if (!copied && diagnosticsOutput) {
      try {
        diagnosticsOutput.focus();
        diagnosticsOutput.select();
        diagnosticsOutput.setSelectionRange(0, text.length);
        copied = typeof document.execCommand === 'function' && document.execCommand('copy');
      } catch (error) {
        copied = false;
      }
    }
    if (diagnosticsStatus) {
      diagnosticsStatus.textContent = copied
        ? 'Results copied to clipboard.'
        : 'Select the results text and copy it manually.';
    }
  });
}

/* ----------------------------------------------------------- Interactions */

homeTabs.forEach((button) => {
  button.addEventListener('click', () => {
    const tab = button.dataset.feedTab;
    if ((tab !== 'popular' && tab !== 'latest') || tab === activeHomeTab) {
      return;
    }
    activeHomeTab = tab;
    homeTabs.forEach((other) => {
      const active = other.dataset.feedTab === tab;
      other.classList.toggle('is-active', active);
      other.setAttribute('aria-pressed', String(active));
    });
    const controller = homeFeeds && homeFeeds[tab];
    if (controller) {
      controller.ensureLoaded();
      renderHome(controller.getState());
      maybeRetryOffline(controller);
    }
    updateBanner();
  });
});

if (homeRefresh) {
  homeRefresh.addEventListener('click', () => {
    const controller = homeFeeds && homeFeeds[activeHomeTab];
    if (controller) controller.refresh();
  });
}

if (topicBack) {
  topicBack.addEventListener('click', () => {
    if (navigator.canGoBack()) {
      navigator.back();
    } else {
      navigator.goHome();
    }
  });
}

if (topicRefresh) {
  topicRefresh.addEventListener('click', () => {
    if (topicController) topicController.refresh();
  });
}

if (searchForm) {
  searchForm.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!searchSession) return;
    const current = searchSession.getState();
    if (current.request) return;
    searchSession.search(searchInput ? searchInput.value : '');
  });
}

/* ------------------------------------------------------------- Navigation */

navigator.subscribe((state) => {
  screens.forEach((section) => {
    section.hidden = section.dataset.screen !== state.screen;
  });
  const activeTab = state.screen === TOPIC_SCREEN ? 'explore' : state.screen;
  navButtons.forEach((button) => {
    const active = button.dataset.nav === activeTab;
    button.classList.toggle('is-active', active);
    if (active) {
      button.setAttribute('aria-current', 'page');
    } else {
      button.removeAttribute('aria-current');
    }
  });

  if (state.screen === TOPIC_SCREEN) {
    const key = `${state.params.slug || ''}|${state.params.title || ''}`;
    if (key !== lastTopicKey) {
      lastTopicKey = key;
      openTopic(state.params);
    }
  } else {
    lastTopicKey = null;
    if (topicController || topicUnsubscribe) {
      leaveTopic();
    }
  }

  const screenChanged = state.screen !== lastScreen;

  if (state.screen === 'home') {
    if (homeFeeds) {
      const controller = homeFeeds[activeHomeTab];
      renderHome(controller.getState());
      controller.ensureLoaded();
      if (screenChanged) maybeRetryOffline(controller);
    }
  } else if (state.screen === 'search') {
    if (searchSession) {
      renderSearch(searchSession.getState());
      if (screenChanged) maybeRetryOffline(searchSession);
    }
  } else if (state.screen === TOPIC_SCREEN) {
    if (topicController) {
      renderTopic(topicController.getState());
    }
  }

  updateBanner();

  if (screenChanged) {
    window.scrollTo(0, 0);
    if (main) {
      main.scrollTop = 0;
    }
  }
  lastScreen = state.screen;
});

/* ------------------------------------------------------- Online / offline */

window.addEventListener('offline', () => {
  updateBanner();
});

window.addEventListener('online', () => {
  const screen = navigator.getScreen();
  if (screen === 'home' && homeFeeds) {
    maybeRetryOffline(homeFeeds[activeHomeTab]);
  } else if (screen === TOPIC_SCREEN && topicController) {
    maybeRetryOffline(topicController);
  } else if (screen === 'search' && searchSession) {
    maybeRetryOffline(searchSession);
  }
  updateBanner();
});

/* -------------------------------------------------------------- Overlays */

const overlayElements = document.querySelectorAll('[data-overlay]');
let lastFocused = null;

function focusableIn(element) {
  return element.querySelector(
    'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
  );
}

document.querySelectorAll('[data-overlay-open]').forEach((trigger) => {
  trigger.addEventListener('click', () => {
    overlays.open(trigger.dataset.overlayOpen);
  });
});

document.querySelectorAll('[data-overlay-close]').forEach((closer) => {
  closer.addEventListener('click', () => {
    overlays.closeTop();
  });
});

overlays.subscribe((state) => {
  const wasOpen = lastFocused !== null;

  overlayElements.forEach((element) => {
    element.hidden = !state.open.includes(element.dataset.overlay);
  });

  if (state.hasOpen && !wasOpen) {
    lastFocused = document.activeElement;
    const panel = document.querySelector(
      `[data-overlay="${state.top}"] .overlay-panel`
    );
    const target = (panel && focusableIn(panel)) || panel;
    if (target && typeof target.focus === 'function') {
      target.focus();
    }
  } else if (!state.hasOpen && wasOpen) {
    if (lastFocused && typeof lastFocused.focus === 'function' && document.contains(lastFocused)) {
      lastFocused.focus();
    }
    lastFocused = null;
  }
});

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && overlays.hasOpen()) {
    event.preventDefault();
    overlays.closeTop();
  }
});

/* ---------------------------------------------------------- Back button */

function minimize() {
  if (nativeApp && typeof nativeApp.minimizeApp === 'function') {
    nativeApp.minimizeApp();
  }
}

function onBackButton() {
  const action = handleBack({ overlays, navigator, minimize });
  if (action !== BACK_ACTIONS.MINIMIZE) {
    // Back handled inside the web app; never let the WebView navigate away.
    return action;
  }
  return action;
}

if (nativeApp && typeof nativeApp.addListener === 'function') {
  nativeApp.addListener('backButton', onBackButton);
}

/* ------------------------------------------------------------------ Data */

function setupFeedsAndSearch() {
  homeFeeds = {
    popular: createFeedController({
      feed: { type: 'popular' },
      fetchPage: (page) => devto.getPopular(page),
      cache,
      isOnline: isNetworkOnline,
    }),
    latest: createFeedController({
      feed: { type: 'latest' },
      fetchPage: (page) => devto.getLatest(page),
      cache,
      isOnline: isNetworkOnline,
    }),
  };

  for (const tab of ['popular', 'latest']) {
    const controller = homeFeeds[tab];
    controller.subscribe((state) => {
      if (tab !== activeHomeTab) return;
      renderHome(state);
      updateBanner();
    });
  }

  searchSession = createSearchSession({
    fetchPage: (page) => devto.search(page),
    cache,
    isOnline: isNetworkOnline,
  });
  searchSession.subscribe((state) => {
    renderSearch(state);
    updateBanner();
  });

  const active = homeFeeds[activeHomeTab];
  if (navigator.getScreen() === 'home') {
    active.ensureLoaded();
  }
}

async function initData() {
  let db = null;
  try {
    db = await openDatabase();
  } catch (error) {
    if (error instanceof DatabaseVersionError) {
      overlays.open('db-version');
    } else if (typeof console !== 'undefined' && typeof console.warn === 'function') {
      console.warn('DevStream cache unavailable:', error);
    }
  }
  if (db) {
    theme.attachSettings(createSettingsStore(db));
    await theme.hydrate();
    cache = createArticleCache(db);
  }
  setupFeedsAndSearch();
}

renderTopics();
if (homeFeed) {
  renderSkeletons(document, homeFeed, 3);
}
initData();

// Exposed for lightweight debugging in the WebView console.
window.devstream = {
  navigator,
  overlays,
  theme,
  back: onBackButton,
  runDiagnostics,
};
