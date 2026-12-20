import * as THREE from 'three';
import * as W from './world.js';

// Shop signage, the colour-and-clutter layer of a Tokyo street (from the street-view walk along 大門通り):
//  - 袖看板: vertical projecting sign stacks, one panel per tenant floor, lit from inside at night
//  - window lettering on the 2nd/3rd floor glazing ("テナント募集", 歯科, 英会話, 焼肉 ...)
//  - rooftop billboards on mid-rise buildings facing the bigger roads
// Generic categories only (no real brands). Texture atlases + per-instance tile index (instanced).
const h1 = (i) => { const x = Math.sin(i * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
const JP = '"Hiragino Sans", "Hiragino Kaku Gothic ProN", "Noto Sans JP", "Noto Sans CJK JP", "Yu Gothic", sans-serif';
const TENANTS = ['居酒屋', 'カラオケ', '焼肉', 'ラーメン', '歯科', '美容室', '整骨院', '英会話', '不動産', '中華料理', '寿司', '学習塾', 'BAR', 'カフェ', '麻雀', '薬局', '内科', 'そば', 'ネイル', '整体', '眼科', '焼鳥', '鍼灸', 'スナック', 'うどん', '司法書士', '税理士', 'ジム', '花', '囲碁'];
const SCHEMES = [['#ffffff', '#d7261e'], ['#d7261e', '#ffffff'], ['#ffe14a', '#1b1b1b'], ['#1f4f9a', '#ffffff'], ['#ffffff', '#1f4f9a'], ['#1b1b1b', '#ffd23a'], ['#2f8a4a', '#ffffff'], ['#ffffff', '#2b2b2b'], ['#f08a1c', '#ffffff'], ['#6a2a7a', '#ffffff']];
const canvasTex = (w, h, draw) => { const cv = document.createElement('canvas'); cv.width = w; cv.height = h; draw(cv.getContext('2d'), w, h); const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; };

// 16 columns, each a full vertical stack of tenant panels (column = 0.75 m wide x 12 m tall)
const COLS = 16, CW = 128, CH = 2048;
function sodeAtlas() {
  return canvasTex(COLS * CW, CH, (x) => {
    let k = 0;
    for (let c = 0; c < COLS; c++) {
      let y = 0;
      while (y < CH) {
        const ph = 300 + Math.floor(h1(k * 3.1) * 260), [bg, fg] = SCHEMES[Math.floor(h1(k * 5.7) * SCHEMES.length)], t = TENANTS[Math.floor(h1(k * 7.3) * TENANTS.length)];
        const ox = c * CW;
        x.fillStyle = bg; x.fillRect(ox, y, CW, ph);
        x.fillStyle = 'rgba(0,0,0,0.25)'; x.fillRect(ox, y + ph - 6, CW, 6);       // panel seam
        x.fillStyle = fg; x.textAlign = 'center'; x.textBaseline = 'middle';
        const chars = [...t], sz = Math.min(86, (ph - 60) / chars.length);
        x.font = `bold ${Math.round(sz)}px ${JP}`;
        chars.forEach((ch, i) => x.fillText(ch, ox + CW / 2, y + 30 + sz * (i + 0.5)));
        // floor number tab
        x.font = `bold 26px ${JP}`; x.fillText(`${1 + Math.floor(h1(k) * 7)}F`, ox + CW / 2, y + ph - 26);
        y += ph; k++;
      }
    }
  });
}
// window lettering strips: 2 columns x 8 rows of 512x128 tiles, colored letters on clear (alpha cut)
const WIN = ['テナント募集', '英会話スクール', '歯科クリニック', 'カラオケ 2F', '焼肉 ホルモン', '整体・マッサージ', '学習塾 個別指導', '美容室', '中華料理', 'ダンススタジオ', 'ネイルサロン', '不動産 賃貸', 'BAR & DINING', '居酒屋 宴会', 'TEL 03-5401-****', '鍼灸 整骨院'];
function winAtlas() {
  return canvasTex(1024, 1024, (x) => {
    WIN.forEach((t, i) => {
      const ox = (i % 2) * 512, oy = Math.floor(i / 2) * 128, col = ['#ffffff', '#ffe14a', '#ff3b30', '#ffffff', '#7fd0ff'][i % 5];
      x.font = `bold ${t.length > 9 ? 52 : 70}px ${JP}`; x.textAlign = 'center'; x.textBaseline = 'middle';
      x.lineWidth = 8; x.strokeStyle = 'rgba(20,20,20,0.85)'; x.strokeText(t, ox + 256, oy + 64);
      x.fillStyle = col; x.fillText(t, ox + 256, oy + 64);
    });
  });
}
function billAtlas() {
  return canvasTex(1024, 512, (x) => {
    const ads = [['#0f5fb5', '#ffffff', '相続のご相談', '0120-***-***'], ['#ffd23a', '#1b1b1b', '駐車場 空きあり', '月極 ・ 時間貸'], ['#d7261e', '#ffffff', '英会話 無料体験', 'ENGLISH SCHOOL'], ['#1b1b1b', '#ffd23a', 'ビジネスホテル', '素泊まり ¥5,800〜']];
    ads.forEach(([bg, fg, a, b], i) => {
      const ox = (i % 2) * 512, oy = Math.floor(i / 2) * 256;
      x.fillStyle = bg; x.fillRect(ox, oy, 512, 256);
      x.fillStyle = fg; x.textAlign = 'center'; x.textBaseline = 'middle';
      x.font = `bold 66px ${JP}`; x.fillText(a, ox + 256, oy + 100);
      x.font = `bold 36px ${JP}`; x.fillText(b, ox + 256, oy + 185);
      x.strokeStyle = 'rgba(255,255,255,0.6)'; x.lineWidth = 6; x.strokeRect(ox + 8, oy + 8, 496, 240);
    });
  });
}
// instanced map-uv remap: aTile = (u offset, v offset, u scale, v scale) in atlas units
function tiled(mat) {
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = 'attribute vec4 aTile;\n' + sh.vertexShader.replace('#include <uv_vertex>', '#include <uv_vertex>\n  vMapUv = aTile.xy + uv * aTile.zw;\n  #ifdef USE_EMISSIVEMAP\n  vEmissiveMapUv = vMapUv;\n  #endif');
  };
  mat.customProgramCacheKey = () => 'tiled';
  return mat;
}

export function buildSigns(data, skip, cuts) {
  const grp = new THREE.Group(), night = [];
  const sode = [], sodeT = [], win = [], winT = [], bill = [], billT = [], post = [];
  const cutAt = cuts.map((c) => [c[0], c[1], c[4] + 1]);
  const M = new THREE.Matrix4(), q = new THREE.Quaternion(), V = new THREE.Vector3(), S = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0);
  data.plateau.forEach((e, bi) => {
    if (skip(bi, e[4])) return;
    const f = e[6]; if (!f || f.length < 6) return;
    const kind = e[2], H = e[3];
    if (kind === 0 || kind === 3 || kind === 5 || H < 7 || H > 48) return;
    const p = []; for (let j = 0; j < f.length; j += 2) p.push([f[j] / 10, f[j + 1] / 10]);
    let A = 0; for (let j = 0, k = p.length - 1; j < p.length; k = j++) A += p[k][0] * p[j][1] - p[j][0] * p[k][1];
    if (A < 0) p.reverse();
    let g0 = Infinity; for (const [x, n] of p) g0 = Math.min(g0, W.height(x, n));
    for (let j = 0, k = p.length - 1; j < p.length; k = j++) {
      const a = p[k], b = p[j], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (L < 4) continue;
      const tx = (b[0] - a[0]) / L, tn = (b[1] - a[1]) / L, ox = tn, on = -tx;
      const mx = (a[0] + b[0]) / 2, mn = (a[1] + b[1]) / 2;
      let road = null;
      for (const d of [3, 6, 10]) { if (data.onRoad(mx + ox * d, mn + on * d, 0.5, 9)) { road = 'main'; break; } if (data.onRoad(mx + ox * d, mn + on * d, 0.5, 12)) { road = road || 'minor'; } }
      if (!road) continue;
      const id = bi * 37 + j, r = (o) => h1(id * 2.3 + o);
      const commercial = kind === 1 ? r(1) < (road === 'main' ? 0.9 : 0.6) : r(1) < (road === 'main' ? 0.7 : 0.3);
      if (!commercial) continue;
      const rot = Math.atan2(ox, -on);
      const at = (s, out) => [a[0] + tx * s + ox * out, a[1] + tn * s + on * out];
      const near = (x, n) => cutAt.some(([cx, cn, rr]) => Math.hypot(x - cx, n - cn) < rr);
      // 袖看板 near one end of the wall (sometimes both on long frontages)
      const ends = L > 14 && r(2) < 0.4 ? [0.9, L - 0.9] : [r(3) < 0.5 ? 0.9 : L - 0.9];
      for (const s of ends) {
        const [x, n] = at(s, 0.75);
        if (near(x, n)) continue;
        let top = Math.min(H - 0.8, 3.4 + 2.6 * Math.floor(1 + r(4 + s) * 4));
        if (data.wallAt) { const [wx, wn] = at(s, -0.35); while (top > 5 && !data.wallAt(bi, wx, wn, g0 + top)) top -= 1; }
        const y0 = 3.2, hgt = top - y0;
        if (hgt < 2.2) continue;
        q.setFromAxisAngle(Y, rot);
        M.compose(V.set(x, g0 + y0, -n), q, S.set(1, hgt, 1)); sode.push(M.clone());
        const col = Math.floor(r(5 + s) * COLS), v0 = r(6 + s) * Math.max(0, 1 - hgt / 12);
        sodeT.push(col / COLS, v0, 1 / COLS, hgt / 12);
        // bracket arms to the wall
        for (const yy of [0.4, hgt - 0.4]) { M.compose(V.set(x - ox * 0.55, g0 + y0 + yy, -(n - on * 0.55)), q, S.set(1, 1, 1)); post.push(M.clone()); }
      }
      // window lettering on the 2nd (and 3rd) floor
      if (H > 7.5 && r(7) < (road === 'main' ? 0.75 : 0.5)) {
        const floors = H > 11 && r(8) < 0.4 ? [4.9, 8.0] : [4.9];
        for (const fy of floors) {
          const sc = Math.min(1.25, (L - 2.4) / 3.2);
          if (sc < 0.7) continue;
          const s = L / 2 + (r(9 + fy) - 0.5) * (L - 3.2 * sc - 1.6);
          const [x, n] = at(s, 0.04);
          q.setFromAxisAngle(Y, rot); M.compose(V.set(x, g0 + fy, -n), q, S.set(sc, sc, 1)); win.push(M.clone());
          const t = Math.floor(r(10 + fy) * 16); winT.push((t % 2) / 2, 1 - (Math.floor(t / 2) + 1) / 8, 0.5, 1 / 8);
        }
      }
      // rooftop billboard on mid-rise buildings along the bigger roads
      if (false && road === 'main' && H > 9 && H < 32 && L > 7 && r(11) < 0.16) {   // rooftop billboards: none in the street survey of this area
        const [x, n] = at(L / 2, -1.2);
        q.setFromAxisAngle(Y, rot); M.compose(V.set(x, g0 + H + 0.6, -n), q, S.set(1, 1, 1)); bill.push(M.clone());
        const t = Math.floor(r(12) * 4); billT.push((t % 2) / 2, 1 - (Math.floor(t / 2) + 1) / 2, 0.5, 0.5);
      }
    }
  });
  const inst = (geo, mat, list, tiles, cast = true) => {
    if (!list.length) return;
    if (tiles) geo.setAttribute('aTile', new THREE.InstancedBufferAttribute(new Float32Array(tiles), 4));
    const im = new THREE.InstancedMesh(geo, mat, list.length);
    list.forEach((m, i) => im.setMatrixAt(i, m)); im.castShadow = cast; im.receiveShadow = true; grp.add(im);
  };
  const frame = new THREE.MeshStandardMaterial({ color: '#d9dadb', roughness: 0.5, metalness: 0.3 });
  const sT = sodeAtlas();
  const sodeM = tiled(new THREE.MeshStandardMaterial({ map: sT, emissiveMap: sT, emissive: '#ffffff', emissiveIntensity: 0.12, roughness: 0.45 }));
  // sign box: 0.32 thick, 0.75 deep (outward), faces +-x carry the stack (seen from up and down the street)
  const sg = new THREE.BoxGeometry(0.3, 1, 0.75).translate(0, 0.5, 0);
  // flip the uv on the -x face so both faces read upright
  inst(sg, [sodeM, sodeM, frame, frame, frame, frame], sode, sodeT);
  inst(new THREE.BoxGeometry(0.06, 0.06, 0.5), frame, post, null, false);
  const wT = winAtlas();
  const winM = tiled(new THREE.MeshStandardMaterial({ map: wT, emissiveMap: wT, emissive: '#ffffff', emissiveIntensity: 0.05, alphaTest: 0.45, roughness: 0.5 }));
  inst(new THREE.PlaneGeometry(3.2, 0.8), winM, win, winT, false);
  const bT = billAtlas();
  const billM = tiled(new THREE.MeshStandardMaterial({ map: bT, emissiveMap: bT, emissive: '#ffffff', emissiveIntensity: 0.05, roughness: 0.5 }));
  inst(new THREE.BoxGeometry(6.0, 3.0, 0.25).translate(0, 2.0, 0), [frame, frame, frame, frame, billM, frame], bill, billT);
  // billboard legs: one merged instance per board (two posts + a cross beam)
  const legs = [];
  for (const m of bill) legs.push(m);
  if (legs.length) {
    const lg = new THREE.BoxGeometry(0.15, 1.0, 0.15);
    const L2 = []; for (const m of legs) for (const dx of [-2.4, 2.4]) L2.push(m.clone().multiply(new THREE.Matrix4().makeTranslation(dx, 0.25, -0.2)));
    inst(lg, frame, L2, null);
  }
  night.push([sodeM, 0.9, 0.12], [winM, 0.25, 0.05], [billM, 0.7, 0.05]);
  grp.userData = { night, counts: { sode: sode.length, win: win.length, bill: bill.length } };
  return grp;
}
