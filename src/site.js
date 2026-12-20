import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import * as W from './world.js';
import { VTYPES, prof, colorize, wheels } from './roads.js';
import { classAt, ROAD_W } from './osm.js';

// Hand-built hero site around Tokyo Tower, laid out from the GSI aerial photo:
// tower/FootTown orientation, the NW coach + car park, the south coach bays,
// the paved forecourt, and the climbing footpaths/steps as real geometry.

export const TOWER_ROT = (-40 * Math.PI) / 180;      // legs point ~N/E/S/W (from the photo)
const D2R = Math.PI / 180;
const frame = (cx, cn, deg) => {
  const a = deg * D2R, ux = Math.cos(a), un = Math.sin(a), vx = -Math.sin(a), vn = Math.cos(a);
  const f = (u, v) => [cx + ux * u + vx * v, cn + un * u + vn * v];
  f.inv = (x, n) => { const dx = x - cx, dn = n - cn; return [dx * ux + dn * un, dx * vx + dn * vn]; };
  f.deg = deg;
  return f;
};
// car parks: frame (centre, long-axis angle), extent, coach strip and car double-row bands across the width (v)
const LOTS = [
  { f: frame(-52.3, 48.9, 68), L: 70, W: 34, bus: [4, 16.5], rows: [[-12.5, -7.5], [-7.5, -2.5]] },
  { f: frame(-18, -40, 34), L: 48, W: 16, bus: [-7, 6], rows: [] },
];
const PLAZA = { f: frame(0, 0, -40), h: 47 };          // forecourt square in the tower frame
const FT = { hu: 33, hv: 29 };                          // FootTown half extents (tower frame)

export function inSite(x, n) {
  for (const l of LOTS) { const [u, v] = l.f.inv(x, n); if (Math.abs(u) < l.L / 2 && Math.abs(v) < l.W / 2) return true; }
  const [u, v] = PLAZA.f.inv(x, n);
  return Math.abs(u) < PLAZA.h && Math.abs(v) < PLAZA.h;
}

// ------------------------------------------------------------------ ground paint (called from paintGround)
export function paintSite(g, s, season) {
  const P = (p) => [(p[0] + W.HALF) * s, (W.HALF - p[1]) * s];
  const poly = (pts) => { g.beginPath(); pts.forEach((p, i) => { const [a, b] = P(p); i ? g.lineTo(a, b) : g.moveTo(a, b); }); g.closePath(); };
  const line = (a, b) => { g.beginPath(); const [x0, y0] = P(a), [x1, y1] = P(b); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke(); };
  const snow = season === 3;
  // forecourt: warm granite pavers in a 3 m grid with a darker border band
  {
    const f = PLAZA.f, h = PLAZA.h;
    g.fillStyle = snow ? '#e7eaed' : '#d6ccbb'; poly([f(-h, -h), f(h, -h), f(h, h), f(-h, h)]); g.fill();
    g.strokeStyle = snow ? '#d4d9de' : '#bfb3a0'; g.lineWidth = 1.6 * s; poly([f(-h + 1, -h + 1), f(h - 1, -h + 1), f(h - 1, h - 1), f(-h + 1, h - 1)]); g.stroke();
    g.strokeStyle = snow ? 'rgba(180,188,196,0.5)' : 'rgba(150,138,120,0.45)'; g.lineWidth = Math.max(1, 0.12 * s);
    for (let t = -h + 3; t < h; t += 3) { line(f(t, -h + 2), f(t, h - 2)); line(f(-h + 2, t), f(h - 2, t)); }
    // diagonal accent bands pointing at the legs
    g.strokeStyle = snow ? '#cfd5da' : '#b9a98f'; g.lineWidth = 1.2 * s;
    for (const [a, b] of [[[-h, -h], [h, h]], [[-h, h], [h, -h]]]) line(f(...a), f(...b));
  }
  // car parks: asphalt, coach bays, car stalls, aisle arrows
  for (const l of LOTS) {
    const f = l.f, hl = l.L / 2, hw = l.W / 2;
    g.fillStyle = snow ? '#c9ced3' : '#6b6e72'; poly([f(-hl, -hw), f(hl, -hw), f(hl, hw), f(-hl, hw)]); g.fill();
    g.strokeStyle = snow ? '#aab1b8' : '#a9aaa8'; g.lineWidth = 0.6 * s; poly([f(-hl, -hw), f(hl, -hw), f(hl, hw), f(-hl, hw)]); g.stroke();
  }
}

// ------------------------------------------------------------------ 3D car-park markings (crisp at any zoom)
function lotMarkings() {
  const pos = [];
  const quad = (A, B, C, D) => { for (const v of [A, B, C, A, C, D]) pos.push(v[0], W.height(v[0], v[1]) + 0.07, -v[1]); };
  const stripe = (f, u0, v0, u1, v1, w) => {
    const L = Math.hypot(u1 - u0, v1 - v0), N = Math.max(1, Math.ceil(L / 2)), du = (u1 - u0) / L, dv = (v1 - v0) / L, pu = -dv * w / 2, pv = du * w / 2;
    for (let i = 0; i < N; i++) {
      const a = i / N, b = (i + 1) / N, ua = u0 + (u1 - u0) * a, va = v0 + (v1 - v0) * a, ub = u0 + (u1 - u0) * b, vb = v0 + (v1 - v0) * b;
      quad(f(ua - pu, va - pv), f(ub - pu, vb - pv), f(ub + pu, vb + pv), f(ua + pu, va + pv));
    }
  };
  for (const l of LOTS) {
    const f = l.f, hl = l.L / 2, hw = l.W / 2, [b0, b1] = l.bus;
    for (let u = -hl + 2; u <= hl - 2; u += 4) stripe(f, u, b0, u, b1, 0.15);
    stripe(f, -hl + 2, b0, hl - 2, b0, 0.15);
    for (const [r0, r1] of l.rows) {
      for (let u = -hl + 3; u <= hl - 3; u += 2.5) stripe(f, u, r0, u, r1, 0.12);
      stripe(f, -hl + 3, r0, hl - 3, r0, 0.12);
    }
    // aisle arrows
    const av = l.rows.length ? (l.rows[l.rows.length - 1][1] + b0) / 2 : (b0 - hw) / 2;
    for (let u = -hl + 8; u < hl - 6; u += 14) {
      stripe(f, u, av, u + 3, av, 0.45);
      const P = [f(u + 3, av - 1.1), f(u + 4.8, av), f(u + 3, av + 1.1)];
      for (const v of [P[0], P[1], P[2]]) pos.push(v[0], W.height(v[0], v[1]) + 0.07, -v[1]);
    }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals();
  const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: '#f4f4f0', roughness: 0.6, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 }));
  m.receiveShadow = true;
  return m;
}

// ------------------------------------------------------------------ models
function coach() {
  const Wd = 2.49, L = 12;
  const body = prof([[-6, 0.35], [6, 0.35], [6.05, 3.2], [5.8, 3.5], [-5.9, 3.5], [-6.02, 3.3]], Wd, 0.1);
  const glass = colorize(prof([[6.08, 1.5], [6.08, 3.1], [-6.03, 3.1], [-6.03, 1.9]], Wd + 0.03, 0.02), '#1d2731');
  const skirt = colorize(prof([[6.06, 0.4], [6.06, 0.75], [-6.02, 0.75], [-6.02, 0.4]], Wd + 0.04, 0.02), '#3b3d40');
  return { body, detail: mergeGeometries([glass, skirt, ...wheels([4.2, -3.0, -4.3], Wd / 2 - 0.2, 0.52, 0.3)]) };
}
function personGeo() {
  const legs = colorize(new THREE.CylinderGeometry(0.13, 0.11, 0.8, 5).translate(0, 0.4, 0), '#2e3036');
  const head = colorize(new THREE.SphereGeometry(0.12, 6, 4).translate(0, 1.58, 0), '#e2c2a4');
  const body = new THREE.CylinderGeometry(0.17, 0.2, 0.68, 6).translate(0, 1.13, 0);
  body.deleteAttribute('uv');
  return { body: body.toNonIndexed(), detail: mergeGeometries([legs, head]) };
}

export function buildSite(d, mask, season) {
  const grp = new THREE.Group();
  const R = W.rng(808);
  const free = (x, n) => { const c = classAt(mask, x, n); return c !== 2 && c !== 5 && c !== 9; };
  const yaw = (deg) => deg * D2R;
  // ---- parked vehicles
  const models = VTYPES.map((f) => f()); models.push(coach());
  const lists = models.map(() => []), vehicles = [];
  grp.add(lotMarkings());
  const COL = ['#f1f1ee', '#f1f1ee', '#1b1c1f', '#a5aaaf', '#6c7177', '#26324d', '#7d1f24', '#e7e2d6', '#2f6fa6', '#f0c33c'];
  const COACH = ['#f2c21b', '#f2c21b', '#f2c21b', '#f4f4f0', '#2b5ea8', '#e9e6dc'];
  for (const l of LOTS) {
    const f = l.f, hl = l.L / 2;
    const [b0, b1] = l.bus, bv = (b0 + b1) / 2;
    for (let u = -hl + 4; u <= hl - 4; u += 4) {
      if (R() > 0.62) continue;
      const [x, n] = f(u, bv); if (!free(x, n)) continue;
      lists[5].push({ x, n, a: yaw(f.deg + 90 + (R() < 0.5 ? 0 : 180)), col: COACH[Math.floor(R() * COACH.length)] });
    }
    for (const [r0, r1] of l.rows) for (let u = -hl + 4.25; u <= hl - 4.25; u += 2.5) {
      if (R() > 0.78) continue;
      const [x, n] = f(u, (r0 + r1) / 2); if (!free(x, n)) continue;
      const t = R() < 0.6 ? 0 : R() < 0.75 ? 1 : 2;
      lists[t].push({ x, n, a: yaw(f.deg + 90 + (r0 < -7 ? 180 : 0) + (R() - 0.5) * 4), col: t === 2 ? '#1f2944' : COL[Math.floor(R() * COL.length)] });
    }
  }
  const bodyMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.35, metalness: 0.35 });
  const detMat = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.35 });
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), ax = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1), p = new THREE.Vector3(), c = new THREE.Color();
  models.forEach((m, t) => {
    const L = lists[t]; if (!L.length) return;
    const b = new THREE.InstancedMesh(m.body, bodyMat, L.length), dt = new THREE.InstancedMesh(m.detail, detMat, L.length);
    L.forEach((v, i) => { q.setFromAxisAngle(ax, v.a); p.set(v.x, W.height(v.x, v.n) + 0.05, -v.n); m4.compose(p, q, one); b.setMatrixAt(i, m4); dt.setMatrixAt(i, m4); b.setColorAt(i, c.set(v.col)); });
    b.castShadow = dt.castShadow = true; b.receiveShadow = true;
    grp.add(b, dt); vehicles.push(b, dt);
  });

  // ---- climbing footpaths and steps (OSM footway/steps near the tower) as real paved geometry
  const pav = { pos: [], col: [] }, tread = [], rails = [];
  const pc = new THREE.Color(season === 3 ? '#e4e8eb' : '#cbbca4'), ec = new THREE.Color(season === 3 ? '#cfd5da' : '#a99b86');
  const pushTri = (a, b2, cc, col) => { for (const v of [a, b2, cc]) { pav.pos.push(...v); pav.col.push(col.r, col.g, col.b); } };
  for (const r of d.roads) {
    if (r.c < 13 || r.c > 15 || r.c === 13) continue;
    if (!r.p.some(([x, n]) => Math.hypot(x, n) < 420)) continue;
    const w = r.c === 15 ? 2.6 : 2.4, hw = w / 2;
    // resample at ~1 m
    const pts = [];
    for (let i = 0; i < r.p.length - 1; i++) {
      const [ax0, an0] = r.p[i], [bx, bn] = r.p[i + 1], Ls = Math.hypot(bx - ax0, bn - an0), k = Math.max(1, Math.ceil(Ls / (r.c === 15 ? 0.42 : 1.2)));
      for (let j = 0; j < k; j++) pts.push([ax0 + (bx - ax0) * j / k, an0 + (bn - an0) * j / k]);
    }
    pts.push(r.p[r.p.length - 1]);
    if (pts.length < 2) continue;
    // crossings and mapped sidewalks duplicate what the street shader already paints: keep only
    // stretches that are clear of every carriageway (and its footway band)
    const clear = (x, n) => !d.onRoad || !d.onRoad(x, n, 3.2, 12);
    const nrm = pts.map((_, i) => { const a = pts[Math.max(0, i - 1)], b2 = pts[Math.min(pts.length - 1, i + 1)]; const dx = b2[0] - a[0], dn = b2[1] - a[1], Ll = Math.hypot(dx, dn) || 1; return [-dn / Ll, dx / Ll]; });
    if (r.c === 15) {
      // steps: flat treads at their own terrain height (risers appear on slopes) + handrails
      for (let i = 0; i < pts.length - 1; i++) {
        const [x, n] = pts[i], [x2, n2] = pts[i + 1], [nx, nn] = nrm[i];
        const cx = (x + x2) / 2, cn = (n + n2) / 2, y = W.height(cx, cn) + 0.12;
        if (!clear(cx, cn)) continue;
        tread.push({ cx, cn, y, ang: Math.atan2(n2 - n, x2 - x), len: Math.hypot(x2 - x, n2 - n) + 0.02, w });
        if (i % 4 === 0) for (const sg of [-1, 1]) rails.push([cx + nx * sg * (hw - 0.1), y, cn + nn * sg * (hw - 0.1)]);
      }
      continue;
    }
    for (let i = 0; i < pts.length - 1; i++) {
      const [x, n] = pts[i], [x2, n2] = pts[i + 1], [nx, nn] = nrm[i], [nx2, nn2] = nrm[i + 1];
      if (!clear((x + x2) / 2, (n + n2) / 2)) continue;
      const V = (px, pn) => [px, W.height(px, pn) + 0.11, -pn];
      const A = V(x + nx * hw, n + nn * hw), B = V(x - nx * hw, n - nn * hw), C = V(x2 - nx2 * hw, n2 - nn2 * hw), Dd = V(x2 + nx2 * hw, n2 + nn2 * hw);
      pushTri(A, B, C, pc); pushTri(A, C, Dd, pc);
      // kerb strips
      for (const sg of [-1, 1]) {
        const o0 = hw * sg, o1 = (hw + 0.25) * sg;
        const E = V(x + nx * o0, n + nn * o0), F = V(x + nx * o1, n + nn * o1), G = V(x2 + nx2 * o1, n2 + nn2 * o1), H = V(x2 + nx2 * o0, n2 + nn2 * o0);
        E[1] += 0.06; F[1] += 0.06; G[1] += 0.06; H[1] += 0.06;
        if (sg > 0) { pushTri(E, F, G, ec); pushTri(E, G, H, ec); } else { pushTri(F, E, H, ec); pushTri(F, H, G, ec); }
      }
    }
  }
  if (pav.pos.length) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pav.pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(pav.col, 3)); g.computeVertexNormals();
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }));
    m.receiveShadow = true; grp.add(m);
  }
  if (tread.length) {
    const box = new THREE.BoxGeometry(1, 0.7, 1).translate(0, -0.35, 0);
    const tm = new THREE.InstancedMesh(box, new THREE.MeshStandardMaterial({ color: season === 3 ? '#e6eaed' : '#c2b6a2', roughness: 0.85 }), tread.length);
    tread.forEach((t, i) => { q.setFromAxisAngle(ax, t.ang); p.set(t.cx, t.y, -t.cn); m4.compose(p, q, new THREE.Vector3(t.len, 1, t.w)); tm.setMatrixAt(i, m4); });
    tm.castShadow = tm.receiveShadow = true; grp.add(tm);
  }
  if (rails.length) {
    const post = new THREE.CylinderGeometry(0.04, 0.04, 0.95, 4).translate(0, 0.47, 0);
    const pm = new THREE.InstancedMesh(post, new THREE.MeshStandardMaterial({ color: '#8a8f94', metalness: 0.6, roughness: 0.4 }), rails.length);
    rails.forEach(([x, y, n], i) => { m4.makeTranslation(x, y, -n); pm.setMatrixAt(i, m4); });
    pm.castShadow = true; grp.add(pm);
  }

  // ---- forecourt furniture: planters with shrubs, benches, bollards; people
  const PF = PLAZA.f, h = PLAZA.h;
  const planters = [], benches = [], people = [];
  for (let t = -h + 6; t <= h - 6; t += 9) for (const [u, v] of [[t, -h + 3], [t, h - 3], [-h + 3, t], [h - 3, t]]) {
    const [x, n] = PF(u, v); if (!free(x, n)) continue;
    if (R() < 0.75) planters.push([x, n]); else benches.push([x, n, PF.deg + (Math.abs(u) > Math.abs(v) ? 90 : 0)]);
  }
  const shr = colorize(new THREE.IcosahedronGeometry(0.9, 1).scale(1.3, 0.75, 1.3).translate(0, 1.15, 0), season === 3 ? '#e9eef1' : '#4f7d3c');
  const box = colorize(new THREE.BoxGeometry(2.8, 0.75, 2.8).translate(0, 0.37, 0), '#9d9488');
  const plGeo = mergeGeometries([box, shr]);
  const plm = new THREE.InstancedMesh(plGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }), Math.max(1, planters.length));
  planters.forEach(([x, n], i) => { q.setFromAxisAngle(ax, TOWER_ROT); p.set(x, W.height(x, n), -n); m4.compose(p, q, one); plm.setMatrixAt(i, m4); });
  plm.count = planters.length; plm.castShadow = plm.receiveShadow = true; grp.add(plm);
  const bGeo = mergeGeometries([colorize(new THREE.BoxGeometry(1.8, 0.08, 0.5).translate(0, 0.45, 0), '#8a6a4c'), colorize(new THREE.BoxGeometry(0.08, 0.45, 0.45).translate(-0.8, 0.22, 0), '#55585c'), colorize(new THREE.BoxGeometry(0.08, 0.45, 0.45).translate(0.8, 0.22, 0), '#55585c')]);
  const bm = new THREE.InstancedMesh(bGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 }), Math.max(1, benches.length));
  benches.forEach(([x, n, deg], i) => { q.setFromAxisAngle(ax, deg * D2R); p.set(x, W.height(x, n), -n); m4.compose(p, q, one); bm.setMatrixAt(i, m4); });
  bm.count = benches.length; bm.castShadow = true; grp.add(bm);
  grp.userData.vehicles = vehicles;
  return grp;
}
