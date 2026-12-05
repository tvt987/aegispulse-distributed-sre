import type { HdrHeatmapBin } from '../engines/chaosSloStressEngine';

export interface TvtStageMetricsPayload {
  mode: 'canvas2d-gpu' | 'webgl2-hybrid';
  sceneHasEnvironment: boolean;
  totalTriangles: number;
  drawCalls: number;
  activeCustomShaders: number;
  pbrTextureCount: number;
  hasShadows: boolean;
  hasRaycast: boolean;
  renderTier: 'high-gpu' | 'balanced-swiftshader';
  fpsRolling: number;
  heroLineOfSightRatio: number;
  heroLineOfSightClear: boolean;
  disposed: boolean;
}

declare global {
  interface Window {
    __TVT_STAGE_METRICS__?: TvtStageMetricsPayload;
  }
}

const SOFTWARE_GPU_RE =
  /swiftshader|llvmpipe|softpipe|mesa\s+offscreen|microsoft\s+basic\s+render|virtualbox|vmware|swrast/i;

/**
 * Lightweight 1x1 WebGL capability probe (`preserveDrawingBuffer: false`) with immediate
 * context loss release so SwiftShader pacing triggers cleanly without consuming GPU VRAM.
 */
export function detectCanvasRenderTier(): {
  renderTier: 'high-gpu' | 'balanced-swiftshader';
  isSoftware: boolean;
} {
  if (typeof document === 'undefined') {
    return { renderTier: 'balanced-swiftshader', isSoftware: true };
  }
  try {
    const probe = document.createElement('canvas');
    probe.width = 1;
    probe.height = 1;
    const gl = probe.getContext('webgl2', { preserveDrawingBuffer: false })
      ?? probe.getContext('webgl', { preserveDrawingBuffer: false });
    if (!gl) {
      return { renderTier: 'balanced-swiftshader', isSoftware: true };
    }
    let rendererStr = '';
    const debugInfo = gl.getExtension('WEBGL_debug_renderer_info');
    if (debugInfo) {
      const r = gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL);
      if (typeof r === 'string') rendererStr = r;
    } else {
      const r = gl.getParameter(gl.RENDERER);
      if (typeof r === 'string') rendererStr = r;
    }
    const loseCtx = gl.getExtension('WEBGL_lose_context');
    loseCtx?.loseContext();
    const isSoftware = !rendererStr || SOFTWARE_GPU_RE.test(rendererStr);
    return {
      renderTier: isSoftware ? 'balanced-swiftshader' : 'high-gpu',
      isSoftware,
    };
  } catch {
    return { renderTier: 'balanced-swiftshader', isSoftware: true };
  }
}

export interface ParticleSpriteAtlas {
  readonly emerald: HTMLCanvasElement;
  readonly amber: HTMLCanvasElement;
  readonly crimson: HTMLCanvasElement;
  readonly teal: HTMLCanvasElement;
  readonly violet: HTMLCanvasElement;
  readonly shadowDisc: HTMLCanvasElement;
  readonly spriteSize: number;
}

function makeGlowSprite(coreHex: string, midRgba: string, outerRgba: string, size = 32): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const g = c.getContext('2d');
  if (g) {
    const half = size / 2;
    const grad = g.createRadialGradient(half, half, 1.5, half, half, half);
    grad.addColorStop(0, '#ffffff');
    grad.addColorStop(0.24, coreHex);
    grad.addColorStop(0.55, midRgba);
    grad.addColorStop(1, outerRgba);
    g.fillStyle = grad;
    g.fillRect(0, 0, size, size);
  }
  return c;
}

function makeContactShadowDisc(size = 96): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const g = c.getContext('2d');
  if (g) {
    const half = size / 2;
    const grad = g.createRadialGradient(half, half, 6, half, half, half);
    grad.addColorStop(0, 'rgba(0, 0, 0, 0.52)');
    grad.addColorStop(0.55, 'rgba(2, 12, 16, 0.28)');
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, size, size);
  }
  return c;
}

/** Procedural offscreen sprite & shadow texture atlas (zero per-frame gradient allocations). */
export function createParticleSpriteAtlas(): ParticleSpriteAtlas {
  return {
    emerald: makeGlowSprite('#6ee7b7', 'rgba(16, 185, 129, 0.55)', 'rgba(16, 185, 129, 0)', 32),
    amber: makeGlowSprite('#fde68a', 'rgba(245, 158, 11, 0.58)', 'rgba(245, 158, 11, 0)', 32),
    crimson: makeGlowSprite('#fda4af', 'rgba(255, 42, 85, 0.72)', 'rgba(255, 42, 85, 0)', 36),
    teal: makeGlowSprite('#99f6e4', 'rgba(20, 184, 166, 0.48)', 'rgba(20, 184, 166, 0)', 28),
    violet: makeGlowSprite('#ddd6fe', 'rgba(139, 92, 246, 0.56)', 'rgba(139, 92, 246, 0)', 32),
    shadowDisc: makeContactShadowDisc(96),
    spriteSize: 32,
  };
}

/**
 * Procedural Geodesic World-Grid Telemetry Backdrop Texture (Dark Emerald-Teal Obsidian or Daylight Porcelain).
 * Pre-rendered once per resize/theme change -> 1 ctx.drawImage() per frame!
 */
export function createGeodesicBackdropTexture(
  width: number,
  height: number,
  isDark: boolean
): HTMLCanvasElement {
  const c = document.createElement('canvas');
  const w = Math.max(320, Math.round(width));
  const h = Math.max(240, Math.round(height));
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (!ctx) return c;

  // 1. Signature Con Cung Dark Emerald-Teal War-Room Gradient (or Daylight Studio)
  const bg = ctx.createRadialGradient(w * 0.48, h * 0.34, 30, w * 0.5, h * 0.44, Math.max(w, h) * 0.78);
  if (isDark) {
    bg.addColorStop(0, '#072429');
    bg.addColorStop(0.45, '#041418');
    bg.addColorStop(0.82, '#030d10');
    bg.addColorStop(1, '#02080a');
  } else {
    bg.addColorStop(0, '#ffffff');
    bg.addColorStop(0.55, '#f2faf7');
    bg.addColorStop(1, '#e3f1ec');
  }
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // 2. Geodesic World-Grid Projection (Latitude Parallels + Curved Longitude Meridians)
  const topoH = h * 0.635;
  const cx = w * 0.5;
  const cy = topoH * 0.52;
  ctx.save();
  ctx.strokeStyle = isDark ? 'rgba(20, 184, 166, 0.11)' : 'rgba(13, 148, 136, 0.11)';
  ctx.lineWidth = 1;

  // Concentric orbital telemetry ellipses
  const radii = [0.16, 0.28, 0.41, 0.54];
  for (const frac of radii) {
    ctx.beginPath();
    ctx.ellipse(cx, cy, w * frac, topoH * frac * 0.92, 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Curved geodesic longitude arcs (7 meridians across world fabric)
  ctx.strokeStyle = isDark ? 'rgba(45, 212, 191, 0.08)' : 'rgba(15, 118, 110, 0.08)';
  for (let m = -3; m <= 3; m++) {
    const spread = m * (w * 0.125);
    ctx.beginPath();
    ctx.moveTo(cx + spread * 0.45, 8);
    ctx.quadraticCurveTo(cx + spread * 1.48, cy, cx + spread * 0.45, topoH - 8);
    ctx.stroke();
  }

  // Curved geodesic latitude arcs
  for (let lat = 1; lat <= 4; lat++) {
    const y = (topoH / 5) * lat;
    const bend = (lat - 2.5) * 14;
    ctx.beginPath();
    ctx.moveTo(14, y);
    ctx.quadraticCurveTo(cx, y + bend, w - 14, y);
    ctx.stroke();
  }

  // Tactical micro-dot matrix
  ctx.fillStyle = isDark ? 'rgba(94, 234, 212, 0.10)' : 'rgba(15, 118, 110, 0.09)';
  for (let gx = 20; gx < w; gx += 32) {
    for (let gy = 20; gy < topoH; gy += 32) {
      ctx.fillRect(gx, gy, 1.4, 1.4);
    }
  }

  // Subtle Lower Deck Telemetry Divider + Grid
  ctx.fillStyle = isDark ? 'rgba(2, 10, 13, 0.72)' : 'rgba(232, 245, 241, 0.85)';
  ctx.fillRect(0, topoH, w, h - topoH);
  ctx.strokeStyle = isDark ? 'rgba(20, 184, 166, 0.34)' : 'rgba(13, 148, 136, 0.28)';
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  ctx.moveTo(0, topoH);
  ctx.lineTo(w, topoH);
  ctx.stroke();

  // Ambient amber-409 subtle corner accent vignette in dark mode
  if (isDark) {
    const amberGlow = ctx.createRadialGradient(w * 0.5, 24, 10, w * 0.5, 24, w * 0.32);
    amberGlow.addColorStop(0, 'rgba(245, 158, 11, 0.09)');
    amberGlow.addColorStop(1, 'rgba(245, 158, 11, 0)');
    ctx.fillStyle = amberGlow;
    ctx.fillRect(0, 0, w, topoH * 0.5);
  }
  ctx.restore();
  return c;
}

export interface HdrThermalShaderSurface {
  readonly canvas: HTMLCanvasElement;
  render(
    historySlices: readonly (readonly HdrHeatmapBin[])[],
    sloBudgetUs: number,
    isDark: boolean,
    chaosIntensity: number
  ): void;
}

/**
 * Procedural HDR Thermal Irradiance Transfer Shader (`ImageData` offscreen surface).
 * Evaluates a multi-stop perceptual emerald-teal -> amber-409 -> breach-crimson colormap
 * with micro-scanline modulation over live Gil Tene HDR logarithmic latency slices.
 */
export function createHdrThermalShaderSurface(width = 240, height = 84): HdrThermalShaderSurface {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  const imgData = ctx ? ctx.createImageData(width, height) : null;

  return {
    canvas,
    render(historySlices, sloBudgetUs, isDark, chaosIntensity) {
      if (!ctx || !imgData) return;
      const data = imgData.data;
      const sliceCount = Math.max(1, historySlices.length);
      const binCount = historySlices[0]?.length ?? 28;

      for (let py = 0; py < height; py++) {
        // Top of heatmap = high latency (1500ms), bottom = low latency (1ms)
        const binNorm = 1 - py / Math.max(1, height - 1);
        const binIdx = Math.min(binCount - 1, Math.max(0, Math.floor(binNorm * binCount)));
        const scanMod = (py & 1) === 0 ? 1.0 : 0.92;

        for (let px = 0; px < width; px++) {
          const sliceIdx = Math.min(sliceCount - 1, Math.floor((px / width) * sliceCount));
          const bin = historySlices[sliceIdx]?.[binIdx];
          const density = bin ? bin.density : 0;
          const isOverSlo = bin ? bin.highUs > sloBudgetUs : false;
          const off = (py * width + px) * 4;

          if (density <= 0.005) {
            // Subtle thermal floor wash responsive to chaosIntensity
            if (isDark) {
              data[off] = Math.round((4 + chaosIntensity * 26) * scanMod);
              data[off + 1] = Math.round((20 + (1 - chaosIntensity) * 10) * scanMod);
              data[off + 2] = Math.round((24 + (1 - chaosIntensity) * 8) * scanMod);
              data[off + 3] = 255;
            } else {
              data[off] = Math.round(238 + chaosIntensity * 14);
              data[off + 1] = Math.round(248 - chaosIntensity * 18);
              data[off + 2] = Math.round(245 - chaosIntensity * 16);
              data[off + 3] = 255;
            }
            continue;
          }

          // Smooth perceptual irradiance ramp:
          // Sub-SLO (< 50ms): Emerald-Teal (#10b981 -> #2dd4bf -> #fde68a peak)
          // Over-SLO (>= 50ms): Amber-409 (#f59e0b) -> Breach Crimson (#ff2a55 -> #ffe4e6 hot core)
          const d = Math.pow(Math.min(1, density), 0.58);
          let r = 0;
          let g = 0;
          let b = 0;

          if (!isOverSlo) {
            // Deep teal -> emerald -> luminous mint-gold core
            r = 8 + d * 88 + (d > 0.72 ? (d - 0.72) * 320 : 0);
            g = 72 + d * 172;
            b = 82 + d * 106;
          } else {
            // Amber-409 -> blazing breach crimson -> white-hot tail spike
            r = 188 + d * 67;
            g = 112 * (1 - d * 0.62) + (d > 0.78 ? (d - 0.78) * 280 : 0);
            b = 18 + d * 68;
          }

          data[off] = Math.min(255, Math.round(r * scanMod));
          data[off + 1] = Math.min(255, Math.round(g * scanMod));
          data[off + 2] = Math.min(255, Math.round(b * scanMod));
          data[off + 3] = 255;
        }
      }
      ctx.putImageData(imgData, 0, 0);
    },
  };
}
