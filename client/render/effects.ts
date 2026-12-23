/** 弹丸（飞行/反弹/滚动/静止满地弹）、火花、装甲命中闪光 */
import * as THREE from 'three';
import { COVER_H, traceField } from '../../shared/field.ts';
import { integrateBall, traceRobot, poseOf, type Pose, type Robot } from '../../shared/robot.ts';
import * as S from '../../shared/spec.ts';
import type { V3 } from '../../shared/math.ts';

/** 停在掩体顶面上 */
const onCover = (p: V3, v: V3) => Math.abs(v[2]) < 0.25 && Math.abs(p[2] - COVER_H - S.BALL_R) < 0.004 && traceField([p[0], p[1], p[2] + 0.001], [p[0], p[1], p[2] - 0.004], S.BALL_R) !== null;
const MAX = 420, SPARKS = 420;
interface VBall { id: number; team: 0 | 1; p: V3; v: V3; age: number; state: 0 | 1 | 2; bounced: boolean }
export interface BallHooks { impact(p: V3, n: V3, speed: number, kind: 'floor' | 'wall' | 'cover' | 'robot'): void }

export class Effects {
  group = new THREE.Group(); balls: VBall[] = []; hooks: BallHooks = { impact() {} };
  private mesh: THREE.InstancedMesh; private glow: THREE.InstancedBufferAttribute; private streak: THREE.InstancedMesh; private spark: THREE.LineSegments; private sp: { p: V3; v: V3; life: number; max: number; warm: number }[] = [];
  private flashes: { s: THREE.Sprite; life: number }[] = []; private light: THREE.PointLight; private lightLife = 0; private known = new Set<number>(); private dust: THREE.Points; private M = new THREE.Matrix4(); private Q = new THREE.Quaternion(); private Z = new THREE.Vector3(0, 0, 1);
  constructor() {
    const mat = new THREE.MeshStandardMaterial({ color: 0xc9e86a, roughness: 0.42 });
    mat.onBeforeCompile = (sh) => { sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aGlow; varying float vGlow;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvGlow=aGlow;'); sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vGlow;').replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance+=vec3(.42,1.,.10)*vGlow;'); };
    const geo = new THREE.SphereGeometry(S.BALL_R, 14, 10); this.glow = new THREE.InstancedBufferAttribute(new Float32Array(MAX), 1); this.glow.setUsage(THREE.DynamicDrawUsage); geo.setAttribute('aGlow', this.glow);
    this.mesh = new THREE.InstancedMesh(geo, mat, MAX); this.mesh.castShadow = true; this.mesh.receiveShadow = true; this.mesh.frustumCulled = false; this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.mesh.count = 0;
    // 飞行拖影：等效快门内的运动模糊
    const sg = new THREE.CylinderGeometry(1, 0.35, 1, 10, 1, true).rotateX(Math.PI / 2).translate(0, 0, -0.5);
    const sm = new THREE.ShaderMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, side: THREE.DoubleSide, vertexShader: 'varying float vT; varying vec3 vN,vV; void main(){ vT=-position.z; vec4 mv=modelViewMatrix*instanceMatrix*vec4(position,1.); vN=normalize(mat3(modelViewMatrix)*mat3(instanceMatrix)*vec3(normal.xy,0.)); vV=normalize(-mv.xyz); gl_Position=projectionMatrix*mv; }', fragmentShader: 'varying float vT; varying vec3 vN,vV; void main(){ float e=pow(clamp(abs(dot(normalize(vN+vec3(0.,0.,1e-5)),vV)),1e-4,1.),1.5); float a=pow(clamp(1.-vT,1e-4,1.),1.6)*e; gl_FragColor=vec4(vec3(.42,1.,.12)*a*1.5,1.); }' });
    this.streak = new THREE.InstancedMesh(sg, sm, 80); this.streak.frustumCulled = false; this.streak.count = 0; this.streak.renderOrder = 4;
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(SPARKS * 6), 3).setUsage(THREE.DynamicDrawUsage)); g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(SPARKS * 6), 3).setUsage(THREE.DynamicDrawUsage));
    this.spark = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false })); this.spark.frustumCulled = false; this.spark.renderOrder = 4;
    const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d')!; const gr = x.createRadialGradient(64, 64, 0, 64, 64, 64); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.18, 'rgba(255,250,235,.75)'); gr.addColorStop(0.5, 'rgba(255,220,180,.13)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = gr; x.fillRect(0, 0, 128, 128); const ft = new THREE.CanvasTexture(c);
    for (let i = 0; i < 10; i++) { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: ft, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, toneMapped: false })); s.visible = false; s.renderOrder = 6; this.flashes.push({ s, life: 0 }); this.group.add(s); }
    this.light = new THREE.PointLight(0xfff0d8, 0, 1.6, 2);
    const dp = new Float32Array(500 * 3); for (let i = 0; i < 500; i++) { dp[i * 3] = (Math.random() - 0.5) * 8; dp[i * 3 + 1] = (Math.random() - 0.5) * 8; dp[i * 3 + 2] = Math.random() * 3.6; } const dg = new THREE.BufferGeometry(); dg.setAttribute('position', new THREE.BufferAttribute(dp, 3)); this.dust = new THREE.Points(dg, new THREE.PointsMaterial({ color: 0xbfc8d6, size: 0.006, transparent: true, opacity: 0.35, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.group.add(this.mesh, this.streak, this.spark, this.light, this.dust);
  }
  clear(): void { this.balls = []; this.known.clear(); this.sp = []; }
  /** 重放前移除仍在飞的弹丸，地面上的保留 */
  forget(): void { this.balls = this.balls.filter((b) => b.state !== 0); this.known.clear(); }
  spawn(id: number, team: 0 | 1, p: V3, v: V3, lateBy = 0): boolean {
    if (this.known.has(id)) return false; this.known.add(id); const b: VBall = { id, team, p: [...p], v: [...v], age: 0, state: 0, bounced: false };
    if (lateBy > 0) for (let t = 0; t < Math.min(lateBy, 0.05); t += 1 / 240) b.p = integrateBall(b.p, b.v, 1 / 240);
    if (this.balls.length >= MAX) { const i = this.balls.findIndex((q) => q.state === 2); this.balls.splice(Math.max(0, i), 1); } this.balls.push(b); return true;
  }
  /** 服务端确认的命中：让对应弹丸在命中点弹开 */
  confirmHit(id: number, p: V3, n: V3): void {
    const b = this.balls.find((q) => q.id === id && q.state === 0 && !q.bounced); if (!b) return;
    b.p = [p[0] + n[0] * 0.01, p[1] + n[1] * 0.01, p[2] + n[2] * 0.01]; const vn = b.v[0] * n[0] + b.v[1] * n[1] + b.v[2] * n[2]; if (vn < 0) this.bounce(b, n, vn, 0.5); b.bounced = true;
  }
  private bounce(b: VBall, n: V3, vn: number, e: number): void { const k = Math.min(1, Math.abs(vn) / 10), j = k * 0.09; for (let i = 0; i < 3; i++) b.v[i] = (b.v[i] - vn * n[i]) * 0.72 - vn * n[i] * e + (Math.random() - 0.5) * Math.abs(vn) * j; b.bounced = true; }
  sparks(p: V3, n: V3, count: number, speed: number, warm: number): void { for (let i = 0; i < count; i++) { if (this.sp.length >= SPARKS) this.sp.shift(); const k = speed * (0.25 + Math.random() * 0.75); this.sp.push({ p: [...p], v: [n[0] * k + (Math.random() - 0.5) * speed * 0.9, n[1] * k + (Math.random() - 0.5) * speed * 0.9, n[2] * k + (Math.random() - 0.2) * speed * 0.7], life: 0, max: 0.08 + Math.random() * 0.22, warm }); } }
  flash(p: V3, size: number, color: THREE.Color, light = 0): void { const f = this.flashes.reduce((a, b) => (b.life < a.life ? b : a)); f.life = 1; f.s.position.set(...p); f.s.scale.setScalar(size); (f.s.material as THREE.SpriteMaterial).color.copy(color); f.s.visible = true; if (light) { this.light.position.set(p[0], p[1], p[2] + 0.05); this.light.color.copy(color); this.light.intensity = light; this.lightLife = 1; } }

  update(dt: number, robots: [Robot, Robot], prev: [Pose, Pose], time: number): void {
    const n = Math.max(1, Math.ceil(dt / (1 / 120))), h = dt / n;
    if (dt > 0) for (let s = 0; s < n; s++) for (const b of this.balls) this.stepBall(b, h, robots, prev);
    if (this.balls.length) this.balls = this.balls.filter((b) => b.p[2] > -1 && Math.abs(b.p[0]) < 9 && Math.abs(b.p[1]) < 9 && !(b.state === 2 && Math.max(Math.abs(b.p[0]), Math.abs(b.p[1])) > 3.7 && b.age > 6));
    let st = 0; const m = this.M, q = this.Q, dir = new THREE.Vector3(), pos = new THREE.Vector3(), scl = new THREE.Vector3(1, 1, 1);
    this.balls.forEach((b, i) => {
      m.makeTranslation(b.p[0], b.p[1], b.p[2]); this.mesh.setMatrixAt(i, m); this.glow.setX(i, b.state === 0 ? 0.35 + 1.5 * Math.exp(-b.age * 2.2) : 0.10 * Math.exp(-Math.max(0, b.age - 1) * 0.5));
      const sp = Math.hypot(b.v[0], b.v[1], b.v[2]);
      if (b.state === 0 && sp > 5 && st < 80) { dir.set(b.v[0], b.v[1], b.v[2]).normalize(); q.setFromUnitVectors(this.Z, dir); const L = Math.min(sp * 0.011, b.age * sp + 0.01); pos.set(b.p[0], b.p[1], b.p[2]); scl.set(S.BALL_R * 0.92, S.BALL_R * 0.92, L); m.compose(pos, q, scl); this.streak.setMatrixAt(st++, m); }
    });
    this.mesh.count = this.balls.length; this.mesh.instanceMatrix.needsUpdate = true; this.glow.needsUpdate = true; this.streak.count = st; this.streak.instanceMatrix.needsUpdate = true;
    const P = this.spark.geometry.attributes.position as THREE.BufferAttribute, C = this.spark.geometry.attributes.color as THREE.BufferAttribute; this.sp = this.sp.filter((s) => (s.life += dt) < s.max);
    this.sp.forEach((s, i) => { s.v[2] -= 9.8 * dt; const k = 1 - s.life / s.max; for (let a = 0; a < 3; a++) s.p[a] += s.v[a] * dt; P.setXYZ(i * 2, s.p[0], s.p[1], s.p[2]); P.setXYZ(i * 2 + 1, s.p[0] - s.v[0] * 0.010, s.p[1] - s.v[1] * 0.010, s.p[2] - s.v[2] * 0.010); const g = 3.2 * k; C.setXYZ(i * 2, g, g * (0.95 - s.warm * 0.42), g * (0.85 - s.warm * 0.72)); C.setXYZ(i * 2 + 1, 0, 0, 0); });
    this.spark.geometry.setDrawRange(0, this.sp.length * 2); P.needsUpdate = C.needsUpdate = true;
    for (const f of this.flashes) if (f.life > 0) { f.life -= dt * 11; (f.s.material as THREE.SpriteMaterial).opacity = Math.max(0, f.life); if (f.life <= 0) f.s.visible = false; } if (this.lightLife > 0) { this.lightLife -= dt * 12; this.light.intensity *= Math.exp(-dt * 16); if (this.lightLife <= 0) this.light.intensity = 0; }
    this.dust.rotation.z = time * 0.006; this.dust.position.z = Math.sin(time * 0.12) * 0.12;
  }
  private stepBall(b: VBall, h: number, robots: [Robot, Robot], prev: [Pose, Pose]): void {
    b.age += h; const p = b.p;
    if (b.state === 2) { // 静止弹：被车碾到会踢开
      for (const r of robots) { const dx = p[0] - r.x, dy = p[1] - r.y, d = Math.hypot(dx, dy); if (d < 0.27 && d > 0.06 && p[2] < 0.05 && Math.hypot(r.vx, r.vy) + Math.abs(r.w) * 0.2 > 0.3) { const tx = r.vx - r.w * dy, ty = r.vy + r.w * dx; b.v = [tx * 0.8 + (dx / d) * 0.5, ty * 0.8 + (dy / d) * 0.5, Math.random() * 0.7]; b.state = 1; } } return;
    }
    let q: V3; if (b.state === 1 && Math.abs(b.v[2]) < 0.25 && traceField([p[0], p[1], p[2] + 0.001], [p[0], p[1], p[2] - 0.004], S.BALL_R)?.kind === 'floor' || (b.state === 1 && onCover(p, b.v))) { const sp = Math.hypot(b.v[0], b.v[1]); if (sp < 0.04) { b.state = 2; return; } const k = Math.max(0, 1 - (1.1 * h) / sp); b.v = [b.v[0] * k, b.v[1] * k, 0]; q = [p[0] + b.v[0] * h, p[1] + b.v[1] * h, p[2]]; } else q = integrateBall(p, b.v, h);
    const f = traceField(p, q, S.BALL_R); let ft = f ? f.t : 2, rn: V3 | null = null;
    robots.forEach((r, i) => { if (i === b.team && b.age < 0.06) return; const hit = traceRobot(p, q, b.state === 0 ? poseOf(r) : prev[i], poseOf(r)); if (hit && hit.t < ft) { ft = hit.t; rn = hit.n; } });
    const nrm = rn ?? f?.n; if (!nrm || ft > 1) { b.p = q; if (b.state === 0 && Math.hypot(...b.v) < 4) b.state = 1; return; }
    const vn = b.v[0] * nrm[0] + b.v[1] * nrm[1] + b.v[2] * nrm[2]; b.p = [p[0] + (q[0] - p[0]) * ft + nrm[0] * 0.0012, p[1] + (q[1] - p[1]) * ft + nrm[1] * 0.0012, p[2] + (q[2] - p[2]) * ft + nrm[2] * 0.0012]; if (vn > 0) { b.p = q; return; }
    if (-vn > 0.8) this.hooks.impact(b.p, nrm, -vn, rn ? 'robot' : f!.kind); this.bounce(b, nrm, vn, rn ? 0.42 : 0.46); if (nrm[2] > 0.9 && Math.abs(b.v[2]) < 0.45) { b.v[2] = 0; b.p[2] = Math.max(b.p[2], S.BALL_R); } if (Math.hypot(...b.v) < 4) b.state = 1;
  }
}
