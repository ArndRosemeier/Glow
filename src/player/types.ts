import * as THREE from 'three';

/** Shared world surface query result consumed by player physics, camera floor clamping, and bolts. */
export interface SurfaceSample {
  height: number;
  normal: THREE.Vector3;
  surfaceType: 'highway' | 'plate' | 'canyon' | 'abyss';
  slope: number;
  biomeId: string;
}

export type HitSurfaceClass = 'destructible' | 'actor' | 'mirror' | 'indestructible';

/** Shared world raycast hit result against solid world geometry, structures, and actors. */
export interface WorldHit {
  point: THREE.Vector3;
  normal: THREE.Vector3;
  distance: number;
  structureId?: string;
  actorId?: string;
  actorRole?: string;
  surfaceClass?: HitSurfaceClass;
}

/** Shared contract implemented by SectorManager so player systems stay decoupled from world generation. */
export interface CeilingSample {
  height: number;
  normal: THREE.Vector3;
  sourceId: string;
}

export interface HorizontalCollisionResult {
  pushX: number;
  pushZ: number;
  normalX: number;
  normalZ: number;
  elasticBumperId?: string;
}

export interface SolidRimTarget {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly dist: number;
}

export type PlayerFormId = 'cycle' | 'hover_prism' | 'delta_wing' | 'siege_monolith';

export const ALL_PLAYER_FORM_IDS: readonly PlayerFormId[] = [
  'cycle',
  'hover_prism',
  'delta_wing',
  'siege_monolith',
];

import type {
  MoveEntityOptions,
  MoveEntityResult,
  StepProjectileOptions,
  StepProjectileResult,
} from '../world/entityMotion.ts';

export interface WorldQuery {
  sampleSurface(x: number, z: number, referenceY?: number, maxStepUp?: number): SurfaceSample;
  sampleCeiling?(
    x: number,
    y: number,
    z: number,
    radius?: number,
    maxSearchHeight?: number,
  ): CeilingSample | null;
  raycast(origin: THREE.Vector3, direction: THREE.Vector3, maxDistance: number): WorldHit | null;
  raycastWalls?(
    origin: THREE.Vector3,
    dir: THREE.Vector3,
    maxDist: number,
  ): { distance: number; point: THREE.Vector3; normal: THREE.Vector3 } | null;
  resolveHorizontalCollision?(
    x: number,
    y: number,
    z: number,
    radius: number,
    stepUpClearance?: number,
    playerHeight?: number,
    maxWallNormalY?: number,
  ): HorizontalCollisionResult | null;
  moveEntity?(
    position: THREE.Vector3,
    delta: THREE.Vector3,
    opts: MoveEntityOptions,
    out?: MoveEntityResult,
  ): MoveEntityResult;
  stepProjectile?(
    prevPos: THREE.Vector3,
    nextPos: THREE.Vector3,
    opts?: StepProjectileOptions,
    out?: StepProjectileResult,
  ): StepProjectileResult;
  hasLineOfSight?(
    from: THREE.Vector3,
    to: THREE.Vector3,
    targetMargin?: number,
    ignoreSourceId?: string,
  ): boolean;
  findNearestSolidRim?(x: number, z: number): SolidRimTarget | null;
  getActivePerimeterExtent?(): number;
  getOverheadCeilingAgl?(): number | null;
  getOverheadCeilingWorldY?(): number | null;
}

export type GameMode = 'normal' | 'sandbox' | 'rogue';

/** Vertical altitude threshold below which the player derezzes into the sub-grid abyss. */
export const DEREZZ_Y = -48;

/** Continuous + edge-triggered player control input state. */
export interface PlayerInputState {
  forward: boolean;
  backward: boolean;
  left: boolean;
  right: boolean;
  boost: boolean;
  jump: boolean;
  descend?: boolean;
  fire: boolean;
  /** Optional RMB mouse-steering yaw turn delta in radians for this frame (+left, -right). */
  steerYawDelta?: number;
  /** Optional RMB mouse-steering pitch/altitude delta in radians for this frame (+up/climb, -down/dive). */
  steerPitchDelta?: number;
  /** True while right mouse button steering is held (preserves flyer pitch hold without auto-level fight). */
  mouseSteerActive?: boolean;
  /**
   * Optional active camera look pitch in radians (+up, -down) for camera-directed 3D flight
   * in flying/hovering forms (`hover_prism`, `delta_wing`). Omitted while free-looking (`Alt`/`MMB`).
   */
  cameraPitch?: number;
  /** Optional analog throttle in [-1..1] (+forward, -backward) from touch thumbstick; falls back to digital forward/backward when omitted. */
  analogThrottle?: number;
  /** Optional analog steering in [-1..1] (+left, -right) from touch thumbstick; falls back to digital left/right when omitted. */
  analogSteer?: number;
}

/** Persistent telemetry metrics tracked during an active run. */
export interface RunTelemetry {
  distanceTravelled: number;
  boltsFired: number;
  topSpeed: number;
  elapsedSeconds: number;
  biomesVisited: Set<string>;
  currentBiomeId: string;
}

/** Immutable snapshot of a run's telemetry (safe for HUD display & game-over summaries). */
export interface RunTelemetrySummary {
  readonly distanceTravelled: number;
  readonly boltsFired: number;
  readonly topSpeed: number;
  readonly elapsedSeconds: number;
  readonly biomesVisited: readonly string[];
  readonly currentBiomeId: string;
}

/** Read-only vehicle motion state passed to forms, camera rig, audio hum, and HUD. */
export interface CycleMotionState {
  readonly position: THREE.Vector3;
  readonly velocity: THREE.Vector3;
  readonly forward: THREE.Vector3;
  readonly surfaceNormal: THREE.Vector3;
  readonly speed: number;
  readonly forwardSpeed: number;
  readonly maxSpeed: number;
  readonly yaw: number;
  readonly aimYaw?: number;
  readonly bankAngle: number;
  readonly pitchAngle: number;
  readonly grounded: boolean;
  readonly boosting: boolean;
  readonly airtime: number;
  readonly respawnFlash: number;
  readonly formId?: PlayerFormId;
  readonly morphFlash?: number;
  readonly altitude?: number;
  readonly integrity?: number;
  readonly maxIntegrity?: number;
  readonly shield?: number;
  readonly maxShield?: number;
  readonly damageFlash?: number;
  readonly abyssSlingshotActive?: boolean;
  readonly overspeedBoostRemaining?: number;
  readonly surfaceType: SurfaceSample['surfaceType'];
  readonly biomeId: string;
  readonly mode: GameMode;
  readonly isGameOver: boolean;
  readonly derezzCount: number;
  readonly reassembling?: boolean;
  readonly reassemblyProgress?: number;
  readonly reassemblyRemainingSec?: number;
  readonly reassemblyBaseName?: string;
}

/** Clamps a numeric scalar to [min, max]. */
export function clampScalar(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

/** Frame-rate independent exponential smoothing factor in [0, 1]. */
export function expDampFactor(lambda: number, dt: number): number {
  if (dt <= 0) return 0;
  return 1 - Math.exp(-lambda * dt);
}
