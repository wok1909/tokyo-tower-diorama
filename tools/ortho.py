# Stitch GSI seamlessphoto z18 tiles and resample onto the local metric frame.
# usage: python3 -I tools/ortho.py <tile_dir> <out_dir>
# writes ortho.jpg (north-up, 0.5 m/px) and ortho.json {x0, x1, n0, n1} in local metres
import sys, os, re, math, json
import numpy as np
from PIL import Image

LAT0, LON0 = 35.65858, 139.74543
KX = 111320 * math.cos(math.radians(LAT0)); KY = 110574
Z = 18
src, out = sys.argv[1], sys.argv[2]
tiles = {}
for f in os.listdir(src):
    m = re.match(r'18_(\d+)_(\d+)\.jpg$', f)
    if m: tiles[(int(m[1]), int(m[2]))] = os.path.join(src, f)
xs = sorted({k[0] for k in tiles}); ys = sorted({k[1] for k in tiles})
tx0, ty0 = xs[0], ys[0]
W, H = (xs[-1] - tx0 + 1) * 256, (ys[-1] - ty0 + 1) * 256
mosaic = np.zeros((H, W, 3), np.uint8)
for (x, y), p in tiles.items():
    mosaic[(y - ty0) * 256:(y - ty0 + 1) * 256, (x - tx0) * 256:(x - tx0 + 1) * 256] = np.asarray(Image.open(p).convert('RGB'))

def lonlat_to_px(lon, lat):
    n = 2 ** Z
    px = ((lon + 180) / 360 * n - tx0) * 256
    py = ((1 - math.log(math.tan(math.radians(lat)) + 1 / math.cos(math.radians(lat))) / math.pi) / 2 * n - ty0) * 256
    return px, py

# local extent fully inside the mosaic
def px_to_local(px, py):
    n = 2 ** Z
    lon = (px / 256 + tx0) / n * 360 - 180
    lat = math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * (py / 256 + ty0) / n))))
    return (lon - LON0) * KX, (lat - LAT0) * KY
xa, na = px_to_local(0, 0); xb, nb = px_to_local(W, H)
x0, x1 = math.ceil(xa) + 2, math.floor(xb) - 2
n1, n0 = math.floor(na) - 2, math.ceil(nb) + 2
RES = 0.5
OW, OH = int((x1 - x0) / RES), int((n1 - n0) / RES)
gx = x0 + (np.arange(OW) + 0.5) * RES
gn = n1 - (np.arange(OH) + 0.5) * RES
lon = LON0 + gx / KX; lat = LAT0 + gn / KY
n = 2 ** Z
PX = ((lon + 180) / 360 * n - tx0) * 256
latr = np.radians(lat)
PY = ((1 - np.log(np.tan(latr) + 1 / np.cos(latr)) / np.pi) / 2 * n - ty0) * 256
img = Image.fromarray(mosaic)
# separable mapping: column depends on x only, row on n only
cols = np.clip(PX, 0, W - 1.001); rows = np.clip(PY, 0, H - 1.001)
c0 = np.floor(cols).astype(int); r0 = np.floor(rows).astype(int)
fc = (cols - c0)[None, :, None]; fr = (rows - r0)[:, None, None]
M = mosaic.astype(np.float32)
a = M[r0][:, c0]; b = M[r0][:, c0 + 1]; c = M[r0 + 1][:, c0]; d = M[r0 + 1][:, c0 + 1]
res = (a * (1 - fc) + b * fc) * (1 - fr) + (c * (1 - fc) + d * fc) * fr
os.makedirs(out, exist_ok=True)
Image.fromarray(res.clip(0, 255).astype(np.uint8)).save(os.path.join(out, 'ortho.jpg'), quality=88)
json.dump({'x0': x0, 'x1': x1, 'n0': n0, 'n1': n1, 'w': OW, 'h': OH, 'src': '国土地理院 シームレス空中写真'}, open(os.path.join(out, 'ortho.json'), 'w'))
print('ortho', OW, OH, x0, x1, n0, n1)

# remove the photographed tower (red/white lattice + its relief lean) so only the ground remains
import cv2
im = cv2.imread(os.path.join(out, 'ortho.jpg'))
b, g, r = [im[:, :, i].astype(np.int16) for i in range(3)]
red = ((r > g + 10) & (r > b + 8) & (r > 80)).astype(np.uint8)
# keep only red near the tower (the photo also has red roofs/tracks elsewhere)
yy, xx = np.mgrid[0:im.shape[0], 0:im.shape[1]]
tx, ty = (0 - x0) / RES, (n1 - 0) / RES
near = ((xx - tx) ** 2 + (yy - ty) ** 2) < (130 / RES) ** 2
mask = (red & near).astype(np.uint8) * 255
mask = cv2.morphologyEx(mask, cv2.MORPH_OPEN, np.ones((2, 2), np.uint8))
mask = cv2.dilate(mask, np.ones((11, 11), np.uint8))
mask = cv2.morphologyEx(mask, cv2.MORPH_CLOSE, np.ones((25, 25), np.uint8))
fixed = cv2.inpaint(im, mask, 9, cv2.INPAINT_TELEA)
cv2.imwrite(os.path.join(out, 'ortho.jpg'), fixed, [cv2.IMWRITE_JPEG_QUALITY, 88])
print('tower pixels removed', int((mask > 0).sum()))
