import * as THREE from 'three';
import * as W from './world.js';

// Terrain grading (stage 1). The survey DEM is a 5 m grid that knows nothing about streets or lots, so
// buildings on a slope were buried on the uphill side and streets followed every bump. Here, before
// anything is placed, the ground is re-made the way a city is built:
//   1. streets get a smooth longitudinal profile and a level cross-section (node heights shared at junctions)
//   2. every building gets a level pad at its street-front height (or its own ground if it has no street)
//      with a 2 m apron around it
//   3. where a pad or a street sits more than ~1 m above / below the natural ground next to it, a retaining
//      wall (擁壁) takes the step instead of a grass slope; the ground behind it keeps its own height
//   4. everything else relaxes smoothly between these constraints (screened membrane) towards the DEM
// The result replaces the height field, so every W.height() caller (roads, trees, poles, props, landmarks)
// stands on the graded ground automatically.
const HALF = W.HALF;
export const GN = 800;                     // cells per side (2.5 m)
const CELL = (2 * HALF) / GN, NV = GN + 1;
const idx = (i, j) => j * NV + i;
const toI = (x) => (x + HALF) / CELL, toJ = (n) => (n + HALF) / CELL;
const xOf = (i) => i * CELL - HALF, nOf = (j) => j * CELL - HALF;

function sampler(A) {
  return (x, n) => {
    let u = toI(x), v = toJ(n);
    u = Math.min(GN - 1e-4, Math.max(0, u)); v = Math.min(GN - 1e-4, Math.max(0, v));
    const i = u | 0, j = v | 0, fu = u - i, fv = v - j, k = idx(i, j);
    return (A[k] * (1 - fu) + A[k + 1] * fu) * (1 - fv) + (A[k + NV] * (1 - fu) + A[k + NV + 1] * fu) * fv;
  };
}
function blur(A, passes) {
  const B = new Float32Array(A.length);
  for (let p = 0; p < passes; p++) {
    for (let j = 0; j < NV; j++) for (let i = 0; i < NV; i++) { const a = A[idx(Math.max(0, i - 1), j)], b = A[idx(i, j)], c = A[idx(Math.min(GN, i + 1), j)]; B[idx(i, j)] = (a + 2 * b + c) / 4; }
    for (let j = 0; j < NV; j++) for (let i = 0; i < NV; i++) { const a = B[idx(i, Math.max(0, j - 1))], b = B[idx(i, j)], c = B[idx(i, Math.min(GN, j + 1))]; A[idx(i, j)] = (a + 2 * b + c) / 4; }
  }
}
function inPoly(x, n, p) {
  let c = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i][1] > n) !== (p[j][1] > n) && x < ((p[j][0] - p[i][0]) * (n - p[i][1])) / (p[j][1] - p[i][1]) + p[i][0]) c = !c;
  return c;
}
function segDist(x, n, ax, an, bx, bn) {
  const dx = bx - ax, dn = bn - an, l2 = dx * dx + dn * dn || 1e-9;
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (n - an) * dn) / l2));
  return [Math.hypot(x - ax - dx * t, n - an - dn * t), t];
}

// zone: (x, n) => true where grading applies (pilot), or null for everywhere
export function gradeTerrain(G, meta, zone, blocked) {
  const t0 = performance.now();
  const H0 = new Float32Array(NV * NV);
  for (let j = 0; j < NV; j++) for (let i = 0; i < NV; i++) H0[idx(i, j)] = W.height(xOf(i), nOf(j));
  blur(H0, 2);
  const h0 = sampler(H0);
  const T = new Float32Array(NV * NV), PR = new Uint8Array(NV * NV), DS = new Float32Array(NV * NV).fill(1e9);
  const put = (k, h, pr, d) => { if (pr > PR[k] || (pr === PR[k] && d < DS[k])) { T[k] = h; PR[k] = pr; DS[k] = d; } };
  const Z = zone || (() => true);
  const walls = [];

  // ---- 1. street profiles
  const ok = (E) => !E.up && !E.tunnel && E.c <= 12 && E.len > 0.5;
  const prof = new Map();
  const SIG = (E) => (E.c <= 4 ? 14 : E.c <= 8 ? 9 : 6);
  for (const E of G.edges) {
    if (!ok(E)) continue;
    const n = Math.max(2, Math.ceil(E.len / 2.5) + 1), S = [], P = [], H = [];
    for (let k = 0; k < n; k++) {
      const s = (E.len * k) / (n - 1); S.push(s);
      let q = 0; while (q < E.cum.length - 2 && E.cum[q + 1] < s) q++;
      const L = E.cum[q + 1] - E.cum[q] || 1, t = (s - E.cum[q]) / L;
      const x = E.p[q][0] + (E.p[q + 1][0] - E.p[q][0]) * t, nn = E.p[q][1] + (E.p[q + 1][1] - E.p[q][1]) * t;
      P.push([x, nn]); H.push(h0(x, nn));
    }
    // gaussian along the street (ends mirrored)
    const sg = SIG(E), w = Math.ceil((2 * sg) / 2.5), out = new Float32Array(n);
    for (let k = 0; k < n; k++) { let a = 0, b = 0; for (let d = -w; d <= w; d++) { let m = k + d; if (m < 0) m = -m; if (m >= n) m = 2 * (n - 1) - m; m = Math.max(0, Math.min(n - 1, m)); const g = Math.exp(-0.5 * ((d * 2.5) / sg) ** 2); a += g * H[m]; b += g; } out[k] = a / b; }
    prof.set(E, { S, P, H: out });
  }
  // shared junction heights: average of the incident profile ends, then each profile is bent to meet them
  const nodeH = new Float32Array(G.nodes.length), nodeC = new Float32Array(G.nodes.length);
  for (const [E, R] of prof) { nodeH[E.a] += R.H[0]; nodeC[E.a]++; nodeH[E.b] += R.H[R.H.length - 1]; nodeC[E.b]++; }
  for (let k = 0; k < nodeH.length; k++) if (nodeC[k]) nodeH[k] /= nodeC[k];
  for (const [E, R] of prof) {
    const n = R.H.length, da = nodeH[E.a] - R.H[0], db = nodeH[E.b] - R.H[n - 1];
    for (let k = 0; k < n; k++) { const t = k / (n - 1); R.H[k] += da * (1 - t) + db * t; }
  }
  const SIDE = (E) => (E.c <= 8 ? 2.6 : 0.4);
  for (const [E, R] of prof) {
    const rc = E.w / 2, rf = rc + SIDE(E), rr = rf + 0.6;
    for (let k = 0; k < R.P.length - 1; k++) {
      const [ax, an] = R.P[k], [bx, bn] = R.P[k + 1], ha = R.H[k], hb = R.H[k + 1];
      if (!Z((ax + bx) / 2, (an + bn) / 2)) continue;
      const i0 = Math.max(0, Math.floor(toI(Math.min(ax, bx) - rr))), i1 = Math.min(GN, Math.ceil(toI(Math.max(ax, bx) + rr)));
      const j0 = Math.max(0, Math.floor(toJ(Math.min(an, bn) - rr))), j1 = Math.min(GN, Math.ceil(toJ(Math.max(an, bn) + rr)));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const [d, t] = segDist(xOf(i), nOf(j), ax, an, bx, bn);
        if (d > rr) continue;
        put(idx(i, j), ha + (hb - ha) * t, d <= rc + 0.4 ? 4 : 2, d);
      }
    }
  }

  // ---- 2. building pads
  const pads = new Map(), polys = [];
  meta.forEach((e, bi) => {
    const f = e[6]; if (!f || f.length < 6) return;
    const p = []; for (let i = 0; i < f.length; i += 2) p.push([f[i] / 10, f[i + 1] / 10]);
    let cx = 0, cn = 0; for (const q of p) { cx += q[0]; cn += q[1]; } cx /= p.length; cn /= p.length;
    if (!Z(cx, cn)) return;
    let area = 0; for (let i = 0, j = p.length - 1; i < p.length; j = i++) area += (p[j][0] - p[i][0]) * (p[j][1] + p[i][1]);
    if (area < 0) p.reverse();                       // counter-clockwise: outward normal = (dn, -dx)
    const hs = p.map(([x, n]) => h0(x, n)).concat([h0(cx, cn)]).sort((a, b) => a - b);
    const med = hs[hs.length >> 1];
    // street front: the longest run of edges whose outside is a street
    let best = 0, front = null;
    for (let i = 0; i < p.length; i++) {
      const [x0, n0] = p[i], [x1, n1] = p[(i + 1) % p.length], L = Math.hypot(x1 - x0, n1 - n0); if (L < 2.5) continue;
      const ox = (n1 - n0) / L, on = -(x1 - x0) / L;
      let hsum = 0, cnt = 0;
      for (let t = 0.15; t < 0.9; t += 0.2) for (const o of [3, 5]) { const x = x0 + (x1 - x0) * t + ox * o, n = n0 + (n1 - n0) * t + on * o, k = idx(Math.round(toI(x)), Math.round(toJ(n))); if (PR[k] >= 2) { hsum += T[k]; cnt++; break; } }
      if (cnt >= 2 && L * cnt > best) { best = L * cnt; front = hsum / cnt; }
    }
    const pad = front !== null && Math.abs(front - med) < 2.6 ? front + 0.12 : med;
    pads.set(bi, pad); polys.push({ bi, p, pad });
    let x0 = 1e9, x1 = -1e9, n0 = 1e9, n1 = -1e9; for (const [x, n] of p) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); n0 = Math.min(n0, n); n1 = Math.max(n1, n); }
    const A = 2.0;
    for (let j = Math.max(0, Math.floor(toJ(n0 - A))); j <= Math.min(GN, Math.ceil(toJ(n1 + A))); j++) for (let i = Math.max(0, Math.floor(toI(x0 - A))); i <= Math.min(GN, Math.ceil(toI(x1 + A))); i++) {
      const x = xOf(i), n = nOf(j);
      // the pad is only paved where the natural ground is close to it: on a steep side the ground meets the
      // building wall at its own height (walk-out lower floors downhill, the wall retains the soil uphill);
      // the ground inside the footprint is hidden and left unconstrained
      if (inPoly(x, n, p)) continue;
      let d = 1e9; for (let q = 0, r = p.length - 1; q < p.length; r = q++) d = Math.min(d, segDist(x, n, p[r][0], p[r][1], p[q][0], p[q][1])[0]);
      if (d < A && Math.abs(h0(x, n) - pad) < 1.4) put(idx(i, j), pad, 1, d);
    }
  });

  // ---- 3. retaining walls: a step of more than WT between a pad / street and the natural ground beside it
  const WT = 1.4, WC = { call: 0, pr: 0, small: 0, ok: 0, junc: 0 };
  const wallRun = (ax, an, bx, bn, ox, on, off0, off1, yIn, kind) => {
    const L = Math.hypot(bx - ax, bn - an), m = Math.max(1, Math.round(L / 2.5)), S = [];
    for (let s = 0; s < m; s++) {
      const t = (s + 0.5) / m, x = ax + (bx - ax) * t, n = an + (bn - an) * t;
      const xo = x + ox * (off1 + 1.6), no = n + on * (off1 + 1.6), k = idx(Math.round(toI(xo)), Math.round(toJ(no)));
      // another street, building or apron owns the ground beyond: no wall (the gap simply slopes)
      WC.call++; if (PR[k] >= 1 || (blocked && (blocked(xo, no) || blocked(x, n)))) { WC.pr++; S.push(null); continue; }
      const yo = h0(xo, no);
      const big = Math.abs(yIn - yo) >= (kind === 1 ? 0.9 : WT); if (big) WC.ok++; else WC.small++; S.push(big ? { x, n, yo } : null);
    }
    // only continuous runs of 3+ samples (>= 7.5 m) become walls; single fins read as clutter
    for (let s = 0; s < m; ) {
      if (!S[s]) { s++; continue; }
      let e = s; while (e + 1 < m && S[e + 1]) e++;
      if (e - s >= 2) for (let q = s; q <= e; q++) {
        const { x, n, yo } = S[q];
        for (const o of [off1 + 0.6, off1 + 1.8]) put(idx(Math.round(toI(x + ox * o)), Math.round(toJ(n + on * o))), yo, 1, 0.05);
        walls.push({ x: x + ox * (off0 + off1) / 2, n: n + on * (off0 + off1) / 2, ang: Math.atan2(bn - an, bx - ax), len: L / m + 0.04, th: off1 - off0, y0: Math.min(yIn, yo) - 0.6, y1: Math.max(yIn, yo) + (yIn > yo ? 0.15 : 0.05), down: yIn > yo, kind });
      }
      s = e + 1;
    }
  };
  // streets in cut / on fill: a wall along the footway edge where the natural ground beside it is far off
  for (const [E, R] of prof) {
    const rf = E.w / 2 + SIDE(E), th = 1.0;
    for (const sd of [1, -1]) {
      const S = [];
      for (let k = 0; k < R.P.length - 1; k++) {
        const [ax, an] = R.P[k], [bx, bn] = R.P[k + 1], L = Math.hypot(bx - ax, bn - an);
        if (L < 0.5 || !Z((ax + bx) / 2, (an + bn) / 2)) { S.push(null); continue; }
        const ox = ((bn - an) / L) * sd, on = (-(bx - ax) / L) * sd, x = (ax + bx) / 2, n = (an + bn) / 2, yIn = (R.H[k] + R.H[k + 1]) / 2;
        const xo = x + ox * (rf + th + 1.6), no = n + on * (rf + th + 1.6), kk = idx(Math.round(toI(xo)), Math.round(toJ(no)));
        WC.call++;
        if (PR[kk] >= 1 || (blocked && blocked(xo, no))) { WC.pr++; S.push(null); continue; }
        const yo = h0(xo, no);
        if (Math.abs(yIn - yo) < 0.9) { WC.small++; S.push(null); continue; }
        WC.ok++; S.push({ x, n, ox, on, yIn, yo, L, ang: Math.atan2(bn - an, bx - ax) });
      }
      for (let s0 = 0; s0 < S.length; ) {
        if (!S[s0]) { s0++; continue; }
        let e = s0; while (e + 1 < S.length && S[e + 1]) e++;
        if (e - s0 >= 2) for (let q = s0; q <= e; q++) {
          const { x, n, ox, on, yIn, yo, L, ang } = S[q];
          for (const o of [rf + th + 0.6, rf + th + 1.8]) put(idx(Math.round(toI(x + ox * o)), Math.round(toJ(n + on * o))), yo, 1, 0.05);
          walls.push({ x: x + ox * (rf + th / 2), n: n + on * (rf + th / 2), ang, len: L + 0.05, th, y0: Math.min(yIn, yo) - 0.6, y1: Math.max(yIn, yo) + (yIn > yo ? 0.9 : 0.05), down: yIn > yo, kind: 1 });
        }
        s0 = e + 1;
      }
    }
  }

  // ---- 4. relax the rest: D = T - H0 on constraints, screened membrane elsewhere (decays back to the DEM)
  const D = new Float32Array(NV * NV), fixed = PR;
  for (let k = 0; k < D.length; k++) if (fixed[k]) D[k] = T[k] - H0[k];
  const D2 = new Float32Array(NV * NV), keep = 0.955;
  for (let it = 0; it < 90; it++) {
    for (let j = 0; j < NV; j++) for (let i = 0; i < NV; i++) {
      const k = idx(i, j);
      if (fixed[k]) { D2[k] = D[k]; continue; }
      const a = D[idx(Math.max(0, i - 1), j)], b = D[idx(Math.min(GN, i + 1), j)], c = D[idx(i, Math.max(0, j - 1))], d = D[idx(i, Math.min(GN, j + 1))];
      D2[k] = keep * 0.25 * (a + b + c + d);
    }
    D.set(D2);
  }
  const out = new Float32Array(NV * NV);
  for (let k = 0; k < out.length; k++) out[k] = H0[k] + D[k];
  console.log('grade', JSON.stringify(WC), Math.round(performance.now() - t0), 'ms', 'pads', pads.size, 'walls', walls.length);
  if (typeof window !== 'undefined') window.__gradeDbg = { walls, h0, T, PR };
  return { grid: out, N: GN, pads, walls };
}

export function buildWalls(walls) {
  const geo = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
  const mat = new THREE.MeshStandardMaterial({ color: '#b9b6ae', roughness: 0.9 });
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = 'varying vec3 vWP;\n' + sh.vertexShader.replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n vWP = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = 'varying vec3 vWP;\n' + sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
      { // form-tie joints every 1.8 m, faint horizontal lift lines, a darker damp foot
        float jx = abs(fract((vWP.x + vWP.z) / 1.8) - 0.5); float jy = abs(fract(vWP.y / 0.9) - 0.5);
        diffuseColor.rgb *= 1.0 - 0.07 * smoothstep(0.47, 0.5, jx) - 0.04 * smoothstep(0.47, 0.5, jy);
        diffuseColor.rgb *= 0.9 + 0.1 * fract(sin(dot(floor(vWP.xz * 3.0), vec2(12.9, 78.2))) * 43758.5);
      }`);
  };
  const m = new THREE.InstancedMesh(geo, mat, Math.max(1, walls.length));
  const M = new THREE.Matrix4(), q = new THREE.Quaternion(), Y = new THREE.Vector3(0, 1, 0);
  walls.forEach((w, i) => { q.setFromAxisAngle(Y, w.ang); M.compose(new THREE.Vector3(w.x, w.y0, -w.n), q, new THREE.Vector3(w.len, w.y1 - w.y0, w.th)); m.setMatrixAt(i, M); });
  m.count = walls.length; m.castShadow = true; m.receiveShadow = true;
  return m;
}
