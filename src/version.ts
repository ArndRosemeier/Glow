/**
 * Canonical Glow application version (`X.YYY`, incrementing by `0.001` on every release push).
 * Kept strictly in sync with `package.json` `"version"`.
 */
export const APP_VERSION = '0.052';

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
    version: '0.052',
    title: 'Full Tablet & Touch Usability Overhaul (iPadOS & Android, Portrait + Landscape)',
    date: '2026-12-04',
    highlights: [
      'Complete Thumb-Friendly Touch Controls: added a dedicated `[Q]` Signature Ability pad (showing your live ability name, cooldown bar, and timer right beside `FIRE`), an `AUTO` cruise toggle above the left stick (pulling back on the stick smoothly cancels Auto-Run), long-press `LOCK` to clear target lock (short tap cycles targets), a directly tappable `SYNC` banner, enlarged touch hit targets across HUD buttons, Boost Dock, Form Strip, and modal sliders, and smooth analog thumbstick steering & throttle.',
      'Intuitive Touch Steering, Flight Pitch & Hybrid Devices: dragging the right side of the screen steers heading smoothly and pitches flying forms cleanly without drifting the camera off-axis, keeps your touch aiming reticle dead-center when tapping HUD buttons, and lets mouse clicks, RMB steering, and scroll-wheel zoom pass cleanly through on touchscreen laptops and iPads with trackpads.',
      'Touch Tactical World Map & 3D Vehicle Hangar Polish: added smooth 1-finger drag panning, 2-finger pinch-zoom around the pinch midpoint (with zero jump when lifting a finger), and tap-to-inspect tooltips on the World Map; hardened 3D Hangar pinch-to-orbit transitions; and added clean `768×1024` portrait stacking across the HUD, Hangar, Settings, and War Room modals.',
      'iPadOS / Android Hygiene & Minimal HUD Safety Hatch: locked overscroll bounce, accidental text selection, callouts, and Safari page-pinch gestures, added `env(safe-area-inset-*)` spacing for Home Indicators and rounded corners, and kept a `44×44px` `MENU` button reachable even in `HUD Density: MINIMAL` on touch devices.',
    ],
  },
  {
    version: '0.051',
    title: 'Auto-Run Cruise Control on [R] & Safe Respawn Moved to [F11]',
    date: '2026-12-04',
    highlights: [
      'Auto-Run Cruise Control on `[R]`: pressing `R` while driving now toggles hands-free forward cruise (`AUTO` pill appears subtly below the `M/S` speed readout only while active). Holding or releasing `W` / `ArrowUp` stays in cruise smoothly, tapping `S` / `ArrowDown` brakes and immediately cancels Auto-Run, pressing `R` again toggles it off, and opening menus, derezzing, or respawning cancels it automatically.',
      'Accidental-Trigger-Proof Safe Respawn on `[F11]`: moved manual Safe Respawn / Recompile to Safe Anchor off `R` onto `F11` (blocking browser fullscreen toggle while playing in Normal and Sandbox modes, and remaining disabled in Rogue Ironman and while eliminated in Stock Tournament).',
      'System Menu Fallback & Updated Field Manual: added a `SAFE RESPAWN [F11]` action inside `SYSTEM SETTINGS` → `SYSTEM` (shown during active Normal/Sandbox runs as a one-click fallback) and updated Field Manual Chapter 01 controls and keybind hints.',
    ],
  },
  {
    version: '0.050',
    title: 'Real AI Pilot Derezzing, Shatter Explosions, Home-Base Respawns & Crisp Target Health Bars',
    date: '2026-12-04',
    highlights: [
      'Real AI Pilot Derezzing in Every Mode: fixed an issue where rival AI pilots in Normal and open-world modes stayed alive at 0 HP or silently refilled in-place — downed AI pilots now genuinely explode in faction-colored vector shards, vanish immediately from the 3D scene and targeting radar, drop collectible Quanta shards when you score the kill, and respawn back at their faction home base (or furthest safe arena spawn in competitive modes) after a real respawn timer.',
      'True Harmonic Shield & Hull Tracking for AI Pilots: AI pilots now track authoritative Harmonic Shield absorption and hull integrity, enabling damaged flag carriers to defensively morph into Siege Monolith under heavy fire and ensuring eliminated Stock Tournament AI contenders remain permanently out of the match at 0 lives.',
      'Crisp Live Target Health Bars: fixed fractional sub-1% health bars rounding down to an empty 0% bar while a target is still alive, and eliminated 1-frame target-bar lag so every hit and kill updates the lock bracket immediately on the same frame.',
    ],
  },
  {
    version: '0.049',
    title: 'Faction-Distinct Tier 3 Salvo Audio, Full [Q] Ability Sound Design & Clean Modal Transitions',
    date: '2026-12-04',
    highlights: [
      'Punchy, Faction-Distinct Tier 3 Salvo Audio: rebuilt Delta Wing weapon firing audio so every faction hits with unmistakable presence above engines and soundtrack — Reclaimers `Slag Gunship` launches triple-staggered heavy blast rockets with deep sub-bass thump and whoosh tails, Weavers `Zephyr Kite` rips rapid crystalline prism darts with wind-shear hiss, Architects `Orthogon Hawk` snaps electromagnetic rail-pod discharges, and Archivists `Solaris Seraph` fires resonant golden fifth-interval plasma salvos.',
      'Dedicated Audio for All 16 `[Q]` Signature Abilities & Combat Mix Polish: gave every vehicle\'s `[Q]` signature ability its own crisp, punchy sound cue (including `Flak Airburst Barrage`, `Lancet Fan Barrage`, `Multi-Lock Matrix`, `Overpressure Nova`, `Molten Vent`, `Phase Slip-Dash`, and `Harmonic Surge`), boosted `Hover-Prism` Beam Cutter hum and target sizzle, opened up `Siege Monolith` seismic shockwave cracks, and tuned hit confirmations, `Energy Bolt` punches, and Relay Gate warnings so every weapon tier reads cleanly in combat.',
      'Instant Clean Modal Transitions: fixed closed modal backdrops lingering briefly during transitions so opening `SYSTEM SETTINGS` immediately clears `WHAT\'S NEW` with zero stacking or ghost overlap.',
    ],
  },
  {
    version: '0.048',
    title: 'Approachable Start Screen & Progressive-Disclosure Modals (Tabbed Settings, War Room Drawer, 3-Tab Hangar & Map Filters)',
    date: '2026-12-04',
    highlights: [
      'Cleaner, Approachable Start Screen: elevated `PLAY · NORMAL` as a clear primary action above calm `SANDBOX` and `ROGUE` options, replaced cryptic abbreviations with full readable names (`Weavers`, `Architects`, `Reclaimers`, `Archivists` and `Zen` through `Apex`), streamlined the Faction Card to its pitch, fleet strip, and coalition allies/enemies, and removed the duplicate `3D VIEW` button so one crisp `3D HANGAR` button opens the showroom.',
      '4-Tab System Settings: organized Settings into `GAMEPLAY`, `HUD & CAMERA`, `AUDIO`, and `SYSTEM` tabs so difficulty, allegiance, HUD density presets, audio sliders + 1-click Mute, and Quick Access links (`3D Hangar`, `Field Guide`, `Saves`, `Release Notes`) are each 1 click away with zero mega-scroll.',
      'Coalition War Room Quick-Launch & Collapsible Rules Drawer: kept the 2-column `HARMONIC PACT` vs `IRON CONCORD` roster, Mode selector, and prominent `LAUNCH` CTA front-and-center while tucking Arena Size, Target, Diplomacy, Unlocks, and AI settings inside a collapsible `CUSTOMIZE RULES` drawer with a live 1-line summary chip.',
      '3-Tab 3D Vehicle Hangar & Filtered Tactical World Map: split the Hangar inspector into `OVERVIEW` (weapon, `[Q]` Signature Ability, and 4 rating bars), `TECH SPECS`, and `DOCTRINE` tabs with dev telemetry tucked away; added clickable open-world Map Layer Filter chips (`OBJECTIVES`, `RELICS`, `PILOTS`, `GATES` off by default to remove gate clutter, `TERRAIN`), a clean single-row filter-aware legend, pilot label de-confliction, and cleaner player-facing Release Notes.',
    ],
  },
  {
    version: '0.047',
    title: 'Calm Gameplay HUD, Progressive Disclosure & HUD Density Presets (Minimal · Standard · Tactical)',
    date: '2026-12-04',
    highlights: [
      'Calm Live Gameplay HUD & 4-Button Top Nav: decluttered the top-left status pill to show just Mode, Quanta, and Sovereign Cores (hidden in Competitive Arenas), removed duplicate Quanta from the Faction Standing panel and clipped keybind text from the bottom Morph bar, defaulted bottom-left keybind hints to OFF (toggleable in Settings), and collapsed the 8-button top-right bar to 4 crisp actions (`MAP [M]`, `MODS [B]`, `NET [P]`, `MENU [ESC]`) while keeping every hotkey (`I`, `H`, `K`, `P`, `B`, `M`, `ESC`) active and adding Quick Access links (`3D Hangar`, `Field Guide`, `Saves`, `What\'s New`) inside Pause/Settings.',
      '3-Preset HUD Density System (`MINIMAL` | `STANDARD` | `TACTICAL`): added a persisted HUD Density selector in Settings (`HUD & Camera`). `Standard` (default) auto-hides the Faction Standing panel until standing changes, a perk unlocks, or you hold `Tab`/open the World Map (`4.5s` peek) and hides locked Overclock placeholders in the Boost Dock; `Tactical` restores full permanent cockpit panels; `Minimal` strips all peripheral chrome down to the central Speed/Energy arc, brief zone transitions, and Integrity when damaged; and pure Competitive Arenas (`CTF` & `Stock Tournament`) always suppress open-world Faction, Signal, and Cores panels.',
      'Zero Stacking Collisions, Central Arc Safe Zone & Copy/Contrast Fixes: auto-hid the onboarding `GUIDE` strip whenever Match Briefings, Sovereign Boss Bars, or Celebration/Status Banners are active; pushed 3D floating pilot nameplates & world markers clear of the central Speed/Energy arc; removed duplicate `BOOST` buttons on Tablet Touch controls; boosted Capture the Flag & Stock Tournament zone banner readability on a high-contrast dark pill; updated Field Manual Chapter 1 (`Q` Signature Ability, `TAB / SHIFT+TAB` Target Lock); and updated the Title Screen to advertise all `4 Match Modes`.',
    ],
  },
  {
    version: '0.046',
    title: 'Single Canonical Diplomacy & Friendly-Fire Protection Seam (Rule-Aware NPCs & Zero Duplicate Mirrors)',
    date: '2026-12-03',
    highlights: [
      'Single Canonical Diplomacy & Protection Controller (`src/factions/diplomacy.ts`, `src/factions/index.ts`, `src/net/matchModes.ts`, `src/net/protocol.ts`, `AGENTS.md`): introduced `FactionDiplomacyController` / `FactionDiplomacyView` as the sole zero-allocation runtime owner for player allegiance, `combatRule` (`coalition_pvp` | `coop_alliance` | `free_for_all`), `isPlayerProtectedFaction` (never protecting neutral `peacekeeper`), `areFactionsAllied`, `areFactionsHostile`, and `getProtectedFactionsSnapshot`, unifying `areFactionsHostileUnderRule` and `getProtectedFactionsForRule` across multiplayer and world subsystems.',
      'Eliminated Duplicate Mutable `protectedFactions` Mirrors (`src/actors/actorSystem.ts`, `src/destruction/destructionSystem.ts`, `src/main.ts`): removed `private readonly protectedFactions = new Set<FactionId>()` from both `ActorSystem` and `DestructionSystem` (plus `ActorSystem.playerAllegiance`), injected the shared `factionDiplomacy` instance into both systems from `src/main.ts`, and eliminated all dual-syncing across `applySettings`, `syncDiplomacyProtectionToWorld`, `startMode`, and diegetic zone banners.',
      'Rule-Aware NPC Diplomacy & Architectural Guards (`src/actors/actorSystem.ts`, `tests/worldLaws.test.ts`, `tests/diplomacySeam.test.ts`): routed Harvester targeting (including live target drop on mid-match rule switch), Harvester handoff & Builder blueprint streams, inter-faction skirmish targeting/bolts, and Relay Gate hostile dispatches through `this.diplomacy`, backed by a static World-Law guard forbidding duplicate `protectedFactions` `Set` mirrors and full unit regression coverage.',
    ],
  },
  {
    version: '0.045',
    title: 'Relay Gate Faction Ownership by Construction & Coalition Purity Across Harvesters, Builders & Data Streams',
    date: '2026-12-03',
    highlights: [
      'Compile-Time Relay Gate Faction Ownership (`src/actors/actorSystem.ts`, `AGENTS.md`, `tests/worldLaws.test.ts`): removed `dispatchFactionId` from `RelayGateRuntimeState` and removed the separate `factionId` parameter from `beginGateDispatch(gate, role, durationSec)` so every Relay Gate can ONLY ever dispatch units matching `gate.factionId` — eliminating friendly Weavers gates spawning Reclaimers Harvesters or enemy Builders, surfacing all 4 unique faction Harvester silhouettes, distributing utility dispatches cleanly across nearby idle live gates (`pickNearestLiveUtilityGate`), and syncing `existing.factionId = snap.factionId` in `syncRelayGates`.',
      'Immutable Live Actor Factions & Native Space Reuse (`src/actors/actorSystem.ts`): marked `ActorEntity.factionId` `readonly`, deleted `setBuilderFaction`, removed mid-flight faction flipping from `pickBuilderParcel`, updated `spawnBuilderForParcel` to prefer live gate ownership matching the parcel without overriding gate factions, and aligned offline `tickAbstractSpaceReuse` / `tickDistantGrandPlans` to native sector faction ownership while preserving natural cross-faction grafting by genuine foreign Builders.',
      'Coalition Purity Across Harvester Targeting, Energy Handoffs, Blueprint Streams & Skirmish Bolts (`src/actors/actorSystem.ts`, `tests/relayGates.test.ts`): guarded `pickHarvesterTarget` and skirmish bolt collision with `isCoalitionAlly` so Harvesters never dismantle own-faction or Coalition Ally buildings, filtered `emitHarvesterHandoffStream` (Builders & Relay Gates) and `emitBuilderBlueprintStreams` peer handshakes strictly by `isCoalitionAlly` (preferring exact faction), and added comprehensive regression & World-Law guards across all 4 factions and all 6 dispatchable unit roles.',
    ],
  },
  {
    version: '0.044',
    title: 'Competitive Arena Polish — Spectator Orbit, Neutral Warden Hits, Unified Overhead Ceiling & Live CTF/Tournament Gate',
    date: '2026-12-03',
    highlights: [
      'Stock Tournament Elimination & Combat Lockout Fixes (`src/player/cycleController.ts`, `src/player/beamCutterSystem.ts`, `src/player/cameraRig.ts`, `src/main.ts`): added `cancelReassemblyForSpectator()` so eliminated (`0`-lives) pilots never get stuck on `RECOMPILING PROGRAM · 0%` while keeping the `MatchHud` scoreboard, `✕ ELIMINATED · SPECTATOR ORBIT` banner, and Victory Card 100% visible; gated all weapons (`tryFireActiveWeapon`, continuous `BeamCutterSystem`), `[Q]` abilities, morphs, and utility inputs behind `isLocalCombatActionAllowed()`; and upgraded spectator orbit via `resolveSpectatorOrbitCameraPose()` to skip eliminated contenders and raycast-clamp (`raycastSolidInto`) with a `2.5m` safety cushion so the camera never clips into pillars or walls.',
      'Neutral Peacekeeper Warden Neutrality, Unified Overhead Energy Ceiling & Tunnel-Free Spawns (`src/actors/actorSystem.ts`, `src/world/perimeterBarrier.ts`, `src/world/sectorManager.ts`, `src/world/entityMotion.ts`, `src/net/matchModes.ts`): ensured Neutral Peacekeepers & Competitive Wardens are strictly neutral to all 4 factions (never rejected as Harmonic Pact friendly fire, cleanly registering hits + `onWardenProvoked` Warden Bounty Lock); unified visual & physical competitive arena overhead ceiling altitude (`computeArenaCeilingWorldY`) with high-contrast `NormalBlending` crimson-magenta + white-hot diamond intersection rails readable against bright daylight skies (`4` canonical shaders, `0` runtime compiles); and rejected mountain tunnel bores in `resolveFurthestSafeArenaSpawn`, CTF stands, and initial player/AI arena staging.',
      'Razor-Clean Competitive HUD, Non-Overlapping Markers, Tactical Arena Map & Permanent Scenario 8 (`src/ui/hud.ts`, `src/ui/matchHud.ts`, `src/ui/worldMapModal.ts`, `src/ui/worldMapData.ts`, `scripts/playtest-session.py`): suppressed open-world Sovereign/Vault/POI markers, `GUIDE` prompts, and `CORES 0/4` inside CTF & Stock Tournament (restoring cleanly in open world); suppressed redundant on-screen `CONTENDER` waypoints and vertically offset objective tags away from locked target brackets; upgraded Tactical Arena Map with un-truncated competitive headers and `Arena Border / Flag Stand / Neutral Warden` legends; and permanently added live real-input Scenario 8 (CTF + Stock Tournament) to Gate 4.',
    ],
  },
  {
    version: '0.043',
    title: 'Competitive Arena Modes (Capture the Flag & Limited-Lives Tournament), Dynamic Arena Barrier & Neutral Warden Retaliation',
    date: '2026-12-03',
    highlights: [
      'Capture the Flag & Limited-Lives Tournament (`src/net/matchModes.ts`, `src/net/protocol.ts`, `src/net/matchModeVisuals.ts`, `src/actors/aiPilotSystem.ts`): added `capture_the_flag` (symmetrical hardlight flag stands, opponents-only pickup with NO friendly put-back, `-40%` heavy flag speed penalty & `30m` AGL flyer altitude cap for both human & AI carriers, live ground drops on death/disconnect, zero-deadlock scoring to `3`/`5` captures) and `stock_tournament` (`3`/`5`/`7` lives per pilot in both Free-For-All and 2v2 Coalition Teams, elimination banner + spectator orbit view), alongside `Grid War` and `Citadel Assault` — all 4 modes support 100% AI-replaceable slots with 5-tier host-selectable `aiDifficulty` (`ZEN`..`APEX`).',
      'Dynamic Shrunk Perimeter Barrier, Overhead Arena Ceiling & Ground Anti-Air Camera (`src/world/perimeterBarrier.ts`, `src/world/sectorManager.ts`, `src/world/entityMotion.ts`, `src/player/cycleController.ts`, `src/player/cameraRig.ts`): parameterized `PerimeterBarrierSystem.setActiveHalfExtent` + `moveEntity`/`stepProjectile` to shrink flush to Small (`600m`), Medium (`1200m`), or Large (`2400m`) competitive arenas with a pre-allocated translucent ruby-crimson `65m` AGL Overhead Energy Ceiling (`4` canonical shaders, `0` runtime compiles), and raised ground vehicle (`cycle` & `siege_monolith`) upward look pitch to `+1.15 rad` (`+66°`, total clamp `+1.22 rad`) to eliminate anti-air blind cones.',
      'Pure Neutral Ground, Max-Min Furthest-Safe Respawns, Neutral Warden Retaliation & War Room/Map Overlays (`src/actors/actorSystem.ts`, `src/ui/multiplayerModal.ts`, `src/ui/matchHud.ts`, `src/ui/worldMapData.ts`): suppressed faction Relay Gate armies in competitive arenas, added `resolveFurthestSafeArenaSpawn` (`argmax min dist` + `2.5s` spawn shield canceling on fire), deployed `2`/`4`/`6` white-silver Neutral Peacekeeper Wardens that stay calm until any human or AI pilot triggers a `2+` kill Rampage or fires on a Warden (`18s` Warden Bounty Lock), upgraded `[P]` War Room & `MatchHud`, and rendered live shrunk arena bounds + flag stands/carriers on the Minimap & Tactical World Map.',
    ],
  },
  {
    version: '0.042',
    title: 'Unified 3D Camera-Direction Flight for All Hover & Delta-Wing Flyers',
    date: '2026-12-03',
    highlights: [
      'Intuitive 3D Camera-Direction Flight for All Slot `[2]` Hover Vehicles (`src/player/cycleController.ts`, `src/main.ts`): `Prism Glider`, `Lattice Lens`, `Crucible Skiff`, and `Sanctuary Vessel` now decompose `W`/`S` thrust smoothly along the active 3D camera forward vector (`cos(pitch)` horizontal, `sin(pitch)` vertical, with a `±0.03 rad` level deadzone), tilting the chassis nose into climbs and dives, holding altitude stably when `W`/`S` are released, preserving additive `Space`/`C` pure-vertical controls, and clamping safely against terrain cushions and tunnel ceilings.',
      'Synchronized Camera & Flight Pitch for All Slot `[3]` Delta-Wing Flyers (`src/player/cycleController.ts`, `src/player/cameraRig.ts`, `src/main.ts`): `Zephyr Kite`, `Orthogon Hawk`, `Slag Gunship`, and `Solaris Seraph` now align their 3D flight trajectory cleanly with active camera look pitch across RMB drag, pointer-lock, and touch drag without double-pitching or desync, while preserving `invertFlightPitch`, `Space`/`C` climb/dive trim, dive energy recovery, and the `150m` soft atmospheric ceiling.',
      'Flyer Camera Pitch Hold & Free-Look Separation (`src/player/cameraRig.ts`, `src/player/types.ts`, `tests/flyerCameraFlight.test.ts`): disabled pitch auto-recenter for flying/hovering forms so intentional climb/dive angles stay locked where aimed, widened symmetric pitch limits (`-0.68..+0.72 rad`), excluded temporary `Alt`/`MMB` free-look peeks from altering flight pitch, kept ground forms (`cycle`, `siege_monolith`) strictly grounded, and refreshed Slot `[2]`/`[3]` control hints.',
    ],
  },
  {
    version: '0.041',
    title: 'Coalition Multiplayer Overhaul — 2-Column Coalition War Room & 4 Host-Selectable Room Rules',
    date: '2026-12-03',
    highlights: [
      'Unified Coalition War Engine (`src/net/matchModes.ts`, `src/net/protocol.ts`, `src/net/session.ts`, `src/net/matchModeVisuals.ts`): retired the legacy Light-Run, Prism Crown, and 4-way FFA Faction War minigames in favor of a single canonical Coalition War seam supporting all 4 host-selectable room rules (`Campaign`: `Grid War` persistent 3.2 km open world vs `Citadel Assault` timed 3-phase match with periodic central Nexus Conduit Surges; `Diplomacy`: `Coalition PvP` with lethal enemy PvP & ally friendly-fire immunity, `Co-Op Alliance` vs boosted enemy fleets, or 4-way `Free-For-All`; `Unlocks`: `All Unlocked`, `Fast Match` War-Progress unlocks, or `Keep Save`; `AI Backfill`: `Auto-Balance`, `Full War` 3v3 AI, `Skirmish` 1 per faction, or `Humans Only`) seamlessly online or solo offline.',
      'Live Strategic World Objectives & Tactical Map Sync (`src/net/matchModes.ts`, `src/actors/aiPilotSystem.ts`, `src/ui/worldMapData.ts`, `src/ui/worldMapModal.ts`, `src/ui/minimap.ts`): all 16 canonical Border Checkpoints are now captureable and flippable (`36m` radius, contested pause, diff-guarded static atlas coloring), Relay Gates and Sovereign Citadels drive Coalition Dominance and Coalition Victory (with `Next Wave` / `Rematch`), autonomous AI commanders dynamically backfill missing factions evenly across both coalitions and pursue Nexus Surges & enemy checkpoints, and `MatchModeVisuals` renders canonical `tronRibbonEffect` Nexus Surge & Frontline Target beacons (`4` shaders, `0` runtime compiles).',
      '2-Column Coalition War Room Lobby & Frontline HUD (`src/ui/multiplayerModal.ts`, `src/ui/matchHud.ts`): redesigned `[P]` into a compact 2-column `HARMONIC PACT` vs `IRON CONCORD` War Room fitting cleanly at both `1280×720` and `1024×768` with instant clickable faction switching, embedded `◈ 3D HANGAR` shortcut, live human + AI roster chips, and 4 host-selectable rule strips (read-only for non-host guests); upgraded `MatchHud` into a crisp Coalition Frontline HUD with dominance tug-of-war bar, checkpoints/citadels counters, Nexus Surge progress, Fast-Match unlock meter, and Victory breakdown banner.',
    ],
  },
  {
    version: '0.040',
    title: '[Q] Signature Active Abilities for All 16 Vehicles & All-4-Slot Anti-Air & Aiming Overhaul',
    date: '2026-12-03',
    highlights: [
      '16 Unique `[Q]` Signature Active Abilities (`src/factions/factionVehicles.ts`, `src/player/vehicleAbilitySystem.ts`, `src/app/inputBindings.ts`): every faction vehicle across all 4 slots now carries its own tactical `[Q]` active ability owned by a single canonical `VehicleAbilitySystem` seam (pre-allocated pooled `tronRibbonEffect` FX & `ProjectileBody` projectiles before `pipeline.prewarm()` — `4` canonical shaders, `0` runtime compiles): Weavers (`Phase Slip-Dash`, `Refraction Decoy`, `Vector Snap-Boost`, `Lancet Fan Barrage`), Architects (`Tactical Lock-Pulse`, `Focal Overcharge`, `Multi-Lock Matrix`, `Hardlight Aegis Wall` blocking incoming hostile bolts while letting player fire pass through), Reclaimers (`Slag-Thruster Ram`, `Molten Vent`, `Flak Airburst Barrage` firing a 5-shell forward mid-air proximity flak spread with zero downward bombs, `Overpressure Nova`), and Archivists (`Harmonic Surge`, `Sanctuary Ward Dome` intercepting enemy bolts & regenerating shields, `Solar Disruptor Wave`, `Astrolabe Convergence`). Target lock clearing moves cleanly to `Shift+Tab` and `` ` ``.',
      'All-4-Slot Anti-Air & Aiming Overhaul (`src/player/cameraRig.ts`, `src/player/targetingSystem.ts`, `src/player/beamCutterSystem.ts`, `src/player/energyBoltSystem.ts`, `src/player/seismicCannonSystem.ts`, `src/player/formShared.ts`): leveled neutral 3P camera horizon pitch across all 4 slots (`~-0.8°..-1.3°`), widened upper reticle clamp (`+0.46`) and paused upward pitch auto-recenter when aiming up or locked/firing, enabled Hover Prism RMB vertical camera pitch, widened auto-lock (`24°` + `32°` airborne tolerance) and Delta multi-lock (`34°`) cones, wired live locked target tracking + faction splash (`Crucible Skiff 5.8m`, `Sanctuary Vessel 1.9m`) on Beam Cutter, predictive `computeInterceptPoint` lead on Delta Wing salvos (`predictive` vs `homing`) and Siege Monolith shells (with gravity-arc compensation), and a shared LOS-guarded mid-air proximity airburst/flak fuse for splash rockets and all Siege Monolith shells.',
      'Headless Balance Re-Verification & UI Surfacing (`src/factions/balanceSimulator.ts`, `src/ui/hud.ts`, `src/ui/vehicleHangarModal.ts`, `tests/vehicleAbilitiesAndAntiAir.test.ts`): modeled all 16 `[Q]` abilities directly in the deterministic Monte Carlo duel simulator passing all 4 balance gates across `3,640` battles (`48.1%–52.8%` overall, `42.9%–56.0%` per slot, `35.6%–64.4%` pairwise, `49.4% / 50.6%` 2v2 coalition), added a live clickable `[Q]` Ability Pill in the bottom HUD combat strip, and surfaced every vehicle’s `[Q]` Signature Ability card in the 3D Vehicle Hangar Showcase.',
    ],
  },
  {
    version: '0.039',
    title: 'Tactical World Map & Minimap 60 FPS Performance Overhaul',
    date: '2026-12-03',
    highlights: [
      'Lazy Static Analytical Highway & Viaduct Cache (`src/ui/worldMapData.ts`): eliminated ~75,000–327,000 per-frame `evalBaseTerrainHeight` calls on the Tactical World Map and ~30,000/frame on the Corner Minimap by lazily caching sampled highway corridor polylines and viaduct bridge flags at canonical `24m` resolution per `(seed, axis, corridor, chunk)` using single-pass `evaluateHighwayLateral` + `evaluateHighwayHeight`, plus precomputed octagon hub tables and cached player FOV radial `CanvasGradient`s.',
      'Offscreen Static Atlas Layer & 5-Bucket Batched Topography (`src/ui/worldMapModal.ts`, `src/ui/worldMapData.ts`, `src/ui/minimap.ts`): split `WorldMapModal` into a cached offscreen `staticCanvas` (quadrants, frontier cross, perimeter rim, single-path batched blueprint grid, Nexus ring, 16 checkpoints, explored sectors, topography, cached highways, and static landmarks — rebuilt only on pan/zoom/resize/store-version change) blitted beneath a lightweight dynamic overlay, and quantized `drawSectorTopography` elevation shading into ≤5 precomputed opacity buckets per sector (`0` per-cell string/tuple allocations; full `400`-sector `3.2 km × 3.2 km` atlas pass averages `~1.3 ms`).',
      'Zero Input/Layout Thrashing, 4Hz Diff-Guarded Store Sync & GPU Relief (`src/ui/worldMapModal.ts`, `src/ui/worldMapData.ts`, `src/main.ts`, `tests/worldMapPerf.test.ts`): replaced synchronous wheel/drag renders with RAF-paced dirty rendering, cached viewport metrics via `ResizeObserver` (`0` per-frame `getBoundingClientRect`), restricted throttled (`≤5 Hz`) dirty-checked hover tooltips to the cursor’s `3×3` sector neighborhood, disabled full-screen `backdrop-filter: blur(16px)` readback on `.glow-worldmap-panel`, added `WorldMapStore.version` & cached explored-sector iteration, skipped hidden Minimap rendering and throttled background 3D WebGL2 + bloom to `~3 Hz` in single-player while the World Map is open.',
    ],
  },
  {
    version: '0.038',
    title: 'Unmistakable Luminous World Perimeter Energy Barrier, Corner Containment Spires & Unified Physics Alignment',
    date: '2026-12-02',
    highlights: [
      'Multi-Layered Tron World Perimeter Energy Barrier (`src/world/perimeterBarrier.ts`): replaced the invisible world-edge pushback with a towering, unmistakable 4-sided containment energy wall spanning `-28m` below canyon valleys up to `+192m` past Delta-Wing flight altitude along all `12.8 km` of the `±1600m` Grid border — combining a 5-tier translucent laser crimson-magenta containment curtain, 8 white-hot horizontal laser rails, dense eye-level warning chevron X-lattices, monumental sky diamond cross-braces, vertical Rim Beacon phase columns, grounded obsidian-crimson emitter sills & cross-conduit girders, and 4 colossal Corner Containment Bastion Spires with quadrant faction couplers, all strictly on canonical `tronRibbonEffect` + `tronVectorSurface` shaders (`4` shaders, `0` runtime compiles).',
      'Dynamic Proximity Deflection Surge & Horizon Mist Fade: smoothly emerges from horizon fog inside `1040m` (clearly legible from `500m+` away while keeping central Nexus and Home Sanctuary vistas clean), and ignites a localized high-voltage hexagonal/chevron deflection ripple and electric repulsion core gliding directly abreast of the player within `140m` (strictly zero per-frame allocations).',
      'Exact Single-Source-of-Truth Physics Alignment (`GRID_PERIMETER_BARRIER_EXTENT`, `src/world/entityMotion.ts`, `src/world/sectorManager.ts`, `src/main.ts`, `tests/perimeterBarrier.test.ts`): unified player perimeter clamping (`FORM_COLLISION_RADIUS + 0.35m`), `moveEntity` mob/AI/shard clamping, `stepProjectile` bolt/shell impact planes, and all Perimeter Rim Beacons flush onto `±1600m` so vehicles, mobs, and projectiles meet the luminous barrier cleanly with zero invisible-wall gap.',
    ],
  },
  {
    version: '0.037',
    title: 'Canonical Entity Motion (`moveEntity`), Unified Projectile Stepping (`stepProjectile`), Zero Wall-Clipping Across All Mobs & World Laws Guards',
    date: '2026-12-02',
    highlights: [
      'Single Canonical `moveEntity(...)` & `WorldBody` (`src/world/entityMotion.ts`, `src/world/sectorManager.ts`, `src/world/meshWallCollider.ts`, `src/world/architecture/mountainTunnel.ts`): centralized ALL non-player 3D solid-world locomotion behind one zero-allocation sweep-and-slide gateway (two-sided wall/ceiling/roof/mountain-shell ray sweep + horizontal hull push-out with zero-crossing guard + ceiling/floor clamps + final full-pad zero-crossing barrier + selective `ignoreSourceId` for home Relay Gate emergence). Sealed every moving entity class — utility `harvester` & `builder` drones, Neutral `peacekeeper` sentinels, hostile `enforcer`/`interceptor`/`aegis_bastion`/`null_reaper` (including stunned drift & kinetic knockback), all 4 `AiPilotSystem` vehicle forms, `QuantaSystem` shards (plus LOS-gated magnet pull), `DestructionSystem` tumbling debris, and `CourierPacketFx` companion orbs — rooted interior tunnel liner walls deep into bedrock (`-8.0m` below road deck) so ground movers cannot slip underneath tunnel liners, and tightened `isPointInsideTunnelBore()` so outside pilots never snap into tunnels.',
      'Single Canonical `stepProjectile(...)` & `ProjectileBody` (`src/world/entityMotion.ts`, `src/actors/actorSystem.ts`, `src/player/energyBoltSystem.ts`, `src/player/seismicCannonSystem.ts`): unified projectile world-collision stepping across hostile NPC bolts, Peacekeeper bolts, player Energy Bolts, and Seismic Cannon shells behind one zero-allocation `stepProjectile(...)` + `testProjectileSegmentTarget(...)` contract, tightened `hasLineOfSight` start offset (`0.05m`), and guarded Interceptor wingtip bolt origins against curved-wall poke-through.',
      'By-Construction World Laws Enforcement (`AGENTS.md`, `tests/worldLaws.test.ts`, `tests/mobWallCollision.test.ts`): compile-time encapsulated actor/bolt/shell/quanta spatial positions behind `WorldBody`/`ProjectileBody` (`readonly position: ReadonlyVec3`) with canonical pointer comments, documented Glow’s canonical entrypoints in `AGENTS.md`, and added static architectural guard tests plus end-to-end zero-clipping regression coverage across every moving entity type.',
    ],
  },
  {
    version: '0.036',
    title: 'Faction-Aware Title Start & Save Resume, Strict Single-Vehicle Visibility, and Live HUD Weapon Readout Sync',
    date: '2026-12-02',
    highlights: [
      'Faction-Aware Start Screen Resume (`src/persistence/saveStore.ts`, `src/main.ts`): fixed a critical bug where clicking `NORMAL` or `ROGUE` after choosing a new faction on the Start Screen, in the 3D Vehicle Hangar (`★ DECLARE ALLEGIANCE`), or in Settings silently auto-resumed an older autosave/manual save and overwrote the chosen faction & vehicle back to the old save’s faction. Starting with a newly chosen faction now launches a fresh run in that faction’s home biome and unique 3D starter vehicle (`Silkblade Runner`, `Vector Strider`, `Forge Ram`, or `Astrolabe Chariot`) while keeping previous saves safe in `SAVES`.',
      'Live Faction-Aware Title Mode Badges (`src/ui/hud.ts`): switching Allegiance pills on the Start Screen (or declaring Allegiance in the 3D Hangar / Settings) now immediately updates the `NORMAL` and `ROGUE` buttons between `CONTINUE ◇ WVR: <save>` (when the latest save matches the selected faction) and `NEW RUN · ▲ REC` (showing the new faction’s starter vehicle name and noting that the prior save stays preserved in `SAVES`).',
      'Live HUD Form Strip Weapon Sync & Strict Single-Visual Guard (`src/ui/hud.ts`, `src/main.ts`, `tests/factionStartVehicle.test.ts`): fixed a HUD cache-signature bug in `GlowHud.renderFormStrip()` that left the bottom HUD weapon readout stuck on Weavers’ `SILK PULSE BOLT` after switching factions, hardened `applyPlayerFactionVehicles()` to hide all non-active faction visuals across all 4 factions, and added Vitest + live Playwright regression checks.',
    ],
  },
  {
    version: '0.035',
    title: 'All-Solid World Projectile Collision, Tunnel & Roof Occlusion, and Wall-Safe NPC Steering',
    date: '2026-12-02',
    highlights: [
      'Full-Solid Triangle Raycasting (`src/world/meshWallCollider.ts`): upgraded `MeshWallCollider` to index upward-facing roofs, decks, bridges, highway slabs, mountain crests, and terrain (`ny >= 0.70`) alongside walls (`-0.45 < ny < 0.70`) and ceilings/undersides (`ny <= -0.45`), and upgraded `raycast()` + zero-allocation `raycastDistance()` to traverse all three buckets two-sidedly so every ray and projectile hits every solid surface in the world from any angle.',
      'Unified Multi-Sector `hasLineOfSight` & Player/AI Weapon Seals (`src/world/sectorManager.ts`, `src/actors/aiPilotSystem.ts`, `src/main.ts`, `src/player/energyBoltSystem.ts`): added allocation-free `SectorManager.hasLineOfSight()` spanning all overlapping active sectors across walls, tunnel ceilings, flat roofs, destructibles, and a fine ~6m analytical terrain-ridge march (removing the old `dist <= 3.0` / `dist - 3.5` blind spots), wired `AiPilotSystem` siege/combat LOS with self-target `ignoreSourceId`, fixed short-step terrain marches in `SectorManager.raycast()`, and passed multi-level `referenceY` in `EnergyBoltSystem`.',
      'Hostile NPC & Peacekeeper LOS Gating, Bolt Impact Termination & Non-Clipping Steering (`src/actors/actorSystem.ts`, `tests/projectileAndLosOcclusion.test.ts`): gated all Enforcer, Interceptor, Aegis Bastion, Null-Reaper (including live telegraph cancellation when targets duck into cover), inter-faction skirmish, and Peacekeeper shots on unified LOS; added per-step solid-world + terrain collision and thin-wall reach-through guards to `updateHostileBolts` & `updatePeacekeeperBolts`; and sealed hostile mob movement in `steerToward` with horizontal wall push-out, ceiling/terrain clamps, and a final two-sided tangent-sliding segment barrier.',
    ],
  },
  {
    version: '0.034',
    title: 'In-Game Interactive 3D Vehicle Hangar, Synchronized 4-Faction Comparison & Direct Allegiance Switching',
    date: '2026-12-02',
    highlights: [
      'Interactive 3D Vehicle Hangar Modal (`src/ui/vehicleHangarModal.ts`, `[I]`): inspect all 16 real faction vehicle meshes directly at runtime from `buildFactionVehicleGeometry` & `buildFactionVehicleParts` on an isolated WebGL2 Tron Vector turntable (with ACES filmic shading, `aEdgeDist` clean quad-edge suppression, Holo Wireframe mode, glowing floor grid, live animated sub-parts, Test Siege Recoil on Siege Monoliths, drag/pinch orbit-zoom, and 2D Canvas fallback) while keeping Glow’s main `ShaderRegistry` untouched (`4` canonical shaders, `0` runtime compiles).',
      'Synchronized 2×2 Compare 4 Factions Mode & Balanced Telemetry Table: toggle into `Compare 4 Factions` to orbit all 4 factions’ `[1]`–`[4]` chassis side-by-side at equalized 3D scale via WebGL2 scissor viewports alongside a balanced telemetry comparison table with one-click `Inspect` jump into Showcase Mode.',
      'Start Screen, Pause Menu & Mid-Run Access + In-Hangar Allegiance Switching: added prominent `◈ 3D HANGAR` button in the Start Screen utility bar, compact `3D VIEW ↗` trigger on the Start Screen Faction Pitch header, `◈ 3D VEHICLE HANGAR [I]` inside the `ESC` Pause/Settings Menu, `3D [I]` on the top-right HUD, and a live `★ DECLARE ALLEGIANCE` button inside the Hangar (updating the Start Screen live 3D vehicle immediately, or showing `ALLEGIANCE LOCKED IN RUN` mid-run).',
    ],
  },
  {
    version: '0.033',
    title: 'StarCraft-Asymmetric 16-Vehicle Faction Fleets, 24 Faction NPC Silhouettes, Harmonic Shields, Balance Simulator & Title Pitch Cards',
    date: '2026-12-02',
    highlights: [
      '16 StarCraft-Distinct Player Vehicles & Zero-Compile Live Switching (`src/factions/factionVehicles.ts`, `src/player/factionVehicleVisuals.ts`): built 4 completely distinct faction fleets (Weavers origami crystal skiffs `Silkblade Runner` / `Prism Glider` / `Zephyr Kite` / `Spire Weaver`, Architects hollow brutalist megacubes `Vector Strider` / `Lattice Lens` / `Orthogon Hawk` / `Monolith Cube`, Reclaimers sloped-armor foundry rigs `Forge Ram` / `Crucible Skiff` / `Slag Gunship` / `Foundry Dreadnought`, and Archivists astrolabe sanctuary vessels `Astrolabe Chariot` / `Sanctuary Vessel` / `Solaris Seraph` / `Vault Sovereign`), all pre-warmed on the exact 4 canonical shaders with 0 runtime compiles so switching allegiance on the Start Screen or Settings swaps the live 3D vehicle instantaneously.',
      'Asymmetric Handling, Weapons, Regenerating Harmonic Shields & 24 Faction NPC Combat Profiles: wired faction vehicle speeds, turn rates, armor mitigation, regenerating Harmonic Shields, Architects sustained-lock Beam Ramp (`1.84×`) & extended standoff lock-on range (`1.36×`), Reclaimers native Twin-Slug autocannon & explosive splash blasts, Weavers rapid-cycling darts, and Archivist deep regenerating ward shields across player combat (`CycleController`, `EnergyBoltSystem`, `BeamCutterSystem`, `SeismicCannonSystem`, `TargetingSystem`), prewarmed faction-accurate `RemotePlayerManager` & `AiPilotSystem` pilots, and all 24 faction NPC fleet units (`ActorSystem`).',
      'Headless 3,640-Battle Balance Simulator & Faction Pitch UI (`npm run balance:sim`, `src/ui/hud.ts`, `src/ui/settingsModal.ts`, `src/ui/fieldGuideModal.ts`): verified faction win-rate balance across all 16 player vehicles and 24 NPC units via deterministic headless Monte Carlo duels (`scripts/run-balance-sim.ts`), and added Start Screen Faction Pitch & 4-Vehicle Roster Cards, Settings faction dossiers, and the Field Guide Fleet Matrix alongside faction-coded Blueprint Vaults and Relay Gates.',
    ],
  },
  {
    version: '0.032',
    title: 'Bounded 3.2 km Checkerboard Grid, Central Neutral Nexus & Peacekeepers, Fortified Borders & Permanent 2v2 Coalition War',
    date: '2026-12-02',
    highlights: [
      'Bounded 3.2 km × 3.2 km Checkerboard Grid & Stark Neutral Corridors (`src/world/gridGeography.ts`): locked the 4 factions into symmetric checkerboard quadrants (`NW` Origami Reach / Weavers `◇ #2ee6ff`, `NE` The Lattice / Architects `▣ #9b6bff`, `SW` Overclock Forge / Reclaimers `▲ #ff5a2a`, `SE` Alabaster Archive / Archivists `◎ #f5d061`) separated by a `190 m` Neutral Frontier cross and bounded by a glowing `±1,600 m` Perimeter Rim with smooth inward turnback, anchoring every faction’s Home Sanctuary cleanly at `(±480, ±480)` facing the Central Neutral Nexus.',
      'Central Neutral Nexus Sanctuary, White-Silver Peacekeepers & 16 Fortified Border Checkpoints: mounted the gleaming Central Neutral Nexus Cathedral at `(0, 0)` patrolled by 4 cardinal white-silver Peacekeeper sentinels that actively intercept hostile intruders within `235 m` and enforce a `12 s` cease-fire rule inside the `200 m` Neutral Hub without altering standings or Grid Heat; fortified all 4 faction frontiers with 16 drive-through Border Checkpoints, 72 Perimeter Beacon Pylons, and 12 unmistakable faction-distinct architectural landmarks (Origami fins, Architect megacubes, Reclaimer sloped armored bunkers with twin smokestacks, Archivist fluted obelisks and astrolabe domes) — all on the exact 4 canonical shaders with 0 runtime compiles.',
      'Permanent 2v2 Coalition War, Ally Friendly-Fire Shield & Tactical Map Overhaul (`src/factions/coalitions.ts`): locked permanent 2v2 coalitions (`Harmonic Pact`: Weavers + Archivists vs `Iron Concord`: Architects + Reclaimers) with full friendly-fire protection and safe-haven immunity across both Home Faction and Coalition Ally, run-locked Allegiance in Normal/Rogue settings (unlocked on Title Screen & Sandbox), a compact Title Screen diplomacy preview, diegetic territory/border-crossing HUD banners, and a checkerboard World Map displaying the red `3.2 km` Perimeter Rim, Neutral Frontier cross, white-silver Nexus ring, and all 16 Border Checkpoints.',
    ],
  },
  {
    version: '0.031',
    title: 'Faction Home-Territory Spawning & Guaranteed Peaceful Game Start',
    date: '2026-12-02',
    highlights: [
      'Declared Faction Home-Territory Spawning (`resolveFactionHomeSpawn`): starting a fresh run now spawns you directly inside your declared faction’s home biome — The Weavers at the classic scenic Origami Reach highway, The Architects in The Lattice, The Reclaimers in Overclock Forge, and The Archivists in Alabaster Archive — on a solid, non-chasm, non-tunnel highway deck safely clear of every Sovereign Core (`>= 185m`), while also anchoring Safe Respawn’s Home Hub fallback to your declared faction.',
      'Guaranteed Peaceful Start & Home-Territory Protection: fresh runs and loaded saves now explicitly sync allegiance across `FactionSystem`, `DestructionSystem`, and `ActorSystem`, purge any hostiles and in-flight bolts within `180m`, reset Grid Heat to `0`, restage fresh AI pilots cleanly (with an explicit `free_roam` non-PvP human-safety guard), block rival border Relay Gates from dispatching hostile waves into your peaceful home territory at `HEAT 0`, and grant a quiet `5.0s` arrival grace window that suppresses hostile fire without cluttering the HUD.',
      '4-Faction Regression & Live Playwright Verification: added `tests/factionSpawns.test.ts` validating deterministic home-biome spawns across 5 seeds and zero damage/hostiles across all 4 factions, plus a live 4-faction Playwright start check in `scripts/playtest-session.py` asserting exact faction-biome placement, `0` nearby hostiles, `0` hostile bolts, and full integrity after live stepping (exact 4 canonical shaders, 0 runtime compiles).',
    ],
  },
  {
    version: '0.030',
    title: '5-Tier Difficulty, Declarable Faction Allegiance Friendly-Fire Guard & Safe Respawn Sanctuary',
    date: '2026-12-02',
    highlights: [
      '5-Tier Difficulty System (`ZEN · STANDARD · VETERAN · OVERCLOCK · APEX`): dynamically scales incoming damage (`0.45×–2.25×`), hostile HP (`0.7×–1.8×`), enemy fire rate & predictive lead-aim, Grid Heat escalation/cooling, hostile caps, Sovereign Core raid HP & sweep speed, fall damage, and earned Quanta rewards (`+25%` on ZEN, `+15%/+35%/+60%` on VET/OC/APEX) — selectable live on the Title Screen Run Setup Strip or in System Settings (`ESC`) and persisted in both `SettingsStore` and `SaveSlotStore` slots.',
      'Declarable Faction Allegiance & Strict Friendly-Fire Prevention: pledge allegiance to The Weavers (default), The Architects, The Reclaimers, or The Archivists directly from the Title Screen or Settings (highlighted with a `★` badge on the top-left Factions HUD and synced into Faction War); allied actors, structures, and Relay Gates take `0` damage, `0` stun, `0` aggro, `0` Grid Heat, and `0` standing loss from player weapons (bolts, Beam Cutter, Shatter Salvo, Seismic blast, Hard-Light Wake, Light-Ribbon Trap), are automatically excluded from target lock-on, and never attack or dispatch against you — while Blueprint Vaults remain breachable so form unlocks can never soft-lock.',
      'Safe Respawn Sanctuary & 5s Post-Respawn Protection: Normal Base Reassembly, Sandbox respawn, and `[R]` manual Respawn now pick a genuinely hostile-free allied/neutral Relay Gate (`120m` clear) or fall back cleanly to `SPAWN HUB`, immediately purge all hostiles & in-flight bolts within `150m`, reset Grid Heat to `0` (`CLEAR`), and grant a `5.0s` `◈ SANCTUARY SAFE` grace window that suppresses hostile fire and incoming combat damage until it expires or you voluntarily fire a weapon (exact 4 canonical shaders, 0 runtime compiles).',
    ],
  },
  {
    version: '0.029',
    title: 'Strict Player-Only Reward Attribution — Zero Free AI/Background Rewards',
    date: '2026-12-02',
    highlights: [
      'End-to-End `DamageSource` Attribution (`player | ai | skirmish | remote | environment`): plumbed explicit source tagging through `DestructionSystem.applyHit`, `ActorSystem.damageActor`, `stunActor`, Harvester cutting beams, AI pilot sieges, inter-faction border skirmishes, and remote co-op delta/hit replay so background world activity stays visually alive without ever crediting the local player.',
      'Zero Free Standing, Quanta, Heat, Signals, Toasts, or Allied Form Unlocks: autonomous background Builders and Grand Plan expansions now build silently with `0` free standing and `0` proximity Quanta/banners unless the player explicitly overcharged that Builder with `[E]` (`assistedByPlayer`); Harvesters skip Relay Gates and Blueprint Vaults and never escalate player Grid Heat or drop free Quanta; inter-faction skirmish kills emit `byPlayer: false` with zero drops, zero Grid Heat, and zero kill toasts; and `FactionSignalSystem` expires cleanly rather than awarding free completions on non-player target loss.',
      'Regression Unit Suite & Live Idle-Player Verification: added `tests/playerAttribution.test.ts` covering skirmish kills, AI/remote destruction, autonomous vs overcharged Builders, and signal attribution, plus a 14-second live idle-player check in `scripts/playtest-session.py` asserting `0` Quanta, `0` standing changes, `0` form unlocks, `0` Grid Heat, `0` celebration banners, and `0` reward toasts while the live world ticks.',
    ],
  },
  {
    version: '0.028',
    title: 'Autonomous Live Real-Input Playwright Playtest Suite & Final HUD/State Polish Pass',
    date: '2026-12-01',
    highlights: [
      'End-to-End Live Real-Input Playwright Playtest Harness (`scripts/playtest-session.py`): exercises Glow like a human pilot using genuine clicks, keyboard holds, mouse wheel zoom, and LMB/RMB drags across 6 full gameplay scenarios — Title Screen audio/vista hygiene & high-speed driving/boosting (`118 m/s`), live combat with Light-Ribbon Trap, `[V]` Overdrive Surge & `[G]` Field Repair, all 4 Morph Forms (Hover-Prism live beam, Delta Wing `W/S` throttle/brake + `Space/C` pitch + `Shift` Afterburner `110 m/s`, Siege Monolith ballistic Seismic Cannon), full multi-phase Halo Ring Sovereign Core Raid & Liberation (`CORES 1/4`), real `[K]` Save/Load round-trip + single-slot Rogue Ironman permadeath wipe, and live `Faction War` match playtest with Normal autosave protection.',
      'Combat & HUD Readability Fixes Caught in Live Playtesting: expanded off-screen directional threat chevron orbit radius (`186px → 236px`) so threat indicators never overlap the Speed/Energy numeric readouts; widened top-center Onboarding Banner (`560px → 700px`) eliminating `...` ellipsis truncation on Chrome Mirror & Sync cues; cleared redundant world toasts when grand Sovereign Core Liberation banners display; and updated the bottom-left keybind bar to 2 clean balanced lines listing `[V] Overdrive`, `[G] Repair`, `[Z/X/B] Mods`, and `[K] Saves`.',
      'Viewport-Safe 3D Marker & Match Waypoint Clamping + Save/Load Timer Hygiene: padded `projectMatchObjectiveWaypoint` horizontal bounds (`82px → 122px`) with top-right Match Scoreboard zone clearance so off-screen `Faction War` / `Prism Crown` waypoints never clip or peek behind the scoreboard; clamped wide 3D proximity POI pills inward by their `halfW + 12px` so long Bore Tunnel/Centerpiece labels never clip off screen edges; and cleared transient Overdrive/Field Repair timers inside `UpgradeStore.restoreModeState` so timers never leak across Save/Load transitions (exact 4 canonical shaders, 0 runtime compiles).',
    ],
  },
  {
    version: '0.027',
    title: '4 Sovereign Citadel Core Raids, Quanta Overdrive Surge, Permanent Unlocks, Field Repair & Match Quanta Rewards',
    date: '2026-12-01',
    highlights: [
      '4 Multi-Phase Sovereign Core Raids & Grid Convergence Campaign (`SovereignCoreSystem`): anchored 4 colossal rotating Sovereign Cores (`Halo Ring Sovereign`, `Mirror Crater Sovereign`, `Hollow Citadel Sovereign`, `Forge Crucible Sovereign`) to Glow’s 4 Regional Centerpieces — each defended by 3 Resonance Shield Pylons with energy tethers (`+75 Q` & defender wave per destroyed pylon), shield-piercing mirror-bounced Beam Cutter bypass, telegraphed horizontal Sovereign Pulse Sweep attacks, a live top-center Sovereign Raid Boss Bar, compact `CORES 0/4` tracker, Tactical Map & Minimap icons, and `+250 Q` radiant Liberation Beacons culminating in Grid Convergence (exact 4 canonical shaders, 0 runtime compiles).',
      'Reworked Quanta Power Fantasy — Zero Passive Travel Drain & Permanent Unlocks: replaced passive `Q/s` reactor upkeep with permanent Quanta unlocks (`T1` free, `T2` `140 Q`, `T3` `300 Q`, Form Overclocks `180 Q` each, `0 Q` in Sandbox) that stay active forever across exploration and base reassembly, while Normal derezzing still clears carried unspent Quanta and triggers `4.5s` Base Reassembly.',
      'On-Demand `[V]` Overdrive Surge & `[G]` Field Repair: spend `80 Q` (or `0 Q` in Sandbox) to ignite `18s` of Overdrive Surge (`0` boost energy drain, `+35%` weapon damage, `+20%` top speed, instant energy refill, and a subtle golden-cyan edge aura), or press `[G]` / click `REPAIR` (`60 Q`, `8s` CD) for an instant `+45` Integrity surge — both clickable directly on the upgraded Boost Dock alongside `[Z]`/`[X]` Overclocks.',
      'Competitive Match Quanta Rewards & Full v2 Save Persistence: completing `Light-Run`, `Prism Crown`, or `Faction War` matches now awards bonus Quanta based on placement (`1st +180 Q`, `2nd +120 Q`, `3rd +80 Q`, `4th +50 Q`), and `SaveSlotStore` persists permanent Core Subroutine tiers, unlocked Overclocks, and liberated Sovereign Core IDs 1:1 with full backwards compatibility for existing saves.',
    ],
  },
  {
    version: '0.026',
    title: 'Multi-Archetype Combat Escalation, Grid Heat 0–4, Allied Faction Perks, Balanced Morph Forms & Light-Ribbon Trap',
    date: '2026-12-01',
    highlights: [
      '4 Distinct Combat Archetypes & Capped Predictive Lead-Aim: expanded autonomous faction defense beyond Enforcers with banking 3D aerial Interceptors, frontal-shielded Aegis Bastions (±55° 75% deflection with armor hit-confirm feedback — bypass via flanking or mirror-bounced Beam Cutter!), and laser-telegraphing Null-Reapers (1.15s crimson sightline with final 0.35s aim-freeze dodge window), plus live inter-faction skirmishes across rival territories.',
      'Grid Heat Escalation (Tiers 0–4) & Compact Threat Pill: raiding faction structures (+8), breaching Blueprint Vaults (+22), and derezzing faction actors (+14/+16) escalates Grid Heat from calm exploration (Tier 0, hidden HUD) through Alert, Pursuit, Lockdown, and pulsing crimson Apex Hunt (Tier 4) — cooled dynamically by silencing Relay Gates (-35) or disengaging (1.8× faster with Allied Archivists).',
      'Live Allied Faction Perks & Compact Faction Strip: reaching Allied (+35) standing now grants persistent active bonuses — Architects (-22% Beam energy drain), Weavers (+25% boost/energy regen), Reclaimers (+18% all weapon damage & -18% Seismic reload), and Archivists (+12% Vector Cycle top speed & 1.8× Heat cooling) — displayed cleanly on a 1-line emerald perks readout inside the Factions panel.',
      'Balanced Morph Forms, Spread Relic Discovery & Vector Cycle Light-Ribbon Trap: spread curated Relic Shrines across `(0,1)`, `(2,-2)`, and `(-3,1)` for rewarding exploration, tuned Delta Wing climb energy & `150m` ceiling dynamics, Siege `82/38` blast with `1.35s` reload, Hover-Prism `2.2×` mirror-bounced shield-piercing resonance, and upgraded Vector Cycle to `94 m/s` top speed with a `2.6s` energized Light-Ribbon Trap (`34 DMG` + `1.6s` stun) that zaps pursuing hostiles (exact 4 canonical shaders, 0 runtime compiles).',
    ],
  },
  {
    version: '0.025',
    title: 'Visual Depth & Biome Separation, Unobstructed Left-Rail Title Screen, HUD Zen, 2D Marker Repulsion & Flight Controls',
    date: '2026-12-01',
    highlights: [
      'Visual Depth, Distinct Biomes, Cathedral Ceilings & Hexagonal Celebration Lattice: added distance-aware wireframe attenuation (`uWireFadeStart`/`uWireFadeEnd`) in canonical `tronVectorSurface`, separated Origami Reach (glacier-teal/frost) from The Lattice (obsidian-violet/indigo) with stronger figure-ground contrast, enclosed indoor megastructures with dark-obsidian cathedral vault soffits, and upgraded unlock fanfares with a sharp hexagonal Tron wireframe celebration lattice (exact 4 canonical shaders, 0 runtime compiles).',
      'Unobstructed Left-Anchored Title Command Rail & HUD Zen: moved the Title Screen into a sleek translucent left rail leaving ~64% of the right 3D Halo Ring & Origami Peaks vista wide open, removed dev shader-prewarm telemetry from Title (kept in `[F3]`), compacted the top-right toolbar (`NET`, `GUIDE`, `MODS`, `MAP`, `NEW`, `SAVES`, `⚙`), prioritized `drive_boost` first in top-center onboarding, added outer-edge radial velocity streaks above `65 m/s`, filtered the `280m` Radar to high-signal threats & POIs, and hid desktop keycaps and duplicate Map controls cleanly when Tablet Touch mode is active.',
      '2D Screen-Space Marker Repulsion & Natural Flight/Camera Controls: wired `resolveMarkerRectCollisions` across AI/remote pilot nameplates, target brackets, match objective waypoints, and 3D proximity POI markers (with `118px` crosshair clearance) so labels never stack; upgraded Delta Wing to natural `W`/`S` throttle/brake + `Space`/`C` pitch with a new `INVERT FLIGHT PITCH` toggle in Settings, added `Alt`-drag free-look and `MMB` wheel-zoom guard, and eliminated Form Strip hint truncation.',
    ],
  },
  {
    version: '0.024',
    title: 'Architectural De-Monolith, Lazy-Loaded Debug Harness, Save/Input Controllers & Shared BaseModal',
    date: '2026-12-01',
    highlights: [
      'Lazy-Loaded Debug Harness (`src/app/debugHarness.ts`) & Leaner Production Bundle: extracted the entire ~2,100-line `window.__GLOW_DEBUG__` staging and telemetry suite behind a strongly typed `GlowDebugContext` and dynamic `import()` gated strictly to `DEV`, WebDriver, or `?debug` sessions — code-splitting it into a dedicated on-demand chunk out of the default player bundle.',
      'Modular Save, Input & World-Overlay Controllers (`src/app/saveController.ts`, `src/app/inputBindings.ts`, `src/app/poiHudCollector.ts`, `src/app/surfacePose.ts`): extracted save/load/autosave/milestone/exit orchestration, Blueprint Core recovery, keyboard/mouse/RMB-steering/MMB-free-look input bindings, POI HUD candidate collection, and safe surface pose snapping out of `src/main.ts` — slashing `src/main.ts` by ~3,000 lines with zero behavioral changes.',
      'Shared `BaseModal` & `BaseModalOverlay` (`src/ui/baseModal.ts`): consolidated `.gvec-backdrop` mounting, ARIA dialog attributes, visibility toggling, backdrop-click dismissal, close-button wiring, and action listeners across all 8 vector modals (`ChangelogModal`, `SettingsModal`, `SignalModal`, `UpgradeModal`, `WorldMapModal`, `FieldGuideModal`, `MultiplayerModal`, `SaveLoadModal`), reducing codebase clone clusters and repeated idioms while keeping all 4 canonical shaders, 0 runtime compiles, and all unit & visual gates green.',
    ],
  },
  {
    version: '0.023',
    title: 'Dynamic World Seeds, Dedicated Weapon & Beam Audio, Combat Hit-Markers, Per-Slot v2 Saves & Hardened AI/PvP Combat',
    date: '2026-12-01',
    highlights: [
      'Dynamic World Seeds (`SectorManager.setSeed`) & Save Lifecycle Integrity: `+ NEW RUN` in Normal/Rogue now rolls a fresh `10000..99999` world seed with subtle `SEED #XXXXX` save card tags, loading any save restores its exact `worldSeed` 1:1 with zero runtime shader compiles, `performAutosave()` refuses to overwrite Normal saves during competitive Match Modes or Multiplayer rooms, `DestructionSystem.reset()` clears transient debris/partial hits cleanly across transitions, and unclaimed breached Blueprint Vaults automatically re-spawn their Blueprint Core on reload.',
      'Dedicated Beam Cutter, Salvo, Seismic & Permadeath Web Audio + Isolated v2 Save Storage: added a continuous harmonic Hover-Prism Beam Cutter laser voice (with target sizzle and mirror-bounce crystalline lift), sub-bass Seismic Boom, staggered Delta Wing Shatter Salvo chirp bursts, Rogue Permadeath derezz collapse sweep, and crisp hit-confirm audio ticks — alongside `SaveSlotStore` v2 per-slot isolated storage (`glow.saves.index.v2` + `glow.saves.slot.<id>.v2`) with automatic v1 migration.',
      'HUD Energy Readout Fix, Crosshair Hit-Markers, Directional Damage Arc & Low-HP Vignette: decoupled `EnergyPool.isDepleted` from `isRegenPaused` so the HUD displays clean cyan `ENERGY` while recharging instead of a false `LOCKOUT` warning, and added 4-tick vector crosshair hit-markers (`normal`, `crit`, `kill`, `armor`), a directional crimson incoming-damage arc around the crosshair, and a subtle pulsing low-integrity screen vignette.',
      'Hardened AI Pilot LOS/Obstacles & Multiplayer PvP / Faction War / Prism Crown Sync: wired real terrain-and-wall `hasLineOfSight`, solid-building `resolveObstaclePush`, and AI Faction War siege damage onto live Relay Gates & structures; added host-side `pilot_hit` sender/range (`<= 120m`) & damage (`<= 120`) validation with real local integrity damage on PvP/Faction War hits; and replicated human `pledgedFactionId` and real scalar velocity `speed` for fair Faction War scoring and Prism Crown fast-carry bonuses.',
    ],
  },
  {
    version: '0.022',
    title: 'Strict Title Screen Melody-Only Audio Bus & Complete Elimination of Glassy Background SFX Leaks',
    date: '2026-12-01',
    highlights: [
      'Dedicated Gated Web Audio SFX Bus (`gameplaySfxGateGain`): routed every non-music Web Audio source — 4-form vehicle voice bank, rift thermal hum, all 8 preloaded SFX clips, and all 7 procedural Tron synths — strictly through `gameplaySfxGateGain → sfxMasterGain → masterGain`, initialized at `0.0` before any oscillator starts whenever `gameplaySfxMuted` is active and hard-zeroed immediately on Return to Title so zero glassy chime or synth tails can ever ring onto the Title Screen.',
      'Closed the Glassy `ui_chime` Leak & Live-World Title Callbacks: removed the `ui_chime` exemption in `AudioEngine.playSfx` while `gameplaySfxMuted` is true and guarded live Title Screen background callbacks (`onStructureBuilt`, `onGrandPlanProgress`, `onDataStreamEmit`, `onStanceChange`, `onQuantaCollect`, `onActorDestroyed`, `onGateDispatchStart`, `onStructureCollapse`, `onShardBurst`, and `quantaSystem.update`) so background Builder completions and world activity in the live 3D Title vista remain visually alive while emitting zero glassy chimes, toasts, or rewards.',
      'Volume Slider & Unlock Immunity on Title Screen: `applyVolumeState()` now strictly respects `gameplaySfxMuted`, guaranteeing that clicking the Title Screen (`audio.unlock()`) or adjusting the `FX VOLUME` / `MASTER VOLUME` sliders in Settings keeps the Web Audio SFX bus pinned at `0.0` while *Ares Pulse* streams cleanly — backed by new Vitest audio-graph regression tests and Playwright `gameplaySfxBusGain === 0` assertions (exact 4 canonical shaders, 0 runtime compiles).',
    ],
  },
  {
    version: '0.021',
    title: 'Named Save Slots, Periodic & Milestone Autosave, Single-Slot Rogue Ironman Persistence & Full World Snapshot Restore',
    date: '2026-11-30',
    highlights: [
      'Grid Archives Save & Load Vault (`SaveSlotStore` & `SaveLoadModal`, `[K]`): create up to 12 custom-named Normal saves alongside a dedicated live Normal autosave with instant overwrite, 2-click inline delete confirmation, and `+ NEW RUN` launch — accessible from the Title Screen (`◈ SAVES & LOAD`), top-right HUD (`◈ SAVES [K]`), System Settings footer (`SAVE / LOAD`), or `[K]` hotkey.',
      'Periodic, Milestone & Exit Autosave with Subtle HUD Pulse: automatically saves Normal runs every `45s` and Rogue Ironman runs every `30s`, immediately autosaves upon unlocking a Morph Form, claiming a Relic Shrine/Blueprint Vault, or silencing a Relay Gate, and persists cleanly on tab-hide, page unload, or Return to Title with a non-intrusive top-right `◈ AUTOSAVED` / `◈ IRONMAN AUTOSAVED` pulse.',
      'Strict Single-Slot Rogue Ironman Stakes: Rogue mode permits at most 1 active save at any time — performing a named manual Rogue save immediately removes any prior Rogue autosave, returning to Title right after a manual Rogue save preserves it untouched, loading a Rogue save consumes it immediately (delete-on-load), and derezzing wipes it permanently.',
      'Full 1:1 World & Progression Snapshot Restore (`SectorManager.unloadAll`): saving and loading captures and cleanly reconstructs player position, heading, active Morph Form, Integrity, Energy, Quanta balance & Core Subroutines/Overclocks, unlocked forms & claimed sites, 4-faction standings, explored Tactical Map sectors, run telemetry, and full `SectorDeltaLog` world mutations with zero ghost wreckage, exact 4 canonical shaders, and 0 runtime compiles.',
    ],
  },
  {
    version: '0.020',
    title: 'Full Global Right-Click Capture, Seamless RMB Steering Across HUD & Centered Bottom-Center Player Integrity Bar',
    date: '2026-11-30',
    highlights: [
      'Global Capture-Phase Right-Click & Middle-Click Suppression (`installGlobalMouseCapture`): installed window-level capture listeners (`contextmenu`, `auxclick`, `mousedown`) eliminating native browser context menus, middle-click autoscroll, and accidental focus rings across the WebGL canvas, Boost Dock pills, Form Strip slots, Corner Minimap, top-right HUD buttons, Settings range sliders, and overlays — while preserving native copy/paste right-click menus inside editable `<input type="text">` / `<textarea>` fields (Callsign, Room Name, Room Code).',
      'Seamless RMB Mouse Steering & MMB Free-Look Over HUD Elements: moved Right Mouse Button steering (`button === 2`) and Middle Mouse Button camera orbit (`button === 1`) engagement cleanly to `window` `mousedown` while keeping primary Left-Click weapon fire strictly scoped to the WebGL canvas, and updated `BoostDockOverlay` so non-primary mouse buttons never have propagation swallowed — letting you start or drag RMB steering and MMB free-look anywhere on screen without interruption.',
      'Centered Bottom-Center Player Integrity Bar: relocated Player Integrity out of the top-left Factions corner into a sleek chamfered obsidian-glass bar anchored directly beneath the Form Strip (`bottom: 8px`, matching Form Strip width, `18px` tall) with a segmented luminous fill, live `100 / 100` readout, dynamic health states (emerald-cyan `>= 60%`, warm amber `30%–59%`, pulsing crimson `< 30%`, plus damage-hit flash), and harmonized `+18px` bottom-center HUD spacing across both `1280×720` desktop and `1024×768` tablet touch layouts (exact 4 canonical shaders, 0 runtime compiles).',
    ],
  },
  {
    version: '0.019',
    title: 'Clickable On-Screen Boost & Overclock Dock with Vivid Active Glow States & Optional Printed Hotkeys',
    date: '2026-11-30',
    highlights: [
      'Clickable On-Screen Boost & Overclock Dock (`BoostDockOverlay`): anchored cleanly above the bottom-center Form Strip (`bottom: 76px`) with zero overlap at both `1280×720` desktop and `1024×768` tablet — giving instant click / press-and-hold access to `[SHIFT] BOOST`, form-adaptive `[Z]` / `[X]` Overclocks (`TWIN BOLT`, `LIGHT WAKE`, `SPLIT BEAM`, `5-LOCK SALVO`, `24M AFTERSHOCK`, `REPULSOR NOVA`), 1-click `[V] CORE BOOST` with live Quanta reactor readout, and `[B] ALL` full Modulator access.',
      'Unmistakable Peripheral-Vision Active Glow States: inactive pills stay dark obsidian glass with muted borders and hollow `◇` pips, engaged pills ignite with pulsing neon gradients, solid glowing `◆` pips, and reactor heat color progression (cyan → gold → crimson-magenta), and zero-Quanta brown-outs flip cleanly into pulsing dashed amber `STBY` badges.',
      'Optional Printed Hotkeys (`SHIFT` / `Z` / `X` / `V` / `B`) & Smart Core Loadout Memory: press `[Z]` / `[X]` to toggle your active form’s Overclocks, press `[V]` (or click `CORE`) to toggle all 4 Core Subroutines on/off while remembering your custom tier loadout (defaulting to Tier 1 on first click), and hold `[SHIFT]` or press-and-hold the `BOOST` pill for thruster overdrive without firing weapons into the canvas.',
      'Zero-Overlap Bottom-Center HUD Stack & POI Clearance: elevated the spatial Onboarding Micro-Banner (`122px`), contextual `[E]` Sync Prompt (`162px`), and 3D Proximity HUD Marker bottom margin (`128px`), while harmonizing tablet touch mode so every bottom-center control stacks crisply with exact 4 canonical shaders and 0 runtime compiles.',
    ],
  },
  {
    version: '0.018',
    title: 'Title Screen Melody-Only Audio Hygiene, Independent Music & FX Volume Sliders & 4-Vista Cinematic Title Camera Tour',
    date: '2026-11-30',
    highlights: [
      'Strict Title Screen Audio Hygiene (`setGameplaySfxMuted`): while on the Title Screen, the pounding *Ares Pulse* soundtrack melody plays cleanly alongside crisp UI button chimes (`ui_chime`), while vehicle engine hums, rift thermal hums, weapon/collapse SFX, relay warnings, data chatter, bounce/impact synths, and fanfares are structurally silenced — unlocking cleanly on the first Title click and re-enabling immediately when launching a run.',
      'Independent Music Volume & FX Volume Sliders: added separate chamfered `MUSIC VOLUME` (default `75%`) and `FX VOLUME` (default `85%`) sliders beneath `MASTER VOLUME` in System Settings (`ESC`), persisted automatically in `SettingsStore` (`glow.settings.v1`) so streaming Lyria soundtrack decks and all Web Audio SFX/vehicle synth voices scale independently and smoothly.',
      '4-Vista Cinematic Title Screen Camera Tour (`TitleCameraDirector`): replaced the static rear orbit with a lush 44-second live-world showcase cycling every `11s` across four curated landmarks with terrain-clearance safety clamping (`>= groundY + 4.5m`), live ambient sky-bus data trains, and a silky `0.55s` obsidian cut veil strictly behind the UI — (01) Origami Reach & Framing Peaks rising crane shot, (02) `(0, -160)` Twin Y-Portal Sky-Viaduct sweep, (03) `208m` Tilted Broken Halo Ring wide orbital arc, and (04) `152m` Origami Mountain Bore Tunnel exit glide.',
      'Refined Luminous Title Backdrop & Live Grid Feed Pill: opened up the live 3D vista with a subtle centered radial obsidian gradient instead of a heavy flat dark blur, hid gameplay HUD chrome while on the Title Screen, and added a bottom-left `LIVE GRID FEED · 01 // ORIGAMI REACH PEAKS` caption bar with a clickable `▸ NEXT VISTA` button (exact 4 canonical shaders, 0 runtime compiles).',
    ],
  },
  {
    version: '0.017',
    title: 'Configurable 3D Proximity HUD World Markers & Per-Category Toggles in Settings',
    date: '2026-11-30',
    highlights: [
      'Live 3D Proximity HUD World Markers (`PoiHudMarkerOverlay`): key nearby Points of Interest now project directly into the 3D viewport as sleek chamfered obsidian-glass vector pills (`◈ PRISM RELIC · 118M`, `▣ DELTA VAULT · 148M`, `◎ TILTED BROKEN HALO RING · 295M`, `][ ORIGAMI WEST BORE TUNNEL · 164M`, `✦ GRAND PLAN STG 2/4 · 138M`) using an 8-slot pre-allocated DOM pool with zero per-frame DOM churn and zero extra WebGL shaders (exact 4 canonical shaders, 0 runtime compiles).',
      'Smart Sightline & Clutter Discipline: each category uses tuned proximity ranges (`150m–520m`), skips claimed Relic Shrines & breached Blueprint Vaults, projects Mountain Bore Tunnels onto whichever portal mouth is closer, floats Regional Centerpiece markers cleanly on monumental silhouettes, caps simultaneous markers at `6` prioritized by discovery value, fades smoothly toward range edges (`1.0 → 0.25`), dims gently near the center crosshair, and clears bottom Form Strip & Minimap zones automatically.',
      'Per-Category HUD World Marker Toggles in Settings (`ESC`): added a compact 2-column chamfered `.gvec-toggle` grid covering all 8 categories (5 enabled by default: Relic Shrines, Blueprint Vaults, Centerpieces, Bore Tunnels, Grand Plans; 3 opt-in: Relay Gates, Megastructures, Elastic Bumpers) with one-click `ALL ON`, `DEFAULTS`, and `ALL OFF` pills persisted automatically in `SettingsStore` (`glow.settings.v1`).',
    ],
  },
  {
    version: '0.016',
    title: 'Celebratory Unlock Holo-Fanfare, Form Strip Spotlight, 3D Triumph VFX & Tron Synth Chimes',
    date: '2026-11-30',
    highlights: [
      'Non-Blocking Queued Celebration Holo-Banner (`CelebrationBanner`): unlocking a new Morph Form (via Relic Shrine, Blueprint Vault Heist, or Allied Faction Gift) now triggers a dramatic `4.6s` chamfered obsidian-glass grand holo-banner (`top: 94px`) with animated neon border sweep, expanding corner brackets, custom inline Vector Form SVG emblem, and a glowing `PRESS [slot] TO MORPH NOW` action callout chip — paired with sleek `3.3s` major milestone cards for Allied Standing, Tier-3 Prism Singularities (`+75 ◈ Q`), completed Faction Signals, silenced Relay Gates, and Overcharged Grand Plans in a clean FIFO queue that smoothly prioritizes grand unlocks ahead of queued major banners without ever blocking movement or overlapping HUD panels at `1280×720` or `1024×768`.',
      'Form Strip Spotlight Ring & `NEW` Micro-Badge: whenever a new Morph Form unlocks, its bottom-center Form Strip slot (`[2]`, `[3]`, or `[4]`) pulses for `6.0s` with an expanding cyan/gold spotlight ring and a high-contrast `NEW` badge directly linking the unlock announcement to its morph key.',
      'Pooled 3D Triumph Light Pillar, Triple Rising Holo-Rings & Spiral Spark Fountain (`CelebrationFx`): unlocking a form or completing a major milestone erupts a `58m` translucent white-to-accent vertical triumph pillar (`1.7s`), three staggered concentric rising holo-rings (`0.0s / 0.14s / 0.28s`, expanding up to `24m` and soaring `+28m` skyward), and a `32`-mote (`24` for major) radiant octahedral spiral spark fountain (`1.9s`) — strictly pre-allocated on canonical `tronRibbonEffect` (`4` shaders total, `0` runtime shader compiles).',
      'Pure Web Audio Celebratory Tron Synth Fanfare (`playCelebrationFanfare`): synthesized crystalline ascending arpeggios (`C4 → G4 → B4 → D5 → G5` with glassy fifth harmonic shimmer & warm `130.8 Hz` sub-pad swell for grand unlocks; crisp `G4 → B4 → D5` triumph chime for major milestones) with zero external downloads and full volume/mute compliance.',
    ],
  },
  {
    version: '0.015',
    title: 'Mode Briefings & 3·2·1·GO! Countdown, Instant Open-Sightline Staging, 3D Projected Waypoints & AI Tunnel Fix',
    date: '2026-11-30',
    highlights: [
      'Mode Intro Briefings, `3 · 2 · 1 · GO!` Countdown & Lobby Mode Blurbs: selecting any mode in `[P]` now displays a crisp 1-line objective explanation beneath the mode pills, and launching Light Run, Prism Crown, or Faction War triggers a chamfered non-blocking Mode Briefing Banner with a live `3 · 2 · 1 · GO!` pulse and real computed Crown distance (`UNCLAIMED · XXM` / `CROWN · AI-VEX · XXM`).',
      'Live 3D Projected World Objective Waypoint Diamonds & Faction War Target Beacon: active match objectives now project directly onto the 3D viewport (with smooth screen-edge clamping and directional arrow chevrons when off-screen) — pulsing golden `◆ PRISM CROWN · XXM` / `★ CARRIER` markers, cyan `◆ CP X/9 · [FORM]` gate diamonds, and faction-colored `◆ RIVAL GATE · XXM · +60 PTS` waypoints paired with a pre-warmed 116m 3D target sky-beacon + base ring (`tronRibbonEffect`, exact 4 canonical shaders, 0 runtime compiles).',
      'Instant Open-Sightline Arena Staging & Verified Crown Spawns: switching into Light Run, Prism Crown, or Faction War immediately stages you on an open vantage directly facing the opening checkpoint, Golden Prism Crown (`85–120m` ahead on a verified tunnel-free, chasm-free sightline), or nearest rival Relay Gate, while cleanly restaging all AI pilots onto open starting-grid slots and enforcing tunnel/chasm-free knock-loose scatter drops.',
      'AI Tunnel Merry-Go-Round & Stretched Ribbon Trail Fix: replaced the oversized 2D tunnel prop footprint check with a true 3D bore check (`isPointInsideTunnelBore`) so high-flying `delta_wing` AIs never snap down onto tunnel floors; added committed one-way tunnel exit portal locking (`tunnelExitDir`), strict `±9.8m` lateral bore clamping, sharp-turn speed damping, a rolling `2.5s` anti-circle breakout watchdog, and tightened `14m` / `6m`-vertical light-ribbon auto-reset guards eliminating horizontal ribbon bars.',
    ],
  },
  {
    version: '0.014',
    title: 'Interactive Animated Field Manual, 5-Track Adaptive Lyria Soundtrack, Return to Title & Title Screen Overhaul',
    date: '2026-11-29',
    highlights: [
      '6-Chapter Interactive Animated Field Manual (`[H]`): completely reimagined the Vector UI Field Guide into an inviting live-animated Holo-Codex with real-time HTML5 2D canvas demonstrations across 6 chapters — Drive & Look (`RMB` Steering, `MMB` Free-Look, 1P↔3P zoom), 3 Physical Materials (live 3-panel Obsidian fracture, Chrome Mirror Resonance AoE bounce, and Emerald Elastic slingshot), 4 Morph Forms (interactive auto-cycling showcase stage), Quanta Reactor (live crystal tiers & load multiplier), Factions & Rifts (`[E]` Direct Sync & Abyss Trampoline), and Modes & Co-Op.',
      '5-Track Adaptive Crossfading Lyria Soundtrack Engine: added 4 custom Google Lyria Pro compositions alongside Grid Drift — *Ares Pulse* (pounding 124 BPM Title Screen & high-intensity combat/Prism Crown/Faction War anthem), *Origami Horizon* (sweeping 108 BPM alpine exploration score), *Alabaster Sanctuary* (luminous 88 BPM mirror archive sanctuary), *Forge Overdrive* (132 BPM Light-Run circuit & Overclock Forge racing theme), and *Grid Drift* (minimalist Expanse ambient) — smoothly crossfading over `1.8s` via lazy streaming audio decks, plus a chamfered `SOUNDTRACK THEME` selector (`AUTO · ARES · ORIGAMI · ALABASTER · FORGE · DRIFT`) and click-to-cycle `♪` track pill in Settings.',
      '`RETURN TO TITLE` in System Settings (`ESC`): cleanly return to the Boot / Mode Select screen anytime during a run — automatically saving active Ironman Rogue runs (lighting up `RESUME IRONMAN RUN`), cleanly leaving Multiplayer rooms, resetting inputs, and crossfading back to *Ares Pulse*.',
      'Prominent Title Screen Feature Cards & Clearer HUD Labels: placed two glowing chamfered feature cards (`◈ ONLINE MULTIPLAYER & MODES [P]` and `◈ ANIMATED FIELD MANUAL [H]`) right beneath the 3 mode cards on the Title Screen, paired with clear top-right HUD labels (`MULTIPLAYER [P]`, `MANUAL [H]`, `MODS [B]`, `MAP [M]`, `NEW`, `⚙`) verified at both `1280×720` and `1024×768` with exact 4 canonical shaders and 0 runtime compiles.',
    ],
  },
  {
    version: '0.013',
    title: 'Live Quanta-Powered Subroutines & Overclocks, Mirror Resonance AoE Pulses, Base Reassembly & Ironman Rogue',
    date: '2026-11-29',
    highlights: [
      'Live Quanta-Powered Core Subroutines & 6 Form Overclocks ([B] Mods): toggle 4 Core Subroutines (Flux Capacitor, Prism Resonance, Kinetic Overdrive, Aegis Lattice — Tiers 0–3) and 6 Form Overclocks (Twin-Bolt Capacitor, Hard-Light Wake Surge, Refraction Prism Split, Storm Salvo Matrix 3→5 locks, Seismic Aftershock Core 16m→24m + delayed ring, Repulsor Nova Thruster 18m Space blast) freely on the fly with zero upfront cost, powered by continuous superlinear Quanta upkeep (`Q/s`) and instant brown-out Standby recovery when fresh Quanta is harvested (zero drain in Sandbox).',
      '3 Visual Quanta Crystal Tiers: shattered structures drop Tier 1 Cyan Shards (`+10 Q / +12 E`), defeated Enforcers, hanging megastructure cores, and Mirror Resonance multi-kills drop Tier 2 Gold/Amber Cores (`+30 Q / +24 E`), and silenced Relay Gates, breached Blueprint Vaults, and centerpiece nodes drop Tier 3 Magenta-White Prism Singularities (`+75 Q / +45 E`), plus bonus Quanta for completed Faction Signals (`+45 Q`) and Overcharged Grand Plans (`+30 Q`).',
      'Mirror Resonance AoE Pulses: striking any Chrome Mirror Monolith with an Energy Bolt, Delta Wing Salvo, or Hover-Prism Beam Cutter (`0.40s` pulse cadence) now reflects the shot AND detonates an expanding cyan-white Mirror Resonance shockwave (`18m→34m` radius, `32→74` falloff damage) directly from the mirror face, shredding nearby structures, Enforcers, and knocking the Prism Crown loose.',
      'Normal Mode Base Reassembly & Authentic Ironman Rogue Persistence: derezzing in Normal Mode strips carried Quanta to `0` (putting subroutines on Standby) and runs a `4.5s` holographic Base Reassembly reconstruction sequence at the nearest Allied/Neutral Relay Gate; Rogue Mode now auto-saves active runs on exit with a glowing `RESUME IRONMAN RUN` badge that deletes the save immediately on load and wipes permanently on derezz — maintaining exact 4 canonical shaders and 0 runtime compiles.',
    ],
  },
  {
    version: '0.012',
    title: 'Autonomous 4-Form AI Pilots, [E] Escort Wingmen & 4 Playable Solo/Co-Op Match Modes',
    date: '2026-11-29',
    highlights: [
      'Autonomous 4-Form AI Pilots (0–6 Solo & Multiplayer): roam the world alongside up to 6 deterministic AI pilots (`AI-VEX` through `AI-RIFT`, default 2 active in Solo Free-Roam; selectable `0 / 2 / 4 / 6` in `[P]`) that dynamically morph across Vector Cycle, Hover-Prism, Delta Wing, and Siege Hover-Tank with `2.4s` hysteresis, Mountain Bore Tunnel safety, Emerald Elastic Bumper slingshots, 18 Hz Host binary batch replication, and zero-teleport Host Migration.',
      '[E] AI Wingman Handshake Escort: press `[E]` within `34m` of any non-hostile AI Pilot for a zero-Energy Handshake Ping that links them into a `45s` rear-flank echelon Escort Wingman formation with expanding Sync Rings, orthogonal Data Streams, `[AI] [ESCORT]` callsign badges, and cyan orbit rings on the Minimap & Tactical World Map (`M`).',
      'Four Playable Solo & Multiplayer Match Modes (`[P]`): switch live offline or as a Room Host between Free-Roam (with optional non-lethal `PvP Sparring` toggle), Light-Run 3D Morph Circuit (9 glowing checkpoints across the Emerald Bumper, West Bore Tunnel, Sky-Viaduct & 208m Tilted Halo Ring eye with golden guide spire and 1–3 laps), Faction War Tug-of-War (`5 min / 500 PTS` 4-faction territory & objective race with Faction Pledge), and Prism Crown Chase (`240s / 180 PTS` golden Crown + `140m` sky-beacon with instant 1-hit Mirror Bank-Shot knock-loose!).',
      'Vector UI Match Scoreboard, Victory Banner & Rival Targeting: added a compact top-right Live Match Scoreboard + centered non-blocking Victory Banner (`REMATCH` / `FREE ROAM`), full Tab-lock / Homing / Predictive Lead targeting against rival pilots, and dashed Light-Run circuit + golden Prism Crown overlays on both maps — maintaining exact 4 canonical shaders and 0 runtime compiles.',
    ],
  },
  {
    version: '0.011',
    title: 'Live GameHub Multiplayer Co-Op, 4-Form Remote Pilots, Shared World Sync & RMB Mouse Steering',
    date: '2026-11-29',
    highlights: [
      'Live GameHub Co-Op Sessions (`[P]` Multiplayer Lobby & `?room=` Invite Links): host or join up to 8-pilot co-op vector grids via GameHub (`https://games.futuremagic.de`) with a chamfered Vector UI Multiplayer Lobby (`[P]`), persistent Pilot Callsign, Public/Private Grid creation, live public room browser, one-click `?room=XXXXXX` invite link sharing, automatic Host Migration, and clean lazy offline fallback.',
      'Pre-Allocated 4-Form Remote Pilots & Map Chevrons: see up to 7 fellow pilots morphing live across Vector Cycle, Hover-Prism, Delta Wing, and Siege Hover-Tank with Hermite-interpolated 44-byte 20Hz/5Hz binary pose streaming, pooled Morph Flashes, cosmetic remote weapon FX, floating Vector UI callsign/`[HOST]` badges, and form-colored winged pilot chevrons on both the Corner Minimap and Tactical World Map (`M`) — zero new shaders, zero runtime shader compiles.',
      'Shared Authoritative World Delta Sync: host-batched 10Hz `SectorDeltaLog` replication keeps demolished structures, collapse cascades, silenced Relay Gates, Builder reconstructions, Grand Plan stage expansions, and cross-faction architectural grafts synchronized across all connected pilots.',
      'RMB Mouse Steering (+ Flyer Pitch) & MMB Free-Look: hold Right Mouse Button (`RMB`) to steer all 4 forms smoothly with the mouse — directly pitching Delta Wing climbs/dives and climbing/descending Hover-Prism altitude while ground vehicles steer and look up/down — with pure free camera orbit/look moved cleanly to Middle Mouse Button (`MMB`).',
    ],
  },
  {
    version: '0.010',
    title: '4-Form Pure Web Audio Tron Voice Overhaul & Full Tablet Multi-Touch Controls',
    date: '2026-11-29',
    highlights: [
      '4 Unmistakably Distinct Pure Web Audio Tron Voices (Zero Motorcycle Buzz): replaced the low-frequency FM buzz oscillator with 4 pre-built, 0.14s crossfading pure-sine + filtered-air voices (zero sawtooth waves, zero low-FM combustion rumble) — [1] Vector Cycle liquid-glass electric turbine (220–780 Hz + 2x octave + clean sub-glow + sweeping 900–2600 Hz ionized air whoosh), [2] Hover-Prism ethereal crystalline Cmaj9 levitation chord (C4/G4/D5/B5 with subtle +0..+8% altitude/speed drift & shimmering amplitude LFO, zero engine rev), [3] Delta Wing soaring aerodynamic jet-wind rush + warm lowpass afterburner roar + high-altitude turbine whistle pair, and [4] Siege Hover-Tank iconic Tron Recognizer slow-beating twin sub-bass pulse (42/42.8 → 46/47.2 Hz) + hollow 112 Hz cavern formant.',
      'Full Tablet Multi-Touch Controls & Vector Touch HUD: integrated TouchControlsOverlay and canvas gesture locking (preventing browser zoom, scrolling, and callout menus on iPad/Android tablets) with simultaneous left octagonal virtual thumbstick, free-viewport drag camera look (respecting Invert Orbit Y), two-finger 1P ↔ 3P pinch zoom, and right-hand chamfered FIRE, BOOST, form-adaptive JUMP/ASCEND/CLIMB + DOWN, LOCK, pulsing [E] SYNC, and MAP pads.',
      'Settings & Tablet Responsive HUD Polish: added a chamfered TOUCH CONTROLS (AUTO / ON / OFF) segmented control under Display & Camera in Settings, automatically hiding desktop keybind hints and harmonizing the Form Strip and Corner Minimap spacing cleanly at tablet landscape viewports (exact 4 canonical shaders, 0 runtime compiles).',
    ],
  },
  {
    version: '0.009',
    title: '[E] Direct Actor & Relay Gate Sync, Diegetic Faction Signals, Spatial Zero-Nag Onboarding & [H] Vector UI Field Guide',
    date: '2026-11-29',
    highlights: [
      '[E] Direct Actor & Relay Gate Sync: press [E] near friendly Builders to Overcharge them (14 E → 3× construction & Grand Plan speed for 8s + +12 peaceful Faction Standing so you can earn Allied Form Gifts without firing a shot), press [E] near Harvesters/friendly actors for a zero-Energy Handshake Ping that reveals the nearest Relic Shrine, Blueprint Vault, or Grand Plan with a 90° directional data stream and map ping, or press [E] at live Relay Gates to restore +55 Energy & +35 Integrity and accept live Faction Signals.',
      'Diegetic Faction Signals & [J] Signals Drawer: optional zero-bloat world directives synthesized live from loaded Relay Gates, Grand Plans, and rival structures — Accelerate Grand Plan (+22 Standing + full surge), Data Courier with a glowing trailing cyan-gold Data Packet orb & 75s timer (+25 Standing + full Energy surge), Clear Parcel (+20 Standing + Quanta burst), and Silence Rival Gate (+28 Standing) — tracked on a compact left-docked Signal card and pulsing golden-cyan waypoints on both the Corner Minimap & Tactical World Map.',
      'Spatial Zero-Nag Onboarding Overlay: persistent localStorage-backed (`glow.onboarding.v1`) micro-banner cleanly stacked above the bottom-center Form Strip that surfaces proximity cues (Emerald Bumpers, Chrome Mirrors, Relic Shrines, Friendly Actors/Gates) ahead of baseline controls and quietly auto-retires as you master each mechanic, with one-click Replay in Settings & Field Guide.',
      '[H] Vector UI Field Guide Modal & Pooled Sync FX: press [H] (or click `? GUIDE [H]`) anytime for a sleek chamfered reference covering the 3 Physical Material Rules (Obsidian, Chrome Mirror, Emerald Elastic), all 4 Morphing Forms, Living World [E] Sync interactions, and full keybinds — paired with pooled `tronRibbonEffect` Sync Rings, vertical Relay Gate beams, trailing Courier Packet orbs, and pure Web Audio harmonic arpeggio pulses (exact 4 canonical shaders, 0 runtime compiles).',
    ],
  },
  {
    version: '0.008',
    title: 'Low-Hovering Tron Siege Tank, Macro District Zoning, Mountain Bore Tunnels & Colossal 200m+ Regional Centerpieces',
    date: '2026-11-29',
    highlights: [
      'Low-Hovering Tron Siege Tank ([4] Siege Monolith Redesign): replaced the quadruped walker with a wide twin-sponson heavy hover-tank hovering ~1.05m above the grid with pulsing underside repulsor halos, dual amber wake ribbons, and a live aim-tracking hexagonal slewing turret mounting a 3.2m split twin-rail Seismic Shockwave Cannon (zero legs, 50% damage reduction, 16m blast shockwave).',
      'Macro District Zoning (Expanse · Megacity · Corridor): coarse ~480m domain-warped Voronoi district regions now shape the skyline into dramatic spatial rhythm — stark minimalist Expanse plains (<0.35x tower density), soaring dense Megacity clusters, and balanced architectural Corridors.',
      'True Non-Heightfield Mountain Bore Tunnels: curated 152m/148m Origami West & South Bore Tunnels plus procedural arterial ridge tunnels pierce straight through towering mountain massifs with 24m × 15m chamfered hexagonal vaults, racing neon light-strips, destructible ceiling core crystals, solid 1:1 enclosing walls, and `][` portal icons on the Minimap & Tactical World Map.',
      'Colossal 200m+ Sightline Regional Centerpieces: every 4×4-sector macro region (plus a curated 208m-wide Tilted Broken Halo Ring towering on the spawn vista) anchors an unmistakable monumental focal landmark — Tilted Broken Halo Ring, Sunken Mirror Crater Spire (with ricocheting chrome mirror fins), Hollow-Core Citadel (38m open vertical flight well), and Forge Crucible Gorge — tracked with radiant crown-ring POIs on both maps.',
      'Interlocking Megacity Sky-Bridges & Cliff-Embedded Galleries: Megacity districts now weave elevated Tier-2 drivable sky-bridges (11m wide, >=13m drive-under clearance, destructible twin support piers) across urban canyons, while steep mountain flanks (`>=36m`) embed cantilevered observation balconies & hangar ledges rooted -14m deep into solid rock.',
    ],
  },
  {
    version: '0.007',
    title: 'Rift Updraft Advertising, Deforming Abyss Trampoline Jet, Elastic Repulse Bumpers & 3 Game Modes (Normal · Sandbox · Rogue)',
    date: '2026-11-29',
    highlights: [
      'Three Clear Game Modes on Boot (Normal · Sandbox · Rogue): choose between Normal Mode (earned morph unlocks persisted across sessions + safe instant recompile), Sandbox Mode (all 4 morph forms unlocked immediately for free play & testing), and Rogue Mode (fresh per-run earned unlocks + permadeath when Integrity reaches 0).',
      'Rift Updraft Advertising (18–26m Rim Plumes): every rare fault rift now emits tall angled translucent cyan-amber chevron energy curtains above its canyon rim — visible 150m+ away even over mountain crests — accompanied by a subtle distance-attenuated Web Audio thermal hum (0 new shaders, 0 runtime compiles).',
      'Deforming Electromagnetic Abyss Trampoline & Vertical Plasma Jet Slingshot: subdivided 4×4 turbulent chasm floors now compress -5.5m on impact and snap violently +11m upward with expanding HDR cyan-white shader ripples, erupting a vertical Plasma Jet Column, 3 shock rings, and 36-spark shower that catapults you onto the nearest solid canyon rim (with full mid-air morphing into [2] Hover-Prism or [3] Delta-Wing).',
      'Modest Fair Fall Damage & Fixed Low-Road Trap: normal jumps and hills (<=24 m/s) deal 0 fall damage while high cliff/slingshot landings scale modestly up to 22 HP (halved in Siege Monolith, 0 in flying forms); fixed getting trapped under low road overhangs via radial pinch-guard escape assist and grounded highway embankments up to 4.6m clearance.',
      'Kinetic Elastic Repulse Bumpers (3rd Physical Material Family): vivid dark-emerald & electric-mint angled slingshot walls (1–2 per sector, including a hero bumper near spawn) squash-in and snap-out on impact, blasting emerald shock rings & sparks and launching any form into zero-Energy supercharged overspeed (94–112 m/s), tracked with emerald chevron markers on the Minimap & Tactical World Map.',
    ],
  },
  {
    version: '0.006',
    title: 'Unlockable Morphing Forms, Relic Shrines & Blueprint Vault Heists, Pitch-Angle Mouselook & Impenetrable Bedrock Physics',
    date: '2026-11-29',
    highlights: [
      '4 Autonomous Morphing Forms & Signature Weapons ([1]–[4]): morph live with an expanding polygonal Morph Flash and dedicated synth voices between Vector Cycle (Energy Bolt + Mirror Ricochet), Hover-Prism (6-DOF hover + continuous mirror-bouncing Vector Beam Cutter), Delta-Wing (banked 3D alpine flight + twin wingtip trails + 3-target Shatter Salvo), and Siege Monolith (heavy armored quadruped walker with 50% damage reduction + 16m Seismic Shockwave Cannon).',
      'Three Unlock Paths & Sandbox Toggle: earn morph forms in the open world by absorbing floating World Relic Shrines, raiding Relay-Gate-guarded armored Blueprint Vaults to collect magnetic Blueprint Quanta Cores, or reaching Allied standing with factions (Weavers -> Hover-Prism, Archivists -> Delta-Wing, Architects/Reclaimers -> Siege Monolith) — plus a Sandbox-only "Unlock All Morph Forms" toggle in Settings (strictly locked out in Rogue Mode).',
      'Relic Shrine & Blueprint Vault Tactical Map POIs: pulsing crystalline Relic Shrine stars and beveled armored Blueprint Vault cages now appear on both the Corner Minimap and full-screen Tactical World Map (M Key) with legend swatches and rich hover tooltips showing reward forms and claim status.',
      'True Pitch-Angle Mouselook & Impenetrable Bedrock Physics: fixed 3rd-person mouselook so vertical mouse motion pitches your camera viewing angle smoothly toward high peaks and aerial Enforcers without sliding camera height; eliminated the 0.58–0.68 slope dead-zone, upgraded 3D substepped swept landing & low-ceiling pinch-point guards, sealed stepped chasm walls, and added silent non-lethal under-terrain bedrock rescue so solid terrain never causes a Rogue permadeath.',
    ],
  },
  {
    version: '0.005',
    title: 'Monumental 3D Mountain Topography, Valley Sky-Viaducts, Topographic Contours & Consistent Reverse Steering',
    date: '2026-11-29',
    highlights: [
      'Monumental 3D Mountain Topography (-24m..+128m): rebuilt all 4 biomes with sweeping domain-warped valleys, folded mesas, terraced ceramic amphitheaters, volcanic calderas, and razor-crested +120m alpine mountain massifs framed by curated spawn peaks and a jagged 64m far-horizon origami mountain skyline.',
      'Valley-Spanning Y-Portal Sky-Viaducts: upgraded arterial highways with a wide ±96m/±112m chord-bridging elevation filter so roadways soar 26–44m across deep valleys on deepened box-girder keels and twin splayed Y-portal piers with glowing mid-height cross-tie beams and an open ~8m drive-through arch along the valley floor.',
      'Mountain Slope Physics, Grounded Foundations & Non-Inverted Reverse Steering: removed car-style reverse steering inversion so A always turns left and D always turns right even while reversing; added cliff upward-snap guards, rocky talus slide-back, downhill surge / uphill climb weight, slope-reactive camera look-ahead, and deep retaining foundations across megastructures, Relay Gates, and biome landmarks.',
      'Cached Topographic Contours on Minimap & Tactical World Map: added marching-squares 20m iso-contour lines (with brighter 40m/80m index lines), subtle valley/peak elevation shading, highlighted sky-viaduct bridge spans, and live cursor elevation (ELEV: +XXM) hover tooltips.',
    ],
  },
  {
    version: '0.004',
    title: 'Grand Plan Incremental Builders, Cross-Faction Architectural Grafting & Visible Data Streams',
    date: '2026-11-29',
    highlights: [
      'Grand Plan Incremental Megastructures: ~35% of sectors (including adjacent sectors near spawn) now begin in staged construction (Stages 1–2 of 4). Autonomous Builder Drones fly to active Grand Plan anchors, project faction-colored wireframe scaffolds, and assemble real next-stage decks, vaulted ribs, and crowns live with exact MeshWallCollider & PlateCollider generation persisted in SectorDeltaLog.',
      'Cross-Faction Architectural Grafting: competing Builders bolt procedural faction wings, splayed buttress fin arrays, drivable overlook deck-ramps, and glowing spire crowns onto existing megastructures and skyline towers — creating true palimpsest skylines wired directly into the multi-support destruction DAG so blasting the host drops grafted additions in a real collapse cascade.',
      'Visible 90° Orthogonal Data Streams & Ambient Sky-Bus Data Noise: Relay Gate dispatches, Harvester→Builder handoffs, Builder blueprint links, and crimson Enforcer alerts now flash across the skyline as crisp right-angle Tron bus paths with traveling light-packet dashes, framed by 20 high-altitude biome-tinted sky-bus packet trains (zero new shaders, zero runtime compiles).',
      'Grand Plan Tactical Map POIs & Telemetry Micro-Chirps: Corner Minimap and Tactical World Map (M Key) display pulsing 4-point blueprint star markers, legend swatches, and hover readouts for every active Grand Plan site and cross-faction graft, paired with subtle Web Audio telemetry micro-chirps.',
    ],
  },
  {
    version: '0.003',
    title: 'True 3D Multi-Level Physics, Combinatorial Enterable Megastructures & Full Destructible Skyline',
    date: '2026-11-29',
    highlights: [
      'True 3D Multi-Level Driving & Indoor Camera Physics: upgraded SectorManager and CycleController with reference-elevation multi-tier floor sampling, downward ceiling detection (`sampleCeiling`), sub-stepped boost ramp climbing, overhead head-bump stops, and ceiling-clamped indoor camera wall pull-in.',
      'Combinatorial Enterable Indoor Megastructures (>1M Variations): every sector now compiles a unique multi-tier vaulted hall synthesized across 7 floorplan topologies, 7 overhead vault styles, 7 vertical circulation layouts (switchbacks, mezzanines, cross-bridges, exterior wrap ramps, dual decks), 5 drive-through portal configs, annexes, and interior centerpieces — with 4-color neighbor anti-repeat salt so adjacent sectors never repeat.',
      'Multi-Support Structural DAG & Full Destructible Skyline: deepened 3D terrain elevation relief, promoted all standing non-mirror skyline towers across all 4 biomes to live destructible assemblies, and wired 4-tier multi-support collapse cascades (`supportParentIds`, `minSupportsRequired`, `buildStage 0–4`) so blasting load-bearing indoor columns drops mezzanines, vault ribs, and hanging cores with instant collider & ceiling teardown.',
      'Enterable Megastructure Map Markers: Corner Minimap and Tactical World Map (M Key) now display glowing hollow chamfered octagon markers for every explored megastructure hall, complete with legend entries and hover readouts showing topology, vault style, and circulation.',
    ],
  },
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
