"""Feeds you add yourself: one address, or the feeds in an OPML or glance.yml file."""

import hashlib
import re
import xml.etree.ElementTree as ET
from urllib.parse import urljoin, urlsplit

import feedparser
import httpx
import yaml

from app.fetch import USER_AGENT, clean_text

_LINK = re.compile(r"<link\b[^>]*>", re.I)
_FEED_TYPE = re.compile(r"""type=["']application/(rss|atom)\+xml""", re.I)
_HREF = re.compile(r"""href=["']([^"']+)""", re.I)


def linked_feed(html: str, base: str) -> str | None:
    """The feed a page says is its own: <link rel="alternate" type="application/rss+xml" href="...">."""
    for link in _LINK.findall(html):
        if _FEED_TYPE.search(link) and (href := _HREF.search(link)):
            return urljoin(base, href.group(1))
    return None


def find_feed(address: str) -> tuple[str, str]:
    """The feed at an address, or the one its page points to: its URL and its title.
    ValueError if neither is a feed; httpx.HTTPError if the address can't be fetched."""
    url = address if "://" in address else f"https://{address}"
    with httpx.Client(headers={"User-Agent": USER_AGENT}, timeout=10, follow_redirects=True) as client:
        for _ in range(2):  # the address, then the feed its page links to
            response = client.get(url)
            response.raise_for_status()
            feed = feedparser.parse(response.content)
            if feed.version:
                return str(response.url), clean_text(feed.feed.get("title", ""), 60)
            url = linked_feed(response.text, str(response.url))
            if not url:
                break
    raise ValueError("no feed found")


def source_from_url(url: str, name: str = "", tag: str = "", medium: str = "blog") -> dict:
    parsed = urlsplit(url)
    domain = parsed.netloc or parsed.path.split("/")[0]
    clean_domain = domain.lower().replace("www.", "")
    # The domain alone collides for two feeds on one site; a hash of the URL keeps ids stable and distinct.
    source_id = f"{clean_domain.replace('.', '-')}-{hashlib.sha1(url.encode()).hexdigest()[:6]}"
    return {
        "id": source_id,
        "name": name or clean_domain,
        "medium": medium,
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
