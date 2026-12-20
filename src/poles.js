import * as THREE from 'three';
import * as W from './world.js';
import { offsetLine, walk } from './osm.js';

// Utility poles + overhead wires on Tokyo's minor streets (电柱 / 電線): the single strongest street-level cue.
// Abstracted from street views around 芝大門 / 浜松町 / 虎ノ門: concrete pole ~12 m, two steel cross-arms carrying
// the distribution lines, a pole transformer on some, yellow/black guard band at the foot on narrow streets,
// telecom cable lower down, service drops across the street to the buildings opposite. Streetlights on these
// streets are pole-mounted, so the poles stand exactly on the side-street lamp positions.
const rnd = (i) => { const x = Math.sin(i * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };

function stripeTex() {
  const cv = document.createElement('canvas'); cv.width = 64; cv.height = 64;
  const x = cv.getContext('2d');
  x.fillStyle = '#1d1d1d'; x.fillRect(0, 0, 64, 64);
  x.fillStyle = '#e9c21b';
  for (let k = -64; k < 128; k += 32) { x.beginPath(); x.moveTo(k, 64); x.lineTo(k + 16, 64); x.lineTo(k + 80, 0); x.lineTo(k + 64, 0); x.closePath(); x.fill(); }
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(3, 4);
  return t;
}

export function buildPoles(d, skip) {
  const G = d.G, poles = [];                       // { x, n, g, tx, tn, ox, on, e, i }
  for (const e of G.edges) {
    if (e.up || e.tunnel || e.c < 9 || e.c > 12 || e.len < 20) continue;
    const side = e.id % 2 ? -1 : 1, list = [];
    const line = offsetLine(e.p, (e.w / 2 + 0.3) * side);
    walk(line, 32, (x, n) => {
      if (d.onRoad(x, n, 0.25) || d.onRoad.junction(x, n, 2) || d.onRoad.crossing(x, n, 1.5) || (skip && skip(x, n))) return;
      list.push([x, n]);
    });
    list.forEach(([x, n], i) => {
      // local street direction + the direction across the street (towards its centre)
      const a = list[Math.max(0, i - 1)], b = list[Math.min(list.length - 1, i + 1)];
      let tx = b[0] - a[0], tn = b[1] - a[1];
      if (list.length < 2) { const p0 = e.p[0], p1 = e.p[e.p.length - 1]; tx = p1[0] - p0[0]; tn = p1[1] - p0[1]; }
      const L = Math.hypot(tx, tn) || 1; tx /= L; tn /= L;
      const ox = tn * side, on = -tx * side;      // pointing into the road
      poles.push({ x, n, g: W.height(x, n), tx, tn, ox, on, e, i, k: poles.length, w: e.w });
    });
  }
  const grp = new THREE.Group();
  const N = poles.length;
  if (!N) return grp;
  const conc = new THREE.MeshStandardMaterial({ color: '#a3a29d', roughness: 0.85 });
  const steel = new THREE.MeshStandardMaterial({ color: '#7d8185', roughness: 0.5, metalness: 0.6 });
  const porcelain = new THREE.MeshStandardMaterial({ color: '#e8e6e0', roughness: 0.4 });
  const trans = new THREE.MeshStandardMaterial({ color: '#8f9497', roughness: 0.55, metalness: 0.3 });
  const band = new THREE.MeshStandardMaterial({ map: stripeTex(), roughness: 0.6 });
  const plate = new THREE.MeshStandardMaterial({ color: '#2f5f95', roughness: 0.5 });
  const plateW = new THREE.MeshStandardMaterial({ color: '#f1f1ec', roughness: 0.5 });
  const H = 12;
  const shaftG = new THREE.CylinderGeometry(0.13, 0.19, H, 10).translate(0, H / 2, 0);
  const armG = new THREE.BoxGeometry(1.8, 0.09, 0.09).translate(0.5, 0, 0);       // along local +x = across the street
  const insG = new THREE.CylinderGeometry(0.045, 0.06, 0.16, 6).translate(0, 0.12, 0);
  const trG = new THREE.CylinderGeometry(0.3, 0.3, 1.1, 12);
  const bandG = new THREE.CylinderGeometry(0.197, 0.197, 1.8, 12, 1, true).translate(0, 1.3, 0);
  const plateG = new THREE.BoxGeometry(0.03, 0.9, 0.26);
  const IM = (geo, mat, n) => { const m = new THREE.InstancedMesh(geo, mat, n); m.castShadow = true; m.receiveShadow = true; m.count = 0; grp.add(m); return m; };
  const shaft = IM(shaftG, conc, N), arm = IM(armG, steel, N * 2), ins = IM(insG, porcelain, N * 6), tr = IM(trG, trans, N), bd = IM(bandG, band, N), pl = IM(plateG, plate, N), pl2 = IM(plateG, plateW, N);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), Y = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1);
  const put = (im, x, y, n, rotY, s = one) => { q.setFromAxisAngle(Y, rotY); m4.compose(new THREE.Vector3(x, y, -n), q, s); im.setMatrixAt(im.count++, m4); };
  const ARM = [10.9, 9.7], TAP = [[-0.25, 0.45, 1.15], [0.2, 0.85]];
  const attach = new Map();                         // pole -> wire points [level][j] world
  for (const P of poles) {
    const rotY = Math.atan2(P.on, P.ox);            // local +x -> (ox, on) in (x, n): world x = ox, z = -on
    put(shaft, P.x, P.g, P.n, rotY);
    const pts = [];
    ARM.forEach((ay, li) => {
      put(arm, P.x, P.g + ay, P.n, rotY);
      pts.push(TAP[li].map((u) => { put(ins, P.x + P.ox * u, P.g + ay + 0.05, P.n + P.on * u, rotY); return [P.x + P.ox * u, P.g + ay + 0.25, P.n + P.on * u]; }));
    });
    pts.push([[P.x + P.ox * 0.2, P.g + 6.6, P.n + P.on * 0.2]]);                    // telecom cable
    attach.set(P.k, pts);
    if (rnd(P.k) < 0.35) put(tr, P.x - P.ox * 0.48, P.g + 8.1, P.n - P.on * 0.48, rotY);
    if (P.w < 7.5 || rnd(P.k + 3) < 0.3) put(bd, P.x, P.g, P.n, rotY);
    put(pl, P.x + P.ox * 0.2, P.g + 2.9, P.n + P.on * 0.2, rotY);
    if (rnd(P.k + 5) < 0.5) put(pl2, P.x + P.ox * 0.2, P.g + 3.9, P.n + P.on * 0.2, rotY);
  }
  for (const im of grp.children) im.instanceMatrix.needsUpdate = true;
  // ---- wires (thin lines; they read as hairlines from street level, hidden from the far map view)
  const seg = [];
  const sag = (A, B, drop, nS = 10) => {
    const L = Math.hypot(B[0] - A[0], B[2] - A[2]), s0 = drop ?? (0.25 + 0.018 * L);
    let prev = null;
    for (let i = 0; i <= nS; i++) {
      const t = i / nS, y = A[1] + (B[1] - A[1]) * t - 4 * s0 * t * (1 - t);
      const p = [A[0] + (B[0] - A[0]) * t, y, -(A[2] + (B[2] - A[2]) * t)];
      if (prev) seg.push(...prev, ...p);
      prev = p;
    }
  };
  const link = (P, Q) => {
    const a = attach.get(P.k), b = attach.get(Q.k);
    // match by level; flip the across-order if the two arms face opposite ways
    const flip = P.ox * Q.ox + P.on * Q.on < 0;
    for (let lv = 0; lv < 3; lv++) {
      const A = a[lv], B = b[lv];
      for (let j = 0; j < A.length; j++) sag(A[j], B[flip ? B.length - 1 - j : j], lv === 2 ? 0.55 + 0.02 * Math.hypot(A[j][0] - B[0][0], A[j][2] - B[0][2]) : undefined);
    }
  };
  // along each street
  const byEdge = new Map();
  for (const P of poles) { if (!byEdge.has(P.e.id)) byEdge.set(P.e.id, []); byEdge.get(P.e.id).push(P); }
  for (const list of byEdge.values()) for (let i = 1; i < list.length; i++) if (Math.hypot(list[i].x - list[i - 1].x, list[i].n - list[i - 1].n) < 48) link(list[i - 1], list[i]);
  // across junctions: the end pole of each street to the nearest end pole of another street at the same node
  const ends = new Map();
  for (const list of byEdge.values()) {
    const e = list[0].e;
    for (const [node, P] of [[e.a, list[0]], [e.b, list[list.length - 1]]]) {
      const [nx, nn] = G.nodes[node];
      if (Math.hypot(P.x - nx, P.n - nn) > 26) continue;
      if (!ends.has(node)) ends.set(node, []);
      ends.get(node).push(P);
    }
  }
  for (const list of ends.values()) {
    for (let i = 0; i < list.length; i++) {
      let best = null, bd2 = 42;
      for (let j = 0; j < list.length; j++) { if (j === i || list[j].e === list[i].e) continue; const dd = Math.hypot(list[i].x - list[j].x, list[i].n - list[j].n); if (dd < bd2) { bd2 = dd; best = list[j]; } }
      if (best && list[i].k < best.k) link(list[i], best);
    }
  }
  // service drops: across the street to the buildings opposite, and back to the near side
  for (const P of poles) {
    const top = attach.get(P.k)[1][0];
    for (let r = 0; r < 2; r++) {
      if (rnd(P.k * 3 + r) > (r ? 0.45 : 0.75)) continue;
      const along = (rnd(P.k * 7 + r) - 0.5) * 9, acr = r ? -(1.6 + rnd(P.k + r) * 1.5) : P.w + 0.8 + rnd(P.k * 5) * 1.2;
      const ex = P.x + P.ox * acr + P.tx * along, en = P.n + P.on * acr + P.tn * along;
      sag(top, [ex, W.height(ex, en) + 5.2 + rnd(P.k * 11 + r) * 1.6, en], 0.35, 8);
    }
  }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(seg, 3));
  const wires = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: '#1e2022', transparent: true, opacity: 0.9 }));
  wires.frustumCulled = false;
  grp.add(wires);
  grp.userData = { wires, count: N };
  return grp;
}
