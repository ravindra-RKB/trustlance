"""Turns the frames of a film into an animated WebP, which GitHub plays inside a README. Needs Pillow."""

import json
import sys
from io import BytesIO
from pathlib import Path

from PIL import Image

name, width, quality = sys.argv[1], int(sys.argv[2]), int(sys.argv[3])
root = Path(__file__).resolve().parents[2]
folder = root / ".logs/videos" / name
frames = json.loads((folder / "frames.json").read_text())
pictures = (folder / "frames.bin").open("rb")


def load(frame):
    image = Image.open(BytesIO(pictures.read(frame["size"]))).convert("RGB")
    return image.resize((width, round(image.height * width / image.width)), Image.Resampling.LANCZOS)


target = root / "docs/videos" / f"{name}.webp"
target.parent.mkdir(parents=True, exist_ok=True)
# Frames are read one after the other, so a long film needs little memory.
load(frames[0]).save(
    target,
    save_all=True,
    append_images=(load(frame) for frame in frames[1:]),
    duration=[round(frame["ms"]) for frame in frames],
    loop=0,
    quality=quality,
    method=4,
    allow_mixed=True,
)
print(f"{target.name}: {target.stat().st_size // 1024} KB, {len(frames)} frames")
