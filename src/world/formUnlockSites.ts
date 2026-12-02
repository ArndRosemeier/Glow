import * as THREE from 'three';
import {
  addAstrolabeRings,
  addFoundryStack,
  addHollowFrameBox,
  addOrigamiBlade,
  addSlopedArmorHull,
} from '../actors/actorGeometry.ts';
import { FACTION_DEFINITIONS, biomeToOwnerFaction, type FactionId } from '../factions/index.ts';
import {
  PALETTE_BASE,
  PALETTE_GLOW,
  SeededRandom,
  VectorMeshBuilder,
  createSurfaceStyle,
  mixHash32,
  type RgbTuple,
} from '../geometry/index.ts';
import {
  getFactionArchitecturePalette,
  type FactionArchitecturePalette,
} from './architecture/factionArchitectures.ts';
import {
  boxFromCenter,
  buildCenteredLandmarkGeometry,
  findClearGroundedSite,
  sampleSiteFootprintGround,
} from './biomes/biomeHelpers.ts';
import { getHighwayClearance } from './highwayNetwork.ts';
import type {
  BiomeId,
  DestructiblePartSpec,
  RelicShrineSpec,
  SectorGenContext,
  UnlockableFormRewardId,
} from './sectorTypes.ts';

export const BLUEPRINT_VAULT_MAX_HP = 95;
export const RELIC_SHRINE_ABSORB_RADIUS = 8.0;

export interface FormRewardVisualMeta {
  readonly formId: UnlockableFormRewardId;
  readonly slot: 2 | 3 | 4;
  readonly shortLabel: 'PRISM' | 'DELTA' | 'SIEGE';
  readonly displayName: string;
  readonly glowColor: RgbTuple;
  readonly accentHex: number;
  readonly accentCss: string;
}

export const FORM_REWARD_META: Readonly<Record<UnlockableFormRewardId, FormRewardVisualMeta>> = {
  hover_prism: {
    formId: 'hover_prism',
    slot: 2,
    shortLabel: 'PRISM',
    displayName: 'Hover-Prism',
    glowColor: PALETTE_GLOW.magenta,
    accentHex: 0xff3ea5,
    accentCss: '#ff3ea5',
  },
  delta_wing: {
    formId: 'delta_wing',
    slot: 3,
    shortLabel: 'DELTA',
    displayName: 'Delta-Wing',
    glowColor: PALETTE_GLOW.gold,
    accentHex: 0xffbe2e,
    accentCss: '#ffbe2e',
  },
  siege_monolith: {
    formId: 'siege_monolith',
    slot: 4,
    shortLabel: 'SIEGE',
    displayName: 'Siege Monolith',
    glowColor: PALETTE_GLOW.amber,
    accentHex: 0xff7a1a,
    accentCss: '#ff7a1a',
  },
};

const ALL_UNLOCKABLE_FORMS: readonly UnlockableFormRewardId[] = [
  'hover_prism',
  'delta_wing',
  'siege_monolith',
];

export const CURATED_RELIC_SHRINES: Readonly<Record<string, UnlockableFormRewardId>> = {
  '-1,-1': 'hover_prism',
  '2,-2': 'delta_wing',
  '-3,1': 'siege_monolith',
};

const CURATED_BLUEPRINT_VAULTS: Readonly<Record<string, UnlockableFormRewardId>> = {
  '-2,-2': 'siege_monolith',
  '1,1': 'delta_wing',
};

function resolveSectorUnlockForm(
  sx: number,
  sz: number,
  seed: number,
  curatedMap: Readonly<Record<string, UnlockableFormRewardId>>,
  spawnRate: number,
  salt: number,
  shiftBits: number,
  minRandomSectorRadius = 0,
): UnlockableFormRewardId | null {
  const curated = curatedMap[`${sx},${sz}`];
  if (curated) return curated;
  if (minRandomSectorRadius > 0 && Math.hypot(sx, sz) < minRandomSectorRadius) {
    return null;
  }

  const h = mixHash32(
    Math.imul(sx | 0, 51923117 ^ salt) ^
      Math.imul(sz | 0, 91827353 ^ (salt >>> 3)) ^
      Math.imul(seed | 0, 29481731) ^
      salt,
  );
  const roll = (h >>> 0) / 0xffffffff;
  if (roll > spawnRate) return null;

  const formIdx = ((h >>> shiftBits) & 0x7fffffff) % ALL_UNLOCKABLE_FORMS.length;
  return ALL_UNLOCKABLE_FORMS[formIdx]!;
}

/**
 * Resolves whether sector `(sx, sz)` should host a Relic Shrine and which form it rewards.
 * Curated discovery-arc shrines live in `(0, 1)` (Hover-Prism), `(2, -2)` (Delta-Wing),
 * and `(-3, 1)` (Siege Monolith); outer sectors (`>= 1.5` sectors from origin) roll ~12%.
 */
export function resolveSectorRelicShrineForm(
  sx: number,
  sz: number,
  seed: number,
): UnlockableFormRewardId | null {
  return resolveSectorUnlockForm(sx, sz, seed, CURATED_RELIC_SHRINES, 0.12, 0x52454c49, 8, 1.5);
}

/**
 * Resolves whether sector `(sx, sz)` should host a guarded Blueprint Vault and which form it holds.
 * Curated near-origin vaults live in (0, -1) Lattice and (-1, 0) Forge; ~14% of outer sectors spawn one.
 */
export function resolveSectorBlueprintVaultForm(
  sx: number,
  sz: number,
  seed: number,
): UnlockableFormRewardId | null {
  return resolveSectorUnlockForm(sx, sz, seed, CURATED_BLUEPRINT_VAULTS, 0.14, 0x5641554c, 10);
}

/** Grounded chamfered octagonal shrine plinth embedded deeply into sloped terrain. */
export function buildRelicShrinePlinthGeometry(formId: UnlockableFormRewardId): THREE.BufferGeometry {
  const meta = FORM_REWARD_META[formId];
  const baseStyle = createSurfaceStyle({
    baseColor: PALETTE_BASE.obsidian,
    glowColor: meta.glowColor,
    circuitDensity: 0.62,
    emissiveStrength: 1.05,
    roughness: 0.22,
    edgeWidth: 1.15,
  });
  const trimStyle = createSurfaceStyle({
    baseColor: PALETTE_BASE.slate,
    glowColor: meta.glowColor,
    circuitDensity: 0.78,
    emissiveStrength: 1.55,
    roughness: 0.16,
    edgeWidth: 1.35,
  });

  return buildCenteredLandmarkGeometry((b) => {
    // Deep retaining footing so plinth never floats on hillsides
    b.addTaperedPrism({
      baseCenter: [0, -2.0, 0],
      height: 2.8,
      bottomRadius: 3.3,
      topRadius: 2.5,
      sides: 8,
      capTop: true,
      capBottom: true,
      style: baseStyle,
      capStyle: trimStyle,
    });
    // Raised glowing crystal altar collar
    b.addTaperedPrism({
      baseCenter: [0, 0.8, 0],
      height: 0.55,
      bottomRadius: 2.2,
      topRadius: 1.55,
      sides: 8,
      capTop: true,
      capBottom: false,
      style: trimStyle,
      capStyle: trimStyle,
    });
  });
}

/** Sculptural floating faceted Relic Crystal + 3 tilted orbital chevron fins (canonical tronVectorSurface). */
export function buildRelicShrineCrystalGeometry(formId: UnlockableFormRewardId): THREE.BufferGeometry {
  const meta = FORM_REWARD_META[formId];
  const coreStyle = createSurfaceStyle({
    baseColor: [0.06, 0.1, 0.18],
    glowColor: meta.glowColor,
    circuitDensity: 0.92,
    emissiveStrength: 2.15,
    roughness: 0.08,
    edgeWidth: 1.55,
  });
  const wingStyle = createSurfaceStyle({
    baseColor: PALETTE_BASE.obsidian,
    glowColor: meta.glowColor,
    circuitDensity: 0.76,
    emissiveStrength: 1.75,
    roughness: 0.14,
    edgeWidth: 1.35,
  });

  return buildCenteredLandmarkGeometry((b) => {
    // Tall faceted bipyramid relic crystal centered at local origin
    b.addTaperedPrism({
      baseCenter: [0, 0, 0],
      height: 2.3,
      bottomRadius: 1.25,
      topRadius: 0.12,
      sides: 6,
      capTop: true,
      capBottom: false,
      style: coreStyle,
    });
    b.addTaperedPrism({
      baseCenter: [0, -2.1, 0],
      height: 2.1,
      bottomRadius: 0.12,
      topRadius: 1.25,
      sides: 6,
      capTop: false,
      capBottom: true,
      style: coreStyle,
    });

    // Three orbital faceted crystalline chevron blades framing the core
    for (let i = 0; i < 3; i++) {
      const ang = (i / 3) * Math.PI * 2;
      const dist = 2.05;
      b.addBox({
        center: [Math.cos(ang) * dist, 0.1, Math.sin(ang) * dist],
        size: [0.36, 2.35, 0.82],
        rotation: [0.22, -ang, 0.28],
        style: wingStyle,
      });
    }
  });
}

/** Pulsing polygonal halo ring geometry rendered with canonical `tronRibbonEffect` (mode 'ribbon'). */
export function buildRelicShrineHaloGeometry(radius = 3.1, bandHeight = 0.55, segments = 24): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= segments; i++) {
    const u = i / segments;
    const ang = u * Math.PI * 2;
    const x = Math.cos(ang) * radius;
    const z = Math.sin(ang) * radius;
    positions.push(x, -bandHeight * 0.5, z);
    uvs.push(u, 0);
    positions.push(x, bandHeight * 0.5, z);
    uvs.push(u, 1);
  }

  for (let i = 0; i < segments; i++) {
    const base = i * 2;
    indices.push(base, base + 1, base + 2);
    indices.push(base + 1, base + 3, base + 2);
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  geom.computeBoundingSphere();
  return geom;
}

function buildWeaverVaultShell(b: VectorMeshBuilder, pal: FactionArchitecturePalette): void {
  // Faceted hexagonal twisted crystal retaining pedestal (-2.2m..+1.0m)
  b.addTaperedPrism({
    baseCenter: [0, -2.2, 0],
    height: 3.2,
    bottomRadius: 3.7,
    topRadius: 3.05,
    sides: 6,
    twist: 0.18,
    style: pal.primary,
    capStyle: pal.glow,
  });
  // 3 sweeping folded triangular origami crystal arch-ribs + flared chevron wings (zero boxes)
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + Math.PI / 6;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    b.addTaperedPrism({
      baseCenter: [ca * 2.55, 0.9, sa * 2.55],
      height: 5.5,
      bottomRadius: 0.72,
      topRadius: 0.28,
      sides: 3,
      phaseAngle: a,
      topOffset: [-ca * 1.65, 0, -sa * 1.65],
      style: pal.secondary,
      capStyle: pal.glow,
    });
    addOrigamiBlade(
      b,
      [ca * 2.35, 1.8, sa * 2.35],
      [ca * 3.55, 4.9, sa * 3.55],
      [-sa * 0.55, -0.55, ca * 0.55],
      [0, 0.28, 0],
      pal.primary,
      0.38,
    );
  }
  // Floating folded crystal apex shard (y = 6.5..8.1)
  b.addPolyhedron({
    center: [0, 7.15, 0],
    radius: 1.02,
    kind: 'diamond',
    scale: [1.05, 1.15, 1.05],
    style: pal.accent,
  });
}

function buildArchitectVaultShell(b: VectorMeshBuilder, pal: FactionArchitecturePalette): void {
  // Square orthogonal retaining pedestal (-2.2m..+1.0m)
  b.addTaperedPrism({
    baseCenter: [0, -2.2, 0],
    height: 3.2,
    bottomRadius: 3.8,
    topRadius: 3.25,
    sides: 4,
    phaseAngle: Math.PI * 0.25,
    style: pal.primary,
    capStyle: pal.glow,
  });
  // Open orthogonal hollow cube cage framing the suspended reward crystal
  addHollowFrameBox(b, [0, 3.65, 0], [4.75, 5.2, 4.75], 0.44, pal.primary);
  // 4 cantilevered upper corner hollow megacube trusses
  for (const sx of [-1, 1] as const) {
    for (const sz of [-1, 1] as const) {
      addHollowFrameBox(b, [sx * 2.35, 5.85, sz * 2.35], [1.35, 1.35, 1.35], 0.22, pal.secondary);
    }
  }
  // Flat cantilevered brutalist crown slab frame
  addHollowFrameBox(b, [0, 6.75, 0], [3.6, 0.72, 3.6], 0.24, pal.glow);
}

function buildReclaimerVaultShell(b: VectorMeshBuilder, pal: FactionArchitecturePalette): void {
  // Wide sloped trapezoidal iron plinth (-2.2m..+1.1m)
  addSlopedArmorHull(b, [0, -2.2, 0], 3.3, [4.0, 3.8], [3.35, 3.2], pal.primary, pal.secondary);
  // 4 heavy inward-canted armored blast buttress walls framing open embrasures
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    b.addTaperedPrism({
      baseCenter: [ca * 2.65, 1.0, sa * 2.65],
      height: 4.7,
      bottomRadius: 0.78,
      topRadius: 0.56,
      sides: 4,
      phaseAngle: a,
      topOffset: [-ca * 0.48, 0, -sa * 0.48],
      style: pal.primary,
      capStyle: pal.accent,
    });
  }
  // Twin flanking ribbed ember exhaust stacks
  for (const side of [-1, 1] as const) {
    addFoundryStack(b, [side * 2.85, 1.0, 0], 5.1, 0.48, pal.secondary, pal.glow, 2);
  }
  // Heavy sloped beveled blast-hood roof (y = 5.6..7.1)
  addSlopedArmorHull(b, [0, 5.6, 0], 1.5, [3.35, 3.15], [2.05, 1.9], pal.secondary, pal.glow);
}

function buildArchivistVaultShell(b: VectorMeshBuilder, pal: FactionArchitecturePalette): void {
  // Stepped octagonal alabaster retaining plinth (-2.2m..+1.25m)
  b.addTaperedPrism({
    baseCenter: [0, -2.2, 0],
    height: 2.9,
    bottomRadius: 3.75,
    topRadius: 3.2,
    sides: 8,
    style: pal.primary,
    capStyle: pal.secondary,
  });
  b.addTaperedPrism({
    baseCenter: [0, 0.7, 0],
    height: 0.55,
    bottomRadius: 2.9,
    topRadius: 2.65,
    sides: 8,
    style: pal.secondary,
    capStyle: pal.glow,
  });
  // 6 slender fluted alabaster sanctuary columns leaving wide open arches around the reward crystal
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    b.addTaperedPrism({
      baseCenter: [Math.cos(a) * 2.38, 1.2, Math.sin(a) * 2.38],
      height: 4.35,
      bottomRadius: 0.3,
      topRadius: 0.24,
      sides: 8,
      style: pal.primary,
      capStyle: pal.glow,
    });
  }
  // Upper golden astrolabe ring halo + domed alabaster lantern finial
  addAstrolabeRings(b, [0, 5.85, 0], 2.85, 2.25, pal.primary, pal.glow, 12, 0.24);
  b.addPolyhedron({
    center: [0, 6.65, 0],
    radius: 1.12,
    kind: 'geodesic1',
    style: pal.primary,
  });
}

const VAULT_SHELL_BUILDERS: Readonly<
  Record<FactionId, (b: VectorMeshBuilder, pal: FactionArchitecturePalette) => void>
> = {
  weavers: buildWeaverVaultShell,
  architects: buildArchitectVaultShell,
  reclaimers: buildReclaimerVaultShell,
  archivists: buildArchivistVaultShell,
};

/**
 * Faction-distinct Blueprint Vault (~5.4m footprint, -2.2m retaining pedestal, luminous
 * suspended inner Blueprint Crystal core at y = 3.7):
 * - Weavers: Folded origami crystal cage
 * - Architects: Hollow cantilevered megacube vault
 * - Reclaimers: Sloped armored bunker vault with ribbed ember exhaust vents
 * - Archivists: Stepped alabaster dome-and-astrolabe shrine vault
 */
export function buildBlueprintVaultGeometry(
  factionId: FactionId,
  formId: UnlockableFormRewardId,
): THREE.BufferGeometry {
  const pal = getFactionArchitecturePalette(factionId);
  const reward = FORM_REWARD_META[formId];

  const coreStyle = createSurfaceStyle({
    baseColor: [0.08, 0.11, 0.2],
    glowColor: reward.glowColor,
    circuitDensity: 0.94,
    emissiveStrength: 2.35,
    roughness: 0.08,
    edgeWidth: 1.65,
  });

  const b = new VectorMeshBuilder();
  VAULT_SHELL_BUILDERS[factionId](b, pal);

  // Luminous suspended inner Blueprint Crystal core (reward form glow color)
  b.addPolyhedron({
    center: [0, 3.7, 0],
    radius: 1.48,
    kind: 'diamond',
    style: coreStyle,
  });

  return b.toBufferGeometry();
}

/**
 * Deterministically emits a floating world Relic Shrine in curated discovery-arc sectors
 * `(0, 1)`, `(2, -2)`, `(-3, 1)` and ~12% of outer sectors (`>= 1.5` sectors from origin).
 */
export function emitSectorRelicShrine(
  ctx: SectorGenContext,
  _biomeId: BiomeId,
): RelicShrineSpec | null {
  const formId = resolveSectorRelicShrineForm(ctx.sx, ctx.sz, ctx.seed);
  if (!formId) return null;

  const shrineSeed = mixHash32(
    Math.imul(ctx.sx | 0, 31337113) ^
      Math.imul(ctx.sz | 0, 81914729) ^
      Math.imul(ctx.seed | 0, 41239919) ^
      0x5348524e,
  );
  const rng = new SeededRandom(shrineSeed);

  // Keep the early (0, 1) Hover-Prism shrine >= 180m north of spawn along the opening vista
  const searchCtx =
    ctx.sx === 0 && ctx.sz === 1 ? { ...ctx, minZ: Math.max(ctx.minZ, 165) } : ctx;
  const site =
    findClearGroundedSite(searchCtx, rng, 15, 16, 4.2, [], 64) ??
    findClearGroundedSite(searchCtx, rng, 11, 10, 3.2, [], 64) ??
    findClearGroundedSite(ctx, rng, 11, 10, 3.2, [], 64);
  if (!site) return null;

  const meta = FORM_REWARD_META[formId];
  const groundY = Math.max(site.y, site.maxY - 0.5);
  const shrineId = `s_${ctx.sx}_${ctx.sz}_relic_${formId}`;
  const spec: RelicShrineSpec = {
    shrineId,
    formId,
    position: [site.x, groundY, site.z],
    sx: ctx.sx,
    sz: ctx.sz,
    accentHex: meta.accentHex,
    accentCss: meta.accentCss,
    label: `RELIC SHRINE · [${meta.slot}] ${meta.shortLabel}`,
  };
  ctx.addRelicShrine(spec);
  return spec;
}

/**
 * Deterministically emits a guarded armored Blueprint Vault (`95 HP`, `MeshWallCollider`,
 * Tab-targetable) 22–38m near the sector's Relay Gate in curated sectors `(0, -1)` & `(-1, 0)`
 * and ~14% of outer sectors.
 */
export function emitSectorBlueprintVault(
  ctx: SectorGenContext,
  biomeId: BiomeId,
): DestructiblePartSpec | null {
  const formId = resolveSectorBlueprintVaultForm(ctx.sx, ctx.sz, ctx.seed);
  if (!formId) return null;

  const vaultSeed = mixHash32(
    Math.imul(ctx.sx | 0, 91234517) ^
      Math.imul(ctx.sz | 0, 41928371) ^
      Math.imul(ctx.seed | 0, 61239127) ^
      0x42564c54,
  );
  const rng = new SeededRandom(vaultSeed);

  // Locate this sector's Relay Gate so the vault sits guarded 22–38m nearby!
  const gatePart = ctx.destructibleParts.find((p) => p.kind === 'relay_gate');
  let chosenSite: { x: number; y: number; maxY: number; z: number } | null = null;

  if (gatePart) {
    const gx = gatePart.position[0];
    const gz = gatePart.position[2];
    const margin = 14;
    let bestRelief = Infinity;
    for (let attempt = 0; attempt < 48; attempt++) {
      const angle = rng.range(0, Math.PI * 2);
      const dist = rng.range(22, 38);
      const x = gx + Math.cos(angle) * dist;
      const z = gz + Math.sin(angle) * dist;
      if (
        x < ctx.minX + margin ||
        x > ctx.maxX - margin ||
        z < ctx.minZ + margin ||
        z > ctx.maxZ - margin
      ) {
        continue;
      }
      if (getHighwayClearance(x, z, ctx.seed) < 13) continue;
      if (ctx.isInsideMegastructure(x, z, 20)) continue;
      if (ctx.isInsideTunnel(x, z, 10)) continue;
      if (ctx.isInsideCenterpiece(x, z, 10)) continue;

      const fp = sampleSiteFootprintGround(x, z, 4.2, ctx.seed);
      if (!fp || fp.minNormalY < 0.7 || fp.relief > 8.5) continue;

      let blocked = false;
      for (const part of ctx.destructibleParts) {
        const dx = x - part.position[0];
        const dz = z - part.position[2];
        if (dx * dx + dz * dz < 14 * 14) {
          blocked = true;
          break;
        }
      }
      if (blocked) continue;
      for (const sh of ctx.relicShrines) {
        const dx = x - sh.position[0];
        const dz = z - sh.position[2];
        if (dx * dx + dz * dz < 18 * 18) {
          blocked = true;
          break;
        }
      }
      if (blocked) continue;

      if (fp.relief < bestRelief) {
        bestRelief = fp.relief;
        chosenSite = { x, y: fp.centerY, maxY: fp.maxY, z };
        if (fp.relief <= 4.5) break;
      }
    }
  }

  if (!chosenSite) {
    const avoidShrines = ctx.relicShrines.map(
      (s): readonly [number, number] => [s.position[0], s.position[2]],
    );
    const fallback =
      findClearGroundedSite(ctx, rng, 14, 15, 4.4, avoidShrines, 56) ??
      findClearGroundedSite(ctx, rng, 10, 10, 3.6, avoidShrines, 56);
    if (!fallback) return null;
    chosenSite = { x: fallback.x, y: fallback.y, maxY: fallback.maxY, z: fallback.z };
  }

  const factionId = biomeToOwnerFaction(biomeId);
  const fac = FACTION_DEFINITIONS[factionId];
  const reward = FORM_REWARD_META[formId];
  const yaw = rng.range(0, Math.PI * 2);
  const groundY = Math.max(chosenSite.y, chosenSite.maxY - 0.5);
  const baseY = groundY - 0.2;
  const vaultId = `s_${ctx.sx}_${ctx.sz}_n_blueprint_vault`;

  const geometry = buildBlueprintVaultGeometry(factionId, formId);
  return ctx.addDestructiblePart({
    localId: 'blueprint_vault',
    kind: 'blueprint_vault',
    geometry,
    position: [chosenSite.x, baseY, chosenSite.z],
    rotation: [0, yaw, 0],
    bounds: boxFromCenter([chosenSite.x, baseY + 3.8, chosenSite.z], [3.6, 4.0, 3.6]),
    maxHp: BLUEPRINT_VAULT_MAX_HP,
    factionId,
    blueprintVault: {
      vaultId,
      formId,
      factionId,
      sx: ctx.sx,
      sz: ctx.sz,
    },
    baseColor: fac.baseColor,
    glowColor: reward.glowColor,
  });
}
