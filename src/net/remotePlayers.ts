import * as THREE from 'three';
import { createDeltaWingFormDefinition } from '../player/deltaWingForm.ts';
import type { PlayerFormDefinition, PlayerFormVisual } from '../player/formRegistry.ts';
import { FORM_ACCENT_CSS, FORM_ACCENT_HEX } from '../player/formShared.ts';
import { createHoverPrismFormDefinition } from '../player/hoverPrismForm.ts';
import { MorphFlashEffect } from '../player/morphEffect.ts';
import { createSiegeMonolithFormDefinition } from '../player/siegeMonolithForm.ts';
import {
  ALL_PLAYER_FORM_IDS,
  clampScalar,
  expDampFactor,
  type CycleMotionState,
  type PlayerFormId,
} from '../player/types.ts';
import { createVectorCycleFormDefinition } from '../player/vectorCycleForm.ts';
import { netClockNow, wrapSignedAngle, type PosePacket } from './protocol.ts';

/** Maximum simultaneous remote pilot slots pre-allocated in the pool (8 total players = 1 local + 7 remote). */
export const MAX_REMOTE_SLOTS = 7;

/** Buffered interpolation delay in milliseconds for smooth jitter absorption. */
export const REMOTE_INTERP_DELAY_MS = 80;

const MAX_EXTRAPOLATION_MS = 180;
const SNAP_TELEPORT_DIST_SQ = 60 * 60;
const MAX_SAMPLE_BUFFER = 16;
const SAMPLE_RETENTION_MS = 1500;
const LABEL_HEIGHT_OFFSET = 2.8;

export interface RemoteMapPilot {
  readonly playerId: number;
  readonly name: string;
  readonly isHost: boolean;
  readonly formId: PlayerFormId;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly boosting: boolean;
  readonly accentCss: string;
}

export interface ProjectedRemoteLabel {
  readonly playerId: number;
  readonly name: string;
  readonly isHost: boolean;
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
  readonly formId: PlayerFormId;
  readonly position: THREE.Vector3;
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
  hasPose: boolean;
  activeFormId: PlayerFormId;
  readonly visuals: Record<PlayerFormId, PlayerFormVisual>;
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
 * Pre-allocated pool of remote player avatars (`MAX_REMOTE_SLOTS = 7`).
 * Each slot pre-builds all 4 `PlayerFormVisual` instances plus a `MorphFlashEffect` using
 * canonical `pipeline.vectorSurfaceMaterial` & tracked `tronRibbonEffect` shaders so joining,
 * morphing, and leaving cause **zero** shader compiles and **zero** runtime geometry allocations.
 */
export class RemotePlayerManager {
  private readonly slots: RemoteSlot[] = [];
  private readonly formDefs: Record<PlayerFormId, PlayerFormDefinition>;
  private readonly interpDelayMs: number;
  private readonly now: () => number;
  private readonly playerSlotMap = new Map<number, RemoteSlot>();

  private readonly tmpProjectPos = new THREE.Vector3();

  constructor(options: RemotePlayerManagerOptions) {
    const maxSlots = Math.max(1, Math.floor(options.maxSlots ?? MAX_REMOTE_SLOTS));
    this.interpDelayMs = Math.max(0, options.interpDelayMs ?? REMOTE_INTERP_DELAY_MS);
    this.now = options.now ?? defaultNow;

    this.formDefs = {
      cycle: createVectorCycleFormDefinition(),
      hover_prism: createHoverPrismFormDefinition(),
      delta_wing: createDeltaWingFormDefinition(),
      siege_monolith: createSiegeMonolithFormDefinition(),
    };

    const visualOpts = {
      surfaceMaterial: options.surfaceMaterial,
      onMaterialCreated: options.onMaterialCreated,
    };

    for (let i = 0; i < maxSlots; i++) {
      const visuals: Record<PlayerFormId, PlayerFormVisual> = {
        cycle: this.formDefs.cycle.createVisual(visualOpts),
        hover_prism: this.formDefs.hover_prism.createVisual(visualOpts),
        delta_wing: this.formDefs.delta_wing.createVisual(visualOpts),
        siege_monolith: this.formDefs.siege_monolith.createVisual(visualOpts),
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

  onPlayerJoined(playerId: number, name: string, isHost = false): boolean {
    const existing = this.playerSlotMap.get(playerId);
    if (existing) {
      existing.name = name;
      existing.isHost = isHost;
      return true;
    }

    const freeSlot = this.slots.find((slot) => !slot.occupied);
    if (!freeSlot) return false;

    freeSlot.occupied = true;
    freeSlot.playerId = playerId;
    freeSlot.name = name;
    freeSlot.isHost = isHost;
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

  onPoseReceived(playerId: number, pose: PosePacket, receivedAtMs = this.now()): void {
    let slot = this.playerSlotMap.get(playerId);
    if (!slot) {
      const allocated = this.onPlayerJoined(playerId, `PILOT-${playerId}`, false);
      if (!allocated) return;
      slot = this.playerSlotMap.get(playerId)!;
    }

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
      slot.grounded = pose.grounded;
      slot.boosting = pose.boosting;
      slot.firingBeam = pose.firingBeam;
      slot.abyssSlingshotActive = pose.abyssSlingshotActive;
      slot.isGameOver = pose.isGameOver;
      slot.integrityPct = pose.integrityPct;
      this.activateForm(slot, pose.formId, false);
    } else if (pose.formId !== slot.activeFormId) {
      this.activateForm(slot, pose.formId, true);
    }
  }

  onMorphReceived(playerId: number, formId: PlayerFormId, pos?: [number, number, number]): void {
    const slot = this.playerSlotMap.get(playerId);
    if (!slot) return;
    if (pos) {
      slot.position.set(pos[0], pos[1], pos[2]);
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

      if (!slot.hasPose || slot.samples.length === 0) {
        continue;
      }

      this.sampleSlotPose(slot, renderTimeMs, damp);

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

      const activeDef = this.formDefs[slot.activeFormId];
      const syntheticState: CycleMotionState = {
        position: slot.position,
        velocity: slot.velocity,
        forward: slot.forward,
        surfaceNormal: slot.surfaceNormal,
        speed,
        forwardSpeed,
        maxSpeed: activeDef.boostSpeed,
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

  getRemotePlayerState(playerId: number): RemotePlayerSnapshot | null {
    const slot = this.playerSlotMap.get(playerId);
    if (!slot || !slot.hasPose) return null;
    return {
      playerId: slot.playerId,
      name: slot.name,
      isHost: slot.isHost,
      formId: slot.activeFormId,
      position: slot.position.clone(),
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
        formId: slot.activeFormId,
        x: slot.position.x,
        y: slot.position.y,
        z: slot.position.z,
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

  private applyFlagsFromPose(slot: RemoteSlot, pose: PosePacket): void {
    slot.grounded = pose.grounded;
    slot.boosting = pose.boosting;
    slot.firingBeam = pose.firingBeam;
    slot.abyssSlingshotActive = pose.abyssSlingshotActive;
    slot.isGameOver = pose.isGameOver;
    slot.integrityPct = pose.integrityPct;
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
    slot.hasPose = false;
    slot.activeFormId = 'cycle';
    slot.samples.length = 0;
  }
}
