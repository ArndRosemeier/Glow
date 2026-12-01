import {
  PALETTE_BASE,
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
  addDestructibleTieredSpire,
  addFracturedPlaza,
  boxFromCenter,
  buildCenteredLandmarkGeometry,
  sampleSiteFootprintGround,
} from './biomeHelpers.ts';

export const LATTICE_ATMOSPHERE: BiomeAtmosphereParams = {
  keyDir: [0.35, 0.82, 0.44],
  keyColor: 0xdcc8ff,
  keyIntensity: 1.54,
  skyColor: 0x26104c,
  hemiIntensity: 0.4,
  zenithColor: 0x050210,
  midSkyColor: 0x170933,
  horizonColor: 0x431468,
  fogColor: 0x110624,
  fogDensity: 0.0022,
  fogHeightFalloff: 0.011,
  abyssColor: 0xff1e96,
  abyssPrimaryColor: 0xff1e96,
  abyssSecondaryColor: 0x1c7cff,
  abyssY: ABYSS_Y,
  abyssGlowIntensity: 0.86,
  auroraColor: 0xe632ff,
  auroraIntensity: 0.56,
  bloomStrength: 0.36,
  bloomThreshold: 1.15,
  bloomRadius: 0.32,
};

const OBSIDIAN_VIOLET_BASE = [0.045, 0.032, 0.088] as const;
const TITANIUM_VIOLET_BASE = [0.095, 0.072, 0.158] as const;
const ELECTRIC_MAGENTA_GLOW = [1.0, 0.14, 0.66] as const;
const COBALT_CYAN_GLOW = [0.12, 0.66, 1.0] as const;

const TOWER_OBSIDIAN_STYLE = createSurfaceStyle({
  baseColor: OBSIDIAN_VIOLET_BASE,
  glowColor: COBALT_CYAN_GLOW,
  circuitDensity: 0.62,
  emissiveStrength: 0.72,
  roughness: 0.13,
  edgeWidth: 0.92,
});

const TOWER_TITANIUM_STYLE = createSurfaceStyle({
  baseColor: TITANIUM_VIOLET_BASE,
  glowColor: ELECTRIC_MAGENTA_GLOW,
  circuitDensity: 0.58,
  emissiveStrength: 0.7,
  roughness: 0.18,
  edgeWidth: 0.9,
});

const TOWER_CROWN_STYLE = createSurfaceStyle({
  baseColor: OBSIDIAN_VIOLET_BASE,
  glowColor: ELECTRIC_MAGENTA_GLOW,
  circuitDensity: 0.65,
  emissiveStrength: 1.52,
  roughness: 0.12,
  edgeWidth: 1.18,
});

const TRUSS_STYLE = createSurfaceStyle({
  baseColor: OBSIDIAN_VIOLET_BASE,
  glowColor: COBALT_CYAN_GLOW,
  circuitDensity: 0.36,
  emissiveStrength: 0.92,
  roughness: 0.16,
  edgeWidth: 0.96,
});

const TRUSS_DECK_STYLE = createSurfaceStyle({
  baseColor: PALETTE_BASE.deepVoid,
  glowColor: ELECTRIC_MAGENTA_GLOW,
  circuitDensity: 0.45,
  emissiveStrength: 0.82,
  roughness: 0.1,
  edgeWidth: 0.92,
});

const PLAZA_TOP_STYLE = createSurfaceStyle({
  baseColor: OBSIDIAN_VIOLET_BASE,
  glowColor: COBALT_CYAN_GLOW,
  circuitDensity: 0.52,
  emissiveStrength: 0.74,
  roughness: 0.1,
  edgeWidth: 0.92,
});

const PLAZA_UNDER_STYLE = createSurfaceStyle({
  baseColor: PALETTE_BASE.deepVoid,
  glowColor: ELECTRIC_MAGENTA_GLOW,
  circuitDensity: 0.42,
  emissiveStrength: 1.52,
  roughness: 0.2,
  edgeWidth: 1.18,
});

const GEODESIC_OUTER_STYLE = createSurfaceStyle({
  baseColor: OBSIDIAN_VIOLET_BASE,
  glowColor: ELECTRIC_MAGENTA_GLOW,
  circuitDensity: 0.5,
  emissiveStrength: 1.62,
  roughness: 0.1,
  edgeWidth: 1.28,
});

const GEODESIC_RING_STYLE = createSurfaceStyle({
  baseColor: TITANIUM_VIOLET_BASE,
  glowColor: COBALT_CYAN_GLOW,
  circuitDensity: 0.45,
  emissiveStrength: 1.52,
  roughness: 0.14,
  edgeWidth: 1.18,
});

interface PlacedTower {
  x: number;
  z: number;
  topY: number;
  radius: number;
  supportNodeId: string;
  destructible: boolean;
}

function emitSkyscrapersAndTrusses(ctx: SectorGenContext): void {
  const { originX, originZ, rng, seed, districtZone } = ctx;
  const towers: PlacedTower[] = [];

  const gridCols = [-58, -24, 24, 58];
  const gridRows = [-54, 0, 54];
  const maxTowers = computeZoneSlotBudget(gridCols.length * gridRows.length, districtZone, 1);
  const heightMult = districtZone.kind === 'megacity' ? 1.16 : districtZone.kind === 'expanse' ? 0.85 : 1.0;

  for (let gx = 0; gx < gridCols.length && towers.length < maxTowers; gx++) {
    for (let gz = 0; gz < gridRows.length && towers.length < maxTowers; gz++) {
      if (districtZone.kind === 'expanse' && (gx + gz) % 3 !== 0) {
        continue;
      }
      const tx = originX + gridCols[gx]! + rng.range(-7, 7);
      const tz = originZ + gridRows[gz]! + rng.range(-8, 8);
      const radius = rng.range(7.0, 12.0);

      if (getHighwayClearance(tx, tz, seed) < radius + 6.0) {
        continue;
      }
      if (ctx.isInsideMegastructure(tx, tz, radius + 3.0)) {
        continue;
      }
      if (ctx.isInsideTunnel(tx, tz, radius + 4.0)) {
        continue;
      }
      if (ctx.isInsideCenterpiece(tx, tz, radius + 4.0)) {
        continue;
      }

      const fp = sampleSiteFootprintGround(tx, tz, radius, seed);
      if (!fp || fp.minNormalY < 0.72) continue;

      const groundY = fp.centerY;
      const baseY = fp.minY - 5.0;
      const height = rng.range(48, 108) * heightMult + fp.relief;
      const topY = baseY + height;
      const isTitanium = rng.chance(0.42);
      const bodyStyle = isTitanium ? TOWER_TITANIUM_STYLE : TOWER_OBSIDIAN_STYLE;
      const sides = rng.pick([4, 6, 8] as const);
      const topScale = rng.range(0.55, 0.85);
      const leanX = rng.range(-4.0, 4.0);
      const leanZ = rng.range(-4.0, 4.0);
      const crownH = rng.range(6, 15);
      const crownW = radius * topScale * 0.95;
      const isHeroInner = gx === 1 || gx === 2;

      const parcel = ctx.addParcel(
        `tower_lot_${gx}_${gz}`,
        [tx, groundY, tz],
        [radius, 3.0, radius],
        'occupied',
        'lattice',
      );

      if (isHeroInner) {
        const hBase = Math.max(20, height * 0.34);
        const remH = Math.max(22, height - hBase);
        const hMid = remH * 0.56;
        const hCrown = remH - hMid;
        const rMid = radius * (0.82 + topScale * 0.14);
        const rUpper = radius * (0.62 + topScale * 0.25);
        const rTop = radius * topScale;
        const twistVal = rng.chance(0.35) ? rng.range(-0.14, 0.14) : 0;

        const parts = addDestructibleTieredSpire(ctx, {
          localIdPrefix: `tower_${gx}_${gz}`,
          baseCenter: [tx, baseY, tz],
          sides,
          parcelId: parcel.id,
          tiers: [
            {
              suffix: 'base',
              height: hBase,
              bottomRadius: radius,
              topRadius: rMid,
              kind: 'tower',
              maxHp: 70,
              style: bodyStyle,
              capStyle: TOWER_CROWN_STYLE,
              lean: [leanX * 0.35, leanZ * 0.35],
            },
            {
              suffix: 'mid',
              height: hMid,
              bottomRadius: rMid * 0.96,
              topRadius: rUpper,
              kind: 'tower',
              maxHp: 58,
              style: bodyStyle,
              capStyle: TOWER_CROWN_STYLE,
              twist: twistVal,
              lean: [leanX * 0.4, leanZ * 0.4],
            },
            {
              suffix: 'crown',
              height: hCrown,
              bottomRadius: rUpper * 0.94,
              topRadius: rTop,
              kind: 'tower',
              maxHp: 45,
              style: TOWER_CROWN_STYLE,
              lean: [leanX * 0.25, leanZ * 0.25],
              crownFin: {
                size: [crownW, crownH, crownW * 0.65],
                yaw: rng.range(0, Math.PI),
                style: TOWER_CROWN_STYLE,
              },
            },
          ],
        });

        towers.push({
          x: tx,
          z: tz,
          topY,
          radius,
          supportNodeId: parts[1]?.id ?? parts[0]!.id,
          destructible: true,
        });
      } else {
        const botAspect = rng.range(0.8, 1.15);
        const topAspect = rng.range(0.8, 1.1);
        const twistVal = rng.chance(0.35) ? rng.range(-0.22, 0.22) : 0;
        const crownYaw = rng.range(0, Math.PI);
        const hLower = Math.max(22, height * 0.48);
        const hUpper = Math.max(18, height - hLower);
        const rMidX = radius * (0.55 + topScale * 0.45);
        const rMidZ = radius * botAspect * (0.55 + topScale * 0.45);

        const parts = addDestructibleTieredSpire(ctx, {
          localIdPrefix: `tower_${gx}_${gz}`,
          baseCenter: [tx, baseY, tz],
          sides,
          parcelId: parcel.id,
          tiers: [
            {
              suffix: 'lower',
              height: hLower,
              bottomRadius: [radius, radius * botAspect],
              topRadius: [rMidX, rMidZ],
              kind: 'tower',
              maxHp: 110,
              style: bodyStyle,
              capStyle: TOWER_CROWN_STYLE,
              lean: [leanX * 0.48, leanZ * 0.48],
            },
            {
              suffix: 'upper',
              height: hUpper,
              bottomRadius: [rMidX * 0.96, rMidZ * 0.96],
              topRadius: [radius * topScale, radius * topScale * topAspect],
              kind: 'tower',
              maxHp: 85,
              style: bodyStyle,
              capStyle: TOWER_CROWN_STYLE,
              twist: twistVal,
              lean: [leanX * 0.52, leanZ * 0.52],
              crownFin: {
                size: [crownW, crownH, crownW * 0.65],
                yaw: crownYaw,
                style: TOWER_CROWN_STYLE,
              },
            },
          ],
        });

        towers.push({
          x: tx,
          z: tz,
          topY,
          radius,
          supportNodeId: parts[0]!.id,
          destructible: true,
        });
      }
    }
  }

  // Link neighboring towers with hollow triangular truss sky-bridges (all destructible with dual-tower DAG supports)
  const linked = new Set<string>();
  const maxBridges = districtZone.kind === 'megacity' ? 8 : districtZone.kind === 'expanse' ? 1 : 6;
  let bridgeCount = 0;

  for (let i = 0; i < towers.length && bridgeCount < maxBridges; i++) {
    const a = towers[i]!;
    let bestJ = -1;
    let bestDist = Infinity;

    for (let j = i + 1; j < towers.length; j++) {
      const b = towers[j]!;
      const d = Math.hypot(b.x - a.x, b.z - a.z);
      if (d > 30 && d < 82 && d < bestDist) {
        bestDist = d;
        bestJ = j;
      }
    }

    if (bestJ < 0) continue;
    const key = `${i}_${bestJ}`;
    if (linked.has(key)) continue;
    linked.add(key);

    const b = towers[bestJ]!;
    const maxBridgeY = Math.min(a.topY, b.topY) - 10;
    if (maxBridgeY < 24) continue;

    const bridgeY = rng.range(24, Math.min(62, maxBridgeY));
    const segments = Math.max(4, Math.min(10, Math.round(bestDist / 8)));
    const midX = (a.x + b.x) * 0.5;
    const midZ = (a.z + b.z) * 0.5;
    const bounds = boxFromCenter(
      [midX, bridgeY, midZ],
      [Math.abs(b.x - a.x) * 0.5 + 3, 3.2, Math.abs(b.z - a.z) * 0.5 + 3],
    );

    const geom = buildCenteredLandmarkGeometry((lb) => {
      lb.addTrussSpan({
        start: [a.x - midX, 0, a.z - midZ],
        end: [b.x - midX, 0, b.z - midZ],
        width: 5.4,
        height: 5.2,
        segments,
        crossSection: 'triangle',
        strutThickness: 0.42,
        includeDeck: true,
        style: TRUSS_STYLE,
        deckStyle: TRUSS_DECK_STYLE,
      });
    });

    ctx.addDestructiblePart({
      localId: `skybridge_${bridgeCount}`,
      kind: 'truss',
      geometry: geom,
      position: [midX, bridgeY, midZ],
      bounds,
      maxHp: 55,
      supportParentIds: [a.supportNodeId, b.supportNodeId],
      minSupportsRequired: 2,
      baseColor: TRUSS_STYLE.baseColor,
      glowColor: TRUSS_STYLE.glowColor,
    });
    bridgeCount++;
  }
}

function emitElevatedPlazas(ctx: SectorGenContext): void {
  const { originX, originZ, rng, seed, districtZone } = ctx;
  const candidateOffsets: ReadonlyArray<readonly [number, number]> = [
    [-34, -28],
    [34, 28],
    [36, -32],
  ];
  const plazaLimit = computeZoneSlotBudget(candidateOffsets.length, districtZone, 1);

  for (let i = 0; i < plazaLimit; i++) {
    const [ox, oz] = candidateOffsets[i]!;
    const px = originX + ox + rng.range(-4, 4);
    const pz = originZ + oz + rng.range(-4, 4);
    const radius = 15 + rng.range(0, 5);

    if (getHighwayClearance(px, pz, seed) < radius + 3.5) continue;
    if (ctx.isInsideMegastructure(px, pz, radius + 2.0)) continue;
    if (ctx.isInsideTunnel(px, pz, radius + 3.0)) continue;
    if (ctx.isInsideCenterpiece(px, pz, radius + 3.0)) continue;

    const fp = sampleSiteFootprintGround(px, pz, radius, seed);
    if (!fp || fp.minNormalY < 0.72 || fp.relief > 7.5) continue;

    const py = fp.maxY + 0.72 + rng.range(0, 0.55);
    addFracturedPlaza(ctx, {
      center: [px, py, pz],
      radius,
      segments: 6,
      thickness: 1.9,
      fractureGap: 0.36,
      tiltMax: 0.16,
      topStyle: PLAZA_TOP_STYLE,
      underStyle: PLAZA_UNDER_STYLE,
      biomeId: 'lattice',
      localId: `lattice_plaza_${i}`,
      parcelState: i === 0 ? 'anchor' : 'cleared',
    });

    // Grounded architectural retaining plinth anchoring the plaza deep into hillside terrain
    const plinthBaseY = fp.minY - 5.5;
    ctx.builder.addTaperedPrism({
      baseCenter: [px, plinthBaseY, pz],
      height: Math.max(3.0, py - 1.5 - plinthBaseY),
      bottomRadius: radius * 0.78,
      topRadius: radius * 0.64,
      sides: 6,
      capTop: false,
      capBottom: false,
      style: TOWER_OBSIDIAN_STYLE,
    });
  }
}

function emitGeodesicSkyPolyhedron(ctx: SectorGenContext): void {
  const { sx, sz, originX, originZ, rng, seed } = ctx;
  // Always place the colossal hovering geodesic polyhedron in (0, -1) so it looms on the spawn horizon!
  const isHeroSector = (sx === 0 && sz === -1) || ((Math.abs(sx * 3 + sz * 5) % 4) === 0);
  if (!isHeroSector) return;

  const radius = sx === 0 && sz === -1 ? 30 : rng.range(22, 30);
  const skyX = originX + (sx === 0 && sz === -1 ? 14 : rng.range(-24, 24));
  const skyZ = originZ + (sx === 0 && sz === -1 ? -18 : rng.range(-24, 24));
  const baseSkyY = sx === 0 && sz === -1 ? 104 : rng.range(92, 118);
  const terrainY = evalBaseTerrainHeight(skyX, skyZ, seed);
  const skyPos: [number, number, number] = [
    skyX,
    Math.max(baseSkyY, terrainY + radius + 36),
    skyZ,
  ];

  const geom = buildCenteredLandmarkGeometry((b) => {
    b.addPolyhedron({
      center: [0, 0, 0],
      radius,
      kind: 'geodesic1',
      style: GEODESIC_OUTER_STYLE,
    });
    b.addRingTruss({
      center: [0, 0, 0],
      radius: radius * 1.38,
      tubeWidth: 2.2,
      tubeDepth: 1.8,
      segments: 24,
      rotation: [Math.PI * 0.36, 0.25, 0],
      style: GEODESIC_RING_STYLE,
      accentStyle: GEODESIC_OUTER_STYLE,
    });
  });

  const node = ctx.addStructuralNode(
    'geodesic_megastructure',
    'monolith',
    boxFromCenter(skyPos, [radius * 1.2, radius * 1.2, radius * 1.2]),
  );

  ctx.addAnimatedLandmark({
    id: `lattice_geodesic_${sx}_${sz}`,
    geometry: geom,
    basePosition: skyPos,
    baseRotation: [0.22, rng.range(0, Math.PI * 2), 0.14],
    spinSpeed: [0.03, 0.085, -0.02],
    bobAmplitude: 2.4,
    bobFrequency: 0.35,
    bobPhase: rng.range(0, Math.PI * 2),
    hitRadius: radius * 1.15,
    nodeId: node.id,
    maxHp: 110,
    baseColor: GEODESIC_OUTER_STYLE.baseColor,
    glowColor: GEODESIC_OUTER_STYLE.glowColor,
  });
}

export const latticeBiome: BiomeGenerator = {
  id: 'lattice',
  displayName: 'The Lattice',
  subtitle: 'Obsidian Megacity, Sky-Trusses & Geodesic Citadel',
  atmosphere: LATTICE_ATMOSPHERE,
  generateSector(ctx: SectorGenContext): void {
    emitSkyscrapersAndTrusses(ctx);
    emitElevatedPlazas(ctx);
    emitGeodesicSkyPolyhedron(ctx);
  },
};
