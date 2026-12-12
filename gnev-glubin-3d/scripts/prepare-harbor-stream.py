"""Bake the lion fountain from pristine Visual V2 tiles with Pillow and NumPy.

Usage: python3 scripts/prepare-harbor-stream.py ORIGINAL_ASSET_ROOT visual-v2-public/visual-v2
"""
import argparse
from pathlib import Path

import numpy as np
from PIL import Image

# Full-resolution map coordinates. Each stream has a centerline and a painted half-width.
X, Y, WIDTH, HEIGHT = 5904, 544, 1152, 1136
FRAME_WIDTH, FRAME_HEIGHT, COLS, ROWS = 320, 316, 12, 10
TAU = np.pi * 2
PHASES = ('day', 'evening', 'night')
STREAMS = (
    (((6980, 564, 19), (6959, 600, 17), (6945, 637, 15), (6934, 673, 14), (6924, 720, 16)), 4, .52),
    (((6826, 750, 13), (6790, 763, 19), (6766, 780, 19), (6750, 806, 18), (6739, 837, 21)), 4, .52),
    (((6770, 844, 15), (6690, 837, 17), (6615, 839, 19), (6564, 849, 19), (6522, 873, 20),
      (6493, 909, 21), (6467, 952, 23), (6443, 994, 22), (6412, 1031, 25)), 5, .47),
    (((6430, 1026, 17), (6390, 1045, 25), (6361, 1075, 29), (6341, 1111, 29),
      (6324, 1150, 30), (6307, 1196, 32)), 6, .54),
    (((6393, 1038, 11), (6330, 1054, 13), (6283, 1085, 14), (6260, 1128, 13),
      (6247, 1170, 13), (6232, 1223, 11), (6220, 1277, 10), (6208, 1330, 10), (6189, 1382, 12)), 5, .38),
    (((6320, 1184, 22), (6292, 1214, 24), (6268, 1253, 24), (6248, 1302, 23),
      (6224, 1355, 24), (6197, 1389, 26), (6172, 1426, 25), (6155, 1473, 23),
      (6142, 1520, 21), (6131, 1579, 20), (6120, 1632, 24)), 7, .56),
)
# Impact center, ellipse axes, tilt, and strength; the pool waves stay behind its stone lip.
POOLS = (
    (6920, 724, 94, 37, -.035, .46),
    (6743, 842, 66, 20, -.04, .40),
    (6085, 1636, 151, 34, -.09, .43),
)


def smooth(low, high, value):
    u = np.clip((value - low) / (high - low), 0, 1)
    return u * u * (3 - 2 * u)


def stream_field(x, y, points):
    nearest = np.full(x.shape, np.inf, dtype=np.float32)
    edge = np.zeros_like(x)
    along = np.zeros_like(x)
    across = np.zeros_like(x)
    length = 0
    for (ax, ay, aw), (bx, by, bw) in zip(points, points[1:]):
        dx, dy = bx - ax, by - ay
        distance = np.hypot(dx, dy)
        position = ((x - ax) * dx + (y - ay) * dy) / distance**2
        t = np.clip(position, 0, 1)
        radial = np.hypot(x - ax - t * dx, y - ay - t * dy)
        width = aw + t * (bw - aw)
        normalized = radial / width
        replace = normalized < nearest
        nearest = np.where(replace, normalized, nearest)
        along = np.where(replace, length + position * distance, along)
        across = np.where(replace, ((x - ax) * dy - (y - ay) * dx) / distance / width, across)
        edge = np.where(replace, 1 - smooth(.62, 1.24, normalized), edge)
        length += distance
    edge *= smooth(-5, 11, along) * (1 - smooth(length - 14, length + 8, along))
    return edge, along, across


def pool_field(x, y, cx, cy, rx, ry, tilt):
    nx = (x - cx) / rx
    ny = (y - cy - tilt * (x - cx)) / ry
    radius = np.hypot(nx, ny)
    angle = np.arctan2(ny, nx)
    return (1 - smooth(.68, 1.02, radius)), radius, angle


def water_mask(rgb):
    r, g, b = np.moveaxis(rgb.astype(np.float32), -1, 0)
    # The day palette separates cyan water from ochre sculpture and violet rock.
    return smooth(-1, 23, np.minimum(g - r, b - r)) * smooth(40, 100, g)


def render_atlas(day, footprint, streams, pools, output):
    resize = lambda layer: np.asarray(Image.fromarray(layer).resize(
        (FRAME_WIDTH, FRAME_HEIGHT), Image.Resampling.BOX))
    paint = resize(water_mask(day))
    # Fade the new glints along the original painted edges of the water.
    streams = [(resize(edge) * (.16 + .84 * paint), resize(along), resize(across), rate, gain)
               for (edge, along, across), (_, rate, gain) in zip(streams, STREAMS)]
    pools = [(resize(edge) * (.16 + .84 * paint), resize(radius), resize(angle), gain)
             for (edge, radius, angle), (*_, gain) in zip(pools, POOLS)]
    yy, xx = np.mgrid[:FRAME_HEIGHT, :FRAME_WIDTH].astype(np.float32)
    xx = X + (xx + .5) * WIDTH / FRAME_WIDTH
    yy = Y + (yy + .5) * HEIGHT / FRAME_HEIGHT
    random = np.random.default_rng(116)
    droplets = [(*center, *values) for center, count in (((6113, 1624), 35), ((6922, 722), 10), ((6743, 839), 9))
                for values in zip(random.random(count), random.uniform(-1, 1, count),
                                  random.uniform(.45, 1, count), random.uniform(2.4, 4.6, count))]
    atlas = Image.new('L', (FRAME_WIDTH * COLS, FRAME_HEIGHT * ROWS))
    footprint = resize(footprint)
    for index in range(COLS * ROWS):
        t = index / (COLS * ROWS)
        frame = np.zeros_like(xx)
        for branch, (edge, along, across, rate, gain) in enumerate(streams):
            flow = along * (.048 + .003 * branch)
            weave = np.sin(across * 11 + along * .034 + branch)
            # Traveling ribbons with different widths and speeds break up the white sheet.
            broad = .5 + .5 * np.sin(flow - TAU * rate * t + .8 * weave)
            quick = .5 + .5 * np.sin(flow * 1.92 - TAU * (rate + 3) * t + across * 8)
            filament = (.5 + .5 * np.sin(across * 19 + weave + np.sin(flow - TAU * rate * t)))**3
            crest = smooth(.36, .88, broad * .67 + quick * .33)
            frame = np.maximum(frame, edge * gain * (.12 + .47 * crest + .42 * filament * broad))
        for edge, radius, angle, gain in pools:
            ring = .5 + .5 * np.sin(TAU * (radius * 3.7 - 3 * t) + np.sin(angle * 3) * .68)
            broken = .52 + .48 * np.sin(angle * 5 + radius * 9 - TAU * t)**2
            foam = gain * edge * (ring**5 * broken * smooth(.09, .29, radius)
                                  + .31 * np.exp(-radius**2 * 68) * (.65 + .35 * np.sin(TAU * 7 * t)))
            frame = np.maximum(frame, foam)
        for cx, cy, offset, drift, speed, size in droplets:
            age = (t + offset) % 1
            if age > .31:
                continue
            life = age / .31
            distance = 1 - (2 * life - 1)**2
            reach = 97 if cy > 1500 else 28
            px = cx + drift * reach * (.14 + life * .75) - reach * .18 * life
            py = cy - distance * speed * reach
            dot = np.exp(-((xx - px)**2 + (yy - py)**2) / size**2)
            frame = np.maximum(frame, .63 * dot * np.sin(np.pi * life) * footprint)
        tile = Image.fromarray(np.uint8(np.clip(frame, 0, 1) * 255 + .5))
        atlas.paste(tile, (index % COLS * FRAME_WIDTH, index // COLS * FRAME_HEIGHT))
    atlas.save(output, lossless=True, method=6)


def tile_path(phase, row):
    return Path(f'tiles/{row}-3.png' if phase == 'day' else f'day-cycle/{phase}/tiles/{row}-3.webp')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', type=Path)
    parser.add_argument('target', type=Path)
    args = parser.parse_args()
    if args.source.resolve() == args.target.resolve():
        parser.error('source must contain the pristine tiles in a separate directory')
    ys, xs = np.mgrid[Y:Y + HEIGHT, X:X + WIDTH].astype(np.float32)
    streams = [stream_field(xs, ys, points) for points, _, _ in STREAMS]
    pools = [pool_field(xs, ys, *pool[:-1]) for pool in POOLS]
    stream_mask = np.maximum.reduce([edge for edge, *_ in streams])
    pool_mask = np.maximum.reduce([edge for edge, *_ in pools])
    region = (X - 5760, Y, X + WIDTH - 5760, Y + HEIGHT)
    for phase in PHASES:
        column = Image.new('RGB', (1920, 2160))
        for row in (0, 1):
            column.paste(Image.open(args.source / tile_path(phase, row)), (0, row * 1080))
        original = np.asarray(column.crop(region))
        if phase == 'day':
            paint = water_mask(original)
            spray = np.maximum(paint, smooth(.80, .99, pool_mask) * .5)
            atlas_path = args.target / 'sprites/harbor-stream.webp'
            atlas_path.parent.mkdir(parents=True, exist_ok=True)
            render_atlas(original, spray, streams, pools, atlas_path)
        # Preserve readable water in the base tiles with calmer highlights for the sprite to replace.
        brightness = smooth(78, 222, np.max(original, axis=-1))
        shade = paint * brightness * np.maximum(.33 * stream_mask, .26 * pool_mask)
        rgb = original * (1 - shade[..., None])
        column.paste(Image.fromarray(np.uint8(rgb + .5)), region[:2])
        for row in (0, 1):
            path = args.target / tile_path(phase, row)
            path.parent.mkdir(parents=True, exist_ok=True)
            tile = column.crop((0, row * 1080, 1920, (row + 1) * 1080))
            options = {'optimize': True} if phase == 'day' else {'lossless': True, 'method': 6}
            tile.save(path, **options)


if __name__ == '__main__':
    main()
