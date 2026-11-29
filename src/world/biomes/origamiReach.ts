import {
  PALETTE_BASE,
  PALETTE_GLOW,
  createSurfaceStyle,
  type Vec3,
} from '../../geometry/index.ts';
import type { BiomeAtmosphereParams } from '../../render/index.ts';
import { getHighwayClearance } from '../highwayNetwork.ts';
import { ABYSS_Y, SECTOR_SIZE, type BiomeGenerator, type SectorGenContext } from '../sectorTypes.ts';
import {
  addDestructibleArch,
  addDestructibleTieredSpire,
  addFracturedTriPlate,
  addOrigamiWallRidge,
  boxFromCenter,
  buildCenteredLandmarkGeometry,
} from './biomeHelpers.ts';

export const ORIGAMI_REACH_ATMOSPHERE: BiomeAtmosphereParams = {
  keyDir: [0.42, 0.76, 0.48],
  keyColor: 0xd6ecff,
  keyIntensity: 1.48,
  skyColor: 0x221644,
  hemiIntensity: 0.36,
  zenithColor: 0x040310,
  midSkyColor: 0x120a2c,
  horizonColor: 0x311852,
  fogColor: 0x0b0618,
  fogDensity: 0.0029,
  fogHeightFalloff: 0.014,
  abyssColor: 0xff2894,
  abyssPrimaryColor: 0x9b30ff,
  abyssSecondaryColor: 0xff2894,
  abyssY: -32,
  abyssGlowIntensity: 0.95,
  auroraColor: 0xb64cff,
  auroraIntensity: 0.56,
  bloomStrength: 0.36,
  bloomThreshold: 1.15,
  bloomRadius: 0.32,
};

const WALL_STYLE = createSurfaceStyle({
  baseColor: PALETTE_BASE.obsidian,
  glowColor: PALETTE_GLOW.violet,
  circuitDensity: 0.42,
  emissiveStrength: 0.65,
  roughness: 0.18,
  edgeWidth: 0.9,
});

const WALL_ACCENT_STYLE = createSurfaceStyle({
  baseColor: PALETTE_BASE.slate,
  glowColor: PALETTE_GLOW.magenta,
  circuitDensity: 0.55,
  emissiveStrength: 0.95,
  roughness: 0.14,
  edgeWidth: 1.05,
});

const PLATE_TOP_STYLE = createSurfaceStyle({
  baseColor: PALETTE_BASE.obsidian,
  glowColor: PALETTE_GLOW.cyan,
  circuitDensity: 0.48,
  emissiveStrength: 0.72,
  roughness: 0.12,
  edgeWidth: 0.95,
});

const PLATE_UNDER_HOT_STYLE = createSurfaceStyle({
  baseColor: PALETTE_BASE.deepVoid,
  glowColor: PALETTE_GLOW.hotOrange,
  circuitDensity: 0.42,
  emissiveStrength: 1.95,
  roughness: 0.24,
  edgeWidth: 1.25,
});

const PLATE_UNDER_CYAN_STYLE = createSurfaceStyle({
  baseColor: PALETTE_BASE.deepVoid,
  glowColor: PALETTE_GLOW.cyan,
  circuitDensity: 0.45,
  emissiveStrength: 1.85,
  roughness: 0.22,
  edgeWidth: 1.2,
});

const ARCH_OUTER_STYLE = createSurfaceStyle({
  baseColor: PALETTE_BASE.obsidian,
  glowColor: PALETTE_GLOW.violet,
  circuitDensity: 0.5,
  emissiveStrength: 0.78,
  roughness: 0.15,
  edgeWidth: 0.95,
});

const ARCH_INNER_STYLE = createSurfaceStyle({
  baseColor: PALETTE_BASE.deepVoid,
  glowColor: PALETTE_GLOW.magenta,
  circuitDensity: 0.58,
  emissiveStrength: 1.65,
  roughness: 0.12,
  edgeWidth: 1.25,
});

const SPIRE_STYLE = createSurfaceStyle({
  baseColor: PALETTE_BASE.obsidian,
  glowColor: PALETTE_GLOW.magenta,
  circuitDensity: 0.35,
  emissiveStrength: 0.85,
  roughness: 0.11,
  edgeWidth: 0.95,
});

const MENGER_OUTER_STYLE = createSurfaceStyle({
  baseColor: PALETTE_BASE.obsidian,
  glowColor: PALETTE_GLOW.violet,
  circuitDensity: 0.45,
  emissiveStrength: 0.75,
  roughness: 0.14,
  edgeWidth: 0.9,
});

const MENGER_INNER_STYLE = createSurfaceStyle({
  baseColor: PALETTE_BASE.deepVoid,
  glowColor: PALETTE_GLOW.magenta,
  circuitDensity: 0.65,
  emissiveStrength: 2.05,
  roughness: 0.12,
  edgeWidth: 1.3,
});

function emitCanyonWallsAndSpires(ctx: SectorGenContext): void {
  const { originX, originZ, minZ, maxZ, rng, seed, sz } = ctx;
  const hasEWCorridor = Math.abs(sz) % 2 === 0;
  const zBands: Array<[number, number]> = hasEWCorridor
    ? [
        [minZ, originZ - 26],
        [originZ + 26, maxZ],
      ]
    : [[minZ, maxZ]];

  for (const side of [-1, 1] as const) {
    const baseWallX = originX + side * 46;
    for (let bIdx = 0; bIdx < zBands.length; bIdx++) {
      const [z0, z1] = zBands[bIdx]!;
      const wallSteps = Math.max(3, Math.round((z1 - z0) / 15));
      addOrigamiWallRidge(ctx, {
        side,
        baseX: baseWallX,
        zStart: z0,
        zEnd: z1,
        baseY: ABYSS_Y - 2,
        crestY: 28 + rng.range(0, 12),
        wallDepth: 24,
        zSteps: wallSteps,
        ySteps: 4,
        seed: seed + side * 31 + bIdx * 101,
        wallStyle: WALL_STYLE,
        accentStyle: WALL_ACCENT_STYLE,
        rng,
      });

      // Sharp faceted obsidian crystal spires along canyon crests
      const spireCount = hasEWCorridor ? 3 : 5;
      for (let i = 0; i < spireCount; i++) {
        const t = (i + 0.5) / spireCount;
        const szPos = z0 + (z1 - z0) * t + rng.range(-5, 5);
        const sxPos = originX + side * (56 + rng.range(2, 16));
        if (getHighwayClearance(sxPos, szPos, seed) < 12) continue;

        const baseY = 18 + rng.range(-3, 8);
        const height = 22 + rng.range(8, 28);
        const rad = 2.6 + rng.range(0.6, 2.2);
        const leanX = -side * rng.range(1.5, 5.5);
        const leanZ = rng.range(-3.0, 3.0);

        ctx.builder.addTaperedPrism({
          baseCenter: [sxPos, baseY, szPos],
          height,
          bottomRadius: [rad, rad * 0.78],
          topRadius: 0,
          sides: rng.chance(0.5) ? 4 : 5,
          phaseAngle: rng.range(0, Math.PI),
          topOffset: [leanX, 0, leanZ],
          capBottom: true,
          style: SPIRE_STYLE,
        });

        ctx.addStructuralNode(
          `spire_${side > 0 ? 'e' : 'w'}_${bIdx}_${i}`,
          'pylon',
          boxFromCenter([sxPos + leanX * 0.4, baseY + height * 0.5, szPos], [rad + 1.5, height * 0.5, rad + 1.5]),
        );
      }
    }
  }
}

function emitHeroObsidianSpires(ctx: SectorGenContext): void {
  const { originX, originZ, sx, sz, rng, seed } = ctx;
  const isSpawn = sx === 0 && sz === 0;
  const spots: ReadonlyArray<readonly [number, number]> = isSpawn
    ? [
        [-24, -22],
        [25, -16],
        [-26, 28],
      ]
    : [
        [-27 + rng.range(-4, 4), -28 + rng.range(-8, 8)],
        [27 + rng.range(-4, 4), 24 + rng.range(-8, 8)],
      ];

  for (let i = 0; i < spots.length; i++) {
    const [ox, oz] = spots[i]!;
    const px = originX + ox;
    const pz = originZ + oz;
    if (getHighwayClearance(px, pz, seed) < 8.5) continue;

    const baseY = -12;
    const baseR = 4.6 + rng.range(0, 1.4);
    const baseH = 22 + rng.range(0, 4);
    const midH = 18 + rng.range(0, 5);
    const crownH = 15 + rng.range(0, 6);
    const sideSign = ox >= 0 ? 1 : -1;
    const parcel = ctx.addParcel(
      `hero_spire_lot_${i}`,
      [px, 6, pz],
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

function emitCantileveredPlates(ctx: SectorGenContext): void {
  const { originX, originZ, rng, seed } = ctx;
  const plateCount = 8;

  for (let i = 0; i < plateCount; i++) {
    const side: 1 | -1 = i % 2 === 0 ? 1 : -1;
    const zBand = -SECTOR_SIZE * 0.42 + (i / (plateCount - 1)) * SECTOR_SIZE * 0.84;
    const pz = originZ + zBand + rng.range(-4, 4);
    const rootX = originX + side * (44 + rng.range(-3, 4));
    const tipX = originX + side * (16 + rng.range(2, 9));

    if (
      getHighwayClearance(tipX, pz, seed) < 4.5 ||
      getHighwayClearance((rootX + tipX) * 0.5, pz, seed) < 5.0
    ) {
      continue;
    }

    const baseElev = 4.2 + rng.range(-1.2, 4.8);
    const tiltDrop = rng.range(-1.8, 2.4); // subtle cantilevered tilt over chasm
    const halfSpanZ = 9.5 + rng.range(2.5, 7.5);
    const thickness = 1.6 + rng.range(0.4, 1.3);

    const p0: Vec3 = [rootX, baseElev, pz - halfSpanZ];
    const p1: Vec3 = [rootX + side * rng.range(-2, 4), baseElev + rng.range(-0.9, 0.9), pz + halfSpanZ];
    const p2: Vec3 = [tipX, baseElev + tiltDrop, pz + rng.range(-halfSpanZ * 0.45, halfSpanZ * 0.45)];

    const cx = (p0[0] + p1[0] + p2[0]) / 3;
    const cy = (p0[1] + p1[1] + p2[1]) / 3;
    const cz = (p0[2] + p1[2] + p2[2]) / 3;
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
  const { originX, originZ, sx, sz, rng } = ctx;
  const isSpawn = sx === 0 && sz === 0;
  const archOffsetsZ = isSpawn ? [-46, 48] : [-38 + rng.range(-12, 12), 40 + rng.range(-12, 12)];

  for (let i = 0; i < archOffsetsZ.length; i++) {
    const az = originZ + archOffsetsZ[i]!;
    const span = isSpawn ? 58 + i * 6 : 52 + rng.range(0, 14);
    const height = isSpawn ? 36 + i * 5 : 30 + rng.range(2, 14);
    const yaw = isSpawn ? (i === 0 ? 0.08 : -0.1) : rng.range(-0.22, 0.22);
    const archBaseY = -8;

    addDestructibleArch(ctx, {
      localId: `canyon_arch_${i}`,
      center: [originX, archBaseY, az],
      span,
      height,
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
  const { originX, originZ, sx, sz, rng } = ctx;
  const isSpawn = sx === 0 && sz === 0;

  const specs: Array<{ pos: [number, number, number]; size: [number, number, number]; depth: 1 | 2 }> =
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

  for (let i = 0; i < specs.length; i++) {
    const spec = specs[i]!;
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
      boxFromCenter(spec.pos, [spec.size[0] * 0.55, spec.size[1] * 0.55, spec.size[2] * 0.55]),
    );

    const tiltX = rng.range(-0.28, 0.28);
    const tiltZ = rng.range(-0.28, 0.28);
    const id = `menger_${sx}_${sz}_${i}`;
    ctx.addAnimatedLandmark({
      id,
      geometry: geom,
      basePosition: spec.pos,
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
  subtitle: 'Razor-Folded Obsidian Canyons & Recursive Monoliths',
  atmosphere: ORIGAMI_REACH_ATMOSPHERE,
  generateSector(ctx: SectorGenContext): void {
    emitCanyonWallsAndSpires(ctx);
    emitHeroObsidianSpires(ctx);
    emitCantileveredPlates(ctx);
    emitCanyonArches(ctx);
    emitFloatingMengerMonoliths(ctx);
  },
};
