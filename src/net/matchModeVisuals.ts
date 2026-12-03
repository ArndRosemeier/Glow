import * as THREE from 'three';
import { createRibbonEffectMaterial } from '../render/index.ts';
import type { MatchModeSnapshot } from './protocol.ts';

/** Height of the vertical golden-cyan Nexus Conduit Surge sky-beacon in meters. */
export const NEXUS_SURGE_BEACON_HEIGHT = 140;

/** Height of the Coalition Frontline target objective sky-beacon in meters. */
export const FRONTLINE_BEACON_HEIGHT = 116;

const GOLD_HEX = 0xffbe2e;
const CYAN_HEX = 0x2cf6ff;
const DEFAULT_OBJECTIVE_HEX = 0xff5a2a;

export interface FrontlineBeaconTarget {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly colorHex: number;
  readonly ringRadius?: number;
}

export interface MatchModeVisualsOptions {
  readonly scene: THREE.Scene;
  /** Shared canonical `pipeline.vectorSurfaceMaterial` (kept in signature for zero-churn callers). */
  readonly surfaceMaterial: THREE.ShaderMaterial;
  /** Registers every pre-allocated `tronRibbonEffect` material BEFORE `pipeline.prewarm()`. */
  readonly onMaterialCreated?: (material: THREE.ShaderMaterial) => void;
}

function setRibbonUniforms(
  mat: THREE.ShaderMaterial,
  colorHex: number,
  opacity: number,
  elapsedSec: number,
): void {
  const uColor = mat.uniforms['uColor'];
  if (uColor && uColor.value instanceof THREE.Color) {
    uColor.value.setHex(colorHex);
  }
  if (mat.uniforms['uOpacity']) {
    mat.uniforms['uOpacity'].value = opacity;
  }
  if (mat.uniforms['uTime']) {
    mat.uniforms['uTime'].value = elapsedSec;
  }
}

/**
 * Pre-allocated 3D world visuals for **Coalition Grid War** & **Citadel Assault**:
 * - **Nexus Conduit Surge Beacon**: 140m vertical golden-cyan conduit column + pulsing 45m capture ring at (0, 0).
 * - **Frontline Objective Target Beacon**: 116m vertical sky-column + pulsing ground capture ring around
 *   the nearest contested/enemy Border Checkpoint, Relay Gate, or Sovereign Citadel.
 *
 * Strictly uses canonical `tronRibbonEffect` materials registered via `onMaterialCreated`
 * BEFORE `pipeline.prewarm()` — **0 new shaders, 0 runtime compiles, 0 per-frame allocations**.
 */
export class MatchModeVisuals {
  readonly root = new THREE.Group();

  private readonly nexusSurgeGroup = new THREE.Group();
  private readonly nexusBeaconGeom: THREE.BufferGeometry;
  private readonly nexusBeaconMat: THREE.ShaderMaterial;
  private readonly nexusBeaconMesh: THREE.Mesh;
  private readonly nexusOuterRingGeom: THREE.BufferGeometry;
  private readonly nexusOuterRingMat: THREE.ShaderMaterial;
  private readonly nexusOuterRingMesh: THREE.Mesh;
  private readonly nexusInnerHaloGeom: THREE.BufferGeometry;
  private readonly nexusInnerHaloMat: THREE.ShaderMaterial;
  private readonly nexusInnerHaloMesh: THREE.Mesh;

  private readonly objectiveGroup = new THREE.Group();
  private readonly objectiveBeaconGeom: THREE.BufferGeometry;
  private readonly objectiveBeaconMat: THREE.ShaderMaterial;
  private readonly objectiveBeaconMesh: THREE.Mesh;
  private readonly objectiveRingGeom: THREE.BufferGeometry;
  private readonly objectiveRingMat: THREE.ShaderMaterial;
  private readonly objectiveRingMesh: THREE.Mesh;

  private readonly trackedMaterials: THREE.ShaderMaterial[] = [];

  constructor(options: MatchModeVisualsOptions) {
    this.root.name = 'MatchModeVisuals';
    const registerMat = (mat: THREE.ShaderMaterial): THREE.ShaderMaterial => {
      this.trackedMaterials.push(mat);
      options.onMaterialCreated?.(mat);
      return mat;
    };

    // 1. Nexus Conduit Surge 3D Beacon (140m vertical column + 45m capture perimeter ring + inner halo)
    this.nexusSurgeGroup.name = 'NexusConduitSurgeGroup';
    this.nexusSurgeGroup.visible = false;

    this.nexusBeaconGeom = new THREE.CylinderGeometry(
      1.25,
      3.1,
      NEXUS_SURGE_BEACON_HEIGHT,
      14,
      1,
      true,
    );
    this.nexusBeaconMat = registerMat(
      createRibbonEffectMaterial({
        mode: 'ribbon',
        color: GOLD_HEX,
        coreColor: 0xfff6d2,
        intensity: 3.4,
        opacity: 0.46,
        pulseSpeed: 3.1,
        additive: true,
      }),
    );
    this.nexusBeaconMesh = new THREE.Mesh(this.nexusBeaconGeom, this.nexusBeaconMat);
    this.nexusBeaconMesh.name = 'NexusConduitSkyColumn';
    this.nexusBeaconMesh.position.set(0, NEXUS_SURGE_BEACON_HEIGHT * 0.5, 0);
    this.nexusBeaconMesh.frustumCulled = false;

    this.nexusOuterRingGeom = new THREE.RingGeometry(0.94, 1.0, 36);
    this.nexusOuterRingGeom.rotateX(-Math.PI * 0.5);
    this.nexusOuterRingMat = registerMat(
      createRibbonEffectMaterial({
        mode: 'mote',
        color: GOLD_HEX,
        coreColor: 0xffffff,
        intensity: 3.5,
        opacity: 0.78,
        pulseSpeed: 3.4,
        additive: true,
      }),
    );
    this.nexusOuterRingMesh = new THREE.Mesh(this.nexusOuterRingGeom, this.nexusOuterRingMat);
    this.nexusOuterRingMesh.name = 'NexusConduitCaptureRing';
    this.nexusOuterRingMesh.position.set(0, 0.75, 0);
    this.nexusOuterRingMesh.frustumCulled = false;

    this.nexusInnerHaloGeom = new THREE.RingGeometry(4.2, 5.4, 24);
    this.nexusInnerHaloGeom.rotateX(-Math.PI * 0.5);
    this.nexusInnerHaloMat = registerMat(
      createRibbonEffectMaterial({
        mode: 'mote',
        color: CYAN_HEX,
        coreColor: 0xffffff,
        intensity: 3.8,
        opacity: 0.84,
        pulseSpeed: 4.2,
        additive: true,
      }),
    );
    this.nexusInnerHaloMesh = new THREE.Mesh(this.nexusInnerHaloGeom, this.nexusInnerHaloMat);
    this.nexusInnerHaloMesh.name = 'NexusConduitInnerHalo';
    this.nexusInnerHaloMesh.position.set(0, 4.0, 0);
    this.nexusInnerHaloMesh.frustumCulled = false;

    this.nexusSurgeGroup.add(this.nexusBeaconMesh, this.nexusOuterRingMesh, this.nexusInnerHaloMesh);
    this.root.add(this.nexusSurgeGroup);

    // 2. Frontline Objective Target Beacon (116m vertical cylinder + scalable pulsing base capture ring)
    this.objectiveGroup.name = 'CoalitionFrontlineBeaconGroup';
    this.objectiveGroup.visible = false;

    this.objectiveBeaconGeom = new THREE.CylinderGeometry(
      1.05,
      2.65,
      FRONTLINE_BEACON_HEIGHT,
      12,
      1,
      true,
    );
    this.objectiveBeaconMat = registerMat(
      createRibbonEffectMaterial({
        mode: 'ribbon',
        color: DEFAULT_OBJECTIVE_HEX,
        coreColor: 0xffffff,
        intensity: 3.3,
        opacity: 0.42,
        pulseSpeed: 3.0,
        additive: true,
      }),
    );
    this.objectiveBeaconMesh = new THREE.Mesh(this.objectiveBeaconGeom, this.objectiveBeaconMat);
    this.objectiveBeaconMesh.name = 'FrontlineObjectiveSkyBeacon';
    this.objectiveBeaconMesh.position.set(0, FRONTLINE_BEACON_HEIGHT * 0.5, 0);
    this.objectiveBeaconMesh.frustumCulled = false;

    this.objectiveRingGeom = new THREE.RingGeometry(0.92, 1.0, 28);
    this.objectiveRingGeom.rotateX(-Math.PI * 0.5);
    this.objectiveRingMat = registerMat(
      createRibbonEffectMaterial({
        mode: 'mote',
        color: DEFAULT_OBJECTIVE_HEX,
        coreColor: 0xffffff,
        intensity: 3.6,
        opacity: 0.78,
        pulseSpeed: 3.6,
        additive: true,
      }),
    );
    this.objectiveRingMesh = new THREE.Mesh(this.objectiveRingGeom, this.objectiveRingMat);
    this.objectiveRingMesh.name = 'FrontlineObjectiveBaseRing';
    this.objectiveRingMesh.position.set(0, 0.65, 0);
    this.objectiveRingMesh.frustumCulled = false;

    this.objectiveGroup.add(this.objectiveBeaconMesh, this.objectiveRingMesh);
    this.root.add(this.objectiveGroup);

    options.scene.add(this.root);
  }

  getTrackedMaterialCount(): number {
    return this.trackedMaterials.length;
  }

  isNexusSurgeBeaconVisible(): boolean {
    return this.nexusSurgeGroup.visible;
  }

  isFrontlineBeaconVisible(): boolean {
    return this.objectiveGroup.visible;
  }

  setVisible(visible: boolean): void {
    this.root.visible = visible;
  }

  /** Synchronizes Nexus Conduit Surge & Frontline Objective beacons with zero heap allocations. */
  update(
    _dt: number,
    elapsedSec: number,
    snapshot: MatchModeSnapshot | null,
    frontlineTarget: FrontlineBeaconTarget | null = null,
    nexusGroundY = 6.0,
  ): void {
    const isActive = snapshot?.phase === 'active';
    const surge = snapshot?.war.nexusSurge;

    if (isActive && surge?.active) {
      this.nexusSurgeGroup.visible = true;
      this.nexusSurgeGroup.position.set(surge.x, nexusGroundY, surge.z);
      const pulse = 1.0 + 0.03 * Math.sin(elapsedSec * 4.4);
      this.nexusOuterRingMesh.scale.setScalar(surge.radius * pulse);
      this.nexusOuterRingMesh.rotation.y = elapsedSec * 0.45;
      this.nexusInnerHaloMesh.rotation.y = -elapsedSec * 1.8;
      this.nexusInnerHaloMesh.position.y = 4.2 + Math.sin(elapsedSec * 3.0) * 0.8;
      const colHex = surge.contested ? 0xff3a5c : GOLD_HEX;
      const beaconOpacity = 0.4 + 0.14 * Math.sin(elapsedSec * 3.4);
      setRibbonUniforms(this.nexusBeaconMat, colHex, beaconOpacity, elapsedSec);
      setRibbonUniforms(this.nexusOuterRingMat, colHex, 0.78, elapsedSec);
      setRibbonUniforms(this.nexusInnerHaloMat, CYAN_HEX, 0.86, elapsedSec);
    } else {
      this.nexusSurgeGroup.visible = false;
    }

    if (isActive && frontlineTarget) {
      this.objectiveGroup.visible = true;
      this.objectiveGroup.position.set(frontlineTarget.x, frontlineTarget.y, frontlineTarget.z);
      const radius = frontlineTarget.ringRadius ?? 8.5;
      const ringPulse = 1.0 + 0.05 * Math.sin(elapsedSec * 4.0);
      this.objectiveRingMesh.scale.setScalar(radius * ringPulse);
      this.objectiveRingMesh.rotation.y = elapsedSec * 1.1;
      const beaconOpacity = 0.36 + 0.13 * Math.sin(elapsedSec * 3.5);
      setRibbonUniforms(
        this.objectiveBeaconMat,
        frontlineTarget.colorHex,
        beaconOpacity,
        elapsedSec,
      );
      setRibbonUniforms(this.objectiveRingMat, frontlineTarget.colorHex, 0.82, elapsedSec);
    } else {
      this.objectiveGroup.visible = false;
    }
  }

  dispose(): void {
    this.root.removeFromParent();
    this.nexusBeaconGeom.dispose();
    this.nexusOuterRingGeom.dispose();
    this.nexusInnerHaloGeom.dispose();
    this.objectiveBeaconGeom.dispose();
    this.objectiveRingGeom.dispose();
    for (const mat of this.trackedMaterials) {
      mat.dispose();
    }
    this.trackedMaterials.length = 0;
  }
}
