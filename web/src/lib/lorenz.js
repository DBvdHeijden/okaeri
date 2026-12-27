// The Lorenz attractor, drawn as the fading trail of a single particle (the particle itself isn't shown).
// Decorative only: one canvas, a few hundred strokes per frame, paused when hidden.
// Returns a function that stops it, keeping its state for next time.
export function startLorenz(canvas) {
  const stops = [];
  const stop = () => stops.forEach((f) => f());
  // Observers and listeners here go when it stops.
  const watch = (observer, target, options) => { observer.observe(target, options); stops.push(() => observer.disconnect()); };
  const ctx = canvas.getContext("2d");

  const SIGMA = 10;
  const DT = 0.004;          // integration step
  const STEPS_PER_FRAME = 1; // speed of the particle
  const TRAIL = 10000;        // points kept in the trail
  const BUCKETS = 40;        // age steps for the fade (alpha)
  const SPIN = 0.00006;      // slow rotation of the view around the z-axis, rad/frame
  const [MIN_WIDTH, MAX_WIDTH] = [0.7, 3];  // px, far side → near side
  const PEAK_ALPHA = 0.65;   // the newest part of the trail
  const WIDTH_LEVELS = 7;
  const DEPTH_RANGE = 28;    // attractor spans about ±28 along the hidden axis
  const DRAW_EVERY = 2;      // draw every 2nd trail point: steps are only a few px apart

  let x = 0.1, y = 0, z = 0;
  const xs = new Float32Array(TRAIL), ys = new Float32Array(TRAIL), zs = new Float32Array(TRAIL);
  let head = 0, count = 0, angle = 2.3; // starts face-on, with both wings showing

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
    xs[head] = x; ys[head] = y; zs[head] = z;
    head = (head + 1) % TRAIL;
    count = Math.min(count + 1, TRAIL);
  }

  // Persist across page loads so the figure continues instead of restarting.
  // The trail is stored as raw Float32 bytes in base64 to keep it small and fast.
  const STORE_KEY = "okaeri.lorenz";
  function save() {
    try {
      const all = new Float32Array(TRAIL * 3);
      all.set(xs, 0); all.set(ys, TRAIL); all.set(zs, 2 * TRAIL);
      const bytes = new Uint8Array(all.buffer);
      let bin = "";
      for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      sessionStorage.setItem(STORE_KEY, JSON.stringify({ trail: TRAIL, x, y, z, head, count, angle, data: btoa(bin) }));
    } catch {}
  }
  function restore() {
    try {
      const saved = JSON.parse(sessionStorage.getItem(STORE_KEY));
      if (!saved || saved.trail !== TRAIL) return false; // trail length changed: start fresh
      const all = new Float32Array(Uint8Array.from(atob(saved.data), (c) => c.charCodeAt(0)).buffer);
      xs.set(all.subarray(0, TRAIL)); ys.set(all.subarray(TRAIL, 2 * TRAIL)); zs.set(all.subarray(2 * TRAIL));
      ({ x, y, z, head, count, angle } = saved);
      return true;
    } catch {
      return false;
    }
  }
  addEventListener("pagehide", save);
  stops.push(save, () => removeEventListener("pagehide", save));

  // Otherwise skip the transient, so the particle starts on the attractor.
  if (!restore()) {
    for (let i = 0; i < 3000; i++) step();
    for (let i = 0; i < TRAIL; i++) { step(); push(); } // a whole figure from the start, not minutes later
  }

  // Warm from top to bottom of the figure. On a theme switch the page's blind (index.css: theme-drop / theme-lift,
  // 640ms, cubic-bezier(0.45, 0, 0.2, 1)) slides between dark above and light below; the trail changes colour along
  // the same edge, so it never shows one theme's colours on the other's background.
  const BLIND_MS = 640;
  const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const mix = (a, b, t) => `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * t))})`;
  const bezier = (p1, p2, t) => 3 * p1 * t * (1 - t) ** 2 + 3 * p2 * t * t * (1 - t) + t ** 3;
  function ease(x) {
    let lo = 0, hi = 1;
    for (let i = 0; i < 16; i++) {
      const t = (lo + hi) / 2;
      if (bezier(0.45, 0.2, t) < x) lo = t; else hi = t;
    }
    return bezier(0, 1, (lo + hi) / 2);
  }

  let palette = null, blind = null;  // blind: the switch under way, with the palette it came from
  function readColors() {
    const css = getComputedStyle(document.documentElement);
    const before = palette;
    palette = [rgb(css.getPropertyValue("--warm").trim()), rgb(css.getPropertyValue("--warm-end").trim())];
    const direction = document.documentElement.dataset.themeTransition;
    if (direction && before) blind = { start: performance.now(), down: direction === "down", before, top: canvas.getBoundingClientRect().top };
  }
  readColors();

  function trailColor(now) {
    const top = cy - 50 * scale, bottom = cy;  // the figure's ends (z runs 0..50)
    const gradient = ctx.createLinearGradient(0, 0, 0, h);
    // One palette from height `from` to `to`: its colour at both ends, and at the figure's ends in between.
    const paint = (colors, from, to) => {
      for (const y of [from, top, bottom, to]) {
        if (y < from || y > to) continue;
        gradient.addColorStop(y / h, mix(colors[0], colors[1], Math.min(1, Math.max(0, (y - top) / (bottom - top)))));
      }
    };
    if (blind && now - blind.start >= BLIND_MS) blind = null;
    if (!blind) {
      paint(palette, 0, h);
      return gradient;
    }
    const p = ease((now - blind.start) / BLIND_MS);
    const edge = Math.min(h, Math.max(0, innerHeight * (blind.down ? p : 1 - p) - blind.top));
    const [dark, light] = blind.down ? [palette, blind.before] : [blind.before, palette];
    paint(dark, 0, edge);
    paint(light, edge, h);
    return gradient;
  }
  watch(new MutationObserver(readColors), document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  const scheme = matchMedia("(prefers-color-scheme: dark)");
  scheme.addEventListener("change", readColors);
  stops.push(() => scheme.removeEventListener("change", readColors));

  let w = 0, h = 0, scale = 1, cx = 0, cy = 0;
  let drawn = ""; // what the last drawing showed, for when the figure stands still
  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    w = canvas.clientWidth; h = canvas.clientHeight;
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawn = ""; // a new size clears the canvas
    // Attractor spans roughly ±28 horizontally (any rotation) and 0..50 in z.
    // Paced sits in a square of its own, so it can fill it; the homepage leaves room in a tall side panel.
    // At its widest (face-on, as the view turns) it spans about 56 units, so 0.98 of the width never clips.
    // Behind the front page it's larger than the window.
    const zoom = canvas.classList.contains("lorenz-behind") ? 1.45 : 1;
    scale = zoom * Math.min((w * 0.9) / 56, (h * 0.63) / 50);
    cx = w / 2; cy = h / 2 + 25 * scale;
  }
  watch(new ResizeObserver(resize), canvas);
  resize();

  // Scalar helpers (no per-point arrays) so drawing 10k points doesn't churn the GC,
  // whose pauses show up as stutter during the theme transition.
  let cos = 1, sin = 0;
  const screenX = (i) => cx + (xs[i] * cos - ys[i] * sin) * scale;
  const screenY = (i) => cy - zs[i] * scale;

  // The hidden axis: distance towards the viewer, mapped to line thickness.
  // Quantised so consecutive segments of equal width share one stroke.
  const nearness = (i) =>
    Math.min(1, Math.max(0, (xs[i] * sin + ys[i] * cos + DEPTH_RANGE) / (2 * DEPTH_RANGE)));
  const widthLevel = (i) => Math.round(nearness(i) * (WIDTH_LEVELS - 1));
  const widthOf = (level) => MIN_WIDTH + (MAX_WIDTH - MIN_WIDTH) * (level / (WIDTH_LEVELS - 1));

  function trace(ctx, thicker = 1) {
    ctx.clearRect(0, 0, w, h);
    cos = Math.cos(angle); sin = Math.sin(angle);
    const start = (head - count + TRAIL) % TRAIL;

    ctx.lineJoin = "round";
    ctx.lineCap = "butt"; // round caps would overlap at stroke joins and show as beads
    ctx.strokeStyle = trailColor(performance.now());
    let px = screenX(start), py = screenY(start);
    let bucket = -1, level = -1;
    for (let k = 1; k < count; k++) {
      const i = (start + k) % TRAIL;
      // Skip by buffer index, not by k, so the same points are drawn every frame (no shimmer).
      // Drawn large, as on the front page, every point counts: half of them would show corners.
      if (scale <= 12 && i % DRAW_EVERY && k !== count - 1) continue;
      const b = Math.min(BUCKETS - 1, Math.floor((k * BUCKETS) / count)); // age: 0 = oldest
      const l = widthLevel(i);
      if (b !== bucket || l !== level) {
        if (bucket >= 0) ctx.stroke();
        bucket = b; level = l;
        const t = (b + 1) / BUCKETS;
        ctx.globalAlpha = PEAK_ALPHA * t * t;
        ctx.lineWidth = widthOf(l) * thicker;
        ctx.beginPath();
        ctx.moveTo(px, py);
      }
      px = screenX(i); py = screenY(i);
      ctx.lineTo(px, py);
    }
    ctx.stroke();
  }

  // Behind the front page's cards the figure is out of focus, as through frosted glass. Drawn here, because Firefox
  // doesn't blur with CSS's backdrop-filter: traced again very small, and smeared while it's enlarged.
  const SMALL = 1 / 12, SOFT = 1 / 3;
  const small = document.createElement("canvas").getContext("2d"), soft = document.createElement("canvas").getContext("2d");
  const cardsIn = () => {
    const box = canvas.getBoundingClientRect();
    return [...document.querySelectorAll(".glass")].map((card) => card.getBoundingClientRect())
      .filter((r) => r.bottom > 0 && r.top < innerHeight).map((r) => [r.left - box.left, r.top - box.top, r.width, r.height]);
  };
  function frost(cards) {
    for (const [g, size] of [[small, SMALL], [soft, SOFT]]) {
      g.canvas.width = Math.ceil(w * size); g.canvas.height = Math.ceil(h * size); // clears it too
      g.setTransform(size, 0, 0, size, 0, 0);
    }
    trace(small, 2.5); // thicker, or so small it would hardly show
    const nudges = [-9, -3, 3, 9]; // or the small one's pixels would show
    nudges.flatMap((dx) => nudges.map((dy) => [dx, dy])).forEach(([dx, dy], n) => {
      soft.globalAlpha = 1 / (n + 1); // comes down to the average of them all
      soft.drawImage(small.canvas, dx, dy, w, h);
    });
    // Faint lines this small round to grey, so colour what's there again.
    soft.globalAlpha = 1;
    soft.globalCompositeOperation = "source-in";
    soft.fillStyle = trailColor(performance.now());
    soft.fillRect(0, 0, w, h);
    ctx.save();
    ctx.globalAlpha = 1;
    ctx.beginPath();
    for (const [x, y, width, height] of cards) ctx.roundRect(x, y, width, height, 20);
    ctx.clip();
    ctx.clearRect(0, 0, w, h);
    ctx.globalAlpha = 0.75; // keeps the small print readable
    ctx.drawImage(soft.canvas, 0, 0, w, h);
    ctx.restore();
  }

  function draw() {
    if (count < 2 || !w) return;
    trace(ctx);
    const cards = cardsIn();
    if (cards.length) frost(cards);
  }

  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  function frame() {
    if (reduced) {
      // The figure stands still: draw only when the cards, the size or the theme changed.
      const now = [w, h, palette, ...cardsIn()].join();
      if (blind || now !== drawn) draw();
      drawn = now;
    } else if (canvas.clientWidth > 0) { // skip work when hidden on narrow screens
      drift();
      for (let i = 0; i < STEPS_PER_FRAME; i++) { step(); push(); }
      angle += SPIN;
      draw();
    }
    raf = requestAnimationFrame(frame);
  }
  let raf = requestAnimationFrame(frame);
  stops.push(() => cancelAnimationFrame(raf));
  return stop;
}
