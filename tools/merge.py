import json, sys, shutil
d = json.load(open('osm_data.json'))
d['dem'] = json.load(open('dem.json'))
d['plateau'] = json.load(open('plateau.json'))
d['pois'] = json.load(open('pois.json'))
pub = json.load(open('public.json')); d['pois'] += pub['pois']; d['public'] = {'sub': pub['sub'], 'school': pub['school']}
d['attribution'] = '© OpenStreetMap contributors (ODbL) · PLATEAU (国土交通省) · 基盤地図情報 数値標高モデル (国土地理院)'
json.dump(d, open('dist/data.json', 'w'), ensure_ascii=False, separators=(',', ':'))
import base64
open('dist/bldg.b64.txt', 'w').write(base64.b64encode(open('plateau.bin.gz', 'rb').read()).decode())
import os; print({f: os.path.getsize('dist/' + f) // 1024 for f in os.listdir('dist')})
