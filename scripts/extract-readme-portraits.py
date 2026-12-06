#!/usr/bin/env python3
"""
Extract individual 128x128 unit & structure portraits from Branch & Conquer's
Render Studio portrait atlas (`apps/web/src/art/units3d/portraits-0.png`)
using the exact PORTRAIT_KINDS order defined in `apps/web/src/art/units3d/index.ts`.

Usage (from repository root):
    python3 scripts/extract-readme-portraits.py
"""

from pathlib import Path
from PIL import Image

FRAME_SIZE = 128

# Exact order verified from apps/web/src/art/units3d/index.ts (indices 0..36)
PORTRAIT_KINDS = [
    "headquarters",        # 0
    "soldier",             # 1
    "artillery",           # 2
    "tank",                # 3
    "anti-tank-drone",     # 4
    "shielded-sentinel",   # 5
    "aircraft",            # 6
    "harvester",           # 7
    "heavy-harvester",     # 8
    "turret",              # 9
    "sniper-tower",        # 10
    "medic",               # 11
    "bulldozer",           # 12
    "rpg-soldier",         # 13
    "grenadier",           # 14
    "flame-trooper",       # 15
    "cryo-trooper",        # 16
    "port",                # 17
    "gunboat",             # 18
    "tunnel-entrance",     # 19
    "iron-dome",           # 20
    "refinery",            # 21
    "machine-gunner",      # 22
    "scout",               # 23
    "attack-dog",          # 24
    "flak-truck",          # 25
    "uav",                 # 26
    "troop-transport",     # 27
    "wall",                # 28
    "storm-beacon",        # 29
    "observation-tower",   # 30
    "crystal-extractor",   # 31
    "engineer",            # 32
    "attack-jeep",         # 33
    "jet-ski",             # 34
    "warship",             # 35
    "thief",               # 36
]

FEATURED_FOR_README = [
    "soldier",
    "shielded-sentinel",
    "rpg-soldier",
    "grenadier",
    "machine-gunner",
    "tank",
    "artillery",
    "flak-truck",
    "aircraft",
    "uav",
    "gunboat",
    "warship",
    "medic",
    "engineer",
    "scout",
    "turret",
    "sniper-tower",
    "iron-dome",
    "wall",
    "tunnel-entrance",
    "headquarters",
    "refinery",
    "crystal-extractor",
    "port",
    "harvester",
    "heavy-harvester",
]


def extract_portraits(atlas_path: Path, out_dir: Path, only_featured: bool = False) -> None:
    if not atlas_path.exists():
        raise FileNotFoundError(
            f"Portrait atlas not found at {atlas_path}. Run this script from the repository root."
        )

    out_dir.mkdir(parents=True, exist_ok=True)
    sheet = Image.open(atlas_path).convert("RGBA")
    cols = sheet.width // FRAME_SIZE

    targets = set(FEATURED_FOR_README) if only_featured else set(PORTRAIT_KINDS)

    extracted = 0
    for idx, kind in enumerate(PORTRAIT_KINDS):
        if kind not in targets:
            continue
        col = idx % cols
        row = idx // cols
        box = (col * FRAME_SIZE, row * FRAME_SIZE, (col + 1) * FRAME_SIZE, (row + 1) * FRAME_SIZE)
        crop = sheet.crop(box)
        crop.save(out_dir / f"{kind}.png", optimize=True)
        extracted += 1

    print(f"Extracted {extracted} portraits into {out_dir}")


if __name__ == "__main__":
    root = Path.cwd()
    extract_portraits(
        atlas_path=root / "apps/web/src/art/units3d/portraits-0.png",
        out_dir=root / "docs/readme/units",
        only_featured=False,
    )
