# osm.json (from osm_parse.py) -> compact, clipped data.json for the diorama page.
import sys, json, math, hashlib

HALF = 1000.0
src = json.load(open(sys.argv[1]))
out_path = sys.argv[2]

def h01(*a):
    return int(hashlib.md5(repr(a).encode()).hexdigest()[:8], 16) / 0xffffffff

def area(p):
    return 0.5 * sum(p[i][0] * p[i - 1][1] - p[i - 1][0] * p[i][1] for i in range(len(p)))

def centroid(p):
    return (sum(x for x, _ in p) / len(p), sum(y for _, y in p) / len(p))

def inside(pt, poly):
    x, y = pt; c = False; j = len(poly) - 1
    for i in range(len(poly)):
        xi, yi = poly[i]; xj, yj = poly[j]
        if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / (yj - yi) + xi: c = not c
        j = i
    return c

def clip_poly(p, H=HALF):
    # Sutherland-Hodgman against the square [-H, H]^2
    def clip(pts, inside_fn, inter):
        res = []
        for i in range(len(pts)):
            a, b = pts[i - 1], pts[i]
            ia, ib = inside_fn(a), inside_fn(b)
            if ib:
                if not ia: res.append(inter(a, b))
                res.append(b)
            elif ia: res.append(inter(a, b))
        return res
    def ix(a, b, X):
        t = (X - a[0]) / (b[0] - a[0]); return (X, a[1] + t * (b[1] - a[1]))
    def iy(a, b, Y):
        t = (Y - a[1]) / (b[1] - a[1]); return (a[0] + t * (b[0] - a[0]), Y)
    for fn, it in [(lambda q: q[0] >= -H, lambda a, b: ix(a, b, -H)), (lambda q: q[0] <= H, lambda a, b: ix(a, b, H)),
                   (lambda q: q[1] >= -H, lambda a, b: iy(a, b, -H)), (lambda q: q[1] <= H, lambda a, b: iy(a, b, H))]:
        if not p: break
        p = clip(p, fn, it)
    return p

def clip_line(p, H=HALF):
    # Liang-Barsky per segment, returns list of pieces
    pieces, cur = [], []
    for i in range(len(p) - 1):
        (x0, y0), (x1, y1) = p[i], p[i + 1]
        dx, dy = x1 - x0, y1 - y0
        t0, t1, ok = 0.0, 1.0, True
        for pp, q in ((-dx, x0 + H), (dx, H - x0), (-dy, y0 + H), (dy, H - y0)):
            if pp == 0:
                if q < 0: ok = False; break
            else:
                r = q / pp
                if pp < 0: t0 = max(t0, r)
                else: t1 = min(t1, r)
        if not ok or t0 > t1:
            if len(cur) > 1: pieces.append(cur)
            cur = []; continue
        a = (x0 + t0 * dx, y0 + t0 * dy); b = (x0 + t1 * dx, y0 + t1 * dy)
        if not cur: cur = [a]
        cur.append(b)
        if t1 < 1:
            pieces.append(cur); cur = []
    if len(cur) > 1: pieces.append(cur)
    return pieces

def flat(p): return [round(v * 10) for xy in p for v in xy]   # decimetres

# ---------------- buildings ----------------
B = src['buildings']
parts = [b for b in B if b['part']]
part_c = [centroid(b['p']) for b in parts]
KIND = {'house': 0, 'detached': 0, 'terrace': 0, 'apartments': 2, 'residential': 2, 'dormitory': 2, 'hotel': 2,
        'commercial': 1, 'office': 1, 'retail': 1, 'industrial': 1, 'warehouse': 1, 'school': 1, 'university': 1, 'hospital': 1, 'public': 1, 'government': 1,
        'temple': 5, 'shrine': 5, 'roof': 3, 'garage': 3, 'garages': 3, 'shed': 3, 'parking': 1, 'construction': 1}
GATES = {'三解脱門', '増上寺大門'}
blds = []
skipped = {'tower': 0, 'outline': 0, 'tiny': 0}
for i, b in enumerate(B):
    p = b['p']
    cx, cy = centroid(p)
    if math.hypot(cx, cy) < 62 and b['name'] != '東京タワー':
        skipped['tower'] += 1; continue
    if b['name'] == '東京タワー' and b['h'] and b['h'] > 100: skipped['tower'] += 1; continue
    if not b['part'] and any(inside(c, p) for c in part_c):
        skipped['outline'] += 1; continue
    q = clip_poly(p)
    if len(q) < 3 or abs(area(q)) < 6: skipped['tiny'] += 1; continue
    if area(q) < 0: q = q[::-1]
    A = abs(area(q))
    kind = KIND.get(b['b'], -1)
    if b['name'] in GATES: kind = 6
    if b['name'] == '大殿': kind = 5
    r = h01(i, round(cx), round(cy))
    h, mh, lv = b['h'], b['mh'], b['lv']
    if h is None and lv: h = lv * 3.4 + 1.5
    est = h is None
    if est:
        if kind == 0: fl = 2 + (r > 0.6)
        elif kind == 5: fl = None; h = 7 + min(10, A / 120)
        elif kind == 6: fl = None; h = 9
        elif kind == 3: fl = None; h = 3.5
        else:
            if A < 70: fl = 2 + round(r)
            elif A < 200: fl = 3 + round(r * 2)
            elif A < 600: fl = 4 + round(r * 5)
            elif A < 2000: fl = 6 + round(r * 8)
            else: fl = 8 + round(r * 10)
            if kind == 2: fl += 1
        if fl: h = fl * 3.3 + 1.0
    if kind == -1:
        kind = 0 if (A < 160 and h < 11) else (4 if h >= 90 else (1 if (A > 500 or r > 0.55) else 2))
    if kind in (1, 2) and h >= 110: kind = 4
    if kind == 3 and mh is None: mh = max(0, h - 1.2) if b['b'] == 'roof' else None
    blds.append([flat(q), round(h, 1), round(mh or 0, 1), kind, 1 if est else 0, b['col'] or '', b['name'] or ''])

# ---------------- roads ----------------
RC = {'motorway': 0, 'motorway_link': 1, 'trunk': 2, 'trunk_link': 3, 'primary': 4, 'primary_link': 5, 'secondary': 6, 'secondary_link': 7,
      'tertiary': 8, 'tertiary_link': 9, 'unclassified': 10, 'residential': 11, 'service': 12, 'living_street': 11,
      'pedestrian': 13, 'footway': 14, 'path': 14, 'cycleway': 14, 'steps': 15, 'track': 14}
roads = []
for r in src['roads']:
    c = RC.get(r['hw'])
    if c is None or len(r['p']) < 2: continue
    tunnel = 1 if r['tunnel'] in ('yes', 'building_passage', 'covered') else 0
    if tunnel and c > 1: continue
    bridge = 1 if r['bridge'] else 0
    layer = int(r['layer'] or 0)
    ow = 1 if r['oneway'] in ('yes', 'true', '1') else (-1 if r['oneway'] == '-1' else 0)
    if c <= 1 and r['oneway'] is None: ow = 1
    for piece in clip_line(r['p']):
        roads.append([c, flat(piece), bridge, tunnel, layer, ow, int(r['lanes'] or 0), r['name'] or ''])
    if r['area'] and c == 13:
        q = clip_poly(r['p'])
        if len(q) > 2: roads.append([16, flat(q), 0, 0, 0, 0, 0, ''])

# ---------------- areas / water / rail / trees ----------------
AK = {'park': 0, 'forest': 1, 'water': 2, 'cemetery': 3, 'pitch': 4, 'paved': 5, 'school': 6, 'worship': 7}
areas = []
for a in src['areas']:
    q = clip_poly(a['p'])
    if len(q) > 2: areas.append([AK[a['k']], flat(q), a['name'] or ''])
# order: big first so small ones draw on top
areas.sort(key=lambda a: -abs(area([(a[1][i] / 10, a[1][i + 1] / 10) for i in range(0, len(a[1]), 2)])))
water = []
for w in src['water']:
    if w['tunnel']: continue
    for piece in clip_line(w['line']): water.append([0 if w['k'] == 'river' else 1, flat(piece)])
rail = []
for r in src['rail']:
    if r['tunnel'] or r['k'] == 'subway': continue
    for piece in clip_line(r['p']): rail.append([r['k'], flat(piece), 1 if r['bridge'] else 0, int(r['layer'] or 0)])
trees = [flat([t]) for t in src['trees'] if abs(t[0]) < HALF and abs(t[1]) < HALF]
rows = []
for tr in src['tree_rows']:
    for piece in clip_line(tr): rows.append(flat(piece))

# river chain (Furukawa) for terrain carving: order segments into one polyline
segs = [w['line'] for w in src['water'] if w['k'] == 'river' and not w['tunnel']]
chain = segs.pop(0)[:]
while segs:
    for i, s in enumerate(segs):
        if s[0] == chain[-1]: chain += s[1:]
        elif s[-1] == chain[0]: chain = s + chain[1:]
        elif s[-1] == chain[-1]: chain += s[::-1][1:]
        elif s[0] == chain[0]: chain = s[::-1] + chain[1:]
        else: continue
        segs.pop(i); break
    else:
        break

data = {'attribution': '© OpenStreetMap contributors (ODbL)', 'scale': 0.1,
        'buildings': blds, 'roads': roads, 'areas': areas, 'water': water, 'rail': rail, 'trees': trees, 'rows': rows,
        'river': flat(chain)}
json.dump(data, open(out_path, 'w'), ensure_ascii=False, separators=(',', ':'))
import os
print('buildings', len(blds), skipped, 'roads', len(roads), 'areas', len(areas), 'water', len(water), 'rail', len(rail), 'trees', len(trees), 'rows', len(rows), 'river pts', len(chain), 'size', os.path.getsize(out_path) // 1024, 'KB')
print('tallest', sorted([(b[1], b[6]) for b in blds], reverse=True)[:12])
print('kinds', {k: sum(1 for b in blds if b[3] == k) for k in range(7)}, 'estimated', sum(b[4] for b in blds))

# ---------------- road graph (vehicular), split at shared OSM nodes ----------------
VEH = {k: v for k, v in RC.items() if v <= 12}
DEF_LANES = [2, 1, 3, 1, 2, 1, 1, 1, 1, 1, 1, 1, 1]
ways = [r for r in src['roads'] if r['hw'] in VEH and len(r['ids']) > 1]
use = {}
for r in ways:
    for i, nid in enumerate(r['ids']):
        use[nid] = use.get(nid, 0) + (2 if i in (0, len(r['ids']) - 1) else 1)
node_index, node_xy = {}, []
def nid_of(key, xy):
    if key not in node_index:
        node_index[key] = len(node_xy); node_xy.append(xy)
    return node_index[key]
inside = lambda q: abs(q[0]) <= HALF and abs(q[1]) <= HALF
edges, bcount = [], [0]
for r in ways:
    c = VEH[r['hw']]
    tunnel = 1 if r['tunnel'] in ('yes', 'building_passage', 'covered') else 0
    ow = 1 if r['oneway'] in ('yes', 'true', '1') else (-1 if r['oneway'] == '-1' else 0)
    if c <= 1 and r['oneway'] is None: ow = 1
    L = int(r['lanes'] or 0)
    per = (L if ow else max(1, L // 2)) if L else DEF_LANES[c]
    if c >= 10 and not L: per = 1
    width = per * (1 if ow else 2) * 3.1 + (1.0 if c <= 8 else 0.3)
    if c >= 10 and not L: width = 4.6 if not ow else 3.4
    if c == 12: width, per = 3.6, 1
    ids, P = r['ids'], r['p']
    cut = [0] + [i for i in range(1, len(ids) - 1) if use[ids[i]] > 1] + [len(ids) - 1]
    for a, b in zip(cut, cut[1:]):
        seg = P[a:b + 1]
        if len(seg) < 2: continue
        pieces = clip_line(seg)
        for piece in pieces:
            s_in = inside(seg[0]) and abs(piece[0][0] - seg[0][0]) < 1e-6 and abs(piece[0][1] - seg[0][1]) < 1e-6
            e_in = inside(seg[-1]) and abs(piece[-1][0] - seg[-1][0]) < 1e-6 and abs(piece[-1][1] - seg[-1][1]) < 1e-6
            if s_in: na = nid_of(ids[a], piece[0])
            else: bcount[0] += 1; na = nid_of('B%d' % bcount[0], piece[0])
            if e_in: nb = nid_of(ids[b], piece[-1])
            else: bcount[0] += 1; nb = nid_of('B%d' % bcount[0], piece[-1])
            edges.append([c, flat(piece), 1 if r['bridge'] else 0, int(r['layer'] or 0), ow, per, na, nb, round(width * 10), tunnel])
# crossings on vehicular roads
cross = set(src['crossings']); sig = set(src['signals'])
crossings, seen = [], set()
for r in ways:
    c = VEH[r['hw']]
    if c > 11 or r['tunnel']: continue
    L = int(r['lanes'] or 0)
    ow = 1 if r['oneway'] in ('yes', 'true', '1') else 0
    per = (L if ow else max(1, L // 2)) if L else DEF_LANES[c]
    width = per * (1 if ow else 2) * 3.1 + (1.0 if c <= 8 else 0.3)
    if c >= 10 and not L: width = 4.6
    for i, nid in enumerate(r['ids']):
        if nid not in cross or nid in seen: continue
        x, n = r['p'][i]
        if not inside((x, n)): continue
        a, b = r['p'][max(0, i - 1)], r['p'][min(len(r['p']) - 1, i + 1)]
        L2 = math.hypot(b[0] - a[0], b[1] - a[1]) or 1
        seen.add(nid)
        crossings.append([round(x * 10), round(n * 10), round((b[0] - a[0]) / L2, 3), round((b[1] - a[1]) / L2, 3), round(width * 10), c, 1 if nid in sig else 0, ow])
data['graph'] = {'nodes': [round(v * 10) for xy in node_xy for v in xy], 'edges': edges}
data['crossings'] = crossings
json.dump(data, open(out_path, 'w'), ensure_ascii=False, separators=(',', ':'))
deg = {}
for e in edges:
    for k in (e[6], e[7]): deg[k] = deg.get(k, 0) + 1
print('graph nodes', len(node_xy), 'edges', len(edges), 'boundary', bcount[0], 'dead ends (interior)', sum(1 for k, v in deg.items() if v == 1 and inside(node_xy[k]) and abs(node_xy[k][0]) < HALF - 1 and abs(node_xy[k][1]) < HALF - 1), 'crossings', len(crossings), 'signalised', sum(c[6] for c in crossings))
