import * as THREE from 'three';
import { buildDetailTrees } from './trees2.js';

// Far-tree impostors (stage 5). In wide map views every tree is a camera-facing card that shows a picture of the
// detailed tree model (branches + leaf cards) of its species, photographed once at start-up from four elevations,
// with and without leaves. 2 triangles per tree instead of a crown mesh, and far trees look like near ones.
// The cards are lit, shadowed and tinted (season colour per tree) like the meshes they replace; in the shadow
// pass they turn to face the sun, so each still casts a tree-shaped shadow.
const EL = [22, 38, 55, 75], CELL = 192, FR = 0.65;

export function buildImpostors(renderer, trees, U, NS) {
  const ROWS = EL.length * 2;
  const rt = new THREE.WebGLRenderTarget(NS * CELL, ROWS * CELL, { depthBuffer: true });
  rt.texture.generateMipmaps = true; rt.texture.minFilter = THREE.LinearMipmapLinearFilter; rt.texture.magFilter = THREE.LinearFilter;
  // ---- bake
  {
    const fake = [];
    for (let sp = 0; sp < NS; sp++) for (const bare of [0, 1]) fake.push({ sp, x: sp * 8, n: bare * 20, y: 0.3, r: 0.5, h: 1, rot: 0.6, seed: 0.5, leafHide: !!bare });
    const det = buildDetailTrees(fake, U, () => {});
    det.update(40, 10, 1e4);
    const sc = new THREE.Scene(); sc.add(det.grp);
    sc.add(new THREE.AmbientLight(0xffffff, Math.PI * 0.62));
    const dl = new THREE.DirectionalLight(0xffffff, Math.PI * 0.6); dl.position.set(0.35, 1, 0.45); sc.add(dl);
    const cam = new THREE.OrthographicCamera(-FR, FR, FR, -FR, 0.1, 30);
    const snow = U.uSnow ? U.uSnow.value : 0; if (U.uSnow) U.uSnow.value = 0;
    const prevRT = renderer.getRenderTarget(), prevCol = renderer.getClearColor(new THREE.Color()), prevA = renderer.getClearAlpha(), prevSh = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = false; renderer.setClearColor(0x000000, 0);
    rt.scissorTest = true;
    for (let sp = 0; sp < NS; sp++) for (const bare of [0, 1]) EL.forEach((el, r) => {
      const e = (el * Math.PI) / 180, hh = FR * (Math.cos(e) + Math.sin(e)), tx = sp * 8, tz = -bare * 20;
      cam.top = hh; cam.bottom = -hh; cam.updateProjectionMatrix();
      cam.position.set(tx + Math.cos(e) * Math.sin(0.5) * 8, 0.5 + Math.sin(e) * 8, tz + Math.cos(e) * Math.cos(0.5) * 8); cam.lookAt(tx, 0.5, tz);
      rt.viewport.set(sp * CELL, (r + bare * EL.length) * CELL, CELL, CELL); rt.scissor.copy(rt.viewport);
      renderer.setRenderTarget(rt); renderer.clear(); renderer.render(sc, cam);
    });
    rt.scissorTest = false; rt.viewport.set(0, 0, NS * CELL, ROWS * CELL);
    renderer.setRenderTarget(prevRT); renderer.setClearColor(prevCol, prevA); renderer.shadowMap.autoUpdate = prevSh;
    if (U.uSnow) U.uSnow.value = snow;
    det.grp.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) { if (o.material.map) o.material.map.dispose(); o.material.dispose(); } });
  }
  // ---- cards
  const n = trees.length, g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1], 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  const iPos = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3), iSize = new THREE.InstancedBufferAttribute(new Float32Array(n * 2), 2);
  const iCol = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3), iSp = new THREE.InstancedBufferAttribute(new Float32Array(n), 1);
  g.setAttribute('iPos', iPos); g.setAttribute('iSize', iSize); g.setAttribute('color', iCol); g.setAttribute('iSp', iSp);
  g.instanceCount = n;
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 3000);
  const uImp = { value: new THREE.Vector4(1, Math.cos(0.66), Math.sin(0.66), 0) };
  const patch = (lit) => (sh) => {
    Object.assign(sh.uniforms, U); sh.uniforms.uImp = uImp;
    sh.vertexShader = 'attribute vec3 iPos; attribute vec2 iSize; attribute float iSp; uniform vec4 uImp; varying vec2 vQ; varying float vBare;\n' + sh.vertexShader
      .replace('#include <uv_vertex>', `#include <uv_vertex>
        vQ = uv; vBare = step(15.5, iSp);
        { float bare = step(15.5, iSp), sp = iSp - bare * 16.0; vMapUv = (vec2(sp, uImp.x + bare * ${EL.length}.0) + uv) / vec2(${NS}.0, ${ROWS}.0); }`)
      .replace('#include <project_vertex>', `
        vec3 ctr = iPos + vec3(0.0, iSize.y * 0.5, 0.0);
        vec4 mvPosition = viewMatrix * vec4(ctr, 1.0);
        mvPosition.xy += position.xy * vec2(iSize.x, iSize.y * uImp.y + iSize.x * uImp.z) * ${(2 * FR).toFixed(2)};
        gl_Position = projectionMatrix * mvPosition;`)
      .replace('#include <worldpos_vertex>', 'vec4 worldPosition = inverse(viewMatrix) * mvPosition;');
    sh.fragmentShader = 'uniform float uSnow; varying vec2 vQ; varying float vBare;\n' + sh.fragmentShader
      .replace('#include <map_fragment>', `#include <map_fragment>
        diffuseColor.rgb /= max(diffuseColor.a, 0.08);
        { vec2 tq = fwidth(vMapUv) * vec2(${NS * CELL}.0, ${ROWS * CELL}.0); float lod = max(0.0, log2(max(tq.x, tq.y)));
          diffuseColor.a = min(1.0, diffuseColor.a * (1.0 + 0.55 * lod * (1.0 - 0.8 * vBare))); }      // small cards keep their coverage`);
    if (lit) sh.fragmentShader = sh.fragmentShader
      .replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vec3((vQ.x - 0.5) * 1.5, (vQ.y - 0.42) * 1.5, 0.6)); vec3 nonPerturbedNormal = normal;')
      .replace('#include <color_fragment>', '#include <color_fragment>\n  diffuseColor.rgb *= 0.62 + 0.55 * smoothstep(0.15, 0.85, vQ.y);\n  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.93, 0.95, 0.97), uSnow * smoothstep(0.45, 0.82, vQ.y) * mix(0.6, 0.25, vBare));');
  };
  const mat = new THREE.MeshLambertMaterial({ map: rt.texture, alphaTest: 0.3, vertexColors: true });
  mat.onBeforeCompile = patch(true);
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: rt.texture, alphaTest: 0.3 });
  depth.onBeforeCompile = patch(false);
  const mesh = new THREE.Mesh(g, mat);
  mesh.customDepthMaterial = depth; mesh.castShadow = true; mesh.receiveShadow = true; mesh.frustumCulled = false; mesh.visible = false;
  const dir = new THREE.Vector3();
  return {
    mesh, tex: rt.texture,
    // tree list -> cards: position, size, season colour, species (+16 = leafless)
    sync(K, KB) {
      trees.forEach((t, i) => {
        iPos.setXYZ(i, t.x, t.y - 0.3, -t.n); iSize.setXY(i, t.r * 2, t.h);
        const bare = t.leafHide, c = t.lc;
        if (bare || !c) iCol.setXYZ(i, KB, KB, KB); else { const l = (c.r + c.g + c.b) / 3 * 0.2; iCol.setXYZ(i, (c.r * 0.8 + l) * K, (c.g * 0.8 + l) * K, (c.b * 0.8 + l) * K); }   // a little greyer: mesh crowns have AO and pale leaf tips
        iSp.setX(i, t.sp + (bare ? 16 : 0));
      });
      iPos.needsUpdate = iSize.needsUpdate = iCol.needsUpdate = iSp.needsUpdate = true;
    },
    // pick the picture taken nearest to the camera's elevation
    setView(camera) {
      camera.getWorldDirection(dir);
      const el = (Math.asin(Math.min(1, Math.max(-1, -dir.y))) * 180) / Math.PI;
      let b = 0; EL.forEach((e, i) => { if (Math.abs(e - el) < Math.abs(EL[b] - el)) b = i; });
      const e = (EL[b] * Math.PI) / 180; uImp.value.set(b, Math.cos(e), Math.sin(e), 0);
    },
  };
}
