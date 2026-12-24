/** 场馆 LED 大屏与侧屏：实时比分、血量、倒计时。单独 LED 像素着色 */
import * as THREE from 'three';
import { t } from '../i18n.ts';

const FS = 'uniform sampler2D map; uniform vec2 px; uniform float gain; varying vec2 vUv; void main(){ vec2 g=vUv*px; vec2 c=(floor(g)+.5)/px; vec3 k=texture2D(map,c).rgb; k=k*k; vec2 d=abs(fract(g)-.5); float w=fwidth(g.x); float led=mix(1.-smoothstep(.26,.46,max(d.x,d.y))*.85,.72,smoothstep(.25,.8,w)); gl_FragColor=vec4(k*led*gain+vec3(.0035),1.); }';
const VS = 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }';
export interface BoardState { names: [string, string]; hp: [number, number]; max: number; clock: string; title: string; score: [number, number]; sub: string; urgent: boolean }

export class ScreenBoard {
  main: THREE.ShaderMaterial; side: THREE.ShaderMaterial; private c1 = document.createElement('canvas'); private c2 = document.createElement('canvas'); private t1: THREE.CanvasTexture; private t2: THREE.CanvasTexture; private last = '';
  constructor() {
    this.c1.width = 1536; this.c1.height = 480; this.c2.width = 768; this.c2.height = 435; this.t1 = new THREE.CanvasTexture(this.c1); this.t2 = new THREE.CanvasTexture(this.c2);
    const mk = (t: THREE.Texture, w: number, h: number, gain: number) => { t.colorSpace = THREE.NoColorSpace; t.flipY = false; t.anisotropy = 8; return new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: FS, uniforms: { map: { value: t }, px: { value: new THREE.Vector2(w, h) }, gain: { value: gain } }, toneMapped: false }); };
    this.main = mk(this.t1, 960, 300, 2.3); this.side = mk(this.t2, 360, 204, 1.9);
  }
  draw(s: BoardState): void {
    const key = JSON.stringify(s); if (key === this.last) return; this.last = key;
    const g = this.c1.getContext('2d')!, W = 1536, H = 480; const D = "'League Gothic','ZCOOL QingKe HuangYou',Impact,sans-serif", Z = "'ZCOOL QingKe HuangYou','PingFang SC',sans-serif";
    const bg = g.createLinearGradient(0, 0, W, 0); bg.addColorStop(0, '#8e1d12'); bg.addColorStop(0.36, '#2a1518'); bg.addColorStop(0.5, '#15171b'); bg.addColorStop(0.64, '#141c2e'); bg.addColorStop(1, '#0f3f9e'); g.fillStyle = bg; g.fillRect(0, 0, W, H);
    g.globalAlpha = 0.1; g.fillStyle = '#fff'; for (let i = -6; i < 40; i++) { g.beginPath(); g.moveTo(i * 48, H); g.lineTo(i * 48 + 14, H); g.lineTo(i * 48 + 214, 0); g.lineTo(i * 48 + 200, 0); g.fill(); } g.globalAlpha = 1;
    g.textBaseline = 'middle'; g.textAlign = 'center'; g.fillStyle = s.urgent ? '#ffcf33' : '#f6f4ee'; g.font = `${s.clock.length > 5 ? 150 : 250}px ${D}`; g.fillText(s.clock, W / 2, 216); g.font = `44px ${Z}`; g.fillStyle = '#f2c230'; g.fillText(s.title, W / 2, 54); g.fillStyle = '#e9e7df'; g.font = `38px ${Z}`; g.fillText(s.sub, W / 2, 400);
    for (const i of [0, 1]) {
      const x0 = i ? W - 60 - 440 : 60, al = i ? 'right' : 'left', ax = i ? W - 60 : 60; g.textAlign = al as CanvasTextAlign; g.fillStyle = '#fff'; g.font = `64px ${Z}`; g.fillText(s.names[i], ax, 74, 420); g.font = `190px ${D}`; g.fillText(String(s.hp[i]), ax, 220);
      g.fillStyle = 'rgba(0,0,0,.55)'; g.fillRect(x0, 338, 440, 40); const w = 440 * Math.max(0, s.hp[i] / s.max); g.fillStyle = i ? '#4d9bff' : '#ff5a3c'; g.fillRect(i ? x0 + 440 - w : x0, 338, w, 40);
      g.fillStyle = '#f2c230'; for (let k = 0; k < s.score[i]; k++) g.fillRect(i ? W - 60 - 44 - k * 56 : 60 + k * 56, 402, 44, 14);
    }
    this.t1.needsUpdate = true;
    const h = this.c2.getContext('2d')!; const w2 = 768, h2 = 435; h.fillStyle = '#121417'; h.fillRect(0, 0, w2, h2); h.fillStyle = '#f2c230'; h.fillRect(0, 0, w2, 10); h.fillRect(0, h2 - 10, w2, 10); h.textAlign = 'center'; h.textBaseline = 'middle'; h.fillStyle = '#f6f4ee'; h.font = `120px ${Z}`; h.fillText(t('步兵对抗赛'), w2 / 2, 150); h.font = `150px ${D}`; h.fillStyle = '#ff5a3c'; h.fillText(String(s.score[0]), w2 / 2 - 130, 310); h.fillStyle = '#f6f4ee'; h.fillText(':', w2 / 2, 300); h.fillStyle = '#4d9bff'; h.fillText(String(s.score[1]), w2 / 2 + 130, 310); this.t2.needsUpdate = true;
  }
  refresh(): void { this.last = ''; }
}
