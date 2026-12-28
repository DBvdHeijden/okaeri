"""User settings in settings.json: plain JSON, owned by the interface. docs/settings.md explains the keys."""

import json
import re
from threading import RLock

from app import ROOT
from app.sources import BY_ID, MEDIA

PATH = ROOT / "settings.json"
DEFAULTS = ROOT / "app" / "defaults.json"
MAX_TOPICS = 6  # besides All and History

lock = RLock()  # pages ask for several things at once: nobody may read a file that's half written


def load() -> dict:
    with lock:
        if not PATH.exists():
            reset()
        own = json.loads(PATH.read_text(encoding="utf-8"))
        if "tabs" in own or "sources" in own:
            PATH.with_name("settings.old.json").write_text(json.dumps(own, indent=2) + "\n", encoding="utf-8")
            save(own := upgrade(own))
    # settings.json overrides the defaults key by key, so new settings reach existing users.
    defaults = json.loads(DEFAULTS.read_text(encoding="utf-8"))
    return defaults | own | {"ranking": defaults["ranking"] | own.get("ranking", {})}


def save(settings: dict) -> None:
    with lock:
        PATH.write_text(json.dumps(settings, indent=2) + "\n", encoding="utf-8")


def change(**changes) -> None:
    save(load() | changes)


def reset() -> None:
    """As a new install has them: the defaults, with the welcome popup still to come. (The defaults themselves say
    it's done, for a settings.json from before there was one.)"""
    save(json.loads(DEFAULTS.read_text(encoding="utf-8")) | {"guide": "welcome"})


def starters() -> list[str]:
    """The sources a new install follows, until its first topics."""
    return json.loads(DEFAULTS.read_text(encoding="utf-8"))["following"]


def following() -> list[str]:
    return load()["following"]


def upgrade(old: dict) -> dict:
    """Settings from v0.3.0 and before, when topics were tabs: a name with filters, and no words of its own."""
    follows = old.get("sources", {}).get("enabled", starters())
    tabs = old.get("tabs", [])
    builtin = {tab["builtin"]: tab for tab in tabs if "builtin" in tab}
    topics = [_topic(tab, follows) for tab in tabs if "builtin" not in tab]
    if old.get("guide") == "picking":  # the popup was answered, and the model hadn't made its tabs yet
        topics = [_topic({"name": name, "unmatched": True}, follows) for name in old["about"]]
    kept = {key: old[key] for key in ("name", "links", "languages", "ranking") if key in old}
    return kept | {
        "following": follows,
        "topics": [
            _builtin("all", "All", builtin.get("all", {})),
            *topics[:MAX_TOPICS],
            _builtin("history", "History", builtin.get("history", {}) | {"sort": "latest"}),
        ],
        "guide": "welcome" if old.get("guide") == "welcome" else "done",
    }


def _builtin(id: str, name: str, tab: dict) -> dict:
    return _shown(tab) | {"id": id, "name": name, "about": [], "builtin": id, "sources": []}


def _topic(tab: dict, follows: list[str]) -> dict:
    # The oldest ones kept media and fields together, as tags.
    media = tab.get("media") or [t for t in tab.get("tags", []) if t in MEDIA]
    fields = tab.get("topics") or [t for t in tab.get("tags", []) if t not in MEDIA]
    picked = tab.get("sources", [])

    def covers(id: str) -> bool:
        source = BY_ID.get(id)
        return bool(
            source
            and (not media or source.medium in media)
            and (not fields or set(fields) & set(source.tags))
            and (not picked or id in picked)
        )

    name = tab["name"]
    return _shown(tab) | {
        "id": re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")
        or name,  # as it was in the address: /?tab=black-holes
        "name": name,
        "about": [name],
        "builtin": None,
        "sources": [] if tab.get("unmatched") else [id for id in follows if covers(id)],
    }


def _shown(tab: dict) -> dict:
    return {"hidden": tab.get("hidden", False), "sort": "latest" if tab.get("sort") == "latest" else "recommended"}
