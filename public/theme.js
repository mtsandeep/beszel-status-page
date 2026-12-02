/**
 * Runtime theme application. The palette lives in themes.css and the saved
 * choice is already on <html> when the page is served; this only re-applies a
 * theme in place, which is what the settings preview uses.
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
