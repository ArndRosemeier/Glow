import type { MapActorSnapshot, RelayGateRuntimeState } from '../actors/actorSystem.ts';
import { FACTION_DEFINITIONS, biomeToOwnerFaction, type FactionId } from '../factions/index.ts';
import {
  CIRCULATION_LABELS,
  GRAFT_KIND_LABELS,
  HIGHWAY_SPACING,
  SECTOR_SIZE,
  TOPOLOGY_LABELS,
  VAULT_STYLE_LABELS,
  evaluateEWHighway,
  evaluateNSHighway,
  formatMegastructureLabel,
  sectorKey,
  type BiomeId,
  type SectorManager,
} from '../world/index.ts';
import { TERRAIN_CELL_SIZE, isChasmAt } from '../world/terrainBase.ts';

/**
 * Forward-compatible POI taxonomy for the Tactical World Map & Minimap:
 * - `relay_gate` & `landmark`: active in v0.002+
 * - `megastructure_interior`: active in v0.003 enterable indoor megastructures
 * - `grand_plan_site`: active in v0.004 staged megastructure expansions & cross-faction grafts
 */
export type WorldMapPoiKind =
  | 'relay_gate'
  | 'landmark'
  | 'megastructure_interior'
  | 'grand_plan_site';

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
  readonly x: number;
  readonly z: number;
  readonly live: boolean;
}

export interface ExploredSectorSnapshot {
  readonly key: string;
  readonly sx: number;
  readonly sz: number;
  readonly biomeId: BiomeId;
  readonly ownerFaction: FactionId;
  /** Compact world-space [x, z] centers of rare fault rift cells inside this sector. */
  readonly riftCells: readonly (readonly [number, number])[];
  readonly markers: readonly WorldMapMarker[];
}

export interface BiomeMapPalette {
  readonly fill: string;
  readonly stroke: string;
  readonly accent: string;
  readonly displayName: string;
}

export const BIOME_MAP_PALETTE: Readonly<Record<BiomeId, BiomeMapPalette>> = {
  origamiReach: {
    fill: 'rgba(14, 48, 72, 0.42)',
    stroke: 'rgba(44, 246, 255, 0.24)',
    accent: '#2cf6ff',
    displayName: 'ORIGAMI REACH',
  },
  lattice: {
    fill: 'rgba(26, 28, 68, 0.44)',
    stroke: 'rgba(130, 118, 255, 0.26)',
    accent: '#7a8bff',
    displayName: 'THE LATTICE',
  },
  alabasterArchive: {
    fill: 'rgba(66, 56, 34, 0.36)',
    stroke: 'rgba(255, 190, 46, 0.28)',
    accent: '#ffbe2e',
    displayName: 'ALABASTER ARCHIVE',
  },
  overclockForge: {
    fill: 'rgba(68, 26, 18, 0.44)',
    stroke: 'rgba(255, 134, 26, 0.28)',
    accent: '#ff861a',
    displayName: 'OVERCLOCK FORGE',
  },
};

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

/**
 * In-memory exploration atlas persisting visited sector snapshots (biome, faction,
 * compact rift cells, Relay Gates, landmarks, and forward POI hooks).
 */
export class WorldMapStore {
  private readonly sectors = new Map<string, ExploredSectorSnapshot>();
  private readonly riftCache = new Map<string, readonly (readonly [number, number])[]>();

  get exploredCount(): number {
    return this.sectors.size;
  }

  getSector(sx: number, sz: number): ExploredSectorSnapshot | undefined {
    return this.sectors.get(sectorKey(sx, sz));
  }

  getExploredSectors(): ExploredSectorSnapshot[] {
    return Array.from(this.sectors.values());
  }

  /** Syncs all currently active streamed sectors into the explored map store. */
  syncFromSectorManager(sectorManager: SectorManager): void {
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

      this.sectors.set(key, {
        key,
        sx: sector.sx,
        sz: sector.sz,
        biomeId: sector.biomeId,
        ownerFaction: biomeToOwnerFaction(sector.biomeId),
        riftCells,
        markers,
      });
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
    return true;
  }

  clear(): void {
    this.sectors.clear();
    this.riftCache.clear();
  }
}

export type WorldToScreenFn = (wx: number, wz: number) => readonly [number, number];

/**
 * Draws the analytical arterial spline highway network and octagonal interchange hubs
 * across `[minX..maxX] x [minZ..maxZ]` using exact `HIGHWAY_SPACING`, `evaluateNSHighway`,
 * and `evaluateEWHighway` curves (shared between Minimap and Tactical World Map).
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
  const stepMeters = Math.max(12, options.stepMeters ?? 28);

  const kxMin = Math.floor(minX / HIGHWAY_SPACING) - 1;
  const kxMax = Math.ceil(maxX / HIGHWAY_SPACING) + 1;
  const kzMin = Math.floor(minZ / HIGHWAY_SPACING) - 1;
  const kzMax = Math.ceil(maxZ / HIGHWAY_SPACING) + 1;

  ctx.save();
  ctx.strokeStyle = 'rgba(44, 246, 255, 0.44)';
  ctx.lineWidth = lineWidth;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // N-S arterial splines
  for (let kx = kxMin; kx <= kxMax; kx++) {
    ctx.beginPath();
    let started = false;
    for (let z = minZ; z <= maxZ + stepMeters; z += stepMeters) {
      const clampedZ = Math.min(z, maxZ);
      const ns = evaluateNSHighway(clampedZ, kx, seed);
      const [sx, sy] = worldToScreen(ns.offset, clampedZ);
      if (!started) {
        ctx.moveTo(sx, sy);
        started = true;
      } else {
        ctx.lineTo(sx, sy);
      }
      if (clampedZ >= maxZ) break;
    }
    ctx.stroke();
  }

  // E-W arterial splines
  for (let kz = kzMin; kz <= kzMax; kz++) {
    ctx.beginPath();
    let started = false;
    for (let x = minX; x <= maxX + stepMeters; x += stepMeters) {
      const clampedX = Math.min(x, maxX);
      const ew = evaluateEWHighway(clampedX, kz, seed);
      const [sx, sy] = worldToScreen(clampedX, ew.offset);
      if (!started) {
        ctx.moveTo(sx, sy);
        started = true;
      } else {
        ctx.lineTo(sx, sy);
      }
      if (clampedX >= maxX) break;
    }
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
      const [sx, sy] = worldToScreen(hx, hz);
      ctx.beginPath();
      for (let i = 0; i < 8; i++) {
        const ang = (i / 8) * Math.PI * 2 + Math.PI / 8;
        const px = sx + Math.cos(ang) * hubRadiusPx;
        const py = sy + Math.sin(ang) * hubRadiusPx;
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

  if (actor.role === 'enforcer') {
    // Sharp crimson hostile triangle
    const r = 4.6 * scale;
    ctx.beginPath();
    ctx.moveTo(0, -r);
    ctx.lineTo(r * 0.86, r * 0.75);
    ctx.lineTo(-r * 0.86, r * 0.75);
    ctx.closePath();
    ctx.fillStyle = actor.returning ? 'rgba(255, 90, 120, 0.55)' : '#ff3a5c';
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 0.9 * scale;
    ctx.stroke();
  } else if (actor.role === 'harvester') {
    // Amber cutting square
    const s = 3.2 * scale;
    ctx.fillStyle = '#ff942e';
    ctx.fillRect(-s, -s, s * 2, s * 2);
    ctx.strokeStyle = '#ffe9c2';
    ctx.lineWidth = 0.8 * scale;
    ctx.strokeRect(-s, -s, s * 2, s * 2);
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
  const grad = ctx.createRadialGradient(0, 0, 2, 0, 0, fovLengthPx);
  grad.addColorStop(0, 'rgba(44, 246, 255, 0.28)');
  grad.addColorStop(1, 'rgba(44, 246, 255, 0.0)');
  ctx.fillStyle = grad;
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
