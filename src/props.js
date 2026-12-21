import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import * as W from './world.js';

// Ground-floor clutter along every street-facing wall (from the street-view walk): vending machines in pairs,
// mamachari bicycles parked against the wall, potted plants by house doors, A-frame menu boards, roll-down
// shutters and coloured sunshade awnings on shopfronts, red lanterns at izakaya, AC units by houses.
// All instanced; placement is deterministic per building edge.
const BACK_WALL_UNITS = false;   // outdoor units on back walls: placed, but they end up hidden between buildings -- off until placement uses the real wall faces
const h1 = (i) => { const x = Math.sin(i * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
const tex = (w, h, draw) => { const cv = document.createElement('canvas'); cv.width = w; cv.height = h; draw(cv.getContext('2d'), w, h); const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; };
const PACK = ['#e53b2f', '#f2a81d', '#2d7bd8', '#3aa655', '#f4f1e8', '#ffd84a', '#7b4bc7', '#ec6aa0', '#1e2a44', '#ff7a2a', '#9fd4e8', '#c8102e', '#5a3a22'];

const vendTex = () => tex(128, 256, (x, w, h) => {
  let s = 3; const r = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  x.fillStyle = '#f7f8fa'; x.fillRect(0, 0, w, h);
  for (let row = 0; row < 4; row++) {
    const y0 = 10 + row * 36;
    for (let c = 0; c < 7; c++) {
      const px = 7 + c * 16.5, col = PACK[Math.floor(r() * PACK.length)], can = r() < 0.5;
      x.fillStyle = col; can ? x.fillRect(px, y0 + 8, 11, 20) : (x.fillRect(px + 2, y0 + 2, 7, 26), x.fillRect(px + 3.5, y0 - 1, 4, 4));
      x.fillStyle = '#2b6fd0'; x.fillRect(px, y0 + 30, 11, 3);                     // price / button strip
    }
  }
  x.fillStyle = '#1f2327'; x.fillRect(0, 158, w, 98);
  x.fillStyle = '#c9ced3'; x.fillRect(84, 170, 30, 40); x.fillStyle = '#e0302a'; x.fillRect(90, 176, 18, 6);
  x.fillStyle = '#0c0d0e'; x.fillRect(14, 214, 100, 30);
  x.fillStyle = '#ffffff'; x.fillRect(14, 168, 56, 34);
});
const boardTex = () => tex(64, 96, (x, w, h) => {
  x.fillStyle = '#1f2a24'; x.fillRect(0, 0, w, h);
  x.fillStyle = '#f3efe2'; for (let i = 0; i < 7; i++) x.fillRect(8, 12 + i * 11, 20 + (i * 17) % 28, 4);
  x.fillStyle = '#f2a81d'; x.fillRect(8, 82, 30, 6);
  x.strokeStyle = '#8a6a44'; x.lineWidth = 6; x.strokeRect(0, 0, w, h);
});
const shutterTex = () => { const t = tex(16, 128, (x, w, h) => { for (let y = 0; y < h; y += 4) { x.fillStyle = '#cfd2d4'; x.fillRect(0, y, w, 2); x.fillStyle = '#a9adb0'; x.fillRect(0, y + 2, w, 2); } }); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(1, 6); return t; };
const acTex = () => tex(64, 48, (x, w, h) => { x.fillStyle = '#e9e9e4'; x.fillRect(0, 0, w, h); x.fillStyle = '#9ba0a3'; x.beginPath(); x.arc(24, 24, 18, 0, 7); x.fill(); x.strokeStyle = '#d9d9d4'; x.lineWidth = 2; for (let i = 0; i < 5; i++) { x.beginPath(); x.arc(24, 24, 4 + i * 3.4, 0, 7); x.stroke(); } x.fillStyle = '#c9cac5'; x.fillRect(48, 8, 10, 32); });

function bikeGeo() {
  const parts = [];
  const wheel = new THREE.TorusGeometry(0.31, 0.025, 3, 10);
  parts.push(wheel.clone().rotateY(Math.PI / 2).translate(0, 0.33, 0.52), wheel.clone().rotateY(Math.PI / 2).translate(0, 0.33, -0.52));
  const bar = (a, b, r = 0.018) => { const v = new THREE.Vector3(...b).sub(new THREE.Vector3(...a)); const L = v.length(); const g = new THREE.CylinderGeometry(r, r, L, 5); g.translate(0, L / 2, 0); g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), v.normalize())); g.translate(...a); return g; };
  // step-through "mamachari" frame
  parts.push(bar([0, 0.33, -0.52], [0, 0.35, 0.05]), bar([0, 0.35, 0.05], [0, 0.82, -0.2]), bar([0, 0.35, 0.05], [0, 0.95, 0.42]), bar([0, 0.95, 0.42], [0, 0.33, 0.52]), bar([0, 0.82, -0.2], [0, 0.33, -0.52]));
  parts.push(new THREE.BoxGeometry(0.12, 0.06, 0.24).translate(0, 0.86, -0.22));                 // saddle
  parts.push(new THREE.BoxGeometry(0.56, 0.03, 0.03).translate(0, 1.0, 0.4));                    // handlebar
  parts.push(new THREE.BoxGeometry(0.34, 0.24, 0.28).translate(0, 0.86, 0.66));                  // front basket
  parts.push(new THREE.BoxGeometry(0.06, 0.05, 0.62).translate(0, 0.62, -0.45));                 // rear carrier + mudguard
  return mergeGeometries(parts.map((g) => { const q = g.index ? g.toNonIndexed() : g; for (const k of Object.keys(q.attributes)) if (k !== 'position' && k !== 'normal') q.deleteAttribute(k); return q; }));
}
function plantGeo() {
  const pot = new THREE.CylinderGeometry(0.2, 0.15, 0.32, 8).translate(0, 0.16, 0);
  return pot;
}
function bushGeo() {
  const a = new THREE.IcosahedronGeometry(0.28, 0).translate(0, 0.5, 0), b = new THREE.IcosahedronGeometry(0.2, 0).translate(0.12, 0.72, 0.05), c = new THREE.IcosahedronGeometry(0.17, 0).translate(-0.1, 0.66, -0.08);
  return mergeGeometries([a, b, c].map((g) => g.toNonIndexed()));
}
function awningGeo() {
  // 1 m wide unit (scaled in x): sloped canopy 0.9 m deep + front valance
  const s = new THREE.PlaneGeometry(1, 0.95); s.rotateX(-Math.PI / 2 + 0.42); s.translate(0, -0.19, 0.44);
  const v = new THREE.PlaneGeometry(1, 0.22); v.translate(0, -0.49, 0.87);
  return mergeGeometries([s, v]);
}
function aFrameGeo() {
  const a = new THREE.PlaneGeometry(0.55, 0.85); a.rotateX(-0.16); a.translate(0, 0.43, 0.07);
  const b = new THREE.PlaneGeometry(0.55, 0.85); b.rotateY(Math.PI); b.rotateX(0.16); b.translate(0, 0.43, -0.07);
  return mergeGeometries([a, b]);
}

export function buildProps(data, skip, cuts, noShop = () => false) {
  const grp = new THREE.Group(), night = [];
  const lists = { vend: [], vendF: [], bin: [], bike: [], pot: [], bush: [], board: [], shut: [], shutBox: [], awn: [], lan: [], ac: [], duct: [] };
  const colors = { vend: [], bike: [], pot: [], awn: [], bush: [] };
  const cutAt = cuts.map((c) => [c[0], c[1], c[4] + 2]);
  const nearCut = (x, n) => cutAt.some(([cx, cn, r]) => Math.hypot(x - cx, n - cn) < r);
  const M = new THREE.Matrix4(), q = new THREE.Quaternion(), V = new THREE.Vector3(), S = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0);
  let seq = 0; const dbg = [];
  // footprints on a 20 m grid: is a spot behind a wall free, or inside the neighbour?
  const FG = new Map(), polys = [];
  data.plateau.forEach((e, bi) => { const f = e[6]; if (!f || f.length < 6) return; const p = []; let x0 = 1e9, x1 = -1e9, n0 = 1e9, n1 = -1e9; for (let j = 0; j < f.length; j += 2) { const x = f[j] / 10, n = f[j + 1] / 10; p.push(x, n); x0 = Math.min(x0, x); x1 = Math.max(x1, x); n0 = Math.min(n0, n); n1 = Math.max(n1, n); } polys[bi] = p; for (let gx = Math.floor(x0 / 20); gx <= Math.floor(x1 / 20); gx++) for (let gn = Math.floor(n0 / 20); gn <= Math.floor(n1 / 20); gn++) { const k = gx * 4096 + gn; (FG.get(k) || FG.set(k, []).get(k)).push(bi); } });
  const inPoly = (p, x, n) => { let c = false; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) if ((p[i + 1] > n) !== (p[j + 1] > n) && x < ((p[j] - p[i]) * (n - p[i + 1])) / (p[j + 1] - p[i + 1]) + p[i]) c = !c; return c; };
  const occupied = (x, n, self) => (FG.get(Math.floor(x / 20) * 4096 + Math.floor(n / 20)) || []).some((bi) => bi !== self && inPoly(polys[bi], x, n));
  data.plateau.forEach((e, bi) => {
    if (skip(bi, e[4])) return;
    const f = e[6]; if (!f || f.length < 6) return;
    const kind = e[2], H = e[3];
    if (H < 2.5 || kind === 5 || kind === 3) return;
    const p = []; for (let j = 0; j < f.length; j += 2) p.push([f[j] / 10, f[j + 1] / 10]);
    let A = 0; for (let j = 0, k = p.length - 1; j < p.length; k = j++) A += p[k][0] * p[j][1] - p[j][0] * p[k][1];
    if (A < 0) p.reverse();
    for (let j = 0, k = p.length - 1; j < p.length; k = j++) {
      const a = p[k], b = p[j], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (L < 3) continue;
      const tx = (b[0] - a[0]) / L, tn = (b[1] - a[1]) / L, ox = tn, on = -tx;
      const mx = (a[0] + b[0]) / 2, mn = (a[1] + b[1]) / 2;
      // street-facing: a road within ~7 m in front of the wall
      let street = false;
      for (const d of [2.5, 4.5, 7]) if (data.onRoad(mx + ox * d, mn + on * d, 0.5, 12)) { street = true; break; }
      if (!street) {
        // side and back walls with open space behind them: outdoor AC units up the wall, a pipe cover beside them, more units on the ground
        const rb = (o) => h1((bi * 31 + j) * 2.3 + o);
        if (BACK_WALL_UNITS && kind !== 0 && H >= 6 && H < 36 && L > 3.5 && rb(1) < 0.45) {
          const s = 1 + rb(2) * (L - 2), free = (out) => { const x = a[0] + tx * s + ox * out, n = a[1] + tn * s + on * out; return !occupied(x, n, -1) && !data.onRoad(x, n, -0.7, 12) && !nearCut(x, n); };
          if (free(0.5) && free(1.5) && free(3) && free(5)) {
            const put = (list, ss, out, y, sc) => { const x = a[0] + tx * ss + ox * out, n = a[1] + tn * ss + on * out; q.setFromAxisAngle(Y, Math.atan2(ox, -on)); M.compose(V.set(x, W.height(x, n) + y, -n), q, sc ? S.set(...sc) : S.set(1, 1, 1)); list.push(M.clone()); };
            const top = H - 2.2; let nU = 0;
            for (let y = 3.5; y < top && nU < 7; y += 3.3) if (rb(5 + nU * 1.7) < 0.8) { put(lists.ac, s, 0.2, y); nU++; }
            if (nU) dbg.push([Math.round(a[0] + tx * s), Math.round(a[1] + tn * s), Math.round(Math.atan2(ox, on) * 57.3)]);
            if (nU) put(lists.duct, s + 0.62, 0.06, 0.2, [1, Math.min(top, 3.5 + nU * 3.3) , 1]);
            const nG = Math.floor(rb(3) * 3); for (let g = 0; g < nG && s - 1 - g * 0.95 > 0.5; g++) put(lists.ac, s - 1 - g * 0.95, 0.22, 0.32);
          }
        }
        continue;
      }
      const id = bi * 31 + j, r = (o) => h1(id * 1.7 + o);
      const shopish = (kind === 1 || kind === 2 || kind === 4) && H < 40 && r(1) < (kind === 1 ? 0.62 : 0.42) && !noShop(bi);
      const house = kind === 0;
      const at = (s, out) => [a[0] + tx * s + ox * out, a[1] + tn * s + on * out];
      const ok = (x, n) => !data.onRoad(x, n, -0.7, 12) && !nearCut(x, n);
      const place = (list, s, out, y = 0, sc = null, rotExtra = 0, colList = null, col = null) => {
        const [x, n] = at(s, out); if (!ok(x, n)) return false;
        const g = W.height(x, n);
        const ang = Math.atan2(-on, ox) - Math.PI / 2 + rotExtra;          // local +z = outward
        q.setFromAxisAngle(Y, Math.atan2(ox, -on) + rotExtra);
        M.compose(V.set(x, g + y, -n), q, sc ? S.set(...sc) : S.set(1, 1, 1));
        list.push(M.clone()); if (colList) colList.push(col);
        return true;
      };
      // slots along the wall (skip the corners)
      let s = 0.6 + r(2) * 1.5;
      const end = L - 0.6;
      // shopfront treatment for the middle of the wall: shutter or awning (+ lanterns / menu board)
      let busy0 = -1, busy1 = -1;
      if (shopish && L > 4) {
        const w = Math.min(L - 1.2, 3 + r(3) * 4), s0 = (L - w) / 2 + (r(4) - 0.5) * (L - w - 1.2) * 0.6;
        busy0 = s0 - 0.4; busy1 = s0 + w + 1.3;
        if (r(5) < 0.45) {
          place(lists.shut, s0 + w / 2, 0.06, 1.4 + 0.05, [w, 2.8, 1]);
          place(lists.shutBox, s0 + w / 2, 0.2, 3.0, [w + 0.1, 1, 1]);
        } else {
          place(lists.awn, s0 + w / 2, 0.02, 3.05, [w, 1, 1], 0, colors.awn, ['#2f6b3c', '#a3262a', '#6b4a2c', '#24406b', '#c8641f', '#3d3d3d', '#7a1f2b'][Math.floor(r(6) * 7)]);
          if (r(7) < 0.35) { place(lists.lan, s0 - 0.25, 0.35, 2.25); place(lists.lan, s0 + w + 0.25, 0.35, 2.25); }
          if (r(8) < 0.55) place(lists.board, s0 + w + 0.6, 0.9, 0, null, (r(9) - 0.5) * 0.6);
        }
      }
      while (s < end) {
        if (s > busy0 && s < busy1) { s = busy1; continue; }
        const pick = r(10 + s * 3.1);
        if (!house && pick < 0.09 && s + 2.2 < end && (busy1 < 0 || s + 4 < busy0 || s > busy1)) {
          // vending machines (1-3 side by side) + a recycling bin
          const nv = 1 + Math.floor(r(11 + s) * 2.6);
          for (let v = 0; v < nv && s + 1.05 < end; v++) {
            const c = ['#d22b2b', '#f2f2ee', '#1e5aa8', '#2f8f4a', '#f08a1c', '#e4e4e0'][Math.floor(r(12 + s + v) * 6)];
            place(lists.vend, s + 0.5, 0.42, 0.915, null, 0, colors.vend, c); place(lists.vendF, s + 0.5, 0.42, 0.915); s += 1.05;
          }
          place(lists.bin, s + 0.3, 0.3, 0.4); s += 1.4;
        } else if (pick < 0.27) {
          // bicycles nose-in against the wall, slightly angled
          const nb = 1 + Math.floor(r(13 + s) * (kind === 2 ? 4 : 2.2));
          for (let v = 0; v < nb && s < end && !(s > busy0 && s < busy1); v++) { place(lists.bike, s, 0.85, 0, null, 0.18 + (r(14 + v) - 0.5) * 0.15, colors.bike, ['#c9ccd0', '#2a2b2e', '#f1f1ee', '#8a1f24', '#2a4a7a', '#c9ccd0'][Math.floor(r(15 + s + v) * 6)]); s += 0.58; }
          s += 1.2;
        } else if (pick < (house ? 0.5 : 0.3)) {
          // potted plants by the door
          const np = 2 + Math.floor(r(16 + s) * 3);
          for (let v = 0; v < np && s < end && !(s > busy0 && s < busy1); v++) {
            const sc = 0.8 + r(17 + s + v) * 0.6;
            if (place(lists.pot, s, 0.3, 0, [sc, sc, sc], 0, colors.pot, ['#b9653d', '#3f5f7a', '#e8e4da', '#6e6a62'][Math.floor(r(18 + v) * 4)])) place(lists.bush, s, 0.3, 0.05 * sc, [sc, sc * (0.8 + r(19 + v) * 0.7), sc], r(20 + v) * 6, colors.bush, ['#4f7d3a', '#5e8a3f', '#3f6b32', '#6f8f45'][Math.floor(r(21 + v) * 4)]);
            s += 0.45 * sc;
          }
          s += 1.0;
        } else if (house && pick < 0.62) {
          place(lists.ac, s + 0.4, 0.22, 0.32); s += 1.6;
        } else s += 2.5 + r(22 + s) * 4;
      }
      seq++;
    }
  });
  const mk = (geo, mat, list, colList, cast = true) => {
    if (!list.length) return null;
    const im = new THREE.InstancedMesh(geo, mat, list.length);
    list.forEach((m, i) => im.setMatrixAt(i, m));
    if (colList) { const c = new THREE.Color(); colList.forEach((h, i) => im.setColorAt(i, c.set(h))); }
    im.castShadow = cast; im.receiveShadow = true; grp.add(im); return im;
  };
  const std = (o) => new THREE.MeshStandardMaterial({ roughness: 0.6, ...o });
  const vT = vendTex();
  const vendF = std({ map: vT, emissiveMap: vT, emissive: '#ffffff', emissiveIntensity: 0.12, roughness: 0.25 });
  mk(new THREE.BoxGeometry(1.0, 1.83, 0.72), std({ color: '#ffffff', roughness: 0.4, metalness: 0.1 }), lists.vend, colors.vend);
  mk(new THREE.PlaneGeometry(0.86, 1.6).translate(0, 0.02, 0.362), vendF, lists.vendF, null, false);
  mk(new THREE.BoxGeometry(0.5, 0.8, 0.4), std({ color: '#3d6fb5' }), lists.bin);
  mk(bikeGeo(), std({ color: '#ffffff', roughness: 0.45, metalness: 0.5 }), lists.bike, colors.bike, false);
  mk(plantGeo(), std({ color: '#ffffff', roughness: 0.8 }), lists.pot, colors.pot, false);
  mk(bushGeo(), std({ color: '#ffffff', roughness: 0.9, flatShading: true }), lists.bush, colors.bush, false);
  const bT = boardTex();
  mk(aFrameGeo(), std({ map: bT, side: THREE.DoubleSide }), lists.board);
  mk(new THREE.PlaneGeometry(1, 1), std({ map: shutterTex(), roughness: 0.5, metalness: 0.3 }), lists.shut, null, false);
  mk(new THREE.BoxGeometry(1, 0.32, 0.32), std({ color: '#b9bdc0', roughness: 0.5, metalness: 0.3 }), lists.shutBox);
  mk(awningGeo(), std({ color: '#ffffff', roughness: 0.85, side: THREE.DoubleSide }), lists.awn, colors.awn);
  const lanM = std({ color: '#d4291f', emissive: '#ff5a2a', emissiveIntensity: 0.1, roughness: 0.7 });
  mk(new THREE.SphereGeometry(0.2, 10, 8).scale(1, 1.5, 1), lanM, lists.lan);
  const aT = acTex();
  mk(new THREE.BoxGeometry(0.11, 1, 0.09).translate(0, 0.5, 0), std({ color: '#d9d8d2', roughness: 0.8 }), lists.duct);
  mk(new THREE.BoxGeometry(0.8, 0.62, 0.3), [std({ color: '#e6e6e1' }), std({ color: '#e6e6e1' }), std({ color: '#e6e6e1' }), std({ color: '#e6e6e1' }), std({ map: aT }), std({ color: '#e6e6e1' })], lists.ac);
  night.push([vendF, 0.55, 0.12], [lanM, 0.7, 0.06]);   // kept under the bloom threshold: machines and lanterns glow, street lamps stay the brightest
  grp.userData = { night, counts: Object.fromEntries(Object.entries(lists).map(([k, v]) => [k, v.length])) };
  return grp;
}
