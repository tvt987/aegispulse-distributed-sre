import { describe, expect, it } from 'vitest';
import goldenRaw from '../../../../../tests/golden_vectors.json';
import {
  ChaosSloStressEngine,
  computeVoucherPayloadFingerprint,
  createUnifiedCpuFpsClock,
  DeterministicCircuitBreaker,
  evaluateLittlesLawQueue,
  HDR_MAX_LATENCY_US,
  HDR_SLOT_COUNT,
  hdrIndexToHighestUs,
  hdrIndexToLowestUs,
  HdrLatencyHistogram,
  hdrValueToIndex,
} from '../chaosSloStressEngine';
import { evaluateQuorumSnapshot, type QuorumNodeHealthState, type QuorumRegionId } from '../quorumFailoverEngine';
import { simulateRateLimitComparison } from '../rateLimiterEngine';
import { runVoucherRaceSimulation } from '../voucherConcurrencyEngine';

interface GoldenVectorsSchema {
  schemaVersion: string;
  hdrBitwiseIndexVectors: Array<{
    inputUs: number;
    expectedIndex: number;
    expectedLowestUs: number;
    expectedHighestUs: number;
  }>;
  hdrDistributionAndMerge: {
    shardA: Array<{ latencyUs: number; count: number }>;
    shardB: Array<{ latencyUs: number; count: number }>;
    expectedMerged: {
      totalCount: number;
      minUs: number;
      maxUs: number;
      p50Us: number;
      p95Us: number;
      p99Us: number;
      p999Us: number;
      meanUs: number;
    };
  };
  sloBurnRateVectors: Array<{
    name: string;
    sloTarget: number;
    windowHours: number;
    totalRequests: number;
    badRequests: number;
    expectedBurnRate: number;
    expectedBudgetRemainingPct: number;
    expectedTimeToExhaustionHours?: number;
    expectedAlertSeverity: string;
  }>;
  mttrMonotonicVector: {
    incidents: Array<{
      startMs: number;
      staleRecoverMs: number;
      validRecoverMs: number;
      expectedDurationMs: number;
    }>;
    expectedResolvedIncidents: number;
    expectedTotalDowntimeMs: number;
    expectedMttrMs: number;
  };
  voucherConcurrencyRace: {
    voucherCode: string;
    faceValueVnd: number;
    concurrentRequests: number;
    initialStock: number;
    protectedExpected: {
      approved200: number;
      rejected409: number;
      doubleSpends: number;
      sqlQueriesExecuted: number;
      invariantIntact: boolean;
    };
    naiveLeakBounds: {
      minDoubleSpends: number;
      maxDoubleSpends: number;
    };
    idempotencyFingerprints: Array<{
      voucherCode: string;
      customerId: string;
      storeCode: string;
      expectedSha256HexUpper: string;
    }>;
  };
  raftQuorumVectors: Array<{
    name: string;
    currentTerm: number;
    previousLeaderId: QuorumRegionId;
    regionStates: Record<QuorumRegionId, QuorumNodeHealthState>;
    expectedHasQuorum: boolean;
    expectedWriteMode: string;
    expectedLeaderId: QuorumRegionId | null;
    expectedTerm: number;
    expectedSplitBrainFence: boolean;
  }>;
  rateLimiterBurstVector: {
    burstIntensityRps: number;
    bucketCapacity: number;
    refillRatePerSecond: number;
    shardCount: number;
    scenario: 'boundary-flash-spike';
    expectedClusterGatewayCapRps: number;
    expectedFixedWindowPeakRolling1s: number;
    expectedFixedWindowPeakMultiplier: number;
    expectedFixedWindowClusterPeakRps: number;
    expectedSlidingWindowMaxRolling1s: number;
    expectedSlidingWindowOvershoot: number;
    expectedTokenBucketOvershoot: number;
    expectedTokenBucketMinTokensFloor: number;
    expectedTokenBucketMaxTokensCeiling: number;
  };
  circuitBreakerTransitions: {
    failureThreshold: number;
    openCooldownMs: number;
    steps: Array<{
      action: 'CHECK' | 'FAIL' | 'SUCCESS';
      nowMs: number;
      expectedState: 'Closed' | 'Open' | 'HalfOpen';
      expectedAllow: boolean;
    }>;
  };
  littlesLawQueueVectors: Array<{
    name: string;
    arrivalRateRps: number;
    serviceCapacityRps: number;
    expectedRho: number;
    expectedIsSaturated: boolean;
    expectedMeanResponseMs: number;
    expectedMeanQueueWaitMs: number;
    expectedAvgSystemL: number;
    expectedAvgQueueLq: number;
    expectedRegime: string;
  }>;
}

const GOLDEN: GoldenVectorsSchema = goldenRaw as GoldenVectorsSchema;

describe('Shared Golden Vectors Parity (FE Vitest <-> .NET 10 xUnit)', () => {
  it('loads canonical tests/golden_vectors.json with expected schemaVersion', () => {
    expect(GOLDEN.schemaVersion).toBe('wave11-wave13-aegispulse-v1');
    expect(HDR_SLOT_COUNT).toBe(2560);
    expect(HDR_MAX_LATENCY_US).toBe(60_000_000);
  });

  it.each(GOLDEN.hdrBitwiseIndexVectors)(
    'maps exact integer HDR latency $inputUs us -> slot $expectedIndex [$expectedLowestUs..$expectedHighestUs]',
    (vec) => {
      const idx = hdrValueToIndex(vec.inputUs);
      expect(idx).toBe(vec.expectedIndex);
      expect(hdrIndexToLowestUs(idx)).toBe(vec.expectedLowestUs);
      expect(hdrIndexToHighestUs(idx)).toBe(vec.expectedHighestUs);
      expect(vec.inputUs).toBeGreaterThanOrEqual(vec.expectedLowestUs);
      expect(vec.inputUs).toBeLessThanOrEqual(vec.expectedHighestUs);
      // Relative quantization error <= 0.78125% (1/128) for values >= 256
      if (vec.inputUs >= 256) {
        const relErr = (vec.expectedHighestUs - vec.expectedLowestUs) / vec.expectedLowestUs;
        expect(relErr).toBeLessThanOrEqual(1 / 128 + 1e-9);
      }
    }
  );

  it('computes exact HDR percentiles and associative two-pass merge matching golden distribution', () => {
    const histA = new HdrLatencyHistogram();
    const histB = new HdrLatencyHistogram();
    for (const s of GOLDEN.hdrDistributionAndMerge.shardA) {
      expect(histA.recordUs(s.latencyUs, s.count)).toBe(true);
    }
    for (const s of GOLDEN.hdrDistributionAndMerge.shardB) {
      expect(histB.recordUs(s.latencyUs, s.count)).toBe(true);
    }

    expect(histA.merge(histB)).toBe(true);
    const snap = histA.snapshot();
    const exp = GOLDEN.hdrDistributionAndMerge.expectedMerged;

    expect(Number(snap.totalCount)).toBe(exp.totalCount);
    expect(snap.minUs).toBe(exp.minUs);
    expect(snap.maxUs).toBe(exp.maxUs);
    expect(snap.p50Us).toBe(exp.p50Us);
    expect(snap.p95Us).toBe(exp.p95Us);
    expect(snap.p99Us).toBe(exp.p99Us);
    expect(snap.p999Us).toBe(exp.p999Us);
    expect(snap.meanUs).toBeCloseTo(exp.meanUs, 3);
  });

  it.each(GOLDEN.sloBurnRateVectors)(
    'computes exact integer-PPM Google SRE burn-rate for $name ($expectedAlertSeverity)',
    (vec) => {
      const engine = new ChaosSloStressEngine(0x20261205, {
        sloTarget: vec.sloTarget,
        latencyBudgetUs: 50_000,
        windowHours: vec.windowHours,
      });

      const good = vec.totalRequests - vec.badRequests;
      for (let i = 0; i < good; i++) {
        engine.recordObservation(4_000, false);
      }
      for (let i = 0; i < vec.badRequests; i++) {
        engine.recordObservation(120_000, true);
      }

      const snap = engine.getSnapshot();
      expect(Number(snap.totalRequests)).toBe(vec.totalRequests);
      expect(Number(snap.badRequests)).toBe(vec.badRequests);
      expect(snap.burnRate).toBeCloseTo(vec.expectedBurnRate, 6);
      expect(snap.errorBudgetRemainingPct).toBe(vec.expectedBudgetRemainingPct);
      expect(snap.alertSeverity).toBe(vec.expectedAlertSeverity);
      if (typeof vec.expectedTimeToExhaustionHours === 'number') {
        expect(snap.timeToExhaustionHours).toBeCloseTo(vec.expectedTimeToExhaustionHours, 4);
      }
    }
  );

  it('enforces monotonic integer-ms MTTR and rejects stale out-of-order recovery timestamps', () => {
    const engine = new ChaosSloStressEngine();
    for (const inc of GOLDEN.mttrMonotonicVector.incidents) {
      expect(engine.markOutageStart(inc.startMs)).toBe(true);
      // Stale recovery timestamp earlier than outage start MUST be rejected cleanly!
      expect(engine.markOutageRecovered(inc.staleRecoverMs)).toBe(0);
      expect(engine.getSnapshot().outageActive).toBe(true);
      expect(engine.markOutageRecovered(inc.validRecoverMs)).toBe(inc.expectedDurationMs);
      expect(engine.getSnapshot().outageActive).toBe(false);
    }
    const snap = engine.getSnapshot();
    expect(snap.resolvedIncidents).toBe(GOLDEN.mttrMonotonicVector.expectedResolvedIncidents);
    expect(snap.totalDowntimeMs).toBe(GOLDEN.mttrMonotonicVector.expectedTotalDowntimeMs);
    expect(snap.mttrMs).toBe(GOLDEN.mttrMonotonicVector.expectedMttrMs);
  });

  it('matches 500-way Con Cung voucher race invariant and naive leak bounds', () => {
    const cfg = GOLDEN.voucherConcurrencyRace;
    const protectedRes = runVoucherRaceSimulation({
      mode: 'concung-lua-rowversion',
      concurrentRequests: cfg.concurrentRequests,
      voucherStock: cfg.initialStock,
      voucherFaceValueVnd: cfg.faceValueVnd,
      voucherCode: cfg.voucherCode,
    });
    expect(protectedRes.totalApproved200Count).toBe(cfg.protectedExpected.approved200);
    expect(protectedRes.rejected409Count).toBe(cfg.protectedExpected.rejected409);
    expect(protectedRes.doubleSpentCount).toBe(cfg.protectedExpected.doubleSpends);
    expect(protectedRes.sqlQueriesExecuted).toBe(cfg.protectedExpected.sqlQueriesExecuted);
    expect(protectedRes.invariantIntact).toBe(cfg.protectedExpected.invariantIntact);

    const naiveRes = runVoucherRaceSimulation({
      mode: 'naive',
      concurrentRequests: cfg.concurrentRequests,
      voucherStock: cfg.initialStock,
      voucherFaceValueVnd: cfg.faceValueVnd,
      voucherCode: cfg.voucherCode,
    });
    expect(naiveRes.doubleSpentCount).toBeGreaterThanOrEqual(cfg.naiveLeakBounds.minDoubleSpends);
    expect(naiveRes.doubleSpentCount).toBeLessThanOrEqual(cfg.naiveLeakBounds.maxDoubleSpends);
  });

  it.each(GOLDEN.voucherConcurrencyRace.idempotencyFingerprints)(
    'matches exact .NET SHA-256 payload fingerprint for $customerId / $storeCode',
    (fp) => {
      const digest = computeVoucherPayloadFingerprint(fp.voucherCode, fp.customerId, fp.storeCode);
      expect(digest).toBe(fp.expectedSha256HexUpper);
    }
  );

  it.each(GOLDEN.raftQuorumVectors)(
    'matches 5-region Raft quorum vector $name ($expectedWriteMode)',
    (vec) => {
      const res = evaluateQuorumSnapshot(
        vec.regionStates,
        vec.currentTerm,
        vec.previousLeaderId
      );
      expect(res.hasQuorum).toBe(vec.expectedHasQuorum);
      expect(res.clusterWriteMode).toBe(vec.expectedWriteMode);
      expect(res.electedLeaderId).toBe(vec.expectedLeaderId);
      expect(res.raftTerm).toBe(vec.expectedTerm);
      expect(res.splitBrainFenceActive).toBe(vec.expectedSplitBrainFence);
    }
  );

  it('matches Token-Bucket & Sliding-Window burst rate-limiter golden vector', () => {
    const v = GOLDEN.rateLimiterBurstVector;
    const res = simulateRateLimitComparison({
      burstIntensityRps: v.burstIntensityRps,
      bucketCapacity: v.bucketCapacity,
      refillRatePerSec: v.refillRatePerSecond,
      shardCount: v.shardCount,
      scenario: v.scenario,
    });
    expect(res.clusterGatewayCapRps).toBe(v.expectedClusterGatewayCapRps);
    expect(res.algorithms['fixed-window'].peakRolling1sAllowed).toBe(v.expectedFixedWindowPeakRolling1s);
    expect(res.algorithms['fixed-window'].peakMultiplierVsLimit).toBe(v.expectedFixedWindowPeakMultiplier);
    expect(res.clusterPeakFixedWindowRps).toBe(v.expectedFixedWindowClusterPeakRps);
    expect(res.algorithms['sliding-window-log'].peakRolling1sAllowed).toBeLessThanOrEqual(
      v.expectedSlidingWindowMaxRolling1s
    );
    expect(res.algorithms['sliding-window-log'].totalBoundaryOvershoot).toBe(v.expectedSlidingWindowOvershoot);
    expect(res.algorithms['token-bucket'].totalBoundaryOvershoot).toBe(v.expectedTokenBucketOvershoot);
    expect(res.algorithms['token-bucket'].minTokensObserved).toBeGreaterThanOrEqual(
      v.expectedTokenBucketMinTokensFloor
    );
    for (const slot of res.algorithms['token-bucket'].slots) {
      expect(slot.tokensRemainingAfter).toBeLessThanOrEqual(v.expectedTokenBucketMaxTokensCeiling);
    }
  });

  it('matches deterministic Circuit Breaker state transition sequence', () => {
    const cbVec = GOLDEN.circuitBreakerTransitions;
    const cb = new DeterministicCircuitBreaker(cbVec.failureThreshold, cbVec.openCooldownMs);
    for (const step of cbVec.steps) {
      if (step.action === 'FAIL') cb.recordFailure(step.nowMs);
      else if (step.action === 'SUCCESS') cb.recordSuccess();
      expect(cb.getState(step.nowMs)).toBe(step.expectedState);
      expect(cb.allowRequest(step.nowMs)).toBe(step.expectedAllow);
    }
  });

  it.each(GOLDEN.littlesLawQueueVectors)(
    'matches exact Little Law queue saturation vector $name ($expectedRegime)',
    (vec) => {
      const q = evaluateLittlesLawQueue(vec.arrivalRateRps, vec.serviceCapacityRps);
      expect(q.utilizationRho).toBeCloseTo(vec.expectedRho, 4);
      expect(q.isSaturated).toBe(vec.expectedIsSaturated);
      expect(q.meanResponseTimeMs).toBeCloseTo(vec.expectedMeanResponseMs, 4);
      expect(q.meanQueueWaitMs).toBeCloseTo(vec.expectedMeanQueueWaitMs, 4);
      expect(q.avgSystemOccupancyL).toBeCloseTo(vec.expectedAvgSystemL, 4);
      expect(q.avgQueueLengthLq).toBeCloseTo(vec.expectedAvgQueueLq, 4);
      expect(q.regime).toBe(vec.expectedRegime);
      // Direct Little's Law identity check: L == lambda * (W_ms / 1000)
      expect(q.avgSystemOccupancyL).toBeCloseTo((vec.arrivalRateRps * q.meanResponseTimeMs) / 1000, 3);
    }
  );
});

describe('Wave 13 ChaosSloStressEngine Defensive Hardening & Heatmap', () => {
  it('rejects non-finite, negative, and invalid count samples cleanly', () => {
    const hist = new HdrLatencyHistogram();
    expect(hist.recordUs(Number.NaN)).toBe(false);
    expect(hist.recordUs(Number.POSITIVE_INFINITY)).toBe(false);
    expect(hist.recordUs(-1)).toBe(false);
    expect(hist.recordUs(1000, 0)).toBe(false);
    expect(hist.recordUs(1000, -5)).toBe(false);
    expect(hist.snapshot().totalCount).toBe(0n);
  });

  it('produces identical deterministic SplitMix32 chaos batches across separate instances', () => {
    const a = new ChaosSloStressEngine(0x20261205, { sloTarget: 0.999, latencyBudgetUs: 50_000, windowHours: 720 }, {
      packetLossRate: 0.12,
      noisyNeighborIntensity: 0.65,
      thermalThrottlePct: 0.25,
    });
    const b = new ChaosSloStressEngine(0x20261205, { sloTarget: 0.999, latencyBudgetUs: 50_000, windowHours: 720 }, {
      packetLossRate: 0.12,
      noisyNeighborIntensity: 0.65,
      thermalThrottlePct: 0.25,
    });
    const ra = a.simulateBatch(500, 1000);
    const rb = b.simulateBatch(500, 1000);
    expect(ra).toEqual(rb);
    expect(a.getSnapshot()).toEqual(b.getSnapshot());
    expect(a.getSnapshot().latency.p99Us).toBeGreaterThan(50_000);
    expect(a.getSnapshot().outageActive).toBe(true);
  });

  it('automatically recovers outage and computes positive MTTR when faults heal', () => {
    const engine = new ChaosSloStressEngine(4242, { sloTarget: 0.999, latencyBudgetUs: 50_000, windowHours: 720 });
    engine.setChaosFaults({ networkPartitionActive: true, partitionBlastPct: 0.45 });
    engine.simulateBatch(200, 2000);
    expect(engine.getSnapshot().outageActive).toBe(true);

    engine.setChaosFaults({ networkPartitionActive: false, partitionBlastPct: 0, packetLossRate: 0, noisyNeighborIntensity: 0 });
    engine.simulateBatch(200, 7500);
    const snap = engine.getSnapshot();
    expect(snap.outageActive).toBe(false);
    expect(snap.resolvedIncidents).toBe(1);
    expect(snap.mttrMs).toBe(5500);
  });

  it('builds 28 normalized logarithmic heatmap bins reflecting recorded samples', () => {
    const engine = new ChaosSloStressEngine(9001);
    engine.simulateBatch(400, 500);
    const bins = engine.getHeatmapBins(28);
    expect(bins).toHaveLength(28);
    expect(bins.some((b) => b.density === 1)).toBe(true);
    expect(bins.reduce((s, b) => s + b.count, 0)).toBe(400);
  });

  it('enforces Rule 3 & Rule 14 warmup-skipped unified CPU FPS consistency', () => {
    const clock = createUnifiedCpuFpsClock(true, 3);
    // Warmup spike frames (e.g., 280ms shader/init) are skipped cleanly!
    clock.recordWorkMs(280);
    clock.recordWorkMs(220);
    clock.recordWorkMs(190);
    const s1 = clock.recordWorkMs(2.2);
    expect(s1.fps).toBeLessThanOrEqual(60);
    expect(s1.cpuMs).toBeGreaterThan(0);
    expect(s1.cpuMs).toBeLessThan(6);
    expect(s1.fps).toBeLessThanOrEqual(Math.min(60, Math.ceil(1000 / Math.max(0.1, s1.cpuMs)) + 2));
    expect(s1.formatted).toContain('| SW');
  });
});
