#!/usr/bin/env python3
"""Read-only HTTP checks for an isolated or running Atlas image."""

from html.parser import HTMLParser
import json
import sys
from urllib.error import HTTPError
from urllib.parse import urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener

ORIGIN = "https://atlasmarket.uz"
MAX_BYTES = 16 * 1024 * 1024
REQUIRED_CONTROLS = {
    "catalog-sort", "catalog-sort-chevron", "catalog-facets-button",
    "catalog-sidebar-head", "catalog-results-summary",
}


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


class Page(HTMLParser):
    def __init__(self, body):
        super().__init__()
        self.classes = set()
        self.styles = set()
        self.product_ids = set()
        self.canonical = None
        self.selected = set()
        self.feed(body)

    def handle_starttag(self, tag, attrs):
        attributes = dict(attrs)
        self.classes.update((attributes.get("class") or "").split())
        href = attributes.get("href") or ""
        if tag == "link" and attributes.get("rel") == "canonical":
            self.canonical = href
        if tag == "link" and href.startswith("/_next/static/") and href.endswith(".css"):
            self.styles.add(href)
        if tag == "option" and "selected" in attributes:
            self.selected.add(attributes.get("value"))
        if tag == "a" and href.startswith("/catalog/p/"):
            self.product_ids.add(urlsplit(href).path.removeprefix("/catalog/p/"))


def require(condition, message):
    if not condition:
        raise ValueError(message)


def verify(base):
    target = urlsplit(base)
    is_local = target.scheme == "http" and target.hostname == "127.0.0.1" and target.port
    require(base == ORIGIN or is_local, "unexpected Atlas smoke target")
    headers = {"Accept-Encoding": "identity", "Cache-Control": "no-cache"}
    if is_local:
        headers.update({"Host": "atlasmarket.uz", "X-Forwarded-Proto": "https"})
    opener = build_opener(NoRedirect())

    def get(path, status=200):
        try:
            response = opener.open(Request(base + path, headers=headers), timeout=12)
        except HTTPError as error:
            response = error
        with response:
            require(response.status == status, f"{path}: expected HTTP {status}, got {response.status}")
            body = response.read(MAX_BYTES + 1)
            require(len(body) <= MAX_BYTES, f"{path}: response exceeded smoke size limit")
            return body

    get("/")
    get("/api/account", 401)
    catalog = Page(get("/catalog?lang=ru").decode("utf-8"))
    require(catalog.canonical == ORIGIN + "/catalog?lang=ru", "unexpected catalog canonical URL")
    require(REQUIRED_CONTROLS <= catalog.classes, "catalog filter or sort controls are missing")
    sorted_catalog = Page(get("/catalog?lang=ru&cat=shoes&sort=cheap").decode("utf-8"))
    require("cheap" in sorted_catalog.selected, "catalog did not restore the selected sort from the URL")

    required_styles = {b".catalog-sort-chevron", b".catalog-results-summary", b".pcard-deal"}
    for path in sorted(catalog.styles):
        css = get(path)
        required_styles = {selector for selector in required_styles if selector not in css}
        if not required_styles:
            break
    require(not required_styles, "catalog stylesheet is missing layout, sort or deal styles")

    feed = json.loads(get("/api/catalog"))
    require(isinstance(feed.get("products"), list) and isinstance(feed.get("collections"), list),
            "unexpected catalog API response")
    if feed["products"]:
        require(catalog.product_ids and {"pcard-title", "pcard-usd"} <= catalog.classes,
                "catalog API returned products but the page did not render product cards")
    deals = {item["id"] for item in feed["products"] if item.get("topDeal")}
    if deals & catalog.product_ids:
        require("pcard-deal" in catalog.classes, "a rendered top deal is missing its price badge")
    print(f"Atlas HTTP smoke passed at {base}. Catalog API published {len(feed['products'])} products.")


if __name__ == "__main__":
    try:
        verify(sys.argv[1].rstrip("/"))
    except (IndexError, OSError, ValueError, TypeError, KeyError, AttributeError) as error:
        sys.exit(f"Atlas HTTP smoke failed: {error}")
