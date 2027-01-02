// The map where you pick topics: topics as points, their sources gathered around them. React draws what's around it;
// the points themselves move every frame, so they're plain elements here.
import type { Placed, Source } from "@/data";

type Point = { x: number; y: number };
type Box = { l: number; r: number; t: number; b: number };
interface Node extends Point {
  el: HTMLElement;
  vx: number;
  vy: number;
  shownX: number;
  shownY: number;
  box: Box;
  phase: number;
}
interface TopicNode extends Node {
  kind: "topic";
  text: string;
  at: Point; // inside a circle of radius 1
  asked: object; // the latest question about it: an answer to an earlier one doesn't count
  found: number | null; // how many sources, once it's placed
  best: number;
  matches: Map<string, number>; // source id -> closeness
  lines: Map<string, SVGLineElement>; // source id -> its thread
  had: string[]; // its sources from before you left them all out
}
interface SourceNode extends Node {
  kind: "source";
  id: string;
  info: Source;
  from: Set<TopicNode>; // the topics it came out of; none for a source on its own
}

export interface Hint {
  title: string;
  text: string;
  hint: string;
  x: number;
  y: number;
}
export interface MapOptions {
  sources: Map<string, Source>;
  out: Set<string>; // sources left out; clicks change it
  place: (text: string) => Promise<Placed>;
  onChange: () => void; // topics() may say something else now
  onHint: (hint: Hint | null) => void;
  onOpen?: (text: string) => void; // an overview: a topic opens with a click, and so does a source in it
  onLeave?: (ids: string[], out: boolean) => void;
}

const SETTLE_MS = 2200;
const SPROUT_MS = 900; // for all of a topic's sources to come out
const PULL = 0.02; // towards its place, soft enough to glide there without shooting past
const PUSH = 0.05; // away from a point it overlaps
const WANDER_PX = { topic: 1.5, source: 2.5 }; // sources, small and further out, a little more

export function createTopicMap(map: HTMLElement, threads: SVGElement, options: MapOptions) {
  const REDUCED = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const topics: TopicNode[] = [];
  const sources = new Map<string, SourceNode>();
  let own: string[] = []; // sources that are there on their own
  const nodeOf = new WeakMap<Element, TopicNode | SourceNode>();
  let gone = false;

  // The places are inside a ring of 1; here the ring is an ellipse filling the map.
  const toPx = ({ x, y }: Point) => {
    const w = map.clientWidth, h = map.clientHeight;
    return { x: w / 2 + x * (w / 2 - 70), y: h / 2 + y * (h / 2 - 28) };
  };

  // Each node keeps a box around its point that others keep out of.
  function node(className: string, from: Point): Node {
    const el = document.createElement("span");
    el.className = className;
    map.append(el);
    const r = el.offsetWidth / 2 + 4;
    return { el, x: from.x, y: from.y, vx: 0, vy: 0, shownX: from.x, shownY: from.y, box: { l: -r, r, t: -r, b: r }, phase: Math.random() * 7 };
  }

  // How well a source fits a topic: 1 for its best match, 0 for its weakest.
  function fit(topic: TopicNode, id: string): number {
    const low = Math.min(...topic.matches.values());
    return topic.best === low ? 1 : (topic.matches.get(id)! - low) / (topic.best - low);
  }

  // A topic goes where it was placed. A source goes around its topic, further out the weaker it fits, each next one in
  // the biggest gap left (the golden angle); or between the topics it's about, spread out the same way. Those on
  // their own fan out across from the topics; in an overview they spread over the map.
  function goal(n: TopicNode | SourceNode): Point {
    if (n.kind === "topic") return toPx(n.at);
    const near = [...n.from];
    if (!near.length) {
      const nth = own.indexOf(n.id), sum = (axis: "x" | "y") => topics.reduce((total, t) => total + t.at[axis], 0);
      const reach = options.onOpen ? Math.sqrt((nth + 0.5) / own.length) : 0.75;
      const angle = options.onOpen ? nth * 2.4 - 0.8 : Math.atan2(-sum("y"), -sum("x")) + (nth % 2 ? 1 : -1) * Math.ceil(nth / 2) * 0.45;
      return toPx({ x: Math.cos(angle) * reach, y: Math.sin(angle) * reach });
    }
    const x = near.reduce((sum, t) => sum + t.x, 0) / near.length;
    const y = near.reduce((sum, t) => sum + t.y, 0) / near.length;
    if (near.length > 1) {
      const alike = [...sources.values()].filter((s) => s.from.size === near.length && near.every((t) => s.from.has(t)));
      return around({ x, y }, near[0].phase, alike.indexOf(n), alike.length, 0, 24 * Math.sqrt(alike.length - 1));
    }
    const topic = near[0], count = topic.matches.size;
    return around(topic, topic.phase, [...topic.matches.keys()].indexOf(n.id), count, 42, Math.min(48 + 22 * Math.sqrt(count), room(topic)));
  }

  // The nth place of so many, spread evenly between two distances from a point.
  function around({ x, y }: Point, phase: number, nth: number, count: number, inner: number, outer: number): Point {
    const reach = Math.sqrt(inner ** 2 + (outer ** 2 - inner ** 2) * ((nth + 0.5) / count)), angle = phase + nth * 2.4;
    return { x: x + Math.cos(angle) * reach * 1.4, y: y + Math.sin(angle) * reach }; // the map is wider than tall
  }

  // How far a topic's sources can go: not past the map's edge, and not much over halfway to the next topic.
  function room(topic: TopicNode) {
    const others = topics.filter((t) => t !== topic).map((t) => Math.hypot((t.x - topic.x) / 1.4, t.y - topic.y) * 0.6);
    return Math.max(60, Math.min(map.clientHeight / 2 - 10, map.clientWidth / 2.8 - 10, ...others));
  }

  // The better a source fits any of its topics, the bigger its dot.
  function resize(source: SourceNode) {
    const size = source.from.size ? 5 + 5 * Math.max(...[...source.from].map((t) => fit(t, source.id))) : 8;
    source.el.style.setProperty("--size", `${size}px`);
  }

  async function place(topic: TopicNode) {
    const asked = (topic.asked = {});
    const placed = await options.place(topic.text).catch(() => null);
    if (gone || !topics.includes(topic) || topic.asked !== asked) return;
    if (!placed) return void setTimeout(() => { if (!gone && topics.includes(topic)) place(topic); }, 3000);
    topic.at = placed;
    topic.found = placed.sources.length;
    topic.best = placed.sources[0]?.closeness ?? 0;
    topic.matches = new Map(placed.sources.map((s) => [s.id, s.closeness]));
    topic.el.classList.remove("waiting");
    options.onChange();
    showOut();
    stir();
    // Once it has nearly arrived. Many sources follow each other faster, so the last one is never long in coming.
    const gap = Math.min(100, SPROUT_MS / placed.sources.length);
    placed.sources.forEach((s, n) => setTimeout(() => { if (topic.asked === asked) sprout(topic, s.id); }, 450 + n * gap));
  }

  function appear(id: string, from: Point): SourceNode | undefined {
    const info = options.sources.get(id);
    if (sources.has(id) || !info) return sources.get(id);
    const source: SourceNode = { ...node("map-source", from), kind: "source", id, info, from: new Set() };
    source.el.classList.toggle("off", options.out.has(id));
    sources.set(id, source);
    nodeOf.set(source.el, source);
    return source;
  }

  function vanish(source: SourceNode) {
    sources.delete(source.id);
    source.el.classList.add("leaving");
    setTimeout(() => source.el.remove(), 300);
  }

  function sprout(topic: TopicNode, id: string) {
    if (gone || !topics.includes(topic)) return;
    const source = appear(id, topic);
    if (!source) return;
    source.from.add(topic);
    resize(source);
    const line = document.createElementNS("http://www.w3.org/2000/svg", "line");
    threads.append(line);
    topic.lines.set(id, line);
    options.onChange();
    stir();
  }

  async function fadeOut(el: Element, to: Keyframe) {
    if (!REDUCED) await el.animate([{}, to], { duration: 200, easing: "ease-in", fill: "forwards" }).finished;
    el.remove();
  }

  // Takes a topic's sources off the map; one that no other topic is near fades out.
  function forget(topic: TopicNode) {
    for (const [id, line] of topic.lines) {
      fadeOut(line, { opacity: 0 });
      const source = sources.get(id)!;
      source.from.delete(topic);
      if (source.from.size || own.includes(id)) resize(source);
      else vanish(source);
    }
    topic.lines.clear();
  }

  // Lights a point, its threads and the points at their other ends, or nothing.
  function light(n: TopicNode | SourceNode | null) {
    map.classList.toggle("map-focused", !!n);
    for (const el of map.querySelectorAll(".lit")) el.classList.remove("lit");
    if (!n) return;
    n.el.classList.add("lit");
    for (const topic of n.kind === "source" ? n.from : [n]) {
      topic.el.classList.add("lit");
      for (const [id, line] of topic.lines) {
        if (n.kind === "source" && id !== n.id) continue;
        line.classList.add("lit");
        sources.get(id)!.el.classList.add("lit");
      }
    }
  }

  const allOut = (topic: TopicNode) => [...topic.matches.keys()].every((id) => options.out.has(id));

  // Leaves sources out, or takes them back.
  function leave(ids: string[], out: boolean) {
    for (const id of ids) {
      if (out) options.out.add(id);
      else options.out.delete(id);
    }
    showOut();
    options.onLeave?.(ids, out);
    options.onChange();
  }
  function showOut() {
    for (const source of sources.values()) source.el.classList.toggle("off", options.out.has(source.id));
    for (const topic of topics) topic.el.classList.toggle("off", !!topic.found && allOut(topic));
  }

  function hintFor(n: TopicNode | SourceNode): Hint {
    const where = { x: n.x, y: n.y };
    if (options.onOpen) {
      if (n.kind === "topic") return { ...where, title: n.text, text: "", hint: "Click to open it." };
      const names = [...n.from].map((t) => t.text);
      const hint = names.length ? `In ${names.join(", ")}. Click to open ${names[0]}.` : options.out.has(n.id) ? "Not followed. Click to follow it again." : "In no topic. Click to stop following it.";
      return { ...where, title: n.info.name, text: n.info.description, hint };
    }
    if (n.kind === "source") {
      return { ...where, title: n.info.name, text: n.info.description, hint: options.out.has(n.id) ? "Left out. Click to follow it." : "Click to leave it out." };
    }
    const text = n.found === null ? "Finding its place…" : n.found ? "" : "No source covers it closely.";
    return { ...where, title: n.text, text, hint: !n.found ? "" : allOut(n) ? "Click to take its sources back." : "Click to leave all its sources out." };
  }

  const nodeAt = (target: EventTarget | null) => nodeOf.get((target as Element).closest(".map-topic, .map-source")!);
  function onOver(e: PointerEvent) {
    const n = nodeAt(e.target) ?? null;
    light(n);
    options.onHint(n && hintFor(n));
  }
  function onLeave() {
    light(null);
    options.onHint(null);
  }
  // Click a source to leave it out, and again to take it back. Click a topic for all of its sources.
  function onClick(e: MouseEvent) {
    const n = nodeAt(e.target);
    if (!n) return;
    const topic = n.kind === "topic" ? n : [...n.from][0];
    if (options.onOpen && topic) return options.onOpen(topic.text);
    if (n.kind === "source") leave([n.id], !options.out.has(n.id));
    else if (allOut(n)) leave(n.had.some((id) => n.matches.has(id)) ? n.had : [...n.matches.keys()], false);
    else {
      n.had = [...n.matches.keys()].filter((id) => !options.out.has(id));
      leave(n.had, true);
    }
    options.onHint(hintFor(n));
  }
  map.addEventListener("pointerover", onOver);
  map.addEventListener("pointerleave", onLeave);
  map.addEventListener("click", onClick);

  // A change (stir) gives the map life for SETTLE_MS: points spring to their places and push apart, slowing down.
  // At rest each point still wanders a few px; only the drawing moves, so nothing pushes back.
  let calmAt = 0, moving = false, calm = 0, last = 0;
  function stir() {
    calmAt = performance.now() + SETTLE_MS;
    if (!moving) {
      last = performance.now();
      requestAnimationFrame(frame);
    }
    moving = true;
  }

  function frame(now: number) {
    // On a phone it only looks for sources: the map itself isn't there.
    if (gone || !map.clientWidth || (REDUCED && now > calmAt)) return void (moving = false);
    const life = Math.min(1, Math.max(0, (calmAt - now) / SETTLE_MS)), t = now / 1000;
    // In 60ths of a second, so a 120 Hz screen doesn't play it twice as fast; a long pause doesn't make it jump.
    const step = Math.min(Math.max((now - last) / (1000 / 60), 0), 2);
    last = now;
    const all = [...topics, ...sources.values()];
    if (life > 0) settle(all, life, t, step);
    else if (map.closest("[inert]")) return void requestAnimationFrame(frame); // another topic is open
    calm += ((life > 0 ? 0 : 1) - calm) * 0.02 * step;
    for (const n of all) {
      const reach = REDUCED ? 0 : calm * WANDER_PX[n.kind], pace = 0.5 + (n.phase % 1) * 0.3;
      n.shownX = n.x + Math.sin(t * pace + n.phase) * reach;
      n.shownY = n.y + Math.cos(t * pace * 0.8 + n.phase * 1.7) * reach;
      // translate, not transform: scale (pop-in, hover) then works around the point itself, not the map's corner.
      n.el.style.translate = `${n.shownX}px ${n.shownY}px`;
    }
    for (const topic of topics) {
      for (const [id, line] of topic.lines) {
        const source = sources.get(id)!;
        const ends = { x1: topic.shownX, y1: topic.shownY, x2: source.shownX, y2: source.shownY };
        for (const [name, value] of Object.entries(ends)) line.setAttribute(name, String(value));
      }
    }
    requestAnimationFrame(frame);
  }

  // One step of the forces: springs to their places, drift, and overlapping points pushing apart.
  function settle(all: (TopicNode | SourceNode)[], life: number, t: number, step: number) {
    const damping = (0.66 + 0.12 * life) ** step;
    for (const n of all) {
      const to = goal(n);
      if (REDUCED) {
        Object.assign(n, to);
        continue;
      }
      n.vx = (n.vx + (to.x + Math.sin(t * 2.2 + n.phase) * 3 * life - n.x) * PULL * step) * damping;
      n.vy = (n.vy + (to.y + Math.cos(t * 1.9 + n.phase) * 3 * life - n.y) * PULL * step) * damping;
    }
    if (!REDUCED) pushApart(all, step);
    const w = map.clientWidth, h = map.clientHeight;
    for (const n of all) {
      n.x = Math.min(Math.max(n.x + n.vx * step, -n.box.l), w - n.box.r);
      n.y = Math.min(Math.max(n.y + n.vy * step, -n.box.t), h - n.box.b);
    }
  }

  function pushApart(all: (TopicNode | SourceNode)[], step: number) {
    // The fewer there are, the more room each source gets.
    const space = Math.min(18, 0.3 * Math.sqrt((map.clientWidth * map.clientHeight) / all.length));
    for (const n of all) if (n.kind === "source") n.box = { l: -space, r: space, t: -space, b: space };
    for (let i = 0; i < all.length; i++) {
      for (let j = i + 1; j < all.length; j++) {
        const a = all[i], b = all[j];
        const ox = Math.min(a.x + a.box.r, b.x + b.box.r) - Math.max(a.x + a.box.l, b.x + b.box.l);
        const oy = Math.min(a.y + a.box.b, b.y + b.box.b) - Math.max(a.y + a.box.t, b.y + b.box.t);
        if (ox <= 0 || oy <= 0) continue;
        const firm = a.kind === "topic" && b.kind === "source"; // a topic stays put, its sources go around it
        // Out along the side that overlaps least, gently too when they start on top of each other.
        if (oy < ox) {
          const push = (Math.sign(b.y - a.y) || 1) * Math.min(oy, 10) * PUSH * step;
          if (!firm) a.vy -= push;
          b.vy += push;
        } else {
          const push = (Math.sign(b.x - a.x) || 1) * Math.min(ox, 10) * PUSH * step;
          if (!firm) a.vx -= push;
          b.vx += push;
        }
      }
    }
  }

  const resized = new ResizeObserver(stir);
  resized.observe(map);

  // It comes up out of the bottom, and waits there until it's placed.
  function add(text: string) {
    const start = { x: map.clientWidth / 2 + (Math.random() - 0.5) * 60, y: map.clientHeight };
    const topic: TopicNode = {
      ...node("map-topic waiting", start), kind: "topic", text, at: { x: (Math.random() - 0.5) * 0.4, y: 0.7 },
      asked: {}, found: null, best: 0, matches: new Map(), lines: new Map(), had: [], vy: -3,
    };
    if (options.onOpen) {
      const name = Object.assign(document.createElement("span"), { className: "map-name", textContent: text });
      topic.el.append(name);
      const half = name.offsetWidth / 2;
      topic.box = { l: -half, r: half, t: topic.box.t, b: name.offsetHeight + 12 };
    }
    nodeOf.set(topic.el, topic);
    topics.push(topic);
    place(topic);
  }

  function remove(topic: TopicNode) {
    topics.splice(topics.indexOf(topic), 1);
    light(null);
    forget(topic);
    fadeOut(topic.el, { opacity: 0, scale: 0 });
  }

  // Look for its sources again.
  function again(topic: TopicNode) {
    forget(topic);
    topic.found = null;
    place(topic);
  }

  return {
    // These phrases, each a point. A reworded one moves from where it was.
    show(texts: string[]) {
      const old = topics.filter((t) => !texts.includes(t.text));
      for (const text of texts.filter((text) => !topics.some((t) => t.text === text))) {
        const topic = old.shift();
        if (!topic) {
          add(text);
          continue;
        }
        topic.text = text;
        again(topic);
      }
      old.forEach(remove);
      options.onChange();
      stir();
    },
    // Sources that are there on their own, whatever the topics find.
    showOwn(ids: string[]) {
      const before = own;
      own = ids;
      for (const id of ids) {
        const source = appear(id, { x: map.clientWidth / 2, y: map.clientHeight });
        if (source) resize(source);
      }
      for (const id of before) {
        const source = sources.get(id);
        if (source && !source.from.size && !ids.includes(id)) vanish(source);
      }
      stir();
    },
    // Other kinds of source to look among: every topic looks again.
    replace() {
      topics.forEach(again);
      options.onChange();
      stir();
    },
    light(text: string | null) {
      light(topics.find((t) => t.text === text) ?? null);
    },
    placing: () => topics.some((t) => t.found === null),
    topics: () => topics.map((t) => ({ text: t.text, found: [...t.matches.keys()] })),
    leave,
    destroy() {
      gone = true;
      resized.disconnect();
      map.removeEventListener("pointerover", onOver);
      map.removeEventListener("pointerleave", onLeave);
      map.removeEventListener("click", onClick);
      for (const n of [...topics, ...sources.values()]) n.el.remove();
      threads.replaceChildren();
    },
  };
}
