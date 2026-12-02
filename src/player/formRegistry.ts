import * as THREE from 'three';
import type { CycleMotionState, PlayerFormId } from './types.ts';

export type FormUnlockSource = 'starter' | 'factionGift' | 'heist' | 'rareRelic';

export type FormShortLabel = 'CYCLE' | 'PRISM' | 'DELTA' | 'SIEGE';

export interface FormVisualOptions {
  /** Shared canonical tronVectorSurface material from RendererPipeline. */
  surfaceMaterial?: THREE.ShaderMaterial;
  /** Optional callback invoked for any newly created ShaderMaterial (e.g. ribbon wake). */
  onMaterialCreated?: (material: THREE.ShaderMaterial) => void;
}

/** Live visual instance of an autonomous player vehicle/drone form. */
export interface PlayerFormVisual {
  readonly id: PlayerFormId;
  readonly group: THREE.Group;
  readonly trailMesh: THREE.Mesh;
  mount(scene: THREE.Scene): void;
  unmount(): void;
  setVisible(visible: boolean): void;
  update(dt: number, state: CycleMotionState, elapsedSec?: number): void;
  getMuzzleWorldPosition(out: THREE.Vector3): THREE.Vector3;
  getSecondaryMuzzles?(out: THREE.Vector3[]): void;
  getFirstPersonAnchor(outPosition: THREE.Vector3, outLookTarget: THREE.Vector3): void;
  resetTrail(): void;
  dispose(): void;
}

/** Modular definition for an unlockable/morphable autonomous player form. */
export interface PlayerFormDefinition {
  readonly id: PlayerFormId;
  readonly slot: 1 | 2 | 3 | 4;
  readonly shortLabel: FormShortLabel;
  readonly displayName: string;
  readonly description: string;
  readonly controlHint: string;
  readonly weaponLabel: string;
  readonly unlockSource: FormUnlockSource;
  readonly morphEnergyCost: number;
  readonly morphLockoutSec: number;
  readonly cruiseSpeed: number;
  readonly boostSpeed: number;
  readonly jumpImpulse: number;
  readonly collisionRadius: number;
  readonly headClearance: number;
  readonly damageMultiplier: number;
  readonly cameraTrailDist: number;
  readonly cameraTrailHeight: number;
  readonly cameraLookAhead: number;
  readonly cameraBaseFov: number;
  readonly cameraBoostFov: number;
  createVisual(options?: FormVisualOptions): PlayerFormVisual;
}

/**
 * Backward-compatible registration input allowing custom/test form definitions
 * to omit optional camera/UI metadata fields (filled with sensible defaults).
 */
export type PlayerFormRegistrationInput = Omit<
  PlayerFormDefinition,
  | 'id'
  | 'slot'
  | 'shortLabel'
  | 'controlHint'
  | 'weaponLabel'
  | 'collisionRadius'
  | 'headClearance'
  | 'damageMultiplier'
  | 'cameraTrailDist'
  | 'cameraTrailHeight'
  | 'cameraLookAhead'
  | 'cameraBaseFov'
  | 'cameraBoostFov'
> & {
  readonly id: string;
  readonly slot?: 1 | 2 | 3 | 4;
  readonly shortLabel?: FormShortLabel;
  readonly controlHint?: string;
  readonly weaponLabel?: string;
  readonly collisionRadius?: number;
  readonly headClearance?: number;
  readonly damageMultiplier?: number;
  readonly cameraTrailDist?: number;
  readonly cameraTrailHeight?: number;
  readonly cameraLookAhead?: number;
  readonly cameraBaseFov?: number;
  readonly cameraBoostFov?: number;
};

/** Creates a frozen PlayerFormDefinition from a static spec + visual constructor. */
export function definePlayerForm(
  spec: Omit<PlayerFormDefinition, 'createVisual'>,
  VisualCtor: new (options?: FormVisualOptions) => PlayerFormVisual,
): PlayerFormDefinition {
  return Object.freeze({
    ...spec,
    createVisual: (options?: FormVisualOptions) => new VisualCtor(options),
  });
}

/**
 * Registry of autonomous player forms supporting starter, faction gifts,
 * vault heists, and rare relic unlocks plus live on-the-fly morphing.
 */
export class FormRegistry {
  private readonly forms = new Map<string, PlayerFormDefinition>();

  private normalizeDefinition(
    def: PlayerFormDefinition | PlayerFormRegistrationInput,
  ): { id: string; normalized: PlayerFormDefinition } {
    const id = def.id.trim();
    if (!id) {
      throw new Error('PlayerFormDefinition id must be a non-empty string.');
    }
    const normalized: PlayerFormDefinition = {
      slot: 1,
      shortLabel: 'CYCLE',
      controlHint: 'WASD Move · SHIFT Boost · LMB Fire',
      weaponLabel: 'ENERGY BOLT',
      collisionRadius: 1.45,
      headClearance: 2.15,
      damageMultiplier: 1.0,
      cameraTrailDist: 7.2,
      cameraTrailHeight: 2.8,
      cameraLookAhead: 9.5,
      cameraBaseFov: 62,
      cameraBoostFov: 78,
      ...def,
      id: id as PlayerFormId,
    };
    return { id, normalized: Object.freeze(normalized) };
  }

  register(def: PlayerFormDefinition | PlayerFormRegistrationInput): void {
    const { id, normalized } = this.normalizeDefinition(def);
    if (this.forms.has(id)) {
      throw new Error(`Player form "${id}" is already registered.`);
    }
    this.forms.set(id, normalized);
  }

  /** Registers or replaces a player form slot cleanly (e.g. live faction vehicle fleet switch). */
  replace(def: PlayerFormDefinition | PlayerFormRegistrationInput): void {
    const { id, normalized } = this.normalizeDefinition(def);
    this.forms.set(id, normalized);
  }

  get(id: string): PlayerFormDefinition {
    const found = this.forms.get(id);
    if (!found) {
      throw new Error(`Player form "${id}" is not registered.`);
    }
    return found;
  }

  getBySlot(slot: 1 | 2 | 3 | 4): PlayerFormDefinition | undefined {
    for (const def of this.forms.values()) {
      if (def.slot === slot) return def;
    }
    return undefined;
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
