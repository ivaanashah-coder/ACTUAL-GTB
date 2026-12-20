// Physically based world materials. Procedural detail (brick, clapboard, windows, asphalt,
// puddles, snow) is computed in the shaders, so the world needs no texture downloads.
import * as THREE from 'three';
import { TEXU, BTEXU } from './textures';
import { GU, GLOW_GLSL } from './glowPools';
import { BUMPF, FACADE, GROUND, NOISE } from './glsl';

/** shared uniforms driven by the sky / weather system */
export const U = {
  night: { value: 0 }, snow: { value: 0 }, wet: { value: 0 }, time: { value: 0 },
  wind: { value: 0.3 }, tileMask: { value: null as THREE.DataTexture | null },
};

type Shader = THREE.WebGLProgramParametersWithUniforms;

/** far: the simplified far-city look, hidden where detailed tiles are loaded unless `keep` (the city past the map's edge) */
export function buildingMaterial(opts: { far?: boolean; keep?: boolean } = {}) {
  const mask = opts.far && !opts.keep;
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0, side: THREE.DoubleSide, shadowSide: THREE.FrontSide, envMapIntensity: 0.6 });
  m.onBeforeCompile = (sh: Shader) => {
    sh.uniforms.uNight = U.night; sh.uniforms.uSnow = U.snow; sh.uniforms.uTileMask = U.tileMask;
    Object.assign(sh.uniforms, GU); if (!opts.far) Object.assign(sh.uniforms, BTEXU);
    sh.vertexShader = 'attribute vec2 aWall;attribute vec4 aInfo;attribute float aBase;varying vec2 vWall;varying vec4 vInfo;varying vec3 vWP;varying vec3 vWN;varying float vBase;\n'
      + (mask ? 'uniform sampler2D uTileMask;\n' : '')
      + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
vWall=aWall;vInfo=aInfo;vBase=aBase;vWP=(modelMatrix*vec4(transformed,1.0)).xyz;vWN=normalize(mat3(modelMatrix)*objectNormal);`)
        .replace('#include <project_vertex>', mask ? `#include <project_vertex>
{ivec2 tc=ivec2(floor(aBase/500.),floor(aWall.y/500.));if(tc.x>=0&&tc.y>=0&&tc.x<32&&tc.y<32&&texelFetch(uTileMask,tc,0).r>.5)gl_Position=vec4(2.,2.,2.,1.);}` : '#include <project_vertex>');
    sh.fragmentShader = 'uniform float uNight;uniform float uSnow;varying vec2 vWall;varying vec4 vInfo;varying vec3 vWP;varying vec3 vWN;varying float vBase;\n' + NOISE + BUMPF + GLOW_GLSL
      + (opts.far ? '' : 'uniform sampler2D tBrick,tSiding,tStucco,tShingle,tSlate;uniform vec4 uBOn,uBM;uniform float uBOn2,uBM2;uniform vec3 uBrickMean,uSidingMean,uStuccoMean,uShingleMean,uSlateMean;\n'
        + 'float lumi(vec3 c){return dot(c,vec3(.2126,.7152,.0722));}\n')
      + 'float pRough=.85,pMetal=0.,pH=0.;vec3 pEmis=vec3(0.);\n'
      + sh.fragmentShader
        .replace('#include <color_fragment>', '#include <color_fragment>\n' + (opts.far ? FAR_FACADE : FACADE))
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor=pRough;')
        .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor=pMetal;')
        .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal=bumpN(normal,pH,-vViewPosition,faceDirection);')
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance+=pEmis;if(uGlowOn>0.)totalEmissiveRadiance+=diffuseColor.rgb*glowAt(vWP,normalize(vWN));');
  };
  m.customProgramCacheKey = () => (opts.far ? (mask ? 'gtb-bld-far' : 'gtb-bld-far-keep') : 'gtb-bld');
  return m;
}

// distant buildings: cheap windows only (aWall.x = metres along wall; aBase/aWall.y carry the tile x/z for hiding)
const FAR_FACADE = `
{vec3 base=diffuseColor.rgb;float y=vWP.y-vInfo.w;bool wall=abs(vWN.y)<.5;
 if(wall&&vInfo.x<8.5){float F=3.1;float fy=fract(y/F);float fx=fract(vInfo.y/2.7);
   if(fy>.3&&fy<.8&&fx>.25&&fx<.75&&y>1.){float r=h21(floor(vec2(vInfo.y/2.7,y/F))+vInfo.z);base=vec3(.06,.07,.09);pRough=.15;pMetal=.3;pEmis+=vec3(1.,.75,.45)*step(.55,r)*uNight*.45;}
   base*=.75+.25*smoothstep(0.,3.,y);}
 else if(!wall){pRough=.95;}
 diffuseColor.rgb=base;}`;

// Water (ground kind 14). The fraction of the kind says how near the shore it is (0 open water .. 0.45 at
// the shore, from the tile's water map). Deep blue-green in open water, lighter and greener in the
// shallows; drifting waves in three sizes; more mirror-like when seen across the surface than from
// above; foam lapping at the shore; rings when it rains; ice when it snows.
const WATER = `else {
      float sh=clamp((vKind-14.)/.45,0.,1.),t=uTime;
      float w1=vnoise(p*.22+vec2(t*.09,t*.05)),w2=vnoise(p*.9+vec2(-t*.21,t*.17)),w3=vnoise(p*3.1+vec2(t*.5,-t*.43));
      float wv=w1*.55+w2*.3+w3*.15;
      c=mix(vec3(.018,.05,.064),vec3(.07,.13,.105),smoothstep(.2,1.,sh))*(.88+.28*wv);
      vec3 vd=normalize(vViewPosition),upv=normalize((viewMatrix*vec4(0.,1.,0.,0.)).xyz);
      float fr=pow(1.-clamp(abs(dot(vd,upv)),0.,1.),4.);
      c*=1.-.4*fr;pRough=.03+.05*w3;pEnv=1.5+3.*fr;
      pH=(wv-.5)*.035+sin(dot(p,vec2(.6,.8))*1.1+t*1.3)*.006;
      if(uWet>.01){vec2 cl=floor(p*1.5),f=fract(p*1.5)-.5;float ph=fract(t*.9+h21(cl));float r=length(f+(vec2(h21(cl+3.),h21(cl+7.))-.5)*.4);pH+=smoothstep(.05,0.,abs(r-ph*.45))*(1.-ph)*.012*uWet;}
      float foam=smoothstep(.8,.97,sh+.12*(w2-.5))*smoothstep(.35,.65,vnoise(p*2.4+t*.3));
      c=mix(c,vec3(.72,.76,.76),foam*.6);pRough=mix(pRough,.6,foam);pEnv=mix(pEnv,.8,foam);
      float ice=uSnow*smoothstep(.25,.6,fbm(p*.05+6.));c=mix(c,vec3(.6,.66,.72)*(.9+.1*w3),ice*.85);pRough=mix(pRough,.25,ice);pH*=1.-ice*.8;}`;

export function groundMaterial() {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0, envMapIntensity: 0.22, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 });
  // photo textures (public/textures) replace grass / asphalt / concrete when present; two scales blended to hide tiling
  const photo = `
    if(uTexOn.x>.5&&(k<.5||abs(k-3.)<.5||abs(k-7.)<.5)){c=texA(tGrass,p,uTexM.x,n1)*1.45*(.9+.2*n2);}
    else if(uTexOn.y>.5&&(abs(k-1.)<.5||abs(k-15.)<.5)){c=texA(tAsph,p,uTexM.y,n1)*1.4*mix(1.,.55,uWet);pH=(dot(c,vec3(.3,.59,.11))-.14)*.04;c=mix(c,snow,uSnow*.3*n2);}
    else if(uTexOn.z>.5&&(abs(k-2.)<.5||abs(k-17.)<.5)){c=texA(tConc,p,uTexM.z,n1)*1.4*mix(1.,.6,uWet);pH=(dot(c,vec3(.3,.59,.11))-.25)*.03;c=mix(c,snow,uSnow*.4*n2);}
    if(soft){`;
  // the last branch of GROUND is water (kind 14: ponds, rivers, the harbour); swap in animated water
  const WATER_AT = 'else {c=vec3(.36,.355,.34)*(.9+.1*n2);pRough=.85;}';
  if (!GROUND.includes(WATER_AT)) console.warn('groundMaterial: water branch not found in GROUND, water will look like concrete');
  const ground = GROUND.replace('\n    if(soft){', photo).replace(WATER_AT,
    WATER);
  m.onBeforeCompile = (sh: Shader) => {
    sh.uniforms.uNight = U.night; sh.uniforms.uSnow = U.snow; sh.uniforms.uWet = U.wet; sh.uniforms.uTime = U.time; Object.assign(sh.uniforms, TEXU);
    Object.assign(sh.uniforms, GU);
    sh.vertexShader = 'attribute float aKind;varying float vKind;varying vec3 vWP;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvKind=aKind;vWP=(modelMatrix*vec4(transformed,1.0)).xyz;');
    sh.fragmentShader = 'uniform float uNight;uniform float uSnow;uniform float uWet;uniform float uTime;varying float vKind;varying vec3 vWP;\nuniform sampler2D tGrass;uniform sampler2D tAsph;uniform sampler2D tConc;uniform vec3 uTexOn;uniform vec3 uTexM;\n' + NOISE + BUMPF + GLOW_GLSL
      + 'vec3 texA(sampler2D t,vec2 p,float m,float n){vec3 a=texture2D(t,p/m).rgb;vec3 b=texture2D(t,p/(m*2.7)+vec2(.37,.71)).rgb;return mix(a,b,smoothstep(.3,.7,n)*.6);}\n'
      + 'float pRough=.9;float pSpark=0.;float pH=0.;float pEnv=1.;\n'
      + sh.fragmentShader
        .replace('#include <color_fragment>', '#include <color_fragment>\n' + ground)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor=pRough;')
        .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal=bumpN(normal,pH,-vViewPosition,faceDirection);')
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance+=vec3(pSpark)*.5;if(uGlowOn>0.){totalEmissiveRadiance+=diffuseColor.rgb*glowAt(vWP,vec3(0.,1.,0.))*(1.+(1.-pRough)*1.5);float wr=smoothstep(.55,.08,pRough);if(wr>0.)totalEmissiveRadiance+=glowRefl(vWP,pRough)*wr;}')
        .replace('#include <lights_fragment_maps>', '#include <lights_fragment_maps>\n#ifdef USE_ENVMAP\nradiance*=pEnv;\n#endif');
  };
  m.customProgramCacheKey = () => 'gtb-ground';
  return m;
}

/** terrain far away: the map image on low-res terrain, hidden where detailed tiles are loaded */
export function farTerrainMaterial(map: THREE.Texture, bounds: { W: number; H: number }) {
  const m = new THREE.MeshStandardMaterial({ map, roughness: 0.95, metalness: 0, envMapIntensity: 0.2 });
  m.onBeforeCompile = (sh: Shader) => {
    sh.uniforms.uTileMask = U.tileMask; sh.uniforms.uWH = { value: new THREE.Vector2(bounds.W, bounds.H) };
    sh.vertexShader = 'uniform vec2 uWH;varying vec3 vWP;\n' + sh.vertexShader.replace('#include <uv_vertex>', '#include <uv_vertex>\n').replace('#include <begin_vertex>', '#include <begin_vertex>\nvWP=(modelMatrix*vec4(transformed,1.)).xyz;');
    sh.fragmentShader = 'uniform vec2 uWH;uniform sampler2D uTileMask;varying vec3 vWP;\n' + NOISE + sh.fragmentShader
      .replace('#include <map_fragment>', `{vec2 uv=vWP.xz/uWH;bool inside=uv.x>0.&&uv.y>0.&&uv.x<1.&&uv.y<1.;
        ivec2 tc=ivec2(floor(vWP.x/500.),floor(vWP.z/500.));if(tc.x>=0&&tc.y>=0&&tc.x<32&&tc.y<32&&texelFetch(uTileMask,tc,0).r>.5)discard;
        vec3 grass=mix(vec3(.2,.24,.12),vec3(.3,.31,.17),fbm(vWP.xz*.01))*.6;
        vec4 tx=texture2D(map,vec2(uv.x,1.-uv.y));diffuseColor.rgb=inside?tx.rgb*.85:grass;}`);
  };
  m.customProgramCacheKey = () => 'gtb-farterrain';
  return m;
}

export function markMaterial() {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, metalness: 0, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6 });
  m.onBeforeCompile = (sh: Shader) => {
    sh.uniforms.uWet = U.wet; sh.uniforms.uSnow = U.snow; Object.assign(sh.uniforms, GU);
    sh.vertexShader = 'varying vec3 vWP;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvWP=(modelMatrix*vec4(transformed,1.)).xyz;');
    sh.fragmentShader = 'uniform float uWet;uniform float uSnow;varying vec3 vWP;\n' + NOISE + GLOW_GLSL + sh.fragmentShader
      .replace('#include <color_fragment>', `#include <color_fragment>
      {float wear=smoothstep(.45,.75,fbm(vWP.xz*1.7));diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.19,.19,.2),wear*.55);
       diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.85,.87,.9),uSnow*.8);if(wear>.92)discard;}`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor=mix(.7,.2,uWet);')
      // the same lamp light and wet reflections as the road under the paint
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\nif(uGlowOn>0.){totalEmissiveRadiance+=diffuseColor.rgb*glowAt(vWP,vec3(0.,1.,0.))*(1.+uWet*1.2);if(uWet>.05)totalEmissiveRadiance+=glowRefl(vWP,.2)*uWet*.6;}');
  };
  m.customProgramCacheKey = () => 'gtb-mark';
  return m;
}

export function fenceMaterial() {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0, side: THREE.FrontSide });
  m.onBeforeCompile = (sh: Shader) => {
    sh.uniforms.uSnow = U.snow;
    sh.vertexShader = 'attribute float aKind;attribute vec2 aUv;varying float vK;varying vec2 vU;varying vec3 vWP;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvK=aKind;vU=aUv;vWP=(modelMatrix*vec4(transformed,1.)).xyz;');
    sh.fragmentShader = 'uniform float uSnow;varying float vK;varying vec2 vU;varying vec3 vWP;\n' + NOISE + 'float pRough=.85,pMetal=0.;\n' + sh.fragmentShader
      .replace('#include <color_fragment>', `#include <color_fragment>
      {float k=floor(vK+.5);vec3 c;vec2 u=vU;
       if(k<1.5){float b=fract(u.x/.14);c=vec3(.46,.36,.27)*(.85+.25*h21(vec2(floor(u.x/.14),3.)))*(.9+.1*vnoise(u*vec2(2.,9.)));if(b<.05)c*=.5;if(abs(u.y-.35)<.05||abs(u.y-1.45)<.05)c*=.8;}
       else if(k<2.5){float b=fract(u.x/.12);float topcut=u.y-(.85+.1*(1.-abs(b-.5)*2.));if(b<.32&&u.y>.12||topcut>0.&&u.y>.2)discard;if(abs(u.y-.25)<.04||abs(u.y-.72)<.04)b=.5;c=vec3(.9,.9,.87);pRough=.6;}
       else if(k<3.5){vec2 q=u*vec2(3.,5.);q.x+=step(1.,mod(floor(q.y),2.))*.5;vec2 f=fract(q);float j=step(.08,f.x)*step(.1,f.y);c=mix(vec3(.3,.29,.27),mix(vec3(.42,.4,.36),vec3(.6,.55,.47),h21(floor(q)))*(.8+.3*vnoise(u*9.)),j);pRough=.95;}
       else if(k<4.5){vec2 hq=vec2(u.x,vWP.y);float aa=1.-smoothstep(.02,.08,length(fwidth(hq)));float n=fbm(hq*1.6+vWP.xz*.3);float lf=mix(.5,vnoise(hq*16.),aa);float lf2=mix(.5,vnoise(hq*41.+3.),aa);c=mix(vec3(.05,.11,.03),vec3(.14,.24,.07),n)*(.6+.5*lf)*(.75+.4*lf2)*mix(.7,1.05,smoothstep(0.,1.4,u.y));pRough=.95;}
       else if(k<5.5){vec2 q=vec2(u.x+u.y,u.x-u.y)/.07;vec2 f=abs(fract(q)-.5);float wire=step(.42,max(f.x,f.y));bool post=fract(u.x/2.6)<.03||u.y>1.12;if(wire<.5&&!post)discard;c=vec3(.55,.57,.58);pRough=.4;pMetal=.8;}
       else{float b=fract(u.x/.13);bool rail=abs(u.y-.15)<.03||abs(u.y-1.05)<.03;if(b>.12&&!rail)discard;c=vec3(.03);pRough=.45;pMetal=.6;}
       c=mix(c,vec3(.88,.9,.93),uSnow*step(.5,k>3.5&&k<4.5?1.:0.)*.7);
       diffuseColor.rgb=c;}`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor=pRough;')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor=pMetal;');
  };
  m.customProgramCacheKey = () => 'gtb-fence';
  return m;
}

/** wind-swayed foliage. With a map it is a leaf-card canopy: alpha-tested, two-sided, normals kept from the mesh */
export function foliageMaterial(opts: { color?: number; map?: THREE.Texture } = {}) {
  const cards = !!opts.map;
  const m = new THREE.MeshStandardMaterial({ color: opts.color ?? 0xffffff, vertexColors: true, roughness: 0.85, metalness: 0, envMapIntensity: 0.3,
    map: opts.map ?? null, alphaTest: cards ? 0.5 : 0, side: cards ? THREE.DoubleSide : THREE.FrontSide, alphaToCoverage: cards });
  m.onBeforeCompile = (sh: Shader) => {
    sh.uniforms.uTime = U.time; sh.uniforms.uWind = U.wind; sh.uniforms.uSnow = U.snow;
    sh.vertexShader = 'uniform float uTime;uniform float uWind;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      {vec4 ip=vec4(0.);
       #ifdef USE_INSTANCING
       ip=instanceMatrix[3];
       #endif
       float w=max(0.,position.y-1.5)*.012*uWind;float ph=ip.x*.13+ip.z*.17;
       transformed.x+=sin(uTime*1.7+ph+position.y*.3)*w;transformed.z+=cos(uTime*1.3+ph)*w*.7;
       ${cards ? 'transformed+=normal*sin(uTime*3.1+ph+position.x*2.)*.04*uWind;' : ''}}`);
    let f = 'uniform float uSnow;\n' + sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
      diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.85,.88,.92),uSnow*smoothstep(.2,.8,vNormal.y)*.8);`);
    if (cards) f = f.replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal=normalize(vNormal);');
    sh.fragmentShader = f;
  };
  m.customProgramCacheKey = () => (cards ? 'gtb-foliage-cards' : 'gtb-foliage');
  return m;
}
