using System.Numerics;

namespace AegisPulse.Domain.Sre;

public sealed record ChaosFaultConfig(
    double BaseLatencyUs = 8_000,
    double JitterUs = 2_500,
    double PacketLossRate = 0,
    int MaxRetries = 2,
    double RetryTimeoutUs = 80_000,
    bool NetworkPartitionActive = false,
    double PartitionBlastPct = 0,
    double ThermalThrottlePct = 0,
    double NoisyNeighborIntensity = 0
);

public sealed record SloPolicy(
    double SloTarget = 0.999,
    int LatencyBudgetUs = 50_000,
    double WindowHours = 720
);

public sealed record HdrPercentileSnapshot(
    ulong TotalCount,
    int MinUs,
    double MeanUs,
    int P50Us,
    int P95Us,
    int P99Us,
    int P999Us,
    int MaxUs
);

public sealed record SloBurnAndMttrSnapshot(
    ulong TotalRequests,
    ulong BadRequests,
    ulong FailedRequests,
    ulong LatencyBreaches,
    double SloTarget,
    double ErrorBudget,
    double ObservedErrorRate,
    double BurnRate,
    double ErrorBudgetRemainingPct,
    double? TimeToExhaustionHours,
    string AlertSeverity,
    bool OutageActive,
    long ActiveOutageMs,
    int ResolvedIncidents,
    long TotalDowntimeMs,
    double MttrMs,
    HdrPercentileSnapshot Latency
);

public sealed record LittlesLawQueueSnapshot(
    double ArrivalRateRps,
    double ServiceCapacityRps,
    double UtilizationRho,
    bool IsSaturated,
    double MeanResponseTimeMs,
    double MeanQueueWaitMs,
    double AvgSystemOccupancyL,
    double AvgQueueLengthLq,
    string Regime
);

/// <summary>
/// Pure integer bitwise Gil Tene HDR logarithmic latency histogram (0 .. 60,000,000 us,
/// &lt;= 0.78125% relative quantization error, 2,560 ulong buckets, ZERO Math.Log drift,
/// uint64 overflow-safe atomic two-pass merge, exact UInt128 ranks).
/// Bit-for-bit parity with TypeScript Wave 13 ChaosSloStressEngine.
/// </summary>
public sealed class HdrLatencyHistogram
{
    public const int HdrMaxLatencyUs = 60_000_000;
    private const int SubBucketHalfBits = 7;
    private const int SubBucketCount = 256;
    private const int MaxBucketIndex = 18;
    public const int HdrSlotCount = (MaxBucketIndex << SubBucketHalfBits) + SubBucketCount; // 2,560

    private readonly ulong[] _counts = new ulong[HdrSlotCount];
    private ulong _totalCount;
    private UInt128 _sumUs;
    private int _minUs = HdrMaxLatencyUs;
    private int _maxUs;

    public static int ValueToIndex(int usInt)
    {
        var v = usInt < 0 ? 0 : usInt > HdrMaxLatencyUs ? HdrMaxLatencyUs : usInt;
        if (v < SubBucketCount) return v;
        var msb = 31 - BitOperations.LeadingZeroCount((uint)v);
        var bucket = msb - SubBucketHalfBits;
        var sub = v >> bucket;
        return (bucket << SubBucketHalfBits) + sub;
    }

    public static int IndexToHighestUs(int idx)
    {
        var i = idx <= 0 ? 0 : idx >= HdrSlotCount ? HdrSlotCount - 1 : idx;
        if (i < SubBucketCount) return i;
        var bucket = (i >> SubBucketHalfBits) - 1;
        var sub = (i & 127) + 128;
        return Math.Min(HdrMaxLatencyUs, ((sub + 1) << bucket) - 1);
    }

    public static int IndexToLowestUs(int idx)
    {
        var i = idx <= 0 ? 0 : idx >= HdrSlotCount ? HdrSlotCount - 1 : idx;
        if (i < SubBucketCount) return i;
        var bucket = (i >> SubBucketHalfBits) - 1;
        var sub = (i & 127) + 128;
        return Math.Min(HdrMaxLatencyUs, sub << bucket);
    }

    public bool RecordUs(double latencyUs, int count = 1)
    {
        if (!double.IsFinite(latencyUs) || latencyUs < 0) return false;
        if (count < 1) return false;

        var c = (ulong)Math.Min(1_000_000_000, count);
        var clamped = latencyUs > HdrMaxLatencyUs
            ? HdrMaxLatencyUs
            : (int)Math.Round(latencyUs, MidpointRounding.AwayFromZero);
        var idx = ValueToIndex(clamped);

        if (ulong.MaxValue - _counts[idx] < c) return false;
        _counts[idx] += c;
        _totalCount += c;
        _sumUs += (UInt128)(ulong)clamped * c;
        if (clamped < _minUs) _minUs = clamped;
        if (clamped > _maxUs) _maxUs = clamped;
        return true;
    }

    public bool Merge(HdrLatencyHistogram other)
    {
        var otherTotal = other._totalCount;
        if (otherTotal == 0) return true;

        // Pass 1: atomic uint64 overflow check
        for (var i = 0; i < HdrSlotCount; i++)
        {
            var oc = other._counts[i];
            if (oc > 0 && ulong.MaxValue - _counts[i] < oc) return false;
        }

        // Pass 2: commit
        var otherSum = other._sumUs;
        var otherMin = other._minUs;
        var otherMax = other._maxUs;
        for (var i = 0; i < HdrSlotCount; i++)
        {
            var oc = other._counts[i];
            if (oc > 0) _counts[i] += oc;
        }

        if (_totalCount == 0 || otherMin < _minUs) _minUs = otherMin;
        if (otherMax > _maxUs) _maxUs = otherMax;
        _totalCount += otherTotal;
        _sumUs += otherSum;
        return true;
    }

    public void Reset()
    {
        Array.Clear(_counts);
        _totalCount = 0;
        _sumUs = 0;
        _minUs = HdrMaxLatencyUs;
        _maxUs = 0;
    }

    public int PercentileUs(double pct)
    {
        if (_totalCount == 0) return 0;
        var p = double.IsFinite(pct) ? Math.Clamp(pct, 0.0, 100.0) : 0.0;
        if (p <= 0.0) return _minUs;
        if (p >= 100.0) return _maxUs;

        var pctPpm = (UInt128)(ulong)Math.Round(p * 10_000.0, MidpointRounding.AwayFromZero);
        var total = (UInt128)_totalCount;
        var targetRank = (total * pctPpm + 999_999) / 1_000_000;
        if (targetRank < 1) targetRank = 1;
        if (targetRank > total) targetRank = total;

        UInt128 acc = 0;
        for (var i = 0; i < HdrSlotCount; i++)
        {
            var c = _counts[i];
            if (c == 0) continue;
            acc += c;
            if (acc >= targetRank)
            {
                var hi = IndexToHighestUs(i);
                return hi < _minUs ? _minUs : hi > _maxUs ? _maxUs : hi;
            }
        }

        return _maxUs;
    }

    public double GetMeanUs()
    {
        if (_totalCount == 0) return 0.0;
        var milliMean = (_sumUs * 1000) / _totalCount;
        return (double)(ulong)milliMean / 1000.0;
    }

    public HdrPercentileSnapshot Snapshot()
    {
        if (_totalCount == 0)
        {
            return new HdrPercentileSnapshot(0, 0, 0, 0, 0, 0, 0, 0);
        }

        return new HdrPercentileSnapshot(
            TotalCount: _totalCount,
            MinUs: _minUs,
            MeanUs: GetMeanUs(),
            P50Us: PercentileUs(50),
            P95Us: PercentileUs(95),
            P99Us: PercentileUs(99),
            P999Us: PercentileUs(99.9),
            MaxUs: _maxUs
        );
    }
}

/// <summary>
/// Wave 13 SRE Chaos Injector &amp; Exact Integer-PPM Google SRE Burn-Rate + Monotonic MTTR Engine.
/// Bit-for-bit parity with TypeScript ChaosSloStressEngine.
/// </summary>
public sealed class ChaosSloStressEngine
{
    private readonly HdrLatencyHistogram _hist = new();
    private uint _rngState;
    private ChaosFaultConfig _fault;
    private SloPolicy _slo;
    private int _sloTargetPpm = 999_000;

    private ulong _totalRequests;
    private ulong _badRequests;
    private ulong _failedRequests;
    private ulong _latencyBreaches;

    private bool _outageActive;
    private long _outageStartMs;
    private long _lastTsMs;
    private int _resolvedIncidents;
    private long _totalDowntimeMs;

    public ChaosSloStressEngine(
        uint seed = 0x20261205u,
        SloPolicy? slo = null,
        ChaosFaultConfig? fault = null)
    {
        _rngState = seed;
        _slo = new SloPolicy();
        _fault = new ChaosFaultConfig();
        if (slo is not null) SetSloPolicy(slo);
        if (fault is not null) SetChaosFaults(fault);
    }

    private double NextUnit()
    {
        unchecked
        {
            _rngState += 0x9e3779b9u;
            uint z = (_rngState ^ (_rngState >> 16)) * 0x85ebca6bu;
            z = (z ^ (z >> 13)) * 0xc2b2ae35u;
            return (z ^ (z >> 16)) / 4294967296.0;
        }
    }

    public void SetSloPolicy(SloPolicy policy)
    {
        var rawTarget = double.IsFinite(policy.SloTarget) ? Math.Clamp(policy.SloTarget, 0.5, 0.999999) : _slo.SloTarget;
        _sloTargetPpm = Math.Clamp((int)Math.Round(rawTarget * 1_000_000.0, MidpointRounding.AwayFromZero), 500_000, 999_999);
        _slo = new SloPolicy(
            SloTarget: _sloTargetPpm / 1_000_000.0,
            LatencyBudgetUs: Math.Clamp(policy.LatencyBudgetUs, 100, HdrLatencyHistogram.HdrMaxLatencyUs),
            WindowHours: double.IsFinite(policy.WindowHours) ? Math.Clamp(policy.WindowHours, 1.0, 8760.0) : _slo.WindowHours
        );
    }

    public void SetChaosFaults(ChaosFaultConfig fault)
    {
        _fault = new ChaosFaultConfig(
            BaseLatencyUs: double.IsFinite(fault.BaseLatencyUs) ? Math.Clamp(fault.BaseLatencyUs, 100, 10_000_000) : _fault.BaseLatencyUs,
            JitterUs: double.IsFinite(fault.JitterUs) ? Math.Clamp(fault.JitterUs, 0, 5_000_000) : _fault.JitterUs,
            PacketLossRate: double.IsFinite(fault.PacketLossRate) ? Math.Clamp(fault.PacketLossRate, 0, 1) : _fault.PacketLossRate,
            MaxRetries: Math.Clamp(fault.MaxRetries, 0, 5),
            RetryTimeoutUs: double.IsFinite(fault.RetryTimeoutUs) ? Math.Clamp(fault.RetryTimeoutUs, 5_000, 5_000_000) : _fault.RetryTimeoutUs,
            NetworkPartitionActive: fault.NetworkPartitionActive,
            PartitionBlastPct: double.IsFinite(fault.PartitionBlastPct) ? Math.Clamp(fault.PartitionBlastPct, 0, 1) : _fault.PartitionBlastPct,
            ThermalThrottlePct: double.IsFinite(fault.ThermalThrottlePct) ? Math.Clamp(fault.ThermalThrottlePct, 0, 0.95) : _fault.ThermalThrottlePct,
            NoisyNeighborIntensity: double.IsFinite(fault.NoisyNeighborIntensity) ? Math.Clamp(fault.NoisyNeighborIntensity, 0, 1) : _fault.NoisyNeighborIntensity
        );
    }

    public bool MarkOutageStart(long tsMs)
    {
        if (tsMs < 0 || tsMs < _lastTsMs) return false;
        _lastTsMs = tsMs;
        if (!_outageActive)
        {
            _outageActive = true;
            _outageStartMs = tsMs;
            return true;
        }
        return false;
    }

    public long MarkOutageRecovered(long tsMs)
    {
        if (!_outageActive || tsMs < 0 || tsMs < _outageStartMs) return 0;
        if (tsMs > _lastTsMs) _lastTsMs = tsMs;
        var dur = tsMs - _outageStartMs;
        _outageActive = false;
        _resolvedIncidents++;
        _totalDowntimeMs += dur;
        return dur;
    }

    public bool RecordObservation(double latencyUs, bool failed)
    {
        if (!_hist.RecordUs(latencyUs, 1)) return false;
        _totalRequests++;
        var clampedLat = latencyUs > HdrLatencyHistogram.HdrMaxLatencyUs
            ? HdrLatencyHistogram.HdrMaxLatencyUs
            : (int)Math.Round(latencyUs, MidpointRounding.AwayFromZero);
        var breached = clampedLat > _slo.LatencyBudgetUs;
        if (failed) _failedRequests++;
        if (breached) _latencyBreaches++;
        if (failed || breached) _badRequests++;
        return true;
    }

    public (double BatchBadRate, int Simulated) SimulateBatch(int count, long simTimestampMs)
    {
        var n = Math.Clamp(count, 0, 250_000);
        var effectiveTs = simTimestampMs >= _lastTsMs ? simTimestampMs : _lastTsMs;
        _lastTsMs = effectiveTs;
        if (n == 0) return (0.0, 0);

        var f = _fault;
        var thermalMult = 1.0 / (1.0 - f.ThermalThrottlePct * 0.85);
        var rho = f.NoisyNeighborIntensity * 0.94;
        var queueScaleUs = rho > 0 ? (f.BaseLatencyUs * rho) / (1.0 - rho) : 0.0;

        var batchBad = 0;
        for (var i = 0; i < n; i++)
        {
            if (f.NetworkPartitionActive && NextUnit() < f.PartitionBlastPct)
            {
                RecordObservation(Math.Min(HdrLatencyHistogram.HdrMaxLatencyUs, f.RetryTimeoutUs * 3.0), true);
                batchBad++;
                continue;
            }

            var retries = 0;
            var retryPenaltyUs = 0.0;
            var droppedOut = false;
            while (f.PacketLossRate > 0 && NextUnit() < f.PacketLossRate)
            {
                retryPenaltyUs += f.RetryTimeoutUs * (1 << retries);
                if (retries >= f.MaxRetries)
                {
                    droppedOut = true;
                    break;
                }
                retries++;
            }

            var jitter = (NextUnit() * 2.0 - 1.0) * f.JitterUs;
            var computeUs = Math.Max(50.0, (f.BaseLatencyUs + jitter) * thermalMult);
            var queueUs = queueScaleUs > 0 ? -Math.Log(Math.Max(1e-9, 1.0 - NextUnit())) * queueScaleUs : 0.0;
            var totalUs = Math.Min(
                HdrLatencyHistogram.HdrMaxLatencyUs,
                Math.Round(computeUs + queueUs + retryPenaltyUs, MidpointRounding.AwayFromZero)
            );
            RecordObservation(totalUs, droppedOut);
            if (droppedOut || totalUs > _slo.LatencyBudgetUs) batchBad++;
        }

        var budgetPpm = (UInt128)(ulong)(1_000_000 - _sloTargetPpm);
        if ((UInt128)(ulong)batchBad * 1_000_000 > (UInt128)(ulong)n * budgetPpm * 2)
        {
            if (!_outageActive) MarkOutageStart(effectiveTs);
        }
        else if (_outageActive && effectiveTs >= _outageStartMs)
        {
            MarkOutageRecovered(effectiveTs);
        }

        return ((double)batchBad / n, n);
    }

    public SloBurnAndMttrSnapshot GetSnapshot()
    {
        var errorBudgetPpm = (UInt128)(ulong)(1_000_000 - _sloTargetPpm);
        var errorBudget = (double)(ulong)errorBudgetPpm / 1_000_000.0;
        var observedErrorRate = 0.0;
        var burnRate = 0.0;
        var errorBudgetRemainingPct = 100.0;
        var alertSeverity = "OK";

        if (_totalRequests > 0)
        {
            var bad = (UInt128)_badRequests;
            var total = (UInt128)_totalRequests;
            observedErrorRate = (double)(ulong)((bad * 1_000_000_000) / total) / 1e9;
            var burnMicro = (bad * 1_000_000_000_000) / (total * errorBudgetPpm);
            burnRate = (double)(ulong)burnMicro / 1_000_000.0;
            errorBudgetRemainingPct = burnMicro >= 1_000_000
                ? 0.0
                : (double)(ulong)(1_000_000 - burnMicro) / 10_000.0;

            var lhs = bad * 10_000_000;
            var rhsUnit = total * errorBudgetPpm;
            alertSeverity = lhs >= rhsUnit * 144
                ? "CRITICAL_14.4X"
                : lhs >= rhsUnit * 60
                    ? "PAGE_6X"
                    : lhs >= rhsUnit * 20
                        ? "TICKET_2X"
                        : "OK";
        }

        double? timeToExhaustionHours = burnRate <= 0.0 ? null : Math.Max(0.0, _slo.WindowHours / burnRate);
        var activeOutageMs = _outageActive ? _lastTsMs - _outageStartMs : 0L;
        var mttrMs = _resolvedIncidents == 0 ? 0.0 : (double)_totalDowntimeMs / _resolvedIncidents;

        return new SloBurnAndMttrSnapshot(
            TotalRequests: _totalRequests,
            BadRequests: _badRequests,
            FailedRequests: _failedRequests,
            LatencyBreaches: _latencyBreaches,
            SloTarget: _slo.SloTarget,
            ErrorBudget: errorBudget,
            ObservedErrorRate: observedErrorRate,
            BurnRate: burnRate,
            ErrorBudgetRemainingPct: errorBudgetRemainingPct,
            TimeToExhaustionHours: timeToExhaustionHours,
            AlertSeverity: alertSeverity,
            OutageActive: _outageActive,
            ActiveOutageMs: activeOutageMs,
            ResolvedIncidents: _resolvedIncidents,
            TotalDowntimeMs: _totalDowntimeMs,
            MttrMs: mttrMs,
            Latency: _hist.Snapshot()
        );
    }

    public void Reset()
    {
        _hist.Reset();
        _totalRequests = 0;
        _badRequests = 0;
        _failedRequests = 0;
        _latencyBreaches = 0;
        _outageActive = false;
        _outageStartMs = 0;
        _lastTsMs = 0;
        _resolvedIncidents = 0;
        _totalDowntimeMs = 0;
    }
}

/// <summary>
/// Exact Little's Law &amp; M/M/1 Queue Saturation Evaluator (L = lambda * W).
/// Bit-for-bit parity with TypeScript evaluateLittlesLawQueue.
/// </summary>
public static class LittlesLawQueueEvaluator
{
    private static double Round4(double v) => Math.Round(v * 10_000.0, MidpointRounding.AwayFromZero) / 10_000.0;

    public static LittlesLawQueueSnapshot Evaluate(double arrivalRateRps, double serviceCapacityRps)
    {
        var lambda = double.IsFinite(arrivalRateRps) ? Math.Max(0.0, arrivalRateRps) : 0.0;
        var mu = double.IsFinite(serviceCapacityRps) ? Math.Max(1.0, serviceCapacityRps) : 1.0;
        var rho = lambda / mu;

        if (rho >= 1.0)
        {
            const double saturatedWaitMs = 10_000.0;
            var meanResponseMs = Round4(saturatedWaitMs + 1000.0 / mu);
            var avgL = Round4((lambda * meanResponseMs) / 1000.0);
            var avgLq = Round4((lambda * saturatedWaitMs) / 1000.0);
            return new LittlesLawQueueSnapshot(
                ArrivalRateRps: lambda,
                ServiceCapacityRps: mu,
                UtilizationRho: Round4(rho),
                IsSaturated: true,
                MeanResponseTimeMs: meanResponseMs,
                MeanQueueWaitMs: saturatedWaitMs,
                AvgSystemOccupancyL: avgL,
                AvgQueueLengthLq: avgLq,
                Regime: "SATURATED"
            );
        }

        var wSec = 1.0 / (mu - lambda);
        var wqSec = rho / (mu - lambda);
        var lExact = lambda * wSec;
        var lqExact = lambda * wqSec;
        var regime = rho >= 0.88 ? "KNEE_WARNING" : rho >= 0.70 ? "ELEVATED" : "NOMINAL";

        return new LittlesLawQueueSnapshot(
            ArrivalRateRps: lambda,
            ServiceCapacityRps: mu,
            UtilizationRho: Round4(rho),
            IsSaturated: false,
            MeanResponseTimeMs: Round4(wSec * 1000.0),
            MeanQueueWaitMs: Round4(wqSec * 1000.0),
            AvgSystemOccupancyL: Round4(lExact),
            AvgQueueLengthLq: Round4(lqExact),
            Regime: regime
        );
    }
}
