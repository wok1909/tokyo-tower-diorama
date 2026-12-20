# PLATEAU CityGML (bldg, EPSG:6697) -> triangulated LOD2/LOD1 meshes in the diorama's local frame.
# Output: <out>.json (per-building metadata) and <out>.bin (int16 vertex triples, decimetres; y relative to building ground).
import sys, glob, math, json, struct, os
from multiprocessing import Pool
import numpy as np
from lxml import etree
import mapbox_earcut as earcut

LAT0, LON0 = 35.65858, 139.74543
KX = 111320 * math.cos(math.radians(LAT0)); KY = 110574
HALF = 1000.0
NS = {'gml': 'http://www.opengis.net/gml', 'bldg': 'http://www.opengis.net/citygml/building/2.0'}
B = '{http://www.opengis.net/citygml/building/2.0}'
G = '{http://www.opengis.net/gml}'

def ring(el):
    v = np.array(el.text.split(), dtype=np.float64).reshape(-1, 3)
    x = (v[:, 1] - LON0) * KX; n = (v[:, 0] - LAT0) * KY
    r = np.stack([x, n, v[:, 2]], 1)
    if len(r) > 1 and np.allclose(r[0], r[-1]): r = r[:-1]
    return r

def newell(p):
    q = np.roll(p, -1, 0)
    return np.array([np.sum((p[:, 1] - q[:, 1]) * (p[:, 2] + q[:, 2])), np.sum((p[:, 2] - q[:, 2]) * (p[:, 0] + q[:, 0])), np.sum((p[:, 0] - q[:, 0]) * (p[:, 1] + q[:, 1]))])

def tri_polygon(poly):
    ext = poly.find('gml:exterior/gml:LinearRing/gml:posList', NS)
    if ext is None: return None, None
    rings = [ring(ext)] + [ring(e) for e in poly.findall('gml:interior/gml:LinearRing/gml:posList', NS)]
    rings = [r for r in rings if len(r) >= 3]
    if not rings: return None, None
    nrm = newell(rings[0])
    L = np.linalg.norm(nrm)
    if L < 1e-6: return None, None
    nrm /= L
    ax = int(np.argmax(np.abs(nrm)))
    keep = [i for i in range(3) if i != ax]
    pts = np.concatenate(rings)
    p2 = pts[:, keep]
    ends = np.cumsum([len(r) for r in rings]).astype(np.uint32)
    try:
        idx = earcut.triangulate_float64(p2, ends)
    except Exception:
        return None, None
    if len(idx) == 0: return None, None
    t = pts[idx].reshape(-1, 3, 3)
    # orient each triangle with the polygon normal
    c = np.cross(t[:, 1] - t[:, 0], t[:, 2] - t[:, 0])
    flip = (c @ nrm) < 0
    t[flip] = t[flip][:, [0, 2, 1]]
    return t, nrm

def parse(path):
    out = []
    for ev, el in etree.iterparse(path, events=('end',), tag=B + 'Building', huge_tree=True):
        try:
            h = el.find('bldg:measuredHeight', NS)
            h = float(h.text) if h is not None and h.text else None
            tris = []
            lod = 2
            for surf in el.findall('bldg:boundedBy/*', NS):
                tag = etree.QName(surf).localname
                if tag == 'GroundSurface': continue
                for poly in surf.iter(G + 'Polygon'):
                    t, nrm = tri_polygon(poly)
                    if t is not None: tris.append(t)
            if not tris:
                lod = 1
                sol = el.find('bldg:lod1Solid', NS)
                if sol is not None:
                    for poly in sol.iter(G + 'Polygon'):
                        t, nrm = tri_polygon(poly)
                        if t is not None and nrm[2] > -0.9: tris.append(t)
            fp = el.find('bldg:lod0RoofEdge', NS)
            foot = None
            if fp is not None:
                pl = fp.find('.//gml:exterior/gml:LinearRing/gml:posList', NS)
                if pl is not None: foot = ring(pl)[:, :2]
            if not tris: continue
            T = np.concatenate(tris)
            zmin = float(T[:, :, 2].min())
            out.append({'id': el.get(G + 'id'), 'h': h, 'lod': lod, 'zmin': zmin, 'tris': T.astype(np.float32), 'foot': foot.astype(np.float32) if foot is not None else None})
        finally:
            el.clear()
            while el.getprevious() is not None: del el.getparent()[0]
    return out

def area(p):
    x, y = p[:, 0], p[:, 1]
    return 0.5 * float(np.sum(x * np.roll(y, -1) - np.roll(x, -1) * y))

def pip(x, y, poly):
    c = False; j = len(poly) - 1
    for i in range(len(poly)):
        xi, yi = poly[i]; xj, yj = poly[j]
        if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / (yj - yi) + xi: c = not c
        j = i
    return c

if __name__ == '__main__':
    files = sorted(glob.glob(sys.argv[1] + '/*_bldg_*.gml'))
    with Pool(2) as pool:
        res = pool.map(parse, files)
    blds = [b for r in res for b in r]
    print('parsed', len(blds), 'lod2', sum(b['lod'] == 2 for b in blds))
    # OSM metadata for kinds and names
    osm = json.load(open(sys.argv[2]))
    obs = []
    for b in osm['buildings']:
        p = np.array(b[0], dtype=np.float64).reshape(-1, 2) / 10
        obs.append((p.mean(0), p, b[3], b[6]))
    # spatial hash for OSM centroids
    grid = {}
    for k, (c, p, kind, name) in enumerate(obs): grid.setdefault((int(c[0] // 50), int(c[1] // 50)), []).append(k)
    meta, verts = [], []
    skipped = {'outside': 0, 'tower': 0}
    for b in blds:
        T = b['tris']
        xy = T[:, :, :2].reshape(-1, 2)
        cx, cn = xy.mean(0)
        top = float(T[:, :, 2].max()) - b['zmin']
        if math.hypot(cx, cn) < 62 and top > 28: skipped['tower'] += 1; continue
        if abs(cx) > HALF or abs(cn) > HALF: skipped['outside'] += 1; continue
        straddle = np.abs(xy).max() > HALF
        if straddle:
            if b['foot'] is None: skipped['outside'] += 1; continue
            continue_flag = True
        # match OSM building (centroid inside PLATEAU footprint, or OSM polygon contains our centroid)
        kind, name = -1, ''
        foot = b['foot'] if b['foot'] is not None else xy
        gx, gy = int(cx // 50), int(cn // 50)
        best = None
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                for k in grid.get((gx + dx, gy + dy), []):
                    c, p, kd, nm = obs[k]
                    if pip(cx, cn, p) or (b['foot'] is not None and pip(c[0], c[1], b['foot'])):
                        d = math.hypot(c[0] - cx, c[1] - cn)
                        if best is None or d < best[0]: best = (d, kd, nm)
        if best: kind, name = best[1], best[2]
        h = b['h'] if b['h'] is not None else top
        A = abs(area(foot)) if len(foot) > 2 else 100
        if kind in (-1, 1, 2) and h >= 100: kind = 4
        if kind == -1:
            r = (hash(b['id']) % 1000) / 1000
            kind = 0 if (A < 160 and h < 12) else (1 if (A > 600 or r > 0.5) else 2)
        if kind == 3 and h > 25: skipped['outside'] += 0; continue   # pre-redevelopment temporary structures (2020)
        meta.append({'k': kind, 'h': round(h, 1), 'name': name, 'straddle': bool(straddle), 'b': b})
    print('kept', len(meta), skipped)
    # OSM-only buildings with real height tags (built after the 2020 PLATEAU survey)
    pc = np.array([m['b']['tris'][:, :, :2].reshape(-1, 2).mean(0) for m in meta])
    feet = [m['b']['foot'] for m in meta]
    added = []
    for (c, p, kd, nm), raw in zip(obs, osm['buildings']):
        h, est = raw[1], raw[4]
        if est or h < 20 or kd in (5, 6): continue
        if math.hypot(c[0], c[1]) < 62: continue
        near = np.where((np.abs(pc[:, 0] - c[0]) < 120) & (np.abs(pc[:, 1] - c[1]) < 120))[0]
        hits = [i for i in near if pip(pc[i][0], pc[i][1], p) or (feet[i] is not None and pip(c[0], c[1], feet[i]))]
        if not hits: added.append((p, kd if kd >= 0 else 1, h, nm))
        elif h - max(meta[i]['h'] for i in hits) > 40:
            for i in hits: meta[i]['drop'] = True
            added.append((p, kd if kd >= 0 else 1, h, nm))
    print('osm additions', len(added), sorted([(round(a[2]), a[3]) for a in added], reverse=True)[:12])
    # write binary: straddling buildings become clipped LOD1 prisms in JS (footprint only)
    import importlib.util
    spec = importlib.util.spec_from_file_location('bd', os.path.join(os.path.dirname(__file__), 'build_data.py'))
    out_meta, chunks, nv = [], [], 0
    def clip_poly(p, H=HALF):
        def clip(pts, fn, it):
            res = []
            for i in range(len(pts)):
                a, b2 = pts[i - 1], pts[i]
                if fn(b2):
                    if not fn(a): res.append(it(a, b2))
                    res.append(b2)
                elif fn(a): res.append(it(a, b2))
            return res
        def ix(a, b2, X): t = (X - a[0]) / (b2[0] - a[0]); return (X, a[1] + t * (b2[1] - a[1]))
        def iy(a, b2, Y): t = (Y - a[1]) / (b2[1] - a[1]); return (a[0] + t * (b2[0] - a[0]), Y)
        p = [tuple(q) for q in p]
        for fn, it in [(lambda q: q[0] >= -H, lambda a, b2: ix(a, b2, -H)), (lambda q: q[0] <= H, lambda a, b2: ix(a, b2, H)), (lambda q: q[1] >= -H, lambda a, b2: iy(a, b2, -H)), (lambda q: q[1] <= H, lambda a, b2: iy(a, b2, H))]:
            if not p: break
            p = clip(p, fn, it)
        return p
    for m in meta:
        b = m['b']
        if m.get('drop'): continue
        if m['straddle']:
            q = clip_poly(b['foot'])
            if len(q) < 3: continue
            out_meta.append([-1, 0, m['k'], m['h'], m['name'], [round(v * 10) for xy in q for v in xy]])
            continue
        T = b['tris'].copy()
        T[:, :, 2] -= b['zmin']
        q = np.round(T * 10).astype('<i2').reshape(-1, 3)
        fp = b['foot']
        fpl = []
        if fp is not None and len(fp) >= 3:
            # simplify: drop near-collinear / very close vertices
            keep = [fp[0]]
            for pt in fp[1:]:
                if np.hypot(*(pt - keep[-1])) > 0.6: keep.append(pt)
            fpl = [round(float(v) * 10) for xy in keep for v in xy]
        out_meta.append([nv, len(q), m['k'], m['h'], m['name'], b['lod'], fpl])
        chunks.append(q.tobytes()); nv += len(q)
    for p, kd, h, nm in added:
        k = 4 if h >= 100 and kd in (1, 2) else kd
        out_meta.append([-1, 0, k, round(h, 1), nm, [round(v * 10) for xy in p for v in xy]])
    data = b''.join(chunks)
    open(sys.argv[3] + '.bin', 'wb').write(data)
    json.dump(out_meta, open(sys.argv[3] + '.json', 'w'), ensure_ascii=False, separators=(',', ':'))
    print('buildings', len(out_meta), 'verts', nv, 'tris', nv // 3, 'bin MB', round(len(data) / 1e6, 1), 'kinds', {k: sum(1 for m in out_meta if m[2] == k) for k in range(-1, 7)})
    print('tallest', sorted([(m[3], m[4]) for m in out_meta], reverse=True)[:10])
