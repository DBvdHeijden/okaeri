"""The web server: the pages built from web/ (in app/web), and what they ask for, as JSON. docs/routes.md lists it."""

import asyncio
import hashlib
import os
import time
from collections.abc import Iterable
from contextlib import asynccontextmanager
from dataclasses import replace
from datetime import datetime
from itertools import islice
from pathlib import Path
from typing import Annotated, Literal
from urllib.parse import urlsplit

import httpx
from fastapi import Body, FastAPI, File, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse, PlainTextResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel
from starlette.middleware.trustedhost import TrustedHostMiddleware

from app import settings, topics, update
from app.embed import (
    about_document,
    download_progress,
    load_catalog_vectors,
    model_downloaded,
    pending,
    phrases,
    stored_vectors,
    text_key,
)
from app.fetch import Refresher
from app.imports import feeds_in, find_feed, source_from_url
from app.models import Article, Event, Source
from app.rank import rank, switched_on
from app.search import search
from app.sources import BY_ID, MEDIA, SOURCES, add_custom_source, medium_of, remove_custom_source, speaks
from app.store import store

HERE = Path(__file__).parent
WEB = HERE / "web"
HISTORY_SIZE = 100
FOUND_SIZE = 50  # in each list
FIRST_STORIES_SECONDS = 4
DAY = 24 * 60 * 60

Medium = Literal["paper", "blog", "news", "forum"]


@asynccontextmanager
async def lifespan(app: FastAPI):
    task = None
    app.state.refresher = None
    load_catalog_vectors(store())
    if os.environ.get("OKAERI_FETCH", "1") != "0":
        app.state.refresher = Refresher(store(), BY_ID, changed)
        task = asyncio.create_task(app.state.refresher.run())
    yield
    topics.live.stop()
    if task:
        task.cancel()


app = FastAPI(title="okaeri", lifespan=lifespan)
# A website can point its own name at this computer, and would then count as our own page.
app.add_middleware(TrustedHostMiddleware, allowed_hosts=["127.0.0.1", "localhost", "*.localhost"])


# --- the pages ---

app.mount("/assets", StaticFiles(directory=WEB / "assets"), name="assets")
# Another build is another page: one that's open loads itself again when this changes.
BUILD = hashlib.sha1((WEB / "index.html").read_bytes()).hexdigest()[:12]


@app.get("/")
def page():
    return FileResponse(WEB / "index.html", headers={"Cache-Control": "no-cache"})


@app.get("/settings")
def settings_page():
    # Where v0.3.0 and before had Settings, and where their Update button comes back to.
    return RedirectResponse("/?settings=general")


@app.get("/favicon.svg", include_in_schema=False)
def favicon():
    return FileResponse(HERE / "static" / "favicon.svg")


@app.get("/favicon.ico", include_in_schema=False)
def favicon_ico():
    # Some browsers ask for /favicon.ico regardless of the <link> tags.
    return FileResponse(HERE / "static" / "favicon-32.png", media_type="image/png")


@app.middleware("http")
async def cache_assets(request: Request, call_next):
    response = await call_next(request)
    if request.url.path.startswith("/assets/"):  # their names change with what's in them
        response.headers["Cache-Control"] = "public, max-age=31536000, immutable"
    return response


def same_origin(request: Request) -> bool:
    if site := request.headers.get("sec-fetch-site"):
        return site in ("same-origin", "none")
    origin = request.headers.get("origin")
    return origin is None or urlsplit(origin).netloc == request.headers.get("host")


@app.middleware("http")
async def refuse_cross_site_changes(request: Request, call_next):
    # Any website can send a form to localhost; only our own pages may change something.
    if request.method not in ("GET", "HEAD") and not same_origin(request):
        return PlainTextResponse("Cross-site request refused", status_code=403)
    return await call_next(request)


# --- what's new ---

# A number for each thing a page shows. The page asks for the status now and then, and loads what has another number.
revisions = dict.fromkeys(("settings", "stories", "sources", "updates"), time.time_ns())


def changed(*what: str) -> None:
    revisions.update(dict.fromkeys(what, time.time_ns()))


def refresher() -> Refresher | None:
    return getattr(app.state, "refresher", None)


def wake_refresher() -> None:
    if working := refresher():
        working.wake.set()


def model_status() -> dict:
    working = refresher()
    if model_downloaded():
        # The page says "finding sources" for as long as this says "downloading".
        return {"state": "downloading" if working and topics.waiting() else "ready", "progress": 1}
    if working and working.child == "download":
        return {"state": "downloading", "progress": download_progress()}
    return {"state": "failed" if working and working.failed() else "waiting", "progress": 0}


@app.get("/api/status")
def status() -> dict:
    working, events = refresher(), store().events()
    rated = {e.key for e in events if e.type == "click"}
    rated |= switched_on(events, "seed", "unseed").keys() | switched_on(events, "hide", "unhide").keys()
    return {
        "build": BUILD,
        "revisions": revisions,
        "model": model_status(),
        "toEmbed": len(pending(store())) if working and working.child == "embed" else 0,
        "fetching": bool(working and working.fetching),
        "feedErrors": store().feed_errors(settings.following()),
        "rated": len(rated),
    }


# --- settings ---


class Topic(BaseModel):
    id: str
    name: str
    about: list[str]
    media: list[Medium] = list(MEDIA)
    builtin: Literal["all", "history"] | None
    sources: list[str]
    hidden: bool
    sort: Literal["latest", "recommended"]


class Weights(BaseModel):
    like: float
    hidden: float
    fresh: float
    popular: float
    random: float


class Changes(BaseModel):
    """Only the settings that change are sent."""

    name: str = ""
    links: Literal["new", "same"] = "new"
    languages: list[str] = []
    ranking: Weights | None = None
    following: list[str] = []
    topics: list[Topic] = []
    guide: Literal["welcome", "done"] = "done"


@app.get("/api/settings")
def get_settings() -> dict:
    return settings.load()


# The calls that change settings.json are async, so they run one after the other and never undo each other's change.
@app.patch("/api/settings")
async def change_settings(changes: Changes) -> None:
    new = changes.model_dump(exclude_unset=True)
    if "languages" in new:  # sources in a language you dropped go too
        follows = [BY_ID[i] for i in new.get("following", settings.following()) if i in BY_ID]
        new["following"] = [s.id for s in follows if s.custom or speaks(s, new["languages"])]
        changed("sources")
    settings.change(**new)
    changed("settings", "stories")
    wake_refresher()


@app.post("/api/start-over")
async def start_over() -> None:
    """As on the first run, but what you opened stays in History. Likes and hides are taken back as events, so the log
    stays whole."""
    settings.reset()
    events = store().events()
    for on, off in (("seed", "unseed"), ("hide", "unhide")):
        for key in switched_on(events, on, off):
            store().add_event(off, key)
    changed("settings", "sources", "stories")
    wake_refresher()


# --- stories ---


def as_json(article: Article, liked: dict[str, datetime]) -> dict:
    return {
        "id": article.id,
        "title": article.title,
        "url": article.url,
        "source": article.source,
        "medium": medium_of(article),
        "at": article.published_at.isoformat(),
        "alsoOn": article.also_on,
        "discussionUrl": article.discussion_url,
        "score": article.score,
        "comments": article.comments,
        "summary": article.summary,
        "liked": article.key in liked,
    }


def history_times(events: list[Event]) -> dict[str, dict[str, datetime]]:
    """When you opened, liked and hid stories, by key."""
    return {
        "opened": {e.key: e.at for e in events if e.type == "click"},
        "liked": switched_on(events, "seed", "unseed"),
        "hidden": switched_on(events, "hide", "unhide"),
    }


def history(view: str, events: list[Event]) -> list[Article]:
    """Opened, liked or hidden stories, most recent first; chronological by design, so not ranked."""
    newest = sorted(history_times(events)[view].items(), key=lambda item: item[1], reverse=True)[:HISTORY_SIZE]
    return store().stories(dict(newest), BY_ID)  # the whole catalog: links stay for sources you no longer follow


def feed(topic: dict, events: list[Event]) -> list[Article]:
    """A topic's stories, in its sort."""
    loaded = settings.load()
    ids = loaded["following"] if topic["builtin"] else topic["sources"]
    articles = store().articles({i: BY_ID[i] for i in ids if i in BY_ID})
    if topic["sort"] == "latest":
        return rank(articles, events, loaded)
    # The stories you opened, liked or hid, for how their sources went. Many have left the feed.
    rated, vectors = {a.key: a for a in store().stories({e.key: e.at for e in events}, BY_ID)}, stored_vectors(store())
    if topic["builtin"]:  # All learns from everything, and starts from every topic you see
        abouts = [t for t in loaded["topics"] if not (t["builtin"] or t["hidden"])]
    else:
        events = [e for e in events if e.key in rated and set(rated[e.key].source_ids) & set(ids)]
        abouts = [topic]
    keys = dict.fromkeys(text_key(about_document(phrase)) for t in abouts for phrase in phrases(t))
    return rank(articles, events, loaded, vectors, "recommended", rated, [vectors[k] for k in keys if k in vectors])


@app.get("/api/stories/{topic_id}")
def stories(topic_id: str, view: Literal["opened", "liked", "hidden"] = "opened") -> list[dict]:
    topic = next((t for t in settings.load()["topics"] if t["id"] == topic_id), None)
    if not topic:  # deleted, or started over, while the page was asking
        return []
    events = store().events()
    found = history(view, events) if topic["builtin"] == "history" else feed(topic, events)
    liked = switched_on(events, "seed", "unseed")
    return [as_json(a, liked) for a in found]


@app.get("/api/search")
async def search_stories(text: str, meaning: bool = True) -> dict:
    """What fits `text` in each topic and in History. Without `meaning` it goes by words alone, which needs no model and
    so answers at once."""
    asked = None
    if meaning and model_downloaded():
        (asked,) = await topics.live.embed([about_document(text[:300])])

    def found() -> dict:
        loaded, times = settings.load(), history_times(store().events())
        articles = search(text, store().searchable(loaded["following"], BY_ID), stored_vectors(store()), asked)
        shown = [a for a in articles if a.key not in times["hidden"]]

        def listed(some: Iterable[Article]) -> list[dict]:
            return [as_json(a, times["liked"]) for a in islice(some, FOUND_SIZE)]

        def in_topic(topic: dict) -> list[dict]:
            ids = set(loaded["following"] if topic["builtin"] else topic["sources"])
            return listed(a for a in shown if ids.intersection(a.source_ids))

        return {
            "topics": {t["id"]: in_topic(t) for t in loaded["topics"] if t["builtin"] != "history"},
            "history": {
                view: listed(replace(a, published_at=at[a.key]) for a in articles if a.key in at)
                for view, at in times.items()
            },
        }

    return await asyncio.to_thread(found)


def add_event(type: str, id: str) -> None:
    article = store().article(id, BY_ID)  # the whole catalog, so History works for sources you no longer follow
    if not article:
        raise HTTPException(404)
    store().add_event(type, article.key)
    changed("stories")


@app.post("/api/stories/{id}/opened")
def opened(id: str) -> None:
    add_event("click", id)


@app.post("/api/stories/{id}/like")
def like(id: str, on: Annotated[bool, Body(embed=True)]) -> None:
    add_event("seed" if on else "unseed", id)


@app.post("/api/stories/{id}/hide")
def hide(id: str, on: Annotated[bool, Body(embed=True)]) -> None:
    add_event("hide" if on else "unhide", id)


@app.delete("/api/history")
def clear_history() -> None:
    """Forget every opened, liked and hidden story, and with them everything Recommended learned."""
    store().clear_events()
    changed("stories")


# --- topics ---


@app.post("/api/model")
async def load_model() -> None:
    """The refresher gets the model by itself; this has it try again at once after a failure."""
    working = refresher()
    if working and working.failed():
        working.try_again()


@app.post("/api/place")
async def place(text: Annotated[str, Body()], media: Annotated[list[Medium], Body()]) -> dict:
    """Where a phrase goes on the map, and the sources about it (of these media) with how close each is."""
    (vector,) = await topics.vectors_for(phrases({"about": [text], "name": text}))
    x, y = topics.on_the_map(vector)
    found = topics.sources_about(vector, media)
    return {"x": x, "y": y, "sources": [{"id": id, "closeness": closeness} for id, closeness in found.items()]}


@app.post("/api/icon")
async def icon(name: Annotated[str, Body()], about: Annotated[list[str], Body()]) -> str | None:
    """The icon that fits a topic, by its name at lucide.dev."""
    return await topics.icon_for(name, about)


class NewTopic(BaseModel):
    name: str
    about: list[str]
    media: list[Medium] = list(MEDIA)
    sources: list[str]


@app.post("/api/topics")
async def add_topics(new: list[NewTopic]) -> None:
    """The first topics replace the starter sources; later ones come on top of what you follow. They show up once their
    first stories are in."""
    added = [topics.new_topic(t.name, t.about, t.media, t.sources) for t in new]
    picked = [id for t in added for id in t["sources"]]
    follows = settings.following()
    if picked and settings.load()["guide"] == "welcome":
        follows = [i for i in follows if i in BY_ID and BY_ID[i].custom]
        if len(added) > 1 and model_downloaded():
            follows += topics.best_per_field(
                await topics.vectors_for([p for t in added if t["sources"] for p in phrases(t)])
            )
    settings.change(following=list(dict.fromkeys([*follows, *picked])))
    wake_refresher()
    until = time.monotonic() + FIRST_STORIES_SECONDS
    while refresher() and store().pending(picked) and time.monotonic() < until:
        await asyncio.sleep(0.1)
    all_topic, *others, history_topic = settings.load()["topics"]
    settings.change(topics=[all_topic, *others, *added, history_topic], guide="done")
    changed("settings", "stories")
    wake_refresher()  # finds sources for a topic that came without


# --- sources ---


def source_json(source: Source) -> dict:
    keys = ("id", "name", "medium", "tags", "site", "language", "description", "custom")
    return {key: getattr(source, key) for key in keys}


@app.get("/api/sources")
def sources() -> list[dict]:
    return [source_json(s) for s in topics.spoken_sources()]


def follow(ids: list[str]) -> None:
    settings.change(following=list(dict.fromkeys([*settings.following(), *ids])))
    changed("settings", "sources", "stories")
    wake_refresher()


@app.post("/api/feeds/find")
def find_source(address: Annotated[str, Body(embed=True)]) -> dict:
    """The feed behind an address you typed (a site or its feed), with a name to start from."""
    try:
        url, title = find_feed(address)
    except (httpx.HTTPError, httpx.InvalidURL, ValueError) as e:
        raise HTTPException(400, "Couldn't find a feed there. Try the address of the feed itself.") from e
    known = next((s for s in SOURCES if s.url == url), None)
    return {"url": url, "name": known.name if known else title, "known": bool(known)}


@app.post("/api/feeds")
async def add_feed(
    url: Annotated[str, Body()], name: Annotated[str, Body()], medium: Annotated[Medium, Body()]
) -> dict:
    source = add_custom_source(
        source_from_url(url, name.strip()[:60], medium=medium)
    )  # one we have keeps its own fields
    follow([source.id])
    return source_json(source)


@app.delete("/api/feeds/{id}")
async def remove_feed(id: str) -> None:
    """Remove a feed you added yourself; its stories go from the page with it."""
    remove_custom_source(id)

    def without(ids: list[str]) -> list[str]:
        return [i for i in ids if i != id]

    now = settings.load()
    settings.change(
        following=without(now["following"]), topics=[t | {"sources": without(t["sources"])} for t in now["topics"]]
    )
    changed("settings", "sources", "stories")


@app.post("/api/feeds/import")
async def import_feeds(file: Annotated[UploadFile, File()]) -> int:
    content = (await file.read()).decode("utf-8", errors="ignore")
    # Anything could be in an uploaded file; the message is something you can send us.
    try:
        found = feeds_in(file.filename.lower(), content)
    except Exception as e:
        raise HTTPException(400, f"Couldn't read {file.filename}: {e}") from e
    follow([add_custom_source(source_from_url(url, title)).id for url, title in found])
    return len(found)


# --- updates ---

# The last look for a newer version: "checked" (when), "latest" (its tag) or "error", then "updating".
update_state: dict = {}


@app.get("/api/updates")
def updates() -> dict:
    latest = update_state.get("latest")
    managed = update.managed()
    return {
        "version": update.current(),
        "managed": managed,
        "newer": latest if managed and latest != update.current() else None,
        "checked": "latest" in update_state,
        "failed": update_state.get("error", False),
        "updating": "updating" in update_state,
        # Settings looks for a newer version by itself when it opens, once a day at most.
        "due": managed and "updating" not in update_state and time.time() - update_state.get("checked", 0) > DAY,
    }


@app.post("/api/updates/check")
def check_for_update(quiet: Annotated[bool, Body(embed=True)]) -> None:
    """`quiet` is Settings looking by itself: it says nothing when GitHub can't be reached."""
    update_state.clear()
    update_state["checked"] = time.time()
    try:
        update_state["latest"] = update.latest_release()
    except OSError:  # offline, GitHub is down, or no release yet
        update_state["error"] = not quiet
    changed("updates")


@app.post("/api/updates/install")
def install_update() -> None:
    """Update to the release the last check found. The updater restarts okaeri, and the page then loads itself again."""
    if updates()["newer"]:
        update_state["updating"] = True
        update.start()
        changed("updates")


@app.get("/version", response_class=PlainTextResponse)
def version() -> str:
    """A page of v0.3.0 or before asks this while it updates, to know when okaeri is back."""
    return update.current()
