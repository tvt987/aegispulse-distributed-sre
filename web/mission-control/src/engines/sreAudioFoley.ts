/**
 * Wave 19H — Opt-In Procedural Web Audio SRE Mission-Control Foley Engine
 *
 * Strictly muted by default (`enabled = false`): creates ZERO AudioContext until
 * the user clicks the stage Sound toggle. Zero external audio files, zero CDN URLs,
 * CSP-safe, zero per-frame allocations, and safe no-op fallback if AudioContext is absent.
 *
 * Auto-silences immediately on:
 *  - `tvt:pause-bg-webgl` (background GPU/CPU pause event)
 *  - `document.hidden` (`visibilitychange`)
 *  - Docs drawer open (`setDocsOpen(true)`)
 *  - Component unmount (`dispose()`)
 */

import type { LangMode } from '../i18n/translations';
import type { SreActivityPhaseId } from './sreActivityDirector';

export type SreAudioEventKind =
  | 'packet_tick'
  | 'raft_heartbeat'
  | 'breaker_trip'
  | 'chaos_fault'
  | 'auto_heal_dispatch'
  | 'slo_recovered'
  | 'ui_click';

export interface AudioParamLike {
  value: number;
  setValueAtTime(value: number, startTime: number): unknown;
  linearRampToValueAtTime?(value: number, endTime: number): unknown;
  exponentialRampToValueAtTime?(value: number, endTime: number): unknown;
  setTargetAtTime?(target: number, startTime: number, timeConstant: number): unknown;
  cancelScheduledValues?(cancelTime: number): unknown;
}

export interface AudioNodeLike {
  connect(destination: AudioNodeLike): unknown;
  disconnect?(): void;
}

export interface GainNodeLike extends AudioNodeLike {
  gain: AudioParamLike;
}

export interface OscillatorNodeLike extends AudioNodeLike {
  type: OscillatorType;
  frequency: AudioParamLike;
  start(when?: number): void;
  stop(when?: number): void;
}

export interface BiquadFilterNodeLike extends AudioNodeLike {
  type: BiquadFilterType;
  frequency: AudioParamLike;
  Q?: AudioParamLike;
}

export interface AudioContextLike {
  readonly state: AudioContextState | string;
  readonly currentTime: number;
  readonly destination: AudioNodeLike;
  createGain(): GainNodeLike;
  createOscillator(): OscillatorNodeLike;
  createBiquadFilter(): BiquadFilterNodeLike;
  resume(): Promise<void> | void;
  suspend(): Promise<void> | void;
  close(): Promise<void> | void;
}

export interface SreAudioFoleyOptions {
  /** Optional dependency-injected AudioContext constructor/factory for deterministic unit testing. */
  audioContextFactory?: () => AudioContextLike | null;
  /** Whether to bind `visibilitychange` and `tvt:pause-bg-webgl` window listeners automatically (default true). */
  attachWindowListeners?: boolean;
  /** Optional clock provider in milliseconds for deterministic throttle testing. */
  nowMs?: () => number;
}

export interface SreAudioStateSnapshot {
  readonly enabled: boolean;
  readonly supported: boolean;
  readonly contextCreated: boolean;
  readonly silencedByGuard: boolean;
  readonly externalPaused: boolean;
  readonly documentHidden: boolean;
  readonly docsOpen: boolean;
  readonly disposed: boolean;
  readonly activePhase: SreActivityPhaseId;
  readonly masterGainTarget: number;
}

export interface SreAudioToggleCopy {
  readonly label: string;
  readonly ariaLabel: string;
  readonly tooltip: string;
}

export interface SreAudioFoleyController {
  isEnabled(): boolean;
  isContextCreated(): boolean;
  isSilenced(): boolean;
  getSnapshot(): SreAudioStateSnapshot;
  setEnabled(next: boolean): boolean;
  toggle(): boolean;
  setExternalPause(paused: boolean): void;
  setDocumentHidden(hidden: boolean): void;
  setDocsOpen(open: boolean): void;
  onPhaseTransition(phase: SreActivityPhaseId): void;
  triggerEvent(kind: SreAudioEventKind): void;
  stepAmbient(dtSec: number, phase: SreActivityPhaseId, stormActive?: boolean): void;
  dispose(): void;
}

const MASTER_GAIN_ACTIVE = 0.16;
const HUM_BASE_GAIN = 0.028;
const HUM_HARMONIC_GAIN = 0.011;

const MIN_EVENT_INTERVAL_MS: Readonly<Record<SreAudioEventKind, number>> = {
  packet_tick: 110,
  raft_heartbeat: 340,
  breaker_trip: 220,
  chaos_fault: 180,
  auto_heal_dispatch: 220,
  slo_recovered: 320,
  ui_click: 60,
};

export function getSreAudioToggleCopy(lang: LangMode, enabled: boolean): SreAudioToggleCopy {
  if (lang === 'vi') {
    return enabled
      ? {
          label: 'Âm Thanh: BẬT',
          ariaLabel: 'Tắt âm thanh tổng hợp phòng điều khiển SRE',
          tooltip: 'Âm thanh Web Audio NOC đang bật — tự tắt khi mở Tài liệu hoặc ẩn tab',
        }
      : {
          label: 'Âm Thanh: TẮT',
          ariaLabel: 'Bật âm thanh tổng hợp phòng điều khiển SRE',
          tooltip: 'Bật âm thanh Web Audio NOC (nhịp Raft, cảnh báo breaker, chuông SLO xanh)',
        };
  }
  return enabled
    ? {
        label: 'Sound: ON',
        ariaLabel: 'Mute procedural SRE mission-control audio',
        tooltip: 'Procedural Web Audio NOC foley active — auto-silences on Docs drawer or hidden tab',
      }
    : {
        label: 'Sound: OFF',
        ariaLabel: 'Enable procedural SRE mission-control audio',
        tooltip: 'Opt-in procedural Web Audio NOC foley (console hum, Raft ticks, breaker alert, SLO chime)',
      };
}

function getDefaultAudioContextCtor(): (new () => AudioContextLike) | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    AudioContext?: new () => AudioContextLike;
    webkitAudioContext?: new () => AudioContextLike;
  };
  return w.AudioContext ?? w.webkitAudioContext ?? null;
}

function safeRampParam(param: AudioParamLike, target: number, now: number, durationSec: number): void {
  try {
    param.cancelScheduledValues?.(now);
    param.setValueAtTime(Math.max(0.0001, param.value || 0.0001), now);
    if (typeof param.linearRampToValueAtTime === 'function') {
      param.linearRampToValueAtTime(target, now + durationSec);
    } else if (typeof param.setTargetAtTime === 'function') {
      param.setTargetAtTime(target, now, Math.max(0.005, durationSec * 0.35));
    } else {
      param.value = target;
    }
  } catch {
    // Ignore audio scheduling errors in restricted runtimes
  }
}

function safeExpDecay(param: AudioParamLike, peak: number, start: number, attackSec: number, decaySec: number): void {
  try {
    param.setValueAtTime(0.0001, start);
    if (typeof param.linearRampToValueAtTime === 'function') {
      param.linearRampToValueAtTime(peak, start + attackSec);
    } else {
      param.setValueAtTime(peak, start + attackSec);
    }
    if (typeof param.exponentialRampToValueAtTime === 'function') {
      param.exponentialRampToValueAtTime(0.0001, start + attackSec + decaySec);
    } else if (typeof param.linearRampToValueAtTime === 'function') {
      param.linearRampToValueAtTime(0.0001, start + attackSec + decaySec);
    } else {
      param.value = 0.0001;
    }
  } catch {
    // Ignore envelope scheduling errors
  }
}

function getPhaseHumCutoffHz(phase: SreActivityPhaseId): number {
  switch (phase) {
    case 'retry_storm':
      return 340;
    case 'auto_heal':
      return 260;
    case 'slo_locked':
      return 205;
    case 'nominal_50k':
    default:
      return 225;
  }
}

export function createSreAudioFoley(options: SreAudioFoleyOptions = {}): SreAudioFoleyController {
  const resolveContext = (): AudioContextLike | null => {
    if (options.audioContextFactory) {
      try {
        return options.audioContextFactory();
      } catch {
        return null;
      }
    }
    const Ctor = getDefaultAudioContextCtor();
    if (!Ctor) return null;
    try {
      return new Ctor();
    } catch {
      return null;
    }
  };

  const supported = options.audioContextFactory ? true : getDefaultAudioContextCtor() !== null;
  const clockNowMs = options.nowMs ?? (() => (typeof performance !== 'undefined' ? performance.now() : Date.now()));

  let ctx: AudioContextLike | null = null;
  let masterGain: GainNodeLike | null = null;
  let humFilter: BiquadFilterNodeLike | null = null;
  let humBaseOsc: OscillatorNodeLike | null = null;
  let humHarmOsc: OscillatorNodeLike | null = null;
  let humBaseGain: GainNodeLike | null = null;
  let humHarmGain: GainNodeLike | null = null;

  let enabled = false;
  let contextCreated = false;
  let externalPaused = false;
  let documentHidden = typeof document !== 'undefined' ? Boolean(document.hidden) : false;
  let docsOpen = false;
  let disposed = false;
  let activePhase: SreActivityPhaseId = 'nominal_50k';
  let masterGainTarget = 0;

  let packetAccumSec = 0;
  let heartbeatAccumSec = 0;
  let lastEventMs: Record<SreAudioEventKind, number> = {
    packet_tick: -10000,
    raft_heartbeat: -10000,
    breaker_trip: -10000,
    chaos_fault: -10000,
    auto_heal_dispatch: -10000,
    slo_recovered: -10000,
    ui_click: -10000,
  };

  function isSilenced(): boolean {
    return disposed || !enabled || externalPaused || documentHidden || docsOpen;
  }

  function ensureGraphInitialized(): boolean {
    if (disposed) return false;
    if (ctx && masterGain) return true;
    const created = resolveContext();
    if (!created) return false;

    try {
      const mGain = created.createGain();
      mGain.gain.setValueAtTime(0, created.currentTime);
      mGain.connect(created.destination);

      // Quiet NOC console bed: warm 62Hz fundamental + subtle 124Hz triangle harmonic through lowpass
      const filter = created.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(getPhaseHumCutoffHz(activePhase), created.currentTime);
      filter.connect(mGain);

      const gBase = created.createGain();
      gBase.gain.setValueAtTime(HUM_BASE_GAIN, created.currentTime);
      gBase.connect(filter);

      const oscBase = created.createOscillator();
      oscBase.type = 'sine';
      oscBase.frequency.setValueAtTime(62, created.currentTime);
      oscBase.connect(gBase);
      oscBase.start(created.currentTime);

      const gHarm = created.createGain();
      gHarm.gain.setValueAtTime(HUM_HARMONIC_GAIN, created.currentTime);
      gHarm.connect(filter);

      const oscHarm = created.createOscillator();
      oscHarm.type = 'triangle';
      oscHarm.frequency.setValueAtTime(124, created.currentTime);
      oscHarm.connect(gHarm);
      oscHarm.start(created.currentTime);

      ctx = created;
      masterGain = mGain;
      humFilter = filter;
      humBaseOsc = oscBase;
      humHarmOsc = oscHarm;
      humBaseGain = gBase;
      humHarmGain = gHarm;
      contextCreated = true;
      return true;
    } catch {
      try {
        void created.close();
      } catch {
        // Ignore cleanup failure
      }
      return false;
    }
  }

  function syncOutputPower(): void {
    if (!ctx || !masterGain) {
      masterGainTarget = 0;
      return;
    }
    const now = ctx.currentTime;
    if (isSilenced()) {
      masterGainTarget = 0;
      safeRampParam(masterGain.gain, 0, now, 0.025);
      if (ctx.state === 'running') {
        try {
          const p = ctx.suspend();
          if (p && typeof (p as Promise<void>).catch === 'function') {
            (p as Promise<void>).catch(() => {});
          }
        } catch {
          // Ignore suspend failure
        }
      }
    } else {
      masterGainTarget = MASTER_GAIN_ACTIVE;
      if (ctx.state !== 'running') {
        try {
          const p = ctx.resume();
          if (p && typeof (p as Promise<void>).catch === 'function') {
            (p as Promise<void>).catch(() => {});
          }
        } catch {
          // Ignore resume failure
        }
      }
      safeRampParam(masterGain.gain, MASTER_GAIN_ACTIVE, now, 0.05);
      if (humFilter) {
        safeRampParam(humFilter.frequency, getPhaseHumCutoffHz(activePhase), now, 0.14);
      }
    }
  }

  function scheduleTone(
    type: OscillatorType,
    startFreq: number,
    endFreq: number,
    startOffsetSec: number,
    attackSec: number,
    decaySec: number,
    peakGain: number,
    cutoffHz?: number
  ): void {
    if (!ctx || !masterGain || isSilenced()) return;
    try {
      const t0 = ctx.currentTime + startOffsetSec;
      const tEnd = t0 + attackSec + decaySec + 0.015;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(startFreq, t0);
      if (endFreq !== startFreq && typeof osc.frequency.exponentialRampToValueAtTime === 'function') {
        osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), t0 + attackSec + decaySec);
      } else if (endFreq !== startFreq) {
        osc.frequency.setValueAtTime(endFreq, t0 + attackSec + decaySec);
      }

      safeExpDecay(gain.gain, peakGain, t0, attackSec, decaySec);

      if (cutoffHz && cutoffHz > 0) {
        const flt = ctx.createBiquadFilter();
        flt.type = 'lowpass';
        flt.frequency.setValueAtTime(cutoffHz, t0);
        osc.connect(flt);
        flt.connect(gain);
      } else {
        osc.connect(gain);
      }
      gain.connect(masterGain);

      osc.start(t0);
      osc.stop(tEnd);
    } catch {
      // Ignore synthesis failure on closed/suspended context
    }
  }

  function triggerEvent(kind: SreAudioEventKind): void {
    if (isSilenced() || !ctx || !masterGain) return;
    const nowMs = clockNowMs();
    if (nowMs - lastEventMs[kind] < MIN_EVENT_INTERVAL_MS[kind]) return;
    lastEventMs[kind] = nowMs;

    switch (kind) {
      case 'packet_tick':
        // Crisp high-precision telemetry routing tick
        scheduleTone('triangle', 1420, 1860, 0, 0.003, 0.022, 0.085, 3200);
        break;
      case 'raft_heartbeat':
        // Warm low-mid Raft leader quorum clock pulse
        scheduleTone('sine', 168, 112, 0, 0.008, 0.075, 0.14, 520);
        break;
      case 'breaker_trip':
        // Two-tone Amber-409 circuit-breaker trip warning
        scheduleTone('triangle', 660, 620, 0, 0.006, 0.085, 0.19, 1350);
        scheduleTone('triangle', 440, 390, 0.095, 0.006, 0.135, 0.18, 1150);
        break;
      case 'chaos_fault':
        // Controlled low-passed chaos-injection pulse
        scheduleTone('sawtooth', 320, 210, 0, 0.006, 0.11, 0.15, 780);
        break;
      case 'auto_heal_dispatch':
        // Ascending autonomous repair-drone telemetry sonar
        scheduleTone('sine', 540, 680, 0, 0.006, 0.065, 0.14);
        scheduleTone('sine', 810, 1060, 0.075, 0.006, 0.095, 0.13);
        break;
      case 'slo_recovered':
        // Serene emerald failover-green Cmaj7 harmonic chime
        scheduleTone('sine', 523.25, 523.25, 0, 0.012, 0.36, 0.12);
        scheduleTone('sine', 659.25, 659.25, 0.055, 0.012, 0.38, 0.11);
        scheduleTone('sine', 783.99, 783.99, 0.11, 0.012, 0.42, 0.10);
        scheduleTone('triangle', 987.77, 987.77, 0.165, 0.014, 0.46, 0.08, 2200);
        break;
      case 'ui_click':
        scheduleTone('sine', 880, 1120, 0, 0.003, 0.03, 0.09);
        break;
    }
  }

  function onPhaseTransition(phase: SreActivityPhaseId): void {
    activePhase = phase;
    if (ctx && humFilter && !isSilenced()) {
      safeRampParam(humFilter.frequency, getPhaseHumCutoffHz(phase), ctx.currentTime, 0.18);
    }
    if (isSilenced()) return;

    switch (phase) {
      case 'retry_storm':
        triggerEvent('breaker_trip');
        break;
      case 'auto_heal':
        triggerEvent('auto_heal_dispatch');
        break;
      case 'slo_locked':
        triggerEvent('slo_recovered');
        break;
      case 'nominal_50k':
      default:
        triggerEvent('raft_heartbeat');
        break;
    }
  }

  function stepAmbient(dtSec: number, phase: SreActivityPhaseId, stormActive = false): void {
    activePhase = phase;
    if (isSilenced() || !Number.isFinite(dtSec) || dtSec <= 0) return;
    const clampedDt = Math.min(0.05, dtSec);

    const packetPeriod =
      phase === 'retry_storm' || stormActive
        ? 0.24
        : phase === 'auto_heal'
          ? 0.36
          : phase === 'slo_locked'
            ? 0.62
            : 0.48;
    const heartbeatPeriod =
      phase === 'retry_storm' || stormActive ? 0.85 : phase === 'auto_heal' ? 1.05 : 1.35;

    packetAccumSec += clampedDt;
    if (packetAccumSec >= packetPeriod) {
      packetAccumSec = 0;
      triggerEvent('packet_tick');
    }

    heartbeatAccumSec += clampedDt;
    if (heartbeatAccumSec >= heartbeatPeriod) {
      heartbeatAccumSec = 0;
      triggerEvent(phase === 'retry_storm' || stormActive ? 'breaker_trip' : 'raft_heartbeat');
    }
  }

  function setEnabled(next: boolean): boolean {
    if (disposed) {
      enabled = false;
      return false;
    }
    if (!next) {
      enabled = false;
      syncOutputPower();
      return false;
    }
    // User explicitly opted in: lazily construct AudioContext only now
    if (!ensureGraphInitialized()) {
      enabled = false;
      return false;
    }
    enabled = true;
    syncOutputPower();
    if (!isSilenced()) {
      triggerEvent('ui_click');
    }
    return enabled;
  }

  function toggle(): boolean {
    return setEnabled(!enabled);
  }

  function setExternalPause(paused: boolean): void {
    const next = Boolean(paused);
    if (externalPaused === next) return;
    externalPaused = next;
    syncOutputPower();
  }

  function setDocumentHidden(hidden: boolean): void {
    const next = Boolean(hidden);
    if (documentHidden === next) return;
    documentHidden = next;
    syncOutputPower();
  }

  function setDocsOpen(open: boolean): void {
    const next = Boolean(open);
    if (docsOpen === next) return;
    docsOpen = next;
    syncOutputPower();
  }

  const handleVisibilityChange = () => {
    if (typeof document !== 'undefined') {
      setDocumentHidden(Boolean(document.hidden));
    }
  };

  const handleExternalPauseEvent = (ev: Event) => {
    const custom = ev as CustomEvent<{ paused?: boolean } | boolean | undefined>;
    const nextPaused =
      typeof custom.detail === 'boolean'
        ? custom.detail
        : typeof custom.detail?.paused === 'boolean'
          ? custom.detail.paused
          : !externalPaused;
    setExternalPause(nextPaused);
  };

  const shouldAttachListeners =
    options.attachWindowListeners !== false &&
    typeof window !== 'undefined' &&
    typeof document !== 'undefined';

  if (shouldAttachListeners) {
    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('tvt:pause-bg-webgl', handleExternalPauseEvent);
  }

  function dispose(): void {
    if (disposed) return;
    disposed = true;
    enabled = false;
    masterGainTarget = 0;

    if (shouldAttachListeners) {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('tvt:pause-bg-webgl', handleExternalPauseEvent);
    }

    try {
      humBaseOsc?.stop();
    } catch {
      // Ignore already-stopped oscillator
    }
    try {
      humHarmOsc?.stop();
    } catch {
      // Ignore already-stopped oscillator
    }
    try {
      humBaseOsc?.disconnect?.();
      humHarmOsc?.disconnect?.();
      humBaseGain?.disconnect?.();
      humHarmGain?.disconnect?.();
      humFilter?.disconnect?.();
      masterGain?.disconnect?.();
    } catch {
      // Ignore disconnect errors
    }
    if (ctx) {
      try {
        const p = ctx.close();
        if (p && typeof (p as Promise<void>).catch === 'function') {
          (p as Promise<void>).catch(() => {});
        }
      } catch {
        // Ignore close failure
      }
    }
    ctx = null;
    masterGain = null;
    humFilter = null;
    humBaseOsc = null;
    humHarmOsc = null;
    humBaseGain = null;
    humHarmGain = null;
  }

  return {
    isEnabled: () => enabled,
    isContextCreated: () => contextCreated,
    isSilenced,
    getSnapshot: () => ({
      enabled,
      supported,
      contextCreated,
      silencedByGuard: externalPaused || documentHidden || docsOpen,
      externalPaused,
      documentHidden,
      docsOpen,
      disposed,
      activePhase,
      masterGainTarget,
    }),
    setEnabled,
    toggle,
    setExternalPause,
    setDocumentHidden,
    setDocsOpen,
    onPhaseTransition,
    triggerEvent,
    stepAmbient,
    dispose,
  };
}
