import * as THREE from 'three';
import { getFactionVehicle, type FactionId } from '../factions/index.ts';
import {
  createFactionVehicleVisual,
  prewarmFactionVehicleCache,
  type FactionVehicleVisual,
} from '../player/factionVehicleVisuals.ts';
import { FORM_ACCENT_CSS, FORM_ACCENT_HEX } from '../player/formShared.ts';
import { MorphFlashEffect } from '../player/morphEffect.ts';
import {
  ALL_PLAYER_FORM_IDS,
  clampScalar,
  expDampFactor,
  type CycleMotionState,
  type PlayerFormId,
} from '../player/types.ts';
import {
  isAiPilotId,
  MAX_AI_PILOTS,
  netClockNow,
  wrapSignedAngle,
  type PosePacket,
} from './protocol.ts';

/** Maximum simultaneous remote human pilot slots (8 total humans = 1 local + 7 remote). */
export const MAX_REMOTE_SLOTS = 7;

/** Total pre-allocated remote + AI pilot slots (`7` human + `6` autonomous AI = `13`). */
export const MAX_TOTAL_REMOTE_SLOTS = MAX_REMOTE_SLOTS + MAX_AI_PILOTS;

/** Buffered interpolation delay in milliseconds for smooth jitter absorption. */
export const REMOTE_INTERP_DELAY_MS = 80;

const MAX_EXTRAPOLATION_MS = 180;
const SNAP_TELEPORT_DIST_SQ = 60 * 60;
const MAX_SAMPLE_BUFFER = 16;
const SAMPLE_RETENTION_MS = 1500;
const LABEL_HEIGHT_OFFSET = 2.8;
const DEFAULT_REMOTE_FACTION: FactionId = 'weavers';

export interface RemotePilotMetaPatch {
  readonly name?: string;
  readonly isAi?: boolean;
  readonly factionId?: FactionId | null;
  readonly isWingman?: boolean;
  readonly hasCrown?: boolean;
  readonly carryingFlag?: boolean;
}

export interface RemoteMapPilot {
  readonly playerId: number;
  readonly name: string;
  readonly isHost: boolean;
  readonly isAi: boolean;
  readonly factionId: FactionId | null;
  readonly isWingman: boolean;
  readonly hasCrown: boolean;
  readonly carryingFlag?: boolean;
  readonly formId: PlayerFormId;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly vx: number;
  readonly vz: number;
  readonly speed: number;
  readonly yaw: number;
  readonly boosting: boolean;
  readonly accentCss: string;
}

export interface ProjectedRemoteLabel {
  readonly playerId: number;
  readonly name: string;
  readonly isHost: boolean;
  readonly isAi: boolean;
  readonly factionId: FactionId | null;
  readonly isWingman: boolean;
  readonly hasCrown: boolean;
  readonly formId: PlayerFormId;
  readonly screenX: number;
  readonly screenY: number;
  readonly distanceMeters: number;
  readonly visible: boolean;
  readonly accentCss: string;
}

export interface RemotePlayerSnapshot {
  readonly playerId: number;
  readonly name: string;
  readonly isHost: boolean;
  readonly isAi: boolean;
  readonly factionId: FactionId | null;
  readonly isWingman: boolean;
  readonly hasCrown: boolean;
  readonly carryingFlag?: boolean;
  readonly isGameOver: boolean;
  readonly formId: PlayerFormId;
  readonly position: THREE.Vector3;
  readonly speed: number;
  readonly yaw: number;
  readonly boosting: boolean;
}

export interface RemotePlayerManagerOptions {
  readonly scene: THREE.Scene;
  /** Shared canonical `pipeline.vectorSurfaceMaterial` (zero new shaders). */
  readonly surfaceMaterial: THREE.ShaderMaterial;
  /** Registers every pre-allocated `tronRibbonEffect` material BEFORE `pipeline.prewarm()`. */
  readonly onMaterialCreated?: (material: THREE.ShaderMaterial) => void;
  readonly maxSlots?: number;
  readonly interpDelayMs?: number;
  readonly now?: () => number;
}

interface TimedPoseSample {
  timeMs: number;
  pose: PosePacket;
}

interface RemoteSlot {
  occupied: boolean;
  playerId: number;
  name: string;
  isHost: boolean;
  isAi: boolean;
  factionId: FactionId | null;
  visualFactionId: FactionId;
  isWingman: boolean;
  hasCrown: boolean;
  carryingFlag: boolean;
  directLocal: boolean;
  hasPose: boolean;
  activeFormId: PlayerFormId;
  readonly visuals: Record<PlayerFormId, FactionVehicleVisual>;
  readonly morphFlash: MorphFlashEffect;
  readonly samples: TimedPoseSample[];

  // Interpolated kinematic state (zero-allocation per frame)
  readonly position: THREE.Vector3;
  readonly velocity: THREE.Vector3;
  readonly forward: THREE.Vector3;
  readonly surfaceNormal: THREE.Vector3;
  yaw: number;
  aimYaw: number;
  pitchAngle: number;
  bankAngle: number;
  grounded: boolean;
  boosting: boolean;
  firingBeam: boolean;
  abyssSlingshotActive: boolean;
  isGameOver: boolean;
  integrityPct: number;
  airtime: number;
}

function defaultNow(): number {
  return netClockNow();
}

function lerpShortestAngle(a: number, b: number, t: number): number {
  return a + wrapSignedAngle(b - a) * t;
}

function hermiteScalar(p0: number, v0: number, p1: number, v1: number, dtSec: number, t: number): number {
  const t2 = t * t;
  const t3 = t2 * t;
  const h00 = 2 * t3 - 3 * t2 + 1;
  const h10 = t3 - 2 * t2 + t;
  const h01 = -2 * t3 + 3 * t2;
  const h11 = t3 - t2;
  return h00 * p0 + h10 * dtSec * v0 + h01 * p1 + h11 * dtSec * v1;
}

/**
 * Pre-allocated pool of remote human + AI pilot avatars (`MAX_TOTAL_REMOTE_SLOTS = 13`: 7 human + 6 AI).
 * Each slot pre-builds all 4 faction-swappable `FactionVehicleVisual` instances plus a `MorphFlashEffect`
 * using canonical `pipeline.vectorSurfaceMaterial` & tracked `tronRibbonEffect` shaders so joining,
 * switching factions, morphing, and leaving cause **zero** shader compiles and **zero** runtime material allocations.
 */
export class RemotePlayerManager {
  private readonly slots: RemoteSlot[] = [];
  private readonly interpDelayMs: number;
  private readonly now: () => number;
  private readonly playerSlotMap = new Map<number, RemoteSlot>();

  private readonly tmpProjectPos = new THREE.Vector3();

  constructor(options: RemotePlayerManagerOptions) {
    const maxSlots = Math.max(1, Math.floor(options.maxSlots ?? MAX_TOTAL_REMOTE_SLOTS));
    this.interpDelayMs = Math.max(0, options.interpDelayMs ?? REMOTE_INTERP_DELAY_MS);
    this.now = options.now ?? defaultNow;

    // Pre-populate all 16 cached faction hull & animated-part geometries once before prewarm()
    prewarmFactionVehicleCache();

    const visualOpts = {
      surfaceMaterial: options.surfaceMaterial,
      onMaterialCreated: options.onMaterialCreated,
      preallocateMaxTrails: true,
    };

    for (let i = 0; i < maxSlots; i++) {
      const visuals: Record<PlayerFormId, FactionVehicleVisual> = {
        cycle: createFactionVehicleVisual(DEFAULT_REMOTE_FACTION, 'cycle', visualOpts),
        hover_prism: createFactionVehicleVisual(DEFAULT_REMOTE_FACTION, 'hover_prism', visualOpts),
        delta_wing: createFactionVehicleVisual(DEFAULT_REMOTE_FACTION, 'delta_wing', visualOpts),
        siege_monolith: createFactionVehicleVisual(
          DEFAULT_REMOTE_FACTION,
          'siege_monolith',
          visualOpts,
        ),
      };

      for (const formId of ALL_PLAYER_FORM_IDS) {
        const visual = visuals[formId];
        visual.mount(options.scene);
        visual.setVisible(false);
      }

      const morphFlash = new MorphFlashEffect({
        onMaterialCreated: options.onMaterialCreated,
      });
      options.scene.add(morphFlash.group);

      this.slots.push({
        occupied: false,
        playerId: -1,
        name: '',
        isHost: false,
        isAi: false,
        factionId: null,
        visualFactionId: DEFAULT_REMOTE_FACTION,
        isWingman: false,
        hasCrown: false,
        carryingFlag: false,
        directLocal: false,
        hasPose: false,
        activeFormId: 'cycle',
        visuals,
        morphFlash,
        samples: [],
        position: new THREE.Vector3(),
        velocity: new THREE.Vector3(),
        forward: new THREE.Vector3(0, 0, -1),
        surfaceNormal: new THREE.Vector3(0, 1, 0),
        yaw: 0,
        aimYaw: 0,
        pitchAngle: 0,
        bankAngle: 0,
        grounded: true,
        boosting: false,
        firingBeam: false,
        abyssSlingshotActive: false,
        isGameOver: false,
        integrityPct: 100,
        airtime: 0,
      });
    }
  }

  getSlotCapacity(): number {
    return this.slots.length;
  }

  getActiveCount(): number {
    return this.playerSlotMap.size;
  }

  onPlayerJoined(
    playerId: number,
    name: string,
    isHost = false,
    meta?: RemotePilotMetaPatch,
  ): boolean {
    const existing = this.playerSlotMap.get(playerId);
    if (existing) {
      existing.name = name;
      existing.isHost = isHost;
      this.applyMetaPatch(existing, meta);
      return true;
    }

    const freeSlot = this.slots.find((slot) => !slot.occupied);
    if (!freeSlot) return false;

    freeSlot.occupied = true;
    freeSlot.playerId = playerId;
    freeSlot.name = name;
    freeSlot.isHost = isHost;
    freeSlot.isAi = meta?.isAi ?? isAiPilotId(playerId);
    freeSlot.factionId = meta?.factionId ?? null;
    this.syncSlotFactionVisuals(freeSlot);
    freeSlot.isWingman = meta?.isWingman ?? false;
    freeSlot.hasCrown = meta?.hasCrown ?? false;
    freeSlot.carryingFlag = meta?.carryingFlag ?? false;
    freeSlot.directLocal = false;
    freeSlot.hasPose = false;
    freeSlot.activeFormId = 'cycle';
    freeSlot.samples.length = 0;
    freeSlot.position.set(0, 0, 0);
    freeSlot.velocity.set(0, 0, 0);
    freeSlot.forward.set(0, 0, -1);
    freeSlot.surfaceNormal.set(0, 1, 0);
    freeSlot.yaw = 0;
    freeSlot.aimYaw = 0;
    freeSlot.pitchAngle = 0;
    freeSlot.bankAngle = 0;
    freeSlot.grounded = true;
    freeSlot.boosting = false;
    freeSlot.firingBeam = false;
    freeSlot.abyssSlingshotActive = false;
    freeSlot.isGameOver = false;
    freeSlot.integrityPct = 100;
    freeSlot.airtime = 0;

    this.hideAllVisuals(freeSlot);
    freeSlot.morphFlash.reset();

    this.playerSlotMap.set(playerId, freeSlot);
    return true;
  }

  /** Returns the active visual faction rendered for a given pilot slot (or `null` if unknown). */
  getSlotVisualFaction(playerId: number): FactionId | null {
    const slot = this.playerSlotMap.get(playerId);
    return slot ? slot.visualFactionId : null;
  }

  setSlotMeta(playerId: number, meta: RemotePilotMetaPatch): boolean {
    const slot = this.playerSlotMap.get(playerId);
    if (!slot) return false;
    this.applyMetaPatch(slot, meta);
    return true;
  }

  onPlayerLeft(playerId: number): void {
    const slot = this.playerSlotMap.get(playerId);
    if (!slot) return;
    this.recycleSlot(slot);
    this.playerSlotMap.delete(playerId);
  }

  setHostPlayer(hostId: number | null): void {
    for (const slot of this.playerSlotMap.values()) {
      slot.isHost = hostId !== null && slot.playerId === hostId;
    }
  }

  /**
   * Writes a locally simulated pilot's pose (e.g. Solo/Host AI Pilots) directly onto its slot,
   * bypassing the 80ms network interpolation buffer while driving all 4 `PlayerFormVisual`s,
   * `MorphFlashEffect`, minimap dots, and projected screen labels with zero latency.
   */
  setDirectLocalPose(
    pilotId: number,
    pose: PosePacket,
    meta?: RemotePilotMetaPatch,
  ): boolean {
    let slot = this.playerSlotMap.get(pilotId);
    if (!slot) {
      const defaultName = meta?.name ?? (isAiPilotId(pilotId) ? `AI-${pilotId}` : `PILOT-${pilotId}`);
      const allocated = this.onPlayerJoined(pilotId, defaultName, false, {
        isAi: isAiPilotId(pilotId),
        ...meta,
      });
      if (!allocated) return false;
      slot = this.playerSlotMap.get(pilotId)!;
    } else if (meta) {
      this.applyMetaPatch(slot, meta);
    }

    const hadPose = slot.hasPose;
    const prevX = slot.position.x;
    const prevY = slot.position.y;
    const prevZ = slot.position.z;
    const dx = pose.x - prevX;
    const dy = pose.y - prevY;
    const dz = pose.z - prevZ;
    const distSq = dx * dx + dy * dy + dz * dz;
    const shouldResetTrail = !hadPose || distSq > 14 * 14 || Math.abs(dy) > 6.0;

    slot.directLocal = true;
    slot.hasPose = true;
    slot.samples.length = 0;

    slot.position.set(pose.x, pose.y, pose.z);
    slot.velocity.set(pose.vx, pose.vy, pose.vz);
    slot.yaw = pose.yaw;
    slot.aimYaw = pose.aimYaw;
    slot.pitchAngle = pose.pitchAngle;
    slot.bankAngle = pose.bankAngle;
    this.applyFlagsFromPose(slot, pose);

    if (slot.isGameOver) {
      this.hideAllVisuals(slot);
    } else if (!hadPose) {
      this.activateForm(slot, pose.formId, false);
    } else if (pose.formId !== slot.activeFormId) {
      this.activateForm(slot, pose.formId, true);
    }
    if (!slot.isGameOver && shouldResetTrail) {
      slot.visuals[slot.activeFormId].resetTrail();
    }
    return true;
  }

  /** Clears all recorded light-ribbon wake trails across every pre-allocated remote/AI slot. */
  resetAllTrails(): void {
    for (const slot of this.slots) {
      for (const formId of ALL_PLAYER_FORM_IDS) {
        slot.visuals[formId].resetTrail();
      }
    }
  }

  onPoseReceived(playerId: number, pose: PosePacket, receivedAtMs = this.now()): void {
    let slot = this.playerSlotMap.get(playerId);
    if (!slot) {
      const allocated = this.onPlayerJoined(
        playerId,
        isAiPilotId(playerId) ? `AI-${playerId}` : `PILOT-${playerId}`,
        false,
        { isAi: isAiPilotId(playerId) },
      );
      if (!allocated) return;
      slot = this.playerSlotMap.get(playerId)!;
    }

    slot.directLocal = false;

    // Keep sample timestamps monotonic even if a clock tick duplicates
    const last = slot.samples[slot.samples.length - 1];
    const timeMs = last && receivedAtMs <= last.timeMs ? last.timeMs + 1 : receivedAtMs;

    slot.samples.push({ timeMs, pose: { ...pose } });

    const cutoff = timeMs - SAMPLE_RETENTION_MS;
    while (slot.samples.length > MAX_SAMPLE_BUFFER || (slot.samples.length > 2 && slot.samples[0]!.timeMs < cutoff)) {
      slot.samples.shift();
    }

    if (!slot.hasPose) {
      slot.hasPose = true;
      slot.position.set(pose.x, pose.y, pose.z);
      slot.velocity.set(pose.vx, pose.vy, pose.vz);
      slot.yaw = pose.yaw;
      slot.aimYaw = pose.aimYaw;
      slot.pitchAngle = pose.pitchAngle;
      slot.bankAngle = pose.bankAngle;
      this.applyFlagsFromPose(slot, pose);
      if (!slot.isGameOver) {
        this.activateForm(slot, pose.formId, false);
      }
    } else if (!slot.isGameOver && !pose.isGameOver && pose.formId !== slot.activeFormId) {
      this.activateForm(slot, pose.formId, true);
    }
  }

  onMorphReceived(playerId: number, formId: PlayerFormId, pos?: [number, number, number]): void {
    const slot = this.playerSlotMap.get(playerId);
    if (!slot) return;
    if (pos) {
      slot.position.set(pos[0], pos[1], pos[2]);
    }
    if (slot.isGameOver) {
      slot.activeFormId = formId;
      this.hideAllVisuals(slot);
      return;
    }
    if (slot.hasPose) {
      this.activateForm(slot, formId, true);
    } else {
      slot.activeFormId = formId;
      slot.morphFlash.trigger(slot.position, FORM_ACCENT_HEX[formId]);
    }
  }

  clearAll(): void {
    for (const slot of this.slots) {
      if (slot.occupied) {
        this.recycleSlot(slot);
      }
    }
    this.playerSlotMap.clear();
  }

  update(dt: number, elapsedSec = 0, nowMs = this.now()): void {
    const safeDt = clampScalar(dt, 0, 0.1);
    const renderTimeMs = nowMs - this.interpDelayMs;
    const damp = expDampFactor(14, safeDt);

    for (const slot of this.playerSlotMap.values()) {
      slot.morphFlash.update(safeDt, elapsedSec);

      if (!slot.hasPose) {
        continue;
      }
      if (!slot.directLocal) {
        if (slot.samples.length === 0) continue;
        this.sampleSlotPose(slot, renderTimeMs, damp);
      }

      if (slot.isGameOver) {
        this.hideAllVisuals(slot);
        continue;
      }

      const sinY = Math.sin(slot.yaw);
      const cosY = Math.cos(slot.yaw);
      slot.forward.set(-sinY, 0, -cosY);
      slot.surfaceNormal.set(0, 1, 0);

      const speed = slot.velocity.length();
      const forwardSpeed = Math.max(0, slot.velocity.dot(slot.forward));
      if (slot.grounded) {
        slot.airtime = 0;
      } else {
        slot.airtime += safeDt;
      }

      const activeSpec = getFactionVehicle(slot.visualFactionId, slot.activeFormId);
      const syntheticState: CycleMotionState = {
        position: slot.position,
        velocity: slot.velocity,
        forward: slot.forward,
        surfaceNormal: slot.surfaceNormal,
        speed,
        forwardSpeed,
        maxSpeed: activeSpec.boostSpeed,
        yaw: slot.yaw,
        aimYaw: slot.aimYaw,
        bankAngle: slot.bankAngle,
        pitchAngle: slot.pitchAngle,
        grounded: slot.grounded,
        boosting: slot.boosting,
        airtime: slot.airtime,
        respawnFlash: 0,
        formId: slot.activeFormId,
        morphFlash: slot.morphFlash.isActive ? 1 : 0,
        altitude: slot.position.y,
        integrity: slot.integrityPct,
        maxIntegrity: 100,
        abyssSlingshotActive: slot.abyssSlingshotActive,
        surfaceType: 'highway',
        biomeId: 'origamiReach',
        mode: 'normal',
        isGameOver: slot.isGameOver,
        derezzCount: 0,
      };

      const activeVisual = slot.visuals[slot.activeFormId];
      activeVisual.update(safeDt, syntheticState, elapsedSec);
    }
  }

  /** Returns `true` iff any of the 4 vehicle form meshes for `playerId` is currently visible in the 3D scene. */
  isSlotVisible(playerId: number): boolean {
    const slot = this.playerSlotMap.get(playerId);
    if (!slot) return false;
    for (const formId of ALL_PLAYER_FORM_IDS) {
      if (slot.visuals[formId].group.visible) return true;
    }
    return false;
  }

  /** Returns all currently allocated AI pilot slot IDs (including derezzed/hidden slots) for clean roster shrinking. */
  getActiveAiPlayerIds(): number[] {
    const ids: number[] = [];
    for (const slot of this.playerSlotMap.values()) {
      if (slot.isAi) ids.push(slot.playerId);
    }
    return ids;
  }

  getRemotePlayerState(playerId: number): RemotePlayerSnapshot | null {
    const slot = this.playerSlotMap.get(playerId);
    if (!slot || !slot.hasPose) return null;
    return {
      playerId: slot.playerId,
      name: slot.name,
      isHost: slot.isHost,
      isAi: slot.isAi,
      factionId: slot.factionId,
      isWingman: slot.isWingman,
      hasCrown: slot.hasCrown,
      carryingFlag: slot.carryingFlag,
      isGameOver: slot.isGameOver,
      formId: slot.activeFormId,
      position: slot.position.clone(),
      speed: slot.velocity.length(),
      yaw: slot.yaw,
      boosting: slot.boosting,
    };
  }

  /** Returns lightweight pilot snapshots for the Corner Minimap & Tactical World Map chevrons. */
  getRemoteMapPilots(): RemoteMapPilot[] {
    const result: RemoteMapPilot[] = [];
    for (const slot of this.playerSlotMap.values()) {
      if (!slot.hasPose || slot.isGameOver) continue;
      result.push({
        playerId: slot.playerId,
        name: slot.name,
        isHost: slot.isHost,
        isAi: slot.isAi,
        factionId: slot.factionId,
        isWingman: slot.isWingman,
        hasCrown: slot.hasCrown,
        carryingFlag: slot.carryingFlag,
        formId: slot.activeFormId,
        x: slot.position.x,
        y: slot.position.y,
        z: slot.position.z,
        vx: slot.velocity.x,
        vz: slot.velocity.z,
        speed: slot.velocity.length(),
        yaw: slot.yaw,
        boosting: slot.boosting,
        accentCss: FORM_ACCENT_CSS[slot.activeFormId],
      });
    }
    return result;
  }

  /** Projects remote pilot world positions into viewport pixel coordinates for DOM callsign badges. */
  getProjectedLabels(
    camera: THREE.Camera,
    viewportW: number,
    viewportH: number,
  ): ProjectedRemoteLabel[] {
    const labels: ProjectedRemoteLabel[] = [];
    if (viewportW <= 0 || viewportH <= 0) return labels;

    for (const slot of this.playerSlotMap.values()) {
      if (!slot.hasPose || slot.isGameOver) continue;

      this.tmpProjectPos.set(
        slot.position.x,
        slot.position.y + LABEL_HEIGHT_OFFSET,
        slot.position.z,
      );
      const distanceMeters = camera.position.distanceTo(slot.position);
      this.tmpProjectPos.project(camera);

      const inFront = this.tmpProjectPos.z >= -1 && this.tmpProjectPos.z <= 1;
      const inBounds =
        this.tmpProjectPos.x >= -1.1 &&
        this.tmpProjectPos.x <= 1.1 &&
        this.tmpProjectPos.y >= -1.1 &&
        this.tmpProjectPos.y <= 1.1;

      const screenX = (this.tmpProjectPos.x * 0.5 + 0.5) * viewportW;
      const screenY = (-this.tmpProjectPos.y * 0.5 + 0.5) * viewportH;

      labels.push({
        playerId: slot.playerId,
        name: slot.name,
        isHost: slot.isHost,
        isAi: slot.isAi,
        factionId: slot.factionId,
        isWingman: slot.isWingman,
        hasCrown: slot.hasCrown,
        formId: slot.activeFormId,
        screenX,
        screenY,
        distanceMeters,
        visible: inFront && inBounds,
        accentCss: FORM_ACCENT_CSS[slot.activeFormId],
      });
    }

    return labels;
  }

  dispose(): void {
    this.clearAll();
    for (const slot of this.slots) {
      for (const formId of ALL_PLAYER_FORM_IDS) {
        slot.visuals[formId].dispose();
      }
      slot.morphFlash.dispose();
    }
    this.slots.length = 0;
  }

  private sampleSlotPose(slot: RemoteSlot, renderTimeMs: number, damp: number): void {
    const samples = slot.samples;
    const count = samples.length;
    if (count === 0) return;

    const first = samples[0]!;
    const latest = samples[count - 1]!;

    if (count === 1 || renderTimeMs <= first.timeMs) {
      const p = first.pose;
      slot.position.set(p.x, p.y, p.z);
      slot.velocity.set(p.vx, p.vy, p.vz);
      slot.yaw = p.yaw;
      slot.aimYaw = p.aimYaw;
      slot.pitchAngle += (p.pitchAngle - slot.pitchAngle) * damp;
      slot.bankAngle += (p.bankAngle - slot.bankAngle) * damp;
      this.applyFlagsFromPose(slot, p);
      return;
    }

    if (renderTimeMs >= latest.timeMs) {
      const extrapMs = Math.min(MAX_EXTRAPOLATION_MS, renderTimeMs - latest.timeMs);
      const extrapSec = extrapMs * 0.001;
      const decay = Math.exp(-extrapSec * 2.5);
      const p = latest.pose;
      slot.position.set(
        p.x + p.vx * extrapSec * decay,
        p.y + p.vy * extrapSec * decay,
        p.z + p.vz * extrapSec * decay,
      );
      slot.velocity.set(p.vx * decay, p.vy * decay, p.vz * decay);
      slot.yaw = p.yaw;
      slot.aimYaw = p.aimYaw;
      slot.pitchAngle += (p.pitchAngle - slot.pitchAngle) * damp;
      slot.bankAngle += (p.bankAngle - slot.bankAngle) * damp;
      this.applyFlagsFromPose(slot, p);
      return;
    }

    // Find bracketing pair samples[i] <= renderTimeMs <= samples[i + 1]
    let idx = count - 2;
    for (let i = count - 2; i >= 0; i--) {
      if (samples[i]!.timeMs <= renderTimeMs) {
        idx = i;
        break;
      }
    }

    const a = samples[idx]!;
    const b = samples[idx + 1]!;
    const spanMs = Math.max(1, b.timeMs - a.timeMs);
    const spanSec = spanMs * 0.001;
    const t = clampScalar((renderTimeMs - a.timeMs) / spanMs, 0, 1);

    const dx = b.pose.x - a.pose.x;
    const dy = b.pose.y - a.pose.y;
    const dz = b.pose.z - a.pose.z;
    const distSq = dx * dx + dy * dy + dz * dz;

    if (distSq > SNAP_TELEPORT_DIST_SQ) {
      const target = t >= 0.5 ? b.pose : a.pose;
      slot.position.set(target.x, target.y, target.z);
      slot.visuals[slot.activeFormId].resetTrail();
    } else {
      slot.position.set(
        hermiteScalar(a.pose.x, a.pose.vx, b.pose.x, b.pose.vx, spanSec, t),
        hermiteScalar(a.pose.y, a.pose.vy, b.pose.y, b.pose.vy, spanSec, t),
        hermiteScalar(a.pose.z, a.pose.vz, b.pose.z, b.pose.vz, spanSec, t),
      );
    }

    slot.velocity.set(
      a.pose.vx + (b.pose.vx - a.pose.vx) * t,
      a.pose.vy + (b.pose.vy - a.pose.vy) * t,
      a.pose.vz + (b.pose.vz - a.pose.vz) * t,
    );
    slot.yaw = lerpShortestAngle(a.pose.yaw, b.pose.yaw, t);
    slot.aimYaw = lerpShortestAngle(a.pose.aimYaw, b.pose.aimYaw, t);

    const targetPitch = a.pose.pitchAngle + (b.pose.pitchAngle - a.pose.pitchAngle) * t;
    const targetBank = a.pose.bankAngle + (b.pose.bankAngle - a.pose.bankAngle) * t;
    slot.pitchAngle += (targetPitch - slot.pitchAngle) * damp;
    slot.bankAngle += (targetBank - slot.bankAngle) * damp;

    this.applyFlagsFromPose(slot, t >= 0.5 ? b.pose : a.pose);
  }

  private syncSlotFactionVisuals(slot: RemoteSlot): void {
    const nextFaction: FactionId = slot.factionId ?? DEFAULT_REMOTE_FACTION;
    if (slot.visualFactionId === nextFaction) return;
    slot.visualFactionId = nextFaction;
    for (const formId of ALL_PLAYER_FORM_IDS) {
      slot.visuals[formId].setFaction(nextFaction);
    }
  }

  private applyMetaPatch(slot: RemoteSlot, meta?: RemotePilotMetaPatch): void {
    if (!meta) return;
    if (meta.name !== undefined) slot.name = meta.name;
    if (meta.isAi !== undefined) slot.isAi = meta.isAi;
    if (meta.factionId !== undefined) {
      slot.factionId = meta.factionId;
      this.syncSlotFactionVisuals(slot);
    }
    if (meta.isWingman !== undefined) slot.isWingman = meta.isWingman;
    if (meta.hasCrown !== undefined) slot.hasCrown = meta.hasCrown;
    if (meta.carryingFlag !== undefined) slot.carryingFlag = meta.carryingFlag;
  }

  private applyFlagsFromPose(slot: RemoteSlot, pose: PosePacket): void {
    const wasGameOver = slot.isGameOver;
    slot.grounded = pose.grounded;
    slot.boosting = pose.boosting;
    slot.firingBeam = pose.firingBeam;
    slot.abyssSlingshotActive = pose.abyssSlingshotActive;
    slot.isGameOver = pose.isGameOver;
    slot.integrityPct = pose.integrityPct;
    if (pose.hasCrown !== undefined) slot.hasCrown = pose.hasCrown;
    if (pose.isWingman !== undefined) slot.isWingman = pose.isWingman;
    if (pose.carryingFlag !== undefined) slot.carryingFlag = pose.carryingFlag;

    if (slot.isGameOver) {
      this.hideAllVisuals(slot);
      slot.morphFlash.reset();
    } else if (wasGameOver) {
      this.activateForm(slot, pose.formId, false);
      slot.visuals[slot.activeFormId].resetTrail();
    }
  }

  private activateForm(slot: RemoteSlot, nextFormId: PlayerFormId, triggerFlash: boolean): void {
    for (const formId of ALL_PLAYER_FORM_IDS) {
      const visual = slot.visuals[formId];
      if (formId === nextFormId) {
        visual.setVisible(true);
        if (slot.activeFormId !== nextFormId) {
          visual.resetTrail();
        }
      } else {
        visual.setVisible(false);
      }
    }
    slot.activeFormId = nextFormId;
    if (triggerFlash) {
      slot.morphFlash.trigger(slot.position, FORM_ACCENT_HEX[nextFormId]);
    }
  }

  private hideAllVisuals(slot: RemoteSlot): void {
    for (const formId of ALL_PLAYER_FORM_IDS) {
      slot.visuals[formId].setVisible(false);
    }
  }

  private recycleSlot(slot: RemoteSlot): void {
    this.hideAllVisuals(slot);
    slot.morphFlash.reset();
    slot.occupied = false;
    slot.playerId = -1;
    slot.name = '';
    slot.isHost = false;
    slot.isAi = false;
    slot.factionId = null;
    slot.isWingman = false;
    slot.hasCrown = false;
    slot.carryingFlag = false;
    slot.directLocal = false;
    slot.hasPose = false;
    slot.activeFormId = 'cycle';
    slot.samples.length = 0;
  }
}
