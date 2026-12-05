/**
 * TVT Wave 13 — SRE Chaos & Exact HDR-Histogram SLO Engine (< 5 kB gz)
 *
 * Pure integer bitwise Gil Tene HDR logarithmic latency histogram (`0 .. 60,000,000 us`,
 * `<= 0.78125%` relative quantization error, 2,560 `BigUint64Array` buckets, ZERO `Math.log`
 * bucket drift, UINT64 overflow-safe atomic merge, exact BigInt ranks & PPM burn-rate math)
 * paired with a deterministic `SplitMix32` 4-vector SRE Chaos Injector, exact integer-ms MTTR,
 * Little's Law queue saturation (`L = lambda * W`), Deterministic Circuit Breaker, and
 * synchronous SHA-256 Idempotency-Key fingerprinting with 100% .NET 10 backend parity.
 */

export interface ChaosFaultConfig {
  baseLatencyUs: number;
  jitterUs: number;
  packetLossRate: number;
  maxRetries: number;
  retryTimeoutUs: number;
  networkPartitionActive: boolean;
  partitionBlastPct: number;
  thermalThrottlePct: number;
  noisyNeighborIntensity: number;
}

export interface SloPolicy {
  sloTarget: number;
  latencyBudgetUs: number;
  windowHours: number;
}

export type BurnAlertSeverity = 'OK' | 'TICKET_2X' | 'PAGE_6X' | 'CRITICAL_14.4X';

export interface HdrPercentileSnapshot {
  readonly totalCount: bigint;
  readonly minUs: number;
  readonly meanUs: number;
  readonly p50Us: number;
  readonly p95Us: number;
  readonly p99Us: number;
  readonly p999Us: number;
  readonly maxUs: number;
}

export interface SloBurnAndMttrSnapshot {
  readonly totalRequests: bigint;
  readonly badRequests: bigint;
  readonly failedRequests: bigint;
  readonly latencyBreaches: bigint;
  readonly sloTarget: number;
  readonly errorBudget: number;
  readonly observedErrorRate: number;
  readonly burnRate: number;
  readonly errorBudgetRemainingPct: number;
  readonly timeToExhaustionHours: number | null;
  readonly alertSeverity: BurnAlertSeverity;
  readonly outageActive: boolean;
  readonly activeOutageMs: number;
  readonly resolvedIncidents: number;
  readonly totalDowntimeMs: number;
  readonly mttrMs: number;
  readonly latency: HdrPercentileSnapshot;
}

export interface LittlesLawQueueSnapshot {
  readonly arrivalRateRps: number;
  readonly serviceCapacityRps: number;
  readonly utilizationRho: number;
  readonly isSaturated: boolean;
  readonly meanResponseTimeMs: number;
  readonly meanQueueWaitMs: number;
  readonly avgSystemOccupancyL: number;
  readonly avgQueueLengthLq: number;
  readonly regime: 'NOMINAL' | 'ELEVATED' | 'KNEE_WARNING' | 'SATURATED';
}

export type DeterministicCbState = 'Closed' | 'Open' | 'HalfOpen';

export interface HdrHeatmapBin {
  readonly index: number;
  readonly lowUs: number;
  readonly highUs: number;
  readonly count: number;
  readonly density: number; // 0..1 normalized
}

export const HDR_MAX_LATENCY_US = 60_000_000;
const SUB_BUCKET_HALF_BITS = 7;
const SUB_BUCKET_COUNT = 256;
const MAX_BUCKET_INDEX = 18;
export const HDR_SLOT_COUNT = (MAX_BUCKET_INDEX << SUB_BUCKET_HALF_BITS) + SUB_BUCKET_COUNT; // 2,560
const UINT64_MAX = 0xffff_ffff_ffff_ffffn;

function clampFinite(v: unknown, fallback: number, lo: number, hi: number): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return fallback;
  return v < lo ? lo : v > hi ? hi : v;
}

function clampSlotIdx(idx: number): number {
  if (typeof idx !== 'number' || !Number.isFinite(idx) || idx <= 0) return 0;
  const t = Math.trunc(idx);
  return t >= HDR_SLOT_COUNT ? HDR_SLOT_COUNT - 1 : t;
}

/** Pure integer bitwise value -> HDR bucket slot (0..2559), ZERO Math.log floating-point drift! */
export function hdrValueToIndex(usInt: number): number {
  const v = usInt < 0 ? 0 : usInt > HDR_MAX_LATENCY_US ? HDR_MAX_LATENCY_US : usInt | 0;
  if (v < SUB_BUCKET_COUNT) return v;
  const msb = 31 - Math.clz32(v);
  const bucket = msb - SUB_BUCKET_HALF_BITS;
  const sub = v >>> bucket;
  return (bucket << SUB_BUCKET_HALF_BITS) + sub;
}

/** Exact upper-equivalent integer microseconds in [0, HDR_MAX_LATENCY_US] for clamped slot `idx`. */
export function hdrIndexToHighestUs(idx: number): number {
  const i = clampSlotIdx(idx);
  if (i < SUB_BUCKET_COUNT) return i;
  const bucket = (i >>> SUB_BUCKET_HALF_BITS) - 1;
  const sub = (i & 127) + 128;
  return Math.min(HDR_MAX_LATENCY_US, ((sub + 1) << bucket) - 1);
}

/** Exact lower-equivalent integer microseconds in [0, HDR_MAX_LATENCY_US] for clamped slot `idx`. */
export function hdrIndexToLowestUs(idx: number): number {
  const i = clampSlotIdx(idx);
  if (i < SUB_BUCKET_COUNT) return i;
  const bucket = (i >>> SUB_BUCKET_HALF_BITS) - 1;
  const sub = (i & 127) + 128;
  return Math.min(HDR_MAX_LATENCY_US, sub << bucket);
}

export class HdrLatencyHistogram {
  private readonly counts = new BigUint64Array(HDR_SLOT_COUNT);
  private totalCount = 0n;
  private sumUs = 0n;
  private minUs = HDR_MAX_LATENCY_US;
  private maxUs = 0;

  /** Records `count` integer samples at `latencyUs`. Rejects NaN, +/-Infinity, < 0, count < 1, or uint64 overflow. */
  recordUs(latencyUs: number, count = 1): boolean {
    if (typeof latencyUs !== 'number' || !Number.isFinite(latencyUs) || latencyUs < 0) return false;
    if (typeof count !== 'number' || !Number.isFinite(count) || count < 1) return false;
    const c = Math.min(1_000_000_000, Math.trunc(count));
    const clamped = latencyUs > HDR_MAX_LATENCY_US ? HDR_MAX_LATENCY_US : Math.round(latencyUs);
    const idx = hdrValueToIndex(clamped);
    const cBig = BigInt(c);
    if (UINT64_MAX - this.counts[idx] < cBig) return false;
    this.counts[idx] += cBig;
    this.totalCount += cBig;
    this.sumUs += BigInt(clamped) * cBig;
    if (clamped < this.minUs) this.minUs = clamped;
    if (clamped > this.maxUs) this.maxUs = clamped;
    return true;
  }

  /** Two-pass atomic associative merge; returns false WITHOUT mutating if any bucket would wrap uint64. */
  merge(other: HdrLatencyHistogram): boolean {
    const otherTotal = other.totalCount;
    if (otherTotal === 0n) return true;
    for (let i = 0; i < HDR_SLOT_COUNT; i++) {
      const oc = other.counts[i];
      if (oc > 0n && UINT64_MAX - this.counts[i] < oc) return false;
    }
    const otherSum = other.sumUs;
    const otherMin = other.minUs;
    const otherMax = other.maxUs;
    for (let i = 0; i < HDR_SLOT_COUNT; i++) {
      const oc = other.counts[i];
      if (oc > 0n) this.counts[i] += oc;
    }
    if (this.totalCount === 0n || otherMin < this.minUs) this.minUs = otherMin;
    if (otherMax > this.maxUs) this.maxUs = otherMax;
    this.totalCount += otherTotal;
    this.sumUs += otherSum;
    return true;
  }

  reset(): void {
    this.counts.fill(0n);
    this.totalCount = 0n;
    this.sumUs = 0n;
    this.minUs = HDR_MAX_LATENCY_US;
    this.maxUs = 0;
  }

  percentileUs(pct: number): number {
    if (this.totalCount === 0n) return 0;
    const p = clampFinite(pct, 0, 0, 100);
    if (p <= 0) return this.minUs;
    if (p >= 100) return this.maxUs;
    const pctPpm = BigInt(Math.round(p * 10_000));
    let targetRank = (this.totalCount * pctPpm + 999_999n) / 1_000_000n;
    if (targetRank < 1n) targetRank = 1n;
    if (targetRank > this.totalCount) targetRank = this.totalCount;

    let acc = 0n;
    for (let i = 0; i < HDR_SLOT_COUNT; i++) {
      const c = this.counts[i];
      if (c === 0n) continue;
      acc += c;
      if (acc >= targetRank) {
        const hi = hdrIndexToHighestUs(i);
        return hi < this.minUs ? this.minUs : hi > this.maxUs ? this.maxUs : hi;
      }
    }
    return this.maxUs;
  }

  getMeanUs(): number {
    if (this.totalCount === 0n) return 0;
    return Number((this.sumUs * 1000n) / this.totalCount) / 1000;
  }

  /** Aggregates the 2,560 exact integer HDR slots into `binCount` log-spaced heatmap columns (1ms .. 1,000ms+). */
  getLogHeatmapBins(binCount = 28): HdrHeatmapBin[] {
    const startSlot = hdrValueToIndex(1_000); // 1ms
    const endSlot = hdrValueToIndex(1_500_000); // 1,500ms
    const span = Math.max(1, endSlot - startSlot);
    const rawCounts = new Array<number>(binCount).fill(0);
    let maxCount = 1;

    for (let s = 0; s < HDR_SLOT_COUNT; s++) {
      const c = this.counts[s];
      if (c === 0n) continue;
      const clampedSlot = s < startSlot ? startSlot : s >= endSlot ? endSlot - 1 : s;
      const b = Math.min(binCount - 1, Math.floor(((clampedSlot - startSlot) * binCount) / span));
      rawCounts[b] += Number(c > 1_000_000_000n ? 1_000_000_000n : c);
      if (rawCounts[b] > maxCount) maxCount = rawCounts[b];
    }

    const bins: HdrHeatmapBin[] = new Array(binCount);
    for (let b = 0; b < binCount; b++) {
      const s0 = startSlot + Math.floor((b * span) / binCount);
      const s1 = startSlot + Math.floor(((b + 1) * span) / binCount) - 1;
      bins[b] = {
        index: b,
        lowUs: hdrIndexToLowestUs(s0),
        highUs: hdrIndexToHighestUs(Math.max(s0, s1)),
        count: rawCounts[b],
        density: rawCounts[b] / maxCount,
      };
    }
    return bins;
  }

  snapshot(): HdrPercentileSnapshot {
    if (this.totalCount === 0n) {
      return { totalCount: 0n, minUs: 0, meanUs: 0, p50Us: 0, p95Us: 0, p99Us: 0, p999Us: 0, maxUs: 0 };
    }
    return {
      totalCount: this.totalCount,
      minUs: this.minUs,
      meanUs: this.getMeanUs(),
      p50Us: this.percentileUs(50),
      p95Us: this.percentileUs(95),
      p99Us: this.percentileUs(99),
      p999Us: this.percentileUs(99.9),
      maxUs: this.maxUs,
    };
  }
}

export const DEFAULT_CHAOS_CONFIG: Readonly<ChaosFaultConfig> = {
  baseLatencyUs: 8_000,
  jitterUs: 2_500,
  packetLossRate: 0,
  maxRetries: 2,
  retryTimeoutUs: 80_000,
  networkPartitionActive: false,
  partitionBlastPct: 0,
  thermalThrottlePct: 0,
  noisyNeighborIntensity: 0,
};

export const DEFAULT_SLO_POLICY: Readonly<SloPolicy> = {
  sloTarget: 0.999,
  latencyBudgetUs: 50_000,
  windowHours: 720,
};

export class ChaosSloStressEngine {
  private readonly hist = new HdrLatencyHistogram();
  private rngState: number;
  private fault: ChaosFaultConfig;
  private slo: SloPolicy;
  private sloTargetPpm = 999_000;

  private totalRequests = 0n;
  private badRequests = 0n;
  private failedRequests = 0n;
  private latencyBreaches = 0n;

  private outageActive = false;
  private outageStartMs = 0n;
  private lastTsMs = 0n;
  private resolvedIncidents = 0;
  private totalDowntimeMs = 0n;

  constructor(seed = 0x20261205, slo?: Partial<SloPolicy>, fault?: Partial<ChaosFaultConfig>) {
    this.rngState = (Number.isFinite(seed) ? Math.trunc(seed) : 0x20261205) >>> 0;
    this.slo = { ...DEFAULT_SLO_POLICY };
    this.fault = { ...DEFAULT_CHAOS_CONFIG };
    if (slo) this.setSloPolicy(slo);
    if (fault) this.setChaosFaults(fault);
  }

  private nextUnit(): number {
    this.rngState = (this.rngState + 0x9e3779b9) >>> 0;
    let z = Math.imul(this.rngState ^ (this.rngState >>> 16), 0x85ebca6b) >>> 0;
    z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35) >>> 0;
    return ((z ^ (z >>> 16)) >>> 0) / 4294967296;
  }

  getFaultConfig(): Readonly<ChaosFaultConfig> {
    return { ...this.fault };
  }

  getSloPolicy(): Readonly<SloPolicy> {
    return { ...this.slo };
  }

  getHeatmapBins(binCount = 28): HdrHeatmapBin[] {
    return this.hist.getLogHeatmapBins(binCount);
  }

  setSloPolicy(patch: Partial<SloPolicy>): void {
    const rawTarget = clampFinite(patch.sloTarget, this.slo.sloTarget, 0.5, 0.999999);
    this.sloTargetPpm = Math.max(500_000, Math.min(999_999, Math.round(rawTarget * 1_000_000)));
    this.slo = {
      sloTarget: this.sloTargetPpm / 1_000_000,
      latencyBudgetUs: Math.round(clampFinite(patch.latencyBudgetUs, this.slo.latencyBudgetUs, 100, HDR_MAX_LATENCY_US)),
      windowHours: clampFinite(patch.windowHours, this.slo.windowHours, 1, 8760),
    };
  }

  setChaosFaults(patch: Partial<ChaosFaultConfig>): void {
    this.fault = {
      baseLatencyUs: clampFinite(patch.baseLatencyUs, this.fault.baseLatencyUs, 100, 10_000_000),
      jitterUs: clampFinite(patch.jitterUs, this.fault.jitterUs, 0, 5_000_000),
      packetLossRate: clampFinite(patch.packetLossRate, this.fault.packetLossRate, 0, 1),
      maxRetries: Math.round(clampFinite(patch.maxRetries, this.fault.maxRetries, 0, 5)),
      retryTimeoutUs: clampFinite(patch.retryTimeoutUs, this.fault.retryTimeoutUs, 5_000, 5_000_000),
      networkPartitionActive:
        typeof patch.networkPartitionActive === 'boolean' ? patch.networkPartitionActive : this.fault.networkPartitionActive,
      partitionBlastPct: clampFinite(patch.partitionBlastPct, this.fault.partitionBlastPct, 0, 1),
      thermalThrottlePct: clampFinite(patch.thermalThrottlePct, this.fault.thermalThrottlePct, 0, 0.95),
      noisyNeighborIntensity: clampFinite(patch.noisyNeighborIntensity, this.fault.noisyNeighborIntensity, 0, 1),
    };
  }

  markOutageStart(tsMs: number): boolean {
    if (typeof tsMs !== 'number' || !Number.isFinite(tsMs) || tsMs < 0) return false;
    const t = BigInt(Math.round(Math.min(1e15, tsMs)));
    if (t < this.lastTsMs) return false;
    this.lastTsMs = t;
    if (!this.outageActive) {
      this.outageActive = true;
      this.outageStartMs = t;
      return true;
    }
    return false;
  }

  /** Rejects stale/non-finite/negative recovery timestamps (< outageStartMs) without corrupting MTTR! */
  markOutageRecovered(tsMs: number): number {
    if (!this.outageActive || typeof tsMs !== 'number' || !Number.isFinite(tsMs) || tsMs < 0) return 0;
    const t = BigInt(Math.round(Math.min(1e15, tsMs)));
    if (t < this.outageStartMs) return 0;
    if (t > this.lastTsMs) this.lastTsMs = t;
    const dur = t - this.outageStartMs;
    this.outageActive = false;
    this.resolvedIncidents++;
    this.totalDowntimeMs += dur;
    return Number(dur);
  }

  recordObservation(latencyUs: number, failed: boolean): boolean {
    if (!this.hist.recordUs(latencyUs, 1)) return false;
    this.totalRequests += 1n;
    const clampedLat = latencyUs > HDR_MAX_LATENCY_US ? HDR_MAX_LATENCY_US : Math.round(latencyUs);
    const breached = clampedLat > this.slo.latencyBudgetUs;
    if (failed) this.failedRequests += 1n;
    if (breached) this.latencyBreaches += 1n;
    if (failed || breached) this.badRequests += 1n;
    return true;
  }

  simulateBatch(count: number, simTimestampMs: number): { batchBadRate: number; simulated: number } {
    const n = Math.min(250_000, Math.max(0, Math.trunc(clampFinite(count, 0, 0, 250_000))));
    const validTs = typeof simTimestampMs === 'number' && Number.isFinite(simTimestampMs) && simTimestampMs >= 0;
    const tsBig = validTs ? BigInt(Math.round(Math.min(1e15, simTimestampMs))) : this.lastTsMs;
    const effectiveTs = tsBig >= this.lastTsMs ? tsBig : this.lastTsMs;
    this.lastTsMs = effectiveTs;
    if (n === 0) return { batchBadRate: 0, simulated: 0 };

    const f = this.fault;
    const thermalMult = 1 / (1 - f.thermalThrottlePct * 0.85);
    const rho = f.noisyNeighborIntensity * 0.94;
    const queueScaleUs = rho > 0 ? (f.baseLatencyUs * rho) / (1 - rho) : 0;

    let batchBad = 0;
    for (let i = 0; i < n; i++) {
      if (f.networkPartitionActive && this.nextUnit() < f.partitionBlastPct) {
        this.recordObservation(Math.min(HDR_MAX_LATENCY_US, f.retryTimeoutUs * 3), true);
        batchBad++;
        continue;
      }
      let retries = 0,
        retryPenaltyUs = 0,
        droppedOut = false;
      while (f.packetLossRate > 0 && this.nextUnit() < f.packetLossRate) {
        retryPenaltyUs += f.retryTimeoutUs * (1 << retries);
        if (retries >= f.maxRetries) {
          droppedOut = true;
          break;
        }
        retries++;
      }
      const jitter = (this.nextUnit() * 2 - 1) * f.jitterUs;
      const computeUs = Math.max(50, (f.baseLatencyUs + jitter) * thermalMult);
      const queueUs = queueScaleUs > 0 ? -Math.log(Math.max(1e-9, 1 - this.nextUnit())) * queueScaleUs : 0;
      const totalUs = Math.min(HDR_MAX_LATENCY_US, Math.round(computeUs + queueUs + retryPenaltyUs));
      this.recordObservation(totalUs, droppedOut);
      if (droppedOut || totalUs > this.slo.latencyBudgetUs) batchBad++;
    }

    // Exact BigInt cross-multiplied 2x error-budget outage trigger (ZERO float drift!)
    const budgetPpm = BigInt(1_000_000 - this.sloTargetPpm);
    if (BigInt(batchBad) * 1_000_000n > BigInt(n) * budgetPpm * 2n) {
      if (!this.outageActive) this.markOutageStart(Number(effectiveTs));
    } else if (this.outageActive && effectiveTs >= this.outageStartMs) {
      this.markOutageRecovered(Number(effectiveTs));
    }
    return { batchBadRate: batchBad / n, simulated: n };
  }

  getSnapshot(): SloBurnAndMttrSnapshot {
    const errorBudgetPpm = BigInt(1_000_000 - this.sloTargetPpm);
    const errorBudget = Number(errorBudgetPpm) / 1_000_000;
    let observedErrorRate = 0,
      burnRate = 0,
      errorBudgetRemainingPct = 100;
    let alertSeverity: BurnAlertSeverity = 'OK';

    if (this.totalRequests > 0n) {
      observedErrorRate = Number((this.badRequests * 1_000_000_000n) / this.totalRequests) / 1e9;
      const burnMicro = (this.badRequests * 1_000_000_000_000n) / (this.totalRequests * errorBudgetPpm);
      burnRate = Number(burnMicro) / 1_000_000;
      // Exact integer BigInt remaining % -> zero IEEE-754 drift!
      errorBudgetRemainingPct = burnMicro >= 1_000_000n ? 0 : Number(1_000_000n - burnMicro) / 10_000;
      // Exact integer cross-multiplied alert thresholds (14.4x, 6.0x, 2.0x)
      const lhs = this.badRequests * 10_000_000n;
      const rhsUnit = this.totalRequests * errorBudgetPpm;
      alertSeverity =
        lhs >= rhsUnit * 144n
          ? 'CRITICAL_14.4X'
          : lhs >= rhsUnit * 60n
            ? 'PAGE_6X'
            : lhs >= rhsUnit * 20n
              ? 'TICKET_2X'
              : 'OK';
    }

    const timeToExhaustionHours = burnRate <= 0 ? null : Math.max(0, this.slo.windowHours / burnRate);
    const activeOutageMs = this.outageActive ? Number(this.lastTsMs - this.outageStartMs) : 0;
    const mttrMs = this.resolvedIncidents === 0 ? 0 : Number(this.totalDowntimeMs) / this.resolvedIncidents;
    return {
      totalRequests: this.totalRequests,
      badRequests: this.badRequests,
      failedRequests: this.failedRequests,
      latencyBreaches: this.latencyBreaches,
      sloTarget: this.slo.sloTarget,
      errorBudget,
      observedErrorRate,
      burnRate,
      errorBudgetRemainingPct,
      timeToExhaustionHours,
      alertSeverity,
      outageActive: this.outageActive,
      activeOutageMs,
      resolvedIncidents: this.resolvedIncidents,
      totalDowntimeMs: Number(this.totalDowntimeMs),
      mttrMs,
      latency: this.hist.snapshot(),
    };
  }

  reset(): void {
    this.hist.reset();
    this.totalRequests = 0n;
    this.badRequests = 0n;
    this.failedRequests = 0n;
    this.latencyBreaches = 0n;
    this.outageActive = false;
    this.outageStartMs = 0n;
    this.lastTsMs = 0n;
    this.resolvedIncidents = 0;
    this.totalDowntimeMs = 0n;
  }
}

function round4(v: number): number {
  return Math.round(v * 10_000) / 10_000;
}

/**
 * Exact Little's Law & M/M/1 Queue Saturation Evaluator (`L = lambda * W`).
 * Bit-for-bit parity with .NET 10 `LittlesLawQueueEvaluator`.
 */
export function evaluateLittlesLawQueue(
  arrivalRateRps: number,
  serviceCapacityRps: number
): LittlesLawQueueSnapshot {
  const lambda = Math.max(0, Number.isFinite(arrivalRateRps) ? arrivalRateRps : 0);
  const mu = Math.max(1, Number.isFinite(serviceCapacityRps) ? serviceCapacityRps : 1);
  const rho = lambda / mu;

  if (rho >= 1.0) {
    const saturatedWaitMs = 10_000;
    const meanResponseMs = round4(saturatedWaitMs + 1000 / mu);
    const avgL = round4((lambda * meanResponseMs) / 1000);
    const avgLq = round4((lambda * saturatedWaitMs) / 1000);
    return {
      arrivalRateRps: lambda,
      serviceCapacityRps: mu,
      utilizationRho: round4(rho),
      isSaturated: true,
      meanResponseTimeMs: meanResponseMs,
      meanQueueWaitMs: saturatedWaitMs,
      avgSystemOccupancyL: avgL,
      avgQueueLengthLq: avgLq,
      regime: 'SATURATED',
    };
  }

  // Exact M/M/1 equations: W = 1/(mu - lambda), L = lambda * W = rho / (1 - rho)
  const wSec = 1 / (mu - lambda);
  const wqSec = rho / (mu - lambda);
  const lExact = lambda * wSec;
  const lqExact = lambda * wqSec;

  const regime: LittlesLawQueueSnapshot['regime'] =
    rho >= 0.88 ? 'KNEE_WARNING' : rho >= 0.7 ? 'ELEVATED' : 'NOMINAL';

  return {
    arrivalRateRps: lambda,
    serviceCapacityRps: mu,
    utilizationRho: round4(rho),
    isSaturated: false,
    meanResponseTimeMs: round4(wSec * 1000),
    meanQueueWaitMs: round4(wqSec * 1000),
    avgSystemOccupancyL: round4(lExact),
    avgQueueLengthLq: round4(lqExact),
    regime,
  };
}

/**
 * Deterministic Circuit Breaker State Machine (`Closed -> Open -> HalfOpen -> Closed`).
 * Exact parity with .NET 10 `CircuitBreakerStateMachine`.
 */
export class DeterministicCircuitBreaker {
  private readonly failureThreshold: number;
  private readonly openCooldownMs: number;
  private state: DeterministicCbState = 'Closed';
  private consecutiveFailures = 0;
  private openedAtMs: number | null = null;

  constructor(failureThreshold = 5, openCooldownMs = 15_000) {
    this.failureThreshold = Math.max(1, Math.trunc(failureThreshold));
    this.openCooldownMs = Math.max(1, Math.trunc(openCooldownMs));
  }

  private evaluateTransition(nowMs: number): void {
    if (this.state === 'Open' && this.openedAtMs !== null && nowMs - this.openedAtMs >= this.openCooldownMs) {
      this.state = 'HalfOpen';
    }
  }

  getState(nowMs: number): DeterministicCbState {
    this.evaluateTransition(nowMs);
    return this.state;
  }

  allowRequest(nowMs: number): boolean {
    this.evaluateTransition(nowMs);
    return this.state === 'Closed' || this.state === 'HalfOpen';
  }

  recordSuccess(): void {
    this.consecutiveFailures = 0;
    this.openedAtMs = null;
    this.state = 'Closed';
  }

  recordFailure(nowMs: number): void {
    this.evaluateTransition(nowMs);
    if (this.state === 'HalfOpen') {
      this.state = 'Open';
      this.openedAtMs = nowMs;
      return;
    }
    this.consecutiveFailures += 1;
    if (this.consecutiveFailures >= this.failureThreshold) {
      this.state = 'Open';
      this.openedAtMs = nowMs;
    }
  }

  reset(): void {
    this.state = 'Closed';
    this.consecutiveFailures = 0;
    this.openedAtMs = null;
  }
}

// Pure synchronous FIPS 180-4 SHA-256 (zero async/crypto-polyfill variance, exact .NET SHA256.HashData parity)
const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

export function sha256HexUpper(input: string): string {
  const bytes = new TextEncoder().encode(input);
  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const buf = new Uint8Array(paddedLen);
  buf.set(bytes);
  buf[bytes.length] = 0x80;
  const view = new DataView(buf.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Uint32Array(64);
  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i++) {
      const s0 = ((w[i - 15] >>> 7) | (w[i - 15] << 25)) ^ ((w[i - 15] >>> 18) | (w[i - 15] << 14)) ^ (w[i - 15] >>> 3);
      const s1 = ((w[i - 2] >>> 17) | (w[i - 2] << 15)) ^ ((w[i - 2] >>> 19) | (w[i - 2] << 13)) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
    for (let i = 0; i < 64; i++) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + temp1) >>> 0;
      d = c; c = b; b = a; a = (temp1 + temp2) >>> 0;
    }
    h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0; h5 = (h5 + f) >>> 0; h6 = (h6 + g) >>> 0; h7 = (h7 + h) >>> 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((n) => n.toString(16).toUpperCase().padStart(8, '0'))
    .join('');
}

/** Exact .NET `RedisLuaGateSimulator.ComputePayloadFingerprint` parity. */
export function computeVoucherPayloadFingerprint(
  voucherCode: string,
  customerId: string,
  storeCode: string
): string {
  const canonical = `${voucherCode.trim().toUpperCase()}|${customerId.trim()}|${storeCode.trim().toUpperCase()}`;
  return sha256HexUpper(canonical);
}

export interface UnifiedFpsSample {
  readonly fps: number;
  readonly cpuMs: number;
  readonly tierLabel: 'GPU' | 'SW';
  readonly formatted: string;
}

/**
 * Rule 3 + Rule 14 Warmup-Skipped Unified Single-Source CPU-Work Clock:
 * Measures real CPU draw work around canvas rendering, skips `skipFirstN = 3`
 * warmup frames, and guarantees strict intra-pill mathematical consistency:
 * `fps <= min(60, ceil(1000 / max(0.1, cpuMs)) + 2)` and `cpuMs >= 0.2`.
 */
export function createUnifiedCpuFpsClock(isSoftware: boolean, skipFirstN = 3) {
  let framesSeen = 0;
  let cpuMsEma = isSoftware ? 2.4 : 1.6;
  const tierLabel: 'GPU' | 'SW' = isSoftware ? 'SW' : 'GPU';

  return {
    recordWorkMs(rawWorkMs: number): UnifiedFpsSample {
      framesSeen += 1;
      const safeMs = Number.isFinite(rawWorkMs) && rawWorkMs > 0 ? Math.min(250, rawWorkMs) : 1.2;
      if (framesSeen > skipFirstN) {
        cpuMsEma = cpuMsEma * 0.82 + safeMs * 0.18;
      }
      const displayedMs = Math.max(0.2, Math.round(cpuMsEma * 10) / 10);
      const rawFps = Math.round(1000 / Math.max(16.666, displayedMs));
      const maxAllowedByRule14 = Math.min(60, Math.ceil(1000 / Math.max(0.1, displayedMs)));
      const fps = Math.max(1, Math.min(60, Math.min(rawFps, maxAllowedByRule14)));
      return {
        fps,
        cpuMs: displayedMs,
        tierLabel,
        formatted: `${fps} FPS · ${displayedMs.toFixed(1)}ms | ${tierLabel}`,
      };
    },
    reset(): void {
      framesSeen = 0;
      cpuMsEma = isSoftware ? 2.4 : 1.6;
    },
  };
}
