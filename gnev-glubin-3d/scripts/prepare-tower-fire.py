"""Bake tower fire with Pillow and NumPy.

Run from gnev-glubin-3d:
    python3 scripts/prepare-tower-fire.py visual-v2-public/visual-v2/day-cycle
"""
import argparse
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

WIDTH, HEIGHT = 224, 220
FRAME_WIDTH, FRAME_HEIGHT = 168, 165
COLS, ROWS = 12, 8
FRAME_COUNT = COLS * ROWS
TAU = np.pi * 2
Y, X = np.mgrid[:HEIGHT, :WIDTH].astype(np.float32)
RISE = 195 - Y
Z = np.maximum(0, RISE)
# Origins across the mouth, maximum reach, root width, cycle count, phase.
TONGUES = (
    (-17, 114, 22, 5, .15), (10, 126, 23, 7, .69),
    (-32, 75, 12, 6, .74), (31, 82, 13, 5, .34),
    (-7, 86, 17, 8, .39), (16, 94, 15, 6, .06),
)
PALETTES = {
    'day': (((169,38,10), (246,89,13), (255,157,30), (255,214,105), (255,242,181)), .48),
    'evening': (((183,41,9), (250,92,14), (255,160,29), (255,215,99), (255,243,173)), .69),
    'night': (((190,42,10), (255,94,15), (255,161,29), (255,217,96), (255,244,172)), .83),
}


def smooth(lo, hi, value):
    u = np.clip((value - lo) / (hi - lo), 0, 1)
    return u * u * (3 - 2 * u)


def fire(t, sparks):
    gust = 17 * np.sin(TAU * (2 * t - Z / 250))
    gust += 9 * np.sin(TAU * (3 * t + .17 - Z / 130))
    grain = (
        .55 * np.sin(X * .15 + Z * .22 - TAU * 9 * t)
        + .29 * np.sin(X * .39 - Z * .29 + TAU * 13 * t)
        + .16 * np.sin(X * .73 + Z * .63 - TAU * 19 * t)
    )
    field = np.zeros_like(X)
    for index, (root, height, width, rate, offset) in enumerate(TONGUES):
        age = (rate * t + offset) % 1
        life = np.sin(np.pi * age)
        reach = height * (.18 + .82 * age ** .72)
        along = Z / reach
        taper = np.maximum(.035, 1 - along) ** .68
        curl = np.sin(TAU * (age + index * .17) - along * 4.7)
        center = 98 + root * (1 - .34 * along)
        center += (gust + (11 + index) * curl) * np.minimum(1.3, along * 1.17)
        center += grain * smooth(10, 70, Z) * 5
        spread = width * taper * (.83 + .17 * np.sin(along * 15 - age * 10))
        body = np.exp(-((X - center) / (spread + 1.1)) ** 2 * 1.4)
        body *= smooth(-.12, .23, age) * smooth(0, .24, 1 - age)
        body *= 1 - smooth(.83, 1.025, along)
        field = field + body * (.84 + .2 * life)

    mouth = ((X - 98) / 55) ** 2 + ((Y - 187) / 12) ** 2
    floor = np.where(Y > 187, 1 - smooth(.7, 1.06, mouth), 1)
    root = np.exp(-((X - 98) / 37) ** 2 - ((RISE - 8) / 16) ** 2)
    root *= .8 + .11 * np.sin(TAU * 7 * t) + .09 * np.sin(TAU * 11 * t + .7)
    field = field + root * .74
    alpha = smooth(.13, .48, field * (1 + grain * .23)) * floor
    heat = (.30 * field + .25 * root + .15 * grain + .22 * np.exp(-Z / 28))
    heat -= .14 * smooth(40, 125, Z)
    heat = np.clip(heat, 0, 1)

    for offset, ox, speed, drift, size in sparks:
        age = (t + offset) % 1
        if age >= .32:
            continue
        life = age / .32
        sx = ox + drift * life + 8 * np.sin(life * 7 + ox)
        sy = 149 - speed * life
        radius = size * (1 - .61 * life)
        ember = np.exp(-(((X - sx) / radius) ** 2 + ((Y - sy) / (radius * 1.7)) ** 2))
        ember *= smooth(0, .09, life) * (1 - smooth(.50, 1, life))
        heat = np.where(ember > alpha, .38 + .47 * (1 - life), heat)
        alpha = np.maximum(alpha, ember * .77)

    soft = Image.fromarray(np.uint8(alpha * 255)).filter(ImageFilter.GaussianBlur(12))
    halo = np.asarray(soft, dtype=np.float32) / 255
    return alpha, heat, halo


def bake(destination):
    atlas_size = (COLS * FRAME_WIDTH, ROWS * FRAME_HEIGHT)
    sheets = {phase: Image.new('RGBA', atlas_size) for phase in PALETTES}
    rng = np.random.default_rng(42)
    sparks = list(zip(rng.random(29), rng.uniform(64, 133, 29),
                      rng.uniform(54, 118, 29), rng.uniform(-39, 39, 29),
                      rng.uniform(.72, 2.45, 29)))
    for index in range(FRAME_COUNT):
        t = index / FRAME_COUNT
        alpha, heat, halo = fire(t, sparks)
        for phase, (palette, strength) in PALETTES.items():
            color = np.stack([
                np.interp(heat, (0, .24, .45, .71, 1), channel)
                for channel in zip(*palette)
            ], axis=-1)
            glow = halo * strength * (1 - alpha)
            total = alpha + glow
            rgb = (color * alpha[..., None] + np.array((248, 105, 23)) * glow[..., None])
            rgb /= np.maximum(total[..., None], 1e-6)
            frame = np.dstack((rgb, total * 255)).clip(0, 255).astype(np.uint8)
            sprite = Image.fromarray(frame).resize((FRAME_WIDTH, FRAME_HEIGHT), Image.Resampling.LANCZOS)
            sheets[phase].paste(sprite, ((index % COLS) * FRAME_WIDTH, (index // COLS) * FRAME_HEIGHT))

    for phase, atlas in sheets.items():
        path = destination / phase / 'sprites' / 'tower-fire.webp'
        path.parent.mkdir(parents=True, exist_ok=True)
        atlas.save(path, quality=86, method=5)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('destination', type=Path, help='directory containing the day-cycle phases')
    bake(parser.parse_args().destination)
