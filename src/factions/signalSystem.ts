import * as THREE from 'three';
import type { ActorSystem } from '../actors/actorSystem.ts';
import type { WorldMapStore } from '../ui/worldMapData.ts';
import type { SectorManager } from '../world/sectorManager.ts';
import {
  FACTION_DEFINITIONS,
  biomeToOwnerFaction,
  type FactionId,
  type FactionSystem,
} from './factionSystem.ts';

export type FactionSignalKind =
  | 'accelerate_grand_plan'
  | 'data_courier'
  | 'clear_parcel'
  | 'silence_rival_gate';

export interface SignalOffer {
  readonly id: string;
  readonly kind: FactionSignalKind;
  readonly factionId: FactionId;
  readonly title: string;
  readonly objectiveText: string;
  readonly rewardSummary: string;
  readonly standingReward: number;
  /** Target megastructure/builder/structure/gate id in the loaded world. */
  readonly targetId: string;
  readonly targetPosition: readonly [number, number, number];
  readonly originGateId?: string;
  readonly destinationGateId?: string;
  readonly timeLimitSec?: number;
}

export interface ActiveFactionSignal extends SignalOffer {
  readonly acceptedAtSec: number;
  remainingSec: number | null;
  targetX: number;
  targetY: number;
  targetZ: number;
  builderOvercharged: boolean;
}

export interface SignalCompletionEvent {
  readonly signal: ActiveFactionSignal;
  readonly outcome: 'completed' | 'expired' | 'abandoned';
  readonly standingGain: number;
  readonly fullEnergySurge: boolean;
  readonly fullIntegritySurge: boolean;
  readonly spawnQuantaBurst: boolean;
  readonly position: THREE.Vector3;
}

export interface FactionSignalUpdateContext {
  readonly playerPos: THREE.Vector3;
  readonly sectorManager: SectorManager;
  readonly actorSystem: ActorSystem;
  readonly factionSystem: FactionSystem;
  readonly worldMapStore?: WorldMapStore;
}

export interface FactionSignalHudSnapshot {
  readonly active: {
    readonly id: string;
    readonly kind: FactionSignalKind;
    readonly factionId: FactionId;
    readonly factionCode: string;
    readonly accentCss: string;
    readonly title: string;
    readonly objectiveText: string;
    readonly distanceMeters: number;
    readonly bearingCompass: string;
    readonly remainingSec: number | null;
    readonly timeLimitSec: number | null;
  } | null;
  readonly completedCount: number;
  readonly availableCount: number;
}

export const COURIER_TIME_LIMIT_SEC = 75;
export const COURIER_AUTO_DELIVERY_RADIUS = 26;
export const COURIER_MIN_IDEAL_DIST = 260;
export const COURIER_MAX_IDEAL_DIST = 560;
export const GRAND_PLAN_NEARBY_RADIUS = 95;

const COMPASS_SECTORS: readonly string[] = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

/** Formats a world-space delta `(dx, dz)` into an 8-point compass bearing (`-Z` = North, `+X` = East). */
export function formatCompassBearing(dx: number, dz: number): string {
  if (dx * dx + dz * dz < 1e-4) return 'HERE';
  const angleRad = Math.atan2(dx, -dz);
  const normalized = ((angleRad / (Math.PI * 2)) % 1 + 1) % 1;
  const idx = Math.round(normalized * 8) % 8;
  return COMPASS_SECTORS[idx]!;
}

/**
 * Diegetic Faction Signals Engine:
 * Generates optional, zero-bloat world directives grounded strictly in real loaded
 * Relay Gates, staged Grand Plan megastructures, Builders, and rival architecture.
 */
export class FactionSignalSystem {
  private _activeSignal: ActiveFactionSignal | null = null;
  private _completedCount = 0;
  private _availableSignals: SignalOffer[] = [];
  private offerSeq = 1;

  get activeSignal(): ActiveFactionSignal | null {
    return this._activeSignal;
  }

  get completedCount(): number {
    return this._completedCount;
  }

  get availableSignals(): readonly SignalOffer[] {
    return this._availableSignals;
  }

  /**
   * Scans the actual loaded world (`SectorManager`, `ActorSystem`, `FactionSystem`) to synthesize
   * up to 4 deterministic live Faction Signal offers (1 per kinetic signal family when available).
   */
  generateOffers(
    playerPos: THREE.Vector3,
    sectorManager: SectorManager,
    actorSystem: ActorSystem,
    factionSystem: FactionSystem,
    preferredOriginGateId?: string,
  ): SignalOffer[] {
    const offers: SignalOffer[] = [];
    const gates = sectorManager.getRelayGatesInActiveSectors().filter((g) => g.live);
    const nonHostileGates = gates.filter((g) => factionSystem.getStance(g.factionId) !== 'hostile');

    // Resolve anchor gate (closest live non-hostile gate, or explicitly synced origin gate)
    const originGate =
      (preferredOriginGateId ? nonHostileGates.find((g) => g.gateId === preferredOriginGateId) : undefined) ??
      [...nonHostileGates].sort(
        (a, b) =>
          Math.hypot(a.position[0] - playerPos.x, a.position[2] - playerPos.z) -
          Math.hypot(b.position[0] - playerPos.x, b.position[2] - playerPos.z),
      )[0];

    // 1. DATA COURIER — carry live Data Packet from Origin Gate A -> Destination Gate B (260–560m)
    if (originGate && nonHostileGates.length >= 2) {
      const others = nonHostileGates
        .filter((g) => g.gateId !== originGate.gateId)
        .map((g) => ({
          gate: g,
          dist: Math.hypot(
            g.position[0] - originGate.position[0],
            g.position[2] - originGate.position[2],
          ),
        }));
      const ideal = others
        .filter((o) => o.dist >= COURIER_MIN_IDEAL_DIST && o.dist <= COURIER_MAX_IDEAL_DIST)
        .sort((a, b) => Math.abs(a.dist - 360) - Math.abs(b.dist - 360));
      const fallback = [...others].sort((a, b) => b.dist - a.dist);
      const dest = ideal[0] ?? fallback[0];
      if (dest && dest.dist >= 120) {
        const def = FACTION_DEFINITIONS[originGate.factionId];
        const destDef = FACTION_DEFINITIONS[dest.gate.factionId];
        offers.push({
          id: `sig_courier_${originGate.gateId}_${dest.gate.gateId}`,
          kind: 'data_courier',
          factionId: originGate.factionId,
          title: `DATA COURIER · ${destDef.shortCode} GATE`,
          objectiveText: `Carry live packet ${Math.round(dest.dist)}m to ${destDef.displayName} Relay Gate`,
          rewardSummary: '+25 STANDING · FULL ENERGY SURGE',
          standingReward: 25,
          targetId: dest.gate.gateId,
          targetPosition: [dest.gate.position[0], dest.gate.position[1] + 4.0, dest.gate.position[2]],
          originGateId: originGate.gateId,
          destinationGateId: dest.gate.gateId,
          timeLimitSec: COURIER_TIME_LIMIT_SEC,
        });
        void def;
      }
    }

    // 2. ACCELERATE GRAND PLAN — overcharge a targeted Grand Plan Builder [E] or witness stage advance
    const activeBuilders = actorSystem
      .getSyncableActors()
      .filter(
        (a) =>
          a.role === 'builder' &&
          factionSystem.getStance(a.factionId) !== 'hostile',
      )
      .sort((a, b) => a.position.distanceTo(playerPos) - b.position.distanceTo(playerPos));
    const stagedMegas = sectorManager
      .getMegastructuresInActiveSectors()
      .filter((m) => m.currentStage < 4)
      .sort(
        (a, b) =>
          Math.hypot(a.center[0] - playerPos.x, a.center[2] - playerPos.z) -
          Math.hypot(b.center[0] - playerPos.x, b.center[2] - playerPos.z),
      );

    const targetBuilder =
      activeBuilders.find((b) => b.builderTaskKind === 'stage_expansion') ?? activeBuilders[0];
    const targetMega = stagedMegas[0];
    if (targetBuilder || targetMega) {
      const fid = targetBuilder
        ? targetBuilder.factionId
        : (targetMega!.hybridFactionId ?? biomeToOwnerFaction(targetMega!.biomeId));
      const pos: readonly [number, number, number] = targetBuilder
        ? [targetBuilder.position.x, targetBuilder.position.y, targetBuilder.position.z]
        : [targetMega!.center[0], targetMega!.center[1] + 6, targetMega!.center[2]];
      const targetId = targetBuilder?.grandPlanMegaId ?? targetMega?.id ?? targetBuilder!.id;
      const def = FACTION_DEFINITIONS[fid];
      offers.push({
        id: `sig_gp_${targetId}`,
        kind: 'accelerate_grand_plan',
        factionId: fid,
        title: `ACCELERATE ${def.shortCode} GRAND PLAN`,
        objectiveText: 'Overcharge a Builder [E] or assist a Grand Plan stage expansion',
        rewardSummary: '+22 STANDING · FULL ENERGY & INTEGRITY',
        standingReward: 22,
        targetId,
        targetPosition: pos,
      });
    }

    // 3. CLEAR PARCEL — shatter a marked rival spire/monolith so allied Builders can claim the lot
    const sponsorFaction: FactionId = originGate?.factionId ?? 'weavers';
    const rivalFaction: FactionId = FACTION_DEFINITIONS[sponsorFaction].rival;
    const liveDestructibles = sectorManager.getLiveDestructiblesInActiveSectors();
    let bestSpire: { id: string; pos: THREE.Vector3; dist: number; owner: FactionId } | null = null;
    for (const { sector, part } of liveDestructibles) {
      if (
        part.spec.kind !== 'pylon' &&
        part.spec.kind !== 'monolith' &&
        part.spec.kind !== 'tower'
      ) {
        continue;
      }
      const owner = part.spec.factionId ?? biomeToOwnerFaction(sector.biomeId);
      if (owner === sponsorFaction) continue;
      const dist = part.mesh.position.distanceTo(playerPos);
      if (dist < 24 || dist > 380) continue;
      const rivalBonus = owner === rivalFaction ? -90 : 0;
      const score = dist + rivalBonus;
      if (!bestSpire || score < bestSpire.dist) {
        bestSpire = {
          id: part.spec.id,
          pos: part.mesh.position.clone(),
          dist: score,
          owner,
        };
      }
    }
    if (bestSpire) {
      const rivalDef = FACTION_DEFINITIONS[bestSpire.owner];
      offers.push({
        id: `sig_clear_${bestSpire.id}`,
        kind: 'clear_parcel',
        factionId: sponsorFaction,
        title: `CLEAR ${rivalDef.shortCode} PARCEL`,
        objectiveText: `Shatter marked ${rivalDef.displayName} spire for allied Builders`,
        rewardSummary: '+20 STANDING · QUANTA BURST',
        standingReward: 20,
        targetId: bestSpire.id,
        targetPosition: [bestSpire.pos.x, bestSpire.pos.y + 4, bestSpire.pos.z],
      });
    }

    // 4. SILENCE RIVAL GATE — destroy a marked rival Relay Gate
    const rivalGates = gates
      .filter((g) => g.factionId !== sponsorFaction)
      .sort((a, b) => {
        const aRival = a.factionId === rivalFaction ? -180 : 0;
        const bRival = b.factionId === rivalFaction ? -180 : 0;
        const da = Math.hypot(a.position[0] - playerPos.x, a.position[2] - playerPos.z) + aRival;
        const db = Math.hypot(b.position[0] - playerPos.x, b.position[2] - playerPos.z) + bRival;
        return da - db;
      });
    const targetGate = rivalGates[0];
    if (targetGate) {
      const targetDef = FACTION_DEFINITIONS[targetGate.factionId];
      offers.push({
        id: `sig_silence_${targetGate.gateId}`,
        kind: 'silence_rival_gate',
        factionId: sponsorFaction,
        title: `SILENCE ${targetDef.shortCode} RELAY GATE`,
        objectiveText: `Demolish ${targetDef.displayName} Relay Gate to halt local spawns`,
        rewardSummary: '+28 STANDING · SPAWN SUPPRESSION',
        standingReward: 28,
        targetId: targetGate.gateId,
        targetPosition: [targetGate.position[0], targetGate.position[1] + 8, targetGate.position[2]],
      });
    }

    this._availableSignals = offers;
    return offers;
  }

  /** Accepts a live Signal offer and marks it active. */
  acceptSignal(offer: SignalOffer, nowSec = 0): ActiveFactionSignal {
    const active: ActiveFactionSignal = {
      ...offer,
      id: `${offer.id}_${this.offerSeq++}`,
      acceptedAtSec: nowSec,
      remainingSec: offer.timeLimitSec ?? null,
      targetX: offer.targetPosition[0],
      targetY: offer.targetPosition[1],
      targetZ: offer.targetPosition[2],
      builderOvercharged: false,
    };
    this._activeSignal = active;
    return active;
  }

  /** Abandons the current active signal cleanly. */
  abandonSignal(worldMapStore?: WorldMapStore): SignalCompletionEvent | null {
    const sig = this._activeSignal;
    if (!sig) return null;
    this._activeSignal = null;
    worldMapStore?.setActiveSignalWaypoint(null);
    return {
      signal: sig,
      outcome: 'abandoned',
      standingGain: 0,
      fullEnergySurge: false,
      fullIntegritySurge: false,
      spawnQuantaBurst: false,
      position: new THREE.Vector3(sig.targetX, sig.targetY, sig.targetZ),
    };
  }

  private finalizeCompleted(
    sig: ActiveFactionSignal,
    pos?: THREE.Vector3,
    worldMapStore?: WorldMapStore,
  ): SignalCompletionEvent {
    this._activeSignal = null;
    this._completedCount++;
    worldMapStore?.setActiveSignalWaypoint(null);
    return {
      signal: sig,
      outcome: 'completed',
      standingGain: sig.standingReward,
      fullEnergySurge: sig.kind === 'accelerate_grand_plan' || sig.kind === 'data_courier',
      fullIntegritySurge: sig.kind === 'accelerate_grand_plan',
      spawnQuantaBurst: sig.kind === 'clear_parcel',
      position: pos ? pos.clone() : new THREE.Vector3(sig.targetX, sig.targetY, sig.targetZ),
    };
  }

  private finalizeExpired(
    sig: ActiveFactionSignal,
    pos?: THREE.Vector3,
    worldMapStore?: WorldMapStore,
  ): SignalCompletionEvent {
    this._activeSignal = null;
    worldMapStore?.setActiveSignalWaypoint(null);
    return {
      signal: sig,
      outcome: 'expired',
      standingGain: 0,
      fullEnergySurge: false,
      fullIntegritySurge: false,
      spawnQuantaBurst: false,
      position: pos ? pos.clone() : new THREE.Vector3(sig.targetX, sig.targetY, sig.targetZ),
    };
  }

  /** Completes an active `data_courier` signal when arriving at Destination Relay Gate B. */
  completeActiveCourierDelivery(
    playerPos: THREE.Vector3,
    worldMapStore?: WorldMapStore,
  ): SignalCompletionEvent | null {
    const sig = this._activeSignal;
    if (!sig || sig.kind !== 'data_courier') return null;
    return this.finalizeCompleted(sig, playerPos, worldMapStore);
  }

  /** Called when the player overcharges a Builder Drone via `[E]`. */
  notifyBuilderOvercharged(
    builderId: string,
    grandPlanMegaId?: string | null,
    worldMapStore?: WorldMapStore,
  ): SignalCompletionEvent | null {
    const sig = this._activeSignal;
    if (!sig || sig.kind !== 'accelerate_grand_plan') return null;
    if (
      sig.targetId === builderId ||
      (grandPlanMegaId && sig.targetId === grandPlanMegaId) ||
      sig.targetId.startsWith('mega_')
    ) {
      sig.builderOvercharged = true;
      return this.finalizeCompleted(sig, undefined, worldMapStore);
    }
    return null;
  }

  /** Called when a player-assisted Grand Plan megastructure stage advances. */
  notifyGrandPlanStageAdvanced(
    megastructureId: string,
    playerPos: THREE.Vector3,
    worldMapStore?: WorldMapStore,
    assistedByPlayer = true,
  ): SignalCompletionEvent | null {
    if (!assistedByPlayer) return null;
    const sig = this._activeSignal;
    if (!sig || sig.kind !== 'accelerate_grand_plan') return null;
    const dist = Math.hypot(playerPos.x - sig.targetX, playerPos.z - sig.targetZ);
    if (sig.targetId === megastructureId || dist <= GRAND_PLAN_NEARBY_RADIUS) {
      return this.finalizeCompleted(sig, playerPos, worldMapStore);
    }
    return null;
  }

  /** Called when a destructible world structure is shattered. */
  notifyStructureDestroyed(
    nodeId: string,
    worldMapStore?: WorldMapStore,
    byPlayer = true,
  ): SignalCompletionEvent | null {
    const sig = this._activeSignal;
    if (!sig || sig.kind !== 'clear_parcel') return null;
    if (sig.targetId === nodeId) {
      if (!byPlayer) {
        return this.finalizeExpired(sig, undefined, worldMapStore);
      }
      return this.finalizeCompleted(sig, undefined, worldMapStore);
    }
    return null;
  }

  /** Called when a Faction Relay Gate is destroyed/silenced. */
  notifyGateDestroyed(
    gateId: string,
    worldMapStore?: WorldMapStore,
    byPlayer = true,
  ): SignalCompletionEvent | null {
    const sig = this._activeSignal;
    if (!sig) return null;
    if (sig.kind === 'silence_rival_gate' && sig.targetId === gateId) {
      if (!byPlayer) {
        return this.finalizeExpired(sig, undefined, worldMapStore);
      }
      return this.finalizeCompleted(sig, undefined, worldMapStore);
    }
    // If a Data Courier's destination gate is destroyed mid-run, expire gracefully
    if (sig.kind === 'data_courier' && sig.targetId === gateId) {
      return this.finalizeExpired(sig, undefined, worldMapStore);
    }
    return null;
  }

  /** Advances courier countdown, proximity arrival, and live target tracking. */
  update(dt: number, ctx: FactionSignalUpdateContext): SignalCompletionEvent | null {
    const sig = this._activeSignal;
    if (!sig) {
      ctx.worldMapStore?.setActiveSignalWaypoint(null);
      return null;
    }

    const safeDt = Math.max(0, Math.min(dt, 0.1));

    if (sig.kind === 'data_courier') {
      const horizDist = Math.hypot(ctx.playerPos.x - sig.targetX, ctx.playerPos.z - sig.targetZ);
      if (horizDist <= COURIER_AUTO_DELIVERY_RADIUS) {
        return this.finalizeCompleted(sig, ctx.playerPos, ctx.worldMapStore);
      }
      if (sig.remainingSec !== null) {
        sig.remainingSec = Math.max(0, sig.remainingSec - safeDt);
        if (sig.remainingSec <= 0) {
          return this.finalizeExpired(sig, ctx.playerPos, ctx.worldMapStore);
        }
      }
    } else if (sig.kind === 'accelerate_grand_plan') {
      // Track live Grand Plan Builder coordinates dynamically if one is active
      const builders = ctx.actorSystem.getSyncableActors();
      const matchedBuilder = builders.find(
        (b) => b.role === 'builder' && (b.id === sig.targetId || b.grandPlanMegaId === sig.targetId),
      );
      if (matchedBuilder) {
        sig.targetX = matchedBuilder.position.x;
        sig.targetY = matchedBuilder.position.y;
        sig.targetZ = matchedBuilder.position.z;
      }
    } else if (sig.kind === 'clear_parcel') {
      // If the marked spire disappeared without a player-attributed kill, expire cleanly (no free reward)
      const stillExists = ctx.sectorManager.findDestructibleById(sig.targetId);
      let partLoaded = false;
      for (const sec of ctx.sectorManager.getActiveSectors()) {
        if (sec.destructibleParts.has(sig.targetId)) {
          partLoaded = true;
          break;
        }
      }
      if (partLoaded && !stillExists) {
        return this.finalizeExpired(sig, undefined, ctx.worldMapStore);
      }
    } else if (sig.kind === 'silence_rival_gate') {
      const gate = ctx.sectorManager
        .getRelayGatesInActiveSectors()
        .find((g) => g.gateId === sig.targetId);
      if (gate && !gate.live) {
        return this.finalizeExpired(sig, undefined, ctx.worldMapStore);
      }
    }

    if (ctx.worldMapStore) {
      this.syncToWorldMap(ctx.worldMapStore);
    }
    return null;
  }

  /** Syncs the active Faction Signal waypoint onto `WorldMapStore` (`kind: 'active_signal'`). */
  syncToWorldMap(worldMapStore: WorldMapStore): void {
    const sig = this._activeSignal;
    if (!sig) {
      worldMapStore.setActiveSignalWaypoint(null);
      return;
    }
    const def = FACTION_DEFINITIONS[sig.factionId];
    worldMapStore.setActiveSignalWaypoint({
      id: `waypoint_${sig.id}`,
      kind: 'active_signal',
      signalId: sig.id,
      title: sig.title,
      objectiveText: sig.objectiveText,
      factionId: sig.factionId,
      x: sig.targetX,
      z: sig.targetZ,
      accentCss: def.cssColor,
    });
  }

  /** Produces a compact HUD snapshot for the docked Signal Tracker card. */
  getHudSnapshot(playerPos: THREE.Vector3): FactionSignalHudSnapshot {
    const sig = this._activeSignal;
    if (!sig) {
      return {
        active: null,
        completedCount: this._completedCount,
        availableCount: this._availableSignals.length,
      };
    }
    const def = FACTION_DEFINITIONS[sig.factionId];
    const dx = sig.targetX - playerPos.x;
    const dz = sig.targetZ - playerPos.z;
    return {
      active: {
        id: sig.id,
        kind: sig.kind,
        factionId: sig.factionId,
        factionCode: def.shortCode,
        accentCss: def.cssColor,
        title: sig.title,
        objectiveText: sig.objectiveText,
        distanceMeters: Math.round(Math.hypot(dx, dz)),
        bearingCompass: formatCompassBearing(dx, dz),
        remainingSec: sig.remainingSec,
        timeLimitSec: sig.timeLimitSec ?? null,
      },
      completedCount: this._completedCount,
      availableCount: this._availableSignals.length,
    };
  }

  reset(worldMapStore?: WorldMapStore): void {
    this._activeSignal = null;
    this._availableSignals = [];
    this._completedCount = 0;
    worldMapStore?.setActiveSignalWaypoint(null);
  }
}
