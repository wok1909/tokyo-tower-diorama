import * as THREE from 'three';

// Map-style camera controls for the orthographic diorama camera.
//  mouse : left-drag = grab & pan (the point under the cursor sticks to it)
//          right-drag / shift·alt·ctrl·⌘ + drag = rotate & tilt around the point under the cursor
//          wheel / trackpad pinch = zoom toward the cursor, double-click = fly in to that point
//  touch : 1 finger = pan, 2 fingers = pinch-zoom + twist-rotate + pan, 2 fingers dragged up/down together = tilt
//  keys  : WASD / arrows = pan, Q/E = rotate, R/F = tilt, +/- = zoom
// The state lives in camera.position / target / camera.zoom, so preset fly-ins can write them directly.
export class MapControls extends THREE.EventDispatcher {
  constructor(camera, el, { pick, ground, bound = 1150 }) {
    super();
    this.object = camera; this.el = el; this.pick = pick; this.ground = ground; this.bound = bound;
    this.target = new THREE.Vector3();
    this.enabled = true;
    this.minZoom = 0.9; this.maxZoom = 180; this.minPolar = 0.02; this.maxPolar = 1.45;
    this.ptrs = new Map(); this.g = null;
    this.vel = new THREE.Vector3(); this.keys = new Set();
    this.onDoubleClick = null;
    this._t = performance.now(); this._wheel = null;
    this._ray = new THREE.Raycaster();
    this._bind();
  }

  // ------------------------------------------------------------ geometry helpers
  ndc(x, y) { const r = this.el.getBoundingClientRect(); return new THREE.Vector2(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1); }
  planeHit(x, y, h) {
    this.object.updateMatrixWorld();
    this._ray.setFromCamera(this.ndc(x, y), this.object);
    const o = this._ray.ray.origin, d = this._ray.ray.direction;
    if (Math.abs(d.y) < 1e-4) return null;
    const t = (h - o.y) / d.y;
    return t > 0 ? o.clone().addScaledVector(d, t) : null;
  }
  pickAt(x, y) {
    const p = this.pick && this.pick(this.ndc(x, y));
    if (p) return p;
    // fallback: march the height field along the view ray
    this.object.updateMatrixWorld();
    this._ray.setFromCamera(this.ndc(x, y), this.object);
    const o = this._ray.ray.origin, d = this._ray.ray.direction;
    let t = Math.max(0, (400 - o.y) / d.y);
    for (let i = 0; i < 600; i++) { const q = o.clone().addScaledVector(d, t); if (q.y <= this.ground(q.x, -q.z)) return q; t += 8; }
    return this.planeHit(x, y, 20);
  }
  shift(v) { this.target.add(v); this.object.position.add(v); }
  // keep the orbit target on the ground along the view line (does not change the image)
  reground() {
    const f = this.target.clone().sub(this.object.position).normalize();
    if (f.y > -0.02) return;
    for (let i = 0; i < 3; i++) {
      const h = this.ground(this.target.x, -this.target.z);
      const t = (h - this.target.y) / f.y;
      this.shift(f.clone().multiplyScalar(t));
    }
  }
  clampTarget() {
    const B = this.bound, t = this.target, d = new THREE.Vector3();
    if (t.x > B) d.x = B - t.x; if (t.x < -B) d.x = -B - t.x;
    if (t.z > B) d.z = B - t.z; if (t.z < -B) d.z = -B - t.z;
    if (d.lengthSq()) this.shift(d);
  }
  zoomAt(x, y, f) {
    const c = this.object, z0 = c.zoom, z1 = Math.min(this.maxZoom, Math.max(this.minZoom, z0 * f));
    if (z1 === z0) return;
    const n = this.ndc(x, y);
    const hw = (c.right - c.left) / 2, hh = (c.top - c.bottom) / 2, k = 1 / z0 - 1 / z1;
    const R = new THREE.Vector3(1, 0, 0).applyQuaternion(c.quaternion), U = new THREE.Vector3(0, 1, 0).applyQuaternion(c.quaternion);
    this.shift(R.multiplyScalar(n.x * hw * k).add(U.multiplyScalar(n.y * hh * k)));
    c.zoom = z1; c.updateProjectionMatrix();
    this.reground(); this.clampTarget();
  }
  rotateAbout(pivot, dTheta, dPhi) {
    const c = this.object;
    const off = c.position.clone().sub(this.target);
    const sph = new THREE.Spherical().setFromVector3(off);
    const phi1 = Math.min(this.maxPolar, Math.max(this.minPolar, sph.phi + dPhi));
    dPhi = phi1 - sph.phi;
    const qY = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), dTheta);
    const o1 = off.clone().applyQuaternion(qY);
    const right = new THREE.Vector3().crossVectors(o1.clone().negate(), new THREE.Vector3(0, 1, 0)).normalize();
    let qT = new THREE.Quaternion().setFromAxisAngle(right, dPhi);
    const test = new THREE.Spherical().setFromVector3(o1.clone().applyQuaternion(qT));
    if (Math.abs(test.phi - phi1) > 1e-3) qT = new THREE.Quaternion().setFromAxisAngle(right, -dPhi);
    const q = qT.multiply(qY);
    const pv = pivot || this.target;
    const np = c.position.clone().sub(pv).applyQuaternion(q).add(pv);
    const nt = this.target.clone().sub(pv).applyQuaternion(q).add(pv);
    c.position.copy(np); this.target.copy(nt);
    c.lookAt(this.target);
    this.reground(); this.clampTarget();
  }

  // ------------------------------------------------------------ events
  _bind() {
    const el = this.el;
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    el.addEventListener('pointerdown', (e) => {
      if (!this.enabled) return;
      el.setPointerCapture(e.pointerId);
      this.ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY, type: e.pointerType });
      this.vel.set(0, 0, 0);
      this.dispatchEvent({ type: 'start' });
      this._begin(e);
    });
    el.addEventListener('pointermove', (e) => {
      if (!this.enabled || !this.ptrs.has(e.pointerId)) return;
      const p = this.ptrs.get(e.pointerId); p.px = p.x; p.py = p.y; p.x = e.clientX; p.y = e.clientY;
      this._move(e);
    });
    const up = (e) => {
      if (!this.ptrs.has(e.pointerId)) return;
      this.ptrs.delete(e.pointerId);
      if (this.ptrs.size === 1) { const [id, p] = [...this.ptrs][0]; this._begin({ pointerId: id, clientX: p.x, clientY: p.y, button: 0, pointerType: p.type }); }
      else if (this.ptrs.size === 0) { if (this.g && this.g.mode === 'pan' && performance.now() - this.g.tLast < 80) this.vel.copy(this.g.v); this.g = null; }
    };
    el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
    el.addEventListener('wheel', (e) => {
      if (!this.enabled) return;
      e.preventDefault();
      this.dispatchEvent({ type: 'start' });
      let dy = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1);
      dy = Math.max(-120, Math.min(120, dy));
      this.zoomAt(e.clientX, e.clientY, Math.exp(-dy * (e.ctrlKey ? 0.012 : 0.0022)));
    }, { passive: false });
    el.addEventListener('dblclick', (e) => {
      if (!this.enabled) return;
      const P = this.pickAt(e.clientX, e.clientY);
      if (P && this.onDoubleClick) this.onDoubleClick(P);
    });
    addEventListener('keydown', (e) => {
      if (/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || '')) return;
      this.keys.add(e.code);
      if (this.enabled && /^(Arrow|Key[WASDQERF]|Equal|Minus|NumpadAdd|NumpadSubtract)/.test(e.code)) { this.dispatchEvent({ type: 'start' }); if (e.code.startsWith('Arrow')) e.preventDefault(); }
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());
  }
  _begin(e) {
    const touch = e.pointerType === 'touch';
    if (this.ptrs.size >= 2) {
      const [a, b] = [...this.ptrs.values()];
      const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      const P = this.pickAt(mx, my);
      this.g = { mode: 'multi', P, h: P ? P.y : this.target.y, d: Math.hypot(a.x - b.x, a.y - b.y), ang: Math.atan2(b.y - a.y, b.x - a.x), mx, my, kind: null, acc: 0 };
      return;
    }
    const orbit = !touch && (e.button === 2 || e.button === 1 || e.shiftKey || e.altKey || e.ctrlKey || e.metaKey);
    const P = this.pickAt(e.clientX, e.clientY);
    if (orbit) this.g = { mode: 'orbit', P, x: e.clientX, y: e.clientY };
    else this.g = { mode: 'pan', P, h: P ? P.y : this.target.y, v: new THREE.Vector3(), tLast: performance.now() };
  }
  _move(e) {
    const g = this.g; if (!g) return;
    if (g.mode === 'pan') {
      const p = this.ptrs.get(e.pointerId);
      const Q = this.planeHit(p.x, p.y, g.h); if (!Q || !g.P) return;
      const d = g.P.clone().sub(Q); d.y = 0;
      const lim = 4000; if (d.length() > lim) d.setLength(lim);
      this.shift(d); this.clampTarget();
      const now = performance.now(), dt = Math.max(1, now - g.tLast) / 1000;
      g.v.lerp(d.clone().multiplyScalar(1 / dt), 0.5); g.tLast = now;
    } else if (g.mode === 'orbit') {
      const dx = e.clientX - g.x, dy = e.clientY - g.y; g.x = e.clientX; g.y = e.clientY;
      this.rotateAbout(g.P, -dx * 0.006, -dy * 0.005);
    } else if (g.mode === 'multi') {
      const [a, b] = [...this.ptrs.values()]; if (!b) return;
      const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2, d = Math.hypot(a.x - b.x, a.y - b.y), ang = Math.atan2(b.y - a.y, b.x - a.x);
      const ddy = my - g.my, dd = d / g.d;
      if (!g.kind) {
        g.acc += Math.abs(ddy) + Math.abs(mx - g.mx) + Math.abs(d - g.d);
        // two fingers moving up/down together with a steady spread = tilt
        const ay = a.y - (a.py ?? a.y), by = b.y - (b.py ?? b.y);
        if (g.acc > 12) g.kind = Math.abs(d - g.d) < 10 && ay * by > 0 && Math.abs(mx - g.mx) < Math.abs(ddy) * 0.6 && Math.abs(b.y - a.y) < 90 ? 'tilt' : 'pinch';
      }
      if (g.kind === 'tilt') this.rotateAbout(g.P, 0, -ddy * 0.006);
      else if (g.kind === 'pinch') {
        this.zoomAt(mx, my, dd);
        let da = ang - g.ang; if (da > Math.PI) da -= 2 * Math.PI; if (da < -Math.PI) da += 2 * Math.PI;
        if (Math.abs(da) > 0.002) this.rotateAbout(this.planeHit(mx, my, g.h) || g.P, -da, 0);
        if (g.P) { const Q = this.planeHit(mx, my, g.h); if (Q) { const s = g.P.clone().sub(Q); s.y = 0; this.shift(s); this.clampTarget(); } }
      }
      g.mx = mx; g.my = my; g.d = d; g.ang = ang;
    }
  }
  update() {
    const now = performance.now(), dt = Math.min(0.1, (now - this._t) / 1000); this._t = now;
    const c = this.object;
    if (this.enabled) {
      // inertia after a flick-pan
      if (!this.g && this.vel.lengthSq() > 1) { this.shift(this.vel.clone().multiplyScalar(dt)); this.vel.multiplyScalar(Math.exp(-dt * 4.5)); this.clampTarget(); }
      // keyboard
      const K = this.keys;
      if (K.size) {
        const span = (c.right - c.left) / c.zoom;
        const fwd = this.target.clone().sub(c.position); fwd.y = 0; fwd.normalize();
        const right = new THREE.Vector3(-fwd.z, 0, fwd.x);
        const sp = span * 0.7 * dt * (K.has('ShiftLeft') || K.has('ShiftRight') ? 2.5 : 1);
        const mv = new THREE.Vector3();
        if (K.has('KeyW') || K.has('ArrowUp')) mv.add(fwd); if (K.has('KeyS') || K.has('ArrowDown')) mv.sub(fwd);
        if (K.has('KeyD') || K.has('ArrowRight')) mv.add(right); if (K.has('KeyA') || K.has('ArrowLeft')) mv.sub(right);
        if (mv.lengthSq()) { this.shift(mv.normalize().multiplyScalar(sp)); this.clampTarget(); }
        const rot = (K.has('KeyQ') ? 1 : 0) - (K.has('KeyE') ? 1 : 0), tilt = (K.has('KeyF') ? 1 : 0) - (K.has('KeyR') ? 1 : 0);
        if (rot || tilt) this.rotateAbout(this.target, rot * 1.4 * dt, tilt * 0.9 * dt);
        const z = (K.has('Equal') || K.has('NumpadAdd') ? 1 : 0) - (K.has('Minus') || K.has('NumpadSubtract') ? 1 : 0);
        if (z) { const r = this.el.getBoundingClientRect(); this.zoomAt(r.left + r.width / 2, r.top + r.height / 2, Math.exp(z * 1.6 * dt)); }
      }
    }
    c.lookAt(this.target);
  }
}
