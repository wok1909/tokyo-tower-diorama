import * as THREE from 'three';
import * as W from './world.js';
import { allFeet, ROAD_W } from './osm.js';

// Ground detail field (stage 3). The painted ground map is ~0.5 m per pixel, so every boundary on it turns
// soft when the camera comes close. Like the street field, this texture stores exact signed distances
// (metres, 128 + 16 d, clamped to +-7.9 m) that the terrain shader turns into pixel-sharp edges at any zoom:
//   R  distance to the nearest building footprint (< 0 inside)       -> wall-foot contact line, apron band
//   G  distance to lawns / planted areas (parks, woods; < 0 inside)  -> crisp lawn edge with a stone edging
//   B  distance to footpaths and pedestrian squares (< 0 on the path) -> crisp path edge
//   A  nearest building: wall direction (5 bits) + lot hash (3 bits)   -> slab direction, apron type
// Self-contained (runs on a worker): polygons are filled by scanline for the sign, and every edge only
// touches the texels within 8 m of it.
export function lotField(feet, parks, paths, plazas, N) {
  const HALF = 1000, tx = (2 * HALF) / N, BAND = 8, NN = N * N;
  const ix = (v) => (v + HALF) / tx;
  const fill = (p, M) => {
    let n0 = 1e9, n1 = -1e9; for (const q of p) { if (q[1] < n0) n0 = q[1]; if (q[1] > n1) n1 = q[1]; }
    const j0 = Math.max(0, Math.ceil(ix(n0) - 0.5)), j1 = Math.min(N - 1, Math.floor(ix(n1) - 0.5)), xs = [];
    for (let j = j0; j <= j1; j++) {
      const n = -HALF + (j + 0.5) * tx; xs.length = 0;
      for (let a = 0, b = p.length - 1; a < p.length; b = a++) { const ya = p[a][1], yb = p[b][1]; if ((ya > n) !== (yb > n)) xs.push(p[a][0] + ((n - ya) / (yb - ya)) * (p[b][0] - p[a][0])); }
      xs.sort((u, v) => u - v);
      for (let k = 0; k + 1 < xs.length; k += 2) { const i0 = Math.max(0, Math.ceil(ix(xs[k]) - 0.5)), i1 = Math.min(N - 1, Math.floor(ix(xs[k + 1]) - 0.5)); for (let i = i0; i <= i1; i++) M[j * N + i] = 1; }
    }
  };
  const seg = (D, ax, an, bx, bn, off, id, tag) => {
    const R = BAND + off, R2 = R * R, dx = bx - ax, dn = bn - an, L2 = dx * dx + dn * dn || 1e-9;
    const i0 = Math.max(0, Math.floor(ix(Math.min(ax, bx) - R))), i1 = Math.min(N - 1, Math.ceil(ix(Math.max(ax, bx) + R)));
    const j0 = Math.max(0, Math.floor(ix(Math.min(an, bn) - R))), j1 = Math.min(N - 1, Math.ceil(ix(Math.max(an, bn) + R)));
    for (let j = j0; j <= j1; j++) {
      const n = -HALF + (j + 0.5) * tx - an;
      for (let i = i0; i <= i1; i++) {
        const x = -HALF + (i + 0.5) * tx - ax;
        let t = (x * dx + n * dn) / L2; t = t < 0 ? 0 : t > 1 ? 1 : t;
        const ex = x - dx * t, en = n - dn * t, q = ex * ex + en * en;
        if (q >= R2) continue;
        const d = Math.sqrt(q) - off, k = j * N + i;
        if (d < D[k]) { D[k] = d; if (id) id[k] = tag; }
      }
    }
  };
  const ring = (D, p, id, tag) => { for (let a = 0, b = p.length - 1; a < p.length; b = a++) seg(D, p[b][0], p[b][1], p[a][0], p[a][1], 0, id, tag); };
  const sign = (D, M) => { for (let k = 0; k < NN; k++) if (M[k]) D[k] = -D[k]; };
  const fR = new Float32Array(NN).fill(BAND), fG = new Float32Array(NN).fill(BAND), fB = new Float32Array(NN).fill(BAND);
  const id = new Uint8Array(NN), M = new Uint8Array(NN);
  feet.forEach((p, pi) => {
    if (p.length < 3) return;
    // high 5 bits: direction of the longest wall (mod 90 deg) -> slabs lie square to the building; low 3: lot hash
    let bl = -1, ba = 0; for (let a = 0, b = p.length - 1; a < p.length; b = a++) { const ex = p[a][0] - p[b][0], en = p[a][1] - p[b][1], l = ex * ex + en * en; if (l > bl) { bl = l; ba = Math.atan2(en, ex); } }
    const H = Math.PI / 2, aq = Math.floor(((((ba % H) + H) % H) / H) * 32) & 31;
    const hv = (aq << 3) | (Math.floor((Math.abs(Math.sin(pi * 12.9898 + 4.1) * 43758.5453) % 1) * 8) & 7);
    fill(p, M); ring(fR, p, id, hv);
  });
  sign(fR, M);
  M.fill(0); for (const p of parks) if (p.length >= 3) { fill(p, M); ring(fG, p, null, 0); }
  sign(fG, M);
  M.fill(0); for (const p of plazas) if (p.length >= 3) { fill(p, M); ring(fB, p, null, 0); }
  sign(fB, M);
  for (const [hw, p] of paths) for (let s = 0; s < p.length - 1; s++) seg(fB, p[s][0], p[s][1], p[s + 1][0], p[s + 1][1], hw, null, 0);
  const out = new Uint8Array(NN * 4), enc = (v) => Math.max(0, Math.min(255, Math.round(128 + v * 16)));
  for (let k = 0; k < NN; k++) { out[k * 4] = enc(fR[k]); out[k * 4 + 1] = enc(fG[k]); out[k * 4 + 2] = enc(fB[k]); out[k * 4 + 3] = id[k]; }
  return out;
}
export const lotArgs = (d, N = 2048) => [allFeet(d), d.areas.filter((a) => a.k === 0 || a.k === 1).map((a) => a.p),
  d.roads.filter((r) => r.c === 13 || r.c === 14 || r.c === 15).map((r) => [ROAD_W[r.c] / 2, r.p]), d.roads.filter((r) => r.c === 16).map((r) => r.p), N];
export function lotTex(out, N = 2048) {
  const tex = new THREE.DataTexture(out, N, N, THREE.RGBAFormat);
  tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearFilter; tex.generateMipmaps = false;
  tex.colorSpace = THREE.NoColorSpace; tex.needsUpdate = true;
  return tex;
}

// Runs before the street block. vGP = world position, diffuseColor = painted ground colour (soft), gn() = value noise.
export const LOT_GLSL = `
  {
    vec2 P = vec2(vGP.x, -vGP.z);
    vec2 luv = (P + 1000.0) / 2000.0;
    float px = length(fwidth(P));
    float near = 1.0 - smoothstep(0.25, 0.6, px);
    float aa = clamp(px * 0.75, 0.012, 1.5), tl = 1.0 / 2048.0;
    vec4 L = texture2D(uLot, luv);
    float bd = (L.r * 255.0 - 128.0) / 16.0, gd = (L.g * 255.0 - 128.0) / 16.0, pd = (L.b * 255.0 - 128.0) / 16.0;
    float close = 1.0 - smoothstep(0.03, 0.16, px), detail = 1.0 - smoothstep(0.08, 0.4, px);
    float av = floor(texture2D(uLot, (floor(luv * 2048.0) + 0.5) / 2048.0).a * 255.0 + 0.5);   // unfiltered: ids must not blend
    float ang = floor(av / 8.0) * 0.0490874, hid = mod(av, 8.0), hv = hid / 7.0;
    vec3 base = diffuseColor.rgb;
    // ---- lawn / planting edge: re-sample the painted colour on either side of the exact edge, then cut it sharp
    if (near > 0.0 && abs(gd) < 1.3) {
      vec2 g = vec2(texture2D(uLot, luv + vec2(tl, 0.0)).g - texture2D(uLot, luv - vec2(tl, 0.0)).g, texture2D(uLot, luv + vec2(0.0, tl)).g - texture2D(uLot, luv - vec2(0.0, tl)).g);
      float gl = length(g);
      if (gl > 1e-4) {
        vec2 nrm = g / gl;                                           // points out of the lawn
        vec2 o = nrm * (0.8 / 2000.0);                                 // just past the painted map's own blur
        vec3 cIn = texture2D(map, vec2(luv.x, luv.y) - o * (1.0 + gd / 0.8)).rgb, cOut = texture2D(map, vec2(luv.x, luv.y) + o * (1.0 - gd / 0.8)).rgb;
        float inside = 1.0 - smoothstep(-aa, aa, gd);
        vec3 sharp = mix(mix(cOut, base, gLawn), cIn, inside);         // a shader lawn outside the edge stays a lawn
        // stone edging between lawn and paving
        float edge = (1.0 - smoothstep(0.13 - aa, 0.15 + aa, abs(gd - 0.075))) * detail;
        sharp = mix(sharp, vec3(0.63, 0.62, 0.59) * (0.92 + 0.14 * gn(P * 2.3)), edge * 0.85);
        base = mix(base, sharp, near * (1.0 - smoothstep(0.7, 1.3, abs(gd))));
      }
    }
    // ---- what surrounds a building: a concrete apron, a dark asphalt car space, or a narrow shrub strip (by lot id)
    if (hid > 0.5 && bd < 5.5) {
      float h2 = fract(hid * 0.618 + 0.13), h3 = fract(hid * 0.377 + 0.71);
      bool shrub = hid < 1.5;
      float wd = shrub ? 0.4 + 0.35 * h2 : 1.0 + 3.0 * h2;
      vec3 ac = (shrub ? uYard : hid < 2.5 ? uLotC : uApron) * (0.95 + 0.1 * gn(P * 0.9));
      float on = 1.0 - smoothstep(wd - aa, wd + aa, bd);
      base = mix(base, ac, on * (shrub ? 1.0 : (0.6 + 0.35 * h3) * (1.0 - gLawn)));
    }
    // ---- footpaths: gravel in parks, small pavers in the city; sharp edge either way
    if (pd < 0.6 + aa) {                                             // at every zoom, so lawns never swallow a path
      float on = 1.0 - smoothstep(-aa, aa, pd);
      vec3 pc;
      if (gPark > 0.5) {
        pc = uPath * (0.94 + 0.1 * gn(P * 0.7)) * (1.0 + ((gn(P * 17.0) - 0.5) * 0.16 + (gn(P * 43.0) - 0.5) * 0.1) * close);
        pc *= 1.0 - 0.1 * (1.0 - smoothstep(0.0, 0.25, -pd));           // worn, darker margin
      } else {
        vec2 tb = P / 0.3, f = fract(tb), ci = floor(tb), fw2 = fwidth(tb);
        float jn = max(1.0 - smoothstep(0.0, 0.05 + fw2.x, min(f.x, 1.0 - f.x)), 1.0 - smoothstep(0.0, 0.05 + fw2.y, min(f.y, 1.0 - f.y))) * detail;
        pc = uSide * (0.93 + 0.12 * fract(sin(dot(ci, vec2(12.9898, 78.233))) * 43758.5453)) * (1.0 + (gn(P * 0.35) - 0.5) * 0.18) * (1.0 - 0.28 * jn);
        pc = mix(pc, vec3(0.6, 0.59, 0.56) * (0.94 + 0.1 * gn(P * 1.4)), (1.0 - smoothstep(0.1 - aa, 0.12 + aa, -pd)) * detail);   // edging stone
      }
      base = mix(base, pc, on);
    }
    // ---- paved city ground: slabs laid square to the nearest building, an apron joint, a contact shadow
    float paved = step(0.3, gd) * step(0.2, pd) * (1.0 - smoothstep(0.02, 0.1, base.g - base.r));
    if (near > 0.0 && paved > 0.0 && bd > -0.2 && bd < 7.5) {
      vec2 tng = vec2(cos(ang), sin(ang)), nrm = vec2(-tng.y, tng.x);
        float cell = hv < 0.35 ? 0.6 : hv < 0.7 ? 0.9 : 1.5;
        vec2 q = vec2(dot(P, tng), dot(P, nrm)) / cell;
        vec2 f = fract(q), ci = floor(q), fw2 = fwidth(q);
        float jn = max(1.0 - smoothstep(0.0, 0.035 + fw2.x, min(f.x, 1.0 - f.x)), 1.0 - smoothstep(0.0, 0.035 + fw2.y, min(f.y, 1.0 - f.y)));
        float tone = fract(sin(dot(ci, vec2(12.9898, 78.233)) + hv * 31.0) * 43758.5453);
        vec3 slab = base * (0.95 + 0.09 * tone) * (1.0 - 0.2 * jn);
        slab *= 1.0 + ((gn(P * 21.0) - 0.5) * 0.1 + (gn(P * 55.0) - 0.5) * 0.07) * close;
        float fadeB = 1.0 - smoothstep(4.5, 7.5, bd);
        base = mix(base, slab, detail * fadeB * paved * (1.0 - uSnow));
        // apron joint ~1 m out, and the dark line where the wall meets the ground
        float aj = (1.0 - smoothstep(0.02, 0.035 + aa, abs(bd - (0.9 + 0.5 * hv)))) * detail;
        base *= 1.0 - 0.16 * aj * paved;
      }
      if (bd > -0.3 && bd < 1.2) base *= 1.0 - 0.3 * (1.0 - smoothstep(0.0, 0.45, bd)) * near;   // contact shadow at every wall foot
    diffuseColor.rgb = base;
  }`;
