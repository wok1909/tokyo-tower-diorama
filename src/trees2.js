import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// Detailed trees (after Namsan): real branch skeletons + leaf cards cut out by a per-species leaf texture.
// Species and forms follow the Street View / Minato-ku survey:
//   0 クスノキ  short trunk, thick spreading limbs, broad dome (Shiba Park giants, 桜田通り)
//   1 サクラ    low wide vase, dark bark (park south lots, 増上寺)
//   2 イチョウ  central leader, ascending laterals, pruned narrow cone (第一京浜, 日比谷通り, 麻布通り)
//   3 モミジ    low dome of fine twigs (もみじ谷, 増上寺)
//   4 ケヤキ    tall vase, many upright limbs
//   5 マツ      layered horizontal pads
//   6 ハナミズキ small layered dome (外苑東通り, 環状三号, side streets)
//   7 エンジュ  open round crown, fine pinnate leaves (日比谷通り west side)
//   8 シダレヤナギ  hanging strands (大門通り by 増上寺)
//   9 シダレザクラ weeping cherry (増上寺)
// Geometry is in a unit box: x,z in [-0.5,0.5] (crown diameter = 1), y in [0,1] (height = 1).
const V = (x, y, z) => new THREE.Vector3(x, y, z);
function rng(s) { let a = s >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

const SP = [
  { trunk: 0.22, cy: 0.6, rx: 0.5, ry: 0.38, limbs: 5, theta: 52, depth: 3, kids: 3, spread: 0.85, lenK: 0.72, cards: 6, card: 0.17, r0: 0.045, bark: '#4b4038', tex: 'kusu' },
  { trunk: 0.24, cy: 0.6, rx: 0.5, ry: 0.32, limbs: 4, theta: 58, depth: 3, kids: 3, spread: 0.95, lenK: 0.7, cards: 5, card: 0.18, r0: 0.04, bark: '#3b302d', tex: 'sakura' },
  { trunk: 0.1, cy: 0.56, rx: 0.5, ry: 0.46, cone: true, leader: true, laterals: 13, theta: 52, depth: 2, kids: 2, spread: 0.7, lenK: 0.6, cards: 5, card: 0.17, along: true, r0: 0.032, bark: '#5b534b', tex: 'ginkgo' },
  { trunk: 0.18, cy: 0.58, rx: 0.5, ry: 0.36, limbs: 4, theta: 55, depth: 3, kids: 3, spread: 1.0, lenK: 0.68, cards: 6, card: 0.16, r0: 0.032, bark: '#4a4440', tex: 'maple' },
  { trunk: 0.3, cy: 0.62, rx: 0.5, ry: 0.35, limbs: 6, theta: 30, depth: 3, kids: 3, spread: 0.6, lenK: 0.7, cards: 6, card: 0.15, r0: 0.032, bark: '#6c645b', tex: 'keyaki' },
  { trunk: 0.38, cy: 0.68, rx: 0.5, ry: 0.3, limbs: 6, theta: 78, depth: 2, kids: 3, spread: 0.9, lenK: 0.6, cards: 6, card: 0.2, pads: true, r0: 0.04, bark: '#5a4536', tex: 'pine' },
  { trunk: 0.24, cy: 0.6, rx: 0.5, ry: 0.36, limbs: 4, theta: 60, depth: 3, kids: 3, spread: 0.95, lenK: 0.66, cards: 6, card: 0.18, r0: 0.032, bark: '#55504a', tex: 'dogwood' },
  { trunk: 0.26, cy: 0.6, rx: 0.5, ry: 0.38, limbs: 4, theta: 50, depth: 3, kids: 3, spread: 0.9, lenK: 0.7, cards: 6, card: 0.17, r0: 0.034, bark: '#4c463e', tex: 'enju' },
  { trunk: 0.32, cy: 0.62, rx: 0.5, ry: 0.4, limbs: 5, theta: 42, depth: 2, kids: 3, spread: 0.8, lenK: 0.6, weep: true, cards: 9, card: 0.1, r0: 0.04, bark: '#4e4a40', tex: 'willow' },
  { trunk: 0.3, cy: 0.6, rx: 0.5, ry: 0.36, limbs: 5, theta: 40, depth: 2, kids: 3, spread: 0.8, lenK: 0.6, weep: true, cards: 9, card: 0.12, r0: 0.04, bark: '#3b302d', tex: 'sakura' },
];
export const DETAIL_SPECIES = SP.length;

// crown envelope: 0 at the centre, 1 on the surface
function envF(S, p) {
  const h = Math.hypot(p.x, p.z);
  if (S.cone) { const t = (p.y - (S.cy - S.ry)) / (2 * S.ry); const r = S.rx * Math.max(0.04, 1.08 - t) * 0.95; return Math.max(h / r, Math.abs(p.y - S.cy) / S.ry); }
  return Math.sqrt((h / S.rx) ** 2 + ((p.y - S.cy) / S.ry) ** 2);
}

function skeleton(S, R) {
  const segs = [], tips = [], joints = [];
  const C = V(0, S.cy, 0);
  const rnd = () => V(R() - 0.5, R() - 0.5, R() - 0.5).multiplyScalar(2);
  const perp = (d) => { const a = Math.abs(d.y) < 0.9 ? V(0, 1, 0) : V(1, 0, 0); return a.cross(d).normalize(); };
  function branch(p, d, L, r, k, rFrom = r) {
    let q = p.clone(); const dir = d.clone();
    const n = k === 0 ? 2 : k === 1 ? 2 : 1;
    for (let i = 0; i < n; i++) {
      dir.addScaledVector(rnd(), k === 0 ? 0.05 : 0.22);
      if (S.weep && k >= 1) dir.y -= 0.55 * (k / S.depth) * ((i + 1) / n) + (k === S.depth ? 0.6 : 0);
      if (S.gravity) dir.y -= S.gravity;
      dir.normalize();
      let q2 = q.clone().addScaledVector(dir, L / n);
      if (k > 0 && envF(S, q2) > 1.02) { dir.lerp(C.clone().sub(q).normalize(), 0.45).normalize(); q2 = q.clone().addScaledVector(dir, L / n * 0.7); }
      if (q2.y < 0.04) q2.y = 0.04;
      const t0 = i / n, t1 = (i + 1) / n;
      segs.push({ a: q, b: q2, ra: i === 0 ? Math.max(r, Math.min(rFrom * 0.82, r * 1.7)) : r * (1 - 0.28 * t0), rb: r * (1 - 0.28 * t1), k });
      q = q2;
    }
    if (k >= S.depth) { tips.push({ p: q, d: dir.clone(), k }); return; }
    const rEnd = r * 0.72; if (k <= 1) joints.push({ p: q.clone(), r: rEnd * 1.04 });
    const nk = S.kids + (R() < 0.35 ? 1 : 0);
    for (let c = 0; c < nk; c++) {
      const ax = perp(dir).applyAxisAngle(dir, (c / nk) * Math.PI * 2 + R() * 1.2);
      const cd = dir.clone().applyAxisAngle(ax, S.spread * (0.45 + 0.55 * R()));
      if (!S.weep) cd.y += 0.15; cd.normalize();
      branch(q, cd, L * S.lenK * (0.8 + 0.4 * R()), r * 0.6, k + 1, rEnd);
    }
    if (R() < 0.6) branch(q, dir, L * S.lenK * 0.9, r * 0.72, k + 1, rEnd);
  }
  // trunk
  const top = V((R() - 0.5) * 0.04, S.trunk, (R() - 0.5) * 0.04);
  if (S.leader) {
    // central leader to near the top, laterals ascending, shorter upward (pruned cone)
    segs.push({ a: V(0, -0.012, 0), b: V(0, 0.03, 0), ra: S.r0 * 1.7, rb: S.r0 * 1.05, k: 0 });
    let prev = V(0, 0.03, 0); const NS = 7;
    for (let i = 1; i <= NS; i++) { const y = 0.94 * i / NS, q = V((R() - 0.5) * 0.02, y, (R() - 0.5) * 0.02); segs.push({ a: prev, b: q, ra: S.r0 * (1 - 0.8 * (i - 1) / NS), rb: S.r0 * (1 - 0.8 * i / NS), k: 0 }); prev = q; }
    for (let i = 0; i < S.laterals; i++) {
      const y = S.trunk + (0.9 - S.trunk) * (i / (S.laterals - 1)) + (R() - 0.5) * 0.03;
      const a = i * 2.39996 + R() * 0.5, th = (S.theta + (R() - 0.5) * 16) * Math.PI / 180;
      const d = V(Math.cos(a) * Math.sin(th), Math.cos(th), Math.sin(a) * Math.sin(th));
      const t = (y - (S.cy - S.ry)) / (2 * S.ry), reach = S.rx * Math.max(0.08, 1.08 - t) * 0.9;
      branch(V(0, y, 0), d, reach / Math.sin(th) * 0.8, S.r0 * 0.4 * (1 - 0.5 * i / S.laterals), 1);
    }
  } else {
    const m1 = V(top.x * 0.2 + (R() - 0.5) * 0.012, S.trunk * 0.4, top.z * 0.2 + (R() - 0.5) * 0.012);
    segs.push({ a: V(0, -0.012, 0), b: V(0, 0.022, 0), ra: S.r0 * 1.55, rb: S.r0 * 1.3, k: 0 });      // root flare, in two steps so it reads as a curve
    segs.push({ a: V(0, 0.022, 0), b: V(0, 0.07, 0), ra: S.r0 * 1.3, rb: S.r0 * 1.14, k: 0 });
    segs.push({ a: V(0, 0.07, 0), b: m1, ra: S.r0 * 1.14, rb: S.r0 * 1.08, k: 0 });
    segs.push({ a: m1, b: top, ra: S.r0 * 1.08, rb: S.r0, k: 0 });
    joints.push({ p: m1.clone(), r: S.r0 * 1.08 }, { p: top.clone(), r: S.r0 * 1.1 });
    for (let i = 0; i < S.limbs; i++) {
      const a = (i / S.limbs) * Math.PI * 2 + R() * 0.8, th = (S.theta + (R() - 0.5) * 18) * Math.PI / 180;
      const d = V(Math.cos(a) * Math.sin(th), Math.cos(th), Math.sin(a) * Math.sin(th));
      const start = top.clone().add(V(0, (R() - 0.3) * 0.06, 0));
      // limb length: roughly to 55% of the way to the envelope along d
      let L = 0.05; while (L < 1 && envF(S, start.clone().addScaledVector(d, L)) < 0.92) L += 0.02;
      branch(start, d, L * (S.pads ? 0.75 : 0.62), S.r0 * 0.68, 1, S.r0);
    }
  }
  return { segs, tips, joints };
}

function tube(a, b, ra, rb, rad) {
  const d = b.clone().sub(a), L = d.length();
  const g = new THREE.CylinderGeometry(rb, ra, L, rad, 1, true);
  g.translate(0, L / 2, 0);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), d.normalize()));
  g.translate(a.x, a.y, a.z); g.deleteAttribute('uv');
  return g;
}

function buildGeo(sp, variant) {
  const S = SP[sp], R = rng(1000 + sp * 97 + variant * 13);
  const { segs, tips, joints } = skeleton(S, R);
  const parts = [];
  for (const s of segs) { if (s.k >= 3 || (s.k >= 2 && S.depth <= 2)) continue; const rad = s.k === 0 ? 10 : s.k === 1 ? 7 : 5; if (s.ra > 0.0015) parts.push(tube(s.a, s.b, Math.max(s.ra, 0.002), Math.max(s.rb, 0.0015), rad)); }
  for (const j of joints) { if (j.r < 0.004) continue; const g = new THREE.SphereGeometry(j.r, 8, 5); g.translate(j.p.x, j.p.y, j.p.z); g.deleteAttribute('uv'); parts.push(g); }
  const bark = mergeGeometries(parts);
  // leaf cards
  const pos = [], nrm = [], uv = [], ao = [];
  const C = V(0, S.cy, 0);
  const card = (c, n, w, h, rot, hang) => {
    let u, v;
    if (hang) { u = V(-n.z, 0, n.x).normalize(); v = V(0, -1, 0); }
    else { u = (Math.abs(n.y) < 0.95 ? V(0, 1, 0) : V(1, 0, 0)).cross(n).normalize(); v = n.clone().cross(u).normalize(); const cs = Math.cos(rot), sn = Math.sin(rot); const u2 = u.clone().multiplyScalar(cs).addScaledVector(v, sn); v = v.clone().multiplyScalar(cs).addScaledVector(u, -sn); u = u2; }
    const P = hang ? [c.clone().addScaledVector(u, -w / 2), c.clone().addScaledVector(u, w / 2), c.clone().addScaledVector(u, w / 2).addScaledVector(v, h), c.clone().addScaledVector(u, -w / 2).addScaledVector(v, h)]
      : [c.clone().addScaledVector(u, -w / 2).addScaledVector(v, -h / 2), c.clone().addScaledVector(u, w / 2).addScaledVector(v, -h / 2), c.clone().addScaledVector(u, w / 2).addScaledVector(v, h / 2), c.clone().addScaledVector(u, -w / 2).addScaledVector(v, h / 2)];
    const UV = [[0, 0], [1, 0], [1, 1], [0, 1]];
    for (const i of [0, 1, 2, 0, 2, 3]) {
      const p = P[i];
      if (p.y < 0.02) p.y = 0.02;
      // crown-shaped normal for soft volumetric shading
      const g = V(p.x / S.rx, (p.y - C.y) / S.ry, p.z / S.rx); const gl = g.length() || 1; g.multiplyScalar(1 / gl);
      const m = g.multiplyScalar(0.78).addScaledVector(n, 0.22).normalize();
      pos.push(p.x, p.y, p.z); nrm.push(m.x, m.y, m.z); uv.push(UV[i][0], UV[i][1]);
      const outer = Math.min(1, envF(S, p));
      ao.push(Math.min(1, (0.62 + 0.38 * outer * outer) * (0.72 + 0.28 * Math.min(1, Math.max(0, (p.y - (S.cy - S.ry)) / (1.6 * S.ry))))));
    }
  };
  const rnd = () => V(R() - 0.5, R() - 0.5, R() - 0.5).multiplyScalar(2);
  const outward = (p) => { const g = V(p.x / S.rx, (p.y - S.cy) / S.ry, p.z / S.rx); return g.lengthSq() > 1e-6 ? g.normalize() : V(0, 1, 0); };
  for (const t of tips) {
    if (S.weep) {
      for (let i = 0; i < S.cards; i++) {
        const c = t.p.clone().add(rnd().multiplyScalar(0.05)); c.y += 0.02;
        const len = Math.min(c.y - 0.06, 0.16 + R() * 0.3);
        if (len > 0.05) card(c, V(Math.cos(R() * 6.28), 0, Math.sin(R() * 6.28)), S.card * (0.7 + R() * 0.6), len, 0, true);
      }
      continue;
    }
    for (let i = 0; i < Math.ceil(S.cards * 0.6); i++) {
      const c = t.p.clone().add(rnd().multiplyScalar(S.card * 0.55)).addScaledVector(t.d, S.card * 0.25);
      c.lerp(C, 0.08 + 0.3 * R());   // pulled into the crown, not all on the skin
      if (envF(S, c) > 1.0) c.lerp(C, 0.15);
      let n = outward(c).add(rnd().multiplyScalar(S.pads ? 0.35 : 0.9)); if (S.pads) n.y += 1.2; n.normalize();
      const sz = S.card * (0.9 + R() * 0.5);
      card(c, n, sz, sz, R() * 6.28, false);
    }
  }
  // fill the body of the crown: most of it between a quarter and three quarters of the radius, facing every way,
  // so it reads as a mass from below and from inside as well as from outside
  const NF = Math.max(S.fill ?? 0, Math.round((pos.length / 18) * (S.weep ? 1.6 : 1.0)));
  for (let i = 0, tries = 0; i < NF && tries < NF * 60; tries++) {
    const c = V((R() - 0.5) * 2 * S.rx, S.cy + (R() - 0.5) * 2 * S.ry, (R() - 0.5) * 2 * S.rx);
    const f = envF(S, c), lo = S.pads ? 0.45 : 0.2;
    if (f > 0.9 || f < lo || c.y < S.trunk + 0.03) continue;
    if (f > 0.75 && R() < 0.6) continue;                       // thin towards the skin: the tip cards are there already
    i++;
    if (S.weep) { const len = Math.min(c.y - 0.06, 0.16 + R() * 0.3); if (len > 0.05) card(c, V(Math.cos(R() * 6.28), 0, Math.sin(R() * 6.28)), S.card * (0.9 + R() * 0.7), len, 0, true); continue; }
    let n = outward(c).multiplyScalar(S.pads ? 0.3 : 0.45 * f).add(rnd().multiplyScalar(S.pads ? 0.3 : 1.0)); if (S.pads) n.y += 1.2; n.normalize();
    const sz = S.card * (0.95 + R() * 0.45);
    card(c, n, sz, sz, R() * 6.28, false);
  }
  if (S.along) for (const s of segs) {
    if (s.k < S.depth) continue;
    const L = s.a.distanceTo(s.b), m = Math.floor(L / (S.card * 0.7));
    for (let i = 0; i < m; i++) { const c = s.a.clone().lerp(s.b, (i + 0.5) / m).add(rnd().multiplyScalar(S.card * 0.3)); const n = outward(c).add(rnd().multiplyScalar(0.9)).normalize(); const sz = S.card * (0.75 + R() * 0.4); card(c, n, sz, sz, R() * 6.28, false); }
  }
  const leaf = new THREE.BufferGeometry();
  leaf.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  leaf.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  leaf.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  leaf.setAttribute('aAO', new THREE.Float32BufferAttribute(ao, 1));
  return { bark, leaf };
}

// ---- leaf textures: a spray of leaves of the species' shape, grey (season colour comes per instance)
function leafTex(kind) {
  const N = 256, cv = document.createElement('canvas'); cv.width = cv.height = N;
  const g = cv.getContext('2d'), R = rng(kind.length * 7919 + kind.charCodeAt(0));
  const shade = () => { const l = Math.round(178 + R() * 77); return `rgb(${l},${l},${l})`; };
  const ovate = (x, y, a, s, w = 0.42) => { g.save(); g.translate(x, y); g.rotate(a); g.beginPath(); g.moveTo(0, -s); g.bezierCurveTo(s * w * 1.3, -s * 0.5, s * w * 1.2, s * 0.55, 0, s); g.bezierCurveTo(-s * w * 1.2, s * 0.55, -s * w * 1.3, -s * 0.5, 0, -s); g.fillStyle = shade(); g.fill(); g.strokeStyle = 'rgba(60,60,60,0.35)'; g.lineWidth = 1; g.beginPath(); g.moveTo(0, -s * 0.9); g.lineTo(0, s * 0.95); g.stroke(); g.restore(); };
  const fan = (x, y, a, s) => { g.save(); g.translate(x, y); g.rotate(a); g.beginPath(); g.moveTo(0, s * 0.9); g.lineTo(-s * 0.75, -s * 0.35); g.quadraticCurveTo(-s * 0.4, -s * 0.85, -s * 0.05, -s * 0.55); g.lineTo(0, -s * 0.35); g.lineTo(s * 0.05, -s * 0.55); g.quadraticCurveTo(s * 0.4, -s * 0.85, s * 0.75, -s * 0.35); g.closePath(); g.fillStyle = shade(); g.fill(); g.restore(); };
  const star = (x, y, a, s, k) => { g.save(); g.translate(x, y); g.rotate(a); g.beginPath(); for (let i = 0; i <= k * 2; i++) { const r = i % 2 ? s * 0.42 : s, t = (i / (k * 2)) * Math.PI * 2 - Math.PI / 2; g.lineTo(Math.cos(t) * r, Math.sin(t) * r); } g.fillStyle = shade(); g.fill(); g.restore(); };
  const cx = N / 2, cy = N / 2;
  const inDisk = () => { let x, y; do { x = R() * 2 - 1; y = R() * 2 - 1; } while (x * x + y * y > 1); return [cx + x * N * 0.42, cy + y * N * 0.42]; };
  g.lineCap = 'round';
  if (kind === 'willow') {
    for (let i = 0; i < 9; i++) {
      const x0 = 18 + i * 27 + (R() - 0.5) * 10; g.strokeStyle = 'rgba(90,90,80,0.8)'; g.lineWidth = 1.2; g.beginPath(); g.moveTo(x0, 0); g.quadraticCurveTo(x0 + (R() - 0.5) * 16, N / 2, x0 + (R() - 0.5) * 10, N); g.stroke();
      for (let y = 6; y < N - 4; y += 9) ovate(x0 + (R() - 0.5) * 6 + (y % 18 ? 5 : -5), y, (y % 18 ? 0.5 : -0.5) + (R() - 0.5) * 0.3, 11, 0.2);
    }
  } else if (kind === 'pine') {
    for (let i = 0; i < 38; i++) { const [x, y] = inDisk(); const a0 = R() * 6.28; g.strokeStyle = shade(); g.lineWidth = 2; for (let j = 0; j < 14; j++) { const a = a0 + (j / 14) * 6.28; g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * 20, y + Math.sin(a) * 20 * 0.6); g.stroke(); } }
  } else {
    // twigs first
    g.strokeStyle = 'rgba(80,70,60,0.85)'; g.lineWidth = 2;
    for (let i = 0; i < 6; i++) { const a = R() * 6.28; g.beginPath(); g.moveTo(cx, cy + N * 0.3); g.quadraticCurveTo(cx + Math.cos(a) * 30, cy, cx + Math.cos(a) * N * 0.38, cy + Math.sin(a) * N * 0.38); g.stroke(); }
    const n = { kusu: 95, sakura: 85, ginkgo: 75, maple: 70, keyaki: 130, dogwood: 55, enju: 0 }[kind] ?? 80;
    for (let i = 0; i < n; i++) {
      const [x, y] = inDisk(), a = R() * 6.28;
      if (kind === 'ginkgo') fan(x, y, a, 15 + R() * 6);
      else if (kind === 'maple') star(x, y, a, 15 + R() * 5, 5 + (R() < 0.4 ? 2 : 0));
      else if (kind === 'keyaki') ovate(x, y, a, 9 + R() * 3, 0.38);
      else if (kind === 'dogwood') ovate(x, y, a, 17 + R() * 5, 0.55);
      else ovate(x, y, a, kind === 'kusu' ? 14 + R() * 4 : 15 + R() * 5, kind === 'kusu' ? 0.45 : 0.42);
    }
    if (kind === 'enju') for (let i = 0; i < 40; i++) {
      const [x, y] = inDisk(), a = R() * 6.28, L = 34 + R() * 14; g.strokeStyle = 'rgba(90,90,80,0.8)'; g.lineWidth = 1;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * L, y + Math.sin(a) * L); g.stroke();
      for (let j = 1; j <= 5; j++) { const px = x + Math.cos(a) * L * j / 5.5, py = y + Math.sin(a) * L * j / 5.5; ovate(px + Math.cos(a + 1.57) * 5, py + Math.sin(a + 1.57) * 5, a + 1.57, 6, 0.5); ovate(px - Math.cos(a + 1.57) * 5, py - Math.sin(a + 1.57) * 5, a - 1.57, 6, 0.5); }
    }
  }
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

function leafMaterial(map, U) {
  const m = new THREE.MeshStandardMaterial({ map, alphaTest: 0.42, side: THREE.DoubleSide, roughness: 0.82, metalness: 0 });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = 'attribute float aAO; varying float vAO; varying vec3 vWN;\n' + sh.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
      vAO = aAO; vec3 nn = objectNormal;
      #ifdef USE_INSTANCING
        nn = mat3(instanceMatrix) * nn;
      #endif
      vWN = normalize(nn);`);
    sh.fragmentShader = 'uniform float uSnow; varying float vAO; varying vec3 vWN;\n' + sh.fragmentShader
      .replace('#include <normal_fragment_begin>', THREE.ShaderChunk.normal_fragment_begin.replace('normal *= faceDirection;', ''))
      .replace('#include <map_fragment>', `#include <map_fragment>
      diffuseColor.rgb *= vAO;
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.93, 0.95, 0.97), uSnow * smoothstep(0.35, 0.8, vWN.y) * 0.8);`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      totalEmissiveRadiance += diffuseColor.rgb * 0.07;   // light through the leaves`);
  };
  return m;
}

// trees: [{x, n, y, sp, r, h, rot, seed}] in the pilot zone. Only those near the viewer are drawn in detail
// (the rest keep the light crown mesh); onSwap(t, on) lets the caller hide / show the light crown.
export function buildDetailTrees(trees, U, onSwap) {
  const grp = new THREE.Group(), combos = [];
  const VAR = 3, tex = {};
  for (let sp = 0; sp < SP.length; sp++) {
    const list = trees.filter((t) => t.sp === sp);
    if (!list.length) continue;
    const S = SP[sp];
    tex[S.tex] = tex[S.tex] || leafTex(S.tex);
    const lm = leafMaterial(tex[S.tex], U);
    const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: tex[S.tex], alphaTest: 0.42, side: THREE.DoubleSide });
    const bm = new THREE.MeshStandardMaterial({ color: S.bark, roughness: 0.95 });
    bm.onBeforeCompile = (sh) => {
      sh.vertexShader = 'varying vec3 vBP;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vBP = position;');
      sh.fragmentShader = 'varying vec3 vBP;\n' + sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
        float ba = atan(vBP.z, vBP.x), bg = 0.5 + 0.5 * sin(ba * 13.0 + sin(vBP.y * 70.0 + ba * 2.0) * 1.6), bh = 0.5 + 0.5 * sin(vBP.y * 31.0 + ba * 3.0);
        diffuseColor.rgb *= (1.05 + 0.4 * bg) * (0.9 + 0.2 * bh) * mix(0.82, 1.0, smoothstep(0.0, 0.08, vBP.y));`);
    };
    for (let v = 0; v < VAR; v++) {
      const sub = list.filter((t) => Math.floor(t.seed * 997) % VAR === v);
      if (!sub.length) continue;
      const G = buildGeo(sp, v);
      const L = new THREE.InstancedMesh(G.leaf, lm, sub.length), B = new THREE.InstancedMesh(G.bark, bm, sub.length);
      L.setColorAt(0, new THREE.Color()); L.count = 0; B.count = 0; L.visible = B.visible = false;
      L.frustumCulled = B.frustumCulled = false;
      L.castShadow = B.castShadow = true; L.receiveShadow = B.receiveShadow = true; L.customDepthMaterial = depth;
      const ci = combos.length; sub.forEach((t) => { t.combo = ci; });
      combos.push({ L, B });
      grp.add(B, L);
    }
  }
  const C = 50, grid = new Map();
  for (const t of trees) { const k = Math.floor(t.x / C) * 10007 + Math.floor(t.n / C); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(t); }
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), ax = new THREE.Vector3(0, 1, 0), white = new THREE.Color(1, 1, 1);
  let active = new Set(), last = null;
  function update(x, n, R) {
    if (last && R > 0 && Math.hypot(x - last[0], n - last[1]) < 10 && Math.abs(R - last[2]) < R * 0.15) return false;
    if (!last && R <= 0 && !active.size) return false;
    last = R > 0 ? [x, n, R] : null;
    const now = new Set();
    if (R > 0) for (let gx = Math.floor((x - R) / C); gx <= Math.floor((x + R) / C); gx++) for (let gn = Math.floor((n - R) / C); gn <= Math.floor((n + R) / C); gn++) {
      const Lk = grid.get(gx * 10007 + gn); if (!Lk) continue;
      for (const t of Lk) if (Math.hypot(t.x - x, t.n - n) < R) now.add(t);
    }
    for (const t of active) if (!now.has(t)) onSwap(t, false);
    for (const t of now) if (!active.has(t)) onSwap(t, true);
    active = now;
    for (const c of combos) { c.L.count = 0; c.B.count = 0; }
    for (const t of now) {
      const c = combos[t.combo], i = c.B.count++;
      q.setFromAxisAngle(ax, t.rot); p.set(t.x, t.y - 0.3, -t.n); s.set(t.r * 2, t.h, t.r * 2); m.compose(p, q, s);
      c.B.setMatrixAt(i, m);
      if (t.leafHide) s.multiplyScalar(0.0001), m.compose(p, q, s);
      c.L.setMatrixAt(i, m); c.L.setColorAt(i, t.lc || white); c.L.count = i + 1;
    }
    for (const c of combos) { c.L.visible = c.L.count > 0; c.B.visible = c.B.count > 0; c.L.instanceMatrix.needsUpdate = c.B.instanceMatrix.needsUpdate = true; c.L.instanceColor.needsUpdate = true; }
    return true;
  }
  return { grp, update, refresh: () => { last = null; if (!active.size) return; const a = active; active = new Set(); for (const t of a) active.add(t); }, active: () => active };
}
