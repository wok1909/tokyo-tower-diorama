// World data for the Shiba / Tokyo Tower diorama.
// Local frame: origin = Tokyo Tower (35.65858N, 139.74543E), x = east (m), n = north (m).
// Landmark positions are approximations of real coordinates; the street fabric is procedural.

export const HALF = 1000;           // scene spans [-HALF, HALF] in x and n
export const VEX = 1.0;             // real relief (the old 1.6x exaggeration made every slope and DEM bump worse)
export const TOWER = { x: 0, n: 0 };

// ---------- deterministic noise ----------
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function hash2(i, j) {
  let h = (i * 374761393 + j * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function vnoise(x, y) {
  const i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const a = hash2(i, j), b = hash2(i + 1, j), c = hash2(i, j + 1), d = hash2(i + 1, j + 1);
  return (a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v) * 2 - 1;
}
export function fbm(x, y) {
  return vnoise(x, y) * 0.55 + vnoise(x * 2.03 + 7.1, y * 2.03 - 3.3) * 0.28 + vnoise(x * 4.1 - 2.7, y * 4.1 + 9.2) * 0.17;
}
const smooth = (e0, e1, v) => { const t = Math.min(1, Math.max(0, (v - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };

// ---------- vector data ----------
export let RIVER = [[-1000, -430], [-760, -455], [-420, -475], [-63, -490], [120, -560], [260, -700], [420, -860], [520, -1000]];

export function setRiver(p) { RIVER = p; }
export const ROADS = [
  { name: '桜田通り (国道1号)', w: 24, lanes: 3, pts: [[260, 1000], [150, 760], [-30, 470], [-110, 200], [-140, -120], [-95, -470], [-60, -700], [-20, -1000]] },
  { name: '日比谷通り', w: 28, lanes: 3, pts: [[600, 1000], [585, 500], [560, 0], [565, -500], [590, -1000]] },
  { name: '大門通り (増上寺参道)', w: 16, lanes: 2, pts: [[430, -124], [560, -135], [724, -146], [1000, -162]] },
  { name: '芝公園通り', w: 15, lanes: 2, pts: [[-95, -470], [150, -482], [400, -468], [565, -480], [800, -522], [1000, -562]] },
  { name: '東京タワー通り', w: 13, lanes: 1, pts: [[-30, 470], [8, 300], [32, 150], [48, 92]] },
  { name: '飯倉 麻布通り', w: 18, lanes: 2, pts: [[-1000, 330], [-650, 285], [-307, 267], [-110, 330], [-30, 470]] },
  { name: '外苑東通り', w: 18, lanes: 2, pts: [[-307, 267], [-500, 140], [-650, -120], [-760, -455], [-850, -1000]] },
  { name: '愛宕下通り', w: 14, lanes: 1, pts: [[430, 1000], [415, 600], [402, 250], [418, 95]] },
  { name: '古川沿い', w: 12, lanes: 1, pts: RIVER.map(([x, n]) => [x, n + 22]) },
];
export const EXPRESSWAY = { name: '首都高 都心環状線・2号目黒線', w: 17, pts: RIVER.map(([x, n]) => [x, n - 4]), deck: 17 };

// Parks / forests and open grounds (polygons in x,n)
export const SHIBA_PARK = [[60, 135], [300, 152], [470, 122], [540, 62], [545, -420], [420, -452], [150, -448], [-62, -440], [-102, -200], [-92, 60]];
export const ATAGO = { x: 298, n: 696, r: 112 };
export const ZOJOJI = { x0: 168, x1: 452, n0: -212, n1: -52 };       // temple compound (gravel)
export const TOWER_SITE = { r: 78 };
export const POND = { x: 372, n: -300, r: 22 };

// Explicit landmark buildings (approximate)
export const LANDMARKS = [
  { id: 'azabudai', name: '麻布台ヒルズ 森JPタワー', x: -450, n: 190, w: 70, d: 70, h: 325, rot: 12, style: 'curved' },
  { id: 'azabudaiA', name: '麻布台ヒルズ レジデンスA', x: -575, n: 105, w: 44, d: 40, h: 237, rot: 12, style: 'tower' },
  { id: 'azabudaiB', name: '麻布台ヒルズ レジデンスB', x: -350, n: 55, w: 42, d: 42, h: 240, rot: 12, style: 'tower' },
  { id: 'toranomon', name: '虎ノ門ヒルズ 森タワー', x: 407, n: 905, w: 62, d: 58, h: 255, rot: 0, style: 'curved' },
  { id: 'toranomonST', name: '虎ノ門ヒルズ ステーションタワー', x: 215, n: 945, w: 62, d: 56, h: 266, rot: -6, style: 'tower' },
  { id: 'kamiyacho', name: '神谷町トラストタワー', x: -112, n: 468, w: 54, d: 50, h: 180, rot: -15, style: 'tower' },
  { id: 'atagoMori', name: '愛宕グリーンヒルズ MORIタワー', x: 185, n: 565, w: 46, d: 44, h: 187, rot: 3, style: 'tower' },
  { id: 'parktower', name: 'ザ・プリンス パークタワー東京', x: 262, n: -345, w: 112, d: 26, h: 120, rot: -18, style: 'slab' },
  { id: 'prince', name: '東京プリンスホテル', x: 330, n: 45, w: 158, d: 30, h: 38, rot: 0, style: 'hotel' },
];

export const PRESET_TARGETS = {
  zojoji: { x: 300, n: -135 },
  azabudai: { x: -440, n: 170 },
  toranomon: { x: 300, n: 760 },
  river: { x: 60, n: -560 },
};

// ---------- geometry helpers ----------
export function distToPolyline(x, n, pts) {
  let best = 1e9;
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, an] = pts[i], [bx, bn] = pts[i + 1];
    const dx = bx - ax, dn = bn - an, L = dx * dx + dn * dn;
    let t = ((x - ax) * dx + (n - an) * dn) / L;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const ex = ax + dx * t - x, en = an + dn * t - n;
    const d = ex * ex + en * en;
    if (d < best) best = d;
  }
  return Math.sqrt(best);
}
export function inPoly(x, n, poly) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, ni] = poly[i], [xj, nj] = poly[j];
    if ((ni > n) !== (nj > n) && x < ((xj - xi) * (n - ni)) / (nj - ni) + xi) c = !c;
  }
  return c;
}

// ---------- terrain ----------
// Real relief: Azabu/Iikura plateau to the west (~25 m), Shiba lowland to the east (~3 m),
// Furukawa valley to the south, Atago hill (26 m) to the north-east.
export function heightRaw(x, n) {
  let h = 3 + 22 / (1 + Math.exp(-((-x + 120 - 0.25 * n) / 160)));
  const dr = distToPolyline(x, n, RIVER);
  h = 3 + (h - 3) * (1 - Math.exp(-((dr / 170) ** 2)));
  h -= 2.6 * smooth(16, 6, dr);
  h += 21 * smooth(125, 45, Math.hypot(x - ATAGO.x, n - ATAGO.n));
  h += 6 * smooth(70, 18, Math.hypot(x - 100, n + 290));          // Shiba Maruyama kofun
  h += 1.2 * fbm(x / 190 + 11, n / 190 - 4);
  return h;
}
let HC = null, HN = 512, HS = HN / (2 * HALF);
export function buildHeightCache() {
  const a = new Float32Array((HN + 1) * (HN + 1));
  for (let j = 0; j <= HN; j++) for (let i = 0; i <= HN; i++) a[j * (HN + 1) + i] = heightRaw(i / HS - HALF, j / HS - HALF) * VEX;
  HC = a;
}
// GSI DEM5A resampled to a regular local grid (row j = north offset, int16 decimetres)
export function setDEM(dem) {
  const bin = atob(dem.dm), u8 = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  const v = new Int16Array(u8.buffer);
  HN = dem.n - 1; HS = HN / (2 * HALF);
  HC = new Float32Array(v.length);
  for (let i = 0; i < v.length; i++) HC[i] = v[i] * 0.1 * VEX;
}
// graded ground (grade.js) replaces the survey grid: same bilinear lookup, finer cells
let RAW = null;
export function setGraded(grid, n) { RAW = { HC, HN, HS }; HC = grid; HN = n; HS = HN / (2 * HALF); }
export const height = (x, n) => {
  if (!HC) return heightRaw(x, n) * VEX;
  let u = (x + HALF) * HS, v = (n + HALF) * HS;
  u = u < 0 ? 0 : u > HN - 1e-4 ? HN - 1e-4 : u; v = v < 0 ? 0 : v > HN - 1e-4 ? HN - 1e-4 : v;
  const i = u | 0, j = v | 0, fu = u - i, fv = v - j, k = j * (HN + 1) + i;
  const SW = HC[k], SE = HC[k + 1], NW = HC[k + HN + 1], NE = HC[k + HN + 2];
  // same split as THREE.PlaneGeometry rotated -90° about X: triangles (NW,SW,NE) and (SW,SE,NE)
  return fv >= fu ? SW + (NE - NW) * fu + (NW - SW) * fv : SW + (SE - SW) * fu + (NE - SE) * fv;
};
export const gridSegments = () => HN;

// ---------- districts (procedural street grids) ----------
export const DISTRICTS = [
  { x: -680, n: 20, a: 28, sx: 62, sy: 46, w: 5.5 },
  { x: -230, n: 640, a: -15, sx: 78, sy: 58, w: 6 },
  { x: 470, n: 760, a: 3, sx: 92, sy: 66, w: 7 },
  { x: 860, n: 40, a: -8, sx: 76, sy: 56, w: 7 },
  { x: 330, n: -800, a: 38, sx: 70, sy: 54, w: 6 },
  { x: -600, n: -760, a: 14, sx: 60, sy: 46, w: 5 },
  { x: -60, n: 240, a: 20, sx: 58, sy: 46, w: 5 },
  { x: 820, n: -700, a: -20, sx: 72, sy: 52, w: 6 },
];
DISTRICTS.forEach((d) => { const r = (d.a * Math.PI) / 180; d.c = Math.cos(r); d.s = Math.sin(r); });

export function districtAt(x, n) {
  const wx = x + 70 * fbm(x / 320, n / 320), wn = n + 70 * fbm(x / 320 + 31, n / 320 - 17);
  let best = 0, bd = 1e18;
  for (let i = 0; i < DISTRICTS.length; i++) {
    const d = DISTRICTS[i], dd = (wx - d.x) ** 2 + (wn - d.n) ** 2;
    if (dd < bd) { bd = dd; best = i; }
  }
  return best;
}
export function toLocal(d, x, n) {
  const px = x - d.x, pn = n - d.n;
  return [px * d.c + pn * d.s, -px * d.s + pn * d.c];
}
export function toWorld(d, u, v) {
  return [d.x + u * d.c - v * d.s, d.n + u * d.s + v * d.c];
}

// business intensity 0..1
export function intensity(x, n) {
  const g = (cx, cn, r, k) => k * Math.exp(-((x - cx) ** 2 + (n - cn) ** 2) / (r * r));
  return Math.min(1, 0.18 + g(350, 900, 330, 0.85) + g(-60, 480, 260, 0.6) + g(1000, -260, 380, 0.75) + g(780, -150, 220, 0.45) + g(-450, 180, 230, 0.5) + g(500, 300, 250, 0.35) + g(0, -850, 300, 0.25));
}

// ---------- land-use mask ----------
// classes: 0 buildable, 1 minor street, 2 major road + sidewalk, 3 park/forest, 4 plaza/reserved, 5 water, 6 temple gravel
export const MASK_RES = 2048;
export const M_PER_PX = (2 * HALF) / MASK_RES;

export function buildMask() {
  const R = MASK_RES, S = R / (2 * HALF);
  const toPx = (x, n) => [(x + HALF) * S, (HALF - n) * S];
  const mk = () => { const c = new OffscreenCanvasOr(R, R); return c; };
  // Canvas A: R=road, G=park, B=water (additive); Canvas B: R=plaza/reserved, G=temple
  const A = mk(), B = mk();
  const a = A.getContext('2d'), b = B.getContext('2d');
  for (const g of [a, b]) { g.fillStyle = '#000'; g.fillRect(0, 0, R, R); g.globalCompositeOperation = 'lighter'; g.lineCap = 'round'; g.lineJoin = 'round'; }
  const path = (g, pts) => { g.beginPath(); pts.forEach(([x, n], i) => { const [px, py] = toPx(x, n); i ? g.lineTo(px, py) : g.moveTo(px, py); }); };

  // parks (G)
  a.fillStyle = '#00ff00';
  path(a, SHIBA_PARK); a.closePath(); a.fill();
  a.beginPath(); a.arc(...toPx(ATAGO.x, ATAGO.n), ATAGO.r * S, 0, 7); a.fill();
  // pocket parks
  const pr = rng(91);
  for (let i = 0; i < 26; i++) {
    const x = -950 + pr() * 1900, n = -950 + pr() * 1900;
    if (inPoly(x, n, SHIBA_PARK)) continue;
    a.beginPath(); a.arc(...toPx(x, n), (14 + pr() * 22) * S, 0, 7); a.fill();
  }
  // water (B)
  a.strokeStyle = '#0000ff'; a.lineWidth = 15 * S; path(a, RIVER); a.stroke();
  a.fillStyle = '#0000ff'; a.beginPath(); a.arc(...toPx(POND.x, POND.n), POND.r * S, 0, 7); a.fill();
  // major roads (R) incl. 3 m sidewalks each side
  a.strokeStyle = '#ff0000';
  for (const r of ROADS) { a.lineWidth = (r.w + 6) * S; path(a, r.pts); a.stroke(); }

  // reserved / plazas (canvas B, R)
  b.fillStyle = '#ff0000';
  b.beginPath(); b.arc(...toPx(0, 0), TOWER_SITE.r * S, 0, 7); b.fill();
  for (const L of LANDMARKS) {
    const pad = L.style === 'slab' || L.style === 'hotel' ? 14 : 22;
    const c = toPx(L.x, L.n);
    b.save(); b.translate(c[0], c[1]); b.rotate((-L.rot * Math.PI) / 180);
    b.fillRect((-L.w / 2 - pad) * S, (-L.d / 2 - pad) * S, (L.w + 2 * pad) * S, (L.d + 2 * pad) * S);
    b.restore();
  }
  // Azabudai Hills central green (park channel on canvas A)
  a.fillStyle = '#00ff00'; a.beginPath(); a.arc(...toPx(-450, 140), 125 * S, 0, 7); a.fill();
  // temple compound (G)
  b.fillStyle = '#00ff00';
  const z = ZOJOJI, [zx0, zy0] = toPx(z.x0, z.n1), [zx1, zy1] = toPx(z.x1, z.n0);
  b.fillRect(zx0, zy0, zx1 - zx0, zy1 - zy0);
  // Atago shrine precinct
  b.beginPath(); b.arc(...toPx(ATAGO.x, ATAGO.n + 10), 24 * S, 0, 7); b.fill();

  // coarse district lookup (4 px cells) to keep the per-pixel pass cheap
  const G = R / 4, dgrid = new Uint8Array(G * G);
  for (let gy = 0; gy < G; gy++) for (let gx = 0; gx < G; gx++) dgrid[gy * G + gx] = districtAt((gx * 4 + 2) / S - HALF, HALF - (gy * 4 + 2) / S);
  const da = a.getImageData(0, 0, R, R).data, db = b.getImageData(0, 0, R, R).data;
  const cls = new Uint8Array(R * R), cov = new Uint8Array(R * R), dist = new Uint8Array(R * R);
  for (let py = 0; py < R; py++) {
    const n = HALF - (py + 0.5) / S;
    for (let px = 0; px < R; px++) {
      const x = (px + 0.5) / S - HALF, k = py * R + px, q = k * 4;
      let c = 0;
      if (da[q + 2] > 110) c = 5;
      else if (da[q] > 110) c = 2;
      else if (db[q + 1] > 110) c = 6;
      else if (db[q] > 110) c = 4;
      else if (da[q + 1] > 110) c = 3;
      if (c === 0 || c === 3) {
        // minor street grid (not inside parks)
        const di = dgrid[(py >> 2) * G + (px >> 2)], d = DISTRICTS[di];
        const [u, v] = toLocal(d, x, n);
        const du = Math.abs(u - Math.round(u / d.sx) * d.sx), dv = Math.abs(v - Math.round(v / d.sy) * d.sy);
        const dm = Math.min(du, dv), half = d.w / 2;
        const covg = Math.max(0, Math.min(1, half + 0.5 - dm));
        dist[k] = di;
        if (c === 0 && covg > 0) { cov[k] = Math.round(covg * 255); if (covg > 0.5) c = 1; }
        // park paths
        if (c === 3) {
          const pp = Math.abs(fbm(x / 60, n / 60)) ;
          if (pp < 0.035) { c = 3; cov[k] = 255; }
        }
      }
      cls[k] = c;
    }
  }
  return { cls, cov, dist, R, S };
}

// OffscreenCanvas fallback for browsers that lack it
function OffscreenCanvasOr(w, h) {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  const c = document.createElement('canvas'); c.width = w; c.height = h; return c;
}
export function makeCanvas(w, h) { return OffscreenCanvasOr(w, h); }

export function classAt(mask, x, n) {
  const { R, S } = mask;
  const px = Math.floor((x + HALF) * S), py = Math.floor((HALF - n) * S);
  if (px < 0 || py < 0 || px >= R || py >= R) return 9;
  return mask.cls[py * R + px];
}

// ---------- buildings ----------
// returns array of {x,n,w,d,h,rot(rad),base,type,color:[r,g,b],seed}
const PALETTE = {
  res: [[0.95, 0.94, 0.91], [0.88, 0.85, 0.79], [0.80, 0.74, 0.66], [0.66, 0.55, 0.47], [0.93, 0.90, 0.84], [0.58, 0.55, 0.52], [0.85, 0.77, 0.68], [0.76, 0.66, 0.60], [0.90, 0.86, 0.80], [0.72, 0.70, 0.66]],
  office: [[0.74, 0.77, 0.80], [0.62, 0.66, 0.70], [0.82, 0.81, 0.78], [0.52, 0.55, 0.60], [0.88, 0.87, 0.84], [0.56, 0.48, 0.44], [0.70, 0.66, 0.60], [0.42, 0.46, 0.52]],
  tower: [[0.56, 0.62, 0.68], [0.66, 0.71, 0.76], [0.48, 0.54, 0.60], [0.74, 0.77, 0.80]],
};
export function buildCity(mask) {
  const out = [], R = rng(7);
  const ok = (x, n) => classAt(mask, x, n) === 0;
  const pick = (arr) => arr[Math.floor(R() * arr.length)];

  for (let di = 0; di < DISTRICTS.length; di++) {
    const d = DISTRICTS[di];
    const span = 1600;
    for (let i = -Math.ceil(span / d.sx); i <= Math.ceil(span / d.sx); i++) {
      for (let j = -Math.ceil(span / d.sy); j <= Math.ceil(span / d.sy); j++) {
        const u0 = i * d.sx + d.w / 2, u1 = (i + 1) * d.sx - d.w / 2;
        const v0 = j * d.sy + d.w / 2, v1 = (j + 1) * d.sy - d.w / 2;
        const [cx, cn] = toWorld(d, (u0 + u1) / 2, (v0 + v1) / 2);
        if (Math.abs(cx) > HALF + 40 || Math.abs(cn) > HALF + 40) continue;
        if (districtAt(cx, cn) !== di) continue;
        const I = intensity(cx, cn);
        // big plot: merge whole block into one tall building in business areas
        let big = I > 0.55 && R() < (I - 0.45) * 0.9;
        const lots = [];
        const lotMax0 = 9 + I * I * 40 + R() * 8;
        const split = (a0, a1, b0, b1, depth, lotMax) => {
          const A = a1 - a0, B = b1 - b0;
          if ((A <= lotMax && B <= lotMax) || depth > 7) { lots.push([a0, a1, b0, b1]); return; }
          const t = 0.35 + R() * 0.3;
          if (A >= B) { const m = a0 + A * t; split(a0, m, b0, b1, depth + 1, lotMax); split(m, a1, b0, b1, depth + 1, lotMax); }
          else { const m = b0 + B * t; split(a0, a1, b0, m, depth + 1, lotMax); split(a0, a1, m, b1, depth + 1, lotMax); }
        };
        if (big) {
          // whole block must be clear, otherwise fall back to normal lots
          let clear = true;
          for (const su of [-0.42, 0, 0.42]) for (const sv of [-0.42, 0, 0.42]) {
            const [px, pn] = toWorld(d, (u0 + u1) / 2 + su * (u1 - u0), (v0 + v1) / 2 + sv * (v1 - v0));
            if (!ok(px, pn)) clear = false;
          }
          if (!clear) big = false;
        }
        split(u0, u1, v0, v1, 0, big ? 999 : lotMax0);
        for (const [a0, a1, b0, b1] of lots) {
          const sb = big ? 3 + R() * 3 : 0.5 + R() * 1.3;
          const w = a1 - a0 - 2 * sb, dd = b1 - b0 - 2 * sb;
          if (w < 4 || dd < 4) continue;
          const uc = (a0 + a1) / 2, vc = (b0 + b1) / 2;
          const [x, n] = toWorld(d, uc, vc);
          // footprint test
          let good = ok(x, n);
          for (const [su, sv] of [[-0.45, -0.45], [0.45, -0.45], [-0.45, 0.45], [0.45, 0.45], [0, 0.45], [0.45, 0], [-0.45, 0], [0, -0.45]]) {
            if (!good) break;
            const [px, pn] = toWorld(d, uc + su * w, vc + sv * dd);
            good = ok(px, pn);
          }
          if (!good) continue;
          if (R() < 0.04 && !big) continue; // vacant lot / parking
          const area = w * dd;
          let h, type, color;
          const Ii = intensity(x, n) * (0.8 + R() * 0.4);
          if (big || (area > 900 && R() < Ii * 0.6)) {
            h = 50 + Ii * 110 + R() * 60 * Ii; type = R() < 0.6 ? 4 : 1; color = pick(type === 4 ? PALETTE.tower : PALETTE.office);
          } else if (R() < Ii * 0.9) {
            h = 3.8 * Math.round(4 + R() * (6 + Ii * 14)); type = 1; color = pick(PALETTE.office);
          } else if (R() < 0.7 - Ii && area < 260) {
            h = 3 * (2 + Math.floor(R() * 2)); type = 0; color = pick(PALETTE.res);
          } else {
            h = 3 * Math.round(3 + R() * R() * (6 + Ii * 10)); type = 2; color = pick(PALETTE.res);
          }
          h = Math.min(h, 230);
          const jit = (R() - 0.5) * 0.06;
          color = color.map((c) => Math.max(0, Math.min(1, c + jit)));
          let base = 1e9;
          for (const [su, sv] of [[0, 0], [-0.5, -0.5], [0.5, -0.5], [-0.5, 0.5], [0.5, 0.5]]) {
            const [px, pn] = toWorld(d, uc + su * w, vc + sv * dd);
            base = Math.min(base, height(px, pn));
          }
          const rot = (d.a * Math.PI) / 180;
          out.push({ x, n, w, d: dd, h, rot, base: base - 2, type, color, seed: R() });
          // podium + setback tower for tall ones
          if (h > 70 && w > 26 && dd > 26 && R() < 0.5) {
            out[out.length - 1].h = 12 + R() * 10;
            out[out.length - 1].type = 1;
            out.push({ x, n, w: w * 0.62, d: dd * 0.62, h, rot, base: base - 2, type, color, seed: R() });
          }
          // roof clutter
          if (h > 12 && type !== 0) {
            const k = 1 + Math.floor(R() * 3);
            for (let q = 0; q < k; q++) {
              const cw = 2 + R() * Math.min(8, w * 0.3), cd = 2 + R() * Math.min(8, dd * 0.3);
              const ou = (R() - 0.5) * (w - cw) * 0.8, ov = (R() - 0.5) * (dd - cd) * 0.8;
              const [px, pn] = toWorld(d, uc + ou, vc + ov);
              const top = out[out.length - 1];
              out.push({ x: px, n: pn, w: cw, d: cd, h: 1.5 + R() * 3.5, rot, base: base - 2 + top.h, type: 3, color: [0.74, 0.74, 0.72], seed: R() });
            }
          }
        }
      }
    }
  }
  return out;
}

// ---------- trees ----------
// species: 0 evergreen broadleaf, 1 cherry, 2 ginkgo, 3 maple, 4 zelkova, 5 pine
export const SPECIES = 10;
export function buildTrees(mask) {
  const trees = [], R = rng(23);
  const pickSp = (w) => { let r = R(), acc = 0; for (let i = 0; i < w.length; i++) { acc += w[i]; if (r < acc) return i; } return 0; };
  const PARK = [0.45, 0.2, 0.1, 0.15, 0.1, 0];
  const ATAGO_W = [0.6, 0.22, 0.03, 0.15, 0, 0];
  const TEMPLE = [0.1, 0.25, 0.2, 0.1, 0, 0.35];
  const add = (x, n, sp, s) => {
    const r = (sp === 5 ? 3.2 : 3.4) * s, h = (sp === 5 ? 9 : sp === 2 ? 15 : 11) * s;
    trees.push({ x, n, y: height(x, n), sp, r, h, rot: R() * 6.283, seed: R() });
  };
  // forests
  for (let i = 0; i < 90000; i++) {
    const x = -HALF + R() * 2 * HALF, n = -HALF + R() * 2 * HALF;
    const c = classAt(mask, x, n);
    if (c === 3) {
      const atago = Math.hypot(x - ATAGO.x, n - ATAGO.n) < ATAGO.r + 5;
      const inShiba = inPoly(x, n, SHIBA_PARK);
      // keep a few lawns open
      if (inShiba && fbm(x / 90 + 5, n / 90) > 0.32) continue;
      if (!inShiba && !atago && R() < 0.35) continue;
      add(x, n, pickSp(atago ? ATAGO_W : PARK), 0.75 + R() * 0.7);
    } else if (c === 6 && R() < 0.06) {
      // temple compound: keep central axis open
      if (Math.abs(n + 128) < 28 && x > 200) continue;
      if (Math.hypot(x - 235, n + 133) < 45) continue;
      add(x, n, pickSp(TEMPLE), 0.8 + R() * 0.5);
    } else if (c === 4 && R() < 0.03 && Math.hypot(x, n) > TOWER_SITE.r + 4) {
      add(x, n, pickSp([0.5, 0.3, 0.1, 0.1, 0, 0]), 0.7 + R() * 0.4);
    } else if (c === 0 && R() < 0.0035) {
      add(x, n, pickSp([0.55, 0.15, 0.05, 0.15, 0.1, 0]), 0.5 + R() * 0.4);
    }
  }
  // street trees along major roads (sidewalks)
  for (const road of ROADS) {
    const sp = road.name.includes('日比谷') || road.name.includes('桜田') ? 2 : road.name.includes('参道') ? 2 : 4;
    for (let i = 0; i < road.pts.length - 1; i++) {
      const [ax, an] = road.pts[i], [bx, bn] = road.pts[i + 1];
      const L = Math.hypot(bx - ax, bn - an), tx = (bx - ax) / L, tn = (bn - an) / L;
      for (let s = 6; s < L; s += 11) {
        for (const side of [-1, 1]) {
          const off = road.w / 2 + 1.6;
          const x = ax + tx * s - tn * off * side, n = an + tn * s + tx * off * side;
          if (Math.abs(x) > HALF - 3 || Math.abs(n) > HALF - 3) continue;
          if (distToPolyline(x, n, RIVER) < 14) continue;
          let near = false;
          for (const r2 of ROADS) if (r2 !== road && distToPolyline(x, n, r2.pts) < r2.w / 2 + 1) { near = true; break; }
          if (near) continue;
          add(x, n, sp, 0.62 + R() * 0.15);
        }
      }
    }
  }
  return trees;
}

// ---------- solar position (NOAA approximation) ----------
export const LAT = 35.6586, LON = 139.7454;
export const SEASON_DAY = [100, 190, 325, 25];      // cherry blossom, mid-summer, momiji, mid-winter
export function sunPosition(minute, season) {
  const rad = Math.PI / 180, lat = LAT * rad;
  const d = SEASON_DAY[season], g = (2 * Math.PI * (d - 1)) / 365;
  const dec = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g) - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
  const eq = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
  const noon = 720 - 4 * (LON - 135) - eq;
  const ha = (minute - noon) * 0.25 * rad;
  const alt = Math.asin(Math.sin(lat) * Math.sin(dec) + Math.cos(lat) * Math.cos(dec) * Math.cos(ha));
  const az = Math.atan2(-Math.cos(dec) * Math.sin(ha), Math.sin(lat) * Math.cos(dec) * Math.cos(ha) - Math.cos(lat) * Math.sin(dec));
  // az measured from south, positive toward east
  const halfDay = Math.acos((Math.sin(-0.83 * rad) - Math.sin(lat) * Math.sin(dec)) / (Math.cos(lat) * Math.cos(dec))) / rad * 4;
  return { alt: alt / rad, az, east: Math.cos(alt) * Math.sin(az), north: -Math.cos(alt) * Math.cos(az), up: Math.sin(alt), sunrise: noon - halfDay, sunset: noon + halfDay };
}
