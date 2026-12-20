# Public facilities from the raw OSM extracts -> public.json (local metres)
#   python3 tools/public.py public.json <osm files...>
#   sub:    [x, n, angle of the nearest street (rad, from +x towards +n), station name, line letters]  -- subway entrances
#   school: [name, [x0, n0, x1, n1, ...]]                                                             -- school grounds
#   pois:   [x, n, cat, name, 1]   cat: 11 post office, 12 police, 13 fire station, 14 hospital, 15 civic / government, 16 school
import sys, json, math
import xml.etree.ElementTree as ET
LAT0, LON0 = 35.65858, 139.74543
KX = 111320 * math.cos(math.radians(LAT0)); KY = 110574
nodes, seen, segs, stations, ents, schools, pois = {}, set(), [], [], [], [], []
CIVIC = {'townhall', 'library', 'community_centre', 'courthouse'}
def inmap(x, n, m=1000): return abs(x) < m and abs(n) < m
def poi(x, n, t):
    a, nm = t.get('amenity'), t.get('name', '')
    if not nm: return
    c = 11 if a == 'post_office' and t.get('operator', '日本郵便') == '日本郵便' else 12 if a == 'police' else 13 if a == 'fire_station' else 14 if a == 'hospital' else 15 if a in CIVIC or t.get('office') in ('government', 'diplomatic') or t.get('diplomatic') else 16 if a in ('school', 'kindergarten', 'college', 'university') else None
    if c is None: return
    if c == 11: nm = '〒 ' + nm
    if c == 12: nm = 'KOBAN 交番' if '交番' in nm else nm.replace('警視庁', '')
    if c == 16: nm = nm.replace('私立 ', '').replace('港区立 ', '').replace('東京都立 ', '')
    pois.append([round(x, 1), round(n, 1), c, nm, 1])
for fn in sys.argv[2:]:
    for ev, el in ET.iterparse(fn, events=('end',)):
        if el.tag == 'node': nodes[el.get('id')] = ((float(el.get('lon')) - LON0) * KX, (float(el.get('lat')) - LAT0) * KY)
        if el.tag not in ('node', 'way'): continue
        t = {c.get('k'): c.get('v') for c in el if c.tag == 'tag'}
        key = el.tag + el.get('id')
        if t and key not in seen:
            seen.add(key)
            if el.tag == 'node':
                x, n = nodes[el.get('id')]
                if t.get('railway') == 'station' and inmap(x, n, 1300): stations.append((x, n, t.get('name', ''), (t.get('ref', '') or '?')[0]))
                elif t.get('railway') == 'subway_entrance' and inmap(x, n, 990): ents.append((x, n))
                elif inmap(x, n): poi(x, n, t)
            else:
                ps = [nodes[c.get('ref')] for c in el if c.tag == 'nd' and c.get('ref') in nodes]
                if len(ps) >= 2:
                    if t.get('highway') and t['highway'] not in ('footway', 'steps', 'path', 'pedestrian', 'cycleway', 'corridor', 'elevator') and t.get('tunnel') != 'yes':
                        segs += [(ps[i], ps[i + 1]) for i in range(len(ps) - 1)]
                    cx = sum(p[0] for p in ps) / len(ps); cn = sum(p[1] for p in ps) / len(ps)
                    if inmap(cx, cn):
                        poi(cx, cn, t)
                        if t.get('amenity') in ('school', 'kindergarten', 'college') and t.get('name') and len(ps) >= 4 and not t.get('building'):
                            schools.append([t['name'], [round(v, 1) for p in ps[:-1] for v in p]])
        if el.tag == 'way': el.clear()
def street(x, n):
    best = (1e9, 0, 0, 0)
    for a, b in segs:
        dx, dn = b[0] - a[0], b[1] - a[1]; L2 = dx * dx + dn * dn or 1
        u = max(0, min(1, ((x - a[0]) * dx + (n - a[1]) * dn) / L2)); px, pn = a[0] + dx * u, a[1] + dn * u; d = math.hypot(x - px, n - pn)
        if d < best[0]: best = (d, math.atan2(dn, dx), px, pn)
    return best
sub = []
for x, n in ents:
    st = min(stations, key=lambda s: math.hypot(s[0] - x, s[1] - n)) if stations else None
    if not st or math.hypot(st[0] - x, st[1] - n) > 450: continue
    lines = ''.join(sorted({s[3] for s in stations if s[2] == st[2]}))
    d, ang, px, pn = street(x, n)
    sub.append([round(x, 1), round(n, 1), round(ang, 3), st[2], lines, round(px, 1), round(pn, 1)])
json.dump({'sub': sub, 'school': schools, 'pois': pois}, open(sys.argv[1], 'w'), ensure_ascii=False, separators=(',', ':'))
print('subway entrances', len(sub), 'schools', len(schools), [s[0] for s in schools], 'public pois', len(pois))
