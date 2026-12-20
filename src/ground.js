import * as THREE from 'three';
import * as W from './world.js';
import { allFeet, ROAD_W } from './osm.js';

// Ground detail field (stage 3). The painted ground map is ~0.5 m per pixel, so every boundary on it turns
// soft when the camera comes close. Like the street field, this texture stores exact signed distances
// (metres, 128 + 16 d, clamped to +-7.9 m) that the terrain shader turns into pixel-sharp edges at any zoom:
//   R  distance to the nearest building footprint (< 0 inside)       -> wall-foot contact line, apron band
//   G  distance to lawns / planted areas (parks, woods; < 0 inside)  -> crisp lawn edge with a stone edging
//   B  distance to footpaths in parks (< 0 on the path)              -> crisp path edge
//   A  hash of the nearest building                                   -> per-lot paving variation
const HALF = W.HALF;
function distSeg(x, n, ax, an, bx, bn) { const dx = bx - ax, dn = bn - an, l2 = dx * dx + dn * dn || 1e-9; const t = Math.max(0, Math.min(1, ((x - ax) * dx + (n - an) * dn) / l2)); return Math.hypot(x - ax - dx * t, n - an - dn * t); }
function inPoly(x, n, p) { let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i][1] > n) !== (p[j][1] > n) && x < ((p[j][0] - p[i][0]) * (n - p[i][1])) / (p[j][1] - p[i][1]) + p[i][0]) c = !c; return c; }

// Built in slices after the first frame (it only matters close up), so it adds nothing to the loading time.
export async function buildLotTex(d, N = 2048) {
  const t0 = performance.now(), tx = (2 * HALF) / N, BAND = 7.9;
  const fR = new Float32Array(N * N).fill(BAND), fG = new Float32Array(N * N).fill(BAND), fB = new Float32Array(N * N).fill(BAND), id = new Uint8Array(N * N);
  // signed distance to a set of polygons: union = min of the per-polygon signed distances
  let slice = performance.now();
  const polys = async (F, list, tag) => {
    for (let pi = 0; pi < list.length; pi++) {
      const p = list[pi];
      if (p.length < 3) continue;
      if (performance.now() - slice > 24) { await new Promise((r) => setTimeout(r, 0)); slice = performance.now(); }
      let x0 = 1e9, x1 = -1e9, n0 = 1e9, n1 = -1e9; for (const [x, n] of p) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); n0 = Math.min(n0, n); n1 = Math.max(n1, n); }
      const i0 = Math.max(0, Math.floor((x0 - BAND + HALF) / tx)), i1 = Math.min(N - 1, Math.ceil((x1 + BAND + HALF) / tx));
      const j0 = Math.max(0, Math.floor((n0 - BAND + HALF) / tx)), j1 = Math.min(N - 1, Math.ceil((n1 + BAND + HALF) / tx));
      let hv = 0;
      if (tag) {   // high 5 bits: direction of the longest wall (mod 90 deg) -> slabs lie square to the building; low 3: lot hash
        let bl = -1, ba = 0; for (let a = 0, b = p.length - 1; a < p.length; b = a++) { const ex = p[a][0] - p[b][0], en = p[a][1] - p[b][1], l = ex * ex + en * en; if (l > bl) { bl = l; ba = Math.atan2(en, ex); } }
        const H = Math.PI / 2, aq = Math.floor((((ba % H) + H) % H) / H * 32) & 31;
        hv = (aq << 3) | (Math.floor((Math.abs(Math.sin(pi * 12.9898 + 4.1) * 43758.5453) % 1) * 8) & 7);
      }
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const x = -HALF + (i + 0.5) * tx, n = -HALF + (j + 0.5) * tx;
        let dm = 1e9; for (let a = 0, b = p.length - 1; a < p.length; b = a++) { const dd = distSeg(x, n, p[b][0], p[b][1], p[a][0], p[a][1]); if (dd < dm) dm = dd; }
        const sd = inPoly(x, n, p) ? -dm : dm, k = j * N + i;
        if (sd < F[k]) { F[k] = sd; if (tag) id[k] = hv; }
      }
    }
  };
  await polys(fR, allFeet(d), true);
  await polys(fG, d.areas.filter((a) => a.k === 0 || a.k === 1).map((a) => a.p), false);
  // park footpaths: capsules around the centre line
  for (const r of d.roads) {
    if (r.c !== 13 && r.c !== 14 && r.c !== 15) continue;
    const hw = ROAD_W[r.c] / 2;
    for (let s = 0; s < r.p.length - 1; s++) {
      const [ax, an] = r.p[s], [bx, bn] = r.p[s + 1], R = hw + BAND;
      const i0 = Math.max(0, Math.floor((Math.min(ax, bx) - R + HALF) / tx)), i1 = Math.min(N - 1, Math.ceil((Math.max(ax, bx) + R + HALF) / tx));
      const j0 = Math.max(0, Math.floor((Math.min(an, bn) - R + HALF) / tx)), j1 = Math.min(N - 1, Math.ceil((Math.max(an, bn) + R + HALF) / tx));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const k = j * N + i, sd = distSeg(-HALF + (i + 0.5) * tx, -HALF + (j + 0.5) * tx, ax, an, bx, bn) - hw; if (sd < fB[k]) fB[k] = sd; }
    }
  }
  const out = new Uint8Array(N * N * 4), enc = (v) => Math.max(0, Math.min(255, Math.round(128 + v * 16)));
  for (let k = 0; k < N * N; k++) { out[k * 4] = enc(fR[k]); out[k * 4 + 1] = enc(fG[k]); out[k * 4 + 2] = enc(fB[k]); out[k * 4 + 3] = id[k]; }
  const tex = new THREE.DataTexture(out, N, N, THREE.RGBAFormat);
  tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearFilter; tex.generateMipmaps = false;
  tex.colorSpace = THREE.NoColorSpace; tex.needsUpdate = true;
  console.log('lot field', Math.round(performance.now() - t0), 'ms');
  return tex;
}

// Runs before the street block. vGP = world position, diffuseColor = painted ground colour (soft), gn() = value noise.
export const LOT_GLSL = `
  {
    vec2 P = vec2(vGP.x, -vGP.z);
    vec2 luv = (P + 1000.0) / 2000.0;
    float px = length(fwidth(P));
    float near = 1.0 - smoothstep(0.25, 0.6, px);
    if (near > 0.0) {
      float aa = clamp(px * 0.75, 0.012, 0.6), tl = 1.0 / 2048.0;
      vec4 L = texture2D(uLot, luv);
      float bd = (L.r * 255.0 - 128.0) / 16.0, gd = (L.g * 255.0 - 128.0) / 16.0, pd = (L.b * 255.0 - 128.0) / 16.0;
      float close = 1.0 - smoothstep(0.03, 0.16, px), detail = 1.0 - smoothstep(0.08, 0.4, px);
      vec3 base = diffuseColor.rgb;
      // ---- lawn / planting edge: re-sample the painted colour on either side of the exact edge, then cut it sharp
      if (abs(gd) < 2.2) {
        vec2 g = vec2(texture2D(uLot, luv + vec2(tl, 0.0)).g - texture2D(uLot, luv - vec2(tl, 0.0)).g, texture2D(uLot, luv + vec2(0.0, tl)).g - texture2D(uLot, luv - vec2(0.0, tl)).g);
        float gl = length(g);
        if (gl > 1e-4) {
          vec2 nrm = g / gl;                                           // points out of the lawn
          vec2 o = nrm * (1.6 / 2000.0);
          vec3 cIn = texture2D(map, vec2(luv.x, luv.y) - o * (1.0 + gd / 1.6)).rgb, cOut = texture2D(map, vec2(luv.x, luv.y) + o * (1.0 - gd / 1.6)).rgb;
          float inside = 1.0 - smoothstep(-aa, aa, gd);
          vec3 sharp = mix(cOut, cIn, inside);
          // stone edging between lawn and paving
          float edge = (1.0 - smoothstep(0.13 - aa, 0.15 + aa, abs(gd - 0.075))) * detail;
          sharp = mix(sharp, vec3(0.63, 0.62, 0.59) * (0.92 + 0.14 * gn(P * 2.3)), edge * 0.85);
          base = mix(base, sharp, near * (1.0 - smoothstep(1.2, 2.2, abs(gd))));
        }
      }
      // ---- park footpath: sharp edge, compacted-gravel speckle
      if (pd < 0.6 && gd < 1.0) {
        float on = 1.0 - smoothstep(-aa, aa, pd);
        vec3 pc = uPath * (0.94 + 0.1 * gn(P * 0.7)) * (1.0 + ((gn(P * 17.0) - 0.5) * 0.16 + (gn(P * 43.0) - 0.5) * 0.1) * close);
        pc *= 1.0 - 0.1 * (1.0 - smoothstep(0.0, 0.25, -pd)) ;          // worn, darker margin
        base = mix(base, pc, on * near);
      }
      // ---- paved city ground: slabs laid square to the nearest building, an apron joint, a contact shadow
      float paved = step(0.3, gd) * step(0.2, pd) * (1.0 - smoothstep(0.02, 0.1, base.g - base.r));
      if (paved > 0.0 && bd > -0.2 && bd < 7.5) {
        float av = floor(texture2D(uLot, (floor(luv * 2048.0) + 0.5) / 2048.0).a * 255.0 + 0.5);   // unfiltered: ids must not blend
        float ang = floor(av / 8.0) * 0.0490874, hv = mod(av, 8.0) / 7.0;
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
    }
  }`;
