import { describe, expect, it } from 'vitest';
import agentsMd from '../AGENTS.md?raw';

const ACTOR_SOURCES = import.meta.glob<string>('../src/actors/**/*.ts', {
  query: '?raw',
  import: 'default',
  eager: true,
});

const PLAYER_SOURCES = import.meta.glob<string>('../src/player/**/*.ts', {
  query: '?raw',
  import: 'default',
  eager: true,
});

const DESTRUCTION_SOURCES = import.meta.glob<string>('../src/destruction/**/*.ts', {
  query: '?raw',
  import: 'default',
  eager: true,
});

describe('Glow World Laws — Canonical Seam Architectural Guards', () => {
  it('forbids direct meshWallCollider imports in src/actors/ and src/player/', () => {
    const entries = [...Object.entries(ACTOR_SOURCES), ...Object.entries(PLAYER_SOURCES)];
    expect(entries.length).toBeGreaterThan(0);

    const violations: string[] = [];
    for (const [path, src] of entries) {
      if (/\bmeshWallCollider\b/.test(src)) {
        violations.push(path);
      }
    }
    expect(violations).toEqual([]);
  });

  it('forbids raw wall/ceiling collision calls in actorSystem.ts and aiPilotSystem.ts', () => {
    const forbidden = /\b(resolveHorizontalCollision|sampleCeiling|raycastWalls)\s*\(/;
    for (const key of ['../src/actors/actorSystem.ts', '../src/actors/aiPilotSystem.ts']) {
      const src = ACTOR_SOURCES[key];
      expect(src, `Expected source file ${key}`).toBeDefined();
      expect(
        forbidden.test(src!),
        `${key} must route solid collision through moveEntity / stepProjectile / hasLineOfSight`,
      ).toBe(false);
    }
  });

  it('enforces canonical WorldBody / moveEntity routing in actor, AI pilot, and quanta systems', () => {
    const actorSrc = ACTOR_SOURCES['../src/actors/actorSystem.ts']!;
    expect(actorSrc).toContain('WorldBody');
    expect(actorSrc).toContain('actor.body.move(');
    expect(actorSrc).toContain('readonly position: ReadonlyVec3');

    const aiPilotSrc = ACTOR_SOURCES['../src/actors/aiPilotSystem.ts']!;
    expect(aiPilotSrc).toContain('ctx.moveEntity');

    const quantaSrc = ACTOR_SOURCES['../src/actors/quantaSystem.ts']!;
    expect(quantaSrc).toContain('WorldBody');
    expect(quantaSrc).toContain('.body.move(');
    expect(quantaSrc).toContain('hasLineOfSight');
  });

  it('enforces canonical ProjectileBody / stepProjectile routing across all projectile systems', () => {
    const projectileFiles: ReadonlyArray<[string, string | undefined]> = [
      ['src/actors/actorSystem.ts', ACTOR_SOURCES['../src/actors/actorSystem.ts']],
      ['src/player/energyBoltSystem.ts', PLAYER_SOURCES['../src/player/energyBoltSystem.ts']],
      ['src/player/seismicCannonSystem.ts', PLAYER_SOURCES['../src/player/seismicCannonSystem.ts']],
      ['src/player/vehicleAbilitySystem.ts', PLAYER_SOURCES['../src/player/vehicleAbilitySystem.ts']],
    ];
    for (const [label, src] of projectileFiles) {
      expect(src, `Expected source file ${label}`).toBeDefined();
      expect(src!, `${label} must use ProjectileBody`).toContain('ProjectileBody');
      expect(src!, `${label} must advance projectiles via body.step(...)`).toMatch(/\.body\.step\s*\(/);
      expect(src!, `${label} must expose ReadonlyVec3 position`).toContain('readonly position: ReadonlyVec3');
    }
  });

  it('enforces Relay Gate Faction Ownership by construction in actorSystem.ts', () => {
    const actorSrc = ACTOR_SOURCES['../src/actors/actorSystem.ts']!;
    expect(actorSrc, 'RelayGateRuntimeState must not carry a dispatchFactionId override').not.toMatch(
      /\bdispatchFactionId\b/,
    );
    expect(actorSrc, 'ActorSystem must not mutate live builder factions via setBuilderFaction').not.toMatch(
      /\bsetBuilderFaction\b/,
    );
    expect(actorSrc, 'ActorEntity.factionId must be readonly so live actors cannot flip faction').toContain(
      'readonly factionId: FactionId;',
    );
    expect(
      actorSrc,
      'beginGateDispatch must accept (gate, role, durationSec) without a separate factionId override',
    ).toMatch(
      /private\s+beginGateDispatch\s*\(\s*gate:\s*RelayGateRuntimeState\s*,\s*role:\s*ActorRole\s*,\s*durationSec:\s*number\s*,?\s*\)/,
    );
  });

  it('enforces Single Canonical Diplomacy & Friendly-Fire Protection Seam (forbids duplicate protectedFactions Set mirrors)', () => {
    const actorSrc = ACTOR_SOURCES['../src/actors/actorSystem.ts']!;
    const destructionSrc = DESTRUCTION_SOURCES['../src/destruction/destructionSystem.ts']!;
    const duplicateMirrorRe = /\bprotectedFactions\s*[:=]\s*(?:new\s+Set\b|Set<)/;
    const rawCoalitionPredicateRe = /\b(isCoalitionAlly|isCoalitionEnemy)\s*\(/;

    for (const [label, src] of [
      ['src/actors/actorSystem.ts', actorSrc],
      ['src/destruction/destructionSystem.ts', destructionSrc],
    ] as const) {
      expect(src, `Expected source file ${label}`).toBeDefined();
      expect(
        duplicateMirrorRe.test(src),
        `${label} must NOT declare a duplicate mutable protectedFactions Set mirror; delegate to FactionDiplomacyView`,
      ).toBe(false);
      expect(src, `${label} must accept and hold canonical FactionDiplomacyView`).toContain(
        'FactionDiplomacyView',
      );
      expect(src, `${label} must delegate protection checks to this.diplomacy.isPlayerProtectedFaction`).toContain(
        'this.diplomacy.isPlayerProtectedFaction(',
      );
    }

    expect(
      rawCoalitionPredicateRe.test(actorSrc),
      'src/actors/actorSystem.ts must route NPC alliance/hostility decisions through this.diplomacy (not raw static isCoalitionAlly/isCoalitionEnemy)',
    ).toBe(false);
    expect(actorSrc).toContain('this.diplomacy.areFactionsAllied(');
    expect(actorSrc).toContain('this.diplomacy.areFactionsHostile(');
  });

  it('enforces canonical AI Pilot Vitality & Derez/Respawn ownership in aiPilotSystem.ts', () => {
    const aiPilotSrc = ACTOR_SOURCES['../src/actors/aiPilotSystem.ts']!;
    expect(aiPilotSrc).toContain('getPilotHealth(');
    expect(aiPilotSrc).toContain('applyPilotDamage(');
    expect(aiPilotSrc).toContain('markPilotEliminated(');
    expect(aiPilotSrc).toContain('respawnPilotAt(');
    expect(aiPilotSrc).toContain('isGameOver: pilot.derezzed || pilot.eliminated');
  });

  it('maintains AGENTS.md documenting every canonical World Law entrypoint', () => {
    for (const token of [
      'moveEntity',
      'stepProjectile',
      'hasLineOfSight',
      'WorldBody',
      'ProjectileBody',
      'factionVehicles.ts',
      'FactionDiplomacyController',
      'FactionDiplomacyView',
      'diplomacy.ts',
      'beginGateDispatch',
      'applyPilotDamage',
      'VehicleAbilitySystem',
      'shaderRegistry.ts',
      'DamageSource',
      'saveStore.ts',
      'npm run check',
      'npm run balance:sim',
    ]) {
      expect(agentsMd, `AGENTS.md must document canonical entrypoint "${token}"`).toContain(token);
    }
  });
});
