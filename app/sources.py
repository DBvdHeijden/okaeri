"""The curated source catalog and its tags, loaded from catalog/.

Each source has one medium: who writes it and how it's published, not what about. A research venue is a paper
(Nature's feed carries some news too: still paper), a person, lab or company writing on its own site is a blog
(newsletters too), a newsroom or magazine with editors is news, links ranked by a community are a forum.

arXiv entries use the API because the arXiv RSS feeds are empty on weekends.
Reddit refreshes slowly because it rate-limits (429) quickly.
"""

import json
import logging
from collections.abc import Iterable

from app import ROOT
from app.models import Article, Source

log = logging.getLogger("okaeri")

_VOCAB = json.loads((ROOT / "catalog" / "tags.json").read_text(encoding="utf-8"))
# label, description, max_age_days (how long a story stays on the homepage: news goes stale fast, blogs post
# rarely) and half_life_days (how fast Recommended lets it fade, see rank.freshness). In order: when a story comes
# from several media, the first is shown and the others are "also on".
MEDIA: dict[str, dict] = _VOCAB["media"]
# Grouped by family (Computing, Science, ...) in tags.json.
TOPIC_FAMILIES: dict[str, dict[str, str]] = _VOCAB["topics"]
TAG_DESCRIPTIONS: dict[str, str] = {t: d for family in TOPIC_FAMILIES.values() for t, d in family.items()}
TOPICS: frozenset[str] = frozenset(TAG_DESCRIPTIONS)
# A topic gets the icon (its name at lucide.dev) whose description is closest.
ICONS: dict[str, str] = json.loads((ROOT / "catalog" / "icons.json").read_text(encoding="utf-8"))
LANGUAGES: dict[str, str] = _VOCAB["languages"]  # code -> name


def known_tags(tags: Iterable[str], where: str) -> tuple[str, ...]:
    for tag in tags:
        if tag not in TOPICS:
            log.warning("%s: ignoring unknown tag %r", where, tag)
    return tuple(t for t in tags if t in TOPICS)


def _source(raw: dict) -> Source:
    tags = known_tags(raw["tags"], raw["id"])
    if raw["medium"] not in MEDIA:
        raise ValueError(f"source {raw['id']!r} has unknown medium {raw['medium']!r}")
    if raw["language"] not in LANGUAGES:
        raise ValueError(f"source {raw['id']!r} has unknown language {raw['language']!r}")
    return Source(**{**raw, "tags": tags, "sample": tuple(raw.get("sample", ()))})


# In data/, which an update leaves alone. They used to be in catalog/, which it replaces.
CUSTOM_SOURCES_PATH = ROOT / "data" / "custom_sources.json"
if (old := ROOT / "catalog" / "custom_sources.json").exists():
    CUSTOM_SOURCES_PATH.parent.mkdir(exist_ok=True)
    old.replace(CUSTOM_SOURCES_PATH)


def load_custom_sources_raw() -> list[dict]:
    if not CUSTOM_SOURCES_PATH.exists():
        return []
    return json.loads(CUSTOM_SOURCES_PATH.read_text(encoding="utf-8"))


def _custom_sources() -> list[Source]:
    # Your file can break (a hand edit, an older version): the log says so rather than the app not starting.
    # A broken catalog entry is ours, so that one still fails loudly.
    try:
        raws = load_custom_sources_raw()
    except json.JSONDecodeError as e:
        # Adding a source reads the file again and fails the same way, so it never overwrites the ones in there.
        log.warning("%s failed to load (%s), so your own sources are missing", CUSTOM_SOURCES_PATH, e)
        return []
    sources = []
    for raw in raws:
        try:
            sources.append(_source({**raw, "custom": True}))
        except (KeyError, TypeError, ValueError) as e:
            log.warning("your source %r failed to load (%s)", raw.get("name") or raw.get("id"), e)
    return sources


SOURCES: list[Source] = [
    _source(s) for s in json.loads((ROOT / "catalog" / "sources.json").read_text(encoding="utf-8"))
] + _custom_sources()

BY_ID: dict[str, Source] = {s.id: s for s in SOURCES}


def add_custom_source(source_data: dict) -> Source:
    global SOURCES, BY_ID
    if existing := next((s for s in SOURCES if s.url == source_data["url"]), None):
        return existing
    source_obj = _source({**source_data, "custom": True})
    custom_raw = load_custom_sources_raw()

    # Append if ID does not already exist
    if not any(s.get("id") == source_obj.id for s in custom_raw):
        custom_raw.append(source_data)
        CUSTOM_SOURCES_PATH.parent.mkdir(parents=True, exist_ok=True)
        CUSTOM_SOURCES_PATH.write_text(json.dumps(custom_raw, indent=2, ensure_ascii=False), encoding="utf-8")

    if source_obj.id not in BY_ID:
        SOURCES.append(source_obj)
        BY_ID[source_obj.id] = source_obj
    return source_obj


def remove_custom_source(id: str) -> None:
    """Take one of your own sources out of the catalog and your file. A source of ours stays."""
    if id not in BY_ID or not BY_ID[id].custom:
        return
    SOURCES.remove(BY_ID.pop(id))
    kept = [raw for raw in load_custom_sources_raw() if raw.get("id") != id]
    CUSTOM_SOURCES_PATH.write_text(json.dumps(kept, indent=2, ensure_ascii=False), encoding="utf-8")


def medium_of(article: Article) -> str:
    return BY_ID[article.source_id].medium


def speaks(source: Source, languages: Iterable[str]) -> bool:
    return source.language in languages
