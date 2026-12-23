/** 渲染总成：场馆 + 两台机器人 + 特效 + 后期 + 画质档位 + 动态分辨率 */
import * as THREE from 'three';
import { Arena } from './arena.ts';
import { loadRobotAssets, RobotView } from './robot.ts';
import { Effects } from './effects.ts';
import { Post } from './post.ts';
import { LAYER_MAIN } from './reflect.ts';

export type Quality = 'ultra' | 'high' | 'medium' | 'low';
const PRESET: Record<Quality, { ratio: number; casters: number; shadow: number; refl: number; ao: boolean; half: boolean; beams: boolean; crowd: boolean }> = {
  ultra: { ratio: 2, casters: 4, shadow: 2048, refl: 0.6, ao: true, half: false, beams: true, crowd: true },
  high: { ratio: 1.35, casters: 4, shadow: 1536, refl: 0.4, ao: true, half: true, beams: true, crowd: true },
  medium: { ratio: 1, casters: 2, shadow: 1024, refl: 0.35, ao: true, half: true, beams: true, crowd: true },
  low: { ratio: 0.75, casters: 1, shadow: 1024, refl: 0, ao: false, half: true, beams: false, crowd: false },
};

export class Stage {
  renderer: THREE.WebGLRenderer; scene = new THREE.Scene(); camera = new THREE.PerspectiveCamera(60, 1, 0.02, 60); arena = new Arena(); robots!: [RobotView, RobotView]; fx = new Effects(); post!: Post;
  quality: Quality = 'high'; dynamic = true; private scale = 1; private ema = 16; private hold = 0; private wait = 600; private raised = false; private dirty = false; private w = 0; private h = 0; private canvas: HTMLCanvasElement;
  constructor(canvas: HTMLCanvasElement) {
    THREE.Object3D.DEFAULT_UP.set(0, 0, 1); this.canvas = canvas; this.camera.up.set(0, 0, 1); this.camera.layers.enable(LAYER_MAIN);
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false }); this.renderer.shadowMap.enabled = true; this.renderer.shadowMap.type = THREE.PCFShadowMap; this.renderer.toneMapping = THREE.NoToneMapping; this.renderer.info.autoReset = false;
    this.scene.background = new THREE.Color(0x020304);
  }
  async load(onProgress: (p: number) => void): Promise<void> {
    const mgr = new THREE.LoadingManager(); mgr.onProgress = (_u, n, t) => onProgress(Math.min(0.92, (n / Math.max(t, 12)) * 0.92));
    const [, assets] = await Promise.all([this.arena.load(mgr, this.renderer), loadRobotAssets(mgr)]);
    this.scene.environment = this.arena.env; this.scene.environmentIntensity = 1.15;
    // 世界系 (x,y,z-up) → Blender 等距柱状贴图系：X←Y, Y←Z, Z←X；three 内部会对欧拉角取负
    const e = new THREE.Euler().setFromRotationMatrix(new THREE.Matrix4().set(0, 1, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0, 0, 0, 0, 1)); this.scene.environmentRotation.set(-e.x, -e.y, -e.z);
    this.robots = [new RobotView(assets, 0), new RobotView(assets, 1)]; this.scene.add(this.arena.group, this.robots[0].root, this.robots[1].root, this.fx.group);
    this.post = new Post(this.renderer, this.scene, this.camera); this.setQuality(this.quality); this.resize(true);
    this.camera.position.set(0, -6, 3); this.camera.lookAt(0, 0, 0); await this.renderer.compileAsync(this.scene, this.camera); onProgress(1);
  }
  setQuality(q: Quality): void { this.quality = q; const p = PRESET[q]; this.scale = 1; this.wait = 600; this.raised = false; this.arena.setShadowQuality(p.casters, p.shadow); this.arena.reflection.enabled = p.refl > 0; this.arena.reflection.scale = p.refl || 0.1; this.arena.beams.visible = p.beams; this.arena.crowd.visible = p.crowd; this.post?.setAO(p.ao, p.half); if (this.post) this.resize(true); }
  resize(force = false): void {
    const w = this.canvas.clientWidth || innerWidth, h = this.canvas.clientHeight || innerHeight; if (!force && w === this.w && h === this.h) return; this.w = w; this.h = h;
    const r = Math.max(0.4, Math.min(devicePixelRatio || 1, PRESET[this.quality].ratio) * this.scale); this.renderer.setPixelRatio(r); this.renderer.setSize(w, h, false); this.post.resize(w, h); this.arena.reflection.resize(w * r, h * r); this.camera.aspect = w / Math.max(1, h); this.camera.updateProjectionMatrix();
  }
  render(dt: number): void {
    // 改画布尺寸会清空画面，只能在画之前做，否则这一帧是黑的
    this.resize(this.dirty); this.dirty = false; this.renderer.info.reset(); const sm = this.renderer.shadowMap; sm.autoUpdate = true; const done = this.arena.reflection.render(this.renderer, this.scene, this.camera); sm.autoUpdate = !done; this.post.render(dt); this.adapt(dt);
  }
  /** 帧时间持续超过 60fps 预算就降内部分辨率；升回去若又掉帧，下次等更久再试，避免来回抖动 */
  private adapt(dt: number): void {
    if (!this.dynamic || dt <= 0 || dt > 0.2 || document.hidden) return; this.ema += (dt * 1000 - this.ema) * 0.05; if (++this.hold < 80) return;
    if (this.ema > 18.4 && this.scale > 0.6) { if (this.raised && this.hold < 600) this.wait = Math.min(14400, this.wait * 2.5); this.raised = false; this.scale = Math.max(0.6, this.scale * (this.ema > 24 ? 0.82 : 0.92)); this.hold = 0; this.dirty = true; }
    else if (this.ema < 17.3 && this.scale < 1 && this.hold > this.wait) { this.raised = true; this.scale = Math.min(1, this.scale * 1.07); this.hold = 0; this.dirty = true; }
  }
  get stats(): { ms: number; scale: number; calls: number; tris: number } { return { ms: this.ema, scale: this.scale, calls: this.renderer.info.render.calls, tris: this.renderer.info.render.triangles }; }
}
