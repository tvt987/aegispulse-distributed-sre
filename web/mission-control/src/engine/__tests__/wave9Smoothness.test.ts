import { describe, expect, it } from 'vitest';
import {
  clampDevicePixelRatio,
  clampFrameDeltaSeconds,
  createFrameTelemetryMeter,
  frameRateIndependentLerp,
  isEditableKeyboardTarget,
  prefersReducedMotion,
} from '../wave9Smoothness';

describe('Wave 9 VIP Pro Ultra & 60 FPS Smoothness Primitives', () => {
  it('clamps frame delta to <= 0.05s to prevent tab-switch physics spikes', () => {
    expect(clampFrameDeltaSeconds(1016.6, 1000)).toBeCloseTo(0.0166, 4);
    expect(clampFrameDeltaSeconds(5000, 1000)).toBe(0.05);
    expect(clampFrameDeltaSeconds(900, 1000)).toBe(0);
    expect(clampFrameDeltaSeconds(Number.NaN, 1000)).toBe(0);
  });

  it('computes frame-rate-independent exponential lerp consistently across 60Hz and 120Hz', () => {
    const dt60 = 1 / 60;
    const dt120 = 1 / 120;
    const oneStep60 = frameRateIndependentLerp(8, dt60);
    const step120 = frameRateIndependentLerp(8, dt120);
    const twoSteps120 = 1 - (1 - step120) * (1 - step120);
    expect(twoSteps120).toBeCloseTo(oneStep60, 6);
  });

  it('caps devicePixelRatio between 1 and 2 for crisp HiDPI without 4x fill-rate blowup', () => {
    expect(clampDevicePixelRatio(3)).toBe(2);
    expect(clampDevicePixelRatio(1.5)).toBe(1.5);
    expect(clampDevicePixelRatio(0.5)).toBe(1);
    expect(clampDevicePixelRatio(Number.NaN)).toBe(1);
  });

  it('throttles FPS telemetry emissions to >= 500ms windows and resets cleanly on resume', () => {
    const meter = createFrameTelemetryMeter(500);
    expect(meter.recordFrame(1000)).toBeNull();
    let emissions = 0;
    let lastSample: { fps: number; frameTimeMs: number } | null = null;
    for (let i = 1; i <= 30; i += 1) {
      const sample = meter.recordFrame(1000 + i * 16.67);
      if (sample) {
        emissions += 1;
        lastSample = sample;
      }
    }
    expect(emissions).toBe(1);
    expect(lastSample?.fps).toBeGreaterThanOrEqual(55);
    expect(lastSample?.fps).toBeLessThanOrEqual(65);
    expect(lastSample?.frameTimeMs).toBeCloseTo(16.7, 0);

    // Simulating visibilitychange hide -> resume after 10 seconds should not spike
    meter.reset(12000);
    expect(meter.recordFrame(12016.67)).toBeNull();
    expect(clampFrameDeltaSeconds(12016.67, 12000)).toBeCloseTo(0.01667, 4);
  });

  it('ignores studio keyboard shortcuts when focus is inside form inputs or contentEditable', () => {
    expect(isEditableKeyboardTarget({ tagName: 'INPUT' } as unknown as EventTarget)).toBe(true);
    expect(isEditableKeyboardTarget({ tagName: 'TEXTAREA' } as unknown as EventTarget)).toBe(true);
    expect(isEditableKeyboardTarget({ tagName: 'SELECT' } as unknown as EventTarget)).toBe(true);
    expect(
      isEditableKeyboardTarget({ tagName: 'DIV', isContentEditable: true } as unknown as EventTarget)
    ).toBe(true);
    expect(
      isEditableKeyboardTarget({
        tagName: 'SPAN',
        getAttribute: (n: string) => (n === 'contenteditable' ? 'true' : null),
      } as unknown as EventTarget)
    ).toBe(true);
    expect(isEditableKeyboardTarget({ tagName: 'DIV' } as unknown as EventTarget)).toBe(false);
    expect(isEditableKeyboardTarget(null)).toBe(false);
  });

  it('safely detects reduced-motion preference across browser and headless test runtimes', () => {
    expect(typeof prefersReducedMotion()).toBe('boolean');
  });
});
