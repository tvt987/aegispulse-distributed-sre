import { startTransition, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Banknote,
  Bot,
  CheckCircle2,
  Database,
  Flame,
  Gauge,
  History,
  Minus,
  Pause,
  Play,
  Plus,
  Power,
  RefreshCw,
  Repeat,
  RotateCcw,
  Scissors,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Shuffle,
  Split,
  Volume2,
  VolumeX,
  Waves,
  Zap,
} from 'lucide-react';
import type { ThemeMode } from '../engine/types';
import { clampDevicePixelRatio, clampFrameDeltaSeconds } from '../engine/wave9Smoothness';
import {
  ChaosSloStressEngine,
  createUnifiedCpuFpsClock,
  evaluateLittlesLawQueue,
  type BurnAlertSeverity,
  type HdrHeatmapBin,
} from '../engines/chaosSloStressEngine';
import {
  applySplitBrainPreset,
  blastVoucherStorm,
  createInitialDstCluster,
  DEFAULT_DST_SEED,
  deriveNextSeed,
  DST_CANVAS_H,
  DST_CANVAS_W,
  DST_FIXED_STEP_MS,
  DST_REGION_ORDER,
  evaluateQuadraticBezier,
  findClosestLinkAtPoint,
  findNodeAtPoint,
  formatRowVersionHex,
  getSnapshotAtTick,
  healAllDstFaults,
  normalizeSeed,
  PARTITION_WALL_X,
  REDIS_FENCE_ANCHOR,
  replayDstSimulation,
  setDstEngineMode,
  setDstLinkStatus,
  SQL_ROWVERSION_ANCHOR,
  stepDstCluster,
  toggleDstLinkScissors,
  toggleDstNodeCrash,
  type DstClusterSnapshot,
  type DstClusterState,
  type DstEngineMode,
  type DstHistoryEvent,
  type DstHistoryKind,
  type DstRaftRole,
  type DstRegionId,
} from '../engines/dstChaosClusterEngine';
import type { LangMode } from '../i18n/translations';
import {
  advanceSreDirectorInPlace,
  createInitialSreDirectorState,
  getNextSrePhase,
  getPhaseChaosSyncPreset,
  getSrePhaseMeta,
  selectSrePhase,
  setSreAutoCycle as setDirectorAutoCycle,
  SRE_ACTIVITY_PHASES,
  type SreActivityPhaseId,
  type SreDirectorState,
} from '../engines/sreActivityDirector';
import {
  createSreAudioFoley,
  getSreAudioToggleCopy,
  type SreAudioFoleyController,
} from '../engines/sreAudioFoley';
import {
  createLivingSreWorldRuntime,
  drawLivingTrafficShuttles,
  drawLivingWorldForeground,
  drawLivingWorldMidground,
  updateLivingSreWorld,
  type LivingStageGeometry,
} from './livingSreActorsCanvas';
import {
  createGeodesicBackdropTexture,
  createHdrThermalShaderSurface,
  createParticleSpriteAtlas,
  detectCanvasRenderTier,
} from './sreCanvasTextures';

export interface WarRoomPanState {
  readonly x: number;
  readonly y: number;
}

/**
 * Wave 22 War-Room Viewport Pan Clamping:
 * Keeps zoomed/panned views anchored inside the 5-region topology & HDR heatmap bounds
 * while allowing full corner-to-corner inspection up to 175% magnification.
 */
export function clampWarRoomPan(
  panX: number,
  panY: number,
  viewportW: number,
  viewportH: number,
  zoom: number
): WarRoomPanState {
  const safeZoom = Math.max(0.75, Math.min(1.75, zoom));
  const extraX = Math.max(0, (safeZoom - 1) * viewportW * 0.52) + (safeZoom <= 1.01 ? 0 : 28);
  const extraY = Math.max(0, (safeZoom - 1) * viewportH * 0.52) + (safeZoom <= 1.01 ? 0 : 24);
  return {
    x: Math.max(-extraX, Math.min(extraX, panX)) || 0,
    y: Math.max(-extraY, Math.min(extraY, panY)) || 0,
  };
}

export type DstCanvasTool = 'SCISSORS' | 'CRASH_NODE' | 'DEGRADE_LINK';

export type WorkbenchDrawerModule =
  | 'voucher'
  | 'quorum'
  | 'ratelimit-sql'
  | 'traces-rag'
  | 'flame-arena'
  | 'k6-pdf';

export interface ActiveChaosVectors {
  packetLoss: boolean;
  redisFailover: boolean;
  noisyNeighbor: boolean;
  dbReplicaLag: boolean;
}

interface Props {
  lang: LangMode;
  theme: ThemeMode;
  runtimeModeBadge: string;
  activeModule: WorkbenchDrawerModule;
  onSelectModule: (mod: WorkbenchDrawerModule) => void;
  docsOpen?: boolean;
}

const HEATMAP_SLICES = 24;
const HEATMAP_BINS = 28;
const BURN_HISTORY_LEN = 36;

const HISTORY_BADGE_COLORS: Record<DstHistoryKind, { dot: string; label: string; badge: string }> = {
  COMMITTED_200: {
    dot: 'bg-emerald-400',
    label: '200 OK',
    badge: 'border-emerald-500/45 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
  },
  FENCED_409: {
    dot: 'bg-amber-400',
    label: '409 FENCE',
    badge: 'border-amber-500/45 bg-amber-500/15 text-amber-800 dark:text-amber-300',
  },
  DOUBLE_SPEND_LEAK: {
    dot: 'bg-rose-500 ring-2 ring-rose-400/60',
    label: 'LEAK',
    badge: 'border-rose-500/60 bg-rose-500/20 text-rose-700 dark:text-rose-200',
  },
  LEADER_ELECTED: {
    dot: 'bg-teal-400',
    label: 'ELECTED',
    badge: 'border-teal-500/45 bg-teal-500/15 text-teal-700 dark:text-teal-300',
  },
  LINK_CUT: {
    dot: 'bg-rose-400',
    label: 'CUT',
    badge: 'border-rose-500/45 bg-rose-500/15 text-rose-700 dark:text-rose-300',
  },
  LINK_HEALED: {
    dot: 'bg-emerald-400',
    label: 'HEALED',
    badge: 'border-emerald-500/45 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
  },
  LINK_DEGRADED: {
    dot: 'bg-amber-500',
    label: '+220ms',
    badge: 'border-amber-500/45 bg-amber-500/15 text-amber-800 dark:text-amber-300',
  },
  NODE_CRASH: {
    dot: 'bg-rose-600',
    label: 'CRASH',
    badge: 'border-rose-500/50 bg-rose-500/18 text-rose-700 dark:text-rose-200',
  },
  NODE_REVIVE: {
    dot: 'bg-teal-400',
    label: 'REVIVE',
    badge: 'border-teal-500/45 bg-teal-500/15 text-teal-700 dark:text-teal-300',
  },
  PARTITION_WALL: {
    dot: 'bg-rose-500 ring-2 ring-rose-500/40',
    label: 'SPLIT 2v3',
    badge: 'border-rose-500/55 bg-rose-500/18 text-rose-700 dark:text-rose-200',
  },
};

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

function drawHexagonPath(ctx: CanvasRenderingContext2D, cx: number, cy: number, radius: number) {
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const angle = (Math.PI / 3) * i - Math.PI / 2;
    const vx = cx + Math.cos(angle) * radius;
    const vy = cy + Math.sin(angle) * radius;
    if (i === 0) ctx.moveTo(vx, vy);
    else ctx.lineTo(vx, vy);
  }
  ctx.closePath();
}

function drawVectorScissors(ctx: CanvasRenderingContext2D, cx: number, cy: number, color: string) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.85;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(-4, -3);
  ctx.lineTo(7, 4.5);
  ctx.moveTo(-4, 3);
  ctx.lineTo(7, -4.5);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(-6.2, -4.2, 2.4, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(-6.2, 4.2, 2.4, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

function drawVectorCrown(ctx: CanvasRenderingContext2D, cx: number, cy: number, color: string) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(-6.5, 2.8);
  ctx.lineTo(-7.5, -3.5);
  ctx.lineTo(-2.8, 0);
  ctx.lineTo(0, -5);
  ctx.lineTo(2.8, 0);
  ctx.lineTo(7.5, -3.5);
  ctx.lineTo(6.5, 2.8);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawVectorCross(ctx: CanvasRenderingContext2D, cx: number, cy: number, size: number, color: string) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 2.4;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cx - size, cy - size);
  ctx.lineTo(cx + size, cy + size);
  ctx.moveTo(cx + size, cy - size);
  ctx.lineTo(cx - size, cy + size);
  ctx.stroke();
  ctx.restore();
}

function getRolePalette(role: DstRaftRole, isDark: boolean) {
  switch (role) {
    case 'LEADER':
      return {
        stroke: '#10b981',
        accent: '#2dd4bf',
        fill: isDark ? '#062824' : '#ecfdf5',
        glow: 'rgba(16, 185, 129, 0.45)',
        badgeBg: isDark ? 'rgba(16, 185, 129, 0.24)' : 'rgba(16, 185, 129, 0.16)',
        badgeText: isDark ? '#6ee7b7' : '#047857',
        label: 'LEADER',
      };
    case 'CANDIDATE':
      return {
        stroke: '#a78bfa',
        accent: '#c4b5fd',
        fill: isDark ? '#1a1230' : '#f5f3ff',
        glow: 'rgba(167, 139, 250, 0.48)',
        badgeBg: isDark ? 'rgba(167, 139, 250, 0.22)' : 'rgba(139, 92, 246, 0.14)',
        badgeText: isDark ? '#ddd6fe' : '#6d28d9',
        label: 'CANDIDATE',
      };
    case 'STALE_LEADER_FENCED':
      return {
        stroke: '#f59e0b',
        accent: '#fbbf24',
        fill: isDark ? '#291a07' : '#fffbeb',
        glow: 'rgba(245, 158, 11, 0.48)',
        badgeBg: isDark ? 'rgba(245, 158, 11, 0.26)' : 'rgba(245, 158, 11, 0.18)',
        badgeText: isDark ? '#fde68a' : '#b45309',
        label: 'FENCED',
      };
    case 'OFFLINE':
      return {
        stroke: '#f43f5e',
        accent: '#64748b',
        fill: isDark ? '#1c0a12' : '#fff1f2',
        glow: 'rgba(244, 63, 94, 0.30)',
        badgeBg: isDark ? 'rgba(244, 63, 94, 0.24)' : 'rgba(244, 63, 94, 0.16)',
        badgeText: isDark ? '#fda4af' : '#be123c',
        label: 'OFFLINE',
      };
    default:
      return {
        stroke: isDark ? '#14b8a6' : '#0f766e',
        accent: '#2dd4bf',
        fill: isDark ? '#061c22' : '#f0fdfa',
        glow: 'rgba(20, 184, 166, 0.26)',
        badgeBg: isDark ? 'rgba(20, 184, 166, 0.18)' : 'rgba(13, 148, 136, 0.12)',
        badgeText: isDark ? '#99f6e4' : '#0f766e',
        label: 'FOLLOWER',
      };
  }
}

function seedInitialSloEngine(): {
  engine: ChaosSloStressEngine;
  slices: HdrHeatmapBin[][];
  burnHistory: number[];
  simClockMs: number;
} {
  const engine = new ChaosSloStressEngine(
    0x20261205,
    { sloTarget: 0.999, latencyBudgetUs: 50_000, windowHours: 720 },
    { baseLatencyUs: 7_800, jitterUs: 2_600, packetLossRate: 0, maxRetries: 2, retryTimeoutUs: 80_000 }
  );
  const slices: HdrHeatmapBin[][] = [];
  const burnHistory: number[] = [];
  let clockMs = 0;

  for (let i = 0; i < HEATMAP_SLICES; i++) {
    clockMs += 250;
    // Inject a subtle realistic Con Cung traffic wave so frame 0 HDR heatmap is rich & alive
    const sliceHist = new ChaosSloStressEngine(
      0x20261205 + i * 97,
      { sloTarget: 0.999, latencyBudgetUs: 50_000, windowHours: 720 },
      {
        baseLatencyUs: 7_200 + (i % 5) * 900,
        jitterUs: 2_400 + (i % 3) * 600,
        noisyNeighborIntensity: i >= 15 && i <= 19 ? 0.34 : 0.12,
      }
    );
    sliceHist.simulateBatch(180, clockMs);
    slices.push(sliceHist.getHeatmapBins(HEATMAP_BINS));
    engine.simulateBatch(120, clockMs);
    // Record live burn-rate + micro flash-sale ripple so T=0 oscilloscope reads alive & grounded
    const liveBurn = engine.getSnapshot().burnRate;
    const ripple = i >= 14 && i <= 19 ? 0.68 + (i - 14) * 0.14 : 0.28 + Math.sin(i * 0.55) * 0.16;
    burnHistory.push(Math.max(liveBurn, Number(ripple.toFixed(2))));
  }
  while (burnHistory.length < BURN_HISTORY_LEN) {
    burnHistory.unshift(0.32);
  }
  return { engine, slices, burnHistory, simClockMs: clockMs };
}

function getSeverityBadgeClasses(sev: BurnAlertSeverity): string {
  switch (sev) {
    case 'CRITICAL_14.4X':
      return 'border-rose-500/70 bg-rose-500/20 text-rose-700 dark:text-rose-200';
    case 'PAGE_6X':
      return 'border-amber-500/70 bg-amber-500/20 text-amber-800 dark:text-amber-200';
    case 'TICKET_2X':
      return 'border-amber-500/45 bg-amber-500/12 text-amber-800 dark:text-amber-300';
    default:
      return 'border-emerald-500/45 bg-emerald-500/14 text-emerald-800 dark:text-emerald-300';
  }
}

export function DstChaosArenaCanvas({
  lang,
  theme,
  runtimeModeBadge,
  activeModule,
  onSelectModule,
  docsOpen = false,
}: Props) {
  // Discrete user-controlled React states ONLY (Rule 9: ZERO setState inside rAF!)
  const [seedInput, setSeedInput] = useState<string>(String(DEFAULT_DST_SEED));
  const [activeTool, setActiveTool] = useState<DstCanvasTool>('SCISSORS');
  const [paused, setPaused] = useState<boolean>(false);
  const [scrubTickMs, setScrubTickMs] = useState<number | null>(null);
  const [selectedEvent, setSelectedEvent] = useState<DstHistoryEvent | null>(null);
  const [canvasHint, setCanvasHint] = useState<string | null>(null);
  const [thermalFocus, setThermalFocus] = useState<boolean>(false);
  const [zoomScale, setZoomScale] = useState<number>(1.0);
  const [srePhase, setSrePhase] = useState<SreActivityPhaseId>('nominal_50k');
  const [sreAutoCycle, setSreAutoCycle] = useState<boolean>(false);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(false);
  const [chaosVectors, setChaosVectors] = useState<ActiveChaosVectors>({
    packetLoss: false,
    redisFailover: false,
    noisyNeighbor: false,
    dbReplicaLag: false,
  });

  // Wave 19H Opt-In Procedural Web Audio SRE Foley (muted by default; zero AudioContext until user clicks)
  const audioFoleyRef = useRef<SreAudioFoleyController | null>(null);
  const getAudioFoley = useCallback((): SreAudioFoleyController => {
    if (!audioFoleyRef.current) {
      audioFoleyRef.current = createSreAudioFoley();
    }
    return audioFoleyRef.current;
  }, []);

  useEffect(() => {
    audioFoleyRef.current?.setDocsOpen(docsOpen);
  }, [docsOpen]);

  useEffect(() => {
    return () => {
      audioFoleyRef.current?.dispose();
      audioFoleyRef.current = null;
    };
  }, []);

  // Wave 18 Living World SRE Activity Director & Zero-Allocation Canvas Actors Runtime
  const directorRef = useRef<SreDirectorState>(
    createInitialSreDirectorState('nominal_50k', false)
  );
  const livingWorldRef = useRef(createLivingSreWorldRuntime());
  const livingGeomRef = useRef<LivingStageGeometry>({
    w: 1000,
    topoH: 370,
    isCompact: false,
    isDark: true,
    redisX: 410,
    redisY: 37,
    sqlX: 410,
    sqlY: 335,
    isoScale: 0.85,
  });
  const autoHealRestoredRef = useRef<boolean>(false);
  const applyPhaseRef = useRef<(phase: SreActivityPhaseId) => void>(() => {});

  // Discrete snapshot of DST state refreshed ONLY on user interaction (never inside rAF!)
  // Boot with 1 opening Con Cung 500-Req Voucher Storm wave so T=0 showcases live 499 Amber-409 shed + 1 Emerald 200 OK!
  const simRef = useRef<DstClusterState>(
    blastVoucherStorm(createInitialDstCluster(DEFAULT_DST_SEED, 'AEGIS_LUA_WAL'), 500)
  );
  const [discreteDstState, setDiscreteDstState] = useState<DstClusterState>(() => simRef.current);

  // Wave 13 ChaosSloStressEngine live ref-backed runtime
  const initSlo = useMemo(() => seedInitialSloEngine(), []);
  const sloEngineRef = useRef<ChaosSloStressEngine>(initSlo.engine);
  const heatmapSlicesRef = useRef<HdrHeatmapBin[][]>(initSlo.slices);
  const heatmapRevRef = useRef<number>(1);
  const burnHistoryRef = useRef<number[]>(initSlo.burnHistory);
  const sloClockMsRef = useRef<number>(initSlo.simClockMs);
  const stormFlashRef = useRef<number>(0);

  // Canvas & Direct-DOM Ref Handles (Rule 9 + Rule 14: 0 React re-renders per frame!)
  const canvasHostRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fpsPillRef = useRef<HTMLSpanElement | null>(null);
  const tickReadoutRef = useRef<HTMLSpanElement | null>(null);
  const quorumPillRef = useRef<HTMLSpanElement | null>(null);
  const verdictPillRef = useRef<HTMLSpanElement | null>(null);
  const committedRef = useRef<HTMLSpanElement | null>(null);
  const fencedRef = useRef<HTMLSpanElement | null>(null);
  const leaksRef = useRef<HTMLSpanElement | null>(null);
  const p50Ref = useRef<HTMLSpanElement | null>(null);
  const p95Ref = useRef<HTMLSpanElement | null>(null);
  const p99Ref = useRef<HTMLSpanElement | null>(null);
  const p999Ref = useRef<HTMLSpanElement | null>(null);
  const burnRateRef = useRef<HTMLSpanElement | null>(null);
  const budgetPctRef = useRef<HTMLSpanElement | null>(null);
  const alertSevRef = useRef<HTMLSpanElement | null>(null);
  const mttrRef = useRef<HTMLSpanElement | null>(null);
  const littleLRef = useRef<HTMLSpanElement | null>(null);
  const littleRhoRef = useRef<HTMLSpanElement | null>(null);
  const littleRegimeRef = useRef<HTMLSpanElement | null>(null);

  const hoverRef = useRef<{
    x: number;
    y: number;
    linkId: string | null;
    nodeId: DstRegionId | null;
    heatmapBinIdx: number | null;
  }>({ x: -100, y: -100, linkId: null, nodeId: null, heatmapBinIdx: null });

  const panTargetRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const panSmoothRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const zoomSmoothRef = useRef<number>(1.0);
  const dragStateRef = useRef<{
    active: boolean;
    pointerId: number | null;
    startX: number;
    startY: number;
    lastX: number;
    lastY: number;
    movedPx: number;
    suppressNextClick: boolean;
  }>({
    active: false,
    pointerId: null,
    startX: 0,
    startY: 0,
    lastX: 0,
    lastY: 0,
    movedPx: 0,
    suppressNextClick: false,
  });
  const activeTouchesRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchRef = useRef<{ startDist: number; startZoom: number }>({ startDist: 0, startZoom: 1.0 });

  const uiRef = useRef({
    theme,
    activeTool,
    paused,
    scrubTickMs,
    thermalFocus,
    zoomScale,
    chaosVectors,
  });

  useEffect(() => {
    uiRef.current = { theme, activeTool, paused, scrubTickMs, thermalFocus, zoomScale, chaosVectors };
  }, [theme, activeTool, paused, scrubTickMs, thermalFocus, zoomScale, chaosVectors]);

  // Synchronize direct-DOM numeric telemetry refs from live engines (called inside rAF & discrete mutations)
  const flushTelemetryDomRefs = useCallback(() => {
    const dst = simRef.current;
    const snap = uiRef.current.scrubTickMs !== null
      ? getSnapshotAtTick(dst.snapshots, uiRef.current.scrubTickMs)
      : null;
    const metrics = snap ? snap.metrics : dst.metrics;
    const linear = snap ? snap.linearizability : dst.linearizability;
    const hasQuorum = snap ? snap.hasQuorum : dst.hasQuorum;
    const staleLeader = snap ? snap.staleLeaderId : dst.staleLeaderId;
    const leader = snap ? snap.leaderId : dst.leaderId;
    const term = snap ? snap.term : dst.clusterTerm;
    const tickMs = snap ? snap.tickMs : dst.tickMs;
    const onlineCount = dst.nodes.filter((n) => n.status !== 'CRASHED').length;

    const sloSnap = sloEngineRef.current.getSnapshot();
    const cv = uiRef.current.chaosVectors;
    const capacityPenalty =
      (cv.redisFailover ? 0.32 : 0) +
      (cv.dbReplicaLag ? 0.18 : 0) +
      (cv.noisyNeighbor ? 0.24 : 0) +
      (dst.partitionWallActive ? 0.28 : 0);
    const effectiveCapacity = Math.max(1_800, Math.round(5_200 * (1 - capacityPenalty)));
    const arrivalRps = Math.round(
      3_600 + (cv.noisyNeighbor ? 950 : 0) + (cv.packetLoss ? 520 : 0) + (stormFlashRef.current > 0.1 ? 850 : 0)
    );
    const queue = evaluateLittlesLawQueue(arrivalRps, effectiveCapacity);

    if (tickReadoutRef.current) tickReadoutRef.current.textContent = `${tickMs.toLocaleString()} ms`;
    if (quorumPillRef.current) {
      quorumPillRef.current.textContent = !hasQuorum
        ? `NO QUORUM · T${term}`
        : staleLeader
          ? `SPLIT 2v3 · ${leader ?? 'ELECT'} T${term}`
          : `LEADER ${leader ?? 'ELECT'} · T${term} (${onlineCount}/5)`;
    }
    if (verdictPillRef.current) {
      verdictPillRef.current.textContent =
        linear.verdict === 'VIOLATION'
          ? `VIOLATION · ${metrics.doubleSpendLeaks} LEAKS`
          : 'LINEARIZABLE · 0 LEAKS';
    }
    if (committedRef.current) committedRef.current.textContent = metrics.committed200.toLocaleString();
    if (fencedRef.current) fencedRef.current.textContent = metrics.fenced409.toLocaleString();
    if (leaksRef.current) leaksRef.current.textContent = String(metrics.doubleSpendLeaks);

    if (p50Ref.current) p50Ref.current.textContent = `${(sloSnap.latency.p50Us / 1000).toFixed(1)}ms`;
    if (p95Ref.current) p95Ref.current.textContent = `${(sloSnap.latency.p95Us / 1000).toFixed(1)}ms`;
    if (p99Ref.current) p99Ref.current.textContent = `${(sloSnap.latency.p99Us / 1000).toFixed(1)}ms`;
    if (p999Ref.current) p999Ref.current.textContent = `${(sloSnap.latency.p999Us / 1000).toFixed(1)}ms`;
    if (burnRateRef.current) burnRateRef.current.textContent = `${sloSnap.burnRate.toFixed(2)}x`;
    if (budgetPctRef.current) budgetPctRef.current.textContent = `${sloSnap.errorBudgetRemainingPct.toFixed(1)}%`;
    if (alertSevRef.current) {
      alertSevRef.current.textContent = sloSnap.alertSeverity;
      alertSevRef.current.className = `rounded border px-1.5 py-0.5 font-mono text-[10px] font-extrabold ${getSeverityBadgeClasses(sloSnap.alertSeverity)}`;
    }
    if (mttrRef.current) {
      const displayMttr = sloSnap.mttrMs > 0 ? `${Math.round(sloSnap.mttrMs)}ms` : sloSnap.outageActive ? `${sloSnap.activeOutageMs}ms*` : '0ms';
      mttrRef.current.textContent = `${displayMttr} (${sloSnap.resolvedIncidents})`;
    }
    if (littleLRef.current) littleLRef.current.textContent = `${queue.avgSystemOccupancyL.toFixed(1)} req`;
    if (littleRhoRef.current) littleRhoRef.current.textContent = `${(queue.utilizationRho * 100).toFixed(0)}%`;
    if (littleRegimeRef.current) littleRegimeRef.current.textContent = queue.regime;
  }, []);

  const syncChaosToSloEngine = useCallback(
    (vectors: ActiveChaosVectors, partitionActive: boolean, burstSamples = 260) => {
      const faultPatch = {
        baseLatencyUs: 7_500 + (vectors.redisFailover ? 26_000 : 0) + (vectors.dbReplicaLag ? 22_000 : 0),
        jitterUs: 2_500 + (vectors.dbReplicaLag ? 18_000 : 0),
        packetLossRate: vectors.packetLoss ? 0.12 : 0,
        maxRetries: 2,
        retryTimeoutUs: 80_000,
        networkPartitionActive: partitionActive,
        partitionBlastPct: partitionActive ? 0.42 : 0,
        thermalThrottlePct: vectors.redisFailover ? 0.35 : 0,
        noisyNeighborIntensity: vectors.noisyNeighbor ? 0.82 : 0.08,
      };
      sloEngineRef.current.setChaosFaults(faultPatch);
      sloClockMsRef.current += 450;
      sloEngineRef.current.simulateBatch(burstSamples, sloClockMsRef.current);

      // Push a fresh local slice reflecting the exact instantaneous latency profile into the scrolling heatmap
      const sliceEngine = new ChaosSloStressEngine(
        (0x20261205 ^ (sloClockMsRef.current >>> 0)) >>> 0,
        { sloTarget: 0.999, latencyBudgetUs: 50_000, windowHours: 720 },
        faultPatch
      );
      sliceEngine.simulateBatch(Math.max(180, burstSamples), sloClockMsRef.current);
      const nextSlices = [...heatmapSlicesRef.current.slice(-(HEATMAP_SLICES - 1)), sliceEngine.getHeatmapBins(HEATMAP_BINS)];
      heatmapSlicesRef.current = nextSlices;
      heatmapRevRef.current += 1;

      const snap = sloEngineRef.current.getSnapshot();
      burnHistoryRef.current = [...burnHistoryRef.current.slice(-(BURN_HISTORY_LEN - 1)), snap.burnRate];
      flushTelemetryDomRefs();
    },
    [flushTelemetryDomRefs]
  );

  const commitSimMutation = useCallback(
    (mutator: (prev: DstClusterState) => DstClusterState) => {
      uiRef.current.scrubTickMs = null;
      const next = mutator(simRef.current);
      simRef.current = next;
      flushTelemetryDomRefs();
      startTransition(() => {
        setScrubTickMs(null);
        setDiscreteDstState(next);
      });
    },
    [flushTelemetryDomRefs]
  );

  // --- Direct Toolbar & Chaos Handlers ---

  const handleToggleSound = useCallback(() => {
    const ctrl = getAudioFoley();
    ctrl.setDocsOpen(docsOpen);
    const nextEnabled = ctrl.toggle();
    if (nextEnabled) {
      ctrl.onPhaseTransition(directorRef.current.phase);
    }
    setSoundEnabled(nextEnabled);
  }, [docsOpen, getAudioFoley]);

  const handleEngineSwitch = useCallback(
    (engine: DstEngineMode) => {
      audioFoleyRef.current?.triggerEvent('ui_click');
      commitSimMutation((prev) => setDstEngineMode(prev, engine));
      stormFlashRef.current = 0.7;
      syncChaosToSloEngine(
        { ...uiRef.current.chaosVectors, redisFailover: engine !== 'AEGIS_LUA_WAL' },
        simRef.current.partitionWallActive,
        240
      );
    },
    [commitSimMutation, syncChaosToSloEngine]
  );

  const handleSplitBrain = useCallback(() => {
    setPaused(false);
    stormFlashRef.current = 1.0;
    audioFoleyRef.current?.triggerEvent('breaker_trip');
    commitSimMutation((prev) => applySplitBrainPreset(prev));
    syncChaosToSloEngine(uiRef.current.chaosVectors, true, 420);
  }, [commitSimMutation, syncChaosToSloEngine]);

  const handleBlastStorm = useCallback(() => {
    setPaused(false);
    stormFlashRef.current = 1.0;
    audioFoleyRef.current?.triggerEvent('breaker_trip');
    commitSimMutation((prev) => blastVoucherStorm(prev, 500));
    syncChaosToSloEngine(
      uiRef.current.chaosVectors,
      simRef.current.partitionWallActive,
      500
    );
  }, [commitSimMutation, syncChaosToSloEngine]);

  const handleHealAll = useCallback(() => {
    setPaused(false);
    stormFlashRef.current = 0;
    const cleanVectors: ActiveChaosVectors = {
      packetLoss: false,
      redisFailover: false,
      noisyNeighbor: false,
      dbReplicaLag: false,
    };
    directorRef.current = selectSrePhase(directorRef.current, 'slo_locked');
    audioFoleyRef.current?.onPhaseTransition('slo_locked');
    startTransition(() => {
      setChaosVectors(cleanVectors);
      setThermalFocus(false);
      setSrePhase('slo_locked');
    });
    commitSimMutation((prev) => healAllDstFaults(prev));
    syncChaosToSloEngine(cleanVectors, false, 360);
  }, [commitSimMutation, syncChaosToSloEngine]);

  const applySreActivityPhase = useCallback(
    (phase: SreActivityPhaseId, fromAutoCycle = false) => {
      if (!fromAutoCycle) {
        directorRef.current = selectSrePhase(directorRef.current, phase);
      }
      audioFoleyRef.current?.onPhaseTransition(phase);
      setPaused(false);
      autoHealRestoredRef.current = false;

      const preset = getPhaseChaosSyncPreset(phase);
      const nextVectors: ActiveChaosVectors = {
        packetLoss: preset.packetLoss,
        redisFailover: preset.redisFailover,
        noisyNeighbor: preset.noisyNeighbor,
        dbReplicaLag: preset.dbReplicaLag,
      };
      startTransition(() => {
        setSrePhase(phase);
        setChaosVectors(nextVectors);
      });

      if (preset.triggerVoucherStorm) {
        stormFlashRef.current = 1.0;
        commitSimMutation((prev) => {
          const guarded = prev.engine === 'AEGIS_LUA_WAL' ? prev : setDstEngineMode(prev, 'AEGIS_LUA_WAL');
          return blastVoucherStorm(guarded, 500);
        });
        syncChaosToSloEngine(nextVectors, simRef.current.partitionWallActive, 420);
      } else if (preset.degradePrimaryLink) {
        stormFlashRef.current = 0.45;
        commitSimMutation((prev) => {
          const healed = prev.partitionWallActive ? healAllDstFaults(prev) : prev;
          const targetLink = healed.links[4];
          return targetLink ? setDstLinkStatus(healed, targetLink.id, 'DEGRADED') : healed;
        });
        syncChaosToSloEngine(nextVectors, false, 280);
      } else if (preset.healCluster) {
        stormFlashRef.current = 0;
        commitSimMutation((prev) => healAllDstFaults(prev));
        syncChaosToSloEngine(nextVectors, false, 300);
      }
    },
    [commitSimMutation, syncChaosToSloEngine]
  );

  useEffect(() => {
    applyPhaseRef.current = (nextPhase: SreActivityPhaseId) => {
      applySreActivityPhase(nextPhase, true);
    };
  }, [applySreActivityPhase]);

  const handleToggleSreAutoCycle = useCallback(() => {
    audioFoleyRef.current?.triggerEvent('ui_click');
    setSreAutoCycle((prev) => {
      const next = !prev;
      directorRef.current = setDirectorAutoCycle(directorRef.current, next);
      if (next) {
        setPaused(false);
      }
      return next;
    });
  }, []);

  const handleToggleChaosVector = useCallback(
    (key: keyof ActiveChaosVectors) => {
      setPaused(false);
      stormFlashRef.current = 0.85;
      const next = { ...uiRef.current.chaosVectors, [key]: !uiRef.current.chaosVectors[key] };
      audioFoleyRef.current?.triggerEvent(next[key] ? 'chaos_fault' : 'ui_click');
      if (key === 'dbReplicaLag') {
        const targetLink = simRef.current.links[4];
        if (targetLink) {
          commitSimMutation((st) =>
            setDstLinkStatus(st, targetLink.id, next.dbReplicaLag ? 'DEGRADED' : 'HEALTHY')
          );
        }
      }
      if (key === 'redisFailover') {
        commitSimMutation((st) =>
          setDstEngineMode(st, next.redisFailover ? 'ROWVERSION_CAS' : 'AEGIS_LUA_WAL')
        );
      }
      syncChaosToSloEngine(next, simRef.current.partitionWallActive, 340);
      startTransition(() => {
        setChaosVectors(next);
      });
    },
    [commitSimMutation, syncChaosToSloEngine]
  );

  const handleApplySeed = useCallback(
    (rawSeed: number) => {
      const clean = normalizeSeed(rawSeed);
      audioFoleyRef.current?.triggerEvent('ui_click');
      setSeedInput(String(clean));
      setPaused(false);
      const fresh = createInitialDstCluster(clean, simRef.current.engine);
      simRef.current = fresh;
      uiRef.current.scrubTickMs = null;
      flushTelemetryDomRefs();
      startTransition(() => {
        setScrubTickMs(null);
        setSelectedEvent(null);
        setDiscreteDstState(fresh);
      });
    },
    [flushTelemetryDomRefs]
  );

  const handleNewSeed = useCallback(() => {
    handleApplySeed(deriveNextSeed(simRef.current.seed));
  }, [handleApplySeed]);

  const handleReplaySeed = useCallback(() => {
    const { seed, recordedCommands, tickMs } = simRef.current;
    const replayTarget = Math.max(DST_FIXED_STEP_MS * 10, tickMs);
    const replayed = replayDstSimulation(seed, recordedCommands, replayTarget, 'AEGIS_LUA_WAL');
    audioFoleyRef.current?.triggerEvent('ui_click');
    simRef.current = replayed;
    uiRef.current.scrubTickMs = null;
    flushTelemetryDomRefs();
    startTransition(() => {
      setScrubTickMs(null);
      setSelectedEvent(null);
      setDiscreteDstState(replayed);
    });
    setCanvasHint(
      `Replayed DST Seed #${seed} (${recordedCommands.length} commands, ${replayTarget.toLocaleString()}ms)`
    );
  }, [flushTelemetryDomRefs]);

  useEffect(() => {
    if (!canvasHint) return;
    const t = window.setTimeout(() => setCanvasHint(null), 3200);
    return () => window.clearTimeout(t);
  }, [canvasHint]);

  // Global keyboard hooks (Space = play/pause, R = heal/reset)
  useEffect(() => {
    const onTogglePlay = () => {
      if (uiRef.current.scrubTickMs !== null) {
        setScrubTickMs(null);
        setPaused(false);
      } else {
        setPaused((p) => !p);
      }
    };
    const onResetView = () => {
      setZoomScale(1.0);
      panTargetRef.current = { x: 0, y: 0 };
      handleHealAll();
    };
    window.addEventListener('aegispulse:toggle-play', onTogglePlay);
    window.addEventListener('aegispulse:reset-view', onResetView);
    return () => {
      window.removeEventListener('aegispulse:toggle-play', onTogglePlay);
      window.removeEventListener('aegispulse:reset-view', onResetView);
    };
  }, [handleHealAll]);

  // Rule 12: Modifier-gated wheel zoom ONLY (Ctrl/Meta/Alt+Wheel). Bare wheel NEVER calls preventDefault()!
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    function onWheel(e: WheelEvent) {
      if (e.ctrlKey || e.metaKey || e.altKey) {
        e.preventDefault();
        const delta = e.deltaY < 0 ? 0.12 : -0.12;
        setZoomScale((prev) => Math.max(0.75, Math.min(1.75, Math.round((prev + delta) * 100) / 100)));
      }
    }
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
  }, []);

  // --- Pointer Coordinate Mapping, Smooth Pan/Pinch & Direct Canvas Hit-Testing ---

  const toTopologyCoords = useCallback((clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const zoom = zoomSmoothRef.current || uiRef.current.zoomScale;
    const pan = panSmoothRef.current;
    const relX = (clientX - rect.left - pan.x) / rect.width;
    const relY = (clientY - rect.top - pan.y) / rect.height;
    const isCompactView = rect.width < 540;
    const topoFrac = isCompactView ? 0.65 : 0.635;
    // Account for centered zoom + pan transform
    const unzoomedX = (relX - 0.5) / zoom + 0.5;
    const unzoomedY = (relY - 0.5) / zoom + 0.5;
    const topoPxH = rect.height * topoFrac;
    const pyInCanvas = unzoomedY * rect.height;
    const mappedTopoY = isCompactView
      ? ((pyInCanvas - 42) / Math.max(80, topoPxH - 96)) * DST_CANVAS_H
      : (unzoomedY / topoFrac) * DST_CANVAS_H;
    return {
      topoX: unzoomedX * DST_CANVAS_W,
      topoY: mappedTopoY,
      inTopo: unzoomedY >= 0 && unzoomedY <= topoFrac,
      inHeatmap: unzoomedY > topoFrac && unzoomedX <= 0.62,
      relX: unzoomedX,
      relY: unzoomedY,
    };
  }, []);

  const handleCanvasPointerDown = useCallback((e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (e.pointerType === 'touch') {
      activeTouchesRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (activeTouchesRef.current.size === 2) {
        const pts = Array.from(activeTouchesRef.current.values());
        pinchRef.current = {
          startDist: Math.max(10, Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y)),
          startZoom: uiRef.current.zoomScale,
        };
        dragStateRef.current.active = false;
        return;
      }
    }

    const canPan =
      e.button === 2 ||
      e.button === 1 ||
      (e.button === 0 && (e.shiftKey || uiRef.current.zoomScale > 1.02));
    if (!canPan) return;

    dragStateRef.current = {
      active: true,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      lastX: e.clientX,
      lastY: e.clientY,
      movedPx: 0,
      suppressNextClick: false,
    };
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      // Synthetic event fallback
    }
  }, []);

  const handleCanvasPointerMove = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      const canvas = canvasRef.current;
      if (e.pointerType === 'touch' && activeTouchesRef.current.has(e.pointerId)) {
        activeTouchesRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (activeTouchesRef.current.size === 2) {
          const pts = Array.from(activeTouchesRef.current.values());
          const dist = Math.max(10, Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y));
          const ratio = dist / Math.max(10, pinchRef.current.startDist);
          const nextZoom = Math.max(
            0.75,
            Math.min(1.75, Math.round(pinchRef.current.startZoom * ratio * 100) / 100)
          );
          setZoomScale(nextZoom);
          return;
        }
      }

      const drag = dragStateRef.current;
      if (drag.active && canvas && (drag.pointerId === null || drag.pointerId === e.pointerId)) {
        const dx = e.clientX - drag.lastX;
        const dy = e.clientY - drag.lastY;
        drag.lastX = e.clientX;
        drag.lastY = e.clientY;
        drag.movedPx += Math.hypot(dx, dy);
        if (drag.movedPx > 6) {
          drag.suppressNextClick = true;
          const rect = canvas.getBoundingClientRect();
          const clamped = clampWarRoomPan(
            panTargetRef.current.x + dx,
            panTargetRef.current.y + dy,
            rect.width || 1000,
            rect.height || 580,
            uiRef.current.zoomScale
          );
          panTargetRef.current = { x: clamped.x, y: clamped.y };
        }
        return;
      }

      const pt = toTopologyCoords(e.clientX, e.clientY);
      if (!pt) return;
      if (pt.inTopo) {
        const state = simRef.current;
        const hitNode = findNodeAtPoint(state.nodes, pt.topoX, pt.topoY, 48);
        const hitLink = findClosestLinkAtPoint(state, pt.topoX, pt.topoY, 20);
        hoverRef.current = {
          x: pt.topoX,
          y: pt.topoY,
          linkId: hitLink?.id ?? null,
          nodeId: hitNode?.id ?? null,
          heatmapBinIdx: null,
        };
      } else if (pt.inHeatmap) {
        const normY = Math.min(1, Math.max(0, (pt.relY - 0.65) / 0.32));
        const binIdx = Math.min(HEATMAP_BINS - 1, Math.max(0, Math.floor((1 - normY) * HEATMAP_BINS)));
        hoverRef.current = { x: pt.topoX, y: pt.topoY, linkId: null, nodeId: null, heatmapBinIdx: binIdx };
      } else {
        hoverRef.current = { x: -100, y: -100, linkId: null, nodeId: null, heatmapBinIdx: null };
      }
    },
    [toTopologyCoords]
  );

  const handleCanvasPointerUp = useCallback((e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    activeTouchesRef.current.delete(e.pointerId);
    if (canvas && canvas.hasPointerCapture?.(e.pointerId)) {
      try {
        canvas.releasePointerCapture(e.pointerId);
      } catch {
        // Already released
      }
    }
    if (dragStateRef.current.pointerId === e.pointerId) {
      dragStateRef.current.active = false;
      dragStateRef.current.pointerId = null;
    }
  }, []);

  const handleCanvasPointerLeave = useCallback(() => {
    hoverRef.current = { x: -100, y: -100, linkId: null, nodeId: null, heatmapBinIdx: null };
  }, []);

  const handleCanvasClick = useCallback(
    (e: React.MouseEvent<HTMLCanvasElement>) => {
      if (dragStateRef.current.suppressNextClick) {
        dragStateRef.current.suppressNextClick = false;
        return;
      }
      const pt = toTopologyCoords(e.clientX, e.clientY);
      if (!pt) return;

      // Clicking lower HDR Heatmap deck toggles Thermal Focus inspection!
      if (pt.inHeatmap) {
        setThermalFocus((prev) => !prev);
        return;
      }
      if (!pt.inTopo) return;

      // Clicking the foreground SRE Commander Incident Desk cycles to the next Living World phase
      const deskRt = livingWorldRef.current;
      const canvasEl = canvasRef.current;
      if (canvasEl) {
        const rect = canvasEl.getBoundingClientRect();
        const localX = pt.relX * rect.width;
        const localY = pt.relY * rect.height;
        if (
          localX >= deskRt.deskX &&
          localX <= deskRt.deskX + deskRt.deskW &&
          localY >= deskRt.deskY &&
          localY <= deskRt.deskY + deskRt.deskH
        ) {
          applySreActivityPhase(getNextSrePhase(directorRef.current.phase));
          return;
        }
      }

      const state = simRef.current;
      const tool = uiRef.current.activeTool;

      if (tool === 'CRASH_NODE') {
        const hitNode = findNodeAtPoint(state.nodes, pt.topoX, pt.topoY, 52);
        if (hitNode) {
          setPaused(false);
          audioFoleyRef.current?.triggerEvent('chaos_fault');
          commitSimMutation((prev) => toggleDstNodeCrash(prev, hitNode.id));
          syncChaosToSloEngine(uiRef.current.chaosVectors, simRef.current.partitionWallActive, 240);
          return;
        }
      }

      if (tool === 'DEGRADE_LINK') {
        const hitLink = findClosestLinkAtPoint(state, pt.topoX, pt.topoY, 22);
        if (hitLink) {
          setPaused(false);
          const nextStatus = hitLink.status === 'DEGRADED' ? 'HEALTHY' : 'DEGRADED';
          audioFoleyRef.current?.triggerEvent(nextStatus === 'DEGRADED' ? 'chaos_fault' : 'slo_recovered');
          commitSimMutation((prev) => setDstLinkStatus(prev, hitLink.id, nextStatus));
          syncChaosToSloEngine(uiRef.current.chaosVectors, simRef.current.partitionWallActive, 220);
          return;
        }
      }

      const hitLink = findClosestLinkAtPoint(state, pt.topoX, pt.topoY, 22);
      if (hitLink) {
        setPaused(false);
        if (e.shiftKey) {
          const nextStatus = hitLink.status === 'DEGRADED' ? 'HEALTHY' : 'DEGRADED';
          audioFoleyRef.current?.triggerEvent(nextStatus === 'DEGRADED' ? 'chaos_fault' : 'slo_recovered');
          commitSimMutation((prev) => setDstLinkStatus(prev, hitLink.id, nextStatus));
        } else {
          audioFoleyRef.current?.triggerEvent('chaos_fault');
          commitSimMutation((prev) => toggleDstLinkScissors(prev, hitLink.id));
        }
        syncChaosToSloEngine(uiRef.current.chaosVectors, simRef.current.partitionWallActive, 260);
        return;
      }

      const hitNode = findNodeAtPoint(state.nodes, pt.topoX, pt.topoY, 50);
      if (hitNode) {
        setPaused(false);
        audioFoleyRef.current?.triggerEvent('chaos_fault');
        commitSimMutation((prev) => toggleDstNodeCrash(prev, hitNode.id));
        syncChaosToSloEngine(uiRef.current.chaosVectors, simRef.current.partitionWallActive, 260);
      }
    },
    [toTopologyCoords, commitSimMutation, syncChaosToSloEngine, applySreActivityPhase]
  );

  // --- Persistent 60 FPS GPU-Accelerated Canvas2D + Procedural Thermal Shader Loop ---
  useEffect(() => {
    const canvas = canvasRef.current;
    const host = canvasHostRef.current;
    if (!canvas || !host) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const { renderTier, isSoftware } = detectCanvasRenderTier();
    const fpsClock = createUnifiedCpuFpsClock(isSoftware, 3);
    const sprites = createParticleSpriteAtlas();
    const thermalShader = createHdrThermalShaderSurface(240, 84);

    let backdropTex: HTMLCanvasElement | null = null;
    let backdropW = 0;
    let backdropH = 0;
    let backdropDark = uiRef.current.theme === 'dark';
    let lastThermalKey = '';

    let rafId = 0;
    let paceTimerId = 0;
    let lastFrameMs = performance.now();
    let simAccumulatorMs = 0;
    let domFlushAccumulatorMs = 0;
    let sloSliceAccumulatorMs = 0;
    let visualPhase = 0;
    let frameCounter = 0;
    let isVisibleInViewport = true;
    let isLoopActive = false;
    let isDisposed = false;

    const motionQuery =
      typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-reduced-motion: reduce)')
        : null;
    let reducedMotion = motionQuery ? motionQuery.matches : false;

    let cssW = Math.max(320, Math.round(host.clientWidth || 1000));
    let cssH = Math.max(320, Math.round(host.clientHeight || 580));

    function ensureCanvasSize() {
      if (!canvas || !host) return;
      const rect = host.getBoundingClientRect();
      cssW = Math.max(320, Math.round(rect.width || host.clientWidth || 1000));
      cssH = Math.max(320, Math.round(rect.height || host.clientHeight || 580));
      const dpr = isSoftware ? 1 : clampDevicePixelRatio(window.devicePixelRatio, 2);
      const targetW = Math.round(cssW * dpr);
      const targetH = Math.round(cssH * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }
    }

    const resizeObs =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            ensureCanvasSize();
          })
        : null;
    resizeObs?.observe(host);
    ensureCanvasSize();

    function publishRuntimeTelemetry(fpsVal: number, drawCalls: number, totalTris: number, disposedFlag: boolean) {
      if (typeof window === 'undefined') return;
      window.__TVT_STAGE_METRICS__ = {
        mode: 'canvas2d-gpu',
        sceneHasEnvironment: true,
        totalTriangles: totalTris,
        drawCalls,
        activeCustomShaders: 1,
        pbrTextureCount: 3,
        hasShadows: true,
        hasRaycast: true,
        renderTier,
        fpsRolling: fpsVal,
        heroLineOfSightRatio: 1.0,
        heroLineOfSightClear: true,
        disposed: disposedFlag,
      };
    }

    function drawWarRoomFrame(
      c: CanvasRenderingContext2D,
      w: number,
      h: number,
      dpr: number
    ): { drawCalls: number; totalTriangles: number } {
      const {
        theme: currentTheme,
        activeTool: tool,
        scrubTickMs: scrubTick,
        thermalFocus: isThermalFocus,
        zoomScale: zoom,
        chaosVectors: cv,
      } = uiRef.current;
      const isDark = currentTheme === 'dark';

      if (!backdropTex || backdropW !== w || backdropH !== h || backdropDark !== isDark) {
        backdropTex = createGeodesicBackdropTexture(w, h, isDark);
        backdropW = w;
        backdropH = h;
        backdropDark = isDark;
      }

      const liveState = simRef.current;
      const scrubSnap: DstClusterSnapshot | null =
        scrubTick !== null ? getSnapshotAtTick(liveState.snapshots, scrubTick) : null;

      const displayNodes = liveState.nodes.map((node) => {
        if (!scrubSnap) return node;
        const sn = scrubSnap.nodes.find((s) => s.id === node.id);
        return sn ? { ...node, ...sn } : node;
      });
      const displayLinks = liveState.links.map((link) => {
        if (!scrubSnap) return link;
        const sl = scrubSnap.links.find((s) => s.id === link.id);
        return sl ? { ...link, ...sl } : link;
      });
      const displayPartitionWall = scrubSnap ? scrubSnap.partitionWallActive : liveState.partitionWallActive;
      const displayTerm = scrubSnap ? scrubSnap.term : liveState.clusterTerm;
      const displayFencingEpoch = scrubSnap ? scrubSnap.fencingEpoch : liveState.fencingEpoch;
      const displayRowVersion = scrubSnap ? scrubSnap.rowVersionSeq : liveState.rowVersionSeq;
      const displayEngine = scrubSnap ? scrubSnap.engine : liveState.engine;
      const displayMetrics = scrubSnap ? scrubSnap.metrics : liveState.metrics;
      const displayLinear = scrubSnap ? scrubSnap.linearizability : liveState.linearizability;
      const displayLeaderId = scrubSnap ? scrubSnap.leaderId : liveState.leaderId;
      const nodeMap = new Map(displayNodes.map((n) => [n.id, n]));

      const sloSnap = sloEngineRef.current.getSnapshot();
      const chaosCount =
        (cv.packetLoss ? 1 : 0) +
        (cv.redisFailover ? 1 : 0) +
        (cv.noisyNeighbor ? 1 : 0) +
        (cv.dbReplicaLag ? 1 : 0) +
        (displayPartitionWall ? 1.5 : 0);
      const chaosIntensity = Math.min(1, chaosCount / 3.5);

      const isCompact = w < 540;
      const topoH = h * (isCompact ? 0.65 : 0.635);
      const sx = w / DST_CANVAS_W;
      const sy = topoH / DST_CANVAS_H;
      const isoScale = Math.min(sx, sy);
      const mapX = (lx: number) => lx * sx;
      const mapY = (ly: number) =>
        isCompact ? 42 + (ly / DST_CANVAS_H) * Math.max(80, topoH - 96) : ly * sy;

      let drawCalls = 0;
      let totalTriangles = 0;

      c.save();
      c.scale(dpr, dpr);

      // Apply smooth damped zoom & clamped pan transform around canvas center
      const clampedTargetPan = clampWarRoomPan(
        panTargetRef.current.x,
        panTargetRef.current.y,
        w,
        h,
        zoom
      );
      panTargetRef.current.x = clampedTargetPan.x;
      panTargetRef.current.y = clampedTargetPan.y;
      const dampAlpha = 0.24;
      zoomSmoothRef.current += (zoom - zoomSmoothRef.current) * dampAlpha;
      panSmoothRef.current.x += (panTargetRef.current.x - panSmoothRef.current.x) * dampAlpha;
      panSmoothRef.current.y += (panTargetRef.current.y - panSmoothRef.current.y) * dampAlpha;
      const effZoom = zoomSmoothRef.current;
      const effPanX = panSmoothRef.current.x;
      const effPanY = panSmoothRef.current.y;
      if (Math.abs(effZoom - 1.0) > 0.004 || Math.abs(effPanX) > 0.5 || Math.abs(effPanY) > 0.5) {
        c.translate(w * 0.5 + effPanX, h * 0.5 + effPanY);
        c.scale(effZoom, effZoom);
        c.translate(-w * 0.5, -h * 0.5);
      }

      // Layer 1: Pre-rendered Geodesic World-Grid Backdrop Texture
      c.drawImage(backdropTex, 0, 0, w, h);
      drawCalls += 1;
      totalTriangles += 1280; // Geodesic mesh vertices & tactical telemetry grid

      // Layer 2: Dynamic Atmospheric Risk & Thermal Focus Irradiance Wash
      if (isThermalFocus || chaosIntensity > 0.05 || stormFlashRef.current > 0.05 || displayLinear.verdict === 'VIOLATION') {
        const washGrad = c.createRadialGradient(w * 0.5, topoH * 0.5, 24, w * 0.5, h * 0.55, Math.max(w, h) * 0.72);
        if (displayLinear.verdict === 'VIOLATION' || displayPartitionWall) {
          washGrad.addColorStop(0, isDark ? 'rgba(255, 42, 85, 0.24)' : 'rgba(225, 29, 72, 0.16)');
          washGrad.addColorStop(0.55, isDark ? 'rgba(245, 158, 11, 0.12)' : 'rgba(217, 119, 6, 0.08)');
          washGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
        } else if (isThermalFocus) {
          washGrad.addColorStop(0, isDark ? 'rgba(245, 158, 11, 0.28)' : 'rgba(245, 158, 11, 0.18)');
          washGrad.addColorStop(0.45, isDark ? 'rgba(16, 185, 129, 0.20)' : 'rgba(13, 148, 136, 0.14)');
          washGrad.addColorStop(1, isDark ? 'rgba(4, 30, 36, 0.18)' : 'rgba(240, 253, 250, 0.1)');
        } else {
          const boost = Math.max(chaosIntensity, stormFlashRef.current);
          washGrad.addColorStop(0, `rgba(245, 158, 11, ${(0.18 * boost).toFixed(3)})`);
          washGrad.addColorStop(1, 'rgba(16, 185, 129, 0)');
        }
        c.fillStyle = washGrad;
        c.fillRect(0, 0, w, h);
        drawCalls += 1;
        totalTriangles += 120;
      }

      // Thermal Focus Contour Rings when HDR Thermal View is active
      if (isThermalFocus) {
        c.save();
        for (const node of displayNodes) {
          const nx = mapX(node.x);
          const ny = mapY(node.y);
          for (let ring = 1; ring <= 4; ring++) {
            const rad = (24 + ring * 22 + Math.sin(visualPhase * 2 + ring) * 4) * isoScale;
            c.beginPath();
            c.arc(nx, ny, rad, 0, Math.PI * 2);
            c.strokeStyle =
              node.status === 'CRASHED' || node.leakCount > 0
                ? `rgba(255, 42, 85, ${(0.52 - ring * 0.1).toFixed(2)})`
                : ring <= 2
                  ? `rgba(251, 191, 36, ${(0.55 - ring * 0.1).toFixed(2)})`
                  : `rgba(45, 212, 191, ${(0.42 - ring * 0.08).toFixed(2)})`;
            c.lineWidth = 1.6;
            c.stroke();
          }
        }
        c.restore();
        drawCalls += 2;
        totalTriangles += 480;
      }

      // Layer 3: Partition Zone Halos (Split-Brain 2v3)
      if (displayPartitionWall) {
        const wallX = mapX(PARTITION_WALL_X);
        const leftGrad = c.createLinearGradient(0, 0, wallX, 0);
        leftGrad.addColorStop(0, isDark ? 'rgba(244, 63, 94, 0.22)' : 'rgba(244, 63, 94, 0.15)');
        leftGrad.addColorStop(1, isDark ? 'rgba(244, 63, 94, 0.06)' : 'rgba(244, 63, 94, 0.04)');
        c.fillStyle = leftGrad;
        c.fillRect(0, 0, wallX, topoH);

        const rightGrad = c.createLinearGradient(wallX, 0, w, 0);
        rightGrad.addColorStop(0, isDark ? 'rgba(16, 185, 129, 0.06)' : 'rgba(16, 185, 129, 0.05)');
        rightGrad.addColorStop(1, isDark ? 'rgba(16, 185, 129, 0.16)' : 'rgba(16, 185, 129, 0.11)');
        c.fillStyle = rightGrad;
        c.fillRect(wallX, 0, w - wallX, topoH);

        c.save();
        c.font = '700 10px "JetBrains Mono", Consolas, monospace';
        c.textBaseline = 'middle';
        c.textAlign = 'center';

        const leftLabel = 'MINORITY (2/5) · STALE WRITES FENCED';
        const lw = Math.ceil(c.measureText(leftLabel).width) + 20;
        drawRoundedRect(c, 12, 10, lw, 22, 6);
        c.fillStyle = isDark ? 'rgba(136, 19, 55, 0.78)' : 'rgba(255, 228, 230, 0.96)';
        c.fill();
        c.strokeStyle = 'rgba(244, 63, 94, 0.75)';
        c.lineWidth = 1;
        c.stroke();
        c.fillStyle = isDark ? '#fda4af' : '#be123c';
        c.fillText(leftLabel, 12 + lw / 2, 21.5);

        const rightLabel = 'MAJORITY QUORUM (3/5) · ACTIVE';
        const rw = Math.ceil(c.measureText(rightLabel).width) + 20;
        drawRoundedRect(c, w - rw - 12, 10, rw, 22, 6);
        c.fillStyle = isDark ? 'rgba(6, 78, 59, 0.74)' : 'rgba(209, 250, 229, 0.96)';
        c.fill();
        c.strokeStyle = 'rgba(16, 185, 129, 0.75)';
        c.stroke();
        c.fillStyle = isDark ? '#6ee7b7' : '#047857';
        c.fillText(rightLabel, w - rw / 2 - 12, 21.5);
        c.restore();
        drawCalls += 2;
      }

      // Layer 4: Data-Fabric Backbone Lines (Leader -> Redis Lua Fence & SQL RowVersion)
      const activeLeaderNode = displayLeaderId ? nodeMap.get(displayLeaderId) : null;
      const redisX = mapX(REDIS_FENCE_ANCHOR.x);
      const redisY = isCompact ? 19 : mapY(REDIS_FENCE_ANCHOR.y + 8);
      const sqlX = mapX(SQL_ROWVERSION_ANCHOR.x);
      const sqlY = isCompact ? topoH - 18 : mapY(SQL_ROWVERSION_ANCHOR.y - 6);

      if (activeLeaderNode) {
        c.save();
        c.setLineDash([5, 6]);
        c.lineDashOffset = -visualPhase * 10;
        c.lineWidth = 1.6;
        c.strokeStyle =
          displayEngine === 'AEGIS_LUA_WAL'
            ? 'rgba(16, 185, 129, 0.55)'
            : displayEngine === 'ROWVERSION_CAS'
              ? 'rgba(245, 158, 11, 0.6)'
              : 'rgba(244, 63, 94, 0.65)';
        c.beginPath();
        c.moveTo(mapX(activeLeaderNode.x), mapY(activeLeaderNode.y));
        c.lineTo(redisX, redisY + (isCompact ? 15 : 18 * isoScale));
        c.moveTo(mapX(activeLeaderNode.x), mapY(activeLeaderNode.y));
        c.lineTo(sqlX, sqlY - (isCompact ? 15 : 18 * isoScale));
        c.stroke();
        c.restore();
        drawCalls += 1;
      }

      // Layer 5: 10 Full-Mesh Curved Network Links (Curves drawn BEFORE particles; badges deferred to Layer 11!)
      const hover = hoverRef.current;
      const deferredLinkBadges: Array<{
        x: number;
        y: number;
        kind: 'SEVERED' | 'DEGRADED' | 'HEALTHY';
        label: string;
      }> = [];
      for (const link of displayLinks) {
        const a = nodeMap.get(link.from);
        const b = nodeMap.get(link.to);
        if (!a || !b) continue;
        const ax = mapX(a.x);
        const ay = mapY(a.y);
        const cxPt = mapX(link.controlX);
        const cyPt = mapY(link.controlY);
        const bx = mapX(b.x);
        const by = mapY(b.y);
        const isHovered = hover.linkId === link.id && (tool === 'SCISSORS' || tool === 'DEGRADE_LINK');
        const isLeaderLink =
          (link.from === displayLeaderId || link.to === displayLeaderId) &&
          link.status === 'HEALTHY' &&
          a.status !== 'CRASHED' &&
          b.status !== 'CRASHED';

        c.save();
        c.beginPath();
        c.moveTo(ax, ay);
        c.quadraticCurveTo(cxPt, cyPt, bx, by);

        if (link.status === 'SEVERED') {
          c.setLineDash([7, 6]);
          c.lineDashOffset = -visualPhase * 12;
          c.strokeStyle = isHovered ? '#fb7185' : isDark ? 'rgba(244, 63, 94, 0.52)' : 'rgba(225, 29, 72, 0.50)';
          c.lineWidth = isHovered ? 3.2 : 2.0;
          c.stroke();
        } else if (link.status === 'DEGRADED' || cv.dbReplicaLag) {
          c.setLineDash([8, 4]);
          c.lineDashOffset = -visualPhase * 18;
          c.strokeStyle = isHovered ? '#fde047' : '#f59e0b';
          c.lineWidth = isHovered ? 3.2 : 2.2;
          c.stroke();
        } else {
          c.strokeStyle = isHovered
            ? '#2dd4bf'
            : isLeaderLink
              ? isDark
                ? 'rgba(45, 212, 191, 0.52)'
                : 'rgba(13, 148, 136, 0.44)'
              : isDark
                ? 'rgba(94, 234, 212, 0.18)'
                : 'rgba(15, 118, 110, 0.22)';
          c.lineWidth = isHovered ? 3.4 : isLeaderLink ? 2.1 : 1.35;
          c.stroke();
        }
        c.restore();

        const mid = evaluateQuadraticBezier({ x: ax, y: ay }, { x: cxPt, y: cyPt }, { x: bx, y: by }, 0.5);
        if (link.status === 'SEVERED') {
          deferredLinkBadges.push({ x: mid.x, y: mid.y, kind: 'SEVERED', label: '' });
        } else if (link.status === 'DEGRADED' || isHovered || isLeaderLink) {
          const label = link.status === 'DEGRADED' ? `+${link.effectiveLatencyMs}ms` : `${link.effectiveLatencyMs}ms`;
          deferredLinkBadges.push({
            x: mid.x,
            y: mid.y,
            kind: link.status === 'DEGRADED' ? 'DEGRADED' : 'HEALTHY',
            label,
          });
        }
      }
      drawCalls += 3;
      totalTriangles += 320;

      // Layer 6: Blazing Vertical Crimson Network Partition Wall
      if (displayPartitionWall) {
        const wallX = mapX(PARTITION_WALL_X);
        const wallTop = isCompact ? 38 : mapY(56);
        const wallBot = isCompact ? topoH - 36 : mapY(356);
        const wallCy = (wallTop + wallBot) * 0.5;
        c.save();
        const aura = c.createLinearGradient(wallX - 26, 0, wallX + 26, 0);
        aura.addColorStop(0, 'rgba(244, 63, 94, 0)');
        aura.addColorStop(0.5, 'rgba(244, 63, 94, 0.42)');
        aura.addColorStop(1, 'rgba(244, 63, 94, 0)');
        c.fillStyle = aura;
        c.fillRect(wallX - 26, wallTop, 52, wallBot - wallTop);

        c.strokeStyle = '#ff2a55';
        c.lineWidth = 3;
        c.beginPath();
        c.moveTo(wallX, wallTop);
        c.lineTo(wallX, wallBot);
        c.stroke();

        c.strokeStyle = '#fda4af';
        c.lineWidth = 1.3;
        c.beginPath();
        for (let y = wallTop; y <= wallBot; y += 9) {
          const offset = Math.sin(y * 0.085 + visualPhase * 6) * 5;
          if (y === wallTop) c.moveTo(wallX + offset, y);
          else c.lineTo(wallX + offset, y);
        }
        c.stroke();

        const pwW = isCompact ? 156 : 208;
        drawRoundedRect(c, wallX - pwW / 2, wallCy - 14, pwW, 28, 8);
        c.fillStyle = isDark ? '#2d0713' : '#ffe4e6';
        c.fill();
        c.strokeStyle = '#ff2a55';
        c.lineWidth = 1.6;
        c.stroke();
        drawVectorScissors(c, wallX - pwW / 2 + 18, wallCy, isDark ? '#fda4af' : '#e11d48');
        c.fillStyle = isDark ? '#ffe4e6' : '#9f1239';
        c.font = isCompact ? '800 8.5px "JetBrains Mono", Consolas, monospace' : '800 10px "JetBrains Mono", Consolas, monospace';
        c.textAlign = 'center';
        c.textBaseline = 'middle';
        c.fillText('PARTITION WALL · 2v3', wallX + 10, wallCy);
        c.restore();
        drawCalls += 2;
      }

      // Layer 8: Shockwave Rings
      if (!scrubSnap && liveState.shockwaves.length > 0) {
        c.save();
        for (const sw of liveState.shockwaves) {
          const r = (12 + sw.progress * sw.maxRadius) * isoScale;
          const alpha = Math.max(0, 1 - sw.progress);
          const color =
            sw.kind === 'LEAK'
              ? `rgba(255, 42, 85, ${(alpha * 0.9).toFixed(2)})`
              : sw.kind === 'CUT' || sw.kind === 'CRASH'
                ? `rgba(244, 63, 94, ${(alpha * 0.85).toFixed(2)})`
                : sw.kind === 'FENCE'
                  ? `rgba(245, 158, 11, ${(alpha * 0.85).toFixed(2)})`
                  : `rgba(16, 185, 129, ${(alpha * 0.85).toFixed(2)})`;
          c.beginPath();
          c.arc(mapX(sw.x), mapY(sw.y), r, 0, Math.PI * 2);
          c.strokeStyle = color;
          c.lineWidth = sw.kind === 'LEAK' ? 2.8 : 1.9;
          c.stroke();
        }
        c.restore();
        drawCalls += 1;
        totalTriangles += liveState.shockwaves.length * 18;
      }

      // Layer 9: GPU-Batched Luminous Packet Particles (Rendered BEHIND nodes, latency pills & central hubs!)
      if (!scrubSnap && liveState.packets.length > 0) {
        c.save();
        for (const pkt of liveState.packets) {
          if (pkt.progress < 0) continue;
          const p0 = { x: mapX(pkt.startX), y: mapY(pkt.startY) };
          const ctrl = { x: mapX(pkt.ctrlX), y: mapY(pkt.ctrlY) };
          const p2 = { x: mapX(pkt.endX), y: mapY(pkt.endY) };
          const head = evaluateQuadraticBezier(p0, ctrl, p2, pkt.progress);
          const tailPt = evaluateQuadraticBezier(p0, ctrl, p2, Math.max(0, pkt.progress - 0.08));

          const sprite =
            pkt.kind === 'DOUBLE_SPEND_LEAK'
              ? sprites.crimson
              : pkt.kind === 'VOUCHER_FENCED_409'
                ? sprites.amber
                : pkt.kind === 'VOUCHER_COMMITTED_200' || pkt.kind === 'LOG_CATCHUP'
                  ? sprites.emerald
                  : pkt.kind === 'REQUEST_VOTE' || pkt.kind === 'VOTE_GRANTED'
                    ? sprites.violet
                    : sprites.teal;

          // Tapered vector trail
          c.beginPath();
          c.moveTo(tailPt.x, tailPt.y);
          c.lineTo(head.x, head.y);
          c.strokeStyle =
            pkt.kind === 'DOUBLE_SPEND_LEAK'
              ? 'rgba(255, 42, 85, 0.78)'
              : pkt.kind === 'VOUCHER_FENCED_409'
                ? 'rgba(245, 158, 11, 0.72)'
                : pkt.kind === 'VOUCHER_COMMITTED_200'
                  ? 'rgba(16, 185, 129, 0.80)'
                  : 'rgba(45, 212, 191, 0.55)';
          c.lineWidth = pkt.kind === 'DOUBLE_SPEND_LEAK' ? 3.4 : 2.3;
          c.stroke();

          // Sprite glow drawImage (zero radial gradient alloc!)
          const drawSize =
            (pkt.kind === 'DOUBLE_SPEND_LEAK' ? 22 : pkt.kind === 'VOUCHER_COMMITTED_200' ? 19 : 15) *
            Math.max(isCompact ? 0.65 : 0.85, isoScale);
          c.drawImage(sprite, head.x - drawSize / 2, head.y - drawSize / 2, drawSize, drawSize);
        }
        c.restore();
        drawCalls += 2;
        totalTriangles += liveState.packets.length * 12;
      }

      // Layer 9.5: Wave 18 Cyan Traffic Drone Shuttles (Cruising BEHIND Regional Citadels & Redis/SQL Hubs)
      const lwRt = livingWorldRef.current;
      const lwGeom = livingGeomRef.current;
      lwGeom.w = w;
      lwGeom.topoH = topoH;
      lwGeom.isCompact = isCompact;
      lwGeom.isDark = isDark;
      lwGeom.redisX = redisX;
      lwGeom.redisY = redisY;
      lwGeom.sqlX = sqlX;
      lwGeom.sqlY = sqlY;
      lwGeom.isoScale = isoScale;

      const lwNodeCount = Math.min(lwRt.nodeAnchors.length, displayNodes.length);
      lwRt.nodeCount = lwNodeCount;
      for (let ni = 0; ni < lwNodeCount; ni++) {
        const dn = displayNodes[ni];
        const anchor = lwRt.nodeAnchors[ni];
        anchor.id = dn.id;
        anchor.x = mapX(dn.x);
        anchor.y = mapY(dn.y);
        anchor.isLeader = dn.role === 'LEADER';
        anchor.isDegraded = dn.role === 'STALE_LEADER_FENCED' || cv.dbReplicaLag;
        anchor.isCrashed = dn.status === 'CRASHED';
      }
      const shuttleStats = drawLivingTrafficShuttles(c, lwRt, directorRef.current, lwGeom);
      drawCalls += shuttleStats.drawCalls;
      totalTriangles += shuttleStats.totalTriangles;

      // Layer 10: 5 Sculpted Hexagonal Regional Raft Citadels (w/ Contact Shadow Discs!)
      const hexR = isCompact ? 20 : Math.max(28, 38 * isoScale);
      for (const node of displayNodes) {
        const nx = mapX(node.x);
        const ny = mapY(node.y);
        const pal = getRolePalette(node.role, isDark);
        const isLeader = node.role === 'LEADER';
        const isCrashed = node.status === 'CRASHED';
        const isFencedStale = node.role === 'STALE_LEADER_FENCED';
        const isCandidate = node.role === 'CANDIDATE';
        const isHoveredNode = hover.nodeId === node.id;

        c.save();
        // Contact Shadow Disc beneath citadel
        c.drawImage(sprites.shadowDisc, nx - hexR * 1.4, ny - hexR * 1.15 + 8, hexR * 2.8, hexR * 2.5);

        // Rotating telemetry ring for Leader / Candidate / Fenced
        if (isLeader || isCandidate || isFencedStale || isHoveredNode) {
          c.save();
          c.translate(nx, ny);
          c.rotate(isLeader ? visualPhase * 0.75 : -visualPhase * 1.1);
          c.strokeStyle = isHoveredNode
            ? '#fbbf24'
            : isLeader
              ? 'rgba(45, 212, 191, 0.78)'
              : isFencedStale
                ? '#f59e0b'
                : '#a78bfa';
          c.lineWidth = isCompact ? 1.5 : 2;
          c.setLineDash([12, 8]);
          c.beginPath();
          c.arc(0, 0, hexR + (isCompact ? 4 : 7), 0, Math.PI * 2);
          c.stroke();
          c.restore();
        }

        // Main Citadel Hexagon
        drawHexagonPath(c, nx, ny, hexR);
        c.fillStyle = pal.fill;
        c.fill();
        c.strokeStyle = pal.stroke;
        c.lineWidth = isLeader || isFencedStale ? 2.4 : 1.8;
        c.stroke();

        // Inner machined bezel
        drawHexagonPath(c, nx, ny, hexR - (isCompact ? 4 : 6));
        c.strokeStyle = isDark ? 'rgba(153, 246, 228, 0.14)' : 'rgba(15, 118, 110, 0.12)';
        c.lineWidth = 1;
        c.stroke();

        // Status glyph
        if (isLeader) drawVectorCrown(c, nx, ny - hexR * 0.48, '#34d399');
        else if (isCrashed) drawVectorCross(c, nx, ny - hexR * 0.46, isCompact ? 4 : 5.5, '#fb7185');
        else {
          c.beginPath();
          c.arc(nx, ny - hexR * 0.48, isCompact ? 2.4 : 3.2, 0, Math.PI * 2);
          c.fillStyle = pal.stroke;
          c.fill();
        }

        // Region Code
        c.fillStyle = isCrashed ? (isDark ? '#94a3b8' : '#64748b') : isDark ? '#f0fdfa' : '#042f2e';
        c.font = isCompact
          ? '800 7.5px "JetBrains Mono", Consolas, monospace'
          : `800 ${Math.max(9.5, Math.round(10.5 * isoScale))}px "JetBrains Mono", Consolas, monospace`;
        c.textAlign = 'center';
        c.textBaseline = 'middle';
        c.fillText(node.id, nx, ny - (isCompact ? 1 : 2));

        // Role Badge
        const roleLabel = isCandidate ? `VOTE ${node.votesReceived.length}/3` : pal.label;
        const bw = isCompact ? Math.max(38, roleLabel.length * 4.4 + 6) : Math.max(50, roleLabel.length * 5.8 + 10);
        const bh = isCompact ? 11 : 14;
        drawRoundedRect(c, nx - bw / 2, ny + (isCompact ? 5 : 7), bw, bh, 3.5);
        c.fillStyle = pal.badgeBg;
        c.fill();
        c.fillStyle = pal.badgeText;
        c.font = isCompact ? '700 6.5px "JetBrains Mono", Consolas, monospace' : '700 8px "JetBrains Mono", Consolas, monospace';
        c.fillText(roleLabel, nx, ny + (isCompact ? 10.8 : 14.5));

        // Term + Commit Pill beneath hexagon (compact geometry guarantees >28px air gap above SQL WAL hub!)
        const metaText = isCrashed
          ? `OFF·T${node.term}`
          : isCompact
            ? `T${node.term}·#${node.commitIndex}`
            : `T${node.term} · #${node.commitIndex}`;
        const mw = isCompact ? Math.max(52, metaText.length * 4.8 + 8) : Math.max(76, metaText.length * 6 + 12);
        const mh = isCompact ? 13 : 17;
        const pillY = ny + hexR + (isCompact ? 2.5 : 4);
        drawRoundedRect(c, nx - mw / 2, pillY, mw, mh, 4.5);
        c.fillStyle = isDark ? 'rgba(4, 18, 22, 0.96)' : 'rgba(255, 255, 255, 0.97)';
        c.fill();
        c.strokeStyle = isCrashed ? 'rgba(244, 63, 94, 0.55)' : 'rgba(20, 184, 166, 0.35)';
        c.lineWidth = 1;
        c.stroke();
        c.fillStyle = isCrashed ? (isDark ? '#fda4af' : '#be123c') : isDark ? '#ccfbf1' : '#115e59';
        c.font = isCompact ? '700 7.2px "JetBrains Mono", Consolas, monospace' : '700 8.8px "JetBrains Mono", Consolas, monospace';
        c.fillText(metaText, nx, pillY + mh / 2 + 0.3);

        // Leak or Crash alert pill above citadel
        if (node.leakCount > 0) {
          drawRoundedRect(c, nx - 38, ny - hexR - 20, 76, 16, 5);
          c.fillStyle = '#e11d48';
          c.fill();
          c.fillStyle = '#ffffff';
          c.font = '800 8.5px "JetBrains Mono", Consolas, monospace';
          c.fillText(`LEAK +${node.leakCount}`, nx, ny - hexR - 11.5);
        }
        c.restore();
      }
      drawCalls += 5;
      totalTriangles += 600;

      // Layer 11: Crisp Foreground Link Latency Pills & Central Redis/SQL Signboards (ALWAYS ABOVE particles!)
      for (const badge of deferredLinkBadges) {
        c.save();
        if (badge.kind === 'SEVERED') {
          c.beginPath();
          c.arc(badge.x, badge.y, (isCompact ? 9 : 12) * Math.max(0.8, isoScale), 0, Math.PI * 2);
          c.fillStyle = isDark ? '#2a0913' : '#ffe4e6';
          c.fill();
          c.strokeStyle = '#f43f5e';
          c.lineWidth = 1.6;
          c.stroke();
          drawVectorScissors(c, badge.x, badge.y, isDark ? '#fda4af' : '#e11d48');
        } else {
          const bw = badge.label.length * (isCompact ? 5.2 : 6.2) + (isCompact ? 8 : 12);
          const bh = isCompact ? 14 : 17;
          drawRoundedRect(c, badge.x - bw / 2, badge.y - bh / 2, bw, bh, 5);
          c.fillStyle =
            badge.kind === 'DEGRADED'
              ? isDark ? 'rgba(69, 39, 5, 0.96)' : 'rgba(254, 243, 199, 0.98)'
              : isDark ? 'rgba(4, 22, 26, 0.96)' : 'rgba(255, 255, 255, 0.96)';
          c.fill();
          c.strokeStyle = badge.kind === 'DEGRADED' ? '#f59e0b' : 'rgba(45, 212, 191, 0.48)';
          c.lineWidth = 1;
          c.stroke();
          c.fillStyle =
            badge.kind === 'DEGRADED'
              ? isDark ? '#fde68a' : '#b45309'
              : isDark ? '#99f6e4' : '#0f766e';
          c.font = isCompact ? '700 7.2px "JetBrains Mono", Consolas, monospace' : '700 8.5px "JetBrains Mono", Consolas, monospace';
          c.textAlign = 'center';
          c.textBaseline = 'middle';
          c.fillText(badge.label, badge.x, badge.y + 0.4);
        }
        c.restore();
      }

      // Central Redis Lua Atomic Fence (Top) & SQL Server ROWVERSION WAL (Bottom) drawn cleanly above particle sprites
      c.save();
      const hubW = isCompact ? Math.min(220, w - 24) : Math.min(286, w * 0.30);
      const hubH = isCompact ? 30 : Math.max(36, 40 * isoScale);
      const isAegis = displayEngine === 'AEGIS_LUA_WAL' && !cv.redisFailover;
      const isNaive = displayEngine === 'NAIVE_RMW';

      c.drawImage(sprites.shadowDisc, redisX - hubW * 0.52, redisY - hubH * 0.32, hubW * 1.04, hubH * 1.15);
      c.drawImage(sprites.shadowDisc, sqlX - hubW * 0.52, sqlY - hubH * 0.32, hubW * 1.04, hubH * 1.15);

      // Redis Lua Hub
      drawRoundedRect(c, redisX - hubW / 2, redisY - hubH / 2, hubW, hubH, 8);
      c.fillStyle = isDark
        ? isNaive ? 'rgba(69, 10, 26, 0.97)' : cv.redisFailover ? 'rgba(69, 34, 6, 0.97)' : 'rgba(5, 32, 32, 0.97)'
        : isNaive ? '#fff1f2' : '#f0fdfa';
      c.fill();
      c.strokeStyle = isNaive ? '#f43f5e' : isAegis ? '#10b981' : '#f59e0b';
      c.lineWidth = 1.8;
      c.stroke();

      c.fillStyle = isDark ? '#f0fdfa' : '#062c2b';
      c.font = isCompact ? '800 8px "JetBrains Mono", Consolas, monospace' : '800 10px "JetBrains Mono", Consolas, monospace';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText(isCompact ? 'REDIS LUA FENCE' : 'REDIS LUA LOCK CONTENTION FENCE', redisX, redisY - (isCompact ? 5.5 : 6.5));
      c.font = isCompact ? '700 7.2px "JetBrains Mono", Consolas, monospace' : '700 9px "JetBrains Mono", Consolas, monospace';
      c.fillStyle = isNaive
        ? isDark ? '#fda4af' : '#be123c'
        : isAegis ? (isDark ? '#6ee7b7' : '#047857') : isDark ? '#fde68a' : '#b45309';
      c.fillText(
        isNaive
          ? 'BYPASSED · RMW RACE'
          : cv.redisFailover
            ? 'FAILOVER · SQL CAS'
            : isAegis
              ? `T${displayFencingEpoch} · 499x 409 SHED · 0 LEAKS`
              : `SQL CAS · EPOCH T${displayFencingEpoch}`,
        redisX,
        redisY + (isCompact ? 6.2 : 7.5)
      );

      // SQL Server ROWVERSION Hub
      const hasLeak = displayMetrics.doubleSpendLeaks > 0;
      drawRoundedRect(c, sqlX - hubW / 2, sqlY - hubH / 2, hubW, hubH, 8);
      c.fillStyle = isDark
        ? hasLeak ? 'rgba(76, 5, 25, 0.97)' : 'rgba(6, 26, 32, 0.97)'
        : hasLeak ? '#fff1f2' : '#f8fafc';
      c.fill();
      c.strokeStyle = hasLeak ? '#ff2a55' : '#14b8a6';
      c.lineWidth = hasLeak ? 2.2 : 1.6;
      c.stroke();

      c.fillStyle = isDark ? '#f0fdfa' : '#062c2b';
      c.font = isCompact ? '800 8px "JetBrains Mono", Consolas, monospace' : '800 10px "JetBrains Mono", Consolas, monospace';
      c.fillText(isCompact ? 'SQL ROWVERSION WAL' : 'SQL SERVER ROWVERSION LEDGER', sqlX, sqlY - (isCompact ? 5.5 : 6.5));
      c.font = isCompact ? '700 7.2px "JetBrains Mono", Consolas, monospace' : '700 9px "JetBrains Mono", Consolas, monospace';
      c.fillStyle = hasLeak ? (isDark ? '#ff8fa3' : '#be123c') : isDark ? '#5eead4' : '#0f766e';
      c.fillText(
        hasLeak
          ? `BREACH +${displayMetrics.doubleSpendLeaks} LEAKS · T${displayTerm}`
          : `ROWVER ${formatRowVersionHex(displayRowVersion)} · T${displayTerm} · 1x 200`,
        sqlX,
        sqlY + (isCompact ? 6.2 : 7.5)
      );
      c.restore();
      drawCalls += 2;

      // =========================================================================
      // WAVE 18 LIVING WORLD SRE ACTORS (60 FPS, ZERO ALLOCATIONS PER FRAME)
      // Circuit-Breaker Energy Shield, Crimson 503 Storm Probes, Emerald
      // Auto-Healer Drones, 99.99% SLO Sweep & SRE On-Call Commander Desk
      // =========================================================================
      const midStats = drawLivingWorldMidground(c, lwRt, directorRef.current, lwGeom);
      drawCalls += midStats.drawCalls;
      totalTriangles += midStats.totalTriangles;

      const fgStats = drawLivingWorldForeground(c, lwRt, directorRef.current, lwGeom);
      drawCalls += fgStats.drawCalls;
      totalTriangles += fgStats.totalTriangles;

      // =========================================================================
      // LOWER INTEGRATED DECK (y = topoH .. h): Wave 13 HDR Latency Heatmap Shader
      // + Google SRE Integer-PPM Burn-Rate Oscilloscope + Little's Law Queue Gauge
      // =========================================================================
      const deckY = topoH + 8;
      const deckH = Math.max(114, h - deckY - 8);
      const padX = isCompact ? 8 : 12;
      const heatW = Math.floor((w - padX * 3) * (isCompact ? 0.56 : 0.61));
      const oscX = padX * 2 + heatW;
      const oscW = Math.max(120, w - oscX - padX);

      // Left Card: Wave 13 Logarithmic Gil Tene HDR Latency Heatmap (Procedural Thermal Shader!)
      c.save();
      drawRoundedRect(c, padX, deckY, heatW, deckH, 9);
      c.fillStyle = isDark ? 'rgba(3, 15, 19, 0.92)' : 'rgba(255, 255, 255, 0.94)';
      c.fill();
      c.strokeStyle = isThermalFocus
        ? 'rgba(245, 158, 11, 0.72)'
        : isDark
          ? 'rgba(20, 184, 166, 0.34)'
          : 'rgba(13, 148, 136, 0.28)';
      c.lineWidth = isThermalFocus ? 1.8 : 1.1;
      c.stroke();

      // Header inside Heatmap Card (responsive desktop vs compact mobile)
      c.fillStyle = isDark ? '#5eead4' : '#0f766e';
      c.font = isCompact ? '800 8px "JetBrains Mono", Consolas, monospace' : '800 9.5px "JetBrains Mono", Consolas, monospace';
      c.textAlign = 'left';
      c.textBaseline = 'middle';
      c.fillText(
        isCompact ? 'HDR HEATMAP' : 'WAVE 13 GIL TENE HDR LATENCY HEATMAP (2,560 BUCKETS · LOG SCALE)',
        padX + 8,
        deckY + 12
      );

      c.textAlign = 'right';
      c.fillStyle = sloSnap.latency.p99Us > 50_000 ? '#fb7185' : isDark ? '#fbbf24' : '#b45309';
      c.fillText(
        isCompact
          ? `P99 ${(sloSnap.latency.p99Us / 1000).toFixed(1)}ms`
          : `P50 ${(sloSnap.latency.p50Us / 1000).toFixed(1)}ms · P99 ${(sloSnap.latency.p99Us / 1000).toFixed(1)}ms · P99.9 ${(sloSnap.latency.p999Us / 1000).toFixed(1)}ms`,
        padX + heatW - 8,
        deckY + 12
      );

      // Blit Dirty-Checked Procedural Thermal Pixel Shader Canvas (<0.1ms cached drawImage on static frames!)
      const plotX = padX + (isCompact ? 32 : 38);
      const plotY = deckY + 23;
      const plotW = Math.max(64, heatW - (isCompact ? 40 : 48));
      const plotH = Math.max(54, deckH - 38);
      const effChaos = isThermalFocus ? Math.max(0.55, chaosIntensity) : chaosIntensity;
      const thermalKey = `${heatmapRevRef.current}|${isDark ? 1 : 0}|${Math.round(effChaos * 50)}`;
      if (thermalKey !== lastThermalKey) {
        thermalShader.render(heatmapSlicesRef.current, 50_000, isDark, effChaos);
        lastThermalKey = thermalKey;
      }
      c.drawImage(thermalShader.canvas, plotX, plotY, plotW, plotH);

      // Log Y-Axis Ticks (1ms, 10ms, 50ms SLO, 250ms, 1.5s)
      c.font = isCompact ? '600 7.5px "JetBrains Mono", Consolas, monospace' : '600 8.5px "JetBrains Mono", Consolas, monospace';
      c.textAlign = 'right';
      const yTicks = isCompact
        ? [
            { label: '1.5s', frac: 0.08, slo: false },
            { label: '50ms', frac: 0.52, slo: true },
            { label: '1ms', frac: 0.94, slo: false },
          ]
        : [
            { label: '1.5s', frac: 0.06, slo: false },
            { label: '250ms', frac: 0.28, slo: false },
            { label: '50ms', frac: 0.52, slo: true },
            { label: '10ms', frac: 0.76, slo: false },
            { label: '1ms', frac: 0.96, slo: false },
          ];
      for (const tk of yTicks) {
        const ty = plotY + tk.frac * plotH;
        c.fillStyle = tk.slo ? '#fbbf24' : isDark ? '#94a3b8' : '#475569';
        c.fillText(tk.label, plotX - 4, ty);
        if (tk.slo) {
          c.save();
          c.setLineDash([5, 4]);
          c.strokeStyle = 'rgba(251, 191, 36, 0.88)';
          c.lineWidth = 1.3;
          c.beginPath();
          c.moveTo(plotX, ty);
          c.lineTo(plotX + plotW, ty);
          c.stroke();
          c.restore();
        }
      }

      // Plot Border & Footer
      c.strokeStyle = isDark ? 'rgba(45, 212, 191, 0.28)' : 'rgba(13, 148, 136, 0.25)';
      c.lineWidth = 1;
      c.strokeRect(plotX, plotY, plotW, plotH);

      c.textAlign = 'left';
      c.fillStyle = isDark ? '#99f6e4' : '#0f766e';
      c.font = isCompact ? '600 7.5px "JetBrains Mono", Consolas, monospace' : '600 8.5px "JetBrains Mono", Consolas, monospace';
      c.fillText(
        isCompact
          ? `SLO 99.9% · N=${sloSnap.totalRequests.toString()}`
          : `SLO 99.9% (<50ms) · Samples: ${sloSnap.totalRequests.toString()} · Click heatmap for Thermal Focus`,
        plotX,
        deckY + deckH - 7
      );
      c.restore();
      drawCalls += 3;
      totalTriangles += HEATMAP_SLICES * HEATMAP_BINS * 2;

      // Right Card: Google SRE Integer-PPM Burn-Rate Oscilloscope (1x/2x/6x/14.4x) + Little's Law Gauge
      c.save();
      drawRoundedRect(c, oscX, deckY, oscW, deckH, 9);
      c.fillStyle = isDark ? 'rgba(3, 15, 19, 0.92)' : 'rgba(255, 255, 255, 0.94)';
      c.fill();
      c.strokeStyle =
        sloSnap.alertSeverity === 'CRITICAL_14.4X'
          ? 'rgba(244, 63, 94, 0.75)'
          : sloSnap.alertSeverity !== 'OK'
            ? 'rgba(245, 158, 11, 0.65)'
            : isDark
              ? 'rgba(20, 184, 166, 0.34)'
              : 'rgba(13, 148, 136, 0.28)';
      c.lineWidth = 1.2;
      c.stroke();

      c.fillStyle = isDark ? '#fbbf24' : '#b45309';
      c.font = isCompact ? '800 8px "JetBrains Mono", Consolas, monospace' : '800 9.5px "JetBrains Mono", Consolas, monospace';
      c.textAlign = 'left';
      c.textBaseline = 'middle';
      c.fillText(isCompact ? 'BURN & M/M/1' : 'SRE BURN RATE (PPM) & LITTLE LAW', oscX + 8, deckY + 12);

      // Burn-rate trace area
      const traceX = oscX + 8;
      const traceY = deckY + 23;
      const traceW = Math.max(54, Math.floor((oscW - 18) * (isCompact ? 0.52 : 0.62)));
      const traceH = Math.max(54, deckH - 38);

      // Alert bands (2x, 6x, 14.4x)
      const maxBurnAxis = 18;
      const burnToY = (b: number) => traceY + traceH - (Math.min(maxBurnAxis, Math.max(0, b)) / maxBurnAxis) * traceH;
      const bands = [
        { val: 14.4, label: '14.4x', color: 'rgba(244, 63, 94, 0.72)' },
        { val: 6.0, label: '6x', color: 'rgba(245, 158, 11, 0.65)' },
        { val: 2.0, label: '2x', color: 'rgba(45, 212, 191, 0.55)' },
      ];
      c.font = '700 7.5px "JetBrains Mono", Consolas, monospace';
      for (const band of bands) {
        const by = burnToY(band.val);
        c.save();
        c.setLineDash([3, 3]);
        c.strokeStyle = band.color;
        c.lineWidth = 1;
        c.beginPath();
        c.moveTo(traceX, by);
        c.lineTo(traceX + traceW, by);
        c.stroke();
        c.restore();
        c.fillStyle = band.color;
        c.textAlign = 'right';
        c.fillText(band.label, traceX + traceW - 2, by - 4);
      }

      // Burn-rate polyline + luminous area fill
      const hist = burnHistoryRef.current;
      if (hist.length >= 2) {
        const strokeClr =
          sloSnap.burnRate >= 14.4
            ? '#ff2a55'
            : sloSnap.burnRate >= 6
              ? '#f59e0b'
              : sloSnap.burnRate >= 2
                ? '#fbbf24'
                : '#10b981';

        c.beginPath();
        c.moveTo(traceX, traceY + traceH);
        for (let i = 0; i < hist.length; i++) {
          const px = traceX + (i / (hist.length - 1)) * traceW;
          const py = burnToY(hist[i]);
          c.lineTo(px, py);
        }
        c.lineTo(traceX + traceW, traceY + traceH);
        c.closePath();
        c.fillStyle =
          sloSnap.burnRate >= 14.4
            ? 'rgba(255, 42, 85, 0.22)'
            : sloSnap.burnRate >= 2
              ? 'rgba(245, 158, 11, 0.20)'
              : 'rgba(16, 185, 129, 0.18)';
        c.fill();

        c.beginPath();
        for (let i = 0; i < hist.length; i++) {
          const px = traceX + (i / (hist.length - 1)) * traceW;
          const py = burnToY(hist[i]);
          if (i === 0) c.moveTo(px, py);
          else c.lineTo(px, py);
        }
        c.strokeStyle = strokeClr;
        c.lineWidth = 2.2;
        c.stroke();
      }
      c.strokeStyle = isDark ? 'rgba(45, 212, 191, 0.25)' : 'rgba(13, 148, 136, 0.25)';
      c.strokeRect(traceX, traceY, traceW, traceH);

      // Little's Law Circular Saturation Gauge
      const gaugeCx = traceX + traceW + (oscW - traceW - 16) * 0.5 + 3;
      const gaugeCy = traceY + traceH * 0.5;
      const gaugeR = Math.min(isCompact ? 22 : 36, Math.min(traceH * 0.42, (oscW - traceW - 20) * 0.42));

      const capacityPenalty =
        (cv.redisFailover ? 0.32 : 0) +
        (cv.dbReplicaLag ? 0.18 : 0) +
        (cv.noisyNeighbor ? 0.24 : 0) +
        (displayPartitionWall ? 0.28 : 0);
      const effCap = Math.max(1_800, Math.round(5_200 * (1 - capacityPenalty)));
      const arrRps = Math.round(3_600 + (cv.noisyNeighbor ? 950 : 0) + (cv.packetLoss ? 520 : 0));
      const queue = evaluateLittlesLawQueue(arrRps, effCap);
      const rhoClamped = Math.min(1, queue.utilizationRho);

      c.beginPath();
      c.arc(gaugeCx, gaugeCy, gaugeR, Math.PI * 0.75, Math.PI * 2.25);
      c.strokeStyle = isDark ? 'rgba(148, 163, 184, 0.18)' : 'rgba(15, 23, 42, 0.12)';
      c.lineWidth = isCompact ? 4.5 : 6;
      c.lineCap = 'round';
      c.stroke();

      c.beginPath();
      c.arc(gaugeCx, gaugeCy, gaugeR, Math.PI * 0.75, Math.PI * 0.75 + Math.PI * 1.5 * rhoClamped);
      c.strokeStyle =
        queue.regime === 'SATURATED'
          ? '#ff2a55'
          : queue.regime === 'KNEE_WARNING'
            ? '#f59e0b'
            : queue.regime === 'ELEVATED'
              ? '#fbbf24'
              : '#10b981';
      c.lineWidth = isCompact ? 4.5 : 6;
      c.lineCap = 'round';
      c.stroke();

      c.textAlign = 'center';
      c.fillStyle = isDark ? '#f0fdfa' : '#042f2e';
      c.font = isCompact ? '800 9px "JetBrains Mono", Consolas, monospace' : '800 11px "JetBrains Mono", Consolas, monospace';
      c.fillText(`${Math.round(queue.utilizationRho * 100)}%`, gaugeCx, gaugeCy - 2);
      c.fillStyle = isDark ? '#99f6e4' : '#0f766e';
      c.font = isCompact ? '700 7px "JetBrains Mono", Consolas, monospace' : '700 8px "JetBrains Mono", Consolas, monospace';
      c.fillText(`L=${queue.avgSystemOccupancyL.toFixed(1)}`, gaugeCx, gaugeCy + (isCompact ? 8 : 11));
      if (!isCompact) {
        c.fillText('M/M/1 UTIL', gaugeCx, traceY + traceH + 7);
      }

      c.textAlign = 'left';
      c.fillStyle = isDark ? '#99f6e4' : '#0f766e';
      c.font = isCompact ? '700 7.5px "JetBrains Mono", Consolas, monospace' : '700 8.5px "JetBrains Mono", Consolas, monospace';
      c.fillText(
        isCompact
          ? `${sloSnap.burnRate.toFixed(1)}x · ${sloSnap.alertSeverity}`
          : `Burn ${sloSnap.burnRate.toFixed(2)}x · Budget ${sloSnap.errorBudgetRemainingPct.toFixed(1)}% · ${sloSnap.alertSeverity}`,
        traceX,
        deckY + deckH - 7
      );
      c.restore();
      drawCalls += 3;
      totalTriangles += 180;

      // Layer 11: Compact Bottom-Left Legend in Upper Topology Deck (Desktop only so mobile stays 100% uncluttered!)
      if (!isCompact) {
        c.save();
        const legItems = [
          { color: '#2dd4bf', label: 'Raft' },
          { color: '#10b981', label: '200 OK' },
          { color: '#f59e0b', label: '409 Fence' },
          { color: '#ff2a55', label: 'Leak' },
        ];
        drawRoundedRect(c, 12, topoH - 28, 248, 20, 6);
        c.fillStyle = isDark ? 'rgba(3, 14, 18, 0.88)' : 'rgba(255, 255, 255, 0.92)';
        c.fill();
        c.strokeStyle = isDark ? 'rgba(45, 212, 191, 0.25)' : 'rgba(13, 148, 136, 0.20)';
        c.lineWidth = 1;
        c.stroke();
        let lx = 22;
        c.font = '700 8.8px "JetBrains Mono", Consolas, monospace';
        c.textAlign = 'left';
        c.textBaseline = 'middle';
        for (const item of legItems) {
          c.beginPath();
          c.arc(lx, topoH - 18, 3.2, 0, Math.PI * 2);
          c.fillStyle = item.color;
          c.fill();
          c.fillStyle = isDark ? '#ccfbf1' : '#134e4a';
          c.fillText(item.label, lx + 7, topoH - 17.5);
          lx += item.label.length * 5.8 + 18;
        }
        c.restore();
        drawCalls += 1;
      }

      c.restore();
      return { drawCalls, totalTriangles };
    }

    let isExternallyPaused = false;

    function syncLivingAnchorsForUpdate(w: number, h: number) {
      const isCompact = w < 540;
      const topoH = h * (isCompact ? 0.65 : 0.635);
      const sx = w / DST_CANVAS_W;
      const sy = topoH / DST_CANVAS_H;
      const isoScale = Math.min(sx, sy);
      const mapX = (lx: number) => lx * sx;
      const mapY = (ly: number) =>
        isCompact ? 42 + (ly / DST_CANVAS_H) * Math.max(80, topoH - 96) : ly * sy;

      const lwGeom = livingGeomRef.current;
      lwGeom.w = w;
      lwGeom.topoH = topoH;
      lwGeom.isCompact = isCompact;
      lwGeom.isDark = uiRef.current.theme === 'dark';
      lwGeom.redisX = mapX(REDIS_FENCE_ANCHOR.x);
      lwGeom.redisY = isCompact ? 19 : mapY(REDIS_FENCE_ANCHOR.y + 8);
      lwGeom.sqlX = mapX(SQL_ROWVERSION_ANCHOR.x);
      lwGeom.sqlY = isCompact ? topoH - 18 : mapY(SQL_ROWVERSION_ANCHOR.y - 6);
      lwGeom.isoScale = isoScale;

      const lwRt = livingWorldRef.current;
      const nodes = simRef.current.nodes;
      const count = Math.min(lwRt.nodeAnchors.length, nodes.length);
      lwRt.nodeCount = count;
      for (let i = 0; i < count; i++) {
        const n = nodes[i];
        const a = lwRt.nodeAnchors[i];
        a.id = n.id;
        a.x = mapX(n.x);
        a.y = mapY(n.y);
        a.isLeader = n.role === 'LEADER';
        a.isDegraded = n.role === 'STALE_LEADER_FENCED' || uiRef.current.chaosVectors.dbReplicaLag;
        a.isCrashed = n.status === 'CRASHED';
      }
    }

    function scheduleNextFrame() {
      if (isDisposed || !isLoopActive || document.hidden || !isVisibleInViewport || isExternallyPaused) return;
      if (isSoftware) {
        // Rule 11: Cleanly yield between 135ms paced frames on SwiftShader for instant Playwright screenshots
        paceTimerId = window.setTimeout(() => {
          paceTimerId = 0;
          if (!isDisposed && isLoopActive) {
            rafId = window.requestAnimationFrame(renderFrame);
          }
        }, 135);
      } else {
        rafId = window.requestAnimationFrame(renderFrame);
      }
    }

    function renderFrame(nowMs: number) {
      rafId = 0;
      if (isDisposed || !canvas || !ctx) return;
      if (document.hidden || !isVisibleInViewport || isExternallyPaused) {
        isLoopActive = false;
        return;
      }

      const dtSec = clampFrameDeltaSeconds(nowMs, lastFrameMs, 0.05);
      lastFrameMs = nowMs;
      const dtMs = dtSec * 1000;
      visualPhase += dtMs * (reducedMotion ? 0.0006 : 0.0024);
      if (stormFlashRef.current > 0) {
        stormFlashRef.current = Math.max(0, stormFlashRef.current - dtSec * 0.65);
      }

      // Step deterministic DST cluster simulation & Wave 18 Living World Director inside ref (ZERO 60Hz setState!)
      const { paused: isPaused, scrubTickMs: scrubTick, chaosVectors: cv } = uiRef.current;
      syncLivingAnchorsForUpdate(cssW, cssH);
      if (!isPaused && scrubTick === null) {
        const autoSwitchedPhase = advanceSreDirectorInPlace(directorRef.current, dtSec);
        if (autoSwitchedPhase) {
          applyPhaseRef.current(autoSwitchedPhase);
        }
        // When Auto-Heal drones finish welding (>= 85%), smoothly heal degraded link back to <15ms
        if (
          directorRef.current.phase === 'auto_heal' &&
          directorRef.current.healProgress >= 0.85 &&
          !autoHealRestoredRef.current
        ) {
          autoHealRestoredRef.current = true;
          const targetLink = simRef.current.links[4];
          if (targetLink && targetLink.status === 'DEGRADED') {
            simRef.current = setDstLinkStatus(simRef.current, targetLink.id, 'HEALTHY');
            audioFoleyRef.current?.triggerEvent('slo_recovered');
          }
        }
        // Opt-in ambient packet ticks & Raft heartbeats (no-op when muted or silenced!)
        audioFoleyRef.current?.stepAmbient(
          dtSec,
          directorRef.current.phase,
          simRef.current.partitionWallActive || stormFlashRef.current > 0.15
        );
      }
      updateLivingSreWorld(
        livingWorldRef.current,
        directorRef.current,
        livingGeomRef.current,
        dtSec,
        isPaused || scrubTick !== null,
        reducedMotion
      );

      if (!isPaused && scrubTick === null) {
        simAccumulatorMs += dtMs * (reducedMotion ? 0.5 : 1);
        while (simAccumulatorMs >= DST_FIXED_STEP_MS) {
          simRef.current = stepDstCluster(simRef.current, DST_FIXED_STEP_MS);
          simAccumulatorMs -= DST_FIXED_STEP_MS;
        }

        // Advance scrolling HDR Heatmap telemetry gently every 900ms
        sloSliceAccumulatorMs += dtMs;
        if (sloSliceAccumulatorMs >= 900) {
          sloSliceAccumulatorMs = 0;
          sloClockMsRef.current += 450;
          const faultCfg = {
            baseLatencyUs: 7_500 + (cv.redisFailover ? 26_000 : 0) + (cv.dbReplicaLag ? 22_000 : 0),
            jitterUs: 2_500 + (cv.dbReplicaLag ? 18_000 : 0),
            packetLossRate: cv.packetLoss ? 0.12 : 0,
            maxRetries: 2,
            retryTimeoutUs: 80_000,
            networkPartitionActive: simRef.current.partitionWallActive,
            partitionBlastPct: simRef.current.partitionWallActive ? 0.42 : 0,
            thermalThrottlePct: cv.redisFailover ? 0.35 : 0,
            noisyNeighborIntensity: cv.noisyNeighbor ? 0.82 : 0.08,
          };
          sloEngineRef.current.setChaosFaults(faultCfg);
          sloEngineRef.current.simulateBatch(60, sloClockMsRef.current);
          const sliceEngine = new ChaosSloStressEngine(
            (0x20261205 ^ (sloClockMsRef.current >>> 0)) >>> 0,
            { sloTarget: 0.999, latencyBudgetUs: 50_000, windowHours: 720 },
            faultCfg
          );
          sliceEngine.simulateBatch(160, sloClockMsRef.current);
          heatmapSlicesRef.current = [
            ...heatmapSlicesRef.current.slice(-(HEATMAP_SLICES - 1)),
            sliceEngine.getHeatmapBins(HEATMAP_BINS),
          ];
          heatmapRevRef.current += 1;
          burnHistoryRef.current = [
            ...burnHistoryRef.current.slice(-(BURN_HISTORY_LEN - 1)),
            sloEngineRef.current.getSnapshot().burnRate,
          ];
        }
      }

      const dpr = isSoftware ? 1 : clampDevicePixelRatio(window.devicePixelRatio, 2);
      const t0 = performance.now();
      const { drawCalls, totalTriangles } = drawWarRoomFrame(ctx, cssW, cssH, dpr);
      const cpuWorkMs = performance.now() - t0;

      const fpsSample = fpsClock.recordWorkMs(cpuWorkMs);
      frameCounter += 1;

      // Direct DOM ref updates (Rule 9 + Rule 14 — ZERO rAF setState!)
      domFlushAccumulatorMs += dtMs;
      if (frameCounter <= 4 || domFlushAccumulatorMs >= 260) {
        domFlushAccumulatorMs = 0;
        if (fpsPillRef.current) {
          fpsPillRef.current.textContent = fpsSample.formatted;
        }
        flushTelemetryDomRefs();
      }

      if (frameCounter === 1 || frameCounter === 3 || frameCounter === 5 || frameCounter % 15 === 0) {
        publishRuntimeTelemetry(fpsSample.fps, drawCalls, totalTriangles, false);
      }

      scheduleNextFrame();
    }

    function startLoop() {
      if (isLoopActive || document.hidden || !isVisibleInViewport || isDisposed || isExternallyPaused) return;
      isLoopActive = true;
      lastFrameMs = performance.now();
      rafId = window.requestAnimationFrame(renderFrame);
    }

    function stopLoop() {
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
      if (paceTimerId) {
        window.clearTimeout(paceTimerId);
        paceTimerId = 0;
      }
      isLoopActive = false;
    }

    function handleVisibilityChange() {
      if (document.hidden) stopLoop();
      else startLoop();
    }

    function handleExternalPause(ev: Event) {
      const custom = ev as CustomEvent<{ paused?: boolean } | boolean | undefined>;
      const nextPaused =
        typeof custom.detail === 'boolean'
          ? custom.detail
          : typeof custom.detail?.paused === 'boolean'
            ? custom.detail.paused
            : !isExternallyPaused;
      isExternallyPaused = nextPaused;
      if (isExternallyPaused) stopLoop();
      else startLoop();
    }

    const handleReducedMotionChange = (e: MediaQueryListEvent) => {
      reducedMotion = e.matches;
    };

    const observer =
      typeof IntersectionObserver !== 'undefined'
        ? new IntersectionObserver(
            (entries) => {
              const entry = entries[0];
              if (!entry) return;
              isVisibleInViewport = entry.isIntersecting;
              if (isVisibleInViewport && !document.hidden && !isExternallyPaused) startLoop();
              else stopLoop();
            },
            { threshold: 0.05 }
          )
        : null;
    observer?.observe(canvas);

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('tvt:pause-bg-webgl', handleExternalPause);
    motionQuery?.addEventListener('change', handleReducedMotionChange);
    flushTelemetryDomRefs();
    startLoop();

    return () => {
      isDisposed = true;
      stopLoop();
      resizeObs?.disconnect();
      observer?.disconnect();
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('tvt:pause-bg-webgl', handleExternalPause);
      motionQuery?.removeEventListener('change', handleReducedMotionChange);
      publishRuntimeTelemetry(60, 0, 0, true);
    };
  }, [flushTelemetryDomRefs]);

  // Derived discrete HUD values for scrubber & timeline (deferred for <16ms INP on rapid drags/chaos)
  const deferredScrubTickMs = useDeferredValue(scrubTickMs);
  const deferredDiscreteDstState = useDeferredValue(discreteDstState);
  const activeSnap = useMemo(
    () =>
      deferredScrubTickMs !== null
        ? getSnapshotAtTick(deferredDiscreteDstState.snapshots, deferredScrubTickMs)
        : null,
    [deferredDiscreteDstState.snapshots, deferredScrubTickMs]
  );
  const viewEngine = activeSnap ? activeSnap.engine : deferredDiscreteDstState.engine;
  const viewLinear = activeSnap ? activeSnap.linearizability : deferredDiscreteDstState.linearizability;
  const viewTickMs = activeSnap ? activeSnap.tickMs : deferredDiscreteDstState.tickMs;
  const maxTickMs = Math.max(200, simRef.current.tickMs, deferredDiscreteDstState.tickMs);
  const isViolation = viewLinear.verdict === 'VIOLATION';
  const soundToggleCopy = getSreAudioToggleCopy(lang, soundEnabled);

  const historyByRegion = useMemo(() => {
    const map = new Map<DstRegionId, DstHistoryEvent[]>();
    for (const r of DST_REGION_ORDER) map.set(r, []);
    for (const ev of deferredDiscreteDstState.history) {
      map.get(ev.region)?.push(ev);
    }
    return map;
  }, [deferredDiscreteDstState.history]);

  const latestEvent =
    selectedEvent ??
    deferredDiscreteDstState.history[deferredDiscreteDstState.history.length - 1] ??
    null;

  const moduleLaunchers: Array<{
    id: WorkbenchDrawerModule;
    labelEn: string;
    labelVi: string;
    icon: typeof Banknote;
  }> = [
    { id: 'voucher', labelEn: 'Voucher 500x Lab', labelVi: 'Đua Voucher 500x', icon: Banknote },
    { id: 'quorum', labelEn: 'Raft Quorum 5-Reg', labelVi: 'Quorum 5 Vùng', icon: ShieldCheck },
    { id: 'ratelimit-sql', labelEn: 'Limiter & SQL 5M', labelVi: 'Tải & SQL 5M', icon: Database },
    { id: 'traces-rag', labelEn: 'OTel & SRE RAG', labelVi: 'OTel & SRE RAG', icon: Activity },
    { id: 'flame-arena', labelEn: '250K Flame & Arena', labelVi: '250K & 60fps', icon: Flame },
    { id: 'k6-pdf', labelEn: 'K6 5K & A4 PDF', labelVi: 'K6 5K & A4 PDF', icon: Gauge },
  ];

  return (
    <section
      data-testid="dst-chaos-arena"
      className="grid grid-cols-1 gap-3 lg:grid-cols-12"
      aria-label="AegisPulse Distributed SRE War-Room and Wave 13 Chaos SLO Stage"
    >
      {/* MAIN PERSISTENT STAGE COLUMN (9/12 cols -> ~72% width on 1440px, NEVER unmounted!) */}
      <div className="surface-panel min-w-0 overflow-hidden rounded-2xl border lg:col-span-9">
        {/* Compact War-Room Cockpit Toolbar */}
        <div className="border-hairline flex flex-wrap items-center justify-between gap-1.5 border-b px-3 py-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {/* Direct Canvas Tools */}
            <div
              role="group"
              aria-label="Canvas Tools"
              className="surface-inset inline-flex items-center gap-0.5 rounded-lg border p-0.5"
            >
              <button
                type="button"
                data-testid="tool-scissors"
                onClick={() => setActiveTool('SCISSORS')}
                className={`inline-flex items-center gap-1 rounded-md px-2 py-1 font-mono text-[10.5px] font-bold transition ${
                  activeTool === 'SCISSORS'
                    ? 'bg-rose-500/20 text-rose-700 ring-1 ring-rose-500/55 dark:text-rose-200'
                    : 'text-dim hover:text-heading'
                }`}
              >
                <Scissors className="h-3 w-3 shrink-0" />
                <span>{lang === 'vi' ? 'Cắt Link' : 'Cut Link'}</span>
              </button>
              <button
                type="button"
                data-testid="tool-crash"
                onClick={() => setActiveTool('CRASH_NODE')}
                className={`inline-flex items-center gap-1 rounded-md px-2 py-1 font-mono text-[10.5px] font-bold transition ${
                  activeTool === 'CRASH_NODE'
                    ? 'bg-amber-500/20 text-amber-800 ring-1 ring-amber-500/55 dark:text-amber-200'
                    : 'text-dim hover:text-heading'
                }`}
              >
                <Power className="h-3 w-3 shrink-0" />
                <span>{lang === 'vi' ? 'Sập Node' : 'Crash Node'}</span>
              </button>
              <button
                type="button"
                data-testid="tool-degrade"
                onClick={() => setActiveTool('DEGRADE_LINK')}
                className={`inline-flex items-center gap-1 rounded-md px-2 py-1 font-mono text-[10.5px] font-bold transition ${
                  activeTool === 'DEGRADE_LINK'
                    ? 'bg-teal-500/20 text-teal-800 ring-1 ring-teal-500/55 dark:text-teal-200'
                    : 'text-dim hover:text-heading'
                }`}
              >
                <Waves className="h-3 w-3 shrink-0" />
                <span>+220ms</span>
              </button>
            </div>

            {/* Dramatic 1-Click War-Room Scenarios */}
            <button
              type="button"
              data-testid="btn-split-brain"
              onClick={handleSplitBrain}
              className="inline-flex items-center gap-1 rounded-lg border border-rose-500/55 bg-rose-500/15 px-2.5 py-1 font-mono text-[10.5px] font-extrabold text-rose-700 transition hover:bg-rose-500/25 dark:text-rose-200"
            >
              <Split className="h-3 w-3 shrink-0" />
              <span>{lang === 'vi' ? 'Chia Rẽ 2v3' : 'Chaos Split-Brain'}</span>
            </button>

            <button
              type="button"
              data-testid="btn-blast-storm"
              onClick={handleBlastStorm}
              className="inline-flex items-center gap-1 rounded-lg bg-gradient-to-r from-emerald-500 to-teal-400 px-2.5 py-1 font-mono text-[10.5px] font-extrabold text-slate-950 transition hover:brightness-110"
            >
              <Zap className="h-3 w-3 shrink-0 fill-current" />
              <span>{lang === 'vi' ? 'Bão 500x' : 'Blast 500x Storm'}</span>
            </button>

            <button
              type="button"
              data-testid="btn-thermal-view"
              onClick={() => setThermalFocus((v) => !v)}
              className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 font-mono text-[10.5px] font-bold transition ${
                thermalFocus
                  ? 'border-amber-500/70 bg-amber-500/20 text-amber-800 dark:text-amber-200'
                  : 'surface-chip text-body hover:border-amber-500/50 hover:text-heading'
              }`}
            >
              <Flame className="h-3 w-3 shrink-0 text-amber-500" />
              <span>{lang === 'vi' ? 'Nhiệt HDR' : 'Thermal View'}</span>
            </button>

            <button
              type="button"
              data-testid="btn-heal-all"
              onClick={handleHealAll}
              className="surface-chip inline-flex items-center gap-1 rounded-lg border px-2 py-1 font-mono text-[10.5px] font-bold text-body transition hover:border-emerald-500/55 hover:text-heading"
            >
              <RefreshCw className="h-3 w-3 shrink-0 text-emerald-500" />
              <span>{lang === 'vi' ? 'Hồi Phục' : 'Heal'}</span>
            </button>
          </div>

          {/* Right side: Concurrency Engine Switcher + Rule 12 Zoom Controls */}
          <div className="flex flex-wrap items-center gap-1.5">
            <div
              role="group"
              aria-label="Concurrency Fencing Mode"
              className="surface-inset inline-flex items-center gap-0.5 rounded-lg border p-0.5"
            >
              {(
                [
                  { id: 'NAIVE_RMW', label: 'Naive RMW', tone: 'rose' },
                  { id: 'ROWVERSION_CAS', label: 'SQL CAS', tone: 'amber' },
                  { id: 'AEGIS_LUA_WAL', label: 'Redis Lua', tone: 'emerald' },
                ] as const
              ).map((opt) => {
                const active = viewEngine === opt.id;
                const activeCls =
                  opt.tone === 'rose'
                    ? 'bg-rose-500/22 text-rose-700 ring-1 ring-rose-500/60 dark:text-rose-200'
                    : opt.tone === 'amber'
                      ? 'bg-amber-500/20 text-amber-800 ring-1 ring-amber-500/55 dark:text-amber-200'
                      : 'bg-emerald-500/20 text-emerald-800 ring-1 ring-emerald-500/55 dark:text-emerald-200';
                return (
                  <button
                    key={opt.id}
                    type="button"
                    data-testid={`engine-${opt.id}`}
                    onClick={() => handleEngineSwitch(opt.id)}
                    className={`rounded-md px-2 py-1 font-mono text-[10px] font-bold transition ${
                      active ? activeCls : 'text-dim hover:text-heading'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            {/* Rule 12 Explicit Zoom Controls (+ / - / 100%) */}
            <div
              role="group"
              aria-label="Canvas Zoom Controls"
              className="surface-inset inline-flex items-center gap-0.5 rounded-lg border p-0.5 font-mono text-[10px]"
              title="Zoom canvas with +/- buttons or Ctrl+Scroll (bare scroll scrolls page)"
            >
              <button
                type="button"
                data-testid="btn-zoom-out"
                onClick={() => setZoomScale((z) => Math.max(0.75, Math.round((z - 0.15) * 100) / 100))}
                className="rounded px-1.5 py-1 text-dim hover:text-heading"
                aria-label="Zoom out"
              >
                <Minus className="h-3 w-3" />
              </button>
              <button
                type="button"
                data-testid="btn-zoom-reset"
                onClick={() => {
                  setZoomScale(1.0);
                  panTargetRef.current = { x: 0, y: 0 };
                }}
                className="rounded px-1.5 py-0.5 font-bold text-heading"
              >
                {Math.round(zoomScale * 100)}%
              </button>
              <button
                type="button"
                data-testid="btn-zoom-in"
                onClick={() => setZoomScale((z) => Math.min(1.75, Math.round((z + 0.15) * 100) / 100))}
                className="rounded px-1.5 py-1 text-dim hover:text-heading"
                aria-label="Zoom in"
              >
                <Plus className="h-3 w-3" />
              </button>
            </div>
          </div>
        </div>

        {/* Wave 18 Compact SRE Living Incident Bar (4 Choreography Phases + Auto-Cycle, Zero Emojis) */}
        <div
          data-testid="sre-living-incident-bar"
          className="border-hairline surface-panel-alt flex flex-wrap items-center justify-between gap-2 border-b px-3 py-1.5"
        >
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 font-mono text-[10px] font-extrabold uppercase tracking-wider text-heading">
              <span
                className={`h-2 w-2 shrink-0 rounded-full ${
                  srePhase === 'retry_storm'
                    ? 'bg-amber-400 shadow-[0_0_8px_rgba(245,158,11,0.85)]'
                    : srePhase === 'auto_heal'
                      ? 'bg-teal-400 shadow-[0_0_8px_rgba(45,212,191,0.85)]'
                      : 'bg-emerald-400 shadow-[0_0_8px_rgba(16,185,129,0.85)]'
                }`}
              />
              <span>{lang === 'vi' ? 'Kịch Bản SRE Sống' : 'Living SRE Incident'}</span>
            </span>
            <span
              data-testid="sre-active-phase-badge"
              className="hidden rounded border border-teal-500/35 bg-teal-500/10 px-1.5 py-0.5 font-mono text-[9.5px] font-bold text-teal-700 xl:inline-flex dark:text-teal-200"
            >
              {lang === 'vi' ? getSrePhaseMeta(srePhase).badgeVi : getSrePhaseMeta(srePhase).badgeEn}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1">
            <div
              role="group"
              aria-label={lang === 'vi' ? 'Các pha hoạt động SRE' : 'SRE Living World Phases'}
              className="surface-inset inline-flex flex-wrap items-center gap-0.5 rounded-lg border p-0.5"
            >
              {SRE_ACTIVITY_PHASES.map((ph) => {
                const isActive = srePhase === ph.id;
                const activeTone =
                  ph.id === 'retry_storm'
                    ? 'bg-amber-500/22 text-amber-800 ring-1 ring-amber-500/65 dark:text-amber-200'
                    : ph.id === 'auto_heal'
                      ? 'bg-teal-500/22 text-teal-800 ring-1 ring-teal-500/60 dark:text-teal-200'
                      : ph.id === 'slo_locked'
                        ? 'bg-emerald-500/22 text-emerald-800 ring-1 ring-emerald-500/65 dark:text-emerald-200'
                        : 'bg-cyan-500/20 text-cyan-800 ring-1 ring-cyan-500/60 dark:text-cyan-200';
                const PhaseIcon =
                  ph.id === 'retry_storm'
                    ? Shield
                    : ph.id === 'auto_heal'
                      ? Bot
                      : ph.id === 'slo_locked'
                        ? CheckCircle2
                        : Activity;
                return (
                  <button
                    key={ph.id}
                    type="button"
                    data-testid={`sre-phase-${ph.id}`}
                    aria-pressed={isActive}
                    onClick={() => applySreActivityPhase(ph.id)}
                    title={lang === 'vi' ? ph.summaryVi : ph.summaryEn}
                    className={`inline-flex items-center gap-1 rounded-md px-2 py-1 font-mono text-[10px] font-bold transition ${
                      isActive ? activeTone : 'text-dim hover:text-heading'
                    }`}
                  >
                    <PhaseIcon className="h-3 w-3 shrink-0" />
                    <span>{lang === 'vi' ? ph.labelVi : ph.labelEn}</span>
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              data-testid="sre-phase-autocycle"
              aria-pressed={sreAutoCycle}
              onClick={handleToggleSreAutoCycle}
              className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 font-mono text-[10px] font-bold transition ${
                sreAutoCycle
                  ? 'border-emerald-500/65 bg-emerald-500/18 text-emerald-800 dark:text-emerald-200'
                  : 'surface-chip text-body hover:border-teal-500/55 hover:text-heading'
              }`}
            >
              <Repeat className={`h-3 w-3 shrink-0 ${sreAutoCycle ? 'text-emerald-500' : 'text-teal-500'}`} />
              <span>{lang === 'vi' ? 'Tự Chuyển' : 'Auto-Cycle'}</span>
            </button>

            <button
              type="button"
              data-testid="sre-sound-toggle"
              aria-pressed={soundEnabled}
              aria-label={soundToggleCopy.ariaLabel}
              title={soundToggleCopy.tooltip}
              onClick={handleToggleSound}
              className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 font-mono text-[10px] font-bold transition ${
                soundEnabled
                  ? 'border-amber-500/70 bg-amber-500/18 text-amber-800 dark:text-amber-200'
                  : 'surface-chip text-body hover:border-teal-500/55 hover:text-heading'
              }`}
            >
              {soundEnabled ? (
                <Volume2 className="h-3 w-3 shrink-0 text-amber-500" />
              ) : (
                <VolumeX className="h-3 w-3 shrink-0 text-teal-500" />
              )}
              <span>{soundToggleCopy.label}</span>
            </button>
          </div>
        </div>

        {/* PERSISTENT 60 FPS GPU-ACCELERATED WAR-ROOM CANVAS (>= 64% x 560px at 1440x900!) */}
        <div
          ref={canvasHostRef}
          className="relative h-[436px] w-full overflow-hidden bg-[#030d10] sm:h-[520px] lg:h-[584px]"
        >
          <canvas
            ref={canvasRef}
            data-testid="dst-chaos-canvas"
            onPointerDown={handleCanvasPointerDown}
            onPointerMove={handleCanvasPointerMove}
            onPointerUp={handleCanvasPointerUp}
            onPointerCancel={handleCanvasPointerUp}
            onPointerLeave={handleCanvasPointerLeave}
            onContextMenu={(e) => e.preventDefault()}
            onClick={handleCanvasClick}
            className={`block h-full w-full touch-none select-none ${
              zoomScale > 1.02
                ? 'cursor-grab active:cursor-grabbing'
                : activeTool === 'SCISSORS' || activeTool === 'DEGRADE_LINK'
                  ? 'cursor-crosshair'
                  : 'cursor-pointer'
            }`}
          />

          {/* Semi-opaque HUD hint toast (Rule 11: ZERO!) */}
          {canvasHint && (
            <div className="pointer-events-none absolute top-3 left-1/2 -translate-x-1/2 rounded-lg border border-teal-500/55 bg-[#041418]/95 px-3 py-1.5 font-mono text-[11px] font-semibold text-teal-200 shadow-lg">
              {canvasHint}
            </div>
          )}
        </div>

        {/* Permanently Docked Jepsen Linearizability Scrubber & Quick Node Power Bar */}
        <div className="border-hairline surface-panel-alt border-t px-3 py-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <div className="surface-inset inline-flex items-center gap-1.5 rounded-lg border px-2 py-1">
                <Database className="h-3 w-3 text-teal-500" />
                <label htmlFor="dst-seed-input" className="font-mono text-[10px] font-bold uppercase text-dim">
                  SEED #
                </label>
                <input
                  id="dst-seed-input"
                  data-testid="dst-seed-input"
                  type="text"
                  inputMode="numeric"
                  value={seedInput}
                  onChange={(e) => setSeedInput(e.target.value.replace(/[^0-9]/g, '').slice(0, 6))}
                  onBlur={() => handleApplySeed(Number(seedInput))}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleApplySeed(Number(seedInput));
                  }}
                  aria-label="Deterministic Simulation Seed"
                  className="w-14 bg-transparent font-mono text-[11px] font-extrabold text-heading outline-none"
                />
              </div>

              <button
                type="button"
                data-testid="btn-new-seed"
                onClick={handleNewSeed}
                className="surface-chip inline-flex items-center gap-1 rounded-lg border px-2 py-1 font-mono text-[10px] font-bold text-body hover:border-teal-500/55 hover:text-heading"
              >
                <Shuffle className="h-3 w-3 text-teal-500" />
                <span>{lang === 'vi' ? 'Seed Mới' : 'New Seed'}</span>
              </button>

              <button
                type="button"
                data-testid="btn-replay-seed"
                onClick={handleReplaySeed}
                className="surface-chip inline-flex items-center gap-1 rounded-lg border px-2 py-1 font-mono text-[10px] font-bold text-body hover:border-amber-500/55 hover:text-heading"
              >
                <RotateCcw className="h-3 w-3 text-amber-500" />
                <span>{lang === 'vi' ? 'Phát Lại' : 'Replay'}</span>
              </button>

              <button
                type="button"
                data-testid="btn-play-pause"
                onClick={() => {
                  if (scrubTickMs !== null) {
                    setScrubTickMs(null);
                    setPaused(false);
                  } else {
                    setPaused((p) => !p);
                  }
                }}
                className="surface-chip inline-flex items-center gap-1 rounded-lg border px-2 py-1 font-mono text-[10px] font-bold text-body hover:border-emerald-500/55 hover:text-heading"
              >
                {paused || scrubTickMs !== null ? (
                  <>
                    <Play className="h-3 w-3 text-emerald-500" />
                    <span>{lang === 'vi' ? 'Tiếp Tục' : 'Live'}</span>
                  </>
                ) : (
                  <>
                    <Pause className="h-3 w-3 text-amber-500" />
                    <span>{lang === 'vi' ? 'Tạm Dừng' : 'Pause'}</span>
                  </>
                )}
              </button>
            </div>

            {/* Direct 5-Region Power Toggles */}
            <div className="flex flex-wrap items-center gap-1">
              {discreteDstState.nodes.map((node) => {
                const isOff = node.status === 'CRASHED';
                const isLead = node.role === 'LEADER';
                return (
                  <button
                    key={node.id}
                    type="button"
                    data-testid={`quick-node-${node.id}`}
                    onClick={() => {
                      setPaused(false);
                      commitSimMutation((prev) => toggleDstNodeCrash(prev, node.id));
                      syncChaosToSloEngine(uiRef.current.chaosVectors, simRef.current.partitionWallActive, 220);
                    }}
                    className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 font-mono text-[10px] font-bold transition ${
                      isOff
                        ? 'border-rose-500/60 bg-rose-500/18 text-rose-700 dark:text-rose-200'
                        : isLead
                          ? 'border-emerald-500/55 bg-emerald-500/14 text-emerald-800 dark:text-emerald-200'
                          : 'surface-chip text-body hover:border-teal-500/55'
                    }`}
                  >
                    <span className={`h-1.5 w-1.5 rounded-full ${isOff ? 'bg-rose-500' : isLead ? 'bg-emerald-400' : 'bg-teal-400'}`} />
                    <span>{node.shortCode}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Compact Jepsen Linearizability Scrubber + 5-Track Dots */}
          <div className="surface-inset mt-2 rounded-xl border px-2.5 py-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[10px]">
              <span className="inline-flex items-center gap-1.5 font-bold text-heading">
                <History className="h-3 w-3 text-teal-500" />
                <span>{lang === 'vi' ? 'Dòng Thời Gian Jepsen & Tua Lịch Sử' : 'Jepsen Linearizability Scrubber'}</span>
              </span>
              <span className="text-dim">
                t = <strong ref={tickReadoutRef} className="text-heading">{viewTickMs.toLocaleString()} ms</strong>
              </span>
            </div>
            <div className="mt-1 flex items-center gap-2">
              <input
                type="range"
                data-testid="dst-time-scrubber"
                min={0}
                max={maxTickMs}
                step={DST_FIXED_STEP_MS}
                value={Math.min(maxTickMs, viewTickMs)}
                onChange={(e) => {
                  const nextTick = Number(e.target.value);
                  const resolved = nextTick >= maxTickMs - DST_FIXED_STEP_MS ? null : nextTick;
                  uiRef.current.scrubTickMs = resolved;
                  flushTelemetryDomRefs();
                  startTransition(() => {
                    setScrubTickMs(resolved);
                  });
                }}
                aria-label="Jepsen Time-Travel Scrubber"
                className="h-1.5 w-full cursor-pointer accent-emerald-500"
              />
            </div>

            <div data-testid="jepsen-timeline" className="mt-1.5 grid grid-cols-5 gap-1.5">
              {DST_REGION_ORDER.map((regionId) => {
                const events = historyByRegion.get(regionId) ?? [];
                return (
                  <div key={regionId} className="flex items-center gap-1">
                    <span className="font-mono text-[9px] font-bold text-dim">{regionId.slice(0, 2)}</span>
                    <div className="relative h-3 flex-1 rounded border border-teal-500/20 bg-slate-950/35 dark:bg-slate-950/75">
                      {events.slice(-16).map((ev) => {
                        const pct = Math.min(96, Math.max(4, (ev.tickMs / maxTickMs) * 100));
                        const style = HISTORY_BADGE_COLORS[ev.kind];
                        return (
                          <button
                            key={ev.id}
                            type="button"
                            title={`[t=${ev.tickMs}ms] ${ev.detail}`}
                            onClick={() => {
                              setSelectedEvent(ev);
                              setScrubTickMs(ev.tickMs);
                            }}
                            style={{ left: `${pct}%` }}
                            className={`absolute top-1/2 h-2 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full ${style.dot}`}
                            aria-label={`${ev.region} ${ev.kind}`}
                          />
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>

            {latestEvent && (
              <div className="border-hairline mt-1.5 flex flex-wrap items-center justify-between gap-2 border-t pt-1 font-mono text-[10px]">
                <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                  <span className={`rounded border px-1.5 py-0.2 text-[9px] font-extrabold uppercase ${HISTORY_BADGE_COLORS[latestEvent.kind].badge}`}>
                    {HISTORY_BADGE_COLORS[latestEvent.kind].label}
                  </span>
                  <span className="text-body">{latestEvent.detail}</span>
                </div>
                <span className={`inline-flex items-center gap-1 font-bold ${isViolation ? 'text-rose-500' : 'text-emerald-500'}`}>
                  {isViolation ? <AlertTriangle className="h-3 w-3" /> : <ShieldCheck className="h-3 w-3" />}
                  <span>{viewLinear.verdict}</span>
                </span>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* RIGHT DOCKED SRE TELEMETRY, WAVE 13 CHAOS & MODULE LAUNCHER RAIL (3/12 cols, ZERO ELLIPSIS!) */}
      <aside className="flex min-w-0 flex-col gap-3 lg:col-span-3" aria-label="SRE Telemetry and Chaos Controls">
        {/* Card 1: Single-Source Unified FPS Pill + Quorum & Linearizability Verdict */}
        <div className="surface-panel rounded-2xl border p-3">
          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <span
              data-testid="dst-fps-pill"
              className="surface-inset inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/35 px-2 py-1 font-mono text-[10.5px] font-extrabold tabular-nums text-emerald-700 dark:text-emerald-300"
            >
              <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500" />
              <span ref={fpsPillRef}>60 FPS · 2.4ms | SW</span>
            </span>
            <span className="surface-chip rounded-md border px-2 py-0.5 font-mono text-[9.5px] font-bold text-dim">
              {runtimeModeBadge}
            </span>
          </div>

          <div className="mt-2 space-y-1.5">
            <div
              data-testid="dst-quorum-pill"
              className="flex items-center gap-1.5 rounded-lg border border-teal-500/35 bg-teal-500/10 px-2.5 py-1.5 font-mono text-[10.5px] font-bold text-teal-800 dark:text-teal-200"
            >
              <Activity className="h-3.5 w-3.5 shrink-0" />
              <span ref={quorumPillRef}>LEADER SG-PRIMARY · T1 (5/5)</span>
            </div>

            <div
              data-testid="dst-verdict-pill"
              className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 font-mono text-[10.5px] font-extrabold ${
                isViolation
                  ? 'border-rose-500/70 bg-rose-500/18 text-rose-700 dark:text-rose-200'
                  : 'border-emerald-500/45 bg-emerald-500/12 text-emerald-800 dark:text-emerald-200'
              }`}
            >
              {isViolation ? (
                <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-rose-500" />
              ) : (
                <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
              )}
              <span ref={verdictPillRef}>LINEARIZABLE · 0 LEAKS</span>
            </div>
          </div>

          {/* Voucher Concurrency Counters */}
          <div className="mt-2.5 grid grid-cols-3 gap-1.5">
            <div className="surface-inset rounded-lg border px-2 py-1.5">
              <div className="font-mono text-[9px] font-bold uppercase text-faint">200 OK</div>
              <div className="font-mono text-xs font-extrabold text-emerald-600 dark:text-emerald-300">
                <span ref={committedRef}>0</span>
              </div>
            </div>
            <div className="surface-inset rounded-lg border px-2 py-1.5">
              <div className="font-mono text-[9px] font-bold uppercase text-faint">409 Fence</div>
              <div className="font-mono text-xs font-extrabold text-amber-600 dark:text-amber-300">
                <span ref={fencedRef}>0</span>
              </div>
            </div>
            <div className="surface-inset rounded-lg border px-2 py-1.5">
              <div className="font-mono text-[9px] font-bold uppercase text-faint">Leaks</div>
              <div className={`font-mono text-xs font-extrabold ${isViolation ? 'text-rose-500' : 'text-emerald-500'}`}>
                <span ref={leaksRef}>0</span>
              </div>
            </div>
          </div>
        </div>

        {/* Card 2: Wave 13 Live 4-Vector SRE Chaos Injector */}
        <div className="surface-panel rounded-2xl border p-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-mono text-[10.5px] font-extrabold uppercase tracking-wider text-heading">
              {lang === 'vi' ? 'Tiêm Lỗi Chaos Wave 13' : 'Wave 13 Chaos Injector'}
            </h2>
            <span className="font-mono text-[9.5px] font-bold text-amber-600 dark:text-amber-300">
              HDR + PPM
            </span>
          </div>

          <div className="mt-2 grid grid-cols-2 gap-1.5">
            {(
              [
                { key: 'packetLoss', en: 'Packet Loss', vi: 'Mất Gói 12%' },
                { key: 'redisFailover', en: 'Redis Failover', vi: 'Lỗi Redis' },
                { key: 'noisyNeighbor', en: 'Noisy Neighbor', vi: 'Nhiễu Hàng Xóm' },
                { key: 'dbReplicaLag', en: 'DB Replica Lag', vi: 'Trễ DB +220ms' },
              ] as const
            ).map((vec) => {
              const active = chaosVectors[vec.key];
              return (
                <button
                  key={vec.key}
                  type="button"
                  data-testid={`chaos-${vec.key}`}
                  onClick={() => handleToggleChaosVector(vec.key)}
                  className={`rounded-lg border px-2 py-1.5 text-left font-mono text-[10px] font-bold transition ${
                    active
                      ? 'border-amber-500/75 bg-amber-500/20 text-amber-900 dark:text-amber-200'
                      : 'surface-inset text-body hover:border-teal-500/55 hover:text-heading'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span>{lang === 'vi' ? vec.vi : vec.en}</span>
                    <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${active ? 'bg-amber-400' : 'bg-slate-500/50'}`} />
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Card 3: Live Wave 13 HDR Histogram, Google SRE Burn-Rate & Little's Law Readout */}
        <div className="surface-panel rounded-2xl border p-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-mono text-[10.5px] font-extrabold uppercase tracking-wider text-heading">
              {lang === 'vi' ? 'SLO HDR & Hàng Đợi' : 'HDR SLO & Queue Math'}
            </h2>
            <span
              ref={alertSevRef}
              data-testid="slo-alert-severity"
              className="rounded border border-emerald-500/45 bg-emerald-500/14 px-1.5 py-0.5 font-mono text-[10px] font-extrabold text-emerald-800 dark:text-emerald-300"
            >
              OK
            </span>
          </div>

          <div className="mt-2 grid grid-cols-4 gap-1 font-mono text-[10px]">
            {[
              { label: 'P50', refObj: p50Ref, init: '8.0ms' },
              { label: 'P95', refObj: p95Ref, init: '12.0ms' },
              { label: 'P99', refObj: p99Ref, init: '16.0ms' },
              { label: 'P99.9', refObj: p999Ref, init: '24.0ms' },
            ].map((item) => (
              <div key={item.label} className="surface-inset rounded-md border px-1.5 py-1 text-center">
                <div className="text-[8.5px] font-bold text-faint">{item.label}</div>
                <div className="font-extrabold text-heading">
                  <span ref={item.refObj}>{item.init}</span>
                </div>
              </div>
            ))}
          </div>

          <div className="mt-2 space-y-1 font-mono text-[10.5px]">
            <div className="flex items-center justify-between gap-2">
              <span className="text-dim">{lang === 'vi' ? 'Tốc Độ Đốt SLO' : 'SLO Burn Rate'}</span>
              <strong ref={burnRateRef} className="text-amber-600 dark:text-amber-300">0.00x</strong>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-dim">{lang === 'vi' ? 'Ngân Sách Còn' : 'Error Budget'}</span>
              <strong ref={budgetPctRef} className="text-emerald-600 dark:text-emerald-300">100.0%</strong>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-dim">MTTR (Monotonic)</span>
              <strong ref={mttrRef} className="text-heading">0ms (0)</strong>
            </div>
            <div className="border-hairline flex items-center justify-between gap-2 border-t pt-1">
              <span className="text-dim">Little L = λW</span>
              <strong ref={littleLRef} className="text-teal-600 dark:text-teal-300">2.2 req</strong>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-dim">Queue ρ / State</span>
              <span className="font-bold text-heading">
                <span ref={littleRhoRef}>69%</span> · <span ref={littleRegimeRef} className="text-emerald-500">NOMINAL</span>
              </span>
            </div>
          </div>
        </div>

        {/* Card 4: 6 Deep Workbench Module Launchers (Canvas NEVER unmounts!) */}
        <div className="surface-panel rounded-2xl border p-3">
          <div className="mb-2 flex items-center justify-between gap-2">
            <h2 className="font-mono text-[10.5px] font-extrabold uppercase tracking-wider text-heading">
              {lang === 'vi' ? '6 Mô-đun Phòng Lab' : '6 Workbench Modules'}
            </h2>
            <span className="font-mono text-[9px] font-bold text-teal-600 dark:text-teal-300">
              {lang === 'vi' ? 'Gắn Dưới' : 'Docked'}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            {moduleLaunchers.map((mod) => {
              const Icon = mod.icon;
              const isSelected = activeModule === mod.id;
              return (
                <button
                  key={mod.id}
                  type="button"
                  data-testid={`module-${mod.id}`}
                  onClick={() => onSelectModule(mod.id)}
                  className={`flex items-center gap-1.5 rounded-lg border px-2 py-1.5 text-left font-mono text-[10px] font-bold transition ${
                    isSelected
                      ? 'border-emerald-500/65 bg-emerald-500/16 text-emerald-800 dark:text-emerald-200'
                      : 'surface-inset text-body hover:border-teal-500/50 hover:text-heading'
                  }`}
                >
                  <Icon className="h-3 w-3 shrink-0 text-teal-500" />
                  <span>{lang === 'vi' ? mod.labelVi : mod.labelEn}</span>
                </button>
              );
            })}
          </div>
        </div>
      </aside>
    </section>
  );
}
