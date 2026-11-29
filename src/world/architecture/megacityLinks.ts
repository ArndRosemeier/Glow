import * as THREE from 'three';
import {
  PALETTE_BASE,
  PALETTE_GLOW,
  QUAD_EDGE_ALL,
  SeededRandom,
  createSurfaceStyle,
  mixHash32,
  type SurfaceStyle,
  type Vec3,
} from '../../geometry/index.ts';
import { getHighwayClearance, sampleHighwayAt } from '../highwayNetwork.ts';
import {
  type BiomeId,
  type SectorGenContext,
} from '../sectorTypes.ts';
import { terrainPaletteForBiome } from '../terrainBase.ts';
import { sampleTerrainSurface } from '../terrainField.ts';
import { buildCenteredLandmarkGeometry } from '../biomes/biomeHelpers.ts';

export interface MegacityLinksResult {
  readonly skyBridgeCount: number;
  readonly cliffGalleryCount: number;
}

interface LinkStyles {
  readonly deckTop: SurfaceStyle;
  readonly deckUnder: SurfaceStyle;
  readonly trim: SurfaceStyle;
  readonly pier: SurfaceStyle;
  readonly galleryArch: SurfaceStyle;
}

function buildLinkStyles(biomeId: BiomeId): LinkStyles {
  const pal = terrainPaletteForBiome(biomeId);
  return {
    deckTop: createSurfaceStyle({
      baseColor: PALETTE_BASE.slate,
      glowColor: pal.glow,
      circuitDensity: 0.42,
      emissiveStrength: 1.08,
      roughness: 0.12,
      edgeWidth: 1.1,
    }),
    deckUnder: createSurfaceStyle({
      baseColor: PALETTE_BASE.obsidian,
      glowColor: pal.rimGlow,
      circuitDensity: 0.5,
      emissiveStrength: 0.85,
      roughness: 0.15,
      edgeWidth: 1.05,
    }),
    trim: createSurfaceStyle({
      baseColor: [0.05, 0.12, 0.2],
      glowColor: pal.rimGlow,
      circuitDensity: 0.22,
      emissiveStrength: 2.15,
      roughness: 0.08,
      edgeWidth: 1.38,
    }),
    pier: createSurfaceStyle({
      baseColor: PALETTE_BASE.deepVoid,
      glowColor: pal.glow,
      circuitDensity: 0.48,
      emissiveStrength: 0.96,
      roughness: 0.14,
      edgeWidth: 1.15,
    }),
    galleryArch: createSurfaceStyle({
      baseColor: PALETTE_BASE.obsidian,
      glowColor: PALETTE_GLOW.cyan,
      circuitDensity: 0.34,
      emissiveStrength: 1.75,
      roughness: 0.1,
      edgeWidth: 1.3,
    }),
  };
}

/** Rotates local `(lx, ly, lz)` by Three.js Euler `[0, yaw, 0]` around `(cx, cy, cz)`. */
function localYawToWorld(
  cx: number,
  cy: number,
  cz: number,
  yaw: number,
  lx: number,
  ly: number,
  lz: number,
): Vec3 {
  const cosY = Math.cos(yaw);
  const sinY = Math.sin(yaw);
  return [
    cx + lx * cosY + lz * sinY,
    cy + ly,
    cz - lx * sinY + lz * cosY,
  ];
}

function isPierSiteClear(
  ctx: SectorGenContext,
  x: number,
  z: number,
  existingPiers: ReadonlyArray<readonly [number, number]>,
): { groundY: number } | null {
  if (x < ctx.minX + 12 || x > ctx.maxX - 12 || z < ctx.minZ + 12 || z > ctx.maxZ - 12) {
    return null;
  }
  if (getHighwayClearance(x, z, ctx.seed) < 14.5) return null;
  if (ctx.isInsideTunnel(x, z, 10)) return null;
  if (ctx.isInsideCenterpiece(x, z, 10)) return null;
  if (ctx.isInsideMegastructure(x, z, 4.5)) return null;

  const surf = sampleTerrainSurface(x, z, ctx.seed);
  if (surf.isChasm || surf.normal.y < 0.62) return null;

  for (const part of ctx.destructibleParts) {
    const dx = x - part.position[0];
    const dz = z - part.position[2];
    if (dx * dx + dz * dz < 81.0) return null; // >= 9m clear of existing towers/parts
  }
  for (const [px, pz] of existingPiers) {
    const dx = x - px;
    const dz = z - pz;
    if (dx * dx + dz * dz < 144.0) return null;
  }

  return { groundY: surf.height };
}

function evaluateSpanClearance(
  ctx: SectorGenContext,
  ax: number,
  az: number,
  bx: number,
  bz: number,
): { maxUnderY: number } | null {
  let maxUnderY = -Infinity;
  const steps = 6;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const wx = ax + (bx - ax) * t;
    const wz = az + (bz - az) * t;
    if (ctx.isInsideTunnel(wx, wz, 6)) return null;
    if (ctx.isInsideCenterpiece(wx, wz, 6)) return null;
    // Keep clear of megastructure interiors along the middle of the span
    if (i > 0 && i < steps && ctx.isInsideMegastructure(wx, wz, 2.0)) return null;

    const surf = sampleTerrainSurface(wx, wz, ctx.seed);
    if (!surf.isChasm && surf.height > maxUnderY) {
      maxUnderY = surf.height;
    }
    const hw = sampleHighwayAt(wx, wz, ctx.seed);
    if (hw && hw.height > maxUnderY) {
      maxUnderY = hw.height;
    }
  }
  if (!Number.isFinite(maxUnderY)) return null;
  return { maxUnderY };
}

function emitSkyBridgePier(
  ctx: SectorGenContext,
  localId: string,
  x: number,
  groundY: number,
  soffitY: number,
  z: number,
  yaw: number,
  styles: LinkStyles,
): string {
  const rootY = groundY - 8.5;
  const totalH = Math.max(12.0, soffitY - rootY);
  const halfH = totalH * 0.5;
  const geom = buildCenteredLandmarkGeometry((b) => {
    b.addTaperedPrism({
      baseCenter: [0, -halfH, 0],
      height: totalH,
      bottomRadius: [2.5, 2.5],
      topRadius: [1.85, 1.85],
      sides: 6,
      phaseAngle: Math.PI / 6,
      capTop: true,
      capBottom: true,
      style: styles.pier,
      capStyle: styles.trim,
    });
    // Flared capital bracket supporting the 11m-wide sky-bridge keel
    b.addBox({
      center: [0, halfH - 0.9, 0],
      size: [8.8, 1.7, 3.2],
      style: styles.deckUnder,
    });
  });

  const worldPos: [number, number, number] = [x, rootY + halfH, z];
  const part = ctx.addDestructiblePart({
    localId,
    kind: 'pillar',
    geometry: geom,
    position: worldPos,
    rotation: [0, yaw, 0],
    bounds: new THREE.Box3(),
    maxHp: 115,
    baseColor: styles.pier.baseColor,
    glowColor: styles.pier.glowColor,
  });
  return part.id;
}

function emitSkyBridgeDeck(
  ctx: SectorGenContext,
  localId: string,
  midX: number,
  deckTopY: number,
  midZ: number,
  yaw: number,
  width: number,
  length: number,
  pierIds: readonly [string, string],
  biomeId: BiomeId,
  styles: LinkStyles,
): void {
  const thickness = 1.35;
  const hx = width * 0.5;
  const hz = length * 0.5;
  const hy = thickness * 0.5;
  const ihx = hx - 0.55;
  const ihz = hz - 0.45;
  const fullId = `s_${ctx.sx}_${ctx.sz}_n_${localId}`;

  const geom = buildCenteredLandmarkGeometry((b) => {
    const t0: Vec3 = [-hx, hy, hz];
    const t1: Vec3 = [hx, hy, hz];
    const t2: Vec3 = [hx, hy, -hz];
    const t3: Vec3 = [-hx, hy, -hz];

    const b0: Vec3 = [-ihx, -hy, -ihz];
    const b1: Vec3 = [ihx, -hy, -ihz];
    const b2: Vec3 = [ihx, -hy, ihz];
    const b3: Vec3 = [-ihx, -hy, ihz];

    // Top drivable road deck (+Y) & beveled keel underside (-Y)
    b.addQuad(t0, t1, t2, t3, styles.deckTop, QUAD_EDGE_ALL);
    b.addQuad(b0, b1, b2, b3, styles.deckUnder, QUAD_EDGE_ALL);
    b.addQuad(b3, b2, t1, t0, styles.trim, QUAD_EDGE_ALL);
    b.addQuad(b2, b1, t2, t1, styles.trim, QUAD_EDGE_ALL);
    b.addQuad(b1, b0, t3, t2, styles.trim, QUAD_EDGE_ALL);
    b.addQuad(b0, b3, t0, t3, styles.trim, QUAD_EDGE_ALL);

    // Sleek low glowing edge curbs (0.18m < step-up clearance) + underslung side girder fins
    for (const side of [-1, 1] as const) {
      b.addBox({
        center: [side * (hx - 0.24), hy + 0.09, 0],
        size: [0.34, 0.18, Math.max(4.0, length - 0.8)],
        style: styles.trim,
      });
      b.addBox({
        center: [side * (hx - 0.35), -hy - 0.55, 0],
        size: [0.55, 1.1, Math.max(6.0, length - 4.0)],
        style: styles.deckUnder,
      });
    }
  });

  const deckCenterY = deckTopY - hy;
  const part = ctx.addDestructiblePart({
    localId,
    kind: 'deck',
    geometry: geom,
    position: [midX, deckCenterY, midZ],
    rotation: [0, yaw, 0],
    bounds: new THREE.Box3(),
    maxHp: 145,
    supportParentIds: pierIds,
    minSupportsRequired: 2,
    plateId: fullId,
    baseColor: styles.deckTop.baseColor,
    glowColor: styles.deckTop.glowColor,
  });

  // Register exact world-space top PlateCollider (ny === 1.0) matching the rendered top quad
  const w0 = localYawToWorld(midX, deckTopY, midZ, yaw, -hx, 0, hz);
  const w1 = localYawToWorld(midX, deckTopY, midZ, yaw, hx, 0, hz);
  const w2 = localYawToWorld(midX, deckTopY, midZ, yaw, hx, 0, -hz);
  const w3 = localYawToWorld(midX, deckTopY, midZ, yaw, -hx, 0, -hz);
  ctx.addPlateCollider([w0, w1, w2, w3], 'plate', biomeId, part.id);
}

/**
 * Emits 1–2 elevated Tier-2 interlocking megacity sky-bridges (`y = +16..+24m` above terrain,
 * `width: 11m`, `length: 48..72m`, `>= 13m` clear drive-under headroom) with drivable
 * `PlateCollider`s and destructible twin support piers in `'megacity'` sectors.
 */
function emitMegacitySkyBridges(
  ctx: SectorGenContext,
  biomeId: BiomeId,
  rng: SeededRandom,
  styles: LinkStyles,
): number {
  if (ctx.districtZone.kind !== 'megacity') return 0;

  const targetCount = 2;
  const bridgeWidth = 11.0;
  const placedPiers: Array<readonly [number, number]> = [];
  let emitted = 0;

  // Candidate generator: first prioritize anchors springing from near the sector's megastructure,
  // then urban canyon spans across clean sector quadrants.
  const candidates: Array<{ ax: number; az: number; bx: number; bz: number }> = [];

  if (ctx.megastructures.length > 0) {
    const mega = ctx.megastructures[0]!;
    const startDist = mega.radius + 6.5;
    for (let k = 0; k < 8; k++) {
      const ang = mega.dna.yaw + (k * Math.PI) / 4;
      const spanLen = 50.0 + rng.range(0, 18.0);
      const dx = Math.sin(ang);
      const dz = Math.cos(ang);
      candidates.push({
        ax: mega.center[0] + dx * startDist,
        az: mega.center[2] + dz * startDist,
        bx: mega.center[0] + dx * (startDist + spanLen),
        bz: mega.center[2] + dz * (startDist + spanLen),
      });
    }
  }

  for (let attempt = 0; attempt < 28; attempt++) {
    const spanLen = 48.0 + rng.range(0, 22.0);
    const horizontal = attempt % 2 === 0;
    const ang = horizontal
      ? (rng.next() - 0.5) * 0.35
      : Math.PI * 0.5 + (rng.next() - 0.5) * 0.35;
    const cx = rng.range(ctx.minX + 38, ctx.maxX - 38);
    const cz = rng.range(ctx.minZ + 38, ctx.maxZ - 38);
    const halfL = spanLen * 0.5;
    candidates.push({
      ax: cx - Math.sin(ang) * halfL,
      az: cz - Math.cos(ang) * halfL,
      bx: cx + Math.sin(ang) * halfL,
      bz: cz + Math.cos(ang) * halfL,
    });
  }

  for (let i = 0; i < candidates.length && emitted < targetCount; i++) {
    const c = candidates[i]!;
    const spanLen = Math.hypot(c.bx - c.ax, c.bz - c.az);
    if (spanLen < 48.0 || spanLen > 72.0) continue;

    const pierA = isPierSiteClear(ctx, c.ax, c.az, placedPiers);
    if (!pierA) continue;
    const pierB = isPierSiteClear(ctx, c.bx, c.bz, placedPiers);
    if (!pierB) continue;

    const spanEval = evaluateSpanClearance(ctx, c.ax, c.az, c.bx, c.bz);
    if (!spanEval) continue;

    // Require deck top to sit +16..+24m above lowest pier ground and >= 13.5m clear drive-under headroom
    const pierGroundMax = Math.max(pierA.groundY, pierB.groundY);
    const deckTopY = Math.max(pierGroundMax + 17.0, spanEval.maxUnderY + 15.2);
    const maxAllowedTop = Math.min(pierA.groundY, pierB.groundY) + 34.0;
    if (deckTopY > maxAllowedTop) continue;

    const soffitY = deckTopY - 1.35;
    // Bridge local +Z axis points from A -> B; in Three.js Y-rotation local +Z maps to (sin(yaw), 0, cos(yaw))
    const yaw = Math.atan2(c.bx - c.ax, c.bz - c.az);
    const midX = (c.ax + c.bx) * 0.5;
    const midZ = (c.az + c.bz) * 0.5;
    const idx = emitted;

    const pierAId = emitSkyBridgePier(
      ctx,
      `megacity_skybridge_${idx}_pier_a`,
      c.ax,
      pierA.groundY,
      soffitY,
      c.az,
      yaw,
      styles,
    );
    const pierBId = emitSkyBridgePier(
      ctx,
      `megacity_skybridge_${idx}_pier_b`,
      c.bx,
      pierB.groundY,
      soffitY,
      c.bz,
      yaw,
      styles,
    );
    emitSkyBridgeDeck(
      ctx,
      `megacity_skybridge_${idx}_deck`,
      midX,
      deckTopY,
      midZ,
      yaw,
      bridgeWidth,
      spanLen + 5.0,
      [pierAId, pierBId],
      biomeId,
      styles,
    );

    placedPiers.push([c.ax, c.az], [c.bx, c.bz]);
    emitted++;
  }

  return emitted;
}

/**
 * Emits a dramatic cliff-embedded cantilevered observation balcony / hangar ledge anchored
 * `-14m` deep inside a steep mountain rock face (`height >= 36m`, `normal.y < 0.72`) and
 * jutting `+12m` horizontally out over open alpine air with glowing architectural ribs
 * and a drivable `PlateCollider`.
 */
function emitSingleCliffGallery(
  ctx: SectorGenContext,
  anchorX: number,
  floorY: number,
  anchorZ: number,
  outYaw: number,
  width: number,
  biomeId: BiomeId,
  styles: LinkStyles,
): void {
  const embedDepth = 14.0; // -14m anchored deep inside the cliff face
  const cantileverOut = 12.0; // +12m jutting horizontally into open air
  const deckThickness = 1.6;
  const hx = width * 0.5;
  const zBack = -embedDepth;
  const zFront = cantileverOut;

  const pt = (lx: number, ly: number, lz: number): Vec3 =>
    localYawToWorld(anchorX, floorY, anchorZ, outYaw, lx, ly, lz);

  // 1. Main cantilevered deck slab (closed-manifold top, underside, & 4 side faces)
  const t0 = pt(-hx, 0, zFront);
  const t1 = pt(hx, 0, zFront);
  const t2 = pt(hx, 0, zBack);
  const t3 = pt(-hx, 0, zBack);

  const b0 = pt(-hx, -deckThickness, zBack);
  const b1 = pt(hx, -deckThickness, zBack);
  const b2 = pt(hx, -deckThickness, zFront);
  const b3 = pt(-hx, -deckThickness, zFront);

  ctx.builder.addQuad(t0, t1, t2, t3, styles.deckTop, QUAD_EDGE_ALL);
  ctx.builder.addQuad(b0, b1, b2, b3, styles.deckUnder, QUAD_EDGE_ALL);
  ctx.builder.addQuad(b3, b2, t1, t0, styles.trim, QUAD_EDGE_ALL);
  ctx.builder.addQuad(b2, b1, t2, t1, styles.deckUnder, QUAD_EDGE_ALL);
  ctx.builder.addQuad(b1, b0, t3, t2, styles.deckUnder, QUAD_EDGE_ALL);
  ctx.builder.addQuad(b0, b3, t0, t3, styles.deckUnder, QUAD_EDGE_ALL);

  // Register exact drivable PlateCollider on the exposed cantilevered observation terrace
  const p0 = pt(-hx, 0, zFront);
  const p1 = pt(hx, 0, zFront);
  const p2 = pt(hx, 0, -2.0);
  const p3 = pt(-hx, 0, -2.0);
  ctx.addPlateCollider([p0, p1, p2, p3], 'plate', biomeId);

  // 2. Twin tapered diagonal underside haunch brackets plunging back deep into the mountain face
  for (const side of [-1, 1] as const) {
    const rx = side * (hx - 2.4);
    const haunchW = 1.5;
    const hCenter = pt(rx, -deckThickness - 2.8, -1.5);
    ctx.builder.addBox({
      center: hCenter,
      size: [haunchW, 5.4, 16.0],
      rotation: [0, outYaw, 0],
      style: styles.pier,
    });

    // Glowing architectural C-rib frames jutting from inside the cliff to the outer balcony edge
    ctx.builder.addBox({
      center: pt(side * (hx - 0.9), 4.2, -2.0),
      size: [1.6, 8.4, 19.0],
      rotation: [0, outYaw, 0],
      style: styles.galleryArch,
    });
  }

  // 3. Dramatic cantilevered hangar visor roof + glowing outer lip beam (+8.4m headroom)
  ctx.builder.addBox({
    center: pt(0, 8.4, -1.5),
    size: [width + 0.8, 1.5, 22.0],
    rotation: [0, outYaw, 0],
    style: styles.deckUnder,
  });
  ctx.builder.addBox({
    center: pt(0, 8.4, zFront - 1.2),
    size: [width + 1.4, 1.1, 1.4],
    rotation: [0, outYaw, 0],
    style: styles.trim,
  });

  // Back wall bulkhead embedded inside the rock face so the hangar alcove feels deeply carved
  ctx.builder.addBox({
    center: pt(0, 4.2, -6.5),
    size: [width - 1.2, 8.2, 2.2],
    rotation: [0, outYaw, 0],
    style: styles.pier,
  });
}

function emitCliffEmbeddedGalleries(
  ctx: SectorGenContext,
  biomeId: BiomeId,
  rng: SeededRandom,
  styles: LinkStyles,
): number {
  if (ctx.districtZone.kind !== 'corridor' && ctx.districtZone.kind !== 'megacity') {
    return 0;
  }

  const placed: Array<readonly [number, number]> = [];
  let emitted = 0;

  for (let attempt = 0; attempt < 40 && emitted < 2; attempt++) {
    const x = rng.range(ctx.minX + 20, ctx.maxX - 20);
    const z = rng.range(ctx.minZ + 20, ctx.maxZ - 20);
    if (getHighwayClearance(x, z, ctx.seed) < 16) continue;
    if (ctx.isInsideTunnel(x, z, 14)) continue;
    if (ctx.isInsideCenterpiece(x, z, 14)) continue;
    if (ctx.isInsideMegastructure(x, z, 14)) continue;

    const sample = sampleTerrainSurface(x, z, ctx.seed);
    if (sample.isChasm || sample.height < 36.0 || sample.normal.y >= 0.72) continue;

    const horizLen = Math.hypot(sample.normal.x, sample.normal.z);
    if (horizLen < 0.25) continue;
    const outX = sample.normal.x / horizLen;
    const outZ = sample.normal.z / horizLen;

    // Verify open alpine drop-off 12m out in front of the cliff and solid mountain mass 10m behind
    const frontX = x + outX * 12.5;
    const frontZ = z + outZ * 12.5;
    if (getHighwayClearance(frontX, frontZ, ctx.seed) < 12) continue;
    if (ctx.isInsideTunnel(frontX, frontZ, 10)) continue;
    if (ctx.isInsideCenterpiece(frontX, frontZ, 10)) continue;

    const frontSample = sampleTerrainSurface(frontX, frontZ, ctx.seed);
    if (!frontSample.isChasm && frontSample.height > sample.height - 6.0) continue;

    const backSample = sampleTerrainSurface(x - outX * 10.0, z - outZ * 10.0, ctx.seed);
    if (backSample.isChasm || backSample.height < sample.height + 2.0) continue;

    let tooClose = false;
    for (const [px, pz] of placed) {
      if (Math.hypot(x - px, z - pz) < 34.0) {
        tooClose = true;
        break;
      }
    }
    if (tooClose) continue;

    const outYaw = Math.atan2(outX, outZ);
    const width = 16.0 + rng.range(0, 6.0);
    emitSingleCliffGallery(ctx, x, sample.height - 1.2, z, outYaw, width, biomeId, styles);
    placed.push([x, z]);
    emitted++;
  }

  return emitted;
}

/**
 * Emits Phase 8B Interlocking Megacity Sky-Bridges (in `'megacity'` sectors) and
 * Cliff-Embedded Cantilevered Observation Galleries (on steep `>= 36m` cliffs in
 * `'corridor'` / `'megacity'` sectors).
 */
export function emitSectorMegacityLinks(
  ctx: SectorGenContext,
  biomeId: BiomeId,
): MegacityLinksResult {
  const linkSeed = mixHash32(
    Math.imul(ctx.sx | 0, 297121507) ^
      Math.imul(ctx.sz | 0, 15485863) ^
      Math.imul(ctx.seed | 0, 32452843) ^
      0x4c494e4b,
  );
  const rng = new SeededRandom(linkSeed);
  const styles = buildLinkStyles(biomeId);

  const skyBridgeCount = emitMegacitySkyBridges(ctx, biomeId, rng, styles);
  const cliffGalleryCount = emitCliffEmbeddedGalleries(ctx, biomeId, rng, styles);

  return { skyBridgeCount, cliffGalleryCount };
}
