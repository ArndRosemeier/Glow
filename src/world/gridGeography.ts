import { FACTION_IDENTITIES, type GridQuadrant } from '../factions/coalitions.ts';
import type { FactionId } from '../factions/factionSystem.ts';
import type { BiomeId } from './sectorTypes.ts';

/** Half-extent of the bounded 3.2 km × 3.2 km Grid (-1600..+1600 on X and Z). */
export const GRID_HALF_EXTENT = 1600;

/** Canonical world-perimeter energy barrier plane coordinate (`±1600m` on X and Z). */
export const GRID_PERIMETER_BARRIER_EXTENT = GRID_HALF_EXTENT;

/** Distance (meters) from any perimeter barrier plane where the localized proximity surge engages. */
export const PERIMETER_BARRIER_PROXIMITY_RADIUS = 140;

/** Soft playable boundary before the outer abyss rim at 1600m. */
export const GRID_PLAYABLE_SOFT_LIMIT = 1540;

/** Radius of the central white-silver Neutral Nexus Hub centered at (0, 0). */
export const NEXUS_RADIUS = 200;

/** Outer enforcement radius where Neutral Peacekeepers intercept hostile pursuers. */
export const NEXUS_PEACEKEEPER_RADIUS = 235;

/** Half-width of the 190m-wide Neutral Frontier corridors along |x| <= 95 and |z| <= 95. */
export const FRONTIER_HALF_WIDTH = 95;

/** Width of the fortified border band immediately inside each faction quadrant (95..143m). */
export const BORDER_ZONE_WIDTH = 48;

export type GridZoneKind = 'nexus' | 'frontier' | 'faction' | 'outer_rim';

export interface GridZoneSample {
  readonly kind: GridZoneKind;
  readonly factionId: FactionId | null;
  readonly biomeId: BiomeId | 'neutral_nexus' | 'neutral_frontier';
  readonly quadrant: GridQuadrant | null;
  readonly isBorderBand: boolean;
  readonly distanceToBoundary: number;
  readonly distanceFromNexus: number;
}

export interface BorderCheckpointSpec {
  readonly id: string;
  readonly factionId: FactionId;
  readonly x: number;
  readonly z: number;
  readonly facingYaw: number;
  readonly axis: 'x' | 'z';
}

export interface HomeSanctuarySpec {
  readonly factionId: FactionId;
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly label: string;
}

export interface ClampedGridPosition {
  readonly x: number;
  readonly z: number;
  readonly clamped: boolean;
  readonly normalX: number;
  readonly normalZ: number;
}

export interface BorderPerimeterPylonSpec {
  readonly id: string;
  readonly factionId: FactionId;
  readonly x: number;
  readonly z: number;
}

export interface NexusPeacekeeperAnchorSpec {
  readonly id: string;
  readonly x: number;
  readonly z: number;
  readonly patrolAngle: number;
}

interface QuadrantLayout {
  readonly factionId: FactionId;
  readonly quadrant: GridQuadrant;
  readonly signX: -1 | 1;
  readonly signZ: -1 | 1;
  readonly sanctuaryLabel: string;
}

const BORDER_BAND_OUTER = FRONTIER_HALF_WIDTH + BORDER_ZONE_WIDTH; // 143m
const SANCTUARY_COORD = 480;
const CHECKPOINT_BAND_OFFSET = 116;
const CHECKPOINT_ALONG_OFFSETS: readonly number[] = Object.freeze([320, 800]);
const PYLON_BAND_OFFSET = 104;
const PYLON_STEP = 160;
const PYLON_FIRST_ALONG = 240;
const PYLON_LAST_ALONG = 1520;
const NEXUS_GATE_RADIUS = 185;

const QUADRANT_LAYOUTS: readonly QuadrantLayout[] = Object.freeze([
  Object.freeze({
    factionId: 'weavers',
    quadrant: 'NW',
    signX: -1,
    signZ: -1,
    sanctuaryLabel: 'WEAVER SANCTUARY',
  }),
  Object.freeze({
    factionId: 'architects',
    quadrant: 'NE',
    signX: 1,
    signZ: -1,
    sanctuaryLabel: 'ARCHITECT CITADEL',
  }),
  Object.freeze({
    factionId: 'reclaimers',
    quadrant: 'SW',
    signX: -1,
    signZ: 1,
    sanctuaryLabel: 'RECLAIMER FOUNDRY',
  }),
  Object.freeze({
    factionId: 'archivists',
    quadrant: 'SE',
    signX: 1,
    signZ: 1,
    sanctuaryLabel: 'ARCHIVIST ARCHIVE',
  }),
]);

/** Converts a world XZ facing vector into Glow's yaw convention where forward is (-sin(yaw), -cos(yaw)). */
function yawFromDirection(dirX: number, dirZ: number): number {
  return Math.atan2(-dirX, -dirZ);
}

function resolveQuadrantFaction(x: number, z: number): {
  readonly factionId: FactionId;
  readonly quadrant: GridQuadrant;
} {
  if (x < 0) {
    return z < 0
      ? { factionId: 'weavers', quadrant: 'NW' }
      : { factionId: 'reclaimers', quadrant: 'SW' };
  }
  return z < 0
    ? { factionId: 'architects', quadrant: 'NE' }
    : { factionId: 'archivists', quadrant: 'SE' };
}

/**
 * Classifies any world coordinate `(x, z)` within the bounded 3.2 km × 3.2 km Checkerboard Grid.
 * Evaluation priority: `outer_rim` -> `nexus` -> `frontier` -> `faction` (with `isBorderBand`).
 */
export function classifyGridZone(x: number, z: number): GridZoneSample {
  const absX = Math.abs(x);
  const absZ = Math.abs(z);
  const distanceFromNexus = Math.hypot(x, z);
  const distanceToBoundary = GRID_HALF_EXTENT - Math.max(absX, absZ);

  if (absX > GRID_HALF_EXTENT || absZ > GRID_HALF_EXTENT) {
    return {
      kind: 'outer_rim',
      factionId: null,
      biomeId: 'neutral_frontier',
      quadrant: null,
      isBorderBand: false,
      distanceToBoundary,
      distanceFromNexus,
    };
  }

  if (distanceFromNexus <= NEXUS_RADIUS) {
    return {
      kind: 'nexus',
      factionId: null,
      biomeId: 'neutral_nexus',
      quadrant: null,
      isBorderBand: false,
      distanceToBoundary,
      distanceFromNexus,
    };
  }

  if (absX <= FRONTIER_HALF_WIDTH || absZ <= FRONTIER_HALF_WIDTH) {
    return {
      kind: 'frontier',
      factionId: null,
      biomeId: 'neutral_frontier',
      quadrant: null,
      isBorderBand: false,
      distanceToBoundary,
      distanceFromNexus,
    };
  }

  const { factionId, quadrant } = resolveQuadrantFaction(x, z);
  const isBorderBand = absX <= BORDER_BAND_OUTER || absZ <= BORDER_BAND_OUTER;

  return {
    kind: 'faction',
    factionId,
    biomeId: FACTION_IDENTITIES[factionId].homeBiomeId,
    quadrant,
    isBorderBand,
    distanceToBoundary,
    distanceFromNexus,
  };
}

/**
 * Clamps a world coordinate inside the playable Grid boundary, returning a unit inward pushback
 * normal `(normalX, normalZ)` whenever clamping occurs.
 */
export function clampToPlayableGrid(
  x: number,
  z: number,
  margin: number = GRID_HALF_EXTENT - GRID_PLAYABLE_SOFT_LIMIT,
  halfExtent: number = GRID_HALF_EXTENT,
): ClampedGridPosition {
  const safeHalfExtent =
    Number.isFinite(halfExtent) && halfExtent > 0
      ? Math.min(GRID_HALF_EXTENT, halfExtent)
      : GRID_HALF_EXTENT;
  const safeMargin = Math.max(0, Math.min(margin, safeHalfExtent));
  const limit = safeHalfExtent - safeMargin;

  let cx = x;
  let cz = z;
  let nx = 0;
  let nz = 0;

  if (x > limit) {
    cx = limit;
    nx = -1;
  } else if (x < -limit) {
    cx = -limit;
    nx = 1;
  }

  if (z > limit) {
    cz = limit;
    nz = -1;
  } else if (z < -limit) {
    cz = -limit;
    nz = 1;
  }

  const clamped = nx !== 0 || nz !== 0;
  if (!clamped) {
    return { x, z, clamped: false, normalX: 0, normalZ: 0 };
  }

  const invLen = 1 / Math.hypot(nx, nz);
  return {
    x: cx,
    z: cz,
    clamped: true,
    normalX: nx * invLen,
    normalZ: nz * invLen,
  };
}

const HOME_SANCTUARIES: Readonly<Record<FactionId, HomeSanctuarySpec>> = Object.freeze(
  QUADRANT_LAYOUTS.reduce(
    (acc, layout) => {
      const x = layout.signX * SANCTUARY_COORD;
      const z = layout.signZ * SANCTUARY_COORD;
      acc[layout.factionId] = Object.freeze({
        factionId: layout.factionId,
        x,
        z,
        yaw: yawFromDirection(-x, -z),
        label: layout.sanctuaryLabel,
      });
      return acc;
    },
    {} as Record<FactionId, HomeSanctuarySpec>,
  ),
);

/** Returns the fixed Home Sanctuary anchor cleanly inside a faction's quadrant, facing the Nexus. */
export function getFactionHomeSanctuary(factionId: FactionId): HomeSanctuarySpec {
  return HOME_SANCTUARIES[factionId];
}

const BORDER_CHECKPOINTS: readonly BorderCheckpointSpec[] = Object.freeze(
  QUADRANT_LAYOUTS.flatMap((layout) => {
    const specs: BorderCheckpointSpec[] = [];
    for (const along of CHECKPOINT_ALONG_OFFSETS) {
      specs.push(
        Object.freeze({
          id: `checkpoint_${layout.factionId}_x_${along}`,
          factionId: layout.factionId,
          x: layout.signX * CHECKPOINT_BAND_OFFSET,
          z: layout.signZ * along,
          facingYaw: yawFromDirection(-layout.signX, 0),
          axis: 'x' as const,
        }),
      );
      specs.push(
        Object.freeze({
          id: `checkpoint_${layout.factionId}_z_${along}`,
          factionId: layout.factionId,
          x: layout.signX * along,
          z: layout.signZ * CHECKPOINT_BAND_OFFSET,
          facingYaw: yawFromDirection(0, -layout.signZ),
          axis: 'z' as const,
        }),
      );
    }
    return specs;
  }),
);

/** Returns the 16 fortified Border Checkpoints (4 per faction, 2 per enemy frontier edge). */
export function getBorderCheckpoints(): readonly BorderCheckpointSpec[] {
  return BORDER_CHECKPOINTS;
}

const BORDER_PERIMETER_PYLONS: readonly BorderPerimeterPylonSpec[] = Object.freeze(
  QUADRANT_LAYOUTS.flatMap((layout) => {
    const pylons: BorderPerimeterPylonSpec[] = [];
    for (let along = PYLON_FIRST_ALONG; along <= PYLON_LAST_ALONG; along += PYLON_STEP) {
      pylons.push(
        Object.freeze({
          id: `pylon_${layout.factionId}_x_${along}`,
          factionId: layout.factionId,
          x: layout.signX * PYLON_BAND_OFFSET,
          z: layout.signZ * along,
        }),
      );
      pylons.push(
        Object.freeze({
          id: `pylon_${layout.factionId}_z_${along}`,
          factionId: layout.factionId,
          x: layout.signX * along,
          z: layout.signZ * PYLON_BAND_OFFSET,
        }),
      );
    }
    return pylons;
  }),
);

/** Returns deterministic perimeter beacon pylons spaced every 160m along each quadrant's frontier edges. */
export function getBorderPerimeterPylons(): ReadonlyArray<BorderPerimeterPylonSpec> {
  return BORDER_PERIMETER_PYLONS;
}

/** True when `(x, z)` lies within the Central Neutral Nexus (or its Peacekeeper enforcement buffer). */
export function isInsideNeutralNexus(
  x: number,
  z: number,
  includeEnforcementBuffer: boolean = false,
): boolean {
  const radius = includeEnforcementBuffer ? NEXUS_PEACEKEEPER_RADIUS : NEXUS_RADIUS;
  return Math.hypot(x, z) <= radius;
}

const NEXUS_PEACEKEEPER_ANCHORS: readonly NexusPeacekeeperAnchorSpec[] = Object.freeze([
  Object.freeze({ id: 'nexus_pk_east', x: NEXUS_GATE_RADIUS, z: 0, patrolAngle: 0 }),
  Object.freeze({ id: 'nexus_pk_south', x: 0, z: NEXUS_GATE_RADIUS, patrolAngle: Math.PI / 2 }),
  Object.freeze({ id: 'nexus_pk_west', x: -NEXUS_GATE_RADIUS, z: 0, patrolAngle: Math.PI }),
  Object.freeze({
    id: 'nexus_pk_north',
    x: 0,
    z: -NEXUS_GATE_RADIUS,
    patrolAngle: (3 * Math.PI) / 2,
  }),
]);

/** Returns the 4 cardinal Neutral Peacekeeper patrol stations guarding the Central Nexus gates. */
export function getNexusPeacekeeperAnchors(): ReadonlyArray<NexusPeacekeeperAnchorSpec> {
  return NEXUS_PEACEKEEPER_ANCHORS;
}
