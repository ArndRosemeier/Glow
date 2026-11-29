import {
  PALETTE_BASE,
  PALETTE_GLOW,
  createSurfaceStyle,
  type Vec3,
} from '../../geometry/index.ts';
import type { BiomeAtmosphereParams } from '../../render/index.ts';
import { getHighwayClearance } from '../highwayNetwork.ts';
import {
  ABYSS_Y,
  type BiomeGenerator,
  type SectorGenContext,
} from '../sectorTypes.ts';
import {
  addDestructibleTieredSpire,
  addFracturedTriPlate,
  boxFromCenter,
  buildCenteredLandmarkGeometry,
  sampleGroundedElevation,
} from './biomeHelpers.ts';

export const OVERCLOCK_FORGE_ATMOSPHERE: BiomeAtmosphereParams = {
  keyDir: [-0.52, 0.7, 0.48],
  keyColor: 0xffb368,
  keyIntensity: 1.56,
  skyColor: 0x4a1a12,
  hemiIntensity: 0.42,
  zenithColor: 0x0c0406,
  midSkyColor: 0x2a0c0a,
  horizonColor: 0x6b2212,
  fogColor: 0x240b07,
  fogDensity: 0.0023,
  fogHeightFalloff: 0.011,
  abyssColor: 0xff4508,
  abyssPrimaryColor: 0xff620a,
  abyssSecondaryColor: 0xd9142a,
  abyssY: ABYSS_Y,
  abyssGlowIntensity: 0.92,
  auroraColor: 0xff5a18,
  auroraIntensity: 0.56,
  bloomStrength: 0.38,
  bloomThreshold: 1.14,
  bloomRadius: 0.33,
};

const FORGE_CHARCOAL_STYLE = createSurfaceStyle({
  baseColor: PALETTE_BASE.charcoal,
  glowColor: PALETTE_GLOW.amber,
  circuitDensity: 0.55,
  emissiveStrength: 0.78,
  roughness: 0.2,
  edgeWidth: 0.95,
});

const FORGE_MOLTEN_STYLE = createSurfaceStyle({
  baseColor: PALETTE_BASE.obsidian,
  glowColor: PALETTE_GLOW.hotOrange,
  circuitDensity: 0.62,
  emissiveStrength: 1.65,
  roughness: 0.15,
  edgeWidth: 1.2,
});

const SLAB_TOP_STYLE = createSurfaceStyle({
  baseColor: PALETTE_BASE.charcoal,
  glowColor: PALETTE_GLOW.amber,
  circuitDensity: 0.48,
  emissiveStrength: 0.68,
  roughness: 0.16,
  edgeWidth: 0.9,
});

const CONDUIT_STYLE = createSurfaceStyle({
  baseColor: PALETTE_BASE.deepVoid,
  glowColor: PALETTE_GLOW.hotOrange,
  circuitDensity: 0.68,
  emissiveStrength: 2.1,
  roughness: 0.14,
  edgeWidth: 1.3,
});

const DIAMOND_PYLON_STYLE = createSurfaceStyle({
  baseColor: PALETTE_BASE.obsidian,
  glowColor: PALETTE_GLOW.amber,
  circuitDensity: 0.52,
  emissiveStrength: 1.75,
  roughness: 0.1,
  edgeWidth: 1.25,
});

function emitSplitSpiresAndMonoliths(ctx: SectorGenContext): void {
  const { originX, originZ, rng, seed } = ctx;
  const clusterOffsets: ReadonlyArray<readonly [number, number]> = [
    [-56, -50],
    [56, -50],
    [-56, 50],
    [56, 50],
    [-44, 0],
    [44, 0],
    [0, -56],
    [0, 56],
  ];

  for (let i = 0; i < clusterOffsets.length; i++) {
    const [ox, oz] = clusterOffsets[i]!;
    const cx = originX + ox + rng.range(-8, 8);
    const cz = originZ + oz + rng.range(-8, 8);
    if (getHighwayClearance(cx, cz, seed) < 15) continue;

    const groundY = sampleGroundedElevation(cx, cz, seed);
    if (groundY === null) continue;

    const baseY = groundY - 6.0;
    const mainH = rng.range(46, 86);
    const rad = rng.range(5.5, 9.0);
    const splitAngle = rng.range(0, Math.PI * 2);
    const sx = Math.cos(splitAngle);
    const sz = Math.sin(splitAngle);

    const parcel = ctx.addParcel(
      `forge_zone_${i}`,
      [cx, groundY, cz],
      [11, 4, 11],
      'occupied',
      'overclockForge',
    );

    if (i >= 4) {
      const hBase = Math.max(18, mainH * 0.34);
      const remH = Math.max(22, mainH - hBase);
      const hMid = remH * 0.55;
      const hCrown = remH - hMid;
      addDestructibleTieredSpire(ctx, {
        localIdPrefix: `forge_split_spire_${i}`,
        baseCenter: [cx, baseY, cz],
        sides: 4,
        phaseAngle: splitAngle + Math.PI * 0.25,
        parcelId: parcel.id,
        tiers: [
          {
            suffix: 'base',
            height: hBase,
            bottomRadius: [rad * 1.15, rad * 0.85],
            topRadius: [rad * 0.9, rad * 0.68],
            kind: 'monolith',
            maxHp: 70,
            style: FORGE_CHARCOAL_STYLE,
            capStyle: CONDUIT_STYLE,
          },
          {
            suffix: 'mid',
            height: hMid,
            bottomRadius: [rad * 0.86, rad * 0.64],
            topRadius: [rad * 0.52, rad * 0.42],
            kind: 'monolith',
            maxHp: 55,
            style: FORGE_MOLTEN_STYLE,
            capStyle: CONDUIT_STYLE,
            lean: [sx * 2.5, sz * 2.5],
          },
          {
            suffix: 'crown',
            height: hCrown,
            bottomRadius: [rad * 0.5, rad * 0.4],
            topRadius: 0,
            kind: 'pylon',
            maxHp: 40,
            style: CONDUIT_STYLE,
            lean: [sx * 3.5, sz * 3.5],
          },
        ],
      });
    } else {
      for (const dir of [-1, 1] as const) {
        const spX = cx + sx * dir * 3.8;
        const spZ = cz + sz * dir * 3.8;
        const h = mainH * (dir === 1 ? 1.0 : rng.range(0.72, 0.92));
        const lean = rng.range(6.0, 12.0);

        ctx.builder.addTaperedPrism({
          baseCenter: [spX, baseY, spZ],
          height: h,
          bottomRadius: [rad, rad * 0.68],
          topRadius: 0,
          sides: 4,
          phaseAngle: splitAngle + Math.PI * 0.25,
          topOffset: [sx * dir * lean, 0, sz * dir * lean],
          capBottom: false,
          style: dir === 1 ? FORGE_CHARCOAL_STYLE : FORGE_MOLTEN_STYLE,
        });
      }

      const coreH = mainH * 0.62;
      ctx.builder.addBox({
        center: [cx, baseY + coreH * 0.5, cz],
        size: [3.2, coreH, 3.2],
        rotation: [0, splitAngle, 0],
        style: CONDUIT_STYLE,
        skipFaces: ['-y'],
      });

      ctx.addStructuralNode(
        `forge_split_spire_${i}`,
        'monolith',
        boxFromCenter([cx, baseY + mainH * 0.5, cz], [rad + 10, mainH * 0.5, rad + 10]),
      );
    }
  }
}

function emitSuspendedSlabsAndConduits(ctx: SectorGenContext): void {
  const { originX, originZ, rng, seed } = ctx;
  const slabPositions: ReadonlyArray<readonly [number, number]> = [
    [-34, -30],
    [34, -28],
    [-32, 32],
    [32, 30],
    [-58, -14],
    [58, 16],
  ];

  // Overhead industrial molten-orange power conduits spanning high above the forge valley
  const centerGround = sampleGroundedElevation(originX, originZ, seed) ?? 6.0;
  const conduitY = centerGround + 24.0;
  ctx.builder.addTrussSpan({
    start: [originX - 68, conduitY, originZ - 32],
    end: [originX + 68, conduitY, originZ - 32],
    width: 4.5,
    height: 3.6,
    segments: 8,
    crossSection: 'box',
    strutThickness: 0.45,
    includeDeck: false,
    style: CONDUIT_STYLE,
  });
  ctx.builder.addTrussSpan({
    start: [originX - 68, conduitY + 3.0, originZ + 32],
    end: [originX + 68, conduitY + 3.0, originZ + 32],
    width: 4.5,
    height: 3.6,
    segments: 8,
    crossSection: 'box',
    strutThickness: 0.45,
    includeDeck: false,
    style: CONDUIT_STYLE,
  });

  const conduitNode = ctx.addStructuralNode(
    'molten_conduits',
    'truss',
    boxFromCenter([originX, conduitY + 1.5, originZ], [68, 4.5, 36]),
  );

  for (let i = 0; i < slabPositions.length; i++) {
    const [ox, oz] = slabPositions[i]!;
    const cx = originX + ox + rng.range(-4, 4);
    const cz = originZ + oz + rng.range(-4, 4);

    if (getHighwayClearance(cx, cz, seed) < 14.5) continue;

    const radius = rng.range(11, 15);
    const angle = rng.range(0, Math.PI * 2);
    const x0 = cx + Math.cos(angle) * radius;
    const z0 = cz - Math.sin(angle) * radius;
    const x1 = cx + Math.cos(angle + 2.15) * radius;
    const z1 = cz - Math.sin(angle + 2.15) * radius;
    const x2 = cx + Math.cos(angle + 4.25) * radius;
    const z2 = cz - Math.sin(angle + 4.25) * radius;

    const gC = sampleGroundedElevation(cx, cz, seed);
    const g0 = sampleGroundedElevation(x0, z0, seed);
    const g1 = sampleGroundedElevation(x1, z1, seed);
    const g2 = sampleGroundedElevation(x2, z2, seed);
    const grounds = [gC, g0, g1, g2].filter((v): v is number => v !== null);
    if (grounds.length === 0) continue;

    const cy = Math.max(...grounds) + 0.72 + rng.range(0, 0.55);
    const p0: Vec3 = [x0, cy + rng.range(-0.2, 0.25), z0];
    const p1: Vec3 = [x1, cy + rng.range(-0.2, 0.25), z1];
    const p2: Vec3 = [x2, cy + rng.range(-0.2, 0.25), z2];

    const parcel = ctx.addParcel(
      `forge_pad_${i}`,
      [cx, cy, cz],
      [radius * 0.65, 2.5, radius * 0.65],
      i % 2 === 0 ? 'anchor' : 'cleared',
      'overclockForge',
    );

    addFracturedTriPlate(ctx, {
      p0,
      p1,
      p2,
      thickness: 1.9,
      topStyle: SLAB_TOP_STYLE,
      underStyle: FORGE_MOLTEN_STYLE,
      biomeId: 'overclockForge',
      surfaceType: 'plate',
      nodeId: `forge_slab_${i}`,
      supportParentId: conduitNode.id,
      destructible: true,
      maxHp: 35,
      parcelId: parcel.id,
    });
  }
}

function emitFloatingDiamondPylons(ctx: SectorGenContext): void {
  const { sx, sz, originX, originZ, rng, seed } = ctx;
  const pylonCoords: ReadonlyArray<readonly [number, number, number]> = [
    [-34, 34, -30],
    [34, 42, 30],
    [0, 56, -42],
  ];

  for (let i = 0; i < pylonCoords.length; i++) {
    const [ox, py, oz] = pylonCoords[i]!;
    const px = originX + ox + rng.range(-5, 5);
    const pz = originZ + oz + rng.range(-5, 5);
    if (py < 30 && getHighwayClearance(px, pz, seed) < 10) continue;

    const radius = i === 2 ? 9.5 : rng.range(6.2, 8.5);
    const geom = buildCenteredLandmarkGeometry((b) => {
      b.addPolyhedron({
        center: [0, 0, 0],
        radius,
        kind: 'diamond',
        scale: [0.85, 1.35, 0.85],
        style: DIAMOND_PYLON_STYLE,
      });
      b.addRingTruss({
        center: [0, 0, 0],
        radius: radius * 1.45,
        tubeWidth: 1.2,
        tubeDepth: 1.0,
        segments: 16,
        rotation: [Math.PI * 0.5, 0, 0],
        style: FORGE_CHARCOAL_STYLE,
        accentStyle: CONDUIT_STYLE,
      });
    });

    const node = ctx.addStructuralNode(
      `diamond_pylon_${i}`,
      'pylon',
      boxFromCenter([px, py, pz], [radius * 1.3, radius * 2.1, radius * 1.3]),
    );

    ctx.addAnimatedLandmark({
      id: `forge_pylon_${sx}_${sz}_${i}`,
      geometry: geom,
      basePosition: [px, py, pz],
      baseRotation: [0.12 * (i - 1), rng.range(0, Math.PI * 2), 0.08],
      spinSpeed: [0, 0.24 * (i % 2 === 0 ? 1 : -1), 0.03],
      bobAmplitude: 2.1,
      bobFrequency: 0.85 + i * 0.15,
      bobPhase: rng.range(0, Math.PI * 2),
      hitRadius: radius * 1.5,
      nodeId: node.id,
      maxHp: 55,
      baseColor: DIAMOND_PYLON_STYLE.baseColor,
      glowColor: DIAMOND_PYLON_STYLE.glowColor,
    });
  }
}

export const overclockForgeBiome: BiomeGenerator = {
  id: 'overclockForge',
  displayName: 'Overclock Forge',
  subtitle: 'Split Charcoal Spires, Molten Conduits & Energy Pylons',
  atmosphere: OVERCLOCK_FORGE_ATMOSPHERE,
  generateSector(ctx: SectorGenContext): void {
    emitSplitSpiresAndMonoliths(ctx);
    emitSuspendedSlabsAndConduits(ctx);
    emitFloatingDiamondPylons(ctx);
  },
};
