import { sectorKey } from '../world/sectorTypes.ts';

/** Forward hook for Milestone 3 NPC Builders recording constructed structures per sector. */
export interface BuiltStructureRecord {
  id: string;
  parcelId: string;
  kind: string;
  position: [number, number, number];
  rotation: [number, number, number];
  scale: [number, number, number];
  createdAt?: number;
}

/** Per-sector persistent mutation record surviving streaming unloads & reloads. */
export interface SectorDeltaEntry {
  readonly destroyedNodes: Set<string>;
  readonly destroyedPlates: Set<string>;
  readonly clearedParcels: Set<string>;
  readonly builtStructures: BuiltStructureRecord[];
}

/**
 * Persistent world mutation log keyed by `sectorKey(sx, sz)`.
 * Ensures destroyed spires, sheared cantilevered plates, cleared build parcels,
 * and future M3 builder structures survive sector streaming unloads/reloads.
 */
export class SectorDeltaLog {
  private readonly sectors = new Map<string, SectorDeltaEntry>();

  private getOrCreate(sx: number, sz: number): SectorDeltaEntry {
    const key = sectorKey(sx, sz);
    let entry = this.sectors.get(key);
    if (!entry) {
      entry = {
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

  isParcelCleared(sx: number, sz: number, parcelId: string): boolean {
    return this.get(sx, sz)?.clearedParcels.has(parcelId) ?? false;
  }

  recordBuiltStructure(sx: number, sz: number, record: BuiltStructureRecord): void {
    this.getOrCreate(sx, sz).builtStructures.push(record);
  }

  getBuiltStructures(sx: number, sz: number): readonly BuiltStructureRecord[] {
    return this.get(sx, sz)?.builtStructures ?? [];
  }

  getSectorEntry(sx: number, sz: number): SectorDeltaEntry | undefined {
    return this.get(sx, sz);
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

  clear(): void {
    this.sectors.clear();
  }
}
