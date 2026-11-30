import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  TITLE_CAMERA_SHOTS,
  TITLE_CUT_FADE_SEC,
  TITLE_MIN_GROUND_CLEARANCE_M,
  TITLE_PREWARM_LEAD_SEC,
  TITLE_SHOT_DURATION_SEC,
  TITLE_TOUR_TOTAL_DURATION_SEC,
  TitleCameraDirector,
  type TitleCameraShotId,
} from '../src/player/titleCameraDirector.ts';
import { evalBaseTerrainHeight } from '../src/world/index.ts';

const WORLD_SEED = 42019;

describe('TitleCameraDirector (4-Vista Cinematic Title Screen Camera Tour)', () => {
  it('defines 4 distinct 11s vistas totaling a 44s tour cycle', () => {
    expect(TITLE_CAMERA_SHOTS.length).toBe(4);
    expect(TITLE_CAMERA_SHOTS.map((s) => s.id)).toEqual([
      'spawn_peaks',
      'sky_viaduct',
      'halo_ring',
      'bore_tunnel',
    ]);
    expect(TITLE_CAMERA_SHOTS.every((s) => s.durationSec === TITLE_SHOT_DURATION_SEC)).toBe(true);
    expect(TITLE_TOUR_TOTAL_DURATION_SEC).toBeCloseTo(44.0, 4);
  });

  it('produces finite, smooth camera positions & look targets strictly above sampled terrain across all 4 shots', () => {
    const director = new TitleCameraDirector({ seed: WORLD_SEED });
    const sampleGroundY = (x: number, z: number): number =>
      evalBaseTerrainHeight(x, z, WORLD_SEED);

    const prevPos = new THREE.Vector3();
    for (let idx = 0; idx < TITLE_CAMERA_SHOTS.length; idx++) {
      director.selectShot(idx, false);
      const startFrame = director.evaluateCurrent(sampleGroundY);
      expect(startFrame.shot.index).toBe(idx);
      expect(startFrame.cutFade).toBe(0);
      prevPos.copy(startFrame.position);

      const steps = 40;
      const stepDt = (TITLE_SHOT_DURATION_SEC - 0.1) / steps;
      let totalTravel = 0;
      for (let s = 0; s < steps; s++) {
        const frame = director.update(stepDt, sampleGroundY);
        expect(frame.shot.index).toBe(idx);

        // Strictly finite position, lookAt, focusAnchor, and cutFade
        for (const v of [frame.position, frame.lookAt, frame.focusAnchor]) {
          expect(Number.isFinite(v.x)).toBe(true);
          expect(Number.isFinite(v.y)).toBe(true);
          expect(Number.isFinite(v.z)).toBe(true);
        }
        expect(frame.position.distanceTo(frame.lookAt)).toBeGreaterThan(10);

        // Terrain safety clearance: camera NEVER clips into terrain
        const groundY = sampleGroundY(frame.position.x, frame.position.z);
        expect(frame.position.y).toBeGreaterThanOrEqual(groundY + 4.0);
        expect(frame.position.y).toBeGreaterThanOrEqual(groundY + TITLE_MIN_GROUND_CLEARANCE_M - 1e-4);

        // Smooth motion without intra-shot teleports
        const deltaDist = frame.position.distanceTo(prevPos);
        expect(deltaDist).toBeLessThan(20);
        totalTravel += deltaDist;
        prevPos.copy(frame.position);
      }

      // Every cinematic vista actually glides meaningfully across the world
      expect(totalTravel).toBeGreaterThan(18);
    }

    // Extreme synthetic terrain peak still respects >= groundY + 4.5m safety clamp
    director.selectShot(0, false);
    const clamped = director.evaluateCurrent(() => 240);
    expect(clamped.position.y).toBeGreaterThanOrEqual(240 + TITLE_MIN_GROUND_CLEARANCE_M);
  });

  it('cycles smoothly across 0..44s with clean cut-fade envelope [0, 1] and prewarmAnchor lead', () => {
    const director = new TitleCameraDirector({ seed: WORLD_SEED });
    const sampleGroundY = (x: number, z: number): number =>
      evalBaseTerrainHeight(x, z, WORLD_SEED);

    // Initial boot frame at t=0 has zero cut veil (crisp, bright title boot)
    const boot = director.evaluateCurrent(sampleGroundY);
    expect(boot.shot.id).toBe('spawn_peaks');
    expect(boot.cutFade).toBe(0);
    expect(boot.prewarmAnchor).toBeNull();

    const visited: TitleCameraShotId[] = [];
    let sawFadeOutPeak = false;
    let sawFadeInAfterCut = false;
    let sawPrewarmLead = false;
    let sawMidShotZeroFade = false;

    // Step across a full 45s tour in 0.1s increments
    for (let step = 0; step < 450; step++) {
      const frame = director.update(0.1, sampleGroundY);
      expect(frame.cutFade).toBeGreaterThanOrEqual(0);
      expect(frame.cutFade).toBeLessThanOrEqual(1);

      if (visited.at(-1) !== frame.shot.id) {
        visited.push(frame.shot.id);
      }
      if (frame.shotLocalTime > 2.0 && frame.timeUntilCut > 2.0 && frame.cutFade === 0) {
        sawMidShotZeroFade = true;
      }
      if (frame.timeUntilCut < TITLE_CUT_FADE_SEC * 0.5 && frame.cutFade > 0.25) {
        sawFadeOutPeak = true;
      }
      if (
        visited.length >= 2 &&
        frame.shotLocalTime < TITLE_CUT_FADE_SEC * 0.5 &&
        frame.cutFade > 0.25
      ) {
        sawFadeInAfterCut = true;
      }
      if (frame.timeUntilCut <= TITLE_PREWARM_LEAD_SEC && frame.prewarmAnchor !== null) {
        sawPrewarmLead = true;
      }
    }

    expect(visited).toEqual([
      'spawn_peaks',
      'sky_viaduct',
      'halo_ring',
      'bore_tunnel',
      'spawn_peaks',
    ]);
    expect(sawMidShotZeroFade).toBe(true);
    expect(sawFadeOutPeak).toBe(true);
    expect(sawFadeInAfterCut).toBe(true);
    expect(sawPrewarmLead).toBe(true);
  });

  it('supports direct selectShot(index) wrapping, nextShot() cycling, and applyToCamera()', () => {
    const director = new TitleCameraDirector({ seed: WORLD_SEED });
    const camera = new THREE.PerspectiveCamera(62, 16 / 9, 0.2, 2400);

    const haloMeta = director.selectShot(2);
    expect(haloMeta.id).toBe('halo_ring');
    expect(director.currentShotId).toBe('halo_ring');
    const haloFrame = director.evaluateCurrent();
    expect(haloFrame.cutFade).toBe(0);
    director.applyToCamera(camera, haloFrame);
    expect(camera.position.distanceTo(haloFrame.position)).toBeLessThan(1e-5);

    // Negative and out-of-range indices wrap cleanly mod 4
    expect(director.selectShot(-1).id).toBe('bore_tunnel');
    expect(director.selectShot(5).id).toBe('sky_viaduct');

    // nextShot() cycles cleanly with an interactive silky fade-in envelope
    const nextMeta = director.nextShot();
    expect(nextMeta.id).toBe('halo_ring');
    const nextFrame = director.evaluateCurrent();
    expect(nextFrame.cutFade).toBeGreaterThan(0.5);
    director.update(0.2);
    const settled = director.update(0.2);
    expect(settled.cutFade).toBe(0);

    director.reset();
    expect(director.currentShotId).toBe('spawn_peaks');
    expect(director.evaluateCurrent().cutFade).toBe(0);
  });
});
