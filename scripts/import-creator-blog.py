"""Import the authorized Chinese DramaCanvas blog into the guide pages."""

import concurrent.futures
import json
import re
from pathlib import Path
from urllib.parse import urljoin, urlsplit
from urllib.request import Request, urlopen

from bs4 import BeautifulSoup


ORIGIN = "https://dramacanva.com"
DESTINATION = Path(__file__).resolve().parents[1] / "web/src/pages/guide/reference-blog"
CATEGORIES = ("产品教程", "工具对比", "行业与模型", "官方动态")
SLUG = re.compile(r"^/zh/blog/([a-z0-9-]+)$")
SAFE_IDS = re.compile(r"^[a-zA-Z0-9_-]+$")
TAGS = set(
    "a aside b blockquote br caption code dd details div dl dt em figcaption figure h2 h3 h4 hr img kbd li ol p pre "
    "s samp section small source span strong sub summary sup table tbody td th thead tr u ul video".split()
)


def read(path):
    request = Request(urljoin(ORIGIN, path), headers={"User-Agent": "Yingxue authorized guide importer"})
    with urlopen(request, timeout=30) as response:
        return BeautifulSoup(response.read(), "html.parser")


def media_url(value):
    url = urljoin(ORIGIN, value)
    return url if urlsplit(url).scheme == "https" else ""


def article_link(value, path, known_articles):
    if value.startswith("#"):
        return value
    url = urljoin(ORIGIN + path, value)
    parsed = urlsplit(url)
    if parsed.scheme not in ("https", "http", "mailto"):
        return ""
    if parsed.hostname == "dramacanva.com":
        match = SLUG.fullmatch(parsed.path)
        if match and match[1] in known_articles:
            return "/blog/" + match[1] + ("#" + parsed.fragment if parsed.fragment else "")
    return url


def import_article(card, known_articles):
    path = "/zh/blog/" + card["slug"]
    page = read(path)
    article = page.select_one("main article")
    if article is None:
        raise ValueError(f"Missing article body: {path}")
    author = article.select_one("header a[href]")
    card["author"] = author.get_text(" ", strip=True) if author else "DramaCanvas"
    for node in article.select("nav, header, footer, .isa-blog-article-cover, script, style, iframe, form, button, svg, template"):
        node.decompose()

    headings = []
    for part in article.select("[id]"):
        heading = part.find(["h2", "h3"], recursive=False)
        if heading is not None and SAFE_IDS.fullmatch(part["id"]):
            headings.append({"id": part["id"], "title": heading.get_text(" ", strip=True)})

    for node in article.find_all(True):
        if node.name not in TAGS:
            node.unwrap()
            continue
        original = node.attrs
        node.attrs = {}
        if SAFE_IDS.fullmatch(original.get("id", "")):
            node["id"] = original["id"]
        if node.name == "a":
            target = article_link(original.get("href", ""), path, known_articles) if original.get("href") else ""
            if target:
                node["href"] = target
                if not target.startswith(("/", "#")):
                    node["rel"] = "noopener noreferrer"
            else:
                node.unwrap()
        if node.name in ("img", "video", "source"):
            source = media_url(original.get("src", "")) if original.get("src") else ""
            if source:
                node["src"] = source
            if node.name == "img":
                node["alt"] = original.get("alt", "")
                node["loading"] = "lazy"
                node["referrerpolicy"] = "no-referrer"
            if node.name == "video":
                node["controls"] = ""
                node["preload"] = "none"
                node["playsinline"] = ""
        if node.name in ("th", "td"):
            for key in ("rowspan", "colspan"):
                if str(original.get(key, "")).isdigit():
                    node[key] = original[key]
    if len(article.get_text(strip=True)) < 250:
        raise ValueError(f"Incomplete article body: {path}")
    return card, {"headings": headings, "html": article.decode_contents()}


def write_json(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def main():
    index = read("/zh/blog")
    main_tag = index.select_one("main")
    summary = index.select_one('meta[name="description"]')
    cards = {}
    for link in main_tag.select("a[href]"):
        match = SLUG.fullmatch(link["href"])
        headline = link.find(["h2", "h3"])
        if match is None or headline is None or match[1] in cards:
            continue
        category = next((part for part in link.stripped_strings if part in CATEGORIES), "")
        img = link.find("img")
        date = link.find("time")
        excerpt = link.find("p")
        cards[match[1]] = {
            "slug": match[1],
            "title": headline.get_text(" ", strip=True),
            "category": category,
            "cover": media_url(img["src"]) if img and img.get("src") else "",
            "date": date.get("datetime", "") if date else "",
            "excerpt": excerpt.get_text(" ", strip=True) if excerpt else "",
        }
    if len(cards) < 2 or any(not row["category"] or not row["cover"] for row in cards.values()):
        raise ValueError("Incomplete reference blog index")
    with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
        results = list(pool.map(lambda card: import_article(card, cards), cards.values()))
    (DESTINATION / "articles").mkdir(parents=True, exist_ok=True)
    write_json(DESTINATION / "index.json", {
        "title": main_tag.h1.get_text(" ", strip=True),
        "excerpt": summary["content"] if summary else "",
        "categories": CATEGORIES,
        "articles": [card for card, _ in results],
    })
    for card, body in results:
        write_json(DESTINATION / "articles" / (card["slug"] + ".json"), body)
    print(f"Imported {len(results)} articles into {DESTINATION}")


if __name__ == "__main__":
    main()
