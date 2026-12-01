import * as THREE from 'three';
import type { DestructionSystem } from '../destruction/destructionSystem.ts';
import type {
  BuiltStructureRecord,
  GraftKind,
  GraftedAdditionRecord,
} from '../destruction/sectorDelta.ts';
import {
  ALL_FACTION_IDS,
  FACTION_DEFINITIONS,
  FactionSystem,
  biomeToOwnerFaction,
  pickCompetingFaction,
  type FactionId,
  type FactionStructureBlueprintId,
} from '../factions/index.ts';
import type { DataStreamKind, DataStreamSystem } from '../fx/index.ts';
import { SeededRandom, mixHash32 } from '../geometry/index.ts';
import { createRibbonEffectMaterial } from '../render/index.ts';
import {
  ABYSS_Y,
  GRAFT_KIND_LABELS,
  SECTOR_SIZE,
  getDominantBiome,
  worldToSectorCoord,
  type BiomeId,
  type GrandPlanTarget,
  type SectorManager,
  type SpatialParcel,
} from '../world/index.ts';
import {
  buildBuilderDroneGeometry,
  buildEnforcerGeometry,
  buildHarvesterGeometry,
  buildWireframeScaffoldGeometry,
  createUnitBeamGeometry,
  getFactionBlueprintSpec,
  orientUnitBeamMesh,
} from './actorGeometry.ts';
import type { TargetableEntity } from '../player/targetingSystem.ts';
import type { QuantaSystem } from './quantaSystem.ts';

export type ActorRole = 'harvester' | 'builder' | 'enforcer';

export interface ActorHit {
  readonly actorId: string;
  readonly role: ActorRole;
  readonly factionId: FactionId;
  readonly point: THREE.Vector3;
  readonly normal: THREE.Vector3;
  readonly distance: number;
}

export interface ActorDamageResult {
  readonly handled: boolean;
  readonly destroyed: boolean;
  readonly remainingHp: number;
  readonly factionId?: FactionId;
  readonly role?: ActorRole;
}

export interface StructureBuiltEvent {
  readonly id: string;
  readonly factionId: FactionId;
  readonly blueprintId: FactionStructureBlueprintId;
  readonly label: string;
  readonly parcelId: string;
  readonly position: THREE.Vector3;
  readonly sx?: number;
  readonly sz?: number;
  readonly record?: BuiltStructureRecord;
}

export interface GrandPlanProgressEvent {
  readonly kind: 'stage_expansion' | 'cross_faction_graft';
  readonly factionId: FactionId;
  readonly megastructureId?: string;
  readonly stage?: number;
  readonly graftKind?: GraftKind;
  readonly label: string;
  readonly position: THREE.Vector3;
  readonly sx?: number;
  readonly sz?: number;
  readonly graftRecord?: GraftedAdditionRecord;
}

export interface ActorDestroyedEvent {
  readonly actorId: string;
  readonly role: ActorRole;
  readonly factionId: FactionId;
  readonly position: THREE.Vector3;
}

export interface GateDispatchEvent {
  readonly gateId: string;
  readonly factionId: FactionId;
  readonly role: ActorRole;
  readonly position: THREE.Vector3;
  readonly telegraphSec: number;
}

export interface RelayGateRuntimeState {
  readonly gateId: string;
  readonly parcelId: string;
  readonly factionId: FactionId;
  readonly position: readonly [number, number, number];
  readonly spawnPoint: readonly [number, number, number];
  readonly sx: number;
  readonly sz: number;
  live: boolean;
  waveRemaining: number;
  activeEnforcerIds: string[];
  cooldownRemaining: number;
  dispatching: boolean;
  dispatchRole: ActorRole | null;
  dispatchFactionId: FactionId | null;
  dispatchTimer: number;
  dispatchDuration: number;
  beamSlot: number;
  demoHoldTimer: number;
}

export interface MapActorSnapshot {
  readonly id: string;
  readonly role: ActorRole;
  readonly factionId: FactionId;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly headingRad: number;
  readonly hostile: boolean;
  readonly returning: boolean;
}

export interface SyncableActorSnapshot {
  readonly id: string;
  readonly role: ActorRole;
  readonly factionId: FactionId;
  readonly position: THREE.Vector3;
  readonly state: 'patrol' | 'approach' | 'working' | 'pursue' | 'return';
  readonly builderTaskKind: 'parcel' | 'stage_expansion' | 'cross_faction_graft' | null;
  readonly grandPlanMegaId: string | null;
  readonly buildProgress: number;
  readonly overchargeRemaining: number;
  readonly overchargeMultiplier: number;
}

export interface ActorSystemStats {
  readonly total: number;
  readonly harvesters: number;
  readonly builders: number;
  readonly enforcers: number;
  readonly builtStructures: number;
  readonly distantTransforms: number;
  readonly activeHostileBolts: number;
  readonly liveRelayGates: number;
  readonly destroyedRelayGates: number;
  readonly activeDispatches: number;
  readonly grandPlanStagesAdvanced: number;
  readonly graftedAdditions: number;
}

export interface ActorSystemOptions {
  scene: THREE.Scene;
  sectorManager: SectorManager;
  destructionSystem: DestructionSystem;
  factionSystem: FactionSystem;
  quantaSystem: QuantaSystem;
  /** Shared canonical tronVectorSurface ShaderMaterial (zero new shaders). */
  surfaceMaterial: THREE.ShaderMaterial;
  /** Optional visible 90-degree orthogonal data stream FX system. */
  dataStreamSystem?: DataStreamSystem;
  /** Registers tronRibbonEffect beam/bolt materials with RendererPipeline before prewarm(). */
  onMaterialCreated?: (material: THREE.ShaderMaterial) => void;
  onStructureBuilt?: (event: StructureBuiltEvent) => void;
  onGrandPlanProgress?: (event: GrandPlanProgressEvent) => void;
  onDataStreamEmit?: (kind: DataStreamKind, from: THREE.Vector3, to: THREE.Vector3) => void;
  onActorDestroyed?: (event: ActorDestroyedEvent) => void;
  onPlayerHit?: (
    damage: number,
    factionId: FactionId,
    point: THREE.Vector3,
    incomingDir?: THREE.Vector3,
  ) => void;
  onGateDispatchStart?: (event: GateDispatchEvent) => void;
  maxHarvesters?: number;
  maxBuilders?: number;
  maxEnforcers?: number;
  builderDurationSec?: number;
  abstractReuseIntervalSec?: number;
}

type BuilderTaskKind = 'parcel' | 'stage_expansion' | 'cross_faction_graft' | null;

interface ActorEntity {
  id: string;
  role: ActorRole;
  factionId: FactionId;
  mesh: THREE.Mesh;
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  targetPos: THREE.Vector3;
  hp: number;
  maxHp: number;
  hitRadius: number;
  state: 'patrol' | 'approach' | 'working' | 'pursue' | 'return';
  phase: number;
  orbitSide: number;
  homeGateId: string | null;
  homePos: THREE.Vector3;
  // Harvester fields
  targetStructureId: string | null;
  beamMesh: THREE.Mesh | null;
  beamEnd: THREE.Vector3;
  cutTickTimer: number;
  // Builder fields
  builderTaskKind: BuilderTaskKind;
  targetParcelId: string | null;
  grandPlanTargetId: string | null;
  grandPlanMegaId: string | null;
  grandPlanHostNodeId: string | null;
  grandPlanGraftKind: GraftKind | null;
  grandPlanYaw: number;
  targetSectorSX: number;
  targetSectorSZ: number;
  parcelGroundPos: THREE.Vector3;
  blueprintId: FactionStructureBlueprintId;
  buildProgress: number;
  buildDuration: number;
  blueprintStreamTimer: number;
  overchargeRemaining: number;
  overchargeMultiplier: number;
  scaffoldMesh: THREE.Mesh | null;
  projBeamA: THREE.Mesh | null;
  projBeamB: THREE.Mesh | null;
  // Enforcer fields
  fireCooldown: number;
  enforcerAlertCooldown: number;
  // Demo freeze timer (briefly holds staged tableau steady for inspection)
  demoLockTimer: number;
}

interface HostileBolt {
  mesh: THREE.Mesh;
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  factionId: FactionId;
  age: number;
  maxAge: number;
  active: boolean;
}

interface DispatchBeamSlot {
  mesh: THREE.Mesh;
  gateId: string | null;
}

export const GATE_AGGRO_RADIUS = 135;
export const DISPATCH_TELEGRAPH_SEC = 2.5;
export const UTILITY_TELEGRAPH_SEC = 0.85;
export const ENFORCER_WAVE_BUDGET = 2;
export const GATE_SUPPRESSION_COOLDOWN_SEC = 50;
export const ENFORCER_DISENGAGE_RADIUS = 175;
export const ENFORCER_SELF_DISENGAGE_RADIUS = 185;
const MAX_DISPATCH_BEAMS = 4;
const DISPATCH_BEAM_HEIGHT = 65;

const DEFAULT_MAX_HARVESTERS = 3;
const DEFAULT_MAX_BUILDERS = 3;
const DEFAULT_MAX_ENFORCERS = 3;
const DEFAULT_BUILDER_DURATION_SEC = 7.5;
const DEFAULT_ABSTRACT_REUSE_INTERVAL_SEC = 12.0;
const MAX_HOSTILE_BOLTS = 16;
const HOSTILE_BOLT_SPEED = 78;
const HOSTILE_BOLT_DAMAGE = 14;
const HARVESTER_CUT_INTERVAL = 0.45;
const HARVESTER_CUT_DAMAGE = 7.5;
const ACTOR_DESPAWN_RADIUS = 235;

/**
 * Living Autonomous Faction & Actor Ecosystem:
 * - Physical Faction Relay Gates anchor every local spawn with finite Enforcer wave budgets,
 *   2.5s vertical sky-beacon dispatch telegraphs, 50s suppression cooldowns, and clean return-to-gate disengagement.
 * - Harvesters and Builders emerge physically from live Relay Gates (0.85s emergence telegraph);
 *   silencing all local Relay Gates halts local spawning completely.
 * - Distant abstract reuse transforms unloaded cleared parcels over time.
 *
 * Strictly zero new shaders: all solid meshes share `tronVectorSurface`, all beams/bolts share `tronRibbonEffect`.
 */
export class ActorSystem {
  readonly group = new THREE.Group();

  private readonly sectorManager: SectorManager;
  private readonly destructionSystem: DestructionSystem;
  private readonly factionSystem: FactionSystem;
  private readonly quantaSystem: QuantaSystem;
  private readonly surfaceMaterial: THREE.ShaderMaterial;
  private readonly dataStreamSystem?: DataStreamSystem;

  private readonly onStructureBuilt?: (event: StructureBuiltEvent) => void;
  private readonly onGrandPlanProgress?: (event: GrandPlanProgressEvent) => void;
  private readonly onDataStreamEmit?: (
    kind: DataStreamKind,
    from: THREE.Vector3,
    to: THREE.Vector3,
  ) => void;
  private readonly onActorDestroyed?: (event: ActorDestroyedEvent) => void;
  private readonly onPlayerHit?: (
    damage: number,
    factionId: FactionId,
    point: THREE.Vector3,
    incomingDir?: THREE.Vector3,
  ) => void;
  private readonly onGateDispatchStart?: (event: GateDispatchEvent) => void;

  private readonly maxHarvesters: number;
  private readonly maxBuilders: number;
  private readonly maxEnforcers: number;
  private readonly builderDurationSec: number;
  private readonly abstractReuseIntervalSec: number;

  // Pre-built shared geometries & canonical ribbon materials (zero runtime compiles)
  private readonly harvesterGeoms = new Map<FactionId, THREE.BufferGeometry>();
  private readonly builderGeoms = new Map<FactionId, THREE.BufferGeometry>();
  private readonly enforcerGeoms = new Map<FactionId, THREE.BufferGeometry>();
  private readonly scaffoldGeoms = new Map<FactionId, THREE.BufferGeometry>();
  private readonly unitBeamGeom: THREE.BufferGeometry;

  private readonly harvesterBeamMat: THREE.ShaderMaterial;
  private readonly builderBeamMats = new Map<FactionId, THREE.ShaderMaterial>();
  private readonly hostileBoltMat: THREE.ShaderMaterial;
  private readonly dispatchBeamMat: THREE.ShaderMaterial;

  private readonly actors: ActorEntity[] = [];
  private readonly hostileBolts: HostileBolt[] = [];
  private readonly dispatchBeams: DispatchBeamSlot[] = [];
  private readonly relayGates = new Map<string, RelayGateRuntimeState>();
  private readonly knownStagedMegas = new Map<
    string,
    { sx: number; sz: number; biomeId: BiomeId; currentStage: number }
  >();
  private readonly rng = new SeededRandom(0x4b1d9e3f);

  private nextActorSeq = 1;
  private nextBuiltSeq = 1;
  private spawnCheckTimer = 0.4;
  private abstractReuseTimer = 0;
  private distantTransforms = 0;
  private grandPlanStagesAdvanced = 0;

  private readonly tmpVecA = new THREE.Vector3();
  private readonly tmpVecB = new THREE.Vector3();
  private readonly tmpVecC = new THREE.Vector3();
  private readonly tmpRay = new THREE.Ray();
  private readonly tmpSphere = new THREE.Sphere();

  constructor(options: ActorSystemOptions) {
    this.sectorManager = options.sectorManager;
    this.destructionSystem = options.destructionSystem;
    this.factionSystem = options.factionSystem;
    this.quantaSystem = options.quantaSystem;
    this.surfaceMaterial = options.surfaceMaterial;
    this.dataStreamSystem = options.dataStreamSystem;
    this.onStructureBuilt = options.onStructureBuilt;
    this.onGrandPlanProgress = options.onGrandPlanProgress;
    this.onDataStreamEmit = options.onDataStreamEmit;
    this.onActorDestroyed = options.onActorDestroyed;
    this.onPlayerHit = options.onPlayerHit;
    this.onGateDispatchStart = options.onGateDispatchStart;

    this.maxHarvesters = Math.max(0, Math.floor(options.maxHarvesters ?? DEFAULT_MAX_HARVESTERS));
    this.maxBuilders = Math.max(0, Math.floor(options.maxBuilders ?? DEFAULT_MAX_BUILDERS));
    this.maxEnforcers = Math.max(0, Math.floor(options.maxEnforcers ?? DEFAULT_MAX_ENFORCERS));
    this.builderDurationSec = Math.max(1.0, options.builderDurationSec ?? DEFAULT_BUILDER_DURATION_SEC);
    this.abstractReuseIntervalSec = Math.max(
      2.0,
      options.abstractReuseIntervalSec ?? DEFAULT_ABSTRACT_REUSE_INTERVAL_SEC,
    );

    this.group.name = 'GlowLivingActors';
    options.scene.add(this.group);

    // Pre-build all actor, scaffold, and beam geometries once at boot
    this.unitBeamGeom = createUnitBeamGeometry(1.0);
    for (const fid of ALL_FACTION_IDS) {
      const def = FACTION_DEFINITIONS[fid];
      this.harvesterGeoms.set(fid, buildHarvesterGeometry(fid));
      this.builderGeoms.set(fid, buildBuilderDroneGeometry(fid));
      this.enforcerGeoms.set(fid, buildEnforcerGeometry(fid));
      this.scaffoldGeoms.set(fid, buildWireframeScaffoldGeometry(5.2, 16.5, def.glowColor));

      const projMat = createRibbonEffectMaterial({
        mode: 'ribbon',
        color: def.glowHex,
        coreColor: 0xffffff,
        intensity: 2.9,
        opacity: 0.88,
        pulseSpeed: 2.4,
        tailFade: 0.45,
        additive: true,
      });
      options.onMaterialCreated?.(projMat);
      this.builderBeamMats.set(fid, projMat);
    }

    this.harvesterBeamMat = createRibbonEffectMaterial({
      mode: 'bolt',
      color: 0xff861a,
      coreColor: 0xfff8de,
      intensity: 4.1,
      opacity: 0.96,
      pulseSpeed: 5.5,
      tailFade: 0.25,
      additive: true,
    });
    options.onMaterialCreated?.(this.harvesterBeamMat);

    this.hostileBoltMat = createRibbonEffectMaterial({
      mode: 'bolt',
      color: 0xff1f48,
      coreColor: 0xffe4c4,
      intensity: 3.9,
      opacity: 0.98,
      pulseSpeed: 4.0,
      tailFade: 0.65,
      additive: true,
    });
    options.onMaterialCreated?.(this.hostileBoltMat);

    this.dispatchBeamMat = createRibbonEffectMaterial({
      mode: 'bolt',
      color: 0xff2c58,
      coreColor: 0xffffff,
      intensity: 4.3,
      opacity: 0.94,
      pulseSpeed: 6.2,
      tailFade: 0.14,
      additive: true,
    });
    options.onMaterialCreated?.(this.dispatchBeamMat);

    // Pre-allocate hostile bolt pool (all sharing hostileBoltMat -> 0 runtime compiles)
    for (let i = 0; i < MAX_HOSTILE_BOLTS; i++) {
      const mesh = new THREE.Mesh(this.unitBeamGeom, this.hostileBoltMat);
      mesh.visible = false;
      mesh.frustumCulled = false;
      this.group.add(mesh);
      this.hostileBolts.push({
        mesh,
        position: new THREE.Vector3(),
        velocity: new THREE.Vector3(),
        factionId: 'reclaimers',
        age: 0,
        maxAge: 2.6,
        active: false,
      });
    }

    // Pre-allocate 4 vertical Relay Gate telegraph beams (65m tall, canonical tronRibbonEffect)
    for (let i = 0; i < MAX_DISPATCH_BEAMS; i++) {
      const mesh = new THREE.Mesh(this.unitBeamGeom, this.dispatchBeamMat);
      mesh.name = `RelayDispatchBeam_${i}`;
      mesh.visible = false;
      mesh.frustumCulled = false;
      this.group.add(mesh);
      this.dispatchBeams.push({ mesh, gateId: null });
    }
  }

  private orientBeam(mesh: THREE.Mesh, start: THREE.Vector3, end: THREE.Vector3, width: number): void {
    orientUnitBeamMesh(mesh, start, end, width, 0.05);
  }

  private createActor(role: ActorRole, factionId: FactionId, pos: THREE.Vector3): ActorEntity {
    const geom =
      role === 'harvester'
        ? this.harvesterGeoms.get(factionId)!
        : role === 'builder'
          ? this.builderGeoms.get(factionId)!
          : this.enforcerGeoms.get(factionId)!;

    const mesh = new THREE.Mesh(geom, this.surfaceMaterial);
    mesh.position.copy(pos);
    if (role === 'enforcer') {
      mesh.scale.setScalar(1.28);
    }
    mesh.frustumCulled = true;
    const id = `actor_${role}_${this.nextActorSeq++}`;
    mesh.name = id;
    this.group.add(mesh);

    let beamMesh: THREE.Mesh | null = null;
    let scaffoldMesh: THREE.Mesh | null = null;
    let projBeamA: THREE.Mesh | null = null;
    let projBeamB: THREE.Mesh | null = null;

    if (role === 'harvester') {
      beamMesh = new THREE.Mesh(this.unitBeamGeom, this.harvesterBeamMat);
      beamMesh.visible = false;
      beamMesh.frustumCulled = false;
      this.group.add(beamMesh);
    } else if (role === 'builder') {
      scaffoldMesh = new THREE.Mesh(this.scaffoldGeoms.get(factionId)!, this.surfaceMaterial);
      scaffoldMesh.visible = false;
      scaffoldMesh.frustumCulled = true;
      this.group.add(scaffoldMesh);

      const projMat = this.builderBeamMats.get(factionId)!;
      projBeamA = new THREE.Mesh(this.unitBeamGeom, projMat);
      projBeamA.visible = false;
      projBeamA.frustumCulled = false;
      projBeamB = new THREE.Mesh(this.unitBeamGeom, projMat);
      projBeamB.visible = false;
      projBeamB.frustumCulled = false;
      this.group.add(projBeamA);
      this.group.add(projBeamB);
    }

    const maxHp = role === 'harvester' ? 70 : role === 'builder' ? 60 : 55;
    const entity: ActorEntity = {
      id,
      role,
      factionId,
      mesh,
      position: pos.clone(),
      velocity: new THREE.Vector3(),
      targetPos: pos.clone(),
      hp: maxHp,
      maxHp,
      hitRadius: role === 'enforcer' ? 4.4 : 3.8,
      state: 'patrol',
      phase: this.rng.range(0, Math.PI * 2),
      orbitSide: this.nextActorSeq % 2 === 0 ? 1 : -1,
      homeGateId: null,
      homePos: pos.clone(),
      targetStructureId: null,
      beamMesh,
      beamEnd: new THREE.Vector3(),
      cutTickTimer: 0,
      builderTaskKind: null,
      targetParcelId: null,
      grandPlanTargetId: null,
      grandPlanMegaId: null,
      grandPlanHostNodeId: null,
      grandPlanGraftKind: null,
      grandPlanYaw: 0,
      targetSectorSX: 0,
      targetSectorSZ: 0,
      parcelGroundPos: new THREE.Vector3(),
      blueprintId: FACTION_DEFINITIONS[factionId].blueprintId,
      buildProgress: 0,
      buildDuration: this.builderDurationSec,
      blueprintStreamTimer: 0.4,
      overchargeRemaining: 0,
      overchargeMultiplier: 1,
      scaffoldMesh,
      projBeamA,
      projBeamB,
      fireCooldown: this.rng.range(0.9, 1.8),
      enforcerAlertCooldown: 0.5,
      demoLockTimer: 0,
    };

    this.actors.push(entity);
    return entity;
  }

  private emitActorDataStream(
    from: THREE.Vector3,
    to: THREE.Vector3,
    colorHex: number,
    kind: DataStreamKind,
    durationOverride?: number,
  ): void {
    const emitted = this.dataStreamSystem?.emitStream(from, to, colorHex, kind, durationOverride);
    if (emitted || !this.dataStreamSystem) {
      this.onDataStreamEmit?.(kind, from, to);
    }
  }

  private setBuilderFaction(actor: ActorEntity, factionId: FactionId): void {
    if (actor.factionId === factionId) return;
    actor.factionId = factionId;
    actor.blueprintId = FACTION_DEFINITIONS[factionId].blueprintId;
    actor.mesh.geometry = this.builderGeoms.get(factionId)!;
    if (actor.scaffoldMesh) {
      actor.scaffoldMesh.geometry = this.scaffoldGeoms.get(factionId)!;
    }
    const projMat = this.builderBeamMats.get(factionId)!;
    if (actor.projBeamA) actor.projBeamA.material = projMat;
    if (actor.projBeamB) actor.projBeamB.material = projMat;
  }

  private removeActorAt(index: number): void {
    const actor = this.actors[index]!;
    this.group.remove(actor.mesh);
    if (actor.beamMesh) this.group.remove(actor.beamMesh);
    if (actor.scaffoldMesh) this.group.remove(actor.scaffoldMesh);
    if (actor.projBeamA) this.group.remove(actor.projBeamA);
    if (actor.projBeamB) this.group.remove(actor.projBeamB);
    this.actors.splice(index, 1);
  }

  private countByRole(role: ActorRole): number {
    let n = 0;
    for (const a of this.actors) {
      if (a.role === role) n++;
    }
    return n;
  }

  private countPendingByRole(role: ActorRole): number {
    let n = 0;
    for (const gate of this.relayGates.values()) {
      if (gate.live && gate.dispatching && gate.dispatchRole === role) n++;
    }
    return n;
  }

  private acquireDispatchBeam(gateId: string, role: ActorRole, factionId: FactionId): number {
    for (let i = 0; i < this.dispatchBeams.length; i++) {
      const slot = this.dispatchBeams[i]!;
      if (slot.gateId === null) {
        slot.gateId = gateId;
        slot.mesh.material =
          role === 'enforcer'
            ? this.dispatchBeamMat
            : (this.builderBeamMats.get(factionId) ?? this.dispatchBeamMat);
        return i;
      }
    }
    return -1;
  }

  private releaseDispatchBeam(gate: RelayGateRuntimeState): void {
    if (gate.beamSlot >= 0 && gate.beamSlot < this.dispatchBeams.length) {
      const slot = this.dispatchBeams[gate.beamSlot]!;
      slot.gateId = null;
      slot.mesh.visible = false;
    }
    gate.beamSlot = -1;
  }

  /** Synchronizes runtime Relay Gate map with live & silenced gates in loaded sectors. */
  private syncRelayGates(): void {
    const snapshots = this.sectorManager.getRelayGatesInActiveSectors();
    const seen = new Set<string>();

    for (const snap of snapshots) {
      seen.add(snap.gateId);
      const existing = this.relayGates.get(snap.gateId);
      if (existing) {
        if (existing.live && !snap.live) {
          this.silenceGateState(existing);
        } else if (!existing.live && snap.live) {
          // Gate reconstructed by a Builder Drone -> restores spawning capability!
          existing.live = true;
          existing.waveRemaining = ENFORCER_WAVE_BUDGET;
          existing.cooldownRemaining = 0;
        }
      } else {
        this.relayGates.set(snap.gateId, {
          gateId: snap.gateId,
          parcelId: snap.parcelId,
          factionId: snap.factionId,
          position: snap.position,
          spawnPoint: snap.spawnPoint,
          sx: snap.sx,
          sz: snap.sz,
          live: snap.live,
          waveRemaining: snap.live ? ENFORCER_WAVE_BUDGET : 0,
          activeEnforcerIds: [],
          cooldownRemaining: 0,
          dispatching: false,
          dispatchRole: null,
          dispatchFactionId: null,
          dispatchTimer: 0,
          dispatchDuration: DISPATCH_TELEGRAPH_SEC,
          beamSlot: -1,
          demoHoldTimer: 0,
        });
      }
    }

    for (const [gateId, state] of this.relayGates) {
      if (!seen.has(gateId)) {
        this.releaseDispatchBeam(state);
        this.relayGates.delete(gateId);
      }
    }
  }

  private silenceGateState(gate: RelayGateRuntimeState): void {
    gate.live = false;
    gate.dispatching = false;
    gate.dispatchRole = null;
    gate.dispatchFactionId = null;
    gate.dispatchTimer = 0;
    gate.waveRemaining = 0;
    gate.demoHoldTimer = 0;
    this.releaseDispatchBeam(gate);
  }

  /**
   * Immediately silences a destroyed Faction Relay Gate, aborting any active dispatch
   * telegraph beam and halting all future spawns from that gate until rebuilt.
   */
  notifyGateDestroyed(gateId: string): boolean {
    const gate = this.relayGates.get(gateId);
    if (!gate) return false;
    this.silenceGateState(gate);
    return true;
  }

  private beginGateDispatch(
    gate: RelayGateRuntimeState,
    role: ActorRole,
    factionId: FactionId,
    durationSec: number,
  ): void {
    gate.dispatching = true;
    gate.dispatchRole = role;
    gate.dispatchFactionId = factionId;
    gate.dispatchDuration = durationSec;
    gate.dispatchTimer = durationSec;
    gate.beamSlot = this.acquireDispatchBeam(gate.gateId, role, factionId);

    this.onGateDispatchStart?.({
      gateId: gate.gateId,
      factionId,
      role,
      position: new THREE.Vector3(gate.spawnPoint[0], gate.spawnPoint[1], gate.spawnPoint[2]),
      telegraphSec: durationSec,
    });
  }

  private updateRelayGates(dt: number, elapsedSec: number, playerPos: THREE.Vector3): void {
    this.syncRelayGates();

    const liveActorIds = new Set<string>();
    for (const a of this.actors) liveActorIds.add(a.id);

    for (const gate of this.relayGates.values()) {
      // Prune destroyed or docked enforcers from this gate's active wave tracker
      if (gate.activeEnforcerIds.length > 0) {
        gate.activeEnforcerIds = gate.activeEnforcerIds.filter((id) => liveActorIds.has(id));
      }

      if (!gate.live) {
        if (gate.beamSlot >= 0) this.releaseDispatchBeam(gate);
        continue;
      }

      // Suppression cooldown countdown -> refreshes wave budget once elapsed
      if (gate.cooldownRemaining > 0) {
        gate.cooldownRemaining = Math.max(0, gate.cooldownRemaining - dt);
        if (gate.cooldownRemaining === 0) {
          gate.waveRemaining = ENFORCER_WAVE_BUDGET;
        }
      }

      if (gate.dispatching) {
        if (gate.demoHoldTimer > 0) {
          gate.demoHoldTimer = Math.max(0, gate.demoHoldTimer - dt);
        } else {
          gate.dispatchTimer -= dt;
        }

        // Orient & pulse vertical 65m sky telegraph beacon
        if (gate.beamSlot >= 0) {
          const slot = this.dispatchBeams[gate.beamSlot]!;
          const progress =
            gate.dispatchDuration > 0
              ? Math.max(0, Math.min(1, 1 - gate.dispatchTimer / gate.dispatchDuration))
              : 1;
          const pulse = 0.85 + Math.sin(elapsedSec * 14) * 0.25;
          const width = (gate.dispatchRole === 'enforcer' ? 1.55 + progress * 1.35 : 0.95) * pulse;
          this.tmpVecA.set(gate.spawnPoint[0], gate.position[1] + 2.2, gate.spawnPoint[2]);
          this.tmpVecB.set(
            gate.spawnPoint[0],
            gate.position[1] + 2.2 + DISPATCH_BEAM_HEIGHT,
            gate.spawnPoint[2],
          );
          this.orientBeam(slot.mesh, this.tmpVecA, this.tmpVecB, width);
        }

        if (gate.dispatchTimer <= 0 && gate.demoHoldTimer <= 0) {
          const role = gate.dispatchRole;
          const fid = gate.dispatchFactionId ?? gate.factionId;
          gate.dispatching = false;
          gate.dispatchRole = null;
          gate.dispatchFactionId = null;
          gate.dispatchTimer = 0;
          this.releaseDispatchBeam(gate);

          if (role && gate.live) {
            const stillHostile =
              role !== 'enforcer' || this.factionSystem.getStance(fid) === 'hostile';
            if (stillHostile) {
              const spawnVec = new THREE.Vector3(
                gate.spawnPoint[0],
                gate.spawnPoint[1],
                gate.spawnPoint[2],
              );
              const spawned = this.createActor(role, fid, spawnVec);
              spawned.homeGateId = gate.gateId;
              spawned.homePos.copy(spawnVec);
              if (role === 'enforcer') {
                spawned.state = 'pursue';
                gate.waveRemaining = Math.max(0, gate.waveRemaining - 1);
                gate.activeEnforcerIds.push(spawned.id);
                this.emitActorDataStream(spawnVec, playerPos, 0xff2c58, 'gate_dispatch');
              } else if (role === 'builder') {
                this.pickBuilderParcel(spawned, playerPos);
                this.emitActorDataStream(
                  spawnVec,
                  spawned.targetPos,
                  FACTION_DEFINITIONS[spawned.factionId].glowHex,
                  'gate_dispatch',
                );
              } else {
                this.pickHarvesterTarget(spawned, playerPos);
                this.emitActorDataStream(
                  spawnVec,
                  spawned.targetPos,
                  FACTION_DEFINITIONS[spawned.factionId].glowHex,
                  'gate_dispatch',
                );
              }
            }
          }
        }
      }

      // Enter 50s suppression cooldown once a gate's finite wave budget is exhausted & cleared
      if (
        gate.live &&
        !gate.dispatching &&
        gate.waveRemaining === 0 &&
        gate.activeEnforcerIds.length === 0 &&
        gate.cooldownRemaining <= 0
      ) {
        gate.cooldownRemaining = GATE_SUPPRESSION_COOLDOWN_SEC;
      }
    }
  }

  /** Spawns a Builder immediately assigned to a specific cleared parcel (useful in tests & demos). */
  spawnBuilderForParcel(
    sx: number,
    sz: number,
    parcel: SpatialParcel,
    factionOverride?: FactionId,
  ): ActorEntity {
    const factionId =
      factionOverride ??
      pickCompetingFaction(parcel.biomeId, this.nextBuiltSeq + sx * 17 + sz * 31);
    const groundY = this.resolveParcelGroundY(parcel);
    const hoverPos = new THREE.Vector3(parcel.center[0], groundY + 17.5, parcel.center[2]);
    const actor = this.createActor('builder', factionId, hoverPos);
    actor.builderTaskKind = 'parcel';
    actor.targetParcelId = parcel.id;
    actor.targetSectorSX = sx;
    actor.targetSectorSZ = sz;
    actor.parcelGroundPos.set(parcel.center[0], groundY, parcel.center[2]);
    actor.targetPos.copy(hoverPos);
    actor.state = 'working';
    actor.buildProgress = 0;
    return actor;
  }

  private resolveParcelGroundY(parcel: SpatialParcel): number {
    const surf = this.sectorManager.sampleSurface(parcel.center[0], parcel.center[2]);
    if (surf.surfaceType !== 'abyss') {
      return surf.height;
    }
    return Math.max(ABYSS_Y + 8, parcel.center[1] - parcel.halfExtents[1]);
  }

  private pickNearestLiveUtilityGate(playerPos: THREE.Vector3): RelayGateRuntimeState | null {
    let best: RelayGateRuntimeState | null = null;
    let bestDist = Infinity;
    for (const gate of this.relayGates.values()) {
      if (!gate.live || gate.dispatching) continue;
      const d = Math.hypot(gate.position[0] - playerPos.x, gate.position[2] - playerPos.z);
      if (d < bestDist) {
        bestDist = d;
        best = gate;
      }
    }
    return best;
  }

  private maintainPopulation(playerPos: THREE.Vector3): void {
    // Prune distant non-working utility actors to stay focused around the player
    for (let i = this.actors.length - 1; i >= 0; i--) {
      const a = this.actors[i]!;
      if (a.demoLockTimer > 0) continue;
      if (a.role === 'enforcer') continue; // Enforcers disengage & fly back to home gate
      if (a.position.distanceTo(playerPos) > ACTOR_DESPAWN_RADIUS) {
        this.removeActorAt(i);
      }
    }

    // 1. Hostile Relay Gate Enforcer Dispatches (finite wave budget, 135m aggro, 2.5s sky beam)
    const hostileSet = new Set(this.factionSystem.getHostileFactions());
    if (hostileSet.size > 0) {
      let enforcerSlots =
        this.maxEnforcers - (this.countByRole('enforcer') + this.countPendingByRole('enforcer'));
      if (enforcerSlots > 0) {
        const eligible: Array<{ gate: RelayGateRuntimeState; dist: number }> = [];
        for (const gate of this.relayGates.values()) {
          if (!gate.live || gate.dispatching) continue;
          if (!hostileSet.has(gate.factionId)) continue;
          if (gate.cooldownRemaining > 0 || gate.waveRemaining <= 0) continue;
          const dist = Math.hypot(gate.position[0] - playerPos.x, gate.position[2] - playerPos.z);
          if (dist <= GATE_AGGRO_RADIUS) {
            eligible.push({ gate, dist });
          }
        }
        eligible.sort((a, b) => a.dist - b.dist);
        for (const item of eligible) {
          if (enforcerSlots <= 0) break;
          this.beginGateDispatch(
            item.gate,
            'enforcer',
            item.gate.factionId,
            DISPATCH_TELEGRAPH_SEC,
          );
          enforcerSlots--;
        }
      }
    }

    // 2. Utility Harvesters & Builders emerge physically from the nearest live Relay Gate (0.85s)
    //    If all local Relay Gates in loaded sectors are destroyed, zero new actors spawn locally.
    if (this.countByRole('harvester') + this.countPendingByRole('harvester') < this.maxHarvesters) {
      const gate = this.pickNearestLiveUtilityGate(playerPos);
      if (gate) {
        this.beginGateDispatch(gate, 'harvester', 'reclaimers', UTILITY_TELEGRAPH_SEC);
      }
    }

    if (this.countByRole('builder') + this.countPendingByRole('builder') < this.maxBuilders) {
      const gate = this.pickNearestLiveUtilityGate(playerPos);
      if (gate) {
        const biome = this.sectorManager.getBiomeInfoAt(playerPos.x, playerPos.z).id;
        const fid = pickCompetingFaction(biome, this.nextActorSeq);
        this.beginGateDispatch(gate, 'builder', fid, UTILITY_TELEGRAPH_SEC);
      }
    }
  }

  private pickHarvesterTarget(actor: ActorEntity, playerPos: THREE.Vector3): void {
    const claimed = new Set<string>();
    for (const other of this.actors) {
      if (other !== actor && other.role === 'harvester' && other.targetStructureId) {
        claimed.add(other.targetStructureId);
      }
    }

    const candidates = this.sectorManager.getLiveDestructiblesInActiveSectors();
    let bestId: string | null = null;
    let bestPos: THREE.Vector3 | null = null;
    let bestScore = Infinity;

    for (const { sector, part } of candidates) {
      if (part.spec.kind === 'plate') continue;
      if (claimed.has(part.spec.id)) continue;
      const owner = part.spec.factionId ?? biomeToOwnerFaction(sector.biomeId);
      if (owner === actor.factionId) continue;

      const distPlayer = part.mesh.position.distanceTo(playerPos);
      if (distPlayer > 165) continue;
      const distSelf = part.mesh.position.distanceTo(actor.position);
      const score = distSelf + distPlayer * 0.45;
      if (score < bestScore) {
        bestScore = score;
        bestId = part.spec.id;
        bestPos = part.mesh.position;
      }
    }

    if (bestId && bestPos) {
      actor.targetStructureId = bestId;
      const ang = Math.atan2(actor.position.z - bestPos.z, actor.position.x - bestPos.x);
      actor.targetPos.set(
        bestPos.x + Math.cos(ang) * 24,
        bestPos.y + 17,
        bestPos.z + Math.sin(ang) * 24,
      );
      actor.state = 'approach';
    } else {
      actor.targetStructureId = null;
      actor.state = 'patrol';
      const ang = this.rng.range(0, Math.PI * 2);
      actor.targetPos.set(
        playerPos.x + Math.cos(ang) * 72,
        Math.max(playerPos.y + 18, 18),
        playerPos.z + Math.sin(ang) * 72,
      );
    }
  }

  private updateHarvester(
    actor: ActorEntity,
    dt: number,
    elapsedSec: number,
    playerPos: THREE.Vector3,
  ): void {
    const found = actor.targetStructureId
      ? this.sectorManager.findDestructibleById(actor.targetStructureId)
      : null;

    if (!found) {
      if (actor.beamMesh) actor.beamMesh.visible = false;
      actor.targetStructureId = null;
      if (actor.demoLockTimer <= 0) {
        this.pickHarvesterTarget(actor, playerPos);
      }
      this.steerToward(actor, actor.targetPos, 20, dt, elapsedSec);
      return;
    }

    const part = found.part;
    part.spec.bounds.getCenter(this.tmpVecA);

    if (actor.demoLockTimer <= 0) {
      const toVantage = actor.position.distanceTo(actor.targetPos);
      if (actor.state !== 'working') {
        this.steerToward(actor, actor.targetPos, 22, dt, elapsedSec);
        if (toVantage < 6.5) {
          actor.state = 'working';
          actor.cutTickTimer = 0.2;
        }
      } else {
        // Gentle orbital hover while slicing
        const hoverY = actor.targetPos.y + Math.sin(elapsedSec * 1.4 + actor.phase) * 0.9;
        actor.position.y += (hoverY - actor.position.y) * Math.min(1, dt * 3);
        actor.mesh.position.copy(actor.position);
      }
    } else {
      const hoverY = actor.targetPos.y + Math.sin(elapsedSec * 1.6 + actor.phase) * 0.35;
      actor.position.set(actor.targetPos.x, hoverY, actor.targetPos.z);
      actor.mesh.position.copy(actor.position);
    }

    // Face target structure
    actor.mesh.lookAt(this.tmpVecA.x, actor.position.y, this.tmpVecA.z);

    if (actor.state === 'working' && actor.beamMesh) {
      // Sweeping hot-amber cutting laser beam from collimator nose to target face
      this.tmpVecB.set(actor.position.x, actor.position.y - 2.1, actor.position.z);
      const sweepY = Math.sin(elapsedSec * 2.4 + actor.phase) * 2.4;
      const sweepX = Math.cos(elapsedSec * 1.7 + actor.phase) * 1.1;
      actor.beamEnd.set(this.tmpVecA.x + sweepX, this.tmpVecA.y + sweepY, this.tmpVecA.z);
      this.orientBeam(actor.beamMesh, this.tmpVecB, actor.beamEnd, 0.62);

      if (actor.demoLockTimer <= 0) {
        actor.cutTickTimer -= dt;
        if (actor.cutTickTimer <= 0) {
          actor.cutTickTimer = HARVESTER_CUT_INTERVAL;
          this.tmpVecC.subVectors(actor.beamEnd, this.tmpVecB).normalize();
          const cutRes = this.destructionSystem.applyHit(
            part.spec.id,
            actor.beamEnd,
            this.tmpVecC,
            HARVESTER_CUT_DAMAGE,
          );
          if (cutRes.destroyed) {
            this.emitHarvesterHandoffStream(actor);
          }
        }
      }
    } else if (actor.beamMesh) {
      actor.beamMesh.visible = false;
    }
  }

  private emitHarvesterHandoffStream(harvester: ActorEntity): void {
    let bestTarget: THREE.Vector3 | null = null;
    let bestDist = Infinity;
    for (const other of this.actors) {
      if (other.role !== 'builder') continue;
      const d = harvester.position.distanceTo(other.position);
      if (d < bestDist && d > 1.0) {
        bestDist = d;
        bestTarget = other.position;
      }
    }
    if (!bestTarget) {
      const gate = this.pickNearestLiveUtilityGate(harvester.position);
      if (gate) {
        bestTarget = this.tmpVecC.set(gate.spawnPoint[0], gate.spawnPoint[1], gate.spawnPoint[2]);
      }
    }
    if (bestTarget) {
      this.emitActorDataStream(harvester.position, bestTarget, 0xff942e, 'harvester_handoff');
    }
  }

  private clearBuilderTask(actor: ActorEntity): void {
    Object.assign(actor, {
      builderTaskKind: null,
      targetParcelId: null,
      grandPlanTargetId: null,
      grandPlanMegaId: null,
      grandPlanHostNodeId: null,
      grandPlanGraftKind: null,
      buildProgress: 0,
    });
  }

  private pickBuilderParcel(actor: ActorEntity, playerPos: THREE.Vector3): void {
    const claimedParcels = new Set<string>();
    const claimedGrandPlans = new Set<string>();
    for (const other of this.actors) {
      if (other !== actor && other.role === 'builder') {
        if (other.targetParcelId) claimedParcels.add(other.targetParcelId);
        if (other.grandPlanTargetId) claimedGrandPlans.add(other.grandPlanTargetId);
      }
    }

    // Role 1 (Highest priority): Reclaim cleared spatial parcels (preserves Relay Gate rebuilds & space reuse)
    const cleared = this.sectorManager.getClearedParcelsInActiveSectors(false);
    let bestParcel: { sx: number; sz: number; parcel: SpatialParcel } | null = null;
    let bestParcelDist = Infinity;

    for (const entry of cleared) {
      if (claimedParcels.has(entry.parcel.id)) continue;
      const dist = Math.hypot(
        entry.parcel.center[0] - playerPos.x,
        entry.parcel.center[2] - playerPos.z,
      );
      if (dist > 180) continue;
      if (dist < bestParcelDist) {
        bestParcelDist = dist;
        bestParcel = { sx: entry.sector.sx, sz: entry.sector.sz, parcel: entry.parcel };
      }
    }

    if (bestParcel) {
      const competing = pickCompetingFaction(
        bestParcel.parcel.biomeId,
        this.nextBuiltSeq + bestParcel.sx * 13 + bestParcel.sz * 29,
      );
      this.setBuilderFaction(actor, competing);
      const groundY = this.resolveParcelGroundY(bestParcel.parcel);
      this.clearBuilderTask(actor);
      actor.builderTaskKind = 'parcel';
      actor.targetParcelId = bestParcel.parcel.id;
      actor.targetSectorSX = bestParcel.sx;
      actor.targetSectorSZ = bestParcel.sz;
      actor.parcelGroundPos.set(bestParcel.parcel.center[0], groundY, bestParcel.parcel.center[2]);
      actor.targetPos.set(bestParcel.parcel.center[0], groundY + 17.5, bestParcel.parcel.center[2]);
      actor.state = 'approach';
      return;
    }

    // Role 2 & 3: Grand Plan Incremental Megastructure Stage Expansion & Cross-Faction Architectural Grafting
    const gpTargets = this.sectorManager.getGrandPlanTargetsInActiveSectors();
    let bestStageTarget: GrandPlanTarget | null = null;
    let bestStageDist = Infinity;
    let bestGraftTarget: GrandPlanTarget | null = null;
    let bestGraftDist = Infinity;

    for (const target of gpTargets) {
      if (claimedGrandPlans.has(target.id)) continue;
      const dist = Math.hypot(
        target.anchorPosition[0] - playerPos.x,
        target.anchorPosition[2] - playerPos.z,
      );
      if (dist > 220) continue;
      if (target.kind === 'stage_expansion') {
        if (dist < bestStageDist) {
          bestStageDist = dist;
          bestStageTarget = target;
        }
      } else if (target.kind === 'cross_faction_graft') {
        if (dist < bestGraftDist) {
          bestGraftDist = dist;
          bestGraftTarget = target;
        }
      }
    }

    const chosenTarget = bestStageTarget ?? bestGraftTarget;
    if (chosenTarget) {
      const adoptingFaction =
        chosenTarget.kind === 'cross_faction_graft'
          ? pickCompetingFaction(
              chosenTarget.biomeId,
              this.nextBuiltSeq + chosenTarget.sx * 19 + chosenTarget.sz * 37,
            )
          : pickCompetingFaction(
              chosenTarget.biomeId,
              this.nextBuiltSeq + chosenTarget.sx * 11 + chosenTarget.sz * 23,
            );
      this.setBuilderFaction(actor, adoptingFaction);
      this.clearBuilderTask(actor);
      actor.builderTaskKind = chosenTarget.kind;
      actor.grandPlanTargetId = chosenTarget.id;
      actor.grandPlanMegaId = chosenTarget.megastructureId ?? null;
      actor.grandPlanHostNodeId = chosenTarget.hostNodeId ?? null;
      actor.grandPlanGraftKind = chosenTarget.graftKind ?? null;
      actor.grandPlanYaw = chosenTarget.yaw;
      actor.targetSectorSX = chosenTarget.sx;
      actor.targetSectorSZ = chosenTarget.sz;
      actor.parcelGroundPos.set(
        chosenTarget.anchorPosition[0],
        chosenTarget.anchorPosition[1],
        chosenTarget.anchorPosition[2],
      );
      actor.targetPos.set(
        chosenTarget.anchorPosition[0],
        chosenTarget.anchorPosition[1] + 15.5,
        chosenTarget.anchorPosition[2],
      );
      actor.blueprintStreamTimer = 0.25;
      actor.state = 'approach';
      return;
    }

    this.clearBuilderTask(actor);
    actor.state = 'patrol';
    const ang = this.rng.range(0, Math.PI * 2);
    actor.targetPos.set(
      playerPos.x + Math.cos(ang) * 68,
      Math.max(playerPos.y + 16, 16),
      playerPos.z + Math.sin(ang) * 68,
    );
  }

  private hideBuilderProjections(actor: ActorEntity): void {
    if (actor.scaffoldMesh) actor.scaffoldMesh.visible = false;
    if (actor.projBeamA) actor.projBeamA.visible = false;
    if (actor.projBeamB) actor.projBeamB.visible = false;
  }

  private emitBuilderBlueprintStreams(actor: ActorEntity): void {
    const colorHex = FACTION_DEFINITIONS[actor.factionId].glowHex;
    // Stream from Builder drone down to the Grand Plan / parcel construction anchor
    this.emitActorDataStream(actor.position, actor.parcelGroundPos, colorHex, 'builder_blueprint');

    // Collaborating Builder peer-to-peer blueprint handshake if another Builder is nearby
    for (const other of this.actors) {
      if (other !== actor && other.role === 'builder') {
        const d = actor.position.distanceTo(other.position);
        if (d > 4 && d < 85) {
          this.emitActorDataStream(actor.position, other.position, colorHex, 'builder_blueprint');
          break;
        }
      }
    }
  }

  private updateBuilder(
    actor: ActorEntity,
    dt: number,
    elapsedSec: number,
    playerPos: THREE.Vector3,
  ): void {
    if (actor.overchargeRemaining > 0) {
      actor.overchargeRemaining = Math.max(0, actor.overchargeRemaining - dt);
      if (actor.overchargeRemaining <= 0) {
        actor.overchargeMultiplier = 1;
      }
    }
    const overcharged = actor.overchargeRemaining > 0;
    const speedMult = overcharged ? Math.max(1, actor.overchargeMultiplier) : 1;
    const pulseScale = overcharged ? 1.08 + Math.sin(elapsedSec * 16 + actor.phase) * 0.1 : 1.0;
    actor.mesh.scale.setScalar(pulseScale);

    const hasTask = Boolean(actor.builderTaskKind && (actor.targetParcelId || actor.grandPlanTargetId));
    if (!hasTask) {
      this.hideBuilderProjections(actor);
      if (actor.demoLockTimer <= 0 && actor.position.distanceTo(actor.targetPos) < 8) {
        this.pickBuilderParcel(actor, playerPos);
      } else if (actor.demoLockTimer <= 0) {
        // Immediately notice newly cleared parcels or Grand Plan targets while patrolling
        if (
          this.sectorManager.getClearedParcelsInActiveSectors(false).length > 0 ||
          this.sectorManager.getGrandPlanTargetsInActiveSectors().length > 0
        ) {
          this.pickBuilderParcel(actor, playerPos);
        }
      }
      this.steerToward(actor, actor.targetPos, 21 * Math.min(1.5, speedMult), dt, elapsedSec);
      actor.mesh.rotation.y += dt * (overcharged ? 2.4 : 0.9);
      return;
    }

    if (actor.state === 'approach' && actor.demoLockTimer <= 0) {
      this.hideBuilderProjections(actor);
      this.steerToward(actor, actor.targetPos, 24 * Math.min(1.6, 1 + (speedMult - 1) * 0.3), dt, elapsedSec);
      actor.mesh.rotation.y += dt * (overcharged ? 2.6 : 1.1);
      const horizDist = Math.hypot(
        actor.position.x - actor.targetPos.x,
        actor.position.z - actor.targetPos.z,
      );
      if (horizDist < 4.5 && Math.abs(actor.position.y - actor.targetPos.y) < 4.5) {
        actor.state = 'working';
        actor.blueprintStreamTimer = 0.05;
      }
      return;
    }

    // Working state: hover over parcel or Grand Plan anchor, project glowing wireframe scaffold & twin beams
    const hoverOffset = actor.builderTaskKind === 'parcel' ? 17.5 : 15.5;
    const hoverY =
      actor.parcelGroundPos.y + hoverOffset + Math.sin(elapsedSec * (overcharged ? 5.2 : 2.1) + actor.phase) * 0.45;
    actor.position.set(actor.parcelGroundPos.x, hoverY, actor.parcelGroundPos.z);
    actor.mesh.position.copy(actor.position);
    actor.mesh.rotation.y = elapsedSec * (overcharged ? 3.2 : 1.25) + actor.phase;

    if (actor.demoLockTimer <= 0) {
      actor.buildProgress = Math.min(
        1,
        actor.buildProgress + (dt * speedMult) / actor.buildDuration,
      );
    }

    actor.blueprintStreamTimer -= dt * (overcharged ? 1.8 : 1.0);
    if (actor.blueprintStreamTimer <= 0) {
      actor.blueprintStreamTimer = 1.35;
      this.emitBuilderBlueprintStreams(actor);
    }

    const scaffoldScaleY = 0.14 + actor.buildProgress * 0.86;
    const scaffoldWidthScale = actor.builderTaskKind === 'stage_expansion' ? 1.35 : 1.0;
    if (actor.scaffoldMesh) {
      actor.scaffoldMesh.position.copy(actor.parcelGroundPos);
      actor.scaffoldMesh.scale.set(scaffoldWidthScale, scaffoldScaleY, scaffoldWidthScale);
      actor.scaffoldMesh.rotation.y = elapsedSec * (overcharged ? 0.65 : 0.22) + actor.phase;
      actor.scaffoldMesh.visible = true;
    }

    // Twin downward projection beams from +/-X projector prongs to scaffold base corners
    const prongSin = Math.sin(actor.mesh.rotation.y);
    const prongCos = Math.cos(actor.mesh.rotation.y);
    const footSpread = 4.2 * scaffoldWidthScale;
    const beamWidth = overcharged ? 0.68 + Math.sin(elapsedSec * 18) * 0.12 : 0.42;
    if (actor.projBeamA) {
      this.tmpVecA.set(
        actor.position.x + prongCos * 1.15,
        actor.position.y - 1.9,
        actor.position.z - prongSin * 1.15,
      );
      this.tmpVecB.set(
        actor.parcelGroundPos.x + prongCos * footSpread,
        actor.parcelGroundPos.y + 0.5,
        actor.parcelGroundPos.z - prongSin * footSpread,
      );
      this.orientBeam(actor.projBeamA, this.tmpVecA, this.tmpVecB, beamWidth);
    }
    if (actor.projBeamB) {
      this.tmpVecA.set(
        actor.position.x - prongCos * 1.15,
        actor.position.y - 1.9,
        actor.position.z + prongSin * 1.15,
      );
      this.tmpVecB.set(
        actor.parcelGroundPos.x - prongCos * footSpread,
        actor.parcelGroundPos.y + 0.5,
        actor.parcelGroundPos.z + prongSin * footSpread,
      );
      this.orientBeam(actor.projBeamB, this.tmpVecA, this.tmpVecB, beamWidth);
    }

    // Construction finished -> materialize new parcel structure, next megastructure stage, or cross-faction graft!
    if (actor.buildProgress >= 1.0 && actor.demoLockTimer <= 0) {
      this.completeBuilderConstruction(actor);
    }
  }

  private completeBuilderConstruction(actor: ActorEntity): void {
    const taskKind = actor.builderTaskKind ?? 'parcel';
    const def = FACTION_DEFINITIONS[actor.factionId];

    if (taskKind === 'stage_expansion' && actor.grandPlanMegaId) {
      const res = this.sectorManager.advanceMegastructureStage(
        actor.grandPlanMegaId,
        actor.factionId,
      );
      if (res.advanced) {
        this.grandPlanStagesAdvanced++;
        this.factionSystem.recordParcelTransformed(actor.factionId, 5);
        this.emitBuilderBlueprintStreams(actor);
        this.onGrandPlanProgress?.({
          kind: 'stage_expansion',
          factionId: actor.factionId,
          megastructureId: res.megastructureId,
          stage: res.newStage,
          label: `GRAND PLAN STAGE ${res.newStage}/4`,
          position: actor.parcelGroundPos.clone(),
          sx: actor.targetSectorSX,
          sz: actor.targetSectorSZ,
        });
      }
    } else if (taskKind === 'cross_faction_graft' && actor.grandPlanHostNodeId) {
      const graftKind: GraftKind = actor.grandPlanGraftKind ?? 'cantilever_wing';
      const graftId = `graft_${actor.targetSectorSX}_${actor.targetSectorSZ}_${this.nextBuiltSeq++}`;
      const record: GraftedAdditionRecord = {
        graftId,
        hostNodeId: actor.grandPlanHostNodeId,
        hostMegastructureId: actor.grandPlanMegaId ?? undefined,
        factionId: actor.factionId,
        graftKind,
        position: [actor.parcelGroundPos.x, actor.parcelGroundPos.y, actor.parcelGroundPos.z],
        yaw: actor.grandPlanYaw,
        scale: 1.0,
        timestamp: Date.now(),
      };
      const mounted = this.sectorManager.mountGrandPlanAddition(
        actor.targetSectorSX,
        actor.targetSectorSZ,
        record,
        true,
      );
      if (mounted) {
        this.factionSystem.recordParcelTransformed(actor.factionId, 4);
        this.emitBuilderBlueprintStreams(actor);
        this.onGrandPlanProgress?.({
          kind: 'cross_faction_graft',
          factionId: actor.factionId,
          megastructureId: record.hostMegastructureId,
          graftKind,
          label: `GRAFTED ${GRAFT_KIND_LABELS[graftKind]}`,
          position: actor.parcelGroundPos.clone(),
          sx: actor.targetSectorSX,
          sz: actor.targetSectorSZ,
          graftRecord: record,
        });
      }
    } else {
      const bpSpec = getFactionBlueprintSpec(actor.blueprintId);
      const builtId = `built_${actor.targetSectorSX}_${actor.targetSectorSZ}_${this.nextBuiltSeq++}`;
      const record: BuiltStructureRecord = {
        id: builtId,
        parcelId: actor.targetParcelId ?? '',
        kind: bpSpec.kind,
        factionId: actor.factionId,
        blueprintId: actor.blueprintId,
        position: [actor.parcelGroundPos.x, actor.parcelGroundPos.y, actor.parcelGroundPos.z],
        rotation: [0, actor.phase, 0],
        scale: [1, 1, 1],
        createdAt: Date.now(),
      };

      this.sectorManager.spawnBuiltStructure(actor.targetSectorSX, actor.targetSectorSZ, record, true);
      this.factionSystem.recordParcelTransformed(actor.factionId);
      this.onStructureBuilt?.({
        id: builtId,
        factionId: actor.factionId,
        blueprintId: actor.blueprintId,
        label: bpSpec.label,
        parcelId: record.parcelId,
        position: actor.parcelGroundPos.clone(),
        sx: actor.targetSectorSX,
        sz: actor.targetSectorSZ,
        record,
      });
    }

    this.hideBuilderProjections(actor);
    this.clearBuilderTask(actor);
    actor.state = 'patrol';
    actor.targetPos.set(
      actor.position.x + this.rng.range(-45, 45),
      actor.position.y + 6,
      actor.position.z + this.rng.range(-45, 45),
    );
    void def;
  }

  private fireHostileBolt(actor: ActorEntity, playerPos: THREE.Vector3): void {
    const slot = this.hostileBolts.find((b) => !b.active);
    if (!slot) return;

    this.tmpVecA.set(playerPos.x, playerPos.y + 1.1, playerPos.z);
    this.tmpVecB.subVectors(this.tmpVecA, actor.position);
    if (this.tmpVecB.lengthSq() < 1e-4) return;
    this.tmpVecB.normalize();

    slot.active = true;
    slot.age = 0;
    slot.maxAge = 2.6;
    slot.factionId = actor.factionId;
    slot.position.copy(actor.position).addScaledVector(this.tmpVecB, 2.2);
    slot.velocity.copy(this.tmpVecB).multiplyScalar(HOSTILE_BOLT_SPEED);

    this.tmpVecC.copy(slot.position).addScaledVector(this.tmpVecB, 4.2);
    this.orientBeam(slot.mesh, slot.position, this.tmpVecC, 0.36);
  }

  private updateEnforcer(
    actor: ActorEntity,
    dt: number,
    elapsedSec: number,
    playerPos: THREE.Vector3,
    allowCombatFire: boolean,
  ): boolean {
    if (actor.demoLockTimer > 0) {
      const hoverY = actor.targetPos.y + Math.sin(elapsedSec * 2.2 + actor.phase) * 0.4;
      actor.position.set(actor.targetPos.x, hoverY, actor.targetPos.z);
      actor.mesh.position.copy(actor.position);
      actor.mesh.lookAt(playerPos.x, playerPos.y + 1.5, playerPos.z);
      return false;
    }

    const stillHostile = this.factionSystem.getStance(actor.factionId) === 'hostile';
    const playerDistFromHome = playerPos.distanceTo(actor.homePos);
    const playerDistFromSelf = actor.position.distanceTo(playerPos);

    if (
      actor.state !== 'return' &&
      (!stillHostile ||
        playerDistFromHome > ENFORCER_DISENGAGE_RADIUS ||
        playerDistFromSelf > ENFORCER_SELF_DISENGAGE_RADIUS)
    ) {
      actor.state = 'return';
    }

    if (actor.state === 'return') {
      const homeGate = actor.homeGateId ? this.relayGates.get(actor.homeGateId) : undefined;
      if (!homeGate || !homeGate.live) {
        // Home gate was destroyed or unloaded: retreat smoothly and despawn once clear
        this.steerToward(actor, actor.homePos, 32, dt, elapsedSec);
        actor.mesh.lookAt(actor.homePos.x, actor.homePos.y, actor.homePos.z);
        return actor.position.distanceTo(actor.homePos) < 8.5 || playerDistFromSelf > 165;
      }
      this.steerToward(actor, actor.homePos, 32, dt, elapsedSec);
      actor.mesh.lookAt(actor.homePos.x, actor.homePos.y, actor.homePos.z);
      // Dock cleanly inside the Relay Gate portal cradle and despawn
      return actor.position.distanceTo(actor.homePos) < 7.5;
    }

    // Razor crimson Enforcer -> home Relay Gate handshake ping upon spotting the player
    actor.enforcerAlertCooldown -= dt;
    if (actor.enforcerAlertCooldown <= 0 && playerDistFromSelf < 115) {
      actor.enforcerAlertCooldown = 6.5;
      if (actor.position.distanceTo(actor.homePos) > 2.5) {
        this.emitActorDataStream(actor.position, actor.homePos, 0xff2c58, 'enforcer_alert');
      }
    }

    // Smooth readable swooping strafe passes at reachable elevation (8.5m-13m above cycle)
    const orbitAng = elapsedSec * 0.48 * actor.orbitSide + actor.phase;
    const swoopRadius = 32 + Math.sin(elapsedSec * 0.9 + actor.phase) * 5;
    actor.targetPos.set(
      playerPos.x + Math.cos(orbitAng) * swoopRadius,
      Math.max(playerPos.y + 9.2 + Math.sin(elapsedSec * 1.1 + actor.phase) * 2.2, 10.5),
      playerPos.z + Math.sin(orbitAng) * swoopRadius,
    );
    this.steerToward(actor, actor.targetPos, 28, dt, elapsedSec);
    actor.mesh.lookAt(playerPos.x, playerPos.y + 1.2, playerPos.z);

    if (!allowCombatFire) return false;

    actor.fireCooldown -= dt;
    if (actor.fireCooldown <= 0 && playerDistFromSelf < 92) {
      actor.fireCooldown = this.rng.range(1.65, 2.45);
      this.fireHostileBolt(actor, playerPos);
    }
    return false;
  }

  /** Returns live targetable actors AND live Faction Relay Gates for the onboard TargetingSystem. */
  getTargetableActors(): TargetableEntity[] {
    const out: TargetableEntity[] = this.actors.map((actor) => {
      const def = FACTION_DEFINITIONS[actor.factionId];
      const hostile =
        actor.role === 'enforcer' || this.factionSystem.getStance(actor.factionId) === 'hostile';
      return {
        id: actor.id,
        label: `${def.shortCode} ${actor.role.toUpperCase()}`,
        kind: actor.role,
        accentColor: actor.role === 'enforcer' ? '#ff3a5c' : def.cssColor,
        position: actor.position.clone(),
        velocity: actor.velocity.clone(),
        hp: actor.hp,
        maxHp: actor.maxHp,
        hostile,
        hitRadius: actor.hitRadius,
      };
    });

    for (const gate of this.relayGates.values()) {
      if (!gate.live) continue;
      const def = FACTION_DEFINITIONS[gate.factionId];
      const hostile = this.factionSystem.getStance(gate.factionId) === 'hostile';
      const remainingHp = this.destructionSystem.getRemainingHp(gate.gateId, 110);
      out.push({
        id: gate.gateId,
        label: `${def.shortCode} RELAY GATE`,
        kind: 'relay_gate',
        accentColor: hostile ? '#ff3a5c' : def.cssColor,
        position: new THREE.Vector3(gate.spawnPoint[0], gate.position[1] + 11.5, gate.spawnPoint[2]),
        velocity: new THREE.Vector3(),
        hp: remainingHp,
        maxHp: 110,
        hostile,
        hitRadius: 6.2,
      });
    }

    for (const vault of this.sectorManager.getBlueprintVaultsInActiveSectors()) {
      if (!vault.live) continue;
      const def = FACTION_DEFINITIONS[vault.factionId];
      const hostile = this.factionSystem.getStance(vault.factionId) === 'hostile';
      const remainingHp = this.destructionSystem.getRemainingHp(vault.vaultId, vault.maxHp);
      out.push({
        id: vault.vaultId,
        label: `${def.shortCode} BLUEPRINT VAULT`,
        kind: 'blueprint_vault',
        accentColor: hostile ? '#ff3a5c' : '#ffbe2e',
        position: new THREE.Vector3(vault.position[0], vault.position[1] + 3.8, vault.position[2]),
        velocity: new THREE.Vector3(),
        hp: remainingHp,
        maxHp: vault.maxHp,
        hostile,
        hitRadius: 4.5,
      });
    }

    return out;
  }

  /** Returns compact live actor snapshots for the Minimap & Tactical World Map. */
  getMapActors(): MapActorSnapshot[] {
    return this.actors.map((actor) => {
      const hostile =
        actor.role === 'enforcer' || this.factionSystem.getStance(actor.factionId) === 'hostile';
      const headingRad =
        actor.velocity.x * actor.velocity.x + actor.velocity.z * actor.velocity.z > 0.25
          ? Math.atan2(-actor.velocity.x, -actor.velocity.z)
          : actor.mesh.rotation.y;
      return {
        id: actor.id,
        role: actor.role,
        factionId: actor.factionId,
        x: actor.position.x,
        y: actor.position.y,
        z: actor.position.z,
        headingRad,
        hostile,
        returning: actor.state === 'return',
      };
    });
  }

  /** Returns runtime states for all Relay Gates (live, dispatching, suppressed, or silenced) in loaded sectors. */
  getRelayGateStates(): RelayGateRuntimeState[] {
    this.syncRelayGates();
    return Array.from(this.relayGates.values());
  }

  /**
   * Overcharges a live Builder Drone, boosting its construction & Grand Plan stage progress
   * rate by `speedMultiplier` (default 3.0x) for `durationSec` (default 8.0s).
   */
  overchargeBuilder(builderId: string, durationSec = 8.0, speedMultiplier = 3.0): boolean {
    const actor = this.actors.find((a) => a.id === builderId && a.role === 'builder');
    if (!actor) return false;
    actor.overchargeRemaining = Math.max(actor.overchargeRemaining, Math.max(0.5, durationSec));
    actor.overchargeMultiplier = Math.max(actor.overchargeMultiplier, Math.max(1.0, speedMultiplier));
    actor.blueprintStreamTimer = Math.min(actor.blueprintStreamTimer, 0.05);
    return true;
  }

  private toSyncSnapshot(actor: ActorEntity): SyncableActorSnapshot {
    return {
      id: actor.id,
      role: actor.role,
      factionId: actor.factionId,
      position: actor.position.clone(),
      state: actor.state,
      builderTaskKind: actor.builderTaskKind,
      grandPlanMegaId: actor.grandPlanMegaId,
      buildProgress: actor.buildProgress,
      overchargeRemaining: actor.overchargeRemaining,
      overchargeMultiplier: actor.overchargeMultiplier,
    };
  }

  /** Returns live snapshots of all active autonomous actors for `[E]` Direct Sync & Faction Signals. */
  getSyncableActors(): SyncableActorSnapshot[] {
    return this.actors.map((actor) => this.toSyncSnapshot(actor));
  }

  /** Looks up a single live actor snapshot by id. */
  getActorSnapshot(actorId: string): SyncableActorSnapshot | null {
    const actor = this.actors.find((a) => a.id === actorId);
    return actor ? this.toSyncSnapshot(actor) : null;
  }

  /** Spawns a friendly actor at a specific world coordinate (for deterministic tests & visual demos). */
  spawnActorAt(
    role: ActorRole,
    factionId: FactionId,
    position: THREE.Vector3,
    demoLockSec = 0,
  ): SyncableActorSnapshot {
    const actor = this.createActor(role, factionId, position);
    actor.targetPos.copy(position);
    actor.demoLockTimer = Math.max(0, demoLockSec);
    return this.getActorSnapshot(actor.id)!;
  }

  private updateHostileBolts(dt: number, playerPos: THREE.Vector3, allowPlayerDamage: boolean): void {
    this.tmpVecA.set(playerPos.x, playerPos.y + 1.0, playerPos.z);
    for (const bolt of this.hostileBolts) {
      if (!bolt.active) continue;
      bolt.age += dt;
      if (bolt.age >= bolt.maxAge) {
        bolt.active = false;
        bolt.mesh.visible = false;
        continue;
      }

      bolt.position.addScaledVector(bolt.velocity, dt);
      const hitDist = bolt.position.distanceTo(this.tmpVecA);
      if (allowPlayerDamage && hitDist <= 2.65) {
        bolt.active = false;
        bolt.mesh.visible = false;
        this.onPlayerHit?.(
          HOSTILE_BOLT_DAMAGE,
          bolt.factionId,
          bolt.position.clone(),
          bolt.velocity.lengthSq() > 1e-6 ? bolt.velocity.clone().normalize() : undefined,
        );
        continue;
      }

      this.tmpVecB.copy(bolt.velocity).normalize();
      this.tmpVecC.copy(bolt.position).addScaledVector(this.tmpVecB, 4.2);
      this.orientBeam(bolt.mesh, bolt.position, this.tmpVecC, 0.36);
    }
  }

  private steerToward(
    actor: ActorEntity,
    goal: THREE.Vector3,
    maxSpeed: number,
    dt: number,
    elapsedSec: number,
  ): void {
    this.tmpVecC.subVectors(goal, actor.position);
    const dist = this.tmpVecC.length();
    if (dist > 0.2) {
      const desiredSpeed = Math.min(maxSpeed, dist * 1.4);
      this.tmpVecC.multiplyScalar(desiredSpeed / dist);
      actor.velocity.lerp(this.tmpVecC, Math.min(1, dt * 3.4));
    } else {
      actor.velocity.multiplyScalar(Math.max(0, 1 - dt * 4));
    }
    actor.position.addScaledVector(actor.velocity, dt);
    actor.position.y += Math.sin(elapsedSec * 1.9 + actor.phase) * 0.015;
    actor.mesh.position.copy(actor.position);
  }

  /**
   * Distant Sector Abstract Reuse Tick:
   * Inspects unloaded sectors in SectorDeltaLog for cleared parcels and records
   * competing-faction BuiltStructureRecords so returning players find transformed plazas.
   */
  tickAbstractSpaceReuse(force = false): number {
    const entries = this.sectorManager.deltaLog.listMutatedSectors();
    let transformed = 0;

    for (const entry of entries) {
      // Only abstractly transform sectors that are NOT currently streamed in
      if (this.sectorManager.getSector(entry.sx, entry.sz)) continue;
      if (entry.clearedParcels.size === 0) continue;

      const parcelId = entry.clearedParcels.values().next().value;
      if (!parcelId) continue;
      if (!force && this.rng.next() > 0.65) continue;

      const originX = entry.sx * SECTOR_SIZE;
      const originZ = entry.sz * SECTOR_SIZE;
      const nativeBiome = getDominantBiome(originX, originZ, this.sectorManager.seed);
      const hash = mixHash32(entry.sx * 73856093 ^ entry.sz * 19349663 ^ this.nextBuiltSeq);
      const competingFaction = pickCompetingFaction(nativeBiome, hash);
      const def = FACTION_DEFINITIONS[competingFaction];
      const bpSpec = getFactionBlueprintSpec(def.blueprintId);

      const record: BuiltStructureRecord = {
        id: `distant_built_${entry.sx}_${entry.sz}_${this.nextBuiltSeq++}`,
        parcelId,
        kind: bpSpec.kind,
        factionId: competingFaction,
        blueprintId: def.blueprintId,
        // [0, 0, 0] signals SectorManager.mountSector to snap directly onto the parcel's exact ground center
        position: [0, 0, 0],
        rotation: [0, (hash % 360) * (Math.PI / 180), 0],
        scale: [1, 1, 1],
        createdAt: Date.now(),
      };
      this.sectorManager.deltaLog.recordBuiltStructure(entry.sx, entry.sz, record);
      this.distantTransforms++;
      transformed++;
    }

    return transformed;
  }

  /** Records currently loaded staged megastructures so off-screen progression can advance them later. */
  private recordKnownStagedMegastructures(): void {
    for (const mega of this.sectorManager.getMegastructuresInActiveSectors()) {
      if (mega.currentStage < 4) {
        this.knownStagedMegas.set(mega.id, {
          sx: mega.sx,
          sz: mega.sz,
          biomeId: mega.biomeId,
          currentStage: mega.currentStage,
        });
      } else {
        this.knownStagedMegas.delete(mega.id);
      }
    }
  }

  /**
   * Distant Grand Plan Progression Tick:
   * Subtly advances unloaded staged megastructures in `SectorDeltaLog` so returning to earlier
   * sectors reveals newly completed vaulted roofs, upper wings, and cross-faction hybrid trims.
   */
  tickDistantGrandPlans(force = false): number {
    let advanced = 0;
    for (const [megaId, info] of this.knownStagedMegas) {
      if (this.sectorManager.getSector(info.sx, info.sz)) continue;
      const recorded = this.sectorManager.deltaLog.getGrandPlanStage(megaId) ?? info.currentStage;
      if (recorded >= 4) {
        this.knownStagedMegas.delete(megaId);
        continue;
      }
      if (!force && this.rng.next() > 0.35) continue;

      const nextStage = Math.min(4, recorded + 1);
      const adopting = pickCompetingFaction(
        info.biomeId,
        mixHash32(info.sx * 73856093 ^ info.sz * 19349663 ^ nextStage),
      );
      this.sectorManager.deltaLog.setGrandPlanStage(megaId, nextStage, adopting);
      info.currentStage = nextStage;
      this.grandPlanStagesAdvanced++;
      advanced++;
      if (nextStage >= 4) {
        this.knownStagedMegas.delete(megaId);
      }
    }
    return advanced;
  }

  /** Raycasts against all active autonomous actors so player bolts can shoot them down. */
  raycastActors(origin: THREE.Vector3, dir: THREE.Vector3, maxDist: number): ActorHit | null {
    const dirLen = dir.length();
    if (dirLen < 1e-6 || maxDist <= 0) return null;

    this.tmpVecA.copy(dir).divideScalar(dirLen);
    this.tmpRay.set(origin, this.tmpVecA);

    let bestDist = maxDist;
    let bestHit: ActorHit | null = null;

    for (const actor of this.actors) {
      this.tmpSphere.set(actor.position, actor.hitRadius);
      const hit = this.tmpRay.intersectSphere(this.tmpSphere, this.tmpVecB);
      if (!hit) continue;
      const dist = origin.distanceTo(hit);
      if (dist > 1e-4 && dist < bestDist) {
        bestDist = dist;
        bestHit = {
          actorId: actor.id,
          role: actor.role,
          factionId: actor.factionId,
          point: hit.clone(),
          normal: hit.clone().sub(actor.position).normalize(),
          distance: dist,
        };
      }
    }
    return bestHit;
  }

  /** Lists all active autonomous actors within `radius` meters of `center`, sorted by distance. */
  getActorsInRadius(
    center: THREE.Vector3,
    radius: number,
  ): Array<{
    actorId: string;
    role: ActorRole;
    factionId: FactionId;
    position: THREE.Vector3;
    distance: number;
  }> {
    if (!Number.isFinite(radius) || radius <= 0) return [];
    const out: Array<{
      actorId: string;
      role: ActorRole;
      factionId: FactionId;
      position: THREE.Vector3;
      distance: number;
    }> = [];

    for (const actor of this.actors) {
      const centerDist = actor.position.distanceTo(center);
      const effectiveDist = Math.max(0, centerDist - actor.hitRadius);
      if (effectiveDist <= radius) {
        out.push({
          actorId: actor.id,
          role: actor.role,
          factionId: actor.factionId,
          position: actor.position.clone(),
          distance: effectiveDist,
        });
      }
    }
    out.sort((a, b) => a.distance - b.distance);
    return out;
  }

  /** Applies player Energy Bolt damage to an autonomous actor; shatters & drops 3 Quanta Shards on kill. */
  damageActor(
    actorId: string,
    damage: number,
    hitPoint: THREE.Vector3,
    hitDir: THREE.Vector3,
  ): ActorDamageResult {
    const idx = this.actors.findIndex((a) => a.id === actorId);
    if (idx < 0 || damage <= 0) {
      return { handled: false, destroyed: false, remainingHp: 0 };
    }

    const actor = this.actors[idx]!;
    actor.hp = Math.max(0, actor.hp - damage);
    const def = FACTION_DEFINITIONS[actor.factionId];

    if (actor.hp > 0) {
      this.destructionSystem.spawnActorShatterBurst(hitPoint, hitDir, def.baseColor, def.glowColor);
      return {
        handled: true,
        destroyed: false,
        remainingHp: actor.hp,
        factionId: actor.factionId,
        role: actor.role,
      };
    }

    // Actor shattered!
    const pos = actor.position.clone();
    const role = actor.role;
    const factionId = actor.factionId;

    this.destructionSystem.spawnActorShatterBurst(pos, hitDir, def.baseColor, def.glowColor);
    if (role === 'enforcer') {
      this.quantaSystem.spawnShards(pos, 2, 2.8, this.sectorManager, 2);
    } else {
      this.quantaSystem.spawnShards(pos, 3, 2.8, this.sectorManager, 1);
    }
    this.factionSystem.recordActorDestroyed(factionId);
    this.removeActorAt(idx);

    this.onActorDestroyed?.({ actorId, role, factionId, position: pos });
    return {
      handled: true,
      destroyed: true,
      remainingHp: 0,
      factionId,
      role,
    };
  }

  /** Applies a kinetic knockback impulse (e.g. Siege Repulsor Nova) to a live autonomous actor. */
  knockbackActor(actorId: string, impulse: THREE.Vector3): boolean {
    const actor = this.actors.find((a) => a.id === actorId);
    if (!actor) return false;
    actor.velocity.add(impulse);
    actor.mesh.position.copy(actor.position.addScaledVector(impulse, 0.14));
    return true;
  }

  /** Advances Relay Gates, Harvesters, Builders, Enforcers, hostile bolts, and distant space reuse. */
  update(
    dt: number,
    elapsedSec: number,
    playerPos: THREE.Vector3,
    allowCombatFire = true,
  ): void {
    const safeDt = Math.max(0, Math.min(dt, 0.05));
    if (safeDt <= 0) return;

    this.updateRelayGates(safeDt, elapsedSec, playerPos);

    this.spawnCheckTimer -= safeDt;
    if (this.spawnCheckTimer <= 0) {
      this.spawnCheckTimer = 1.4;
      this.maintainPopulation(playerPos);
    }

    this.abstractReuseTimer += safeDt;
    if (this.abstractReuseTimer >= this.abstractReuseIntervalSec) {
      this.abstractReuseTimer = 0;
      this.recordKnownStagedMegastructures();
      this.tickAbstractSpaceReuse(false);
      this.tickDistantGrandPlans(false);
    }

    for (let i = this.actors.length - 1; i >= 0; i--) {
      const actor = this.actors[i]!;
      if (actor.demoLockTimer > 0) {
        actor.demoLockTimer = Math.max(0, actor.demoLockTimer - safeDt);
      }
      if (actor.role === 'harvester') {
        this.updateHarvester(actor, safeDt, elapsedSec, playerPos);
      } else if (actor.role === 'builder') {
        this.updateBuilder(actor, safeDt, elapsedSec, playerPos);
      } else {
        const shouldDespawn = this.updateEnforcer(actor, safeDt, elapsedSec, playerPos, allowCombatFire);
        if (shouldDespawn) {
          this.removeActorAt(i);
        }
      }
    }

    this.updateHostileBolts(safeDt, playerPos, allowCombatFire);
  }

  /**
   * Forces a live Relay Gate into an active Enforcer dispatch telegraph beacon (held briefly
   * for crisp visual verification of the 65m sky beam, portal cradle, and emerging Enforcer).
   */
  stageRelayGateDispatchDemo(gateId?: string): {
    gateId: string;
    factionId: FactionId;
    position: [number, number, number];
    spawnPoint: [number, number, number];
  } | null {
    this.syncRelayGates();
    let gate: RelayGateRuntimeState | undefined = gateId ? this.relayGates.get(gateId) : undefined;
    if (!gate || !gate.live) {
      for (const candidate of this.relayGates.values()) {
        if (candidate.live) {
          gate = candidate;
          break;
        }
      }
    }
    if (!gate || !gate.live) return null;

    // Make owning faction hostile so targeting bracket & HUD reflect active relay threat
    if (this.factionSystem.getStance(gate.factionId) !== 'hostile') {
      this.factionSystem.adjustStanding(gate.factionId, -40);
    }
    if (gate.beamSlot >= 0) {
      this.releaseDispatchBeam(gate);
    }
    gate.cooldownRemaining = 0;
    gate.waveRemaining = ENFORCER_WAVE_BUDGET;
    this.beginGateDispatch(gate, 'enforcer', gate.factionId, DISPATCH_TELEGRAPH_SEC);
    gate.demoHoldTimer = 8.0;

    // Place an emerging Enforcer just above the portal cradle so the dispatch source reads at a glance
    const emergePos = new THREE.Vector3(
      gate.spawnPoint[0] + 4.5,
      gate.spawnPoint[1] + 5.5,
      gate.spawnPoint[2] - 3.5,
    );
    const enf = this.createActor('enforcer', gate.factionId, emergePos);
    enf.homeGateId = gate.gateId;
    enf.homePos.set(gate.spawnPoint[0], gate.spawnPoint[1], gate.spawnPoint[2]);
    enf.targetPos.copy(emergePos);
    enf.state = 'pursue';
    enf.demoLockTimer = 8.0;

    this.updateRelayGates(0.016, 1.0, emergePos);
    return {
      gateId: gate.gateId,
      factionId: gate.factionId,
      position: [gate.position[0], gate.position[1], gate.position[2]],
      spawnPoint: [gate.spawnPoint[0], gate.spawnPoint[1], gate.spawnPoint[2]],
    };
  }

  /**
   * Stages a rich, unmistakable living-ecosystem tableau directly in front of the player:
   * - A Reclaimer Harvester hovering & actively slicing a spire with its blazing amber laser beam
   * - A competing-faction Builder Drone projecting a glowing wireframe scaffold + twin holographic beams
   * - A completed rival faction Relay Dome nearby
   * - A Reclaimer Enforcer banking overhead + 5 glowing spinning Quanta Shards on the deck
   */
  stageFactionDemo(playerPos: THREE.Vector3, playerYaw: number): {
    harvesterId: string;
    builderId: string;
    enforcerId: string;
    targetSpireId: string | null;
    builtStructureId: string;
  } {
    this.reset(false);

    const fwd = new THREE.Vector3(-Math.sin(playerYaw), 0, -Math.cos(playerYaw));
    const right = new THREE.Vector3(Math.cos(playerYaw), 0, -Math.sin(playerYaw));

    // Seed expressive non-zero faction standings so the HUD bars immediately read clearly
    this.factionSystem.reset();
    this.factionSystem.adjustStanding('architects', 24);
    this.factionSystem.adjustStanding('weavers', 14);
    this.factionSystem.adjustStanding('reclaimers', -30); // Hostile!
    this.factionSystem.adjustStanding('archivists', -8);

    // 1. Find a live spire ahead of the player (or place a targetable built obelisk on left-forward)
    const leftAnchor = playerPos
      .clone()
      .addScaledVector(fwd, 44)
      .addScaledVector(right, -15);
    const leftSurf = this.sectorManager.sampleSurface(leftAnchor.x, leftAnchor.z);
    const leftGroundY = leftSurf.surfaceType !== 'abyss' ? leftSurf.height : playerPos.y;

    let targetSpireId: string | null = null;
    let targetCenter = new THREE.Vector3(leftAnchor.x, leftGroundY + 9.5, leftAnchor.z);

    const sxLeft = worldToSectorCoord(leftAnchor.x);
    const szLeft = worldToSectorCoord(leftAnchor.z);
    const leftTargetId = `demo_archivist_obelisk_${this.nextBuiltSeq++}`;
    const leftMounted = this.sectorManager.spawnBuiltStructure(
      sxLeft,
      szLeft,
      {
        id: leftTargetId,
        parcelId: '',
        kind: 'monolith',
        factionId: 'archivists',
        blueprintId: 'gold_ring_obelisk',
        position: [leftAnchor.x, leftGroundY, leftAnchor.z],
        rotation: [0, playerYaw + 0.4, 0],
        scale: [1, 1, 1],
      },
      true,
    );
    if (leftMounted) {
      targetSpireId = leftMounted.spec.id;
      leftMounted.spec.bounds.getCenter(targetCenter);
    }

    // Position Reclaimer Harvester hovering above-left of the obelisk, slicing it with blazing amber beam
    const harvesterPos = targetCenter
      .clone()
      .addScaledVector(right, 8.5)
      .addScaledVector(fwd, -10.5)
      .add(new THREE.Vector3(0, 7.5, 0));
    const harvester = this.createActor('harvester', 'reclaimers', harvesterPos);
    harvester.targetStructureId = targetSpireId;
    harvester.targetPos.copy(harvesterPos);
    harvester.state = 'working';
    harvester.demoLockTimer = 14;
    if (harvester.beamMesh) {
      this.tmpVecB.set(harvesterPos.x, harvesterPos.y - 2.1, harvesterPos.z);
      this.orientBeam(harvester.beamMesh, this.tmpVecB, targetCenter, 0.72);
    }
    // Kick a crisp partial-hit molten chip burst on the obelisk so the beam cut looks red-hot
    if (targetSpireId) {
      const cutDir = targetCenter.clone().sub(harvesterPos).normalize();
      this.destructionSystem.applyHit(targetSpireId, targetCenter, cutDir, 18);
    }

    // 2. Stage a Weaver Builder Drone on right-forward projecting its glowing magenta wireframe scaffold!
    const rightAnchor = playerPos
      .clone()
      .addScaledVector(fwd, 38)
      .addScaledVector(right, 14);
    const rightSurf = this.sectorManager.sampleSurface(rightAnchor.x, rightAnchor.z);
    const rightGroundY = rightSurf.surfaceType !== 'abyss' ? rightSurf.height : playerPos.y;
    const sxRight = worldToSectorCoord(rightAnchor.x);
    const szRight = worldToSectorCoord(rightAnchor.z);

    const builderHover = new THREE.Vector3(rightAnchor.x, rightGroundY + 17.0, rightAnchor.z);
    const builder = this.createActor('builder', 'weavers', builderHover);
    builder.builderTaskKind = 'parcel';
    builder.targetParcelId = `demo_cleared_parcel_${this.nextBuiltSeq}`;
    builder.targetSectorSX = sxRight;
    builder.targetSectorSZ = szRight;
    builder.parcelGroundPos.set(rightAnchor.x, rightGroundY, rightAnchor.z);
    builder.targetPos.copy(builderHover);
    builder.state = 'working';
    builder.buildProgress = 0.72;
    builder.demoLockTimer = 14;

    // 3. Stage a completed Architect Cyan Relay Dome further ahead center-right
    const domeAnchor = playerPos
      .clone()
      .addScaledVector(fwd, 66)
      .addScaledVector(right, 6);
    const domeSurf = this.sectorManager.sampleSurface(domeAnchor.x, domeAnchor.z);
    const domeGroundY = domeSurf.surfaceType !== 'abyss' ? domeSurf.height : playerPos.y;
    const builtId = `demo_architect_dome_${this.nextBuiltSeq++}`;
    this.sectorManager.spawnBuiltStructure(
      worldToSectorCoord(domeAnchor.x),
      worldToSectorCoord(domeAnchor.z),
      {
        id: builtId,
        parcelId: '',
        kind: 'tower',
        factionId: 'architects',
        blueprintId: 'cyan_relay_dome',
        position: [domeAnchor.x, domeGroundY, domeAnchor.z],
        rotation: [0, playerYaw, 0],
        scale: [1, 1, 1],
      },
      true,
    );

    // 4. Stage a hostile Reclaimer Enforcer banking dramatically overhead center-left
    const enforcerPos = playerPos
      .clone()
      .addScaledVector(fwd, 48)
      .addScaledVector(right, -3)
      .add(new THREE.Vector3(0, 19.5, 0));
    const enforcer = this.createActor('enforcer', 'reclaimers', enforcerPos);
    enforcer.targetPos.copy(enforcerPos);
    enforcer.state = 'pursue';
    enforcer.demoLockTimer = 14;

    // 5. Spawn 5 glowing spinning Quanta Shards right ahead on the deck
    for (let i = 0; i < 5; i++) {
      const qOrigin = playerPos
        .clone()
        .addScaledVector(fwd, 15 + i * 3.8)
        .addScaledVector(right, (i - 2) * 2.1);
      this.quantaSystem.spawnShards(qOrigin, 1, 0.35, this.sectorManager);
    }

    // Step one small visual frame so beams & wireframe scaffolds orient immediately
    this.update(0.016, 1.2, playerPos, false);

    return {
      harvesterId: harvester.id,
      builderId: builder.id,
      enforcerId: enforcer.id,
      targetSpireId,
      builtStructureId: builtId,
    };
  }

  /**
   * Stages a vivid v0.004 Grand Plan + Cross-Faction Grafting + 90° Orthogonal Data Stream tableau
   * around the target megastructure (defaulting to the Stage-2 Grand Plan hall in sector `(1, 0)`):
   * - Mounts a dramatic competing-faction cantilever wing + spire crown graft onto the megastructure
   * - Hovers a Weaver Builder projecting a glowing wireframe Grand Plan expansion scaffold overhead
   * - Positions a collaborating Architect Builder & Reclaimer Harvester emitting crisp 90° bus streams
   */
  stageGrandPlanAndDataStreamDemo(
    megaId: string,
    sx: number,
    sz: number,
    anchor: THREE.Vector3,
    playerPos: THREE.Vector3,
  ): {
    megastructureId: string;
    builderId: string;
    graftId: string | null;
    streamsEmitted: number;
  } {
    this.reset(false);
    const sector = this.sectorManager.getSector(sx, sz);
    const nativeFaction = sector ? biomeToOwnerFaction(sector.biomeId) : 'architects';
    const adoptingFaction: FactionId = nativeFaction === 'weavers' ? 'architects' : 'weavers';
    const secondFaction: FactionId = adoptingFaction === 'weavers' ? 'archivists' : 'weavers';

    // 1. Mount a visible cross-faction architectural graft onto a flanking pillar of the megastructure
    let graftId: string | null = null;
    if (sector) {
      const pillars = Array.from(sector.destructibleParts.values()).filter(
        (p) =>
          !p.destroyed &&
          p.spec.megastructureId === megaId &&
          p.spec.kind === 'pillar' &&
          p.spec.buildStage === 0,
      );
      const host = pillars[0];
      if (host) {
        const gId = `graft_demo_${sx}_${sz}_${this.nextBuiltSeq++}`;
        const hCenter = host.spec.bounds.getCenter(new THREE.Vector3());
        const outYaw = Math.atan2(playerPos.x - hCenter.x, playerPos.z - hCenter.z);
        const mounted = this.sectorManager.mountGrandPlanAddition(
          sx,
          sz,
          {
            graftId: gId,
            hostNodeId: host.spec.id,
            hostMegastructureId: megaId,
            factionId: adoptingFaction,
            graftKind: 'cantilever_wing',
            position: [hCenter.x, host.spec.bounds.max.y - 2.6, hCenter.z],
            yaw: outYaw,
            scale: 1.15,
            timestamp: Date.now(),
          },
          true,
        );
        if (mounted) graftId = mounted.spec.id;

        const crownHost = pillars[1] ?? host;
        const cCenter = crownHost.spec.bounds.getCenter(new THREE.Vector3());
        this.sectorManager.mountGrandPlanAddition(
          sx,
          sz,
          {
            graftId: `graft_crown_demo_${sx}_${sz}_${this.nextBuiltSeq++}`,
            hostNodeId: crownHost.spec.id,
            hostMegastructureId: megaId,
            factionId: secondFaction,
            graftKind: 'faction_spire_crown',
            position: [cCenter.x, crownHost.spec.bounds.max.y - 0.15, cCenter.z],
            yaw: outYaw + 0.4,
            scale: 1.0,
            timestamp: Date.now(),
          },
          true,
        );
      }
    }

    // 2. Primary Builder hovering over the Grand Plan expansion projecting its glowing wireframe scaffold
    const scaffoldBase = new THREE.Vector3(anchor.x, anchor.y + 4.5, anchor.z);
    const primaryHover = new THREE.Vector3(anchor.x, anchor.y + 20.0, anchor.z);
    const builderA = this.createActor('builder', adoptingFaction, primaryHover);
    builderA.builderTaskKind = 'stage_expansion';
    builderA.grandPlanTargetId = megaId;
    builderA.grandPlanMegaId = megaId;
    builderA.targetSectorSX = sx;
    builderA.targetSectorSZ = sz;
    builderA.parcelGroundPos.copy(scaffoldBase);
    builderA.targetPos.copy(primaryHover);
    builderA.state = 'working';
    builderA.buildProgress = 0.78;
    builderA.demoLockTimer = 16;

    // 3. Collaborating second Builder & nearby Harvester framing crisp orthogonal 90° bus data streams
    const rightDir = new THREE.Vector3(
      -(playerPos.z - anchor.z),
      0,
      playerPos.x - anchor.x,
    ).normalize();
    const peerPos = primaryHover
      .clone()
      .addScaledVector(rightDir, 22)
      .add(new THREE.Vector3(0, 5.5, 0));
    const builderB = this.createActor('builder', secondFaction, peerPos);
    builderB.targetPos.copy(peerPos);
    builderB.state = 'patrol';
    builderB.demoLockTimer = 16;

    const harvesterPos = primaryHover
      .clone()
      .addScaledVector(rightDir, -24)
      .add(new THREE.Vector3(0, 3.0, 0));
    const harvester = this.createActor('harvester', 'reclaimers', harvesterPos);
    harvester.targetPos.copy(harvesterPos);
    harvester.state = 'patrol';
    harvester.demoLockTimer = 16;

    // 4. Emit vivid 90° orthogonal data bus streams across the construction vista
    const adoptingHex = FACTION_DEFINITIONS[adoptingFaction].glowHex;
    const secondHex = FACTION_DEFINITIONS[secondFaction].glowHex;
    const relayOrigin = primaryHover
      .clone()
      .addScaledVector(rightDir, -14)
      .add(new THREE.Vector3(0, 14, -18));

    this.emitActorDataStream(primaryHover, scaffoldBase, adoptingHex, 'builder_blueprint', 2.2);
    this.emitActorDataStream(primaryHover, peerPos, adoptingHex, 'builder_blueprint', 2.2);
    this.emitActorDataStream(harvesterPos, primaryHover, 0xff942e, 'harvester_handoff', 2.2);
    this.emitActorDataStream(relayOrigin, peerPos, secondHex, 'gate_dispatch', 2.2);
    this.emitActorDataStream(peerPos, relayOrigin, 0xff2c58, 'enforcer_alert', 2.2);

    // Step one small visual frame so scaffolds & twin beams orient immediately
    this.update(0.016, 1.4, playerPos, false);

    return {
      megastructureId: megaId,
      builderId: builderA.id,
      graftId,
      streamsEmitted: 5,
    };
  }

  getStats(): ActorSystemStats {
    let harvesters = 0;
    let builders = 0;
    let enforcers = 0;
    for (const a of this.actors) {
      if (a.role === 'harvester') harvesters++;
      else if (a.role === 'builder') builders++;
      else enforcers++;
    }
    let activeHostileBolts = 0;
    for (const b of this.hostileBolts) {
      if (b.active) activeHostileBolts++;
    }
    let liveRelayGates = 0;
    let destroyedRelayGates = 0;
    let activeDispatches = 0;
    for (const gate of this.relayGates.values()) {
      if (gate.live) {
        liveRelayGates++;
        if (gate.dispatching) activeDispatches++;
      } else {
        destroyedRelayGates++;
      }
    }
    return {
      total: this.actors.length,
      harvesters,
      builders,
      enforcers,
      builtStructures: this.sectorManager.deltaLog.getTotalBuiltStructureCount(),
      distantTransforms: this.distantTransforms,
      activeHostileBolts,
      liveRelayGates,
      destroyedRelayGates,
      activeDispatches,
      grandPlanStagesAdvanced: this.grandPlanStagesAdvanced,
      graftedAdditions: this.sectorManager.deltaLog.getTotalGraftedAdditionCount(),
    };
  }

  /** Clears all live actors, hostile bolts, and active dispatch telegraphs. */
  reset(resetCounters = true): void {
    for (let i = this.actors.length - 1; i >= 0; i--) {
      this.removeActorAt(i);
    }
    for (const bolt of this.hostileBolts) {
      bolt.active = false;
      bolt.mesh.visible = false;
    }
    for (const slot of this.dispatchBeams) {
      slot.gateId = null;
      slot.mesh.visible = false;
    }
    this.relayGates.clear();
    this.spawnCheckTimer = 0.4;
    this.abstractReuseTimer = 0;
    if (resetCounters) {
      this.distantTransforms = 0;
      this.grandPlanStagesAdvanced = 0;
      this.knownStagedMegas.clear();
    }
  }

  dispose(): void {
    this.reset(true);
    this.group.removeFromParent();
    for (const g of this.harvesterGeoms.values()) g.dispose();
    for (const g of this.builderGeoms.values()) g.dispose();
    for (const g of this.enforcerGeoms.values()) g.dispose();
    for (const g of this.scaffoldGeoms.values()) g.dispose();
    this.unitBeamGeom.dispose();
    this.harvesterBeamMat.dispose();
    for (const m of this.builderBeamMats.values()) m.dispose();
    this.hostileBoltMat.dispose();
    this.dispatchBeamMat.dispose();
  }
}
