import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import * as W from './world.js';
import { shop, buildKonbiniArea, KONBINI_SKIP, konbiniBlocks } from './konbini.js';

// Hand-built landmarks, abstracted from photos / aerials (key structure only):
//  - 増上寺 大殿: stone podium + broad east stair, vermilion column grid on white walls, bracket band,
//    one huge dark irimoya roof with gold ridge ends.
//  - 三解脱門: 2-storey gate, 5x3 bays, lower skirt roof, balcony, upper irimoya roof.
//  - 増上寺 大門: vermilion gate straddling 大門通り, 4 main posts + side wickets.
//  - 麻布台ヒルズ 森JPタワー: rounded-square plan swelling then tapering, white vertical fins that run
//    past the roof into a crown (higher at the corners), lobby canopy, louvred plant floor.
//  - 愛宕神社: 出世の石段 (steep stone stair), red torii at its foot, 丹塗りの門 at the top, 拝殿+本殿.
// Footprints / positions from OSM + PLATEAU; those source buildings are skipped in buildPlateau.

const D2R = Math.PI / 180;
export const SKIP_NAMES = new Set(['大殿', '三解脱門', '増上寺大門', '麻布台ヒルズ森JPタワー']);
export const SKIP_IDX = new Set([3481, 5736, 4344, ...KONBINI_SKIP]);   // PLATEAU unnamed: 愛宕神社 社殿, 京王プレッソイン浜松町, 芝大神宮

// ----------------------------------------------------------------- geometry kit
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
  // local frame: x = u (east-ish), z = -v
  bx(u0, u1, y0, y1, v0, v1, mat) {
    const g = new THREE.BoxGeometry(u1 - u0, y1 - y0, v1 - v0);
    this.add(g, mat, new THREE.Matrix4().makeTranslation((u0 + u1) / 2, (y0 + y1) / 2, -(v0 + v1) / 2));
  }
  boxM(w, h, d, mtx, mat) { this.add(new THREE.BoxGeometry(w, h, d), mat, mtx); }
  col(r, u, y0, y1, v, mat, seg = 10) {
    this.add(new THREE.CylinderGeometry(r, r * 1.04, y1 - y0, seg, 1), mat, new THREE.Matrix4().makeTranslation(u, (y0 + y1) / 2, -v));
  }
  into(grp, cast = true) {
    for (const [mat, gs] of this.m) {
      const mesh = new THREE.Mesh(mergeGeometries(gs), mat);
      mesh.castShadow = cast; mesh.receiveShadow = true;
      grp.add(mesh);
    }
    return grp;
  }
}

// triangle soup with outward orientation and degenerate-triangle rejection (no zero normals)
class Soup {
  constructor() { this.p = []; }
  // ref = [x,_,z]: face away from that vertical axis (horizontal faces: by `up`); ref = 'up': ny sign = up
  tri(a, b, c, ref, up = 1) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const nl = Math.hypot(nx, ny, nz);
    if (nl < 1e-5) return;
    let s = 1;
    if (Array.isArray(ref)) {
      const gx = (a[0] + b[0] + c[0]) / 3 - ref[0], gz = (a[2] + b[2] + c[2]) / 3 - ref[2];
      const h = (nx * gx + nz * gz) / (nl * (Math.hypot(gx, gz) + 1e-6));
      s = Math.abs(h) > 0.02 ? h : ny * up;
    } else if (ref === 'up') s = ny * up;
    if (s < 0) { const t = b; b = c; c = t; }
    this.p.push(...a, ...b, ...c);
  }
  quad(a, b, c, d, ref, up) { this.tri(a, b, c, ref, up); this.tri(a, c, d, ref, up); }
  geo() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.computeVertexNormals();
    return g;
  }
  get empty() { return this.p.length === 0; }
}

// rectangles {a (half x), b (half z), y} lofted bottom->top; end faces (x = +-a) from level `gi` on go to `gable`
function loft(levels, body, gable, gi = 1e9, soffit = true) {
  const R = [0, 0, 0];
  const cr = (L) => [[-L.a, L.y, -L.b], [L.a, L.y, -L.b], [L.a, L.y, L.b], [-L.a, L.y, L.b]];
  for (let k = 0; k < levels.length - 1; k++) {
    const A = cr(levels[k]), B = cr(levels[k + 1]);
    for (let e = 0; e < 4; e++) {
      const f = (e + 1) % 4;
      const end = e === 1 || e === 3;
      (end && k >= gi && gable ? gable : body).quad(A[e], A[f], B[f], B[e], R, 1);
    }
  }
  if (soffit) { const A = cr(levels[0]); body.quad(A[0], A[1], A[2], A[3], 'up', -1); }
}

// Japanese irimoya (hip-and-gable) roof, ridge along local x. A,B: half sizes at the eave, H: rise.
// tg: fraction of the rise where the hip turns into the vertical gable (tg = 1 -> plain hip roof).
function irimoya(A, B, H, tg = 0.5, thick = 0.55) {
  const n = 8, gi = Math.round(tg * n) + 1;
  const L = [{ a: A, b: B, y: -thick }];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    L.push({ a: t < tg ? A - B * t : A - B * tg, b: Math.max(B * (1 - t), 0), y: H * Math.pow(t, 1.45) });
  }
  const body = new Soup(), gable = new Soup();
  loft(L, body, gable, gi);
  return { roof: body.geo(), gable: gable.empty ? null : gable.geo(), ridge: Math.max(0.5, A - B * Math.min(tg, 1)) };
}

// roof parts into a kit: mtx places the ridge-along-x roof
function addRoof(kit, R, mtx, M, ridgeK = 1) {
  kit.add(R.roof, M.roof, mtx);
  if (R.gable) kit.add(R.gable, M.gable, mtx);
  const H = R._H;
  kit.boxM(2 * R.ridge + 0.8, 0.9 * ridgeK, 0.9 * ridgeK, mtx.clone().multiply(new THREE.Matrix4().makeTranslation(0, H + 0.2, 0)), M.ridge);
}
function roof(kit, M, A, B, H, at, rotY = 0, tg = 0.5, ridgeK = 1) {
  const R = irimoya(A, B, H, tg); R._H = H;
  const mtx = new THREE.Matrix4().makeTranslation(at[0], at[1], at[2]).multiply(new THREE.Matrix4().makeRotationY(rotY));
  addRoof(kit, R, mtx, M, ridgeK);
  return R;
}

function placed(x, n, ang, g0) {
  const grp = new THREE.Group();
  grp.position.set(x, g0, -n);
  grp.rotation.y = ang * D2R;
  return grp;
}
function groundAt(x, n, ang, hu, hv) {
  const c = Math.cos(ang * D2R), s = Math.sin(ang * D2R);
  let g = Infinity;
  for (const [u, v] of [[0, 0], [-hu, -hv], [hu, -hv], [hu, hv], [-hu, hv]]) g = Math.min(g, W.height(x + u * c - v * s, n + u * s + v * c));
  return g;
}

function mats(season) {
  const snow = season === 3;
  const m = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.75, ...o });
  return {
    red: m('#b8432b', { roughness: 0.55 }),
    redDark: m('#7d2e1f', { roughness: 0.7 }),
    white: m('#efe9dd', { roughness: 0.85 }),
    stone: m('#cbc5b8', { roughness: 0.95 }),
    stoneD: m('#a8a294', { roughness: 0.95 }),
    bracket: m('#5f2c20', { roughness: 0.8 }),
    gold: m('#c9a24a', { roughness: 0.35, metalness: 0.7 }),
    door: m('#4a2419', { roughness: 0.6, emissive: '#ffc77a', emissiveIntensity: 0 }),
    black: m('#26282a', { roughness: 0.6 }),
    roof: m(snow ? '#e8ecee' : '#3b4145', { roughness: 0.6, metalness: 0.25 }),
    roofCu: m(snow ? '#e8ecee' : '#4a5753', { roughness: 0.6, metalness: 0.3 }),
    ridge: m(snow ? '#d9dee0' : '#2c3134', { roughness: 0.6, metalness: 0.2 }),
    gable: m('#ece4d2', { roughness: 0.8 }),
  };
}

// ----------------------------------------------------------------- 増上寺 大殿
function daiden(M, night) {
  const X = 258.8, N = -127.6, ANG = -6.5;
  const g0 = groundAt(X, N, ANG, 26, 24) - 0.3;
  const grp = placed(X, N, ANG, g0), k = new Kit();
  const PH = 4.5;
  // podium + lip
  k.bx(-26, 26, -1.5, PH, -24, 24, M.stone);
  k.bx(-26.5, 26.5, PH - 0.3, PH + 0.05, -24.5, 24.5, M.stoneD);
  // broad east stair
  for (let i = 0; i < 12; i++) k.bx(26, 35.5 - i * 0.8, -1.5, PH * (i + 1) / 12, -10, 10, M.stone);
  for (const s of [-1, 1]) k.bx(26, 35.5, -1.5, 1.0, s * 10, s * 11, M.stoneD);
  // veranda rail (open at the stair)
  const railY = PH + 1.0;
  const rail = (u0, u1, v0, v1) => { k.bx(u0, u1, railY, railY + 0.18, v0, v1, M.red); };
  rail(-25.6, 25.6, 23.4, 23.8); rail(-25.6, 25.6, -23.8, -23.4); rail(-25.8, -25.4, -23.6, 23.6);
  rail(25.4, 25.8, -23.6, -10.2); rail(25.4, 25.8, 10.2, 23.6);
  for (let u = -25.6; u <= 25.7; u += 2.56) { k.bx(u - 0.1, u + 0.1, PH, railY, 23.5, 23.7, M.red); k.bx(u - 0.1, u + 0.1, PH, railY, -23.7, -23.5, M.red); }
  for (let v = -23.6; v <= 23.7; v += 2.36) { k.bx(-25.7, -25.5, PH, railY, v - 0.1, v + 0.1, M.red); if (Math.abs(v) > 10) k.bx(25.5, 25.7, PH, railY, v - 0.1, v + 0.1, M.red); }
  // core: white walls between a vermilion column grid
  const U0 = -19, U1 = 17, V = 18, TOP = PH + 11;
  k.bx(U0 + 0.4, U1 - 0.4, PH, TOP, -V + 0.4, V - 0.4, M.white);
  for (let i = 0; i <= 9; i++) {
    const u = U0 + (U1 - U0) * i / 9, v = -V + 2 * V * i / 9;
    for (const s of [-1, 1]) { k.col(0.55, u, PH, TOP, s * V, M.red); if (i > 0 && i < 9) k.col(0.55, s < 0 ? U0 : U1, PH, TOP, v, M.red); }
  }
  // doors on the front five bays + side bays
  for (let i = 2; i < 7; i++) { const v0 = -V + 2 * V * i / 9, v1 = -V + 2 * V * (i + 1) / 9; k.bx(U1 - 0.5, U1 - 0.2, PH, PH + 6.5, v0 + 0.6, v1 - 0.6, M.door); k.bx(U1 - 0.55, U1 - 0.15, PH + 7.1, PH + 8.6, v0 + 0.6, v1 - 0.6, M.gold); }
  // nageshi beams
  for (const y of [PH + 6.9, TOP - 0.7]) {
    k.bx(U0 - 0.65, U1 + 0.65, y, y + 0.55, V + 0.3, V + 0.65, M.red); k.bx(U0 - 0.65, U1 + 0.65, y, y + 0.55, -V - 0.65, -V - 0.3, M.red);
    k.bx(U0 - 0.65, U0 - 0.3, y, y + 0.55, -V - 0.6, V + 0.6, M.red); k.bx(U1 + 0.3, U1 + 0.65, y, y + 0.55, -V - 0.6, V + 0.6, M.red);
  }
  // bracket band (kumimono) stepping out under the eaves
  k.bx(U0 - 0.8, U1 + 0.8, TOP, TOP + 0.9, -V - 0.8, V + 0.8, M.bracket);
  k.bx(U0 - 1.8, U1 + 1.8, TOP + 0.9, TOP + 1.7, -V - 1.8, V + 1.8, M.redDark);
  // roof: ridge runs N-S (parallel to the east front)
  const EY = TOP + 2.4, cu = (U0 + U1) / 2;
  const R = roof(k, M, V + 7, (U1 - U0) / 2 + 7, 17.5, [cu, EY, 0], Math.PI / 2, 0.5, 1.6);
  for (const s of [-1, 1]) k.bx(cu - 0.8, cu + 0.8, EY + 17.5, EY + 19.6, s * (R.ridge + 0.1) - 0.6, s * (R.ridge + 0.1) + 0.6, M.gold);
  night.push([M.door, 0.9]);
  return k.into(grp);
}

// ----------------------------------------------------------------- 三解脱門
function sangedatsumon(M) {
  const X = 413.3, N = -145.9, ANG = -6.6;
  const g0 = groundAt(X, N, ANG, 8.5, 14) - 0.2;
  const grp = placed(X, N, ANG, g0), k = new Kit();
  k.bx(-8.8, 8.8, -1.2, 0.7, -14.6, 14.6, M.stone);
  const US = [-6, -2, 2, 6], VS = [-12.5, -7.5, -2.5, 2.5, 7.5, 12.5];
  const L1 = 7.4;
  for (const u of US) for (const v of VS) k.col(0.5, u, 0.7, L1, v, M.red);
  // enclosed side bays, open central passages
  for (const s of [-1, 1]) k.bx(-5.7, 5.7, 0.7, L1 - 0.3, s > 0 ? 7.8 : -12.2, s > 0 ? 12.2 : -7.8, M.white);
  for (const u of [-6, 6]) k.bx(u - 0.35, u + 0.35, L1 - 0.9, L1, -12.9, 12.9, M.red);
  for (const v of VS) k.bx(-6.3, 6.3, L1 - 0.8, L1 - 0.1, v - 0.3, v + 0.3, M.red);
  for (const v of [-2.5, 2.5]) for (const s of [-1, 1]) k.bx(s * 6 - 0.3, s * 6 + 0.3, 5.6, 6.3, v - 2.2, v + 2.2, M.red);   // door head
  k.bx(-6.3, 6.3, 5.6, 6.3, -2.2, 2.2, M.red);
  k.bx(-7.0, 7.0, L1, L1 + 0.8, -13.4, 13.4, M.bracket);
  // lower skirt roof
  const sk = new Soup();
  loft([{ a: 10.9, b: 17.0, y: L1 + 0.6 }, { a: 10.9, b: 17.0, y: L1 + 1.0 }, { a: 9.4, b: 15.5, y: L1 + 1.9 }, { a: 7.6, b: 13.7, y: L1 + 2.7 }], sk, null);
  k.add(sk.geo(), M.roof, new THREE.Matrix4());
  const BY = L1 + 2.7;
  // balcony + rail
  k.bx(-8.1, 8.1, BY - 0.2, BY + 0.25, -14.2, 14.2, M.redDark);
  const RY = BY + 1.1;
  k.bx(-8.0, 8.0, RY, RY + 0.16, 13.9, 14.1, M.red); k.bx(-8.0, 8.0, RY, RY + 0.16, -14.1, -13.9, M.red);
  k.bx(7.9, 8.1, RY, RY + 0.16, -14, 14, M.red); k.bx(-8.1, -7.9, RY, RY + 0.16, -14, 14, M.red);
  for (let v = -14; v <= 14.01; v += 1.75) for (const u of [-8, 8]) k.bx(u - 0.08, u + 0.08, BY, RY, v - 0.08, v + 0.08, M.red);
  for (let u = -8; u <= 8.01; u += 1.6) for (const v of [-14, 14]) k.bx(u - 0.08, u + 0.08, BY, RY, v - 0.08, v + 0.08, M.red);
  // upper storey
  const UT = BY + 4.4;
  k.bx(-6.3, 6.3, BY, UT, -12.3, 12.3, M.white);
  for (const v of VS) for (const u of [-6.6, 6.6]) k.col(0.42, u, BY, UT, v, M.red);
  for (const u of [-2.2, 2.2]) for (const v of [-12.6, 12.6]) k.col(0.42, u, BY, UT, v, M.red);
  for (let i = 0; i < 5; i++) { const v0 = VS[i], v1 = VS[i + 1]; if (i > 0 && i < 4) for (const s of [-1, 1]) k.bx(s * 6.55 - 0.12, s * 6.55 + 0.12, BY + 0.3, UT - 1.0, v0 + 0.6, v1 - 0.6, M.door); }
  k.bx(-6.9, 6.9, UT - 0.8, UT - 0.15, -12.9, 12.9, M.red);
  k.bx(-7.4, 7.4, UT, UT + 1.1, -13.3, 13.3, M.bracket);
  roof(k, M, 13.3 + 3.6, 7.4 + 3.6, 5.6, [0, UT + 1.6, 0], Math.PI / 2, 0.5, 1.2);
  return k.into(grp);
}

// ----------------------------------------------------------------- 増上寺 大門
function daimon(M) {
  const X = 646.1, N = -173.7, ANG = -7.4;
  const g0 = groundAt(X, N, ANG, 2.8, 6.5) - 0.1;
  const grp = placed(X, N, ANG, g0), k = new Kit();
  const TY = 5.4;
  for (const v of [-4.4, 4.4]) for (const u of [-1.6, 1.6]) { k.bx(u - 0.55, u + 0.55, -0.5, TY + 1.0, v - 0.55, v + 0.55, M.red); k.bx(u - 0.7, u + 0.7, -0.5, 0.5, v - 0.7, v + 0.7, M.stoneD); }
  for (const u of [-1.6, 1.6]) { k.bx(u - 0.4, u + 0.4, TY, TY + 0.8, -5.6, 5.6, M.red); k.bx(u - 0.35, u + 0.35, TY + 1.0, TY + 1.5, -5.4, 5.4, M.red); }
  for (const v of [-4.4, 4.4]) k.bx(-2.2, 2.2, TY + 0.9, TY + 1.4, v - 0.35, v + 0.35, M.red);
  for (const s of [-1, 1]) { k.bx(s * 1.95 - 0.1, s * 1.95 + 0.1, TY - 0.8, TY + 0.6, -1.0, 1.0, M.black); }
  k.bx(-2.7, 2.7, TY + 1.5, TY + 2.2, -6.0, 6.0, M.bracket);
  roof(k, M, 6.0 + 2.4, 2.7 + 2.3, 2.6, [0, TY + 2.6, 0], Math.PI / 2, 0.5, 0.8);
  // side wickets with small roofs
  for (const s of [-1, 1]) {
    for (const u of [-1.0, 1.0]) k.bx(u - 0.25, u + 0.25, -0.5, 3.6, s * 7.6 - 0.25, s * 7.6 + 0.25, M.red);
    k.bx(-1.3, 1.3, 3.0, 3.5, s * 6.4, s * 8.0, M.red);
    k.bx(-0.9, 0.9, 0.0, 3.0, s * 5.0, s * 6.6, M.white);
    roof(k, M, 2.4, 1.9, 1.1, [0, 3.9, -s * 7.3], Math.PI / 2, 1, 0.5);
  }
  return k.into(grp);
}

// ----------------------------------------------------------------- 麻布台ヒルズ 森JPタワー
function facadeTex(emit) {
  const cv = document.createElement('canvas'); cv.width = 64; cv.height = 128;
  const x = cv.getContext('2d');
  if (emit) {
    x.fillStyle = '#000'; x.fillRect(0, 0, 64, 128);
    x.fillStyle = '#fff'; x.fillRect(3, 30, 58, 92);
  } else {
    const g = x.createLinearGradient(0, 0, 0, 128); g.addColorStop(0, '#b9c6cf'); g.addColorStop(1, '#8b9cab');
    x.fillStyle = g; x.fillRect(0, 0, 64, 128);
    x.fillStyle = '#e4e7e8'; x.fillRect(0, 0, 64, 24);          // spandrel / slab edge
    x.fillStyle = '#b8c1c7'; x.fillRect(0, 24, 64, 3);
    x.fillStyle = '#c4cbcf'; x.fillRect(31, 24, 2, 104);       // mid mullion
  }
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
  t.colorSpace = emit ? THREE.NoColorSpace : THREE.SRGBColorSpace;
  return t;
}
function moriJP(night, tops) {
  const X = -431.5, N = 251.3, ANG = 63.4;
  const S0 = 36.6, NE = 4.6, HS = 306, HT = 324, FH = 4.35, FIN = 3.3;
  const prof = (y) => { const t = Math.max(0, Math.min(y, HT)) / HT; return 1 + 0.055 * Math.sin(Math.PI * Math.min(1, t * 1.15)) - 0.26 * Math.pow(t, 3.2); };
  const dprof = (y) => (prof(y + 0.5) - prof(y - 0.5));
  const g0 = groundAt(X, N, ANG, 30, 30) - 0.5;
  const grp = placed(X, N, ANG, g0);
  // superellipse perimeter, resampled at even arc length
  const dense = [];
  for (let i = 0; i < 1440; i++) {
    const a = i / 1440 * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
    dense.push([S0 * Math.sign(c) * Math.pow(Math.abs(c), 2 / NE), S0 * Math.sign(s) * Math.pow(Math.abs(s), 2 / NE), a]);
  }
  const arc = [0]; for (let i = 1; i <= dense.length; i++) arc.push(arc[i - 1] + Math.hypot(dense[i % dense.length][0] - dense[i - 1][0], dense[i % dense.length][1] - dense[i - 1][1]));
  const PER = arc[arc.length - 1];
  const sample = (s) => {
    s = ((s % PER) + PER) % PER;
    let lo = 0, hi = dense.length; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (arc[m] <= s) lo = m; else hi = m; }
    const p = dense[lo], q = dense[(lo + 1) % dense.length], f = (s - arc[lo]) / (arc[lo + 1] - arc[lo]);
    const x = p[0] + (q[0] - p[0]) * f, z = p[1] + (q[1] - p[1]) * f;
    const tx = q[0] - p[0], tz = q[1] - p[1], tl = Math.hypot(tx, tz);
    return { x, z, tx: tx / tl, tz: tz / tl, nx: tz / tl, nz: -tx / tl, a: p[2] };
  };
  // local plane: (x, z2) with z2 = v -> three z = -v
  const P = 160, ring = [];
  for (let j = 0; j <= P; j++) ring.push(sample(PER * j / P));
  const shell = (y0, y1, nr, off, mat, uvOn = true) => {
    const pos = [], nrm = [], uv = [], idx = [];
    for (let i = 0; i <= nr; i++) {
      const y = y0 + (y1 - y0) * i / nr, s = prof(y), ds = dprof(y);
      for (let j = 0; j <= P; j++) {
        const r = ring[j];
        pos.push(r.x * s + r.nx * off, y, -(r.z * s + r.nz * off));
        const vy = -ds * (r.x * r.nx + r.z * r.nz), l = Math.hypot(r.nx, vy, r.nz);
        nrm.push(r.nx / l, vy / l, -r.nz / l);
        uv.push(PER * j / P / FIN, uvOn ? y / FH : 0);
      }
    }
    for (let i = 0; i < nr; i++) for (let j = 0; j < P; j++) {
      const a = i * (P + 1) + j, b = a + 1, c = a + P + 1, d = c + 1;
      idx.push(a, b, d, a, d, c);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    // winding: make faces point outward
    const p0 = new THREE.Vector3(...pos.slice(0, 3)), p1 = new THREE.Vector3(...pos.slice(3, 6)), p2 = new THREE.Vector3(...pos.slice((P + 2) * 3, (P + 2) * 3 + 3));
    const fn = p1.clone().sub(p0).cross(p2.clone().sub(p0));
    if (fn.dot(new THREE.Vector3(nrm[0], nrm[1], nrm[2])) < 0) { for (let q = 0; q < idx.length; q += 3) { const t = idx[q + 1]; idx[q + 1] = idx[q + 2]; idx[q + 2] = t; } g.setIndex(idx); }
    const m = new THREE.Mesh(g, mat); m.castShadow = true; m.receiveShadow = true; grp.add(m);
    return m;
  };
  const glass = new THREE.MeshStandardMaterial({ map: facadeTex(false), roughness: 0.3, metalness: 0.35, emissive: '#ffdcae', emissiveMap: facadeTex(true), emissiveIntensity: 0 });
  glass.map.repeat.set(1, 1); glass.emissiveMap.repeat.set(1, 1);
  const lobby = new THREE.MeshStandardMaterial({ color: '#4c5d69', roughness: 0.3, metalness: 0.5, emissive: '#ffd9a6', emissiveIntensity: 0 });
  const louv = new THREE.MeshStandardMaterial({ color: '#c7ccd0', roughness: 0.6, metalness: 0.3 });
  const finM = new THREE.MeshStandardMaterial({ color: '#f1f2f0', roughness: 0.45, metalness: 0.1 });
  const capM = new THREE.MeshStandardMaterial({ color: '#9aa2a8', roughness: 0.8 });
  shell(-1.5, 10, 2, -0.6, lobby, false);
  shell(10, HS, 64, 0, glass);
  for (const yb of [FH * 28, FH * 47]) shell(yb, yb + FH * 0.9, 1, 0.35, louv, false);
  // lobby canopy ring
  { const sp = new Soup(); const y = 10.2, k0 = prof(y);
    for (let j = 0; j < P; j++) {
      const r0 = ring[j], r1 = ring[j + 1];
      const pt = (r, o, yy) => [r.x * k0 + r.nx * o, yy, -(r.z * k0 + r.nz * o)];
      sp.quad(pt(r0, 0, y), pt(r1, 0, y), pt(r1, 5, y), pt(r0, 5, y), 'up', 1);
      sp.quad(pt(r0, 0, y - 0.6), pt(r1, 0, y - 0.6), pt(r1, 5, y - 0.6), pt(r0, 5, y - 0.6), 'up', -1);
      sp.quad(pt(r0, 5, y - 0.6), pt(r1, 5, y - 0.6), pt(r1, 5, y), pt(r0, 5, y), [0, 0, 0], 1);
    }
    const m = new THREE.Mesh(sp.geo(), finM); m.castShadow = true; m.receiveShadow = true; grp.add(m); }
  // roof cap + plant inside the crown
  { const sp = new Soup(); const s = prof(HS); for (let j = 0; j < P; j++) sp.tri([0, HS, 0], [ring[j].x * s, HS, -ring[j].z * s], [ring[j + 1].x * s, HS, -ring[j + 1].z * s], 'up', 1);
    const m = new THREE.Mesh(sp.geo(), capM); m.receiveShadow = true; grp.add(m);
    const pk = new THREE.Mesh(new THREE.BoxGeometry(26, 7, 26), capM); pk.position.set(0, HS + 3.5, 0); pk.castShadow = true; grp.add(pk);
    const pk2 = new THREE.Mesh(new THREE.BoxGeometry(12, 4, 12), louv); pk2.position.set(0, HS + 9, 0); pk2.castShadow = true; grp.add(pk2); }
  // vertical fins, running past the roof into the crown (taller at the corners)
  { const sp = new Soup(); const F = Math.round(PER / FIN);
    const ys = []; for (let i = 0; i <= 48; i++) ys.push(10 + (HS - 10) * i / 48);
    for (let f = 0; f < F; f++) {
      const r = sample(PER * (f + 0.5) / F);
      const corner = Math.abs(Math.sin(2 * Math.atan2(r.z, r.x)));
      const top = HS + 6 + 15 * Math.pow(corner, 1.5);
      const Y = ys.concat([HS + (top - HS) * 0.35, HS + (top - HS) * 0.7, top]);
      const hw = 0.17, dep = 0.75;
      const sec = (y) => {
        const s = prof(y), c = y > HS ? Math.pow((y - HS) / (top - HS), 2) * 2.2 : 0;
        const bx = r.x * s - r.nx * c, bz = r.z * s - r.nz * c;
        const L0 = [bx - r.tx * hw, y, -(bz - r.tz * hw)], R0 = [bx + r.tx * hw, y, -(bz + r.tz * hw)];
        const L1 = [L0[0] + r.nx * dep, y, L0[2] - r.nz * dep], R1 = [R0[0] + r.nx * dep, y, R0[2] - r.nz * dep];
        return [L0, L1, R1, R0];
      };
      let A = sec(Y[0]);
      for (let i = 1; i < Y.length; i++) {
        const B = sec(Y[i]);
        // three outer faces (+ the back face in the crown), oriented by explicit centre of the fin section
        const cx = (A[0][0] + A[2][0]) / 2, cz = (A[0][2] + A[2][2]) / 2;
        for (let e = 0; e < 4; e++) {
          if (e === 3 && Y[i - 1] < HS) continue;
          const f2 = (e + 1) % 4;
          sp.quad(A[e], A[f2], B[f2], B[e], [cx, 0, cz], 1);
        }
        A = B;
      }
      // cap
      const cx = (A[0][0] + A[2][0]) / 2, cz = (A[0][2] + A[2][2]) / 2;
      sp.quad(A[0], A[1], A[2], A[3], [cx, 0, cz], 1);
    }
    const m = new THREE.Mesh(sp.geo(), finM); m.castShadow = true; m.receiveShadow = true; grp.add(m); }
  night.push([glass, 0.55], [lobby, 1.0]);
  tops.push([X, g0 + HT + 1.5, N]);
  return grp;
}

// ----------------------------------------------------------------- 愛宕神社 + 出世の石段
function atago(M) {
  const grp = new THREE.Group(), k = new Kit();
  const E = [331.4, 670.4], Wt = [305.3, 676.0];
  let hE = W.height(...E), hW = W.height(...Wt);
  const dx = Wt[0] - E[0], dn = Wt[1] - E[1], L = Math.hypot(dx, dn);
  const ux = dx / L, un = dn / L, px = -un, pn = ux;
  const rise = Math.max(4, hW - hE);
  hW = hE + rise;
  const ry = Math.atan2(dn, dx), rp = Math.atan2(pn, px);
  const at = (s, o, y) => [E[0] + ux * s + px * o, y, -(E[1] + un * s + pn * o)];
  const M4 = (p, yaw, pitch = 0) => new THREE.Matrix4().makeTranslation(p[0], p[1], p[2]).multiply(new THREE.Matrix4().makeRotationY(yaw)).multiply(new THREE.Matrix4().makeRotationZ(pitch));
  const NS = Math.max(30, Math.min(86, Math.round(rise / 0.22)));
  const base = hE - 2.0;
  for (let i = 0; i < NS; i++) {
    const s0 = L * i / NS, s1 = L * (i + 1) / NS, top = hE + rise * (i + 1) / NS;
    k.boxM(s1 - s0 + 0.03, top - base, 3.8, M4(at((s0 + s1) / 2, 0, (top + base) / 2), ry), M.stone);
  }
  const pitch = Math.atan2(rise, L), Ls = Math.hypot(L, rise);
  for (const o of [-2.15, 2.15]) k.boxM(Ls, 1.2, 0.5, M4(at(L / 2, o, hE + rise / 2 + 0.25), ry, pitch), M.stoneD);
  k.boxM(Ls, 0.07, 0.07, M4(at(L / 2, 0, hE + rise / 2 + 0.95), ry, pitch), M.black);
  for (let s = 1.5; s < L; s += 3) k.boxM(0.07, 0.95, 0.07, M4(at(s, 0, hE + rise * s / L + 0.48), ry), M.black);
  // torii at the foot
  { const s = -3.2, hT = W.height(E[0] + ux * s, E[1] + un * s) - 0.2;
    for (const o of [-2.4, 2.4]) { const p = at(s, o, 0); k.add(new THREE.CylinderGeometry(0.3, 0.34, 6.6, 12), M.red, new THREE.Matrix4().makeTranslation(p[0], hT + 3.3, p[2])); const q = at(s, o, 0); k.add(new THREE.CylinderGeometry(0.46, 0.5, 0.6, 12), M.black, new THREE.Matrix4().makeTranslation(q[0], hT + 0.3, q[2])); }
    k.boxM(7.2, 0.45, 0.42, M4(at(s, 0, hT + 5.0), rp), M.red);
    k.boxM(6.4, 0.5, 0.5, M4(at(s, 0, hT + 6.05), rp), M.red);
    k.boxM(7.9, 0.4, 0.62, M4(at(s, 0, hT + 6.5), rp), M.black);
    for (const o of [-3.95, 3.95]) k.boxM(0.6, 0.4, 0.62, M4(at(s, o, hT + 6.62), rp, o > 0 ? 0.12 : -0.12), M.black);
    k.boxM(0.3, 1.0, 0.35, M4(at(s, 0, hT + 5.55), rp), M.red); }
  // 丹塗りの門 at the top
  { const s = L + 3.0, hG = W.height(E[0] + ux * s, E[1] + un * s);
    const gy = Math.max(hG, hW) - 0.1;
    for (const o of [-1.9, 1.9]) for (const a of [-1.0, 1.0]) k.boxM(0.36, 4.0, 0.36, M4(at(s + a, o, gy + 2.0), ry), M.red);
    k.boxM(2.5, 0.35, 4.4, M4(at(s, 0, gy + 3.7), ry), M.red);
    k.boxM(3.0, 0.5, 4.9, M4(at(s, 0, gy + 4.1), ry), M.bracket);
    const R = irimoya(3.9, 2.6, 1.9, 0.5); R._H = 1.9;
    addRoof(k, R, M4(at(s, 0, gy + 4.55), rp), { roof: M.roofCu, gable: M.gable, ridge: M.ridge }, 0.6);
    k.boxM(3.2, 0.6, 5.6, M4(at(s, 0, gy - 0.2), ry), M.stone); }
  k.into(grp);
  // 社殿: 拝殿 (east) + 本殿 (west), facing east toward the stair
  { const X = 270, N = 685.2, ANG = -12.3, g0 = groundAt(X, N, ANG, 11, 7) - 0.2;
    const sg = placed(X, N, ANG, g0), s = new Kit();
    s.bx(-12, 12, -1, 0.7, -7.4, 7.4, M.stone);
    s.bx(1.6, 10.6, 0.7, 4.8, -5.8, 5.8, M.white);
    for (const u of [1.2, 5.9, 11]) for (const v of [-6.2, -3.1, 0, 3.1, 6.2]) if (u !== 5.9 || Math.abs(v) > 6) s.col(0.3, u, 0.7, 4.9, v, M.red);
    for (let i = 0; i < 3; i++) { const v0 = -3.1 + 3.1 * i - 1.3; s.bx(10.55, 10.8, 0.7, 3.8, v0, v0 + 2.6, M.door); }
    s.bx(0.8, 11.4, 4.8, 5.4, -6.7, 6.7, M.red);
    s.bx(0.4, 11.8, 5.4, 5.9, -7.1, 7.1, M.bracket);
    roof(s, { roof: M.roofCu, gable: M.gable, ridge: M.ridge }, 7.1 + 2.0, 5.7 + 2.0, 4.0, [6.1, 6.2, 0], Math.PI / 2, 0.5, 0.8);
    s.bx(-1.6, 1.6, 0.7, 4.2, -3.2, 3.2, M.white);
    s.bx(-11, -2, 0.7, 5.6, -4.6, 4.6, M.white);
    for (const u of [-11.2, -6.5, -1.8]) for (const v of [-4.8, 4.8]) s.col(0.28, u, 0.7, 5.7, v, M.red);
    s.bx(-11.6, -1.4, 5.6, 6.2, -5.2, 5.2, M.bracket);
    roof(s, { roof: M.roofCu, gable: M.gable, ridge: M.ridge }, 5.2 + 1.8, 5.1 + 1.8, 4.2, [-6.5, 6.5, 0], Math.PI / 2, 0.5, 0.8);
    s.into(sg); grp.add(sg); }
  return grp;
}

// ----------------------------------------------------------------- 京王プレッソイン浜松町 (芝大門1-1-26)
// From the hotel's own photos: a 15-storey slab whose long street face is a rhythm of deep white
// piers (one per room); every room bay has a small white-framed window under a grey slanted hood;
// a tall screen of thin white louvres at one end; glazed ground floor with a timber-soffit entrance
// canopy, slender trees and a dark vertical sign.
function canvasTex(w, h, draw, srgb = true) {
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  draw(cv.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.anisotropy = 8;
  return t;
}
// navy pylon: big white vertical name, blue PRESSO INN logo plate, white name plate under it
const signTex = () => canvasTex(128, 768, (x, w, h) => {
  x.fillStyle = '#1b2230'; x.fillRect(0, 0, w, h);
  x.fillStyle = '#f4f6fa'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.font = '600 70px "Hiragino Mincho ProN", "Noto Serif JP", serif';
  [...'京王プレッソイン'].forEach((ch, i) => x.fillText(ch, w / 2, 52 + i * 64));
  x.fillStyle = '#ffffff'; x.fillRect(14, 566, 100, 112); x.fillStyle = '#1f3c9e'; x.fillRect(18, 570, 92, 76);
  x.fillStyle = '#e8c547'; x.fillRect(18, 640, 92, 5);
  x.fillStyle = '#fff'; x.font = 'italic 24px Georgia, serif'; x.fillText('PRESSO', w / 2, 598); x.font = 'italic 15px Georgia, serif'; x.fillText('INN', w / 2, 624);
  x.fillStyle = '#1b2230'; x.font = '600 11px sans-serif'; x.fillText('京王プレッソイン', w / 2, 657); x.fillText('浜松町', w / 2, 670);
});
const fasciaTex = () => canvasTex(1024, 64, (x, w, h) => {
  x.fillStyle = '#2a2d33'; x.fillRect(0, 0, w, h);
  x.fillStyle = '#f6f6f2'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.font = '600 36px "Hiragino Mincho ProN", "Noto Serif JP", serif';
  x.fillText('京王プレッソイン 浜松町', w / 2, h / 2 + 2);
});
const lobbySignTex = () => canvasTex(512, 128, (x, w, h) => {
  x.fillStyle = '#d9ccb4'; x.fillRect(0, 0, w, h);
  x.fillStyle = '#3a2e24'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.font = 'italic 64px Georgia, serif';
  x.fillText('PRESSO', w / 2, 52); x.font = 'italic 34px Georgia, serif'; x.fillText('INN', w / 2, 100);
});
// granite slabs (2 x 2 per paving block), soft colour variation, thin joints
const paverTex = () => canvasTex(256, 256, (x, w, h) => {
  for (let i = 0; i < 2; i++) for (let j = 0; j < 4; j++) {
    const v = 184 + Math.floor(Math.random() * 16);
    x.fillStyle = `rgb(${v},${v - 1},${v - 4})`; x.fillRect(i * 128, j * 64, 128, 64);
    for (let k = 0; k < 300; k++) { const g = v + (Math.random() - 0.5) * 40; x.fillStyle = `rgb(${g},${g},${g - 3})`; x.fillRect(i * 128 + Math.random() * 128, j * 64 + Math.random() * 64, 1.5, 1.5); }
  }
  x.strokeStyle = 'rgba(90,90,90,0.6)'; x.lineWidth = 2;
  for (let i = 0; i <= 2; i++) { x.beginPath(); x.moveTo(i * 128, 0); x.lineTo(i * 128, h); x.stroke(); }
  for (let j = 0; j <= 4; j++) { x.beginPath(); x.moveTo(0, j * 64); x.lineTo(w, j * 64); x.stroke(); }
});
function presso(M, night) {
  const X = 669.5, N = 73.7, ANG = -11.6, HU = 22.2, HV = 5.6;
  const g0 = groundAt(X, N, ANG, HU, HV) - 0.2;
  const grp = placed(X, N, ANG, g0), k = new Kit();
  const F1 = 5.0, FH = 2.95, NF = 14, TOP = F1 + NF * FH;
  const pier = new THREE.MeshStandardMaterial({ color: '#efede7', roughness: 0.6 });
  const wall = new THREE.MeshStandardMaterial({ color: '#8f959b', roughness: 0.8 });
  const hood = new THREE.MeshStandardMaterial({ color: '#5d636a', roughness: 0.55, metalness: 0.2 });
  const win = new THREE.MeshStandardMaterial({ color: '#3b4955', roughness: 0.25, metalness: 0.5, emissive: '#ffd9a8', emissiveIntensity: 0 });
  // body (recessed wall plane) + glazed ground floor
  k.bx(-HU + 0.6, HU - 0.6, F1, TOP, -HV + 0.6, HV - 0.6, wall);
  const E0 = 1.0, E1 = 9.5, EM = (E0 + E1) / 2, FR = -HV + 1.2;          // entrance span + ground-floor front line
  const dstone = new THREE.MeshStandardMaterial({ color: '#3b3e43', roughness: 0.55, metalness: 0.15 });
  const bstone = new THREE.MeshStandardMaterial({ color: '#d6c9b1', roughness: 0.6, emissive: '#ffd9a6', emissiveIntensity: 0 });
  // Natural Lawson: a real shop volume behind the glass (konbini.js), the rest of the bay solid
  const NLD = 7.2, NLH = 3.4;
  k.bx(-HU + 1.2, -HU + 13, -0.5, F1, FR + NLD + 0.15, HV - 1.2, dstone);
  k.bx(-HU + 1.2, -HU + 13, NLH + 0.12, F1 - 0.45, FR, FR + NLD + 0.15, dstone);
  k.bx(-HU + 13, E0 - 0.3, -0.5, F1, FR, HV - 1.2, dstone);                        // dark stone ground floor
  k.bx(E1 + 0.3, HU - 1.2, -0.5, F1, FR, HV - 1.2, dstone);
  k.bx(E0 - 0.3, E1 + 0.3, 4.2, F1, FR, HV - 1.2, dstone);                         // over the vestibule
  k.bx(E0 - 0.3, E1 + 0.3, -0.5, 4.2, FR + 6.6, HV - 1.2, dstone);                 // behind the lobby
  k.bx(-HU + 0.3, HU - 0.3, F1 - 0.45, F1 + 0.1, -HV + 0.3, HV - 0.3, pier);       // white fascia over the ground floor
  // faces: [start(u,v), end(u,v)] walked so that the outward normal is on the right
  const faces = [[[-HU, -HV], [HU, -HV]], [[HU, -HV], [HU, HV]], [[HU, HV], [-HU, HV]], [[-HU, HV], [-HU, -HV]]];
  const LOUV = 4.2;                                                      // louvre screen at the street face's east end
  for (const [[u0, v0], [u1, v1]] of faces) {
    const L = Math.hypot(u1 - u0, v1 - v0), tu = (u1 - u0) / L, tv = (v1 - v0) / L, nu = tv, nv = -tu;
    const T = new THREE.Vector3(tu, 0, -tv), Nn = new THREE.Vector3(nu, 0, -nv), Y = new THREE.Vector3(0, 1, 0);
    if (new THREE.Vector3().crossVectors(T, Y).dot(Nn) < 0) T.negate();
    const B = new THREE.Matrix4().makeBasis(T, Y, Nn);
    const street = v0 === -HV && v1 === -HV;
    const L1 = street ? L - LOUV : L;
    const nb = Math.max(2, Math.round(L1 / 3.25)), bw = L1 / nb;
    const at = (s, o, y) => new THREE.Matrix4().makeTranslation(u0 + tu * s + nu * (0.6 + o), y, -(v0 + tv * s + nv * (0.6 + o))).multiply(B);
    for (let i = 0; i <= nb; i++) k.boxM(0.55, TOP + 0.6 - F1, 1.15, at(i * bw, 0.45, (F1 + TOP + 0.6) / 2), pier);
    for (let i = 0; i < nb; i++) {
      const sc = (i + 0.5) * bw;
      for (let f = 0; f < NF; f++) {
        const y = F1 + f * FH;
        k.boxM(1.55, 1.75, 0.08, at(sc + bw * 0.12, 0.02, y + 1.3), pier);
        k.boxM(1.25, 1.45, 0.12, at(sc + bw * 0.12, 0.04, y + 1.3), win);
        k.boxM(bw - 0.7, 0.16, 1.05, at(sc, 0, y + 2.45).multiply(new THREE.Matrix4().makeRotationX(0.42)).multiply(new THREE.Matrix4().makeTranslation(0, 0, 0.5)), hood);
      }
    }
    if (street) {
      // white louvre screen, full height
      for (let s = L1 + 0.15; s < L - 0.05; s += 0.32) k.boxM(0.07, TOP + 1.6 - F1 + 0.6, 0.55, at(s, 0.55, (F1 - 0.6 + TOP + 1.6) / 2), pier);
      k.boxM(LOUV, 0.3, 1.2, at(L1 + LOUV / 2, 0.4, TOP + 1.7), pier);
    }
  }
  k.bx(-HU - 0.1, HU + 0.1, TOP, TOP + 1.3, -HV - 0.1, HV + 0.1, pier);                  // parapet band
  k.bx(-HU + 0.8, HU - 0.8, TOP + 1.0, TOP + 1.15, -HV + 0.8, HV - 0.8, M.stoneD);
  k.bx(-14, -6, TOP + 1.0, TOP + 4.6, -2.8, 3.6, pier);                                  // lift/stair penthouse
  for (let u = -3; u < 14; u += 4.2) k.bx(u, u + 3, TOP + 1.0, TOP + 2.8, -2.6, 2.4, M.stoneD);   // plant
  // ---- entrance (after the hotel's own photo): glass vestibule into a warm beige lobby, thin dark
  // canopy with a backlit name fascia and violet LED edge, beige stone jamb on the left
  const glass = new THREE.MeshStandardMaterial({ color: '#b9ccd3', roughness: 0.05, metalness: 0.2, transparent: true, opacity: 0.22, depthWrite: false });
  const steel = new THREE.MeshStandardMaterial({ color: '#b9bcbf', roughness: 0.3, metalness: 0.8 });
  const lobby = new THREE.MeshStandardMaterial({ color: '#e2d6c0', roughness: 0.7, emissive: '#ffd7a0', emissiveIntensity: 0.25 });
  const ceilM = new THREE.MeshStandardMaterial({ color: '#f1e6d2', roughness: 0.8, emissive: '#ffd9a8', emissiveIntensity: 0.4 });
  const counter = new THREE.MeshStandardMaterial({ color: '#a07850', roughness: 0.6, emissive: '#ffc78a', emissiveIntensity: 0.1 });
  const canopyM = new THREE.MeshStandardMaterial({ color: '#2c2f34', roughness: 0.5, metalness: 0.3 });
  const soffit = new THREE.MeshStandardMaterial({ color: '#e9dfcc', roughness: 0.7, emissive: '#ffd9a8', emissiveIntensity: 0.15 });
  const led = new THREE.MeshStandardMaterial({ color: '#8a7cff', roughness: 0.4, emissive: '#7a62ff', emissiveIntensity: 0.6 });
  const dl = new THREE.MeshStandardMaterial({ color: '#fff4dd', emissive: '#fff0d0', emissiveIntensity: 0.6 });
  const mat0 = new THREE.MeshStandardMaterial({ color: '#2b2b2d', roughness: 0.95 });
  // lobby interior (seen through the glass)
  const LB = FR + 6.6;
  const lfl = new THREE.MeshStandardMaterial({ color: '#d4c8b2', roughness: 0.35, metalness: 0.05, emissive: '#ffd9a6', emissiveIntensity: 0.12 });
  k.bx(E0 - 0.2, E1 + 0.2, -0.3, 0.02, FR, LB, lfl);
  k.bx(E0 - 0.3, E0 + 0.1, 0, 4.1, FR, LB, bstone);                               // beige stone wall (left)
  k.bx(E1 - 0.1, E1 + 0.3, 0, 4.1, FR, LB, lobby);
  k.bx(E0, E1, 0, 4.1, LB - 0.2, LB, lobby);                                       // back wall
  k.bx(E0, E1, 3.95, 4.15, FR, LB, ceilM);                                         // lit ceiling
  k.bx(E0 + 3.2, E1 - 0.6, 0, 1.1, LB - 2.0, LB - 1.2, counter);                  // reception counter
  k.bx(E0 + 3.1, E1 - 0.5, 1.1, 1.16, LB - 2.05, LB - 1.15, bstone);
  k.bx(EM - 1.3, EM + 1.3, 0.02, 0.05, FR + 0.3, FR + 2.1, mat0);                  // door mat
  // glass front: fixed panes + automatic sliding doors, thin steel mullions
  k.bx(E0 + 0.1, E1 - 0.1, 0, 4.15, FR - 0.03, FR, glass);
  for (const u of [E0 + 0.12, E0 + 1.4, EM - 1.05, EM, EM + 1.05, E1 - 1.4, E1 - 0.12]) k.bx(u - 0.035, u + 0.035, 0, 4.15, FR - 0.06, FR + 0.02, steel);
  k.bx(E0 + 0.1, E1 - 0.1, 3.0, 3.08, FR - 0.07, FR + 0.02, steel);                // transom
  k.bx(EM - 1.1, EM + 1.1, 0, 0.04, FR - 0.08, FR + 0.04, steel);                  // door track
  for (const u of [EM - 0.2, EM + 0.2]) k.bx(u - 0.02, u + 0.02, 0.9, 1.3, FR - 0.1, FR - 0.06, steel); // pulls
  k.bx(EM - 0.25, EM + 0.25, 3.12, 3.22, FR - 0.12, FR - 0.05, M.black);           // door sensor
  // canopy
  const CV = -HV - 2.3;
  k.bx(E0 - 0.8, E1 + 0.8, 4.25, 4.62, CV, FR, canopyM);
  k.bx(E0 - 0.7, E1 + 0.7, 4.22, 4.25, CV + 0.05, FR, soffit);
  k.bx(E0 - 0.8, E1 + 0.8, 4.17, 4.23, CV - 0.02, CV + 0.08, led);
  for (let u = E0 + 0.3; u < E1; u += 1.6) for (const v of [CV + 0.7, CV + 1.9, FR - 0.6]) k.add(new THREE.CircleGeometry(0.09, 10).rotateX(Math.PI / 2), dl, new THREE.Matrix4().makeTranslation(u + 0.5, 4.215, -v));
  // beige jamb + dark return beside the doors
  k.bx(E0 - 0.6, E0 + 0.1, 0, 4.25, FR - 1.0, FR, bstone);
  k.bx(E1 - 0.1, E1 + 0.6, 0, 4.25, FR - 1.0, FR, dstone);
  // granite forecourt to the kerb, two dark bands leading to the doors, grey tactile guide
  const paver = new THREE.MeshStandardMaterial({ map: paverTex(), roughness: 0.75 });
  const band = new THREE.MeshStandardMaterial({ color: '#45474b', roughness: 0.7 });
  const tact = new THREE.MeshStandardMaterial({ color: '#8b8c8a', roughness: 0.8 });
  const c = Math.cos(ANG * D2R), sn = Math.sin(ANG * D2R), hAt = (u, v) => W.height(X + u * c - v * sn, N + u * sn + v * c) - g0;
  // one continuous slab surface draped on the ground (no stepped blocks)
  const topAt = (u, v) => hAt(u, v) + 0.07;
  { const U0 = -HU - 1, U1 = HU + 1, V0 = -HV - 8, V1 = FR, nu = 46, nv = 12;
    const pos = [], uv = [], idx = [];
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
      const u = U0 + (U1 - U0) * i / nu, v = V0 + (V1 - V0) * j / nv;
      pos.push(u, topAt(u, v), -v); uv.push(u / 1.2, v / 2.4);
    }
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a2 = j * (nu + 1) + i, b2 = a2 + 1, c2 = a2 + nu + 1, d2 = c2 + 1; idx.push(a2, b2, d2, a2, d2, c2); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
    g.computeVertexNormals();
    // make sure it faces up
    if (g.attributes.normal.getY(0) < 0) { for (let q = 0; q < idx.length; q += 3) { const t = idx[q + 1]; idx[q + 1] = idx[q + 2]; idx[q + 2] = t; } g.setIndex(idx); g.computeVertexNormals(); }
    const pm = new THREE.Mesh(g, paver); pm.receiveShadow = true; grp.add(pm);
    // kerb-side edge
    k.bx(U0, U1, -0.6, 0.0, V0 - 0.15, V0, M.stoneD);
  }
  for (let v = -HV - 8; v < FR - 0.05; v += 0.5) {
    const v1 = Math.min(v + 0.5, FR);
    for (const u of [E0 + 1.6, E1 - 1.6]) { const y = Math.max(topAt(u - 0.2, v), topAt(u + 0.2, v), topAt(u - 0.2, v1), topAt(u + 0.2, v1)); k.bx(u - 0.18, u + 0.18, y - 0.04, y + 0.008, v, v1 + 0.005, band); }
    { const y = Math.max(topAt(EM - 0.95, v), topAt(EM - 0.65, v1)); k.bx(EM - 0.95, EM - 0.65, y - 0.04, y + 0.009, v, v1 + 0.005, tact); }
  }
  // planting beds either side of the approach: stone kerb, soil, ground cover, multi-stem trees, uplights
  const soil = new THREE.MeshStandardMaterial({ color: '#3d3226', roughness: 1 });
  const cover = new THREE.MeshStandardMaterial({ color: '#3f6b35', roughness: 0.9 });
  const leafL = new THREE.MeshStandardMaterial({ color: '#86ad5f', roughness: 0.85, emissive: '#c8e08a', emissiveIntensity: 0 });
  const barkL = new THREE.MeshStandardMaterial({ color: '#c8c0b2', roughness: 0.8, emissive: '#ffd9a0', emissiveIntensity: 0 });
  const upl = new THREE.MeshStandardMaterial({ color: '#555', emissive: '#ffe2b0', emissiveIntensity: 0 });
  let rs = 7;
  const rnd = () => { rs = (rs * 16807) % 2147483647; return rs / 2147483647; };
  for (const [u0, u1] of [[E0 - 6.2, E0 - 0.6], [E1 + 0.6, E1 + 7.2]]) {
    const v0 = -HV - 3.9, v1 = FR - 0.1, y = topAt((u0 + u1) / 2, (v0 + v1) / 2);
    for (const [a, b, cc, d] of [[u0, u1, v0, v0 + 0.18], [u0, u1, v1 - 0.18, v1], [u0, u0 + 0.18, v0, v1], [u1 - 0.18, u1, v0, v1]]) k.bx(a, b, y - 0.1, y + 0.3, cc, d, dstone);
    k.bx(u0 + 0.18, u1 - 0.18, y - 0.1, y + 0.2, v0 + 0.18, v1 - 0.18, soil);
    for (let i = 0; i < 16; i++) { const u = u0 + 0.5 + rnd() * (u1 - u0 - 1), v = v0 + 0.5 + rnd() * (v1 - v0 - 1); k.add(new THREE.IcosahedronGeometry(0.45 + rnd() * 0.3, 0).scale(1, 0.5, 1), cover, new THREE.Matrix4().makeTranslation(u, y + 0.3, -v)); }
    for (const fu of [0.3, 0.72]) {
      const bu = u0 + (u1 - u0) * fu, bv = v0 + (v1 - v0) * (0.35 + rnd() * 0.3);
      const stems = 3 + Math.floor(rnd() * 2);
      for (let s2 = 0; s2 < stems; s2++) {
        const a = s2 / stems * Math.PI * 2 + rnd(), lean = 0.12 + rnd() * 0.1, L = 5.2 + rnd() * 1.4;
        const m = new THREE.Matrix4().makeTranslation(bu, y + 0.2, -bv).multiply(new THREE.Matrix4().makeRotationY(a)).multiply(new THREE.Matrix4().makeRotationZ(lean)).multiply(new THREE.Matrix4().makeTranslation(0, L / 2, 0));
        k.add(new THREE.CylinderGeometry(0.045, 0.07, L, 6), barkL, m);
        const tipx = bu + Math.cos(a) * Math.sin(lean) * L * -1, tipz = -bv + Math.sin(a) * Math.sin(lean) * L;
        for (let j = 0; j < 4; j++) k.add(new THREE.IcosahedronGeometry(0.5 + rnd() * 0.35, 0), leafL, new THREE.Matrix4().makeTranslation(tipx + (rnd() - 0.5) * 1.4, y + L * (0.62 + rnd() * 0.38), tipz + (rnd() - 0.5) * 1.4));
      }
      k.add(new THREE.CylinderGeometry(0.1, 0.12, 0.16, 10), upl, new THREE.Matrix4().makeTranslation(bu + 0.5, y + 0.28, -bv - 0.3));
    }
  }
  k.into(grp);
  shop(grp, { u0: -HU + 1.2, u1: -HU + 13, fr: FR, D: NLD, h: NLH, brand: 'NL', door: -HU + 11.0, pave: topAt }, night);
  // night: soft light pools spilling from the lobby/canopy and the tree uplights (additive decals)
  const poolTex = canvasTex(128, 128, (x, w, h) => { const g = x.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2); g.addColorStop(0, 'rgba(255,214,160,1)'); g.addColorStop(0.5, 'rgba(255,200,140,0.45)'); g.addColorStop(1, 'rgba(255,190,130,0)'); x.fillStyle = g; x.fillRect(0, 0, w, h); });
  const poolM = new THREE.MeshBasicMaterial({ map: poolTex, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 });
  const pool = (u, v, rw, rd) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(rw, rd).rotateX(-Math.PI / 2), poolM); m.position.set(u, topAt(u, v) + 0.03, -v); m.renderOrder = 5; grp.add(m); };
  pool(EM, FR - 1.6, 10, 5.5); pool(EM, FR - 4.5, 7, 4);
  const poolOp = { set emissiveIntensity(v) { poolM.opacity = Math.min(0.5, v); } };
  // navy vertical sign in front of the left bed, facing the street
  const sgM = new THREE.MeshStandardMaterial({ map: signTex(), roughness: 0.45, emissive: '#ffffff', emissiveIntensity: 0.05 });
  sgM.emissiveMap = sgM.map;
  const navy = new THREE.MeshStandardMaterial({ color: '#1b2230', roughness: 0.45, metalness: 0.2 });
  const sg = new THREE.Mesh(new THREE.BoxGeometry(1.15, 6.9, 0.38), [navy, navy, navy, navy, sgM, navy]);
  const yS = topAt(E0 - 1.3, -HV - 2.9);
  sg.position.set(E0 - 1.3, yS + 3.45, HV + 2.9); sg.castShadow = true; grp.add(sg);
  // backlit name on the canopy fascia
  const fM = new THREE.MeshStandardMaterial({ map: fasciaTex(), roughness: 0.5, emissive: '#ffffff', emissiveIntensity: 0.05 });
  fM.emissiveMap = fM.map;
  const fa = new THREE.Mesh(new THREE.PlaneGeometry(E1 - E0 + 1.6, (E1 - E0 + 1.6) / 16), fM);
  fa.position.set(EM, 4.43, -CV + 0.006); grp.add(fa);
  // PRESSO INN letters on the lobby back wall
  const lM = new THREE.MeshStandardMaterial({ map: lobbySignTex(), roughness: 0.6, emissive: '#ffe6c4', emissiveIntensity: 0.3 });
  lM.emissiveMap = lM.map;
  const ls = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 0.6), lM);
  ls.position.set(EM + 0.6, 2.3, -(LB - 0.21)); grp.add(ls);
  night.push([win, 0.5], [sgM, 0.9, 0.05], [fM, 1.1, 0.05], [lobby, 0.6, 0.25], [ceilM, 0.9, 0.4], [counter, 0.3, 0.1], [lM, 0.5, 0.3], [soffit, 0.9, 0.15], [led, 2.4, 0.6], [dl, 3.0, 0.6], [upl, 2.5, 0], [bstone, 0.25, 0], [lfl, 0.4, 0.12], [poolOp, 0.7, 0], [leafL, 0.1, 0], [barkL, 0.4, 0]);
  return grp;
}

// ----------------------------------------------------------------- 芝大神宮 (Kanto's Ise)
// Shinmei-style hall raised on a podium above the street, reached by a stair from the east,
// copper-green gable roof with crossed chigi and katsuogi logs on the ridge; stone torii at the foot.
function shibaDaijingu(M) {
  const X = 685.1, N = -109.7, ANG = 3.4;
  const g0 = groundAt(X, N, ANG, 12, 8.5) - 0.2;
  const grp = placed(X, N, ANG, g0), k = new Kit();
  const cu = new THREE.MeshStandardMaterial({ color: '#5f8a77', roughness: 0.55, metalness: 0.35, side: THREE.DoubleSide });
  const wood = new THREE.MeshStandardMaterial({ color: '#8a5b3a', roughness: 0.7 });
  const gold = M.gold, granite = new THREE.MeshStandardMaterial({ color: '#b9b6ae', roughness: 0.9 });
  const PH = 4.2;
  k.bx(-12.3, 9.5, -1, PH, -8.5, 8.5, M.stone);
  k.bx(-12.3, 9.5, 0.4, 2.6, -8.55, 8.55, M.black);                   // shutters / office band
  k.bx(-12.6, 9.8, PH - 0.25, PH + 0.1, -8.8, 8.8, M.stoneD);
  for (let i = 0; i < 14; i++) k.bx(9.5, 18 - i * 0.6, -1, PH * (i + 1) / 14, -2.4, 2.4, M.stone);   // east stair
  for (const s of [-1, 1]) k.bx(9.5, 18, -1, 0.9 + 0, s * 2.4, s * 3.0, M.stoneD);
  // vermilion rail around the deck
  for (const [a, b, c, d] of [[-12.2, 9.4, 8.2, 8.4], [-12.2, 9.4, -8.4, -8.2], [-12.4, -12.2, -8.3, 8.3], [9.2, 9.4, 2.6, 8.3], [9.2, 9.4, -8.3, -2.6]]) k.bx(a, b, PH + 0.9, PH + 1.05, c, d, M.red);
  // hall
  const H0 = PH, H1 = PH + 4.6, U0 = -10, U1 = 4;
  k.bx(U0 + 0.3, U1 - 0.3, H0, H1, -6.7, 6.7, M.white);
  for (let i = 0; i <= 5; i++) { const v = -7 + 14 * i / 5; k.col(0.28, U0, H0, H1, v, wood); k.col(0.28, U1, H0, H1, v, wood); }
  k.bx(U1 - 0.35, U1 - 0.1, H0, H0 + 3.2, -3.5, 3.5, M.door);
  k.bx(U0 - 0.4, U1 + 0.4, H1, H1 + 0.6, -7.4, 7.4, wood);
  // shinmei gable roof, ridge N-S
  const RY = H1 + 0.6, ex = 2.2, ridgeY = RY + 5.2, mu = (U0 + U1) / 2;
  const sp = new Soup(), VL = 7 + 1.6;
  const e0 = [U0 - ex, RY, VL], e1 = [U1 + ex, RY, VL], r0 = [mu, ridgeY, VL];
  const f0 = [U0 - ex, RY, -VL], f1 = [U1 + ex, RY, -VL], q0 = [mu, ridgeY, -VL];
  sp.quad(e0, r0, q0, f0, [mu, 0, 0], 1); sp.quad(r0, e1, f1, q0, [mu, 0, 0], 1);
  const roofG = sp.geo(); k.add(roofG, cu, new THREE.Matrix4());
  const gab = new Soup(); gab.tri([U0, RY, 7], [U1, RY, 7], [mu, ridgeY - 0.6, 7], [mu, 0, 0], 1); gab.tri([U0, RY, -7], [U1, RY, -7], [mu, ridgeY - 0.6, -7], [mu, 0, 0], 1);
  k.add(gab.geo(), wood, new THREE.Matrix4());
  k.bx(mu - 0.5, mu + 0.5, ridgeY - 0.3, ridgeY + 0.5, -VL - 0.2, VL + 0.2, cu);
  // katsuogi on the ridge, chigi crossing at the gables
  for (let i = 0; i < 6; i++) { const v = -VL + 1.6 + i * (2 * VL - 3.2) / 5; k.add(new THREE.CylinderGeometry(0.28, 0.28, 2.0, 8).rotateZ(Math.PI / 2), wood, new THREE.Matrix4().makeTranslation(mu, ridgeY + 0.75, -v)); k.add(new THREE.CylinderGeometry(0.3, 0.3, 0.12, 8).rotateZ(Math.PI / 2), gold, new THREE.Matrix4().makeTranslation(mu + 1.02, ridgeY + 0.75, -v)); }
  const sl = Math.atan2(ridgeY - RY, mu - (U0 - ex));
  for (const v of [VL + 0.1, -VL - 0.1]) for (const sgn of [-1, 1]) {
    k.boxM(0.35, 3.2, 0.18, new THREE.Matrix4().makeTranslation(mu + sgn * 0.6, ridgeY + 0.5, -v).multiply(new THREE.Matrix4().makeRotationZ(sgn * (Math.PI / 2 - sl))), cu);
  }
  // stone torii at the foot of the stair
  const tu = 20.5;
  for (const v of [-2.6, 2.6]) k.col(0.32, tu, -0.5, 5.4, v, granite, 12);
  k.bx(tu - 0.3, tu + 0.3, 4.1, 4.5, -3.3, 3.3, granite);
  k.bx(tu - 0.4, tu + 0.4, 5.3, 5.8, -3.9, 3.9, granite);
  return k.into(grp);
}

export function buildLandmarks(season) {
  const grp = new THREE.Group();
  const M = mats(season);
  const night = [], tops = [];
  grp.add(daiden(M, night), sangedatsumon(M), daimon(M), moriJP(night, tops), atago(M), presso(M, night), shibaDaijingu(M), buildKonbiniArea(night));
  grp.userData = { night, tops };
  return grp;
}

// keep trees off the hand-built pieces (stairs, gates, halls)
const segD = (x, n, a, b) => { const dx = b[0] - a[0], dn = b[1] - a[1], L2 = dx * dx + dn * dn; const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (n - a[1]) * dn) / L2)); return Math.hypot(x - a[0] - dx * t, n - a[1] - dn * t); };
export function blocks(x, n) {
  if (konbiniBlocks(x, n)) return true;
  if (segD(x, n, [337.5, 669.1], [299, 677.4]) < 5) return true;           // 出世の石段 + torii + gate
  if (Math.hypot(x - 270, n - 685.2) < 15) return true;                     // 社殿
  if (segD(x, n, [285, -130.6], [300, -132.3]) < 12) return true;           // 大殿 front stair
  if (Math.hypot(x - 413.3, n + 145.9) < 16) return true;                   // 三解脱門
  if (Math.hypot(x - 646.1, n + 173.7) < 9) return true;                    // 大門
  if (Math.hypot(x - 669.5, n - 73.7) < 24 && segD(x, n, [647.7, 78.2], [691.2, 69.3]) < 11) return true;   // プレッソイン
  if (segD(x, n, [672, -110.4], [706, -108.4]) < 11) return true;                 // 芝大神宮 + stair
  return false;
}
