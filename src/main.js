import * as THREE from 'three';
import { GLASSU, buildStores, CUTS } from './konbini.js';
import { buildPoles } from './poles.js';
import { buildProps } from './props.js';
import { buildPublic } from './public.js';
import { buildSigns } from './signs.js';
import { tenantContext, planBuilding, buildSigns2 } from './signs2.js';
import { buildBalconies } from './balcony.js';
import { buildStreet } from './street.js';
import { buildParking } from './parking.js';
import { WindowModules } from './windows.js';
import { faceLayout, faceLayoutB, buildingGrid, Facades } from './facade.js';
import { buildDetailTrees } from './trees2.js';
import * as GR from './grade.js';
import { lotField, lotArgs, lotTex, LOT_GLSL } from './ground.js';
import { offload } from './work.js';
import { buildImpostors } from './impostor.js';
import { tileize, tileLOD, tileStats, mergeStatic } from './tiles.js';
// stage 1 grading applies to the whole map
const GRADE_ZONE = null;
const SIGN_ZONE = null;   // signs v2 pilot: 大門通り - 浜松町 (x0, x1, n0, n1); null = whole map
const FLOOR_ZONE = null;   // stage 4 everywhere (set [x0, x1, n0, n1] to limit it to a pilot area)
const hh1 = (i) => { const x = Math.sin(i * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
import { SKIP_NAMES as LM_SKIP_N, SKIP_IDX as LM_SKIP_I } from './landmarks.js';
import { MapControls } from './controls.js';
import { computeBoundsTree, acceleratedRaycast } from 'three-mesh-bvh';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import * as W from './world.js';
import { buildTower } from './tower.js';
import * as O from './osm.js';
import * as RD from './roads.js';
import * as S from './site.js';
import * as NHm from './ninehours.js';
import * as LM from './landmarks.js';
THREE.BufferGeometry.prototype.computeBoundsTree = computeBoundsTree;
THREE.Mesh.prototype.raycast = acceleratedRaycast;

const $ = (id) => document.getElementById(id);
const P = (x, n, y = 0) => new THREE.Vector3(x, y, -n);
const coarse = matchMedia('(pointer: coarse)').matches;
const QS = new URLSearchParams(location.search);
const tick = () => new Promise((r) => setTimeout(r, 0));

const state = {
  season: Number(QS.get('s') ?? 0),
  minute: Number(QS.get('t') ?? 900),
  playing: false,
  daySeconds: 120,
  traffic: QS.has('cars'),
  light: 0,               // 0 landmark light, 1 diamond veil, 2 off
};

// ---------------------------------------------------------------- renderer
const canvas = $('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: QS.has('shot') });
// pixel budget instead of a fixed ratio: sharp on laptops, no 4K-sized buffers on big monitors / phones
// DRS: while the view is moving on a machine that cannot hold the frame rate, the buffer shrinks (drs < 1);
// the moment it comes to rest one full-resolution frame is drawn. Fast machines never leave drs = 1.
let drs = 1;
const pixelRatio = () => drs * Math.min(devicePixelRatio || 1, 2, Math.sqrt((coarse ? 2.2e6 : 4.2e6) / (innerWidth * innerHeight)));
renderer.setPixelRatio(pixelRatio());
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;

const scene = new THREE.Scene();
scene.background = new THREE.Color('#d6e0e3');
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.3;

const FR = 1300;
const camera = new THREE.OrthographicCamera(-FR, FR, FR, -FR, 1, 12000);
function frustum() {
  const a = innerWidth / innerHeight;
  camera.left = -FR; camera.right = FR; camera.top = FR / a; camera.bottom = -FR / a;
  camera.updateProjectionMatrix();
}
frustum();
camera.position.set(1500, 1800, 2500);

const controls = new MapControls(camera, canvas, { pick: (ndc) => pickNDC(ndc, camera), ground: (x, n) => W.height(x, n) });

// ---------------------------------------------------------------- picking (BVH-accelerated raycasts)
const _rc = new THREE.Raycaster(); _rc.firstHitOnly = true;
let _pick = null;
function pickList() {
  if (_pick || !world) return _pick || [];
  const L = [];
  for (const root of [world.terrain, world.roadMesh, world.bMain, world.bDet, world.lm, world.nh, world.site, world.ft, world.tower.group]) {
    if (root) root.traverse((o) => { if (o.isMesh && !o.isInstancedMesh && o.geometry && o.geometry.attributes.position) L.push(o); });
  }
  return (_pick = L);
}
function ensureBVH(m) { const g = m.geometry; if (!g.boundsTree && g.attributes.position.count > 2400) g.computeBoundsTree(); }
function hitRay(origin, dir, far) {
  _rc.set(origin, dir); _rc.near = 0; _rc.far = far;
  const L = pickList(); for (const m of L) ensureBVH(m);
  const h = _rc.intersectObjects(L, false);
  return h.length ? h[0] : null;
}
function pickNDC(ndc, cam) {
  if (!world) return null;
  cam.updateMatrixWorld();
  _rc.setFromCamera(ndc, cam); _rc.near = 0; _rc.far = 20000;
  const L = pickList(); for (const m of L) ensureBVH(m);
  const h = _rc.intersectObjects(L, false);
  return h.length ? h[0].point.clone() : null;
}

const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: QS.has('msaa') ? 4 : coarse || QS.has('shot') ? 0 : 4, depthTexture: new THREE.DepthTexture(1, 1) });
const composer = new EffectComposer(renderer, rt);
const renderPass = new RenderPass(scene, camera);
composer.addPass(renderPass);
// first-person eye camera ("from the 9h lounge" view)
const pcam = new THREE.PerspectiveCamera(40, innerWidth / innerHeight, 0.3, 7000);
let eye = null;            // { yaw, pitch, fov } while in eye mode
const curCam = () => (eye ? pcam : camera);
// aerial perspective: depth-based haze toward the sky colour (linear HDR, before bloom)
class AerialPass extends ShaderPass {
  render(renderer, writeBuffer, readBuffer, dt, mask) { this.uniforms.tDepth.value = readBuffer.depthTexture; super.render(renderer, writeBuffer, readBuffer, dt, mask); }
}
const aerial = new AerialPass({
  uniforms: { tDiffuse: { value: null }, tDepth: { value: null }, persp: { value: 0 }, near: { value: 1 }, far: { value: 12000 }, d0: { value: 3000 }, d1: { value: 5000 }, haze: { value: new THREE.Color() }, amount: { value: 0.3 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse, tDepth; uniform float persp, near, far, d0, d1, amount; uniform vec3 haze; varying vec2 vUv;
    void main(){
      vec4 c = texture2D(tDiffuse, vUv); float d = texture2D(tDepth, vUv).x;
      // sanitize before bloom: a single Inf/NaN (e.g. a sun glint overflowing the half-float target)
      // would otherwise smear into black blocks through the bloom mip chain
      if (any(isnan(c.rgb)) || any(isinf(c.rgb))) c.rgb = haze;
      c.rgb = clamp(c.rgb, vec3(0.0), vec3(24.0));
      if (d >= 0.99999) { gl_FragColor = c; return; }
      float z = persp > 0.5 ? near * far / (far - d * (far - near)) : near + d * (far - near);
      float f = smoothstep(d0, d1, z) * amount;
      gl_FragColor = vec4(mix(c.rgb, haze, f), c.a);
    }`,
});
composer.addPass(aerial);
const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.2, 0.55, 0.92);
composer.addPass(bloom);
composer.addPass(new OutputPass());
// display-space grade: tint, saturation, contrast, vignette (per time of day)
const grade = new ShaderPass({
  uniforms: { tDiffuse: { value: null }, tint: { value: new THREE.Vector3(1, 1, 1) }, sat: { value: 1.06 }, con: { value: 1.05 }, vig: { value: 0.18 }, aspect: { value: 1 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform vec3 tint; uniform float sat, con, vig, aspect; varying vec2 vUv;
    void main(){
      vec3 c = texture2D(tDiffuse, vUv).rgb * tint;
      float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
      c = mix(vec3(l), c, sat);
      c = (c - 0.5) * con + 0.5;
      vec2 q = (vUv - 0.5) * vec2(aspect, 1.0);
      c *= 1.0 - vig * smoothstep(0.35, 1.05, length(q));
      gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
    }`,
});
composer.addPass(grade);
composer.setSize(innerWidth, innerHeight);

// ---------------------------------------------------------------- shared uniforms
const U = {
  uNight: { value: 0 }, uSnow: { value: 0 }, uLit: { value: 0.7 }, uTime: { value: 0 },
  uMode: { value: 0 }, uGlow: { value: 1 }, uSeason: { value: 0 }, uTB: { value: 0 },
};

// ---------------------------------------------------------------- lights
const sun = new THREE.DirectionalLight('#fff4e4', 3);
sun.castShadow = true;
const SM = coarse ? 2048 : 4096;
sun.shadow.mapSize.set(SM, SM);
sun.shadow.autoUpdate = false;
Object.assign(sun.shadow.camera, { left: -1150, right: 1150, top: 1150, bottom: -1150, near: 10, far: 6000 });
sun.shadow.bias = -0.0004;
sun.shadow.radius = 2;
sun.shadow.normalBias = 0.8;
scene.add(sun, sun.target);
const hemi = new THREE.HemisphereLight('#cfe0ef', '#8a8170', 1.2);
scene.add(hemi);

// ---------------------------------------------------------------- background gradient and diorama drop shadow
const bgCanvas = W.makeCanvas(4, 256);
// kept as a data texture with alpha 0: the alpha that survives the post chain tells the pan cache which pixels are background
const bgTex = new THREE.DataTexture(new Uint8Array(256 * 4), 1, 256, THREE.RGBAFormat); bgTex.colorSpace = THREE.SRGBColorSpace; bgTex.magFilter = bgTex.minFilter = THREE.LinearFilter;
scene.background = bgTex;
function setBackground(c, night, dusk) {
  const g = bgCanvas.getContext('2d'), top = c.clone().multiplyScalar(0.86 - 0.1 * night), bot = c.clone().lerp(new THREE.Color('#f3ece3'), 0.45 * (1 - night)).lerp(new THREE.Color('#e8b79a'), 0.25 * dusk);
  const gr = g.createLinearGradient(0, 0, 0, 256);
  gr.addColorStop(0, '#' + top.getHexString()); gr.addColorStop(0.65, '#' + c.getHexString()); gr.addColorStop(1, '#' + bot.getHexString());
  g.fillStyle = gr; g.fillRect(0, 0, 4, 256);
  const px = g.getImageData(0, 0, 1, 256).data, out = bgTex.image.data;
  for (let j = 0; j < 256; j++) { const k = (255 - j) * 4; out[j * 4] = px[k]; out[j * 4 + 1] = px[k + 1]; out[j * 4 + 2] = px[k + 2]; out[j * 4 + 3] = 0; }
  bgTex.needsUpdate = true;
}
// sky dome for the first-person views (walk / 9h): gradient, sun disc + glow, drifting clouds, stars
const skyU = { uSun: { value: new THREE.Vector3(0, 1, 0) }, uZen: { value: new THREE.Color() }, uHor: { value: new THREE.Color() }, uSunCol: { value: new THREE.Color() }, uNight: { value: 0 }, uTime: { value: 0 } };
const hazeMap = new THREE.Color();
U.uZen = skyU.uZen; U.uHor = skyU.uHor; U.uSunW = skyU.uSun;
Object.assign(GLASSU, { uZen: skyU.uZen, uHor: skyU.uHor, uSunW: skyU.uSun, uNight: U.uNight });   // glazing reflects the same sky
const skyDome = new THREE.Mesh(new THREE.SphereGeometry(3000, 48, 24), new THREE.ShaderMaterial({
  uniforms: skyU, side: THREE.BackSide, depthTest: false, depthWrite: false,
  vertexShader: `varying vec3 vDir; void main(){ vDir = position; vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p.xyww; }`,
  fragmentShader: `uniform vec3 uSun, uZen, uHor, uSunCol; uniform float uNight, uTime; varying vec3 vDir;
${RD.NOISE}
void main(){
  vec3 d = normalize(vDir); float h = d.y;
  vec3 col = mix(uHor, uZen, pow(clamp(h, 0.0, 1.0), 0.5));
  col = mix(col, uHor * 0.92, smoothstep(0.0, -0.12, h));
  col += vec3(0.09, 0.05, 0.025) * uNight * (1.0 - smoothstep(0.0, 0.35, h)) * step(-0.05, h);
  vec3 sdir = normalize(uSun);
  float sd = max(dot(d, sdir), 0.0), day = 1.0 - uNight, up = smoothstep(-0.06, 0.03, sdir.y);
  col += uSunCol * (pow(sd, 1400.0) * 12.0 + pow(sd, 60.0) * 0.32 + pow(sd, 6.0) * 0.1) * day * up;
  if (h > 0.0) {
    vec2 p = d.xz / (h + 0.09) * 1.7 + vec2(uTime * 0.006, uTime * 0.002);
    float c = lmFbm(p * 0.8) * 0.62 + lmFbm(p * 2.6 + 4.0) * 0.38;
    float cov = smoothstep(0.5, 0.78, c) * smoothstep(0.0, 0.2, h);
    vec3 cl = mix(vec3(1.0, 0.985, 0.96), uHor, 0.22) * (0.82 + 0.3 * sd * day);
    cl = mix(cl, uSunCol * 0.6 + uHor * 0.4, (1.0 - smoothstep(0.05, 0.35, sdir.y)) * day * 0.5);
    cl = mix(cl, uHor * 0.7 + vec3(0.015), uNight);
    col = mix(col, cl, cov * 0.9);
    // underside shading of thick clouds
    col *= 1.0 - 0.12 * smoothstep(0.7, 0.95, c) * day;
  }
  if (uNight > 0.3 && h > 0.04) {
    vec2 sp = floor(d.xz / (h + 0.35) * 260.0);
    float st = step(0.9993, lmHash(sp));
    col += vec3(st) * (uNight - 0.3) * 0.7 * smoothstep(0.15, 0.5, h);
  }
  gl_FragColor = vec4(col, 1.0);
}`,
}));
skyDome.renderOrder = -100; skyDome.frustumCulled = false; skyDome.visible = false;
scene.add(skyDome);
const SKY = { dayZ: new THREE.Color('#3f79c1'), dayH: new THREE.Color('#bdd3e2'), duskZ: new THREE.Color('#35507f'), duskH: new THREE.Color('#efaa78'), nightZ: new THREE.Color('#0a101d'), nightH: new THREE.Color('#3a3038') };
function buildDropShadow() {
  // soft square shadow hugging the plinth (canvas covers 3400 m; plinth is 2000 m)
  const S = 256, cv = W.makeCanvas(S, S), g = cv.getContext('2d');
  const k = 2000 / 3400 * S;
  g.filter = 'blur(14px)';
  g.fillStyle = '#fff';
  g.fillRect((S - k) / 2 + 6, (S - k) / 2 + 6, k, k);
  const tex = new THREE.CanvasTexture(cv);
  const m = new THREE.Mesh(new THREE.PlaneGeometry(3400, 3400).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#20242b', alphaMap: tex, transparent: true, opacity: 0.3, depthWrite: false }));
  m.position.set(0, -74, 0);
  m.renderOrder = -1;
  return m;
}

// ---------------------------------------------------------------- view-fitted shadow frustum
const SUN_DIR = new THREE.Vector3(0.3, 0.8, 0.5).normalize();
const _ndc = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3(), _lp = new THREE.Vector3();
const _lightView = new THREE.Matrix4(), _lastFit = { key: '' }, _held = { inv: null };
// ---- near detail (3D facades + balconies, window modules, leaf-card trees) is built for the part of the map that
// is actually on screen. In map mode that is NOT the ground around the orbit target: looking down at an angle,
// the walls in the middle of the screen belong to buildings whose feet stand far behind the target (the higher
// the wall, the further). So the screen is projected onto the ground and onto a plane at roof height, and the
// detail disc covers both footprints. (It used to be a disc of 0.7 x the view width around the target, which
// shrank to ~40 m when zoomed in -- tall buildings filling the screen then lost all their detail.)
const _nd = new THREE.Vector3(), _ne = new THREE.Vector3();
function viewDisc(top) {
  const cam = camera; cam.updateMatrixWorld();
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const [nx, ny] of [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, 0], [0, 1], [0, -1], [-1, 0], [1, 0]]) {
    _nd.set(nx, ny, -1).unproject(cam); _ne.set(nx, ny, 1).unproject(cam);
    for (const py of [controls.target.y - 5, controls.target.y + top]) {
      const t = (py - _nd.y) / (_ne.y - _nd.y || 1e-6), q = _nd.clone().lerp(_ne, Math.min(1, Math.max(0, t)));
      x0 = Math.min(x0, q.x); x1 = Math.max(x1, q.x); z0 = Math.min(z0, q.z); z1 = Math.max(z1, q.z);
    }
  }
  return [(x0 + x1) / 2, -(z0 + z1) / 2, Math.hypot(x1 - x0, z1 - z0) / 2];
}
function updateNear() {
  if (eye) { world.winMods.update(pcam.position.x, -pcam.position.z, 110); world.facades.update(pcam.position.x, -pcam.position.z, 90); world.trees.update(pcam.position.x, -pcam.position.z, 170); return; }
  const span = 2 * FR / camera.zoom;
  if (span >= 380) { world.winMods.update(0, 0, 0); world.facades.update(0, 0, 0); world.trees.update(0, 0, 0); return; }
  const [x, n, r] = viewDisc(120), R = Math.max(60, r);
  world.winMods.update(x, n, span < 320 ? Math.min(240, R) : 0);
  world.facades.update(x, n, span < 320 ? Math.min(180, R) : 0);
  world.trees.update(x, n, Math.max(120, Math.min(280, R)));
}

function fitShadow(force, camOverride, padK = 0.22) {
  let camera = camOverride || curCam();
  camera.updateMatrixWorld();
  const key = camera.matrixWorld.elements.map((v) => v.toFixed(2)).join() + (camera.zoom || 1).toFixed(3) + (eye ? 'e' : '') + SUN_DIR.x.toFixed(4) + SUN_DIR.y.toFixed(4);
  if (!force && key === _lastFit.key) return;
  _lastFit.key = key;
  // visible ground region: screen corners projected onto the y = -5 and y = 70 planes, clamped to the diorama
  const pts = [];
  if (eye) {
    // first-person: a box around the viewer, pushed ahead along the view direction
    const f = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion); f.y = 0; f.normalize();
    const c0 = camera.position.clone().addScaledVector(f, eye.walk ? 90 : 160), R = eye.walk ? 160 : 230;
    for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) for (const py of [c0.y - 30, c0.y + 60]) pts.push(new THREE.Vector3(c0.x + sx * R, py, c0.z + sz * R));
  }
  for (const [nx, ny] of eye ? [] : [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, 0]]) {
    _a.set(nx, ny, -1).unproject(camera); _b.set(nx, ny, 1).unproject(camera);
    for (const py of [-5, 70]) {
      const t = (py - _a.y) / (_b.y - _a.y || 1e-6);
      const p = _a.clone().lerp(_b, Math.min(1, Math.max(0, t)));
      p.x = Math.max(-1010, Math.min(1010, p.x)); p.z = Math.max(-1010, Math.min(1010, p.z)); p.y = py;
      pts.push(p);
    }
  }
  // Hold: while the visible region stays inside the padded region the shadow map was last rendered for
  // (and is not much smaller than it), keep that map -- panning then costs no shadow pass at all.
  let hold = false;
  if (!force && _held.inv && _held.eye === !!eye) {
    let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
    for (const p of pts) { _lp.copy(p).applyMatrix4(_held.inv); a0 = Math.min(a0, _lp.x); a1 = Math.max(a1, _lp.x); b0 = Math.min(b0, _lp.y); b1 = Math.max(b1, _lp.y); }
    hold = a0 >= _held.l && a1 <= _held.r && b0 >= _held.b && b1 <= _held.t && Math.max(a1 - a0, b1 - b0) > 0.42 * Math.max(_held.r - _held.l, _held.t - _held.b);
  }
  if (!hold) {
  const c = new THREE.Vector3(); pts.forEach((p) => c.add(p)); c.multiplyScalar(1 / pts.length);
  sun.position.copy(c).addScaledVector(SUN_DIR, 3000);
  sun.target.position.copy(c);
  sun.target.updateMatrixWorld();
  _lightView.lookAt(sun.position, c, new THREE.Vector3(0, 1, 0));
  _lightView.setPosition(sun.position);
  const inv = _lightView.clone().invert();
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const p of pts) { _lp.copy(p).applyMatrix4(inv); x0 = Math.min(x0, _lp.x); x1 = Math.max(x1, _lp.x); y0 = Math.min(y0, _lp.y); y1 = Math.max(y1, _lp.y); }
  const pad = 12 + (force ? 0 : padK * Math.max(x1 - x0, y1 - y0));
  let w = Math.min(2600, Math.max(140, x1 - x0 + pad * 2)), h = Math.min(2600, Math.max(140, y1 - y0 + pad * 2));
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  // snap to shadow-map texels to avoid shimmering while panning
  const tx = w / sun.shadow.mapSize.x, ty = h / sun.shadow.mapSize.y;
  const sx = Math.round(cx / tx) * tx, sy = Math.round(cy / ty) * ty;
  const sc = sun.shadow.camera;
  sc.left = sx - w / 2; sc.right = sx + w / 2; sc.bottom = sy - h / 2; sc.top = sy + h / 2;
  sc.near = 100; sc.far = 6500;
  sc.updateProjectionMatrix();
  sun.shadow.normalBias = 0.25 + 0.6 * Math.min(1, Math.max(w, h) / 2400);
  _held.inv = inv; _held.l = sc.left; _held.r = sc.right; _held.b = sc.bottom; _held.t = sc.top; _held.eye = !!eye;
  sun.shadow.needsUpdate = true;
  }
  camera = curCam();   // the haze range below always follows the real view, also when the shadow is fitted to the wider pan cache
  if (world) for (const m of world.traffic.meshes) { m.body.castShadow = m.det.castShadow = !!eye || camera.zoom > 4; }
  if (world) world.bDet.visible = !!eye || camera.zoom > 1.9;
  if (eye) {
    aerial.uniforms.haze.value.copy(skyU.uHor.value);
    aerial.uniforms.persp.value = 1; aerial.uniforms.d0.value = 600; aerial.uniforms.d1.value = 4200;
    aerial.uniforms.near.value = camera.near; aerial.uniforms.far.value = camera.far;
    grade.uniforms.aspect.value = innerWidth / innerHeight; return;
  }
  aerial.uniforms.haze.value.copy(hazeMap);
  aerial.uniforms.persp.value = 0;   // near-detail LOD (parapets, roof cores, plant)
  // haze range: from the camera target forward through the visible depth of the scene
  const dist = camera.position.distanceTo(controls.target);
  const viewH = (camera.top - camera.bottom) / camera.zoom;
  const el = Math.asin(Math.min(1, Math.max(0.05, (camera.position.y - controls.target.y) / dist)));
  const R = Math.min(2600, viewH * 0.5 / Math.max(0.25, Math.sin(el)) * Math.cos(el) + 80);
  aerial.uniforms.d0.value = dist - R * 0.2; aerial.uniforms.d1.value = dist + R * 1.4;
  aerial.uniforms.near.value = camera.near; aerial.uniforms.far.value = camera.far;
  grade.uniforms.aspect.value = innerWidth / innerHeight;
}

// ---------------------------------------------------------------- loading UI
function progress(t) { $('loadtext').textContent = t; }

// ---------------------------------------------------------------- material patches
const COMMON_VS_DECL = 'attribute vec4 aInfo;\nvarying vec3 vWPos;\nvarying vec3 vWNrm;\nvarying vec4 vInfo;\n';
const COMMON_VS = `
  vec4 myWP = vec4(transformed, 1.0);
  #ifdef USE_INSTANCING
    myWP = instanceMatrix * myWP;
  #endif
  myWP = modelMatrix * myWP; vWPos = myWP.xyz;
  vec3 myN = objectNormal;
  #ifdef USE_INSTANCING
    myN = mat3(instanceMatrix) * myN;
  #endif
  vWNrm = normalize(mat3(modelMatrix) * myN); vInfo = aInfo;`;

// ground-floor wall cut-outs where a shop volume sits inside a PLATEAU building (grid lookup -> oriented box)
const CUTU = { uCutGrid: { value: null }, uCutBox: { value: null }, uCutOn: { value: 0 } };
function buildCutTextures() {
  if (!CUTS.length) return;
  const G = 512, grid = new Uint8Array(G * G * 4), box = new Float32Array(CUTS.length * 8);
  CUTS.forEach(([cx, cn, c, s, hu, hv, y1, y0], i) => {
    box.set([cx, cn, c, s, hu, hv, y1, y0], i * 8);
    const R = Math.hypot(hu, hv) + 4, cell = 2000 / G;
    for (let gy = Math.floor((cn - R + 1000) / cell); gy <= Math.floor((cn + R + 1000) / cell); gy++) for (let gx = Math.floor((cx - R + 1000) / cell); gx <= Math.floor((cx + R + 1000) / cell); gx++) {
      if (gx < 0 || gy < 0 || gx >= G || gy >= G) continue;
      const o = (gy * G + gx) * 4;
      for (let ch = 0; ch < 4; ch++) if (!grid[o + ch]) { grid[o + ch] = i + 1; break; }
    }
  });
  const gt = new THREE.DataTexture(grid, G, G, THREE.RGBAFormat); gt.magFilter = gt.minFilter = THREE.NearestFilter; gt.needsUpdate = true;
  const bt = new THREE.DataTexture(box, CUTS.length * 2, 1, THREE.RGBAFormat, THREE.FloatType); bt.magFilter = bt.minFilter = THREE.NearestFilter; bt.needsUpdate = true;
  CUTU.uCutGrid.value = gt; CUTU.uCutBox.value = bt; CUTU.uCutOn.value = 1;
}
const CUT_GLSL = `
  if (uCutOn > 0.5) {
    ivec2 gc = ivec2(clamp(floor((vWPos.x + 1000.0) / 2000.0 * 512.0), 0.0, 511.0), clamp(floor((-vWPos.z + 1000.0) / 2000.0 * 512.0), 0.0, 511.0));
    vec4 ids = texelFetch(uCutGrid, gc, 0) * 255.0;
    for (int ch = 0; ch < 4; ch++) {
      int id = int(ids[ch] + 0.5);
      if (id == 0) break;
      vec4 a = texelFetch(uCutBox, ivec2((id - 1) * 2, 0), 0), b = texelFetch(uCutBox, ivec2((id - 1) * 2 + 1, 0), 0);
      vec2 d = vec2(vWPos.x - a.x, -vWPos.z - a.y);
      float cu = dot(d, a.zw), cv = dot(d, vec2(-a.w, a.z));
      if (abs(cu) < b.x && abs(cv) < b.y && vWPos.y < b.z && vWPos.y > b.w) discard;
    }
  }`;
function patchBuilding(mat) {
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U, CUTU);
    sh.vertexShader = 'attribute vec3 aExt;\nvarying vec3 vExt;\nattribute vec4 aFace, aFace2;\nvarying vec4 vFace, vFace2;\n' + COMMON_VS_DECL + sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>' + COMMON_VS + '\n  vExt = aExt; vFace = aFace; vFace2 = aFace2;');
    sh.fragmentShader = `uniform float uNight, uSnow, uLit, uTime;
uniform sampler2D uCutGrid, uCutBox; uniform float uCutOn;
varying vec3 vWPos; varying vec3 vWNrm; varying vec4 vInfo; varying vec3 vExt;
varying vec4 vFace, vFace2;
float hh(vec3 p){ return fract(sin(dot(p, vec3(12.9898,78.233,37.719)))*43758.5453); }
// anti-aliased band: 1 inside [a,b] of x
float bandAA(float x, float a, float b, float w){ return smoothstep(a - w, a + w, x) * (1.0 - smoothstep(b - w, b + w, x)); }
// thin line at integer positions of x (in cell units), width in cell units
float gridLine(float x, float wid, float aa){ float d = abs(fract(x + 0.5) - 0.5); return 1.0 - smoothstep(wid - aa, wid + aa, d); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  float a = fract(sin(dot(i, vec2(127.1, 311.7))) * 43758.5453), b = fract(sin(dot(i + vec2(1, 0), vec2(127.1, 311.7))) * 43758.5453);
  float c = fract(sin(dot(i + vec2(0, 1), vec2(127.1, 311.7))) * 43758.5453), d = fract(sin(dot(i + vec2(1, 1), vec2(127.1, 311.7))) * 43758.5453);
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y); }
uniform vec3 uZen, uHor, uSunW;
` + sh.fragmentShader
      .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>' + CUT_GLSL)
      .replace('#include <color_fragment>', `#include <color_fragment>
  float wmask = 0.0; float glassK = 0.0; vec3 wEm = vec3(0.0);
  {
    vec3 N = dot(vWNrm, vWNrm) > 1e-8 ? normalize(vWNrm) : vec3(0.0, 1.0, 0.0);
    float type = floor(vInfo.y + 0.5), seed = floor(vInfo.x * 4096.0 + 0.5) / 4096.0, baseY = vInfo.z, H = vInfo.w;   // quantised: interpolated varyings jitter and the hashes amplify it into speckle
    float v = vWPos.y - baseY;
    float ao = mix(0.84, 1.0, smoothstep(0.0, 5.0, v));   // local footing; neighbourhood occlusion comes from the height field
    if (abs(N.y) > 0.35) {
      // ---------------- roofs
      float rs = fract(seed * 7.13);
      vec3 roof = type < 0.5 ? mix(vec3(0.27, 0.30, 0.34), vec3(0.42, 0.33, 0.28), step(0.6, rs)) : mix(vec3(0.62, 0.63, 0.62), vec3(0.52, 0.56, 0.53), rs);
      if (type > 0.5 && type < 3.5 && rs > 0.88 && H > 12.0) roof = vec3(0.36, 0.48, 0.30);
      if (type > 4.5) roof = vec3(0.23, 0.26, 0.27);
      diffuseColor.rgb = mix(diffuseColor.rgb * 0.85, roof, type < 0.5 || type > 4.5 ? 0.88 : 0.55);
      if (N.y > 0.9 && type > 0.5 && type < 4.5) {
        // flat roofs: membrane panels and drain lines
        vec2 g = vWPos.xz / 3.0; vec2 ga = fwidth(g);
        float lines = max(gridLine(g.x, 0.03, ga.x), gridLine(g.y, 0.03, ga.y));
        diffuseColor.rgb *= 1.0 - 0.07 * lines * (1.0 - clamp(max(ga.x, ga.y) * 2.0 - 0.5, 0.0, 1.0));
        // helipad on tall towers
        if (type > 3.5 && H > 100.0) {
          vec2 q = vWPos.xz - vExt.xy; float R = min(vExt.z * 0.5, 11.0), d = length(q), w = fwidth(d);
          float pad = 1.0 - smoothstep(R - w, R + w, d);
          float ring = bandAA(d, R * 0.78, R * 0.86, w);
          float Hx = bandAA(abs(q.x), R * 0.2, R * 0.3, w) * step(abs(q.y), R * 0.38) + bandAA(abs(q.y), -1.0, R * 0.05, w) * step(abs(q.x), R * 0.25);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.22, 0.24, 0.25), pad);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.92), max(ring, min(Hx, 1.0)) * pad);
        }
      }
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.94, 0.96, 0.98), uSnow * 0.9);
    } else if (type < 2.5 || (type > 3.5 && type < 4.5)) {
      // ---------------- facades
      float fh = type < 0.5 ? 3.0 : type < 1.5 ? 3.8 : type < 2.5 ? 3.0 : 4.2;
      float ww = type < 0.5 ? 3.2 : type < 1.5 ? 1.7 : type < 2.5 ? 3.6 : 1.5;
      vec2 t = normalize(vec2(-N.z, N.x) + 1e-5);
      float face = floor(atan(N.z, N.x) * 2.5465 + 0.37);
      float u = dot(vWPos.xz, t) + seed * 31.0;
      vec2 cell = vec2(u / ww, v / fh), f = fract(cell), id = floor(cell);
      vec2 aa = fwidth(cell) * 1.2;
      float far = clamp(max(aa.x, aa.y) * 1.6 - 0.3, 0.0, 1.0);
      float upper = step(4.2, v) * step(v, H - 1.2);
      vec3 base = diffuseColor.rgb;
      vec3 glass = type > 3.5 ? vec3(0.30, 0.41, 0.52) : vec3(0.20, 0.25, 0.30);
      float frame = 0.0;
      vec2 wlo = vec2(0.0), whi = vec2(1.0);          // glazed opening inside a cell (for the interior parallax)
      bool balc = type > 1.5 && type < 2.5 && fract(seed * 13.71) > 0.35 && vFace.y < 0.5;   // seed-only so windows.js can match it
      if (type > 3.5) {
        // curtain wall: full-height glazing, mullions, floor bands
        wmask = upper;
        float mul = gridLine(cell.x, 0.035, aa.x) ;
        float slab = bandAA(f.y, -1.0, 0.1, aa.y);
        frame = max(mul, slab) * (1.0 - far * 0.7);
        glassK = 0.92; wlo = vec2(0.0, 0.1);
      } else if (type > 0.5 && type < 1.5) {
        // office: ribbon windows, spandrels, mullions
        wmask = bandAA(f.y, 0.3, 0.9, aa.y) * upper;
        frame = gridLine(cell.x, 0.04, aa.x) * wmask * (1.0 - far);
        glassK = 0.8; wlo = vec2(0.0, 0.3); whi = vec2(1.0, 0.9);
        base *= mix(0.92, 1.0, bandAA(f.y, 0.3, 0.9, aa.y));
      } else if (balc) {
        // apartment: balcony slab, railing, sliding doors, partition walls
        float slab = bandAA(f.y, -1.0, 0.1, aa.y);
        float rail = bandAA(f.y, 0.1, 0.42, aa.y);
        float door = bandAA(f.y, 0.42, 0.92, aa.y) * bandAA(f.x, 0.12, 0.88, aa.x);
        float part = gridLine(cell.x, 0.025, aa.x);
        wmask = door * upper;
        glassK = 0.6; wlo = vec2(0.12, 0.42); whi = vec2(0.88, 0.92);
        base = mix(base, vec3(0.93, 0.93, 0.91), (slab + part * 0.8) * upper * (1.0 - far * 0.5));
        base = mix(base, base * 0.82, rail * upper * (1.0 - far));
      } else {
        vec2 sz = type < 0.5 ? vec2(0.42, 0.45) : vec2(0.55, 0.5);
        vec2 lo = 0.5 - sz * 0.5, hi = 0.5 + sz * 0.5;
        vec2 m2 = smoothstep(lo - aa, lo + aa, f) * (1.0 - smoothstep(hi - aa, hi + aa, f));
        wmask = mix(m2.x * m2.y, sz.x * sz.y, far) * step(2.6, v) * step(v, H - 1.2);
        glassK = type < 0.5 ? 0.55 : 0.6;
        frame = (bandAA(f.y, hi.y, hi.y + 0.06, aa.y) * bandAA(f.x, lo.x - 0.05, hi.x + 0.05, aa.x)) * (1.0 - far) * step(2.6, v);
        wlo = lo; whi = hi;
        // stone sill under each opening, rain streaks washing down from its ends
        float sill = bandAA(f.y, lo.y - 0.055, lo.y, aa.y) * bandAA(f.x, lo.x - 0.07, hi.x + 0.07, aa.x) * step(2.6, v);
        base = mix(base, base * 1.12 + 0.05, sill * (1.0 - far));
        float under = step(f.y, lo.y - 0.055) * smoothstep(lo.y - 0.6, lo.y - 0.06, f.y);
        float ends = (1.0 - smoothstep(0.0, 0.05 + aa.x, abs(f.x - lo.x))) + (1.0 - smoothstep(0.0, 0.05 + aa.x, abs(f.x - hi.x)));
        base *= 1.0 - (0.05 + 0.07 * ends) * under * bandAA(f.x, lo.x - 0.05, hi.x + 0.05, aa.x) * (1.0 - far) * step(2.6, v) * (0.5 + hh(vec3(id, seed + 8.0)));
      }
      // ---- wall surface: cladding joints by building (fade out once they shrink below a pixel)
      {
        vec2 wq = vec2(u, v), fq = fwidth(wq);
        float fine = 1.0 - clamp(max(fq.x, fq.y) * 7.0 - 0.35, 0.0, 1.0);
        float mt = fract(seed * 3.71), j = 0.0, tone = 0.0;
        if (type < 0.5) {
          // houses: lap siding or ceramic board, horizontal courses
          float cy = v / (mt < 0.5 ? 0.21 : 0.455); j = gridLine(cy, 0.05, fwidth(cy) * 1.2);
          tone = hh(vec3(floor(u / 1.82), floor(cy), seed)) - 0.5;
        } else if (type > 3.5) {
          j = 0.0;
        } else if (mt < 0.38) {
          // tiled facade (Tokyo's 二丁掛 tiles): running bond, grout lines
          vec2 tc = vec2(u / 0.235, v / 0.07); tc.x += 0.5 * mod(floor(tc.y), 2.0);
          vec2 ft = fwidth(tc);
          j = max(gridLine(tc.x, 0.05, ft.x), gridLine(tc.y, 0.12, ft.y)) * (1.0 - clamp(max(ft.x, ft.y) * 3.0 - 0.6, 0.0, 1.0));
          tone = (hh(vec3(floor(tc), seed)) - 0.5) * (1.0 - clamp(max(ft.x, ft.y) * 3.0 - 0.6, 0.0, 1.0));
        } else if (mt < 0.56) {
          // precast / ALC panels: seams on bay and floor lines
          j = max(gridLine(cell.x, 0.014, aa.x), gridLine(cell.y - 0.06, 0.016, aa.y)) * (1.0 - far);
          tone = (hh(vec3(id, seed + 3.0)) - 0.5) * 0.6;
        } else if (mt < 0.70) {
          // metal panels: standing seams, a joint on each floor line, panels catching the light a little differently
          float px = u / 0.6; j = max(gridLine(px, 0.02, fwidth(px) * 1.2), gridLine(cell.y - 0.04, 0.012, aa.y) * (1.0 - far));
          tone = (hh(vec3(floor(px), id.y, seed)) - 0.5) * 0.7;
        } else if (mt < 0.84) {
          // sprayed finish (吹付): a fine grain, no joints but a movement joint per floor
          j = gridLine(cell.y - 0.05, 0.01, aa.y) * (1.0 - far) * 0.6;
          tone = (vn(wq * 9.0 + seed * 3.0) - 0.5) * 1.6 + (vn(wq * 31.0) - 0.5) * 0.8;
        } else {
          // fair-faced concrete: form panels with tie holes
          vec2 fc = vec2(u / 0.9, v / 0.6), ff = fract(fc);
          j = max(gridLine(fc.x, 0.008, fwidth(fc.x)), gridLine(fc.y, 0.01, fwidth(fc.y)));
          vec2 hp = vec2(abs(ff.x - 0.5) - 0.33, ff.y - 0.5) * vec2(0.9, 0.6);
          j += 2.0 * (1.0 - smoothstep(0.012, 0.022 + fq.x, length(hp))) * fine;
          tone = (hh(vec3(floor(fc), seed)) - 0.5) * 0.9;
        }
        base *= (1.0 - 0.13 * min(j, 1.0) * fine * (1.0 - wmask)) * (1.0 + 0.07 * tone * fine);
        // large-scale weathering: blotches, grime toward the street and under the coping
        float bl = vn(wq * vec2(0.09, 0.14) + seed * 17.0) * 0.6 + vn(wq * vec2(0.31, 0.5) + seed * 5.0) * 0.4;
        base *= (0.95 + 0.09 * bl) * (0.9 + 0.1 * smoothstep(0.0, 2.8, v)) * (1.0 - 0.05 * smoothstep(H - 3.0, H - 0.8, v) * step(v, H - 0.7));
      }
      // pilot zone: the face's own whole-number layout (corner piers, shop floor, parapet margin)
      if (vFace.y > 0.5) {
        float sF = dot(vWPos.xz, t);
        float Wd = max(0.5, vFace.y - 2.0 * vFace2.z);
        float lx = (sF - vFace.x - vFace2.z) / Wd * vFace.z, ly = (vWPos.y - vFace2.x) / vFace2.y;
        cell = vec2(lx, ly); f = fract(cell); id = floor(cell);
        aa = fwidth(cell) * 1.2; far = clamp(max(aa.x, aa.y) * 1.6 - 0.3, 0.0, 1.0);
        float inside = step(0.0, lx) * step(lx, vFace.z) * step(0.0, ly) * step(ly, vFace.w);
        float bm = mod(floor((vFace2.w + 0.5) / 100.0), 10.0);
        vec4 op = bm > 1.5 ? vec4(0.3, 0.02, 0.62, 0.7) : bm > 0.5 ? vec4(0.12, 0.03, 0.88, 0.8) : type < 0.5 ? vec4(0.25, 0.27, 0.75, 0.75) : type < 1.5 ? vec4(0.06, 0.28, 0.94, 0.88) : type > 3.5 ? vec4(0.03, 0.12, 0.97, 0.96) : vec4(0.2, 0.25, 0.8, 0.78);
        vec2 m2 = smoothstep(op.xy - aa, op.xy + aa, f) * (1.0 - smoothstep(op.zw - aa, op.zw + aa, f));
        wmask = m2.x * m2.y * inside; frame = 0.0; glassK = type > 3.5 ? 0.92 : 0.8;
        wlo = op.xy; whi = op.zw;
      }
      // ---- colour split within one building (survey: almost no Tokyo building is a single colour).
      if (type < 0.5) {
        // houses: a concrete footing, and often one storey in a second siding colour
        vec3 w0 = max(diffuseColor.rgb, vec3(0.05));
        float sH = hh(vec3(seed, 31.0, 2.0)), sH2 = hh(vec3(seed, 32.0, 4.0));
        if (sH < 0.5 && H > 5.2) {
          vec3 c2 = sH2 < 0.35 ? w0 * 0.66 : sH2 < 0.6 ? vec3(0.36, 0.30, 0.25) : sH2 < 0.8 ? vec3(0.86, 0.84, 0.79) : vec3(0.33, 0.36, 0.40);
          float up2 = smoothstep(2.86, 2.9, v);
          base = mix(base, base * (c2 / w0), sH < 0.25 ? up2 : 1.0 - up2);
        }
        base = mix(base, vec3(0.63, 0.63, 0.61), 1.0 - smoothstep(0.36, 0.4, v));
      }
      if (type > 0.5 && type < 3.5) {
        vec3 wall0 = max(diffuseColor.rgb, vec3(0.05));
        float sA = hh(vec3(seed, 21.0, 3.0)), sB = hh(vec3(seed, 22.0, 5.0)), sC = hh(vec3(seed, 23.0, 7.0));
        float lum = dot(wall0, vec3(0.3, 0.59, 0.11));
        vec3 acc = sB < 0.3 ? wall0 * 0.68 : sB < 0.5 ? wall0 * 1.14 + 0.06 : sB < 0.68 ? vec3(0.42, 0.31, 0.26) : sB < 0.84 ? vec3(0.30, 0.31, 0.33) : vec3(0.76, 0.71, 0.62);
        float dl = dot(acc, vec3(0.3, 0.59, 0.11)) - lum;
        if (abs(dl) < 0.09) acc *= lum > 0.45 ? 0.74 : 1.35;                 // keep it readable against the wall
        bool gridF = vFace.y > 0.5;
        float gcS = floor(vFace2.w + 0.5), gtS = mod(floor(gcS / 1000.0), 10.0), sD = hh(vec3(seed, 24.0, 9.0));
        // side and back walls (no street in front): plain painted render instead of the street finish, a rain pipe near one end
        bool backW = gridF && gtS < 0.5 && mod(gcS, 100.0) > 0.5 && sD < 0.65;
        if (backW) {
          vec3 plain = mix(vec3(0.70, 0.69, 0.66), vec3(0.80, 0.78, 0.73), fract(sD * 7.3)) * mix(0.8, 1.05, lum);
          base = mix(base, base * (plain / wall0), 0.75);
          float sM = dot(vWPos.xz, t) - vFace.x, pa = fwidth(sM) * 1.2;
          float pipe = (1.0 - smoothstep(0.045, 0.045 + pa, abs(sM - 0.55))) * step(1.6, vFace.y) * (1.0 - clamp(pa * 6.0 - 0.4, 0.0, 1.0));
          base = mix(base, vec3(0.52, 0.53, 0.53) * (0.75 + 0.25 * step(0.5, fract(vWPos.y / 1.8 + 0.03)) ), pipe * step(v, H - 0.8));
        }
        float bmS = gridF ? mod(floor((vFace2.w + 0.5) / 100.0), 10.0) : 0.0;
        if (gridF && bmS > 0.5 && !backW && sA < 0.6) {
          // マンション: the end piers of the balcony front in the second colour
          base = mix(base, base * (acc / wall0), 1.0 - step(0.0, cell.x) * step(cell.x, vFace.z));
        }
        if (!balc && !backW && bmS < 0.5 && sA < 0.55) {
          // spandrel bands (horizontal) or pier strips (vertical) in the second colour
          bool hz = sA < 0.3;
          float inX = bandAA(f.x, wlo.x, whi.x, aa.x), inY = bandAA(f.y, wlo.y, whi.y, aa.y);
          float m = hz ? 1.0 - inY : 1.0 - inX, avg = hz ? 1.0 - (whi.y - wlo.y) : 1.0 - (whi.x - wlo.x);
          float rowsM = gridF ? step(0.0, cell.y) * step(cell.y, vFace.w) * step(0.0, cell.x) * step(cell.x, vFace.z) : step(2.6, v) * step(v, H - 1.2);
          base = mix(base, base * (acc / wall0), mix(m, avg, far) * rowsM);
        }
        if (sC < 0.6 && !backW) {
          // ground floor in another finish: dark granite, a darker shade of the wall, brown tile or pale stone
          float gfM = gridF ? 1.0 - smoothstep(vFace2.x - 0.03, vFace2.x + 0.03, vWPos.y) : 1.0 - smoothstep(3.25, 3.31, v);
          vec3 pod = sC < 0.2 ? vec3(0.27, 0.27, 0.28) : sC < 0.4 ? wall0 * 0.62 : sC < 0.5 ? vec3(0.36, 0.27, 0.23) : vec3(0.74, 0.72, 0.68);
          base = mix(base, base * (pod / wall0), gfM);
        }
      }
      // windows recessed: darker head of the opening
      float head = 1.0 - 0.35 * smoothstep(0.75, 0.9, f.y) * (1.0 - far);
      // ---- glazing seen as a pane, not a paint colour (Namsan-style):
      // a room behind it that shifts with the view, and the sky / opposite skyline reflected in it
      vec3 Vw = normalize(cameraPosition - vWPos);
      float facing = clamp(dot(N, Vw), 0.0, 1.0);
      vec2 vt = vec2(dot(Vw, vec3(t.x, 0.0, t.y)), Vw.y) / max(0.3, facing);
      vec2 rr = f - vt * vec2(2.3 / ww, 2.3 / fh);                 // back wall 2.3 m behind the glass
      vec2 inr = smoothstep(wlo - aa, wlo + 0.02 + aa, rr) * (1.0 - smoothstep(whi - 0.02 - aa, whi + aa, rr));
      float back = inr.x * inr.y;
      float ceilK = step(whi.y, rr.y);
      vec3 room = mix(vec3(0.07, 0.085, 0.095), vec3(0.14, 0.13, 0.115), hh(vec3(id, seed + 5.0)));
      room *= mix(0.62, 1.0, back) * (1.0 + 0.25 * ceilK);
      vec3 Rw = reflect(-Vw, N);
      float sweep = dot(Rw, vec3(t.x, 0.0, t.y));
      float sky = 0.03 + 0.2 * hh(vec3(floor((u + sweep * 40.0) / 7.0), seed, 11.0)) * step(0.35, hh(vec3(floor((u + sweep * 40.0) / 7.0), seed, 12.0)));
      float up = smoothstep(sky - 0.015, sky + 0.015, Rw.y);
      vec3 refl = mix(uHor * vec3(0.42, 0.45, 0.5), mix(uHor, uZen, smoothstep(sky, 0.75, Rw.y)), up);
      refl += vec3(1.0, 0.93, 0.8) * pow(max(dot(Rw, normalize(uSunW + vec3(0.0, 1e-4, 0.0))), 0.0), 60.0) * 1.5 * up;
      float fres = 0.07 + 0.5 * pow(1.0 - facing, 3.0);
      float pane = 0.9 + 0.2 * hh(vec3(id, seed));
      glass = mix(room, glass, type > 3.5 ? 0.5 : 0.2) * pane;
      diffuseColor.rgb = mix(base, glass * head, wmask * glassK);
      wEm += refl * fres * pane * wmask * glassK * (1.0 - frame) * (1.0 - uNight) * (1.0 - far * 0.5) * 0.42;
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.82, 0.84, 0.85), frame * 0.75);
      // parapet coping
      diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 1.12 + 0.04, bandAA(v, H - 0.7, H + 1.0, 0.05));
      // ground floor: shopfronts and awnings (not for houses)
      float gcode = floor(vFace2.w + 0.5), gtC = mod(floor(gcode / 1000.0), 10.0);
      bool legacyGF = vFace.y < 0.5 || gtC > 8.5;
      float noBand = step(6.5, gtC) * step(gtC, 8.5); if (noBand > 0.5) gtC = gtC < 7.5 ? 1.0 : 3.0;   // signs v2 buildings: the fascia boxes carry the signs
      if (!legacyGF) {
        // stage 4 ground floor: per bay, on the face's own ground line -- shopfront, entrance, lobby glazing, shutter, piloti parking
        float gfH = mod(gcode, 100.0) / 10.0, entB = floor(gcode / 10000.0) - 1.0;
        float Wd = max(0.5, vFace.y - 2.0 * vFace2.z), lx = (dot(vWPos.xz, t) - vFace.x - vFace2.z) / Wd * vFace.z;
        float gy = (vWPos.y - (vFace2.x - gfH)) / max(gfH, 0.1);
        if (gfH > 0.5 && gy > 0.0 && gy < 1.0 && lx > 0.0 && lx < vFace.z) {
          float bay = floor(lx), fx = lx - bay, bw = Wd / vFace.z, yM = gy * gfH;
          float ax = fwidth(lx) * 1.2, ay = fwidth(yM) * 1.2, farG = clamp(ay * 6.0 - 0.3, 0.0, 1.0);
          float hb = hh(vec3(bay, seed, face + 3.0)), hc = hh(vec3(bay, seed, face + 7.0));
          float kind = gtC;                                                  // 0 wall, 1 shop, 2 lobby, 3 shutter, 4 piloti
          if (abs(bay - entB) < 0.5) kind = 5.0;                             // the building entrance
          else if (gtC > 2.5 && gtC < 3.5) kind = hb < 0.55 ? 3.0 : 1.0;
          else if (gtC > 1.5 && gtC < 2.5) kind = hb < 0.6 ? 6.0 : 0.0;      // lobby glazing or plain wall
          else if (gtC > 0.5 && gtC < 1.5 && hb < 0.14) kind = 3.0;          // the odd closed shop
          float pw = clamp(0.22 / bw, 0.03, 0.2), oT = gfH - 0.8;            // pier half-width, head of the opening (m)
          float mx = smoothstep(pw - ax, pw + ax, fx) * (1.0 - smoothstep(1.0 - pw - ax, 1.0 - pw + ax, fx));
          float my = 1.0 - smoothstep(oT - ay, oT + ay, yM);
          vec3 gc = diffuseColor.rgb; float gm = 0.0; vec3 ge = vec3(0.0);
          if (kind < 0.5) {
            // side and back walls: plinth course, a high window or a service door in some bays
            gc *= 1.0 - 0.12 * (1.0 - smoothstep(0.45 - ay, 0.45 + ay, yM));
            diffuseColor.rgb = gc;
            if (hb < 0.1) {
              gc = vec3(0.36, 0.35, 0.33) * (0.9 + 0.2 * hc);
              gm = smoothstep(0.32 - ax, 0.32 + ax, fx) * (1.0 - smoothstep(0.68 - ax, 0.68 + ax, fx)) * (1.0 - smoothstep(2.05 - ay, 2.05 + ay, yM)) * step(1.6, bw);
            } else if (hb < 0.6) {
              float wT = min(oT, 2.5);
              gc = vec3(0.13, 0.16, 0.18) * (0.85 + 0.3 * hc);
              gm = smoothstep(0.2 - ax, 0.2 + ax, fx) * (1.0 - smoothstep(0.8 - ax, 0.8 + ax, fx)) * smoothstep(1.3 - ay, 1.3 + ay, yM) * (1.0 - smoothstep(wT - ay, wT + ay, yM));
              ge = vec3(1.0, 0.86, 0.66) * 0.5 * step(0.35, hc);
            }
          } else if (kind < 1.5) {
            float riser = smoothstep(0.35 - ay, 0.35 + ay, yM);
            vec3 inner = mix(vec3(0.10, 0.12, 0.13), vec3(0.24, 0.21, 0.17), hc) * (0.75 + 0.5 * smoothstep(oT, 0.3, yM));
            float mull = 1.0 - smoothstep(0.0, 0.012 + ax, abs(fx - 0.5)) * step(2.6, bw) * (1.0 - farG);
            gc = mix(gc, inner * mull, riser); gm = mx * my;
            ge = vec3(1.0, 0.84, 0.62) * riser * (0.25 + 0.5 * hc) * step(0.25, hc) * (0.78 + 0.22 * step(0.5, fract(fx * 2.0 + hc * 3.0))) * mull;
            // sign band above the glass, in the shop's colour
            float sg = smoothstep(oT + 0.12 - ay, oT + 0.12 + ay, yM) * (1.0 - smoothstep(gfH - 0.16 - ay, gfH - 0.16 + ay, yM)) * mx * step(0.3, hb) * (1.0 - noBand);
            vec3 sc = hc < 0.2 ? vec3(0.16, 0.33, 0.26) : hc < 0.4 ? vec3(0.6, 0.17, 0.14) : hc < 0.6 ? vec3(0.17, 0.26, 0.45) : hc < 0.8 ? vec3(0.86, 0.83, 0.76) : vec3(0.16, 0.16, 0.17);
            diffuseColor.rgb = mix(diffuseColor.rgb, sc, sg);
          } else if (kind < 3.5 && kind > 2.5) {
            float rib = 0.5 + 0.5 * cos(yM * 78.5);
            gc = vec3(0.66, 0.67, 0.66) * (0.9 + 0.1 * hc) * (1.0 - 0.16 * rib * (1.0 - farG)) * (0.82 + 0.18 * smoothstep(0.0, 0.5, yM));
            gm = mx * my;
          } else if (kind < 4.5 && kind > 3.5) {
            gc = mix(vec3(0.16, 0.165, 0.17), vec3(0.035, 0.04, 0.045), smoothstep(0.0, 1.5, yM));   // open parking under the building
            gm = mx * my; ge = vec3(1.0, 0.95, 0.85) * 0.05 * smoothstep(oT, oT - 0.6, yM);
          } else if (kind < 5.5) {
            float dT = min(oT, 2.4), dx = smoothstep(0.17 - ax, 0.17 + ax, fx) * (1.0 - smoothstep(0.83 - ax, 0.83 + ax, fx));
            float leaf = 1.0 - (1.0 - smoothstep(0.0, 0.015 + ax, abs(fx - 0.5))) * (1.0 - farG);
            gc = mix(vec3(0.2, 0.25, 0.27), vec3(0.33, 0.3, 0.25), 0.5) * leaf * (0.8 + 0.4 * smoothstep(dT, 0.2, yM));
            gm = dx * (1.0 - smoothstep(dT - ay, dT + ay, yM));
            ge = vec3(1.0, 0.88, 0.7) * 0.75;
          } else {
            float sill2 = smoothstep(0.12 - ay, 0.12 + ay, yM);
            float mull = 1.0 - (1.0 - smoothstep(0.0, 0.012 + ax, abs(fx - 0.5))) * (1.0 - farG);
            gc = vec3(0.15, 0.19, 0.21) * mull * (0.8 + 0.4 * smoothstep(oT, 0.4, yM)); gm = mx * my * sill2;
            ge = vec3(1.0, 0.9, 0.75) * 0.4;
          }
          diffuseColor.rgb = mix(diffuseColor.rgb, gc, gm);
          wEm += ge * gm * uNight * 0.4 * mix(0.22, 1.0, smoothstep(0.15, 0.95, yM / max(oT, 0.5))) * (0.75 + 0.25 * hc);   // lit from the ceiling, falling off towards the floor
        }
      }
      float shop = step(0.5, type) * step(0.35, hh(vec3(seed, face, 2.0)));
      if (legacyGF && shop > 0.5 && v < 4.2) {
        float sf = bandAA(v, 0.35, 3.1, 0.04) * bandAA(fract(u / 6.0), 0.06, 0.94, fwidth(u / 6.0));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.16, 0.19, 0.21), sf * 0.9);
        float aw = bandAA(v, 3.15, 3.7, 0.04) * step(0.55, hh(vec3(seed, face, 5.0)));
        vec3 awc = vec3(0.7, 0.2, 0.18);
        float ac = hh(vec3(seed, face, 9.0));
        awc = ac < 0.25 ? vec3(0.18, 0.36, 0.28) : ac < 0.5 ? vec3(0.62, 0.17, 0.15) : ac < 0.75 ? vec3(0.2, 0.3, 0.5) : vec3(0.55, 0.45, 0.3);
        diffuseColor.rgb = mix(diffuseColor.rgb, mix(diffuseColor.rgb * 0.8, awc, 0.2), aw);   // signs v2 carries the colour now; this stays a plain canopy
        wEm += vec3(1.0, 0.82, 0.6) * sf * uNight * 0.34 * mix(0.45, 1.0, smoothstep(0.4, 3.0, v)) * (0.6 + 0.4 * hh(vec3(floor(u / 6.0), seed, 4.0))) * step(0.3, hh(vec3(floor(u / 6.0), seed, 1.0)));
        glassK = max(glassK, sf * 0.8); wmask = max(wmask, sf * 0.0);
      }
      bool office = (type > 0.5 && type < 1.5) || type > 3.5;
      // offices light up in zones (several bays of a floor), homes per window
      vec2 zid = office ? vec2(floor(id.x / (type > 3.5 ? 8.0 : 5.0)), id.y) : id;
      float r = hh(vec3(zid, seed * 97.0 + face));
      float r2 = hh(vec3(id, seed * 13.0 + face));
      float onN = step(1.0 - uLit * (office ? 0.55 : 0.42), r) * (office ? step(0.12, r2) : 1.0);
      float on = mix(onN, uLit * (office ? 0.5 : 0.42), far);
      // offices: cool fluorescent / LED with some warm floors; homes: warm, a few cooler
      vec3 lc = office ? mix(vec3(0.95, 0.93, 0.88), vec3(1.0, 0.8, 0.55), step(0.45, hh(vec3(id.yx, seed)))) : mix(vec3(1.0, 0.68, 0.38), vec3(1.0, 0.84, 0.64), step(0.7, r2));
      // inside a lit window: ceiling lights (brighter top), blinds / curtains on some, per-room brightness
      float inner = mix(0.42, 1.0, smoothstep(0.1, 0.95, f.y));
      float slatAA = 1.0 - clamp(fwidth(cell.y) * 30.0 - 0.15, 0.0, 1.0);
      float blind = step(0.6, hh(vec3(id, seed * 3.1 + face))) * (1.0 - far) * slatAA;
      float slats = mix(1.0, 0.5 + 0.5 * step(0.4, fract(f.y * 7.0)), blind * (office ? 1.0 : 0.0)) * mix(1.0, 0.62, blind * (office ? 0.0 : 1.0));
      float dim = 0.5 + 0.5 * r2;
      float near = onN * inner * slats * dim * (type > 3.5 ? 0.5 : 0.62) * mix(0.7, 1.0, back);
      // seen from afar the windows average out to a soft, dim glow (no grey sheets)
      wEm += lc * wmask * uNight * (1.0 - frame) * mix(near, on * 0.2, far);
      // unlit glazing still picks up some city glow at night
      wEm += vec3(0.012, 0.017, 0.026) * wmask * (1.0 - on) * uNight * step(0.5, type) * (1.0 - frame);
    }
    diffuseColor.rgb *= ao;
  }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n  roughnessFactor = mix(roughnessFactor, 0.3, wmask * glassK);')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n  metalnessFactor = mix(metalnessFactor, 0.35, wmask * glassK * step(3.5, vInfo.y));')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n  totalEmissiveRadiance += wEm;');
  };
  return mat;
}

function patchFoliage(mat, crown) {
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    const attrs = crown ? 'attribute float aAO; attribute vec3 aObj; varying float vAO; varying vec3 vObj;\n' : '';
    sh.vertexShader = attrs + 'varying float vLY; varying vec3 vWN;\n' + sh.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
      vLY = position.y;
      ${crown ? 'vAO = aAO; vObj = aObj;' : ''}
      vec3 nn = objectNormal;
      #ifdef USE_INSTANCING
        nn = mat3(instanceMatrix) * nn;
      #endif
      vWN = normalize(nn);`);
    sh.fragmentShader = 'uniform float uSnow, uRT; varying float vLY; varying vec3 vWN;\n' + (crown ? `varying float vAO; varying vec3 vObj;
float lh(vec3 p){ return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
float lnoise(vec3 p){ vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(lh(i), lh(i + vec3(1,0,0)), f.x), mix(lh(i + vec3(0,1,0)), lh(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(lh(i + vec3(0,0,1)), lh(i + vec3(1,0,1)), f.x), mix(lh(i + vec3(0,1,1)), lh(i + vec3(1,1,1)), f.x), f.y), f.z); }
` : '') + sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
      ${crown ? `
      float lf = lnoise(vObj * 2.2) * 0.6 + lnoise(vObj * 5.3) * 0.4;     // leaf clusters
      diffuseColor.rgb *= vAO * (0.68 + 0.5 * smoothstep(0.25, 0.85, lf));
      diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.04, 1.06, 0.9), smoothstep(0.55, 0.95, lf) * 0.3); // sunlit leaf tips` :
      'diffuseColor.rgb *= mix(0.62, 1.08, smoothstep(0.25, 1.0, vLY));'}
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.93, 0.95, 0.97), uSnow * smoothstep(0.35, 0.8, vWN.y) * 0.85);`);
  };
  return mat;
}

function patchTower(mat) {
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = 'attribute float aBand; varying float vBand; varying float vWY; varying vec3 vTN;\n' + sh.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
      vBand = aBand;
      vec3 tn = objectNormal;
      #ifdef USE_INSTANCING
        tn = mat3(instanceMatrix) * tn;
      #endif
      vTN = normalize(mat3(modelMatrix) * tn);
      vec4 tw = vec4(transformed, 1.0);
      #ifdef USE_INSTANCING
        tw = instanceMatrix * tw;
      #endif
      vWY = (modelMatrix * tw).y;`);
    sh.fragmentShader = `uniform float uNight, uMode, uGlow, uTime, uTB; varying float vBand; varying float vWY; varying vec3 vTN;
vec3 veil(float y, float t){
  float k = floor((y - 30.0) / 30.0 + t * 0.25);
  float h = fract(k * 0.1428);
  vec3 c = clamp(abs(mod(h * 6.0 + vec3(0.0, 4.0, 2.0), 6.0) - 3.0) - 1.0, 0.0, 1.0);
  return mix(vec3(1.0), c, 0.85);
}
` + sh.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
  // Landmark Light: sodium floodlights at the foot and on the decks aim up the lattice, so members facing
  // down/outward catch the most light, brightest low on the legs and just under the two decks
  float ty = vWY - uTB;
  vec3 tn = normalize(vTN);
  float down = clamp(0.45 - tn.y * 0.75, 0.0, 1.0);
  float side = clamp(1.0 - abs(tn.y), 0.0, 1.0);
  float foot = 1.0 - smoothstep(0.0, 70.0, ty);
  float decks = exp(-pow((ty - 140.0) / 16.0, 2.0)) + 0.8 * exp(-pow((ty - 240.0) / 12.0, 2.0));
  float fall = mix(0.6, 1.0, foot) * (1.0 - 0.35 * smoothstep(150.0, 230.0, ty)) + 0.55 * decks;
  vec3 core = vec3(1.0, 0.33, 0.05), hot = vec3(1.0, 0.66, 0.32);
  vec3 lm = mix(core, hot, clamp(0.35 * foot + 0.55 * decks + 0.2 * down, 0.0, 1.0)) * (0.28 + 0.55 * down + 0.25 * side) * fall;
  lm = mix(lm, lm * vec3(0.95, 1.25, 1.6), vBand * 0.7);                 // white paint bands read pale gold
  lm *= 1.0 + 0.6 * smoothstep(300.0, 330.0, ty);                       // antenna tip
  vec3 dv = veil(vWY, uTime) * 0.75 * (0.45 + 0.55 * down);
  vec3 g = uMode < 0.5 ? lm : dv;
  totalEmissiveRadiance += g * uNight * uGlow * 1.05;`);
  };
  return mat;
}

// ---------------------------------------------------------------- height-field ambient occlusion (Namsan-style)
// One top-down render of everything that stands on the ground gives a 1 m height map; every surface then
// compares its own height with its neighbourhood (6 directions × 2 radii), so alleys, courtyards, wall feet
// and rooftop clutter darken together — roads and footways included, which the painted contact AO missed.
const HAOU = { uHM: { value: null }, uHMMat: { value: new THREE.Matrix4() }, uHMOn: { value: 0 } };
const HAO_GLSL = `uniform sampler2D uHM; uniform mat4 uHMMat; uniform float uHMOn;
float hmAt(vec3 p){ vec4 c = uHMMat * vec4(p, 1.0); return texture2D(uHM, c.xy * 0.5 + 0.5).r; }
float hmDim(vec3 p, vec2 o, float r){ return clamp((hmAt(p + vec3(o.x, 0.0, o.y)) - p.y) / r * 0.85 - 0.035, 0.0, 1.0); }
float heightAO(vec3 p, vec3 n){
  if (uHMOn < 0.5) return 1.0;
  vec3 q = p + vec3(n.x, 0.0, n.z) * 1.3;
  float v = 0.0;
  for (int i = 0; i < 6; i++) {
    float a = float(i) * 1.04719 + 0.34; vec2 d = vec2(sin(a), cos(a)), e = d.yx;
    v += hmDim(q, d * 5.4, 7.0) * 0.64 * max(0.0, 1.0 + dot(d, n.xz) * 0.48) + hmDim(q, e * 14.0, 18.0) * 0.36 * max(0.0, 1.0 + dot(e, n.xz) * 0.48);
  }
  return clamp(1.0 - v * 0.094, 0.48, 1.0);
}`;
const _defKey = THREE.Material.prototype.customProgramCacheKey, _defOBC = THREE.Material.prototype.onBeforeCompile;
function addHAO(mat, strength = 1) {
  if (!mat || mat.userData.hao || !(mat.isMeshStandardMaterial || mat.isMeshLambertMaterial || mat.isMeshPhongMaterial) || mat.transparent || mat.blending !== THREE.NormalBlending) return;
  mat.userData.hao = true;
  const base = mat.onBeforeCompile !== _defOBC ? mat.onBeforeCompile : null;
  const key = (mat.customProgramCacheKey !== _defKey ? mat.customProgramCacheKey() : base ? base.toString() : '') + '|hao' + strength;
  mat.customProgramCacheKey = () => key;
  mat.onBeforeCompile = (sh, r) => {
    if (base) base.call(mat, sh, r);
    Object.assign(sh.uniforms, HAOU);
    sh.vertexShader = 'varying vec3 vHaoP; varying vec3 vHaoN;\n' + sh.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
  { vec4 hp = vec4(transformed, 1.0); vec3 hn = objectNormal;
  #ifdef USE_INSTANCING
    hp = instanceMatrix * hp; hn = mat3(instanceMatrix) * hn;
  #endif
    hp = modelMatrix * hp; vHaoP = hp.xyz; vHaoN = mat3(modelMatrix) * hn; }`);
    sh.fragmentShader = 'varying vec3 vHaoP; varying vec3 vHaoN;\n' + HAO_GLSL + '\n' + sh.fragmentShader.replace('#include <aomap_fragment>', `#include <aomap_fragment>
  { vec3 hn = dot(vHaoN, vHaoN) > 1e-8 ? normalize(vHaoN) : vec3(0.0, 1.0, 0.0);
    float hao = mix(1.0, heightAO(vHaoP, hn), ${strength.toFixed(2)});
    reflectedLight.indirectDiffuse *= hao; reflectedLight.indirectSpecular *= hao;
    reflectedLight.directDiffuse *= 0.5 + 0.5 * hao; }`);
  };
  mat.needsUpdate = true;
}
function haoTree(root, strength) {
  if (root) root.traverse((o) => { if (o.isMesh) for (const m of [].concat(o.material)) addHAO(m, strength); });
}
function buildHeightField(roots) {
  const S = coarse ? 1024 : 2048;
  const rt = new THREE.WebGLRenderTarget(S, S, { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
  const cam = new THREE.OrthographicCamera(-W.HALF, W.HALF, W.HALF, -W.HALF, 1, 4000);
  cam.position.set(0, 2000, 0); cam.up.set(0, 0, -1); cam.lookAt(0, 0, 0); cam.updateMatrixWorld();
  const mat = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    vertexShader: `varying float vY; void main(){ vec4 p = vec4(position, 1.0);
  #ifdef USE_INSTANCING
    p = instanceMatrix * p;
  #endif
    p = modelMatrix * p; vY = p.y; gl_Position = projectionMatrix * viewMatrix * p; }`,
    fragmentShader: 'varying float vY; void main(){ gl_FragColor = vec4(vY, 0.0, 0.0, 1.0); }',
  });
  const keep = new Set(); for (const r of roots) if (r) r.traverse((o) => keep.add(o));
  const hidden = [];
  scene.traverse((o) => { if ((o.isMesh || o.isLine || o.isPoints || o.isSprite) && o.visible && !keep.has(o)) { o.visible = false; hidden.push(o); } });
  const bg = scene.background, sky = skyDome.visible, au = renderer.shadowMap.autoUpdate;
  scene.background = null; scene.overrideMaterial = mat; skyDome.visible = false; renderer.shadowMap.autoUpdate = false;
  const prevRT = renderer.getRenderTarget(), cc = renderer.getClearColor(new THREE.Color()), ca = renderer.getClearAlpha();
  renderer.setRenderTarget(rt); renderer.setClearColor(0x000000, 1); renderer.clear(); renderer.render(scene, cam);
  renderer.setRenderTarget(prevRT); renderer.setClearColor(cc, ca);
  scene.background = bg; scene.overrideMaterial = null; skyDome.visible = sky; renderer.shadowMap.autoUpdate = au; renderer.shadowMap.needsUpdate = true;
  for (const o of hidden) o.visible = true;
  mat.dispose();
  HAOU.uHM.value = rt.texture;
  HAOU.uHMMat.value.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
  HAOU.uHMOn.value = 1;
}

// ---------------------------------------------------------------- streets painted from a distance field (Namsan-style)
const ROADU = { uLotC: { value: new THREE.Color() }, uApron: { value: new THREE.Color() }, uRT: { value: 1 / 2048 }, uOpen: { value: null }, uYard: { value: new THREE.Color() }, uWood: { value: new THREE.Color() }, uLot: { value: null }, uPath: { value: new THREE.Color('#d9cdb4') }, uRoad: { value: null }, uAsph: { value: new THREE.Color('#55585d') }, uSide: { value: new THREE.Color('#c2bcb1') }, uSnow: { value: 0 } };
const STREET_GLSL = `
  {
    vec2 P = vec2(vGP.x, -vGP.z);
    vec2 ruv = (P + 1000.0) / 2000.0;
    vec4 R = texture2D(uRoad, ruv);
    float d = (R.r * 255.0 - 128.0) / 16.0;          // signed distance to the carriageway edge (m)
    if (d < 7.0) {
      float sw = R.b * 255.0 / 20.0, join = R.a, d2 = (R.g * 255.0 - 128.0) / 16.0;
      float px = length(fwidth(P));                    // metres per pixel
      float aa = clamp(px * 0.75, 0.015, 1.2);
      float detail = 1.0 - smoothstep(0.08, 0.45, px), close = 1.0 - smoothstep(0.03, 0.14, px);
      // street direction from the field gradient (quantised so pavers stay straight along a street)
      float t1 = uRT;
      vec2 g = vec2(texture2D(uRoad, ruv + vec2(t1, 0.0)).r - texture2D(uRoad, ruv - vec2(t1, 0.0)).r, texture2D(uRoad, ruv + vec2(0.0, t1)).r - texture2D(uRoad, ruv - vec2(0.0, t1)).r);
      float ang = floor(atan(g.y, g.x + 1e-6) / 0.0981748 + 0.5) * 0.0981748;
      vec2 nrm = vec2(cos(ang), sin(ang)), tng = vec2(-nrm.y, nrm.x);
      float along = dot(P, tng);
      float e = -d;                                    // depth into the road from its edge
      // ---- asphalt
      vec3 asph = uAsph;
      float grain = ((gn(P * 9.0) - 0.5) * 0.10 + (gn(P * 31.0) - 0.5) * 0.08) * close;
      float speck = smoothstep(0.82, 0.9, gn(P * 26.0 + 3.1)) * 0.12 * close;
      float mid = (gn(P * 0.45) * 0.6 + gn(P * 0.9 + 4.0) * 0.4 - 0.5) * 0.16;
      float big = (gn(P * 0.06 + 11.0) - 0.5) * 0.18;
      float lum = 1.0 + grain + speck + mid + big;
      float lp = fract((e + 0.2) / 3.25);
      float track = (1.0 - smoothstep(0.05, 0.14, abs(lp - 0.27))) + (1.0 - smoothstep(0.05, 0.14, abs(lp - 0.73)));
      lum *= 1.0 - 0.07 * track * (1.0 - join) * step(0.9, e);
      lum = mix(lum, lum * 0.82, smoothstep(0.70, 0.72, gn(P * 0.09 + 5.3)));
      float cr = abs(gn(P * 0.55 + 1.7) - 0.5);
      lum *= 1.0 - 0.09 * (1.0 - smoothstep(0.002, 0.006 + aa * 0.02, cr)) * close * step(0.68, gn(P * 0.05));
      lum *= mix(1.0, 0.93, join);                     // junction boxes read a shade darker, like Namsan
      asph *= lum;
      // ---- concrete gutter along every kerb (Tokyo L-gutter), with joints
      float gut = 1.0 - smoothstep(0.38 - aa, 0.42 + aa, e);
      vec3 conc = vec3(0.47, 0.465, 0.45) * (0.94 + 0.12 * gn(P * 3.0)) * (1.0 - 0.25 * (1.0 - smoothstep(0.01, 0.03 + aa * 0.2, abs(fract(along / 0.6) - 0.5) * 0.6 - 0.28)) * detail);
      asph = mix(asph, conc, gut * (1.0 - join * 0.7));
      // drain grates in the gutter every ~17 m
      float gr2 = step(abs(fract(along / 17.0 + 0.31) - 0.5) * 17.0, 0.45) * (1.0 - smoothstep(0.06, 0.1, abs(e - 0.22))) * (1.0 - join);
      asph = mix(asph, vec3(0.06, 0.065, 0.07) * (0.8 + 0.5 * step(0.5, fract(along * 12.0))), gr2 * 0.9 * detail);
      // shadow line under a raised kerb
      float hasKerb = step(0.2, sw);
      asph *= 1.0 - 0.32 * hasKerb * (1.0 - smoothstep(0.0, 0.07 + aa * 0.3, e)) * step(0.0, e);
      // ---- kerbstone, footway blocks, tactile strip
      vec3 walk = diffuseColor.rgb;
      if (sw > 0.2) {
        float kerb = 1.0 - smoothstep(0.18 - aa, 0.2 + aa, d);
        vec3 ks = vec3(0.62, 0.61, 0.58) * (0.93 + 0.1 * gn(P * 1.4)) * (1.0 + 0.18 * (1.0 - smoothstep(0.0, 0.035 + aa * 0.2, d)));
        vec2 tb = vec2(along, d) / 0.3;
        vec2 f = fract(tb), id = floor(tb);
        vec2 fw2 = fwidth(tb);
        float jn = max(1.0 - smoothstep(0.0, 0.05 + fw2.x, min(f.x, 1.0 - f.x)), 1.0 - smoothstep(0.0, 0.05 + fw2.y, min(f.y, 1.0 - f.y))) * detail;
        vec3 pav = uSide * (0.93 + 0.12 * fract(sin(dot(id, vec2(12.9898, 78.233))) * 43758.5453)) * (1.0 + (gn(P * 0.35) - 0.5) * 0.18) * (1.0 - 0.28 * jn);
        float tc = sw * 0.62, tact = (1.0 - smoothstep(0.14 - aa, 0.16 + aa, abs(d - tc))) * step(2.5, sw) * step(sw + 2.5, d2);   // no guide strip in islands / medians
        vec3 tcol = vec3(0.62, 0.48, 0.13) * (1.0 - 0.25 * step(0.55, length(fract(vec2(along, d) / 0.075) - 0.5) * 2.0) * close);
        pav = mix(pav, tcol, tact);
        float onWalk = 1.0 - smoothstep(sw - aa, sw + aa, d);
        walk = mix(walk, mix(pav, ks, kerb), onWalk);
      }
      vec3 st = mix(walk, asph, 1.0 - smoothstep(-aa, aa, d));
      // winter: carriageways are ploughed (wet, darker, slush along the kerb); footways keep a snow cover
      float onRoad = 1.0 - smoothstep(-aa, aa, d);
      float slush = (1.0 - smoothstep(0.2, 1.1, e)) * onRoad;
      st = mix(st, st * 0.82, uSnow * onRoad);
      st = mix(st, vec3(0.86, 0.88, 0.9), uSnow * ((1.0 - onRoad) * (0.5 + 0.3 * gn(P * 0.8)) + slush * (0.35 + 0.4 * gn(P * 1.7))));
      diffuseColor.rgb = st;
    }
  }`;

// ---------------------------------------------------------------- terrain + plinth
function buildTerrain(tex) {
  // Tiled terrain with levels of detail: 125 m tiles, each built on demand at 2.5 / 5 / 12.5 m cells. The fine
  // level is only used where a cell is larger than about a pixel, and off-screen tiles are frustum-culled.
  // Normals come from the height field itself (no lighting seams); a skirt hides cracks between levels.
  const N = W.gridSegments(), TC = 50, cellM = (2 * W.HALF) / N, STEPS = [1, 2, 5];
  const tileGeo = (ti, tj, step) => {
    const m = TC / step, pos = [], nor = [], uv = [], ind = [], dropY = step === 1 ? 0.5 : step === 2 ? 1.2 : 3;
    const push = (i, j, drop) => {
      const x = (ti + i) * cellM - W.HALF, n = (tj + j) * cellM - W.HALF, e = 1.25;
      const nx = W.height(x - e, n) - W.height(x + e, n), nn = W.height(x, n - e) - W.height(x, n + e), l = Math.hypot(nx, 2 * e, nn);
      pos.push(x, W.height(x, n) - drop, -n); nor.push(nx / l, (2 * e) / l, -nn / l); uv.push((x + W.HALF) / (2 * W.HALF), (n + W.HALF) / (2 * W.HALF));
      return pos.length / 3 - 1;
    };
    for (let j = 0; j <= m; j++) for (let i = 0; i <= m; i++) push(i * step, j * step, 0);
    const V = (i, j) => j * (m + 1) + i;
    for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) ind.push(V(i, j), V(i + 1, j), V(i, j + 1), V(i + 1, j), V(i + 1, j + 1), V(i, j + 1));
    const edge = (list) => { for (let k = 0; k < list.length - 1; k++) { const [ia, ja] = list[k], [ib, jb] = list[k + 1], a = V(ia, ja), b = V(ib, jb), c = push(ia * step, ja * step, dropY), d = push(ib * step, jb * step, dropY); ind.push(a, b, c, b, d, c, a, c, b, b, c, d); } };
    const L = Array.from({ length: m + 1 }, (_, k) => k);
    edge(L.map((k) => [k, 0])); edge(L.map((k) => [k, m])); edge(L.map((k) => [0, k])); edge(L.map((k) => [m, k]));
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(ind); g.computeBoundingSphere(); g.computeBoundingBox();
    return g;
  };
  const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.95, metalness: 0 });
  // fine, non-repeating ground grain in world space (the texture is ~0.5 m/px)
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, ROADU);
    sh.vertexShader = 'varying vec3 vGP;\n' + sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n  vGP = position;');
    sh.fragmentShader = `varying vec3 vGP;
uniform sampler2D uRoad, uLot, uOpen; uniform vec3 uAsph, uSide, uPath, uYard, uWood, uLotC, uApron; uniform float uSnow, uRT;
float gh(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float gn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(gh(i), gh(i + vec2(1, 0)), f.x), mix(gh(i + vec2(0, 1)), gh(i + vec2(1, 1)), f.x), f.y); }
` + sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
  float gLawn = 0.0, gPark = 0.0;
  {
    // lawns and shrub patches on unbuilt land: thresholded growth field -> clean outline at any zoom
    vec2 ouv = (vec2(vGP.x, -vGP.z) + 1000.0) / 2000.0;
    vec4 O = texture2D(uOpen, ouv);
    float of = (O.r * 255.0 - 128.0) / 255.0;
    float lawn = clamp((of - 0.1) / max(fwidth(of), 1e-5) + 0.5, 0.0, 1.0) * step(0.5, O.a);   // always about a pixel wide
    gLawn = lawn; gPark = O.b;
    vec3 lc = mix(uYard, uWood, O.g) * (0.9 + 0.2 * gn(vGP.xz * 0.21 + 7.0));
    diffuseColor.rgb = mix(diffuseColor.rgb, lc, lawn * 0.92);
  }
  {
    vec2 q = vGP.xz;
    float gr = gn(q * 1.7) * 0.5 + gn(q * 4.3) * 0.3 + gn(q * 11.0) * 0.2;
    float green = smoothstep(0.02, 0.12, diffuseColor.g - diffuseColor.r);   // grass reads as tufts, paving as speckle
    diffuseColor.rgb *= 1.0 + (gr - 0.5) * mix(0.16, 0.42, green);
    // close-up: grass blades / gravel speckle and dry-vs-lush patches (fade with distance)
    vec2 fw = fwidth(q); float near = 1.0 - clamp(max(fw.x, fw.y) * 6.0 - 0.15, 0.0, 1.0);
    float bl = gn(q * 23.0) * 0.55 + gn(q * 57.0) * 0.45;
    diffuseColor.rgb *= 1.0 + (bl - 0.5) * mix(0.22, 0.55, green) * near;
    float hp = gn(q * 0.3 + 3.0);
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.1, 1.04, 0.8), green * smoothstep(0.58, 0.82, hp) * 0.55);
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.82, 0.92, 0.8), green * smoothstep(0.42, 0.18, hp) * 0.45);
  }
  ${LOT_GLSL}
  ${STREET_GLSL}`);
  };
  const grp = new THREE.Group(), tl = [];
  for (let tj = 0; tj < N; tj += TC) for (let ti = 0; ti < N; ti += TC) {
    const mesh = new THREE.Mesh(tileGeo(ti, tj, 5), mat); mesh.receiveShadow = true; grp.add(mesh);
    tl.push({ mesh, ti, tj, geos: { 5: mesh.geometry }, cur: 5, cx: (ti + TC / 2) * cellM - W.HALF, cz: -((tj + TC / 2) * cellM - W.HALF) });
  }
  const tilesG = new THREE.Group(); for (const c of grp.children.slice()) tilesG.add(c);
  const far = new THREE.Mesh(mergeGeometries(tl.map((t) => t.geos[5])), mat); far.receiveShadow = true; far.visible = false;
  grp.add(tilesG, far);
  grp.material = mat;
  // mpp: metres per pixel (map view) or 0 with an eye position (walk / eye view: by distance)
  grp.userData.lod = (mpp, ex, ez) => {
    let ch = false;
    const allFar = mpp >= 1.1;
    if (far.visible !== allFar) { far.visible = allFar; tilesG.visible = !allFar; ch = true; }
    if (allFar) return ch;
    for (const t of tl) {
      let st;
      if (mpp > 0) st = mpp < 0.45 ? 1 : mpp < 1.1 ? 2 : 5;
      else { const d = Math.hypot(t.cx - ex, t.cz - ez); st = d < 320 ? 1 : d < 700 ? 2 : 5; }
      if (st === t.cur) continue;
      t.mesh.geometry = t.geos[st] || (t.geos[st] = tileGeo(t.ti, t.tj, st)); t.cur = st; ch = true;
    }
    return ch;
  };
  // picking and the height-field bake always use the fine level
  grp.userData.fine = (st = 1) => { far.visible = false; tilesG.visible = true; for (const t of tl) { t.mesh.geometry = t.geos[st] || (t.geos[st] = tileGeo(t.ti, t.tj, st)); t.cur = st; } };
  return grp;
}
function buildPlinth() {
  const bottom = -70;
  const strata = W.makeCanvas(4, 256), g = strata.getContext('2d');
  const bands = [['#5c4634', 6], ['#8a6a4a', 18], ['#b08b5e', 26], ['#9b7a55', 14], ['#c6a476', 30], ['#a8875f', 22], ['#8f7253', 30], ['#b49468', 40], ['#7c624a', 70]];
  let y = 0;
  for (const [c, h] of bands) { g.fillStyle = c; g.fillRect(0, y, 4, h); y += h; }
  const tex = new THREE.CanvasTexture(strata); tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.LinearFilter;
  const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 1 });
  const grp = new THREE.Group();
  const H = W.HALF, step = 10;
  const edges = [
    (t) => [-H + t, -H], (t) => [H, -H + t], (t) => [H - t, H], (t) => [-H, H - t],
  ];
  const top = 50 * W.VEX;
  for (const e of edges) {
    const pos = [], uv = [], idx = [];
    const cnt = (2 * H) / step;
    for (let i = 0; i <= cnt; i++) {
      const [x, n] = e(i * step);
      const h = W.height(x, n);
      pos.push(x, h, -n, x, bottom, -n);
      uv.push(0.5, 0.002, 0.5, 0.998);
      if (i < cnt) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx); geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, mat);
    m.material.side = THREE.DoubleSide;
    grp.add(m);
  }
  // fix uv: texture runs top(0)->bottom(1) so flip v mapping
  tex.flipY = false;
  const btm = new THREE.Mesh(new THREE.PlaneGeometry(2 * H, 2 * H).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#5b4a3a' }));
  btm.position.y = bottom; grp.add(btm);
  return grp;
}

// ---------------------------------------------------------------- FootTown
// Abstracted from photos / Wikipedia: 5-storey podium under the legs (building area ~4,470 m2),
// dark-brown facade since the 2005 renewal, glazed 1F with the main entrance and ticketing,
// 2F entrance straight from the car park, open roof square with the open-air stairs to the
// Main Deck, the elevator hall around the central shaft, and a sports court.
const FT_MATS = [];
function facadeTex(kind) {
  const cv = W.makeCanvas(128, 128), g = cv.getContext('2d');
  if (kind === 'upper') {
    g.fillStyle = '#5b4132'; g.fillRect(0, 0, 128, 128);                     // dark-brown spandrel
    g.fillStyle = '#4a3428'; g.fillRect(0, 0, 128, 10);                      // floor-edge shadow line
    const gl = g.createLinearGradient(0, 44, 0, 112); gl.addColorStop(0, '#41566a'); gl.addColorStop(1, '#22303c');
    g.fillStyle = gl; g.fillRect(0, 46, 128, 64);                            // ribbon window
    g.fillStyle = '#3b2a20'; for (let x = 0; x < 128; x += 32) g.fillRect(x, 46, 3, 64);   // mullions
    g.fillStyle = 'rgba(255,255,255,0.10)'; g.fillRect(0, 48, 128, 8);
  } else if (kind === 'ground') {
    g.fillStyle = '#d9d6cf'; g.fillRect(0, 0, 128, 128);                     // light frame
    const gl = g.createLinearGradient(0, 10, 0, 128); gl.addColorStop(0, '#5f7487'); gl.addColorStop(1, '#2b3946');
    g.fillStyle = gl; g.fillRect(4, 14, 120, 114);                           // storefront glass
    g.fillStyle = '#d9d6cf'; for (let x = 0; x < 128; x += 42) g.fillRect(x, 14, 4, 114);
    g.fillRect(0, 60, 128, 3);
  } else {                                                                   // night emissive mask
    g.fillStyle = '#000'; g.fillRect(0, 0, 128, 128);
    g.fillStyle = '#ffd9a0'; g.fillRect(0, 46, 128, 64);
    g.fillStyle = '#000'; for (let x = 0; x < 128; x += 32) g.fillRect(x, 46, 3, 64);
  }
  const t = new THREE.CanvasTexture(cv); t.colorSpace = kind === 'emit' ? THREE.NoColorSpace : THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
  return t;
}
// prism from a CCW (x, z) outline with UVs in metres / (uScale, vScale); optional top cap
function prismUV(pts, y0, y1, us, vs, cap) {
  const pos = [], uv = [];
  let run = 0;
  for (let i = 0; i < pts.length; i++) {
    const [ax, az] = pts[i], [bx, bz] = pts[(i + 1) % pts.length], L = Math.hypot(bx - ax, bz - az);
    const u0 = run / us, u1 = (run + L) / us, v0 = 0, v1 = (y1 - y0) / vs;
    const A = [ax, y0, az], B = [bx, y0, bz], C = [bx, y1, bz], D = [ax, y1, az];
    for (const [p, q] of [[A, [u0, v0]], [B, [u1, v0]], [C, [u1, v1]], [A, [u0, v0]], [C, [u1, v1]], [D, [u0, v1]]]) { pos.push(...p); uv.push(...q); }
    run += L;
  }
  if (cap) {
    const tri = THREE.ShapeUtils.triangulateShape(pts.map(([x, z]) => new THREE.Vector2(x, -z)), []);
    for (const f of tri) for (const k of [f[0], f[1], f[2]]) { pos.push(pts[k][0], y1, pts[k][1]); uv.push(0, 0); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  return g;
}
const octo = (hx, hz, c) => [[-hx + c, hz], [hx - c, hz], [hx, hz - c], [hx, -hz + c], [hx - c, -hz], [-hx + c, -hz], [-hx, -hz + c], [-hx, hz - c]];
function buildFootTown(y0) {
  const grp = new THREE.Group();
  const add = (geo, mat, cast = true) => { const m = new THREE.Mesh(geo, mat); m.castShadow = cast; m.receiveShadow = true; grp.add(m); return m; };
  const H1 = 5.6, HF = 4.5, NF = 4, TOP = H1 + 0.5 + NF * HF;               // 1F + slab + 2F..5F
  const base = y0 - 4;                                                       // sunk into the slope
  const outline = octo(32, 32, 7);
  // 1F storefront (recessed) + foundation plinth
  const gTex = facadeTex('ground');
  const glass1 = new THREE.MeshStandardMaterial({ map: gTex, roughness: 0.25, metalness: 0.3, emissive: '#ffd9a0', emissiveIntensity: 0 });
  add(prismUV(octo(30.8, 30.8, 6.6), base, y0 + H1, 6, H1 + 4, false), glass1);
  // continuous canopy slab over 1F (white), deeper over the main entrance (+x)
  const white = new THREE.MeshStandardMaterial({ color: '#ecebe6', roughness: 0.7 });
  add(prismUV(octo(33.5, 33.5, 7.6), y0 + H1, y0 + H1 + 0.55, 10, 1, true), white);
  // upper floors: dark-brown spandrels with ribbon windows
  const uTex = facadeTex('upper'), eTex = facadeTex('emit');
  const upper = new THREE.MeshStandardMaterial({ map: uTex, roughness: 0.55, metalness: 0.15, emissiveMap: eTex, emissive: '#ffffff', emissiveIntensity: 0 });
  add(prismUV(outline, y0 + H1 + 0.55, y0 + TOP, 6, HF, false), upper);
  // roof slab + parapet
  const roofMat = new THREE.MeshStandardMaterial({ color: '#b9b6ae', roughness: 0.9 });
  add(prismUV(outline, y0 + TOP - 0.3, y0 + TOP, 10, 1, true), roofMat, false);
  const par = new THREE.MeshStandardMaterial({ color: '#4d3729', roughness: 0.7 });
  add(prismUV(outline, y0 + TOP, y0 + TOP + 1.1, 10, 1, false), par);
  add(prismUV(octo(31.6, 31.6, 6.8).reverse(), y0 + TOP, y0 + TOP + 1.1, 10, 1, false), par);
  // main entrance on +x: glass atrium box, signage fascia, deep canopy
  const atr = new THREE.Mesh(new THREE.BoxGeometry(4, H1 + 2.5, 22), new THREE.MeshStandardMaterial({ color: '#7f97ab', roughness: 0.22, metalness: 0.6, emissive: '#ffd9a0', emissiveIntensity: 0 }));
  atr.position.set(33, y0 + (H1 + 2.5) / 2, 0); atr.castShadow = true; grp.add(atr);
  const can = new THREE.Mesh(new THREE.BoxGeometry(9, 0.6, 26), white); can.position.set(37.5, y0 + H1 + 0.9, 0); can.castShadow = true; grp.add(can);
  for (const z of [-11.5, 11.5]) { const c = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, H1 + 0.9, 8), white); c.position.set(41.2, y0 + (H1 + 0.9) / 2, z); c.castShadow = true; grp.add(c); }
  {
    const cv = W.makeCanvas(512, 64), g = cv.getContext('2d');
    g.fillStyle = '#c8321f'; g.fillRect(0, 0, 512, 64);
    g.fillStyle = '#ffffff'; g.font = 'bold 40px Helvetica, Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('TOKYO TOWER', 256, 34);
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(22, 2.75), new THREE.MeshStandardMaterial({ map: t, roughness: 0.5, emissive: '#ffffff', emissiveMap: t, emissiveIntensity: 0 }));
    sign.rotation.y = Math.PI / 2; sign.position.set(42.06, y0 + H1 + 0.9, 0); grp.add(sign); FT_MATS.push([sign.material, 0.9]);
  }
  // 2F car-park entrance on -x: bridge deck + canopy toward the NW car park
  { const br = new THREE.Mesh(new THREE.BoxGeometry(8, 0.5, 12), white); br.position.set(-36, y0 + H1 + 0.3, -2); br.castShadow = true; grp.add(br);
    const cp = new THREE.Mesh(new THREE.BoxGeometry(8, 0.35, 13), new THREE.MeshStandardMaterial({ color: '#8b8f93', roughness: 0.5, metalness: 0.5 })); cp.position.set(-36, y0 + H1 + 4, -2); cp.castShadow = true; grp.add(cp); }
  // roof square: sports court, elevator hall around the shaft, open-air stair entrance, plant
  const RY = y0 + TOP;
  {
    const cv = W.makeCanvas(256, 128), g = cv.getContext('2d');
    g.fillStyle = '#3f7d68'; g.fillRect(0, 0, 256, 128); g.fillStyle = '#3a6fa3'; g.fillRect(24, 14, 208, 100);
    g.strokeStyle = '#ffffff'; g.lineWidth = 3; g.strokeRect(24, 14, 208, 100); g.beginPath(); g.moveTo(128, 14); g.lineTo(128, 114); g.moveTo(24, 64); g.lineTo(232, 64); g.stroke();
    g.beginPath(); g.moveTo(98, 14); g.lineTo(98, 114); g.moveTo(158, 14); g.lineTo(158, 114); g.stroke();
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace;
    for (const z of [-18, 18]) { const c = new THREE.Mesh(new THREE.PlaneGeometry(20, 10).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: t, roughness: 0.8 })); c.position.set(-14, RY + 0.03, z); c.receiveShadow = true; grp.add(c); }
    // fence around the courts
    const fm = new THREE.MeshStandardMaterial({ color: '#2f3336', roughness: 0.6, transparent: true, opacity: 0.55 });
    const fence = new THREE.Mesh(new THREE.BoxGeometry(24, 3, 34), fm); fence.position.set(-14, RY + 1.5, 0); grp.add(fence);
  }
  const hall = new THREE.Mesh(new THREE.BoxGeometry(14, 4.6, 11), new THREE.MeshStandardMaterial({ color: '#e7e4dd', roughness: 0.6 }));
  hall.position.set(0, RY + 2.3, 0); hall.castShadow = true; grp.add(hall);
  const hallGlass = new THREE.Mesh(new THREE.BoxGeometry(14.1, 2.2, 11.1), new THREE.MeshStandardMaterial({ color: '#3d5466', roughness: 0.22, metalness: 0.6, emissive: '#ffd9a0', emissiveIntensity: 0 }));
  hallGlass.position.set(0, RY + 2.0, 0); grp.add(hallGlass);
  const stairBox = new THREE.Mesh(new THREE.BoxGeometry(4.2, 3.4, 7), new THREE.MeshStandardMaterial({ color: '#c8321f', roughness: 0.55 }));
  stairBox.position.set(6.1, RY + 1.7, 0); stairBox.castShadow = true; grp.add(stairBox);
  for (const [x, z, w, d, h] of [[18, -20, 8, 5, 2.6], [20, 18, 6, 6, 2.2], [-27, 26, 4, 3, 1.8]]) { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), roofMat); b.position.set(x, RY + h / 2, z); b.castShadow = true; grp.add(b); }
  // roof railing posts on the parapet
  {
    const post = new THREE.CylinderGeometry(0.05, 0.05, 1.1, 4).translate(0, 0.55, 0);
    const pts = []; const o = octo(31.9, 31.9, 7);
    for (let i = 0; i < o.length; i++) { const [ax, az] = o[i], [bx, bz] = o[(i + 1) % o.length], L = Math.hypot(bx - ax, bz - az); for (let s = 0; s < L; s += 2) pts.push([ax + (bx - ax) * s / L, az + (bz - az) * s / L]); }
    const im = new THREE.InstancedMesh(post, new THREE.MeshStandardMaterial({ color: '#cfd2d4', metalness: 0.5, roughness: 0.4 }), pts.length);
    pts.forEach(([x, z], i) => im.setMatrixAt(i, new THREE.Matrix4().makeTranslation(x, RY + 1.1, z))); grp.add(im);
  }
  FT_MATS.push([glass1, 0.55], [upper, 0.7], [atr.material, 0.9], [hallGlass.material, 0.8]);
  grp.traverse((o) => { if (o.material && !o.isInstancedMesh) o.material.side = THREE.DoubleSide; });
  return grp;
}
// ---------------------------------------------------------------- buildings (OSM footprints)
function buildingMesh(geo) {
  const mat = patchBuilding(new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.82, metalness: 0.05, side: THREE.DoubleSide }));
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true; mesh.receiveShadow = true;
  return mesh;
}

// ---------------------------------------------------------------- trees
const IMP_K = Number(QS.get('impk') ?? 0.7), IMP_KB = Number(QS.get('impkb') ?? 1.0);   // card brightness, matched to the meshes
const TREE_COLORS = [
  ['#7c9c4c', '#5a8040', '#5c7d42', '#53723f'],      // クスノキ: glossy dark evergreen
  ['#f1b6c5', '#5d8c3e', '#c0703c', null],
  ['#a3c95e', '#5f9441', '#f0c02e', null],
  ['#a0cf64', '#5a8c3c', '#cc3a26', null],
  ['#a9cf73', '#5f9143', '#c98a40', null],
  ['#4c6e40', '#45683c', '#4a673e', '#3f5d39'],
  ['#eeeae0', '#5f8f44', '#b5352b', null],          // ハナミズキ: white bracts, red autumn
  ['#9fc566', '#6a9a4a', '#d6bd4a', null],          // エンジュ
  ['#b9d46c', '#7fae4e', '#b7b552', null],          // シダレヤナギ
  ['#efb2c6', '#5d8c3e', '#c0703c', null],          // シダレザクラ
];
// crown = overlapping lumpy leaf clumps (no single core), per-vertex AO baked in aAO
const CROWN = [
  { cy: 0.6, rx: 0.47, ry: 0.36, n: 7, cr: 0.27 },   // evergreen broadleaf
  { cy: 0.62, rx: 0.5, ry: 0.3, n: 7, cr: 0.26 },    // cherry: wide, flat
  { cy: 0.6, rx: 0.32, ry: 0.4, n: 6, cr: 0.21 },    // ginkgo: narrow, tall
  { cy: 0.62, rx: 0.46, ry: 0.33, n: 7, cr: 0.25 },  // maple
  { cy: 0.64, rx: 0.48, ry: 0.32, n: 7, cr: 0.26 },  // zelkova: vase
  { cy: 0.7, rx: 0.44, ry: 0.28, n: 6, cr: 0.24 },   // pine: layered pads
  { cy: 0.6, rx: 0.46, ry: 0.34, n: 6, cr: 0.25 },   // dogwood
  { cy: 0.6, rx: 0.46, ry: 0.36, n: 7, cr: 0.25 },   // enju
  { cy: 0.58, rx: 0.45, ry: 0.4, n: 6, cr: 0.26 },   // willow
  { cy: 0.6, rx: 0.48, ry: 0.33, n: 7, cr: 0.26 },   // weeping cherry
];
function canopyGeo(sp, far = false) {
  const R = W.rng(100 + sp), S0 = CROWN[sp], S = far ? { ...S0, n: Math.min(4, S0.n), cr: S0.cr * 1.25 } : S0;
  const pos = [], nrm = [], ao = [], obj = [];
  const ico0 = new THREE.IcosahedronGeometry(1, 0).toNonIndexed().attributes.position;
  const ico1 = new THREE.IcosahedronGeometry(1, 1).toNonIndexed().attributes.position;
  const C = new THREE.Vector3(0, S.cy, 0);
  // clump centres: one on top, the rest around the crown shell, slightly inside
  const cl = [];
  cl.push({ c: new THREE.Vector3(0, S.cy + S.ry * 0.45, 0), r: S.cr * 1.05, hi: true });
  for (let i = 1; i < S.n; i++) {
    const th = (i / (S.n - 1)) * Math.PI * 2 + R() * 0.6;
    const lay = sp === 5 ? (i % 2 ? -0.45 : 0.15) : (R() - 0.55) * 0.9;
    cl.push({ c: new THREE.Vector3(Math.cos(th) * S.rx * 0.55, S.cy + lay * S.ry, Math.sin(th) * S.rx * 0.55), r: S.cr * (0.85 + R() * 0.3), hi: false });
  }
  const v = new THREE.Vector3(), n = new THREE.Vector3(), g = new THREE.Vector3();
  for (const { c, r, hi } of cl) {
    const src = hi && !far ? ico1 : ico0;
    const lump = R() * 10;
    const flat = sp === 5 ? 0.55 : 0.85;
    for (let i = 0; i < src.count; i++) {
      n.set(src.getX(i), src.getY(i), src.getZ(i)).normalize();
      const d = 1 + 0.16 * Math.sin(n.x * 5.1 + lump) * Math.sin(n.y * 4.3 + lump * 0.7) * Math.sin(n.z * 4.7 + lump * 1.3);
      v.set(n.x * r * d, n.y * r * d * flat, n.z * r * d).add(c);
      // normal: mostly the crown's outward direction, some of the clump's -> soft, rounded masses
      g.set((v.x - C.x) / S.rx, (v.y - C.y) / S.ry, (v.z - C.z) / S.rx).normalize();
      const m = g.clone().multiplyScalar(0.72).add(n.clone().multiplyScalar(0.28)).normalize();
      pos.push(v.x, v.y, v.z); nrm.push(m.x, m.y, m.z); obj.push(v.x * 7.3 + c.x * 31, v.y * 7.3, v.z * 7.3 + c.z * 17);
      // AO: lower and inner parts of the crown darker, clump bottoms darker
      const outer = Math.min(1, Math.hypot(v.x / S.rx, (v.y - C.y) / S.ry, v.z / S.rx));
      const a = (0.45 + 0.55 * outer) * (0.62 + 0.38 * (n.y * 0.5 + 0.5)) * (0.75 + 0.25 * Math.min(1, (v.y - (C.y - S.ry)) / (2 * S.ry)));
      ao.push(Math.min(1, a * 1.12));
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  geo.setAttribute('aAO', new THREE.Float32BufferAttribute(ao, 1));
  geo.setAttribute('aObj', new THREE.Float32BufferAttribute(obj, 3));
  return geo;
}
function branchGeo() {
  const parts = [];
  const cyl = (r0, r1, a, b) => {
    const d = new THREE.Vector3().subVectors(b, a), L = d.length();
    const g = new THREE.CylinderGeometry(r1, r0, L, 5, 1); g.translate(0, L / 2, 0);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()));
    g.translate(a.x, a.y, a.z); g.deleteAttribute('uv'); return g;
  };
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  parts.push(cyl(0.09, 0.06, V(0, 0, 0), V(0, 0.5, 0)));
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.3, r = 0.45 + (i % 2) * 0.12;
    const p = V(Math.cos(a) * 0.1, 0.42 + (i % 3) * 0.05, Math.sin(a) * 0.1);
    const q = V(Math.cos(a) * r, 0.9 + (i % 2) * 0.1, Math.sin(a) * r);
    parts.push(cyl(0.04, 0.015, p, q));
    const q2 = V(Math.cos(a + 0.4) * r * 0.8, 1.0, Math.sin(a + 0.4) * r * 0.8);
    parts.push(cyl(0.02, 0.01, p.clone().lerp(q, 0.5), q2));
  }
  return mergeGeometries(parts);
}
// every tree has a detailed model; only those near the viewer are drawn with it
const TREE_PILOT = () => true;
function buildTrees(trees) {
  const grp = new THREE.Group();
  // light crowns, trunks and bare twigs live in 200 m tiles so off-screen trees are culled
  const TS = 200, tiles = new Map();
  for (const t of trees) { const k = Math.floor(t.x / TS) * 1000 + Math.floor(t.n / TS); if (!tiles.has(k)) tiles.set(k, []); tiles.get(k).push(t); }
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), ax = new THREE.Vector3(0, 1, 0);
  const canopies = [], small = [];
  const leafMat = patchFoliage(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92 }), true);
  leafMat.color.setScalar(0.41);   // matched to the detailed leaf-card trees (texture x AO x crown shading)
  const cGeo = Array.from({ length: W.SPECIES }, (_, sp) => canopyGeo(sp));
  const trunkGeo = new THREE.CylinderGeometry(0.05, 0.08, 0.5, 5).translate(0, 0.25, 0);
  const trunkMat = new THREE.MeshStandardMaterial({ color: '#5a4a3e', roughness: 1 });
  const bGeo = branchGeo(), bMat = patchFoliage(new THREE.MeshStandardMaterial({ color: '#6a5f55', roughness: 1 }));
  const bares = [];
  const fit = (mesh, list) => { let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9, y0 = 1e9, y1 = -1e9; for (const t of list) { x0 = Math.min(x0, t.x - t.r); x1 = Math.max(x1, t.x + t.r); z0 = Math.min(z0, -t.n - t.r); z1 = Math.max(z1, -t.n + t.r); y0 = Math.min(y0, t.y - 1); y1 = Math.max(y1, t.y + t.h); } mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), Math.hypot(x1 - x0, y1 - y0, z1 - z0) / 2); };
  for (const list of tiles.values()) {
    const bySp = new Map();
    for (const t of list) { if (!bySp.has(t.sp)) bySp.set(t.sp, []); bySp.get(t.sp).push(t); }
    for (const [sp, L] of bySp) {
      const mesh = new THREE.InstancedMesh(cGeo[sp], leafMat, L.length);
      mesh.castShadow = true; mesh.receiveShadow = true; mesh.setColorAt(0, new THREE.Color());
      L.forEach((t, i) => { t.cm = mesh; t.bi = i; });
      fit(mesh, L); canopies.push(mesh); grp.add(mesh);
    }
    const tr = new THREE.InstancedMesh(trunkGeo, trunkMat, list.length); tr.castShadow = true;
    list.forEach((t, i) => { t.tm = tr; t.ti = i; });
    fit(tr, list); grp.add(tr); small.push(tr);
    const decid = list.filter((t) => t.sp !== 0 && t.sp !== 5);
    if (decid.length) { const br = new THREE.InstancedMesh(bGeo, bMat, decid.length); br.castShadow = true; br.visible = false; decid.forEach((t, i) => { t.bm = br; t.di = i; }); fit(br, decid); grp.add(br); bares.push(br); }
  }
  // far map views: every tile is on screen anyway, so one low-poly crown mesh per species replaces the tiles
  const near = new THREE.Group(); for (const c of grp.children.slice()) near.add(c);
  const farG = new THREE.Group(); farG.visible = false; grp.add(near, farG);
  const farM = [];
  for (let sp = 0; sp < W.SPECIES; sp++) {
    const L = trees.filter((t) => t.sp === sp); if (!L.length) { farM.push(null); continue; }
    const mesh = new THREE.InstancedMesh(canopyGeo(sp, true), leafMat, L.length); mesh.castShadow = true; mesh.receiveShadow = true; mesh.frustumCulled = false; mesh.setColorAt(0, new THREE.Color());
    L.forEach((t, i) => { t.fi = i; }); farM.push(mesh); farG.add(mesh);
  }
  const T = { grp, canopies, bares, trees, season: 0, touched: new Set() };
  // wide map views: picture cards (impostors) replace every crown, trunk and twig mesh
  const imp = QS.has('noimp') ? null : buildImpostors(renderer, trees, U, W.SPECIES);
  if (imp) grp.add(imp.mesh);
  T.imp = imp;
  T.far = (on, cards = false) => {
    cards = cards && !!imp;
    const f = on && !cards, nr = !on && !cards;
    if (farG.visible === f && near.visible === nr && (!imp || imp.mesh.visible === cards)) return false;
    farG.visible = f; near.visible = nr; if (imp) imp.mesh.visible = cards;
    return true;
  };
  T.farM = farM;
  // light crown / trunk / bare twigs of one tree, honouring the detailed swap and the season
  T.place = (t) => {
    const col = TREE_COLORS[t.sp][T.season], off = t.on ? 0.0001 : 1;
    q.setFromAxisAngle(ax, t.rot); p.set(t.x, t.y - 0.5, -t.n);
    const k = col === null ? 0.0001 : off;
    s.set(t.r * 2 * k, t.h * k, t.r * 2 * k); m.compose(p, q, s); t.cm.setMatrixAt(t.bi, m); T.touched.add(t.cm);
    if (!t.on) { const fm = farM[t.sp]; fm.setMatrixAt(t.fi, m); T.touched.add(fm); }
    if (t.bm) { s.set(t.r * 2 * off, t.h * off, t.r * 2 * off); m.compose(p, q, s); t.bm.setMatrixAt(t.di, m); T.touched.add(t.bm); }
    s.set(t.r * 1.2 * off, t.h * off, t.r * 1.2 * off); m.compose(p, q.identity(), s); t.tm.setMatrixAt(t.ti, m); T.touched.add(t.tm);
  };
  T.dirty = () => { for (const im of T.touched) im.instanceMatrix.needsUpdate = true; T.touched.clear(); };
  const det = buildDetailTrees(trees.filter(TREE_PILOT), U, (t, on) => { t.on = on; T.place(t); });
  grp.add(det.grp); T.det = det;
  T.update = (x, n, R) => { const ch = det.update(x, n, R); if (T.touched.size) T.dirty(); return ch; };
  console.log('detail trees', trees.filter(TREE_PILOT).length, 'tree tiles', tiles.size, 'crown meshes', canopies.length);
  return T;
}
function seasonTrees(T, season) {
  T.season = season;
  const c = new THREE.Color();
  for (const t of T.trees) {
    T.place(t);
    const col = TREE_COLORS[t.sp][season];
    t.leafHide = col === null;
    if (col === null) continue;
    c.set(col);
    if (season === 2 && t.sp !== 0 && t.sp !== 5) c.lerp(new THREE.Color(TREE_COLORS[t.sp][1]), Math.max(0, t.seed - 0.65) * 1.6);
    if (season === 0 && (t.sp === 1 || t.sp === 9)) c.offsetHSL(0, 0, (t.seed - 0.5) * 0.08);
    else c.offsetHSL((t.seed - 0.5) * 0.03, 0, (t.seed - 0.5) * 0.1);
    canopies_set(T, t, c);
    t.lc = (t.lc || new THREE.Color()).copy(c);
  }
  T.dirty();
  for (const m of T.canopies) if (m.instanceColor) m.instanceColor.needsUpdate = true;
  for (const m of T.farM) if (m && m.instanceColor) m.instanceColor.needsUpdate = true;
  for (const b of T.bares) b.visible = season === 3;
  T.det.refresh();
  if (T.imp) T.imp.sync(IMP_K, IMP_KB);
}
function canopies_set(T, t, c) { t.cm.setColorAt(t.bi, c); T.farM[t.sp].setColorAt(t.fi, c); }

// ---------------------------------------------------------------- street lamps
function buildLamps(points, reds) {
  const headGeo = new THREE.BoxGeometry(0.75, 0.12, 0.32).translate(0.95, -0.15, 0);
  const mesh = new THREE.InstancedMesh(headGeo, new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }), points.length);
  const poleGeo = mergeGeometries([new THREE.CylinderGeometry(0.07, 0.11, 8, 8).translate(0, -4, 0), new THREE.BoxGeometry(1.2, 0.08, 0.08).translate(0.55, 0, 0), new THREE.BoxGeometry(0.85, 0.16, 0.36).translate(0.95, -0.08, 0)]);
  const pole = new THREE.InstancedMesh(poleGeo, new THREE.MeshStandardMaterial({ color: '#5f6367', roughness: 0.5, metalness: 0.5 }), points.length);
  const poolTex = (() => {
    const cv = W.makeCanvas(128, 128), g = cv.getContext('2d'), gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.35, 'rgba(255,255,255,0.55)'); gr.addColorStop(0.7, 'rgba(255,255,255,0.15)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
    return new THREE.CanvasTexture(cv);
  })();
  const pools = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: poolTex, color: 0x000000, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -12, toneMapped: false }), points.length);
  pools.renderOrder = 6; pools.frustumCulled = false;
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1);
  points.forEach(([x, y, n], i) => {
    const a0 = (i * 2.399) % (Math.PI * 2), a = lampAng ? lampAng(x, n, a0) : a0;
    q.setFromAxisAngle(up, a); m.compose(new THREE.Vector3(x, y, -n), q, one);
    mesh.setMatrixAt(i, m); pole.setMatrixAt(i, m);
    const px = x + Math.cos(a) * 0.95, pn = n + Math.sin(a) * 0.95;
    m.compose(new THREE.Vector3(px, W.height(px, pn) + 0.35, -pn), new THREE.Quaternion(), new THREE.Vector3(27, 1, 27)); pools.setMatrixAt(i, m);
  });
  const red = new THREE.InstancedMesh(new THREE.SphereGeometry(0.55, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }), reds.length);
  reds.forEach(([x, y, n], i) => { m.makeTranslation(x, y, -n); red.setMatrixAt(i, m); });
  return { mesh, pole, red, pools };
}
let lampAng = null;

// ---------------------------------------------------------------- time of day
const BGC = { day: new THREE.Color('#d5e0e3'), dusk: new THREE.Color('#dfc6b8'), night: new THREE.Color('#16263c') };
const MOON_SKY = new THREE.Color('#6482ba');   // night fill light: blue enough that buildings keep their shape (as in Namsan)
const _tc = new THREE.Color(), _tc2 = new THREE.Color();
const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
let world;
function applyTime() {
  const sp = W.sunPosition(state.minute, state.season), alt = sp.alt;
  const night = 1 - sstep(-8, 4, alt), dusk = (1 - sstep(2, 22, alt)) * sstep(-9, -1, alt), day = sstep(-3, 12, alt);
  U.uNight.value = night;
  const hr = state.minute / 60;
  U.uLit.value = hr < 5 ? 0.22 : hr < 17 ? 0.7 : hr < 22 ? 0.72 : 0.5;
  U.uGlow.value = state.light === 2 ? 0 : (hr >= 5 && hr < 16 ? 0 : 1) * (hr >= 0 && hr < 1 ? 1 - (hr % 1) : 1);
  U.uMode.value = state.light === 1 ? 1 : 0;
  const d = new THREE.Vector3();
  if (alt > -4) { d.set(sp.east, Math.max(0.03, sp.up), -sp.north).normalize(); sun.color.set('#ffb27a').lerp(_tc.set('#fff3e2'), sstep(2, 28, alt)); sun.intensity = 3.6 * sstep(-3, 8, alt); }
  else { d.set(-0.35, 0.75, 0.45).normalize(); sun.color.set('#a9c0ee'); sun.intensity = 0.5 * night; }
  SUN_DIR.copy(d); fitShadow(true);
  hemi.color.copy(MOON_SKY).lerp(_tc.copy(BGC.dusk), dusk).lerp(_tc2.set('#d4e3f1'), day * (1 - dusk * 0.6));
  hemi.groundColor.set('#2a2620').lerp(_tc.set('#8a8170'), day);
  hemi.intensity = 0.13 + 0.3 * night + 0.81 * day + 0.25 * dusk;
  scene.environmentIntensity = 0.02 + 0.2 * day;
  const bg = BGC.night.clone().lerp(BGC.dusk, Math.min(1, dusk * 1.3)).lerp(BGC.day, day * (1 - dusk));
  setBackground(bg, night, dusk);
  hazeMap.copy(bg).lerp(_tc.set('#a9b7c6'), 0.25 * day);
  skyU.uZen.value.copy(SKY.nightZ).lerp(SKY.duskZ, Math.min(1, dusk * 1.3)).lerp(SKY.dayZ, day * (1 - dusk));
  skyU.uHor.value.copy(SKY.nightH).lerp(SKY.duskH, Math.min(1, dusk * 1.3)).lerp(SKY.dayH, day * (1 - dusk));
  skyU.uSun.value.copy(SUN_DIR); skyU.uSunCol.value.copy(sun.color); skyU.uNight.value = night;
  aerial.uniforms.haze.value.copy(eye ? skyU.uHor.value : hazeMap);
  aerial.uniforms.amount.value = 0.34 * day + 0.18 * dusk + 0.22 * night;
  const du = dusk * (1 - night);
  grade.uniforms.tint.value.set(1 + 0.04 * du - 0.07 * night, 1 - 0.01 * du - 0.01 * night, 0.985 - 0.06 * du + 0.12 * night);
  grade.uniforms.sat.value = 1.07 + 0.03 * du - 0.05 * night;
  grade.uniforms.con.value = 1.05 + 0.05 * night;
  if (world && world.drop) world.drop.material.opacity = 0.26 + 0.2 * night;
  document.documentElement.style.setProperty('--sky', '#' + bg.getHexString());
  document.body.classList.toggle('dark', night > 0.55);
  bloom.enabled = night > 0.02;   // by day the glow is invisible but its blur chain is not free
  bloom.strength = 0.1 + 0.32 * night; bloom.radius = 0.45; bloom.threshold = 0.92 - 0.08 * night;
  renderer.toneMappingExposure = 1;
  if (world) {
    const k = night;
    world.lamps.mesh.material.color.setRGB(3.2 * k, 2.9 * k, 2.4 * k); world.lamps.mesh.visible = k > 0.05;
    { const pk = eye ? 0.26 : 0.13; world.lamps.pools.material.color.setRGB(pk * k, pk * 0.89 * k, pk * 0.7 * k); }
    world.lamps.pools.visible = k > 0.05;
    world.traffic.lights.visible = k > 0.05 && state.traffic;
    world.traffic.lights.material.color.setScalar(k);
    world.tower.deckMat.emissive.set('#ffcf8a');
    world.lamps.red.material.color.setRGB(0.6 + 4.4 * night, 0.08, 0.06);
    world.tower.deckMat.emissiveIntensity = 0.9 * night;
    for (const [m, v] of FT_MATS) m.emissiveIntensity = v * night;
    for (const [m, v] of world.nh.userData.night) m.emissiveIntensity = v * night;
    for (const [m, v, b = 0] of world.lm.userData.night) m.emissiveIntensity = b + v * night;
    for (const [m, v, b = 0] of world.props.userData.night) m.emissiveIntensity = b + v * night;
  }
  const hh = Math.floor(state.minute / 60) % 24, mm = Math.floor(state.minute % 60);
  $('clock').textContent = `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
  $('time').value = state.minute;
  const fmt = (v) => { v = Math.round(v); return `${Math.floor(v / 60)}:${String(v % 60).padStart(2, '0')}`; };
  $('sunline').textContent = `도쿄 시각 · 일출 ${fmt(sp.sunrise)} · 일몰 ${fmt(sp.sunset)}`;
}
// NaN / zero normals from degenerate triangles would poison the post chain
function sanitizeGeo(root) {
  root.traverse((o) => {
    const g = o.geometry; if (!g || g.userData.clean) return;
    const nrm = g.attributes.normal, pos = g.attributes.position;
    if (pos) { const a = pos.array; for (let i = 0; i < a.length; i++) if (!Number.isFinite(a[i])) a[i] = 0; }
    if (nrm) { const a = nrm.array; let bad = 0; for (let i = 0; i < a.length; i += 3) { const x = a[i], y = a[i + 1], z = a[i + 2], l = x * x + y * y + z * z; if (!(l > 1e-8) || !Number.isFinite(l)) { a[i] = 0; a[i + 1] = 1; a[i + 2] = 0; bad++; } } if (bad) nrm.needsUpdate = true; }
    g.userData.clean = true;
  });
}
function streetSeason() {
  ROADU.uAsph.value.set(['#55585d', '#53565b', '#56585c', '#4d5056'][state.season]);
  ROADU.uSide.value.set(['#c2bcb1', '#bfb9ae', '#c0b8ab', '#d9dcdf'][state.season]);
  ROADU.uSnow.value = state.season === 3 ? 1 : 0;
  ROADU.uPath.value.set(['#d9cdb4', '#d6c9ae', '#d4c3a4', '#f1f3f5'][state.season]);
  ROADU.uYard.value.set(O.groundColor('yard', state.season)); ROADU.uWood.value.set(O.groundColor('forest', state.season)); ROADU.uLotC.value.set(O.groundColor('lot', state.season)); ROADU.uApron.value.set(O.groundColor('apron', state.season));
}
function applySeason() {
  streetSeason();
  U.uSnow.value = state.season === 3 ? 1 : 0;
  U.uSeason.value = state.season;
  if (world) {
    world.terrain.material.map.dispose();
    world.terrain.material.map = O.paintGround(world.data, state.season, TEX, renderer, world.mask);
    world.terrain.material.needsUpdate = true;
    seasonTrees(world.trees, state.season);
    scene.remove(world.roadMesh);
    world.roadMesh.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
    world.roadMesh = RD.buildRoadMeshes(world.G, world.data.crossings, state.season, world.data.pits); _pick = null;
    scene.add(world.roadMesh); tileize(world.roadMesh);
    scene.remove(world.site); world.site = S.buildSite(world.data, world.mask, state.season); scene.add(world.site); applyCars();
    scene.remove(world.nh); world.nh = NHm.buildNineHours(state.season); scene.add(world.nh);
    scene.remove(world.lm); world.lm = LM.buildLandmarks(state.season); mergeStatic(world.lm); scene.add(world.lm); world.lm.add(world.stores); world.lm.userData.night.push(...world.stores.userData.night);
    for (const r of [world.site, world.nh, world.lm]) haoTree(r, 0.9);
    _pick = null;
    sanitizeGeo(scene);
  }
  document.querySelectorAll('#seasons button').forEach((b) => b.classList.toggle('on', Number(b.dataset.s) === state.season));
  applyTime();
}

function applyCars() {
  const b = $('traffic'); b.classList.toggle('on', state.traffic); b.textContent = state.traffic ? '자동차 ON' : '자동차 OFF';
  if (!world) return;
  world.traffic.group.visible = state.traffic;
  if (world.traffic.lights) world.traffic.lights.visible = state.traffic && world.traffic.lights.visible;
  for (const v of world.site.userData.vehicles || []) v.visible = state.traffic;
}
// ---------------------------------------------------------------- camera presets
const PRESETS = [
  { id: 'all', label: '전경', t: [40, -20, -40], az: 32, el: 33, span: 3050 },
  { id: 'tower', label: '도쿄타워', t: [0, 168, 0], az: 24, el: 10, span: 720 },
  { id: 'deck', label: '메인 데크', t: [0, 152, 0], az: 210, el: 8, span: 190 },
  { id: 'zojoji', label: '조조지', t: [300, 14, -135], az: 75, el: 30, span: 380 },
  { id: 'azabudai', label: '아자부다이 힐스', t: [-470, 150, 360], az: -30, el: 18, span: 1000 },
  { id: 'toranomon', label: '토라노몬·아타고', t: [300, 80, 700], az: 15, el: 26, span: 1050 },
  { id: 'river', label: '후루카와·수도고', t: [100, 12, -520], az: -25, el: 30, span: 900 },
  { id: 'top', label: '위에서', t: [0, 0, 0], az: 0, el: 89.5, span: 3650 },
  { id: '9h', label: '9h 浜松町', t: [949, 24, -132], az: 318, el: 16, span: 120 },
  { id: '9heye', label: '9h 라운지에서', eye: 'lounge' },
  { id: '9hroof', label: '9h 옥상에서', eye: 'roof' },
  { id: 'presso', label: '프레소인 浜松町', t: [670, 24, 68], az: 20, el: 34, span: 120 },
];
let fly = null;
function enterEye(which) {
  if (!world) return;
  const E = which === 'roof' ? world.nh.userData.roofEye : world.nh.userData.eye;
  pcam.position.set(E.x, E.y, -E.n);
  // look at the Main Deck
  const tx = 0, ty = W.height(0, 0) + 120, tz = 0;
  const dx = tx - E.x, dy = ty - E.y, dz = tz + E.n;
  eye = { yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(dy, Math.hypot(dx, dz)) * (which === 'roof' ? 1 : 0.55), fov: which === 'roof' ? 36 : 52 };
  pcam.fov = eye.fov; pcam.aspect = innerWidth / innerHeight; pcam.updateProjectionMatrix();
  renderPass.camera = pcam; controls.enabled = false; fly = null;
  $('explain').textContent = '드래그로 둘러보기 · 휠로 화각 조절 · 다른 장면 버튼으로 돌아가기';
  fitShadow(true);
  applyTime();
}
const MAP_HINT = coarse ? '한 손가락 드래그로 이동 · 두 손가락으로 확대·회전 · 두 손가락 위아래로 기울이기' : '드래그로 이동 · 우클릭(또는 ⇧) 드래그로 회전·기울이기 · 휠로 커서 위치 확대 · 더블클릭으로 다가가기';
function exitEye() {
  if (!eye) return;
  if (walk) {
    // hand back to the map camera, looking the way the walker faced
    const tgt = new THREE.Vector3(walk.x, walk.feet, -walk.n);
    const el = 32 * Math.PI / 180, fx = -Math.sin(eye.yaw), fz = -Math.cos(eye.yaw);
    controls.target.copy(tgt);
    camera.position.copy(tgt).add(new THREE.Vector3(-fx * Math.cos(el), Math.sin(el), -fz * Math.cos(el)).multiplyScalar(4000));
    camera.zoom = (2 * FR) / (140 * Math.max(1, 1.78 / (innerWidth / innerHeight))); camera.updateProjectionMatrix(); camera.lookAt(tgt);
    walk = null; $('walkBtn').textContent = '걷기 모드'; $('walkBtn').classList.remove('on'); $('joy').style.display = 'none';
  }
  eye = null; renderPass.camera = camera; controls.enabled = true;
  $('explain').textContent = MAP_HINT;
  fitShadow(true);
  applyTime();
}

// ---------------------------------------------------------------- walk mode (street-level first person)
let walk = null;                 // { x, n, feet, auto, bob }
const joy = { x: 0, y: 0 };
function nearestStreet(x, n) {
  let best = [x, n], bd = Infinity;
  for (const r of world.data.roads) {
    if (r.elev || r.tunnel || r.c > 12) continue;
    for (const [px, pn] of r.p) { const d = (px - x) ** 2 + (pn - n) ** 2; if (d < bd) { bd = d; best = [px, pn]; } }
  }
  return best;
}
const _down = new THREE.Vector3(0, -1, 0);
function floorAt(x, n, yFrom) {
  const g = W.height(x, n);
  const h = hitRay(new THREE.Vector3(x, yFrom, -n), _down, Math.max(2, yFrom - g + 3));
  return h ? Math.max(h.point.y, g - 0.5) : g;
}
function enterWalk(x, n, yaw, snap = true) {
  if (!world) return;
  if (eye) exitEye();
  const [sx, sn] = snap ? nearestStreet(x, n) : [x, n];
  const g = W.height(sx, sn);
  walk = { x: sx, n: sn, feet: floorAt(sx, sn, g + 3), auto: null, bob: 0 };
  eye = { yaw, pitch: -0.04, fov: 62, walk: true };
  pcam.aspect = innerWidth / innerHeight; pcam.fov = eye.fov; pcam.updateProjectionMatrix();
  renderPass.camera = pcam; controls.enabled = false; fly = null;
  document.querySelectorAll('#presets button').forEach((b) => b.classList.remove('on'));
  $('walkBtn').textContent = '걷기 종료'; $('walkBtn').classList.add('on');
  if (coarse) $('joy').style.display = 'block';
  $('explain').textContent = coarse ? '왼쪽 조이스틱으로 걷기 · 화면 드래그로 둘러보기 · 두 번 탭한 곳으로 걸어가기' : 'W A S D · 방향키로 걷기 · Shift 달리기 · 드래그로 둘러보기 · 더블클릭한 곳으로 걸어가기 · Esc 종료';
  stepWalk(0);
  fitShadow(true);
  applyTime();
}
function blocked(x, n, feet, dx, dn) {
  const L = Math.hypot(dx, dn); if (L < 1e-6) return false;
  const d = new THREE.Vector3(dx / L, 0, -dn / L);
  for (const hy of [0.95, 1.6]) if (hitRay(new THREE.Vector3(x, feet + hy, -n), d, L + 0.25)) return true;
  return false;
}
function stepWalk(dt) {
  if (!walk || !eye) return;
  const K = controls.keys;
  let f = (K.has('KeyW') || K.has('ArrowUp') ? 1 : 0) - (K.has('KeyS') || K.has('ArrowDown') ? 1 : 0) + joy.y;
  let s = (K.has('KeyD') ? 1 : 0) - (K.has('KeyA') ? 1 : 0) + joy.x;
  eye.yaw += ((K.has('ArrowLeft') || K.has('KeyQ') ? 1 : 0) - (K.has('ArrowRight') || K.has('KeyE') ? 1 : 0)) * 1.8 * dt;
  const run = K.has('ShiftLeft') || K.has('ShiftRight') || Math.hypot(joy.x, joy.y) > 0.92;
  let speed = run ? 9 : 3.2;
  const fx = -Math.sin(eye.yaw), fn = Math.cos(eye.yaw), rx = Math.cos(eye.yaw), rn = Math.sin(eye.yaw);
  let mx = fx * f + rx * s, mn = fn * f + rn * s;
  if (Math.abs(f) + Math.abs(s) > 0.05) walk.auto = null;
  else if (walk.auto) {
    const ax = walk.auto.x - walk.x, an = walk.auto.n - walk.n, d = Math.hypot(ax, an);
    if (d < 0.8) walk.auto = null;
    else {
      mx = ax / d; mn = an / d; speed = d > 60 ? 9 : 4;
      // turn smoothly toward the destination
      const want = Math.atan2(-mx, mn); let da = want - eye.yaw; da = Math.atan2(Math.sin(da), Math.cos(da));
      eye.yaw += da * Math.min(1, dt * 4);
    }
  }
  const m = Math.hypot(mx, mn);
  if (m > 1) { mx /= m; mn /= m; }
  const dx = mx * speed * dt, dn = mn * speed * dt;
  if (dx || dn) {
    let ok = false;
    for (const [ux, un] of [[dx, dn], [dx, 0], [0, dn]]) {
      if (!ux && !un) continue;
      if (blocked(walk.x, walk.n, walk.feet, ux, un)) continue;
      const nx = Math.max(-995, Math.min(995, walk.x + ux)), nn = Math.max(-995, Math.min(995, walk.n + un));
      const fl = floorAt(nx, nn, walk.feet + 0.85);
      if (fl > walk.feet + 0.85) continue;
      walk.x = nx; walk.n = nn; ok = true; break;
    }
    if (!ok) walk.auto = null;
    walk.bob += Math.hypot(dx, dn) * (run ? 1.1 : 1.6);
  }
  const fl = floorAt(walk.x, walk.n, walk.feet + 0.85);
  walk.feet = fl >= walk.feet ? walk.feet + (fl - walk.feet) * Math.min(1, dt * 14 + (dt ? 0 : 1)) : Math.max(fl, walk.feet - 14 * dt);
  pcam.position.set(walk.x, walk.feet + 1.62 + Math.sin(walk.bob) * 0.035, -walk.n);
}
function updateEye() {
  if (!eye) return;
  pcam.rotation.order = 'YXZ'; pcam.rotation.set(eye.pitch, eye.yaw, 0);
  if (pcam.fov !== eye.fov) { pcam.fov = eye.fov; pcam.updateProjectionMatrix(); }
}
{
  let drag = null;
  let lastTap = null;
  const walkTo = (x, y) => {
    const r = canvas.getBoundingClientRect();
    const h = pickNDC(new THREE.Vector2(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1), pcam);
    if (h && walk) walk.auto = { x: h.x, n: -h.z };
  };
  canvas.addEventListener('pointerdown', (e) => {
    if (!eye) return;
    drag = [e.clientX, e.clientY]; canvas.setPointerCapture(e.pointerId);
    if (walk && e.pointerType === 'touch') {
      const now = performance.now();
      if (lastTap && now - lastTap.t < 320 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 30) { walkTo(e.clientX, e.clientY); lastTap = null; }
      else lastTap = { t: now, x: e.clientX, y: e.clientY };
    }
  });
  canvas.addEventListener('dblclick', (e) => { if (walk) walkTo(e.clientX, e.clientY); });
  addEventListener('keydown', (e) => { if (e.code === 'Escape' && walk) exitEye(); });
  canvas.addEventListener('pointermove', (e) => { if (!eye || !drag) return; const k = eye.fov / innerHeight * Math.PI / 180; eye.yaw += (e.clientX - drag[0]) * k; eye.pitch = Math.max(-1.2, Math.min(1.2, eye.pitch + (e.clientY - drag[1]) * k)); drag = [e.clientX, e.clientY]; });
  canvas.addEventListener('pointerup', () => { drag = null; });
  canvas.addEventListener('wheel', (e) => { if (!eye) return; e.preventDefault(); eye.fov = Math.max(10, Math.min(75, eye.fov * Math.exp(e.deltaY * 0.001))); }, { passive: false });
}
function presetPose(p) {
  const r = 4000, az = (p.az * Math.PI) / 180, el = (p.el * Math.PI) / 180;
  const target = P(p.t[0], p.t[2], p.t[1]);
  const offset = new THREE.Vector3(Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az)).multiplyScalar(r);
  const a = innerWidth / innerHeight;
  const zoom = (2 * FR) / (p.span * Math.max(1, 1.78 / a));
  return { target, offset, zoom };
}
function goPreset(i, instant = false) {
  document.querySelectorAll('#presets button').forEach((b, k) => b.classList.toggle('on', k === i));
  if (PRESETS[i].eye) { enterEye(PRESETS[i].eye); return; }
  exitEye();
  const to = presetPose(PRESETS[i]);
  if (instant) {
    controls.target.copy(to.target); camera.position.copy(to.target).add(to.offset); camera.zoom = to.zoom; camera.updateProjectionMatrix(); controls.update(); return;
  }
  const from = { target: controls.target.clone(), offset: camera.position.clone().sub(controls.target), zoom: camera.zoom };
  fly = { from, to, t: 0 };
}
function stepFly(dt) {
  if (!fly) return;
  fly.t = Math.min(1, fly.t + dt / 1.4);
  const e = fly.t < 0.5 ? 4 * fly.t ** 3 : 1 - (-2 * fly.t + 2) ** 3 / 2;
  const sA = new THREE.Spherical().setFromVector3(fly.from.offset), sB = new THREE.Spherical().setFromVector3(fly.to.offset);
  let dth = sB.theta - sA.theta; if (dth > Math.PI) dth -= 2 * Math.PI; if (dth < -Math.PI) dth += 2 * Math.PI;
  const s = new THREE.Spherical(sA.radius + (sB.radius - sA.radius) * e, sA.phi + (sB.phi - sA.phi) * e, sA.theta + dth * e);
  controls.target.lerpVectors(fly.from.target, fly.to.target, e);
  camera.position.copy(controls.target).add(new THREE.Vector3().setFromSpherical(s));
  camera.zoom = Math.exp(Math.log(fly.from.zoom) + (Math.log(fly.to.zoom) - Math.log(fly.from.zoom)) * e);
  camera.updateProjectionMatrix();
  if (fly.t >= 1) fly = null;
}

// ---------------------------------------------------------------- UI
function buildUI() {
  const pres = $('presets');
  PRESETS.forEach((p, i) => { const b = document.createElement('button'); b.textContent = p.label; b.onclick = () => goPreset(i); pres.appendChild(b); });
  document.querySelectorAll('#seasons button').forEach((b) => (b.onclick = () => { state.season = Number(b.dataset.s); applySeason(); }));
  $('time').oninput = (e) => { state.minute = Number(e.target.value); applyTime(); };
  $('play').onclick = () => { state.playing = !state.playing; $('play').classList.toggle('on', state.playing); };
  const speeds = [120, 60, 300];
  $('speed').onclick = () => { const i = (speeds.indexOf(state.daySeconds) + 1) % speeds.length; state.daySeconds = speeds[i]; $('speed').textContent = `하루 ${state.daySeconds >= 60 ? state.daySeconds / 60 + '분' : state.daySeconds + '초'}`; };
  $('traffic').onclick = () => { state.traffic = !state.traffic; applyCars(); };
  const lightNames = ['랜드마크 라이트', '다이아몬드 베일', '소등'];
  $('lightup').onclick = () => { state.light = (state.light + 1) % 3; $('lightup').textContent = '라이트업 · ' + lightNames[state.light]; applyTime(); };
  $('infoBtn').onclick = () => $('info').classList.toggle('open');
  $('info').onclick = (e) => { if (e.target.id === 'info') $('info').classList.remove('open'); };
  $('explain').textContent = MAP_HINT;
  $('walkBtn').onclick = () => {
    if (walk) { exitEye(); return; }
    if (eye) exitEye();
    const f = controls.target.clone().sub(camera.position);
    enterWalk(controls.target.x, -controls.target.z, Math.atan2(-f.x, -f.z));
  };
  $('compass').onclick = () => {
    if (eye) return;
    const off = camera.position.clone().sub(controls.target), sp = new THREE.Spherical().setFromVector3(off); sp.theta = 0;
    fly = { from: { target: controls.target.clone(), offset: off, zoom: camera.zoom }, to: { target: controls.target.clone(), offset: new THREE.Vector3().setFromSpherical(sp), zoom: camera.zoom }, t: 0 };
  };
  controls.onDoubleClick = (P) => {
    const off = camera.position.clone().sub(controls.target);
    fly = { from: { target: controls.target.clone(), offset: off, zoom: camera.zoom }, to: { target: P.clone(), offset: off.clone(), zoom: Math.min(controls.maxZoom, camera.zoom * 2.2) }, t: 0 };
  };
  {
    const J = $('joy'), K = J.firstElementChild; let jid = null, c0 = null;
    const set = (x, y) => { const R = 46, dx = x - c0[0], dy = y - c0[1], l = Math.hypot(dx, dy), k = l > R ? R / l : 1; K.style.transform = `translate(${dx * k}px, ${dy * k}px)`; joy.x = (dx * k) / R; joy.y = -(dy * k) / R; };
    J.addEventListener('pointerdown', (e) => { e.stopPropagation(); jid = e.pointerId; J.setPointerCapture(jid); const r = J.getBoundingClientRect(); c0 = [r.left + r.width / 2, r.top + r.height / 2]; set(e.clientX, e.clientY); });
    J.addEventListener('pointermove', (e) => { if (e.pointerId === jid) set(e.clientX, e.clientY); });
    const end = () => { jid = null; joy.x = joy.y = 0; K.style.transform = ''; };
    J.addEventListener('pointerup', end); J.addEventListener('pointercancel', end);
  }
  controls.addEventListener('start', () => { fly = null; document.querySelectorAll('#presets button').forEach((b) => b.classList.remove('on')); });
}

// ---------------------------------------------------------------- scale bar
function updateScale() {
  $('scalebar').parentElement.style.visibility = eye ? 'hidden' : '';
  if (eye) return;
  const mPerPx = (2 * FR) / camera.zoom / innerWidth;
  const nice = [5, 10, 20, 50, 100, 200, 500, 1000];
  let L = nice[0]; for (const v of nice) if (v / mPerPx < 120) L = v;
  $('scalebar').style.width = `${L / mPerPx}px`;
  $('scaletext').textContent = L >= 1000 ? `${L / 1000} km` : `${L} m`;
}

// ---------------------------------------------------------------- boot
const TEX = coarse ? 2048 : 4096;
async function loadData() {
  const res = await fetch('data.json');
  if (!res.ok) throw new Error('data.json');
  const total = Number(res.headers.get('content-length')) || 0;
  const reader = res.body.getReader(); const chunks = []; let got = 0;
  for (;;) { const { done, value } = await reader.read(); if (done) break; chunks.push(value); got += value.length; progress(`OSM 데이터 받는 중 ${(got / 1048576).toFixed(1)}${total ? ' / ' + (total / 1048576).toFixed(1) : ''} MB`); }
  const raw = JSON.parse(new TextDecoder().decode(await new Blob(chunks).arrayBuffer()));
  const d = O.decode(raw);
  d.dem = raw.dem; d.plateau = raw.plateau; d.graph = raw.graph; d.crossings = raw.crossings; d.pois = raw.pois || []; d.public = raw.public || { sub: [], school: [] };
  return d;
}
async function loadBin(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(url);
  const total = Number(res.headers.get('content-length')) || 0;
  const reader = res.body.getReader(); const chunks = []; let got = 0;
  for (;;) { const { done, value } = await reader.read(); if (done) break; chunks.push(value); got += value.length; progress(`PLATEAU 건물 받는 중 ${(got / 1048576).toFixed(1)}${total ? ' / ' + (total / 1048576).toFixed(1) : ''} MB`); }
  let blob = new Blob(chunks);
  if (url.endsWith('.txt')) { const b = atob(await blob.text()), u8 = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u8[i] = b.charCodeAt(i); blob = new Blob([u8]); }
  const head = new Uint8Array(await blob.slice(0, 2).arrayBuffer());
  if (head[0] === 0x1f && head[1] === 0x8b) return new Response(blob.stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  return blob.arrayBuffer();
}
async function loadOrtho() {
  // optional hero-zone aerial photo (GSI seamless photo, resampled by tools/ortho.py)
  try {
    const r = await fetch('ortho.json'); if (!r.ok) return null;
    const meta = await r.json();
    const img = new Image(); img.src = 'ortho.jpg'; await img.decode();
    const cv = W.makeCanvas(img.width, img.height), g = cv.getContext('2d'); g.drawImage(img, 0, 0);
    meta.img = cv; meta.px = g.getImageData(0, 0, img.width, img.height).data;
    return meta;
  } catch (e) { return null; }
}
async function boot() {
  buildUI();
  const data = await loadData();
  data.sitePaint = S.paintSite; data.siteBlock = (x, n) => S.inSite(x, n) || LM.blocks(x, n);
  progress('지형 계산 중');
  await tick();
  W.setRiver(data.river);
  if (data.dem) W.setDEM(data.dem); else W.buildHeightCache();
  const mask = O.buildMask(data);
  // stage 1: grade the ground for streets and building pads before anything is placed on it
  const graded = GR.gradeTerrain(RD.decodeGraph(data.graph), data.plateau, GRADE_ZONE, data.siteBlock);
  W.setGraded(graded.grid, graded.N);
  data.pads = graded.pads;
  progress('지면 그리는 중');
  await tick();
  ROADU.uOpen.value = O.buildOpenTex(data, mask); streetSeason();
  const terrain = buildTerrain(O.paintGround(data, state.season, TEX, renderer, mask));
  const drop = buildDropShadow();
  scene.add(terrain, buildPlinth(), drop, GR.buildWalls(graded.walls));
  progress('건물 세우는 중');
  await tick();
  progress('PLATEAU 건물 받는 중');
  const G = RD.decodeGraph(data.graph);
  data.G = G; data.onRoad = RD.makeRoadTest(G, data.crossings);
  // the two ground distance fields are built on worker threads while the rest of the scene loads
  const RN = coarse ? 2048 : 4096, tF = performance.now();
  { const far = new THREE.DataTexture(new Uint8Array([255, 255, 255, 0]), 1, 1, THREE.RGBAFormat); far.needsUpdate = true; ROADU.uLot.value = far; }
  const fields = Promise.all([offload(RD.roadField, RD.roadArgs(G, RN)), offload(lotField, lotArgs(data))]).then(([r, l]) => {
    ROADU.uRoad.value = RD.roadTex(r, RN); ROADU.uRT.value = 1 / RN; ROADU.uLot.value = lotTex(l); window.__lot = true;
    console.log('ground fields', Math.round(performance.now() - tF), 'ms');
  });
  const B = O.buildPlateau(data.plateau, await loadBin('bldg.b64.txt'), data.onRoad, data.pads);
  // which facade exists at a given height (setback floors): bi -> wall records
  const planesBy = new Map(); for (const P of B.planes) { if (!planesBy.has(P.bi)) planesBy.set(P.bi, []); planesBy.get(P.bi).push(P); }
  data.planesBy = planesBy;
  data.wallAt = (bi, x, n, y) => { const L = planesBy.get(bi); if (!L) return false; const z = -n; return L.some((P) => Math.abs(P.nx * x + P.nz * z - P.off) < 0.8 && O.planeCovers(P, -P.nz * x + P.nx * z, y, 0.1)); };
  // ---- face-based facades for every wall face (layout fitted per face; 3D rebuild near the viewer)
  const resid = new Map();
  data.plateau.forEach((e, bi) => {
    const kind = e[2], H = e[3];
    if (e[4] === 'ナインアワーズ' || LM_SKIP_N.has(e[4]) || LM_SKIP_I.has(bi)) return;
    const r = kind === 2 || (kind === 0 && H > 6.5) || (kind === 4 && H > 6.5 && hh1(bi) < 0.5);
    if (r && H >= 6 && H <= 45) resid.set(bi, H <= 10.5 && hh1(bi * 3.7) < 0.55 ? 'apato' : 'bal');
  });
  const fplanes = B.planes.filter((P) => P.type !== 3 && P.type !== 5 && P.s1 - P.s0 > 1.5 && P.y1 - P.y0 > 2.6);
  for (const P of fplanes) {
    const m = resid.get(P.bi);
    if (m && P.s1 - P.s0 >= 5) {
      const at = (sv, out) => { const x = -P.nz * sv + P.nx * (P.off + out), z = P.nx * sv + P.nz * (P.off + out); return [x, -z]; };
      const sm = (P.s0 + P.s1) / 2;
      let street = false; for (const d of [2.5, 5, 8]) { const [x, n] = at(sm, d); if (data.onRoad(x, n, 0.5, 12)) { street = true; break; } }
      const [x1, n1] = at(sm, 1.3);
      if (street && !data.onRoad(x1, n1, -0.3, 12)) P.bal = m;
    }
    // highest ground along the foot of the face: no window or shop band may start below it
    { let g = -1e9; const m = Math.ceil((P.s1 - P.s0) / 2); for (let k = 0; k <= m; k++) { const sv = P.s0 + (P.s1 - P.s0) * k / m, x = -P.nz * sv + P.nx * (P.off + 0.6), z = P.nx * sv + P.nz * (P.off + 0.6); g = Math.max(g, W.height(x, -z)); } P.gTop = g; }
    P.lay = faceLayout(P); P.pilot = true;
  }
  // ---- stage 4: one floor grid per building + ground-floor types (FLOOR_ZONE = pilot area; null = whole map)
  let SIGN = null;
  {
    const by = new Map();
    const tctx = tenantContext(data, { zone: SIGN_ZONE, skip: (i, name) => name === 'ナインアワーズ' || LM_SKIP_N.has(name) || LM_SKIP_I.has(i), resid }), plans = [];
    SIGN = { tctx, plans, by }; window.__sign = SIGN;
    for (const P of fplanes) {
      if (FLOOR_ZONE) { const sm = (P.s0 + P.s1) / 2, x = -P.nz * sm + P.nx * P.off, n = -(P.nx * sm + P.nz * P.off); if (x < FLOOR_ZONE[0] || x > FLOOR_ZONE[1] || n < FLOOR_ZONE[2] || n > FLOOR_ZONE[3]) continue; }
      if (!by.has(P.bi)) by.set(P.bi, []); by.get(P.bi).push(P);
    }
    for (const [bi, L] of by) {
      let ref = L[0], ra = -1; for (const P of L) { const ar = (P.s1 - P.s0) * (P.y1 - P.y0); if (ar > ra) { ra = ar; ref = P; } }
      const T = ref.type, mode = resid.get(bi), G = buildingGrid(T, mode, ref.g0, L, tctx.hasGround(bi));
      let front = null;
      for (const P of L) {
        const oldLay = P.lay; P.lay = faceLayoutB(P, G); P.gt = 0; P.ent = -1;
        // rooftop structures and odd slivers that fit no storey of the grid keep their own layout
        if (!P.lay.rows && oldLay.rows) { P.lay = oldLay; }
        if (QS.has('shot')) (window.__fl = window.__fl || []).push([bi, P.type, +P.y0.toFixed(1), +P.y1.toFixed(1), +(P.gTop ?? -99).toFixed(1), +P.g0.toFixed(1), +ref.y1.toFixed(1), oldLay.rows, +oldLay.fh.toFixed(2), P.lay.rows, +P.lay.fh.toFixed(2), +P.lay.base.toFixed(1), +P.lay.GF.toFixed(1), +(P.s1 - P.s0).toFixed(0)]);
        if (P.lay.GF <= 0 || !P.lay.cols) continue;
        const sm = (P.s0 + P.s1) / 2;
        for (const d of [2.5, 5, 8]) { const x = -P.nz * sm + P.nx * (P.off + d), z = P.nx * sm + P.nz * (P.off + d); if (data.onRoad(x, -z, 0.5, 12)) { P.street = true; break; } }
        if (P.street && (!front || P.s1 - P.s0 > front.s1 - front.s0)) front = P;
      }
      const r = hh1(bi * 9.7 + 1.3);
      const gt = mode === 'bal' ? (r < 0.45 ? 4 : r < 0.8 ? 2 : 1) : T === 1 || T === 4 ? (r < 0.5 ? 2 : 1) : T === 2 ? (r < 0.6 ? 1 : 3) : 1;
      for (const P of L) if (P.street && P.lay.GF > 0) P.gt = gt;
      if (front) front.ent = gt === 4 ? 0 : Math.floor(front.lay.cols / 2);
      // real tenants (OpenStreetMap) and fill-ins take their bays; a face with a shop is a shopfront
      const plan = planBuilding(tctx, bi, L, front);
      if (plan) { plans.push(plan); for (const P of L) { if (P.shops && P.shops.length) P.gt = 1; P.nb = 1; } }
    }
  }
  {
    const pos = B.geo.attributes.position, nrm = B.geo.attributes.normal, col = B.geo.attributes.color, N = pos.count;
    const fa = new Float32Array(N * 4), fb = new Float32Array(N * 4);
    const byKey = new Map();
    for (const P of fplanes) { if (!P.lay.cols || !P.lay.rows) continue; const k = Math.round(Math.atan2(P.nz, P.nx) / 0.012) + '_' + Math.round(P.off / 0.25); if (!byKey.has(k)) byKey.set(k, []); byKey.get(k).push(P); }
    for (let i = 0; i < N; i++) {
      let nx = nrm.getX(i), nz = nrm.getZ(i); if (Math.abs(nrm.getY(i)) > 0.05) continue;
      const x = pos.getX(i), z = pos.getZ(i);
      const hl = Math.hypot(nx, nz); nx /= hl; nz /= hl;
      const ang = Math.atan2(nz, nx), off = nx * x + nz * z, sv = -nz * x + nx * z, y = pos.getY(i);
      let hit = null;
      for (const da of [0, -1, 1]) { for (const dof of [0, -1, 1]) {
        const L = byKey.get((Math.round(ang / 0.012) + da) + '_' + (Math.round(off / 0.25) + dof)); if (!L) continue;
        for (const P of L) if (Math.abs(P.nx * x + P.nz * z - P.off) < 0.3 && sv > P.s0 - 0.3 && sv < P.s1 + 0.3 && y > P.y0 - 0.3 && y < P.y1 + 0.3) { hit = P; break; }
        if (hit) break; } if (hit) break; }
      if (!hit) continue;
      if (!hit.vc && col) { const cy = y - hit.y0; if (cy > 1.5 || hit.y1 - hit.y0 < 4) hit.vc = [col.getX(i), col.getY(i), col.getZ(i)]; }
      const L = hit.lay;
      fa.set([L.s0, L.W, L.cols, L.rows], i * 4); fb.set([L.base, L.fh, L.corner, Math.round(L.GF * 10) + (hit.bal === 'apato' ? 200 : hit.bal ? 100 : 0) + (L.grid ? (hit.nb && hit.gt === 1 ? 7 : hit.nb && hit.gt === 3 ? 8 : hit.gt) * 1000 + (hit.ent + 1) * 10000 : 9000)], i * 4);   // GF x10 | balcony mode | ground-floor type (9 = old style) | entrance bay + 1
    }
    B.geo.setAttribute('aFace', new THREE.BufferAttribute(fa, 4)); B.geo.setAttribute('aFace2', new THREE.BufferAttribute(fb, 4));
    const zd = new Float32Array(B.detail.attributes.position.count * 4);
    B.detail.setAttribute('aFace', new THREE.BufferAttribute(zd, 4)); B.detail.setAttribute('aFace2', new THREE.BufferAttribute(zd, 4));
  }
  const bMain = buildingMesh(B.geo), bDet = buildingMesh(B.detail);
  scene.add(bMain, bDet);
  // street-facing residential walls already carry 3D balconies (balcony.js): no window modules there
  const winMods = new WindowModules(B.planes, (P) => P.balcony);
  scene.add(winMods.mesh);
  const facades = new Facades(fplanes); scene.add(facades.group); console.log('pilot planes', facades.planes.length, 'bal', fplanes.filter((P) => P.bal).length);
  console.log('planes', B.planes.length);
  progress('도쿄타워 세우는 중');
  await tick();
  const towerBase = W.height(0, 0) - 1;
  U.uTB.value = towerBase;
  const tower = buildTower(towerBase);
  patchTower(tower.beams.material);
  scene.add(tower.group);
  tower.group.rotation.y = S.TOWER_ROT;
  const ft = buildFootTown(towerBase + 1); ft.rotation.y = S.TOWER_ROT; scene.add(ft);
  progress('나무 심는 중');
  await tick();
  streetSeason();
  window.__data = data; window.__fp = fplanes; window.__panFrame = () => { pc.valid = false; pc.lp.copy(camera.position); panFrame(); }; window.__panBlit = () => { camera.updateMatrixWorld(); panFrame(); return [pc.blits, pc.draws]; };
  const trees = buildTrees(O.buildTreeList(data, mask));
  scene.add(trees.grp);
  let site = S.buildSite(data, mask, state.season); scene.add(site);
  const nh = NHm.buildNineHours(state.season); scene.add(nh);
  const lm = LM.buildLandmarks(state.season); scene.add(lm);
  const stores = buildStores(data, (i, name) => name === 'ナインアワーズ' || LM_SKIP_N.has(name) || LM_SKIP_I.has(i));
  lm.add(stores); lm.userData.night.push(...stores.userData.night);
  buildCutTextures();
  scene.add(NHm.buildPoles(data, [[NHm.NH.x, NHm.NH.n, 270], [669.5, 73.7, 200]]));
  progress('도로망 구성 중');
  await tick();
  const decks = RD.buildDecks(G); scene.add(decks);
  scene.add(RD.buildRiver(data.river, state.season));
  let roadMesh = RD.buildRoadMeshes(G, data.crossings, state.season, data.pits);
  scene.add(roadMesh);
  const traffic = new RD.Traffic(G);
  scene.add(traffic.group);
  lampAng = (x, n, a) => {
    let best = null, bd = 1e9;
    for (const e of G.edges) { if (e.up || e.c > 12) continue; for (let i = 0; i < e.p.length - 1; i++) { const [ax, an] = e.p[i], [bx, bn] = e.p[i + 1]; if (Math.abs(ax - x) > 40 && Math.abs(bx - x) > 40) continue; const dx = bx - ax, dn = bn - an, L2 = dx * dx + dn * dn || 1, t = Math.max(0, Math.min(1, ((x - ax) * dx + (n - an) * dn) / L2)); const px = ax + dx * t, pn = an + dn * t, d = (px - x) ** 2 + (pn - n) ** 2; if (d < bd) { bd = d; best = [px, pn]; } } }
    return best ? Math.atan2(best[1] - n, best[0] - x) : a;
  };
  const lamps = buildLamps(O.lampPoints(data), [...tower.lamps.map(([x, y, z]) => { const c = Math.cos(S.TOWER_ROT), s = Math.sin(S.TOWER_ROT); const X = x * c + z * s, Z = -x * s + z * c; return [X, y + towerBase, -Z]; }), ...B.tops, ...lm.userData.tops]);
  scene.add(lamps.mesh, lamps.pole, lamps.red, lamps.pools);
  const poles = buildPoles(data, (x, n) => data.siteBlock(x, n)); scene.add(poles); console.log('poles', poles.userData.count);
  const props = buildProps(data, (i, name) => name === 'ナインアワーズ' || LM_SKIP_N.has(name) || LM_SKIP_I.has(i), CUTS, (i) => SIGN.tctx.done.has(i)); scene.add(props); console.log('props', JSON.stringify(props.userData.counts));
  const signs = buildSigns(data, (i, name) => name === 'ナインアワーズ' || LM_SKIP_N.has(name) || LM_SKIP_I.has(i) || SIGN.tctx.done.has(i), CUTS); scene.add(signs); props.userData.night.push(...signs.userData.night); console.log('signs', JSON.stringify(signs.userData.counts));
  { const pb = buildPublic(data); scene.add(pb); props.userData.night.push(...pb.userData.night.map((m) => [m, 0.9, 0.1])); console.log('public', JSON.stringify(pb.userData.counts)); }
  { const s2 = buildSigns2(SIGN.tctx, SIGN.plans, SIGN.by, data.onRoad, coarse); SIGN.miss = s2.userData.miss; scene.add(s2); props.userData.night.push(...s2.userData.night); console.log('signs2', JSON.stringify(s2.userData.counts)); }
  // balconies are part of the face-based facades now (facade.js)
  const furn = buildStreet(data); scene.add(furn); console.log('street', JSON.stringify(furn.userData.counts));
  const park = buildParking(data); scene.add(park); props.userData.night.push(...park.userData.night); console.log('parking', JSON.stringify(park.userData.counts));
  world = { data, mask, terrain, trees, traffic, lamps, tower, G, roadMesh, drop, bDet, bMain, site, nh, lm, ft, stores, poles, props, winMods, facades };
  for (const mm of traffic.meshes) { mm.body.userData.dynamic = mm.det.userData.dynamic = true; } traffic.lights.userData.dynamic = true;
  trees.grp.traverse((o) => { o.userData.dynamic = true; });
  lm.remove(stores); console.log('merged', [lm, stores, nh, ft, site].map((g) => mergeStatic(g).join('>')).join(' ')); lm.add(stores);
  console.log('tiled meshes', tileize(scene), tileStats().join('/'));
  terrain.userData.fine(2);
  buildHeightField([terrain, bMain, bDet, lm, nh, site, ft, decks]);
  addHAO(terrain.material, 0.9); addHAO(bMain.material); addHAO(bDet.material);
  for (const r of [lm, nh, site, ft, decks]) haoTree(r, 0.9);
  setTimeout(() => { for (const m of pickList()) ensureBVH(m); }, 1500);
  await fields;
  applyCars();
  sanitizeGeo(scene);
  seasonTrees(trees, state.season);
  applySeason();
    goPreset(Number(QS.get('v') ?? 0), true);
  document.body.classList.add('ready');
  $('stats').textContent = `건물 ${data.plateau.length.toLocaleString()} · 나무 ${trees.trees.length.toLocaleString()} · 차량 ${traffic.cars.length.toLocaleString()}`;
  if (QS.has('shot')) { window.__shift = (dx, dz) => { controls.target.x += dx; controls.target.z += dz; camera.position.x += dx; camera.position.z += dz; }; window.__render = (n = 1, force = true) => { for (let i = 0; i < n; i++) { updateEye(); skyDome.visible = !!eye; if (eye) skyDome.position.copy(pcam.position); if (!eye) controls.update(); fitShadow(force); updateScale(); updateNear(); world.terrain.userData.lod(eye ? 0 : (2 * FR / camera.zoom) / innerWidth, pcam.position.x, pcam.position.z); if ((world.trees.imp && world.trees.imp.setView(camera), world.trees.far(!eye && (2 * FR / camera.zoom) / innerWidth > 0.55, !eye && 2 * FR / camera.zoom >= 380))) sun.shadow.needsUpdate = true; tileLOD(eye ? 0 : (2 * FR / camera.zoom) / innerWidth, pcam.position.x, pcam.position.y, pcam.position.z, innerHeight / (2 * Math.tan((pcam.fov * Math.PI) / 360))); { const span = 2 * FR / camera.zoom, w = world.poles.userData.wires; w.visible = !!eye || span < 700; w.material.opacity = eye ? 0.9 : 0.9 * Math.min(1, (700 - span) / 300); } composer.render(); } return true; }; window.__cam = (x, n, y, az, el, span) => { PRESETS.push({ id: 'dbg', label: '', t: [x, y, n], az, el, span }); goPreset(PRESETS.length - 1, true); }; window.__step = (t) => { for (let i = 0; i < t * 30; i++) world.traffic.update(1 / 30); }; window.__direct = () => { renderer.setRenderTarget(null); renderer.render(scene, camera); }; window.__stats = () => { const I = renderer.info; I.autoReset = false; I.reset(); const t0 = performance.now(); composer.render(); renderer.getContext().finish(); const dt = performance.now() - t0; let meshes = 0, vis = 0; scene.traverse((o) => { if (o.isMesh) { meshes++; if (o.visible) vis++; } }); const r = { shadow: sun.shadow.needsUpdate, tris: I.render.triangles, calls: I.render.calls, ms: Math.round(dt), meshes, programs: I.programs.length, geos: I.memory.geometries, tex: I.memory.textures, px: renderer.getDrawingBufferSize(new THREE.Vector2()).toArray() }; I.autoReset = true; return r; }; window.__info = () => { composer.render(); return [renderer.info.render.triangles, renderer.info.render.calls]; }; window.__pick = (px, py) => { const rc = new THREE.Raycaster(); rc.setFromCamera(new THREE.Vector2(px / innerWidth * 2 - 1, -(py / innerHeight) * 2 + 1), camera); const h = rc.intersectObjects(scene.children, true)[0]; return h ? [h.object.type, h.point.x.toFixed(0), h.point.y.toFixed(0), (-h.point.z).toFixed(0), h.faceIndex, h.object.geometry.attributes.aInfo ? Array.from(h.object.geometry.attributes.aInfo.array.slice(h.face.a * 4, h.face.a * 4 + 4)).map((v) => v.toFixed(2)) : null] : null; }; window.__dbg = () => [controls.target.toArray().map(Math.round), camera.position.toArray().map(Math.round), camera.zoom.toFixed(2)]; window.__eye = (w, yawDeg, pitchDeg, fov) => { enterEye(w); if (yawDeg != null) { eye.yaw += yawDeg * Math.PI / 180; eye.pitch += pitchDeg * Math.PI / 180; } if (fov) eye.fov = fov; updateEye(); fitShadow(true); }; window.__walk = (x, n, yawDeg, snap) => enterWalk(x, n, yawDeg * Math.PI / 180, snap !== false); window.__walkStep = (sec, keys) => { keys.forEach((k) => controls.keys.add(k)); for (let i = 0; i < sec * 30; i++) stepWalk(1 / 30); keys.forEach((k) => controls.keys.delete(k)); return walk && [walk.x.toFixed(1), walk.n.toFixed(1), walk.feet.toFixed(2)]; }; window.__ctl = controls; window.__hao = HAOU; window.__cuts = CUTS; window.__ready = true; window.__scene = scene; window.__h = W.height; window.__camera = camera; window.__H = W.height; window.__V3 = THREE.Vector3; window.__world = world; return; }
  requestAnimationFrame(loop);
}

let last = performance.now();
// on-demand drawing: a still view costs nothing; any input, UI change, camera motion or animation redraws
let redraw = 3, lastBlink = -1, _idleN = 0, _swapSig = -1;
const _drs = { last: 0, ema: 0, n: 0, motion: 1, rest: 0, mv: 0, fr: 0 }; window.__drs = _drs;
function setDRS(v) { if (Math.abs(v - drs) < 0.01) return; drs = v; renderer.setPixelRatio(pixelRatio()); composer.setPixelRatio(pixelRatio()); }
// ?hud : frame time / draw calls / triangles overlay, to compare devices and builds
const HUD = QS.has('hud') ? Object.assign(document.body.appendChild(document.createElement('div')), { style: 'position:fixed;left:12px;bottom:64px;z-index:99;font:12px/1.5 ui-monospace,monospace;background:rgba(0,0,0,.72);color:#dff;padding:6px 10px;border-radius:8px;white-space:pre;pointer-events:none' }) : null;
const _hud = { n: 0, cpu: 0, dt: 0 };
function hudFrame(cpu, dt) {
  _hud.n++; _hud.cpu += cpu; _hud.dt += dt;
  if (_hud.n < 20) return;
  const I = renderer.info, px = renderer.getDrawingBufferSize(new THREE.Vector2());
  HUD.textContent = `${(1 / (_hud.dt / _hud.n)).toFixed(0)} fps  res ${(_drs.motion * 100).toFixed(0)}%  (cpu ${(_hud.cpu / _hud.n).toFixed(1)} ms)\ncalls ${I.render.calls}  tris ${(I.render.triangles / 1e6).toFixed(2)} M\n${px.x}x${px.y}  geo ${I.memory.geometries} tex ${I.memory.textures}`;
  _hud.n = 0; _hud.cpu = 0; _hud.dt = 0;
}
const _lastCam = new THREE.Matrix4(), _lastProj = new THREE.Matrix4();
// ---- pan cache (after Namsan): while the map is dragged, the scene is drawn once for an area 1.5x the screen,
// and the following frames only slide that picture -- no scene pass, no shadow pass -- until the drag leaves the
// margin or stops. Only translation qualifies (the camera is orthographic, so a pan is an exact shift);
// rotation, zoom, moving traffic and the time-lapse draw normally. At rest the frame is redrawn at full sharpness.
const PAN_REST = Number(QS.get('panrest') ?? 90);
const PAN_S = 1.5, PAN_M = (PAN_S - 1) / (2 * PAN_S);
const panOn = !QS.has('nopan') && (!QS.has('shot') || QS.has('pan'));
const pc = { valid: false, dirty: false, t: 0, cam: new THREE.OrthographicCamera(), q: new THREE.Quaternion(), zoom: 0, lq: new THREE.Quaternion(), lz: 0, lp: new THREE.Vector3(), tex: null, blits: 0, draws: 0 };
window.__pan = pc; window.__camera = camera;
// The cached picture is the scene pass only (colour + depth, before haze, bloom, tone mapping and grading). A slid
// frame feeds a crop of it into the normal post chain in place of the scene pass, so everything that is fixed to
// the screen -- depth haze, vignette, the background gradient -- is computed fresh and stays exact.
let panRT = null;
const cropPass = new ShaderPass({
  uniforms: { tC: { value: null }, tD: { value: null }, tBg: { value: bgTex }, off: { value: new THREE.Vector2() }, inv: { value: 1 / PAN_S }, dOff: { value: 0 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
  fragmentShader: `uniform sampler2D tC, tD, tBg; uniform vec2 off; uniform float inv, dOff; varying vec2 vUv;
    void main(){
      vec2 uc = 0.5 + (vUv - 0.5) * inv + off;
      vec4 c = texture2D(tC, uc);
      // the background (alpha 0 in the cache) is put back where it belongs on screen
      c.rgb += (1.0 - clamp(c.a, 0.0, 1.0)) * (texture2D(tBg, vec2(0.5, vUv.y)).rgb - texture2D(tBg, vec2(0.5, uc.y)).rgb);
      gl_FragColor = vec4(c.rgb, 1.0);
      // a pan along the ground also moves the camera along its view axis: the cached depths shift by a constant
      float d = texture2D(tD, uc).x; gl_FragDepth = d >= 0.99999 ? 1.0 : clamp(d + dOff, 0.0, 0.99998);
    }`,
});
cropPass.material.depthFunc = THREE.AlwaysDepth; cropPass.material.depthTest = true; cropPass.material.depthWrite = true;
cropPass.enabled = false; composer.insertPass(cropPass, 0);
const _pr = new THREE.Vector3(), _pu = new THREE.Vector3(), _pd = new THREE.Vector3();
function panFrame() {
  const cam = camera, e = cam.matrixWorld.elements;
  _pr.set(e[0], e[1], e[2]); _pu.set(e[4], e[5], e[6]);
  const Wc = ((cam.right - cam.left) / cam.zoom) * PAN_S, Hc = ((cam.top - cam.bottom) / cam.zoom) * PAN_S;
  let ox = 0, oy = 0, ok = pc.valid && pc.zoom === cam.zoom && pc.q.angleTo(cam.quaternion) < 1e-5;
  if (ok) { _pd.copy(cam.position).sub(pc.cam.position); ox = _pd.dot(_pr) / Wc; oy = _pd.dot(_pu) / Hc; ok = Math.abs(ox) <= PAN_M && Math.abs(oy) <= PAN_M; }
  if (!ok) {
    // redraw the cache, centred a little ahead in the direction of travel
    _pd.copy(cam.position).sub(pc.lp); let vx = _pd.dot(_pr) / Wc, vy = _pd.dot(_pu) / Hc; const vl = Math.hypot(vx, vy) || 1; vx /= vl; vy /= vl;
    const lead = PAN_M * 0.7, rc = pc.cam;
    rc.copy(cam); rc.left = cam.left * PAN_S; rc.right = cam.right * PAN_S; rc.top = cam.top * PAN_S; rc.bottom = cam.bottom * PAN_S;
    rc.position.addScaledVector(_pr, vx * lead * Wc).addScaledVector(_pu, vy * lead * Hc);
    rc.updateProjectionMatrix(); rc.updateMatrixWorld();
    fitShadow(false, rc, 0.6);
    const w = composer.readBuffer.width, h = composer.readBuffer.height;
    if (!panRT || panRT.width !== w || panRT.height !== h) {
      if (panRT) panRT.dispose();
      panRT = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthTexture: new THREE.DepthTexture(w, h) });
    }
    renderer.setRenderTarget(panRT); renderer.clear(); renderer.render(scene, rc); renderer.setRenderTarget(null);
    pc.valid = true; pc.zoom = cam.zoom; pc.q.copy(cam.quaternion); pc.draws++;
    ox = -vx * lead; oy = -vy * lead;
  } else pc.blits++;
  const u = cropPass.uniforms; u.tC.value = panRT.texture; u.tD.value = panRT.depthTexture; u.off.value.set(ox, oy);
  _pd.copy(pc.cam.position).sub(cam.position); u.dOff.value = -(_pd.x * e[8] + _pd.y * e[9] + _pd.z * e[10]) / (cam.far - cam.near);   // forward = -Z column
  renderPass.enabled = false; cropPass.enabled = true;
  composer.render();
  renderPass.enabled = true; cropPass.enabled = false;
  pc.dirty = true; pc.t = performance.now();
}
function invalidate() { redraw = Math.max(redraw, 3); sun.shadow.needsUpdate = true; pc.valid = false; pc.r1 = (pc.r1 || 0) + 1; }
// pointer movement only asks for frames: the camera code decides whether the shadow map or the pan cache is stale
// (it used to force a shadow pass on every pointer event, which undid the shadow hold while dragging)
let soft = 0;
function poke() { soft = 3; }
for (const ev of ['keydown', 'keyup', 'input', 'change', 'click', 'visibilitychange']) addEventListener(ev, invalidate, { passive: true });
for (const ev of ['pointerdown', 'pointermove', 'pointerup', 'wheel', 'touchmove']) addEventListener(ev, poke, { passive: true });
function loop(now) {
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  U.uTime.value = now / 1000;
  if (state.playing) { state.minute = (state.minute + (1440 / state.daySeconds) * dt) % 1440; applyTime(); }
  if (state.traffic) world.traffic.update(dt);
  // aviation lights blink
  const blink = Math.sin(now / 1000 * Math.PI * 1.0) > 0.2 ? 1 : 0.15;
  world.lamps.red.material.color.setRGB(5 * blink * (0.3 + 0.7 * U.uNight.value), 0.25 * blink, 0.2 * blink);
  stepFly(dt);
  stepWalk(dt);
  updateEye();
  skyDome.visible = !!eye; if (eye) skyDome.position.copy(pcam.position);
  skyU.uTime.value = now / 1000;
  if (!eye) controls.update();
  $('compass').firstElementChild.style.transform = `rotate(${-new THREE.Spherical().setFromVector3(camera.position.clone().sub(controls.target)).theta}rad)`;
  fitShadow(false);
  updateScale();
  updateNear();
  world.terrain.userData.lod(eye ? 0 : (2 * FR / camera.zoom) / innerWidth, pcam.position.x, pcam.position.z); if ((world.trees.imp && world.trees.imp.setView(camera), world.trees.far(!eye && (2 * FR / camera.zoom) / innerWidth > 0.55, !eye && 2 * FR / camera.zoom >= 380))) sun.shadow.needsUpdate = true; tileLOD(eye ? 0 : (2 * FR / camera.zoom) / innerWidth, pcam.position.x, pcam.position.y, pcam.position.z, innerHeight / (2 * Math.tan((pcam.fov * Math.PI) / 360))); { const span = 2 * FR / camera.zoom, w = world.poles.userData.wires; w.visible = !!eye || span < 700; w.material.opacity = eye ? 0.9 : 0.9 * Math.min(1, (700 - span) / 300); }
  const cam = curCam(); cam.updateMatrixWorld();
  const moved = !_lastCam.equals(cam.matrixWorld) || !_lastProj.equals(cam.projectionMatrix);
  const bl = U.uNight.value > 0.05 ? blink : 0;
  { const sig = world.facades.kinds.box.count + 7 * world.trees.det.active().size + 13 * world.winMods.mesh.count; if (sig !== _swapSig) { _swapSig = sig; sun.shadow.needsUpdate = true; } }
  if (state.playing || (state.traffic && world.traffic.meshes[0].body.castShadow)) sun.shadow.needsUpdate = true;
  if (_drs.rest && performance.now() > _drs.rest && drs < 1) { _drs.rest = 0; redraw = Math.max(redraw, 1); }
  // pan cache: a frame qualifies when the map camera only translated since the last frame
  const pan = panOn && moved && !eye && !walk && !state.playing && !state.traffic && cam === camera && pc.lz === cam.zoom && pc.lq.angleTo(cam.quaternion) < 1e-5 && _lastProj.equals(cam.projectionMatrix);
  if (pc.dirty && !moved && performance.now() - pc.t > PAN_REST) { pc.dirty = false; pc.valid = false; pc.r2 = (pc.r2 || 0) + 1; redraw = Math.max(redraw, 1); }
  const idle = eye && !moved && (_idleN = (_idleN + 1) % 8) !== 0;
  // a pointer event alone does not redraw while a dragged (cached) picture is on screen: it is already right
  const softNow = soft > 0 && !(pc.dirty && !moved);
  if ((moved || redraw > 0 || softNow || state.playing || state.traffic || eye || walk || bl !== lastBlink) && !(idle && !redraw && !softNow && !state.playing && !state.traffic)) {
    // adaptive resolution
    if (!QS.has('shot') && !QS.has('nodrs') && !pan) {
      const now2 = performance.now(), gap = now2 - _drs.last; _drs.last = now2;
      const moving = moved || walk || state.playing || state.traffic; _drs.fr++; if (moving) _drs.mv++;
      if (moving && gap < (QS.has('drstest') ? 9000 : 400)) {
        _drs.ema = _drs.ema ? _drs.ema * 0.85 + gap * 0.15 : gap; _drs.n++;
        if (_drs.n > 8 && _drs.ema > 23 && _drs.motion > 0.5) { _drs.motion = Math.max(0.5, _drs.motion * 0.84); _drs.n = 0; _drs.ema = 0; }
        else if (_drs.n > 45 && _drs.ema < 11.5 && _drs.motion < 1) { _drs.motion = Math.min(1, _drs.motion * 1.12); _drs.n = 0; _drs.ema = 0; }
        _drs.rest = now2 + 180;
        setDRS(_drs.motion);
      } else if (!moving && now2 > _drs.rest) { _drs.n = 0; _drs.ema = 0; setDRS(1); }
    }
    if (HUD) { renderer.info.autoReset = false; renderer.info.reset(); }
    const tR = performance.now();
    if (pan) panFrame(); else { composer.render(); pc.valid = false; pc.r3 = (pc.r3 || 0) + 1; }
    if (HUD) hudFrame(performance.now() - tR, dt);
    _lastCam.copy(cam.matrixWorld); _lastProj.copy(cam.projectionMatrix); lastBlink = bl;
    pc.lq.copy(cam.quaternion); pc.lz = cam.zoom || 0; pc.lp.copy(cam.position);
    if (redraw > 0) redraw--;
    if (soft > 0) soft--;
  }
  requestAnimationFrame(loop);
}

addEventListener('resize', () => {
  renderer.setPixelRatio(pixelRatio()); composer.setPixelRatio(pixelRatio()); invalidate();
  renderer.setSize(innerWidth, innerHeight); composer.setSize(innerWidth, innerHeight); frustum();
  pcam.aspect = innerWidth / innerHeight; pcam.updateProjectionMatrix();
});
boot().catch((e) => { console.error(e); progress('초기화 실패: ' + e.message); });
