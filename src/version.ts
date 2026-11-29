/**
 * Canonical Glow application version (`X.YYY`, incrementing by `0.001` on every release push).
 * Kept strictly in sync with `package.json` `"version"`.
 */
export const APP_VERSION = '0.002';

export interface ChangelogEntry {
  readonly version: string;
  readonly title: string;
  readonly date: string;
  readonly highlights: readonly string[];
}

/**
 * Full user-facing changelog ordered newest-first back to `0.001`.
 */
export const CHANGELOG: readonly ChangelogEntry[] = [
  {
    version: '0.002',
    title: 'Faction Relay Gates, Tactical World Map & Mirror Ricochet Physics',
    date: '2026-11-29',
    highlights: [
      'Readable, Finite Physical Spawns (Faction Relay Gates): eliminated mid-air spawning. Every sector hosts a destructible octagonal Faction Relay Gate with a 2.5s 65m vertical telegraph beacon, dual resonant alert sweep, finite 2-Enforcer wave budget, 50s suppression cooldown, and clean return-to-gate disengagement when you outrun pursuit.',
      'Tactical Counterplay & Persistence: Tab-lock Relay Gates to see live HP bars and demolish them to silence local spawns permanently across sector reloads — until an autonomous Builder Drone physically reconstructs the gate.',
      'Vector Corner Minimap & Full-Screen Tactical World Map (M Key): added a chamfered obsidian-glass bottom-right radar (Heading-Up with orbiting N pip or North-Up in Settings) plus an interactive drag-pan / wheel-zoom World Map atlas displaying explored biomes, rare fault rifts, arterial highways, live/dispatching/silenced Relay Gates, and actors. Audio mute moved to U (plus clickable status pill).',
      'Mirror Ricochet Physics & High-Sheen Mirror Monoliths: Energy Bolts now reflect cleanly up to 3 times off angled 6-sided high-sheen Mirror Monoliths and indestructible surfaces with exact triangle facet normals, cyan-white prism spark bursts, rising crystalline chime harmonics (A5 → D6 → G6), post-bounce Homing re-acquisition, and a +25% bank-shot damage bonus (38 → 48 DMG).',
    ],
  },
  {
    version: '0.001',
    title: 'Grounded Open World, Visual==Collider Physics & Vector UI',
    date: '2026-11-29',
    highlights: [
      'Grounded Open World & Rare Terraced Rifts: eliminated the omnipresent abyss sea plane; sculpted continuous faceted terrain stretches seamlessly to the misty horizon across all 4 biomes, with rare localized fault rifts (~2.5%) featuring stepped outward-facing canyon cliffs and localized chasm floors.',
      'Re-Grounded Highways & Architecture: highways flow flush over terrain with smooth open drive-off aprons (viaduct piers only over rare rifts), and all biome spires, monoliths, plazas, and arches anchor firmly into solid ground with 360-degree Origami Reach exploration.',
      'By-Design Visual == Collider Physics: replaced loose square AABBs with live triangle-accurate MeshWallColliders derived directly from rendered meshes at player height — zero invisible walls, clean passage under arches/bridges, and instant collider removal on demolition.',
      'Dual-Mode Vector Targeting: Homing Arc, Predictive Intercept Lead diamond, Manual free-aim, Tab target cycling, and off-screen hostile threat chevrons.',
      'Vector UI Settings & What’s New Modal: chamfered obsidian-glass HUD, live HDR bloom & audio/targeting controls, versioned v0.001 badge, and scrollable changelog.',
      'Tron Light-Cycle Synth Audio & HDR Bloom Stability: velocity-reactive dual-oscillator turbine hum, procedural synth SFX, and NaN/Inf-guarded HalfFloat HDR bloom (exact 4 canonical shaders, 0 runtime compiles).',
    ],
  },
];
