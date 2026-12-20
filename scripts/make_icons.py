"""Generate PWA icons: a running track (orange) with a cadence line (mint) on deep green."""
import os
from PIL import Image, ImageDraw

OUT = os.path.join(os.path.dirname(__file__), '..', 'public', 'icons')
DEEP, ORANGE, MINT = (20, 33, 31), (232, 98, 44), (59, 179, 154)


def icon(size, maskable=False):
    S = size * 4
    im = Image.new('RGB', (S, S), DEEP)
    d = ImageDraw.Draw(im)
    sc = 0.72 if maskable else 1.0
    c = S / 2
    w, h, lw = S * 0.70 * sc, S * 0.46 * sc, int(S * 0.07 * sc)
    box = [c - w / 2, c - h / 2, c + w / 2, c + h / 2]
    d.rounded_rectangle(box, radius=h / 2, outline=ORANGE, width=lw)
    # a short cadence trace inside the track
    xs = [c - w * 0.28 + i * w * 0.08 for i in range(8)]
    ys = [c + (h * 0.12 if i % 2 else -h * 0.12) * (1 if i not in (0, 7) else 0) for i in range(8)]
    d.line(list(zip(xs, ys)), fill=MINT, width=int(S * 0.035 * sc), joint='curve')
    return im.resize((size, size), Image.LANCZOS)


os.makedirs(OUT, exist_ok=True)
for s in (192, 512):
    icon(s).save(os.path.join(OUT, f'icon-{s}.png'))
    icon(s, True).save(os.path.join(OUT, f'icon-maskable-{s}.png'))
icon(180).save(os.path.join(OUT, 'apple-touch-icon.png'))
icon(64).save(os.path.join(OUT, 'favicon.png'))
print('icons written')
