import { describe, expect, it } from 'vitest';
import viteConfigRaw from '../../../vite.config.ts?raw';
import indexHtmlRaw from '../../../index.html?raw';
import appRaw from '../../App.tsx?raw';
import dstCanvasRaw from '../../components/DstChaosArenaCanvas.tsx?raw';
import liveTopologyRaw from '../../components/LivePacketTopologyCanvas.tsx?raw';
import workbenchDeepRaw from '../../components/WorkbenchDeepSuite.tsx?raw';
import sreAudioFoleyRaw from '../sreAudioFoley.ts?raw';
import {
  createSreAudioFoley,
  getSreAudioToggleCopy,
  type AudioContextLike,
  type AudioParamLike,
  type BiquadFilterNodeLike,
  type GainNodeLike,
  type OscillatorNodeLike,
} from '../sreAudioFoley';
import { clampWarRoomPan } from '../../components/DstChaosArenaCanvas';

const FORBIDDEN_EMOJI_OR_DINGBAT_RE = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;
const FORBIDDEN_BACKDROP_RE = /backdrop-filter|backdrop-blur/i;
const FORBIDDEN_SAST_RE = /\bdangerouslySetInnerHTML\b|\binnerHTML\b|\beval\s*\(|\bnew\s+Function\b/;

const ALL_PROD_SOURCES = import.meta.glob<string>(
  ['../../**/*.ts', '../../**/*.tsx', '../../**/*.css', '!../../**/__tests__/**'],
  { query: '?raw', import: 'default', eager: true }
);

interface MockAudioRig {
  readonly ctx: AudioContextLike;
  readonly getOscillatorsStarted: () => number;
  readonly getOscillatorsStopped: () => number;
  readonly getSuspendCalls: () => number;
  readonly getResumeCalls: () => number;
  readonly getCloseCalls: () => number;
  readonly getFilterCount: () => number;
  readonly getState: () => string;
}

function createMockAudioContextRig(): MockAudioRig {
  let state = 'suspended';
  let currentTime = 1.0;
  let oscillatorsStarted = 0;
  let oscillatorsStopped = 0;
  let suspendCalls = 0;
  let resumeCalls = 0;
  let closeCalls = 0;
  let filterCount = 0;

  function makeParam(initial = 0): AudioParamLike {
    return {
      value: initial,
      setValueAtTime(v: number) {
        this.value = v;
      },
      linearRampToValueAtTime(v: number) {
        this.value = v;
      },
      exponentialRampToValueAtTime(v: number) {
        this.value = v;
      },
      setTargetAtTime(v: number) {
        this.value = v;
      },
      cancelScheduledValues() {
        // no-op
      },
    };
  }

  const ctx: AudioContextLike = {
    get state() {
      return state;
    },
    get currentTime() {
      return currentTime;
    },
    destination: {
      connect() {
        return this;
      },
    },
    createGain(): GainNodeLike {
      return {
        gain: makeParam(1),
        connect(dest) {
          return dest;
        },
        disconnect() {
          // no-op
        },
      };
    },
    createOscillator(): OscillatorNodeLike {
      return {
        type: 'sine',
        frequency: makeParam(440),
        connect(dest) {
          return dest;
        },
        disconnect() {
          // no-op
        },
        start() {
          oscillatorsStarted += 1;
          currentTime += 0.01;
        },
        stop() {
          oscillatorsStopped += 1;
        },
      };
    },
    createBiquadFilter(): BiquadFilterNodeLike {
      filterCount += 1;
      return {
        type: 'lowpass',
        frequency: makeParam(240),
        connect(dest) {
          return dest;
        },
        disconnect() {
          // no-op
        },
      };
    },
    resume() {
      resumeCalls += 1;
      state = 'running';
      return Promise.resolve();
    },
    suspend() {
      suspendCalls += 1;
      state = 'suspended';
      return Promise.resolve();
    },
    close() {
      closeCalls += 1;
      state = 'closed';
      return Promise.resolve();
    },
  };

  return {
    ctx,
    getOscillatorsStarted: () => oscillatorsStarted,
    getOscillatorsStopped: () => oscillatorsStopped,
    getSuspendCalls: () => suspendCalls,
    getResumeCalls: () => resumeCalls,
    getCloseCalls: () => closeCalls,
    getFilterCount: () => filterCount,
    getState: () => state,
  };
}

describe('Wave 19H — Opt-In Procedural Web Audio SRE Mission-Control Foley', () => {
  it('boots strictly muted with ZERO AudioContext creation until explicit user opt-in', () => {
    let factoryCalls = 0;
    const rig = createMockAudioContextRig();
    const foley = createSreAudioFoley({
      attachWindowListeners: false,
      audioContextFactory: () => {
        factoryCalls += 1;
        return rig.ctx;
      },
    });

    expect(foley.isEnabled()).toBe(false);
    expect(foley.isContextCreated()).toBe(false);
    expect(foley.isSilenced()).toBe(true);

    // Calling transitions, events, and ambient steps while muted MUST NOT create AudioContext
    foley.onPhaseTransition('retry_storm');
    foley.triggerEvent('breaker_trip');
    foley.triggerEvent('slo_recovered');
    foley.stepAmbient(0.05, 'retry_storm', true);
    expect(factoryCalls).toBe(0);
    expect(foley.isContextCreated()).toBe(false);
    expect(rig.getOscillatorsStarted()).toBe(0);

    // Explicit user click opt-in lazily initializes AudioContext + quiet NOC hum
    expect(foley.toggle()).toBe(true);
    expect(factoryCalls).toBe(1);
    expect(foley.isEnabled()).toBe(true);
    expect(foley.isContextCreated()).toBe(true);
    expect(foley.isSilenced()).toBe(false);
    expect(rig.getResumeCalls()).toBeGreaterThanOrEqual(1);
    expect(rig.getFilterCount()).toBeGreaterThanOrEqual(1);
    expect(rig.getOscillatorsStarted()).toBeGreaterThanOrEqual(2);
    expect(foley.getSnapshot().masterGainTarget).toBeGreaterThan(0);

    foley.dispose();
  });

  it('synthesizes phase transitions, chaos warnings, SLO chimes, and ambient Raft/packet pulses when opted in', () => {
    let clockMs = 1000;
    const rig = createMockAudioContextRig();
    const foley = createSreAudioFoley({
      attachWindowListeners: false,
      nowMs: () => clockMs,
      audioContextFactory: () => rig.ctx,
    });

    foley.setEnabled(true);
    const baselineOsc = rig.getOscillatorsStarted();

    clockMs += 500;
    foley.onPhaseTransition('retry_storm');
    const afterStorm = rig.getOscillatorsStarted();
    expect(afterStorm).toBeGreaterThan(baselineOsc);

    clockMs += 500;
    foley.onPhaseTransition('auto_heal');
    const afterHeal = rig.getOscillatorsStarted();
    expect(afterHeal).toBeGreaterThan(afterStorm);

    clockMs += 500;
    foley.onPhaseTransition('slo_locked');
    const afterSlo = rig.getOscillatorsStarted();
    expect(afterSlo).toBeGreaterThanOrEqual(afterHeal + 4);

    for (let i = 0; i < 30; i++) {
      clockMs += 50;
      foley.stepAmbient(0.05, 'nominal_50k', false);
    }
    expect(rig.getOscillatorsStarted()).toBeGreaterThan(afterSlo);

    foley.dispose();
  });

  it('auto-silences immediately on tvt:pause-bg-webgl, document.hidden, Docs drawer open, and dispose()', () => {
    const rig = createMockAudioContextRig();
    const foley = createSreAudioFoley({
      attachWindowListeners: false,
      audioContextFactory: () => rig.ctx,
    });

    foley.setEnabled(true);
    expect(foley.isSilenced()).toBe(false);
    expect(rig.getState()).toBe('running');

    // 1. tvt:pause-bg-webgl -> immediate silence & suspend
    foley.setExternalPause(true);
    expect(foley.isSilenced()).toBe(true);
    expect(foley.getSnapshot().masterGainTarget).toBe(0);
    expect(rig.getSuspendCalls()).toBe(1);

    // 2. Also open Docs drawer while externally paused -> clearing external pause alone keeps silenced
    foley.setDocsOpen(true);
    foley.setExternalPause(false);
    expect(foley.isSilenced()).toBe(true);

    // Closing Docs drawer resumes cleanly since user still opted in
    foley.setDocsOpen(false);
    expect(foley.isSilenced()).toBe(false);
    expect(rig.getState()).toBe('running');

    // 3. document.hidden silences immediately and resumes on visible
    foley.setDocumentHidden(true);
    expect(foley.isSilenced()).toBe(true);
    expect(rig.getSuspendCalls()).toBe(2);
    foley.setDocumentHidden(false);
    expect(foley.isSilenced()).toBe(false);

    // 4. dispose() stops hum oscillators, closes AudioContext, and blocks re-enabling
    foley.dispose();
    expect(foley.getSnapshot().disposed).toBe(true);
    expect(foley.isEnabled()).toBe(false);
    expect(rig.getCloseCalls()).toBe(1);
    expect(rig.getOscillatorsStopped()).toBeGreaterThanOrEqual(2);
    expect(foley.setEnabled(true)).toBe(false);
  });

  it('falls back safely as a zero-throw no-op when AudioContext is absent or throws', () => {
    const absent = createSreAudioFoley({
      attachWindowListeners: false,
      audioContextFactory: () => null,
    });
    expect(absent.setEnabled(true)).toBe(false);
    expect(absent.toggle()).toBe(false);
    expect(absent.isContextCreated()).toBe(false);
    expect(() => {
      absent.onPhaseTransition('retry_storm');
      absent.triggerEvent('chaos_fault');
      absent.stepAmbient(0.05, 'slo_locked', false);
      absent.setDocsOpen(true);
      absent.setExternalPause(true);
      absent.dispose();
    }).not.toThrow();

    const throwing = createSreAudioFoley({
      attachWindowListeners: false,
      audioContextFactory: () => {
        throw new Error('AudioContext blocked by policy');
      },
    });
    expect(throwing.setEnabled(true)).toBe(false);
    expect(throwing.isEnabled()).toBe(false);
    expect(() => throwing.dispose()).not.toThrow();
  });

  it('provides clean bilingual EN/VI sound toggle labels with zero UI emojis', () => {
    const enOff = getSreAudioToggleCopy('en', false);
    const enOn = getSreAudioToggleCopy('en', true);
    const viOff = getSreAudioToggleCopy('vi', false);
    const viOn = getSreAudioToggleCopy('vi', true);

    expect(enOff.label).toBe('Sound: OFF');
    expect(enOn.label).toBe('Sound: ON');
    expect(viOff.label).toBe('Âm Thanh: TẮT');
    expect(viOn.label).toBe('Âm Thanh: BẬT');

    for (const copy of [enOff, enOn, viOff, viOn]) {
      expect(FORBIDDEN_EMOJI_OR_DINGBAT_RE.test(copy.label)).toBe(false);
      expect(FORBIDDEN_EMOJI_OR_DINGBAT_RE.test(copy.ariaLabel)).toBe(false);
      expect(FORBIDDEN_EMOJI_OR_DINGBAT_RE.test(copy.tooltip)).toBe(false);
    }
  });
});

describe('Wave 19H — Lean T=0 Bundle Preload, Zero-Lag React 19 & Hygiene Audit', () => {
  it('configures build.modulePreload.resolveDependencies excluding lazy docs/workbench chunks and keeps preload-helper in react-vendor', () => {
    expect(viteConfigRaw).toContain('modulePreload');
    expect(viteConfigRaw).toContain('resolveDependencies');
    expect(viteConfigRaw).toContain('ProjectDocsDrawer');
    expect(viteConfigRaw).toContain('workbench-deep');
    expect(viteConfigRaw).toContain('vite/preload-helper');
    expect(viteConfigRaw).toContain('/src/i18n/translations');
    expect(viteConfigRaw).toContain('/src/engines/sreAudioFoley');
  });

  it('uses startTransition and useDeferredValue for <16ms INP plus rAF pause & DPR<=2 guards across stages', () => {
    expect(appRaw).toContain('startTransition');
    expect(appRaw).toContain('docsOpen={docsOpen}');

    expect(dstCanvasRaw).toContain('startTransition');
    expect(dstCanvasRaw).toContain('useDeferredValue');
    expect(dstCanvasRaw).toContain('tvt:pause-bg-webgl');
    expect(dstCanvasRaw).toContain('document.hidden');
    expect(dstCanvasRaw).toContain('clampDevicePixelRatio(window.devicePixelRatio, 2)');
    expect(dstCanvasRaw).toContain('data-testid="sre-sound-toggle"');
    expect(dstCanvasRaw).toContain('createSreAudioFoley');

    expect(liveTopologyRaw).toContain('useDeferredValue');
    expect(liveTopologyRaw).toContain('tvt:pause-bg-webgl');
    expect(liveTopologyRaw).toContain('document.hidden || !isVisibleInViewport || isExternallyPaused');
    expect(liveTopologyRaw).toContain('clampDevicePixelRatio(window.devicePixelRatio, 2)');

    expect(workbenchDeepRaw).toContain('startTransition');
    expect(workbenchDeepRaw).toContain('useDeferredValue');
  });

  it('enforces zero backdrop-filter, zero UI emojis, zero external audio URLs, and zero SAST sinks across production source', () => {
    const entries = Object.entries(ALL_PROD_SOURCES);
    expect(entries.length).toBeGreaterThan(20);

    for (const [filePath, content] of entries) {
      expect(FORBIDDEN_BACKDROP_RE.test(content), `Found backdrop-filter in ${filePath}`).toBe(false);
      expect(FORBIDDEN_EMOJI_OR_DINGBAT_RE.test(content), `Found emoji/dingbat in ${filePath}`).toBe(false);
      expect(FORBIDDEN_SAST_RE.test(content), `Found SAST sink in ${filePath}`).toBe(false);
    }

    expect(FORBIDDEN_BACKDROP_RE.test(indexHtmlRaw)).toBe(false);
    expect(FORBIDDEN_EMOJI_OR_DINGBAT_RE.test(indexHtmlRaw)).toBe(false);
    expect(FORBIDDEN_SAST_RE.test(indexHtmlRaw)).toBe(false);
    expect(/https?:\/\/|\.mp3|\.wav|\.ogg|\.m4a/i.test(sreAudioFoleyRaw)).toBe(false);
  });

  it('clamps Wave 22 War-Room 2D viewport pan bounds and wires pinch-zoom, pointer capture & touch-none', () => {
    // At 100% zoom, pan stays cleanly centered at (0, 0)
    expect(clampWarRoomPan(120, -90, 1000, 580, 1.0)).toEqual({ x: 0, y: 0 });
    // At 160% zoom, pan permits corner inspection while staying safely clamped
    const zoomed = clampWarRoomPan(999, -999, 1000, 580, 1.6);
    expect(zoomed.x).toBeGreaterThan(250);
    expect(zoomed.x).toBeLessThan(400);
    expect(zoomed.y).toBeLessThan(-150);
    expect(zoomed.y).toBeGreaterThan(-250);

    expect(dstCanvasRaw).toContain('touch-none');
    expect(dstCanvasRaw).toContain('setPointerCapture');
    expect(dstCanvasRaw).toContain('onContextMenu');
    expect(dstCanvasRaw).toContain('activeTouchesRef');
  });
});
