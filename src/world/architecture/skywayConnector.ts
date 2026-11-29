import type { DestructiblePartSpec, SectorGenContext } from '../sectorTypes.ts';
import { sampleGroundedElevation } from '../biomes/biomeHelpers.ts';
import {
  emitDrivableRamp,
  emitDrivableSlab,
  emitStructuralColumn,
  frameToWorld,
  type MegastructureFrame,
  type MegastructurePalette,
} from './primitives3D.ts';

export interface ExternalWrapRampOptions {
  readonly idPrefix: string;
  readonly sideSign: 1 | -1;
  readonly halfWidth: number;
  readonly halfLength: number;
  readonly tierHeight: number;
  readonly palette: MegastructurePalette;
  readonly anchorColumnIds: readonly string[];
  readonly parcelId: string | null;
  /** When true (4-way portals), wraps strictly around the SW outer corner to keep all 4 portals clear. */
  readonly cornerWrap?: boolean;
}

/**
 * Emits a sweeping exterior wrap-around climb ramp (`external_wrap_roof_ramp`) running outside
 * the hall perimeter from ground (`y = 0`) via a mid-landing (`tierHeight * 0.5`) to the Tier-2
 * balcony (`y = tierHeight`), supported by grounded destructible piers (`slope <= 23 deg`).
 */
export function emitExternalWrapRoofRamp(
  ctx: SectorGenContext,
  frame: MegastructureFrame,
  opts: ExternalWrapRampOptions,
): DestructiblePartSpec[] {
  const parts: DestructiblePartSpec[] = [];
  const s = opts.sideSign;
  const corner = Boolean(opts.cornerWrap);
  const rampW = corner ? 5.2 : 5.6;
  const midY = opts.tierHeight * 0.5;

  const laneX = s * (opts.halfWidth + rampW * 0.5 + 1.4);
  const zBack = -Math.max(10, opts.halfLength - 3.5);
  const zFront = Math.max(10, opts.halfLength - 3.5);

  const southZ = opts.halfLength + 4.2;
  const westX = -(opts.halfWidth + 6.4);
  const cornerEndZ = Math.max(8.8, opts.halfLength - 9.0);

  const pierMidX = corner ? westX : laneX + s * 1.4;
  const pierMidZ = corner ? southZ : zBack;
  const pierTopX = corner ? westX : laneX + s * 1.4;
  const pierTopZ = corner ? cornerEndZ : zFront;

  // Grounded exterior piers supporting mid-landing and upper balcony (Stage 0)
  const pierMid = emitStructuralColumn(ctx, frame, {
    localId: `${opts.idPrefix}_wrap_pier_mid`,
    x: pierMidX,
    z: pierMidZ,
    topY: midY - 0.1,
    radius: 1.15,
    variant: 'tapered_pylon',
    mainStyle: opts.palette.columnMain,
    accentStyle: opts.palette.columnAccent,
    buildStage: 0,
    maxHp: 85,
    parcelId: opts.parcelId,
  });
  const pierTop = emitStructuralColumn(ctx, frame, {
    localId: `${opts.idPrefix}_wrap_pier_top`,
    x: pierTopX,
    z: pierTopZ,
    topY: opts.tierHeight - 0.1,
    radius: 1.25,
    variant: 'tapered_pylon',
    mainStyle: opts.palette.columnMain,
    accentStyle: opts.palette.columnAccent,
    buildStage: 0,
    maxHp: 90,
    parcelId: opts.parcelId,
  });
  parts.push(pierMid, pierTop);

  const supportMid =
    opts.anchorColumnIds.length > 0 ? [pierMid.id, opts.anchorColumnIds[0]!] : [pierMid.id];
  const supportTop =
    opts.anchorColumnIds.length > 0
      ? [pierTop.id, opts.anchorColumnIds[opts.anchorColumnIds.length - 1]!]
      : [pierTop.id];

  // Lower exterior climb flight: ground -> mid-landing (dynamically rooted to hillside terrain)
  const wrapStartX = corner ? -7.6 : laneX;
  const wrapStartZ = corner ? southZ : zFront - 1.5;
  const worldWrapStart = frameToWorld(frame, [wrapStartX, 0, wrapStartZ]);
  const wrapStartGround = sampleGroundedElevation(worldWrapStart[0], worldWrapStart[2], ctx.seed);
  const wrapStartLocalY =
    wrapStartGround !== null
      ? Math.max(-10.0, Math.min(0.1, wrapStartGround - frame.originY - 0.1))
      : 0;
  parts.push(
    emitDrivableRamp(ctx, frame, {
      localId: `${opts.idPrefix}_wrap_ramp_lo`,
      start: [wrapStartX, wrapStartLocalY, wrapStartZ],
      end: corner ? [westX + 2.8, midY, southZ] : [laneX, midY, zBack + 3.2],
      width: rampW,
      thickness: 0.95,
      topStyle: opts.palette.rampTop,
      underStyle: opts.palette.deckUnder,
      sideStyle: opts.palette.deckTrim,
      buildStage: 2,
      supportParentIds: supportMid,
      minSupportsRequired: 1,
      maxHp: 75,
      parcelId: opts.parcelId,
    }),
  );

  // Mid-height exterior turnaround landing
  parts.push(
    emitDrivableSlab(ctx, frame, {
      localId: `${opts.idPrefix}_wrap_mid_land`,
      kind: 'deck',
      topCenter: corner ? [westX, midY, southZ] : [laneX + s * 0.9, midY, zBack],
      width: corner ? 6.4 : rampW + 2.8,
      depth: corner ? 6.4 : 6.8,
      thickness: 0.95,
      topStyle: opts.palette.deckTop,
      underStyle: opts.palette.deckUnder,
      trimStyle: opts.palette.deckTrim,
      sideCurbs: false,
      buildStage: 2,
      supportParentIds: supportMid,
      minSupportsRequired: 1,
      maxHp: 80,
      parcelId: opts.parcelId,
    }),
  );

  // Upper climb flight: mid-landing -> Tier-2 deck balcony
  const upperX = laneX + s * 2.2;
  parts.push(
    emitDrivableRamp(ctx, frame, {
      localId: `${opts.idPrefix}_wrap_ramp_hi`,
      start: corner ? [westX, midY, southZ - 2.8] : [upperX, midY, zBack + 3.2],
      end: corner ? [westX, opts.tierHeight, cornerEndZ] : [upperX, opts.tierHeight, zFront - 3.2],
      width: corner ? rampW : rampW - 0.4,
      thickness: 0.95,
      topStyle: opts.palette.rampTop,
      underStyle: opts.palette.deckUnder,
      sideStyle: opts.palette.deckTrim,
      buildStage: 2,
      supportParentIds: supportTop,
      minSupportsRequired: 1,
      maxHp: 75,
      parcelId: opts.parcelId,
    }),
  );

  // Tier-2 bridge stub connecting the exterior wrap ramp directly onto the hall's upper mezzanine/deck
  const bridgeSpan = corner ? 8.6 : Math.abs(upperX) - opts.halfWidth + 4.8;
  const bridgeCenterX = corner
    ? -(opts.halfWidth + 2.6)
    : s * (opts.halfWidth + (Math.abs(upperX) - opts.halfWidth) * 0.5 - 0.6);
  parts.push(
    emitDrivableSlab(ctx, frame, {
      localId: `${opts.idPrefix}_wrap_top_bridge`,
      kind: 'deck',
      topCenter: [bridgeCenterX, opts.tierHeight, corner ? cornerEndZ : zFront],
      width: Math.max(6.0, bridgeSpan),
      depth: corner ? 6.0 : 6.6,
      thickness: 1.0,
      topStyle: opts.palette.deckTop,
      underStyle: opts.palette.deckUnder,
      trimStyle: opts.palette.deckTrim,
      sideCurbs: false,
      buildStage: 2,
      supportParentIds: supportTop,
      minSupportsRequired: 1,
      maxHp: 85,
      parcelId: opts.parcelId,
    }),
  );

  return parts;
}

export interface ElevatedSkywayOptions {
  readonly idPrefix: string;
  /** Local attachment point on the upper tier (`x, y, z`). */
  readonly attachLocal: readonly [number, number, number];
  /** Local horizontal outward unit direction `(dx, dz)`. */
  readonly outDirLocal: readonly [number, number];
  readonly width: number;
  readonly spanLength: number;
  readonly palette: MegastructurePalette;
  readonly anchorColumnIds: readonly string[];
  readonly parcelId: string | null;
}

/**
 * Emits an elevated Tier-2 skyway overpass span (`staggered_elevation`) projecting outward
 * from an upper hall deck on destructible piers and descending gently to grounded terrain.
 */
export function emitElevatedSkywaySpan(
  ctx: SectorGenContext,
  frame: MegastructureFrame,
  opts: ElevatedSkywayOptions,
): DestructiblePartSpec[] {
  const parts: DestructiblePartSpec[] = [];
  const [ax, ay, az] = opts.attachLocal;
  const [dx, dz] = opts.outDirLocal;
  const dirLen = Math.max(1e-4, Math.hypot(dx, dz));
  const ux = dx / dirLen;
  const uz = dz / dirLen;

  // Compute an exterior touchdown point that stays grounded and within <= 23 deg slope
  const flatLen = Math.min(8.0, opts.spanLength * 0.34);
  const rampRun = Math.max(ay * 2.35, opts.spanLength - flatLen);

  const midX = ax + ux * flatLen;
  const midZ = az + uz * flatLen;
  const footX = midX + ux * rampRun;
  const footZ = midZ + uz * rampRun;

  const worldFoot = frameToWorld(frame, [footX, 0, footZ]);
  const groundAtFoot = sampleGroundedElevation(worldFoot[0], worldFoot[2], ctx.seed);
  if (groundAtFoot === null) {
    // Abort exterior ramp only if touchdown lands directly inside a rare fault rift
    return parts;
  }
  const footLocalY = Math.max(-10.0, Math.min(ay - 2.0, groundAtFoot - frame.originY + 0.15));

  // Grounded pier beneath the skyway elbow (Stage 0)
  const pier = emitStructuralColumn(ctx, frame, {
    localId: `${opts.idPrefix}_skyway_pier`,
    x: midX,
    z: midZ,
    topY: ay - 0.2,
    radius: 1.3,
    variant: 'y_buttress',
    mainStyle: opts.palette.columnMain,
    accentStyle: opts.palette.columnAccent,
    buildStage: 0,
    maxHp: 95,
    parcelId: opts.parcelId,
  });
  parts.push(pier);

  const spanParents =
    opts.anchorColumnIds.length > 0 ? [pier.id, opts.anchorColumnIds[0]!] : [pier.id];

  // Elevated overpass bridge deck from hall rim to skyway pier
  parts.push(
    emitDrivableRamp(ctx, frame, {
      localId: `${opts.idPrefix}_skyway_span`,
      start: [ax, ay, az],
      end: [midX, ay, midZ],
      width: opts.width,
      thickness: 1.05,
      topStyle: opts.palette.deckTop,
      underStyle: opts.palette.deckUnder,
      sideStyle: opts.palette.deckTrim,
      buildStage: 2,
      supportParentIds: spanParents,
      minSupportsRequired: 2,
      maxHp: 85,
      parcelId: opts.parcelId,
    }),
  );

  // Sweeping descending approach ramp down to surrounding terrain
  parts.push(
    emitDrivableRamp(ctx, frame, {
      localId: `${opts.idPrefix}_skyway_approach`,
      start: [midX, ay, midZ],
      end: [footX, footLocalY, footZ],
      width: opts.width,
      thickness: 0.95,
      topStyle: opts.palette.rampTop,
      underStyle: opts.palette.deckUnder,
      sideStyle: opts.palette.deckTrim,
      buildStage: 2,
      supportParentIds: [pier.id],
      minSupportsRequired: 1,
      maxHp: 80,
      parcelId: opts.parcelId,
    }),
  );

  return parts;
}
