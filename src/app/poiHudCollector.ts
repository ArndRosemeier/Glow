import { FACTION_DEFINITIONS } from '../factions/index.ts';
import type { FormUnlockStore, GameMode } from '../player/index.ts';
import type { PoiHudCandidate, PoiHudSettings } from '../ui/index.ts';
import {
  FORM_REWARD_META,
  formatMegastructureLabel,
  type SectorManager,
  type SovereignCoreMapSnapshot,
} from '../world/index.ts';

/**
 * Collects live world-space POI marker candidates across active sectors into `out`
 * (reusing the array to avoid per-frame allocations) honoring per-category visibility settings.
 */
export function collectPoiHudCandidates(
  sectorManager: SectorManager,
  formUnlockStore: FormUnlockStore,
  mode: GameMode,
  playerX: number,
  playerZ: number,
  poiCfg: Readonly<PoiHudSettings>,
  out: PoiHudCandidate[],
  sovereignCores?: readonly SovereignCoreMapSnapshot[],
): void {
  out.length = 0;

  if (poiCfg.relic_shrine) {
    for (const shrine of sectorManager.getRelicShrinesInActiveSectors()) {
      if (shrine.claimed || formUnlockStore.isSiteClaimed(shrine.spec.shrineId, mode)) {
        continue;
      }
      const meta = FORM_REWARD_META[shrine.spec.formId];
      out.push({
        id: shrine.spec.shrineId,
        category: 'relic_shrine',
        label: meta ? `${meta.shortLabel} RELIC` : 'RELIC SHRINE',
        x: shrine.spec.position[0],
        y: shrine.spec.position[1] + 5.5,
        z: shrine.spec.position[2],
      });
    }
  }

  if (poiCfg.blueprint_vault) {
    for (const vault of sectorManager.getBlueprintVaultsInActiveSectors()) {
      if (!vault.live) continue;
      const meta = FORM_REWARD_META[vault.formId];
      out.push({
        id: vault.vaultId,
        category: 'blueprint_vault',
        label: meta ? `${meta.shortLabel} VAULT` : 'BLUEPRINT VAULT',
        x: vault.position[0],
        y: vault.position[1] + 6.5,
        z: vault.position[2],
      });
    }
  }

  if (poiCfg.regional_centerpiece) {
    for (const cp of sectorManager.getCenterpiecesInActiveSectors()) {
      const matchedCore = sovereignCores?.find(
        (core) => core.sx === cp.sx && core.sz === cp.sz && core.centerpieceKind === cp.kind,
      );
      if (matchedCore) {
        out.push({
          id: cp.id,
          category: 'regional_centerpiece',
          label: matchedCore.liberated
            ? `${matchedCore.name} · LIBERATED`
            : `${matchedCore.name} · SOVEREIGN CORE`,
          x: matchedCore.x,
          y: matchedCore.y + 12,
          z: matchedCore.z,
          accentCss: matchedCore.liberated ? '#2cf6ff' : matchedCore.accentCss,
        });
      } else {
        out.push({
          id: cp.id,
          category: 'regional_centerpiece',
          label: cp.label,
          x: cp.center[0],
          y: cp.center[1] + Math.min(48, cp.peakHeight * 0.35),
          z: cp.center[2],
        });
      }
    }
  }

  if (poiCfg.mountain_tunnel) {
    for (const tunnel of sectorManager.getTunnelsInActiveSectors()) {
      const ps = tunnel.portalStart;
      const pe = tunnel.portalEnd;
      const dsSq = (ps.x - playerX) * (ps.x - playerX) + (ps.z - playerZ) * (ps.z - playerZ);
      const deSq = (pe.x - playerX) * (pe.x - playerX) + (pe.z - playerZ) * (pe.z - playerZ);
      const portal = dsSq <= deSq ? ps : pe;
      out.push({
        id: tunnel.id,
        category: 'mountain_tunnel',
        label: tunnel.label,
        x: portal.x,
        y: portal.y + 8.5,
        z: portal.z,
      });
    }
  }

  if (poiCfg.grand_plan) {
    for (const gp of sectorManager.getGrandPlanTargetsInActiveSectors()) {
      if (gp.kind !== 'stage_expansion' || gp.currentStage === undefined || gp.currentStage >= 4) {
        continue;
      }
      out.push({
        id: `gp_${gp.id}`,
        category: 'grand_plan',
        label: `GRAND PLAN STG ${gp.currentStage}/4`,
        x: gp.anchorPosition[0],
        y: gp.anchorPosition[1] + 8.0,
        z: gp.anchorPosition[2],
      });
    }
  }

  if (poiCfg.relay_gate) {
    for (const gate of sectorManager.getRelayGatesInActiveSectors()) {
      if (!gate.live) continue;
      const fDef = FACTION_DEFINITIONS[gate.factionId];
      out.push({
        id: gate.gateId,
        category: 'relay_gate',
        label: `${fDef.shortCode} RELAY GATE`,
        x: gate.position[0],
        y: gate.position[1] + 10.0,
        z: gate.position[2],
        accentCss: fDef.cssColor,
      });
    }
  }

  if (poiCfg.megastructure) {
    for (const mega of sectorManager.getMegastructuresInActiveSectors()) {
      out.push({
        id: `mega_${mega.id}`,
        category: 'megastructure',
        label: formatMegastructureLabel(mega.dna),
        x: mega.center[0],
        y: mega.center[1] + 12.0,
        z: mega.center[2],
      });
    }
  }

  if (poiCfg.elastic_bumper) {
    for (const bumper of sectorManager.getElasticBumpersInActiveSectors()) {
      out.push({
        id: bumper.meta.id,
        category: 'elastic_bumper',
        label: 'ELASTIC BUMPER',
        x: bumper.meta.center[0],
        y: bumper.meta.center[1] + bumper.meta.height * 0.65,
        z: bumper.meta.center[2],
      });
    }
  }
}
