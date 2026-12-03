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

  it('maintains AGENTS.md documenting every canonical World Law entrypoint', () => {
    for (const token of [
      'moveEntity',
      'stepProjectile',
      'hasLineOfSight',
      'WorldBody',
      'ProjectileBody',
      'factionVehicles.ts',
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
