import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import * as W from './world.js';
import { planeRectCovered } from './osm.js';

// Residential facade layer (street-view: 芝2丁目 / 虎ノ門 back streets): concrete balcony slabs with frosted
// or tinted parapet panels and partition walls, an AC outdoor unit on most balconies, laundry poles with
// towels on some, and on the small 2-3 storey アパート an open corridor with an external steel stair.
const h1 = (i) => { const x = Math.sin(i * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
const box = (w, h, d, x, y, z) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
const merge = (gs) => mergeGeometries(gs.map((g) => { const q = g.index ? g.toNonIndexed() : g; for (const k of Object.keys(q.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') q.deleteAttribute(k); return q; }));

function acTex() {
  const cv = document.createElement('canvas'); cv.width = 64; cv.height = 48;
  const x = cv.getContext('2d');
  x.fillStyle = '#ecebe6'; x.fillRect(0, 0, 64, 48); x.fillStyle = '#8f9497'; x.beginPath(); x.arc(24, 24, 18, 0, 7); x.fill();
  x.strokeStyle = '#d6d6d1'; x.lineWidth = 2; for (let i = 0; i < 5; i++) { x.beginPath(); x.arc(24, 24, 4 + i * 3.4, 0, 7); x.stroke(); }
  x.fillStyle = '#c9cac5'; x.fillRect(48, 8, 10, 32);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
}

export function buildBalconies(data, skip) {
  const grp = new THREE.Group();
  const L = { slab: [], panel: [], panelC: [], ac: [], pole: [], cloth: [], clothC: [], stair: [], door: [] };
  const M = new THREE.Matrix4(), q = new THREE.Quaternion(), V = new THREE.Vector3(), S = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0);
  const PANEL = ['#e4e8ea', '#d7dde0', '#c4cdd2', '#9fb0ba', '#e9e4d8', '#5d6266', '#d0d6d2'];
  const CLOTH = ['#f3f1ea', '#e6c84f', '#7fb3d8', '#e07a7a', '#f1f1f1', '#9cc58a', '#ffffff', '#3d5a8a'];
  const covered = (P, s0, s1, y0, y1) => planeRectCovered(P, s0, s1, y0, y1, 0.08);
  data.plateau.forEach((e, bi) => {
    if (skip(bi, e[4])) return;
    const kind = e[2], H = e[3];
    const resid = kind === 2 || (kind === 0 && H > 6.5) || (kind === 4 && H > 6.5 && h1(bi) < 0.5);
    if (!resid || H < 6 || H > 45) return;
    const planes = data.planesBy && data.planesBy.get(bi);
    if (!planes) return;
    const FH = 3.0;
    const apato = H <= 10.5 && h1(bi * 3.7) < 0.55;                 // small 2-3 storey アパート
    const pc = PANEL[Math.floor(h1(bi * 5.1) * PANEL.length)];
    let stairDone = false;
    planes.forEach((P, j) => {
      if (P.pilot) return;
      const LEN = P.s1 - P.s0;
      if (LEN < 5) return;
      const g0 = P.g0;
      // world point on the face at (s, out)
      const at = (sv, out) => { const x = -P.nz * sv + P.nx * (P.off + out), z = P.nx * sv + P.nz * (P.off + out); return [x, -z]; };
      const sm = (P.s0 + P.s1) / 2;
      let street = false; for (const d of [2.5, 5, 8]) { const [x, n] = at(sm, d); if (data.onRoad(x, n, 0.5, 12)) { street = true; break; } }
      if (!street) return;
      { const [x, n] = at(sm, 1.0); if (data.onRoad(x, n, -0.3, 12)) return; }   // would overhang the carriageway
      q.setFromAxisAngle(Y, Math.atan2(P.nx, P.nz));
      const id = bi * 41 + j, r = (o) => h1(id * 1.3 + o);
      const nf = Math.min(13, Math.floor((Math.min(P.y1, g0 + H) - g0 - 1.2) / FH));
      let placed = 0;
      if (apato) {
        for (let fl = 1; fl < Math.max(2, nf + 1); fl++) {
          const y = g0 + fl * FH;
          // contiguous covered stretch for the corridor
          let a = null;
          const runs = [];
          for (let sv = P.s0 + 0.2; sv <= P.s1 - 0.2 + 1e-6; sv += 1.0) { const ok = covered(P, sv, Math.min(sv + 1.0, P.s1 - 0.2), y - 0.2, y + 2.2); if (ok && a === null) a = sv; if ((!ok || sv + 1.0 > P.s1 - 0.2) && a !== null) { runs.push([a, ok ? Math.min(sv + 1.0, P.s1 - 0.2) : sv]); a = null; } }
          for (const [ra, rb] of runs) {
            if (rb - ra < 3) continue;
            const [x, n] = at((ra + rb) / 2, 0);
            M.compose(V.set(x, y, -n), q, S.set(rb - ra, 1, 1.15)); L.slab.push(M.clone()); L.panel.push(M.clone()); L.panelC.push(pc); placed++;
            for (let sv = ra + 1.0; sv < rb - 0.8; sv += 2.6) { const [dx, dn] = at(sv, 0.02); M.compose(V.set(dx, y, -dn), q, S.set(1, 1, 1)); L.door.push(M.clone()); }
            if (!stairDone && fl === 1) {
              stairDone = true;
              const end = r(1) < 0.5, s0 = end ? rb + 0.55 : ra - 0.55;
              for (let f2 = 1; f2 < Math.max(2, nf + 1); f2++) { const [x2, n2] = at(s0, 0.6); M.compose(V.set(x2, g0 + (f2 - 1) * FH, -n2), q, S.set(end ? -1 : 1, 1, 1)); L.stair.push(M.clone()); }
            }
          }
        }
      } else {
        const nb = Math.max(1, Math.round((LEN - 0.6) / 3.6)), bw = (LEN - 0.6) / nb;
        for (let fl = 1; fl <= nf; fl++) for (let bb = 0; bb < nb; bb++) {
          const sv = P.s0 + 0.3 + (bb + 0.5) * bw, y = g0 + fl * FH, rr = (o) => r(fl * 7.1 + bb * 3.3 + o);
          if (!covered(P, sv - bw / 2, sv + bw / 2, y - 0.2, y + 2.4)) continue;
          const [x, n] = at(sv, 0);
          M.compose(V.set(x, y, -n), q, S.set(bw - 0.05, 1, 1)); L.slab.push(M.clone()); L.panel.push(M.clone()); L.panelC.push(pc); placed++;
          if (rr(1) < 0.6) { const [ax, an] = at(sv + (rr(2) - 0.5) * (bw - 1.2), 0.55); M.compose(V.set(ax, y + 0.3, -an), q, S.set(1, 1, 1)); L.ac.push(M.clone()); }
          if (rr(3) < 0.1) {
            const [px, pn] = at(sv, 0.62); M.compose(V.set(px, y + 1.75, -pn), q, S.set(bw - 0.5, 1, 1)); L.pole.push(M.clone());
            const nc = 2 + Math.floor(rr(4) * 4);
            for (let c = 0; c < nc; c++) { const cs = sv - (bw - 0.9) / 2 + (c + 0.5) * (bw - 0.9) / nc, [cx, cn] = at(cs, 0.62); M.compose(V.set(cx, y + 1.73, -cn), q, S.set(0.45 + rr(5 + c) * 0.25, 0.5 + rr(6 + c) * 0.45, 1)); L.cloth.push(M.clone()); L.clothC.push(CLOTH[Math.floor(rr(7 + c) * CLOTH.length)]); }
          }
        }
      }
      if (placed) P.balcony = true;
    });
  });
  const inst = (geo, mat, list, cols, cast = true) => {
    if (!list.length) return;
    const im = new THREE.InstancedMesh(geo, mat, list.length);
    list.forEach((m, i) => im.setMatrixAt(i, m));
    if (cols) { const c = new THREE.Color(); cols.forEach((h, i) => im.setColorAt(i, c.set(h))); }
    im.castShadow = cast; im.receiveShadow = true; grp.add(im);
  };
  const std = (o) => new THREE.MeshStandardMaterial({ roughness: 0.75, ...o });
  // unit balcony 1 m wide (scaled in x): slab, partition at one end, dark top rail
  inst(merge([box(1, 0.16, 0.95, 0, -0.08, 0.475), box(0.04, 2.0, 0.9, 0.48, 1.0, 0.45), box(1, 0.05, 0.07, 0, 1.12, 0.93)]), std({ color: '#cfcdc7' }), L.slab, null);
  inst(box(1, 0.95, 0.04, 0, 0.6, 0.93), std({ color: '#ffffff', roughness: 0.3, metalness: 0.1 }), L.panel, L.panelC, false);
  const aT = acTex(), wM = std({ color: '#e8e8e3' });
  inst(new THREE.BoxGeometry(0.76, 0.56, 0.28), [wM, wM, wM, wM, std({ map: aT }), wM], L.ac, null, false);
  inst(box(1, 0.03, 0.03, 0, 0, 0), std({ color: '#b9bcbe', metalness: 0.6, roughness: 0.4 }), L.pole, null, false);
  inst(new THREE.PlaneGeometry(1, 1).translate(0, -0.5, 0), std({ color: '#ffffff', side: THREE.DoubleSide, roughness: 0.95 }), L.cloth, L.clothC, false);
  // apartment doors along the open corridors
  inst(box(0.85, 2.0, 0.04, 0, 1.0, 0.02), std({ color: '#8b7a66', roughness: 0.6 }), L.door, null, false);
  // external steel stair: one flight per storey, rising along +x outside the wall end, with a landing
  {
    const steel = [];
    const rise = 3.0, run = 3.6, nS = 15;
    for (let i = 0; i < nS; i++) steel.push(box(0.27, 0.04, 0.9, 0.12 + (i + 0.5) * run / nS, (i + 1) * rise / nS, 0));
    const ang = Math.atan2(rise, run), Ls = Math.hypot(rise, run);
    for (const z of [-0.47, 0.47]) { const g = new THREE.BoxGeometry(Ls, 0.2, 0.05); g.rotateZ(ang); g.translate(0.12 + run / 2, rise / 2, z); steel.push(g); const rl = new THREE.BoxGeometry(Ls, 0.04, 0.04); rl.rotateZ(ang); rl.translate(0.12 + run / 2, rise / 2 + 1.0, z); steel.push(rl); }
    for (let i = 0; i <= 6; i++) for (const z of [-0.47, 0.47]) { const xx = 0.12 + i * run / 6; steel.push(box(0.03, 1.0, 0.03, xx, xx / run * rise + 0.5, z)); }
    steel.push(box(1.0, 0.08, 1.0, run + 0.6, rise, 0), box(0.06, 1.1, 1.0, run + 1.1, rise + 0.55, 0));      // landing + rail
    steel.push(box(0.08, rise, 0.08, run + 1.05, rise / 2, 0.45), box(0.08, rise, 0.08, run + 1.05, rise / 2, -0.45));
    // flight runs along the wall: local x along the wall, the stair stands 0.6 m out from it
    const g = merge(steel); g.rotateY(0); g.translate(-run - 1.1, 0, 0);
    inst(g, std({ color: '#6b6e70', metalness: 0.5, roughness: 0.5 }), L.stair, null);
  }
  grp.userData = { counts: Object.fromEntries(Object.entries(L).map(([k, v]) => [k, v.length])) };
  return grp;
}
