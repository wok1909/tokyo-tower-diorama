import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import * as W from './world.js';

// 9h nine hours Hamamatsucho (港区浜松町1-25-10, Hirata Akihisa, 2020).
// Abstracted from the press release: a slim 10-storey + roof-terrace "pencil" one floor taller than its
// mid-rise neighbours; white exposed slab/column frame with glazing set back behind it; open terraces with
// planters cut into the street (south) side; the 10F lounge with full-height glass toward Tokyo Tower;
// an outside stair from the 10F terrace up to the planted roof terrace. Footprint from PLATEAU (2 parts).

export const NH = { x: 949.4, n: -131.5, ang: -6.9, name: 'ナインアワーズ' };
const D2R = Math.PI / 180;
const H1 = 4.2, HF = 3.45, NF = 10;
const floorY = (k) => (k === 1 ? 0 : H1 + (k - 2) * HF);       // bottom of floor k (1..10)
const floorH = (k) => (k === 1 ? H1 : HF);
const TOPY = floorY(NF) + floorH(NF);                            // roof slab underside
const U0 = -4.9, U1 = 4.9, V0 = -9.6, V1 = 4.6;                  // main body (u east, v north)
const R0 = -3.6, R1 = 3.6, RV1 = 9.4;                            // rear service part

// local (u, v) -> world (x, n)
export function nhWorld(u, v) {
  const a = NH.ang * D2R, c = Math.cos(a), s = Math.sin(a);
  return [NH.x + u * c - v * s, NH.n + u * s + v * c];
}

export function buildNineHours(season) {
  const grp = new THREE.Group();
  const g0 = W.height(NH.x, NH.n) - 0.3;
  grp.position.set(NH.x, g0, -NH.n);
  grp.rotation.y = NH.ang * D2R;
  const snow = season === 3;
  const white = new THREE.MeshStandardMaterial({ color: '#f2f1ec', roughness: 0.6 });
  const glass = new THREE.MeshStandardMaterial({ color: '#3f5262', roughness: 0.22, metalness: 0.55, emissive: '#ffd6a0', emissiveIntensity: 0 });
  const lounge = new THREE.MeshStandardMaterial({ color: '#5c7486', roughness: 0.22, metalness: 0.5, emissive: '#ffe2b8', emissiveIntensity: 0, transparent: true, opacity: 0.28, depthWrite: false });
  const mull = new THREE.MeshStandardMaterial({ color: '#d9d9d4', roughness: 0.5, metalness: 0.3 });
  const green = new THREE.MeshStandardMaterial({ color: snow ? '#dfe5e8' : '#5e8f45', roughness: 0.9 });
  const wood = new THREE.MeshStandardMaterial({ color: snow ? '#e6eaec' : '#9c7856', roughness: 0.85 });
  const steel = new THREE.MeshStandardMaterial({ color: '#2f3134', roughness: 0.5, metalness: 0.6 });
  const box = (w, h, d, x, y, z, m, cast = true) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(x, y, z); b.castShadow = cast; b.receiveShadow = true; grp.add(b); return b; };
  // local three coords: x = u, z = -v
  const bu = (u0, u1, v0, v1, y0, y1, m, cast) => box(u1 - u0, y1 - y0, v1 - v0, (u0 + u1) / 2, (y0 + y1) / 2, -(v0 + v1) / 2, m, cast);

  // terraces cut into the street side: [floor, u0, u1, v0, v1]
  const TER = [[4, 0.6, U1, V0, V0 + 4.6], [6, U0, -0.6, V0, V0 + 4.6], [8, 0.6, U1, V0, V0 + 4.6], [10, U0, U1, V0, V0 + 2.8]];
  const mPos = [];          // mullion positions
  for (let k = 1; k <= NF; k++) {
    const y0 = floorY(k), y1 = y0 + floorH(k), ins = 0.35;
    const t = TER.find((r) => r[0] === k);
    const gm = k === NF ? lounge : glass;
    if (!t) bu(U0 + ins, U1 - ins, V0 + ins, V1, y0, y1, gm, k !== NF);
    else {
      // glass volume behind the terrace + beside it
      bu(U0 + ins, U1 - ins, t[4], V1, y0, y1, gm, k !== NF);
      if (t[1] > U0 + 0.1) bu(U0 + ins, t[1], V0 + ins, t[4], y0, y1, gm, true);
      if (t[2] < U1 - 0.1) bu(t[2], U1 - ins, V0 + ins, t[4], y0, y1, gm, true);
      // terrace planters + rail
      const pu0 = t[1] + 0.2, pu1 = t[2] - 0.2;
      bu(pu0, pu1, V0 + 0.05, V0 + 0.6, y0, y0 + 0.55, white);
      const shrub = new THREE.Mesh(new THREE.IcosahedronGeometry(0.5, 1), green);
      for (let u = pu0 + 0.4; u < pu1 - 0.2; u += 0.8) { const s2 = shrub.clone(); s2.position.set(u, y0 + 0.75, -(V0 + 0.33)); s2.scale.set(1, 0.7 + 0.5 * Math.abs(Math.sin(u * 7 + k)), 0.8); s2.castShadow = true; grp.add(s2); }
      bu(pu0, pu1, V0 + 0.02, V0 + 0.1, y0 + 1.05, y0 + 1.12, steel);
      // a sun lounger / bench on the terrace
      bu(pu0 + 0.4, pu0 + 2.0, t[4] - 1.4, t[4] - 0.8, y0, y0 + 0.45, wood);
    }
    // mullions along the glass line
    const perim = [[U0 + ins, V0 + ins], [U1 - ins, V0 + ins], [U1 - ins, V1], [U0 + ins, V1]];
    for (let i = 0; i < 4; i++) {
      const [au, av] = perim[i], [bu2, bv] = perim[(i + 1) % 4], L = Math.hypot(bu2 - au, bv - av), N = Math.round(L / (k === NF ? 2.4 : 1.25));
      for (let j = 0; j < N; j++) { const f = j / N, u = au + (bu2 - au) * f, v = av + (bv - av) * f; if (t && u > t[1] && u < t[2] && v < t[4] - 0.1) continue; mPos.push([u, y0, v, floorH(k)]); }
    }
  }
  // slab edges (exposed white frame) at every floor + roof, slightly proud of the glass
  for (let k = 2; k <= NF + 1; k++) { const y = k <= NF ? floorY(k) : TOPY; bu(U0 - 0.15, U1 + 0.15, V0 - 0.15, V1, y - 0.22, y + 0.22, white); }
  bu(U0 - 0.15, U1 + 0.15, V0 - 0.15, V1, TOPY - 0.22, TOPY + 0.35, white);
  // columns: corners + mid-span on the long sides
  for (const [u, v] of [[U0, V0], [U1, V0], [U0, V1], [U1, V1], [U1, (V0 + V1) / 2], [0, V0]]) bu(u - 0.25, u + 0.25, v - 0.25, v + 0.25, 0, TOPY + 0.35, white);
  {
    const im = new THREE.InstancedMesh(new THREE.BoxGeometry(0.07, 1, 0.07), mull, mPos.length), m4 = new THREE.Matrix4();
    mPos.forEach(([u, y, v, h], i) => { m4.compose(new THREE.Vector3(u, y + h / 2, -v), new THREE.Quaternion(), new THREE.Vector3(1, h, 1)); im.setMatrixAt(i, m4); });
    grp.add(im);
  }
  // rear service part: white panels with vertical slit windows
  {
    const cv = W.makeCanvas(64, 128), g = cv.getContext('2d');
    g.fillStyle = '#eeede8'; g.fillRect(0, 0, 64, 128); g.fillStyle = '#3c4a55'; g.fillRect(26, 18, 12, 92);
    g.strokeStyle = 'rgba(0,0,0,0.12)'; g.lineWidth = 1; for (let y = 0; y < 128; y += 32) { g.beginPath(); g.moveTo(0, y); g.lineTo(64, y); g.stroke(); }
    const tx = new THREE.CanvasTexture(cv); tx.colorSpace = THREE.SRGBColorSpace; tx.wrapS = tx.wrapT = THREE.RepeatWrapping; tx.repeat.set(3, NF - 1);
    const rm = new THREE.MeshStandardMaterial({ map: tx, roughness: 0.7 });
    bu(R0, R1, V1, RV1, 0, TOPY - 2.4, rm);
    bu(R0 - 0.1, R1 + 0.1, V1, RV1 + 0.1, TOPY - 2.4, TOPY - 2.1, white);
  }
  // 1F street front: dark glazed entrance + "9h" sign plate
  bu(U0 + 1.2, U1 - 1.2, V0 + 0.2, V0 + 0.4, 0.05, 3.2, new THREE.MeshStandardMaterial({ color: '#20272d', roughness: 0.2, metalness: 0.4, emissive: '#ffd6a0', emissiveIntensity: 0 }));
  {
    const cv = W.makeCanvas(128, 128), g = cv.getContext('2d');
    g.fillStyle = '#111'; g.fillRect(0, 0, 128, 128); g.fillStyle = '#fff'; g.font = 'bold 64px Helvetica, Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('9h', 64, 68);
    const tx = new THREE.CanvasTexture(cv); tx.colorSpace = THREE.SRGBColorSpace;
    const sm = new THREE.MeshStandardMaterial({ map: tx, emissive: '#ffffff', emissiveMap: tx, emissiveIntensity: 0, roughness: 0.5 });
    const p = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 1.2), sm); p.position.set(U1 - 0.6, 3.7, -(V0 - 0.18)); p.rotation.y = Math.PI; grp.add(p);
    grp.userData.sign = sm;
  }
  // roof terrace: deck, planters, glass balustrade, small stair/lift penthouse
  const RY = TOPY + 0.35;
  bu(U0 + 0.3, U1 - 0.3, V0 + 0.3, V1 - 0.3, RY - 0.05, RY + 0.12, wood, false);
  for (const [u0, u1, v0, v1] of [[U0 + 0.35, U1 - 0.35, V0 + 0.35, V0 + 1.0], [U0 + 0.35, U0 + 1.0, V0 + 1.0, V1 - 3.5], [U1 - 1.0, U1 - 0.35, V0 + 1.0, V1 - 3.5]]) {
    bu(u0, u1, v0, v1, RY, RY + 0.5, white);
    const L = Math.max(u1 - u0, v1 - v0), horiz = u1 - u0 > v1 - v0;
    for (let s = 0.4; s < L - 0.2; s += 0.75) { const b = new THREE.Mesh(new THREE.IcosahedronGeometry(0.42, 1), green); b.position.set(horiz ? u0 + s : (u0 + u1) / 2, RY + 0.75, -(horiz ? (v0 + v1) / 2 : v0 + s)); b.scale.y = 0.8 + 0.5 * Math.abs(Math.sin(s * 9)); b.castShadow = true; grp.add(b); }
  }
  const balu = new THREE.MeshStandardMaterial({ color: '#cfe0e6', roughness: 0.25, metalness: 0.2, transparent: true, opacity: 0.35 });
  bu(U0 - 0.1, U1 + 0.1, V0 - 0.12, V0 - 0.04, RY, RY + 1.15, balu, false);
  bu(U0 - 0.12, U0 - 0.04, V0, V1, RY, RY + 1.15, balu, false);
  bu(U1 + 0.04, U1 + 0.12, V0, V1, RY, RY + 1.15, balu, false);
  bu(R0, R1, V1 - 3.4, RV1 - 0.2, RY, RY + 3.0, white);                     // penthouse (stair/lift)
  // outside stair from the 10F terrace up to the roof (along the south-east corner)
  {
    const y0 = floorY(NF), steps = Math.round((RY - y0) / 0.19), run = 0.26;
    const im = new THREE.InstancedMesh(new THREE.BoxGeometry(1.0, 0.05, run + 0.02), steel, steps), m4 = new THREE.Matrix4();
    for (let i = 0; i < steps; i++) { m4.makeTranslation(U1 - 0.8, y0 + (i + 1) * 0.19, -(V0 + 0.4 + i * run)); im.setMatrixAt(i, m4); }
    im.castShadow = true; grp.add(im);
    bu(U1 - 0.32, U1 - 0.27, V0 + 0.4, V0 + 0.4 + steps * run, y0 + 1.0, RY + 1.0, steel);
  }
  grp.userData.night = [[glass, 0.35], [lounge, 1.1], [grp.userData.sign, 1.2]];
  grp.traverse((o) => { if (o.material && o.material.color && !o.material.transparent) o.material.side = THREE.DoubleSide; });
  // 10F lounge interior: window counter along the west glass, long table, stools
  {
    const y0 = floorY(NF);
    bu(U0 + 0.4, U0 + 1.0, V0 + 3.2, V1 - 0.6, y0 + 0.95, y0 + 1.02, wood);
    bu(U0 + 0.45, U0 + 0.5, V0 + 3.2, V1 - 0.6, y0, y0 + 0.95, white);
    bu(-0.9, 0.9, V0 + 4.5, V1 - 2.0, y0 + 0.72, y0 + 0.78, wood);
    for (let v = V0 + 5; v < V1 - 2.2; v += 1.1) for (const u of [-1.3, 1.3]) { const c = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.2, 0.45, 10), white); c.position.set(u, y0 + 0.23, -v); grp.add(c); }
    const pl = new THREE.Mesh(new THREE.IcosahedronGeometry(0.55, 1), green); pl.position.set(U1 - 1.0, y0 + 1.0, -(V1 - 1.0)); grp.add(pl);
  }
  // eye point: inside the 10F lounge, behind the window counter, looking west at Tokyo Tower
  const [ex, en] = nhWorld(U0 + 2.6, -1.5);
  grp.userData.eye = { x: ex, y: g0 + floorY(NF) + 1.5, n: en };
  grp.userData.roofEye = (() => { const [rx, rn] = nhWorld(-2.5, -4.5); /* roof-deck middle, clear of the planters */ return { x: rx, y: g0 + RY + 1.6, n: rn }; })();
  return grp;
}

// ------------------------------------------------------------------ utility poles + overhead wires on the side streets
export function buildPoles(d, cx, cn, R) {
  const C = Array.isArray(cx) ? cx : [[cx, cn, R]];
  const near = (x, n, pad = 0) => C.some(([a, b, r]) => Math.hypot(x - a, n - b) < r + pad);
  const grp = new THREE.Group();
  const poles = [], wires = [];
  const Rr = (s) => { const x = Math.sin(s * 127.1) * 43758.5453; return x - Math.floor(x); };
  let rid = 0;
  for (const r of d.roads) {
    rid++;
    if (r.c < 9 || r.c > 12 || r.elev) continue;
    if (!r.p.some(([x, n]) => near(x, n))) continue;
    const side = Rr(rid) < 0.5 ? -1 : 1, off = (r.c <= 10 ? 3.4 : 2.6) * side;
    // walk the polyline placing a pole every ~30 m
    let carry = 6 + Rr(rid + 3) * 10, prev = null;
    for (let i = 0; i < r.p.length - 1; i++) {
      const [ax, an] = r.p[i], [bx, bn] = r.p[i + 1], L = Math.hypot(bx - ax, bn - an); if (L < 0.01) continue;
      const tx = (bx - ax) / L, tn = (bn - an) / L, nx = -tn, nn = tx;
      for (let s = carry; s < L; s += 30) {
        const x = ax + tx * s + nx * off, n = an + tn * s + nn * off;
        if (!near(x, n) || (d.onRoad && (d.onRoad(x, n, 0.3) || d.onRoad.junction(x, n, 1.5)))) { prev = null; continue; }
        const y = W.height(x, n);
        const p = { x, n, y, ang: Math.atan2(tn, tx), tr: Rr(x * 0.3 + n) < 0.25 };
        poles.push(p);
        if (prev && Math.hypot(prev.x - x, prev.n - n) < 45) wires.push([prev, p]);
        prev = p;
      }
      carry = ((carry - L) % 30 + 30) % 30;
    }
  }
  if (!poles.length) return grp;
  const conc = new THREE.MeshStandardMaterial({ color: '#a3a29c', roughness: 0.85 });
  const dark = new THREE.MeshStandardMaterial({ color: '#4b4d50', roughness: 0.6, metalness: 0.3 });
  const pole = new THREE.CylinderGeometry(0.13, 0.18, 11.5, 7).translate(0, 5.75, 0);
  const arm = mergeGeometries([new THREE.BoxGeometry(0.12, 0.12, 1.8).translate(0, 10.6, 0), new THREE.BoxGeometry(0.12, 0.12, 1.4).translate(0, 9.6, 0)]);
  const trans = new THREE.CylinderGeometry(0.32, 0.32, 1.1, 8).translate(0.45, 8.3, 0);
  const pm = new THREE.InstancedMesh(pole, conc, poles.length), am = new THREE.InstancedMesh(arm, dark, poles.length);
  const tp = poles.filter((p) => p.tr), tm = new THREE.InstancedMesh(trans, conc, Math.max(1, tp.length));
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), ax = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1);
  poles.forEach((p, i) => { q.setFromAxisAngle(ax, p.ang); m4.compose(new THREE.Vector3(p.x, p.y, -p.n), q, one); pm.setMatrixAt(i, m4); am.setMatrixAt(i, m4); });
  tp.forEach((p, i) => { q.setFromAxisAngle(ax, p.ang); m4.compose(new THREE.Vector3(p.x, p.y, -p.n), q, one); tm.setMatrixAt(i, m4); });
  tm.count = tp.length;
  for (const m of [pm, am, tm]) { m.castShadow = true; grp.add(m); }
  // sagging wires (3 lines per span)
  const pts = [];
  for (const [a, b] of wires) for (const [h, o] of [[10.6, 0.8], [10.6, -0.8], [9.6, 0.5]]) {
    const pa = [a.x - Math.sin(a.ang) * o, a.y + h, a.n + Math.cos(a.ang) * o], pb = [b.x - Math.sin(b.ang) * o, b.y + h, b.n + Math.cos(b.ang) * o];
    const N = 6; let last = null;
    for (let i = 0; i <= N; i++) {
      const t = i / N, sag = 0.55 * 4 * t * (1 - t);
      const v = [pa[0] + (pb[0] - pa[0]) * t, pa[1] + (pb[1] - pa[1]) * t - sag, -(pa[2] + (pb[2] - pa[2]) * t)];
      if (last) pts.push(...last, ...v); last = v;
    }
  }
  const wg = new THREE.BufferGeometry(); wg.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  grp.add(new THREE.LineSegments(wg, new THREE.LineBasicMaterial({ color: '#2b2d30', transparent: true, opacity: 0.75 })));
  return grp;
}
