// The welcome popup's map: topics as points, their sources gathered around them (docs/topics.md). The server
// places each topic and names its sources (/welcome/place). Without JS the popup is plain inputs.
// Loaded before app.js, which calls this on every page with its shared helpers.
function initAboutMap({ REDUCED, move, fadeOut, reflow }) {
  const map = document.querySelector("[data-about-map]");
  if (!map) return;
  const form = map.closest("form");
  const count = form.querySelector("[data-about-count]");
  const entry = form.querySelector("[data-about-entry]");
  const input = entry.querySelector("[data-about-input]");
  const chips = entry.querySelector("[data-about-chips]");
  const threads = map.querySelector(".about-links");
  const tip = map.querySelector("[data-about-tip]");
  const fallback = form.querySelector("[data-about-fallback]");
  const media = [...form.querySelectorAll("[data-about-media] input")];  // the kinds of source to look among
  const max = Number(map.dataset.max);
  const earlier = [...fallback.querySelectorAll("input")].map((i) => i.value.trim()).filter(Boolean);
  fallback.remove();
  map.hidden = entry.hidden = false;

  let catalog = null;          // source id -> {name, description}, once the map is in
  const interests = [];        // {text, el, at, matches: source id -> closeness, best, lines: source id -> <line>, ...motion}
  const sources = new Map();   // id -> {id, info, el, from: the interests it came out of, ...motion}
  const nodeOf = new WeakMap(); // element -> its interest or source, for the tooltip

  // The server's places are inside a ring of 1; here the ring is an ellipse filling the map.
  const toPx = ({ x, y }) => {
    const w = map.clientWidth, h = map.clientHeight;
    return { x: w / 2 + x * (w / 2 - 70), y: h / 2 + y * (h / 2 - 28) };
  };
  // Each node keeps a box around its point (l, r, t, b) that others keep out of.
  const node = (className, from, at) => {
    const el = document.createElement("span");
    el.className = className;
    map.append(el);
    const r = el.offsetWidth / 2 + 4;
    const n = { el, x: from.x, y: from.y, vx: 0, vy: 0, at, box: { l: -r, r, t: -r, b: r }, phase: Math.random() * 7 };
    nodeOf.set(el, n);
    return n;
  };

  // How well a source fits an interest: 1 for its best match, 0 for its weakest.
  const fit = (item, id) => {
    const low = Math.min(...item.matches.values());
    return item.best === low ? 1 : (item.matches.get(id) - low) / (item.best - low);
  };

  // A topic goes where the server placed it. A source goes around its topic, further out the weaker it fits,
  // each next one in the biggest gap left (the golden angle); or between the topics it's about.
  function goal(n) {
    if (!n.from) return toPx(n.at);
    const near = [...n.from];
    const x = near.reduce((sum, i) => sum + i.x, 0) / near.length;
    const y = near.reduce((sum, i) => sum + i.y, 0) / near.length;
    if (near.length > 1) return { x, y };
    const item = near[0], rank = [...item.matches.keys()].indexOf(n.id);
    const reach = 32 + 48 * (1 - fit(item, n.id)), angle = item.phase + rank * 2.4;
    return { x: x + Math.cos(angle) * reach * 1.4, y: y + Math.sin(angle) * reach };  // the map is wider than tall
  }

  // The better a source fits any of its interests, the bigger its dot.
  function resize(source) {
    const size = 5 + 5 * Math.max(...[...source.from].map((i) => fit(i, source.id)));
    source.el.style.setProperty("--size", `${size}px`);
    const r = size / 2 + 4;
    source.box = { l: -r, r, t: -r, b: r };
  }

  async function loadMap() {
    const note = map.querySelector("[data-about-wait]");
    if (note.hidden && !REDUCED) note.animate([{ opacity: 0 }, {}], { duration: 300, easing: "ease-out" });
    note.hidden = false;  // the first time it can take a while: the model downloads
    const res = await fetch("/welcome/map").catch(() => null);  // null: okaeri is restarting, or gone
    if (!map.isConnected) return;
    if (!res?.ok) return setTimeout(loadMap, res?.status === 503 ? 3000 : 10000);
    await fadeOut(note, { opacity: 0 }, 200);
    note.hidden = true;
    const { sources: list } = await res.json();
    catalog = new Map(list.map((s) => [s.id, s]));
    stir();
    interests.forEach(place);  // the ones you wrote while it loaded
  }

  async function place(item) {
    if (!catalog) return;  // loadMap places it once the map is in
    const asked = item.asked = {};  // a kind unticked meanwhile asks again: only the last answer counts
    const body = new URLSearchParams([["text", item.text], ...media.filter((m) => m.checked).map((m) => ["media", m.value])]);
    const res = await fetch("/welcome/place", { method: "POST", body }).catch(() => null);
    if (!map.isConnected || !interests.includes(item) || item.asked !== asked) return;  // removed meanwhile
    if (!res?.ok) return setTimeout(() => place(item), 3000);
    const { x, y, sources: matches } = await res.json();
    Object.assign(item, {
      at: { x, y }, found: matches.length, best: matches[0]?.closeness,
      matches: new Map(matches.map((m) => [m.id, m.closeness])),
    });
    item.el.classList.remove("waiting");
    stir();
    matches.forEach((m, n) => setTimeout(() => item.asked === asked && sprout(item, m.id), 500 + n * 120));  // once it has nearly arrived
  }

  function sprout(item, id) {
    if (!map.isConnected || !interests.includes(item)) return;
    if (!sources.has(id)) sources.set(id, Object.assign(node("about-source", item), { id, info: catalog.get(id), from: new Set() }));
    const source = sources.get(id);
    source.from.add(item);
    resize(source);
    counted();
    const line = document.createElementNS("http://www.w3.org/2000/svg", "line");
    threads.append(line);
    item.lines.set(id, line);
    stir();
  }

  // The sources on the map are the ones Start follows, except the ones you left out.
  // Nothing to say before the first one is found.
  const counted = () => {
    const n = [...sources.values()].filter((s) => !s.left).length;
    count.textContent = sources.size ? `${n} ${n === 1 ? "source" : "sources"} to follow` : "";
  };
  // Click a source to leave it out (a hidden "drop" field says so), and again to take it back.
  map.addEventListener("click", (e) => {
    const source = nodeAt(e.target);
    if (!source?.from) return;
    if (source.left) source.left.remove();
    source.left = source.left ? null : form.appendChild(Object.assign(document.createElement("input"), { type: "hidden", name: "drop", value: source.id }));
    source.el.classList.toggle("off", !!source.left);
    counted();
    describe(source);
  });

  function add(text) {
    text = text.trim().slice(0, 100);
    if (!text || interests.length >= max || interests.some((i) => i.text.toLowerCase() === text.toLowerCase())) return;
    // It comes up out of the input, and waits there until the server has placed it.
    const start = { x: map.clientWidth / 2 + (Math.random() - 0.5) * 60, y: map.clientHeight };
    const waitAt = { x: (Math.random() - 0.5) * 0.4, y: 0.7 };
    const item = Object.assign(node("about-point waiting", start, waitAt), { text, lines: new Map() });
    item.vy = -6;
    const value = Object.assign(document.createElement("input"), { type: "hidden", name: "about", value: text });
    form.append(value);
    const chip = document.createElement("li");
    const remove = Object.assign(document.createElement("button"), { type: "button", className: "chip-btn", textContent: `${text} ×` });
    remove.setAttribute("aria-label", `Remove ${text}`);
    remove.addEventListener("click", () => drop(item, chip, value));
    remove.addEventListener("pointerenter", () => focus(item));
    remove.addEventListener("pointerleave", () => focus(null));
    chip.append(remove);
    chips.append(chip);
    move(chip, { opacity: [0, 1], scale: [0.9, 1] });
    interests.push(item);
    full();
    stir();
    place(item);
  }

  function drop(item, chip, value) {
    interests.splice(interests.indexOf(item), 1);
    fadeOut(item.el, { opacity: 0, scale: 0 }, 200).then(() => item.el.remove());
    chip.inert = true;  // no second click while it goes
    focus(null);  // it was under the pointer, and inert won't say when that ends
    const others = [...chips.children].filter((c) => c !== chip);
    fadeOut(chip, { opacity: 0, transform: "scale(0.9)" }).then(() => reflow(others, () => chip.remove()));
    value.remove();
    forget(item);
    full();
    stir();
    input.focus();
  }

  // Takes a topic's sources off the map; one that no other topic of yours is near fades out.
  function forget(item) {
    for (const [id, line] of item.lines) {
      fadeOut(line, { opacity: 0 }, 200).then(() => line.remove());
      const source = sources.get(id);
      source.from.delete(item);
      if (source.from.size) {
        resize(source);
        continue;
      }
      sources.delete(id);
      source.left?.remove();
      source.el.classList.add("leaving");
      setTimeout(() => source.el.remove(), 300);
    }
    item.lines.clear();
    counted();
  }
  // Another kind of source ticked or unticked: every topic looks for its sources again.
  for (const m of media) {
    m.addEventListener("change", () => {
      if (!media.some((other) => other.checked)) return void (m.checked = true);  // none would be all: keep one
      for (const item of interests) {
        forget(item);
        place(item);
      }
      stir();
    });
  }

  // Also: the map only takes its room once there's a topic on it (style.css: .closed).
  const full = () => {
    map.classList.toggle("closed", !interests.length);
    input.disabled = interests.length >= max;
    input.placeholder = input.disabled ? "That's plenty to start with" : "Type a topic and press Enter, like: black holes";
  };

  input.addEventListener("keydown", (e) => {
    if (e.key !== "Enter") return;
    e.preventDefault();  // not the form's Next
    add(input.value);
    input.value = "";
  });
  // Start with something still typed takes it along.
  form.addEventListener("submit", () => add(input.value));

  const nodeAt = (target) => nodeOf.get(target.closest(".about-point, .about-source"));
  // Lights a point, its threads and the points at their other ends (style.css: .lit), or nothing (null).
  // An interest lights all its sources; a source lights the interests it came out of.
  function focus(n) {
    map.classList.toggle("focused", !!n);
    for (const el of map.querySelectorAll(".lit")) el.classList.remove("lit");
    if (!n) return;
    for (const item of n.from ? n.from : [n]) {
      item.el.classList.add("lit");
      for (const [id, line] of item.lines) {
        if (n.from && id !== n.id) continue;
        line.classList.add("lit");
        sources.get(id).el.classList.add("lit");
      }
    }
  }
  // The tooltip's words: what a point is, and for a source what a click does.
  function describe(n) {
    const title = document.createElement("strong");
    const text = document.createElement("span");
    const hint = document.createElement("span");
    title.textContent = n.info ? n.info.name : n.text;
    text.textContent = n.info ? n.info.description
      : n.el.classList.contains("waiting") ? "Finding its place…"
      : n.found ? "" : "No source covers it closely. It still gets a tab.";
    hint.className = "about-hint";
    hint.textContent = !n.info ? "" : n.left ? "Left out. Click to follow it." : "Click to leave it out.";
    tip.replaceChildren(title, ...[text, hint].filter((el) => el.textContent));
  }
  map.addEventListener("pointerover", (e) => {
    const n = nodeAt(e.target);
    const appearing = tip.hidden && n;
    tip.hidden = !n;
    focus(n ?? null);
    if (!n) return;
    if (appearing && !REDUCED) tip.animate([{ opacity: 0 }, {}], { duration: 140, easing: "ease-out" });
    describe(n);
    const left = Math.min(n.x + 14, map.clientWidth - tip.offsetWidth);
    tip.style.transform = `translate(${left}px, ${n.y + 14}px)`;
  });
  map.addEventListener("pointerout", (e) => {
    if (!nodeAt(e.target)) return;
    tip.hidden = true;
    focus(null);
  });

  // A change (stir) gives the map life for SETTLE_MS: points spring to their places and push apart, slowing down.
  // At rest each point still wanders a few px; only the drawing moves, so nothing pushes back.
  const SETTLE_MS = 2000;
  const WANDER_PX = { interest: 1.5, source: 2.5 };  // sources, small and further out, a little more
  let calmAt = 0, moving = false, calm = 0;
  function stir() {
    calmAt = performance.now() + SETTLE_MS;
    if (!moving) requestAnimationFrame(frame);
    moving = true;
  }
  new ResizeObserver(stir).observe(map);  // more chips below make it smaller: everything moves in

  function frame(now) {
    if (!map.isConnected || (REDUCED && now > calmAt)) return void (moving = false);
    const life = Math.max(0, (calmAt - now) / SETTLE_MS), t = now / 1000;
    const all = [...interests, ...sources.values()];
    if (life > 0) settle(all, life, t);
    calm += ((life > 0 ? 0 : 1) - calm) * 0.02;
    for (const n of all) {
      const reach = calm * (n.from ? WANDER_PX.source : WANDER_PX.interest), pace = 0.5 + (n.phase % 1) * 0.3;
      n.shownX = n.x + Math.sin(t * pace + n.phase) * reach;
      n.shownY = n.y + Math.cos(t * pace * 0.8 + n.phase * 1.7) * reach;
      // translate, not transform: scale (pop-in, hover) then works around the point itself, not the map's corner.
      n.el.style.translate = `${n.shownX}px ${n.shownY}px`;
    }
    for (const item of interests) {
      for (const [id, line] of item.lines) {
        const s = sources.get(id);
        line.setAttribute("x1", item.shownX); line.setAttribute("y1", item.shownY);
        line.setAttribute("x2", s.shownX); line.setAttribute("y2", s.shownY);
      }
    }
    requestAnimationFrame(frame);
  }

  // One step of the forces: springs to their places, drift, and overlapping points pushing apart.
  function settle(all, life, t) {
    const damping = 0.5 + 0.32 * life;
    for (const n of all) {
      n.goal = goal(n);
      const gx = n.goal.x + Math.sin(t * 2.2 + n.phase) * 5 * life, gy = n.goal.y + Math.cos(t * 1.9 + n.phase) * 5 * life;
      n.vx = (n.vx + (gx - n.x) * 0.035) * damping;
      n.vy = (n.vy + (gy - n.y) * 0.035) * damping;
    }
    for (let i = 0; i < all.length; i++) {
      for (let j = i + 1; j < all.length; j++) {
        const a = all[i], b = all[j];
        const ox = Math.min(a.x + a.box.r, b.x + b.box.r) - Math.max(a.x + a.box.l, b.x + b.box.l);
        const oy = Math.min(a.y + a.box.b, b.y + b.box.b) - Math.max(a.y + a.box.t, b.y + b.box.t);
        if (ox <= 0 || oy <= 0) continue;
        // Out along the side that overlaps least.
        if (oy < ox) {
          const push = (Math.sign(b.y - a.y) || 1) * oy * 0.05;
          a.vy -= push; b.vy += push;
        } else {
          const push = (Math.sign(b.x - a.x) || 1) * ox * 0.05;
          a.vx -= push; b.vx += push;
        }
      }
    }
    const w = map.clientWidth, h = map.clientHeight;
    for (const n of all) {
      if (REDUCED) Object.assign(n, n.goal);
      else { n.x += n.vx; n.y += n.vy; }
      n.x = Math.min(Math.max(n.x, -n.box.l), w - n.box.r);
      n.y = Math.min(Math.max(n.y, -n.box.t), h - n.box.b);
    }
  }

  counted();
  full();
  earlier.forEach(add);
  loadMap();
  stir();
}
