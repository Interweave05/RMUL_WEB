/** z=0 平面反射：半分辨率镜像渲染 + mip，供地胶与舞台按粗糙度取模糊反射 */
import * as THREE from 'three';

/** 只在主画面 / 只在倒影里出现的图层；0 层两边都画 */
export const LAYER_MAIN = 1, LAYER_MIRROR = 2;

export class PlanarReflection {
  target: THREE.WebGLRenderTarget; matrix = new THREE.Matrix4(); hidden: THREE.Object3D[] = []; enabled = true; scale = 0.5;
  private cam = new THREE.PerspectiveCamera(); private plane = new THREE.Plane(); private clip = new THREE.Vector4(); private q = new THREE.Vector4();
  constructor() {
    this.cam.layers.enable(LAYER_MIRROR);
    this.target = new THREE.WebGLRenderTarget(16, 16, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, samples: 0 });
  }
  resize(w: number, h: number): void { this.target.setSize(Math.max(2, Math.round(w * this.scale)), Math.max(2, Math.round(h * this.scale))); }
  render(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera): boolean {
    if (!this.enabled) return false;
    const c = this.cam; camera.updateMatrixWorld();
    const pos = new THREE.Vector3().setFromMatrixPosition(camera.matrixWorld); if (pos.z < 0.02) return false;
    const dir = new THREE.Vector3(0, 0, -1).transformDirection(camera.matrixWorld), up = new THREE.Vector3(0, 1, 0).transformDirection(camera.matrixWorld);
    pos.z *= -1; dir.z *= -1; up.z *= -1;
    c.position.copy(pos); c.up.copy(up); c.lookAt(pos.clone().add(dir)); c.near = camera.near; c.far = camera.far; c.projectionMatrix.copy(camera.projectionMatrix); c.updateMatrixWorld();
    this.matrix.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(c.projectionMatrix).multiply(c.matrixWorldInverse);
    // 斜近裁剪面，剔除镜面以下物体
    this.plane.setFromNormalAndCoplanarPoint(new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 0, 0.0005)).applyMatrix4(c.matrixWorldInverse);
    this.clip.set(this.plane.normal.x, this.plane.normal.y, this.plane.normal.z, this.plane.constant); const p = c.projectionMatrix.elements;
    this.q.set((Math.sign(this.clip.x) + p[8]) / p[0], (Math.sign(this.clip.y) + p[9]) / p[5], -1, (1 + p[10]) / p[14]); this.clip.multiplyScalar(2 / this.clip.dot(this.q));
    p[2] = this.clip.x; p[6] = this.clip.y; p[10] = this.clip.z + 1; p[14] = this.clip.w; c.projectionMatrixInverse.copy(c.projectionMatrix).invert();
    const vis = this.hidden.map((o) => o.visible); this.hidden.forEach((o) => { o.visible = false; });
    // 阴影贴图在这一遍更新，随后主画面复用（见 Stage.render）
    const prev = renderer.getRenderTarget();
    renderer.setRenderTarget(this.target); renderer.clear(); renderer.render(scene, c); renderer.setRenderTarget(prev);
    this.hidden.forEach((o, i) => { o.visible = vis[i]; }); return true;
  }
  /** 给材质注入反射采样 */
  apply(m: THREE.MeshStandardMaterial, strength: number, blur: number, extra = ''): void {
    const u = { tRefl: { value: this.target.texture }, mRefl: { value: this.matrix }, uRefl: { value: strength } }; m.userData.refl = u;
    const before = m.onBeforeCompile;
    m.onBeforeCompile = (sh, r) => {
      before.call(m, sh, r); Object.assign(sh.uniforms, u);
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform mat4 mRefl; varying vec4 vRefl; varying vec3 vWorldP;')
        .replace('#include <project_vertex>', '#include <project_vertex>\nvec4 wpR=modelMatrix*vec4(transformed,1.); vRefl=mRefl*wpR; vWorldP=wpR.xyz;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D tRefl; uniform float uRefl; varying vec4 vRefl; varying vec3 vWorldP;')
        .replace('#include <map_fragment>', `${extra || '#include <map_fragment>'}`)
        .replace('#include <opaque_fragment>', `
          { vec2 uv=vRefl.xy/vRefl.w; vec3 vd=normalize(vViewPosition); float ndv=clamp(dot(normal,vd),0.,1.);
            float fr=.045+.955*pow(1.-ndv,5.); vec2 px=1./vec2(textureSize(tRefl,0)); float lod=${blur.toFixed(2)}+roughnessFactor*2.4;
            vec3 vn=normal-normalize(vNormal); uv+=vn.xy*.035; vec3 rc=vec3(0.);
            float a=fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453)*6.2832;
            for(int i=0;i<4;i++){ float t=a+float(i)*1.5708; rc+=textureLod(tRefl,uv+vec2(cos(t),sin(t)*1.8)*px*exp2(lod)*.75,lod).rgb; }
            vec3 rk=rc*.25; rk=min(rk,vec3(400.)); rk=rk/(1.+max(max(rk.r,rk.g),rk.b)*.22); outgoingLight+=rk*fr*uRefl*(1.-roughnessFactor*.55); }
          #include <opaque_fragment>`);
    };
    const key = m.customProgramCacheKey; m.customProgramCacheKey = () => `${key.call(m)}-refl-${blur}-${extra.length}`;
  }
}
