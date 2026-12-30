import { createStorage } from './storage.js';
import { createThemeManager } from './theme.js';
import { createNavigator } from './navigation.js';
import { createOverlayManager } from './overlays.js';
import { handleBack, BACK_ACTIONS } from './back.js';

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

function prefersDark() {
  try {
    return typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-color-scheme: dark)').matches;
  } catch (error) {
    return false;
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

/* ----------------------------------------------------------- Navigation */

const navButtons = document.querySelectorAll('[data-nav]');
const screens = document.querySelectorAll('[data-screen]');
const main = document.getElementById('main');

navButtons.forEach((button) => {
  button.addEventListener('click', () => {
    navigator.navigate(button.dataset.nav);
  });
});

navigator.subscribe((state) => {
  screens.forEach((section) => {
    section.hidden = section.dataset.screen !== state.screen;
  });
  navButtons.forEach((button) => {
    const active = button.dataset.nav === state.screen;
    button.classList.toggle('is-active', active);
    if (active) {
      button.setAttribute('aria-current', 'page');
    } else {
      button.removeAttribute('aria-current');
    }
  });
  window.scrollTo(0, 0);
  if (main) {
    main.scrollTop = 0;
  }
});

/* ------------------------------------------------------------- Overlays */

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

// Exposed for lightweight debugging in the WebView console.
window.devstream = {
  navigator,
  overlays,
  theme,
  back: onBackButton,
};
