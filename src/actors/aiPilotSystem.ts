import * as THREE from 'three';
import { getFactionVehicle, type FactionId } from '../factions/index.ts';
import {
  AI_PILOT_ID_BASE,
  CTF_FLAG_CARRIER_MAX_AGL,
  CTF_FLAG_CARRIER_SPEED_MULT,
  MAX_AI_PILOTS,
  areFactionsHostileUnderRule,
  canPilotDamagePilot,
  getAiDifficultyProfile,
  getCoalitionForFaction,
  isCompetitiveArenaMode,
  wrapSignedAngle,
  type AiPoseBatchEntry,
  type CoalitionAiCommanderSpec,
  type GlowWeaponKind,
  type MatchModeSnapshot,
  type MatchPilotInput,
  type PilotHitWeaponKind,
  type PosePacket,
  type RemotePlayerManager,
  type SerializedAiPilotMeta,
} from '../net/index.ts';
import { clampScalar, type PlayerFormId } from '../player/types.ts';
import {
  ABYSS_Y,
  createMoveEntityResult,
  evalBaseTerrainHeight,
  evaluateEWHighway,
  evaluateHighwayLateral,
  evaluateNSHighway,
  getMountainTunnelsForSector,
  isChasmAt,
  isPointInMountainTunnel,
  isPointInsideTunnelBore,
  worldToSectorCoord,
  type ElasticBumperMeta,
  type MegastructureMeta,
  type MountainTunnelSpec,
  type MoveEntityOptions,
  type MoveEntityResult,
  type RelayGateSnapshot,
} from '../world/index.ts';

/** Minimum hysteresis cooldown between non-emergency AI form morphs in seconds. */
export const AI_MORPH_HYSTERESIS_SEC = 2.4;

/** Default Escort Wingman contract duration in seconds. */
export const AI_WINGMAN_DEFAULT_DURATION_SEC = 45.0;

/** Maximum distance at which a `cycle`-form AI actively steers into emerald Elastic Bumpers. */
export const AI_BUMPER_SEEK_RADIUS = 95.0;

/** Half-cone angle (±35°) for Elastic Bumper target acquisition. */
export const AI_BUMPER_SEEK_HALF_ANGLE_RAD = (35 * Math.PI) / 180;

/** Overspeed slingshot duration triggered when an AI impacts an Elastic Bumper. */
export const AI_BUMPER_OVERSPEED_SEC = 1.8;

/** Maximum vertical clearance above tunnel floor (strictly inside 15.0m Mountain Bore vault). */
export const AI_TUNNEL_MAX_CLEARANCE_Y = 12.2;

/** Maximum hostile engagement distance while operating as an Escort Wingman. */
export const AI_WINGMAN_ENGAGE_RADIUS = 85.0;

/** Distance threshold triggering `delta_wing` long-range pursuit outside tunnels. */
export const AI_LONG_RANGE_FLIGHT_DIST = 150.0;

/** Height above terrain triggering `delta_wing` aerial checkpoint flight (e.g. 208m Halo Ring). */
export const AI_AERIAL_CHECKPOINT_ALT = 14.0;

/** Reaction window (seconds) required after acquiring clear LOS on a new pilot target before opening fire. */
export const AI_TARGET_REACTION_SEC = 0.35;

/** Default collision radius (meters) when a structure target does not declare an explicit radius. */
export const AI_DEFAULT_STRUCTURE_RADIUS = 6.5;

/** Maximum combat engagement range (meters) for AI Faction War siege fire on structures and Relay Gates. */
export const AI_STRUCTURE_ENGAGE_RANGE = 76.0;

/** Canonical default hull HP for autonomous AI pilots (Harmonic Shield absorbs first). */
export const AI_PILOT_DEFAULT_MAX_HP = 100;

/** Default open-world respawn delay (seconds) after an AI pilot is derezzed. */
export const AI_PILOT_DEFAULT_RESPAWN_DELAY_SEC = 6.5;

export interface AiPilotHealthSnapshot {
  readonly hp: number;
  readonly maxHp: number;
  readonly shield: number;
  readonly maxShield: number;
  readonly derezzed: boolean;
  readonly eliminated: boolean;
}

export interface AiPilotDamageOptions {
  readonly respawnDelaySec?: number;
  readonly eliminated?: boolean;
  readonly attackerId?: number | null;
}

export interface AiPilotDamageResult {
  readonly appliedDamage: number;
  readonly shieldAbsorbed: number;
  readonly hullDamage: number;
  readonly hp: number;
  readonly maxHp: number;
  readonly killed: boolean;
  readonly position: THREE.Vector3;
  readonly factionId: FactionId;
  readonly callsign: string;
}

export interface AiPilotRespawnPose {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw?: number;
}

export interface AiPilotRosterEntry {
  readonly pilotId: number;
  readonly name: string;
  readonly factionId: FactionId;
  readonly preferredFormId: PlayerFormId;
}

/** Deterministic 6-pilot AI roster (`10000..10005`). */
export const AI_PILOT_ROSTER: readonly AiPilotRosterEntry[] = Object.freeze([
  { pilotId: AI_PILOT_ID_BASE + 0, name: 'AI-VEX', factionId: 'weavers', preferredFormId: 'cycle' },
  {
    pilotId: AI_PILOT_ID_BASE + 1,
    name: 'AI-KORA',
    factionId: 'architects',
    preferredFormId: 'hover_prism',
  },
  {
    pilotId: AI_PILOT_ID_BASE + 2,
    name: 'AI-NUL',
    factionId: 'reclaimers',
    preferredFormId: 'siege_monolith',
  },
  {
    pilotId: AI_PILOT_ID_BASE + 3,
    name: 'AI-SOL',
    factionId: 'archivists',
    preferredFormId: 'delta_wing',
  },
  { pilotId: AI_PILOT_ID_BASE + 4, name: 'AI-KAI', factionId: 'weavers', preferredFormId: 'cycle' },
  {
    pilotId: AI_PILOT_ID_BASE + 5,
    name: 'AI-RIFT',
    factionId: 'architects',
    preferredFormId: 'delta_wing',
  },
]);

export interface AiWorldPilotTarget {
  readonly pilotId: number;
  readonly name: string;
  readonly isAi: boolean;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly vx?: number;
  readonly vz?: number;
  readonly yaw: number;
  readonly formId: PlayerFormId;
  readonly factionId?: FactionId | null;
  readonly hasCrown?: boolean;
  readonly alive?: boolean;
  readonly carryingFlag?: boolean;
}

export interface AiStructureTarget {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly radius?: number;
  readonly factionId?: FactionId | null;
}

export interface AiObstaclePushResult {
  readonly x: number;
  readonly z: number;
  readonly blocked: boolean;
}

export interface AiUpdateContext {
  readonly seed: number;
  readonly matchState?: MatchModeSnapshot | null;
  readonly humanPilots?: ReadonlyArray<AiWorldPilotTarget>;
  readonly relayGates?: ReadonlyArray<RelayGateSnapshot>;
  readonly structures?: ReadonlyArray<AiStructureTarget>;
  readonly elasticBumpers?: ReadonlyArray<ElasticBumperMeta>;
  readonly tunnels?: ReadonlyArray<MountainTunnelSpec>;
  readonly megastructures?: ReadonlyArray<MegastructureMeta>;
  /** Optional surface sampler overriding base terrain height (e.g. SectorManager.sampleSurface). */
  readonly sampleGroundY?: (x: number, z: number) => number;
  /** Optional world line-of-sight query; returns false if buildings, terrain, or walls obstruct the shot. */
  readonly hasLineOfSight?: (
    from: THREE.Vector3,
    to: THREE.Vector3,
    ignoreSourceId?: string,
  ) => boolean;
  /** Canonical solid-world entity movement function (`SectorManager.moveEntity`). */
  readonly moveEntity?: (
    position: THREE.Vector3,
    delta: THREE.Vector3,
    opts: MoveEntityOptions,
    out?: MoveEntityResult,
  ) => MoveEntityResult;
  /** Legacy horizontal obstacle push-out fallback for headless unit tests without SectorManager. */
  readonly resolveObstaclePush?: (
    x: number,
    y: number,
    z: number,
    radius: number,
  ) => AiObstaclePushResult | null;
  /** Optional resolver returning the respawn pose for a derezzed AI pilot when its timer expires. */
  readonly resolveAiRespawnPose?: (pilot: AiPilotState) => AiPilotRespawnPose | null | undefined;
}

/** Alias for `AiUpdateContext`. */
export type AiPilotUpdateContext = AiUpdateContext;

export interface AiMorphEvent {
  readonly pilotId: number;
  readonly fromFormId: PlayerFormId;
  readonly toFormId: PlayerFormId;
  readonly pos: [number, number, number];
}

export interface AiWeaponFireEvent {
  readonly pilotId: number;
  readonly weapon: GlowWeaponKind;
  readonly formId: PlayerFormId;
  readonly origin: [number, number, number];
  readonly dir: [number, number, number];
  readonly targetPilotId?: number;
  readonly targetStructureId?: string;
  /** Structure/Relay Gate siege damage intent (`14..28` balanced per form). */
  readonly damage?: number;
  /** Attacker's faction ID for Faction War gate/structure scoring & standing resolution. */
  readonly attackerFactionId?: FactionId;
}

export interface AiBumperHitEvent {
  readonly pilotId: number;
  readonly bumperId: string;
  readonly pos: [number, number, number];
}

export interface AiPilotHitEvent {
  readonly attackerPilotId: number;
  readonly targetPilotId: number;
  readonly weapon: PilotHitWeaponKind;
  readonly damage: number;
  readonly point: [number, number, number];
  readonly dir: [number, number, number];
}

export interface AiPilotFrameEvents {
  readonly morphs: AiMorphEvent[];
  readonly weaponFires: AiWeaponFireEvent[];
  readonly bumperHits: AiBumperHitEvent[];
  readonly pilotHits: AiPilotHitEvent[];
}

export type AiGoalKind =
  | 'border_checkpoint'
  | 'nexus_surge'
  | 'relay_gate'
  | 'structure'
  | 'wingman_escort'
  | 'bumper_slingshot'
  | 'ctf_return'
  | 'ctf_hunt_carrier'
  | 'ctf_guard_flag'
  | 'ctf_pursue_flag'
  | 'tournament_hunt'
  | 'patrol';

interface AiGoal {
  readonly kind: AiGoalKind;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly targetPilotId?: number;
  readonly targetStructureId?: string;
  readonly bumper?: ElasticBumperMeta;
}

/**
 * Autonomous 4-form AI pilot state:
 * - Per-frame motion MUST route through `SectorManager.moveEntity` and shots through `hasLineOfSight`.
 * - Vitality (`hp`, `maxHp`, `shield`, `integrityPct`, `derezzed`, `eliminated`, `respawnTimerSec`,
 *   `pendingRespawn`) is canonically owned by `AiPilotSystem` — mutate only via `applyPilotDamage`,
 *   `markPilotEliminated`, and `respawnPilotAt`.
 */
export interface AiPilotState {
  readonly pilotId: number;
  readonly rosterIndex: number;
  readonly name: string;
  readonly factionId: FactionId;
  readonly preferredFormId: PlayerFormId;
  activeFormId: PlayerFormId;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  aimYaw: number;
  pitchAngle: number;
  bankAngle: number;
  grounded: boolean;
  boosting: boolean;
  firingBeam: boolean;
  abyssSlingshotActive: boolean;
  hp: number;
  maxHp: number;
  integrityPct: number;
  shield: number;
  maxShield: number;
  shieldRegenDelaySec: number;
  derezzed: boolean;
  respawnTimerSec: number;
  pendingRespawn: boolean;
  hasCrown: boolean;
  carryingFlag: boolean;
  eliminated: boolean;
  inTunnel: boolean;
  activeTunnelId: string | null;
  tunnelExitDir: -1 | 0 | 1;
  morphCooldownSec: number;
  bumperSlingshotSec: number;
  bumperCooldownSec: number;
  underFireTimer: number;
  lastAttackerId: number | null;
  fireCooldownSec: number;
  wingmanOwnerId: number | null;
  wingmanRemainingSec: number;
  patrolPhase: number;
  goalKind: AiGoalKind;
  watchdogAnchorX: number;
  watchdogAnchorZ: number;
  watchdogElapsedSec: number;
  watchdogBreakoutSec: number;
  watchdogTargetX: number;
  watchdogTargetZ: number;
  obstacleAvoidSec: number;
  obstacleAvoidDir: -1 | 0 | 1;
  trackedTargetId: number | null;
  targetTrackSec: number;
  shotSeq: number;
}

const FORM_SPEEDS: Readonly<Record<PlayerFormId, { cruise: number; boost: number; turnRate: number }>> = {
  cycle: { cruise: 42, boost: 62, turnRate: 3.4 },
  hover_prism: { cruise: 34, boost: 48, turnRate: 4.5 },
  delta_wing: { cruise: 58, boost: 80, turnRate: 2.8 },
  siege_monolith: { cruise: 26, boost: 38, turnRate: 2.2 },
};

const BUMPER_COS_THRESHOLD = Math.cos(AI_BUMPER_SEEK_HALF_ANGLE_RAD);
const WATCHDOG_WINDOW_SEC = 2.5;
const WATCHDOG_MIN_NET_PROGRESS_M = 10.0;
const WATCHDOG_BREAKOUT_DURATION_SEC = 2.0;

/** Open starting-grid offsets (rightOffset, forwardOffset) relative to staging anchor & heading. */
const RESTAGE_GRID_OFFSETS: ReadonlyArray<readonly [number, number]> = [
  [-8.5, 16],
  [8.5, 16],
  [-13.5, 28],
  [13.5, 28],
  [-7.0, 40],
  [7.0, 40],
];

/** Free-roam arterial patrol loop threading spawn highways & curated Origami Mountain Bore Tunnels. */
const FREE_ROAM_PATROL_ANCHORS: ReadonlyArray<readonly [number, number]> = [
  [0, -40],
  [20, -8],
  [-84, 0],
  [-236, 0],
  [-160, -120],
  [0, -160],
  [120, -140],
  [0, 140],
];

function groundYAt(x: number, z: number, seed: number, sampler?: (x: number, z: number) => number): number {
  if (sampler) {
    const sampled = sampler(x, z);
    if (Number.isFinite(sampled)) return sampled;
  }
  return evalBaseTerrainHeight(x, z, seed);
}

function resolveTunnelsNear(
  x: number,
  z: number,
  seed: number,
  provided?: ReadonlyArray<MountainTunnelSpec>,
): readonly MountainTunnelSpec[] {
  if (provided && provided.length > 0) return provided;
  const sx = worldToSectorCoord(x);
  const sz = worldToSectorCoord(z);
  return getMountainTunnelsForSector(sx, sz, seed);
}

function findContainingTunnel(
  x: number,
  y: number,
  z: number,
  tunnels: readonly MountainTunnelSpec[],
  seed: number,
): MountainTunnelSpec | null {
  return isPointInsideTunnelBore(x, y, z, tunnels, seed);
}

function isOpenAiSpawnPoint(x: number, z: number, seed: number): boolean {
  if (isChasmAt(x, z, seed)) return false;
  const localTunnels = getMountainTunnelsForSector(
    worldToSectorCoord(x),
    worldToSectorCoord(z),
    seed,
  );
  return !isPointInMountainTunnel(x, z, localTunnels, seed, 6);
}

function chooseTunnelExitDir(
  tunnel: MountainTunnelSpec,
  goal: AiGoal,
  pilotYaw: number,
): -1 | 1 {
  const distStart = Math.hypot(goal.x - tunnel.portalStart.x, goal.z - tunnel.portalStart.z);
  const distEnd = Math.hypot(goal.x - tunnel.portalEnd.x, goal.z - tunnel.portalEnd.z);
  if (Math.abs(distEnd - distStart) > 4.0) {
    return distEnd < distStart ? 1 : -1;
  }
  const fwdX = -Math.sin(pilotYaw);
  const fwdZ = -Math.cos(pilotYaw);
  const axisDot = tunnel.axis === 'ew' ? fwdX : fwdZ;
  return axisDot >= 0 ? 1 : -1;
}

function tunnelAlongBounds(tunnel: MountainTunnelSpec): { minAlong: number; maxAlong: number } {
  const a = tunnel.axis === 'ew' ? tunnel.startX : tunnel.startZ;
  const b = tunnel.axis === 'ew' ? tunnel.endX : tunnel.endZ;
  return { minAlong: Math.min(a, b), maxAlong: Math.max(a, b) };
}

function isInsideAnyMegastructure(
  x: number,
  z: number,
  megas?: ReadonlyArray<MegastructureMeta>,
): boolean {
  if (!megas) return false;
  for (let i = 0; i < megas.length; i++) {
    const m = megas[i]!;
    const dx = x - m.center[0];
    const dz = z - m.center[2];
    if (dx * dx + dz * dz <= m.radius * m.radius) {
      return true;
    }
  }
  return false;
}

/**
 * Autonomous 4-Form AI Pilot simulation engine (`0..6` deterministic pilots, IDs `10000..10005`).
 * Runs locally on Solo & Multiplayer Host, driving dynamic 4-form morphing with `2.4s` hysteresis,
 * Mountain Bore Tunnel vault safety, Emerald Elastic Bumper slingshots, Match Mode goals,
 * `45s` Escort Wingman formations, and zero-teleport Host Migration hydration.
 */
export class AiPilotSystem {
  private readonly pilots = new Map<number, AiPilotState>();
  private readonly losFrom = new THREE.Vector3();
  private readonly losTo = new THREE.Vector3();
  private readonly tmpMovePos = new THREE.Vector3();
  private readonly tmpMoveDelta = new THREE.Vector3();
  private readonly tmpMoveVel = new THREE.Vector3();
  private readonly tmpMoveRes: MoveEntityResult = createMoveEntityResult();
  private seed: number;

  constructor(seed = 1337) {
    this.seed = seed;
  }

  getPilotCount(): number {
    return this.pilots.size;
  }

  getPilot(pilotId: number): AiPilotState | undefined {
    return this.pilots.get(pilotId);
  }

  getActivePilots(): AiPilotState[] {
    return Array.from(this.pilots.values()).sort((a, b) => a.pilotId - b.pilotId);
  }

  /**
   * Resizes the active AI pilot roster deterministically (`0..6`) using `AI_PILOT_ROSTER`.
   * Preserves already-active pilots when scaling count up or down.
   */
  setPilotCount(
    count: number,
    spawnAnchor: { readonly x: number; readonly y?: number; readonly z: number } = { x: 0, z: 24 },
    seed = this.seed,
  ): AiPilotState[] {
    const clamped = Math.max(0, Math.min(MAX_AI_PILOTS, Math.floor(count)));
    return this.applyCoalitionBackfill(AI_PILOT_ROSTER.slice(0, clamped), spawnAnchor, seed);
  }

  /**
   * Synchronizes active AI commanders to an exact balanced Coalition backfill plan
   * (`auto_balance`, `full_war`, `skirmish`, or `humans_only`). Preserves live positions
   * for pilots whose `pilotId` and `factionId` remain unchanged.
   */
  applyCoalitionBackfill(
    roster: readonly CoalitionAiCommanderSpec[],
    spawnAnchor: { readonly x: number; readonly y?: number; readonly z: number } = { x: 0, z: 24 },
    seed = this.seed,
  ): AiPilotState[] {
    this.seed = seed;
    const capped = roster.slice(0, MAX_AI_PILOTS);
    const desiredIds = new Set<number>();

    for (let i = 0; i < capped.length; i++) {
      const entry = capped[i]!;
      desiredIds.add(entry.pilotId);
      const existing = this.pilots.get(entry.pilotId);
      if (existing && existing.factionId === entry.factionId && existing.name === entry.name) {
        continue;
      }

      const angle = (i / Math.max(1, capped.length)) * Math.PI * 2 + 0.45;
      const ringRadius = 16 + (i % 2) * 8;
      const sx = existing ? existing.x : spawnAnchor.x + Math.cos(angle) * ringRadius;
      const sz = existing ? existing.z : spawnAnchor.z + Math.sin(angle) * ringRadius;
      const sy = existing
        ? existing.y
        : spawnAnchor.y !== undefined
          ? spawnAnchor.y
          : groundYAt(sx, sz, this.seed) + 1.1;

      this.pilots.set(
        entry.pilotId,
        this.createPilotRuntimeState({
          pilotId: entry.pilotId,
          rosterIndex: i,
          name: entry.name,
          factionId: entry.factionId,
          preferredFormId: entry.preferredFormId,
          activeFormId: entry.preferredFormId,
          x: sx,
          y: sy,
          z: sz,
          yaw: existing ? existing.yaw : 0,
          boosting: false,
          hasCrown: false,
          fireCooldownSec: 0.4 + i * 0.15,
          wingmanOwnerId: null,
          wingmanRemainingSec: 0,
        }),
      );
    }

    for (const id of Array.from(this.pilots.keys())) {
      if (!desiredIds.has(id)) {
        this.pilots.delete(id);
      }
    }

    return this.getActivePilots();
  }

  /**
   * Repositions ALL active AI pilots onto clean, open highway/plaza starting-grid slots
   * around `anchor` facing `yaw` — explicitly verified outside Mountain Bore Tunnels and chasms.
   */
  restagePilots(
    anchor: { readonly x: number; readonly z: number },
    yaw: number,
    seed = this.seed,
    sampleGroundY?: (x: number, z: number) => number,
  ): void {
    this.seed = seed;
    const fwdX = -Math.sin(yaw);
    const fwdZ = -Math.cos(yaw);
    const rightX = Math.cos(yaw);
    const rightZ = -Math.sin(yaw);

    const active = this.getActivePilots();
    for (let i = 0; i < active.length; i++) {
      const pilot = active[i]!;
      const gridOff = RESTAGE_GRID_OFFSETS[i % RESTAGE_GRID_OFFSETS.length]!;
      let px = anchor.x + rightX * gridOff[0] + fwdX * gridOff[1];
      let pz = anchor.z + rightZ * gridOff[0] + fwdZ * gridOff[1];

      if (!isOpenAiSpawnPoint(px, pz, seed)) {
        // Search clean radial fallbacks around the anchor until clear of tunnels & chasms
        let found = false;
        for (let step = 0; step < 12 && !found; step++) {
          const ang = yaw + (step * Math.PI) / 6;
          const dist = 16 + (i % 3) * 10 + Math.floor(step / 6) * 14;
          const cx = anchor.x - Math.sin(ang) * dist;
          const cz = anchor.z - Math.cos(ang) * dist;
          if (isOpenAiSpawnPoint(cx, cz, seed)) {
            px = cx;
            pz = cz;
            found = true;
          }
        }
      }

      const gy = groundYAt(px, pz, seed, sampleGroundY);
      const formId = pilot.preferredFormId;
      const altOffset = formId === 'delta_wing' ? 11.5 : formId === 'hover_prism' ? 3.2 : 1.05;

      this.respawnPilotAt(pilot.pilotId, px, gy + altOffset, pz, yaw);
      pilot.wingmanOwnerId = null;
      pilot.wingmanRemainingSec = 0;
    }
  }

  /** Returns the canonical vitality snapshot for an AI pilot (or `null` if unknown). */
  getPilotHealth(pilotId: number): AiPilotHealthSnapshot | null {
    const pilot = this.pilots.get(pilotId);
    if (!pilot) return null;
    return {
      hp: pilot.hp,
      maxHp: pilot.maxHp,
      shield: pilot.shield,
      maxShield: pilot.maxShield,
      derezzed: pilot.derezzed,
      eliminated: pilot.eliminated,
    };
  }

  /**
   * Canonical AI pilot damage entrypoint:
   * - Ignores hits while already `derezzed` or `eliminated`.
   * - Absorbs damage into faction Harmonic Shield first (resetting shield regen delay via `notifyUnderFire`),
   *   then applies remaining damage to hull `hp` and updates `integrityPct` (unlocking `< 55` defensive morphs).
   * - On lethal damage (`hp <= 0`), marks `derezzed = true` and schedules respawn (or permanent elimination).
   */
  applyPilotDamage(
    pilotId: number,
    rawDamage: number,
    opts?: AiPilotDamageOptions,
  ): AiPilotDamageResult | null {
    const pilot = this.pilots.get(pilotId);
    if (!pilot || pilot.derezzed || pilot.eliminated) return null;

    const dmg = Math.max(0, Number.isFinite(rawDamage) ? rawDamage : 0);
    this.notifyUnderFire(pilotId, opts?.attackerId ?? null, 4.0);

    const shieldAbsorbed = Math.min(pilot.shield, dmg);
    pilot.shield = Math.max(0, pilot.shield - shieldAbsorbed);
    const hullIncoming = Math.max(0, dmg - shieldAbsorbed);
    const prevHp = pilot.hp;
    pilot.hp = Math.max(0, pilot.hp - hullIncoming);
    const hullDamage = prevHp - pilot.hp;
    pilot.integrityPct =
      pilot.hp <= 0
        ? 0
        : Math.max(1, Math.min(100, Math.round((pilot.hp / Math.max(1, pilot.maxHp)) * 100)));

    const deathPos = new THREE.Vector3(pilot.x, pilot.y, pilot.z);
    const killed = pilot.hp <= 0;
    if (killed) {
      this.zeroDeadPilotState(pilot);
      if (opts?.eliminated) {
        pilot.eliminated = true;
        pilot.respawnTimerSec = 0;
        pilot.pendingRespawn = false;
      } else {
        const delay = opts?.respawnDelaySec ?? AI_PILOT_DEFAULT_RESPAWN_DELAY_SEC;
        pilot.respawnTimerSec = Math.max(
          0.05,
          Number.isFinite(delay) ? delay : AI_PILOT_DEFAULT_RESPAWN_DELAY_SEC,
        );
        pilot.pendingRespawn = true;
      }
    }

    return {
      appliedDamage: dmg,
      shieldAbsorbed,
      hullDamage,
      hp: pilot.hp,
      maxHp: pilot.maxHp,
      killed,
      position: deathPos,
      factionId: pilot.factionId,
      callsign: pilot.name,
    };
  }

  /** Permanently eliminates an AI pilot (e.g. `0` lives in Stock Tournament) so it stays hidden and never respawns. */
  markPilotEliminated(pilotId: number): boolean {
    const pilot = this.pilots.get(pilotId);
    if (!pilot) return false;
    this.zeroDeadPilotState(pilot);
    pilot.eliminated = true;
    pilot.respawnTimerSec = 0;
    pilot.pendingRespawn = false;
    return true;
  }

  private zeroDeadPilotState(pilot: AiPilotState): void {
    pilot.hp = 0;
    pilot.shield = 0;
    pilot.integrityPct = 0;
    pilot.derezzed = true;
    pilot.vx = 0;
    pilot.vy = 0;
    pilot.vz = 0;
    pilot.boosting = false;
    pilot.firingBeam = false;
    pilot.abyssSlingshotActive = false;
    pilot.carryingFlag = false;
    pilot.underFireTimer = 0;
    pilot.lastAttackerId = null;
    pilot.trackedTargetId = null;
    pilot.targetTrackSec = 0;
  }

  /** Respawns an AI pilot cleanly at `(x, y, z, yaw)` with full hull HP, full Harmonic Shield, and cleared timers. */
  respawnPilotAt(
    pilotId: number,
    x: number,
    y: number,
    z: number,
    yaw?: number,
  ): boolean {
    const pilot = this.pilots.get(pilotId);
    if (!pilot) return false;
    const formId = pilot.preferredFormId;
    const fv = getFactionVehicle(pilot.factionId, formId);
    pilot.activeFormId = formId;
    pilot.x = x;
    pilot.y = y;
    pilot.z = z;
    pilot.vx = 0;
    pilot.vy = 0;
    pilot.vz = 0;
    if (yaw !== undefined && Number.isFinite(yaw)) {
      pilot.yaw = yaw;
      pilot.aimYaw = yaw;
    }
    pilot.pitchAngle = 0;
    pilot.bankAngle = 0;
    pilot.grounded = formId === 'cycle' || formId === 'siege_monolith';
    pilot.boosting = false;
    pilot.firingBeam = false;
    pilot.abyssSlingshotActive = false;
    pilot.hp = pilot.maxHp;
    pilot.shield = fv.maxShield;
    pilot.maxShield = fv.maxShield;
    pilot.shieldRegenDelaySec = 0;
    pilot.integrityPct = 100;
    pilot.derezzed = false;
    pilot.eliminated = false;
    pilot.respawnTimerSec = 0;
    pilot.pendingRespawn = false;
    pilot.inTunnel = false;
    pilot.activeTunnelId = null;
    pilot.tunnelExitDir = 0;
    pilot.bumperSlingshotSec = 0;
    pilot.morphCooldownSec = 0;
    pilot.underFireTimer = 0;
    pilot.lastAttackerId = null;
    pilot.watchdogAnchorX = x;
    pilot.watchdogAnchorZ = z;
    pilot.watchdogElapsedSec = 0;
    pilot.watchdogBreakoutSec = 0;
    pilot.watchdogTargetX = x;
    pilot.watchdogTargetZ = z;
    pilot.obstacleAvoidSec = 0;
    pilot.obstacleAvoidDir = 0;
    pilot.trackedTargetId = null;
    pilot.targetTrackSec = 0;
    return true;
  }

  /** Assigns an AI pilot to escort `ownerId` in rear-flank echelon formation for `durationSec` (default 45s). */
  assignWingman(
    pilotId: number,
    ownerId: number,
    durationSec = AI_WINGMAN_DEFAULT_DURATION_SEC,
  ): boolean {
    const pilot = this.pilots.get(pilotId);
    if (!pilot || ownerId === pilotId || pilot.derezzed || pilot.eliminated) return false;
    pilot.wingmanOwnerId = ownerId;
    pilot.wingmanRemainingSec = Math.max(1, durationSec);
    return true;
  }

  /** Releases an AI pilot from wingman escort duty. */
  clearWingman(pilotId: number): boolean {
    const pilot = this.pilots.get(pilotId);
    if (!pilot) return false;
    pilot.wingmanOwnerId = null;
    pilot.wingmanRemainingSec = 0;
    return true;
  }

  /** Alerts an AI pilot that it is under fire (triggers `siege_monolith` defense when holding/guarding Prism Crown). */
  notifyUnderFire(pilotId: number, attackerId: number | null, durationSec = 4.0): void {
    const pilot = this.pilots.get(pilotId);
    if (!pilot || pilot.derezzed || pilot.eliminated) return;
    if (attackerId !== null && attackerId === pilot.wingmanOwnerId) return;
    pilot.underFireTimer = Math.max(pilot.underFireTimer, durationSec);
    pilot.lastAttackerId = attackerId;
    const fv = getFactionVehicle(pilot.factionId, pilot.activeFormId);
    if (fv.maxShield > 0) {
      pilot.shieldRegenDelaySec = Math.max(pilot.shieldRegenDelaySec, fv.shieldRegenDelaySec);
    }
  }

  /** Converts an AI pilot's live state into a 44-byte-compatible `PosePacket`. */
  toPosePacket(pilot: AiPilotState): PosePacket {
    return {
      formId: pilot.activeFormId,
      boosting: pilot.boosting || pilot.bumperSlingshotSec > 0,
      grounded: pilot.grounded,
      firingBeam: pilot.firingBeam,
      abyssSlingshotActive: pilot.abyssSlingshotActive,
      isGameOver: pilot.derezzed || pilot.eliminated,
      hasCrown: pilot.hasCrown,
      isWingman: pilot.wingmanOwnerId !== null && pilot.wingmanRemainingSec > 0,
      carryingFlag: pilot.carryingFlag,
      integrityPct: pilot.integrityPct,
      x: pilot.x,
      y: pilot.y,
      z: pilot.z,
      vx: pilot.vx,
      vy: pilot.vy,
      vz: pilot.vz,
      yaw: pilot.yaw,
      pitchAngle: pilot.pitchAngle,
      bankAngle: pilot.bankAngle,
      aimYaw: pilot.aimYaw,
    };
  }

  /** Returns batched binary entries ready for `GlowNetSession.sendAiPoseBatch` & `RemotePlayerManager.setDirectLocalPose`. */
  getAiPoseBatchEntries(): AiPoseBatchEntry[] {
    return this.getActivePilots().map((pilot) => ({
      pilotId: pilot.pilotId,
      pose: this.toPosePacket(pilot),
    }));
  }

  /** Returns `MatchPilotInput` descriptors so `MatchModeController` evaluates AI pilots identically to humans. */
  getMatchPilotInputs(): MatchPilotInput[] {
    return this.getActivePilots().map((p) => ({
      pilotId: p.pilotId,
      name: p.name,
      isAi: true,
      x: p.x,
      y: p.y,
      z: p.z,
      speed: Math.hypot(p.vx, p.vy, p.vz),
      formId: p.activeFormId,
      factionId: p.factionId,
      alive: !p.derezzed && !p.eliminated,
    }));
  }

  /** Exports serializable metadata for snapshots & seamless Host Migration. */
  exportMeta(): SerializedAiPilotMeta[] {
    return this.getActivePilots().map((p) => ({
      pilotId: p.pilotId,
      name: p.name,
      factionId: p.factionId,
      preferredFormId: p.preferredFormId,
      activeFormId: p.activeFormId,
      wingmanOwnerId: p.wingmanOwnerId,
      wingmanRemainingSec: Math.round(p.wingmanRemainingSec * 100) / 100,
      hasCrown: p.hasCrown,
      carryingFlag: p.carryingFlag,
    }));
  }

  /**
   * Hydrates local AI simulation state from replicated `RemotePlayerManager` slots during
   * Host Migration so a newly promoted Host takes over all AI pilots at **zero teleport**.
   */
  hydrateFromRemoteSlots(
    metaList: readonly SerializedAiPilotMeta[],
    remoteManager: RemotePlayerManager,
  ): number {
    this.pilots.clear();
    let hydrated = 0;

    for (const meta of metaList) {
      const rosterIdx = Math.max(
        0,
        AI_PILOT_ROSTER.findIndex((r) => r.pilotId === meta.pilotId),
      );
      const slotState = remoteManager.getRemotePlayerState(meta.pilotId);
      const px = slotState ? slotState.position.x : 0;
      const py = slotState ? slotState.position.y : 6;
      const pz = slotState ? slotState.position.z : 24 + rosterIdx * 6;
      const yaw = slotState ? slotState.yaw : 0;
      const activeFormId = slotState ? slotState.formId : meta.activeFormId;
      const hasCrown = slotState ? slotState.hasCrown : Boolean(meta.hasCrown);
      const carryingFlag = Boolean(meta.carryingFlag);

      this.pilots.set(
        meta.pilotId,
        this.createPilotRuntimeState({
          pilotId: meta.pilotId,
          rosterIndex: rosterIdx,
          name: meta.name,
          factionId: meta.factionId,
          preferredFormId: meta.preferredFormId,
          activeFormId,
          x: px,
          y: py,
          z: pz,
          yaw,
          boosting: slotState ? slotState.boosting : false,
          hasCrown,
          carryingFlag,
          fireCooldownSec: 0.5,
          wingmanOwnerId: meta.wingmanOwnerId,
          wingmanRemainingSec: Math.max(0, meta.wingmanRemainingSec),
        }),
      );
      hydrated++;
    }

    return hydrated;
  }

  private createPilotRuntimeState(init: {
    pilotId: number;
    rosterIndex: number;
    name: string;
    factionId: FactionId;
    preferredFormId: PlayerFormId;
    activeFormId: PlayerFormId;
    x: number;
    y: number;
    z: number;
    yaw: number;
    boosting: boolean;
    hasCrown: boolean;
    carryingFlag?: boolean;
    fireCooldownSec: number;
    wingmanOwnerId: number | null;
    wingmanRemainingSec: number;
  }): AiPilotState {
    const fv = getFactionVehicle(init.factionId, init.activeFormId);
    return {
      pilotId: init.pilotId,
      rosterIndex: init.rosterIndex,
      name: init.name,
      factionId: init.factionId,
      preferredFormId: init.preferredFormId,
      activeFormId: init.activeFormId,
      x: init.x,
      y: init.y,
      z: init.z,
      vx: 0,
      vy: 0,
      vz: 0,
      yaw: init.yaw,
      aimYaw: init.yaw,
      pitchAngle: 0,
      bankAngle: 0,
      grounded: init.activeFormId !== 'delta_wing',
      boosting: init.boosting,
      firingBeam: false,
      abyssSlingshotActive: false,
      hp: AI_PILOT_DEFAULT_MAX_HP,
      maxHp: AI_PILOT_DEFAULT_MAX_HP,
      integrityPct: 100,
      shield: fv.maxShield,
      maxShield: fv.maxShield,
      shieldRegenDelaySec: 0,
      derezzed: false,
      respawnTimerSec: 0,
      pendingRespawn: false,
      hasCrown: init.hasCrown,
      carryingFlag: Boolean(init.carryingFlag),
      eliminated: false,
      inTunnel: false,
      activeTunnelId: null,
      tunnelExitDir: 0,
      morphCooldownSec: 0,
      bumperSlingshotSec: 0,
      bumperCooldownSec: 0,
      underFireTimer: 0,
      lastAttackerId: null,
      fireCooldownSec: init.fireCooldownSec,
      wingmanOwnerId: init.wingmanOwnerId,
      wingmanRemainingSec: init.wingmanRemainingSec,
      patrolPhase: init.rosterIndex,
      goalKind: 'patrol',
      watchdogAnchorX: init.x,
      watchdogAnchorZ: init.z,
      watchdogElapsedSec: 0,
      watchdogBreakoutSec: 0,
      watchdogTargetX: init.x,
      watchdogTargetZ: init.z,
      obstacleAvoidSec: 0,
      obstacleAvoidDir: 0,
      trackedTargetId: null,
      targetTrackSec: 0,
      shotSeq: 0,
    };
  }

  /** Steps all active AI pilots: goals, dynamic 4-form morphing, tunnel safety, bumper slingshots, and combat. */
  update(dt: number, ctx: AiUpdateContext): AiPilotFrameEvents {
    const safeDt = clampScalar(dt, 0, 0.1);
    const events: AiPilotFrameEvents = {
      morphs: [],
      weaponFires: [],
      bumperHits: [],
      pilotHits: [],
    };
    if (safeDt <= 0 || this.pilots.size === 0) return events;

    this.seed = ctx.seed;

    const ctf = ctx.matchState?.war.ctf ?? null;
    const tournament = ctx.matchState?.war.tournament ?? null;
    const eliminatedIds = new Set<number>();
    if (tournament) {
      for (const stock of tournament.stocks) {
        if (stock.eliminated) eliminatedIds.add(stock.pilotId);
      }
    }
    const carrierIds = new Set<number>();
    if (ctf) {
      if (ctf.flags.harmonic_pact.status === 'carried' && ctf.flags.harmonic_pact.carrierPilotId !== null) {
        carrierIds.add(ctf.flags.harmonic_pact.carrierPilotId);
      }
      if (ctf.flags.iron_concord.status === 'carried' && ctf.flags.iron_concord.carrierPilotId !== null) {
        carrierIds.add(ctf.flags.iron_concord.carrierPilotId);
      }
    }

    const activePilots = this.getActivePilots();
    for (const p of activePilots) {
      p.carryingFlag = !p.derezzed && !p.eliminated && carrierIds.has(p.pilotId);
      if (eliminatedIds.has(p.pilotId)) {
        this.markPilotEliminated(p.pilotId);
      }
    }

    const allPilots: AiWorldPilotTarget[] = [
      ...(ctx.humanPilots ?? []).map((hp) => ({
        ...hp,
        alive: hp.alive !== false && !eliminatedIds.has(hp.pilotId),
        carryingFlag: hp.carryingFlag || carrierIds.has(hp.pilotId),
      })),
      ...activePilots.map((p) => ({
        pilotId: p.pilotId,
        name: p.name,
        isAi: true,
        x: p.x,
        y: p.y,
        z: p.z,
        vx: p.vx,
        vz: p.vz,
        yaw: p.yaw,
        formId: p.activeFormId,
        factionId: p.factionId,
        hasCrown: false,
        alive: !p.derezzed && !p.eliminated,
        carryingFlag: p.carryingFlag,
      })),
    ];

    for (const pilot of activePilots) {
      pilot.hasCrown = false;
      if (pilot.eliminated) {
        pilot.derezzed = true;
        pilot.pendingRespawn = false;
        pilot.respawnTimerSec = 0;
        pilot.vx = 0;
        pilot.vy = 0;
        pilot.vz = 0;
        pilot.boosting = false;
        pilot.firingBeam = false;
        pilot.carryingFlag = false;
        continue;
      }

      if (pilot.derezzed) {
        pilot.vx = 0;
        pilot.vy = 0;
        pilot.vz = 0;
        pilot.boosting = false;
        pilot.firingBeam = false;
        pilot.carryingFlag = false;
        pilot.respawnTimerSec = Math.max(0, pilot.respawnTimerSec - safeDt);
        if (pilot.respawnTimerSec <= 0) {
          const resolved = ctx.resolveAiRespawnPose?.(pilot);
          if (resolved) {
            this.respawnPilotAt(pilot.pilotId, resolved.x, resolved.y, resolved.z, resolved.yaw);
          } else {
            const gy = groundYAt(pilot.x, pilot.z, ctx.seed, ctx.sampleGroundY);
            const altOffset =
              pilot.preferredFormId === 'delta_wing'
                ? 11.5
                : pilot.preferredFormId === 'hover_prism'
                  ? 3.2
                  : 1.05;
            this.respawnPilotAt(pilot.pilotId, pilot.x, gy + altOffset, pilot.z, pilot.yaw);
          }
        }
        continue;
      }

      if (pilot.morphCooldownSec > 0) {
        pilot.morphCooldownSec = Math.max(0, pilot.morphCooldownSec - safeDt);
      }
      if (pilot.bumperSlingshotSec > 0) {
        pilot.bumperSlingshotSec = Math.max(0, pilot.bumperSlingshotSec - safeDt);
      }
      if (pilot.bumperCooldownSec > 0) {
        pilot.bumperCooldownSec = Math.max(0, pilot.bumperCooldownSec - safeDt);
      }
      if (pilot.underFireTimer > 0) {
        pilot.underFireTimer = Math.max(0, pilot.underFireTimer - safeDt);
        if (pilot.underFireTimer === 0) {
          pilot.lastAttackerId = null;
        }
      }
      if (pilot.fireCooldownSec > 0) {
        pilot.fireCooldownSec = Math.max(0, pilot.fireCooldownSec - safeDt);
      }
      if (pilot.obstacleAvoidSec > 0) {
        pilot.obstacleAvoidSec = Math.max(0, pilot.obstacleAvoidSec - safeDt);
        if (pilot.obstacleAvoidSec === 0) {
          pilot.obstacleAvoidDir = 0;
        }
      }
      if (pilot.wingmanOwnerId !== null) {
        pilot.wingmanRemainingSec = Math.max(0, pilot.wingmanRemainingSec - safeDt);
        if (pilot.wingmanRemainingSec <= 0) {
          pilot.wingmanOwnerId = null;
        }
      }

      // Regenerate faction Harmonic Shield smoothly when out of combat
      const activeVehicle = getFactionVehicle(pilot.factionId, pilot.activeFormId);
      if (pilot.maxShield !== activeVehicle.maxShield) {
        const prevMax = pilot.maxShield;
        pilot.maxShield = activeVehicle.maxShield;
        pilot.shield =
          prevMax > 0 && activeVehicle.maxShield > 0
            ? clampScalar((pilot.shield / prevMax) * activeVehicle.maxShield, 0, activeVehicle.maxShield)
            : activeVehicle.maxShield;
      }
      if (activeVehicle.maxShield > 0) {
        if (pilot.shieldRegenDelaySec > 0) {
          pilot.shieldRegenDelaySec = Math.max(0, pilot.shieldRegenDelaySec - safeDt);
        } else if (pilot.shield < activeVehicle.maxShield) {
          pilot.shield = Math.min(
            activeVehicle.maxShield,
            pilot.shield + activeVehicle.shieldRegenPerSec * safeDt,
          );
        }
      }

      const tunnels = resolveTunnelsNear(pilot.x, pilot.z, ctx.seed, ctx.tunnels);
      const activeTunnel = findContainingTunnel(pilot.x, pilot.y, pilot.z, tunnels, ctx.seed);
      pilot.inTunnel = activeTunnel !== null;

      // Release locked tunnel exit direction only after cleanly clearing past the exit portal (>10m)
      let lockedTunnel: MountainTunnelSpec | null = activeTunnel;
      if (!activeTunnel && pilot.activeTunnelId !== null) {
        const prevTunnel = tunnels.find((t) => t.id === pilot.activeTunnelId) ?? null;
        if (!prevTunnel) {
          pilot.activeTunnelId = null;
          pilot.tunnelExitDir = 0;
        } else {
          const along = prevTunnel.axis === 'ew' ? pilot.x : pilot.z;
          const { minAlong, maxAlong } = tunnelAlongBounds(prevTunnel);
          if (along < minAlong - 10 || along > maxAlong + 10) {
            pilot.activeTunnelId = null;
            pilot.tunnelExitDir = 0;
          } else {
            lockedTunnel = prevTunnel;
          }
        }
      }

      const overAbyss =
        isChasmAt(pilot.x, pilot.z, ctx.seed) || pilot.y < ABYSS_Y + 26;
      const insideMega = isInsideAnyMegastructure(pilot.x, pilot.z, ctx.megastructures);
      const wingmanOwner =
        pilot.wingmanOwnerId !== null
          ? (allPilots.find((p) => p.pilotId === pilot.wingmanOwnerId) ?? null)
          : null;

      // 1. Select mode-aware / wingman / bumper-seeking goal
      const goal = this.selectGoal(pilot, ctx, allPilots, wingmanOwner);
      pilot.goalKind = goal.kind;

      // Lock committed tunnel exit portal once upon entering a tunnel (NEVER flip 180° mid-bore!)
      if (activeTunnel && (pilot.activeTunnelId !== activeTunnel.id || pilot.tunnelExitDir === 0)) {
        pilot.activeTunnelId = activeTunnel.id;
        pilot.tunnelExitDir = chooseTunnelExitDir(activeTunnel, goal, pilot.yaw);
      }

      // 2. Dynamic 4-Form morph decision with strict 2.4s hysteresis (except emergency abyss recovery)
      const desiredForm = this.selectDesiredForm(
        pilot,
        goal,
        ctx,
        overAbyss,
        insideMega,
        wingmanOwner,
      );
      const isEmergencyAbyss = overAbyss && desiredForm === 'delta_wing';
      const isTunnelSafety = pilot.inTunnel && pilot.activeFormId !== 'cycle';

      if (
        desiredForm !== pilot.activeFormId &&
        (isEmergencyAbyss || isTunnelSafety || pilot.morphCooldownSec <= 0)
      ) {
        const prevForm = pilot.activeFormId;
        pilot.activeFormId = desiredForm;
        pilot.morphCooldownSec = AI_MORPH_HYSTERESIS_SEC;
        pilot.abyssSlingshotActive = isEmergencyAbyss;
        events.morphs.push({
          pilotId: pilot.pilotId,
          fromFormId: prevForm,
          toFormId: desiredForm,
          pos: [pilot.x, pilot.y, pilot.z],
        });
      } else {
        pilot.abyssSlingshotActive = overAbyss && pilot.activeFormId === 'delta_wing';
      }

      // 3. Kinematic integration, canonical moveEntity solid collision, tunnel bore guidance & watchdog
      this.stepKinematics(pilot, goal, safeDt, ctx, tunnels, activeTunnel, lockedTunnel, events);

      // 4. LOS-gated combat, realistic accuracy, structure sieges & wingman firing
      this.stepCombat(pilot, goal, safeDt, ctx, allPilots, wingmanOwner, events);
    }

    return events;
  }

  private selectGoal(
    pilot: AiPilotState,
    ctx: AiUpdateContext,
    allPilots: ReadonlyArray<AiWorldPilotTarget>,
    wingmanOwner: AiWorldPilotTarget | null,
  ): AiGoal {
    const war = ctx.matchState?.war;
    const combatRule = war?.rules.combatRule ?? 'coalition_pvp';
    const campaignStyle = war?.rules.campaignStyle ?? 'grid_war';
    const arenaHalfExtent = war?.arenaHalfExtent ?? 1600;
    const isCompetitive = isCompetitiveArenaMode(campaignStyle);

    // Priority 1: Active Escort Wingman echelon formation around owner
    if (wingmanOwner && pilot.wingmanRemainingSec > 0) {
      const side = pilot.rosterIndex % 2 === 0 ? -1 : 1;
      const sinY = Math.sin(wingmanOwner.yaw);
      const cosY = Math.cos(wingmanOwner.yaw);
      const rearDist = 14;
      const flankDist = 11 * side;
      const gx = wingmanOwner.x + sinY * rearDist + cosY * flankDist;
      const gz = wingmanOwner.z + cosY * rearDist - sinY * flankDist;
      return {
        kind: 'wingman_escort',
        x: gx,
        y: wingmanOwner.y,
        z: gz,
      };
    }

    // Priority 1B: Capture the Flag — return enemy flag, hunt enemy carrier, guard dropped own flag, or pursue enemy flag
    if (war && ctx.matchState?.phase === 'active' && campaignStyle === 'capture_the_flag' && war.ctf) {
      const myCoalition = getCoalitionForFaction(pilot.factionId);
      const enemyCoalition = myCoalition === 'harmonic_pact' ? 'iron_concord' : 'harmonic_pact';
      const myFlag = war.ctf.flags[myCoalition];
      const enemyFlag = war.ctf.flags[enemyCoalition];

      // (a) Carrying enemy flag -> sprint home to our stand!
      if (pilot.carryingFlag || enemyFlag.carrierPilotId === pilot.pilotId) {
        const sy = groundYAt(myFlag.standX, myFlag.standZ, ctx.seed, ctx.sampleGroundY) + 1.4;
        return {
          kind: 'ctf_return',
          x: myFlag.standX,
          y: sy,
          z: myFlag.standZ,
        };
      }

      // (b) Our flag is being carried by an enemy -> intercept the carrier!
      if (myFlag.status === 'carried' && myFlag.carrierPilotId !== null) {
        const carrier = allPilots.find((p) => p.pilotId === myFlag.carrierPilotId && p.alive !== false);
        const cx = carrier ? carrier.x : myFlag.x;
        const cz = carrier ? carrier.z : myFlag.z;
        const cy = carrier ? carrier.y : myFlag.y;
        const distToCarrier = Math.hypot(cx - pilot.x, cz - pilot.z);
        const distToEnemyFlag = Math.hypot(enemyFlag.x - pilot.x, enemyFlag.z - pilot.z);
        if (pilot.rosterIndex % 2 === 1 || distToCarrier <= distToEnemyFlag * 1.15) {
          return {
            kind: 'ctf_hunt_carrier',
            x: cx,
            y: cy,
            z: cz,
            targetPilotId: myFlag.carrierPilotId,
          };
        }
      }

      // (c) Our flag is dropped on the field (cannot be touch-returned by friendlies!) -> defender guards it
      if (myFlag.status === 'dropped' && pilot.rosterIndex % 2 === 1) {
        const orbitAng = pilot.patrolPhase * 1.3 + 0.6;
        const gx = clampScalar(myFlag.x + Math.cos(orbitAng) * 18, -(arenaHalfExtent - 34), arenaHalfExtent - 34);
        const gz = clampScalar(myFlag.z + Math.sin(orbitAng) * 18, -(arenaHalfExtent - 34), arenaHalfExtent - 34);
        const gy = groundYAt(gx, gz, ctx.seed, ctx.sampleGroundY) + 1.4;
        return {
          kind: 'ctf_guard_flag',
          x: gx,
          y: gy,
          z: gz,
        };
      }

      // (d) Enemy flag is already carried by a teammate -> escort them home
      if (enemyFlag.status === 'carried' && enemyFlag.carrierPilotId !== null) {
        const mate = allPilots.find((p) => p.pilotId === enemyFlag.carrierPilotId && p.alive !== false);
        if (mate) {
          return {
            kind: 'ctf_pursue_flag',
            x: mate.x,
            y: mate.y,
            z: mate.z,
            targetPilotId: mate.pilotId,
          };
        }
      }

      // (e) Pursue enemy flag (either at enemy stand or dropped on the field!)
      const ey = groundYAt(enemyFlag.x, enemyFlag.z, ctx.seed, ctx.sampleGroundY) + 1.4;
      return {
        kind: 'ctf_pursue_flag',
        x: enemyFlag.x,
        y: ey,
        z: enemyFlag.z,
      };
    }

    // Priority 1C: Stock Tournament (FFA or 2v2 Teams) -> actively hunt nearest alive opponent inside arena
    if (war && ctx.matchState?.phase === 'active' && campaignStyle === 'stock_tournament') {
      let bestTarget: AiWorldPilotTarget | null = null;
      let bestDistSq = Infinity;
      for (const other of allPilots) {
        if (other.pilotId === pilot.pilotId || other.alive === false) continue;
        if (!other.factionId) continue;
        if (
          !canPilotDamagePilot(
            { pilotId: pilot.pilotId, isAi: true, factionId: pilot.factionId },
            { pilotId: other.pilotId, isAi: other.isAi, factionId: other.factionId },
            combatRule,
          )
        ) {
          continue;
        }
        const dx = other.x - pilot.x;
        const dz = other.z - pilot.z;
        const d2 = dx * dx + dz * dz;
        if (d2 < bestDistSq) {
          bestDistSq = d2;
          bestTarget = other;
        }
      }
      if (bestTarget) {
        return {
          kind: 'tournament_hunt',
          x: clampScalar(bestTarget.x, -(arenaHalfExtent - 30), arenaHalfExtent - 30),
          y: bestTarget.y,
          z: clampScalar(bestTarget.z, -(arenaHalfExtent - 30), arenaHalfExtent - 30),
          targetPilotId: bestTarget.pilotId,
        };
      }
    }

    // Priority 2: Active Nexus Conduit Surge in Citadel Assault (Phase 2 central objective)
    if (war && ctx.matchState?.phase === 'active' && war.nexusSurge.active) {
      const sy = groundYAt(war.nexusSurge.x, war.nexusSurge.z, ctx.seed, ctx.sampleGroundY) + 1.5;
      return {
        kind: 'nexus_surge',
        x: war.nexusSurge.x,
        y: sy,
        z: war.nexusSurge.z,
      };
    }

    // Priority 3: Coalition Frontline — rival Relay Gate, hostile structure, or enemy Border Checkpoint
    if (war && ctx.matchState?.phase === 'active' && !isCompetitive) {
      let bestGate: RelayGateSnapshot | null = null;
      let bestGateDistSq = Infinity;
      for (const gate of ctx.relayGates ?? []) {
        if (!gate.live || !areFactionsHostileUnderRule(pilot.factionId, gate.factionId, combatRule)) {
          continue;
        }
        const dx = gate.position[0] - pilot.x;
        const dz = gate.position[2] - pilot.z;
        const d2 = dx * dx + dz * dz;
        if (d2 < bestGateDistSq) {
          bestGateDistSq = d2;
          bestGate = gate;
        }
      }

      let bestStruct: AiStructureTarget | null = null;
      let bestStructDistSq = Infinity;
      for (const st of ctx.structures ?? []) {
        if (!st.factionId || !areFactionsHostileUnderRule(pilot.factionId, st.factionId, combatRule)) {
          continue;
        }
        const dx = st.x - pilot.x;
        const dz = st.z - pilot.z;
        const d2 = dx * dx + dz * dz;
        if (d2 < bestStructDistSq) {
          bestStructDistSq = d2;
          bestStruct = st;
        }
      }

      let bestCp: (typeof war.checkpoints)[number] | null = null;
      let bestCpDistSq = Infinity;
      for (const cp of war.checkpoints) {
        if (!areFactionsHostileUnderRule(pilot.factionId, cp.ownerFactionId, combatRule)) continue;
        const dx = cp.x - pilot.x;
        const dz = cp.z - pilot.z;
        const d2 = dx * dx + dz * dz;
        if (d2 < bestCpDistSq) {
          bestCpDistSq = d2;
          bestCp = cp;
        }
      }

      // Engage nearby hostile Relay Gates/structures first; otherwise push the nearest enemy Border Checkpoint
      const nearbyStructThresholdSq = 180 * 180;
      if (
        bestGate &&
        bestGateDistSq <= nearbyStructThresholdSq &&
        (!bestStruct || bestGateDistSq * 0.64 <= bestStructDistSq)
      ) {
        return {
          kind: 'relay_gate',
          x: bestGate.position[0],
          y: bestGate.position[1],
          z: bestGate.position[2],
          targetStructureId: bestGate.gateId,
        };
      }
      if (bestStruct && bestStructDistSq <= nearbyStructThresholdSq) {
        return {
          kind: 'structure',
          x: bestStruct.x,
          y: bestStruct.y,
          z: bestStruct.z,
          targetStructureId: bestStruct.id,
        };
      }
      if (bestCp) {
        const cpy = groundYAt(bestCp.x, bestCp.z, ctx.seed, ctx.sampleGroundY) + 1.5;
        return {
          kind: 'border_checkpoint',
          x: bestCp.x,
          y: cpy,
          z: bestCp.z,
        };
      }
      if (bestGate) {
        return {
          kind: 'relay_gate',
          x: bestGate.position[0],
          y: bestGate.position[1],
          z: bestGate.position[2],
          targetStructureId: bestGate.gateId,
        };
      }
      if (bestStruct) {
        return {
          kind: 'structure',
          x: bestStruct.x,
          y: bestStruct.y,
          z: bestStruct.z,
          targetStructureId: bestStruct.id,
        };
      }
    }

    // Priority 4: Elastic Bumper seeking in `cycle` form (<= 95m, ±35° forward cone)
    if (
      !pilot.inTunnel &&
      pilot.activeFormId === 'cycle' &&
      pilot.bumperCooldownSec <= 0 &&
      ctx.elasticBumpers &&
      ctx.elasticBumpers.length > 0
    ) {
      const bumper = this.findSeekableElasticBumper(pilot, ctx.elasticBumpers);
      if (bumper) {
        return {
          kind: 'bumper_slingshot',
          x: bumper.center[0],
          y: bumper.center[1],
          z: bumper.center[2],
          bumper,
        };
      }
    }

    // Default: Arterial / tunnel patrol loop (clamped inside shrunk competitive arena when active)
    const patrolBound = Math.max(80, arenaHalfExtent - 65);
    const anchorIdx = Math.abs(Math.floor(pilot.patrolPhase)) % FREE_ROAM_PATROL_ANCHORS.length;
    const rawAnchor = FREE_ROAM_PATROL_ANCHORS[anchorIdx]!;
    const ax0 = clampScalar(rawAnchor[0], -patrolBound, patrolBound);
    const az0 = clampScalar(rawAnchor[1], -patrolBound, patrolBound);
    const distToAnchor = Math.hypot(ax0 - pilot.x, az0 - pilot.z);
    if (distToAnchor < 22) {
      pilot.patrolPhase = (anchorIdx + 1) % FREE_ROAM_PATROL_ANCHORS.length;
    }
    const targetAnchor =
      FREE_ROAM_PATROL_ANCHORS[Math.abs(Math.floor(pilot.patrolPhase)) % FREE_ROAM_PATROL_ANCHORS.length]!;
    const tx = clampScalar(targetAnchor[0], -patrolBound, patrolBound);
    const tz = clampScalar(targetAnchor[1], -patrolBound, patrolBound);
    const ay = groundYAt(tx, tz, ctx.seed, ctx.sampleGroundY) + 1.4;
    return {
      kind: 'patrol',
      x: tx,
      y: ay,
      z: tz,
    };
  }

  private findSeekableElasticBumper(
    pilot: AiPilotState,
    bumpers: ReadonlyArray<ElasticBumperMeta>,
  ): ElasticBumperMeta | null {
    const fwdX = -Math.sin(pilot.yaw);
    const fwdZ = -Math.cos(pilot.yaw);
    let best: ElasticBumperMeta | null = null;
    let bestDist = AI_BUMPER_SEEK_RADIUS;

    for (let i = 0; i < bumpers.length; i++) {
      const b = bumpers[i]!;
      const dx = b.center[0] - pilot.x;
      const dz = b.center[2] - pilot.z;
      const dist = Math.hypot(dx, dz);
      if (dist > bestDist || dist < 1.0) continue;
      const cosAngle = (dx * fwdX + dz * fwdZ) / dist;
      if (cosAngle >= BUMPER_COS_THRESHOLD) {
        bestDist = dist;
        best = b;
      }
    }
    return best;
  }

  private selectDesiredForm(
    pilot: AiPilotState,
    goal: AiGoal,
    ctx: AiUpdateContext,
    overAbyss: boolean,
    insideMega: boolean,
    wingmanOwner: AiWorldPilotTarget | null,
  ): PlayerFormId {
    // 1. Emergency abyss recovery -> Delta-Wing immediately
    if (overAbyss) {
      return 'delta_wing';
    }

    // 2. Strict Mountain Bore Tunnel vault safety -> Cycle only!
    if (pilot.inTunnel) {
      return 'cycle';
    }

    const horizDist = Math.hypot(goal.x - pilot.x, goal.z - pilot.z);
    const totalDist = Math.hypot(goal.x - pilot.x, goal.y - pilot.y, goal.z - pilot.z);
    const goalGroundY = groundYAt(goal.x, goal.z, ctx.seed, ctx.sampleGroundY);
    const goalAltAboveGround = goal.y - goalGroundY;

    // 2B. CTF Flag Carrier: armored Siege Monolith if heavy under fire, or agile ground/low-skim form
    if (pilot.carryingFlag) {
      if (pilot.underFireTimer > 0 && pilot.integrityPct < 55) {
        return 'siege_monolith';
      }
      return pilot.preferredFormId === 'hover_prism' ? 'hover_prism' : 'cycle';
    }

    // 3. Holding a Border Checkpoint or Nexus Conduit Surge under fire -> Siege Monolith
    if (
      (goal.kind === 'border_checkpoint' || goal.kind === 'nexus_surge') &&
      horizDist < 42 &&
      pilot.underFireTimer > 0
    ) {
      return 'siege_monolith';
    }

    // 4. Escort Wingman matches flying/hovering player form
    if (wingmanOwner && pilot.wingmanRemainingSec > 0) {
      const ownerGroundY = groundYAt(wingmanOwner.x, wingmanOwner.z, ctx.seed, ctx.sampleGroundY);
      if (wingmanOwner.formId === 'delta_wing' || wingmanOwner.y - ownerGroundY > 12) {
        return 'delta_wing';
      }
      if (wingmanOwner.formId === 'hover_prism') {
        return 'hover_prism';
      }
      return 'cycle';
    }

    // 5. Tight multi-tier megastructure interiors -> agile Hover-Prism (never jet-fly indoors!)
    if (insideMega) {
      return 'hover_prism';
    }

    // 6. Sieging rival Relay Gates (< 62m) -> Siege Monolith
    if (goal.kind === 'relay_gate' && totalDist < 62) {
      return 'siege_monolith';
    }

    // 7. Aerial objectives or long-range transit (> 150m) -> Delta-Wing
    const longRangeThreshold = isCompetitiveArenaMode(
      ctx.matchState?.war.rules.campaignStyle ?? 'grid_war',
    )
      ? 220
      : AI_LONG_RANGE_FLIGHT_DIST;
    if (
      goalAltAboveGround > AI_AERIAL_CHECKPOINT_ALT ||
      (totalDist > longRangeThreshold && goal.kind !== 'bumper_slingshot')
    ) {
      return 'delta_wing';
    }

    // 8. Hover-Prism: vertical shaft climb or precision structure slicing (18-52m)
    if (
      (goal.y - pilot.y > 7 && horizDist < 48) ||
      (goal.kind === 'structure' && totalDist >= 18 && totalDist <= 52)
    ) {
      return 'hover_prism';
    }

    // 9. Cycle: highways, elastic bumper slingshots, and fast frontline sweeps
    return 'cycle';
  }

  private stepKinematics(
    pilot: AiPilotState,
    goal: AiGoal,
    dt: number,
    ctx: AiUpdateContext,
    tunnels: readonly MountainTunnelSpec[],
    activeTunnel: MountainTunnelSpec | null,
    lockedTunnel: MountainTunnelSpec | null,
    events: AiPilotFrameEvents,
  ): void {
    const baseSpec = FORM_SPEEDS[pilot.activeFormId];
    const fv = getFactionVehicle(pilot.factionId, pilot.activeFormId);
    const war = ctx.matchState?.war;
    const diffProfile = getAiDifficultyProfile(war?.rules.aiDifficulty ?? 'standard');
    const flagSpeedMult = pilot.carryingFlag ? CTF_FLAG_CARRIER_SPEED_MULT : 1.0;
    const arenaHalfExtent = war?.arenaHalfExtent ?? 1600;
    const arenaOverheadCeilingAgl = war?.overheadCeilingAgl ?? null;
    const effectiveMaxAgl = pilot.carryingFlag
      ? Math.min(CTF_FLAG_CARRIER_MAX_AGL, arenaOverheadCeilingAgl ?? CTF_FLAG_CARRIER_MAX_AGL)
      : arenaOverheadCeilingAgl;
    const spec = {
      cruise: clampScalar(fv.cruiseSpeed * 0.92, 18, 66) * flagSpeedMult,
      boost: clampScalar(fv.boostSpeed * 0.72, 26, 86) * flagSpeedMult,
      turnRate: baseSpec.turnRate * fv.turnRateMultiplier,
    };
    let dx = goal.x - pilot.x;
    let dz = goal.z - pilot.z;

    // Anti-circle watchdog: track net displacement over rolling 2.5s window while trying to move
    const goalDistBeforeSteer = Math.hypot(dx, dz);
    const tryingToMove = !(goal.kind === 'wingman_escort' && goalDistBeforeSteer < 10);
    if (pilot.watchdogBreakoutSec > 0) {
      pilot.watchdogBreakoutSec = Math.max(0, pilot.watchdogBreakoutSec - dt);
    }
    if (tryingToMove) {
      pilot.watchdogElapsedSec += dt;
      if (pilot.watchdogElapsedSec >= WATCHDOG_WINDOW_SEC) {
        const netProgress = Math.hypot(
          pilot.x - pilot.watchdogAnchorX,
          pilot.z - pilot.watchdogAnchorZ,
        );
        pilot.watchdogAnchorX = pilot.x;
        pilot.watchdogAnchorZ = pilot.z;
        pilot.watchdogElapsedSec = 0;
        if (netProgress < WATCHDOG_MIN_NET_PROGRESS_M) {
          pilot.watchdogBreakoutSec = WATCHDOG_BREAKOUT_DURATION_SEC;
          if (lockedTunnel && pilot.tunnelExitDir !== 0) {
            const portal =
              pilot.tunnelExitDir > 0 ? lockedTunnel.portalEnd : lockedTunnel.portalStart;
            const alongAxisX = lockedTunnel.axis === 'ew' ? pilot.tunnelExitDir : 0;
            const alongAxisZ = lockedTunnel.axis === 'ns' ? pilot.tunnelExitDir : 0;
            pilot.watchdogTargetX = portal.x + alongAxisX * 36;
            pilot.watchdogTargetZ = portal.z + alongAxisZ * 36;
          } else {
            // Break out cleanly toward nearest open arterial highway centerline
            const ew = evaluateEWHighway(pilot.x, 0, ctx.seed);
            const ns = evaluateNSHighway(pilot.z, 0, ctx.seed);
            const distToEw = Math.abs(pilot.z - ew.offset);
            const distToNs = Math.abs(pilot.x - ns.offset);
            if (distToNs <= distToEw) {
              pilot.watchdogTargetX = ns.offset;
              pilot.watchdogTargetZ = pilot.z + (pilot.z >= 0 ? -90 : 90);
            } else {
              pilot.watchdogTargetX = pilot.x + (pilot.x >= 0 ? -90 : 90);
              pilot.watchdogTargetZ = ew.offset;
            }
          }
          if (arenaHalfExtent < 1600) {
            const safeBound = Math.max(60, arenaHalfExtent - 45);
            pilot.watchdogTargetX = clampScalar(pilot.watchdogTargetX, -safeBound, safeBound);
            pilot.watchdogTargetZ = clampScalar(pilot.watchdogTargetZ, -safeBound, safeBound);
          }
        }
      }
    } else {
      pilot.watchdogAnchorX = pilot.x;
      pilot.watchdogAnchorZ = pilot.z;
      pilot.watchdogElapsedSec = 0;
    }

    const pilotRadius = pilotRadiusForForm(pilot.activeFormId);

    // Inside a Mountain Bore Tunnel (or clearing its 10m portal lip), steer strictly along locked tunnelExitDir!
    if (lockedTunnel && pilot.tunnelExitDir !== 0) {
      const along = lockedTunnel.axis === 'ew' ? pilot.x : pilot.z;
      const lookAlong = along + pilot.tunnelExitDir * 28;
      const ev =
        lockedTunnel.axis === 'ew'
          ? evaluateEWHighway(lookAlong, lockedTunnel.gridIndex, ctx.seed)
          : evaluateNSHighway(lookAlong, lockedTunnel.gridIndex, ctx.seed);
      const tx = lockedTunnel.axis === 'ew' ? lookAlong : ev.offset;
      const tz = lockedTunnel.axis === 'ew' ? ev.offset : lookAlong;
      dx = tx - pilot.x;
      dz = tz - pilot.z;
    } else if (pilot.watchdogBreakoutSec > 0) {
      dx = pilot.watchdogTargetX - pilot.x;
      dz = pilot.watchdogTargetZ - pilot.z;
    } else {
      // Proactive obstacle look-ahead around skyscrapers, tunnel walls, mountains, and solid colliders
      const curFwdX = -Math.sin(pilot.yaw);
      const curFwdZ = -Math.cos(pilot.yaw);
      const curRightX = Math.cos(pilot.yaw);
      const curRightZ = -Math.sin(pilot.yaw);
      const lookAhead = pilot.activeFormId === 'delta_wing' ? 16 : 11;

      if (ctx.moveEntity) {
        this.tmpMovePos.set(pilot.x, pilot.y, pilot.z);
        this.tmpMoveDelta.set(curFwdX * lookAhead, 0, curFwdZ * lookAhead);
        const probe = ctx.moveEntity(
          this.tmpMovePos,
          this.tmpMoveDelta,
          { radius: pilotRadius, maxCeilingDrop: false },
          this.tmpMoveRes,
        );
        if (probe.blocked) {
          if (pilot.obstacleAvoidDir === 0) {
            const normDotRight = probe.hitNormalX * curRightX + probe.hitNormalZ * curRightZ;
            pilot.obstacleAvoidDir = normDotRight >= 0 ? 1 : -1;
          }
          pilot.obstacleAvoidSec = Math.max(pilot.obstacleAvoidSec, 0.7);
        }
      } else if (ctx.resolveObstaclePush) {
        const probeX = pilot.x + curFwdX * lookAhead;
        const probeZ = pilot.z + curFwdZ * lookAhead;
        const probe = ctx.resolveObstaclePush(probeX, pilot.y, probeZ, pilotRadius);
        if (probe && probe.blocked) {
          if (pilot.obstacleAvoidDir === 0) {
            const pushDotRight = (probe.x - probeX) * curRightX + (probe.z - probeZ) * curRightZ;
            pilot.obstacleAvoidDir = pushDotRight >= 0 ? 1 : -1;
          }
          pilot.obstacleAvoidSec = Math.max(pilot.obstacleAvoidSec, 0.7);
        }
      } else if (ctx.structures && ctx.structures.length > 0) {
        for (let i = 0; i < ctx.structures.length; i++) {
          const st = ctx.structures[i]!;
          if (pilot.activeFormId === 'delta_wing' && pilot.y > st.y + 28) continue;
          const toX = st.x - pilot.x;
          const toZ = st.z - pilot.z;
          const alongFwd = toX * curFwdX + toZ * curFwdZ;
          const clearance = (st.radius ?? AI_DEFAULT_STRUCTURE_RADIUS) + pilotRadius + 1.8;
          if (alongFwd <= 0 || alongFwd > lookAhead + clearance) continue;
          const lat = toX * curRightX + toZ * curRightZ;
          if (Math.abs(lat) < clearance) {
            if (pilot.obstacleAvoidDir === 0) {
              pilot.obstacleAvoidDir = lat >= 0 ? -1 : 1;
            }
            pilot.obstacleAvoidSec = Math.max(pilot.obstacleAvoidSec, 0.7);
            break;
          }
        }
      }

      if (pilot.obstacleAvoidSec > 0 && pilot.obstacleAvoidDir !== 0) {
        const baseDist = Math.hypot(dx, dz) || 1;
        // Perpendicular tangent to the goal vector (right-hand normal in XZ)
        const perpX = (-dz / baseDist) * pilot.obstacleAvoidDir;
        const perpZ = (dx / baseDist) * pilot.obstacleAvoidDir;
        const steerMag = Math.min(Math.max(baseDist, 14), 28) * 1.15;
        dx += perpX * steerMag;
        dz += perpZ * steerMag;
      }
    }

    const horizDist = Math.hypot(dx, dz);
    const desiredYaw = horizDist > 0.25 ? Math.atan2(-dx, -dz) : pilot.yaw;
    const yawDiff = wrapSignedAngle(desiredYaw - pilot.yaw);
    const absYawDiff = Math.abs(yawDiff);
    const maxTurn = spec.turnRate * dt;
    pilot.yaw = wrapSignedAngle(pilot.yaw + clampScalar(yawDiff, -maxTurn, maxTurn));
    pilot.aimYaw = desiredYaw;
    pilot.bankAngle = clampScalar(-yawDiff * 0.45, -0.55, 0.55);

    const boostDistThreshold = Math.round(45 / Math.max(0.65, diffProfile.objectiveUrgency));
    const isUrgentGoal =
      goal.kind === 'border_checkpoint' ||
      goal.kind === 'nexus_surge' ||
      goal.kind === 'ctf_return' ||
      goal.kind === 'ctf_hunt_carrier' ||
      goal.kind === 'ctf_pursue_flag' ||
      goal.kind === 'tournament_hunt';
    const rawBoost =
      pilot.bumperSlingshotSec > 0 ||
      goal.kind === 'bumper_slingshot' ||
      (isUrgentGoal && horizDist > 26 / Math.max(0.7, diffProfile.objectiveUrgency)) ||
      horizDist > boostDistThreshold;
    const wantsBoost = rawBoost && absYawDiff <= 0.85 && pilot.obstacleAvoidSec <= 0;
    pilot.boosting = wantsBoost;

    let targetSpeed = wantsBoost ? spec.boost : spec.cruise;
    if (pilot.bumperSlingshotSec > 0) {
      targetSpeed = Math.max(targetSpeed, 82 * flagSpeedMult);
    } else if ((goal.kind === 'border_checkpoint' || goal.kind === 'nexus_surge') && horizDist < 22) {
      // Orbit/hold inside capture perimeter smoothly
      targetSpeed = Math.min(targetSpeed, 14);
    } else if (goal.kind === 'ctf_guard_flag' && horizDist < 16) {
      targetSpeed = Math.min(targetSpeed, 16);
    } else if (goal.kind === 'wingman_escort' && horizDist < 8) {
      targetSpeed = Math.min(targetSpeed, horizDist * 3.5);
    } else if ((goal.kind === 'relay_gate' || goal.kind === 'structure') && goalDistBeforeSteer < 24) {
      // Hold siege standoff outside the target structure instead of nose-ramming it
      targetSpeed = Math.min(targetSpeed, 14);
    }

    // Damp speed cleanly during sharp turns so turning radius never exceeds the tunnel width
    if (absYawDiff > 0.6) {
      targetSpeed = Math.max(16 * flagSpeedMult, targetSpeed * Math.max(0.32, Math.cos(yawDiff)));
    }

    const fwdX = -Math.sin(pilot.yaw);
    const fwdZ = -Math.cos(pilot.yaw);
    const desiredVx = fwdX * targetSpeed;
    const desiredVz = fwdZ * targetSpeed;
    const accelAlpha = clampScalar(dt * 5.2, 0, 1);

    pilot.vx += (desiredVx - pilot.vx) * accelAlpha;
    pilot.vz += (desiredVz - pilot.vz) * accelAlpha;

    const prevX = pilot.x;
    const prevY = pilot.y;
    const prevZ = pilot.z;

    let nextX = prevX + pilot.vx * dt;
    let nextZ = prevZ + pilot.vz * dt;

    // Strictly clamp lateral offset inside active tunnel bore walls (±(width*0.5 - 2.2) = ±9.8m)
    if (activeTunnel) {
      const along = activeTunnel.axis === 'ew' ? nextX : nextZ;
      const latCenter = evaluateHighwayLateral(
        along,
        activeTunnel.gridIndex,
        activeTunnel.axis === 'ns',
        ctx.seed,
      ).offset;
      const maxLat = Math.max(2.0, activeTunnel.width * 0.5 - 2.2);
      if (activeTunnel.axis === 'ew') {
        const clampedZ = clampScalar(nextZ, latCenter - maxLat, latCenter + maxLat);
        if (clampedZ !== nextZ) {
          nextZ = clampedZ;
          pilot.vz *= 0.25;
        }
      } else {
        const clampedX = clampScalar(nextX, latCenter - maxLat, latCenter + maxLat);
        if (clampedX !== nextX) {
          nextX = clampedX;
          pilot.vx *= 0.25;
        }
      }
    }

    // Vertical flight / hover / ground tracking (with mountain overburden ridge awareness outside tunnels)
    const groundY = groundYAt(nextX, nextZ, ctx.seed, ctx.sampleGroundY);
    let mountainMinY = groundY;
    if (
      !activeTunnel &&
      (pilot.activeFormId === 'delta_wing' || pilot.activeFormId === 'hover_prism') &&
      tunnels.length > 0 &&
      isPointInMountainTunnel(nextX, nextZ, tunnels, ctx.seed, 6)
    ) {
      for (let i = 0; i < tunnels.length; i++) {
        const t = tunnels[i]!;
        if (pilot.y > t.floorY + t.height) {
          mountainMinY = Math.max(mountainMinY, t.floorY + t.ridgeHeight + 22.0);
        }
      }
    }

    let nextY = prevY;
    if (activeTunnel) {
      const floorY = activeTunnel.floorY + 1.05;
      const ceilingMaxY = activeTunnel.floorY + AI_TUNNEL_MAX_CLEARANCE_Y;
      nextY = clampScalar(floorY, activeTunnel.floorY + 0.5, ceilingMaxY);
      pilot.vy = 0;
      pilot.grounded = true;
      pilot.pitchAngle = 0;
    } else if (pilot.activeFormId === 'delta_wing') {
      const minCruiseY = Math.max(groundY + 14.0, mountainMinY, ABYSS_Y + 34.0);
      let targetY = Math.max(minCruiseY, goal.y);
      const maxAllowedY = effectiveMaxAgl !== null ? groundY + effectiveMaxAgl : Infinity;
      if (targetY > maxAllowedY) targetY = maxAllowedY;
      const dy = targetY - prevY;
      pilot.vy = clampScalar(dy * 2.4, -36, 42);
      nextY = prevY + pilot.vy * dt;
      if (nextY > maxAllowedY) {
        nextY = maxAllowedY;
        pilot.vy = Math.min(0, pilot.vy);
      }
      if (nextY < groundY + 4.5) {
        nextY = groundY + 4.5;
        pilot.vy = Math.max(0, pilot.vy);
      }
      pilot.grounded = false;
      pilot.pitchAngle = clampScalar(pilot.vy / 48, -0.5, 0.5);
    } else if (pilot.activeFormId === 'hover_prism') {
      let targetY = Math.max(groundY + 3.2, mountainMinY, goal.y);
      const maxAllowedY = effectiveMaxAgl !== null ? groundY + effectiveMaxAgl : Infinity;
      if (targetY > maxAllowedY) targetY = maxAllowedY;
      const dy = targetY - prevY;
      pilot.vy = clampScalar(dy * 3.2, -22, 26);
      nextY = prevY + pilot.vy * dt;
      if (nextY > maxAllowedY) {
        nextY = maxAllowedY;
        pilot.vy = Math.min(0, pilot.vy);
      }
      pilot.grounded = nextY <= groundY + 3.6;
      pilot.pitchAngle = clampScalar(pilot.vy / 36, -0.35, 0.35);
    } else {
      const targetY = groundY + 1.05;
      pilot.vy = (targetY - prevY) * Math.min(1, dt * 14);
      nextY = targetY;
      pilot.grounded = true;
      pilot.pitchAngle = 0;
    }

    if (ctx.moveEntity) {
      this.tmpMovePos.set(prevX, prevY, prevZ);
      this.tmpMoveDelta.set(nextX - prevX, nextY - prevY, nextZ - prevZ);
      this.tmpMoveVel.set(pilot.vx, pilot.vy, pilot.vz);
      const headClearance = pilot.activeFormId === 'siege_monolith' ? 1.5 : 1.0;
      const minGroundClearance = activeTunnel
        ? 0
        : pilot.activeFormId === 'delta_wing'
          ? 4.5
          : pilot.activeFormId === 'hover_prism'
            ? 2.0
            : 0.8;
      const res = ctx.moveEntity(
        this.tmpMovePos,
        this.tmpMoveDelta,
        {
          radius: pilotRadius,
          headClearance,
          minGroundClearance,
          maxCeilingDrop: true,
          velocity: this.tmpMoveVel,
        },
        this.tmpMoveRes,
      );
      pilot.x = this.tmpMovePos.x;
      pilot.y = this.tmpMovePos.y;
      pilot.z = this.tmpMovePos.z;
      pilot.vx = this.tmpMoveVel.x;
      pilot.vy = this.tmpMoveVel.y;
      pilot.vz = this.tmpMoveVel.z;

      if (res.blocked) {
        const goalDx = goal.x - pilot.x;
        const goalDz = goal.z - pilot.z;
        const hLen = Math.hypot(res.hitNormalX, res.hitNormalZ);
        if (hLen > 1e-3) {
          const hnx = res.hitNormalX / hLen;
          const hnz = res.hitNormalZ / hLen;
          const rightTanDot = -hnz * goalDx + hnx * goalDz;
          pilot.obstacleAvoidDir = rightTanDot >= 0 ? 1 : -1;
        } else if (pilot.obstacleAvoidDir === 0) {
          pilot.obstacleAvoidDir = pilot.rosterIndex % 2 === 0 ? 1 : -1;
        }
        pilot.obstacleAvoidSec = Math.max(pilot.obstacleAvoidSec, 0.85);
        if (
          (pilot.activeFormId === 'delta_wing' || pilot.activeFormId === 'hover_prism') &&
          !res.hitCeiling &&
          res.hitNormalY > -0.35
        ) {
          pilot.vy = Math.max(pilot.vy, 14);
        }
      }
    } else {
      pilot.x = nextX;
      pilot.y = nextY;
      pilot.z = nextZ;
      if (!activeTunnel) {
        this.applySolidObstaclePushOut(pilot, ctx, pilotRadius, goal);
      }
    }

    // Release locked tunnel exit direction immediately once post-step position clears >10m past portal
    if (lockedTunnel && pilot.activeTunnelId === lockedTunnel.id) {
      const postAlong = lockedTunnel.axis === 'ew' ? pilot.x : pilot.z;
      const { minAlong, maxAlong } = tunnelAlongBounds(lockedTunnel);
      if (postAlong < minAlong - 10 || postAlong > maxAlong + 10) {
        pilot.activeTunnelId = null;
        pilot.tunnelExitDir = 0;
        pilot.inTunnel = false;
      }
    }

    // Check Elastic Bumper impact for 1.8s overspeed slingshot
    if (
      !activeTunnel &&
      pilot.bumperCooldownSec <= 0 &&
      ctx.elasticBumpers &&
      ctx.elasticBumpers.length > 0
    ) {
      for (const b of ctx.elasticBumpers) {
        const bdx = pilot.x - b.center[0];
        const bdz = pilot.z - b.center[2];
        const dist = Math.hypot(bdx, bdz);
        if (dist <= b.halfWidth + 2.8) {
          pilot.bumperSlingshotSec = AI_BUMPER_OVERSPEED_SEC;
          pilot.bumperCooldownSec = 3.2;
          // Bounce & slingshot outward along bumper normal at 84 m/s
          const nx = b.normal[0];
          const nz = b.normal[2];
          const nLen = Math.hypot(nx, nz) || 1;
          const dirX = nx / nLen;
          const dirZ = nz / nLen;
          pilot.vx = dirX * 84;
          pilot.vz = dirZ * 84;
          pilot.yaw = Math.atan2(-dirX, -dirZ);
          pilot.boosting = true;
          events.bumperHits.push({
            pilotId: pilot.pilotId,
            bumperId: b.id,
            pos: [b.center[0], b.center[1], b.center[2]],
          });
          break;
        }
      }
    }
  }

  private applySolidObstaclePushOut(
    pilot: AiPilotState,
    ctx: AiUpdateContext,
    pilotRadius: number,
    goal: AiGoal,
  ): void {
    const goalDx = goal.x - pilot.x;
    const goalDz = goal.z - pilot.z;

    if (ctx.resolveObstaclePush) {
      const pushed = ctx.resolveObstaclePush(pilot.x, pilot.y, pilot.z, pilotRadius);
      if (pushed && pushed.blocked) {
        const pushDx = pushed.x - pilot.x;
        const pushDz = pushed.z - pilot.z;
        const pushLen = Math.hypot(pushDx, pushDz);
        pilot.x = pushed.x;
        pilot.z = pushed.z;
        if (pushLen > 1e-4) {
          const nx = pushDx / pushLen;
          const nz = pushDz / pushLen;
          const vn = pilot.vx * nx + pilot.vz * nz;
          if (vn < 0) {
            pilot.vx -= vn * nx;
            pilot.vz -= vn * nz;
          }
          // Pick tangent side around obstacle normal aligned with goal direction
          const rightTanDot = -nz * goalDx + nx * goalDz;
          pilot.obstacleAvoidDir = rightTanDot >= 0 ? 1 : -1;
        } else if (pilot.obstacleAvoidDir === 0) {
          pilot.obstacleAvoidDir = pilot.rosterIndex % 2 === 0 ? 1 : -1;
        }
        pilot.obstacleAvoidSec = Math.max(pilot.obstacleAvoidSec, 0.85);
      }
    }

    if (ctx.structures && ctx.structures.length > 0) {
      for (let i = 0; i < ctx.structures.length; i++) {
        const st = ctx.structures[i]!;
        if (pilot.activeFormId === 'delta_wing' && pilot.y > st.y + 28) continue;
        const minClear = (st.radius ?? AI_DEFAULT_STRUCTURE_RADIUS) + pilotRadius;
        const sdx = pilot.x - st.x;
        const sdz = pilot.z - st.z;
        const dist = Math.hypot(sdx, sdz);
        if (dist < minClear) {
          const nx = dist > 1e-4 ? sdx / dist : -Math.cos(pilot.yaw);
          const nz = dist > 1e-4 ? sdz / dist : Math.sin(pilot.yaw);
          pilot.x = st.x + nx * minClear;
          pilot.z = st.z + nz * minClear;
          const vn = pilot.vx * nx + pilot.vz * nz;
          if (vn < 0) {
            pilot.vx -= vn * nx;
            pilot.vz -= vn * nz;
          }
          const rightTanDot = -nz * goalDx + nx * goalDz;
          pilot.obstacleAvoidDir = rightTanDot >= 0 ? 1 : -1;
          pilot.obstacleAvoidSec = Math.max(pilot.obstacleAvoidSec, 0.75);
        }
      }
    }
  }

  private hasClearLos(
    ctx: AiUpdateContext,
    fx: number,
    fy: number,
    fz: number,
    tx: number,
    ty: number,
    tz: number,
    ignoreSourceId?: string,
  ): boolean {
    if (!ctx.hasLineOfSight) return true;
    this.losFrom.set(fx, fy, fz);
    this.losTo.set(tx, ty, tz);
    return ctx.hasLineOfSight(this.losFrom, this.losTo, ignoreSourceId);
  }

  private stepCombat(
    pilot: AiPilotState,
    goal: AiGoal,
    dt: number,
    ctx: AiUpdateContext,
    allPilots: ReadonlyArray<AiWorldPilotTarget>,
    wingmanOwner: AiWorldPilotTarget | null,
    events: AiPilotFrameEvents,
  ): void {
    pilot.firingBeam = false;
    const war = ctx.matchState?.war;
    const combatRule = war?.rules.combatRule ?? 'coalition_pvp';
    const campaignStyle = war?.rules.campaignStyle ?? 'grid_war';
    const isCompetitive = isCompetitiveArenaMode(campaignStyle);
    const diffProfile = getAiDifficultyProfile(war?.rules.aiDifficulty ?? 'standard');
    const matchActive = ctx.matchState ? ctx.matchState.phase === 'active' : false;
    const originY = pilot.y + 1.4;

    const isHostilePilot = (other: AiWorldPilotTarget): boolean => {
      if (other.alive === false) return false;
      if (other.pilotId === pilot.pilotId || other.pilotId === pilot.wingmanOwnerId) return false;
      if (!other.factionId) return false;
      return canPilotDamagePilot(
        { pilotId: pilot.pilotId, isAi: true, factionId: pilot.factionId },
        { pilotId: other.pilotId, isAi: other.isAi, factionId: other.factionId },
        combatRule,
      );
    };

    // Select hostile pilot target with real LOS check (NEVER wingmanOwnerId, NEVER allies, NEVER self, NEVER eliminated!)
    let targetPilot: AiWorldPilotTarget | null = null;
    if (wingmanOwner && pilot.wingmanRemainingSec > 0) {
      let bestDist = AI_WINGMAN_ENGAGE_RADIUS;
      for (const other of allPilots) {
        if (other.alive === false) continue;
        if (other.pilotId === pilot.pilotId || other.pilotId === wingmanOwner.pilotId) continue;
        if (other.factionId && !areFactionsHostileUnderRule(pilot.factionId, other.factionId, combatRule)) {
          continue;
        }
        const dist = Math.hypot(other.x - pilot.x, other.y - pilot.y, other.z - pilot.z);
        if (
          dist <= bestDist &&
          this.hasClearLos(ctx, pilot.x, originY, pilot.z, other.x, other.y + 1.2, other.z)
        ) {
          bestDist = dist;
          targetPilot = other;
        }
      }
    } else if (matchActive) {
      // Engage nearest hostile coalition/FFA pilot within 90m (prioritizing enemy flag carriers in CTF!)
      let bestScore = 90;
      for (const other of allPilots) {
        if (!isHostilePilot(other)) continue;
        const dist = Math.hypot(other.x - pilot.x, other.y - pilot.y, other.z - pilot.z);
        if (dist > 90) continue;
        const effectiveDist = other.carryingFlag ? dist * 0.65 : dist;
        if (
          effectiveDist <= bestScore &&
          this.hasClearLos(ctx, pilot.x, originY, pilot.z, other.x, other.y + 1.2, other.z)
        ) {
          bestScore = effectiveDist;
          targetPilot = other;
        }
      }
    }

    if (targetPilot) {
      // Final ironclad wingman-owner safety guard
      if (targetPilot.pilotId === pilot.wingmanOwnerId) return;

      // Track LOS acquisition time for difficulty-scaled human-like reaction window
      if (pilot.trackedTargetId === targetPilot.pilotId) {
        pilot.targetTrackSec += dt;
      } else {
        pilot.trackedTargetId = targetPilot.pilotId;
        pilot.targetTrackSec = dt;
      }

      const reactionThreshold = ctx.matchState ? diffProfile.reactionSec : AI_TARGET_REACTION_SEC;
      if (pilot.fireCooldownSec > 0) return;
      if (ctx.hasLineOfSight && pilot.targetTrackSec < reactionThreshold) return;

      const dx = targetPilot.x - pilot.x;
      const dy = targetPilot.y + 1.2 - originY;
      const dz = targetPilot.z - pilot.z;
      const dist = Math.hypot(dx, dy, dz) || 1;
      const horizDist = Math.hypot(dx, dz) || 1;

      const tvx = targetPilot.vx ?? 0;
      const tvz = targetPilot.vz ?? 0;
      const targetSpeed = Math.hypot(tvx, tvz);
      const latSpeed = Math.abs((tvx * dz - tvz * dx) / horizDist);
      // Higher aiDifficulty leads moving targets better, reducing effective lateral evasion error
      const effectiveLatSpeed = latSpeed * clampScalar(1.15 - diffProfile.leadPrecision * 0.55, 0.42, 1.15);

      const baseHitChance = computeAiHitProbability(
        dist,
        targetSpeed,
        effectiveLatSpeed,
        pilot.targetTrackSec,
        pilot.activeFormId,
      );
      const hitChance = clampScalar(baseHitChance * diffProfile.accuracyMult, 0.04, 0.94);
      const shotRoll = deterministicShotUnit(
        this.seed,
        pilot.pilotId,
        pilot.shotSeq,
        targetPilot.pilotId,
      );
      pilot.shotSeq += 1;
      const didHit = dist <= 75 && shotRoll < hitChance;

      let dirX = dx / dist;
      let dirY = dy / dist;
      let dirZ = dz / dist;
      if (!didHit) {
        // Visually offset missed tracer past the evading target
        const missSide = pilot.shotSeq % 2 === 0 ? 1 : -1;
        const spread = 0.055 + shotRoll * 0.045;
        const rightX = -dirZ;
        const rightZ = dirX;
        dirX += rightX * missSide * spread;
        dirZ += rightZ * missSide * spread;
        const norm = Math.hypot(dirX, dirY, dirZ) || 1;
        dirX /= norm;
        dirY /= norm;
        dirZ /= norm;
      }

      const dir: [number, number, number] = [dirX, dirY, dirZ];
      const origin: [number, number, number] = [pilot.x, originY, pilot.z];

      const { netWeapon, hitWeapon, damage, cooldown } = weaponProfileForForm(
        pilot.activeFormId,
        pilot.factionId,
      );
      const scaledDamage = Math.max(4, Math.round(damage * diffProfile.damageMult));
      const scaledCooldown = Math.max(0.24, cooldown * diffProfile.fireCooldownMult);
      pilot.aimYaw = Math.atan2(-dx, -dz);
      pilot.firingBeam = hitWeapon === 'beam';
      pilot.fireCooldownSec = scaledCooldown;

      events.weaponFires.push({
        pilotId: pilot.pilotId,
        weapon: netWeapon,
        formId: pilot.activeFormId,
        origin,
        dir,
        targetPilotId: targetPilot.pilotId,
        attackerFactionId: pilot.factionId,
      });

      if (didHit) {
        events.pilotHits.push({
          attackerPilotId: pilot.pilotId,
          targetPilotId: targetPilot.pilotId,
          weapon: hitWeapon,
          damage: scaledDamage,
          point: [targetPilot.x, targetPilot.y + 1.2, targetPilot.z],
          dir,
        });
      }
      return;
    }

    // Lost LOS or no pilot in range -> reset reaction window
    pilot.trackedTargetId = null;
    pilot.targetTrackSec = 0;

    if (pilot.fireCooldownSec > 0 || isCompetitive) return;

    // Coalition Frontline structure / Relay Gate siege fire (requires range & real LOS!)
    let structTarget: { id: string; x: number; y: number; z: number; dist: number } | null = null;
    if (goal.targetStructureId) {
      const dist = Math.hypot(goal.x - pilot.x, goal.y - pilot.y, goal.z - pilot.z);
      if (
        dist <= AI_STRUCTURE_ENGAGE_RANGE &&
        this.hasClearLos(
          ctx,
          pilot.x,
          originY,
          pilot.z,
          goal.x,
          goal.y + 2.0,
          goal.z,
          goal.targetStructureId,
        )
      ) {
        structTarget = {
          id: goal.targetStructureId,
          x: goal.x,
          y: goal.y,
          z: goal.z,
          dist: dist || 1,
        };
      }
    }

    if (!structTarget && matchActive) {
      let bestDist = AI_STRUCTURE_ENGAGE_RANGE;
      for (const gate of ctx.relayGates ?? []) {
        if (!gate.live || !areFactionsHostileUnderRule(pilot.factionId, gate.factionId, combatRule)) {
          continue;
        }
        const dist = Math.hypot(
          gate.position[0] - pilot.x,
          gate.position[1] - pilot.y,
          gate.position[2] - pilot.z,
        );
        if (
          dist <= bestDist &&
          this.hasClearLos(
            ctx,
            pilot.x,
            originY,
            pilot.z,
            gate.position[0],
            gate.position[1] + 2.0,
            gate.position[2],
            gate.gateId,
          )
        ) {
          bestDist = dist;
          structTarget = {
            id: gate.gateId,
            x: gate.position[0],
            y: gate.position[1],
            z: gate.position[2],
            dist: dist || 1,
          };
        }
      }
      for (const st of ctx.structures ?? []) {
        if (!st.factionId || !areFactionsHostileUnderRule(pilot.factionId, st.factionId, combatRule)) {
          continue;
        }
        const dist = Math.hypot(st.x - pilot.x, st.y - pilot.y, st.z - pilot.z);
        if (
          dist <= bestDist &&
          this.hasClearLos(ctx, pilot.x, originY, pilot.z, st.x, st.y + 2.0, st.z, st.id)
        ) {
          bestDist = dist;
          structTarget = {
            id: st.id,
            x: st.x,
            y: st.y,
            z: st.z,
            dist: dist || 1,
          };
        }
      }
    }

    if (structTarget) {
      const dx = structTarget.x - pilot.x;
      const dy = structTarget.y + 2.0 - originY;
      const dz = structTarget.z - pilot.z;
      const dist = Math.hypot(dx, dy, dz) || 1;
      const dir: [number, number, number] = [dx / dist, dy / dist, dz / dist];
      const { netWeapon, hitWeapon, structureDamage, cooldown } = weaponProfileForForm(
        pilot.activeFormId,
        pilot.factionId,
      );
      pilot.aimYaw = Math.atan2(-dx, -dz);
      pilot.firingBeam = hitWeapon === 'beam';
      pilot.fireCooldownSec = cooldown;

      events.weaponFires.push({
        pilotId: pilot.pilotId,
        weapon: netWeapon,
        formId: pilot.activeFormId,
        origin: [pilot.x, originY, pilot.z],
        dir,
        targetStructureId: structTarget.id,
        damage: structureDamage,
        attackerFactionId: pilot.factionId,
      });
    }
  }
}

function pilotRadiusForForm(formId: PlayerFormId): number {
  if (formId === 'siege_monolith') return 3.0;
  if (formId === 'delta_wing') return 2.6;
  return 2.2;
}

function computeAiHitProbability(
  dist: number,
  targetSpeed: number,
  lateralSpeed: number,
  trackSec: number,
  formId: PlayerFormId,
): number {
  const distFactor = clampScalar(1.0 - (dist - 12) / 88, 0.18, 0.9);
  const evasionFactor = clampScalar(1.0 - (targetSpeed * 0.0055 + lateralSpeed * 0.009), 0.28, 1.0);
  const trackFactor = clampScalar(0.62 + trackSec * 0.35, 0.62, 1.0);
  const formBias =
    formId === 'hover_prism'
      ? 0.08
      : formId === 'siege_monolith'
        ? -0.1
        : formId === 'delta_wing'
          ? -0.04
          : 0;
  return clampScalar(distFactor * evasionFactor * trackFactor + formBias, 0.08, 0.85);
}

function deterministicShotUnit(
  seed: number,
  pilotId: number,
  shotSeq: number,
  targetId: number,
): number {
  let h = (seed ^ Math.imul(pilotId + 17, 0x45d9f3b) ^ Math.imul(shotSeq + 1, 0x27d4eb2d)) | 0;
  h = Math.imul(h ^ (h >>> 15) ^ targetId, 0x165667b1);
  h = (h ^ (h >>> 13)) >>> 0;
  return h / 4294967296;
}

function weaponProfileForForm(
  formId: PlayerFormId,
  factionId: FactionId,
): {
  netWeapon: GlowWeaponKind;
  hitWeapon: PilotHitWeaponKind;
  damage: number;
  structureDamage: number;
  cooldown: number;
} {
  const fv = getFactionVehicle(factionId, formId);
  const alphaDamage = fv.weaponDamage * fv.burstCount;
  if (formId === 'siege_monolith') {
    return {
      netWeapon: 'seismic',
      hitWeapon: 'seismic',
      damage: Math.round(clampScalar(alphaDamage * 1.9, 44, 78)),
      structureDamage: Math.round(clampScalar(18 + alphaDamage * 0.24, 14, 28)),
      cooldown: clampScalar(fv.fireIntervalSec * 1.35, 0.95, 1.95),
    };
  }
  if (formId === 'hover_prism') {
    return {
      netWeapon: 'beam_start',
      hitWeapon: 'beam',
      damage: Math.round(clampScalar(alphaDamage * 2.1, 18, 34)),
      structureDamage: Math.round(clampScalar(14 + alphaDamage * 0.35, 14, 24)),
      cooldown: clampScalar(fv.fireIntervalSec * 2.1, 0.52, 0.95),
    };
  }
  if (formId === 'delta_wing') {
    return {
      netWeapon: 'salvo',
      hitWeapon: 'salvo',
      damage: Math.round(clampScalar(alphaDamage * 1.05, 22, 46)),
      structureDamage: Math.round(clampScalar(15 + alphaDamage * 0.25, 14, 28)),
      cooldown: clampScalar(fv.fireIntervalSec * 1.35, 0.72, 1.45),
    };
  }
  return {
    netWeapon: 'bolt',
    hitWeapon: 'bolt',
    damage: Math.round(clampScalar(alphaDamage * 1.6, 16, 36)),
    structureDamage: Math.round(clampScalar(14 + alphaDamage * 0.16, 14, 24)),
    cooldown: clampScalar(fv.fireIntervalSec * 1.9, 0.45, 1.25),
  };
}
