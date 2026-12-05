using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using AegisPulse.Domain.RateLimiting;
using AegisPulse.Domain.Sre;
using AegisPulse.Domain.Vouchers;
using Microsoft.AspNetCore.Mvc.Testing;
using Xunit;

namespace AegisPulse.Api.Tests;

/// <summary>
/// Loads the exact shared canonical tests/golden_vectors.json verified by Frontend Vitest
/// and asserts bit-for-bit backend .NET 10 parity across:
/// - Wave 13 Pure Integer Bitwise Gil Tene HDR Histogram &amp; Two-Pass Atomic Merge
/// - Google SRE Integer-PPM Burn-Rate (1x / 2x / 6x / 14.4x) &amp; Error Budget Remaining %
/// - Monotonic Integer-ms MTTR with stale timestamp rejection
/// - 500-Way Con Cung Voucher Concurrency Race + SHA-256 Idempotency-Key Fingerprinting
/// - 5-Region Raft Quorum &amp; Split-Brain Read-Only Fence
/// - Token-Bucket vs Sliding-Window vs Fixed-Window Burst Rate Limiter
/// - Deterministic Circuit Breaker State Transitions
/// - Little's Law Queue Saturation (L = lambda * W)
/// </summary>
public sealed class GoldenVectorParityTests
{
    private sealed class ManualTimeProvider : TimeProvider
    {
        private readonly DateTimeOffset _start;
        private DateTimeOffset _now;

        public ManualTimeProvider(DateTimeOffset start)
        {
            _start = start;
            _now = start;
        }

        public override DateTimeOffset GetUtcNow() => _now;
        public void SetOffsetMs(long ms) => _now = _start.AddMilliseconds(ms);
    }

    private static readonly JsonDocument GoldenDoc = LoadGoldenVectors();

    private static JsonDocument LoadGoldenVectors()
    {
        var dir = new DirectoryInfo(AppContext.BaseDirectory);
        while (dir is not null)
        {
            var candidate = Path.Combine(dir.FullName, "tests", "golden_vectors.json");
            if (File.Exists(candidate))
            {
                return JsonDocument.Parse(File.ReadAllText(candidate));
            }
            dir = dir.Parent;
        }

        throw new FileNotFoundException("Could not locate shared tests/golden_vectors.json from test output directory.");
    }

    [Fact]
    public void GoldenVectorsSchema_MatchesWave11Wave13Contract()
    {
        var root = GoldenDoc.RootElement;
        Assert.Equal("wave11-wave13-aegispulse-v1", root.GetProperty("schemaVersion").GetString());
        Assert.Equal(2560, HdrLatencyHistogram.HdrSlotCount);
        Assert.Equal(60_000_000, HdrLatencyHistogram.HdrMaxLatencyUs);
    }

    [Fact]
    public void HdrBitwiseIndexVectors_MatchTypeScriptBitForBit()
    {
        var vectors = GoldenDoc.RootElement.GetProperty("hdrBitwiseIndexVectors");
        Assert.True(vectors.GetArrayLength() >= 8);

        foreach (var vec in vectors.EnumerateArray())
        {
            var inputUs = vec.GetProperty("inputUs").GetInt32();
            var expIdx = vec.GetProperty("expectedIndex").GetInt32();
            var expLo = vec.GetProperty("expectedLowestUs").GetInt32();
            var expHi = vec.GetProperty("expectedHighestUs").GetInt32();

            var idx = HdrLatencyHistogram.ValueToIndex(inputUs);
            Assert.Equal(expIdx, idx);
            Assert.Equal(expLo, HdrLatencyHistogram.IndexToLowestUs(idx));
            Assert.Equal(expHi, HdrLatencyHistogram.IndexToHighestUs(idx));
            Assert.InRange(inputUs, expLo, expHi);
        }
    }

    [Fact]
    public void HdrDistributionAndTwoPassMerge_MatchesGoldenPercentilesAndMean()
    {
        var section = GoldenDoc.RootElement.GetProperty("hdrDistributionAndMerge");
        var histA = new HdrLatencyHistogram();
        var histB = new HdrLatencyHistogram();

        foreach (var item in section.GetProperty("shardA").EnumerateArray())
        {
            Assert.True(histA.RecordUs(item.GetProperty("latencyUs").GetDouble(), item.GetProperty("count").GetInt32()));
        }

        foreach (var item in section.GetProperty("shardB").EnumerateArray())
        {
            Assert.True(histB.RecordUs(item.GetProperty("latencyUs").GetDouble(), item.GetProperty("count").GetInt32()));
        }

        Assert.True(histA.Merge(histB));
        var snap = histA.Snapshot();
        var exp = section.GetProperty("expectedMerged");

        Assert.Equal(exp.GetProperty("totalCount").GetUInt64(), snap.TotalCount);
        Assert.Equal(exp.GetProperty("minUs").GetInt32(), snap.MinUs);
        Assert.Equal(exp.GetProperty("maxUs").GetInt32(), snap.MaxUs);
        Assert.Equal(exp.GetProperty("p50Us").GetInt32(), snap.P50Us);
        Assert.Equal(exp.GetProperty("p95Us").GetInt32(), snap.P95Us);
        Assert.Equal(exp.GetProperty("p99Us").GetInt32(), snap.P99Us);
        Assert.Equal(exp.GetProperty("p999Us").GetInt32(), snap.P999Us);
        Assert.Equal(exp.GetProperty("meanUs").GetDouble(), snap.MeanUs, precision: 3);
    }

    [Fact]
    public void SloBurnRateVectors_ExactIntegerPpmMatchesAllAlertTiers()
    {
        var vectors = GoldenDoc.RootElement.GetProperty("sloBurnRateVectors");
        Assert.Equal(6, vectors.GetArrayLength());

        foreach (var vec in vectors.EnumerateArray())
        {
            var engine = new ChaosSloStressEngine(
                seed: 0x20261205u,
                slo: new SloPolicy(
                    SloTarget: vec.GetProperty("sloTarget").GetDouble(),
                    LatencyBudgetUs: 50_000,
                    WindowHours: vec.GetProperty("windowHours").GetDouble()
                )
            );

            var total = vec.GetProperty("totalRequests").GetInt32();
            var bad = vec.GetProperty("badRequests").GetInt32();
            var good = total - bad;

            for (var i = 0; i < good; i++) engine.RecordObservation(4_000, failed: false);
            for (var i = 0; i < bad; i++) engine.RecordObservation(120_000, failed: true);

            var snap = engine.GetSnapshot();
            Assert.Equal((ulong)total, snap.TotalRequests);
            Assert.Equal((ulong)bad, snap.BadRequests);
            Assert.Equal(vec.GetProperty("expectedBurnRate").GetDouble(), snap.BurnRate, precision: 6);
            Assert.Equal(vec.GetProperty("expectedBudgetRemainingPct").GetDouble(), snap.ErrorBudgetRemainingPct, precision: 6);
            Assert.Equal(vec.GetProperty("expectedAlertSeverity").GetString(), snap.AlertSeverity);

            if (vec.TryGetProperty("expectedTimeToExhaustionHours", out var tte))
            {
                Assert.NotNull(snap.TimeToExhaustionHours);
                Assert.Equal(tte.GetDouble(), snap.TimeToExhaustionHours.Value, precision: 4);
            }
        }
    }

    [Fact]
    public void MttrMonotonicVector_RejectsStaleRecoveryTimestampsAndComputesExactAverage()
    {
        var vec = GoldenDoc.RootElement.GetProperty("mttrMonotonicVector");
        var engine = new ChaosSloStressEngine();

        foreach (var inc in vec.GetProperty("incidents").EnumerateArray())
        {
            Assert.True(engine.MarkOutageStart(inc.GetProperty("startMs").GetInt64()));
            Assert.Equal(0L, engine.MarkOutageRecovered(inc.GetProperty("staleRecoverMs").GetInt64()));
            Assert.True(engine.GetSnapshot().OutageActive);
            var dur = engine.MarkOutageRecovered(inc.GetProperty("validRecoverMs").GetInt64());
            Assert.Equal(inc.GetProperty("expectedDurationMs").GetInt64(), dur);
            Assert.False(engine.GetSnapshot().OutageActive);
        }

        var snap = engine.GetSnapshot();
        Assert.Equal(vec.GetProperty("expectedResolvedIncidents").GetInt32(), snap.ResolvedIncidents);
        Assert.Equal(vec.GetProperty("expectedTotalDowntimeMs").GetInt64(), snap.TotalDowntimeMs);
        Assert.Equal(vec.GetProperty("expectedMttrMs").GetDouble(), snap.MttrMs, precision: 6);
    }

    [Fact]
    public void VoucherConcurrencyRace500Way_StrictlyOne200And499Conflicts_ZeroDoubleSpend()
    {
        var section = GoldenDoc.RootElement.GetProperty("voucherConcurrencyRace");
        var code = section.GetProperty("voucherCode").GetString()!;
        var faceValue = section.GetProperty("faceValueVnd").GetInt64();
        var contenders = section.GetProperty("concurrentRequests").GetInt32();
        var stock = section.GetProperty("initialStock").GetInt32();
        var exp = section.GetProperty("protectedExpected");

        var engine = new VoucherRedemptionEngine();
        engine.SeedVoucher(new SeedVoucherCommand(code, faceValue, stock, "Golden 500-Way Race"));

        var approved = 0;
        var conflicts = 0;
        Parallel.For(0, contenders, i =>
        {
            var res = engine.Redeem(new RedeemVoucherCommand(
                VoucherCode: code,
                CustomerId: $"golden-cust-{i:D3}",
                StoreCode: $"STORE-{(i % 700) + 1:D3}",
                IdempotencyKey: $"golden-500-{i:D3}"
            ));
            if (res.Outcome == VoucherRedemptionOutcome.Redeemed) Interlocked.Increment(ref approved);
            else if (res.Outcome == VoucherRedemptionOutcome.VoucherExhausted) Interlocked.Increment(ref conflicts);
        });

        var audit = engine.GetVoucherAudit(code);
        Assert.NotNull(audit);
        Assert.Equal(exp.GetProperty("approved200").GetInt32(), approved);
        Assert.Equal(exp.GetProperty("rejected409").GetInt32(), conflicts);
        Assert.Equal(exp.GetProperty("doubleSpends").GetInt32(), audit.DoubleSpendCount);
        Assert.Equal(exp.GetProperty("invariantIntact").GetBoolean(), audit.InvariantIntact);

        // Verify exact SHA-256 Idempotency-Key payload fingerprint parity with TypeScript
        foreach (var fp in section.GetProperty("idempotencyFingerprints").EnumerateArray())
        {
            var hash = RedisLuaGateSimulator.ComputePayloadFingerprint(
                fp.GetProperty("voucherCode").GetString()!,
                fp.GetProperty("customerId").GetString()!,
                fp.GetProperty("storeCode").GetString()!
            );
            Assert.Equal(fp.GetProperty("expectedSha256HexUpper").GetString(), hash);
        }
    }

    [Fact]
    public void RaftQuorumVectors_MatchFrontendQuorumAndSplitBrainFence()
    {
        var evaluator = new QuorumFailoverEvaluator();
        foreach (var vec in GoldenDoc.RootElement.GetProperty("raftQuorumVectors").EnumerateArray())
        {
            var states = new Dictionary<string, QuorumRegionHealthState>(StringComparer.OrdinalIgnoreCase);
            foreach (var prop in vec.GetProperty("regionStates").EnumerateObject())
            {
                states[prop.Name] = prop.Value.GetString() switch
                {
                    "HARD_CRASH" => QuorumRegionHealthState.HardCrash,
                    "PARTITIONED" => QuorumRegionHealthState.Partitioned,
                    _ => QuorumRegionHealthState.Online
                };
            }

            var res = evaluator.Evaluate(new QuorumEvaluationRequest(
                CurrentTerm: vec.GetProperty("currentTerm").GetInt64(),
                PreviousLeaderId: vec.GetProperty("previousLeaderId").GetString(),
                RegionStates: states
            ));

            Assert.Equal(vec.GetProperty("expectedHasQuorum").GetBoolean(), res.HasQuorum);
            Assert.Equal(vec.GetProperty("expectedWriteMode").GetString(), res.ClusterWriteMode);
            var expectedLeader = vec.GetProperty("expectedLeaderId").ValueKind == JsonValueKind.Null
                ? null
                : vec.GetProperty("expectedLeaderId").GetString();
            Assert.Equal(expectedLeader, res.ElectedLeaderRegionId);
            Assert.Equal(vec.GetProperty("expectedTerm").GetInt64(), res.RaftTerm);
            Assert.Equal(vec.GetProperty("expectedSplitBrainFence").GetBoolean(), res.SplitBrainFenceActive);
        }
    }

    [Fact]
    public void RateLimiterBurstVector_MatchesFrontendTotalsAndBounds()
    {
        var v = GoldenDoc.RootElement.GetProperty("rateLimiterBurstVector");
        var simulator = new RateLimiterSimulator();
        var res = simulator.Simulate(new RateLimitSimulationRequest(
            BurstIntensityRps: v.GetProperty("burstIntensityRps").GetInt32(),
            BucketCapacity: v.GetProperty("bucketCapacity").GetInt32(),
            RefillRatePerSecond: v.GetProperty("refillRatePerSecond").GetInt32(),
            Scenario: RateLimitTrafficScenario.BoundaryFlashSpike,
            ShardCount: v.GetProperty("shardCount").GetInt32()
        ));

        Assert.Equal(v.GetProperty("expectedClusterGatewayCapRps").GetInt32(), res.ClusterGatewayCapRps);
        Assert.Equal(v.GetProperty("expectedFixedWindowPeakRolling1s").GetInt32(), res.FixedWindow.PeakRolling1sAllowed);
        Assert.Equal(v.GetProperty("expectedFixedWindowPeakMultiplier").GetDouble(), res.FixedWindow.PeakMultiplierVsLimit, precision: 2);
        Assert.Equal(v.GetProperty("expectedFixedWindowClusterPeakRps").GetInt32(), res.ClusterPeakFixedWindowRps);
        Assert.True(res.SlidingWindowLog.PeakRolling1sAllowed <= v.GetProperty("expectedSlidingWindowMaxRolling1s").GetInt32());
        Assert.Equal(v.GetProperty("expectedSlidingWindowOvershoot").GetInt32(), res.SlidingWindowLog.TotalBoundaryOvershoot);
        Assert.Equal(v.GetProperty("expectedTokenBucketOvershoot").GetInt32(), res.TokenBucket.TotalBoundaryOvershoot);
        Assert.True(res.TokenBucket.MinTokensObserved >= v.GetProperty("expectedTokenBucketMinTokensFloor").GetDouble());
        Assert.All(res.TokenBucket.Slots, s => Assert.True(s.TokensRemainingAfter <= v.GetProperty("expectedTokenBucketMaxTokensCeiling").GetDouble()));
    }

    [Fact]
    public void CircuitBreakerTransitions_MatchFrontendStateMachineExactly()
    {
        var cbVec = GoldenDoc.RootElement.GetProperty("circuitBreakerTransitions");
        var clock = new ManualTimeProvider(new DateTimeOffset(2026, 12, 5, 0, 0, 0, TimeSpan.Zero));
        var cb = new CircuitBreakerStateMachine(
            failureThreshold: cbVec.GetProperty("failureThreshold").GetInt32(),
            openCooldown: TimeSpan.FromMilliseconds(cbVec.GetProperty("openCooldownMs").GetInt64()),
            timeProvider: clock
        );

        foreach (var step in cbVec.GetProperty("steps").EnumerateArray())
        {
            clock.SetOffsetMs(step.GetProperty("nowMs").GetInt64());
            var action = step.GetProperty("action").GetString();
            if (action == "FAIL") cb.RecordFailure();
            else if (action == "SUCCESS") cb.RecordSuccess();

            Assert.Equal(step.GetProperty("expectedState").GetString(), cb.CurrentState.ToString());
            Assert.Equal(step.GetProperty("expectedAllow").GetBoolean(), cb.AllowRequest());
        }
    }

    [Fact]
    public void LittlesLawQueueVectors_MatchFrontendExactQueueSaturationMath()
    {
        var vectors = GoldenDoc.RootElement.GetProperty("littlesLawQueueVectors");
        Assert.Equal(4, vectors.GetArrayLength());

        foreach (var vec in vectors.EnumerateArray())
        {
            var lambda = vec.GetProperty("arrivalRateRps").GetDouble();
            var mu = vec.GetProperty("serviceCapacityRps").GetDouble();
            var q = LittlesLawQueueEvaluator.Evaluate(lambda, mu);

            Assert.Equal(vec.GetProperty("expectedRho").GetDouble(), q.UtilizationRho, precision: 4);
            Assert.Equal(vec.GetProperty("expectedIsSaturated").GetBoolean(), q.IsSaturated);
            Assert.Equal(vec.GetProperty("expectedMeanResponseMs").GetDouble(), q.MeanResponseTimeMs, precision: 4);
            Assert.Equal(vec.GetProperty("expectedMeanQueueWaitMs").GetDouble(), q.MeanQueueWaitMs, precision: 4);
            Assert.Equal(vec.GetProperty("expectedAvgSystemL").GetDouble(), q.AvgSystemOccupancyL, precision: 4);
            Assert.Equal(vec.GetProperty("expectedAvgQueueLq").GetDouble(), q.AvgQueueLengthLq, precision: 4);
            Assert.Equal(vec.GetProperty("expectedRegime").GetString(), q.Regime);
            Assert.Equal((lambda * q.MeanResponseTimeMs) / 1000.0, q.AvgSystemOccupancyL, precision: 3);
        }
    }

    [Fact]
    public void HdrHistogram_DefensiveRejectionsAndSelfMergeSafety()
    {
        var hist = new HdrLatencyHistogram();
        Assert.False(hist.RecordUs(double.NaN));
        Assert.False(hist.RecordUs(double.PositiveInfinity));
        Assert.False(hist.RecordUs(-5.0));
        Assert.False(hist.RecordUs(1000.0, 0));
        Assert.Equal(0UL, hist.Snapshot().TotalCount);

        Assert.True(hist.RecordUs(8_000, 25));
        Assert.True(hist.Merge(hist)); // self-merge doubles count cleanly
        Assert.Equal(50UL, hist.Snapshot().TotalCount);
    }

    [Fact]
    public void ChaosSloStressEngine_DeterministicSplitMix32ReplayAndRecoveryMttr()
    {
        var fault = new ChaosFaultConfig(PacketLossRate: 0.12, NoisyNeighborIntensity: 0.65, ThermalThrottlePct: 0.25);
        var a = new ChaosSloStressEngine(0x20261205u, new SloPolicy(0.999, 50_000, 720), fault);
        var b = new ChaosSloStressEngine(0x20261205u, new SloPolicy(0.999, 50_000, 720), fault);

        var ra = a.SimulateBatch(500, 1000);
        var rb = b.SimulateBatch(500, 1000);
        Assert.Equal(ra, rb);
        Assert.Equal(a.GetSnapshot(), b.GetSnapshot());
        Assert.True(a.GetSnapshot().OutageActive);

        // Heal faults and verify automatic MTTR computation
        a.SetChaosFaults(new ChaosFaultConfig());
        a.SimulateBatch(500, 6500);
        var healed = a.GetSnapshot();
        Assert.False(healed.OutageActive);
        Assert.Equal(1, healed.ResolvedIncidents);
        Assert.Equal(5500.0, healed.MttrMs, precision: 3);
    }

    [Fact]
    public async Task SloChaosEvaluateEndpoint_ReturnsHdrHistogramBurnRateAndLittlesLawQueue()
    {
        using var factory = new WebApplicationFactory<Program>();
        using var client = factory.CreateClient();

        var resp = await client.PostAsJsonAsync("/api/v1/sre/slo-chaos-evaluate", new
        {
            seed = 0x20261205u,
            sampleCount = 400,
            simTimestampMs = 1500,
            packetLossRate = 0.12,
            noisyNeighborIntensity = 0.7,
            arrivalRateRps = 4000.0,
            serviceCapacityRps = 5000.0
        });

        Assert.Equal(HttpStatusCode.OK, resp.StatusCode);
        var payload = await resp.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(400, payload.GetProperty("simulated").GetInt32());
        Assert.True(payload.GetProperty("slo").GetProperty("burnRate").GetDouble() > 2.0);
        Assert.True(payload.GetProperty("slo").GetProperty("latency").GetProperty("p99Us").GetInt32() > 50_000);
        Assert.Equal(0.8, payload.GetProperty("queue").GetProperty("utilizationRho").GetDouble(), precision: 4);
        Assert.Equal(4.0, payload.GetProperty("queue").GetProperty("avgSystemOccupancyL").GetDouble(), precision: 4);
    }
}
