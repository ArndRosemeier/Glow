import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { ActorSystem, QuantaSystem } from '../src/actors/index.ts';
import { DestructionSystem } from '../src/destruction/index.ts';
import { FACTION_FORM_GIFTS, FactionSystem } from '../src/factions/index.ts';
import { auditGeometry } from '../src/geometry/index.ts';
import {
  FORM_UNLOCK_HINTS,
  FormUnlockStore,
  type PlayerFormId,
} from '../src/player/index.ts';
import { createVectorSurfaceMaterial } from '../src/render/index.ts';
import { DEFAULT_GLOW_SETTINGS, SettingsStore, WorldMapStore } from '../src/ui/index.ts';
import {
  BLUEPRINT_VAULT_MAX_HP,
  CURATED_RELIC_SHRINES,
  SECTOR_SIZE,
  SectorManager,
  buildBlueprintVaultGeometry,
  buildRelicShrineCrystalGeometry,
  buildRelicShrinePlinthGeometry,
  getHighwayClearance,
  resolveSectorBlueprintVaultForm,
  resolveSectorRelicShrineForm,
} from '../src/world/index.ts';

describe('FormUnlockStore & 3-Mode Progression (Normal · Sandbox · Rogue)', () => {
  it('gives Sandbox all 4 forms immediately while keeping Normal & Rogue strictly earned and independent', () => {
    const store = new FormUnlockStore('glow.test.formUnlocks.v1');
    store.resetNormalProgress();

    // Normal Mode starter state: only Cycle unlocked (earned progression)
    expect(store.isUnlocked('cycle', 'normal')).toBe(true);
    expect(store.isUnlocked('hover_prism', 'normal')).toBe(false);
    expect(store.isUnlocked('delta_wing', 'normal')).toBe(false);
    expect(store.isUnlocked('siege_monolith', 'normal')).toBe(false);
    expect(store.getUnlockedList('normal')).toEqual(['cycle']);

    // Sandbox Mode: ALL 4 morph forms unlocked immediately!
    expect(store.getUnlockedList('sandbox')).toEqual([
      'cycle',
      'hover_prism',
      'delta_wing',
      'siege_monolith',
    ]);
    expect(store.isUnlocked('hover_prism', 'sandbox')).toBe(true);
    expect(store.isUnlocked('delta_wing', 'sandbox')).toBe(true);
    expect(store.isUnlocked('siege_monolith', 'sandbox')).toBe(true);

    // Rogue Mode starter state: strictly earned, starts with Cycle only
    expect(store.isUnlocked('hover_prism', 'rogue')).toBe(false);
    expect(store.isUnlocked('delta_wing', 'rogue')).toBe(false);
    expect(store.isUnlocked('siege_monolith', 'rogue')).toBe(false);
    expect(store.getUnlockedList('rogue')).toEqual(['cycle']);

    // Unlocking via Relic Shrine in Normal persists in Normal only
    const ev1 = store.unlock('hover_prism', 'normal', 'relic_shrine', 's_0_1_relic_hover_prism');
    expect(ev1.newlyUnlocked).toBe(true);
    expect(store.isUnlocked('hover_prism', 'normal')).toBe(true);
    expect(store.isSiteClaimed('s_0_1_relic_hover_prism', 'normal')).toBe(true);
    expect(store.isUnlocked('hover_prism', 'rogue')).toBe(false);

    // Unlocking via Blueprint Vault in Rogue works for that run, then resets on resetRogueRun()
    const ev2 = store.unlock('siege_monolith', 'rogue', 'blueprint_vault', 's_0_-1_n_blueprint_vault');
    expect(ev2.newlyUnlocked).toBe(true);
    expect(store.isUnlocked('siege_monolith', 'rogue')).toBe(true);
    expect(store.isSiteClaimed('s_0_-1_n_blueprint_vault', 'rogue')).toBe(true);

    store.resetRogueRun();
    expect(store.getUnlockedList('rogue')).toEqual(['cycle']);
    expect(store.isSiteClaimed('s_0_-1_n_blueprint_vault', 'rogue')).toBe(false);
    // Normal unlocks stay completely intact!
    expect(store.isUnlocked('hover_prism', 'normal')).toBe(true);

    // All forms have non-empty unlock hints
    for (const formId of ['cycle', 'hover_prism', 'delta_wing', 'siege_monolith'] as PlayerFormId[]) {
      expect(FORM_UNLOCK_HINTS[formId].length).toBeGreaterThan(8);
    }
  });

  it('sanitizes SettingsStore defaults cleanly without legacy sandbox toggle fields', () => {
    const settings = new SettingsStore();
    expect(settings.get().targetingMode).toBe(DEFAULT_GLOW_SETTINGS.targetingMode);
    settings.update({ targetingMode: 'predictive' });
    expect(settings.get().targetingMode).toBe('predictive');
    settings.resetDefaults();
    expect(settings.get().targetingMode).toBe(DEFAULT_GLOW_SETTINGS.targetingMode);
  });
});

describe('World Relic Shrines, Guarded Blueprint Vaults, Faction Gifts & Map POIs', () => {
  it('passes auditGeometry on Relic Shrine plinths/crystals and armored Blueprint Vaults', () => {
    for (const formId of ['hover_prism', 'delta_wing', 'siege_monolith'] as const) {
      const plinth = buildRelicShrinePlinthGeometry(formId);
      const crystal = buildRelicShrineCrystalGeometry(formId);
      expect(auditGeometry(plinth, { maxTriangles: 4_000 }).ok).toBe(true);
      expect(auditGeometry(crystal, { maxTriangles: 4_000 }).ok).toBe(true);
      plinth.dispose();
      crystal.dispose();
    }

    const vaultGeom = buildBlueprintVaultGeometry('architects', 'siege_monolith');
    const vaultAudit = auditGeometry(vaultGeom, { maxTriangles: 6_000 });
    expect(vaultAudit.ok).toBe(true);
    expect(vaultAudit.triangleCount).toBeGreaterThan(60);
    vaultGeom.dispose();
  });

  it('spaces curated Relic Shrines into discovery arcs, spawns Blueprint Vaults, makes vaults Tab-targetable, and syncs Map POIs', () => {
    // Immediate spawn ring has NO unguarded Relic Shrines; curated arcs live at (0,1), (2,-2), (-3,1)
    expect(CURATED_RELIC_SHRINES).toEqual({
      '-1,-1': 'hover_prism',
      '2,-2': 'delta_wing',
      '-3,1': 'siege_monolith',
    });
    expect(resolveSectorRelicShrineForm(0, 0, 42019)).toBeNull();
    expect(resolveSectorRelicShrineForm(1, 0, 42019)).toBeNull();
    expect(resolveSectorRelicShrineForm(-1, 0, 42019)).toBeNull();
    expect(resolveSectorRelicShrineForm(-1, -1, 42019)).toBe('hover_prism');
    expect(resolveSectorRelicShrineForm(2, -2, 42019)).toBe('delta_wing');
    expect(resolveSectorRelicShrineForm(-3, 1, 42019)).toBe('siege_monolith');
    expect(resolveSectorBlueprintVaultForm(-2, -2, 42019)).toBe('siege_monolith');
    expect(resolveSectorBlueprintVaultForm(1, 1, 42019)).toBe('delta_wing');

    const scene = new THREE.Scene();
    const mat = createVectorSurfaceMaterial();
    const manager = new SectorManager({
      scene,
      surfaceMaterial: mat,
      seed: 42019,
      streamRadius: 2,
      moteCount: 0,
    });
    manager.warmupAround(0, 0, 2);

    // 1. Curated Hover-Prism Relic Shrine in (-1, -1): >= 180m from origin & road-clear
    const nearShrines = manager.getRelicShrinesInActiveSectors();
    const prismShrine = nearShrines.find(
      (s) => s.spec.sx === -1 && s.spec.sz === -1 && s.spec.formId === 'hover_prism',
    );
    expect(prismShrine).toBeDefined();
    expect(Math.hypot(prismShrine!.spec.position[0], prismShrine!.spec.position[2])).toBeGreaterThanOrEqual(
      180,
    );
    expect(
      getHighwayClearance(prismShrine!.spec.position[0], prismShrine!.spec.position[2], 42019),
    ).toBeGreaterThanOrEqual(11);

    // 2. Curated Blueprint Vaults in (-2, -2) and (1, 1), with 95 HP and live MeshWallCollider
    const vaults = manager.getBlueprintVaultsInActiveSectors();
    const weaverVault = vaults.find((v) => v.sx === -2 && v.sz === -2 && v.formId === 'siege_monolith');
    const archiveVault = vaults.find((v) => v.sx === 1 && v.sz === 1 && v.formId === 'delta_wing');
    expect(weaverVault).toBeDefined();
    expect(archiveVault).toBeDefined();
    expect(weaverVault!.live).toBe(true);
    expect(weaverVault!.maxHp).toBe(BLUEPRINT_VAULT_MAX_HP);
    const latticeVault = weaverVault;

    const foundPart = manager.findDestructibleById(latticeVault!.vaultId);
    expect(foundPart).not.toBeNull();
    expect(foundPart!.part.spec.kind).toBe('blueprint_vault');
    expect(foundPart!.part.wallCollider.isLive()).toBe(true);

    // 3. Vaults are Tab-targetable via ActorSystem.getTargetableActors()
    const destruction = new DestructionSystem({
      scene,
      sectorManager: manager,
      surfaceMaterial: mat,
    });
    const factions = new FactionSystem();
    const onBlueprintCollect = vi.fn();
    const quanta = new QuantaSystem({
      scene,
      surfaceMaterial: mat,
      onBlueprintCollect,
    });
    const actors = new ActorSystem({
      scene,
      sectorManager: manager,
      destructionSystem: destruction,
      factionSystem: factions,
      quantaSystem: quanta,
      surfaceMaterial: mat,
    });
    const targetables = actors.getTargetableActors();
    const vaultTarget = targetables.find((t) => t.id === latticeVault!.vaultId);
    expect(vaultTarget).toBeDefined();
    expect(vaultTarget!.kind).toBe('blueprint_vault');
    expect(vaultTarget!.maxHp).toBe(BLUEPRINT_VAULT_MAX_HP);

    // 4. WorldMapStore syncs both relic_shrine (-1, -1) & blueprint_vault (-2, -2) markers and updates status
    const mapStore = new WorldMapStore();
    mapStore.syncFromSectorManager(manager);
    const prismSectorMarkers = mapStore.getSector(-1, -1)!.markers;
    const prismShrineMarker = prismSectorMarkers.find((m) => m.kind === 'relic_shrine');
    expect(prismShrineMarker).toBeDefined();
    expect(prismShrineMarker!.live).toBe(true);
    expect(prismShrineMarker!.rewardFormId).toBe('hover_prism');

    const latticeMarkers = mapStore.getSector(-2, -2)!.markers;
    const latticeVaultMarker = latticeMarkers.find((m) => m.kind === 'blueprint_vault');
    expect(latticeVaultMarker).toBeDefined();
    expect(latticeVaultMarker!.live).toBe(true);
    expect(latticeVaultMarker!.rewardFormId).toBe('siege_monolith');

    // Claiming shrine hides crystal & updates map marker live=false
    expect(manager.markRelicShrineClaimed(prismShrineMarker!.id)).toBe(true);
    mapStore.syncFromSectorManager(manager);
    const updatedShrineMarker = mapStore
      .getSector(-1, -1)!
      .markers.find((m) => m.id === prismShrineMarker!.id);
    expect(updatedShrineMarker!.live).toBe(false);

    // Verify far curated Delta Wing (2, -2) & Siege Monolith (-3, 1) shrines are >= 360m & road-clear
    const farManager = new SectorManager({
      scene: new THREE.Scene(),
      surfaceMaterial: mat,
      seed: 42019,
      streamRadius: 0,
      moteCount: 0,
    });
    farManager.warmupAround(2 * SECTOR_SIZE, -2 * SECTOR_SIZE, 0);
    const deltaShrine = farManager
      .getRelicShrinesInActiveSectors()
      .find((s) => s.spec.sx === 2 && s.spec.sz === -2 && s.spec.formId === 'delta_wing');
    expect(deltaShrine).toBeDefined();
    expect(Math.hypot(deltaShrine!.spec.position[0], deltaShrine!.spec.position[2])).toBeGreaterThanOrEqual(
      360,
    );
    expect(
      getHighwayClearance(deltaShrine!.spec.position[0], deltaShrine!.spec.position[2], 42019),
    ).toBeGreaterThanOrEqual(11);

    farManager.warmupAround(-3 * SECTOR_SIZE, 1 * SECTOR_SIZE, 0);
    const siegeShrine = farManager
      .getRelicShrinesInActiveSectors()
      .find((s) => s.spec.sx === -3 && s.spec.sz === 1 && s.spec.formId === 'siege_monolith');
    expect(siegeShrine).toBeDefined();
    expect(Math.hypot(siegeShrine!.spec.position[0], siegeShrine!.spec.position[2])).toBeGreaterThanOrEqual(
      360,
    );
    expect(
      getHighwayClearance(siegeShrine!.spec.position[0], siegeShrine!.spec.position[2], 42019),
    ).toBeGreaterThanOrEqual(11);
    farManager.dispose();

    // Shattering vault spawns a Blueprint Quanta Core that magnetizes within 18m and picks up within 6m
    const vaultPos = new THREE.Vector3(
      latticeVault!.position[0],
      latticeVault!.position[1] + 2,
      latticeVault!.position[2],
    );
    const dmgRes = destruction.applyHit(
      latticeVault!.vaultId,
      vaultPos,
      new THREE.Vector3(0, 0, -1),
      200,
    );
    expect(dmgRes.destroyed).toBe(true);

    quanta.spawnBlueprintCore(vaultPos, latticeVault!.formId, latticeVault!.vaultId, manager);
    expect(quanta.activeBlueprintCoreCount).toBe(1);

    // Player 14m away -> magnetic pull draws Blueprint Core in and collects within 6m
    const collectorPos = vaultPos.clone().add(new THREE.Vector3(14, 0, 0));
    for (let i = 0; i < 45; i++) {
      quanta.update(0.03, i * 0.03, collectorPos);
      if (onBlueprintCollect.mock.calls.length > 0) break;
    }
    expect(onBlueprintCollect).toHaveBeenCalledTimes(1);
    expect(onBlueprintCollect.mock.calls[0]![0].formId).toBe('siege_monolith');
    expect(onBlueprintCollect.mock.calls[0]![0].vaultId).toBe(latticeVault!.vaultId);

    // 5. Allied Faction Gifts map every faction to an unlockable form
    const gifted: Array<{ faction: string; form: string }> = [];
    const giftFactions = new FactionSystem({
      onStanceChange: (ev) => {
        if (ev.stance === 'allied') {
          gifted.push({ faction: ev.factionId, form: FACTION_FORM_GIFTS[ev.factionId] });
        }
      },
    });
    giftFactions.adjustStanding('weavers', 40);
    giftFactions.adjustStanding('archivists', 40);
    giftFactions.adjustStanding('architects', 40);
    giftFactions.adjustStanding('reclaimers', 40);
    expect(gifted).toEqual([
      { faction: 'weavers', form: 'hover_prism' },
      { faction: 'archivists', form: 'delta_wing' },
      { faction: 'architects', form: 'siege_monolith' },
      { faction: 'reclaimers', form: 'siege_monolith' },
    ]);

    actors.dispose();
    quanta.dispose();
    destruction.dispose();
    manager.dispose();
    mat.dispose();
  });
});
