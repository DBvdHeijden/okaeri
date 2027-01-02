# How ranking works

Every list of stories goes through `rank()` in `app/rank.py`. A topic sorts its stories one of two ways:

- **Latest**: newest first. Stories you hid are left out.
- **Recommended**: scored from what you opened, liked and hid, and how old each story is. Described below.

History is always chronological and is never ranked.

## The signals

Each story gets five signals, each from 0 to 1.

| Signal | Dial | What it measures |
|---|---|---|
| `like` | Like what you open | Of the 5 stories you rated that are most like it, the share you opened or liked rather than hid. Closer ones count more |
| `source` | (part of Like) | How stories from its source went: opened or liked, or hidden |
| `popular` | Popular | Points and comments, compared with other stories from the same source |
| `random` | Surprise | A dice roll per story that stays the same all day |
| `fresh` | Fresh | How recently it was published |

### Like: the vote

- Uses the story embeddings (EmbeddingGemma, run locally).
- The 5 rated stories most like a story vote on it. Opened or liked is a vote for. Hidden is a vote against.
- The Unlike dial sets what a hide counts: at 0.5 as much as a like, at 1 eight times as much, at 0 nothing.
- **Closer ones count more.** Some stories are close to everything, so what counts is how much closer a story is to
  the rated one than the other stories in the list are. Up to one standard deviation closer than average it counts for
  nothing, from three it counts in full.
- 0.3 of a vote for and 0.3 against are added to every count. A story with nothing rated near it, or no vector yet,
  scores 0.5.

```
counts = (closeness in standard deviations − 1) / 2, from 0 to 1
vote   = (for + 0.3) / (for + 2·w_hidden·against + 0.6)
```

### Source

- The share of stories from the same source that you liked rather than hid.
- With few ratings for a source, it leans on how its medium went.
- It catches taste in form (essays, papers). Embeddings mostly see topic.

### Popular

- A percentile within each source. 300 points on Hacker News and 30 on Lobsters mean about the same.
- Sources without points or comments score 0.5.

### Fresh

Halves every half-life of the story's medium (`half_life_days` in `catalog/tags.json`):

| Medium | Half-life | Stays on the homepage |
|---|---|---|
| News | 5 days | 3 days |
| Forums | 5 days | 7 days |
| Papers | 15 days | 14 days |
| Blogs | 20 days | 60 days |

Some half-lives are longer than the time on the homepage. Age then only breaks ties between stories you would
like about equally.

## The score

```
wanted = (0.75·like + 0.25·source)·w_like + popular·w_popular + 0.2·random·w_random
score  = wanted × fresh^(2·w_fresh)
```

Each `w` comes from a dial: `w = (2·dial)³ / 2`. That is 0 at 0, 0.5 in the middle and 4 at 1.

- **Wanted**: relevance and popularity add up. Hides count inside relevance, through the vote.
- **Time multiplies.** At Fresh 0.5 a story loses half its score every half-life. At 1 it fades eight times as
  fast. At 0 age does not count.
- **Chance breaks near-ties.** With both dials in the middle it counts for a fifth of what Like does.

- **A source's next story counts less.** Best first, a source's second story keeps four fifths of its score, its third
  two thirds, its fourth four sevenths: `score / (1 + 0.25·stories of that source above it)`.

Equal scores stay newest first.

## Topics

All is scored from everything you opened, liked or hid. A topic of your own differs in one way: **it learns from itself.**
Only stories you rated from its sources vote and count for the source signal.

Both **start from phrases**: a topic from its own, All from those of every topic you see.

- The phrases are embedded. With no ratings, `like` is how close a story is to them, as its place among the stories
  (0 furthest, 1 closest).
- With several phrases, a story gets its place for the phrase it fits best. Places are taken per phrase first, because
  some phrases are close to everything.
- Ratings take over step by step:

  ```
  trust = ratings / (ratings + 5)
  like  = (1 − trust)·closeness to the phrases + trust·vote
  ```

  After 5 ratings the two count the same. After 20 the vote is four fifths. Without vectors for the phrases, the vote
  counts alone.

## The dials

The dials in Settings › Ranking set the weights. Each goes from 0 to 1 in steps of 0.1 and starts at 0.5. They
change only when you move them, and then every list takes its new order at once.

| Dial | Weight | At 0 |
|---|---|---|
| Like what you open | `like` | What you opened and liked does not count |
| Unlike what you hide | `hidden` | A hide does not count against a story |
| Fresh | `fresh` | Age does not count |
| Popular | `popular` | Points and comments do not count |
| Surprise | `random` | No chance |

## Search

`search()` in `app/search.py` orders what you look for. It goes through every story okaeri still has from the sources
you follow, however old, and the ones you opened, liked or hid. Two lists are made:

- **By words.** A story needs at least half of the words, counted by how rare each is. Rare words count more, the title
  twice as much as the summary and the source's name, and the start of a word half as much as all of it. Words of one
  or two letters only match whole.
- **By meaning.** Your text is embedded, and compared with the stories as seen from the middle of them all. Without that,
  a few stories are close to everything. Below 0.25 a story is left out.

A story's score is `1 / (60 + place)`, added up over the lists it's in. So what fits both ways comes first. Equal scores
are newest first. Without the model, search goes by words alone.

What it found is then split: each topic gets the stories from its own sources, and History the ones you opened, liked and
hid. A list has the best 50. Stories you hid are only in History.

## Design choices

- **Time multiplies the score.** Added as one more signal, freshness let a barely relevant story reach the top
  on age and luck.
- **Freshness uses real age.** Blogs stay on the homepage for 60 days. As a share of that time, a two-week-old
  post still counted as fresh.
- **Spread over sources.** Only a few sources have points. Before you've rated anything, or before the model has read
  the stories, their popular ones outscored everything else, and All could be one source from top to bottom.
- **No top-N cut.** Taking the N most relevant and sorting those by time has a hard edge: story N+1 never shows.
- **Closeness compared with the other stories.** By the plain cosine, every paper is near a liked paper after a few.
  Counting the 5 neighbours equally has the opposite flaw: if you never hide, every story gets the same vote.
- **A vote, not the nearest rated story.** With closeness compared like this, the two do about as well. But with one
  story, a single stray hide decides for everything near it.
- **The dials are not a straight line.** When they were, moving one from the middle to 1 changed about 3 of the 20
  stories at the top. Now it changes 4 to 10, and the middle is the same as before.
- **The dials do not learn from clicks.** You click what is shown at the top, so learning from clicks would learn
  the ranking back. Your taste still updates: the vote is recomputed every time stories are read.

## How it was measured

There is no real usage data. Five simulated readers were used: a news skimmer, a paper reader, a reader of long
blog essays, a forum reader who goes by points, and a security specialist. An LLM played each and rated 300
stories from 0 (hide) to 3 (must read).

A script replayed those ratings as a week of use and scored Recommended on the unrated stories by NDCG@20. Three
readers were used for tuning. Two were held out.

| | Tuning readers | Held-out readers |
|---|---|---|
| Before | 0.19 | 0.17 |
| After | 0.40 | 0.50 |

What helped most, in order:

1. The vote instead of the nearest like.
2. Freshness 5 times weaker.
3. The source signal.

Limits:

- LLM readers are tidier than people.
- The test ran against the earlier onboarding, which also learned the dials.
- The spread over sources was added later and is not measured.
- Most sampled stories were older than two days, so freshness is the least certain part.

### Closer ones count more

That script and its ratings are gone, so this was measured anew: 420 stories from okaeri.live and six simulated readers,
rated by an LLM from title, source, age and points. NDCG@20 on the unrated stories, at the default dials, averaged over
3 to 35 likes. Hides are half as many as the likes.

| | Only likes | Likes and hides |
|---|---|---|
| 5 neighbours that count equally | 0.25 | 0.29 |
| Nearest rated story, plain cosine | 0.27 | 0.28 |
| Nearest rated story, closeness compared | 0.30 | 0.32 |
| 5 neighbours, closer ones count more | 0.30 | 0.32 |

- Four of the six readers gained. The reader of essays stayed about the same. The forum reader lost a little, because
  likes now weigh more against points.
- Within one topic the difference is small, as its stories already fit.
