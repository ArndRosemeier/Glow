# Working in Glow (for coding agents)

Glow is a browser-based 3D Tron-vector action world (TypeScript + Three.js + Vite).
Preserve the canonical seams below instead of adding parallel collision, projectile, shader, or save paths.

## World Laws — Canonical Entrypoints

| Domain | Canonical Entrypoint | Invariant / Rule |
| --- | --- | --- |
| Non-player entity movement | `SectorManager.moveEntity` / `WorldBody` ([`src/world/entityMotion.ts`](src/world/entityMotion.ts)) | Every moving mob, AI pilot, shard, debris, and companion FX MUST translate via `moveEntity` (`WorldBody.move`). Never mutate entity `.position` directly per frame or bypass walls/ceilings for utility/peacekeeper/stun/knockback paths. |
| Projectiles & Line of Sight | `SectorManager.stepProjectile` / `ProjectileBody` & `SectorManager.hasLineOfSight` ([`src/world/entityMotion.ts`](src/world/entityMotion.ts), [`src/world/sectorManager.ts`](src/world/sectorManager.ts)) | Every hostile bolt, peacekeeper bolt, player energy bolt, and seismic shell MUST step through `stepProjectile` (`ProjectileBody.step`) and guard target hits with `testProjectileSegmentTarget`. All solid geometry (walls, ceilings, roofs, terrain, destructibles) lives behind `SectorManager` — never import `meshWallCollider` in `src/actors/` or `src/player/`. |
| World Perimeter Energy Barrier | `GRID_PERIMETER_BARRIER_EXTENT` & `PerimeterBarrierSystem` ([`src/world/gridGeography.ts`](src/world/gridGeography.ts), [`src/world/perimeterBarrier.ts`](src/world/perimeterBarrier.ts)) | Single source of truth (`±1600m` open world, dynamically shrunk via `setActiveHalfExtent` to `±300m / ±600m / ±1200m` + `65m` AGL overhead ceiling in competitive arenas) aligning player clamping, `moveEntity`, `stepProjectile`, Perimeter Rim Beacons, and the luminous multi-layered containment barrier flush on canonical shaders (`tronRibbonEffect` + `tronVectorSurface`). |
| Faction vehicles & NPC combat | [`src/factions/factionVehicles.ts`](src/factions/factionVehicles.ts) | Single source of truth for all 16 faction player vehicles (including `[Q]` `secondaryAbility`) and 24 NPC profiles. Verify balance changes with `npm run balance:sim`. |
| Faction Diplomacy & Friendly-Fire Protection | `FactionDiplomacyController` / `FactionDiplomacyView` ([`src/factions/diplomacy.ts`](src/factions/diplomacy.ts)) | Single canonical runtime owner for player allegiance, `combatRule` (`coalition_pvp` \| `coop_alliance` \| `free_for_all`), `isPlayerProtectedFaction` (never protecting neutral `'peacekeeper'`), `areFactionsAllied`, and `areFactionsHostile`. Injected into `ActorSystem` and `DestructionSystem` — NEVER declare duplicate `protectedFactions` `Set<FactionId>` mirrors. |
| Relay Gate Faction Ownership | `ActorSystem.beginGateDispatch` ([`src/actors/actorSystem.ts`](src/actors/actorSystem.ts)) | Every Relay Gate may ONLY dispatch units matching `gate.factionId` (no `dispatchFactionId` override); live `ActorEntity.factionId` is `readonly` so Builders never flip faction mid-flight; Harvesters, skirmishes & actor data streams strictly honor `FactionDiplomacyView` (`areFactionsAllied` / `areFactionsHostile`). |
| AI Pilot Vitality & Derez/Respawn | `AiPilotSystem.applyPilotDamage` / `getPilotHealth` / `respawnPilotAt` ([`src/actors/aiPilotSystem.ts`](src/actors/aiPilotSystem.ts), [`src/net/remotePlayers.ts`](src/net/remotePlayers.ts)) | Single canonical owner for AI pilot `hp`, `shield`, `integrityPct`, `derezzed`, `eliminated`, and `respawnTimerSec`; never track parallel AI HP maps or silently refill HP in-place. `RemotePlayerManager` hides all 4 vehicle visuals whenever `isGameOver` is `true` and resets trails on respawn. |
| Vehicle `[Q]` active abilities | `VehicleAbilitySystem` ([`src/player/vehicleAbilitySystem.ts`](src/player/vehicleAbilitySystem.ts)) | Single canonical runtime owner for all 16 `[Q]` signature abilities, cooldowns, active buffs/barriers (`interceptsHostileProjectile`), pooled `ProjectileBody` ability projectiles, and pre-warmed `tronRibbonEffect` FX (0 runtime shader compiles). |
| Coalition War & Multiplayer Rules | `MatchModeController` & `CoalitionRoomRules` ([`src/net/matchModes.ts`](src/net/matchModes.ts), [`src/net/protocol.ts`](src/net/protocol.ts)) | Single canonical owner for `grid_war`, `citadel_assault`, `capture_the_flag`, and `stock_tournament` rules, PvP diplomacy (`canPilotDamagePilot` / `areFactionsHostileUnderRule`), Fast-Match unlocks (`isFormUnlockedUnderRule`), AI-replaceable balanced backfill (`resolveCoalitionAiBackfillPlan`) + 5-tier `aiDifficulty`, `resolveFurthestSafeArenaSpawn`, Neutral Warden Retaliation Bounties, 16 captureable Border Checkpoints, Nexus Conduit Surge, and Sovereign Citadel victory. |
| Meshes & Shaders | `VectorMeshBuilder` ([`src/geometry/`](src/geometry/)) & [`src/render/shaderRegistry.ts`](src/render/shaderRegistry.ts) | Exactly **4 canonical shaders**, **0 runtime shader compiles** after prewarm. Never create ad-hoc `ShaderMaterial` pipelines outside the canonical registry. |
| Damage & reward attribution | `DamageSource` ([`src/destruction/destructionSystem.ts`](src/destruction/destructionSystem.ts)) | Always pass explicit `source` (`'player' \| 'ai' \| 'skirmish' \| 'ambient'`) so only player actions award player score/quanta/heat. |
| Saves & Start Screen resume | [`src/persistence/saveStore.ts`](src/persistence/saveStore.ts) | Only auto-resume a save whose faction matches the selected Start Screen allegiance; switching allegiance launches a fresh run while preserving prior saves. |

## Verification Loop (4 Mandatory Release Gates)

1. `npm run check` — runs `typecheck`, `vitest`, `test:tools`, `dup:candidates`, `repeated:code`, and `vite build`. All must exit `0`.
2. `npm run balance:sim` — deterministic headless Monte Carlo duel balance verification across all factions.
3. `python3 scripts/verify-visual.py` — Playwright WebGL2 visual verification (`0` console/page errors, `4` canonical shaders, `0` runtime compiles, `0` budget violations).
4. `python3 scripts/playtest-session.py` — live scripted playtest scenarios (`0` console/page errors, `4` shaders, `0` runtime compiles).

## Versioning & Conventions

- Keep `package.json` `"version"`, `src/version.ts` (`APP_VERSION` + `CHANGELOG`), `scripts/verify-visual.py`, and `docs/PLAN.md` strictly synchronized on every `0.001` bump.
- Keep hot per-frame movement and projectile loops zero-allocation (reuse scratch vectors and `MoveEntityResult`/`StepProjectileResult`).
- Never weaken QA gates or architectural tests (`tests/worldLaws.test.ts`, `tests/mobWallCollision.test.ts`, `tests/projectileAndLosOcclusion.test.ts`) to get green.
