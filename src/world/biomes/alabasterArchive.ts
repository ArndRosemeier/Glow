import {
  PALETTE_BASE,
  PALETTE_GLOW,
  createSurfaceStyle,
} from '../../geometry/index.ts';
import type { BiomeAtmosphereParams } from '../../render/index.ts';
import { computeZoneSlotBudget } from '../districtZoning.ts';
import { getHighwayClearance } from '../highwayNetwork.ts';
import {
  ABYSS_Y,
  type BiomeGenerator,
  type SectorGenContext,
} from '../sectorTypes.ts';
import { evalBaseTerrainHeight } from '../terrainBase.ts';
import {
  addDestructibleArch,
  addDestructibleTieredSpire,
  addFracturedPlaza,
  boxFromCenter,
  buildCenteredLandmarkGeometry,
  sampleSiteFootprintGround,
} from './biomeHelpers.ts';

export const ALABASTER_ARCHIVE_ATMOSPHERE: BiomeAtmosphereParams = {
  keyDir: [0.55, 0.72, -0.42],
  keyColor: 0xfff0d4,
  keyIntensity: 1.44,
  skyColor: 0x9aaad0,
  hemiIntensity: 0.58,
  zenithColor: 0x18223d,
  midSkyColor: 0x415278,
  horizonColor: 0xa6b2d0,
  fogColor: 0x919ebe,
  fogDensity: 0.0019,
  fogHeightFalloff: 0.009,
  abyssColor: 0xe69f24,
  abyssPrimaryColor: 0xffbe3b,
  abyssSecondaryColor: 0x7a38f0,
  abyssY: ABYSS_Y,
  abyssGlowIntensity: 0.65,
  auroraColor: 0xc298ff,
  auroraIntensity: 0.34,
  bloomStrength: 0.3,
  bloomThreshold: 1.24,
  bloomRadius: 0.28,
};

const ALABASTER_GOLD_STYLE = createSurfaceStyle({
  baseColor: [0.76, 0.78, 0.84],
  glowColor: PALETTE_GLOW.gold,
  circuitDensity: 0.58,
  emissiveStrength: 0.72,
  roughness: 0.24,
  edgeWidth: 0.9,
});

const SILVER_VIOLET_STYLE = createSurfaceStyle({
  baseColor: [0.14, 0.16, 0.22],
  glowColor: PALETTE_GLOW.violet,
  circuitDensity: 0.54,
  emissiveStrength: 0.85,
  roughness: 0.16,
  edgeWidth: 0.95,
});

const MIRROR_PLAZA_STYLE = createSurfaceStyle({
  baseColor: PALETTE_BASE.deepVoid,
  glowColor: PALETTE_GLOW.gold,
  circuitDensity: 0.42,
  emissiveStrength: 0.78,
  roughness: 0.07,
  edgeWidth: 0.9,
});

const PLAZA_UNDER_VIOLET_STYLE = createSurfaceStyle({
  baseColor: PALETTE_BASE.deepVoid,
  glowColor: PALETTE_GLOW.violet,
  circuitDensity: 0.45,
  emissiveStrength: 1.45,
  roughness: 0.2,
  edgeWidth: 1.15,
});

const GOLD_RING_STYLE = createSurfaceStyle({
  baseColor: [0.78, 0.79, 0.84],
  glowColor: PALETTE_GLOW.gold,
  circuitDensity: 0.45,
  emissiveStrength: 1.55,
  roughness: 0.14,
  edgeWidth: 1.2,
});

const VIOLET_RING_ACCENT_STYLE = createSurfaceStyle({
  baseColor: PALETTE_BASE.obsidian,
  glowColor: PALETTE_GLOW.violet,
  circuitDensity: 0.5,
  emissiveStrength: 1.65,
  roughness: 0.12,
  edgeWidth: 1.2,
});

function emitTieredAlabasterMonoliths(ctx: SectorGenContext): void {
  const { originX, originZ, rng, seed, districtZone } = ctx;
  const slots: ReadonlyArray<readonly [number, number]> = [
    [-54, -52],
    [54, -52],
    [-54, 52],
    [54, 52],
    [-46, 0],
    [46, 0],
    [0, -56],
    [0, 56],
  ];
  const slotLimit = computeZoneSlotBudget(slots.length, districtZone, 1);

  for (let i = 0; i < slotLimit; i++) {
    const [ox, oz] = slots[i]!;
    const mx = originX + ox + rng.range(-7, 7);
    const mz = originZ + oz + rng.range(-7, 7);
    const baseRad = rng.range(8.5, 13.5);

    if (getHighwayClearance(mx, mz, seed) < baseRad + 5.5) continue;
    if (ctx.isInsideMegastructure(mx, mz, baseRad + 3.0)) continue;
    if (ctx.isInsideTunnel(mx, mz, baseRad + 4.0)) continue;
    if (ctx.isInsideCenterpiece(mx, mz, baseRad + 4.0)) continue;

    const fp = sampleSiteFootprintGround(mx, mz, baseRad, seed);
    if (!fp || fp.minNormalY < 0.72) continue;

    const groundY = fp.centerY;
    const sides = rng.chance(0.5) ? 6 : 8;
    const baseY = fp.minY - 5.0;
    const heightScale = districtZone.kind === 'megacity' ? 1.15 : 1.0;
    const h0 = rng.range(18, 28) * heightScale + fp.relief;
    const h1 = rng.range(16, 26) * heightScale;
    const h2 = rng.range(16, 26) * heightScale;
    const r0Top = baseRad * 0.76;
    const r1Bot = r0Top * 0.88;
    const r1Top = r1Bot * 0.76;
    const r2Bot = r1Top * 0.88;
    const r2Top = r2Bot * 0.58;

    const parcel = ctx.addParcel(
      `archive_terrace_${i}`,
      [mx, groundY, mz],
      [baseRad * 0.7, 2.5, baseRad * 0.7],
      'occupied',
      'alabasterArchive',
    );

    const isOuter = i < 4;
    addDestructibleTieredSpire(ctx, {
      localIdPrefix: `alabaster_monolith_${i}`,
      baseCenter: [mx, baseY, mz],
      sides,
      parcelId: parcel.id,
      tiers: [
        {
          suffix: 't0',
          height: h0,
          bottomRadius: baseRad,
          topRadius: r0Top,
          kind: 'monolith',
          maxHp: isOuter ? 105 : 70,
          style: ALABASTER_GOLD_STYLE,
          capStyle: ALABASTER_GOLD_STYLE,
        },
        {
          suffix: 't1',
          height: h1,
          bottomRadius: r1Bot,
          topRadius: r1Top,
          kind: 'monolith',
          maxHp: isOuter ? 80 : 55,
          style: SILVER_VIOLET_STYLE,
          capStyle: ALABASTER_GOLD_STYLE,
        },
        {
          suffix: 't2',
          height: h2,
          bottomRadius: r2Bot,
          topRadius: r2Top,
          kind: 'monolith',
          maxHp: isOuter ? 60 : 45,
          style: ALABASTER_GOLD_STYLE,
          capStyle: ALABASTER_GOLD_STYLE,
          crownDiamond: {
            radius: Math.max(3.2, r2Top * 0.65),
            offsetY: 7.5,
            style: SILVER_VIOLET_STYLE,
          },
        },
      ],
    });
  }
}

function emitReflectiveSanctuaryPlazas(ctx: SectorGenContext): void {
  const { originX, originZ, rng, seed, districtZone } = ctx;
  const plazaSpots: ReadonlyArray<readonly [number, number]> = [
    [-34, -34],
    [34, 34],
    [34, -34],
    [-34, 34],
  ];
  const plazaLimit = computeZoneSlotBudget(plazaSpots.length, districtZone, 1);

  for (let i = 0; i < plazaLimit; i++) {
    const [ox, oz] = plazaSpots[i]!;
    const px = originX + ox + rng.range(-3, 3);
    const pz = originZ + oz + rng.range(-3, 3);
    const radius = 16 + rng.range(0, 4);

    if (getHighwayClearance(px, pz, seed) < radius + 3.5) continue;
    if (ctx.isInsideMegastructure(px, pz, radius + 2.0)) continue;
    if (ctx.isInsideTunnel(px, pz, radius + 3.0)) continue;
    if (ctx.isInsideCenterpiece(px, pz, radius + 3.0)) continue;

    const fp = sampleSiteFootprintGround(px, pz, radius, seed);
    if (!fp || fp.minNormalY < 0.72 || fp.relief > 7.5) continue;

    const py = fp.maxY + 0.65 + rng.range(0, 0.45);
    const plazaNode = addFracturedPlaza(ctx, {
      center: [px, py, pz],
      radius,
      segments: 6,
      thickness: 1.8,
      fractureGap: 0.34,
      tiltMax: 0.12,
      topStyle: MIRROR_PLAZA_STYLE,
      underStyle: PLAZA_UNDER_VIOLET_STYLE,
      biomeId: 'alabasterArchive',
      localId: `mirror_court_${i}`,
      parcelState: i === 0 ? 'anchor' : 'cleared',
    });

    if (i % 2 === 0) {
      addDestructibleArch(ctx, {
        localId: `archive_arch_${i}`,
        center: [px, py - 0.5, pz],
        span: radius * 1.45,
        height: 22 + rng.range(0, 8),
        depth: 3.2,
        ringWidth: 2.4,
        segments: 12,
        pointed: 0.22,
        yaw: i === 0 ? Math.PI * 0.25 : -Math.PI * 0.25,
        style: ALABASTER_GOLD_STYLE,
        innerStyle: SILVER_VIOLET_STYLE,
        maxHp: 60,
        supportParentId: plazaNode.id,
      });
    }

    // Grounded ceramic retaining plinth seating the mirror court deep into hillside terrain
    const plinthBaseY = fp.minY - 5.5;
    ctx.builder.addTaperedPrism({
      baseCenter: [px, plinthBaseY, pz],
      height: Math.max(3.0, py - 1.4 - plinthBaseY),
      bottomRadius: radius * 0.78,
      topRadius: radius * 0.64,
      sides: 6,
      capTop: false,
      capBottom: false,
      style: ALABASTER_GOLD_STYLE,
    });
  }
}

function emitInterlockingGoldenRings(ctx: SectorGenContext): void {
  const { sx, sz, originX, originZ, rng, seed } = ctx;
  const isHeroSector =
    (sx === 2 && sz === 0) ||
    (sx === 1 && sz === 1) ||
    (Math.abs(sx * 7 + sz * 3) % 3 === 0);
  if (!isHeroSector) return;

  const ringX = originX + rng.range(-10, 10);
  const ringZ = originZ + rng.range(-10, 10);
  const baseRingY = 88 + rng.range(-6, 14);
  const outerRadius = sx === 2 && sz === 0 ? 40 : rng.range(30, 38);
  const innerRadius = outerRadius * 0.72;
  const terrainY = evalBaseTerrainHeight(ringX, ringZ, seed);
  const centerPos: [number, number, number] = [
    ringX,
    Math.max(baseRingY, terrainY + outerRadius + 30),
    ringZ,
  ];

  // Outer colossal golden truss ring
  const outerGeom = buildCenteredLandmarkGeometry((b) => {
    b.addRingTruss({
      center: [0, 0, 0],
      radius: outerRadius,
      tubeWidth: 3.2,
      tubeDepth: 2.4,
      segments: 28,
      spokes: 4,
      style: GOLD_RING_STYLE,
      accentStyle: VIOLET_RING_ACCENT_STYLE,
    });
  });

  const outerNode = ctx.addStructuralNode(
    'archive_outer_ring',
    'monolith',
    boxFromCenter(centerPos, [outerRadius, outerRadius, outerRadius]),
  );

  ctx.addAnimatedLandmark({
    id: `archive_outer_ring_${sx}_${sz}`,
    geometry: outerGeom,
    basePosition: centerPos,
    baseRotation: [0.48, 0.3, 0.2],
    spinSpeed: [0.025, 0.07, 0.035],
    bobAmplitude: 1.8,
    bobFrequency: 0.32,
    bobPhase: 0,
    hitRadius: outerRadius * 1.05,
    nodeId: outerNode.id,
    maxHp: 95,
    baseColor: GOLD_RING_STYLE.baseColor,
    glowColor: GOLD_RING_STYLE.glowColor,
  });

  // Interlocking counter-rotating inner golden-violet truss ring
  const innerGeom = buildCenteredLandmarkGeometry((b) => {
    b.addRingTruss({
      center: [0, 0, 0],
      radius: innerRadius,
      tubeWidth: 2.4,
      tubeDepth: 2.0,
      segments: 24,
      spokes: 3,
      style: VIOLET_RING_ACCENT_STYLE,
      accentStyle: GOLD_RING_STYLE,
    });
  });

  const innerNode = ctx.addStructuralNode(
    'archive_inner_ring',
    'monolith',
    boxFromCenter(centerPos, [innerRadius, innerRadius, innerRadius]),
  );

  ctx.addAnimatedLandmark({
    id: `archive_inner_ring_${sx}_${sz}`,
    geometry: innerGeom,
    basePosition: centerPos,
    baseRotation: [-0.62, 1.1, -0.35],
    spinSpeed: [-0.04, -0.095, 0.05],
    bobAmplitude: 1.8,
    bobFrequency: 0.32,
    bobPhase: 0,
    hitRadius: innerRadius * 1.05,
    nodeId: innerNode.id,
    maxHp: 80,
    baseColor: VIOLET_RING_ACCENT_STYLE.baseColor,
    glowColor: VIOLET_RING_ACCENT_STYLE.glowColor,
  });
}

export const alabasterArchiveBiome: BiomeGenerator = {
  id: 'alabasterArchive',
  displayName: 'Alabaster Archive',
  subtitle: 'Luminous Ceramic Sanctuary, Mirror Courts & Golden Orbital Rings',
  atmosphere: ALABASTER_ARCHIVE_ATMOSPHERE,
  generateSector(ctx: SectorGenContext): void {
    emitTieredAlabasterMonoliths(ctx);
    emitReflectiveSanctuaryPlazas(ctx);
    emitInterlockingGoldenRings(ctx);
  },
};
