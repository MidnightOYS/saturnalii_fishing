"""Generate the Visual V2 harbor assets from the transparent or opaque 8K master.

Requires Pillow, numpy, and opencv-python-headless. Replace the master path
with the 7680×4320 harbor source and run from any working directory.
"""

from harbor_waterlines import repair as repair_waterlines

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


def fill_polygon(draw, outline, multiplier, fill=255):
    draw.polygon(parse_points(outline, multiplier), fill=fill)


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


def prepare_sprites(source, props, save=True):
    """Keep alpha silhouettes in source pixels and footprints in world pixels."""
    surfaced = Image.new("L", SOURCE_SIZE)
    submerged = Image.new("L", SOURCE_SIZE)
    baked = Image.new("L", SOURCE_SIZE)
    clean = Image.new("L", SOURCE_SIZE)
    cutouts = []
    output = OUTPUT / "sprites"
    if save:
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
        file = f"sprites/{prop['id']}.png"
        if save:
            cutout = source.crop(rect)
            cutout.putalpha(alpha)
            # Transparent pixels carry no color, reducing texture and repo size.
            cutout = Image.composite(cutout, Image.new("RGBA", cutout.size), alpha.point(lambda a: 255 if a else 0))
            cutout.save(OUTPUT / file, compress_level=5)
        is_submerged = prop.get("submerged", False)
        layer = submerged if is_submerged else surfaced
        for target in (layer, baked if prop.get("baked", False) else clean):
            previous = target.crop(rect)
            target.paste(Image.fromarray(np.maximum(previous, alpha)), (left, top))

        to_world = WORLD_SIZE[0] / SOURCE_SIZE[0]
        cutouts.append({
            "id": prop["id"],
            "file": file,
            "x": left * to_world,
            "y": top * to_world,
            "width": alpha.width * to_world,
            "height": alpha.height * to_world,
            "depth": prop["depth"] * 2,
            "collision": parse_points(prop.get("collision", ""), 2),
            **({"submerged": True} if is_submerged else {}),
            **({"baked": True} if prop.get("baked", False) else {}),
        })
    if save:
        (OUTPUT / "sprites.json").write_text(json.dumps(cutouts, indent=2) + "\n")
    return surfaced, submerged, baked, clean


def refine_visible_shore(image, dry, submerged, details, scale):
    """Follow painted banks and vegetation over the navigable waterline."""
    seeds = Image.fromarray(dry)
    draw = ImageDraw.Draw(seeds)
    for outline in details:
        fill_polygon(draw, outline, scale)
    seeds = np.asarray(seeds) > 127

    footprint = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (113, 113))
    shoreline = cv2.dilate(seeds.astype("uint8"), footprint) != 0
    red, green, blue = np.moveaxis(image.astype("int16"), -1, 0)
    land_tone = ((red >= blue - 2)
                 | ((red >= blue - 8) & (green >= blue + 5))
                 | ((green + 9 <= blue) & (red + 21 >= blue)))
    candidates = shoreline & land_tone & (submerged < 32)
    kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (9, 9))
    connected = cv2.morphologyEx((seeds | candidates).astype("uint8"), cv2.MORPH_CLOSE, kernel)
    connected[(submerged >= 32) & ~seeds] = 0
    _, labels = cv2.connectedComponents(connected)
    shore_labels = np.unique(labels[seeds])
    return np.isin(labels, shore_labels[shore_labels != 0]).astype("uint8") * 255



def prepare_coast(source, outlines, surfaced, submerged, navigation=None):
    rough = Image.new("L", WORLD_SIZE)
    draw = ImageDraw.Draw(rough)
    for outline in outlines["land"]:
        fill_polygon(draw, outline, 2)
    if navigation is None:
        image = np.asarray(source.resize(WORLD_SIZE, Image.Resampling.LANCZOS))
        dry = refine_land(image, np.asarray(rough))
        navigation = cv2.GaussianBlur(dry, (3, 3), 0.5)
        Image.fromarray(navigation, "L").convert("RGB").save(OUTPUT / "coast.png", compress_level=6)
    else:
        dry = (navigation > 127).astype("uint8") * 255

    # Use a separate, supersampled visual shoreline so simulation still uses
    # the authored 2048px navigation grid and rendered edges stay smooth at zoom.
    visual_size = (4096, 2304)
    trace_scale = visual_size[0] / 1024
    painted = np.asarray(source.resize(visual_size, Image.Resampling.LANCZOS))
    seed = cv2.resize(dry, visual_size, interpolation=cv2.INTER_LINEAR)
    below_water = np.asarray(submerged.resize(visual_size, Image.Resampling.LANCZOS))
    visual_dry = refine_visible_shore(painted, seed, below_water, outlines.get("visual_land", []), trace_scale)
    # Close thin breaks and fill sealed pockets inside the painted rocks.
    contour_kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (7, 7))
    visual_dry = cv2.morphologyEx(visual_dry, cv2.MORPH_CLOSE, contour_kernel)
    _, pockets, sizes, _ = cv2.connectedComponentsWithStats((visual_dry == 0).astype("uint8"))
    small_pockets = sizes[:, cv2.CC_STAT_AREA] < 2048
    small_pockets[0] = False
    visual_dry[small_pockets[pockets]] = 255
    visual_smooth = cv2.GaussianBlur(visual_dry, (0, 0), 1.0)
    foam_shore = Image.fromarray(visual_smooth.copy())
    foam_draw = ImageDraw.Draw(foam_shore)
    for outline in outlines.get("water_below_overhangs", []):
        fill_polygon(foam_draw, outline, trace_scale, fill=0)
    feet = Image.new("L", visual_size)
    feet_draw = ImageDraw.Draw(feet)
    for prop in outlines["props"]:
        collision = prop.get("collision")
        if collision and prop.get("foam", True):
            fill_polygon(feet_draw, collision, trace_scale)

    visible_props = np.array(surfaced.resize(visual_size, Image.Resampling.LANCZOS))
    protect_red_wreck(painted, visible_props, outlines["red_wreck_details"], trace_scale)
    exclusions = np.maximum(visual_smooth, visible_props)

    wet = ((np.asarray(foam_shore) < 128) & (np.asarray(feet) < 128)).astype("uint8")
    distance = cv2.distanceTransform(wet, cv2.DIST_L2, cv2.DIST_MASK_PRECISE)
    distance = cv2.GaussianBlur(distance, (0, 0), .92) * (1672 / visual_size[0])
    # A square root encoding leaves more precision in the narrow foam bands.
    shore = np.round(np.sqrt(np.clip(distance / 128, 0, 1)) * 255).astype("uint8")
    steady_water = cv2.dilate(below_water, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (21, 21)))
    steady_water = cv2.GaussianBlur(steady_water, (0, 0), 2.0)
    Image.fromarray(np.dstack((shore, steady_water, exclusions))).save(OUTPUT / "water-mask.png", compress_level=6)
    return dry


def protect_red_wreck(image, props, outline, scale):
    """Extend the cutout mask to the warm, painted splinters and torn rigging."""
    points = parse_points(outline, scale)
    left = int(min(x for x, _ in points))
    top = int(min(y for _, y in points))
    right = int(max(x for x, _ in points)) + 1
    bottom = int(max(y for _, y in points)) + 1
    region = Image.new("L", (right - left, bottom - top))
    ImageDraw.Draw(region).polygon([(x - left, y - top) for x, y in points], fill=255)
    selection = np.asarray(region) > 0
    red, green, blue = np.moveaxis(image[top:bottom, left:right].astype("int16"), -1, 0)
    wood_and_cloth = (red >= blue + 4) & (red >= green) & selection
    kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5))
    expanded = cv2.dilate(wood_and_cloth.astype("uint8") * 255, kernel)
    props[top:bottom, left:right] = np.maximum(props[top:bottom, left:right], expanded)


def restore_baked_tiles(source, baked):
    """Put the original wreck paint back into the few existing tiles that changed."""
    selection = baked.point(lambda alpha: 255 if alpha else 0)
    for index in range(16):
        row, column = divmod(index, 4)
        width, height = TILE_SIZE
        bounds = (column * width, row * height, (column + 1) * width, (row + 1) * height)
        mask = selection.crop(bounds)
        if mask.getbbox() is None:
            continue
        tile_path = OUTPUT / "tiles" / f"{row}-{column}.png"
        with Image.open(tile_path) as tile:
            restored = Image.composite(source.crop(bounds), tile.convert("RGB"), mask)
        restored.save(tile_path, compress_level=4)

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
    parser.add_argument("--water-mask-only", action="store_true", help="Update the water mask using the existing navigation shoreline.")
    parser.add_argument("--restore-baked", action="store_true", help="Restore newly baked wrecks in the existing tiles.")
    args = parser.parse_args()
    with Image.open(args.harbor_master) as master:
        if master.size != SOURCE_SIZE:
            raise ValueError(f"Expected {SOURCE_SIZE[0]}×{SOURCE_SIZE[1]}, got {master.size}")
        source = master.convert("RGB")

    cv2.setNumThreads(3)
    outlines = json.loads(OUTLINES.read_text())
    if args.water_mask_only:
        with Image.open(OUTPUT / "coast.png") as coast:
            navigation = np.array(coast.getchannel("G"))
        surfaced, submerged, baked, _ = prepare_sprites(source, outlines["props"], save=False)
        prepare_coast(source, outlines, surfaced, submerged, navigation)
        if args.restore_baked:
            restore_baked_tiles(source, baked)
    else:
        surfaced, submerged, _, silhouettes = prepare_sprites(source, outlines["props"])
        land = prepare_coast(source, outlines, surfaced, submerged)
        write_tiles(clean_plate(source, silhouettes, land))
    repair_waterlines(outlines, OUTPUT)


if __name__ == "__main__":
    main()
