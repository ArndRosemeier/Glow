import {
  isHostileActorRole,
  type MapActorSnapshot,
  type RelayGateRuntimeState,
} from '../actors/actorSystem.ts';
import { FACTION_DEFINITIONS, biomeToOwnerFaction, type FactionId } from '../factions/index.ts';
import type { BorderCheckpointState, NexusSurgeState } from '../net/protocol.ts';
import { FORM_ACCENT_CSS } from '../player/formShared.ts';
import type { PlayerFormId } from '../player/types.ts';
import {
  CENTERPIECE_KIND_LABELS,
  CIRCULATION_LABELS,
  DISTRICT_ZONE_LABELS,
  FORM_REWARD_META,
  GRAFT_KIND_LABELS,
  HIGHWAY_SPACING,
  SECTOR_SIZE,
  TOPOLOGY_LABELS,
  VAULT_STYLE_LABELS,
  centerpieceAccentCss,
  evaluateDistrictZone,
  evaluateHighwayHeight,
  evaluateHighwayLateral,
  formatMegastructureLabel,
  getDominantBiome,
  sectorKey,
  type BiomeId,
  type DistrictZoneKind,
  type RegionalCenterpieceKind,
  type SectorManager,
  type UnlockableFormRewardId,
} from '../world/index.ts';
import {
  TERRAIN_CELL_SIZE,
  evalBaseTerrainHeight,
  isChasmAt,
} from '../world/terrainBase.ts';

/**
 * Forward-compatible POI taxonomy for the Tactical World Map & Minimap:
 * - `relay_gate` & `landmark`: active in v0.002+
 * - `megastructure_interior`: active in v0.003 enterable indoor megastructures
 * - `grand_plan_site`: active in v0.004 staged megastructure expansions & cross-faction grafts
 * - `relic_shrine` & `blueprint_vault`: active in v0.006 form unlock progression sites
 * - `mountain_tunnel` & `regional_centerpiece`: active in v0.008 non-heightfield bore tunnels & colossal regional centerpieces
 */
export type WorldMapPoiKind =
  | 'relay_gate'
  | 'landmark'
  | 'megastructure_interior'
  | 'grand_plan_site'
  | 'relic_shrine'
  | 'blueprint_vault'
  | 'elastic_bumper'
  | 'mountain_tunnel'
  | 'regional_centerpiece'
  | 'active_signal';

export interface ActiveSignalWaypoint {
  readonly id: string;
  readonly kind: 'active_signal';
  readonly signalId: string;
  readonly title: string;
  readonly objectiveText: string;
  readonly factionId: FactionId;
  readonly x: number;
  readonly z: number;
  readonly accentCss: string;
}

export interface MapPingHighlight {
  readonly id: string;
  readonly label: string;
  readonly x: number;
  readonly z: number;
  readonly accentCss: string;
  readonly expiresAtSec: number;
}

export interface WorldMapMarker {
  readonly id: string;
  readonly kind: WorldMapPoiKind;
  readonly label: string;
  readonly factionId?: FactionId;
  readonly topologyLabel?: string;
  readonly vaultLabel?: string;
  readonly circulationLabel?: string;
  readonly grandPlanStatus?: 'staged' | 'grafted';
  readonly stage?: number;
  readonly maxStage?: number;
  readonly graftKindLabel?: string;
  readonly rewardFormId?: UnlockableFormRewardId;
  readonly rewardFormLabel?: string;
  readonly rewardAccentCss?: string;
  readonly claimed?: boolean;
  readonly yaw?: number;
  readonly tunnelLength?: number;
  readonly centerpieceKind?: RegionalCenterpieceKind;
  readonly centerpieceKindLabel?: string;
  readonly centerpiecePeakM?: number;
  readonly x: number;
  readonly z: number;
  readonly live: boolean;
}

/** Iso-elevation contour intervals (meters) rendered on Minimap & Tactical World Map. */
export const CONTOUR_LEVELS: readonly number[] = [-16, 0, 20, 40, 60, 80, 100];

/** 9x9 elevation grid samples (20m step across a 160m sector). */
export const TOPO_GRID_N = 9;

export interface ContourSegment {
  readonly level: number;
  readonly x1: number;
  readonly z1: number;
  readonly x2: number;
  readonly z2: number;
}

export interface SectorTopographyCache {
  /** 9x9 world elevation grid (row-major iz * 9 + ix, 20m step across 160m sector). */
  readonly elevationGrid: readonly number[];
  /** Marching-squares iso-contour line segments computed once per sector at CONTOUR_LEVELS. */
  readonly contourSegments: readonly ContourSegment[];
  readonly minElevation: number;
  readonly peakElevation: number;
}

export interface ExploredSectorSnapshot {
  readonly key: string;
  readonly sx: number;
  readonly sz: number;
  readonly biomeId: BiomeId;
  readonly zoneKind: DistrictZoneKind;
  readonly ownerFaction: FactionId;
  /** Compact world-space [x, z] centers of rare fault rift cells inside this sector. */
  readonly riftCells: readonly (readonly [number, number])[];
  /** Cached 9x9 elevation samples (20m step) across this sector. */
  readonly elevationGrid: readonly number[];
  /** Cached marching-squares contour line segments at 20m elevation intervals. */
  readonly contourSegments: readonly ContourSegment[];
  readonly minElevation: number;
  readonly peakElevation: number;
  readonly markers: readonly WorldMapMarker[];
}

export { DISTRICT_ZONE_LABELS };

export interface BiomeMapPalette {
  readonly fill: string;
  readonly stroke: string;
  readonly accent: string;
  readonly displayName: string;
}

export const BIOME_MAP_PALETTE: Readonly<Record<BiomeId, BiomeMapPalette>> = {
  origamiReach: {
    fill: 'rgba(14, 52, 72, 0.42)',
    stroke: 'rgba(46, 230, 255, 0.28)',
    accent: '#2ee6ff',
    displayName: 'ORIGAMI REACH',
  },
  lattice: {
    fill: 'rgba(38, 22, 74, 0.44)',
    stroke: 'rgba(155, 107, 255, 0.3)',
    accent: '#9b6bff',
    displayName: 'THE LATTICE',
  },
  alabasterArchive: {
    fill: 'rgba(66, 56, 28, 0.38)',
    stroke: 'rgba(245, 208, 97, 0.3)',
    accent: '#f5d061',
    displayName: 'ALABASTER ARCHIVE',
  },
  overclockForge: {
    fill: 'rgba(72, 24, 16, 0.44)',
    stroke: 'rgba(255, 90, 42, 0.3)',
    accent: '#ff5a2a',
    displayName: 'OVERCLOCK FORGE',
  },
};

/** Marching-squares edge pair lookup indexed by 4-bit corner mask (v00|v10|v11|v01). */
const MARCHING_SQUARES_EDGES: ReadonlyArray<readonly number[]> = [
  [],
  [3, 0],
  [0, 1],
  [3, 1],
  [1, 2],
  [3, 2, 0, 1],
  [0, 2],
  [3, 2],
  [2, 3],
  [0, 2],
  [0, 3, 1, 2],
  [1, 2],
  [1, 3],
  [0, 1],
  [0, 3],
  [],
];

/**
 * Computes and caches a 9x9 (20m step) elevation grid and marching-squares iso-contour
 * segments at 20m intervals (`[-16, 0, 20, 40, 60, 80, 100]`) for a single sector.
 */
export function computeSectorTopography(
  sx: number,
  sz: number,
  seed: number,
): SectorTopographyCache {
  const half = SECTOR_SIZE * 0.5;
  const minX = sx * SECTOR_SIZE - half;
  const minZ = sz * SECTOR_SIZE - half;
  const cells = TOPO_GRID_N - 1;
  const step = SECTOR_SIZE / cells; // 20m

  const elevationGrid: number[] = new Array(TOPO_GRID_N * TOPO_GRID_N);
  let minElevation = Infinity;
  let peakElevation = -Infinity;

  for (let iz = 0; iz < TOPO_GRID_N; iz++) {
    const wz = minZ + iz * step;
    for (let ix = 0; ix < TOPO_GRID_N; ix++) {
      const wx = minX + ix * step;
      const h = evalBaseTerrainHeight(wx, wz, seed);
      elevationGrid[iz * TOPO_GRID_N + ix] = h;
      if (h < minElevation) minElevation = h;
      if (h > peakElevation) peakElevation = h;
    }
  }

  const contourSegments: ContourSegment[] = [];
  const interpEdge = (
    edge: number,
    x0: number,
    z0: number,
    v00: number,
    v10: number,
    v11: number,
    v01: number,
    level: number,
  ): readonly [number, number] => {
    const frac = (a: number, b: number): number => {
      const d = b - a;
      if (Math.abs(d) < 1e-5) return 0.5;
      return Math.max(0, Math.min(1, (level - a) / d));
    };
    switch (edge) {
      case 0:
        return [x0 + frac(v00, v10) * step, z0];
      case 1:
        return [x0 + step, z0 + frac(v10, v11) * step];
      case 2:
        return [x0 + frac(v01, v11) * step, z0 + step];
      default:
        return [x0, z0 + frac(v00, v01) * step];
    }
  };

  for (const level of CONTOUR_LEVELS) {
    if (level < minElevation || level > peakElevation) continue;
    for (let iz = 0; iz < cells; iz++) {
      const z0 = minZ + iz * step;
      const row0 = iz * TOPO_GRID_N;
      const row1 = (iz + 1) * TOPO_GRID_N;
      for (let ix = 0; ix < cells; ix++) {
        const v00 = elevationGrid[row0 + ix]!;
        const v10 = elevationGrid[row0 + ix + 1]!;
        const v01 = elevationGrid[row1 + ix]!;
        const v11 = elevationGrid[row1 + ix + 1]!;
        const mask =
          (v00 >= level ? 1 : 0) |
          (v10 >= level ? 2 : 0) |
          (v11 >= level ? 4 : 0) |
          (v01 >= level ? 8 : 0);
        const edges = MARCHING_SQUARES_EDGES[mask]!;
        if (edges.length === 0) continue;

        const x0 = minX + ix * step;
        for (let e = 0; e < edges.length; e += 2) {
          const [x1, z1] = interpEdge(edges[e]!, x0, z0, v00, v10, v11, v01, level);
          const [x2, z2] = interpEdge(edges[e + 1]!, x0, z0, v00, v10, v11, v01, level);
          contourSegments.push({ level, x1, z1, x2, z2 });
        }
      }
    }
  }

  return {
    elevationGrid,
    contourSegments,
    minElevation,
    peakElevation,
  };
}

function scanSectorRiftCells(sx: number, sz: number, seed: number): Array<readonly [number, number]> {
  const half = SECTOR_SIZE * 0.5;
  const minX = sx * SECTOR_SIZE - half;
  const minZ = sz * SECTOR_SIZE - half;
  const steps = Math.max(1, Math.round(SECTOR_SIZE / TERRAIN_CELL_SIZE));
  const out: Array<readonly [number, number]> = [];

  for (let ix = 0; ix < steps; ix++) {
    const cx = minX + (ix + 0.5) * TERRAIN_CELL_SIZE;
    for (let iz = 0; iz < steps; iz++) {
      const cz = minZ + (iz + 0.5) * TERRAIN_CELL_SIZE;
      if (isChasmAt(cx, cz, seed)) {
        out.push([cx, cz]);
      }
    }
  }
  return out;
}

function areMarkersEqual(
  a: readonly WorldMapMarker[],
  b: readonly WorldMapMarker[],
): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const ma = a[i]!;
    const mb = b[i]!;
    if (
      ma.id !== mb.id ||
      ma.kind !== mb.kind ||
      ma.live !== mb.live ||
      ma.claimed !== mb.claimed ||
      ma.stage !== mb.stage ||
      ma.label !== mb.label ||
      ma.factionId !== mb.factionId ||
      ma.grandPlanStatus !== mb.grandPlanStatus ||
      ma.x !== mb.x ||
      ma.z !== mb.z
    ) {
      return false;
    }
  }
  return true;
}

/**
 * In-memory exploration atlas persisting visited sector snapshots (biome, faction,
 * cached 9x9 topographic elevation grids & iso-contours, compact rift cells, Relay Gates,
 * landmarks, and forward POI hooks).
 */
export class WorldMapStore {
  private readonly sectors = new Map<string, ExploredSectorSnapshot>();
  private readonly riftCache = new Map<string, readonly (readonly [number, number])[]>();
  private readonly topoCache = new Map<string, SectorTopographyCache>();
  private readonly checkpointOwners = new Map<string, FactionId>();
  private cachedExploredSectors: readonly ExploredSectorSnapshot[] | null = null;
  private _version = 0;
  private cachedSeed: number | null = null;
  private activeSignalWaypoint: ActiveSignalWaypoint | null = null;
  private pingHighlight: MapPingHighlight | null = null;

  /** Monotonic revision counter bumped only when explored sectors, static POIs, or checkpoint ownership actually mutate. */
  get version(): number {
    return this._version;
  }

  get exploredCount(): number {
    return this.sectors.size;
  }

  /** Returns live captured owning faction for a Border Checkpoint (undefined if default/untracked). */
  getCheckpointOwner(checkpointId: string): FactionId | undefined {
    return this.checkpointOwners.get(checkpointId);
  }

  /**
   * Syncs live Border Checkpoint ownership from `CoalitionWarState` into the map atlas,
   * bumping `version` ONLY when at least one checkpoint actually flipped owner.
   */
  syncCheckpointOwnership(checkpoints: readonly BorderCheckpointState[]): boolean {
    let changed = false;
    for (let i = 0; i < checkpoints.length; i++) {
      const cp = checkpoints[i]!;
      const prev = this.checkpointOwners.get(cp.id);
      if (prev !== cp.ownerFactionId) {
        this.checkpointOwners.set(cp.id, cp.ownerFactionId);
        changed = true;
      }
    }
    if (changed) {
      this._version++;
    }
    return changed;
  }

  setActiveSignalWaypoint(waypoint: ActiveSignalWaypoint | null): void {
    this.activeSignalWaypoint = waypoint;
  }

  getActiveSignalWaypoint(): ActiveSignalWaypoint | null {
    return this.activeSignalWaypoint;
  }

  setPingHighlight(ping: MapPingHighlight | null): void {
    this.pingHighlight = ping;
  }

  getPingHighlight(nowSec?: number): MapPingHighlight | null {
    if (!this.pingHighlight) return null;
    if (nowSec !== undefined && nowSec > this.pingHighlight.expiresAtSec) {
      this.pingHighlight = null;
      return null;
    }
    return this.pingHighlight;
  }

  getSector(sx: number, sz: number): ExploredSectorSnapshot | undefined {
    return this.sectors.get(sectorKey(sx, sz));
  }

  getExploredSectors(): readonly ExploredSectorSnapshot[] {
    if (!this.cachedExploredSectors) {
      this.cachedExploredSectors = Array.from(this.sectors.values());
    }
    return this.cachedExploredSectors;
  }

  /** Syncs all currently active streamed sectors into the explored map store. */
  syncFromSectorManager(
    sectorManager: SectorManager,
    isSiteClaimed?: (siteId: string) => boolean,
  ): void {
    let changed = false;
    if (this.cachedSeed !== null && this.cachedSeed !== sectorManager.seed) {
      this.riftCache.clear();
      this.topoCache.clear();
      changed = true;
    }
    this.cachedSeed = sectorManager.seed;

    const gatesBySector = new Map<string, WorldMapMarker[]>();
    for (const gate of sectorManager.getRelayGatesInActiveSectors()) {
      const key = sectorKey(gate.sx, gate.sz);
      let list = gatesBySector.get(key);
      if (!list) {
        list = [];
        gatesBySector.set(key, list);
      }
      const def = FACTION_DEFINITIONS[gate.factionId];
      list.push({
        id: gate.gateId,
        kind: 'relay_gate',
        label: `${def.shortCode} RELAY GATE`,
        factionId: gate.factionId,
        x: gate.position[0],
        z: gate.position[2],
        live: gate.live,
      });
    }

    for (const sector of sectorManager.getActiveSectors()) {
      const key = sector.key;
      let riftCells = this.riftCache.get(key);
      if (!riftCells) {
        riftCells = scanSectorRiftCells(sector.sx, sector.sz, sectorManager.seed);
        this.riftCache.set(key, riftCells);
      }
      let topo = this.topoCache.get(key);
      if (!topo) {
        topo = computeSectorTopography(sector.sx, sector.sz, sectorManager.seed);
        this.topoCache.set(key, topo);
      }

      const markers: WorldMapMarker[] = [...(gatesBySector.get(key) ?? [])];
      for (const mega of sector.megastructures) {
        markers.push({
          id: mega.id,
          kind: 'megastructure_interior',
          label: formatMegastructureLabel(mega.dna),
          factionId: biomeToOwnerFaction(mega.biomeId),
          topologyLabel: TOPOLOGY_LABELS[mega.dna.topology],
          vaultLabel: VAULT_STYLE_LABELS[mega.dna.vaultStyle],
          circulationLabel: CIRCULATION_LABELS[mega.dna.circulation],
          x: mega.center[0],
          z: mega.center[2],
          live: true,
        });
        if (mega.currentStage < 4) {
          markers.push({
            id: `gp_${mega.id}`,
            kind: 'grand_plan_site',
            label: `GRAND PLAN · STAGE ${mega.currentStage}/4`,
            factionId: mega.hybridFactionId ?? biomeToOwnerFaction(mega.biomeId),
            topologyLabel: TOPOLOGY_LABELS[mega.dna.topology],
            grandPlanStatus: 'staged',
            stage: mega.currentStage,
            maxStage: 4,
            x: mega.center[0],
            z: mega.center[2],
            live: true,
          });
        }
      }
      for (const graft of sectorManager.deltaLog.getGraftedAdditions(sector.sx, sector.sz)) {
        if (sectorManager.deltaLog.isNodeDestroyed(sector.sx, sector.sz, graft.graftId)) continue;
        const gDef = FACTION_DEFINITIONS[graft.factionId];
        markers.push({
          id: `gp_${graft.graftId}`,
          kind: 'grand_plan_site',
          label: `GRAFT EXPANSION · ${gDef.shortCode}`,
          factionId: graft.factionId,
          grandPlanStatus: 'grafted',
          graftKindLabel: GRAFT_KIND_LABELS[graft.graftKind],
          x: graft.position[0],
          z: graft.position[2],
          live: true,
        });
      }
      for (const shrine of sector.relicShrines) {
        const claimed = shrine.claimed || Boolean(isSiteClaimed?.(shrine.spec.shrineId));
        const meta = FORM_REWARD_META[shrine.spec.formId];
        markers.push({
          id: shrine.spec.shrineId,
          kind: 'relic_shrine',
          label: shrine.spec.label,
          rewardFormId: shrine.spec.formId,
          rewardFormLabel: `[${meta.slot}] ${meta.displayName.toUpperCase()}`,
          rewardAccentCss: meta.accentCss,
          claimed,
          x: shrine.spec.position[0],
          z: shrine.spec.position[2],
          live: !claimed,
        });
      }
      for (const vault of sector.blueprintVaults) {
        const part = sector.destructibleParts.get(vault.meta.vaultId);
        const live = Boolean(part && !part.destroyed);
        const claimed = !live || Boolean(isSiteClaimed?.(vault.meta.vaultId));
        const def = FACTION_DEFINITIONS[vault.meta.factionId];
        const meta = FORM_REWARD_META[vault.meta.formId];
        markers.push({
          id: vault.meta.vaultId,
          kind: 'blueprint_vault',
          label: `${def.shortCode} BLUEPRINT VAULT`,
          factionId: vault.meta.factionId,
          rewardFormId: vault.meta.formId,
          rewardFormLabel: `[${meta.slot}] ${meta.displayName.toUpperCase()}`,
          rewardAccentCss: meta.accentCss,
          claimed,
          x: vault.position[0],
          z: vault.position[2],
          live,
        });
      }
      for (const bumper of sector.elasticBumpers) {
        markers.push({
          id: bumper.meta.id,
          kind: 'elastic_bumper',
          label: 'ELASTIC REPULSE BUMPER',
          yaw: bumper.meta.yaw,
          x: bumper.meta.center[0],
          z: bumper.meta.center[2],
          live: true,
        });
      }
      for (const tunnel of sector.tunnels) {
        const portals = [
          { suffix: 'start', p: tunnel.portalStart },
          { suffix: 'end', p: tunnel.portalEnd },
        ] as const;
        for (const entry of portals) {
          markers.push({
            id: `${tunnel.id}_${entry.suffix}`,
            kind: 'mountain_tunnel',
            label: tunnel.label,
            yaw: Math.atan2(entry.p.dirX, entry.p.dirZ),
            tunnelLength: Math.round(tunnel.length),
            x: entry.p.x,
            z: entry.p.z,
            live: true,
          });
        }
      }
      for (const cp of sector.centerpieces) {
        markers.push({
          id: cp.id,
          kind: 'regional_centerpiece',
          label: cp.label,
          centerpieceKind: cp.kind,
          centerpieceKindLabel: CENTERPIECE_KIND_LABELS[cp.kind],
          centerpiecePeakM: Math.round(cp.peakHeight),
          rewardAccentCss: centerpieceAccentCss(cp.kind),
          x: cp.center[0],
          z: cp.center[2],
          live: true,
        });
      }
      for (const item of sector.landmarkMeshes) {
        markers.push({
          id: item.landmark.id,
          kind: 'landmark',
          label: 'SKY LANDMARK',
          x: item.landmark.basePosition[0],
          z: item.landmark.basePosition[2],
          live: true,
        });
      }

      const prev = this.sectors.get(key);
      if (
        prev &&
        prev.biomeId === sector.biomeId &&
        prev.zoneKind === sector.zoneKind &&
        prev.riftCells === riftCells &&
        prev.elevationGrid === topo.elevationGrid &&
        areMarkersEqual(prev.markers, markers)
      ) {
        continue;
      }

      this.sectors.set(key, {
        key,
        sx: sector.sx,
        sz: sector.sz,
        biomeId: sector.biomeId,
        zoneKind: sector.zoneKind,
        ownerFaction: biomeToOwnerFaction(sector.biomeId),
        riftCells,
        elevationGrid: topo.elevationGrid,
        contourSegments: topo.contourSegments,
        minElevation: topo.minElevation,
        peakElevation: topo.peakElevation,
        markers,
      });
      changed = true;
    }

    if (changed) {
      this.cachedExploredSectors = null;
      this._version++;
    }
  }

  /** Registers or updates a custom forward-compatible POI (e.g., megastructure interior / grand plan site). */
  registerPoi(sx: number, sz: number, marker: WorldMapMarker): boolean {
    const key = sectorKey(sx, sz);
    const existing = this.sectors.get(key);
    if (!existing) return false;
    const filtered = existing.markers.filter((m) => m.id !== marker.id);
    filtered.push(marker);
    this.sectors.set(key, { ...existing, markers: filtered });
    this.cachedExploredSectors = null;
    this._version++;
    return true;
  }

  /** Exports deterministic code-unit sorted explored sector keys (`"sx,sz"`). */
  exportExploredKeys(): string[] {
    return Array.from(this.sectors.keys()).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  }

  /**
   * Clears existing explored map data and repopulates explored sector footprints
   * deterministically from persisted `"sx,sz"` keys.
   */
  restoreExploredKeys(keys: readonly string[], worldSeed = 42019): void {
    this.clear();
    this.cachedSeed = worldSeed;
    for (const rawKey of keys) {
      if (typeof rawKey !== 'string') continue;
      const parts = rawKey.split(',');
      if (parts.length !== 2) continue;
      const sx = Number(parts[0]);
      const sz = Number(parts[1]);
      if (!Number.isInteger(sx) || !Number.isInteger(sz)) continue;
      const key = sectorKey(sx, sz);
      if (this.sectors.has(key)) continue;

      const originX = sx * SECTOR_SIZE;
      const originZ = sz * SECTOR_SIZE;
      const biomeId = getDominantBiome(originX, originZ, worldSeed);
      const zoneKind = evaluateDistrictZone(sx, sz, worldSeed).kind;
      const riftCells = scanSectorRiftCells(sx, sz, worldSeed);
      const topo = computeSectorTopography(sx, sz, worldSeed);
      this.riftCache.set(key, riftCells);
      this.topoCache.set(key, topo);
      this.sectors.set(key, {
        key,
        sx,
        sz,
        biomeId,
        zoneKind,
        ownerFaction: biomeToOwnerFaction(biomeId),
        riftCells,
        elevationGrid: topo.elevationGrid,
        contourSegments: topo.contourSegments,
        minElevation: topo.minElevation,
        peakElevation: topo.peakElevation,
        markers: [],
      });
    }
    this.cachedExploredSectors = null;
    this._version++;
  }

  clear(): void {
    this.sectors.clear();
    this.riftCache.clear();
    this.topoCache.clear();
    this.checkpointOwners.clear();
    this.cachedExploredSectors = null;
    this._version++;
    this.cachedSeed = null;
    this.activeSignalWaypoint = null;
    this.pingHighlight = null;
  }
}

export type WorldToScreenFn = (wx: number, wz: number) => readonly [number, number];

const TOPO_BUCKETS = 5;
const TOPO_BUCKET_CELLS: readonly Uint8Array[] = [
  new Uint8Array(64),
  new Uint8Array(64),
  new Uint8Array(64),
  new Uint8Array(64),
  new Uint8Array(64),
];
const TOPO_BUCKET_COUNTS = new Int32Array(TOPO_BUCKETS);
const TOPO_SCR_X = new Float32Array(TOPO_GRID_N * TOPO_GRID_N);
const TOPO_SCR_Y = new Float32Array(TOPO_GRID_N * TOPO_GRID_N);
const TOPO_PALETTE_CACHE = new Map<number, readonly string[]>();

function getTopographyBucketFills(shadeAlpha: number): readonly string[] {
  const key = Math.round(shadeAlpha * 1000);
  const cached = TOPO_PALETTE_CACHE.get(key);
  if (cached) return cached;
  const fills: readonly string[] = [
    `rgba(4, 14, 34, ${(0.32 * shadeAlpha * 1.35).toFixed(3)})`,
    `rgba(4, 14, 34, ${(0.8 * shadeAlpha * 1.35).toFixed(3)})`,
    `rgba(170, 240, 255, ${(0.22 * shadeAlpha * 0.85).toFixed(3)})`,
    `rgba(170, 240, 255, ${(0.54 * shadeAlpha * 0.85).toFixed(3)})`,
    `rgba(170, 240, 255, ${(0.86 * shadeAlpha * 0.85).toFixed(3)})`,
  ];
  if (TOPO_PALETTE_CACHE.size >= 32) {
    TOPO_PALETTE_CACHE.clear();
  }
  TOPO_PALETTE_CACHE.set(key, fills);
  return fills;
}

/**
 * Shared topographic shading + crisp 20m iso-contour hairline renderer for both
 * the Corner Minimap and Tactical World Map. Highlights index contours at 40m and 80m.
 * Quantizes valley/alpine shading into 5 precomputed opacity buckets (<=5 fills & 0 string
 * allocations per sector).
 */
export function drawSectorTopography(
  ctx: CanvasRenderingContext2D,
  sector: ExploredSectorSnapshot,
  worldToScreen: WorldToScreenFn,
  options: { shadeAlpha?: number; contourLineWidth?: number; indexLineWidth?: number } = {},
): void {
  const shadeAlpha = options.shadeAlpha ?? 0.26;
  const contourLineWidth = options.contourLineWidth ?? 0.65;
  const indexLineWidth = options.indexLineWidth ?? 1.15;
  const cells = TOPO_GRID_N - 1;
  const step = SECTOR_SIZE / cells;
  const half = SECTOR_SIZE * 0.5;
  const minX = sector.sx * SECTOR_SIZE - half;
  const minZ = sector.sz * SECTOR_SIZE - half;

  ctx.save();

  // 1. Quantized valley / alpine elevation shading batched into <=5 fills per sector
  const grid = sector.elevationGrid;
  if (
    grid.length === TOPO_GRID_N * TOPO_GRID_N &&
    (sector.minElevation < -4.0 || sector.peakElevation > 28.0)
  ) {
    TOPO_BUCKET_COUNTS.fill(0);
    let totalShaded = 0;
    for (let iz = 0; iz < cells; iz++) {
      const row0 = iz * TOPO_GRID_N;
      const row1 = (iz + 1) * TOPO_GRID_N;
      for (let ix = 0; ix < cells; ix++) {
        const avg =
          (grid[row0 + ix]! +
            grid[row0 + ix + 1]! +
            grid[row1 + ix]! +
            grid[row1 + ix + 1]!) *
          0.25;
        let bucket = -1;
        if (avg < -4.0) {
          bucket = avg < -14.0 ? 1 : 0;
        } else if (avg > 28.0) {
          const t = (avg - 28.0) / 88.0;
          bucket = t >= 0.66 ? 4 : t >= 0.33 ? 3 : 2;
        }
        if (bucket >= 0) {
          const idx = TOPO_BUCKET_COUNTS[bucket]!;
          TOPO_BUCKET_CELLS[bucket]![idx] = (iz << 3) | ix;
          TOPO_BUCKET_COUNTS[bucket] = idx + 1;
          totalShaded++;
        }
      }
    }

    if (totalShaded > 0) {
      for (let iz = 0; iz < TOPO_GRID_N; iz++) {
        const wz = minZ + iz * step;
        const row = iz * TOPO_GRID_N;
        for (let ix = 0; ix < TOPO_GRID_N; ix++) {
          const pt = worldToScreen(minX + ix * step, wz);
          TOPO_SCR_X[row + ix] = pt[0];
          TOPO_SCR_Y[row + ix] = pt[1];
        }
      }

      const fills = getTopographyBucketFills(shadeAlpha);
      for (let b = 0; b < TOPO_BUCKETS; b++) {
        const count = TOPO_BUCKET_COUNTS[b]!;
        if (count === 0) continue;
        const bucketCells = TOPO_BUCKET_CELLS[b]!;
        ctx.beginPath();
        for (let k = 0; k < count; k++) {
          const packed = bucketCells[k]!;
          const iz = packed >> 3;
          const ix = packed & 7;
          const i00 = iz * TOPO_GRID_N + ix;
          const i10 = i00 + 1;
          const i01 = i00 + TOPO_GRID_N;
          const i11 = i01 + 1;
          ctx.moveTo(TOPO_SCR_X[i00]!, TOPO_SCR_Y[i00]!);
          ctx.lineTo(TOPO_SCR_X[i10]!, TOPO_SCR_Y[i10]!);
          ctx.lineTo(TOPO_SCR_X[i11]!, TOPO_SCR_Y[i11]!);
          ctx.lineTo(TOPO_SCR_X[i01]!, TOPO_SCR_Y[i01]!);
          ctx.closePath();
        }
        ctx.fillStyle = fills[b]!;
        ctx.fill();
      }
    }
  }

  // 2. Crisp iso-contour hairlines (standard contours vs. brighter index lines at 40m & 80m)
  if (sector.contourSegments.length > 0) {
    const pal = BIOME_MAP_PALETTE[sector.biomeId];
    ctx.lineCap = 'round';

    // Minor contour pass
    ctx.beginPath();
    let hasMinor = false;
    for (let i = 0; i < sector.contourSegments.length; i++) {
      const seg = sector.contourSegments[i]!;
      if (seg.level === 40 || seg.level === 80) continue;
      const p1 = worldToScreen(seg.x1, seg.z1);
      const sx1 = p1[0];
      const sy1 = p1[1];
      const p2 = worldToScreen(seg.x2, seg.z2);
      ctx.moveTo(sx1, sy1);
      ctx.lineTo(p2[0], p2[1]);
      hasMinor = true;
    }
    if (hasMinor) {
      ctx.strokeStyle = 'rgba(182, 234, 255, 0.24)';
      ctx.lineWidth = contourLineWidth;
      ctx.stroke();
    }

    // Index contour pass (40m & 80m peaks)
    ctx.beginPath();
    let hasIndex = false;
    for (let i = 0; i < sector.contourSegments.length; i++) {
      const seg = sector.contourSegments[i]!;
      if (seg.level !== 40 && seg.level !== 80) continue;
      const p1 = worldToScreen(seg.x1, seg.z1);
      const sx1 = p1[0];
      const sy1 = p1[1];
      const p2 = worldToScreen(seg.x2, seg.z2);
      ctx.moveTo(sx1, sy1);
      ctx.lineTo(p2[0], p2[1]);
      hasIndex = true;
    }
    if (hasIndex) {
      ctx.strokeStyle = pal.accent;
      ctx.globalAlpha = 0.62;
      ctx.lineWidth = indexLineWidth;
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
  }

  ctx.restore();
}

const HIGHWAY_CACHE_STEP_M = 24;
const HIGHWAY_CHUNK_STEPS = 40; // 960m span per cached corridor chunk
const HIGHWAY_CHUNK_SPAN_M = HIGHWAY_CACHE_STEP_M * HIGHWAY_CHUNK_STEPS;
const MAX_HIGHWAY_CACHE_ENTRIES = 1024;

interface CachedHighwayChunk {
  /** Interleaved world [wx0, wz0, wx1, wz1, ...] for (HIGHWAY_CHUNK_STEPS + 1) samples. */
  readonly points: Float32Array;
  /** Per-segment viaduct flag (length HIGHWAY_CHUNK_STEPS): 1 when deck clearance > 6m. */
  readonly viaductFlags: Uint8Array;
  readonly hasViaduct: boolean;
}

const highwayChunkCache = new Map<string, CachedHighwayChunk>();
let highwayCacheHits = 0;
let highwayCacheMisses = 0;
const viaductScratch: number[] = [];

const HUB_OCTAGON_COS = new Float64Array(8);
const HUB_OCTAGON_SIN = new Float64Array(8);
for (let i = 0; i < 8; i++) {
  const ang = (i / 8) * Math.PI * 2 + Math.PI / 8;
  HUB_OCTAGON_COS[i] = Math.cos(ang);
  HUB_OCTAGON_SIN[i] = Math.sin(ang);
}

/** Clears the cached analytical highway spline & viaduct chunks (used by tests & benchmarks). */
export function clearAnalyticalHighwayCache(): void {
  highwayChunkCache.clear();
  highwayCacheHits = 0;
  highwayCacheMisses = 0;
}

/** Returns telemetry for the lazy analytical highway spline cache. */
export function getAnalyticalHighwayCacheStats(): {
  readonly entries: number;
  readonly hits: number;
  readonly misses: number;
} {
  return {
    entries: highwayChunkCache.size,
    hits: highwayCacheHits,
    misses: highwayCacheMisses,
  };
}

function getOrBuildHighwayChunk(
  seed: number,
  isNS: boolean,
  gridIndex: number,
  chunkIndex: number,
): CachedHighwayChunk {
  const key = `${seed}:${isNS ? 1 : 0}:${gridIndex}:${chunkIndex}`;
  const cached = highwayChunkCache.get(key);
  if (cached) {
    highwayCacheHits++;
    return cached;
  }
  highwayCacheMisses++;

  const chunkStart = chunkIndex * HIGHWAY_CHUNK_SPAN_M;
  const pointCount = HIGHWAY_CHUNK_STEPS + 1;
  const points = new Float32Array(pointCount * 2);
  const viaductFlags = new Uint8Array(HIGHWAY_CHUNK_STEPS);
  let hasViaduct = false;
  let prevWx = 0;
  let prevWz = 0;
  let prevH = 0;

  for (let i = 0; i < pointCount; i++) {
    const along = chunkStart + i * HIGHWAY_CACHE_STEP_M;
    const lat = evaluateHighwayLateral(along, gridIndex, isNS, seed).offset;
    const h = evaluateHighwayHeight(along, gridIndex, isNS, seed);
    const wx = isNS ? lat : along;
    const wz = isNS ? along : lat;
    points[i * 2] = wx;
    points[i * 2 + 1] = wz;
    if (i > 0) {
      const midX = (prevWx + wx) * 0.5;
      const midZ = (prevWz + wz) * 0.5;
      const midH = (prevH + h) * 0.5;
      if (midH - evalBaseTerrainHeight(midX, midZ, seed) > 6.0) {
        viaductFlags[i - 1] = 1;
        hasViaduct = true;
      }
    }
    prevWx = wx;
    prevWz = wz;
    prevH = h;
  }

  if (highwayChunkCache.size >= MAX_HIGHWAY_CACHE_ENTRIES) {
    const oldestKey = highwayChunkCache.keys().next().value;
    if (oldestKey !== undefined) {
      highwayChunkCache.delete(oldestKey);
    }
  }
  const entry: CachedHighwayChunk = { points, viaductFlags, hasViaduct };
  highwayChunkCache.set(key, entry);
  return entry;
}

function traceCachedCorridor(
  ctx: CanvasRenderingContext2D,
  worldToScreen: WorldToScreenFn,
  seed: number,
  isNS: boolean,
  gridIndex: number,
  rangeMin: number,
  rangeMax: number,
): void {
  if (rangeMax < rangeMin) return;
  const cMin = Math.floor(rangeMin / HIGHWAY_CHUNK_SPAN_M);
  const cMax = Math.floor(rangeMax / HIGHWAY_CHUNK_SPAN_M);
  let started = false;
  let prevSx = 0;
  let prevSy = 0;

  for (let c = cMin; c <= cMax; c++) {
    const chunk = getOrBuildHighwayChunk(seed, isNS, gridIndex, c);
    const chunkStart = c * HIGHWAY_CHUNK_SPAN_M;
    const startI = Math.max(0, Math.floor((rangeMin - chunkStart) / HIGHWAY_CACHE_STEP_M));
    const endI = Math.min(
      HIGHWAY_CHUNK_STEPS,
      Math.ceil((rangeMax - chunkStart) / HIGHWAY_CACHE_STEP_M),
    );
    if (startI > endI) continue;

    const pts = chunk.points;
    const flags = chunk.viaductFlags;
    const hasViaduct = chunk.hasViaduct;

    for (let i = startI; i <= endI; i++) {
      // Skip shared boundary point between chunk c-1 (i=HIGHWAY_CHUNK_STEPS) and chunk c (i=0)
      if (started && c > cMin && i === 0) continue;
      const scr = worldToScreen(pts[i * 2]!, pts[i * 2 + 1]!);
      const sx = scr[0];
      const sy = scr[1];
      if (!started) {
        ctx.moveTo(sx, sy);
        started = true;
      } else {
        ctx.lineTo(sx, sy);
        if (hasViaduct && i > 0 && flags[i - 1] === 1) {
          viaductScratch.push(prevSx, prevSy, sx, sy);
        }
      }
      prevSx = sx;
      prevSy = sy;
    }
  }
}

/**
 * Draws the analytical arterial spline highway network, glowing sky-viaduct bridge spans
 * (where `hw.height - terrain > 6m`), and octagonal interchange hubs across `[minX..maxX] x [minZ..maxZ]`.
 * Lazily caches corridor polylines and viaduct flags per `(seed, isNS, gridIndex, chunkIndex)` at
 * canonical 24m resolution so steady-state draws perform zero terrain noise evaluations.
 */
export function drawAnalyticalHighways(
  ctx: CanvasRenderingContext2D,
  worldToScreen: WorldToScreenFn,
  minX: number,
  maxX: number,
  minZ: number,
  maxZ: number,
  seed: number,
  options: { lineWidth?: number; hubRadiusPx?: number; stepMeters?: number } = {},
): void {
  const lineWidth = options.lineWidth ?? 1.6;
  const hubRadiusPx = options.hubRadiusPx ?? 5.5;
  void options.stepMeters;

  const kxMin = Math.floor(minX / HIGHWAY_SPACING) - 1;
  const kxMax = Math.ceil(maxX / HIGHWAY_SPACING) + 1;
  const kzMin = Math.floor(minZ / HIGHWAY_SPACING) - 1;
  const kzMax = Math.ceil(maxZ / HIGHWAY_SPACING) + 1;

  viaductScratch.length = 0;

  ctx.save();
  ctx.strokeStyle = 'rgba(44, 246, 255, 0.44)';
  ctx.lineWidth = lineWidth;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Batched N-S and E-W arterial splines in a single stroke pass
  ctx.beginPath();
  for (let kx = kxMin; kx <= kxMax; kx++) {
    traceCachedCorridor(ctx, worldToScreen, seed, true, kx, minZ, maxZ);
  }
  for (let kz = kzMin; kz <= kzMax; kz++) {
    traceCachedCorridor(ctx, worldToScreen, seed, false, kz, minX, maxX);
  }
  ctx.stroke();

  // Highlight elevated valley-spanning sky-viaduct bridge spans (>6m clearance)
  if (viaductScratch.length > 0) {
    ctx.beginPath();
    for (let i = 0; i < viaductScratch.length; i += 4) {
      ctx.moveTo(viaductScratch[i]!, viaductScratch[i + 1]!);
      ctx.lineTo(viaductScratch[i + 2]!, viaductScratch[i + 3]!);
    }
    ctx.strokeStyle = 'rgba(220, 253, 255, 0.92)';
    ctx.lineWidth = Math.max(lineWidth * 1.45, 2.2);
    ctx.stroke();
  }

  // Octagonal interchange hub diamonds at grid intersections
  ctx.fillStyle = 'rgba(10, 26, 44, 0.92)';
  ctx.strokeStyle = 'rgba(146, 250, 255, 0.85)';
  ctx.lineWidth = Math.max(1, lineWidth * 0.8);
  for (let kx = kxMin; kx <= kxMax; kx++) {
    const hx = kx * HIGHWAY_SPACING;
    if (hx < minX - 24 || hx > maxX + 24) continue;
    for (let kz = kzMin; kz <= kzMax; kz++) {
      const hz = kz * HIGHWAY_SPACING;
      if (hz < minZ - 24 || hz > maxZ + 24) continue;
      const scr = worldToScreen(hx, hz);
      const sx = scr[0];
      const sy = scr[1];
      ctx.beginPath();
      for (let i = 0; i < 8; i++) {
        const px = sx + HUB_OCTAGON_COS[i]! * hubRadiusPx;
        const py = sy + HUB_OCTAGON_SIN[i]! * hubRadiusPx;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
  }
  ctx.restore();
}

/** Shared vector renderer for Relay Gate markers (active, dispatching pulse, suppressed, silenced). */
export function drawRelayGateSymbol(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  factionId: FactionId,
  live: boolean,
  dispatching: boolean,
  elapsedSec: number,
  scale = 1,
  locked = false,
): void {
  const def = FACTION_DEFINITIONS[factionId];
  const r = 5.4 * scale;
  ctx.save();
  ctx.translate(sx, sy);

  if (live) {
    if (dispatching) {
      // Dramatic expanding crimson-white pulse ring signaling active Relay Gate dispatch!
      const wave = (elapsedSec * 1.45) % 1;
      ctx.beginPath();
      ctx.arc(0, 0, r * (1.25 + wave * 2.2), 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(255, 58, 92, ${(1 - wave) * 0.92})`;
      ctx.lineWidth = 1.8 * scale;
      ctx.stroke();
    }

    // Hexagonal Relay Gate beacon
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 - Math.PI / 6;
      const px = Math.cos(a) * r;
      const py = Math.sin(a) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fillStyle = dispatching ? 'rgba(255, 58, 92, 0.34)' : 'rgba(6, 14, 28, 0.9)';
    ctx.fill();
    ctx.strokeStyle = dispatching ? '#ff3a5c' : def.cssColor;
    ctx.lineWidth = 1.6 * scale;
    ctx.stroke();

    // Inner bright core pip
    ctx.beginPath();
    ctx.arc(0, 0, 2.0 * scale, 0, Math.PI * 2);
    ctx.fillStyle = dispatching ? '#ffffff' : def.cssColor;
    ctx.fill();
  } else {
    // Silenced / destroyed Relay Gate: dim hollow diamond with X cross
    ctx.beginPath();
    ctx.moveTo(0, -r * 0.85);
    ctx.lineTo(r * 0.85, 0);
    ctx.lineTo(0, r * 0.85);
    ctx.lineTo(-r * 0.85, 0);
    ctx.closePath();
    ctx.strokeStyle = 'rgba(148, 176, 198, 0.45)';
    ctx.lineWidth = 1.1 * scale;
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(-r * 0.45, -r * 0.45);
    ctx.lineTo(r * 0.45, r * 0.45);
    ctx.moveTo(r * 0.45, -r * 0.45);
    ctx.lineTo(-r * 0.45, r * 0.45);
    ctx.stroke();
  }

  if (locked) {
    drawTargetLockRing(ctx, 0, 0, r * 1.85, scale);
  }
  ctx.restore();
}

/**
 * Shared vector renderer for enterable `megastructure_interior` halls:
 * glowing hollow chamfered octagon with crisp inner vault ring.
 */
export function drawMegastructureSymbol(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  accentColor: string,
  scale = 1,
): void {
  const outerR = 6.2 * scale;
  const innerR = 3.2 * scale;
  ctx.save();
  ctx.translate(sx, sy);

  // Outer hollow chamfered octagon
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    const px = Math.cos(a) * outerR;
    const py = Math.sin(a) * outerR;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fillStyle = 'rgba(4, 12, 24, 0.72)';
  ctx.fill();
  ctx.strokeStyle = accentColor;
  ctx.lineWidth = 1.65 * scale;
  ctx.stroke();

  // Inner luminous sanctuary diamond ring
  ctx.beginPath();
  ctx.moveTo(0, -innerR);
  ctx.lineTo(innerR, 0);
  ctx.lineTo(0, innerR);
  ctx.lineTo(-innerR, 0);
  ctx.closePath();
  ctx.strokeStyle = '#e8fdff';
  ctx.lineWidth = 1.0 * scale;
  ctx.stroke();

  ctx.restore();
}

/**
 * Shared vector renderer for active `grand_plan_site` POIs (staged megastructure builds &
 * cross-faction architectural grafts): crisp pulsing chamfered 4-point blueprint star + ring.
 */
export function drawGrandPlanSymbol(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  accentColor: string,
  elapsedSec: number,
  scale = 1,
  isStaged = true,
): void {
  const pulse = 0.5 + 0.5 * Math.sin(elapsedSec * 3.6);
  const ringR = (isStaged ? 8.2 : 6.8) * scale + pulse * 1.9 * scale;
  const outerStar = (isStaged ? 5.8 : 4.8) * scale;
  const innerStar = outerStar * 0.42;

  ctx.save();
  ctx.translate(sx, sy);

  // Expanding dashed blueprint pulse ring
  ctx.beginPath();
  ctx.arc(0, 0, ringR, 0, Math.PI * 2);
  ctx.strokeStyle = accentColor;
  ctx.globalAlpha = 0.35 + (1 - pulse) * 0.55;
  ctx.lineWidth = 1.25 * scale;
  ctx.setLineDash([3.2 * scale, 2.2 * scale]);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.globalAlpha = 1;

  // Crisp 4-point blueprint star core
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const rad = i % 2 === 0 ? outerStar : innerStar;
    const ang = (i / 8) * Math.PI * 2 - Math.PI * 0.5;
    const px = Math.cos(ang) * rad;
    const py = Math.sin(ang) * rad;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fillStyle = 'rgba(4, 12, 24, 0.9)';
  ctx.fill();
  ctx.strokeStyle = accentColor;
  ctx.lineWidth = 1.55 * scale;
  ctx.stroke();

  // Luminous center pip
  ctx.beginPath();
  ctx.arc(0, 0, 1.5 * scale, 0, Math.PI * 2);
  ctx.fillStyle = '#ffffff';
  ctx.fill();

  ctx.restore();
}

/**
 * Shared vector renderer for `relic_shrine` POIs: pulsing crystalline diamond star
 * in the reward form's signature glow color (dimmed hollow diamond once absorbed).
 */
export function drawRelicShrineSymbol(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  accentColor: string,
  elapsedSec: number,
  live: boolean,
  scale = 1,
): void {
  const r = 6.2 * scale;
  ctx.save();
  ctx.translate(sx, sy);

  if (live) {
    const pulse = 0.5 + 0.5 * Math.sin(elapsedSec * 4.2);
    ctx.beginPath();
    ctx.arc(0, 0, r * (1.28 + pulse * 0.42), 0, Math.PI * 2);
    ctx.strokeStyle = accentColor;
    ctx.globalAlpha = 0.28 + (1 - pulse) * 0.52;
    ctx.lineWidth = 1.2 * scale;
    ctx.stroke();
    ctx.globalAlpha = 1;

    // Radiant 4-point crystal diamond star
    ctx.beginPath();
    ctx.moveTo(0, -r * 1.15);
    ctx.lineTo(r * 0.44, -r * 0.44);
    ctx.lineTo(r * 1.15, 0);
    ctx.lineTo(r * 0.44, r * 0.44);
    ctx.lineTo(0, r * 1.15);
    ctx.lineTo(-r * 0.44, r * 0.44);
    ctx.lineTo(-r * 1.15, 0);
    ctx.lineTo(-r * 0.44, -r * 0.44);
    ctx.closePath();
    ctx.fillStyle = 'rgba(8, 14, 28, 0.92)';
    ctx.fill();
    ctx.strokeStyle = accentColor;
    ctx.lineWidth = 1.65 * scale;
    ctx.stroke();

    // Brilliant crystal core
    ctx.beginPath();
    ctx.moveTo(0, -r * 0.46);
    ctx.lineTo(r * 0.46, 0);
    ctx.lineTo(0, r * 0.46);
    ctx.lineTo(-r * 0.46, 0);
    ctx.closePath();
    ctx.fillStyle = '#ffffff';
    ctx.fill();
  } else {
    ctx.beginPath();
    ctx.moveTo(0, -r * 0.8);
    ctx.lineTo(r * 0.8, 0);
    ctx.lineTo(0, r * 0.8);
    ctx.lineTo(-r * 0.8, 0);
    ctx.closePath();
    ctx.strokeStyle = 'rgba(154, 184, 206, 0.42)';
    ctx.lineWidth = 1.1 * scale;
    ctx.stroke();
  }

  ctx.restore();
}

/**
 * Shared vector renderer for `blueprint_vault` POIs: beveled armored cube cage
 * in owning faction color enclosing a bright reward-colored blueprint core.
 */
export function drawBlueprintVaultSymbol(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  factionColor: string,
  rewardColor: string,
  live: boolean,
  scale = 1,
  locked = false,
): void {
  const s = 5.4 * scale;
  const cut = 2.0 * scale;
  ctx.save();
  ctx.translate(sx, sy);

  // Beveled armored cube cage perimeter
  ctx.beginPath();
  ctx.moveTo(-s + cut, -s);
  ctx.lineTo(s - cut, -s);
  ctx.lineTo(s, -s + cut);
  ctx.lineTo(s, s - cut);
  ctx.lineTo(s - cut, s);
  ctx.lineTo(-s + cut, s);
  ctx.lineTo(-s, s - cut);
  ctx.lineTo(-s, -s + cut);
  ctx.closePath();

  if (live) {
    ctx.fillStyle = 'rgba(6, 12, 24, 0.92)';
    ctx.fill();
    ctx.strokeStyle = factionColor;
    ctx.lineWidth = 1.65 * scale;
    ctx.stroke();

    // Inner glowing blueprint crystal core
    const c = 2.5 * scale;
    ctx.beginPath();
    ctx.moveTo(0, -c);
    ctx.lineTo(c, 0);
    ctx.lineTo(0, c);
    ctx.lineTo(-c, 0);
    ctx.closePath();
    ctx.fillStyle = rewardColor;
    ctx.fill();
  } else {
    ctx.strokeStyle = 'rgba(154, 184, 206, 0.42)';
    ctx.lineWidth = 1.05 * scale;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-s * 0.48, -s * 0.48);
    ctx.lineTo(s * 0.48, s * 0.48);
    ctx.moveTo(s * 0.48, -s * 0.48);
    ctx.lineTo(-s * 0.48, s * 0.48);
    ctx.stroke();
  }

  if (locked) {
    drawTargetLockRing(ctx, 0, 0, s * 1.8, scale);
  }
  ctx.restore();
}

/**
 * Shared vector renderer for `elastic_bumper` POIs: vivid emerald angled chevron-bar
 * (`#24ff9e`) oriented along the kinetic repulse wall's facing yaw.
 */
export function drawElasticBumperSymbol(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  rotationRad: number,
  scale = 1,
): void {
  const hw = 6.2 * scale;
  const hh = 2.4 * scale;
  ctx.save();
  ctx.translate(sx, sy);
  ctx.rotate(rotationRad);

  ctx.beginPath();
  ctx.moveTo(-hw, hh * 0.5);
  ctx.lineTo(0, -hh * 1.45);
  ctx.lineTo(hw, hh * 0.5);
  ctx.lineTo(hw * 0.72, hh * 1.35);
  ctx.lineTo(0, -hh * 0.35);
  ctx.lineTo(-hw * 0.72, hh * 1.35);
  ctx.closePath();
  ctx.fillStyle = 'rgba(5, 40, 28, 0.94)';
  ctx.fill();
  ctx.strokeStyle = '#24ff9e';
  ctx.lineWidth = 1.65 * scale;
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(-hw * 0.55, hh * 0.3);
  ctx.lineTo(0, -hh * 0.85);
  ctx.lineTo(hw * 0.55, hh * 0.3);
  ctx.strokeStyle = '#c8ffe6';
  ctx.lineWidth = 1.0 * scale;
  ctx.stroke();
  ctx.restore();
}

/**
 * Shared vector renderer for `mountain_tunnel` portal POIs: crisp glowing cyan/white
 * double-bracket `][` tunnel portal mouth icon oriented along the bore axis.
 */
export function drawMountainTunnelSymbol(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  rotationRad: number,
  scale = 1,
): void {
  const hw = 5.2 * scale;
  const hh = 4.2 * scale;
  const lip = 2.1 * scale;
  ctx.save();
  ctx.translate(sx, sy);
  ctx.rotate(rotationRad);

  // Dark recessed tunnel portal core
  ctx.fillStyle = 'rgba(4, 14, 28, 0.92)';
  ctx.fillRect(-hw * 0.72, -hh * 0.78, hw * 1.44, hh * 1.56);

  // Crisp glowing double-bracket portal flanges `][`
  ctx.beginPath();
  // Left flared bracket `]`
  ctx.moveTo(-hw - lip, -hh);
  ctx.lineTo(-hw * 0.65, -hh * 0.52);
  ctx.lineTo(-hw * 0.65, hh * 0.52);
  ctx.lineTo(-hw - lip, hh);
  // Right flared bracket `[`
  ctx.moveTo(hw + lip, -hh);
  ctx.lineTo(hw * 0.65, -hh * 0.52);
  ctx.lineTo(hw * 0.65, hh * 0.52);
  ctx.lineTo(hw + lip, hh);
  ctx.strokeStyle = '#6cf8ff';
  ctx.lineWidth = 1.7 * scale;
  ctx.stroke();

  // Inner bright cyan portal threshold bar
  ctx.beginPath();
  ctx.moveTo(-hw * 0.48, 0);
  ctx.lineTo(hw * 0.48, 0);
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 1.15 * scale;
  ctx.stroke();
  ctx.restore();
}

/**
 * Shared vector renderer for `regional_centerpiece` POIs: unmistakable radiant double-halo
 * ring & 4-point crown monument emblem with subtle atmospheric pulse.
 */
export function drawCenterpieceSymbol(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  accentColor: string,
  elapsedSec: number,
  scale = 1,
): void {
  const r = 7.4 * scale;
  const pulse = 0.5 + 0.5 * Math.sin(elapsedSec * 2.6);
  ctx.save();
  ctx.translate(sx, sy);

  // Subtle outer pulsing halo ring
  ctx.beginPath();
  ctx.arc(0, 0, r * (1.22 + pulse * 0.28), 0, Math.PI * 2);
  ctx.strokeStyle = accentColor;
  ctx.globalAlpha = 0.28 + (1 - pulse) * 0.42;
  ctx.lineWidth = 1.15 * scale;
  ctx.stroke();
  ctx.globalAlpha = 1;

  // Dark obsidian core disk + crisp broken-halo outer ring
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.92, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(5, 10, 22, 0.92)';
  ctx.fill();
  ctx.strokeStyle = accentColor;
  ctx.lineWidth = 1.85 * scale;
  ctx.stroke();

  // Inner concentric bright crown star
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const rad = i % 2 === 0 ? r * 0.68 : r * 0.28;
    const a = (i * Math.PI) / 4 - Math.PI * 0.5;
    const px = Math.cos(a) * rad;
    const py = Math.sin(a) * rad;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.strokeStyle = accentColor;
  ctx.lineWidth = 0.85 * scale;
  ctx.stroke();

  ctx.restore();
}

/** Shared vector renderer for live autonomous actors (Builders, Harvesters, Enforcers). */
export function drawActorSymbol(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  actor: MapActorSnapshot,
  scale = 1,
  locked = false,
): void {
  const def = FACTION_DEFINITIONS[actor.factionId];
  ctx.save();
  ctx.translate(sx, sy);

  if (isHostileActorRole(actor.role)) {
    // Sharp hostile combat triangle (distinct color/scale per archetype)
    const isHeavy = actor.role === 'aegis_bastion' || actor.role === 'null_reaper';
    const r = (isHeavy ? 5.2 : 4.6) * scale;
    ctx.beginPath();
    ctx.moveTo(0, -r);
    ctx.lineTo(r * 0.86, r * 0.75);
    ctx.lineTo(-r * 0.86, r * 0.75);
    ctx.closePath();
    const fillHex =
      actor.role === 'null_reaper'
        ? '#ff1f96'
        : actor.role === 'aegis_bastion'
          ? '#ff861a'
          : actor.role === 'interceptor'
            ? '#ffbe2e'
            : '#ff3a5c';
    ctx.fillStyle = actor.returning ? 'rgba(255, 90, 120, 0.55)' : fillHex;
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = (isHeavy ? 1.1 : 0.9) * scale;
    ctx.stroke();
  } else if (actor.role === 'harvester') {
    // Amber cutting square
    const s = 3.2 * scale;
    ctx.fillStyle = '#ff942e';
    ctx.fillRect(-s, -s, s * 2, s * 2);
    ctx.strokeStyle = '#ffe9c2';
    ctx.lineWidth = 0.8 * scale;
    ctx.strokeRect(-s, -s, s * 2, s * 2);
  } else if (actor.role === 'peacekeeper') {
    // Neutral Peacekeeper Warden: crisp white-silver sentinel diamond
    const r = 4.5 * scale;
    ctx.beginPath();
    ctx.moveTo(0, -r);
    ctx.lineTo(r, 0);
    ctx.lineTo(0, r);
    ctx.lineTo(-r, 0);
    ctx.closePath();
    ctx.fillStyle = actor.hostile ? '#ff4270' : '#dceeff';
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.25 * scale;
    ctx.stroke();
  } else {
    // Builder: sleek faction-colored diamond
    const r = 3.8 * scale;
    ctx.beginPath();
    ctx.moveTo(0, -r);
    ctx.lineTo(r, 0);
    ctx.lineTo(0, r);
    ctx.lineTo(-r, 0);
    ctx.closePath();
    ctx.fillStyle = 'rgba(6, 16, 30, 0.88)';
    ctx.fill();
    ctx.strokeStyle = def.cssColor;
    ctx.lineWidth = 1.3 * scale;
    ctx.stroke();
  }

  if (locked) {
    drawTargetLockRing(ctx, 0, 0, 7.2 * scale, scale);
  }
  ctx.restore();
}

/** Shared golden-cyan target-lock highlight reticle ring for minimap & world map. */
export function drawTargetLockRing(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  scale = 1,
): void {
  ctx.save();
  ctx.strokeStyle = '#ffbe2e';
  ctx.lineWidth = 1.35 * scale;
  ctx.setLineDash([3 * scale, 2.5 * scale]);
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

/**
 * Shared vector renderer for an active Faction Signal objective (`kind: 'active_signal'`):
 * pulsing golden-cyan diamond target beacon with expanding sonar halo & crosshair ticks.
 */
export function drawActiveSignalSymbol(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  accentColor: string,
  elapsedSec: number,
  scale = 1,
): void {
  const r = 7.4 * scale;
  const wave = (elapsedSec * 1.15) % 1;
  ctx.save();
  ctx.translate(sx, sy);

  // Expanding golden-cyan sonar pulse ring
  ctx.beginPath();
  ctx.arc(0, 0, r * (1.1 + wave * 1.65), 0, Math.PI * 2);
  ctx.strokeStyle = '#ffbe2e';
  ctx.globalAlpha = (1 - wave) * 0.85;
  ctx.lineWidth = 1.6 * scale;
  ctx.stroke();
  ctx.globalAlpha = 1;

  // Outer golden-cyan beacon diamond
  ctx.beginPath();
  ctx.moveTo(0, -r);
  ctx.lineTo(r, 0);
  ctx.lineTo(0, r);
  ctx.lineTo(-r, 0);
  ctx.closePath();
  ctx.fillStyle = 'rgba(8, 16, 28, 0.92)';
  ctx.fill();
  ctx.strokeStyle = '#ffbe2e';
  ctx.lineWidth = 1.9 * scale;
  ctx.stroke();

  // Inner faction-tinted diamond core
  const inner = r * 0.48;
  ctx.beginPath();
  ctx.moveTo(0, -inner);
  ctx.lineTo(inner, 0);
  ctx.lineTo(0, inner);
  ctx.lineTo(-inner, 0);
  ctx.closePath();
  ctx.fillStyle = accentColor || '#2cf6ff';
  ctx.fill();

  // Crisp cardinal crosshair ticks
  const t0 = r * 1.15;
  const t1 = r * 1.55;
  ctx.beginPath();
  ctx.moveTo(0, -t0);
  ctx.lineTo(0, -t1);
  ctx.moveTo(0, t0);
  ctx.lineTo(0, t1);
  ctx.moveTo(-t0, 0);
  ctx.lineTo(-t1, 0);
  ctx.moveTo(t0, 0);
  ctx.lineTo(t1, 0);
  ctx.strokeStyle = '#2cf6ff';
  ctx.lineWidth = 1.3 * scale;
  ctx.stroke();

  ctx.restore();
}

/** Shared expanding cyan sonar highlight ring for Handshake-pinged POIs on Minimap & World Map. */
export function drawPingHighlightRing(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  accentColor: string,
  elapsedSec: number,
  scale = 1,
): void {
  const wave = (elapsedSec * 1.3) % 1;
  ctx.save();
  ctx.translate(sx, sy);
  ctx.beginPath();
  ctx.arc(0, 0, (6 + wave * 16) * scale, 0, Math.PI * 2);
  ctx.strokeStyle = accentColor || '#2cf6ff';
  ctx.globalAlpha = (1 - wave) * 0.9;
  ctx.lineWidth = 1.8 * scale;
  ctx.stroke();
  ctx.restore();
}

const playerFovGradientCache = new WeakMap<CanvasRenderingContext2D, Map<number, CanvasGradient>>();

function getCachedPlayerFovGradient(
  ctx: CanvasRenderingContext2D,
  fovLengthPx: number,
): CanvasGradient {
  const roundedLen = Math.max(4, Math.round(fovLengthPx));
  let byRadius = playerFovGradientCache.get(ctx);
  if (!byRadius) {
    byRadius = new Map<number, CanvasGradient>();
    playerFovGradientCache.set(ctx, byRadius);
  }
  let grad = byRadius.get(roundedLen);
  if (!grad) {
    grad = ctx.createRadialGradient(0, 0, 2, 0, 0, roundedLen);
    grad.addColorStop(0, 'rgba(44, 246, 255, 0.28)');
    grad.addColorStop(1, 'rgba(44, 246, 255, 0.0)');
    if (byRadius.size >= 64) {
      byRadius.clear();
    }
    byRadius.set(roundedLen, grad);
  }
  return grad;
}

/** Shared vector player chevron + translucent cyan forward FOV cone. */
export function drawPlayerArrow(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  screenAngleRad: number,
  fovLengthPx: number,
  scale = 1,
): void {
  ctx.save();
  ctx.translate(sx, sy);
  ctx.rotate(screenAngleRad);

  // Translucent cyan forward FOV cone (pointing up = -Y in local rotated frame)
  const coneHalfAngle = 0.44;
  ctx.fillStyle = getCachedPlayerFovGradient(ctx, fovLengthPx);
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.arc(0, 0, fovLengthPx, -Math.PI * 0.5 - coneHalfAngle, -Math.PI * 0.5 + coneHalfAngle);
  ctx.closePath();
  ctx.fill();

  // Crisp glowing Vector Cycle chevron
  const r = 6.2 * scale;
  ctx.beginPath();
  ctx.moveTo(0, -r * 1.15);
  ctx.lineTo(r * 0.78, r * 0.85);
  ctx.lineTo(0, r * 0.35);
  ctx.lineTo(-r * 0.78, r * 0.85);
  ctx.closePath();
  ctx.fillStyle = '#e8fdff';
  ctx.fill();
  ctx.strokeStyle = '#2cf6ff';
  ctx.lineWidth = 1.4 * scale;
  ctx.stroke();
  ctx.restore();
}

export interface RemotePilotSymbolOptions {
  readonly isAi?: boolean;
  readonly factionId?: FactionId | null;
  readonly isWingman?: boolean;
  readonly hasCrown?: boolean;
  readonly elapsedSec?: number;
  readonly labelOffsetX?: number;
  readonly labelOffsetY?: number;
}

export interface RimClampBounds {
  readonly cx: number;
  readonly cy: number;
  readonly maxEdge: number;
}

/**
 * Shared vector renderer for remote human & autonomous AI pilots: directional winged
 * pilot chevron in active form accent color, faction outline, cyan orbit ring when
 * escorting as a Wingman, golden Crown halo, host ring, and optional `[AI]` callsign tag.
 */
export function drawRemotePilotSymbol(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  yaw: number,
  formId: PlayerFormId,
  label: string,
  isHost: boolean,
  scale = 1,
  options: RemotePilotSymbolOptions = {},
): void {
  const accent = FORM_ACCENT_CSS[formId] ?? '#2cf6ff';
  const r = 6.2 * scale;
  const elapsed = options.elapsedSec ?? 0;
  const factionStroke = options.factionId
    ? FACTION_DEFINITIONS[options.factionId].cssColor
    : '#ffffff';

  ctx.save();
  ctx.translate(sx, sy);

  // Golden pulsing Crown carrier halo
  if (options.hasCrown) {
    const pulse = 0.5 + 0.5 * Math.sin(elapsed * 5.2);
    ctx.beginPath();
    ctx.arc(0, 0, r * (1.72 + pulse * 0.25), 0, Math.PI * 2);
    ctx.strokeStyle = '#ffbe2e';
    ctx.lineWidth = 1.85 * scale;
    ctx.stroke();
  }

  // Cyan orbiting Wingman escort ring
  if (options.isWingman) {
    ctx.save();
    ctx.rotate(elapsed * 2.2);
    ctx.setLineDash([4 * scale, 3 * scale]);
    ctx.beginPath();
    ctx.arc(0, 0, r * 1.56, 0, Math.PI * 2);
    ctx.strokeStyle = '#2cf6ff';
    ctx.lineWidth = 1.45 * scale;
    ctx.stroke();
    ctx.restore();
  }

  if (isHost) {
    ctx.beginPath();
    ctx.arc(0, 0, r * 1.44, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255, 190, 46, 0.8)';
    ctx.lineWidth = 1.25 * scale;
    ctx.stroke();
  }

  ctx.save();
  ctx.rotate(-yaw);
  ctx.beginPath();
  ctx.moveTo(0, -r * 1.2);
  ctx.lineTo(r * 1.05, r * 0.65);
  ctx.lineTo(r * 0.48, r * 0.92);
  ctx.lineTo(0, r * 0.34);
  ctx.lineTo(-r * 0.48, r * 0.92);
  ctx.lineTo(-r * 1.05, r * 0.65);
  ctx.closePath();
  ctx.fillStyle = accent;
  ctx.fill();
  ctx.strokeStyle = factionStroke;
  ctx.lineWidth = (options.factionId ? 1.5 : 1.15) * scale;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(0, -r * 0.32, 1.35 * scale, 0, Math.PI * 2);
  ctx.fillStyle = options.hasCrown ? '#ffbe2e' : '#ffffff';
  ctx.fill();
  ctx.restore();

  if (label) {
    const taggedLabel =
      options.isAi && !label.includes('[AI]') ? `${label} [AI]` : label;
    const offX = options.labelOffsetX ?? 0;
    const offY = options.labelOffsetY ?? 0;
    ctx.font = `700 ${Math.max(8, Math.round(9 * scale))}px monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    const baseTextY = -r * (options.hasCrown || options.isWingman ? 1.95 : 1.6);
    const textY = baseTextY + offY;
    const width = ctx.measureText(taggedLabel).width + 6;
    if (Math.abs(offY) > 6 || Math.abs(offX) > 6) {
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(offX, textY - 4);
      ctx.strokeStyle = 'rgba(186, 222, 245, 0.36)';
      ctx.lineWidth = 0.85;
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(2, 6, 14, 0.85)';
    ctx.fillRect(offX - width * 0.5, textY - 10, width, 11);
    ctx.fillStyle = options.hasCrown
      ? '#ffd978'
      : options.isWingman
        ? '#24ff9e'
        : isHost
          ? '#ffe39a'
          : accent;
    ctx.fillText(taggedLabel, offX, textY);
  }

  ctx.restore();
}

/** Draws a pulsing rim-clamped off-radar directional arrow toward an offscreen objective. */
export function drawRimClampedPointer(
  ctx: CanvasRenderingContext2D,
  targetX: number,
  targetY: number,
  bounds: RimClampBounds,
  color: string,
  elapsedSec: number,
  scale = 1,
): void {
  const dx = targetX - bounds.cx;
  const dy = targetY - bounds.cy;
  const dist = Math.hypot(dx, dy);
  if (dist <= bounds.maxEdge || dist < 1e-4) return;

  const px = bounds.cx + (dx / dist) * bounds.maxEdge;
  const py = bounds.cy + (dy / dist) * bounds.maxEdge;
  const ang = Math.atan2(dy, dx);
  const pulse = 1 + 0.14 * Math.sin(elapsedSec * 6.0);
  const r = 6.2 * scale * pulse;

  ctx.save();
  ctx.translate(px, py);
  ctx.rotate(ang);
  ctx.beginPath();
  ctx.moveTo(r, 0);
  ctx.lineTo(-r * 0.72, -r * 0.65);
  ctx.lineTo(-r * 0.32, 0);
  ctx.lineTo(-r * 0.72, r * 0.65);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 1.0 * scale;
  ctx.stroke();
  ctx.restore();
}

/**
 * Shared vector renderer for an active **Nexus Conduit Surge** objective (`citadel_assault` Phase 2):
 * pulsing golden-cyan capture perimeter ring, radial capture arc, central conduit diamond,
 * and optional off-radar rim-clamped directional arrow.
 */
export function drawNexusSurgeOverlay(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  radiusPx: number,
  surge: NexusSurgeState,
  elapsedSec: number,
  scale = 1,
  clampBounds?: RimClampBounds,
): void {
  if (!surge.active) return;

  if (clampBounds) {
    const dist = Math.hypot(sx - clampBounds.cx, sy - clampBounds.cy);
    if (dist > clampBounds.maxEdge) {
      drawRimClampedPointer(
        ctx,
        sx,
        sy,
        clampBounds,
        surge.contested ? '#ff3a5c' : '#ffbe2e',
        elapsedSec,
        scale * 1.08,
      );
      return;
    }
  }

  const accent = surge.contested
    ? '#ff3a5c'
    : surge.capturingFactionId
      ? FACTION_DEFINITIONS[surge.capturingFactionId].cssColor
      : '#ffbe2e';
  const r = Math.max(8 * scale, radiusPx);
  const wave = (elapsedSec * 1.25) % 1;

  ctx.save();
  ctx.translate(sx, sy);

  // Expanding sonar pulse halo
  ctx.beginPath();
  ctx.arc(0, 0, r * (1.0 + wave * 0.45), 0, Math.PI * 2);
  ctx.strokeStyle = accent;
  ctx.globalAlpha = (1 - wave) * 0.78;
  ctx.lineWidth = 1.6 * scale;
  ctx.stroke();
  ctx.globalAlpha = 1;

  // Capture perimeter fill & dashed border
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fillStyle = surge.contested ? 'rgba(255, 58, 92, 0.14)' : 'rgba(255, 190, 46, 0.13)';
  ctx.fill();
  ctx.setLineDash([4 * scale, 3 * scale]);
  ctx.strokeStyle = accent;
  ctx.lineWidth = 1.6 * scale;
  ctx.stroke();
  ctx.setLineDash([]);

  // Radial capture progress arc
  if (surge.captureProgress > 0) {
    ctx.beginPath();
    ctx.arc(
      0,
      0,
      r + 2.5 * scale,
      -Math.PI * 0.5,
      -Math.PI * 0.5 + Math.PI * 2 * Math.min(1, surge.captureProgress),
    );
    ctx.strokeStyle = accent;
    ctx.lineWidth = 2.6 * scale;
    ctx.stroke();
  }

  // Central diamond beacon
  const d = 5.4 * scale;
  ctx.beginPath();
  ctx.moveTo(0, -d);
  ctx.lineTo(d, 0);
  ctx.lineTo(0, d);
  ctx.lineTo(-d, 0);
  ctx.closePath();
  ctx.fillStyle = '#ffbe2e';
  ctx.fill();
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 1.0 * scale;
  ctx.stroke();

  ctx.restore();
}

/**
 * Shared dynamic capture ring renderer for actively capturing or contested Border Checkpoints.
 */
export function drawCheckpointCaptureRing(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  cp: BorderCheckpointState,
  elapsedSec: number,
  scale = 1,
): void {
  if (!cp.contested && cp.captureProgress <= 0) return;
  const r = 7.5 * scale;
  const color = cp.contested
    ? '#ff3a5c'
    : cp.capturingFactionId
      ? FACTION_DEFINITIONS[cp.capturingFactionId].cssColor
      : FACTION_DEFINITIONS[cp.ownerFactionId].cssColor;

  ctx.save();
  ctx.translate(sx, sy);

  if (cp.contested) {
    const pulse = 0.5 + 0.5 * Math.sin(elapsedSec * 7.5);
    ctx.beginPath();
    ctx.arc(0, 0, r * (1.15 + pulse * 0.35), 0, Math.PI * 2);
    ctx.strokeStyle = '#ff3a5c';
    ctx.lineWidth = 1.6 * scale;
    ctx.stroke();
  }

  if (cp.captureProgress > 0) {
    ctx.beginPath();
    ctx.arc(
      0,
      0,
      r,
      -Math.PI * 0.5,
      -Math.PI * 0.5 + Math.PI * 2 * Math.min(1, cp.captureProgress),
    );
    ctx.strokeStyle = color;
    ctx.lineWidth = 2.2 * scale;
    ctx.stroke();
  }

  ctx.restore();
}

/**
 * Shared vector renderer for Grid Convergence **Sovereign Cores**:
 * - Shielded / Exposed: pulsing hexagonal diamond crest in biome accent with orbiting pylon dots
 * - Liberated: radiant cyan-gold 4-point beacon star
 */
export function drawSovereignCoreSymbol(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  core: {
    readonly phase: 'shielded' | 'exposed' | 'liberated';
    readonly activePylons: number;
    readonly accentCss: string;
  },
  elapsedSec: number,
  scale = 1,
  clampBounds?: RimClampBounds,
): void {
  if (clampBounds) {
    const dist = Math.hypot(sx - clampBounds.cx, sy - clampBounds.cy);
    if (dist > clampBounds.maxEdge) {
      return;
    }
  }

  const liberated = core.phase === 'liberated';
  const exposed = core.phase === 'exposed';
  const color = liberated ? '#2cf6ff' : exposed ? '#ff3a5c' : core.accentCss;
  const r = (liberated ? 7.2 : 8.6) * scale;
  const pulse = 0.5 + 0.5 * Math.sin(elapsedSec * (exposed ? 6.2 : 2.8));

  ctx.save();
  ctx.translate(sx, sy);

  // Outer pulsing aura ring
  ctx.beginPath();
  ctx.arc(0, 0, r * (1.28 + pulse * 0.28), 0, Math.PI * 2);
  ctx.strokeStyle = liberated ? '#ffd978' : color;
  ctx.globalAlpha = 0.34 + (1 - pulse) * 0.45;
  ctx.lineWidth = (exposed ? 1.8 : 1.25) * scale;
  ctx.stroke();
  ctx.globalAlpha = 1;

  // Hexagonal sovereign emblem frame
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3 - Math.PI / 2;
    const px = Math.cos(a) * r;
    const py = Math.sin(a) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fillStyle = liberated ? 'rgba(6, 26, 36, 0.94)' : 'rgba(18, 5, 16, 0.94)';
  ctx.fill();
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.9 * scale;
  ctx.stroke();

  // Inner octahedral diamond heart (or cyan-gold beacon star when liberated)
  const inner = r * 0.56;
  ctx.beginPath();
  ctx.moveTo(0, -inner);
  ctx.lineTo(inner, 0);
  ctx.lineTo(0, inner);
  ctx.lineTo(-inner, 0);
  ctx.closePath();
  ctx.fillStyle = liberated ? '#ffd978' : '#ffffff';
  ctx.fill();
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.0 * scale;
  ctx.stroke();

  // Orbiting Resonance Pylon pips while shielded
  if (!liberated && core.activePylons > 0) {
    const orbitR = r * 1.38;
    ctx.fillStyle = '#ffd25a';
    for (let i = 0; i < core.activePylons; i++) {
      const a = elapsedSec * 1.1 + (i * Math.PI * 2) / 3;
      ctx.beginPath();
      ctx.arc(Math.cos(a) * orbitR, Math.sin(a) * orbitR, 1.9 * scale, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  ctx.restore();
}

/** Draws a pulsing ruby-crimson perimeter wall box for shrunk competitive arenas (`±halfExtent`). */
export function drawArenaBoundsOverlay(
  ctx: CanvasRenderingContext2D,
  worldToScreen: (wx: number, wz: number) => readonly [number, number],
  halfExtent: number,
  elapsedSec: number,
): void {
  const c0 = worldToScreen(-halfExtent, -halfExtent);
  const c1 = worldToScreen(halfExtent, -halfExtent);
  const c2 = worldToScreen(halfExtent, halfExtent);
  const c3 = worldToScreen(-halfExtent, halfExtent);
  const pulse = 0.65 + 0.35 * Math.sin(elapsedSec * 3.4);

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(c0[0], c0[1]);
  ctx.lineTo(c1[0], c1[1]);
  ctx.lineTo(c2[0], c2[1]);
  ctx.lineTo(c3[0], c3[1]);
  ctx.closePath();
  ctx.strokeStyle = `rgba(255, 52, 88, ${(0.55 + 0.35 * pulse).toFixed(3)})`;
  ctx.lineWidth = 2.0;
  ctx.setLineDash([6, 4]);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();
}

/**
 * Shared vector renderer for Capture the Flag stands, dropped field flags, and carrier rings.
 */
export function drawCtfFlagSymbol(
  ctx: CanvasRenderingContext2D,
  standX: number,
  standY: number,
  flagX: number,
  flagY: number,
  flag: {
    readonly team: 'harmonic_pact' | 'iron_concord';
    readonly status: 'home' | 'carried' | 'dropped';
  },
  elapsedSec: number,
  scale = 1,
  clampBounds?: RimClampBounds,
): void {
  const accent = flag.team === 'harmonic_pact' ? '#2ee6ff' : '#ff6e40';
  const pulse = 0.5 + 0.5 * Math.sin(elapsedSec * (flag.status === 'dropped' ? 7.5 : 3.2));

  // 1. Flag Stand octagon base (always visible when in range)
  const standInRange =
    !clampBounds || Math.hypot(standX - clampBounds.cx, standY - clampBounds.cy) <= clampBounds.maxEdge + 6;
  if (standInRange) {
    ctx.save();
    ctx.translate(standX, standY);
    const sr = 6.5 * scale;
    ctx.beginPath();
    ctx.arc(0, 0, sr, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(4, 10, 22, 0.85)';
    ctx.fill();
    ctx.strokeStyle = accent;
    ctx.lineWidth = 1.6 * scale;
    ctx.stroke();
    ctx.restore();
  }

  // 2. Live flag emblem (at stand, pulsing dropped beacon, or golden-rimmed carrier halo)
  let fx = flagX;
  let fy = flagY;
  if (clampBounds) {
    const dx = fx - clampBounds.cx;
    const dy = fy - clampBounds.cy;
    const dist = Math.hypot(dx, dy);
    if (dist > clampBounds.maxEdge && dist > 1e-4) {
      fx = clampBounds.cx + (dx / dist) * clampBounds.maxEdge;
      fy = clampBounds.cy + (dy / dist) * clampBounds.maxEdge;
    }
  }

  ctx.save();
  ctx.translate(fx, fy);

  // Outer pulse ring for dropped or carried flag
  if (flag.status !== 'home') {
    ctx.beginPath();
    ctx.arc(0, 0, (9.5 + pulse * 4.5) * scale, 0, Math.PI * 2);
    ctx.strokeStyle = flag.status === 'carried' ? '#ffbe2e' : accent;
    ctx.globalAlpha = 0.45 + 0.45 * (1 - pulse);
    ctx.lineWidth = 1.8 * scale;
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  // Flag mast + triangular pennant
  const h = 11 * scale;
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 1.6 * scale;
  ctx.beginPath();
  ctx.moveTo(-2.2 * scale, h * 0.42);
  ctx.lineTo(-2.2 * scale, -h * 0.52);
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(-2.2 * scale, -h * 0.52);
  ctx.lineTo(6.8 * scale, -h * 0.22);
  ctx.lineTo(-2.2 * scale, h * 0.08);
  ctx.closePath();
  ctx.fillStyle = accent;
  ctx.fill();
  ctx.strokeStyle = flag.status === 'carried' ? '#ffbe2e' : '#ffffff';
  ctx.lineWidth = 1.0 * scale;
  ctx.stroke();

  ctx.restore();
}

/** Builds a fast lookup map from gateId -> live runtime RelayGateRuntimeState. */
export function indexRelayGateStates(
  states: readonly RelayGateRuntimeState[],
): Map<string, RelayGateRuntimeState> {
  const map = new Map<string, RelayGateRuntimeState>();
  for (const s of states) {
    map.set(s.gateId, s);
  }
  return map;
}
