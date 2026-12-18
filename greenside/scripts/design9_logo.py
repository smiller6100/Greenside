# DESIGN9 — derive the palette-matched GS2 wordmarks from the approved public/gs2-logo.png (shape unchanged):
# letters -> navy (Coastal) / white (Apex); the "2", swoosh and cup -> secondary blue / periwinkle; flag -> sky.
# The dark-green glow halo is removed so the mark sits on Coastal and Apex surfaces. Run from greenside/:
#   python3 scripts/design9_logo.py
from PIL import Image, ImageFilter
import colorsys
im = Image.open('public/gs2-logo.png').convert('RGBA')
W, H = im.size; src = im.load()
def ss(x, a, b):
    if x <= a: return 0.0
    if x >= b: return 1.0
    t = (x - a) / (b - a); return t * t * (3 - 2 * t)
cls = Image.new('L', (W, H)); alpha = Image.new('L', (W, H)); C = cls.load(); A = alpha.load()
for y in range(H):
    for x in range(W):
        r, g, b, a = src[x, y]
        if a < 8: continue
        h, l, s = colorsys.rgb_to_hls(r / 255, g / 255, b / 255); h *= 360
        if 35 <= h < 62 and s > 0.5 and l > 0.3: C[x, y] = 3; k = ss(l, 0.25, 0.42)
        elif 62 <= h <= 130 and s > 0.35 and l > 0.18: C[x, y] = 2; k = ss(l, 0.16, 0.32)
        else: C[x, y] = 1; k = ss(l, 0.22, 0.48) * (1.0 if s < 0.5 else 0.6)
        A[x, y] = int(a * k)
alpha = alpha.filter(ImageFilter.MaxFilter(7)).filter(ImageFilter.MinFilter(7)).filter(ImageFilter.GaussianBlur(0.8))
cls = cls.filter(ImageFilter.ModeFilter(7))
def make(letter, accent, flag, name):
    out = Image.new('RGBA', (W, H), (0, 0, 0, 0)); o = out.load(); A2 = alpha.load(); C2 = cls.load()
    pal = {1: letter, 2: accent, 3: flag}
    for y in range(H):
        for x in range(W):
            al = A2[x, y]
            if al > 6: c = pal.get(C2[x, y], letter); o[x, y] = (c[0], c[1], c[2], al)
    out = out.crop(out.getbbox())
    w = 720; out = out.resize((w, round(out.height * w / out.width)), Image.LANCZOS)
    out.save('public/' + name, optimize=True); print(name, out.size)
make((20, 38, 64), (55, 105, 160), (119, 182, 255), 'gs2-logo-coastal.png')
make((255, 255, 255), (145, 170, 255), (145, 170, 255), 'gs2-logo-apex.png')
