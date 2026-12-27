// The Lorenz attractor, drawn as the fading trail of a single particle (the particle itself isn't shown).
// Decorative only, so it draws little: a few hundred strokes, some 6 times a second.
// Returns a function that stops it, keeping its state for next time.
export function startLorenz(canvas) {
  const stops = [];
  const stop = () => stops.forEach((f) => f());
  // Observers and listeners here go when it stops.
  const watch = (observer, target, options) => { observer.observe(target, options); stops.push(() => observer.disconnect()); };
  const ctx = canvas.getContext("2d");

  const SIGMA = 10;
  const DT = 0.004;          // integration step
  const DRAW_MS = 160;       // the figure moves so slowly that more often looks the same
  const STEPS_PER_DRAW = 10; // speed of the particle
  const FROST_EVERY = 2;     // draws: blurred, the figure hardly changes from one to the next
  const TRAIL = 10000;        // points kept in the trail
  const BUCKETS = 40;        // age steps for the fade (alpha)
  const SPIN = 0.0006;       // slow rotation of the view around the z-axis, rad/draw
  const [MIN_WIDTH, MAX_WIDTH] = [0.7, 3];  // px, far side → near side
  const PEAK_ALPHA = 0.65;   // the newest part of the trail
  const WIDTH_LEVELS = 7;
  const DEPTH_RANGE = 28;    // attractor spans about ±28 along the hidden axis
  const HEAD = 120;          // newest points, which fade in: the particle would be seen to jump from draw to draw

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

  // Warm from top to bottom of the figure.
  const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  let palette = null;
  function readColors() {
    const css = getComputedStyle(document.documentElement);
    palette = [rgb(css.getPropertyValue("--warm").trim()), rgb(css.getPropertyValue("--warm-end").trim())];
  }
  readColors();

  function trailColor() {
    const gradient = ctx.createLinearGradient(0, cy - 50 * scale, 0, cy); // the figure's ends (z runs 0..50)
    gradient.addColorStop(0, `rgb(${palette[0]})`);
    gradient.addColorStop(1, `rgb(${palette[1]})`);
    return gradient;
  }
  watch(new MutationObserver(() => { readColors(); wake(); }), document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  const scheme = matchMedia("(prefers-color-scheme: dark)");
  scheme.addEventListener("change", readColors);
  stops.push(() => scheme.removeEventListener("change", readColors));

  const R = 20, SOFT = 1 / 3; // the cards' corners, and the blurred canvas's scale: blurred, it needs no more
  const soft = canvas.cloneNode();
  soft.style.filter = "blur(22px) saturate(1.3)";
  canvas.after(soft);
  stops.push(() => soft.remove());
  const glow = soft.getContext("2d");

  let w = 0, h = 0, scale = 1, cx = 0, cy = 0;
  let drawn = ""; // where everything was at the last drawing
  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    w = canvas.clientWidth; h = canvas.clientHeight;
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    soft.width = Math.ceil(w * SOFT); soft.height = Math.ceil(h * SOFT);
    glow.setTransform(SOFT, 0, 0, SOFT, 0, 0);
    drawn = ""; // a new size clears the canvas
    // Attractor spans roughly ±28 horizontally (any rotation) and 0..50 in z.
    // Paced sits in a square of its own, so it can fill it; the homepage leaves room in a tall side panel.
    // At its widest (face-on, as the view turns) it spans about 56 units, so 0.98 of the width never clips.
    // Behind the cards it's larger than the window.
    scale = 1.45 * Math.min((w * 0.9) / 56, (h * 0.63) / 50);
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

  // The card a point is under, a little in from the edge so its line and the round corners are too.
  const INSET = 8;
  const cardOver = (cards, px, py) => {
    for (const card of cards) {
      if (px > card[0] + INSET && px < card[0] + card[2] - INSET && py > card[1] + INSET && py < card[1] + card[3] - INSET) return card;
    }
    return null;
  };

  // Draws every so many points, with curves between them. What `cards` cover is left out.
  function trace(ctx, every, thicker, cards = []) {
    ctx.clearRect(0, 0, w, h);
    cos = Math.cos(angle); sin = Math.sin(angle);
    const start = (head - count + TRAIL) % TRAIL;

    ctx.lineJoin = "round";
    ctx.lineCap = "butt"; // round caps would overlap at stroke joins and show as beads
    ctx.strokeStyle = trailColor();
    let px = screenX(start), py = screenY(start), mx = px, my = py;
    let bucket = -1, level = -1;
    let over = null, before = null, lifted = false; // the cards over the last two points, and whether the line was broken off
    for (let k = 1; k < count; k++) {
      const i = (start + k) % TRAIL;
      // Skip by buffer index, not by k, so the same points are drawn every frame (no shimmer).
      if (i % every) continue;
      const age = count - k;
      const b = age < HEAD ? BUCKETS + Math.floor((age * 6) / HEAD) : Math.floor((k * BUCKETS) / count); // 0 = oldest
      const l = widthLevel(i);
      if (b !== bucket || l !== level) {
        if (bucket >= 0) ctx.stroke();
        bucket = b; level = l;
        const t = (b + 1) / BUCKETS;
        ctx.globalAlpha = PEAK_ALPHA * (b < BUCKETS ? t * t : age / HEAD);
        ctx.lineWidth = widthOf(l) * thicker;
        ctx.beginPath();
        ctx.moveTo(mx, my);
      }
      const nx = screenX(i), ny = screenY(i), next = cardOver(cards, nx, ny);
      const hidden = next && next === over && over === before;
      if (lifted && !hidden) ctx.moveTo(mx, my);
      mx = (px + nx) / 2; my = (py + ny) / 2;
      if (!hidden) ctx.quadraticCurveTo(px, py, mx, my);
      lifted = hidden;
      px = nx; py = ny; before = over; over = next;
    }
    ctx.stroke();
  }

  // Behind the cards the figure is out of focus, as through frosted glass: a second canvas, blurred and cut to the shape
  // of the cards. Not with CSS's backdrop-filter, which doesn't blur in every Firefox.
  const cardsIn = () => {
    const box = canvas.getBoundingClientRect();
    return [...document.querySelectorAll(".glass")].map((card) => card.getBoundingClientRect())
      .filter((r) => r.bottom > 0 && r.top < innerHeight).map((r) => [r.left - box.left, r.top - box.top, r.width, r.height]);
  };
  let shape = new Path2D(), sinceFrost = 0;
  function cutToCards(cards) {
    let outline = "";
    for (const [x, y, width, height] of cards) {
      outline += `M${x + R} ${y}h${width - 2 * R}a${R} ${R} 0 0 1 ${R} ${R}v${height - 2 * R}a${R} ${R} 0 0 1 ${-R} ${R}h${2 * R - width}a${R} ${R} 0 0 1 ${-R} ${-R}v${2 * R - height}a${R} ${R} 0 0 1 ${R} ${-R}z`;
    }
    shape = new Path2D(outline);
    soft.style.clipPath = `path("${outline || "M0 0"}")`;
  }

  function draw(cards, moved) {
    if (!w) return;
    if (moved) cutToCards(cards);
    trace(ctx, 2, 1, cards);
    ctx.save();
    ctx.clip(shape);
    ctx.clearRect(0, 0, w, h);
    ctx.restore();
    if (!moved && ++sinceFrost < FROST_EVERY) return;
    trace(glow, 4, 3); // thicker, or it would hardly show once blurred
    sinceFrost = 0;
  }

  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let last = 0, raf = 0, timer = 0;
  function frame(now) {
    const cards = cardsIn(), place = [w, h, palette, ...cards].join(), moved = place !== drawn;
    // Still during a theme switch too, or its animation would stutter.
    const due = !reduced && !document.documentElement.dataset.themeTransition && now - last >= DRAW_MS;
    if (due) {
      drift();
      for (let i = 0; i < STEPS_PER_DRAW; i++) { step(); push(); }
      angle += SPIN;
      last = now;
    }
    if (due || moved) draw(cards, moved);
    drawn = place;
    // Follow a moving card frame by frame. Otherwise sleep until the next drawing.
    raf = moved ? requestAnimationFrame(frame) : 0;
    if (!moved) timer = setTimeout(wake, Math.max(0, last + DRAW_MS - now) || DRAW_MS);
  }
  function wake() {
    clearTimeout(timer);
    raf ||= requestAnimationFrame(frame);
  }
  wake();
  // Whatever may move a card.
  watch(new MutationObserver(wake), document.body, { subtree: true, childList: true, attributeFilter: ["class", "style"] });
  addEventListener("scroll", wake, { passive: true, capture: true });
  stops.push(() => { removeEventListener("scroll", wake, { capture: true }); clearTimeout(timer); cancelAnimationFrame(raf); });
  return stop;
}
