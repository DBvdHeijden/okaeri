(() => {
  const root = document.documentElement;
  const REDUCED = matchMedia("(prefers-reduced-motion: reduce)").matches;

  // Size and position move by one spring (Motion); fades stay plain. style.css's --ease-out is this spring's curve.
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

  // Ranking dials: a click glides the needle to the pointer, a drag follows it, letting go snaps to 0.1.
  // The browser jumps the value to the pointer, so during a glide we put it back and ease towards it.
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
    const row = e.target.closest?.(".row");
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

  // Switching tabs or views: the rows leave first, then the new page loads. Ctrl/Cmd-click still opens a new tab.
  document.addEventListener("click", async (e) => {
    const link = e.target.closest(".tabs a, .view-switch a");
    if (!link || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    // The one you clicked lights up at once; data-was marks the old one, for when you come back to this page.
    const current = link.parentElement.querySelector("[aria-current]");
    if (current && current !== link) {
      current.removeAttribute("aria-current");
      current.dataset.was = "";
      link.setAttribute("aria-current", "page");
    }
    await paging?.leave();
    Turbo.visit(link.href);
  });
  document.addEventListener("submit", async (e) => {
    const form = e.target;
    if (!form.matches(".view-switch") || "left" in form.dataset) return;  // the second time round, it goes
    e.preventDefault();
    await paging?.leave();
    form.dataset.left = "";
    form.requestSubmit(e.submitter);
  });
  // The back button brings a page back as it was left, rows faded out: from Turbo's cache (init runs then), or the
  // browser's. Not on turbo:before-cache: that runs on the page still on screen, and the rows would come back.
  const unleave = () => {
    for (const row of document.querySelectorAll(".row.leaving")) row.classList.remove("leaving");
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

  // The guide's pill grows into its checklist and back. A click halfway turns it round.
  document.addEventListener("click", (e) => {
    const summary = e.target.closest(".guide > summary");
    if (!summary) return;
    e.preventDefault();
    const guide = summary.parentElement, open = !(guide.open && !("closing" in guide.dataset));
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
    // The sources in a topic: the ticked boxes in its editor (which may be closed). Only those show.
    const picked = (row) => [...row.querySelectorAll('[data-pick="source"]:checked')];
    const following = (id) => form.querySelector(`[name="sources"][value="${CSS.escape(id)}"]`);
    const update = () => {
      for (const row of rows().filter((row) => !row.dataset.builtin)) {
        row.querySelector("[data-tab-title]").textContent = row.querySelector("[data-tab-name]").value.trim() || "Topic";
        const n = picked(row).length;
        row.querySelector("[data-tab-summary]").textContent = n ? `${n} ${n === 1 ? "source" : "sources"}` : "No sources yet";
      }
    };
    // Stop following a source (Sources) and it goes from your topics.
    form.addEventListener("change", (e) => {
      if (!e.target.matches?.('[name="sources"]') || e.target.checked) return;
      for (const box of list.querySelectorAll(`[data-pick="source"][value="${CSS.escape(e.target.value)}"]`)) {
        box.checked = false;
        box.closest("label").hidden = true;
      }
      update();
    });
    // A click on one of a topic's sources takes it out.
    list.addEventListener("change", (e) => {
      if (!e.target.matches('[data-pick="source"]')) return;
      e.target.closest("label").hidden = true;
      update();
      if (!e.target.closest("[data-tab-row]").querySelector("[data-pick-box]").hidden) offer(e.target.closest("[data-tab-row]"));
    });

    // Add source: a search through every source not in the topic yet, the ones you follow first.
    const OFFERED = 6;
    function offer(row) {
      const q = row.querySelector("[data-pick-search]").value.trim().toLowerCase();
      const others = [...row.querySelectorAll('[data-pick="source"]:not(:checked)')].filter((box) => box.closest("label").dataset.find.includes(q));
      others.sort((a, b) => following(b.value).checked - following(a.value).checked);
      row.querySelector("[data-pick-list]").replaceChildren(...others.slice(0, OFFERED).map((box) => {
        const label = box.closest("label"), item = document.createElement("li");
        const button = Object.assign(document.createElement("button"), { type: "button" });
        button.dataset.pickSource = box.value;
        const what = Object.assign(document.createElement("span"), { className: "source-site", textContent: label.dataset.what });
        button.append(label.textContent.trim(), what);
        item.append(button);
        return item;
      }));
    }
    function addSource(row, id) {
      const box = row.querySelector(`[data-pick="source"][value="${CSS.escape(id)}"]`);
      box.checked = true;
      box.closest("label").hidden = false;
      // A source in a topic is one you follow.
      const follow = following(id);
      if (!follow.checked) {
        follow.checked = true;
        follow.dispatchEvent(new Event("change", { bubbles: true }));
      }
      row.querySelector("[data-pick-search]").value = "";
      offer(row);
      update();
      changed();
    }
    list.addEventListener("input", (e) => { if (e.target.matches("[data-pick-search]")) offer(e.target.closest("[data-tab-row]")); });
    list.addEventListener("keydown", (e) => {
      if (!e.target.matches("[data-pick-search]")) return;
      const row = e.target.closest("[data-tab-row]");
      if (e.key === "Enter") {
        e.preventDefault();  // not the settings form
        const first = row.querySelector("[data-pick-source]");
        if (first) addSource(row, first.dataset.pickSource);
      } else if (e.key === "Escape") {
        e.preventDefault();  // closes the search, not Settings
        slide(row.querySelector("[data-pick-box]"), false);
      }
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
      if (e.target.closest("[data-add-source]")) {
        const box = row.querySelector("[data-pick-box]");
        offer(row);
        slide(box, box.hidden);
        if (!box.hidden) row.querySelector("[data-pick-search]").focus({ preventScroll: true });
        return;
      }
      if (e.target.closest("[data-pick-source]")) return addSource(row, e.target.closest("[data-pick-source]").dataset.pickSource);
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
        sort: row.dataset.sort,
      })));
    });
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

  // Settings saves as you go: a change posts the whole form a moment later, one save at a time.
  // Buttons with their own formaction (Clear history, Start over) go there, after what's still to save.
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

  // While okaeri updates itself (Settings › General) it restarts: ask until it answers with another version.
  function initUpdating() {
    const note = document.querySelector("[data-updating]");
    if (!note) return;
    const started = Date.now();
    const ask = async () => {
      if (!note.isConnected) return;
      const now = await fetch("/version").then((r) => r.ok && r.text(), () => null);
      if (now && now !== note.dataset.updating) return Turbo.visit(location.href, { action: "replace" });
      if (Date.now() - started > 180000) return void (note.textContent = "Still updating? Look at: uv run main.py logs");
      setTimeout(ask, 2000);
    };
    setTimeout(ask, 2000);
  }

  // Opening Settings looks for a newer version, when the server says it's been a day ([data-update-due]).
  // The answer is Settings again: what it says about the version goes in place of what's here.
  async function initUpdateCheck() {
    if (!document.querySelector("[data-update-due]")) return;
    const response = await fetch("/update/check", { method: "POST", body: new URLSearchParams({ quiet: 1 }) });
    const found = new DOMParser().parseFromString(await response.text(), "text/html");
    for (const old of document.querySelectorAll("[data-update]")) {
      old.replaceWith(found.querySelector(`[data-update="${old.dataset.update}"]`));
    }
  }

  // Settings shows one section at a time, picked in the column beside it (or by the address: /settings#sources).
  function initSettingsNav() {
    const nav = document.querySelector("[data-settings-nav]");
    if (!nav) return;
    const links = [...nav.querySelectorAll("a:not(.update-note)")];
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
    // A button that posts (Check for updates, Clear history) comes back without its #section: stay where you were.
    const KEY = "okaeri-settings-section";
    document.querySelector("[data-autosave]").addEventListener("submit", (e) => {
      if (e.submitter?.hasAttribute("formaction")) sessionStorage.setItem(KEY, links.find((a) => a.hasAttribute("aria-current")).hash);
    });
    show(location.hash || sessionStorage.getItem(KEY));
    sessionStorage.removeItem(KEY);
    // A click beside the panel closes it, as its cross does.
    const backdrop = nav.closest("[data-settings-close]");
    backdrop.addEventListener("click", (e) => { if (e.target === backdrop) Turbo.visit(backdrop.dataset.settingsClose); });
  }
  // So does Escape, unless it's being used for something in the panel (a "sure?" you're backing out of).
  document.addEventListener("keydown", (e) => {
    const backdrop = [...document.querySelectorAll("[data-settings-close]")].at(-1);  // the popup over the panel first
    if (e.key === "Escape" && backdrop && !e.defaultPrevented && !e.target.closest("[data-sure]")) Turbo.visit(backdrop.dataset.settingsClose);
  });

  // Sources in Settings: the list holds every source and shows the ones you follow. A word, a medium or a field
  // searches them all. Below the list you add a feed of your own.
  function initSources() {
    const section = document.querySelector("[data-sources]");
    if (!section) return;
    const search = section.querySelector("[data-source-search]");
    const rows = [...section.querySelector("[data-source-list]").children];
    const browse = section.querySelector("[data-browse]");
    const panel = section.querySelector("[data-add-feed]");
    const notice = panel.querySelector("[data-feed-notice]");
    const yours = new Set(rows.filter((row) => row.querySelector(".check").checked));
    const filters = [...section.querySelectorAll("[data-source-filter]")];  // by medium, by field
    let all = false;
    // The ones you follow, until you look for something: a word, a medium or a field looks through all of them.
    const show = () => {
      const word = search.value.trim().toLowerCase();
      const kinds = filters.filter((f) => f.value);
      let any = false;
      for (const row of rows) {
        const fits = row.dataset.name.includes(word) && kinds.every((f) => row.dataset[f.dataset.sourceFilter].split(" ").includes(f.value));
        row.hidden = word || kinds.length ? !fits : !(all || yours.has(row));
        any ||= !row.hidden;
      }
      section.querySelector("[data-no-results]").hidden = any;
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
      return done(data);
    };
    const reload = (message) => {
      notice.textContent = message;
      setTimeout(() => Turbo.visit(location.href, { action: "replace" }), 1500);
    };

    // A feed of your own: its address first; okaeri finds the feed and its name, you say what kind it is.
    const own = section.querySelector("[data-add-own]");
    const url = panel.querySelector("[data-feed-url]"), name = panel.querySelector("[data-feed-name]");
    const found = panel.querySelector("[data-feed-found]");
    let feed = "";  // the feed's own address, once found
    own.hidden = false;
    const open = (isOpen) => {
      own.hidden = isOpen;
      slide(panel, isOpen);
      if (isOpen) url.focus({ preventScroll: true });
    };
    own.querySelector("button").addEventListener("click", () => open(true));
    panel.querySelector("[data-feed-cancel]").addEventListener("click", () => open(false));
    panel.addEventListener("change", (e) => e.stopPropagation());  // nothing here is a setting to save
    url.addEventListener("input", () => {
      feed = "";
      found.hidden = true;
      notice.textContent = "";
    });
    const find = () => {
      if (!url.value.trim()) return;
      notice.textContent = "Looking for its feed…";
      post("/sources/find", new URLSearchParams({ url: url.value.trim() }), (data) => {
        feed = data.url;
        name.value = data.name;
        notice.textContent = data.known ? `${data.name} is one of our sources already. Add follows it.` : "";
        slide(found, true);
        name.focus({ preventScroll: true });
      });
    };
    const add = () => {
      notice.textContent = "Adding the feed…";
      const body = new URLSearchParams({ url: feed, name: name.value, medium: panel.querySelector("[name=feed_medium]:checked").value });
      post("/sources/add-url", body, (data) => reload(`Added ${data.source.name}. You follow it now.`));
    };
    panel.querySelector("[data-feed-find]").addEventListener("click", find);
    panel.querySelector("[data-feed-add]").addEventListener("click", add);
    // Enter goes on to the next step; it never sends the settings form around it.
    panel.addEventListener("keydown", (e) => {
      if (e.key !== "Enter" || !e.target.matches("input[type=text]")) return;
      e.preventDefault();
      (feed ? add : find)();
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
      post("/sources/import-file", body, (data) => reload(`Imported ${data.imported_count} sources. You follow them now.`));
      file.value = "";
    });
  }

  // Which way the next page moves (style.css): forward, back (the browser's back button), or still (the same page).
  let shownPath = location.pathname;
  // To Settings and back is a plain, short crossfade (style.css).
  document.addEventListener("turbo:visit", (e) => {
    const to = new URL(e.detail.url).pathname;
    // Settings first: within it too (Add a topic), or the figure would be drawn above the dimming for a moment.
    if (to === "/settings" || shownPath === "/settings") root.dataset.nav = "settings";
    else if (to === shownPath) root.dataset.nav = "still";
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
    initRefresh();
    initTabsEditor();
    initAboutMap({ REDUCED, move, fadeOut, reflow });  // map.js
    initWelcomeIntro();  // after the map: it hides the pane the map is in
    initSettingsNav();
    initUpdating();
    initUpdateCheck();
    initAutosave();
    initSources();
  };
  init();
  document.addEventListener("turbo:render", init);
})();
