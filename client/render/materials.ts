/** 机器人与场馆材质：烘焙 AO/磨损 + 物体空间程序细节（拉丝、阳极氧化颗粒、碳纤维斜纹） */
import * as THREE from 'three';

/** 64³ 周期噪声：一次三线性采样代替 8 次哈希，自带 mip，远处不闪烁 */
const N = 64;
const noiseTex = (() => {
  const d = new Uint8Array(N * N * N); let s = 0x9e3779b9; for (let i = 0; i < d.length; i++) { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; d[i] = (s >>> 8) & 255; }
  const t = new THREE.Data3DTexture(d, N, N, N); t.format = THREE.RedFormat; t.type = THREE.UnsignedByteType; t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.unpackAlignment = 1; t.needsUpdate = true; return t;
})();
const noiseUniform = { value: noiseTex };
const NOISE = /* glsl */ `
uniform mediump sampler3D tNoise;
float n3(vec3 p){ vec3 i=floor(p-.5),f=p-.5-i; f=f*f*(3.-2.*f); return textureGrad(tNoise,(i+f+.5)/64.,dFdx(p)/64.,dFdy(p)/64.).r; }
`;
type Finish = 'aluminium' | 'anodised' | 'carbon' | 'rubber' | 'plastic' | 'steel' | 'none';

export function finishMaterial(finish: Finish, params: THREE.MeshStandardMaterialParameters, atlas: THREE.Texture | null): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial(params);
  if (atlas) { m.aoMap = atlas; m.aoMapIntensity = 1; }
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vObj; varying vec3 vObjN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvObj=position; vObjN=normal;');
    sh.uniforms.tNoise = noiseUniform;
    let f = sh.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vObj; varying vec3 vObjN;\n${NOISE}`);
    const map = atlas ? 'vec4 bk=texture2D(aoMap,vAoMapUv);' : 'vec4 bk=vec4(1.,0.,0.,1.);';
    let color = '', rough = '';
    if (finish === 'aluminium' || finish === 'steel') { rough = 'float br=n3(vObj*vec3(90.,900.,900.)); roughnessFactor*=.82+.36*br+.22*n3(vObj*60.); roughnessFactor=mix(roughnessFactor,.2,wear*.5);'; color = 'diffuseColor.rgb*=.90+.12*n3(vObj*45.);'; }
    else if (finish === 'anodised') { color = 'diffuseColor.rgb=mix(diffuseColor.rgb*(.85+.3*n3(vObj*220.)),vec3(.52,.53,.55),wear*.75);'; rough = 'roughnessFactor*=.85+.35*n3(vObj*160.); roughnessFactor=mix(roughnessFactor,.28,wear*.6);'; }
    else if (finish === 'carbon') {
      color = `vec3 an=abs(vObjN); vec2 cp=an.z>max(an.x,an.y)?vObj.xy:(an.x>an.y?vObj.yz:vObj.xz); cp*=420.;
        vec2 ci=floor(cp); float tw=mod(ci.x+ci.y,4.)<2.?1.:0.; float fib=.5+.5*sin((tw>.5?cp.x:cp.y)*18.); float fade=clamp(1.-fwidth(cp.x)*.9,0.,1.);
        diffuseColor.rgb*=mix(1.05,mix(.62,1.55,tw)*(.9+.2*fib),fade); diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.09),wear*.5);`;
      rough = 'roughnessFactor*=.9+.25*n3(vObj*70.);';
    } else if (finish === 'rubber') { color = 'diffuseColor.rgb*=.75+.5*n3(vObj*130.); diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.10,.10,.098),wear*.35);'; }
    else if (finish === 'plastic') { color = 'diffuseColor.rgb=mix(diffuseColor.rgb*(.9+.2*n3(vObj*400.)),vec3(.07),wear*.6);'; rough = 'roughnessFactor*=.9+.25*n3(vObj*520.);'; }
    f = f.replace('#include <color_fragment>', `#include <color_fragment>\n${map}\nfloat wear=smoothstep(.45,.95,bk.g)*smoothstep(.30,.72,n3(vObj*75.)*.6+n3(vObj*260.)*.4);\n${color}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n${rough}`)
      // 缝隙里的直接光也压暗一部分，避免漏光
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nfloat micro=mix(.42,1.,smoothstep(.0,.55,bk.r)); reflectedLight.directDiffuse*=micro; reflectedLight.directSpecular*=micro;');
    sh.fragmentShader = f;
  };
  m.customProgramCacheKey = () => `fin-${finish}-${atlas ? 1 : 0}`;
  return m;
}

/** 围挡、掩体等烤漆/颗粒板：物体空间颗粒 */
export function speckle(m: THREE.MeshStandardMaterial, amount: number, scale: number): THREE.MeshStandardMaterial {
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vObj;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvObj=position;');
    sh.uniforms.tNoise = noiseUniform;
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vObj;\n${NOISE}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\nfloat sp=n3(vObj*${scale.toFixed(1)}); float cl=n3(vObj*9.); diffuseColor.rgb*=1.+${amount.toFixed(2)}*(sp-.5)*2.+.25*(cl-.5); diffuseColor.rgb+=step(.86,sp)*${(amount * 0.05).toFixed(3)}; float lowz=smoothstep(.05,.0,vObj.z); diffuseColor.rgb*=1.-.35*lowz;`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor=clamp(roughnessFactor*(.8+.45*n3(vObj*22.)),.1,1.);');
  };
  m.customProgramCacheKey = () => `speckle-${amount}-${scale}`;
  return m;
}
