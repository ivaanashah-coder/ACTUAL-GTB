export type Quality = 'low' | 'medium' | 'high' | 'ultra';
export interface Settings {
  quality: Quality; shadows: boolean; ambientOcclusion: boolean; antialias: boolean;
  resolutionScale: number; autoResolution: boolean; fov: number; viewDistance: number; tileRadius: number;
  mouseSens: number; invertY: boolean; volume: number; showFps: boolean; name: string;
}
const KEY = 'gtb.settings.v3';
export const PRESETS: Record<Quality, Partial<Settings>> = {
  low: { shadows: false, ambientOcclusion: false, antialias: false, viewDistance: 900, tileRadius: 1 },
  medium: { shadows: true, ambientOcclusion: false, antialias: true, viewDistance: 1300, tileRadius: 1 },
  high: { shadows: true, ambientOcclusion: true, antialias: true, viewDistance: 2000, tileRadius: 2 },
  ultra: { shadows: true, ambientOcclusion: true, antialias: true, viewDistance: 2800, tileRadius: 3 },
};
export function defaultSettings(): Settings {
  const mobile = /Android|iPhone|iPad/i.test(navigator.userAgent);
  // start on the smooth preset; the resolution adapts to keep the frame rate up
  const q: Quality = mobile ? 'low' : 'medium';
  return { quality: q, shadows: true, ambientOcclusion: false, antialias: true, resolutionScale: 1, autoResolution: true, fov: 68, viewDistance: 1300, tileRadius: 1,
    mouseSens: 1, invertY: false, volume: 0.7, showFps: false, name: '', ...PRESETS[q] };
}
export function loadSettings(): Settings {
  try { return { ...defaultSettings(), ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { return defaultSettings(); }
}
export function saveSettings(s: Settings) { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* private mode */ } }

/** draw distances (m) per preset: full trees, trees that cast shadows, full parked cars, simple parked cars */
export const LOD: Record<Quality, { tree: number; treeShadow: number; car: number; farCar: number }> = {
  low: { tree: 150, treeShadow: 0, car: 90, farCar: 300 },
  medium: { tree: 220, treeShadow: 70, car: 130, farCar: 450 },
  high: { tree: 300, treeShadow: 110, car: 180, farCar: 600 },
  ultra: { tree: 380, treeShadow: 150, car: 260, farCar: 800 },
};
