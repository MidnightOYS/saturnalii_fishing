"""Small art-directed fixes to the shipped harbor. Inputs are in 1024-wide tracing space.
Run alone to update a release from its existing phase tiles without the external 8K master.
"""
import json
from pathlib import Path

import cv2
import numpy as np
from PIL import Image, ImageDraw

APP = Path(__file__).resolve().parents[1]
OUT = APP / "visual-v2-public/visual-v2"


def selection(outline, size):
    scale = size[0] / 1024
    image = Image.new("L", size)
    points = [[float(v) * scale for v in pair.split(",")] for pair in outline.split()]
    ImageDraw.Draw(image).polygon([tuple(p) for p in points], fill=255)
    return np.asarray(image) > 0


def repair(outlines, output=OUT):
    edits = outlines["waterline_repairs"]
    props = outlines["props"]
    doc = output / "sprites.json"
    sprites = json.loads(doc.read_text())
    dock = next(p for p in props if p["id"] == "dock")["collision"]
    next(p for p in sprites if p["id"] == "dock")["collision"] = [
        [float(v) * 2 for v in point.split(",")] for point in dock.split()]
    coast = np.array(Image.open(output / "coast.png").convert("RGB"))
    # Navigation/diagnostic overlay use G. Other legacy channels remain untouched.
    coast[..., 1][selection(edits["rock_water"], (coast.shape[1], coast.shape[0]))] = 0
    Image.fromarray(coast).save(output / "coast.png", compress_level=6)

    mask = np.array(Image.open(output / "water-mask.png").convert("RGB"))
    size = (mask.shape[1], mask.shape[0])
    rock = selection(edits["rock_water"], size)
    reflection = selection(edits["dock_reflection_water"], size)
    mask[..., 2][reflection] = 0  # warm lamp reflected IN water; not a dry island
    # From the visible bank subtract overhangs before computing shore distance.
    # B stays dry on the tall ruin, preventing paint displacement across its silhouette.
    dry = mask[..., 2] >= 128
    for polygon in outlines["water_below_overhangs"]:
        dry[selection(polygon, size)] = False
    dry[rock] = False
    feet = np.zeros_like(dry)
    for prop in props:
        if prop.get("collision") and prop.get("foam", True):
            feet |= selection(prop["collision"], size)
    wet = ~(dry | feet)
    dist = cv2.distanceTransform(wet.astype("uint8"), cv2.DIST_L2, cv2.DIST_MASK_PRECISE)
    # Only recalculate texels whose nearest solid could be one of the corrections.
    # This retains the release's hand-authored shore and exclusions everywhere else.
    influenced = rock | reflection | selection(dock, size)
    reach = cv2.distanceTransform((~influenced).astype("uint8"), cv2.DIST_L2, cv2.DIST_MASK_PRECISE)
    region = reach <= dist + 4
    distance = cv2.GaussianBlur(dist, (0, 0), .92) * (1672 / size[0])
    encoded = np.rint(np.sqrt(np.clip(distance / 128, 0, 1)) * 255).astype("uint8")
    mask[..., 0][region] = encoded[region]
    Image.fromarray(mask).save(output / "water-mask.png", compress_level=6)

    # Reuse the exact painted tile from each time of day. The ruin's cap must
    # still occlude boats passing BEHIND it even though it no longer blocks them.
    rock_art = edits["rock_foreground"]
    x0, y0, x1, y1 = [round(v * 7.5) for v in rock_art["bounds"]]
    ident = rock_art["id"]
    alpha = Image.fromarray(mask[..., 2]).resize((x1-x0, y1-y0), Image.Resampling.BICUBIC,
        box=(x0*size[0]/7680, y0*size[0]/7680, x1*size[0]/7680, y1*size[0]/7680))
    for phase in ["day", "evening", "night"]:
        base = output if phase == "day" else output / "day-cycle" / phase
        tile = base / "tiles" / ("0-0.png" if phase == "day" else "0-0.webp")
        if not tile.exists():  # a fresh day-only master can be prepared before the phase packs
            continue
        art = Image.open(tile).crop((x0, y0, x1, y1)).convert("RGBA")
        art.putalpha(alpha)
        target = base / "sprites" / (ident + (".png" if phase == "day" else ".webp"))
        art.save(target, **({} if phase == "day" else {"lossless": True, "method": 4}))
    sprite = {"id": ident, "file": f"sprites/{ident}.png", "x": x0/3.75, "y": y0/3.75,
              "width": (x1-x0)/3.75, "height": (y1-y0)/3.75, "depth": rock_art["depth"]*2,
              "collision": [], "baked": True}
    sprites = [s for s in sprites if s["id"] != ident] + [sprite]
    doc.write_text(json.dumps(sprites, indent=2) + "\n")


if __name__ == "__main__":
    repair(json.loads((APP / "art/visual-v2/harbor-outlines.json").read_text()))
