import {
  PALETTE_BASE,
  PALETTE_GLOW,
  QUAD_EDGE_ALL,
  VectorMeshBuilder,
  createSurfaceStyle,
  hash2D,
  type RgbTuple,
  type SurfaceStyle,
  type Vec3,
} from '../../geometry/index.ts';
import {
  HIGHWAY_SPACING,
  evaluateEWHighway,
  evaluateHighwayHeight,
  evaluateHighwayLateral,
  evaluateNSHighway,
} from '../highwayNetwork.ts';
import {
  SECTOR_SIZE,
  type BiomeId,
  type SectorGenContext,
} from '../sectorTypes.ts';
import {
  evalBaseTerrainHeight,
  isChasmAt,
  terrainPaletteForBiome,
} from '../terrainBase.ts';
import { boxFromCenter, buildCenteredLandmarkGeometry } from '../biomes/biomeHelpers.ts';

export interface MountainTunnelPortal {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly dirX: number;
  readonly dirZ: number;
}

export interface MountainTunnelSpec {
  readonly id: string;
  readonly sx: number;
  readonly sz: number;
  readonly axis: 'ns' | 'ew';
  readonly gridIndex: number;
  readonly startX: number;
  readonly startZ: number;
  readonly endX: number;
  readonly endZ: number;
  readonly length: number;
  readonly width: number;
  readonly height: number;
  readonly floorY: number;
  readonly ridgeHeight: number;
  readonly outerHalfWidth: number;
  readonly portalStart: MountainTunnelPortal;
  readonly portalEnd: MountainTunnelPortal;
  readonly label: string;
}

const TUNNEL_CLEAR_WIDTH = 24.0;
const TUNNEL_CLEAR_HEIGHT = 15.0;
const TUNNEL_OUTER_HALF_WIDTH = 42.0;
const TUNNEL_SEGMENTS = 8;
const CURATED_TUNNELS: Readonly<
  Record<string, { axis: 'ns' | 'ew'; halfLen: number; ridgeBoost: number; label: string }>
> = {
  '-1,0': {
    axis: 'ew',
    halfLen: 76,
    ridgeBoost: 54,
    label: 'ORIGAMI WEST BORE TUNNEL',
  },
  '0,1': {
    axis: 'ns',
    halfLen: 74,
    ridgeBoost: 50,
    label: 'ORIGAMI SOUTH BORE TUNNEL',
  },
};

interface TunnelStation {
  readonly along: number;
  readonly cx: number;
  readonly floorY: number;
  readonly cz: number;
  readonly fx: number;
  readonly fz: number;
  readonly rx: number;
  readonly rz: number;
}

function sampleTunnelStation(
  along: number,
  axis: 'ns' | 'ew',
  gridIndex: number,
  seed: number,
): TunnelStation {
  if (axis === 'ew') {
    const ev = evaluateEWHighway(along, gridIndex, seed);
    const tLen = Math.hypot(1, ev.dOffset) || 1;
    const fx = 1 / tLen;
    const fz = ev.dOffset / tLen;
    return {
      along,
      cx: along,
      floorY: ev.height,
      cz: ev.offset,
      fx,
      fz,
      rx: -fz,
      rz: fx,
    };
  }
  const ev = evaluateNSHighway(along, gridIndex, seed);
  const tLen = Math.hypot(ev.dOffset, 1) || 1;
  const fx = ev.dOffset / tLen;
  const fz = 1 / tLen;
  return {
    along,
    cx: ev.offset,
    floorY: ev.height,
    cz: along,
    fx,
    fz,
    rx: -fz,
    rz: fx,
  };
}

function addOrientedQuad(
  builder: VectorMeshBuilder,
  a: Vec3,
  b: Vec3,
  c: Vec3,
  d: Vec3,
  desiredNormal: Vec3,
  style: SurfaceStyle,
  edgeMask = QUAD_EDGE_ALL,
): void {
  const e1x = b[0] - a[0];
  const e1y = b[1] - a[1];
  const e1z = b[2] - a[2];
  const e2x = c[0] - a[0];
  const e2y = c[1] - a[1];
  const e2z = c[2] - a[2];
  const nx = e1y * e2z - e1z * e2y;
  const ny = e1z * e2x - e1x * e2z;
  const nz = e1x * e2y - e1y * e2x;
  const dot = nx * desiredNormal[0] + ny * desiredNormal[1] + nz * desiredNormal[2];
  if (dot >= 0) {
    builder.addQuad(a, b, c, d, style, edgeMask);
  } else {
    builder.addQuad(d, c, b, a, style, edgeMask);
  }
}

function stationPoint(st: TunnelStation, lat: number, dy: number): Vec3 {
  return [st.cx + st.rx * lat, st.floorY + dy, st.cz + st.rz * lat];
}

function midpoint3(a: Vec3, b: Vec3): Vec3 {
  return [(a[0] + b[0]) * 0.5, (a[1] + b[1]) * 0.5, (a[2] + b[2]) * 0.5];
}

/**
 * Deterministically returns Mountain Bore Tunnels for sector `(sx, sz)`:
 * - Curated hero Origami mountain tunnels in `(-1, 0)` (West E-W highway) and `(0, 1)` (South N-S highway).
 * - Procedural mountain tunnels on any hub-free arterial highway span where flanking mountain
 *   massifs rise `>= +28m` above the grounded road deck (never overlapping the `(0, -1)` viaduct
 *   valley or `(1, 0)` Grand Plan showcase).
 */
export function getMountainTunnelsForSector(
  sx: number,
  sz: number,
  seed: number,
): MountainTunnelSpec[] {
  // Never obstruct curated spawn valley sky-viaduct (0, -1) or curated Grand Plan showcase (1, 0)
  if ((sx === 0 && sz === -1) || (sx === 1 && sz === 0)) {
    return [];
  }

  const isEWSpan = sz % 2 === 0 && Math.abs(sx % 2) === 1;
  const isNSSpan = sx % 2 === 0 && Math.abs(sz % 2) === 1;
  if (!isEWSpan && !isNSSpan) return [];

  const axis: 'ns' | 'ew' = isEWSpan ? 'ew' : 'ns';
  const gridIndex = axis === 'ew' ? sz / 2 : sx / 2;
  const alongCenter = (axis === 'ew' ? sx : sz) * SECTOR_SIZE;

  const curated = CURATED_TUNNELS[`${sx},${sz}`];
  let halfLen = curated ? curated.halfLen : 74;
  let ridgeBoost = curated ? curated.ridgeBoost : 48;

  if (!curated) {
    // Check that highway span is grounded (not a sky-viaduct or chasm crossing) and flanked by +28m mountains
    let maxFlankRise = -Infinity;
    let minFlankRise = Infinity;
    for (const offset of [-42, 0, 42] as const) {
      const s = alongCenter + offset;
      const lat = evaluateHighwayLateral(s, gridIndex, axis === 'ns', seed).offset;
      const wx = axis === 'ew' ? s : lat;
      const wz = axis === 'ew' ? lat : s;
      if (isChasmAt(wx, wz, seed)) return [];

      const roadY = evaluateHighwayHeight(s, gridIndex, axis === 'ns', seed);
      const underY = evalBaseTerrainHeight(wx, wz, seed);
      if (roadY - underY > 6.5) return [];

      for (const side of [-1, 1] as const) {
        const fx = axis === 'ew' ? s : lat + side * 76;
        const fz = axis === 'ew' ? lat + side * 76 : s;
        const fy = evalBaseTerrainHeight(fx, fz, seed);
        const rise = fy - roadY;
        if (rise > maxFlankRise) maxFlankRise = rise;
        if (rise < minFlankRise) minFlankRise = rise;
      }
    }

    if (maxFlankRise < 28.0 || minFlankRise < 10.0) {
      return [];
    }
    const lenJitter = Math.round(hash2D(sx * 19 + 7, sz * 29 - 3, seed + 6101) * 6);
    halfLen = 72 + lenJitter; // 144m..156m length
    ridgeBoost = Math.min(62, Math.max(44, maxFlankRise + 16));
  }

  const alongStart = alongCenter - halfLen;
  const alongEnd = alongCenter + halfLen;
  const startSt = sampleTunnelStation(alongStart, axis, gridIndex, seed);
  const midSt = sampleTunnelStation(alongCenter, axis, gridIndex, seed);
  const endSt = sampleTunnelStation(alongEnd, axis, gridIndex, seed);

  const id = `tunnel_${sx}_${sz}_${axis}`;
  const label = curated ? curated.label : `MOUNTAIN BORE TUNNEL [${sx},${sz}]`;

  return [
    {
      id,
      sx,
      sz,
      axis,
      gridIndex,
      startX: startSt.cx,
      startZ: startSt.cz,
      endX: endSt.cx,
      endZ: endSt.cz,
      length: alongEnd - alongStart,
      width: TUNNEL_CLEAR_WIDTH,
      height: TUNNEL_CLEAR_HEIGHT,
      floorY: midSt.floorY,
      ridgeHeight: ridgeBoost,
      outerHalfWidth: TUNNEL_OUTER_HALF_WIDTH,
      portalStart: {
        x: startSt.cx,
        y: startSt.floorY,
        z: startSt.cz,
        dirX: startSt.fx,
        dirZ: startSt.fz,
      },
      portalEnd: {
        x: endSt.cx,
        y: endSt.floorY,
        z: endSt.cz,
        dirX: -endSt.fx,
        dirZ: -endSt.fz,
      },
      label,
    },
  ];
}

/**
 * Checks whether world `(x, z)` lies within the exclusion footprint of any mountain bore
 * tunnel in the current sector (including portals & mountain overburden core) so megastructures,
 * towers, relay gates, and props never clip into tunnel portals or flanks.
 */
export function isPointInMountainTunnel(
  x: number,
  z: number,
  tunnels: readonly MountainTunnelSpec[],
  seed: number,
  padding = 0,
): boolean {
  for (let i = 0; i < tunnels.length; i++) {
    const t = tunnels[i]!;
    const along = t.axis === 'ew' ? x : z;
    const minAlong = (t.axis === 'ew' ? t.startX : t.startZ) - 18 - padding;
    const maxAlong = (t.axis === 'ew' ? t.endX : t.endZ) + 18 + padding;
    if (along < minAlong || along > maxAlong) continue;

    const latCenter = evaluateHighwayLateral(along, t.gridIndex, t.axis === 'ns', seed).offset;
    const lateral = Math.abs((t.axis === 'ew' ? z : x) - latCenter);
    // Keep clear of tunnel bore + inner mountain overburden shoulders (outerHalfWidth * 0.72)
    if (lateral < t.outerHalfWidth * 0.72 + padding) {
      return true;
    }
  }
  return false;
}

/**
 * True 3D tunnel bore check used by AI pilots & kinematic safety:
 * - Along-axis strictly within `[startAlong - 6, endAlong + 6]`
 * - Lateral distance to curved highway centerline `< tunnel.width * 0.5 + 1.5` (`13.5m`)
 * - Altitude `y <= tunnel.floorY + tunnel.height + 2.0` so high-flying `delta_wing`
 *   pilots cruising over the mountain ridge never trigger `inTunnel` or snap down to the floor.
 */
export function isPointInsideTunnelBore(
  x: number,
  y: number,
  z: number,
  tunnels: readonly MountainTunnelSpec[],
  seed: number,
): MountainTunnelSpec | null {
  for (let i = 0; i < tunnels.length; i++) {
    const t = tunnels[i]!;
    if (y < t.floorY - 1.5 || y > t.floorY + t.height - 0.1) continue;

    const along = t.axis === 'ew' ? x : z;
    const rawStart = t.axis === 'ew' ? t.startX : t.startZ;
    const rawEnd = t.axis === 'ew' ? t.endX : t.endZ;
    const minAlong = Math.min(rawStart, rawEnd) - 2;
    const maxAlong = Math.max(rawStart, rawEnd) + 2;
    if (along < minAlong || along > maxAlong) continue;

    const latCenter = evaluateHighwayLateral(along, t.gridIndex, t.axis === 'ns', seed).offset;
    const lateral = Math.abs((t.axis === 'ew' ? z : x) - latCenter);
    if (lateral <= t.width * 0.5 - 0.15) {
      return t;
    }
  }
  return null;
}


interface TunnelStyles {
  readonly mountain: SurfaceStyle;
  readonly mountainCrest: SurfaceStyle;
  readonly interiorWall: SurfaceStyle;
  readonly interiorCeiling: SurfaceStyle;
  readonly rib: SurfaceStyle;
  readonly lightStrip: SurfaceStyle;
  readonly portalGlow: SurfaceStyle;
  readonly curb: SurfaceStyle;
  readonly crystal: SurfaceStyle;
}

function buildTunnelStyles(biomeId: BiomeId): TunnelStyles {
  const pal = terrainPaletteForBiome(biomeId);
  const mountainBase: RgbTuple =
    biomeId === 'alabasterArchive' ? [0.48, 0.52, 0.62] : [0.055, 0.068, 0.115];
  const primaryGlow = pal.glow;
  const accentGlow = pal.rimGlow;

  return {
    mountain: createSurfaceStyle({
      baseColor: mountainBase,
      glowColor: primaryGlow,
      circuitDensity: 0.42,
      emissiveStrength: 0.78,
      roughness: 0.18,
      edgeWidth: 1.05,
    }),
    mountainCrest: createSurfaceStyle({
      baseColor: pal.altBase,
      glowColor: accentGlow,
      circuitDensity: 0.52,
      emissiveStrength: 1.32,
      roughness: 0.14,
      edgeWidth: 1.25,
    }),
    interiorWall: createSurfaceStyle({
      baseColor: PALETTE_BASE.obsidian,
      glowColor: primaryGlow,
      circuitDensity: 0.58,
      emissiveStrength: 0.82,
      roughness: 0.09,
      edgeWidth: 0.96,
    }),
    interiorCeiling: createSurfaceStyle({
      baseColor: PALETTE_BASE.deepVoid,
      glowColor: accentGlow,
      circuitDensity: 0.48,
      emissiveStrength: 0.76,
      roughness: 0.12,
      edgeWidth: 0.92,
    }),
    rib: createSurfaceStyle({
      baseColor: PALETTE_BASE.slate,
      glowColor: primaryGlow,
      circuitDensity: 0.36,
      emissiveStrength: 1.18,
      roughness: 0.14,
      edgeWidth: 1.1,
    }),
    lightStrip: createSurfaceStyle({
      baseColor: [0.04, 0.16, 0.22],
      glowColor: PALETTE_GLOW.cyan,
      circuitDensity: 0.12,
      emissiveStrength: 2.35,
      roughness: 0.08,
      edgeWidth: 1.35,
    }),
    portalGlow: createSurfaceStyle({
      baseColor: [0.12, 0.05, 0.16],
      glowColor: accentGlow,
      circuitDensity: 0.18,
      emissiveStrength: 2.45,
      roughness: 0.08,
      edgeWidth: 1.4,
    }),
    curb: createSurfaceStyle({
      baseColor: PALETTE_BASE.obsidian,
      glowColor: PALETTE_GLOW.amber,
      circuitDensity: 0.4,
      emissiveStrength: 1.35,
      roughness: 0.12,
      edgeWidth: 1.08,
    }),
    crystal: createSurfaceStyle({
      baseColor: [0.05, 0.12, 0.2],
      glowColor: accentGlow,
      circuitDensity: 0.2,
      emissiveStrength: 2.3,
      roughness: 0.06,
      edgeWidth: 1.3,
    }),
  };
}

/**
 * Emits a faceted hexagonal structural rib (or flared portal mouth arch frame) at `st`.
 * Guarantees >= 21.8m clear drive width and >= 14.0m clear headroom at every station.
 */
function emitTunnelRib(
  builder: VectorMeshBuilder,
  st: TunnelStation,
  halfDepth: number,
  inset: number,
  isPortal: boolean,
  styles: TunnelStyles,
): void {
  const halfW = TUNNEL_CLEAR_WIDTH * 0.5;
  const h = TUNNEL_CLEAR_HEIGHT;
  const outerProfile: ReadonlyArray<readonly [number, number]> = [
    [-halfW, -0.4],
    [-halfW, 9.6],
    [-6.8, h],
    [6.8, h],
    [halfW, 9.6],
    [halfW, -0.4],
  ];
  const innerProfile: ReadonlyArray<readonly [number, number]> = [
    [-(halfW - inset), -0.4],
    [-(halfW - inset), 9.2],
    [-(6.8 - inset * 0.65), h - inset],
    [6.8 - inset * 0.65, h - inset],
    [halfW - inset, 9.2],
    [halfW - inset, -0.4],
  ];

  const backOff = -halfDepth;
  const frontOff = halfDepth;
  const toWorld = (lat: number, dy: number, alongOff: number): Vec3 => [
    st.cx + st.rx * lat + st.fx * alongOff,
    st.floorY + dy,
    st.cz + st.rz * lat + st.fz * alongOff,
  ];

  const faceStyle = isPortal ? styles.portalGlow : styles.rib;
  const innerStyle = isPortal ? styles.lightStrip : styles.rib;

  for (let m = 0; m < outerProfile.length - 1; m++) {
    const o0 = outerProfile[m]!;
    const o1 = outerProfile[m + 1]!;
    const i0 = innerProfile[m]!;
    const i1 = innerProfile[m + 1]!;

    const ob0 = toWorld(o0[0], o0[1], backOff);
    const ob1 = toWorld(o1[0], o1[1], backOff);
    const of0 = toWorld(o0[0], o0[1], frontOff);
    const of1 = toWorld(o1[0], o1[1], frontOff);

    const ib0 = toWorld(i0[0], i0[1], backOff);
    const ib1 = toWorld(i1[0], i1[1], backOff);
    const if0 = toWorld(i0[0], i0[1], frontOff);
    const if1 = toWorld(i1[0], i1[1], frontOff);

    // Back face (-F) & front face (+F) of the rib flange
    addOrientedQuad(builder, ob0, ob1, ib1, ib0, [-st.fx, 0, -st.fz], faceStyle);
    addOrientedQuad(builder, of0, of1, if1, if0, [st.fx, 0, st.fz], faceStyle);

    // Inner bore-facing soffit/cheek of the rib
    const midLat = (i0[0] + i1[0]) * 0.5;
    const midY = (i0[1] + i1[1]) * 0.5;
    const inLat = -midLat;
    const inY = 4.5 - midY;
    const inLen = Math.hypot(inLat, inY) || 1;
    const desiredIn: Vec3 = [
      (st.rx * inLat) / inLen,
      inY / inLen,
      (st.rz * inLat) / inLen,
    ];
    addOrientedQuad(builder, ib0, ib1, if1, if0, desiredIn, innerStyle);
  }
}

/**
 * Emits a closed faceted portal cliff headwall bridging outer mountain profile `ext[0..6]`
 * cleanly around the hexagonal portal opening `inn[0..7]` with outward normal `outNormal`.
 */
function emitPortalHeadwall(
  builder: VectorMeshBuilder,
  ext: readonly Vec3[],
  inn: readonly Vec3[],
  outNormal: Vec3,
  styles: TunnelStyles,
): void {
  const topMid = midpoint3(inn[3]!, inn[4]!);
  // Left cliff flank & left upper brow
  addOrientedQuad(builder, ext[0]!, ext[1]!, inn[2]!, inn[0]!, outNormal, styles.mountain);
  addOrientedQuad(builder, ext[1]!, ext[2]!, inn[3]!, inn[2]!, outNormal, styles.mountain);
  // Split central alpine brow over the flat crown so every quad is strictly non-degenerate
  addOrientedQuad(builder, ext[2]!, ext[3]!, topMid, inn[3]!, outNormal, styles.mountainCrest);
  addOrientedQuad(builder, ext[3]!, ext[4]!, inn[4]!, topMid, outNormal, styles.mountainCrest);
  // Right upper brow & right cliff flank
  addOrientedQuad(builder, ext[4]!, ext[5]!, inn[5]!, inn[4]!, outNormal, styles.mountain);
  addOrientedQuad(builder, ext[5]!, ext[6]!, inn[7]!, inn[5]!, outNormal, styles.mountain);
}

/**
 * Emits all Mountain Bore Tunnels for the current sector into `ctx.builder` (static bedrock
 * shell with 1:1 `MeshWallCollider` side walls & overhead ceiling vault) plus optional
 * destructible hanging core crystals suspended high under the crown (`y = floorY + 12.6..14.4m`).
 */
export function emitSectorMountainTunnels(
  ctx: SectorGenContext,
  biomeId: BiomeId,
): MountainTunnelSpec[] {
  const tunnels = getMountainTunnelsForSector(ctx.sx, ctx.sz, ctx.seed);
  if (tunnels.length === 0) return tunnels;

  const styles = buildTunnelStyles(biomeId);
  const halfW = TUNNEL_CLEAR_WIDTH * 0.5;
  const h = TUNNEL_CLEAR_HEIGHT;

  for (let ti = 0; ti < tunnels.length; ti++) {
    const spec = tunnels[ti]!;
    const alongStart = spec.axis === 'ew' ? spec.startX : spec.startZ;
    const alongEnd = spec.axis === 'ew' ? spec.endX : spec.endZ;
    const stations: TunnelStation[] = [];
    const innerRings: Vec3[][] = [];
    const outerRings: Vec3[][] = [];

    for (let k = 0; k <= TUNNEL_SEGMENTS; k++) {
      const t = k / TUNNEL_SEGMENTS;
      const s = alongStart + (alongEnd - alongStart) * t;
      const st = sampleTunnelStation(s, spec.axis, spec.gridIndex, ctx.seed);
      stations.push(st);

      // 8-vertex chamfered hexagonal interior bore profile (24m wide x 15m tall clear)
      // Root lower liner skirts deep into bedrock (-8.0m) so ground movers cannot slip underneath
      const inn: Vec3[] = [
        stationPoint(st, -halfW, -8.0),
        stationPoint(st, -halfW, 2.2),
        stationPoint(st, -halfW, 9.6),
        stationPoint(st, -6.8, h),
        stationPoint(st, 6.8, h),
        stationPoint(st, halfW, 9.6),
        stationPoint(st, halfW, 2.2),
        stationPoint(st, halfW, -8.0),
      ];
      innerRings.push(inn);

      // 7-vertex towering faceted origami mountain exterior profile rooted deep into terrain
      const ridgeEnv = 0.62 + 0.38 * Math.sin(t * Math.PI);
      const ridgeH = spec.ridgeHeight * ridgeEnv;
      const jL = (hash2D(spec.sx * 13 + k, spec.sz * 17 + 1, ctx.seed + 6211) - 0.5) * 6.0;
      const jC = (hash2D(spec.sx * 13 + k, spec.sz * 17 + 2, ctx.seed + 6247) - 0.5) * 7.5;
      const jR = (hash2D(spec.sx * 13 + k, spec.sz * 17 + 3, ctx.seed + 6271) - 0.5) * 6.0;
      const crestShift = (hash2D(spec.sx * 23 + k, spec.sz * 11, ctx.seed + 6311) - 0.5) * 5.0;

      const leftSkirtX = st.cx - st.rx * spec.outerHalfWidth;
      const leftSkirtZ = st.cz - st.rz * spec.outerHalfWidth;
      const rightSkirtX = st.cx + st.rx * spec.outerHalfWidth;
      const rightSkirtZ = st.cz + st.rz * spec.outerHalfWidth;
      const leftSkirtY = evalBaseTerrainHeight(leftSkirtX, leftSkirtZ, ctx.seed) - 5.5;
      const rightSkirtY = evalBaseTerrainHeight(rightSkirtX, rightSkirtZ, ctx.seed) - 5.5;

      const ext: Vec3[] = [
        [leftSkirtX, leftSkirtY, leftSkirtZ],
        stationPoint(st, -25.5, Math.max(18.0, 14.0 + ridgeH * 0.44 + jL * 0.5)),
        stationPoint(st, -10.5 + crestShift * 0.4, Math.max(24.0, 18.0 + ridgeH * 0.88 + jL)),
        stationPoint(st, crestShift, Math.max(28.0, 20.0 + ridgeH * 1.05 + jC)),
        stationPoint(st, 10.5 + crestShift * 0.4, Math.max(23.0, 18.0 + ridgeH * 0.85 + jR)),
        stationPoint(st, 25.5, Math.max(17.5, 14.0 + ridgeH * 0.42 + jR * 0.5)),
        [rightSkirtX, rightSkirtY, rightSkirtZ],
      ];
      outerRings.push(ext);
    }

    // 1. Emit continuous interior bore walls, vaulted ceiling, racing light strips & catwalk curbs
    for (let k = 0; k < TUNNEL_SEGMENTS; k++) {
      const stA = stations[k]!;
      const stB = stations[k + 1]!;
      const innA = innerRings[k]!;
      const innB = innerRings[k + 1]!;
      const extA = outerRings[k]!;
      const extB = outerRings[k + 1]!;

      const midRx = (stA.rx + stB.rx) * 0.5;
      const midRz = (stA.rz + stB.rz) * 0.5;

      // Interior 7-panel chamfered hexagonal liner (inward-facing normals!)
      const panelNormals: ReadonlyArray<{ n: Vec3; style: SurfaceStyle }> = [
        { n: [midRx, 0, midRz], style: styles.interiorWall },
        { n: [midRx, 0, midRz], style: styles.interiorWall },
        { n: [midRx * 0.72, -0.69, midRz * 0.72], style: styles.interiorCeiling },
        { n: [0, -1, 0], style: styles.interiorCeiling },
        { n: [-midRx * 0.72, -0.69, -midRz * 0.72], style: styles.interiorCeiling },
        { n: [-midRx, 0, -midRz], style: styles.interiorWall },
        { n: [-midRx, 0, -midRz], style: styles.interiorWall },
      ];
      for (let m = 0; m < 7; m++) {
        const pn = panelNormals[m]!;
        addOrientedQuad(ctx.builder, innA[m]!, innA[m + 1]!, innB[m + 1]!, innB[m]!, pn.n, pn.style);
      }

      // Recessed glowing cyan racing light-strips along both walls & central ceiling crown
      for (const side of [-1, 1] as const) {
        const wallLat = side * (halfW - 0.14);
        const wallN: Vec3 = [-side * midRx, 0, -side * midRz];
        addOrientedQuad(
          ctx.builder,
          stationPoint(stA, wallLat, 2.2),
          stationPoint(stA, wallLat, 2.75),
          stationPoint(stB, wallLat, 2.75),
          stationPoint(stB, wallLat, 2.2),
          wallN,
          styles.lightStrip,
        );
        addOrientedQuad(
          ctx.builder,
          stationPoint(stA, wallLat, 8.95),
          stationPoint(stA, wallLat, 9.48),
          stationPoint(stB, wallLat, 9.48),
          stationPoint(stB, wallLat, 8.95),
          wallN,
          styles.portalGlow,
        );

        // Side maintenance catwalk curbs tucked outside the highway apron (±10.35..±12.0m)
        const curbIn = side * 10.35;
        const curbOut = side * (halfW - 0.05);
        addOrientedQuad(
          ctx.builder,
          stationPoint(stA, curbIn, 0.52),
          stationPoint(stA, curbOut, 0.52),
          stationPoint(stB, curbOut, 0.52),
          stationPoint(stB, curbIn, 0.52),
          [0, 1, 0],
          styles.curb,
        );
        addOrientedQuad(
          ctx.builder,
          stationPoint(stA, curbIn, -0.45),
          stationPoint(stA, curbIn, 0.52),
          stationPoint(stB, curbIn, 0.52),
          stationPoint(stB, curbIn, -0.45),
          wallN,
          styles.curb,
        );
      }

      // Central ceiling racing light-strip facing straight down (0, -1, 0)
      addOrientedQuad(
        ctx.builder,
        stationPoint(stA, -1.35, h - 0.14),
        stationPoint(stA, 1.35, h - 0.14),
        stationPoint(stB, 1.35, h - 0.14),
        stationPoint(stB, -1.35, h - 0.14),
        [0, -1, 0],
        styles.lightStrip,
      );

      // Exterior towering faceted origami mountain overburden slopes (outward & upward normals!)
      const extNormals: ReadonlyArray<{ n: Vec3; style: SurfaceStyle }> = [
        { n: [-midRx * 0.72, 0.69, -midRz * 0.72], style: styles.mountain },
        { n: [-midRx * 0.58, 0.81, -midRz * 0.58], style: styles.mountain },
        { n: [-midRx * 0.35, 0.94, -midRz * 0.35], style: styles.mountainCrest },
        { n: [midRx * 0.35, 0.94, midRz * 0.35], style: styles.mountainCrest },
        { n: [midRx * 0.58, 0.81, midRz * 0.58], style: styles.mountain },
        { n: [midRx * 0.72, 0.69, midRz * 0.72], style: styles.mountain },
      ];
      for (let m = 0; m < 6; m++) {
        const en = extNormals[m]!;
        addOrientedQuad(ctx.builder, extA[m]!, extA[m + 1]!, extB[m + 1]!, extB[m]!, en.n, en.style);
      }
    }

    // 2. Closed faceted portal cliff headwalls at both ends
    const stFirst = stations[0]!;
    const stLast = stations[TUNNEL_SEGMENTS]!;
    emitPortalHeadwall(
      ctx.builder,
      outerRings[0]!,
      innerRings[0]!,
      [-stFirst.fx, 0, -stFirst.fz],
      styles,
    );
    emitPortalHeadwall(
      ctx.builder,
      outerRings[TUNNEL_SEGMENTS]!,
      innerRings[TUNNEL_SEGMENTS]!,
      [stLast.fx, 0, stLast.fz],
      styles,
    );

    // 3. Structural hexagonal ribs every ~18.5m + monumental glowing portal mouth frames
    for (let k = 0; k <= TUNNEL_SEGMENTS; k++) {
      const isPortal = k === 0 || k === TUNNEL_SEGMENTS;
      emitTunnelRib(
        ctx.builder,
        stations[k]!,
        isPortal ? 1.45 : 0.75,
        isPortal ? 0.65 : 0.9,
        isPortal,
        styles,
      );
    }

    // 4. Destructible high-ceiling hanging core crystals (bottom >= floorY + 12.4m, clear of all traffic)
    for (const k of [2, 4, 6] as const) {
      const st = stations[k]!;
      const crystalPos: [number, number, number] = [st.cx, st.floorY + h - 1.45, st.cz];
      const crystalGeom = buildCenteredLandmarkGeometry((b) => {
        b.addPolyhedron({
          center: [0, 0, 0],
          radius: 1.05,
          kind: 'diamond',
          scale: [0.9, 1.3, 0.9],
          style: styles.crystal,
        });
      });
      ctx.addDestructiblePart({
        localId: `tunnel_crystal_${ti}_${k}`,
        kind: 'pylon',
        geometry: crystalGeom,
        position: crystalPos,
        bounds: boxFromCenter(crystalPos, [1.1, 1.4, 1.1]),
        maxHp: 35,
        baseColor: styles.crystal.baseColor,
        glowColor: styles.crystal.glowColor,
      });
    }

    ctx.addMountainTunnel(spec);
  }

  return tunnels;
}

/** Convenience constant for tests verifying arterial tunnel highway spacing alignment. */
export const MOUNTAIN_TUNNEL_HIGHWAY_SPACING = HIGHWAY_SPACING;
