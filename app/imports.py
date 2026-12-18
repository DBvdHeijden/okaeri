"""Feeds you add yourself: one URL, or the feeds in an OPML or glance.yml file."""

import hashlib
import xml.etree.ElementTree as ET
from urllib.parse import urlsplit

import yaml


def source_from_url(url: str, name: str = "", tag: str = "") -> dict:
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


def opml_feeds(content: str) -> list[tuple[str, str]]:
    outlines = ET.fromstring(content).iter("outline")
    return [(o.get("xmlUrl"), o.get("title") or o.get("text") or "") for o in outlines if o.get("xmlUrl")]


def glance_feeds(node) -> list[tuple[str, str]]:
    # Glance nests feeds in rss widgets (pages > columns > widgets > feeds), so look for them anywhere.
    if isinstance(node, list):
        return [feed for item in node for feed in glance_feeds(item)]
    if not isinstance(node, dict):
        return []
    own = [(f["url"], f.get("title", "")) for f in node.get("feeds", []) if isinstance(f, dict) and f.get("url")]
    return own + [feed for value in node.values() for feed in glance_feeds(value)]


def feeds_in(filename: str, content: str) -> list[tuple[str, str]]:
    """(url, title) of every feed in the file."""
    if filename.endswith((".yml", ".yaml")):
        return glance_feeds(yaml.safe_load(content))
    return opml_feeds(content)
