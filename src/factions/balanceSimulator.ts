import type { PlayerFormId } from '../player/types.ts';
import { COALITION_MEMBERS, type CoalitionId } from './coalitions.ts';
import type { FactionId } from './factionSystem.ts';
import {
  FACTION_NPC_PROFILES,
  FACTION_VEHICLES,
  type FactionNpcCombatSpec,
  type FactionVehicleAbilitySpec,
  type FactionVehicleSpec,
  type NpcCombatRole,
} from './factionVehicles.ts';

export const SIM_FACTION_ORDER: readonly FactionId[] = Object.freeze([
  'weavers',
  'architects',
  'reclaimers',
  'archivists',
]);

export const SIM_SLOT_ORDER: readonly PlayerFormId[] = Object.freeze([
  'cycle',
  'hover_prism',
  'delta_wing',
  'siege_monolith',
]);

const FLEET_NPC_ROLES: readonly NpcCombatRole[] = Object.freeze([
  'enforcer',
  'interceptor',
  'aegis_bastion',
  'null_reaper',
]);

export interface CombatantBlueprint {
  readonly id: string;
  readonly factionId: FactionId;
  readonly label: string;
  readonly slotFormId?: PlayerFormId;
  readonly npcRole?: NpcCombatRole;
  readonly maxHull: number;
  readonly maxShield: number;
  readonly shieldRegenPerSec: number;
  readonly shieldRegenDelaySec: number;
  readonly damageMultiplier: number;
  readonly cruiseSpeed: number;
  readonly boostSpeed: number;
  readonly turnRateMultiplier: number;
  readonly wakeDurationMultiplier: number;
  readonly evasionRating: number;
  readonly weaponDamage: number;
  readonly fireIntervalSec: number;
  readonly projectileSpeed: number;
  readonly weaponRange: number;
  readonly burstCount: number;
  readonly splashRadius: number;
  readonly beamRampMax: number;
  readonly lockRangeMultiplier: number;
  readonly frontalShieldReduction: number;
  readonly telegraphSec: number;
  readonly isBeam: boolean;
  readonly shieldBolsterOnHit: boolean;
  readonly secondaryAbility?: FactionVehicleAbilitySpec;
}

interface SimUnit {
  readonly bp: CombatantBlueprint;
  readonly team: 0 | 1;
  x: number;
  z: number;
  vx: number;
  vz: number;
  hull: number;
  shield: number;
  shieldBroken: boolean;
  alive: boolean;
  fireCooldown: number;
  telegraphRemaining: number;
  timeSinceDamaged: number;
  lockedTargetId: string | null;
  lockDurationSec: number;
  orbitDir: 1 | -1;
  boostTimer: number;
  coverBreakTimer: number;
  shieldCycleTimer: number;
  harmonicDisruptTimer: number;
  damageDealt: number;
  // [Q] Signature Ability state
  abilityCooldown: number;
  evasionBuffTimer: number;
  evasionBuffBonus: number;
  decoyTimer: number;
  focalOverchargeTimer: number;
  aegisWallTimer: number;
  wardDomeTimer: number;
  ramArmorTimer: number;
  paintedTimer: number;
}

interface InFlightProjectile {
  readonly team: 0 | 1;
  readonly attackerId: string;
  readonly targetId: string;
  readonly damage: number;
  readonly splashRadius: number;
  readonly projectileSpeed: number;
  readonly lockRangeMultiplier: number;
  readonly isBeam: boolean;
  readonly fromTelegraph: boolean;
  readonly shieldBolsterAttacker: boolean;
  readonly originX: number;
  readonly originZ: number;
  remainingSec: number;
}

export interface BattleResult {
  readonly winnerTeam: 0 | 1 | 'draw';
  readonly durationSec: number;
  readonly team0Survivors: number;
  readonly team1Survivors: number;
  readonly team0DamageDealt: number;
  readonly team1DamageDealt: number;
}

export interface PairwiseRecord {
  readonly factionA: FactionId;
  readonly factionB: FactionId;
  readonly winsA: number;
  readonly winsB: number;
  readonly draws: number;
  readonly totalMatches: number;
  readonly winRateA: number;
  readonly avgDurationSec: number;
}

export interface OneVsOneSuiteResult {
  readonly mirrorMatchesPerPairSlot: number;
  readonly crossSlotMatchesPerPairCombo: number;
  readonly totalMatches: number;
  readonly factionWinRates: Record<FactionId, number>;
  readonly slotWinRates: Record<PlayerFormId, Record<FactionId, number>>;
  readonly pairwiseMatrix: Record<FactionId, Record<FactionId, number>>;
  readonly pairwiseRecords: readonly PairwiseRecord[];
  readonly avgTtkSec: number;
  readonly slotAvgTtkSec: Record<PlayerFormId, number>;
}

export interface FleetSkirmishSuiteResult {
  readonly matchesPerPair: number;
  readonly totalMatches: number;
  readonly factionWinRates: Record<FactionId, number>;
  readonly pairwiseMatrix: Record<FactionId, Record<FactionId, number>>;
  readonly pairwiseRecords: readonly PairwiseRecord[];
  readonly avgDurationSec: number;
  readonly avgWinnerSurvivors: number;
}

export interface CoalitionWarSuiteResult {
  readonly totalMatches: number;
  readonly harmonicPactWins: number;
  readonly ironConcordWins: number;
  readonly draws: number;
  readonly harmonicPactWinRate: number;
  readonly ironConcordWinRate: number;
  readonly avgDurationSec: number;
}

export interface BalanceSuiteOptions {
  readonly seed?: number;
  readonly mirrorMatchesPerPairSlot?: number;
  readonly crossSlotMatchesPerPairCombo?: number;
  readonly fleetMatchesPerPair?: number;
  readonly coalitionMatches?: number;
}

export interface FullBalanceReport {
  readonly seed: number;
  readonly oneVsOne: OneVsOneSuiteResult;
  readonly fleetSkirmish: FleetSkirmishSuiteResult;
  readonly coalitionWar: CoalitionWarSuiteResult;
  readonly overallFactionWinRates: Record<FactionId, number>;
  readonly combinedPairwiseMatrix: Record<FactionId, Record<FactionId, number>>;
}

export type SeededRng = () => number;

/** Deterministic Mulberry32 PRNG producing floats in [0, 1). */
export function createSeededRng(seed: number): SeededRng {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

export function vehicleToBlueprint(spec: FactionVehicleSpec, tag = ''): CombatantBlueprint {
  return {
    id: `${spec.vehicleId}${tag}`,
    factionId: spec.factionId,
    label: spec.displayName,
    slotFormId: spec.slotFormId,
    maxHull: spec.maxHull,
    maxShield: spec.maxShield,
    shieldRegenPerSec: spec.shieldRegenPerSec,
    shieldRegenDelaySec: spec.shieldRegenDelaySec,
    damageMultiplier: spec.damageMultiplier,
    cruiseSpeed: spec.cruiseSpeed,
    boostSpeed: spec.boostSpeed,
    turnRateMultiplier: spec.turnRateMultiplier,
    wakeDurationMultiplier: spec.wakeDurationMultiplier,
    evasionRating: spec.evasionRating,
    weaponDamage: spec.weaponDamage,
    fireIntervalSec: spec.fireIntervalSec,
    projectileSpeed: spec.projectileSpeed,
    weaponRange: spec.weaponRange,
    burstCount: spec.burstCount,
    splashRadius: spec.splashRadius,
    beamRampMax: spec.beamRampMax,
    lockRangeMultiplier: spec.lockRangeMultiplier,
    frontalShieldReduction: 0,
    telegraphSec: 0,
    isBeam: spec.weaponKind === 'beam',
    shieldBolsterOnHit: spec.factionId === 'archivists' && spec.weaponKind === 'beam',
    secondaryAbility: spec.secondaryAbility,
  };
}

export function npcToBlueprint(spec: FactionNpcCombatSpec, tag = ''): CombatantBlueprint {
  return {
    id: `${spec.factionId}_${spec.role}${tag}`,
    factionId: spec.factionId,
    label: spec.unitDisplayName,
    npcRole: spec.role,
    maxHull: spec.maxHp,
    maxShield: spec.maxShield,
    shieldRegenPerSec: spec.shieldRegenPerSec,
    shieldRegenDelaySec: spec.shieldRegenDelaySec,
    damageMultiplier: spec.damageMultiplier,
    cruiseSpeed: spec.speed,
    boostSpeed: spec.speed * 1.35,
    turnRateMultiplier: spec.factionId === 'weavers' ? 1.24 : spec.factionId === 'reclaimers' ? 0.84 : 1.0,
    wakeDurationMultiplier: spec.factionId === 'weavers' ? 1.32 : 1.0,
    evasionRating: spec.evasionRating,
    weaponDamage: spec.damage,
    fireIntervalSec: spec.fireCooldownSec,
    projectileSpeed: spec.projectileSpeed,
    weaponRange: spec.range,
    burstCount: spec.burstCount,
    splashRadius: spec.splashRadius,
    beamRampMax: spec.beamRampMax,
    lockRangeMultiplier: spec.factionId === 'architects' ? 1.28 : 1.0,
    frontalShieldReduction: spec.frontalShieldReduction,
    telegraphSec: spec.telegraphSec,
    isBeam: false,
    shieldBolsterOnHit: false,
  };
}

function createZeroFactionRecord(): Record<FactionId, number> {
  return { weavers: 0, architects: 0, reclaimers: 0, archivists: 0 };
}

function createPairwiseMatrix(): Record<FactionId, Record<FactionId, number>> {
  return {
    weavers: createZeroFactionRecord(),
    architects: createZeroFactionRecord(),
    reclaimers: createZeroFactionRecord(),
    archivists: createZeroFactionRecord(),
  };
}

function spawnUnitsForTeam(
  blueprints: readonly CombatantBlueprint[],
  team: 0 | 1,
  halfSeparation: number,
  rng: SeededRng,
): SimUnit[] {
  const dir = team === 0 ? -1 : 1;
  const count = blueprints.length;
  return blueprints.map((bp, idx) => {
    const spread = count === 1 ? 0 : ((idx / (count - 1)) - 0.5) * ((count - 1) * 11.5);
    const depthOffset =
      bp.frontalShieldReduction > 0
        ? -14
        : bp.telegraphSec > 0 || bp.weaponRange >= 150
          ? 14
          : (rng() - 0.5) * 14;
    return {
      bp,
      team,
      x: dir * (halfSeparation + depthOffset),
      z: spread + (rng() - 0.5) * 8,
      vx: 0,
      vz: 0,
      hull: bp.maxHull,
      shield: bp.maxShield,
      shieldBroken: false,
      alive: true,
      fireCooldown: 0.15 + rng() * Math.min(0.45, bp.fireIntervalSec),
      telegraphRemaining: 0,
      timeSinceDamaged: 10,
      lockedTargetId: null,
      lockDurationSec: 0,
      orbitDir: rng() < 0.5 ? 1 : -1,
      boostTimer: rng() * 2.5,
      coverBreakTimer: 3.2 + rng() * 4.2,
      shieldCycleTimer: 0,
      harmonicDisruptTimer: 0,
      damageDealt: 0,
      abilityCooldown: 1.4 + rng() * 2.4,
      evasionBuffTimer: 0,
      evasionBuffBonus: 0,
      decoyTimer: 0,
      focalOverchargeTimer: 0,
      aegisWallTimer: 0,
      wardDomeTimer: 0,
      ramArmorTimer: 0,
      paintedTimer: 0,
    };
  });
}

function selectTarget(unit: SimUnit, enemies: readonly SimUnit[]): SimUnit | null {
  let best: SimUnit | null = null;
  let bestScore = -Infinity;
  for (const enemy of enemies) {
    if (!enemy.alive) continue;
    const dx = enemy.x - unit.x;
    const dz = enemy.z - unit.z;
    const dist = Math.hypot(dx, dz);
    const healthFrac = (enemy.hull + enemy.shield) / Math.max(1, enemy.bp.maxHull + enemy.bp.maxShield);
    const lockStickiness = unit.lockedTargetId === enemy.bp.id ? 26 : 0;
    const threatBonus = enemy.bp.frontalShieldReduction > 0 && dist < 85 ? 12 : 0;
    const finishBonus = (1 - healthFrac) * 28;
    const score = -dist + lockStickiness + finishBonus + threatBonus;
    if (score > bestScore) {
      bestScore = score;
      best = enemy;
    }
  }
  return best;
}

function applyDamageToUnit(
  target: SimUnit,
  rawDamage: number,
  attackerX: number,
  attackerZ: number,
  attackerSpeed: number,
): number {
  if (!target.alive || rawDamage <= 0) return 0;

  let mitigated = rawDamage;
  if (target.paintedTimer > 0) {
    mitigated *= target.bp.damageMultiplier < 0.85 ? 1.06 : 1.25;
  }
  if (target.ramArmorTimer > 0) {
    mitigated *= 0.78;
  }
  if (target.bp.frontalShieldReduction > 0) {
    // Fast flanking attackers partially bypass Bastion frontal arc
    const flankBypass = clamp((attackerSpeed - 34) / 55, 0, 0.55);
    const effectiveFrontBlock = target.bp.frontalShieldReduction * (1 - flankBypass);
    const dx = attackerX - target.x;
    const dz = attackerZ - target.z;
    const facingDot =
      Math.hypot(target.vx, target.vz) > 1
        ? (dx * target.vx + dz * target.vz) / (Math.max(1, Math.hypot(dx, dz)) * Math.hypot(target.vx, target.vz))
        : 0.7;
    if (facingDot > 0.25) {
      mitigated *= 1 - effectiveFrontBlock;
    }
  }

  let applied = 0;
  if (target.shield > 0) {
    const shieldScale = 0.58 + 0.42 * target.bp.damageMultiplier;
    const shieldDmg = mitigated * shieldScale;
    const absorbed = Math.min(target.shield, shieldDmg);
    target.shield -= absorbed;
    applied += absorbed;
    if (target.shield <= 0.01) {
      target.shield = 0;
      target.shieldBroken = true;
    }
    const overflowFrac = shieldDmg > 0 ? Math.max(0, 1 - absorbed / shieldDmg) : 0;
    if (overflowFrac > 0) {
      const hullDmg = mitigated * overflowFrac * target.bp.damageMultiplier;
      target.hull -= hullDmg;
      applied += hullDmg;
    }
  } else {
    const hullDmg = mitigated * target.bp.damageMultiplier;
    target.hull -= hullDmg;
    applied += hullDmg;
  }

  target.timeSinceDamaged = 0;
  if (target.hull <= 0) {
    target.hull = 0;
    target.shield = 0;
    target.alive = false;
  }
  return applied;
}

/** Runs a single deterministic battle between two unit rosters. */
export function simulateBattle(
  team0Blueprints: readonly CombatantBlueprint[],
  team1Blueprints: readonly CombatantBlueprint[],
  seed: number,
): BattleResult {
  const rng = createSeededRng(seed);
  const dt = 0.1;
  const maxDurationSec = 90;
  const isDuel = team0Blueprints.length === 1 && team1Blueprints.length === 1;
  // Varied arena engagement ranges: close-quarters (~50m) up to open highway sightlines (~165m)
  const halfSep = isDuel ? 24 + rng() * 58 : 44 + rng() * 38;

  const team0 = spawnUnitsForTeam(team0Blueprints, 0, halfSep, rng);
  const team1 = spawnUnitsForTeam(team1Blueprints, 1, halfSep, rng);
  const allUnits: SimUnit[] = [...team0, ...team1];
  const unitById = new Map<string, SimUnit>();
  for (const u of allUnits) {
    unitById.set(u.bp.id, u);
  }
  const projectiles: InFlightProjectile[] = [];

  let elapsed = 0;

  while (elapsed < maxDurationSec) {
    let alive0 = 0;
    let alive1 = 0;
    for (const u of team0) if (u.alive) alive0++;
    for (const u of team1) if (u.alive) alive1++;
    if (alive0 === 0 || alive1 === 0) break;

    // 1. Movement, cover/lock decay, harmonic shield regen, wake disruption, and firing
    for (const unit of allUnits) {
      if (!unit.alive) continue;
      const enemies = unit.team === 0 ? team1 : team0;
      const target = selectTarget(unit, enemies);
      if (!target) continue;

      unit.timeSinceDamaged += dt;
      if (unit.harmonicDisruptTimer > 0) {
        unit.harmonicDisruptTimer = Math.max(0, unit.harmonicDisruptTimer - dt);
      }
      if (unit.abilityCooldown > 0) {
        unit.abilityCooldown = Math.max(0, unit.abilityCooldown - dt);
      }
      if (unit.evasionBuffTimer > 0) {
        unit.evasionBuffTimer = Math.max(0, unit.evasionBuffTimer - dt);
        if (unit.evasionBuffTimer <= 0) unit.evasionBuffBonus = 0;
      }
      if (unit.decoyTimer > 0) {
        unit.decoyTimer = Math.max(0, unit.decoyTimer - dt);
      }
      if (unit.focalOverchargeTimer > 0) {
        unit.focalOverchargeTimer = Math.max(0, unit.focalOverchargeTimer - dt);
      }
      if (unit.aegisWallTimer > 0) {
        unit.aegisWallTimer = Math.max(0, unit.aegisWallTimer - dt);
      }
      if (unit.wardDomeTimer > 0) {
        unit.wardDomeTimer = Math.max(0, unit.wardDomeTimer - dt);
        if (unit.bp.maxShield > 0 && unit.shield < unit.bp.maxShield) {
          unit.shield = Math.min(unit.bp.maxShield, unit.shield + 4.0 * dt);
        }
        const allies = unit.team === 0 ? team0 : team1;
        for (const ally of allies) {
          if (!ally.alive || ally.bp.id === unit.bp.id || ally.bp.maxShield <= 0) continue;
          if (Math.hypot(ally.x - unit.x, ally.z - unit.z) <= 18) {
            ally.shield = Math.min(ally.bp.maxShield, ally.shield + 0.55 * dt);
          }
        }
      }
      if (unit.ramArmorTimer > 0) {
        unit.ramArmorTimer = Math.max(0, unit.ramArmorTimer - dt);
      }
      if (unit.paintedTimer > 0) {
        unit.paintedTimer = Math.max(0, unit.paintedTimer - dt);
      }
      if (unit.bp.maxShield > 0 && unit.shield < unit.bp.maxShield) {
        if (unit.timeSinceDamaged >= unit.bp.shieldRegenDelaySec) {
          unit.shieldBroken = false;
          unit.shield = Math.min(unit.bp.maxShield, unit.shield + unit.bp.shieldRegenPerSec * dt);
        } else if (!unit.shieldBroken && unit.bp.maxShield >= 40) {
          // Harmonic ward resonance keeps a trickle charge active while shields remain unbroken;
          // precision lock-on hits temporarily dampen resonance trickle.
          const trickleScale = unit.harmonicDisruptTimer > 0 ? 0.0 : 0.24;
          unit.shield = Math.min(
            unit.bp.maxShield,
            unit.shield + unit.bp.shieldRegenPerSec * trickleScale * dt,
          );
        }
      }

      const dx = target.x - unit.x;
      const dz = target.z - unit.z;
      const dist = Math.max(0.01, Math.hypot(dx, dz));
      const nx = dx / dist;
      const nz = dz / dist;

      // Tactical doctrine steering
      const isFlanker = unit.bp.evasionRating >= 0.24;
      const isKiter = unit.bp.beamRampMax >= 1.24 || unit.bp.lockRangeMultiplier >= 1.25;
      const isShieldCycler = unit.bp.maxShield >= 40;

      unit.boostTimer -= dt;
      if (unit.boostTimer <= 0) {
        unit.boostTimer = 3.0 + rng() * 2.4;
        if (rng() < 0.5) unit.orbitDir = unit.orbitDir === 1 ? -1 : 1;
      }
      const isBoosting = isFlanker ? unit.boostTimer < 1.55 : unit.boostTimer < 0.65;
      let moveSpeed = isBoosting ? unit.bp.boostSpeed : unit.bp.cruiseSpeed;
      if (unit.decoyTimer > 0) moveSpeed *= 1.14;
      if (unit.ramArmorTimer > 0) moveSpeed *= 1.34;
      if (unit.paintedTimer > 0) moveSpeed *= unit.bp.damageMultiplier < 0.85 ? 0.94 : 0.8;

      // Archivists briefly weave defensively when shields dip low so regen windows kick in
      if (isShieldCycler && unit.shield < unit.bp.maxShield * 0.25 && unit.shieldCycleTimer <= 0 && rng() < 0.1) {
        unit.shieldCycleTimer = 1.8;
      }
      if (unit.shieldCycleTimer > 0) {
        unit.shieldCycleTimer = Math.max(0, unit.shieldCycleTimer - dt);
      }

      let preferredRange = unit.bp.weaponRange * 0.62;
      if (isKiter) preferredRange = unit.bp.weaponRange * 0.82;
      else if (isFlanker) preferredRange = unit.bp.weaponRange * 0.5;
      else if (unit.bp.splashRadius >= 4.5 && unit.bp.damageMultiplier <= 0.84) {
        preferredRange = unit.bp.weaponRange * 0.44;
      } else if (unit.shieldCycleTimer > 0) {
        preferredRange = unit.bp.weaponRange * 0.84;
      }

      let radial = 0;
      if (dist > preferredRange + 10) radial = 1.0;
      else if (dist < preferredRange - 12) radial = isKiter || unit.shieldCycleTimer > 0 ? -0.82 : -0.35;

      const strafeWeight = isFlanker ? 0.96 : isKiter ? 0.42 : unit.shieldCycleTimer > 0 ? 0.88 : 0.48;
      const tx = -nz * unit.orbitDir;
      const tz = nx * unit.orbitDir;

      const dirX = nx * radial + tx * strafeWeight;
      const dirZ = nz * radial + tz * strafeWeight;
      const mag = Math.max(0.01, Math.hypot(dirX, dirZ));
      unit.vx = (dirX / mag) * moveSpeed;
      unit.vz = (dirZ / mag) * moveSpeed;
      unit.x += unit.vx * dt;
      unit.z += unit.vz * dt;

      // [Q] Signature Active Ability execution (all 16 vehicles read from spec.secondaryAbility)
      const ab = unit.bp.secondaryAbility;
      if (ab && unit.abilityCooldown <= 0) {
        let firedAbility = false;
        const isMulti = enemies.length > 1;
        const aoeMitigate = (enemy: SimUnit, d: number, maxR: number): number =>
          clamp(1 - (d / Math.max(1, maxR)) * 0.42, 0.45, 1.0) * (1 - enemy.bp.evasionRating * 0.6);

        switch (ab.kind) {
          case 'phase_slip_dash': {
            if (dist <= 115) {
              unit.x += (nx * 0.72 + tx * 0.68) * Math.min(ab.range, dist * 0.65);
              unit.z += (nz * 0.72 + tz * 0.68) * Math.min(ab.range, dist * 0.65);
              unit.evasionBuffTimer = ab.durationSec * (isMulti ? 1.45 : 1.0);
              unit.evasionBuffBonus = isMulti ? 0.34 : 0.27;
              const hitR = ab.range + (isMulti ? 36 : 28);
              for (const enemy of enemies) {
                if (!enemy.alive) continue;
                if (enemy.lockedTargetId === unit.bp.id) enemy.lockDurationSec = 0;
                const d = Math.hypot(enemy.x - unit.x, enemy.z - unit.z);
                if (d <= hitR) {
                  unit.damageDealt += applyDamageToUnit(
                    enemy,
                    ab.damage * (isMulti ? 0.82 : 0.68) * aoeMitigate(enemy, d, hitR),
                    unit.x,
                    unit.z,
                    unit.bp.boostSpeed,
                  );
                }
              }
              firedAbility = true;
            }
            break;
          }
          case 'refraction_decoy': {
            if (dist <= unit.bp.weaponRange * 1.15) {
              unit.decoyTimer = ab.durationSec;
              for (const enemy of enemies) {
                if (enemy.alive && enemy.lockedTargetId === unit.bp.id) {
                  enemy.lockDurationSec = 0;
                }
              }
              firedAbility = true;
            }
            break;
          }
          case 'vector_snap_boost': {
            if (dist <= unit.bp.weaponRange * 1.15) {
              unit.evasionBuffTimer = ab.durationSec * (isMulti ? 1.35 : 1.0);
              unit.evasionBuffBonus = isMulti ? 0.28 : 0.2;
              for (const enemy of enemies) {
                if (enemy.alive && enemy.lockedTargetId === unit.bp.id) {
                  enemy.lockDurationSec = 0;
                }
              }
              unit.fireCooldown = Math.min(unit.fireCooldown, 0);
              firedAbility = true;
            }
            break;
          }
          case 'lancet_fan_barrage': {
            if (dist <= ab.range) {
              const aliveEnemies = enemies.filter((e) => e.alive);
              for (let k = 0; k < 3; k++) {
                const pick = isMulti && aliveEnemies.length > 0 ? aliveEnemies[k % aliveEnemies.length]! : target;
                const dPick = Math.max(1, Math.hypot(pick.x - unit.x, pick.z - unit.z));
                projectiles.push({
                  team: unit.team,
                  attackerId: unit.bp.id,
                  targetId: pick.bp.id,
                  damage: ab.damage * (isMulti ? 0.78 : 0.54),
                  splashRadius: 2.6,
                  projectileSpeed: 225,
                  lockRangeMultiplier: unit.bp.lockRangeMultiplier * 1.1,
                  isBeam: false,
                  fromTelegraph: false,
                  shieldBolsterAttacker: false,
                  originX: unit.x,
                  originZ: unit.z,
                  remainingSec: Math.max(0.06, dPick / 225) + k * 0.03,
                });
              }
              firedAbility = true;
            }
            break;
          }
          case 'tactical_lock_pulse': {
            if (dist <= ab.range + 32) {
              const hitR = ab.range + 32;
              let painted = 0;
              for (const enemy of enemies) {
                if (!enemy.alive || (isMulti && painted >= 3)) continue;
                const d = Math.hypot(enemy.x - unit.x, enemy.z - unit.z);
                if (d <= hitR) {
                  enemy.paintedTimer = Math.max(enemy.paintedTimer, isMulti ? ab.durationSec * 0.72 : ab.durationSec);
                  unit.damageDealt += applyDamageToUnit(enemy, ab.damage * 0.72, unit.x, unit.z, moveSpeed);
                  painted++;
                }
              }
              firedAbility = true;
            }
            break;
          }
          case 'focal_overcharge': {
            if (dist <= ab.range) {
              unit.focalOverchargeTimer = ab.durationSec * 0.5;
              unit.lockDurationSec = 4.4;
              firedAbility = true;
            }
            break;
          }
          case 'multi_lock_matrix': {
            if (dist <= ab.range) {
              let hits = 0;
              for (const enemy of enemies) {
                if (!enemy.alive || hits >= 6) continue;
                const d = Math.hypot(enemy.x - unit.x, enemy.z - unit.z);
                if (d <= ab.range) {
                  projectiles.push({
                    team: unit.team,
                    attackerId: unit.bp.id,
                    targetId: enemy.bp.id,
                    damage: ab.damage * (isMulti ? 0.16 : 0.94),
                    splashRadius: 1.4,
                    projectileSpeed: 235,
                    lockRangeMultiplier: unit.bp.lockRangeMultiplier * 1.15,
                    isBeam: false,
                    fromTelegraph: false,
                    shieldBolsterAttacker: false,
                    originX: unit.x,
                    originZ: unit.z,
                    remainingSec: Math.max(0.06, d / 235) + hits * 0.04,
                  });
                  hits++;
                }
              }
              if (hits > 0) firedAbility = true;
            }
            break;
          }
          case 'hardlight_aegis_wall': {
            if (dist <= unit.bp.weaponRange * 1.1) {
              unit.aegisWallTimer = isMulti ? ab.durationSec * 0.8 : ab.durationSec;
              firedAbility = true;
            }
            break;
          }
          case 'slag_thruster_ram': {
            if (dist <= 135) {
              unit.ramArmorTimer = ab.durationSec;
              unit.paintedTimer = 0;
              unit.x += nx * Math.min(20, dist * 0.45);
              unit.z += nz * Math.min(20, dist * 0.45);
              const hitR = ab.range + 18;
              for (const enemy of enemies) {
                if (!enemy.alive) continue;
                const d = Math.hypot(enemy.x - unit.x, enemy.z - unit.z);
                if (d <= hitR) {
                  unit.damageDealt += applyDamageToUnit(
                    enemy,
                    ab.damage * (isMulti ? 0.65 : 0.34) * aoeMitigate(enemy, d, hitR),
                    unit.x,
                    unit.z,
                    unit.bp.boostSpeed,
                  );
                }
              }
              firedAbility = true;
            }
            break;
          }
          case 'molten_vent': {
            const hitR = ab.range + 42;
            if (dist <= hitR) {
              unit.paintedTimer = 0;
              for (const enemy of enemies) {
                if (!enemy.alive) continue;
                const d = Math.hypot(enemy.x - unit.x, enemy.z - unit.z);
                if (d <= hitR) {
                  unit.damageDealt += applyDamageToUnit(
                    enemy,
                    ab.damage * (isMulti ? 0.7 : 0.64) * aoeMitigate(enemy, d, hitR),
                    unit.x,
                    unit.z,
                    moveSpeed,
                  );
                }
              }
              firedAbility = true;
            }
            break;
          }
          case 'flak_airburst_barrage': {
            if (dist <= ab.range + 28) {
              const travel = Math.max(0.08, dist / 148);
              for (let k = 0; k < 5; k++) {
                projectiles.push({
                  team: unit.team,
                  attackerId: unit.bp.id,
                  targetId: target.bp.id,
                  damage: ab.damage * (isMulti ? 0.24 : 0.19),
                  splashRadius: isMulti ? 7.4 : 6.2,
                  projectileSpeed: 148,
                  lockRangeMultiplier: 1.18,
                  isBeam: false,
                  fromTelegraph: false,
                  shieldBolsterAttacker: false,
                  originX: unit.x,
                  originZ: unit.z,
                  remainingSec: travel + k * 0.03,
                });
              }
              firedAbility = true;
            }
            break;
          }
          case 'overpressure_nova': {
            const hitR = ab.range + 52;
            if (dist <= hitR) {
              unit.paintedTimer = 0;
              for (let pi = projectiles.length - 1; pi >= 0; pi--) {
                const p = projectiles[pi]!;
                if (p.team !== unit.team && p.targetId === unit.bp.id && p.remainingSec <= 0.95) {
                  projectiles.splice(pi, 1);
                }
              }
              for (const enemy of enemies) {
                if (!enemy.alive) continue;
                const d = Math.hypot(enemy.x - unit.x, enemy.z - unit.z);
                if (d <= hitR) {
                  unit.damageDealt += applyDamageToUnit(
                    enemy,
                    ab.damage * (isMulti ? 0.88 : 0.54) * aoeMitigate(enemy, d, hitR),
                    unit.x,
                    unit.z,
                    moveSpeed,
                  );
                }
              }
              firedAbility = true;
            }
            break;
          }
          case 'harmonic_surge': {
            if (unit.shield < unit.bp.maxShield * 0.56) {
              unit.shield = Math.min(unit.bp.maxShield, unit.shield + (isMulti ? 11 : 14));
              unit.shieldBroken = false;
              unit.timeSinceDamaged = unit.bp.shieldRegenDelaySec * 0.75;
              if (dist <= ab.range + 16) {
                unit.damageDealt += applyDamageToUnit(
                  target,
                  ab.damage * 0.36 * aoeMitigate(target, dist, ab.range + 16),
                  unit.x,
                  unit.z,
                  moveSpeed,
                );
              }
              firedAbility = true;
            }
            break;
          }
          case 'sanctuary_ward_dome': {
            if (unit.shield < unit.bp.maxShield * 0.85 || dist <= unit.bp.weaponRange) {
              unit.wardDomeTimer = isMulti ? ab.durationSec * 0.72 : ab.durationSec;
              firedAbility = true;
            }
            break;
          }
          case 'solar_disruptor_wave': {
            const hitR = ab.range + 54;
            if (dist <= hitR) {
              let waveHits = 0;
              for (const enemy of enemies) {
                if (!enemy.alive || (isMulti && waveHits >= 3)) continue;
                const d = Math.hypot(enemy.x - unit.x, enemy.z - unit.z);
                if (d <= hitR) {
                  if (enemy.shield > 0) {
                    enemy.shield = Math.max(0, enemy.shield - (isMulti ? 13 : 20));
                  }
                  enemy.harmonicDisruptTimer = Math.max(enemy.harmonicDisruptTimer, 2.2);
                  enemy.telegraphRemaining = 0;
                  unit.damageDealt += applyDamageToUnit(
                    enemy,
                    ab.damage * (isMulti ? 0.5 : 0.78) * aoeMitigate(enemy, d, hitR),
                    unit.x,
                    unit.z,
                    moveSpeed,
                  );
                  waveHits++;
                }
              }
              if (waveHits > 0) {
                unit.shield = Math.min(
                  unit.bp.maxShield,
                  unit.shield + Math.min(isMulti ? 11 : 20, waveHits * (isMulti ? 4.5 : 9)),
                );
                firedAbility = true;
              }
            }
            break;
          }
          case 'astrolabe_convergence': {
            const hitR = ab.range + 46;
            if (dist <= hitR && unit.shield >= unit.bp.maxShield * 0.24) {
              const spent = unit.shield * 0.3;
              unit.shield = Math.max(0, unit.shield - spent);
              const novaDmg = (ab.damage * 0.88 + spent * 0.8) * (isMulti ? 0.56 : 1.0);
              let hits = 0;
              for (const enemy of enemies) {
                if (!enemy.alive || (isMulti && hits >= 3)) continue;
                const d = Math.hypot(enemy.x - unit.x, enemy.z - unit.z);
                if (d <= hitR) {
                  unit.damageDealt += applyDamageToUnit(
                    enemy,
                    novaDmg * aoeMitigate(enemy, d, hitR),
                    unit.x,
                    unit.z,
                    moveSpeed,
                  );
                  hits++;
                }
              }
              const allies = unit.team === 0 ? team0 : team1;
              for (const ally of allies) {
                if (!ally.alive || ally.bp.id === unit.bp.id) continue;
                if (Math.hypot(ally.x - unit.x, ally.z - unit.z) <= 38) {
                  ally.hull = Math.min(ally.bp.maxHull, ally.hull + 1.8);
                  if (ally.bp.maxShield > 0) {
                    ally.shield = Math.min(ally.bp.maxShield, ally.shield + 2.6);
                  }
                }
              }
              firedAbility = true;
            }
            break;
          }
        }
        if (firedAbility) {
          unit.abilityCooldown = ab.cooldownSec;
        }
      }

      // Extended Weaver light-wake ribbons disrupt pursuing locks & graze slower foes at close flank range
      if (unit.bp.wakeDurationMultiplier > 1.2 && dist < 68 && isBoosting) {
        if (target.lockedTargetId === unit.bp.id) {
          target.lockDurationSec = Math.max(0, target.lockDurationSec - dt * 2.2);
        }
        const wakeClipChance = clamp((unit.bp.wakeDurationMultiplier - 1.0) * 0.16 * (1 - target.bp.evasionRating), 0.02, 0.12);
        if (rng() < wakeClipChance) {
          const wakeDmg = applyDamageToUnit(target, 3.8 * (unit.bp.wakeDurationMultiplier - 0.8), unit.x, unit.z, moveSpeed);
          unit.damageDealt += wakeDmg;
        }
      }

      // Micro-cover / LOS pulse simulating Glow terrain geometry & Weaver wake jukes
      unit.coverBreakTimer -= dt;
      if (unit.coverBreakTimer <= 0) {
        unit.coverBreakTimer = 3.8 + rng() * 3.4;
        if (target.lockedTargetId === unit.bp.id && rng() < 0.28 + unit.bp.evasionRating * 1.05) {
          target.lockDurationSec *= 0.3;
        }
      }

      // Target lock maintenance
      const activeLockMult =
        unit.bp.lockRangeMultiplier * (unit.focalOverchargeTimer > 0 ? 1.25 : 1.0);
      if (unit.lockedTargetId !== target.bp.id) {
        unit.lockedTargetId = target.bp.id;
        unit.lockDurationSec = unit.focalOverchargeTimer > 0 ? 4.4 : 0;
      } else if (dist <= unit.bp.weaponRange * activeLockMult) {
        unit.lockDurationSec = Math.min(4.4, unit.lockDurationSec + dt);
      } else {
        unit.lockDurationSec = Math.max(0, unit.lockDurationSec - dt * 1.6);
      }

      // Weapon cooldown & telegraph handling
      const effectiveRange = unit.bp.weaponRange * (0.94 + 0.06 * activeLockMult);
      const computeRamp = (): number =>
        unit.focalOverchargeTimer > 0
          ? unit.bp.beamRampMax
          : 1 + (unit.bp.beamRampMax - 1) * clamp(unit.lockDurationSec / 4.2, 0, 1);

      if (unit.telegraphRemaining > 0) {
        unit.telegraphRemaining -= dt;
        if (unit.telegraphRemaining <= 0) {
          const ramp = computeRamp();
          const travel = Math.max(0.05, dist / Math.max(20, unit.bp.projectileSpeed));
          projectiles.push({
            team: unit.team,
            attackerId: unit.bp.id,
            targetId: target.bp.id,
            damage: unit.bp.weaponDamage * ramp,
            splashRadius: unit.bp.splashRadius,
            projectileSpeed: unit.bp.projectileSpeed,
            lockRangeMultiplier: activeLockMult,
            isBeam: unit.bp.isBeam,
            fromTelegraph: true,
            shieldBolsterAttacker: unit.bp.shieldBolsterOnHit,
            originX: unit.x,
            originZ: unit.z,
            remainingSec: travel,
          });
          unit.fireCooldown = Math.max(-dt, unit.telegraphRemaining) + unit.bp.fireIntervalSec;
          unit.telegraphRemaining = 0;
        }
      } else {
        unit.fireCooldown = Math.max(-dt, unit.fireCooldown - dt);
        if (unit.fireCooldown <= 0 && dist <= effectiveRange) {
          if (unit.bp.telegraphSec > 0) {
            unit.telegraphRemaining = Math.max(0.05, unit.bp.telegraphSec + unit.fireCooldown);
            unit.fireCooldown = 0;
          } else {
            const ramp = computeRamp();
            const travel = unit.bp.isBeam ? 0.05 : Math.max(0.06, dist / Math.max(20, unit.bp.projectileSpeed));
            for (let b = 0; b < unit.bp.burstCount; b++) {
              projectiles.push({
                team: unit.team,
                attackerId: unit.bp.id,
                targetId: target.bp.id,
                damage: unit.bp.weaponDamage * ramp,
                splashRadius: unit.bp.splashRadius,
                projectileSpeed: unit.bp.projectileSpeed,
                lockRangeMultiplier: activeLockMult,
                isBeam: unit.bp.isBeam,
                fromTelegraph: false,
                shieldBolsterAttacker: unit.bp.shieldBolsterOnHit,
                originX: unit.x,
                originZ: unit.z,
                remainingSec: travel + b * 0.04,
              });
            }
            unit.fireCooldown = unit.fireCooldown + unit.bp.fireIntervalSec;
          }
        }
      }
    }

    // 2. Resolve arriving projectiles with speed/turn-based evasion, velocity tracking, ability barriers, and splash
    for (let i = projectiles.length - 1; i >= 0; i--) {
      const p = projectiles[i]!;
      p.remainingSec -= dt;
      if (p.remainingSec > 0) continue;
      projectiles.splice(i, 1);

      const target = unitById.get(p.targetId);
      if (!target || !target.alive) continue;

      // Hardlight Aegis Wall (stationary frontal barrier) & Sanctuary Ward Dome intercept incoming non-beam shots
      if (!p.isBeam) {
        if (target.aegisWallTimer > 0) {
          // Stationary frontal barrier blocks direct fire cleanly; heavy >=5m explosive ordnance blasts around it
          const blockProb = p.splashRadius >= 12.0 ? 0.0 : p.splashRadius >= 5.0 ? 0.04 : 0.18;
          if (blockProb > 0 && rng() < blockProb) continue;
        }
        if (target.wardDomeTimer > 0 && rng() < 0.26) {
          continue;
        }
      }
      // Refraction Decoy diverts a realistic share of incoming fire (beams re-track faster)
      if (target.decoyTimer > 0 && rng() < (p.isBeam ? 0.13 : 0.2)) {
        continue;
      }

      const attacker = unitById.get(p.attackerId);
      const attackerSpeed = attacker ? Math.hypot(attacker.vx, attacker.vz) : 35;

      const dist = Math.hypot(target.x - p.originX, target.z - p.originZ);
      const velocityCounter = clamp(p.projectileSpeed / 128, 0.58, 1.82);
      const lockTracking = clamp(p.lockRangeMultiplier, 0.88, 1.42);
      const agilityBoost = clamp(0.65 + 0.35 * target.bp.turnRateMultiplier, 0.85, 1.25);
      const shieldWeaveBonus = target.shieldCycleTimer > 0 ? 0.08 : 0;
      const abilityEvadeBonus = target.evasionBuffTimer > 0 ? target.evasionBuffBonus : 0;
      const telegraphDodgeBonus = p.fromTelegraph ? target.bp.evasionRating * 0.5 : 0;
      const distPenalty = clamp(dist / 220, 0, 0.36);

      const rawEvade =
        (target.bp.evasionRating * agilityBoost * 1.18 +
          shieldWeaveBonus +
          abilityEvadeBonus +
          telegraphDodgeBonus) *
        (0.78 + distPenalty) /
        (velocityCounter * (0.7 + 0.3 * lockTracking));
      const baseAcc = p.isBeam ? 0.92 : 0.88;
      const hitChance = clamp(baseAcc - rawEvade, 0.24, 0.96);

      const directHit = rng() < hitChance;
      const enemies = p.team === 0 ? team1 : team0;

      if (directHit) {
        const incidenceScale = 0.9 + rng() * 0.2;
        const hitDamage = p.damage * incidenceScale;
        const dealt = applyDamageToUnit(target, hitDamage, p.originX, p.originZ, attackerSpeed);
        if (p.lockRangeMultiplier >= 1.25) {
          target.harmonicDisruptTimer = 2.35;
        }
        if (attacker) {
          attacker.damageDealt += dealt;
          if (p.shieldBolsterAttacker && attacker.alive && attacker.shield < attacker.bp.maxShield) {
            attacker.shield = Math.min(attacker.bp.maxShield, attacker.shield + 1.05);
          }
          if (
            attacker.alive &&
            attacker.bp.factionId === 'archivists' &&
            (p.shieldBolsterAttacker ||
              attacker.bp.slotFormId === 'siege_monolith' ||
              attacker.bp.npcRole === 'aegis_bastion')
          ) {
            const allies = p.team === 0 ? team0 : team1;
            const isCoalition = allies.length > 10;
            const pulseAmount =
              attacker.bp.slotFormId === 'siege_monolith' || attacker.bp.npcRole === 'aegis_bastion'
                ? isCoalition
                  ? 4.75
                  : 3.1
                : isCoalition
                  ? 2.55
                  : 1.6;
            const maxRecipients = isCoalition ? 3 : 1;
            let healed = 0;
            for (const ally of allies) {
              if (healed >= maxRecipients) break;
              if (!ally.alive || ally.bp.id === attacker.bp.id || ally.bp.maxShield <= 0) continue;
              if (
                ally.shield < ally.bp.maxShield * 0.96 &&
                Math.hypot(ally.x - attacker.x, ally.z - attacker.z) <= 78
              ) {
                ally.shield = Math.min(ally.bp.maxShield, ally.shield + pulseAmount);
                healed++;
              }
            }
          }
        }
        if (p.splashRadius > 2.0) {
          for (const other of enemies) {
            if (!other.alive || other.bp.id === target.bp.id) continue;
            const sep = Math.hypot(other.x - target.x, other.z - target.z);
            if (sep <= p.splashRadius * 1.35) {
              const falloff = clamp(1 - sep / (p.splashRadius * 1.45), 0.12, 0.55);
              const splashDealt = applyDamageToUnit(
                other,
                hitDamage * falloff,
                p.originX,
                p.originZ,
                attackerSpeed,
              );
              if (attacker) attacker.damageDealt += splashDealt;
            }
          }
        }
      } else if (p.splashRadius >= 3.0) {
        // Heavy splash ordnance still clips evasive targets on near-misses, reduced by target evasion
        const nearMissScale = clamp((p.splashRadius / 26) * (1 - target.bp.evasionRating * 0.55), 0.12, 0.46);
        const splashDealt = applyDamageToUnit(
          target,
          p.damage * nearMissScale,
          p.originX,
          p.originZ,
          attackerSpeed,
        );
        if (attacker) attacker.damageDealt += splashDealt;
      }
    }

    elapsed += dt;
  }

  let team0Survivors = 0;
  let team1Survivors = 0;
  let team0DamageDealt = 0;
  let team1DamageDealt = 0;
  let team0HealthFrac = 0;
  let team1HealthFrac = 0;

  for (const u of team0) {
    team0DamageDealt += u.damageDealt;
    if (u.alive) {
      team0Survivors++;
      team0HealthFrac += (u.hull + u.shield) / Math.max(1, u.bp.maxHull + u.bp.maxShield);
    }
  }
  for (const u of team1) {
    team1DamageDealt += u.damageDealt;
    if (u.alive) {
      team1Survivors++;
      team1HealthFrac += (u.hull + u.shield) / Math.max(1, u.bp.maxHull + u.bp.maxShield);
    }
  }

  let winnerTeam: 0 | 1 | 'draw' = 'draw';
  if (team0Survivors > 0 && team1Survivors === 0) winnerTeam = 0;
  else if (team1Survivors > 0 && team0Survivors === 0) winnerTeam = 1;
  else if (Math.abs(team0HealthFrac - team1HealthFrac) > 0.05) {
    winnerTeam = team0HealthFrac > team1HealthFrac ? 0 : 1;
  }

  return {
    winnerTeam,
    durationSec: Number(elapsed.toFixed(2)),
    team0Survivors,
    team1Survivors,
    team0DamageDealt: Number(team0DamageDealt.toFixed(1)),
    team1DamageDealt: Number(team1DamageDealt.toFixed(1)),
  };
}

function getAllFactionPairs(): readonly [FactionId, FactionId][] {
  const pairs: [FactionId, FactionId][] = [];
  for (let i = 0; i < SIM_FACTION_ORDER.length; i++) {
    for (let j = i + 1; j < SIM_FACTION_ORDER.length; j++) {
      pairs.push([SIM_FACTION_ORDER[i]!, SIM_FACTION_ORDER[j]!]);
    }
  }
  return pairs;
}

function buildFactionMixedSquad(factionId: FactionId, suffix: string): CombatantBlueprint[] {
  const squad: CombatantBlueprint[] = [];
  for (const slot of SIM_SLOT_ORDER) {
    squad.push(vehicleToBlueprint(FACTION_VEHICLES[factionId][slot], suffix));
  }
  for (const role of FLEET_NPC_ROLES) {
    squad.push(npcToBlueprint(FACTION_NPC_PROFILES[factionId][role], suffix));
  }
  return squad;
}

export function runOneVsOneSuite(
  seed: number,
  mirrorMatchesPerPairSlot = 80,
  crossSlotMatchesPerPairCombo = 10,
): OneVsOneSuiteResult {
  const pairs = getAllFactionPairs();
  const factionWins = createZeroFactionRecord();
  const factionTotals = createZeroFactionRecord();
  const slotWins: Record<PlayerFormId, Record<FactionId, number>> = {
    cycle: createZeroFactionRecord(),
    hover_prism: createZeroFactionRecord(),
    delta_wing: createZeroFactionRecord(),
    siege_monolith: createZeroFactionRecord(),
  };
  const slotTotals: Record<PlayerFormId, Record<FactionId, number>> = {
    cycle: createZeroFactionRecord(),
    hover_prism: createZeroFactionRecord(),
    delta_wing: createZeroFactionRecord(),
    siege_monolith: createZeroFactionRecord(),
  };
  const slotDurationSum: Record<PlayerFormId, number> = {
    cycle: 0,
    hover_prism: 0,
    delta_wing: 0,
    siege_monolith: 0,
  };
  const slotDurationCount: Record<PlayerFormId, number> = {
    cycle: 0,
    hover_prism: 0,
    delta_wing: 0,
    siege_monolith: 0,
  };

  const pairwiseMatrix = createPairwiseMatrix();
  const pairwiseRecords: PairwiseRecord[] = [];
  let totalMatches = 0;
  let totalDuration = 0;
  let matchSeed = (seed ^ 0x13579bdf) >>> 0;

  for (const [facA, facB] of pairs) {
    let pairWinsA = 0;
    let pairWinsB = 0;
    let pairDraws = 0;
    let pairDuration = 0;

    // Mirror-slot duels
    for (const slot of SIM_SLOT_ORDER) {
      const bpA = vehicleToBlueprint(FACTION_VEHICLES[facA][slot], '_A');
      const bpB = vehicleToBlueprint(FACTION_VEHICLES[facB][slot], '_B');
      for (let m = 0; m < mirrorMatchesPerPairSlot; m++) {
        matchSeed = (matchSeed + 1013904223) >>> 0;
        const swap = m % 2 === 1;
        const res = swap
          ? simulateBattle([bpB], [bpA], matchSeed)
          : simulateBattle([bpA], [bpB], matchSeed);
        const aWon = swap ? res.winnerTeam === 1 : res.winnerTeam === 0;
        const bWon = swap ? res.winnerTeam === 0 : res.winnerTeam === 1;

        if (aWon) {
          pairWinsA++;
          factionWins[facA]++;
          slotWins[slot][facA]++;
        } else if (bWon) {
          pairWinsB++;
          factionWins[facB]++;
          slotWins[slot][facB]++;
        } else {
          pairDraws++;
          factionWins[facA] += 0.5;
          factionWins[facB] += 0.5;
          slotWins[slot][facA] += 0.5;
          slotWins[slot][facB] += 0.5;
        }
        factionTotals[facA]++;
        factionTotals[facB]++;
        slotTotals[slot][facA]++;
        slotTotals[slot][facB]++;
        slotDurationSum[slot] += res.durationSec;
        slotDurationCount[slot]++;
        pairDuration += res.durationSec;
        totalDuration += res.durationSec;
        totalMatches++;
      }
    }

    // Cross-slot open duels (all 16 combinations)
    for (const slotA of SIM_SLOT_ORDER) {
      for (const slotB of SIM_SLOT_ORDER) {
        const bpA = vehicleToBlueprint(FACTION_VEHICLES[facA][slotA], '_XA');
        const bpB = vehicleToBlueprint(FACTION_VEHICLES[facB][slotB], '_XB');
        for (let m = 0; m < crossSlotMatchesPerPairCombo; m++) {
          matchSeed = (matchSeed + 1664525) >>> 0;
          const swap = m % 2 === 1;
          const res = swap
            ? simulateBattle([bpB], [bpA], matchSeed)
            : simulateBattle([bpA], [bpB], matchSeed);
          const aWon = swap ? res.winnerTeam === 1 : res.winnerTeam === 0;
          const bWon = swap ? res.winnerTeam === 0 : res.winnerTeam === 1;
          if (aWon) {
            pairWinsA++;
            factionWins[facA]++;
          } else if (bWon) {
            pairWinsB++;
            factionWins[facB]++;
          } else {
            pairDraws++;
            factionWins[facA] += 0.5;
            factionWins[facB] += 0.5;
          }
          factionTotals[facA]++;
          factionTotals[facB]++;
          pairDuration += res.durationSec;
          totalDuration += res.durationSec;
          totalMatches++;
        }
      }
    }

    const pairTotal = pairWinsA + pairWinsB + pairDraws;
    const rateA = (pairWinsA + pairDraws * 0.5) / Math.max(1, pairTotal);
    pairwiseMatrix[facA][facB] = rateA;
    pairwiseMatrix[facB][facA] = 1 - rateA;
    pairwiseRecords.push({
      factionA: facA,
      factionB: facB,
      winsA: pairWinsA,
      winsB: pairWinsB,
      draws: pairDraws,
      totalMatches: pairTotal,
      winRateA: rateA,
      avgDurationSec: pairDuration / Math.max(1, pairTotal),
    });
  }

  const factionWinRates = createZeroFactionRecord();
  for (const fac of SIM_FACTION_ORDER) {
    factionWinRates[fac] = factionWins[fac] / Math.max(1, factionTotals[fac]);
    pairwiseMatrix[fac][fac] = 0.5;
  }

  const slotWinRates: Record<PlayerFormId, Record<FactionId, number>> = {
    cycle: createZeroFactionRecord(),
    hover_prism: createZeroFactionRecord(),
    delta_wing: createZeroFactionRecord(),
    siege_monolith: createZeroFactionRecord(),
  };
  const slotAvgTtkSec: Record<PlayerFormId, number> = {
    cycle: 0,
    hover_prism: 0,
    delta_wing: 0,
    siege_monolith: 0,
  };
  for (const slot of SIM_SLOT_ORDER) {
    slotAvgTtkSec[slot] = slotDurationSum[slot] / Math.max(1, slotDurationCount[slot]);
    for (const fac of SIM_FACTION_ORDER) {
      slotWinRates[slot][fac] = slotWins[slot][fac] / Math.max(1, slotTotals[slot][fac]);
    }
  }

  return {
    mirrorMatchesPerPairSlot,
    crossSlotMatchesPerPairCombo,
    totalMatches,
    factionWinRates,
    slotWinRates,
    pairwiseMatrix,
    pairwiseRecords,
    avgTtkSec: totalDuration / Math.max(1, totalMatches),
    slotAvgTtkSec,
  };
}

export function runFleetSkirmishSuite(
  seed: number,
  matchesPerPair = 100,
): FleetSkirmishSuiteResult {
  const pairs = getAllFactionPairs();
  const factionWins = createZeroFactionRecord();
  const factionTotals = createZeroFactionRecord();
  const pairwiseMatrix = createPairwiseMatrix();
  const pairwiseRecords: PairwiseRecord[] = [];
  let totalMatches = 0;
  let totalDuration = 0;
  let totalWinnerSurvivors = 0;
  let matchSeed = (seed ^ 0x2468ace1) >>> 0;

  for (const [facA, facB] of pairs) {
    const squadA = buildFactionMixedSquad(facA, '_FA');
    const squadB = buildFactionMixedSquad(facB, '_FB');
    let winsA = 0;
    let winsB = 0;
    let draws = 0;
    let pairDuration = 0;

    for (let m = 0; m < matchesPerPair; m++) {
      matchSeed = (matchSeed + 2246822519) >>> 0;
      const swap = m % 2 === 1;
      const res = swap
        ? simulateBattle(squadB, squadA, matchSeed)
        : simulateBattle(squadA, squadB, matchSeed);
      const aWon = swap ? res.winnerTeam === 1 : res.winnerTeam === 0;
      const bWon = swap ? res.winnerTeam === 0 : res.winnerTeam === 1;

      if (aWon) {
        winsA++;
        factionWins[facA]++;
        totalWinnerSurvivors += swap ? res.team1Survivors : res.team0Survivors;
      } else if (bWon) {
        winsB++;
        factionWins[facB]++;
        totalWinnerSurvivors += swap ? res.team0Survivors : res.team1Survivors;
      } else {
        draws++;
        factionWins[facA] += 0.5;
        factionWins[facB] += 0.5;
      }
      factionTotals[facA]++;
      factionTotals[facB]++;
      pairDuration += res.durationSec;
      totalDuration += res.durationSec;
      totalMatches++;
    }

    const rateA = (winsA + draws * 0.5) / Math.max(1, matchesPerPair);
    pairwiseMatrix[facA][facB] = rateA;
    pairwiseMatrix[facB][facA] = 1 - rateA;
    pairwiseRecords.push({
      factionA: facA,
      factionB: facB,
      winsA,
      winsB,
      draws,
      totalMatches: matchesPerPair,
      winRateA: rateA,
      avgDurationSec: pairDuration / Math.max(1, matchesPerPair),
    });
  }

  const factionWinRates = createZeroFactionRecord();
  for (const fac of SIM_FACTION_ORDER) {
    factionWinRates[fac] = factionWins[fac] / Math.max(1, factionTotals[fac]);
    pairwiseMatrix[fac][fac] = 0.5;
  }

  return {
    matchesPerPair,
    totalMatches,
    factionWinRates,
    pairwiseMatrix,
    pairwiseRecords,
    avgDurationSec: totalDuration / Math.max(1, totalMatches),
    avgWinnerSurvivors: totalWinnerSurvivors / Math.max(1, totalMatches),
  };
}

function buildCoalitionForce(coalitionId: CoalitionId): CombatantBlueprint[] {
  const [facA, facB] = COALITION_MEMBERS[coalitionId];
  const squadA = buildFactionMixedSquad(facA, `_${coalitionId}_0`);
  const squadB = buildFactionMixedSquad(facB, `_${coalitionId}_1`);
  const combined: CombatantBlueprint[] = [];
  const maxLen = Math.max(squadA.length, squadB.length);
  for (let i = 0; i < maxLen; i++) {
    if (i < squadA.length) combined.push(squadA[i]!);
    if (i < squadB.length) combined.push(squadB[i]!);
  }
  return combined;
}

export function runCoalitionWarSuite(
  seed: number,
  totalMatches = 160,
): CoalitionWarSuiteResult {
  const harmonicForce = buildCoalitionForce('harmonic_pact');
  const ironForce = buildCoalitionForce('iron_concord');
  let harmonicWins = 0;
  let ironWins = 0;
  let draws = 0;
  let totalDuration = 0;
  let matchSeed = (seed ^ 0x9e3779b9) >>> 0;

  for (let m = 0; m < totalMatches; m++) {
    matchSeed = (matchSeed + 3266489917) >>> 0;
    const swap = m % 2 === 1;
    const res = swap
      ? simulateBattle(ironForce, harmonicForce, matchSeed)
      : simulateBattle(harmonicForce, ironForce, matchSeed);
    const harmonicWon = swap ? res.winnerTeam === 1 : res.winnerTeam === 0;
    const ironWon = swap ? res.winnerTeam === 0 : res.winnerTeam === 1;
    if (harmonicWon) harmonicWins++;
    else if (ironWon) ironWins++;
    else draws++;
    totalDuration += res.durationSec;
  }

  const harmonicWinRate = (harmonicWins + draws * 0.5) / Math.max(1, totalMatches);
  return {
    totalMatches,
    harmonicPactWins: harmonicWins,
    ironConcordWins: ironWins,
    draws,
    harmonicPactWinRate: harmonicWinRate,
    ironConcordWinRate: 1 - harmonicWinRate,
    avgDurationSec: totalDuration / Math.max(1, totalMatches),
  };
}

export function runFullBalanceSuite(options: BalanceSuiteOptions = {}): FullBalanceReport {
  const seed = options.seed ?? 20260330;
  const oneVsOne = runOneVsOneSuite(
    seed,
    options.mirrorMatchesPerPairSlot ?? 80,
    options.crossSlotMatchesPerPairCombo ?? 10,
  );
  const fleetSkirmish = runFleetSkirmishSuite(seed, options.fleetMatchesPerPair ?? 100);
  const coalitionWar = runCoalitionWarSuite(seed, options.coalitionMatches ?? 160);

  const overallFactionWinRates = createZeroFactionRecord();
  const combinedPairwiseMatrix = createPairwiseMatrix();

  for (const fac of SIM_FACTION_ORDER) {
    overallFactionWinRates[fac] =
      (oneVsOne.factionWinRates[fac] + fleetSkirmish.factionWinRates[fac]) * 0.5;
    for (const opp of SIM_FACTION_ORDER) {
      combinedPairwiseMatrix[fac][opp] =
        fac === opp
          ? 0.5
          : (oneVsOne.pairwiseMatrix[fac][opp] + fleetSkirmish.pairwiseMatrix[fac][opp]) * 0.5;
    }
  }

  return {
    seed,
    oneVsOne,
    fleetSkirmish,
    coalitionWar,
    overallFactionWinRates,
    combinedPairwiseMatrix,
  };
}

function pct(rate: number): string {
  return `${(rate * 100).toFixed(1)}%`;
}

export function formatBalanceReport(report: FullBalanceReport): string {
  const lines: string[] = [];
  lines.push(`=== GLOW v0.033 HEADLESS FACTION BALANCE REPORT (seed=${report.seed}) ===`);
  lines.push('');
  lines.push('1. OVERALL FACTION WIN RATES (50% 1v1 + 50% 4v4 Fleet)');
  lines.push('Faction     | Overall | 1v1 Duel | 4v4 Fleet');
  lines.push('------------|---------|----------|----------');
  for (const fac of SIM_FACTION_ORDER) {
    lines.push(
      `${fac.padEnd(11)} | ${pct(report.overallFactionWinRates[fac]).padStart(7)} | ${pct(report.oneVsOne.factionWinRates[fac]).padStart(8)} | ${pct(report.fleetSkirmish.factionWinRates[fac]).padStart(9)}`,
    );
  }

  lines.push('');
  lines.push('2. PER-SLOT 1v1 MIRROR BALANCE (All 4 Vehicle Classes)');
  lines.push('Slot           | Weavers | Architects | Reclaimers | Archivists | Avg TTK');
  lines.push('---------------|---------|------------|------------|------------|--------');
  for (const slot of SIM_SLOT_ORDER) {
    const r = report.oneVsOne.slotWinRates[slot];
    lines.push(
      `${slot.padEnd(14)} | ${pct(r.weavers).padStart(7)} | ${pct(r.architects).padStart(10)} | ${pct(r.reclaimers).padStart(10)} | ${pct(r.archivists).padStart(10)} | ${report.oneVsOne.slotAvgTtkSec[slot].toFixed(1)}s`,
    );
  }

  lines.push('');
  lines.push('3. COMBINED PAIRWISE WIN-RATE MATRIX (Row vs Col)');
  lines.push('Row \\ Col   | Weavers | Architects | Reclaimers | Archivists');
  lines.push('------------|---------|------------|------------|-----------');
  for (const row of SIM_FACTION_ORDER) {
    const m = report.combinedPairwiseMatrix[row];
    lines.push(
      `${row.padEnd(11)} | ${pct(m.weavers).padStart(7)} | ${pct(m.architects).padStart(10)} | ${pct(m.reclaimers).padStart(10)} | ${pct(m.archivists).padStart(10)}`,
    );
  }

  lines.push('');
  lines.push('4. 2v2 COALITION WAR (Harmonic Pact vs Iron Concord)');
  lines.push(
    `Harmonic Pact (Weavers + Archivists): ${pct(report.coalitionWar.harmonicPactWinRate)} (${report.coalitionWar.harmonicPactWins}W)`,
  );
  lines.push(
    `Iron Concord  (Architects + Reclaimers): ${pct(report.coalitionWar.ironConcordWinRate)} (${report.coalitionWar.ironConcordWins}W)`,
  );
  lines.push(
    `Draws: ${report.coalitionWar.draws} | Total Matches: ${report.coalitionWar.totalMatches} | Avg Duration: ${report.coalitionWar.avgDurationSec.toFixed(1)}s`,
  );
  lines.push(
    `1v1 Total: ${report.oneVsOne.totalMatches} (Avg TTK ${report.oneVsOne.avgTtkSec.toFixed(1)}s) | 4v4 Fleet Total: ${report.fleetSkirmish.totalMatches} (Avg Duration ${report.fleetSkirmish.avgDurationSec.toFixed(1)}s, Avg Winner Survivors ${report.fleetSkirmish.avgWinnerSurvivors.toFixed(1)})`,
  );
  return lines.join('\n');
}
