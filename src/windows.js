import * as THREE from 'three';
import { planeCovers, planeRectCovered } from './osm.js';

// Near-camera 3D window modules (Namsan's recessed wall modules), placed on the REAL facade planes of each
// building (vertical faces of the PLATEAU mesh / our own prisms) and only where a window's whole rectangle
// lies on that face -- so nothing hangs in the air where a LOD2 block slopes, steps back or has a gap.
// Same cell size, opening rectangle and floor rules as the building shader, so frames sit on the painted
// windows. Rebuilt around the viewer every ~10 m into one instanced mesh.
const FRAME = ['#c9ccce', '#3b3e42', '#e6e4dd', '#8a7560', '#a9adb0'];
export class WindowModules {
  constructor(planes) {
    this.planes = [];
    this.grid = new Map();
    const C = 40;
    for (const P of planes) {
      if (P.type === 3 || P.type === 5 || P.h < 3) continue;
      // plane extent in world (two ends of its s range at the offset)
      const tx = -P.nz, tz = P.nx;
      const ax = tx * P.s0 + P.nx * P.off, az = tz * P.s0 + P.nz * P.off, bx = tx * P.s1 + P.nx * P.off, bz = tz * P.s1 + P.nz * P.off;
      P.seedQ = Math.round(P.seed * 4096) / 4096;
      P.col = FRAME[Math.floor(((P.seedQ * 7.31) % 1) * FRAME.length)];
      P.bands = ((P.seedQ * 5.17) % 1) < 0.5;
      P.rot = Math.atan2(P.nx, P.nz);
      P.ends = [ax, -az, bx, -bz];
      const k = this.planes.push(P) - 1;
      for (let gx = Math.floor(Math.min(ax, bx) / C); gx <= Math.floor(Math.max(ax, bx) / C); gx++) for (let gn = Math.floor(Math.min(-az, -bz) / C); gn <= Math.floor(Math.max(-az, -bz) / C); gn++) {
        const key = gx * 10007 + gn; if (!this.grid.has(key)) this.grid.set(key, []); this.grid.get(key).push(k);
      }
    }
    this.C = C; this.cap = 90000;
    const mat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.5, metalness: 0.25 });
    this.mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), mat, this.cap);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.setColorAt(0, new THREE.Color());
    this.mesh.count = 0; this.mesh.castShadow = true; this.mesh.receiveShadow = true; this.mesh.frustumCulled = false;
    this.last = null;
    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._v = new THREE.Vector3(); this._s = new THREE.Vector3(); this._c = new THREE.Color(); this._Y = new THREE.Vector3(0, 1, 0);
  }
  // box centred at (s, y) on plane P, z out of the face; size (along, up, out)
  put(P, sv, y, z, sx, sy, sz, col) {
    if (this.n >= this.cap) return;
    const x = -P.nz * sv + P.nx * (P.off + z), wz = P.nx * sv + P.nz * (P.off + z);
    this._q.setFromAxisAngle(this._Y, P.rot);
    this._m.compose(this._v.set(x, y, wz), this._q, this._s.set(sx, sy, sz));
    this.mesh.setMatrixAt(this.n, this._m); this.mesh.setColorAt(this.n, this._c.set(col)); this.n++;
  }
  gen(P) {
    if (P.balcony || P.pilot) return;                                   // 3D balconies already dress this face
    const T = P.type, so = P.seedQ * 31;                     // shader u = s + seed*31
    const fh = T === 0 ? 3.0 : T === 1 ? 3.8 : T === 2 ? 3.0 : 4.2, ww = T === 0 ? 3.2 : T === 1 ? 1.7 : T === 2 ? 3.6 : 1.5;
    const vTop = P.h - 1.2, vBot = T === 0 || T === 2 ? 2.6 : 4.2;
    const yMin = Math.max(P.y0, P.g0 + vBot), yMax = Math.min(P.y1, P.g0 + vTop);
    if (yMax - yMin < 1) return;
    const k0 = Math.ceil((P.s0 + so) / ww), k1 = Math.floor((P.s1 + so) / ww) - 1;
    if (k1 < k0) return;
    const sAt = (u) => u - so, sill = '#d8d5cc';
    const j0 = Math.floor((yMin - P.g0) / fh), j1 = Math.ceil((yMax - P.g0) / fh);
    if (T === 4) {
      for (let j = j0; j < j1; j++) {
        const yb = P.g0 + j * fh, yt = yb + fh; if (yb < yMin - 0.01 || yt > yMax + 0.01) continue;
        let run = null;
        for (let k = k0; k <= k1 + 1; k++) {
          const sv = sAt(k * ww);
          if (planeRectCovered(P, sv - 0.3, sv + 0.3, yb + 0.1, yt - 0.1)) { this.put(P, sv, (yb + yt) / 2, 0.14, 0.07, fh, 0.28, P.col); run = run ? [run[0], sv] : [sv, sv]; }
        }
        if (run && run[1] - run[0] > 1) this.put(P, (run[0] + run[1]) / 2, yb, 0.05, run[1] - run[0], 0.12, 0.1, P.col);
      }
      return;
    }
    if (T === 1) {
      for (let j = j0; j <= j1; j++) {
        const yb = P.g0 + (j + 0.3) * fh, yt = P.g0 + (j + 0.9) * fh;
        if (yb < yMin || yt > yMax) continue;
        // contiguous runs of fully-covered cells
        let a = null;
        const flush = (kEnd) => {
          if (a === null) return;
          const s0 = sAt(a * ww), s1 = sAt(kEnd * ww), sm = (s0 + s1) / 2, span = s1 - s0;
          this.put(P, sm, yb - 0.03, 0.07, span + 0.1, 0.07, 0.16, sill);
          this.put(P, sm, yt + 0.03, 0.05, span + 0.1, 0.07, 0.1, P.col);
          for (let k = a; k <= kEnd; k++) this.put(P, sAt(k * ww), (yb + yt) / 2, 0.04, 0.06, yt - yb, 0.09, P.col);
          if (P.bands && planeRectCovered(P, s0, s1, P.g0 + (j + 1) * fh - 0.15, P.g0 + (j + 1) * fh + 0.1)) this.put(P, sm, P.g0 + (j + 1) * fh - 0.02, 0.12, span + 0.2, 0.22, 0.26, sill);
          a = null;
        };
        for (let k = k0; k <= k1; k++) {
          const ok = planeRectCovered(P, sAt(k * ww), sAt((k + 1) * ww), yb - 0.1, yt + 0.1);
          if (ok && a === null) a = k;
          if (!ok) flush(k);
        }
        flush(k1 + 1);
      }
      return;
    }
    if (T === 2 && ((P.seedQ * 13.71) % 1) > 0.35) return;    // painted balcony-door facades
    const sx = T === 0 ? 0.42 : 0.55, sy = T === 0 ? 0.45 : 0.5;
    const loy = 0.5 - sy / 2, hiy = 0.5 + sy / 2, w = sx * ww, hgt = sy * fh;
    for (let k = k0; k <= k1; k++) {
      const sv = sAt((k + 0.5) * ww);
      for (let j = j0; j <= j1; j++) {
        const yb = P.g0 + (j + loy) * fh, yt = P.g0 + (j + hiy) * fh;
        if (yb < yMin || yt > yMax) continue;
        if (!planeRectCovered(P, sv - w / 2 - 0.15, sv + w / 2 + 0.15, yb - 0.15, yt + 0.12)) continue;
        const yc = (yb + yt) / 2;
        this.put(P, sv, yt + 0.03, 0.05, w + 0.12, 0.06, 0.1, P.col);
        this.put(P, sv, yb - 0.02, 0.05, w + 0.12, 0.05, 0.1, P.col);
        this.put(P, sv - w / 2 - 0.03, yc, 0.05, 0.06, hgt, 0.1, P.col);
        this.put(P, sv + w / 2 + 0.03, yc, 0.05, 0.06, hgt, 0.1, P.col);
        if (w > 1.0) this.put(P, sv, yc, 0.03, 0.04, hgt, 0.06, P.col);
        this.put(P, sv, yb - 0.07, 0.08, w + 0.26, 0.06, 0.17, sill);
        if (T === 0 && ((k * 7 + j * 3) % 5 + 5) % 5 === 0 && planeCovers(P, sv, yt + 0.4)) this.put(P, sv, yt + 0.25, 0.2, w + 0.3, 0.05, 0.42, '#7d7f80');
      }
    }
  }
  update(x, n, R) {
    if (R <= 0) { if (this.mesh.count) { this.mesh.count = 0; this.mesh.visible = false; this.last = null; return true; } return false; }
    if (this.last && Math.hypot(x - this.last[0], n - this.last[1]) < 10 && Math.abs(R - this.last[2]) < R * 0.2) return false;
    this.last = [x, n, R];
    this.n = 0;
    const C = this.C, seen = new Set(), list = [];
    for (let gx = Math.floor((x - R) / C); gx <= Math.floor((x + R) / C); gx++) for (let gn = Math.floor((n - R) / C); gn <= Math.floor((n + R) / C); gn++) {
      const L = this.grid.get(gx * 10007 + gn); if (!L) continue;
      for (const k of L) {
        if (seen.has(k)) continue; seen.add(k);
        const P = this.planes[k], [ax, an, bx, bn] = P.ends, dx = bx - ax, dn = bn - an, L2 = dx * dx + dn * dn || 1;
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (n - an) * dn) / L2)), d = Math.hypot(x - ax - dx * t, n - an - dn * t);
        if (d < R) list.push([d, P]);
      }
    }
    list.sort((a, b) => a[0] - b[0]);
    for (const [, P] of list) { if (this.n >= this.cap) break; this.gen(P); }
    this.mesh.count = this.n; this.mesh.visible = this.n > 0;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    return true;
  }
}
