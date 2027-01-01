"""What a linked page is about, for stories whose feed only has a title: most of Hacker News and Lobsters."""

import asyncio
import logging
import re
from collections import defaultdict
from datetime import UTC, datetime, timedelta
from html.parser import HTMLParser
from ipaddress import ip_address
from urllib.parse import urlsplit

import httpx

from app.fetch import CONCURRENCY, USER_AGENT, clean_text
from app.models import Article, Source
from app.store import Store

log = logging.getLogger("okaeri.pages")

MAX_BYTES = 1_000_000  # the description is at the top and the first paragraph soon after
PAGE_SECONDS = 20  # for a whole page: httpx only limits the wait for its next bytes
RETRY_AFTER = timedelta(hours=6)  # a page that gave nothing: the site, or your connection, may have been down
SHORTEST = 40  # less than this says no more than the title
SHORTEST_PARAGRAPH = 80  # skips dates, bylines and captions
LONGEST_PARAGRAPH = 10_000  # with more than enough room for its white space
DESCRIPTIONS = ("og:description", "description", "twitter:description")
ENDS_A_PARAGRAPH = {"p", "div", "article", "section"}  # </p> may be left out
AROUND_THE_TEXT = {"nav", "header", "footer", "aside", "form", "noscript"}
_GITHUB = re.compile(r"Contribute to \S+ development by creating an account on GitHub\.")


class Page(HTMLParser):
    """Collects a page's descriptions and its paragraphs."""

    def __init__(self):
        super().__init__()
        self.descriptions: dict[str, str] = {}
        self.paragraphs: list[str] = []
        self.around = 0  # how deep in parts that aren't the text
        self.in_paragraph = False

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag == "meta":
            meta = dict(attrs)
            name = (meta.get("property") or meta.get("name") or "").lower()
            self.descriptions.setdefault(name, meta.get("content") or "")
        elif tag in AROUND_THE_TEXT:
            self.around += 1
        elif tag == "p" and not self.around:
            self.in_paragraph = True
            self.paragraphs.append("")
        elif tag in ENDS_A_PARAGRAPH:
            self.in_paragraph = False

    def handle_endtag(self, tag: str) -> None:
        if tag in AROUND_THE_TEXT:
            self.around = max(0, self.around - 1)
        elif tag in ENDS_A_PARAGRAPH:
            self.in_paragraph = False

    def handle_data(self, data: str) -> None:
        if self.in_paragraph and len(self.paragraphs[-1]) < LONGEST_PARAGRAPH:
            self.paragraphs[-1] += data


def parsed(html: str) -> Page:
    page = Page()
    page.feed(html)
    return page


def describe(page: Page, title: str, home: Page) -> str:
    """The page's own description, or else its first real paragraph."""
    of_the_site = set(home.descriptions.values())  # many blogs give every post the same description
    for name in DESCRIPTIONS:
        raw = page.descriptions.get(name, "")
        text = clean_text(_GITHUB.sub("", raw), 600)
        if raw not in of_the_site and len(text) >= SHORTEST and text.lower() != title.lower():
            return text
    paragraphs = (clean_text(p, 600) for p in page.paragraphs)
    return next((p for p in paragraphs if len(p) >= SHORTEST_PARAGRAPH), "")


async def refuse_private(request: httpx.Request) -> None:
    """Anyone can post a link to a forum: it mustn't reach your router, or a server on this machine."""
    found = await asyncio.get_running_loop().getaddrinfo(request.url.host, None)
    if not all(ip_address(address[0]).is_global for *_, address in found):
        raise httpx.ConnectError(f"{request.url.host} is a private address")


async def read_page(client: httpx.AsyncClient, url: str) -> Page:
    """Empty when the page can't be read: any page can be down, refuse us or be broken."""
    try:
        async with asyncio.timeout(PAGE_SECONDS):
            html = await download(client, url)
        return await asyncio.to_thread(parsed, html)
    except Exception as exc:  # noqa: BLE001
        log.debug("couldn't read %s: %s", url, exc)
        return Page()


async def download(client: httpx.AsyncClient, url: str) -> str:
    async with client.stream("GET", url) as response:
        response.raise_for_status()
        if "html" not in response.headers.get("content-type", ""):  # a PDF, an image
            return ""
        body = b""
        async for chunk in response.aiter_bytes():
            body += chunk
            if len(body) >= MAX_BYTES:
                break
        return body.decode(response.charset_encoding or "utf-8", errors="replace")


def undescribed(store: Store, sources: dict[str, Source]) -> list[Article]:
    tried = store.pages_read(datetime.now(UTC) - RETRY_AFTER)
    # Without a link the story is the discussion itself, and the first paragraph would be someone's comment.
    return [a for a in store.articles(sources) if not a.summary and a.url != a.discussion_url and a.key not in tried]


async def describe_stories(store: Store, sources: dict[str, Source]) -> int:
    """Read the pages of stories without a summary, one at a time per site. Returns how many now have one."""
    by_host: dict[str, list[Article]] = defaultdict(list)
    for article in await asyncio.to_thread(undescribed, store, sources):
        by_host[urlsplit(article.url).netloc].append(article)
    limit = asyncio.Semaphore(CONCURRENCY)

    async def run_host(client: httpx.AsyncClient, host: str, queue: list[Article]) -> int:
        described = 0
        async with limit:
            home = await read_page(client, f"https://{host}/")
        for article in queue:
            await asyncio.sleep(0.5)
            async with limit:
                page = await read_page(client, article.url)
            is_home = urlsplit(article.url).path in ("", "/")
            summary = describe(page, article.title, Page() if is_home else home)
            await asyncio.to_thread(store.save_page, article.key, summary)
            described += bool(summary)
        return described

    async with httpx.AsyncClient(
        headers={"User-Agent": USER_AGENT, "Accept": "text/html"},
        timeout=10,
        follow_redirects=True,
        event_hooks={"request": [refuse_private]},
    ) as client:
        return sum(await asyncio.gather(*(run_host(client, h, q) for h, q in by_host.items())))
