// Renderer, sky, sun, image-based lighting, post-processing, day/night and weather.
import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { BloomEffect, EffectComposer, EffectPass, RenderPass, SMAAEffect, SMAAPreset, ToneMappingEffect, ToneMappingMode, VignetteEffect, BrightnessContrastEffect, HueSaturationEffect, Effect, BlendFunction } from 'postprocessing';
import { N8AOPostPass } from 'n8ao';
import { U } from './materials';
import { LightPool, setLightPool } from './lightPool';
import { NOISE } from './glsl';
import { clamp, lerp } from '../core/math';
import type { Settings } from '../core/settings';
import { AdaptiveResolution } from '../core/adaptive';

// Guard every lit material against overflow and NaN. The scene renders into a half-float buffer, and a
// single pixel past its range (a sun glint on glass at a grazing angle) turns into Inf; the bloom blur
// then spreads that over the whole screen as a black frame.
THREE.ShaderChunk.opaque_fragment = THREE.ShaderChunk.opaque_fragment.replace('gl_FragColor = vec4( outgoingLight, diffuseColor.a );',
  'outgoingLight = any(isnan(outgoingLight)) || any(isinf(outgoingLight)) ? vec3(0.) : min(outgoingLight, vec3(2000.));\ngl_FragColor = vec4( outgoingLight, diffuseColor.a );');

// The same guard for the sky: near the afternoon sun its scattering term overflows half-float and the
// whole western sky rendered black.
(Sky as any).SkyShader.vertexShader = (Sky as any).SkyShader.vertexShader.replace('gl_Position.z = gl_Position.w;', 'gl_Position.z = gl_Position.w * 0.99999;');
(Sky as any).SkyShader.fragmentShader = (Sky as any).SkyShader.fragmentShader.replace('gl_FragColor = vec4( texColor, 1.0 );',
  'texColor = any(isnan(texColor)) || any(isinf(texColor)) ? vec3(0.5, 0.62, 0.8) : min(texColor, vec3(120.));\ntexColor *= vec3(.66, .7, .78);\ngl_FragColor = vec4( texColor, 1.0 );');

export type Weather = 'clear' | 'cloudy' | 'rain' | 'storm' | 'snow' | 'fog';
const WX: Record<Weather, { cloud: number; fog: number; wet: number; rain: number; snow: number; dim: number; wind: number }> = {
  clear: { cloud: 0.3, fog: 0.00008, wet: 0, rain: 0, snow: 0, dim: 1, wind: 0.25 },
  cloudy: { cloud: 0.65, fog: 0.00018, wet: 0, rain: 0, snow: 0, dim: 0.75, wind: 0.5 },
  rain: { cloud: 0.9, fog: 0.00045, wet: 1, rain: 1, snow: 0, dim: 0.5, wind: 0.8 },
  storm: { cloud: 1, fog: 0.0007, wet: 1, rain: 1.8, snow: 0, dim: 0.35, wind: 1.4 },
  snow: { cloud: 0.85, fog: 0.0006, wet: 0, rain: 0, snow: 1, dim: 0.65, wind: 0.5 },
  fog: { cloud: 0.6, fog: 0.0028, wet: 0.35, rain: 0, snow: 0, dim: 0.6, wind: 0.15 },
};

/** film-style grade in linear light before tone mapping: warm white balance, slightly
 *  lifted warm shadows and a little extra punch in the midtones (the "GTA" look) */
class GradeEffect extends Effect {
  constructor() {
    super('Grade', `uniform vec3 uGain;uniform float uNight;
void mainImage(const in vec4 inputColor,const in vec2 uv,out vec4 outputColor){
  vec3 c=inputColor.rgb*uGain;float l=dot(c,vec3(.2126,.7152,.0722));
  vec3 shadowTint=mix(vec3(1.06,1.,.9),vec3(.9,.96,1.12),uNight);
  c=mix(c*shadowTint,c,smoothstep(0.,.35,l));
  c=max(vec3(0.),l+(c-l)*1.08);
  outputColor=vec4(c,inputColor.a);}`, { blendFunction: BlendFunction.NORMAL, uniforms: new Map<string, THREE.Uniform<any>>([['uGain', new THREE.Uniform(new THREE.Vector3(1.05, 1, 0.9))], ['uNight', new THREE.Uniform(0)]]) });
  }
}

export class Gfx {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera: THREE.PerspectiveCamera;
  composer!: EffectComposer;
  sun = new THREE.DirectionalLight(0xffffff, 3);
  moon = new THREE.DirectionalLight(0x9fb4ff, 0);
  hemi = new THREE.HemisphereLight(0xbfd8ff, 0x5a4c3a, 0.6);
  sky = new Sky();
  stars!: THREE.Points;
  clouds!: THREE.Mesh;
  rain!: THREE.InstancedMesh;
  private pmrem: THREE.PMREMGenerator;
  private envScene = new THREE.Scene();
  private envSky = new Sky();
  /** the city around the horizon and an overcast layer, so reflections show buildings and grey cloud instead of a bright sky */
  private envCity!: THREE.Mesh;
  private envCloud!: THREE.Mesh;
  private envRT: THREE.WebGLRenderTarget | null = null;
  private envTimer = 0;
  private lastSunDir = new THREE.Vector3();
  private n8ao: any = null;
  private bloom!: BloomEffect;
  private grade = new GradeEffect();
  hours = 15.5;            // time of day
  timeScale = 60;          // game seconds per real second (1 day = 24 min)
  weather: Weather = 'clear';
  wx = { ...WX.clear };
  private wxTarget = { ...WX.clear };
  sunDir = new THREE.Vector3();
  nightness = 0;
  shadowRadius = 90;
  fogColor = new THREE.Color();

  constructor(canvas: HTMLCanvasElement, private settings: Settings) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false, depth: true, logarithmicDepthBuffer: false });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NoToneMapping; // done in post
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.camera = new THREE.PerspectiveCamera(65, 1, 0.1, 9000);
    this.scene.fog = new THREE.FogExp2(0xbfd1e5, 0.00012);
    this.pmrem = new THREE.PMREMGenerator(this.renderer);

    // sky
    this.sky.scale.setScalar(2000); // well inside the far plane at every view distance
    (this.sky.material as THREE.ShaderMaterial).uniforms.turbidity.value = 4;
    (this.sky.material as THREE.ShaderMaterial).uniforms.rayleigh.value = 1.4;
    (this.sky.material as THREE.ShaderMaterial).uniforms.mieCoefficient.value = 0.0028;
    (this.sky.material as THREE.ShaderMaterial).uniforms.mieDirectionalG.value = 0.8;
    (this.sky.material as THREE.ShaderMaterial).depthWrite = false;
    this.sky.frustumCulled = false;
    this.scene.add(this.sky);
    this.envSky.scale.setScalar(1000);
    this.envScene.add(this.envSky);
    const envGround = new THREE.Mesh(new THREE.CircleGeometry(900, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x5a5246 }));
    envGround.position.y = -20; this.envScene.add(envGround);
    this.envCity = new THREE.Mesh(new THREE.CylinderGeometry(800, 800, 200, 64, 1, true), new THREE.MeshBasicMaterial({ map: skylineTexture(), transparent: true, side: THREE.BackSide, depthWrite: false, fog: false }));
    this.envCity.position.y = 80; this.envCity.renderOrder = 2;
    this.envCloud = new THREE.Mesh(new THREE.SphereGeometry(950, 32, 16), new THREE.MeshBasicMaterial({ color: 0x888888, transparent: true, opacity: 0, side: THREE.BackSide, depthWrite: false, fog: false }));
    this.envCloud.renderOrder = 1;
    this.envScene.add(this.envCloud, this.envCity);

    // lights
    this.sun.castShadow = true;
    this.sun.shadow.bias = -0.0004; this.sun.shadow.normalBias = 0.6;
    this.scene.add(this.sun, this.sun.target, this.moon, this.moon.target, this.hemi);

    setLightPool(new LightPool(this.scene, 4));
    this.makeStars(); this.makeClouds(); this.makeRain();
    this.applySettings();
  }

  applySettings() {
    const s = this.settings;
    const q = s.quality;
    const sm = q === 'low' ? 1024 : q === 'ultra' ? 4096 : 2048;
    this.sun.shadow.mapSize.set(sm, sm);
    this.sun.shadow.map?.dispose(); (this.sun.shadow as any).map = null;
    this.shadowRadius = q === 'low' ? 50 : q === 'medium' ? 70 : q === 'high' ? 100 : 140;
    const c = this.sun.shadow.camera as THREE.OrthographicCamera;
    c.left = c.bottom = -this.shadowRadius; c.right = c.top = this.shadowRadius; c.near = 1; c.far = 900; c.updateProjectionMatrix();
    this.renderer.shadowMap.enabled = s.shadows;
    this.camera.fov = s.fov; this.camera.far = s.viewDistance + 3000; this.camera.updateProjectionMatrix();
    this.buildComposer();
    this.resize();
  }

  /** device pixels per CSS pixel: the screen's own sharpness, up to a pixel budget for the preset, times the user's scale and the automatic scale */
  private pixelRatio() {
    const q = this.settings.quality, px = window.innerWidth * window.innerHeight;
    const budget = q === 'low' ? 1.5e6 : q === 'medium' ? 3.6e6 : q === 'high' ? 6e6 : 1.4e7;
    const fit = Math.max(q === 'low' ? 0.75 : 1, Math.sqrt(budget / Math.max(1, px)));
    return Math.min(window.devicePixelRatio, q === 'low' ? 1 : 2, fit) * this.settings.resolutionScale * this.auto.scale;
  }
  private auto = new AdaptiveResolution();
  /** call once per displayed frame with the real time since the last one */
  adapt(dt: number) {
    if (!this.settings.autoResolution) { if (this.auto.scale !== 1) { this.auto.reset(); this.resize(); } return; }
    if (!document.hidden && this.auto.sample(dt)) this.resize();
  }

  private buildComposer() {
    this.composer?.dispose();
    const q = this.settings.quality;
    this.composer = new EffectComposer(this.renderer, { frameBufferType: THREE.HalfFloatType, multisampling: this.settings.antialias && q !== 'low' ? 4 : 0 });
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    if (this.settings.ambientOcclusion && q !== 'low') {
      const ao = new N8AOPostPass(this.scene, this.camera, 1, 1);
      ao.configuration.aoRadius = 2.6; ao.configuration.distanceFalloff = 1.2; ao.configuration.intensity = 1.5;
      ao.configuration.halfRes = q !== 'ultra'; ao.configuration.gammaCorrection = false;
      ao.setQualityMode(q === 'ultra' ? 'High' : q === 'high' ? 'Medium' : 'Low');
      this.n8ao = ao; this.composer.addPass(ao);
    } else this.n8ao = null;
    this.bloom = new BloomEffect({ intensity: 0.9, luminanceThreshold: 1.05, luminanceSmoothing: 0.25, mipmapBlur: true, radius: 0.7 });
    const tone = new ToneMappingEffect({ mode: ToneMappingMode.AGX });
    const grade = new HueSaturationEffect({ saturation: 0.16 });
    const bc = new BrightnessContrastEffect({ contrast: 0.07, brightness: 0 });
    const vig = new VignetteEffect({ offset: 0.32, darkness: 0.42 });
    const effects: any[] = [this.grade, this.bloom, tone, grade, bc, vig];
    if (this.settings.antialias) effects.push(new SMAAEffect({ preset: q === 'ultra' ? SMAAPreset.ULTRA : SMAAPreset.HIGH }));
    this.composer.addPass(new EffectPass(this.camera, ...effects));
  }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setPixelRatio(this.pixelRatio()); this.renderer.setSize(w, h, false);
    this.composer?.setSize(w, h);
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
  }

  setWeather(w: Weather) { this.weather = w; this.wxTarget = { ...WX[w] }; }

  /** game-clock text, e.g. "3:42 PM" */
  clock() { const h = Math.floor(this.hours), m = Math.floor((this.hours - h) * 60); return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`; }

  update(dt: number, focus: THREE.Vector3) {
    // always daytime: the clock runs from 8 AM to 5:30 PM, then starts the next morning
    this.hours += (dt * this.timeScale) / 3600; if (this.hours >= 17.5 || this.hours < 8) this.hours = 8;
    U.time.value += dt;
    // weather blends over ~8 s
    const k = 1 - Math.exp(-dt / 8);
    for (const key of Object.keys(this.wx) as (keyof typeof this.wx)[]) this.wx[key] = lerp(this.wx[key], this.wxTarget[key], k);
    U.wet.value = clamp(this.wx.wet, 0, 1); U.snow.value = lerp(U.snow.value, this.wxTarget.snow > 0 ? 1 : 0, dt / 60); U.wind.value = this.wx.wind;

    // sun path for Boston (42.3 N): elevation peaks ~ 50 degrees, azimuth sweeps east -> south -> west
    const t = (this.hours - 6) / 12; // 0 sunrise, 1 sunset
    const elev = Math.sin(t * Math.PI) * 0.86 - 0.08; // radians
    const az = Math.PI * (t - 0.5) * 1.05; // 0 = south
    this.sunDir.set(Math.sin(az) * Math.cos(elev), Math.sin(elev), Math.cos(az) * Math.cos(elev)).normalize();
    const day = clamp((this.sunDir.y + 0.08) / 0.25, 0, 1);
    this.nightness = 1 - day;
    U.night.value = clamp(1 - (this.sunDir.y + 0.02) / 0.14, 0, 1);

    const su = (this.sky.material as THREE.ShaderMaterial).uniforms;
    su.sunPosition.value.copy(this.sunDir);
    const oc = Math.max(0, (this.wx.cloud - 0.18) / 0.82); // overcast amount (a clear day still has a few fair-weather clouds)
    su.turbidity.value = 2.4 + oc * 9.6; su.rayleigh.value = 1.9 + oc * 0.8;
    const dim = this.wx.dim;
    const warm = clamp(1 - this.sunDir.y / 0.35, 0, 1);
    this.sun.color.setRGB(1, lerp(0.97, 0.62, warm), lerp(0.92, 0.38, warm));
    this.sun.intensity = 3.9 * day * dim * clamp(this.sunDir.y * 6, 0, 1);
    this.sun.castShadow = this.settings.shadows && this.sun.intensity > 0.05;
    this.moon.intensity = 0.22 * (1 - day) * (1 - oc * 0.7);
    this.hemi.intensity = lerp(0.2, 0.7, day) * lerp(1, 0.75, oc); // sky light fills the shade, so shadows keep their detail
    this.hemi.groundColor.setRGB(lerp(0.42, 0.35, day), lerp(0.3, 0.3, day), lerp(0.2, 0.23, day)); // at night the lit streets bounce warm light up
    this.hemi.color.setRGB(lerp(0.25, 0.8, day), lerp(0.3, 0.84, day), lerp(0.5, 0.92, day));

    // shadow camera follows the focus, snapped to texels to stop shimmering
    const R = this.shadowRadius, texel = (2 * R) / this.sun.shadow.mapSize.x;
    const L = this.sunDir.y > 0.05 ? this.sunDir : new THREE.Vector3(0.3, 1, 0.2).normalize();
    const f = focus.clone();
    const m = new THREE.Matrix4().lookAt(new THREE.Vector3(), L.clone().negate(), new THREE.Vector3(0, 1, 0));
    const inv = m.clone().invert(); f.applyMatrix4(inv); f.x = Math.round(f.x / texel) * texel; f.y = Math.round(f.y / texel) * texel; f.applyMatrix4(m);
    this.sun.position.copy(f).addScaledVector(L, 400); this.sun.target.position.copy(f);
    const mdir = this.sunDir.clone().negate(); if (mdir.y < 0.2) mdir.y = 0.2;
    this.moon.position.copy(focus).addScaledVector(mdir.normalize(), 400); this.moon.target.position.copy(focus);

    // fog colour tracks the horizon
    this.fogColor.setRGB(lerp(0.02, 0.68, day), lerp(0.03, 0.76, day), lerp(0.06, 0.86, day)).multiplyScalar(lerp(0.55, 1, dim));
    if (warm > 0 && day > 0) this.fogColor.lerp(new THREE.Color(0.95, 0.66, 0.45), warm * 0.35 * day);
    const fog = this.scene.fog as THREE.FogExp2; fog.color.copy(this.fogColor); fog.density = this.wx.fog * (this.settings.quality === 'low' ? 1.6 : 1);
    this.sky.position.copy(this.camera.position);
    (this.stars.material as THREE.PointsMaterial).opacity = clamp(this.nightness * 1.2 - 0.2, 0, 1) * (1 - oc);
    this.stars.position.copy(this.camera.position);
    this.clouds.position.copy(this.camera.position); this.clouds.scale.setScalar(this.camera.far * 0.8);
    const cu = (this.clouds.material as THREE.ShaderMaterial).uniforms;
    cu.uCover.value = this.wx.cloud; cu.uDay.value = day; cu.uSun.value.copy(this.sunDir); cu.uTime.value = U.time.value;

    // rain / snow streaks around the camera
    const amt = this.wx.rain + this.wxTarget.snow * this.wx.snow;
    this.rain.visible = amt > 0.02;
    if (this.rain.visible) this.updateRain(dt, amt);

    // re-light the world from the sky every few seconds
    this.envTimer -= dt;
    if (this.envTimer <= 0 || this.lastSunDir.angleTo(this.sunDir) > 0.05) {
      this.envTimer = 6; this.lastSunDir.copy(this.sunDir);
      const eu = (this.envSky.material as THREE.ShaderMaterial).uniforms;
      for (const key of ['turbidity', 'rayleigh', 'mieCoefficient', 'mieDirectionalG']) eu[key].value = su[key].value;
      eu.sunPosition.value.copy(this.sunDir.y < -0.05 ? new THREE.Vector3(0, -0.05, 1) : this.sunDir);
      { const lum = lerp(0.03, 1, day) * lerp(1, dim, 0.5);
        (this.envCity.material as THREE.MeshBasicMaterial).color.setRGB(0.55 * lum + 0.05 * this.nightness, 0.52 * lum + 0.035 * this.nightness, 0.5 * lum + 0.02 * this.nightness);
        const cm = this.envCloud.material as THREE.MeshBasicMaterial; const g = lerp(0.02, 1.05, day) * lerp(1, dim, 0.6);
        cm.color.setRGB(g, g * 1.02, g * 1.06); cm.opacity = clamp((this.wx.cloud - 0.45) / 0.4, 0, 1); this.envCloud.visible = cm.opacity > 0.01; }
      const rt = this.pmrem.fromScene(this.envScene as any, 0, 1, 2000);
      this.envRT?.dispose(); this.envRT = rt;
      this.scene.environment = rt.texture;
      this.scene.environmentIntensity = lerp(0.13, 0.95, day) * lerp(1, 0.7, Math.max(0, (this.wx.cloud - 0.18) / 0.82));
    }
    this.bloom.intensity = lerp(0.22, 1.3, this.nightness);
    { const gu = this.grade.uniforms; (gu.get('uNight')!.value as any) = this.nightness; const g = gu.get('uGain')!.value as THREE.Vector3; const w = clamp(1 - this.sunDir.y / 0.5, 0, 1) * day;
      g.set(lerp(1.05, 1.1, w), lerp(1, 0.98, w), lerp(0.9, 0.8, w)).lerp(new THREE.Vector3(0.92, 0.97, 1.08), this.nightness); }
    if (this.n8ao) this.n8ao.configuration.color = new THREE.Color(0, 0, 0);
  }

  private shadowTurn = 0;
  render() {
    // the sun's shadow map is a quarter of the frame, and nobody sees it refresh at half rate: the old map keeps its own matrix
    this.renderer.shadowMap.autoUpdate = this.settings.quality === 'ultra' || (this.shadowTurn++ & 1) === 0;
    this.composer.render();
  }

  /** Draw everything once, seen or not, while the loading screen is up: the browser compiles each shader the first
   *  time it is used, and doing that mid-drive froze the game for up to a fifth of a second. */
  warm(extra: THREE.Object3D[] = []) {
    const stage = new THREE.Group(); stage.position.copy(this.sun.target.position); stage.add(...extra);
    stage.traverse((o) => { if ((o as THREE.Light).isLight) o.visible = false; });
    this.scene.add(stage); stage.updateMatrixWorld(true);
    const undo: (() => void)[] = [() => { stage.clear(); stage.removeFromParent(); }], shown = new Map<THREE.Object3D, boolean>();
    this.scene.traverse((o) => shown.set(o, o.visible && (o.parent ? shown.get(o.parent) ?? true : true)));
    for (const [o, on] of shown) {
      const { visible, frustumCulled } = o; undo.push(() => { o.visible = visible; o.frustumCulled = frustumCulled; });
      o.visible = (o as THREE.Light).isLight ? on : true; o.frustumCulled = false; // the set of lit lights is part of each shader, so it must not change
      const im = o as THREE.InstancedMesh; if (im.isInstancedMesh && !im.count) { im.count = 1; undo.push(() => { im.count = 0; }); }
    }
    this.renderer.shadowMap.autoUpdate = true;
    try { this.composer.render(); } finally { for (const u of undo) u(); }
  }

  // ------------------------------------------------------------ sky extras
  private makeStars() {
    const n = 2500, p = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const u = Math.random() * 2 - 1, a = Math.random() * Math.PI * 2, r = 6000;
      const s = Math.sqrt(1 - u * u); p[i * 3] = Math.cos(a) * s * r; p[i * 3 + 1] = Math.abs(u) * r; p[i * 3 + 2] = Math.sin(a) * s * r;
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    this.stars = new THREE.Points(g, new THREE.PointsMaterial({ color: 0xffffff, size: 2.2, sizeAttenuation: false, transparent: true, opacity: 0, fog: false, depthWrite: false }));
    this.stars.frustumCulled = false; this.stars.renderOrder = -2; this.scene.add(this.stars);
  }

  private makeClouds() {
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide,
      uniforms: { uCover: { value: 0.2 }, uDay: { value: 1 }, uSun: { value: new THREE.Vector3() }, uTime: { value: 0 } },
      vertexShader: 'varying vec3 vW;void main(){vec4 w=modelMatrix*vec4(position,1.);vW=w.xyz;gl_Position=projectionMatrix*viewMatrix*w;}',
      fragmentShader: `uniform float uCover,uDay,uTime;uniform vec3 uSun;varying vec3 vW;${NOISE}
        float cl(vec2 p,float t){vec2 w=vec2(fbm(p*1.3+7.1),fbm(p*1.3+2.9))-.5;p+=w*.55;float n=fbm(p)*.62+fbm(p*3.1+3.)*.27+vnoise(p*9.)*.11;return smoothstep(t,t+.13,n);}
        void main(){vec3 V=normalize(vW-cameraPosition);if(V.y<.015)discard;vec2 hp=cameraPosition.xz+V.xz*(1500.-cameraPosition.y)/V.y;
          vec2 p=hp*.0003+vec2(uTime*.004,uTime*.0015);float t=.56-uCover*.22;
          float c=cl(p,t);if(c<.003)discard;
          vec2 sd=normalize(uSun.xz+vec2(1e-4));float sh=cl(p+sd*.05,t)*.6+cl(p+sd*.11,t)*.4;
          float d=length(hp-cameraPosition.xz);c*=smoothstep(22000.,8000.,d);
          float ph=pow(max(dot(V,normalize(uSun)),0.),6.);
          float dusk=smoothstep(.16,0.,uSun.y)*step(-.05,uSun.y);
          vec3 lit=mix(vec3(.12,.13,.17),mix(vec3(.97,.98,1.),vec3(1.,.72,.5),dusk),uDay);lit=mix(lit,vec3(.5,.52,.56)*uDay+.06,uCover*uCover*.85);
          vec3 shade=mix(vec3(.05,.06,.08),mix(vec3(.74,.78,.86),vec3(.62,.5,.55),dusk),uDay)*mix(1.,.6,uCover*uCover);
          vec3 col=mix(lit,shade,clamp(sh*.55+c*.2-.1,0.,1.));
          col+=mix(vec3(1.,.95,.85),vec3(1.,.6,.35),dusk)*ph*(1.-c)*1.6*uDay;
          col=mix(col,mix(vec3(.62,.72,.85),vec3(.8,.62,.55),dusk)*uDay+vec3(.04,.05,.07),smoothstep(3000.,11000.,d)*.6);
          col*=mix(1.,2.8,uDay*(1.-uCover*.72));gl_FragColor=vec4(col,c*.95);}`,
    });
    // a dome around the camera; each pixel finds where its view ray meets the cloud layer 1.5 km up, so the clouds run all the way to the horizon instead of stopping at the far plane
    this.clouds = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 16, 0, Math.PI * 2, 0, Math.PI / 2), mat);
    this.clouds.frustumCulled = false; this.clouds.renderOrder = -1; this.scene.add(this.clouds);
  }

  private rainSeed: Float32Array = new Float32Array(0);
  private makeRain() {
    const n = 6000;
    const g = new THREE.BoxGeometry(0.012, 0.55, 0.012);
    const m = new THREE.MeshBasicMaterial({ color: 0xaab8c8, transparent: true, opacity: 0.35, depthWrite: false });
    this.rain = new THREE.InstancedMesh(g, m, n); this.rain.frustumCulled = false; this.rain.visible = false;
    this.rainSeed = new Float32Array(n * 3); for (let i = 0; i < n * 3; i++) this.rainSeed[i] = Math.random();
    this.scene.add(this.rain);
  }
  private rainT = 0;
  private updateRain(dt: number, amt: number) {
    this.rainT += dt; const snow = this.wxTarget.snow > 0;
    const n = Math.min(this.rain.instanceMatrix.count, Math.floor(6000 * clamp(amt, 0, 1.8) / 1.8));
    this.rain.count = n;
    const c = this.camera.position, M = new THREE.Matrix4(), S = 38;
    const fall = snow ? 1.6 : 13;
    (this.rain.material as THREE.MeshBasicMaterial).opacity = snow ? 0.9 : 0.32;
    (this.rain.material as THREE.MeshBasicMaterial).color.set(snow ? 0xffffff : 0xaab8c8);
    const sc = snow ? new THREE.Vector3(5, 0.1, 5) : new THREE.Vector3(1, 1, 1);
    for (let i = 0; i < n; i++) {
      const sx = this.rainSeed[i * 3], sy = this.rainSeed[i * 3 + 1], sz = this.rainSeed[i * 3 + 2];
      const x = c.x + (((sx * S * 2 - (c.x % (S * 2))) % (S * 2)) + S * 2) % (S * 2) - S + (snow ? Math.sin(this.rainT + sy * 20) * 0.6 : 0);
      const z = c.z + (((sz * S * 2 - (c.z % (S * 2))) % (S * 2)) + S * 2) % (S * 2) - S;
      const y = c.y + 25 - (((sy * 50 + this.rainT * fall) % 50));
      M.makeScale(sc.x, sc.y, sc.z).setPosition(x, y, z); this.rain.setMatrixAt(i, M);
    }
    this.rain.instanceMatrix.needsUpdate = true;
  }
}

/** a band of rooftops for the reflection map: buildings fill the bottom of the band, sky shows above them */
function skylineTexture() {
  const W = 2048, H = 128; const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const x = cv.getContext('2d')!;
  let r = 7; const rnd = () => ((r = (r * 16807) % 2147483647) / 2147483647);
  // the cylinder spans 20 m below the horizon to 180 m above, so the horizon sits at 90% of the height
  const hz = H * 0.9;
  for (let px = 0; px < W;) {
    const w = 20 + rnd() * 70; const h = hz * (0.25 + rnd() * rnd() * 0.75); const shade = 80 + rnd() * 60;
    x.fillStyle = `rgb(${shade},${shade * 0.92},${shade * 0.86})`; x.fillRect(px, H - h - (H - hz), w + 1, h + (H - hz));
    // rows of windows
    for (let wy = H - h - (H - hz) + 4; wy < hz - 3; wy += 6) for (let wx = px + 3; wx < px + w - 3; wx += 5) { x.fillStyle = rnd() < 0.5 ? 'rgba(30,34,42,0.6)' : 'rgba(150,160,170,0.35)'; x.fillRect(wx, wy, 2, 3); }
    px += w;
  }
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping; t.repeat.x = 3; return t;
}
