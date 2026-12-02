import {
  SIM_FACTION_ORDER,
  SIM_SLOT_ORDER,
  formatBalanceReport,
  runFullBalanceSuite,
} from '../src/factions/balanceSimulator.ts';

function parseArgInt(args: readonly string[], flag: string, fallback: number): number {
  const idx = args.indexOf(flag);
  if (idx === -1 || idx + 1 >= args.length) return fallback;
  const parsed = Number.parseInt(args[idx + 1]!, 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function main(): void {
  const args = process.argv.slice(2);
  const seed = parseArgInt(args, '--seed', 20260330);
  const mirrorMatches = parseArgInt(args, '--mirror', 80);
  const crossMatches = parseArgInt(args, '--cross', 10);
  const fleetMatches = parseArgInt(args, '--fleet', 100);
  const coalitionMatches = parseArgInt(args, '--coalition', 160);
  const jsonOutput = args.includes('--json');
  const checkGates = args.includes('--check');

  const report = runFullBalanceSuite({
    seed,
    mirrorMatchesPerPairSlot: mirrorMatches,
    crossSlotMatchesPerPairCombo: crossMatches,
    fleetMatchesPerPair: fleetMatches,
    coalitionMatches,
  });

  if (jsonOutput) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(formatBalanceReport(report));
  }

  if (checkGates) {
    const violations: string[] = [];
    for (const fac of SIM_FACTION_ORDER) {
      const rate = report.overallFactionWinRates[fac];
      if (rate < 0.45 || rate > 0.55) {
        violations.push(`Overall win rate out of [45%, 55%] for ${fac}: ${(rate * 100).toFixed(1)}%`);
      }
      for (const opp of SIM_FACTION_ORDER) {
        if (fac === opp) continue;
        const pair = report.combinedPairwiseMatrix[fac][opp];
        if (pair < 0.35 || pair > 0.65) {
          violations.push(
            `Pairwise win rate out of [35%, 65%] for ${fac} vs ${opp}: ${(pair * 100).toFixed(1)}%`,
          );
        }
      }
    }
    for (const slot of SIM_SLOT_ORDER) {
      for (const fac of SIM_FACTION_ORDER) {
        const slotRate = report.oneVsOne.slotWinRates[slot][fac];
        if (slotRate < 0.42 || slotRate > 0.58) {
          violations.push(
            `Slot ${slot} win rate out of [42%, 58%] for ${fac}: ${(slotRate * 100).toFixed(1)}%`,
          );
        }
      }
    }
    const coalRate = report.coalitionWar.harmonicPactWinRate;
    if (coalRate < 0.46 || coalRate > 0.54) {
      violations.push(
        `Coalition 2v2 win rate out of [46%, 54%]: Harmonic Pact ${(coalRate * 100).toFixed(1)}%`,
      );
    }

    if (violations.length > 0) {
      console.error('\nBALANCE GATE VIOLATIONS:');
      for (const v of violations) console.error(`  - ${v}`);
      process.exitCode = 1;
    } else {
      console.log('\nALL BALANCE GATES PASSED.');
    }
  }
}

main();
