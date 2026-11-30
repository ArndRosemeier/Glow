import * as THREE from 'three';
import {
  PALETTE_BASE,
  PALETTE_GLOW,
  VectorMeshBuilder,
  createSurfaceStyle,
} from '../geometry/index.ts';
import { createRibbonEffectMaterial } from '../render/index.ts';
import type { MatchModeSnapshot } from './protocol.ts';

/** Maximum pre-allocated Light-Run checkpoint visual slots (supports 9-CP circuit + spare). */
export const MAX_CHECKPOINT_VISUALS = 10;

/** Height of the vertical golden Prism Crown carrier sky-beacon in meters. */
export const PRISM_CROWN_BEACON_HEIGHT = 140;

/** Height of the golden next-checkpoint Light-Run guide spire in meters. */
export const LIGHT_RUN_GUIDE_SPIRE_HEIGHT = 86;

/** Height of the Faction War nearest rival Relay Gate target sky-beacon in meters. */
export const FACTION_WAR_BEACON_HEIGHT = 116;

const GOLD_HEX = 0xffbe2e;
const CYAN_HEX = 0x2cf6ff;
const TEAL_PREVIEW_HEX = 0x22d3ee;
const DIM_SLATE_HEX = 0x475569;
const RIVAL_DEFAULT_HEX = 0xff3ea5;

export interface FactionWarBeaconTarget {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly colorHex: number;
}

export interface MatchModeVisualsOptions {
  readonly scene: THREE.Scene;
  /** Shared canonical `pipeline.vectorSurfaceMaterial` (zero new shaders). */
  readonly surfaceMaterial: THREE.ShaderMaterial;
  /** Registers every pre-allocated `tronRibbonEffect` material BEFORE `pipeline.prewarm()`. */
  readonly onMaterialCreated?: (material: THREE.ShaderMaterial) => void;
}

interface CheckpointVisualSlot {
  readonly group: THREE.Group;
  readonly ringMesh: THREE.Mesh;
  readonly chevronMesh: THREE.Mesh;
  readonly ringMaterial: THREE.ShaderMaterial;
  readonly chevronMaterial: THREE.ShaderMaterial;
}

/**
 * Builds the floating faceted golden Prism Crown geometry via `VectorMeshBuilder`
 * (watertight diadem band + 6 faceted spires + inner suspended diamond core),
 * using the canonical `tronVectorSurface` vertex attributes so it passes `auditGeometry()`.
 */
export function buildPrismCrownGeometry(): THREE.BufferGeometry {
  const builder = new VectorMeshBuilder();

  const goldCoreStyle = createSurfaceStyle({
    baseColor: [0.22, 0.16, 0.04],
    glowColor: PALETTE_GLOW.gold,
    circuitDensity: 0.25,
    emissiveStrength: 2.65,
    roughness: 0.08,
    edgeWidth: 1.55,
  });

  const obsidianCrownBandStyle = createSurfaceStyle({
    baseColor: PALETTE_BASE.obsidian,
    glowColor: PALETTE_GLOW.gold,
    circuitDensity: 0.48,
    emissiveStrength: 1.75,
    roughness: 0.12,
    edgeWidth: 1.35,
  });

  const crestTipStyle = createSurfaceStyle({
    baseColor: PALETTE_BASE.alabaster,
    glowColor: PALETTE_GLOW.gold,
    circuitDensity: 0.18,
    emissiveStrength: 2.85,
    roughness: 0.06,
    edgeWidth: 1.65,
  });

  // 1. Beveled hexagonal-faceted crown diadem base ring
  builder.addHollowWheelRing({
    center: [0, 0, 0],
    outerRadius: 1.48,
    innerRadius: 1.05,
    width: 0.56,
    bevel: 0.11,
    segments: 12,
    axis: 'y',
    tireStyle: obsidianCrownBandStyle,
    glowStyle: goldCoreStyle,
  });

  // 2. Six monumental faceted crown spires arrayed around the diadem rim
  const spireCount = 6;
  for (let i = 0; i < spireCount; i++) {
    const angle = (i / spireCount) * Math.PI * 2;
    const r = 1.24;
    const isMajor = i % 2 === 0;
    const spireH = isMajor ? 1.55 : 1.08;
    builder.addTaperedPrism({
      baseCenter: [Math.cos(angle) * r, 0.24, Math.sin(angle) * r],
      height: spireH,
      bottomRadius: isMajor ? [0.28, 0.22] : [0.21, 0.17],
      topRadius: [0.04, 0.04],
      sides: 4,
      phaseAngle: angle + Math.PI * 0.25,
      capTop: true,
      capBottom: true,
      style: obsidianCrownBandStyle,
      capStyle: crestTipStyle,
    });
  }

  // 3. Central levitating golden diamond prism core
  builder.addPolyhedron({
    center: [0, 0.72, 0],
    radius: 0.54,
    kind: 'diamond',
    scale: [0.88, 1.15, 0.88],
    style: goldCoreStyle,
  });

  return builder.toBufferGeometry();
}

/** Builds a chamfered 12-sided vertical gate ring (`r=1`, centered on XY plane, Z=0). */
function createChamferedRingGeometry(): THREE.BufferGeometry {
  const geom = new THREE.RingGeometry(0.84, 1.0, 12, 1);
  return geom;
}

/** Builds twin forward-pointing directional chevron arrowheads in XZ (`-Z` forward). */
function createDirectionalChevronGeometry(): THREE.BufferGeometry {
  const positions = new Float32Array([
    // Outer chevron pointing along -Z
    0, 0, -1.0,
    -0.68, 0, 0.25,
    -0.36, 0, 0.25,

    0, 0, -1.0,
    -0.36, 0, 0.25,
    0, 0, -0.42,

    0, 0, -1.0,
    0, 0, -0.42,
    0.36, 0, 0.25,

    0, 0, -1.0,
    0.36, 0, 0.25,
    0.68, 0, 0.25,
  ]);
  const normals = new Float32Array(positions.length);
  for (let i = 0; i < normals.length; i += 3) {
    normals[i + 1] = 1;
  }
  const uvs = new Float32Array((positions.length / 3) * 2);
  for (let i = 0; i < positions.length / 3; i++) {
    uvs[i * 2] = 0.5;
    uvs[i * 2 + 1] = 0.5;
  }
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geom.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geom.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  return geom;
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
 * Pre-allocated 3D world visuals for **Light-Run** (10 chamfered checkpoint rings +
 * directional chevrons + 1 golden next-CP guide spire), **Prism Crown** (floating
 * faceted golden Crown + equatorial halo + 140m vertical golden carrier sky-beacon),
 * and **Faction War** (116m rival Relay Gate target beacon cylinder + pulsing base ring).
 *
 * Uses strictly canonical `tronVectorSurface` (shared) and `tronRibbonEffect` materials
 * registered via `onMaterialCreated` before `pipeline.prewarm()` — **0 new shaders, 0 runtime compiles**.
 */
export class MatchModeVisuals {
  readonly root = new THREE.Group();

  private readonly checkpointSlots: CheckpointVisualSlot[] = [];
  private readonly sharedRingGeom: THREE.BufferGeometry;
  private readonly sharedChevronGeom: THREE.BufferGeometry;

  private readonly guideSpireGeom: THREE.BufferGeometry;
  private readonly guideSpireMat: THREE.ShaderMaterial;
  private readonly guideSpireMesh: THREE.Mesh;

  private readonly crownGroup = new THREE.Group();
  private readonly crownGeometry: THREE.BufferGeometry;
  private readonly crownMesh: THREE.Mesh;
  private readonly crownHaloGeom: THREE.BufferGeometry;
  private readonly crownHaloMat: THREE.ShaderMaterial;
  private readonly crownHaloMesh: THREE.Mesh;
  private readonly crownBeaconGeom: THREE.BufferGeometry;
  private readonly crownBeaconMat: THREE.ShaderMaterial;
  private readonly crownBeaconMesh: THREE.Mesh;

  private readonly rivalGateGroup = new THREE.Group();
  private readonly rivalGateBeaconGeom: THREE.BufferGeometry;
  private readonly rivalGateBeaconMat: THREE.ShaderMaterial;
  private readonly rivalGateBeaconMesh: THREE.Mesh;
  private readonly rivalGateRingGeom: THREE.BufferGeometry;
  private readonly rivalGateRingMat: THREE.ShaderMaterial;
  private readonly rivalGateRingMesh: THREE.Mesh;

  private readonly trackedMaterials: THREE.ShaderMaterial[] = [];

  constructor(options: MatchModeVisualsOptions) {
    this.root.name = 'MatchModeVisuals';
    const registerMat = (mat: THREE.ShaderMaterial): THREE.ShaderMaterial => {
      this.trackedMaterials.push(mat);
      options.onMaterialCreated?.(mat);
      return mat;
    };

    // 1. Pre-allocate 10 Light-Run checkpoint rings + directional chevrons
    this.sharedRingGeom = createChamferedRingGeometry();
    this.sharedChevronGeom = createDirectionalChevronGeometry();

    for (let i = 0; i < MAX_CHECKPOINT_VISUALS; i++) {
      const group = new THREE.Group();
      group.name = `LightRunCheckpoint_${i}`;
      group.visible = false;

      const ringMaterial = registerMat(
        createRibbonEffectMaterial({
          mode: 'mote',
          color: CYAN_HEX,
          coreColor: 0xffffff,
          intensity: 3.1,
          opacity: 0.72,
          pulseSpeed: 3.0,
          additive: true,
        }),
      );
      const chevronMaterial = registerMat(
        createRibbonEffectMaterial({
          mode: 'mote',
          color: GOLD_HEX,
          coreColor: 0xffffff,
          intensity: 3.4,
          opacity: 0.85,
          pulseSpeed: 4.0,
          additive: true,
        }),
      );

      const ringMesh = new THREE.Mesh(this.sharedRingGeom, ringMaterial);
      ringMesh.name = `CheckpointRing_${i}`;
      ringMesh.frustumCulled = false;

      const chevronMesh = new THREE.Mesh(this.sharedChevronGeom, chevronMaterial);
      chevronMesh.name = `CheckpointChevron_${i}`;
      chevronMesh.position.set(0, 1.15, 0);
      chevronMesh.frustumCulled = false;

      group.add(ringMesh, chevronMesh);
      this.root.add(group);
      this.checkpointSlots.push({
        group,
        ringMesh,
        chevronMesh,
        ringMaterial,
        chevronMaterial,
      });
    }

    // 2. Golden next-checkpoint guide spire (vertical sky-column)
    this.guideSpireGeom = new THREE.CylinderGeometry(
      0.85,
      2.1,
      LIGHT_RUN_GUIDE_SPIRE_HEIGHT,
      10,
      1,
      true,
    );
    this.guideSpireMat = registerMat(
      createRibbonEffectMaterial({
        mode: 'ribbon',
        color: GOLD_HEX,
        coreColor: 0xfff7d6,
        intensity: 3.2,
        opacity: 0.44,
        pulseSpeed: 2.6,
        additive: true,
      }),
    );
    this.guideSpireMesh = new THREE.Mesh(this.guideSpireGeom, this.guideSpireMat);
    this.guideSpireMesh.name = 'LightRunNextCpGuideSpire';
    this.guideSpireMesh.visible = false;
    this.guideSpireMesh.frustumCulled = false;
    this.root.add(this.guideSpireMesh);

    // 3. Floating faceted golden Prism Crown + equatorial halo + 140m carrier sky-beacon
    this.crownGroup.name = 'PrismCrownVisualGroup';
    this.crownGroup.visible = false;

    this.crownGeometry = buildPrismCrownGeometry();
    this.crownMesh = new THREE.Mesh(this.crownGeometry, options.surfaceMaterial);
    this.crownMesh.name = 'PrismCrownMesh';
    this.crownMesh.frustumCulled = false;

    this.crownHaloGeom = new THREE.RingGeometry(2.15, 2.55, 24);
    this.crownHaloGeom.rotateX(-Math.PI * 0.5);
    this.crownHaloMat = registerMat(
      createRibbonEffectMaterial({
        mode: 'mote',
        color: GOLD_HEX,
        coreColor: 0xffffff,
        intensity: 3.8,
        opacity: 0.82,
        pulseSpeed: 3.8,
        additive: true,
      }),
    );
    this.crownHaloMesh = new THREE.Mesh(this.crownHaloGeom, this.crownHaloMat);
    this.crownHaloMesh.name = 'PrismCrownEquatorialHalo';
    this.crownHaloMesh.frustumCulled = false;

    this.crownBeaconGeom = new THREE.CylinderGeometry(
      1.05,
      2.35,
      PRISM_CROWN_BEACON_HEIGHT,
      12,
      1,
      true,
    );
    this.crownBeaconMat = registerMat(
      createRibbonEffectMaterial({
        mode: 'ribbon',
        color: GOLD_HEX,
        coreColor: 0xfff5cc,
        intensity: 3.6,
        opacity: 0.48,
        pulseSpeed: 3.2,
        additive: true,
      }),
    );
    this.crownBeaconMesh = new THREE.Mesh(this.crownBeaconGeom, this.crownBeaconMat);
    this.crownBeaconMesh.name = 'PrismCrownSkyBeacon';
    this.crownBeaconMesh.position.set(0, PRISM_CROWN_BEACON_HEIGHT * 0.5, 0);
    this.crownBeaconMesh.frustumCulled = false;

    this.crownGroup.add(this.crownMesh, this.crownHaloMesh, this.crownBeaconMesh);
    this.root.add(this.crownGroup);

    // 4. Faction War 3D Target Beacon (116m vertical cylinder + pulsing base ring around nearest rival Relay Gate)
    this.rivalGateGroup.name = 'FactionWarRivalGateBeaconGroup';
    this.rivalGateGroup.visible = false;

    this.rivalGateBeaconGeom = new THREE.CylinderGeometry(
      1.1,
      2.65,
      FACTION_WAR_BEACON_HEIGHT,
      12,
      1,
      true,
    );
    this.rivalGateBeaconMat = registerMat(
      createRibbonEffectMaterial({
        mode: 'ribbon',
        color: RIVAL_DEFAULT_HEX,
        coreColor: 0xffffff,
        intensity: 3.4,
        opacity: 0.44,
        pulseSpeed: 3.2,
        additive: true,
      }),
    );
    this.rivalGateBeaconMesh = new THREE.Mesh(this.rivalGateBeaconGeom, this.rivalGateBeaconMat);
    this.rivalGateBeaconMesh.name = 'FactionWarRivalGateSkyBeacon';
    this.rivalGateBeaconMesh.position.set(0, FACTION_WAR_BEACON_HEIGHT * 0.5, 0);
    this.rivalGateBeaconMesh.frustumCulled = false;

    this.rivalGateRingGeom = new THREE.RingGeometry(4.4, 5.6, 16);
    this.rivalGateRingGeom.rotateX(-Math.PI * 0.5);
    this.rivalGateRingMat = registerMat(
      createRibbonEffectMaterial({
        mode: 'mote',
        color: RIVAL_DEFAULT_HEX,
        coreColor: 0xffffff,
        intensity: 3.8,
        opacity: 0.84,
        pulseSpeed: 3.8,
        additive: true,
      }),
    );
    this.rivalGateRingMesh = new THREE.Mesh(this.rivalGateRingGeom, this.rivalGateRingMat);
    this.rivalGateRingMesh.name = 'FactionWarRivalGateBaseRing';
    this.rivalGateRingMesh.position.set(0, 0.55, 0);
    this.rivalGateRingMesh.frustumCulled = false;

    this.rivalGateGroup.add(this.rivalGateBeaconMesh, this.rivalGateRingMesh);
    this.root.add(this.rivalGateGroup);

    options.scene.add(this.root);
  }

  getCrownGeometry(): THREE.BufferGeometry {
    return this.crownGeometry;
  }

  getTrackedMaterialCount(): number {
    return this.trackedMaterials.length;
  }

  getCheckpointSlotCount(): number {
    return this.checkpointSlots.length;
  }

  isRivalGateBeaconVisible(): boolean {
    return this.rivalGateGroup.visible;
  }

  setVisible(visible: boolean): void {
    this.root.visible = visible;
  }

  /** Synchronizes Light-Run checkpoint gates, Prism Crown & Faction War rival gate beacon with zero allocations. */
  update(
    _dt: number,
    elapsedSec: number,
    snapshot: MatchModeSnapshot | null,
    localPilotId: number | null = null,
    rivalGateTarget: FactionWarBeaconTarget | null = null,
  ): void {
    const isLightRun = snapshot?.mode === 'light_run' && Boolean(snapshot.lightRun);
    const isPrismCrown = snapshot?.mode === 'prism_crown' && Boolean(snapshot.prismCrown);
    const isFactionWar = snapshot?.mode === 'faction_war' && snapshot.phase === 'active';

    if (isLightRun && snapshot?.lightRun) {
      const checkpoints = snapshot.lightRun.checkpoints;
      const localRacer =
        localPilotId !== null
          ? snapshot.lightRun.racers.find((r) => r.pilotId === localPilotId)
          : undefined;
      const nextIdx = localRacer ? localRacer.checkpointIndex : 0;
      const previewIdx = checkpoints.length > 0 ? (nextIdx + 1) % checkpoints.length : -1;

      for (let i = 0; i < this.checkpointSlots.length; i++) {
        const slot = this.checkpointSlots[i]!;
        const cp = checkpoints[i];
        if (!cp) {
          slot.group.visible = false;
          continue;
        }
        slot.group.visible = true;
        slot.group.position.set(cp.x, cp.y, cp.z);
        slot.group.rotation.set(0, cp.yaw, 0);

        const isNext = i === nextIdx;
        const isPreview = i === previewIdx;
        const ringScale = cp.radius * 0.72;
        const pulse = isNext ? 1.0 + Math.sin(elapsedSec * 5.2) * 0.045 : 1.0;

        slot.ringMesh.scale.setScalar(ringScale * pulse);
        slot.chevronMesh.scale.setScalar(ringScale * 0.34);
        slot.chevronMesh.position.set(
          0,
          ringScale * 0.92 + Math.sin(elapsedSec * 4.4 + i) * 0.7,
          0,
        );

        const ringHex = isNext ? GOLD_HEX : isPreview ? TEAL_PREVIEW_HEX : DIM_SLATE_HEX;
        const ringOpacity = isNext ? 0.92 : isPreview ? 0.56 : 0.24;
        const chevHex = isNext ? GOLD_HEX : CYAN_HEX;
        const chevOpacity = isNext ? 0.95 : isPreview ? 0.62 : 0.22;

        setRibbonUniforms(slot.ringMaterial, ringHex, ringOpacity, elapsedSec);
        setRibbonUniforms(slot.chevronMaterial, chevHex, chevOpacity, elapsedSec);
      }

      const activeCp = checkpoints[nextIdx];
      if (activeCp && snapshot.phase === 'active') {
        this.guideSpireMesh.visible = true;
        this.guideSpireMesh.position.set(
          activeCp.x,
          activeCp.y + LIGHT_RUN_GUIDE_SPIRE_HEIGHT * 0.5,
          activeCp.z,
        );
        const spireOpacity = 0.36 + 0.14 * Math.sin(elapsedSec * 3.8);
        setRibbonUniforms(this.guideSpireMat, GOLD_HEX, spireOpacity, elapsedSec);
      } else {
        this.guideSpireMesh.visible = false;
      }
    } else {
      for (const slot of this.checkpointSlots) {
        slot.group.visible = false;
      }
      this.guideSpireMesh.visible = false;
    }

    if (isPrismCrown && snapshot?.prismCrown) {
      const crown = snapshot.prismCrown;
      const carried = crown.carrierId !== null;
      const bob = Math.sin(elapsedSec * 3.1) * (carried ? 0.25 : 0.65);

      this.crownGroup.visible = true;
      this.crownGroup.position.set(crown.x, crown.y + bob, crown.z);

      this.crownMesh.rotation.y = elapsedSec * (carried ? 2.4 : 1.35);
      this.crownMesh.scale.setScalar(carried ? 0.85 : 1.15);

      this.crownHaloMesh.rotation.y = -elapsedSec * 2.1;
      const haloScale = (carried ? 0.9 : 1.25) * (1.0 + 0.08 * Math.sin(elapsedSec * 4.5));
      this.crownHaloMesh.scale.setScalar(haloScale);
      setRibbonUniforms(this.crownHaloMat, GOLD_HEX, carried ? 0.88 : 0.72, elapsedSec);

      const beaconOpacity = (carried ? 0.56 : 0.42) + 0.12 * Math.sin(elapsedSec * 3.6);
      setRibbonUniforms(this.crownBeaconMat, GOLD_HEX, beaconOpacity, elapsedSec);
    } else {
      this.crownGroup.visible = false;
    }

    if (isFactionWar && rivalGateTarget) {
      this.rivalGateGroup.visible = true;
      this.rivalGateGroup.position.set(rivalGateTarget.x, rivalGateTarget.y, rivalGateTarget.z);
      this.rivalGateRingMesh.rotation.y = elapsedSec * 1.45;
      const ringPulse = 1.0 + 0.11 * Math.sin(elapsedSec * 4.2);
      this.rivalGateRingMesh.scale.setScalar(ringPulse);
      const beaconOpacity = 0.38 + 0.14 * Math.sin(elapsedSec * 3.5);
      setRibbonUniforms(this.rivalGateBeaconMat, rivalGateTarget.colorHex, beaconOpacity, elapsedSec);
      setRibbonUniforms(this.rivalGateRingMat, rivalGateTarget.colorHex, 0.86, elapsedSec);
    } else {
      this.rivalGateGroup.visible = false;
    }
  }

  dispose(): void {
    this.root.removeFromParent();
    this.sharedRingGeom.dispose();
    this.sharedChevronGeom.dispose();
    this.guideSpireGeom.dispose();
    this.crownGeometry.dispose();
    this.crownHaloGeom.dispose();
    this.crownBeaconGeom.dispose();
    this.rivalGateBeaconGeom.dispose();
    this.rivalGateRingGeom.dispose();
    for (const mat of this.trackedMaterials) {
      mat.dispose();
    }
    this.trackedMaterials.length = 0;
  }
}
