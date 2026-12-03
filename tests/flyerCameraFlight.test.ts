import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { ALL_FACTION_IDS, type FactionId } from '../src/factions/index.ts';
import {
  CameraRig,
  CycleController,
  FLYER_CAMERA_PITCH_DEADZONE,
  FORM_HEAD_CLEARANCE,
  createFactionFormDefinition,
  type PlayerInputState,
  type SurfaceSample,
  type WorldQuery,
} from '../src/player/index.ts';

function makeInput(overrides: Partial<PlayerInputState> = {}): PlayerInputState {
  return {
    forward: false,
    backward: false,
    left: false,
    right: false,
    boost: false,
    jump: false,
    descend: false,
    fire: false,
    ...overrides,
  };
}

function makeWorld(opts: { floorY?: number; ceilingY?: number | null } = {}): WorldQuery {
  const floorY = opts.floorY ?? 0;
  return {
    sampleSurface(): SurfaceSample {
      return {
        height: floorY,
        normal: new THREE.Vector3(0, 1, 0),
        surfaceType: 'plate',
        slope: 0,
        biomeId: 'alabasterArchive',
      };
    },
    sampleCeiling:
      opts.ceilingY !== undefined && opts.ceilingY !== null
        ? () => ({
            height: opts.ceilingY!,
            normal: new THREE.Vector3(0, -1, 0),
            sourceId: 'test-tunnel-ceiling',
          })
        : undefined,
    raycast: () => null,
  };
}

describe('Unified Camera-Direction Flight for Hover Prism [2] & Delta Wing [3]', () => {
  it('Hover Prism (Archivist Sanctuary Vessel & all 4 factions) climbs, descends, reverses, hovers stably, and respects deadzone + Space/C', () => {
    const world = makeWorld({ floorY: 0 });

    // Verify Archivist Slot [2] (Sanctuary Vessel) specifically + all 4 faction hover_prism vehicles
    for (const factionId of ALL_FACTION_IDS as readonly FactionId[]) {
      const ctrl = new CycleController({
        allegianceFaction: factionId,
        spawnPosition: new THREE.Vector3(0, 18, 0),
      });
      expect(ctrl.tryMorph('hover_prism', world, { free: true }).ok).toBe(true);
      ctrl.position.set(0, 20, 0);
      ctrl.velocity.set(0, 0, 0);

      // 1. Positive cameraPitch (looking up) + W climbs smoothly & pitches chassis nose up
      const yBeforeClimb = ctrl.position.y;
      let state = ctrl.getState();
      for (let i = 0; i < 30; i++) {
        state = ctrl.update(0.03, makeInput({ forward: true, cameraPitch: 0.42 }), world);
      }
      expect(ctrl.position.y, `${factionId} hover_prism climbs when looking up + W`).toBeGreaterThan(
        yBeforeClimb + 5.5,
      );
      expect(state.forward.y, `${factionId} hover_prism forward.y > 0`).toBeGreaterThan(0.3);
      expect(state.pitchAngle, `${factionId} hover_prism chassis nose tilts up`).toBeGreaterThan(0.15);
      expect(ctrl.position.z).toBeLessThan(-15);

      // 2. Releasing W holds current hover altitude cleanly (true hover stability)
      for (let i = 0; i < 15; i++) {
        ctrl.update(0.03, makeInput({ cameraPitch: 0.42 }), world);
      }
      const heldY = ctrl.position.y;
      for (let i = 0; i < 20; i++) {
        ctrl.update(0.03, makeInput({ cameraPitch: 0.42 }), world);
      }
      expect(Math.abs(ctrl.position.y - heldY)).toBeLessThan(0.35);
      expect(Math.abs(ctrl.velocity.y)).toBeLessThan(0.25);

      // 3. Negative cameraPitch (looking down) + W descends smoothly & cushions cleanly above floor
      const yBeforeDive = ctrl.position.y;
      for (let i = 0; i < 45; i++) {
        state = ctrl.update(0.03, makeInput({ forward: true, cameraPitch: -0.52 }), world);
      }
      expect(ctrl.position.y, `${factionId} hover_prism descends when looking down + W`).toBeLessThan(
        yBeforeDive - 8.0,
      );
      expect(ctrl.position.y, `${factionId} hover_prism never clips underground`).toBeGreaterThanOrEqual(
        1.34,
      );
    }

    // 4. Archivist Sanctuary Vessel: reverse (S) backs along opposite camera vector, deadzone prevents drift, Space/C still work
    const archivist = new CycleController({
      allegianceFaction: 'archivists',
      spawnPosition: new THREE.Vector3(0, 24, 0),
    });
    expect(archivist.tryMorph('hover_prism', world, { free: true }).ok).toBe(true);
    expect(archivist.getActiveFactionVehicle()?.displayName).toBe('Sanctuary Vessel');
    archivist.position.set(0, 24, 0);
    archivist.velocity.set(0, 0, 0);

    // Deadzone: tiny pitch inside ±FLYER_CAMERA_PITCH_DEADZONE stays level without drift
    for (let i = 0; i < 25; i++) {
      archivist.update(
        0.03,
        makeInput({ forward: true, cameraPitch: FLYER_CAMERA_PITCH_DEADZONE * 0.6 }),
        world,
      );
    }
    expect(Math.abs(archivist.position.y - 24)).toBeLessThan(0.05);

    // Reverse (S) while looking up backs DOWN along opposite camera vector
    archivist.velocity.set(0, 0, 0);
    const yBeforeRev = archivist.position.y;
    for (let i = 0; i < 30; i++) {
      archivist.update(0.03, makeInput({ backward: true, cameraPitch: 0.45 }), world);
    }
    expect(archivist.position.y).toBeLessThan(yBeforeRev - 4.0);

    // Additive Space / C direct climb & descend remain fully functional
    archivist.velocity.set(0, 0, 0);
    const yBeforeSpace = archivist.position.y;
    for (let i = 0; i < 25; i++) {
      archivist.update(0.03, makeInput({ jump: true, cameraPitch: 0 }), world);
    }
    expect(archivist.position.y).toBeGreaterThan(yBeforeSpace + 8.0);

    const yBeforeC = archivist.position.y;
    for (let i = 0; i < 25; i++) {
      archivist.update(0.03, makeInput({ descend: true, cameraPitch: 0 }), world);
    }
    expect(archivist.position.y).toBeLessThan(yBeforeC - 8.0);
  });

  it('Hover Prism and Delta Wing never clip through tunnel ceilings when pitching upward + W', () => {
    const tunnelWorld = makeWorld({ floorY: 0, ceilingY: 14.0 });

    // Hover Prism (Archivist Sanctuary Vessel) pitching straight up inside a 14m tunnel
    const hover = new CycleController({
      allegianceFaction: 'archivists',
      spawnPosition: new THREE.Vector3(0, 4, 0),
    });
    expect(hover.tryMorph('hover_prism', tunnelWorld, { free: true }).ok).toBe(true);
    const hoverHead = hover.getActiveFactionVehicle()?.headClearance ?? FORM_HEAD_CLEARANCE.hover_prism;
    for (let i = 0; i < 50; i++) {
      hover.update(0.03, makeInput({ forward: true, boost: true, cameraPitch: 0.65 }), tunnelWorld);
      expect(hover.position.y + hoverHead).toBeLessThanOrEqual(14.0 + 1e-3);
    }

    // Delta Wing (Archivist Solaris Seraph) pitching upward inside a 14m tunnel
    const delta = new CycleController({
      allegianceFaction: 'archivists',
      spawnPosition: new THREE.Vector3(0, 5, 0),
    });
    expect(delta.tryMorph('delta_wing', tunnelWorld, { free: true }).ok).toBe(true);
    const deltaHead = delta.getActiveFactionVehicle()?.headClearance ?? FORM_HEAD_CLEARANCE.delta_wing;
    for (let i = 0; i < 50; i++) {
      delta.update(0.03, makeInput({ forward: true, cameraPitch: 0.6 }), tunnelWorld);
      expect(delta.position.y + deltaHead).toBeLessThanOrEqual(14.0 + 1e-3);
    }
  });

  it('Delta Wing (Solaris Seraph & Slag Gunship) flies cleanly in camera direction with synchronized CameraRig pitch and working Space/C', () => {
    const world = makeWorld({ floorY: 0 });

    for (const factionId of ['archivists', 'reclaimers'] as const) {
      const ctrl = new CycleController({
        allegianceFaction: factionId,
        spawnPosition: new THREE.Vector3(0, 35, 0),
      });
      expect(ctrl.tryMorph('delta_wing', world, { free: true }).ok).toBe(true);
      ctrl.position.set(0, 35, 0);

      // Pitch camera up -> Delta Wing climbs smoothly & aligns pitchAngle with cameraPitch
      const yStart = ctrl.position.y;
      let state = ctrl.getState();
      for (let i = 0; i < 35; i++) {
        ctrl.energyPool.setEnergy(100);
        state = ctrl.update(0.03, makeInput({ forward: true, cameraPitch: 0.42 }), world);
      }
      expect(ctrl.position.y, `${factionId} delta_wing climbs with positive cameraPitch`).toBeGreaterThan(
        yStart + 12.0,
      );
      expect(state.pitchAngle).toBeGreaterThan(0.32);
      expect(state.pitchAngle).toBeLessThan(0.45);

      // Pitch camera down -> Delta Wing descends smoothly and skims floor cushion without clipping
      const yPeak = ctrl.position.y;
      for (let i = 0; i < 55; i++) {
        state = ctrl.update(0.03, makeInput({ forward: true, cameraPitch: -0.45 }), world);
      }
      expect(ctrl.position.y, `${factionId} delta_wing descends with negative cameraPitch`).toBeLessThan(
        yPeak - 14.0,
      );
      expect(ctrl.position.y).toBeGreaterThanOrEqual(1.39);

      // Space & C still climb/dive cleanly even when cameraPitch is level
      ctrl.position.set(0, 35, 0);
      for (let i = 0; i < 25; i++) {
        ctrl.energyPool.setEnergy(100);
        state = ctrl.update(0.03, makeInput({ forward: true, jump: true, cameraPitch: 0 }), world);
      }
      expect(state.pitchAngle).toBeGreaterThan(0.4);
      expect(ctrl.position.y).toBeGreaterThan(42);
    }

    // Verify CameraRig preserves downward camera pitch (no auto-recenter) for both flyers
    // and avoids double-pitching when Delta Wing state.pitchAngle tracks lookPitchOffset!
    const camera = new THREE.PerspectiveCamera(68, 16 / 9, 0.2, 1200);
    const rig = new CameraRig(camera, { initialZoom: 0.85 });
    const ctrl = new CycleController({
      allegianceFaction: 'archivists',
      spawnPosition: new THREE.Vector3(0, 45, 0),
    });
    expect(ctrl.tryMorph('delta_wing', world, { free: true }).ok).toBe(true);
    const deltaDef = createFactionFormDefinition('archivists', 'delta_wing');

    // Pitch camera down -0.35 rad via applyPitchRadians (same path as RMB delta_wing sync)
    rig.applyPitchRadians(-0.35);
    expect(rig.pitchOffset).toBeCloseTo(-0.35, 4);

    let state = ctrl.getState();
    for (let i = 0; i < 50; i++) {
      state = ctrl.update(0.04, makeInput({ forward: true, cameraPitch: rig.pitchOffset }), world);
      rig.update(0.04, state, world, undefined, deltaDef, {
        holdPitchRecenter: false,
        freeLookActive: false,
      });
    }
    // Downward pitch stayed held after 2.0s (> 1.2s auto-recenter threshold)
    expect(rig.pitchOffset).toBeCloseTo(-0.35, 3);
    // Camera aim pitch matches -0.35 rad cleanly (NO double-pitching to -0.70 rad!)
    const aimDir = new THREE.Vector3();
    rig.getAimRay(new THREE.Vector3(), aimDir);
    const camPitchRad = Math.asin(aimDir.y);
    expect(camPitchRad).toBeGreaterThan(-0.46);
    expect(camPitchRad).toBeLessThan(-0.24);

    // Same no-auto-recenter guarantee for hover_prism
    expect(ctrl.tryMorph('hover_prism', world, { free: true }).ok).toBe(true);
    ctrl.position.set(0, 45, 0);
    const hoverDef = createFactionFormDefinition('archivists', 'hover_prism');
    rig.reset();
    rig.applyPitchRadians(-0.32);
    for (let i = 0; i < 50; i++) {
      state = ctrl.update(0.04, makeInput({ forward: true, cameraPitch: rig.pitchOffset }), world);
      rig.update(0.04, state, world, undefined, hoverDef, {
        holdPitchRecenter: false,
        freeLookActive: false,
      });
    }
    expect(rig.pitchOffset).toBeCloseTo(-0.32, 3);
  });

  it('keeps ground vehicles (cycle & siege_monolith) strictly grounded even when camera is pitched steeply upward', () => {
    const world = makeWorld({ floorY: 4.0 });

    // Slot [1] Cycle
    const cycle = new CycleController({
      allegianceFaction: 'archivists',
      spawnPosition: new THREE.Vector3(0, 4.0, 0),
    });
    for (let i = 0; i < 40; i++) {
      cycle.update(0.03, makeInput({ forward: true, boost: true, cameraPitch: 0.65 }), world);
    }
    expect(cycle.grounded).toBe(true);
    expect(cycle.position.y).toBeCloseTo(4.0, 3);

    // Slot [4] Siege Monolith
    const siege = new CycleController({
      allegianceFaction: 'archivists',
      spawnPosition: new THREE.Vector3(0, 4.0, 0),
    });
    expect(siege.tryMorph('siege_monolith', world, { free: true }).ok).toBe(true);
    for (let i = 0; i < 40; i++) {
      siege.update(0.03, makeInput({ forward: true, boost: true, cameraPitch: 0.65 }), world);
    }
    expect(siege.grounded).toBe(true);
    expect(siege.position.y).toBeCloseTo(4.0, 3);
  });
});
