/**
 * Wave 18 — Living World SRE Activity Director (Pure TypeScript Choreography Engine)
 * Zero DOM dependencies, zero Math.random(), clamped dt <= 0.05s, deterministic phase transitions.
 */

export type SreActivityPhaseId =
  | 'nominal_50k'
  | 'retry_storm'
  | 'auto_heal'
  | 'slo_locked';

export type CommanderMood =
  | 'monitoring'
  | 'alert_command'
  | 'dispatching'
  | 'approved';

export type ShieldVisualMode =
  | 'standby'
  | 'engaged'
  | 'half_open'
  | 'verified';

export interface SreActivityPhaseMeta {
  readonly id: SreActivityPhaseId;
  readonly stepNumber: 1 | 2 | 3 | 4;
  readonly labelEn: string;
  readonly labelVi: string;
  readonly badgeEn: string;
  readonly badgeVi: string;
  readonly callsignTag: string;
  readonly summaryEn: string;
  readonly summaryVi: string;
  readonly accentHex: string;
  readonly commanderMood: CommanderMood;
  readonly shieldMode: ShieldVisualMode;
  readonly targetShieldEnergy: number;
  readonly stormProbesActive: boolean;
  readonly repairBotsActive: boolean;
  readonly verificationSweepActive: boolean;
  readonly shuttleSpeedMultiplier: number;
  readonly targetRpsLabel: string;
  readonly targetP99Ms: number;
  readonly targetSloLabel: string;
}

export const SRE_PHASE_ORDER: readonly SreActivityPhaseId[] = [
  'nominal_50k',
  'retry_storm',
  'auto_heal',
  'slo_locked',
] as const;

export const DEFAULT_PHASE_DURATION_SEC = 6.5;
export const MAX_DIRECTOR_DT_SEC = 0.05;

export const SRE_ACTIVITY_PHASES: readonly SreActivityPhaseMeta[] = [
  {
    id: 'nominal_50k',
    stepNumber: 1,
    labelEn: 'Nominal 50K',
    labelVi: 'Tải Ổn Định 50K RPS',
    badgeEn: '50K RPS · SLO GREEN',
    badgeVi: '50K RPS · SLO XANH',
    callsignTag: 'MONITOR',
    summaryEn: 'Steady cyan traffic shuttles flow across Redis Lua & 5-region Raft while Commander monitors green SLOs.',
    summaryVi: 'Tàu lưu lượng cyan vận hành mượt qua Redis Lua & cụm Raft 5 vùng; Chỉ huy SRE giám sát SLO xanh.',
    accentHex: '#22d3ee',
    commanderMood: 'monitoring',
    shieldMode: 'standby',
    targetShieldEnergy: 0.28,
    stormProbesActive: false,
    repairBotsActive: false,
    verificationSweepActive: false,
    shuttleSpeedMultiplier: 1.0,
    targetRpsLabel: '50,400 RPS',
    targetP99Ms: 11.8,
    targetSloLabel: '99.98%',
  },
  {
    id: 'retry_storm',
    stepNumber: 2,
    labelEn: 'Retry Storm',
    labelVi: 'Bão Retry & Chặn Breaker',
    badgeEn: '503 STORM · BREAKER LOCK',
    badgeVi: 'BÃO 503 · KHÓA BREAKER',
    callsignTag: 'DEFEND',
    summaryEn: 'Crimson 503 cascade storm probes surge; Amber/Emerald Circuit-Breaker Shield snaps shut deflecting overload.',
    summaryVi: 'Đầu dò bão 503 đỏ thẫm tràn tới; Khiên Circuit-Breaker hổ phách-ngọc khóa chặt chặn quá tải.',
    accentHex: '#f59e0b',
    commanderMood: 'alert_command',
    shieldMode: 'engaged',
    targetShieldEnergy: 1.0,
    stormProbesActive: true,
    repairBotsActive: false,
    verificationSweepActive: false,
    shuttleSpeedMultiplier: 1.32,
    targetRpsLabel: '148K SURGE',
    targetP99Ms: 38.4,
    targetSloLabel: 'SHIELDED',
  },
  {
    id: 'auto_heal',
    stepNumber: 3,
    labelEn: 'Auto-Heal Bot',
    labelVi: 'Drone Tự Phục Hồi Node',
    badgeEn: 'REPAIR BOTS · P99 <15ms',
    badgeVi: 'DRONE VÁ NODE · P99 <15ms',
    callsignTag: 'DISPATCH',
    summaryEn: 'Autonomous emerald SRE Auto-Healer Drones zip from Command Desk to degraded shards restoring healthy p99 <15ms.',
    summaryVi: 'Drone tự phục hồi SRE ngọc lục bảo phóng từ Bàn Chỉ Huy tới shard suy giảm khôi phục p99 <15ms.',
    accentHex: '#10b981',
    commanderMood: 'dispatching',
    shieldMode: 'half_open',
    targetShieldEnergy: 0.56,
    stormProbesActive: false,
    repairBotsActive: true,
    verificationSweepActive: false,
    shuttleSpeedMultiplier: 1.15,
    targetRpsLabel: '54,200 RPS',
    targetP99Ms: 13.4,
    targetSloLabel: 'HEALING',
  },
  {
    id: 'slo_locked',
    stepNumber: 4,
    labelEn: '99.99% SLO',
    labelVi: 'Khóa Chuẩn 99.99% SLO',
    badgeEn: '99.99% SLO VERIFIED',
    badgeVi: 'KHÓA CHUẨN 99.99% SLO',
    callsignTag: 'VERIFIED',
    summaryEn: 'Emerald verification pulse sweeps all 5 Raft citadels & data fabric while Commander flashes green approval.',
    summaryVi: 'Xung xác minh ngọc lục bảo quét toàn cụm 5 vùng Raft và Chỉ huy SRE xác nhận trạng thái xanh.',
    accentHex: '#34d399',
    commanderMood: 'approved',
    shieldMode: 'verified',
    targetShieldEnergy: 0.42,
    stormProbesActive: false,
    repairBotsActive: false,
    verificationSweepActive: true,
    shuttleSpeedMultiplier: 1.08,
    targetRpsLabel: '52,800 RPS',
    targetP99Ms: 10.6,
    targetSloLabel: '99.99%',
  },
] as const;

const PHASE_META_MAP: Readonly<Record<SreActivityPhaseId, SreActivityPhaseMeta>> = {
  nominal_50k: SRE_ACTIVITY_PHASES[0],
  retry_storm: SRE_ACTIVITY_PHASES[1],
  auto_heal: SRE_ACTIVITY_PHASES[2],
  slo_locked: SRE_ACTIVITY_PHASES[3],
};

export function getSrePhaseMeta(phase: SreActivityPhaseId): SreActivityPhaseMeta {
  return PHASE_META_MAP[phase];
}

export function getNextSrePhase(phase: SreActivityPhaseId): SreActivityPhaseId {
  const idx = SRE_PHASE_ORDER.indexOf(phase);
  const nextIdx = (idx + 1) % SRE_PHASE_ORDER.length;
  return SRE_PHASE_ORDER[nextIdx];
}

export function getPreviousSrePhase(phase: SreActivityPhaseId): SreActivityPhaseId {
  const idx = SRE_PHASE_ORDER.indexOf(phase);
  const prevIdx = (idx - 1 + SRE_PHASE_ORDER.length) % SRE_PHASE_ORDER.length;
  return SRE_PHASE_ORDER[prevIdx];
}

export interface SreDirectorState {
  phase: SreActivityPhaseId;
  autoCycle: boolean;
  phaseElapsedSec: number;
  phaseDurationSec: number;
  totalElapsedSec: number;
  transitionAlpha: number;
  shieldEnergy: number;
  healProgress: number;
  sweepProgress: number;
  cycleCount: number;
  lastPhaseChangedAtSec: number;
}

export function createInitialSreDirectorState(
  initialPhase: SreActivityPhaseId = 'nominal_50k',
  autoCycle = false,
  phaseDurationSec = DEFAULT_PHASE_DURATION_SEC
): SreDirectorState {
  const meta = getSrePhaseMeta(initialPhase);
  const safeDuration = Number.isFinite(phaseDurationSec) && phaseDurationSec > 0.5
    ? phaseDurationSec
    : DEFAULT_PHASE_DURATION_SEC;
  return {
    phase: initialPhase,
    autoCycle,
    phaseElapsedSec: 0,
    phaseDurationSec: safeDuration,
    totalElapsedSec: 0,
    transitionAlpha: 1,
    shieldEnergy: meta.targetShieldEnergy,
    healProgress: initialPhase === 'slo_locked' ? 1 : 0,
    sweepProgress: 0,
    cycleCount: 0,
    lastPhaseChangedAtSec: 0,
  };
}

export function selectSrePhase(
  state: SreDirectorState,
  nextPhase: SreActivityPhaseId
): SreDirectorState {
  if (state.phase === nextPhase) {
    return {
      ...state,
      phaseElapsedSec: 0,
      transitionAlpha: 0,
      healProgress: nextPhase === 'auto_heal' ? 0 : nextPhase === 'slo_locked' ? 1 : state.healProgress,
      sweepProgress: nextPhase === 'slo_locked' ? 0 : state.sweepProgress,
      lastPhaseChangedAtSec: state.totalElapsedSec,
    };
  }
  return {
    ...state,
    phase: nextPhase,
    phaseElapsedSec: 0,
    transitionAlpha: 0,
    healProgress: nextPhase === 'auto_heal' ? 0 : nextPhase === 'slo_locked' ? 1 : 0,
    sweepProgress: 0,
    lastPhaseChangedAtSec: state.totalElapsedSec,
  };
}

export function toggleSreAutoCycle(state: SreDirectorState): SreDirectorState {
  return {
    ...state,
    autoCycle: !state.autoCycle,
  };
}

export function setSreAutoCycle(state: SreDirectorState, enabled: boolean): SreDirectorState {
  if (state.autoCycle === enabled) return state;
  return {
    ...state,
    autoCycle: enabled,
  };
}

export function clampDirectorDt(dtSec: number): number {
  if (!Number.isFinite(dtSec) || dtSec <= 0) return 0;
  return dtSec > MAX_DIRECTOR_DT_SEC ? MAX_DIRECTOR_DT_SEC : dtSec;
}

/**
 * In-place zero-allocation runtime stepper for the 60 FPS animation loop.
 * Returns the new phase id if Auto-Cycle triggered a phase transition, otherwise null.
 */
export function advanceSreDirectorInPlace(
  state: SreDirectorState,
  rawDtSec: number
): SreActivityPhaseId | null {
  const dt = clampDirectorDt(rawDtSec);
  if (dt <= 0) return null;

  state.totalElapsedSec += dt;
  state.phaseElapsedSec += dt;
  state.transitionAlpha = Math.min(1, state.transitionAlpha + dt * 2.4);

  let switchedTo: SreActivityPhaseId | null = null;
  if (state.autoCycle && state.phaseElapsedSec >= state.phaseDurationSec) {
    const nextPhase = getNextSrePhase(state.phase);
    if (nextPhase === 'nominal_50k') {
      state.cycleCount += 1;
    }
    state.phase = nextPhase;
    state.phaseElapsedSec = 0;
    state.transitionAlpha = 0;
    state.healProgress = nextPhase === 'slo_locked' ? 1 : 0;
    state.sweepProgress = 0;
    state.lastPhaseChangedAtSec = state.totalElapsedSec;
    switchedTo = nextPhase;
  }

  const meta = getSrePhaseMeta(state.phase);
  const lerpAlpha = 1 - Math.exp(-6.5 * dt);
  state.shieldEnergy += (meta.targetShieldEnergy - state.shieldEnergy) * lerpAlpha;

  if (state.phase === 'auto_heal') {
    state.healProgress = Math.min(1, state.healProgress + dt * 0.24);
  } else if (state.phase === 'slo_locked') {
    state.healProgress = 1;
    state.sweepProgress = (state.sweepProgress + dt * 0.42) % 1;
  } else {
    state.healProgress = Math.max(0, state.healProgress - dt * 0.6);
    state.sweepProgress = 0;
  }

  return switchedTo;
}

/** Pure immutable stepper for deterministic unit testing and React state snapshots. */
export function stepSreDirector(
  state: SreDirectorState,
  rawDtSec: number
): SreDirectorState {
  const copy: SreDirectorState = { ...state };
  advanceSreDirectorInPlace(copy, rawDtSec);
  return copy;
}

export interface PhaseChaosSyncPreset {
  readonly packetLoss: boolean;
  readonly redisFailover: boolean;
  readonly noisyNeighbor: boolean;
  readonly dbReplicaLag: boolean;
  readonly triggerVoucherStorm: boolean;
  readonly healCluster: boolean;
  readonly degradePrimaryLink: boolean;
}

export function getPhaseChaosSyncPreset(phase: SreActivityPhaseId): PhaseChaosSyncPreset {
  switch (phase) {
    case 'retry_storm':
      return {
        packetLoss: true,
        redisFailover: false,
        noisyNeighbor: true,
        dbReplicaLag: false,
        triggerVoucherStorm: true,
        healCluster: false,
        degradePrimaryLink: false,
      };
    case 'auto_heal':
      return {
        packetLoss: false,
        redisFailover: false,
        noisyNeighbor: false,
        dbReplicaLag: true,
        triggerVoucherStorm: false,
        healCluster: false,
        degradePrimaryLink: true,
      };
    case 'slo_locked':
      return {
        packetLoss: false,
        redisFailover: false,
        noisyNeighbor: false,
        dbReplicaLag: false,
        triggerVoucherStorm: false,
        healCluster: true,
        degradePrimaryLink: false,
      };
    case 'nominal_50k':
    default:
      return {
        packetLoss: false,
        redisFailover: false,
        noisyNeighbor: false,
        dbReplicaLag: false,
        triggerVoucherStorm: false,
        healCluster: true,
        degradePrimaryLink: false,
      };
  }
}
