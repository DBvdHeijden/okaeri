import asyncio
import hashlib
import json
import logging
import os
import xml.etree.ElementTree as ET
from contextlib import asynccontextmanager
from datetime import UTC, datetime
from pathlib import Path
from typing import Annotated, Literal
from urllib.parse import urlsplit

import numpy as np
import yaml
from fastapi import FastAPI, File, Form, HTTPException, Query, Request, UploadFile
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse, PlainTextResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles
from fastapi.templating import Jinja2Templates

from app import settings
from app.embed import (
    MODEL,
    LiveEmbedder,
    about_document,
    load_catalog_vectors,
    model_downloaded,
    pending,
    source_document,
    stored_vectors,
    text_key,
    topic_document,
)
from app.fetch import Refresher
from app.models import Article, Event, Source
from app.rank import rank, switched_on
from app.sources import (
    BY_ID,
    CUSTOM_PROBLEMS,
    LANGUAGES,
    MEDIA,
    SOURCES,
    TAG_DESCRIPTIONS,
    TOPICS,
    add_custom_source,
    in_tab,
    medium_of,
    speaks,
    tab_covers,
    tags_for,
)
from app.store import Store, default_path, open_store

log = logging.getLogger("okaeri")

HERE = Path(__file__).parent
PAGE_SIZE = 100  # app.js splits these into viewport-sized pages
# A source is about an interest you wrote (the welcome popup then follows it) if it's at least this close: below
# it, it isn't (unrelated interests score up to ~0.66)...
MIN_MATCH = 0.67
NEAR_BEST = 0.07  # ...at most this much less close than the closest source: a broad one shouldn't bring its neighbours
RING_PULL = 0.78  # the popup's map: how far toward its fields a point goes, the fields being on a ring of 1
TEMPERATURE = 0.015  # how sharply a point goes to its nearest field rather than between several
FIELDS_FROM = 2  # ...and in a field of the 2 closest, or in none (Hacker News): Dutch politics, not Dutch sports
HISTORY_SIZE = 100
HISTORY_VIEWS = {"opened": "Opened", "liked": "Liked", "hidden": "Hidden"}


def store() -> Store:
    return open_store(default_path())


@asynccontextmanager
async def lifespan(app: FastAPI):
    task = None
    app.state.refresher = None
    load_catalog_vectors(store())
    if os.environ.get("OKAERI_FETCH", "1") != "0":
        app.state.refresher = Refresher(store(), BY_ID)
        task = asyncio.create_task(app.state.refresher.run())
    yield
    live.stop()
    if task:
        task.cancel()


live = LiveEmbedder()  # the interests you write in the welcome popup, so its answer doesn't wait for the refresh
app = FastAPI(title="okaeri", lifespan=lifespan)
app.mount("/static", StaticFiles(directory=HERE / "static"), name="static")
templates = Jinja2Templates(directory=HERE / "templates")


def static(path: str) -> str:
    # The version changes with the file, so browsers can keep it without asking (see cache_static).
    return f"/static/{path}?v={int((HERE / 'static' / path).stat().st_mtime)}"


templates.env.globals["static"] = static


@app.middleware("http")
async def cache_static(request: Request, call_next):
    # Without this Firefox re-checks the stylesheet on many page switches; when the server is busy fetching,
    # that wait outlasts its paint delay and it flashes an empty window. Fonts, linked from style.css without
    # a version, are cached too: give a changed font a new file name.
    response = await call_next(request)
    if request.url.path.startswith("/static/"):
        response.headers["Cache-Control"] = "public, max-age=31536000, immutable"
    return response


def same_origin(request: Request) -> bool:
    if site := request.headers.get("sec-fetch-site"):
        return site in ("same-origin", "none")
    origin = request.headers.get("origin")
    return origin is None or urlsplit(origin).netloc == request.headers.get("host")


@app.middleware("http")
async def refuse_cross_site_posts(request: Request, call_next):
    # Any website can submit a form to localhost; only our own pages may change state.
    if request.method == "POST" and not same_origin(request):
        return PlainTextResponse("Cross-site request refused", status_code=403)
    return await call_next(request)


def ago(dt: datetime) -> str:
    seconds = (datetime.now(UTC) - dt).total_seconds()
    if seconds < 60:
        return "now"
    for unit, size in (("w", 604800), ("d", 86400), ("h", 3600), ("m", 60)):
        if seconds >= size:
            return f"{int(seconds // size)}{unit}"
    return "now"


def count(n: int, word: str) -> str:
    return f"{n:,} {word}" + ("" if n == 1 else "s")


templates.env.filters["ago"] = ago
templates.env.filters["count"] = count
templates.env.globals["medium_of"] = medium_of
templates.env.globals["tags_for"] = tags_for
templates.env.globals["media"] = MEDIA
templates.env.globals["tag_descriptions"] = TAG_DESCRIPTIONS
templates.env.filters["language_name"] = LANGUAGES.get


def history(view: str) -> list[Article]:
    """Opened, liked or hidden stories, most recent first; chronological by design, so not ranked."""
    events = store().events()
    times = {
        "opened": {e.key: e.at for e in events if e.type == "click"},
        "liked": switched_on(events, "seed", "unseed"),
        "hidden": switched_on(events, "hide", "unhide"),
    }[view]
    newest = sorted(times.items(), key=lambda item: item[1], reverse=True)[:HISTORY_SIZE]
    return store().stories(dict(newest), BY_ID)  # the whole catalog: links stay for sources you no longer follow


def event_stories(events: list[Event]) -> dict[str, Article]:
    """The stories you opened, liked or hid, for how their sources went. From every story still stored: many have
    left the feed."""
    return {a.key: a for a in store().stories({e.key: e.at for e in events}, BY_ID)}


def recommended(pool: list[Article], events: list[Event], tab: dict) -> list[Article]:
    """All learns from everything you opened, liked or hid. A topic of yours learns from what you rated in it
    (stories from its sources), and starts from what it's about: the vector of its name, if it has one (a topic
    you renamed doesn't)."""
    rated, vectors = event_stories(events), stored_vectors(store())
    if tab["builtin"]:
        return rank(pool, events, settings.load(), vectors, "recommended", rated)
    events = [e for e in events if e.key in rated and in_tab(rated[e.key], tab)]
    topic = vectors.get(text_key(about_document(tab["name"])))
    return rank(pool, events, settings.load(), vectors, "recommended", rated, topic)


def feed(selected: dict[str, Source], tab: dict) -> list[Article]:
    """A tab's stories, in its sort."""
    if tab.get("unmatched"):  # an interest no source covers: nothing, rather than everything
        return []
    pool = [a for a in store().articles(selected) if in_tab(a, tab)]
    events = store().events()
    return recommended(pool, events, tab) if tab["sort"] == "recommended" else rank(pool, events, settings.load())


@app.get("/", response_class=HTMLResponse)
def home(
    request: Request,
    tab: str = "",
    n: Annotated[int, Query(ge=1)] = PAGE_SIZE,
    show: Literal["opened", "liked", "hidden"] = "opened",
    welcome: bool = False,  # the way back to the popup, from the guide and from Settings
):
    guide = settings.guide()
    if guide == "picking" and follow_interests():
        settings.set_guide(guide := "open")
        wake_refresher(request)
    # The guide goes by itself once everything on it is done.
    steps = guide_steps() if guide in ("picking", "open") else None
    if guide == "open" and all(step["done"] for step in steps):
        settings.set_guide(guide := "done")
        steps = None
    return templates.TemplateResponse(
        request,
        "home.html",
        {
            **feed_context(tab, n, show),
            "welcome": guide == "welcome" or welcome,
            "intro": guide == "welcome",
            "guide": steps,
            "about": settings.about(),
            "max_interests": settings.MAX_INTERESTS,
        },
    )


def feed_context(tab: str = "", n: int = PAGE_SIZE, show: str = "opened") -> dict:
    """What home.html needs to draw a tab's feed: on the homepage, and behind Settings."""
    selected = {i: BY_ID[i] for i in settings.enabled_sources() if i in BY_ID}
    tabs = settings.tabs()
    active = next((t for t in tabs if t["slug"] == tab), tabs[0])  # the first tab is the default
    ranked = history(show) if active["history"] else feed(selected, active)
    return {
        "articles": ranked[:n],
        "more": len(ranked) > n,
        "n": n,
        "page_size": PAGE_SIZE,
        "tab": active,
        "tabs": tabs,
        "show": show,
        "history_views": HISTORY_VIEWS,
        "pending": store().pending(selected),
        "today": datetime.now().strftime("%A, %d %B").replace(" 0", " "),  # not %-d: Windows doesn't have it
        "name": settings.name(),
        "liked": switched_on(store().events(), "seed", "unseed"),
        "links": settings.links(),
    }


@app.post("/sort/{tab}")
def sort_tab(tab: str, sort: Annotated[Literal["latest", "recommended"], Form()]):
    if not settings.set_sort(tab, sort):
        raise HTTPException(404)
    return RedirectResponse(f"/?tab={tab}", status_code=303)


def background_work(request: Request) -> str:
    """What the embedding child is doing, shown in Settings; empty when nothing runs."""
    refresher = getattr(request.app.state, "refresher", None)
    if not (refresher and refresher.embedding):
        return ""
    if not model_downloaded():
        return "downloading language model (~330 MB, one time)…"
    return f"indexing articles: {len(pending(store())):,} to go"


@app.get("/progress", response_class=PlainTextResponse)
def progress(request: Request) -> str:
    return background_work(request)


def find_article(id: str) -> Article:
    # The whole catalog, so History links still work for sources no longer followed.
    if article := store().article(id, BY_ID):
        return article
    raise HTTPException(404)


@app.get("/r/{id}")
def open_article(id: str, to: str = ""):
    article = find_article(id)
    store().add_event("click", article.key)
    return RedirectResponse(article.discussion_url if to == "thread" else article.url, status_code=302)


def back(request: Request) -> RedirectResponse:
    return RedirectResponse(request.headers.get("referer", "/"), status_code=303)


@app.post("/hide/{id}")
def hide(request: Request, id: str):
    store().add_event("hide", find_article(id).key)
    return back(request)


@app.post("/unhide/{id}")
def unhide(request: Request, id: str):
    store().add_event("unhide", find_article(id).key)
    return back(request)


@app.get("/favicon.ico", include_in_schema=False)
def favicon():
    # Some browsers ask for /favicon.ico regardless of the <link> tags.
    return FileResponse(HERE / "static" / "favicon-32.png", media_type="image/png")


def wake_refresher(request: Request) -> None:
    if refresher := getattr(request.app.state, "refresher", None):
        refresher.wake.set()


# Settings: your name, the ranking, tabs, languages and sources, and a way to start over.


def tab_editor_context() -> dict:
    """What the topics editor (_tabs.html) needs."""
    return {"tabs": settings.all_tabs(), "max_tabs": settings.MAX_TABS}


templates.env.filters["source_name"] = lambda id: BY_ID[id].name
templates.env.globals["tab_covers"] = tab_covers
templates.env.globals["custom_problems"] = CUSTOM_PROBLEMS


@app.get("/settings", response_class=HTMLResponse)
def settings_page(request: Request, tab: str = ""):
    """Settings is a panel over the homepage: the feed you came from (`tab`) is drawn behind it, dimmed."""
    if settings.guide() != "done":
        settings.see_guide_step("settings")  # coming here ticks the guide's step
    enabled = settings.enabled_sources()
    context = tab_editor_context()
    return templates.TemplateResponse(
        request,
        "settings.html",
        {
            # Behind the panel nothing asks for attention: no "fetching" that reloads the page, no guide.
            **feed_context(tab) | {"pending": False},
            **context,
            **ranking_context(),
            "room_for_topic": sum(not t["builtin"] for t in context["tabs"]) < settings.MAX_TABS,
            # The ones you follow first, each lot by name.
            "sources": sorted(spoken_sources(), key=lambda s: (s.id not in enabled, s.name.lower())),
            "selected": enabled,
            "topics": sorted(TOPICS),
            "languages": LANGUAGES,
            "spoken": settings.languages(),
            "progress": background_work(request),
            "name": settings.name(),
        },
    )


def ranking_context() -> dict:
    return {"weights": settings.weights(), "has_history": bool(store().events())}


@app.post("/settings")
def settings_submit(
    request: Request,
    name: Annotated[str | None, Form()] = None,
    links: Annotated[Literal["new", "same"] | None, Form()] = None,
    sources: Annotated[list[str] | None, Form()] = None,
    languages: Annotated[list[str] | None, Form()] = None,
    tabs: Annotated[str | None, Form()] = None,  # JSON from the tab editor; absent without JS
    like: Annotated[float | None, Form()] = None,
    hidden: Annotated[float | None, Form()] = None,
    fresh: Annotated[float | None, Form()] = None,
    popular: Annotated[float | None, Form()] = None,
    surprise: Annotated[float | None, Form(alias="random")] = None,  # not `random`: that's the module
):
    if name is not None:
        settings.set_name(name)
    if links:
        settings.set_links(links)
    # At least one language: unticking them all keeps the ones you had.
    if picked := [lang for lang in languages or [] if lang in LANGUAGES]:
        settings.set_languages(picked)
    # Sources in a language you dropped go too.
    settings.set_enabled_sources([i for i in sources or [] if i in BY_ID and speaks(BY_ID[i], settings.languages())])
    if None not in (like, hidden, fresh, popular, surprise):
        settings.set_weights({"like": like, "hidden": hidden, "fresh": fresh, "popular": popular, "random": surprise})
    if tabs is not None:
        settings.set_tabs(json.loads(tabs))
    wake_refresher(request)
    return RedirectResponse("/", status_code=303)


def sources_about(vector: np.ndarray) -> list[str]:
    """The sources in your languages that are about an interest, closest first."""
    vectors = stored_vectors(store())
    scored = [s for s in spoken_sources() if text_key(source_document(s)) in vectors]
    if not scored:
        return []
    return [
        scored[i].id
        for i in related(np.array([vectors[text_key(source_document(s))] @ vector for s in scored]), scored)
    ]


@app.post("/topics")
async def add_topic(request: Request, text: Annotated[str, Form()] = ""):
    """A topic added in Settings, in your own words: a tab of the sources about it, which you then follow. Without
    the model (still downloading on a new install) the tab comes without sources, and says so."""
    text = text.strip()[:100]
    tabs = settings.all_tabs()
    room = sum(not t["builtin"] for t in tabs) < settings.MAX_TABS
    if text and room and settings.slug(text) not in {t["slug"] for t in tabs}:
        found = sources_about(await vector_for(about_document(text))) if model_downloaded() else []
        settings.add_topic(text, found)
        wake_refresher(request)
    return RedirectResponse("/settings#topics", status_code=303)


# Setting up. A new install starts on the homepage, with a few broad sources already followed (defaults.json).
# A popup there asks what you like to read about, and what you write picks your fields, tabs and sources. After
# that a checklist in the corner (the guide) points to the rest, each in its own place: Settings.


def spoken_sources() -> list[Source]:
    return [s for s in SOURCES if speaks(s, settings.languages())]


@app.post("/history/clear")
def clear_history():
    """Forget every opened, liked and hidden story, and with them everything Recommended learned."""
    store().clear_events()
    return RedirectResponse("/settings", status_code=303)


@app.post("/start-over")
def start_over():
    """As on the first run: every setting goes back to its default, the welcome popup comes again, and likes and
    dislikes go too. Those are taken back as events, so the log stays whole; a dislike is a hide, so stories
    hidden on the homepage come back as well. Opened stories stay."""
    settings.reset()
    events = store().events()
    for key in switched_on(events, "seed", "unseed"):
        store().add_event("unseed", key)
    for key in switched_on(events, "hide", "unhide"):
        store().add_event("unhide", key)
    return RedirectResponse("/", status_code=303)


async def vector_for(text: str) -> np.ndarray:
    """Its vector, embedding (and saving) it if it's not stored yet."""
    if (vector := (await asyncio.to_thread(stored_vectors, store())).get(text_key(text))) is not None:
        return vector
    vector = (await live.embed([text]))[0]
    await asyncio.to_thread(store().save_embeddings, MODEL, [(text_key(text), vector.tobytes())])
    return vector


# The welcome popup's map: each interest you write becomes a point, near the fields it's about (they aren't drawn: a
# ring of names was a lot to take in), and the sources nearest to it come out of it and gather around it.


def field_ring(topic_vectors: np.ndarray) -> np.ndarray:
    """The fields evenly around a circle, in the order a flat projection of them (PCA) has them, so related fields sit
    side by side. The projection itself bunches most of them in the middle."""
    centered = topic_vectors - topic_vectors.mean(axis=0)
    xy = centered @ np.linalg.svd(centered, full_matrices=False)[2][:2].T
    angles = np.empty(len(xy))
    angles[np.argsort(np.arctan2(xy[:, 1], xy[:, 0]))] = np.linspace(0, 2 * np.pi, len(xy), endpoint=False)
    return np.column_stack([np.cos(angles), np.sin(angles)])


def place(vectors: np.ndarray, topic_vectors: np.ndarray, ring: np.ndarray) -> np.ndarray:
    """Inside the ring, toward the fields each is nearest to: close to one if it's clearly about it, between several
    if it's about all of them."""
    scores = vectors @ topic_vectors.T
    weights = np.exp((scores - scores.max(axis=1, keepdims=True)) / TEMPERATURE)
    return RING_PULL * (weights / weights.sum(axis=1, keepdims=True)) @ ring


about_map: dict = {}  # made once: the catalog doesn't change while the server runs


async def make_about_map() -> dict | None:
    """None until every topic and source has a stored vector: they ship with the repo, and the refresh loop embeds
    any changed since. Never embedded here, so reloading the page doesn't queue them up again."""
    if about_map:
        return about_map
    topics = sorted(TOPICS)
    texts = [topic_document(t) for t in topics] + [source_document(s) for s in SOURCES]
    stored = await asyncio.to_thread(stored_vectors, store())
    if any(text_key(t) not in stored for t in texts):
        return None
    vectors = np.vstack([stored[text_key(t)] for t in texts])
    topic_vectors, source_vectors = vectors[: len(topics)], vectors[len(topics) :]
    about_map.update(
        topics=topics,
        topic_vectors=topic_vectors,
        ring=field_ring(topic_vectors),
        source_vectors=source_vectors,
        sources=[{"id": s.id, "name": s.name, "description": s.description} for s in SOURCES],
    )
    return about_map


def readable() -> list[int]:
    """The sources (as indexes into SOURCES) in the languages you read: the only ones the map brings up."""
    return [i for i, s in enumerate(SOURCES) if speaks(s, settings.languages())]


def waiting() -> JSONResponse:
    # The model is still downloading, or the catalog changed and is being embedded: the page asks again.
    return JSONResponse({"waiting": True}, status_code=503)


@app.get("/welcome/map")
async def welcome_map():
    if not model_downloaded() or not (m := await make_about_map()):
        return waiting()
    return {"sources": [m["sources"][i] for i in readable()]}


@app.post("/welcome/place")
async def welcome_place(text: Annotated[str, Form()]):
    """Where one of your interests goes on the map, and the sources about it with how close each is."""
    if not model_downloaded() or not (m := await make_about_map()):
        return waiting()
    vector = await vector_for(about_document(text.strip()[:100]))
    ((x, y),) = place(vector[None], m["topic_vectors"], m["ring"]).tolist()
    indexes = readable()
    candidates = [SOURCES[i] for i in indexes]
    closeness = m["source_vectors"][indexes] @ vector
    return {
        "x": x,
        "y": y,
        "sources": [{"id": candidates[i].id, "closeness": float(closeness[i])} for i in related(closeness, candidates)],
    }


def related(closeness: np.ndarray, sources: list[Source]) -> list[int]:
    """Indexes into `sources` (closeness has a score for each) of the ones about the interest, closest first."""
    floor = max(MIN_MATCH, closeness.max() - NEAR_BEST)
    close = [i for i in np.argsort(-closeness) if closeness[i] >= floor]
    fields = {t for i in close[:FIELDS_FROM] for t in sources[i].tags}
    return [i for i in close if not fields or not sources[i].tags or fields & set(sources[i].tags)]


def about_scores(documents: dict[str, str]) -> dict[str, np.ndarray]:
    """For each of `documents` (id -> text): how close it is to each interest you wrote, in order. Empty if you
    wrote none, or none is embedded yet."""
    vectors = stored_vectors(store())
    interests = [vectors[key] for a in settings.about() if (key := text_key(about_document(a))) in vectors]
    if not interests:
        return {}
    return {
        i: np.array([v @ vectors[text_key(d)] for v in interests])
        for i, d in documents.items()
        if text_key(d) in vectors
    }


def nearest_each(scores: dict[str, np.ndarray], k: int) -> list[str]:
    """The k ids nearest to each interest in turn, without repeats."""
    interests = len(next(iter(scores.values()), []))
    by_interest = (sorted(scores, key=lambda i: scores[i][n], reverse=True)[:k] for n in range(interests))
    return list(dict.fromkeys(i for ids in by_interest for i in ids))


def follow_interests() -> bool:
    """Your tabs and sources, from what you wrote in the welcome popup. Each interest becomes a tab of the sources
    about it (the ones around it on the map, less any you left out there); one that no source covers closely still
    gets its tab, which says so. On top of those you follow the best source of each field your interests are
    in, so All has more than your tabs. They replace the starter sources.
    False while an interest still waits for its vector: on a new install the model is still downloading."""
    interests = settings.about()
    vectors = stored_vectors(store())
    if any(text_key(about_document(a)) not in vectors for a in interests):
        return False
    # Among every source in your languages, as on the map.
    scores = about_scores({s.id: source_document(s) for s in spoken_sources()})
    # A source added to the catalog since may have no vector yet: it's left for Settings.
    scored = sorted((s for s in spoken_sources() if s.id in scores), key=lambda s: scores[s.id].max(), reverse=True)
    dropped = settings.about_dropped()
    by_interest = np.array([scores[s.id] for s in scored]).T if scored else [[]] * len(interests)
    about = [[scored[i].id for i in related(closeness, scored)] if scored else [] for closeness in by_interest]
    about = [[i for i in ids if i not in dropped] for ids in about]
    # The field nearest to each interest that found sources: one that found none shouldn't bring its field's.
    fields = about_scores({t: topic_document(t) for t in TOPICS})
    topics = {max(fields, key=lambda t: fields[t][n]) for n, ids in enumerate(about) if ids and fields}
    best_per_field: dict[str, str] = {}  # "" holds the sources without a field, like Hacker News
    for s in scored:
        if s.id not in dropped and (not s.tags or topics & set(s.tags)):
            best_per_field.setdefault(next((t for t in s.tags if t in topics), ""), s.id)
    picked = [i for ids in about for i in ids] + [*best_per_field.values(), *settings.added_sources()]
    if picked:
        settings.set_enabled_sources(list(dict.fromkeys(picked)))
    tabs = [{"name": a, "sources": ids, "unmatched": not ids} for a, ids in zip(interests, about, strict=True)]
    settings.set_tabs([{"builtin": "all"}, *tabs, {"builtin": "history"}])
    return True


@app.post("/welcome")
async def welcome(
    request: Request,
    about: Annotated[list[str] | None, Form()] = None,
    drop: Annotated[list[str] | None, Form()] = None,  # the sources you clicked away on the map
    skip: Annotated[str, Form()] = "",
):
    """The welcome popup's answer. Without JS the interests come in one field, separated by commas. Skipped or
    left empty, the starter sources stay; either way the guide takes over."""
    if not skip:
        settings.set_about([part for a in about or [] for part in a.split(",")], drop or [])
    if not skip and model_downloaded():
        for a in settings.about():
            await vector_for(about_document(a))
    # "picking": the homepage follows your interests as soon as each has its vector (see home).
    settings.set_guide("picking" if settings.about() and not skip else "open")
    wake_refresher(request)  # embeds any interest that's still without, and fetches the sources picked
    return RedirectResponse("/", status_code=303)


GUIDE_STORIES = 5  # liked, opened or hidden, before the guide calls Recommended taught


def guide_steps() -> list[dict]:
    """The homepage's short checklist of what's left to make okaeri yours."""
    stories = min(GUIDE_STORIES, sum(e.type in ("click", "hide", "seed") for e in store().events()))
    return [
        {"label": "Say what you read about", "done": bool(settings.about()), "href": "/?welcome=1"},
        {
            "label": "Like or hide a few stories",
            "done": stories == GUIDE_STORIES,
            "note": f"{stories} of {GUIDE_STORIES}",
        },
        {"label": "Look through Settings", "done": bool(settings.guide_seen()), "href": "/settings"},
    ]


@app.post("/guide/done")
def guide_done(request: Request):
    settings.set_guide("done")
    return back(request)


def _make_source_from_url(url: str, name: str = "", tag: str = "") -> dict:
    parsed = urlsplit(url)
    domain = parsed.netloc or parsed.path.split("/")[0]
    clean_domain = domain.lower().replace("www.", "")
    # The domain alone collides for two feeds on one site; a hash of the URL keeps ids stable and distinct.
    source_id = f"{clean_domain.replace('.', '-')}-{hashlib.sha1(url.encode()).hexdigest()[:6]}"
    return {
        "id": source_id,
        "name": name or clean_domain,
        "medium": "blog",
        "tags": [tag] if tag else [],
        "url": url,
        "site": clean_domain,
        "language": "en",
        "description": f"Custom feed from {clean_domain}",
    }


@app.post("/sources/add-url")
def add_custom_url(url: Annotated[str, Form()], tag: Annotated[str, Form()] = ""):
    url = url.strip()
    if not url:
        return JSONResponse({"error": "URL cannot be empty"}, status_code=400)
    # A feed we already have keeps its own fields; the page tells you which, since your field won't apply.
    known = any(s.url == url for s in SOURCES)
    source_dict = _make_source_from_url(url, tag=tag)
    source_obj = add_custom_source(source_dict)
    settings.add_sources([source_obj.id])
    return JSONResponse(
        {
            "status": "ok",
            "known": known,
            "source": {
                "tags": list(source_obj.tags),
                "id": source_obj.id,
                "name": source_obj.name,
                "site": source_obj.site,
                "medium": source_obj.medium,
                "language": source_obj.language,
                "description": source_obj.description,
            },
        }
    )


def _opml_feeds(content: str) -> list[tuple[str, str]]:
    outlines = ET.fromstring(content).iter("outline")
    return [(o.get("xmlUrl"), o.get("title") or o.get("text") or "") for o in outlines if o.get("xmlUrl")]


def _glance_feeds(node) -> list[tuple[str, str]]:
    # Glance nests feeds in rss widgets (pages > columns > widgets > feeds), so look for them anywhere.
    if isinstance(node, list):
        return [feed for item in node for feed in _glance_feeds(item)]
    if not isinstance(node, dict):
        return []
    own = [(f["url"], f.get("title", "")) for f in node.get("feeds", []) if isinstance(f, dict) and f.get("url")]
    return own + [feed for value in node.values() for feed in _glance_feeds(value)]


@app.post("/sources/import-file")
async def import_sources_file(file: Annotated[UploadFile, File()]):
    content = (await file.read()).decode("utf-8", errors="ignore")
    filename = file.filename.lower()
    if not (filename.endswith((".opml", ".yml", ".yaml")) or "<opml" in content):
        return JSONResponse({"error": "Unsupported file format. Provide OPML or glance.yml"}, status_code=400)
    # Anything could be in an uploaded file; the message is something you can send us.
    try:
        feeds = _glance_feeds(yaml.safe_load(content)) if filename.endswith((".yml", ".yaml")) else _opml_feeds(content)
    except Exception as e:
        return JSONResponse({"error": f"Failed to parse {file.filename}: {e}"}, status_code=400)

    imported = [add_custom_source(_make_source_from_url(url, name=title)).id for url, title in feeds]
    settings.add_sources(imported)
    return JSONResponse({"status": "ok", "imported_count": len(imported), "source_ids": imported})


@app.post("/rate/{id}")
def rate(request: Request, id: str, rating: Annotated[Literal["up", "down", "none"], Form()]):
    """A like is a seed, a dislike a hide (so it also leaves the feed); "none" takes back either."""
    key = find_article(id).key
    events = store().events()
    liked, hidden = key in switched_on(events, "seed", "unseed"), key in switched_on(events, "hide", "unhide")
    if liked and rating != "up":
        store().add_event("unseed", key)
    if hidden and rating != "down":
        store().add_event("unhide", key)
    if rating == "up" and not liked:
        store().add_event("seed", key)
    if rating == "down" and not hidden:
        store().add_event("hide", key)
    return back(request)
