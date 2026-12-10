"""Import the authorized Chinese DramaCanvas blog into the guide pages."""

import argparse
import base64
import concurrent.futures
import hashlib
import json
import re
import subprocess
from io import BytesIO
from pathlib import Path
from urllib.parse import urljoin, urlsplit
from urllib.request import Request, urlopen

from bs4 import BeautifulSoup
from PIL import Image, ImageOps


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


def encode_cover(image, size, quality):
    output = BytesIO()
    ImageOps.fit(image, size, Image.Resampling.LANCZOS).save(output, "WEBP", quality=quality, method=6)
    return output.getvalue()


def stage_cover_preview(card, original, folder):
    with Image.open(folder / original["filename"]) as image:
        cover = ImageOps.exif_transpose(image).convert("RGB")
    preview = encode_cover(cover, (768, 432), 78)
    placeholder = encode_cover(cover, (40, 22), 46)
    digest = hashlib.sha256(preview).hexdigest()
    filename = f"{digest}.webp"
    key = f"{MEDIA_PREFIX}{digest[:2]}/{filename}"
    (folder / filename).write_bytes(preview)
    card["coverPreview"] = PUBLIC_MEDIA + key
    card["coverPlaceholder"] = "data:image/webp;base64," + base64.b64encode(placeholder).decode("ascii")
    return {"sha256": digest, "bytes": len(preview), "filename": filename, "contentType": "image/webp", "objectKey": key}


def format_json_files(files):
    subprocess.run(["bun", str(WEB / "node_modules/prettier/bin/prettier.cjs"), "--write", *map(str, files)], cwd=WEB, check=True, stdout=subprocess.DEVNULL)


def rebuild_cover_previews(folder):
    index_path = DESTINATION / "index.json"
    index = json.loads(index_path.read_text(encoding="utf-8"))
    cards = index["articles"]
    covers = {card["cover"] for card in cards}
    prefix = re.escape(PUBLIC_MEDIA + MEDIA_PREFIX)
    if any(not re.fullmatch(prefix + r"[0-9a-f]{2}/[0-9a-f]{64}\.(jpg|png|webp)", url) for url in covers):
        raise ValueError("The published guide index contains an unexpected cover URL")

    staged = {url: Path(urlsplit(url).path).stem for url in covers}
    with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:
        originals = {item["source"]: item for item in pool.map(lambda url: stage_object(url, folder, staged), sorted(covers))}
    if any(not url.endswith(f"/{item['objectKey']}") for url, item in originals.items()):
        raise ValueError("A published cover no longer matches its content-addressed URL")

    previews = [stage_cover_preview(card, originals[card["cover"]], folder) for card in cards]
    write_json(folder / "manifest.json", previews)
    write_json(index_path, index)
    format_json_files([index_path])
    print(json.dumps({"covers": len(cards), "originalBytes": sum(item["bytes"] for item in originals.values()),
                      "previewBytes": sum(item["bytes"] for item in previews)}))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--media-stage", type=Path, required=True, help="Directory for content-addressed media and its R2 transfer manifest")
    parser.add_argument("--reuse-media", action="store_true", help="Reuse verified bytes from this staging directory instead of fetching the same media again")
    parser.add_argument("--cover-previews-only", action="store_true", help="Build thumbnails from the existing first-party cover URLs without reimporting articles")
    args = parser.parse_args()
    args.media_stage.mkdir(parents=True, exist_ok=True)
    if args.cover_previews_only:
        return rebuild_cover_previews(args.media_stage)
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

    manifest_path = args.media_stage / "manifest.json"
    staged = {entry["source"]: entry["sha256"] for entry in json.loads(manifest_path.read_text(encoding="utf-8")) if "source" in entry} if args.reuse_media else {}
    with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:
        objects = list(pool.map(lambda url: stage_object(url, args.media_stage, staged), sorted(sources)))
    originals = {item["source"]: item for item in objects}
    mirrored = {url: PUBLIC_MEDIA + item["objectKey"] for url, item in originals.items()}
    page_media = {key: mirrored[url] for key, url in page_media.items()}

    (DESTINATION / "articles").mkdir(parents=True, exist_ok=True)
    previews = []
    for card, body, content, references in article_bodies:
        previews.append(stage_cover_preview(card, originals[card["cover"]], args.media_stage))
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
    write_json(manifest_path, objects + previews)
    files = [DESTINATION / "index.json", DESTINATION / "page-media.json", *(DESTINATION / "articles" / (card["slug"] + ".json") for card, _ in results)]
    format_json_files(files)
    print(f"Imported {len(results)} articles and staged {len(objects)} media sources in {args.media_stage}")


if __name__ == "__main__":
    main()
