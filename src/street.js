import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import * as W from './world.js';
import { offsetLine, walk } from './osm.js';

// Street furniture from the street-view walk: orange-post curve mirrors at blind alley corners, white pipe
// guard rails along the main-road kerbs, horizontal-arm traffic signals (green-yellow-red, left to right)
// at junctions of the bigger roads, and wooden tripod stakes holding the young street trees.
const h1 = (i) => { const x = Math.sin(i * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
const cyl = (r, h, seg = 8) => new THREE.CylinderGeometry(r, r, h, seg);
const merge = (gs) => mergeGeometries(gs.map((g) => { const q = g.index ? g.toNonIndexed() : g; for (const k of Object.keys(q.attributes)) if (k !== 'position' && k !== 'normal') q.deleteAttribute(k); return q; }));
const rod = (a, b, r = 0.03, seg = 6) => { const A = new THREE.Vector3(...a), v = new THREE.Vector3(...b).sub(A), L = v.length(); const g = cyl(r, L, seg).translate(0, L / 2, 0); g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), v.normalize())); g.translate(A.x, A.y, A.z); return g; };

// OSM highway=traffic_signals / bus_stop nodes inside the 2 km square
const SIG = [[-959.3,398.0],[-944.9,-288.4],[-943.9,367.7],[-940.6,404.7],[-930.5,-211.2],[-925.2,376.5],[-916.1,-205.1],[-853.5,-221.5],[-852.6,358.6],[-835.8,-211.6],[-833.2,343.1],[-828.7,-238.2],[-828.2,752.9],[-823.0,778.0],[-821.5,-111.5],[-806.9,-660.8],[-803.2,-127.8],[-800.2,758.4],[-794.2,-88.5],[-793.8,731.1],[-793.1,747.9],[-791.9,-662.5],[-773.2,-241.5],[-772.1,-110.6],[-761.1,-346.6],[-757.0,-277.5],[-748.5,-349.2],[-742.9,-229.1],[-721.8,-264.2],[-694.4,289.5],[-691.4,298.7],[-675.4,282.4],[-672.4,291.9],[-637.1,570.2],[-617.5,914.8],[-614.7,575.0],[-606.9,-276.1],[-587.5,-267.4],[-586.9,899.8],[-578.1,-292.8],[-575.3,-183.7],[-571.6,-66.4],[-571.6,931.3],[-560.2,-77.3],[-544.8,-401.8],[-541.7,-69.5],[-536.0,-296.2],[-534.8,216.5],[-531.6,222.6],[-520.8,-290.1],[-516.1,-313.5],[-506.8,468.3],[-490.9,-714.3],[-453.9,184.3],[-425.0,162.4],[-374.9,666.9],[-357.7,-444.3],[-345.7,-360.1],[-336.8,-388.6],[-312.8,-358.1],[-305.0,-381.7],[-265.5,-725.5],[-253.3,112.2],[-232.8,125.5],[-232.2,112.9],[-229.8,-153.3],[-229.3,93.8],[-225.5,919.2],[-218.6,121.7],[-218.5,133.0],[-217.0,153.4],[-211.8,229.2],[-198.3,-465.9],[-194.9,133.1],[-180.8,261.6],[-133.8,-129.6],[-125.3,-126.1],[-116.7,383.6],[-108.2,377.2],[-106.1,123.4],[-78.4,-239.4],[-69.8,-234.6],[-55.9,-910.5],[-46.1,-911.5],[-45.1,-482.5],[-41.6,-752.4],[-35.2,-632.9],[-29.1,-723.7],[-28.4,-512.6],[-26.7,-401.3],[-26.1,-412.7],[-24.2,-611.9],[-17.2,515.9],[-17.1,607.5],[-16.0,-465.5],[-14.3,-388.0],[-13.7,-414.2],[-13.4,-402.5],[-9.5,508.3],[0.4,-505.0],[45.0,976.5],[47.2,-213.1],[66.7,-192.5],[97.4,-602.9],[106.5,-608.5],[141.4,-13.4],[150.2,-15.7],[155.6,378.2],[168.3,-932.9],[171.3,667.5],[184.8,915.8],[194.0,911.6],[198.8,-650.5],[204.6,-477.3],[217.2,-509.0],[220.8,-656.1],[226.4,-497.8],[280.4,142.4],[280.4,146.1],[303.3,123.7],[320.3,157.0],[322.6,138.2],[333.8,-945.7],[340.1,343.8],[344.3,-946.9],[345.6,-938.4],[348.0,327.4],[350.5,341.3],[354.3,-666.7],[357.8,339.5],[359.8,350.5],[362.8,575.3],[370.2,-684.4],[370.7,334.5],[370.7,571.4],[388.5,-626.7],[392.3,-518.6],[394.1,-503.7],[396.2,784.9],[401.2,-645.1],[401.2,-519.6],[403.2,-501.8],[403.7,781.9],[409.0,824.5],[417.7,824.8],[429.7,-166.3],[440.8,936.8],[443.9,-132.1],[444.6,29.7],[451.5,932.8],[453.9,-151.2],[455.7,10.9],[461.0,112.9],[467.8,35.4],[491.0,113.0],[497.8,87.2],[539.0,267.6],[550.0,263.3],[572.7,782.8],[623.9,484.2],[634.4,480.3],[636.9,-615.3],[637.3,50.1],[638.5,75.7],[648.7,-533.9],[649.4,60.2],[652.4,-43.0],[654.5,-175.0],[658.2,-408.0],[661.8,978.7],[666.2,220.0],[670.4,-158.3],[671.5,-196.0],[687.8,-179.1],[714.4,725.0],[720.1,-915.4],[724.7,-921.4],[725.3,720.3],[746.4,-904.9],[749.7,-915.2],[757.5,-911.8],[758.9,-642.7],[772.4,-558.9],[774.9,-668.4],[785.3,-580.9],[789.2,927.1],[797.8,-619.0],[800.3,-443.9],[801.8,921.9],[805.5,-548.7],[808.4,-193.4],[811.5,-635.9],[820.3,-414.1],[826.5,-221.5],[831.8,-432.6],[840.2,665.3],[849.3,-173.3],[853.6,12.6],[855.0,182.9],[864.1,-202.8],[865.9,-437.9],[870.7,161.7],[873.3,39.1],[879.6,760.3],[883.6,-838.5],[885.0,21.8],[895.9,200.4],[905.0,177.4],[919.4,3.9],[922.4,29.0],[927.1,870.9],[927.3,616.8],[930.9,16.4],[935.2,636.4],[953.8,-210.3],[969.4,-212.1],[976.6,-869.8],[988.3,-214.3]];
const BUS = [[-987.3,-179.5],[-982.8,172.4],[-963.0,241.5],[-903.4,381.2],[-898.7,-224.8],[-889.9,359.6],[-855.1,-654.0],[-851.4,-667.0],[-817.4,-724.8],[-800.8,345.2],[-799.1,-951.9],[-784.0,-726.6],[-782.7,-466.7],[-767.3,-976.1],[-765.8,-317.1],[-749.2,-445.0],[-732.8,232.9],[-724.4,-157.9],[-708.3,212.4],[-706.2,850.8],[-636.8,858.1],[-575.1,-164.4],[-563.3,-280.0],[-531.9,205.5],[-510.3,-416.6],[-492.8,189.7],[-483.3,994.6],[-413.8,172.0],[-388.1,-340.4],[-386.6,-340.9],[-385.9,-362.4],[-319.8,-456.4],[-313.1,-443.9],[-279.7,-461.1],[-180.8,299.7],[-179.8,301.4],[-162.7,-476.7],[-157.5,-38.3],[-152.9,294.5],[-152.7,-100.9],[-151.4,297.2],[-143.4,-479.4],[-134.1,-466.7],[-111.7,-483.7],[-100.9,-468.7],[-63.9,-937.7],[-62.6,431.3],[-52.1,-311.2],[-41.9,-948.1],[-40.7,-591.6],[-30.1,-805.1],[-25.4,-294.0],[-15.2,-560.9],[-15.2,-560.0],[8.3,557.0],[40.4,477.6],[62.7,-25.6],[68.2,-153.5],[71.2,-14.0],[81.0,621.5],[96.3,-153.6],[111.9,-924.4],[124.8,-626.5],[148.6,832.4],[175.6,-837.8],[223.3,-665.1],[263.8,-655.5],[268.7,-947.9],[276.3,869.9],[320.8,212.9],[345.0,252.7],[347.4,849.6],[356.7,534.6],[371.2,469.2],[373.8,714.9],[390.0,705.4],[403.7,-365.5],[426.2,-362.9],[446.4,915.0],[464.7,306.8],[468.0,305.5],[473.9,284.1],[520.1,-607.6],[543.7,-596.7],[677.1,969.0],[709.9,-950.2],[719.9,-645.6],[723.0,959.3],[725.4,218.6],[731.0,955.9],[738.8,-632.6],[766.9,191.4],[831.3,-117.4],[845.1,-267.9],[860.2,-136.8],[894.6,237.7],[941.9,255.4]];

export function buildStreet(d) {
  const G = d.G, grp = new THREE.Group();
  const L = { stopPole: [], stopSign: [], busPole: [], busSign: [], busBox: [], mPole: [], mirror: [], post: [], pipe: [], sPole: [], sArm: [], head: [], lampOff: [], lampOn: [], lampC: [], ped: [], stake: [] };
  const M = new THREE.Matrix4(), q = new THREE.Quaternion(), V = new THREE.Vector3(), S = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0);
  const put = (list, x, y, n, rotY, s = [1, 1, 1]) => { q.setFromAxisAngle(Y, rotY); M.compose(V.set(x, y, -n), q, S.set(...s)); list.push(M.clone()); };
  // local frame helper: rotation so that local +z points along (dx, dn) in map coords
  const rotTo = (dx, dn) => Math.atan2(dx, -dn);
  const dirOut = (k, e) => {              // unit vector from node k out along edge e (first ~6 m)
    const E = G.edges[e], fromA = E.a === k, p = E.p;
    const a = fromA ? p[0] : p[p.length - 1];
    let b = fromA ? p[1] : p[p.length - 2];
    for (let i = 2; i < p.length && Math.hypot(b[0] - a[0], b[1] - a[1]) < 6; i++) b = fromA ? p[i] : p[p.length - 1 - i];
    const dx = b[0] - a[0], dn = b[1] - a[1], l = Math.hypot(dx, dn) || 1; return [dx / l, dn / l];
  };
  G.nodes.forEach(([nx, nn], k) => {
    const inc = G.adj[k].map(({ e }) => G.edges[e]).filter((E) => !E.up && !E.tunnel && E.c <= 12);
    if (inc.length < 3) return;
    const arms = inc.map((E) => { const [dx, dn] = dirOut(k, E.id); return { E, dx, dn, a: Math.atan2(dn, dx) }; }).sort((p, q2) => p.a - q2.a);
    const cmax = Math.max(...inc.map((E) => E.c)), major = inc.filter((E) => E.c <= 9).length;
    // ---- curve mirrors at minor-road corners
    if (cmax >= 10 && major <= 1) {
      for (let i = 0; i < arms.length; i++) {
        if (h1(k * 3 + i) > 0.45) continue;
        const A = arms[i], B = arms[(i + 1) % arms.length];
        let bx = A.dx + B.dx, bn = A.dn + B.dn; const bl = Math.hypot(bx, bn); if (bl < 0.3) continue; bx /= bl; bn /= bl;
        const r = Math.max(A.E.w, B.E.w) / 2 * 1.45 + 0.7;
        const x = nx + bx * r, n = nn + bn * r;
        if (d.onRoad(x, n, 0.15, 12)) continue;
        const g = W.height(x, n), face = rotTo(-bx, -bn);
        put(L.mPole, x, g, n, face); put(L.mirror, x, g + 2.75, n, face);
      }
    }
    // ---- traffic signals at junctions of the bigger roads
    if (SIG.some(([sx, sn]) => Math.abs(sx - nx) < 20 && Math.abs(sn - nn) < 20 && Math.hypot(sx - nx, sn - nn) < 20)) {
      const ref = arms.reduce((b, p) => (p.E.c < b.E.c ? p : b), arms[0]);
      const rj = Math.max(...inc.map((E) => E.w)) / 2;
      for (const A of arms) {
        if (A.E.c > 11 || A.E.len < 12) continue;
        if (A.E.ow) { const toward = A.E.b === k ? 1 : -1; /* one-way: only the inbound approach */ const inbound = (A.E.a === k) ? toward < 0 : toward > 0; if (!inbound) continue; }
        const hw = A.E.w / 2, lx = A.dn, ln = -A.dx;                     // driver's left when approaching (travel = -dir)
        const t = rj + 4.5;
        const px = nx + A.dx * t + lx * (hw + 0.7), pn = nn + A.dn * t + ln * (hw + 0.7);
        if (d.onRoad(px, pn, 0.1, 12)) continue;
        const g = W.height(px, pn), armLen = Math.min(Math.max(hw * 0.9, 2.5), 6.5);
        const rotArm = rotTo(-lx, -ln);                                  // local +z over the road
        put(L.sPole, px, g, pn, rotArm);
        put(L.sArm, px, g + 5.4, pn, rotArm, [1, 1, armLen]);
        const hx = px - lx * armLen, hn = pn - ln * armLen, face = rotTo(A.dx, A.dn);   // head faces the oncoming driver
        put(L.head, hx, g + 5.35, hn, face);
        const par = Math.abs(A.dx * ref.dx + A.dn * ref.dn) > 0.7;      // ref axis green, cross axis red
        // lamps left->right: green, yellow, red (seen by the driver)
        const rx = -A.dn, rn = A.dx;                                     // driver's right
        [-0.42, 0, 0.42].forEach((o, li) => {
          const on = par ? li === 0 : li === 2;
          const x = hx + rx * o + A.dx * 0.17, n = hn + rn * o + A.dn * 0.17;
          if (on) { put(L.lampOn, x, g + 5.35, n, face); L.lampC.push(par ? '#3dffb4' : '#ff3a2a'); } else put(L.lampOff, x, g + 5.35, n, face);
        });
        put(L.ped, px + lx * 0.25, g + 2.6, pn + ln * 0.25, rotTo(-ln, lx));
      }
    }
  });
  // ---- white pipe guard rails along main-road kerbs (stretches away from junctions and crossings)
  for (const E of G.edges) {
    if (E.up || E.tunnel || E.c > 8 || E.len < 30) continue;
    for (const side of [-1, 1]) {
      if (h1(E.id * 2 + side) < 0.35) continue;
      const line = offsetLine(E.p, (E.w / 2 + 0.3) * side);
      const pts = [];
      walk(line, 2.0, (x, n) => pts.push([x, n]));
      let run = [];
      const flush = () => {
        if (run.length >= 4 && h1(run[0][0] * 3.3 + run[0][1]) < 0.45) {
          for (let i = 0; i < run.length; i++) { const [x, n, g] = run[i]; put(L.post, x, g, n, 0); }
          for (let i = 1; i < run.length; i++) {
            const [x0, n0, g0] = run[i - 1], [x1, n1, g1] = run[i];
            const len = Math.hypot(x1 - x0, n1 - n0), ry = rotTo(x1 - x0, n1 - n0), pitch = Math.atan2(g1 - g0, len);
            for (const yy of [0.45, 0.8]) { q.setFromEuler(new THREE.Euler(-pitch, ry, 0, 'YXZ')); M.compose(V.set((x0 + x1) / 2, (g0 + g1) / 2 + yy, -(n0 + n1) / 2), q, S.set(1, 1, len)); L.pipe.push(M.clone()); }
          }
        }
        run = [];
      };
      for (const [x, n] of pts) {
        if (d.onRoad.junction(x, n, 5) || d.onRoad.crossing(x, n, 3) || d.onRoad(x, n, 0.0, 12)) { flush(); continue; }
        run.push([x, n, W.height(x, n)]);
        if (run.length > 12) flush();
      }
      flush();
    }
  }
  // ---- tripod stakes for the street trees in pits
  for (const [x, n, ang] of d.pits || []) if (h1(x * 7.1 + n) < 0.7) put(L.stake, x, W.height(x, n), n, -ang);
  // ---- red inverted-triangle "止まれ" signs at the stop lines of minor roads (pairs with the road marking)
  const majorAt = (k, e) => G.adj[k].some(({ e: o }) => o !== e.id && !G.edges[o].up && G.edges[o].c < e.c - 0.5 && G.edges[o].c <= 10);
  for (const e of G.edges) {
    if (e.up || e.tunnel || e.c < 10 || e.c > 12 || e.len - (e.ta || 0) - (e.tb || 0) < 9) continue;
    for (const end of [0, 1]) {
      const node = end === 0 ? e.a : e.b;
      if (!majorAt(node, e) || SIG.some(([sx, sn]) => Math.hypot(sx - G.nodes[node][0], sn - G.nodes[node][1]) < 20)) continue;
      const toward = end === 1 ? 1 : -1;
      if (e.ow && toward < 0) continue;
      const [dx, dn] = dirOut(node, e.id), lx = dn, ln = -dx;            // driver's left when approaching
      const t = (end === 0 ? e.ta || 0 : e.tb || 0) + 1.2, hw = e.w / 2;
      const [nx, nn] = G.nodes[node];
      const x = nx + dx * t + lx * (hw + 0.35), n = nn + dn * t + ln * (hw + 0.35);
      if (d.onRoad(x, n, 0.0, 12)) continue;
      const g = W.height(x, n), face = rotTo(dx, dn);
      put(L.stopPole, x, g, n, face); put(L.stopSign, x, g + 2.35, n, face);
    }
  }
  // ---- bus stops: pole with the round stop sign and a timetable box
  for (const [bx, bn] of BUS) {
    let x = bx, n = bn;
    for (let k = 0; k < 16 && d.onRoad(x, n, 0.2, 12); k++) { let best = null; for (let a = 0; a < 8; a++) { const ca = Math.cos(a * 0.785), sa = Math.sin(a * 0.785), xx = bx + ca * (1 + k * 0.5), nn2 = bn + sa * (1 + k * 0.5); if (!d.onRoad(xx, nn2, 0.2, 12)) { best = [xx, nn2]; break; } } if (best) { [x, n] = best; break; } }
    if (d.onRoad(x, n, 0.2, 12)) continue;
    const g = W.height(x, n), face = h1(bx) * 6.28;
    put(L.busPole, x, g, n, face); put(L.busSign, x, g + 2.25, n, face); put(L.busBox, x, g + 1.35, n, face);
  }
  // ---------------------------------------------------------------- meshes
  const inst = (geo, mat, list, cols, cast = true) => {
    if (!list.length) return;
    const im = new THREE.InstancedMesh(geo, mat, list.length);
    list.forEach((m, i) => im.setMatrixAt(i, m));
    if (cols) { const c = new THREE.Color(); cols.forEach((h, i) => im.setColorAt(i, c.set(h))); }
    im.castShadow = cast; im.receiveShadow = true; grp.add(im);
  };
  const std = (o) => new THREE.MeshStandardMaterial({ roughness: 0.6, ...o });
  inst(cyl(0.04, 3.0).translate(0, 1.5, 0), std({ color: '#e5641e' }), L.mPole);
  // round mirror: orange rim + reflective face (towards local +z) + small hood
  inst(merge([cyl(0.36, 0.06, 18).rotateX(Math.PI / 2), new THREE.CircleGeometry(0.32, 18).translate(0, 0, 0.035)]), std({ color: '#e5641e' }), L.mirror);
  { const g = new THREE.CircleGeometry(0.31, 18).translate(0, 0, 0.04); const im = new THREE.InstancedMesh(g, std({ color: '#c9d6df', metalness: 0.9, roughness: 0.08 }), L.mirror.length); L.mirror.forEach((m, i) => im.setMatrixAt(i, m)); grp.add(im); }
  inst(cyl(0.045, 0.95).translate(0, 0.475, 0), std({ color: '#f2f2ee', roughness: 0.4 }), L.post, null, false);
  inst(cyl(0.03, 1, 6).rotateX(Math.PI / 2), std({ color: '#f2f2ee', roughness: 0.4 }), L.pipe, null, false);
  inst(cyl(0.13, 6.0, 10).translate(0, 3.0, 0), std({ color: '#8f9396', metalness: 0.4 }), L.sPole);
  inst(cyl(0.07, 1, 8).rotateX(Math.PI / 2).translate(0, 0, 0.5), std({ color: '#8f9396', metalness: 0.4 }), L.sArm);
  inst(new THREE.BoxGeometry(1.35, 0.45, 0.22), std({ color: '#5b6166', roughness: 0.5 }), L.head);
  inst(new THREE.CircleGeometry(0.15, 14), std({ color: '#1d2023', roughness: 0.3 }), L.lampOff, null, false);
  inst(new THREE.CircleGeometry(0.15, 14), new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false }), L.lampOn, L.lampC, false);
  inst(new THREE.BoxGeometry(0.45, 0.9, 0.22), std({ color: '#5b6166' }), L.ped);
  {
    const gs = []; for (let i = 0; i < 3; i++) { const a = i * 2.094; gs.push(rod([Math.cos(a) * 0.75, 0, Math.sin(a) * 0.75], [Math.cos(a) * 0.12, 1.85, Math.sin(a) * 0.12], 0.035)); }
    for (let i = 0; i < 3; i++) { const a = i * 2.094, b = a + 2.094; gs.push(rod([Math.cos(a) * 0.32, 1.35, Math.sin(a) * 0.32], [Math.cos(b) * 0.32, 1.35, Math.sin(b) * 0.32], 0.025)); }
    inst(merge(gs), std({ color: '#9a7a52', roughness: 0.85 }), L.stake, null, false);
  }
  {
    const cv = document.createElement('canvas'); cv.width = 128; cv.height = 128; const x = cv.getContext('2d');
    x.fillStyle = '#d7231f'; x.beginPath(); x.moveTo(6, 10); x.lineTo(122, 10); x.lineTo(64, 120); x.closePath(); x.fill();
    x.strokeStyle = '#fff'; x.lineWidth = 6; x.beginPath(); x.moveTo(16, 16); x.lineTo(112, 16); x.lineTo(64, 108); x.closePath(); x.stroke();
    x.fillStyle = '#fff'; x.font = 'bold 30px "Hiragino Sans", "Noto Sans JP", "Noto Sans CJK JP", sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('止まれ', 64, 44);
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace;
    inst(cyl(0.035, 2.4).translate(0, 1.2, 0), std({ color: '#c9ccce', metalness: 0.5 }), L.stopPole, null, false);
    inst(new THREE.PlaneGeometry(0.85, 0.85).translate(0, 0, 0.05), std({ map: t, alphaTest: 0.5, side: THREE.DoubleSide }), L.stopSign, null, false);
  }
  {
    const cv = document.createElement('canvas'); cv.width = 128; cv.height = 128; const x = cv.getContext('2d');
    x.fillStyle = '#ffffff'; x.beginPath(); x.arc(64, 64, 60, 0, 7); x.fill(); x.lineWidth = 10; x.strokeStyle = '#1e5aa8'; x.stroke();
    x.fillStyle = '#1e5aa8'; x.font = 'bold 26px "Hiragino Sans", "Noto Sans JP", "Noto Sans CJK JP", sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('バス', 64, 50); x.font = 'bold 18px sans-serif'; x.fillText('のりば', 64, 80);
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace;
    inst(cyl(0.04, 2.7).translate(0, 1.35, 0), std({ color: '#d9dadb', metalness: 0.4 }), L.busPole);
    inst(new THREE.CircleGeometry(0.32, 20), std({ map: t, side: THREE.DoubleSide }), L.busSign, null, false);
    inst(new THREE.BoxGeometry(0.45, 0.7, 0.1).translate(0, 0, 0.06), std({ color: '#2a5a9a' }), L.busBox, null, false);
  }
  grp.userData = { counts: Object.fromEntries(Object.entries(L).map(([k2, v]) => [k2, v.length])) };
  return grp;
}
