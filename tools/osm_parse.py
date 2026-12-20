# Parse merged OSM extracts -> local-metre JSON for the diorama.
import sys, json, math, re
import xml.etree.ElementTree as ET
LAT0, LON0 = 35.65858, 139.74543
KX = 111320 * math.cos(math.radians(LAT0)); KY = 110574
def proj(lat, lon): return (round((lon - LON0) * KX, 2), round((lat - LAT0) * KY, 2))
nodes, ways, rels = {}, {}, {}
ntags = {}
for f in sys.argv[2:]:
    for ev, el in ET.iterparse(f, events=('end',)):
        if el.tag == 'node':
            nodes[el.get('id')] = proj(float(el.get('lat')), float(el.get('lon')))
            t = {x.get('k'): x.get('v') for x in el.findall('tag')}
            if t: ntags[el.get('id')] = t
            el.clear()
        elif el.tag == 'way':
            ways[el.get('id')] = ([n.get('ref') for n in el.findall('nd')], {t.get('k'): t.get('v') for t in el.findall('tag')})
            el.clear()
        elif el.tag == 'relation':
            rels[el.get('id')] = ([(m.get('type'), m.get('ref'), m.get('role')) for m in el.findall('member')], {t.get('k'): t.get('v') for t in el.findall('tag')})
            el.clear()

def coords(refs): return [nodes[r] for r in refs if r in nodes]
def num(s):
    if not s: return None
    m = re.match(r'\s*([0-9.]+)', s)
    return float(m.group(1)) if m else None
def area(p):
    return 0.5 * sum(p[i][0] * p[i - 1][1] - p[i - 1][0] * p[i][1] for i in range(len(p)))

def join_rings(segs):
    # stitch outer member ways into closed rings
    rings, segs = [], [s[:] for s in segs if len(s) > 1]
    while segs:
        r = segs.pop(0)
        changed = True
        while r[0] != r[-1] and changed:
            changed = False
            for i, s in enumerate(segs):
                if s[0] == r[-1]: r += s[1:]
                elif s[-1] == r[-1]: r += s[::-1][1:]
                elif s[-1] == r[0]: r = s + r[1:]
                elif s[0] == r[0]: r = s[::-1] + r[1:]
                else: continue
                segs.pop(i); changed = True; break
        if r[0] == r[-1] and len(r) > 3: rings.append(r)
    return rings

out = {'buildings': [], 'roads': [], 'areas': [], 'water': [], 'rail': [], 'trees': [], 'tree_rows': []}
def building(rings, t, holes=()):
    h = num(t.get('height')); lv = num(t.get('building:levels')); mh = num(t.get('min_height')); ml = num(t.get('building:min_level'))
    if mh is None and ml is not None: mh = ml * 3.5
    for ring in rings:
        p = coords(ring)
        if len(p) < 4: continue
        p = p[:-1]
        if area(p) < 0: p = p[::-1]
        if abs(area(p)) < 4: continue
        out['buildings'].append({'p': p, 'h': h, 'lv': lv, 'mh': mh, 'name': t.get('name'), 'b': t.get('building') or t.get('building:part'), 'part': 'building:part' in t,
                                 'roof': t.get('roof:shape'), 'col': t.get('building:colour'), 'mat': t.get('building:material')})

for wid, (refs, t) in ways.items():
    closed = len(refs) > 3 and refs[0] == refs[-1]
    if ('building' in t or 'building:part' in t) and closed:
        if t.get('building') in ('roof',) : pass
        building([refs], t); continue
    hw = t.get('highway')
    if hw and len(refs) > 1:
        ids = [r for r in refs if r in nodes]
        out['roads'].append({'p': [nodes[r] for r in ids], 'ids': ids, 'hw': hw, 'name': t.get('name'), 'lanes': num(t.get('lanes')), 'bridge': t.get('bridge'), 'tunnel': t.get('tunnel'),
                             'layer': num(t.get('layer')), 'oneway': t.get('oneway'), 'width': num(t.get('width')), 'area': t.get('area') == 'yes' and closed}); continue
    if t.get('railway') in ('rail', 'monorail', 'subway', 'light_rail') and len(refs) > 1:
        out['rail'].append({'p': coords(refs), 'k': t['railway'], 'tunnel': t.get('tunnel'), 'bridge': t.get('bridge'), 'layer': num(t.get('layer'))}); continue
    if t.get('waterway') in ('river', 'stream', 'canal') and len(refs) > 1:
        out['water'].append({'line': coords(refs), 'k': t['waterway'], 'tunnel': t.get('tunnel')}); continue
    if t.get('natural') == 'tree_row' and len(refs) > 1:
        out['tree_rows'].append(coords(refs)); continue
    if closed:
        k = None
        if t.get('natural') == 'water' or t.get('water') or t.get('leisure') == 'swimming_pool': k = 'water'
        elif t.get('landuse') in ('forest',) or t.get('natural') == 'wood': k = 'forest'
        elif t.get('leisure') in ('park', 'garden') or t.get('landuse') in ('grass', 'recreation_ground', 'flowerbed', 'village_green'): k = 'park'
        elif t.get('landuse') == 'cemetery' or t.get('amenity') == 'grave_yard': k = 'cemetery'
        elif t.get('leisure') in ('pitch', 'playground', 'sports_centre'): k = 'pitch'
        elif t.get('amenity') == 'parking' or t.get('landuse') in ('construction', 'brownfield'): k = 'paved'
        elif t.get('amenity') in ('school', 'kindergarten'): k = 'school'
        elif t.get('amenity') == 'place_of_worship': k = 'worship'
        if k:
            p = coords(refs)
            if len(p) > 3: out['areas'].append({'k': k, 'p': p, 'name': t.get('name')})

for rid, (mem, t) in rels.items():
    if t.get('type') not in ('multipolygon', 'building'): continue
    outer = [ways[r][0] for (ty, r, role) in mem if ty == 'way' and r in ways and role in ('outer', '', 'outline')]
    if 'building' in t or 'building:part' in t:
        building(join_rings(outer), t); continue
    k = None
    if t.get('natural') == 'water': k = 'water'
    elif t.get('landuse') == 'forest' or t.get('natural') == 'wood': k = 'forest'
    elif t.get('leisure') in ('park', 'garden') or t.get('landuse') == 'grass': k = 'park'
    elif t.get('landuse') == 'cemetery': k = 'cemetery'
    elif t.get('amenity') == 'place_of_worship': k = 'worship'
    if k:
        for ring in join_rings(outer):
            out['areas'].append({'k': k, 'p': coords(ring), 'name': t.get('name')})

out['crossings'], out['signals'] = [], []
for nid, t in ntags.items():
    if t.get('natural') == 'tree': out['trees'].append(nodes[nid])
    if t.get('highway') == 'crossing' or t.get('railway') == 'crossing': out['crossings'].append(nid)
    if t.get('highway') == 'traffic_signals' or t.get('crossing') == 'traffic_signals': out['signals'].append(nid)

json.dump(out, open(sys.argv[1], 'w'), ensure_ascii=False, separators=(',', ':'))
print({k: len(v) for k, v in out.items()})
