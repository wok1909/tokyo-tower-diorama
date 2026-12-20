import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { planeRectCovered } from './osm.js';

// Face-based facades for every building (after Namsan):
//  - each real wall face is divided into a whole number of bays and floors that fit ITS width and height
//    (corner piers, shop floor and parapet margin first) -> nothing is cut by an edge or the roof line;
//    the building shader paints the glass in that same layout (aFace / aFace2 vertex attributes)
//  - near the viewer the face is rebuilt in 3D: piers, spandrels, sills, frames, fascia, parapet stand
//    proud of the wall so windows sit in real recesses; street-facing residential faces get balconies
//    (slab, partitions, panel, rail, AC unit, laundry) or, on small アパート, an open corridor with doors
//    and an external steel stair -- all on the same bay grid as the painted doors behind them
//  - per-face instance data is generated once and cached; each ~10 m of movement only re-concatenates
const h1 = (i) => { const x = Math.sin(i * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
const TARGET = { 0: 2.7, 1: 1.8, 2: 3.4, 4: 1.5 };
export function faceLayout(P) {
  const T = P.type, W = P.s1 - P.s0, bal = P.bal;
  const ground = P.y0 < P.g0 + 1.5;
  const GF = ground && T !== 0 && !(bal === 'apato') ? (bal ? 3.2 : 4.0) : 0;
  const top = T === 0 ? 0.5 : 0.9;
  // a face whose foot is (mostly) below the ground starts above it; if less than a storey is left it stays blank
  const foot = P.gTop !== undefined && P.gTop > P.y0 - 0.15 ? Math.max(P.y0, P.gTop + 0.15) : P.y0;
  const base = foot + GF, U = P.y1 - top - base;
  const corner = T === 4 ? 0.15 : Math.min(0.6, Math.max(0.25, W * 0.06));
  const fhT = bal ? 3.0 : T === 1 || T === 4 ? 3.8 : 3.0;
  const rows = U >= 2.4 ? Math.max(1, Math.round(U / fhT)) : 0;
  const tgt = bal === 'apato' ? 2.6 : bal ? 3.5 : TARGET[T] || 3;
  const cols = W - 2 * corner >= 1.6 ? Math.max(1, Math.round((W - 2 * corner) / tgt)) : 0;
  return { s0: P.s0, W, cols, rows, base, fh: rows ? U / rows : 3, corner, GF, top };
}
// ---- stage 4: one floor grid per building. Every face of a building takes its floor lines from the same grid
// (ground line g, ground-floor height GF, storey height fh), so floors line up round corners, across setbacks
// and on slopes; a face only decides which of those floors it shows.
export function buildingGrid(T, mode, g, faces, shop = false) {
  // shop: the map has a ground-floor tenant here, so even a house or small apartment block gets a shop floor
  const GF = T !== 0 && mode !== 'apato' ? (mode ? 3.2 : 4.0) : shop ? 3.0 : 0;
  const top = T === 0 ? 0.5 : 0.9, fhT = mode ? 3.0 : T === 1 || T === 4 ? 3.8 : 3.0, y0 = g + GF;
  // the storey height is the one (near the type's usual height) that wastes the least wall: roofs of the main
  // volumes and of the setbacks should all sit just above a floor line, and upper volumes should start on one
  let best = fhT, bc = Infinity;
  for (let fh = fhT * 0.85; fh <= fhT * 1.22; fh += 0.02) {
    let c = 0;
    for (const P of faces) {
      const w = P.s1 - P.s0, a0 = Math.max(P.y0, y0), k0 = Math.ceil((a0 - y0) / fh - 0.08), lo = y0 + k0 * fh, av = P.y1 - 0.35 - lo;
      if (av < fh * 0.97) { c += w * Math.min(P.y1 - P.y0, fh); continue; }               // not even one storey fits
      c += w * (av - Math.floor(av / fh + 0.03) * fh) + w * Math.max(0, lo - a0);
    }
    c *= 1 + 0.6 * Math.abs(fh - fhT) / fhT;
    if (c < bc) { bc = c; best = fh; }
  }
  return { g, GF, fh: best, y0, top };
}
export function faceLayoutB(P, G) {
  const T = P.type, W = P.s1 - P.s0, bal = P.bal;
  const foot = P.gTop !== undefined && P.gTop > P.y0 - 0.15 ? Math.max(P.y0, P.gTop + 0.15) : P.y0;
  // first floor line that is above the ground here; on the downhill side of a sloping lot that is below the
  // building's own ground floor (k0 < 0): the storeys exposed there are windowed too, on the same grid
  const k0 = foot >= G.g - 1.2 ? Math.max(0, Math.ceil((foot - G.y0) / G.fh - 0.08)) : Math.ceil((foot - G.y0) / G.fh - 0.08);
  const base = G.y0 + k0 * G.fh;
  const rows = Math.max(0, Math.floor((P.y1 - 0.35 - base) / G.fh + 0.03));
  // ground-floor band: only where this face really stands on the ground, between its own ground line and the first floor line
  let GF = 0;
  if (k0 === 0 && G.GF > 0 && P.y0 < G.g + 1.5 && G.y0 - foot >= 2.3) GF = Math.min(G.y0 - foot, G.GF + 0.8);
  const corner = T === 4 ? 0.15 : Math.min(0.6, Math.max(0.25, W * 0.06));
  const tgt = bal === 'apato' ? 2.6 : bal ? 3.5 : TARGET[T] || 3;
  const cols = W - 2 * corner >= 1.6 ? Math.max(1, Math.round((W - 2 * corner) / tgt)) : 0;
  return { s0: P.s0, W, cols, rows, base, fh: G.fh, corner, GF, top: G.top, grid: true };
}
// opening inside a bay (fractions): [x0, y0, x1, y1]; balcony faces open as tall doors
export function opening(T, bal) {
  if (bal === 'apato') return [0.3, 0.02, 0.62, 0.7];
  if (bal) return [0.12, 0.03, 0.88, 0.8];
  if (T === 0) return [0.25, 0.27, 0.75, 0.75];
  if (T === 1) return [0.06, 0.28, 0.94, 0.88];
  if (T === 4) return [0.03, 0.12, 0.97, 0.96];
  return [0.2, 0.25, 0.8, 0.78];
}

function acTex() {
  const cv = document.createElement('canvas'); cv.width = 64; cv.height = 48;
  const x = cv.getContext('2d');
  x.fillStyle = '#ecebe6'; x.fillRect(0, 0, 64, 48); x.fillStyle = '#8f9497'; x.beginPath(); x.arc(24, 24, 18, 0, 7); x.fill();
  x.strokeStyle = '#d6d6d1'; x.lineWidth = 2; for (let i = 0; i < 5; i++) { x.beginPath(); x.arc(24, 24, 4 + i * 3.4, 0, 7); x.stroke(); }
  x.fillStyle = '#c9cac5'; x.fillRect(48, 8, 10, 32);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
}
const bx = (w, h, d, x, y, z) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
const merge = (gs) => mergeGeometries(gs.map((g) => { const q = g.index ? g.toNonIndexed() : g; for (const k of Object.keys(q.attributes)) if (k !== 'position' && k !== 'normal') q.deleteAttribute(k); return q; }));
function stairGeo() {
  // one flight per storey rising along local -x from the corridor end, with a landing at the top
  const g = [], rise = 3.0, run = 3.6, nS = 15;
  for (let i = 0; i < nS; i++) g.push(bx(0.27, 0.04, 0.9, 0.12 + (i + 0.5) * run / nS, (i + 1) * rise / nS, 0));
  const ang = Math.atan2(rise, run), Ls = Math.hypot(rise, run);
  for (const z of [-0.47, 0.47]) { const s = new THREE.BoxGeometry(Ls, 0.2, 0.05); s.rotateZ(ang); s.translate(0.12 + run / 2, rise / 2, z); g.push(s); const r = new THREE.BoxGeometry(Ls, 0.04, 0.04); r.rotateZ(ang); r.translate(0.12 + run / 2, rise / 2 + 1.0, z); g.push(r); }
  for (let i = 0; i <= 6; i++) for (const z of [-0.47, 0.47]) { const xx = 0.12 + i * run / 6; g.push(bx(0.03, 1.0, 0.03, xx, xx / run * rise + 0.5, z)); }
  g.push(bx(1.0, 0.08, 1.0, run + 0.6, rise, 0), bx(0.06, 1.1, 1.0, run + 1.1, rise + 0.55, 0));
  g.push(bx(0.08, rise, 0.08, run + 1.05, rise / 2, 0.45), bx(0.08, rise, 0.08, run + 1.05, rise / 2, -0.45));
  return merge(g).translate(-run - 1.1, 0, 0);
}

const PANEL = ['#e4e8ea', '#d7dde0', '#c4cdd2', '#9fb0ba', '#e9e4d8', '#5d6266', '#d0d6d2'];
const CLOTH = ['#f3f1ea', '#e6c84f', '#7fb3d8', '#e07a7a', '#f1f1f1', '#9cc58a', '#ffffff', '#3d5a8a'];
const FRAMEC = ['#5a5e62', '#c9ccce', '#3b3e42', '#e6e4dd', '#8a7560'];

export class Facades {
  constructor(planes) {
    this.planes = planes.filter((P) => P.lay && P.lay.cols && P.lay.rows);
    this.grid = new Map(); this.C = 40;
    this.planes.forEach((P, k) => {
      const tx = -P.nz, tz = P.nx;
      const ax = tx * P.s0 + P.nx * P.off, az = tz * P.s0 + P.nz * P.off, bx2 = tx * P.s1 + P.nx * P.off, bz = tz * P.s1 + P.nz * P.off;
      P.ends = [ax, -az, bx2, -bz];
      for (let gx = Math.floor(Math.min(ax, bx2) / this.C); gx <= Math.floor(Math.max(ax, bx2) / this.C); gx++) for (let gn = Math.floor(Math.min(-az, -bz) / this.C); gn <= Math.floor(Math.max(-az, -bz) / this.C); gn++) {
        const key = gx * 10007 + gn; if (!this.grid.has(key)) this.grid.set(key, []); this.grid.get(key).push(k);
      }
    });
    const mk = (geo, mat, cap, cast = true) => { const m = new THREE.InstancedMesh(geo, mat, cap); m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.setColorAt(0, new THREE.Color()); m.instanceColor.setUsage(THREE.DynamicDrawUsage); m.count = 0; m.visible = false; m.castShadow = cast; m.receiveShadow = true; m.frustumCulled = false; return m; };
    const wM = new THREE.MeshStandardMaterial({ color: '#e8e8e3', roughness: 0.6 });
    this.kinds = {
      box: mk(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.8, metalness: 0.02 }), 200000),
      glass: mk(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.3, metalness: 0.15 }), 40000, false),
      ac: mk(new THREE.BoxGeometry(0.76, 0.56, 0.28), [wM, wM, wM, wM, new THREE.MeshStandardMaterial({ map: acTex() }), wM], 25000, false),
      stair: mk(stairGeo(), new THREE.MeshStandardMaterial({ color: '#ffffff', metalness: 0.5, roughness: 0.5, side: THREE.DoubleSide }), 2000),
    };
    this.group = new THREE.Group();
    for (const m of Object.values(this.kinds)) this.group.add(m);
    this.cache = new Map(); this.last = null; this.stairDone = new Set();
    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._v = new THREE.Vector3(); this._s = new THREE.Vector3(); this._c = new THREE.Color(); this._Y = new THREE.Vector3(0, 1, 0);
  }
  gen(P) {
    const out = { box: [[], []], glass: [[], []], ac: [[], []], stair: [[], []] };
    const L = P.lay, T = P.type, bal = P.bal;
    const q = this._q.setFromAxisAngle(this._Y, Math.atan2(P.nx, P.nz));
    const push = (kind, sm, ym, zm, sx, sy, sz, col, flipX = false) => {
      const x = -P.nz * sm + P.nx * (P.off + zm), z = P.nx * sm + P.nz * (P.off + zm);
      this._m.compose(this._v.set(x, ym, z), q, this._s.set(flipX ? -sx : sx, sy, sz));
      out[kind][0].push(...this._m.elements); this._c.set(col); out[kind][1].push(this._c.r, this._c.g, this._c.b);
    };
    const box = (s0, s1, y0, y1, z0, z1, col, check = true, kind = 'box') => {
      if (s1 - s0 < 0.02 || y1 - y0 < 0.02) return;
      if (check && !planeRectCovered(P, s0 + 0.02, s1 - 0.02, y0 + 0.02, y1 - 0.02, 0.06)) return;
      push(kind, (s0 + s1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, s1 - s0, y1 - y0, z1 - z0, col);
    };
    const D = T === 4 ? 0.22 : 0.3, sq = Math.round(P.seed * 4096) / 4096;
    const wall = '#' + (P.vc ? new THREE.Color().setRGB(P.vc[0], P.vc[1], P.vc[2]) : new THREE.Color(P.col)).multiplyScalar(0.97).getHexString(), sill = '#d6d3ca', fr = FRAMEC[Math.floor(((sq * 7.31) % 1) * FRAMEC.length)];
    const [ox0, oy0, ox1, oy1] = opening(T, bal);
    const a = L.s0 + L.corner, b = L.s0 + L.W - L.corner, cw = (b - a) / L.cols, yTop = L.base + L.rows * L.fh;
    const BD = 1.0;                                                         // balcony depth
    box(L.s0, a, P.y0, P.y1, 0, bal ? BD + 0.05 : D + 0.04, wall);
    box(b, L.s0 + L.W, P.y0, P.y1, 0, bal ? BD + 0.05 : D + 0.04, wall);
    const pc = PANEL[Math.floor(h1(P.bi * 5.1) * PANEL.length)];
    for (let j = 0; j < L.rows; j++) {
      const yb = L.base + j * L.fh, y0 = yb + oy0 * L.fh, y1 = yb + oy1 * L.fh;
      const balRow = bal && yb > P.g0 + 2;
      if (bal === 'apato' && balRow) {
        // open corridor: continuous slab + rail panel across the covered run, doors on the bay grid
        if (!planeRectCovered(P, a + 0.05, b - 0.05, yb + 0.1, yb + 2.2, 0.08)) continue;
        box(a, b, yb - 0.16, yb, 0, 1.2, '#cfcdc7', false);
        box(a, b, yb, yb + 1.05, 1.15, 1.2, pc, false, 'glass');
        box(a, b, yb + 1.05, yb + 1.12, 1.1, 1.22, '#8f9396', false);
        for (let k = 0; k < L.cols; k++) { const c0 = a + k * cw, w0 = c0 + ox0 * cw, w1 = c0 + ox1 * cw; box(w0, w1, yb, yb + 2.0, 0, 0.05, '#8b7a66', false); }
        if (!this.stairDone.has(P.bi)) {
          this.stairDone.add(P.bi);
          const end = h1(P.bi * 1.7) < 0.5;
          for (let f2 = 0; f2 < L.rows - 1 + (L.base > P.g0 + 1 ? 1 : 0); f2++) push('stair', end ? b + 0.6 : a - 0.6, Math.max(P.g0, L.base - (L.base > P.g0 + 1 ? L.fh : 0)) + f2 * L.fh, 0.6, 1, L.fh / 3, 1, '#6b6e70', !end);
        }
        continue;
      }
      for (let k = 0; k < L.cols; k++) {
        const c0 = a + k * cw, c1 = c0 + cw, w0 = c0 + ox0 * cw, w1 = c0 + ox1 * cw;
        if (!planeRectCovered(P, c0 + 0.02, c1 - 0.02, yb + 0.02, yb + L.fh - 0.02, 0.06)) continue;
        if (T === 4) { box(c0 - 0.04, c0 + 0.04, yb, yb + L.fh, 0, D, wall, false); box(c0, c1, yb - 0.06, yb + 0.06, 0, 0.12, wall, false); continue; }
        if (balRow) {
          // balcony: slab, partition wall at the bay edge, panel + rail, door frame, AC, laundry
          const r = (o) => h1(P.bi * 31.7 + j * 7.1 + k * 3.3 + o);
          box(c0, c1, yb - 0.16, yb, 0, BD, '#cfcdc7', false);
          box(c0, c0 + 0.08, yb, yb + L.fh - 0.16, 0, BD, wall, false);
          box(c0, c1, yb, yb + 1.0, BD - 0.05, BD, pc, false, 'glass');
          box(c0, c1, yb + 1.0, yb + 1.07, BD - 0.08, BD + 0.02, '#8f9396', false);
          box(c0, c1, y1, yb + L.fh - 0.16, 0, 0.1, wall, false);                       // head wall over the door
          box(w0, w1, y1 - 0.05, y1, 0.02, 0.07, fr, false);
          box(w0, w0 + 0.05, y0, y1, 0.02, 0.07, fr, false); box(w1 - 0.05, w1, y0, y1, 0.02, 0.07, fr, false);
          box((w0 + w1) / 2 - 0.025, (w0 + w1) / 2 + 0.025, y0, y1, 0.02, 0.06, fr, false);
          if (r(1) < 0.6) push('ac', c0 + cw * (0.25 + r(2) * 0.5), yb + 0.3, 0.55, 1, 1, 1, '#ffffff');
          if (r(3) < 0.1) {
            box(c0 + 0.3, c1 - 0.3, yb + 1.72, yb + 1.76, 0.6, 0.64, '#b9bcbe', false);
            const nc = 2 + Math.floor(r(4) * 4);
            for (let cI = 0; cI < nc; cI++) { const cs = c0 + 0.45 + (cI + 0.5) * (cw - 0.9) / nc, hh = 0.5 + r(6 + cI) * 0.45, ww = 0.45 + r(5 + cI) * 0.25; box(cs - ww / 2, cs + ww / 2, yb + 1.73 - hh, yb + 1.73, 0.6, 0.62, CLOTH[Math.floor(r(7 + cI) * CLOTH.length)], false); }
          }
          continue;
        }
        box(c0, c1, yb, y0, 0, D, wall, false);
        box(c0, c1, y1, yb + L.fh, 0, D, wall, false);
        box(c0, w0, y0, y1, 0, D, wall, false);
        box(w1, c1, y0, y1, 0, D, wall, false);
        box(w0 - 0.05, w1 + 0.05, y0 - 0.06, y0, 0, D + 0.1, sill, false);
        box(w0, w1, y1 - 0.05, y1, 0.03, 0.09, fr, false);
        box(w0, w0 + 0.05, y0, y1, 0.03, 0.09, fr, false);
        box(w1 - 0.05, w1, y0, y1, 0.03, 0.09, fr, false);
        if (T !== 1 && w1 - w0 > 1.1) box((w0 + w1) / 2 - 0.025, (w0 + w1) / 2 + 0.025, y0, y1, 0.03, 0.08, fr, false);
      }
      if (T !== 0 && !balRow) box(a, b, yb - 0.08, yb + 0.08, 0, D + 0.05, sill);
    }
    if (P.y1 - yTop > 0.1) box(a, b, yTop, P.y1, 0, D, wall);
    box(L.s0, L.s0 + L.W, P.y1 - 0.1, P.y1 + 0.06, 0, D + 0.08, sill);
    if (L.GF > 0) { box(a, b, L.base - 0.75, L.base, 0, D + 0.18, wall); box(a, b, L.base - 0.8, L.base - 0.72, 0, D + 0.22, sill); }
    // ground floor in relief (stage 4): piers on the bay lines, a canopy over the entrance bay
    if (L.grid && L.GF > 0 && P.gt > 0) {
      const f0 = L.base - L.GF;
      for (let k = 0; k <= L.cols; k++) { const c = a + k * cw; box(Math.max(L.s0, c - 0.22), Math.min(L.s0 + L.W, c + 0.22), f0, L.base - 0.75, 0, D + 0.02, wall); }
      if (P.ent >= 0) { const c0 = a + P.ent * cw, yc = f0 + Math.min(L.GF - 0.8, 2.45); box(c0 + 0.1, c0 + cw - 0.1, yc, yc + 0.14, 0, 0.95, '#d8d6cf'); box(c0 + 0.16, c0 + 0.22, f0, yc, 0.02, 0.1, fr); box(c0 + cw - 0.22, c0 + cw - 0.16, f0, yc, 0.02, 0.1, fr); }
    }
    const res = {};
    for (const k of Object.keys(out)) res[k] = [new Float32Array(out[k][0]), new Float32Array(out[k][1])];
    return res;
  }
  update(x, n, R) {
    const K = this.kinds;
    if (R <= 0) { if (this.last) { for (const m of Object.values(K)) { m.count = 0; m.visible = false; } this.last = null; return true; } return false; }
    if (this.last && Math.hypot(x - this.last[0], n - this.last[1]) < 10 && Math.abs(R - this.last[2]) < R * 0.2) return false;
    this.last = [x, n, R];
    const seen = new Set(), list = [];
    for (let gx = Math.floor((x - R) / this.C); gx <= Math.floor((x + R) / this.C); gx++) for (let gn = Math.floor((n - R) / this.C); gn <= Math.floor((n + R) / this.C); gn++) {
      const Lk = this.grid.get(gx * 10007 + gn); if (!Lk) continue;
      for (const k of Lk) {
        if (seen.has(k)) continue; seen.add(k);
        const P = this.planes[k], [ax, an, bx2, bn] = P.ends, dx = bx2 - ax, dn = bn - an, L2 = dx * dx + dn * dn || 1;
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (n - an) * dn) / L2)), d = Math.hypot(x - ax - dx * t, n - an - dn * t);
        if (d < R) list.push([d, P]);
      }
    }
    list.sort((p, q2) => p[0] - q2[0]);
    const fill = {}; for (const k of Object.keys(K)) fill[k] = 0;
    for (const [, P] of list) {
      let c = this.cache.get(P);
      if (!c) { c = this.gen(P); this.cache.set(P, c); }
      let fits = true;
      for (const k of Object.keys(K)) if (fill[k] + c[k][1].length / 3 > K[k].instanceMatrix.count) fits = false;
      if (!fits) break;
      for (const k of Object.keys(K)) {
        const n2 = c[k][1].length / 3; if (!n2) continue;
        K[k].instanceMatrix.array.set(c[k][0], fill[k] * 16); K[k].instanceColor.array.set(c[k][1], fill[k] * 3); fill[k] += n2;
      }
    }
    for (const k of Object.keys(K)) { K[k].count = fill[k]; K[k].visible = fill[k] > 0; K[k].instanceMatrix.needsUpdate = true; K[k].instanceColor.needsUpdate = true; }
    return true;
  }
}
