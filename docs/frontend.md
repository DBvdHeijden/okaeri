# Frontend

Pages are rendered on the server with Jinja. There is no framework and no build step. Everything works without JS,
with less comfort.

## Templates

| File | Is |
|---|---|
| `base.html` | The page shell: head, theme, scripts, blocks |
| `home.html` | The homepage: tabs, the feed, the guide pill, the welcome popup |
| `settings.html` | Settings. Extends `home.html` and fills its `overlay` block, so the feed stays behind the panel |
| `_tabs.html` | The topic rows and their editor |
| `_about.html` | The topic input and map, for the welcome popup and Settings › Add a topic |
| `_dials.html` | The ranking dials |
| `_stats.html` | Points and comments on a story |

## Static files

| File | Is |
|---|---|
| `style.css` | The one stylesheet |
| `app.js` | The main script |
| `map.js` | The welcome popup's map. Loaded before `app.js`, which calls it with the shared helpers |
| `lorenz.js` | The Lorenz figure drawn beside the feed |
| `turbo.js` | Turbo 8, vendored. Swaps pages without a full reload |
| `motion.js` | Motion 15, vendored. Springs for animation |
| `fonts/` | IBM Plex Sans and Mono |

## Stylesheet

- Colours are CSS variables on `:root`, with a light and a dark set.
- Text in panels (Settings, popup, guide) is 14px, notes 12px. The feed is 16px.
- No scroll bars are drawn. The homepage does not scroll.
- `--ease-out` is the curve of the script's spring, so CSS and JS motion match.
- Motion is off under `prefers-reduced-motion`.

## Script

`app.js` is one function. Turbo keeps it loaded between pages. `init()` runs on load and after every page swap
(`turbo:render`). It calls one `init…` function per feature. Each returns early when its element is not on the
page.

| Function | Runs |
|---|---|
| `initPaging` | Splits the feed into pages that fit the window. Arrow keys and buttons turn them |
| `initTabsEditor` | The topic rows in Settings |
| `initSources` | Search, filters, add a feed, import |
| `initAutosave` | Posts the Settings form 400 ms after a change |
| `initSettingsNav` | Shows one Settings section at a time. Closes the panel |
| `initAboutMap` | The welcome popup's map (in `map.js`) |
| `initWelcomeIntro` | The popup's hello card |
| `initDials` | The ranking dials |
| `initConfirms` | "Sure?" on Clear history and Start over |
| `initProgress`, `initRefresh` | Poll for background work and new stories |

Handlers that are not tied to one element (like, hide, theme, tabs) listen on `document`.

### Hooks

Templates mark what the script acts on with `data-` attributes: `data-like`, `data-tabs`, `data-autosave`. The
script finds most elements by these. A few are found by class (`.feed`, `.row`, `.guide`).

### Saving

- A like or hide posts in the background and changes the row at once. On failure the page reloads.
- Settings has one form. `initAutosave` fires a `collect` event, then posts the whole form.

### Motion

- `move(el, keyframes)` animates size and position with one spring (`SPRING`). `release(el)` stops it.
- `slide(el, open)` opens or closes by height. `reflow(items, change)` moves items to their new places.
- Fades are plain and short.
- Feed rows animate in only when the stories differ from the last ones shown.

### Page changes

Turbo swaps pages with the View Transitions API. The script sets `data-nav` on `<html>` before a visit:

| Value | When | Effect |
|---|---|---|
| `forward`, `back` | Another page | The page slides a little |
| `still` | The same page again | Crossfade |
| `settings` | To or from Settings | Short crossfade |

The theme switch uses its own transition (`data-theme-transition`).

## The hosted version's interface

`web/` is a separate app: React, TypeScript, Vite, Tailwind and shadcn/ui, built to static files. The model, the
database and the ranking behind it run in the browser too: see [web.md](web.md). The local app will move to it later.

| Path in `web/src` | Is |
|---|---|
| `data/types.ts` | The interface between the screens and everything behind them |
| `data/sample.ts` | Made-up data that implements it, with `npm run dev` only. `?sample` shows it; `?sample=new`, `slow`, `failed`, `unsupported`, `downloading` or `elsewhere` shows other states |
| `data/engine/` | The real thing |
| `data/okaeri.ts` | Picks which of the two the app uses |
| `components/` | The screens: front page, topic lists and History, Settings, the welcome popup |
| `lib/front-page.ts` | Where the front page's cards go, and which stories each one gets |
| `components/ui/` | shadcn/ui components, copied in and ours to change |
| `lib/topic-map.ts`, `lib/lorenz.js` | The map and the figure, ported from `app/static` |

- The address holds what's open: `tab` (a topic or `history`), `settings` (a section), `add` and `arrange`.
- A first visit (`guide` is `welcome`) has no cards yet. `loading.tsx` downloads the model while the figure draws itself
  along with it (`lib/drawing.ts` says how far, `lorenz.js` draws). Then come the popups, and the cards once topics are
  picked or skipped. After 30 seconds you can go on while it downloads.
- A topic has a title, which is only a label, and `about`: words or sentences that find its sources (`phrases.tsx`).
  You make one in the popup or in Settings › Topics with the same steps (`topic-picker.tsx`), and edit both in Settings.
- Without the model (the download failed, or no WebGPU) topics come from a list, `field-picker.tsx`: the catalog's fields.
- The front page shows when there's at least one topic besides All. It has a card per topic; a card's name opens that
  topic's own list (`?tab=`). History shows what you opened, liked and hid side by side.
- Every screen is a `Screen`: the greeting, buttons beside it, and glass cards over the figure.
- The cards fill the window. The higher a card is, the more stories it shows (`fitOf()`).
- All's big story changes every 15 seconds, with the stories already on the card (`useHeadline()`). Not while you're on
  the card, and not with reduced motion.
- The glass is two layers: the figure is drawn blurred behind every `.glass` element, and `index.css` adds the tint and
  the bright edge. Not `backdrop-filter`: it doesn't blur in every Firefox.
- The graphics card draws the figure (`lorenz-webgl.js`), about 30 times a second. Without one it stands still
  (`lorenz-canvas.js`), as it does with reduced motion. `lorenz.js` moves the particle and says when to draw.
- **Settings › Topics › Arrange the front page** moves, resizes and hides cards. Hiding a card hides the topic, as in Settings. The order and sizes are kept
  in `localStorage` (`okaeri.front-page`), so every browser has its own.
- Cards never show the same story twice. All picks first, then the topics.
- Both lists keep their order while you read. A story you hide goes, Undo puts it back in its place, and new stories wait
  behind "n new". With nothing new, **Refresh** moves the front page on to stories it hasn't shown yet.
- Fonts and the catalog are read from `app/static/fonts` and `catalog/`, not copied.
