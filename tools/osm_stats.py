import sys, glob, collections
import xml.etree.ElementTree as ET
nodes, ways, rels = {}, {}, {}
for f in sys.argv[1:]:
    for ev, el in ET.iterparse(f, events=('end',)):
        if el.tag == 'node':
            nodes[el.get('id')] = 1
        elif el.tag == 'way':
            ways[el.get('id')] = {t.get('k'): t.get('v') for t in el.findall('tag')}
            el.clear()
        elif el.tag == 'relation':
            rels[el.get('id')] = {t.get('k'): t.get('v') for t in el.findall('tag')}
            el.clear()
print('nodes', len(nodes), 'ways', len(ways), 'rels', len(rels))
b = [t for t in ways.values() if 'building' in t]
print('buildings', len(b), 'with height', sum('height' in t for t in b), 'with levels', sum('building:levels' in t for t in b))
print('building:part', sum('building:part' in t for t in ways.values()))
hw = collections.Counter(t['highway'] for t in ways.values() if 'highway' in t)
print('highway', hw.most_common(25))
for k in ['leisure', 'landuse', 'natural', 'waterway', 'railway', 'amenity']:
    print(k, collections.Counter(t[k] for t in ways.values() if k in t).most_common(12))
print('rel types', collections.Counter(t.get('type') for t in rels.values()).most_common(8))
print('rel buildings', sum('building' in t for t in rels.values()))
tall = sorted([(float(t['height'].split()[0]) if t.get('height','').replace('.','',1).split(' ')[0].isdigit() else 0, t.get('name','')) for t in list(ways.values())+list(rels.values()) if 'height' in t], reverse=True)[:25]
print('tallest', tall)
names = [t.get('name') for t in list(ways.values())+list(rels.values()) if t.get('name') and ('building' in t or 'tourism' in t)]
for k in ['東京タワー','増上寺','麻布台','虎ノ門','愛宕','神谷町','プリンス','三解脱門']:
    print(k, [n for n in names if k in n][:6])
