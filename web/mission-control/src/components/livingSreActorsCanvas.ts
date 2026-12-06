/**
 * Wave 18 — Living World SRE Canvas2D Actors Renderer
 * 60 FPS · Clamped dt <= 0.05s · Zero per-frame heap allocations (pre-allocated actor pools).
 *
 * Renders:
 * 1. Animated SRE On-Call Commander Avatar seated at an Illuminated Incident Command Desk
 *    (open expressive face, white sclera + dark iris + catchlight eyes, natural blink,
 *    arched eyebrows, smiling mouth, SRE comms headset, cobalt operations hoodie,
 *    animated typing hands / approval gesture, dual live mini-oscilloscope displays & glowing Pager/SLO beacon).
 * 2. Sleek Cyan Traffic Drone Shuttles cruising along curved inter-region & Redis/SQL conduits.
 * 3. Crimson 503 Cascade Storm Probes slamming into an active Amber/Emerald Circuit-Breaker Energy Shield.
 * 4. Autonomous Emerald SRE Auto-Healer Drones launching from the Commander's desk to laser-patch shards.
 * 5. 99.99% SLO Emerald Verification Radar Sweep across all 5 Raft citadels.
 */

import {
  getSrePhaseMeta,
  MAX_DIRECTOR_DT_SEC,
  type CommanderMood,
  type SreDirectorState,
} from '../engines/sreActivityDirector';

export interface LivingNodeAnchor {
  id: string;
  x: number;
  y: number;
  isLeader: boolean;
  isDegraded: boolean;
  isCrashed: boolean;
}

export interface LivingStageGeometry {
  w: number;
  topoH: number;
  isCompact: boolean;
  isDark: boolean;
  redisX: number;
  redisY: number;
  sqlX: number;
  sqlY: number;
  isoScale: number;
}

interface TrafficShuttleActor {
  routeIdx: number;
  progress: number;
  speed: number;
  laneCurve: number;
  size: number;
  phaseOffset: number;
}

interface StormProbeActor {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  targetKind: 0 | 1;
  deflected: boolean;
  life: number;
  seed: number;
}

interface RepairDroneActor {
  targetNodeIdx: number;
  flightT: number;
  orbitAngle: number;
  rotorAngle: number;
  weldPulse: number;
  x: number;
  y: number;
  tx: number;
  ty: number;
}

interface ImpactSpark {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  kind: 0 | 1 | 2;
}

export interface LivingSreWorldRuntime {
  elapsedSec: number;
  blinkCycleSec: number;
  blinkAmount: number;
  shieldImpactFlash: number;
  deflectedProbesTotal: number;
  stormSpawnAccSec: number;
  sparkCursor: number;
  deskX: number;
  deskY: number;
  deskW: number;
  deskH: number;
  dockX: number;
  dockY: number;
  readonly nodeAnchors: LivingNodeAnchor[];
  nodeCount: number;
  readonly shuttles: TrafficShuttleActor[];
  readonly stormProbes: StormProbeActor[];
  readonly repairDrones: RepairDroneActor[];
  readonly sparks: ImpactSpark[];
}

const SHUTTLE_COUNT = 10;
const STORM_PROBE_COUNT = 14;
const REPAIR_DRONE_COUNT = 3;
const SPARK_POOL_SIZE = 32;

const SHUTTLE_ROUTES: ReadonlyArray<readonly [number, number]> = [
  [0, 5],
  [5, 2],
  [2, 4],
  [4, 3],
  [3, 6],
  [6, 1],
  [1, 0],
  [0, 2],
  [1, 3],
  [5, 4],
];

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const rad = Math.min(r, w * 0.5, h * 0.5);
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

export function createLivingSreWorldRuntime(): LivingSreWorldRuntime {
  const nodeAnchors: LivingNodeAnchor[] = [];
  for (let i = 0; i < 5; i++) {
    nodeAnchors.push({
      id: '',
      x: 0,
      y: 0,
      isLeader: false,
      isDegraded: false,
      isCrashed: false,
    });
  }

  const shuttles: TrafficShuttleActor[] = [];
  for (let i = 0; i < SHUTTLE_COUNT; i++) {
    shuttles.push({
      routeIdx: i % SHUTTLE_ROUTES.length,
      progress: (i * 0.137) % 1,
      speed: 0.22 + (i % 4) * 0.045,
      laneCurve: (i % 2 === 0 ? 1 : -1) * (16 + (i % 3) * 10),
      size: 6.2 + (i % 3) * 0.7,
      phaseOffset: i * 1.15,
    });
  }

  const stormProbes: StormProbeActor[] = [];
  for (let i = 0; i < STORM_PROBE_COUNT; i++) {
    stormProbes.push({
      active: false,
      x: -40,
      y: 40 + i * 20,
      vx: 220,
      vy: 0,
      targetKind: i % 2 === 0 ? 0 : 1,
      deflected: false,
      life: 0,
      seed: i * 1.731 + 0.4,
    });
  }

  const repairDrones: RepairDroneActor[] = [];
  const defaultTargets = [0, 1, 3];
  for (let i = 0; i < REPAIR_DRONE_COUNT; i++) {
    repairDrones.push({
      targetNodeIdx: defaultTargets[i] ?? i,
      flightT: 0,
      orbitAngle: i * ((Math.PI * 2) / REPAIR_DRONE_COUNT),
      rotorAngle: i * 1.1,
      weldPulse: i * 0.8,
      x: 0,
      y: 0,
      tx: 0,
      ty: 0,
    });
  }

  const sparks: ImpactSpark[] = [];
  for (let i = 0; i < SPARK_POOL_SIZE; i++) {
    sparks.push({
      active: false,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      life: 0,
      maxLife: 0.45,
      kind: 0,
    });
  }

  return {
    elapsedSec: 0,
    blinkCycleSec: 0,
    blinkAmount: 0,
    shieldImpactFlash: 0,
    deflectedProbesTotal: 0,
    stormSpawnAccSec: 0,
    sparkCursor: 0,
    deskX: 780,
    deskY: 245,
    deskW: 204,
    deskH: 116,
    dockX: 800,
    dockY: 270,
    nodeAnchors,
    nodeCount: 0,
    shuttles,
    stormProbes,
    repairDrones,
    sparks,
  };
}

function emitSpark(
  rt: LivingSreWorldRuntime,
  x: number,
  y: number,
  vx: number,
  vy: number,
  kind: 0 | 1 | 2,
  maxLife = 0.42
) {
  const sp = rt.sparks[rt.sparkCursor];
  rt.sparkCursor = (rt.sparkCursor + 1) % SPARK_POOL_SIZE;
  sp.active = true;
  sp.x = x;
  sp.y = y;
  sp.vx = vx;
  sp.vy = vy;
  sp.life = 0;
  sp.maxLife = maxLife;
  sp.kind = kind;
}

function getEndpointXY(
  rt: LivingSreWorldRuntime,
  geom: LivingStageGeometry,
  idx: number,
  out: { x: number; y: number }
) {
  if (idx === 5) {
    out.x = geom.redisX;
    out.y = geom.redisY;
    return;
  }
  if (idx === 6) {
    out.x = geom.sqlX;
    out.y = geom.sqlY;
    return;
  }
  const safeIdx = idx < rt.nodeCount ? idx : 0;
  const node = rt.nodeAnchors[safeIdx];
  out.x = node.x;
  out.y = node.y;
}

function computeDeskPlacement(rt: LivingSreWorldRuntime, geom: LivingStageGeometry) {
  if (geom.isCompact) {
    rt.deskW = Math.min(122, Math.max(96, geom.w * 0.31));
    rt.deskH = Math.min(72, Math.max(60, geom.topoH * 0.27));
    rt.deskX = geom.w - rt.deskW - 6;
    rt.deskY = geom.topoH - rt.deskH - 4;
  } else {
    rt.deskW = Math.min(228, Math.max(188, geom.w * 0.224));
    rt.deskH = Math.min(118, Math.max(98, geom.topoH * 0.318));
    rt.deskX = geom.w - rt.deskW - 10;
    rt.deskY = geom.topoH - rt.deskH - 6;
  }
  rt.dockX = rt.deskX + rt.deskW * (22 / 216);
  rt.dockY = rt.deskY + rt.deskH * (30 / 118);
}

const SCRATCH_P0 = { x: 0, y: 0 };
const SCRATCH_P2 = { x: 0, y: 0 };

function findLeaderAnchor(rt: LivingSreWorldRuntime): LivingNodeAnchor {
  for (let i = 0; i < rt.nodeCount; i++) {
    if (rt.nodeAnchors[i].isLeader) return rt.nodeAnchors[i];
  }
  return rt.nodeAnchors[0];
}

function spawnStormProbe(
  rt: LivingSreWorldRuntime,
  probe: StormProbeActor,
  geom: LivingStageGeometry,
  index: number
) {
  const targetKind: 0 | 1 = index % 2 === 0 ? 0 : 1;
  const leader = findLeaderAnchor(rt);
  const tx = targetKind === 0 ? geom.redisX : leader.x;
  const ty = targetKind === 0 ? geom.redisY : leader.y;

  const frac = (index * 0.37 + rt.elapsedSec * 0.29) % 1;
  let sx = 12;
  let sy = 30 + frac * (geom.topoH * 0.62);
  if (targetKind === 0) {
    sx = geom.w * (0.04 + frac * 0.22);
    sy = 14 + (index % 3) * 14;
  }
  const dx = tx - sx;
  const dy = ty - sy;
  const dist = Math.max(1, Math.hypot(dx, dy));
  const speed = (geom.isCompact ? 150 : 245) + (index % 4) * 24;

  probe.active = true;
  probe.x = sx;
  probe.y = sy;
  probe.vx = (dx / dist) * speed;
  probe.vy = (dy / dist) * speed;
  probe.targetKind = targetKind;
  probe.deflected = false;
  probe.life = 0;
}

export function updateLivingSreWorld(
  rt: LivingSreWorldRuntime,
  director: SreDirectorState,
  geom: LivingStageGeometry,
  rawDtSec: number,
  paused: boolean,
  reducedMotion: boolean
) {
  computeDeskPlacement(rt, geom);
  if (paused) return;

  const dt = Math.min(MAX_DIRECTOR_DT_SEC, Math.max(0, rawDtSec)) * (reducedMotion ? 0.32 : 1);
  if (dt <= 0) return;

  rt.elapsedSec += dt;
  const meta = getSrePhaseMeta(director.phase);

  // 1. Natural human blink cadence (~3.45s interval)
  rt.blinkCycleSec = (rt.blinkCycleSec + dt) % 3.45;
  if (rt.blinkCycleSec > 3.28) {
    const phase = (rt.blinkCycleSec - 3.28) / 0.17;
    rt.blinkAmount = Math.sin(Math.min(1, phase) * Math.PI);
  } else {
    rt.blinkAmount = 0;
  }

  if (rt.shieldImpactFlash > 0) {
    rt.shieldImpactFlash = Math.max(0, rt.shieldImpactFlash - dt * 2.8);
  }

  // 2. Advance Cyan Traffic Drone Shuttles
  const speedMul = meta.shuttleSpeedMultiplier;
  for (let i = 0; i < SHUTTLE_COUNT; i++) {
    const sh = rt.shuttles[i];
    sh.progress += sh.speed * speedMul * dt;
    if (sh.progress >= 1) {
      sh.progress -= 1;
      sh.routeIdx = (sh.routeIdx + 3) % SHUTTLE_ROUTES.length;
    }
  }

  // 3. Advance Crimson 503 Cascade Storm Probes & Circuit-Breaker Shield Deflections
  const leader = findLeaderAnchor(rt);
  const shieldRadiusRedis = geom.isCompact ? 38 : 66 * Math.max(0.8, geom.isoScale);
  const shieldRadiusLeader = geom.isCompact ? 34 : 58 * Math.max(0.8, geom.isoScale);

  if (meta.stormProbesActive) {
    let activeCount = 0;
    for (let i = 0; i < STORM_PROBE_COUNT; i++) {
      if (rt.stormProbes[i].active) activeCount++;
    }
    if (activeCount < 5) {
      for (let i = 0; i < 6; i++) {
        const pr = rt.stormProbes[i];
        if (!pr.active) {
          spawnStormProbe(rt, pr, geom, i);
          const preStep = 0.25 + i * 0.11;
          pr.x += pr.vx * preStep;
          pr.y += pr.vy * preStep;
        }
      }
    }

    rt.stormSpawnAccSec += dt * 7.5;
    while (rt.stormSpawnAccSec >= 1) {
      rt.stormSpawnAccSec -= 1;
      for (let i = 0; i < STORM_PROBE_COUNT; i++) {
        if (!rt.stormProbes[i].active) {
          spawnStormProbe(rt, rt.stormProbes[i], geom, i);
          break;
        }
      }
    }
  }

  for (let i = 0; i < STORM_PROBE_COUNT; i++) {
    const pr = rt.stormProbes[i];
    if (!pr.active) continue;
    pr.life += dt;
    pr.x += pr.vx * dt;
    pr.y += pr.vy * dt;

    if (!pr.deflected) {
      const tx = pr.targetKind === 0 ? geom.redisX : leader.x;
      const ty = pr.targetKind === 0 ? geom.redisY : leader.y;
      const rad = pr.targetKind === 0 ? shieldRadiusRedis : shieldRadiusLeader;
      const dx = pr.x - tx;
      const dy = pr.y - ty;
      const dist = Math.hypot(dx, dy);

      if (dist <= rad && director.shieldEnergy > 0.45) {
        const nx = dx / Math.max(1, dist);
        const ny = dy / Math.max(1, dist);
        const speed = Math.hypot(pr.vx, pr.vy);
        const scatter = (i % 2 === 0 ? 1 : -1) * 0.48;
        const rx = nx * Math.cos(scatter) - ny * Math.sin(scatter);
        const ry = nx * Math.sin(scatter) + ny * Math.cos(scatter);
        pr.vx = rx * speed * 0.85;
        pr.vy = ry * speed * 0.85;
        pr.deflected = true;
        pr.life = 0;
        rt.shieldImpactFlash = Math.min(1, rt.shieldImpactFlash + 0.55);
        rt.deflectedProbesTotal += 1;

        for (let s = 0; s < 3; s++) {
          const ang = Math.atan2(ny, nx) + (s - 1) * 0.65;
          const spSpeed = 75 + s * 36;
          emitSpark(
            rt,
            pr.x,
            pr.y,
            Math.cos(ang) * spSpeed,
            Math.sin(ang) * spSpeed,
            s === 1 ? 1 : 0,
            0.38
          );
        }
      }
    } else if (pr.life > 0.68) {
      pr.active = false;
    }

    if (
      pr.x < -60 ||
      pr.x > geom.w + 60 ||
      pr.y < -60 ||
      pr.y > geom.topoH + 40 ||
      pr.life > 3.2 ||
      (!meta.stormProbesActive && pr.life > 0.5)
    ) {
      pr.active = false;
    }
  }

  // 4. Advance Autonomous Emerald SRE Auto-Healer Drones
  for (let i = 0; i < REPAIR_DRONE_COUNT; i++) {
    const dr = rt.repairDrones[i];
    dr.rotorAngle += dt * 19;
    dr.weldPulse += dt * 9.5;
    dr.orbitAngle += dt * (meta.repairBotsActive ? 1.85 : 0.9);

    const targetRate = meta.repairBotsActive ? 1.35 : -1.55;
    dr.flightT = Math.max(0, Math.min(1, dr.flightT + targetRate * dt));

    const targetNode = rt.nodeAnchors[dr.targetNodeIdx < rt.nodeCount ? dr.targetNodeIdx : 0];
    const orbitR = (geom.isCompact ? 26 : 46) * Math.max(0.8, geom.isoScale);
    const orbitX = targetNode.x + Math.cos(dr.orbitAngle) * orbitR;
    const orbitY = targetNode.y + Math.sin(dr.orbitAngle) * orbitR * 0.72 - 6;

    const t = dr.flightT;
    const easeT = 1 - Math.pow(1 - t, 3);
    const dockOffset = i === 0 ? 0 : i === 1 ? (geom.isCompact ? -6 : -8) : geom.isCompact ? 6 : 8;
    const dockHoverX = rt.dockX + dockOffset;
    const dockHoverY = rt.dockY - 5 + Math.sin(rt.elapsedSec * 2.8 + i) * 2.5;
    const arcLift = Math.sin(easeT * Math.PI) * (geom.isCompact ? 34 : 68);

    dr.x = dockHoverX + (orbitX - dockHoverX) * easeT;
    dr.y = dockHoverY + (orbitY - dockHoverY) * easeT - arcLift;
    dr.tx = targetNode.x;
    dr.ty = targetNode.y;

    if (meta.repairBotsActive && dr.flightT > 0.78 && Math.sin(dr.weldPulse * 2.2) > 0.86) {
      const ang = dr.orbitAngle + Math.PI + Math.sin(rt.elapsedSec * 14 + i) * 0.9;
      emitSpark(
        rt,
        targetNode.x + Math.cos(dr.orbitAngle) * 18,
        targetNode.y + Math.sin(dr.orbitAngle) * 14,
        Math.cos(ang) * 58,
        Math.sin(ang) * 58,
        1,
        0.34
      );
    }
  }

  // 5. Advance Impact / Welding Spark Pool
  for (let i = 0; i < SPARK_POOL_SIZE; i++) {
    const sp = rt.sparks[i];
    if (!sp.active) continue;
    sp.life += dt;
    if (sp.life >= sp.maxLife) {
      sp.active = false;
      continue;
    }
    sp.x += sp.vx * dt;
    sp.y += sp.vy * dt;
    sp.vx *= 0.94;
    sp.vy *= 0.94;
  }
}

/**
 * Draw Pass 0 (Conduit Layer, BEHIND Regional Raft Citadels & Redis/SQL Hubs):
 * Sleek Cyan Traffic Drone Shuttles cruising along live inter-region & data-fabric arcs.
 */
export function drawLivingTrafficShuttles(
  ctx: CanvasRenderingContext2D,
  rt: LivingSreWorldRuntime,
  director: SreDirectorState,
  geom: LivingStageGeometry
): { drawCalls: number; totalTriangles: number } {
  const meta = getSrePhaseMeta(director.phase);
  ctx.save();
  for (let i = 0; i < SHUTTLE_COUNT; i++) {
    const sh = rt.shuttles[i];
    const route = SHUTTLE_ROUTES[sh.routeIdx];
    getEndpointXY(rt, geom, route[0], SCRATCH_P0);
    getEndpointXY(rt, geom, route[1], SCRATCH_P2);

    const mx = (SCRATCH_P0.x + SCRATCH_P2.x) * 0.5;
    const my = (SCRATCH_P0.y + SCRATCH_P2.y) * 0.5 + sh.laneCurve;
    const t = sh.progress;
    const mt = 1 - t;

    const x = mt * mt * SCRATCH_P0.x + 2 * mt * t * mx + t * t * SCRATCH_P2.x;
    const y = mt * mt * SCRATCH_P0.y + 2 * mt * t * my + t * t * SCRATCH_P2.y;

    const dx = 2 * mt * (mx - SCRATCH_P0.x) + 2 * t * (SCRATCH_P2.x - mx);
    const dy = 2 * mt * (my - SCRATCH_P0.y) + 2 * t * (SCRATCH_P2.y - my);
    const angle = Math.atan2(dy, dx);
    const sz = sh.size * (geom.isCompact ? 0.72 : 1);

    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);

    ctx.beginPath();
    ctx.moveTo(-sz * 0.55, -sz * 0.28);
    ctx.lineTo(-sz * 2.2, 0);
    ctx.lineTo(-sz * 0.55, sz * 0.28);
    ctx.closePath();
    ctx.fillStyle = meta.verificationSweepActive
      ? 'rgba(52, 211, 153, 0.45)'
      : 'rgba(34, 211, 238, 0.46)';
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(sz * 1.15, 0);
    ctx.lineTo(-sz * 0.72, -sz * 0.66);
    ctx.lineTo(-sz * 0.32, 0);
    ctx.lineTo(-sz * 0.72, sz * 0.66);
    ctx.closePath();
    ctx.fillStyle = meta.verificationSweepActive ? '#34d399' : '#22d3ee';
    ctx.fill();
    ctx.strokeStyle = '#ecfeff';
    ctx.lineWidth = 0.85;
    ctx.stroke();

    ctx.beginPath();
    ctx.ellipse(sz * 0.22, 0, sz * 0.34, sz * 0.16, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();

    ctx.restore();
  }
  ctx.restore();
  return { drawCalls: 1, totalTriangles: SHUTTLE_COUNT * 14 };
}

/**
 * Draw Pass 1 (Midground): 99.99% SLO Radar Sweep, Amber/Emerald Circuit-Breaker Energy Shield,
 * and Crimson 503 Cascade Storm Probes.
 */
export function drawLivingWorldMidground(
  ctx: CanvasRenderingContext2D,
  rt: LivingSreWorldRuntime,
  director: SreDirectorState,
  geom: LivingStageGeometry
): { drawCalls: number; totalTriangles: number } {
  const meta = getSrePhaseMeta(director.phase);
  let drawCalls = 0;
  let totalTriangles = 0;

  // --- A. Phase 4: 99.99% SLO Emerald Verification Radar Sweep ---
  if (meta.verificationSweepActive) {
    const maxR = Math.hypot(geom.w, geom.topoH) * 0.95;
    const sweepR = 32 + director.sweepProgress * maxR;
    const alpha = Math.max(0, 1 - director.sweepProgress * 0.85);

    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, geom.w, geom.topoH);
    ctx.clip();

    ctx.beginPath();
    ctx.arc(rt.dockX, rt.dockY, sweepR, 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(16, 185, 129, ${(alpha * 0.72).toFixed(3)})`;
    ctx.lineWidth = 3.2;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(rt.dockX, rt.dockY, Math.max(8, sweepR - 14), 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(52, 211, 153, ${(alpha * 0.28).toFixed(3)})`;
    ctx.lineWidth = 10;
    ctx.stroke();

    for (let i = 0; i < rt.nodeCount; i++) {
      const node = rt.nodeAnchors[i];
      if (node.isCrashed) continue;
      const dist = Math.hypot(node.x - rt.dockX, node.y - rt.dockY);
      const waveHit = Math.abs(dist - sweepR) < 95 ? 1 : 0.45;
      const ringR = (geom.isCompact ? 26 : 46) * Math.max(0.8, geom.isoScale);

      ctx.beginPath();
      ctx.arc(node.x, node.y, ringR + Math.sin(rt.elapsedSec * 4 + i) * 2.5, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(52, 211, 153, ${(0.42 + waveHit * 0.45).toFixed(2)})`;
      ctx.lineWidth = waveHit > 0.8 ? 2.4 : 1.4;
      ctx.stroke();

      if (!geom.isCompact) {
        const bx = node.x;
        const by = node.y - ringR - 9;
        drawRoundedRectPath(ctx, bx - 30, by - 7.5, 60, 15, 4);
        ctx.fillStyle = geom.isDark ? 'rgba(6, 78, 59, 0.92)' : 'rgba(209, 250, 229, 0.96)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(52, 211, 153, 0.85)';
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.fillStyle = geom.isDark ? '#a7f3d0' : '#047857';
        ctx.font = '800 7.5px "JetBrains Mono", Consolas, monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('99.99% OK', bx, by + 0.3);
      }
    }

    ctx.restore();
    drawCalls += 3;
    totalTriangles += 160;
  }

  // --- B. Active Amber/Emerald Circuit-Breaker Energy Shield ---
  if (director.shieldEnergy > 0.22) {
    const energy = director.shieldEnergy;
    const isEngaged = meta.shieldMode === 'engaged';
    const flash = rt.shieldImpactFlash;
    const leader = findLeaderAnchor(rt);

    ctx.save();
    const rShieldX = geom.redisX;
    const rShieldY = geom.redisY;
    const rRx = geom.isCompact ? 116 : Math.min(168, geom.w * 0.165);
    const rRy = geom.isCompact ? 24 : 33;

    ctx.beginPath();
    ctx.ellipse(rShieldX, rShieldY, rRx + 5, rRy + 5, 0, 0, Math.PI * 2);
    ctx.strokeStyle = isEngaged
      ? `rgba(245, 158, 11, ${(0.35 + flash * 0.45).toFixed(2)})`
      : `rgba(16, 185, 129, ${(energy * 0.34).toFixed(2)})`;
    ctx.lineWidth = isEngaged ? 5.5 : 2.5;
    ctx.stroke();

    ctx.beginPath();
    ctx.setLineDash(isEngaged ? [14, 5] : [8, 9]);
    ctx.lineDashOffset = -rt.elapsedSec * (isEngaged ? 44 : 16);
    ctx.ellipse(rShieldX, rShieldY, rRx, rRy, 0, 0, Math.PI * 2);
    ctx.strokeStyle = isEngaged ? '#fbbf24' : '#34d399';
    ctx.lineWidth = isEngaged ? 2.4 : 1.3;
    ctx.stroke();
    ctx.setLineDash([]);

    if (energy > 0.48 && !leader.isCrashed) {
      const lRad = geom.isCompact ? 34 : 56 * Math.max(0.82, geom.isoScale);
      ctx.beginPath();
      ctx.arc(leader.x, leader.y, lRad, Math.PI * 0.56, Math.PI * 1.44);
      ctx.strokeStyle = isEngaged
        ? `rgba(251, 191, 36, ${(0.62 + flash * 0.35).toFixed(2)})`
        : 'rgba(16, 185, 129, 0.55)';
      ctx.lineWidth = isEngaged ? 4.2 : 2.4;
      ctx.lineCap = 'round';
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(leader.x, leader.y, lRad - 5.5, Math.PI * 0.62, Math.PI * 1.38);
      ctx.strokeStyle = isEngaged ? '#10b981' : '#2dd4bf';
      ctx.lineWidth = 2.0;
      ctx.stroke();

      for (let seg = -2; seg <= 2; seg++) {
        const ang = Math.PI + seg * 0.34;
        const px = leader.x + Math.cos(ang) * lRad;
        const py = leader.y + Math.sin(ang) * lRad;
        ctx.beginPath();
        ctx.arc(px, py, isEngaged ? 3.2 : 2.2, 0, Math.PI * 2);
        ctx.fillStyle = seg % 2 === 0 ? '#fde68a' : '#6ee7b7';
        ctx.fill();
      }

      if (isEngaged && !geom.isCompact) {
        const bx = rShieldX;
        const by = rShieldY + rRy + 11;
        const label = 'BREAKER SHIELD · 503 DEFLECTED';
        const bw = 186;
        drawRoundedRectPath(ctx, bx - bw / 2, by - 8, bw, 16, 5);
        ctx.fillStyle = geom.isDark ? 'rgba(69, 34, 6, 0.94)' : 'rgba(254, 243, 199, 0.97)';
        ctx.fill();
        ctx.strokeStyle = '#f59e0b';
        ctx.lineWidth = 1.25;
        ctx.stroke();
        ctx.fillStyle = geom.isDark ? '#fde68a' : '#92400e';
        ctx.font = '800 8.2px "JetBrains Mono", Consolas, monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, bx, by + 0.3);
      }
    }

    ctx.restore();
    drawCalls += 2;
    totalTriangles += 140;
  }

  // --- C. Crimson 503 Cascade Storm Probes ---
  let activeStormCount = 0;
  ctx.save();
  for (let i = 0; i < STORM_PROBE_COUNT; i++) {
    const pr = rt.stormProbes[i];
    if (!pr.active) continue;
    activeStormCount++;

    const angle = Math.atan2(pr.vy, pr.vx);
    const alpha = pr.deflected ? Math.max(0, 1 - pr.life / 0.68) : 1;
    const sz = geom.isCompact ? 5.6 : 8.2;

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(pr.x, pr.y);
    ctx.rotate(angle);

    ctx.beginPath();
    ctx.moveTo(-sz * 0.4, -sz * 0.45);
    ctx.lineTo(-sz * 2.6, 0);
    ctx.lineTo(-sz * 0.4, sz * 0.45);
    ctx.closePath();
    ctx.fillStyle = pr.deflected ? 'rgba(251, 191, 36, 0.55)' : 'rgba(255, 42, 85, 0.58)';
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(sz * 1.2, 0);
    ctx.lineTo(sz * 0.1, -sz * 0.75);
    ctx.lineTo(-sz * 0.85, -sz * 0.45);
    ctx.lineTo(-sz * 0.42, 0);
    ctx.lineTo(-sz * 0.85, sz * 0.45);
    ctx.lineTo(sz * 0.1, sz * 0.75);
    ctx.closePath();
    ctx.fillStyle = pr.deflected ? '#f59e0b' : '#ff2a55';
    ctx.fill();
    ctx.strokeStyle = '#ffe4e6';
    ctx.lineWidth = 0.9;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(sz * 0.18, 0, sz * 0.26, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.restore();

    if (!pr.deflected && !geom.isCompact && i % 3 === 0) {
      ctx.save();
      ctx.font = '800 7.5px "JetBrains Mono", Consolas, monospace';
      ctx.fillStyle = geom.isDark ? '#fda4af' : '#be123c';
      ctx.textAlign = 'center';
      ctx.fillText('503', pr.x, pr.y - 11);
      ctx.restore();
    }
  }
  ctx.restore();
  if (activeStormCount > 0) {
    drawCalls += 1;
    totalTriangles += activeStormCount * 16;
  }

  return { drawCalls, totalTriangles };
}

/**
 * Draw Pass 2 (Foreground): Autonomous Emerald SRE Auto-Healer Drones + Laser Beams + Sparks +
 * Animated SRE On-Call Commander Avatar seated at the Illuminated Incident Command Desk.
 */
export function drawLivingWorldForeground(
  ctx: CanvasRenderingContext2D,
  rt: LivingSreWorldRuntime,
  director: SreDirectorState,
  geom: LivingStageGeometry
): { drawCalls: number; totalTriangles: number } {
  const meta = getSrePhaseMeta(director.phase);
  let drawCalls = 0;
  let totalTriangles = 0;

  // --- A. Autonomous Emerald SRE Auto-Healer Drones & Nano-Patch Welding Beams ---
  ctx.save();
  for (let i = 0; i < REPAIR_DRONE_COUNT; i++) {
    const dr = rt.repairDrones[i];
    if (i > 0 && dr.flightT <= 0.02) continue;

    if (meta.repairBotsActive && dr.flightT > 0.72) {
      const pulse = 0.55 + 0.45 * Math.sin(dr.weldPulse * 2.4);
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(dr.x, dr.y + 3);
      ctx.lineTo(dr.tx, dr.ty);
      ctx.strokeStyle = `rgba(16, 185, 129, ${(0.35 + pulse * 0.45).toFixed(2)})`;
      ctx.lineWidth = 4.2;
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(dr.x, dr.y + 3);
      ctx.lineTo(dr.tx, dr.ty);
      ctx.strokeStyle = '#a7f3d0';
      ctx.lineWidth = 1.4;
      ctx.stroke();

      const ringR = (geom.isCompact ? 25 : 43) * Math.max(0.8, geom.isoScale);
      ctx.beginPath();
      ctx.arc(
        dr.tx,
        dr.ty,
        ringR,
        -Math.PI * 0.5,
        -Math.PI * 0.5 + Math.PI * 2 * Math.max(0.18, director.healProgress)
      );
      ctx.strokeStyle = director.healProgress > 0.75 ? '#10b981' : '#2dd4bf';
      ctx.lineWidth = 2.6;
      ctx.lineCap = 'round';
      ctx.stroke();

      if (!geom.isCompact && i === 0) {
        const pct = Math.round(Math.max(22, director.healProgress * 100));
        const label = pct >= 95 ? 'PATCHED · P99 11.4ms' : `AUTO-HEAL ${pct}%`;
        drawRoundedRectPath(ctx, dr.tx - 58, dr.ty - ringR - 20, 116, 16, 5);
        ctx.fillStyle = geom.isDark ? 'rgba(6, 78, 59, 0.94)' : 'rgba(209, 250, 229, 0.97)';
        ctx.fill();
        ctx.strokeStyle = '#10b981';
        ctx.lineWidth = 1.15;
        ctx.stroke();
        ctx.fillStyle = geom.isDark ? '#a7f3d0' : '#047857';
        ctx.font = '800 8px "JetBrains Mono", Consolas, monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, dr.tx, dr.ty - ringR - 11.6);
      }
      ctx.restore();
    }

    const sc = geom.isCompact ? 0.68 : 1.0;
    ctx.save();
    ctx.translate(dr.x, dr.y);
    ctx.scale(sc, sc);

    ctx.beginPath();
    ctx.arc(0, 1, 13, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(16, 185, 129, 0.22)';
    ctx.fill();

    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-11, -3);
    ctx.lineTo(11, -3);
    ctx.stroke();

    const bladeW = 6.5 + Math.sin(dr.rotorAngle) * 1.5;
    ctx.strokeStyle = '#a7f3d0';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(-11 - bladeW, -5.5);
    ctx.lineTo(-11 + bladeW, -5.5);
    ctx.moveTo(11 - bladeW, -5.5);
    ctx.lineTo(11 + bladeW, -5.5);
    ctx.stroke();

    drawRoundedRectPath(ctx, -8.5, -4, 17, 10, 4.5);
    ctx.fillStyle = '#059669';
    ctx.fill();
    ctx.strokeStyle = '#6ee7b7';
    ctx.lineWidth = 1.25;
    ctx.stroke();

    ctx.fillStyle = '#ecfeff';
    ctx.fillRect(-1.1, -1.8, 2.2, 5.6);
    ctx.fillRect(-2.8, -0.1, 5.6, 2.2);

    ctx.beginPath();
    ctx.arc(0, 6.2, 2.1, 0, Math.PI * 2);
    ctx.fillStyle = '#2dd4bf';
    ctx.fill();

    ctx.restore();
  }
  ctx.restore();
  drawCalls += 2;
  totalTriangles += REPAIR_DRONE_COUNT * 24;

  // --- B. Deflection & Welding Sparks ---
  ctx.save();
  for (let i = 0; i < SPARK_POOL_SIZE; i++) {
    const sp = rt.sparks[i];
    if (!sp.active) continue;
    const alpha = Math.max(0, 1 - sp.life / sp.maxLife);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = sp.kind === 0 ? '#fde68a' : sp.kind === 1 ? '#6ee7b7' : '#fda4af';
    ctx.beginPath();
    ctx.arc(sp.x, sp.y, 1.9, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // --- C. Animated SRE On-Call Commander Avatar seated at Illuminated Incident Command Desk ---
  drawCommanderCommandDesk(ctx, rt, director, meta.commanderMood, meta.callsignTag, geom);
  drawCalls += 4;
  totalTriangles += 240;

  return { drawCalls, totalTriangles };
}

function drawCommanderCommandDesk(
  ctx: CanvasRenderingContext2D,
  rt: LivingSreWorldRuntime,
  director: SreDirectorState,
  mood: CommanderMood,
  callsignTag: string,
  geom: LivingStageGeometry
) {
  const { deskX, deskY, deskW, deskH } = rt;
  const t = rt.elapsedSec;
  const isDark = geom.isDark;

  const ART_W = 216;
  const ART_H = 118;
  const sx = deskW / ART_W;
  const sy = deskH / ART_H;

  const phaseAccent =
    mood === 'alert_command'
      ? '#f59e0b'
      : mood === 'dispatching'
        ? '#2dd4bf'
        : mood === 'approved'
          ? '#34d399'
          : '#10b981';

  ctx.save();
  ctx.translate(deskX, deskY);
  ctx.scale(sx, sy);

  // 1. Illuminated Incident Command Bay Housing
  drawRoundedRectPath(ctx, 0, 0, ART_W, ART_H, 10);
  ctx.fillStyle = isDark ? 'rgba(4, 21, 27, 0.94)' : 'rgba(244, 252, 249, 0.96)';
  ctx.fill();
  ctx.strokeStyle =
    mood === 'alert_command'
      ? 'rgba(245, 158, 11, 0.82)'
      : mood === 'approved'
        ? 'rgba(52, 211, 153, 0.85)'
        : isDark
          ? 'rgba(45, 212, 191, 0.48)'
          : 'rgba(13, 148, 136, 0.40)';
  ctx.lineWidth = mood === 'alert_command' || mood === 'approved' ? 1.8 : 1.3;
  ctx.stroke();

  // Zero-alloc soft ambient cockpit glow behind desk monitors
  ctx.fillStyle =
    mood === 'alert_command' ? 'rgba(245, 158, 11, 0.10)' : 'rgba(34, 211, 238, 0.08)';
  ctx.beginPath();
  ctx.ellipse(142, 54, 58, 36, 0, 0, Math.PI * 2);
  ctx.fill();

  // Top Header Strip inside Command Bay
  ctx.fillStyle = phaseAccent;
  ctx.beginPath();
  ctx.arc(11, 11, 3.1, 0, Math.PI * 2);
  ctx.fill();

  ctx.font = '800 8.2px "JetBrains Mono", Consolas, monospace';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = isDark ? '#e2f8f3' : '#0f3d39';
  ctx.fillText('SRE COMMANDER', 18, 11.4);

  drawRoundedRectPath(ctx, ART_W - 60, 4.5, 53, 13, 4);
  ctx.fillStyle =
    mood === 'alert_command'
      ? 'rgba(245, 158, 11, 0.24)'
      : mood === 'approved'
        ? 'rgba(16, 185, 129, 0.26)'
        : 'rgba(34, 211, 238, 0.16)';
  ctx.fill();
  ctx.strokeStyle = phaseAccent;
  ctx.lineWidth = 0.9;
  ctx.stroke();
  ctx.fillStyle = isDark ? '#f0fdfa' : '#042f2e';
  ctx.font = '800 7.2px "JetBrains Mono", Consolas, monospace';
  ctx.textAlign = 'center';
  ctx.fillText(callsignTag, ART_W - 33.5, 11.3);

  // Miniature Drone Launch Pad on top-left corner of bay
  ctx.strokeStyle = 'rgba(45, 212, 191, 0.55)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.ellipse(22, 31, 11, 4.2, 0, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(16, 185, 129, 0.16)';
  ctx.fill();
  ctx.stroke();

  // 2. Sculpted Expressive SRE On-Call Commander Character (Open Smiling Face + Cobalt Hoodie + Headset)
  const breatheY = Math.sin(t * 2.4) * 1.15;
  const headNodY =
    mood === 'alert_command'
      ? Math.sin(t * 5.2) * 1.35
      : mood === 'approved'
        ? Math.sin(t * 3.8) * 1.6
        : Math.sin(t * 1.9) * 0.85;
  const headTilt =
    mood === 'alert_command'
      ? Math.sin(t * 3.2) * 0.045
      : mood === 'dispatching'
        ? 0.04
        : Math.sin(t * 1.3) * 0.025;

  const charX = 64;
  const torsoY = 66 + breatheY;

  // Ergonomic command chair backrest behind Commander
  drawRoundedRectPath(ctx, charX - 24, 38, 48, 48, 12);
  ctx.fillStyle = isDark ? '#0f172a' : '#cbd5e1';
  ctx.fill();
  ctx.strokeStyle = isDark ? 'rgba(56, 189, 248, 0.35)' : 'rgba(15, 118, 110, 0.32)';
  ctx.lineWidth = 1.2;
  ctx.stroke();

  // Tailored Cobalt Operations Hoodie Torso & Shoulders
  ctx.fillStyle = '#1d4ed8';
  ctx.beginPath();
  ctx.moveTo(charX - 25, 92);
  ctx.quadraticCurveTo(charX - 24, torsoY + 4, charX - 11, torsoY - 2);
  ctx.lineTo(charX + 11, torsoY - 2);
  ctx.quadraticCurveTo(charX + 24, torsoY + 4, charX + 25, 92);
  ctx.closePath();
  ctx.fill();

  // Soft shoulder sheen highlight on cobalt hoodie
  ctx.fillStyle = '#2563eb';
  ctx.beginPath();
  ctx.ellipse(charX, torsoY + 12, 18, 12, 0, Math.PI, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = '#60a5fa';
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.arc(charX, torsoY + 2, 10, 0.15 * Math.PI, 0.85 * Math.PI);
  ctx.stroke();

  ctx.strokeStyle = '#bfdbfe';
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.moveTo(charX - 4, torsoY + 10);
  ctx.lineTo(charX - 5, torsoY + 19);
  ctx.moveTo(charX + 4, torsoY + 10);
  ctx.lineTo(charX + 5, torsoY + 19);
  ctx.stroke();

  // Glowing Emerald SRE chest patch
  drawRoundedRectPath(ctx, charX + 7, torsoY + 8, 11, 6, 2);
  ctx.fillStyle = '#10b981';
  ctx.fill();

  // Neck
  ctx.fillStyle = '#e5b188';
  drawRoundedRectPath(ctx, charX - 5, torsoY - 8, 10, 11, 4);
  ctx.fill();

  // --- Sculpted Head Group (100% Open Bright Expressive Face, Hair Cleanly Above/Behind Forehead) ---
  ctx.save();
  ctx.translate(charX, 45 + headNodY);
  ctx.rotate(headTilt);

  // Hair back volume strictly behind temples & top crown
  ctx.fillStyle = '#1e293b';
  ctx.beginPath();
  ctx.ellipse(0, -5, 16.5, 15.5, 0, Math.PI * 0.92, Math.PI * 2.08);
  ctx.fill();

  // Ears
  ctx.fillStyle = '#f2be96';
  ctx.beginPath();
  ctx.ellipse(-14.2, 1, 2.8, 4.2, 0, 0, Math.PI * 2);
  ctx.ellipse(14.2, 1, 2.8, 4.2, 0, 0, Math.PI * 2);
  ctx.fill();

  // Head / Face Oval (warm luminous skin with soft forehead light)
  ctx.fillStyle = '#f5c39c';
  ctx.beginPath();
  ctx.ellipse(0, 0, 14.2, 16.2, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = 'rgba(255, 240, 224, 0.36)';
  ctx.beginPath();
  ctx.ellipse(-2.5, -2.5, 9.5, 11.2, 0, 0, Math.PI * 2);
  ctx.fill();

  // Top Hair Sweep strictly above forehead (y <= -10) so forehead, brows & eyes stay 100% open
  ctx.fillStyle = '#0f172a';
  ctx.beginPath();
  ctx.moveTo(-14.2, -5.5);
  ctx.quadraticCurveTo(-13.5, -18.5, 0, -19.2);
  ctx.quadraticCurveTo(13.5, -18.5, 14.2, -5.5);
  ctx.quadraticCurveTo(7.5, -12.5, 0, -11.4);
  ctx.quadraticCurveTo(-7.5, -12.5, -14.2, -5.5);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = '#475569';
  ctx.lineWidth = 1.4;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(0, -10.5, 9.2, Math.PI * 1.18, Math.PI * 1.72);
  ctx.stroke();

  // Soft warm cheek blush
  ctx.fillStyle = 'rgba(244, 114, 140, 0.22)';
  ctx.beginPath();
  ctx.ellipse(-7.5, 4.5, 3.2, 1.8, 0, 0, Math.PI * 2);
  ctx.ellipse(7.5, 4.5, 3.2, 1.8, 0, 0, Math.PI * 2);
  ctx.fill();

  // Expressive Arched Eyebrows
  const browTilt = mood === 'alert_command' ? 1.1 : mood === 'approved' ? -0.9 : -0.35;
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 1.55;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-8.4, -4.6 - browTilt * 0.4);
  ctx.quadraticCurveTo(-5.4, -6.2, -2.5, -4.5 + browTilt);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(2.5, -4.5 + browTilt);
  ctx.quadraticCurveTo(5.4, -6.2, 8.4, -4.6 - browTilt * 0.4);
  ctx.stroke();

  // Vivid Expressive Eyes (White Sclera + Dark Iris + Bright White Catchlight + Smooth Blink)
  const blink = rt.blinkAmount;
  const gazeX = mood === 'dispatching' ? 0.9 : Math.sin(t * 0.9) * 0.55;
  for (let ei = 0; ei < 2; ei++) {
    const ex = ei === 0 ? -5.4 : 5.4;
    const ey = 0.2;
    if (blink > 0.72) {
      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(ex, ey + 0.5, 2.7, Math.PI * 1.1, Math.PI * 1.9);
      ctx.stroke();
    } else {
      const openScaleY = Math.max(0.25, 1 - blink * 0.85);
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.ellipse(ex, ey, 3.1, 2.6 * openScaleY, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.ellipse(ex + gazeX, ey + 0.1, 1.75, 1.85 * openScaleY, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#14b8a6';
      ctx.beginPath();
      ctx.arc(ex + gazeX + 0.3, ey + 0.7 * openScaleY, 0.55, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(ex + gazeX - 0.65, ey - 0.75 * openScaleY, 0.72, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Subtle Sculpted Nose
  ctx.strokeStyle = '#cf9168';
  ctx.lineWidth = 1.15;
  ctx.beginPath();
  ctx.moveTo(0, 1.2);
  ctx.quadraticCurveTo(1.2, 4.0, -0.3, 4.6);
  ctx.stroke();

  // Warm Expressive Open Smiling Mouth
  if (mood === 'approved' || mood === 'dispatching') {
    ctx.fillStyle = '#be4b5c';
    ctx.beginPath();
    ctx.moveTo(-5.2, 7.6);
    ctx.quadraticCurveTo(0, 13.4, 5.2, 7.6);
    ctx.quadraticCurveTo(0, 8.6, -5.2, 7.6);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(-4.1, 8.0);
    ctx.quadraticCurveTo(0, 9.7, 4.1, 8.0);
    ctx.quadraticCurveTo(0, 8.6, -4.1, 8.0);
    ctx.closePath();
    ctx.fill();
  } else if (mood === 'alert_command') {
    ctx.strokeStyle = '#9f3a4a';
    ctx.lineWidth = 1.65;
    ctx.beginPath();
    ctx.moveTo(-3.8, 8.6);
    ctx.quadraticCurveTo(0, 10.5, 4.2, 8.2);
    ctx.stroke();
  } else {
    ctx.fillStyle = '#c25464';
    ctx.beginPath();
    ctx.moveTo(-4.4, 7.8);
    ctx.quadraticCurveTo(0, 12.1, 4.4, 7.8);
    ctx.quadraticCurveTo(0, 8.6, -4.4, 7.8);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(-3.2, 8.1);
    ctx.quadraticCurveTo(0, 9.3, 3.2, 8.1);
    ctx.closePath();
    ctx.fill();
  }

  // Sleek Over-Ear SRE Comms Headset
  ctx.strokeStyle = '#475569';
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.arc(0, -2.5, 16.2, Math.PI * 1.05, Math.PI * 1.95);
  ctx.stroke();

  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  ctx.arc(0, -2.5, 16.8, Math.PI * 1.2, Math.PI * 1.8);
  ctx.stroke();

  drawRoundedRectPath(ctx, -18.2, -3.5, 4.8, 9.5, 2.2);
  ctx.fillStyle = '#1e293b';
  ctx.fill();
  ctx.strokeStyle = phaseAccent;
  ctx.lineWidth = 1.1;
  ctx.stroke();

  drawRoundedRectPath(ctx, 13.4, -3.5, 4.8, 9.5, 2.2);
  ctx.fillStyle = '#1e293b';
  ctx.fill();
  ctx.strokeStyle = phaseAccent;
  ctx.lineWidth = 1.1;
  ctx.stroke();

  // Delicate mic boom curving cleanly to lower left cheek
  ctx.strokeStyle = '#64748b';
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.moveTo(-15.8, 4.5);
  ctx.quadraticCurveTo(-14.5, 11.2, -7.8, 10.6);
  ctx.stroke();
  ctx.fillStyle = phaseAccent;
  ctx.beginPath();
  ctx.arc(-7.4, 10.5, 1.5, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();

  // 3. Dual Live Mini-Oscilloscope Displays on Right Half of Command Desk
  const monY = 26;
  const monH = 44;

  // Monitor 1: Live P99 Oscilloscope Waveform
  drawRoundedRectPath(ctx, 102, monY, 44, monH, 5);
  ctx.fillStyle = '#031318';
  ctx.fill();
  ctx.strokeStyle = mood === 'alert_command' ? '#f59e0b' : '#22d3ee';
  ctx.lineWidth = 1.2;
  ctx.stroke();

  ctx.strokeStyle = 'rgba(45, 212, 191, 0.22)';
  ctx.lineWidth = 0.6;
  ctx.beginPath();
  ctx.moveTo(105, monY + monH * 0.5);
  ctx.lineTo(143, monY + monH * 0.5);
  ctx.stroke();

  ctx.beginPath();
  const waveColor =
    mood === 'alert_command'
      ? '#fb7185'
      : mood === 'dispatching'
        ? '#2dd4bf'
        : '#34d399';
  for (let s = 0; s <= 14; s++) {
    const px = 105 + (s / 14) * 38;
    let amp = 0;
    if (mood === 'alert_command') {
      amp = Math.sin(t * 14 + s * 1.45) * 9.5 + Math.cos(t * 9 - s) * 4;
    } else if (mood === 'dispatching') {
      const decay = 1 - (s / 14) * 0.65;
      amp = Math.sin(t * 8 + s * 0.8) * 7 * decay;
    } else {
      amp = Math.sin(t * 5.2 + s * 0.72) * 3.8;
    }
    const py = monY + monH * 0.54 - amp;
    if (s === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.strokeStyle = waveColor;
  ctx.lineWidth = 1.6;
  ctx.stroke();

  ctx.fillStyle = '#99f6e4';
  ctx.font = '700 6.4px "JetBrains Mono", Consolas, monospace';
  ctx.textAlign = 'left';
  ctx.fillText(mood === 'alert_command' ? '503 CLAMP' : 'P99 LIVE', 105.5, monY + 7);

  // Monitor 2: 5-Region Shard Equalizer Bars
  drawRoundedRectPath(ctx, 150, monY, 39, monH, 5);
  ctx.fillStyle = '#031318';
  ctx.fill();
  ctx.strokeStyle = mood === 'approved' ? '#34d399' : 'rgba(45, 212, 191, 0.7)';
  ctx.lineWidth = 1.2;
  ctx.stroke();

  ctx.fillStyle = '#99f6e4';
  ctx.font = '700 6.4px "JetBrains Mono", Consolas, monospace';
  ctx.fillText('5-SHARD', 153.5, monY + 7);

  for (let b = 0; b < 5; b++) {
    const bx = 154 + b * 6.6;
    const baseH =
      mood === 'alert_command'
        ? 14 + ((b * 7 + Math.floor(t * 8)) % 12)
        : mood === 'dispatching'
          ? 12 + director.healProgress * 10 + Math.sin(t * 5 + b) * 3
          : 15 + Math.sin(t * 3.2 + b * 1.1) * 4;
    const clampedH = Math.max(6, Math.min(25, baseH));
    ctx.fillStyle =
      mood === 'alert_command' && b <= 1
        ? '#f59e0b'
        : mood === 'dispatching' && b === 0
          ? '#2dd4bf'
          : '#10b981';
    ctx.fillRect(bx, monY + monH - 5 - clampedH, 4.2, clampedH);
  }

  ctx.fillStyle = '#334155';
  ctx.fillRect(121, monY + monH, 6, 7);
  ctx.fillRect(166, monY + monH, 6, 7);

  // 4. Illuminated Foreground Incident Command Desk Surface
  drawRoundedRectPath(ctx, 8, 77, ART_W - 16, 34, 6);
  ctx.fillStyle = isDark ? '#0a1f28' : '#1e293b';
  ctx.fill();
  ctx.strokeStyle = phaseAccent;
  ctx.lineWidth = 1.3;
  ctx.stroke();

  drawRoundedRectPath(ctx, 36, 83, 56, 15, 3);
  ctx.fillStyle = '#06131a';
  ctx.fill();
  ctx.strokeStyle = 'rgba(34, 211, 238, 0.55)';
  ctx.lineWidth = 0.9;
  ctx.stroke();

  ctx.fillStyle = mood === 'alert_command' ? 'rgba(251, 191, 36, 0.65)' : 'rgba(56, 189, 248, 0.58)';
  for (let row = 0; row < 2; row++) {
    for (let col = 0; col < 8; col++) {
      ctx.fillRect(39.5 + col * 6.2, 86 + row * 5.2, 4.4, 3);
    }
  }

  // 5. Animated Typing Hands / Dispatch / Approval Gesture
  const typeFreq = mood === 'alert_command' ? 14 : 7.5;
  const leftHandBob = Math.sin(t * typeFreq) * 2.1;
  const rightHandBob = Math.sin(t * typeFreq + Math.PI) * 2.1;

  ctx.fillStyle = '#2563eb';
  drawRoundedRectPath(ctx, 36, 81 + leftHandBob * 0.4, 14, 7, 3);
  ctx.fill();
  ctx.fillStyle = '#f6c7a0';
  ctx.beginPath();
  ctx.ellipse(51, 86.5 + leftHandBob, 4.6, 3.3, -0.15, 0, Math.PI * 2);
  ctx.fill();

  if (mood === 'approved') {
    const waveY = Math.sin(t * 6) * 1.8;
    ctx.beginPath();
    ctx.arc(89, 64 + waveY, 11, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(16, 185, 129, 0.28)';
    ctx.fill();
    ctx.strokeStyle = '#34d399';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    ctx.strokeStyle = '#2563eb';
    ctx.lineWidth = 6;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(81, 83);
    ctx.lineTo(88, 69 + waveY);
    ctx.stroke();

    ctx.fillStyle = '#f6c7a0';
    ctx.beginPath();
    ctx.arc(89, 66 + waveY, 4.1, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(87.5, 60.5 + waveY, 1.9, 3.8, -0.15, 0, Math.PI * 2);
    ctx.fill();
  } else if (mood === 'dispatching') {
    const sweep = Math.sin(t * 4.2) * 2.2;
    ctx.fillStyle = '#2563eb';
    drawRoundedRectPath(ctx, 76, 77 + sweep * 0.4, 15, 6.5, 3);
    ctx.fill();
    ctx.fillStyle = '#f6c7a0';
    ctx.beginPath();
    ctx.ellipse(92, 79 + sweep, 4.8, 3.2, -0.25, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.fillStyle = '#2563eb';
    drawRoundedRectPath(ctx, 76, 81 + rightHandBob * 0.4, 14, 7, 3);
    ctx.fill();
    ctx.fillStyle = '#f6c7a0';
    ctx.beginPath();
    ctx.ellipse(76, 86.5 + rightHandBob, 4.6, 3.3, 0.15, 0, Math.PI * 2);
    ctx.fill();
  }

  // 6. Glowing Pager / SLO Status Beacon on Desk Right Corner
  const beaconX = 198;
  const beaconY = 73;
  const beaconPulse = 0.55 + 0.45 * Math.sin(t * (mood === 'alert_command' ? 11 : 4.2));
  const beaconColor =
    mood === 'alert_command'
      ? Math.sin(t * 11) > 0
        ? '#ff2a55'
        : '#f59e0b'
      : mood === 'dispatching'
        ? '#2dd4bf'
        : '#10b981';

  ctx.beginPath();
  ctx.arc(beaconX, beaconY - 4, 9 + beaconPulse * 5.5, 0, Math.PI * 2);
  ctx.fillStyle =
    mood === 'alert_command'
      ? `rgba(255, 42, 85, ${(0.22 * beaconPulse).toFixed(2)})`
      : `rgba(16, 185, 129, ${(0.24 * beaconPulse).toFixed(2)})`;
  ctx.fill();

  drawRoundedRectPath(ctx, beaconX - 7, beaconY - 1, 14, 6, 2);
  ctx.fillStyle = '#475569';
  ctx.fill();

  ctx.beginPath();
  ctx.arc(beaconX, beaconY - 2, 5.8, Math.PI, 0);
  ctx.closePath();
  ctx.fillStyle = beaconColor;
  ctx.fill();
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 0.9;
  ctx.stroke();

  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(beaconX - 1.8, beaconY - 4.8, 1.3, 0, Math.PI * 2);
  ctx.fill();

  // Bottom Desk Telemetry Caption Strip
  ctx.fillStyle = '#cbd5e1';
  ctx.font = '700 7.2px "JetBrains Mono", Consolas, monospace';
  ctx.textAlign = 'left';
  ctx.fillText(
    mood === 'alert_command'
      ? 'PAGER: BREAKER ACTIVE'
      : mood === 'dispatching'
        ? 'BOTS: PATCHING SHARDS'
        : mood === 'approved'
          ? 'SLO 99.99% APPROVED'
          : 'SLO GREEN · 50K RPS',
    14,
    104.5
  );

  ctx.textAlign = 'right';
  ctx.fillStyle = phaseAccent;
  ctx.fillText(
    mood === 'alert_command'
      ? `SHIELD ${rt.deflectedProbesTotal}`
      : mood === 'dispatching'
        ? `${Math.round(Math.max(20, director.healProgress * 100))}% HEAL`
        : 'P99 <15ms',
    ART_W - 13,
    104.5
  );

  ctx.restore();
}

/**
 * Compact Living World Overlay for the 5-stage pipeline (`LivePacketTopologyCanvas.tsx`).
 */
export function drawPipelineLivingAccent(
  ctx: CanvasRenderingContext2D,
  framePhase: number,
  stageXs: readonly number[],
  nodeW: number,
  nodeY: number,
  nodeH: number,
  centerY: number,
  isCircuitOpen: boolean,
  isBreach: boolean
) {
  ctx.save();

  for (let i = 0; i < 3; i++) {
    const t = (framePhase * 0.24 + i * 0.333) % 1;
    const sx = 24 + t * 980;
    const sy = centerY - 22 + Math.sin(sx * 0.015 + i * 2) * 3.5;

    ctx.save();
    ctx.translate(sx, sy);
    ctx.beginPath();
    ctx.moveTo(7.5, 0);
    ctx.lineTo(-5, -4.2);
    ctx.lineTo(-2.2, 0);
    ctx.lineTo(-5, 4.2);
    ctx.closePath();
    ctx.fillStyle = '#22d3ee';
    ctx.fill();
    ctx.strokeStyle = '#ecfeff';
    ctx.lineWidth = 0.8;
    ctx.stroke();
    ctx.restore();
  }

  if (stageXs.length >= 4) {
    const cbX = stageXs[3] + nodeW * 0.5;
    const cbY = nodeY + nodeH * 0.5;
    ctx.save();
    ctx.setLineDash(isCircuitOpen || isBreach ? [10, 5] : [6, 8]);
    ctx.lineDashOffset = -framePhase * 34;
    ctx.strokeStyle = isCircuitOpen || isBreach ? '#f59e0b' : 'rgba(16, 185, 129, 0.58)';
    ctx.lineWidth = isCircuitOpen || isBreach ? 2.4 : 1.4;
    drawRoundedRectPath(ctx, cbX - nodeW * 0.5 - 6, cbY - nodeH * 0.5 - 6, nodeW + 12, nodeH + 12, 13);
    ctx.stroke();
    ctx.restore();
  }

  const botX =
    stageXs[2] + (Math.sin(framePhase * 0.75) * 0.5 + 0.5) * (stageXs[4] - stageXs[2] + nodeW * 0.5);
  const botY = nodeY - 17 + Math.sin(framePhase * 3.6) * 3;
  ctx.save();
  ctx.translate(botX, botY);
  ctx.strokeStyle = '#a7f3d0';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(-10, -4);
  ctx.lineTo(-3, -4);
  ctx.moveTo(3, -4);
  ctx.lineTo(10, -4);
  ctx.stroke();

  drawRoundedRectPath(ctx, -7, -2.5, 14, 8, 3.5);
  ctx.fillStyle = '#059669';
  ctx.fill();
  ctx.strokeStyle = '#6ee7b7';
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.fillStyle = '#ecfeff';
  ctx.fillRect(-0.8, -0.8, 1.6, 4.4);
  ctx.fillRect(-2.2, 0.6, 4.4, 1.6);
  ctx.restore();

  ctx.restore();
}
