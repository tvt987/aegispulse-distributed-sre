import { startTransition, useCallback, useDeferredValue, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Banknote,
  Bot,
  CheckCircle2,
  Cpu,
  Database,
  Download,
  ExternalLink,
  FileCode2,
  FileText,
  Flame,
  Layers,
  Play,
  Printer,
  QrCode,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import {
  EMPIRICAL_DOTNET_BENCHMARK,
  EMPIRICAL_PYTHON_RAG_EVAL,
  POLYGLOT_CODE_VAULT,
} from '../data/empiricalBenchmarks';
import {
  executeBurst,
  executeHybridRagSearch,
  executeSreDiagnosis,
} from '../engine/dualRuntimeAdapter';
import { STRESS_PRESETS } from '../engine/localKernel';
import { downloadMarkdownFile, generatePostMortemMarkdown } from '../engine/postMortemExporter';
import type {
  BurstSimulationResult,
  ChaosProfile,
  ConcurrencyMode,
  RagQueryResponse,
  SreDiagnosisResponse,
  StressPreset,
  ThemeMode,
} from '../engine/types';
import {
  createInitialClusterState,
  cutRegionFiber,
  restoreAllRegions,
  toggleDbConnectionExhaustion,
  toggleRedisCacheStampede,
  toggleTailLatency180Ms,
  transferLeaderManually,
  type ClusterTopologyState,
  type RegionId,
} from '../engines/chaosEngine';
import { computeVoucherPayloadFingerprint } from '../engines/chaosSloStressEngine';
import {
  simulateLoadStressProfile,
  type RuntimeProfilerMode,
} from '../engines/loadProfilerEngine';
import {
  createInitialRunbookState,
  downloadUtf8BomFile,
  executeAllRemainingSteps,
  executeNextRunbookStep,
  executeRunbookStep,
  exportRunbookPostMortemJson,
  exportRunbookPostMortemMarkdown,
  type RunbookState,
  type RunbookStepId,
} from '../engines/runbookEngine';
import type { LangMode } from '../i18n/translations';
import type { WorkbenchDrawerModule } from './DstChaosArenaCanvas';
import { EngineRaceArena } from './EngineRaceArena';
import { HybridRagPlayground } from './HybridRagPlayground';
import { IncidentRunbookExecutor } from './IncidentRunbookExecutor';
import { LivePacketTopologyCanvas } from './LivePacketTopologyCanvas';
import { LoadStressFlamegraph } from './LoadStressFlamegraph';
import { MultiRegionRaftDeck } from './MultiRegionRaftDeck';
import { QuorumFailoverLab } from './QuorumFailoverLab';
import { RateLimiterLab } from './RateLimiterLab';
import { SqlPlanAdvisorLab } from './SqlPlanAdvisorLab';
import { TraceWaterfallPanel } from './TraceWaterfallPanel';
import { VoucherRaceArena } from './VoucherRaceArena';

const DEFAULT_RAG_QUERY =
  'How to prevent flash-sale voucher double-spending and negative stock with Redis Lua and RowVersion?';

const ZERO_CHAOS: ChaosProfile = {
  injectedDbLatencyMs: 0,
  failureRatePercent: 0,
  forceCircuitOpen: false,
  cacheStampedeActive: false,
};

const K6_5000_RPS_SCRIPT = `import http from 'k6/http';
import { check } from 'k6';

// Con Cung 700-Store 5,000 RPS Flash-Sale Voucher Concurrency Stress Script
export const options = {
  scenarios: {
    flash_sale_5000_rps: {
      executor: 'constant-arrival-rate',
      rate: 5000,
      timeUnit: '1s',
      duration: '30s',
      preAllocatedVUs: 250,
      maxVUs: 800,
    },
  },
  thresholds: {
    http_req_duration: ['p(99)<45', 'p(95)<24'],
    checks: ['rate>0.999'],
  },
};

export default function () {
  const storeId = String((__VU % 700) + 1).padStart(3, '0');
  const idemKey = \`cc-flash-\${__VU}-\${__ITER}\`;
  const res = http.post(
    'http://127.0.0.1:5080/api/v1/vouchers/CONCUNG-VIP-500K/redeem',
    JSON.stringify({ customerId: \`cust-\${__VU}\`, storeCode: \`STORE-\${storeId}\` }),
    { headers: { 'Content-Type': 'application/json', 'Idempotency-Key': idemKey } }
  );
  check(res, {
    'valid atomic 200 or 409 response': (r) => r.status === 200 || r.status === 409,
    'sub-45ms p99 SLA': (r) => r.timings.duration < 45,
  });
}`;

interface Props {
  activeModule: WorkbenchDrawerModule;
  onSelectModule: (mod: WorkbenchDrawerModule) => void;
  lang: LangMode;
  theme: ThemeMode;
  dotnetLive: boolean;
  pythonLive: boolean;
  runtimeModeLabel: string;
  onOpenLicenseModal: () => void;
}

export function WorkbenchDeepSuite({
  activeModule,
  onSelectModule,
  lang,
  theme,
  dotnetLive,
  pythonLive,
  runtimeModeLabel,
  onOpenLicenseModal,
}: Props) {
  // Interactive SHA-256 Idempotency-Key Replay Inspector state (deferred for <16ms typing INP)
  const [idemCode, setIdemCode] = useState('CONCUNG-VIP-500K');
  const [idemCust, setIdemCust] = useState('cust-42');
  const [idemStore, setIdemStore] = useState('STORE-007');
  const [idemMutatedCust, setIdemMutatedCust] = useState('cust-99');

  const deferredIdemCode = useDeferredValue(idemCode);
  const deferredIdemCust = useDeferredValue(idemCust);
  const deferredIdemStore = useDeferredValue(idemStore);
  const deferredIdemMutatedCust = useDeferredValue(idemMutatedCust);

  const baseFingerprint = useMemo(
    () => computeVoucherPayloadFingerprint(deferredIdemCode, deferredIdemCust, deferredIdemStore),
    [deferredIdemCode, deferredIdemCust, deferredIdemStore]
  );
  const mutatedFingerprint = useMemo(
    () =>
      computeVoucherPayloadFingerprint(
        deferredIdemCode,
        deferredIdemMutatedCust,
        deferredIdemStore
      ),
    [deferredIdemCode, deferredIdemMutatedCust, deferredIdemStore]
  );
  const idempotencyMatch = baseFingerprint === mutatedFingerprint;

  // Raft & Load Stress Profiler + Runbook State (deferred slider/topology updates for <16ms INP)
  const [cluster, setCluster] = useState<ClusterTopologyState>(() => createInitialClusterState());
  const [stressRps, setStressRps] = useState<number>(85000);
  const [profilerRuntime, setProfilerRuntime] = useState<RuntimeProfilerMode>('dotnet10');
  const [runbook, setRunbook] = useState<RunbookState>(() => createInitialRunbookState());
  const deferredStressRps = useDeferredValue(stressRps);
  const deferredProfilerRuntime = useDeferredValue(profilerRuntime);
  const deferredCluster = useDeferredValue(cluster);
  const loadProfile = useMemo(
    () => simulateLoadStressProfile(deferredStressRps, deferredProfilerRuntime, deferredCluster),
    [deferredStressRps, deferredProfilerRuntime, deferredCluster]
  );

  // Packet Arena & Hybrid RAG state
  const [mode, setMode] = useState<ConcurrencyMode>('AegisLockFreeChannel');
  const [concurrentReqs, setConcurrentReqs] = useState<number>(4000);
  const [initialStock, setInitialStock] = useState<number>(500);
  const [dupRatio, setDupRatio] = useState<number>(0.2);
  const [chaos, setChaos] = useState<ChaosProfile>(ZERO_CHAOS);
  const [isSimulating, setIsSimulating] = useState<boolean>(false);
  const [simResult, setSimResult] = useState<BurstSimulationResult | null>(null);
  const [showdownResults, setShowdownResults] = useState<BurstSimulationResult[] | null>(null);
  const [diagnosis, setDiagnosis] = useState<SreDiagnosisResponse | null>(null);
  const [ragQuery, setRagQuery] = useState<string>(DEFAULT_RAG_QUERY);
  const [ragAlpha, setRagAlpha] = useState<number>(0.5);
  const [ragResult, setRagResult] = useState<RagQueryResponse | null>(null);
  const [selectedCodeId, setSelectedCodeId] = useState<string>(POLYGLOT_CODE_VAULT[0].id);

  // ROI sliders
  const [roiPeakRps, setRoiPeakRps] = useState<number>(5000);
  const [roiAovUsd, setRoiAovUsd] = useState<number>(48);
  const [roiCurrentP99Ms, setRoiCurrentP99Ms] = useState<number>(680);

  // Lazy-warm burst/RAG state only when user opens traces-rag or flame-arena
  useEffect(() => {
    if (activeModule !== 'traces-rag' && activeModule !== 'flame-arena') return;
    if (simResult && ragResult) return;
    let active = true;
    (async () => {
      const modes: ConcurrencyMode[] = ['NaiveUnprotected', 'OptimisticCas', 'AegisLockFreeChannel'];
      const runs: BurstSimulationResult[] = [];
      for (const m of modes) {
        runs.push(await executeBurst(m, 4000, 500, 0.2, ZERO_CHAOS, dotnetLive));
      }
      if (!active) return;
      setShowdownResults(runs);
      setSimResult(runs[2]);
      const [diag, rag] = await Promise.all([
        executeSreDiagnosis(runs[2].snapshot, runs[2].throughputRps, pythonLive),
        executeHybridRagSearch(DEFAULT_RAG_QUERY, pythonLive, 0.5),
      ]);
      if (!active) return;
      setDiagnosis(diag);
      setRagResult(rag);
    })();
    return () => {
      active = false;
    };
  }, [activeModule, simResult, ragResult, dotnetLive, pythonLive]);

  const handleRunBurst = useCallback(
    async (overrideMode?: ConcurrencyMode, overrideChaos?: ChaosProfile) => {
      const targetMode = overrideMode ?? mode;
      const targetChaos = overrideChaos ?? chaos;
      if (overrideMode) setMode(overrideMode);
      setIsSimulating(true);
      try {
        const res = await executeBurst(targetMode, concurrentReqs, initialStock, dupRatio, targetChaos, dotnetLive);
        setSimResult(res);
        const diag = await executeSreDiagnosis(res.snapshot, res.throughputRps, pythonLive);
        setDiagnosis(diag);
      } finally {
        setIsSimulating(false);
      }
    },
    [mode, concurrentReqs, initialStock, dupRatio, chaos, dotnetLive, pythonLive]
  );

  const handleShowdown = useCallback(async () => {
    setIsSimulating(true);
    try {
      const modes: ConcurrencyMode[] = ['NaiveUnprotected', 'OptimisticCas', 'AegisLockFreeChannel'];
      const runs: BurstSimulationResult[] = [];
      for (const m of modes) {
        runs.push(await executeBurst(m, concurrentReqs, initialStock, dupRatio, chaos, dotnetLive));
      }
      setShowdownResults(runs);
      setSimResult(runs[2]);
      setMode('AegisLockFreeChannel');
      const diag = await executeSreDiagnosis(runs[0].snapshot, runs[0].throughputRps, pythonLive);
      setDiagnosis(diag);
    } finally {
      setIsSimulating(false);
    }
  }, [concurrentReqs, initialStock, dupRatio, chaos, dotnetLive, pythonLive]);

  const handleApplyPreset = useCallback(
    async (preset: StressPreset) => {
      startTransition(() => {
        setConcurrentReqs(preset.concurrentRequests);
        setInitialStock(preset.initialStock);
        setDupRatio(preset.duplicateReplayRatio);
        setChaos(preset.chaos);
        setMode(preset.recommendedMode);
      });
      await handleRunBurst(preset.recommendedMode, preset.chaos);
    },
    [handleRunBurst]
  );

  const handleRagSearch = useCallback(
    async (customQuery?: string, overrideAlpha?: number) => {
      const q = customQuery ?? ragQuery;
      const a = overrideAlpha ?? ragAlpha;
      setRagQuery(q);
      if (overrideAlpha !== undefined) setRagAlpha(overrideAlpha);
      const res = await executeHybridRagSearch(q, pythonLive, a);
      setRagResult(res);
    },
    [ragQuery, ragAlpha, pythonLive]
  );

  const buildPostMortem = useCallback(
    () =>
      generatePostMortemMarkdown({
        simResult,
        showdownResults,
        diagnosis,
        ragResult,
        alpha: ragAlpha,
        runtimeModeLabel,
      }),
    [simResult, showdownResults, diagnosis, ragResult, ragAlpha, runtimeModeLabel]
  );

  const handleExportPostMortem = useCallback(() => {
    const md = buildPostMortem();
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    downloadMarkdownFile(`aegispulse-postmortem-${stamp}.md`, md);
  }, [buildPostMortem]);

  const handleDownloadK6 = useCallback(() => {
    downloadUtf8BomFile('k6-concung-5000rps-voucher.js', K6_5000_RPS_SCRIPT, 'text/javascript');
  }, []);

  const handleDownloadA4Proof = useCallback(() => {
    const proof = [
      '# AegisPulse Distributed SRE — Con Cung 700-Store / 5,000+ RPS Architecture Proof (A4)',
      '',
      '- **Author:** Truong Van Tinh (Solution Architect · .NET 10 / Redis Lua / SQL Server)',
      '- **Production Scale:** 700+ Retail Stores, 5,000+ RPS Flash-Sale Peak, 0.00% Double-Spend',
      '- **P99 Latency:** Reduced from 680ms (Legacy EF Core + UPDLOCK) to < 38ms (Redis Lua + Dapper ROWVERSION)',
      '- **Wave 13 SLO Engine:** Exact 2,560-bucket integer Gil Tene HDR Histogram + Google SRE PPM Burn-Rate (1x/2x/6x/14.4x) + Monotonic MTTR',
      '- **Linearizability Verification:** 5-Region Raft Quorum (3/5 healthy vs 2/5 READ_ONLY_FENCE) + SHA-256 Idempotency-Key Replay',
      '- **Golden Parity:** Shared `tests/golden_vectors.json` verified identically by Vitest FE & .NET 10 xUnit BE',
    ].join('\n');
    downloadUtf8BomFile('AegisPulse-ConCung-Architecture-Proof-A4.md', proof, 'text/markdown');
  }, []);

  const applyRunbookRemediation = useCallback((restore: boolean, clearDb: boolean) => {
    if (restore) setCluster((prev) => restoreAllRegions(prev));
    else if (clearDb) {
      setCluster((prev) => {
        let next = prev;
        if (next.faults.redisCacheStampede) next = toggleRedisCacheStampede(next);
        if (next.faults.dbConnectionExhaustion) next = toggleDbConnectionExhaustion(next);
        return next;
      });
    }
  }, []);

  const latencyDropFactor = Math.max(0, (roiCurrentP99Ms - 18) / 100);
  const conversionLiftPct = Number(Math.min(18.5, latencyDropFactor * 1.15).toFixed(1));
  const monthlyProtectedFlashRevenue = Math.round(roiPeakRps * 0.032 * roiAovUsd * 4);
  const annualEngineeringRoiUsd = Math.round(monthlyProtectedFlashRevenue * 12 + roiPeakRps * 2.8);

  const tabs: Array<{ id: WorkbenchDrawerModule; en: string; vi: string; icon: typeof Banknote }> = [
    { id: 'voucher', en: '1. Voucher 500x & SHA-256', vi: '1. Voucher 500x & SHA-256', icon: Banknote },
    { id: 'quorum', en: '2. 5-Region Raft Quorum', vi: '2. Quorum 5 Vùng', icon: ShieldCheck },
    { id: 'ratelimit-sql', en: '3. Rate Limiter & SQL 5M', vi: '3. Rate Limiter & SQL 5M', icon: Database },
    { id: 'traces-rag', en: '4. OTel Waterfall & RAG', vi: '4. Truy Vết OTel & RAG', icon: Activity },
    { id: 'flame-arena', en: '5. 250K Flame & Arena', vi: '5. Flame 250K & 60fps', icon: Flame },
    { id: 'k6-pdf', en: '6. K6 5K-RPS & A4 Proof', vi: '6. K6 5K & Báo Cáo A4', icon: FileText },
  ];

  return (
    <section
      id="workbench-deep-suite"
      data-testid="workbench-deep-suite"
      className="mt-4 space-y-4"
      aria-label="AegisPulse Deep SRE Workbench Modules"
    >
      {/* Persistent 6-Module Navigation Deck (Canvas above stays 100% mounted!) */}
      <div className="surface-panel rounded-2xl border p-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="SRE Workbench Modules">
            {tabs.map((tab) => {
              const Icon = tab.icon;
              const active = activeModule === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  data-testid={`workbench-tab-${tab.id}`}
                  onClick={() => onSelectModule(tab.id)}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 font-mono text-[11px] font-bold transition ${
                    active
                      ? 'border-emerald-500/65 bg-emerald-500/16 text-emerald-800 dark:text-emerald-200'
                      : 'surface-chip text-body hover:border-teal-500/50 hover:text-heading'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0 text-teal-500" />
                  <span>{lang === 'vi' ? tab.vi : tab.en}</span>
                </button>
              );
            })}
          </div>

          <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-dim">
            {lang === 'vi' ? 'Sân Khấu War-Room Luôn Hoạt Động Phía Trên' : 'Hero War-Room Canvas Stays Mounted Above'}
          </span>
        </div>
      </div>

      {/* MODULE 1: 500-Way Voucher Race + SHA-256 Idempotency-Key Replay Inspector */}
      {activeModule === 'voucher' && (
        <div className="space-y-4">
          <div className="surface-panel rounded-2xl border p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="flex items-center gap-2 text-sm font-extrabold text-heading">
                <ShieldCheck className="h-4 w-4 text-emerald-500" />
                {lang === 'vi'
                  ? 'Trình Kiểm Tra SHA-256 Idempotency-Key Replay (200 Cached vs 409 Mutated)'
                  : 'SHA-256 Idempotency-Key Replay Inspector (200 Cached vs 409 Mutated Payload)'}
              </h3>
              <span
                className={`rounded-md border px-2 py-0.5 font-mono text-[10.5px] font-extrabold ${
                  idempotencyMatch
                    ? 'border-emerald-500/55 bg-emerald-500/16 text-emerald-700 dark:text-emerald-300'
                    : 'border-amber-500/60 bg-amber-500/16 text-amber-800 dark:text-amber-300'
                }`}
              >
                {idempotencyMatch ? '200 OK · CACHED REPLAY' : '409 CONFLICT · PAYLOAD MUTATED'}
              </span>
            </div>

            <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-4">
              <label className="surface-inset block rounded-xl border px-3 py-2 font-mono text-[11px]">
                <span className="text-[9.5px] font-bold uppercase text-faint">Voucher Code</span>
                <input
                  type="text"
                  value={idemCode}
                  onChange={(e) => setIdemCode(e.target.value)}
                  className="mt-0.5 w-full bg-transparent font-bold text-heading outline-none"
                />
              </label>
              <label className="surface-inset block rounded-xl border px-3 py-2 font-mono text-[11px]">
                <span className="text-[9.5px] font-bold uppercase text-faint">Original Customer</span>
                <input
                  type="text"
                  value={idemCust}
                  onChange={(e) => setIdemCust(e.target.value)}
                  className="mt-0.5 w-full bg-transparent font-bold text-heading outline-none"
                />
              </label>
              <label className="surface-inset block rounded-xl border px-3 py-2 font-mono text-[11px]">
                <span className="text-[9.5px] font-bold uppercase text-faint">Retry Customer</span>
                <input
                  type="text"
                  value={idemMutatedCust}
                  onChange={(e) => setIdemMutatedCust(e.target.value)}
                  className="mt-0.5 w-full bg-transparent font-bold text-amber-600 dark:text-amber-300 outline-none"
                />
              </label>
              <label className="surface-inset block rounded-xl border px-3 py-2 font-mono text-[11px]">
                <span className="text-[9.5px] font-bold uppercase text-faint">Store Code</span>
                <input
                  type="text"
                  value={idemStore}
                  onChange={(e) => setIdemStore(e.target.value)}
                  className="mt-0.5 w-full bg-transparent font-bold text-heading outline-none"
                />
              </label>
            </div>

            <div className="mt-3 grid grid-cols-1 gap-2 font-mono text-[10.5px] lg:grid-cols-2">
              <div className="surface-code rounded-xl border p-2.5">
                <div className="text-[9.5px] font-bold text-emerald-400">COMMITTED SHA-256 FINGERPRINT</div>
                <div className="mt-0.5 break-all text-slate-200">{baseFingerprint}</div>
              </div>
              <div className="surface-code rounded-xl border p-2.5">
                <div className={`text-[9.5px] font-bold ${idempotencyMatch ? 'text-emerald-400' : 'text-amber-400'}`}>
                  INCOMING RETRY SHA-256 FINGERPRINT
                </div>
                <div className="mt-0.5 break-all text-slate-200">{mutatedFingerprint}</div>
              </div>
            </div>
          </div>

          <VoucherRaceArena lang={lang} onOpenRateLimiter={() => onSelectModule('ratelimit-sql')} />
        </div>
      )}

      {/* MODULE 2: 5-Region Raft Quorum & Split-Brain Failover Lab */}
      {activeModule === 'quorum' && (
        <div className="space-y-5">
          <QuorumFailoverLab lang={lang} theme={theme} />
          <MultiRegionRaftDeck
            cluster={cluster}
            lang={lang}
            theme={theme}
            onCutRegionFiber={(r: RegionId) => setCluster((p) => cutRegionFiber(p, r))}
            onToggleTailLatency={() => setCluster((p) => toggleTailLatency180Ms(p))}
            onToggleRedisStampede={() => setCluster((p) => toggleRedisCacheStampede(p))}
            onToggleDbExhaustion={() => setCluster((p) => toggleDbConnectionExhaustion(p))}
            onRestoreAll={() => setCluster((p) => restoreAllRegions(p))}
            onTransferLeader={(r: RegionId) => setCluster((p) => transferLeaderManually(p, r))}
          />
        </div>
      )}

      {/* MODULE 3: Distributed Token-Bucket Rate Limiter & SQL Server 5M-Row Plan Advisor */}
      {activeModule === 'ratelimit-sql' && (
        <div className="space-y-5">
          <RateLimiterLab lang={lang} theme={theme} />
          <SqlPlanAdvisorLab lang={lang} theme={theme} />
        </div>
      )}

      {/* MODULE 4: OpenTelemetry Trace Waterfall, Hybrid-RAG & SRE Incident Runbook */}
      {activeModule === 'traces-rag' && (
        <div className="space-y-5">
          <TraceWaterfallPanel traces={simResult?.sampledTraces ?? []} />
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            <div className="surface-panel rounded-2xl border p-4 lg:col-span-6">
              <div className="flex items-center justify-between gap-2">
                <h3 className="flex items-center gap-2 text-sm font-bold text-heading">
                  <Bot className="h-4 w-4 text-teal-500" />
                  Autonomous ReAct SRE Incident Diagnosis
                </h3>
                <span className="font-mono text-[11px] text-dim">
                  {diagnosis?.total_agent_latency_ms ?? 0} ms
                </span>
              </div>
              {diagnosis && (
                <div className="mt-3 space-y-3">
                  <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3 text-xs text-body">
                    {diagnosis.executive_summary}
                  </div>
                  {diagnosis.recommended_code_patch && (
                    <pre className="surface-code overflow-x-auto rounded-xl border p-3 font-mono text-[11px] text-teal-200">
                      {diagnosis.recommended_code_patch}
                    </pre>
                  )}
                </div>
              )}
            </div>
            <div className="lg:col-span-6">
              <HybridRagPlayground
                ragQuery={ragQuery}
                onRagQueryChange={setRagQuery}
                alpha={ragAlpha}
                onAlphaChange={setRagAlpha}
                ragResult={ragResult}
                onSearch={(q, a) => void handleRagSearch(q, a)}
                onExportPostMortem={handleExportPostMortem}
                onCopyPostMortem={async () => {
                  try {
                    await navigator.clipboard.writeText(buildPostMortem());
                    return true;
                  } catch {
                    return false;
                  }
                }}
              />
            </div>
          </div>
          <IncidentRunbookExecutor
            runbook={runbook}
            currentLiveP99Ms={loadProfile.p99Ms}
            lang={lang}
            onExecuteStep={(stepId: RunbookStepId) => {
              const res = executeRunbookStep(runbook, stepId, { cluster, loadProfile });
              setRunbook(res.nextState);
              applyRunbookRemediation(res.shouldRestoreCluster, res.shouldClearDbAndCacheFaults);
            }}
            onExecuteNext={() => {
              const res = executeNextRunbookStep(runbook, { cluster, loadProfile });
              setRunbook(res.nextState);
              applyRunbookRemediation(res.shouldRestoreCluster, res.shouldClearDbAndCacheFaults);
            }}
            onExecuteAll={() => {
              const res = executeAllRemainingSteps(runbook, { cluster, loadProfile });
              setRunbook(res.nextState);
              applyRunbookRemediation(res.shouldRestoreCluster, res.shouldClearDbAndCacheFaults);
            }}
            onReset={() => setRunbook(createInitialRunbookState())}
            onExportMarkdown={() =>
              downloadUtf8BomFile(
                'aegispulse-runbook-postmortem.md',
                exportRunbookPostMortemMarkdown(runbook, { cluster, loadProfile }),
                'text/markdown'
              )
            }
            onExportJson={() =>
              downloadUtf8BomFile(
                'aegispulse-runbook-postmortem.json',
                exportRunbookPostMortemJson(runbook, { cluster, loadProfile }),
                'application/json'
              )
            }
          />
        </div>
      )}

      {/* MODULE 5: 250K RPS Flamegraph & 3-Engine Comparative Packet Arena */}
      {activeModule === 'flame-arena' && (
        <div className="space-y-5">
          <LoadStressFlamegraph
            telemetry={loadProfile}
            targetRps={stressRps}
            runtime={profilerRuntime}
            lang={lang}
            theme={theme}
            onTargetRpsChange={setStressRps}
            onRuntimeChange={setProfilerRuntime}
          />
          {simResult && (
            <>
              <LivePacketTopologyCanvas
                mode={simResult.mode}
                snapshot={simResult.snapshot}
                throughputRps={simResult.throughputRps}
                isRunning={isSimulating}
                stageTelemetry={simResult.stageTelemetry}
                theme={theme}
              />
              <div className="surface-panel rounded-2xl border p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="flex items-center gap-2 text-xs font-extrabold text-heading">
                    <Cpu className="h-4 w-4 text-teal-500" />
                    Burst Presets &amp; 3-Engine Showdown
                  </span>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={isSimulating}
                      onClick={() => void handleRunBurst()}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-1.5 font-mono text-[11px] font-extrabold text-slate-950"
                    >
                      <Play className="h-3.5 w-3.5 fill-current" />
                      Run Burst
                    </button>
                    <button
                      type="button"
                      disabled={isSimulating}
                      onClick={() => void handleShowdown()}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/50 bg-amber-500/14 px-3 py-1.5 font-mono text-[11px] font-bold text-amber-800 dark:text-amber-200"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      Race All 3
                    </button>
                  </div>
                </div>
                <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
                  {STRESS_PRESETS.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => void handleApplyPreset(p)}
                      className="surface-inset rounded-xl border p-2.5 text-left transition hover:border-teal-500/55"
                    >
                      <div className="text-xs font-bold text-heading">{p.label}</div>
                      <div className="mt-0.5 text-[11px] text-dim">{p.subtitle}</div>
                    </button>
                  ))}
                </div>
              </div>
              <EngineRaceArena
                activeResult={simResult}
                showdownResults={showdownResults}
                isRacing={isSimulating}
                onLaunchRace={() => void handleShowdown()}
                onInspectEngineResult={(r) => setSimResult(r)}
              />
            </>
          )}
        </div>
      )}

      {/* MODULE 6: K6 5,000-RPS Load Script, A4 Con Cung Architecture Proof PDF, CI Benchmarks & ROI */}
      {activeModule === 'k6-pdf' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            <div className="surface-panel rounded-2xl border p-5 lg:col-span-7">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="flex items-center gap-2 text-sm font-extrabold text-heading">
                  <FileCode2 className="h-4 w-4 text-emerald-500" />
                  K6 5,000-RPS Con Cung Voucher Load Script
                </h3>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    data-testid="btn-download-k6"
                    onClick={handleDownloadK6}
                    className="surface-chip inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 font-mono text-[11px] font-bold text-body hover:border-emerald-500/55 hover:text-heading"
                  >
                    <Download className="h-3.5 w-3.5 text-emerald-500" />
                    Download K6 (.js)
                  </button>
                  <button
                    type="button"
                    data-testid="btn-download-a4-pdf"
                    onClick={handleDownloadA4Proof}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-emerald-500 to-teal-400 px-3 py-1.5 font-mono text-[11px] font-extrabold text-slate-950"
                  >
                    <Printer className="h-3.5 w-3.5" />
                    Export A4 Architecture Proof
                  </button>
                </div>
              </div>
              <pre className="surface-code mt-3 max-h-72 overflow-auto rounded-xl border p-3 font-mono text-[11px] leading-relaxed text-teal-100">
                {K6_5000_RPS_SCRIPT}
              </pre>
            </div>

            <div className="surface-panel rounded-2xl border p-5 lg:col-span-5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="flex items-center gap-2 text-sm font-extrabold text-heading">
                  <TrendingUp className="h-4 w-4 text-amber-500" />
                  Con Cung 700-Store ROI &amp; Dossier
                </h3>
                <span className="rounded bg-emerald-500/15 px-2 py-0.5 font-mono text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                  0.00% LEAK
                </span>
              </div>

              <div className="mt-3 space-y-2.5 font-mono text-[11px]">
                <div>
                  <div className="flex justify-between">
                    <span className="text-dim">Peak Checkout RPS</span>
                    <strong className="text-teal-600 dark:text-teal-300">{roiPeakRps.toLocaleString()} RPS</strong>
                  </div>
                  <input
                    type="range"
                    min={500}
                    max={25000}
                    step={500}
                    value={roiPeakRps}
                    onChange={(e) => setRoiPeakRps(Number(e.target.value))}
                    className="mt-1 w-full accent-emerald-500"
                  />
                </div>
                <div>
                  <div className="flex justify-between">
                    <span className="text-dim">Basket Value (USD)</span>
                    <strong className="text-emerald-600 dark:text-emerald-300">${roiAovUsd}</strong>
                  </div>
                  <input
                    type="range"
                    min={15}
                    max={250}
                    step={5}
                    value={roiAovUsd}
                    onChange={(e) => setRoiAovUsd(Number(e.target.value))}
                    className="mt-1 w-full accent-emerald-500"
                  />
                </div>
                <div>
                  <div className="flex justify-between">
                    <span className="text-dim">Legacy P99 → Optimized</span>
                    <strong className="text-amber-600 dark:text-amber-300">{roiCurrentP99Ms}ms → 18ms</strong>
                  </div>
                  <input
                    type="range"
                    min={80}
                    max={1500}
                    step={20}
                    value={roiCurrentP99Ms}
                    onChange={(e) => setRoiCurrentP99Ms(Number(e.target.value))}
                    className="mt-1 w-full accent-amber-500"
                  />
                </div>
              </div>

              <div className="mt-3 grid grid-cols-3 gap-2 font-mono">
                <div className="surface-inset rounded-xl border p-2.5">
                  <div className="text-[9.5px] text-dim">Conv. Lift</div>
                  <div className="text-sm font-extrabold text-emerald-500">+{conversionLiftPct}%</div>
                </div>
                <div className="surface-inset rounded-xl border p-2.5">
                  <div className="text-[9.5px] text-dim">Monthly Saved</div>
                  <div className="text-sm font-extrabold text-teal-500">${monthlyProtectedFlashRevenue.toLocaleString()}</div>
                </div>
                <div className="surface-inset rounded-xl border p-2.5">
                  <div className="text-[9.5px] text-dim">Annual ROI</div>
                  <div className="text-sm font-extrabold text-amber-500">${annualEngineeringRoiUsd.toLocaleString()}</div>
                </div>
              </div>

              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={onOpenLicenseModal}
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-400 px-3 py-2 font-mono text-[11px] font-extrabold text-slate-950"
                >
                  <QrCode className="h-3.5 w-3.5" />
                  Enterprise License
                </button>
                <a
                  href="https://github.com/tvt987/aegispulse-distributed-sre"
                  target="_blank"
                  rel="noreferrer"
                  className="surface-chip inline-flex items-center gap-1 rounded-xl border px-3 py-2 font-mono text-[11px] font-bold text-heading"
                >
                  GitHub <ExternalLink className="h-3 w-3" />
                </a>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            <div className="surface-panel min-w-0 rounded-2xl border p-5 lg:col-span-7">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="flex items-center gap-2 text-sm font-bold text-heading">
                  <Database className="h-4 w-4 text-teal-500" />
                  Empirical .NET 10 High-Concurrency Benchmark
                </h3>
                <span className="rounded bg-emerald-500/15 px-2 py-0.5 font-mono text-[10.5px] font-semibold text-emerald-700 dark:text-emerald-300">
                  {EMPIRICAL_DOTNET_BENCHMARK.testSuiteSummary}
                </span>
              </div>
              <div className="mt-3 overflow-x-auto">
                <table className="w-full min-w-[480px] text-left font-mono text-xs">
                  <thead>
                    <tr className="border-hairline border-b text-[10.5px] uppercase text-dim">
                      <th className="py-2 pr-3">Engine</th>
                      <th className="py-2 pr-3">Throughput</th>
                      <th className="py-2 pr-3">P99</th>
                      <th className="py-2 pr-3">Leaks</th>
                      <th className="py-2">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800/70">
                    {EMPIRICAL_DOTNET_BENCHMARK.runs.map((r) => (
                      <tr key={r.mode}>
                        <td className="py-2 pr-3 font-semibold text-heading">{r.label}</td>
                        <td className="py-2 pr-3 font-semibold text-teal-600 dark:text-teal-300">
                          {r.throughputRps.toLocaleString()} RPS
                        </td>
                        <td className="py-2 pr-3 text-body">{r.p99LatencyMs} ms</td>
                        <td className={`py-2 pr-3 font-bold ${r.overAllocatedUnits > 0 ? 'text-rose-500' : 'text-emerald-500'}`}>
                          {r.overAllocatedUnits}
                        </td>
                        <td className="py-2">
                          {r.invariantIntact ? (
                            <span className="inline-flex items-center gap-1 text-emerald-500">
                              <CheckCircle2 className="h-3.5 w-3.5" /> INTACT
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-rose-500">
                              <ShieldAlert className="h-3.5 w-3.5" /> BREACHED
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="surface-panel min-w-0 rounded-2xl border p-5 lg:col-span-5">
              <h3 className="flex items-center gap-2 text-sm font-bold text-heading">
                <Layers className="h-4 w-4 text-emerald-500" />
                Python 3.12 Hybrid RAG Eval
              </h3>
              <div className="mt-3 grid grid-cols-2 gap-2.5 font-mono">
                {[
                  { k: 'Recall@1', v: `${(EMPIRICAL_PYTHON_RAG_EVAL.recallAt1 * 100).toFixed(0)}%` },
                  { k: 'Recall@3', v: `${(EMPIRICAL_PYTHON_RAG_EVAL.recallAt3 * 100).toFixed(0)}%` },
                  { k: 'MRR', v: EMPIRICAL_PYTHON_RAG_EVAL.mrr.toFixed(2) },
                  { k: 'OOD Abstain', v: `${(EMPIRICAL_PYTHON_RAG_EVAL.abstentionPrecision * 100).toFixed(0)}%` },
                ].map((m) => (
                  <div key={m.k} className="surface-inset rounded-xl border p-2.5">
                    <div className="text-[10px] text-dim">{m.k}</div>
                    <div className="mt-0.5 text-base font-extrabold text-emerald-500">{m.v}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="surface-panel rounded-2xl border p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="flex items-center gap-2 text-sm font-bold text-heading">
                <AlertTriangle className="h-4 w-4 text-amber-500" />
                Polyglot Production Code Vault (.NET 10 · Lua · SQL · Python)
              </h3>
              <div className="flex flex-wrap gap-1.5">
                {POLYGLOT_CODE_VAULT.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSelectedCodeId(item.id)}
                    className={`rounded-lg px-2.5 py-1 font-mono text-[11px] font-bold transition ${
                      selectedCodeId === item.id
                        ? 'bg-emerald-500/18 text-emerald-700 ring-1 ring-emerald-500/50 dark:text-emerald-300'
                        : 'surface-chip text-dim hover:text-heading'
                    }`}
                  >
                    {item.title}
                  </button>
                ))}
              </div>
            </div>
            {POLYGLOT_CODE_VAULT.filter((x) => x.id === selectedCodeId).map((activeCode) => (
              <pre
                key={activeCode.id}
                className="surface-code mt-3 max-h-72 overflow-auto rounded-xl border p-3.5 font-mono text-xs text-slate-200"
              >
                {activeCode.code}
              </pre>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
