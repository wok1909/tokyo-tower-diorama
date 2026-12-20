# GSI DEM5A (JPGIS GML) -> local 5 m grid centred on Tokyo Tower, int16 decimetres, base64.
import sys, glob, re, math, base64, json
import numpy as np

LAT0, LON0 = 35.65858, 139.74543
KX = 111320 * math.cos(math.radians(LAT0)); KY = 110574
HALF, STEP = 1000, 5
N = 2 * HALF // STEP + 1

tiles = {}
for f in glob.glob(sys.argv[1] + '/*.xml'):
    s = open(f, encoding='utf-8').read()
    lo = [float(v) for v in re.search(r'<gml:lowerCorner>(.*?)</gml:lowerCorner>', s).group(1).split()]
    hi = [float(v) for v in re.search(r'<gml:upperCorner>(.*?)</gml:upperCorner>', s).group(1).split()]
    gx, gy = [int(v) for v in re.search(r'<gml:high>(.*?)</gml:high>', s).group(1).split()]
    sx, sy = [int(v) for v in re.search(r'<gml:startPoint>(.*?)</gml:startPoint>', s).group(1).split()]
    body = re.search(r'<gml:tupleList>(.*?)</gml:tupleList>', s, re.S).group(1).strip().split('\n')
    W, H = gx + 1, gy + 1
    a = np.full(H * W, np.nan, np.float32)
    start = sy * W + sx
    for i, line in enumerate(body):
        v = float(line.split(',')[1])
        if v > -9000: a[start + i] = v
    tiles[(lo[0], lo[1])] = (lo, hi, a.reshape(H, W))   # row 0 = north
print('tiles', len(tiles))

def sample(lat, lon):
    for (la, lo_), (lo, hi, a) in tiles.items():
        if lo[0] <= lat < hi[0] and lo[1] <= lon < hi[1]:
            H, W = a.shape
            fx = (lon - lo[1]) / (hi[1] - lo[1]) * W - 0.5
            fy = (hi[0] - lat) / (hi[0] - lo[0]) * H - 0.5
            i, j = int(math.floor(fx)), int(math.floor(fy))
            u, v = fx - i, fy - j
            vals, wts = [], []
            for dj, di, w in ((0, 0, (1 - u) * (1 - v)), (0, 1, u * (1 - v)), (1, 0, (1 - u) * v), (1, 1, u * v)):
                jj, ii = min(H - 1, max(0, j + dj)), min(W - 1, max(0, i + di))
                x = a[jj, ii]
                if not np.isnan(x): vals.append(x * w); wts.append(w)
            return sum(vals) / sum(wts) if wts and sum(wts) > 0 else np.nan
    return np.nan

g = np.full((N, N), np.nan, np.float32)      # row j = n from -HALF (south) to +HALF
for j in range(N):
    n = -HALF + j * STEP
    for i in range(N):
        x = -HALF + i * STEP
        g[j, i] = sample(LAT0 + n / KY, LON0 + x / KX)
miss = np.isnan(g).sum()
# fill gaps by repeated neighbour averaging
for _ in range(200):
    m = np.isnan(g)
    if not m.any(): break
    p = np.pad(g, 1, constant_values=np.nan)
    nb = np.stack([p[:-2, 1:-1], p[2:, 1:-1], p[1:-1, :-2], p[1:-1, 2:]])
    fill = np.nanmean(np.where(np.isnan(nb), np.nan, nb), axis=0)
    g[m] = fill[m]
print('grid', g.shape, 'missing before fill', int(miss), 'min', float(np.nanmin(g)), 'max', float(np.nanmax(g)), 'tower', float(g[N // 2, N // 2]))
q = np.round(g * 10).astype('<i2')
out = {'n': N, 'step': STEP, 'half': HALF, 'dm': base64.b64encode(q.tobytes()).decode()}
json.dump(out, open(sys.argv[2], 'w'))
np.save(sys.argv[2] + '.npy', g)
