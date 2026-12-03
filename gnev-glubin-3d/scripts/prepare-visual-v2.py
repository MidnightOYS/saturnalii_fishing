"""Generate the Visual V2 harbor assets from the transparent or opaque 8K master.

Requires Pillow, numpy, and opencv-python-headless. Replace the master path
with the 7680×4320 harbor source and run from any working directory.
"""

import argparse
from concurrent.futures import ThreadPoolExecutor
import json
from pathlib import Path

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

APP = Path(__file__).resolve().parents[1]
OUTLINES = APP / "art" / "visual-v2" / "harbor-outlines.json"
OUTPUT = APP / "visual-v2-public" / "visual-v2"
SOURCE_SIZE = (7680, 4320)
WORLD_SIZE = (2048, 1152)
TILE_SIZE = (1920, 1080)


def parse_points(outline, multiplier=1):
    return [tuple(float(value) * multiplier for value in point.split(","))
            for point in outline.split()]


def fill_polygon(draw, outline, multiplier):
    draw.polygon(parse_points(outline, multiplier), fill=255)


def refine_land(image, approximate):
    """Refine the outline against the painted edge in a narrow strip."""
    # The manual trace controls topology, with enough slack for individual
    # stone edges. The seed outside this strip never changes.
    footprint = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (13, 13))
    core = cv2.erode(approximate, footprint)
    fringe = cv2.dilate(approximate, footprint)
    seeds = np.where(approximate > 127, cv2.GC_PR_FGD, cv2.GC_PR_BGD).astype("uint8")
    seeds[core == 255] = cv2.GC_FGD
    seeds[fringe == 0] = cv2.GC_BGD
    foreground = np.zeros((1, 65), dtype="float64")
    background = foreground.copy()
    cv2.setRNGSeed(31)
    cv2.grabCut(image, seeds, None, background, foreground, 3, cv2.GC_INIT_WITH_MASK)

    binary = ((seeds == cv2.GC_FGD) | (seeds == cv2.GC_PR_FGD)).astype("uint8") * 255
    # Remove tiny holes at highlights while retaining narrow tree silhouettes.
    kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (3, 3))
    return cv2.morphologyEx(binary, cv2.MORPH_CLOSE, kernel)


def prepare_sprites(source, props):
    """Keep alpha silhouettes in source pixels and footprints in world pixels."""
    silhouette_union = Image.new("L", SOURCE_SIZE)
    cutouts = []
    output = OUTPUT / "sprites"
    output.mkdir(parents=True, exist_ok=True)
    scale = SOURCE_SIZE[0] / 1024
    for prop in props:
        points = parse_points(prop["silhouette"], scale)
        left = max(0, int(min(x for x, _ in points)) - 20)
        top = max(0, int(min(y for _, y in points)) - 20)
        right = min(source.width, int(max(x for x, _ in points)) + 21)
        bottom = min(source.height, int(max(y for _, y in points)) + 21)
        alpha = Image.new("L", (right - left, bottom - top))
        ImageDraw.Draw(alpha).polygon([(x - left, y - top) for x, y in points], fill=255)
        alpha = alpha.filter(ImageFilter.GaussianBlur(prop.get("softness", 0.22) * scale))
        rect = (left, top, right, bottom)
        # Keep the far edge fully transparent so the crop never frames the art.
        data = np.asarray(alpha)
        snapped = np.where(data < 4, 0, np.where(data >= 251, 255, data)).astype("uint8")
        alpha = Image.fromarray(snapped)
        cutout = source.crop(rect)
        cutout.putalpha(alpha)
        # Transparent pixels carry no color, reducing texture and repo size.
        cutout = Image.composite(cutout, Image.new("RGBA", cutout.size), alpha.point(lambda a: 255 if a else 0))
        file = f"sprites/{prop['id']}.png"
        cutout.save(OUTPUT / file, compress_level=5)
        previous = silhouette_union.crop(rect)
        silhouette_union.paste(Image.fromarray(np.maximum(previous, alpha)), (left, top))

        to_world = WORLD_SIZE[0] / SOURCE_SIZE[0]
        cutouts.append({
            "id": prop["id"],
            "file": file,
            "x": left * to_world,
            "y": top * to_world,
            "width": cutout.width * to_world,
            "height": cutout.height * to_world,
            "depth": prop["depth"] * 2,
            "collision": parse_points(prop["collision"], 2),
        })
    (OUTPUT / "sprites.json").write_text(json.dumps(cutouts, indent=2) + "\n")
    return silhouette_union


def prepare_coast(source, outlines, silhouettes):
    rough = Image.new("L", WORLD_SIZE)
    draw = ImageDraw.Draw(rough)
    for outline in outlines["land"]:
        fill_polygon(draw, outline, 2)
    image = np.asarray(source.resize(WORLD_SIZE, Image.Resampling.LANCZOS))
    dry = refine_land(image, np.asarray(rough))
    feet = Image.new("L", WORLD_SIZE)
    for prop in outlines["props"]:
        if prop.get("foam", True):
            fill_polygon(ImageDraw.Draw(feet), prop["collision"], 2)
    wet = ((dry < 128) & (np.asarray(feet) < 128)).astype("uint8")
    distance = cv2.distanceTransform(wet, cv2.DIST_L2, cv2.DIST_MASK_PRECISE)
    # The source fragment shader measures water distance in 1672px-wide art.
    shore = np.clip(np.round(distance * 1672 / WORLD_SIZE[0]), 0, 255).astype("uint8")
    soft_dry = cv2.GaussianBlur(dry, (3, 3), 0.5)
    exclusions = np.asarray(silhouettes.resize(WORLD_SIZE, Image.Resampling.LANCZOS))
    Image.fromarray(np.dstack((shore, soft_dry, exclusions))).save(OUTPUT / "coast.png", compress_level=6)
    return dry


def clean_plate(source, silhouettes, land):
    """Fill under the sprites while preserving every RGB pixel outside them."""
    reduced_size = (1536, 864)
    image = np.asarray(source.resize(reduced_size, Image.Resampling.LANCZOS))
    opacity = np.asarray(silhouettes.resize(reduced_size, Image.Resampling.LANCZOS))
    holes = ((opacity > 28) * 255).astype("uint8")
    holes = cv2.dilate(holes, np.ones((3, 3), dtype="uint8"))
    # Fill wet and dry portions locally. Color at the edge blends into the
    # painted frame and the large interior is occluded when sprites are shown.
    filled = cv2.inpaint(image, holes, 5, cv2.INPAINT_TELEA)
    for mask in (land, np.bitwise_not(land)):
        region = cv2.resize(mask, reduced_size, interpolation=cv2.INTER_NEAREST) > 127
        if not (holes[region] > 0).any():
            continue
        counterpart = (~region).astype("uint8")
        _, indices = cv2.distanceTransformWithLabels(
            counterpart, cv2.DIST_L2, 5, labelType=cv2.DIST_LABEL_PIXEL)
        # Extend known colors from this side of the waterline before inpainting,
        # preventing rock-colored streaks from trailing into the cleaned water.
        colors = np.vstack((np.zeros((1, 3), dtype="uint8"), image[region]))
        side = colors[indices]
        side_fill = cv2.inpaint(side, holes, 4, cv2.INPAINT_TELEA)
        filled[region] = side_fill[region]
    replacement = Image.fromarray(filled).resize(SOURCE_SIZE, Image.Resampling.BICUBIC)
    blend = silhouettes.point(lambda alpha: min(255, alpha * 2))
    return Image.composite(replacement, source, blend)


def write_tiles(cleaned):
    tiles = OUTPUT / "tiles"
    tiles.mkdir(parents=True, exist_ok=True)

    def save_tile(index):
        row, column = divmod(index, 4)
        width, height = TILE_SIZE
        bounds = (column * width, row * height, (column + 1) * width, (row + 1) * height)
        tile = cleaned.crop(bounds)
        path = tiles / f"{row}-{column}.png"
        tile.save(path, compress_level=4)
        with Image.open(path) as restored:
            if restored.size != TILE_SIZE or restored.tobytes() != tile.tobytes():
                raise RuntimeError(f"Tile mismatch for {path.name}")

    with ThreadPoolExecutor(max_workers=4) as executor:
        list(executor.map(save_tile, range(16)))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("harbor_master", type=Path)
    args = parser.parse_args()
    with Image.open(args.harbor_master) as master:
        if master.size != SOURCE_SIZE:
            raise ValueError(f"Expected {SOURCE_SIZE[0]}×{SOURCE_SIZE[1]}, got {master.size}")
        source = master.convert("RGB")

    cv2.setNumThreads(3)
    outlines = json.loads(OUTLINES.read_text())
    silhouettes = prepare_sprites(source, outlines["props"])
    land = prepare_coast(source, outlines, silhouettes)
    write_tiles(clean_plate(source, silhouettes, land))


if __name__ == "__main__":
    main()
