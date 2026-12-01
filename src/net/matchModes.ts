import {
  ALL_FACTION_IDS,
  FACTION_DEFINITIONS,
  type FactionId,
} from '../factions/index.ts';
import type { PlayerFormId } from '../player/types.ts';
import {
  evalBaseTerrainHeight,
  evaluateNSHighway,
  getMountainTunnelsForSector,
  getRegionalCenterpieceForSector,
  isChasmAt,
  isPointInMountainTunnel,
  worldToSectorCoord,
  type MegastructureMeta,
  type RegionalCenterpieceMeta,
  type RelayGateSnapshot,
} from '../world/index.ts';
import type {
  FactionWarState,
  FreeRoamSparringState,
  LightRunCheckpoint,
  LightRunRacerState,
  MatchModeConfig,
  MatchModeDelta,
  MatchModeId,
  MatchModeSnapshot,
  MatchPhase,
  PilotHitWeaponKind,
  PrismCrownState,
} from './protocol.ts';

export const LIGHT_RUN_CHECKPOINT_COUNT = 9;
export const LIGHT_RUN_DEFAULT_LAPS = 2 as const;

export const FACTION_WAR_DURATION_SEC = 300;
export const FACTION_WAR_SCORE_LIMIT = 500;
export const FACTION_WAR_GATE_SILENCED_PTS = 60;
export const FACTION_WAR_GRAND_PLAN_STAGE_PTS = 35;
export const FACTION_WAR_BUILDER_OVERCHARGE_PTS = 20;
export const FACTION_WAR_STRUCTURE_DESTROYED_PTS = 10;
export const FACTION_WAR_COMBAT_KILL_PTS = 25;
export const FACTION_WAR_PASSIVE_TICK_SEC = 10;
export const FACTION_WAR_PASSIVE_GATE_PTS = 2;

export const PRISM_CROWN_DURATION_SEC = 240;
export const PRISM_CROWN_SCORE_LIMIT = 180;
export const PRISM_CROWN_CLAIM_RADIUS = 8.5;
export const PRISM_CROWN_DROP_LOCKOUT_SEC = 2.5;
export const PRISM_CROWN_BASE_PTS_PER_SEC = 4;
export const PRISM_CROWN_FAST_PTS_PER_SEC = 6;
export const PRISM_CROWN_SPEED_THRESHOLD = 35;
export const PRISM_CROWN_SCATTER_DIST = 12;
export const PRISM_CROWN_KNOCK_THRESHOLD = 60;
export const PRISM_CROWN_SPAWN_HEIGHT_OFFSET = 4.5;

export const MATCH_REWARD_FIRST_QUANTA = 180;
export const MATCH_REWARD_SECOND_QUANTA = 90;
export const MATCH_REWARD_PARTICIPATION_QUANTA = 45;

export interface MatchQuantaReward {
  readonly quanta: number;
  readonly label: string;
}

/**
 * Pure helper computing Match Mode completion Quanta rewards for Normal runs:
 * - Incomplete (`completed === false`): `0 Q`
 * - `1st` place: `+180 Q`
 * - `2nd` place: `+90 Q`
 * - `3rd+` / finished: `+45 Q`
 */
export function computeMatchQuantaReward(
  placement: number,
  completed: boolean,
): MatchQuantaReward {
  if (!completed) {
    return { quanta: 0, label: 'MATCH INCOMPLETE · +0 Q' };
  }
  const rank = Number.isFinite(placement) ? Math.floor(placement) : 3;
  if (rank === 1) {
    return { quanta: MATCH_REWARD_FIRST_QUANTA, label: '1ST PLACE VICTORY · +180 Q' };
  }
  if (rank === 2) {
    return { quanta: MATCH_REWARD_SECOND_QUANTA, label: '2ND PLACE FINISH · +90 Q' };
  }
  return { quanta: MATCH_REWARD_PARTICIPATION_QUANTA, label: 'MATCH COMPLETED · +45 Q' };
}

export interface MatchPilotInput {
  readonly pilotId: number;
  readonly name: string;
  readonly isAi: boolean;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly speed: number;
  readonly formId: PlayerFormId;
  readonly factionId?: FactionId | null;
}

export interface CrownSpawnContext {
  readonly centerpieces?: ReadonlyArray<RegionalCenterpieceMeta>;
  readonly megastructures?: ReadonlyArray<MegastructureMeta>;
  readonly preferredOrigin?: { readonly x: number; readonly y?: number; readonly z: number };
  readonly preferredForward?: { readonly x: number; readonly z: number };
  readonly sampleGroundY?: (x: number, z: number) => number;
}

export interface MatchStartContext extends CrownSpawnContext {
  readonly bumperPos?: readonly [number, number, number];
}

export interface MatchUpdateContext extends CrownSpawnContext {
  readonly pilots: ReadonlyArray<MatchPilotInput>;
  readonly relayGates?: ReadonlyArray<RelayGateSnapshot>;
}

export interface PilotHitInput {
  readonly targetPilotId: number;
  readonly attackerPilotId: number;
  readonly weapon: PilotHitWeaponKind;
  readonly damage: number;
  readonly bankShot?: boolean;
  readonly targetFormId?: PlayerFormId;
  readonly dir?: readonly [number, number, number];
}

export interface PilotHitResult {
  readonly handled: boolean;
  readonly knockedCrown: boolean;
  readonly bankShotKnock: boolean;
  readonly sparringHit: boolean;
  readonly damageApplied: number;
  readonly newCrownPos?: readonly [number, number, number];
}

export interface MatchCheckpointEvent {
  readonly pilotId: number;
  readonly name: string;
  readonly checkpointIndex: number;
  readonly lap: number;
  readonly finished: boolean;
  readonly splitSec: number;
}

export interface MatchTickResult {
  readonly checkpointsPassed: MatchCheckpointEvent[];
  readonly crownClaimedBy: number | null;
  readonly victoryTriggered: boolean;
  readonly passiveTickAwarded: boolean;
}

interface RawCheckpointSpec {
  readonly label: string;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly radius: number;
  readonly recommendedForm: PlayerFormId;
}

interface MutableRacerState {
  pilotId: number;
  name: string;
  isAi: boolean;
  lap: number;
  checkpointIndex: number;
  totalCheckpointsPassed: number;
  finishTimeSec: number | null;
  lastSplitSec: number;
  distToNextCp: number;
}

function emptyFactionRecord(): Record<FactionId, number> {
  return {
    architects: 0,
    reclaimers: 0,
    weavers: 0,
    archivists: 0,
  };
}

function cloneFactionRecord(src: Readonly<Record<FactionId, number>>): Record<FactionId, number> {
  return {
    architects: src.architects,
    reclaimers: src.reclaimers,
    weavers: src.weavers,
    archivists: src.archivists,
  };
}

function cloneIdRecord<T>(src: Readonly<Record<number, T>>): Record<number, T> {
  const out: Record<number, T> = {};
  for (const key of Object.keys(src)) {
    const id = Number(key);
    out[id] = src[id]!;
  }
  return out;
}

function normalizeLaps(laps?: number): 1 | 2 | 3 {
  if (laps === 1 || laps === 2 || laps === 3) return laps;
  return LIGHT_RUN_DEFAULT_LAPS;
}

/**
 * Returns true iff `(x, z)` is clear of both Fault Rift chasms and Mountain Bore Tunnel
 * footprints (with 4m safety padding) so the Prism Crown never spawns or scatters inside a tunnel.
 */
export function isClearCrownPosition(x: number, z: number, seed: number): boolean {
  if (isChasmAt(x, z, seed)) return false;
  const sx = worldToSectorCoord(x);
  const sz = worldToSectorCoord(z);
  const tunnels = getMountainTunnelsForSector(sx, sz, seed);
  return !isPointInMountainTunnel(x, z, tunnels, seed, 4);
}

/**
 * Computes the deterministic 9-checkpoint 3D Morph Circuit for **Light-Run**:
 * Spawn Arterial -> Sector (0,0) Emerald Elastic Bumper -> Origami West Bore Tunnel (-1,0)
 * -> West Alpine Ridge Ascent -> (0,-160) Sky-Viaduct Crown -> Halo Ring Approach
 * -> 208m Tilted Halo Ring Eye (1,-2) -> Origami Descent Return.
 */
export function buildLightRunCircuit(
  seed: number,
  options: { bumperPos?: readonly [number, number, number] } = {},
): LightRunCheckpoint[] {
  const spawnRoadY = evaluateNSHighway(-18, 0, seed).height;
  const bumperX = options.bumperPos ? options.bumperPos[0] : 20;
  const bumperZ = options.bumperPos ? options.bumperPos[2] : -8;
  const bumperY = options.bumperPos
    ? options.bumperPos[1] + 1.0
    : evalBaseTerrainHeight(bumperX, bumperZ, seed) + 3.0;

  // Curated Origami West Bore Tunnel in (-1, 0): east portal -> west portal inside the 15m vault
  const westTunnels = getMountainTunnelsForSector(-1, 0, seed);
  const westTunnel = westTunnels[0];
  const tunnelEastX = westTunnel ? westTunnel.portalEnd.x : -84;
  const tunnelEastY = westTunnel
    ? westTunnel.portalEnd.y + 3.2
    : evalBaseTerrainHeight(-84, 0, seed) + 3.2;
  const tunnelEastZ = westTunnel ? westTunnel.portalEnd.z : 0;

  const tunnelWestX = westTunnel ? westTunnel.portalStart.x : -236;
  const tunnelWestY = westTunnel
    ? westTunnel.portalStart.y + 3.2
    : evalBaseTerrainHeight(-236, 0, seed) + 3.2;
  const tunnelWestZ = westTunnel ? westTunnel.portalStart.z : 0;

  // West Alpine Ridge Ascent (Hover-Prism climb above ridge shoulder)
  const ridgeX = -148;
  const ridgeZ = -114;
  const ridgeY = evalBaseTerrainHeight(ridgeX, ridgeZ, seed) + 26.0;

  // (0, -160) Sky-Viaduct Crown
  const viaductEval = evaluateNSHighway(-160, 0, seed);
  const viaductX = viaductEval.offset;
  const viaductY = viaductEval.height + 7.5;
  const viaductZ = -160;

  // Halo Ring Approach climb toward (1, -2)
  const approachX = 84;
  const approachZ = -212;
  const approachY = evalBaseTerrainHeight(approachX, approachZ, seed) + 46.0;

  // Exact center eye of the colossal 208m Tilted Halo Ring in sector (1, -2)
  const heroHalo = getRegionalCenterpieceForSector(1, -2, 'origamiReach', seed);
  let haloEyeX = 162;
  let haloEyeY = evalBaseTerrainHeight(162, -234, seed) + 74.0;
  let haloEyeZ = -234;
  if (heroHalo) {
    const cosY = Math.cos(heroHalo.yaw);
    const sinY = Math.sin(heroHalo.yaw);
    // Matches `ringCenterLocal = [0, 74.0, 34.0]` inside `emitTiltedHaloRing`
    haloEyeX = heroHalo.center[0] + 34.0 * sinY;
    haloEyeY = heroHalo.center[1] + 74.0;
    haloEyeZ = heroHalo.center[2] + 34.0 * cosY;
  }

  // Sweeping Origami Descent Return back toward Spawn Arterial
  const returnX = 62;
  const returnZ = -78;
  const returnY = evalBaseTerrainHeight(returnX, returnZ, seed) + 12.0;

  const raw: RawCheckpointSpec[] = [
    {
      label: 'SPAWN ARTERIAL LAUNCH',
      x: 0,
      y: spawnRoadY + 2.4,
      z: -18,
      radius: 17,
      recommendedForm: 'cycle',
    },
    {
      label: 'EMERALD BUMPER SLINGSHOT',
      x: bumperX,
      y: bumperY,
      z: bumperZ,
      radius: 17,
      recommendedForm: 'cycle',
    },
    {
      label: 'WEST BORE ENTRY',
      x: tunnelEastX,
      y: tunnelEastY,
      z: tunnelEastZ,
      radius: 16,
      recommendedForm: 'cycle',
    },
    {
      label: 'WEST BORE EXIT',
      x: tunnelWestX,
      y: tunnelWestY,
      z: tunnelWestZ,
      radius: 16,
      recommendedForm: 'cycle',
    },
    {
      label: 'WEST ALPINE RIDGE ASCENT',
      x: ridgeX,
      y: ridgeY,
      z: ridgeZ,
      radius: 20,
      recommendedForm: 'hover_prism',
    },
    {
      label: 'SKY-VIADUCT CROWN',
      x: viaductX,
      y: viaductY,
      z: viaductZ,
      radius: 20,
      recommendedForm: 'delta_wing',
    },
    {
      label: 'HALO RING APPROACH',
      x: approachX,
      y: approachY,
      z: approachZ,
      radius: 22,
      recommendedForm: 'delta_wing',
    },
    {
      label: 'TILTED HALO RING EYE',
      x: haloEyeX,
      y: haloEyeY,
      z: haloEyeZ,
      radius: 26,
      recommendedForm: 'delta_wing',
    },
    {
      label: 'ORIGAMI DESCENT RETURN',
      x: returnX,
      y: returnY,
      z: returnZ,
      radius: 19,
      recommendedForm: 'cycle',
    },
  ];

  return raw.map((cp, index) => {
    const next = raw[(index + 1) % raw.length]!;
    const yaw = Math.atan2(-(next.x - cp.x), -(next.z - cp.z));
    return {
      index,
      label: cp.label,
      x: cp.x,
      y: cp.y,
      z: cp.z,
      radius: cp.radius,
      recommendedForm: cp.recommendedForm,
      yaw,
    };
  });
}

function compareRacers(a: LightRunRacerState, b: LightRunRacerState): number {
  const aFinished = a.finishTimeSec !== null;
  const bFinished = b.finishTimeSec !== null;
  if (aFinished && bFinished) {
    if (a.finishTimeSec! !== b.finishTimeSec!) return a.finishTimeSec! - b.finishTimeSec!;
    return a.pilotId - b.pilotId;
  }
  if (aFinished) return -1;
  if (bFinished) return 1;
  if (a.totalCheckpointsPassed !== b.totalCheckpointsPassed) {
    return b.totalCheckpointsPassed - a.totalCheckpointsPassed;
  }
  if (a.distToNextCp !== b.distToNextCp) {
    return a.distToNextCp - b.distToNextCp;
  }
  return a.pilotId - b.pilotId;
}

/**
 * Authoritative controller for all 4 Glow Match Modes:
 * - `free_roam`: open co-op + optional non-lethal `pvpSparring` counter
 * - `light_run`: 9-checkpoint 3D Morph Circuit (1..3 laps)
 * - `faction_war`: 5-min / 500 PTS 4-faction Tug-of-War
 * - `prism_crown`: glowing Crown hunt/carry (+4/+6 pts/s to 180 PTS or 240s) with instant Mirror Bank-Shot knock-loose
 */
export class MatchModeController {
  private mode: MatchModeId = 'free_roam';
  private phase: MatchPhase = 'active';
  private matchSeq = 1;
  private seed: number;
  private elapsedSec = 0;
  private timeLimitSec: number | null = null;
  private scoreLimit: number | null = null;
  private winnerLabel: string | null = null;
  private winnerId: number | FactionId | null = null;
  private dirty = true;

  // Free-Roam sparring state
  private pvpSparring = false;
  private sparringLanded: Record<number, number> = {};
  private sparringTaken: Record<number, number> = {};

  // Light-Run state
  private lightRunLaps: 1 | 2 | 3 = LIGHT_RUN_DEFAULT_LAPS;
  private lightRunCheckpoints: LightRunCheckpoint[] = [];
  private readonly lightRunRacers = new Map<number, MutableRacerState>();

  // Faction War state
  private factionScores: Record<FactionId, number> = emptyFactionRecord();
  private factionGates: Record<FactionId, number> = emptyFactionRecord();
  private passiveTickAccumSec = 0;

  // Prism Crown state
  private crownPos: [number, number, number] = [0, 10, -160];
  private crownCarrierId: number | null = null;
  private crownCarrierName: string | null = null;
  private crownCarrierIsAi = false;
  private crownDropLockoutSec = 0;
  private crownLastDropperId: number | null = null;
  private crownScores: Record<number, number> = {};
  private crownHolderNames: Record<number, string> = {};
  private crownCarrierHitMeter = 0;
  private crownHitDecayTimer = 0;

  constructor(seed = 1337, initialConfig?: MatchModeConfig, startContext?: MatchStartContext) {
    this.seed = seed;
    this.startMode(initialConfig ?? { mode: 'free_roam', seed }, startContext);
  }

  getMode(): MatchModeId {
    return this.mode;
  }

  getPhase(): MatchPhase {
    return this.phase;
  }

  getMatchSeq(): number {
    return this.matchSeq;
  }

  getElapsedSec(): number {
    return this.elapsedSec;
  }

  isPvpSparringEnabled(): boolean {
    return this.pvpSparring;
  }

  setPvpSparring(enabled: boolean): void {
    if (this.pvpSparring === enabled) return;
    this.pvpSparring = enabled;
    this.dirty = true;
  }

  startMode(config: MatchModeConfig, context: MatchStartContext = {}): MatchModeSnapshot {
    this.mode = config.mode;
    this.phase = 'active';
    this.matchSeq++;
    this.seed = config.seed ?? this.seed;
    this.elapsedSec = 0;
    this.winnerLabel = null;
    this.winnerId = null;

    this.pvpSparring = Boolean(config.pvpSparring);
    this.sparringLanded = {};
    this.sparringTaken = {};

    this.lightRunLaps = normalizeLaps(config.laps);
    this.lightRunRacers.clear();
    this.lightRunCheckpoints =
      config.mode === 'light_run'
        ? buildLightRunCircuit(this.seed, { bumperPos: context.bumperPos })
        : [];

    this.factionScores = emptyFactionRecord();
    this.factionGates = emptyFactionRecord();
    this.passiveTickAccumSec = 0;

    this.crownCarrierId = null;
    this.crownCarrierName = null;
    this.crownCarrierIsAi = false;
    this.crownDropLockoutSec = 0;
    this.crownLastDropperId = null;
    this.crownScores = {};
    this.crownHolderNames = {};
    this.crownCarrierHitMeter = 0;
    this.crownHitDecayTimer = 0;

    if (config.mode === 'free_roam') {
      this.timeLimitSec = null;
      this.scoreLimit = null;
    } else if (config.mode === 'light_run') {
      this.timeLimitSec = config.durationSec ?? null;
      this.scoreLimit = this.lightRunLaps * LIGHT_RUN_CHECKPOINT_COUNT;
    } else if (config.mode === 'faction_war') {
      this.timeLimitSec = config.durationSec ?? FACTION_WAR_DURATION_SEC;
      this.scoreLimit = config.scoreLimit ?? FACTION_WAR_SCORE_LIMIT;
    } else {
      this.timeLimitSec = config.durationSec ?? PRISM_CROWN_DURATION_SEC;
      this.scoreLimit = config.scoreLimit ?? PRISM_CROWN_SCORE_LIMIT;
      this.spawnPrismCrown(context);
    }

    this.dirty = true;
    return this.exportSnapshot();
  }

  /**
   * Spawns or respawns the Prism Crown on a verified open, tunnel-free, chasm-free sightline
   * (`85..120m` ahead of `preferredOrigin` when provided), falling back to clear active
   * Regional Centerpieces or Enterable Megastructures (`y + 4.5m`).
   */
  spawnPrismCrown(context: CrownSpawnContext = {}): [number, number, number] {
    const sampleGround = (x: number, z: number): number => {
      if (context.sampleGroundY) {
        const sampled = context.sampleGroundY(x, z);
        if (Number.isFinite(sampled)) return sampled;
      }
      const base = evalBaseTerrainHeight(x, z, this.seed);
      if (Math.abs(x) < 16) {
        return Math.max(base, evaluateNSHighway(z, 0, this.seed).height);
      }
      return base;
    };

    if (context.preferredOrigin) {
      const origin = context.preferredOrigin;
      let fx = context.preferredForward ? context.preferredForward.x : 0;
      let fz = context.preferredForward ? context.preferredForward.z : -1;
      const fLen = Math.hypot(fx, fz);
      if (fLen < 1e-4) {
        fx = 0;
        fz = -1;
      } else {
        fx /= fLen;
        fz /= fLen;
      }
      const rx = -fz;
      const rz = fx;

      for (const dist of [108, 96, 118, 88] as const) {
        for (const lat of [0, 12, -12, 24, -24] as const) {
          const cx = origin.x + fx * dist + rx * lat;
          const cz = origin.z + fz * dist + rz * lat;
          if (isClearCrownPosition(cx, cz, this.seed)) {
            const gy = sampleGround(cx, cz);
            this.crownPos = [cx, gy + PRISM_CROWN_SPAWN_HEIGHT_OFFSET, cz];
            this.dirty = true;
            return [...this.crownPos];
          }
        }
      }
    }

    const centerpieces = (context.centerpieces ?? []).filter((c) =>
      isClearCrownPosition(c.center[0], c.center[2], this.seed),
    );
    if (centerpieces.length > 0) {
      const picked = centerpieces[Math.abs(this.matchSeq + this.seed) % centerpieces.length]!;
      this.crownPos = [
        picked.center[0],
        picked.center[1] + PRISM_CROWN_SPAWN_HEIGHT_OFFSET,
        picked.center[2],
      ];
      this.dirty = true;
      return [...this.crownPos];
    }

    const megas = (context.megastructures ?? []).filter((m) =>
      isClearCrownPosition(m.center[0], m.center[2], this.seed),
    );
    if (megas.length > 0) {
      const picked = megas[Math.abs(this.matchSeq + this.seed) % megas.length]!;
      this.crownPos = [
        picked.center[0],
        picked.center[1] + PRISM_CROWN_SPAWN_HEIGHT_OFFSET,
        picked.center[2],
      ];
      this.dirty = true;
      return [...this.crownPos];
    }

    // Deterministic fallback inside curated hero centerpiece court (1, -2) or open Spawn Arterial
    const heroHalo = getRegionalCenterpieceForSector(1, -2, 'origamiReach', this.seed);
    if (heroHalo && isClearCrownPosition(heroHalo.center[0], heroHalo.center[2], this.seed)) {
      this.crownPos = [
        heroHalo.center[0],
        heroHalo.center[1] + PRISM_CROWN_SPAWN_HEIGHT_OFFSET,
        heroHalo.center[2],
      ];
    } else {
      const fallbackZ = -108;
      const groundY = sampleGround(0, fallbackZ);
      this.crownPos = [0, groundY + PRISM_CROWN_SPAWN_HEIGHT_OFFSET, fallbackZ];
    }
    this.dirty = true;
    return [...this.crownPos];
  }

  getLightRunCheckpoints(): readonly LightRunCheckpoint[] {
    return this.lightRunCheckpoints;
  }

  getLightRunNextCheckpoint(pilotId: number): LightRunCheckpoint | null {
    if (this.mode !== 'light_run' || this.lightRunCheckpoints.length === 0) return null;
    const racer = this.lightRunRacers.get(pilotId);
    const idx = racer ? racer.checkpointIndex % this.lightRunCheckpoints.length : 0;
    return this.lightRunCheckpoints[idx] ?? null;
  }

  getLightRunRankings(): LightRunRacerState[] {
    return Array.from(this.lightRunRacers.values())
      .map((r) => ({ ...r }))
      .sort(compareRacers);
  }

  getCrownCarrierId(): number | null {
    return this.mode === 'prism_crown' ? this.crownCarrierId : null;
  }

  getCrownPosition(): readonly [number, number, number] {
    return this.crownPos;
  }

  /** Overrides controlled live Relay Gate counts per faction (used by Faction War passive tick). */
  setFactionGateCounts(counts: Readonly<Record<FactionId, number>>): void {
    this.factionGates = cloneFactionRecord(counts);
  }

  // ---- Faction War Scoring API ----

  recordGateSilenced(scoringFaction: FactionId): number {
    return this.awardFactionPoints(scoringFaction, FACTION_WAR_GATE_SILENCED_PTS);
  }

  recordGrandPlanStage(faction: FactionId): number {
    return this.awardFactionPoints(faction, FACTION_WAR_GRAND_PLAN_STAGE_PTS);
  }

  recordBuilderOvercharge(faction: FactionId): number {
    return this.awardFactionPoints(faction, FACTION_WAR_BUILDER_OVERCHARGE_PTS);
  }

  recordStructureDestroyed(scoringFaction: FactionId): number {
    return this.awardFactionPoints(scoringFaction, FACTION_WAR_STRUCTURE_DESTROYED_PTS);
  }

  recordCombatKill(scoringFaction: FactionId): number {
    return this.awardFactionPoints(scoringFaction, FACTION_WAR_COMBAT_KILL_PTS);
  }

  private awardFactionPoints(faction: FactionId, points: number): number {
    if (this.mode !== 'faction_war' || this.phase !== 'active' || points <= 0) {
      return this.factionScores[faction];
    }
    this.factionScores[faction] += points;
    this.dirty = true;
    const limit = this.scoreLimit ?? FACTION_WAR_SCORE_LIMIT;
    if (this.factionScores[faction] >= limit) {
      this.finishFactionWar(faction);
    }
    return this.factionScores[faction];
  }

  private resolveLeadingFaction(): FactionId | null {
    let best: FactionId | null = null;
    let bestScore = -1;
    for (const id of ALL_FACTION_IDS) {
      const score = this.factionScores[id];
      if (score > bestScore) {
        bestScore = score;
        best = id;
      }
    }
    return bestScore > 0 ? best : null;
  }

  private finishFactionWar(forcedWinner?: FactionId): void {
    const winner = forcedWinner ?? this.resolveLeadingFaction() ?? 'architects';
    this.phase = 'victory';
    this.winnerId = winner;
    this.winnerLabel = FACTION_DEFINITIONS[winner].displayName;
    this.dirty = true;
  }

  /**
   * Resolves a pilot-vs-pilot hit for Free-Roam sparring (non-lethal counter)
   * or Prism Crown carrier knock-loose (instant 1-hit Mirror Bank-Shot, Seismic splash,
   * Energy Bolt burst, or Beam lock -> 12m scatter arc with 2.5s drop lockout).
   */
  applyPilotHit(hit: PilotHitInput): PilotHitResult {
    if (hit.targetPilotId === hit.attackerPilotId) {
      return {
        handled: false,
        knockedCrown: false,
        bankShotKnock: false,
        sparringHit: false,
        damageApplied: 0,
      };
    }

    if (this.mode === 'free_roam') {
      if (!this.pvpSparring) {
        return {
          handled: false,
          knockedCrown: false,
          bankShotKnock: false,
          sparringHit: false,
          damageApplied: 0,
        };
      }
      this.sparringLanded[hit.attackerPilotId] = (this.sparringLanded[hit.attackerPilotId] ?? 0) + 1;
      this.sparringTaken[hit.targetPilotId] = (this.sparringTaken[hit.targetPilotId] ?? 0) + 1;
      this.dirty = true;
      return {
        handled: true,
        knockedCrown: false,
        bankShotKnock: false,
        sparringHit: true,
        damageApplied: 0,
      };
    }

    if (this.mode === 'prism_crown' && this.phase === 'active') {
      if (this.crownCarrierId === null || hit.targetPilotId !== this.crownCarrierId) {
        return {
          handled: false,
          knockedCrown: false,
          bankShotKnock: false,
          sparringHit: false,
          damageApplied: 0,
        };
      }

      const isBankShot = Boolean(hit.bankShot);
      let impact = Math.max(0, hit.damage);
      if (isBankShot) {
        impact = PRISM_CROWN_KNOCK_THRESHOLD;
      } else {
        if (hit.weapon === 'seismic') {
          impact = Math.max(impact, PRISM_CROWN_KNOCK_THRESHOLD);
        } else if (hit.weapon === 'beam') {
          impact = Math.max(impact, 25);
        } else if (hit.weapon === 'salvo') {
          impact = Math.max(impact, 30);
        } else {
          impact = Math.max(impact, 22);
        }
        // Siege Monolith 50% armor mitigates normal hits (Mirror Bank-Shot always penetrates!)
        if (hit.targetFormId === 'siege_monolith') {
          impact *= 0.5;
        }
      }

      this.crownCarrierHitMeter += impact;
      this.crownHitDecayTimer = 3.5;

      if (isBankShot || this.crownCarrierHitMeter >= PRISM_CROWN_KNOCK_THRESHOLD) {
        const dropperId = this.crownCarrierId;
        this.crownLastDropperId = dropperId;
        this.crownCarrierId = null;
        this.crownCarrierName = null;
        this.crownCarrierIsAi = false;
        this.crownDropLockoutSec = PRISM_CROWN_DROP_LOCKOUT_SEC;
        this.crownCarrierHitMeter = 0;

        // Deterministic 12m horizontal scatter arc away from hit direction
        let dx = hit.dir ? hit.dir[0] : Math.cos(dropperId * 1.7 + this.elapsedSec);
        let dz = hit.dir ? hit.dir[2] : Math.sin(dropperId * 1.7 + this.elapsedSec);
        const horizLen = Math.hypot(dx, dz);
        if (horizLen < 1e-4) {
          dx = 1;
          dz = 0;
        } else {
          dx /= horizLen;
          dz /= horizLen;
        }
        let nextX = this.crownPos[0] + dx * PRISM_CROWN_SCATTER_DIST;
        let nextZ = this.crownPos[2] + dz * PRISM_CROWN_SCATTER_DIST;
        if (!isClearCrownPosition(nextX, nextZ, this.seed)) {
          const baseAng = Math.atan2(dz, dx);
          let foundClear = false;
          for (const dist of [PRISM_CROWN_SCATTER_DIST, 38, 56, 86, 112] as const) {
            for (let k = 0; k < 12 && !foundClear; k++) {
              const offsetAng = (k % 2 === 0 ? 1 : -1) * Math.ceil(k / 2) * (Math.PI / 6);
              const ang = baseAng + offsetAng;
              const cx = this.crownPos[0] + Math.cos(ang) * dist;
              const cz = this.crownPos[2] + Math.sin(ang) * dist;
              if (isClearCrownPosition(cx, cz, this.seed)) {
                nextX = cx;
                nextZ = cz;
                foundClear = true;
              }
            }
            if (foundClear) break;
          }
          if (!foundClear) {
            nextX = 0;
            nextZ = -108;
          }
        }
        const groundY = evalBaseTerrainHeight(nextX, nextZ, this.seed);
        const nextY = Math.max(groundY + PRISM_CROWN_SPAWN_HEIGHT_OFFSET, this.crownPos[1] + 2.0);
        this.crownPos = [nextX, nextY, nextZ];
        this.dirty = true;

        return {
          handled: true,
          knockedCrown: true,
          bankShotKnock: isBankShot,
          sparringHit: false,
          damageApplied: impact,
          newCrownPos: [...this.crownPos],
        };
      }

      return {
        handled: true,
        knockedCrown: false,
        bankShotKnock: false,
        sparringHit: false,
        damageApplied: impact,
      };
    }

    return {
      handled: false,
      knockedCrown: false,
      bankShotKnock: false,
      sparringHit: false,
      damageApplied: 0,
    };
  }

  /** Advances timers, Light-Run checkpoints, Faction War passive territory ticks, and Prism Crown scoring. */
  update(dt: number, ctx: MatchUpdateContext): MatchTickResult {
    const safeDt = Math.max(0, Math.min(0.25, dt));
    const checkpointsPassed: MatchCheckpointEvent[] = [];
    let crownClaimedBy: number | null = null;
    let victoryTriggered = false;
    let passiveTickAwarded = false;

    if (this.phase !== 'active') {
      return { checkpointsPassed, crownClaimedBy, victoryTriggered, passiveTickAwarded };
    }

    this.elapsedSec += safeDt;

    if (this.mode === 'light_run') {
      const result = this.updateLightRun(ctx.pilots);
      checkpointsPassed.push(...result.checkpointsPassed);
      victoryTriggered = result.victoryTriggered;
    } else if (this.mode === 'faction_war') {
      const result = this.updateFactionWar(safeDt, ctx.relayGates);
      passiveTickAwarded = result.passiveTickAwarded;
      victoryTriggered = result.victoryTriggered;
    } else if (this.mode === 'prism_crown') {
      const result = this.updatePrismCrown(safeDt, ctx.pilots);
      crownClaimedBy = result.crownClaimedBy;
      victoryTriggered = result.victoryTriggered;
    }

    return { checkpointsPassed, crownClaimedBy, victoryTriggered, passiveTickAwarded };
  }

  private updateLightRun(
    pilots: ReadonlyArray<MatchPilotInput>,
  ): { checkpointsPassed: MatchCheckpointEvent[]; victoryTriggered: boolean } {
    const checkpointsPassed: MatchCheckpointEvent[] = [];
    let victoryTriggered = false;
    const cpCount = this.lightRunCheckpoints.length;
    if (cpCount === 0) return { checkpointsPassed, victoryTriggered };

    const totalRequired = this.lightRunLaps * cpCount;

    for (const pilot of pilots) {
      let racer = this.lightRunRacers.get(pilot.pilotId);
      if (!racer) {
        racer = {
          pilotId: pilot.pilotId,
          name: pilot.name,
          isAi: pilot.isAi,
          lap: 0,
          checkpointIndex: 0,
          totalCheckpointsPassed: 0,
          finishTimeSec: null,
          lastSplitSec: 0,
          distToNextCp: Infinity,
        };
        this.lightRunRacers.set(pilot.pilotId, racer);
        this.dirty = true;
      } else {
        racer.name = pilot.name;
      }

      if (racer.finishTimeSec !== null) {
        racer.distToNextCp = 0;
        continue;
      }

      const cp = this.lightRunCheckpoints[racer.checkpointIndex]!;
      const dist = Math.hypot(pilot.x - cp.x, pilot.y - cp.y, pilot.z - cp.z);
      racer.distToNextCp = dist;

      if (dist <= cp.radius) {
        const passedIndex = racer.checkpointIndex;
        racer.totalCheckpointsPassed++;
        racer.lastSplitSec = this.elapsedSec;
        racer.checkpointIndex = (racer.checkpointIndex + 1) % cpCount;
        racer.lap = Math.floor(racer.totalCheckpointsPassed / cpCount);

        const finished = racer.totalCheckpointsPassed >= totalRequired;
        if (finished) {
          racer.finishTimeSec = this.elapsedSec;
          racer.distToNextCp = 0;
          if (this.phase === 'active') {
            this.phase = 'victory';
            this.winnerId = racer.pilotId;
            this.winnerLabel = racer.name;
            victoryTriggered = true;
          }
        } else {
          const nextCp = this.lightRunCheckpoints[racer.checkpointIndex]!;
          racer.distToNextCp = Math.hypot(
            pilot.x - nextCp.x,
            pilot.y - nextCp.y,
            pilot.z - nextCp.z,
          );
        }

        checkpointsPassed.push({
          pilotId: racer.pilotId,
          name: racer.name,
          checkpointIndex: passedIndex,
          lap: racer.lap,
          finished,
          splitSec: this.elapsedSec,
        });
        this.dirty = true;
      }
    }

    return { checkpointsPassed, victoryTriggered };
  }

  private updateFactionWar(
    safeDt: number,
    relayGates?: ReadonlyArray<RelayGateSnapshot>,
  ): { passiveTickAwarded: boolean; victoryTriggered: boolean } {
    if (relayGates) {
      const counts = emptyFactionRecord();
      for (const gate of relayGates) {
        if (gate.live) {
          counts[gate.factionId]++;
        }
      }
      this.factionGates = counts;
    }

    let passiveTickAwarded = false;
    this.passiveTickAccumSec += safeDt;
    while (this.passiveTickAccumSec >= FACTION_WAR_PASSIVE_TICK_SEC && this.phase === 'active') {
      this.passiveTickAccumSec -= FACTION_WAR_PASSIVE_TICK_SEC;
      for (const factionId of ALL_FACTION_IDS) {
        const gates = this.factionGates[factionId];
        if (gates > 0) {
          this.awardFactionPoints(factionId, gates * FACTION_WAR_PASSIVE_GATE_PTS);
          passiveTickAwarded = true;
        }
      }
    }

    const duration = this.timeLimitSec ?? FACTION_WAR_DURATION_SEC;
    if (this.phase === 'active' && this.elapsedSec >= duration) {
      this.finishFactionWar();
      return { passiveTickAwarded, victoryTriggered: true };
    }

    return { passiveTickAwarded, victoryTriggered: this.phase === 'victory' };
  }

  private updatePrismCrown(
    safeDt: number,
    pilots: ReadonlyArray<MatchPilotInput>,
  ): { crownClaimedBy: number | null; victoryTriggered: boolean } {
    let crownClaimedBy: number | null = null;
    let victoryTriggered = false;

    if (this.crownDropLockoutSec > 0) {
      this.crownDropLockoutSec = Math.max(0, this.crownDropLockoutSec - safeDt);
      if (this.crownDropLockoutSec === 0) {
        this.crownLastDropperId = null;
      }
    }

    if (this.crownHitDecayTimer > 0) {
      this.crownHitDecayTimer = Math.max(0, this.crownHitDecayTimer - safeDt);
      if (this.crownHitDecayTimer === 0) {
        this.crownCarrierHitMeter = 0;
      }
    }

    const limit = this.scoreLimit ?? PRISM_CROWN_SCORE_LIMIT;
    const duration = this.timeLimitSec ?? PRISM_CROWN_DURATION_SEC;

    if (this.crownCarrierId !== null) {
      const carrier = pilots.find((p) => p.pilotId === this.crownCarrierId);
      if (!carrier) {
        // Carrier disconnected/removed -> drop crown in place
        this.crownCarrierId = null;
        this.crownCarrierName = null;
        this.crownCarrierIsAi = false;
        this.crownCarrierHitMeter = 0;
        this.dirty = true;
      } else {
        this.crownCarrierName = carrier.name;
        this.crownHolderNames[carrier.pilotId] = carrier.name;
        this.crownPos = [carrier.x, carrier.y + 3.2, carrier.z];

        const rate =
          carrier.speed > PRISM_CROWN_SPEED_THRESHOLD
            ? PRISM_CROWN_FAST_PTS_PER_SEC
            : PRISM_CROWN_BASE_PTS_PER_SEC;
        const nextScore = (this.crownScores[carrier.pilotId] ?? 0) + rate * safeDt;
        this.crownScores[carrier.pilotId] = nextScore;
        this.dirty = true;

        if (nextScore >= limit) {
          this.phase = 'victory';
          this.winnerId = carrier.pilotId;
          this.winnerLabel = carrier.name;
          victoryTriggered = true;
        }
      }
    } else {
      // Unclaimed crown: check closest eligible pilot within 8.5m claim radius
      let bestPilot: MatchPilotInput | null = null;
      let bestDist = PRISM_CROWN_CLAIM_RADIUS;
      for (const pilot of pilots) {
        if (pilot.pilotId === this.crownLastDropperId && this.crownDropLockoutSec > 0) {
          continue;
        }
        const dist = Math.hypot(
          pilot.x - this.crownPos[0],
          pilot.y - this.crownPos[1],
          pilot.z - this.crownPos[2],
        );
        if (dist <= bestDist) {
          bestDist = dist;
          bestPilot = pilot;
        }
      }
      if (bestPilot) {
        this.crownCarrierId = bestPilot.pilotId;
        this.crownCarrierName = bestPilot.name;
        this.crownCarrierIsAi = bestPilot.isAi;
        this.crownHolderNames[bestPilot.pilotId] = bestPilot.name;
        this.crownCarrierHitMeter = 0;
        this.crownPos = [bestPilot.x, bestPilot.y + 3.2, bestPilot.z];
        crownClaimedBy = bestPilot.pilotId;
        this.dirty = true;
      }
    }

    if (this.phase === 'active' && this.elapsedSec >= duration) {
      let bestId: number | null = null;
      let bestScore = -1;
      for (const key of Object.keys(this.crownScores)) {
        const id = Number(key);
        const score = this.crownScores[id]!;
        if (score > bestScore) {
          bestScore = score;
          bestId = id;
        }
      }
      this.phase = 'victory';
      this.winnerId = bestId;
      this.winnerLabel =
        bestId !== null ? (this.crownHolderNames[bestId] ?? `PILOT-${bestId}`) : 'DRAW';
      victoryTriggered = true;
      this.dirty = true;
    }

    return { crownClaimedBy, victoryTriggered };
  }

  /** Exports a JSON-safe authoritative snapshot for GameHub `GlowWorldSnapshot.matchState`. */
  exportSnapshot(): MatchModeSnapshot {
    const base = {
      mode: this.mode,
      phase: this.phase,
      matchSeq: this.matchSeq,
      elapsedSec: Math.round(this.elapsedSec * 1000) / 1000,
      timeLimitSec: this.timeLimitSec,
      scoreLimit: this.scoreLimit,
      winnerLabel: this.winnerLabel,
      winnerId: this.winnerId,
    };

    if (this.mode === 'light_run') {
      return {
        ...base,
        laps: this.lightRunLaps,
        lightRun: {
          laps: this.lightRunLaps,
          checkpoints: this.lightRunCheckpoints.map((cp) => ({ ...cp })),
          racers: this.getLightRunRankings(),
        },
      };
    }

    if (this.mode === 'faction_war') {
      const factionWar: FactionWarState = {
        scores: cloneFactionRecord(this.factionScores),
        gatesControlled: cloneFactionRecord(this.factionGates),
        leadingFaction: this.resolveLeadingFaction(),
      };
      return { ...base, factionWar };
    }

    if (this.mode === 'prism_crown') {
      const roundedScores: Record<number, number> = {};
      for (const key of Object.keys(this.crownScores)) {
        const id = Number(key);
        roundedScores[id] = Math.round(this.crownScores[id]! * 100) / 100;
      }
      const prismCrown: PrismCrownState = {
        x: this.crownPos[0],
        y: this.crownPos[1],
        z: this.crownPos[2],
        carrierId: this.crownCarrierId,
        carrierName: this.crownCarrierName,
        carrierIsAi: this.crownCarrierIsAi,
        droppedLockoutSec: Math.round(this.crownDropLockoutSec * 100) / 100,
        lastDropperId: this.crownLastDropperId,
        scores: roundedScores,
        holderNames: cloneIdRecord(this.crownHolderNames),
      };
      return { ...base, prismCrown };
    }

    const freeRoam: FreeRoamSparringState = {
      enabled: this.pvpSparring,
      hitsLanded: cloneIdRecord(this.sparringLanded),
      hitsTaken: cloneIdRecord(this.sparringTaken),
    };
    return {
      ...base,
      pvpSparring: this.pvpSparring,
      freeRoam,
    };
  }

  /** Hydrates guest controller state from an authoritative Host snapshot. */
  applySnapshot(snapshot: MatchModeSnapshot): void {
    this.mode = snapshot.mode;
    this.phase = snapshot.phase;
    this.matchSeq = snapshot.matchSeq;
    this.elapsedSec = snapshot.elapsedSec;
    this.timeLimitSec = snapshot.timeLimitSec;
    this.scoreLimit = snapshot.scoreLimit;
    this.winnerLabel = snapshot.winnerLabel;
    this.winnerId = snapshot.winnerId;

    this.pvpSparring = Boolean(snapshot.pvpSparring ?? snapshot.freeRoam?.enabled);
    this.sparringLanded = snapshot.freeRoam ? cloneIdRecord(snapshot.freeRoam.hitsLanded) : {};
    this.sparringTaken = snapshot.freeRoam ? cloneIdRecord(snapshot.freeRoam.hitsTaken) : {};

    this.lightRunRacers.clear();
    if (snapshot.lightRun) {
      this.lightRunLaps = normalizeLaps(snapshot.lightRun.laps);
      this.lightRunCheckpoints = snapshot.lightRun.checkpoints.map((cp) => ({ ...cp }));
      for (const r of snapshot.lightRun.racers) {
        this.lightRunRacers.set(r.pilotId, { ...r });
      }
    } else {
      this.lightRunCheckpoints = [];
    }

    if (snapshot.factionWar) {
      this.factionScores = cloneFactionRecord(snapshot.factionWar.scores);
      this.factionGates = cloneFactionRecord(snapshot.factionWar.gatesControlled);
    } else {
      this.factionScores = emptyFactionRecord();
      this.factionGates = emptyFactionRecord();
    }

    if (snapshot.prismCrown) {
      this.crownPos = [snapshot.prismCrown.x, snapshot.prismCrown.y, snapshot.prismCrown.z];
      this.crownCarrierId = snapshot.prismCrown.carrierId;
      this.crownCarrierName = snapshot.prismCrown.carrierName;
      this.crownCarrierIsAi = snapshot.prismCrown.carrierIsAi;
      this.crownDropLockoutSec = snapshot.prismCrown.droppedLockoutSec;
      this.crownLastDropperId = snapshot.prismCrown.lastDropperId;
      this.crownScores = cloneIdRecord(snapshot.prismCrown.scores);
      this.crownHolderNames = cloneIdRecord(snapshot.prismCrown.holderNames);
    } else {
      this.crownCarrierId = null;
      this.crownCarrierName = null;
      this.crownCarrierIsAi = false;
      this.crownScores = {};
      this.crownHolderNames = {};
    }

    this.dirty = false;
  }

  /** Consumes pending authoritative match delta for Host 10 Hz `GlowWorldDelta` batching. */
  consumeDirtyDelta(): MatchModeDelta | null {
    if (!this.dirty) return null;
    this.dirty = false;
    return {
      snapshot: this.exportSnapshot(),
    };
  }

  /** Applies an incoming `MatchModeDelta` on a guest peer. */
  applyDelta(delta: MatchModeDelta): void {
    this.applySnapshot(delta.snapshot);
  }
}
