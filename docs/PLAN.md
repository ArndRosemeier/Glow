# Glow v0.033 — StarCraft-Style 4-Faction Asymmetry Plan

> Durable design, roster, architecture, UI, and headless balance verification record for **Glow v0.033**.
> Canonical source of truth: [`src/factions/factionVehicles.ts`](../src/factions/factionVehicles.ts), [`src/factions/balanceSimulator.ts`](../src/factions/balanceSimulator.ts), [`scripts/run-balance-sim.ts`](../scripts/run-balance-sim.ts), [`tests/factionBalanceSim.test.ts`](../tests/factionBalanceSim.test.ts).

---

## 1. Core Design Pillars

Glow v0.033 upgrades the four Grid factions from shared hulls with color swaps into **true StarCraft-style asymmetric doctrines** across player vehicles, NPC war fleets, architecture, and coalition warfare:

| Faction | Coalition | Accent / Secondary | Doctrine | Core Advantage | Core Vulnerability |
| --- | --- | --- | --- | --- | --- |
| **Weavers** | Harmonic Pact | Cyan `#2ee6ff` / `#9cf6ff` | *VELOCITY & LIGHTCRAFT* | Fastest cruise/boost/turn, highest lateral evasion, extended light-wake traps, fastest weapon cadence | Lightest hulls, minimal splash in dense frontline brawls |
| **Architects** | Iron Concord | Violet `#9b6bff` / `#d2baff` | *TACTICAL LOCK & PRECISION* | Longest engagement range, hyper-velocity rail projectiles, continuous lock-on DPS ramp (`beamRampMax`), precision shield-trickle disruption | Ramp resets when line-of-sight breaks; moderate hull with low shield pool |
| **Reclaimers** | Iron Concord | Ember `#ff5a2a` / `#ffaa55` | *HEAVY ORDNANCE & SIEGE* | Highest hull HP, strongest armor mitigation (lowest `damageMultiplier`), widest AoE splash & highest single-salvo alpha | Slowest speed/turn rates, zero regenerating shields |
| **Archivists** | Harmonic Pact | Solar Gold `#f5d061` / `#fff3d6` | *RESONANCE & SHIELDS* | Deep regenerating harmonic wards, fastest shield recharge delay, harmonic ward pulses sustaining allied shields | Fragile bare hull once shields crack; lower single-shot burst DPS |

### Asymmetric Coalition Synergies (2v2 War)
- **Harmonic Pact (`Weavers` + `Archivists`)**: Agile Weaver lightcraft flank, break enemy locks with light-wakes, and draw fire while Archivist ward vessels (`Sanctuary Vessel`, `Vault Sovereign`, `Sanctuary Halo-Bastion`) pulse regenerating harmonic shields across nearby allies.
- **Iron Concord (`Architects` + `Reclaimers`)**: Long-range Architect precision fire suppresses Archivist harmonic shield trickle (`harmonicDisruptTimer`) and cuts down fast evaders while heavily armored Reclaimer juggernauts smash clustered frontlines with wide seismic splash.

---

## 2. Complete 4-Faction × 4-Slot Player Vehicle Roster (16 Unique Vehicles)

All 16 vehicles live in `FACTION_VEHICLES` in [`src/factions/factionVehicles.ts`](../src/factions/factionVehicles.ts) with unique IDs, display names, weapon identities, silhouettes, and asymmetric stats.

### Slot `[1]` — `cycle` (Light Fast-Attack Ground Craft)
| Faction | Vehicle | Silhouette Key | Weapon | Cruise / Boost | Hull / Shield (Regen) | Armor Mult | Evasion | Damage × Burst / Interval | Range / Proj Speed / Splash |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **Weavers** | **Silkblade Runner** | `silkblade_tri_skiff` | Silk Pulse Bolt | 56 / 98 | 78 / 15 (2.95/s) | 1.01× | 0.338 | 9.05 × 1 / 0.245s | 115m / 125 m/s / 0m |
| **Architects** | **Vector Strider** | `vector_ring_strider` | Lattice Rail-Bolt | 46 / 82 | 92 / 17 (3.00/s) | 0.955× | 0.148 | 13.30 × 1 / 0.445s (1.39× ramp) | 143m / 187 m/s / 0m |
| **Reclaimers** | **Forge Ram** | `forge_wedge_ram` | Twin-Slug Autocannon | 38 / 68 | 130 / 0 (0/s) | 0.806× | 0.070 | 14.48 × 2 / 0.692s | 110m / 97 m/s / 5.3m |
| **Archivists** | **Astrolabe Chariot** | `astrolabe_hover_chariot` | Harmonic Bolt | 48 / 84 | 75 / 65 (10.90/s) | 0.942× | 0.195 | 11.45 × 1 / 0.380s | 125m / 127 m/s / 1.65m |

### Slot `[2]` — `hover_prism` (Strafe Beam Skimmer)
| Faction | Vehicle | Silhouette Key | Weapon | Cruise / Boost | Hull / Shield (Regen) | Armor Mult | Evasion | Damage × Burst / Interval | Range / Proj Speed / Splash |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **Weavers** | **Prism Glider** | `prism_manta_glider` | Prism Beam Cutter | 44 / 74 | 79 / 18 (3.25/s) | 0.995× | 0.346 | 10.40 × 1 / 0.251s (1.15× ramp) | 111m / 245 m/s / 0m |
| **Architects** | **Lattice Lens** | `lattice_gimbal_lens` | Lock-Ramp Optic | 33 / 56 | 92 / 19 (3.25/s) | 0.942× | 0.145 | 9.35 × 1 / 0.300s (1.84× ramp) | 139m / 286 m/s / 0m |
| **Reclaimers** | **Crucible Skiff** | `crucible_forge_skiff` | Thermal Plasma Torch | 27 / 46 | 131 / 0 (0/s) | 0.789× | 0.060 | 15.72 × 1 / 0.400s (1.12× ramp) | 104m / 150 m/s / 5.8m |
| **Archivists** | **Sanctuary Vessel** | `sanctuary_halo_vessel` | Resonance Beam | 35 / 60 | 73 / 67 (11.30/s) | 0.940× | 0.173 | 9.85 × 1 / 0.325s (1.16× ramp) | 121m / 250 m/s / 1.9m |

### Slot `[3]` — `delta_wing` (Aerial Salvo Craft)
| Faction | Vehicle | Silhouette Key | Weapon | Cruise / Boost | Hull / Shield (Regen) | Armor Mult | Evasion | Damage × Burst / Interval | Range / Proj Speed / Splash |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **Weavers** | **Zephyr Kite** | `zephyr_origami_kite` | Zephyr Dart Salvo | 68 / 112 | 77 / 15 (3.05/s) | 1.01× | 0.369 | 8.62 × 3 / 0.558s | 130m / 143 m/s / 0m |
| **Architects** | **Orthogon Hawk** | `orthogon_truss_hawk` | Vector Lock Salvo | 56 / 92 | 90 / 19 (3.10/s) | 0.942× | 0.180 | 10.00 × 3 / 0.830s (1.35× ramp) | 157m / 201 m/s / 1.2m |
| **Reclaimers** | **Slag Gunship** | `slag_vtol_gunship` | Slag Blast Pods | 44 / 72 | 129 / 0 (0/s) | 0.774× | 0.090 | 15.35 × 3 / 1.042s | 123m / 104 m/s / 7.5m |
| **Archivists** | **Solaris Seraph** | `solaris_crescent_seraph` | Harmonic Orb Salvo | 58 / 94 | 74 / 63 (10.50/s) | 0.940× | 0.223 | 9.18 × 3 / 0.750s | 139m / 145 m/s / 2.7m |

### Slot `[4]` — `siege_monolith` (Heavy Artillery / Capital Craft)
| Faction | Vehicle | Silhouette Key | Weapon | Cruise / Boost | Hull / Shield (Regen) | Armor Mult | Evasion | Damage × Burst / Interval | Range / Proj Speed / Splash |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **Weavers** | **Spire Weaver** | `spire_crystal_cruiser` | Prism Lance-Mortar | 38 / 56 | 98 / 25 (4.12/s) | 0.594× | 0.248 | 25.55 × 1 / 0.744s (1.08× ramp) | 149m / 143 m/s / 6.5m |
| **Architects** | **Monolith Cube** | `monolith_hollow_cube` | Linear Rail-Cannon | 27 / 39 | 115 / 21 (3.30/s) | 0.539× | 0.081 | 30.10 × 1 / 1.125s (1.345× ramp) | 165m / 220 m/s / 4.5m |
| **Reclaimers** | **Foundry Dreadnought** | `foundry_siege_dreadnought` | Seismic Dread-Mortar | 21 / 31 | 139 / 0 (0/s) | 0.439× | 0.040 | 41.50 × 1 / 1.395s | 141m / 91 m/s / 15.5m |
| **Archivists** | **Vault Sovereign** | `vault_obelisk_sovereign` | Harmonic Pulse-Mortar | 29 / 42 | 93 / 95 (13.50/s) | 0.542× | 0.110 | 28.90 × 1 / 1.052s | 147m / 123 m/s / 10.2m |

---

## 3. 4-Faction Asymmetric NPC Fleet Profiles (24 Unique Units)

Every faction fields distinct NPC war fleets (`FACTION_NPC_PROFILES`) obeying the exact same StarCraft doctrine:

| Role | Weavers (Speed / Evasion) | Architects (Range / Velocity / Ramp) | Reclaimers (Hull / Armor / Splash) | Archivists (Deep Shields / Regen) |
| --- | --- | --- | --- | --- |
| `enforcer` | **Silk-Dart Enforcer** (66 HP / 15 SH, 48 m/s, 2× burst) | **Lattice Rail-Enforcer** (76 HP / 15 SH, 137m range, 1.33× ramp) | **Forge-Iron Enforcer** (116 HP / 0 SH, 0.785× armor, 5.2m splash) | **Astrolabe Ward-Enforcer** (62 HP / 55 SH, 8.85/s regen) |
| `interceptor` | **Origami Needle-Wing** (50 HP / 13 SH, 70 m/s, 0.382 evade) | **Vector Lock-Dart** (55 HP / 13 SH, 143m range, 170 m/s proj) | **Ember Rocket-Hornet** (89 HP / 0 SH, 5.1m blast pods) | **Solaris Ring-Dart** (46 HP / 43 SH, 7.45/s regen) |
| `aegis_bastion` | **Prism-Veil Bastion** (116 HP / 38 SH, 36 m/s mobile shield) | **Monolith Cube-Bastion** (128 HP / 24 SH, 131m standoff) | **Slag-Wall Bulwark** (186 HP / 0 SH, 61% front block, 7.2m splash) | **Sanctuary Halo-Bastion** (99 HP / 97 SH, 13.0/s regen + ally ward pulse) |
| `null_reaper` | **Gossamer Lance-Reaper** (84 HP / 20 SH, 0.89s fast telegraph) | **Orthogon Rail-Reaper** (91 HP / 19 SH, 175m sniper, 215 m/s rail) | **Foundry Siege-Reaper** (138 HP / 0 SH, 38.2 alpha, 9.0m splash) | **Vault Obelisk-Reaper** (75 HP / 69 SH, 10.15/s regen, 5.6m pulse) |
| `harvester` | **Loom-Thread Harvester** | **Lattice Siphon-Cube** | **Smelter Claw-Harvester** | **Archive Harmonic-Siphon** |
| `builder` | **Silk-Frame Weaver** | **Grid-Truss Fabricator** | **Anvil Gantry-Rig** | **Relic Spire-Artificer** |

---

## 4. Architecture & Building Grammar Plan

Each faction's buildings and vehicle silhouettes share a unified procedural grammar so players read faction allegiance instantly at distance:
- **Weavers — Origami Reach**: Razor-folded faceted crystal spires, tensioned ribbon bridges, floating prism pylons, and swept origami wings in luminous cyan/ice glass.
- **Architects — The Lattice**: Brutalist hollow obsidian megacubes, cantilevered gyro-trusses, laser-calibrated sightline frames, and nested gimbal optics in deep matte charcoal + violet neon.
- **Reclaimers — Overclock Forge**: Heavy sloped-iron bastions, riveted slag wedges, glowing ember vents, and twin vertical smokestacks in gunmetal + molten ember orange.
- **Archivists — Alabaster Archive**: Fluted alabaster obelisks, stepped marble sanctuaries, domed observatories, and counter-rotating golden astrolabe rings in ivory + solar gold.

---

## 5. Start Screen Pitch UI, Settings & Field Guide Plan

`FACTION_PITCH_CARDS` in [`src/factions/factionVehicles.ts`](../src/factions/factionVehicles.ts) provides a single declarative model consumed by the Start Screen, Settings switcher, and Field Guide:
- **4-Column Faction Pitch Cards**: Faction glyph, coalition badge (`Harmonic Pact` vs `Iron Concord`), doctrine headline, architecture & combat blurbs, strengths/weaknesses bullets, and all 4 signature vehicles with `statBars` (`speed`, `firepower`, `defense`, `utility` on a 1–5 scale).
- **Live Vehicle & Architecture Backdrop**: Selecting a faction card on the Start Screen previews that faction's flagship silhouette, accent palette, and home-sector skyline before dropping into the Grid.
- **Form Unlock Sites & HUD**: Each slot (`[1]`–`[4]`) displays the active faction's custom vehicle name (`shortLabel` / `displayName`) and weapon label rather than generic class labels.

---

## 6. Headless Balance Simulator & Observed Match Results

### Simulator Architecture (`src/factions/balanceSimulator.ts`, `scripts/run-balance-sim.ts`)
- Pure TypeScript, zero DOM/Three.js dependencies, 100% deterministic **Mulberry32** seeded PRNG.
- Simulates continuous 2D spatial combat (`dt = 0.1s` with sub-step cooldown accumulator carry-over to avoid tick-quantization artifacts):
  - Doctrine-aware steering (Weaver flanking/boost orbits, Architect standoff kiting, Reclaimer frontline brawling, Archivist low-shield weave cycles)
  - Projectile travel time + speed/turn-based evasion + velocity tracking
  - Continuous lock-on ramp (`beamRampMax`), Weaver light-wake lock shedding & flank graze, Architect precision shield-trickle disruption, Reclaimer AoE splash + near-miss clipping, and Archivist harmonic ward regeneration + coalition ward pulse
  - Combined-arms interleaved coalition formations for 2v2 Coalition War
- CLI verification: `node --experimental-strip-types scripts/run-balance-sim.ts --check` (~4s for **3,640 simulated battles**: 2,880 1v1 duels + 600 4v4 mixed fleet skirmishes + 160 2v2 coalition war battles).

### Observed Final Balance Results (`seed=20260330`, exit code `0` — ALL BALANCE GATES PASSED)

#### 1. Overall Faction Win Rates (50% 1v1 + 50% 4v4 Fleet) — Gate: `[45%, 55%]` (Stretch: `[47%, 53%]`)
| Faction | Overall | 1v1 Duel | 4v4 Fleet | Status |
| --- | ---: | ---: | ---: | --- |
| **Weavers** | **50.5%** | 48.5% | 52.5% | PASS |
| **Architects** | **51.3%** | 51.5% | 51.2% | PASS |
| **Reclaimers** | **48.3%** | 50.9% | 45.7% | PASS |
| **Archivists** | **49.9%** | 49.1% | 50.7% | PASS |

#### 2. Per-Slot 1v1 Mirror Balance (All 4 Vehicle Classes) — Gate: `[42%, 58%]`
| Slot | Weavers | Architects | Reclaimers | Archivists | Avg TTK | Status |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| `cycle` | 48.8% | 49.4% | 51.0% | 50.8% | 5.9s | PASS |
| `hover_prism` | 56.7% | 53.3% | 46.0% | 44.0% | 4.3s | PASS |
| `delta_wing` | 47.3% | 46.5% | 56.7% | 49.6% | 5.0s | PASS |
| `siege_monolith` | 47.1% | 49.6% | 51.5% | 51.9% | 10.2s | PASS |

#### 3. Combined Pairwise Win-Rate Matrix (Row vs Col) — Gate: `[35%, 65%]`
| Row \ Col | Weavers | Architects | Reclaimers | Archivists |
| --- | ---: | ---: | ---: | ---: |
| **Weavers** | 50.0% | 46.7% | 51.3% | 53.6% |
| **Architects** | 53.3% | 50.0% | 60.1% | 40.5% |
| **Reclaimers** | 48.7% | 39.9% | 50.0% | 56.3% |
| **Archivists** | 46.4% | 59.5% | 43.7% | 50.0% |

Healthy StarCraft-style asymmetric rock-paper-scissors triangle without any auto-loss matchup:
- **Architects > Reclaimers** (`60.1%` vs `39.9%`): range advantage & lock ramp punish slow armored advances.
- **Reclaimers > Archivists** (`56.3%` vs `43.7%`): heavy alpha ordnance cracks harmonic shields before recharge windows recover.
- **Archivists > Architects** (`59.5%` vs `40.5%`): deep regenerating wards outlast rail ramp across mid-range engagements.
- **Weavers** remain agile skill-check skirmishers against all three (`46.7%–53.6%`).

#### 4. 2v2 Coalition War (`Harmonic Pact` vs `Iron Concord`) — Gate: `[46%, 54%]`
| Coalition | Members | Win Rate | Wins / 160 | Draws | Avg Duration | Status |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| **Harmonic Pact** | Weavers + Archivists | **51.9%** | 83 | 0 | 24.9s | PASS |
| **Iron Concord** | Architects + Reclaimers | **48.1%** | 77 | 0 | 24.9s | PASS |

*(Cross-seed spot-check on `seed=1337`: Harmonic Pact `53.1%` vs Iron Concord `46.9%`, all 4 overall win rates `47.8%–54.5%`, all 16 per-slot cells `43.3%–56.9%`.)*

### Iterative Tuning Rationale Log
1. **Iter 0 → Iter 5 (Baseline Mechanics)**: Initial run skewed heavily (`Weavers 4.4%`, `Architects 82.7%`, `Reclaimers 65.4%`, `Archivists 47.5%`). Continuous incoming fire prevented Archivist shield regeneration from ever firing, while Weaver speed lacked enough evasion/wake payoff against tanky hulls. Added unbroken harmonic trickle recharge, Weaver wake-ribbon lock disruption, and glass-cannon cadence tuning.
2. **Iter 6 → Iter 12 (Range & Formation Scaling)**: Resolved simultaneous `Architects > Reclaimers` (76%) and `Archivists > Architects` (79%) extremes by introducing Architect precision shield-trickle disruption (`harmonicDisruptTimer`) and scaling formation lateral width linearly with squad size so 16v16 Coalition squads do not clump inside Reclaimer AoE splash.
3. **Iter 13 → Iter 21 (Fixed-Timestep Quantization & Coalition Flanks)**: Discovered two real simulation bugs during tight tuning:
   - `buildCoalitionForce` placed factions in segregated wings, accidentally lining up both Harmonic Pact flanks directly across from their exact counters on 100% of matches — fixed by interleaving allied units into combined-arms formations.
   - Resetting `unit.fireCooldown = bp.fireIntervalSec` at `dt = 0.1s` created artificial 25–33% DPS cliffs at `0.30s` / `0.40s` / `0.70s` — fixed with sub-step cooldown accumulator carry-over (`unit.fireCooldown += bp.fireIntervalSec`) plus zero-mean `±10%` deterministic hit-incidence variance.
4. **Iter 22 → Final (Clean Convergence)**: With continuous cooldown physics and authentic Harmonic Pact ally ward pulses (`Sanctuary Vessel`, `Vault Sovereign`, `Sanctuary Halo-Bastion`), all 16 vehicles converged with crisp, readable stats while strictly preserving every StarCraft asymmetry invariant across all 4 slots.

---

## 7. Release Verification & Milestone Checklist (`v0.033`)

- [x] **16 Asymmetric Player Vehicles (`src/factions/factionVehicles.ts`, `src/player/factionVehicleVisuals.ts`)**: Unique procedural silhouettes, weapon identities, movement profiles, hull/shield/armor/evasion stats, and HUD/unlock labels across all 4 factions × 4 slots.
- [x] **24 Asymmetric NPC Fleet Profiles (`src/actors/actorGeometry.ts`, `src/actors/actorSystem.ts`, `src/actors/aiPilotSystem.ts`)**: Faction-specific combat stats, silhouettes, and coalition AI behavior across all 6 roles.
- [x] **Start Screen Faction Pitch & 4-Vehicle Roster UI (`src/ui/hud.ts`, `src/ui/settingsModal.ts`, `src/ui/fieldGuideModal.ts`)**: Unified `FACTION_PITCH_CARDS` model wired across Start Screen, Settings allegiance switcher, and Grid Codex Chapter 03 Fleet Matrix.
- [x] **Headless Deterministic Balance Simulator (`src/factions/balanceSimulator.ts`, `scripts/run-balance-sim.ts`)**: 3,640 simulated battles (`seed=20260330`) passing all overall (`48.3%–51.3%`), per-slot (`44.0%–56.7%`), pairwise (`39.9%–60.1%`), and 2v2 coalition (`51.9%` vs `48.1%`) gates.
- [x] **Full Gate Suite (`npm run check` & `npm run balance:sim`)**:
  - `npm run typecheck`: exit `0`
  - `npm test` (Vitest): `49/49` test files, `379/379` tests passing
  - `npm run test:tools`, `npm run dup:candidates`, `npm run repeated:code`, `npm run build`: exit `0`
  - `npm run balance:sim`: exit `0` (all 4 balance gates green)
- [x] **Playwright Visual Verification (`python3 scripts/verify-visual.py`)**: exit `0` — `50/50` screenshots captured (`1280×720` + `1024×768` responsive checks), `0` console/page errors, `v0.033`, `4` canonical shaders, `0` runtime compiles, `0` budget violations, `cardScrollOverflow === 0`, `diplomacyUnclipped === true`, `pillsUnclipped === true`.
- [x] **Playwright Live Playtest (`python3 scripts/playtest-session.py`)**: exit `0` — `7/7` scenarios verified (`rightVistaClearRatio = 0.55`, 14s idle zero-unintended-rewards check, all 4 morph forms + flight/afterburner/shockwave, full Sovereign Core raid & liberation, Save/Load + Rogue Ironman single-slot, live Faction War, 5-tier difficulty & 4-faction home-territory peaceful spawn), `8/8` screenshots captured, `0` console/page errors, `4` canonical shaders, `0` runtime compiles.

---

## 8. Glow v0.034 — In-Game Interactive 3D Vehicle Hangar

- [x] **Interactive 3D Vehicle Hangar Modal (`src/ui/vehicleHangarModal.ts`, extends `BaseModal`)**:
  - **Live Direct Runtime Geometry**: Extracts vertex buffers (`position`, `normal`, `aEdgeDist`, `aBaseColor`, `aGlowColor`, `aMatParams`) directly at runtime from `buildFactionVehicleGeometry` and `buildFactionVehicleParts` (with canonical `hoverBaseY`/`hoverBobAmp`/`turretPivot` from `getFactionVehicleHangarLayout`), cached once in memory after first `open()` with immediate temporary `BufferGeometry.dispose()`.
  - **Isolated WebGL2 Tron Vector Renderer + 2D Canvas Fallback**: Self-contained modal `<canvas>` with ACES-inspired filmic lighting, `aEdgeDist` clean quad-edge suppression, Fresnel neon rim glow, Holo Wireframe toggle, glowing floor grid + turntable ring + forward chevron, live animated sub-parts (`spin`, `tumble`, `orbit`, `flutter`, `turret`, `cannonRecoil`), and 2D Canvas fallback — keeping Glow's main Three.js `ShaderRegistry` untouched (`4` canonical shaders, `0` runtime compiles).
  - **Clean GPU Lifecycle**: Lazy WebGL2 init on first `open()`, immediate `cancelAnimationFrame` on `close()`, and full GL VAO/VBO/program teardown on `dispose()`.
  - **Showcase & Synchronized 2×2 Compare 4 Factions Modes**: Drag/pinch orbit & zoom, double-click reset cam, Auto-Rotate / Holo Wire / Parts toggles, `Test Siege Recoil` on Siege Monoliths, 4×4 Faction × Slot matrix, balanced 1–5 stat bars, 9 telemetry tiles, animated sub-parts badges, full Faction Doctrine/Pitch card, 2×2 WebGL2 scissor comparison turntable at equalized 3D scale with 4-row telemetry table & one-click `Inspect`, and live `★ DECLARE ALLEGIANCE` button (unlocked on Start Screen & Sandbox, locked mid-run as `ALLEGIANCE LOCKED IN RUN`).
- [x] **Triggers, Hotkey & Debug Harness (`src/ui/hud.ts`, `src/ui/settingsModal.ts`, `src/app/inputBindings.ts`, `src/main.ts`, `src/app/debugHarness.ts`)**:
  - Start Screen 4-column utility bar (`SAVES`, `3D HANGAR`, `WHAT'S NEW`, `SETTINGS`) + compact `3D VIEW ↗` button on the Faction Pitch card header (zero added vertical height; `cardScrollOverflow === 0`).
  - `ESC` Pause / Settings Menu `◈ 3D VEHICLE HANGAR [I]` button, top-right HUD `3D [I]` trigger, and unused `KeyI` hotkey pausing gameplay simulation cleanly while open.
  - Debug Harness methods `openVehicleHangar(opts)`, `closeVehicleHangar()`, `isVehicleHangarOpen()`, `getVehicleHangarState()`, plus `vehicleHangarOpen` in `getStats()`.
- [x] **Release Verification (`v0.034`)**:
  - `npm run check`: exit `0` (`tsc --noEmit`, Vitest `50/50` files / `383/383` tests including `tests/vehicleHangarModal.test.ts`, `test:tools` `50/50` tests, `dup:candidates`, `repeated:code`, `vite build`).
  - `npm run balance:sim`: exit `0` (all 4 balance gates passing across 3,640 simulated battles).
  - `python3 scripts/verify-visual.py`: exit `0` — `52/52` screenshots captured (`1280×720` + `1024×768`), `0` console/page errors, `v0.034`, `4` canonical shaders, `0` runtime compiles, `0` budget violations, verified `51_vehicle_hangar_showcase.png` (`webgl2: true`, `16` cached meshes, `516` tris, `142` distinct canvas pixel values, unclipped at `1280×720` & `1024×768`) & `52_vehicle_hangar_compare.png` (`4` scissor quadrants, `4` comparison rows).
  - `python3 scripts/playtest-session.py`: exit `0` — `7/7` scenarios verified, `8/8` screenshots captured, `0` console/page errors, `4` canonical shaders, `0` runtime compiles, `v0.034`.

---

## 9. Glow v0.035 — All-Solid World Projectile Collision, Tunnel & Roof Occlusion, and Wall-Safe NPC Steering

- [x] **Full-Solid Triangle Raycasting (`src/world/meshWallCollider.ts`)**:
  - Indexed upward-facing solid surfaces (`surfaceTris` / `surfaceBounds` / `surfaceGrid`, `ny >= 0.70`: flat building roofs, megastructure decks, bridges, highway slabs, mountain overburden crests, and faceted terrain) alongside walls (`-0.45 < ny < 0.70`) and ceilings/undersides (`ny <= -0.45`) without altering horizontal driving physics (`resolveHorizontalCollision`) or ceiling sampling (`sampleCeiling`).
  - Upgraded `MeshWallCollider.raycast()` and added zero-allocation `raycastDistance()` with inline 3-axis slab tests and per-triangle AABB early rejects traversing walls, ceilings, and upward surfaces two-sidedly from any angle.
- [x] **Unified Multi-Sector `hasLineOfSight` & Player/AI Weapon Seals (`src/world/sectorManager.ts`, `src/actors/aiPilotSystem.ts`, `src/main.ts`, `src/player/energyBoltSystem.ts`)**:
  - Upgraded `SectorManager.raycastWalls()` to visit every active sector overlapping the ray segment (`forEachRaySegmentCollider`), added zero-allocation `raycastSolidDistance()`, and added unified `hasLineOfSight(from, to, targetMargin = 0.65, ignoreSourceId?)` combining triangle-accurate solid raycasting with a fine ~6m analytical terrain-ridge march (`4..24` samples), removing the old `dist <= 3.0` and `dist - 3.5` blind spots.
  - Wired `AiPilotSystem` in `src/main.ts` directly to `sectorManager.hasLineOfSight` with `ignoreSourceId` for self-target structure/Relay Gate sieges; fixed `SectorManager.raycast()` short-step (`< 2m`) analytical terrain marches; passed `bolt.prevPosition.y` as `referenceY` in `EnergyBoltSystem` for multi-level tunnels/overpasses.
- [x] **Hostile NPC & Peacekeeper LOS Gating, Bolt Termination & Wall-Safe Steering (`src/actors/actorSystem.ts`, `tests/projectileAndLosOcclusion.test.ts`)**:
  - Gated all `enforcer`, `interceptor`, `aegis_bastion`, `null_reaper` (including live telegraph cancellation if the target ducks behind a wall/tunnel/ridge), inter-faction skirmish, and `peacekeeper` firing on unified all-solid LOS.
  - Added per-step segment-vs-world collision (`raycastSolidDistance` + terrain check) plus wall-closer and thin-wall `hitRadius` reach-through guards to `updateHostileBolts` and `updatePeacekeeperBolts`.
  - Sealed hostile mob steering (`steerToward`) with horizontal wall push-out, ceiling/terrain clamps, and a final two-sided tangent-sliding segment barrier so drones can never phase through front- or back-facing tunnel walls, portal headwalls, ceilings, or roofs (while preserving smooth Relay Gate dispatch & docking).
  - Added `tests/projectileAndLosOcclusion.test.ts` verifying real Mountain Tunnel side walls/ceilings/open portals, flat roofs (`ny >= 0.70`), undersides (`ny <= -0.45`), close-range (`< 3m` & `< 1m`) walls, terrain ridges, hostile NPCs + Null-Reaper telegraph cancel + in-flight bolts + steering, Peacekeepers, AI Pilots, and player `EnergyBoltSystem` / `SeismicCannonSystem` / `BeamCutterSystem`.
- [x] **Release Verification (`v0.035`)**:
  - `npm run check`: exit `0` (`tsc --noEmit`, Vitest `51/51` files / `387/387` tests including `tests/projectileAndLosOcclusion.test.ts`, `test:tools` `50/50` tests, `dup:candidates`, `repeated:code`, `vite build`).
  - `npm run balance:sim`: exit `0` (all 4 balance gates passing across `3,640` simulated battles).
  - `python3 scripts/verify-visual.py`: exit `0` — `52/52` screenshots captured (`1280×720` + `1024×768`), `0` console/page errors, `v0.035`, `4` canonical shaders, `0` runtime compiles, `0` budget violations.
  - `python3 scripts/playtest-session.py`: exit `0` — `7/7` scenarios verified, `8/8` screenshots captured, `0` console/page errors, `4` canonical shaders, `0` runtime compiles, `v0.035`.

---

## 10. Glow v0.036 — Faction-Aware Title Start & Save Resume, Strict Single-Vehicle Visibility, and Live HUD Weapon Readout Sync

- [x] **Faction-Aware Start Screen Resume (`src/persistence/saveStore.ts`, `src/main.ts`)**:
  - Added pure helpers `doesSaveMatchAllegiance()` and `resolveTitleStartResumeSlot()` in `src/persistence/saveStore.ts` so `startMode()` in `src/main.ts` only auto-resumes an existing Normal/Rogue save when that save's allegiance matches the player's currently selected `allegianceFaction` on the Start Screen (via Start Screen Allegiance pills, 3D Vehicle Hangar `★ DECLARE ALLEGIANCE`, or Settings `FACTION ALLEGIANCE`).
  - Choosing a new faction when an older save exists for a different faction now starts a clean run in the newly selected faction's home territory and unique 3D starter vehicle (`Silkblade Runner`, `Vector Strider`, `Forge Ram`, or `Astrolabe Chariot`) while preserving earlier saves intact in `SAVES`.
  - Hardened `applyPlayerFactionVehicles()` in `src/main.ts` to hide all non-active visuals across all 4 factions so strictly one `(factionId, activeFormId)` 3D vehicle is ever visible in the scene.
- [x] **Faction-Aware Title Mode Badges & HUD Form Strip Weapon Sync (`src/ui/hud.ts`, `src/main.ts`)**:
  - Updated `GlowHud.setSaveSlotsSummary()` and `GlowHud.setTitleRunSetup()` to share `refreshTitleSaveBadges()`, immediately switching the `NORMAL` and `ROGUE` Title Screen buttons between `CONTINUE ◇ WVR: <save>` (when the save matches the selected faction) and `NEW RUN · ▲ REC` / `NEW IRONMAN · ▲ REC` (showing the chosen faction's starter vehicle name when allegiance differs from the saved run).
  - Fixed `GlowHud.renderFormStrip()` cache signature (`lastFormStripSignature`) to include `shortLabel`, `displayName`, `weaponLabel`, and `accentColor` so switching factions immediately updates the bottom HUD weapon readout (`SILK PULSE BOLT`, `LATTICE RAIL-BOLT`, `TWIN-SLUG AUTOCANNON`, `HARMONIC BOLT`) instead of staying stuck on Weavers' weapon name.
- [x] **Regression Tests & Live Playwright Verification (`tests/factionStartVehicle.test.ts`, `scripts/playtest-session.py`)**:
  - Added `tests/factionStartVehicle.test.ts` verifying all 4 distinct 3D faction starter meshes, `doesSaveMatchAllegiance` / `resolveTitleStartResumeSlot` across matching, mismatched, and legacy saves, dynamic Title Screen resume/new-run badges, and live HUD form-strip weapon label updates.
  - Added Scenario 7e in `scripts/playtest-session.py` exercising real UI clicks (`Reclaimers` & `Archivists` Start Screen pills + `Architects` via 3D Hangar `★ DECLARE ALLEGIANCE`) with an existing autosave from another faction and asserting exact `allegianceFaction`, `activeVehicleId`, `activeVehicleName`, `biomeId`, `NEW RUN` badge, and live `[data-ref="formWeapon"]` text.
- [x] **Release Verification (`v0.036`)**:
  - `npm run check`: exit `0` (`tsc --noEmit`, Vitest `52/52` files / `391/391` tests including `tests/factionStartVehicle.test.ts`, `test:tools` `50/50` tests, `dup:candidates`, `repeated:code`, `vite build`).
  - `npm run balance:sim`: exit `0` (all 4 balance gates passing across 3,640 simulated battles).
  - `python3 scripts/verify-visual.py`: exit `0` — `52/52` screenshots captured (`1280×720` + `1024×768`), `0` console/page errors, `v0.036`, `4` canonical shaders, `0` runtime compiles, `0` budget violations.
  - `python3 scripts/playtest-session.py`: exit `0` — `7/7` scenarios verified (including Scenario 7e), `8/8` screenshots captured, `0` console/page errors, `4` canonical shaders, `0` runtime compiles, `v0.036`.

---

## 11. Glow v0.037 — Canonical Entity Motion (`moveEntity`), Unified Projectile Stepping (`stepProjectile`), Zero Wall-Clipping Across All Mobs & World Laws Enforcement

- [x] **Single Canonical `moveEntity(...)` & `WorldBody` (`src/world/entityMotion.ts`, `src/world/sectorManager.ts`, `src/world/meshWallCollider.ts`, `src/world/architecture/mountainTunnel.ts`)**:
  - Centralized ALL non-player 3D solid-world movement behind one zero-allocation `SectorManager.moveEntity(...)` gateway: 2-iteration two-sided solid sweep-and-slide (`raycastSolidInto`), horizontal hull push-out with zero-crossing ray guard, overhead ceiling clearance (`sampleCeiling`), terrain floor clamp, final full-pad zero-crossing barrier, and selective `ignoreSourceId` (used ONLY for a mob exiting/docking at its own Relay Gate within 12m, never ignoring tunnel walls/mountains/other buildings).
  - Sealed EVERY moving entity class: `harvester` & `builder` utility drones (previously exempted from wall collision), Neutral `peacekeeper` sentinels, hostile `enforcer` / `interceptor` / `aegis_bastion` / `null_reaper` (including stunned drift & kinetic knockback), all 4 `AiPilotSystem` vehicle forms (`cycle`, `hover_prism`, `delta_wing`, `siege_monolith`), `QuantaSystem` shards (plus LOS-gated magnetic pull), `DestructionSystem` tumbling debris, and `CourierPacketFx` companion orbs.
  - Rooted interior Mountain Bore Tunnel liner side walls deep into bedrock (`dy = -8.0m` below road deck instead of `-0.6m`) so ground-hugging entities can never slip underneath tunnel walls, tightened `isPointInsideTunnelBore()` so outside pilots never snap into tunnels, and moved `ORIGIN_GROUND_Y` / `TERRAIN_CELL_SIZE` into leaf module `src/world/sectorTypes.ts` to prevent circular bundle TDZ.
- [x] **Single Canonical `stepProjectile(...)` & `ProjectileBody` (`src/world/entityMotion.ts`, `src/actors/actorSystem.ts`, `src/player/energyBoltSystem.ts`, `src/player/seismicCannonSystem.ts`)**:
  - Unified projectile world-collision stepping across hostile NPC bolts, Peacekeeper bolts, player Energy Bolts, and Seismic Cannon shells behind one zero-allocation `stepProjectile(...)` + `testProjectileSegmentTarget(...)` contract, tightened `hasLineOfSight` start offset (`0.05m`), and guarded Interceptor wingtip bolt origins against curved-wall poke-through.
- [x] **By-Construction World Laws Enforcement (`AGENTS.md`, `tests/worldLaws.test.ts`, `tests/mobWallCollision.test.ts`)**:
  - Compile-time encapsulated `ActorEntity`, `HostileBolt`, `ActiveBolt`, `PooledShell`, and `PooledQuanta` spatial positions behind `WorldBody` / `ProjectileBody` (`readonly position: ReadonlyVec3`) with canonical pointer comments.
  - Added `/home/antigravity/ArndRosemeier/Glow/AGENTS.md` documenting Glow's World Laws canonical entrypoints and 4-gate verification loop, `tests/worldLaws.test.ts` static architectural guard tests, and `tests/mobWallCollision.test.ts` end-to-end zero-clipping regression tests across every moving entity type.
- [x] **Release Verification (`v0.037`)**:
  - `npm run check`: exit `0` (`tsc --noEmit`, Vitest `54/54` files / `401/401` tests including `tests/mobWallCollision.test.ts` & `tests/worldLaws.test.ts`, `test:tools` `50/50` tests, `dup:candidates`, `repeated:code`, `vite build`).
  - `npm run balance:sim`: exit `0` (all 4 balance gates passing across 3,640 simulated battles).
  - `python3 scripts/verify-visual.py`: exit `0` — `52/52` screenshots captured (`1280×720` + `1024×768`), `0` console/page errors, `v0.037`, `4` canonical shaders, `0` runtime compiles, `0` budget violations.
  - `python3 scripts/playtest-session.py`: exit `0` — `7/7` scenarios verified, `8/8` screenshots captured, `0` console/page errors, `4` canonical shaders, `0` runtime compiles, `v0.037`.

---

## 12. Glow v0.038 — Unmistakable Luminous World Perimeter Energy Barrier, Corner Containment Spires & Unified Physics Alignment

- [x] **Multi-Layered Tron World Perimeter Energy Barrier (`src/world/perimeterBarrier.ts`, `src/main.ts`, `src/app/debugHarness.ts`)**:
  - Replaced the invisible map edge with a towering, unmistakable 4-sided containment energy wall spanning `-28m` below canyon valley floors up to `+192m` past Delta-Wing flight altitude along all `12.8 km` of the `±1600m` Grid border — strictly on canonical `tronRibbonEffect` + `tronVectorSurface` shaders (`4` shaders, `0` runtime compiles, `12,726` total tris across all 4 walls + hardware):
    - **Layer A**: 5-tier translucent ruby-crimson containment curtain (`mode: 'ribbon'`) with travelling vertical harmonic shimmer waves and crisp tier rim highlights.
    - **Layer B**: Razor-sharp horizontal containment laser rails (`7` elevation tiers), dense eye-level diamond/chevron warning lattice (`2..32m`), monumental mid/sky diamond cross-braces (`32..190m`), and vertical emitter phase columns aligned to every Perimeter Rim Beacon (`mode: 'bolt'`).
    - **Layer C**: Dynamic localized proximity deflection field (`3` concentric hexagonal shield rings + flanking `<<`/`>>` warning chevrons + jewel repulsion core) that glides directly abreast of the player inside `140m` while smoothly dissolving far walls beyond `1040m` (zero per-frame heap allocations).
    - **Layer D**: Single-draw-call `VectorMeshBuilder` architectural hardware featuring `4` monumental Corner Containment Bastion Spires at `(±1600, ±1600)` rising to `+194m`, grounded obsidian-crimson emitter sills, elevated beacon cross-conduit girders, and quadrant-tinted faction couplers.
- [x] **Exact Single-Source-of-Truth Physics Alignment (`src/world/gridGeography.ts`, `src/world/entityMotion.ts`, `src/world/sectorManager.ts`, `AGENTS.md`, `tests/perimeterBarrier.test.ts`)**:
  - Exported canonical `GRID_PERIMETER_BARRIER_EXTENT` (`= GRID_HALF_EXTENT = 1600`), unified player perimeter clamping (`FORM_COLLISION_RADIUS[activeFormId] + 0.35m`), aligned all Perimeter Rim Beacons onto `±1600m`, enforced `±(GRID_PERIMETER_BARRIER_EXTENT - radius)` clamping in `moveEntity` and exact `±1600m` barrier plane impacts in `stepProjectile`, documented the seam in `AGENTS.md`, and added `tests/perimeterBarrier.test.ts` (6 tests covering `auditGeometry`, 4-wall alignment, vertical coverage, entity/projectile bounds, proximity ramp, and canonical shader compliance).
- [x] **Visual Inspection & Release Verification (`v0.038`)**:
  - Added Shot 53 (`53_perimeter_energy_barrier.png`) in `scripts/verify-visual.py`, visually inspected the initial capture, tuned additive bloom intensity/opacity and slimmed laser lattice + proximity hexagon line widths to eliminate sky glare washout, and re-verified the crisp final Shot 53 + spotless `01_boot_overlay.png`.
  - `npm run check`: exit `0` (`tsc --noEmit`, Vitest `55/55` files / `407/407` tests including `tests/perimeterBarrier.test.ts`, `test:tools` `50/50` tests, `dup:candidates`, `repeated:code`, `vite build`).
  - `npm run balance:sim`: exit `0` (all 4 balance gates passing across 3,640 simulated battles).
  - `python3 scripts/verify-visual.py`: exit `0` — `53/53` screenshots captured (`1280×720` + `1024×768`), `0` console/page errors, `v0.038`, `4` canonical shaders, `0` runtime compiles, `0` budget violations.
  - `python3 scripts/playtest-session.py`: exit `0` — `7/7` scenarios verified, `8/8` screenshots captured, `0` console/page errors, `4` canonical shaders, `0` runtime compiles, `v0.038`.

---

## 13. Glow v0.039 — Tactical World Map & Minimap 60 FPS Performance Overhaul

- [x] **Lazy Static Analytical Highway & Viaduct Cache (`src/ui/worldMapData.ts`)**:
  - Replaced per-frame `evaluateNSHighway` / `evaluateEWHighway` (`3× evalGroundedCorridorHeight` per sample = `75,000–327,000` terrain noise evaluations/frame on World Map and `~30,000`/frame on Corner Minimap) with a bounded lazy chunk cache keyed by `(seed, isNS, gridIndex, chunkIndex)` (`24m` canonical step, `960m` span per chunk, `MAX_HIGHWAY_CACHE_ENTRIES = 1024`), built once via `evaluateHighwayLateral` (0 noise) + single-pass `evaluateHighwayHeight` + single midpoint `evalBaseTerrainHeight`.
  - Batched all arterial highway splines into one `beginPath()`/`stroke()`, reused module-level `viaductScratch` and precomputed octagon hub unit tables (`HUB_OCTAGON_COS`/`HUB_OCTAGON_SIN`), and cached `drawPlayerArrow` FOV radial `CanvasGradient`s per context by rounded radius.
- [x] **Offscreen Static Atlas Layer & 5-Bucket Batched Topography (`src/ui/worldMapModal.ts`, `src/ui/worldMapData.ts`, `src/ui/minimap.ts`)**:
  - Split `WorldMapModal.render()` into an offscreen `staticCanvas` (quadrants, frontier cross, perimeter rim, single-path batched blueprint grid, Nexus ring, 16 checkpoints, explored sectors, topography, cached highways, and static landmarks — rebuilt ONLY when `(panX, panZ, zoomPxPerMeter, cssW, cssH, dpr, seed, store.version)` changes) blitted beneath a lightweight dynamic overlay (pulsing gates/shrines/vaults/grand plans/centerpieces, Sovereign Cores, actors, pings, signals, match circuits, remote/AI pilots, player chevron, compass).
  - Quantized `drawSectorTopography()` valley/alpine elevation shading into `5` precomputed opacity buckets (≤5 `ctx.fill()` passes, `0` per-cell string/tuple allocations) using reusable scratch vertex projection arrays (`TOPO_SCR_X`/`TOPO_SCR_Y`) and fast elevation-range early skip.
- [x] **Zero Input/Layout Thrashing, Diff-Guarded Store Sync & GPU Relief (`src/ui/worldMapModal.ts`, `src/ui/worldMapData.ts`, `src/main.ts`, `tests/worldMapPerf.test.ts`)**:
  - Replaced synchronous `render()` calls inside `wheel` and `mousemove` DOM events with RAF-paced dirty rendering (`open()` still renders immediately), cached viewport metrics via `ResizeObserver` + `open()` + `resize` (`0` per-frame `getBoundingClientRect()` calls), throttled hover tooltips to `≤5 Hz` on cursor/camera/store change restricted to the cursor's `3×3` sector neighborhood with dirty-checked DOM updates, and disabled `.glow-worldmap-panel` `backdrop-filter: blur(16px)` GPU readback (`background: rgba(3, 7, 15, 0.96)`).
  - Added monotonic `WorldMapStore.version`, diff-guarded `syncFromSectorManager()`, and cached `getExploredSectors()` reference; throttled `renderTacticalMaps` store sync in `src/main.ts` to `~4 Hz` (plus immediate sync on map open, sector transitions, destruction, and site claims), skipped hidden Corner Minimap updates while `worldMapModal.isOpen`, and throttled single-player 3D WebGL2 + bloom background rendering to `~3 Hz` while the World Map is open.
  - Added `tests/worldMapPerf.test.ts` (5 tests) verifying `0` terrain evaluations on highway cache hits with byte-identical strokes, `≤5` topography fills per sector, `WorldMapStore.version` stability & cached array identity, FOV gradient caching, and a full `400`-sector `3.2 km × 3.2 km` atlas pass at min zoom (`0.22 px/m`) averaging **`1.35 ms`** (`0` terrain evals).
- [x] **Visual Inspection & Release Verification (`v0.039`)**:
  - Visually inspected `reports/visual/13_tactical_world_map.png` and `reports/visual/35_prism_crown_and_map.png` confirming zero regressions across highways, viaducts, batched topography, contours, quadrants, Nexus, checkpoints, landmarks, dynamic POIs, legend, and Corner Minimap.
  - `npm run check`: exit `0` (`tsc --noEmit`, Vitest `56/56` files / `412/412` tests including `tests/worldMapPerf.test.ts`, `test:tools` `50/50` tests, `dup:candidates`, `repeated:code`, `vite build`).
  - `npm run balance:sim`: exit `0` (all 4 balance gates passing across `3,640` simulated battles).
  - `python3 scripts/verify-visual.py`: exit `0` — `53/53` screenshots captured (`1280×720` + `1024×768`), `0` console/page errors, `v0.039`, `4` canonical shaders, `0` runtime compiles, `0` budget violations.
  - `python3 scripts/playtest-session.py`: exit `0` — `7/7` scenarios verified, `8/8` screenshots captured, `0` console/page errors, `4` canonical shaders, `0` runtime compiles, `v0.039`.

---

## 14. Glow v0.040 — `[Q]` Signature Active Abilities for All 16 Vehicles & All-4-Slot Anti-Air & Aiming Overhaul

- [x] **`[Q]` Signature Active Abilities for All 16 Vehicles — Single Canonical Seam (`src/factions/factionVehicles.ts`, `src/player/vehicleAbilitySystem.ts`, `src/player/cycleController.ts`, `src/actors/actorSystem.ts`, `src/app/inputBindings.ts`, `AGENTS.md`)**:
  - Added frozen `secondaryAbility: FactionVehicleAbilitySpec` to all 16 faction vehicles:
    - **Weavers**: `Phase Slip-Dash` (`Silkblade Runner`), `Refraction Decoy` (`Prism Glider`), `Vector Snap-Boost` (`Zephyr Kite`), `Lancet Fan Barrage` (`Spire Weaver`).
    - **Architects**: `Tactical Lock-Pulse` (`Vector Strider`), `Focal Overcharge` (`Lattice Lens`), `Multi-Lock Matrix` (`Orthogon Hawk`), `Hardlight Aegis Wall` (`Monolith Cube`, blocks incoming hostile bolts while letting player shots pass through).
    - **Reclaimers**: `Slag-Thruster Ram` (`Forge Ram`), `Molten Vent` (`Crucible Skiff`), `Flak Airburst Barrage` (`Slag Gunship`, 5-shell forward mid-air proximity flak spread with zero downward bombs), `Overpressure Nova` (`Foundry Dreadnought`).
    - **Archivists**: `Harmonic Surge` (`Astrolabe Chariot`), `Sanctuary Ward Dome` (`Sanctuary Vessel`, 14m intercept dome + shield recharge), `Solar Disruptor Wave` (`Solaris Seraph`), `Astrolabe Convergence` (`Vault Sovereign`).
  - Created `VehicleAbilitySystem` (`src/player/vehicleAbilitySystem.ts`) pre-allocated before `pipeline.prewarm()` (`4` canonical shaders, `0` runtime compiles), using pooled `ProjectileBody` projectiles and zero-allocation per-frame `update()` + `interceptsHostileProjectile()`. Documented the seam in `AGENTS.md` and guarded it in `tests/worldLaws.test.ts`.
  - Bound `KeyQ` to `onTriggerVehicleAbility` and moved `onClearTargetLock` cleanly to `Shift+Tab` and `Backquote`.
- [x] **All-4-Slot Anti-Air & Aiming Overhaul (`src/player/cameraRig.ts`, `src/player/targetingSystem.ts`, `src/player/beamCutterSystem.ts`, `src/player/energyBoltSystem.ts`, `src/player/seismicCannonSystem.ts`, `src/player/formShared.ts`, `src/main.ts`)**:
  - Leveled neutral 3P downward camera pitch across all 4 slots (`~-0.86°..-1.26°`), widened upper `reticleNdc.y` clamp (`[-0.34, +0.46]`), paused upward `lookPitchOffset` auto-recenter when pitching upward (`> 0.05`) or locked/firing, and routed `hover_prism` RMB vertical drag to `onCameraPitchDelta`.
  - Widened `TargetingSystem` soft auto-lock cone (`16° → 24°` + `32°` airborne upward tolerance) and Delta multi-lock cone (`24° → 34°`), passing active weapon projectile speed per form (`Infinity` for Beam Cutter, `seismicCannonSystem.speed` for Siege Monolith).
  - Wired locked `overrideAimPoint` tracking (range + forward cone + LOS guarded) + faction `splashRadius` (`Crucible Skiff 5.8m`, `Sanctuary Vessel 1.9m`) into `BeamCutterSystem`, predictive `computeInterceptPoint` lead (`predictive` vs `homing`) into `tryFireShatterSalvo`, locked predictive lead + gravity-arc compensation into `tryFireSeismicCannon`, and a shared LOS-guarded mid-air proximity airburst/flak fuse (`findProximityAirburstTarget`) for splash bolts and all Siege Monolith shells.
- [x] **Headless Balance Re-Verification & UI Surfacing (`src/factions/balanceSimulator.ts`, `src/ui/hud.ts`, `src/ui/vehicleHangarModal.ts`, `tests/vehicleAbilitiesAndAntiAir.test.ts`)**:
  - Modeled all 16 `[Q]` abilities directly from `spec.secondaryAbility` in `balanceSimulator.ts`, passing all 4 balance gates across `3,640` deterministic battles (`48.1%–52.8%` overall, `42.9%–56.0%` per slot, `35.6%–64.4%` pairwise, `49.4% / 50.6%` 2v2 coalition).
  - Added clickable `[Q]` Ability Pill inside the bottom HUD form strip (`src/ui/hud.ts`) plus `Q Ability` in bottom-left hints, and surfaced every vehicle's `[Q]` Signature Ability card in the 3D Vehicle Hangar Showcase (`src/ui/vehicleHangarModal.ts`).
- [x] **Visual Inspection & Release Verification (`v0.040`)**:
  - Visually inspected `reports/visual/01_boot_overlay.png`, `reports/visual/02_origami_3p_spawn.png`, `reports/visual/30_tablet_touch_controls.png`, and `reports/visual/51_vehicle_hangar_showcase.png` confirming crisp `[Q]` Ability Pill on desktop & tablet touch, leveled 3P horizon, Hangar Showcase `[Q]` ability card, and zero clipping/overlap.
  - `npm run check`: exit `0` (`tsc --noEmit`, Vitest `57/57` files / `419/419` tests including `tests/vehicleAbilitiesAndAntiAir.test.ts`, `test:tools` `50/50` tests, `dup:candidates`, `repeated:code`, `vite build`).
  - `npm run balance:sim`: exit `0` (all 4 balance gates passing across `3,640` deterministic battles).
  - `python3 scripts/verify-visual.py`: exit `0` — `53/53` screenshots captured (`1280×720` + `1024×768`), `0` console/page errors, `v0.040`, `4` canonical shaders, `0` runtime compiles, `0` budget violations.
  - `python3 scripts/playtest-session.py`: exit `0` — `7/7` scenarios verified, `8/8` screenshots captured, `0` console/page errors, `4` canonical shaders, `0` runtime compiles, `v0.040`.

---

## 15. Glow v0.041 — Coalition Multiplayer Overhaul (2-Column Coalition War Room & 4 Host-Selectable Room Rules)

- [x] **Unified Coalition War Engine — Single Canonical Multiplayer Seam (`src/net/matchModes.ts`, `src/net/protocol.ts`, `src/net/session.ts`, `src/net/matchModeVisuals.ts`, `AGENTS.md`)**:
  - Retired the legacy `Light-Run`, `Prism Crown`, and 4-way FFA `Faction War` minigames cleanly and replaced them with the single canonical Coalition War Engine (`MatchModeController` + `CoalitionRoomRules`), preserving GameHub WebSocket transport, up to 8 human players, `?room=CODE` invite URLs, host migration, 44-byte binary poses, and batched AI pose sync.
  - Added all **4 Host-Selectable Room Rules** working seamlessly both online (GameHub rooms) and solo offline:
    1. **Campaign (`campaignStyle`)**: `grid_war` (persistent 3.2 km open world, 16 captureable Border Checkpoints, Relay Gates, and Sovereign Citadels with `Next Wave` progression; Neutral Nexus stays a Peacekeeper sanctuary) or `citadel_assault` (timed 12 min 3-phase coalition match: Border Clash → periodic central Nexus Conduit Surge → Citadel Siege, ending on shattering both enemy Citadels or timer dominance).
    2. **Diplomacy (`combatRule`)**: `coalition_pvp` (lethal opposing-coalition PvP with ally friendly-fire immunity), `coop_alliance` (human/allied co-op with friendly fire blocked vs boosted enemy coalition AI fleets), or `free_for_all` (4-way every-faction-for-itself combat & scoring).
    3. **Unlocks (`unlockRule`)**: `all_unlocked` (all 4 unique faction vehicles `[1]`–`[4]` immediately unlocked), `fast_match` (rapid slot unlocks via match War-Progress from checkpoints, gates, kills, and Nexus Surges), or `keep_save` (bring solo unlocks into the shared Grid).
    4. **AI Backfill (`aiBackfill`)**: `auto_balance` (fills missing factions evenly across both coalitions for 1–8 human rooms), `full_war` (6 balanced AI commanders: 3 Harmonic Pact, 3 Iron Concord), `skirmish` (4 AI commanders: 1 per faction), or `humans_only` (0 AI).
  - Pre-allocated canonical `tronRibbonEffect` **Nexus Conduit Surge Beacon** (140m column + 45m capture ring) and **Frontline Objective Target Beacon** (116m column + scalable capture ring) in `MatchModeVisuals` before `pipeline.prewarm()` (`4` canonical shaders, `0` runtime compiles).
- [x] **Live Strategic World Objectives, AI Backfill & Tactical World Map Frontline Sync (`src/actors/aiPilotSystem.ts`, `src/ui/worldMapData.ts`, `src/ui/worldMapModal.ts`, `src/ui/minimap.ts`, `src/main.ts`)**:
  - All 16 canonical Border Checkpoints (`36m` capture radius, `6s` uncontested capture, contested pause, monotonic `checkpointRevision`) shift live ownership across `MatchModeController` and `WorldMapStore.syncCheckpointOwnership` (diff-guarded static atlas version bump only on actual flip).
  - Wired `applyCoalitionBackfill` and `canPilotDamagePilot` / `areFactionsHostileUnderRule` into `AiPilotSystem` and `main.ts` so AI commanders dynamically fill missing factions, pursue active Nexus Surges & enemy checkpoints/gates, and enforce exact diplomacy rules with zero friendly fire.
- [x] **2-Column Coalition War Room Lobby & Frontline HUD (`src/ui/multiplayerModal.ts`, `src/ui/matchHud.ts`)**:
  - Redesigned `[P]` into a 2-column `HARMONIC PACT` (`◇ Weavers` + `◎ Archivists`) vs `IRON CONCORD` (`▣ Architects` + `▲ Reclaimers`) Coalition War Room fitting cleanly at both `1280×720` and `1024×768` with instant clickable faction switching, embedded `◈ 3D HANGAR` shortcut, live human + AI roster chips, compact room bar, 2×2 host-selectable rule strips (read-only for non-host guests), and `LAUNCH / DEPLOY`.
  - Upgraded `MatchHud` into a crisp top-right Coalition Frontline HUD displaying the Harmonic Pact vs Iron Concord dominance tug-of-war bar (or 4-faction FFA bars), Border Checkpoints held, Sovereign Citadels standing (`2/2 · 2/2`), active rule badges, Nexus Surge countdown/capture bar, Fast-Match unlock progress bar, 3D projected Objective Waypoint, Mode Briefing banner, and Victory breakdown with `REMATCH` / `NEXT WAVE`.
- [x] **Visual Inspection & Release Verification (`v0.041`)**:
  - Visually inspected `reports/visual/32_multiplayer_lobby_modal.png`, `reports/visual/34_coalition_grid_war_frontline.png`, `reports/visual/35_citadel_assault_nexus_surge.png`, `reports/visual/41_mode_briefing_and_waypoint.png`, `reports/visual/13_tactical_world_map.png`, and `reports/playtest/pt08_live_match_playtest.png`; spotted and fixed a 2-line wrap on `CITADELS 2/2 · 2/2` in `.glow-match-stat-cell` (`src/ui/matchHud.ts`) and re-verified clean single-line alignment.
  - `npm run check`: exit `0` (`tsc --noEmit`, Vitest `57/57` files / `419/419` tests, `test:tools` `50/50` tests, `dup:candidates`, `repeated:code`, `vite build`).
  - `npm run balance:sim`: exit `0` (all 4 balance gates passing across `3,640` deterministic battles).
  - `python3 scripts/verify-visual.py`: exit `0` — `53/53` screenshots captured (`1280×720` + `1024×768`), `0` console/page errors, `v0.041`, `4` canonical shaders, `0` runtime compiles, `0` budget violations.
  - `python3 scripts/playtest-session.py`: exit `0` — `7/7` scenarios verified (Scenario 6 migrated to live Coalition Citadel Assault + autosave safety), `8/8` screenshots captured, `0` console/page errors, `4` canonical shaders, `0` runtime compiles, `v0.041`.

---

## 16. Glow v0.042 — Unified 3D Camera-Direction Flight for All Hover & Delta-Wing Flyers

- [x] **Unified 3D Camera-Direction Flight for Slot `[2]` Hover Vehicles (`src/player/cycleController.ts`, `src/player/types.ts`, `src/main.ts`)**:
  - Added `PlayerInputState.cameraPitch` fed from active forward-aligned `cameraRig.pitchOffset` (strictly excluded while peeking with `Alt`/`MMB` free-look or sideways orbit yaw `>= 0.35 rad`).
  - Upgraded `CycleController.updateHoverPrism()` so all 4 Slot `[2]` hover vehicles (`Prism Glider`, `Lattice Lens`, `Crucible Skiff`, `Sanctuary Vessel`) decompose `W`/`S` thrust cleanly along the 3D camera forward vector (`cos(pitch)` horizontal, `sin(pitch)` vertical, with a `±0.03 rad` `FLYER_CAMERA_PITCH_DEADZONE` around level), tilt the chassis nose smoothly into climbs and dives, hold altitude stably on `W`/`S` release, preserve additive `Space`/`C` vertical controls, and enforce terrain floor cushions and tunnel ceiling clamps.
- [x] **Synchronized Camera & Flight Pitch for Slot `[3]` Delta-Wing Flyers (`src/player/cycleController.ts`, `src/player/cameraRig.ts`, `src/main.ts`)**:
  - Upgraded `CycleController.updateDeltaWing()` so all 4 Slot `[3]` flyers (`Zephyr Kite`, `Orthogon Hawk`, `Slag Gunship`, `Solaris Seraph`) smoothly align 3D flight pitch with active `cameraPitch` across RMB drag, pointer-lock, and touch drag while preserving `invertFlightPitch`, `Space`/`C` climb/dive trim, climb energy & dive recovery tradeoffs, and the `150m` soft atmospheric ceiling.
  - Updated `CameraRig` to disable pitch auto-recenter for flying/hovering forms (`hover_prism`, `delta_wing`), widen symmetric pitch clamps (`-0.68..+0.72 rad`), add `applyPitchRadians()` and `decayLookPitchOffset()`, and blend Delta Wing camera pitch without double-pitching; ground forms (`cycle`, `siege_monolith`) remain strictly grounded.
  - Refreshed Slot `[2]` / `[3]` `controlHint` strings in `src/player/hoverPrismForm.ts`, `src/player/deltaWingForm.ts`, and `src/player/factionVehicleVisuals.ts`.
- [x] **Regression Coverage & 4-Gate Release Verification (`v0.042`, `tests/flyerCameraFlight.test.ts`)**:
  - Added dedicated unit tests verifying camera-directed climbing, diving, floor cushion clamping, tunnel ceiling clamping, reverse flight, hover stability, deadzone, `Space`/`C`, `CameraRig` pitch sync without double-pitching or auto-recenter, and ground-vehicle invariance.
  - `npm run check`: exit `0` (`tsc --noEmit`, Vitest `58/58` files / `423/423` tests, `test:tools` `50/50` tests, `dup:candidates`, `repeated:code`, `vite build`).
  - `npm run balance:sim`: exit `0` (all 4 balance gates passing across `3,640` deterministic battles).
  - `python3 scripts/verify-visual.py`: exit `0` — `53/53` screenshots captured, `0` console/page errors, `v0.042`, `4` canonical shaders, `0` runtime compiles, `0` budget violations.
  - `python3 scripts/playtest-session.py`: exit `0` — `7/7` scenarios verified, `8/8` screenshots captured, `0` console/page errors, `4` canonical shaders, `0` runtime compiles, `v0.042`.

---

## 17. Glow v0.043 — Competitive Arena Modes (`Capture the Flag` & `Limited-Lives Tournament`), Dynamic Arena Barrier + Overhead Ceiling, Neutral Warden Retaliation & AI-Replaceable Difficulty Slots

- [x] **Two New Competitive Modes & 100% AI-Replaceable 5-Tier Difficulty Slots (`src/net/matchModes.ts`, `src/net/protocol.ts`, `src/net/session.ts`, `src/net/remotePlayers.ts`, `src/net/matchModeVisuals.ts`, `src/actors/aiPilotSystem.ts`)**:
  - Extended canonical `MatchModeController` & `CoalitionRoomRules` alongside intact `grid_war` & `citadel_assault` with:
    - **`capture_the_flag`**: symmetrical hardlight flag stands (`±arenaHalfExtent * 0.62`), opponents-only pickup with NO friendly touch-return/put-back, heavy carrier `-40%` speed (`0.60×` cruise & boost) + `30m` AGL altitude cap on `hover_prism` & `delta_wing` for both human and AI carriers, live ground drop on carrier death/disconnect, zero-deadlock capture scoring to `3` or `5` captures (`scoreLimit`), and pre-allocated 3D Flag Stands & Beacons (`tronRibbonEffect`, `0` new shaders).
    - **`stock_tournament`**: host-selectable `3` / `5` / `7` lives (`stockLives`) per contender in both Free-For-All and 2v2 Coalition Teams, elimination at `0` lives with spectator orbit view, and last-standing victory.
    - **Host-Selectable Arena Size & 5-Tier AI Difficulty**: `arenaSize` (`small: 600m`, `medium: 1200m`, `large: 2400m`) and `aiDifficulty` (`zen`, `calm`, `standard`, `veteran`, `apex`) across all 4 modes, scaling `AiPilotSystem` reaction/accuracy/lead/fire cadence/objective urgency and seamlessly refilling slots as humans join or disconnect.
- [x] **Dynamic Shrunk Perimeter Barrier, Visible Overhead Arena Ceiling & Ground Anti-Air Camera Pitch (`src/world/perimeterBarrier.ts`, `src/world/sectorManager.ts`, `src/world/entityMotion.ts`, `src/world/gridGeography.ts`, `src/player/cycleController.ts`, `src/player/cameraRig.ts`)**:
  - Parameterized `PerimeterBarrierSystem.setActiveHalfExtent(halfExtent, overheadCeilingAgl, baselineY)` and `SectorManager.setActiveArenaBounds()` so the canonical ruby-crimson containment barrier shrinks flush to `±300m / ±600m / ±1200m` across player clamping, `moveEntity`, and `stepProjectile` (restoring cleanly to `±1600m` in open-world modes), accompanied by a pre-allocated translucent `65m` AGL Overhead Energy Ceiling (`4` canonical shaders, `0` runtime compiles).
  - Raised ground vehicle (`cycle` & `siege_monolith`) upward look pitch clamp to `+1.15 rad` (`+66°`, total `+1.22 rad`), eliminating vertical anti-air blind cones.
- [x] **Pure Neutral Ground, Max-Min Furthest-Safe Respawn, Neutral Warden Retaliation & UI/Map Overlays (`src/actors/actorSystem.ts`, `src/ui/multiplayerModal.ts`, `src/ui/matchHud.ts`, `src/ui/worldMapData.ts`, `src/ui/minimap.ts`, `src/ui/worldMapModal.ts`, `src/main.ts`, `src/app/debugHarness.ts`)**:
  - Suppressed faction Relay Gate combat dispatches & allied NPC armies in competitive arenas, deploying `2`/`4`/`6` white-silver Neutral Peacekeeper Wardens scaled by arena size (`small`/`medium`/`large`) that stay calm until any human or AI pilot triggers a `2+` consecutive kill Rampage or fires directly at a Warden (`18s` Warden Bounty Lock, cleared on death).
  - Added `resolveFurthestSafeArenaSpawn` (`argmax min dist` away from active opposing pilots + `2.5s` spawn-shield grace canceling immediately on fire).
  - Upgraded `[P]` Coalition War Room (all 4 modes, `AI DIFFICULTY`, context-smart `ARENA SIZE` & `TARGET` fitting cleanly at `1280×720` & `1024×768`), `MatchHud` (CTF score/flag status/carrier banner, Tournament lives/eliminated/Warden Bounty), and live shrunk arena bounds + flag stands/carriers on both Minimap and Tactical World Map.
- [x] **Visual Inspection & 4-Gate Release Verification (`v0.043`, `tests/competitiveModes.test.ts`, Shot 54)**:
  - Visually inspected `reports/visual/32_multiplayer_lobby_modal.png` (all 4 modes + `AI DIFFICULTY` crisp & unclipped) and `reports/visual/54_competitive_ctf_arena.png` (caught and fixed overlap between `matchStatusBanner` and `GUIDE 3/6` by moving `.glow-match-status-banner` to `top: 94px` + adding zero-overlap assertion; re-verified crisp shrunk `±600m` barrier, `65m` overhead ceiling, flag stand beacon, CTF HUD, carrier banner, and minimap overlays).
  - `npm run check`: exit `0` (`tsc --noEmit`, Vitest `59/59` files / `432/432` tests including `tests/competitiveModes.test.ts`, `test:tools` `50/50` tests, `dup:candidates`, `repeated:code`, `vite build`).
  - `npm run balance:sim`: exit `0` (all 4 balance gates passing across `3,640` deterministic battles).
  - `python3 scripts/verify-visual.py`: exit `0` — `54/54` screenshots captured (`1280×720` + `1024×768`), `0` console/page errors, `v0.043`, `4` canonical shaders, `0` runtime compiles, `0` budget violations.
  - `python3 scripts/playtest-session.py`: exit `0` — `7/7` scenarios verified, `8/8` screenshots captured, `0` console/page errors, `4` canonical shaders, `0` runtime compiles, `v0.043`.

---

## 18. Glow v0.044 — Competitive Arena Polish (All 9 Live-Playtest Fixes & Permanent Scenario 8 E2E Gate)

- [x] **Elimination & Reassembly Combat Safety (`src/player/cycleController.ts`, `src/player/beamCutterSystem.ts`, `src/main.ts`)**:
  - **CRITICAL #1**: Added `CycleController.cancelReassemblyForSpectator()` and invoked it immediately when a Stock Tournament pilot hits `0` lives (`deathRes.elimination` / `isPilotEliminated`), clearing `reassembling` so the player is never stuck on `RECOMPILING PROGRAM · 0%` and keeping `dockVisible`, `MatchHud`, the `✕ ELIMINATED · SPECTATOR ORBIT` banner, and the Victory Card 100% visible.
  - **CRITICAL #2**: Added canonical `isLocalCombatActionAllowed()` predicate and `BeamCutterSystem.setCombatBlocked()` guard blocking bolts, shatter salvos, continuous beam cutter, seismic shells, `[Q]` vehicle abilities, non-free morphs, overdrive, field repair, sync, and tab-lock while either `isPilotEliminated` or `controller.isReassembling`.
- [x] **Neutral Peacekeeper Damage, Wall-Safe Spectator Camera & Unified Daylight-Readable Overhead Ceiling (`src/actors/actorSystem.ts`, `src/player/cameraRig.ts`, `src/world/perimeterBarrier.ts`, `src/world/sectorManager.ts`, `src/world/entityMotion.ts`, `src/player/cycleController.ts`, `src/main.ts`)**:
  - **HIGH #3**: Exempted `actor.role === 'peacekeeper'` (both Nexus Peacekeepers and Competitive Arena Neutral Wardens) from Harmonic Pact (`weavers` / `archivists`) friendly-fire rejection in `damageActor` & `stunActor`, explicitly returning `friendlyFireBlocked: false` and triggering `onWardenProvoked` / Warden Bounty Lock for all 4 factions.
  - **HIGH #4**: Added zero-allocation `resolveSpectatorOrbitCameraPose()` filtering strictly to live (`!isPilotEliminated`) contenders (with safe arena-center fallback) and raycasting via `sectorManager.raycastSolidInto` with a `2.5m` inward cushion so the spectator camera never clips into buildings, pillars, or tunnel walls.
  - **HIGH #5**: Added canonical `computeArenaCeilingWorldY()` shared across `PerimeterBarrierSystem`, `SectorManager`, `entityMotion.ts`, and `CycleController` (`hover_prism` + `delta_wing`, preserving the stricter `30m` AGL CTF flag carrier cap) so flyers never rise above the visual ceiling over hills, and upgraded ceiling rails + diamond intersection nodes on `tronRibbonEffect` (`NormalBlending`, high-contrast crimson-magenta + white-hot cores, `0` new shaders, `0` runtime compiles) for unmistakable readability against bright skies.
- [x] **Clean Competitive HUD, Tunnel-Free Arena Spawns, Zero-Overlap Waypoints & Tactical Arena Map (`src/world/sovereignCoreSystem.ts`, `src/net/matchModes.ts`, `src/ui/hud.ts`, `src/ui/matchHud.ts`, `src/ui/worldMapData.ts`, `src/ui/worldMapModal.ts`, `src/main.ts`)**:
  - **MEDIUM #6**: Added `SovereignCoreSystem.setVisible()`, suppressed open-world POI/Sovereign/Vault markers (`visiblePoiHudMarkers === 0`), `GUIDE` prompts, `CORES 0/4` pill, and open-world `syncCandidate` / `signalHud` during `capture_the_flag` & `stock_tournament`, restoring everything cleanly upon returning to open-world or `grid_war` / `citadel_assault`.
  - **UX #7**: Updated `resolveFurthestSafeArenaSpawn`, CTF `resolveSafeStandCoords`, and initial arena staging to warm up arena sectors and reject points inside `isPointInsideTunnelBore` / `isPointInMountainTunnel`, preventing Small-600M spawns trapped inside `ORIGAMI WEST BORE TUNNEL`.
  - **UX #8**: Added `WaypointAvoidRect` vertical de-confliction in `MatchHud` and suppressed redundant `CONTENDER` waypoints when a pilot's own nameplate is already on screen.
  - **UX #9**: Upgraded `WorldMapModal` & `worldMapData.ts` in competitive modes to show `TACTICAL ARENA MAP`, clean un-truncated headers (`CAPTURE THE FLAG · 600M ARENA · 2 FLAGS · 2 WARDENS · 52%`), white-silver Neutral Warden diamonds, and mode-specific legends (`Arena Border`, `Flag Stand / Carrier`, `Neutral Warden`) with open-world clutter hidden.
- [x] **Regression Tests, Permanent Live Scenario 8 & 4-Gate Release Verification (`v0.044`, `tests/competitiveModes.test.ts`, `scripts/playtest-session.py`)**:
  - Added 4 targeted regression tests in `tests/competitiveModes.test.ts` (`13/13` passing) covering 0-lives elimination / reassembly combat lockout, Harmonic Pact damage vs Neutral Wardens, wall-safe spectator orbit raycast clamping, and tunnel-bore spawn rejection.
  - Permanently upgraded Gate 4 (`scripts/playtest-session.py`) with **Scenario 8 (Live Competitive CTF & Stock Tournament E2E)** using real UI clicks & keyboard/mouse inputs across `pt09_ctf_live.png`, `pt10_ctf_worldmap.png`, and `pt11_tournament_spectator.png`, and visually inspected all 3 plus `54_competitive_ctf_arena.png`.
  - `npm run check`: exit `0` (`tsc --noEmit`, Vitest `59/59` files / `436/436` tests, `test:tools` `50/50` tests, `dup:candidates`, `repeated:code`, `vite build`).
  - `npm run balance:sim`: exit `0` (all 4 balance gates passing across `3,640` deterministic battles).
  - `python3 scripts/verify-visual.py`: exit `0` — `54/54` screenshots captured, `0` console/page errors, `v0.044`, `4` canonical shaders, `0` runtime compiles, `0` budget violations.
  - `python3 scripts/playtest-session.py`: exit `0` — `8/8` scenarios verified, `11/11` screenshots captured, `0` console/page errors, `4` canonical shaders, `0` runtime compiles, `v0.044`.

---

## 19. Glow v0.045 — Relay Gate Faction Ownership by Construction & Coalition Purity

- [x] **Compile-Time Relay Gate Faction Ownership (`src/actors/actorSystem.ts`, `AGENTS.md`, `tests/worldLaws.test.ts`)**:
  - Removed `dispatchFactionId` from `RelayGateRuntimeState` and removed the separate `factionId` parameter from `beginGateDispatch(gate, role, durationSec)` so `beginGateDispatch` and `updateRelayGates` ALWAYS spawn `this.createActor(role, gate.factionId, spawnVec)`.
  - Updated `maintainPopulation` to dispatch native Harvesters and Builders matching `gate.factionId` (surfacing all 4 unique faction Harvester silhouettes), upgraded `pickNearestLiveUtilityGate` to distribute utility dispatches cleanly across nearby idle live gates, and synced `existing.factionId = snap.factionId` in `syncRelayGates`.
  - Documented the **Relay Gate Faction Ownership** World Law in `AGENTS.md` and enforced it statically in `tests/worldLaws.test.ts` (forbidding `dispatchFactionId`, forbidding `setBuilderFaction`, requiring `readonly factionId: FactionId` on `ActorEntity`, and locking the 3-arg `beginGateDispatch` signature).
- [x] **Immutable Live Actor Factions & Native Space Reuse (`src/actors/actorSystem.ts`)**:
  - Marked `ActorEntity.factionId` `readonly` and deleted `setBuilderFaction` so live Builders can never flip faction mid-flight in `pickBuilderParcel` (or anywhere else).
  - Updated `spawnBuilderForParcel` to prefer a live gate matching the parcel's owning faction (or nearest live gate strictly as `gate.factionId`, never overriding gate ownership), updated `pickBuilderParcel` to prefer own-territory/relay-gate parcels and genuine cross-faction graft hosts while always building strictly as `actor.factionId`, and aligned offline `tickAbstractSpaceReuse` / `tickDistantGrandPlans` to native sector ownership.
- [x] **Coalition Purity Across Harvester Targeting, Data Streams & Skirmish Bolts (`src/actors/actorSystem.ts`, `tests/relayGates.test.ts`, `tests/mobWallCollision.test.ts`)**:
  - Guarded `pickHarvesterTarget` and skirmish bolt hit checks with `isCoalitionAlly` so Harvesters never dismantle own-faction or Coalition Ally buildings and skirmish bolts never hit Coalition Allies.
  - Filtered `emitHarvesterHandoffStream` (Builders & Relay Gates) and `emitBuilderBlueprintStreams` peer handshakes strictly by `isCoalitionAlly` (preferring exact faction), with faction-colored harvester handoff beams.
  - Added 4 comprehensive regression tests in `tests/relayGates.test.ts` (`7/7` passing) covering all 4 factions & all 6 dispatchable unit roles (`harvester`, `builder`, `enforcer`, `interceptor`, `aegis_bastion`, `null_reaper`), immutable Builder `factionId` + natural cross-faction grafting, Coalition-safe Harvester targeting, and Coalition-pure data streams; updated `tests/mobWallCollision.test.ts` to evaluate the exact chamfered hexagonal bore profile (`mountainTunnel.ts`) above the `9.6m` shoulder.
- [x] **4-Gate Release Verification (`v0.045`)**:
  - `npm run check`: exit `0` (`tsc --noEmit`, Vitest `59/59` files / `441/441` tests, `test:tools` `50/50` tests, `dup:candidates`, `repeated:code`, `vite build`).
  - `npm run balance:sim`: exit `0` (all 4 balance gates passing across `3,640` deterministic battles: `2,880` 1v1 + `600` 4v4 + `160` 2v2).
  - `python3 scripts/verify-visual.py`: exit `0` — `54/54` screenshots captured, `0` console/page errors, `v0.045`, `4` canonical shaders, `0` runtime compiles, `0` budget violations.
  - `python3 scripts/playtest-session.py`: exit `0` — `8/8` scenarios verified, `11/11` screenshots captured, `0` console/page errors, `4` canonical shaders, `0` runtime compiles, `v0.045`.

---

## 20. Glow v0.046 — Single Canonical Diplomacy & Friendly-Fire Protection Seam (Rule-Aware NPCs & Zero Duplicate Mirrors)

- [x] **Single Canonical Diplomacy & Friendly-Fire Protection Seam (`src/factions/diplomacy.ts`, `src/factions/index.ts`, `src/factions/coalitions.ts`, `src/net/matchModes.ts`, `src/net/protocol.ts`, `AGENTS.md`)**:
  - Introduced `FactionDiplomacyController` / `FactionDiplomacyView` (`CoalitionCombatRule = 'coalition_pvp' | 'coop_alliance' | 'free_for_all'`) exposing zero-allocation queries (`isPlayerProtectedFaction`, `areFactionsAllied`, `areFactionsHostile`, `isFactionHostileToPlayer`, `hasAnyProtectedFaction`, `getProtectedFactionsSnapshot`).
  - Unified `areFactionsAlliedUnderRule`, `areFactionsHostileUnderRule`, and `getProtectedFactionsForRule` into `src/factions/diplomacy.ts` (re-exported via `src/factions/index.ts` and `src/net/matchModes.ts`), simplified `canPilotDamagePilot` to route all faction hostility checks through `areFactionsHostileUnderRule`, guaranteed neutral `'peacekeeper'` is never protected under any rule or test override, added canonical-seam pointer comments, and documented the World Law in `AGENTS.md`.
- [x] **Eliminated Duplicate Mutable `protectedFactions` Mirrors (`src/actors/actorSystem.ts`, `src/destruction/destructionSystem.ts`, `src/main.ts`)**:
  - Removed `private readonly protectedFactions = new Set<FactionId>()` from both `ActorSystem` and `DestructionSystem` (along with `ActorSystem.playerAllegiance` and obsolete `destructionRef` in `src/main.ts`).
  - Injected the single canonical `factionDiplomacy` instance into both `DestructionSystem` and `ActorSystem` (defaulting to a local `new FactionDiplomacyController()` for standalone unit tests with legacy `setProtectedFactions` wrappers delegating cleanly into `this.diplomacy`).
  - Replaced all dual-syncing in `src/main.ts` (`applySettings`, `syncDiplomacyProtectionToWorld`, `startMode`) with a single `factionDiplomacy.setState(...)` update and routed `resolveDiegeticZoneBanner` through `factionDiplomacy.areFactionsAllied`.
- [x] **Rule-Aware NPC Diplomacy & Architectural Guards (`src/actors/actorSystem.ts`, `tests/worldLaws.test.ts`, `tests/diplomacySeam.test.ts`)**:
  - Routed all NPC alliance/hostility/protection decisions in `ActorSystem` through `this.diplomacy`: `isFactionProtected`, `pickHarvesterTarget` (plus live target drop in `updateHarvester` on mid-match rule switches), `emitHarvesterHandoffStream`, `emitBuilderBlueprintStreams`, `findRivalSkirmishTarget`, `updateHostileBolts` skirmish hits, and hostile Relay Gate dispatches / player aggro / targeting / map snapshots.
  - Added a static World-Law guard in `tests/worldLaws.test.ts` forbidding duplicate `protectedFactions` `Set` mirrors in `actorSystem.ts` and `destructionSystem.ts` and forbidding raw `isCoalitionAlly` / `isCoalitionEnemy` calls in `actorSystem.ts`; added 4 focused regression tests in `tests/diplomacySeam.test.ts`.
- [x] **4-Gate Release Verification (`v0.046`)**:
  - `npm run check`: exit `0` (`tsc --noEmit`, Vitest `60/60` files / `446/446` tests, `test:tools` `50/50` tests, `dup:candidates`, `repeated:code`, `vite build`).
  - `npm run balance:sim`: exit `0` (all 4 balance gates passing across `3,640` deterministic battles: `2,880` 1v1 + `600` 4v4 + `160` 2v2).
  - `python3 scripts/verify-visual.py`: exit `0` — `54/54` screenshots captured, `0` console/page errors, `v0.046`, `4` canonical shaders, `0` runtime compiles, `0` budget violations.
  - `python3 scripts/playtest-session.py`: exit `0` — `8/8` scenarios verified, `11/11` screenshots captured, `0` console/page errors, `4` canonical shaders, `0` runtime compiles, `v0.046`.

---

## 21. Glow v0.047 — Calm Gameplay HUD, 3 HUD Density Presets & Progressive Disclosure

- [x] **Calm Live Gameplay HUD & 4-Button Top Nav (`src/ui/hud.ts`, `src/ui/settingsModal.ts`, `src/app/inputBindings.ts`, `src/main.ts`)**:
  - Decluttered the top-left status pill to show strictly Mode, Quanta, and Sovereign Cores (suppressing Cores in Competitive Arenas), removed duplicate Quanta from the Faction Standing panel and clipped keybind text from the bottom Morph strip, and defaulted bottom-left keybind hints (`showHints`) to `false` (toggleable in Settings).
  - Collapsed the 8-button top-right action bar into 4 crisp buttons (`MAP [M]`, `MODS [B]`, `NET [P]`, `MENU [ESC]`) while keeping every direct hotkey (`I`, `H`, `K`, `P`, `B`, `M`, `ESC`) active and adding Quick Access shortcuts (`3D Hangar`, `Field Guide`, `Saves`, `What's New`) inside Pause/Settings.
- [x] **3-Preset HUD Density System & Progressive Disclosure (`src/ui/settingsStore.ts`, `src/ui/settingsModal.ts`, `src/ui/hud.ts`, `src/ui/boostDock.ts`, `src/main.ts`, `src/app/debugHarness.ts`)**:
  - Added persisted `hudPreset: 'minimal' | 'standard' | 'tactical'` (`standard` default) in Settings (`HUD & Camera`).
  - `Standard` auto-hides the Faction Standing panel until standing changes, a perk unlocks, or the pilot holds `Tab`/opens the World Map (`4.5s` peek), and hides locked Overclock placeholders in the Boost Dock; `Tactical` restores full permanent cockpit panels; `Minimal` strips peripheral chrome down to the central Speed/Energy arc, brief zone transitions, and Integrity when damaged; pure Competitive Arenas (`capture_the_flag` & `stock_tournament`) always suppress open-world Faction, Signal, and Cores panels.
- [x] **Zero Stacking Collisions, Central Arc Safe Zone & Copy/Contrast Fixes (`src/ui/onboardingGuide.ts`, `src/ui/matchHud.ts`, `src/ui/poiHudMarkers.ts`, `src/ui/fieldGuideModal.ts`, `src/ui/hud.ts`, `tests/hudClutterAndPresets.test.ts`, `tests/onboardingAndFieldGuide.test.ts`)**:
  - Auto-hid the onboarding `GUIDE` strip whenever Match Briefings, Sovereign Boss Bars, or Celebration/Status Banners are active; pushed 3D floating pilot nameplates & world markers clear of the central Speed/Energy arc; removed duplicate `BOOST` buttons on Tablet Touch controls; boosted Capture the Flag & Stock Tournament zone banner readability on a high-contrast dark pill; updated Field Manual Chapter 1 (`Q` Signature Ability, `TAB / SHIFT+TAB` Target Lock) and Title Screen copy (`4 Match Modes`); and added `tests/hudClutterAndPresets.test.ts` + extended `scripts/verify-visual.py` layout assertions.
- [x] **Visual Inspection & 4-Gate Release Verification (`v0.047`)**:
  - Visually inspected `reports/visual/02_origami_3p_spawn.png` (calm open-world HUD, 4-button top nav, clean morph strip & boost dock, hidden keybind hints & auto-hidden faction panel) and `reports/playtest/pt11_tournament_spectator.png` (high-contrast Stock Tournament zone banner, zero stacking collisions, clean spectator orbit & scoreboard).
  - `npm run check`: exit `0` (`tsc --noEmit`, Vitest `61/61` files / `454/454` tests, `test:tools` `50/50` tests, `dup:candidates`, `repeated:code`, `vite build`).
  - `npm run balance:sim`: exit `0` (all 4 balance gates passing across `3,640` deterministic battles: `2,880` 1v1 + `600` 4v4 + `160` 2v2).
  - `python3 scripts/verify-visual.py`: exit `0` — `54/54` screenshots captured (`1280×720` + `1024×768`), `0` console/page errors, `v0.047`, `4` canonical shaders, `0` runtime compiles, `0` budget violations.
  - `python3 scripts/playtest-session.py`: exit `0` — `8/8` scenarios verified, `11/11` screenshots captured, `0` console/page errors, `4` canonical shaders, `0` runtime compiles, `v0.047`.

---

## 22. Glow v0.048 — Phase 2: Approachable Start Screen & Progressive-Disclosure Modals

- [x] **Cleaner, Approachable Start Screen (`src/ui/hud.ts`)**:
  - Elevated `▶ PLAY · NORMAL` (`data-ref="normalBtn"`) as a full-width dominant accent primary CTA above calm side-by-side `SANDBOX` and `ROGUE` secondary buttons while preserving all existing `data-ref` / `data-mode` hooks and resume badges.
  - Replaced cryptic abbreviations with full readable labels for all 5 difficulty tiers (`Zen`, `Standard`, `Veteran`, `Overclock`, `Apex`) and all 4 faction allegiances (`◇ Weavers`, `▣ Architects`, `▲ Reclaimers`, `◎ Archivists`).
  - Streamlined the Start Screen Faction Card to its header, 2-line pitch summary, 1-line dot-separated vehicle fleet strip, and unclipped Coalition ally/enemy line; removed the dense 2×2 role/weapon grid, Strengths/Trade-offs wall, and duplicate `3D VIEW ↗` button (keeping one crisp `◈ 3D HANGAR` button), preserving `rightVistaClearRatio >= 0.50`, `cardScrollOverflow <= 2`, and `cardBottom <= barTop + 1` at `1280×720` and `1024×768`.
- [x] **4-Tab System Settings Modal (`src/ui/settingsModal.ts`, `src/ui/designTokens.ts`)**:
  - Split System Settings into 4 top tabs (`GAMEPLAY`, `HUD & CAMERA`, `AUDIO`, `SYSTEM`) with shared `.gvec-tabs` / `.gvec-tab-btn` / `.gvec-tab-panel` tokens.
  - `GAMEPLAY` (default) fits cleanly without scrolling (Difficulty, Allegiance + concise doctrine/coalition/fleet summary, Targeting Mode, Target Acquisition); `HUD & CAMERA` houses HUD Density Presets (`Minimal` | `Standard` | `Tactical`), Minimap, Keybind Hints, Camera/Flight toggles, and grouped World Marker toggles; `AUDIO` exposes Master + 1-click Mute, Music, FX, Engine Synth, and Soundtrack immediately without scrolling; `SYSTEM` houses the 2×2 Quick Access cards (`3D Vehicle Hangar [I]`, `Field Guide [H]`, `Saves [K]`, `Release Notes`) and diagnostics.
- [x] **Coalition War Room Quick-Launch & Collapsible Rules Drawer (`src/ui/multiplayerModal.ts`)**:
  - Preserved the 2-column `HARMONIC PACT` vs `IRON CONCORD` roster, `◈ 3D HANGAR` shortcut, visible Mode selector (`GRID WAR | CITADEL ASSAULT | CAPTURE THE FLAG | TOURNAMENT`) + 1-line mode summary, and prominent `LAUNCH` CTA.
  - Tucked secondary room controls (`ARENA SIZE`, `TARGET`, `DIPLOMACY`, `UNLOCKS`, `AI BACKFILL`, `AI DIFFICULTY`) into a collapsible `CUSTOMIZE RULES ▾` drawer (collapsed by default) displaying a live 1-line active rules summary chip, and calmed the top status indicator to a subtle non-button `.gvec-status-chip` (`SOLO · OFFLINE` / `ONLINE · CODE`).
- [x] **3-Tab 3D Vehicle Hangar Inspector (`src/ui/vehicleHangarModal.ts`)**:
  - Split the right-hand Showcase inspector into `OVERVIEW` (default: tagline, Primary Weapon, `[Q]` Signature Ability card, 4 rating bars, `★ DECLARE ALLEGIANCE` — hiding raw internal `silhouetteKey`, triangle counts, and `16 REAL MESHES` dev text), `TECH SPECS` (9-tile numeric telemetry grid, animated sub-part tags, geometry counts), and `DOCTRINE` (full faction pitch, architecture, combat doctrine, strengths, and trade-offs with zero bottom clipping).
- [x] **Filtered Tactical World Map & Clean Release Notes (`src/ui/worldMapModal.ts`, `src/ui/worldMapData.ts`, `src/ui/changelogModal.ts`, `src/version.ts`)**:
  - Added clickable open-world Layer Filter chips (`OBJECTIVES`, `RELICS`, `PILOTS`, `GATES` OFF by default to eliminate 104-gate noise, `TERRAIN`) with cached `staticCanvas` invalidation and hover-tooltip gating, replaced the 3-row legend with a clean single-row filter-aware legend, fixed header stat truncation, and added 2D bounding-box label de-confliction for overlapping AI pilot callsigns (`AI-KORA`, `AI-VEX`).
  - Added `formatChangelogHighlight` in `src/ui/changelogModal.ts` to strip parenthetical developer source-file paths and render clean bold lead-ins and `.gvec-inline-key` highlights, alongside player-friendly `v0.048` Release Notes.
- [x] **Unit Tests, Visual Inspection & 4-Gate Release Verification (`v0.048`)**:
  - Added `tests/phase2ModalUx.test.ts` (6 tests covering Start Screen, 4-tab Settings, War Room rules drawer, 3-tab Hangar, World Map layer filters, and Release Notes formatting) and synchronized `tests/vehicleHangarModal.test.ts`, `tests/hudClutterAndPresets.test.ts`, `scripts/verify-visual.py`, and `scripts/playtest-session.py`.
  - Visually inspected all 6 updated screens (`reports/visual/01_boot_overlay.png`, `10_settings_modal.png`, `13_tactical_world_map.png`, `32_multiplayer_lobby_modal.png`, `51_vehicle_hangar_showcase.png`, `09_whats_new_modal.png`): calm, legible, properly spaced, and completely unclipped.
  - `npm run check`: exit `0` (`tsc --noEmit`, Vitest `62/62` files / `460/460` tests, `test:tools` `50/50` tests, `dup:candidates`, `repeated:code`, `vite build`).
  - `npm run balance:sim`: exit `0` (all 4 balance gates passing across `3,640` deterministic battles: `2,880` 1v1 + `600` 4v4 + `160` 2v2).
  - `python3 scripts/verify-visual.py`: exit `0` — `54/54` screenshots captured (`1280×720` + `1024×768`), `0` console/page errors, `v0.048`, `4` canonical shaders, `0` runtime compiles, `0` budget violations.
  - `python3 scripts/playtest-session.py`: exit `0` — `8/8` scenarios verified, `11/11` screenshots captured, `0` console/page errors, `4` canonical shaders, `0` runtime compiles, `v0.048`.

---

## 23. Glow v0.049 — Faction-Distinct Tier 3 Salvo Audio, Full `[Q]` Ability Sound Design & Clean Modal Transitions

- [x] **Faction-Distinct Tier 3 (`delta_wing`) Salvo Audio (`src/audio/audioEngine.ts`, `src/main.ts`)**:
  - Diagnosed root cause of barely-audible Tier 3 salvos: `playSalvoBurst()` previously routed `0.075s` `triangle` chirps at `peakGain: 0.15` through a `bandpass` (`q: 2.2`) centered at `hz * 1.5` (where triangle waves carry near-zero harmonic energy).
  - Replaced with data-driven `SALVO_AUDIO_PROFILES` and `playSalvoBurst(lockCount, factionId?)` (wired with `activeVehicleFaction` in `src/main.ts`, backwards-compatible when `factionId` is omitted):
    - **Reclaimers (`Slag Gunship`)**: deep sub-bass ignition thump (`155 -> 46 Hz`, `peakGain: 0.44`) + triple-staggered (`0.055s`) lowpass `sawtooth` rocket roars (`220/248/276 -> 95/102/110 Hz`) + 3 staggered bandpass noise rocket-whooshes (`900 -> 420 Hz`, `0.24s`).
    - **Weavers (`Zephyr Kite` / default)**: mid-low triangle punch (`260 -> 110 Hz`, `peakGain: 0.34`) + 3 rapid lowpass crystalline `sawtooth`/`triangle` dart zips (`520/660/820 -> 980/1240/1520 Hz`) + airy wind-shear noise hiss (`2400 -> 1100 Hz`).
    - **Architects (`Orthogon Hawk`)**: capacitor snap (`190 -> 72 Hz`, `peakGain: 0.38`) + 3 lowpass `square`/`sawtooth` rail-pod discharges (`380/485/600 -> 760/950/1180 Hz`) + metallic crack transient (`2600 -> 780 Hz`).
    - **Archivists (`Solaris Seraph`)**: warm bass bell-thump (`175 -> 65 Hz`, `peakGain: 0.38`) + fifth-interval plasma sweeps (`330/495/660 -> 520/780/1040 Hz`) + airy shimmer tail (`2200 -> 1250 Hz`).
- [x] **All 16 `[Q]` Signature Ability Cues & Weapon/Combat Mix Audit (`src/audio/audioEngine.ts`, `src/main.ts`)**:
  - Added `ABILITY_AUDIO_PROFILES` and `AudioEngine.playVehicleAbility(kind)` covering all 16 `[Q]` abilities (`flak_airburst_barrage`, `lancet_fan_barrage`, `multi_lock_matrix`, `overpressure_nova`, `molten_vent`, `phase_slip_dash`, `harmonic_surge`, etc.), wired into `vehicleAbilitySystem.onAbilityTriggered` instead of reusing generic `boost_surge`.
  - Audited and fixed every remaining attenuated combat/world cue: switched `playSeismicBoom` crack, `playHitConfirm('armor')`, and `playRelayWarning` from bandpass-above-fundamental to lowpass; raised `updateBeamCutterAudio` core (`0.36`), harmonic (`0.22`), bus (`0.34..0.48`), and target sizzle (`0.24..0.38`) levels; tuned `playHitConfirm`, `playSyncPulse`, `bolt_fire` (`0.86/0.94`), and `bolt_impact` (`0.78`) while preserving strict `gameplaySfxBusGain === 0` Title Screen hygiene and `<= 3400 Hz` ceiling.
- [x] **Modal Stacking Overlap Fix (`src/ui/designTokens.ts`, `scripts/verify-visual.py`, `tests/phase2ModalUx.test.ts`)**:
  - Added `display: none; visibility: hidden; opacity: 0; pointer-events: none; z-index: 39; transition: none;` to `.gvec-backdrop.hidden` so closed modals are removed instantaneously from paint & stacking flow, eliminating the `What's New` ghost overlap spotted in `10_settings_modal.png` and verified visually via `view_file` plus DOM `display === 'none'` assertions in Shot 10.
- [x] **Unit Tests & 4-Gate Release Verification (`v0.049`)**:
  - Extended `tests/audioEngine.test.ts` (4-faction `playSalvoBurst` multi-voice/peak-gain/lowpass/NaN-guard coverage + all 16 `[Q]` abilities + Title Screen silence) and `tests/phase2ModalUx.test.ts` (`What's New` -> `Settings` modal exclusivity & CSS guard).
  - `npm run check`: exit `0` (`tsc --noEmit`, Vitest `62/62` files / `463/463` tests, `test:tools` `50/50` tests, `dup:candidates`, `repeated:code`, `vite build`).
  - `npm run balance:sim`: exit `0` (all 4 balance gates passing across `3,640` deterministic battles: `2,880` 1v1 + `600` 4v4 + `160` 2v2).
  - `python3 scripts/verify-visual.py`: exit `0` — `54/54` screenshots captured (`1280×720` + `1024×768`), `0` console/page errors, `v0.049`, `4` canonical shaders, `0` runtime compiles, `0` budget violations (`reports/visual/10_settings_modal.png` & `09_whats_new_modal.png` inspected visually: zero overlap).
  - `python3 scripts/playtest-session.py`: exit `0` — `8/8` scenarios verified, `11/11` screenshots captured, `0` console/page errors, `4` canonical shaders, `0` runtime compiles, `v0.049`.

---

## 24. Glow v0.050 — Authoritative AI Pilot Vitality, Real Derez/Respawn in All Modes & Crisp Live Target HP Bars

- [x] **Authoritative AI Pilot Vitality & Derez/Respawn Lifecycle (`src/actors/aiPilotSystem.ts`, `AGENTS.md`)**:
  - Eliminated the Immortal 0-HP AI Pilot bug by construction: made `AiPilotState` the single canonical owner of `hp`, `maxHp` (`100`), `shield`, `maxShield`, `integrityPct`, `derezzed`, `eliminated`, `respawnTimerSec`, and `pendingRespawn`, with explicit pointer comments and canonical methods `getPilotHealth()`, `applyPilotDamage()`, `markPilotEliminated()`, and `respawnPilotAt()`.
  - `applyPilotDamage()` ignores hits while already derezzed/eliminated, absorbs into faction Harmonic Shield first (resetting shield regen delay via `notifyUnderFire`), updates `integrityPct` (unlocking `< 55` defensive Siege Monolith morphs for CTF flag carriers), and on `hp <= 0` sets `derezzed = true` with real respawn delay (`6.5s` open world / `3.5s` competitive arena) or permanent `eliminated = true` at `0` Stock Tournament lives.
  - `AiPilotSystem.update()` skips movement, combat, firing, and objective capture (`alive: !p.derezzed && !p.eliminated`) while derezzed/eliminated, counts down `respawnTimerSec`, and respawns cleanly via `ctx.resolveAiRespawnPose?.(pilot)` with full HP and Harmonic Shield; `toPosePacket()` emits `isGameOver: pilot.derezzed || pilot.eliminated`.
- [x] **Hide Derezzed & Eliminated 3D Meshes & Reset Trails on Respawn (`src/net/remotePlayers.ts`)**:
  - Updated `RemotePlayerManager.applyFlagsFromPose()`, `setDirectLocalPose()`, `onPoseReceived()`, `onMorphReceived()`, and `update()` to call `hideAllVisuals(slot)` and skip visual/trail extrusion whenever `slot.isGameOver` is `true`, and re-show the active form with `resetTrail()` when `isGameOver` transitions `true -> false` on respawn. Added `isSlotVisible()` and `getActiveAiPlayerIds()`.
- [x] **Real Shatter Explosion, Player-Only Quanta Drops & Home-Base / Arena Respawn in ALL Modes (`src/main.ts`, `src/app/debugHarness.ts`)**:
  - Unified both `resolvePilotHitAuthority` and `onPeacekeeperHitPilot` onto canonical `applyNonLocalPilotDamage`, replacing `factionWarPilotHp` for AI pilots (`isAiPilotId`) with `aiPilotSystem.applyPilotDamage(...)` / `getPilotHealth(...)` and removing silent in-place HP refills.
  - Downed AI pilots now trigger pooled faction-colored `destruction.spawnActorShatterBurst` + spatial `shard_shatter` SFX + `syncRingFx` overcharge (`0` new shaders, `0` runtime compiles), immediately sync `isGameOver: true` to hide 3D meshes on the same frame, immediately clear `targetingSystem` locks, drop collectible Quanta shards (`5` shards) + kill toast strictly when `attackerPilotId === localId` (`0` player rewards for Peacekeeper/AI kills), and respawn at `resolveFactionHomeSpawn` (open world) or `resolveCompetitiveArenaRespawn` (CTF / Stock Tournament).
- [x] **Sub-1% Target HP Bar Rounding & Same-Frame Targeting Refresh (`src/ui/hud.ts`, `src/main.ts`)**:
  - Exported `computeTargetHpBarPercent(hpRatio)` (`hpRatio <= 0 ? 0 : Math.min(100, Math.max(1, Math.ceil(hpRatio * 100)))`) so fractional living HP (`0.2 / 100`) never renders an empty `0%` bar.
  - Refreshed `getAllTargetableEntities()` immediately before `targetingSystem.update(...)` after weapon, ability, and actor updates so the target bracket and HP bar update on the exact same frame with zero 1-frame lag.
- [x] **Regression Tests & 4-Gate Release Verification (`v0.050`)**:
  - Added `tests/aiPilotDeathAndRespawn.test.ts` (Harmonic Shield absorption, `integrityPct < 55` Siege morph unlock, derez/respawn lifecycle, `RemotePlayerManager` mesh hiding & respawn trail reset, `computeTargetHpBarPercent`, Stock Tournament 3-lives -> 0-lives permanent elimination), added AI pilot vitality seam guard in `tests/worldLaws.test.ts`, and added live Normal-mode AI derez verification (`AI-KORA` derezzed, `meshVisible: false`, `targetable: false`, `respawnTimerSec: 6.5`, `quantaShardsDropped: 5`) in `scripts/playtest-session.py`.
  - `npm run check`: exit `0` (`tsc --noEmit`, Vitest `63/63` files / `468/468` tests, `test:tools` `50/50` tests, `dup:candidates`, `repeated:code`, `vite build`).
  - `npm run balance:sim`: exit `0` (all 4 balance gates passing across `3,640` deterministic battles: `2,880` 1v1 + `600` 4v4 + `160` 2v2).
  - `python3 scripts/verify-visual.py`: exit `0` — `54/54` screenshots captured (`1280×720` + `1024×768`), `0` console/page errors, `v0.050`, `4` canonical shaders, `0` runtime compiles, `0` budget violations.
  - `python3 scripts/playtest-session.py`: exit `0` — `8/8` scenarios verified (including Normal-mode AI derez check), `11/11` screenshots captured, `0` console/page errors, `4` canonical shaders, `0` runtime compiles, `v0.050`.

---

## 25. Glow v0.051 — Auto-Run Cruise Control on `[R]` & Safe Respawn Moved to `[F11]`

- [x] **Auto-Run Cruise Control on `[R]` (`src/app/inputBindings.ts`, `src/main.ts`, `src/ui/hud.ts`)**:
  - Tracked `physicalForwardHeld` (`KeyW` / `ArrowUp`) separately from `autoRunActive` inside `installInputBindings` so `ctx.input.forward = physicalForwardHeld || autoRunActive`, keeping cruise smoothly engaged when holding or releasing `W` / `ArrowUp`, immediately cancelling on `S` / `ArrowDown` brake, toggling cleanly on a second `R` press (ignoring key repeat), and automatically cancelling on `resetTransientState()` / `resetInputs()` / modal open / title return / derez (Normal, Sandbox, Rogue) / Safe Respawn.
  - Exposed `isAutoRunActive()` on `InputBindingHandle` and optional `onAutoRunChange?: (active: boolean) => void` on `InputBindingsContext`.
  - Added a subtle, zero-clutter SVG `AUTO` pill (`data-ref="autoRunPill"`) directly below the center-arc `M/S` speed readout in `GlowHud` (strictly hidden with `display: none` when Auto-Run is OFF).
- [x] **Safe Respawn Moved to `[F11]` + Settings System Fallback (`src/app/inputBindings.ts`, `src/ui/settingsModal.ts`, `src/main.ts`)**:
  - Moved `ctx.onRecompileSafeAnchor()` off `KeyR` onto `F11` (with `e.preventDefault()`, blocked in Rogue mode, modals, and when `!isLocalCombatActionAllowed()` such as Stock Tournament elimination).
  - Added a `SAFE RESPAWN [F11]` fallback row (`data-ref="safeRespawnRow"`) in `SettingsModal` → `SYSTEM` tab, visible only during active non-Rogue runs (hidden on Title Screen and in Rogue Ironman).
- [x] **Controls Documentation & Unit Tests (`src/ui/fieldGuideModal.ts`, `src/ui/hud.ts`, `tests/appArchitecture.test.ts`, `tests/phase2ModalUx.test.ts`, `tests/hudClutterAndPresets.test.ts`)**:
  - Updated Field Manual Chapter 01 controls (`R` Auto-Run Cruise Toggle, `F11 / U` Safe Respawn / Mute) and bottom-left keybind hints strip.
  - Added unit tests covering `KeyR` Auto-Run toggle, `KeyW` release persistence, `KeyS` / `ArrowDown` cancellation, `resetTransientState` cancellation, `F11` Safe Respawn with `preventDefault` (Normal/Sandbox allowed, Rogue blocked), `SettingsModal` `SAFE RESPAWN [F11]` visibility/action, and Field Manual Chapter 01 controls.
- [x] **4-Gate Release Verification (`v0.051`)**:
  - `npm run check`: exit `0` (`tsc --noEmit`, Vitest `63/63` files / `471/471` tests, `test:tools` `50/50` tests, `dup:candidates`, `repeated:code`, `vite build` `141` modules).
  - `npm run balance:sim`: exit `0` (all 4 balance gates passing across `3,640` deterministic battles: `2,880` 1v1 + `600` 4v4 + `160` 2v2).
  - `python3 scripts/verify-visual.py`: exit `0` — `54/54` screenshots captured (`1280×720` + `1024×768`), `0` console/page errors, `v0.051`, `4` canonical shaders, `0` runtime compiles, `0` budget violations.
  - `python3 scripts/playtest-session.py`: exit `0` — `8/8` scenarios verified, `11/11` screenshots captured, `0` console/page errors, `4` canonical shaders, `0` runtime compiles, `v0.051`.

---

## 26. Glow v0.052 — Full Tablet & Touch Usability Overhaul (iPadOS & Android, Portrait + Landscape)

- [x] **Global Tablet Hygiene, Safari Gesture Lock & Safe Areas (`src/styles.css`, `src/ui/designTokens.ts`, `src/ui/hud.ts`, `src/ui/boostDock.ts`, `src/ui/minimap.ts`, `src/ui/onboardingGuide.ts`, `src/ui/touchControls.ts`)**:
  - Locked `overscroll-behavior: none`, `-webkit-user-select: none`, `-webkit-touch-callout: none`, `-webkit-tap-highlight-color: transparent`, and `height: 100dvh` fallback on `html, body, #app` while keeping `<input>`/`<textarea>` selectable.
  - Added capture-phase Safari `gesturestart`/`gesturechange`/`gestureend` suppression at `document` (`installGlobalMouseCapture`) and active touch overlay/modal canvases so page pinch-zoom never hijacks gameplay or map gestures.
  - Applied `env(safe-area-inset-top/right/bottom/left)` offsets across pinned HUD edges, minimap, Boost Dock, Form Strip, Integrity Bar, and touch controls.
- [x] **Tactical World Map Touch Pan, 2-Finger Pinch-Zoom & Tap-to-Inspect (`src/ui/worldMapModal.ts`)**:
  - Added `touch-action: none` on `.glow-worldmap-viewport` / `.glow-worldmap-canvas` and migrated pan/zoom/inspect to multi-pointer Pointer Events (`pointerdown`/`pointermove`/`pointerup`/`pointercancel`/`lostpointercapture`) with RAF-coalesced dirty renders, smooth 2-finger midpoint pinch-zoom with zero jump on 2→1 finger release, tap (`< 8px`) POI inspection + empty-space dismissal, touch gesture subtitle (`DRAG PAN · PINCH ZOOM · TAP INSPECT`), and `<= 820px` wrapping header/legend.
- [x] **Minimal HUD Safety Hatch & Centered Touch Reticle (`src/ui/hud.ts`, `src/app/inputBindings.ts`, `src/main.ts`)**:
  - Kept a `>= 44×44px` `MENU` (`[data-ref="settingsBtn"]`) safety hatch accessible in `HUD Density: MINIMAL` under `body.glow-touch-active` so tablet players never lose Settings access without an `ESC` key.
  - Guarded `onPointerNdc` inside `installInputBindings` during `TOUCH_COMPAT_MOUSE_GUARD_MS` (`800ms`) after touch/pen events and called `cameraRig.centerReticle()` during active touch input so HUD/dock taps never drag the aiming reticle off-center while desktop mouse aiming remains unchanged.
- [x] **Thumb-Friendly Touch Controls, Analog Steering, Flight Pitch & Hybrid Devices (`src/ui/touchControls.ts`, `src/player/types.ts`, `src/player/cycleController.ts`, `src/main.ts`)**:
  - Added dedicated `[Q]` Signature `ABILITY` pad (`data-ref="abilityBtn"`, live short label, cooldown fill bar & timer), dedicated `AUTO` cruise toggle (`data-ref="autoRunBtn"` above Left Stick, cancelling cleanly when pulling stick back), long-press `LOCK` (`>= 450ms`) to clear target lock (short tap cycles), directly tappable `SYNC` banner, enlarged touch hit targets across HUD/Dock/Form Strip/sliders, and removed redundant tiny `MAP` pad.
  - Wired smooth analog `analogThrottle` & `analogSteer` (`[-1..1]`) from the virtual thumbstick into `CycleController`, routed right-side touch drag horizontal motion into vehicle yaw steering (`MOUSE_STEER_YAW_SENS` + `decayLookYawOffset`) and vertical motion into camera/Delta Wing pitch so flyer pitch stays aligned without drifting `yawOffset`, and restricted look-zone capture strictly to `touch`/`pen` so desktop mouse/trackpad input passes unobstructed on hybrid devices.
- [x] **Zero-Overlap Portrait `768×1024` & Landscape `1024×768` Layouts + Modal Polish (`src/ui/touchControls.ts`, `src/ui/vehicleHangarModal.ts`, `src/ui/multiplayerModal.ts`, `src/ui/settingsModal.ts`, `src/ui/hud.ts`)**:
  - Implemented a clean 2-tier bottom touch layout under `@media (max-width: 860px)` and stacked top banners (`biomeBanner` → `onboardingGuide` → `sovereignBar`) with zero pairwise overlaps at both `1024×768` and `768×1024`.
  - Hardened `VehicleHangarModal` 2→1 pinch release + `lostpointercapture` cleanup + `@media (max-width: 860px)` 1-column portrait stacking, collapsed `MultiplayerModal` coalitions to 1 column at `<= 820px`, wrapped dense `SettingsModal` segmented grids at `<= 820px`, hid keyboard badges (`.glow-kbd-hint`) in touch mode, and disabled sticky touch hover previews on Start Screen allegiance pills.
- [x] **Tests & 4-Gate Release Verification (`v0.052`)**:
  - Added `tests/tabletTouchUsability.test.ts` and updated `tests/touchControls.test.ts`, `tests/phase2ModalUx.test.ts`, `tests/hudClutterAndPresets.test.ts`; enhanced Shot 30 (`1024×768`) and added Shot 55 (`55_tablet_portrait_touch.png`, `768×1024` with `has_touch=True`) in `scripts/verify-visual.py`.
  - `npm run check`: exit `0` (`tsc --noEmit`, Vitest `64/64` files / `476/476` tests, `test:tools` `50/50` tests, `dup:candidates`, `repeated:code`, `vite build` `141` modules).
  - `npm run balance:sim`: exit `0` (all 4 balance gates passing across `3,640` deterministic battles: `2,880` 1v1 + `600` 4v4 + `160` 2v2).
  - `python3 scripts/verify-visual.py`: exit `0` — `55/55` screenshots captured (`1280×720`, `1024×768`, and `768×1024` `has_touch=True`), `0` console/page errors, `v0.052`, `4` canonical shaders, `0` runtime compiles, `0` budget violations (visually inspected `reports/visual/30_tablet_touch_controls.png` and `reports/visual/55_tablet_portrait_touch.png`: zero overlaps, crisp `AUTO`/`ABILITY`/`FIRE`/`BOOST`/`LOCK`/`SYNC`/Radar/Dock/Form/Integrity hierarchy).
  - `python3 scripts/playtest-session.py`: exit `0` — `8/8` scenarios verified, `11/11` screenshots captured, `0` console/page errors, `4` canonical shaders, `0` runtime compiles, `v0.052`.

