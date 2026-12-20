import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import * as W from './world.js';

// Road network from OpenStreetMap ways split at shared nodes (tools/build_data.py).
// edge: [class, flat dm points, bridge, layer, oneway, lanes per direction, nodeA, nodeB, width dm, tunnel]

const smooth01 = (t) => { t = Math.min(1, Math.max(0, t)); return t * t * (3 - 2 * t); };

export function decodeGraph(raw) {
  const nodes = [];
  for (let i = 0; i < raw.nodes.length; i += 2) nodes.push([raw.nodes[i] / 10, raw.nodes[i + 1] / 10]);
  const edges = raw.edges.map(([c, flat, bridge, layer, ow, per, a, b, w, tunnel], id) => {
    const p = []; for (let i = 0; i < flat.length; i += 2) p.push([flat[i] / 10, flat[i + 1] / 10]);
    const cum = [0];
    for (let i = 1; i < p.length; i++) cum.push(cum[i - 1] + Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]));
    return { id, c, p, cum, len: cum[cum.length - 1], bridge, layer, ow, per, a, b, w: w / 10, tunnel, up: c <= 1 && (bridge || layer > 0) && !tunnel };
  });
  const adj = nodes.map(() => []);
  edges.forEach((e) => { adj[e.a].push({ e: e.id, end: 0 }); adj[e.b].push({ e: e.id, end: 1 }); });
  // elevated expressway: absolute deck heights at nodes, smoothed along the elevated network,
  // then straight grades along each edge (ramps run down to ground nodes)
  const top = (e) => 10 + 5.5 * Math.max(0, (e.layer || 1) - 1);
  const gN = nodes.map(([x, n]) => W.height(x, n));
  const isGround = nodes.map((_, k) => adj[k].some(({ e }) => { const E = edges[e]; return !E.up && !E.tunnel && E.c <= 12; }));
  const upNode = nodes.map((_, k) => adj[k].some(({ e }) => edges[e].up));
  let Y = nodes.map((_, k) => {
    if (!upNode[k] || isGround[k]) return gN[k];
    let sum = 0, cnt = 0; for (const { e } of adj[k]) if (edges[e].up) { sum += top(edges[e]); cnt++; }
    return gN[k] + sum / cnt;
  });
  for (let it = 0; it < 40; it++) {
    const Z = Y.slice();
    for (let k = 0; k < nodes.length; k++) {
      if (!upNode[k] || isGround[k]) continue;
      let sum = 0, cnt = 0;
      for (const { e } of adj[k]) { const E = edges[e]; if (!E.up) continue; sum += Y[E.a === k ? E.b : E.a]; cnt++; }
      if (cnt) Z[k] = Math.max(gN[k] + 6, 0.5 * Y[k] + 0.5 * (sum / cnt));
    }
    Y = Z;
  }
  for (const e of edges) { e.ya = Y[e.a]; e.yb = Y[e.b]; e.ramp = isGround[e.a] || isGround[e.b]; }
  return { nodes, edges, adj };
}
// absolute height of the carriageway at arc length s (x, n given for ground roads)
export function roadY(e, s, x, n) {
  if (!e.up) return W.height(x, n);
  const t = e.len > 0 ? s / e.len : 0;
  const y = e.ya + (e.yb - e.ya) * t;
  return e.ramp ? y : Math.max(y, W.height(x, n) + 4);
}
// position on an edge polyline: returns [x, n, tx, tn]
export function pointAt(e, s) {
  s = Math.max(0, Math.min(e.len, s));
  let k = 0; const c = e.cum;
  let lo = 0, hi = c.length - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (c[m] <= s) lo = m; else hi = m; }
  k = lo;
  const [ax, an] = e.p[k], [bx, bn] = e.p[k + 1];
  const L = c[k + 1] - c[k] || 1, t = (s - c[k]) / L;
  return [ax + (bx - ax) * t, an + (bn - an) * t, (bx - ax) / L, (bn - an) / L];
}

// ------------------------------------------------------------------ geometry helpers
class Strip {
  constructor(uv = false) { this.pos = []; this.col = []; this.uv = uv ? [] : null; }
  quad(a, b, c, d, rgb, uvs) {
    // a,b,c,d: world [x,y,z] in order around the quad (counter-clockwise seen from above)
    const V = [a, b, c, a, c, d], U = uvs ? [uvs[0], uvs[1], uvs[2], uvs[0], uvs[2], uvs[3]] : null;
    V.forEach((v, i) => { this.pos.push(v[0], v[1], v[2]); if (rgb) this.col.push(rgb[0], rgb[1], rgb[2]); if (this.uv) this.uv.push(...(U ? U[i] : [v[0], -v[2]])); });
  }
  // vertical/any quad oriented so its normal points along dir [x, y, z]
  quadFacing(a, b, c, d, dir, rgb) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    if (nx * nx + ny * ny + nz * nz < 1e-10) return;
    if (nx * dir[0] + ny * dir[1] + nz * dir[2] < 0) this.quad(a, d, c, b, rgb); else this.quad(a, b, c, d, rgb);
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    if (this.col.length) g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    if (this.uv) g.setAttribute('aUv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.computeVertexNormals();
    return g;
  }
}
// resample polyline at ≤ step, keeping vertices
function resample(e, s0, s1, step) {
  const out = [];
  const n = Math.max(1, Math.ceil((s1 - s0) / step));
  for (let i = 0; i <= n; i++) out.push(s0 + ((s1 - s0) * i) / n);
  // include polyline vertices inside the range so corners stay sharp
  for (const c of e.cum) if (c > s0 + 0.05 && c < s1 - 0.05) out.push(c);
  return out.sort((a, b) => a - b);
}
function smoothNormal(e, s) {
  const [, , tx1, tn1] = pointAt(e, Math.max(0, s - 1.5)), [, , tx2, tn2] = pointAt(e, Math.min(e.len, s + 1.5));
  let tx = tx1 + tx2, tn = tn1 + tn2; const L = Math.hypot(tx, tn) || 1; tx /= L; tn /= L;
  return [-tn, tx];
}
const yOf = (e, x, n, s, lift) => roadY(e, s, x, n) + (typeof lift === 'function' ? lift(s) : lift);

// ribbon along edge between s0..s1, lateral band [o0, o1] (left positive)
// uvMode (strips with uv): 'road' -> (lateral offset, half width), 'walk' -> (arc length, lateral offset)
function ribbon(strip, e, s0, s1, o0, o1, lift, step, rgb, uvMode = 'walk', hwFn = null) {
  if (s1 - s0 < 0.05) return;
  // offsets may be numbers or functions of arc length (tapered widths)
  const f0 = typeof o0 === 'function' ? o0 : () => o0, f1 = typeof o1 === 'function' ? o1 : () => o1;
  // ground roads are draped densely (terrain grid is 5 m) so slopes never poke through the surface
  if (!e.up) step = Math.min(step, 2.5);
  const nl = e.up ? 1 : Math.max(1, Math.ceil((f1(s0) - f0(s0)) / 3));
  const ss = resample(e, s0, s1, step);
  let prev = null, prevU = null;
  for (const s of ss) {
    const [x, n] = pointAt(e, s), [nx, nn] = smoothNormal(e, s);
    const a0 = f0(s), a1 = f1(s);
    const cur = [], cu = [];
    for (let j = 0; j <= nl; j++) {
      const o = a1 + (a0 - a1) * (j / nl), px = x + nx * o, pn = n + nn * o;
      cur.push([px, yOf(e, px, pn, s, lift), -pn]);
      cu.push(uvMode === 'road' ? [o, hwFn ? hwFn(s) : e.w / 2] : [s, o]);
    }
    if (prev) for (let j = 0; j < nl; j++) strip.quad(prev[j + 1], cur[j + 1], cur[j], prev[j], rgb, strip.uv ? [prevU[j + 1], cu[j + 1], cu[j], prevU[j]] : null);
    prev = cur; prevU = cu;
  }
}
// vertical face along offset o(s) from lift lo(s) up to hi(s), facing side `face` (+1 = toward +normal)
function curtain(strip, e, s0, s1, o, lo, hi, face, step = 2.5) {
  if (s1 - s0 < 0.05) return;
  const ss = resample(e, s0, s1, step);
  let prev = null;
  for (const s of ss) {
    const [x, n] = pointAt(e, s), [nx, nn] = smoothNormal(e, s), of = o(s);
    const px = x + nx * of, pn = n + nn * of, g = roadY(e, s, px, pn);
    const cur = [[px, g + lo(s), -pn], [px, g + hi(s), -pn], [nx * face, 0, -nn * face]];
    if (prev && (hi(s) - lo(s) > 0.01 || prev[1][1] - prev[0][1] > 0.01)) strip.quadFacing(prev[0], cur[0], cur[1], prev[1], cur[2], null);
    prev = cur;
  }
}
function dashed(strip, e, off, width, dash, gap, lift, s0 = 0, s1 = e.len) {
  const fo = typeof off === 'function' ? off : () => off;
  for (let s = s0 + (e.id * 1.7) % (dash + gap); s < s1 - 0.5; s += dash + gap) ribbon(strip, e, s, Math.min(s1, s + dash), (t) => fo(t) - width / 2, (t) => fo(t) + width / 2, lift, dash, null);
}
function hullFill(strip, pts, lift, rgb) {
  // pts: [[x, n]]; convex hull (monotone chain), fan-triangulated, draped on terrain
  const P = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (P.length < 3) return;
  const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], up = [];
  for (const p of P) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
  for (const p of P.reverse()) { while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
  const H = lo.slice(0, -1).concat(up.slice(0, -1));
  if (H.length < 3) return;
  // hull is CCW in (x, n) -> upward-facing in (x, y, -n)
  const emit = (a, b, c, d) => {
    const L = Math.max(Math.hypot(a[0] - b[0], a[1] - b[1]), Math.hypot(b[0] - c[0], b[1] - c[1]), Math.hypot(c[0] - a[0], c[1] - a[1]));
    if (L > 3 && d < 6) {
      const m = (p, q) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2], ab = m(a, b), bc = m(b, c), ca = m(c, a);
      emit(a, ab, ca, d + 1); emit(ab, b, bc, d + 1); emit(ca, bc, c, d + 1); emit(ab, bc, ca, d + 1); return;
    }
    for (const [x, n] of [a, b, c]) { strip.pos.push(x, W.height(x, n) + lift, -n); if (rgb) strip.col.push(rgb[0], rgb[1], rgb[2]); if (strip.uv) strip.uv.push(...(strip.hullUV ? strip.hullUV(x, n) : [x, n])); }
  };
  for (let i = 1; i < H.length - 1; i++) emit(H[0], H[i], H[i + 1], 0);
}
function disc(strip, x, n, r, y, rgb) {
  const N = 12;
  for (let i = 0; i < N; i++) {
    const a0 = (i / N) * Math.PI * 2, a1 = ((i + 1) / N) * Math.PI * 2;
    const p0 = [x + Math.cos(a0) * r, y, -(n + Math.sin(a0) * r)], p1 = [x + Math.cos(a1) * r, y, -(n + Math.sin(a1) * r)];
    for (const v of [[x, y, -n], p0, p1]) { strip.pos.push(...v); if (rgb) strip.col.push(...rgb); if (strip.uv) strip.uv.push(v[0], -v[2]); }
  }
}

// ------------------------------------------------------------------ road surface + markings
const ASPH = ['#55585d', '#53565b', '#56585c', '#4d5056'];
const SIDE = ['#c2bcb1', '#bfb9ae', '#c0b8ab', '#e4e7ea'];
const KERB_H = 0.15;               // sidewalk kerb height
const LIFT = 0.035;                // decal lift above the terrain mesh (street surface is painted by the terrain shader)

// shared GLSL noise
export const NOISE = `
float lmHash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float lmNoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(lmHash(i), lmHash(i + vec2(1, 0)), f.x), mix(lmHash(i + vec2(0, 1)), lmHash(i + vec2(1, 1)), f.x), f.y); }
float lmFbm(vec2 p){ return lmNoise(p) * 0.5 + lmNoise(p * 2.03 + 7.1) * 0.3 + lmNoise(p * 4.1 + 3.7) * 0.2; }
`;
function patchSurface(mat, body, useUv = true) {
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vRW;\n${useUv ? 'attribute vec2 aUv; varying vec2 vRU;' : ''}`)
      .replace('#include <project_vertex>', `#include <project_vertex>\nvRW = (modelMatrix * vec4(transformed, 1.0)).xyz;${useUv ? ' vRU = aUv;' : ''}`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vRW;\n${useUv ? 'varying vec2 vRU;' : ''}\n${NOISE}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n{ ${body} }`);
  };
  mat.customProgramCacheKey = () => 'rs' + body.length + useUv;
  return mat;
}
const ASPHALT_GLSL = `
  vec2 w = vRW.xz;
  float aa = clamp(length(fwidth(w)) * 6.0, 0.0, 1.0);          // fade fine detail with distance
  float grain = ((lmNoise(w * 9.0) - 0.5) * 0.10 + (lmNoise(w * 31.0) - 0.5) * 0.08) * (1.0 - aa);
  float speck = smoothstep(0.82, 0.9, lmNoise(w * 26.0 + 3.1)) * 0.12 * (1.0 - aa);
  float mid = (lmFbm(w * 0.45) - 0.5) * 0.16;
  float big = (lmFbm(w * 0.06 + 11.0) - 0.5) * 0.20;
  float lum = 1.0 + grain + speck + mid + big;
  float o = vRU.x, hw = vRU.y;
  if (hw < 40.0) {
    // polished wheel paths (two per lane) and a dirtier gutter along the kerb
    float lp = fract((abs(o) + 0.2) / 3.25);
    float track = (1.0 - smoothstep(0.05, 0.13, abs(lp - 0.27))) + (1.0 - smoothstep(0.05, 0.13, abs(lp - 0.73)));
    lum *= 1.0 - 0.07 * track;
    float edge = hw - abs(o);
    lum *= mix(0.8, 1.0, smoothstep(0.05, 0.7, edge));
  }
  // repair patches (fresher, darker asphalt) and sealed cracks
  float patchN = lmNoise(w * 0.09 + 5.3);
  float pt = smoothstep(0.70, 0.72, patchN);
  lum = mix(lum, lum * 0.82, pt);
  float cr = abs(lmNoise(w * 0.55 + 1.7) - 0.5);
  lum *= 1.0 - 0.22 * (1.0 - smoothstep(0.004, 0.012 + aa * 0.02, cr)) * (1.0 - aa) * step(0.5, lmNoise(w * 0.05));
  diffuseColor.rgb *= lum;
`;
const SIDEWALK_GLSL = `
  // 30 cm concrete blocks laid along the street, slightly varied, with dark joints
  vec2 t = vRU / 0.3;
  vec2 id = floor(t), f = fract(t);
  vec2 fw = fwidth(t);
  float jx = 1.0 - smoothstep(0.0, 0.05 + fw.x, min(f.x, 1.0 - f.x)), jy = 1.0 - smoothstep(0.0, 0.05 + fw.y, min(f.y, 1.0 - f.y));
  float fade = 1.0 - clamp(max(fw.x, fw.y) * 1.2 - 0.2, 0.0, 1.0);
  float j = max(jx, jy) * fade;
  float tone = 0.93 + 0.12 * lmHash(id);
  float grime = 1.0 + (lmFbm(vRW.xz * 0.35) - 0.5) * 0.18;
  diffuseColor.rgb *= tone * grime * (1.0 - 0.28 * j);
`;
const PAINT_GLSL = `
  vec2 w = vRW.xz;
  float wear = smoothstep(0.35, 0.8, lmFbm(w * 1.3)) * 0.5 + smoothstep(0.55, 0.9, lmNoise(w * 11.0)) * 0.18;
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.085, 0.09, 0.1), clamp(wear, 0.0, 0.8));
`;
const KERB_GLSL = `
  diffuseColor.rgb *= 0.94 + 0.1 * lmHash(floor(vRW.xz * 1.1 + vRW.y)) + (lmFbm(vRW.xz * 0.8) - 0.5) * 0.1;
`;

// point-in-road test over the decoded graph: carriageways, junction discs and crossings
export function makeRoadTest(G, crossingsRaw) {
  const C = 16, segs = new Map(), juncs = new Map(), xs = new Map();
  const put = (M, x0, n0, x1, n1, v) => {
    for (let i = Math.floor(x0 / C); i <= Math.floor(x1 / C); i++) for (let j = Math.floor(n0 / C); j <= Math.floor(n1 / C); j++) {
      const k = i * 10007 + j; if (!M.has(k)) M.set(k, []); M.get(k).push(v);
    }
  };
  const ok = (E) => !E.up && !(E.tunnel && E.len >= 80) && E.len > 0.5;
  for (const e of G.edges) {
    if (!ok(e)) continue;
    const hw = e.w / 2;
    for (let i = 0; i < e.p.length - 1; i++) {
      const [ax, an] = e.p[i], [bx, bn] = e.p[i + 1], r = hw + 6;
      put(segs, Math.min(ax, bx) - r, Math.min(an, bn) - r, Math.max(ax, bx) + r, Math.max(an, bn) + r, [ax, an, bx, bn, hw, e.c]);
    }
  }
  G.nodes.forEach(([x, n], k) => {
    const inc = G.adj[k].filter(({ e }) => ok(G.edges[e]));
    if (inc.length < 3) return;
    let r = 0; for (const { e } of inc) r = Math.max(r, G.edges[e].w / 2);
    put(juncs, x - r - 20, n - r - 20, x + r + 20, n + r + 20, [x, n, r]);
  });
  for (const [xd, nd, , , wd] of crossingsRaw || []) { const x = xd / 10, n = nd / 10; put(xs, x - 12, n - 12, x + 12, n + 12, [x, n, wd / 20]); }
  const cell = (M, x, n) => M.get(Math.floor(x / C) * 10007 + Math.floor(n / C)) || [];
  const segD = (x, n, ax, an, bx, bn) => { const dx = bx - ax, dn = bn - an, L2 = dx * dx + dn * dn || 1; const t = Math.max(0, Math.min(1, ((x - ax) * dx + (n - an) * dn) / L2)); return Math.hypot(x - ax - dx * t, n - an - dn * t); };
  const test = (x, n, m = 0, maxC = 99) => {
    for (const [ax, an, bx, bn, hw, c] of cell(segs, x, n)) if (c <= maxC && segD(x, n, ax, an, bx, bn) < hw + m) return true;
    return false;
  };
  test.junction = (x, n, R) => cell(juncs, x, n).some(([jx, jn, r]) => Math.hypot(x - jx, n - jn) < r + R);
  test.crossing = (x, n, R) => cell(xs, x, n).some(([cx, cn, hw]) => Math.hypot(x - cx, n - cn) < hw + R);
  test.free = (x, n, m = 0.6) => !test(x, n, m) && !test.junction(x, n, m + 1.5) && !test.crossing(x, n, m + 2);
  return test;
}

// upward-facing triangle, recursively split so it drapes on the terrain like the road ribbons
function dTri(strip, a, b, c, lift, rgb, uvf, d = 0) {
  const L = Math.max(Math.hypot(a[0] - b[0], a[1] - b[1]), Math.hypot(b[0] - c[0], b[1] - c[1]), Math.hypot(c[0] - a[0], c[1] - a[1]));
  if (L > 2.5 && d < 7) {
    const m = (p, q) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2], ab = m(a, b), bc = m(b, c), ca = m(c, a);
    dTri(strip, a, ab, ca, lift, rgb, uvf, d + 1); dTri(strip, ab, b, bc, lift, rgb, uvf, d + 1); dTri(strip, ca, bc, c, lift, rgb, uvf, d + 1); dTri(strip, ab, bc, ca, lift, rgb, uvf, d + 1); return;
  }
  // CCW in (x, n) == upward in (x, y, -n)
  const cr = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  if (Math.abs(cr) < 1e-6) return;
  const V = cr > 0 ? [a, b, c] : [a, c, b];
  for (const [x, n] of V) { strip.pos.push(x, W.height(x, n) + lift, -n); if (rgb) strip.col.push(rgb[0], rgb[1], rgb[2]); if (strip.uv) strip.uv.push(...uvf(x, n)); }
}
const qbez = (p, c, q, k) => { const out = []; for (let i = 0; i <= k; i++) { const t = i / k, u = 1 - t; out.push([u * u * p[0] + 2 * u * t * c[0] + t * t * q[0], u * u * p[1] + 2 * u * t * c[1] + t * t * q[1]]); } return out; };
// intersection of p + d*s and q + e*u (2D); returns [s, u] or null when nearly parallel
function isect(p, d, q, e) {
  const det = d[0] * -e[1] - d[1] * -e[0];
  if (Math.abs(det) < 0.06) return null;
  const rx = q[0] - p[0], rn = q[1] - p[1];
  return [(rx * -e[1] - rn * -e[0]) / det, (d[0] * rn - d[1] * rx) / det];
}

export function buildRoadMeshes(G, crossingsRaw, season, pits = [], surfaces = false) {
  const asphalt = new Strip(true), side = new Strip(true), white = new Strip(), yellow = new Strip(), kerb = new Strip(), tactile = new Strip(), dark = new Strip();
  const ground = G.edges.filter((e) => (!e.tunnel || e.len < 80) && e.len > 0.5 && !e.up);
  const hex = (h) => { const c = new THREE.Color(h); return [c.r, c.g, c.b]; };
  // one asphalt tone for every street (overlaps can never show as two colours); service lanes a touch lighter
  const asph = hex(ASPH[season]), svc = hex(season === 3 ? '#a2a7ad' : '#66696e');
  const rt = makeRoadTest(G, null);
  const SIDEW = (E) => (E.c <= 8 ? 2.6 : 0);
  for (const e of ground) { e.wa = e.wb = e.w; e.sa = e.sb = SIDEW(e); e.ta = e.tb = 0; e.cwa = e.cwb = 0; }
  const incOf = (k) => G.adj[k].map(({ e, end }) => ({ E: G.edges[e], end })).filter(({ E }) => (!E.tunnel || E.len < 80) && !E.up && E.len > 0.5);
  const roadUV = () => [0, 99], worldUV = (x, n) => [x, n];

  // ---- pass 1: width continuity at simple joins, junction trims + polygons at real junctions
  const junctions = [];
  G.nodes.forEach(([x, n], k) => {
    const inc = incOf(k);
    if (inc.length === 2) {
      const w = (inc[0].E.w + inc[1].E.w) / 2, sd = (SIDEW(inc[0].E) + SIDEW(inc[1].E)) / 2;
      for (const { E, end } of inc) { if (end === 0) { E.wa = w; E.sa = sd; } else { E.wb = w; E.sb = sd; } }
      return;
    }
    if (inc.length < 3) return;
    const arms = inc.map(({ E, end }) => {
      const s = end === 0 ? Math.min(E.len, 4) : Math.max(0, E.len - 4);
      const [px, pn] = pointAt(E, s);
      let dx = px - x, dn = pn - n; const L = Math.hypot(dx, dn) || 1; dx /= L; dn /= L;
      return { E, end, d: [dx, dn], h: E.w / 2, sd: SIDEW(E), ang: Math.atan2(dn, dx), tl: 0, tr: 0 };
    }).sort((p, q) => p.ang - q.ang);
    const m = arms.length;
    // neighbouring arms: where A's left kerb meets B's right kerb sets how far both are cut back
    for (let i = 0; i < m; i++) {
      const A = arms[i], B = arms[(i + 1) % m];
      const nA = [-A.d[1], A.d[0]], nB = [B.d[1], -B.d[0]];
      const r = isect([nA[0] * A.h, nA[1] * A.h], A.d, [nB[0] * B.h, nB[1] * B.h], B.d);
      let da = B.ang - A.ang; if (da <= 0) da += Math.PI * 2;
      if (r && r[0] > 0 && r[1] > 0 && da < Math.PI * 0.97) { A.tl = r[0]; B.tr = r[1]; A.c = [x + nA[0] * A.h + A.d[0] * r[0], n + nA[1] * A.h + A.d[1] * r[0]]; }
      const r2 = isect([nA[0] * (A.h + A.sd), nA[1] * (A.h + A.sd)], A.d, [nB[0] * (B.h + B.sd), nB[1] * (B.h + B.sd)], B.d);
      if (r2 && r2[0] > 0 && r2[1] > 0 && da < Math.PI * 0.97) A.c2 = [x + nA[0] * (A.h + A.sd) + A.d[0] * r2[0], n + nA[1] * (A.h + A.sd) + A.d[1] * r2[0]];
      A.da = da;
    }
    const hmax = Math.max(...arms.map((a) => a.h));
    for (const A of arms) {
      // kerb radius ~ 3 m beyond the corner, never more than ~45 % of the edge
      let t = Math.max(A.tl, A.tr) + 3.0;
      t = Math.max(t, Math.min(hmax, 6));
      A.t = Math.min(t, A.E.len * 0.45, 34);
      if (A.end === 0) A.E.ta = A.t; else A.E.tb = A.t;
    }
    junctions.push({ x, n, k, arms });
  });

  const taper = (e, s, a, m, b) => { const T = Math.min(25, e.len * 0.45); if (s < T) return a + (m - a) * smooth01(s / T); if (s > e.len - T) return m + (b - m) * smooth01((s - (e.len - T)) / T); return m; };
  const hwAt = (e) => (s) => taper(e, s, e.wa, e.w, e.wb) / 2, sdAt = (e) => (s) => taper(e, s, e.sa, SIDEW(e), e.sb);

  // ---- crosswalks: decide which junction mouths get one (busy junctions, wide enough streets)
  for (const J of junctions) {
    const cmin = Math.min(...J.arms.map((a) => a.E.c));
    for (const A of J.arms) {
      const E = A.E, room = E.len - E.ta - E.tb;
      if (E.c > 11 || E.w < 5 || cmin > 9 || room < 18) continue;
      if (A.end === 0) E.cwa = 1; else E.cwb = 1;
    }
  }
  const CW = 4.0, CWG = 0.6;                 // crosswalk length along the road, gap from the junction edge

  // ---- carriageways (trimmed to the junction polygons)
  if (surfaces) for (const e of ground) {
    const col = e.c >= 12 ? svc : asph, hw = hwAt(e);
    ribbon(asphalt, e, e.ta, e.len - e.tb, (s) => -hw(s), hw, LIFT, 8, col, 'road', hw);
  }
  // ---- junction surfaces: one polygon per junction with rounded kerb corners
  if (surfaces) for (const J of junctions) {
    const poly = [];
    const cmin = Math.min(...J.arms.map((a) => a.E.c));
    const m = J.arms.length;
    for (let i = 0; i < m; i++) {
      const A = J.arms[i], B = J.arms[(i + 1) % m];
      const pt = (Q, s, o) => [J.x + Q.d[0] * s + -Q.d[1] * o, J.n + Q.d[1] * s + Q.d[0] * o];
      const RA = pt(A, A.t, -A.h), LA = pt(A, A.t, A.h), RB = pt(B, B.t, -B.h);
      poly.push(RA, LA);
      const ctrl = A.c && Math.hypot(A.c[0] - J.x, A.c[1] - J.n) < 45 ? A.c : [(LA[0] + RB[0]) / 2, (LA[1] + RB[1]) / 2];
      const curve = qbez(LA, ctrl, RB, 6);
      for (let j = 1; j < curve.length - 1; j++) poly.push(curve[j]);
      // corner footway between the two sidewalks, at the dropped-kerb level
      const sdA = A.sd, sdB = B.sd;
      if ((sdA > 0.3 || sdB > 0.3) && A.da < Math.PI * 0.97) {
        const LA2 = pt(A, A.t, A.h + Math.max(sdA, 0.01)), RB2 = pt(B, B.t, -(B.h + Math.max(sdB, 0.01)));
        const c2 = A.c2 && Math.hypot(A.c2[0] - J.x, A.c2[1] - J.n) < 50 ? A.c2 : [(LA2[0] + RB2[0]) / 2, (LA2[1] + RB2[1]) / 2];
        const outer = qbez(LA2, c2, RB2, 6);
        // skip corner patches that would land on any carriageway (odd skewed / clustered junctions)
        const mid = curve[3], om = outer[3];
        const bad = [om, outer[1], outer[5], [(mid[0] + om[0]) / 2, (mid[1] + om[1]) / 2]].some(([px, pn]) => rt(px, pn, -0.25));
        if (!bad) for (let j = 0; j < 6; j++) { dTri(side, curve[j], curve[j + 1], outer[j + 1], LIFT + 0.01, null, worldUV); dTri(side, curve[j], outer[j + 1], outer[j], LIFT + 0.01, null, worldUV); }
      }
    }
    const col = cmin >= 12 ? svc : asph;
    // ear-clipped polygon (robust when the node itself is not inside); fan from the node as a fallback
    let faces = [];
    try { faces = THREE.ShapeUtils.triangulateShape(poly.map(([a, b]) => new THREE.Vector2(a, b)), []); } catch (err) { faces = []; }
    if (faces.length >= poly.length - 2) for (const [i0, i1, i2] of faces) dTri(asphalt, poly[i0], poly[i1], poly[i2], LIFT, col, roadUV);
    else for (let i = 0; i < poly.length; i++) dTri(asphalt, [J.x, J.n], poly[i], poly[(i + 1) % poly.length], LIFT, col, roadUV);
    // cover the node itself too (clustered junctions can leave a sliver between neighbouring polygons)
    const hr = Math.min(...J.arms.map((a) => a.h)) * 0.9;
    for (let i = 0; i < 8; i++) { const a0 = i / 8 * Math.PI * 2, a1 = (i + 1) / 8 * Math.PI * 2; dTri(asphalt, [J.x, J.n], [J.x + Math.cos(a0) * hr, J.n + Math.sin(a0) * hr], [J.x + Math.cos(a1) * hr, J.n + Math.sin(a1) * hr], LIFT, col, roadUV); }
  }
  // simple joins (two roads): small fill so bends never open a gap
  if (surfaces) G.nodes.forEach(([x, n], k) => {
    const inc = incOf(k);
    if (inc.length !== 2) return;
    const corners = [];
    for (const { E, end } of inc) {
      const s0 = end === 0 ? 0 : E.len, [px, pn] = pointAt(E, s0), [nx, nn] = smoothNormal(E, s0), ew = (end === 0 ? E.wa : E.wb) / 2;
      for (const sg of [-1, 1]) corners.push([px + nx * sg * ew, pn + nn * sg * ew]);
    }
    asphalt.hullUV = roadUV;
    hullFill(asphalt, corners, LIFT - 0.004, inc[0].E.c >= 12 && inc[1].E.c >= 12 ? svc : asph);
  });

  // ---- footways: raised 15 cm with kerbstones; never laid over another carriageway (medians etc.)
  const KW = 0.18;
  for (const e of ground) {
    if (SIDEW(e) <= 0 && e.sa <= 0 && e.sb <= 0) continue;
    const hw = hwAt(e), sd = sdAt(e);
    const s0 = e.ta, s1 = e.len - e.tb;
    if (s1 - s0 < 2) continue;
    // dropped kerb across the crosswalk / junction mouth, ramping up to full height
    const dropA = e.ta > 0 ? (e.cwa ? CWG + CW + 0.4 : 0.6) : 0, dropB = e.tb > 0 ? (e.cwb ? CWG + CW + 0.4 : 0.6) : 0;
    const rise = (s) => KERB_H * smooth01(Math.min((s - s0 - dropA) / 1.6 + (dropA ? 0 : 1), (s1 - s - dropB) / 1.6 + (dropB ? 0 : 1)));
    const top = (s) => LIFT + 0.005 + rise(s);
    if (surfaces) for (const sg of [-1, 1]) {
      // free stretches on this side: sample the footway centre line against all carriageways
      const ranges = []; let r0 = null;
      const N = Math.max(1, Math.ceil((s1 - s0) / 3));
      for (let i = 0; i <= N; i++) {
        const sv = s0 + (s1 - s0) * i / N, [x, n] = pointAt(e, sv), [nx, nn] = smoothNormal(e, sv), o = sg * (hw(sv) + sd(sv) * 0.6);
        const free = !rt(x + nx * o, n + nn * o, 0.15);
        if (free && r0 === null) r0 = sv;
        if ((!free || i === N) && r0 !== null) { const r1 = free ? sv : s0 + (s1 - s0) * (i - 0.5) / N; if (r1 - r0 > 2) ranges.push([r0, r1]); r0 = null; }
      }
      for (const [a, b] of ranges) {
        const inner = (s) => sg * hw(s), kOut = (s) => sg * (hw(s) + KW), outer = (s) => sg * (hw(s) + sd(s));
        const lohi = (f, g) => (sg > 0 ? [f, g] : [g, f]);
        ribbon(kerb, e, a, b, ...lohi(inner, kOut), top, 3, null);
        ribbon(side, e, a, b, ...lohi(kOut, outer), top, 6, null, 'walk');
        curtain(kerb, e, a, b, inner, () => LIFT - 0.02, top, -sg);
        curtain(side, e, a, b, outer, () => 0.0, top, sg);
        if (e.c <= 6 && SIDEW(e) >= 2.6 && b - a > 12) {
          const tc = (s) => sg * (hw(s) + sd(s) * 0.62);
          ribbon(tactile, e, a + 1, b - 1, (s) => tc(s) - 0.15, (s) => tc(s) + 0.15, (s) => top(s) + 0.006, 4, null);
        }
      }
    }
    // drain grates along the kerb
    for (let sv = s0 + 7 + (e.id % 5); sv < s1 - 3; sv += 17) for (const sg of [-1, 1]) {
      const o0 = sg * (hw(sv) - 0.42), o1 = sg * (hw(sv) - 0.08);
      ribbon(dark, e, sv, sv + 0.9, Math.min(o0, o1), Math.max(o0, o1), LIFT + 0.012, 1, null);
    }
  }
  // manholes in the lanes
  for (const e of ground) {
    if (e.c > 11 || e.len - e.ta - e.tb < 25) continue;
    const hw = hwAt(e);
    for (let sv = e.ta + 13 + (e.id * 7) % 23; sv < e.len - e.tb - 8; sv += 37 + (e.id % 11)) {
      const [x, n] = pointAt(e, sv), [nx, nn] = smoothNormal(e, sv), o = ((e.id * 13 + Math.floor(sv)) % 7 - 3) / 3 * hw(sv) * 0.5;
      disc(dark, x + nx * o, n + nn * o, 0.32, W.height(x + nx * o, n + nn * o) + LIFT + 0.012, null);
    }
  }

  // ---- lane markings, crosswalks, stop lines (all follow the edge, square to the road)
  const lift = LIFT + 0.03;
  const marks = new Strip(true), chev = new Strip(true);
  const majorAt = (k, e) => G.adj[k].some(({ e: o }) => o !== e.id && !G.edges[o].up && G.edges[o].c < e.c - 0.5 && G.edges[o].c <= 10);
  for (const e of ground) {
    if (e.c > 12 || e.len < 4) continue;
    const half = e.w / 2, hw = hwAt(e), k = (sv) => hw(sv) / half;
    if (e.c >= 10) {
      // minor streets (Japanese 生活道路): no kerb -- white edge lines close to the walls, and at a junction
      // with a bigger road a full-width stop line, "止まれ" and the inverted-triangle warning ahead of it
      const t0m = e.ta + 0.3, t1m = e.len - e.tb - 0.3;
      if (t1m - t0m > 3 && e.w >= 3.4) {
        const eo = (sv) => hw(sv) - 0.42;
        ribbon(white, e, t0m, t1m, (sv) => eo(sv) - 0.075, (sv) => eo(sv) + 0.075, lift, 6, null);
        ribbon(white, e, t0m, t1m, (sv) => -eo(sv) - 0.075, (sv) => -eo(sv) + 0.075, lift, 6, null);
      }
      for (const end of [0, 1]) {
        const node = end === 0 ? e.a : e.b;
        if (!majorAt(node, e)) continue;
        const toward = end === 1 ? 1 : -1;
        if (e.ow && toward < 0) continue;
        const room = e.len - e.ta - e.tb;
        if (room < 9) continue;
        const sl = end === 0 ? e.ta + 0.6 : e.len - e.tb - 0.6 - 0.45;
        const w = hw(sl);
        const wide = !e.ow && 2 * w >= 6;
        const lo = wide ? (toward > 0 ? 0.1 : -w + 0.3) : -w + 0.3, hi = wide ? (toward > 0 ? w - 0.3 : -0.1) : w - 0.3;
        ribbon(white, e, sl, sl + 0.45, lo, hi, lift + 0.004, 1, null);
        const oc = (lo + hi) / 2, tw = Math.min(hi - lo - 0.4, 2.2);
        // quads in the travel frame: from the driver's side (far) to the junction side (near)
        const quad = (sNear, sFar, u0, u1) => {
          const P = (sv, o) => { const [x, n] = pointAt(e, sv), [nx, nn] = smoothNormal(e, sv); const X = x + nx * o, N2 = n + nn * o; return [X, W.height(X, N2) + lift + 0.006, -N2]; };
          // driver's left is +offset when travelling +s, -offset when travelling -s
          const L = toward > 0 ? oc + tw / 2 : oc - tw / 2, R = toward > 0 ? oc - tw / 2 : oc + tw / 2;
          const a = P(sFar, L), b = P(sFar, R), c = P(sNear, R), d = P(sNear, L);
          // canvas top (v = 1) at the junction side, u = 0 on the driver's left
          marks.quad(a, b, c, d, null, [[u0, 0], [u1, 0], [u1, 1], [u0, 1]]);
        };
        const dirS = toward > 0 ? -1 : 1;                 // from the stop line back towards the driver
        const s0 = toward > 0 ? sl - 0.6 : sl + 0.45 + 0.6;
        if (toward > 0) quad(s0, s0 - 4.6, 0, 0.5); else quad(s0, s0 + 4.6, 0, 0.5);
        if (room > 24) { const s1 = s0 + dirS * 11; if (toward > 0) quad(s1, s1 - 3.2, 0.5, 1); else quad(s1, s1 + 3.2, 0.5, 1); }
      }
      if (e.c > 11) continue;
    }
    const lines = e.c <= 9 && !(e.ta > 0 && e.tb > 0 && e.len < 35);
    const two = !e.ow, lw = 0.15;
    const ca = e.cwa ? CWG + CW + 1.5 + 0.45 : 0, cb = e.cwb ? CWG + CW + 1.5 + 0.45 : 0;
    const t0 = e.ta + ca + (e.ta ? 0.5 : 0), t1 = e.len - e.tb - cb - (e.tb ? 0.5 : 0);
    // crosswalk bars + stop line at each marked junction mouth
    for (const [end, on] of [[0, e.cwa], [1, e.cwb]]) {
      if (!on) continue;
      const sA = end === 0 ? e.ta + CWG : e.len - e.tb - CWG - CW, sB = sA + CW;
      const w = hw(end === 0 ? sA : sB);
      const nb = Math.max(2, Math.floor((2 * w - 0.6) / 0.9));
      const o0 = -((nb - 1) * 0.9) / 2;
      for (let i = 0; i < nb; i++) ribbon(white, e, sA, sB, o0 + i * 0.9 - 0.225, o0 + i * 0.9 + 0.225, lift + 0.004, 1.5, null);
      // stop line on the approach (Japan drives on the left): traffic heading to the junction
      const toward = end === 1 ? 1 : -1;          // +1: travelling +s
      if (e.ow && toward < 0) continue;
      const sl = end === 0 ? sB + 1.5 : sA - 1.5 - 0.45;
      const lo = e.ow ? -w + 0.3 : (toward > 0 ? 0.1 : -w + 0.3), hi = e.ow ? w - 0.3 : (toward > 0 ? w - 0.3 : -0.1);
      // left of +s is +offset: +s traffic keeps to positive offsets, -s traffic to negative ones
      const [l2, h2] = [lo, hi];
      ribbon(white, e, sl, sl + 0.45, Math.min(l2, h2), Math.max(l2, h2), lift + 0.004, 1, null);
    }
    if (t1 - t0 < 2 || !lines) continue;
    {
      const eo = (sv) => hw(sv) - (e.c <= 8 ? 0.5 : 0.35);
      ribbon(white, e, t0, t1, (sv) => eo(sv) - lw / 2, (sv) => eo(sv) + lw / 2, lift, 6, null);
      ribbon(white, e, t0, t1, (sv) => -eo(sv) - lw / 2, (sv) => -eo(sv) + lw / 2, lift, 6, null);
    }
    // blue chevrons (矢羽根) marking the cyclists' strip along the kerb of the main roads
    if (two && e.c <= 8 && e.w >= 8 && t1 - t0 > 12) {
      for (const toward of [1, -1]) {
        for (let sv = t0 + 4; sv < t1 - 3; sv += 10) {
          const w = hw(sv), oc = toward > 0 ? w - 0.75 : -(w - 0.75);
          const P = (s2, o) => { const [x, n] = pointAt(e, s2), [nx, nn] = smoothNormal(e, s2); const X = x + nx * o, N2 = n + nn * o; return [X, W.height(X, N2) + lift + 0.005, -N2]; };
          const sF = sv + toward * 0.8, sB = sv - toward * 0.8;          // forward / back along travel
          const L = toward > 0 ? oc + 0.38 : oc - 0.38, R = toward > 0 ? oc - 0.38 : oc + 0.38;
          chev.quad(P(sB, L), P(sB, R), P(sF, R), P(sF, L), null, [[0, 0], [1, 0], [1, 1], [0, 1]]);
        }
      }
    }
    if (two && e.c <= 9) {
      if (e.c <= 6 && e.per >= 1) { for (const o of e.per >= 2 ? [-0.18, 0.18] : [0]) ribbon(yellow, e, t0, t1, o - 0.075, o + 0.075, lift, 6, null); }
      else dashed(white, e, 0, 0.15, 5, 5, lift, t0, t1);
    }
    const lanes = e.per;
    if (lanes > 1) {
      const span = two ? half - 0.45 : e.w - 0.9;
      const lwid = span / lanes;
      for (let l = 1; l < lanes; l++) {
        if (two) { dashed(white, e, (sv) => l * lwid * k(sv), 0.12, 5, 5, lift, t0, t1); dashed(white, e, (sv) => -l * lwid * k(sv), 0.12, 5, 5, lift, t0, t1); }
        else dashed(white, e, (sv) => (-span / 2 + l * lwid) * k(sv), 0.12, 5, 5, lift, t0, t1);
      }
    }
  }
  // mid-block crossings from OSM (away from junctions): snapped to the nearest edge, full road width
  for (const [xd, nd] of crossingsRaw || []) {
    const x = xd / 10, n = nd / 10;
    if (rt.junction(x, n, 14)) continue;
    let best = null, bd = 9;
    for (const e of ground) {
      if (e.c > 11) continue;
      for (let i = 0; i < e.p.length - 1; i++) {
        const [ax, an] = e.p[i], [bx, bn] = e.p[i + 1];
        if (Math.min(ax, bx) - 10 > x || Math.max(ax, bx) + 10 < x || Math.min(an, bn) - 10 > n || Math.max(an, bn) + 10 < n) continue;
        const dx = bx - ax, dn = bn - an, L2 = dx * dx + dn * dn || 1, t = Math.max(0, Math.min(1, ((x - ax) * dx + (n - an) * dn) / L2));
        const d = Math.hypot(x - ax - dx * t, n - an - dn * t);
        if (d < bd) { bd = d; best = { e, s: e.cum[i] + Math.sqrt(L2) * t }; }
      }
    }
    if (!best) continue;
    const { e, s: sc } = best, hw = hwAt(e);
    if (sc - CW / 2 < e.ta + 2 || sc + CW / 2 > e.len - e.tb - 2) continue;
    const w = hw(sc), nb = Math.max(2, Math.floor((2 * w - 0.6) / 0.9)), o0 = -((nb - 1) * 0.9) / 2;
    for (let i = 0; i < nb; i++) ribbon(white, e, sc - CW / 2, sc + CW / 2, o0 + i * 0.9 - 0.225, o0 + i * 0.9 + 0.225, lift + 0.004, 1.5, null);
  }
  // street-tree pits: dark soil square with a steel frame, flush with the footway
  for (const [x, n, ang] of pits) {
    const c = Math.cos(ang), sn = Math.sin(ang), y = W.height(x, n) + LIFT + 0.012;
    const P = (u, v) => [x + u * c - v * sn, y, -(n + u * sn + v * c)];
    dark.quad(P(-0.65, -0.55), P(0.65, -0.55), P(0.65, 0.55), P(-0.65, 0.55), null);
  }
  // markings on elevated decks
  for (const e of G.edges) {
    if (!e.up || e.len < 4) continue;
    const off = e.w / 2 - 0.5;
    ribbon(white, e, 0, e.len, off - 0.08, off + 0.08, 0.12, 6, null);
    ribbon(white, e, 0, e.len, -off - 0.08, -off + 0.08, 0.12, 6, null);
    if (e.per > 1) dashed(white, e, 0, 0.12, 6, 9, 0.12);
  }
  const grp = new THREE.Group();
  const mk = (strip, mat, order) => { if (!strip.pos.length) return; const m = new THREE.Mesh(strip.geometry(), mat); m.receiveShadow = true; m.renderOrder = order; grp.add(m); };
  const po = (f) => ({ polygonOffset: true, polygonOffsetFactor: f, polygonOffsetUnits: f * 2 });
  const snow = season === 3;
  mk(side, patchSurface(new THREE.MeshStandardMaterial({ color: SIDE[season], roughness: 0.95, ...po(-1) }), SIDEWALK_GLSL), 1);
  mk(kerb, patchSurface(new THREE.MeshStandardMaterial({ color: snow ? '#e6e9eb' : '#cfccc5', roughness: 0.9, ...po(-1) }), KERB_GLSL, false), 1);
  mk(asphalt, patchSurface(new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: snow ? 0.55 : 0.92, ...po(-2) }), ASPHALT_GLSL), 2);
  mk(dark, new THREE.MeshStandardMaterial({ color: '#2f3133', roughness: 0.6, metalness: 0.4, ...po(-4) }), 4);
  mk(tactile, new THREE.MeshStandardMaterial({ color: snow ? '#e8dcae' : '#cfae4a', roughness: 0.75, ...po(-3) }), 3);
  mk(white, patchSurface(new THREE.MeshStandardMaterial({ color: snow ? '#d9dcdf' : '#e8e8e2', roughness: 0.7, ...po(-3) }), PAINT_GLSL, false), 3);
  mk(yellow, patchSurface(new THREE.MeshStandardMaterial({ color: '#d9a43a', roughness: 0.7, ...po(-3) }), PAINT_GLSL, false), 3);
  if (marks.pos.length) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(marks.pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(marks.uv, 2));
    const nrm = new Float32Array(marks.pos.length); for (let i = 1; i < nrm.length; i += 3) nrm[i] = 1;
    g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: markTex(), color: snow ? '#d9dcdf' : '#ecece6', roughness: 0.7, alphaTest: 0.5, side: THREE.DoubleSide, ...po(-4) }));
    m.receiveShadow = true; m.renderOrder = 4; grp.add(m);
  }
  if (chev.pos.length) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(chev.pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(chev.uv, 2));
    const nrm = new Float32Array(chev.pos.length); for (let i = 1; i < nrm.length; i += 3) nrm[i] = 1;
    g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
    const cv = document.createElement('canvas'); cv.width = 64; cv.height = 128; const x = cv.getContext('2d');
    x.fillStyle = '#2f6fd0'; x.beginPath(); x.moveTo(0, 128); x.lineTo(32, 40); x.lineTo(64, 128); x.lineTo(64, 88); x.lineTo(32, 0); x.lineTo(0, 88); x.closePath(); x.fill();
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace;
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: t, roughness: 0.7, alphaTest: 0.5, side: THREE.DoubleSide, ...po(-4) }));
    m.receiveShadow = true; m.renderOrder = 4; grp.add(m);
  }
  return grp;
}
// "止まれ" (read near-to-far, glyph tops towards the junction) + inverted-triangle warning, white on clear
let _markTex = null;
function markTex() {
  if (_markTex) return _markTex;
  const cv = document.createElement('canvas'); cv.width = 512; cv.height = 1024;
  const x = cv.getContext('2d');
  x.fillStyle = '#fff'; x.textAlign = 'center'; x.textBaseline = 'middle';
  // left half: れ / ま / 止 from the top (far end = junction) down to the driver, stretched along the road
  x.save(); x.scale(1, 1.55);
  x.font = 'bold 225px "Hiragino Sans", "Noto Sans JP", "Yu Gothic", sans-serif';
  ['れ', 'ま', '止'].forEach((ch, i) => x.fillText(ch, 128, (110 + i * 216) / 1));
  x.restore();
  // right half: inverted triangle (apex towards the driver), double outline
  x.strokeStyle = '#fff'; x.lineJoin = 'miter';
  for (const [inset, lw] of [[20, 26], [70, 14]]) {
    x.lineWidth = lw; x.beginPath(); x.moveTo(256 + inset, 40 + inset * 0.6); x.lineTo(512 - inset, 40 + inset * 0.6); x.lineTo(384, 990 - inset * 1.6); x.closePath(); x.stroke();
  }
  _markTex = new THREE.CanvasTexture(cv); _markTex.colorSpace = THREE.SRGBColorSpace; _markTex.anisotropy = 8;
  return _markTex;
}

// ------------------------------------------------------------------ elevated decks
export function buildDecks(G) {
  const conc = new THREE.MeshStandardMaterial({ color: '#bdbab3', roughness: 0.9 });
  const asph = new THREE.MeshStandardMaterial({ color: '#55585d', roughness: 0.85, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 });
  const deck = new Strip(), top = new Strip(), piers = [];
  for (const e of G.edges) {
    if (!e.up || e.len < 1) continue;
    const hw = e.w / 2 + 0.6;
    ribbon(top, e, 0, e.len, -e.w / 2 - 0.2, e.w / 2 + 0.2, 0.03, 6, null);
    // girder: sides + underside
    const ss = resample(e, 0, e.len, 6);
    let prev = null;
    for (const s of ss) {
      const [x, n] = pointAt(e, s), [nx, nn] = smoothNormal(e, s);
      const g = W.height(x, n), el = roadY(e, s, x, n) - g;
      const L = [x + nx * hw, n + nn * hw], R = [x - nx * hw, n - nn * hw];
      const yt = g + el + 0.9, yb = g + el - 1.6;   // parapet top / girder bottom
      const cur = { Lt: [L[0], yt, -L[1]], Lb: [L[0], yb, -L[1]], Rt: [R[0], yt, -R[1]], Rb: [R[0], yb, -R[1]], Li: [L[0] - nx * 0.4, yt, -(L[1] - nn * 0.4)], Ri: [R[0] + nx * 0.4, yt, -(R[1] + nn * 0.4)], Lf: [L[0] - nx * 0.4, g + el, -(L[1] - nn * 0.4)], Rf: [R[0] + nx * 0.4, g + el, -(R[1] + nn * 0.4)] };
      if (prev && el > 1) {
        deck.quad(prev.Lb, cur.Lb, cur.Lt, prev.Lt);          // outer left
        deck.quad(cur.Rb, prev.Rb, prev.Rt, cur.Rt);          // outer right
        deck.quad(prev.Rb, cur.Rb, cur.Lb, prev.Lb);          // underside
        deck.quad(prev.Lt, cur.Lt, cur.Li, prev.Li);          // parapet tops
        deck.quad(cur.Rt, prev.Rt, prev.Ri, cur.Ri);
        deck.quad(prev.Li, cur.Li, cur.Lf, prev.Lf);          // parapet inner faces
        deck.quad(cur.Ri, prev.Ri, prev.Rf, cur.Rf);
      }
      prev = cur;
    }
    for (let s = 15; s < e.len; s += 32) {
      const [x, n, tx, tn] = pointAt(e, s), el = roadY(e, s, x, n) - W.height(x, n);
      if (el > 4) piers.push({ x, n, h: el - 1.6, ang: Math.atan2(tn, tx), w: e.w });
    }
  }
  const grp = new THREE.Group();
  const dm = new THREE.Mesh(deck.geometry(), conc); dm.castShadow = dm.receiveShadow = true; dm.material.side = THREE.DoubleSide; grp.add(dm);
  const tm = new THREE.Mesh(top.geometry(), asph); tm.receiveShadow = true; grp.add(tm);
  // T-shaped piers
  const col = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
  const pm = new THREE.InstancedMesh(col, conc, piers.length * 2);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), ax = new THREE.Vector3(0, 1, 0);
  piers.forEach((pr, i) => {
    const g = W.height(pr.x, pr.n);
    q.setFromAxisAngle(ax, pr.ang);
    p.set(pr.x, g - 0.5, -pr.n); s.set(2.2, pr.h - 1.2 + 0.5, 2.6); m.compose(p, q, s); pm.setMatrixAt(i * 2, m);
    p.set(pr.x, g + pr.h - 1.8, -pr.n); s.set(2.4, 1.8, pr.w * 0.8); m.compose(p, q, s); pm.setMatrixAt(i * 2 + 1, m);
  });
  pm.castShadow = pm.receiveShadow = true; grp.add(pm);
  return grp;
}

// ------------------------------------------------------------------ vehicle models
export function prof(pts, width, bevel = 0.05) {
  const sh = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)));
  const g = new THREE.ExtrudeGeometry(sh, { depth: width - 2 * bevel, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 1, curveSegments: 1 });
  g.translate(0, 0, -(width - 2 * bevel) / 2);
  g.deleteAttribute('uv');
  return g.index ? g.toNonIndexed() : g;
}
export function colorize(g, hex) {
  const c = new THREE.Color(hex), n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  if (g.attributes.uv) g.deleteAttribute('uv');
  return g.index ? g.toNonIndexed() : g;
}
export function wheels(xs, z, r, w) {
  const out = [];
  for (const x of xs) for (const sz of [-1, 1]) {
    const g = new THREE.CylinderGeometry(r, r, w, 8); g.rotateX(Math.PI / 2); g.translate(x, r, sz * z);
    out.push(colorize(g, '#1b1c1e'));
    const hub = new THREE.CylinderGeometry(r * 0.55, r * 0.55, w + 0.02, 6); hub.rotateX(Math.PI / 2); hub.translate(x, r, sz * z);
    out.push(colorize(hub, '#9a9ea3'));
  }
  return out;
}
const GLASS = '#1d2731';
export const VTYPES = [
  // sedan
  () => {
    const W = 1.76, L = 4.6;
    const body = prof([[-2.3, 0.26], [2.3, 0.26], [2.33, 0.62], [2.16, 0.8], [1.05, 0.88], [0.45, 1.38], [-0.95, 1.42], [-1.85, 0.97], [-2.3, 0.9]], W);
    const glass = colorize(prof([[1.0, 0.9], [0.47, 1.35], [-0.93, 1.39], [-1.8, 0.98]], W + 0.03, 0.02), GLASS);
    return { body, detail: mergeGeometries([glass, ...wheels([1.45, -1.45], W / 2 - 0.12, 0.32, 0.24)]), L, W, lf: 0.66, lr: 0.82 };
  },
  // kei car
  () => {
    const W = 1.48, L = 3.4;
    const body = prof([[-1.7, 0.24], [1.7, 0.24], [1.72, 0.66], [1.56, 0.86], [1.15, 0.96], [0.86, 1.68], [-1.6, 1.72], [-1.7, 1.6]], W);
    const glass = colorize(prof([[1.12, 0.98], [0.88, 1.6], [-1.55, 1.64], [-1.66, 1.02]], W + 0.03, 0.02), GLASS);
    return { body, detail: mergeGeometries([glass, ...wheels([1.12, -1.12], W / 2 - 0.1, 0.28, 0.2)]), L, W, lf: 0.7, lr: 0.9 };
  },
  // JPN taxi
  () => {
    const W = 1.7, L = 4.4;
    const body = prof([[-2.2, 0.24], [2.2, 0.24], [2.22, 0.7], [2.02, 0.86], [1.32, 0.96], [0.86, 1.66], [-2.0, 1.7], [-2.2, 1.45]], W);
    const glass = colorize(prof([[1.28, 0.98], [0.88, 1.6], [-1.96, 1.64], [-2.16, 1.02]], W + 0.03, 0.02), GLASS);
    const lamp = colorize(new THREE.BoxGeometry(0.5, 0.2, 0.28).translate(0.2, 1.82, 0), '#f2a33a');
    return { body, detail: mergeGeometries([glass, lamp, ...wheels([1.38, -1.38], W / 2 - 0.12, 0.31, 0.22)]), L, W, lf: 0.7, lr: 0.92 };
  },
  // Toei bus
  () => {
    const W = 2.49, L = 10.5;
    const body = prof([[-5.25, 0.32], [5.25, 0.32], [5.3, 2.85], [5.1, 3.1], [-5.15, 3.1], [-5.26, 2.95]], W, 0.08);
    const glass = colorize(prof([[5.33, 1.3], [5.33, 2.7], [-5.29, 2.7], [-5.29, 1.4]], W + 0.03, 0.02), GLASS);
    const band = colorize(prof([[5.32, 0.42], [5.32, 0.95], [-5.28, 0.95], [-5.28, 0.42]], W + 0.04, 0.02), '#2f8f5b');
    const roof = colorize(new THREE.BoxGeometry(3, 0.3, 1.6).translate(-1, 3.22, 0), '#c9ccce');
    return { body, detail: mergeGeometries([glass, band, roof, ...wheels([3.2, -2.6], W / 2 - 0.2, 0.5, 0.3)]), L, W, lf: 0.8, lr: 1.0 };
  },
  // box truck
  () => {
    const W = 2.2, L = 6.6;
    const body = prof([[1.55, 0.4], [3.3, 0.4], [3.33, 1.05], [3.15, 2.3], [2.7, 2.55], [1.55, 2.55]], W);
    const glass = colorize(prof([[3.17, 1.4], [3.0, 2.26], [2.68, 2.46], [2.55, 1.4]], W + 0.03, 0.02), GLASS);
    const box = colorize(new THREE.BoxGeometry(4.7, 2.5, W + 0.04).translate(-0.85, 0.65 + 1.25, 0), '#ecebe6');
    const chassis = colorize(new THREE.BoxGeometry(6.4, 0.35, W - 0.4).translate(0, 0.5, 0), '#2a2b2d');
    return { body, detail: mergeGeometries([glass, box, chassis, ...wheels([2.4, -1.6, -2.6], W / 2 - 0.2, 0.45, 0.3)]), L, W, lf: 0.85, lr: 1.0 };
  },
];
const BODY_PAL = [
  ['#f1f1ee', '#f1f1ee', '#f1f1ee', '#1b1c1f', '#1b1c1f', '#a5aaaf', '#a5aaaf', '#6c7177', '#26324d', '#7d1f24', '#e7e2d6', '#3d4a3c'],
  ['#f1f1ee', '#f2e8c9', '#e9eef0', '#ad2f3a', '#2f6fa6', '#f0c33c', '#a5aaaf', '#1b1c1f', '#e88a9a', '#7fb8a8'],
  ['#1f2944', '#1f2944', '#1f2944', '#1f2944', '#1f2944', '#1f2944', '#e7b62b', '#2c6e47', '#f1f1ee'],
  ['#f3f3f0'],
  ['#f1f1ee', '#2f5aa8', '#1d7a43', '#e3e3e0', '#c33b31'],
];

// ------------------------------------------------------------------ traffic simulation on the graph
const VMAX = [17, 14, 14, 11, 13, 10, 11, 9, 9, 8, 6, 5.5, 4];
const DENS = [45, 60, 38, 60, 40, 60, 55, 70, 90, 90, 240, 320, 9999];
export class Traffic {
  constructor(G) {
    this.G = G; this.rng = W.rng(5); const R = this.rng;
    this.drive = G.edges.filter((e) => e.c <= 11 && e.len > 1);
    // boundary entries: edges starting at a map-edge node with inward travel allowed
    const edgeNode = (k) => { const [x, n] = G.nodes[k]; return Math.abs(x) > W.HALF - 2 || Math.abs(n) > W.HALF - 2; };
    this.entries = [];
    for (const e of this.drive) {
      if (edgeNode(e.a) && e.ow !== -1) this.entries.push([e.id, 1]);
      if (edgeNode(e.b) && e.ow !== 1) this.entries.push([e.id, -1]);
    }
    this.isEdgeNode = edgeNode;
    // spawn
    const cars = [];
    for (const e of this.drive) {
      const dirs = e.ow === 1 ? [1] : e.ow === -1 ? [-1] : [1, -1];
      for (const dir of dirs) for (let l = 0; l < e.per; l++) {
        const gap = DENS[e.c];
        for (let s = R() * gap; s < e.len - 3; s += gap * (0.5 + R())) {
          let type = 0; const r = R();
          if (e.c <= 9) type = r < 0.42 ? 0 : r < 0.56 ? 1 : r < 0.8 ? 2 : r < 0.9 ? 4 : e.c <= 7 && e.c >= 2 ? 3 : 0;
          else type = r < 0.5 ? 1 : r < 0.85 ? 0 : 2;
          if (e.up && type === 3) type = 0;
          cars.push({ e: e.id, dir, lane: l, s: dir > 0 ? s : e.len - s, v: 0, type, seed: R(), hidden: false, wait: 0 });
        }
      }
    }
    this.cars = cars;
    // meshes per type
    this.models = VTYPES.map((f) => f());
    this.byType = this.models.map(() => []);
    cars.forEach((c) => { c.k = this.byType[c.type].length; this.byType[c.type].push(c); });
    const bodyMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.35, metalness: 0.35 });
    const detMat = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.3, metalness: 0.2 });
    this.group = new THREE.Group();
    this.meshes = this.models.map((m, t) => {
      const n = Math.max(1, this.byType[t].length);
      const body = new THREE.InstancedMesh(m.body, bodyMat, n), det = new THREE.InstancedMesh(m.detail, detMat, n);
      const c = new THREE.Color();
      this.byType[t].forEach((car, i) => { const pal = BODY_PAL[t]; body.setColorAt(i, c.set(pal[Math.floor(car.seed * pal.length) % pal.length])); });
      body.count = det.count = this.byType[t].length;
      body.castShadow = det.castShadow = true;
      body.frustumCulled = det.frustumCulled = false;
      this.group.add(body, det);
      return { body, det };
    });
    // head / tail lights
    this.lights = new THREE.InstancedMesh(new THREE.BoxGeometry(0.16, 0.3, 0.5), new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }), cars.length * 4);
    this.lights.frustumCulled = false;
    const c = new THREE.Color();
    cars.forEach((_, i) => { for (let j = 0; j < 4; j++) this.lights.setColorAt(i * 4 + j, j < 2 ? c.setRGB(4.5, 4.1, 3.4) : c.setRGB(3.6, 0.15, 0.08)); });
    this.group.add(this.lights);
    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._p = new THREE.Vector3(); this._s = new THREE.Vector3(1, 1, 1); this._e = new THREE.Euler(); this._o = new THREE.Vector3();
    this.update(0);
  }
  laneOffset(e, dir, lane) {
    if (e.ow) { const lw = Math.min(3.3, (e.w - 0.9) / e.per); return (lane - (e.per - 1) / 2) * lw; }
    const lw = Math.min(3.3, Math.max(1.3, (e.w / 2 - 0.45) / e.per));
    return (lane + 0.5) * lw;
  }
  pickNext(car, e) {
    const G = this.G, node = car.dir > 0 ? e.b : e.a;
    const [, , tx, tn] = pointAt(e, car.dir > 0 ? e.len : 0);
    const hin = Math.atan2(tn * car.dir, tx * car.dir);
    const opts = [];
    for (const { e: id, end } of G.adj[node]) {
      if (id === e.id) continue;
      const E = G.edges[id];
      if (E.c > 11 || E.len < 1) continue;
      const dir = end === 0 ? 1 : -1;
      if ((dir > 0 && E.ow === -1) || (dir < 0 && E.ow === 1)) continue;
      const [, , ux, un] = pointAt(E, end === 0 ? 0 : E.len);
      let turn = Math.atan2(un * dir, ux * dir) - hin;
      while (turn > Math.PI) turn -= 2 * Math.PI; while (turn < -Math.PI) turn += 2 * Math.PI;
      let w = Math.exp(-(turn * turn) / 0.7) + 0.08;
      if (Math.abs(turn) > 2.7) w *= 0.01;
      if (E.c >= 10 && e.c < 10) w *= 0.25;
      if (E.up !== e.up) w *= 0.6;
      opts.push([w, id, dir]);
    }
    if (!opts.length) return null;
    let tot = 0; for (const o of opts) tot += o[0];
    let r = this.rng() * tot;
    for (const o of opts) { r -= o[0]; if (r <= 0) return o; }
    return opts[opts.length - 1];
  }
  respawn(car) {
    if (!this.entries.length) return;
    const [id, dir] = this.entries[Math.floor(this.rng() * this.entries.length)];
    const e = this.G.edges[id];
    car.e = id; car.dir = dir; car.lane = Math.floor(this.rng() * e.per); car.s = dir > 0 ? 0 : e.len; car.v = VMAX[e.c] * 0.6;
  }
  update(dt) {
    const G = this.G, cars = this.cars;
    // car following within (edge, dir, lane)
    const groups = new Map();
    for (const c of cars) { const k = c.e * 64 + (c.dir > 0 ? 32 : 0) + c.lane; let g = groups.get(k); if (!g) groups.set(k, (g = [])); g.push(c); }
    for (const g of groups.values()) {
      g.sort((a, b) => a.s * a.dir - b.s * b.dir);
      for (let i = 0; i < g.length; i++) {
        const c = g[i], e = G.edges[c.e], vmax = VMAX[e.c] * (0.85 + c.seed * 0.3);
        const L = this.models[c.type].L;
        let target = vmax;
        if (i < g.length - 1) {
          const lead = g[i + 1], gap = (lead.s - c.s) * c.dir - (L + this.models[lead.type].L) / 2;
          target = Math.min(target, Math.max(0, (gap - 3) * 0.9));
        }
        // slow for sharp turns ahead / end of edge
        const rem = c.dir > 0 ? e.len - c.s : c.s;
        if (rem < 14) target = Math.min(target, 4 + rem * 0.6);
        c.v += Math.max(-6 * dt, Math.min(2.5 * dt, target - c.v));
      }
    }
    const { _m: m, _q: q, _p: p, _s: s, _e: eul, _o: o } = this;
    const counts = this.models.map(() => 0);
    for (let i = 0; i < cars.length; i++) {
      const c = cars[i];
      let e = G.edges[c.e];
      c.s += c.v * dt * c.dir;
      let guard = 0;
      while ((c.dir > 0 ? c.s > e.len : c.s < 0) && guard++ < 4) {
        const over = c.dir > 0 ? c.s - e.len : -c.s;
        const node = c.dir > 0 ? e.b : e.a;
        const nx = this.pickNext(c, e);
        if (!nx) {
          if (this.isEdgeNode(node) || e.ow) { this.respawn(c); e = G.edges[c.e]; break; }
          c.dir = -c.dir; c.s = c.dir > 0 ? over : e.len - over; break;   // U-turn at a dead end
        }
        const [, id, dir] = nx;
        e = G.edges[id]; c.e = id; c.dir = dir; c.lane = Math.min(c.lane, e.per - 1);
        c.s = dir > 0 ? over : e.len - over;
      }
      const model = this.models[c.type];
      const [x0, n0, tx, tn] = pointAt(e, c.s);
      const off = this.laneOffset(e, c.dir, c.lane);
      const lx = -tn * c.dir, ln = tx * c.dir;       // left of travel direction
      const x = x0 + lx * off, n = n0 + ln * off;
      const hx = tx * c.dir, hn = tn * c.dir;
      const half = model.L / 2;
      const yf = roadY(e, Math.max(0, Math.min(e.len, c.s + c.dir * half)), x + hx * half, n + hn * half);
      const yb = roadY(e, Math.max(0, Math.min(e.len, c.s - c.dir * half)), x - hx * half, n - hn * half);
      const y = (yf + yb) / 2 + 0.17;
      const pitch = Math.atan2(yf - yb, model.L);
      eul.set(0, Math.atan2(hn, hx), pitch, 'YZX'); q.setFromEuler(eul);
      p.set(x, y, -n);
      const hide = e.tunnel;
      s.setScalar(hide ? 0 : 1);
      m.compose(p, q, s);
      const k = c.k;
      this.meshes[c.type].body.setMatrixAt(k, m); this.meshes[c.type].det.setMatrixAt(k, m);
      // lights
      const pts = [[half, model.lf, model.W / 2 - 0.28], [half, model.lf, -model.W / 2 + 0.28], [-half, model.lr, model.W / 2 - 0.25], [-half, model.lr, -model.W / 2 + 0.25]];
      for (let j = 0; j < 4; j++) { o.set(pts[j][0], pts[j][1], pts[j][2]).applyQuaternion(q).add(p); m.compose(o, q, s); this.lights.setMatrixAt(i * 4 + j, m); }
      counts[c.type]++;
    }
    for (const mm of this.meshes) { mm.body.instanceMatrix.needsUpdate = true; mm.det.instanceMatrix.needsUpdate = true; }
    this.lights.instanceMatrix.needsUpdate = true;
  }
}

// ------------------------------------------------------------------ river water surface (flat, below the DEM channel walls)
export function buildRiver(river, season) {
  const pts = [];
  // resample every 4 m
  for (let i = 0; i < river.length - 1; i++) {
    const [ax, an] = river[i], [bx, bn] = river[i + 1], L = Math.hypot(bx - ax, bn - an), k = Math.max(1, Math.ceil(L / 4));
    for (let j = 0; j < k; j++) pts.push([ax + ((bx - ax) * j) / k, an + ((bn - an) * j) / k]);
  }
  pts.push(river[river.length - 1]);
  // keep only the stretch inside the diorama
  const lim = W.HALF - 9;
  for (let i = pts.length - 1; i >= 0; i--) if (Math.abs(pts[i][0]) > lim || Math.abs(pts[i][1]) > lim) pts.splice(i, 1);
  // water level: lowest ground across the channel, smoothed
  const lvl = pts.map(([x, n], i) => {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
    let tx = b[0] - a[0], tn = b[1] - a[1]; const L = Math.hypot(tx, tn) || 1; tx /= L; tn /= L;
    let m = Infinity; for (let o = -6; o <= 6; o += 2) m = Math.min(m, W.height(x - tn * o, n + tx * o));
    return m;
  });
  const sm = lvl.map((_, i) => { let s = 0, c = 0; for (let j = i - 12; j <= i + 12; j++) if (j >= 0 && j < lvl.length) { s += lvl[j]; c++; } return s / c; });
  const pos = [];
  let prev = null;
  pts.forEach(([x, n], i) => {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
    let tx = b[0] - a[0], tn = b[1] - a[1]; const L = Math.hypot(tx, tn) || 1; tx /= L; tn /= L;
    const y = Math.min(sm[i], lvl[i] + 0.6) + 0.35, w = 7.5;
    const cur = [[x - tn * w, y, -(n + tx * w)], [x + tn * w, y, -(n - tx * w)]];
    if (prev) for (const v of [prev[1], cur[1], cur[0], prev[1], cur[0], prev[0]]) pos.push(...v);
    prev = cur;
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: season === 3 ? '#4d6c73' : '#3f6e77', roughness: 0.2, metalness: 0.2, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }));
  m.receiveShadow = true;
  return m;
}

// ------------------------------------------------------------------ street distance field (Namsan-style)
// One RGBA8 texture over the 2 x 2 km map, read by the terrain shader:
//  R: signed distance to the carriageway edge (m, <0 on the road), 128 + 16·d, clamped to ±8 m.
//     Roads are a union of capsules; where two different street chains meet, a smooth union
//     rounds the concave corners into kerb radii (no overlaps, no gaps, by construction).
//  G: distance to the second-nearest street (same encoding)
//  B: footway width of the nearest street (m · 20)       A: junction mask (inside two streets)
// Self-contained (runs on a worker). edges: [{p, w, c, up, tunnel, len}] indexed by id; adj: node -> edge ids.
export function roadField(edges, nodes, adj, N) {
  const HALF = 1000, tx = (2 * HALF) / N, BAND = 8;
  const ok = (E) => !E.up && !(E.tunnel && E.len >= 80) && E.len > 0.5 && E.c <= 12;
  const SIDEW = (E) => (E.c <= 8 ? 2.6 : 0);
  // chains: edges joined through simple (degree-2) nodes share an id, so a smooth union is applied
  // only between different streets, never at a plain bend or way split
  const par = new Int32Array(edges.length).map((_, i) => i);
  const find = (i) => { while (par[i] !== i) { par[i] = par[par[i]]; i = par[i]; } return i; };
  nodes.forEach((_, k) => {
    const inc = adj[k].filter((e) => ok(edges[e]));
    if (inc.length === 2) { const a = find(inc[0]), b = find(inc[1]); if (a !== b) par[a] = b; }
  });
  // junction ends. At a node with 3+ streets the straightest pair of arms (the through street) joins one
  // chain, so its two halves are a plain union and the corner smooth-min never runs between them (that
  // bulged the far kerb of every T into a round lobe). Every other arm is cut along the through street's
  // centreline: its strip is run on past the node and clipped to its own side of that line, so neither its
  // end cap nor an oblique corner pokes out beyond the far kerb. With no through pair (Y forks) an arm is
  // cut square at the node; an arm next to a gap wider than a half turn keeps its round cap (no notch).
  const cut = [];   // per edge end: [edge, end, node x, node n, cut normal x, n, extension, clip radius]
  nodes.forEach(([x, n], k) => {
    const inc = adj[k].filter((e) => ok(edges[e]));
    if (inc.length < 3) return;
    const arms = [];
    for (const ei of new Set(inc)) {   // a loop edge is listed twice; both its ends are found below
      const p = edges[ei].p, L = p.length;
      for (const end of [0, 1]) {
        const q0 = end ? p[L - 1] : p[0];
        if (Math.abs(q0[0] - x) > 0.05 || Math.abs(q0[1] - n) > 0.05) continue;
        // heading out of the node, over the first ~5 m of the polyline
        let acc = 0, ux = 0, un = 0;
        for (let s = 1; s < L; s++) {
          const a = end ? p[L - s] : p[s - 1], b = end ? p[L - 1 - s] : p[s];
          ux = b[0] - x; un = b[1] - n;
          acc += Math.hypot(b[0] - a[0], b[1] - a[1]);
          if (acc >= 5) break;
        }
        const l = Math.hypot(ux, un); if (l < 1e-6) continue;
        arms.push({ ei, end, ux: ux / l, un: un / l, hw: edges[ei].w / 2, ang: Math.atan2(un, ux), pair: -1 });
      }
    }
    if (arms.length < 3) return;
    let best = -1, ba = -1, bb = -1;
    for (let a = 0; a < arms.length; a++) for (let b = a + 1; b < arms.length; b++) {
      const A = arms[a], B = arms[b];
      if (A.ei === B.ei) continue;
      const dot = A.ux * B.ux + A.un * B.un;
      if (dot > -0.7) continue;
      const sc = -dot - 0.3 * Math.abs(A.hw - B.hw) / Math.max(A.hw, B.hw);
      if (sc > best) { best = sc; ba = a; bb = b; }
    }
    let tx0 = 0, tn0 = 0, hwT = 0;
    if (ba >= 0) {
      const A = arms[ba], B = arms[bb];
      arms[ba].pair = arms[bb].pair = 1;
      const ra = find(A.ei), rb = find(B.ei); if (ra !== rb) par[ra] = rb;
      tx0 = A.ux - B.ux; tn0 = A.un - B.un; const l = Math.hypot(tx0, tn0); tx0 /= l; tn0 /= l;
      hwT = Math.max(A.hw, B.hw);
      // a second straight pair (4-way crossing) also stays round-capped and joins its own chain
      let b2 = -1, p1 = -1, p2 = -1;
      for (let a = 0; a < arms.length; a++) for (let b = a + 1; b < arms.length; b++) {
        const P = arms[a], Q = arms[b];
        if (P.pair > 0 || Q.pair > 0 || P.ei === Q.ei) continue;
        const dot = P.ux * Q.ux + P.un * Q.un;
        if (dot > -0.7) continue;
        if (-dot > b2) { b2 = -dot; p1 = a; p2 = b; }
      }
      if (p1 >= 0) { arms[p1].pair = arms[p2].pair = 1; const r1 = find(arms[p1].ei), r2 = find(arms[p2].ei); if (r1 !== r2) par[r1] = r2; }
    }
    const sorted = arms.map((A) => A.ang).sort((p, q) => p - q);
    const gapOK = (ang) => {
      const i = sorted.indexOf(ang), m = sorted.length;
      const prev = i > 0 ? ang - sorted[i - 1] : ang - sorted[m - 1] + 2 * Math.PI;
      const next = i < m - 1 ? sorted[i + 1] - ang : sorted[0] + 2 * Math.PI - ang;
      return prev < 3.3 && next < 3.3;
    };
    for (const A of arms) {
      if (A.pair > 0) continue;
      if (ba >= 0) {
        let nx = -tn0, nn = tx0; if (nx * A.ux + nn * A.un < 0) { nx = -nx; nn = -nn; }
        const c = nx * A.ux + nn * A.un;
        if (c > 0.35) { const ext = A.hw * Math.sqrt(1 - c * c) / c + 0.3; cut.push([A.ei, A.end, x, n, nx, nn, ext, ext + A.hw + hwT + 1]); continue; }
      }
      if (gapOK(A.ang)) cut.push([A.ei, A.end, x, n, A.ux, A.un, 0, A.hw + 2]);
    }
  });
  const cuts = new Map();
  for (const c of cut) { if (!cuts.has(c[0])) cuts.set(c[0], []); cuts.get(c[0]).push(c); }
  const d1 = new Float32Array(N * N).fill(BAND), d2 = new Float32Array(N * N).fill(BAND);
  const c1 = new Int32Array(N * N).fill(-1), sw = new Float32Array(N * N);
  for (let ei = 0; ei < edges.length; ei++) {
    const e = edges[ei];
    if (!ok(e)) continue;
    const hw = e.w / 2, ch = find(ei), swe = SIDEW(e), R = hw + BAND, R2 = R * R;
    const ec = cuts.get(ei) || null, last = e.p.length - 2;
    let c0 = null, c1e = null;
    if (ec) for (const c of ec) { if (c[1] === 0) c0 = c; else c1e = c; }
    const acc = [0]; for (let s = 0; s <= last; s++) acc.push(acc[s] + Math.hypot(e.p[s + 1][0] - e.p[s][0], e.p[s + 1][1] - e.p[s][1]));
    for (let s = 0; s <= last; s++) {
      // a cut only clips the segments near its own end (a loop edge has both ends at one node)
      const sc0 = c0 && acc[s] < c0[7] ? c0 : null, sc1 = c1e && acc[last + 1] - acc[s + 1] < c1e[7] ? c1e : null;
      let [ax, an] = e.p[s], [bx, bn] = e.p[s + 1];
      // a cut end runs on past its node (flat, square end) and is then clipped by the half-plane below
      const lo = s === 0 ? c0 : null, hi = s === last ? c1e : null;
      { const sl = Math.hypot(bx - ax, bn - an) || 1e-9, ux = (bx - ax) / sl, un = (bn - an) / sl;
        if (lo) { ax -= ux * lo[6]; an -= un * lo[6]; }
        if (hi) { bx += ux * hi[6]; bn += un * hi[6]; } }
      const dx = bx - ax, dn = bn - an, L2 = dx * dx + dn * dn || 1e-9, L = Math.sqrt(L2);
      const i0 = Math.max(0, Math.floor((Math.min(ax, bx) - R + HALF) / tx)), i1 = Math.min(N - 1, Math.ceil((Math.max(ax, bx) + R + HALF) / tx));
      const j0 = Math.max(0, Math.floor((Math.min(an, bn) - R + HALF) / tx)), j1 = Math.min(N - 1, Math.ceil((Math.max(an, bn) + R + HALF) / tx));
      for (let j = j0; j <= j1; j++) {
        const n = -HALF + (j + 0.5) * tx;
        for (let i = i0; i <= i1; i++) {
          const x = -HALF + (i + 0.5) * tx;
          const tr = ((x - ax) * dx + (n - an) * dn) / L2, t = tr < 0 ? 0 : tr > 1 ? 1 : tr;
          const qx = x - ax - dx * t, qn = n - an - dn * t, q2 = qx * qx + qn * qn;
          if (q2 >= R2) continue;
          let d;
          if ((tr < 0 && lo) || (tr > 1 && hi)) {
            const ov = (tr < 0 ? -tr : tr - 1) * L, pp = Math.abs((x - ax) * dn - (n - an) * dx) / L - hw;
            d = pp > 0 ? Math.sqrt(ov * ov + pp * pp) : ov;
          } else d = Math.sqrt(q2) - hw;
          if (sc0) { const ox = x - sc0[2], on = n - sc0[3]; if (ox * ox + on * on < sc0[7] * sc0[7]) { const hp = -(ox * sc0[4] + on * sc0[5]); if (hp > d) d = hp; } }
          if (sc1) { const ox = x - sc1[2], on = n - sc1[3]; if (ox * ox + on * on < sc1[7] * sc1[7]) { const hp = -(ox * sc1[4] + on * sc1[5]); if (hp > d) d = hp; } }
          const k = j * N + i;
          if (d < d1[k]) { if (c1[k] !== ch) d2[k] = d1[k]; d1[k] = d; c1[k] = ch; sw[k] = swe; }
          else if (c1[k] !== ch && d < d2[k]) d2[k] = d;
        }
      }
    }
  }
  // junction zones: corner rounding is applied only around real junctions, never along two
  // carriageways that merely run side by side (divided roads, parallel service lanes)
  // the corner radius follows the narrower street: a 4 m alley gets a tight kerb return, an avenue a wide one
  // (a fixed radius bulged small junctions into round blobs)
  // (on the far side the box stops short of the gutter, so the kerb line runs through unbroken)
  // jm: the junction box (overlap of the arms around the node) for the darker junction asphalt; with the through
  // street now one chain the second-nearest distance no longer covers its far half
  const jz = new Float32Array(N * N), jk = new Float32Array(N * N), jm = new Uint8Array(N * N);
  nodes.forEach(([x, n], k) => {
    const inc = adj[k].filter((e) => ok(edges[e]));
    if (inc.length < 3 || new Set(inc.map((e) => find(e))).size < 2) return;
    let r = 0, hmin = 1e9; for (const e of inc) { r = Math.max(r, edges[e].w / 2); hmin = Math.min(hmin, edges[e].w / 2); }
    const Kn = Math.max(1.0, Math.min(6, Math.max(hmin * 0.8, r * 0.5)));
    const rb = r + 0.4; r += 2 + Kn; const fade = 2 + Kn * 0.5, R2 = r + fade;
    const i0 = Math.max(0, Math.floor((x - R2 + HALF) / tx)), i1 = Math.min(N - 1, Math.ceil((x + R2 + HALF) / tx));
    const j0 = Math.max(0, Math.floor((n - R2 + HALF) / tx)), j1 = Math.min(N - 1, Math.ceil((n + R2 + HALF) / tx));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const ux = -HALF + (i + 0.5) * tx - x, un = -HALF + (j + 0.5) * tx - n, dd = Math.sqrt(ux * ux + un * un);
      const w = 1 - Math.min(1, Math.max(0, (dd - r) / fade));
      const q = j * N + i; if (w > jz[q]) { jz[q] = w; jk[q] = Kn; }
      if (dd < rb) jm[q] = 1;
    }
  });
  const out = new Uint8Array(N * N * 4);
  for (let k = 0; k < N * N; k++) {
    const a = d1[k], b = d2[k], K = jk[k] * jz[k] + 1e-6;
    // polynomial smooth-min between the two nearest different streets -> rounded junction corners
    const h = Math.max(K - Math.abs(a - b), 0) / K;
    const d = Math.min(a, b) - h * h * K * 0.25;
    out[k * 4] = Math.max(0, Math.min(255, Math.round(128 + d * 16)));
    out[k * 4 + 1] = Math.max(0, Math.min(255, Math.round(128 + b * 16)));   // distance to the next street (islands, medians)
    out[k * 4 + 2] = Math.max(0, Math.min(255, Math.round(sw[k] * 20)));
    out[k * 4 + 3] = (b < 0.4 || (jm[k] && d < -0.6)) && jz[k] > 0.5 ? 255 : 0;
  }
  return out;
}
export const roadArgs = (G, N) => [G.edges.map((e) => ({ p: e.p, w: e.w, c: e.c, up: e.up, tunnel: e.tunnel, len: e.len })), G.nodes.map((q) => [q[0], q[1]]), G.adj.map((l) => l.map((q) => q.e)), N];
export function roadTex(out, N) {
  const tex = new THREE.DataTexture(out, N, N, THREE.RGBAFormat);
  tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearMipmapLinearFilter; tex.generateMipmaps = true;
  tex.colorSpace = THREE.NoColorSpace; tex.needsUpdate = true;
  return tex;
}
