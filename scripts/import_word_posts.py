"""Turn Word uploads from the admin page into journal articles.

The admin page commits each upload to imports/incoming/<id>/:
    post.docx     the article, written in the house Word layout
    cover.<ext>   the cover photo (jpg, png or webp)
    meta.json     {"date": "YYYY-MM-DD", "category": "Marketing", ...}

For every upload this script writes
    content/blogs/2/<slug>.html                     the article source the site build reads
    assets/images/journal/<slug>-cover.webp        the resized cover photo
    assets/images/journal/<slug>-share.jpg         the link-preview version of the cover
    assets/images/journal/<slug>-<n>.webp          any photos placed inside the Word file
    imports/log/<id>.json                          the result, read back by the admin page

A successful upload is removed from imports/incoming/. A failed one moves to
imports/failed/<id>/ with its reason in the log, so it never blocks the next deploy.
The script exits with status 1 when any upload failed.

Word layout it understands (same as the existing article documents):
    - First bold line (or a Word "Title"/"Heading 1") is the article title.
    - An optional "By Creative Nerds" line under the title is dropped.
    - A paragraph that is bold all the way through is a section heading.
      Under a "Frequently asked questions" heading, bold lines are questions.
    - Real Word headings (Heading 2/3) also work.
    - Links, bullet and numbered lists, bold and italic text are kept.
    - Everything from a line reading "SEO" to the end is settings, not article:
          SEO title, Meta description, URL slug, Feature image alt text
      written as "<bold label> value" (on the same line or the next line).

Usage: python scripts/import_word_posts.py [--verify] [--dry-run]
    --verify   after each article, run `npm run build` + `npm run check` and reject the
               article (restoring the previous files) if the site check fails
"""
from __future__ import annotations

import datetime as dt
import html
import io
import json
import re
import shutil
import subprocess
import sys
import traceback
from pathlib import Path

import mammoth
from bs4 import BeautifulSoup, NavigableString, Tag
from PIL import Image, ImageOps

from share_image import save_share_image, share_path

ROOT = Path(__file__).resolve().parent.parent
INCOMING = ROOT / "imports" / "incoming"
FAILED = ROOT / "imports" / "failed"
LOG = ROOT / "imports" / "log"
ARTICLES = ROOT / "content" / "blogs" / "2"
IMAGES = ROOT / "assets" / "images" / "journal"
SITE_HOSTS = ("creativenerds.in", "www.creativenerds.in")

CATEGORY_SERVICE = {
    "Marketing": ("Social Media Marketing", "/services/social-media-marketing.html"),
    "Social Media": ("Social Media Marketing", "/services/social-media-marketing.html"),
    "Search": ("SEO & Organic Growth", "/services/seo-organic-growth.html"),
    "Brand Strategy": ("Brand Strategy", "/services/brand-strategy.html"),
    "Website": ("Website Design & Development", "/services/website-design-development.html"),
    "Performance Marketing": ("Performance Marketing", "/services/performance-marketing.html"),
}

STYLE_MAP = """
p[style-name='Title'] => h1:fresh
p[style-name='Heading 1'] => h1:fresh
p[style-name='Heading 2'] => h2:fresh
p[style-name='Heading 3'] => h3:fresh
p[style-name='Heading 4'] => h3:fresh
"""

COVER_MAX_WIDTH = 1600
INLINE_MAX_WIDTH = 1400


class ImportError_(Exception):
    """A problem the owner can fix in the Word file or upload."""


# ---------------------------------------------------------------- helpers

def text_of(node) -> str:
    return re.sub(r"\s+", " ", node.get_text(" ") if isinstance(node, Tag) else str(node)).strip()


def slugify(value: str) -> str:
    value = value.lower().replace("&", " and ")
    value = re.sub(r"[^a-z0-9]+", "-", value)
    return value.strip("-")[:90].strip("-")


def attr(value: str) -> str:
    """Escape a value for the site's cn:* meta tags.

    The site build only decodes &quot; &#39; &lt; &gt; &amp;, so use exactly those.
    """
    return (str(value).replace("&", "&amp;").replace('"', "&quot;")
            .replace("'", "&#39;").replace("<", "&lt;").replace(">", "&gt;"))


def is_all_bold(p: Tag) -> bool:
    """True when every visible character of the paragraph sits inside <strong>/<b>."""
    if p.name != "p":
        return False
    full = text_of(p)
    if not full:
        return False
    bold = "".join(s.get_text(" ") for s in p.find_all(["strong", "b"]) if not s.find_parent(["strong", "b"]))
    return re.sub(r"\s+", "", bold) == re.sub(r"\s+", "", full)


def save_webp(data: bytes, dest: Path, max_width: int) -> tuple[int, int]:
    try:
        img = Image.open(io.BytesIO(data))
        img = ImageOps.exif_transpose(img)
    except Exception as exc:  # noqa: BLE001
        raise ImportError_(f"The photo could not be read as an image ({exc}).") from exc
    if img.mode not in ("RGB", "RGBA"):
        img = img.convert("RGBA" if "A" in img.getbands() else "RGB")
    if img.width > max_width:
        img = img.resize((max_width, round(img.height * max_width / img.width)), Image.LANCZOS)
    dest.parent.mkdir(parents=True, exist_ok=True)
    img.save(dest, "WEBP", quality=82, method=6)
    return img.width, img.height


# ---------------------------------------------------------------- SEO section

SEO_LABELS = {
    "seo title": "seoTitle",
    "meta title": "seoTitle",
    "title tag": "seoTitle",
    "meta description": "description",
    "url slug": "slug",
    "slug": "slug",
    "url": "slug",
    "feature image alt text": "imageAlt",
    "featured image alt text": "imageAlt",
    "image alt text": "imageAlt",
    "alt text": "imageAlt",
    "category": "category",
}


def split_label(p: Tag) -> tuple[str, str]:
    """Split '<strong>Label</strong> (53 characters) value' into ('label', 'value')."""
    label_parts, rest_parts, in_label = [], [], True
    for child in p.children:
        if in_label and isinstance(child, Tag) and child.name in ("strong", "b"):
            label_parts.append(child.get_text(" "))
            continue
        if in_label and isinstance(child, NavigableString) and not child.strip():
            continue
        in_label = False
        rest_parts.append(child.get_text(" ") if isinstance(child, Tag) else str(child))
    label = re.sub(r"\s+", " ", " ".join(label_parts)).strip().rstrip(":").strip()
    rest = re.sub(r"\s+", " ", " ".join(rest_parts)).strip()
    rest = re.sub(r"^\(\s*\d+\s*characters?\s*\)\s*", "", rest, flags=re.I).lstrip(":").strip()
    return label, rest


def parse_seo(blocks: list[Tag]) -> dict:
    seo: dict[str, str] = {}
    pending = None  # label on its own line, value on the next
    for block in blocks:
        if block.name != "p":
            continue
        label, value = split_label(block)
        key = SEO_LABELS.get(label.lower())
        if key:
            if value:
                seo.setdefault(key, value)
                pending = None
            else:
                pending = key
        elif pending and text_of(block):
            seo.setdefault(pending, text_of(block))
            pending = None
    return seo


def is_seo_start(block: Tag) -> bool:
    if block.name not in ("p", "h1", "h2", "h3"):
        return False
    t = text_of(block).lower().rstrip(":")
    if t in ("seo", "seo details", "seo section", "seo settings", "seo information"):
        return True
    if block.name == "p":
        label, _ = split_label(block)
        return label.lower() in ("seo title", "meta title", "meta description")
    return False


# ---------------------------------------------------------------- body clean-up

def fix_links(soup: BeautifulSoup) -> None:
    for a in soup.find_all("a"):
        href = (a.get("href") or "").strip()
        if not href or href.startswith("#"):
            a.unwrap()  # Word bookmarks and table-of-contents anchors
            continue
        m = re.match(r"^https?://([^/]+)(/.*)?$", href, re.I)
        if m and m.group(1).lower() in SITE_HOSTS:
            a.attrs = {"href": m.group(2) or "/"}
        elif re.match(r"^https?://", href, re.I):
            a.attrs = {"href": href, "target": "_blank", "rel": "noopener noreferrer"}
        elif href.lower().startswith(("mailto:", "tel:")):
            a.attrs = {"href": href}
        else:
            a.attrs = {"href": href}


CONTACT_RE = re.compile(
    r"(?P<email>[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})"
    r"|(?P<phone>\+\d{1,3}(?:[ -]?\d){8,13})"
)


def autolink_contacts(soup: BeautifulSoup) -> None:
    """Make plain email addresses and +country phone numbers clickable."""
    for node in list(soup.find_all(string=CONTACT_RE)):
        if node.find_parent("a"):
            continue
        text, pos, parts = str(node), 0, []
        for m in CONTACT_RE.finditer(text):
            parts.append(NavigableString(text[pos:m.start()]))
            a = soup.new_tag("a")
            if m.group("email"):
                a["href"] = "mailto:" + m.group("email")
            else:
                a["href"] = "tel:" + re.sub(r"[ -]", "", m.group("phone"))
            a.string = m.group(0)
            parts.append(a)
            pos = m.end()
        parts.append(NavigableString(text[pos:]))
        for part in parts:
            node.insert_before(part)
        node.extract()


def clean_inline(soup: BeautifulSoup) -> None:
    for tag in soup.find_all(["strong", "b", "em", "i"]):
        if not tag.get_text(strip=True) and not tag.find("br"):
            tag.unwrap()
    # merge <strong>a</strong><strong>b</strong> produced by split Word runs
    for tag in soup.find_all(["strong", "em"]):
        nxt = tag.next_sibling
        while isinstance(nxt, Tag) and nxt.name == tag.name:
            for child in list(nxt.children):
                tag.append(child)
            following = nxt.next_sibling
            nxt.decompose()
            nxt = following


def heading_from(p: Tag, level: str, soup: BeautifulSoup) -> Tag:
    h = soup.new_tag(level)
    h.string = text_of(p).rstrip(":")
    return h


# ---------------------------------------------------------------- one upload

def run_site_checks() -> tuple[bool, str]:
    """Run the site's own build and checks (broken links, SEO tags, schema)."""
    npm = shutil.which("npm") or "npm"
    for script in ("build", "check"):
        proc = subprocess.run([npm, "run", script], cwd=ROOT, capture_output=True, text=True, encoding="utf-8", errors="replace")
        if proc.returncode != 0:
            out = (proc.stdout + "\n" + proc.stderr).strip().splitlines()
            useful = [line for line in out if line.strip() and not line.startswith(">")]
            return False, "\n".join(useful[-8:])
    return True, ""


def convert(upload: Path, verify: bool = False) -> dict:
    touched: dict[Path, bytes | None] = {}

    def remember(path: Path) -> None:
        if path not in touched:
            touched[path] = path.read_bytes() if path.exists() else None

    def roll_back() -> None:
        for path, old in touched.items():
            if old is None:
                path.unlink(missing_ok=True)
            else:
                path.write_bytes(old)

    docx = upload / "post.docx"
    if not docx.exists():
        raise ImportError_("The Word file is missing from the upload.")
    covers = sorted(p for p in upload.glob("cover.*") if p.suffix.lower() in (".jpg", ".jpeg", ".png", ".webp"))
    if not covers:
        raise ImportError_("The cover photo is missing from the upload.")
    meta = {}
    if (upload / "meta.json").exists():
        meta = json.loads((upload / "meta.json").read_text(encoding="utf-8"))

    inline_images: list[bytes] = []

    def keep_image(image):
        with image.open() as stream:
            inline_images.append(stream.read())
        return {"src": f"__INLINE_IMAGE_{len(inline_images)}__", "alt": image.alt_text or ""}

    with docx.open("rb") as fh:
        try:
            result = mammoth.convert_to_html(fh, style_map=STYLE_MAP,
                                             convert_image=mammoth.images.img_element(keep_image))
        except Exception as exc:  # noqa: BLE001
            raise ImportError_(f"The Word file could not be opened. Save it as .docx and try again ({exc}).") from exc

    soup = BeautifulSoup(result.value, "html.parser")
    clean_inline(soup)
    fix_links(soup)
    blocks = [b for b in soup.children if isinstance(b, Tag)]

    # split off the SEO section
    seo_blocks: list[Tag] = []
    for i, block in enumerate(blocks):
        if is_seo_start(block):
            seo_blocks, blocks = blocks[i:], blocks[:i]
            break
    seo = parse_seo(seo_blocks)
    for block in blocks:
        autolink_contacts(block)

    # drop empty paragraphs
    blocks = [b for b in blocks if b.name != "p" or text_of(b) or b.find("img")]

    # title
    title = ""
    for i, block in enumerate(blocks):
        if block.name == "h1" or is_all_bold(block):
            title = text_of(block)
            blocks = blocks[i + 1:]
            break
        if text_of(block):
            break  # first real line is not bold: no title line in the document
    if not title:
        title = seo.get("seoTitle", "")
    if not title:
        raise ImportError_("No title found. Put the title in bold on the first line of the Word file.")

    # byline
    if blocks and blocks[0].name == "p" and re.match(r"^by\s+\S", text_of(blocks[0]), re.I) and len(text_of(blocks[0])) < 60:
        blocks = blocks[1:]

    # headings and FAQ
    body: list[Tag] = []
    faq: list[dict] = []
    in_faq = False
    current_q = None
    for block in blocks:
        heading_level = None
        if block.name in ("h1", "h2"):
            heading_level = "h2"
        elif block.name == "h3":
            heading_level = "h3"
        elif is_all_bold(block) and len(text_of(block)) <= 200:
            heading_level = "h3" if in_faq else "h2"

        if heading_level == "h2":
            in_faq = bool(re.search(r"frequently asked|^faqs?\b", text_of(block), re.I))
            current_q = None
            body.append(heading_from(block, "h2", soup))
            continue
        if heading_level == "h3":
            h = heading_from(block, "h3", soup)
            body.append(h)
            if in_faq:
                current_q = {"question": h.get_text(), "answer": ""}
                faq.append(current_q)
            continue
        if in_faq and current_q is not None and block.name == "p":
            current_q["answer"] = (current_q["answer"] + " " + text_of(block)).strip()
        body.append(block)
    faq = [f for f in faq if f["answer"]]

    for block in body:
        for img in block.find_all("img"):
            if not img.get("alt"):
                img["alt"] = title
    paragraphs = [b for b in body if b.name == "p" and text_of(b)]
    if len(paragraphs) < 3:
        raise ImportError_("The article is too short. Check that the Word file has the full article text.")

    raw_slug = re.sub(r"\.html?$", "", seo.get("slug", "").strip().rstrip("/"), flags=re.I).split("/")[-1]
    slug = slugify(raw_slug) or slugify(title)
    if not slug:
        raise ImportError_("Could not make a web address from the title. Add a 'URL slug' line in the SEO section.")

    description = seo.get("description") or text_of(paragraphs[0])
    if len(description) > 160:
        description = description[:157].rsplit(" ", 1)[0] + "…"

    category = (meta.get("category") or seo.get("category") or "Marketing").strip()
    service_name, service_url = CATEGORY_SERVICE.get(category, CATEGORY_SERVICE["Marketing"])
    date = (meta.get("date") or "").strip() or dt.date.today().isoformat()
    if not re.match(r"^\d{4}-\d{2}-\d{2}$", date):
        raise ImportError_(f"The publish date '{date}' is not a valid date.")

    # images
    IMAGES.mkdir(parents=True, exist_ok=True)
    cover_rel = f"/assets/images/journal/{slug}-cover.webp"
    remember(ROOT / cover_rel.lstrip("/"))
    save_webp(covers[0].read_bytes(), ROOT / cover_rel.lstrip("/"), COVER_MAX_WIDTH)
    share = share_path(ROOT / cover_rel.lstrip("/"))
    remember(share)
    save_share_image(covers[0].read_bytes(), share)
    html_body = "\n".join(str(b) for b in body)
    for n, data in enumerate(inline_images, start=1):
        rel = f"/assets/images/journal/{slug}-{n}.webp"
        remember(ROOT / rel.lstrip("/"))
        w, h = save_webp(data, ROOT / rel.lstrip("/"), INLINE_MAX_WIDTH)
        html_body = html_body.replace(f'src="__INLINE_IMAGE_{n}__"', f'src="{rel}" width="{w}" height="{h}" loading="lazy"')

    image_alt = seo.get("imageAlt") or title
    seo_title = seo.get("seoTitle") or title
    url = f"/blogs/2/{slug}.html"

    doc = f"""<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>{html.escape(title)}</title>
  <meta name="description" content="{attr(description)}">
  <meta name="cn:title" content="{attr(title)}">
  <meta name="cn:slug" content="{attr(slug)}">
  <meta name="cn:url" content="{attr(url)}">
  <meta name="cn:oldUrl" content="null">
  <meta name="cn:description" content="{attr(description)}">
  <meta name="cn:category" content="{attr(category)}">
  <meta name="cn:date" content="{attr(date)}">
  <meta name="cn:image" content="{attr(cover_rel)}">
  <meta name="cn:imageAlt" content="{attr(image_alt)}">
  <meta name="cn:serviceName" content="{attr(service_name)}">
  <meta name="cn:serviceUrl" content="{attr(service_url)}">
  <meta name="cn:related" content="[]">
  <meta name="cn:seoTitle" content="{attr(seo_title)}">
  <meta name="cn:faq" content="{attr(json.dumps(faq, ensure_ascii=False))}">
  <meta name="cn:source" content="admin-upload">
</head>
<body>
{html_body}
</body>
</html>
"""
    ARTICLES.mkdir(parents=True, exist_ok=True)
    dest = ARTICLES / f"{slug}.html"
    existed = dest.exists()
    remember(dest)
    dest.write_text(doc, encoding="utf-8", newline="\n")

    if verify:
        ok, report = run_site_checks()
        if not ok:
            roll_back()
            raise ImportError_("The website check failed for this article, so it was not published. "
                               "Usually a link in the Word file points to a page that does not exist.\n" + report)

    return {
        "status": "published",
        "action": "updated" if existed else "created",
        "title": title,
        "slug": slug,
        "url": url,
        "file": str(dest.relative_to(ROOT)).replace("\\", "/"),
        "faqCount": len(faq),
        "inlineImages": len(inline_images),
        "warnings": [m.message for m in result.messages if m.type == "warning"][:5],
    }


# ---------------------------------------------------------------- main

def main() -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    dry_run = "--dry-run" in sys.argv
    verify = "--verify" in sys.argv
    if not INCOMING.exists():
        print("No uploads waiting.")
        return 0
    uploads = sorted(p for p in INCOMING.iterdir() if p.is_dir())
    if not uploads:
        print("No uploads waiting.")
        return 0
    LOG.mkdir(parents=True, exist_ok=True)
    failed = 0
    for upload in uploads:
        entry = {"id": upload.name, "processedAt": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds")}
        try:
            entry.update(convert(upload, verify=verify))
            print(f"✔ {upload.name}: {entry['action']} {entry['url']} ({entry['title']})")
            if not dry_run:
                shutil.rmtree(upload)
        except Exception as exc:  # noqa: BLE001
            failed += 1
            reason = str(exc) if isinstance(exc, ImportError_) else f"Unexpected error: {exc}"
            entry.update({"status": "failed", "error": reason})
            print(f"✘ {upload.name}: {reason}")
            if not isinstance(exc, ImportError_):
                traceback.print_exc()
            if not dry_run:
                FAILED.mkdir(parents=True, exist_ok=True)
                target = FAILED / upload.name
                if target.exists():
                    shutil.rmtree(target)
                shutil.move(str(upload), str(target))
        (LOG / f"{upload.name}.json").write_text(json.dumps(entry, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
