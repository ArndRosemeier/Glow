import {
  PALETTE_BASE,
  PALETTE_GLOW,
  createSurfaceStyle,
  type Vec3,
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
  addDestructibleTieredSpire,
  addFracturedTriPlate,
  boxFromCenter,
  buildCenteredLandmarkGeometry,
  sampleGroundedElevation,
  sampleSiteFootprintGround,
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
  const { originX, originZ, rng, seed, districtZone } = ctx;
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
  const clusterLimit = computeZoneSlotBudget(clusterOffsets.length, districtZone, 1);

  for (let i = 0; i < clusterLimit; i++) {
    const [ox, oz] = clusterOffsets[i]!;
    const cx = originX + ox + rng.range(-8, 8);
    const cz = originZ + oz + rng.range(-8, 8);
    if (getHighwayClearance(cx, cz, seed) < 15) continue;
    if (ctx.isInsideMegastructure(cx, cz, 10.5)) continue;
    if (ctx.isInsideTunnel(cx, cz, 10.5)) continue;
    if (ctx.isInsideCenterpiece(cx, cz, 10.5)) continue;

    const fp = sampleSiteFootprintGround(cx, cz, 9.5, seed);
    if (!fp || fp.minNormalY < 0.72) continue;

    const groundY = fp.centerY;
    const baseY = fp.minY - 5.0;
    const heightScale = districtZone.kind === 'megacity' ? 1.15 : 1.0;
    const mainH = rng.range(46, 86) * heightScale + fp.relief;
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
      const spireIds: string[] = [];
      for (const dir of [-1, 1] as const) {
        const spX = cx + sx * dir * 3.8;
        const spZ = cz + sz * dir * 3.8;
        const h = mainH * (dir === 1 ? 1.0 : rng.range(0.72, 0.92));
        const lean = rng.range(6.0, 12.0);
        const leanX = sx * dir * lean;
        const leanZ = sz * dir * lean;
        const style = dir === 1 ? FORGE_CHARCOAL_STYLE : FORGE_MOLTEN_STYLE;
        const halfH = h * 0.5;

        const geom = buildCenteredLandmarkGeometry((b) => {
          b.addTaperedPrism({
            baseCenter: [-leanX * 0.5, -halfH, -leanZ * 0.5],
            height: h,
            bottomRadius: [rad, rad * 0.68],
            topRadius: 0,
            sides: 4,
            phaseAngle: splitAngle + Math.PI * 0.25,
            topOffset: [leanX, 0, leanZ],
            capBottom: true,
            style,
          });
        });

        const worldPos: [number, number, number] = [
          spX + leanX * 0.5,
          baseY + halfH,
          spZ + leanZ * 0.5,
        ];
        const part = ctx.addDestructiblePart({
          localId: `forge_split_spire_${i}_${dir === 1 ? 'pos' : 'neg'}`,
          kind: 'monolith',
          geometry: geom,
          position: worldPos,
          bounds: boxFromCenter(worldPos, [
            rad + Math.abs(leanX) * 0.5,
            halfH,
            rad + Math.abs(leanZ) * 0.5,
          ]),
          maxHp: dir === 1 ? 105 : 90,
          parcelId: parcel.id,
          baseColor: style.baseColor,
          glowColor: style.glowColor,
        });
        spireIds.push(part.id);
      }

      const coreH = mainH * 0.62;
      const corePos: [number, number, number] = [cx, baseY + coreH * 0.5, cz];
      const coreGeom = buildCenteredLandmarkGeometry((b) => {
        b.addBox({
          center: [0, 0, 0],
          size: [3.2, coreH, 3.2],
          rotation: [0, splitAngle, 0],
          style: CONDUIT_STYLE,
        });
      });

      ctx.addDestructiblePart({
        localId: `forge_split_spire_${i}_core`,
        kind: 'pylon',
        geometry: coreGeom,
        position: corePos,
        bounds: boxFromCenter(corePos, [2.4, coreH * 0.5, 2.4]),
        maxHp: 80,
        supportParentIds: spireIds,
        minSupportsRequired: 1,
        parcelId: parcel.id,
        baseColor: CONDUIT_STYLE.baseColor,
        glowColor: CONDUIT_STYLE.glowColor,
      });
    }
  }
}

function emitSuspendedSlabsAndConduits(ctx: SectorGenContext): void {
  const { originX, originZ, rng, seed, districtZone } = ctx;
  if (districtZone.kind === 'expanse') return;
  const slabPositions: ReadonlyArray<readonly [number, number]> = [
    [-34, -30],
    [34, -28],
    [-32, 32],
    [32, 30],
    [-58, -14],
    [58, 16],
  ];

  // Overhead industrial molten-orange power conduits clamped safely above local peaks along span
  const maxTerrainAlong = (cz: number): number => {
    let hi = evalBaseTerrainHeight(originX, cz, seed);
    for (const dx of [-64, -32, 32, 64]) {
      const h = evalBaseTerrainHeight(originX + dx, cz, seed);
      if (h > hi) hi = h;
    }
    return hi;
  };
  const tunnelLift = ctx.tunnels.length > 0 ? 58.0 : 28.0;
  const northConduitY = maxTerrainAlong(originZ - 32) + tunnelLift;
  const southConduitY = maxTerrainAlong(originZ + 32) + tunnelLift + 3.0;
  const northConduitPos: [number, number, number] = [originX, northConduitY, originZ - 32];
  const southConduitPos: [number, number, number] = [originX, southConduitY, originZ + 32];

  const buildConduitGeom = () =>
    buildCenteredLandmarkGeometry((b) => {
      b.addTrussSpan({
        start: [-68, 0, 0],
        end: [68, 0, 0],
        width: 4.5,
        height: 3.6,
        segments: 8,
        crossSection: 'box',
        strutThickness: 0.45,
        includeDeck: false,
        style: CONDUIT_STYLE,
      });
    });

  const northConduit = ctx.addDestructiblePart({
    localId: 'molten_conduit_north',
    kind: 'truss',
    geometry: buildConduitGeom(),
    position: northConduitPos,
    bounds: boxFromCenter(northConduitPos, [68, 2.4, 2.6]),
    maxHp: 90,
    baseColor: CONDUIT_STYLE.baseColor,
    glowColor: CONDUIT_STYLE.glowColor,
  });

  const southConduit = ctx.addDestructiblePart({
    localId: 'molten_conduit_south',
    kind: 'truss',
    geometry: buildConduitGeom(),
    position: southConduitPos,
    bounds: boxFromCenter(southConduitPos, [68, 2.4, 2.6]),
    maxHp: 90,
    baseColor: CONDUIT_STYLE.baseColor,
    glowColor: CONDUIT_STYLE.glowColor,
  });

  const slabLimit = computeZoneSlotBudget(slabPositions.length, districtZone, 1);
  for (let i = 0; i < slabLimit; i++) {
    const [ox, oz] = slabPositions[i]!;
    const cx = originX + ox + rng.range(-4, 4);
    const cz = originZ + oz + rng.range(-4, 4);

    if (getHighwayClearance(cx, cz, seed) < 14.5) continue;
    if (ctx.isInsideMegastructure(cx, cz, 8.0)) continue;
    if (ctx.isInsideTunnel(cx, cz, 8.0)) continue;
    if (ctx.isInsideCenterpiece(cx, cz, 8.0)) continue;

    const radius = rng.range(11, 15);
    const fp = sampleSiteFootprintGround(cx, cz, radius * 0.85, seed);
    if (!fp || fp.minNormalY < 0.72 || fp.relief > 6.8) continue;

    const angle = rng.range(0, Math.PI * 2);
    const x0 = cx + Math.cos(angle) * radius;
    const z0 = cz - Math.sin(angle) * radius;
    const x1 = cx + Math.cos(angle + 2.15) * radius;
    const z1 = cz - Math.sin(angle + 2.15) * radius;
    const x2 = cx + Math.cos(angle + 4.25) * radius;
    const z2 = cz - Math.sin(angle + 4.25) * radius;

    const g0 = sampleGroundedElevation(x0, z0, seed);
    const g1 = sampleGroundedElevation(x1, z1, seed);
    const g2 = sampleGroundedElevation(x2, z2, seed);
    const grounds = [fp.centerY, g0, g1, g2].filter((v): v is number => v !== null);
    if (grounds.length < 4) continue;

    const cy = Math.max(...grounds) + 0.72 + rng.range(0, 0.55);
    const slabThickness = Math.max(2.1, cy - (Math.min(...grounds) - 1.5));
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

    const parentConduitId = cz < originZ ? northConduit.id : southConduit.id;
    addFracturedTriPlate(ctx, {
      p0,
      p1,
      p2,
      thickness: slabThickness,
      topStyle: SLAB_TOP_STYLE,
      underStyle: FORGE_MOLTEN_STYLE,
      biomeId: 'overclockForge',
      surfaceType: 'plate',
      nodeId: `forge_slab_${i}`,
      supportParentId: parentConduitId,
      destructible: true,
      maxHp: 35,
      parcelId: parcel.id,
    });
  }
}

function emitFloatingDiamondPylons(ctx: SectorGenContext): void {
  const { sx, sz, originX, originZ, rng, seed, districtZone } = ctx;
  const pylonCoords: ReadonlyArray<readonly [number, number, number]> = [
    [-34, 34, -30],
    [34, 42, 30],
    [0, 56, -42],
  ];
  const pylonLimit = districtZone.kind === 'expanse' ? 1 : pylonCoords.length;

  for (let i = 0; i < pylonLimit; i++) {
    const [ox, basePy, oz] = pylonCoords[i]!;
    const px = originX + ox + rng.range(-5, 5);
    const pz = originZ + oz + rng.range(-5, 5);
    const radius = i === 2 ? 9.5 : rng.range(6.2, 8.5);
    const terrainY = evalBaseTerrainHeight(px, pz, seed);
    const py = Math.max(basePy, terrainY + radius * 1.6 + 26);
    if (py < 30 && getHighwayClearance(px, pz, seed) < 10) continue;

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
