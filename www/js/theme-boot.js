/*
 * Applies the saved theme before first paint so there is no light/dark flash.
 * Runs as a classic external script; the CSP forbids inline scripts.
 */
(function () {
  var theme = null;
  try {
    var stored = window.localStorage.getItem('devstream.theme');
    if (stored === 'light' || stored === 'dark') {
      theme = stored;
    }
  } catch (error) {
    theme = null;
  }
  if (!theme) {
    var prefersDark = false;
    try {
      prefersDark = typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-color-scheme: dark)').matches;
    } catch (error) {
      prefersDark = false;
    }
    theme = prefersDark ? 'dark' : 'light';
  }
  document.documentElement.setAttribute('data-theme', theme);
})();
