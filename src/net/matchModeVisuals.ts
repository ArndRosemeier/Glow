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

interface CtfTeamVisualHandles {
  readonly standGroup: THREE.Group;
  readonly standRingMesh: THREE.Mesh;
  readonly standPylonMesh: THREE.Mesh;
  readonly standRingMat: THREE.ShaderMaterial;
  readonly standPylonMat: THREE.ShaderMaterial;
  readonly flagGroup: THREE.Group;
  readonly flagBeaconMesh: THREE.Mesh;
  readonly flagPennantMesh: THREE.Mesh;
  readonly flagHaloMesh: THREE.Mesh;
  readonly flagBeaconMat: THREE.ShaderMaterial;
  readonly flagPennantMat: THREE.ShaderMaterial;
  readonly flagHaloMat: THREE.ShaderMaterial;
}

const HARMONIC_FLAG_HEX = 0x2ee6ff;
const HARMONIC_ACCENT_HEX = 0xffd978;
const IRON_FLAG_HEX = 0xff6e40;
const IRON_ACCENT_HEX = 0xc26bff;

/**
 * Pre-allocated 3D world visuals for **Coalition Grid War**, **Citadel Assault**, and **Capture the Flag**:
 * - **Nexus Conduit Surge Beacon**: 140m vertical golden-cyan conduit column + pulsing 45m capture ring at (0, 0).
 * - **Frontline Objective Target Beacon**: 116m vertical sky-column + pulsing ground capture ring.
 * - **CTF Hardlight Flag Stands & Carryable/Droppable Flag Beacons**: 2 symmetrical glowing team stands
 *   + unmistakable vertical sky-beacons & floating hardlight pennants that track home, dropped, and carried states.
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

  private readonly ctfStandRingGeom: THREE.BufferGeometry;
  private readonly ctfStandPylonGeom: THREE.BufferGeometry;
  private readonly ctfFlagBeaconGeom: THREE.BufferGeometry;
  private readonly ctfFlagPennantGeom: THREE.BufferGeometry;
  private readonly ctfFlagHaloGeom: THREE.BufferGeometry;
  private readonly ctfHarmonic: CtfTeamVisualHandles;
  private readonly ctfIron: CtfTeamVisualHandles;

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

    // 3. Pre-allocated Capture the Flag Stands & Carryable/Droppable Flag Beacons (0 runtime compiles)
    this.ctfStandRingGeom = new THREE.RingGeometry(8.8, 10.2, 32);
    this.ctfStandRingGeom.rotateX(-Math.PI * 0.5);
    this.ctfStandPylonGeom = new THREE.CylinderGeometry(0.9, 1.7, 9.5, 8, 1, true);
    this.ctfFlagBeaconGeom = new THREE.CylinderGeometry(0.65, 1.85, 58, 12, 1, true);
    this.ctfFlagPennantGeom = new THREE.OctahedronGeometry(2.3, 0);
    this.ctfFlagHaloGeom = new THREE.RingGeometry(3.4, 4.4, 24);
    this.ctfFlagHaloGeom.rotateX(-Math.PI * 0.5);

    const buildCtfTeam = (
      label: string,
      primaryHex: number,
      accentHex: number,
    ): CtfTeamVisualHandles => {
      const standGroup = new THREE.Group();
      standGroup.name = `CtfStand_${label}`;
      standGroup.visible = false;

      const standRingMat = registerMat(
        createRibbonEffectMaterial({
          mode: 'mote',
          color: primaryHex,
          coreColor: 0xffffff,
          intensity: 3.2,
          opacity: 0.82,
          pulseSpeed: 2.6,
          additive: true,
        }),
      );
      const standRingMesh = new THREE.Mesh(this.ctfStandRingGeom, standRingMat);
      standRingMesh.position.set(0, 0.6, 0);
      standRingMesh.frustumCulled = false;

      const standPylonMat = registerMat(
        createRibbonEffectMaterial({
          mode: 'bolt',
          color: accentHex,
          coreColor: 0xffffff,
          intensity: 2.8,
          opacity: 0.65,
          pulseSpeed: 2.2,
          additive: true,
        }),
      );
      const standPylonMesh = new THREE.Mesh(this.ctfStandPylonGeom, standPylonMat);
      standPylonMesh.position.set(0, 4.8, 0);
      standPylonMesh.frustumCulled = false;

      standGroup.add(standRingMesh, standPylonMesh);
      this.root.add(standGroup);

      const flagGroup = new THREE.Group();
      flagGroup.name = `CtfFlag_${label}`;
      flagGroup.visible = false;

      const flagBeaconMat = registerMat(
        createRibbonEffectMaterial({
          mode: 'ribbon',
          color: primaryHex,
          coreColor: accentHex,
          intensity: 3.8,
          opacity: 0.56,
          pulseSpeed: 3.6,
          additive: true,
        }),
      );
      const flagBeaconMesh = new THREE.Mesh(this.ctfFlagBeaconGeom, flagBeaconMat);
      flagBeaconMesh.position.set(0, 29, 0);
      flagBeaconMesh.frustumCulled = false;

      const flagPennantMat = registerMat(
        createRibbonEffectMaterial({
          mode: 'bolt',
          color: accentHex,
          coreColor: 0xffffff,
          intensity: 4.2,
          opacity: 0.92,
          pulseSpeed: 4.5,
          additive: true,
        }),
      );
      const flagPennantMesh = new THREE.Mesh(this.ctfFlagPennantGeom, flagPennantMat);
      flagPennantMesh.position.set(0, 6.2, 0);
      flagPennantMesh.scale.set(0.85, 1.75, 0.85);
      flagPennantMesh.frustumCulled = false;

      const flagHaloMat = registerMat(
        createRibbonEffectMaterial({
          mode: 'mote',
          color: primaryHex,
          coreColor: 0xffffff,
          intensity: 3.9,
          opacity: 0.88,
          pulseSpeed: 4.2,
          additive: true,
        }),
      );
      const flagHaloMesh = new THREE.Mesh(this.ctfFlagHaloGeom, flagHaloMat);
      flagHaloMesh.position.set(0, 2.2, 0);
      flagHaloMesh.frustumCulled = false;

      flagGroup.add(flagBeaconMesh, flagPennantMesh, flagHaloMesh);
      this.root.add(flagGroup);

      return {
        standGroup,
        standRingMesh,
        standPylonMesh,
        standRingMat,
        standPylonMat,
        flagGroup,
        flagBeaconMesh,
        flagPennantMesh,
        flagHaloMesh,
        flagBeaconMat,
        flagPennantMat,
        flagHaloMat,
      };
    };

    this.ctfHarmonic = buildCtfTeam('HarmonicPact', HARMONIC_FLAG_HEX, HARMONIC_ACCENT_HEX);
    this.ctfIron = buildCtfTeam('IronConcord', IRON_FLAG_HEX, IRON_ACCENT_HEX);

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

  isCtfVisualsVisible(): boolean {
    return this.ctfHarmonic.standGroup.visible && this.ctfIron.standGroup.visible;
  }

  setVisible(visible: boolean): void {
    this.root.visible = visible;
  }

  /** Synchronizes Nexus Conduit Surge, Frontline Objective, and CTF Flag/Stand beacons with zero heap allocations. */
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

    // CTF Hardlight Stands & Flags
    const ctf = snapshot?.war.ctf;
    if (isActive && snapshot?.mode === 'capture_the_flag' && ctf) {
      this.updateCtfTeamVisual(
        this.ctfHarmonic,
        ctf.flags.harmonic_pact,
        HARMONIC_FLAG_HEX,
        HARMONIC_ACCENT_HEX,
        elapsedSec,
      );
      this.updateCtfTeamVisual(
        this.ctfIron,
        ctf.flags.iron_concord,
        IRON_FLAG_HEX,
        IRON_ACCENT_HEX,
        elapsedSec,
      );
    } else {
      this.ctfHarmonic.standGroup.visible = false;
      this.ctfHarmonic.flagGroup.visible = false;
      this.ctfIron.standGroup.visible = false;
      this.ctfIron.flagGroup.visible = false;
    }
  }

  private updateCtfTeamVisual(
    handles: CtfTeamVisualHandles,
    flag: NonNullable<MatchModeSnapshot['war']['ctf']>['flags']['harmonic_pact'],
    primaryHex: number,
    accentHex: number,
    elapsedSec: number,
  ): void {
    handles.standGroup.visible = true;
    handles.standGroup.position.set(flag.standX, flag.standY, flag.standZ);
    const standPulse = 1.0 + 0.04 * Math.sin(elapsedSec * 3.2);
    handles.standRingMesh.scale.setScalar(standPulse);
    handles.standRingMesh.rotation.y = elapsedSec * 0.65;
    handles.standPylonMesh.rotation.y = -elapsedSec * 0.9;
    setRibbonUniforms(handles.standRingMat, primaryHex, 0.82, elapsedSec);
    setRibbonUniforms(handles.standPylonMat, accentHex, 0.65, elapsedSec);

    handles.flagGroup.visible = true;
    handles.flagGroup.position.set(flag.x, flag.y, flag.z);

    const isDropped = flag.status === 'dropped';
    const isCarried = flag.status === 'carried';
    const beaconScaleY = isCarried ? 0.42 : isDropped ? 1.15 : 0.88;
    handles.flagBeaconMesh.scale.set(isCarried ? 0.68 : 1.0, beaconScaleY, isCarried ? 0.68 : 1.0);
    handles.flagBeaconMesh.position.y = 29 * beaconScaleY;
    handles.flagPennantMesh.rotation.y = elapsedSec * (isDropped ? 4.4 : 2.2);
    handles.flagPennantMesh.position.y =
      (isCarried ? 4.2 : 6.2) + Math.sin(elapsedSec * (isDropped ? 6.0 : 3.2)) * 0.65;
    handles.flagHaloMesh.rotation.y = -elapsedSec * 2.1;
    handles.flagHaloMesh.scale.setScalar(isDropped ? 1.35 + 0.15 * Math.sin(elapsedSec * 7.5) : 1.0);

    const beaconOpacity = isDropped
      ? 0.56 + 0.22 * Math.sin(elapsedSec * 7.5)
      : isCarried
        ? 0.48
        : 0.44 + 0.1 * Math.sin(elapsedSec * 3.0);
    setRibbonUniforms(handles.flagBeaconMat, primaryHex, beaconOpacity, elapsedSec);
    setRibbonUniforms(handles.flagPennantMat, accentHex, 0.94, elapsedSec);
    setRibbonUniforms(handles.flagHaloMat, primaryHex, isDropped ? 0.95 : 0.82, elapsedSec);
  }

  dispose(): void {
    this.root.removeFromParent();
    this.nexusBeaconGeom.dispose();
    this.nexusOuterRingGeom.dispose();
    this.nexusInnerHaloGeom.dispose();
    this.objectiveBeaconGeom.dispose();
    this.objectiveRingGeom.dispose();
    this.ctfStandRingGeom.dispose();
    this.ctfStandPylonGeom.dispose();
    this.ctfFlagBeaconGeom.dispose();
    this.ctfFlagPennantGeom.dispose();
    this.ctfFlagHaloGeom.dispose();
    for (const mat of this.trackedMaterials) {
      mat.dispose();
    }
    this.trackedMaterials.length = 0;
  }
}
