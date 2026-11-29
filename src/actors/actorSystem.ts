import * as THREE from 'three';
import type { DestructionSystem } from '../destruction/destructionSystem.ts';
import type { BuiltStructureRecord } from '../destruction/sectorDelta.ts';
import {
  ALL_FACTION_IDS,
  FACTION_DEFINITIONS,
  FactionSystem,
  biomeToOwnerFaction,
  pickCompetingFaction,
  type FactionId,
  type FactionStructureBlueprintId,
} from '../factions/index.ts';
import { SeededRandom, mixHash32 } from '../geometry/index.ts';
import { createRibbonEffectMaterial } from '../render/index.ts';
import {
  ABYSS_Y,
  SECTOR_SIZE,
  getDominantBiome,
  worldToSectorCoord,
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
}

export interface ActorSystemOptions {
  scene: THREE.Scene;
  sectorManager: SectorManager;
  destructionSystem: DestructionSystem;
  factionSystem: FactionSystem;
  quantaSystem: QuantaSystem;
  /** Shared canonical tronVectorSurface ShaderMaterial (zero new shaders). */
  surfaceMaterial: THREE.ShaderMaterial;
  /** Registers tronRibbonEffect beam/bolt materials with RendererPipeline before prewarm(). */
  onMaterialCreated?: (material: THREE.ShaderMaterial) => void;
  onStructureBuilt?: (event: StructureBuiltEvent) => void;
  onActorDestroyed?: (event: ActorDestroyedEvent) => void;
  onPlayerHit?: (damage: number, factionId: FactionId, point: THREE.Vector3) => void;
  onGateDispatchStart?: (event: GateDispatchEvent) => void;
  maxHarvesters?: number;
  maxBuilders?: number;
  maxEnforcers?: number;
  builderDurationSec?: number;
  abstractReuseIntervalSec?: number;
}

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
  targetParcelId: string | null;
  targetSectorSX: number;
  targetSectorSZ: number;
  parcelGroundPos: THREE.Vector3;
  blueprintId: FactionStructureBlueprintId;
  buildProgress: number;
  buildDuration: number;
  scaffoldMesh: THREE.Mesh | null;
  projBeamA: THREE.Mesh | null;
  projBeamB: THREE.Mesh | null;
  // Enforcer fields
  fireCooldown: number;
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

  private readonly onStructureBuilt?: (event: StructureBuiltEvent) => void;
  private readonly onActorDestroyed?: (event: ActorDestroyedEvent) => void;
  private readonly onPlayerHit?: (damage: number, factionId: FactionId, point: THREE.Vector3) => void;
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
  private readonly rng = new SeededRandom(0x4b1d9e3f);

  private nextActorSeq = 1;
  private nextBuiltSeq = 1;
  private spawnCheckTimer = 0.4;
  private abstractReuseTimer = 0;
  private distantTransforms = 0;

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
    this.onStructureBuilt = options.onStructureBuilt;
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
    const dist = start.distanceTo(end);
    if (dist < 0.05) {
      mesh.visible = false;
      return;
    }
    mesh.position.copy(start);
    mesh.lookAt(end);
    mesh.scale.set(width, width, dist);
    mesh.visible = true;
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
      targetParcelId: null,
      targetSectorSX: 0,
      targetSectorSZ: 0,
      parcelGroundPos: new THREE.Vector3(),
      blueprintId: FACTION_DEFINITIONS[factionId].blueprintId,
      buildProgress: 0,
      buildDuration: this.builderDurationSec,
      scaffoldMesh,
      projBeamA,
      projBeamB,
      fireCooldown: this.rng.range(0.9, 1.8),
      demoLockTimer: 0,
    };

    this.actors.push(entity);
    return entity;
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
              } else if (role === 'builder') {
                this.pickBuilderParcel(spawned, playerPos);
              } else {
                this.pickHarvesterTarget(spawned, playerPos);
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
          this.destructionSystem.applyHit(
            part.spec.id,
            actor.beamEnd,
            this.tmpVecC,
            HARVESTER_CUT_DAMAGE,
          );
        }
      }
    } else if (actor.beamMesh) {
      actor.beamMesh.visible = false;
    }
  }

  private pickBuilderParcel(actor: ActorEntity, playerPos: THREE.Vector3): void {
    const claimed = new Set<string>();
    for (const other of this.actors) {
      if (other !== actor && other.role === 'builder' && other.targetParcelId) {
        claimed.add(other.targetParcelId);
      }
    }

    const cleared = this.sectorManager.getClearedParcelsInActiveSectors(false);
    let best: { sx: number; sz: number; parcel: SpatialParcel } | null = null;
    let bestDist = Infinity;

    for (const entry of cleared) {
      if (claimed.has(entry.parcel.id)) continue;
      const dist = Math.hypot(
        entry.parcel.center[0] - playerPos.x,
        entry.parcel.center[2] - playerPos.z,
      );
      if (dist > 180) continue;
      if (dist < bestDist) {
        bestDist = dist;
        best = { sx: entry.sector.sx, sz: entry.sector.sz, parcel: entry.parcel };
      }
    }

    if (best) {
      const competing = pickCompetingFaction(
        best.parcel.biomeId,
        this.nextBuiltSeq + best.sx * 13 + best.sz * 29,
      );
      this.setBuilderFaction(actor, competing);
      const groundY = this.resolveParcelGroundY(best.parcel);
      actor.targetParcelId = best.parcel.id;
      actor.targetSectorSX = best.sx;
      actor.targetSectorSZ = best.sz;
      actor.parcelGroundPos.set(best.parcel.center[0], groundY, best.parcel.center[2]);
      actor.targetPos.set(best.parcel.center[0], groundY + 17.5, best.parcel.center[2]);
      actor.buildProgress = 0;
      actor.state = 'approach';
    } else {
      actor.targetParcelId = null;
      actor.state = 'patrol';
      const ang = this.rng.range(0, Math.PI * 2);
      actor.targetPos.set(
        playerPos.x + Math.cos(ang) * 68,
        Math.max(playerPos.y + 16, 16),
        playerPos.z + Math.sin(ang) * 68,
      );
    }
  }

  private hideBuilderProjections(actor: ActorEntity): void {
    if (actor.scaffoldMesh) actor.scaffoldMesh.visible = false;
    if (actor.projBeamA) actor.projBeamA.visible = false;
    if (actor.projBeamB) actor.projBeamB.visible = false;
  }

  private updateBuilder(
    actor: ActorEntity,
    dt: number,
    elapsedSec: number,
    playerPos: THREE.Vector3,
  ): void {
    if (!actor.targetParcelId) {
      this.hideBuilderProjections(actor);
      if (actor.demoLockTimer <= 0 && actor.position.distanceTo(actor.targetPos) < 8) {
        this.pickBuilderParcel(actor, playerPos);
      } else if (actor.demoLockTimer <= 0) {
        // Also immediately notice newly cleared parcels while patrolling
        if (this.sectorManager.getClearedParcelsInActiveSectors(false).length > 0) {
          this.pickBuilderParcel(actor, playerPos);
        }
      }
      this.steerToward(actor, actor.targetPos, 21, dt, elapsedSec);
      actor.mesh.rotation.y += dt * 0.9;
      return;
    }

    if (actor.state === 'approach' && actor.demoLockTimer <= 0) {
      this.hideBuilderProjections(actor);
      this.steerToward(actor, actor.targetPos, 24, dt, elapsedSec);
      actor.mesh.rotation.y += dt * 1.1;
      const horizDist = Math.hypot(
        actor.position.x - actor.targetPos.x,
        actor.position.z - actor.targetPos.z,
      );
      if (horizDist < 4.5 && Math.abs(actor.position.y - actor.targetPos.y) < 4.5) {
        actor.state = 'working';
      }
      return;
    }

    // Working state: hover over parcel, project glowing wireframe scaffold & twin holographic beams
    const hoverY = actor.parcelGroundPos.y + 17.5 + Math.sin(elapsedSec * 2.1 + actor.phase) * 0.45;
    actor.position.set(actor.parcelGroundPos.x, hoverY, actor.parcelGroundPos.z);
    actor.mesh.position.copy(actor.position);
    actor.mesh.rotation.y = elapsedSec * 1.25 + actor.phase;

    if (actor.demoLockTimer <= 0) {
      actor.buildProgress = Math.min(1, actor.buildProgress + dt / actor.buildDuration);
    }

    const scaffoldScaleY = 0.14 + actor.buildProgress * 0.86;
    if (actor.scaffoldMesh) {
      actor.scaffoldMesh.position.copy(actor.parcelGroundPos);
      actor.scaffoldMesh.scale.set(1, scaffoldScaleY, 1);
      actor.scaffoldMesh.rotation.y = elapsedSec * 0.22 + actor.phase;
      actor.scaffoldMesh.visible = true;
    }

    // Twin downward projection beams from +/-X projector prongs to scaffold base corners
    const prongSin = Math.sin(actor.mesh.rotation.y);
    const prongCos = Math.cos(actor.mesh.rotation.y);
    if (actor.projBeamA) {
      this.tmpVecA.set(
        actor.position.x + prongCos * 1.15,
        actor.position.y - 1.9,
        actor.position.z - prongSin * 1.15,
      );
      this.tmpVecB.set(
        actor.parcelGroundPos.x + prongCos * 4.2,
        actor.parcelGroundPos.y + 0.5,
        actor.parcelGroundPos.z - prongSin * 4.2,
      );
      this.orientBeam(actor.projBeamA, this.tmpVecA, this.tmpVecB, 0.42);
    }
    if (actor.projBeamB) {
      this.tmpVecA.set(
        actor.position.x - prongCos * 1.15,
        actor.position.y - 1.9,
        actor.position.z + prongSin * 1.15,
      );
      this.tmpVecB.set(
        actor.parcelGroundPos.x - prongCos * 4.2,
        actor.parcelGroundPos.y + 0.5,
        actor.parcelGroundPos.z + prongSin * 4.2,
      );
      this.orientBeam(actor.projBeamB, this.tmpVecA, this.tmpVecB, 0.42);
    }

    // Construction finished -> materialize brand-new competing faction structure!
    if (actor.buildProgress >= 1.0 && actor.demoLockTimer <= 0) {
      this.completeBuilderConstruction(actor);
    }
  }

  private completeBuilderConstruction(actor: ActorEntity): void {
    const def = FACTION_DEFINITIONS[actor.factionId];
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
    });

    this.hideBuilderProjections(actor);
    actor.targetParcelId = null;
    actor.buildProgress = 0;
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
        this.onPlayerHit?.(HOSTILE_BOLT_DAMAGE, bolt.factionId, bolt.position.clone());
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
    this.quantaSystem.spawnShards(pos, 3, 2.8, this.sectorManager);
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
      this.tickAbstractSpaceReuse(false);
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
