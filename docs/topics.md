# Topics and the welcome popup

A topic is a card on the homepage with its own sources. It has a title, and a few words or sentences that say what it's
about.

## First run

A new install follows six starter sources and shows no cards yet.

1. **The model.** okaeri downloads the embedding model while the figure draws itself. After 30 seconds you can go on
   while it downloads. If the download fails you can try again, or go on without it.
2. **Hello.** A small card: what okaeri is, where to contribute, and one button.
3. **Topics.** You give one a title, then a line of words or a sentence for each thing it's about. While you type, each
   line appears as a point on a map, with the sources close to it around it. With only a title, the title finds them.
   Click a source to leave it out, or a line's point for all of its sources; click again to undo. Untick Papers, Blogs,
   News or Forums to look among the other kinds only; the topic remembers that. The topics you have are in a list beside it, to go back to, take
   away or add to.
4. **Start with 2 topics.** Each topic becomes a card. Its sources are followed. The starter sources are replaced.

Skip keeps the starter sources. The screens are described in [frontend.md](frontend.md).

## How a phrase finds its sources

The phrase and every source description are embedded. `related()` in `app/topics.py` picks the sources:

- closeness to the phrase of at least 0.65,
- and at most 0.09 below the closest source,
- and in a field of the 2 closest sources, or in no field.

With kinds unticked, only sources of the ticked kinds are candidates. The same rules then apply among those, so "papers
only" finds the closest paper sources, not the papers among the closest sources.

The first topics replace the starter sources with their own, plus, with two or more topics, the best source per field
that no topic covers (`best_per_field()`), plus feeds you added yourself. Later topics come on top of what you follow.

With one topic you follow only its sources, so All would be the same list. It then doesn't show (`topicsOf()` in
`web/src/lib/topics.ts`), until you add a second topic or follow a source outside the topic.

## Topics added before the model is here

They have no sources yet. Once the model is in, the refresher finds them (`find_sources()`) and fetches them at once.
Until then the page says it's finding sources.

## Icons

A topic's icon is the closest of the ones in `catalog/icons.json`, which says what each is about. `icon_for()` compares
its title and lines with those descriptions, seen from the middle of them all. Below `MIN_ICON`, or without the model, it
gets a plain one. After adding an icon: add it to `web/src/components/topic-icon.tsx` too, and run
`uv run python -m app.embed catalog`.

## Topics in Settings

Settings › Topics lists All, your topics and History, with the open one beside the list.

- **Another topic**: the same steps, in the same place. Your other topics and sources stay.
- **Change**: the title, the lines and the sources, on the same map. A changed line looks for its sources again. Rings are
  sources it finds that you left out. Sources you add yourself are points without a thread, and are followed too.
- **All**: every source you follow on one map, around your topics. Click a topic, or a source in it, to open it.
  Add a source here to follow it without a topic; click one that's in no topic to stop following it.
- **Hide, move, delete**: in the open topic's menu.

The sort (Latest or Recommended) is set on the topic's card or its own list.

At most 6 topics. All and History can be hidden, not removed.

A topic also ranks by its own phrases and its own ratings. See [ranking.md](ranking.md#topics).

**Start over** (Settings › General) goes back to the first run. What you opened stays in History.
