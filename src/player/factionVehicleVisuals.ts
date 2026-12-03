import * as THREE from 'three';
import {
  addFoundryStack,
  addHollowFrameBox,
  addOrigamiBlade,
  addSlopedArmorHull,
} from '../actors/actorGeometry.ts';
import { ALL_FACTION_IDS, type FactionId } from '../factions/factionSystem.ts';
import {
  getFactionVehicle,
  type FactionVehicleSpec,
  type VehicleSilhouetteKey,
} from '../factions/factionVehicles.ts';
import {
  VectorMeshBuilder,
  type SurfaceStyle,
  type Vec3,
} from '../geometry/index.ts';
import {
  getFactionArchitecturePalette,
  type FactionArchitecturePalette,
} from '../world/architecture/factionArchitectures.ts';
import type {
  FormShortLabel,
  FormUnlockSource,
  FormVisualOptions,
  PlayerFormDefinition,
} from './formRegistry.ts';
import { BasePlayerFormVisual, addMirroredBox, orientFormGroup } from './formShared.ts';
import { LightRibbonTrail } from './vectorCycleForm.ts';
import {
  ALL_PLAYER_FORM_IDS,
  clampScalar,
  expDampFactor,
  type CycleMotionState,
  type PlayerFormId,
} from './types.ts';

type VehicleKey = `${FactionId}:${PlayerFormId}`;

type AnimatedPartMotion =
  | { readonly kind: 'spin'; readonly axis: 'x' | 'y' | 'z'; readonly rate: number; readonly speedScale?: number }
  | { readonly kind: 'tumble'; readonly rateX: number; readonly rateY: number; readonly rateZ: number }
  | { readonly kind: 'orbit'; readonly rate: number }
  | { readonly kind: 'flutter'; readonly amp: number; readonly freq: number }
  | { readonly kind: 'turret' }
  | { readonly kind: 'cannonRecoil' };

export interface FactionVehiclePartSpec {
  readonly name: string;
  readonly geometry: THREE.BufferGeometry;
  readonly position: Vec3;
  readonly rotation?: Vec3;
  readonly motion: AnimatedPartMotion;
}

interface TrailMountSpec {
  readonly offset: Vec3;
  readonly heightScale: number;
  readonly segments: number;
  readonly minSpacing: number;
}

interface VehicleVisualLayout {
  readonly muzzleLocal: Vec3;
  readonly secondaryMuzzles?: readonly Vec3[];
  readonly fpPosLocal: Vec3;
  readonly fpLookLocal: Vec3;
  readonly trails: readonly TrailMountSpec[];
  readonly hoverBaseY: number;
  readonly hoverBobAmp: number;
  readonly hoverBobFreq: number;
  readonly bankScale: number;
  readonly pitchScale: number;
  readonly useSurfaceNormal: boolean;
  readonly turretPivot?: Vec3;
}

interface CachedVehicleBundle {
  readonly hull: THREE.BufferGeometry;
  readonly parts: readonly FactionVehiclePartSpec[];
}

function vehicleKey(factionId: FactionId, slotFormId: PlayerFormId): VehicleKey {
  return `${factionId}:${slotFormId}`;
}

function wrapSignedAngle(rad: number): number {
  let a = (rad + Math.PI) % (Math.PI * 2);
  if (a < 0) a += Math.PI * 2;
  return a - Math.PI;
}

function parseHexColor(hex: string): number {
  return Number.parseInt(hex.replace('#', ''), 16);
}

/** Emits a symmetric X-mirrored pair of folded origami crystal blades (Weavers grammar). */
function addMirroredOrigamiBlade(
  builder: VectorMeshBuilder,
  base: Vec3,
  tip: Vec3,
  wingVec: Vec3,
  thickVec: Vec3,
  style: SurfaceStyle,
  midRatio = 0.34,
  backWingScale = 0.3,
): void {
  addOrigamiBlade(builder, base, tip, wingVec, thickVec, style, midRatio, backWingScale);
  addOrigamiBlade(
    builder,
    [-base[0], base[1], base[2]],
    [-tip[0], tip[1], tip[2]],
    [-wingVec[0], wingVec[1], wingVec[2]],
    [-thickVec[0], thickVec[1], thickVec[2]],
    style,
    midRatio,
    backWingScale,
  );
}

/** Emits a symmetric X-mirrored pair of tapered prisms. */
function addMirroredTaperedPrism(
  builder: VectorMeshBuilder,
  baseCenter: Vec3,
  height: number,
  bottomRadius: number | readonly [number, number],
  topRadius: number | readonly [number, number],
  sides: number,
  style: SurfaceStyle,
  capStyle?: SurfaceStyle,
  phaseAngle = 0,
): void {
  for (const side of [-1, 1] as const) {
    builder.addTaperedPrism({
      baseCenter: [side * baseCenter[0], baseCenter[1], baseCenter[2]],
      height,
      bottomRadius,
      topRadius,
      sides,
      phaseAngle,
      style,
      capStyle,
    });
  }
}

/** Builds a clean single tilted/horizontal ring truss geometry centered at origin. */
function buildRingPartGeometry(
  radius: number,
  tubeWidth: number,
  tubeDepth: number,
  segments: number,
  style: SurfaceStyle,
  accentStyle: SurfaceStyle,
  flatXZ = true,
): THREE.BufferGeometry {
  const b = new VectorMeshBuilder();
  b.addRingTruss({
    center: [0, 0, 0],
    radius,
    tubeWidth,
    tubeDepth,
    segments,
    rotation: flatXZ ? [Math.PI * 0.5, 0, 0] : [0, 0, 0],
    style,
    accentStyle,
  });
  return b.toBufferGeometry();
}

// ============================================================================
// 16 STARCRAFT-DISTINCT FACTION VEHICLE HULL BUILDERS (STRICTLY -Z FORWARD, Y >= 0)
// ============================================================================

type HullBuilderFn = (builder: VectorMeshBuilder, pal: FactionArchitecturePalette) => void;
type PartsBuilderFn = (pal: FactionArchitecturePalette) => FactionVehiclePartSpec[];

const HULL_BUILDERS: Readonly<Record<VehicleKey, HullBuilderFn>> = {
  // --------------------------------------------------------------------------
  // WEAVERS: Razor-sharp folded origami crystal — ZERO addBox slabs!
  // --------------------------------------------------------------------------
  'weavers:cycle'(b, pal) {
    // Silkblade Runner: swept folded-paper needle tri-skiff (~4.5m long, ~1.9m wide)
    addOrigamiBlade(b, [0, 0.48, 2.05], [0, 0.44, -2.35], [0.46, 0, 0], [0, 0.24, 0], pal.primary, 0.34, 1.0);
    // Razor dorsal origami keel ridge
    addOrigamiBlade(b, [0, 0.66, 1.65], [0, 0.58, -1.75], [0, 0.46, 0], [0.12, 0, 0], pal.secondary, 0.42, 0.12);
    // Forward crystal prow diamond emitter
    b.addPolyhedron({
      center: [0, 0.44, -2.18],
      radius: 0.18,
      kind: 'diamond',
      scale: [0.68, 0.45, 1.65],
      rotation: [Math.PI * 0.5, 0, 0],
      style: pal.glow,
    });
    // Twin angled swept translucent-edged origami stabilizer wings
    addMirroredOrigamiBlade(b, [0.24, 0.52, -0.75], [0.98, 0.88, 1.75], [0.22, 0.12, -0.58], [0, 0.08, 0], pal.secondary, 0.36, 0.25);
    addMirroredOrigamiBlade(b, [0.3, 0.56, -0.45], [0.92, 0.94, 1.55], [0.1, 0.08, -0.22], [0, 0.05, 0], pal.accent, 0.38, 0.2);
    // Lower twin tri-skiff crystal skim-blades (y >= 0.06)
    addMirroredOrigamiBlade(b, [0.56, 0.16, 1.48], [0.54, 0.18, -1.85], [0.16, 0.04, 0], [0, 0.1, 0], pal.primary, 0.45, 0.8);
    // Angled crystal struts linking fuselage to twin skim-blades
    addMirroredOrigamiBlade(b, [0.24, 0.42, -0.35], [0.56, 0.18, -0.85], [0.06, 0.08, 0.55], [0, 0.08, 0], pal.glow, 0.5, 0.6);
    // Split ribbon-tail V emitter blades (+Z)
    addMirroredOrigamiBlade(b, [0.14, 0.46, 1.25], [0.52, 0.42, 2.22], [0.14, 0.18, 0], [0, 0.07, 0], pal.glow, 0.4, 0.3);
  },

  'weavers:hover_prism'(b, pal) {
    // Prism Glider: wide twin-wing diamond origami manta skimmer (~3.85m wide, ~2.9m long)
    b.addTaperedPrism({
      baseCenter: [0, 1.04, 0.0],
      height: 0.54,
      bottomRadius: [1.05, 1.25],
      topRadius: [0.18, 0.28],
      sides: 4,
      style: pal.primary,
      capStyle: pal.glow,
    });
    b.addTaperedPrism({
      baseCenter: [0, 0.66, 0.0],
      height: 0.38,
      bottomRadius: [0.24, 0.32],
      topRadius: [1.05, 1.25],
      sides: 4,
      style: pal.secondary,
    });
    // Wide swept diamond origami manta wings
    addMirroredOrigamiBlade(b, [0.55, 1.02, -0.35], [1.96, 1.18, 0.72], [0.25, 0.06, 0.86], [0, 0.13, 0], pal.secondary, 0.34, 0.32);
    addMirroredOrigamiBlade(b, [0.62, 1.1, -0.42], [1.86, 1.24, 0.48], [0.12, 0.08, 0.34], [0, 0.06, 0], pal.accent, 0.38, 0.22);
    // Forward twin origami beam-cutter lancet prongs (-Z)
    addMirroredOrigamiBlade(b, [0.34, 1.04, -0.55], [0.28, 1.02, -1.68], [0.18, 0.04, 0], [0, 0.09, 0], pal.glow, 0.36, 0.45);
    // Dorsal crystal sensor crest & twin swept rear manta tail fins
    b.addPolyhedron({
      center: [0, 1.66, -0.05],
      radius: 0.22,
      kind: 'diamond',
      scale: [0.75, 1.35, 1.1],
      style: pal.glow,
    });
    addMirroredOrigamiBlade(b, [0.36, 1.02, 0.68], [0.72, 1.48, 1.48], [0.06, 0.22, -0.18], [0.08, 0, 0], pal.primary, 0.4, 0.25);
  },

  'weavers:delta_wing'(b, pal) {
    // Zephyr Kite: wide swept origami paper-crane chevron interceptor (~5.35m span, ~4.1m long)
    addOrigamiBlade(b, [0, 0.78, 1.75], [0, 0.76, -2.25], [0.52, 0, 0], [0, 0.24, 0], pal.primary, 0.35, 1.0);
    // High-folded paper-crane dorsal ridge
    addOrigamiBlade(b, [0, 0.96, 1.35], [0, 0.88, -1.65], [0, 0.52, 0], [0.14, 0, 0], pal.secondary, 0.38, 0.14);
    // Primary sweeping origami chevron wings (span ~5.35m)
    addMirroredOrigamiBlade(b, [0.38, 0.8, -0.95], [2.68, 0.94, 1.15], [0.28, 0.05, 1.18], [0, 0.12, 0], pal.primary, 0.34, 0.28);
    // Layered upper folded origami wing pleats (dihedral)
    addMirroredOrigamiBlade(b, [0.46, 0.92, -0.45], [2.05, 1.32, 0.85], [0.16, 0.12, 0.62], [0, 0.08, 0], pal.secondary, 0.36, 0.24);
    // Razor ice-white leading-edge crystal trim blades
    addMirroredOrigamiBlade(b, [0.42, 0.82, -1.18], [2.52, 0.96, 0.72], [0.1, 0.04, 0.24], [0, 0.05, 0], pal.accent, 0.42, 0.2);
    // Wingtip dart salvo crystal lance pods + long trailing crystal feather-fins
    addMirroredOrigamiBlade(b, [2.08, 0.76, 0.75], [2.15, 0.76, -0.05], [0.14, 0, 0], [0, 0.1, 0], pal.glow, 0.42, 0.6);
    addMirroredOrigamiBlade(b, [2.35, 0.92, 0.92], [2.62, 1.06, 2.08], [0.12, 0.14, 0], [0, 0.06, 0], pal.glow, 0.35, 0.25);
    // Forward crystal nose emitter
    b.addPolyhedron({
      center: [0, 0.76, -2.14],
      radius: 0.16,
      kind: 'diamond',
      scale: [0.7, 0.48, 1.65],
      rotation: [Math.PI * 0.5, 0, 0],
      style: pal.glow,
    });
  },

  'weavers:siege_monolith'(b, pal) {
    // Spire Weaver: tall levitating faceted origami prism spire cruiser (~3.2m tall hull, ~3.4m wide)
    // Lower tapered crystal keel (y = 0.08..1.28)
    b.addTaperedPrism({
      baseCenter: [0, 0.08, 0.0],
      height: 1.2,
      bottomRadius: [0.22, 0.26],
      topRadius: [1.18, 1.38],
      sides: 6,
      phaseAngle: Math.PI / 6,
      style: pal.secondary,
      capStyle: pal.glow,
    });
    // Upper soaring faceted crystal spire (y = 1.28..3.15)
    b.addTaperedPrism({
      baseCenter: [0, 1.28, 0.12],
      height: 1.88,
      bottomRadius: [1.02, 1.18],
      topRadius: [0.12, 0.14],
      sides: 3,
      phaseAngle: -Math.PI * 0.5,
      style: pal.primary,
      capStyle: pal.accent,
    });
    // Crown crystal apex diamond
    b.addPolyhedron({
      center: [0, 3.22, 0.12],
      radius: 0.26,
      kind: 'diamond',
      scale: [0.72, 1.45, 0.72],
      style: pal.glow,
    });
    // Twin forward origami lance-prow shields (-Z)
    addMirroredOrigamiBlade(b, [0.58, 1.12, -0.45], [0.95, 0.96, -2.18], [0.24, 0.42, 0], [0.12, 0, 0], pal.primary, 0.36, 0.35);
    addMirroredOrigamiBlade(b, [0.68, 1.22, -0.25], [1.62, 1.56, 0.75], [0.18, 0.36, 0.45], [0.1, 0, 0], pal.secondary, 0.35, 0.3);
    // Swept rear origami fin-vanes (+Z)
    addMirroredOrigamiBlade(b, [0.46, 1.05, 0.95], [1.15, 0.65, 2.15], [0.14, 0.34, 0], [0.1, 0, 0], pal.glow, 0.4, 0.28);
    addOrigamiBlade(b, [0, 1.45, 0.95], [0, 2.45, 1.98], [0, 0.32, -0.35], [0.14, 0, 0], pal.accent, 0.4, 0.2);
  },

  // --------------------------------------------------------------------------
  // ARCHITECTS: Brutalist hollow megacubes, cantilevered trusses, suspended cores
  // --------------------------------------------------------------------------
  'architects:cycle'(b, pal) {
    // Vector Strider: hollow brutalist ring-frame chassis with cantilevered parallel gyro-rails
    // Central hollow rectangular structural bay (exposing suspended rotating violet core)
    addHollowFrameBox(b, [0, 0.78, -0.15], [1.12, 0.96, 1.85], 0.14, pal.primary);
    // Cantilevered twin parallel titanium gyro-rails projecting fore & aft
    addMirroredBox(b, [0.74, 0.72, -0.18], [0.18, 0.24, 3.78], [0, 0, 0], pal.secondary);
    addMirroredBox(b, [0.74, 0.88, -0.28], [0.08, 0.08, 3.45], [0, 0, 0], pal.glow);
    // Twin vertical octagonal brutalist hollow gyro-wheel frames (fore & aft, touching y = 0.05)
    b.addRingTruss({
      center: [0, 0.58, -1.48],
      radius: 0.48,
      tubeWidth: 0.12,
      tubeDepth: 0.26,
      segments: 8,
      rotation: [0, Math.PI * 0.5, 0],
      style: pal.secondary,
      accentStyle: pal.glow,
    });
    b.addRingTruss({
      center: [0, 0.58, 1.38],
      radius: 0.5,
      tubeWidth: 0.13,
      tubeDepth: 0.32,
      segments: 8,
      rotation: [0, Math.PI * 0.5, 0],
      style: pal.secondary,
      accentStyle: pal.glow,
    });
    // Forward cantilevered rail-bolt emitter gantry (-Z)
    b.addBox({ center: [0, 0.78, -2.06], size: [1.56, 0.14, 0.22], style: pal.primary });
    addMirroredBox(b, [0.34, 0.78, -1.96], [0.12, 0.16, 0.62], [0, 0, 0], pal.glow);
    // Rear cantilevered orthogonal monolith fins (+Z)
    addMirroredBox(b, [0.84, 1.02, 1.65], [0.12, 0.68, 0.72], [0, 0, 0], pal.primary);
    b.addBox({ center: [0, 0.96, 1.92], size: [1.58, 0.16, 0.24], style: pal.accent });
  },

  'architects:hover_prism'(b, pal) {
    // Lattice Lens: suspended nested hollow cube-frame gimbal with 4 orthogonal stabilizer arms
    addHollowFrameBox(b, [0, 1.25, 0], [1.84, 1.56, 1.84], 0.16, pal.primary);
    // 4 cantilevered orthogonal titanium stabilizer outriggers (±X, -Z, +Z)
    addMirroredBox(b, [1.26, 1.25, 0], [0.68, 0.18, 0.22], [0, 0, 0], pal.secondary);
    addMirroredBox(b, [1.58, 1.25, 0], [0.22, 0.86, 0.42], [0, 0, 0], pal.primary);
    addMirroredBox(b, [1.66, 1.25, 0], [0.08, 0.72, 0.14], [0, 0, 0], pal.glow);
    // Forward optical collimator box-frame aperture (-Z)
    addHollowFrameBox(b, [0, 1.25, -1.28], [0.92, 0.74, 0.62], 0.11, pal.secondary);
    addMirroredBox(b, [0.42, 1.25, -1.52], [0.09, 0.12, 0.42], [0, 0, 0], pal.glow);
    // Rear orthogonal counterweight beam & thruster monolith (+Z)
    b.addBox({ center: [0, 1.25, 1.26], size: [0.42, 0.34, 0.58], style: pal.secondary });
    b.addBox({ center: [0, 1.25, 1.52], size: [0.76, 0.44, 0.14], style: pal.glow });
    // Ventral stabilizer ring plinth (y >= 0.36)
    addHollowFrameBox(b, [0, 0.44, 0], [1.18, 0.18, 1.18], 0.12, pal.glow);
  },

  'architects:delta_wing'(b, pal) {
    // Orthogon Hawk: forward-swept brutalist twin-boom frame with hollow box-wing trusses
    // Central orthogonal spine & forward sensor cube (-Z)
    addHollowFrameBox(b, [0, 0.78, -0.15], [0.84, 0.52, 2.2], 0.12, pal.primary);
    b.addBox({ center: [0, 0.78, -1.62], size: [0.46, 0.34, 0.86], style: pal.secondary });
    b.addBox({ center: [0, 0.78, -2.02], size: [0.26, 0.16, 0.18], style: pal.glow });
    // Twin long parallel brutalist booms (x = ±1.15)
    addMirroredBox(b, [1.15, 0.78, 0.05], [0.34, 0.38, 3.35], [0, 0, 0], pal.primary);
    addMirroredBox(b, [1.15, 1.0, 0.0], [0.12, 0.1, 3.05], [0, 0, 0], pal.glow);
    // Forward-swept hollow box-wing trusses sweeping OUT to ±2.52 and FORWARD to z = -1.25!
    for (const side of [-1, 1] as const) {
      b.addTrussSpan({
        start: [side * 1.15, 0.78, 0.65],
        end: [side * 2.38, 0.78, -1.05],
        width: 0.42,
        height: 0.28,
        segments: 2,
        crossSection: 'triangle',
        strutThickness: 0.075,
        style: pal.secondary,
      });
      // Outer forward-swept hollow targeting rail-pod cage
      addHollowFrameBox(b, [side * 2.38, 0.76, -1.12], [0.46, 0.48, 1.06], 0.09, pal.primary);
      b.addBox({ center: [side * 2.38, 0.76, -1.32], size: [0.16, 0.18, 0.92], style: pal.glow });
    }
    // Rear cross-truss bridge uniting the twin booms
    b.addBox({ center: [0, 0.82, 1.48], size: [2.42, 0.22, 0.36], style: pal.secondary });
    addMirroredBox(b, [1.15, 1.16, 1.38], [0.12, 0.56, 0.68], [0, 0, 0], pal.accent);
  },

  'architects:siege_monolith'(b, pal) {
    // Monolith Cube: massive levitating hollow brutalist megacube fortress with 4 corner pylons
    // Monumental outer hollow megacube frame (2.75 × 2.15 × 2.75)
    addHollowFrameBox(b, [0, 1.24, 0.05], [2.75, 2.15, 2.75], 0.26, pal.primary);
    // Upper & lower armored cantilevered collar slabs
    b.addBox({ center: [0, 2.36, 0.05], size: [2.1, 0.18, 2.1], style: pal.secondary });
    b.addBox({ center: [0, 0.16, 0.05], size: [2.05, 0.16, 2.05], style: pal.secondary });
    // 4 detached-look corner stabilizer pylons linked by horizontal cantilevers
    for (const dx of [-1, 1] as const) {
      for (const dz of [-1, 1] as const) {
        b.addBox({ center: [dx * 1.56, 1.24, dz * 1.38], size: [0.56, 0.24, 0.24], style: pal.secondary });
        b.addBox({ center: [dx * 1.84, 1.18, dz * 1.62], size: [0.44, 2.12, 0.48], style: pal.primary });
        b.addBox({ center: [dx * 1.84, 0.14, dz * 1.62], size: [0.52, 0.16, 0.56], style: pal.glow });
        b.addBox({ center: [dx * 1.84, 2.28, dz * 1.62], size: [0.34, 0.18, 0.34], style: pal.accent });
      }
    }
    // Forward brutalist rail-aperture frame plates (-Z)
    addMirroredBox(b, [0.92, 1.24, -1.48], [0.36, 1.58, 0.26], [0, 0, 0], pal.secondary);
    addMirroredBox(b, [0.92, 1.24, -1.62], [0.12, 1.24, 0.08], [0, 0, 0], pal.glow);
  },

  // --------------------------------------------------------------------------
  // RECLAIMERS: Sloped blast armor, ribbed smokestacks, rugged forge-war machinery
  // --------------------------------------------------------------------------
  'reclaimers:cycle'(b, pal) {
    // Forge Ram: heavy sloped-armor wedge-tread bruiser with ram prow & twin ribbed stacks
    addSlopedArmorHull(b, [0, 0.24, 0.05], 0.86, [0.88, 1.55], [0.58, 1.08], pal.primary, pal.secondary);
    // Heavy twin wedge-tread pontoons flanking the hull (y = 0.04..0.68)
    addMirroredBox(b, [0.88, 0.36, 0.05], [0.56, 0.64, 3.45], [0, 0, 0], pal.primary);
    addMirroredBox(b, [1.14, 0.36, 0.05], [0.12, 0.44, 3.12], [0, 0, 0.16], pal.secondary);
    addMirroredBox(b, [1.18, 0.38, 0.0], [0.06, 0.14, 2.75], [0, 0, 0], pal.glow);
    // Heavy forward sloped armored ramming dozer-prow (-Z)
    b.addBox({ center: [0, 0.38, -1.96], size: [1.96, 0.56, 0.62], rotation: [0.38, 0, 0], style: pal.secondary });
    b.addBox({ center: [0, 0.22, -2.26], size: [1.74, 0.16, 0.26], rotation: [0.46, 0, 0], style: pal.accent });
    // Heavy twin-barrel nose autocannon protruding above ram prow
    addMirroredBox(b, [0.26, 0.72, -1.86], [0.18, 0.18, 1.22], [0, 0, 0], pal.secondary);
    addMirroredBox(b, [0.26, 0.72, -2.44], [0.12, 0.12, 0.12], [0, 0, 0], pal.glow);
    // Twin ribbed industrial foundry exhaust stacks (+Z)
    addFoundryStack(b, [-0.74, 0.72, 1.15], 0.92, 0.22, pal.secondary, pal.glow, 2);
    addFoundryStack(b, [0.74, 0.72, 1.15], 0.92, 0.22, pal.secondary, pal.glow, 2);
    // Rear ember exhaust manifold
    b.addBox({ center: [0, 0.56, 1.88], size: [1.46, 0.44, 0.38], style: pal.primary });
    b.addBox({ center: [0, 0.52, 2.08], size: [1.12, 0.2, 0.08], style: pal.glow });
  },

  'reclaimers:hover_prism'(b, pal) {
    // Crucible Skiff: wide industrial sloped-hull forge barge with twin thruster cowls & torch snout
    addSlopedArmorHull(b, [0, 0.58, 0.05], 0.96, [1.38, 1.48], [0.96, 1.06], pal.primary, pal.secondary);
    // Twin heavy armored side thruster cowls with glowing underside bells (y >= 0.26)
    addMirroredBox(b, [1.48, 0.88, 0.08], [0.64, 0.76, 2.28], [0, 0, 0.14], pal.secondary);
    addMirroredTaperedPrism(b, [1.48, 0.26, 0.08], 0.36, [0.36, 0.86], [0.28, 0.72], 6, pal.accent, pal.glow);
    // Heavy forward thermal plasma-torch emitter snout & slag furnace grille (-Z)
    b.addBox({ center: [0, 0.98, -1.42], size: [1.26, 0.52, 0.74], style: pal.primary });
    b.addBox({ center: [0, 0.96, -1.82], size: [0.96, 0.24, 0.14], style: pal.glow });
    addMirroredBox(b, [0.68, 0.98, -1.56], [0.16, 0.44, 0.62], [0, -0.18, 0], pal.secondary);
    // Twin short ribbed crucible smokestacks aft (+Z)
    addFoundryStack(b, [-0.88, 1.28, 0.96], 0.72, 0.2, pal.secondary, pal.glow, 1);
    addFoundryStack(b, [0.88, 1.28, 0.96], 0.72, 0.2, pal.secondary, pal.glow, 1);
    // Rear slag vent bulkhead
    b.addBox({ center: [0, 0.88, 1.42], size: [1.56, 0.46, 0.28], style: pal.accent });
  },

  'reclaimers:delta_wing'(b, pal) {
    // Slag Gunship: heavy armored twin-nacelle VTOL forge gunship (chunky Banshee/gunship profile)
    addSlopedArmorHull(b, [0, 0.56, -0.18], 0.88, [0.86, 1.72], [0.58, 1.24], pal.primary, pal.secondary);
    // Armored nose cockpit & chin cannon (-Z)
    b.addBox({ center: [0, 0.82, -1.68], size: [0.76, 0.46, 0.82], rotation: [0.14, 0, 0], style: pal.secondary });
    b.addBox({ center: [0, 0.74, -2.06], size: [0.28, 0.22, 0.44], style: pal.glow });
    // Chunky stub-wings + heavy twin armored VTOL ducted turbine nacelles (x = ±1.78)
    addMirroredBox(b, [1.14, 0.88, 0.18], [1.18, 0.26, 1.15], [0, 0.08, -0.08], pal.primary);
    addMirroredBox(b, [1.78, 0.92, 0.28], [0.96, 0.68, 2.28], [0, 0, 0], pal.secondary);
    // Sloped outer blast-shield skirts on each nacelle
    addMirroredBox(b, [2.32, 0.86, 0.25], [0.18, 0.56, 2.02], [0, 0, 0.24], pal.primary);
    addMirroredBox(b, [1.78, 0.92, 1.46], [0.68, 0.36, 0.16], [0, 0, 0], pal.glow);
    // Underslung multi-tube blast rocket pods under each nacelle
    addMirroredBox(b, [1.78, 0.46, -0.58], [0.58, 0.36, 1.06], [0, 0, 0], pal.primary);
    addMirroredBox(b, [1.78, 0.46, -1.12], [0.46, 0.22, 0.1], [0, 0, 0], pal.glow);
    // Rear angled ember afterburner smokestacks & twin tail stabilizer fins (+Z)
    addFoundryStack(b, [-0.56, 1.18, 1.05], 0.76, 0.2, pal.secondary, pal.glow, 1);
    addFoundryStack(b, [0.56, 1.18, 1.05], 0.76, 0.2, pal.secondary, pal.glow, 1);
    addMirroredBox(b, [0.68, 1.24, 1.62], [0.14, 0.68, 0.76], [-0.18, 0, -0.18], pal.primary);
  },

  'reclaimers:siege_monolith'(b, pal) {
    // Foundry Dreadnought: massive sloped-armor hex-hull siege dreadnought with twin towering stacks
    b.addTaperedPrism({
      baseCenter: [0, 0.18, 0.05],
      height: 1.06,
      bottomRadius: [1.85, 2.38],
      topRadius: [1.38, 1.82],
      sides: 6,
      style: pal.primary,
      capStyle: pal.secondary,
    });
    // Heavy flanking armored dreadnought tread-sponsons (x = ±1.92, total width ~4.7m)
    addMirroredBox(b, [1.92, 0.54, 0.05], [0.92, 0.88, 4.45], [0, 0, 0], pal.primary);
    addMirroredBox(b, [2.36, 0.5, 0.05], [0.18, 0.68, 4.12], [0, 0, 0.2], pal.secondary);
    addMirroredBox(b, [2.42, 0.56, 0.05], [0.08, 0.18, 3.65], [0, 0, 0], pal.glow);
    // Forward heavy sloped cowcatcher dozer-ram prow (-Z)
    b.addBox({ center: [0, 0.46, -2.38], size: [2.75, 0.62, 0.74], rotation: [0.34, 0, 0], style: pal.secondary });
    b.addBox({ center: [0, 0.36, -2.72], size: [2.25, 0.2, 0.16], style: pal.glow });
    // Twin towering ribbed industrial foundry smokestacks dominating the rear silhouette (+Z)
    addFoundryStack(b, [-1.42, 1.06, 1.48], 1.88, 0.34, pal.secondary, pal.glow, 3);
    addFoundryStack(b, [1.42, 1.06, 1.48], 1.88, 0.34, pal.secondary, pal.glow, 3);
    // Rear armored furnace bulkhead & dual thruster grates
    b.addBox({ center: [0, 0.56, 2.34], size: [2.35, 0.66, 0.48], style: pal.secondary });
    b.addBox({ center: [0, 0.54, 2.58], size: [1.78, 0.28, 0.1], style: pal.glow });
  },

  // --------------------------------------------------------------------------
  // ARCHIVISTS: Fluted alabaster obelisks, domed sanctuaries, golden astrolabes
  // --------------------------------------------------------------------------
  'archivists:cycle'(b, pal) {
    // Astrolabe Chariot: sculpted alabaster stepped-prow hover-chariot with luminous solar crest spire
    // Lower sculpted alabaster hover-keel (y >= 0.14)
    b.addTaperedPrism({
      baseCenter: [0, 0.14, 0.0],
      height: 0.46,
      bottomRadius: [0.68, 1.72],
      topRadius: [0.92, 2.02],
      sides: 8,
      style: pal.primary,
      capStyle: pal.secondary,
    });
    // Stepped alabaster upper deck & fluted ceremonial prow (-Z)
    b.addTaperedPrism({
      baseCenter: [0, 0.6, 0.12],
      height: 0.42,
      bottomRadius: [0.76, 1.56],
      topRadius: [0.54, 1.24],
      sides: 8,
      style: pal.secondary,
      capStyle: pal.primary,
    });
    // Fluted colonnade side-fenders with golden trim
    addMirroredBox(b, [0.78, 0.56, -0.05], [0.22, 0.36, 2.86], [0, 0, -0.14], pal.primary);
    addMirroredBox(b, [0.88, 0.58, -0.05], [0.07, 0.14, 2.68], [0, 0, -0.14], pal.glow);
    // Forward golden harmonic prow spire (-Z)
    b.addTaperedPrism({
      baseCenter: [0, 0.64, -1.78],
      height: 0.48,
      bottomRadius: [0.34, 0.26],
      topRadius: [0.05, 0.05],
      sides: 6,
      topOffset: [0, 0.04, -0.46],
      style: pal.glow,
    });
    // Rear luminous solar crest obelisk spire (+Z)
    b.addTaperedPrism({
      baseCenter: [0, 0.98, 0.92],
      height: 0.78,
      bottomRadius: [0.26, 0.36],
      topRadius: [0.04, 0.06],
      sides: 6,
      topOffset: [0, 0, 0.36],
      style: pal.primary,
      capStyle: pal.glow,
    });
    b.addPolyhedron({
      center: [0, 1.78, 1.28],
      radius: 0.15,
      kind: 'diamond',
      style: pal.glow,
    });
  },

  'archivists:hover_prism'(b, pal) {
    // Sanctuary Vessel: graceful domed alabaster saucer-sanctuary with underside harmonic lens
    // Wide 12-sided fluted alabaster sanctuary saucer disc
    b.addTaperedPrism({
      baseCenter: [0, 0.88, 0],
      height: 0.42,
      bottomRadius: 1.32,
      topRadius: 1.12,
      sides: 12,
      style: pal.primary,
      capStyle: pal.secondary,
    });
    // Faceted alabaster geodesic sanctuary dome
    b.addPolyhedron({
      center: [0, 1.32, 0],
      radius: 0.78,
      kind: 'geodesic1',
      scale: [1.0, 0.84, 1.0],
      style: pal.primary,
    });
    // Golden crown finial spire
    b.addTaperedPrism({
      baseCenter: [0, 1.92, 0],
      height: 0.44,
      bottomRadius: 0.18,
      topRadius: 0.03,
      sides: 6,
      style: pal.glow,
    });
    // Underside harmonic crystal lens (y = 0.38..0.88)
    b.addTaperedPrism({
      baseCenter: [0, 0.38, 0],
      height: 0.5,
      bottomRadius: 0.22,
      topRadius: 0.88,
      sides: 8,
      style: pal.accent,
      capStyle: pal.glow,
    });
    // Forward golden sighting arch & resonant beam prow (-Z)
    b.addSegmentedArch({
      center: [0, 0.84, -1.32],
      span: 0.92,
      height: 0.52,
      depth: 0.22,
      ringWidth: 0.12,
      segments: 6,
      pointed: 0.2,
      style: pal.glow,
      innerStyle: pal.secondary,
    });
  },

  'archivists:delta_wing'(b, pal) {
    // Solaris Seraph: curved golden-ringed celestial crescent-wing craft with fluted alabaster fuselage
    // Fluted 8-sided alabaster central fuselage
    b.addTaperedPrism({
      baseCenter: [0, 0.58, -0.05],
      height: 0.44,
      bottomRadius: [0.54, 1.72],
      topRadius: [0.38, 1.42],
      sides: 8,
      style: pal.primary,
      capStyle: pal.secondary,
    });
    // Celestial golden prow spear (-Z)
    b.addPolyhedron({
      center: [0, 0.78, -1.86],
      radius: 0.22,
      kind: 'diamond',
      scale: [0.68, 0.46, 1.65],
      rotation: [Math.PI * 0.5, 0, 0],
      style: pal.glow,
    });
    // Curved segmented crescent-arc wings sweeping gracefully backward to x = ±2.58
    const wingSegments: ReadonlyArray<{
      x: number;
      z: number;
      w: number;
      d: number;
      yaw: number;
    }> = [
      { x: 0.86, z: -0.58, w: 0.92, d: 0.58, yaw: -0.26 },
      { x: 1.62, z: -0.18, w: 0.96, d: 0.48, yaw: -0.58 },
      { x: 2.24, z: 0.46, w: 0.88, d: 0.36, yaw: -0.96 },
      { x: 2.56, z: 1.08, w: 0.58, d: 0.22, yaw: -1.24 },
    ];
    for (const seg of wingSegments) {
      addMirroredBox(b, [seg.x, 0.78, seg.z], [seg.w, 0.16, seg.d], [0, seg.yaw, 0.04], pal.primary);
      addMirroredBox(b, [seg.x, 0.84, seg.z - 0.12], [seg.w * 0.92, 0.07, 0.1], [0, seg.yaw, 0.04], pal.glow);
    }
    // Celestial golden sanctuary arch crowning the aft fuselage (+Z)
    b.addSegmentedArch({
      center: [0, 0.82, 0.78],
      span: 1.72,
      height: 0.82,
      depth: 0.2,
      ringWidth: 0.14,
      segments: 8,
      pointed: 0.18,
      style: pal.glow,
      innerStyle: pal.primary,
    });
  },

  'archivists:siege_monolith'(b, pal) {
    // Vault Sovereign: floating fluted alabaster obelisk-citadel encircled by twin astrolabe rings
    // Ventral tapered harmonic crystal pedestal (y = 0.12..0.92)
    b.addTaperedPrism({
      baseCenter: [0, 0.12, 0.05],
      height: 0.8,
      bottomRadius: 0.34,
      topRadius: 1.24,
      sides: 8,
      style: pal.accent,
      capStyle: pal.glow,
    });
    // Tall fluted 8-sided alabaster obelisk-citadel shaft (y = 0.92..2.85)
    b.addTaperedPrism({
      baseCenter: [0, 0.92, 0.05],
      height: 1.92,
      bottomRadius: 1.06,
      topRadius: 0.54,
      sides: 8,
      style: pal.primary,
      capStyle: pal.secondary,
    });
    // Golden obelisk pyramidion apex (y = 2.84..3.48)
    b.addTaperedPrism({
      baseCenter: [0, 2.84, 0.05],
      height: 0.64,
      bottomRadius: 0.56,
      topRadius: 0.04,
      sides: 4,
      phaseAngle: Math.PI * 0.25,
      style: pal.glow,
    });
    // 4 fluted alabaster corner sanctuary colonnade buttresses
    for (const dx of [-1, 1] as const) {
      for (const dz of [-1, 1] as const) {
        b.addTaperedPrism({
          baseCenter: [dx * 1.12, 0.48, 0.05 + dz * 1.02],
          height: 1.65,
          bottomRadius: 0.24,
          topRadius: 0.18,
          sides: 6,
          style: pal.secondary,
          capStyle: pal.glow,
        });
      }
    }
    // Forward ceremonial alabaster prow balcony (-Z)
    b.addBox({ center: [0, 0.96, -1.56], size: [1.38, 0.32, 0.88], style: pal.primary });
    b.addBox({ center: [0, 0.98, -2.02], size: [1.02, 0.14, 0.12], style: pal.glow });
  },
};

// ============================================================================
// ANIMATED SUB-PARTS PER VEHICLE (SPINNING RINGS, ORBITING LANCETS, SLEWING TURRETS)
// ============================================================================

const PARTS_BUILDERS: Readonly<Record<VehicleKey, PartsBuilderFn>> = {
  'weavers:cycle'(pal) {
    const b = new VectorMeshBuilder();
    b.addPolyhedron({ center: [0, 0, 0], radius: 0.22, kind: 'diamond', scale: [0.55, 1.25, 0.55], style: pal.glow });
    addMirroredOrigamiBlade(b, [0.14, 0, 0], [0.42, 0.12, 0.25], [0, 0.08, -0.14], [0, 0.04, 0], pal.accent, 0.4, 0.3);
    return [
      {
        name: 'SilkbladeResonanceVane',
        geometry: b.toBufferGeometry(),
        position: [0, 1.08, 0.25],
        motion: { kind: 'spin', axis: 'y', rate: 2.8, speedScale: 0.08 },
      },
    ];
  },

  'weavers:hover_prism'(pal) {
    const b = new VectorMeshBuilder();
    b.addPolyhedron({ center: [0, 0, 0], radius: 0.34, kind: 'octahedron', scale: [1.0, 0.78, 1.0], style: pal.glow });
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      addOrigamiBlade(
        b,
        [ca * 0.36, 0, sa * 0.36],
        [ca * 1.15, 0.08, sa * 1.15],
        [-sa * 0.24, 0.04, ca * 0.24],
        [0, 0.07, 0],
        pal.accent,
        0.36,
        0.25,
      );
    }
    return [
      {
        name: 'PrismGliderVentralGyro',
        geometry: b.toBufferGeometry(),
        position: [0, 0.48, 0],
        motion: { kind: 'spin', axis: 'y', rate: 2.6 },
      },
    ];
  },

  'weavers:delta_wing'(pal) {
    const b = new VectorMeshBuilder();
    addMirroredOrigamiBlade(b, [0.22, 0.04, 0], [0.85, 0.32, 1.12], [0.12, 0.18, -0.22], [0, 0.05, 0], pal.glow, 0.36, 0.25);
    return [
      {
        name: 'ZephyrKiteTailFeathers',
        geometry: b.toBufferGeometry(),
        position: [0, 0.92, 1.48],
        motion: { kind: 'flutter', amp: 0.12, freq: 6.5 },
      },
    ];
  },

  'weavers:siege_monolith'(pal) {
    // 3 floating orbiting crystal lancet pylons + slewing dorsal prism lance-mortar emitter
    const orbitB = new VectorMeshBuilder();
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      const ox = Math.cos(a) * 1.65;
      const oz = Math.sin(a) * 1.65;
      addOrigamiBlade(orbitB, [ox, 0, oz], [ox, 1.05, oz], [Math.cos(a) * 0.26, 0, Math.sin(a) * 0.26], [-Math.sin(a) * 0.14, 0, Math.cos(a) * 0.14], pal.glow, 0.34, 0.5);
      addOrigamiBlade(orbitB, [ox, 0, oz], [ox, -0.78, oz], [Math.cos(a) * 0.22, 0, Math.sin(a) * 0.22], [-Math.sin(a) * 0.12, 0, Math.cos(a) * 0.12], pal.secondary, 0.34, 0.5);
    }
    const lanceB = new VectorMeshBuilder();
    addOrigamiBlade(lanceB, [0, 0.12, -0.25], [0, 0.12, -2.35], [0.36, 0, 0], [0, 0.18, 0], pal.glow, 0.32, 1.0);
    addMirroredOrigamiBlade(lanceB, [0.34, 0.12, -0.35], [0.22, 0.12, -2.18], [0.12, 0.16, 0], [0, 0.06, 0], pal.accent, 0.38, 0.4);
    return [
      {
        name: 'SpireWeaverOrbitLancets',
        geometry: orbitB.toBufferGeometry(),
        position: [0, 1.52, 0.08],
        motion: { kind: 'orbit', rate: 1.45 },
      },
      {
        name: 'SpireWeaverPrismLance',
        geometry: lanceB.toBufferGeometry(),
        position: [0, 0, 0],
        motion: { kind: 'cannonRecoil' },
      },
    ];
  },

  'architects:cycle'(pal) {
    const b = new VectorMeshBuilder();
    b.addBox({ center: [0, 0, 0], size: [0.46, 0.46, 0.46], style: pal.glow });
    addHollowFrameBox(b, [0, 0, 0], [0.66, 0.66, 0.66], 0.07, pal.accent);
    return [
      {
        name: 'VectorStriderOpticCore',
        geometry: b.toBufferGeometry(),
        position: [0, 0.78, -0.15],
        motion: { kind: 'tumble', rateX: 1.1, rateY: 2.1, rateZ: 0.75 },
      },
    ];
  },

  'architects:hover_prism'(pal) {
    const gimbalB = new VectorMeshBuilder();
    addHollowFrameBox(gimbalB, [0, 0, 0], [1.14, 1.14, 1.14], 0.11, pal.secondary);
    const prismB = new VectorMeshBuilder();
    prismB.addPolyhedron({ center: [0, 0, 0], radius: 0.38, kind: 'octahedron', scale: [0.95, 1.18, 0.95], style: pal.glow });
    return [
      {
        name: 'LatticeLensInnerGimbal',
        geometry: gimbalB.toBufferGeometry(),
        position: [0, 1.25, 0],
        rotation: [0.32, 0, 0.24],
        motion: { kind: 'spin', axis: 'y', rate: 1.85 },
      },
      {
        name: 'LatticeLensFocusPrism',
        geometry: prismB.toBufferGeometry(),
        position: [0, 1.25, 0],
        motion: { kind: 'tumble', rateX: 0.85, rateY: -2.4, rateZ: 0.55 },
      },
    ];
  },

  'architects:delta_wing'(pal) {
    const b = new VectorMeshBuilder();
    addHollowFrameBox(b, [0, 0, 0], [0.76, 0.36, 0.76], 0.08, pal.glow);
    b.addBox({ center: [0, 0, 0], size: [0.34, 0.22, 0.34], style: pal.accent });
    return [
      {
        name: 'OrthogonHawkScannerCore',
        geometry: b.toBufferGeometry(),
        position: [0, 1.16, 0.52],
        motion: { kind: 'spin', axis: 'y', rate: 2.4 },
      },
    ];
  },

  'architects:siege_monolith'(pal) {
    // Rotating suspended internal violet core + slewing linear rail-cannon assembly
    const coreB = new VectorMeshBuilder();
    coreB.addBox({ center: [0, 0, 0], size: [0.74, 0.74, 0.74], style: pal.glow });
    addHollowFrameBox(coreB, [0, 0, 0], [1.08, 1.08, 1.08], 0.1, pal.accent);

    const turretB = new VectorMeshBuilder();
    addHollowFrameBox(turretB, [0, 0.14, 0], [1.28, 0.58, 1.48], 0.14, pal.secondary);

    const railB = new VectorMeshBuilder();
    addMirroredBox(railB, [0.28, 0.12, -1.82], [0.16, 0.22, 3.28], [0, 0, 0], pal.primary);
    addMirroredBox(railB, [0.16, 0.12, -1.88], [0.06, 0.12, 3.12], [0, 0, 0], pal.glow);
    for (const cz of [-0.72, -1.45, -2.18, -2.92]) {
      railB.addBox({ center: [0, 0.12, cz], size: [0.42, 0.1, 0.1], style: pal.accent });
    }
    return [
      {
        name: 'MonolithCubeSuspendedCore',
        geometry: coreB.toBufferGeometry(),
        position: [0, 0.92, 0.05],
        motion: { kind: 'tumble', rateX: 0.7, rateY: 1.65, rateZ: 0.45 },
      },
      {
        name: 'MonolithCubeRailTurret',
        geometry: turretB.toBufferGeometry(),
        position: [0, 0, 0],
        motion: { kind: 'turret' },
      },
      {
        name: 'MonolithCubeLinearRail',
        geometry: railB.toBufferGeometry(),
        position: [0, 0, 0],
        motion: { kind: 'cannonRecoil' },
      },
    ];
  },

  'reclaimers:cycle'(pal) {
    const b = new VectorMeshBuilder();
    b.addHollowWheelRing({
      center: [0, 0, 0],
      outerRadius: 0.34,
      innerRadius: 0.18,
      width: 0.52,
      segments: 12,
      axis: 'x',
      tireStyle: pal.secondary,
      glowStyle: pal.glow,
    });
    return [
      {
        name: 'ForgeRamFurnaceDrum',
        geometry: b.toBufferGeometry(),
        position: [0, 0.62, 1.56],
        motion: { kind: 'spin', axis: 'x', rate: -3.2, speedScale: -0.18 },
      },
    ];
  },

  'reclaimers:hover_prism'(pal) {
    const b = new VectorMeshBuilder();
    b.addTaperedPrism({
      baseCenter: [0, -0.14, 0],
      height: 0.28,
      bottomRadius: 0.48,
      topRadius: 0.42,
      sides: 6,
      style: pal.glow,
      capStyle: pal.accent,
    });
    b.addBox({ center: [0, 0.04, 0], size: [1.12, 0.1, 0.18], style: pal.secondary });
    b.addBox({ center: [0, 0.04, 0], size: [0.18, 0.1, 1.12], style: pal.secondary });
    return [
      {
        name: 'CrucibleSkiffFurnaceRotor',
        geometry: b.toBufferGeometry(),
        position: [0, 1.58, 0.05],
        motion: { kind: 'spin', axis: 'y', rate: 3.4 },
      },
    ];
  },

  'reclaimers:delta_wing'(pal) {
    const buildTurbine = () => {
      const b = new VectorMeshBuilder();
      b.addRingTruss({
        center: [0, 0, 0],
        radius: 0.38,
        tubeWidth: 0.1,
        tubeDepth: 0.12,
        segments: 10,
        rotation: [Math.PI * 0.5, 0, 0],
        style: pal.glow,
        accentStyle: pal.accent,
      });
      b.addBox({ center: [0, 0, 0], size: [0.68, 0.08, 0.1], style: pal.secondary });
      b.addBox({ center: [0, 0, 0], size: [0.1, 0.08, 0.68], style: pal.secondary });
      return b.toBufferGeometry();
    };
    return [
      {
        name: 'SlagGunshipPortTurbine',
        geometry: buildTurbine(),
        position: [-1.78, 1.28, 0.28],
        motion: { kind: 'spin', axis: 'y', rate: 6.8 },
      },
      {
        name: 'SlagGunshipStarboardTurbine',
        geometry: buildTurbine(),
        position: [1.78, 1.28, 0.28],
        motion: { kind: 'spin', axis: 'y', rate: -6.8 },
      },
    ];
  },

  'reclaimers:siege_monolith'(pal) {
    const turretB = new VectorMeshBuilder();
    addSlopedArmorHull(turretB, [0, 0, 0], 0.72, [1.28, 1.48], [0.88, 1.06], pal.secondary, pal.primary);
    turretB.addBox({ center: [0, 0.38, 1.18], size: [1.46, 0.44, 0.76], style: pal.primary });
    turretB.addBox({ center: [0, 0.4, 1.56], size: [1.04, 0.2, 0.1], style: pal.glow });

    const mortarB = new VectorMeshBuilder();
    // Oversized recoil-braced hexagonal seismic mortar barrel
    mortarB.addBox({ center: [0, 0.36, -1.85], size: [0.58, 0.54, 3.35], style: pal.secondary });
    mortarB.addBox({ center: [0, 0.36, -3.52], size: [0.68, 0.62, 0.24], style: pal.primary });
    mortarB.addBox({ center: [0, 0.36, -3.65], size: [0.44, 0.42, 0.1], style: pal.glow });
    // Heavy hydraulic recoil brace cheeks & cooling collars
    addMirroredBox(mortarB, [0.42, 0.34, -1.25], [0.18, 0.36, 1.72], [0, 0, 0], pal.primary);
    for (const cz of [-1.25, -2.05, -2.85]) {
      mortarB.addBox({ center: [0, 0.36, cz], size: [0.68, 0.62, 0.18], style: pal.accent });
    }
    return [
      {
        name: 'DreadnoughtMortarTurret',
        geometry: turretB.toBufferGeometry(),
        position: [0, 0, 0],
        motion: { kind: 'turret' },
      },
      {
        name: 'DreadnoughtSeismicMortar',
        geometry: mortarB.toBufferGeometry(),
        position: [0, 0, 0],
        motion: { kind: 'cannonRecoil' },
      },
    ];
  },

  'archivists:cycle'(pal) {
    return [
      {
        name: 'AstrolabeChariotRing',
        geometry: buildRingPartGeometry(1.22, 0.14, 0.12, 16, pal.glow, pal.primary, true),
        position: [0, 0.88, 0.1],
        rotation: [0.44, 0, 0.22],
        motion: { kind: 'spin', axis: 'y', rate: 1.75 },
      },
    ];
  },

  'archivists:hover_prism'(pal) {
    return [
      {
        name: 'SanctuaryOuterHalo',
        geometry: buildRingPartGeometry(1.66, 0.14, 0.12, 18, pal.glow, pal.primary, true),
        position: [0, 1.16, 0],
        rotation: [0.34, 0, 0.2],
        motion: { kind: 'spin', axis: 'y', rate: 1.55 },
      },
      {
        name: 'SanctuaryInnerHalo',
        geometry: buildRingPartGeometry(1.38, 0.11, 0.1, 16, pal.secondary, pal.glow, true),
        position: [0, 1.16, 0],
        rotation: [-0.38, 0, -0.26],
        motion: { kind: 'spin', axis: 'y', rate: -2.2 },
      },
    ];
  },

  'archivists:delta_wing'(pal) {
    return [
      {
        name: 'SolarisSeraphHaloRing',
        geometry: buildRingPartGeometry(0.96, 0.12, 0.1, 16, pal.glow, pal.primary, false),
        position: [0, 1.06, 0.96],
        rotation: [0.22, 0, 0],
        motion: { kind: 'spin', axis: 'z', rate: 2.15 },
      },
    ];
  },

  'archivists:siege_monolith'(pal) {
    const crownB = new VectorMeshBuilder();
    crownB.addTaperedPrism({
      baseCenter: [0, 0.0, 0],
      height: 0.36,
      bottomRadius: 0.86,
      topRadius: 0.72,
      sides: 8,
      style: pal.secondary,
      capStyle: pal.glow,
    });
    const emitterB = new VectorMeshBuilder();
    emitterB.addBox({ center: [0, 0.18, -1.25], size: [0.42, 0.28, 2.25], style: pal.primary });
    emitterB.addPolyhedron({
      center: [0, 0.18, -2.42],
      radius: 0.28,
      kind: 'diamond',
      scale: [0.82, 0.65, 1.45],
      rotation: [Math.PI * 0.5, 0, 0],
      style: pal.glow,
    });
    addMirroredBox(emitterB, [0.32, 0.18, -1.38], [0.09, 0.12, 1.95], [0, 0, 0], pal.glow);

    return [
      {
        name: 'VaultSovereignOuterAstrolabe',
        geometry: buildRingPartGeometry(2.16, 0.18, 0.15, 20, pal.glow, pal.primary, true),
        position: [0, 1.56, 0.05],
        rotation: [0.48, 0, 0.26],
        motion: { kind: 'spin', axis: 'y', rate: 1.25 },
      },
      {
        name: 'VaultSovereignInnerAstrolabe',
        geometry: buildRingPartGeometry(1.78, 0.14, 0.13, 18, pal.secondary, pal.glow, true),
        position: [0, 1.56, 0.05],
        rotation: [-0.52, 0, -0.32],
        motion: { kind: 'spin', axis: 'y', rate: -1.8 },
      },
      {
        name: 'VaultSovereignCrownTurret',
        geometry: crownB.toBufferGeometry(),
        position: [0, 0, 0],
        motion: { kind: 'turret' },
      },
      {
        name: 'VaultSovereignHarmonicEmitter',
        geometry: emitterB.toBufferGeometry(),
        position: [0, 0, 0],
        motion: { kind: 'cannonRecoil' },
      },
    ];
  },
};

// ============================================================================
// PER-VEHICLE VISUAL LAYOUTS (MUZZLES, FP ANCHORS, TRAILS, HOVER/TURRET PIVOTS)
// ============================================================================

const VISUAL_LAYOUTS: Readonly<Record<VehicleKey, VehicleVisualLayout>> = {
  'weavers:cycle': {
    muzzleLocal: [0, 0.44, -2.48],
    fpPosLocal: [0, 1.24, -0.52],
    fpLookLocal: [0, 0.85, -24.0],
    trails: [
      { offset: [-0.46, 0.34, 2.22], heightScale: 0.62, segments: 64, minSpacing: 0.4 },
      { offset: [0.46, 0.34, 2.22], heightScale: 0.62, segments: 64, minSpacing: 0.4 },
    ],
    hoverBaseY: 0,
    hoverBobAmp: 0,
    hoverBobFreq: 0,
    bankScale: 1.0,
    pitchScale: 1.0,
    useSurfaceNormal: true,
  },
  'weavers:hover_prism': {
    muzzleLocal: [0, 1.04, -1.74],
    fpPosLocal: [0, 1.66, -0.45],
    fpLookLocal: [0, 1.15, -24.0],
    trails: [{ offset: [0, 0.96, 1.46], heightScale: 0.58, segments: 52, minSpacing: 0.44 }],
    hoverBaseY: 0,
    hoverBobAmp: 0.085,
    hoverBobFreq: 3.8,
    bankScale: 0.85,
    pitchScale: 0.55,
    useSurfaceNormal: false,
  },
  'weavers:delta_wing': {
    muzzleLocal: [0, 0.76, -2.32],
    secondaryMuzzles: [
      [0, 0.76, -2.32],
      [-2.15, 0.76, -0.05],
      [2.15, 0.76, -0.05],
    ],
    fpPosLocal: [0, 1.26, -0.35],
    fpLookLocal: [0, 0.94, -26.0],
    trails: [
      { offset: [-2.6, 1.02, 1.98], heightScale: 0.46, segments: 68, minSpacing: 0.52 },
      { offset: [2.6, 1.02, 1.98], heightScale: 0.46, segments: 68, minSpacing: 0.52 },
    ],
    hoverBaseY: 0,
    hoverBobAmp: 0,
    hoverBobFreq: 0,
    bankScale: 1.0,
    pitchScale: 1.0,
    useSurfaceNormal: false,
  },
  'weavers:siege_monolith': {
    muzzleLocal: [0, 0.12, -2.42],
    fpPosLocal: [0, 0.92, -0.32],
    fpLookLocal: [0, 0.3, -26.0],
    trails: [
      { offset: [-1.05, 0.52, 2.15], heightScale: 0.78, segments: 46, minSpacing: 0.48 },
      { offset: [1.05, 0.52, 2.15], heightScale: 0.78, segments: 46, minSpacing: 0.48 },
    ],
    hoverBaseY: 0.58,
    hoverBobAmp: 0.09,
    hoverBobFreq: 3.1,
    bankScale: 0.72,
    pitchScale: 0.45,
    useSurfaceNormal: true,
    turretPivot: [0, 1.62, 0.0],
  },

  'architects:cycle': {
    muzzleLocal: [0, 0.78, -2.28],
    fpPosLocal: [0, 1.48, -0.42],
    fpLookLocal: [0, 0.96, -24.0],
    trails: [{ offset: [0, 0.36, 2.08], heightScale: 0.74, segments: 60, minSpacing: 0.42 }],
    hoverBaseY: 0,
    hoverBobAmp: 0,
    hoverBobFreq: 0,
    bankScale: 1.0,
    pitchScale: 1.0,
    useSurfaceNormal: true,
  },
  'architects:hover_prism': {
    muzzleLocal: [0, 1.25, -1.72],
    fpPosLocal: [0, 1.84, -0.42],
    fpLookLocal: [0, 1.25, -24.0],
    trails: [{ offset: [0, 1.18, 1.6], heightScale: 0.62, segments: 48, minSpacing: 0.45 }],
    hoverBaseY: 0,
    hoverBobAmp: 0.08,
    hoverBobFreq: 3.4,
    bankScale: 0.85,
    pitchScale: 0.55,
    useSurfaceNormal: false,
  },
  'architects:delta_wing': {
    muzzleLocal: [0, 0.78, -2.14],
    secondaryMuzzles: [
      [0, 0.78, -2.14],
      [-2.38, 0.76, -1.68],
      [2.38, 0.76, -1.68],
    ],
    fpPosLocal: [0, 1.28, -0.35],
    fpLookLocal: [0, 0.94, -26.0],
    trails: [
      { offset: [-1.15, 0.78, 1.78], heightScale: 0.5, segments: 64, minSpacing: 0.55 },
      { offset: [1.15, 0.78, 1.78], heightScale: 0.5, segments: 64, minSpacing: 0.55 },
    ],
    hoverBaseY: 0,
    hoverBobAmp: 0,
    hoverBobFreq: 0,
    bankScale: 1.0,
    pitchScale: 1.0,
    useSurfaceNormal: false,
  },
  'architects:siege_monolith': {
    muzzleLocal: [0, 0.12, -3.52],
    fpPosLocal: [0, 0.96, -0.3],
    fpLookLocal: [0, 0.25, -26.0],
    trails: [
      { offset: [-1.84, 0.34, 1.92], heightScale: 0.74, segments: 42, minSpacing: 0.52 },
      { offset: [1.84, 0.34, 1.92], heightScale: 0.74, segments: 42, minSpacing: 0.52 },
    ],
    hoverBaseY: 0.56,
    hoverBobAmp: 0.075,
    hoverBobFreq: 2.6,
    bankScale: 0.6,
    pitchScale: 0.42,
    useSurfaceNormal: true,
    turretPivot: [0, 1.56, 0.05],
  },

  'reclaimers:cycle': {
    muzzleLocal: [0, 0.72, -2.56],
    secondaryMuzzles: [
      [-0.26, 0.72, -2.56],
      [0.26, 0.72, -2.56],
    ],
    fpPosLocal: [0, 1.52, -0.38],
    fpLookLocal: [0, 0.98, -22.0],
    trails: [
      { offset: [-0.74, 0.36, 2.14], heightScale: 0.68, segments: 52, minSpacing: 0.44 },
      { offset: [0.74, 0.36, 2.14], heightScale: 0.68, segments: 52, minSpacing: 0.44 },
    ],
    hoverBaseY: 0,
    hoverBobAmp: 0,
    hoverBobFreq: 0,
    bankScale: 0.9,
    pitchScale: 0.9,
    useSurfaceNormal: true,
  },
  'reclaimers:hover_prism': {
    muzzleLocal: [0, 0.98, -1.96],
    fpPosLocal: [0, 1.72, -0.35],
    fpLookLocal: [0, 1.15, -24.0],
    trails: [
      { offset: [-1.42, 0.72, 1.58], heightScale: 0.64, segments: 44, minSpacing: 0.46 },
      { offset: [1.42, 0.72, 1.58], heightScale: 0.64, segments: 44, minSpacing: 0.46 },
    ],
    hoverBaseY: 0,
    hoverBobAmp: 0.075,
    hoverBobFreq: 3.1,
    bankScale: 0.78,
    pitchScale: 0.5,
    useSurfaceNormal: false,
  },
  'reclaimers:delta_wing': {
    muzzleLocal: [0, 0.74, -2.28],
    secondaryMuzzles: [
      [0, 0.74, -2.28],
      [-1.78, 0.46, -1.24],
      [1.78, 0.46, -1.24],
    ],
    fpPosLocal: [0, 1.46, -0.4],
    fpLookLocal: [0, 0.94, -26.0],
    trails: [
      { offset: [-1.78, 0.88, 1.62], heightScale: 0.62, segments: 56, minSpacing: 0.52 },
      { offset: [1.78, 0.88, 1.62], heightScale: 0.62, segments: 56, minSpacing: 0.52 },
    ],
    hoverBaseY: 0,
    hoverBobAmp: 0,
    hoverBobFreq: 0,
    bankScale: 0.92,
    pitchScale: 0.95,
    useSurfaceNormal: false,
  },
  'reclaimers:siege_monolith': {
    muzzleLocal: [0, 0.36, -3.74],
    fpPosLocal: [0, 1.05, -0.3],
    fpLookLocal: [0, 0.36, -26.0],
    trails: [
      { offset: [-1.88, 0.34, 2.54], heightScale: 0.82, segments: 40, minSpacing: 0.52 },
      { offset: [1.88, 0.34, 2.54], heightScale: 0.82, segments: 40, minSpacing: 0.52 },
    ],
    hoverBaseY: 0.58,
    hoverBobAmp: 0.065,
    hoverBobFreq: 2.4,
    bankScale: 0.58,
    pitchScale: 0.4,
    useSurfaceNormal: true,
    turretPivot: [0, 1.24, -0.06],
  },

  'archivists:cycle': {
    muzzleLocal: [0, 0.68, -2.34],
    fpPosLocal: [0, 1.52, -0.45],
    fpLookLocal: [0, 0.96, -24.0],
    trails: [{ offset: [0, 0.34, 2.08], heightScale: 0.68, segments: 60, minSpacing: 0.42 }],
    hoverBaseY: 0,
    hoverBobAmp: 0,
    hoverBobFreq: 0,
    bankScale: 1.0,
    pitchScale: 1.0,
    useSurfaceNormal: true,
  },
  'archivists:hover_prism': {
    muzzleLocal: [0, 1.12, -1.68],
    fpPosLocal: [0, 1.88, -0.45],
    fpLookLocal: [0, 1.2, -24.0],
    trails: [{ offset: [0, 1.06, 1.62], heightScale: 0.6, segments: 50, minSpacing: 0.44 }],
    hoverBaseY: 0,
    hoverBobAmp: 0.085,
    hoverBobFreq: 3.4,
    bankScale: 0.85,
    pitchScale: 0.55,
    useSurfaceNormal: false,
  },
  'archivists:delta_wing': {
    muzzleLocal: [0, 0.78, -2.14],
    secondaryMuzzles: [
      [0, 0.78, -2.14],
      [-2.24, 0.78, 0.24],
      [2.24, 0.78, 0.24],
    ],
    fpPosLocal: [0, 1.32, -0.35],
    fpLookLocal: [0, 0.94, -26.0],
    trails: [
      { offset: [-2.56, 0.84, 1.28], heightScale: 0.5, segments: 64, minSpacing: 0.52 },
      { offset: [2.56, 0.84, 1.28], heightScale: 0.5, segments: 64, minSpacing: 0.52 },
    ],
    hoverBaseY: 0,
    hoverBobAmp: 0,
    hoverBobFreq: 0,
    bankScale: 1.0,
    pitchScale: 1.0,
    useSurfaceNormal: false,
  },
  'archivists:siege_monolith': {
    muzzleLocal: [0, 0.18, -2.68],
    fpPosLocal: [0, 1.06, -0.32],
    fpLookLocal: [0, 0.34, -26.0],
    trails: [
      { offset: [-1.35, 0.44, 1.92], heightScale: 0.78, segments: 44, minSpacing: 0.5 },
      { offset: [1.35, 0.44, 1.92], heightScale: 0.78, segments: 44, minSpacing: 0.5 },
    ],
    hoverBaseY: 0.6,
    hoverBobAmp: 0.085,
    hoverBobFreq: 2.7,
    bankScale: 0.65,
    pitchScale: 0.42,
    useSurfaceNormal: true,
    turretPivot: [0, 1.72, 0.05],
  },
};

// ============================================================================
// PUBLIC GEOMETRY BUILDERS & SHARED CACHE
// ============================================================================

const VEHICLE_BUNDLE_CACHE = new Map<VehicleKey, CachedVehicleBundle>();

/**
 * Builds a fresh deterministic faceted `THREE.BufferGeometry` for one of the 16
 * StarCraft-distinct faction player vehicles (strictly `-Z` forward, `y >= 0`).
 * Callers own and may dispose the returned geometry.
 */
export function buildFactionVehicleGeometry(
  factionId: FactionId,
  slotFormId: PlayerFormId,
): THREE.BufferGeometry {
  const key = vehicleKey(factionId, slotFormId);
  const pal = getFactionArchitecturePalette(factionId);
  const builder = new VectorMeshBuilder();
  HULL_BUILDERS[key](builder, pal);
  return builder.toBufferGeometry();
}

/**
 * Builds fresh deterministic animated sub-part geometries for a faction player vehicle
 * (spinning astrolabe rings, orbiting Weaver lancets, tumbling Architect cores, slewing turrets).
 */
export function buildFactionVehicleParts(
  factionId: FactionId,
  slotFormId: PlayerFormId,
): readonly FactionVehiclePartSpec[] {
  const key = vehicleKey(factionId, slotFormId);
  const pal = getFactionArchitecturePalette(factionId);
  return PARTS_BUILDERS[key](pal);
}

export interface FactionVehicleHangarLayout {
  readonly hoverBaseY: number;
  readonly hoverBobAmp: number;
  readonly hoverBobFreq: number;
  readonly turretPivot?: Vec3;
}

/**
 * Exposes canonical hover bob and turret pivot parameters for a faction vehicle
 * so the 3D Vehicle Hangar animates sub-parts identically to live gameplay.
 */
export function getFactionVehicleHangarLayout(
  factionId: FactionId,
  slotFormId: PlayerFormId,
): FactionVehicleHangarLayout {
  const layout = VISUAL_LAYOUTS[vehicleKey(factionId, slotFormId)];
  return {
    hoverBaseY: layout.hoverBaseY,
    hoverBobAmp: layout.hoverBobAmp,
    hoverBobFreq: layout.hoverBobFreq,
    turretPivot: layout.turretPivot,
  };
}

function getCachedVehicleBundle(
  factionId: FactionId,
  slotFormId: PlayerFormId,
): CachedVehicleBundle {
  const key = vehicleKey(factionId, slotFormId);
  let bundle = VEHICLE_BUNDLE_CACHE.get(key);
  if (!bundle) {
    bundle = {
      hull: buildFactionVehicleGeometry(factionId, slotFormId),
      parts: buildFactionVehicleParts(factionId, slotFormId),
    };
    VEHICLE_BUNDLE_CACHE.set(key, bundle);
  }
  return bundle;
}

/**
 * Returns the shared cached hull `THREE.BufferGeometry` for a faction vehicle so the
 * Player and RemotePlayerManager (13+ slots) instantiate visuals cheaply without rebuilding.
 * Do NOT dispose the returned geometry directly.
 */
export function getCachedFactionVehicleGeometry(
  factionId: FactionId,
  slotFormId: PlayerFormId,
): THREE.BufferGeometry {
  return getCachedVehicleBundle(factionId, slotFormId).hull;
}

/**
 * Pre-populates all 16 cached faction vehicle hull & animated-part geometries before gameplay starts
 * so live faction switching and remote/AI pilot spawns perform zero runtime geometry builds.
 */
export function prewarmFactionVehicleCache(): void {
  for (const fid of ALL_FACTION_IDS) {
    for (const formId of ALL_PLAYER_FORM_IDS) {
      getCachedVehicleBundle(fid, formId);
    }
  }
}

export interface FactionVehicleVisualOptions extends FormVisualOptions {
  /**
   * When true, pre-allocates 2 ribbon trails so live `setFaction()` calls can swap between
   * 1-trail and 2-trail faction silhouettes with zero runtime material/shader allocations.
   */
  readonly preallocateMaxTrails?: boolean;
}

// ============================================================================
// FACTION VEHICLE VISUAL INSTANCE (ZERO NEW SHADERS)
// ============================================================================

interface MountedAnimatedPart {
  readonly pivot: THREE.Group;
  readonly mesh: THREE.Mesh;
  readonly motion: AnimatedPartMotion;
  readonly baseRotX: number;
}

/**
 * Live 3D visual for any of the 16 StarCraft-distinct faction vehicles.
 * Shares cached `VectorMeshBuilder` geometries rendered strictly with the canonical
 * `tronVectorSurface` material and faction-tinted `tronRibbonEffect` ribbon wakes.
 */
export class FactionVehicleVisual extends BasePlayerFormVisual {
  factionId: FactionId;
  readonly slotFormId: PlayerFormId;
  spec: FactionVehicleSpec;
  silhouetteKey: VehicleSilhouetteKey;
  readonly hullMesh: THREE.Mesh;
  animatedPartMeshes: readonly THREE.Mesh[] = [];
  turretGroup: THREE.Group | null = null;
  cannonRecoilGroup: THREE.Group | null = null;

  private layout: VehicleVisualLayout;
  private readonly mountedParts: MountedAnimatedPart[] = [];
  private readonly trailLocals: THREE.Vector3[] = [];
  private readonly secondaryMuzzleLocals: THREE.Vector3[] = [];
  private readonly worldUp = new THREE.Vector3(0, 1, 0);
  private activeTrailCount = 0;

  private animClock = 0;
  private _turretYaw = 0;
  private recoilOffset = 0;
  private recoilPitch = 0;

  constructor(
    factionId: FactionId,
    slotFormId: PlayerFormId,
    options: FactionVehicleVisualOptions = {},
  ) {
    const spec = getFactionVehicle(factionId, slotFormId);
    const key = vehicleKey(factionId, slotFormId);
    const layout = VISUAL_LAYOUTS[key];

    super(
      {
        id: slotFormId,
        groupName: `FactionVehicle_${spec.vehicleId}`,
        pivotName: `FactionVehiclePivot_${spec.vehicleId}`,
        muzzleLocal: new THREE.Vector3(...layout.muzzleLocal),
        fpPosLocal: new THREE.Vector3(...layout.fpPosLocal),
        fpLookLocal: new THREE.Vector3(...layout.fpLookLocal),
      },
      options,
    );

    this.factionId = factionId;
    this.slotFormId = slotFormId;
    this.spec = spec;
    this.silhouetteKey = spec.silhouetteKey;
    this.layout = layout;

    const bundle = getCachedVehicleBundle(factionId, slotFormId);

    // Note: cached hull & sub-part geometries are intentionally NOT pushed into
    // `this.managedGeometries` so disposing one visual instance never destroys shared meshes.
    this.hullMesh = new THREE.Mesh(bundle.hull, this.surfaceMaterial);
    this.hullMesh.name = `${spec.vehicleId}_hull`;
    this.chassisPivot.position.set(0, layout.hoverBaseY, 0);
    this.chassisPivot.add(this.hullMesh);

    this.mountPartsFromBundle(bundle, layout, spec);

    const primaryHex = parseHexColor(spec.accentHex);
    const coreHex = parseHexColor(spec.secondaryHex);
    const trailPoolCount = options.preallocateMaxTrails
      ? Math.max(2, layout.trails.length)
      : layout.trails.length;
    this.activeTrailCount = layout.trails.length;
    for (let i = 0; i < trailPoolCount; i++) {
      const tSpec = layout.trails[Math.min(i, layout.trails.length - 1)]!;
      const trail = new LightRibbonTrail({
        segments: tSpec.segments,
        minSpacing: tSpec.minSpacing,
        color: primaryHex,
        coreColor: coreHex,
        heightScale: tSpec.heightScale,
        onMaterialCreated: options.onMaterialCreated,
      });
      trail.mesh.name = `${spec.vehicleId}_wake_${i}`;
      if (i >= this.activeTrailCount) {
        trail.mesh.visible = false;
      }
      this.trails.push(trail);
      this.trailLocals.push(new THREE.Vector3(...tSpec.offset));
    }
  }

  private mountPartsFromBundle(
    bundle: CachedVehicleBundle,
    layout: VehicleVisualLayout,
    spec: FactionVehicleSpec,
  ): void {
    // Detach previous animated parts & turret pivots (never disposing shared cached geometries)
    for (const part of this.mountedParts) {
      part.pivot.removeFromParent();
    }
    this.mountedParts.length = 0;
    if (this.turretGroup) {
      this.turretGroup.removeFromParent();
      this.turretGroup = null;
      this.cannonRecoilGroup = null;
    }

    if (layout.turretPivot) {
      this.turretGroup = new THREE.Group();
      this.turretGroup.name = `${spec.vehicleId}_turretGroup`;
      this.turretGroup.position.set(...layout.turretPivot);
      this.cannonRecoilGroup = new THREE.Group();
      this.cannonRecoilGroup.name = `${spec.vehicleId}_cannonRecoilGroup`;
      this.turretGroup.add(this.cannonRecoilGroup);
      this.chassisPivot.add(this.turretGroup);
      this.muzzleParent = this.cannonRecoilGroup;
      this.fpParent = this.turretGroup;
    } else {
      this.muzzleParent = this.chassisPivot;
      this.fpParent = this.chassisPivot;
    }

    const partMeshes: THREE.Mesh[] = [];
    for (const part of bundle.parts) {
      const mesh = new THREE.Mesh(part.geometry, this.surfaceMaterial);
      mesh.name = part.name;
      partMeshes.push(mesh);

      if (part.motion.kind === 'turret' && this.turretGroup) {
        mesh.position.set(...part.position);
        this.turretGroup.add(mesh);
      } else if (part.motion.kind === 'cannonRecoil' && this.cannonRecoilGroup) {
        mesh.position.set(...part.position);
        this.cannonRecoilGroup.add(mesh);
      } else {
        const pivot = new THREE.Group();
        pivot.name = `${part.name}_pivot`;
        pivot.position.set(...part.position);
        if (part.rotation) {
          pivot.rotation.set(...part.rotation);
        }
        pivot.add(mesh);
        this.chassisPivot.add(pivot);
        this.mountedParts.push({
          pivot,
          mesh,
          motion: part.motion,
          baseRotX: part.rotation?.[0] ?? 0,
        });
      }
    }
    this.animatedPartMeshes = partMeshes;

    this.secondaryMuzzleLocals.length = 0;
    if (layout.secondaryMuzzles) {
      for (const m of layout.secondaryMuzzles) {
        this.secondaryMuzzleLocals.push(new THREE.Vector3(...m));
      }
    }
  }

  /**
   * Swaps this visual instance to another faction's cached silhouette for the same slot
   * without allocating any new `ShaderMaterial`s or triggering any shader compiles.
   */
  setFaction(factionId: FactionId): void {
    if (factionId === this.factionId) return;
    const spec = getFactionVehicle(factionId, this.slotFormId);
    const key = vehicleKey(factionId, this.slotFormId);
    const layout = VISUAL_LAYOUTS[key];
    const bundle = getCachedVehicleBundle(factionId, this.slotFormId);

    this.factionId = factionId;
    this.spec = spec;
    this.silhouetteKey = spec.silhouetteKey;
    this.layout = layout;
    this.group.name = `FactionVehicle_${spec.vehicleId}`;
    this.chassisPivot.name = `FactionVehiclePivot_${spec.vehicleId}`;
    this.chassisPivot.position.set(0, layout.hoverBaseY, 0);

    this.hullMesh.geometry = bundle.hull;
    this.hullMesh.name = `${spec.vehicleId}_hull`;
    this.muzzleLocal.set(...layout.muzzleLocal);
    this.fpPosLocal.set(...layout.fpPosLocal);
    this.fpLookLocal.set(...layout.fpLookLocal);
    this._turretYaw = 0;
    this.recoilOffset = 0;
    this.recoilPitch = 0;

    this.mountPartsFromBundle(bundle, layout, spec);

    const primaryHex = parseHexColor(spec.accentHex);
    const coreHex = parseHexColor(spec.secondaryHex);
    this.activeTrailCount = Math.min(this.trails.length, layout.trails.length);
    for (let i = 0; i < this.trails.length; i++) {
      const trail = this.trails[i] as LightRibbonTrail;
      trail.setColors(primaryHex, coreHex);
      trail.reset();
      if (i < this.activeTrailCount) {
        const tSpec = layout.trails[i]!;
        this.trailLocals[i]!.set(...tSpec.offset);
        trail.mesh.visible = this.group.visible;
      } else {
        trail.mesh.visible = false;
      }
    }
  }

  override setVisible(visible: boolean): void {
    this.group.visible = visible;
    for (let i = 0; i < this.trails.length; i++) {
      this.trails[i]!.mesh.visible = visible && i < this.activeTrailCount;
    }
    if (!visible) {
      this.resetTrail();
    }
  }

  get turretYaw(): number {
    return this._turretYaw;
  }

  get currentRecoilOffset(): number {
    return this.recoilOffset;
  }

  /** Kicks siege weapon emitter backward with elastic recovery. */
  triggerRecoil(): void {
    if (!this.cannonRecoilGroup) return;
    this.recoilOffset = 0.68;
    this.recoilPitch = 0.045;
  }

  /** Populates multi-muzzle launch anchors (3 on delta_wing, 2 on Forge Ram, 1 otherwise). */
  getSecondaryMuzzles(out: THREE.Vector3[]): void {
    this.group.updateMatrixWorld(true);
    if (this.secondaryMuzzleLocals.length === 0) {
      if (out.length < 1) out.push(new THREE.Vector3());
      out[0]!.copy(this.muzzleLocal).applyMatrix4(this.muzzleParent.matrixWorld);
      out.length = 1;
      return;
    }
    const count = this.secondaryMuzzleLocals.length;
    while (out.length < count) {
      out.push(new THREE.Vector3());
    }
    for (let i = 0; i < count; i++) {
      out[i]!.copy(this.secondaryMuzzleLocals[i]!).applyMatrix4(this.chassisPivot.matrixWorld);
    }
    out.length = count;
  }

  update(dt: number, state: CycleMotionState, elapsedSec?: number): void {
    const safeDt = clampScalar(dt, 0, 0.05);
    this.animClock += safeDt;
    const t = elapsedSec ?? this.animClock;

    orientFormGroup(
      this.group,
      state.position,
      state.yaw,
      this.layout.useSurfaceNormal ? state.surfaceNormal : undefined,
    );

    const hoverY =
      this.layout.hoverBaseY +
      (this.layout.hoverBobAmp > 0 ? Math.sin(t * this.layout.hoverBobFreq) * this.layout.hoverBobAmp : 0);
    this.chassisPivot.position.set(0, hoverY, 0);
    this.chassisPivot.rotation.set(
      state.pitchAngle * this.layout.pitchScale + this.recoilPitch,
      0,
      state.bankAngle * this.layout.bankScale,
    );

    const boostMul = state.boosting ? 1.55 : 1.0;
    for (const part of this.mountedParts) {
      const m = part.motion;
      if (m.kind === 'spin') {
        const extra = m.speedScale ? state.forwardSpeed * m.speedScale : 0;
        const delta = (m.rate * boostMul + extra) * safeDt;
        if (m.axis === 'x') part.mesh.rotation.x += delta;
        else if (m.axis === 'y') part.mesh.rotation.y += delta;
        else part.mesh.rotation.z += delta;
      } else if (m.kind === 'tumble') {
        part.mesh.rotation.x += m.rateX * boostMul * safeDt;
        part.mesh.rotation.y += m.rateY * boostMul * safeDt;
        part.mesh.rotation.z += m.rateZ * boostMul * safeDt;
      } else if (m.kind === 'orbit') {
        part.mesh.rotation.y += m.rate * boostMul * safeDt;
        part.mesh.position.y = Math.sin(t * 2.8) * 0.1;
      } else if (m.kind === 'flutter') {
        const speedBoost = state.boosting ? 1.6 : 1.0;
        part.pivot.rotation.x = part.baseRotX + Math.sin(t * m.freq * speedBoost) * m.amp;
      }
    }

    if (this.turretGroup) {
      const targetRelYaw =
        state.aimYaw !== undefined && Number.isFinite(state.aimYaw)
          ? wrapSignedAngle(state.aimYaw - state.yaw)
          : 0;
      const yawDelta = wrapSignedAngle(targetRelYaw - this._turretYaw);
      this._turretYaw = wrapSignedAngle(this._turretYaw + yawDelta * expDampFactor(10.5, safeDt));
      this.turretGroup.rotation.y = this._turretYaw;
    }

    if (this.cannonRecoilGroup) {
      if (this.recoilOffset > 1e-4) {
        this.recoilOffset *= Math.exp(-6.2 * safeDt);
        if (this.recoilOffset < 1e-4) this.recoilOffset = 0;
      }
      if (this.recoilPitch > 1e-4) {
        this.recoilPitch *= Math.exp(-7.5 * safeDt);
        if (this.recoilPitch < 1e-4) this.recoilPitch = 0;
      }
      this.cannonRecoilGroup.position.z = this.recoilOffset;
    }

    this.group.updateMatrixWorld(true);
    const explicitUp = this.layout.useSurfaceNormal ? state.surfaceNormal : this.worldUp;
    for (let i = 0; i < this.activeTrailCount; i++) {
      this.updateSingleTrail(this.trails[i]!, this.trailLocals[i]!, safeDt, state, t, explicitUp);
    }
  }
}

/**
 * Instantiates a live StarCraft-distinct `PlayerFormVisual` for the given faction & slot.
 */
export function createFactionVehicleVisual(
  factionId: FactionId,
  slotFormId: PlayerFormId,
  opts: FactionVehicleVisualOptions = {},
): FactionVehicleVisual {
  return new FactionVehicleVisual(factionId, slotFormId, opts);
}

// ============================================================================
// FACTION FORM DEFINITION FACTORY
// ============================================================================

const SLOT_METADATA: Readonly<
  Record<
    PlayerFormId,
    {
      readonly shortLabel: FormShortLabel;
      readonly unlockSource: FormUnlockSource;
      readonly controlHint: string;
      readonly cameraTrailDist: number;
      readonly cameraTrailHeight: number;
      readonly cameraLookAhead: number;
      readonly cameraBaseFov: number;
      readonly cameraBoostFov: number;
    }
  >
> = Object.freeze({
  cycle: {
    shortLabel: 'CYCLE',
    unlockSource: 'starter',
    controlHint: 'WASD Drive · SHIFT Boost · SPACE Jump · LMB Fire',
    cameraTrailDist: 7.2,
    cameraTrailHeight: 2.8,
    cameraLookAhead: 9.5,
    cameraBaseFov: 62,
    cameraBoostFov: 78,
  },
  hover_prism: {
    shortLabel: 'PRISM',
    unlockSource: 'rareRelic',
    controlHint: 'WASD+RMB Cam Flight · SPACE/C · LMB Beam',
    cameraTrailDist: 7.8,
    cameraTrailHeight: 3.1,
    cameraLookAhead: 10.5,
    cameraBaseFov: 64,
    cameraBoostFov: 76,
  },
  delta_wing: {
    shortLabel: 'DELTA',
    unlockSource: 'heist',
    controlHint: 'W/S Speed · RMB/SPACE/C Pitch · LMB Salvo',
    cameraTrailDist: 9.2,
    cameraTrailHeight: 3.0,
    cameraLookAhead: 14.0,
    cameraBaseFov: 68,
    cameraBoostFov: 86,
  },
  siege_monolith: {
    shortLabel: 'SIEGE',
    unlockSource: 'factionGift',
    controlHint: 'WASD Hover · LMB Mortar · Heavy Siege',
    cameraTrailDist: 10.8,
    cameraTrailHeight: 3.9,
    cameraLookAhead: 12.0,
    cameraBaseFov: 60,
    cameraBoostFov: 70,
  },
});

/**
 * Hydrates a frozen `PlayerFormDefinition` cleanly from `getFactionVehicle(factionId, slotFormId)`
 * paired with its unique `createFactionVehicleVisual` silhouette.
 */
export function createFactionFormDefinition(
  factionId: FactionId,
  slotFormId: PlayerFormId,
): PlayerFormDefinition {
  const spec = getFactionVehicle(factionId, slotFormId);
  const meta = SLOT_METADATA[slotFormId];
  const cameraTrailHeight =
    slotFormId === 'siege_monolith' && spec.headClearance > 3.0
      ? 4.3
      : meta.cameraTrailHeight;

  return Object.freeze({
    id: spec.slotFormId,
    slot: spec.slot,
    shortLabel: meta.shortLabel,
    displayName: spec.displayName,
    description: spec.tagline,
    controlHint: meta.controlHint,
    weaponLabel: spec.weaponLabel,
    unlockSource: meta.unlockSource,
    morphEnergyCost: 22,
    morphLockoutSec: 1.4,
    cruiseSpeed: spec.cruiseSpeed,
    boostSpeed: spec.boostSpeed,
    jumpImpulse: spec.jumpImpulse,
    collisionRadius: spec.collisionRadius,
    headClearance: spec.headClearance,
    damageMultiplier: spec.damageMultiplier,
    cameraTrailDist: meta.cameraTrailDist,
    cameraTrailHeight,
    cameraLookAhead: meta.cameraLookAhead,
    cameraBaseFov: meta.cameraBaseFov,
    cameraBoostFov: meta.cameraBoostFov,
    createVisual: (options?: FormVisualOptions) =>
      createFactionVehicleVisual(factionId, slotFormId, options),
  });
}
