// Public facilities: subway entrances (47 in the map, from OSM) and school grounds (gate, flagpole, running track, goals).
// Post offices, police boxes, fire stations, hospitals, ward offices and schools get their name signs through signs2.js.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import * as W from './world.js';
const JP = '"Hiragino Sans", "Hiragino Kaku Gothic ProN", "Noto Sans JP", "Noto Sans CJK JP", "Yu Gothic", sans-serif';
const LINE = { A: '#e85298', I: '#0079c2', E: '#b6007a', H: '#9c9c94', N: '#00ac9b', '?': '#777777' };
const box = (w, h, d, x, y, z) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
const inPoly = (p, x, n) => { let c = false; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) if ((p[i + 1] > n) !== (p[j + 1] > n) && x < ((p[j] - p[i]) * (n - p[i + 1])) / (p[j + 1] - p[i + 1]) + p[i]) c = !c; return c; };

function stationTex(name, lines) {
  const cv = document.createElement('canvas'); cv.width = 512; cv.height = 128; const g = cv.getContext('2d');
  g.fillStyle = '#f6f6f2'; g.fillRect(0, 0, 512, 128); g.fillStyle = '#1b2a4a'; g.fillRect(0, 0, 512, 14); g.fillRect(0, 114, 512, 14);
  let x = 22; g.textAlign = 'center'; g.textBaseline = 'middle';
  for (const l of lines) { g.strokeStyle = LINE[l] || LINE['?']; g.lineWidth = 11; g.beginPath(); g.arc(x + 34, 64, 30, 0, 7); g.stroke(); g.fillStyle = '#1c1c1c'; g.font = `bold 40px ${JP}`; g.fillText(l, x + 34, 67); x += 82; }
  g.fillStyle = '#1c1c1c'; g.textAlign = 'left'; let sz = 62; g.font = `bold ${sz}px ${JP}`; const lab = name + '駅', w = g.measureText(lab).width, room = 500 - x - 8;
  g.save(); g.translate(x + 8, 68); if (w > room) g.scale(room / w, 1); g.fillText(lab, 0, 0); g.restore();
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}
function plateTex(name) {
  const cv = document.createElement('canvas'); cv.width = 96; cv.height = 384; const g = cv.getContext('2d');
  g.fillStyle = '#3b2f24'; g.fillRect(0, 0, 96, 384); g.fillStyle = '#e9dfc4'; g.textAlign = 'center'; g.textBaseline = 'middle';
  const ch = [...name].slice(0, 12), sz = Math.min(60, 360 / ch.length); g.font = `bold ${Math.round(sz)}px ${JP}`;
  ch.forEach((c, i) => g.fillText(c, 48, 192 - (sz * ch.length) / 2 + sz * (i + 0.5)));
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}

export function buildPublic(data) {
  const grp = new THREE.Group(), night = [], pub = data.public || { sub: [], school: [] };
  const std = (o) => new THREE.MeshStandardMaterial({ roughness: 0.7, ...o });
  const polys = [], FG = new Map();
  data.plateau.forEach((e, bi) => { const f = e[6]; if (!f || f.length < 6) return; const p = []; let x0 = 1e9, x1 = -1e9, n0 = 1e9, n1 = -1e9; for (let j = 0; j < f.length; j += 2) { const x = f[j] / 10, n = f[j + 1] / 10; p.push(x, n); x0 = Math.min(x0, x); x1 = Math.max(x1, x); n0 = Math.min(n0, n); n1 = Math.max(n1, n); } polys[bi] = p; for (let gx = Math.floor(x0 / 20); gx <= Math.floor(x1 / 20); gx++) for (let gn = Math.floor(n0 / 20); gn <= Math.floor(n1 / 20); gn++) { const k = gx * 4096 + gn; (FG.get(k) || FG.set(k, []).get(k)).push(bi); } });
  const inB = (x, n) => (FG.get(Math.floor(x / 20) * 4096 + Math.floor(n / 20)) || []).some((bi) => inPoly(polys[bi], x, n));
  const road = (x, n) => data.onRoad(x, n, 0.3, 12);
  const M = new THREE.Matrix4(), q = new THREE.Quaternion(), V = new THREE.Vector3(), S = new THREE.Vector3(1, 1, 1), Y = new THREE.Vector3(0, 1, 0);
  const inst = (geo, mat, list, cast = true) => { if (!list.length) return null; const im = new THREE.InstancedMesh(geo, mat, list.length); list.forEach((m, i) => im.setMatrixAt(i, m)); im.castShadow = cast; im.receiveShadow = true; grp.add(im); return im; };
  const mat4 = (x, n, ang, y = 0, sc = 1) => { q.setFromAxisAngle(Y, ang); M.compose(V.set(x, W.height(x, n) + y, -n), q, S.set(sc, sc, sc)); return M.clone(); };

  // ---------------- subway entrances: parapet round the stair well, glass canopy on steel posts, station sign over the mouth
  const ent = [], byStation = new Map(); let skipped = 0;
  for (const [x0, n0, ang, name, lines, px, pn] of pub.sub) {
    let x = x0, n = n0;
    const d = Math.hypot(x - px, n - pn) || 1, ux = (x - px) / d, un = (n - pn) / d;       // away from the street centre line
    for (let k = 0; k < 14 && road(x, n); k++) { x += ux * 0.5; n += un * 0.5; }
    let ok = null;
    for (const a of [ang, ang + Math.PI / 2]) { const cx = Math.cos(a), cn = Math.sin(a); if ([-2.2, -1.1, 0, 1.1, 2.2].every((t) => !inB(x + cx * t, n + cn * t) && !road(x + cx * t, n + cn * t))) { ok = a; break; } }
    if (ok === null) { skipped++; continue; }
    const flip = Math.sin(x0 * 12.9898 + n0 * 78.233) > 0 ? Math.PI : 0, m = mat4(x, n, ok + flip);
    ent.push(m); const key = name + '|' + lines; (byStation.get(key) || byStation.set(key, []).get(key)).push(m);
  }
  inst(mergeGeometries([box(4.4, 1.0, 0.16, 0, 0.5, 0.9), box(4.4, 1.0, 0.16, 0, 0.5, -0.9), box(0.16, 1.0, 1.96, 2.2, 0.5, 0)]), std({ color: '#b9b7b0' }), ent);
  inst(mergeGeometries([box(0.08, 2.5, 0.08, -2.2, 1.25, 0.9), box(0.08, 2.5, 0.08, -2.2, 1.25, -0.9), box(0.08, 2.5, 0.08, 2.2, 1.25, 0.9), box(0.08, 2.5, 0.08, 2.2, 1.25, -0.9), box(4.8, 0.1, 0.1, 0, 2.52, 1.0), box(4.8, 0.1, 0.1, 0, 2.52, -1.0), box(0.1, 0.1, 2.1, -2.4, 2.52, 0), box(0.1, 0.1, 2.1, 2.4, 2.52, 0), box(4.2, 0.05, 0.05, 0, 0.95, 0.78), box(4.2, 0.05, 0.05, 0, 0.95, -0.78)]), std({ color: '#5b6166', metalness: 0.6, roughness: 0.4 }), ent);
  inst(box(4.8, 0.04, 2.1, 0, 2.6, 0), std({ color: '#9fb4bd', transparent: true, opacity: 0.55, roughness: 0.15, metalness: 0.2 }), ent, false);
  { // the stair well: steps fading into the dark
    const cv = document.createElement('canvas'); cv.width = 256; cv.height = 32; const g = cv.getContext('2d'); for (let i = 0; i < 14; i++) { const v = Math.round(150 * Math.pow(1 - i / 14, 1.6) + 8); g.fillStyle = `rgb(${v},${v},${Math.round(v * 0.98)})`; g.fillRect(i * 18.3, 0, 18.3, 32); g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(i * 18.3, 0, 2, 32); }
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace;
    inst(new THREE.PlaneGeometry(4.3, 1.64).rotateX(-Math.PI / 2).translate(0, 0.05, 0), std({ map: t, roughness: 0.9 }), ent, false);
  }
  for (const [key, list] of byStation) {
    const [name, lines] = key.split('|'), t = stationTex(name, lines), lit = std({ map: t, emissiveMap: t, emissive: '#ffffff', emissiveIntensity: 0.0, roughness: 0.4 }), side = std({ color: '#1b2a4a' });
    inst(box(0.1, 0.5, 2.0, -2.42, 2.2, 0), [side, lit, side, side, side, side], list); night.push(lit);
  }

  // ---------------- schools: gate with the name plate, flagpole, running track and goals in the yard
  const gates = [], bars = [], poles = [], flags = [], goals = [], lines = []; let nTrack = 0;
  for (const [name0, p] of pub.school) {
    const name = name0.replace(/^(私立|港区立|東京都立)\s*/, '').replace(/\s*グラウンド$/, '');
    // gate: the boundary point with a street closest in front of it
    let best = null, A = 0; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) A += p[j] * p[i + 1] - p[i] * p[j + 1];
    const sgn = A > 0 ? 1 : -1;
    for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
      const ax = p[j], an = p[j + 1], bx = p[i], bn = p[i + 1], L = Math.hypot(bx - ax, bn - an); if (L < 5) continue;
      const tx = (bx - ax) / L, tn = (bn - an) / L, ox = tn * sgn, on = -tx * sgn;
      for (let s = 2.5; s < L - 2.5; s += 2) { const x = ax + tx * s, n = an + tn * s; if (inB(x, n) || inB(x - ox * 1.5, n - on * 1.5) || road(x, n)) continue; for (const d of [1.5, 3, 4.5, 6]) if (road(x + ox * d, n + on * d)) { if (!best || d < best[0]) best = [d, x, n, Math.atan2(tn, tx), ox, on]; break; } }
    }
    if (best && !/グラウンド/.test(name0)) {
      const [, x, n, a, ox, on] = best, m = mat4(x, n, a); gates.push([m, name]); bars.push(m);
      poles.push(mat4(x - ox * 3 + Math.cos(a) * 4, n - on * 3 + Math.sin(a) * 4, a));
    }
    // yard: the open spot farthest from buildings and the boundary
    let x0 = 1e9, x1 = -1e9, n0 = 1e9, n1 = -1e9; for (let i = 0; i < p.length; i += 2) { x0 = Math.min(x0, p[i]); x1 = Math.max(x1, p[i]); n0 = Math.min(n0, p[i + 1]); n1 = Math.max(n1, p[i + 1]); }
    const free = (x, n) => inPoly(p, x, n) && !inB(x, n) && !road(x, n); let spot = null;
    for (let x = x0; x <= x1; x += 3) for (let n = n0; n <= n1; n += 3) { if (!free(x, n)) continue; let r = 0; search: for (r = 3; r <= 36; r += 3) for (let k = 0; k < 12; k++) if (!free(x + Math.cos(k * 0.5236) * r, n + Math.sin(k * 0.5236) * r)) break search; if (!spot || r > spot[0]) spot = [r, x, n]; }
    if (spot && spot[0] >= 12) {
      const [r, cx, cn] = spot, R = Math.min(r - 2, 26), a = Math.atan2(n1 - n0 > x1 - x0 ? 1 : 0, n1 - n0 > x1 - x0 ? 0 : 1), half = R * 0.45, rad = R * 0.5; nTrack++;
      // oval: two straights and two half circles, as a strip that follows the ground
      const pts = []; for (let k = 0; k <= 24; k++) { const t = -Math.PI / 2 + (k / 24) * Math.PI; pts.push([half + Math.cos(t) * rad, Math.sin(t) * rad]); } for (let k = 0; k <= 24; k++) { const t = Math.PI / 2 + (k / 24) * Math.PI; pts.push([-half + Math.cos(t) * rad, Math.sin(t) * rad]); } pts.push(pts[0]);
      const ca = Math.cos(a), sa = Math.sin(a), pos = [], idx = [];
      pts.forEach(([u, v], i) => { for (const w of [-0.06, 0.06]) { const k = 1 + w / rad, x = cx + (u > half ? half + (u - half) * k : u < -half ? -half + (u + half) * k : u) * ca - v * k * sa, n = cn + (u > half ? half + (u - half) * k : u < -half ? -half + (u + half) * k : u) * sa + v * k * ca; pos.push(x, W.height(x, n) + 0.05, -n); } if (i) { const b = (i - 1) * 2; idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2); } });
      const gq = new THREE.BufferGeometry(); gq.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); gq.setIndex(idx); gq.computeVertexNormals(); lines.push(gq);
      for (const e of [-1, 1]) goals.push(mat4(cx + ca * e * (half + rad * 0.55), cn + sa * e * (half + rad * 0.55), a + (e > 0 ? Math.PI : 0)));
    }
  }
  inst(mergeGeometries([box(0.6, 2.1, 0.6, -2.4, 1.05, 0), box(0.6, 2.1, 0.6, 2.4, 1.05, 0), box(0.72, 0.12, 0.72, -2.4, 2.16, 0), box(0.72, 0.12, 0.72, 2.4, 2.16, 0)]), std({ color: '#c9c3b6' }), gates.map((g) => g[0]));
  { const g = [box(4.2, 0.06, 0.06, 0, 1.35, 0), box(4.2, 0.06, 0.06, 0, 0.2, 0)]; for (let i = 0; i <= 14; i++) g.push(box(0.04, 1.2, 0.04, -2.1 + i * 0.3, 0.78, 0)); inst(mergeGeometries(g), std({ color: '#3f4347', metalness: 0.5, roughness: 0.5 }), bars); }
  for (const [m, name] of gates) { const t = plateTex(name), pm = std({ map: t, roughness: 0.6 }), sd = std({ color: '#3b2f24' }); for (const z of [0.31, -0.31]) { const mesh = new THREE.Mesh(box(0.3, 1.2, 0.03, -2.4, 1.25, z), z > 0 ? [sd, sd, sd, sd, pm, sd] : [sd, sd, sd, sd, sd, pm]); mesh.applyMatrix4(m); mesh.castShadow = false; grp.add(mesh); } }
  inst(mergeGeometries([new THREE.CylinderGeometry(0.04, 0.05, 8, 8).translate(0, 4, 0), new THREE.SphereGeometry(0.09, 8, 6).translate(0, 8.05, 0)]), std({ color: '#d8dadb', metalness: 0.6, roughness: 0.35 }), poles);
  { const g = [box(0.08, 2.0, 0.08, 0, 1.0, -2.4), box(0.08, 2.0, 0.08, 0, 1.0, 2.4), box(0.08, 0.08, 4.88, 0, 2.0, 0), box(1.0, 0.05, 0.05, -0.5, 1.4, -2.4).rotateZ(0), box(1.0, 0.05, 0.05, -0.5, 1.4, 2.4)]; inst(mergeGeometries(g), std({ color: '#f2f2ee' }), goals); }
  if (lines.length) { const m = new THREE.Mesh(mergeGeometries(lines), new THREE.MeshStandardMaterial({ color: '#f1f0ea', roughness: 0.9, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })); m.receiveShadow = true; grp.add(m); }
  grp.userData = { night, counts: { at: ent.slice(0, 40).map((m) => [Math.round(m.elements[12]), Math.round(-m.elements[14])]), gat: gates.map((g) => [Math.round(g[0].elements[12]), Math.round(-g[0].elements[14])]), entrances: ent.length, skipped, stations: byStation.size, gates: gates.length, tracks: nTrack } };
  return grp;
}
