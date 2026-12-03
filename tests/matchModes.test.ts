import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  ALL_SOVEREIGN_CITADEL_CORE_IDS,
  BORDER_CHECKPOINT_CAPTURE_RADIUS,
  BORDER_CHECKPOINT_CAPTURE_TIME_SEC,
  COALITION_CHECKPOINT_CAPTURE_PTS,
  COALITION_CITADEL_SHATTERED_PTS,
  COALITION_COMBAT_KILL_PTS,
  COALITION_GATE_SILENCED_PTS,
  COALITION_NEXUS_SURGE_PTS,
  FAST_MATCH_UNLOCK_THRESHOLDS,
  MATCH_REWARD_FIRST_QUANTA,
  MATCH_REWARD_PARTICIPATION_QUANTA,
  MATCH_REWARD_SECOND_QUANTA,
  MatchModeController,
  MatchModeVisuals,
  NEXUS_SURGE_CAPTURE_TIME_SEC,
  NEXUS_SURGE_RADIUS,
  areFactionsHostileUnderRule,
  canPilotDamagePilot,
  computeFastMatchUnlockedForms,
  computeMatchQuantaReward,
  defaultCoalitionRoomRules,
  getNextFastMatchUnlockTier,
  getProtectedFactionsForRule,
  isFormUnlockedUnderRule,
  resolveCoalitionAiBackfillPlan,
  sanitizeCoalitionRoomRules,
  type MatchPilotInput,
} from '../src/net/index.ts';
import { createVectorSurfaceMaterial } from '../src/render/index.ts';
import { MatchHud, MultiplayerModal, projectMatchObjectiveWaypoint } from '../src/ui/index.ts';

function pilot(
  pilotId: number,
  x: number,
  z: number,
  factionId: 'weavers' | 'archivists' | 'architects' | 'reclaimers',
  opts: { isAi?: boolean; name?: string } = {},
): MatchPilotInput {
  return {
    pilotId,
    name: opts.name ?? `P-${pilotId}`,
    isAi: opts.isAi ?? false,
    x,
    y: 4,
    z,
    speed: 26,
    formId: 'cycle',
    factionId,
  };
}

describe('Coalition War Room Rules, Diplomacy, Fast-Match Unlocks & AI Backfill', () => {
  it('provides clean defaults and sanitizes all 4 host-selectable room rules', () => {
    const gridDefault = defaultCoalitionRoomRules('grid_war');
    expect(gridDefault.campaignStyle).toBe('grid_war');
    expect(gridDefault.combatRule).toBe('coalition_pvp');
    expect(gridDefault.unlockRule).toBe('all_unlocked');
    expect(gridDefault.aiBackfill).toBe('auto_balance');

    const assaultDefault = defaultCoalitionRoomRules('citadel_assault');
    expect(assaultDefault.campaignStyle).toBe('citadel_assault');
    expect(assaultDefault.combatRule).toBe('coalition_pvp');
    expect(assaultDefault.unlockRule).toBe('fast_match');
    expect(assaultDefault.aiBackfill).toBe('auto_balance');
    expect(assaultDefault.durationSec).toBe(720);

    // Invalid / missing fields fall back deterministically
    const sanitized = sanitizeCoalitionRoomRules({
      campaignStyle: 'bogus' as unknown as 'grid_war',
      combatRule: 'invalid' as unknown as 'coalition_pvp',
      unlockRule: 'nope' as unknown as 'all_unlocked',
      aiBackfill: 'bad' as unknown as 'auto_balance',
      durationSec: 999999,
    });
    expect(sanitized.campaignStyle).toBe('grid_war');
    expect(sanitized.combatRule).toBe('coalition_pvp');
    expect(sanitized.unlockRule).toBe('all_unlocked');
    expect(sanitized.aiBackfill).toBe('auto_balance');
  });

  it('enforces diplomacy & lethal PvP accurately across coalition_pvp, coop_alliance, and free_for_all', () => {
    // 1. coalition_pvp: opposing coalitions hostile; allied coalition partners protected
    expect(areFactionsHostileUnderRule('weavers', 'architects', 'coalition_pvp')).toBe(true);
    expect(areFactionsHostileUnderRule('weavers', 'reclaimers', 'coalition_pvp')).toBe(true);
    expect(areFactionsHostileUnderRule('weavers', 'archivists', 'coalition_pvp')).toBe(false);
    expect(areFactionsHostileUnderRule('architects', 'reclaimers', 'coalition_pvp')).toBe(false);
    expect(getProtectedFactionsForRule('weavers', 'coalition_pvp')).toEqual(['weavers', 'archivists']);

    expect(
      canPilotDamagePilot(
        { pilotId: 1, factionId: 'weavers', isAi: false },
        { pilotId: 2, factionId: 'architects', isAi: false },
        'coalition_pvp',
      ),
    ).toBe(true);
    expect(
      canPilotDamagePilot(
        { pilotId: 1, factionId: 'weavers', isAi: false },
        { pilotId: 2, factionId: 'archivists', isAi: false },
        'coalition_pvp',
      ),
    ).toBe(false);

    // 2. coop_alliance: human-to-human friendly fire strictly blocked, humans damage enemy coalition AI
    expect(
      canPilotDamagePilot(
        { pilotId: 1, factionId: 'weavers', isAi: false },
        { pilotId: 2, factionId: 'architects', isAi: false },
        'coop_alliance',
      ),
    ).toBe(false);
    expect(
      canPilotDamagePilot(
        { pilotId: 1, factionId: 'weavers', isAi: false },
        { pilotId: 10002, factionId: 'architects', isAi: true },
        'coop_alliance',
      ),
    ).toBe(true);
    expect(
      canPilotDamagePilot(
        { pilotId: 1, factionId: 'weavers', isAi: false },
        { pilotId: 10001, factionId: 'archivists', isAi: true },
        'coop_alliance',
      ),
    ).toBe(false);

    // 3. free_for_all: all other 3 factions are hostile, only own faction is protected
    expect(areFactionsHostileUnderRule('weavers', 'archivists', 'free_for_all')).toBe(true);
    expect(areFactionsHostileUnderRule('weavers', 'weavers', 'free_for_all')).toBe(false);
    expect(getProtectedFactionsForRule('weavers', 'free_for_all')).toEqual(['weavers']);
    expect(
      canPilotDamagePilot(
        { pilotId: 1, factionId: 'weavers', isAi: false },
        { pilotId: 2, factionId: 'archivists', isAi: false },
        'free_for_all',
      ),
    ).toBe(true);
  });

  it('computes balanced coalition AI backfill plans across all 4 modes and 1–8 human players', () => {
    expect(resolveCoalitionAiBackfillPlan('humans_only', ['weavers'], 'coalition_pvp')).toEqual([]);

    const skirmish = resolveCoalitionAiBackfillPlan('skirmish', ['weavers'], 'coalition_pvp');
    expect(skirmish).toHaveLength(4);
    expect(skirmish.map((s) => s.factionId)).toEqual(
      expect.arrayContaining(['weavers', 'archivists', 'architects', 'reclaimers']),
    );

    const fullWar = resolveCoalitionAiBackfillPlan('full_war', ['weavers'], 'coalition_pvp');
    expect(fullWar).toHaveLength(6);
    expect(fullWar.filter((s) => s.factionId === 'weavers' || s.factionId === 'archivists')).toHaveLength(
      3,
    );
    expect(
      fullWar.filter((s) => s.factionId === 'architects' || s.factionId === 'reclaimers'),
    ).toHaveLength(3);

    // auto_balance with 1 Weaver human fills the 3 missing factions -> 2 HP vs 2 IC total
    const soloAuto = resolveCoalitionAiBackfillPlan('auto_balance', ['weavers'], 'coalition_pvp');
    expect(soloAuto).toHaveLength(3);
    expect(soloAuto.map((s) => s.factionId)).toEqual(
      expect.arrayContaining(['archivists', 'architects', 'reclaimers']),
    );

    // auto_balance with 2 Weavers -> balances both coalitions evenly
    const twoWeavers = resolveCoalitionAiBackfillPlan(
      'auto_balance',
      ['weavers', 'weavers'],
      'coalition_pvp',
    );
    const totalHp =
      2 + twoWeavers.filter((s) => s.factionId === 'weavers' || s.factionId === 'archivists').length;
    const totalIc = twoWeavers.filter(
      (s) => s.factionId === 'architects' || s.factionId === 'reclaimers',
    ).length;
    expect(totalHp).toBe(totalIc);

    // co-op alliance boosts enemy coalition commanders against human allies
    const coopAuto = resolveCoalitionAiBackfillPlan(
      'auto_balance',
      ['weavers', 'archivists'],
      'coop_alliance',
    );
    expect(coopAuto.length).toBeGreaterThanOrEqual(4);
    expect(coopAuto.every((s) => s.factionId === 'architects' || s.factionId === 'reclaimers')).toBe(
      true,
    );
  });

  it('progressively unlocks all 4 vehicle slots in fast_match and respects all_unlocked / keep_save', () => {
    expect(computeFastMatchUnlockedForms(0)).toEqual(['cycle']);
    expect(computeFastMatchUnlockedForms(FAST_MATCH_UNLOCK_THRESHOLDS.hover_prism)).toEqual([
      'cycle',
      'hover_prism',
    ]);
    expect(computeFastMatchUnlockedForms(FAST_MATCH_UNLOCK_THRESHOLDS.delta_wing)).toEqual([
      'cycle',
      'hover_prism',
      'delta_wing',
    ]);
    expect(computeFastMatchUnlockedForms(FAST_MATCH_UNLOCK_THRESHOLDS.siege_monolith)).toEqual([
      'cycle',
      'hover_prism',
      'delta_wing',
      'siege_monolith',
    ]);

    const nextTier = getNextFastMatchUnlockTier(FAST_MATCH_UNLOCK_THRESHOLDS.hover_prism - 10);
    expect(nextTier.nextFormId).toBe('hover_prism');
    expect(nextTier.targetProgress).toBe(FAST_MATCH_UNLOCK_THRESHOLDS.hover_prism);

    // Unlock rules enforcement: (formId, unlockRule, warProgress, soloStoreUnlocked)
    expect(isFormUnlockedUnderRule('delta_wing', 'all_unlocked', 0, false)).toBe(true);
    expect(isFormUnlockedUnderRule('delta_wing', 'keep_save', 999, false)).toBe(false);
    expect(isFormUnlockedUnderRule('delta_wing', 'keep_save', 0, true)).toBe(true);
    expect(isFormUnlockedUnderRule('delta_wing', 'fast_match', 20, false)).toBe(false);
    expect(
      isFormUnlockedUnderRule('delta_wing', 'fast_match', FAST_MATCH_UNLOCK_THRESHOLDS.delta_wing, false),
    ).toBe(true);
  });
});

describe('MatchModeController — Border Checkpoints, Nexus Surge, Citadel Victory & Replication', () => {
  it('captures and flips 16 canonical Border Checkpoints, pauses when contested, and bumps checkpointRevision', () => {
    const ctrl = new MatchModeController(42019, {
      mode: 'grid_war',
      rules: { combatRule: 'coalition_pvp', unlockRule: 'fast_match' },
      seed: 42019,
    });
    const initSnap = ctrl.exportSnapshot();
    expect(initSnap.war.checkpoints).toHaveLength(16);
    expect(initSnap.war.checkpointsHeldByCoalition.harmonic_pact).toBe(8);
    expect(initSnap.war.checkpointsHeldByCoalition.iron_concord).toBe(8);
    const revBefore = initSnap.war.checkpointRevision;

    const enemyCp = initSnap.war.checkpoints.find((c) => c.ownerCoalitionId === 'iron_concord')!;
    expect(BORDER_CHECKPOINT_CAPTURE_RADIUS).toBe(36);

    // Contested check: Weaver + Architect both inside radius -> progress stalls & contested = true
    ctrl.update(0.25, {
      pilots: [
        pilot(1, enemyCp.x + 4, enemyCp.z, 'weavers'),
        pilot(2, enemyCp.x - 4, enemyCp.z, 'architects'),
      ],
    });
    const contestedCp = ctrl.getCheckpoints().find((c) => c.id === enemyCp.id)!;
    expect(contestedCp.contested).toBe(true);
    expect(contestedCp.ownerCoalitionId).toBe('iron_concord');

    // Uncontested Weaver captures checkpoint over BORDER_CHECKPOINT_CAPTURE_TIME_SEC
    let flipped = false;
    const steps = Math.ceil(BORDER_CHECKPOINT_CAPTURE_TIME_SEC / 0.25) + 4;
    for (let i = 0; i < steps; i++) {
      const tick = ctrl.update(0.25, {
        pilots: [pilot(1, enemyCp.x + 2, enemyCp.z, 'weavers')],
      });
      if (tick.checkpointsCaptured.some((ev) => ev.checkpointId === enemyCp.id)) {
        flipped = true;
      }
    }
    expect(flipped).toBe(true);

    const afterSnap = ctrl.exportSnapshot();
    expect(afterSnap.war.checkpointRevision).toBe(revBefore + 1);
    expect(afterSnap.war.checkpointsHeldByCoalition.harmonic_pact).toBe(9);
    expect(afterSnap.war.checkpointsHeldByCoalition.iron_concord).toBe(7);
    expect(afterSnap.war.coalitionScores.harmonic_pact).toBeGreaterThanOrEqual(
      COALITION_CHECKPOINT_CAPTURE_PTS,
    );
    expect(ctrl.getPilotWarProgress(1)).toBeGreaterThanOrEqual(FAST_MATCH_UNLOCK_THRESHOLDS.hover_prism);
  });

  it('runs Citadel Assault 3 phases, captures periodic Nexus Conduit Surge, and resolves timer dominance victory', () => {
    const ctrl = new MatchModeController(1337, {
      mode: 'citadel_assault',
      rules: {
        campaignStyle: 'citadel_assault',
        combatRule: 'coalition_pvp',
        unlockRule: 'fast_match',
        aiBackfill: 'full_war',
        durationSec: 300,
      },
      seed: 1337,
    });
    expect(ctrl.exportSnapshot().war.assaultPhase).toBe('border_clash');
    expect(NEXUS_SURGE_RADIUS).toBe(45);

    // Trigger Nexus Conduit Surge (Phase 2) and capture at (0, 0)
    ctrl.triggerNexusSurgeNow();
    expect(ctrl.exportSnapshot().war.assaultPhase).toBe('nexus_surge');
    expect(ctrl.exportSnapshot().war.nexusSurge.active).toBe(true);

    let surgeCaptured = false;
    const steps = Math.ceil(NEXUS_SURGE_CAPTURE_TIME_SEC / 0.25) + 4;
    for (let i = 0; i < steps; i++) {
      const tick = ctrl.update(0.25, {
        pilots: [pilot(1, 5, -5, 'weavers')],
      });
      if (tick.nexusSurgeEvent?.kind === 'captured') {
        surgeCaptured = true;
      }
    }
    expect(surgeCaptured).toBe(true);
    const afterSurge = ctrl.exportSnapshot();
    expect(afterSurge.war.nexusSurge.active).toBe(false);
    expect(afterSurge.war.nexusSurge.lastWinnerCoalition).toBe('harmonic_pact');
    expect(afterSurge.war.coalitionScores.harmonic_pact).toBeGreaterThanOrEqual(
      COALITION_NEXUS_SURGE_PTS,
    );

    // Advance into Citadel Siege final window & expire 300s timer -> dominance_timer Victory for Harmonic Pact
    let sawCitadelSiege = false;
    let victoryTriggered = false;
    for (let i = 0; i < 1250; i++) {
      const tick = ctrl.update(0.25, { pilots: [] });
      if (ctrl.exportSnapshot().war.assaultPhase === 'citadel_siege') {
        sawCitadelSiege = true;
      }
      if (tick.victoryTriggered) {
        victoryTriggered = true;
        break;
      }
    }
    expect(sawCitadelSiege).toBe(true);
    expect(victoryTriggered).toBe(true);
    const finSnap = ctrl.exportSnapshot();
    expect(finSnap.phase).toBe('victory');
    expect(finSnap.victoryReason).toBe('dominance_timer');
    expect(finSnap.winnerId).toBe('harmonic_pact');
  });

  it('triggers Coalition Victory when both opposing Sovereign Citadels fall and launches Next Wave cleanly', () => {
    const ctrl = new MatchModeController(99, { mode: 'grid_war', seed: 99 });
    expect(ALL_SOVEREIGN_CITADEL_CORE_IDS).toHaveLength(4);
    expect(ctrl.exportSnapshot().war.citadelsStandingByCoalition).toEqual({
      harmonic_pact: 2,
      iron_concord: 2,
    });

    // Shatter first Iron Concord Citadel -> 1/2 standing, war still active
    const first = ctrl.recordCitadelShattered('citadel_sovereign', 'weavers', 1);
    expect(first).toBe(false);
    expect(ctrl.exportSnapshot().war.citadelsStandingByCoalition.iron_concord).toBe(1);
    expect(ctrl.exportSnapshot().war.coalitionScores.harmonic_pact).toBeGreaterThanOrEqual(
      COALITION_CITADEL_SHATTERED_PTS,
    );

    // Shatter second Iron Concord Citadel -> immediate Coalition Victory!
    const second = ctrl.recordCitadelShattered('crucible_sovereign', 'archivists', 2);
    expect(second).toBe(true);
    const won = ctrl.exportSnapshot();
    expect(won.phase).toBe('victory');
    expect(won.victoryReason).toBe('citadels_shattered');
    expect(won.winnerId).toBe('harmonic_pact');

    // Launch Next Wave -> Wave 2 with fresh citadels & active phase
    const wave2 = ctrl.startNextWave();
    expect(wave2.phase).toBe('active');
    expect(wave2.war.campaignWave).toBe(2);
    expect(wave2.war.citadelsStandingByCoalition).toEqual({
      harmonic_pact: 2,
      iron_concord: 2,
    });
  });

  it('enforces applyPilotHit diplomacy, supports live updateRules(), and replicates snapshots/deltas to guests', () => {
    const host = new MatchModeController(777, {
      mode: 'grid_war',
      rules: { combatRule: 'coalition_pvp' },
      seed: 777,
    });

    // Friendly fire between Harmonic Pact allies blocked
    const allyHit = host.applyPilotHit({
      attackerPilotId: 1,
      attackerFactionId: 'weavers',
      attackerIsAi: false,
      targetPilotId: 2,
      targetFactionId: 'archivists',
      targetIsAi: false,
      weapon: 'bolt',
      damage: 25,
    });
    expect(allyHit.allowed).toBe(false);
    expect(allyHit.friendlyFireBlocked).toBe(true);

    // Opposing coalition lethal PvP hit accepted!
    const enemyHit = host.applyPilotHit({
      attackerPilotId: 1,
      attackerFactionId: 'weavers',
      attackerIsAi: false,
      targetPilotId: 3,
      targetFactionId: 'architects',
      targetIsAi: false,
      weapon: 'bolt',
      damage: 32,
    });
    expect(enemyHit.allowed).toBe(true);
    expect(enemyHit.damageApplied).toBe(32);

    // Live host rule switch to free_for_all immediately allows Weavers vs Archivists PvP
    const updatedSnap = host.updateRules({
      combatRule: 'free_for_all',
      unlockRule: 'fast_match',
    });
    expect(updatedSnap.rules.combatRule).toBe('free_for_all');
    const ffaHit = host.applyPilotHit({
      attackerPilotId: 1,
      attackerFactionId: 'weavers',
      attackerIsAi: false,
      targetPilotId: 2,
      targetFactionId: 'archivists',
      targetIsAi: false,
      weapon: 'bolt',
      damage: 24,
    });
    expect(ffaHit.allowed).toBe(true);

    // Record scoring events & replicate via delta to guest controller
    host.recordGateSilenced('weavers', 1);
    host.recordCombatKill('weavers', 1);
    const delta = host.consumeDirtyDelta()!;
    expect(delta).not.toBeNull();

    const guest = new MatchModeController(777);
    guest.applyDelta(delta);
    const gSnap = guest.exportSnapshot();
    expect(gSnap.rules.combatRule).toBe('free_for_all');
    expect(gSnap.war.factionScores.weavers).toBe(
      COALITION_GATE_SILENCED_PTS + COALITION_COMBAT_KILL_PTS,
    );

    // Match rewards scale cleanly
    expect(computeMatchQuantaReward(1, true).quanta).toBe(MATCH_REWARD_FIRST_QUANTA);
    expect(computeMatchQuantaReward(2, true).quanta).toBe(MATCH_REWARD_SECOND_QUANTA);
    expect(computeMatchQuantaReward(4, true).quanta).toBe(MATCH_REWARD_PARTICIPATION_QUANTA);
    expect(computeMatchQuantaReward(1, false).quanta).toBe(0);
  });
});

describe('MatchModeVisuals, MatchHud & MultiplayerModal (Coalition War UI)', () => {
  it('pre-allocates canonical tronRibbonEffect beacons with 0 runtime material allocations and toggles visibility cleanly', () => {
    const scene = new THREE.Scene();
    const surfaceMat = createVectorSurfaceMaterial();
    const createdMats: THREE.ShaderMaterial[] = [];

    const visuals = new MatchModeVisuals({
      scene,
      surfaceMaterial: surfaceMat,
      onMaterialCreated: (m) => createdMats.push(m),
    });
    const prewarmMatCount = createdMats.length;
    expect(prewarmMatCount).toBeGreaterThan(0);

    const ctrl = new MatchModeController(1337, { mode: 'citadel_assault', seed: 1337 });
    // Before surge & without frontline beacon -> both beacons hidden
    visuals.update(0.05, 1.0, ctrl.exportSnapshot(), null, 0);
    expect(visuals.isNexusSurgeBeaconVisible()).toBe(false);
    expect(visuals.isFrontlineBeaconVisible()).toBe(false);

    // Active Nexus Surge -> Nexus Surge Beacon visible!
    ctrl.triggerNexusSurgeNow();
    visuals.update(0.05, 2.0, ctrl.exportSnapshot(), null, 2.5);
    expect(visuals.isNexusSurgeBeaconVisible()).toBe(true);

    // Frontline target beacon -> Frontline Beacon visible!
    visuals.update(
      0.05,
      3.0,
      ctrl.exportSnapshot(),
      { x: 180, y: 4, z: -220, colorHex: 0xff6238, ringRadius: 36 },
      2.5,
    );
    expect(visuals.isFrontlineBeaconVisible()).toBe(true);

    // Zero runtime material allocations!
    expect(createdMats.length).toBe(prewarmMatCount);

    visuals.dispose();
    surfaceMat.dispose();
  });

  it('projects 3D objective waypoints and updates MatchHud Coalition Frontline & MultiplayerModal headlessly without throws', () => {
    const camera = new THREE.PerspectiveCamera(60, 1280 / 720, 0.1, 4000);
    camera.position.set(0, 14, 60);
    camera.lookAt(0, 8, 0);
    camera.updateMatrixWorld(true);
    camera.updateProjectionMatrix();

    const waypointInput = {
      id: 'nexus_surge',
      label: 'NEXUS CONDUIT SURGE',
      sublabel: 'CAPTURE CONDUIT · 60m',
      accent: '#ffbe2e',
      worldX: 0,
      worldY: 8,
      worldZ: 0,
      distanceM: 60.3,
      icon: 'star' as const,
    };
    const projected = projectMatchObjectiveWaypoint(waypointInput, camera, 1280, 720);
    expect(projected.offScreen).toBe(false);
    expect(projected.distanceM).toBeCloseTo(60.3, 0);

    const ctrl = new MatchModeController(42019, {
      mode: 'citadel_assault',
      rules: { unlockRule: 'fast_match' },
      seed: 42019,
    });
    ctrl.triggerNexusSurgeNow();
    const hud = new MatchHud(null);
    hud.triggerBriefing('citadel_assault', { pledgedFactionId: 'weavers' });
    expect(hud.getActiveBriefing()).not.toBeNull();
    expect(() =>
      hud.update({
        visible: true,
        telemetryOpen: false,
        snapshot: ctrl.exportSnapshot(),
        localPilotId: 1,
        pledgedFactionId: 'weavers',
        activeWingmen: [],
        objectiveWaypoint: waypointInput,
        showFrontlinePanel: true,
        camera,
        viewportW: 1280,
        viewportH: 720,
        dt: 0.05,
      }),
    ).not.toThrow();
    expect(hud.getLastProjectedWaypoint()?.label).toBe('NEXUS CONDUIT SURGE');
    hud.dispose();

    // MultiplayerModal headless lifecycle (2-Column Coalition War Room)
    const modal = new MultiplayerModal(null, {});
    expect(() => {
      modal.setState({
        configured: false,
        status: 'offline',
        callsign: 'PILOT-01',
        roomCode: null,
        roomName: null,
        roomMode: 'normal',
        isHost: true,
        roster: [],
        lobbyRooms: [],
        aiPilots: [],
        pledgedFactionId: 'weavers',
        humanFactions: { 1: 'weavers' },
        rules: defaultCoalitionRoomRules('grid_war'),
        inviteUrl: null,
        errorMessage: null,
      });
      modal.open();
      modal.close();
      modal.dispose();
    }).not.toThrow();
  });
});
