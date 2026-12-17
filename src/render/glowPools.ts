// Night light pools. Street lamps and lit shop windows light the pavement and the walls near them
// without real lights: the nearest few are handed to the ground and building shaders as a uniform
// array, and each pixel sums their soft fall-off. Real point lights (see lightPool) stay for cars and people.
import * as THREE from 'three';

export const GLOW_N = 32;
export const GU = {
  uGlow: { value: Array.from({ length: GLOW_N }, () => new THREE.Vector4()) },
  uGlowOn: { value: 0 },
  uBeamP: { value: Array.from({ length: 8 }, () => new THREE.Vector4()) },
  uBeamD: { value: Array.from({ length: 8 }, () => new THREE.Vector3(1, 0, 0)) },
};

/** GLSL: warm light from the pools at world point p with world normal n (call with uGlowOn > 0) */
export const GLOW_GLSL = `uniform vec4 uGlow[${GLOW_N}];uniform float uGlowOn;uniform vec4 uBeamP[8];uniform vec3 uBeamD[8];
vec3 glowAt(vec3 p,vec3 n){vec3 acc=vec3(0.);
  for(int i=0;i<8;i++){vec4 B=uBeamP[i];if(B.w<=0.)continue;vec3 d=p-B.xyz;float al=dot(d,uBeamD[i]);if(al<.3||al>48.)continue;
    float r=length(d);vec3 u=d/r;float cone=smoothstep(.8,.94,dot(u,uBeamD[i]));
    acc+=vec3(1.,.95,.86)*B.w*2.2*cone*sqrt(max(0.,dot(n,-u)))/(1.+.012*r*r)*(1.-smoothstep(28.,48.,al));}
  for(int i=0;i<${GLOW_N};i++){vec4 L=uGlow[i];if(L.w<=0.)continue;vec3 d=L.xyz-p;float r2=dot(d,d);if(r2>900.)continue;
    float nl=max(0.,dot(n,d*inversesqrt(r2)));float k=L.w>40.?1.:0.;
    acc+=mix(vec3(1.,.74,.46),vec3(1.,.86,.66),k)*(mod(L.w,40.))*nl/(r2+1.5)*(1.-smoothstep(300.,900.,r2));}
  return acc*uGlowOn;}
// mirror images of the lamps, lit windows and headlights in a wet street: tight across, stretched along the view
vec3 glowRefl(vec3 p,float rough){vec3 acc=vec3(0.);vec3 V=normalize(cameraPosition-p);vec3 R=vec3(-V.x,V.y,-V.z);
  float hR=atan(R.z,R.x);float eR=asin(clamp(R.y,-1.,1.));float sh=.014+rough*.06;float sv=.07+rough*.5;
  for(int i=0;i<${GLOW_N};i++){vec4 L=uGlow[i];if(L.w<=0.)continue;vec3 d=L.xyz-p;float r=length(d);if(r>140.)continue;vec3 u=d/r;
    float dh=atan(u.z,u.x)-hR;dh=mod(dh+3.14159,6.28318)-3.14159;float dv=asin(clamp(u.y,-1.,1.))-eR;
    float k=L.w>40.?1.:0.;float g=exp(-dh*dh/(sh*sh*(1.+k*12.)))*exp(-dv*dv/(sv*sv));
    acc+=mix(vec3(1.,.72,.42),vec3(1.,.88,.7),k)*mod(L.w,40.)*mix(.04,.004,k)*g/(1.+r*.03);}
  for(int i=0;i<8;i++){vec4 B=uBeamP[i];if(B.w<=0.)continue;vec3 d=B.xyz-p;float r=length(d);if(r>90.)continue;vec3 u=d/r;
    float face=smoothstep(.1,.7,dot(uBeamD[i],-u));if(face<=0.)continue;
    float dh=atan(u.z,u.x)-hR;dh=mod(dh+3.14159,6.28318)-3.14159;float dv=asin(clamp(u.y,-1.,1.))-eR;
    acc+=vec3(1.,.96,.9)*B.w*1.6*face*exp(-dh*dh/(sh*sh*1.5))*exp(-dv*dv/(sv*sv))/(1.+r*.05);}
  return acc*uGlowOn;}
`;

type Src = { x: number; y: number; z: number; s: number };
const _list: { s: Src; d: number }[] = [];

export class GlowPools {
  /** street lamps of the loaded tiles, refreshed by the streamer */
  lamps: Src[] = [];
  /** extra sources such as shop windows (s > 40 marks a window: cooler light) */
  extra: Src[] = [];
  private t = 0;
  update(dt: number, cam: THREE.Vector3, night: number) {
    GU.uGlowOn.value = THREE.MathUtils.smoothstep(night, 0.15, 0.7);
    this.t -= dt; if (this.t > 0) return; this.t = 0.3;
    const arr = GU.uGlow.value; if (GU.uGlowOn.value <= 0) { for (const v of arr) v.w = 0; return; }
    _list.length = 0;
    for (const L of [this.lamps, this.extra]) for (const s of L) {
      const d = (s.x - cam.x) ** 2 + (s.z - cam.z) ** 2; if (d < 160 * 160) _list.push({ s, d });
    }
    _list.sort((a, b) => a.d - b.d);
    for (let i = 0; i < GLOW_N; i++) { const e = _list[i]; if (e) arr[i].set(e.s.x, e.s.y, e.s.z, e.s.s); else arr[i].w = 0; }
  }
  /** headlight beams of the cars nearest the camera, set every frame */
  beams(list: { p: THREE.Vector3; d: THREE.Vector3; on: number }[]) {
    const P = GU.uBeamP.value, D = GU.uBeamD.value;
    for (let i = 0; i < 8; i++) { const b = list[i]; if (b) { P[i].set(b.p.x, b.p.y, b.p.z, b.on); D[i].copy(b.d); } else P[i].w = 0; }
  }
}
export const glow = new GlowPools();
