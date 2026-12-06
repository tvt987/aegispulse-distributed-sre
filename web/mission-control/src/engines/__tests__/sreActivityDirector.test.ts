import { describe, expect, it } from 'vitest';
import {
  advanceSreDirectorInPlace,
  clampDirectorDt,
  createInitialSreDirectorState,
  DEFAULT_PHASE_DURATION_SEC,
  getNextSrePhase,
  getPhaseChaosSyncPreset,
  getPreviousSrePhase,
  getSrePhaseMeta,
  MAX_DIRECTOR_DT_SEC,
  selectSrePhase,
  setSreAutoCycle,
  SRE_ACTIVITY_PHASES,
  SRE_PHASE_ORDER,
  stepSreDirector,
  toggleSreAutoCycle,
  type SreActivityPhaseId,
} from '../sreActivityDirector';

const EMOJI_OR_DINGBAT_RE = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;

describe('Wave 18 Living World SRE Activity Director', () => {
  it('defines all 4 ordered bilingual choreography phases with zero UI emojis', () => {
    expect(SRE_PHASE_ORDER).toEqual([
      'nominal_50k',
      'retry_storm',
      'auto_heal',
      'slo_locked',
    ]);
    expect(SRE_ACTIVITY_PHASES).toHaveLength(4);

    for (let i = 0; i < SRE_ACTIVITY_PHASES.length; i++) {
      const ph = SRE_ACTIVITY_PHASES[i];
      expect(ph.stepNumber).toBe(i + 1);
      expect(ph.labelEn.length).toBeGreaterThan(3);
      expect(ph.labelVi.length).toBeGreaterThan(3);
      expect(EMOJI_OR_DINGBAT_RE.test(ph.labelEn)).toBe(false);
      expect(EMOJI_OR_DINGBAT_RE.test(ph.labelVi)).toBe(false);
      expect(EMOJI_OR_DINGBAT_RE.test(ph.badgeEn)).toBe(false);
      expect(EMOJI_OR_DINGBAT_RE.test(ph.badgeVi)).toBe(false);
      expect(EMOJI_OR_DINGBAT_RE.test(ph.summaryEn)).toBe(false);
      expect(EMOJI_OR_DINGBAT_RE.test(ph.summaryVi)).toBe(false);
    }

    expect(getSrePhaseMeta('nominal_50k').commanderMood).toBe('monitoring');
    expect(getSrePhaseMeta('retry_storm').stormProbesActive).toBe(true);
    expect(getSrePhaseMeta('retry_storm').shieldMode).toBe('engaged');
    expect(getSrePhaseMeta('auto_heal').repairBotsActive).toBe(true);
    expect(getSrePhaseMeta('slo_locked').verificationSweepActive).toBe(true);
    expect(getSrePhaseMeta('slo_locked').commanderMood).toBe('approved');
  });

  it('initializes deterministically and clamps invalid durations', () => {
    const def = createInitialSreDirectorState();
    expect(def.phase).toBe('nominal_50k');
    expect(def.autoCycle).toBe(false);
    expect(def.phaseDurationSec).toBe(DEFAULT_PHASE_DURATION_SEC);
    expect(def.shieldEnergy).toBeCloseTo(getSrePhaseMeta('nominal_50k').targetShieldEnergy, 4);

    const invalid = createInitialSreDirectorState('slo_locked', true, -4);
    expect(invalid.phase).toBe('slo_locked');
    expect(invalid.autoCycle).toBe(true);
    expect(invalid.phaseDurationSec).toBe(DEFAULT_PHASE_DURATION_SEC);
    expect(invalid.healProgress).toBe(1);
  });

  it('clamps frame delta dt strictly to [0, 0.05s]', () => {
    expect(clampDirectorDt(0.016)).toBeCloseTo(0.016, 6);
    expect(clampDirectorDt(0.5)).toBe(MAX_DIRECTOR_DT_SEC);
    expect(clampDirectorDt(12)).toBe(0.05);
    expect(clampDirectorDt(-1)).toBe(0);
    expect(clampDirectorDt(Number.NaN)).toBe(0);
    expect(clampDirectorDt(Number.POSITIVE_INFINITY)).toBe(0);
  });

  it('wraps next and previous phase transitions cleanly across all 4 steps', () => {
    expect(getNextSrePhase('nominal_50k')).toBe('retry_storm');
    expect(getNextSrePhase('retry_storm')).toBe('auto_heal');
    expect(getNextSrePhase('auto_heal')).toBe('slo_locked');
    expect(getNextSrePhase('slo_locked')).toBe('nominal_50k');

    expect(getPreviousSrePhase('nominal_50k')).toBe('slo_locked');
    expect(getPreviousSrePhase('slo_locked')).toBe('auto_heal');
    expect(getPreviousSrePhase('auto_heal')).toBe('retry_storm');
    expect(getPreviousSrePhase('retry_storm')).toBe('nominal_50k');
  });

  it('switches phases manually without losing autoCycle setting and drives shield/heal/sweep physics', () => {
    let st = createInitialSreDirectorState('nominal_50k', false);
    st = selectSrePhase(st, 'retry_storm');
    expect(st.phase).toBe('retry_storm');
    expect(st.transitionAlpha).toBe(0);

    // Step 1.5s in 0.05s increments -> Circuit Breaker Shield locks near 1.0
    for (let i = 0; i < 30; i++) {
      st = stepSreDirector(st, 0.05);
    }
    expect(st.phase).toBe('retry_storm');
    expect(st.shieldEnergy).toBeGreaterThan(0.95);
    expect(st.transitionAlpha).toBe(1);

    // Switch to Auto-Heal Bot -> healProgress ramps smoothly toward 1.0
    st = selectSrePhase(st, 'auto_heal');
    expect(st.healProgress).toBe(0);
    for (let i = 0; i < 90; i++) {
      st = stepSreDirector(st, 0.05);
    }
    expect(st.healProgress).toBeGreaterThan(0.95);

    // Switch to 99.99% SLO -> verification radar sweep advances continuously in [0, 1)
    st = selectSrePhase(st, 'slo_locked');
    expect(st.healProgress).toBe(1);
    const afterSweep = stepSreDirector(st, 0.05);
    expect(afterSweep.sweepProgress).toBeGreaterThan(0);
    expect(afterSweep.sweepProgress).toBeLessThan(1);
  });

  it('cycles deterministically through all 4 phases when Auto-Cycle is enabled', () => {
    const st = createInitialSreDirectorState('nominal_50k', false, 1.0);
    const enabled = toggleSreAutoCycle(st);
    expect(enabled.autoCycle).toBe(true);
    expect(setSreAutoCycle(enabled, false).autoCycle).toBe(false);

    const visited: SreActivityPhaseId[] = [enabled.phase];
    const mutable = { ...enabled };

    // Simulate 4.2 seconds at 0.05s steps -> completes 1 full 4-phase choreography cycle
    for (let i = 0; i < 84; i++) {
      const switched = advanceSreDirectorInPlace(mutable, 0.05);
      if (switched) visited.push(switched);
    }

    expect(visited).toEqual([
      'nominal_50k',
      'retry_storm',
      'auto_heal',
      'slo_locked',
      'nominal_50k',
    ]);
    expect(mutable.cycleCount).toBe(1);
  });

  it('stays locked on active phase when Auto-Cycle is disabled', () => {
    const mutable = createInitialSreDirectorState('retry_storm', false, 1.0);
    for (let i = 0; i < 100; i++) {
      const switched = advanceSreDirectorInPlace(mutable, 0.05);
      expect(switched).toBeNull();
    }
    expect(mutable.phase).toBe('retry_storm');
    expect(mutable.cycleCount).toBe(0);
  });

  it('maps each choreography phase to coherent cluster chaos/heal sync presets', () => {
    const p1 = getPhaseChaosSyncPreset('nominal_50k');
    expect(p1.healCluster).toBe(true);
    expect(p1.triggerVoucherStorm).toBe(false);

    const p2 = getPhaseChaosSyncPreset('retry_storm');
    expect(p2.triggerVoucherStorm).toBe(true);
    expect(p2.packetLoss).toBe(true);
    expect(p2.noisyNeighbor).toBe(true);

    const p3 = getPhaseChaosSyncPreset('auto_heal');
    expect(p3.degradePrimaryLink).toBe(true);
    expect(p3.dbReplicaLag).toBe(true);

    const p4 = getPhaseChaosSyncPreset('slo_locked');
    expect(p4.healCluster).toBe(true);
    expect(p4.packetLoss).toBe(false);
    expect(p4.dbReplicaLag).toBe(false);
  });
});
