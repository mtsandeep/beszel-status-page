/**
 * Theme application.
 *
 * The palette lives in themes.css; the choice lives on the server (settings
 * page) and is already painted onto <html> when the page is served. This file
 * only needs to apply a theme at runtime — the operator console does that for
 * an instant preview before the save lands.
 */
(function () {
  const root = document.documentElement;

  function apply(theme, fx) {
    if (!theme) return;
    root.dataset.theme = theme;
    if (fx) root.dataset.fx = fx;
    document.dispatchEvent(new CustomEvent("vpsfx:theme", { detail: { theme, fx } }));
  }

  window.vpsfxTheme = {
    apply,
    current: () => root.dataset.theme,
  };
})();
