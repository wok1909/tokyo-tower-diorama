import * as THREE from 'three';
import { SKIP_NAMES as LMSKIP_N, SKIP_IDX as LMSKIP_I } from './landmarks.js';
import * as W from './world.js';

// Data from OpenStreetMap (© OpenStreetMap contributors, ODbL), pre-clipped by tools/build_data.py.
// Coordinates are decimetres in the local frame (x east, n north) centred on Tokyo Tower.

export const RC = { motorway: 0, motorway_link: 1, trunk: 2, trunk_link: 3, primary: 4, primary_link: 5, secondary: 6, secondary_link: 7, tertiary: 8, tertiary_link: 9, unclassified: 10, residential: 11, service: 12, pedestrian: 13, footway: 14, steps: 15, pedarea: 16 };
export const ROAD_W = [15, 7, 22, 8, 18, 7, 13, 6, 9.5, 6, 6, 5, 3.5, 5, 1.8, 2.2];
const LANES = [2, 1, 3, 1, 2, 1, 2, 1, 1, 1, 1, 1, 1, 0, 0, 0];

function pts(flat) { const o = []; for (let i = 0; i < flat.length; i += 2) o.push([flat[i] / 10, flat[i + 1] / 10]); return o; }

export function decode(raw) {
  const d = {};
  d.buildings = raw.buildings.map(([p, h, mh, kind, est, col, name]) => ({ p: pts(p), h, mh, kind, est, col, name }));
  d.roads = raw.roads.map(([c, p, bridge, tunnel, layer, ow, lanes, name]) => ({ c, p: pts(p), bridge, tunnel, layer, ow, lanes: lanes || LANES[c] || 1, name }));
  d.areas = raw.areas.map(([k, p, name]) => ({ k, p: pts(p), name }));
  d.water = raw.water.map(([k, p]) => ({ k, p: pts(p) }));
  d.rail = raw.rail.map(([k, p, bridge, layer]) => ({ k, p: pts(p), bridge, layer }));
  d.trees = raw.trees.map((p) => [p[0] / 10, p[1] / 10]);
  d.rows = raw.rows.map(pts);
  d.river = pts(raw.river);
  // elevated expressway segments
  const groundEnds = new Set();
  const key = ([x, n]) => `${Math.round(x)},${Math.round(n)}`;
  for (const r of d.roads) if (r.c <= 12 && !r.bridge && !(r.layer > 0) && !r.tunnel) { groundEnds.add(key(r.p[0])); groundEnds.add(key(r.p[r.p.length - 1])); }
  for (const r of d.roads) {
    r.elev = null;
    if (r.c <= 1 && (r.bridge || r.layer > 0) && !r.tunnel) {
      const top = 10 + 5.5 * Math.max(0, (r.layer || 1) - 1);
      const s = [0]; for (let i = 1; i < r.p.length; i++) s.push(s[i - 1] + Math.hypot(r.p[i][0] - r.p[i - 1][0], r.p[i][1] - r.p[i - 1][1]));
      const L = s[s.length - 1];
      const a = groundEnds.has(key(r.p[0])) ? 0 : 1, b = groundEnds.has(key(r.p[r.p.length - 1])) ? 0 : 1;
      const ramp = Math.min(140, L * 0.5);
      r.elev = s.map((v) => {
        let k = 1;
        if (!a) k = Math.min(k, smooth01(v / ramp));
        if (!b) k = Math.min(k, smooth01((L - v) / ramp));
        return top * k;
      });
    }
  }
  return d;
}
const smooth01 = (t) => { t = Math.min(1, Math.max(0, t)); return t * t * (3 - 2 * t); };

// ------------------------------------------------------------------ mask (1 m)
// cls: 0 open, 1 road, 2 building, 3 park, 4 forest, 5 water, 6 gravel (temple, cemetery), 7 pitch/school/paved
// every building footprint (OSM + PLATEAU) in local metres, cached on the data object
export function allFeet(d) {
  if (d._feet) return d._feet;
  const out = d.buildings.map((b) => b.p);
  for (const e of d.plateau || []) {
    const f = e[0] === -1 ? e[5] : e[6];
    if (!f || f.length < 6) continue;
    const p = []; for (let i = 0; i < f.length; i += 2) p.push([f[i] / 10, f[i + 1] / 10]);
    out.push(p);
  }
  d._feet = out;
  return out;
}
export function buildMask(d) {
  const R = W.MASK_RES, S = R / (2 * W.HALF);
  const A = W.makeCanvas(R, R), B = W.makeCanvas(R, R);
  const a = A.getContext('2d'), b = B.getContext('2d');
  for (const g of [a, b]) { g.fillStyle = '#000'; g.fillRect(0, 0, R, R); g.globalCompositeOperation = 'lighter'; g.lineCap = 'round'; g.lineJoin = 'round'; }
  const path = (g, p, close) => { g.beginPath(); p.forEach(([x, n], i) => { const px = (x + W.HALF) * S, py = (W.HALF - n) * S; i ? g.lineTo(px, py) : g.moveTo(px, py); }); if (close) g.closePath(); };
  for (const ar of d.areas) {
    const ch = { 0: '#ff0000', 1: '#00ff00', 2: null, 3: '#0000ff', 4: null, 5: null, 6: null, 7: '#0000ff' }[ar.k];
    if (ar.k === 2) { a.fillStyle = '#0000ff'; path(a, ar.p, true); a.fill(); continue; }
    if (ch) { b.fillStyle = ch; path(b, ar.p, true); b.fill(); }
  }
  a.strokeStyle = '#0000ff';
  for (const w of d.water) { a.lineWidth = (w.k === 0 ? 14 : 3) * S; path(a, w.p); a.stroke(); }
  a.strokeStyle = '#ff0000';
  for (const r of d.roads) {
    if (r.c > 12 || r.elev) continue;
    a.lineWidth = (ROAD_W[r.c] + (r.c <= 8 ? 4 : 0)) * S; path(a, r.p); a.stroke();
  }
  a.fillStyle = '#00ff00';
  for (const p of allFeet(d)) { path(a, p, true); a.fill(); }
  const da = a.getImageData(0, 0, R, R).data, db = b.getImageData(0, 0, R, R).data;
  const cls = new Uint8Array(R * R);
  for (let k = 0, q = 0; k < R * R; k++, q += 4) {
    let c = 0;
    if (da[q + 1] > 100) c = 2;
    else if (da[q + 2] > 110) c = 5;
    else if (da[q] > 110) c = 1;
    else if (db[q + 1] > 110) c = 4;
    else if (db[q] > 110) c = 3;
    else if (db[q + 2] > 110) c = 6;
    cls[k] = c;
  }
  return { cls, R, S };
}
export function classAt(m, x, n) {
  const px = Math.floor((x + W.HALF) * m.S), py = Math.floor((W.HALF - n) * m.S);
  if (px < 0 || py < 0 || px >= m.R || py >= m.R) return 9;
  return m.cls[py * m.R + px];
}

// ------------------------------------------------------------------ ground texture
const G = {
  urban: ['#a9a8a3', '#a7a6a1', '#aaa7a0', '#e8ebee'],
  apron: ['#bdbbb5', '#bbb9b3', '#bcb9b2', '#eceff1'],
  lot: ['#6f7174', '#6d6f72', '#6f7072', '#e1e5e8'],
  yard: ['#5f8a45', '#557f3e', '#77783f', '#e3e8eb'],
  park: ['#93c068', '#73a34f', '#a39f5a', '#eaeef1'],
  forest: ['#668c47', '#557f3d', '#727240', '#d9e0e3'],
  water: ['#4f8189', '#467a82', '#527b7e', '#5d7c84'],
  gravel: ['#ddd5c4', '#dbd2c0', '#d8cdb9', '#eff1f3'],
  pitch: ['#a9c98a', '#8cb86c', '#a8b07a', '#e9edf0'],
  paved: ['#b9b6b0', '#b6b3ad', '#b6b2aa', '#dfe3e6'],
  school: ['#d8c9a8', '#d6c6a4', '#d3c19d', '#eceff1'],
  side: ['#bdb6aa', '#bab3a7', '#bbb2a3', '#e1e5e8'],
  asphalt: ['#65686d', '#606368', '#65676b', '#585d63'],
  minor: ['#8e8f92', '#8b8c8f', '#8f8d8b', '#b9bec4'],
  path: ['#d9cdb4', '#d6c9ae', '#d4c3a4', '#f1f3f5'],
  rail: ['#8a8077', '#857b72', '#887d72', '#c9cdd1'],
};
export function paintGround(d, season, T, renderer, mask) {
  const s = T / (2 * W.HALF);
  const cv = W.makeCanvas(T, T), g = cv.getContext('2d');
  const C = (k) => G[k][season];
  g.fillStyle = C('urban'); g.fillRect(0, 0, T, T);
  const path = (p, close) => { g.beginPath(); p.forEach(([x, n], i) => { const px = (x + W.HALF) * s, py = (W.HALF - n) * s; i ? g.lineTo(px, py) : g.moveTo(px, py); }); if (close) g.closePath(); };
  g.lineCap = 'round'; g.lineJoin = 'round';
  const AREA_COL = ['park', 'forest', 'water', 'gravel', 'pitch', 'paved', 'school', 'gravel'];
  for (const a of d.areas) { g.fillStyle = C(AREA_COL[a.k]); path(a.p, true); g.fill(); }
  // pitches get court lines
  g.strokeStyle = 'rgba(255,255,255,0.55)'; g.lineWidth = 0.3 * s;
  for (const a of d.areas) if (a.k === 4) { path(a.p, true); g.stroke(); }
  // water
  g.strokeStyle = season === 3 ? '#b9bec3' : '#9d9a93';                 // concrete channel walls
  for (const w of d.water) if (w.k === 0) { g.lineWidth = 22 * s; path(w.p); g.stroke(); }
  g.strokeStyle = C('water');
  for (const w of d.water) { g.lineWidth = (w.k === 0 ? 7 : 3) * s; path(w.p); g.stroke(); }
  // rail on ground
  for (const r of d.rail) { if (r.bridge || r.layer > 0) continue; g.strokeStyle = C('rail'); g.lineWidth = 4.5 * s; path(r.p); g.stroke(); g.strokeStyle = '#5b5650'; g.lineWidth = 0.25 * s; for (const o of [-0.75, 0.75]) { path(offsetLine(r.p, o)); g.stroke(); } }
  // pedestrian areas / footways under roads
  g.fillStyle = C('path');
  for (const r of d.roads) if (r.c === 16) { path(r.p, true); g.fill(); }
  // footpaths: gravel in parks and woods, pavers in the city (the terrain shader redraws both sharp close up)
  markParkPaths(d);
  for (const r of d.roads) if (r.c === 13 || r.c === 14 || r.c === 15) {
    g.strokeStyle = r._park ? C('path') : ['#c2bcb1', '#bfb9ae', '#c0b8ab', '#d9dcdf'][season];
    g.lineWidth = ROAD_W[r.c] * s; path(r.p); g.stroke();
  }
  // vehicular roads are real geometry (roads.js); nothing painted here
  // (aprons, car spaces and shrub strips around buildings are drawn by the terrain shader from the lot field)
  // hero zone around the tower: graded aerial photo, feathered into the painted map
  if (d.ortho) {
    const o = d.ortho, R0 = 240, R1 = 330;
    const px = (x) => (x + W.HALF) * s, py = (n) => (W.HALF - n) * s;
    const X0 = px(o.x0), Y0 = py(o.n1), WW = px(o.x1) - X0, HH = py(o.n0) - Y0;
    const lc = W.makeCanvas(Math.ceil(WW), Math.ceil(HH)), lg = lc.getContext('2d');
    lg.filter = season === 3 ? 'saturate(0.35) brightness(1.25) contrast(0.8)' : season === 2 ? 'saturate(0.85) sepia(0.15) brightness(1.1) contrast(0.88)' : 'saturate(0.85) brightness(1.12) contrast(0.86)';
    lg.drawImage(o.img, 0, 0, lc.width, lc.height);
    lg.filter = 'none';
    if (season === 3) { lg.globalCompositeOperation = 'screen'; lg.fillStyle = 'rgba(200,210,220,0.45)'; lg.fillRect(0, 0, lc.width, lc.height); }
    // feather: radial falloff around the tower, also clipped to the photo extent
    lg.globalCompositeOperation = 'destination-in';
    const cx = px(0) - X0, cy = py(0) - Y0;
    const rg = lg.createRadialGradient(cx, cy, R0 * s, cx, cy, R1 * s);
    rg.addColorStop(0, 'rgba(0,0,0,1)'); rg.addColorStop(1, 'rgba(0,0,0,0)');
    lg.fillStyle = rg; lg.fillRect(0, 0, lc.width, lc.height);
    g.drawImage(lc, X0, Y0);
  }
  // contact ambient occlusion around building footprints
  {
    // footprints rasterised once at 1 m/px, then composited with a single blur
    const A = 2048, sa = A / (2 * W.HALF), ao = W.makeCanvas(A, A), ag = ao.getContext('2d');
    ag.fillStyle = season === 3 ? 'rgba(40,50,60,0.34)' : 'rgba(30,28,24,0.4)';
    for (const fp of allFeet(d)) { ag.beginPath(); fp.forEach(([x, n], i) => { const px = (x + W.HALF) * sa, py = (W.HALF - n) * sa; i ? ag.lineTo(px, py) : ag.moveTo(px, py); }); ag.closePath(); ag.fill(); }
    g.save(); g.filter = `blur(${Math.max(2, Math.round(2.2 * s))}px)`; g.drawImage(ao, 0, 0, T, T); g.restore();
  }
  // (unbuilt open land -- lawns and shrub patches -- is drawn by the terrain shader from buildOpenTex: sharp at any zoom)
  if (d.sitePaint) d.sitePaint(g, s, season);
  // macro mottling: multi-octave value noise, luminance (soft-light) + a faint green/ochre tint
  {
    const M = 1024, nc = W.makeCanvas(M, M), nctx = nc.getContext('2d'), img = nctx.createImageData(M, M);
    const tc = W.makeCanvas(M, M), tctx = tc.getContext('2d'), timg = tctx.createImageData(M, M);
    const vn = valueNoise(911);
    for (let y = 0; y < M; y++) for (let x = 0; x < M; x++) {
      const u = x / M * 2000, v = y / M * 2000;
      const l = vn(u / 90, v / 90) * 0.45 + vn(u / 23, v / 23) * 0.3 + vn(u / 6, v / 6) * 0.25;
      const t = vn(u / 140 + 50, v / 140);
      const k = (y * M + x) * 4;
      const L = Math.max(0, Math.min(255, 128 + (l - 0.5) * 120));
      img.data[k] = img.data[k + 1] = img.data[k + 2] = L; img.data[k + 3] = 255;
      if (t > 0.5) { timg.data[k] = 110; timg.data[k + 1] = 140; timg.data[k + 2] = 70; } else { timg.data[k] = 170; timg.data[k + 1] = 140; timg.data[k + 2] = 95; }
      timg.data[k + 3] = Math.round(Math.abs(t - 0.5) * 2 * (season === 3 ? 10 : 40));
    }
    nctx.putImageData(img, 0, 0); tctx.putImageData(timg, 0, 0);
    g.save(); g.imageSmoothingQuality = 'high';
    g.globalCompositeOperation = 'soft-light'; g.globalAlpha = 0.9; g.drawImage(nc, 0, 0, T, T);
    g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1; g.drawImage(tc, 0, 0, T, T);
    g.restore();
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
  return tex;
}
// a footpath is a park path (gravel) when its middle lies in a park or wood; otherwise it is city paving
export function markParkPaths(d) {
  if (d._parkPaths) return;
  d._parkPaths = true;
  const parks = d.areas.filter((a) => a.k === 0 || a.k === 1).map((a) => a.p);
  const inP = (x, n, p) => { let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i][1] > n) !== (p[j][1] > n) && x < ((p[j][0] - p[i][0]) * (n - p[i][1])) / (p[j][1] - p[i][1]) + p[i][0]) c = !c; return c; };
  for (const r of d.roads) if (r.c === 13 || r.c === 14 || r.c === 15) { const m = r.p[r.p.length >> 1]; r._park = parks.some((p) => inP(m[0], m[1], p)); }
}
// Unbuilt open land: where lawns / shrub patches grow
// B = park-path zone (the shader paints footpaths there as gravel, elsewhere as pavers). (strongest on slopes -- Tokyo's hillsides are mostly
// wooded). R = growth field (the shader thresholds it, so the outline stays sharp), G = how wooded.
export function buildOpenTex(d, mask) {
  const M = 1024, out = new Uint8Array(M * M * 4), vn = valueNoise(377);
  for (let j = 0; j < M; j++) for (let i = 0; i < M; i++) {
    const wx = (i + 0.5) / M * 2000 - W.HALF, wn = (j + 0.5) / M * 2000 - W.HALF;
    if (classAt(mask, wx, wn) !== 0 || heroW(d, wx, wn) > 0.99) continue;
    const sl = openSlope(wx, wn);
    const nz = vn(wx / 35 + 9, wn / 35) * 0.65 + vn(wx / 9, wn / 9) * 0.35;
    const k = (j * M + i) * 4;
    out[k] = Math.max(0, Math.min(255, Math.round(128 + (nz - 0.55 + sl * 1.6) * 255)));
    out[k + 1] = sl > 0.18 ? 153 : 38; out[k + 3] = 255;
  }
  markParkPaths(d);
  const tm = 2000 / M;
  for (const r of d.roads) {
    if (!r._park) continue;
    const R = ROAD_W[r.c] / 2 + 1.5, R2 = R * R;
    for (let q = 0; q < r.p.length - 1; q++) {
      const [ax, an] = r.p[q], [bx, bn] = r.p[q + 1], dx = bx - ax, dn = bn - an, L2 = dx * dx + dn * dn || 1e-9;
      const i0 = Math.max(0, Math.floor((Math.min(ax, bx) - R + W.HALF) / tm)), i1 = Math.min(M - 1, Math.ceil((Math.max(ax, bx) + R + W.HALF) / tm));
      const j0 = Math.max(0, Math.floor((Math.min(an, bn) - R + W.HALF) / tm)), j1 = Math.min(M - 1, Math.ceil((Math.max(an, bn) + R + W.HALF) / tm));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const x = (i + 0.5) * tm - W.HALF - ax, n = (j + 0.5) * tm - W.HALF - an;
        let t = (x * dx + n * dn) / L2; t = t < 0 ? 0 : t > 1 ? 1 : t;
        const ex = x - dx * t, en = n - dn * t;
        if (ex * ex + en * en < R2) out[(j * M + i) * 4 + 2] = 255;
      }
    }
  }
  const tex = new THREE.DataTexture(out, M, M, THREE.RGBAFormat);
  tex.magFilter = tex.minFilter = THREE.LinearFilter; tex.colorSpace = THREE.NoColorSpace; tex.needsUpdate = true;
  return tex;
}
export const groundColor = (k, season) => G[k][season];
// ortho photo helpers: hero-zone weight (1 inside, 0 outside) and vegetation test
export function heroW(d, x, n) {
  if (!d.ortho) return 0;
  const r = Math.hypot(x, n); return r < 240 ? 1 : r > 330 ? 0 : (330 - r) / 90;
}
function orthoRGB(o, x, n) {
  const i = Math.floor((x - o.x0) / (o.x1 - o.x0) * o.w), j = Math.floor((o.n1 - n) / (o.n1 - o.n0) * o.h);
  if (i < 0 || j < 0 || i >= o.w || j >= o.h) return null;
  const k = (j * o.w + i) * 4; return [o.px[k], o.px[k + 1], o.px[k + 2]];
}
export function openSlope(x, n) {
  const e = 6, dx = W.height(x + e, n) - W.height(x - e, n), dn = W.height(x, n + e) - W.height(x, n - e);
  return Math.hypot(dx, dn) / (2 * e) / W.VEX;
}
function valueNoise(seed) {
  const P = new Float32Array(256 * 256), R = W.rng(seed);
  for (let i = 0; i < P.length; i++) P[i] = R();
  return (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
    const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
    const a = P[((yi & 255) << 8) | (xi & 255)], b = P[((yi & 255) << 8) | ((xi + 1) & 255)];
    const c = P[(((yi + 1) & 255) << 8) | (xi & 255)], d = P[(((yi + 1) & 255) << 8) | ((xi + 1) & 255)];
    return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
  };
}
export function offsetLine(p, off) {
  return p.map((q, i) => {
    const a = p[Math.max(0, i - 1)], b = p[Math.min(p.length - 1, i + 1)];
    const dx = b[0] - a[0], dn = b[1] - a[1], L = Math.hypot(dx, dn) || 1;
    return [q[0] - (dn / L) * off, q[1] + (dx / L) * off];
  });
}

// ------------------------------------------------------------------ buildings
const PAL = {
  0: ['#efece4', '#e6dcc8', '#d8c7ab', '#c9b293', '#ede7da', '#cfc6b8', '#b49c84', '#e2d6c2', '#9b7b62', '#c7cdd1'],
  1: ['#c6ccd1', '#aeb4ba', '#dcd9d1', '#8e959c', '#e8e5dd', '#9c8576', '#b9ad9d', '#6c7279', '#c9b59a', '#8c5a48', '#d7d0c4'],
  2: ['#f1eee7', '#e8dfcf', '#dccbb2', '#c9b39a', '#eee8dc', '#bba48f', '#dcd6cc', '#d2c2a8', '#a9826a', '#e6d8c0'],
  3: ['#bdbbb6', '#a8a6a2'],
  4: ['#8f9ba7', '#a8b3bd', '#7b8794', '#b8c1c9', '#9aa5ae'],
};
const TYPE = [0, 1, 2, 3, 4, 5, 5];
PAL[5] = ['#7a4a33', '#6f4430', '#84533a'];
function hash(n) { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); }
export function polyArea(p) { let a = 0; for (let i = 0, j = p.length - 1; i < p.length; j = i++) a += p[j][0] * p[i][1] - p[i][0] * p[j][1]; return a / 2; }
export function inPoly(x, n, p) { let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) { const [xi, ni] = p[i], [xj, nj] = p[j]; if ((ni > n) !== (nj > n) && x < ((xj - xi) * (n - ni)) / (nj - ni) + xi) c = !c; } return c; }

export function buildBuildings(d) {
  const pos = [], nrm = [], col = [], info = [];
  const c = new THREE.Color();
  const tops = [];
  const push = (x, y, z, nx, ny, nz, r, g, b, i0, i1, i2, i3) => { pos.push(x, y, z); nrm.push(nx, ny, nz); col.push(r, g, b); info.push(i0, i1, i2, i3); };
  const quad = (a, b, cc, dd, nx, nz, rgb, inf) => {
    for (const v of [a, b, cc, a, cc, dd]) push(v[0], v[1], v[2], nx, 0, nz, rgb.r, rgb.g, rgb.b, ...inf);
  };
  const prism = (p, y0, y1, rgb, inf, bottom) => {
    // p: CCW ring in (x,n)
    for (let i = 0; i < p.length; i++) {
      const [x0, n0] = p[i], [x1, n1] = p[(i + 1) % p.length];
      const dx = x1 - x0, dn = n1 - n0, L = Math.hypot(dx, dn);
      if (L < 0.05) continue;
      quad([x0, y0, -n0], [x1, y0, -n1], [x1, y1, -n1], [x0, y1, -n0], dn / L, dx / L, rgb, inf);
    }
    const contour = p.map(([x, n]) => new THREE.Vector2(x, n));
    let faces;
    try { faces = THREE.ShapeUtils.triangulateShape(contour, []); } catch (e) { faces = []; }
    for (const f of faces) {
      let [ia, ib, ic] = f;
      const A = p[ia], B = p[ib], Cc = p[ic];
      // world: (x, y, -n); upward normal requires CCW order in (x,n)
      const cross = (B[0] - A[0]) * (Cc[1] - A[1]) - (B[1] - A[1]) * (Cc[0] - A[0]);
      if (cross < 0) [ib, ic] = [ic, ib];
      for (const k of [ia, ib, ic]) push(p[k][0], y1, -p[k][1], 0, 1, 0, rgb.r, rgb.g, rgb.b, ...inf);
      if (bottom) for (const k of [ia, ic, ib]) push(p[k][0], y0, -p[k][1], 0, -1, 0, rgb.r, rgb.g, rgb.b, ...inf);
    }
  };
  const roofed = [];
  d.buildings.forEach((b, bi) => {
    let p = b.p;
    if (polyArea(p) < 0) p = [...p].reverse();
    let g0 = Infinity;
    const step = Math.max(1, Math.floor(p.length / 12));
    for (let i = 0; i < p.length; i += step) g0 = Math.min(g0, W.height(p[i][0], p[i][1]));
    const seed = hash(bi + 0.5);
    const type = TYPE[b.kind];
    const pal = PAL[type] || PAL[1];
    c.set(pal[Math.floor(seed * pal.length) % pal.length]);
    if (b.col) { try { const t = new THREE.Color(); t.setStyle(b.col); t.offsetHSL(0, -0.45, 0); c.lerp(t, 0.4); } catch (e) { /* ignore */ } }
    c.offsetHSL(0, 0, (hash(bi + 9.1) - 0.5) * 0.06);
    if (b.kind === 5 || b.kind === 6) { roofed.push({ b, p, g0 }); return; }
    const y0 = b.mh > 0.5 ? g0 + b.mh : g0 - 1.5;
    const y1 = g0 + b.h;
    prism(p, y0, y1, c, [seed, type, g0, b.h], b.mh > 2);
    if (b.h >= 150) {
      let cx = 0, cn = 0; p.forEach(([x, n]) => { cx += x; cn += n; });
      tops.push([cx / p.length, y1 + 2, cn / p.length]);
    }
    // rooftop equipment on bigger flat roofs
    const A = polyArea(p);
    if ((type === 1 || type === 2 || type === 4) && A > 180 && b.h > 12 && !(b.mh > 0.5)) {
      let minx = 1e9, maxx = -1e9, minn = 1e9, maxn = -1e9;
      p.forEach(([x, n]) => { minx = Math.min(minx, x); maxx = Math.max(maxx, x); minn = Math.min(minn, n); maxn = Math.max(maxn, n); });
      const k = 1 + Math.floor(hash(bi + 3.3) * 3);
      const grey = new THREE.Color('#b4b4b0');
      for (let q = 0; q < k; q++) {
        const w = 2 + hash(bi * 7 + q) * Math.min(7, (maxx - minx) * 0.25), dd = 2 + hash(bi * 11 + q) * Math.min(7, (maxn - minn) * 0.25);
        const x = minx + (maxx - minx) * (0.25 + 0.5 * hash(bi * 13 + q)), n = minn + (maxn - minn) * (0.25 + 0.5 * hash(bi * 17 + q));
        if (!inPoly(x - w / 2, n - dd / 2, p) || !inPoly(x + w / 2, n + dd / 2, p) || !inPoly(x - w / 2, n + dd / 2, p) || !inPoly(x + w / 2, n - dd / 2, p)) continue;
        const hh = 1.5 + hash(bi * 19 + q) * 3;
        prism([[x - w / 2, n - dd / 2], [x + w / 2, n - dd / 2], [x + w / 2, n + dd / 2], [x - w / 2, n + dd / 2]], y1, y1 + hh, grey, [seed, 3, y1, hh], false);
      }
    }
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setAttribute('aInfo', new THREE.Float32BufferAttribute(info, 4));
  geo.computeBoundingSphere();
  return { geo, tops, roofed };
}

// oriented bounding box (min area over polygon edge directions)
function obb(p) {
  let best = null;
  for (let i = 0; i < p.length; i++) {
    const [x0, n0] = p[i], [x1, n1] = p[(i + 1) % p.length];
    const a = Math.atan2(n1 - n0, x1 - x0), ca = Math.cos(a), sa = Math.sin(a);
    let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9;
    for (const [x, n] of p) { const u = x * ca + n * sa, v = -x * sa + n * ca; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
    const A = (u1 - u0) * (v1 - v0);
    if (!best || A < best.A) { const uc = (u0 + u1) / 2, vc = (v0 + v1) / 2; best = { A, a, w: u1 - u0, d: v1 - v0, x: uc * ca - vc * sa, n: uc * sa + vc * ca }; }
  }
  return best;
}
export function buildTemples(roofed, patchFoliage) {
  const grp = new THREE.Group();
  const wood = new THREE.MeshStandardMaterial({ color: '#b2462d', roughness: 0.7 });
  const woodDark = new THREE.MeshStandardMaterial({ color: '#6a3d2a', roughness: 0.8 });
  const stone = new THREE.MeshStandardMaterial({ color: '#cfc9bd', roughness: 0.9 });
  const roof = patchFoliage(new THREE.MeshStandardMaterial({ color: '#3b4247', roughness: 0.65, metalness: 0.2 }));
  const hip = (w, d, h) => { const g = new THREE.ConeGeometry(Math.SQRT1_2, 1, 4, 1); g.rotateY(Math.PI / 4); g.scale(w, h, d); g.translate(0, h / 2, 0); return g; };
  const add = (geo, mat, o, y) => { const m = new THREE.Mesh(geo, mat); m.position.set(o.x, y, -o.n); m.rotation.y = o.a; m.castShadow = m.receiveShadow = true; grp.add(m); };
  for (const { b, p, g0 } of roofed) {
    const o = obb(p);
    if (o.w < 3 || o.d < 3) continue;
    const big = o.A > 900;
    if (b.kind === 6) {
      // two-storied gate (Sangedatsumon) or single gate (Daimon)
      const two = b.name === '三解脱門';
      add(new THREE.BoxGeometry(o.w * 0.92, 7, o.d * 0.8), wood, o, g0 + 3.5);
      add(hip(o.w * 1.35, o.d * 1.45, two ? 3.2 : 5), roof, o, g0 + 7);
      if (two) { add(new THREE.BoxGeometry(o.w * 0.75, 5.5, o.d * 0.62), wood, o, g0 + 10.2 + 2.75); add(hip(o.w * 1.25, o.d * 1.35, 7), roof, o, g0 + 15.5); }
      continue;
    }
    const wall = big ? Math.min(13, 6 + o.A / 500) : 5.5;
    if (big) add(new THREE.BoxGeometry(o.w * 1.08, 3, o.d * 1.08), stone, o, g0 + 1.5);
    add(new THREE.BoxGeometry(o.w * 0.86, wall, o.d * 0.86), big ? woodDark : wood, o, g0 + (big ? 3 : 0) + wall / 2);
    const rh = Math.min(16, 0.38 * Math.min(o.w, o.d) + 2);
    add(hip(o.w * 1.2, o.d * 1.2, rh), roof, o, g0 + (big ? 3 : 0) + wall);
  }
  return grp;
}

// ------------------------------------------------------------------ elevated expressway
export function buildDecks(d) {
  const conc = new THREE.MeshStandardMaterial({ color: '#b9b6af', roughness: 0.9 });
  const asph = new THREE.MeshStandardMaterial({ color: '#5d6065', roughness: 0.9 });
  const parts = { deck: [], top: [], pier: [] };
  const box = (arr, x, y, n, len, h, w, ang) => arr.push({ x, y, n, len, h, w, ang });
  for (const r of d.roads) {
    if (!r.elev) continue;
    const w = r.c === 0 ? 8.5 : 6.5;
    let since = 0;
    for (let i = 0; i < r.p.length - 1; i++) {
      const [ax, an] = r.p[i], [bx, bn] = r.p[i + 1];
      const L = Math.hypot(bx - ax, bn - an); if (L < 0.2) continue;
      const ang = Math.atan2(bn - an, bx - ax);
      const ya = W.height(ax, an) + r.elev[i], yb = W.height(bx, bn) + r.elev[i + 1];
      const mx = (ax + bx) / 2, mn = (an + bn) / 2, y = (ya + yb) / 2;
      const pitch = Math.atan2(yb - ya, L);
      parts.deck.push({ x: mx, y: y - 1, n: mn, len: L + 0.6, h: 2, w, ang, pitch });
      parts.top.push({ x: mx, y: y + 0.03, n: mn, len: L + 0.6, h: 0.08, w: w - 1, ang, pitch });
      for (let s = (30 - since) % 30; s < L; s += 30) {
        const t = s / L, x = ax + (bx - ax) * t, n = an + (bn - an) * t;
        const g = W.height(x, n), top = W.height(x, n) + r.elev[i] + (r.elev[i + 1] - r.elev[i]) * t;
        if (top - g > 3) parts.pier.push({ x, y: (top + g) / 2 - 1, n, len: 2.6, h: top - g, w: 5, ang });
      }
      since = (since + L) % 30;
    }
  }
  const grp = new THREE.Group();
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), s = new THREE.Vector3(), p = new THREE.Vector3();
  const unit = new THREE.BoxGeometry(1, 1, 1);
  for (const [k, mat] of [['deck', conc], ['top', asph], ['pier', conc]]) {
    const list = parts[k];
    const im = new THREE.InstancedMesh(unit, mat, list.length);
    list.forEach((b, i) => { e.set(0, b.ang, b.pitch || 0, 'YZX'); q.setFromEuler(e); p.set(b.x, b.y, -b.n); s.set(b.len, b.h, b.w); m.compose(p, q, s); im.setMatrixAt(i, m); });
    im.castShadow = true; im.receiveShadow = true; grp.add(im);
  }
  return grp;
}

// ------------------------------------------------------------------ trees
export function buildTreeList(d, mask) {
  const R = W.rng(23), trees = [];
  const pick = (w) => { let r = R(), acc = 0; for (let i = 0; i < w.length; i++) { acc += w[i]; if (r < acc) return i; } return 0; };
  // crown radius / height per species (クスノキ, サクラ, イチョウ, モミジ, ケヤキ, マツ, ハナミズキ, エンジュ, シダレヤナギ, シダレザクラ)
  const SZ = [[5.2, 13], [4.6, 9], [2.7, 15], [3.6, 8], [5, 15], [3.2, 9], [2.4, 6.5], [3.6, 10.5], [3.6, 10], [4.2, 8]];
  const add = (x, n, sp, s) => {
    const r = SZ[sp][0] * s, h = SZ[sp][1] * s;
    trees.push({ x, n, y: W.height(x, n), sp, r, h, rot: R() * 6.283, seed: R() });
  };
  const free0 = (x, n) => { const c = classAt(mask, x, n); return c !== 1 && c !== 2 && c !== 5 && c !== 9; };
  // inside the photo zone, trees come from the photo instead
  const free = (x, n) => free0(x, n) && !(d.siteBlock && d.siteBlock(x, n)) && !(d.ortho && R() < heroW(d, x, n));
  if (d.ortho) {
    const o = d.ortho;
    for (let gx = -330; gx < 330; gx += 4.2) for (let gn = -330; gn < 330; gn += 4.2) {
      const x = gx + (R() - 0.5) * 3, n = gn + (R() - 0.5) * 3;
      if (R() > heroW(d, x, n) || !free0(x, n)) continue;
      const c = orthoRGB(o, x, n); if (!c) continue;
      const [r, gg, b] = c, sum = r + gg + b;
      // canopy: green-dominant and fairly dark (lawns are lighter and smoother)
      if (!(gg > r * 1.04 && gg > b * 1.06 && sum < 360)) continue;
      const c2 = orthoRGB(o, x + 2, n), c3 = orthoRGB(o, x, n + 2);
      if (!c2 || !c3 || Math.abs(c2[1] - gg) + Math.abs(c3[1] - gg) < 5) continue;   // texture check: canopies are rough
      add(x, n, pick([0.62, 0.12, 0.06, 0.08, 0.12, 0]), 0.75 + R() * 0.45);
    }
  }
  for (const a of d.areas) {
    const dens = { 0: 1 / 60, 1: 1 / 25, 3: 1 / 260, 7: 1 / 160, 6: 1 / 400 }[a.k];
    if (!dens) continue;
    const A = Math.abs(polyArea(a.p)); if (A < 30) continue;
    let minx = 1e9, maxx = -1e9, minn = 1e9, maxn = -1e9;
    a.p.forEach(([x, n]) => { minx = Math.min(minx, x); maxx = Math.max(maxx, x); minn = Math.min(minn, n); maxn = Math.max(maxn, n); });
    const N = Math.round(A * dens);
    // survey: Shiba Park = クスノキ giants + ケヤキ/イチョウ, cherries in the south lots, もみじ谷 maples, 増上寺 cherries/ginkgo/maples
    let w = a.k === 1 ? [0.55, 0.15, 0.03, 0.17, 0.1, 0] : a.k === 7 ? [0.25, 0.25, 0.2, 0.1, 0, 0.2] : a.k === 3 ? [0.6, 0.2, 0, 0.1, 0, 0.1] : [0.35, 0.2, 0.08, 0.12, 0.15, 0.02, 0.04, 0.04];
    if (a.name === 'もみじ谷') w = [0.25, 0, 0, 0.7, 0.05];
    else if (a.name === '増上寺') w = [0.3, 0.24, 0.15, 0.12, 0.04, 0.06, 0, 0, 0, 0.09];
    else if (a.name === '芝公園' || a.name === 'プリンス芝公園') w = a.p.every(([, nn]) => nn < -380) ? [0.35, 0.42, 0.06, 0.05, 0.08, 0.02, 0, 0.02] : [0.52, 0.12, 0.09, 0.06, 0.13, 0.03, 0, 0.05];
    let placed = 0;
    for (let t = 0; t < N * 4 && placed < N; t++) {
      const x = minx + R() * (maxx - minx), n = minn + R() * (maxn - minn);
      if (!inPoly(x, n, a.p) || !free(x, n)) continue;
      if (a.k === 0 && W.fbm(x / 70 + 3, n / 70) > 0.3) continue; // open lawns
      add(x, n, pick(w), a.k === 1 ? 0.85 + R() * 0.7 : 0.7 + R() * 0.7); placed++;
    }
  }
  // scattered trees on unbuilt land, clustered, denser on slopes
  {
    const vn = valueNoise(377);
    for (let i = 0; i < 26000; i++) {
      const x = (R() - 0.5) * 2 * W.HALF, n = (R() - 0.5) * 2 * W.HALF;
      if (classAt(mask, x, n) !== 0 || (d.siteBlock && d.siteBlock(x, n))) continue;
      const sl = openSlope(x, n), nz = vn(x / 35 + 9, n / 35) * 0.65 + vn(x / 9, n / 9) * 0.35;
      if (nz - 0.62 + sl * 1.6 < 0 || R() > 0.5 + sl * 2) continue;
      if (classAt(mask, x + 3, n) === 2 || classAt(mask, x - 3, n) === 2 || classAt(mask, x, n + 3) === 2 || classAt(mask, x, n - 3) === 2) continue;
      add(x, n, pick(sl > 0.18 ? [0.6, 0.1, 0.05, 0.15, 0.1, 0] : [0.35, 0.2, 0.15, 0.15, 0.15, 0]), 0.75 + R() * 0.6);
    }
  }
  for (const [x, n] of d.trees) if (free(x, n)) add(x, n, pick([0.4, 0.2, 0.15, 0.1, 0.15, 0]), 0.7 + R() * 0.4);
  for (const row of d.rows) {
    const sp = pick([0.2, 0.2, 0.35, 0, 0.25, 0]);
    walk(row, 8, (x, n) => { if (free(x, n)) add(x, n, sp, 0.65 + R() * 0.15); });
  }
  // street trees: on the footway, ~1 m in from the kerb of the real carriageway width, clear of
  // junctions, crossings and other roads; each gets a tree pit
  d.pits = [];
  // named-road lookup for the graph edges
  const NI = new Map(), CS = 25;
  for (const r of d.roads) { if (!r.name) continue; for (let i = 0; i < r.p.length - 1; i++) { const [ax, an] = r.p[i], [bx, bn] = r.p[i + 1]; for (let t = 0; t <= 1; t += 0.25) { const k = Math.floor((ax + (bx - ax) * t) / CS) + ',' + Math.floor((an + (bn - an) * t) / CS); if (!NI.has(k)) NI.set(k, []); const L = NI.get(k); if (L[L.length - 1] !== r) L.push(r); } } }
  const nameAt = (x, n) => { let best = null, bd = 9; for (let gx = -1; gx <= 1; gx++) for (let gn = -1; gn <= 1; gn++) { const L = NI.get((Math.floor(x / CS) + gx) + ',' + (Math.floor(n / CS) + gn)); if (!L) continue; for (const r of L) for (let i = 0; i < r.p.length - 1; i++) { const [ax, an] = r.p[i], [bx, bn] = r.p[i + 1], dx = bx - ax, dn = bn - an, l2 = dx * dx + dn * dn || 1, t = Math.max(0, Math.min(1, ((x - ax) * dx + (n - an) * dn) / l2)), dd = Math.hypot(x - ax - dx * t, n - an - dn * t); if (dd < bd) { bd = dd; best = r.name; } } } return best; };
  const edgeName = (e) => { const cnt = {}; for (const f of [0.25, 0.5, 0.75]) { const i = Math.min(e.p.length - 2, Math.floor((e.p.length - 1) * f)); const nm = nameAt((e.p[i][0] + e.p[i + 1][0]) / 2, (e.p[i][1] + e.p[i + 1][1]) / 2); if (nm) cnt[nm] = (cnt[nm] || 0) + 1; } let b = null, bc = 0; for (const k in cnt) if (cnt[k] > bc) { bc = cnt[k]; b = k; } return bc >= 2 ? b : null; };
  if (d.G) {
    for (const e of d.G.edges) {
      if (e.up || e.tunnel || e.c > 8 || e.c % 2 === 1 || e.len < 20) continue;
      // which named road is this? (survey: 第一京浜/麻布通り/日比谷通り = イチョウ, 日比谷通り west side = エンジュ,
      // 桜田通り/東京タワー通り = クスノキ, 外苑東通り/環状三号 = ハナミズキ, 大門通り = planters only)
      const name = edgeName(e);
      if (name === '大門通り') continue;
      const own = W.rng(e.id * 7 + 3);
      const mix = [[6, 0.35], [2, 0.3], [4, 0.15], [7, 0.1], [1, 0.1]];
      let def = 6; { let r0 = own(), acc = 0; for (const [k, wv] of mix) { acc += wv; if (r0 < acc) { def = k; break; } } }
      const RULE = { '第一京浜': 2, '高輪麻布線': 2, '日比谷通り': 2, '桜田通り': 0, '東京タワー通り': 0, '祝田通り': 0, '外苑東通り': 6, '環状三号線': 6 };
      for (const side of [-1, 1]) {
        const off = (e.w / 2 + 1.25) * side;
        // west side of 日比谷通り: エンジュ
        const a0 = e.p[0], a1 = e.p[e.p.length - 1], tx = a1[0] - a0[0], tn = a1[1] - a0[1], tl = Math.hypot(tx, tn) || 1;
        const sideX = (tn / tl) * side;            // x component of the offset direction
        let sp = RULE[name] ?? def;
        if (name === '日比谷通り' && sideX < 0) sp = 7;
        const sc = sp === 2 ? 0.75 : sp === 0 ? 0.58 : sp === 6 ? 0.95 : sp === 7 ? 0.8 : 0.65;
        walk(offsetLine(e.p, off), sp === 6 ? 7 + (e.id % 3) : 9 + (e.id % 3), (x, n) => {
          // (the mask paints roads 2 m wider than the carriageway, so it cannot judge the footway: use the real
          // carriageway test and keep clear of buildings / water instead)
          const c = classAt(mask, x, n);
          if (c === 2 || c === 5 || c === 9 || (d.siteBlock && d.siteBlock(x, n))) return;
          if (d.onRoad(x, n, 0.7) || d.onRoad.junction(x, n, 7) || d.onRoad.crossing(x, n, 4)) return;
          // park behind the footway: the park's own trees stand there (芝公園 along 日比谷通り)
          const ox = (tn / tl) * side, on = -(tx / tl) * side;
          if (classAt(mask, x + ox * 6, n + on * 6) === 3 || classAt(mask, x + ox * 10, n + on * 10) === 3) return;
          // footway too narrow for a crown: building face within 2.5 m behind the pit
          if (classAt(mask, x + ox * 2.5, n + on * 2.5) === 2 || classAt(mask, x + ox * 1.5, n + on * 1.5) === 2) return;
          if (R() < 0.12) return;
          // tangent for the pit orientation
          let best = 0, bd = 1e9; for (let i = 0; i < e.p.length - 1; i++) { const dd = Math.hypot((e.p[i][0] + e.p[i + 1][0]) / 2 - x, (e.p[i][1] + e.p[i + 1][1]) / 2 - n); if (dd < bd) { bd = dd; best = i; } }
          const ang = Math.atan2(e.p[best + 1][1] - e.p[best][1], e.p[best + 1][0] - e.p[best][0]);
          add(x, n, sp, sc * (0.92 + R() * 0.16)); d.pits.push([x, n, ang]);
        });
      }
    }
  }
  // シダレヤナギ by 増上寺 at the west end of 大門通り
  for (const r of d.roads) {
    if (r.name !== '大門通り') continue;
    const p = r.p[0][0] < r.p[r.p.length - 1][0] ? r.p : r.p.slice().reverse();
    if (p[0][0] > 470) continue;
    const head = []; let acc = 0; head.push(p[0]); for (let i = 1; i < p.length && acc < 70; i++) { acc += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]); head.push(p[i]); }
    for (const side of [-1, 1]) walk(offsetLine(head, side * 7.5), 13, (x, n) => { if (!d.onRoad(x, n, 0.6) && !d.onRoad.junction(x, n, 5)) add(x, n, 8, 0.85 + R() * 0.2); });
  }
  // nothing may stand on a carriageway, in a junction or on a crossing
  return trees.filter((t) => !d.onRoad || (!d.onRoad(t.x, t.n, 0.5) && !d.onRoad.junction(t.x, t.n, 1.5) && !d.onRoad.crossing(t.x, t.n, 1.5)));
}
export function walk(p, stepLen, fn) {
  let carry = stepLen / 2;
  for (let i = 0; i < p.length - 1; i++) {
    const [ax, an] = p[i], [bx, bn] = p[i + 1], L = Math.hypot(bx - ax, bn - an);
    for (let s = carry; s < L; s += stepLen) fn(ax + ((bx - ax) * s) / L, an + ((bn - an) * s) / L);
    carry = (carry - L) % stepLen; if (carry < 0) carry += stepLen;
  }
}

// ------------------------------------------------------------------ traffic paths
export function trafficRoads(d) {
  const out = [];
  for (const r of d.roads) {
    if (r.c > 9 || r.tunnel) continue;
    const seg = []; let tot = 0;
    for (let i = 0; i < r.p.length - 1; i++) {
      const [ax, an] = r.p[i], [bx, bn] = r.p[i + 1], L = Math.hypot(bx - ax, bn - an);
      if (L < 0.01) continue;
      seg.push({ ax, an, tx: (bx - ax) / L, tn: (bn - an) / L, L, s0: tot, e0: r.elev ? r.elev[i] : 0, e1: r.elev ? r.elev[i + 1] : 0 }); tot += L;
    }
    if (tot < 60) continue;
    out.push({ seg, len: tot, w: ROAD_W[r.c], lanes: r.lanes, ow: r.ow, c: r.c, elevated: !!r.elev });
  }
  return out;
}
export function lampPoints(d) {
  const out = [];
  if (!d.G) return out;
  for (const e of d.G.edges) {
    if (e.up || e.tunnel || e.c > 12 || e.len < 20) continue;
    const major = e.c <= 8 && e.c % 2 === 0;
    // main roads: both sides every 28 m; side streets: one side every 32 m (pole-mounted lights)
    for (const side of major ? [-1, 1] : [e.id % 2 ? -1 : 1]) walk(offsetLine(e.p, (e.w / 2 + (major ? 0.45 : 0.3)) * side), major ? 28 : 32, (x, n) => {
      if (d.onRoad(x, n, 0.25) || d.onRoad.junction(x, n, 2) || d.onRoad.crossing(x, n, 1.5)) return;
      out.push([x, W.height(x, n) + 8, n]);
    });
  }
  return out;
}

// ------------------------------------------------------------------ PLATEAU buildings (LOD2/LOD1 triangles + OSM-only prisms)
// silhouettes of post-2020 towers that PLATEAU 2020 lacks (OSM footprint + tagged height)
const PROFILES = {
  '麻布台ヒルズ森JPタワー': (t) => 1 + 0.055 * Math.sin(Math.PI * Math.min(1, t * 1.15)) - 0.26 * Math.pow(t, 3.2),
  '麻布台ヒルズレジデンスA': (t) => 1 - 0.06 * Math.pow(t, 4),
  '麻布台ヒルズレジデンスB': (t) => 1 - 0.07 * Math.pow(t, 4),
  '虎ノ門ヒルズ ステーションタワー': (t) => 1.07 - 0.13 * t - 0.06 * Math.max(0, (t - 0.88) / 0.12),
  '虎ノ門ヒルズビジネスタワー': (t) => 1.03 - 0.05 * t,
  '虎ノ門ヒルズ レジデンシャルタワー': (t) => 1 - 0.08 * Math.pow(t, 3),
};
const CROWN = {
  '麻布台ヒルズ森JPタワー': { k: 0.42, h: 14 },
  '虎ノ門ヒルズ ステーションタワー': { k: 0.8, h: 9 },
  '虎ノ門ヒルズ レジデンシャルタワー': { k: 0.6, h: 8 },
  '麻布台ヒルズレジデンスA': { k: 0.55, h: 7 },
  '麻布台ヒルズレジデンスB': { k: 0.55, h: 7 },
};
function hull2(P) {
  P = P.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], up = [];
  for (const p of P) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
  for (let i = P.length - 1; i >= 0; i--) { const p = P[i]; while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
  return lo.slice(0, -1).concat(up.slice(0, -1));
}
export function buildPlateau(meta, bin, roadTest, pads) {
  // facade planes taken from the real building faces (Namsan-style: decorations live on actual faces, so
  // nothing floats where a LOD2 block slopes or steps back). Per plane: normal (nx,nz), offset, and the
  // vertical triangles in (s, y) with s = dot(xz, t), t = (-nz, nx) -- the same axis the facade shader uses.
  const PLANES = [];
  let PL = null;
  const addTri = (a, b, q) => {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], wx = q[0] - a[0], wy = q[1] - a[1], wz = q[2] - a[2];
    let nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx;
    const L = Math.hypot(nx, ny, nz); if (L < 0.4) return;            // ~0.2 m2 and up
    nx /= L; ny /= L; nz /= L;
    if (Math.abs(ny) > 0.05) return;
    const hl = Math.hypot(nx, nz); nx /= hl; nz /= hl;
    const off = nx * a[0] + nz * a[2], ang = Math.atan2(nz, nx);
    const key = Math.round(ang / 0.012) + '_' + Math.round(off / 0.25);
    let P = PL.get(key);
    if (!P) { P = { nx, nz, off, t: [] }; PL.set(key, P); }
    for (const v of [a, b, q]) P.t.push(-nz * v[0] + nx * v[2], v[1]);
  };
  const quadPlanes = (A, B, y0, y1) => {               // outward wall of a CCW prism edge A->B (x,n)
    const a = [A[0], y0, -A[1]], b = [B[0], y0, -B[1]], c2 = [B[0], y1, -B[1]], d2 = [A[0], y1, -A[1]];
    // winding with the outward normal (right of A->B in x,n)
    addTri(a, b, c2); addTri(a, c2, d2);
  };
  const flushPlanes = (meta2) => {
    for (const P of PL.values()) {
      let s0 = Infinity, s1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      for (let i = 0; i < P.t.length; i += 2) { s0 = Math.min(s0, P.t[i]); s1 = Math.max(s1, P.t[i]); y0 = Math.min(y0, P.t[i + 1]); y1 = Math.max(y1, P.t[i + 1]); }
      if (s1 - s0 < 1.5 || y1 - y0 < 2) continue;
      PLANES.push({ ...meta2, nx: P.nx, nz: P.nz, off: P.off, tris: new Float32Array(P.t), s0, s1, y0, y1 });
    }
    PL = null;
  };
  const V = new Int16Array(bin);
  const mk = () => ({ pos: [], nrm: [], col: [], info: [], ext: [] });
  const MAIN = mk(), DET = mk();
  let T = MAIN;
  const c = new THREE.Color(), grey = new THREE.Color('#b9b9b5'), tank = new THREE.Color('#c9c6bf'), tops = [];
  let cur = { inf: null, ex: null, col: c };
  const put = (x, y, z, nx, ny, nz) => {
    T.pos.push(x, y, z); T.nrm.push(nx, ny, nz); T.col.push(cur.col.r, cur.col.g, cur.col.b);
    T.info.push(cur.inf[0], cur.inf[1], cur.inf[2], cur.inf[3]); T.ext.push(cur.ex[0], cur.ex[1], cur.ex[2]);
  };
  const tri = (a, b, q, outward) => {
    // a,b,q world [x,y,z]; orient so the normal faces `outward` (world vector) when given
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], wx = q[0] - a[0], wy = q[1] - a[1], wz = q[2] - a[2];
    let nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx;
    const L = Math.hypot(nx, ny, nz) || 1; nx /= L; ny /= L; nz /= L;
    if (outward && nx * outward[0] + ny * outward[1] + nz * outward[2] < 0) { [b, q] = [q, b]; nx = -nx; ny = -ny; nz = -nz; }
    put(...a, nx, ny, nz); put(...b, nx, ny, nz); put(...q, nx, ny, nz);
  };
  // one normal per (possibly slightly non-planar) quad so facade grids don't shear along the diagonal
  const quad = (a, b, q, d, out) => {
    const d1 = [q[0] - a[0], q[1] - a[1], q[2] - a[2]], d2 = [d[0] - b[0], d[1] - b[1], d[2] - b[2]];
    let nx = d1[1] * d2[2] - d1[2] * d2[1], ny = d1[2] * d2[0] - d1[0] * d2[2], nz = d1[0] * d2[1] - d1[1] * d2[0];
    const L = Math.hypot(nx, ny, nz) || 1; nx /= L; ny /= L; nz /= L;
    let A = a, B = b, Q = q, D = d;
    if (out && nx * out[0] + ny * out[1] + nz * out[2] < 0) { nx = -nx; ny = -ny; nz = -nz; B = d; D = b; }
    for (const v of [A, B, Q, A, Q, D]) put(v[0], v[1], v[2], nx, ny, nz);
  };
  // footprint prism with optional profile scaling about the centroid
  const prism = (p, y0, y1, profile, steps, withTop = true) => {
    let cx = 0, cn = 0; p.forEach(([x, n]) => { cx += x; cn += n; }); cx /= p.length; cn /= p.length;
    const at = (q, t) => { const k = profile ? profile(t) : 1; return [cx + (q[0] - cx) * k, cn + (q[1] - cn) * k]; };
    const S = profile ? steps : 1;
    for (let j = 0; j < S; j++) {
      const ta = j / S, tb = (j + 1) / S, ya = y0 + (y1 - y0) * ta, yb = y0 + (y1 - y0) * tb;
      for (let i = 0; i < p.length; i++) {
        const A = at(p[i], ta), B = at(p[(i + 1) % p.length], ta), Bt = at(p[(i + 1) % p.length], tb), At = at(p[i], tb);
        const mx = (A[0] + B[0]) / 2 - cx, mn = (A[1] + B[1]) / 2 - cn;
        quad([A[0], ya, -A[1]], [B[0], ya, -B[1]], [Bt[0], yb, -Bt[1]], [At[0], yb, -At[1]], [mx, 0, -mn]);
      }
    }
    if (!withTop) return;
    const top = p.map((q) => at(q, 1));
    let faces = [];
    try { faces = THREE.ShapeUtils.triangulateShape(top.map(([x, n]) => new THREE.Vector2(x, n)), []); } catch (err) { faces = []; }
    for (const [ia, ib, ic] of faces) tri([top[ia][0], y1, -top[ia][1]], [top[ib][0], y1, -top[ib][1]], [top[ic][0], y1, -top[ic][1]], [0, 1, 0]);
  };
  const obb = (pts) => {
    let best = null;
    const H = hull2(pts);
    for (let i = 0; i < H.length; i++) {
      const [x0, n0] = H[i], [x1, n1] = H[(i + 1) % H.length];
      const a = Math.atan2(n1 - n0, x1 - x0), ca = Math.cos(a), sa = Math.sin(a);
      let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9;
      for (const [x, n] of H) { const u = x * ca + n * sa, v = -x * sa + n * ca; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
      const A = (u1 - u0) * (v1 - v0);
      if (!best || A < best.A) { const uc = (u0 + u1) / 2, vc = (v0 + v1) / 2; best = { A, ca, sa, w: u1 - u0, d: v1 - v0, x: uc * ca - vc * sa, n: uc * sa + vc * ca }; }
    }
    if (best && best.w < best.d) { const t = best.w; best.w = best.d; best.d = t; const ca = best.ca; best.ca = -best.sa; best.sa = ca; }
    return { ...best, hull: H };
  };
  const roofOn = (o, y, seed) => {
    // gable or hip roof over the oriented box o at eave height y
    const ov = 0.35, W2 = o.w / 2 + ov, D2 = o.d / 2 + ov, rh = Math.min(3.4, Math.max(1.3, 0.34 * o.d));
    const P = (u, v, yy) => [o.x + u * o.ca - v * o.sa, yy, -(o.n + u * o.sa + v * o.ca)];
    const hip = seed < 0.45, r = hip ? Math.max(0, W2 - D2) : W2;
    const c0 = P(-W2, -D2, y), c1 = P(W2, -D2, y), c2 = P(W2, D2, y), c3 = P(-W2, D2, y), ra = P(-r, 0, y + rh), rb = P(r, 0, y + rh);
    const sideOut = (v) => [-(-o.sa) * v * 0 + -o.sa * v, 0.5, -(o.ca * v)];
    quad(c0, c1, rb, ra, [o.sa * 1, 1, o.ca * 1]); // slope facing -v
    quad(c2, c3, ra, rb, [-o.sa * 1, 1, -o.ca * 1]); // slope facing +v
    tri(c1, c2, rb, [o.ca, hip ? 1 : 0, -o.sa]);
    tri(c3, c0, ra, [-o.ca, hip ? 1 : 0, o.sa]);
    void sideOut;
  };
  const equipment = (hullPts, y, seed, apt) => {
    const o = obb(hullPts);
    if (!o || o.w < 8 || o.d < 6) return;
    const k = 1 + Math.floor(seed * 3.5);
    cur.col = grey;
    for (let q = 0; q < k; q++) {
      const r1 = hash(seed * 97 + q), r2 = hash(seed * 31 + q * 7), r3 = hash(seed * 13 + q * 3);
      const w = 1.5 + r1 * Math.min(6, o.w * 0.25), d = 1.2 + r2 * Math.min(4, o.d * 0.25), h = 1.2 + r3 * 2.2;
      const u = (r2 - 0.5) * (o.w - w - 2), v = (r1 - 0.5) * (o.d - d - 2);
      const P = (du, dv) => [o.x + (u + du) * o.ca - (v + dv) * o.sa, o.n + (u + du) * o.sa + (v + dv) * o.ca];
      const box = [P(-w / 2, -d / 2), P(w / 2, -d / 2), P(w / 2, d / 2), P(-w / 2, d / 2)];
      if (!box.every(([x, n]) => inPoly(x, n, o.hull))) continue;
      const sv = cur.inf; cur.inf = [sv[0], 3, y, h]; prism(box, y, y + h, null, 1); cur.inf = sv;
    }
    if (apt && seed > 0.4) {
      // elevated water tank
      const P = (du, dv) => [o.x + du * o.ca - dv * o.sa, o.n + du * o.sa + dv * o.ca];
      const cx0 = o.w * 0.25, ring = [];
      for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; ring.push(P(cx0 + Math.cos(a) * 1.6, Math.sin(a) * 1.6)); }
      if (ring.every(([x, n]) => inPoly(x, n, o.hull))) { cur.col = tank; const sv = cur.inf; cur.inf = [sv[0], 3, y, 4]; prism(ring, y + 1.2, y + 3.6, null, 1); cur.inf = sv; }
    }
  };
  // parapet ring along the roof edge (CCW footprint), on the near-detail mesh
  const parapet = (p, y, ph, inset, col) => {
    const N = p.length, q = [];
    for (let i = 0; i < N; i++) {
      const a = p[(i - 1 + N) % N], b = p[i], d = p[(i + 1) % N];
      let e0x = b[0] - a[0], e0n = b[1] - a[1], e1x = d[0] - b[0], e1n = d[1] - b[1];
      const l0 = Math.hypot(e0x, e0n) || 1, l1 = Math.hypot(e1x, e1n) || 1; e0x /= l0; e0n /= l0; e1x /= l1; e1n /= l1;
      let bx = -e0n - e1n, bn = e0x + e1x; const bl = Math.hypot(bx, bn) || 1; bx /= bl; bn /= bl;
      const k = inset / Math.max(0.35, bx * -e1n + bn * e1x);
      q.push([b[0] + bx * k, b[1] + bn * k]);
    }
    const sv = cur.col; cur.col = col;
    for (let i = 0; i < N; i++) {
      const A = p[i], B = p[(i + 1) % N], Qa = q[i], Qb = q[(i + 1) % N];
      const dx = B[0] - A[0], dn = B[1] - A[1], L = Math.hypot(dx, dn); if (L < 0.2) continue;
      const ox = dn / L, on = -dx / L;
      quad([A[0], y, -A[1]], [B[0], y, -B[1]], [B[0], y + ph, -B[1]], [A[0], y + ph, -A[1]], [ox, 0, -on]);
      quad([Qb[0], y, -Qb[1]], [Qa[0], y, -Qa[1]], [Qa[0], y + ph, -Qa[1]], [Qb[0], y + ph, -Qb[1]], [-ox, 0, on]);
      quad([A[0], y + ph, -A[1]], [B[0], y + ph, -B[1]], [Qb[0], y + ph, -Qb[1]], [Qa[0], y + ph, -Qa[1]], [0, 1, 0]);
    }
    cur.col = sv;
  };
  const core = (p, y, seed, col) => {
    const o = obb(p);
    if (!o || o.w < 10 || o.d < 8) return;
    const a = Math.min(16, Math.max(4, o.w * 0.28)), b = Math.min(12, Math.max(3.5, o.d * 0.3));
    const du = (hash(seed * 7) - 0.5) * (o.w - a) * 0.4, dv = (hash(seed * 9) - 0.5) * (o.d - b) * 0.4;
    const P = (u, v) => [o.x + (u + du) * o.ca - (v + dv) * o.sa, o.n + (u + du) * o.sa + (v + dv) * o.ca];
    const box = [P(-a / 2, -b / 2), P(a / 2, -b / 2), P(a / 2, b / 2), P(-a / 2, b / 2)];
    if (!box.every(([x, n]) => inPoly(x, n, p))) return;
    const sv = cur.col, si = cur.inf; cur.col = col; cur.inf = [si[0], 3, y, 3.4];
    prism(box, y, y + 3.4, null, 1);
    parapet(box, y + 3.4, 0.5, 0.2, col);
    cur.col = sv; cur.inf = si;
  };
  const footOf = (e) => { const f = e[6]; if (!f || f.length < 6) return null; let p = []; for (let i = 0; i < f.length; i += 2) p.push([f[i] / 10, f[i + 1] / 10]); if (polyArea(p) < 0) p.reverse(); return p; };
  meta.forEach((e, bi) => {
    const [v0, nv, kind, h, name] = e;
    if (name === 'ナインアワーズ' || LMSKIP_N.has(name) || LMSKIP_I.has(bi)) return;   // hand-built hero models (ninehours.js, landmarks.js)
    const seed = hash(bi + 0.5), type = TYPE[kind] ?? 1;
    const pal = PAL[type] || PAL[1];
    c.set(pal[Math.floor(seed * pal.length) % pal.length]);
    c.offsetHSL(0, 0, (hash(bi + 9.1) - 0.5) * 0.06);
    cur.col = c;
    if (v0 >= 0) {
      const lod = e[5];
      let g0 = Infinity, cx = 0, cn = 0, zmax = 0;
      const xy = [];
      for (let k = v0; k < v0 + nv; k++) {
        const x = V[k * 3] / 10, n = V[k * 3 + 1] / 10;
        cx += x; cn += n; zmax = Math.max(zmax, V[k * 3 + 2] / 10);
        if ((k & 1) === 0) xy.push([x, n]);
        if (V[k * 3 + 2] < 15 && (k & 3) === 0) g0 = Math.min(g0, W.height(x, n));
      }
      cx /= nv; cn /= nv;
      if (!isFinite(g0)) g0 = W.height(cx, cn);
      g0 -= 0.4;
      // graded pad: the ground floor sits on it; the walls run down to the lowest ground around the footprint
      let gBot = g0;
      if (pads && pads.has(bi)) {
        g0 = pads.get(bi); gBot = g0 - 0.3;
        const fp = footOf(e);
        if (fp) for (let i = 0; i < fp.length; i++) {
          const [x0, n0] = fp[i], [x1, n1] = fp[(i + 1) % fp.length], L = Math.hypot(x1 - x0, n1 - n0); if (L < 0.5) continue;
          const ox = (n1 - n0) / L, on = -(x1 - x0) / L, m = Math.ceil(L / 2);
          for (let s = 0; s <= m; s++) gBot = Math.min(gBot, W.height(x0 + (x1 - x0) * s / m + ox * 0.8, n0 + (n1 - n0) * s / m + on * 0.8) - 0.3);
        }
      }
      const yv = (z) => (z < 3 ? gBot : g0 + z / 10);
      const H = hull2(xy), A = Math.abs(polyArea(H));
      cur.inf = [seed, type, g0, h]; cur.ex = [cx, -cn, Math.sqrt(A / Math.PI)];
      const foot0 = footOf(e);
      // 道路斜線: mid-rise blocks on narrow streets step their top floors back from the street face
      let stepped = null;
      if (roadTest && lod === 1 && foot0 && foot0.length >= 4 && foot0.length <= 6 && h >= 12 && h <= 38 && (type === 1 || type === 2) && hash(bi + 3.3) < 0.8) {
        const streetE = [];
        for (let i = 0; i < foot0.length; i++) {
          const [x0, n0] = foot0[i], [x1, n1] = foot0[(i + 1) % foot0.length], L = Math.hypot(x1 - x0, n1 - n0);
          if (L < 5) continue;
          const ox = (n1 - n0) / L, on = -(x1 - x0) / L, mx = (x0 + x1) / 2 + ox * 4.5, mn = (n0 + n1) / 2 + on * 4.5;
          if (roadTest(mx, mn, 0.5, 12) && !roadTest(mx, mn, 0.5, 8)) streetE.push([i, ox, on]);
        }
        if (streetE.length && streetE.length <= 2) {
          const ns = h > 21 ? 2 : 1, levels = [];
          let ok = true;
          for (let st = 1; st <= ns; st++) {
            const d = 2.3 * st, q = foot0.map((v) => v.slice());
            for (const [i, ox, on] of streetE) for (const vi of [i, (i + 1) % foot0.length]) { q[vi][0] -= ox * d; q[vi][1] -= on * d; }
            const a1 = polyArea(q);
            if (!(a1 > 0.35 * polyArea(foot0))) { ok = false; break; }
            levels.push(q);
          }
          if (ok) stepped = levels;
        }
      }
      if (stepped) {
        // own prisms instead of the PLATEAU block: full footprint up to the setback, then the stepped floors
        const ns = stepped.length, yTop = g0 + zmax, y1 = yTop - 3.3 * ns;
        prism(foot0, gBot, y1, null, 1);
        PL = new Map(); for (let i = 0; i < foot0.length; i++) quadPlanes(foot0[i], foot0[(i + 1) % foot0.length], gBot, y1);
        let prev = foot0, yb = y1;
        for (let st = 0; st < ns; st++) {
          const q = stepped[st], yt = yb + 3.3;
          T = DET; parapet(prev, yb - 0.02, 1.0, 0.25, c.clone().multiplyScalar(0.94)); T = MAIN;
          prism(q, yb, yt, null, 1);
          for (let i = 0; i < q.length; i++) quadPlanes(q[i], q[(i + 1) % q.length], yb, yt);
          prev = q; yb = yt;
        }
        T = DET; parapet(prev, yb - 0.02, 0.9, 0.3, c.clone().multiplyScalar(0.94)); equipment(prev, yb, seed, type === 2); T = MAIN;
        flushPlanes({ bi, seed, type, g0, h, col: c.getHex() });
        if (h >= 150) tops.push([cx, g0 + h + 2, cn]);
        return;
      }
      PL = new Map();
      let flatTop = 0;
      for (let k = v0; k < v0 + nv; k += 3) {
        const a = [V[k * 3] / 10, yv(V[k * 3 + 2]), -V[k * 3 + 1] / 10];
        const b = [V[k * 3 + 3] / 10, yv(V[k * 3 + 5]), -V[k * 3 + 4] / 10];
        const q = [V[k * 3 + 6] / 10, yv(V[k * 3 + 8]), -V[k * 3 + 7] / 10];
        tri(a, b, q, null); addTri(a, b, q);
        if (Math.min(a[1], b[1], q[1]) > g0 + zmax - 0.6) {
          const ux = b[0] - a[0], uz = b[2] - a[2], wx = q[0] - a[0], wz = q[2] - a[2];
          flatTop += Math.abs(ux * wz - uz * wx) / 2;
        }
      }
      flushPlanes({ bi, seed, type, g0, h, col: c.getHex() });
      const top = g0 + zmax;
      const foot = footOf(e);
      const FA = foot ? Math.abs(polyArea(foot)) : A;
      const isHouse = (type === 0 || (h <= 12 && A < 220)) && lod === 1;
      if (isHouse && A > 12) {
        const o = obb(xy);
        if (o && o.d > 2.5 && o.w / o.d < 4) { cur.col = c; const sv = cur.inf; cur.inf = [seed, 0, g0, h]; roofOn(o, top - 0.02, seed); cur.inf = sv; }
      } else if (type !== 5 && zmax > 6 && (lod === 1 || flatTop / Math.max(1, FA) > 0.8)) {
        // flat roof: parapet lip, roof-top core, plant
        T = DET;
        const pc = c.clone().multiplyScalar(0.94);
        if (foot && foot.length <= 80) parapet(foot, top - 0.02, zmax > 20 ? 1.1 : 0.8, 0.3, pc);
        const shell = foot || hull2(xy);
        if (zmax > 18 && FA > 220) core(shell, top, seed, c.clone().multiplyScalar(0.9));
        if (FA > (Math.hypot(cx - 949, cn + 132) < 320 ? 35 : 150)) equipment(shell, top, seed, type === 2);
        T = MAIN;
      }
      if (h >= 150) tops.push([cx, g0 + h + 2, cn]);
    } else {
      let p = []; for (let i = 0; i < e[5].length; i += 2) p.push([e[5][i] / 10, e[5][i + 1] / 10]);
      if (polyArea(p) < 0) p.reverse();
      let g0 = Infinity; for (const [x, n] of p) g0 = Math.min(g0, W.height(x, n));
      g0 -= 1;
      let cx = 0, cn = 0; p.forEach(([x, n]) => { cx += x; cn += n; }); cx /= p.length; cn /= p.length;
      const A = Math.abs(polyArea(p));
      cur.inf = [seed, type, g0, h]; cur.ex = [cx, -cn, Math.sqrt(A / Math.PI)];
      const prof = PROFILES[name] || (h >= 120 ? (t) => 1 - 0.04 * Math.pow(t, 3) : null);
      prism(p, g0, g0 + h, prof, h >= 120 ? 28 : 1);
      if (!prof) { PL = new Map(); for (let i = 0; i < p.length; i++) quadPlanes(p[i], p[(i + 1) % p.length], g0, g0 + h); flushPlanes({ bi, seed, type, g0, h, col: c.getHex() }); }
      const cr = CROWN[name];
      if (cr) {
        const k = (prof ? prof(1) : 1) * cr.k;
        const q = p.map(([x, n]) => [cx + (x - cx) * k, cn + (n - cn) * k]);
        cur.col = new THREE.Color('#9aa6b0'); cur.inf = [seed, 3, g0 + h, cr.h];
        prism(q, g0 + h, g0 + h + cr.h, null, 1);
      } else if (A > 150 && h > 10 && h < 120) { T = DET; parapet(p, g0 + h - 0.02, 1.0, 0.3, c.clone().multiplyScalar(0.94)); equipment(p, g0 + h, seed, type === 2); T = MAIN; }
      if (h >= 150) tops.push([cx, g0 + h + (cr ? cr.h : 0) + 2, cn]);
    }
  });
  const toGeo = (A) => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(A.pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(A.nrm, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(A.col, 3));
    geo.setAttribute('aInfo', new THREE.Float32BufferAttribute(A.info, 4));
    geo.setAttribute('aExt', new THREE.Float32BufferAttribute(A.ext, 3));
    geo.computeBoundingSphere();
    return geo;
  };
  return { geo: toGeo(MAIN), detail: toGeo(DET), tops, planes: PLANES };
}

// is (s, y) on the plane's real wall? (inside one of its triangles, shrunk by eps)
export function planeCovers(P, sv, y, eps = 0.05) {
  const t = P.tris;
  for (let i = 0; i < t.length; i += 6) {
    const ax = t[i], ay = t[i + 1], bx = t[i + 2], by = t[i + 3], cx = t[i + 4], cy = t[i + 5];
    const d = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax); if (Math.abs(d) < 1e-6) continue;
    const l1 = ((bx - sv) * (cy - y) - (by - y) * (cx - sv)) / d, l2 = ((cx - sv) * (ay - y) - (cy - y) * (ax - sv)) / d, l3 = 1 - l1 - l2;
    const e = eps / Math.sqrt(Math.abs(d));
    if (l1 >= -e && l2 >= -e && l3 >= -e) return true;
  }
  return false;
}
export const planeRectCovered = (P, s0, s1, y0, y1, eps = 0.05) => planeCovers(P, s0, y0, eps) && planeCovers(P, s1, y0, eps) && planeCovers(P, s0, y1, eps) && planeCovers(P, s1, y1, eps) && planeCovers(P, (s0 + s1) / 2, (y0 + y1) / 2, eps);
