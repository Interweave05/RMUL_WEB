import * as THREE from 'three';
import { BlendFunction, BloomEffect, Effect, EffectAttribute, EffectComposer, EffectPass, RenderPass, SMAAEffect, SMAAPreset, ToneMappingEffect, ToneMappingMode, VignetteEffect } from 'postprocessing';
import { N8AOPostPass } from 'n8ao';

/** 图传链路质感：轻微桶形畸变、色散、噪点、暗角；过热时按规则压暗(2026)或断开(2027)；受击瞬间撕裂 */
const LINK = /* glsl */ `
uniform float uFpv,uDim,uCut,uHit,uGray,uTime,uLift; 
float hh(vec2 p){ return fract(sin(dot(p,vec2(12.9898,78.233))+uTime*37.)*43758.5453); }
vec2 warp(vec2 uv){ vec2 c=uv-.5; float r=dot(c,c); uv+=c*(r-.5)*.055*uFpv; float tear=step(.93,hh(vec2(floor(uv.y*42.),1.)))*uHit*uFpv; uv.x+=tear*(hh(vec2(floor(uv.y*42.),2.))-.5)*.05; return uv; }
void mainImage(const in vec4 inputColor,const in vec2 uv0,out vec4 outputColor){
 vec2 uv=warp(uv0); vec3 c=texture2D(inputBuffer,uv).rgb; vec2 d=(uv-.5); float am=(.0002+.0009*dot(d,d))*(.35+uFpv)+uHit*uFpv*.0035;
 c.r=mix(c.r,texture2D(inputBuffer,uv+d*am*2.).r,.9); c.b=mix(c.b,texture2D(inputBuffer,uv-d*am*2.).b,.9);
 float l=dot(c,vec3(.2126,.7152,.0722)); c=mix(c,vec3(l),uGray); c+=uLift;
 // AgX 输出偏平，补一点对比与饱和
 c=mix(c,c*c*(3.-2.*c),.42); l=dot(c,vec3(.2126,.7152,.0722)); c=mix(vec3(l),c,1.16*(1.-uGray)+uGray);
 float n=hh(uv*vec2(1.,1.)+.13); c*=1.+(n-.5)*(.035+.045*uFpv); c+=(n-.5)*.006;
 c=mix(c,c*.16+vec3(.02,.004,.0)*(.6+.4*sin(uTime*7.)),uDim);
 float sn=hh(floor(uv*vec2(240.,135.))+3.); c=mix(c,vec3(.010+.022*sn*step(.6,hh(vec2(floor(uv.y*90.),4.)))),uCut);
 outputColor=vec4(max(c,0.),inputColor.a); }`;
class LinkEffect extends Effect {
  constructor() { super('LinkEffect', LINK, { blendFunction: BlendFunction.NORMAL, attributes: EffectAttribute.CONVOLUTION, uniforms: new Map<string, THREE.Uniform>(['uFpv', 'uDim', 'uCut', 'uHit', 'uGray', 'uTime', 'uLift'].map((k) => [k, new THREE.Uniform(0)])) }); }
  set(k: string, v: number): void { this.uniforms.get(k)!.value = v; }
}

export class Post {
  composer: EffectComposer; link = new LinkEffect(); bloom: BloomEffect; tone: ToneMappingEffect; private ao: InstanceType<typeof N8AOPostPass>; private passes: EffectPass[] = [];
  constructor(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera) {
    this.composer = new EffectComposer(renderer, { frameBufferType: THREE.HalfFloatType, multisampling: 0 });
    this.composer.addPass(new RenderPass(scene, camera));
    this.ao = new N8AOPostPass(scene, camera, 16, 16); const c = this.ao.configuration; this.ao.autoDetectTransparency = false; c.transparencyAware = false; c.aoRadius = 0.3; c.distanceFalloff = 3.2; c.intensity = 3.4; c.biasMultiplier = 0.6; c.color = new THREE.Color(0, 0, 0); c.gammaCorrection = false; c.halfRes = true; c.depthAwareUpsampling = true; this.ao.setQualityMode('Medium'); this.composer.addPass(this.ao);
    this.bloom = new BloomEffect({ mipmapBlur: true, luminanceThreshold: 1.05, luminanceSmoothing: 0.35, intensity: 0.62, radius: 0.72 }); this.tone = new ToneMappingEffect({ mode: ToneMappingMode.AGX });
    const p1 = new EffectPass(camera, this.bloom, this.tone, new VignetteEffect({ offset: 0.28, darkness: 0.52 })), p2 = new EffectPass(camera, new SMAAEffect({ preset: SMAAPreset.MEDIUM })), p3 = new EffectPass(camera, this.link); this.passes = [p1, p2, p3]; this.passes.forEach((p) => this.composer.addPass(p));
  }
  setAO(on: boolean, half: boolean): void { this.ao.enabled = on; this.ao.setQualityMode(half ? 'Performance' : 'Medium'); this.ao.configuration.halfRes = half; }
  resize(w: number, h: number): void { this.composer.setSize(w, h, false); }
  render(dt: number): void { this.composer.render(dt); }
}
