# Frontend

`web/` is the interface: React, TypeScript, Vite, Tailwind and shadcn/ui, built to static files. It is built twice from
the same source:

| Build | Command | Goes to | What answers it |
|---|---|---|---|
| The app you install | `npm run build:local` | `app/web`, in git | The Python server, through `data/local.ts` |
| The hosted version | `npm run build` | `web/dist` | The browser itself, through `data/engine/`. See [web.md](web.md) |

Vite's `installed` mode makes the difference: it swaps `data/engine/okaeri.ts` for `data/local.ts`.

To work on it with your own okaeri behind it, start `uv run main.py`, then `npm run dev:local` in `web/`. After a change,
run `npm run build:local` and commit `app/web` with it: CI checks that they match.

| Path in `web/src` | Is |
|---|---|
| `data/types.ts` | The interface between the screens and everything behind them |
| `data/sample.ts` | Made-up data that implements it, with `npm run dev` only. `?sample` shows it; `?sample=new`, `slow`, `failed`, `unsupported` or `downloading` shows other states |
| `data/engine/` | The real thing, in the browser |
| `data/local.ts` | The real thing, from the Python server. Asks `/api/status` what changed |
| `data/index.ts` | Picks which one the app uses |
| `components/` | The screens: front page, topic lists and History, Settings, the welcome popup |
| `lib/front-page.ts` | Where the front page's cards go, and which stories each one gets |
| `components/ui/` | shadcn/ui components, copied in and ours to change |
| `lib/topic-map.ts`, `lib/lorenz.js` | The map and the figure |

- The address holds what's open: `tab` (a topic or `history`), `settings` (a section), `topic` (the one open
  in Settings on a phone), `search` and `arrange`.
- Search (`search-field.tsx`) opens when you point at the magnifying glass, or with `/`. The screen you're on then shows only
  what it found, best first: the front page, a topic's list and History alike. Clearing it (Escape or the x) brings the
  screen back as it was. What the model finds replaces what the words find. When that takes longer than 0.4 seconds, the
  words' stories show first (`lib/search.ts`). How it orders them: [ranking.md](ranking.md#search).
- A first visit (`guide` is `welcome`) has no cards yet. `loading.tsx` downloads the model while the figure draws itself
  along with it (`lib/drawing.ts` says how far, `lorenz.js` draws). Then come the popups, and the cards once topics are
  picked or skipped. It names each step: the tokenizer, the model, starting it. After 30 seconds
  you can go on meanwhile. When no news of the download comes in, the figure goes on a little.
- A topic has a title, which is only a label, and `about`: words or sentences that find its sources (`topic-text.tsx`).
  You write it as a note, a title and lines under it, and its sources come in when you stop typing for a moment. While
  there are no lines, the title finds them.
- `topic-pane.tsx` has the list of topics and the open one beside it. The popup (`topic-picker.tsx`) and Settings › Topics
  both use them. The popup keeps its size, and its button says how many topics you go on with. In Settings a change to a
  topic is saved at once, and a new one when you add it. All has an overview: every source you follow, on the same map.
- Without the model (the download failed, or no WebGPU) topics come from a list, `field-picker.tsx`: the catalog's fields.
- The front page shows when there are two topics or more, All included. It has a card per topic; a card's name opens that
  topic's own list (`?tab=`), in pages of what fits the window; the arrow keys turn them. History shows what you opened, liked and hid side by side.
- The arrow on a list, Escape or the browser's back closes it. The front page is only hidden meanwhile, so it's as you
  left it.
- Every screen is a `Screen`: the greeting, buttons beside it, and glass cards over the figure.
- When the page opens, the cards come in one by one, 150 ms apart, each with its stories top to bottom (`.card-in` in
  `index.css`). The stories are all there by then: which card gets which depends on every topic. Not again when you're
  back from a list, and not with reduced motion.
- The cards fill the window. The higher a card is, the more stories it shows (`fitOf()`).
- On a phone (under 700 px wide) each card fills the screen and you swipe to the next; the dots under them show where you
  are. No story is bigger than the others there. A topic's own list is a row of cards too.
  Titles and sources go on on the next line instead of being cut off.
- Settings on a phone is one thing at a time: a menu (`?settings=menu`), a section, and in Topics a list and then a topic.
  A plain list of its sources replaces the map, also in the popup: the map is hidden, and still finds them. Arranging is then only an order: a list of the cards' names.
- Only All has a big story; on the other cards every title looks the same. The big one changes every 15
  seconds, with the stories already on the card (`useHeadline()`). Not while you're on the card, and not with reduced motion.
- The glass is two layers: the figure is drawn blurred behind every `.glass` element, and `index.css` adds the tint and
  the bright edge. Not `backdrop-filter`: it doesn't blur in every Firefox.
- The graphics card draws the figure (`lorenz-webgl.js`), about 30 times a second. Without one it stands still
  (`lorenz-canvas.js`), as it does with reduced motion. `lorenz.js` moves the particle and says when to draw.
- **Settings › Topics › Arrange the front page** moves, resizes and hides cards. Hiding a card hides the topic, as in
  Settings. The order and sizes are kept in `localStorage` (`okaeri.front-page`), so every browser has its own.
- A topic's icon (`topic-icon.tsx`) is picked by the model, see [topics.md](topics.md). Until it's known, or when none
  is close, it's a #.
- Cards never show the same story twice. All picks first, then the topics.
- Both lists keep their order while you read. A story you hide goes, Undo puts it back in its place, and new stories wait
  for **Refresh**. With nothing new, it moves the front page on to stories it hasn't shown yet.
  On the front page a source's very first stories don't wait, so a new setup fills up by itself.
  Moving a dial in Settings › Ranking gives both their new order at once.
- All names a story's topic, unless its source is in several.
- Fonts and the catalog are read from `app/static/fonts` and `catalog/`, not copied.
