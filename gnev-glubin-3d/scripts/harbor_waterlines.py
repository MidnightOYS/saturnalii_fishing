"""Small art-directed fixes to the shipped harbor. Inputs are in 1024-wide tracing space.
Run alone to update a release from its existing phase tiles without the external 8K master.
"""
import argparse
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


def repair_landmark_shoreline(outlines, output=OUT):
    landmarks = outlines["landmark_shoreline"]
    coast = np.array(Image.open(output / "coast.png").convert("RGB"))
    open_water = selection(landmarks["cascade_water"], (coast.shape[1], coast.shape[0]))
    coast[..., 1][open_water] = 0
    Image.fromarray(coast).save(output / "coast.png", compress_level=6)

    mask = np.array(Image.open(output / "water-mask.png").convert("RGB"))
    size = (mask.shape[1], mask.shape[0])
    stone = selection(landmarks["lighthouse_stone"], size)
    splash = selection(landmarks["cascade_water"], size)
    smooth_stone = cv2.GaussianBlur(stone.astype("uint8") * 255, (5, 5), .7)
    smooth_water = cv2.GaussianBlur(splash.astype("uint8") * 255, (5, 5), .7)
    mask[..., 2] = np.minimum(np.maximum(mask[..., 2], smooth_stone), 255 - smooth_water)

    Image.fromarray(mask).save(output / "water-mask.png", compress_level=6)


def apply_sprite_silhouettes(dry, sprites, output):
    """Match the refraction exclusion to the overlays rendered on the map."""
    scale = dry.shape[1] / 2048
    for sprite in sprites:
        if sprite.get("submerged", False):
            continue
        x, y = sprite["x"] * scale, sprite["y"] * scale
        width, height = sprite["width"] * scale, sprite["height"] * scale
        left, top = int(x), int(y)
        right, bottom = int(np.ceil(x + width)), int(np.ceil(y + height))
        with Image.open(output / sprite["file"]) as art:
            alpha = np.asarray(art.getchannel("A"))
        # Sample at the mask's texel centers, accounting for fractional sprite bounds.
        step_x, step_y = width / alpha.shape[1], height / alpha.shape[0]
        matrix = np.array([[step_x, 0, x - left + .5 * (step_x - 1)],
                           [0, step_y, y - top + .5 * (step_y - 1)]])
        coverage = cv2.warpAffine(alpha, matrix, (right - left, bottom - top), flags=cv2.INTER_LINEAR)
        target = dry[top:bottom, left:right]
        np.maximum(target, coverage, out=target)


def refine_dock(dry, sprites):
    """Trace the same water openings as the foreground, in native dock coordinates."""
    dock = next(s for s in sprites if s["id"] == "dock")
    gaps = json.loads((APP / "art/visual-v2/dock-water.json").read_text())
    scale = dry.shape[1] / 2048
    origin = np.array([dock["x"], dock["y"]]) * scale
    step = np.array([dock["width"] / 461, dock["height"] / 371]) * scale
    start = np.floor(origin).astype(int)
    width, height = np.ceil(step * [461, 371]).astype(int) + 1
    # Subpixel coverage and a narrow guard against refraction sampling a beam edge.
    supersample = 8
    ranges = np.zeros((height * supersample, width * supersample), np.uint8)

    def coordinates(points):
        return np.rint((origin - start + step * points) * supersample).astype(np.int32)

    for trace in gaps.values():
        points = np.array([[float(n) for n in pair.split(",")] for pair in trace.split()])
        cv2.fillPoly(ranges, [coordinates(points)], 255)
    safe = cv2.erode(ranges, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (15, 15)))
    coverage = cv2.resize(safe, (width, height), interpolation=cv2.INTER_AREA)
    # Restrict the replacement to the lower pier. Leave the stone quay intact.
    bounds = [[17, 162], [36, 155], [96, 142], [246, 165], [365, 116], [404, 116], [430, 150],
              [442, 110], [454, 110], [454, 362], [17, 362]]
    region = np.zeros_like(coverage)
    cv2.fillPoly(region, [coordinates(bounds)], 1, shift=3)
    x, y = start
    patch = dry[y:y + height, x:x + width]
    patch[region != 0] = 255 - coverage[region != 0]

def rebuild_visual_water(outlines, output=OUT):
    """R is distance to visible surf, G is submerged art, B is above-water art."""
    mask_path = output / "water-mask.png"
    with Image.open(mask_path) as source:
        mask = np.array(source.convert("RGB"))
    dry = mask[..., 2].copy()
    size = (dry.shape[1], dry.shape[0])
    visual = outlines["visual_water"]

    # Apply art corrections independently of coast.png and navigation footprints.
    for trace in visual.get("solid_art", {}).values():
        solid = (selection(trace, size) * 255).astype("uint8")
        dry = np.maximum(dry, cv2.GaussianBlur(solid, (5, 5), .7))
    sprites = json.loads((output / "sprites.json").read_text())
    apply_sprite_silhouettes(dry, sprites, output)
    refine_dock(dry, sprites)
    mask[..., 2] = dry

    # Locate shallow surf in the day painting; all three times of day use
    # the same geometry. Strongly teal brushwork guides which dry edges
    # are in contact with the water seen by the player.
    art = Image.new("RGB", size)
    tile_width, tile_height = size[0] // 4, size[1] // 4
    for row in range(4):
        for column in range(4):
            with Image.open(output / "tiles" / f"{row}-{column}.png") as tile:
                art.paste(tile.resize((tile_width, tile_height), Image.Resampling.LANCZOS),
                          (column * tile_width, row * tile_height))
    red, green, blue = np.moveaxis(np.asarray(art).astype("int16"), -1, 0)
    solid = dry >= 128
    painted_water = (green >= 55) & (green - red >= 23) & (blue - red >= 11) & (green >= blue - 10)

    def distance_from(area):
        return cv2.distanceTransform((~area).astype("uint8"), cv2.DIST_L2, cv2.DIST_MASK_PRECISE)

    scale = size[0] / 2048
    edge = (~solid) & (distance_from(solid) <= 2.5 * scale)
    visible_wash = painted_water & (~solid)
    contact = edge & (distance_from(visible_wash) <= 7.5 * scale)
    occluded = np.zeros_like(solid)
    for trace in visual.get("occluded_contact", {}).values():
        occluded |= selection(trace, size)
    contact &= ~occluded

    distance = cv2.GaussianBlur(distance_from(contact), (0, 0), .92) * (1672 / size[0])
    # Fade the influence of nearby exposed contacts beside large foreground props.
    outside = distance_from(occluded) / (6.0 * scale)
    distance = np.maximum(distance, 128 * (1 - np.clip(outside, 0, 1)))
    mask[..., 0] = np.rint(np.sqrt(np.clip(distance / 128, 0, 1)) * 255).astype("uint8")
    Image.fromarray(mask).save(mask_path, compress_level=6)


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
    reflection = selection(edits["dock_reflection_water"], size)
    mask[..., 2][reflection] = 0  # warm lamp reflected IN water; not a dry island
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
    repair_landmark_shoreline(outlines, output)
    rebuild_visual_water(outlines, output)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--landmarks-only", action="store_true", help="Update only the lighthouse and cascade masks.")
    parser.add_argument("--visual-only", action="store_true", help="Update the visual water mask from the release art.")
    args = parser.parse_args()
    outlines = json.loads((APP / "art/visual-v2/harbor-outlines.json").read_text())
    if args.visual_only:
        rebuild_visual_water(outlines)
    elif args.landmarks_only:
        repair_landmark_shoreline(outlines)
        rebuild_visual_water(outlines)
    else:
        repair(outlines)
