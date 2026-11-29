import * as THREE from 'three';
import type { CycleMotionState } from './types.ts';

export type FormUnlockSource = 'starter' | 'factionGift' | 'heist' | 'rareRelic';

export interface FormVisualOptions {
  /** Shared canonical tronVectorSurface material from RendererPipeline. */
  surfaceMaterial?: THREE.ShaderMaterial;
  /** Optional callback invoked for any newly created ShaderMaterial (e.g. ribbon wake). */
  onMaterialCreated?: (material: THREE.ShaderMaterial) => void;
}

/** Live visual instance of an autonomous player vehicle/drone form. */
export interface PlayerFormVisual {
  readonly id: string;
  readonly group: THREE.Group;
  readonly trailMesh: THREE.Mesh;
  mount(scene: THREE.Scene): void;
  unmount(): void;
  update(dt: number, state: CycleMotionState, elapsedSec?: number): void;
  getMuzzleWorldPosition(out: THREE.Vector3): THREE.Vector3;
  getFirstPersonAnchor(outPosition: THREE.Vector3, outLookTarget: THREE.Vector3): void;
  resetTrail(): void;
  dispose(): void;
}

/** Modular definition for an unlockable/morphable autonomous player form. */
export interface PlayerFormDefinition {
  readonly id: string;
  readonly displayName: string;
  readonly description: string;
  readonly unlockSource: FormUnlockSource;
  readonly morphEnergyCost: number;
  readonly morphLockoutSec: number;
  readonly cruiseSpeed: number;
  readonly boostSpeed: number;
  readonly jumpImpulse: number;
  createVisual(options?: FormVisualOptions): PlayerFormVisual;
}

/**
 * Registry of autonomous player forms designed for future unlocks
 * (starter, faction gifts, heists, rare relics) and live form morphing.
 */
export class FormRegistry {
  private readonly forms = new Map<string, PlayerFormDefinition>();

  register(def: PlayerFormDefinition): void {
    const id = def.id.trim();
    if (!id) {
      throw new Error('PlayerFormDefinition id must be a non-empty string.');
    }
    if (this.forms.has(id)) {
      throw new Error(`Player form "${id}" is already registered.`);
    }
    this.forms.set(id, Object.freeze({ ...def, id }));
  }

  get(id: string): PlayerFormDefinition {
    const found = this.forms.get(id);
    if (!found) {
      throw new Error(`Player form "${id}" is not registered.`);
    }
    return found;
  }

  has(id: string): boolean {
    return this.forms.has(id);
  }

  list(): PlayerFormDefinition[] {
    return Array.from(this.forms.values());
  }

  listByUnlockSource(source: FormUnlockSource): PlayerFormDefinition[] {
    return this.list().filter((form) => form.unlockSource === source);
  }

  get count(): number {
    return this.forms.size;
  }
}
