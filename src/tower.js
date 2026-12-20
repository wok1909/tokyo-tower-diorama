import * as THREE from 'three';

// Procedural Tokyo Tower (333 m). Real proportions: leg span ~84 m at ground,
// main deck 145–155 m, top deck ~250 m, antenna to 333 m. Painted in
// international orange / white bands.
const ORANGE = new THREE.Color('#e0532a');
const WHITE = new THREE.Color('#eeece6');
const GREY = new THREE.Color('#a9aeb3');

const BANDS = [
  [0, 96, 'o'], [96, 122, 'w'], [122, 145, 'o'], [145, 156, 'd'], [156, 184, 'o'], [184, 208, 'w'], [208, 232, 'o'], [232, 247, 'w'], [247, 256, 'd'],
  [256, 276, 'o'], [276, 293, 'w'], [293, 310, 'o'], [310, 322, 'w'], [322, 334, 'o'],
];
function bandAt(h) { for (const b of BANDS) if (h >= b[0] && h < b[1]) return b[2]; return 'o'; }
function colorAt(h) { const b = bandAt(h); return b === 'w' ? WHITE : b === 'd' ? GREY : ORANGE; }

export function width(h) {
  if (h <= 250) return 8.6 + 75.4 * Math.pow(1 - h / 300, 2.55);
  return Math.max(1.4, 8.6 - (h - 250) * 0.11);
}

export function buildTower(baseY) {
  const group = new THREE.Group();
  const members = [];   // {a:Vector3, b:Vector3, t:thickness}
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const beam = (a, b, t) => members.push({ a, b, t });

  // level heights: denser near bottom
  const levels = [];
  for (let h = 0; h < 250; ) { levels.push(h); h += h < 60 ? 7.5 : h < 150 ? 6.5 : 5.5; }
  levels.push(250);
  const archTop = 46;           // big arches between legs
  const legW = (h) => Math.max(1.0, 0.115 * width(h));

  // corner leg positions: each corner is a square of 4 chords of size legW, pointing outwards
  const corners = [[1, 1], [-1, 1], [-1, -1], [1, -1]];
  const legChord = (ci, k, h) => {
    const w = width(h) / 2, lw = legW(h);
    const [sx, sz] = corners[ci];
    const ox = k & 1 ? 0 : -lw, oz = k & 2 ? 0 : -lw;
    return V(sx * (w + ox), h, sz * (w + oz));
  };

  // 1) leg chords + leg lattice
  for (let i = 0; i < levels.length - 1; i++) {
    const h0 = levels[i], h1 = levels[i + 1];
    for (let ci = 0; ci < 4; ci++) {
      const p0 = [0, 1, 2, 3].map((k) => legChord(ci, k, h0));
      const p1 = [0, 1, 2, 3].map((k) => legChord(ci, k, h1));
      const t = Math.max(0.35, 0.05 * legW(h0) + 0.25);
      for (let k = 0; k < 4; k++) beam(p0[k], p1[k], t * 1.5);
      // faces of the leg box: k pairs (0,1),(1,3),(3,2),(2,0)
      if (h0 < 230) {
        for (const [a, b] of [[0, 1], [1, 3], [3, 2], [2, 0]]) {
          beam(p0[a], p1[b], t * 0.7);
          beam(p0[b], p1[a], t * 0.7);
          beam(p0[a], p0[b], t * 0.7);
        }
      }
    }
  }

  // 2) main faces between legs: X bracing above arches, horizontal struts
  const faceEdge = (h, f, side) => {
    // inner chord of leg at face f; side 0 = left corner, 1 = right corner
    const ci = (f + side) % 4;
    const w = width(h) / 2, lw = legW(h);
    const [sx, sz] = corners[ci];
    return V(sx * (w - lw), h, sz * (w - lw));
  };
  for (let i = 0; i < levels.length - 1; i++) {
    const h0 = levels[i], h1 = levels[i + 1];
    for (let f = 0; f < 4; f++) {
      const a0 = faceEdge(h0, f, 0), b0 = faceEdge(h0, f, 1), a1 = faceEdge(h1, f, 0), b1 = faceEdge(h1, f, 1);
      if (h1 <= archTop + 8) continue;
      const span = a0.distanceTo(b0);
      const t = span > 30 ? 0.65 : 0.45;
      // subdivide wide faces into panels
      const panels = Math.max(1, Math.round(span / 14));
      for (let p = 0; p < panels; p++) {
        const s0 = p / panels, s1 = (p + 1) / panels;
        const q00 = a0.clone().lerp(b0, s0), q01 = a0.clone().lerp(b0, s1);
        const q10 = a1.clone().lerp(b1, s0), q11 = a1.clone().lerp(b1, s1);
        beam(q00, q11, t);
        beam(q01, q10, t);
        if (p > 0) beam(q00, q10, t * 0.8);
      }
      beam(a0, b0, t * 1.2);
    }
  }
  // arches (catenary-ish) on each face
  for (let f = 0; f < 4; f++) {
    const segs = 18;
    let prev = null;
    for (let s = 0; s <= segs; s++) {
      const u = s / segs;
      const h = 4 + (archTop - 4) * Math.sin(Math.PI * u) ** 0.55;
      const a = faceEdge(h, f, 0), b = faceEdge(h, f, 1);
      const p = a.clone().lerp(b, u);
      if (prev) beam(prev, p, 1.1);
      // spandrel verticals from arch to first full level
      if (s % 3 === 0 && s > 0 && s < segs) {
        const top = faceEdge(archTop + 8, f, 0).lerp(faceEdge(archTop + 8, f, 1), u);
        beam(p, top, 0.45);
      }
      prev = p;
    }
  }

  // 3) antenna lattice 250-300, then mast
  for (let h = 250; h < 300; h += 4) {
    const w0 = width(h) / 2, w1 = width(h + 4) / 2;
    for (let c = 0; c < 4; c++) {
      const [sx, sz] = corners[c], [tx, tz] = corners[(c + 1) % 4];
      beam(V(sx * w0, h, sz * w0), V(sx * w1, h + 4, sz * w1), 0.35);
      beam(V(sx * w0, h, sz * w0), V(tx * w1, h + 4, tz * w1), 0.18);
      beam(V(tx * w0, h, tz * w0), V(sx * w1, h + 4, sz * w1), 0.18);
    }
  }
  beam(V(0, 300, 0), V(0, 333, 0), 1.1);
  beam(V(0, 300, 0), V(0, 318, 0), 1.6);

  // 3b) stepped antenna mast with platforms (digital antenna sections)
  members.splice(members.length - 2, 2);
  const mast = [[300, 310, 3.0], [310, 318, 2.3], [318, 326, 1.6], [326, 333, 0.9]];
  for (const [y0, y1, w] of mast) {
    for (const [sx, sz] of corners) beam(V(sx * w / 2, y0, sz * w / 2), V(sx * w / 2 * 0.9, y1, sz * w / 2 * 0.9), 0.22);
    for (let y = y0; y < y1; y += 2) for (let c = 0; c < 4; c++) {
      const [sx, sz] = corners[c], [tx, tz] = corners[(c + 1) % 4], hw = w / 2;
      beam(V(sx * hw, y, sz * hw), V(tx * hw, y + 2, tz * hw), 0.08);
    }
    beam(V(0, y0, 0), V(0, y1, 0), w * 0.62);
  }
  // 3c) horizontal diaphragms (plan X-bracing) at the main panel points
  for (const h of [54, 96, 122, 145, 184, 208, 232, 250, 276]) {
    const p = corners.map(([sx, sz]) => { const w = width(h) / 2 - legW(h) / 2; return V(sx * w, h, sz * w); });
    beam(p[0], p[2], 0.5); beam(p[1], p[3], 0.5);
    for (let c = 0; c < 4; c++) beam(p[c], p[(c + 1) % 4], 0.55);
  }
  // 3d) central elevator shaft (FootTown roof -> main deck) as a light lattice box
  const EX = 4.2, EZ = 3.0, E0 = 23, E1 = 145;
  const ec = [[-EX, -EZ], [EX, -EZ], [EX, EZ], [-EX, EZ]];
  for (const [x, z] of ec) beam(V(x, E0, z), V(x, E1, z), 0.45);
  for (let y = E0; y < E1; y += 4) for (let c = 0; c < 4; c++) {
    const [ax, az] = ec[c], [bx, bz] = ec[(c + 1) % 4];
    beam(V(ax, y, az), V(bx, y, bz), 0.22);
    if ((y / 4) % 2 < 1) beam(V(ax, y, az), V(bx, y + 4, bz), 0.12); else beam(V(bx, y, bz), V(ax, y + 4, az), 0.12);
  }
  // struts tying the shaft to the legs every ~20 m
  for (let y = 40; y < E1; y += 20) {
    const w = width(y) / 2 - legW(y);
    for (let c = 0; c < 4; c++) { const [sx, sz] = corners[c]; beam(V(sx * EX, y, sz * EZ), V(sx * w, y, sz * w), 0.28); }
  }
  // 3e) outdoor staircase (600 steps) beside the shaft: switchback flights in a caged frame
  const SX = EX + 0.4, SX1 = EX + 3.6, SZ0 = -3.2, SZ1 = 3.2;
  for (const [x, z] of [[SX, SZ0], [SX1, SZ0], [SX1, SZ1], [SX, SZ1]]) beam(V(x, E0, z), V(x, 150, z), 0.25);
  for (let y = E0, k = 0; y < 150; y += 3.6, k++) {
    const za = k % 2 ? SZ1 : SZ0, zb = k % 2 ? SZ0 : SZ1;
    for (const x of [SX + 0.5, SX1 - 0.5]) beam(V(x, y, za), V(x, y + 3.6, zb), 0.16);      // stringers
    beam(V(SX, y, za), V(SX1, y, za), 0.2);                                                // landing
    if (k % 3 === 0) { beam(V(SX, y, SZ0), V(SX1, y, SZ0), 0.12); beam(V(SX, y, SZ1), V(SX1, y, SZ1), 0.12); }
  }
  // 3f) concrete footings under each leg
  const footings = corners.map(([sx, sz]) => { const w = width(0) / 2 - legW(0) / 2; return [sx * w, sz * w]; });

  // build instanced mesh of beams (unit box along +Y)
  const box = new THREE.BoxGeometry(1, 1, 1); box.translate(0, 0.5, 0);
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.55, metalness: 0.15 });
  const mesh = new THREE.InstancedMesh(box, mat, members.length);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = V(0, 1, 0), s = V(1, 1, 1), dir = V(0, 0, 0), pos = V(0, 0, 0);
  const band = new Float32Array(members.length);
  members.forEach((mb, i) => {
    dir.subVectors(mb.b, mb.a); const L = dir.length(); dir.normalize();
    q.setFromUnitVectors(up, dir);
    s.set(mb.t, L, mb.t);
    pos.copy(mb.a); pos.y += baseY;
    m.compose(pos, q, s);
    mesh.setMatrixAt(i, m);
    const hm = (mb.a.y + mb.b.y) / 2;
    mesh.setColorAt(i, colorAt(hm));
    band[i] = bandAt(hm) === 'w' ? 1 : 0;
  });
  box.setAttribute('aBand', new THREE.InstancedBufferAttribute(band, 1));
  mesh.castShadow = true; mesh.receiveShadow = true;
  group.add(mesh);

  // 4) decks
  const mcv = document.createElement('canvas'); mcv.width = 64; mcv.height = 32;
  { const g = mcv.getContext('2d'); g.fillStyle = '#ffffff'; g.fillRect(0, 0, 64, 32); g.fillStyle = '#d9dde0'; for (let x = 0; x < 64; x += 16) g.fillRect(x, 0, 2, 32); g.fillRect(0, 0, 64, 2); g.fillRect(0, 30, 64, 2); }
  const mtex = new THREE.CanvasTexture(mcv); mtex.colorSpace = THREE.SRGBColorSpace; mtex.wrapS = THREE.RepeatWrapping; mtex.repeat.set(24, 1);
  const deckMat = new THREE.MeshStandardMaterial({ color: '#4a6274', map: mtex, roughness: 0.2, metalness: 0.75, envMapIntensity: 1.6 });
  const frameMat = new THREE.MeshStandardMaterial({ color: '#e9e7e2', roughness: 0.6 });
  const deck = (y0, y1, r, rTop) => {
    const g = new THREE.CylinderGeometry(rTop, r, y1 - y0, 8, 1, false); g.rotateY(Math.PI / 8); g.translate(0, (y0 + y1) / 2 + baseY, 0);
    const glass = new THREE.Mesh(g, deckMat); glass.castShadow = true; group.add(glass);
    for (const [yy, rr] of [[y0, r], [y1, rTop]]) {
      const ring = new THREE.CylinderGeometry(rr + 0.6, rr + 0.6, 1.2, 8); ring.rotateY(Math.PI / 8); ring.translate(0, yy + baseY, 0);
      const rm = new THREE.Mesh(ring, frameMat); rm.castShadow = true; group.add(rm);
    }
    return glass;
  };
  const main1 = deck(145, 150, 17.5, 18.8);
  const main2 = deck(150.6, 155, 18.2, 17.2);
  const top = deck(248, 252.5, 7.6, 7.2);
  // roof caps
  for (const [y, r] of [[155.6, 16.5], [253, 6.6]]) {
    const g = new THREE.CylinderGeometry(r * 0.7, r, 1.4, 8); g.rotateY(Math.PI / 8); g.translate(0, y + baseY, 0);
    const c = new THREE.Mesh(g, frameMat); c.castShadow = true; group.add(c);
  }

  // deck undersides: steel soffit + handrail band on the roof of the main deck
  const soff = (y, r, r2) => { const g = new THREE.CylinderGeometry(r, r2, 2.2, 8, 1, false); g.rotateY(Math.PI / 8); g.translate(0, y + baseY, 0); const c = new THREE.Mesh(g, frameMat); c.castShadow = true; group.add(c); };
  soff(143.6, 17.6, 15.2); soff(246.8, 7.6, 6.4);
  // roof equipment on main deck
  for (const [x, z, w, d, h] of [[9, 4, 6, 4, 2.6], [-8, -6, 5, 5, 2.2]]) {
    const g = new THREE.BoxGeometry(w, h, d); g.translate(x, 156.3 + h / 2 + baseY, z);
    const c = new THREE.Mesh(g, frameMat); c.castShadow = true; group.add(c);
  }
  // footings
  const conc = new THREE.MeshStandardMaterial({ color: '#b9b4aa', roughness: 0.95 });
  for (const [x, z] of footings) {
    const g = new THREE.BoxGeometry(13, 4, 13); g.translate(x, baseY + 1.2, z);
    const c = new THREE.Mesh(g, conc); c.castShadow = c.receiveShadow = true; group.add(c);
  }
  // landmark-light floodlight housings: small boxes on the leg feet and the main-deck roof rim
  const fl = new THREE.InstancedMesh(new THREE.BoxGeometry(0.9, 0.7, 0.9), new THREE.MeshStandardMaterial({ color: '#7d8287', roughness: 0.6 }), 4 * 10 + 16);
  { const m4 = new THREE.Matrix4(); let i = 0;
    for (const [x, z] of footings) for (let k = 0; k < 10; k++) { const a = (k / 10) * Math.PI * 2; m4.makeTranslation(x + Math.cos(a) * 8.5, baseY + 3.6, z + Math.sin(a) * 8.5); fl.setMatrixAt(i++, m4); }
    for (let k = 0; k < 16; k++) { const a = (k / 16) * Math.PI * 2; m4.makeTranslation(Math.cos(a) * 15.5, baseY + 157.2, Math.sin(a) * 15.5); fl.setMatrixAt(i++, m4); } }
  fl.castShadow = true; group.add(fl);

  // 6) lights
  const lamps = [];   // aviation lights (red)
  lamps.push([0, 333.5, 0]);
  for (const c of corners) { lamps.push([c[0] * 17, 157, c[1] * 17]); lamps.push([c[0] * 6.5, 254, c[1] * 6.5]); lamps.push([c[0] * 1.8, 302, c[1] * 1.8]); }

  return { group, beams: mesh, decks: [main1, main2, top], lamps, deckMat };
}
