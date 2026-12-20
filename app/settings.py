"""User settings in settings.json: plain JSON, owned by the Settings page and the welcome popup."""

import json
import logging
import re

from app import ROOT
from app.sources import BY_ID, MEDIA, TOPICS, known_media, known_sources, known_tags, tab_covers

log = logging.getLogger("okaeri")

PATH = ROOT / "settings.json"
DEFAULTS = ROOT / "app" / "defaults.json"
MAX_TABS = 6  # custom tabs, besides All and History
MAX_INTERESTS = MAX_TABS  # what you'd like to read about, in the welcome popup: each becomes a tab
# History is chronological by design; every other tab sorts by "latest" or "recommended".
ALL_TAB = {
    "name": "All",
    "slug": "all",
    "media": (),
    "topics": (),
    "sources": (),
    "history": False,
    "builtin": True,
    "sort": "recommended",
}
HISTORY_TAB = {
    "name": "History",
    "slug": "history",
    "media": (),
    "topics": (),
    "sources": (),
    "history": True,
    "builtin": True,
    "sort": "latest",
}


def load() -> dict:
    if not PATH.exists():
        reset()
    # settings.json overrides the defaults key by key, so new settings reach existing users.
    defaults, own = (
        json.loads(DEFAULTS.read_text(encoding="utf-8")),
        upgrade(json.loads(PATH.read_text(encoding="utf-8"))),
    )
    return defaults | own | {"ranking": defaults["ranking"] | own.get("ranking", {})}


def upgrade(settings: dict) -> dict:
    """Older settings kept the medium among the tags ("formats"); the next save writes the new shape."""
    interests = settings.get("interests", {})
    if "formats" in interests:
        settings["interests"] = {"media": interests["formats"], "topics": interests.get("topics", [])}
    for tab in settings.get("tabs", []):
        if "tags" in tab:
            tags = tab.pop("tags")
            tab["media"], tab["topics"] = [t for t in tags if t in MEDIA], [t for t in tags if t not in MEDIA]
    return settings


def reset() -> None:
    """As a new install has them: the defaults, with the welcome popup still to come. (The defaults themselves say
    the guide is done, for a settings.json from before there was one.)"""
    save(json.loads(DEFAULTS.read_text(encoding="utf-8")) | {"guide": "welcome"})


def guide() -> str:
    """How far setting up is: "welcome" (the popup shows), "picking" (your interests are in, their sources still to
    be picked), "open" (the homepage's checklist shows) or "done"."""
    return load()["guide"]


def set_guide(state: str) -> None:
    save(load() | {"guide": state})


def guide_seen() -> list[str]:
    """The Settings sections the guide pointed you to and you opened."""
    return load()["guide_seen"]


def see_guide_step(step: str) -> None:
    settings = load()
    settings["guide_seen"] = list(dict.fromkeys([*settings["guide_seen"], step]))
    save(settings)


def save(settings: dict) -> None:
    PATH.write_text(json.dumps(settings, indent=2) + "\n", encoding="utf-8")


def enabled_sources() -> list[str]:
    return load()["sources"]["enabled"]


def slug(name: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")


def all_tabs() -> list[dict]:
    """Every tab in order, hidden ones included: All, the custom tabs, History."""
    stored = load()["tabs"]
    builtin = {t["builtin"]: t for t in stored if "builtin" in t}
    custom = [t for t in stored if "builtin" not in t]
    if len(custom) > MAX_TABS:
        log.warning("showing the first %d tabs; ignoring %s", MAX_TABS, [t["name"] for t in custom[MAX_TABS:]])
    custom = [
        {
            "name": t["name"],
            "slug": slug(t["name"]),
            "media": known_media(t.get("media", []), f"tab {t['name']!r}"),
            "topics": known_tags(t.get("topics", []), f"tab {t['name']!r}"),
            "sources": known_sources(t.get("sources", []), f"tab {t['name']!r}"),
            "history": False,
            "builtin": False,
            "hidden": t.get("hidden", False),
            "sort": sort_of(t),
            "unmatched": t.get("unmatched", False),
        }
        for t in custom[:MAX_TABS]
    ]
    all_tab, history_tab = builtin.get("all", {}), builtin.get("history", {})
    return [
        {**ALL_TAB, "hidden": all_tab.get("hidden", False), "sort": sort_of(all_tab)},
        *custom,
        {**HISTORY_TAB, "hidden": history_tab.get("hidden", False)},
    ]


def sort_of(tab: dict) -> str:
    return "latest" if tab.get("sort") == "latest" else "recommended"


def tabs() -> list[dict]:
    """The visible tabs. Nothing picked means everything; the history tab lists opened links."""
    return [t for t in all_tabs() if not t["hidden"]] or [ALL_TAB]


def name() -> str:
    return load()["name"]


def set_name(name: str) -> None:
    settings = load()
    settings["name"] = name.strip()[:40]
    save(settings)


def links() -> str:
    """Where a story opens: "new" (a browser tab of its own) or "same" (in place of okaeri)."""
    return load()["links"]


def set_links(links: str) -> None:
    settings = load()
    settings["links"] = links
    save(settings)


def about() -> list[str]:
    """What you'd like to read about, one interest each, in your own words (the welcome popup). They pick your
    tabs and first sources."""
    return load()["about"]


def set_about(about: list[str], dropped: list[str], media: list[str] = ()) -> None:
    settings = load()
    settings["about"] = list(dict.fromkeys(a.strip()[:100] for a in about if a.strip()))[:MAX_INTERESTS]
    settings["about_dropped"] = dropped
    settings["about_media"] = [m for m in media if m in MEDIA]
    save(settings)


def add_topic(name: str, sources: list[str]) -> None:
    """One more interest, from Settings: a tab of its sources, which are followed too. With none, the tab is
    unmatched (see set_tabs)."""
    settings = load()
    settings["about"] = [*settings["about"], name]
    settings["sources"]["enabled"] = list(dict.fromkeys(settings["sources"]["enabled"] + sources))
    settings["tabs"].append({"name": name, "sources": sources, "unmatched": not sources})
    save(settings)


def about_media() -> list[str]:
    """The kinds of source your interests look among (the popup's Papers, Blogs, ...); empty for all of them."""
    return load()["about_media"]


def about_dropped() -> list[str]:
    """The sources your interests brought up that you left out on the popup's map."""
    return load()["about_dropped"]


def languages() -> list[str]:
    return load()["languages"]


def set_languages(languages: list[str]) -> None:
    settings = load()
    settings["languages"] = languages
    save(settings)


def weights() -> dict[str, float]:
    return load()["ranking"]


def set_weights(weights: dict[str, float]) -> None:
    settings = load()
    # Tenths: the dials glide freely, but a weight is one of 0, 0.1, ... 1.
    settings["ranking"] = {k: round(min(max(weights[k], 0.0), 1.0), 1) for k in settings["ranking"]}
    save(settings)


def set_enabled_sources(source_ids: list[str]) -> None:
    settings = load()
    settings["sources"]["enabled"] = source_ids
    save(settings)


def added_sources() -> list[str]:
    """Sources you added by URL or import, including ones the catalog already had."""
    return load()["added_sources"]


def add_sources(source_ids: list[str]) -> None:
    settings = load()
    settings["added_sources"] = list(dict.fromkeys(settings["added_sources"] + source_ids))
    settings["sources"]["enabled"] = list(dict.fromkeys(settings["sources"]["enabled"] + source_ids))
    save(settings)


def forget_source(source_id: str) -> None:
    """A source that's gone: no longer followed, added, or in a topic."""
    settings = load()
    settings["added_sources"] = [i for i in settings["added_sources"] if i != source_id]
    settings["sources"]["enabled"] = [i for i in settings["sources"]["enabled"] if i != source_id]
    for tab in settings["tabs"]:
        if "sources" in tab:
            tab["sources"] = [i for i in tab["sources"] if i != source_id]
    save(settings)


def set_sort(tab_slug: str, sort: str) -> bool:
    """Set one tab's sort, from the switch on the homepage. False if there's no such tab."""
    settings = load()
    for tab in settings["tabs"]:
        if tab.get("builtin", slug(tab.get("name", ""))) == tab_slug and tab_slug != "history":
            tab["sort"] = sort
            save(settings)
            return True
    return False


def set_tabs(rows: list[dict]) -> None:
    """Rows from the tab editor (or your interests): custom tabs need a unique name; All and History can only be
    hidden. A tab with no sources (an interest none covers, or one you emptied) is "unmatched" and shows nothing."""
    builtin = {row["builtin"]: row for row in rows if row.get("builtin") in ("all", "history")}
    taken, custom = {"all", "history"}, []
    for row in rows:
        name = str(row.get("name") or "").strip()
        if row.get("builtin") or not slug(name) or slug(name) in taken:
            continue
        taken.add(slug(name))
        media = [m for m in row.get("media", []) if m in MEDIA]
        topics = [t for t in row.get("topics", []) if t in TOPICS]
        # Picked sources the media and topics no longer leave over would narrow invisibly: drop them.
        sources = [
            s for s in row.get("sources", []) if s in BY_ID and tab_covers(BY_ID[s], {"media": media, "topics": topics})
        ]
        custom.append(
            {
                "name": name,
                "media": media,
                "topics": topics,
                "sources": sources,
                "hidden": bool(row.get("hidden")),
                "sort": sort_of(row),
                "unmatched": not (media or topics or sources),
            }
        )
    settings = load()
    if settings["guide"] != "picking":  # while picking, the interests' tabs are still to come
        settings["about"] = [a for a in settings["about"] if slug(a) in taken]  # an interest goes with its tab
    settings["tabs"] = [
        {
            "builtin": "all",
            "hidden": bool(builtin.get("all", {}).get("hidden")),
            "sort": sort_of(builtin.get("all", {})),
        },
        *custom[:MAX_TABS],
        {"builtin": "history", "hidden": bool(builtin.get("history", {}).get("hidden"))},
    ]
    save(settings)
