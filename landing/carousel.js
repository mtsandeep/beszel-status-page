/* Screenshot carousel: native scroll-snap, arrows and dots, no dependencies. */
const track = document.getElementById("car-track");
const prev = document.getElementById("car-prev");
const next = document.getElementById("car-next");
const dots = [...document.querySelectorAll(".car-dot")];

if (track && track.children.length) {
  const count = () => track.children.length;

  // layout offsets, not getBoundingClientRect: rects can report a stale
  // position while a smooth scroll is still settling, offsets never do
  const step = () => {
    const a = track.children[0].offsetLeft;
    const b = track.children[1]?.offsetLeft ?? a + track.children[0].offsetWidth;
    return b - a;
  };

  const at = () => Math.max(0, Math.min(count() - 1, Math.round(track.scrollLeft / step())));

  const paint = () => {
    const i = at();
    dots.forEach((d, n) => d.classList.toggle("on", n === i));
    if (prev) prev.disabled = i === 0;
    if (next) next.disabled = i === count() - 1;
  };

  const go = (i) => {
    const target = Math.max(0, Math.min(count() - 1, i));
    track.scrollTo({ left: track.children[target].offsetLeft - track.children[0].offsetLeft });
    paint();
  };

  prev?.addEventListener("click", () => go(at() - 1));
  next?.addEventListener("click", () => go(at() + 1));
  dots.forEach((d) => d.addEventListener("click", () => go(Number(d.dataset.i))));

  track.addEventListener("scroll", () => requestAnimationFrame(paint), { passive: true });
  window.addEventListener("resize", paint);
  paint();
}
