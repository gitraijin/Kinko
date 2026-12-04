"""
Generates all Kinko app icons from one geometric definition.

    python3 scripts/generate-icons.py

Mark: Kinko (金庫, "vault") is a safe in gold: a rounded body with two
hinges and corner bolts, a round door and a five-spoke handle wheel. Geometry lives in a 100x100 box; the in-app
BrandMark (src/components/BrandMark.tsx) draws the same numbers.

Outputs (assets/images/): icon.png, android-icon-foreground.png,
android-icon-monochrome.png, splash-icon.png, favicon.png. Requires Pillow.
"""
import math
from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "assets" / "images"
SS = 4

BG = (14, 11, 7)            # #0E0B07
GOLD = (242, 181, 68)       # #F2B544
PALE = (255, 220, 150)      # #FFDC96 dots
WHITE = (255, 255, 255)

BODY_HALF, BODY_CORNER, BODY_W = 42, 16, 7     # safe body: rounded square outline
DOOR_R, DOOR_W = 27, 5                        # round door
HINGE_X, HINGE_Y, HINGE_H, HINGE_W = -42, 18, 12, 7
DOTS_R, DOTS_N, DOT_R = 34.5, 4, 2.4          # bolts in the corners
HUB_R = 7
SPOKE_LEN, SPOKE_W, KNOB_R = 18, 4.5, 4.2
SPOKES = (-90, -18, 54, 126, 198)             # five-spoke handle wheel


def draw_mark(size, scale, color, dots, bg=None):
    s = size * SS
    img = Image.new("RGBA", (s, s), bg + (255,) if bg else (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    k = s / 100 * scale
    c = s / 2

    def P(x, y):
        return (c + x * k, c + y * k)

    def circle(cx, cy, r, fill=None, outline=None, width=0):
        d.ellipse([*P(cx - r, cy - r), *P(cx + r, cy + r)], fill=fill, outline=outline, width=int(width * k))

    h = BODY_HALF
    d.rounded_rectangle([*P(-h, -h), *P(h, h)], radius=BODY_CORNER * k, outline=color, width=int(BODY_W * k))
    for sy in (-1, 1):
        y = sy * HINGE_Y
        d.rounded_rectangle([*P(HINGE_X - HINGE_W / 2 - 3, y - HINGE_H / 2), *P(HINGE_X + HINGE_W / 2, y + HINGE_H / 2)], radius=2 * k, fill=color)
    circle(0, 0, DOOR_R, outline=color, width=DOOR_W)
    for i in range(DOTS_N):
        a = math.radians(45 + i * 90)
        r = DOTS_R / math.cos(math.radians(45)) * 0.72
        circle(r * math.cos(a), r * math.sin(a), DOT_R, fill=dots)
    for deg in SPOKES:
        a = math.radians(deg)
        x, y = SPOKE_LEN * math.cos(a), SPOKE_LEN * math.sin(a)
        d.line([c, c, c + x * k, c + y * k], fill=color, width=int(SPOKE_W * k))
        circle(x, y, KNOB_R, fill=color)
    circle(0, 0, HUB_R, fill=color)
    return img.resize((size, size), Image.LANCZOS)


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    draw_mark(1024, 0.72, GOLD, PALE, BG).save(OUT / "icon.png")
    # Adaptive icons: everything inside the 66 % safe zone.
    draw_mark(1024, 0.56, GOLD, PALE).save(OUT / "android-icon-foreground.png")
    draw_mark(1024, 0.56, WHITE, WHITE).save(OUT / "android-icon-monochrome.png")
    draw_mark(512, 0.95, GOLD, PALE).save(OUT / "splash-icon.png")
    draw_mark(48, 0.9, GOLD, PALE, BG).save(OUT / "favicon.png")
    print("icons written to", OUT)


if __name__ == "__main__":
    main()
