import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { PlanarReflection } from './reflect.ts';
import { speckle } from './materials.ts';
import { Rng } from '../../shared/math.ts';
import { ScreenBoard } from './screen.ts';

/** 与 tools/blender/build_arena.py 的 RIG 保持一致：间接光已按这些灯烘焙 */
const RIG: [number, number, number][] = [[-1.55, -1.55, 4.3], [1.55, 1.55, 4.3], [-1.55, 1.55, 4.3], [1.55, -1.55, 4.3]];
const SPOT_I = 330 / (4 * Math.PI);

export class Arena {
  group = new THREE.Group(); spots: THREE.SpotLight[] = []; reflection = new PlanarReflection(); board = new ScreenBoard(); env!: THREE.Texture;
  beams = new THREE.Group(); crowd = new THREE.Group();
  private u = { t: { value: 0 }, cheer: { value: 0.15 } }; private beamMats: THREE.ShaderMaterial[] = [];

  async load(manager: THREE.LoadingManager, renderer: THREE.WebGLRenderer): Promise<void> {
    const tl = new THREE.TextureLoader(manager), hl = new HDRLoader(manager);
    const tex = (n: string, srgb = false) => tl.loadAsync(`/assets/${n}`).then((t) => { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t; });
    const lm = (n: string) => hl.loadAsync(`/assets/${n}`).then((t) => { t.flipY = false; t.channel = 0; t.colorSpace = THREE.LinearSRGBColorSpace; t.minFilter = t.magFilter = THREE.LinearFilter; t.generateMipmaps = false; t.needsUpdate = true; return t; });
    const [gltf, alb, nr, lf, lv, envMap] = await Promise.all([new GLTFLoader(manager).loadAsync('/assets/arena.glb'), tex('floor_albedo.webp', true), tex('floor_nr.webp'), lm('lm_field.hdr'), lm('lm_venue.hdr'), hl.loadAsync('/assets/env.hdr')]);
    envMap.mapping = THREE.EquirectangularReflectionMapping;
    const pm = new THREE.PMREMGenerator(renderer); this.env = pm.fromEquirectangular(envMap).texture; pm.dispose(); envMap.dispose();
    const std = (p: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial(p);
    /** 看台一带都是哑光面，用 Lambert 就够 */
    const matte = (p: THREE.MeshLambertMaterialParameters) => new THREE.MeshLambertMaterial(p);
    const field = { lightMap: lf, lightMapIntensity: Math.PI }, venue = { lightMap: lv, lightMapIntensity: Math.PI, envMapIntensity: 0 };

    const floor = std({ ...field, color: 0xffffff, roughness: 1, envMapIntensity: 0 });
    this.reflection.apply(floor, 0.85, 2.1, 'vec4 fA=texture2D(tAlb,vWorldP.xy), fN=texture2D(tNR,vWorldP.xy); float mac=textureLod(tNR,vWorldP.xy*.21,6.).b*.5+textureLod(tNR,vWorldP.yx*.07+.3,5.).b*.5; mac=.075+(mac-.55)*.28; diffuseColor.rgb*=(vec3(.0085,.0088,.0094)+fA.rgb*vec3(.24,.245,.255))*(.62+mac*7.); float seam=min(min(abs(fract(vWorldP.x+.5)-.5),abs(fract(vWorldP.y+.5)-.5)),1.); diffuseColor.rgb*=mix(.45,1.,smoothstep(.0005,.0028,seam));');
    const base = floor.onBeforeCompile;
    floor.onBeforeCompile = (sh, r) => {
      base.call(floor, sh, r); sh.uniforms.tAlb = { value: alb }; sh.uniforms.tNR = { value: nr };
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D tAlb,tNR;')
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=clamp(fN.b*.95,.05,1.);')
        .replace('#include <normal_fragment_maps>', 'vec3 tn=vec3((fN.rg*2.-1.)*.55,1.); normal=normalize((viewMatrix*vec4(normalize(tn),0.)).xyz);');
    };
    const stage = std({ ...venue, color: 0x1f2124, roughness: 0.34 }); this.reflection.apply(stage, 1.0, 0.0);
    const M: Record<string, THREE.Material> = {
      floor, stage,
      tape: std({ ...field, color: 0xf2c40f, roughness: 0.42, envMapIntensity: 0.15 }),
      border: speckle(std({ ...field, color: 0x303236, roughness: 0.48, envMapIntensity: 0.35 }), 0.25, 700),
      cover: speckle(std({ ...field, color: 0x6a6d72, roughness: 0.62, envMapIntensity: 0.3 }), 0.2, 620),
      hall: std({ ...venue, color: 0x303236, roughness: 0.3 }), wall: matte({ lightMap: lv, lightMapIntensity: Math.PI, color: 0x23262b }), riser: matte({ lightMap: lv, lightMapIntensity: Math.PI, color: 0x2c2f34 }),
      truss: std({ color: 0x9a9da2, metalness: 1, roughness: 0.42, envMapIntensity: 0.55 }), fixture: std({ color: 0x101113, roughness: 0.5, metalness: 0.3, envMapIntensity: 0.35 }),
      seat: matte({ color: 0x1b2638 }), glass: new THREE.MeshPhysicalMaterial({ color: 0x20262e, roughness: 0.05, metalness: 0, transparent: true, opacity: 0.28, envMapIntensity: 0.6, depthWrite: false }),
      lamp: new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 0.965, 0.91).multiplyScalar(9) }),
      strip: new THREE.MeshBasicMaterial({ color: new THREE.Color(0.62, 0.82, 1).multiplyScalar(2.2) }),
      strip_red: new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 0.1, 0.045).multiplyScalar(4) }), strip_blue: new THREE.MeshBasicMaterial({ color: new THREE.Color(0.06, 0.3, 1).multiplyScalar(4) }),
      monitor: new THREE.MeshBasicMaterial({ color: new THREE.Color(0.35, 0.55, 0.9).multiplyScalar(1.4) }), screen: this.board.main, sidescreen: this.board.side,
    };
    const people: THREE.BufferGeometry[] = []; const dressRiser = matte({ color: 0x15171a }), dressWall = matte({ color: 0x121417 });
    gltf.scene.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      const root = this.rootName(o, gltf.scene);
      if (root.startsWith('person')) { people.push(o.geometry); return; }
      const inAtlas = root === 'field' || root === 'venue'; const n = (o.material as THREE.Material).name;
      const mesh = new THREE.Mesh(o.geometry, !inAtlas && n === 'riser' ? dressRiser : !inAtlas && n === 'wall' ? dressWall : M[n] ?? dressWall);
      mesh.name = `${root}:${n}`; mesh.receiveShadow = root === 'field' || n === 'stage'; mesh.castShadow = n === 'cover' || n === 'border'; mesh.matrixAutoUpdate = false;
      if (n === 'floor' || n === 'stage') this.reflection.hidden.push(mesh);
      if (n === 'glass') mesh.renderOrder = 3;
      this.group.add(mesh);
    });
    this.buildLights(); this.buildCrowd(people); this.buildBeams(); this.group.add(this.beams, this.crowd); this.reflection.hidden.push(this.crowd, this.beams);
  }
  private rootName(o: THREE.Object3D, scene: THREE.Object3D): string { let p: THREE.Object3D = o; while (p.parent && p.parent !== scene) p = p.parent; return p.name; }

  private buildLights(): void {
    for (const [x, y, z] of RIG) {
      const l = new THREE.SpotLight(new THREE.Color(1, 0.965, 0.91), SPOT_I, 0, (56 * Math.PI) / 180, 0.55, 2);
      l.position.set(x, y, z); l.target.position.set(x * 0.15, y * 0.15, 0); l.castShadow = true; l.shadow.mapSize.set(2048, 2048); l.shadow.camera.near = 2.2; l.shadow.camera.far = 7.5; l.shadow.bias = -0.0004; l.shadow.normalBias = 0.006; l.shadow.radius = 3.2;
      this.spots.push(l); this.group.add(l, l.target);
    }
  }
  setShadowQuality(casters: number, size: number): void { this.spots.forEach((l, i) => { l.castShadow = i < casters; if (l.shadow.mapSize.x !== size) { l.shadow.mapSize.set(size, size); l.shadow.map?.dispose(); l.shadow.map = null; } }); }

  private buildCrowd(geos: THREE.BufferGeometry[]): void {
    const rng = new Rng(77), seats: { m: THREE.Matrix4; cheer: boolean; c: THREE.Color; side: number }[] = [];
    const stand = (rot: number, half: number, side: number) => { const R = new THREE.Matrix4().makeRotationZ(rot); const n = Math.floor((half * 2) / 0.56);
      for (let r = 0; r < 5; r++) for (let i = 0; i < n; i++) { if (rng.next() < 0.13) continue; const m = new THREE.Matrix4().makeTranslation(-half + 0.28 + i * 0.56 + rng.range(-0.04, 0.04), 5.6 + r * 0.85 + 0.42, -0.34 + (r + 1) * 0.4 - 0.1 + 0.44); m.premultiply(R); m.multiply(new THREE.Matrix4().makeRotationZ(rng.range(-0.25, 0.25))); const s = rng.range(0.94, 1.06); m.scale(new THREE.Vector3(s, s, s)); const v = rng.next(); const c = new THREE.Color().setHSL(v < 0.25 ? 0.6 : v < 0.45 ? 0.02 : rng.next(), v < 0.45 ? 0.5 : 0.12, rng.range(0.004, 0.02)); seats.push({ m, cheer: rng.next() < 0.22, c, side }); } };
    stand(Math.PI, 5.6, 0); stand(Math.PI / 2, 4.6, 1); stand(-Math.PI / 2, 4.6, 2);
    [false, true].forEach((cheer, gi) => {
      const list = seats.filter((s) => s.cheer === cheer); const mat = new THREE.MeshLambertMaterial();
      mat.onBeforeCompile = (sh) => { sh.uniforms.uT = this.u.t; sh.uniforms.uC = this.u.cheer;
        sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uT,uC;').replace('#include <begin_vertex>', `#include <begin_vertex>\nfloat ph=instanceMatrix[3][0]*7.3+instanceMatrix[3][1]*3.1; float up=smoothstep(.1,.9,position.z); transformed.x+=sin(uT*(1.1+fract(ph)*1.3)+ph)*.018*up; transformed.y+=sin(uT*.8+ph*1.7)*.02*up; transformed.z+=abs(sin(uT*(5.+fract(ph*1.9)*3.)+ph))*.10*uC*(${cheer ? '1.' : '.35'});`); };
      const im = new THREE.InstancedMesh(geos[gi] ?? geos[0], mat, list.length); list.forEach((s, i) => { im.setMatrixAt(i, s.m); im.setColorAt(i, s.c); }); im.frustumCulled = false; this.crowd.add(im);
      if (cheer) { // 应援棒：红蓝两色
        const g = new THREE.CylinderGeometry(0.012, 0.012, 0.24, 6).rotateX(Math.PI / 2).translate(0.21, -0.14, 1.2); const mm = new THREE.MeshBasicMaterial(); mm.onBeforeCompile = (sh) => { mat.onBeforeCompile(sh, null as never); };
        const st = new THREE.InstancedMesh(g, mm, list.length); list.forEach((s, i) => { st.setMatrixAt(i, s.m); st.setColorAt(i, (s.side === 1 ? true : s.side === 2 ? false : i % 2 === 0) ? new THREE.Color(0.1, 0.5, 3.4) : new THREE.Color(3.6, 0.3, 0.12)); }); st.frustumCulled = false; this.crowd.add(st);
      }
    });
  }

  private buildBeams(): void {
    const C: [number, number][] = [[-3.9, -3.9], [3.9, -3.9], [3.9, 3.9], [-3.9, 3.9]]; const L = 6.2, g = new THREE.CylinderGeometry(0.05, 0.62, L, 28, 1, true).translate(0, -L / 2, 0).rotateX(Math.PI / 2);
    const vs = 'varying vec3 vN,vV; varying float vL; void main(){ vec4 mv=modelViewMatrix*vec4(position,1.); vN=normalize(normalMatrix*normal); vV=normalize(-mv.xyz); vL=clamp(-position.z/6.2,0.,1.); gl_Position=projectionMatrix*mv; }';
    const fs = 'uniform vec3 col; uniform float gain; varying vec3 vN,vV; varying float vL; void main(){ float l=clamp(vL,0.,1.); float e=pow(clamp(abs(dot(normalize(vN),normalize(vV))),1e-4,1.),2.2); float a=e*pow(max(1.-l,1e-4),1.7)*smoothstep(0.,.03,l); gl_FragColor=vec4(col*a*gain,1.); }';
    for (let i = 0; i < 4; i++) for (const t of [0.2, 0.4, 0.6, 0.8]) {
      const a = C[i], b = C[(i + 1) % 4], x = a[0] + (b[0] - a[0]) * t, y = a[1] + (b[1] - a[1]) * t; const c = x < -0.5 ? new THREE.Color(1, 0.2, 0.12) : x > 0.5 ? new THREE.Color(0.16, 0.42, 1) : new THREE.Color(0.85, 0.92, 1);
      const m = new THREE.ShaderMaterial({ vertexShader: vs, fragmentShader: fs, uniforms: { col: { value: c }, gain: { value: 0.16 } }, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }); this.beamMats.push(m);
      const o = new THREE.Mesh(g, m); o.position.set(x, y, 4.25); o.userData = { x, y, p: i * 1.7 + t * 5 }; o.renderOrder = 5; this.beams.add(o);
    }
  }
  update(t: number, excite: number): void {
    this.u.t.value = t; this.u.cheer.value += (0.12 + excite * 0.9 - this.u.cheer.value) * 0.04;
    for (const b of this.beams.children) { const { x, y, p } = b.userData as { x: number; y: number; p: number }; const out = Math.max(Math.abs(x), Math.abs(y)); void out; b.lookAt(x * 2.15 + Math.sin(t * 0.33 + p) * 2.2, y * 2.15 + Math.cos(t * 0.27 + p * 1.3) * 2.2, 8.4); }
    for (const m of this.beamMats) m.uniforms.gain.value = 0.13 + 0.12 * this.u.cheer.value;
  }
}
