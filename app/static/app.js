(() => {
  const root = document.documentElement;
  const REDUCED = matchMedia("(prefers-reduced-motion: reduce)").matches;

  // Whatever changes size or place moves by one spring (Motion, motion.js): every fold, pill, panel and row settles
  // the same way, and a change of mind halfway carries on from where it was. Fades, which only come and go, stay
  // short and plain (fadeOut, and the stylesheet's). style.css's --ease-out is this spring's curve.
  const SPRING = { type: "spring", visualDuration: 0.32, bounce: 0 };
  const POP = { type: "spring", visualDuration: 0.3, bounce: 0.5 };  // a small answer to a press
  const moving = new WeakMap();  // element -> what's moving it
  const styleOf = (key) => ({ x: "transform", y: "transform", scale: "transform" })[key] ?? key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
  // Stops what's moving `el`, where it is, and hands its style back to the stylesheet (Motion writes each frame,
  // the last one too, on the element). Measure before you call this, if you go on from there.
  const release = (el) => {
    const now = moving.get(el);
    if (!now) return;
    moving.delete(el);
    now.animation.stop();
    const clear = () => { for (const key of Object.keys(now.keyframes)) el.style.removeProperty(styleOf(key)); };
    clear();
    // Motion writes its last frame a frame late: clear that too, unless something new is moving it by then.
    requestAnimationFrame(() => { if (!moving.has(el)) clear(); });
  };
  // Moves `el` (Motion's keyframes: { height: [from, to], x: [from, to] }), then releases it. Resolves once it's
  // there; never, if something else took over on the way.
  const move = (el, keyframes, options = SPRING) => {
    release(el);
    if (REDUCED) return Promise.resolve();
    const animation = Motion.animate(el, keyframes, options);
    moving.set(el, { animation, keyframes });
    return new Promise((there) => animation.finished.then(() => {
      if (moving.get(el)?.animation !== animation) return;
      release(el);
      there();
    }));
  };

  // Theme: explicit choice overrides prefers-color-scheme.
  const currentTheme = () =>
    root.dataset.theme ||
    (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");

  document.addEventListener("click", (e) => {
    if (!e.target.closest("[data-theme-toggle]")) return;
    const next = currentTheme() === "dark" ? "light" : "dark";
    const apply = () => {
      root.dataset.theme = next;
      document.cookie = `theme=${next}; path=/; max-age=31536000; samesite=lax`;
    };
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!document.startViewTransition || reduced) return apply();
    // Dark drops down over the page; light pulls it back up.
    root.dataset.themeTransition = next === "dark" ? "down" : "up";
    document.startViewTransition(apply).finished.finally(() => {
      delete root.dataset.themeTransition;
    });
  });

  // Ask before doing something that can't be undone, in the line itself: the link becomes "Sure? Yes · No".
  // Without JS the link just does it.
  function initConfirms() {
    for (const box of document.querySelectorAll("[data-confirm]")) {
      const ask = box.querySelector("[data-ask]"), sure = box.querySelector("[data-sure]");
      const asking = (on) => {
        ask.hidden = on;
        sure.hidden = !on;
        (on ? sure.querySelector("[type=submit]") : ask).focus();
        if (!REDUCED) (on ? sure : ask).animate([{ opacity: 0 }, {}], { duration: 160, easing: "ease-out" });
      };
      ask.addEventListener("click", (e) => { e.preventDefault(); asking(true); });
      box.querySelector("[data-cancel]").addEventListener("click", () => asking(false));
      sure.addEventListener("keydown", (e) => { if (e.key === "Escape") asking(false); });
    }
  }

  // Ranking dials: a click glides the needle to the pointer, a drag follows it, and letting go settles
  // on the nearest 0.1. The browser jumps the value straight to the pointer, so while a glide runs we
  // put the value back and ease towards where it wanted to go. Setting one yourself sends "dial-set".
  const tenth = (v) => Math.min(Math.max(Math.round(v * 10) / 10, 0), 1);
  const easeOut = (t) => 1 - (1 - t) ** 3;
  function initDials() {
    for (const dial of document.querySelectorAll(".dial")) {
      let shown = +dial.value, target = shown, tween = 0, gliding = false, pressed = false;
      const show = (v) => {
        shown = v;
        dial.value = v;
        dial.style.setProperty("--v", v);
        dial.nextElementSibling.value = tenth(v).toFixed(1);
        dial.parentElement.toggleAttribute("data-off", tenth(v) === 0);
      };
      // Eases from where the needle is to `target`, which may keep moving while it runs.
      const glide = (ms) => {
        const id = ++tween, from = shown, start = performance.now();
        gliding = true;
        const frame = (now) => {
          if (id !== tween) return;  // a newer glide took over
          const t = REDUCED ? 1 : Math.min((now - start) / ms, 1);
          show(t < 1 ? from + (target - from) * easeOut(t) : target);
          if (t < 1) requestAnimationFrame(frame);
          else gliding = false;
        };
        requestAnimationFrame(frame);
      };
      const set = () => dial.dispatchEvent(new CustomEvent("dial-set", { bubbles: true, detail: target }));
      const settle = () => {
        if (target === tenth(target) && !pressed) return;  // pointerup and change both land here
        pressed = false;
        target = tenth(target);
        glide(160);
        set();
      };
      dial.addEventListener("pointerdown", () => { pressed = true; });
      dial.addEventListener("input", () => {
        target = +dial.value;
        if (!pressed && !gliding) return show(target);
        dial.value = shown;
        if (!gliding) glide(140);
      });
      // pointerup too: a quick click can end before the needle moves, and then there's no change event.
      dial.addEventListener("pointerup", settle);
      dial.addEventListener("change", settle);
      dial.addEventListener("keydown", (e) => {
        const dir = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key];
        if (!dir) return;
        e.preventDefault();
        target = tenth(tenth(target) + dir / 10);
        glide(160);
        set();
      });
    }
  }

  // Background work (model download, indexing) in Settings: refresh the text until it's done.
  function initProgress() {
    const progress = document.querySelector("[data-progress]");
    if (!progress?.textContent) return;
    const poll = setInterval(async () => {
      if (!progress.isConnected) return clearInterval(poll);  // you went to another page
      const text = await (await fetch("/progress")).text();
      progress.textContent = text;
      if (!text) clearInterval(poll);
    }, 5000);
  }

  // Post a form in the background; the page changes right away, and changes back if the save fails.
  // Success is a redirect (the server sends you back), which fetch reports as an opaque redirect.
  const save = (form, body, revert) =>
    fetch(form.action, { method: "POST", body, redirect: "manual" })
      .then((r) => { if (!r.ok && r.type !== "opaqueredirect") revert(); }, revert);

  // Something on its way out, by default as rows leave (.leaving in style.css). Resolves once it's gone from view.
  const fadeOut = async (el, to = { opacity: 0, transform: "translateY(-3px)" }, ms = 120) => {
    if (!REDUCED) await el.animate([{}, to], { duration: ms, easing: "ease-in", fill: "forwards" }).finished;
  };

  // Hide: the story fades out and the ones below move up into its place; History › Hidden brings it back.
  // If the save fails, reload to show the feed as it really is.
  document.addEventListener("submit", async (e) => {
    if (!e.target.matches("[data-hide]")) return;
    e.preventDefault();
    const row = e.target.closest(".row");
    save(e.target, null, () => location.reload());
    await fadeOut(row);
    if (paging) paging.remove(row);
    else row.remove();
  });

  // Like: the heart fills at once and the story stays; another click takes it back. Likes teach Recommended, and
  // are listed in History › Liked.
  document.addEventListener("submit", (e) => {
    if (!e.target.matches("[data-like]")) return;
    e.preventDefault();
    const btn = e.target.querySelector("button");
    save(e.target, new URLSearchParams({ rating: btn.value }), () => location.reload());
    const liked = btn.value === "up";
    btn.value = liked ? "none" : "up";
    btn.setAttribute("aria-pressed", liked);
    if (liked) move(btn, { scale: [0.7, 1] }, POP);
  });

  // Feed paging: split rows into pages that fit the viewport, so the page never
  // scrolls. Arrow buttons (and ←/→ keys) cycle through them, wrapping around.
  let paging = null;
  let shownFeed = "";  // the stories last loaded in, so the same ones don't load in again
  const LEAVE_MS = 120;

  function initPaging() {
    paging = null;
    const feed = document.querySelector(".feed");
    const pager = document.querySelector("[data-pager]");
    if (!feed || !pager) return;
    let rows = [...feed.querySelectorAll(".row")];
    const pageNum = pager.querySelector("[data-page-num]");
    let pages = [], current = 0, moving = 0;

    const show = (i, animate) => {
      current = (i + pages.length) % pages.length;
      const on = new Set(pages[current]);
      for (const row of rows) {
        row.toggleAttribute("data-off", !on.has(row));
        // A plain re-fit (resize, fonts loaded) lets running entrances finish.
        if (animate || !on.has(row)) row.classList.remove("entering", "leaving");
      }
      if (animate && !REDUCED) {
        void feed.offsetWidth; // restart the animation on rows that were already visible
        pages[current].forEach((row, n) => {
          row.style.setProperty("--i", n);
          row.classList.add("entering");
        });
      }
      pageNum.textContent = current + 1;
      pageNum.setAttribute("aria-label", `Page ${current + 1} of ${pages.length}`);
      pager.hidden = pages.length < 2;
    };

    // The rows on screen leave quickly. Shared by the pager and by switching tabs or views.
    const leave = async () => {
      if (REDUCED) return;
      for (const row of pages[current]) {
        row.classList.remove("entering");
        row.classList.add("leaving");
      }
      await new Promise((r) => setTimeout(r, LEAVE_MS));
    };

    // Rows leave quickly, then the next page loads in top to bottom.
    const move = async (d) => {
      const token = ++moving;
      await leave();
      if (token !== moving) return;
      show(current + d, true);
    };

    const paginate = (animate = false) => {
      const anchor = pages[current]?.find((row) => rows.includes(row));  // stay on this page, even if its first row left
      for (const row of rows) row.removeAttribute("data-off");
      pager.hidden = false;
      const padBottom = parseFloat(getComputedStyle(document.querySelector(".page")).paddingBottom);
      const pagerSpace = pager.offsetHeight + parseFloat(getComputedStyle(pager).marginTop);
      const available = innerHeight - feed.getBoundingClientRect().top - pagerSpace - padBottom - 1;

      pages = [];
      let page = [], used = 0;
      for (const row of rows) {
        const h = row.offsetHeight;
        if (page.length && used + h > available) { pages.push(page); page = []; used = 0; }
        page.push(row); used += h;
      }
      if (page.length) pages.push(page);
      // Reserve the full height, so the pager stays put on short pages.
      feed.style.minHeight = `${available}px`;

      const keep = pages.findIndex((p) => p.includes(anchor));
      show(keep < 0 ? 0 : keep, animate);
      feed.dataset.paged = "";
    };

    const remove = (row) => {
      const kept = rows.filter((r) => r !== row);
      reflow(kept, () => {
        rows = kept;
        row.remove();
        paginate();
      });
    };

    paging = { pager, paginate, move, remove, leave };
    // Rows load in when the feed is another one (a tab, a view, new stories); not when the page is merely drawn
    // again around the same stories: Settings opening or closing, the popup, a save.
    const stories = rows.map((row) => row.querySelector("a")?.href).join(" ");
    paginate(stories !== shownFeed);
    shownFeed = stories;
  }

  // A story's preview card (style.css) opens to its right when it fits there (32px gap, 320px card, a margin),
  // otherwise below it. Stories in the lower half of the window open it upwards.
  const placePreview = (e) => {
    const row = e.target.closest?.(".row, .rate-row");
    if (!row) return;
    const box = row.getBoundingClientRect();
    row.toggleAttribute("data-beside", document.documentElement.clientWidth - box.right >= 32 + 320 + 16);
    row.toggleAttribute("data-above", box.top > innerHeight / 2);
  };
  document.addEventListener("pointerover", placePreview);
  document.addEventListener("focusin", placePreview);

  document.addEventListener("click", (e) => {
    if (e.target.closest("[data-prev]")) paging?.move(-1);
    else if (e.target.closest("[data-next]")) paging?.move(1);
  });

  // Onboarding's stories (steps 6 and 7) turn like the feed's pages when you switch fields: they leave quickly, and
  // the next ones come in top to bottom.
  const leaveRows = async () => {
    if (paging) return paging.leave();
    const rows = document.querySelectorAll(".rate-list > .rate-row");
    if (REDUCED || !rows.length) return;
    for (const row of rows) {
      row.classList.remove("entering");
      row.classList.add("leaving");
    }
    await new Promise((r) => setTimeout(r, LEAVE_MS));
  };
  function initRows() {
    if (REDUCED) return;
    document.querySelectorAll(".rate-list > .rate-row").forEach((row, n) => {
      row.style.setProperty("--i", n);
      row.classList.add("entering");
      // Off again once it's in: step 7's dials put these rows back in a new order, which would replay it.
      row.addEventListener("animationend", () => row.classList.remove("entering"), { once: true });
    });
  }

  // Switching tabs or views (Latest / Recommended, Opened / Liked / Hidden), or onboarding's fields and "Show others"
  // (data-turn), goes like turning a page: the rows leave first, and the new page's rows load in as usual.
  // Ctrl/Cmd-click etc. still open a new tab.
  document.addEventListener("click", async (e) => {
    const link = e.target.closest(".tabs a, .view-switch a, a[data-turn]");
    if (!link || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    // The one you clicked lights up at once; data-was marks the old one, for when you come back to this page.
    const current = link.parentElement.querySelector("[aria-current]");
    if (current && current !== link) {
      current.removeAttribute("aria-current");
      current.dataset.was = "";
      link.setAttribute("aria-current", "page");
    }
    await leaveRows();
    Turbo.visit(link.href);
  });
  document.addEventListener("submit", async (e) => {
    const form = e.target;
    if (!form.matches(".view-switch") || "left" in form.dataset) return;  // the second time round, it goes
    e.preventDefault();
    await leaveRows();
    form.dataset.left = "";
    form.requestSubmit(e.submitter);
  });
  // The back button brings a page back as it was left, rows faded out: from Turbo's cache (init runs then), or the
  // browser's. Not on turbo:before-cache: that runs on the page still on screen, and the rows would come back.
  const unleave = () => {
    for (const row of document.querySelectorAll(".row.leaving, .rate-row.leaving")) row.classList.remove("leaving");
    for (const form of document.querySelectorAll(".view-switch[data-left]")) delete form.dataset.left;
    for (const was of document.querySelectorAll("[data-was]")) {
      was.parentElement.querySelector("[aria-current]")?.removeAttribute("aria-current");
      was.setAttribute("aria-current", "page");
      delete was.dataset.was;
    }
  };
  addEventListener("pageshow", (e) => { if (e.persisted) unleave(); });
  document.addEventListener("keydown", (e) => {
    if (!paging || paging.pager.hidden || e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.target.closest("input, textarea, select, [contenteditable]")) return;
    if (e.key === "ArrowLeft") paging.move(-1);
    else if (e.key === "ArrowRight") paging.move(1);
  });
  let resizeTimer;
  addEventListener("resize", () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => paging?.paginate(), 100);
  });
  // Web fonts change row heights; re-fit once they're in.
  document.fonts?.ready.then(() => paging?.paginate());

  // While the first stories are being fetched, look again every few seconds.
  function initRefresh() {
    const waiting = document.querySelector("[data-refresh]");
    if (!waiting) return;
    setTimeout(() => { if (waiting.isConnected) Turbo.visit(location.href, { action: "replace" }); }, 3000);
  }

  // Opens or closes an element by its height, so what's below it glides along instead of jumping.
  // Resolves once it's done; a newer slide on the same element takes over from wherever this one got to.
  const slide = (el, open) => {
    const done = () => { el.hidden = !open; };
    if (REDUCED) return Promise.resolve(done());
    // From where it is now: its full size, or partway if it was still sliding.
    const was = el.hidden ? null : { height: `${el.getBoundingClientRect().height}px`, opacity: getComputedStyle(el).opacity };
    release(el);
    el.hidden = false;
    const { paddingTop, paddingBottom } = getComputedStyle(el);
    const shut = { height: "0px", paddingTop: "0px", paddingBottom: "0px", opacity: 0 };
    const full = { height: `${el.offsetHeight}px`, paddingTop, paddingBottom, opacity: 1 };
    const from = { ...(open ? shut : full), ...was }, to = open ? full : shut;
    el.style.overflow = "hidden";
    return move(el, Object.fromEntries(Object.keys(to).map((key) => [key, [from[key], to[key]]])))
      .then(() => { el.style.overflow = ""; done(); });
  };

  // Folds (<details>) open and close by height too, like slide(). Closing keeps it open until it's shut, marked
  // data-closing; a click halfway turns it round from where it got to.
  const isOpen = (fold) => fold.open && !("closing" in fold.dataset);
  const toggleFold = (fold, open) => {
    if (REDUCED) return void (fold.open = open);
    const from = fold.getBoundingClientRect().height;
    release(fold);
    fold.toggleAttribute("data-closing", !open);
    fold.open = true;
    const shut = fold.querySelector("summary").offsetHeight + fold.offsetHeight - fold.clientHeight;  // and its border
    const to = open ? fold.offsetHeight : shut;
    fold.style.overflow = "hidden";
    move(fold, { height: [`${from}px`, `${to}px`] }).then(() => {
      fold.style.overflow = "";
      fold.open = open;
      delete fold.dataset.closing;
    });
  };
  document.addEventListener("click", (e) => {
    const summary = e.target.closest(".fold > summary");
    if (!summary) return;
    e.preventDefault();
    toggleFold(summary.parentElement, !isOpen(summary.parentElement));
  });

  // The guide's pill grows into its checklist and back, like a fold but in width too: measure where it is and where
  // it's going, and animate between them. A click halfway turns it round from where it got to.
  document.addEventListener("click", (e) => {
    const summary = e.target.closest(".guide > summary");
    if (!summary) return;
    e.preventDefault();
    const guide = summary.parentElement, open = !isOpen(guide);
    if (REDUCED) return void (guide.open = open);
    // To the fraction of a pixel (offsetWidth rounds): a pill a hair too narrow squeezes its text until the end.
    const size = () => {
      const { width, height } = guide.getBoundingClientRect();
      return { width: `${width}px`, height: `${height}px` };
    };
    const from = size();
    release(guide);
    delete guide.dataset.closing;
    guide.open = open;
    const to = size();
    guide.open = true;  // shown all the way, also while it shrinks
    guide.toggleAttribute("data-closing", !open);
    guide.style.overflow = "hidden";
    move(guide, { width: [from.width, to.width], height: [from.height, to.height] }).then(() => {
      guide.style.overflow = "";
      guide.open = open;
      delete guide.dataset.closing;
    });
  });

  // Makes a change to a list (change()), then glides each item that moved from where it was, and fades in the ones
  // that are new or came back (FLIP: measure, change, measure again, animate the difference). Items that go, just go.
  const reflow = (items, change) => {
    const shown = (el) => el.getClientRects().length > 0;  // not hidden, display: none, or detached
    const before = items.map((el) => (shown(el) ? el.getBoundingClientRect() : null));
    change();
    if (REDUCED) return;
    items.forEach((el, i) => {
      if (!shown(el)) return;
      if (!before[i]) return move(el, { opacity: [0, 1], scale: [0.96, 1] });
      const now = el.getBoundingClientRect();
      const dx = before[i].left - now.left, dy = before[i].top - now.top;
      if (dx || dy) move(el, { x: [dx, 0], y: [dy, 0] });
    });
  };

  // Topics in Settings: a row per tab. All and History can only be hidden and sorted; your topics can also be
  // renamed, given other sources, moved up and deleted. Each save, the rows become the "tabs" JSON for settings.json.
  function initTabsEditor() {
    const tabsEditor = document.querySelector("[data-tabs]");
    if (!tabsEditor) return;
    const list = tabsEditor.querySelector("[data-tab-list]");
    const form = tabsEditor.closest("form");
    // A button here changes a setting like a field does: say so, and the form saves (initAutosave).
    const changed = () => form.dispatchEvent(new Event("change"));
    const rows = () => [...list.querySelectorAll("[data-tab-row]")];
    // The sources ticked in a tab's editor (which may be closed). One you no longer follow is hidden and doesn't count.
    const picked = (row) => [...row.querySelectorAll('[data-pick="source"]:checked')].filter((c) => !c.closest("label").hidden);
    const update = () => {
      for (const row of rows().filter((row) => !row.dataset.builtin)) {
        row.querySelector("[data-tab-title]").textContent = row.querySelector("[data-tab-name]").value.trim() || "Topic";
        row.querySelector("[data-tab-summary]").textContent =
          picked(row).map((c) => c.closest("label").textContent.trim()).join(" · ") || "No sources yet";
      }
    };
    // Follow a source (Sources) and every topic offers it; stop, and it goes from them.
    form.addEventListener("change", (e) => {
      if (!e.target.matches?.('[name="sources"]')) return;
      for (const box of list.querySelectorAll(`[data-pick="source"][value="${CSS.escape(e.target.value)}"]`)) {
        box.closest("label").hidden = !e.target.checked;
      }
      update();
    });
    const toggleEditor = (row, animate = true) => {
      const open = row.toggleAttribute("data-editing");
      const editor = row.querySelector("[data-tab-editor]");
      row.querySelector("[data-edit-tab]").textContent = open ? "Done" : "Edit";
      if (animate) slide(editor, open);
      else editor.hidden = !open;
      if (open) row.querySelector("[data-tab-name]").focus({ preventScroll: true });
    };

    list.addEventListener("click", (e) => {
      const row = e.target.closest("[data-tab-row]");
      const sortBtn = e.target.closest("[data-sort-tab]");
      if (sortBtn) {
        sortBtn.dataset.sort = sortBtn.dataset.sort === "recommended" ? "latest" : "recommended";
        return changed();
      }
      if (e.target.closest("[data-hide-tab]")) {
        const hidden = row.classList.toggle("is-hidden");
        e.target.textContent = hidden ? "Show" : "Hide";
      } else if (e.target.closest("[data-edit-tab]")) {
        return toggleEditor(row);
      } else if (e.target.closest("[data-move-tab]")) {
        // Up one, but not past All, which stays first.
        const above = row.previousElementSibling;
        if (!above || above.dataset.builtin) return;
        reflow([row, above], () => above.before(row));
      } else if (e.target.closest("[data-remove-tab]")) {
        slide(row, false).then(() => { row.remove(); update(); changed(); });
        return;
      } else {
        return;
      }
      update();
      changed();
    });
    list.addEventListener("input", update);
    update();

    // "collect": asked by initAutosave just before it reads the form.
    form.addEventListener("collect", () => {
      tabsEditor.querySelector("[name=tabs]").value = JSON.stringify(rows().map((row) => ({
        builtin: row.dataset.builtin,
        name: row.querySelector("[data-tab-name]")?.value.trim(),
        sources: picked(row).map((c) => c.value),
        hidden: row.classList.contains("is-hidden"),
        sort: row.querySelector("[data-sort-tab]")?.dataset.sort,
      })));
    });
  }

  // The welcome popup: your interests as points on a map. The server places each one (/welcome/place:
  // towards the fields it's nearest to, which aren't drawn) and names the sources about it; those come out of it one
  // by one and gather around it, the better ones closer and bigger. A source two interests share sits between them.
  // After each change, points spring towards their places, nudge each
  // other apart and drift a little, slowing down until they stand still. Hover one to see what it is. Without JS the
  // step is plain inputs.
  function initAboutMap() {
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

    // An interest goes where the server placed it. A source goes around the interest it's about, further out the
    // weaker it fits, each next one in the biggest gap left (the golden angle); or between the interests it's about.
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
      const res = await fetch("/welcome/place", { method: "POST", body: new URLSearchParams({ text: item.text }) }).catch(() => null);
      if (!map.isConnected || !interests.includes(item)) return;  // removed meanwhile
      if (!res?.ok) return setTimeout(() => place(item), 3000);
      const { x, y, sources: matches } = await res.json();
      Object.assign(item, {
        at: { x, y }, found: matches.length, best: matches[0]?.closeness,
        matches: new Map(matches.map((m) => [m.id, m.closeness])),
      });
      item.el.classList.remove("waiting");
      stir();
      matches.forEach((m, n) => setTimeout(() => sprout(item, m.id), 500 + n * 120));  // once it has nearly arrived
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
      for (const [id, line] of item.lines) {
        fadeOut(line, { opacity: 0 }, 200).then(() => line.remove());
        const source = sources.get(id);
        source.from.delete(item);
        if (source.from.size) {
          resize(source);
          continue;
        }
        sources.delete(id);  // no interest of yours left near it: it fades out
        source.left?.remove();
        source.el.classList.add("leaving");
        setTimeout(() => source.el.remove(), 300);
      }
      counted();
      full();
      stir();
      input.focus();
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
    // Next with something still typed takes it along.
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

    // A change (stir) gives the map life, which runs out over SETTLE_MS: each point springs towards its place, drifting
    // around it, and points whose boxes overlap push apart. As life runs out the drift fades and the spring gets heavier, so it
    // all slows down rather than stops; at 0 the forces rest until the next change.
    // At rest the map still breathes: each point wanders slowly around where it settled, a few px at most, on a path
    // of its own. Only what's drawn moves, not the point itself, so nothing pushes back and it can't jitter. The
    // wander fades in once the map is still (calm, 0..1), and out again while it settles.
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

  // A new install's welcome popup opens on a hello; Get started swaps in the question. Without JS both show, one
  // under the other.
  function initWelcomeIntro() {
    const intro = document.querySelector("[data-welcome-intro]");
    if (!intro) return;
    const ask = intro.parentElement.querySelector("[data-welcome-ask]");
    ask.hidden = true;
    intro.querySelector("[data-welcome-next]").hidden = false;
    // The small card fades out, then the question's wider one fades in: no resizing in view.
    const card = intro.closest("form");
    const next = async () => {
      await move(card, { opacity: [1, 0] }, { duration: 0.375, ease: "easeIn" });
      intro.hidden = true;
      ask.hidden = false;
      move(card, { opacity: [0, 1], y: [8, 0] }, { ...SPRING, visualDuration: 0.75 });  // unhurried, like the popup
      ask.querySelector("[data-about-input]").focus();
    };
    intro.querySelector("[data-welcome-next]").addEventListener("click", next);
  }

  // Settings saves as you go: any change in the form posts all of it, a moment later (so a dial you're turning or a
  // run of ticks is one save), and the header says how that went. Saves go one at a time. Buttons with a place of
  // their own to post to (Add a topic, Clear history, Start over) go there instead, after what's still to save.
  let saveNow = null;  // the open Settings page's pending save, for when you leave it
  function initAutosave() {
    const form = document.querySelector("[data-autosave]");
    saveNow = null;
    if (!form) return;
    const status = document.querySelector("[data-saved]");
    let timer = 0, sending = Promise.resolve();
    const send = (after) => {
      clearTimeout(timer);
      timer = 0;
      form.dispatchEvent(new Event("collect"));
      const body = new FormData(form);
      status.textContent = "Saving…";
      sending = sending
        .then(() => fetch(form.action, { method: "POST", body, redirect: "manual" }))
        .then((r) => r.ok || r.type === "opaqueredirect", () => false)
        .then((ok) => {
          status.textContent = ok ? "Saved." : "Couldn't save that. Is okaeri still running?";
          if (ok) after?.();
        });
    };
    const soon = (e) => {
      clearTimeout(timer);
      // Dropping a language drops its sources too: the page comes again to show that.
      const after = e.target.name === "languages" ? () => Turbo.visit(location.href, { action: "replace" }) : null;
      timer = setTimeout(() => send(after), 400);
    };
    form.addEventListener("change", soon);
    form.addEventListener("dial-set", soon);
    form.addEventListener("submit", (e) => {
      if (e.submitter?.hasAttribute("formaction")) return void (timer && send());
      e.preventDefault();  // Enter in a field
      send();
    });
    saveNow = () => { if (timer) send(); };
  }
  document.addEventListener("turbo:before-visit", () => saveNow?.());

  // Settings shows one section at a time, picked in the column beside it (or by the address: /settings#sources).
  function initSettingsNav() {
    const nav = document.querySelector("[data-settings-nav]");
    if (!nav) return;
    const links = [...nav.querySelectorAll("a")];
    const show = (hash) => {
      const current = links.find((a) => a.hash === hash) ?? links[0];
      for (const a of links) {
        a.toggleAttribute("aria-current", a === current);
        document.querySelector(a.hash).hidden = a !== current;
      }
    };
    nav.addEventListener("click", (e) => {
      const link = e.target.closest("a");
      if (!link) return;
      e.preventDefault();  // no jump down the panel: the section comes to you
      history.replaceState(history.state, "", link.hash);
      show(link.hash);
    });
    show(location.hash);
    // A click beside the panel closes it, as its cross does.
    const backdrop = nav.closest("[data-settings-close]");
    backdrop.addEventListener("click", (e) => { if (e.target === backdrop) Turbo.visit(backdrop.dataset.settingsClose); });
  }
  // So does Escape, unless it's being used for something in the panel (a "sure?" you're backing out of).
  document.addEventListener("keydown", (e) => {
    const backdrop = document.querySelector("[data-settings-close]");
    if (e.key === "Escape" && backdrop && !e.defaultPrevented && !e.target.closest("[data-sure]")) Turbo.visit(backdrop.dataset.settingsClose);
  });

  // Sources in Settings. The list holds every source, but shows the ones you follow; typing in the box searches
  // them all, "Browse all" shows them all, and a feed's URL in the box offers to add it. One you untick stays in
  // view, so you can tick it back.
  function initSources() {
    const section = document.querySelector("[data-sources]");
    if (!section) return;
    const search = section.querySelector("[data-source-search]");
    const rows = [...section.querySelector("[data-source-list]").children];
    const browse = section.querySelector("[data-browse]");
    const addFeed = section.querySelector("[data-add-feed]");
    const notice = section.querySelector("[data-notice]");
    const yours = new Set(rows.filter((row) => row.querySelector(".check").checked));
    const isUrl = (text) => /^https?:\/\/\S+$/.test(text);
    const filters = [...section.querySelectorAll("[data-source-filter]")];  // by medium, by field
    let all = false;
    // The ones you follow, until you look for something: a word, a medium or a field looks through all of them.
    const show = () => {
      const q = search.value.trim().toLowerCase();
      const url = isUrl(q);
      const word = url ? "" : q;
      const kinds = filters.filter((f) => f.value);
      let any = false;
      for (const row of rows) {
        const fits = row.dataset.name.includes(word) && kinds.every((f) => row.dataset[f.dataset.sourceFilter].split(" ").includes(f.value));
        row.hidden = word || kinds.length ? !fits : !(all || yours.has(row));
        any ||= !row.hidden;
      }
      addFeed.hidden = !url;
      section.querySelector("[data-no-results]").hidden = any || url;
    };
    search.addEventListener("input", show);
    for (const filter of filters) {
      filter.hidden = false;
      filter.addEventListener("change", (e) => { e.stopPropagation(); show(); });  // a way of looking, not a setting to save
    }
    browse.hidden = false;
    browse.addEventListener("click", () => {
      all = !all;
      browse.textContent = all ? "Show only the ones you follow" : `Browse all ${rows.length}`;
      show();
    });
    section.addEventListener("change", () => {
      const n = rows.filter((row) => row.querySelector(".check").checked).length;
      section.querySelector("[data-following]").textContent = `${n} followed`;
    });
    show();

    // Adding a feed and importing a file change the list of sources itself, so the page comes again after.
    const post = async (path, body, done) => {
      const res = await fetch(path, { method: "POST", body }).catch(() => null);
      const data = await res?.json().catch(() => ({}));  // a server error has no JSON body
      if (!res?.ok) return void (notice.textContent = data?.error || "That didn't work. Is okaeri still running?");
      notice.textContent = done(data);
      setTimeout(() => Turbo.visit(location.href, { action: "replace" }), 1500);
    };
    const add = () => {
      notice.textContent = "Adding the feed…";
      const body = new FormData();
      body.append("url", search.value.trim());
      post("/sources/add-url", body, (data) => data.known
        ? `${data.source.name} is one of our sources already. You follow it now.`
        : `Added ${data.source.name}. You follow it now.`);
    };
    addFeed.querySelector("button").addEventListener("click", add);
    // Enter in the box adds a feed's URL; it never sends the settings form around it.
    search.addEventListener("keydown", (e) => {
      if (e.key !== "Enter") return;
      e.preventDefault();
      if (isUrl(search.value.trim())) add();
    });
    const file = section.querySelector("[data-import-file]");
    section.addEventListener("click", (e) => {
      const button = e.target.closest("[data-import]");
      if (!button) return;
      file.accept = button.dataset.import;
      file.click();
    });
    file.addEventListener("change", () => {
      if (!file.files[0]) return;
      notice.textContent = `Importing ${file.files[0].name}…`;
      const body = new FormData();
      body.append("file", file.files[0]);
      post("/sources/import-file", body, (data) => `Imported ${data.imported_count} sources. You follow them now.`);
      file.value = "";
    });

    // Enter in "Add a topic" presses its Add, not the form.
    const topic = document.querySelector("[data-add-topic]");
    topic?.addEventListener("keydown", (e) => {
      if (e.key !== "Enter") return;
      e.preventDefault();
      if (topic.value.trim()) topic.nextElementSibling.click();
    });
  }

  // Which way the next page moves in (style.css): Back links go back, as does the browser's back button; another
  // page goes forward; the same page again (tabs, views, a save) stays put and only crossfades.
  let shownPath = location.pathname;
  document.addEventListener("click", (e) => { if (e.target.closest("[data-back]")) root.dataset.nav = "back"; });
  // To Settings and back is a plain, short crossfade (style.css).
  document.addEventListener("turbo:visit", (e) => {
    const to = new URL(e.detail.url).pathname;
    if (to === shownPath) root.dataset.nav = "still";
    else if (to === "/settings" || shownPath === "/settings") root.dataset.nav = "settings";
    else root.dataset.nav ||= e.detail.action === "restore" ? "back" : "forward";
  });
  document.addEventListener("turbo:load", () => {
    delete root.dataset.nav;
    shownPath = location.pathname;
  });

  // Set up what's on the page: now, and each time Turbo swaps in another (it doesn't run this script again).
  const init = () => {
    unleave();
    initConfirms();
    initDials();
    initProgress();
    initPaging();
    initRows();
    initRefresh();
    initTabsEditor();
    initAboutMap();
    initWelcomeIntro();  // after the map: it hides the pane the map is in
    initSettingsNav();
    initAutosave();
    initSources();
  };
  init();
  document.addEventListener("turbo:render", init);
})();
