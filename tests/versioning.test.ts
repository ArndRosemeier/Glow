import { describe, expect, it } from 'vitest';
import pkg from '../package.json';
import { APP_VERSION, CHANGELOG } from '../src/version.ts';

function parseVersionNumber(ver: string): number {
  const [majorStr, minorStr] = ver.split('.');
  return Number(majorStr) * 1000 + Number(minorStr);
}

describe('Glow Versioning & Changelog Invariants', () => {
  it('keeps APP_VERSION strictly synced with package.json and X.YYY format', () => {
    expect(pkg.version).toBeDefined();
    expect(APP_VERSION).toBe(pkg.version);
    expect(/^\d+\.\d{3}$/.test(APP_VERSION)).toBe(true);
  });

  it('maintains a valid newest-first changelog anchored back to 0.001', () => {
    expect(CHANGELOG.length).toBeGreaterThanOrEqual(1);
    expect(CHANGELOG[0]!.version).toBe(APP_VERSION);
    expect(CHANGELOG[CHANGELOG.length - 1]!.version).toBe('0.001');

    const seenVersions = new Set<string>();
    let prevNumeric = Infinity;

    for (const entry of CHANGELOG) {
      expect(/^\d+\.\d{3}$/.test(entry.version)).toBe(true);
      expect(seenVersions.has(entry.version)).toBe(false);
      seenVersions.add(entry.version);

      const numeric = parseVersionNumber(entry.version);
      expect(numeric).toBeLessThan(prevNumeric);
      prevNumeric = numeric;

      expect(entry.title.trim().length).toBeGreaterThan(3);
      expect(/^\d{4}-\d{2}-\d{2}$/.test(entry.date)).toBe(true);
      expect(entry.highlights.length).toBeGreaterThan(0);
      for (const line of entry.highlights) {
        expect(line.trim().length).toBeGreaterThan(8);
      }
    }
  });
});
