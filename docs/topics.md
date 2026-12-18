# Topics, the welcome popup and the guide

A topic is a tab on the homepage with its own sources. Topics come from a few words you type.

## First run

A new install opens the homepage with six starter sources and the welcome popup over it.

1. **Hello.** A small card: what okaeri is, and one button.
2. **The question.** "What do you like to read about?" You type topics, one at a time.
3. **The map.** Each topic appears as a point. The sources close to it appear around it. Click a source to leave
   it out. Untick Papers, Blogs, News or Forums to look among the other kinds only.
4. **Start.** Each topic becomes a tab. Its sources are followed. The starter sources are replaced.

Skip keeps the starter sources.

The popup is in `home.html`; the input and map are in `_about.html`. Its script is `map.js` (the map) and `initWelcomeIntro` in `app.js` (the hello card). It opens again at
`/?welcome=1`.

## How a topic finds its sources

The topic's words and every source description are embedded. `related()` in `app/topics.py` picks the sources:

- closeness to the topic of at least 0.67,
- and at most 0.07 below the closest source,
- and in a field of the 2 closest sources, or in no field.

With kinds unticked in the popup, only sources of the ticked kinds are candidates. The same rules then apply
among those, so "papers only" finds the closest paper sources, not the papers among the closest sources.

A topic that finds no source still becomes a tab. It shows a note with links to Settings.

`follow_interests()` then builds the tabs and the followed sources: each topic's sources, plus the best source per
field, plus feeds you added yourself.

## Topics in Settings

Settings › Topics lists All, your topics and History.

- **Add a topic**: opens the popup's question and map again (`/settings?add=1`). Type topics, click sources away, Add.
  Each topic becomes a tab and its sources are followed. Your other topics and sources stay.
- **Edit**: change the name. Click a source to take it out of the topic. **Add source** searches every source;
  one you add is followed too.
- **Hide, Move up, Delete**: per topic.

A tab's sort (Latest or Recommended) is set on the homepage, with the switch above the feed.

At most 6 topics. All and History can be hidden, not removed.

A topic also ranks by its own name and its own ratings. See [ranking.md](ranking.md#topics).

## The setup guide

After the popup a small pill sits in the corner of the homepage: "Make it yours". It lists three steps:

1. Say what you read about.
2. Open, like or hide 5 stories.
3. Look through Settings.

It goes away when all three are done, or when you hide it.

## Guide states

`guide` in `settings.json`:

| State | Meaning |
|---|---|
| `welcome` | New install. The popup opens |
| `picking` | Topics were given. Their vectors are not all ready, so tabs are not built yet |
| `open` | Tabs are built. The guide pill shows |
| `done` | Nothing shows |

`home()` in `server.py` moves `picking` to `open` once `follow_interests()` succeeds, and `open` to `done` once every step is
done. `POST /start-over` goes back to `welcome`.
