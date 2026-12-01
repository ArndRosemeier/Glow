import { SeededRandom, mixHash32 } from '../../geometry/index.ts';
import { sampleGroundedElevation } from '../biomes/biomeHelpers.ts';
import { getHighwayClearance } from '../highwayNetwork.ts';
import { sampleTerrainSurface } from '../terrainField.ts';
import type { BiomeId, DestructiblePartSpec, SectorGenContext } from '../sectorTypes.ts';
import { synthesizeMegastructureDNA } from './dnaSynthesizer.ts';
import type {
  AnnexFeature,
  MegastructureDNA,
  MegastructureMeta,
  PortalEntry,
} from './grammarTypes.ts';
import {
  createMegastructureFrame,
  emitDrivablePolygonSlab,
  emitDrivableRamp,
  emitDrivableSlab,
  emitMegastructurePart,
  emitStructuralColumn,
  emitVaultBay,
  emitWallBay,
  frameDirToWorld,
  frameToWorld,
  getMegastructurePalette,
  type ColumnVariant,
  type MegastructureFrame,
  type MegastructurePalette,
  type WallBayVariant,
} from './primitives3D.ts';
import { emitElevatedSkywaySpan, emitExternalWrapRoofRamp } from './skywayConnector.ts';
import { resolveInitialMegastructureStage } from './grandPlanSystem.ts';

interface GroundedSiteCandidate {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly relief: number;
}

/** Fixed hero sites in sector (0,0) kept clear so spawn, hero_spire_2, and canyon_arch_0 stay untouched. */
const SPAWN_SECTOR_AVOID: ReadonlyArray<readonly [number, number, number]> = [
  [0, 36, 26], // Player spawn corridor
  [-30, 30, 26], // hero_spire_2 (tested by collisionAlignment.test.ts)
  [-28, -24, 22], // hero_spire_0
  [29, -18, 22], // hero_spire_1
  [0, -46, 30], // canyon_arch_0
  [0, 48, 30], // canyon_arch_1
];

function evaluateSiteCandidate(
  x: number,
  z: number,
  yaw: number,
  halfW: number,
  halfL: number,
  seed: number,
  isSpawnSector: boolean,
  maxRelief = 8.5,
  minNormalY = 0.72,
): GroundedSiteCandidate | null {
  if (getHighwayClearance(x, z, seed) < 18) return null;

  const centerS = sampleTerrainSurface(x, z, seed);
  if (centerS.isChasm || centerS.normal.y < minNormalY) return null;
  const centerG = centerS.height;

  const cosY = Math.cos(yaw);
  const sinY = Math.sin(yaw);
  const checkPts: ReadonlyArray<readonly [number, number]> = [
    [-halfW, -halfL],
    [halfW, -halfL],
    [halfW, halfL],
    [-halfW, halfL],
    [0, halfL + 7],
    [0, -halfL - 7],
  ];

  let minG = centerG;
  let maxG = centerG;
  for (const [lx, lz] of checkPts) {
    const wx = x + lx * cosY + lz * sinY;
    const wz = z - lx * sinY + lz * cosY;
    if (getHighwayClearance(wx, wz, seed) < 4.5) return null;
    const s = sampleTerrainSurface(wx, wz, seed);
    if (s.isChasm || s.normal.y < minNormalY) return null;
    if (s.height < minG) minG = s.height;
    if (s.height > maxG) maxG = s.height;
  }

  const relief = maxG - minG;
  if (relief > maxRelief) return null;

  if (isSpawnSector) {
    for (const [ax, az, minDist] of SPAWN_SECTOR_AVOID) {
      if (Math.hypot(x - ax, z - az) < minDist + Math.max(halfW, halfL) * 0.45) {
        return null;
      }
    }
  }

  return {
    x,
    y: maxG + 0.55,
    z,
    yaw,
    relief,
  };
}

function findMegastructureSite(
  ctx: SectorGenContext,
  dna: MegastructureDNA,
  halfW: number,
  halfL: number,
): GroundedSiteCandidate | null {
  const siteSeed = mixHash32(
    Math.imul(ctx.sx | 0, 50331653) ^
      Math.imul(ctx.sz | 0, 73856093) ^
      Math.imul(ctx.seed | 0, 19349663) ^
      0x53495445,
  );
  const rng = new SeededRandom(siteSeed);
  const isSpawn = ctx.sx === 0 && ctx.sz === 0;

  // In sector (0, 0), place the hero enterable megastructure prominently ahead-right of spawn (0, 36)
  // so the player spots its soaring vaulted silhouette immediately and can drive straight inside!
  if (isSpawn) {
    const heroCandidates: ReadonlyArray<readonly [number, number, number]> = [
      [52, -40, 0.08],
      [54, -44, 0.0],
      [52, 42, -0.1],
      [-54, -44, 0.12],
      [52, -48, 0.0],
      [54, 46, 0.0],
    ];
    for (const [hx, hz, hyaw] of heroCandidates) {
      const hit = evaluateSiteCandidate(hx, hz, hyaw, halfW, halfL, ctx.seed, true, 12.0, 0.72);
      if (hit) return hit;
    }
  }

  const margin = Math.max(20, Math.min(30, Math.max(halfW, halfL) + 2));
  const loX = ctx.minX + margin;
  const hiX = ctx.maxX - margin;
  const loZ = ctx.minZ + margin;
  const hiZ = ctx.maxZ - margin;

  let bestFlat: GroundedSiteCandidate | null = null;
  let bestMountain: GroundedSiteCandidate | null = null;
  for (let attempt = 0; attempt < 64; attempt++) {
    const cx = rng.range(loX, hiX);
    const cz = rng.range(loZ, hiZ);
    if (ctx.isInsideTunnel(cx, cz, Math.max(halfW, halfL) + 6)) continue;
    if (ctx.isInsideCenterpiece(cx, cz, Math.max(halfW, halfL) + 8)) continue;
    const tryYaw = attempt % 2 === 0 ? dna.yaw : dna.yaw + Math.PI * 0.5;
    const flatCand = evaluateSiteCandidate(cx, cz, tryYaw, halfW, halfL, ctx.seed, isSpawn, 8.5, 0.72);
    if (flatCand) {
      if (!bestFlat || flatCand.relief < bestFlat.relief) {
        bestFlat = flatCand;
        if (flatCand.relief <= 2.0) break;
      }
      continue;
    }
    if (!bestFlat) {
      // Mountain-terrace fallback (anchored deep into slopes via static retaining foundation plinth)
      const mtnCand = evaluateSiteCandidate(cx, cz, tryYaw, halfW, halfL, ctx.seed, isSpawn, 26.0, 0.56);
      if (mtnCand && (!bestMountain || mtnCand.relief < bestMountain.relief)) {
        bestMountain = mtnCand;
      }
    }
  }
  return bestFlat ?? bestMountain;
}

function resolveStructuralVariants(dna: MegastructureDNA): {
  columnVariant: ColumnVariant;
  wallVariant: WallBayVariant;
} {
  let columnVariant: ColumnVariant = 'faceted_pier';
  if (dna.vaultStyle === 'splayed_rib_arches' || dna.vaultStyle === 'asymmetric_overhang_fins') {
    columnVariant = 'y_buttress';
  } else if (dna.vaultStyle === 'brutalist_coffer' || dna.biomeId === 'overclockForge') {
    columnVariant = 'tapered_pylon';
  } else if (dna.vaultStyle === 'origami_chevron' || dna.topology === 'split_twin_gallery') {
    columnVariant = 'twin_fin';
  }

  let wallVariant: WallBayVariant = 'clerestory';
  if (dna.biomeId === 'alabasterArchive' || dna.vaultStyle === 'open_oculus_dome') {
    wallVariant = 'colonnade_screen';
  } else if (
    dna.vaultStyle === 'origami_chevron' ||
    dna.vaultStyle === 'staggered_diagonal_baffles'
  ) {
    wallVariant = 'braced_chevron';
  }

  return { columnVariant, wallVariant };
}

function emitPortalApron(
  ctx: SectorGenContext,
  frame: MegastructureFrame,
  localId: string,
  edgeX: number,
  edgeZ: number,
  outDirX: number,
  outDirZ: number,
  apronWidth: number,
  palette: MegastructurePalette,
  parcelId: string | null,
): void {
  const probeOuter = frameToWorld(frame, [edgeX + outDirX * 10.5, 0, edgeZ + outDirZ * 10.5]);
  const probeGround = sampleGroundedElevation(probeOuter[0], probeOuter[2], ctx.seed);
  const estDrop = probeGround !== null ? Math.max(0, frame.originY - probeGround) : 1.0;
  let apronLen = Math.min(18.0, Math.max(9.5, estDrop * 2.25));

  // Ensure the apron's outer lip and side corners stay strictly clear of arterial highway decks
  const sideX = -outDirZ;
  const sideZ = outDirX;
  const halfW = apronWidth * 0.5;
  const isClearOfHighways = (len: number): boolean => {
    for (const frac of [0.5, 1.0]) {
      const cx = edgeX + outDirX * len * frac;
      const cz = edgeZ + outDirZ * len * frac;
      for (const s of [-halfW, 0, halfW]) {
        const w = frameToWorld(frame, [cx + sideX * s, 0, cz + sideZ * s]);
        if (getHighwayClearance(w[0], w[2], ctx.seed) < 2.2) return false;
      }
    }
    return true;
  };
  while (apronLen > 4.5 && !isClearOfHighways(apronLen)) {
    apronLen -= 1.0;
  }
  if (!isClearOfHighways(apronLen)) return;

  const outerX = edgeX + outDirX * apronLen;
  const outerZ = edgeZ + outDirZ * apronLen;
  const worldOuter = frameToWorld(frame, [outerX, 0, outerZ]);
  const outerGround = sampleGroundedElevation(worldOuter[0], worldOuter[2], ctx.seed);
  const targetOuterY =
    outerGround !== null ? Math.max(-7.5, Math.min(0.1, outerGround - frame.originY - 0.15)) : -0.8;

  emitDrivableRamp(ctx, frame, {
    localId,
    start: [outerX, targetOuterY, outerZ],
    end: [edgeX, 0, edgeZ],
    width: apronWidth,
    thickness: 1.15,
    topStyle: palette.rampTop,
    underStyle: palette.deckUnder,
    sideStyle: palette.deckTrim,
    buildStage: 0,
    maxHp: 110,
    parcelId,
  });

  // Grounded retaining abutment under hillside ramp lips so neither corner ever hovers over a drop
  let minCornerG = outerGround ?? frame.originY + targetOuterY;
  for (const s of [-halfW, halfW]) {
    const wc = frameToWorld(frame, [outerX + sideX * s, 0, outerZ + sideZ * s]);
    const cg = sampleGroundedElevation(wc[0], wc[2], ctx.seed);
    if (cg !== null && cg < minCornerG) minCornerG = cg;
  }
  const lipWorldY = frame.originY + targetOuterY - 0.55;
  if (lipWorldY - minCornerG > 0.35) {
    const abutBottomY = minCornerG - 3.5;
    const abutH = Math.max(1.2, lipWorldY - abutBottomY);
    const abutCenter = frameToWorld(frame, [
      outerX - outDirX * 1.1,
      abutBottomY + abutH * 0.5 - frame.originY,
      outerZ - outDirZ * 1.1,
    ]);
    const isAlongZ = Math.abs(outDirZ) >= Math.abs(outDirX);
    ctx.builder.addBox({
      center: abutCenter,
      size: [isAlongZ ? apronWidth * 0.94 : 2.2, abutH, isAlongZ ? 2.2 : apronWidth * 0.94],
      rotation: [0, frame.yaw, 0],
      style: palette.deckUnder,
    });
  }
}

function emitInteriorCenterpiece(
  ctx: SectorGenContext,
  frame: MegastructureFrame,
  dna: MegastructureDNA,
  halfW: number,
  halfL: number,
  tierH: number,
  vaultSpringY: number,
  palette: MegastructurePalette,
  vaultIds: readonly string[],
  floorIds: readonly string[],
  idPrefix: string,
  parcelId: string | null,
): void {
  const vaultSupports = vaultIds.length > 0 ? vaultIds : floorIds;
  const highY = Math.max(tierH + 3.4, vaultSpringY - 1.2);

  switch (dna.interiorFeature) {
    case 'hanging_core_prism': {
      emitMegastructurePart(ctx, frame, {
        localId: `${idPrefix}_core_prism`,
        kind: 'monolith',
        localCenter: [0, highY, 0],
        style: palette.coreGlow,
        buildStage: 4,
        supportParentIds: vaultSupports,
        minSupportsRequired: 1,
        maxHp: 65,
        parcelId,
        build: (b) => {
          b.addPolyhedron({
            center: [0, 0, 0],
            radius: 2.6,
            kind: 'diamond',
            scale: [1.0, 1.55, 1.0],
            style: palette.coreGlow,
          });
          b.addRingTruss({
            center: [0, 0.2, 0],
            radius: 4.1,
            tubeWidth: 0.48,
            tubeDepth: 0.52,
            segments: 8,
            rotation: [Math.PI * 0.5, 0, 0],
            style: palette.vaultInner,
          });
        },
      });
      break;
    }

    case 'central_colonnade': {
      // Twin interior accent pylons offset >= 6.6m from centerline so drive-through stays 100% open
      const colX = Math.max(6.8, halfW * 0.58);
      for (const side of [-1, 1] as const) {
        emitStructuralColumn(ctx, frame, {
          localId: `${idPrefix}_inner_col_${side > 0 ? 'r' : 'l'}`,
          x: side * colX,
          z: 0,
          topY: tierH - 0.1,
          radius: 1.0,
          variant: 'twin_fin',
          mainStyle: palette.columnAccent,
          accentStyle: palette.coreGlow,
          buildStage: 4,
          supportParentIds: floorIds,
          minSupportsRequired: 1,
          maxHp: 70,
          parcelId,
        });
      }
      break;
    }

    case 'skylight_shaft_blades': {
      emitMegastructurePart(ctx, frame, {
        localId: `${idPrefix}_skylight_blades`,
        kind: 'rib',
        localCenter: [0, highY + 1.1, 0],
        style: palette.coreGlow,
        buildStage: 4,
        supportParentIds: vaultSupports,
        minSupportsRequired: 1,
        maxHp: 60,
        parcelId,
        build: (b) => {
          for (const zOff of [-halfL * 0.42, 0, halfL * 0.42]) {
            b.addBox({
              center: [0, 0, zOff],
              size: [Math.min(11.5, halfW * 0.85), 2.4, 0.65],
              rotation: [0.18, 0, 0],
              style: palette.coreGlow,
            });
          }
        },
      });
      break;
    }

    case 'suspended_ring_halo': {
      emitMegastructurePart(ctx, frame, {
        localId: `${idPrefix}_ring_halo`,
        kind: 'monolith',
        localCenter: [0, highY + 0.4, 0],
        style: palette.coreGlow,
        buildStage: 4,
        supportParentIds: vaultSupports,
        minSupportsRequired: 1,
        maxHp: 65,
        parcelId,
        build: (b) => {
          b.addRingTruss({
            center: [0, 0, 0],
            radius: Math.min(7.2, halfW * 0.5),
            tubeWidth: 0.72,
            tubeDepth: 0.82,
            segments: 8,
            rotation: [Math.PI * 0.5, 0, 0],
            spokes: 4,
            style: palette.coreGlow,
            accentStyle: palette.vaultInner,
          });
        },
      });
      break;
    }

    case 'energy_conduit_spine': {
      emitMegastructurePart(ctx, frame, {
        localId: `${idPrefix}_conduit_spine`,
        kind: 'truss',
        localCenter: [0, highY + 0.8, 0],
        style: palette.coreGlow,
        buildStage: 4,
        supportParentIds: vaultSupports,
        minSupportsRequired: 1,
        maxHp: 70,
        parcelId,
        build: (b) => {
          b.addBox({
            center: [0, 0, 0],
            size: [1.15, 1.15, halfL * 1.65],
            style: palette.coreGlow,
          });
          for (const frac of [-0.55, 0, 0.55]) {
            b.addPolyhedron({
              center: [0, -0.35, halfL * frac],
              radius: 1.35,
              kind: 'octahedron',
              style: palette.vaultInner,
            });
          }
        },
      });
      break;
    }

    case 'split_monolith_altar': {
      // Twin dramatic slanted obsidian-glow fins flanking the central avenue (|x| >= 6.6m) + overhead crystal
      const finX = Math.max(6.8, halfW * 0.56);
      emitMegastructurePart(ctx, frame, {
        localId: `${idPrefix}_split_altar`,
        kind: 'monolith',
        localCenter: [0, 0, 0],
        style: palette.coreGlow,
        buildStage: 4,
        supportParentIds: floorIds,
        minSupportsRequired: 1,
        maxHp: 75,
        parcelId,
        build: (b) => {
          for (const side of [-1, 1] as const) {
            b.addTaperedPrism({
              baseCenter: [side * finX, -0.2, 0],
              height: tierH * 0.82,
              bottomRadius: [1.1, 2.2],
              topRadius: [0.35, 0.7],
              sides: 4,
              phaseAngle: Math.PI / 4,
              topOffset: [-side * 0.8, 0, 0],
              style: palette.columnAccent,
              capStyle: palette.coreGlow,
            });
          }
          b.addPolyhedron({
            center: [0, Math.max(11.4, tierH + 0.6), 0],
            radius: 1.85,
            kind: 'diamond',
            style: palette.coreGlow,
          });
        },
      });
      break;
    }
  }
}

function emitAnnexModule(
  ctx: SectorGenContext,
  frame: MegastructureFrame,
  annex: AnnexFeature,
  index: number,
  halfW: number,
  halfL: number,
  tierH: number,
  vaultSpringY: number,
  peakExtra: number,
  palette: MegastructurePalette,
  leftCols: readonly DestructiblePartSpec[],
  rightCols: readonly DestructiblePartSpec[],
  idPrefix: string,
  parcelId: string | null,
  hasEastPortal: boolean,
  hasWestPortal: boolean,
): void {
  const side: 1 | -1 = index % 2 === 0 ? -1 : 1;
  // Avoid placing blocking annexes directly across an open E/W portal centerline
  const zSlot = (side > 0 && hasEastPortal) || (side < 0 && hasWestPortal)
    ? (index % 2 === 0 ? -halfL * 0.58 : halfL * 0.58)
    : 0;
  const anchorCols = side < 0 ? leftCols : rightCols;
  const supportA = anchorCols[0]?.id;
  const supportB = anchorCols[anchorCols.length - 1]?.id;
  const supports = [supportA, supportB].filter((id): id is string => Boolean(id));

  switch (annex) {
    case 'side_alcove_bay': {
      const alcW = 7.5;
      const alcD = 10.5;
      const cx = side * (halfW + alcW * 0.5 + 0.5);
      emitDrivableSlab(ctx, frame, {
        localId: `${idPrefix}_annex_alcove_${index}`,
        kind: 'deck',
        topCenter: [cx, 0, zSlot],
        width: alcW,
        depth: alcD,
        thickness: 1.0,
        topStyle: palette.deckTop,
        underStyle: palette.deckUnder,
        trimStyle: palette.deckTrim,
        buildStage: 3,
        supportParentIds: supports,
        minSupportsRequired: 1,
        maxHp: 75,
        parcelId,
      });
      break;
    }

    case 'cantilevered_overlook': {
      const ovW = 8.2;
      const ovD = 9.5;
      const cx = side * (halfW + ovW * 0.45);
      emitDrivableSlab(ctx, frame, {
        localId: `${idPrefix}_annex_overlook_${index}`,
        kind: 'deck',
        topCenter: [cx, tierH, zSlot],
        width: ovW,
        depth: ovD,
        thickness: 1.0,
        topStyle: palette.deckTop,
        underStyle: palette.deckUnder,
        trimStyle: palette.deckTrim,
        sideCurbs: true,
        buildStage: 3,
        supportParentIds: supports,
        minSupportsRequired: 1,
        maxHp: 75,
        parcelId,
      });
      break;
    }

    case 'buttress_colonnade': {
      const bx = side * (halfW + 4.2);
      emitStructuralColumn(ctx, frame, {
        localId: `${idPrefix}_annex_buttress_${index}`,
        x: bx,
        z: zSlot,
        topY: vaultSpringY - 1.5,
        radius: 1.35,
        variant: 'y_buttress',
        mainStyle: palette.columnMain,
        accentStyle: palette.columnAccent,
        leanX: -side * 2.4,
        buildStage: 1,
        maxHp: 95,
        parcelId,
      });
      break;
    }

    case 'broken_half_vault': {
      const bx = side * (halfW + 4.8);
      emitMegastructurePart(ctx, frame, {
        localId: `${idPrefix}_annex_halfvault_${index}`,
        kind: 'rib',
        localCenter: [bx, vaultSpringY + peakExtra * 0.25, zSlot],
        style: palette.vaultOuter,
        buildStage: 3,
        supportParentIds: supports,
        minSupportsRequired: 1,
        maxHp: 65,
        parcelId,
        build: (b) => {
          b.addBox({
            center: [0, 0, 0],
            size: [9.5, 1.35, 6.2],
            rotation: [0, 0, -side * 0.34],
            style: palette.vaultOuter,
            faceStyles: { '-y': palette.vaultInner },
          });
          b.addBox({
            center: [side * 2.4, 1.4, 0],
            size: [5.2, 0.9, 2.2],
            rotation: [0, 0, -side * 0.24],
            style: palette.coreGlow,
          });
        },
      });
      break;
    }

    case 'secondary_tower_shaft': {
      const tx = side * (halfW + 3.2);
      const tz = zSlot === 0 ? -halfL + 2.5 : zSlot;
      const towerH = vaultSpringY + peakExtra + 12.0;
      emitStructuralColumn(ctx, frame, {
        localId: `${idPrefix}_annex_tower_${index}`,
        x: tx,
        z: tz,
        topY: towerH,
        radius: 2.05,
        variant: 'faceted_pier',
        mainStyle: palette.columnMain,
        accentStyle: palette.coreGlow,
        buildStage: 3,
        maxHp: 115,
        parcelId,
      });
      break;
    }

    case 'underpass_apron': {
      const az = halfL + 4.8;
      emitDrivableSlab(ctx, frame, {
        localId: `${idPrefix}_annex_plaza_${index}`,
        kind: 'plate',
        topCenter: [side * (halfW * 0.52), 0, az],
        width: 8.5,
        depth: 7.5,
        thickness: 0.95,
        topStyle: palette.deckTop,
        underStyle: palette.deckUnder,
        trimStyle: palette.deckTrim,
        buildStage: 0,
        maxHp: 90,
        parcelId,
      });
      break;
    }
  }
}

/**
 * Compiles a `MegastructureDNA` genome at a grounded site into a validated, multi-tier
 * enterable indoor megastructure (`~18–34` `DestructiblePart`s, `~1,800–3,200` tris)
 * with exact `Visual == Collider` `PlateCollider`s, `>= 8.5m` portal clearance,
 * 4-tier multi-support DAG links, and `buildStage: 0..4` hooks.
 */
export function compileMegastructure(
  ctx: SectorGenContext,
  site: GroundedSiteCandidate,
  dna: MegastructureDNA,
  slot = 0,
): MegastructureMeta {
  const idPrefix = `mega_${slot}`;
  const megastructureId = `s_${ctx.sx}_${ctx.sz}_${idPrefix}`;
  const palette = getMegastructurePalette(dna.biomeId);

  // Keep longitudinal span cleanly bounded inside a 160m sector while honoring bayCount (3..5)
  const bayCount = dna.bayCount;
  const compiledLength = Math.min(54, bayCount * dna.bayLength);
  const bayLen = compiledLength / bayCount;
  const hallW = Math.min(32, Math.max(24, dna.hallWidth));
  const halfW = hallW * 0.5;
  const halfL = compiledLength * 0.5;
  const tierH = dna.tierHeight;
  const upperWallH = 7.8;
  const vaultSpringY = tierH + upperWallH;

  const frame = createMegastructureFrame(
    megastructureId,
    dna.biomeId,
    site.x,
    site.y,
    site.z,
    site.yaw,
  );

  const footprintRadius = Math.hypot(halfW + 6, halfL + 6);
  ctx.addParcel(
    `${idPrefix}_parcel`,
    [site.x, site.y, site.z],
    [halfW + 4, (vaultSpringY + dna.roofPeakExtra) * 0.5, halfL + 4],
    'occupied',
    dna.biomeId,
  );
  // Multi-part megastructures track their own lifecycle via megastructureId + buildStage
  // rather than single-building Builder Drone parcel clearing.
  const partParcelId: string | null = null;

  // Determine open drive-through portals from portalConfig
  const hasEastPortal =
    dna.portalConfig === 't_junction_3way' || dna.portalConfig === 'grand_cross_4way';
  const hasWestPortal = dna.portalConfig === 'grand_cross_4way';
  const hasElevatedSkyway = dna.portalConfig === 'staggered_elevation';

  const portalEntries: PortalEntry[] = [];
  const registerPortal = (lx: number, ly: number, lz: number, inDx: number, inDz: number): void => {
    const wp = frameToWorld(frame, [lx, ly, lz]);
    const [wdx, wdz] = frameDirToWorld(frame, inDx, inDz);
    portalEntries.push({ x: wp[0], y: wp[1], z: wp[2], dirX: wdx, dirZ: wdz });
  };

  // --- STAGE 0: Ground Floors, Entry Aprons & Primary Load-Bearing Columns ---
  const floorParts: DestructiblePartSpec[] = [];
  const isPolygonalFloor =
    dna.topology === 'polygonal_rotunda' || dna.topology === 'terraced_spiral_court';
  const polySides = dna.topology === 'polygonal_rotunda' ? 8 : 6;
  const polyR = Math.max(halfW + 1.4, halfL + 1.2);
  const polyApothem = polyR * Math.cos(Math.PI / polySides);

  if (isPolygonalFloor) {
    floorParts.push(
      emitDrivablePolygonSlab(ctx, frame, {
        localId: `${idPrefix}_floor_rotunda`,
        kind: 'deck',
        topCenter: [0, 0, 0],
        radius: polyR,
        sides: polySides,
        thickness: 1.15,
        topStyle: palette.deckTop,
        underStyle: palette.deckUnder,
        trimStyle: palette.deckTrim,
        buildStage: 0,
        maxHp: 130,
        parcelId: partParcelId,
      }),
    );
  } else {
    floorParts.push(
      emitDrivableSlab(ctx, frame, {
        localId: `${idPrefix}_floor_nave`,
        kind: 'deck',
        topCenter: [0, 0, 0],
        width: hallW + 2.0,
        depth: compiledLength + 2.0,
        thickness: 1.15,
        topStyle: palette.deckTop,
        underStyle: palette.deckUnder,
        trimStyle: palette.deckTrim,
        buildStage: 0,
        maxHp: 130,
        parcelId: partParcelId,
      }),
    );

    if (dna.topology === 'cruciform_hall') {
      // Transverse transept floor wings extending ±X
      floorParts.push(
        emitDrivableSlab(ctx, frame, {
          localId: `${idPrefix}_floor_transept`,
          kind: 'deck',
          topCenter: [0, 0, 0],
          width: hallW + 14.0,
          depth: Math.min(16, bayLen * 1.1),
          thickness: 1.1,
          topStyle: palette.deckTop,
          underStyle: palette.deckUnder,
          trimStyle: palette.deckTrim,
          buildStage: 0,
          maxHp: 115,
          parcelId: partParcelId,
        }),
      );
    } else if (dna.topology === 'l_wing_bend') {
      // L-wing perpendicular hall floor extending +X at the north half
      floorParts.push(
        emitDrivableSlab(ctx, frame, {
          localId: `${idPrefix}_floor_lwing`,
          kind: 'deck',
          topCenter: [halfW + 6.5, 0, -halfL * 0.48],
          width: 13.0,
          depth: Math.min(16, bayLen * 1.15),
          thickness: 1.1,
          topStyle: palette.deckTop,
          underStyle: palette.deckUnder,
          trimStyle: palette.deckTrim,
          buildStage: 0,
          maxHp: 110,
          parcelId: partParcelId,
        }),
      );
    } else if (dna.topology === 'cantilevered_cliff_pavilion') {
      // Sweeping cantilevered prow overlook extending forward at -Z
      floorParts.push(
        emitDrivableSlab(ctx, frame, {
          localId: `${idPrefix}_floor_prow`,
          kind: 'deck',
          topCenter: [0, 0, -halfL - 5.2],
          width: hallW * 0.68,
          depth: 9.0,
          thickness: 1.05,
          topStyle: palette.deckTop,
          underStyle: palette.deckUnder,
          trimStyle: palette.deckTrim,
          sideCurbs: true,
          buildStage: 0,
          maxHp: 100,
          parcelId: partParcelId,
        }),
      );
    }
  }
  const floorIds = floorParts.map((p) => p.id);

  // Static beveled retaining foundation plinth beneath ground floor slab (inset 0.35m from portals)
  // extending deep into hillside slopes so megastructures never expose floating undersides.
  const plinthDepth = Math.max(7.0, site.relief + 4.5);
  const plinthTopY = site.y - 1.1;
  const plinthBaseY = plinthTopY - plinthDepth;
  if (isPolygonalFloor) {
    const topR = Math.max(4.0, polyR - 0.55);
    ctx.builder.addTaperedPrism({
      baseCenter: [site.x, plinthBaseY, site.z],
      height: plinthDepth,
      bottomRadius: topR + 0.85,
      topRadius: topR,
      sides: polySides,
      phaseAngle: Math.PI / polySides - site.yaw,
      capTop: false,
      capBottom: false,
      style: palette.columnMain,
    });
  } else {
    const plinthW = Math.max(6.0, hallW + 2.0 - 0.7);
    const plinthL = Math.max(6.0, compiledLength + 2.0 - 0.7);
    ctx.builder.addBox({
      center: [site.x, plinthBaseY + plinthDepth * 0.5, site.z],
      size: [plinthW, plinthDepth, plinthL],
      rotation: [0, site.yaw, 0],
      style: palette.columnMain,
      skipFaces: ['+y', '-y'],
    });
  }

  // Smooth ground portal aprons flush-overlapped into the floor slab so zero gap exists at thresholds
  const portalApronW = Math.min(13.0, hallW * 0.48);
  const southEdgeZ = isPolygonalFloor ? polyApothem - 0.5 : halfL + 0.6;
  emitPortalApron(ctx, frame, `${idPrefix}_apron_s`, 0, southEdgeZ, 0, 1, portalApronW, palette, partParcelId);
  registerPortal(0, 0, southEdgeZ, 0, -1);

  const northEdgeZ = isPolygonalFloor
    ? -(polyApothem - 0.5)
    : dna.topology === 'cantilevered_cliff_pavilion'
      ? -halfL - 9.2
      : -(halfL + 0.6);
  emitPortalApron(ctx, frame, `${idPrefix}_apron_n`, 0, northEdgeZ, 0, -1, portalApronW, palette, partParcelId);
  registerPortal(0, 0, northEdgeZ, 0, 1);

  const eastEdgeX = isPolygonalFloor
    ? polyApothem - 0.5
    : dna.topology === 'cruciform_hall'
      ? halfW + 6.6
      : halfW + 0.6;
  if (hasEastPortal) {
    emitPortalApron(ctx, frame, `${idPrefix}_apron_e`, eastEdgeX, 0, 1, 0, 11.5, palette, partParcelId);
    registerPortal(eastEdgeX, 0, 0, -1, 0);
  }
  if (hasWestPortal) {
    emitPortalApron(ctx, frame, `${idPrefix}_apron_w`, -eastEdgeX, 0, -1, 0, 11.5, palette, partParcelId);
    registerPortal(-eastEdgeX, 0, 0, 1, 0);
  }

  // Primary grounded colonnade columns along left (-X) and right (+X) lines
  const { columnVariant: colVariant, wallVariant } = resolveStructuralVariants(dna);
  const leftColSlots: Array<{ part: DestructiblePartSpec; z: number } | null> = [];
  const rightColSlots: Array<{ part: DestructiblePartSpec; z: number } | null> = [];
  const leftCols: DestructiblePartSpec[] = [];
  const rightCols: DestructiblePartSpec[] = [];
  const colX = halfW + 0.35;

  for (let i = 0; i <= bayCount; i++) {
    const zPos = -halfL + i * bayLen;
    // Skip any column that would encroach on an open East/West portal centerline (|z| < 6.0m)
    const skipEast = hasEastPortal && Math.abs(zPos) < 6.0;
    const skipWest = hasWestPortal && Math.abs(zPos) < 6.0;

    if (!skipWest) {
      const col = emitStructuralColumn(ctx, frame, {
        localId: `${idPrefix}_col_l_${i}`,
        x: -colX,
        z: zPos,
        topY: vaultSpringY,
        groundDepth: plinthDepth,
        radius: 1.45,
        variant: colVariant,
        mainStyle: palette.columnMain,
        accentStyle: palette.columnAccent,
        leanX: dna.ribLean * 1.4,
        buildStage: 0,
        maxHp: 100,
        parcelId: partParcelId,
      });
      leftCols.push(col);
      leftColSlots.push({ part: col, z: zPos });
    } else {
      leftColSlots.push(null);
    }

    if (!skipEast) {
      const col = emitStructuralColumn(ctx, frame, {
        localId: `${idPrefix}_col_r_${i}`,
        x: colX,
        z: zPos,
        topY: vaultSpringY,
        groundDepth: plinthDepth,
        radius: 1.45,
        variant: colVariant,
        mainStyle: palette.columnMain,
        accentStyle: palette.columnAccent,
        leanX: -dna.ribLean * 1.4,
        buildStage: 0,
        maxHp: 100,
        parcelId: partParcelId,
      });
      rightCols.push(col);
      rightColSlots.push({ part: col, z: zPos });
    } else {
      rightColSlots.push(null);
    }
  }

  // --- STAGE 1: Perimeter Wall Bays & High Overhead Portal Headers ---
  // Only emit wall bays between consecutive non-skipped bay columns whose span stays outside open E/W portals.
  for (let i = 0; i < bayCount; i++) {
    const lA = leftColSlots[i];
    const lB = leftColSlots[i + 1];
    if (lA && lB) {
      const overlapsWestPortal = hasWestPortal && lA.z < 6.2 && lB.z > -6.2;
      if (!overlapsWestPortal) {
        emitWallBay(ctx, frame, {
          localId: `${idPrefix}_wall_l_${i}`,
          x0: -colX,
          z0: lA.z + 1.4,
          x1: -colX,
          z1: lB.z - 1.4,
          baseY: 0,
          topY: tierH + 2.2,
          thickness: 1.35,
          variant: wallVariant,
          mainStyle: palette.wallMain,
          trimStyle: palette.wallTrim,
          buildStage: 1,
          supportParentIds: [lA.part.id, lB.part.id],
          minSupportsRequired: 1,
          maxHp: 80,
          parcelId: partParcelId,
        });
      }
    }

    const rA = rightColSlots[i];
    const rB = rightColSlots[i + 1];
    if (rA && rB) {
      const overlapsEastPortal = hasEastPortal && rA.z < 6.2 && rB.z > -6.2;
      if (!overlapsEastPortal) {
        emitWallBay(ctx, frame, {
          localId: `${idPrefix}_wall_r_${i}`,
          x0: colX,
          z0: rA.z + 1.4,
          x1: colX,
          z1: rB.z - 1.4,
          baseY: 0,
          topY: tierH + 2.2,
          thickness: 1.35,
          variant: wallVariant,
          mainStyle: palette.wallMain,
          trimStyle: palette.wallTrim,
          buildStage: 1,
          supportParentIds: [rA.part.id, rB.part.id],
          minSupportsRequired: 1,
          maxHp: 80,
          parcelId: partParcelId,
        });
      }
    }
  }

  // High overhead portal gateway lintel beams at North & South portals (baseY >= 9.4m -> >= 9.0m drive headroom!)
  const headerBaseY = Math.max(9.6, tierH - 0.35);
  const northSupports = [leftCols[0]?.id, rightCols[0]?.id].filter((id): id is string => Boolean(id));
  const southSupports = [
    leftCols[leftCols.length - 1]?.id,
    rightCols[rightCols.length - 1]?.id,
  ].filter((id): id is string => Boolean(id));

  emitWallBay(ctx, frame, {
    localId: `${idPrefix}_portal_head_n`,
    x0: -colX + 1.2,
    z0: -halfL,
    x1: colX - 1.2,
    z1: -halfL,
    baseY: headerBaseY,
    topY: vaultSpringY + 0.5,
    thickness: 1.65,
    variant: 'braced_chevron',
    mainStyle: palette.vaultSoffit,
    trimStyle: palette.coreGlow,
    buildStage: 1,
    supportParentIds: northSupports,
    minSupportsRequired: Math.min(2, northSupports.length),
    maxHp: 75,
    parcelId: partParcelId,
  });

  emitWallBay(ctx, frame, {
    localId: `${idPrefix}_portal_head_s`,
    x0: -colX + 1.2,
    z0: halfL,
    x1: colX - 1.2,
    z1: halfL,
    baseY: headerBaseY,
    topY: vaultSpringY + 0.5,
    thickness: 1.65,
    variant: 'braced_chevron',
    mainStyle: palette.vaultSoffit,
    trimStyle: palette.coreGlow,
    buildStage: 1,
    supportParentIds: southSupports,
    minSupportsRequired: Math.min(2, southSupports.length),
    maxHp: 75,
    parcelId: partParcelId,
  });

  // --- STAGE 2: Multi-Level Circulation (Ramps, Mezzanines, Cross-Bridges & Skyways) ---
  // Pick a ramp flank side that never blocks an open East/West portal centerline!
  const rampSide: 1 | -1 = !hasWestPortal ? -1 : !hasEastPortal ? 1 : -1;
  const mezzW = Math.max(5.2, Math.min(7.2, halfW * 0.44));
  const mezzX = rampSide * (halfW - mezzW * 0.5 - 0.6);
  const oppMezzX = -mezzX;
  const flankCols = rampSide < 0 ? leftCols : rightCols;
  const oppCols = rampSide < 0 ? rightCols : leftCols;
  const flankSupportIds = [flankCols[0]?.id, flankCols[flankCols.length - 1]?.id].filter(
    (id): id is string => Boolean(id),
  );
  const oppSupportIds = [oppCols[0]?.id, oppCols[oppCols.length - 1]?.id].filter(
    (id): id is string => Boolean(id),
  );
  const allCornerCols = [...flankSupportIds, ...oppSupportIds];

  // For grand_cross_4way (both E and W portals open), place the interior climb ramp safely in the
  // North flank quadrant (z in [-halfL+2, -6.2]) or exterior wrap so E/W portal z=0 stays 100% clear!
  const clearOfEW = hasEastPortal && hasWestPortal;

  if (dna.circulation === 'external_wrap_roof_ramp' || clearOfEW) {
    // Exterior wrap-around ramp climbs cleanly outside the perimeter walls onto Tier-2 balcony
    // (grand_cross_4way uses SW corner wrap so all 4 cardinal portals stay 100% open!)
    emitExternalWrapRoofRamp(ctx, frame, {
      idPrefix,
      sideSign: rampSide,
      halfWidth: halfW,
      halfLength: halfL,
      tierHeight: tierH,
      palette,
      anchorColumnIds: flankSupportIds,
      parcelId: partParcelId,
      cornerWrap: clearOfEW,
    });
    // Interior upper mezzanine deck receiving the wrap ramp
    emitDrivableSlab(ctx, frame, {
      localId: `${idPrefix}_mezz_wrap`,
      kind: 'deck',
      topCenter: [mezzX, tierH, 0],
      width: mezzW,
      depth: compiledLength - 3.0,
      thickness: 1.0,
      topStyle: palette.deckTop,
      underStyle: palette.deckUnder,
      trimStyle: palette.deckTrim,
      sideCurbs: true,
      buildStage: 2,
      supportParentIds: flankSupportIds,
      minSupportsRequired: Math.min(2, flankSupportIds.length),
      maxHp: 80,
      parcelId: partParcelId,
    });
  } else if (dna.circulation === 'dual_deck_stack') {
    // Full-width upper second story deck (clear headroom >= tierH - 1.05 >= 8.95m below!)
    emitDrivableSlab(ctx, frame, {
      localId: `${idPrefix}_upper_deck_stack`,
      kind: 'deck',
      topCenter: [0, tierH, -bayLen * 0.35],
      width: hallW - 1.4,
      depth: compiledLength * 0.62,
      thickness: 1.0,
      topStyle: palette.deckTop,
      underStyle: palette.deckUnder,
      trimStyle: palette.deckTrim,
      sideCurbs: true,
      buildStage: 2,
      supportParentIds: allCornerCols,
      minSupportsRequired: Math.min(2, allCornerCols.length),
      maxHp: 90,
      parcelId: partParcelId,
    });
    // Smooth flanking interior climb ramp up to the stacked second deck
    const rampRun = Math.min(compiledLength - 6, Math.max(22, tierH * 2.35));
    emitDrivableRamp(ctx, frame, {
      localId: `${idPrefix}_stack_ramp`,
      start: [mezzX, 0, halfL - 2.0],
      end: [mezzX, tierH, halfL - 2.0 - rampRun],
      width: Math.min(5.2, mezzW - 0.4),
      thickness: 0.95,
      topStyle: palette.rampTop,
      underStyle: palette.deckUnder,
      sideStyle: palette.deckTrim,
      buildStage: 2,
      supportParentIds: flankSupportIds,
      minSupportsRequired: 1,
      maxHp: 75,
      parcelId: partParcelId,
    });
  } else if (dna.circulation === 'sunken_trench_crossbridge') {
    // Elevated cross-hall skybridge at y = tierH + flanking ascent ramp
    emitDrivableSlab(ctx, frame, {
      localId: `${idPrefix}_crossbridge`,
      kind: 'deck',
      topCenter: [0, tierH, -bayLen * 0.2],
      width: hallW - 1.2,
      depth: 7.4,
      thickness: 1.0,
      topStyle: palette.deckTop,
      underStyle: palette.deckUnder,
      trimStyle: palette.deckTrim,
      sideCurbs: true,
      buildStage: 2,
      supportParentIds: allCornerCols,
      minSupportsRequired: Math.min(2, allCornerCols.length),
      maxHp: 85,
      parcelId: partParcelId,
    });
    const rampRun = Math.min(compiledLength - 6, Math.max(22, tierH * 2.35));
    emitDrivableRamp(ctx, frame, {
      localId: `${idPrefix}_bridge_ramp`,
      start: [mezzX, 0, halfL - 2.0],
      end: [mezzX, tierH, halfL - 2.0 - rampRun],
      width: Math.min(5.2, mezzW - 0.4),
      thickness: 0.95,
      topStyle: palette.rampTop,
      underStyle: palette.deckUnder,
      sideStyle: palette.deckTrim,
      buildStage: 2,
      supportParentIds: flankSupportIds,
      minSupportsRequired: 1,
      maxHp: 75,
      parcelId: partParcelId,
    });
  } else if (
    dna.circulation === 'dual_flanking_mezzanines' ||
    dna.circulation === 'ascending_sanctuary_terraces'
  ) {
    // Twin elevated flanking galleries + connecting upper cross-walk + flanking climb ramp
    const oppY =
      dna.circulation === 'ascending_sanctuary_terraces'
        ? Math.max(9.6, tierH * 0.88)
        : tierH;
    emitDrivableSlab(ctx, frame, {
      localId: `${idPrefix}_mezz_a`,
      kind: 'deck',
      topCenter: [mezzX, tierH, -halfL * 0.22],
      width: mezzW,
      depth: compiledLength * 0.56,
      thickness: 1.0,
      topStyle: palette.deckTop,
      underStyle: palette.deckUnder,
      trimStyle: palette.deckTrim,
      sideCurbs: true,
      buildStage: 2,
      supportParentIds: flankSupportIds,
      minSupportsRequired: Math.min(2, flankSupportIds.length),
      maxHp: 80,
      parcelId: partParcelId,
    });
    emitDrivableSlab(ctx, frame, {
      localId: `${idPrefix}_mezz_b`,
      kind: 'deck',
      topCenter: [oppMezzX, oppY, -halfL * 0.12],
      width: mezzW * 0.92,
      depth: compiledLength * 0.52,
      thickness: 1.0,
      topStyle: palette.deckTop,
      underStyle: palette.deckUnder,
      trimStyle: palette.deckTrim,
      sideCurbs: true,
      buildStage: 2,
      supportParentIds: oppSupportIds,
      minSupportsRequired: Math.min(2, oppSupportIds.length),
      maxHp: 80,
      parcelId: partParcelId,
    });
    // Cross-walk linking the two flanking mezzanines high over the north bay (>= 8.6m headroom!)
    emitDrivableRamp(ctx, frame, {
      localId: `${idPrefix}_mezz_link`,
      start: [mezzX - rampSide * mezzW * 0.45, tierH, -halfL + 4.8],
      end: [oppMezzX + rampSide * mezzW * 0.42, oppY, -halfL + 4.8],
      width: 5.4,
      thickness: 0.95,
      topStyle: palette.deckTop,
      underStyle: palette.deckUnder,
      sideStyle: palette.deckTrim,
      buildStage: 2,
      supportParentIds: northSupports,
      minSupportsRequired: Math.min(2, northSupports.length),
      maxHp: 75,
      parcelId: partParcelId,
    });
    // Climb ramp along primary flank
    const rampRun = Math.min(compiledLength - 5, Math.max(22, tierH * 2.35));
    emitDrivableRamp(ctx, frame, {
      localId: `${idPrefix}_mezz_ramp`,
      start: [mezzX, 0, halfL - 1.8],
      end: [mezzX, tierH, halfL - 1.8 - rampRun],
      width: Math.min(5.0, mezzW - 0.5),
      thickness: 0.95,
      topStyle: palette.rampTop,
      underStyle: palette.deckUnder,
      sideStyle: palette.deckTrim,
      buildStage: 2,
      supportParentIds: flankSupportIds,
      minSupportsRequired: 1,
      maxHp: 75,
      parcelId: partParcelId,
    });
  } else {
    // interior_switchback or spiral_perimeter_deck: 2-flight flank ramp (keeps central x=0 100% open!)
    const midY = tierH * 0.5;
    const midZ = -halfL + 5.0;
    const startZ = halfL - 2.2;
    const rampW = Math.min(4.6, mezzW - 0.6);

    // Lower flight: ground -> mid-landing along flank
    emitDrivableRamp(ctx, frame, {
      localId: `${idPrefix}_switch_lo`,
      start: [mezzX, 0, startZ],
      end: [mezzX, midY, midZ + 3.2],
      width: rampW,
      thickness: 0.95,
      topStyle: palette.rampTop,
      underStyle: palette.deckUnder,
      sideStyle: palette.deckTrim,
      buildStage: 2,
      supportParentIds: flankSupportIds,
      minSupportsRequired: 1,
      maxHp: 75,
      parcelId: partParcelId,
    });

    // Mid-height corner landing platform
    emitDrivableSlab(ctx, frame, {
      localId: `${idPrefix}_switch_mid`,
      kind: 'deck',
      topCenter: [mezzX, midY, midZ],
      width: mezzW + 0.8,
      depth: 6.4,
      thickness: 0.95,
      topStyle: palette.deckTop,
      underStyle: palette.deckUnder,
      trimStyle: palette.deckTrim,
      buildStage: 2,
      supportParentIds: flankSupportIds,
      minSupportsRequired: 1,
      maxHp: 80,
      parcelId: partParcelId,
    });

    // Upper return flight climbing along inner flank lane (stays >= 3.2m clear of x = 0!)
    const upperX = mezzX - rampSide * (rampW * 0.55);
    const upperEndZ = startZ - 4.0;
    emitDrivableRamp(ctx, frame, {
      localId: `${idPrefix}_switch_hi`,
      start: [upperX, midY, midZ + 3.2],
      end: [upperX, tierH, upperEndZ],
      width: rampW - 0.3,
      thickness: 0.95,
      topStyle: palette.rampTop,
      underStyle: palette.deckUnder,
      sideStyle: palette.deckTrim,
      buildStage: 2,
      supportParentIds: flankSupportIds,
      minSupportsRequired: 1,
      maxHp: 75,
      parcelId: partParcelId,
    });

    // Upper Tier-2 balcony overlook deck (+ full-height perimeter bridge for spiral_perimeter_deck)
    emitDrivableSlab(ctx, frame, {
      localId: `${idPrefix}_switch_top`,
      kind: 'deck',
      topCenter: [
        dna.circulation === 'spiral_perimeter_deck' ? 0 : upperX,
        tierH,
        upperEndZ + 2.4,
      ],
      width: dna.circulation === 'spiral_perimeter_deck' ? hallW - 1.6 : mezzW,
      depth: 6.8,
      thickness: 1.0,
      topStyle: palette.deckTop,
      underStyle: palette.deckUnder,
      trimStyle: palette.deckTrim,
      sideCurbs: true,
      buildStage: 2,
      supportParentIds:
        dna.circulation === 'spiral_perimeter_deck' ? southSupports : flankSupportIds,
      minSupportsRequired: Math.min(2, flankSupportIds.length),
      maxHp: 85,
      parcelId: partParcelId,
    });
  }

  // Optional elevated Tier-2 skyway overpass (`staggered_elevation`)
  if (hasElevatedSkyway) {
    const skySide: 1 | -1 = -rampSide as 1 | -1;
    emitElevatedSkywaySpan(ctx, frame, {
      idPrefix,
      attachLocal: [skySide * (halfW - 1.0), tierH, 0],
      outDirLocal: [skySide, 0],
      width: 6.8,
      spanLength: 28,
      palette,
      anchorColumnIds: skySide > 0 ? rightCols.map((c) => c.id) : leftCols.map((c) => c.id),
      parcelId: partParcelId,
    });
  }

  // --- STAGE 3: Soaring Overhead Vault Bays & Exterior Annexes ---
  const vaultParts: DestructiblePartSpec[] = [];
  for (let i = 0; i < bayCount; i++) {
    const bayCenterZ = -halfL + (i + 0.5) * bayLen;
    const lIdx = Math.min(leftCols.length - 1, Math.floor((i / bayCount) * leftCols.length));
    const rIdx = Math.min(rightCols.length - 1, Math.floor((i / bayCount) * rightCols.length));
    const supports = [leftCols[lIdx]?.id, rightCols[rIdx]?.id].filter(
      (id): id is string => Boolean(id),
    );

    vaultParts.push(
      emitVaultBay(ctx, frame, {
        localId: `${idPrefix}_vault_${i}`,
        vaultStyle: dna.vaultStyle,
        centerX: 0,
        centerZ: bayCenterZ,
        spanWidth: hallW + 1.2,
        bayDepth: bayLen - 0.5,
        springY: vaultSpringY,
        peakExtra: dna.roofPeakExtra,
        asymmetryRatio: dna.asymmetryRatio,
        ribLean: dna.ribLean,
        outerStyle: palette.vaultOuter,
        innerStyle: palette.vaultInner,
        soffitStyle: palette.vaultSoffit,
        accentStyle: palette.coreGlow,
        buildStage: 3,
        supportParentIds: supports,
        minSupportsRequired: Math.min(2, supports.length),
        maxHp: 75,
        parcelId: partParcelId,
      }),
    );
  }

  // Exterior architectural annex modules (0..3 picks)
  for (let i = 0; i < dna.annexes.length; i++) {
    emitAnnexModule(
      ctx,
      frame,
      dna.annexes[i]!,
      i,
      halfW,
      halfL,
      tierH,
      vaultSpringY,
      dna.roofPeakExtra,
      palette,
      leftCols,
      rightCols,
      idPrefix,
      partParcelId,
      hasEastPortal,
      hasWestPortal,
    );
  }

  // --- STAGE 4: Interior Centerpiece / Crown ---
  emitInteriorCenterpiece(
    ctx,
    frame,
    dna,
    halfW,
    halfL,
    tierH,
    vaultSpringY,
    palette,
    vaultParts.map((v) => v.id),
    floorIds,
    idPrefix,
    partParcelId,
  );

  const initialStage = resolveInitialMegastructureStage(ctx.sx, ctx.sz, ctx.seed);

  return {
    id: megastructureId,
    sx: ctx.sx,
    sz: ctx.sz,
    center: [site.x, site.y, site.z],
    radius: footprintRadius,
    biomeId: dna.biomeId,
    dna,
    portalEntries,
    initialStage,
    currentStage: initialStage,
    graftCount: 0,
  };
}

/**
 * Emits 1 deterministic combinatorial enterable indoor megastructure for the sector,
 * registers its `MegastructureMeta` on `ctx.megastructures`, and returns it (or null if
 * no clear grounded site exists in an extreme rift sector).
 */
export function emitSectorMegastructure(
  ctx: SectorGenContext,
  biomeId: BiomeId,
): MegastructureMeta | null {
  const dna = synthesizeMegastructureDNA(ctx.sx, ctx.sz, 0, biomeId, ctx.seed);
  const compiledLength = Math.min(54, dna.bayCount * dna.bayLength);
  const halfW = Math.min(32, Math.max(24, dna.hallWidth)) * 0.5;
  const halfL = compiledLength * 0.5;

  const site = findMegastructureSite(ctx, dna, halfW, halfL);
  if (!site) return null;

  const meta = compileMegastructure(ctx, site, dna, 0);
  ctx.addMegastructure(meta);
  return meta;
}
