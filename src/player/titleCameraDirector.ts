import * as THREE from 'three';
import {
  evaluateEWHighway,
  evaluateNSHighway,
  getMountainTunnelsForSector,
  getRegionalCenterpieceForSector,
} from '../world/index.ts';
import { clampScalar } from './types.ts';

export type TitleCameraShotId = 'spawn_peaks' | 'sky_viaduct' | 'halo_ring' | 'bore_tunnel';

export const TITLE_SHOT_DURATION_SEC = 11.0;
export const TITLE_CUT_FADE_SEC = 0.55;
export const TITLE_PREWARM_LEAD_SEC = 1.5;
export const TITLE_MIN_GROUND_CLEARANCE_M = 4.5;

export interface TitleCameraShotMeta {
  readonly id: TitleCameraShotId;
  readonly index: number;
  readonly code: string;
  readonly caption: string;
  readonly subtitle: string;
  readonly durationSec: number;
  readonly focusAnchor: readonly [number, number, number];
}

export const TITLE_CAMERA_SHOTS: readonly TitleCameraShotMeta[] = [
  {
    id: 'spawn_peaks',
    index: 0,
    code: '01',
    caption: 'ORIGAMI REACH PEAKS',
    subtitle: 'Spawn Arterial Highway & 88-122m Framing Peaks',
    durationSec: TITLE_SHOT_DURATION_SEC,
    focusAnchor: [0, 6, -20],
  },
  {
    id: 'sky_viaduct',
    index: 1,
    code: '02',
    caption: 'Y-PORTAL SKY-VIADUCT',
    subtitle: 'Twin Splayed Piers & Sunken Valley Sweep',
    durationSec: TITLE_SHOT_DURATION_SEC,
    focusAnchor: [0, 10, -160],
  },
  {
    id: 'halo_ring',
    index: 2,
    code: '03',
    caption: 'TILTED BROKEN HALO RING',
    subtitle: '208m Colossal Monumental Orbit',
    durationSec: TITLE_SHOT_DURATION_SEC,
    focusAnchor: [148, 60, -264],
  },
  {
    id: 'bore_tunnel',
    index: 3,
    code: '04',
    caption: 'ORIGAMI MOUNTAIN BORE',
    subtitle: '152m Hexagonal Tunnel & Megastructure Pass',
    durationSec: TITLE_SHOT_DURATION_SEC,
    focusAnchor: [-100, 14, 0],
  },
] as const;

export const TITLE_TOUR_TOTAL_DURATION_SEC = TITLE_CAMERA_SHOTS.reduce(
  (sum, s) => sum + s.durationSec,
  0,
);

export type TitleCameraGroundSampler = (x: number, z: number, referenceY?: number) => number;

export interface TitleCameraDirectorOptions {
  seed?: number;
  spawnPos?: { readonly x: number; readonly y: number; readonly z: number };
}

export interface TitleCameraFrame {
  readonly shot: TitleCameraShotMeta;
  readonly nextShot: TitleCameraShotMeta;
  readonly shotLocalTime: number;
  readonly shotProgress: number;
  readonly timeUntilCut: number;
  readonly position: THREE.Vector3;
  readonly lookAt: THREE.Vector3;
  readonly focusAnchor: THREE.Vector3;
  readonly prewarmAnchor: THREE.Vector3 | null;
  readonly cutFade: number;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function smoothstep01(t: number): number {
  const c = clampScalar(t, 0, 1);
  return c * c * (3 - 2 * c);
}

/** Gentle cinematic ease combining linear cruise with soft S-curve acceleration at shot ends. */
function cinematicEase(t: number): number {
  const c = clampScalar(t, 0, 1);
  const s = smoothstep01(c);
  return c * 0.55 + s * 0.45;
}

/**
 * Drives Glow's 4-Vista Cinematic Title Screen Camera Tour across the live 3D world:
 * 1. `spawn_peaks` — Low crane curving past the gleaming Vector Cycle & Origami framing peaks
 * 2. `sky_viaduct` — Parallel aerial sweep along the `(0, -160)` twin Y-portal Sky-Viaduct
 * 3. `halo_ring`   — Wide orbital sweep around the colossal 208m Tilted Broken Halo Ring in `(1, -2)`
 * 4. `bore_tunnel` — Dramatic glide out of the 152m hexagonal Mountain Bore Tunnel east mouth in `(-1, 0)`
 */
export class TitleCameraDirector {
  private seed: number = 42019;
  private spawnX: number = 0;
  private spawnY: number = 0;
  private spawnZ: number = 36;
  private haloCenter: readonly [number, number, number] = [148, 33.15, -264];
  private haloYaw: number = 0.42;
  private tunnelEndX: number = -84;

  private tourTime = 0;
  private elapsedSinceJump = 0;
  private hasCycledOnce = false;
  private manualFadeInRemaining = 0;
  private lastShotIndex = 0;

  private readonly outPos = new THREE.Vector3();
  private readonly outLook = new THREE.Vector3();
  private readonly outFocus = new THREE.Vector3();
  private readonly outPrewarm = new THREE.Vector3();

  constructor(options: TitleCameraDirectorOptions = {}) {
    this.setSeed(options.seed ?? 42019, options.spawnPos);
  }

  /** Re-anchors title vistas deterministically to a new world seed. */
  setSeed(seed: number, spawnPos?: { readonly x: number; readonly y: number; readonly z: number }): void {
    this.seed = Number.isFinite(seed) ? Math.trunc(seed) : 42019;

    const spawnHw = evaluateNSHighway(36, 0, this.seed);
    this.spawnX = spawnPos?.x ?? spawnHw.offset;
    this.spawnY = spawnPos?.y ?? spawnHw.height;
    this.spawnZ = spawnPos?.z ?? 36;

    const cp = getRegionalCenterpieceForSector(1, -2, 'origamiReach', this.seed);
    this.haloCenter = cp ? cp.center : [148, 33.15, -264];
    this.haloYaw = cp ? cp.yaw : 0.42;

    const tunnel = getMountainTunnelsForSector(-1, 0, this.seed)[0];
    this.tunnelEndX = tunnel ? tunnel.endX : -84;
  }

  get currentShotIndex(): number {
    return this.resolveShotAt(this.tourTime).shot.index;
  }

  get currentShotId(): TitleCameraShotId {
    return this.resolveShotAt(this.tourTime).shot.id;
  }

  get currentShotMeta(): TitleCameraShotMeta {
    return this.resolveShotAt(this.tourTime).shot;
  }

  get elapsedTourTime(): number {
    return this.tourTime;
  }

  /** Resets the tour cleanly back to Shot 0 (`spawn_peaks`) with zero cut veil. */
  reset(): void {
    this.tourTime = 0;
    this.elapsedSinceJump = 0;
    this.hasCycledOnce = false;
    this.manualFadeInRemaining = 0;
    this.lastShotIndex = 0;
  }

  /**
   * Jumps directly to shot `index` (wrapped cleanly mod 4).
   * Pass `smoothFade = true` for interactive UI clicks (`NEXT VISTA`) or `false` (default)
   * for crisp instant debug/verification framing.
   */
  selectShot(index: number, smoothFade = false): TitleCameraShotMeta {
    const count = TITLE_CAMERA_SHOTS.length;
    const safeIdx = Number.isFinite(index) ? ((Math.floor(index) % count) + count) % count : 0;
    let offset = 0;
    for (let i = 0; i < safeIdx; i++) {
      offset += TITLE_CAMERA_SHOTS[i]!.durationSec;
    }
    this.tourTime = offset;
    this.elapsedSinceJump = 0;
    this.hasCycledOnce = false;
    this.manualFadeInRemaining = smoothFade ? TITLE_CUT_FADE_SEC * 0.5 : 0;
    this.lastShotIndex = safeIdx;
    return TITLE_CAMERA_SHOTS[safeIdx]!;
  }

  /** Advances cleanly to the next vista in the 4-shot tour with a silky obsidian fade-in dip. */
  nextShot(): TitleCameraShotMeta {
    return this.selectShot(this.currentShotIndex + 1, true);
  }

  /** Advances the cinematic tour clock by `dt` seconds and returns the evaluated camera frame. */
  update(dt: number, sampleGroundY?: TitleCameraGroundSampler): TitleCameraFrame {
    const safeDt = Number.isFinite(dt) ? clampScalar(dt, 0, 0.25) : 0;
    const prevIdx = this.lastShotIndex;
    this.tourTime = (this.tourTime + safeDt) % TITLE_TOUR_TOTAL_DURATION_SEC;
    if (this.tourTime < 0) {
      this.tourTime += TITLE_TOUR_TOTAL_DURATION_SEC;
    }
    this.elapsedSinceJump += safeDt;
    if (this.manualFadeInRemaining > 0) {
      this.manualFadeInRemaining = Math.max(0, this.manualFadeInRemaining - safeDt);
    }

    const resolved = this.resolveShotAt(this.tourTime);
    if (resolved.shot.index !== prevIdx) {
      this.hasCycledOnce = true;
      this.lastShotIndex = resolved.shot.index;
    }

    return this.evaluateResolved(resolved, sampleGroundY);
  }

  /** Pure evaluation at the current tour clock without advancing time. */
  evaluateCurrent(sampleGroundY?: TitleCameraGroundSampler): TitleCameraFrame {
    return this.evaluateResolved(this.resolveShotAt(this.tourTime), sampleGroundY);
  }

  /** Applies the evaluated cinematic frame directly onto a Three.js PerspectiveCamera. */
  applyToCamera(camera: THREE.PerspectiveCamera, frame: TitleCameraFrame): void {
    camera.position.copy(frame.position);
    camera.lookAt(frame.lookAt);
    camera.updateMatrixWorld(true);
  }

  private resolveShotAt(timeSec: number): {
    shot: TitleCameraShotMeta;
    nextShot: TitleCameraShotMeta;
    localTime: number;
  } {
    const wrapped =
      ((timeSec % TITLE_TOUR_TOTAL_DURATION_SEC) + TITLE_TOUR_TOTAL_DURATION_SEC) %
      TITLE_TOUR_TOTAL_DURATION_SEC;
    let accum = 0;
    for (let i = 0; i < TITLE_CAMERA_SHOTS.length; i++) {
      const shot = TITLE_CAMERA_SHOTS[i]!;
      if (wrapped < accum + shot.durationSec || i === TITLE_CAMERA_SHOTS.length - 1) {
        const nextShot = TITLE_CAMERA_SHOTS[(i + 1) % TITLE_CAMERA_SHOTS.length]!;
        return {
          shot,
          nextShot,
          localTime: clampScalar(wrapped - accum, 0, shot.durationSec),
        };
      }
      accum += shot.durationSec;
    }
    return {
      shot: TITLE_CAMERA_SHOTS[0]!,
      nextShot: TITLE_CAMERA_SHOTS[1]!,
      localTime: 0,
    };
  }

  private evaluateResolved(
    resolved: { shot: TitleCameraShotMeta; nextShot: TitleCameraShotMeta; localTime: number },
    sampleGroundY?: TitleCameraGroundSampler,
  ): TitleCameraFrame {
    const { shot, nextShot, localTime } = resolved;
    const progress = clampScalar(localTime / Math.max(0.001, shot.durationSec), 0, 1);
    const u = cinematicEase(progress);
    const timeUntilCut = Math.max(0, shot.durationSec - localTime);

    this.evaluateShotPose(shot.id, u, this.outPos, this.outLook);

    // Terrain clearance safety clamp: camera NEVER clips into ground or mountain slopes
    if (sampleGroundY) {
      const groundY = sampleGroundY(this.outPos.x, this.outPos.z, this.outPos.y);
      if (Number.isFinite(groundY)) {
        const minSafeY = groundY + TITLE_MIN_GROUND_CLEARANCE_M;
        if (this.outPos.y < minSafeY) {
          this.outPos.y = minSafeY;
        }
      }
    }

    // Smooth obsidian transition dip ONLY around shot cuts (never dims initial boot frame)
    const halfFade = TITLE_CUT_FADE_SEC * 0.5;
    let cutFade = 0;
    if (timeUntilCut < halfFade) {
      cutFade = Math.max(cutFade, smoothstep01(1 - timeUntilCut / halfFade));
    }
    if (this.hasCycledOnce && localTime < halfFade) {
      cutFade = Math.max(cutFade, smoothstep01(1 - localTime / halfFade));
    }
    if (this.manualFadeInRemaining > 0) {
      cutFade = Math.max(cutFade, smoothstep01(this.manualFadeInRemaining / halfFade));
    }
    cutFade = clampScalar(cutFade, 0, 1);

    this.outFocus.set(shot.focusAnchor[0], shot.focusAnchor[1], shot.focusAnchor[2]);
    const prewarmAnchor =
      timeUntilCut <= TITLE_PREWARM_LEAD_SEC
        ? this.outPrewarm.set(
            nextShot.focusAnchor[0],
            nextShot.focusAnchor[1],
            nextShot.focusAnchor[2],
          )
        : null;

    return {
      shot,
      nextShot,
      shotLocalTime: localTime,
      shotProgress: progress,
      timeUntilCut,
      position: this.outPos,
      lookAt: this.outLook,
      focusAnchor: this.outFocus,
      prewarmAnchor,
      cutFade,
    };
  }

  private evaluateShotPose(
    shotId: TitleCameraShotId,
    u: number,
    outPos: THREE.Vector3,
    outLook: THREE.Vector3,
  ): void {
    if (shotId === 'spawn_peaks') {
      // Sweeping low crane curving past the gleaming Vector Cycle on the Spawn Arterial highway,
      // rising smoothly from y ~10m -> 24m to reveal the 88-122m Origami peaks & emerald bumper
      const arcAngle = lerp(-0.46, 0.54, u);
      const radius = lerp(16.5, 29.0, u);
      const camX = this.spawnX - Math.sin(arcAngle) * radius;
      const camZ = this.spawnZ + Math.cos(arcAngle) * radius;
      const camY = Math.max(10.0, this.spawnY + 3.8) + lerp(0.0, 14.0, u);

      const lookX = this.spawnX + lerp(-2.5, -8.5, u);
      const lookY = this.spawnY + lerp(3.4, 17.5, u);
      const lookZ = this.spawnZ - lerp(28.0, 86.0, u);

      outPos.set(camX, camY, camZ);
      outLook.set(lookX, lookY, lookZ);
      return;
    }

    if (shotId === 'sky_viaduct') {
      // Sweeping aerial dolly gliding parallel along the (0, -160) twin Y-portal Sky-Viaduct
      // framing both the glowing bridge deck and towering piers descending into the deep valley
      const camZ = lerp(-104, -194, u);
      const hw = evaluateNSHighway(camZ, 0, this.seed);
      const aheadZ = camZ - 34;
      const aheadHw = evaluateNSHighway(aheadZ, 0, this.seed);

      const sideOffset = lerp(52, 42, u);
      const camX = hw.offset + sideOffset;
      const camY = hw.height + lerp(6.8, 15.5, u);

      const lookX = aheadHw.offset - 8;
      const lookY = aheadHw.height - 2.0 + lerp(0, 4.0, u);
      outPos.set(camX, camY, camZ);
      outLook.set(lookX, lookY, aheadZ);
      return;
    }

    if (shotId === 'halo_ring') {
      // Monumental slow wide aerial orbital arc sweeping cleanly above the skyline around the
      // colossal 208m Tilted Broken Halo Ring in (1, -2) (top ~cy+174m) crowning the Title Card
      const [cx, cy, cz] = this.haloCenter;
      const baseAngle = Math.atan2(-Math.sin(this.haloYaw), -Math.cos(this.haloYaw));
      const angle = baseAngle + lerp(0.14, 0.72, u);
      const radius = lerp(224, 196, u);

      const camX = cx + Math.sin(angle) * radius;
      const camZ = cz + Math.cos(angle) * radius;
      const camY = cy + lerp(80, 104, u);

      outPos.set(camX, camY, camZ);
      outLook.set(cx, cy + lerp(116, 126, u), cz);
      return;
    }

    // `bore_tunnel`: Dramatic sweeping glide emerging out of the 152m hexagonal Mountain Bore
    // Tunnel east mouth in (-1, 0), climbing gently to frame the glowing mountain pass & skyline
    const along = lerp(this.tunnelEndX - 6, this.tunnelEndX + 66, u);
    const ew = evaluateEWHighway(along, 0, this.seed);
    const exitBlend = smoothstep01((along - (this.tunnelEndX - 1)) / 28);

    const camX = along;
    const camZ = ew.offset + exitBlend * 16.5;
    const camY = ew.height + lerp(6.2, 20.5, exitBlend * 0.85 + u * 0.15);

    const lookAlong = along + 72;
    const lookEw = evaluateEWHighway(lookAlong, 0, this.seed);
    outPos.set(camX, camY, camZ);
    outLook.set(lookAlong, lookEw.height + lerp(5.5, 16.5, u), lookEw.offset - lerp(2.0, 9.0, u));
  }
}
