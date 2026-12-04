"""Import the authorized Chinese DramaCanvas blog into the guide pages."""

import argparse
import concurrent.futures
import hashlib
import json
import re
import subprocess
from pathlib import Path
from urllib.parse import urljoin, urlsplit
from urllib.request import Request, urlopen

from bs4 import BeautifulSoup


ORIGIN = "https://dramacanva.com"
WEB = Path(__file__).resolve().parents[1] / "web"
DESTINATION = WEB / "src/pages/guide/reference-blog"
MEDIA_PREFIX = "creator-guides/v1/"
PUBLIC_MEDIA = "https://img.tianyayingxue.cn/"
MEDIA_TYPES = {"jpg": "image/jpeg", "png": "image/png", "webp": "image/webp", "gif": "image/gif", "mp4": "video/mp4", "webm": "video/webm"}
CATEGORIES = ("产品教程", "工具对比", "行业与模型", "官方动态")
SLUG = re.compile(r"^/(?:zh/)?blog/([a-z0-9-]+)$")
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
    parsed = urlsplit(url)
    if (parsed.scheme != "https" or parsed.netloc != "dramacanva.com" or parsed.query or parsed.fragment
            or not parsed.path.startswith("/blog-media/")
            or Path(parsed.path).suffix.lower().lstrip(".") not in MEDIA_TYPES):
        raise ValueError(f"Unexpected guide media: {url}")
    return url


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
        route = {"": "/", "/": "/", "/zh": "/", "/mcp": "/mcp", "/zh/mcp": "/mcp"}.get(parsed.path)
        if route is not None and not parsed.query and not parsed.fragment:
            return route
    return url


def import_article(card, known_articles):
    path = "/zh/blog/" + card["slug"]
    page = read(path)
    article = page.select_one("main article")
    if article is None:
        raise ValueError(f"Missing article body: {path}")
    author = article.select_one("header a[href]")
    card["author"] = author.get_text(" ", strip=True) if author else "DramaCanvas"
    for button in article.select("button.isa-blog-figure-button"):
        image = button.find("img", src=True)
        if image is not None:
            button.name = "a"
            button.attrs = {"href": image["src"], "data-guide-figure": ""}
    for node in article.select("nav, header, footer, .isa-blog-article-cover, script, style, iframe, form, button, svg, template"):
        node.decompose()
    for node in article.select("picture > source"):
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
            figure_link = "data-guide-figure" in original
            target = media_url(original["href"]) if figure_link else article_link(original["href"], path, known_articles) if original.get("href") else ""
            if target:
                node["href"] = target
                if figure_link:
                    node["data-guide-figure"] = ""
                    node["target"] = "_blank"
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
                node["decoding"] = "async"
                node["referrerpolicy"] = "no-referrer"
                for dimension in ("width", "height"):
                    if str(original.get(dimension, "")).isdigit():
                        node[dimension] = original[dimension]
            if node.name == "video":
                node["controls"] = ""
                node["preload"] = "none"
                node["playsinline"] = ""
                if original.get("poster"):
                    node["poster"] = media_url(original["poster"])
        if node.name in ("th", "td"):
            for key in ("rowspan", "colspan"):
                if str(original.get(key, "")).isdigit():
                    node[key] = original[key]
    if len(article.get_text(strip=True)) < 250:
        raise ValueError(f"Incomplete article body: {path}")
    return card, {"headings": headings, "html": article.decode_contents()}


def write_json(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def stage_object(url, folder, staged):
    extension = Path(urlsplit(url).path).suffix.lower().lstrip(".")
    content_type = MEDIA_TYPES[extension]
    digest = staged.get(url, "")
    cached = folder / f"{digest}.{extension}" if re.fullmatch(r"[0-9a-f]{64}", digest) else None
    if cached is not None and cached.is_file():
        data = cached.read_bytes()
        if hashlib.sha256(data).hexdigest() != digest:
            raise ValueError(f"Staged bytes have changed: {cached}")
    else:
        request = Request(url, headers={"User-Agent": "Yingxue authorized guide importer"})
        with urlopen(request, timeout=45) as response:
            if response.geturl() != url or response.headers.get_content_type() != content_type:
                raise ValueError(f"Unexpected media response: {url}")
            data = response.read()
        digest = hashlib.sha256(data).hexdigest()
        (folder / f"{digest}.{extension}").write_bytes(data)
    if not data:
        raise ValueError(f"Empty media: {url}")
    filename = f"{digest}.{extension}"
    return {"source": url, "sha256": digest, "bytes": len(data), "filename": filename, "contentType": content_type,
            "objectKey": f"{MEDIA_PREFIX}{digest[:2]}/{filename}"}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--media-stage", type=Path, required=True, help="Directory for content-addressed media and its R2 transfer manifest")
    parser.add_argument("--reuse-media", action="store_true", help="Reuse verified bytes from this staging directory instead of fetching the same media again")
    args = parser.parse_args()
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

    about_video = read("/zh/about").select_one("main header video[src]")
    if about_video is None:
        raise ValueError("Missing about-page introduction video")
    page_media = {"aboutVideo": media_url(about_video["src"])}
    sources = set(page_media.values()) | {card["cover"] for card, _ in results}
    article_bodies = []
    for card, body in results:
        content = BeautifulSoup(body["html"], "html.parser")
        references = [(node, attr) for attr in ("src", "poster") for node in content.select(f"[{attr}]")]
        references.extend((link, "href") for link in content.select("a[data-guide-figure]"))
        sources.update(node[attr] for node, attr in references)
        article_bodies.append((card, body, content, references))

    args.media_stage.mkdir(parents=True, exist_ok=True)
    manifest_path = args.media_stage / "manifest.json"
    staged = {entry["source"]: entry["sha256"] for entry in json.loads(manifest_path.read_text(encoding="utf-8"))} if args.reuse_media else {}
    with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:
        objects = list(pool.map(lambda url: stage_object(url, args.media_stage, staged), sorted(sources)))
    write_json(manifest_path, objects)
    mirrored = {item["source"]: PUBLIC_MEDIA + item["objectKey"] for item in objects}
    page_media = {key: mirrored[url] for key, url in page_media.items()}

    (DESTINATION / "articles").mkdir(parents=True, exist_ok=True)
    for card, body, content, references in article_bodies:
        card["cover"] = mirrored[card["cover"]]
        for node, attribute in references:
            node[attribute] = mirrored[node[attribute]]
        body["html"] = content.decode_contents()
        write_json(DESTINATION / "articles" / (card["slug"] + ".json"), body)
    write_json(DESTINATION / "index.json", {
        "title": main_tag.h1.get_text(" ", strip=True),
        "excerpt": summary["content"] if summary else "",
        "categories": CATEGORIES,
        "articles": [card for card, _ in results],
    })
    write_json(DESTINATION / "page-media.json", page_media)
    files = [DESTINATION / "index.json", DESTINATION / "page-media.json", *(DESTINATION / "articles" / (card["slug"] + ".json") for card, _ in results)]
    subprocess.run(["bun", str(WEB / "node_modules/prettier/bin/prettier.cjs"), "--write", *map(str, files)], cwd=WEB, check=True, stdout=subprocess.DEVNULL)
    print(f"Imported {len(results)} articles and staged {len(objects)} media sources in {args.media_stage}")


if __name__ == "__main__":
    main()
