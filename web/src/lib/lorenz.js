import { paintWithCanvas } from "./lorenz-canvas";
import { paintWithWebGL } from "./lorenz-webgl";

// The Lorenz attractor, drawn as the fading trail of a single particle (the particle itself isn't shown).
// The graphics card draws it, so it can move smoothly at little cost. Without one it stands still.
// `drawn` says how much of the figure is there, 0 to 1: below 1 it draws itself from nothing, as far as that goes.
// Returns a function that stops it, keeping its state for next time.
export function startLorenz(canvas, drawn = () => 1) {
  const stops = [];
  const stop = () => stops.forEach((f) => f());
  // Observers and listeners here go when it stops.
  const watch = (observer, target, options) => { observer.observe(target, options); stops.push(() => observer.disconnect()); };
  const listen = (target, name, does, options) => { target.addEventListener(name, does, options); stops.push(() => target.removeEventListener(name, does, options)); };

  const SIGMA = 10;
  const DT = 0.004;       // integration step
  const FRAME_MS = 33;    // between drawings
  const SPEED = 62.5;     // steps of the particle per second
  const ANGLE = 2.3;      // the view, around the z-axis: face-on, with both wings showing
  const TRAIL = 10000;    // points kept in the trail
  const TIP = 60;         // the newest points, which fade in: the rest of the line stands still
  const BLUR_EVERY = 3;   // drawings

  let x = 0.1, y = 0, z = 0;
  const points = new Float32Array(TRAIL * 3); // x, y, z of each, round and round
  let head = 0, count = 0;

  // rho and beta drift with wall-clock time, so the two focal points (the wing centres)
  // wander visibly over a few minutes and carry on where they were after a reload.
  // rho stays above ~26, where the wings would stop being chaotic and the particle spirals in.
  let rho = 28, beta = 8 / 3;
  function drift() {
    const t = Date.now() / 1000;
    rho = 29 + 2.5 * Math.sin((2 * Math.PI * t) / 240);
    beta = 8 / 3 + 0.2 * Math.sin((2 * Math.PI * t) / 370);
  }
  drift();

  function deriv(x, y, z) {
    return [SIGMA * (y - x), x * (rho - z) - y, x * y - beta * z];
  }

  function step(dt = DT) {
    const [k1x, k1y, k1z] = deriv(x, y, z);
    const [k2x, k2y, k2z] = deriv(x + k1x * dt / 2, y + k1y * dt / 2, z + k1z * dt / 2);
    const [k3x, k3y, k3z] = deriv(x + k2x * dt / 2, y + k2y * dt / 2, z + k2z * dt / 2);
    const [k4x, k4y, k4z] = deriv(x + k3x * dt, y + k3y * dt, z + k3z * dt);
    x += (k1x + 2 * k2x + 2 * k3x + k4x) * dt / 6;
    y += (k1y + 2 * k2y + 2 * k3y + k4y) * dt / 6;
    z += (k1z + 2 * k2z + 2 * k3z + k4z) * dt / 6;
  }

  function push() {
    points.set([x, y, z], head * 3);
    head = (head + 1) % TRAIL;
    count = Math.min(count + 1, TRAIL);
  }

  // Persist across page loads so the figure continues instead of restarting.
  // The trail is stored as raw Float32 bytes in base64 to keep it small and fast.
  const STORE_KEY = "okaeri.trail";
  function save() {
    try {
      const bytes = new Uint8Array(points.buffer);
      let bin = "";
      for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      sessionStorage.setItem(STORE_KEY, JSON.stringify({ trail: TRAIL, x, y, z, head, count, data: btoa(bin) }));
    } catch {}
  }
  function restore() {
    try {
      const saved = JSON.parse(sessionStorage.getItem(STORE_KEY));
      if (!saved || saved.trail !== TRAIL) return false; // trail length changed: start fresh
      points.set(new Float32Array(Uint8Array.from(atob(saved.data), (c) => c.charCodeAt(0)).buffer));
      ({ x, y, z, head, count } = saved);
      return true;
    } catch {
      return false;
    }
  }
  listen(window, "pagehide", save);
  stops.push(save);

  // Otherwise skip the transient, so the particle starts on the attractor.
  if (drawn() < 1 || !restore()) for (let i = 0; i < 3000; i++) step();
  // A whole figure from the start, not minutes later, unless it's drawing itself.
  function grow() {
    const goal = Math.floor(TRAIL * drawn());
    while (count < goal) { step(); push(); }
  }
  grow();

  // Warm from top to bottom of the figure.
  const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  let palette = null;
  function readColors() {
    const css = getComputedStyle(document.documentElement);
    palette = [rgb(css.getPropertyValue("--warm").trim()), rgb(css.getPropertyValue("--warm-end").trim())];
  }
  readColors();
  watch(new MutationObserver(() => { readColors(); wake(); }), document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });

  let painter = paintWithWebGL(canvas, TRAIL);
  const still = !painter || matchMedia("(prefers-reduced-motion: reduce)").matches;
  painter ??= paintWithCanvas(canvas, TRAIL);
  stops.push(() => painter?.stop?.());
  // The graphics card can drop a page's drawings, after sleep for example.
  listen(canvas, "webglcontextlost", (e) => { e.preventDefault(); painter = null; });
  listen(canvas, "webglcontextrestored", () => { painter = paintWithWebGL(canvas, TRAIL); placed = ""; wake(); });

  // Behind the cards the figure is out of focus, as through frosted glass. The painters do that themselves:
  // CSS's backdrop-filter doesn't blur in every Firefox.
  const cardsIn = () => {
    const box = canvas.getBoundingClientRect();
    return [...document.querySelectorAll(".glass")].map((card) => ({ r: card.getBoundingClientRect(), opacity: Number(getComputedStyle(card).opacity) }))
      .filter(({ r }) => r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth)
      // Its glass comes in with the card. Standing still, it's there at once: each drawing is slow then.
      .map(({ r, opacity }) => [r.left - box.left, r.top - box.top, r.width, r.height, still ? Math.ceil(opacity) : opacity]);
  };
  // After it drew itself, the glass of the first cards comes in along with them (app.tsx).
  const FROST_IN_MS = 800;
  let clear = drawn() < 1, frostFrom = 0;

  // The attractor spans roughly ±28 horizontally (any rotation) and 0..50 in z. Here it's larger than the window.
  function view(w, h) {
    const scale = 1.45 * Math.min((w * 0.9) / 56, (h * 0.63) / 50);
    return { w, h, scale, cx: w / 2, cy: h / 2 + 25 * scale, dpr: Math.min(devicePixelRatio || 1, 2) };
  }

  // Whether any of the tip is in the window and not under a card. If not, nothing sharp changes.
  function tipShows({ w, h, scale, cx, cy }, cards) {
    const cos = Math.cos(ANGLE), sin = Math.sin(ANGLE), EDGE = 8; // past the round corners, and a line on it
    for (let k = 1; k <= TIP + BLUR_EVERY * 3; k++) {
      const i = ((head - k + TRAIL) % TRAIL) * 3;
      const px = cx + (points[i] * cos - points[i + 1] * sin) * scale, py = cy - points[i + 2] * scale;
      if (px < -EDGE || px > w + EDGE || py < -EDGE || py > h + EDGE) continue;
      if (!cards.some(([x, y, width, height]) => px > x + EDGE && px < x + width - EDGE && py > y + EDGE && py < y + height - EDGE)) return true;
    }
    return false;
  }

  let placed = ""; // where everything was at the last drawing
  let sinceBlur = 0;
  let last = 0, owed = 0, raf = 0, timer = 0;
  function frame(now) {
    raf = 0;
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!painter || !w) return;
    const cards = cardsIn(), place = [w, h, devicePixelRatio, palette, ...cards].join(), moved = place !== placed;
    const growing = count < TRAIL;
    // Still during a theme switch too, or its animation would stutter.
    const due = (growing || !still) && !document.documentElement.dataset.themeTransition && now - last >= FRAME_MS - 4;
    if (due) {
      const seconds = Math.min(now - last, 100) / 1000; // after a pause it goes on where it was
      drift();
      if (growing) grow();
      else for (owed += seconds * SPEED; owed >= 1; owed--) { step(); push(); }
      last = now;
    }
    if (clear && cards.length) { clear = false; frostFrom = now; }
    const frost = clear ? 0 : still || !frostFrom ? 1 : Math.min(1, (now - frostFrom) / FROST_IN_MS);
    // The blur hides small steps, so it can wait a few drawings. While the tip is behind the cards, so can all of it.
    const seen = view(w, h), all = moved || growing || frost < 1;
    const blur = all || (due && ++sinceBlur >= BLUR_EVERY);
    if (blur) sinceBlur = 0;
    if (blur || (due && tipShows(seen, cards))) painter.draw({ ...seen, points, head, count, owed, angle: ANGLE, palette, cards, frost, blur });
    placed = place;
    // Follow a card that moves or comes in frame by frame. Otherwise sleep until just before the next drawing.
    if (moved || cards.some(([, , , , opacity]) => opacity < 1) || (frostFrom && frost < 1)) wake();
    else if (growing || !still) timer = setTimeout(wake, Math.max(0, last + FRAME_MS - 8 - now));
  }
  function wake() {
    clearTimeout(timer);
    raf ||= requestAnimationFrame(frame);
  }
  wake();
  watch(new ResizeObserver(wake), canvas);
  // Whatever may move a card.
  watch(new MutationObserver(wake), document.body, { subtree: true, childList: true, attributeFilter: ["class", "style"] });
  listen(window, "scroll", wake, { passive: true, capture: true });
  stops.push(() => { clearTimeout(timer); cancelAnimationFrame(raf); });
  return stop;
}
