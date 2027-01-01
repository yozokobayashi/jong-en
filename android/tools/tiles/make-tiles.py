#!/usr/bin/env python3
"""綺麗な牌の絵(37面)を部品から組み立て、index.html に data URI で埋め込む。
    python3 android/tools/tiles/make-tiles.py <YujiSyuku-Regular.ttf> [確認用.png]
部品(このフォルダの PNG)は Codex の生成物。漢字は Yuji Syuku(SIL OFL 1.1, The Yuji Project Authors)。個数は下の表だけで決まる。"""
import base64, io, re, sys
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont
here = Path(__file__).resolve().parent
W, H, S = 120, 164, 2                      # 1面の大きさと、描くときの倍率
part = {p.stem: Image.open(p).convert('RGBA') for p in here.glob('*.png')}
INK, RED, GREEN = '#1d2a3f', '#b8321f', '#1f6b45'
b, g, r = 'pinb', 'ping', 'pinr'
# 筒子: (x%, y%, 部品) と直径%(幅に対する)
PIN = {
 2: (47, [(50, 27, g), (50, 73, b)]),
 3: (40, [(25, 19, b), (50, 50, r), (75, 81, g)]),
 4: (41, [(27, 26, b), (73, 26, g), (27, 74, g), (73, 74, b)]),
 5: (36, [(24, 20, b), (76, 20, g), (50, 50, r), (24, 80, g), (76, 80, b)]),
 6: (36, [(28, 18, g), (72, 18, g), (28, 53, r), (72, 53, r), (28, 82, r), (72, 82, r)]),
 7: (29, [(20, 13, g), (50, 23, g), (80, 33, g), (30, 62, r), (70, 62, r), (30, 86, r), (70, 86, r)]),
 8: (29, [(30, 13, b), (70, 13, b), (30, 37.7, b), (70, 37.7, b), (30, 62.3, b), (70, 62.3, b), (30, 87, b), (70, 87, b)]),
 9: (29, [(x, y, c) for y, c in ((17, g), (50, r), (83, b)) for x in (19, 50, 81)]),
}
G, R = 'soug', 'sour'
# 索子: 竹の高さ% と (x%, y%, 部品, 傾き)
SOU = {
 2: (41, [(50, 27, G, 0), (50, 73, G, 0)]),
 3: (41, [(50, 27, G, 0), (28, 73, G, 0), (72, 73, G, 0)]),
 4: (41, [(28, 27, G, 0), (72, 27, G, 0), (28, 73, G, 0), (72, 73, G, 0)]),
 5: (38, [(22, 26, G, 0), (78, 26, G, 0), (50, 50, R, 0), (22, 74, G, 0), (78, 74, G, 0)]),
 6: (41, [(x, y, G, 0) for y in (27, 73) for x in (21, 50, 79)]),
 7: (28, [(50, 18, R, 0)] + [(x, y, G, 0) for y in (50, 81) for x in (21, 50, 79)]),
 8: (38, [(14, 27, G, 0), (86, 27, G, 0), (37, 27, G, -32), (63, 27, G, 32),
          (14, 73, G, 0), (86, 73, G, 0), (37, 73, G, 32), (63, 73, G, -32)]),
 9: (28, [(x, y, c, 0) for y in (18, 50, 82) for x, c in ((21, G), (50, R), (79, G))]),
}
font = lambda px: ImageFont.truetype(sys.argv[1], px)

def put(im, name, x, y, w=None, h=None, rot=0, fat=1):
    p = part[name]
    k = w * W * S / 100 / p.width if w else h * H * S / 100 / p.height
    p = p.resize((round(p.width * k * fat), round(p.height * k)), Image.LANCZOS)
    if rot: p = p.rotate(rot, Image.BICUBIC, expand=True)
    im.alpha_composite(p, (round(x * W * S / 100 - p.width / 2), round(y * H * S / 100 - p.height / 2)))

def glyph(im, ch, cy, size, color, bold=1.6):
    d = ImageDraw.Draw(im); f = font(round(size * W * S / 100)); bw = round(bold * S)
    l, t, rr, bb = d.textbbox((0, 0), ch, font=f, stroke_width=bw)
    d.text((W * S / 2 - (l + rr) / 2, cy * H * S / 100 - (t + bb) / 2), ch, font=f, fill=color, stroke_width=bw, stroke_fill=color)

def face(k):                               # 0〜33=種類、34〜36=赤の五萬・五筒・五索
    im = Image.new('RGBA', (W * S, H * S), (0, 0, 0, 0))
    red = k > 33
    if red: k = (4, 13, 22)[k - 34]
    n = k % 9 + 1
    if k < 9:
        glyph(im, '一二三四五六七八九'[n - 1], 25, 64, RED if red else INK, 1.6)
        glyph(im, '萬', 74, 68, RED, .6)
    elif k < 18:
        if n == 1: put(im, 'pin1', 50, 50, w=88)
        else:
            for x, y, c in PIN[n][1]: put(im, r if red else c, x, y, w=PIN[n][0])
    elif k < 27:
        if n == 1: put(im, 'sou1', 50, 50, h=92)
        else:
            for x, y, c, a in SOU[n][1]: put(im, R if red else c, x, y, h=SOU[n][0], rot=a, fat=1.12 if n == 8 else 1.3)
    elif k < 31: glyph(im, '東南西北'[k - 27], 50, 98, INK, 2)
    elif k == 31: put(im, 'haku', 50, 50, h=88)
    else: glyph(im, '發中'[k - 32], 50, 98, GREEN if k == 32 else RED, .7 if k == 32 else 2)
    return im.resize((W, H), Image.LANCZOS)

COLS = 10
sheet = Image.new('RGBA', (W * COLS, H * 4), (0, 0, 0, 0))
for k in range(37): sheet.paste(face(k), (k % COLS * W, k // COLS * H))
if len(sys.argv) > 2:
    bg = Image.new('RGBA', sheet.size, '#fbf7ea'); bg.alpha_composite(sheet); bg.save(sys.argv[2])
buf = io.BytesIO(); sheet.save(buf, 'WEBP', quality=80, alpha_quality=90, method=6)
uri = 'data:image/webp;base64,' + base64.b64encode(buf.getvalue()).decode()
html = here.parents[2] / 'index.html'
text = html.read_text('utf8')
new, c = re.subn(r'(/\*TILE_ART\*/background-image:url\()[^)]*(\))', lambda m: m[1] + uri + m[2], text)
print(f'絵 {len(buf.getvalue())} バイト、置き換え {c} か所')
if c: html.write_text(new, 'utf8')
