import asyncio
import json
import logging
import os
import time
from contextlib import asynccontextmanager
from datetime import UTC, datetime
from pathlib import Path
from typing import Annotated, Literal
from urllib.parse import urlsplit

import httpx
from fastapi import FastAPI, File, Form, HTTPException, Query, Request, UploadFile
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse, PlainTextResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles
from fastapi.templating import Jinja2Templates

from app import settings, topics, update
from app.embed import (
    about_document,
    load_catalog_vectors,
    model_downloaded,
    pending,
    stored_vectors,
    text_key,
)
from app.fetch import Refresher
from app.imports import feeds_in, find_feed, source_from_url
from app.models import Article, Event, Source
from app.rank import rank, switched_on
from app.sources import (
    BY_ID,
    CUSTOM_PROBLEMS,
    LANGUAGES,
    MEDIA,
    SOURCES,
    TOPICS,
    add_custom_source,
    in_tab,
    medium_of,
    remove_custom_source,
    speaks,
    tab_covers,
)
from app.store import store
from app.topics import (
    follow_interests,
    make_about_map,
    place,
    readable,
    related,
    sources_about,
    spoken_sources,
    vector_for,
)

log = logging.getLogger("okaeri")

HERE = Path(__file__).parent
PAGE_SIZE = 100  # app.js splits these into viewport-sized pages
HISTORY_SIZE = 100
HISTORY_VIEWS = {"opened": "Opened", "liked": "Liked", "hidden": "Hidden"}


@asynccontextmanager
async def lifespan(app: FastAPI):
    task = None
    app.state.refresher = None
    load_catalog_vectors(store())
    if os.environ.get("OKAERI_FETCH", "1") != "0":
        app.state.refresher = Refresher(store(), BY_ID)
        task = asyncio.create_task(app.state.refresher.run())
    yield
    topics.live.stop()
    if task:
        task.cancel()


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
    for unit, size in (("w", 604800), ("d", 86400), ("h", 3600), ("m", 60)):
        if seconds >= size:
            return f"{int(seconds // size)}{unit}"
    return "now"


def count(n: int, word: str) -> str:
    return f"{n:,} {word}" + ("" if n == 1 else "s")


templates.env.filters["ago"] = ago
templates.env.filters["count"] = count
templates.env.globals["medium_of"] = medium_of
templates.env.globals["media"] = MEDIA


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
    return {"tabs": settings.all_tabs()}


templates.env.globals["tab_covers"] = tab_covers
templates.env.globals["custom_problems"] = CUSTOM_PROBLEMS


@app.get("/settings", response_class=HTMLResponse)
def settings_page(request: Request, tab: str = "", add: bool = False):
    """Settings is a panel over the homepage: the feed you came from (`tab`) is drawn behind it, dimmed.
    `add` opens the popup that adds topics."""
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
            "room_for_topics": (room := settings.MAX_TABS - sum(not t["builtin"] for t in context["tabs"])),
            "adding": add and room > 0,
            # The ones you follow first, each lot by name.
            "sources": sorted(spoken_sources(), key=lambda s: (s.id not in enabled, s.name.lower())),
            "selected": enabled,
            "topics": sorted(TOPICS),
            "languages": LANGUAGES,
            "spoken": settings.languages(),
            "progress": background_work(request),
            "name": settings.name(),
            "version": update.current(),
            "can_update": update.managed(),
            "update": update_state,
            "newer": newer_version(),
            "update_due": update_due(),
        },
    )


# The last look for a newer version: "checked" (when), "latest" (its tag) or "error", then "updating".
update_state: dict = {}
DAY = 24 * 60 * 60


def newer_version() -> str | None:
    """The release to update to, when the last look found one."""
    latest = update_state.get("latest")
    return latest if update.managed() and latest and latest != update.current() else None


def update_due() -> bool:
    """Settings looks for a newer version by itself when it opens (app.js), once a day at most."""
    return update.managed() and "updating" not in update_state and time.time() - update_state.get("checked", 0) > DAY


@app.post("/update/check")
def check_for_update(quiet: Annotated[bool, Form()] = False):
    """`quiet` is Settings looking by itself: it says nothing when GitHub can't be reached."""
    update_state.clear()
    update_state["checked"] = time.time()
    try:
        update_state["latest"] = update.latest_release()
    except OSError:  # offline, GitHub is down, or no release yet
        update_state["error"] = not quiet
    return RedirectResponse("/settings#general", status_code=303)


@app.post("/update")
def start_update():
    """Update to the release the last check found. The updater restarts okaeri; the page waits for it (app.js)."""
    if newer_version():
        update_state["updating"] = True
        update.start()
    return RedirectResponse("/settings#general", status_code=303)


@app.get("/version", response_class=PlainTextResponse)
def version() -> str:
    return update.current()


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


@app.post("/topics")
async def add_topics(
    request: Request,
    about: Annotated[list[str] | None, Form()] = None,
    drop: Annotated[list[str] | None, Form()] = None,  # the sources you clicked away on the map
    media: Annotated[list[str] | None, Form()] = None,  # the kinds of source left ticked; none means all
):
    """Topics added in Settings, as in the welcome popup: each a tab of the sources about it, which you then
    follow. Without JS they come in one field, separated by commas. Without the model (still downloading on a
    new install) a tab comes without sources, and says so."""
    for text in dict.fromkeys(part.strip()[:100] for a in about or [] for part in a.split(",")):
        tabs = settings.all_tabs()
        room = sum(not t["builtin"] for t in tabs) < settings.MAX_TABS
        if text and room and settings.slug(text) not in {t["slug"] for t in tabs}:
            found = sources_about(await vector_for(about_document(text)), media or ()) if model_downloaded() else []
            settings.add_topic(text, [i for i in found if i not in (drop or [])])
    wake_refresher(request)
    return RedirectResponse("/settings#topics", status_code=303)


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


def waiting() -> JSONResponse:
    # The model is still downloading, or the catalog changed and is being embedded: the page asks again.
    return JSONResponse({"waiting": True}, status_code=503)


@app.get("/welcome/map")
async def welcome_map():
    if not model_downloaded() or not (m := await make_about_map()):
        return waiting()
    return {"sources": [m["sources"][i] for i in readable()]}


@app.post("/welcome/place")
async def welcome_place(text: Annotated[str, Form()], media: Annotated[list[str] | None, Form()] = None):
    """Where one of your interests goes on the map, and the sources about it (of these media, if any are given)
    with how close each is."""
    if not model_downloaded() or not (m := await make_about_map()):
        return waiting()
    vector = await vector_for(about_document(text.strip()[:100]))
    ((x, y),) = place(vector[None], m["topic_vectors"], m["ring"]).tolist()
    indexes = readable(media or ())
    candidates = [SOURCES[i] for i in indexes]
    closeness = m["source_vectors"][indexes] @ vector
    return {
        "x": x,
        "y": y,
        "sources": [{"id": candidates[i].id, "closeness": float(closeness[i])} for i in related(closeness, candidates)],
    }


@app.post("/welcome")
async def welcome(
    request: Request,
    about: Annotated[list[str] | None, Form()] = None,
    drop: Annotated[list[str] | None, Form()] = None,  # the sources you clicked away on the map
    media: Annotated[list[str] | None, Form()] = None,  # the kinds of source left ticked; none means all
    skip: Annotated[str, Form()] = "",
):
    """The welcome popup's answer. Without JS the interests come in one field, separated by commas. Skipped or
    left empty, the starter sources stay; either way the guide takes over."""
    if not skip:
        settings.set_about([part for a in about or [] for part in a.split(",")], drop or [], media or [])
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


@app.post("/sources/find")
def find_source(url: Annotated[str, Form()]):
    """The feed behind an address you typed (a site or its feed), with a name to start from."""
    try:
        feed_url, title = find_feed(url.strip())
    except (httpx.HTTPError, ValueError):
        return JSONResponse({"error": "Couldn't find a feed there. Try the address of the feed itself."}, 400)
    known = next((s for s in SOURCES if s.url == feed_url), None)
    return {"url": feed_url, "name": known.name if known else title, "known": bool(known)}


@app.post("/sources/add-url")
def add_custom_url(
    url: Annotated[str, Form()],
    name: Annotated[str, Form()] = "",
    medium: Annotated[str, Form()] = "blog",
    tag: Annotated[str, Form()] = "",
):
    url = url.strip()
    if not url:
        return JSONResponse({"error": "URL cannot be empty"}, status_code=400)
    # A feed we already have keeps its own fields; the page tells you which, since your field won't apply.
    known = any(s.url == url for s in SOURCES)
    source_dict = source_from_url(url, name.strip()[:60], tag, medium if medium in MEDIA else "blog")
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


@app.post("/sources/remove/{id}")
def remove_source(id: str):
    """Remove a feed you added yourself; its stories go from the feed with it."""
    remove_custom_source(id)
    settings.forget_source(id)
    return RedirectResponse("/settings#sources", status_code=303)


@app.post("/sources/import-file")
async def import_sources_file(file: Annotated[UploadFile, File()]):
    content = (await file.read()).decode("utf-8", errors="ignore")
    filename = file.filename.lower()
    if not (filename.endswith((".opml", ".yml", ".yaml")) or "<opml" in content):
        return JSONResponse({"error": "Unsupported file format. Provide OPML or glance.yml"}, status_code=400)
    # Anything could be in an uploaded file; the message is something you can send us.
    try:
        feeds = feeds_in(filename, content)
    except Exception as e:
        return JSONResponse({"error": f"Failed to parse {file.filename}: {e}"}, status_code=400)

    imported = [add_custom_source(source_from_url(url, name=title)).id for url, title in feeds]
    settings.add_sources(imported)
    return JSONResponse({"status": "ok", "imported_count": len(imported), "source_ids": imported})


@app.post("/rate/{id}")
def rate(request: Request, id: str, rating: Annotated[Literal["up", "none"], Form()]):
    """Like a story ("up"), or take the like back ("none")."""
    key = find_article(id).key
    liked = key in switched_on(store().events(), "seed", "unseed")
    if liked != (rating == "up"):
        store().add_event("seed" if rating == "up" else "unseed", key)
    return back(request)
