import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as S from '../../shared/spec.ts';
import type { Robot } from '../../shared/robot.ts';
import { finishMaterial } from './materials.ts';
import { LAYER_MAIN, LAYER_MIRROR } from './reflect.ts';

export const TEAM_LIN: [THREE.Color, THREE.Color] = [new THREE.Color(1.0, 0.075, 0.035), new THREE.Color(0.035, 0.25, 1.0)];

export interface RobotAssets { hi: Map<string, { geo: THREE.BufferGeometry; mat: string }[]>; lo: Map<string, THREE.BufferGeometry>; maps: Record<'chassis' | 'gimbal' | 'small', THREE.Texture>; sticker: THREE.Texture }

export async function loadRobotAssets(manager: THREE.LoadingManager): Promise<RobotAssets> {
  const gl = new GLTFLoader(manager), tl = new THREE.TextureLoader(manager);
  const map = (n: string) => tl.loadAsync(`/assets/robot_${n}.webp`).then((t) => { t.flipY = false; t.anisotropy = 8; return t; });
  const [hi, lo, chassis, gimbal, small] = await Promise.all([gl.loadAsync('/assets/robot.glb'), gl.loadAsync('/assets/robot_lo.glb'), map('chassis'), map('gimbal'), map('small')]);
  const H: RobotAssets['hi'] = new Map(), L: RobotAssets['lo'] = new Map();
  const rootName = (o: THREE.Object3D, scene: THREE.Object3D) => { let p = o; while (p.parent && p.parent !== scene) p = p.parent; return p.name.replace(/[._]\d+$/, ''); };
  hi.scene.traverse((o) => { if (o instanceof THREE.Mesh) { const n = rootName(o, hi.scene); if (!H.has(n)) H.set(n, []); H.get(n)!.push({ geo: o.geometry, mat: (o.material as THREE.Material).name }); } });
  lo.scene.traverse((o) => { if (o instanceof THREE.Mesh) L.set(rootName(o, lo.scene), o.geometry); });
  // 装甲贴纸：黑底白字编号 3
  const c = document.createElement('canvas'); c.width = c.height = 512; const g = c.getContext('2d')!; g.fillStyle = '#050608'; g.fillRect(0, 0, 512, 512);
  g.strokeStyle = 'rgba(240,242,245,.85)'; g.lineWidth = 7; for (const [x, y, sx, sy] of [[34, 34, 1, 1], [478, 34, -1, 1], [34, 478, 1, -1], [478, 478, -1, -1]]) { g.beginPath(); g.moveTo(x + sx * 62, y); g.lineTo(x, y); g.lineTo(x, y + sy * 62); g.stroke(); }
  g.fillStyle = '#f4f5f7'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = "430px 'League Gothic',Impact,sans-serif"; g.fillText('3', 256, 276);
  const sticker = new THREE.CanvasTexture(c); sticker.colorSpace = THREE.SRGBColorSpace; sticker.flipY = false; sticker.anisotropy = 8;
  return { hi: H, lo: L, maps: { chassis, gimbal, small }, sticker };
}

const HP_FS = 'uniform float hp,flash,on; uniform vec3 col; varying vec2 vUv2; void main(){ float s=20.; float x=vUv2.x; float cell=fract(x*s); float gap=smoothstep(.0,.10,cell)*smoothstep(1.,.90,cell); float lit=step(floor(x*s)/s+.001,hp); vec3 c=mix(col*.03,mix(col*5.5,vec3(5.),flash),lit)*gap*on; gl_FragColor=vec4(c+vec3(.004),1.); }';
const HP_VS = 'attribute vec2 uv1; varying vec2 vUv2; void main(){ vUv2=uv1; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }';

let glowTex: THREE.CanvasTexture | null = null;
function glowMap(): THREE.CanvasTexture {
  if (glowTex) return glowTex; const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d')!, gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  for (let i = 0; i <= 8; i++) { const t = i / 8, a = Math.round(255 * Math.pow(1 - t, 2.2) * (0.55 + 0.45 * Math.min(1, t * 3))); gr.addColorStop(t, `rgb(${a},${a},${a})`); }
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128); return (glowTex = new THREE.CanvasTexture(c));
}

export class RobotView {
  root = new THREE.Group(); body = new THREE.Group(); yaw = new THREE.Group(); pitch = new THREE.Group(); wheels: THREE.Group[] = []; eye = new THREE.Object3D(); gimbalMeshes: THREE.Object3D[] = [];
  private led: THREE.MeshBasicMaterial[] = []; private armor: THREE.MeshStandardMaterial[] = []; private accent: THREE.MeshBasicMaterial; private sensor: THREE.MeshBasicMaterial; private hp: THREE.ShaderMaterial;
  private flash = [0, 0, 0, 0]; private hpFlash = 0; private recoil = 0; private roll = 0; private pit = 0; private rollV = 0; private pitV = 0; private lv = [0, 0]; private wheelA = [0, 0, 0, 0]; private power = 1; private dead = 0; private shotGlow = 0;
  private lights: THREE.MeshBasicMaterial; team: 0 | 1;
  constructor(a: RobotAssets, team: 0 | 1) {
    this.team = team; const col = TEAM_LIN[team];
    const mk = (atlas: THREE.Texture): Record<string, THREE.Material> => ({
      aluminium: finishMaterial('aluminium', { color: 0xc4c7cc, metalness: 1, roughness: 0.36 }, atlas), steel: finishMaterial('steel', { color: 0xa9abaf, metalness: 1, roughness: 0.3 }, atlas),
      anodised: finishMaterial('anodised', { color: 0x1b1d21, metalness: 0.75, roughness: 0.42 }, atlas), carbon: finishMaterial('carbon', { color: 0x15171a, metalness: 0.1, roughness: 0.34 }, atlas),
      rubber: finishMaterial('rubber', { color: 0x121315, metalness: 0, roughness: 0.84 }, atlas), plastic: finishMaterial('plastic', { color: 0x0f1012, metalness: 0, roughness: 0.46 }, atlas),
      lens: new THREE.MeshPhysicalMaterial({ color: 0x05060a, roughness: 0.04, metalness: 0.1, clearcoat: 1, clearcoatRoughness: 0.02, iridescence: 0.6, iridescenceIOR: 1.8 }),
    });
    const sets = { chassis: mk(a.maps.chassis), gimbal: mk(a.maps.gimbal), small: mk(a.maps.small) };
    this.accent = new THREE.MeshBasicMaterial({ color: col.clone().multiplyScalar(2.6) }); this.sensor = new THREE.MeshBasicMaterial({ color: col.clone().multiplyScalar(2.6) });
    this.hp = new THREE.ShaderMaterial({ vertexShader: HP_VS, fragmentShader: HP_FS, uniforms: { hp: { value: 1 }, flash: { value: 0 }, on: { value: 1 }, col: { value: col } }, toneMapped: false });
    const stickerMat = new THREE.MeshStandardMaterial({ map: a.sticker, roughness: 0.42, metalness: 0, polygonOffset: true, polygonOffsetFactor: -1 }); a.sticker.channel = 1;
    const add = (node: string, parent: THREE.Object3D, set: Record<string, THREE.Material>, over: Record<string, THREE.Material> = {}) => {
      for (const { geo, mat } of a.hi.get(node)!) { const m = new THREE.Mesh(geo, over[mat] ?? set[mat] ?? set.plastic); m.receiveShadow = true; m.name = `${node}:${mat}`; if (!GLOWING.has(mat)) m.layers.set(LAYER_MAIN); parent.add(m); if (node === 'yaw' || node === 'pitch') this.gimbalMeshes.push(m); }
      const s = new THREE.Mesh(a.lo.get(node)!, SHADOW); s.castShadow = true; s.name = 'shadow'; parent.add(s);
      const r = new THREE.Mesh(a.lo.get(node)!, MIRROR); r.layers.set(LAYER_MIRROR); r.name = 'mirror'; parent.add(r);
    };
    const glow = { accent: this.accent, led: this.sensor, hpbar: this.hp };
    add('chassis', this.body, sets.chassis, glow); add('yaw', this.yaw, sets.gimbal, glow); add('pitch', this.pitch, sets.gimbal, glow);
    for (const [x, y, ang] of S.WHEELS) { const holder = new THREE.Group(); holder.position.set(x, y, -0.04373); holder.rotation.z = ang; const w = new THREE.Group(); add('wheel', w, sets.small); holder.add(w); this.body.add(holder); this.wheels.push(w); }
    for (let k = 0; k < 4; k++) {
      const led = new THREE.MeshBasicMaterial({ color: col.clone().multiplyScalar(6) }); this.led.push(led);
      const face = new THREE.MeshStandardMaterial({ color: team ? 0x070b16 : 0x160707, roughness: 0.14, metalness: 0, emissive: col, emissiveIntensity: 0.02 }); this.armor.push(face);
      const g = new THREE.Group(); const o = new THREE.Group(); g.rotation.z = (k * Math.PI) / 2; o.position.set(S.ARMOR_R, 0, 0.015); o.rotation.y = -S.ARMOR_TILT; add('armor', o, sets.small, { led, armor: face, sticker: stickerMat }); g.add(o); this.body.add(g);
    }
    this.yaw.position.z = S.YAW_Z; this.pitch.position.z = S.PITCH_Z; this.eye.position.set(...S.EYE); this.pitch.add(this.eye); this.yaw.add(this.pitch);
    this.body.position.z = S.BASE_Z; this.root.add(this.body); const g2 = new THREE.Group(); g2.position.z = S.BASE_Z; g2.add(this.yaw); this.root.add(g2);
    // 灯带映在地上的底光：用一张加色贴片代替点光源（点光源会让全屏每个像素都多算一遍）
    this.lights = new THREE.MeshBasicMaterial({ map: glowMap(), color: col.clone(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -2 });
    const pool = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 1.7), this.lights); pool.position.z = 0.0015; pool.renderOrder = 1; pool.layers.set(LAYER_MAIN); this.root.add(pool);
  }
  hitArmor(k: number): void { if (k >= 0) this.flash[k] = 1; this.hpFlash = 1; }
  fired(): void { this.recoil = 1; this.shotGlow = 1; }
  reset(): void { this.dead = 0; this.power = 1; this.recoil = 0; this.flash = [0, 0, 0, 0]; this.lv = [0, 0]; this.roll = this.pit = this.rollV = this.pitV = 0; }
  /** wake 0..1：开场上电 */
  update(r: Robot, maxHp: number, dt: number, time: number, wake = 1): void {
    this.root.position.set(r.x, r.y, 0);
    // 车体姿态：由加速度驱动的悬挂俯仰/侧倾
    if (dt > 0) {
      const c = Math.cos(r.yaw), s = Math.sin(r.yaw); const ax = (r.vx - this.lv[0]) / Math.max(dt, 1e-3), ay = (r.vy - this.lv[1]) / Math.max(dt, 1e-3); this.lv = [r.vx, r.vy]; const fx = Math.max(-9, Math.min(9, ax * c + ay * s)), fy = Math.max(-9, Math.min(9, -ax * s + ay * c));
      const h = Math.min(dt, 0.03); this.pitV += ((-fx * 0.0042 - this.pit) * 420 - this.pitV * 21) * h; this.rollV += ((fy * 0.0042 - this.roll) * 420 - this.rollV * 21) * h; this.pit += this.pitV * h; this.roll += this.rollV * h;
      const bx = r.vx * c + r.vy * s, by = -r.vx * s + r.vy * c;
      S.WHEELS.forEach(([px, py, a], i) => { const dx = Math.cos(a), dy = Math.sin(a); this.wheelA[i] += ((bx * dx + by * dy + r.w * (px * dy - py * dx)) / S.WHEEL_R) * dt; this.wheels[i].rotation.y = this.wheelA[i]; });
    }
    this.body.rotation.set(this.roll, this.pit, r.yaw, 'ZYX'); this.yaw.rotation.z = r.gy; this.recoil *= Math.exp(-dt * 26); this.shotGlow *= Math.exp(-dt * 18);
    this.pitch.rotation.y = -r.gp; this.pitch.position.x = -this.recoil * 0.0028;
    const alive = r.hp > 0; this.dead = alive ? 0 : this.dead + dt; const target = alive && !r.offline ? wake : this.dead < 0.7 ? (Math.sin(this.dead * 61) + Math.sin(this.dead * 23) > 0.2 ? 0.7 : 0.02) : 0; this.power += (target - this.power) * Math.min(1, dt * 40);
    const col = TEAM_LIN[this.team];
    for (let k = 0; k < 4; k++) { this.flash[k] = Math.max(0, this.flash[k] - dt * 5.5); const f = this.flash[k]; const blink = f > 0 ? (Math.sin(f * 34) > 0 ? 0.05 : 1.5) : 1; this.led[k].color.copy(col).multiplyScalar(6.5 * this.power * blink).addScalar(0.7 * this.power * blink); this.armor[k].emissiveIntensity = 0.02 * this.power + f * 0.22; }
    this.accent.color.copy(col).multiplyScalar(2.6 * this.power); this.sensor.color.copy(col).multiplyScalar((2.2 + this.shotGlow * 9) * this.power);
    this.hpFlash = Math.max(0, this.hpFlash - dt * 4); this.hp.uniforms.hp.value = Math.max(0, r.hp / maxHp) * Math.min(1, wake * 1.2); this.hp.uniforms.flash.value = this.hpFlash * (Math.sin(time * 60) > 0 ? 0.6 : 0); this.hp.uniforms.on.value = this.power; this.lights.color.copy(col).multiplyScalar(0.085 * this.power);
  }
}
/** 发光件在倒影里也要精确；其余部件倒影只画低模 */
const GLOWING = new Set(['accent', 'led', 'hpbar', 'armor', 'sticker']);
const MIRROR = new THREE.MeshLambertMaterial({ color: 0x24262a, side: THREE.DoubleSide });
/** 只写入阴影贴图的低模材质 */
const SHADOW = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, side: THREE.DoubleSide });
