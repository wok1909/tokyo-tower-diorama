# Shops and other tenants from the raw OSM extracts -> pois.json (local metres), for real names on signs.
#   python3 tools/pois.py pois.json <osm files...>
# Each entry: [x, n, cat, name, floor]   floor: 1 = ground floor, 2+ = upper floors, 0 = unknown, -1 = basement
# cat: 0 restaurant, 1 izakaya / bar, 2 cafe / bakery / sweets, 3 noodles / fast food, 4 clinic / pharmacy,
#      5 shop, 6 convenience store (drawn by konbini.js, kept for density only), 7 service (hair, bank, post, estate),
#      8 hotel, 9 office, 10 school / studio
import sys, json, math, re
import xml.etree.ElementTree as ET
LAT0, LON0 = 35.65858, 139.74543
KX = 111320 * math.cos(math.radians(LAT0)); KY = 110574
def proj(lat, lon): return ((lon - LON0) * KX, (lat - LAT0) * KY)
SKIP = {'parking', 'parking_space', 'bicycle_parking', 'bench', 'vending_machine', 'waste_basket', 'toilets', 'drinking_water', 'telephone', 'post_box',
        'parking_entrance', 'motorcycle_parking', 'shelter', 'fountain', 'recycling', 'clock', 'park', 'playground', 'garden', 'pitch', 'place_of_worship',
        'information', 'artwork', 'bicycle_rental', 'grave_yard', 'atm', 'diplomatic', 'swimming_pool', 'taxi', 'police', 'fire_station', 'attraction',
        'viewpoint', 'memorial', 'monument', 'townhall', 'embassy', 'public_bath', 'car_sharing', 'charging_station', 'bus_station', 'ferry_terminal',
        'fuel', 'social_facility', 'community_centre', 'library', 'courthouse', 'government', 'sports_centre', 'stadium', 'dog_park', 'museum', 'gallery',
        'theatre', 'university', 'college', 'hospital', 'kindergarten', 'school', 'yes', 'vacant'}
def cat(t):
    a, s, o, tour, h, cu = t.get('amenity'), t.get('shop'), t.get('office'), t.get('tourism'), t.get('healthcare'), t.get('cuisine', '')
    if s == 'convenience': return 6
    if a in ('pub', 'bar', 'nightclub', 'biergarten') or 'izakaya' in cu or 'yakitori' in cu: return 1
    if a == 'fast_food' or any(k in cu for k in ('ramen', 'noodle', 'soba', 'udon', 'burger', 'curry', 'donburi', 'gyudon')): return 3
    if a in ('restaurant', 'food_court'): return 0
    if a in ('cafe', 'ice_cream') or s in ('bakery', 'confectionery', 'pastry', 'coffee', 'tea', 'chocolate'): return 2
    if a in ('dentist', 'doctors', 'clinic', 'pharmacy', 'veterinary') or h or s in ('chemist', 'optician', 'medical_supply', 'massage'): return 4
    if a in ('bank', 'post_office', 'bureau_de_change') or s in ('hairdresser', 'beauty', 'laundry', 'dry_cleaning', 'estate_agent', 'travel_agency', 'copyshop', 'tailor', 'mobile_phone') or o == 'estate_agent': return 7
    if tour in ('hotel', 'hostel', 'guest_house', 'motel', 'capsule_hotel'): return 8
    if a in ('studio', 'language_school', 'driving_school', 'music_school', 'prep_school', 'dojo') or t.get('leisure') in ('fitness_centre', 'dance', 'sports_hall'): return 10
    if s and s not in SKIP: return 5
    if o and o not in SKIP: return 9
    return None
def floor(t):
    v = t.get('level') or t.get('addr:floor')
    if not v: return 0
    m = re.match(r'\s*(-?[0-9]+)', v)
    if not m: return 0
    l = int(m.group(1))
    return -1 if l < 0 else 1 if l <= 1 else l      # OSM level 0/1 are both used for the Japanese 1F
nodes, seen, out = {}, set(), []
def add(key, x, n, t):
    if key in seen or abs(x) > 1010 or abs(n) > 1010: return
    name = t.get('name:ja') or t.get('name')
    c = cat(t)
    if c is None or not name: return
    name = re.sub(r'\s+', ' ', name).strip()
    if not name or len(name) > 40: return
    seen.add(key); out.append([round(x, 1), round(n, 1), c, name, floor(t)])
for f in sys.argv[2:]:
    for ev, el in ET.iterparse(f, events=('end',)):
        if el.tag == 'node':
            p = proj(float(el.get('lat')), float(el.get('lon'))); nodes[el.get('id')] = p
            t = {x.get('k'): x.get('v') for x in el.findall('tag')}
            if t: add('n' + el.get('id'), p[0], p[1], t)
            el.clear()
        elif el.tag == 'way':
            t = {x.get('k'): x.get('v') for x in el.findall('tag')}
            if t and not ('building' in t and not any(k in t for k in ('shop', 'amenity', 'office', 'tourism'))):
                pts = [nodes[n.get('ref')] for n in el.findall('nd') if n.get('ref') in nodes]
                if pts: add('w' + el.get('id'), sum(p[0] for p in pts) / len(pts), sum(p[1] for p in pts) / len(pts), t)
            el.clear()
out.sort()
json.dump(out, open(sys.argv[1], 'w'), ensure_ascii=False, separators=(',', ':'))
import collections
print(len(out), 'pois', sorted(collections.Counter(o[2] for o in out).items()), 'floors', sorted(collections.Counter(o[4] for o in out).items()))
