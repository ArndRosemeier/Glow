import { describe, expect, it, vi } from 'vitest';
import {
  MAX_NORMAL_MANUAL_SAVES,
  MAX_SAVE_NAME_LENGTH,
  SAVE_INDEX_STORAGE_KEY,
  SAVE_SLOTS_STORAGE_KEY,
  SAVE_SLOT_KEY_PREFIX,
  SaveSlotStore,
  createEmptyOverclockMap,
  createNeutralFactionStandings,
  getSaveSlotStorageKey,
  overclockListToRecord,
  overclockRecordToList,
  sanitizeSaveName,
  type SaveSnapshotPayload,
  type SaveStorageLike,
} from '../src/persistence/saveStore.ts';
import {
  ROGUE_IRONMAN_STORAGE_KEY,
  createEmptyCoreTiers,
  type RogueIronmanSnapshot,
} from '../src/player/upgradeSystem.ts';
import {
  SaveLoadModal,
  describeSaveWriteResult,
  formatAutosaveStatus,
  formatFormLabel,
  formatPlaytime,
  formatSaveTimestamp,
  type SaveLoadModalState,
} from '../src/ui/saveLoadModal.ts';

class MemoryStorage implements SaveStorageLike {
  readonly map = new Map<string, string>();
  quotaLimitBytes: number | null = null;
  alwaysFailQuota = false;
  failWithGenericError = false;
  setCalls = 0;

  totalBytes(): number {
    let total = 0;
    for (const value of this.map.values()) {
      total += value.length;
    }
    return total;
  }

  getItem(key: string): string | null {
    return this.map.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    this.setCalls += 1;
    if (this.failWithGenericError) {
      throw new Error('SecurityError: storage disabled');
    }
    const existingLen = this.map.get(key)?.length ?? 0;
    const projectedBytes = this.totalBytes() - existingLen + value.length;
    if (
      this.alwaysFailQuota ||
      (this.quotaLimitBytes !== null && projectedBytes > this.quotaLimitBytes)
    ) {
      const err = new Error('QuotaExceededError');
      err.name = 'QuotaExceededError';
      throw err;
    }
    this.map.set(key, value);
  }

  removeItem(key: string): void {
    this.map.delete(key);
  }
}

function makePayload(overrides: Partial<SaveSnapshotPayload> = {}): SaveSnapshotPayload {
  return {
    biomeLabel: 'ORIGAMI REACH',
    player: {
      position: [128.5, 14.25, -340.75],
      yaw: 1.42,
      activeFormId: 'delta_wing',
      integrity: 84,
      energy: 67.5,
    },
    progression: {
      quanta: 420.5,
      totalQuantaEarned: 980,
      coreTiers: {
        ...createEmptyCoreTiers(),
        flux_capacitor: 2,
        prism_resonance: 3,
        kinetic_overdrive: 1,
        aegis_lattice: 2,
      },
      overclocks: {
        ...createEmptyOverclockMap(),
        cycle_twin_bolt: true,
        delta_storm_salvo: true,
      },
      unlockedForms: ['cycle', 'hover_prism', 'delta_wing'],
      claimedSites: ['shrine:0:1', 'vault:-2:3'],
    },
    factionStandings: {
      ...createNeutralFactionStandings(),
      architects: 40,
      reclaimers: -30,
      weavers: 18,
      archivists: 55,
    },
    world: {
      worldSeed: 774219,
      deltaLog: {
        sectors: [
          {
            sx: 1,
            sz: -2,
            destroyedNodes: ['spire_a', 'spire_b'],
            destroyedPlates: ['plate_7'],
            clearedParcels: ['parcel_12'],
            builtStructures: [
              {
                id: 'bld_01',
                parcelId: 'parcel_12',
                kind: 'relay_dome',
                factionId: 'architects',
                blueprintId: 'cyan_relay_dome',
                position: [10, 2, -20],
                rotation: [0, 1.5, 0],
                scale: [1, 1, 1],
                createdAt: 1000,
              },
            ],
            graftedAdditions: [
              {
                graftId: 'graft_9',
                hostNodeId: 'spire_c',
                hostMegastructureId: 'mega_01',
                factionId: 'weavers',
                graftKind: 'cantilever_wing',
                position: [14, 18, -22],
                yaw: 0.75,
                scale: 1.2,
                timestamp: 2000,
              },
            ],
          },
        ],
        grandPlans: [
          ['mega_01', 3, 'weavers'],
          ['mega_02', 2],
        ],
        relayGatesSilenced: ['gate_1_-2', 'gate_4_0'],
      },
      exploredSectors: ['0,0', '1,-2', '2,-1'],
    },
    telemetry: {
      elapsedSeconds: 325.4,
      distanceTravelled: 4820.5,
      boltsFired: 142,
      topSpeed: 76.2,
      biomesVisited: ['lattice', 'origamiReach', 'overclockForge'],
      derezzCount: 2,
    },
    ...overrides,
  };
}

describe('SaveSlotStore — Normal Mode', () => {
  it('supports multiple named manual saves coexisting with one dedicated autosave', () => {
    const storage = new MemoryStorage();
    let clock = 10_000;
    const store = new SaveSlotStore({ storage, now: () => (clock += 1000) });

    const autoRes = store.saveAutosave('normal', makePayload({ biomeLabel: 'THE LATTICE' }), 'SECTOR RUN');
    expect(autoRes.ok).toBe(true);
    expect(autoRes.slot?.id).toBe('normal-autosave');
    expect(autoRes.slot?.kind).toBe('autosave');
    expect(autoRes.slot?.name).toBe('SECTOR RUN [AUTO]');

    const m1 = store.saveManual('normal', 'Alpha Base', makePayload({ biomeLabel: 'ORIGAMI REACH' }));
    const m2 = store.saveManual('normal', 'Forge Assault', makePayload({ biomeLabel: 'OVERCLOCK FORGE' }));
    expect(m1.ok).toBe(true);
    expect(m2.ok).toBe(true);
    expect(m1.slot?.id).not.toBe(m2.slot?.id);

    const normalSlots = store.listSlots('normal');
    expect(normalSlots).toHaveLength(3);
    expect(normalSlots.map((s) => s.name)).toEqual([
      'Forge Assault',
      'Alpha Base',
      'SECTOR RUN [AUTO]',
    ]);
    expect(store.hasNormalSaves()).toBe(true);
    expect(store.hasRogueSave()).toBe(false);
  });

  it('overwrites in place by overwriteSlotId (allowing rename) and by case-insensitive name', () => {
    const storage = new MemoryStorage();
    let clock = 50_000;
    const store = new SaveSlotStore({ storage, now: () => (clock += 1000) });

    const created = store.saveManual('normal', 'Vault Raid', makePayload());
    expect(created.ok).toBe(true);
    const slotId = created.slot!.id;

    // Case-insensitive name match updates in place without duplicating
    const updatedByName = store.saveManual(
      'normal',
      'vault raid',
      makePayload({ biomeLabel: 'ALABASTER ARCHIVE' }),
    );
    expect(updatedByName.ok).toBe(true);
    expect(updatedByName.slot?.id).toBe(slotId);
    expect(updatedByName.slot?.name).toBe('vault raid');
    expect(store.listSlots('normal')).toHaveLength(1);

    // Explicit overwriteSlotId allows renaming the same slot
    const renamed = store.saveManual(
      'normal',
      'Archive Victory',
      makePayload({ biomeLabel: 'THE LATTICE' }),
      slotId,
    );
    expect(renamed.ok).toBe(true);
    expect(renamed.slot?.id).toBe(slotId);
    expect(renamed.slot?.name).toBe('Archive Victory');
    expect(store.listSlots('normal')).toHaveLength(1);
  });

  it('evicts oldest manual save past MAX_NORMAL_MANUAL_SAVES without touching Normal autosave', () => {
    const storage = new MemoryStorage();
    let clock = 100_000;
    const store = new SaveSlotStore({ storage, now: () => (clock += 1000) });

    store.saveAutosave('normal', makePayload());
    const ids: string[] = [];
    for (let i = 1; i <= MAX_NORMAL_MANUAL_SAVES + 2; i++) {
      const res = store.saveManual('normal', `Checkpoint ${i}`, makePayload());
      expect(res.ok).toBe(true);
      ids.push(res.slot!.id);
    }

    const slots = store.listSlots('normal');
    const manuals = slots.filter((s) => s.kind === 'manual');
    const autosaves = slots.filter((s) => s.kind === 'autosave');

    expect(manuals).toHaveLength(MAX_NORMAL_MANUAL_SAVES);
    expect(autosaves).toHaveLength(1);
    expect(autosaves[0]?.id).toBe('normal-autosave');
    // Oldest two checkpoints (1 & 2) were evicted; checkpoints 3..14 remain
    expect(store.loadSlot(ids[0]!)).toBeNull();
    expect(store.loadSlot(ids[1]!)).toBeNull();
    expect(store.loadSlot(ids[2]!)).not.toBeNull();
    expect(store.loadSlot(ids[ids.length - 1]!)).not.toBeNull();
  });

  it('loads Normal slots as deep clones without deleting them from storage', () => {
    const storage = new MemoryStorage();
    const store = new SaveSlotStore({ storage, now: () => 200_000 });

    const saved = store.saveManual('normal', 'Safe Copy', makePayload());
    const id = saved.slot!.id;

    const first = store.loadSlot(id);
    expect(first).not.toBeNull();
    first!.player.position[0] = -9999;
    first!.progression.quanta = 0;
    first!.world.deltaLog.sectors[0]!.destroyedNodes.push('mutated_node');

    const second = store.loadSlot(id);
    expect(second).not.toBeNull();
    expect(second!.player.position[0]).toBe(128.5);
    expect(second!.progression.quanta).toBe(420.5);
    expect(second!.world.deltaLog.sectors[0]!.destroyedNodes).toEqual(['spire_a', 'spire_b']);
    expect(store.listSlots('normal')).toHaveLength(1);

    expect(store.deleteSlot(id)).toBe(true);
    expect(store.deleteSlot(id)).toBe(false);
    expect(store.listSlots('normal')).toHaveLength(0);
  });
});

describe('SaveSlotStore — Rogue Mode Strict Single-Slot Ironman Rules', () => {
  it('enforces listSlots("rogue").length <= 1 across autosave -> manual -> autosave transitions', () => {
    const storage = new MemoryStorage();
    let clock = 500_000;
    const store = new SaveSlotStore({ storage, now: () => (clock += 5000) });

    // 1. Periodic autosave creates 1 Rogue slot
    const auto1 = store.saveAutosave('rogue', makePayload({ biomeLabel: 'THE LATTICE' }));
    expect(auto1.ok).toBe(true);
    expect(store.hasRogueSave()).toBe(true);
    expect(store.hasRogueAutosave()).toBe(true);
    expect(store.listSlots('rogue')).toHaveLength(1);
    expect(store.getRogueSaveSummary()?.kind).toBe('autosave');

    // 2. Real manual named save IMMEDIATELY removes the Rogue autosave
    const manual = store.saveManual(
      'rogue',
      'IRON PHOENIX',
      makePayload({ biomeLabel: 'OVERCLOCK FORGE' }),
    );
    expect(manual.ok).toBe(true);
    expect(manual.prunedAutosave).toBe(true);
    expect(store.hasRogueAutosave()).toBe(false);
    expect(store.hasRogueSave()).toBe(true);
    expect(store.listSlots('rogue')).toHaveLength(1);
    expect(store.getRogueSaveSummary()?.id).toBe('rogue-manual');
    expect(store.getRogueSaveSummary()?.kind).toBe('manual');
    expect(store.getRogueSaveSummary()?.name).toBe('IRON PHOENIX');

    // Second manual save when no autosave exists does not report prunedAutosave
    const manual2 = store.saveManual('rogue', 'IRON PHOENIX II', makePayload());
    expect(manual2.ok).toBe(true);
    expect(manual2.prunedAutosave).toBe(false);
    expect(store.listSlots('rogue')).toHaveLength(1);

    // 3. Subsequent periodic autosave replaces the single Rogue slot in place & preserves name
    const auto2 = store.saveAutosave('rogue', makePayload({ biomeLabel: 'ALABASTER ARCHIVE' }));
    expect(auto2.ok).toBe(true);
    expect(store.listSlots('rogue')).toHaveLength(1);
    expect(store.hasRogueAutosave()).toBe(true);
    expect(store.getRogueSaveSummary()?.id).toBe('rogue-autosave');
    expect(store.getRogueSaveSummary()?.kind).toBe('autosave');
    expect(store.getRogueSaveSummary()?.name).toBe('IRON PHOENIX II');

    // Passing explicit runName updates the preserved Rogue run name
    const auto3 = store.saveAutosave('rogue', makePayload(), 'CRIMSON RUN');
    expect(auto3.ok).toBe(true);
    expect(store.listSlots('rogue')).toHaveLength(1);
    expect(store.getRogueSaveSummary()?.name).toBe('CRIMSON RUN');
  });

  it('consumes (deletes) Rogue slot on consumeRogueSave and default loadSlot, and wipes cleanly', () => {
    const storage = new MemoryStorage();
    const store = new SaveSlotStore({ storage, now: () => 600_000 });

    store.saveManual('rogue', 'ONE LIFE', makePayload());
    expect(store.hasRogueSave()).toBe(true);

    // Peek without consuming
    const peeked = store.loadSlot('rogue-manual', { consumeIfRogue: false });
    expect(peeked?.name).toBe('ONE LIFE');
    expect(store.hasRogueSave()).toBe(true);

    // Default loadSlot consumes Rogue save
    const loaded = store.loadSlot('rogue-manual');
    expect(loaded?.name).toBe('ONE LIFE');
    expect(store.hasRogueSave()).toBe(false);
    expect(store.listSlots('rogue')).toHaveLength(0);

    // Persisted storage also reflects deletion on reload
    const reloaded = new SaveSlotStore({ storage });
    expect(reloaded.hasRogueSave()).toBe(false);

    // Explicit consumeRogueSave() on autosave
    store.saveAutosave('rogue', makePayload(), 'CRASH GUARD');
    const consumed = store.consumeRogueSave();
    expect(consumed?.name).toBe('CRASH GUARD');
    expect(store.consumeRogueSave()).toBeNull();
    expect(store.hasRogueSave()).toBe(false);

    // wipeRogueSave clears manual, autosave, and any lingering legacy key
    store.saveManual('rogue', 'DOOMED RUN', makePayload());
    storage.setItem(ROGUE_IRONMAN_STORAGE_KEY, '{"version":1}');
    store.wipeRogueSave();
    expect(store.hasRogueSave()).toBe(false);
    expect(storage.getItem(ROGUE_IRONMAN_STORAGE_KEY)).toBeNull();
  });
});

describe('SaveSlotStore — Snapshot Fidelity & Legacy Migration', () => {
  it('round-trips complete snapshot fidelity across fresh store instances', () => {
    const storage = new MemoryStorage();
    const original = makePayload();
    const writer = new SaveSlotStore({ storage, now: () => 1_700_000_000_000 });
    const res = writer.saveManual('normal', 'Full Fidelity', original);
    expect(res.ok).toBe(true);

    const reader = new SaveSlotStore({ storage });
    const loaded = reader.loadSlot(res.slot!.id);
    expect(loaded).not.toBeNull();
    expect(loaded!.schemaVersion).toBe(1);
    expect(loaded!.savedAtMs).toBe(1_700_000_000_000);
    expect(loaded!.biomeLabel).toBe('ORIGAMI REACH');
    expect(loaded!.player).toEqual(original.player);
    expect(loaded!.progression).toEqual(original.progression);
    expect(loaded!.factionStandings).toEqual(original.factionStandings);
    expect(loaded!.world).toEqual(original.world);
    expect(loaded!.telemetry).toEqual(original.telemetry);

    const ocList = overclockRecordToList(loaded!.progression.overclocks);
    expect(ocList).toEqual(['cycle_twin_bolt', 'delta_storm_salvo']);
    expect(overclockListToRecord(ocList)).toEqual(loaded!.progression.overclocks);
  });

  it('migrates legacy glow.rogueRun.v1 snapshot into glow.saves.v1 and removes old key', () => {
    const storage = new MemoryStorage();
    const legacy: RogueIronmanSnapshot = {
      version: 1,
      savedAt: 1_700_000_123_456,
      quanta: 215,
      coreTiers: {
        flux_capacitor: 1,
        prism_resonance: 2,
        kinetic_overdrive: 0,
        aegis_lattice: 3,
      },
      overclocks: ['prism_refraction_split', 'siege_repulsor_nova'],
      unlockedForms: ['cycle', 'hover_prism', 'siege_monolith'],
      integrity: 72,
      position: [45, 8, -90],
      yaw: 2.1,
      activeFormId: 'hover_prism',
      factionStandings: {
        architects: 12,
        reclaimers: -15,
        weavers: 40,
        archivists: 5,
      },
    };
    storage.setItem(ROGUE_IRONMAN_STORAGE_KEY, JSON.stringify(legacy));

    const store = new SaveSlotStore({ storage });
    expect(storage.getItem(ROGUE_IRONMAN_STORAGE_KEY)).toBeNull();
    expect(store.hasRogueSave()).toBe(true);
    expect(store.hasRogueAutosave()).toBe(true);
    expect(store.getRogueSaveSummary()?.name).toBe('LEGACY IRONMAN');

    const migrated = store.loadSlot('rogue-autosave', { consumeIfRogue: false });
    expect(migrated).not.toBeNull();
    expect(migrated!.player.position).toEqual([45, 8, -90]);
    expect(migrated!.player.activeFormId).toBe('hover_prism');
    expect(migrated!.player.integrity).toBe(72);
    expect(migrated!.progression.quanta).toBe(215);
    expect(migrated!.progression.coreTiers.aegis_lattice).toBe(3);
    expect(migrated!.progression.overclocks.prism_refraction_split).toBe(true);
    expect(migrated!.progression.overclocks.siege_repulsor_nova).toBe(true);
    expect(migrated!.progression.unlockedForms).toEqual(['cycle', 'hover_prism', 'siege_monolith']);
    expect(migrated!.factionStandings.weavers).toBe(40);
  });

  it('ignores corrupt legacy JSON and never overwrites an existing Rogue save', () => {
    const storage = new MemoryStorage();
    storage.setItem(ROGUE_IRONMAN_STORAGE_KEY, '{corrupt json');
    const storeA = new SaveSlotStore({ storage });
    expect(storeA.hasRogueSave()).toBe(false);

    // Existing Rogue save is preserved over legacy key
    storeA.saveManual('rogue', 'CURRENT RUN', makePayload());
    storage.setItem(
      ROGUE_IRONMAN_STORAGE_KEY,
      JSON.stringify({
        version: 1,
        savedAt: 100,
        quanta: 10,
        coreTiers: createEmptyCoreTiers(),
        overclocks: [],
        unlockedForms: ['cycle'],
        integrity: 50,
        position: [0, 0, 0],
        yaw: 0,
        activeFormId: 'cycle',
        factionStandings: {},
      }),
    );
    const storeB = new SaveSlotStore({ storage });
    expect(storeB.getRogueSaveSummary()?.name).toBe('CURRENT RUN');
  });
});

describe('SaveSlotStore — Sanitization, Corrupt Storage & Quota Resilience', () => {
  it('sanitizes save names cleanly and falls back when empty', () => {
    expect(sanitizeSaveName('  Hello\t\n\x07   Grid  ', 'FALLBACK')).toBe('Hello Grid');
    expect(sanitizeSaveName('   \x00\x1f  ', 'IRONMAN RUN')).toBe('IRONMAN RUN');
    expect(sanitizeSaveName('A'.repeat(60), 'FALLBACK')).toHaveLength(MAX_SAVE_NAME_LENGTH);
  });

  it('recovers cleanly from corrupt JSON and enforces single Rogue slot on tampered payloads', () => {
    const storage = new MemoryStorage();
    storage.setItem(SAVE_SLOTS_STORAGE_KEY, 'not valid json {{{');
    const s1 = new SaveSlotStore({ storage });
    expect(s1.listSlots()).toEqual([]);

    // Tampered storage trying to smuggle 2 Rogue slots via rogueSlot + rogueSlots
    const base = makePayload();
    storage.setItem(
      SAVE_SLOTS_STORAGE_KEY,
      JSON.stringify({
        schemaVersion: 1,
        nextSeq: 5,
        normalAutosave: null,
        normalManuals: [],
        rogueSlot: {
          schemaVersion: 1,
          id: 'rogue-autosave',
          name: 'OLD AUTO',
          mode: 'rogue',
          kind: 'autosave',
          savedAtMs: 1000,
          ...base,
        },
        rogueSlots: [
          {
            schemaVersion: 1,
            id: 'rogue-manual',
            name: 'NEWER MANUAL',
            mode: 'rogue',
            kind: 'manual',
            savedAtMs: 5000,
            ...base,
          },
        ],
      }),
    );
    const s2 = new SaveSlotStore({ storage });
    expect(s2.listSlots('rogue')).toHaveLength(1);
    expect(s2.getRogueSaveSummary()?.name).toBe('NEWER MANUAL');
  });

  it('rejects invalid snapshot payloads cleanly', () => {
    const storage = new MemoryStorage();
    const store = new SaveSlotStore({ storage });
    const bad = makePayload();
    bad.player.position = [Number.NaN, 0, 0];
    const res = store.saveManual('normal', 'Bad', bad);
    expect(res.ok).toBe(false);
    expect(res.error).toBe('invalid_input');
  });

  it('recovers from QuotaExceededError by compacting/evicting older slots and rolls back if unrecoverable', () => {
    const storage = new MemoryStorage();
    let clock = 1000;
    const store = new SaveSlotStore({ storage, now: () => (clock += 1000) });

    // Create a manual save with bulky deltaLog
    const bulky = makePayload();
    for (let i = 0; i < 15; i++) {
      bulky.world.deltaLog.sectors.push({
        sx: i + 10,
        sz: i,
        destroyedNodes: [`node_a_${i}`, `node_b_${i}`],
        destroyedPlates: [`plate_${i}`],
        clearedParcels: [`parcel_${i}`],
        builtStructures: [
          {
            id: `bld_${i}`,
            parcelId: `parcel_${i}`,
            kind: 'relay_dome',
            position: [i, 0, i],
            rotation: [0, 0, 0],
            scale: [1, 1, 1],
          },
        ],
      });
    }
    const s1 = store.saveManual('normal', 'Oldest Heavy', bulky);
    expect(s1.ok).toBe(true);
    const firstTotalBytes = storage.totalBytes();

    // Limit quota so adding a 2nd save fails initially, then succeeds after evicting Oldest Heavy's per-slot key
    storage.quotaLimitBytes = Math.floor(firstTotalBytes * 1.15);
    const s2 = store.saveManual('normal', 'Newest Save', makePayload());
    expect(s2.ok).toBe(true);
    expect(s2.slot?.name).toBe('Newest Save');
    expect(store.loadSlot(s2.slot!.id)).not.toBeNull();
    expect(store.loadSlot(s1.slot!.id)).toBeNull();
    expect(storage.getItem(getSaveSlotStorageKey(s1.slot!.id))).toBeNull();

    // Unrecoverable finite-quota overflow (incoming slot alone exceeds entire quota) rolls back BOTH memory AND storage keys!
    const beforeCount = store.listSlots('normal').length;
    const beforeS2Raw = storage.getItem(getSaveSlotStorageKey(s2.slot!.id));
    const beforeIndexRaw = storage.getItem(SAVE_INDEX_STORAGE_KEY);
    storage.quotaLimitBytes = storage.totalBytes() + 200;
    const oversized = makePayload();
    for (let i = 0; i < 60; i++) {
      oversized.world.deltaLog.sectors.push({
        sx: i + 100,
        sz: i,
        destroyedNodes: [`huge_node_a_${i}`, `huge_node_b_${i}`, `huge_node_c_${i}`],
        destroyedPlates: [`huge_plate_${i}`],
        clearedParcels: [`huge_parcel_${i}`],
        builtStructures: [],
      });
    }
    const tooBig = store.saveManual('normal', 'Oversized Write', oversized);
    expect(tooBig.ok).toBe(false);
    expect(tooBig.error).toBe('quota_exceeded');
    expect(store.listSlots('normal')).toHaveLength(beforeCount);
    expect(storage.getItem(getSaveSlotStorageKey(s2.slot!.id))).toBe(beforeS2Raw);
    expect(storage.getItem(SAVE_INDEX_STORAGE_KEY)).toBe(beforeIndexRaw);

    // Unrecoverable alwaysFailQuota returns quota_exceeded and rolls back in-memory state cleanly
    storage.alwaysFailQuota = true;
    const failed = store.saveManual('normal', 'Doomed Write', makePayload());
    expect(failed.ok).toBe(false);
    expect(failed.error).toBe('quota_exceeded');
    expect(store.listSlots('normal')).toHaveLength(beforeCount);

    // Generic storage error returns storage_unavailable and rolls back
    storage.alwaysFailQuota = false;
    storage.failWithGenericError = true;
    const unavail = store.saveManual('normal', 'Unavailable Write', makePayload());
    expect(unavail.ok).toBe(false);
    expect(unavail.error).toBe('storage_unavailable');
    expect(store.listSlots('normal')).toHaveLength(beforeCount);
  });
});

describe('SaveSlotStore — v2 Per-Slot Storage, Migration & Lossless Quota Eviction', () => {
  it('stores lightweight v2 index (< 4 KB) + isolated per-slot keys and cleans up keys on delete, consume, wipe, cap eviction, and clearAll', () => {
    const storage = new MemoryStorage();
    let clock = 10_000;
    const store = new SaveSlotStore({ storage, now: () => (clock += 1000) });

    const auto = store.saveAutosave('normal', makePayload(), 'GRID');
    const m1 = store.saveManual('normal', 'Slot One', makePayload());
    const rAuto = store.saveAutosave('rogue', makePayload(), 'IRON');
    expect(auto.ok && m1.ok && rAuto.ok).toBe(true);

    // Never writes legacy monolithic glow.saves.v1 key
    expect(storage.getItem(SAVE_SLOTS_STORAGE_KEY)).toBeNull();

    // Index exists under glow.saves.index.v2, is schemaVersion 2, and stays tiny (< 4 KB)
    const indexRaw = storage.getItem(SAVE_INDEX_STORAGE_KEY);
    expect(indexRaw).not.toBeNull();
    expect(indexRaw!.length).toBeLessThan(4096);
    const parsedIndex = JSON.parse(indexRaw!) as { schemaVersion: number; slots: unknown[] };
    expect(parsedIndex.schemaVersion).toBe(2);
    expect(parsedIndex.slots).toHaveLength(3);

    // Each slot is isolated under glow.saves.slot.<id>.v2
    const autoKey = getSaveSlotStorageKey(auto.slot!.id);
    const m1Key = getSaveSlotStorageKey(m1.slot!.id);
    const rAutoKey = getSaveSlotStorageKey(rAuto.slot!.id);
    expect(m1Key.startsWith(SAVE_SLOT_KEY_PREFIX)).toBe(true);
    expect(storage.getItem(autoKey)).not.toBeNull();
    expect(storage.getItem(m1Key)).not.toBeNull();
    expect(storage.getItem(rAutoKey)).not.toBeNull();

    // Rogue manual save removes old rogue-autosave key cleanly
    const rManual = store.saveManual('rogue', 'IRON MANUAL', makePayload());
    expect(rManual.ok).toBe(true);
    const rManualKey = getSaveSlotStorageKey(rManual.slot!.id);
    expect(storage.getItem(rAutoKey)).toBeNull();
    expect(storage.getItem(rManualKey)).not.toBeNull();

    // consumeRogueSave deletes the per-slot Rogue key cleanly
    const consumed = store.consumeRogueSave();
    expect(consumed?.name).toBe('IRON MANUAL');
    expect(storage.getItem(rManualKey)).toBeNull();

    // wipeRogueSave deletes the per-slot Rogue key cleanly
    store.saveAutosave('rogue', makePayload(), 'DOOMED');
    expect(storage.getItem(rAutoKey)).not.toBeNull();
    store.wipeRogueSave();
    expect(storage.getItem(rAutoKey)).toBeNull();

    // deleteSlot deletes the per-slot key cleanly
    expect(store.deleteSlot(m1.slot!.id)).toBe(true);
    expect(storage.getItem(m1Key)).toBeNull();

    // Exceeding MAX_NORMAL_MANUAL_SAVES deletes evicted manual slot key cleanly
    const manualIds: string[] = [];
    for (let i = 1; i <= MAX_NORMAL_MANUAL_SAVES + 1; i++) {
      const r = store.saveManual('normal', `Cap Slot ${i}`, makePayload());
      expect(r.ok).toBe(true);
      manualIds.push(r.slot!.id);
    }
    expect(storage.getItem(getSaveSlotStorageKey(manualIds[0]!))).toBeNull();
    expect(storage.getItem(getSaveSlotStorageKey(manualIds[1]!))).not.toBeNull();

    // clearAll removes every per-slot key and the v2 index leaving 0 orphaned blobs
    store.clearAll();
    expect(storage.map.size).toBe(0);
  });

  it('automatically migrates legacy monolithic glow.saves.v1 into v2 per-slot keys and removes glow.saves.v1', () => {
    const storage = new MemoryStorage();
    const baseA = makePayload({ biomeLabel: 'ORIGAMI REACH' });
    const baseB = makePayload({ biomeLabel: 'OVERCLOCK FORGE' });
    const legacyV1 = {
      schemaVersion: 1,
      nextSeq: 7,
      normalAutosave: {
        schemaVersion: 1,
        id: 'normal-autosave',
        name: 'LEGACY AUTO',
        mode: 'normal',
        kind: 'autosave',
        savedAtMs: 1000,
        ...baseA,
      },
      normalManuals: [
        {
          schemaVersion: 1,
          id: 'normal-manual-alpha-3',
          name: 'Legacy Alpha',
          mode: 'normal',
          kind: 'manual',
          savedAtMs: 2000,
          ...baseB,
        },
      ],
      rogueSlot: {
        schemaVersion: 1,
        id: 'rogue-manual',
        name: 'Legacy Ironman',
        mode: 'rogue',
        kind: 'manual',
        savedAtMs: 3000,
        ...baseA,
      },
    };
    storage.setItem(SAVE_SLOTS_STORAGE_KEY, JSON.stringify(legacyV1));

    const migratedStore = new SaveSlotStore({ storage });
    expect(migratedStore.listSlots()).toHaveLength(3);

    // Monolithic v1 key removed; v2 index + 3 per-slot keys written
    expect(storage.getItem(SAVE_SLOTS_STORAGE_KEY)).toBeNull();
    expect(storage.getItem(SAVE_INDEX_STORAGE_KEY)).not.toBeNull();
    expect(storage.getItem(getSaveSlotStorageKey('normal-autosave'))).not.toBeNull();
    expect(storage.getItem(getSaveSlotStorageKey('normal-manual-alpha-3'))).not.toBeNull();
    expect(storage.getItem(getSaveSlotStorageKey('rogue-manual'))).not.toBeNull();

    // Reload from fresh store instance and verify full snapshot fidelity including graftedAdditions
    const reloaded = new SaveSlotStore({ storage });
    expect(reloaded.listSlots()).toHaveLength(3);
    const loadedManual = reloaded.loadSlot('normal-manual-alpha-3');
    expect(loadedManual?.name).toBe('Legacy Alpha');
    expect(loadedManual?.world.deltaLog.sectors[0]?.graftedAdditions).toEqual(
      baseB.world.deltaLog.sectors[0]?.graftedAdditions,
    );
    const loadedRogue = reloaded.loadSlot('rogue-manual', { consumeIfRogue: false });
    expect(loadedRogue?.name).toBe('Legacy Ironman');
  });

  it('preserves graftedAdditions, grandPlans, and relayGatesSilenced during normal saves and QuotaExceededError compaction', () => {
    const storage = new MemoryStorage();
    const store = new SaveSlotStore({ storage, now: () => 50_000 });

    const heavyPayload = makePayload();
    // Add a sector that ONLY contains graftedAdditions + builtStructures (no destroyedNodes/Plates/Parcels)
    heavyPayload.world.deltaLog.sectors.push({
      sx: 5,
      sz: 5,
      destroyedNodes: [],
      destroyedPlates: [],
      clearedParcels: [],
      builtStructures: Array.from({ length: 18 }, (_, i) => ({
        id: `redundant_bld_${i}`,
        parcelId: `parcel_heavy_${i}`,
        kind: 'relay_dome',
        position: [i * 4, 0, i * 4] as [number, number, number],
        rotation: [0, 0, 0] as [number, number, number],
        scale: [1, 1, 1] as [number, number, number],
      })),
      graftedAdditions: [
        {
          graftId: 'graft_preserved_only',
          hostNodeId: 'spire_graft_only',
          hostMegastructureId: 'mega_09',
          factionId: 'architects',
          graftKind: 'faction_spire_crown',
          position: [50, 30, 50],
          yaw: 1.1,
          scale: 1.5,
          timestamp: 9000,
        },
      ],
    });

    // Measure uncompacted size vs compacted size so first write throws QuotaExceededError and Step 1 compaction succeeds
    const probe = new SaveSlotStore({ storage: new MemoryStorage(), now: () => 50_000 });
    probe.saveManual('normal', 'Probe', heavyPayload);
    const uncompactedSlotLen = JSON.stringify(probe.loadSlot(probe.listSlots('normal')[0]!.id)).length;

    // Quota slightly below uncompacted size, comfortably above compacted size (without builtStructures)
    storage.quotaLimitBytes = uncompactedSlotLen - 300;
    const res = store.saveManual('normal', 'Compacted Grafts', heavyPayload);
    expect(res.ok).toBe(true);

    const loaded = store.loadSlot(res.slot!.id)!;
    expect(loaded.world.deltaLog.grandPlans).toEqual(heavyPayload.world.deltaLog.grandPlans);
    expect(loaded.world.deltaLog.relayGatesSilenced).toEqual(
      heavyPayload.world.deltaLog.relayGatesSilenced,
    );
    const graftOnlySector = loaded.world.deltaLog.sectors.find((s) => s.sx === 5 && s.sz === 5);
    expect(graftOnlySector).toBeDefined();
    expect(graftOnlySector!.builtStructures).toEqual([]);
    expect(graftOnlySector!.graftedAdditions).toHaveLength(1);
    expect(graftOnlySector!.graftedAdditions![0]!.graftId).toBe('graft_preserved_only');
    // Original sector's graftedAdditions are also preserved!
    const firstSector = loaded.world.deltaLog.sectors.find((s) => s.sx === 1 && s.sz === -2);
    expect(firstSector?.graftedAdditions?.[0]?.graftId).toBe('graft_9');
  });

  it('loop-evicts multiple oldest Normal manual slots on QuotaExceededError without corrupting surviving Rogue or Normal slots deltaLog', () => {
    const storage = new MemoryStorage();
    let clock = 100_000;
    const store = new SaveSlotStore({ storage, now: () => (clock += 1000) });

    const makeHeavyPayload = (tag: string, sectorCount: number): SaveSnapshotPayload => {
      const p = makePayload({ biomeLabel: tag });
      for (let i = 0; i < sectorCount; i++) {
        p.world.deltaLog.sectors.push({
          sx: i + 20,
          sz: i,
          destroyedNodes: [`${tag}_node_a_${i}`, `${tag}_node_b_${i}`],
          destroyedPlates: [`${tag}_plate_${i}`],
          clearedParcels: [`${tag}_parcel_${i}`],
          builtStructures: [
            {
              id: `${tag}_bld_${i}`,
              parcelId: `${tag}_parcel_${i}`,
              kind: 'relay_dome',
              position: [i, 0, i],
              rotation: [0, 0, 0],
              scale: [1, 1, 1],
            },
          ],
        });
      }
      return p;
    };

    // Save a Rogue slot (must NEVER be evicted or have its sectors wiped!)
    const rogueOriginal = makeHeavyPayload('ROGUE', 4);
    const rogueRes = store.saveManual('rogue', 'IRON SURVIVOR', rogueOriginal);
    expect(rogueRes.ok).toBe(true);

    // Save 3 Normal manual slots (oldest -> newest)
    const m1 = store.saveManual('normal', 'Manual One', makeHeavyPayload('M1', 10));
    const m2 = store.saveManual('normal', 'Manual Two', makeHeavyPayload('M2', 10));
    const m3 = store.saveManual('normal', 'Manual Three', makeHeavyPayload('M3', 4));
    expect(m1.ok && m2.ok && m3.ok).toBe(true);

    const rogueBytes = storage.getItem(getSaveSlotStorageKey('rogue-manual'))!.length;
    const m3Bytes = storage.getItem(getSaveSlotStorageKey(m3.slot!.id))!.length;
    const indexBytes = storage.getItem(SAVE_INDEX_STORAGE_KEY)!.length;

    // Incoming 4th Normal manual save requires evicting BOTH Manual One AND Manual Two to fit alongside Rogue + Manual Three!
    const incomingPayload = makeHeavyPayload('M4', 4);
    const probeStore = new SaveSlotStore({ storage: new MemoryStorage(), now: () => 200_000 });
    probeStore.saveManual('normal', 'Manual Four', incomingPayload);
    const incomingSize = JSON.stringify(probeStore.loadSlot(probeStore.listSlots('normal')[0]!.id)).length;

    storage.quotaLimitBytes = rogueBytes + m3Bytes + incomingSize + indexBytes + 600;
    const m4 = store.saveManual('normal', 'Manual Four', incomingPayload);
    expect(m4.ok).toBe(true);

    // Both oldest manuals (m1 & m2) were evicted in the loop and their per-slot keys deleted
    expect(store.loadSlot(m1.slot!.id)).toBeNull();
    expect(store.loadSlot(m2.slot!.id)).toBeNull();
    expect(storage.getItem(getSaveSlotStorageKey(m1.slot!.id))).toBeNull();
    expect(storage.getItem(getSaveSlotStorageKey(m2.slot!.id))).toBeNull();

    // Surviving Manual Three AND Rogue slot retained 100% intact deltaLog (including sectors & builtStructures!)
    const survivingM3 = store.loadSlot(m3.slot!.id);
    expect(survivingM3).not.toBeNull();
    expect(survivingM3!.world.deltaLog.sectors).toHaveLength(5);
    expect(survivingM3!.world.deltaLog.sectors[1]!.builtStructures).toHaveLength(1);

    const survivingRogue = store.loadSlot('rogue-manual', { consumeIfRogue: false });
    expect(survivingRogue).not.toBeNull();
    expect(survivingRogue!.world.deltaLog).toEqual(rogueOriginal.world.deltaLog);

    // Reloading from storage confirms exact v2 persistence integrity
    const reloaded = new SaveSlotStore({ storage });
    expect(reloaded.listSlots('normal').map((s) => s.name)).toEqual(['Manual Four', 'Manual Three']);
    expect(reloaded.listSlots('rogue').map((s) => s.name)).toEqual(['IRON SURVIVOR']);
  });
});

describe('SaveLoadModal — Formatting Helpers & Headless Lifecycle', () => {
  it('formats playtime, timestamps, form labels, autosave status, and write feedback deterministically', () => {
    expect(formatPlaytime(0)).toBe('00:00');
    expect(formatPlaytime(-5)).toBe('00:00');
    expect(formatPlaytime(265.9)).toBe('04:25');
    expect(formatPlaytime(3725)).toBe('1:02:05');

    expect(formatFormLabel('cycle')).toBe('CYCLE');
    expect(formatFormLabel('hover_prism')).toBe('PRISM');
    expect(formatFormLabel('delta_wing')).toBe('DELTA');
    expect(formatFormLabel('siege_monolith')).toBe('SIEGE');

    const now = Date.UTC(2026, 10, 30, 14, 30, 0);
    expect(formatSaveTimestamp(now - 20_000, now)).toBe('JUST NOW');
    expect(formatSaveTimestamp(now - 5 * 60_000, now)).toBe('5M AGO');
    expect(formatSaveTimestamp(now - 3 * 3600_000, now)).toBe('3H AGO');
    expect(formatSaveTimestamp(Date.UTC(2026, 10, 28, 9, 5, 0), now)).toBe('2026-11-28 09:05');

    expect(
      formatAutosaveStatus({ lastAutosaveMs: null, nextAutosaveSec: 44.2 }, now),
    ).toBe('LAST AUTO: NONE · NEXT IN 45S');
    expect(
      formatAutosaveStatus({ lastAutosaveMs: now - 120_000, nextAutosaveSec: 12 }, now),
    ).toBe('LAST AUTO: 2M AGO · NEXT IN 12S');

    const prunedMsg = describeSaveWriteResult(
      {
        ok: true,
        prunedAutosave: true,
        slot: {
          id: 'rogue-manual',
          name: 'IRON RUN',
          mode: 'rogue',
          kind: 'manual',
          savedAtMs: now,
          biomeLabel: 'THE LATTICE',
          activeFormId: 'cycle',
          unlockedCount: 1,
          quanta: 50,
          integrity: 100,
          elapsedSeconds: 90,
        },
      },
      'IRON RUN',
    );
    expect(prunedMsg.tone).toBe('amber');
    expect(prunedMsg.message).toContain('IRON RUN');
    expect(prunedMsg.message).toContain('AUTOSAVE REMOVED');

    expect(describeSaveWriteResult({ ok: false, error: 'quota_exceeded' }, 'X').tone).toBe('crimson');
    expect(describeSaveWriteResult({ ok: false, error: 'storage_unavailable' }, 'X').tone).toBe('crimson');
    expect(describeSaveWriteResult({ ok: false, error: 'invalid_input' }, 'X').tone).toBe('crimson');
  });

  it('supports headless Node open/updateState/setFeedback/close/dispose safely', () => {
    const onClose = vi.fn();
    const modal = new SaveLoadModal(null, {
      onClose,
      onSaveManual: () => ({ ok: true }),
      onSaveAndReturnToTitle: () => ({ ok: true }),
      onLoadSlot: () => {},
      onDeleteSlot: () => {},
    });

    const state: SaveLoadModalState = {
      inActiveRun: true,
      activeMode: 'normal',
      activeRunName: 'GRID RUN',
      canSaveCurrentRun: true,
      lastAutosaveMs: null,
      nextAutosaveSec: 30,
      normalSlots: [],
      rogueSlot: null,
    };

    expect(modal.isOpen()).toBe(false);
    modal.open(state);
    expect(modal.isOpen()).toBe(true);
    modal.updateState({ ...state, nextAutosaveSec: 15 });
    modal.setFeedback('SAVED', 'cyan');
    modal.close();
    expect(modal.isOpen()).toBe(false);
    expect(onClose).toHaveBeenCalledTimes(1);
    modal.close();
    expect(onClose).toHaveBeenCalledTimes(1);
    modal.dispose();
  });

  it('persists v0.027 unlockedCoreTiers, unlockedOverclocks, and liberatedCoreIds 1:1 while preserving legacy save compatibility', () => {
    const storage = new MemoryStorage();
    let clock = 200_000;
    const store = new SaveSlotStore({ storage, now: () => (clock += 1000) });

    const basePayload = makePayload();
    const v27Payload: SaveSnapshotPayload = {
      ...basePayload,
      progression: {
        ...basePayload.progression,
        unlockedCoreTiers: {
          flux_capacitor: 3,
          prism_resonance: 2,
          kinetic_overdrive: 1,
          aegis_lattice: 2,
        },
        unlockedOverclocks: ['cycle_twin_bolt', 'delta_storm_salvo'],
      },
      world: {
        ...basePayload.world,
        liberatedCoreIds: ['halo_sovereign', 'citadel_sovereign'],
      },
    };

    const saved = store.saveManual('normal', 'Sovereign Raid', v27Payload);
    expect(saved.ok).toBe(true);
    const reloaded = new SaveSlotStore({ storage, now: () => clock });
    const loaded = reloaded.loadSlot(saved.slot!.id);
    expect(loaded).not.toBeNull();
    expect(loaded?.progression.unlockedCoreTiers).toEqual({
      flux_capacitor: 3,
      prism_resonance: 2,
      kinetic_overdrive: 1,
      aegis_lattice: 2,
    });
    expect(loaded?.progression.unlockedOverclocks).toEqual([
      'cycle_twin_bolt',
      'delta_storm_salvo',
    ]);
    expect(loaded?.world.liberatedCoreIds).toEqual([
      'halo_sovereign',
      'citadel_sovereign',
    ]);

    // Legacy payload omitting optional v0.027 fields still loads cleanly
    const legacyRes = store.saveManual('normal', 'Legacy Save', makePayload());
    expect(legacyRes.ok).toBe(true);
    const reloaded2 = new SaveSlotStore({ storage, now: () => clock });
    const legacyLoaded = reloaded2.loadSlot(legacyRes.slot!.id);
    expect(legacyLoaded).not.toBeNull();
    expect(legacyLoaded?.progression.unlockedCoreTiers).toBeUndefined();
    expect(legacyLoaded?.progression.unlockedOverclocks).toBeUndefined();
    expect(legacyLoaded?.world.liberatedCoreIds).toBeUndefined();
  });
});

