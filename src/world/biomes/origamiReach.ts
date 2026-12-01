import {
  createSurfaceStyle,
  type Vec3,
} from '../../geometry/index.ts';
import type { BiomeAtmosphereParams } from '../../render/index.ts';
import { computeZoneSlotBudget } from '../districtZoning.ts';
import { getHighwayClearance } from '../highwayNetwork.ts';
import {
  ABYSS_Y,
  SECTOR_SIZE,
  type BiomeGenerator,
  type SectorGenContext,
} from '../sectorTypes.ts';
import { evalBaseTerrainHeight } from '../terrainBase.ts';
import {
  addDestructibleArch,
  addDestructibleTieredSpire,
  addFracturedTriPlate,
  boxFromCenter,
  buildCenteredLandmarkGeometry,
  sampleGroundedElevation,
  sampleSiteFootprintGround,
} from './biomeHelpers.ts';

export const ORIGAMI_REACH_ATMOSPHERE: BiomeAtmosphereParams = {
  keyDir: [0.42, 0.76, 0.48],
  keyColor: 0xfff0d2,
  keyIntensity: 1.62,
  skyColor: 0x1d586e,
  hemiIntensity: 0.46,
  zenithColor: 0x04121b,
  midSkyColor: 0x0d3345,
  horizonColor: 0x3a8899,
  fogColor: 0x0e2a38,
  fogDensity: 0.002,
  fogHeightFalloff: 0.01,
  abyssColor: 0x26f0e4,
  abyssPrimaryColor: 0x26f0e4,
  abyssSecondaryColor: 0xffd27a,
  abyssY: ABYSS_Y,
  abyssGlowIntensity: 0.84,
  auroraColor: 0x62f5ec,
  auroraIntensity: 0.58,
  bloomStrength: 0.35,
  bloomThreshold: 1.16,
  bloomRadius: 0.31,
};

const GLACIER_TEAL_BASE = [0.045, 0.115, 0.155] as const;
const MIDNIGHT_SLATE_BASE = [0.075, 0.165, 0.215] as const;
const FJORD_VOID_BASE = [0.02, 0.058, 0.085] as const;
const ICE_CYAN_GLOW = [0.24, 0.96, 1.0] as const;
const CHAMPAGNE_GOLD_GLOW = [1.0, 0.84, 0.52] as const;

const WALL_STYLE = createSurfaceStyle({
  baseColor: GLACIER_TEAL_BASE,
  glowColor: ICE_CYAN_GLOW,
  circuitDensity: 0.42,
  emissiveStrength: 0.65,
  roughness: 0.18,
  edgeWidth: 0.9,
});

const WALL_ACCENT_STYLE = createSurfaceStyle({
  baseColor: MIDNIGHT_SLATE_BASE,
  glowColor: CHAMPAGNE_GOLD_GLOW,
  circuitDensity: 0.52,
  emissiveStrength: 0.98,
  roughness: 0.14,
  edgeWidth: 1.05,
});

const PLATE_TOP_STYLE = createSurfaceStyle({
  baseColor: GLACIER_TEAL_BASE,
  glowColor: ICE_CYAN_GLOW,
  circuitDensity: 0.48,
  emissiveStrength: 0.72,
  roughness: 0.12,
  edgeWidth: 0.95,
});

const PLATE_UNDER_HOT_STYLE = createSurfaceStyle({
  baseColor: FJORD_VOID_BASE,
  glowColor: CHAMPAGNE_GOLD_GLOW,
  circuitDensity: 0.42,
  emissiveStrength: 1.78,
  roughness: 0.22,
  edgeWidth: 1.2,
});

const PLATE_UNDER_CYAN_STYLE = createSurfaceStyle({
  baseColor: FJORD_VOID_BASE,
  glowColor: ICE_CYAN_GLOW,
  circuitDensity: 0.45,
  emissiveStrength: 1.72,
  roughness: 0.22,
  edgeWidth: 1.15,
});

const ARCH_OUTER_STYLE = createSurfaceStyle({
  baseColor: GLACIER_TEAL_BASE,
  glowColor: ICE_CYAN_GLOW,
  circuitDensity: 0.48,
  emissiveStrength: 0.78,
  roughness: 0.15,
  edgeWidth: 0.95,
});

const ARCH_INNER_STYLE = createSurfaceStyle({
  baseColor: FJORD_VOID_BASE,
  glowColor: CHAMPAGNE_GOLD_GLOW,
  circuitDensity: 0.56,
  emissiveStrength: 1.68,
  roughness: 0.12,
  edgeWidth: 1.25,
});

const SPIRE_STYLE = createSurfaceStyle({
  baseColor: MIDNIGHT_SLATE_BASE,
  glowColor: CHAMPAGNE_GOLD_GLOW,
  circuitDensity: 0.36,
  emissiveStrength: 0.92,
  roughness: 0.11,
  edgeWidth: 0.98,
});

const MENGER_OUTER_STYLE = createSurfaceStyle({
  baseColor: GLACIER_TEAL_BASE,
  glowColor: ICE_CYAN_GLOW,
  circuitDensity: 0.44,
  emissiveStrength: 0.76,
  roughness: 0.14,
  edgeWidth: 0.9,
});

const MENGER_INNER_STYLE = createSurfaceStyle({
  baseColor: FJORD_VOID_BASE,
  glowColor: CHAMPAGNE_GOLD_GLOW,
  circuitDensity: 0.62,
  emissiveStrength: 1.98,
  roughness: 0.12,
  edgeWidth: 1.3,
});

/**
 * Emits open-world grounded obsidian crystal outcrops & sculpted origami fin formations
 * scattered organically across the sector (zero rigid ±46m tunnel walls).
 */
function emitGroundedOrigamiOutcrops(ctx: SectorGenContext): void {
  const { originX, originZ, rng, seed, districtZone } = ctx;
  const clusterCount = computeZoneSlotBudget(7, districtZone, 1);

  for (let i = 0; i < clusterCount; i++) {
    const angle = (i / clusterCount) * Math.PI * 2 + rng.range(-0.3, 0.3);
    const dist = rng.range(34, 70);
    const ox = originX + Math.cos(angle) * dist;
    const oz = originZ + Math.sin(angle) * dist;
    if (getHighwayClearance(ox, oz, seed) < 12) continue;
    if (ctx.isInsideMegastructure(ox, oz, 6.5)) continue;
    if (ctx.isInsideTunnel(ox, oz, 6.5)) continue;
    if (ctx.isInsideCenterpiece(ox, oz, 6.5)) continue;

    const rad = 3.2 + rng.range(0.8, 2.8);
    const fp = sampleSiteFootprintGround(ox, oz, rad + 1.5, seed);
    if (!fp || fp.minNormalY < 0.72) continue;

    const baseY = fp.minY - 5.0;
    const height = 22 + rng.range(8, 28) + fp.relief;
    const leanX = rng.range(-5.0, 5.0);
    const leanZ = rng.range(-5.0, 5.0);
    const sides = rng.chance(0.5) ? 4 : 5;
    const mainPhase = rng.range(0, Math.PI);
    const mainStyle = i % 2 === 0 ? SPIRE_STYLE : WALL_ACCENT_STYLE;

    // Companion folded shoulder crystal embedded into the same solid ground outcrop
    const subAngle = angle + rng.range(0.7, 1.8);
    const subDx = Math.cos(subAngle) * (rad * 1.15);
    const subDz = Math.sin(subAngle) * (rad * 1.15);
    const subH = height * rng.range(0.45, 0.68);
    const subRad = rad * rng.range(0.55, 0.78);
    const subPhase = rng.range(0, Math.PI);

    const halfH = height * 0.5;
    const geom = buildCenteredLandmarkGeometry((b) => {
      b.addTaperedPrism({
        baseCenter: [0, -halfH, 0],
        height,
        bottomRadius: [rad, rad * 0.72],
        topRadius: 0,
        sides,
        phaseAngle: mainPhase,
        topOffset: [leanX, 0, leanZ],
        capBottom: true,
        style: mainStyle,
      });
      b.addTaperedPrism({
        baseCenter: [subDx, -halfH, subDz],
        height: subH,
        bottomRadius: [subRad, subRad * 0.8],
        topRadius: 0,
        sides: 4,
        phaseAngle: subPhase,
        topOffset: [leanX * 0.5, 0, leanZ * 0.5],
        capBottom: true,
        style: WALL_STYLE,
      });
    });

    const centerPos: [number, number, number] = [ox, baseY + halfH, oz];
    ctx.addDestructiblePart({
      localId: `origami_outcrop_${i}`,
      kind: 'pylon',
      geometry: geom,
      position: centerPos,
      bounds: boxFromCenter(
        [ox + leanX * 0.4, baseY + halfH, oz + leanZ * 0.4],
        [rad + 3.0, halfH, rad + 3.0],
      ),
      maxHp: 80,
      baseColor: mainStyle.baseColor,
      glowColor: mainStyle.glowColor,
    });
  }
}

function emitHeroObsidianSpires(ctx: SectorGenContext): void {
  const { originX, originZ, sx, sz, rng, seed, districtZone } = ctx;
  const isSpawn = sx === 0 && sz === 0;
  const rawSpots: ReadonlyArray<readonly [number, number]> = isSpawn
    ? [
        [-28, -24],
        [29, -18],
        [-30, 30],
      ]
    : [
        [-32 + rng.range(-6, 6), -30 + rng.range(-10, 10)],
        [32 + rng.range(-6, 6), 26 + rng.range(-10, 10)],
      ];
  const maxSpires = isSpawn ? rawSpots.length : computeZoneSlotBudget(rawSpots.length, districtZone, 0);
  const spots = rawSpots.slice(0, maxSpires);

  for (let i = 0; i < spots.length; i++) {
    const [ox, oz] = spots[i]!;
    const px = originX + ox;
    const pz = originZ + oz;
    if (getHighwayClearance(px, pz, seed) < 10.5) continue;
    if (ctx.isInsideMegastructure(px, pz, 6.5)) continue;
    if (ctx.isInsideTunnel(px, pz, 6.5)) continue;
    if (ctx.isInsideCenterpiece(px, pz, 6.5)) continue;

    const baseR = 4.6 + rng.range(0, 1.4);
    const fp = sampleSiteFootprintGround(px, pz, baseR + 1.0, seed);
    if (!fp || (!isSpawn && fp.minNormalY < 0.72)) continue;

    const groundY = fp.centerY;
    const baseY = fp.minY - 5.0;
    const heightScale = districtZone.kind === 'megacity' ? 1.18 : 1.0;
    const baseH = (20 + rng.range(0, 4)) * heightScale + fp.relief;
    const midH = (18 + rng.range(0, 5)) * heightScale;
    const crownH = (15 + rng.range(0, 6)) * heightScale;
    const sideSign = ox >= 0 ? 1 : -1;
    const parcel = ctx.addParcel(
      `hero_spire_lot_${i}`,
      [px, groundY, pz],
      [baseR + 2, 3, baseR + 2],
      'occupied',
      'origamiReach',
    );

    addDestructibleTieredSpire(ctx, {
      localIdPrefix: `hero_spire_${i}`,
      baseCenter: [px, baseY, pz],
      sides: i % 2 === 0 ? 5 : 6,
      parcelId: parcel.id,
      tiers: [
        {
          suffix: 'base',
          height: baseH,
          bottomRadius: baseR,
          topRadius: baseR * 0.78,
          kind: 'tower',
          maxHp: 70,
          style: WALL_STYLE,
          capStyle: SPIRE_STYLE,
        },
        {
          suffix: 'mid',
          height: midH,
          bottomRadius: baseR * 0.76,
          topRadius: baseR * 0.48,
          kind: 'tower',
          maxHp: 55,
          style: SPIRE_STYLE,
          capStyle: ARCH_INNER_STYLE,
          lean: [-sideSign * 1.4, rng.range(-1.2, 1.2)],
        },
        {
          suffix: 'crown',
          height: crownH,
          bottomRadius: baseR * 0.46,
          topRadius: 0,
          kind: 'pylon',
          maxHp: 40,
          style: ARCH_INNER_STYLE,
          lean: [-sideSign * 1.8, rng.range(-1.5, 1.5)],
        },
      ],
    });
  }
}

function emitGroundedTerracePlates(ctx: SectorGenContext): void {
  const { originX, originZ, rng, seed, districtZone } = ctx;
  const plateCount = computeZoneSlotBudget(6, districtZone, 1);

  for (let i = 0; i < plateCount; i++) {
    const side: 1 | -1 = i % 2 === 0 ? 1 : -1;
    const zBand =
      plateCount > 1
        ? -SECTOR_SIZE * 0.4 + (i / (plateCount - 1)) * SECTOR_SIZE * 0.8
        : rng.range(-30, 30);
    const pz = originZ + zBand + rng.range(-5, 5);
    const rootX = originX + side * (46 + rng.range(-4, 6));
    const tipX = originX + side * (20 + rng.range(2, 9));

    if (
      getHighwayClearance(tipX, pz, seed) < 6.5 ||
      getHighwayClearance((rootX + tipX) * 0.5, pz, seed) < 7.0 ||
      ctx.isInsideMegastructure((rootX + tipX) * 0.5, pz, 9.0) ||
      ctx.isInsideTunnel((rootX + tipX) * 0.5, pz, 9.0) ||
      ctx.isInsideCenterpiece((rootX + tipX) * 0.5, pz, 9.0)
    ) {
      continue;
    }

    const halfSpanZ = 9.0 + rng.range(2.0, 6.0);
    const x0 = rootX;
    const z0 = pz - halfSpanZ;
    const x1 = rootX + side * rng.range(-2, 4);
    const z1 = pz + halfSpanZ;
    const x2 = tipX;
    const z2 = pz + rng.range(-halfSpanZ * 0.45, halfSpanZ * 0.45);

    const cx = (x0 + x1 + x2) / 3;
    const cz = (z0 + z1 + z2) / 3;
    const fp = sampleSiteFootprintGround(cx, cz, 8.0, seed);
    if (!fp || fp.minNormalY < 0.72 || fp.relief > 6.5) continue;

    const g0 = sampleGroundedElevation(x0, z0, seed);
    const g1 = sampleGroundedElevation(x1, z1, seed);
    const g2 = sampleGroundedElevation(x2, z2, seed);
    const validGrounds = [g0, g1, g2, fp.centerY].filter((v): v is number => v !== null);
    if (validGrounds.length < 4) continue;

    // Seat each sculpted obsidian terrace slab cleanly above the underlying ground contour
    const lift = 0.72 + rng.range(0, 0.55);
    const maxGround = Math.max(...validGrounds);
    const minGround = Math.min(...validGrounds);
    const topY = maxGround + lift;
    const thickness = Math.max(1.65, topY - (minGround - 1.2));

    const p0: Vec3 = [x0, topY + rng.range(-0.18, 0.22), z0];
    const p1: Vec3 = [x1, topY + rng.range(-0.18, 0.22), z1];
    const p2: Vec3 = [x2, topY + rng.range(-0.22, 0.22), z2];
    const cy = (p0[1] + p1[1] + p2[1]) / 3;

    const parcel = ctx.addParcel(
      `plate_parcel_${i}`,
      [cx, cy, cz],
      [7.5, 2.0, 7.5],
      i % 3 === 0 ? 'anchor' : 'cleared',
      'origamiReach',
    );

    const underStyle = i % 2 === 0 ? PLATE_UNDER_HOT_STYLE : PLATE_UNDER_CYAN_STYLE;
    addFracturedTriPlate(ctx, {
      p0,
      p1,
      p2,
      thickness,
      topStyle: PLATE_TOP_STYLE,
      underStyle,
      biomeId: 'origamiReach',
      surfaceType: 'plate',
      nodeId: `cantilever_plate_${i}`,
      destructible: true,
      maxHp: 35,
      parcelId: parcel.id,
    });
  }
}

function emitCanyonArches(ctx: SectorGenContext): void {
  const { originX, originZ, sx, sz, rng, seed, districtZone } = ctx;
  const isSpawn = sx === 0 && sz === 0;
  if (!isSpawn && (districtZone.kind === 'expanse' || ctx.tunnels.length > 0)) {
    return;
  }
  const archOffsetsZ = isSpawn ? [-46, 48] : [-38 + rng.range(-12, 12), 40 + rng.range(-12, 12)];

  for (let i = 0; i < archOffsetsZ.length; i++) {
    const az = originZ + archOffsetsZ[i]!;
    const span = isSpawn ? 54 + i * 6 : 48 + rng.range(0, 14);
    const height = isSpawn ? 32 + i * 4 : 28 + rng.range(2, 12);
    const yaw = isSpawn ? (i === 0 ? 0.08 : -0.1) : rng.range(-0.22, 0.22);

    const gLeft = sampleGroundedElevation(originX - span * 0.5, az, seed);
    const gRight = sampleGroundedElevation(originX + span * 0.5, az, seed);
    const gMid = sampleGroundedElevation(originX, az, seed);
    if (!isSpawn && (gLeft === null || gRight === null)) continue;
    const anchorY = Math.min(gLeft ?? 4, gRight ?? 4, gMid ?? 4);
    const archBaseY = anchorY - 5.5;

    addDestructibleArch(ctx, {
      localId: `canyon_arch_${i}`,
      center: [originX, archBaseY, az],
      span,
      height: height + Math.max(0, (gMid ?? anchorY) - anchorY) * 0.4,
      depth: 4.8,
      ringWidth: 3.4,
      segments: 12,
      pointed: 0.44,
      yaw,
      style: ARCH_OUTER_STYLE,
      innerStyle: ARCH_INNER_STYLE,
      maxHp: 60,
    });
  }
}

function emitFloatingMengerMonoliths(ctx: SectorGenContext): void {
  const { originX, originZ, sx, sz, rng, seed, districtZone } = ctx;
  const isSpawn = sx === 0 && sz === 0;

  const rawSpecs: Array<{ pos: [number, number, number]; size: [number, number, number]; depth: 1 | 2 }> =
    isSpawn
      ? [
          { pos: [originX - 36, 36, originZ - 54], size: [15, 20, 15], depth: 2 },
          { pos: [originX + 38, 30, originZ - 32], size: [12, 16, 12], depth: 1 },
          { pos: [originX + 34, 34, originZ + 46], size: [11, 15, 11], depth: 1 },
        ]
      : [
          {
            pos: [originX + (rng.chance(0.5) ? -1 : 1) * rng.range(28, 48), rng.range(28, 44), originZ + rng.range(-48, -12)],
            size: [13, 18, 13],
            depth: 1,
          },
          {
            pos: [originX + (rng.chance(0.5) ? -1 : 1) * rng.range(26, 46), rng.range(24, 38), originZ + rng.range(16, 52)],
            size: [10, 14, 10],
            depth: 1,
          },
        ];
  const specs = !isSpawn && districtZone.kind === 'expanse' ? rawSpecs.slice(0, 1) : rawSpecs;

  for (let i = 0; i < specs.length; i++) {
    const spec = specs[i]!;
    // Clamp floating monolith altitude cleanly above local mountain peaks
    const terrainY = evalBaseTerrainHeight(spec.pos[0], spec.pos[2], seed);
    const safeY = Math.max(spec.pos[1], terrainY + 28 + spec.size[1] * 0.5);
    const pos: [number, number, number] = [spec.pos[0], safeY, spec.pos[2]];

    const geom = buildCenteredLandmarkGeometry((b) => {
      b.addMengerMonolith({
        center: [0, 0, 0],
        size: spec.size,
        depth: spec.depth,
        style: MENGER_OUTER_STYLE,
        innerStyle: MENGER_INNER_STYLE,
      });
    });

    const node = ctx.addStructuralNode(
      `menger_node_${i}`,
      'monolith',
      boxFromCenter(pos, [spec.size[0] * 0.55, spec.size[1] * 0.55, spec.size[2] * 0.55]),
    );

    const tiltX = rng.range(-0.28, 0.28);
    const tiltZ = rng.range(-0.28, 0.28);
    const id = `menger_${sx}_${sz}_${i}`;
    ctx.addAnimatedLandmark({
      id,
      geometry: geom,
      basePosition: pos,
      baseRotation: [tiltX, rng.range(0, Math.PI * 2), tiltZ],
      spinSpeed: [0.025 * (i % 2 === 0 ? 1 : -1), 0.11 + i * 0.03, 0.02],
      bobAmplitude: 1.6 + i * 0.35,
      bobFrequency: 0.55 + i * 0.14,
      bobPhase: rng.range(0, Math.PI * 2),
      hitRadius: Math.max(spec.size[0], spec.size[1], spec.size[2]) * 0.65,
      nodeId: node.id,
      maxHp: 65,
      baseColor: MENGER_OUTER_STYLE.baseColor,
      glowColor: MENGER_OUTER_STYLE.glowColor,
    });
  }
}

export const origamiReachBiome: BiomeGenerator = {
  id: 'origamiReach',
  displayName: 'Origami & Fractal Reach',
  subtitle: 'Sculpted Obsidian Ridges, Crystal Outcrops & Recursive Monoliths',
  atmosphere: ORIGAMI_REACH_ATMOSPHERE,
  generateSector(ctx: SectorGenContext): void {
    emitGroundedOrigamiOutcrops(ctx);
    emitHeroObsidianSpires(ctx);
    emitGroundedTerracePlates(ctx);
    emitCanyonArches(ctx);
    emitFloatingMengerMonoliths(ctx);
  },
};
