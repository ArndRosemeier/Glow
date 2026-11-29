import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import {
  createCircuitAbyssMaterial,
  createSkyDomeMaterial,
  createVectorSurfaceMaterial,
  defaultShaderRegistry,
  type ShaderRegistry,
} from './shaderRegistry.ts';
import { ShaderCompileQueue, type ShaderCompileStats } from './shaderCompileQueue.ts';

export interface BiomeAtmosphereParams {
  keyDir: THREE.Vector3 | readonly [number, number, number];
  keyColor: THREE.ColorRepresentation;
  keyIntensity: number;
  skyColor: THREE.ColorRepresentation;
  hemiIntensity: number;
  zenithColor: THREE.ColorRepresentation;
  midSkyColor: THREE.ColorRepresentation;
  horizonColor: THREE.ColorRepresentation;
  fogColor: THREE.ColorRepresentation;
  fogDensity: number;
  fogHeightFalloff: number;
  abyssColor: THREE.ColorRepresentation;
  abyssPrimaryColor: THREE.ColorRepresentation;
  abyssSecondaryColor: THREE.ColorRepresentation;
  abyssY: number;
  abyssGlowIntensity: number;
  auroraColor: THREE.ColorRepresentation;
  auroraIntensity: number;
  bloomStrength: number;
  bloomThreshold: number;
  bloomRadius: number;
}

export const DEFAULT_BIOME_ATMOSPHERE: BiomeAtmosphereParams = {
  keyDir: [0.45, 0.78, 0.42],
  keyColor: 0xd0f2ff,
  keyIntensity: 1.48,
  skyColor: 0x163458,
  hemiIntensity: 0.36,
  zenithColor: 0x02040c,
  midSkyColor: 0x081328,
  horizonColor: 0x143354,
  fogColor: 0x050914,
  fogDensity: 0.0029,
  fogHeightFalloff: 0.015,
  abyssColor: 0xff2e97,
  abyssPrimaryColor: 0x1ceeff,
  abyssSecondaryColor: 0xff2e97,
  abyssY: -26.0,
  abyssGlowIntensity: 0.88,
  auroraColor: 0x2cf6ff,
  auroraIntensity: 0.5,
  bloomStrength: 0.36,
  bloomThreshold: 1.15,
  bloomRadius: 0.32,
};

export interface RendererPipelineOptions {
  canvas: HTMLCanvasElement;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  width?: number;
  height?: number;
  maxPixelRatio?: number;
  registry?: ShaderRegistry;
  compileQueue?: ShaderCompileQueue;
}

/**
 * Generates a procedural Tron PMREM environment map once at boot:
 * deep obsidian dome with razor-sharp cyan, violet, and molten-gold horizon
 * reflection bands plus an overhead cool studio strip.
 */
export function generateTronPmremEnvMap(renderer: THREE.WebGLRenderer): THREE.WebGLRenderTarget {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x02040a);

  const disposables: Array<{ dispose: () => void }> = [];

  const addStrip = (
    radius: number,
    height: number,
    y: number,
    colorHex: number,
    intensity: number,
  ): void => {
    const geom = new THREE.CylinderGeometry(radius, radius, height, 48, 1, true);
    const col = new THREE.Color(colorHex).multiplyScalar(intensity);
    const mat = new THREE.MeshBasicMaterial({ color: col, side: THREE.BackSide });
    const mesh = new THREE.Mesh(geom, mat);
    mesh.position.y = y;
    envScene.add(mesh);
    disposables.push(geom, mat);
  };

  // Razor-sharp cyan horizon strip, violet upper rim, molten-gold low accent, cool overhead strip
  addStrip(20, 0.55, 0.2, 0x2cf6ff, 3.2);
  addStrip(20, 0.9, 2.2, 0x7b3cff, 1.8);
  addStrip(20, 0.45, -1.6, 0xffbe3b, 2.4);
  addStrip(20, 1.1, -6.5, 0xff2e97, 1.4);

  const ceilingGeom = new THREE.PlaneGeometry(30, 5);
  const ceilingMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0xbcecff).multiplyScalar(2.6),
    side: THREE.DoubleSide,
  });
  const ceiling = new THREE.Mesh(ceilingGeom, ceilingMat);
  ceiling.position.set(0, 14, 0);
  ceiling.rotation.x = Math.PI * 0.5;
  envScene.add(ceiling);
  disposables.push(ceilingGeom, ceilingMat);

  const envRT = pmrem.fromScene(envScene, 0.015);
  for (const d of disposables) {
    d.dispose();
  }
  pmrem.dispose();
  return envRT;
}

function setUniformColor(
  uniforms: Record<string, THREE.IUniform>,
  key: string,
  value: THREE.ColorRepresentation | undefined,
): void {
  if (value === undefined) return;
  const u = uniforms[key];
  if (u && u.value instanceof THREE.Color) {
    u.value.set(value);
  }
}

function setUniformNumber(
  uniforms: Record<string, THREE.IUniform>,
  key: string,
  value: number | undefined,
): void {
  if (value === undefined) return;
  const u = uniforms[key];
  if (u && typeof u.value === 'number') {
    u.value = value;
  }
}

function setUniformVec3(
  uniforms: Record<string, THREE.IUniform>,
  key: string,
  value: THREE.Vector3 | readonly [number, number, number] | undefined,
  normalize = false,
): void {
  if (value === undefined) return;
  const u = uniforms[key];
  if (!u || !(u.value instanceof THREE.Vector3)) return;
  if (value instanceof THREE.Vector3) {
    u.value.copy(value);
  } else {
    u.value.set(value[0], value[1], value[2]);
  }
  if (normalize && u.value.lengthSq() > 1e-8) {
    u.value.normalize();
  }
}

/**
 * Core WebGL2 HDR rendering pipeline with EffectComposer, tuned selective
 * UnrealBloomPass, OutputPass, procedural Tron PMREM env map, and zero-compile
 * biome atmosphere cross-fading.
 */
export class RendererPipeline {
  readonly renderer: THREE.WebGLRenderer;
  readonly composer: EffectComposer;
  readonly renderPass: RenderPass;
  readonly bloomPass: UnrealBloomPass;
  readonly outputPass: OutputPass;
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly registry: ShaderRegistry;
  readonly compileQueue: ShaderCompileQueue;

  readonly vectorSurfaceMaterial: THREE.ShaderMaterial;
  readonly circuitAbyssMaterial: THREE.ShaderMaterial;
  readonly skyDomeMaterial: THREE.ShaderMaterial;

  private readonly renderTarget: THREE.WebGLRenderTarget;
  private readonly envRT: THREE.WebGLRenderTarget;
  private readonly trackedMaterials = new Set<THREE.ShaderMaterial>();
  private readonly maxPixelRatio: number;

  constructor(options: RendererPipelineOptions) {
    this.scene = options.scene;
    this.camera = options.camera;
    this.registry = options.registry ?? defaultShaderRegistry;
    this.compileQueue = options.compileQueue ?? new ShaderCompileQueue();
    this.maxPixelRatio = options.maxPixelRatio ?? 2;

    const width = Math.max(1, Math.floor(options.width ?? window.innerWidth));
    const height = Math.max(1, Math.floor(options.height ?? window.innerHeight));

    this.renderer = new THREE.WebGLRenderer({
      canvas: options.canvas,
      antialias: true,
      powerPreference: 'high-performance',
      alpha: false,
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.maxPixelRatio));
    this.renderer.setSize(width, height, false);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.92;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.setClearColor(0x03050a, 1);
    this.renderer.info.autoReset = false;

    // Half-float HDR render target for crisp selective bloom without banding
    const isWebGL2 = this.renderer.capabilities.isWebGL2;
    this.renderTarget = new THREE.WebGLRenderTarget(width, height, {
      type: THREE.HalfFloatType,
      format: THREE.RGBAFormat,
      samples: isWebGL2 ? 4 : 0,
    });

    this.composer = new EffectComposer(this.renderer, this.renderTarget);
    this.renderPass = new RenderPass(this.scene, this.camera);
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(width, height),
      DEFAULT_BIOME_ATMOSPHERE.bloomStrength,
      DEFAULT_BIOME_ATMOSPHERE.bloomRadius,
      DEFAULT_BIOME_ATMOSPHERE.bloomThreshold,
    );
    this.outputPass = new OutputPass();

    this.composer.addPass(this.renderPass);
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(this.outputPass);

    // Generate procedural Tron PMREM environment map once at boot
    this.envRT = generateTronPmremEnvMap(this.renderer);
    this.scene.environment = this.envRT.texture;

    // Instantiate canonical shared materials
    this.vectorSurfaceMaterial = createVectorSurfaceMaterial({ registry: this.registry });
    this.circuitAbyssMaterial = createCircuitAbyssMaterial(this.registry);
    this.skyDomeMaterial = createSkyDomeMaterial(this.registry);

    this.trackMaterial(this.vectorSurfaceMaterial);
    this.trackMaterial(this.circuitAbyssMaterial);
    this.trackMaterial(this.skyDomeMaterial);

    this.updateBiomeAtmosphere(DEFAULT_BIOME_ATMOSPHERE);
  }

  /** Registers a ShaderMaterial so its time and biome uniforms update automatically. */
  trackMaterial(material: THREE.ShaderMaterial): void {
    this.trackedMaterials.add(material);
  }

  untrackMaterial(material: THREE.ShaderMaterial): void {
    this.trackedMaterials.delete(material);
  }

  /** Convenience helper creating the canonical sky dome mesh ready to add to the scene. */
  createSkyDomeMesh(radius = 850): THREE.Mesh {
    const geom = new THREE.SphereGeometry(radius, 32, 20);
    const mesh = new THREE.Mesh(geom, this.skyDomeMaterial);
    mesh.name = 'TronSkyDome';
    mesh.frustumCulled = false;
    return mesh;
  }

  /** Convenience helper creating the luminous sub-grid circuit chasm plane. */
  createAbyssPlaneMesh(width = 1800, length = 2600, y = DEFAULT_BIOME_ATMOSPHERE.abyssY): THREE.Mesh {
    const geom = new THREE.PlaneGeometry(width, length, 1, 1);
    geom.rotateX(-Math.PI * 0.5);
    const mesh = new THREE.Mesh(geom, this.circuitAbyssMaterial);
    mesh.position.y = y;
    mesh.name = 'TronCircuitAbyss';
    return mesh;
  }

  /**
   * Pre-compiles scene shaders at boot before gameplay begins so runtime
   * shader compile counts stay at zero during biome transitions.
   */
  prewarm(camera: THREE.Camera = this.camera): void {
    this.compileQueue.prewarm([this.scene], (targetScene) => {
      this.renderer.compile(targetScene, camera);
    });
  }

  /**
   * Smoothly updates lighting, fog, abyss, sky dome, and bloom parameters across
   * all tracked canonical materials with ZERO runtime shader compiles.
   */
  updateBiomeAtmosphere(params: Partial<BiomeAtmosphereParams>): void {
    for (const mat of this.trackedMaterials) {
      const u = mat.uniforms;
      setUniformVec3(u, 'uKeyDir', params.keyDir, true);
      setUniformColor(u, 'uKeyColor', params.keyColor);
      setUniformNumber(u, 'uKeyIntensity', params.keyIntensity);
      setUniformColor(u, 'uSkyColor', params.skyColor);
      setUniformNumber(u, 'uHemiIntensity', params.hemiIntensity);

      setUniformColor(u, 'uZenithColor', params.zenithColor);
      setUniformColor(u, 'uMidColor', params.midSkyColor);
      setUniformColor(u, 'uHorizonColor', params.horizonColor);
      setUniformColor(u, 'uFogColor', params.fogColor);
      setUniformNumber(u, 'uFogDensity', params.fogDensity);
      setUniformNumber(u, 'uFogHeightFalloff', params.fogHeightFalloff);

      setUniformColor(u, 'uAbyssColor', params.abyssColor);
      setUniformColor(u, 'uPrimaryColor', params.abyssPrimaryColor ?? params.abyssColor);
      setUniformColor(u, 'uSecondaryColor', params.abyssSecondaryColor);
      setUniformNumber(u, 'uAbyssY', params.abyssY);
      setUniformNumber(u, 'uAbyssGlowIntensity', params.abyssGlowIntensity);

      setUniformColor(u, 'uAuroraColor', params.auroraColor);
      setUniformNumber(u, 'uAuroraIntensity', params.auroraIntensity);
    }

    if (params.bloomStrength !== undefined) {
      this.baseBloomStrength = params.bloomStrength;
      this.bloomPass.strength = params.bloomStrength * this.bloomMultiplier;
    }
    if (params.bloomThreshold !== undefined) {
      this.bloomPass.threshold = params.bloomThreshold;
    }
    if (params.bloomRadius !== undefined) {
      this.bloomPass.radius = params.bloomRadius;
    }
  }

  private baseBloomStrength = DEFAULT_BIOME_ATMOSPHERE.bloomStrength;
  private bloomMultiplier = 1.0;

  /** Scales bloom strength cleanly from Settings (Low / Medium / High) with zero shader compiles. */
  setBloomMultiplier(multiplier: number): void {
    this.bloomMultiplier = Math.max(0, Math.min(2, multiplier));
    this.bloomPass.strength = this.baseBloomStrength * this.bloomMultiplier;
  }

  /** Updates uTime across all tracked shader materials. */
  updateTime(elapsedSec: number): void {
    for (const mat of this.trackedMaterials) {
      const u = mat.uniforms['uTime'];
      if (u && typeof u.value === 'number') {
        u.value = elapsedSec;
      }
    }
  }

  resize(width: number, height: number): void {
    const w = Math.max(1, Math.floor(width));
    const h = Math.max(1, Math.floor(height));
    const dpr = Math.min(window.devicePixelRatio || 1, this.maxPixelRatio);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h, false);
    this.composer.setPixelRatio(dpr);
    this.composer.setSize(w, h);
    this.bloomPass.resolution.set(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  /** Advances compile queue pacing, updates shader time, and renders the HDR bloom pipeline. */
  render(frameTimeMs: number, elapsedSec: number): void {
    this.compileQueue.tick(frameTimeMs);
    this.updateTime(elapsedSec);
    this.renderer.info.reset();
    this.composer.render();
  }

  getCompileStats(): ShaderCompileStats {
    return this.compileQueue.getStats();
  }

  dispose(): void {
    this.trackedMaterials.clear();
    this.vectorSurfaceMaterial.dispose();
    this.circuitAbyssMaterial.dispose();
    this.skyDomeMaterial.dispose();
    this.envRT.dispose();
    this.renderTarget.dispose();
    this.bloomPass.dispose();
    this.composer.dispose();
    this.renderer.dispose();
  }
}
