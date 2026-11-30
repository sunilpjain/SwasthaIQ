"""DIG-68: turn a synthetic lab report PDF into phone-photo-like JPGs (one per page).

    python3 photo.py <report.pdf> <seed> <out-page-1.jpg> [<out-page-2.jpg> ...]

Called by generate.ts. Needs poppler (pdftoppm) and Pillow. The look: paper on a desk, a slight
tilt, uneven light, a little blur and sensor noise. Seeded, so the output is repeatable.
"""

import random
import subprocess
import sys
import tempfile
from pathlib import Path

from PIL import Image, ImageFilter


def photo(page: Image.Image, rng: random.Random) -> Image.Image:
    angle = rng.uniform(-2.8, 2.8)
    img = page.rotate(angle, resample=Image.BICUBIC, expand=True, fillcolor="#cfc8b8")
    # Desk border around the sheet.
    pad = 40
    desk = Image.new("RGB", (img.width + 2 * pad, img.height + 2 * pad), "#8f8676")
    desk.paste(img, (pad, pad))
    img = desk
    # Uneven light: darker towards one corner.
    shade = Image.linear_gradient("L").rotate(rng.choice([0, 90, 180, 270])).resize(img.size)
    shade = shade.point(lambda v: 255 - v // 5)
    img = Image.composite(img, Image.new("RGB", img.size, "#a39d90"), shade)
    # Warm tint, soft focus.
    r, g, b = img.split()
    img = Image.merge("RGB", (r, g.point(lambda v: v * 0.98), b.point(lambda v: v * 0.93)))
    img = img.filter(ImageFilter.GaussianBlur(0.7))
    px = img.load()
    for _ in range(img.width * img.height // 25):
        x, y = rng.randrange(img.width), rng.randrange(img.height)
        d = rng.randint(-18, 18)
        cr, cg, cb = px[x, y]
        px[x, y] = (max(0, min(255, cr + d)), max(0, min(255, cg + d)), max(0, min(255, cb + d)))
    return img


def main() -> None:
    src, seed, outs = sys.argv[1], sys.argv[2], sys.argv[3:]
    rng = random.Random(seed)
    with tempfile.TemporaryDirectory() as work:
        prefix = str(Path(work) / "page")
        subprocess.run(["pdftoppm", "-r", "140", "-png", src, prefix], check=True)
        pages = sorted(Path(work).glob("page*.png"))
        if len(pages) != len(outs):
            raise SystemExit(f"{src}: {len(pages)} pages but {len(outs)} outputs")
        for page_file, out in zip(pages, outs):
            with Image.open(page_file) as page:
                photo(page.convert("RGB"), rng).save(out, "JPEG", quality=78, optimize=True)


if __name__ == "__main__":
    main()
