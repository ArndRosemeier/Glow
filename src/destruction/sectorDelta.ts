import type { FactionId, FactionStructureBlueprintId } from '../factions/index.ts';
import { sectorKey } from '../world/sectorTypes.ts';

/** Milestone 3 NPC Builder record of constructed faction architecture per sector. */
export interface BuiltStructureRecord {
  id: string;
  parcelId: string;
  kind: string;
  factionId?: FactionId;
  blueprintId?: FactionStructureBlueprintId;
  position: [number, number, number];
  rotation: [number, number, number];
  scale: [number, number, number];
  createdAt?: number;
}

/** Cross-faction architectural graft archetypes bolted onto live host structures. */
export type GraftKind =
  | 'cantilever_wing'
  | 'buttress_fin_array'
  | 'overlook_deck_ramp'
  | 'faction_spire_crown';

/** Persistent record of a cross-faction architectural graft mounted onto an existing host. */
export interface GraftedAdditionRecord {
  readonly graftId: string;
  readonly hostNodeId: string;
  readonly hostMegastructureId?: string;
  readonly factionId: FactionId;
  readonly graftKind: GraftKind;
  readonly position: [number, number, number];
  readonly yaw: number;
  readonly scale: number;
  readonly timestamp: number;
}

/** Per-sector persistent mutation record surviving streaming unloads & reloads. */
export interface SectorDeltaEntry {
  readonly sx: number;
  readonly sz: number;
  readonly destroyedNodes: Set<string>;
  readonly destroyedPlates: Set<string>;
  readonly clearedParcels: Set<string>;
  readonly builtStructures: BuiltStructureRecord[];
}

/**
 * Persistent world mutation log keyed by `sectorKey(sx, sz)`.
 * Ensures destroyed spires, sheared cantilevered plates, cleared build parcels,
 * M3 builder structures, Grand Plan stage completions, and cross-faction grafts
 * survive sector streaming unloads/reloads.
 */
export class SectorDeltaLog {
  private readonly sectors = new Map<string, SectorDeltaEntry>();
  /** Completed buildStage (1..4) keyed by megastructureId. */
  readonly grandPlanStage = new Map<string, number>();
  /** Adopting builder faction keyed by megastructureId when a cross-faction builder advances a stage. */
  readonly grandPlanAdoptingFaction = new Map<string, FactionId>();
  /** Persisted cross-faction grafted architectural additions keyed by `sectorKey(sx, sz)`. */
  readonly graftedAdditions = new Map<string, GraftedAdditionRecord[]>();

  private getOrCreate(sx: number, sz: number): SectorDeltaEntry {
    const key = sectorKey(sx, sz);
    let entry = this.sectors.get(key);
    if (!entry) {
      entry = {
        sx,
        sz,
        destroyedNodes: new Set<string>(),
        destroyedPlates: new Set<string>(),
        clearedParcels: new Set<string>(),
        builtStructures: [],
      };
      this.sectors.set(key, entry);
    }
    return entry;
  }

  private get(sx: number, sz: number): SectorDeltaEntry | undefined {
    return this.sectors.get(sectorKey(sx, sz));
  }

  markNodeDestroyed(sx: number, sz: number, nodeId: string): boolean {
    const entry = this.getOrCreate(sx, sz);
    if (entry.destroyedNodes.has(nodeId)) return false;
    entry.destroyedNodes.add(nodeId);
    return true;
  }

  isNodeDestroyed(sx: number, sz: number, nodeId: string): boolean {
    return this.get(sx, sz)?.destroyedNodes.has(nodeId) ?? false;
  }

  markPlateDestroyed(sx: number, sz: number, plateId: string): boolean {
    const entry = this.getOrCreate(sx, sz);
    if (entry.destroyedPlates.has(plateId)) return false;
    entry.destroyedPlates.add(plateId);
    return true;
  }

  isPlateDestroyed(sx: number, sz: number, plateId: string): boolean {
    return this.get(sx, sz)?.destroyedPlates.has(plateId) ?? false;
  }

  markParcelCleared(sx: number, sz: number, parcelId: string): boolean {
    const entry = this.getOrCreate(sx, sz);
    if (entry.clearedParcels.has(parcelId)) return false;
    entry.clearedParcels.add(parcelId);
    return true;
  }

  unmarkParcelCleared(sx: number, sz: number, parcelId: string): boolean {
    return this.get(sx, sz)?.clearedParcels.delete(parcelId) ?? false;
  }

  isParcelCleared(sx: number, sz: number, parcelId: string): boolean {
    return this.get(sx, sz)?.clearedParcels.has(parcelId) ?? false;
  }

  recordBuiltStructure(sx: number, sz: number, record: BuiltStructureRecord): void {
    const entry = this.getOrCreate(sx, sz);
    if (!entry.builtStructures.some((item) => item.id === record.id)) {
      entry.builtStructures.push(record);
    }
    if (record.parcelId) {
      entry.clearedParcels.delete(record.parcelId);
    }
  }

  getBuiltStructures(sx: number, sz: number): readonly BuiltStructureRecord[] {
    return this.get(sx, sz)?.builtStructures ?? [];
  }

  getSectorEntry(sx: number, sz: number): SectorDeltaEntry | undefined {
    return this.get(sx, sz);
  }

  /** Lists all sectors that have recorded persistent mutations. */
  listMutatedSectors(): SectorDeltaEntry[] {
    return Array.from(this.sectors.values());
  }

  /** Total live (non-destroyed) builder-constructed structures across all sectors. */
  getTotalBuiltStructureCount(): number {
    let total = 0;
    for (const entry of this.sectors.values()) {
      for (const rec of entry.builtStructures) {
        if (!entry.destroyedNodes.has(rec.id)) {
          total++;
        }
      }
    }
    return total;
  }

  /** Total unique destroyed structures/plates recorded across all mutated sectors. */
  getTotalDestroyedCount(): number {
    let total = 0;
    for (const entry of this.sectors.values()) {
      total += entry.destroyedNodes.size;
      for (const plateId of entry.destroyedPlates) {
        if (!entry.destroyedNodes.has(plateId)) {
          total++;
        }
      }
    }
    return total;
  }

  /** Total cleared parcels recorded across all mutated sectors. */
  getTotalClearedParcelCount(): number {
    let total = 0;
    for (const entry of this.sectors.values()) {
      total += entry.clearedParcels.size;
    }
    return total;
  }

  /** Persists a completed megastructure Grand Plan buildStage (1..4) and optional adopting faction. */
  setGrandPlanStage(megastructureId: string, stage: number, adoptingFaction?: FactionId): void {
    const clamped = Math.max(1, Math.min(4, Math.floor(stage)));
    const prev = this.grandPlanStage.get(megastructureId) ?? 0;
    if (clamped >= prev) {
      this.grandPlanStage.set(megastructureId, clamped);
    }
    if (adoptingFaction) {
      this.grandPlanAdoptingFaction.set(megastructureId, adoptingFaction);
    }
  }

  getGrandPlanStage(megastructureId: string): number | undefined {
    return this.grandPlanStage.get(megastructureId);
  }

  getGrandPlanAdoptingFaction(megastructureId: string): FactionId | undefined {
    return this.grandPlanAdoptingFaction.get(megastructureId);
  }

  /** Persists a cross-faction architectural graft in sector `(sx, sz)` (deduped by `graftId`). */
  recordGraftedAddition(sx: number, sz: number, record: GraftedAdditionRecord): boolean {
    const key = sectorKey(sx, sz);
    this.getOrCreate(sx, sz);
    let list = this.graftedAdditions.get(key);
    if (!list) {
      list = [];
      this.graftedAdditions.set(key, list);
    }
    if (list.some((item) => item.graftId === record.graftId)) {
      return false;
    }
    list.push(record);
    return true;
  }

  getGraftedAdditions(sx: number, sz: number): readonly GraftedAdditionRecord[] {
    return this.graftedAdditions.get(sectorKey(sx, sz)) ?? [];
  }

  /** Total live (non-destroyed) cross-faction architectural grafts across all sectors. */
  getTotalGraftedAdditionCount(): number {
    let total = 0;
    for (const [key, list] of this.graftedAdditions) {
      const entry = this.sectors.get(key);
      for (const rec of list) {
        if (!entry?.destroyedNodes.has(rec.graftId)) {
          total++;
        }
      }
    }
    return total;
  }

  clear(): void {
    this.sectors.clear();
    this.grandPlanStage.clear();
    this.grandPlanAdoptingFaction.clear();
    this.graftedAdditions.clear();
  }
}
