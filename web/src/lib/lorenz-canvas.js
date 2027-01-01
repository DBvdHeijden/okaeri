// Draws the figure without a graphics card. That's much slower, so lorenz.js then lets it stand still.
export function paintWithCanvas(canvas, TRAIL) {
  const BUCKETS = 40, WIDTH_LEVELS = 7; // steps of age and thickness: points that share both share a stroke
  const R = 20, SOFT = 1 / 3; // the cards' corners, and the blurred canvas's scale: blurred, it needs no more
  const ctx = canvas.getContext("2d");
  const soft = canvas.cloneNode();
  canvas.after(soft);
  const glow = soft.getContext("2d");

  function trace(ctx, every, thicker, { w, h, scale, cx, cy, points, head, count, angle, palette }) {
    const cos = Math.cos(angle), sin = Math.sin(angle), start = (head - count + TRAIL) % TRAIL;
    const gradient = ctx.createLinearGradient(0, cy - 50 * scale, 0, cy); // the figure's ends (z runs 0..50)
    palette.forEach((colour, end) => gradient.addColorStop(end, `rgb(${colour})`));
    ctx.clearRect(0, 0, w, h);
    ctx.lineJoin = "round";
    ctx.strokeStyle = gradient;
    let stroke = "", px, py, mx, my;
    for (let k = 0; k < count; k += every) {
      const i = ((start + k) % TRAIL) * 3, x = points[i], y = points[i + 1];
      const nx = cx + (x * cos - y * sin) * scale, ny = cy - points[i + 2] * scale;
      const near = Math.min(1, Math.max(0, (x * sin + y * cos + 28) / 56)); // thicker towards the viewer
      const newest = Math.floor((count - k) / 10); // the last few fade in: no hard end while it draws itself
      const age = newest < 6 ? BUCKETS + newest : Math.floor((k * BUCKETS) / count), level = Math.round(near * (WIDTH_LEVELS - 1));
      if (`${age} ${level}` !== stroke) {
        if (stroke) ctx.stroke();
        stroke = `${age} ${level}`;
        ctx.globalAlpha = 0.65 * (age < BUCKETS ? ((age + 1) / BUCKETS) ** 2 : newest / 6);
        ctx.lineWidth = (0.7 + (2.3 * level) / (WIDTH_LEVELS - 1)) * thicker;
        ctx.beginPath();
        ctx.moveTo(mx ?? nx, my ?? ny);
      }
      mx = ((px ?? nx) + nx) / 2; my = ((py ?? ny) + ny) / 2;
      ctx.quadraticCurveTo(px ?? nx, py ?? ny, mx, my);
      px = nx; py = ny;
    }
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  function draw(figure) {
    const { w, h, dpr, cards, frost } = figure;
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    soft.width = Math.ceil(w * SOFT); soft.height = Math.ceil(h * SOFT);
    ctx.scale(dpr, dpr);
    glow.scale(SOFT, SOFT);
    trace(ctx, 2, 1, figure);
    if (cards.length) trace(glow, 4, 3, figure); // thicker, or it would hardly show once blurred
    const outline = cards.filter(([, , , , opacity]) => opacity).map(([x, y, width, height]) =>
      `M${x + R} ${y}h${width - 2 * R}a${R} ${R} 0 0 1 ${R} ${R}v${height - 2 * R}a${R} ${R} 0 0 1 ${-R} ${R}h${2 * R - width}a${R} ${R} 0 0 1 ${-R} ${-R}v${2 * R - height}a${R} ${R} 0 0 1 ${R} ${-R}z`).join("");
    soft.style.clipPath = `path("${outline || "M0 0"}")`;
    soft.style.filter = `blur(22px) saturate(1.3) opacity(${frost})`;
    ctx.globalCompositeOperation = "destination-out";
    ctx.globalAlpha = frost;
    ctx.fill(new Path2D(outline));
  }

  return { draw, stop: () => soft.remove() };
}
