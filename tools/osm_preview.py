import json, sys
from PIL import Image, ImageDraw
d = json.load(open(sys.argv[1])); S = 0.6; W = 1200
im = Image.new('RGB', (W, W), (235, 232, 225)); g = ImageDraw.Draw(im)
P = lambda p: [((x + 1000) * S, (1000 - y) * S) for x, y in p]
col = {'park': (170, 205, 140), 'forest': (110, 160, 100), 'water': (120, 170, 200), 'cemetery': (190, 200, 170), 'pitch': (150, 200, 150), 'paved': (210, 205, 195), 'school': (225, 215, 190), 'worship': (220, 200, 180)}
for a in d['areas']:
    if len(a['p']) > 2: g.polygon(P(a['p']), fill=col[a['k']])
for r in d['roads']:
    w = {'motorway': 5, 'trunk': 5, 'primary': 4, 'secondary': 3, 'tertiary': 2, 'residential': 1, 'unclassified': 1, 'service': 1}.get(r['hw'], 0)
    if w and len(r['p']) > 1: g.line(P(r['p']), fill=(120, 120, 125) if r['hw'] != 'motorway' else (200, 90, 60), width=w)
for b in d['buildings']:
    c = (60, 60, 70) if b['h'] else (150, 140, 160)
    g.polygon(P(b['p']), fill=c)
for w in d['water']: g.line(P(w['line']), fill=(60, 120, 200), width=3)
im.save(sys.argv[2])
