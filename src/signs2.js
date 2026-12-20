import * as THREE from 'three';
import * as W from './world.js';
import { planeRectCovered } from './osm.js';
import { opening } from './facade.js';

// Signs, second generation. What changed and why (docs/tokyo_facades_signs.md, a street-view survey of this area):
//  - the text is real: shops, clinics, offices and hotels come from OpenStreetMap (data.pois) and are matched to the
//    building and the street face they stand at; plain lettering, no logos. Buildings without data are filled in
//    at the density of the street they are on (busy lanes ~65 %, ordinary streets ~30 %, residential ~7 %).
//  - every sign sits on the building's own grid (stage 4 layout): a fascia box over the shopfront bays under the
//    first floor line, a projecting stack (袖看板) on the edge pier from >= 3.6 m up to a floor below the roof,
//    one-character-per-window film on the tenant's own floor, a name plate over the entrance. Nothing is placed
//    on balcony fronts or in mid-wall, and there are no rooftop billboards (none were seen in the survey).
//  - the pavement gets what real shopfronts put out: a lit stand sign, a のれん over the door, a 提灯.
const h1 = (i) => { const x = Math.sin(i * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
const JP = '"Hiragino Sans", "Hiragino Kaku Gothic ProN", "Noto Sans JP", "Noto Sans CJK JP", "Yu Gothic", sans-serif';
// [background, lettering] per category; the first entries are the common ones
const SCHEME = {
  0: [['#f4f1ea', '#8c1d18'], ['#3b2a20', '#f1e6cf'], ['#1c1c1c', '#f2f2f2'], ['#f4f1ea', '#1c1c1c'], ['#7a1f1a', '#f6efe0']],
  1: [['#33251b', '#f1e2bf'], ['#a4201b', '#ffffff'], ['#161616', '#f5c542'], ['#f1ead8', '#2a2a2a']],
  2: [['#24463a', '#f3efe4'], ['#efe6d2', '#5a3a22'], ['#2b2b2b', '#f2f2f2'], ['#ffffff', '#6b4a2f']],
  3: [['#c2241c', '#ffffff'], ['#f6c928', '#1a1a1a'], ['#ffffff', '#c2241c'], ['#1a1a1a', '#ffffff']],
  4: [['#ffffff', '#1f5fa8'], ['#ffffff', '#1f8a4c'], ['#e4eef6', '#1b3f77'], ['#1f8a4c', '#ffffff']],
  5: [['#ffffff', '#1c1c1c'], ['#1e2f55', '#ffffff'], ['#e8762b', '#ffffff'], ['#f3efe6', '#3a3a3a']],
  7: [['#ffffff', '#1e2f6b'], ['#c62a22', '#ffffff'], ['#1f8a4c', '#ffffff'], ['#f3efe6', '#2a2a2a']],
  8: [['#2a2a2c', '#d9bd7a'], ['#f4f1ea', '#2a2a2c']],
  9: [['#d9dbdc', '#2b2f33'], ['#f1f1ef', '#2b2f33'], ['#2b2f33', '#e8e8e6']],
  10: [['#f6c928', '#1e2f6b'], ['#ffffff', '#c2241c'], ['#1e2f6b', '#ffffff']],
  11: [['#ffffff', '#d6001c'], ['#d6001c', '#ffffff']],                       // post office
  12: [['#f4f4f0', '#1a2a5a']],                                                // police
  13: [['#b3261e', '#ffffff']],                                                // fire station
  14: [['#ffffff', '#1f5fa8'], ['#ffffff', '#1f8a4c']],                       // hospital
  15: [['#d6d2c6', '#2e2e2e'], ['#3a3a3c', '#e2ded2']],                       // ward office, library, government
  16: [['#e9e4d6', '#2e2e2e'], ['#4a3a2a', '#efe6d2']],                       // school
  plate: [['#d6d2c6', '#2e2e2e'], ['#b9bcbd', '#222426'], ['#3a3a3c', '#e2ded2']],
};
// stand-ins where the map has no tenant: plain trade words, as on real signs
const GEN_GROUND = [[0, '中華料理'], [0, '定食'], [0, '寿司'], [0, '焼肉'], [0, 'とんかつ'], [0, '洋食'], [1, '居酒屋'], [1, '焼鳥'], [1, '酒場'], [1, 'BAR'], [2, '喫茶'], [2, 'COFFEE'], [2, 'パン'], [3, 'ラーメン'], [3, 'そば'], [3, 'うどん'], [3, 'カレー'],
  [4, '薬局'], [5, '花'], [5, '酒'], [5, '文具'], [5, 'たばこ'], [7, '美容室'], [7, '不動産'], [7, 'クリーニング'], [7, '理容']];
const GEN_UPPER = [[4, '歯科'], [4, '内科'], [4, '眼科'], [4, '整骨院'], [4, '鍼灸'], [4, '整体'], [10, '英会話'], [10, '学習塾'], [10, 'ヨガ'], [1, 'BAR'], [1, 'スナック'], [1, '麻雀'], [1, 'カラオケ'], [0, '焼肉'], [0, '個室'], [7, '美容室'], [7, 'ネイル'],
  [9, '法律事務所'], [9, '税理士'], [9, '設計'], [9, '司法書士'], [9, '事務所']];
const FILM = { 4: ['歯科', '内科', '眼科', '薬局', '整体'], 10: ['英会話', '学習塾', 'ヨガ'], 1: ['BAR', '麻雀'], 7: ['美容室', '不動産'], 0: ['焼肉', '個室'] };
const isCJK = (s) => /[\u3000-\u9fff\uff00-\uffef]/.test(s);

// ---------------------------------------------------------------- tenants: who is in which building, on which face
export function tenantContext(data, { zone, skip, resid }) {
  const pois = data.pois || [], feet = [];
  data.plateau.forEach((e, bi) => {
    const f = e[6]; if (!f || f.length < 6) return;
    const p = []; let x0 = 1e9, x1 = -1e9, n0 = 1e9, n1 = -1e9;
    for (let j = 0; j < f.length; j += 2) { const x = f[j] / 10, n = f[j + 1] / 10; p.push([x, n]); x0 = Math.min(x0, x); x1 = Math.max(x1, x); n0 = Math.min(n0, n); n1 = Math.max(n1, n); }
    feet[bi] = { p, x0, x1, n0, n1 };
  });
  const C = 40, grid = new Map(), key = (x, n) => Math.floor(x / C) * 4096 + Math.floor(n / C);
  feet.forEach((f, bi) => { if (!f) return; for (let gx = Math.floor((f.x0 - 8) / C); gx <= Math.floor((f.x1 + 8) / C); gx++) for (let gn = Math.floor((f.n0 - 8) / C); gn <= Math.floor((f.n1 + 8) / C); gn++) { const k = gx * 4096 + gn; if (!grid.has(k)) grid.set(k, []); grid.get(k).push(bi); } });
  const inP = (x, n, p) => { let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i][1] > n) !== (p[j][1] > n) && x < ((p[j][0] - p[i][0]) * (n - p[i][1])) / (p[j][1] - p[i][1]) + p[i][0]) c = !c; return c; };
  const dP = (x, n, p) => { let m = 1e9; for (let i = 0, j = p.length - 1; i < p.length; j = i++) { const ax = p[j][0], an = p[j][1], dx = p[i][0] - ax, dn = p[i][1] - an, t = Math.max(0, Math.min(1, ((x - ax) * dx + (n - an) * dn) / (dx * dx + dn * dn || 1))); m = Math.min(m, Math.hypot(x - ax - dx * t, n - an - dn * t)); } return m; };
  const byB = new Map(), pg = new Map();
  for (const q of pois) {
    const [x, n] = q, k = key(x, n);
    if (!pg.has(k)) pg.set(k, 0); pg.set(k, pg.get(k) + 1);
    let best = -1, bd = 7;
    for (const bi of grid.get(k) || []) { const f = feet[bi]; if (x < f.x0 - 8 || x > f.x1 + 8 || n < f.n0 - 8 || n > f.n1 + 8) continue; const d = inP(x, n, f.p) ? 0 : dP(x, n, f.p); if (d < bd) { bd = d; best = bi; } }
    if (best < 0) continue;
    if (!byB.has(best)) byB.set(best, []); byB.get(best).push(q);
  }
  // how busy the street is here: tenants within ~60 m
  const density = (x, n) => { let c = 0; for (let gx = -1; gx <= 1; gx++) for (let gn = -1; gn <= 1; gn++) c += pg.get(key(x + gx * C, n + gn * C)) || 0; return c * (3.14 * 60 * 60) / (9 * C * C); };
  const inZone = (bi) => { const f = feet[bi]; if (!f) return false; if (!zone) return true; const x = (f.x0 + f.x1) / 2, n = (f.n0 + f.n1) / 2; return x >= zone[0] && x <= zone[1] && n >= zone[2] && n <= zone[3]; };
  const hasGround = (bi) => inZone(bi) && (byB.get(bi) || []).some((q) => q[2] !== 6 && q[2] !== 8 && q[2] !== 9 && q[4] < 2 && q[4] !== -1);
  return { byB, feet, density, inZone, hasGround, skip, resid, data, done: new Set() };
}

// Decide the tenants of one building and give them places on its street faces. L = the building's faces (with the
// stage 4 layout), front = its widest street face. Fills P.shops (ground-floor spans) and returns the plan.
export function planBuilding(ctx, bi, L, front) {
  const e = ctx.data.plateau[bi], f = ctx.feet[bi];
  if (!f || !ctx.inZone(bi) || ctx.skip(bi, e[4])) return null;
  ctx.done.add(bi);
  const kind = e[2], H = e[3], name = e[4], mode = ctx.resid.get(bi);
  const faces = L.filter((P) => P.lay.grid && P.street && P.lay.GF >= 2.6 && P.lay.cols >= 1);
  const plan = { bi, ground: [], upper: [], name: null, front, hotel: null };
  if (!front || !faces.length) return plan;
  const cx = (f.x0 + f.x1) / 2, cn = (f.n0 + f.n1) / 2, dens = ctx.density(cx, cn), r = (o) => h1(bi * 3.71 + o);
  const real = (ctx.byB.get(bi) || []).filter((q) => q[2] !== 6);
  const tall = front.lay.rows >= 2;
  for (const q of real) {
    const [x, n, cat, nm, fl] = q;
    if (cat === 8) { plan.hotel = nm; continue; }
    const up = fl >= 2 || (fl === 0 && tall && (cat === 9 || cat === 10 || (cat === 4 && !/薬|ドラッグ/.test(nm))));
    if (fl === -1) continue;
    (up ? plan.upper : plan.ground).push({ x, n, cat, name: nm, floor: fl >= 2 ? fl : 0, real: true });
  }
  // fill-in where the map is silent, at the density of this street
  const pB = mode || kind === 0 || H > 70 ? 0 : dens >= 6 ? 0.65 : dens >= 2 ? 0.3 : 0.07;
  if (!plan.ground.length && r(1) < pB) { const g = GEN_GROUND[Math.floor(r(2) * GEN_GROUND.length)]; plan.ground.push({ cat: g[0], name: g[1] }); if (front.lay.cols >= 5 && r(3) < 0.5) { const g2 = GEN_GROUND[Math.floor(r(4) * GEN_GROUND.length)]; plan.ground.push({ cat: g2[0], name: g2[1] }); } }
  if (!plan.upper.length && tall && H >= 9 && H <= 32 && front.s1 - front.s0 <= 16 && r(5) < pB) { const nU = Math.min(front.lay.rows - 1, 1 + Math.floor(r(6) * 4)); for (let k = 0; k < nU; k++) { const g = GEN_UPPER[Math.floor(r(7 + k) * GEN_UPPER.length)]; plan.upper.push({ cat: g[0], name: g[1] }); } }
  if (name && name.length <= 18) plan.name = name;
  // ground tenants -> bays of the nearest street face
  for (const P of faces) { P.shops = []; P._used = new Uint8Array(P.lay.cols); if (P === front && P.ent >= 0 && P.ent < P.lay.cols) P._used[P.ent] = 1; }
  for (const t of plan.ground) {
    let P = faces.includes(front) ? front : faces.reduce((u, w) => (w.s1 - w.s0 > u.s1 - u.s0 ? w : u), faces[0]), s = (P.s0 + P.s1) / 2;
    if (t.x !== undefined) { let bd = 1e9; for (const Q of faces) { const sq = Math.max(Q.s0, Math.min(Q.s1, -Q.nz * t.x + Q.nx * -t.n)), d = Math.abs(Q.nx * t.x + Q.nz * -t.n - Q.off) + Math.abs(sq - (-Q.nz * t.x + Q.nx * -t.n)); if (d < bd) { bd = d; P = Q; s = sq; } } }
    else s = P.s0 + (P.s1 - P.s0) * (0.25 + 0.5 * r(11 + plan.ground.indexOf(t)));
    const Lq = P.lay, a = Lq.s0 + Lq.corner, cw = (Lq.W - 2 * Lq.corner) / Lq.cols;
    const want = Math.max(1, Math.min(3, Math.round(4.2 / cw))), c = Math.max(0, Math.min(Lq.cols - 1, Math.floor((s - a) / cw)));
    // nearest free run of bays
    let best = null;
    for (let i = 0; i < Lq.cols; i++) { if (P._used[i]) continue; let j = i; while (j + 1 < Lq.cols && !P._used[j + 1] && j + 1 - i < want) j++; const d = Math.abs((i + j) / 2 - c); if (!best || d < best[2] - 1e-6 || (Math.abs(d - best[2]) < 1e-6 && j - i > best[1] - best[0])) best = [i, j, d]; }
    if (!best && t.real && P._used.every((u) => u) && !P.shops.length && P.ent >= 0) { P.ent = -1; best = [Math.min(c, Lq.cols - 1), Math.min(c, Lq.cols - 1), 0]; }
    if (!best) continue;
    for (let i = best[0]; i <= best[1]; i++) P._used[i] = 1;
    P.shops.push({ b0: best[0], b1: best[1], s0: a + best[0] * cw, s1: a + (best[1] + 1) * cw, t });
  }
  return plan;
}

// ---------------------------------------------------------------- text atlases
function atlas(cellW, cellH, pageW, pageH) {
  const cols = Math.floor(pageW / cellW), rows = Math.floor(pageH / cellH), per = cols * rows, pages = [], map = new Map();
  return {
    cellW, cellH, pages,
    // returns [page, u0, v0, du, dv] for a cell drawn once per key
    get(key, draw) {
      let i = map.get(key);
      if (i === undefined) {
        i = map.size; map.set(key, i);
        const pg = Math.floor(i / per);
        if (!pages[pg]) { const cv = document.createElement('canvas'); cv.width = pageW; cv.height = pageH; pages[pg] = { cv, g: cv.getContext('2d') }; }
        const k = i % per, x = (k % cols) * cellW, y = Math.floor(k / cols) * cellH, g = pages[pg].g;
        g.save(); g.beginPath(); g.rect(x, y, cellW, cellH); g.clip(); g.translate(x, y); draw(g, cellW, cellH); g.restore();
      }
      const pg = Math.floor(i / per), k = i % per;
      return [pg, (k % cols) * cellW / pageW, 1 - (Math.floor(k / cols) + 1) * cellH / pageH, cellW / pageW, cellH / pageH];
    },
    textures() { return pages.map((p) => { const t = new THREE.CanvasTexture(p.cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; }); },
  };
}
function drawH(g, w, h, text, bg, fg) {
  g.fillStyle = bg; g.fillRect(0, 0, w, h);
  g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle';
  let sz = h * 0.58; g.font = `bold ${Math.round(sz)}px ${JP}`;
  let tw = g.measureText(text).width;
  if (tw > w * 0.9 * 1.45) { sz *= (w * 0.9 * 1.45) / tw; g.font = `bold ${Math.round(sz)}px ${JP}`; tw = g.measureText(text).width; }
  g.save(); g.translate(w / 2, h / 2 + sz * 0.04); if (tw > w * 0.9) g.scale((w * 0.9) / tw, 1); g.fillText(text, 0, 0); g.restore();
}
function drawV(g, w, h, text, bg, fg) {
  g.fillStyle = bg; g.fillRect(0, 0, w, h);
  g.fillStyle = 'rgba(0,0,0,0.18)'; g.fillRect(0, 0, w, 3); g.fillRect(0, h - 3, w, 3);
  g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle';
  if (!isCJK(text)) {   // latin: run the word up the panel
    let sz = w * 0.66; g.font = `bold ${Math.round(sz)}px ${JP}`; const tw = g.measureText(text).width;
    g.save(); g.translate(w / 2, h / 2); g.rotate(Math.PI / 2); if (tw > h * 0.88) g.scale((h * 0.88) / tw, 1); g.fillText(text, 0, sz * 0.04); g.restore(); return;
  }
  const ch = [...text], sz = Math.min(w * 0.84, (h * 0.92) / ch.length);
  g.font = `bold ${Math.round(sz)}px ${JP}`;
  const y0 = h / 2 - (sz * ch.length) / 2;
  ch.forEach((c, i) => g.fillText(c === 'ー' ? '｜' : c, w / 2, y0 + sz * (i + 0.5)));
}
const shortV = (name) => { let s = name.replace(/\s*(芝大門店|浜松町店|大門店|芝公園店|東京タワー店|支店|本店|[^\s]{1,6}店)$/, ''); const tok = s.split(/[\s・]/).filter(Boolean); if ([...s.replace(/\s/g, '')].length > 7 && tok.length > 1) s = tok.reduce((a, b) => ([...b].length > [...a].length && [...b].length <= 7 ? b : a), tok[0]); s = s.replace(/\s/g, isCJK(s) ? '' : ' '); return isCJK(s) ? [...s].slice(0, 7).join('') : s.slice(0, 14); };
const shortH = (name) => { const n = [...name]; if (n.length <= 16) return name; const tok = name.split(/\s/); let s = tok[0]; for (let i = 1; i < tok.length && [...(s + ' ' + tok[i])].length <= 16; i++) s += ' ' + tok[i]; return [...s].slice(0, 16).join(''); };

// instanced map-uv remap: aTile = (u offset, v offset, u scale, v scale)
function tiled(mat) {
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = 'attribute vec4 aTile;\n' + sh.vertexShader.replace('#include <uv_vertex>', '#include <uv_vertex>\n  vMapUv = aTile.xy + uv * aTile.zw;\n  #ifdef USE_EMISSIVEMAP\n  vEmissiveMapUv = vMapUv;\n  #endif');
  };
  mat.customProgramCacheKey = () => 'tiled2';
  return mat;
}

// ---------------------------------------------------------------- build
export function buildSigns2(ctx, plans, facesBy, onRoad, small) {
  const grp = new THREE.Group(), night = [];
  const k = small ? 0.5 : 1;
  const FA = atlas(256 * k, 64 * k, 2048 * k, 2048 * k), SA = atlas(80 * k, 240 * k, 2048 * k, 2048 * k), CA = atlas(64, 64, 1024, 1024);
  const M = new THREE.Matrix4(), q = new THREE.Quaternion(), V = new THREE.Vector3(), S = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0), col = new THREE.Color();
  const L = { board: [], boardC: [], fas: [], sode: [], frame: [], film: [], filmC: [], stand: [], noren: [], norenC: [], lamp: [] };   // fas / sode / stand: per page
  const at = (P, s, y, out) => V.set(-P.nz * s + P.nx * (P.off + out), y, P.nx * s + P.nz * (P.off + out));
  const put = (list, P, s, y, out, sx, sy, sz, extra) => { q.setFromAxisAngle(Y, Math.atan2(P.nx, P.nz)); M.compose(at(P, s, y, out), q, S.set(sx, sy, sz)); list.push(extra === undefined ? M.clone() : [M.clone(), extra]); };
  const paged = (lists, pg) => (lists[pg] = lists[pg] || []);
  const scheme = (cat, seed) => { const a = SCHEME[cat] || SCHEME[5]; return a[Math.floor(h1(seed) * a.length * 0.999) % a.length]; };
  const cnt = { fascia: 0, sode: 0, film: 0, plate: 0, stand: 0, real: 0 }, miss = [];
  for (const plan of plans) {
    if (!plan || !plan.front) continue;
    const bi = plan.bi, faces = facesBy.get(bi) || [], r = (o) => h1(bi * 5.13 + o);
    // ---- ground floor: fascia box over the shop's bays, stand sign, noren, lantern
    for (const P of faces) {
      if (!P.shops) continue;
      const Lq = P.lay, D = (P.type === 4 ? 0.22 : 0.3) + 0.2, f0 = Lq.base - Lq.GF, yb0 = Lq.base - 0.72, hh = 0.62;
      P.shops.forEach((sh, si) => {
        const t = sh.t, sc = scheme(t.cat, bi * 1.7 + si * 3.1 + t.name.length);
        // the part of the span where the wall really is (LOD2 walls are not always full rectangles)
        let fitS = null, yb = yb0; const W0 = sh.s1 - sh.s0 - 0.2;
        for (const yc of [yb0, yb0 - 0.45, Lq.base + 0.12]) { yb = yc;
        for (const kf of [1, 0.8, 0.6, 0.45, 0.3]) { if (W0 * kf < 1.1 && kf < 1) break; for (const o of [0, -1, 1]) { const c = (sh.s0 + sh.s1) / 2 + o * W0 * (1 - kf) / 2; if (planeRectCovered(P, c - W0 * kf / 2, c + W0 * kf / 2, yb, yb + hh, 0.1)) { fitS = [c - W0 * kf / 2, c + W0 * kf / 2]; break; } } if (fitS) break; }
          if (fitS) break; }
        if (!fitS && t.real) {   // last resort: the nearest 1.8 m of real wall anywhere along this face
          const c0 = (sh.s0 + sh.s1) / 2, cand = []; for (let c = Lq.s0 + 1; c <= Lq.s0 + Lq.W - 1; c += 0.5) cand.push(c); cand.sort((u, v) => Math.abs(u - c0) - Math.abs(v - c0));
          out: for (const yc of [yb0, yb0 - 0.45, Lq.base + 0.12]) for (const c of cand) if (planeRectCovered(P, c - 0.9, c + 0.9, yc, yc + hh, 0.1)) { fitS = [c - 0.9, c + 0.9]; yb = yc; break out; }
        }
        if (!fitS) { if (t.real) miss.push([t.name, 'cover']); return; }
        const w = fitS[1] - fitS[0] + 0.04, sm = (fitS[0] + fitS[1]) / 2;
        put(L.board, P, sm, yb + hh / 2, D + 0.05, w, hh, 0.1); L.boardC.push(sc[0]);
        const label = shortH(t.name), tile = FA.get(label + sc[0] + sc[1], (g, cw, ch) => drawH(g, cw, ch, label, sc[0], sc[1]));
        const tw = Math.min(w - 0.1, hh * 4);
        put(paged(L.fas, tile[0]), P, sm, yb + hh / 2, D + 0.125, tw, hh, 1, tile);
        cnt.fascia++; if (t.real) cnt.real++;
        const food = t.cat <= 3, rr = (o) => h1(bi * 2.9 + si * 7.7 + o);
        // lit stand sign on the pavement by the shop
        if ((food ? rr(1) < 0.6 : rr(1) < 0.25)) {
          const s = sh.s0 + 0.35 + rr(2) * 0.3, p = at(P, s, 0, D + 0.75), gx = p.x, gn = -p.z;
          if (!onRoad(gx, gn, 0.4, 12)) { const vt = SA.get(shortV(t.name) + sc[0] + sc[1], (g, cw, ch) => drawV(g, cw, ch, shortV(t.name), sc[0], sc[1])); put(paged(L.stand, vt[0]), P, s, W.height(gx, gn) + 0.02, D + 0.75, 1, 1, 1, vt); cnt.stand++; }
        }
        if (t.cat <= 1 && isCJK(t.name) && rr(3) < 0.5 && Lq.GF > 2.9) { put(L.noren, P, sm, f0 + 2.12, D - 0.14, Math.min(1.9, w * 0.5), 0.5, 1); L.norenC.push(['#1f2c4a', '#3a2418', '#efe9da', '#5a1c18'][Math.floor(rr(4) * 4)]); }
        if (t.cat === 1 && rr(5) < 0.55) put(L.lamp, P, sh.s0 + 0.28, f0 + 1.75, D + 0.12, 1, 1, 1);
      });
    }
    // ---- building name over the entrance (or a hotel's name)
    const F = plan.front, Lf = F.lay;
    const nm = plan.hotel || plan.name;
    if (nm && Lf.GF >= 2.6) {
      const a = Lf.s0 + Lf.corner, cw = (Lf.W - 2 * Lf.corner) / Lf.cols;
      let b = F.ent >= 0 ? F.ent : -1;
      if (b < 0 && F._used) b = F._used.findIndex((u) => !u);
      if (b >= 0 && b < Lf.cols) {
        const D = (F.type === 4 ? 0.22 : 0.3) + 0.2, sm = a + (b + 0.5) * cw, hh = 0.42, yb = Lf.base - 0.6, w = Math.min(cw - 0.2, Math.max(1.4, hh * 0.62 * [...shortH(nm)].length));
        if (planeRectCovered(F, sm - w / 2, sm + w / 2, yb, yb + hh, 0.1)) {
          const sc = plan.hotel ? scheme(8, bi) : scheme('plate', bi * 1.3), label = shortH(nm);
          const tile = FA.get(label + sc[0] + sc[1], (g, cw2, ch) => drawH(g, cw2, ch, label, sc[0], sc[1]));
          put(L.board, F, sm, yb + hh / 2, D + 0.03, w, hh, 0.05); L.boardC.push(sc[0]);
          put(paged(L.fas, tile[0]), F, sm, yb + hh / 2, D + 0.075, Math.min(w - 0.06, hh * 4), hh, 1, tile);
          cnt.plate++;
        }
      }
    }
    // ---- upper tenants: one stack on the edge pier, lettering in the windows of the tenant's floor
    const ups = plan.upper.slice(0, 6);
    if (ups.length && Lf.rows >= 2) {
      const bal = F.bal, wallOut = bal ? 1.05 : (F.type === 4 ? 0.22 : 0.3) + 0.04;
      const foot = Lf.GF > 0 ? Lf.base - Lf.GF : (F.gTop ?? F.y0), y0 = Math.max(Lf.base + 0.15, foot + 3.6), yLim = Math.min(F.y1 - Lf.fh, Lf.base + Lf.rows * Lf.fh - Lf.fh * 0.5);
      const ph = 1.7, n = Math.min(ups.length, Math.floor((yLim - y0) / ph));
      const end = r(1) < 0.5, s = end ? Lf.s0 + Lf.corner * 0.5 : Lf.s0 + Lf.W - Lf.corner * 0.5;
      if (n >= 1 && planeRectCovered(F, s - 0.1, s + 0.1, y0, y0 + n * ph, 0.1)) {
        for (let i = 0; i < n; i++) {
          const t = ups[i], sc = scheme(t.cat, bi * 2.3 + i * 1.9), lab = shortV(t.name);
          const vt = SA.get(lab + sc[0] + sc[1], (g, cw, ch) => drawV(g, cw, ch, lab, sc[0], sc[1]));
          put(paged(L.sode, vt[0]), F, s, y0 + (n - 1 - i) * ph, wallOut + 0.45, 1, ph - 0.04, 1, vt); cnt.sode++; if (t.real) cnt.real++;
        }
        for (const yy of [y0 + 0.2, y0 + n * ph - 0.2]) put(L.frame, F, s, yy, wallOut + 0.08, 0.05, 0.05, 0.18);
        put(L.frame, F, s, y0 + (n * ph) / 2, wallOut + 0.14, 0.16, n * ph + 0.06, 0.04);
      }
      // window film: one character per window, on the tenant's floor (not on balcony or curtain-wall faces)
      if (!bal && F.type !== 4 && Lf.cols >= 2) {
        const [ox0, oy0, ox1, oy1] = opening(F.type, false), a = Lf.s0 + Lf.corner, cw = (Lf.W - 2 * Lf.corner) / Lf.cols;
        ups.forEach((t, i) => {
          const row = t.floor >= 2 ? t.floor - 2 : i; if (row >= Lf.rows - 0 || h1(bi * 1.1 + i * 4.7) > 0.85) return;
          const opts = FILM[t.cat], own = t.real && isCJK(t.name) ? [...shortV(t.name)] : null;
          let word = own && own.length >= 2 && own.length <= Math.min(5, Lf.cols) ? own : opts ? [...opts[Math.floor(h1(bi * 0.7 + i) * opts.length)]] : null; if (!word || word.length > Lf.cols) return;
          const b0 = Math.floor((Lf.cols - word.length) * h1(bi * 3.3 + i)), sz = Math.min(cw * (ox1 - ox0), Lf.fh * (oy1 - oy0)) * 0.6, yc = Lf.base + row * Lf.fh + ((oy0 + oy1) / 2) * Lf.fh;
          const fc = ['#ffffff', '#ffffff', '#d8312a', '#f2c230', '#2a66b8'][Math.floor(h1(bi * 9.1 + i) * 5)];
          word.forEach((c, j) => { const sm = a + (b0 + j + (ox0 + ox1) / 2) * cw; if (!planeRectCovered(F, sm - sz / 2, sm + sz / 2, yc - sz / 2, yc + sz / 2, 0.06)) return; const ct = CA.get(c, (g, w2, h2) => { g.clearRect(0, 0, w2, h2); g.font = `bold ${Math.round(h2 * 0.8)}px ${JP}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#fff'; g.fillText(c, w2 / 2, h2 * 0.54, w2 * 0.94); }); put(L.film, F, sm, yc, 0.035, sz, sz, 1, ct); L.filmC.push(fc); cnt.film++; });
        });
      }
    }
  }
  // ---- meshes
  const inst = (geo, mat, list, { tiles, colors, cast = true } = {}) => {
    if (!list.length) return null;
    const ms = tiles ? list.map((e) => e[0]) : list;
    if (tiles) geo.setAttribute('aTile', new THREE.InstancedBufferAttribute(new Float32Array(list.flatMap((e) => e[1].slice(1))), 4));
    const im = new THREE.InstancedMesh(geo, mat, ms.length);
    ms.forEach((m, i) => { im.setMatrixAt(i, m); if (colors) im.setColorAt(i, col.set(colors[i])); });
    im.castShadow = cast; im.receiveShadow = true; grp.add(im); return im;
  };
  const frame = new THREE.MeshStandardMaterial({ color: '#c9cbcc', roughness: 0.5, metalness: 0.3 });
  const lit = (tex, e0) => { const m = tiled(new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: '#ffffff', emissiveIntensity: e0, roughness: 0.5 })); return m; };
  inst(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.6 }), L.board, { colors: L.boardC });
  const fT = FA.textures(), sT = SA.textures();
  fT.forEach((tex, pg) => { const m = lit(tex, 0.06); inst(new THREE.PlaneGeometry(1, 1), m, L.fas[pg] || [], { tiles: true, cast: false }); night.push([m, 0.75, 0.06]); });
  sT.forEach((tex, pg) => {
    const m = lit(tex, 0.08);
    inst(new THREE.BoxGeometry(0.14, 1, 0.78).translate(0, 0.5, 0), [m, m, frame, frame, frame, frame], L.sode[pg] || [], { tiles: true });
    inst(new THREE.BoxGeometry(0.42, 1.26, 0.3).translate(0, 0.63, 0), [frame, frame, frame, frame, m, m], L.stand[pg] || [], { tiles: true });
    night.push([m, 0.85, 0.08]);
  });
  inst(new THREE.BoxGeometry(1, 1, 1), frame, L.frame, { cast: false });
  if (L.film.length) { const tex = CA.textures()[0], m = tiled(new THREE.MeshStandardMaterial({ map: tex, alphaTest: 0.4, roughness: 0.5, emissive: '#ffffff', emissiveMap: tex, emissiveIntensity: 0.03 })); inst(new THREE.PlaneGeometry(1, 1), m, L.film, { tiles: true, colors: L.filmC, cast: false }); night.push([m, 0.12, 0.03]); }
  if (L.noren.length) {   // のれん: cloth strip with slits
    const cv = document.createElement('canvas'); cv.width = 128; cv.height = 32; const g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, 128, 32); g.clearRect(31, 9, 2, 23); g.clearRect(63, 9, 2, 23); g.clearRect(95, 9, 2, 23);
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
    inst(new THREE.PlaneGeometry(1, 1), new THREE.MeshStandardMaterial({ map: tex, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.9 }), L.noren, { colors: L.norenC, cast: false });
  }
  if (L.lamp.length) { const m = new THREE.MeshStandardMaterial({ color: '#c8281e', roughness: 0.7, emissive: '#ff5a2a', emissiveIntensity: 0.05 }); inst(new THREE.CylinderGeometry(0.15, 0.15, 0.42, 10).translate(0, 0, 0), m, L.lamp, { cast: false }); night.push([m, 1.4, 0.05]); }
  grp.userData = { night, miss, counts: { ...cnt, miss: miss.length, fasciaPages: fT.length, sodePages: sT.length } };
  return grp;
}
