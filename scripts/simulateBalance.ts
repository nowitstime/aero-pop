import {
  BOSS_UNLOCK_RARITY_LEVEL,
  CRYSTAL_UNLOCK_RARITY_LEVEL,
  getBossBaseValue,
  getBossSpawnInterval,
  getChainBranches,
  getChainTargets,
  getCrystalSpawnChance,
  getFreshCatchMaxBonus,
  getRapidBeams,
  getRapidFireRate,
  getSpikeCount,
  getSpikeRegrowSeconds,
  getSplashMaxHits,
  getTargetBubbleCount,
  getUpgradeConfig,
  getUpgradeCost,
  getValueMultiplier,
  hasSplashEcho,
} from '../src/game/balance';
import type { AnyUpgradeId } from '../src/game/types';

const ALL_IDS: AnyUpgradeId[] = [
  'flow',
  'value',
  'fresh',
  'power',
  'rarity',
  'pins',
  'rapid',
  'splash',
  'chain',
];

function avgBaseValue(rarityLv: number, powerLv: number): number {
  if (rarityLv === 0) return 1;
  const pChance = Math.min(0.86, 0.16 + (rarityLv - 1) * 0.029);
  const maxSpec = Math.min(1, 0.2 + (rarityLv - 1) * 0.034);
  const rScale = 2.8 + rarityLv * 1.9 + Math.pow(rarityLv, 1.48) * 0.5;
  const avgR = 0.08 + 0.42 * (maxSpec - 0.08);
  const prismBv = 1 + Math.pow(avgR, 1.72) * rScale;
  const baseAvg = (1 - pChance) * 1 + pChance * prismBv;

  const cChance = getCrystalSpawnChance(rarityLv);
  const toughness = Math.min(18, 2.0 * 1.4 + Math.min(12, powerLv * 0.45));
  const crystalBv = (baseAvg + 2) * (3.2 + toughness * 0.72);
  return (1 - cChance) * baseAvg + cChance * crystalBv;
}

function simulate(activeCps: number, avgDepthRatio: number, label: string): void {
  const levels: Record<AnyUpgradeId, number> = {
    flow: 0,
    value: 0,
    fresh: 0,
    power: 0,
    rarity: 0,
    pins: 0,
    spikeBonus: 0,
    streak: 0,
    bounty: 0,
    fever: 0,
    rapid: 0,
    splash: 0,
    chain: 0,
  };
  const totalPossible = ALL_IDS.reduce((acc, id) => acc + getUpgradeConfig(id).maxLevel, 0);
  const milestones: Array<[string, number, string]> = [];
  const seen = new Set<string>();

  const record = (tag: string, timeSec: number, detail: string) => {
    if (seen.has(tag)) return;
    seen.add(tag);
    milestones.push([tag, timeSec / 60, detail]);
  };

  let pops = 0;
  let t = 0;

  const incomePerSec = () => {
    const tb = getTargetBubbleCount(1440, 900, levels.flow);
    const flowSpeed = 1 + levels.flow * 0.068;
    const spawnCap = tb * (0.145 * flowSpeed);

    const rapidRate =
      levels.rapid === 0
        ? 0
        : getRapidFireRate(levels.rapid) * getRapidBeams(levels.rapid) * 0.62;
    const splashRate =
      levels.splash === 0
        ? 0
        : activeCps *
          (1 +
            getSplashMaxHits(levels.splash) *
              (hasSplashEcho(levels.splash) ? 1.35 : 1) *
              0.45);
    const chainRate =
      levels.chain === 0
        ? 0
        : activeCps *
          (1 + getChainTargets(levels.chain) * getChainBranches(levels.chain) * 0.42);

    const activePps =
      activeCps > 0.5 ? Math.max(activeCps, rapidRate, splashRate, chainRate) : activeCps;
    // Matches full-physics runs: spikes land about 80% of the hits their tips allow
    const spikePps = (getSpikeCount(levels.pins) / getSpikeRegrowSeconds(levels.pins)) * 0.8;

    const effActive = Math.min(spawnCap, activePps);
    const effSpikes = Math.min(Math.max(0, spawnCap - effActive), spikePps);

    const bv = avgBaseValue(levels.rarity, levels.power);
    const mult = getValueMultiplier(levels.value);
    const freshMult = 1 + getFreshCatchMaxBonus(levels.fresh) * avgDepthRatio;
    let inc = (effActive * freshMult + effSpikes) * bv * mult;

    if (levels.rarity >= BOSS_UNLOCK_RARITY_LEVEL) {
      const killProb = Math.min(
        0.92,
        (activeCps >= 1.0 ? 0.38 : 0.12) +
          levels.power * 0.025 +
          (Math.max(levels.rapid, levels.splash, levels.chain) >= 5 ? 0.2 : 0)
      );
      const bossVal = getBossBaseValue(levels.rarity, levels.power) * mult;
      const bossFresh = 1 + getFreshCatchMaxBonus(levels.fresh) * avgDepthRatio * 0.7;
      inc += (bossVal * bossFresh * killProb) / getBossSpawnInterval(levels.rarity);
    }
    return inc;
  };

  while (t < 3600 * 6) {
    const inc = incomePerSec();
    pops += inc;
    t += 1;

    let bought = true;
    while (bought) {
      bought = false;
      const candidates: Array<{ prio: number; cost: number; id: AnyUpgradeId }> = [];
      for (const id of ALL_IDS) {
        const cfg = getUpgradeConfig(id);
        if (levels[id] >= cfg.maxLevel) continue;
        const c = getUpgradeCost(id, levels[id]);
        if (pops >= c) {
          const prio =
            c * (id === 'power' && levels.rarity < CRYSTAL_UNLOCK_RARITY_LEVEL ? 3.5 : 1);
          candidates.push({ prio, cost: c, id });
        }
      }
      candidates.sort((a, b) => a.prio - b.prio);
      const pick = candidates[0];
      if (!pick) continue;

      pops -= pick.cost;
      levels[pick.id] += 1;
      bought = true;

      record('first_upgrade', t, `${pick.id} Lv${levels[pick.id]}`);
      if (pick.id === 'fresh' && levels.fresh === 1) record('fresh_catch_1', t, 'Fresh Catch Lv1');
      if (pick.id === 'pins' && levels.pins === 1) record('sky_spikes_1', t, 'Sky Spikes Lv1');
      if (pick.id === 'rarity' && levels.rarity === CRYSTAL_UNLOCK_RARITY_LEVEL) {
        record('crystals_unlock', t, `Rarity Lv${CRYSTAL_UNLOCK_RARITY_LEVEL}`);
      }
      if (pick.id === 'rapid' && levels.rapid === 1) record('rapid_1', t, 'Rapid Lv1');
      if (pick.id === 'rarity' && levels.rarity === BOSS_UNLOCK_RARITY_LEVEL) {
        record('boss_unlock', t, `Rarity Lv${BOSS_UNLOCK_RARITY_LEVEL}`);
      }
      if (pick.id === 'splash' && levels.splash === 1) record('splash_1', t, 'Splash Lv1');
      if (pick.id === 'chain' && levels.chain === 1) record('chain_1', t, 'Chain Lv1');

      const sumLv = ALL_IDS.reduce((acc, id) => acc + levels[id], 0);
      for (const pct of [25, 50, 75, 90, 100]) {
        if (sumLv >= Math.ceil((totalPossible * pct) / 100)) {
          record(`${pct}%`, t, `${sumLv}/${totalPossible} (${Math.round(inc).toLocaleString()}/s)`);
        }
      }
    }

    if (ALL_IDS.reduce((acc, id) => acc + levels[id], 0) >= totalPossible) {
      break;
    }
  }

  console.log(`\n=== ${label} (cps=${activeCps}, depth=${avgDepthRatio.toFixed(2)}, ${totalPossible} levels) ===`);
  for (const [tag, mins, detail] of milestones) {
    console.log(`  ${tag.padEnd(16)} ${mins.toFixed(2).padStart(6)} min  | ${detail}`);
  }
}

simulate(2.6, 0.8, 'Active Low-Catcher');
simulate(1.4, 0.45, 'Casual Mid-Sky');
simulate(0.4, 0.3, 'Semi-Idle Spike-Focused');
