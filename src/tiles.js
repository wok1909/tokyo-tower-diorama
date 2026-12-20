import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// Spatial tiles for static instanced geometry (stage 2). A whole-map InstancedMesh is always drawn in full,
// wherever the camera looks. Here each one is re-bucketed into 250 m tiles (children that share geometry and
// material) with tight bounding spheres, so three.js frustum culling drops everything off screen, in the
// colour pass and in the shadow pass. The original mesh stays as the parent (its .visible still switches the
// whole thing) and is drawn itself, in one call, only for far map views where every tile would be visible.
// Things smaller than a few pixels on screen are skipped altogether.
const TS = 250, reg = [];
const _m = new THREE.Matrix4(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _q = new THREE.Quaternion();

export function tileize(root, min = 200) {
  const list = [];
  root.traverse((o) => { if (o.isInstancedMesh && o.frustumCulled && !o.userData.dynamic && !o.userData.tiled && !o.userData.tile && o.count >= min) list.push(o); });
  for (const o of list) {
    o.updateMatrixWorld(true);
    const g = o.geometry; if (!g.boundingSphere) g.computeBoundingSphere();
    const buckets = new Map(); let sc = 0;
    for (let i = 0; i < o.count; i++) {
      o.getMatrixAt(i, _m); _m.premultiply(o.matrixWorld); _m.decompose(_p, _q, _s);
      if (i < 8) sc = Math.max(sc, _s.x, _s.y, _s.z);
      const k = Math.floor(_p.x / TS) * 1000 + Math.floor(_p.z / TS);
      if (!buckets.has(k)) buckets.set(k, []); buckets.get(k).push(i);
    }
    const kids = [];
    for (const idx of buckets.values()) {
      const c = new THREE.InstancedMesh(g, o.material, idx.length);
      idx.forEach((i, j) => { o.getMatrixAt(i, _m); c.setMatrixAt(j, _m); });
      if (o.instanceColor) { const col = new THREE.Color(); idx.forEach((i, j) => { o.getColorAt(i, col); c.setColorAt(j, col); }); }
      c.castShadow = o.castShadow; c.receiveShadow = o.receiveShadow; c.renderOrder = o.renderOrder;
      if (o.customDepthMaterial) c.customDepthMaterial = o.customDepthMaterial;
      c.userData.tile = true; c.computeBoundingSphere();
      o.add(c); kids.push(c);
    }
    o.userData.tiled = true;
    reg.push({ o, kids, r: g.boundingSphere.radius * (sc || 1), cast: o.castShadow });
  }
  return list.length;
}
export const tileStats = () => [reg.length, reg.reduce((a, r) => a + r.kids.length, 0)];

// mpp > 0: map view (metres per pixel); mpp = 0: eye view at (ex, ey, ez) with focal length f in pixels
export function tileLOD(mpp, ex, ey, ez, f) {
  for (let k = reg.length - 1; k >= 0; k--) {
    const R = reg[k];
    if (!R.o.parent) { reg.splice(k, 1); continue; }           // rebuilt elsewhere (season)
    if (mpp > 0) {
      const px = (2 * R.r) / mpp, show = px >= 5, far = mpp > 0.75;
      R.o.layers.set(far && show ? 0 : 31);
      for (const c of R.kids) c.visible = show && !far;
    } else {
      R.o.layers.set(31);
      for (const c of R.kids) { const b = c.boundingSphere, d = Math.max(1, Math.hypot(b.center.x - ex, b.center.y - ey, b.center.z - ez) - b.radius); c.visible = ((2 * R.r) / d) * f >= 2.5; }
    }
  }
}

// Merge the many small static meshes of a hand-built model (landmarks, 9h, konbini) into one mesh per
// material: same picture, a fraction of the draw calls.
export function mergeStatic(root) {
  root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert(), groups = new Map(), gone = [];
  root.traverse((o) => {
    if (!o.isMesh || o.isInstancedMesh || o.isSkinnedMesh || Array.isArray(o.material) || o.children.length || o.userData.keep || !o.visible) return;
    let p = o.parent, vis = true; while (p && p !== root) { if (!p.visible) vis = false; p = p.parent; } if (!vis) return;
    const g = o.geometry; if (!g || !g.attributes.position || g.morphAttributes.position) return;
    const key = o.material.uuid + '|' + Object.keys(g.attributes).sort().join(',') + '|' + (g.index ? 'i' : 'n') + '|' + o.castShadow + o.receiveShadow + o.renderOrder + (o.customDepthMaterial ? o.customDepthMaterial.uuid : '');
    if (!groups.has(key)) groups.set(key, []); groups.get(key).push(o);
  });
  let before = 0, after = 0;
  for (const L of groups.values()) {
    before += L.length;
    if (L.length < 2) { after++; continue; }
    const geos = L.map((o) => { const g = o.geometry.clone(); g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld)); return g; });
    let merged = null; try { merged = mergeGeometries(geos, false); } catch (e) { merged = null; }
    if (!merged) { after += L.length; continue; }
    const m = new THREE.Mesh(merged, L[0].material); m.castShadow = L[0].castShadow; m.receiveShadow = L[0].receiveShadow; m.renderOrder = L[0].renderOrder;
    if (L[0].customDepthMaterial) m.customDepthMaterial = L[0].customDepthMaterial;
    root.add(m); after++;
    for (const o of L) gone.push(o);
  }
  for (const o of gone) { o.parent.remove(o); }
  return [before, after];
}
