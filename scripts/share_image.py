"""Make the 1200x630 link-preview image (WhatsApp, LinkedIn, Facebook) from a cover photo.

The whole cover is kept; the sides are filled with a blurred copy of it.
Run `python scripts/share_image.py` to make any that are missing in assets/images/journal.
"""
from __future__ import annotations

import io
import re
from pathlib import Path

from PIL import Image, ImageEnhance, ImageFilter, ImageOps

SIZE = (1200, 630)


def share_path(cover: Path) -> Path:
    """Must match the name src/build.mjs looks for."""
    return cover.with_name(re.sub(r"(-cover)?\.\w+$", "", cover.name) + "-share.jpg")


def save_share_image(data: bytes, dest: Path) -> None:
    img = ImageOps.exif_transpose(Image.open(io.BytesIO(data))).convert("RGBA")
    flat = Image.new("RGBA", img.size, "white")
    flat.alpha_composite(img)
    img = flat.convert("RGB")
    card = ImageOps.fit(img, SIZE, Image.LANCZOS).filter(ImageFilter.GaussianBlur(36))
    card = ImageEnhance.Brightness(card).enhance(0.8)
    front = ImageOps.contain(img, SIZE, Image.LANCZOS)
    card.paste(front, ((SIZE[0] - front.width) // 2, (SIZE[1] - front.height) // 2))
    card.save(dest, "JPEG", quality=85, optimize=True, progressive=True)


def main() -> None:
    root = Path(__file__).resolve().parent.parent
    for article in sorted((root / "content/blogs").rglob("*.html")):
        found = re.search(r'name="cn:image" content="([^"]+)"', article.read_text(encoding="utf-8"))
        if not found:
            continue
        cover = root / found[1].replace("/assets/images/blog/", "/assets/images/journal/").lstrip("/")
        if cover.exists() and not share_path(cover).exists():
            save_share_image(cover.read_bytes(), share_path(cover))
            print("made", share_path(cover).name)


if __name__ == "__main__":
    main()
