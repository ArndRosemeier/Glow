import * as THREE from 'three';
import type { DamageSource, DestructionSystem } from '../destruction/destructionSystem.ts';
import type {
  BuiltStructureRecord,
  GraftKind,
  GraftedAdditionRecord,
} from '../destruction/sectorDelta.ts';
import {
  ALL_FACTION_IDS,
  FACTION_DEFINITIONS,
  FactionDiplomacyController,
  FactionSystem,
  biomeToOwnerFaction,
  getFactionNpcProfile,
  type FactionDiplomacyView,
  type FactionId,
  type FactionNpcCombatSpec,
  type FactionStructureBlueprintId,
  type NpcCombatRole,
} from '../factions/index.ts';
import type { DataStreamKind, DataStreamSystem } from '../fx/index.ts';
import {
  PALETTE_BASE,
  PALETTE_GLOW,
  SeededRandom,
  VectorMeshBuilder,
  createSurfaceStyle,
  mixHash32,
  type RgbTuple,
  type SurfaceStyle,
} from '../geometry/index.ts';
import { createRibbonEffectMaterial } from '../render/index.ts';
import {
  getFactionArchitecturePalette,
  type FactionArchitecturePalette,
} from '../world/architecture/factionArchitectures.ts';
import {
  ABYSS_Y,
  GRAFT_KIND_LABELS,
  NEXUS_PEACEKEEPER_RADIUS,
  ProjectileBody,
  SECTOR_SIZE,
  WorldBody,
  createMoveEntityResult,
  createStepProjectileResult,
  getDominantBiome,
  getNexusPeacekeeperAnchors,
  isInsideNeutralNexus,
  isPointInMountainTunnel,
  testProjectileSegmentTarget,
  worldToSectorCoord,
  type BiomeId,
  type GrandPlanTarget,
  type MoveEntityResult,
  type ReadonlyVec3,
  type SectorManager,
  type SpatialParcel,
  type StepProjectileResult,
} from '../world/index.ts';
import {
  addAstrolabeRings,
  addFoundryStack,
  addHollowFrameBox,
  addOrigamiBlade,
  addSlopedArmorHull,
  buildBuilderDroneGeometry,
  buildEnforcerGeometry,
  buildHarvesterGeometry,
  buildPeacekeeperGeometry,
  buildWireframeScaffoldGeometry,
  createUnitBeamGeometry,
  getFactionBlueprintSpec,
  orientUnitBeamMesh,
} from './actorGeometry.ts';
import {
  DEFAULT_DIFFICULTY,
  getDifficultyPreset,
  sanitizeDifficultyId,
  scaleDifficultyInt,
  type DifficultyId,
  type DifficultyPreset,
} from '../player/difficulty.ts';
import type { TargetableEntity } from '../player/targetingSystem.ts';
import type { QuantaSystem } from './quantaSystem.ts';

export type HostileActorRole = 'enforcer' | 'interceptor' | 'aegis_bastion' | 'null_reaper';
export type ActorRole = 'harvester' | 'builder' | 'peacekeeper' | HostileActorRole;
export type GridHeatTier = 0 | 1 | 2 | 3 | 4;

export function isHostileActorRole(role: ActorRole): role is HostileActorRole {
  return (
    role === 'enforcer' ||
    role === 'interceptor' ||
    role === 'aegis_bastion' ||
    role === 'null_reaper'
  );
}

export function formatActorRoleLabel(role: ActorRole): string {
  if (role === 'aegis_bastion') return 'AEGIS BASTION';
  if (role === 'null_reaper') return 'NULL-REAPER';
  if (role === 'peacekeeper') return 'NEXUS PEACEKEEPER';
  return role.toUpperCase();
}

export interface GridHeatSnapshot {
  readonly value: number;
  readonly tier: GridHeatTier;
  readonly label: string;
}

export interface WardenBountyTarget {
  readonly pilotId: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly isLocal: boolean;
}

export interface ActorUpdateContext {
  readonly playerVelocity?: THREE.Vector3;
  readonly decoyPosition?: THREE.Vector3 | null;
  readonly lockShedActive?: boolean;
  readonly interceptHostileProjectile?: (prevPos: THREE.Vector3, nextPos: THREE.Vector3) => boolean;
  readonly wardenBountyTargets?: ReadonlyArray<WardenBountyTarget>;
}

export interface DamageActorOptions {
  readonly hitFromPos?: THREE.Vector3;
  readonly shieldPiercing?: boolean;
  readonly hitPoint?: THREE.Vector3;
  readonly hitDir?: THREE.Vector3;
  readonly source?: DamageSource;
  readonly attackerPilotId?: number | null;
}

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
  readonly friendlyFireBlocked?: boolean;
  readonly destroyed: boolean;
  readonly remainingHp: number;
  readonly appliedDamage?: number;
  readonly shieldDeflected?: boolean;
  readonly factionId?: FactionId;
  readonly role?: ActorRole;
}

export interface ActorStunResult {
  readonly handled: boolean;
  readonly friendlyFireBlocked?: boolean;
  readonly stunned: boolean;
  readonly destroyed: boolean;
  readonly remainingHp: number;
  readonly stunRemaining: number;
  readonly factionId?: FactionId;
  readonly role?: ActorRole;
}

export interface SkirmishBoltEvent {
  readonly attackerId: string;
  readonly attackerFactionId: FactionId;
  readonly targetId: string;
  readonly targetFactionId: FactionId;
  readonly origin: THREE.Vector3;
  readonly targetPos: THREE.Vector3;
}

export interface StructureBuiltEvent {
  readonly id: string;
  readonly factionId: FactionId;
  readonly blueprintId: FactionStructureBlueprintId;
  readonly label: string;
  readonly parcelId: string;
  readonly position: THREE.Vector3;
  readonly assistedByPlayer: boolean;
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
  readonly assistedByPlayer: boolean;
  readonly sx?: number;
  readonly sz?: number;
  readonly graftRecord?: GraftedAdditionRecord;
}

export interface ActorDestroyedEvent {
  readonly actorId: string;
  readonly role: ActorRole;
  readonly factionId: FactionId;
  readonly position: THREE.Vector3;
  readonly source: DamageSource;
  readonly byPlayer: boolean;
}

export interface GateDispatchEvent {
  readonly gateId: string;
  readonly factionId: FactionId;
  readonly role: ActorRole;
  readonly position: THREE.Vector3;
  readonly telegraphSec: number;
}

/**
 * Runtime Relay Gate state. All unit dispatches MUST flow through `ActorSystem.beginGateDispatch`
 * using `gate.factionId` exclusively (no dispatch faction override).
 * `factionId` is synced solely from `SectorManager.getRelayGatesInActiveSectors()` in `syncRelayGates`.
 */
export interface RelayGateRuntimeState {
  readonly gateId: string;
  readonly parcelId: string;
  factionId: FactionId;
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
  readonly hp?: number;
  readonly maxHp?: number;
  readonly shield?: number;
  readonly maxShield?: number;
  readonly stunRemaining?: number;
  readonly reaperTelegraphRemaining?: number;
  readonly reaperAimFrozen?: boolean;
}

export interface ActorSystemStats {
  readonly total: number;
  readonly harvesters: number;
  readonly builders: number;
  readonly peacekeepers: number;
  readonly enforcers: number;
  readonly interceptors: number;
  readonly aegisBastions: number;
  readonly nullReapers: number;
  readonly totalHostiles: number;
  readonly gridHeat: number;
  readonly gridHeatTier: GridHeatTier;
  readonly nexusViolationRemaining: number;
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
  /** Canonical diplomacy & friendly-fire protection view (mutate only via `FactionDiplomacyController`). */
  diplomacy?: FactionDiplomacyView;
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
  onSkirmishBolt?: (event: SkirmishBoltEvent) => void;
  onNexusViolation?: (remainingSec: number) => void;
  onWardenProvoked?: (attackerPilotId: number | null, source: DamageSource) => void;
  onPeacekeeperHitPilot?: (
    targetPilotId: number,
    damage: number,
    point: THREE.Vector3,
    incomingDir?: THREE.Vector3,
  ) => void;
  maxHarvesters?: number;
  maxBuilders?: number;
  maxEnforcers?: number;
  builderDurationSec?: number;
  abstractReuseIntervalSec?: number;
  /**
   * When true, applies StarCraft-asymmetric `FACTION_NPC_PROFILES` across all 24 faction NPCs
   * (faction HP, regenerating Harmonic Shields, speed, range, projectile stats, Aegis reduction, Reaper telegraph).
   */
  useFactionCombatProfiles?: boolean;
}

type BuilderTaskKind = 'parcel' | 'stage_expansion' | 'cross_faction_graft' | null;

/**
 * Spatial position owned by `body` (MUST move via `SectorManager.moveEntity` through `moveActor`).
 * `factionId` is immutable once spawned: Relay Gates only dispatch `gate.factionId`, and live actors never flip faction mid-flight.
 */
interface ActorEntity {
  id: string;
  role: ActorRole;
  readonly factionId: FactionId;
  mesh: THREE.Mesh;
  readonly body: WorldBody;
  readonly position: ReadonlyVec3;
  velocity: THREE.Vector3;
  targetPos: THREE.Vector3;
  facingDir: THREE.Vector3;
  hp: number;
  maxHp: number;
  shield: number;
  maxShield: number;
  shieldRegenPerSec: number;
  shieldRegenDelaySec: number;
  shieldHitDelay: number;
  npcProfile: FactionNpcCombatSpec | null;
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
  playerAssistedTask: boolean;
  scaffoldMesh: THREE.Mesh | null;
  projBeamA: THREE.Mesh | null;
  projBeamB: THREE.Mesh | null;
  // Hostile combat fields
  fireCooldown: number;
  enforcerAlertCooldown: number;
  stunTimer: number;
  reaperTelegraphTimer: number;
  reaperAimPos: THREE.Vector3;
  sightBeamMesh: THREE.Mesh | null;
  // Obstacle avoidance steering state (populated when moveEntity reports a solid hit)
  avoidTimer: number;
  avoidDir: THREE.Vector3;
  // Demo freeze timer (briefly holds staged tableau steady for inspection)
  demoLockTimer: number;
  // Tactical Lock-Pulse paint debuff (incoming damage amp + speed slow)
  paintTimer: number;
  paintDamageMult: number;
  paintSpeedMult: number;
}

/** Spatial position owned by `body`; MUST advance via `SectorManager.stepProjectile` (through `body.step`). */
interface HostileBolt {
  mesh: THREE.Mesh;
  readonly body: ProjectileBody;
  readonly position: ReadonlyVec3;
  velocity: THREE.Vector3;
  factionId: FactionId;
  damage: number;
  beamLength: number;
  beamWidth: number;
  hitRadius: number;
  sourceActorId: string | null;
  targetActorId: string | null;
  targetPilotId: number | null;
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
export const AEGIS_SHIELD_HALF_ANGLE_DEG = 55;
export const AEGIS_SHIELD_COS_THRESHOLD = Math.cos((AEGIS_SHIELD_HALF_ANGLE_DEG * Math.PI) / 180);
export const REAPER_TELEGRAPH_SEC = 1.15;
export const REAPER_LOCK_FREEZE_SEC = 0.35;
export const REAPER_LANCE_SPEED = 145;
export const REAPER_LANCE_DAMAGE = 26;
export const INTERCEPTOR_SPEED = 58;
export const INTERCEPTOR_NEEDLE_SPEED = 108;
export const INTERCEPTOR_NEEDLE_DAMAGE = 9;
export const BASTION_ORB_SPEED = 64;
export const BASTION_ORB_DAMAGE = 18;
export const HEAT_COOLDOWN_DELAY_SEC = 8.0;
export const HEAT_COOL_RATE_PER_SEC = 3.8;
export const GATE_SILENCE_HEAT_DROP = 35;
export const SKIRMISH_DETECT_RADIUS = 85;
export const SKIRMISH_BOLT_DAMAGE = 8;

const MAX_DISPATCH_BEAMS = 4;
const DISPATCH_BEAM_HEIGHT = 65;

const DEFAULT_MAX_HARVESTERS = 3;
const DEFAULT_MAX_BUILDERS = 3;
const DEFAULT_BUILDER_DURATION_SEC = 7.5;
const DEFAULT_ABSTRACT_REUSE_INTERVAL_SEC = 12.0;
const MAX_HOSTILE_BOLTS = 32;
const HOSTILE_BOLT_SPEED = 78;
const HOSTILE_BOLT_DAMAGE = 14;
const HARVESTER_CUT_INTERVAL = 0.45;
const HARVESTER_CUT_DAMAGE = 7.5;
const ACTOR_DESPAWN_RADIUS = 235;
const ZERO_VEC3 = new THREE.Vector3();

const HEAT_TIER_LABELS: readonly string[] = [
  'CLEAR',
  'TRACED',
  'PURSUIT',
  'LOCKDOWN',
  'APEX HUNT',
];

const HEAT_TIER_HOSTILE_CAPS: readonly number[] = [4, 4, 5, 6, 7];

/** Computes capped linear predictive lead target (`leadTime = clamp(dist / boltSpeed, 0, maxLeadSec)`). */
export function computePredictiveLeadTarget(
  shooterPos: ReadonlyVec3,
  targetPos: ReadonlyVec3,
  targetVelocity: ReadonlyVec3 | undefined,
  boltSpeed: number,
  maxLeadSec = 0.55,
  out: THREE.Vector3 = new THREE.Vector3(),
): THREE.Vector3 {
  out.set(targetPos.x, targetPos.y, targetPos.z);
  if (!targetVelocity || boltSpeed <= 1e-4 || maxLeadSec <= 0) {
    return out;
  }
  const dist = Math.hypot(
    targetPos.x - shooterPos.x,
    targetPos.y - shooterPos.y,
    targetPos.z - shooterPos.z,
  );
  const leadTime = Math.max(0, Math.min(maxLeadSec, dist / boltSpeed));
  return out.set(
    out.x + targetVelocity.x * leadTime,
    out.y + targetVelocity.y * leadTime,
    out.z + targetVelocity.z * leadTime,
  );
}

/** Maps numeric Grid Heat (`0..100`) to tier `0..4` and readable status badge. */
export function computeGridHeatTier(value: number): { tier: GridHeatTier; label: string } {
  const clamped = Math.max(0, Math.min(100, Number.isFinite(value) ? value : 0));
  const tier: GridHeatTier =
    clamped >= 85 ? 4 : clamped >= 60 ? 3 : clamped >= 35 ? 2 : clamped >= 15 ? 1 : 0;
  return { tier, label: HEAT_TIER_LABELS[tier]! };
}

/** Returns dynamic hostile actor cap for a Grid Heat tier (`4 / 4 / 5 / 6 / 7`). */
export function getHostileCapForHeatTier(tier: GridHeatTier): number {
  return HEAT_TIER_HOSTILE_CAPS[tier] ?? 4;
}

/** Selects the next hostile combat archetype to dispatch based on Heat tier and player altitude. */
export function selectHostileRoleForHeat(
  tier: GridHeatTier,
  playerAltitudeAboveTerrain: number,
  counts: { enforcers: number; interceptors: number; aegisBastions: number; nullReapers: number },
  roll = 0.5,
): HostileActorRole {
  if (tier >= 4) {
    if (counts.nullReapers < 1) return 'null_reaper';
    if (counts.aegisBastions < 1) return 'aegis_bastion';
    if (counts.interceptors < 2 && (playerAltitudeAboveTerrain > 14 || roll < 0.45)) {
      return 'interceptor';
    }
    return roll < 0.35 ? 'null_reaper' : roll < 0.7 ? 'aegis_bastion' : 'interceptor';
  }
  if (tier === 3) {
    if (counts.aegisBastions < 1) return 'aegis_bastion';
    if (counts.interceptors < 2 && (playerAltitudeAboveTerrain > 14 || roll < 0.45)) {
      return 'interceptor';
    }
    return roll < 0.4 ? 'aegis_bastion' : roll < 0.75 ? 'interceptor' : 'enforcer';
  }
  if (tier === 2) {
    if (counts.interceptors < 1 || playerAltitudeAboveTerrain > 14) return 'interceptor';
    return roll < 0.5 ? 'interceptor' : 'enforcer';
  }
  if (playerAltitudeAboveTerrain > 16 && counts.interceptors < 1) {
    return 'interceptor';
  }
  return 'enforcer';
}

function addDirectionalShieldArc(
  builder: VectorMeshBuilder,
  arcRadius: number,
  panelAngles: readonly number[],
  panelWidth: number,
  panelHeight: number,
  shieldStyle: SurfaceStyle,
  trimStyle: SurfaceStyle,
  tiltX = 0,
): void {
  const halfH = panelHeight * 0.5;
  for (const ang of panelAngles) {
    const sx = Math.sin(ang) * arcRadius;
    const sz = Math.cos(ang) * arcRadius;
    builder.addBox({
      center: [sx, 0.05, sz],
      size: [panelWidth, panelHeight, 0.14],
      rotation: [tiltX, ang, 0],
      style: shieldStyle,
    });
    builder.addBox({
      center: [sx, halfH + 0.12, sz],
      size: [panelWidth + 0.08, 0.18, 0.24],
      rotation: [tiltX, ang, 0],
      style: trimStyle,
    });
    builder.addBox({
      center: [sx, -halfH - 0.04, sz],
      size: [panelWidth + 0.08, 0.18, 0.24],
      rotation: [tiltX, ang, 0],
      style: trimStyle,
    });
  }
}

type CombatArchetypePartBuilder = (
  builder: VectorMeshBuilder,
  pal: FactionArchitecturePalette,
  accentStyle: SurfaceStyle,
) => void;

const INTERCEPTOR_BUILDERS: Readonly<Record<FactionId, CombatArchetypePartBuilder>> = {
  weavers(builder, pal, accentStyle) {
    // Origami needle-swallow: ultra-sleek crystal spine, swept razor twin-chevron wings, wingtip shards
    addOrigamiBlade(builder, [0, 0, -2.0], [0, 0, 3.25], [0.68, 0, 0], [0, 0.3, 0], pal.primary, 0.35, 1.0);
    addOrigamiBlade(builder, [0, 0.18, -1.55], [0, 0.16, 1.65], [0, 0.92, 0], [0.12, 0, 0], pal.glow, 0.32, 0.12);
    for (const side of [-1, 1] as const) {
      addOrigamiBlade(
        builder,
        [side * 0.42, 0, -0.35],
        [side * 3.85, 0.14, 1.25],
        [side * 0.12, 0.06, -1.25],
        [0, 0.14, 0],
        pal.secondary,
        0.34,
      );
      builder.addPolyhedron({
        center: [side * 3.65, 0.36, 1.48],
        radius: 0.38,
        kind: 'diamond',
        scale: [0.55, 0.55, 1.55],
        style: accentStyle,
      });
    }
  },
  architects(builder, pal, accentStyle) {
    // Cantilevered tri-rail orthogonal dart: narrow hollow truss spine + 3 cantilevered rail-fins
    addHollowFrameBox(builder, [0, 0, -0.2], [1.05, 0.64, 3.6], 0.16, pal.primary);
    builder.addBox({ center: [0, 0, 2.25], size: [0.58, 0.48, 0.95], style: pal.glow });
    builder.addBox({ center: [0, 0.78, -0.85], size: [0.16, 1.08, 2.25], style: pal.secondary });
    for (const side of [-1, 1] as const) {
      builder.addBox({ center: [side * 1.48, -0.02, -0.35], size: [1.85, 0.16, 1.15], style: pal.secondary });
      builder.addBox({ center: [side * 2.48, 0.08, 0.25], size: [0.22, 0.34, 3.25], style: pal.primary });
      builder.addBox({ center: [side * 2.48, 0.08, 1.95], size: [0.18, 0.2, 0.65], style: accentStyle });
    }
  },
  reclaimers(builder, pal, accentStyle) {
    // Afterburner foundry thruster-dart: compact sloped iron wedge + twin oversized turbine pods
    addSlopedArmorHull(builder, [0, -0.36, 0.15], 0.76, [1.35, 2.55], [0.75, 1.8], pal.primary, pal.secondary);
    builder.addBox({ center: [0, 0.04, 2.35], size: [0.56, 0.34, 0.85], style: accentStyle });
    for (const side of [-1, 1] as const) {
      builder.addBox({
        center: [side * 1.65, 0.04, -0.25],
        size: [0.92, 0.76, 2.75],
        rotation: [0, -side * 0.12, 0],
        style: pal.secondary,
      });
      builder.addBox({ center: [side * 1.65, 0.04, 1.28], size: [0.64, 0.5, 0.44], style: pal.accent });
      addFoundryStack(builder, [side * 1.65, 0.38, -1.25], 1.1, 0.26, pal.primary, pal.glow, 1);
    }
  },
  archivists(builder, pal, accentStyle) {
    // Solar halo seraph-skimmer
    builder.addTaperedPrism({
      baseCenter: [0, -0.26, 0.1],
      height: 0.56,
      bottomRadius: [0.72, 2.45],
      topRadius: [0.42, 1.85],
      sides: 6,
      style: pal.primary,
      capStyle: pal.glow,
    });
    builder.addPolyhedron({
      center: [0, 0.02, 2.55],
      radius: 0.55,
      kind: 'diamond',
      scale: [0.58, 0.36, 1.75],
      style: accentStyle,
    });
    for (const side of [-1, 1] as const) {
      builder.addBox({
        center: [side * 1.92, -0.02, -0.45],
        size: [2.55, 0.16, 0.92],
        rotation: [0, -side * 0.56, -side * 0.14],
        style: pal.primary,
      });
      builder.addBox({
        center: [side * 1.9, 0.04, 0.04],
        size: [2.35, 0.12, 0.18],
        rotation: [0, -side * 0.56, -side * 0.14],
        style: pal.glow,
      });
    }
    builder.addRingTruss({
      center: [0, 0.14, -0.75],
      radius: 1.62,
      tubeWidth: 0.18,
      tubeDepth: 0.16,
      segments: 12,
      rotation: [0.32, 0, 0],
      style: pal.glow,
      accentStyle: pal.primary,
    });
  },
};

const AEGIS_BASTION_BUILDERS: Readonly<Record<FactionId, CombatArchetypePartBuilder>> = {
  weavers(builder, pal, shieldGlow) {
    // Origami faceted prism-bulwark with sharp V-chevron faceted crystal shield wall across +Z
    builder.addTaperedPrism({
      baseCenter: [0, -0.85, -0.3],
      height: 1.85,
      bottomRadius: [2.85, 2.4],
      topRadius: [1.4, 1.35],
      sides: 6,
      style: pal.primary,
      capStyle: pal.glow,
    });
    builder.addPolyhedron({
      center: [0, 1.55, -0.35],
      radius: 1.1,
      kind: 'diamond',
      scale: [1.05, 1.18, 1.25],
      style: pal.accent,
    });
    for (const side of [-1, 1] as const) {
      addOrigamiBlade(
        builder,
        [side * 1.65, 0.1, -0.4],
        [side * 4.45, 0.45, 1.35],
        [side * 0.25, 0.65, -1.65],
        [0, 0.42, 0.25],
        pal.secondary,
        0.38,
      );
      addOrigamiBlade(
        builder,
        [0, 0.1, 4.65],
        [side * 3.85, 0.1, 2.55],
        [0, 1.55, 0],
        [0, 0, 0.22],
        shieldGlow,
        0.5,
        1.0,
      );
    }
  },
  architects(builder, pal, shieldGlow) {
    // Brutalist hollow monolith-aegis with rigid modular orthogonal grid-shield wall across +Z
    addHollowFrameBox(builder, [0, 0.1, -0.25], [4.6, 2.35, 3.8], 0.36, pal.primary);
    builder.addBox({ center: [0, 0.1, -0.25], size: [2.1, 1.35, 1.9], style: pal.glow });
    for (const side of [-1, 1] as const) {
      addHollowFrameBox(builder, [side * 3.25, 0.15, 0.35], [1.45, 1.75, 2.85], 0.24, pal.secondary);
    }
    for (const px of [-2.9, -1.45, 0, 1.45, 2.9]) {
      const pz = 4.35 - Math.abs(px) * 0.22;
      builder.addBox({ center: [px, 0.08, pz], size: [1.34, 2.75, 0.18], style: shieldGlow });
      builder.addBox({ center: [px, 1.56, pz], size: [1.4, 0.22, 0.32], style: pal.secondary });
      builder.addBox({ center: [px, -1.4, pz], size: [1.4, 0.22, 0.32], style: pal.secondary });
    }
  },
  reclaimers(builder, pal, shieldGlow) {
    // Slag-siege ramming bastion: wide iron bunker hull, twin smokestacks, sloped blast-dozer shield
    addSlopedArmorHull(builder, [0, -1.0, -0.35], 2.1, [3.55, 3.1], [2.45, 2.2], pal.primary, pal.secondary);
    for (const side of [-1, 1] as const) {
      builder.addBox({ center: [side * 3.35, 0.0, 0.35], size: [1.25, 1.25, 3.1], style: pal.secondary });
      addFoundryStack(builder, [side * 1.65, 1.0, -1.15], 1.85, 0.44, pal.secondary, pal.glow, 2);
    }
    addDirectionalShieldArc(builder, 4.3, [-0.68, -0.34, 0, 0.34, 0.68], 1.56, 2.55, shieldGlow, pal.secondary, -0.18);
  },
  archivists(builder, pal, shieldGlow) {
    // Sanctuary dome & solar-ward cruiser
    builder.addTaperedPrism({
      baseCenter: [0, -0.95, -0.25],
      height: 1.3,
      bottomRadius: 3.1,
      topRadius: 2.65,
      sides: 8,
      style: pal.primary,
      capStyle: pal.glow,
    });
    builder.addPolyhedron({ center: [0, 1.0, -0.25], radius: 1.95, kind: 'geodesic1', style: pal.primary });
    builder.addRingTruss({
      center: [0, 0.45, -0.25],
      radius: 3.45,
      tubeWidth: 0.26,
      tubeDepth: 0.22,
      segments: 14,
      rotation: [Math.PI * 0.5, 0, 0],
      style: pal.glow,
      accentStyle: pal.primary,
    });
    for (const side of [-1, 1] as const) {
      builder.addTaperedPrism({
        baseCenter: [side * 3.0, -0.55, 0.2],
        height: 1.55,
        bottomRadius: 0.72,
        topRadius: 0.52,
        sides: 8,
        style: pal.secondary,
        capStyle: pal.glow,
      });
    }
    addDirectionalShieldArc(builder, 4.4, [-0.78, -0.39, 0, 0.39, 0.78], 1.52, 2.65, shieldGlow, pal.primary, 0);
  },
};

const NULL_REAPER_BUILDERS: Readonly<Record<FactionId, CombatArchetypePartBuilder>> = {
  weavers(builder, pal, lanceGlow) {
    // Origami prism-lance stalker: tall vertical folded-crystal sail + elongated crystal sniper lance (+Z)
    addOrigamiBlade(builder, [0, -2.55, -0.45], [0, 3.25, -0.35], [0, 0, 1.45], [0.58, 0, 0], pal.primary, 0.45, 0.85);
    addOrigamiBlade(builder, [0, 0.55, -0.2], [0, 0.55, 4.75], [0, 0.36, 0], [0.22, 0, 0], lanceGlow, 0.22, 1.0);
    for (const side of [-1, 1] as const) {
      addOrigamiBlade(
        builder,
        [side * 0.65, 0.65, -0.6],
        [side * 1.45, 0.65, 3.85],
        [side * 0.42, 0.95, 0],
        [0, 0.14, 0],
        pal.secondary,
        0.35,
      );
      addOrigamiBlade(
        builder,
        [side * 0.55, -0.65, -0.3],
        [side * 2.1, -2.15, 0.95],
        [side * 0.25, 0.55, -0.55],
        [0, 0.16, 0],
        pal.primary,
        0.4,
      );
    }
  },
  architects(builder, pal, lanceGlow) {
    // Orthogonal rail-cannon monolith: vertical hollow lattice tower + twin cantilevered railgun barrels (+Z)
    addHollowFrameBox(builder, [0, 0.35, -0.45], [1.65, 4.4, 1.85], 0.24, pal.primary);
    builder.addBox({ center: [0, 0.65, -0.45], size: [0.76, 2.2, 0.95], style: lanceGlow });
    for (const dy of [-0.42, 0.42] as const) {
      builder.addBox({ center: [0, 0.85 + dy, 2.15], size: [0.36, 0.24, 5.2], style: pal.secondary });
    }
    builder.addBox({ center: [0, 0.85, 2.35], size: [0.18, 0.26, 4.9], style: lanceGlow });
    for (const side of [-1, 1] as const) {
      addHollowFrameBox(builder, [side * 1.55, 0.55, -0.15], [0.85, 2.6, 1.55], 0.16, pal.secondary);
    }
  },
  reclaimers(builder, pal, lanceGlow) {
    // Siege slag-cannon artillery stalker: sloped iron gun-carriage, rear counterweight stacks, heavy lance barrel (+Z)
    addSlopedArmorHull(builder, [0, -1.25, -0.6], 2.85, [2.15, 2.05], [1.35, 1.45], pal.primary, pal.secondary);
    builder.addBox({ center: [0, 0.45, 1.85], size: [0.82, 0.78, 4.8], style: pal.secondary });
    builder.addBox({ center: [0, 0.45, 2.25], size: [0.32, 0.32, 4.6], style: lanceGlow });
    for (const bz of [1.2, 2.4, 3.6] as const) {
      builder.addBox({ center: [0, 0.45, bz], size: [1.08, 1.02, 0.26], style: pal.primary });
    }
    for (const side of [-1, 1] as const) {
      addFoundryStack(builder, [side * 1.25, 1.25, -1.25], 2.0, 0.36, pal.secondary, pal.glow, 2);
      builder.addBox({
        center: [side * 1.55, -0.35, 0.35],
        size: [0.68, 1.45, 2.15],
        rotation: [0, 0, side * 0.16],
        style: pal.secondary,
      });
    }
  },
  archivists(builder, pal, lanceGlow) {
    // Astrolabe solar-lance arbiter (+Z)
    builder.addTaperedPrism({
      baseCenter: [0, -2.15, -0.45],
      height: 4.5,
      bottomRadius: 0.55,
      topRadius: 0.95,
      sides: 8,
      style: pal.primary,
      capStyle: pal.glow,
    });
    builder.addTaperedPrism({
      baseCenter: [0, 2.35, -0.45],
      height: 1.35,
      bottomRadius: 0.95,
      topRadius: 0.0,
      sides: 4,
      phaseAngle: Math.PI * 0.25,
      style: pal.glow,
    });
    addAstrolabeRings(builder, [0, 0.65, 0.55], 2.25, 1.65, pal.primary, pal.glow, 14, 0.22);
    builder.addBox({ center: [0, 0.65, 2.25], size: [0.34, 0.34, 4.75], style: pal.primary });
    builder.addPolyhedron({
      center: [0, 0.65, 4.65],
      radius: 0.48,
      kind: 'diamond',
      scale: [0.75, 0.75, 1.65],
      style: lanceGlow,
    });
  },
};

/**
 * Builds crisp procedural Tron vector meshes (oriented along `+Z` forward for `mesh.lookAt()`)
 * for the 3 advanced hostile archetypes across all 4 factions (12 StarCraft-distinct silhouettes)
 * using canonical `tronVectorSurface` attributes only.
 */
export function buildCombatArchetypeGeometry(
  role: Exclude<HostileActorRole, 'enforcer'>,
  faction: FactionId,
): THREE.BufferGeometry {
  const pal = getFactionArchitecturePalette(faction);
  const builder = new VectorMeshBuilder();

  if (role === 'interceptor') {
    const dartAccent = createSurfaceStyle({
      baseColor: PALETTE_BASE.deepVoid,
      glowColor: pal.glow.glowColor,
      circuitDensity: 0.42,
      emissiveStrength: 2.65,
      roughness: 0.09,
      edgeWidth: 1.7,
    });
    INTERCEPTOR_BUILDERS[faction](builder, pal, dartAccent);
    return builder.toBufferGeometry();
  }

  if (role === 'aegis_bastion') {
    const shieldGlow = createSurfaceStyle({
      baseColor: PALETTE_BASE.deepVoid,
      glowColor: pal.glow.glowColor,
      circuitDensity: 0.68,
      emissiveStrength: 2.75,
      roughness: 0.08,
      edgeWidth: 1.8,
    });
    AEGIS_BASTION_BUILDERS[faction](builder, pal, shieldGlow);
    return builder.toBufferGeometry();
  }

  const reaperMagenta: RgbTuple = [1.0, 0.14, 0.68];
  const lanceGlow = createSurfaceStyle({
    baseColor: PALETTE_BASE.deepVoid,
    glowColor: reaperMagenta,
    circuitDensity: 0.44,
    emissiveStrength: 2.85,
    roughness: 0.08,
    edgeWidth: 1.85,
  });
  NULL_REAPER_BUILDERS[faction](builder, pal, lanceGlow);
  return builder.toBufferGeometry();
}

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
  private readonly onSkirmishBolt?: (event: SkirmishBoltEvent) => void;
  private readonly onNexusViolation?: (remainingSec: number) => void;
  private readonly onWardenProvoked?: (attackerPilotId: number | null, source: DamageSource) => void;
  private readonly onPeacekeeperHitPilot?: (
    targetPilotId: number,
    damage: number,
    point: THREE.Vector3,
    incomingDir?: THREE.Vector3,
  ) => void;

  private readonly maxHarvesters: number;
  private readonly maxBuilders: number;
  private readonly explicitMaxEnforcers: number | null;
  private readonly builderDurationSec: number;
  private readonly abstractReuseIntervalSec: number;
  private readonly useFactionCombatProfiles: boolean;

  // Pre-built shared geometries & canonical ribbon materials (zero runtime compiles)
  private readonly harvesterGeoms = new Map<FactionId, THREE.BufferGeometry>();
  private readonly builderGeoms = new Map<FactionId, THREE.BufferGeometry>();
  private readonly enforcerGeoms = new Map<FactionId, THREE.BufferGeometry>();
  private readonly archetypeGeoms = new Map<string, THREE.BufferGeometry>();
  private readonly scaffoldGeoms = new Map<FactionId, THREE.BufferGeometry>();
  private readonly peacekeeperGeom: THREE.BufferGeometry;
  private readonly unitBeamGeom: THREE.BufferGeometry;

  private readonly harvesterBeamMat: THREE.ShaderMaterial;
  private readonly builderBeamMats = new Map<FactionId, THREE.ShaderMaterial>();
  private readonly hostileBoltMat: THREE.ShaderMaterial;
  private readonly peacekeeperBoltMat: THREE.ShaderMaterial;
  private readonly dispatchBeamMat: THREE.ShaderMaterial;

  private readonly actors: ActorEntity[] = [];
  private readonly hostileBolts: HostileBolt[] = [];
  private readonly peacekeeperBolts: HostileBolt[] = [];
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
  private gridHeat = 0;
  private heatCooldownDelay = 0;
  private heatCooldownMultiplier = 1.0;
  private nexusViolationTimer = 0;
  private competitiveArenaEnabled = false;
  private competitiveArenaHalfExtent = 600;
  private difficultyId: DifficultyId = DEFAULT_DIFFICULTY;
  private difficultyPreset: DifficultyPreset = getDifficultyPreset(DEFAULT_DIFFICULTY);
  /** Canonical diplomacy & friendly-fire protection view (mutate only via `FactionDiplomacyController`). */
  private readonly diplomacy: FactionDiplomacyView;
  private readonly lastHeatSourcePos = new THREE.Vector3();

  private readonly tmpVecA = new THREE.Vector3();
  private readonly tmpVecB = new THREE.Vector3();
  private readonly tmpVecC = new THREE.Vector3();
  private readonly tmpVecD = new THREE.Vector3();
  private readonly tmpLosFrom = new THREE.Vector3();
  private readonly tmpLosTo = new THREE.Vector3();
  private readonly tmpBoltDir = new THREE.Vector3();
  private readonly tmpBoltHitPoint = new THREE.Vector3();
  private readonly tmpMoveDelta = new THREE.Vector3();
  private readonly tmpMoveResult: MoveEntityResult = createMoveEntityResult();
  private readonly tmpProjectileResult: StepProjectileResult = createStepProjectileResult();
  private readonly tmpRay = new THREE.Ray();
  private readonly tmpSphere = new THREE.Sphere();

  constructor(options: ActorSystemOptions) {
    this.sectorManager = options.sectorManager;
    this.destructionSystem = options.destructionSystem;
    this.factionSystem = options.factionSystem;
    this.quantaSystem = options.quantaSystem;
    this.diplomacy = options.diplomacy ?? new FactionDiplomacyController();
    this.surfaceMaterial = options.surfaceMaterial;
    this.dataStreamSystem = options.dataStreamSystem;
    this.onStructureBuilt = options.onStructureBuilt;
    this.onGrandPlanProgress = options.onGrandPlanProgress;
    this.onDataStreamEmit = options.onDataStreamEmit;
    this.onActorDestroyed = options.onActorDestroyed;
    this.onPlayerHit = options.onPlayerHit;
    this.onGateDispatchStart = options.onGateDispatchStart;
    this.onSkirmishBolt = options.onSkirmishBolt;
    this.onNexusViolation = options.onNexusViolation;
    this.onWardenProvoked = options.onWardenProvoked;
    this.onPeacekeeperHitPilot = options.onPeacekeeperHitPilot;

    this.maxHarvesters = Math.max(0, Math.floor(options.maxHarvesters ?? DEFAULT_MAX_HARVESTERS));
    this.maxBuilders = Math.max(0, Math.floor(options.maxBuilders ?? DEFAULT_MAX_BUILDERS));
    this.explicitMaxEnforcers =
      options.maxEnforcers !== undefined ? Math.max(0, Math.floor(options.maxEnforcers)) : null;
    this.builderDurationSec = Math.max(1.0, options.builderDurationSec ?? DEFAULT_BUILDER_DURATION_SEC);
    this.abstractReuseIntervalSec = Math.max(
      2.0,
      options.abstractReuseIntervalSec ?? DEFAULT_ABSTRACT_REUSE_INTERVAL_SEC,
    );
    this.useFactionCombatProfiles = Boolean(options.useFactionCombatProfiles);

    this.group.name = 'GlowLivingActors';
    options.scene.add(this.group);

    // Pre-build all actor, archetype, peacekeeper, scaffold, and beam geometries once at boot
    this.unitBeamGeom = createUnitBeamGeometry(1.0);
    this.peacekeeperGeom = buildPeacekeeperGeometry();
    const advancedRoles: readonly Exclude<HostileActorRole, 'enforcer'>[] = [
      'interceptor',
      'aegis_bastion',
      'null_reaper',
    ];
    for (const fid of ALL_FACTION_IDS) {
      const def = FACTION_DEFINITIONS[fid];
      this.harvesterGeoms.set(fid, buildHarvesterGeometry(fid));
      this.builderGeoms.set(fid, buildBuilderDroneGeometry(fid));
      this.enforcerGeoms.set(fid, buildEnforcerGeometry(fid));
      for (const advRole of advancedRoles) {
        this.archetypeGeoms.set(`${advRole}:${fid}`, buildCombatArchetypeGeometry(advRole, fid));
      }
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

    this.peacekeeperBoltMat = createRibbonEffectMaterial({
      mode: 'bolt',
      color: 0xdceeff,
      coreColor: 0xffffff,
      intensity: 4.2,
      opacity: 0.98,
      pulseSpeed: 4.8,
      tailFade: 0.55,
      additive: true,
    });
    options.onMaterialCreated?.(this.peacekeeperBoltMat);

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

    // Pre-allocate hostile bolt pool (all sharing prewarmed tronRibbonEffect mats -> 0 runtime compiles)
    for (let i = 0; i < MAX_HOSTILE_BOLTS; i++) {
      const mesh = new THREE.Mesh(this.unitBeamGeom, this.hostileBoltMat);
      mesh.visible = false;
      mesh.frustumCulled = false;
      this.group.add(mesh);
      const body = new ProjectileBody();
      this.hostileBolts.push({
        mesh,
        body,
        position: body.position,
        velocity: new THREE.Vector3(),
        factionId: 'reclaimers',
        damage: HOSTILE_BOLT_DAMAGE,
        beamLength: 4.2,
        beamWidth: 0.36,
        hitRadius: 2.65,
        sourceActorId: null,
        targetActorId: null,
        targetPilotId: null,
        age: 0,
        maxAge: 2.6,
        active: false,
      });
    }

    // Pre-allocate 12 white-silver Neutral Peacekeeper deterrent bolts (0 runtime compiles)
    for (let i = 0; i < 12; i++) {
      const mesh = new THREE.Mesh(this.unitBeamGeom, this.peacekeeperBoltMat);
      mesh.visible = false;
      mesh.frustumCulled = false;
      this.group.add(mesh);
      const body = new ProjectileBody();
      this.peacekeeperBolts.push({
        mesh,
        body,
        position: body.position,
        velocity: new THREE.Vector3(),
        factionId: 'archivists',
        damage: 24,
        beamLength: 5.2,
        beamWidth: 0.44,
        hitRadius: 3.1,
        sourceActorId: null,
        targetActorId: null,
        targetPilotId: null,
        age: 0,
        maxAge: 2.2,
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

  /** Escalates Grid Heat (`0..100`, resetting cooldown delay) and refreshes high-heat gate readiness. */
  addHeat(delta: number, sourcePos?: THREE.Vector3): void {
    if (!Number.isFinite(delta) || delta <= 0) return;
    const scaledDelta = delta * this.difficultyPreset.heatGainMultiplier;
    const prevTier = computeGridHeatTier(this.gridHeat).tier;
    this.gridHeat = Math.max(0, Math.min(100, this.gridHeat + scaledDelta));
    this.heatCooldownDelay = HEAT_COOLDOWN_DELAY_SEC;
    if (sourcePos) {
      this.lastHeatSourcePos.copy(sourcePos);
    }
    const nextTier = computeGridHeatTier(this.gridHeat).tier;
    if (nextTier > prevTier && nextTier >= 2) {
      for (const gate of this.relayGates.values()) {
        if (gate.live && gate.cooldownRemaining <= 0) {
          gate.waveRemaining = Math.min(nextTier + 1, Math.max(gate.waveRemaining, ENFORCER_WAVE_BUDGET));
        }
      }
    }
  }

  /** Immediately lowers Grid Heat by `delta` (clamped `0..100`). */
  coolHeat(delta: number): void {
    if (!Number.isFinite(delta) || delta <= 0) return;
    this.gridHeat = Math.max(0, Math.min(100, this.gridHeat - delta));
  }

  /** Directly sets Grid Heat (`0..100`) and refreshes cooldown delay when positive. */
  setGridHeat(value: number): GridHeatSnapshot {
    if (Number.isFinite(value)) {
      this.gridHeat = Math.max(0, Math.min(100, value));
      this.heatCooldownDelay = this.gridHeat > 0 ? HEAT_COOLDOWN_DELAY_SEC : 0;
    }
    return this.getGridHeat();
  }

  /** Returns current Grid Heat (`0..100`), tier (`0..4`), and HUD status label. */
  getGridHeat(): GridHeatSnapshot {
    const { tier, label } = computeGridHeatTier(this.gridHeat);
    return { value: this.gridHeat, tier, label };
  }

  /** Sets the Grid Heat passive cooling multiplier (e.g. `1.8` when allied with Archivists). */
  setHeatCooldownMultiplier(mult: number): void {
    if (!Number.isFinite(mult)) return;
    this.heatCooldownMultiplier = Math.max(0.25, Math.min(5.0, mult));
  }

  /** Sets the active 5-tier difficulty preset applied to hostile spawns, combat, heat, and caps. */
  setDifficulty(id: DifficultyId): void {
    const nextId = sanitizeDifficultyId(id);
    this.difficultyId = nextId;
    this.difficultyPreset = getDifficultyPreset(nextId);
  }

  /** Returns the active 5-tier difficulty ID (defaults to `'standard'`). */
  getDifficulty(): DifficultyId {
    return this.difficultyId;
  }

  /**
   * Compatibility wrapper for standalone unit tests: updates the underlying `FactionDiplomacyController`
   * when mutable. Production callers mutate the shared `FactionDiplomacyController` directly.
   */
  setProtectedFactions(factions: readonly FactionId[] | null): void {
    if (this.diplomacy instanceof FactionDiplomacyController) {
      this.diplomacy.setProtectedFactionsOverride(factions);
    }
  }

  /**
   * Compatibility wrapper for standalone unit tests: sets the player's declared faction allegiance
   * on the underlying `FactionDiplomacyController`.
   */
  setPlayerAllegiance(factionId: FactionId | null): void {
    if (this.diplomacy instanceof FactionDiplomacyController) {
      this.diplomacy.setPlayerAllegiance(factionId);
    }
  }

  /** Returns the player's declared faction allegiance, or `null` if unset. */
  getPlayerAllegiance(): FactionId | null {
    return this.diplomacy.getPlayerAllegiance();
  }

  /** Returns all currently protected allied factions under the active combat rule. */
  getProtectedFactions(): FactionId[] {
    return [...this.diplomacy.getProtectedFactionsSnapshot()];
  }

  /** True when the given faction is currently protected from friendly fire and hostile aggro. */
  isFactionProtected(factionId: FactionId | 'peacekeeper' | null | undefined): boolean {
    return this.diplomacy.isPlayerProtectedFaction(factionId);
  }

  /**
   * True when `factionId` is actively hostile to the player under either the canonical
   * diplomacy combat rule or dynamic standing, while strictly respecting protected factions.
   */
  private isFactionHostileToPlayer(factionId: FactionId): boolean {
    if (this.diplomacy.isPlayerProtectedFaction(factionId)) return false;
    return (
      this.diplomacy.isFactionHostileToPlayer(factionId) ||
      this.factionSystem.getStance(factionId) === 'hostile'
    );
  }

  /**
   * Flags a `12s` Neutral Nexus Peacekeeper cease-fire violation if the player fires inside
   * the Central Neutral Nexus (`<= 200m`). Returns `true` when triggered.
   */
  notifyPlayerWeaponFiredInNexus(playerPos: ReadonlyVec3): boolean {
    if (!isInsideNeutralNexus(playerPos.x, playerPos.z)) return false;
    const wasViolating = this.nexusViolationTimer > 0;
    this.nexusViolationTimer = 12.0;
    if (!wasViolating) {
      this.onNexusViolation?.(this.nexusViolationTimer);
    }
    return true;
  }

  /** Remaining seconds on the active Neutral Nexus Peacekeeper violation timer (`0` when clear). */
  getNexusViolationRemaining(): number {
    return this.nexusViolationTimer;
  }

  /** Ensures all 4 cardinal Neutral Nexus Peacekeeper sentinels are active at their patrol gates. */
  ensureNexusPeacekeepers(): number {
    const anchors = getNexusPeacekeeperAnchors();
    const existingIds = new Set<string>();
    for (const actor of this.actors) {
      if (actor.role === 'peacekeeper') {
        existingIds.add(actor.id);
      }
    }
    let spawned = 0;
    for (let i = 0; i < anchors.length; i++) {
      const anchor = anchors[i]!;
      if (existingIds.has(anchor.id)) continue;
      const groundY = this.sampleTerrainY(anchor.x, anchor.z, 6.0);
      const pos = new THREE.Vector3(anchor.x, groundY + 8.5, anchor.z);
      const pk = this.createActor('peacekeeper', 'archivists', pos);
      pk.id = anchor.id;
      pk.mesh.name = anchor.id;
      pk.homePos.copy(pos);
      pk.targetPos.copy(pos);
      pk.phase = anchor.patrolAngle;
      pk.fireCooldown = 0.15;
      pk.state = 'patrol';
      spawned++;
    }
    return spawned;
  }

  /**
   * Switches between open-world living factions and Pure Neutral Ground competitive arenas
   * (`capture_the_flag` / `stock_tournament`).
   *
   * When enabled:
   * - Suppresses Relay Gate combat dispatches & faction NPC spawns so NO player gets friendly AI armies.
   * - Clears non-peacekeeper faction actors and hostile bolts.
   * - Maintains white-silver Neutral Peacekeeper Wardens patrolling mid-arena lanes scaled by arena size:
   *   `2` (Small ≤360m), `4` (Medium ≤800m), `6` (Large >800m).
   */
  setCompetitiveArenaMode(enabled: boolean, arenaHalfExtent = 600): void {
    const clampedHalf = Math.max(200, Math.min(1600, Number.isFinite(arenaHalfExtent) ? arenaHalfExtent : 600));
    const wasEnabled = this.competitiveArenaEnabled;
    const extentChanged = Math.abs(this.competitiveArenaHalfExtent - clampedHalf) > 1;
    this.competitiveArenaEnabled = enabled;
    this.competitiveArenaHalfExtent = clampedHalf;

    if (enabled) {
      this.gridHeat = 0;
      this.nexusViolationTimer = 0;
      for (const gate of this.relayGates.values()) {
        gate.dispatching = false;
        gate.dispatchRole = null;
        gate.dispatchTimer = 0;
        gate.beamSlot = -1;
      }
      for (const beam of this.dispatchBeams) {
        beam.mesh.visible = false;
        beam.gateId = null;
      }
      for (const bolt of this.hostileBolts) {
        bolt.active = false;
        bolt.mesh.visible = false;
        bolt.sourceActorId = null;
        bolt.targetActorId = null;
        bolt.targetPilotId = null;
      }
      if (!wasEnabled || extentChanged) {
        for (const bolt of this.peacekeeperBolts) {
          bolt.active = false;
          bolt.mesh.visible = false;
          bolt.sourceActorId = null;
          bolt.targetActorId = null;
          bolt.targetPilotId = null;
        }
        // Clear all faction actors and previous-size peacekeepers cleanly
        for (let i = this.actors.length - 1; i >= 0; i--) {
          this.removeActorAt(i);
        }
      } else {
        // Ensure zero faction actors remain on neutral ground
        for (let i = this.actors.length - 1; i >= 0; i--) {
          if (this.actors[i]!.role !== 'peacekeeper') {
            this.removeActorAt(i);
          }
        }
      }
      this.ensureCompetitiveWardens();
      return;
    }

    if (wasEnabled) {
      for (const bolt of this.peacekeeperBolts) {
        bolt.active = false;
        bolt.mesh.visible = false;
        bolt.sourceActorId = null;
        bolt.targetActorId = null;
        bolt.targetPilotId = null;
      }
      for (let i = this.actors.length - 1; i >= 0; i--) {
        if (this.actors[i]!.id.startsWith('arena_warden_')) {
          this.removeActorAt(i);
        }
      }
      this.ensureNexusPeacekeepers();
    }
  }

  /** True when Pure Neutral Ground competitive arena mode is active. */
  isCompetitiveArenaMode(): boolean {
    return this.competitiveArenaEnabled;
  }

  /** Target Neutral Peacekeeper Warden count scaled by active competitive arena half-extent. */
  getTargetCompetitiveWardenCount(arenaHalfExtent = this.competitiveArenaHalfExtent): number {
    if (arenaHalfExtent <= 360) return 2;
    if (arenaHalfExtent <= 800) return 4;
    return 6;
  }

  /** Current active Neutral Peacekeeper / Warden count. */
  getCompetitiveWardenCount(): number {
    return this.countByRole('peacekeeper');
  }

  /** Ensures white-silver Neutral Peacekeeper Wardens patrol neutral mid-arena lanes. */
  ensureCompetitiveWardens(): number {
    if (!this.competitiveArenaEnabled) return 0;
    const count = this.getTargetCompetitiveWardenCount(this.competitiveArenaHalfExtent);
    const existingIds = new Set<string>();
    for (const actor of this.actors) {
      if (actor.role === 'peacekeeper') {
        existingIds.add(actor.id);
      }
    }
    const ringRadius = Math.max(68, Math.min(this.competitiveArenaHalfExtent - 70, this.competitiveArenaHalfExtent * 0.28));
    let spawned = 0;
    for (let i = 0; i < count; i++) {
      const id = `arena_warden_${i}`;
      if (existingIds.has(id)) continue;
      // Place symmetrically around neutral mid-arena lanes (avoiding CTF flag stands along ±X)
      const angle = Math.PI * 0.5 + (i / count) * Math.PI * 2;
      const wx = Math.cos(angle) * ringRadius;
      const wz = Math.sin(angle) * ringRadius;
      const groundY = this.sampleTerrainY(wx, wz, 6.0);
      const pos = new THREE.Vector3(wx, groundY + 10.5, wz);
      const pk = this.createActor('peacekeeper', 'archivists', pos);
      pk.id = id;
      pk.mesh.name = id;
      pk.homePos.copy(pos);
      pk.targetPos.copy(pos);
      pk.phase = angle;
      pk.fireCooldown = 0.2;
      pk.state = 'patrol';
      spawned++;
    }
    return spawned;
  }

  /** Returns the effective hostile actor cap for the given (or current) Grid Heat tier. */
  getEffectiveHostileCap(tier: GridHeatTier = computeGridHeatTier(this.gridHeat).tier): number {
    return this.resolveEffectiveHostileCap(tier);
  }

  /**
   * Returns `true` if any live hostile actor is within `radius` meters of `center`
   * so respawn logic can choose a genuinely safe location.
   */
  hasHostilesNear(center: THREE.Vector3, radius = 120): boolean {
    const safeRadius = Number.isFinite(radius) && radius > 0 ? radius : 0;
    const radiusSq = safeRadius * safeRadius;
    for (const actor of this.actors) {
      if (!isHostileActorRole(actor.role)) continue;
      if (this.isFactionProtected(actor.factionId)) continue;
      if (actor.body.distanceToSquared(center) <= radiusSq) {
        return true;
      }
    }
    return false;
  }

  /**
   * Clears any live hostile actors within `radius` meters of `center`, cancels all in-flight
   * hostile bolts, and extinguishes any active Null-Reaper sightline beams for safe respawning.
   */
  clearHostilesAround(center: THREE.Vector3, radius = 150): number {
    const safeRadius = Number.isFinite(radius) && radius > 0 ? radius : 0;
    const radiusSq = safeRadius * safeRadius;
    const removedIds = new Set<string>();
    let cleared = 0;

    for (let i = this.actors.length - 1; i >= 0; i--) {
      const actor = this.actors[i]!;
      if (!isHostileActorRole(actor.role)) continue;
      if (actor.body.distanceToSquared(center) <= radiusSq) {
        removedIds.add(actor.id);
        this.removeActorAt(i);
        cleared++;
      } else if (actor.reaperTelegraphTimer > 0 || actor.sightBeamMesh?.visible) {
        actor.reaperTelegraphTimer = 0;
        if (actor.sightBeamMesh) actor.sightBeamMesh.visible = false;
      }
    }

    if (removedIds.size > 0) {
      for (const gate of this.relayGates.values()) {
        if (gate.activeEnforcerIds.length > 0) {
          gate.activeEnforcerIds = gate.activeEnforcerIds.filter((id) => !removedIds.has(id));
        }
      }
    }

    for (const bolt of this.hostileBolts) {
      if (bolt.active) {
        bolt.active = false;
        bolt.mesh.visible = false;
        bolt.sourceActorId = null;
        bolt.targetActorId = null;
      }
    }
    for (const bolt of this.peacekeeperBolts) {
      if (bolt.active) {
        bolt.active = false;
        bolt.mesh.visible = false;
        bolt.sourceActorId = null;
        bolt.targetActorId = null;
      }
    }
    this.nexusViolationTimer = 0;

    return cleared;
  }

  private scaleHostileFireCooldown(baseSec: number): number {
    return baseSec / this.difficultyPreset.enemyFireRateMultiplier;
  }

  private scaleHostilePredictiveLead(baseMaxLeadSec: number): number {
    return Math.min(0.85, baseMaxLeadSec * this.difficultyPreset.enemyLeadMultiplier);
  }

  private scaleHostileDamage(baseDamage: number): number {
    return scaleDifficultyInt(baseDamage, this.difficultyPreset.incomingDamageMultiplier, 1);
  }

  /** Directly spawns any hostile combat archetype at `pos` (for Citadel raids, staging, & tests). */
  spawnHostileArchetype(
    role: HostileActorRole,
    pos: THREE.Vector3,
    factionId?: FactionId,
    options?: {
      readonly faceTargetPos?: THREE.Vector3;
      readonly immediateTelegraph?: boolean;
      readonly demoLockSec?: number;
    },
  ): SyncableActorSnapshot {
    const resolvedFaction =
      factionId ??
      biomeToOwnerFaction(this.sectorManager.getBiomeInfoAt(pos.x, pos.z).id) ??
      'reclaimers';
    const actor = this.createActor(role, resolvedFaction, pos);
    actor.state = 'pursue';
    actor.homePos.copy(pos);
    if (options?.faceTargetPos) {
      this.setActorFacing(actor, options.faceTargetPos, 0, 0);
    }
    if (options?.demoLockSec && options.demoLockSec > 0) {
      actor.demoLockTimer = options.demoLockSec;
    }
    if (role === 'null_reaper' && options?.immediateTelegraph && options.faceTargetPos) {
      actor.reaperTelegraphTimer =
        this.useFactionCombatProfiles && actor.npcProfile && actor.npcProfile.telegraphSec > 0
          ? actor.npcProfile.telegraphSec
          : REAPER_TELEGRAPH_SEC;
      actor.reaperAimPos.set(
        options.faceTargetPos.x,
        options.faceTargetPos.y + 1.0,
        options.faceTargetPos.z,
      );
      if (actor.sightBeamMesh) {
        const coreStart = this.tmpVecA.set(actor.position.x, actor.position.y + 1.35, actor.position.z);
        this.orientBeam(actor.sightBeamMesh, coreStart, actor.reaperAimPos, 0.34);
        actor.sightBeamMesh.visible = true;
      }
    }
    return this.toSyncSnapshot(actor);
  }

  private orientBeam(mesh: THREE.Mesh, start: THREE.Vector3, end: THREE.Vector3, width: number): void {
    orientUnitBeamMesh(mesh, start, end, width, 0.05);
  }

  private getGeometryForRole(role: ActorRole, factionId: FactionId): THREE.BufferGeometry {
    if (role === 'peacekeeper') return this.peacekeeperGeom;
    if (role === 'harvester') return this.harvesterGeoms.get(factionId)!;
    if (role === 'builder') return this.builderGeoms.get(factionId)!;
    if (role === 'enforcer') return this.enforcerGeoms.get(factionId)!;
    return this.archetypeGeoms.get(`${role}:${factionId}`)!;
  }

  private createActor(role: ActorRole, factionId: FactionId, pos: THREE.Vector3): ActorEntity {
    const geom = this.getGeometryForRole(role, factionId);
    const mesh = new THREE.Mesh(geom, this.surfaceMaterial);
    mesh.position.copy(pos);
    if (role === 'enforcer') mesh.scale.setScalar(1.28);
    else if (role === 'peacekeeper') mesh.scale.setScalar(1.35);
    else if (role === 'interceptor') mesh.scale.setScalar(1.05);
    else if (role === 'aegis_bastion') mesh.scale.setScalar(1.15);
    else if (role === 'null_reaper') mesh.scale.setScalar(1.18);

    mesh.frustumCulled = true;
    const id = `actor_${role}_${this.nextActorSeq++}`;
    mesh.name = id;
    this.group.add(mesh);

    let beamMesh: THREE.Mesh | null = null;
    let scaffoldMesh: THREE.Mesh | null = null;
    let projBeamA: THREE.Mesh | null = null;
    let projBeamB: THREE.Mesh | null = null;
    let sightBeamMesh: THREE.Mesh | null = null;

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
    } else if (role === 'null_reaper') {
      sightBeamMesh = new THREE.Mesh(this.unitBeamGeom, this.dispatchBeamMat);
      sightBeamMesh.visible = false;
      sightBeamMesh.frustumCulled = false;
      this.group.add(sightBeamMesh);
    }

    const npcProfile =
      role === 'peacekeeper' ? null : getFactionNpcProfile(factionId, role as NpcCombatRole);
    const legacyBaseMaxHp =
      role === 'peacekeeper'
        ? 999
        : role === 'harvester'
          ? 70
          : role === 'builder'
            ? 60
            : role === 'interceptor'
              ? 42
              : role === 'aegis_bastion'
                ? 140
                : role === 'null_reaper'
                  ? 115
                  : 55;
    const baseMaxHp =
      this.useFactionCombatProfiles && npcProfile ? npcProfile.maxHp : legacyBaseMaxHp;
    const maxHp = isHostileActorRole(role)
      ? scaleDifficultyInt(baseMaxHp, this.difficultyPreset.enemyHpMultiplier, 10)
      : baseMaxHp;
    const maxShield =
      this.useFactionCombatProfiles && npcProfile ? npcProfile.maxShield : 0;
    const shieldRegenPerSec =
      this.useFactionCombatProfiles && npcProfile ? npcProfile.shieldRegenPerSec : 0;
    const shieldRegenDelaySec =
      this.useFactionCombatProfiles && npcProfile ? npcProfile.shieldRegenDelaySec : 0;
    const hitRadius =
      role === 'aegis_bastion'
        ? 5.4
        : role === 'null_reaper'
          ? 4.8
          : role === 'enforcer'
            ? 4.4
            : role === 'interceptor'
              ? 3.6
              : 3.8;

    const body = new WorldBody(pos.x, pos.y, pos.z);
    const entity: ActorEntity = {
      id,
      role,
      factionId,
      mesh,
      body,
      position: body.position,
      velocity: new THREE.Vector3(),
      targetPos: pos.clone(),
      facingDir: new THREE.Vector3(0, 0, 1),
      hp: maxHp,
      maxHp,
      shield: maxShield,
      maxShield,
      shieldRegenPerSec,
      shieldRegenDelaySec,
      shieldHitDelay: 0,
      npcProfile,
      hitRadius,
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
      playerAssistedTask: false,
      scaffoldMesh,
      projBeamA,
      projBeamB,
      fireCooldown: isHostileActorRole(role)
        ? this.scaleHostileFireCooldown(this.rng.range(0.85, 1.65))
        : this.rng.range(0.85, 1.65),
      enforcerAlertCooldown: 0.5,
      stunTimer: 0,
      reaperTelegraphTimer: 0,
      reaperAimPos: pos.clone(),
      sightBeamMesh,
      avoidTimer: 0,
      avoidDir: new THREE.Vector3(),
      demoLockTimer: 0,
      paintTimer: 0,
      paintDamageMult: 1,
      paintSpeedMult: 1,
    };

    this.actors.push(entity);
    return entity;
  }

  private emitActorDataStream(
    from: ReadonlyVec3,
    to: ReadonlyVec3,
    colorHex: number,
    kind: DataStreamKind,
    durationOverride?: number,
  ): void {
    const fromVec = from instanceof THREE.Vector3 ? from : this.tmpLosFrom.set(from.x, from.y, from.z);
    const toVec = to instanceof THREE.Vector3 ? to : this.tmpLosTo.set(to.x, to.y, to.z);
    const emitted = this.dataStreamSystem?.emitStream(fromVec, toVec, colorHex, kind, durationOverride);
    if (emitted || !this.dataStreamSystem) {
      this.onDataStreamEmit?.(kind, fromVec, toVec);
    }
  }

  private removeActorAt(index: number): void {
    const actor = this.actors[index]!;
    this.group.remove(actor.mesh);
    if (actor.beamMesh) this.group.remove(actor.beamMesh);
    if (actor.scaffoldMesh) this.group.remove(actor.scaffoldMesh);
    if (actor.projBeamA) this.group.remove(actor.projBeamA);
    if (actor.projBeamB) this.group.remove(actor.projBeamB);
    if (actor.sightBeamMesh) this.group.remove(actor.sightBeamMesh);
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

  private countHostilesAndPending(): {
    enforcers: number;
    interceptors: number;
    aegisBastions: number;
    nullReapers: number;
    total: number;
  } {
    let enforcers = 0;
    let interceptors = 0;
    let aegisBastions = 0;
    let nullReapers = 0;
    const tally = (role: ActorRole | null): void => {
      if (role === 'enforcer') enforcers++;
      else if (role === 'interceptor') interceptors++;
      else if (role === 'aegis_bastion') aegisBastions++;
      else if (role === 'null_reaper') nullReapers++;
    };
    for (const a of this.actors) tally(a.role);
    for (const gate of this.relayGates.values()) {
      if (gate.live && gate.dispatching) tally(gate.dispatchRole);
    }
    return {
      enforcers,
      interceptors,
      aegisBastions,
      nullReapers,
      total: enforcers + interceptors + aegisBastions + nullReapers,
    };
  }

  private acquireDispatchBeam(gateId: string, role: ActorRole, factionId: FactionId): number {
    for (let i = 0; i < this.dispatchBeams.length; i++) {
      const slot = this.dispatchBeams[i]!;
      if (slot.gateId === null) {
        slot.gateId = gateId;
        slot.mesh.material = isHostileActorRole(role)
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
        existing.factionId = snap.factionId;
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
    const wasLive = gate.live;
    gate.live = false;
    gate.dispatching = false;
    gate.dispatchRole = null;
    gate.dispatchTimer = 0;
    gate.waveRemaining = 0;
    gate.demoHoldTimer = 0;
    this.releaseDispatchBeam(gate);
    if (wasLive) {
      this.coolHeat(GATE_SILENCE_HEAT_DROP);
    }
  }

  /**
   * Immediately silences a destroyed Faction Relay Gate, aborting any active dispatch
   * telegraph beam, cooling Grid Heat by `-35`, and halting all future spawns until rebuilt.
   */
  notifyGateDestroyed(gateId: string): boolean {
    const gate = this.relayGates.get(gateId);
    if (!gate) return false;
    this.silenceGateState(gate);
    return true;
  }

  /** Canonical Relay Gate dispatch seam: a gate may ONLY ever dispatch its own `gate.factionId`. */
  private beginGateDispatch(
    gate: RelayGateRuntimeState,
    role: ActorRole,
    durationSec: number,
  ): void {
    const factionId = gate.factionId;
    gate.dispatching = true;
    gate.dispatchRole = role;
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
          const isHostile = gate.dispatchRole !== null && isHostileActorRole(gate.dispatchRole);
          const width = (isHostile ? 1.55 + progress * 1.35 : 0.95) * pulse;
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
          const fid = gate.factionId;
          gate.dispatching = false;
          gate.dispatchRole = null;
          gate.dispatchTimer = 0;
          this.releaseDispatchBeam(gate);

          if (role && gate.live) {
            const heatTier = computeGridHeatTier(this.gridHeat).tier;
            const alliedGate = this.isFactionProtected(fid);
            const stillHostile =
              !isHostileActorRole(role) ||
              (!alliedGate && (this.isFactionHostileToPlayer(fid) || heatTier >= 2));
            if (stillHostile) {
              const spawnVec = new THREE.Vector3(
                gate.spawnPoint[0],
                gate.spawnPoint[1],
                gate.spawnPoint[2],
              );
              const spawned = this.createActor(role, gate.factionId, spawnVec);
              spawned.homeGateId = gate.gateId;
              spawned.homePos.copy(spawnVec);
              if (isHostileActorRole(role)) {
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
    if (this.relayGates.size === 0) {
      this.syncRelayGates();
    }
    const nativeOwner = biomeToOwnerFaction(parcel.biomeId);
    let sourceGate: RelayGateRuntimeState | null = null;
    if (!factionOverride) {
      let bestOwnerGate: RelayGateRuntimeState | null = null;
      let bestOwnerDist = Infinity;
      let bestAnyGate: RelayGateRuntimeState | null = null;
      let bestAnyDist = Infinity;
      for (const gate of this.relayGates.values()) {
        if (!gate.live) continue;
        const d = Math.hypot(
          gate.position[0] - parcel.center[0],
          gate.position[2] - parcel.center[2],
        );
        if (gate.factionId === nativeOwner && d < bestOwnerDist) {
          bestOwnerDist = d;
          bestOwnerGate = gate;
        }
        if (d < bestAnyDist) {
          bestAnyDist = d;
          bestAnyGate = gate;
        }
      }
      sourceGate = bestOwnerGate ?? bestAnyGate;
    }
    const factionId = factionOverride ?? sourceGate?.factionId ?? nativeOwner;
    const groundY = this.resolveParcelGroundY(parcel);
    const hoverPos = new THREE.Vector3(parcel.center[0], groundY + 17.5, parcel.center[2]);
    const actor = this.createActor('builder', factionId, hoverPos);
    if (sourceGate) {
      actor.homeGateId = sourceGate.gateId;
      actor.homePos.set(
        sourceGate.spawnPoint[0],
        sourceGate.spawnPoint[1],
        sourceGate.spawnPoint[2],
      );
    }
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

  private sampleTerrainY(x: number, z: number, fallbackY: number): number {
    const surf = this.sectorManager.sampleSurface(x, z);
    return surf.surfaceType !== 'abyss' ? surf.height : fallbackY;
  }

  private pickNearestLiveUtilityGate(
    playerPos: ReadonlyVec3,
    role?: 'harvester' | 'builder',
  ): RelayGateRuntimeState | null {
    let best: RelayGateRuntimeState | null = null;
    let bestScore = Infinity;
    for (const gate of this.relayGates.values()) {
      if (!gate.live || gate.dispatching) continue;
      const d = Math.hypot(gate.position[0] - playerPos.x, gate.position[2] - playerPos.z);
      let score = d;
      if (role) {
        let sameRoleCount = 0;
        let otherUtilCount = 0;
        for (const a of this.actors) {
          if (a.homeGateId !== gate.gateId) continue;
          if (a.role === role) sameRoleCount++;
          else if (a.role === 'harvester' || a.role === 'builder') otherUtilCount++;
        }
        score += sameRoleCount * 140 + otherUtilCount * 45;
      }
      if (score < bestScore) {
        bestScore = score;
        best = gate;
      }
    }
    return best;
  }

  private resolveEffectiveHostileCap(tier: GridHeatTier): number {
    if (this.explicitMaxEnforcers === 0) return 0;
    const tierCap = Math.max(
      2,
      getHostileCapForHeatTier(tier) + this.difficultyPreset.hostileCapBonus,
    );
    if (this.explicitMaxEnforcers !== null) {
      if (tier === 0) {
        return Math.min(this.explicitMaxEnforcers, tierCap);
      }
      return Math.max(this.explicitMaxEnforcers, tierCap);
    }
    return tierCap;
  }

  private maintainPopulation(playerPos: THREE.Vector3): void {
    const distFromNexus = Math.hypot(playerPos.x, playerPos.z);
    if (distFromNexus <= 420) {
      this.ensureNexusPeacekeepers();
    }

    // Prune distant non-working utility actors to stay focused around the player
    for (let i = this.actors.length - 1; i >= 0; i--) {
      const a = this.actors[i]!;
      if (a.demoLockTimer > 0) continue;
      if (a.role === 'peacekeeper') {
        if (distFromNexus > 520) {
          this.removeActorAt(i);
        }
        continue;
      }
      if (isHostileActorRole(a.role)) continue; // Hostiles disengage & fly back to home gate
      if (a.body.distanceTo(playerPos) > ACTOR_DESPAWN_RADIUS) {
        this.removeActorAt(i);
      }
    }

    // 1. Hostile Relay Gate Dispatches scaled by Grid Heat tier (0..4)
    const heatTier = computeGridHeatTier(this.gridHeat).tier;
    const hostileCap = this.resolveEffectiveHostileCap(heatTier);
    const playerBiomeFaction = biomeToOwnerFaction(
      this.sectorManager.getBiomeInfoAt(playerPos.x, playerPos.z).id,
    );
    const inSafeHaven =
      (this.isFactionProtected(playerBiomeFaction) || isInsideNeutralNexus(playerPos.x, playerPos.z)) &&
      heatTier === 0;
    let hasAnyHostileFaction = false;
    for (let i = 0; i < ALL_FACTION_IDS.length; i++) {
      if (this.isFactionHostileToPlayer(ALL_FACTION_IDS[i]!)) {
        hasAnyHostileFaction = true;
        break;
      }
    }
    if (hostileCap > 0 && !inSafeHaven && (hasAnyHostileFaction || heatTier >= 2)) {
      const counts = this.countHostilesAndPending();
      let hostileSlots = hostileCap - counts.total;
      if (hostileSlots > 0) {
        const eligible: Array<{ gate: RelayGateRuntimeState; dist: number }> = [];
        for (const gate of this.relayGates.values()) {
          if (!gate.live || gate.dispatching) continue;
          if (this.isFactionProtected(gate.factionId)) continue;
          if (!this.isFactionHostileToPlayer(gate.factionId) && heatTier < 2) continue;
          if (gate.cooldownRemaining > 0 || gate.waveRemaining <= 0) continue;
          const dist = Math.hypot(gate.position[0] - playerPos.x, gate.position[2] - playerPos.z);
          if (dist <= GATE_AGGRO_RADIUS) {
            eligible.push({ gate, dist });
          }
        }
        eligible.sort((a, b) => a.dist - b.dist);
        const terrainY = this.sampleTerrainY(playerPos.x, playerPos.z, playerPos.y);
        const altitude = playerPos.y - terrainY;
        for (const item of eligible) {
          if (hostileSlots <= 0) break;
          const dispatchRole = selectHostileRoleForHeat(heatTier, altitude, counts, this.rng.next());
          this.beginGateDispatch(item.gate, dispatchRole, DISPATCH_TELEGRAPH_SEC);
          if (dispatchRole === 'enforcer') counts.enforcers++;
          else if (dispatchRole === 'interceptor') counts.interceptors++;
          else if (dispatchRole === 'aegis_bastion') counts.aegisBastions++;
          else counts.nullReapers++;
          hostileSlots--;
        }
      }
    }

    // 2. Utility Harvesters & Builders emerge physically from nearby live Relay Gates (0.85s),
    //    strictly matching each gate's own `gate.factionId`.
    //    If all local Relay Gates in loaded sectors are destroyed, zero new actors spawn locally.
    if (this.countByRole('harvester') + this.countPendingByRole('harvester') < this.maxHarvesters) {
      const gate = this.pickNearestLiveUtilityGate(playerPos, 'harvester');
      if (gate) {
        this.beginGateDispatch(gate, 'harvester', UTILITY_TELEGRAPH_SEC);
      }
    }

    if (this.countByRole('builder') + this.countPendingByRole('builder') < this.maxBuilders) {
      const gate = this.pickNearestLiveUtilityGate(playerPos, 'builder');
      if (gate) {
        this.beginGateDispatch(gate, 'builder', UTILITY_TELEGRAPH_SEC);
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
      if (
        part.spec.kind === 'plate' ||
        part.spec.kind === 'relay_gate' ||
        part.spec.kind === 'blueprint_vault'
      ) {
        continue;
      }
      if (claimed.has(part.spec.id)) continue;
      const owner = part.spec.factionId ?? biomeToOwnerFaction(sector.biomeId);
      if (this.diplomacy.areFactionsAllied(owner, actor.factionId)) continue;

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
      this.sanitizePatrolTarget(actor.targetPos);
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

    const targetOwner = found
      ? (found.part.spec.factionId ?? biomeToOwnerFaction(found.sector.biomeId))
      : null;
    if (
      !found ||
      (targetOwner !== null && this.diplomacy.areFactionsAllied(targetOwner, actor.factionId))
    ) {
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
      const toVantage = actor.body.distanceTo(actor.targetPos);
      if (actor.state !== 'working') {
        this.steerToward(actor, actor.targetPos, 22, dt, elapsedSec);
        if (toVantage < 6.5) {
          actor.state = 'working';
          actor.cutTickTimer = 0.2;
        }
      } else {
        // Gentle orbital hover while slicing (routed through canonical moveEntity)
        const hoverY = actor.targetPos.y + Math.sin(elapsedSec * 1.4 + actor.phase) * 0.9;
        const dy = (hoverY - actor.position.y) * Math.min(1, dt * 3);
        this.moveActor(actor, 0, dy, 0);
      }
    } else {
      const hoverY = actor.targetPos.y + Math.sin(elapsedSec * 1.6 + actor.phase) * 0.35;
      this.moveActor(
        actor,
        actor.targetPos.x - actor.position.x,
        hoverY - actor.position.y,
        actor.targetPos.z - actor.position.z,
      );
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
            { source: 'ai' },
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
    let bestSameFaction: ReadonlyVec3 | null = null;
    let bestSameDist = Infinity;
    let bestAlly: ReadonlyVec3 | null = null;
    let bestAllyDist = Infinity;
    for (const other of this.actors) {
      if (other.role !== 'builder') continue;
      if (!this.diplomacy.areFactionsAllied(harvester.factionId, other.factionId)) continue;
      const d = harvester.body.distanceTo(other.position);
      if (d <= 1.0) continue;
      if (other.factionId === harvester.factionId) {
        if (d < bestSameDist) {
          bestSameDist = d;
          bestSameFaction = other.position;
        }
      } else if (d < bestAllyDist) {
        bestAllyDist = d;
        bestAlly = other.position;
      }
    }
    let bestTarget: ReadonlyVec3 | null = bestSameFaction ?? bestAlly;
    if (!bestTarget) {
      let bestGateSame: RelayGateRuntimeState | null = null;
      let bestGateSameDist = Infinity;
      let bestGateAlly: RelayGateRuntimeState | null = null;
      let bestGateAllyDist = Infinity;
      for (const gate of this.relayGates.values()) {
        if (!gate.live) continue;
        if (!this.diplomacy.areFactionsAllied(harvester.factionId, gate.factionId)) continue;
        const d = Math.hypot(
          gate.position[0] - harvester.position.x,
          gate.position[2] - harvester.position.z,
        );
        if (gate.factionId === harvester.factionId) {
          if (d < bestGateSameDist) {
            bestGateSameDist = d;
            bestGateSame = gate;
          }
        } else if (d < bestGateAllyDist) {
          bestGateAllyDist = d;
          bestGateAlly = gate;
        }
      }
      const chosenGate = bestGateSame ?? bestGateAlly;
      if (chosenGate) {
        bestTarget = this.tmpVecC.set(
          chosenGate.spawnPoint[0],
          chosenGate.spawnPoint[1],
          chosenGate.spawnPoint[2],
        );
      }
    }
    if (bestTarget) {
      this.emitActorDataStream(
        harvester.position,
        bestTarget,
        FACTION_DEFINITIONS[harvester.factionId].glowHex,
        'harvester_handoff',
      );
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
      playerAssistedTask: false,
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

    // Role 1 (Highest priority): Reclaim cleared spatial parcels strictly as actor.factionId
    // (never mutating a live Builder's faction mid-flight). Prefer own-territory parcels & cleared
    // relay gates over neutral/enemy expansion parcels.
    const cleared = this.sectorManager.getClearedParcelsInActiveSectors(false);
    let bestParcel: { sx: number; sz: number; parcel: SpatialParcel } | null = null;
    let bestParcelScore = Infinity;

    for (const entry of cleared) {
      if (claimedParcels.has(entry.parcel.id)) continue;
      const dist = Math.hypot(
        entry.parcel.center[0] - playerPos.x,
        entry.parcel.center[2] - playerPos.z,
      );
      if (dist > 180) continue;
      const parcelOwner = biomeToOwnerFaction(entry.parcel.biomeId);
      const isOwnTerritory = parcelOwner === actor.factionId;
      const isOwnRelayGate = entry.parcel.purpose === 'relay_gate' && isOwnTerritory;
      const score = dist - (isOwnRelayGate ? 45 : isOwnTerritory ? 20 : 0);
      if (score < bestParcelScore) {
        bestParcelScore = score;
        bestParcel = { sx: entry.sector.sx, sz: entry.sector.sz, parcel: entry.parcel };
      }
    }

    if (bestParcel) {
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
    // Always constructs using actor.factionId without ever mutating a live Builder's faction.
    const gpTargets = this.sectorManager.getGrandPlanTargetsInActiveSectors();
    let bestStageTarget: GrandPlanTarget | null = null;
    let bestStageScore = Infinity;
    let bestGraftTarget: GrandPlanTarget | null = null;
    let bestGraftScore = Infinity;

    for (const target of gpTargets) {
      if (claimedGrandPlans.has(target.id)) continue;
      const dist = Math.hypot(
        target.anchorPosition[0] - playerPos.x,
        target.anchorPosition[2] - playerPos.z,
      );
      if (dist > 220) continue;
      if (target.kind === 'stage_expansion') {
        const score = dist - (target.nativeFactionId === actor.factionId ? 25 : 0);
        if (score < bestStageScore) {
          bestStageScore = score;
          bestStageTarget = target;
        }
      } else if (target.kind === 'cross_faction_graft') {
        const score = dist - (target.nativeFactionId !== actor.factionId ? 40 : 0);
        if (score < bestGraftScore) {
          bestGraftScore = score;
          bestGraftTarget = target;
        }
      }
    }

    const chosenTarget = bestStageTarget ?? bestGraftTarget;
    if (chosenTarget) {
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
    this.sanitizePatrolTarget(actor.targetPos);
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

    // Collaborating Builder peer-to-peer blueprint handshake strictly with rule-allied builders (preferring exact faction)
    let bestPeer: ReadonlyVec3 | null = null;
    let bestScore = Infinity;
    for (const other of this.actors) {
      if (other === actor || other.role !== 'builder') continue;
      if (!this.diplomacy.areFactionsAllied(actor.factionId, other.factionId)) continue;
      const d = actor.body.distanceTo(other.position);
      if (d > 4 && d < 85) {
        const score = other.factionId === actor.factionId ? d : d + 100;
        if (score < bestScore) {
          bestScore = score;
          bestPeer = other.position;
        }
      }
    }
    if (bestPeer) {
      this.emitActorDataStream(actor.position, bestPeer, colorHex, 'builder_blueprint');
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
      if (actor.demoLockTimer <= 0 && actor.body.distanceTo(actor.targetPos) < 8) {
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

    // Working state: hover over parcel or Grand Plan anchor via canonical moveEntity
    const hoverOffset = actor.builderTaskKind === 'parcel' ? 17.5 : 15.5;
    const hoverY =
      actor.parcelGroundPos.y + hoverOffset + Math.sin(elapsedSec * (overcharged ? 5.2 : 2.1) + actor.phase) * 0.45;
    this.moveActor(
      actor,
      actor.parcelGroundPos.x - actor.position.x,
      hoverY - actor.position.y,
      actor.parcelGroundPos.z - actor.position.z,
    );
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
    const assistedByPlayer = actor.playerAssistedTask || actor.overchargeRemaining > 0;

    if (taskKind === 'stage_expansion' && actor.grandPlanMegaId) {
      const res = this.sectorManager.advanceMegastructureStage(
        actor.grandPlanMegaId,
        actor.factionId,
      );
      if (res.advanced) {
        this.grandPlanStagesAdvanced++;
        this.factionSystem.recordParcelTransformed(actor.factionId, assistedByPlayer ? 5 : 0);
        this.emitBuilderBlueprintStreams(actor);
        this.onGrandPlanProgress?.({
          kind: 'stage_expansion',
          factionId: actor.factionId,
          megastructureId: res.megastructureId,
          stage: res.newStage,
          label: `GRAND PLAN STAGE ${res.newStage}/4`,
          position: actor.parcelGroundPos.clone(),
          assistedByPlayer,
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
        this.factionSystem.recordParcelTransformed(actor.factionId, assistedByPlayer ? 4 : 0);
        this.emitBuilderBlueprintStreams(actor);
        this.onGrandPlanProgress?.({
          kind: 'cross_faction_graft',
          factionId: actor.factionId,
          megastructureId: record.hostMegastructureId,
          graftKind,
          label: `GRAFTED ${GRAFT_KIND_LABELS[graftKind]}`,
          position: actor.parcelGroundPos.clone(),
          assistedByPlayer,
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
      this.factionSystem.recordParcelTransformed(actor.factionId, assistedByPlayer ? 4 : 0);
      this.onStructureBuilt?.({
        id: builtId,
        factionId: actor.factionId,
        blueprintId: actor.blueprintId,
        label: bpSpec.label,
        parcelId: record.parcelId,
        position: actor.parcelGroundPos.clone(),
        assistedByPlayer,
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
    this.sanitizePatrolTarget(actor.targetPos);
    void def;
  }

  private spawnCombatBolt(params: {
    actor: ActorEntity;
    origin: ReadonlyVec3;
    targetPos: ReadonlyVec3;
    speed: number;
    damage: number;
    beamLength: number;
    beamWidth: number;
    hitRadius: number;
    maxAge?: number;
    targetActorId?: string | null;
    material?: THREE.ShaderMaterial;
  }): boolean {
    const slot = this.hostileBolts.find((b) => !b.active);
    if (!slot) return false;

    this.tmpVecB.set(
      params.targetPos.x - params.origin.x,
      params.targetPos.y - params.origin.y,
      params.targetPos.z - params.origin.z,
    );
    if (this.tmpVecB.lengthSq() < 1e-4) return false;
    this.tmpVecB.normalize();

    slot.active = true;
    slot.age = 0;
    slot.maxAge = params.maxAge ?? 2.6;
    slot.factionId = params.actor.factionId;
    slot.damage = params.damage;
    slot.beamLength = params.beamLength;
    slot.beamWidth = params.beamWidth;
    slot.hitRadius = params.hitRadius;
    slot.sourceActorId = params.actor.id;
    slot.targetActorId = params.targetActorId ?? null;
    slot.mesh.material = params.material ?? this.hostileBoltMat;
    slot.body.launchFrom(params.origin, this.tmpVecB, 2.0);
    slot.velocity.copy(this.tmpVecB).multiplyScalar(params.speed);

    const slotPos = slot.body.asReadonlyVector3();
    this.tmpVecC.copy(slotPos).addScaledVector(this.tmpVecB, slot.beamLength);
    this.orientBeam(slot.mesh, slotPos, this.tmpVecC, slot.beamWidth);
    return true;
  }

  private setActorFacing(
    actor: ActorEntity,
    lookTarget: ReadonlyVec3,
    dt: number,
    maxTurnRateRadSec = 0,
  ): void {
    this.tmpVecA.set(
      lookTarget.x - actor.position.x,
      lookTarget.y - actor.position.y,
      lookTarget.z - actor.position.z,
    );
    if (this.tmpVecA.lengthSq() < 1e-5) return;
    this.tmpVecA.normalize();

    if (maxTurnRateRadSec > 0 && dt > 0) {
      const curYaw = Math.atan2(actor.facingDir.x, actor.facingDir.z);
      const targetYaw = Math.atan2(this.tmpVecA.x, this.tmpVecA.z);
      let deltaYaw = targetYaw - curYaw;
      while (deltaYaw > Math.PI) deltaYaw -= Math.PI * 2;
      while (deltaYaw < -Math.PI) deltaYaw += Math.PI * 2;
      const step = Math.max(-maxTurnRateRadSec * dt, Math.min(maxTurnRateRadSec * dt, deltaYaw));
      const nextYaw = curYaw + step;
      const horiz = Math.hypot(this.tmpVecA.x, this.tmpVecA.z);
      const nextY = actor.facingDir.y + (this.tmpVecA.y - actor.facingDir.y) * Math.min(1, dt * 4);
      actor.facingDir.set(Math.sin(nextYaw) * Math.max(0.25, horiz), nextY, Math.cos(nextYaw) * Math.max(0.25, horiz)).normalize();
    } else {
      actor.facingDir.copy(this.tmpVecA);
    }

    actor.mesh.lookAt(
      actor.position.x + actor.facingDir.x * 10,
      actor.position.y + actor.facingDir.y * 10,
      actor.position.z + actor.facingDir.z * 10,
    );
  }

  private findRivalSkirmishTarget(actor: ActorEntity): ActorEntity | null {
    if (actor.role === 'peacekeeper') return null;
    let best: ActorEntity | null = null;
    let bestDist = SKIRMISH_DETECT_RADIUS;
    for (const other of this.actors) {
      if (other === actor || other.role === 'peacekeeper') continue;
      if (!this.diplomacy.areFactionsHostile(actor.factionId, other.factionId)) continue;
      const d = actor.body.distanceTo(other.position);
      if (d <= bestDist) {
        bestDist = d;
        best = other;
      }
    }
    return best;
  }

  private updateHostileActor(
    actor: ActorEntity,
    dt: number,
    elapsedSec: number,
    playerPos: THREE.Vector3,
    playerVelocity: THREE.Vector3,
    allowCombatFire: boolean,
  ): boolean {
    if (actor.demoLockTimer > 0) {
      const hoverY = actor.targetPos.y + Math.sin(elapsedSec * 2.2 + actor.phase) * 0.4;
      this.moveActor(
        actor,
        actor.targetPos.x - actor.position.x,
        hoverY - actor.position.y,
        actor.targetPos.z - actor.position.z,
      );
      this.tmpVecD.set(playerPos.x, playerPos.y + 1.5, playerPos.z);
      this.setActorFacing(actor, this.tmpVecD, dt, 0);
      return false;
    }

    if (actor.stunTimer > 0) {
      actor.stunTimer = Math.max(0, actor.stunTimer - dt);
      actor.reaperTelegraphTimer = 0;
      if (actor.sightBeamMesh) actor.sightBeamMesh.visible = false;
      actor.velocity.multiplyScalar(Math.max(0, 1 - dt * 5));
      this.moveActor(
        actor,
        actor.velocity.x * dt,
        actor.velocity.y * dt,
        actor.velocity.z * dt,
      );
      const jitter = Math.sin(elapsedSec * 48 + actor.phase) * 0.16;
      actor.mesh.position.set(actor.position.x + jitter, actor.position.y, actor.position.z - jitter);
      return false;
    }

    const heatTier = computeGridHeatTier(this.gridHeat).tier;
    const alliedToPlayer = this.isFactionProtected(actor.factionId);
    const stillHostile =
      !alliedToPlayer &&
      (this.isFactionHostileToPlayer(actor.factionId) ||
        heatTier >= 2 ||
        actor.homeGateId === null);
    const playerDistFromHome = playerPos.distanceTo(actor.homePos);
    const playerDistFromSelf = actor.body.distanceTo(playerPos);
    const rival = this.findRivalSkirmishTarget(actor);

    if (
      actor.homeGateId !== null &&
      actor.state !== 'return' &&
      !rival &&
      (!stillHostile ||
        playerDistFromHome > ENFORCER_DISENGAGE_RADIUS ||
        playerDistFromSelf > ENFORCER_SELF_DISENGAGE_RADIUS)
    ) {
      actor.state = 'return';
      actor.reaperTelegraphTimer = 0;
      if (actor.sightBeamMesh) actor.sightBeamMesh.visible = false;
    }

    if (actor.state === 'return') {
      if (actor.sightBeamMesh) actor.sightBeamMesh.visible = false;
      const homeGate = actor.homeGateId ? this.relayGates.get(actor.homeGateId) : undefined;
      this.steerToward(actor, actor.homePos, 32, dt, elapsedSec);
      this.setActorFacing(actor, actor.homePos, dt, 0);
      if (!homeGate || !homeGate.live) {
        return actor.body.distanceTo(actor.homePos) < 8.5 || playerDistFromSelf > 165;
      }
      return actor.body.distanceTo(actor.homePos) < 7.5;
    }

    // Living Inter-Faction Border Skirmishes: engage nearby rival faction actors when player is out of aggro or further away
    const playerAggro =
      !alliedToPlayer &&
      (this.isFactionHostileToPlayer(actor.factionId) ||
        heatTier >= 1 ||
        (actor.homeGateId === null && playerDistFromSelf <= 95));
    if (
      rival &&
      (!playerAggro ||
        playerDistFromSelf > 95 ||
        actor.body.distanceTo(rival.position) < playerDistFromSelf * 0.85)
    ) {
      if (actor.sightBeamMesh) actor.sightBeamMesh.visible = false;
      actor.reaperTelegraphTimer = 0;
      const orbitAng = elapsedSec * 0.62 * actor.orbitSide + actor.phase;
      actor.targetPos.set(
        rival.position.x + Math.cos(orbitAng) * 30,
        Math.max(rival.position.y + 4, 10),
        rival.position.z + Math.sin(orbitAng) * 30,
      );
      this.steerToward(actor, actor.targetPos, actor.role === 'interceptor' ? 46 : 26, dt, elapsedSec);
      this.setActorFacing(actor, rival.position, dt, actor.role === 'aegis_bastion' ? 2.2 : 0);

      actor.fireCooldown -= dt;
      if (actor.fireCooldown <= 0 && actor.body.distanceTo(rival.position) <= SKIRMISH_DETECT_RADIUS + 8) {
        if (!this.hasCombatLineOfSight(actor.position, rival.position)) {
          actor.fireCooldown = 0.25;
        } else {
          actor.fireCooldown = this.rng.range(1.35, 2.1);
          const skirmishMat = this.builderBeamMats.get(actor.factionId) ?? this.hostileBoltMat;
          const fired = this.spawnCombatBolt({
            actor,
            origin: actor.position,
            targetPos: rival.position,
            speed: 84,
            damage: SKIRMISH_BOLT_DAMAGE,
            beamLength: 4.4,
            beamWidth: 0.34,
            hitRadius: rival.hitRadius + 1.2,
            maxAge: 2.2,
            targetActorId: rival.id,
            material: skirmishMat,
          });
          if (fired) {
            this.onSkirmishBolt?.({
              attackerId: actor.id,
              attackerFactionId: actor.factionId,
              targetId: rival.id,
              targetFactionId: rival.factionId,
              origin: actor.body.clonePosition(),
              targetPos: rival.body.clonePosition(),
            });
          }
        }
      }
      return false;
    }

    if (alliedToPlayer) {
      if (actor.sightBeamMesh) actor.sightBeamMesh.visible = false;
      actor.reaperTelegraphTimer = 0;
      const orbitAng = elapsedSec * 0.42 * actor.orbitSide + actor.phase;
      const anchor = actor.homePos;
      const groundY = this.sampleTerrainY(anchor.x, anchor.z, anchor.y);
      actor.targetPos.set(
        anchor.x + Math.cos(orbitAng) * 28,
        Math.max(groundY + 14, anchor.y + 8),
        anchor.z + Math.sin(orbitAng) * 28,
      );
      this.steerToward(actor, actor.targetPos, 24, dt, elapsedSec);
      this.setActorFacing(actor, actor.targetPos, dt, 0);
      return false;
    }

    // Razor crimson alert handshake ping back to home Relay Gate upon spotting player
    actor.enforcerAlertCooldown -= dt;
    if (actor.enforcerAlertCooldown <= 0 && playerDistFromSelf < 115) {
      actor.enforcerAlertCooldown = 6.5;
      if (actor.body.distanceTo(actor.homePos) > 2.5) {
        this.emitActorDataStream(actor.position, actor.homePos, 0xff2c58, 'enforcer_alert');
      }
    }

    if (actor.role === 'interceptor') {
      this.updateInterceptorBehavior(actor, dt, elapsedSec, playerPos, playerVelocity, playerDistFromSelf, allowCombatFire);
    } else if (actor.role === 'aegis_bastion') {
      this.updateAegisBastionBehavior(actor, dt, elapsedSec, playerPos, playerVelocity, playerDistFromSelf, allowCombatFire);
    } else if (actor.role === 'null_reaper') {
      this.updateNullReaperBehavior(actor, dt, elapsedSec, playerPos, playerDistFromSelf, allowCombatFire);
    } else {
      // Classic Enforcer upgraded with capped predictive lead-aim (<= 0.55s) and faction combat profile
      const prof = this.useFactionCombatProfiles ? actor.npcProfile : null;
      const moveSpeed = prof ? prof.speed : 28;
      const weaponRange = prof ? prof.range : 92;
      const boltSpeed = prof ? prof.projectileSpeed : HOSTILE_BOLT_SPEED;
      const boltDamage = prof ? Math.round(prof.damage) : HOSTILE_BOLT_DAMAGE;

      const orbitAng = elapsedSec * 0.48 * actor.orbitSide + actor.phase;
      const swoopRadius = 32 + Math.sin(elapsedSec * 0.9 + actor.phase) * 5;
      actor.targetPos.set(
        playerPos.x + Math.cos(orbitAng) * swoopRadius,
        Math.max(playerPos.y + 9.2 + Math.sin(elapsedSec * 1.1 + actor.phase) * 2.2, 10.5),
        playerPos.z + Math.sin(orbitAng) * swoopRadius,
      );
      this.steerToward(actor, actor.targetPos, moveSpeed, dt, elapsedSec);
      this.tmpVecD.set(playerPos.x, playerPos.y + 1.2, playerPos.z);
      this.setActorFacing(actor, this.tmpVecD, dt, 0);

      if (allowCombatFire) {
        actor.fireCooldown -= dt;
        if (actor.fireCooldown <= 0 && playerDistFromSelf < weaponRange) {
          this.tmpVecA.set(playerPos.x, playerPos.y + 1.1, playerPos.z);
          if (!this.hasCombatLineOfSight(actor.position, this.tmpVecA)) {
            actor.fireCooldown = 0.25;
          } else {
            const baseCooldown = prof
              ? prof.fireCooldownSec * this.rng.range(0.88, 1.16)
              : this.rng.range(1.65, 2.45);
            actor.fireCooldown = this.scaleHostileFireCooldown(baseCooldown);
            computePredictiveLeadTarget(
              actor.position,
              this.tmpVecA,
              playerVelocity,
              boltSpeed,
              this.scaleHostilePredictiveLead(0.55),
              this.tmpVecD,
            );
            this.spawnCombatBolt({
              actor,
              origin: actor.position,
              targetPos: this.tmpVecD,
              speed: boltSpeed,
              damage: this.scaleHostileDamage(boltDamage),
              beamLength: 4.2,
              beamWidth: 0.36,
              hitRadius: 2.65,
            });
          }
        }
      }
    }
    return false;
  }

  private updateInterceptorBehavior(
    actor: ActorEntity,
    dt: number,
    elapsedSec: number,
    playerPos: THREE.Vector3,
    playerVelocity: THREE.Vector3,
    playerDist: number,
    allowCombatFire: boolean,
  ): void {
    const prof = this.useFactionCombatProfiles ? actor.npcProfile : null;
    const moveSpeed = prof ? prof.speed : INTERCEPTOR_SPEED;
    const weaponRange = prof ? prof.range : 105;
    const needleSpeed = prof ? prof.projectileSpeed : INTERCEPTOR_NEEDLE_SPEED;
    const baseNeedleDamage = prof ? Math.round(prof.damage) : INTERCEPTOR_NEEDLE_DAMAGE;

    const flankAng = elapsedSec * 1.15 * actor.orbitSide + actor.phase;
    const passRadius = 26 + Math.sin(elapsedSec * 1.8 + actor.phase) * 9;
    const goalX = playerPos.x + Math.cos(flankAng) * passRadius;
    const goalZ = playerPos.z + Math.sin(flankAng) * passRadius;
    const terrainY = this.sampleTerrainY(goalX, goalZ, playerPos.y - 6);
    const targetY = Math.max(terrainY + 6, playerPos.y) + Math.sin(elapsedSec * 2.1 + actor.phase) * 2.2;
    actor.targetPos.set(goalX, targetY, goalZ);

    this.steerToward(actor, actor.targetPos, moveSpeed, dt, elapsedSec);
    this.tmpVecD.set(playerPos.x, playerPos.y + 1.0, playerPos.z);
    this.setActorFacing(actor, this.tmpVecD, dt, 0);

    if (!allowCombatFire) return;
    actor.fireCooldown -= dt;
    if (actor.fireCooldown <= 0 && playerDist < weaponRange) {
      this.tmpVecA.set(playerPos.x, playerPos.y + 1.0, playerPos.z);
      if (!this.hasCombatLineOfSight(actor.position, this.tmpVecA)) {
        actor.fireCooldown = 0.25;
        return;
      }
      const baseCooldown = prof
        ? prof.fireCooldownSec * this.rng.range(0.9, 1.18)
        : this.rng.range(1.15, 1.65);
      actor.fireCooldown = this.scaleHostileFireCooldown(baseCooldown);
      const aimTarget = computePredictiveLeadTarget(
        actor.position,
        this.tmpVecA,
        playerVelocity,
        needleSpeed,
        this.scaleHostilePredictiveLead(0.35),
        new THREE.Vector3(),
      );
      const sideX = -actor.facingDir.z;
      const sideZ = actor.facingDir.x;
      const sideLen = Math.hypot(sideX, sideZ) || 1;
      const needleDamage = this.scaleHostileDamage(baseNeedleDamage);
      for (const wing of [-1.35, 1.35] as const) {
        const origin = new THREE.Vector3(
          actor.position.x + (sideX / sideLen) * wing,
          actor.position.y - 0.1,
          actor.position.z + (sideZ / sideLen) * wing,
        );
        if (!this.hasCombatLineOfSight(actor.position, origin)) {
          origin.copy(actor.position);
        }
        this.spawnCombatBolt({
          actor,
          origin,
          targetPos: aimTarget,
          speed: needleSpeed,
          damage: needleDamage,
          beamLength: 3.2,
          beamWidth: 0.24,
          hitRadius: 2.3,
          maxAge: 2.1,
        });
      }
    }
  }

  private updateAegisBastionBehavior(
    actor: ActorEntity,
    dt: number,
    elapsedSec: number,
    playerPos: THREE.Vector3,
    playerVelocity: THREE.Vector3,
    playerDist: number,
    allowCombatFire: boolean,
  ): void {
    const prof = this.useFactionCombatProfiles ? actor.npcProfile : null;
    const moveSpeed = prof ? prof.speed : 17;
    const weaponRange = prof ? prof.range : 105;
    const orbSpeed = prof ? prof.projectileSpeed : BASTION_ORB_SPEED;
    const baseOrbDamage = prof ? Math.round(prof.damage) : BASTION_ORB_DAMAGE;

    const orbitAng = elapsedSec * 0.22 * actor.orbitSide + actor.phase;
    const standOff = 42 + Math.sin(elapsedSec * 0.5 + actor.phase) * 5;
    const goalX = playerPos.x + Math.cos(orbitAng) * standOff;
    const goalZ = playerPos.z + Math.sin(orbitAng) * standOff;
    const terrainY = this.sampleTerrainY(goalX, goalZ, playerPos.y);
    actor.targetPos.set(goalX, Math.max(terrainY + 6.5, playerPos.y + 4.5), goalZ);

    this.steerToward(actor, actor.targetPos, moveSpeed, dt, elapsedSec);
    // Turn-rate-limited facing slew so flanking maneuvers can bypass the +/-55 deg frontal shield
    this.tmpVecD.set(playerPos.x, playerPos.y + 1.2, playerPos.z);
    this.setActorFacing(actor, this.tmpVecD, dt, 1.85);

    if (!allowCombatFire) return;
    actor.fireCooldown -= dt;
    if (actor.fireCooldown <= 0 && playerDist < weaponRange) {
      this.tmpVecA.set(playerPos.x, playerPos.y + 1.0, playerPos.z);
      if (!this.hasCombatLineOfSight(actor.position, this.tmpVecA)) {
        actor.fireCooldown = 0.25;
        return;
      }
      const baseCooldown = prof
        ? prof.fireCooldownSec * this.rng.range(0.9, 1.18)
        : this.rng.range(2.2, 3.0);
      actor.fireCooldown = this.scaleHostileFireCooldown(baseCooldown);
      computePredictiveLeadTarget(
        actor.position,
        this.tmpVecA,
        playerVelocity,
        orbSpeed,
        this.scaleHostilePredictiveLead(0.25),
        this.tmpVecD,
      );
      this.spawnCombatBolt({
        actor,
        origin: actor.position,
        targetPos: this.tmpVecD,
        speed: orbSpeed,
        damage: this.scaleHostileDamage(baseOrbDamage),
        beamLength: 2.8,
        beamWidth: 0.78,
        hitRadius: 3.3,
        maxAge: 3.2,
      });
    }
  }

  private updateNullReaperBehavior(
    actor: ActorEntity,
    dt: number,
    elapsedSec: number,
    playerPos: THREE.Vector3,
    playerDist: number,
    allowCombatFire: boolean,
  ): void {
    const prof = this.useFactionCombatProfiles ? actor.npcProfile : null;
    const moveSpeed = prof ? prof.speed : 44;
    const weaponRange = prof ? prof.range : 105;
    const lanceSpeed = prof ? prof.projectileSpeed : REAPER_LANCE_SPEED;
    const baseLanceDamage = prof ? Math.round(prof.damage) : REAPER_LANCE_DAMAGE;
    const telegraphSec = prof && prof.telegraphSec > 0 ? prof.telegraphSec : REAPER_TELEGRAPH_SEC;

    const dashAng = elapsedSec * 0.55 * actor.orbitSide + actor.phase;
    const desiredRange = 52 + Math.sin(elapsedSec * 1.1 + actor.phase) * 14; // 38..66m medium range
    const goalX = playerPos.x + Math.cos(dashAng) * desiredRange;
    const goalZ = playerPos.z + Math.sin(dashAng) * desiredRange;
    const terrainY = this.sampleTerrainY(goalX, goalZ, playerPos.y);
    actor.targetPos.set(goalX, Math.max(terrainY + 8, playerPos.y + 6), goalZ);

    if (actor.reaperTelegraphTimer > 0) {
      // Steady hover during laser sightline lock-on; freeze aim during final 0.35s for dodgeability
      this.steerToward(actor, actor.targetPos, 11, dt, elapsedSec);
      actor.reaperTelegraphTimer -= dt;
      if (actor.reaperTelegraphTimer > REAPER_LOCK_FREEZE_SEC) {
        actor.reaperAimPos.set(playerPos.x, playerPos.y + 1.0, playerPos.z);
      }
      this.setActorFacing(actor, actor.reaperAimPos, dt, 0);

      const coreStart = this.tmpVecA.set(actor.position.x, actor.position.y + 1.35, actor.position.z);
      // Cancel telegraph immediately if target ducks into a tunnel or behind a wall/roof/ridge
      if (!this.hasCombatLineOfSight(coreStart, actor.reaperAimPos)) {
        actor.reaperTelegraphTimer = 0;
        if (actor.sightBeamMesh) actor.sightBeamMesh.visible = false;
        actor.fireCooldown = 0.35;
        return;
      }

      if (actor.reaperTelegraphTimer <= 0) {
        actor.reaperTelegraphTimer = 0;
        if (actor.sightBeamMesh) actor.sightBeamMesh.visible = false;
        if (allowCombatFire) {
          this.spawnCombatBolt({
            actor,
            origin: coreStart.clone(),
            targetPos: actor.reaperAimPos,
            speed: lanceSpeed,
            damage: this.scaleHostileDamage(baseLanceDamage),
            beamLength: 9.0,
            beamWidth: 0.48,
            hitRadius: 2.75,
            maxAge: 1.8,
          });
        }
        const baseCooldown = prof
          ? prof.fireCooldownSec * this.rng.range(0.9, 1.16)
          : this.rng.range(2.4, 3.1);
        actor.fireCooldown = this.scaleHostileFireCooldown(baseCooldown);
      } else if (actor.sightBeamMesh) {
        const frozen = actor.reaperTelegraphTimer <= REAPER_LOCK_FREEZE_SEC;
        const pulse = frozen ? 0.44 + Math.sin(elapsedSec * 42) * 0.1 : 0.24 + Math.sin(elapsedSec * 18) * 0.05;
        this.orientBeam(actor.sightBeamMesh, coreStart, actor.reaperAimPos, pulse);
      }
      return;
    }

    if (actor.sightBeamMesh) actor.sightBeamMesh.visible = false;
    this.steerToward(actor, actor.targetPos, moveSpeed, dt, elapsedSec);
    this.tmpVecD.set(playerPos.x, playerPos.y + 1.2, playerPos.z);
    this.setActorFacing(actor, this.tmpVecD, dt, 0);

    if (!allowCombatFire) return;
    actor.fireCooldown -= dt;
    if (actor.fireCooldown <= 0 && playerDist <= weaponRange) {
      const coreStart = this.tmpVecA.set(actor.position.x, actor.position.y + 1.35, actor.position.z);
      const aimPos = this.tmpVecB.set(playerPos.x, playerPos.y + 1.0, playerPos.z);
      if (!this.hasCombatLineOfSight(coreStart, aimPos)) {
        actor.fireCooldown = 0.25;
        return;
      }
      actor.reaperTelegraphTimer = telegraphSec;
      actor.reaperAimPos.copy(aimPos);
      if (actor.sightBeamMesh) {
        this.orientBeam(actor.sightBeamMesh, coreStart, actor.reaperAimPos, 0.26);
      }
    }
  }

  /** Returns live targetable actors AND live Faction Relay Gates for the onboard TargetingSystem. */
  getTargetableActors(): TargetableEntity[] {
    const out: TargetableEntity[] = [];
    for (const actor of this.actors) {
      if (actor.role === 'peacekeeper') continue;
      if (this.isFactionProtected(actor.factionId)) continue;
      const def = FACTION_DEFINITIONS[actor.factionId];
      const targetKind: TargetableEntity['kind'] = isHostileActorRole(actor.role)
        ? 'enforcer'
        : actor.role;
      const hostile =
        targetKind === 'enforcer' || this.isFactionHostileToPlayer(actor.factionId);
      const roleLabel = formatActorRoleLabel(actor.role);
      const accentColor =
        actor.role === 'null_reaper'
          ? '#ff1f96'
          : actor.role === 'aegis_bastion'
            ? '#ff861a'
            : actor.role === 'interceptor'
              ? '#ffbe2e'
              : actor.role === 'enforcer'
                ? '#ff3a5c'
                : def.cssColor;
      out.push({
        id: actor.id,
        label: `${def.shortCode} ${roleLabel}`,
        kind: targetKind,
        accentColor,
        position: actor.body.clonePosition(),
        velocity: actor.velocity.clone(),
        hp: actor.hp,
        maxHp: actor.maxHp,
        hostile,
        hitRadius: actor.hitRadius,
      });
    }

    for (const gate of this.relayGates.values()) {
      if (!gate.live) continue;
      if (this.isFactionProtected(gate.factionId)) continue;
      const def = FACTION_DEFINITIONS[gate.factionId];
      const hostile = this.isFactionHostileToPlayer(gate.factionId);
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
      const hostile = this.isFactionHostileToPlayer(vault.factionId);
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
      const alliedToPlayer = this.isFactionProtected(actor.factionId);
      const hostile =
        actor.role === 'peacekeeper'
          ? this.nexusViolationTimer > 0
          : !alliedToPlayer &&
            (isHostileActorRole(actor.role) || this.isFactionHostileToPlayer(actor.factionId));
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
    actor.playerAssistedTask = true;
    actor.blueprintStreamTimer = Math.min(actor.blueprintStreamTimer, 0.05);
    return true;
  }

  private toSyncSnapshot(actor: ActorEntity): SyncableActorSnapshot {
    return {
      id: actor.id,
      role: actor.role,
      factionId: actor.factionId,
      position: actor.body.clonePosition(),
      state: actor.state,
      builderTaskKind: actor.builderTaskKind,
      grandPlanMegaId: actor.grandPlanMegaId,
      buildProgress: actor.buildProgress,
      overchargeRemaining: actor.overchargeRemaining,
      overchargeMultiplier: actor.overchargeMultiplier,
      hp: actor.hp,
      maxHp: actor.maxHp,
      shield: actor.shield,
      maxShield: actor.maxShield,
      stunRemaining: actor.stunTimer,
      reaperTelegraphRemaining: actor.reaperTelegraphTimer,
      reaperAimFrozen:
        actor.reaperTelegraphTimer > 0 && actor.reaperTelegraphTimer <= REAPER_LOCK_FREEZE_SEC,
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

  /** Returns read-only snapshots of active hostile & skirmish bolts (for telemetry & unit tests). */
  getActiveHostileBolts(): Array<{
    position: THREE.Vector3;
    velocity: THREE.Vector3;
    damage: number;
    factionId: FactionId;
    sourceActorId: string | null;
    targetActorId: string | null;
  }> {
    const out: Array<{
      position: THREE.Vector3;
      velocity: THREE.Vector3;
      damage: number;
      factionId: FactionId;
      sourceActorId: string | null;
      targetActorId: string | null;
    }> = [];
    for (const b of this.hostileBolts) {
      if (!b.active) continue;
      out.push({
        position: b.body.clonePosition(),
        velocity: b.velocity.clone(),
        damage: b.damage,
        factionId: b.factionId,
        sourceActorId: b.sourceActorId,
        targetActorId: b.targetActorId,
      });
    }
    return out;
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

  private applySkirmishDamage(targetIdx: number, damage: number, hitPoint: THREE.Vector3, hitDir: THREE.Vector3): void {
    const target = this.actors[targetIdx];
    if (!target) return;
    target.hp = Math.max(0, target.hp - damage);
    const def = FACTION_DEFINITIONS[target.factionId];
    this.destructionSystem.spawnActorShatterBurst(hitPoint, hitDir, def.baseColor, def.glowColor);
    if (target.hp <= 0) {
      const pos = target.body.clonePosition();
      const role = target.role;
      const factionId = target.factionId;
      const actorId = target.id;
      this.removeActorAt(targetIdx);
      this.onActorDestroyed?.({
        actorId,
        role,
        factionId,
        position: pos,
        source: 'skirmish',
        byPlayer: false,
      });
    }
  }

  /** Unified all-solid LOS check (walls, ceilings, roofs, buildings, destructibles & terrain). */
  private hasCombatLineOfSight(from: ReadonlyVec3, to: ReadonlyVec3): boolean {
    if (typeof this.sectorManager.hasLineOfSight === 'function') {
      return this.sectorManager.hasLineOfSight(
        this.tmpLosFrom.set(from.x, from.y, from.z),
        this.tmpLosTo.set(to.x, to.y, to.z),
        0.65,
      );
    }
    return true;
  }

  private stepBoltBody(bolt: HostileBolt, dt: number): StepProjectileResult {
    this.tmpMoveDelta.copy(bolt.velocity).multiplyScalar(dt);
    return bolt.body.step(
      this.sectorManager,
      this.tmpMoveDelta,
      { floorMargin: 0.12, checkDestructibles: false, referenceY: bolt.position.y },
      this.tmpProjectileResult,
    );
  }

  private updateHostileBolts(
    dt: number,
    playerPos: THREE.Vector3,
    allowPlayerDamage: boolean,
    interceptHostileProjectile?: (prevPos: THREE.Vector3, nextPos: THREE.Vector3) => boolean,
  ): void {
    this.tmpVecA.set(playerPos.x, playerPos.y + 1.0, playerPos.z);
    for (const bolt of this.hostileBolts) {
      if (!bolt.active) continue;
      bolt.age += dt;
      if (bolt.age >= bolt.maxAge) {
        bolt.active = false;
        bolt.mesh.visible = false;
        continue;
      }

      const stepRes = this.stepBoltBody(bolt, dt);
      const prevPos = bolt.body.asReadonlyPrevVector3();
      const curPos = bolt.body.asReadonlyVector3();
      if (bolt.targetActorId === null && interceptHostileProjectile?.(prevPos, curPos)) {
        bolt.active = false;
        bolt.mesh.visible = false;
        continue;
      }
      this.tmpBoltDir.subVectors(curPos, prevPos);
      const stepLen = this.tmpBoltDir.length();
      if (stepLen > 1e-4) {
        this.tmpBoltDir.divideScalar(stepLen);
      } else {
        this.tmpBoltDir.set(0, 0, -1);
      }
      const worldHitDist = stepRes.hitWorld ? stepRes.hitDist : Infinity;

      // Inter-faction skirmish bolt hits rival actors without penalizing player standing
      if (bolt.targetActorId !== null) {
        let hitIdx = -1;
        for (let i = 0; i < this.actors.length; i++) {
          const candidate = this.actors[i]!;
          if (
            candidate.id === bolt.sourceActorId ||
            candidate.role === 'peacekeeper' ||
            !this.diplomacy.areFactionsHostile(bolt.factionId, candidate.factionId)
          ) {
            continue;
          }
          if (
            testProjectileSegmentTarget(
              this.sectorManager,
              prevPos,
              this.tmpBoltDir,
              stepLen,
              candidate.position,
              candidate.hitRadius + 1.2,
              worldHitDist,
              this.tmpBoltHitPoint,
            )
          ) {
            hitIdx = i;
            break;
          }
        }
        if (hitIdx >= 0) {
          bolt.active = false;
          bolt.mesh.visible = false;
          const dir = bolt.velocity.lengthSq() > 1e-6 ? bolt.velocity.clone().normalize() : new THREE.Vector3(0, 0, -1);
          this.applySkirmishDamage(hitIdx, bolt.damage, this.tmpBoltHitPoint.clone(), dir);
          continue;
        }
      } else if (
        allowPlayerDamage &&
        testProjectileSegmentTarget(
          this.sectorManager,
          prevPos,
          this.tmpBoltDir,
          stepLen,
          this.tmpVecA,
          bolt.hitRadius,
          worldHitDist,
          this.tmpBoltHitPoint,
        )
      ) {
        bolt.active = false;
        bolt.mesh.visible = false;
        this.onPlayerHit?.(
          bolt.damage,
          bolt.factionId,
          this.tmpBoltHitPoint.clone(),
          bolt.velocity.lengthSq() > 1e-6 ? bolt.velocity.clone().normalize() : undefined,
        );
        continue;
      }

      // Terminate bolt cleanly upon impacting any wall, tunnel ceiling, roof, building, or terrain
      if (worldHitDist <= stepLen) {
        bolt.active = false;
        bolt.mesh.visible = false;
        continue;
      }

      this.tmpVecB.copy(bolt.velocity).normalize();
      this.tmpVecC.copy(curPos).addScaledVector(this.tmpVecB, bolt.beamLength);
      this.orientBeam(bolt.mesh, curPos, this.tmpVecC, bolt.beamWidth);
    }
  }

  /** Raises random utility patrol waypoints cleanly above mountain overburden ridges. */
  private sanitizePatrolTarget(targetPos: THREE.Vector3): void {
    const groundY = this.sampleTerrainY(targetPos.x, targetPos.z, targetPos.y - 16);
    targetPos.y = Math.max(targetPos.y, groundY + 16);
    if (typeof this.sectorManager.getTunnelsInActiveSectors === 'function') {
      const tunnels = this.sectorManager.getTunnelsInActiveSectors();
      if (tunnels.length > 0 && isPointInMountainTunnel(targetPos.x, targetPos.z, tunnels, this.sectorManager.seed, 8)) {
        let ridgeTop = targetPos.y;
        for (let i = 0; i < tunnels.length; i++) {
          const t = tunnels[i]!;
          ridgeTop = Math.max(ridgeTop, t.floorY + t.ridgeHeight + 24);
        }
        targetPos.y = ridgeTop;
      }
    }
  }

  /**
   * Single internal actor-motion gateway: routes EVERY actor translation across ALL 7 roles
   * (`harvester`, `builder`, `peacekeeper`, `enforcer`, `interceptor`, `aegis_bastion`, `null_reaper`)
   * through `SectorManager.moveEntity(...)`, ignoring ONLY the actor's own home Relay Gate while
   * clearing or docking within 12m (never tunnel walls, ceilings, mountains, or other buildings).
   */
  private moveActor(
    actor: ActorEntity,
    dx: number,
    dy: number,
    dz: number,
    goal?: THREE.Vector3,
  ): MoveEntityResult {
    const ignoreGateId =
      actor.homeGateId !== null && actor.body.distanceTo(actor.homePos) < 12
        ? actor.homeGateId
        : undefined;
    const radius = Math.max(1.5, actor.hitRadius * 0.62);
    const headClearance = Math.max(1.0, actor.hitRadius * 0.36);

    const res = actor.body.move(
      this.sectorManager,
      this.tmpMoveDelta.set(dx, dy, dz),
      {
        radius,
        headClearance,
        minGroundClearance: 1.4,
        maxCeilingDrop: true,
        ignoreSourceId: ignoreGateId,
        velocity: actor.velocity,
      },
      this.tmpMoveResult,
    );
    actor.mesh.position.set(actor.position.x, actor.position.y, actor.position.z);

    if (res.blocked && goal) {
      const nx = res.hitNormalX;
      const ny = res.hitNormalY;
      const nz = res.hitNormalZ;
      const gdx = goal.x - actor.position.x;
      const gdy = goal.y - actor.position.y;
      const gdz = goal.z - actor.position.z;

      if (ny <= -0.45) {
        // Ceiling contact: glide horizontally along the bore toward goal with slight downward clearance
        const hLen = Math.hypot(gdx, gdz);
        if (hLen > 1e-3) {
          actor.avoidDir.set(gdx / hLen, -0.25, gdz / hLen).normalize();
        } else {
          actor.avoidDir.set(nx, -0.5, nz).normalize();
        }
      } else if (ny >= 0.65) {
        // Mountain slope or roof from above: climb cleanly up & over the ridge crest
        actor.avoidDir.set(nx * 0.45, Math.max(0.6, ny), nz * 0.45).normalize();
      } else {
        // Steep wall or tunnel liner: skirt smoothly along wall tangent toward goal (+ gentle climb if open sky)
        const hLen = Math.hypot(nx, nz) || 1;
        const hnx = nx / hLen;
        const hnz = nz / hLen;
        const tanAx = -hnz;
        const tanAz = hnx;
        const dotGoal = tanAx * gdx + tanAz * gdz;
        const side = Math.abs(dotGoal) > 0.5 ? (dotGoal >= 0 ? 1 : -1) : actor.orbitSide;
        const climbBias = !res.hitCeiling && gdy > -4 ? 0.35 : 0;
        actor.avoidDir.set(tanAx * side + hnx * 0.2, climbBias, tanAz * side + hnz * 0.2).normalize();
      }
      actor.avoidTimer = Math.max(actor.avoidTimer, 0.65);
    }

    return res;
  }

  private steerToward(
    actor: ActorEntity,
    goal: THREE.Vector3,
    maxSpeed: number,
    dt: number,
    elapsedSec: number,
  ): void {
    if (actor.avoidTimer > 0) {
      actor.avoidTimer = Math.max(0, actor.avoidTimer - dt);
    }

    this.tmpVecC.subVectors(goal, actor.position);
    const dist = this.tmpVecC.length();
    if (dist > 0.2) {
      const effectiveMaxSpeed = actor.paintTimer > 0 ? maxSpeed * actor.paintSpeedMult : maxSpeed;
      const desiredSpeed = Math.min(effectiveMaxSpeed, dist * 1.4);
      this.tmpVecC.divideScalar(dist);
      if (actor.avoidTimer > 0 && actor.avoidDir.lengthSq() > 0.25) {
        const blend = Math.min(0.75, actor.avoidTimer);
        this.tmpVecC.lerp(actor.avoidDir, blend).normalize();
      }
      this.tmpVecC.multiplyScalar(desiredSpeed);
      actor.velocity.lerp(this.tmpVecC, Math.min(1, dt * 3.4));
    } else {
      actor.velocity.multiplyScalar(Math.max(0, 1 - dt * 4));
    }

    const bobDy = Math.sin(elapsedSec * 1.9 + actor.phase) * 0.015;
    this.moveActor(
      actor,
      actor.velocity.x * dt,
      actor.velocity.y * dt + bobDy,
      actor.velocity.z * dt,
      goal,
    );
  }

  /**
   * Distant Sector Abstract Reuse Tick:
   * Inspects unloaded sectors in SectorDeltaLog for cleared parcels and records
   * native-faction BuiltStructureRecords so returning players find rebuilt plazas
   * honoring each sector's owning faction.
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
      const ownerFaction = biomeToOwnerFaction(nativeBiome);
      const def = FACTION_DEFINITIONS[ownerFaction];
      const bpSpec = getFactionBlueprintSpec(def.blueprintId);

      const record: BuiltStructureRecord = {
        id: `distant_built_${entry.sx}_${entry.sz}_${this.nextBuiltSeq++}`,
        parcelId,
        kind: bpSpec.kind,
        factionId: ownerFaction,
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
   * Subtly advances unloaded staged megastructures in `SectorDeltaLog` using the sector's
   * native faction so returning to earlier sectors reveals newly completed vaulted roofs and wings.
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
      const ownerFaction = biomeToOwnerFaction(info.biomeId);
      this.sectorManager.deltaLog.setGrandPlanStage(megaId, nextStage, ownerFaction);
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
      this.tmpSphere.set(actor.body.asReadonlyVector3(), actor.hitRadius);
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
          normal: hit.clone().sub(actor.body.asReadonlyVector3()).normalize(),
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
    hitRadius: number;
  }> {
    if (!Number.isFinite(radius) || radius <= 0) return [];
    const out: Array<{
      actorId: string;
      role: ActorRole;
      factionId: FactionId;
      position: THREE.Vector3;
      distance: number;
      hitRadius: number;
    }> = [];

    for (const actor of this.actors) {
      const centerDist = actor.body.distanceTo(center);
      const effectiveDist = Math.max(0, centerDist - actor.hitRadius);
      if (effectiveDist <= radius) {
        out.push({
          actorId: actor.id,
          role: actor.role,
          factionId: actor.factionId,
          position: actor.body.clonePosition(),
          distance: effectiveDist,
          hitRadius: actor.hitRadius,
        });
      }
    }
    out.sort((a, b) => a.distance - b.distance);
    return out;
  }

  private isWithinAegisShieldCone(
    actor: ActorEntity,
    hitFromPos?: THREE.Vector3,
    hitDir?: THREE.Vector3,
  ): boolean {
    let toX = 0;
    let toY = 0;
    let toZ = 0;
    if (hitFromPos) {
      toX = hitFromPos.x - actor.position.x;
      toY = hitFromPos.y - actor.position.y;
      toZ = hitFromPos.z - actor.position.z;
    } else if (hitDir && hitDir.lengthSq() > 1e-6) {
      toX = -hitDir.x;
      toY = -hitDir.y;
      toZ = -hitDir.z;
    } else {
      return false;
    }

    const horizToLen = Math.hypot(toX, toZ);
    const horizFaceLen = Math.hypot(actor.facingDir.x, actor.facingDir.z);
    if (horizToLen > 0.25 && horizFaceLen > 1e-4) {
      const dotXZ = (toX * actor.facingDir.x + toZ * actor.facingDir.z) / (horizToLen * horizFaceLen);
      return dotXZ >= AEGIS_SHIELD_COS_THRESHOLD;
    }
    const len3 = Math.hypot(toX, toY, toZ);
    if (len3 < 1e-6) return false;
    const dot3 = (toX * actor.facingDir.x + toY * actor.facingDir.y + toZ * actor.facingDir.z) / len3;
    return dot3 >= AEGIS_SHIELD_COS_THRESHOLD;
  }

  /**
   * Applies player weapon damage to an autonomous actor with full Aegis Bastion frontal
   * directional shield (`±55°`, 75% deflection unless flanked or `shieldPiercing: true`).
   * Backwards-compatible with both `(actorId, amount, hitPoint, hitDir, options?)` and
   * `(actorId, amount, options?)`.
   */
  damageActor(
    actorId: string,
    damage: number,
    hitPointOrOptions?: THREE.Vector3 | DamageActorOptions,
    hitDir?: THREE.Vector3,
    options?: DamageActorOptions,
  ): ActorDamageResult {
    const idx = this.actors.findIndex((a) => a.id === actorId);
    if (idx < 0 || damage <= 0) {
      return { handled: false, destroyed: false, remainingHp: 0 };
    }

    const actor = this.actors[idx]!;
    const isVec = hitPointOrOptions instanceof THREE.Vector3;
    const opts: DamageActorOptions | undefined = isVec ? options : hitPointOrOptions;
    const source: DamageSource = opts?.source ?? 'player';
    const byPlayer = source === 'player';
    if (actor.role === 'peacekeeper') {
      if (this.competitiveArenaEnabled) {
        if (source === 'player' || source === 'ai') {
          this.onWardenProvoked?.(opts?.attackerPilotId ?? null, source);
        }
      } else if (byPlayer) {
        this.notifyPlayerWeaponFiredInNexus(actor.position);
      }
      // Neutral Peacekeepers & Competitive Wardens are strictly neutral to ALL 4 factions
      // (never rejected as Harmonic Pact friendly fire — fall through to clean hit registration).
    } else if (byPlayer && this.isFactionProtected(actor.factionId)) {
      return {
        handled: false,
        friendlyFireBlocked: true,
        destroyed: false,
        remainingHp: actor.hp,
        appliedDamage: 0,
        factionId: actor.factionId,
        role: actor.role,
      };
    }
    const resolvedHitPoint = isVec ? hitPointOrOptions : (opts?.hitPoint ?? actor.body.asReadonlyVector3());
    const resolvedHitDir = hitDir ?? opts?.hitDir ?? this.tmpVecC.set(0, 0, -1);

    let shieldDeflected = false;
    let appliedDamage = actor.paintTimer > 0 ? Math.round(damage * actor.paintDamageMult) : damage;
    if (
      actor.role === 'aegis_bastion' &&
      !opts?.shieldPiercing &&
      this.isWithinAegisShieldCone(actor, opts?.hitFromPos, hitDir ?? opts?.hitDir)
    ) {
      shieldDeflected = true;
      const frontalReduction =
        this.useFactionCombatProfiles &&
        actor.npcProfile &&
        actor.npcProfile.frontalShieldReduction > 0
          ? actor.npcProfile.frontalShieldReduction
          : 0.75;
      appliedDamage = Math.max(4, Math.round(damage * (1 - frontalReduction)));
    } else if (
      this.useFactionCombatProfiles &&
      actor.npcProfile &&
      !opts?.shieldPiercing &&
      actor.npcProfile.damageMultiplier < 1
    ) {
      appliedDamage = Math.max(1, Math.round(appliedDamage * actor.npcProfile.damageMultiplier));
    }

    let hullDamage = appliedDamage;
    if (actor.maxShield > 0) {
      actor.shieldHitDelay = actor.shieldRegenDelaySec;
      if (!opts?.shieldPiercing && actor.shield > 0) {
        const absorbed = Math.min(actor.shield, hullDamage);
        actor.shield = Math.max(0, actor.shield - absorbed);
        hullDamage -= absorbed;
      }
    }
    if (hullDamage > 0) {
      actor.hp = Math.max(0, actor.hp - hullDamage);
    }
    const def = FACTION_DEFINITIONS[actor.factionId];
    const isPeacekeeper = actor.role === 'peacekeeper';
    const burstBase = isPeacekeeper ? PALETTE_BASE.slate : def.baseColor;
    const burstGlow = isPeacekeeper
      ? PALETTE_GLOW.iceWhite
      : shieldDeflected
        ? PALETTE_GLOW.cyan
        : def.glowColor;

    if (actor.hp > 0) {
      this.destructionSystem.spawnActorShatterBurst(
        resolvedHitPoint,
        resolvedHitDir,
        burstBase,
        burstGlow,
      );
      return isPeacekeeper
        ? {
            handled: true,
            friendlyFireBlocked: false,
            destroyed: false,
            remainingHp: actor.hp,
            appliedDamage,
            shieldDeflected,
            factionId: actor.factionId,
            role: actor.role,
          }
        : {
            handled: true,
            destroyed: false,
            remainingHp: actor.hp,
            appliedDamage,
            shieldDeflected,
            factionId: actor.factionId,
            role: actor.role,
          };
    }

    // Actor shattered!
    const pos = actor.body.clonePosition();
    const role = actor.role;
    const factionId = actor.factionId;

    this.destructionSystem.spawnActorShatterBurst(pos, resolvedHitDir, burstBase, burstGlow);
    if (byPlayer) {
      if (role === 'aegis_bastion' || role === 'null_reaper') {
        this.quantaSystem.spawnShards(pos, 3, 3.0, this.sectorManager, 2);
      } else if (role === 'enforcer' || role === 'interceptor') {
        this.quantaSystem.spawnShards(pos, 2, 2.8, this.sectorManager, 2);
      } else if (role !== 'peacekeeper') {
        this.quantaSystem.spawnShards(pos, 3, 2.8, this.sectorManager, 1);
      }
      if (role !== 'peacekeeper') {
        this.factionSystem.recordActorDestroyed(factionId);
      }
    }
    this.removeActorAt(idx);

    this.onActorDestroyed?.({ actorId, role, factionId, position: pos, source, byPlayer });
    return isPeacekeeper
      ? {
          handled: true,
          friendlyFireBlocked: false,
          destroyed: true,
          remainingHp: 0,
          appliedDamage,
          shieldDeflected,
          factionId,
          role,
        }
      : {
          handled: true,
          destroyed: true,
          remainingHp: 0,
          appliedDamage,
          shieldDeflected,
          factionId,
          role,
        };
  }

  /**
   * Stuns a live actor for `durationSec` (interrupting active Null-Reaper lock-ons and halting
   * pursuit/fire) and optionally deals shield-piercing trap damage (e.g. Light-Ribbon Trap).
   */
  stunActor(
    actorId: string,
    durationSec: number,
    damage = 0,
    source: DamageSource = 'player',
  ): ActorStunResult {
    const actor = this.actors.find((a) => a.id === actorId);
    if (!actor) {
      return { handled: false, stunned: false, destroyed: false, remainingHp: 0, stunRemaining: 0 };
    }
    const isPeacekeeper = actor.role === 'peacekeeper';
    if (isPeacekeeper) {
      if (this.competitiveArenaEnabled) {
        if (source === 'player' || source === 'ai') {
          this.onWardenProvoked?.(null, source);
        }
      } else if (source === 'player') {
        this.notifyPlayerWeaponFiredInNexus(actor.position);
      }
    } else if (source === 'player' && this.isFactionProtected(actor.factionId)) {
      return {
        handled: false,
        friendlyFireBlocked: true,
        stunned: false,
        destroyed: false,
        remainingHp: actor.hp,
        stunRemaining: actor.stunTimer,
        factionId: actor.factionId,
        role: actor.role,
      };
    }

    const safeDuration = Math.max(0, Number.isFinite(durationSec) ? durationSec : 0);
    actor.stunTimer = Math.max(actor.stunTimer, safeDuration);
    actor.reaperTelegraphTimer = 0;
    if (actor.sightBeamMesh) actor.sightBeamMesh.visible = false;
    actor.velocity.multiplyScalar(0.2);
    actor.fireCooldown = Math.max(actor.fireCooldown, 0.65);

    const role = actor.role;
    const factionId = actor.factionId;
    if (damage > 0) {
      const dmgRes = this.damageActor(actorId, damage, {
        shieldPiercing: true,
        hitPoint: actor.body.clonePosition(),
        hitDir: new THREE.Vector3(0, 1, 0),
        source,
      });
      return isPeacekeeper
        ? {
            handled: true,
            friendlyFireBlocked: false,
            stunned: safeDuration > 0,
            destroyed: dmgRes.destroyed,
            remainingHp: dmgRes.remainingHp,
            stunRemaining: dmgRes.destroyed ? 0 : actor.stunTimer,
            factionId,
            role,
          }
        : {
            handled: true,
            stunned: safeDuration > 0,
            destroyed: dmgRes.destroyed,
            remainingHp: dmgRes.remainingHp,
            stunRemaining: dmgRes.destroyed ? 0 : actor.stunTimer,
            factionId,
            role,
          };
    }

    return isPeacekeeper
      ? {
          handled: true,
          friendlyFireBlocked: false,
          stunned: safeDuration > 0,
          destroyed: false,
          remainingHp: actor.hp,
          stunRemaining: actor.stunTimer,
          factionId,
          role,
        }
      : {
          handled: true,
          stunned: safeDuration > 0,
          destroyed: false,
          remainingHp: actor.hp,
          stunRemaining: actor.stunTimer,
          factionId,
          role,
        };
  }

  /** Applies a kinetic knockback impulse (e.g. Siege Repulsor Nova) to a live autonomous actor. */
  knockbackActor(actorId: string, impulse: THREE.Vector3): boolean {
    const actor = this.actors.find((a) => a.id === actorId);
    if (!actor) return false;
    actor.velocity.add(impulse);
    this.moveActor(actor, impulse.x * 0.14, impulse.y * 0.14, impulse.z * 0.14);
    return true;
  }

  /** Paints hostile actors within `radius` (e.g. Vector Strider Tactical Lock-Pulse): amplifies incoming damage & slows movement. */
  paintActorsInRadius(
    origin: THREE.Vector3,
    radius: number,
    durationSec: number,
    damageTakenMult: number,
    speedMult: number,
  ): number {
    let painted = 0;
    const rSq = radius * radius;
    for (let i = 0; i < this.actors.length; i++) {
      const actor = this.actors[i]!;
      if (!isHostileActorRole(actor.role) || this.isFactionProtected(actor.factionId)) continue;
      const dx = actor.position.x - origin.x;
      const dy = actor.position.y - origin.y;
      const dz = actor.position.z - origin.z;
      if (dx * dx + dy * dy + dz * dz > rSq) continue;
      actor.paintTimer = Math.max(actor.paintTimer, durationSec);
      actor.paintDamageMult = Math.max(actor.paintDamageMult, damageTakenMult);
      actor.paintSpeedMult = Math.min(actor.paintSpeedMult, speedMult);
      painted++;
    }
    return painted;
  }

  /**
   * Forward disruptor wave (e.g. Solaris Seraph Solar Disruptor Wave): strips enemy Harmonic Shields,
   * cancels Null-Reaper telegraphs/locks, and applies player-attributed damage inside a forward cone.
   */
  disruptHostilesInCone(
    origin: THREE.Vector3,
    forward: THREE.Vector3,
    range: number,
    minCos: number,
    damage: number,
    source: DamageSource = 'player',
  ): { hits: number; shieldsStripped: number; telegraphsCanceled: number } {
    let hits = 0;
    let shieldsStripped = 0;
    let telegraphsCanceled = 0;
    const fwdLen = forward.length();
    const fx = fwdLen > 1e-5 ? forward.x / fwdLen : 0;
    const fy = fwdLen > 1e-5 ? forward.y / fwdLen : 0;
    const fz = fwdLen > 1e-5 ? forward.z / fwdLen : -1;
    const hitIds: string[] = [];

    for (let i = 0; i < this.actors.length; i++) {
      const actor = this.actors[i]!;
      if (!isHostileActorRole(actor.role) || this.isFactionProtected(actor.factionId)) continue;
      const dx = actor.position.x - origin.x;
      const dy = actor.position.y - origin.y;
      const dz = actor.position.z - origin.z;
      const dist = Math.hypot(dx, dy, dz);
      if (dist > range || dist < 1e-4) continue;
      const cosA = (dx * fx + dy * fy + dz * fz) / dist;
      if (cosA < minCos) continue;
      if (!this.hasCombatLineOfSight(origin, actor.position)) continue;

      if (actor.shield > 0) {
        actor.shield = 0;
        actor.shieldHitDelay = Math.max(actor.shieldHitDelay, actor.shieldRegenDelaySec + 1.5);
        shieldsStripped++;
      }
      if (actor.reaperTelegraphTimer > 0) {
        actor.reaperTelegraphTimer = 0;
        if (actor.sightBeamMesh) actor.sightBeamMesh.visible = false;
        telegraphsCanceled++;
      }
      actor.fireCooldown = Math.max(actor.fireCooldown, 0.85);
      hitIds.push(actor.id);
    }

    for (let i = 0; i < hitIds.length; i++) {
      const res = this.damageActor(hitIds[i]!, damage, {
        hitFromPos: origin,
        shieldPiercing: true,
        source,
      });
      if (res.handled) hits++;
    }
    return { hits, shieldsStripped, telegraphsCanceled };
  }

  /** Sheds active hostile target locks & Null-Reaper telegraphs targeting the player (e.g. Phase Slip-Dash / Vector Snap-Boost). */
  shedHostileLocksOnPlayer(durationSec: number): void {
    const safeDelay = Math.max(0.4, Math.min(2.0, durationSec));
    for (let i = 0; i < this.actors.length; i++) {
      const actor = this.actors[i]!;
      if (!isHostileActorRole(actor.role)) continue;
      if (actor.reaperTelegraphTimer > 0) {
        actor.reaperTelegraphTimer = 0;
        if (actor.sightBeamMesh) actor.sightBeamMesh.visible = false;
      }
      actor.fireCooldown = Math.max(actor.fireCooldown, safeDelay * 0.75);
    }
  }

  /** Destroys active player-targeted hostile bolts within `radius` (e.g. Foundry Dreadnought Overpressure Nova). */
  clearHostileBoltsInRadius(origin: THREE.Vector3, radius: number): number {
    let cleared = 0;
    const rSq = radius * radius;
    for (let i = 0; i < this.hostileBolts.length; i++) {
      const bolt = this.hostileBolts[i]!;
      if (!bolt.active || bolt.targetActorId !== null) continue;
      const dx = bolt.position.x - origin.x;
      const dy = bolt.position.y - origin.y;
      const dz = bolt.position.z - origin.z;
      if (dx * dx + dy * dy + dz * dz <= rSq) {
        bolt.active = false;
        bolt.mesh.visible = false;
        cleared++;
      }
    }
    return cleared;
  }

  /** Repairs allied/protected faction actors within `radius` (e.g. Sanctuary Ward Dome / Astrolabe Convergence). */
  healAlliedActorsInRadius(origin: THREE.Vector3, radius: number, amount: number): number {
    if (amount <= 0) return 0;
    let healed = 0;
    const rSq = radius * radius;
    for (let i = 0; i < this.actors.length; i++) {
      const actor = this.actors[i]!;
      if (!this.isFactionProtected(actor.factionId)) continue;
      const dx = actor.position.x - origin.x;
      const dy = actor.position.y - origin.y;
      const dz = actor.position.z - origin.z;
      if (dx * dx + dy * dy + dz * dz > rSq) continue;
      const prevHp = actor.hp;
      const prevShield = actor.shield;
      actor.hp = Math.min(actor.maxHp, actor.hp + amount);
      if (actor.maxShield > 0) {
        actor.shield = Math.min(actor.maxShield, actor.shield + amount);
      }
      if (actor.hp > prevHp || actor.shield > prevShield) {
        healed++;
      }
    }
    return healed;
  }

  /** Advances Relay Gates, Grid Heat cooling, Harvesters, Builders, hostile archetypes, bolts, and distant space reuse. */
  update(
    dt: number,
    elapsedSec: number,
    playerPos: THREE.Vector3,
    allowCombatFire = true,
    context?: ActorUpdateContext,
  ): void {
    const safeDt = Math.max(0, Math.min(dt, 0.05));
    if (safeDt <= 0) return;

    const playerVelocity = context?.playerVelocity ?? ZERO_VEC3;
    const decoyPosition = context?.decoyPosition ?? null;
    const lockShedActive = Boolean(context?.lockShedActive);
    const interceptHostileProjectile = context?.interceptHostileProjectile;
    const wardenBountyTargets = context?.wardenBountyTargets;

    if (this.competitiveArenaEnabled) {
      // Pure Neutral Ground: suppress faction Relay Gate dispatches & allied NPC armies;
      // maintain white-silver Neutral Peacekeeper Wardens patrolling neutral mid-arena lanes.
      this.gridHeat = 0;
      this.nexusViolationTimer = 0;
      const targetWardens = this.getTargetCompetitiveWardenCount(this.competitiveArenaHalfExtent);
      if (this.countByRole('peacekeeper') < targetWardens) {
        this.ensureCompetitiveWardens();
      }
    } else {
      // Passive Grid Heat cooling after 8s without combat escalation
      if (this.heatCooldownDelay > 0) {
        this.heatCooldownDelay = Math.max(0, this.heatCooldownDelay - safeDt);
      } else if (this.gridHeat > 0) {
        const effectiveCoolRate =
          HEAT_COOL_RATE_PER_SEC *
          this.heatCooldownMultiplier *
          this.difficultyPreset.heatCooldownMultiplier;
        this.gridHeat = Math.max(0, this.gridHeat - effectiveCoolRate * safeDt);
      }

      // Neutral Nexus Peacekeeper violation timer (clears immediately when player exits Nexus buffer)
      if (this.nexusViolationTimer > 0) {
        if (!isInsideNeutralNexus(playerPos.x, playerPos.z, true)) {
          this.nexusViolationTimer = 0;
        } else {
          this.nexusViolationTimer = Math.max(0, this.nexusViolationTimer - safeDt);
        }
      }

      this.updateRelayGates(safeDt, elapsedSec, playerPos);

      if (Math.hypot(playerPos.x, playerPos.z) <= 420) {
        let pkCount = 0;
        for (let i = 0; i < this.actors.length; i++) {
          if (this.actors[i]!.role === 'peacekeeper') pkCount++;
        }
        if (pkCount < 4) {
          this.ensureNexusPeacekeepers();
        }
      }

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
    }

    for (let i = this.actors.length - 1; i >= 0; i--) {
      const actor = this.actors[i]!;
      if (actor.demoLockTimer > 0) {
        actor.demoLockTimer = Math.max(0, actor.demoLockTimer - safeDt);
      }
      if (actor.paintTimer > 0) {
        actor.paintTimer = Math.max(0, actor.paintTimer - safeDt);
        if (actor.paintTimer <= 0) {
          actor.paintDamageMult = 1;
          actor.paintSpeedMult = 1;
        }
      }
      if (actor.maxShield > 0) {
        if (actor.shieldHitDelay > 0) {
          actor.shieldHitDelay = Math.max(0, actor.shieldHitDelay - safeDt);
        } else if (actor.shield < actor.maxShield) {
          actor.shield = Math.min(actor.maxShield, actor.shield + actor.shieldRegenPerSec * safeDt);
        }
      }
      if (actor.role === 'harvester') {
        this.updateHarvester(actor, safeDt, elapsedSec, playerPos);
      } else if (actor.role === 'builder') {
        this.updateBuilder(actor, safeDt, elapsedSec, playerPos);
      } else if (actor.role === 'peacekeeper') {
        this.updatePeacekeeper(
          actor,
          safeDt,
          elapsedSec,
          playerPos,
          allowCombatFire,
          wardenBountyTargets,
        );
      } else {
        if (lockShedActive && actor.reaperTelegraphTimer > 0) {
          actor.reaperTelegraphTimer = 0;
          if (actor.sightBeamMesh) actor.sightBeamMesh.visible = false;
        }
        const decoyDrawn =
          decoyPosition !== null && actor.body.distanceTo(decoyPosition) <= 95;
        const targetPos = decoyDrawn ? decoyPosition : playerPos;
        const targetVel = decoyDrawn ? ZERO_VEC3 : playerVelocity;
        const allowHostileShot = allowCombatFire && (!lockShedActive || decoyDrawn);
        const shouldDespawn = this.updateHostileActor(
          actor,
          safeDt,
          elapsedSec,
          targetPos,
          targetVel,
          allowHostileShot,
        );
        if (shouldDespawn) {
          this.removeActorAt(i);
        }
      }
    }

    this.updateHostileBolts(safeDt, playerPos, allowCombatFire, interceptHostileProjectile);
    this.updatePeacekeeperBolts(
      safeDt,
      playerPos,
      allowCombatFire,
      wardenBountyTargets,
      interceptHostileProjectile,
    );
  }

  private updatePeacekeeper(
    actor: ActorEntity,
    dt: number,
    elapsedSec: number,
    playerPos: THREE.Vector3,
    allowCombatFire: boolean,
    wardenBountyTargets?: ReadonlyArray<WardenBountyTarget>,
  ): void {
    actor.fireCooldown = Math.max(0, actor.fireCooldown - dt);

    // Competitive Arena Mode: Neutral Peacekeeper Wardens patrol neutral mid-arena lanes calmly,
    // and actively hunt & retaliate ONLY against pilots with an active Warden Bounty Lock
    // (2+ kill rampage or direct Warden provocation).
    if (this.competitiveArenaEnabled) {
      let bestTarget: WardenBountyTarget | null = null;
      let bestDistSq = Math.pow(Math.max(380, this.competitiveArenaHalfExtent * 1.15), 2);
      if (allowCombatFire && wardenBountyTargets && wardenBountyTargets.length > 0) {
        for (let i = 0; i < wardenBountyTargets.length; i++) {
          const cand = wardenBountyTargets[i]!;
          const dx = cand.x - actor.position.x;
          const dy = cand.y - actor.position.y;
          const dz = cand.z - actor.position.z;
          const dSq = dx * dx + dy * dy + dz * dz;
          if (dSq < bestDistSq) {
            bestDistSq = dSq;
            bestTarget = cand;
          }
        }
      }

      if (bestTarget) {
        actor.state = 'pursue';
        const dx = bestTarget.x - actor.position.x;
        const dz = bestTarget.z - actor.position.z;
        const horizDist = Math.hypot(dx, dz) || 1;
        const standOff = 36;
        const clampBound = Math.max(40, this.competitiveArenaHalfExtent - 34);
        const orbitTheta = actor.phase + elapsedSec * 1.15;
        let desiredX = bestTarget.x - (dx / horizDist) * standOff + Math.cos(orbitTheta) * 14;
        let desiredZ = bestTarget.z - (dz / horizDist) * standOff + Math.sin(orbitTheta) * 14;
        desiredX = Math.max(-clampBound, Math.min(clampBound, desiredX));
        desiredZ = Math.max(-clampBound, Math.min(clampBound, desiredZ));
        const groundY = this.sampleTerrainY(desiredX, desiredZ, bestTarget.y);
        const desiredY = Math.max(groundY + 10.5, bestTarget.y + 7.5);
        actor.targetPos.set(desiredX, desiredY, desiredZ);
        this.steerToward(actor, actor.targetPos, 48, dt, elapsedSec);

        this.tmpVecD.set(bestTarget.x, bestTarget.y + 1.2, bestTarget.z);
        this.setActorFacing(actor, this.tmpVecD, dt, 0);
        if (
          actor.fireCooldown <= 0 &&
          bestDistSq <= 250 * 250 &&
          this.hasCombatLineOfSight(actor.position, this.tmpVecD)
        ) {
          this.firePeacekeeperBolt(actor, this.tmpVecD, null, 18, bestTarget.pilotId);
          actor.fireCooldown = 0.65;
        }
        return;
      }

      // Passive mid-arena patrol when no rampaging/provoking pilots hold a Warden Bounty
      actor.state = 'patrol';
      const orbitAngle = actor.phase + elapsedSec * 0.36;
      const orbitRadius = Math.min(28, this.competitiveArenaHalfExtent * 0.08);
      const clampBound = Math.max(40, this.competitiveArenaHalfExtent - 38);
      const desiredX = Math.max(
        -clampBound,
        Math.min(clampBound, actor.homePos.x + Math.cos(orbitAngle) * orbitRadius),
      );
      const desiredZ = Math.max(
        -clampBound,
        Math.min(clampBound, actor.homePos.z + Math.sin(orbitAngle) * orbitRadius),
      );
      const groundY = this.sampleTerrainY(desiredX, desiredZ, actor.homePos.y - 10.5);
      const desiredY = groundY + 10.5 + Math.sin(elapsedSec * 1.7 + actor.phase) * 1.2;
      actor.targetPos.set(desiredX, desiredY, desiredZ);
      this.steerToward(actor, actor.targetPos, 28, dt, elapsedSec);
      this.tmpVecD.set(
        desiredX - Math.sin(orbitAngle) * 20,
        actor.position.y,
        desiredZ + Math.cos(orbitAngle) * 20,
      );
      this.setActorFacing(actor, this.tmpVecD, dt, 0);
      return;
    }

    // 1. Open-world graceful orbital patrol around assigned cardinal Nexus gate
    const orbitAngle = actor.phase + elapsedSec * 0.42;
    const desiredX = actor.homePos.x + Math.cos(orbitAngle) * 14.0;
    const desiredZ = actor.homePos.z + Math.sin(orbitAngle) * 14.0;
    const groundY = this.sampleTerrainY(desiredX, desiredZ, actor.homePos.y - 8.5);
    const desiredY = groundY + 8.5 + Math.sin(elapsedSec * 1.9 + actor.phase) * 1.1;
    actor.targetPos.set(desiredX, desiredY, desiredZ);
    this.steerToward(actor, actor.targetPos, 26, dt, elapsedSec);

    // 2. Priority 1: Immediately intercept ANY hostile faction actor entering NEXUS_PEACEKEEPER_RADIUS (235m)
    let intruder: ActorEntity | null = null;
    let bestDist = 260;
    for (const other of this.actors) {
      if (!isHostileActorRole(other.role)) continue;
      if (Math.hypot(other.position.x, other.position.z) > NEXUS_PEACEKEEPER_RADIUS) continue;
      const d = actor.body.distanceTo(other.position);
      if (d < bestDist && this.hasCombatLineOfSight(actor.position, other.position)) {
        bestDist = d;
        intruder = other;
      }
    }

    if (intruder) {
      this.setActorFacing(actor, intruder.position, dt, 0);
      if (actor.fireCooldown <= 0) {
        this.firePeacekeeperBolt(actor, intruder.position, intruder.id, 24, null);
        actor.fireCooldown = 0.45;
      }
      return;
    }

    // 3. Priority 2: Enforce Neutral Nexus cease-fire if the local player opened fire inside the Nexus
    if (
      allowCombatFire &&
      this.nexusViolationTimer > 0 &&
      isInsideNeutralNexus(playerPos.x, playerPos.z, true)
    ) {
      this.tmpVecD.set(playerPos.x, playerPos.y + 1.0, playerPos.z);
      this.setActorFacing(actor, this.tmpVecD, dt, 0);
      if (
        actor.fireCooldown <= 0 &&
        actor.body.distanceTo(playerPos) <= 240 &&
        this.hasCombatLineOfSight(actor.position, this.tmpVecD)
      ) {
        this.firePeacekeeperBolt(actor, this.tmpVecD, null, 10, null);
        actor.fireCooldown = 0.75;
      }
      return;
    }

    // 4. Peaceful vigilance: face outward toward the Neutral Frontier
    this.tmpVecD.set(actor.homePos.x * 1.6, actor.position.y, actor.homePos.z * 1.6);
    this.setActorFacing(actor, this.tmpVecD, dt, 0);
  }

  private firePeacekeeperBolt(
    shooter: ActorEntity,
    targetPos: ReadonlyVec3,
    targetActorId: string | null,
    damage: number,
    targetPilotId: number | null = null,
  ): void {
    const slot = this.peacekeeperBolts.find((b) => !b.active);
    if (!slot) return;
    slot.body.launchFrom(shooter.position);
    this.tmpVecA.set(
      targetPos.x - shooter.position.x,
      targetPos.y - shooter.position.y,
      targetPos.z - shooter.position.z,
    );
    if (this.tmpVecA.lengthSq() < 1e-4) {
      this.tmpVecA.set(0, 0, -1);
    } else {
      this.tmpVecA.normalize();
    }
    slot.velocity.copy(this.tmpVecA).multiplyScalar(155);
    slot.damage = damage;
    slot.sourceActorId = shooter.id;
    slot.targetActorId = targetActorId;
    slot.targetPilotId = targetPilotId;
    slot.age = 0;
    slot.maxAge = 2.2;
    slot.active = true;
    const slotPos = slot.body.asReadonlyVector3();
    this.tmpVecB.copy(slotPos).addScaledVector(this.tmpVecA, slot.beamLength);
    this.orientBeam(slot.mesh, slotPos, this.tmpVecB, slot.beamWidth);
  }

  private updatePeacekeeperBolts(
    dt: number,
    playerPos: THREE.Vector3,
    allowPlayerDamage: boolean,
    wardenBountyTargets?: ReadonlyArray<WardenBountyTarget>,
    interceptHostileProjectile?: (prevPos: THREE.Vector3, nextPos: THREE.Vector3) => boolean,
  ): void {
    const deactivateBolt = (bolt: (typeof this.peacekeeperBolts)[number]): void => {
      bolt.active = false;
      bolt.mesh.visible = false;
      bolt.sourceActorId = null;
      bolt.targetActorId = null;
      bolt.targetPilotId = null;
    };

    for (const bolt of this.peacekeeperBolts) {
      if (!bolt.active) continue;
      bolt.age += dt;
      if (bolt.age >= bolt.maxAge) {
        deactivateBolt(bolt);
        continue;
      }

      const stepRes = this.stepBoltBody(bolt, dt);
      const prevPos = bolt.body.asReadonlyPrevVector3();
      const curPos = bolt.body.asReadonlyVector3();
      this.tmpBoltDir.subVectors(curPos, prevPos);
      const stepLen = this.tmpBoltDir.length();
      if (stepLen > 1e-4) {
        this.tmpBoltDir.divideScalar(stepLen);
      } else {
        this.tmpBoltDir.set(0, 0, -1);
      }
      const worldHitDist = stepRes.hitWorld ? stepRes.hitDist : Infinity;

      const dir = this.tmpVecA.copy(bolt.velocity);
      if (dir.lengthSq() > 1e-6) dir.normalize();
      else dir.set(0, 0, -1);

      if (bolt.targetPilotId !== null && wardenBountyTargets) {
        let target: WardenBountyTarget | null = null;
        for (let i = 0; i < wardenBountyTargets.length; i++) {
          if (wardenBountyTargets[i]!.pilotId === bolt.targetPilotId) {
            target = wardenBountyTargets[i]!;
            break;
          }
        }
        if (target) {
          this.tmpVecC.set(target.x, target.y + 1.2, target.z);
          this.tmpVecD.subVectors(this.tmpVecC, curPos);
          const distToTarget = this.tmpVecD.length();
          if (distToTarget > 1e-3) {
            this.tmpVecD.multiplyScalar(1 / distToTarget);
            const speed = bolt.velocity.length() || 155;
            bolt.velocity.lerp(this.tmpVecD.multiplyScalar(speed), Math.min(1, dt * 6.5));
          }
          if (
            target.isLocal &&
            interceptHostileProjectile &&
            interceptHostileProjectile(prevPos, curPos)
          ) {
            deactivateBolt(bolt);
            continue;
          }
          if (
            testProjectileSegmentTarget(
              this.sectorManager,
              prevPos,
              this.tmpBoltDir,
              stepLen,
              this.tmpVecC,
              bolt.hitRadius + 1.4,
              worldHitDist,
              this.tmpBoltHitPoint,
            )
          ) {
            if (target.isLocal) {
              if (allowPlayerDamage) {
                this.onPlayerHit?.(
                  this.scaleHostileDamage(bolt.damage),
                  'archivists',
                  this.tmpBoltHitPoint.clone(),
                  dir.clone(),
                );
              }
            } else {
              this.onPeacekeeperHitPilot?.(
                target.pilotId,
                bolt.damage,
                this.tmpBoltHitPoint.clone(),
                dir.clone(),
              );
            }
            deactivateBolt(bolt);
            continue;
          }
        }
      } else if (bolt.targetActorId) {
        const target = this.actors.find((a) => a.id === bolt.targetActorId);
        if (target) {
          this.tmpVecC.set(
            target.position.x - bolt.position.x,
            target.position.y - bolt.position.y,
            target.position.z - bolt.position.z,
          );
          const distToTarget = this.tmpVecC.length();
          if (distToTarget > 1e-3) {
            this.tmpVecC.multiplyScalar(1 / distToTarget);
            const speed = bolt.velocity.length() || 118;
            bolt.velocity.lerp(this.tmpVecC.multiplyScalar(speed), Math.min(1, dt * 8.5));
          }
          if (
            testProjectileSegmentTarget(
              this.sectorManager,
              prevPos,
              this.tmpBoltDir,
              stepLen,
              target.position,
              target.hitRadius + bolt.hitRadius + 2.6,
              worldHitDist,
              this.tmpBoltHitPoint,
            )
          ) {
            // Deterrent white-silver impact + radial pushback driving hostile intruders out of the Nexus
            const radialLen = Math.hypot(target.position.x, target.position.z) || 1;
            target.velocity.x += (target.position.x / radialLen) * 34;
            target.velocity.z += (target.position.z / radialLen) * 34;
            this.damageActor(target.id, bolt.damage, {
              shieldPiercing: true,
              hitPoint: this.tmpBoltHitPoint.clone(),
              hitDir: dir.clone(),
              source: 'skirmish',
            });
            deactivateBolt(bolt);
            continue;
          }
        }
      } else if (allowPlayerDamage && this.nexusViolationTimer > 0) {
        this.tmpVecC.set(playerPos.x, playerPos.y + 1.0, playerPos.z);
        if (
          testProjectileSegmentTarget(
            this.sectorManager,
            prevPos,
            this.tmpBoltDir,
            stepLen,
            this.tmpVecC,
            bolt.hitRadius,
            worldHitDist,
            this.tmpBoltHitPoint,
          )
        ) {
          this.onPlayerHit?.(
            this.scaleHostileDamage(bolt.damage),
            'archivists',
            this.tmpBoltHitPoint.clone(),
            dir.clone(),
          );
          deactivateBolt(bolt);
          continue;
        }
      }

      if (worldHitDist <= stepLen) {
        deactivateBolt(bolt);
        continue;
      }

      this.tmpVecB.copy(curPos).addScaledVector(dir, -bolt.beamLength);
      this.orientBeam(bolt.mesh, this.tmpVecB, curPos, bolt.beamWidth);
    }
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
    this.beginGateDispatch(gate, 'enforcer', DISPATCH_TELEGRAPH_SEC);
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
      this.destructionSystem.applyHit(targetSpireId, targetCenter, cutDir, 18, { source: 'ai' });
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
    let peacekeepers = 0;
    let enforcers = 0;
    let interceptors = 0;
    let aegisBastions = 0;
    let nullReapers = 0;
    for (const a of this.actors) {
      if (a.role === 'harvester') harvesters++;
      else if (a.role === 'builder') builders++;
      else if (a.role === 'peacekeeper') peacekeepers++;
      else if (a.role === 'interceptor') interceptors++;
      else if (a.role === 'aegis_bastion') aegisBastions++;
      else if (a.role === 'null_reaper') nullReapers++;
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
    const heat = this.getGridHeat();
    return {
      total: this.actors.length,
      harvesters,
      builders,
      peacekeepers,
      enforcers,
      interceptors,
      aegisBastions,
      nullReapers,
      totalHostiles: enforcers + interceptors + aegisBastions + nullReapers,
      gridHeat: heat.value,
      gridHeatTier: heat.tier,
      nexusViolationRemaining: this.nexusViolationTimer,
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

  /** Clears all live actors, hostile bolts, active dispatch telegraphs, and resets Grid Heat to 0. */
  reset(resetCounters = true): void {
    for (let i = this.actors.length - 1; i >= 0; i--) {
      this.removeActorAt(i);
    }
    for (const bolt of this.hostileBolts) {
      bolt.active = false;
      bolt.mesh.visible = false;
      bolt.sourceActorId = null;
      bolt.targetActorId = null;
    }
    for (const bolt of this.peacekeeperBolts) {
      bolt.active = false;
      bolt.mesh.visible = false;
      bolt.sourceActorId = null;
      bolt.targetActorId = null;
    }
    for (const slot of this.dispatchBeams) {
      slot.gateId = null;
      slot.mesh.visible = false;
    }
    this.relayGates.clear();
    this.gridHeat = 0;
    this.heatCooldownDelay = 0;
    this.nexusViolationTimer = 0;
    this.lastHeatSourcePos.set(0, 0, 0);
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
    for (const g of this.archetypeGeoms.values()) g.dispose();
    for (const g of this.scaffoldGeoms.values()) g.dispose();
    this.peacekeeperGeom.dispose();
    this.unitBeamGeom.dispose();
    this.harvesterBeamMat.dispose();
    for (const m of this.builderBeamMats.values()) m.dispose();
    this.hostileBoltMat.dispose();
    this.peacekeeperBoltMat.dispose();
    this.dispatchBeamMat.dispose();
  }
}
