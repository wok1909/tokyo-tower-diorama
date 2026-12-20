import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import * as W from './world.js';

// Convenience stores + PMO 浜松町 II, abstracted from street photos:
//  - konbini(): a real shop volume behind the glass — bright ceiling with linear lights, walk-in fridge
//    wall at the back, gondola aisles running in from the window, magazine rack along the glass,
//    counter with registers and a hot-snack case by the door, automatic doors, posters, fascia sign,
//    projecting sign, recycling bins, light spill on the pavement at night.
//  - ナチュラルローソン sits in the Presso Inn (built there); ファミリーマート fills the ground floor of
//    the corner building ~45 m west of it (rebuilt here, PLATEAU 5422 skipped).
//  - PMO 浜松町 II (PLATEAU 4264 skipped): 9 floors, glass curtain wall to 大門通り in a heavy dark
//    frame, ground floor recessed behind black vertical slats with the "pmo" fascia, monolith sign.

const D2R = Math.PI / 180;
const keep = ['position', 'normal', 'uv'];
class Kit {
  constructor() { this.m = new Map(); }
  add(geo, mat, mtx) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    if (!g.attributes.normal) g.computeVertexNormals();
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    for (const k of Object.keys(g.attributes)) if (!keep.includes(k)) g.deleteAttribute(k);
    if (mtx) g.applyMatrix4(mtx);
    if (!this.m.has(mat)) this.m.set(mat, []);
    this.m.get(mat).push(g);
  }
  bx(u0, u1, y0, y1, v0, v1, mat) {
    if (u1 - u0 < 1e-3 || y1 - y0 < 1e-3 || v1 - v0 < 1e-3) return;
    this.add(new THREE.BoxGeometry(u1 - u0, y1 - y0, v1 - v0), mat, new THREE.Matrix4().makeTranslation((u0 + u1) / 2, (y0 + y1) / 2, -(v0 + v1) / 2));
  }
  // plane facing -v (towards the street side of the local frame); flip = face +v
  pl(uc, yc, v, w, h, mat, flip = false) {
    const g = new THREE.PlaneGeometry(w, h); if (flip) g.rotateY(Math.PI);
    this.add(g, mat, new THREE.Matrix4().makeTranslation(uc, yc, -v));
  }
  into(grp, cast = true) {
    for (const [mat, gs] of this.m) {
      const mesh = new THREE.Mesh(mergeGeometries(gs), mat);
      mesh.castShadow = cast && !mat.transparent; mesh.receiveShadow = true;
      grp.add(mesh);
    }
    return grp;
  }
}
const std = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.7, ...o });
// curtain-wall glass: the same sky / skyline reflection as the city's glazing (uniforms wired from main.js)
export const GLASSU = { uZen: { value: new THREE.Color('#9fc0dc') }, uHor: { value: new THREE.Color('#dfe8ee') }, uSunW: { value: new THREE.Vector3(0, 1, 0) }, uNight: { value: 0 } };
function skyGlass(mat, k = 1) {
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, GLASSU);
    sh.vertexShader = 'varying vec3 vGWP; varying vec3 vGWN;\n' + sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n  vGWP = (modelMatrix * vec4(transformed, 1.0)).xyz; vGWN = normalize(mat3(modelMatrix) * objectNormal);');
    sh.fragmentShader = 'uniform vec3 uZen, uHor, uSunW; uniform float uNight; varying vec3 vGWP; varying vec3 vGWN;\n' + sh.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
  { vec3 Vw = normalize(cameraPosition - vGWP), Nw = normalize(vGWN); if (dot(Nw, Vw) < 0.0) Nw = -Nw;
    vec3 Rw = reflect(-Vw, Nw); float facing = clamp(dot(Nw, Vw), 0.0, 1.0);
    float band = fract(sin(floor((vGWP.x + vGWP.z) / 9.0 + Rw.x * 4.0) * 91.7) * 437.5);
    float sky = 0.02 + 0.16 * band * step(0.3, band);
    float up = smoothstep(sky - 0.02, sky + 0.02, Rw.y);
    vec3 refl = mix(uHor * vec3(0.4, 0.43, 0.48), mix(uHor, uZen, smoothstep(sky, 0.7, Rw.y)), up);
    refl += vec3(1.0, 0.94, 0.82) * pow(max(dot(Rw, normalize(uSunW + vec3(0.0, 1e-4, 0.0))), 0.0), 80.0) * 2.0 * up;
    totalEmissiveRadiance += refl * (0.18 + 0.6 * pow(1.0 - facing, 3.0)) * (1.0 - uNight) * ${k.toFixed(2)}; }`);
  };
  mat.customProgramCacheKey = () => 'skyGlass' + k;
  return mat;
}
function placed(x, n, ang, g0) { const g = new THREE.Group(); g.position.set(x, g0, -n); g.rotation.y = ang * D2R; return g; }
function groundAt(x, n, ang, hu, hv) {
  const c = Math.cos(ang * D2R), s = Math.sin(ang * D2R);
  let g = Infinity;
  for (const [u, v] of [[0, 0], [-hu, -hv], [hu, -hv], [hu, hv], [-hu, hv]]) g = Math.min(g, W.height(x + u * c - v * s, n + u * s + v * c));
  return g;
}
function canvasTex(w, h, draw) {
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  draw(cv.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}
function rng(seed) { let s = seed; return () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; }
const PACK = ['#e53b2f', '#f2a81d', '#2d7bd8', '#3aa655', '#f4f1e8', '#ffd84a', '#7b4bc7', '#ec6aa0', '#1e2a44', '#ff7a2a', '#9fd4e8', '#c8102e'];

// ----------------------------------------------------------------- textures
const shelfTex = (seed) => canvasTex(256, 160, (x, w, h) => {
  const r = rng(seed);
  x.fillStyle = '#e9ecee'; x.fillRect(0, 0, w, h);
  const rows = 5, rh = h / rows;
  for (let i = 0; i < rows; i++) {
    const y0 = i * rh;
    for (let px = 2; px < w - 2;) {
      const pw = 5 + r() * 10, ph = rh * (0.45 + r() * 0.42), c = PACK[Math.floor(r() * PACK.length)];
      x.fillStyle = c; x.fillRect(px, y0 + rh - 5 - ph, pw - 1.2, ph);
      x.fillStyle = 'rgba(255,255,255,0.35)'; x.fillRect(px, y0 + rh - 5 - ph, pw - 1.2, ph * 0.18);
      px += pw;
    }
    x.fillStyle = '#ffffff'; x.fillRect(0, y0 + rh - 5, w, 5);           // shelf edge + price rail
    x.fillStyle = '#f4d23a'; for (let px = 6; px < w; px += 22) x.fillRect(px, y0 + rh - 4, 8, 3);
  }
});
const fridgeTex = (seed) => canvasTex(512, 224, (x, w, h) => {
  const r = rng(seed);
  x.fillStyle = '#f3f7fb'; x.fillRect(0, 0, w, h);
  const dw = 64;
  for (let d = 0; d < w / dw; d++) {
    const ox = d * dw;
    for (let row = 0; row < 5; row++) {
      const y1 = 18 + row * 40, kind = r();
      for (let px = ox + 6; px < ox + dw - 6; px += 7) {
        const c = kind < 0.35 ? PACK[Math.floor(r() * 5)] : kind < 0.7 ? ['#2d7bd8', '#9fd4e8', '#f4f1e8'][Math.floor(r() * 3)] : PACK[Math.floor(r() * PACK.length)];
        const bh = 22 + r() * 9;
        x.fillStyle = c; x.fillRect(px, y1 + 34 - bh, 5, bh); x.fillStyle = '#fff'; x.fillRect(px + 1, y1 + 34 - bh, 3, 3);
      }
      x.fillStyle = '#c9d2da'; x.fillRect(ox, y1 + 34, dw, 3);
    }
    x.fillStyle = '#4b5258'; x.fillRect(ox, 0, 4, h); x.fillRect(ox + dw - 4, 0, 4, h);   // door frames
    x.fillStyle = '#9aa3aa'; x.fillRect(ox + dw - 12, 70, 3, 60);                          // handle
  }
  x.fillStyle = '#4b5258'; x.fillRect(0, 0, w, 10); x.fillRect(0, h - 8, w, 8);
});
const magTex = () => canvasTex(512, 96, (x, w, h) => {
  const r = rng(77);
  x.fillStyle = '#d9dcde'; x.fillRect(0, 0, w, h);
  for (let px = 2; px < w;) {
    const cw = 18 + r() * 8; const c = PACK[Math.floor(r() * PACK.length)];
    for (const [y0, hh] of [[4, 40], [50, 40]]) {
      x.fillStyle = c; x.fillRect(px, y0, cw - 2, hh);
      x.fillStyle = '#fff'; x.fillRect(px + 2, y0 + 3, cw - 6, 7);
      x.fillStyle = 'rgba(0,0,0,0.25)'; x.fillRect(px + 2, y0 + 16 + r() * 10, (cw - 6) * r(), 4);
    }
    px += cw;
  }
});
const cigTex = () => canvasTex(256, 128, (x, w, h) => {
  const r = rng(13);
  x.fillStyle = '#2b2e33'; x.fillRect(0, 0, w, h);
  for (let row = 0; row < 6; row++) for (let px = 3; px < w - 6; px += 9) { x.fillStyle = ['#f4f1e8', '#c8102e', '#2d7bd8', '#d6b25e', '#1e2a44', '#9aa3aa'][Math.floor(r() * 6)]; x.fillRect(px, 4 + row * 21, 7, 15); }
});
const posterTex = (seed) => canvasTex(128, 96, (x, w, h) => {
  const r = rng(seed);
  x.fillStyle = PACK[Math.floor(r() * PACK.length)]; x.fillRect(0, 0, w, h);
  x.fillStyle = '#fff'; x.fillRect(8, 8, w - 16, 26);
  x.fillStyle = PACK[Math.floor(r() * PACK.length)]; x.beginPath(); x.arc(w * 0.68, h * 0.66, 22, 0, 7); x.fill();
  x.fillStyle = '#ffe14a'; x.fillRect(10, h - 26, 46, 16);
});
// fascia signs: brand colours + plain lettering (no logo artwork)
const txt = (x, t, size, color, px, py, font = '"Helvetica Neue", Arial, sans-serif', weight = 'bold') => { x.fillStyle = color; x.font = `${weight} ${size}px ${font}`; x.textBaseline = 'middle'; x.fillText(t, px, py); };
const BRANDS = {
  FM: {
    side: '#ffffff', accent: '#1aa04a', accent2: '#0a6fb9', counter: '#e8e8e4',
    sign: (x, w, h) => { x.fillStyle = '#fff'; x.fillRect(0, 0, w, h); x.fillStyle = '#1aa04a'; x.fillRect(0, 0, w, h * 0.24); x.fillStyle = '#0a6fb9'; x.fillRect(0, h * 0.76, w, h * 0.24); x.textAlign = 'center'; txt(x, 'FamilyMart', Math.round(h * 0.42), '#0a6fb9', w / 2, h * 0.5); },
    box: (x, w, h) => { x.fillStyle = '#fff'; x.fillRect(0, 0, w, h); x.fillStyle = '#1aa04a'; x.fillRect(0, 0, w, h * 0.3); x.fillStyle = '#0a6fb9'; x.fillRect(0, h * 0.7, w, h * 0.3); x.textAlign = 'center'; txt(x, 'FamilyMart', Math.round(h * 0.17), '#0a6fb9', w / 2, h / 2); },
  },
  NL: {
    side: '#6a2a24', accent: '#6a2a24', accent2: '#c9b38c', counter: '#8a6a4c',
    sign: (x, w, h) => { x.fillStyle = '#6a2a24'; x.fillRect(0, 0, w, h); x.fillStyle = '#e8dcc6'; x.fillRect(0, h * 0.08, w, 3); x.fillRect(0, h * 0.92 - 3, w, 3); x.textAlign = 'center'; txt(x, 'NATURAL LAWSON', Math.round(h * 0.34), '#f6efe2', w / 2, h * 0.52, 'Georgia, "Times New Roman", serif', '600'); },
    box: (x, w, h) => { x.fillStyle = '#6a2a24'; x.fillRect(0, 0, w, h); x.textAlign = 'center'; txt(x, 'NATURAL', Math.round(h * 0.15), '#f6efe2', w / 2, h * 0.4, 'Georgia, serif', '600'); txt(x, 'LAWSON', Math.round(h * 0.15), '#f6efe2', w / 2, h * 0.6, 'Georgia, serif', '600'); },
  },
  LAW: {
    side: '#1d5fae', accent: '#1d5fae', accent2: '#8fc3ea', counter: '#e9ecef',
    sign: (x, w, h) => { x.fillStyle = '#1d5fae'; x.fillRect(0, 0, w, h); x.fillStyle = '#ffffff'; x.fillRect(0, h * 0.86, w, h * 0.05); x.textAlign = 'center'; txt(x, 'LAWSON', Math.round(h * 0.5), '#ffffff', w / 2, h * 0.47); },
    box: (x, w, h) => { x.fillStyle = '#1d5fae'; x.fillRect(0, 0, w, h); x.textAlign = 'center'; txt(x, 'LAWSON', Math.round(h * 0.2), '#ffffff', w / 2, h * 0.5); },
  },
  SE: {
    side: '#ffffff', accent: '#f08300', accent2: '#00865f', counter: '#eceeed',
    sign: (x, w, h) => {
      x.fillStyle = '#fff'; x.fillRect(0, 0, w, h);
      const st = [['#f08300', 0.62], ['#00865f', 0.72], ['#e6002d', 0.82]];
      for (const [c, y] of st) { x.fillStyle = c; x.fillRect(0, h * y, w, h * 0.09); }
      x.textAlign = 'center'; txt(x, '7-ELEVEN', Math.round(h * 0.36), '#00865f', w / 2, h * 0.32);
    },
    box: (x, w, h) => { x.fillStyle = '#fff'; x.fillRect(0, 0, w, h); for (const [c, y] of [['#f08300', 0.62], ['#00865f', 0.72], ['#e6002d', 0.82]]) { x.fillStyle = c; x.fillRect(0, h * y, w, h * 0.08); } x.textAlign = 'center'; txt(x, '7-ELEVEN', Math.round(h * 0.15), '#00865f', w / 2, h * 0.36); },
  },
};

// ----------------------------------------------------------------- shared materials (one set per brand, reused by every shop)
const noHAO = (m) => { m.userData.hao = true; return m; };   // lit interiors: keep the height-field AO off them
let GM = null;
const BM = new Map();
const regs = new WeakMap();
function reg(night, list) { let r = regs.get(night); if (!r) regs.set(night, (r = new Set())); for (const e of list) if (!r.has(e[0])) { r.add(e[0]); night.push(e); } }
function genericMats(night) {
  if (!GM) {
    const mT = magTex(), cT = cigTex();
    const poolT = canvasTex(128, 128, (x, w, hh) => { const g = x.createRadialGradient(w / 2, hh / 2, 0, w / 2, hh / 2, w / 2); g.addColorStop(0, 'rgba(240,246,255,1)'); g.addColorStop(0.55, 'rgba(235,242,255,0.4)'); g.addColorStop(1, 'rgba(230,240,255,0)'); x.fillStyle = g; x.fillRect(0, 0, w, hh); });
    const poolM = new THREE.MeshBasicMaterial({ map: poolT, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 });
    GM = {
      floor: noHAO(std('#dfe1df', { roughness: 0.25, metalness: 0.05, emissive: '#ffffff', emissiveIntensity: 0.05 })),
      ceil: noHAO(std('#f6f7f8', { emissive: '#f3f6ff', emissiveIntensity: 0.55 })),
      strip: noHAO(std('#ffffff', { emissive: '#eef4ff', emissiveIntensity: 2.2 })),
      wall: noHAO(std('#eef0f0', { emissive: '#f1f4fb', emissiveIntensity: 0.3 })),
      gTop: noHAO(std('#f2f2f0', { emissive: '#ffffff', emissiveIntensity: 0.12 })),
      mag: noHAO(std('#ffffff', { map: mT, emissiveMap: mT, emissive: '#ffffff', emissiveIntensity: 0.25 })),
      cig: noHAO(std('#ffffff', { map: cT, emissiveMap: cT, emissive: '#ffffff', emissiveIntensity: 0.25 })),
      dark: std('#2a2d31', { roughness: 0.5, metalness: 0.3 }),
      steel: std('#c3c6c9', { roughness: 0.3, metalness: 0.8 }),
      hot: noHAO(std('#ffcf8a', { emissive: '#ffb45e', emissiveIntensity: 1.1 })),
      screen: noHAO(std('#6fa7c8', { emissive: '#8fd0ff', emissiveIntensity: 0.6 })),
      top: std('#f7f7f5', { roughness: 0.3 }),
      matM: std('#3a3b3c', { roughness: 0.95 }),
      binBody: std('#d7d9d8', { roughness: 0.5 }),
      bins: ['#2d7bd8', '#3aa655', '#f2a81d', '#e53b2f'].map((c) => std(c)),
      glass: new THREE.MeshStandardMaterial({ color: '#cfe0e6', roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.16, depthWrite: false }),
      posters: [0, 1, 2, 3, 4, 5].map((i) => { const t = posterTex(31 + i * 7); return noHAO(std('#ffffff', { map: t, emissiveMap: t, emissive: '#ffffff', emissiveIntensity: 0.3 })); }),
      pool: poolM,
      poolOp: { set emissiveIntensity(v) { poolM.opacity = Math.min(0.3, v); } },
    };
  }
  reg(night, [[GM.ceil, 0.15, 0.55], [GM.strip, 0.4, 2.2], [GM.wall, 0.08, 0.3], [GM.mag, 0.08, 0.25], [GM.floor, 0.05, 0.05], [GM.poolOp, 0.28, 0]]);
  return GM;
}
function brandMats(brand, night) {
  if (!BM.has(brand)) {
    const B = BRANDS[brand], sd = { FM: 3, NL: 9, LAW: 5, SE: 7 }[brand];
    const fT = fridgeTex(sd), signT = canvasTex(1024, 160, B.sign), boxT = canvasTex(256, 256, B.box);
    signT.wrapS = THREE.RepeatWrapping;
    BM.set(brand, {
      fridge: noHAO(std('#ffffff', { map: fT, emissiveMap: fT, emissive: '#ffffff', emissiveIntensity: 0.7, roughness: 0.2 })),
      shelves: [0, 1, 2].map((i) => { const t = shelfTex(11 + i * 7 + sd); return noHAO(std('#ffffff', { map: t, emissiveMap: t, emissive: '#ffffff', emissiveIntensity: 0.22, roughness: 0.6 })); }),
      acc: noHAO(std(B.accent, { emissive: B.accent, emissiveIntensity: 0.25 })),
      acc2: std(B.accent2, { emissive: B.accent2, emissiveIntensity: 0.3 }),
      counter: std(B.counter, { roughness: 0.45 }),
      sign: std('#ffffff', { map: signT, emissiveMap: signT, emissive: '#ffffff', emissiveIntensity: 0.35, roughness: 0.4 }),
      side: std(B.side, { emissive: B.side, emissiveIntensity: 0.2, roughness: 0.4 }),
      box: std('#ffffff', { map: boxT, emissiveMap: boxT, emissive: '#ffffff', emissiveIntensity: 0.35 }),
      signTex: B.sign,
    });
  }
  const m = BM.get(brand);
  reg(night, [[m.fridge, 0.15, 0.7], [m.sign, 0.3, 0.35], [m.side, 0.15, 0.2], [m.box, 0.3, 0.35], ...m.shelves.map((x) => [x, 0.06, 0.22])]);
  return m;
}

// a kit that places everything through a base matrix (lets many shops share one merged mesh per material)
class XKit {
  constructor(kit, M) { this.kit = kit; this.M = M; }
  add(geo, mat, mtx) { this.kit.add(geo, mat, mtx ? this.M.clone().multiply(mtx) : this.M.clone()); }
  bx(u0, u1, y0, y1, v0, v1, mat) { if (u1 - u0 < 1e-3 || y1 - y0 < 1e-3 || v1 - v0 < 1e-3) return; this.add(new THREE.BoxGeometry(u1 - u0, y1 - y0, v1 - v0), mat, new THREE.Matrix4().makeTranslation((u0 + u1) / 2, (y0 + y1) / 2, -(v0 + v1) / 2)); }
  pl(uc, yc, v, w, h, mat, flip = false) { const g = new THREE.PlaneGeometry(w, h); if (flip) g.rotateY(Math.PI); this.add(g, mat, new THREE.Matrix4().makeTranslation(uc, yc, -v)); }
}
// vertical plane at u = const facing +u (s = 1) or -u (s = -1)
const side = (k, u, yc, vc, w, h, mat, s) => { const g = new THREE.PlaneGeometry(w, h); g.rotateY(s > 0 ? Math.PI / 2 : -Math.PI / 2); k.add(g, mat, new THREE.Matrix4().makeTranslation(u, yc, -vc)); };
const top = (k, uc, y, vc, w, d, mat) => { const g = new THREE.PlaneGeometry(w, d); g.rotateX(-Math.PI / 2); k.add(g, mat, new THREE.Matrix4().makeTranslation(uc, y, -vc)); };

// ----------------------------------------------------------------- the shop
// local frame: the shop spans u0..u1, its glass front on v = fr facing -v (the street), interior to fr + D.
// door: u centre of the automatic doors; counter at the door end. Everything goes into the kit k.
export function konbini(grp, k, o, night) {
  const { u0, u1, fr, D = 7, h = 3.3, brand = 'FM', door = u1 - 2.2, pave } = o;
  const G = genericMats(night), B = brandMats(brand, night);
  const W2 = u1 - u0, uc = (u0 + u1) / 2, dir = door > uc ? 1 : -1;
  // shell: floor, lit ceiling with LED lines, side walls
  k.bx(u0, u1, -0.4, 0.02, fr, fr + D, G.floor);
  k.bx(u0, u1, h, h + 0.12, fr, fr + D, G.ceil);
  for (let v = fr + 1.1; v < fr + D - 0.4; v += 1.6) k.bx(u0 + 0.5, u1 - 0.5, h - 0.05, h, v - 0.07, v + 0.07, G.strip);
  k.bx(u0 - 0.15, u0, 0, h, fr, fr + D, G.wall); k.bx(u1, u1 + 0.15, 0, h, fr, fr + D, G.wall);
  k.bx(u0, u1, 0, h, fr + D, fr + D + 0.15, G.wall);
  // walk-in fridge wall at the back (glass doors, backlit drinks) with a brand-colour band above
  k.bx(u0 + 0.2, u1 - 0.2, 0, 0.12, fr + D - 0.75, fr + D, G.dark);
  k.pl(uc, 1.2, fr + D - 0.72, W2 - 0.5, 2.15, B.fridge);
  k.bx(u0, u1, 2.35, h, fr + D - 0.3, fr + D - 0.05, B.acc);
  // gondola aisles running in from the window (shelves on both long sides and the street end)
  const gv0 = fr + 1.9, gv1 = fr + D - 1.7, gL = gv1 - gv0;
  const counterU0 = dir > 0 ? u1 - 3.0 : u0, counterU1 = dir > 0 ? u1 : u0 + 3.0;
  let gi = 0;
  if (gL > 1.2) for (let u = u0 + 1.35; u < u1 - 0.9; u += 1.95) {
    if (u + 0.45 > counterU0 - 0.6 && u - 0.45 < counterU1 + 0.6) continue;
    const sm = B.shelves[gi++ % 3], vc = (gv0 + gv1) / 2;
    side(k, u + 0.45, 0.725, vc, gL, 1.45, sm, 1); side(k, u - 0.45, 0.725, vc, gL, 1.45, sm, -1);
    k.pl(u, 0.725, gv0, 0.9, 1.45, sm); top(k, u, 1.45, vc, 0.9, gL, G.gTop);
    k.bx(u - 0.47, u + 0.47, 0, 0.1, gv0 - 0.02, gv1 + 0.02, G.dark);
  }
  // magazine rack under the window (the classic konbini window line)
  const mu0 = dir > 0 ? u0 + 0.3 : door + 1.4, mu1 = dir > 0 ? door - 1.4 : u1 - 0.3;
  if (mu1 - mu0 > 1) {
    k.bx(mu0, mu1, 0, 0.95, fr + 0.3, fr + 0.75, G.wall);
    k.pl((mu0 + mu1) / 2, 0.55, fr + 0.75 + 0.01, mu1 - mu0, 0.7, G.mag, true);
    k.pl((mu0 + mu1) / 2, 0.55, fr + 0.29, mu1 - mu0, 0.7, G.mag);
  }
  // counter at the door end: registers, hot-snack case, coffee machine; cigarette wall behind
  const cu = dir > 0 ? u1 - 1.9 : u0 + 1.9, cv1 = Math.min(fr + 5.0, fr + D - 1.0);
  k.bx(cu - 0.45, cu + 0.45, 0, 1.0, fr + 1.6, cv1, B.counter);
  k.bx(cu - 0.5, cu + 0.5, 1.0, 1.05, fr + 1.55, cv1 + 0.05, G.top);
  for (const v of [fr + 2.6, fr + 4.0]) { if (v > cv1 - 0.3) continue; k.bx(cu - 0.2, cu + 0.2, 1.05, 1.32, v - 0.18, v + 0.18, G.dark); k.bx(cu - 0.17, cu + 0.13, 1.32, 1.52, v - 0.15, v + 0.15, G.screen); }
  k.bx(cu - 0.32, cu + 0.32, 1.05, 1.6, fr + 1.65, fr + 2.25, G.hot);
  side(k, dir > 0 ? u1 - 0.02 : u0 + 0.02, 1.85, fr + 3.2, Math.min(3.0, D - 2), 1.6, G.cig, -dir);
  // glass front: fixed panes, mullions, transom, automatic doors
  k.bx(u0, u1, 0, h + 0.1, fr - 0.03, fr, G.glass);
  const nm = Math.max(2, Math.round(W2 / 1.8));
  for (let i = 0; i <= nm; i++) { const u = u0 + W2 * i / nm; if (Math.abs(u - door) < 0.95) continue; k.bx(u - 0.04, u + 0.04, 0, h + 0.1, fr - 0.08, fr + 0.03, G.steel); }
  k.bx(u0, u1, 2.55, 2.63, fr - 0.08, fr + 0.03, G.steel);
  k.bx(u0, u1, 0, 0.12, fr - 0.1, fr + 0.03, G.dark);
  for (const s of [-0.95, 0.95]) k.bx(door + s - 0.05, door + s + 0.05, 0, 2.6, fr - 0.1, fr + 0.04, G.steel);
  k.bx(door - 0.02, door + 0.02, 0.05, 2.5, fr - 0.06, fr - 0.02, G.steel);
  k.bx(door - 0.95, door + 0.95, 0, 0.03, fr - 1.4, fr - 0.1, G.matM);
  // posters high on the glass + a brand-colour strip
  for (let i = 0; i < Math.floor(W2 / 2.6); i++) {
    const u = u0 + 1.0 + i * 2.6; if (Math.abs(u - door) < 1.6) continue;
    k.pl(u, 2.15, fr + 0.02, 0.9, 0.62, G.posters[(i + Math.round(u0 * 7)) % 6 < 0 ? 0 : (i + Math.abs(Math.round(u0 * 7))) % 6]);
  }
  k.bx(u0, u1, 2.72, 2.8, fr + 0.01, fr + 0.05, B.acc2);
  // fascia sign box (lit), coping, projecting sign at the far end
  const FY0 = h + 0.15, FY1 = h + 1.1;
  k.bx(u0 - 0.1, u1 + 0.1, FY0, FY1, fr - 0.38, fr, B.side);
  { const g = new THREE.PlaneGeometry(W2 + 0.2, FY1 - FY0 - 0.06); const uv = g.attributes.uv; const reps = Math.max(1, Math.round((W2 + 0.2) / 6.2)); for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * reps); k.add(g, B.sign, new THREE.Matrix4().makeTranslation(uc, (FY0 + FY1) / 2, -(fr - 0.385))); }
  k.bx(u0 - 0.12, u1 + 0.12, FY1, FY1 + 0.06, fr - 0.42, fr, G.dark);
  const pu = dir > 0 ? u0 + 0.15 : u1 - 0.15, pv = fr - 0.95, py = FY1 + 0.55;
  side(k, pu + 0.11, py, pv, 0.85, 0.85, B.box, 1); side(k, pu - 0.11, py, pv, 0.85, 0.85, B.box, -1);
  k.bx(pu - 0.1, pu + 0.1, py - 0.43, py + 0.43, pv - 0.43, pv + 0.43, B.side);
  k.bx(pu - 0.03, pu + 0.03, FY1 + 0.95, FY1 + 1.0, fr - 1.4, fr - 0.4, G.dark);
  // recycling bins beside the doors (cans / bottles / PET / burnable)
  const bu = Math.max(u0 + 0.8, Math.min(u1 - 0.8, door - dir * 1.9));
  k.bx(bu - 0.75, bu + 0.75, 0, 1.0, fr - 0.55, fr - 0.1, G.binBody);
  for (let i = 0; i < 4; i++) { const u = bu - 0.56 + i * 0.375; k.pl(u, 0.78, fr - 0.56, 0.24, 0.13, G.bins[i]); k.pl(u, 0.55, fr - 0.56, 0.3, 0.16, G.dark); }
  // pavement light spill (night)
  const py0 = pave ? pave(uc, fr - 2.4) : 0.05;
  { const g = new THREE.PlaneGeometry(W2 + 3, 5.5); g.rotateX(-Math.PI / 2); k.add(g, G.pool, new THREE.Matrix4().makeTranslation(uc, py0 + 0.04, -(fr - 2.6))); }
}

// ----------------------------------------------------------------- every other Lawson / FamilyMart / 7-Eleven (OSM shop=convenience)
// Each shop takes the ground floor of the PLATEAU building it is in: the street-facing wall nearest the
// shop point gets the frontage, the shop volume goes in behind it (the building shader cuts the wall there).
const SHOPS = [[11.9,507.6,"FM"],[685.1,686.8,"FM"],[813.0,290.0,"NL"],[505.7,297.2,"LAW"],[931.5,924.7,"FM"],[966.3,363.2,"FM"],[759.4,896.4,"SE"],[944.8,951.4,"SE"],[738.9,486.1,"SE"],[984.2,704.2,"LAW"],[135.7,714.4,"NL"],[904.3,891.6,"LAW"],[972.3,862.3,"FM"],[76.1,595.1,"SE"],[858.1,471.5,"LAW"],[951.7,160.3,"SE"],[573.4,276.0,"FM"],[0.5,-562.0,"SE"],[490.5,-166.3,"FM"],[655.2,-161.7,"FM"],[750.4,-163.2,"SE"],[815.1,-174.4,"FM"],[872.9,-100.4,"FM"],[626.7,-369.1,"FM"],[671.6,-370.0,"LAW"],[837.3,-2.1,"LAW"],[851.4,-265.9,"FM"],[777.8,-507.8,"SE"],[724.5,-872.2,"FM"],[803.2,-695.7,"LAW"],[46.6,-936.6,"SE"],[637.1,-63.2,"SE"],[849.7,-579.8,"SE"],[615.0,-819.0,"SE"],[963.7,-877.4,"LAW"],[623.7,-627.1,"FM"],[881.2,-453.8,"FM"],[872.5,-852.7,"SE"],[420.4,-653.8,"LAW"],[796.9,-41.8,"NL"],[760.9,-666.7,"SE"],[666.5,-454.3,"LAW"],[946.2,-192.3,"FM"],[233.8,-908.7,"LAW"],[922.3,-62.6,"FM"],[741.9,-203.1,"FM"],[-435.1,-401.7,"FM"],[-7.9,-610.0,"SE"],[-529.4,-421.4,"SE"],[-988.7,-208.0,"FM"],[-329.0,-436.1,"LAW"],[-65.7,-881.6,"FM"],[-667.2,-252.8,"NL"],[-560.3,-156.8,"LAW"],[-821.4,-212.4,"FM"],[-833.5,-253.5,"LAW"],[-867.5,-333.6,"FM"],[-939.0,-330.2,"SE"],[-805.6,-948.8,"LAW"],[-788.3,-413.0,"SE"],[-863.5,-601.4,"SE"],[-186.1,-491.9,"SE"],[-990.0,-979.8,"NL"],[-779.6,342.6,"LAW"],[-595.3,953.4,"FM"],[-248.8,140.9,"SE"],[-8.9,482.8,"SE"],[-506.6,520.9,"FM"],[-953.9,409.0,"FM"],[-718.2,541.0,"FM"],[-156.6,840.1,"SE"],[-102.3,355.3,"SE"],[-58.9,553.2,"FM"],[-320.0,513.8,"FM"],[-666.4,772.9,"SE"],[-865.2,688.0,"SE"],[-111.2,645.9,"SE"],[-207.5,724.9,"NL"],[-89.3,678.8,"LAW"],[-12.7,749.5,"FM"],[-118.2,902.5,"LAW"]];
export const CUTS = [];          // [cx, cn, cosA, sinA, hu, hv, yMax, yMin] wall cut-outs for the building shader
const inPoly = (x, n, p) => { let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) { const [xi, ni] = p[i], [xj, nj] = p[j]; if ((ni > n) !== (nj > n) && x < (xj - xi) * (n - ni) / (nj - ni) + xi) c = !c; } return c; };
const segDist = (x, n, a, b) => { const dx = b[0] - a[0], dn = b[1] - a[1], L2 = dx * dx + dn * dn || 1; const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (n - a[1]) * dn) / L2)); return [Math.hypot(x - a[0] - dx * t, n - a[1] - dn * t), t]; };
function rayPoly(x, n, dx, dn, p) {   // distance from (x,n) along (dx,dn) to the polygon boundary (skipping the start edge)
  let best = Infinity;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const [ax, an] = p[j], [bx, bn] = p[i], ex = bx - ax, en = bn - an, den = dx * en - dn * ex;
    if (Math.abs(den) < 1e-9) continue;
    const t = ((ax - x) * en - (an - n) * ex) / den, s = ((ax - x) * dn - (an - n) * dx) / den;
    if (t > 0.3 && s >= 0 && s <= 1) best = Math.min(best, t);
  }
  return best;
}
export function buildStores(data, skip) {
  const grp = new THREE.Group(), kit = new Kit(), night = [];
  grp.userData.night = night;
  const polys = data.plateau.map((e, i) => {
    if (skip(i, e[4])) return null;
    const f = e[6]; if (!f || f.length < 6) return null;
    const p = []; for (let j = 0; j < f.length; j += 2) p.push([f[j] / 10, f[j + 1] / 10]);
    let A = 0; for (let j = 0, q = p.length - 1; j < p.length; q = j++) A += p[q][0] * p[j][1] - p[j][0] * p[q][1];
    if (A < 0) p.reverse();                       // counter-clockwise: outward normal = right of the edge direction
    let x0 = Infinity, x1 = -Infinity, n0 = Infinity, n1 = -Infinity; for (const [x, n] of p) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); n0 = Math.min(n0, n); n1 = Math.max(n1, n); }
    return { p, bb: [x0, x1, n0, n1], h: e[3] };
  });
  const used = new Set();
  for (const [sx, sn, brand] of SHOPS) {
    // building that holds the shop (or the nearest one within 12 m)
    let bi = -1, bd = 12;
    polys.forEach((P, i) => {
      if (!P || sx < P.bb[0] - 12 || sx > P.bb[1] + 12 || sn < P.bb[2] - 12 || sn > P.bb[3] + 12) return;
      if (inPoly(sx, sn, P.p)) { bi = i; bd = -1; return; }
      if (bd < 0) return;
      for (let j = 0, q = P.p.length - 1; j < P.p.length; q = j++) { const [d] = segDist(sx, sn, P.p[q], P.p[j]); if (d < bd) { bd = d; bi = i; } }
    });
    if (bi < 0 || used.has(bi) || polys[bi].h < 3.6) continue;
    const P = polys[bi];
    // street-facing edge nearest the shop point
    let best = null;
    for (let j = 0, q = P.p.length - 1; j < P.p.length; q = j++) {
      const a = P.p[q], b = P.p[j], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (L < 5.5) continue;
      const tx = (b[0] - a[0]) / L, tn = (b[1] - a[1]) / L, ox = tn, on = -tx;       // outward = right of a->b (ccw polygon)
      const [d, t] = segDist(sx, sn, a, b);
      let street = 0;
      for (const f of [0.3, 0.5, 0.7]) { const mx = a[0] + (b[0] - a[0]) * f, mn = a[1] + (b[1] - a[1]) * f; if (data.onRoad(mx + ox * 4.5, mn + on * 4.5, 1.5, 12)) street++; }
      const score = d + (street ? 0 : 30) - street * 1.5 - Math.min(L, 14) * 0.15;
      if (!best || score < best.score) best = { score, a, b, L, tx, tn, ox, on, t, street };
    }
    if (!best || !best.street) continue;
    used.add(bi);
    const { a, L, tx, tn, ox, on } = best;
    const SL = Math.min(L - 0.8, 13.5);
    const s0 = Math.max(0.4 + SL / 2, Math.min(L - 0.4 - SL / 2, best.t * L));
    const cx = a[0] + tx * s0, cn = a[1] + tn * s0;
    const depth = rayPoly(cx - ox * 0.2, cn - on * 0.2, -ox, -on, P.p);
    const D = Math.max(3.2, Math.min(7.5, depth - 0.6));
    // local frame: u along the wall, -v = outward
    let ux = tx, un = tn;
    if ((-un) * (-ox) + ux * (-on) < 0) { ux = -ux; un = -un; }   // v axis = rot90(u) must point inwards
    const ang = Math.atan2(un, ux), c = Math.cos(ang), s = Math.sin(ang);
    let g0 = Infinity; for (const f of [-0.5, 0, 0.5]) for (const o of [0, -2]) g0 = Math.min(g0, W.height(cx + ux * SL * f + ox * -o, cn + un * SL * f + on * -o));
    g0 -= 0.05;
    const M = new THREE.Matrix4().makeTranslation(cx, g0, -cn).multiply(new THREE.Matrix4().makeRotationY(ang));
    const k = new XKit(kit, M);
    const h = 3.25;
    const pave = (u, v) => W.height(cx + u * c - v * s, cn + u * s + v * c) - g0;
    const door = (best.t < 0.5 ? -1 : 1) * (SL / 2 - 1.6);
    konbini(grp, k, { u0: -SL / 2, u1: SL / 2, fr: 0.12, D, h, brand, door, pave }, night);
    CUTS.push([cx, cn, c, s, SL / 2 + 0.05, 0.7, g0 + h + 0.2, g0 - 1.0, brand]);
  }
  kit.into(grp);
  return grp;
}

// ----------------------------------------------------------------- ファミリーマート corner building
function familyMart(night) {
  const X = 622.78, N = 78.9, ANG = -9.5;
  const g0 = groundAt(X, N, ANG, 9.3, 7.2) - 0.25;
  const grp = placed(X, N, ANG, g0), k = new Kit();
  const F1 = 4.5, FH = 3.1, NF = 7, TOP = F1 + NF * FH;
  const tile = std('#b8a68c', { roughness: 0.85 }), tileD = std('#8f8170', { roughness: 0.85 });
  const frameM = std('#d9d6cf', { roughness: 0.5, metalness: 0.2 });
  const winM = skyGlass(std('#2e3a44', { roughness: 0.3, metalness: 0.1, emissive: '#ffdcae', emissiveIntensity: 0 }), 0.8);
  const winL = skyGlass(std('#2e3a44', { roughness: 0.3, metalness: 0.1, emissive: '#ffe7c4', emissiveIntensity: 0 }), 0.8);
  const wallG = std('#6d6f71', { roughness: 0.7 });
  const RC = 4.3, CU = 5.1, CV = -3.0;                  // rounded SE corner: centre (CU, CV), radius RC
  const VF = -7.3;
  // upper body: front block + rear wing, rounded corner as a quarter cylinder
  k.bx(-9.2, CU, F1, TOP, VF, 2.2, tile);
  k.bx(CU, 9.4, F1, TOP, CV, 2.2, tile);
  k.bx(-4.1, 9.4, F1, TOP, 2.2, 7.3, tile);
  const cyl = (r, y0, y1, mat) => { const g = new THREE.CylinderGeometry(r, r, y1 - y0, 14, 1, false, 0, Math.PI / 2); k.add(g, mat, new THREE.Matrix4().makeTranslation(CU, (y0 + y1) / 2, -CV)); };
  cyl(RC, F1, TOP, tile);
  // windows: punched on the long faces, ribbon glazing wrapping the corner
  let r = rng(5);
  for (let f = 0; f < NF; f++) {
    const y = F1 + f * FH;
    k.bx(-9.3, CU, y - 0.06, y + 0.06, VF - 0.08, VF + 0.1, tileD);                     // floor line
    for (let u = -8.2; u < CU - 1.0; u += 2.55) {
      const lit = r() < 0.55 ? winL : winM;
      k.bx(u, u + 1.7, y + 0.85, y + 2.45, VF - 0.12, VF + 0.06, frameM);
      k.bx(u + 0.07, u + 1.63, y + 0.92, y + 2.38, VF - 0.14, VF + 0.06, lit);
      k.bx(u + 0.82, u + 0.88, y + 0.92, y + 2.38, VF - 0.17, VF - 0.12, frameM);
      k.bx(u - 0.05, u + 1.75, y + 0.78, y + 0.86, VF - 0.25, VF, frameM);              // sill
      if (r() < 0.35) k.bx(u + 0.25, u + 1.05, y + 0.1, y + 0.62, VF - 0.45, VF - 0.05, std('#dedcd6'));   // AC unit on a ledge
    }
    for (let v = -5.5; v < 6.5; v += 2.55) { const lit = r() < 0.5 ? winL : winM; k.bx(9.38, 9.55, y + 0.92, y + 2.38, v, v + 1.6, lit); k.bx(9.4, 9.5, y + 0.85, y + 2.45, v - 0.07, v + 1.67, frameM); }
    for (let u = -8.2; u < -4.6; u += 2.55) { k.bx(u, u + 1.6, y + 0.92, y + 2.38, 2.1, 2.28, r() < 0.5 ? winL : winM); }
    cyl(RC + 0.06, y + 0.95, y + 2.35, r() < 0.5 ? winL : winM);
    cyl(RC + 0.1, y - 0.06, y + 0.06, tileD);
  }
  k.bx(-9.35, CU, TOP, TOP + 1.1, VF - 0.1, 2.3, tileD); k.bx(CU, 9.5, TOP, TOP + 1.1, CV, 7.4, tileD); k.bx(-4.2, CU, TOP, TOP + 1.1, 2.2, 7.4, tileD);
  cyl(RC + 0.1, TOP, TOP + 1.1, tileD);
  k.bx(-3, 3, TOP, TOP + 3.2, 0, 5, std('#c9c4ba'));                                   // stair / lift house
  // ground floor: FamilyMart along the street, glazed corner, plain service bays at the back
  const pave = (u, v) => { const c = Math.cos(ANG * D2R), s = Math.sin(ANG * D2R); return W.height(X + u * c - v * s, N + u * s + v * c) - g0; };
  konbini(grp, k, { u0: -8.9, u1: CU - 0.1, fr: VF + 0.35, D: 7.0, h: 3.2, brand: 'FM', door: CU - 1.6, pave }, night);
  const shopG = std('#eef3ff', { emissive: '#eef4ff', emissiveIntensity: 0.5 });
  { const g = new THREE.CylinderGeometry(RC - 0.4, RC - 0.4, 3.2, 12, 1, false, 0, Math.PI / 2); k.add(g, shopG, new THREE.Matrix4().makeTranslation(CU, 1.6, -CV)); }
  k.bx(CU - 0.1, 9.4, 0, 3.2, CV, CV + 0.4, shopG);
  { const g = new THREE.CylinderGeometry(RC, RC, 3.3, 14, 1, true, 0, Math.PI / 2); k.add(g, new THREE.MeshStandardMaterial({ color: '#cfe0e6', roughness: 0.05, transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide }), new THREE.Matrix4().makeTranslation(CU, 1.65, -CV)); }
  { const g = new THREE.CylinderGeometry(RC + 0.05, RC + 0.05, 0.95, 14, 1, true, 0, Math.PI / 2); const t = canvasTex(1024, 128, BRANDS.FM.sign); const m = std('#ffffff', { map: t, emissiveMap: t, emissive: '#ffffff', emissiveIntensity: 0.35, side: THREE.DoubleSide }); k.add(g, m, new THREE.Matrix4().makeTranslation(CU, 3.35 + 0.475, -CV)); night.push([m, 0.3, 0.35]); }
  k.bx(-9.2, 9.4, 3.2, F1, VF + 7.35, 2.2, wallG);
  k.bx(-9.2, CU, 4.3, F1, VF, VF + 0.35, tileD);
  k.bx(CU, 9.4, 0, F1, CV + 0.4, 7.3, wallG); k.bx(-4.1, CU, 0, F1, 2.2, 7.3, wallG); k.bx(-9.2, -4.1, 0, F1, VF + 7.35, 2.2, wallG);
  k.bx(-9.2, -8.9, 0, F1, VF, VF + 7.35, wallG);
  night.push([winL, 0.7, 0], [winM, 0.06, 0], [shopG, 0.5, 0.5]);
  return k.into(grp);
}

// ----------------------------------------------------------------- PMO 浜松町 II
const pmoTex = () => canvasTex(1024, 128, (x, w, h) => {
  x.fillStyle = '#1c1d1f'; x.fillRect(0, 0, w, h);
  x.fillStyle = '#f2f2f0'; x.font = `bold ${Math.round(h * 0.62)}px "Helvetica Neue", Arial, sans-serif`; x.textBaseline = 'middle';
  x.fillText('pmo', 40, h * 0.5);
  x.font = `${Math.round(h * 0.16)}px "Helvetica Neue", Arial, sans-serif`; x.fillText('PREMIUM MIDSIZE OFFICE', 260, h * 0.62);
});
const monoTex = () => canvasTex(256, 512, (x, w, h) => {
  x.fillStyle = '#3c3f43'; x.fillRect(0, 0, w, h);
  x.fillStyle = '#e9e9e7'; x.font = `bold 64px "Helvetica Neue", Arial, sans-serif`; x.textAlign = 'center'; x.fillText('PMO', w / 2, 150);
  x.font = '20px Arial, sans-serif'; x.fillText('浜松町 II', w / 2, 200);
  x.fillStyle = '#5a5e63'; x.fillRect(30, 260, w - 60, 2);
  x.fillStyle = '#c9c9c6'; for (let i = 0; i < 9; i++) x.fillRect(40, 285 + i * 22, 60 + (i * 37) % 110, 8);
});
function pmo(night) {
  const X = 650.05, N = -203.56, ANG = -4.4, HU = 6.6, HV = 18.8;
  const g0 = groundAt(X, N, ANG, HU, HV) - 0.25;
  const grp = placed(X, N, ANG, g0), k = new Kit();
  const F1 = 5.8, FH = 4.2, NF = 8, TOP = F1 + NF * FH;               // 9 floors
  const dark = std('#232528', { roughness: 0.45, metalness: 0.35 });
  const panel = std('#4a4d51', { roughness: 0.6, metalness: 0.2 });
  const glassOff = skyGlass(std('#26323c', { roughness: 0.3, metalness: 0.1, emissive: '#ffefd6', emissiveIntensity: 0 }));
  const glassOn = skyGlass(std('#2a3540', { roughness: 0.3, metalness: 0.1, emissive: '#fff1dc', emissiveIntensity: 0 }));
  const slat = std('#1b1b1c', { roughness: 0.5, metalness: 0.3 });
  const lobby = std('#d9d4ca', { roughness: 0.6, emissive: '#ffe2bd', emissiveIntensity: 0.25 });
  const ceilL = std('#ece7dd', { emissive: '#ffe9c8', emissiveIntensity: 0.45 });
  const dl = std('#fff4dd', { emissive: '#fff0d0', emissiveIntensity: 0.8 });
  const glassT = new THREE.MeshStandardMaterial({ color: '#c3d3da', roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.18, depthWrite: false });
  // core volume
  k.bx(-HU + 0.35, HU - 0.35, F1 - 0.2, TOP, -HV + 0.35, HV - 0.6, panel);
  // ---- north face to 大門通り: curtain wall in a heavy dark frame (deep jambs + head), floor fins
  const VN = HV;
  k.bx(-HU, -HU + 0.75, F1 - 0.4, TOP + 1.8, VN - 1.0, VN + 0.2, dark);                // west jamb
  k.bx(HU - 0.75, HU, F1 - 0.4, TOP + 1.8, VN - 1.0, VN + 0.2, dark);                  // east jamb
  k.bx(-HU, HU, TOP, TOP + 1.8, VN - 1.0, VN + 0.2, dark);                             // head / parapet
  k.bx(-HU, HU, F1 - 0.6, F1, VN - 1.0, VN + 0.2, dark);                               // sill over the ground floor
  const r = rng(21);
  for (let f = 0; f < NF; f++) {
    const y = F1 + f * FH, gm = r() < 0.6 ? glassOn : glassOff;
    k.bx(-HU + 0.75, HU - 0.75, y + 0.55, y + FH - 0.1, VN - 0.45, VN - 0.35, gm);
    k.bx(-HU + 0.75, HU - 0.75, y, y + 0.55, VN - 0.42, VN - 0.3, dark);              // spandrel
    k.bx(-HU + 0.75, HU - 0.75, y + FH - 0.12, y + FH, VN - 0.42, VN + 0.05, dark);     // floor fin
    for (let i = 0; i <= 7; i++) { const u = -HU + 0.75 + (2 * HU - 1.5) * i / 7; k.bx(u - 0.05, u + 0.05, y + 0.55, y + FH - 0.1, VN - 0.42, VN - 0.15, dark); }
    k.bx(-HU + 0.75, HU - 0.75, y + 2.75, y + 2.82, VN - 0.42, VN - 0.25, dark);      // transom
  }
  // ---- side and rear faces: dark panels with a glazed return near the front, strip windows behind
  for (const s of [-1, 1]) {
    const uf = s * HU;
    for (let f = 0; f < NF; f++) {
      const y = F1 + f * FH, gm = r() < 0.55 ? glassOn : glassOff;
      k.bx(Math.min(uf, uf - s * 0.4), Math.max(uf, uf - s * 0.4), y + 0.55, y + FH - 0.1, HV - 9.0, HV - 1.0, gm);   // glazed return
      for (let v = HV - 9.0; v <= HV - 0.95; v += 2.0) k.bx(Math.min(uf + s * 0.05, uf - s * 0.4), Math.max(uf + s * 0.05, uf - s * 0.4), y + 0.55, y + FH - 0.1, v - 0.05, v + 0.05, dark);
      for (let v = -HV + 2.0; v < HV - 11; v += 3.4) k.bx(Math.min(uf + s * 0.02, uf - s * 0.4), Math.max(uf + s * 0.02, uf - s * 0.4), y + 1.2, y + 2.9, v, v + 2.2, r() < 0.5 ? glassOn : glassOff);
      k.bx(Math.min(uf + s * 0.08, uf - s * 0.4), Math.max(uf + s * 0.08, uf - s * 0.4), y - 0.08, y + 0.08, -HV + 0.3, HV - 1.0, dark);
    }
    k.bx(Math.min(uf, uf - s * 0.45), Math.max(uf, uf - s * 0.45), F1 - 0.2, TOP + 1.6, -HV + 0.3, HV - 1.0, panel);
  }
  for (let f = 0; f < NF; f++) { const y = F1 + f * FH; for (let u = -HU + 1.0; u < HU - 2; u += 2.8) k.bx(u, u + 2.0, y + 1.2, y + 2.9, -HV + 0.25, -HV + 0.4, r() < 0.5 ? glassOn : glassOff); }
  k.bx(-HU + 0.3, HU - 0.3, F1 - 0.2, TOP + 1.6, -HV + 0.3, -HV + 0.4, panel);
  k.bx(-HU + 0.3, HU - 0.3, TOP + 1.4, TOP + 1.6, -HV + 0.3, HV - 1.0, dark);           // roof slab edge
  // rooftop plant screen (horizontal louvres) + lift overrun
  k.bx(-4.2, 4.2, TOP + 1.6, TOP + 5.0, -10, 6, panel);
  for (let y = TOP + 1.9; y < TOP + 5; y += 0.35) for (const v of [-10.05, 6.05]) k.bx(-4.25, 4.25, y, y + 0.08, v - 0.06, v + 0.06, dark);
  k.bx(-6.0, -2.5, TOP + 1.6, TOP + 4.4, 8, 12.5, panel);
  // ---- ground floor: recessed 1.4 m behind black vertical slats, glass entrance into a warm lobby
  const VR = VN - 1.4;
  k.bx(-HU + 0.4, HU - 0.4, -0.5, F1, -HV + 0.4, VR - 6.5, dark);                       // service core behind the lobby
  k.bx(-HU, HU, -0.5, F1 - 0.6, -HV, -HV + 0.4, dark);
  for (const s of [-1, 1]) k.bx(Math.min(s * HU, s * (HU - 0.4)), Math.max(s * HU, s * (HU - 0.4)), -0.5, F1 - 0.6, -HV, VN - 1.0, dark);
  const EU0 = 0.6, EU1 = 4.6;                                                           // entrance bay (east half)
  // lobby box
  k.bx(-HU + 0.4, HU - 0.4, -0.3, 0.02, VR - 6.5, VR, std('#bdb8ae', { roughness: 0.3 }));
  k.bx(-HU + 0.4, HU - 0.4, F1 - 0.9, F1 - 0.6, VR - 6.5, VR, ceilL);
  k.bx(-HU + 0.4, HU - 0.4, 0, F1 - 0.9, VR - 6.6, VR - 6.5, lobby);
  k.bx(-HU + 0.4, -HU + 0.6, 0, F1 - 0.9, VR - 6.5, VR, lobby);
  k.bx(-1.2, 1.2, 0, 1.05, VR - 4.6, VR - 3.8, std('#6b5a48', { roughness: 0.5 }));   // reception desk
  for (let u = -HU + 1.2; u < HU - 1; u += 1.5) for (const v of [VR - 1.0, VR - 3.0, VR - 5.0]) k.add(new THREE.CircleGeometry(0.08, 10).rotateX(Math.PI / 2), dl, new THREE.Matrix4().makeTranslation(u, F1 - 0.905, -v));
  // glass line of the lobby
  k.bx(-HU + 0.4, HU - 0.4, 0, F1 - 0.6, VR - 0.03, VR, glassT);
  for (let u = -HU + 0.4; u <= HU - 0.3; u += 1.5) k.bx(u - 0.03, u + 0.03, 0, F1 - 0.6, VR - 0.06, VR + 0.02, dark);
  k.bx(EU0 + 0.7, EU1 - 0.7, 0, 0.03, VR - 0.05, VR + 1.3, std('#2f3032', { roughness: 0.9 }));
  // recess soffit with downlights
  k.bx(-HU + 0.4, HU - 0.4, F1 - 0.75, F1 - 0.6, VR, VN - 0.95, std('#2b2c2e', { roughness: 0.6 }));
  for (let u = -HU + 1.2; u < HU - 1; u += 1.6) k.add(new THREE.CircleGeometry(0.07, 10).rotateX(Math.PI / 2), dl, new THREE.Matrix4().makeTranslation(u, F1 - 0.755, -(VR + 0.7)));
  // black vertical slats across the west part of the frontage (the photo's dark screen)
  for (let u = -HU + 0.55; u < EU0 - 0.1; u += 0.17) k.bx(u - 0.03, u + 0.03, 0.15, F1 - 1.35, VN - 0.95, VN - 0.7, slat);
  k.bx(-HU + 0.4, EU0, 0.0, 0.15, VN - 1.0, VN - 0.65, dark);
  // "pmo" fascia over the recess
  const pT = pmoTex(); const pM = std('#ffffff', { map: pT, emissiveMap: pT, emissive: '#ffffff', emissiveIntensity: 0.08, roughness: 0.5 });
  k.bx(-HU + 0.4, HU - 0.4, F1 - 1.35, F1 - 0.6, VN - 1.0, VN - 0.9, dark);
  k.pl(-HU + 0.4 + 3.2, F1 - 0.98, VN - 0.89, 6.0, 0.6, pM, true);
  // monolith sign at the pavement edge
  const mT = monoTex(); const mM = std('#ffffff', { map: mT, emissiveMap: mT, emissive: '#ffffff', emissiveIntensity: 0.05, roughness: 0.6 });
  const yM = W.height(X + (5.2) * Math.cos(ANG * D2R) - (VN + 0.9) * Math.sin(ANG * D2R), N + 5.2 * Math.sin(ANG * D2R) + (VN + 0.9) * Math.cos(ANG * D2R)) - g0;
  { const m = new THREE.Mesh(new THREE.BoxGeometry(1.2, 2.3, 0.3), [panel, panel, panel, panel, panel, mM]); m.position.set(5.2, yM + 1.15, -(VN + 0.9)); m.castShadow = true; grp.add(m); }
  night.push([glassOn, 0.85, 0], [glassOff, 0.08, 0], [lobby, 0.5, 0.25], [ceilL, 0.8, 0.45], [dl, 2.5, 0.8], [pM, 0.6, 0.08], [mM, 0.5, 0.05]);
  return k.into(grp);
}

export function shop(grp, o, night) { const k = new Kit(); konbini(grp, k, o, night); k.into(grp); }
export function buildKonbiniArea(night) {
  const g = new THREE.Group();
  g.add(familyMart(night), pmo(night));
  return g;
}
export const KONBINI_SKIP = new Set([4264, 5422]);
export function konbiniBlocks(x, n) {
  if (Math.hypot(x - 622.8, n - 78.9) < 12.5) return true;
  if (x > 641 && x < 659 && n > -223 && n < -183) return true;
  return false;
}
