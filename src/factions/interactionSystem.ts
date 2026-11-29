import * as THREE from 'three';
import type { ActorSystem } from '../actors/actorSystem.ts';
import type { AudioEngine } from '../audio/audioEngine.ts';
import type { DataStreamSystem } from '../fx/dataStreamSystem.ts';
import type { SyncRingFx } from '../fx/syncFx.ts';
import type { CycleController } from '../player/cycleController.ts';
import type { EnergyPool } from '../player/energyPool.ts';
import type { OnboardingGuideOverlay } from '../ui/onboardingGuide.ts';
import type { WorldMapStore } from '../ui/worldMapData.ts';
import type { SectorManager } from '../world/sectorManager.ts';
import { FACTION_DEFINITIONS, type FactionId, type FactionSystem } from './factionSystem.ts';
import {
  formatCompassBearing,
  type ActiveFactionSignal,
  type FactionSignalSystem,
  type SignalCompletionEvent,
} from './signalSystem.ts';

export type SyncTargetKind =
  | 'builder_overcharge'
  | 'actor_handshake'
  | 'ai_pilot_handshake'
  | 'relay_gate_sync'
  | 'signal_delivery';

export interface AiWingmanCandidate {
  readonly pilotId: number;
  readonly name: string;
  readonly factionId: FactionId;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly isWingman?: boolean;
  readonly hostile?: boolean;
}

export interface SyncCandidate {
  readonly kind: SyncTargetKind;
  readonly targetId: string;
  readonly aiPilotId?: number;
  readonly label: string;
  readonly promptText: string;
  readonly factionId: FactionId;
  readonly position: THREE.Vector3;
  readonly distance: number;
  readonly energyCost: number;
}

export interface RevealedPoiInfo {
  readonly id: string;
  readonly kind: 'relic_shrine' | 'blueprint_vault' | 'grand_plan';
  readonly label: string;
  readonly position: THREE.Vector3;
  readonly distanceMeters: number;
  readonly bearingCompass: string;
  readonly accentCss: string;
}

export interface SyncInteractionResult {
  readonly ok: boolean;
  readonly kind: SyncTargetKind;
  readonly reason?: 'insufficient_energy' | 'on_cooldown' | 'target_missing';
  readonly toastMessage: string;
  readonly accentColor: string;
  readonly standingDelta: number;
  readonly energyDelta: number;
  readonly integrityDelta: number;
  readonly revealedPoi?: RevealedPoiInfo | null;
  readonly acceptedSignal?: ActiveFactionSignal | null;
  readonly completedSignal?: SignalCompletionEvent | null;
  readonly cooldownRemaining?: number;
}

export interface SyncInteractionContext {
  readonly nowSec: number;
  readonly playerPos: THREE.Vector3;
  readonly actorSystem: ActorSystem;
  readonly sectorManager: SectorManager;
  readonly factionSystem: FactionSystem;
  readonly energyPool: EnergyPool;
  readonly controller: CycleController;
  readonly signalSystem?: FactionSignalSystem;
  readonly worldMapStore?: WorldMapStore;
  readonly dataStreamSystem?: DataStreamSystem;
  readonly syncRingFx?: SyncRingFx;
  readonly audio?: AudioEngine;
  readonly onboarding?: OnboardingGuideOverlay;
  readonly state: SyncInteractionState;
  readonly onAiWingmanHandshake?: (pilotId: number, durationSec: number) => boolean | void;
}

export const SIGNAL_DELIVERY_RADIUS = 28;
export const BUILDER_OVERCHARGE_RADIUS = 30;
export const RELAY_GATE_SYNC_RADIUS = 28;
export const AI_PILOT_HANDSHAKE_RADIUS = 34;
export const AI_WINGMAN_ESCORT_DURATION_SEC = 45;
export const ACTOR_HANDSHAKE_RADIUS = 30;
const MAX_VERTICAL_SYNC_REACH = 38;

export const BUILDER_OVERCHARGE_ENERGY_COST = 14;
export const BUILDER_OVERCHARGE_LOCKOUT_SEC = 0.6;
export const BUILDER_OVERCHARGE_DURATION_SEC = 8.0;
export const BUILDER_OVERCHARGE_SPEED_MULT = 3.0;
export const BUILDER_OVERCHARGE_STANDING = 12;

export const HANDSHAKE_COOLDOWN_SEC = 3.0;
export const HANDSHAKE_PING_DURATION_SEC = 16.0;

export const GATE_RECHARGE_COOLDOWN_SEC = 12.0;
export const GATE_RECHARGE_ENERGY = 55;
export const GATE_RECHARGE_INTEGRITY = 35;
export const GATE_FIRST_SYNC_STANDING = 4;

/** Tracks per-actor handshake cooldowns, per-gate recharge cooldowns, and first-sync standing bonuses. */
export class SyncInteractionState {
  readonly handshakeLastAt = new Map<string, number>();
  readonly gateRechargeLastAt = new Map<string, number>();
  readonly firstSyncedGates = new Set<string>();

  reset(): void {
    this.handshakeLastAt.clear();
    this.gateRechargeLastAt.clear();
    this.firstSyncedGates.clear();
  }
}

function withinSyncReach(
  playerPos: THREE.Vector3,
  tx: number,
  ty: number,
  tz: number,
  radius: number,
): number | null {
  const horiz = Math.hypot(tx - playerPos.x, tz - playerPos.z);
  if (horiz > radius) return null;
  if (Math.abs(ty - playerPos.y) > MAX_VERTICAL_SYNC_REACH) return null;
  return horiz;
}

/**
 * Finds the highest-priority `[E]` Direct Sync interaction candidate near `playerPos`:
 * 1. `signal_delivery` (<= 28m of active Data Courier destination Relay Gate)
 * 2. `builder_overcharge` (<= 30m of nearest non-hostile Builder Drone)
 * 3. `relay_gate_sync` (<= 28m of nearest live non-hostile Relay Gate)
 * 4. `ai_pilot_handshake` (<= 34m of nearest non-hostile AI Pilot for 45s Escort Wingman)
 * 5. `actor_handshake` (<= 30m of nearest non-hostile Harvester or other friendly actor)
 */
export function findNearestSyncCandidate(
  playerPos: THREE.Vector3,
  actorSystem: ActorSystem,
  sectorManager: SectorManager,
  factionSystem: FactionSystem,
  activeSignal: ActiveFactionSignal | null,
  aiPilots?: readonly AiWingmanCandidate[],
): SyncCandidate | null {
  // Priority 1: Active Data Courier delivery at destination Relay Gate (<= 28m)
  if (activeSignal && activeSignal.kind === 'data_courier') {
    const d = withinSyncReach(
      playerPos,
      activeSignal.targetX,
      activeSignal.targetY,
      activeSignal.targetZ,
      SIGNAL_DELIVERY_RADIUS,
    );
    if (d !== null) {
      const def = FACTION_DEFINITIONS[activeSignal.factionId];
      return {
        kind: 'signal_delivery',
        targetId: activeSignal.targetId,
        label: `${def.shortCode} RELAY GATE`,
        promptText: `[E] DELIVER DATA PACKET · ${def.shortCode} RELAY GATE (+${activeSignal.standingReward} STANDING)`,
        factionId: activeSignal.factionId,
        position: new THREE.Vector3(activeSignal.targetX, activeSignal.targetY, activeSignal.targetZ),
        distance: d,
        energyCost: 0,
      };
    }
  }

  const actors = actorSystem.getSyncableActors();

  // Priority 2: Nearest non-hostile Builder Drone (<= 30m)
  let bestBuilder: SyncCandidate | null = null;
  for (const actor of actors) {
    if (actor.role !== 'builder') continue;
    if (factionSystem.getStance(actor.factionId) === 'hostile') continue;
    const d = withinSyncReach(
      playerPos,
      actor.position.x,
      actor.position.y,
      actor.position.z,
      BUILDER_OVERCHARGE_RADIUS,
    );
    if (d === null) continue;
    if (!bestBuilder || d < bestBuilder.distance) {
      const def = FACTION_DEFINITIONS[actor.factionId];
      bestBuilder = {
        kind: 'builder_overcharge',
        targetId: actor.id,
        label: `${def.shortCode} BUILDER`,
        promptText: `[E] OVERCHARGE ${def.shortCode} BUILDER (${BUILDER_OVERCHARGE_ENERGY_COST} E → 3× SPEED · +STANDING)`,
        factionId: actor.factionId,
        position: actor.position.clone(),
        distance: d,
        energyCost: BUILDER_OVERCHARGE_ENERGY_COST,
      };
    }
  }
  if (bestBuilder) return bestBuilder;

  // Priority 3: Nearest live non-hostile Relay Gate (<= 28m)
  let bestGate: SyncCandidate | null = null;
  for (const gate of sectorManager.getRelayGatesInActiveSectors()) {
    if (!gate.live) continue;
    if (factionSystem.getStance(gate.factionId) === 'hostile') continue;
    const d = withinSyncReach(
      playerPos,
      gate.position[0],
      gate.position[1],
      gate.position[2],
      RELAY_GATE_SYNC_RADIUS,
    );
    if (d === null) continue;
    if (!bestGate || d < bestGate.distance) {
      const def = FACTION_DEFINITIONS[gate.factionId];
      bestGate = {
        kind: 'relay_gate_sync',
        targetId: gate.gateId,
        label: `${def.shortCode} RELAY GATE`,
        promptText: `[E] SYNC ${def.shortCode} RELAY GATE (RECHARGE + SIGNAL)`,
        factionId: gate.factionId,
        position: new THREE.Vector3(gate.position[0], gate.position[1] + 2.5, gate.position[2]),
        distance: d,
        energyCost: 0,
      };
    }
  }
  if (bestGate) return bestGate;

  // Priority 4: Nearest non-hostile autonomous AI Pilot (<= 34m -> 45s Escort Wingman!)
  if (aiPilots && aiPilots.length > 0) {
    let bestAi: SyncCandidate | null = null;
    for (const ai of aiPilots) {
      if (ai.hostile) continue;
      if (factionSystem.getStance(ai.factionId) === 'hostile') continue;
      const d = withinSyncReach(playerPos, ai.x, ai.y, ai.z, AI_PILOT_HANDSHAKE_RADIUS);
      if (d === null) continue;
      if (!bestAi || d < bestAi.distance) {
        bestAi = {
          kind: 'ai_pilot_handshake',
          targetId: `ai_pilot:${ai.pilotId}`,
          aiPilotId: ai.pilotId,
          label: ai.name,
          promptText: `[E] HANDSHAKE PING ${ai.name} (${AI_WINGMAN_ESCORT_DURATION_SEC}S ESCORT WINGMAN)`,
          factionId: ai.factionId,
          position: new THREE.Vector3(ai.x, ai.y + 1.5, ai.z),
          distance: d,
          energyCost: 0,
        };
      }
    }
    if (bestAi) return bestAi;
  }

  // Priority 5: Nearest non-hostile Harvester or other friendly actor (<= 30m)
  let bestFriendly: SyncCandidate | null = null;
  for (const actor of actors) {
    if (actor.role === 'enforcer' || actor.role === 'builder') continue;
    if (factionSystem.getStance(actor.factionId) === 'hostile') continue;
    const d = withinSyncReach(
      playerPos,
      actor.position.x,
      actor.position.y,
      actor.position.z,
      ACTOR_HANDSHAKE_RADIUS,
    );
    if (d === null) continue;
    if (!bestFriendly || d < bestFriendly.distance) {
      const def = FACTION_DEFINITIONS[actor.factionId];
      bestFriendly = {
        kind: 'actor_handshake',
        targetId: actor.id,
        label: `${def.shortCode} ${actor.role.toUpperCase()}`,
        promptText: `[E] HANDSHAKE PING ${def.shortCode} (REVEAL NEARBY POIs)`,
        factionId: actor.factionId,
        position: actor.position.clone(),
        distance: d,
        energyCost: 0,
      };
    }
  }

  return bestFriendly;
}

/** Finds the nearest unclaimed Relic Shrine, live Blueprint Vault, or active Grand Plan for Handshake Ping. */
function findNearestRevealablePoi(
  originPos: THREE.Vector3,
  sectorManager: SectorManager,
): RevealedPoiInfo | null {
  let best: RevealedPoiInfo | null = null;
  const consider = (
    id: string,
    kind: RevealedPoiInfo['kind'],
    label: string,
    px: number,
    py: number,
    pz: number,
    accentCss: string,
  ): void => {
    const dx = px - originPos.x;
    const dz = pz - originPos.z;
    const dist = Math.hypot(dx, dz);
    if (best && dist >= best.distanceMeters) return;
    best = {
      id,
      kind,
      label,
      position: new THREE.Vector3(px, py, pz),
      distanceMeters: Math.round(dist),
      bearingCompass: formatCompassBearing(dx, dz),
      accentCss,
    };
  };

  for (const shrine of sectorManager.getRelicShrinesInActiveSectors()) {
    if (shrine.claimed) continue;
    consider(
      shrine.spec.shrineId,
      'relic_shrine',
      'RELIC SHRINE',
      shrine.spec.position[0],
      shrine.spec.position[1] + 3.5,
      shrine.spec.position[2],
      shrine.spec.accentCss,
    );
  }

  for (const vault of sectorManager.getBlueprintVaultsInActiveSectors()) {
    if (!vault.live) continue;
    consider(
      vault.vaultId,
      'blueprint_vault',
      'BLUEPRINT VAULT',
      vault.position[0],
      vault.position[1] + 4.0,
      vault.position[2],
      '#ffbe2e',
    );
  }

  for (const mega of sectorManager.getMegastructuresInActiveSectors()) {
    if (mega.currentStage >= 4) continue;
    consider(
      mega.id,
      'grand_plan',
      'GRAND PLAN SITE',
      mega.center[0],
      mega.center[1] + 6.0,
      mega.center[2],
      '#2cf6ff',
    );
  }

  return best;
}

/**
 * Executes a resolved `[E]` Direct Sync interaction (Builder Overcharge, Actor Handshake Ping,
 * Relay Gate Sync, or Data Courier Signal Delivery) with full FX, audio, standing & onboarding hooks.
 */
export function executeSyncInteraction(
  candidate: SyncCandidate,
  ctx: SyncInteractionContext,
): SyncInteractionResult {
  const def = FACTION_DEFINITIONS[candidate.factionId];

  // 1. Signal Delivery (Data Courier arriving at Destination Relay Gate B)
  if (candidate.kind === 'signal_delivery') {
    const completed = ctx.signalSystem?.completeActiveCourierDelivery(
      ctx.playerPos,
      ctx.worldMapStore,
    );
    if (!completed) {
      return {
        ok: false,
        kind: candidate.kind,
        reason: 'target_missing',
        toastMessage: 'NO ACTIVE COURIER PACKET TO DELIVER',
        accentColor: '#ff942e',
        standingDelta: 0,
        energyDelta: 0,
        integrityDelta: 0,
      };
    }

    ctx.factionSystem.adjustStanding(
      completed.signal.factionId,
      completed.standingGain,
      'signal_complete',
    );
    const energyDelta = completed.fullEnergySurge
      ? ctx.energyPool.add(ctx.energyPool.maxEnergy)
      : 0;
    const integrityDelta = completed.fullIntegritySurge
      ? ctx.controller.healIntegrity(ctx.controller.maxIntegrity)
      : 0;
    ctx.dataStreamSystem?.emitStream(
      ctx.playerPos,
      candidate.position,
      def.glowHex,
      'builder_blueprint',
      1.75,
    );
    ctx.syncRingFx?.trigger(candidate.position, 'signal_complete', def.glowHex);
    ctx.audio?.playSyncPulse('signal_complete');
    ctx.onboarding?.markCompleted('actor_sync');

    return {
      ok: true,
      kind: candidate.kind,
      toastMessage: `DATA DELIVERED · +${completed.standingGain} ${def.shortCode} STANDING · ENERGY SURGE`,
      accentColor: '#ffbe2e',
      standingDelta: completed.standingGain,
      energyDelta,
      integrityDelta,
      completedSignal: completed,
    };
  }

  // 2. Builder Overcharge (14 E -> 3x build speed for 8s +12 peaceful Standing!)
  if (candidate.kind === 'builder_overcharge') {
    if (
      !ctx.energyPool.trySpend(BUILDER_OVERCHARGE_ENERGY_COST, BUILDER_OVERCHARGE_LOCKOUT_SEC)
    ) {
      return {
        ok: false,
        kind: candidate.kind,
        reason: 'insufficient_energy',
        toastMessage: `OVERCHARGE REQUIRES ${BUILDER_OVERCHARGE_ENERGY_COST} ENERGY`,
        accentColor: '#ff7b14',
        standingDelta: 0,
        energyDelta: 0,
        integrityDelta: 0,
      };
    }

    const builderSnap = ctx.actorSystem.getActorSnapshot(candidate.targetId);
    const boosted = ctx.actorSystem.overchargeBuilder(
      candidate.targetId,
      BUILDER_OVERCHARGE_DURATION_SEC,
      BUILDER_OVERCHARGE_SPEED_MULT,
    );
    if (!boosted) {
      ctx.energyPool.add(BUILDER_OVERCHARGE_ENERGY_COST);
      return {
        ok: false,
        kind: candidate.kind,
        reason: 'target_missing',
        toastMessage: 'BUILDER OUT OF SYNC RANGE',
        accentColor: '#ff942e',
        standingDelta: 0,
        energyDelta: 0,
        integrityDelta: 0,
      };
    }

    ctx.factionSystem.adjustStanding(
      candidate.factionId,
      BUILDER_OVERCHARGE_STANDING,
      'builder_overcharge',
    );
    ctx.dataStreamSystem?.emitStream(
      ctx.playerPos.clone().add(new THREE.Vector3(0, 1.5, 0)),
      candidate.position,
      def.glowHex,
      'builder_blueprint',
      1.75,
    );
    ctx.syncRingFx?.trigger(candidate.position, 'overcharge', def.glowHex);
    ctx.audio?.playSyncPulse('overcharge');
    ctx.onboarding?.markCompleted('actor_sync');

    let completedSignal: SignalCompletionEvent | null = null;
    if (ctx.signalSystem) {
      completedSignal = ctx.signalSystem.notifyBuilderOvercharged(
        candidate.targetId,
        builderSnap?.grandPlanMegaId,
        ctx.worldMapStore,
      );
      if (completedSignal && completedSignal.outcome === 'completed') {
        ctx.factionSystem.adjustStanding(
          completedSignal.signal.factionId,
          completedSignal.standingGain,
          'signal_complete',
        );
        if (completedSignal.fullEnergySurge) {
          ctx.energyPool.add(ctx.energyPool.maxEnergy);
        }
        if (completedSignal.fullIntegritySurge) {
          ctx.controller.healIntegrity(ctx.controller.maxIntegrity);
        }
        ctx.syncRingFx?.trigger(candidate.position, 'signal_complete', def.glowHex);
        ctx.audio?.playSyncPulse('signal_complete');
      }
    }

    return {
      ok: true,
      kind: candidate.kind,
      toastMessage: completedSignal
        ? `SIGNAL COMPLETE · ${def.shortCode} BUILDER 3× OVERCHARGED · +${BUILDER_OVERCHARGE_STANDING + completedSignal.standingGain} STANDING`
        : `${def.shortCode} BUILDER OVERCHARGED (3× SPEED · 8S) · +${BUILDER_OVERCHARGE_STANDING} STANDING`,
      accentColor: def.cssColor,
      standingDelta: BUILDER_OVERCHARGE_STANDING + (completedSignal?.standingGain ?? 0),
      energyDelta: -BUILDER_OVERCHARGE_ENERGY_COST,
      integrityDelta: 0,
      completedSignal,
    };
  }

  // 3. Handshake Pings (0 Energy, 3s per-target cooldown -> AI Escort Wingman or Actor POI scan)
  if (candidate.kind === 'actor_handshake' || candidate.kind === 'ai_pilot_handshake') {
    const lastAt = ctx.state.handshakeLastAt.get(candidate.targetId);
    const labelPrefix = candidate.kind === 'ai_pilot_handshake' ? candidate.label : def.shortCode;
    if (lastAt !== undefined && ctx.nowSec - lastAt < HANDSHAKE_COOLDOWN_SEC) {
      const rem = HANDSHAKE_COOLDOWN_SEC - (ctx.nowSec - lastAt);
      return {
        ok: false,
        kind: candidate.kind,
        reason: 'on_cooldown',
        toastMessage: `${labelPrefix} HANDSHAKE COOLDOWN (${rem.toFixed(1)}S)`,
        accentColor: '#9ad8ea',
        standingDelta: 0,
        energyDelta: 0,
        integrityDelta: 0,
        cooldownRemaining: rem,
      };
    }

    ctx.state.handshakeLastAt.set(candidate.targetId, ctx.nowSec);
    ctx.syncRingFx?.trigger(candidate.position, 'handshake', 0x2cf6ff);
    ctx.audio?.playSyncPulse('handshake');
    ctx.onboarding?.markCompleted('actor_sync');

    if (candidate.kind === 'ai_pilot_handshake') {
      const pilotId = candidate.aiPilotId;
      if (pilotId === undefined) {
        return {
          ok: false,
          kind: candidate.kind,
          reason: 'target_missing',
          toastMessage: 'AI PILOT OUT OF SYNC RANGE',
          accentColor: '#ff942e',
          standingDelta: 0,
          energyDelta: 0,
          integrityDelta: 0,
        };
      }
      const linked = ctx.onAiWingmanHandshake?.(pilotId, AI_WINGMAN_ESCORT_DURATION_SEC);
      if (linked === false) {
        return {
          ok: false,
          kind: candidate.kind,
          reason: 'target_missing',
          toastMessage: `${candidate.label} UNAVAILABLE FOR ESCORT`,
          accentColor: '#ff942e',
          standingDelta: 0,
          energyDelta: 0,
          integrityDelta: 0,
        };
      }
      ctx.dataStreamSystem?.emitStream(
        ctx.playerPos.clone().add(new THREE.Vector3(0, 1.5, 0)),
        candidate.position,
        def.glowHex,
        'builder_blueprint',
        1.7,
      );
      return {
        ok: true,
        kind: candidate.kind,
        toastMessage: `ESCORT WINGMAN LINKED · ${candidate.label} (${AI_WINGMAN_ESCORT_DURATION_SEC}S FORMATION)`,
        accentColor: '#24ff9e',
        standingDelta: 0,
        energyDelta: 0,
        integrityDelta: 0,
      };
    }

    const poi = findNearestRevealablePoi(ctx.playerPos, ctx.sectorManager);
    if (poi) {
      // Directional 90-degree orthogonal data-stream reply pointing from actor toward the discovered POI
      const replyTarget = candidate.position
        .clone()
        .add(
          poi.position
            .clone()
            .sub(candidate.position)
            .clampLength(12, 95),
        );
      ctx.dataStreamSystem?.emitStream(
        candidate.position,
        replyTarget,
        def.glowHex,
        'builder_blueprint',
        1.9,
      );
      ctx.worldMapStore?.setPingHighlight({
        id: poi.id,
        label: poi.label,
        x: poi.position.x,
        z: poi.position.z,
        accentCss: poi.accentCss,
        expiresAtSec: ctx.nowSec + HANDSHAKE_PING_DURATION_SEC,
      });
    }

    return {
      ok: true,
      kind: candidate.kind,
      toastMessage: poi
        ? `${def.shortCode} HANDSHAKE · PINGED ${poi.label} ${poi.distanceMeters}M ${poi.bearingCompass}`
        : `${def.shortCode} HANDSHAKE · SECTOR SCAN CLEAR`,
      accentColor: '#2cf6ff',
      standingDelta: 0,
      energyDelta: 0,
      integrityDelta: 0,
      revealedPoi: poi,
    };
  }

  // 4. Relay Gate Sync (+55 Energy, +35 Integrity on 12s per-gate cooldown; +4 first-sync Standing; offers live Faction Signal!)
  const lastRecharge = ctx.state.gateRechargeLastAt.get(candidate.targetId);
  const rechargeReady =
    lastRecharge === undefined || ctx.nowSec - lastRecharge >= GATE_RECHARGE_COOLDOWN_SEC;
  const canOfferSignal = Boolean(ctx.signalSystem && !ctx.signalSystem.activeSignal);

  if (!rechargeReady && !canOfferSignal) {
    const rem = GATE_RECHARGE_COOLDOWN_SEC - (ctx.nowSec - (lastRecharge ?? 0));
    return {
      ok: false,
      kind: candidate.kind,
      reason: 'on_cooldown',
      toastMessage: `${def.shortCode} GATE RECHARGING (${Math.ceil(rem)}S) · [J] SIGNALS`,
      accentColor: '#9ad8ea',
      standingDelta: 0,
      energyDelta: 0,
      integrityDelta: 0,
      cooldownRemaining: rem,
    };
  }

  let energyDelta = 0;
  let integrityDelta = 0;
  let standingDelta = 0;

  if (rechargeReady) {
    ctx.state.gateRechargeLastAt.set(candidate.targetId, ctx.nowSec);
    energyDelta = ctx.energyPool.add(GATE_RECHARGE_ENERGY);
    integrityDelta = ctx.controller.healIntegrity(GATE_RECHARGE_INTEGRITY);

    if (!ctx.state.firstSyncedGates.has(candidate.targetId)) {
      ctx.state.firstSyncedGates.add(candidate.targetId);
      ctx.factionSystem.adjustStanding(
        candidate.factionId,
        GATE_FIRST_SYNC_STANDING,
        'relay_gate_sync',
      );
      standingDelta = GATE_FIRST_SYNC_STANDING;
    }

    ctx.syncRingFx?.trigger(candidate.position, 'gate_sync', def.glowHex);
    ctx.dataStreamSystem?.emitStream(
      candidate.position,
      ctx.playerPos.clone().add(new THREE.Vector3(0, 1.5, 0)),
      def.glowHex,
      'gate_dispatch',
      1.6,
    );
    ctx.audio?.playSyncPulse('gate_sync');
  }

  let acceptedSignal: ActiveFactionSignal | null = null;
  if (canOfferSignal && ctx.signalSystem) {
    const offers = ctx.signalSystem.generateOffers(
      ctx.playerPos,
      ctx.sectorManager,
      ctx.actorSystem,
      ctx.factionSystem,
      candidate.targetId,
    );
    const chosen = offers[0] ?? null;
    if (chosen) {
      acceptedSignal = ctx.signalSystem.acceptSignal(chosen, ctx.nowSec);
      if (ctx.worldMapStore) {
        ctx.signalSystem.syncToWorldMap(ctx.worldMapStore);
      }
      if (!rechargeReady) {
        ctx.audio?.playSyncPulse('handshake');
      }
    }
  }

  ctx.onboarding?.markCompleted('actor_sync');

  const parts: string[] = [];
  if (rechargeReady) {
    parts.push(`${def.shortCode} GATE SYNC · +${GATE_RECHARGE_ENERGY}E / +${GATE_RECHARGE_INTEGRITY} HP`);
    if (standingDelta > 0) parts.push(`+${standingDelta} STANDING`);
  }
  if (acceptedSignal) {
    parts.push(`SIGNAL: ${acceptedSignal.title}`);
  }

  return {
    ok: true,
    kind: candidate.kind,
    toastMessage: parts.join(' · ') || `${def.shortCode} RELAY GATE SYNCED`,
    accentColor: def.cssColor,
    standingDelta,
    energyDelta,
    integrityDelta,
    acceptedSignal,
  };
}
