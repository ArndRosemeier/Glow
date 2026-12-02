import { describe, expect, it } from 'vitest';
import {
  SIM_FACTION_ORDER,
  SIM_SLOT_ORDER,
  createSeededRng,
  formatBalanceReport,
  runFullBalanceSuite,
} from '../src/factions/balanceSimulator.ts';
import { FACTION_IDENTITIES } from '../src/factions/coalitions.ts';
import type { FactionId } from '../src/factions/factionSystem.ts';
import {
  ALL_NPC_COMBAT_ROLES,
  FACTION_NPC_PROFILES,
  FACTION_PITCH_CARDS,
  FACTION_VEHICLES,
  getAllFactionVehicles,
  getFactionNpcProfile,
  getFactionPitchCard,
  getFactionVehicle,
  getFactionVehicleBySlot,
  getFactionVehicles,
} from '../src/factions/factionVehicles.ts';
import type { PlayerFormId } from '../src/player/types.ts';

const EXPECTED_VEHICLE_NAMES: Readonly<Record<FactionId, Readonly<Record<PlayerFormId, string>>>> = {
  weavers: {
    cycle: 'Silkblade Runner',
    hover_prism: 'Prism Glider',
    delta_wing: 'Zephyr Kite',
    siege_monolith: 'Spire Weaver',
  },
  architects: {
    cycle: 'Vector Strider',
    hover_prism: 'Lattice Lens',
    delta_wing: 'Orthogon Hawk',
    siege_monolith: 'Monolith Cube',
  },
  reclaimers: {
    cycle: 'Forge Ram',
    hover_prism: 'Crucible Skiff',
    delta_wing: 'Slag Gunship',
    siege_monolith: 'Foundry Dreadnought',
  },
  archivists: {
    cycle: 'Astrolabe Chariot',
    hover_prism: 'Sanctuary Vessel',
    delta_wing: 'Solaris Seraph',
    siege_monolith: 'Vault Sovereign',
  },
};

describe('Glow v0.033 — 4-Faction Asymmetric Vehicle Roster', () => {
  it('defines 16 unique player vehicles with distinct IDs, names, labels, and silhouettes', () => {
    const all = getAllFactionVehicles();
    expect(all).toHaveLength(16);

    const ids = new Set(all.map((v) => v.vehicleId));
    const names = new Set(all.map((v) => v.displayName));
    const labels = new Set(all.map((v) => v.shortLabel));
    const silhouettes = new Set(all.map((v) => v.silhouetteKey));

    expect(ids.size).toBe(16);
    expect(names.size).toBe(16);
    expect(labels.size).toBe(16);
    expect(silhouettes.size).toBe(16);

    for (const factionId of SIM_FACTION_ORDER) {
      const factionRoster = getFactionVehicles(factionId);
      expect(factionRoster).toHaveLength(4);

      for (let i = 0; i < SIM_SLOT_ORDER.length; i++) {
        const formId = SIM_SLOT_ORDER[i]!;
        const spec = getFactionVehicle(factionId, formId);
        const bySlot = getFactionVehicleBySlot(factionId, (i + 1) as 1 | 2 | 3 | 4);
        expect(spec).toBe(bySlot);
        expect(spec.factionId).toBe(factionId);
        expect(spec.slotFormId).toBe(formId);
        expect(spec.slot).toBe(i + 1);
        expect(spec.displayName).toBe(EXPECTED_VEHICLE_NAMES[factionId][formId]);
        expect(spec.accentHex).toBe(FACTION_IDENTITIES[factionId].primaryHex);
        expect(spec.hullMultiplier).toBeCloseTo(spec.maxHull / 100, 2);

        for (const bar of [
          spec.statBars.speed,
          spec.statBars.firepower,
          spec.statBars.defense,
          spec.statBars.utility,
        ]) {
          expect(bar).toBeGreaterThanOrEqual(1);
          expect(bar).toBeLessThanOrEqual(5);
        }
      }
    }
  });

  it('enforces genuine StarCraft-style faction asymmetry in every single vehicle slot', () => {
    for (const slot of SIM_SLOT_ORDER) {
      const w = FACTION_VEHICLES.weavers[slot];
      const a = FACTION_VEHICLES.architects[slot];
      const r = FACTION_VEHICLES.reclaimers[slot];
      const v = FACTION_VEHICLES.archivists[slot];

      // Weavers: clearly fastest, nimblest, highest evasion, longest light-wake
      expect(w.cruiseSpeed).toBeGreaterThan(v.cruiseSpeed);
      expect(w.cruiseSpeed).toBeGreaterThan(a.cruiseSpeed);
      expect(w.cruiseSpeed).toBeGreaterThan(r.cruiseSpeed);
      expect(w.boostSpeed).toBeGreaterThan(Math.max(a.boostSpeed, r.boostSpeed, v.boostSpeed));
      expect(w.turnRateMultiplier).toBeGreaterThan(
        Math.max(a.turnRateMultiplier, r.turnRateMultiplier, v.turnRateMultiplier),
      );
      expect(w.evasionRating).toBeGreaterThan(
        Math.max(a.evasionRating, r.evasionRating, v.evasionRating),
      );
      expect(w.wakeDurationMultiplier).toBeGreaterThan(
        Math.max(a.wakeDurationMultiplier, r.wakeDurationMultiplier, v.wakeDurationMultiplier),
      );

      // Architects: longest range, fastest projectiles, highest lock range & beam ramp
      expect(a.weaponRange).toBeGreaterThan(Math.max(w.weaponRange, r.weaponRange, v.weaponRange));
      expect(a.projectileSpeed).toBeGreaterThan(
        Math.max(w.projectileSpeed, r.projectileSpeed, v.projectileSpeed),
      );
      expect(a.lockRangeMultiplier).toBeGreaterThan(
        Math.max(w.lockRangeMultiplier, r.lockRangeMultiplier, v.lockRangeMultiplier),
      );
      expect(a.beamRampMax).toBeGreaterThan(Math.max(w.beamRampMax, r.beamRampMax, v.beamRampMax));

      // Reclaimers: heaviest hull, strongest armor (lowest damageMultiplier), widest splash, slowest, zero shields
      expect(r.maxHull).toBeGreaterThan(Math.max(w.maxHull, a.maxHull, v.maxHull));
      expect(r.damageMultiplier).toBeLessThan(
        Math.min(w.damageMultiplier, a.damageMultiplier, v.damageMultiplier),
      );
      expect(r.splashRadius).toBeGreaterThan(
        Math.max(w.splashRadius, a.splashRadius, v.splashRadius),
      );
      expect(r.cruiseSpeed).toBeLessThan(Math.min(w.cruiseSpeed, a.cruiseSpeed, v.cruiseSpeed));
      expect(r.maxShield).toBe(0);
      expect(r.shieldRegenPerSec).toBe(0);

      // Archivists: deepest regenerating harmonic shields & fastest shield recharge delay
      expect(v.maxShield).toBeGreaterThan(Math.max(w.maxShield, a.maxShield, r.maxShield) * 2);
      expect(v.shieldRegenPerSec).toBeGreaterThan(
        Math.max(w.shieldRegenPerSec, a.shieldRegenPerSec, r.shieldRegenPerSec) * 2,
      );
      expect(v.shieldRegenDelaySec).toBeLessThan(
        Math.min(w.shieldRegenDelaySec, a.shieldRegenDelaySec),
      );
    }
  });

  it('defines 24 unique asymmetric NPC fleet profiles and 4 complete faction pitch cards', () => {
    const npcNames = new Set<string>();
    const npcSilhouettes = new Set<string>();

    for (const factionId of SIM_FACTION_ORDER) {
      const card = getFactionPitchCard(factionId);
      expect(card).toBe(FACTION_PITCH_CARDS[factionId]);
      expect(card.vehicles).toHaveLength(4);
      expect(card.strengths.length).toBeGreaterThanOrEqual(2);
      expect(card.weaknesses.length).toBeGreaterThanOrEqual(2);
      expect(card.architectureBlurb.length).toBeGreaterThan(20);
      expect(card.combatStyleBlurb.length).toBeGreaterThan(20);
      expect(card.primaryHex).toBe(FACTION_IDENTITIES[factionId].primaryHex);

      for (const role of ALL_NPC_COMBAT_ROLES) {
        const npc = getFactionNpcProfile(factionId, role);
        expect(npc).toBe(FACTION_NPC_PROFILES[factionId][role]);
        expect(npc.factionId).toBe(factionId);
        expect(npc.role).toBe(role);
        expect(npc.maxHp).toBeGreaterThan(0);
        expect(npc.speed).toBeGreaterThan(0);
        npcNames.add(npc.unitDisplayName);
        npcSilhouettes.add(npc.silhouetteKey);
      }
    }

    expect(npcNames.size).toBe(24);
    expect(npcSilhouettes.size).toBe(24);

    // Verify asymmetric doctrine across the 4 combat NPC roles
    for (const role of ['enforcer', 'interceptor', 'aegis_bastion', 'null_reaper'] as const) {
      const w = FACTION_NPC_PROFILES.weavers[role];
      const a = FACTION_NPC_PROFILES.architects[role];
      const r = FACTION_NPC_PROFILES.reclaimers[role];
      const v = FACTION_NPC_PROFILES.archivists[role];

      expect(w.speed).toBeGreaterThan(Math.max(a.speed, r.speed, v.speed));
      expect(a.range).toBeGreaterThan(Math.max(w.range, r.range, v.range));
      expect(r.maxHp).toBeGreaterThan(Math.max(w.maxHp, a.maxHp, v.maxHp));
      expect(r.maxShield).toBe(0);
      expect(v.maxShield).toBeGreaterThan(Math.max(w.maxShield, a.maxShield, r.maxShield) * 2);
    }
  });
});

describe('Glow v0.033 — Headless Match Balance Simulator', () => {
  it('is 100% deterministic for identical PRNG seeds', () => {
    const rngA = createSeededRng(424242);
    const rngB = createSeededRng(424242);
    const seqA = Array.from({ length: 16 }, () => rngA());
    const seqB = Array.from({ length: 16 }, () => rngB());
    expect(seqA).toEqual(seqB);

    const run1 = runFullBalanceSuite({
      seed: 9001,
      mirrorMatchesPerPairSlot: 8,
      crossSlotMatchesPerPairCombo: 2,
      fleetMatchesPerPair: 10,
      coalitionMatches: 12,
    });
    const run2 = runFullBalanceSuite({
      seed: 9001,
      mirrorMatchesPerPairSlot: 8,
      crossSlotMatchesPerPairCombo: 2,
      fleetMatchesPerPair: 10,
      coalitionMatches: 12,
    });
    expect(JSON.stringify(run1)).toBe(JSON.stringify(run2));
  });

  it('passes all 1v1, per-slot, pairwise, 4v4 fleet, and 2v2 coalition balance gates', () => {
    const report = runFullBalanceSuite({ seed: 20260330 });

    // 1. Overall win rate within [45%, 55%] (and stretch [47%, 53%])
    for (const factionId of SIM_FACTION_ORDER) {
      const overall = report.overallFactionWinRates[factionId];
      expect(overall, `overall ${factionId}`).toBeGreaterThanOrEqual(0.45);
      expect(overall, `overall ${factionId}`).toBeLessThanOrEqual(0.55);
      expect(overall, `stretch overall ${factionId}`).toBeGreaterThanOrEqual(0.47);
      expect(overall, `stretch overall ${factionId}`).toBeLessThanOrEqual(0.53);
    }

    // 2. Every individual vehicle slot within [42%, 58%] across all 4 factions
    for (const slot of SIM_SLOT_ORDER) {
      for (const factionId of SIM_FACTION_ORDER) {
        const rate = report.oneVsOne.slotWinRates[slot][factionId];
        expect(rate, `slot ${slot} ${factionId}`).toBeGreaterThanOrEqual(0.42);
        expect(rate, `slot ${slot} ${factionId}`).toBeLessThanOrEqual(0.58);
      }
    }

    // 3. No single pairwise matchup more lopsided than [35%, 65%]
    for (const facA of SIM_FACTION_ORDER) {
      for (const facB of SIM_FACTION_ORDER) {
        if (facA === facB) continue;
        const pairRate = report.combinedPairwiseMatrix[facA][facB];
        expect(pairRate, `pairwise ${facA} vs ${facB}`).toBeGreaterThanOrEqual(0.35);
        expect(pairRate, `pairwise ${facA} vs ${facB}`).toBeLessThanOrEqual(0.65);
      }
    }

    // 4. Harmonic Pact vs Iron Concord 2v2 Coalition War within [46%, 54%]
    expect(report.coalitionWar.harmonicPactWinRate).toBeGreaterThanOrEqual(0.46);
    expect(report.coalitionWar.harmonicPactWinRate).toBeLessThanOrEqual(0.54);
    expect(report.coalitionWar.ironConcordWinRate).toBeGreaterThanOrEqual(0.46);
    expect(report.coalitionWar.ironConcordWinRate).toBeLessThanOrEqual(0.54);

    // 5. Formatted summary output contains all report sections
    const formatted = formatBalanceReport(report);
    expect(formatted).toContain('OVERALL FACTION WIN RATES');
    expect(formatted).toContain('PER-SLOT 1v1 MIRROR BALANCE');
    expect(formatted).toContain('COMBINED PAIRWISE WIN-RATE MATRIX');
    expect(formatted).toContain('2v2 COALITION WAR');
  });
});
