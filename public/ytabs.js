/**
 * Tab strip shared by the public page and the console.
 *
 * Shows as many run tabs as actually fit in the row, then folds the rest into a
 * dropdown — no horizontal scrollbar at all, native or otherwise.
 *
 * Usage:
 *   paintYtabs({ strip, wrap, runs, active, fmt, onSelect })
 * where strip is the .yabs-tabs element, wrap the .ytab-menuwrap element.
 */
(function () {
  const RESERVE = 52; // room for the "more" button when it appears

  function labelFor(run, i, fmt) {
    return `${i === 0 ? '<span class="dotpulse"></span>latest · ' : ""}${fmt(run.at)}`;
  }

  window.paintYtabs = function ({ strip, wrap, runs, active, fmt, onSelect }) {
    if (!strip || !wrap) return;
    const more = wrap.querySelector(".ytab-more");
    const menu = wrap.querySelector(".ytab-menu");
    menu.hidden = true;
    more.setAttribute("aria-expanded", "false");

    // lay every tab out once so widths can be measured, then keep what fits
    strip.innerHTML = runs
      .map(
        (r, i) =>
          `<button type="button" class="ytab-btn${i === active ? " active" : ""}" data-tab="${i}">${labelFor(
            r,
            i,
            fmt,
          )}</button>`,
      )
      .join("");

    const avail = strip.parentElement.clientWidth;
    const widths = [...strip.children].map((n) => n.getBoundingClientRect().width + 2);
    const total = widths.reduce((a, b) => a + b, 0);

    let visible = runs.map((_, i) => i);
    let hidden = [];
    if (total > avail) {
      let used = 0;
      const keep = [];
      for (let i = 0; i < runs.length; i++) {
        if (used + widths[i] > avail - RESERVE) break;
        used += widths[i];
        keep.push(i);
      }
      if (!keep.length) keep.push(0);
      visible = keep;
      hidden = runs.map((_, i) => i).filter((i) => !keep.includes(i));
      // the tab you are looking at must stay visible: swap it into the last slot
      if (!visible.includes(active)) {
        const displaced = visible[visible.length - 1];
        visible = [...visible.slice(0, -1), active];
        hidden = hidden.filter((i) => i !== active).concat(displaced).sort((a, b) => a - b);
      }
    }

    strip.innerHTML = visible
      .map(
        (i) =>
          `<button type="button" class="ytab-btn${i === active ? " active" : ""}" data-tab="${i}">${labelFor(
            runs[i],
            i,
            fmt,
          )}</button>`,
      )
      .join("");

    // wire the strip BEFORE any early return: when every tab fits there is no
    // dropdown, and an early return here left the tabs inert
    const pick = (e) => {
      const b = e.target.closest("[data-tab]");
      if (!b) return;
      menu.hidden = true;
      more.setAttribute("aria-expanded", "false");
      onSelect(Number(b.dataset.tab));
    };
    strip.onclick = pick;
    menu.onclick = pick;

    if (!hidden.length) {
      more.hidden = true;
      menu.innerHTML = "";
      return;
    }

    more.hidden = false;
    more.querySelector(".ytab-more-count").textContent = String(hidden.length);
    menu.innerHTML = hidden
      .map(
        (i) =>
          `<button type="button" class="ytab-item${i === active ? " active" : ""}" data-tab="${i}">${fmt(
            runs[i].at,
          )}${i === 0 ? ' <span class="ytab-mark">latest</span>' : ""}</button>`,
      )
      .join("");

    more.onclick = (e) => {
      e.stopPropagation();
      const open = menu.hidden;
      menu.hidden = !open;
      more.setAttribute("aria-expanded", String(open));
    };
  };

  document.addEventListener("click", (e) => {
    if (e.target.closest(".ytab-menuwrap")) return;
    document.querySelectorAll(".ytab-menu").forEach((m) => (m.hidden = true));
    document.querySelectorAll(".ytab-more").forEach((b) => b.setAttribute("aria-expanded", "false"));
  });
})();
