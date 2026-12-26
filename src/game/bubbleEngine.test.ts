import test from 'node:test';
import assert from 'node:assert/strict';
import {
  adoptSavedProgress,
  BOSS_UNLOCK_RARITY_LEVEL,
  buyOrUpgradeMode,
  buyPassiveUpgrade,
  computeProgressState,
  createBossBubble,
  createTitanBubble,
  createBubble,
  createInitialWorld,
  CRYSTAL_UNLOCK_RARITY_LEVEL,
  equipMode,
  findTopmostBubbleIndexAt,
  getNextMode,
  formatCompactNumber,
  getChainBranches,
  getCrystalHpRange,
  getCrystalSpawnChance,
  getFreshCatchMultiplier,
  getPopDamage,
  getRapidBeams,
  getRapidFireRate,
  getRapidReach,
  getSpikeCount,
  getSpikeRegrowSeconds,
  getTargetBubbleCount,
  getTapMaxMultiplier,
  getUpgradeConfig,
  getUpgradeCost,
  getValueMultiplier,
  isBossUnlocked,
  isEverythingMaxed,
  EQUIP_MODE_ORDER,
  PASSIVE_UPGRADE_ORDER,
  getBubblePayout,
  getTitanHp,
  TITAN_STARTING_HP,
  TITAN_UNLOCK_TOTAL_POPS,
  LEGACY_STORAGE_V1,
  LEGACY_STORAGE_V4,
  loadSavedGame,
  popBubbleAt,
  resetWorldProgress,
  resizeWorld,
  saveGame,
  setRapidPointer,
  spawnPayoutCue,
  stepWorld,
  STORAGE_KEY,
  type Bubble,
  type BubbleKind,
  type EquipModeId,
  FEVER_METER_FULL,
  parseRawSave,
  getFeverMultiplier,
  getFeverSeconds,
  getIncomeBoost,
  STREAK_FULL_HITS,
} from './bubbleEngine';
import { parseColor } from './glContext';
import { summarizeRun } from './perfReport';

function createSeededRng(seed = 42): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

function makeBubble(
  id: number,
  x: number,
  y: number,
  opts?: { kind?: BubbleKind; baseValue?: number; hp?: number; radius?: number; vy?: number }
): Bubble {
  const hp = opts?.hp ?? 1;
  const kind: BubbleKind = opts?.kind ?? (hp > 1 ? 'crystal' : 'normal');
  return {
    id,
    kind,
    x,
    y,
    baseX: x,
    radius: opts?.radius ?? 36,
    vx: 0,
    vy: opts?.vy ?? 45,
    pinImmuneTimer: 0,
    swayAmp: 0,
    swaySpeed: 0,
    swayPhase: 0,
    wobbleSpeed: 1,
    wobblePhase: 0,
    rarity: kind === 'boss' ? 0.95 : (opts?.baseValue ?? 1) > 1 ? 0.5 : 0,
    baseValue: opts?.baseValue ?? 1,
    hp,
    maxHp: hp,
    hitFlash: 0,
    hitSquash: 0,
    crackSeed: 0.5,
    hueStart: kind === 'boss' ? 42 : 196,
    hueSpan: kind === 'boss' ? 360 : 50,
    colorSpeed: kind === 'boss' ? 2.1 : 1,
    colorPhase: 0,
    age: 1,
    scaleIn: 1,
  };
}

function withMockLocalStorage(initial: Record<string, string>, fn: () => void): void {
  const store = new Map<string, string>(Object.entries(initial));
  const prevWindow = (globalThis as { window?: unknown }).window;
  (globalThis as { window?: unknown }).window = {
    localStorage: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, val: string) => {
        store.set(key, String(val));
      },
      removeItem: (key: string) => {
        store.delete(key);
      },
      clear: () => store.clear(),
    },
  };
  try {
    fn();
  } finally {
    if (prevWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = prevWindow;
    }
  }
}

test('rebalanced economy scales cleanly across calm start, milestone bonuses, and high caps', () => {
  const startCount = getTargetBubbleCount(1440, 900, 0);
  const endCount = getTargetBubbleCount(1440, 900, 30);
  assert.ok(getUpgradeCost('chain', 0) >= 1800);

  // Compounding Value multiplier with milestone bumps
  assert.equal(getValueMultiplier(0), 1);
  assert.ok(getValueMultiplier(30) > 120, 'Lv 30 Value multiplier should be strong (~127x)');
  assert.ok(getPopDamage(25) >= 60, 'Lv 25 Pop Power should crush endgame crystals');

  // Compact number formatting
  assert.equal(formatCompactNumber(950), '950');
  assert.equal(formatCompactNumber(12400), '12.4K');
  assert.equal(formatCompactNumber(2450000), '2.45M');
  assert.equal(formatCompactNumber(Infinity), '0');
  assert.equal(formatCompactNumber(Number.NaN), '0');
});

test('Crystals are gated behind Prism Rarity Lv 3+ and HP stays above Pop Power', () => {
  assert.equal(getCrystalSpawnChance(0), 0);
  assert.equal(getCrystalSpawnChance(CRYSTAL_UNLOCK_RARITY_LEVEL - 1), 0);
  assert.ok(getCrystalSpawnChance(CRYSTAL_UNLOCK_RARITY_LEVEL) > 0);

  const rng = createSeededRng(7);
  const earlyWorld = createInitialWorld(
    1440,
    900,
    { upgrades: { flow: 0, value: 0, fresh: 0, power: 0, rarity: 2, pins: 0, spikeBonus: 0, streak: 0, bounty: 0, fever: 0 } },
    rng
  );
  for (let i = 0; i < 120; i++) {
    const b = createBubble(earlyWorld, rng);
    assert.equal(b.kind, 'normal', 'no Crystals may spawn before Prism Rarity Lv 3');
    assert.equal(b.maxHp, 1);
  }

  for (const powerLv of [0, 6, 12, 18, 25]) {
    const dmg = getPopDamage(powerLv);
    const { minHp, maxHp } = getCrystalHpRange(powerLv, powerLv + 1);
    assert.ok(minHp > dmg, `Power Lv ${powerLv}: minHp (${minHp}) must exceed dmg (${dmg})`);
    assert.ok(maxHp > minHp, `Power Lv ${powerLv}: maxHp (${maxHp}) must exceed minHp (${minHp})`);
  }

  // Verify multi-hit cracking emits glassClink with increasing damageRatio then crystalShatter
  const crystalWorld = createInitialWorld(
    1440,
    900,
    { upgrades: { flow: 0, value: 0, fresh: 0, power: 0, rarity: 5, pins: 0, spikeBonus: 0, streak: 0, bounty: 0, fever: 0 } },
    rng
  );
  crystalWorld.bubbles = [makeBubble(1, 500, 400, { kind: 'crystal', hp: 3, baseValue: 10 })];

  const hit1 = popBubbleAt(crystalWorld, 500, 400, rng);
  assert.equal(hit1.crackedOnly, true);
  const clink1 = hit1.soundEvents.find((e) => e.type === 'glassClink');
  assert.ok(clink1 && clink1.type === 'glassClink');
  assert.ok(Math.abs(clink1.damageRatio - 1 / 3) < 0.01);

  const hit2 = popBubbleAt(crystalWorld, 500, 400, rng);
  assert.equal(hit2.crackedOnly, true);
  const clink2 = hit2.soundEvents.find((e) => e.type === 'glassClink');
  assert.ok(clink2 && clink2.type === 'glassClink');
  assert.ok(clink2.damageRatio > clink1.damageRatio);

  const hit3 = popBubbleAt(crystalWorld, 500, 400, rng);
  assert.equal(hit3.popped, true);
  assert.equal(hit3.wasCrystal, true);
  assert.ok(hit3.soundEvents.some((e) => e.type === 'crystalShatter'));
});

test('Sovereign Boss bubbles unlock at Rarity Lv 5+, are compact, tough, and pay huge jackpots', () => {
  assert.equal(isBossUnlocked(BOSS_UNLOCK_RARITY_LEVEL - 1), false);
  assert.equal(isBossUnlocked(BOSS_UNLOCK_RARITY_LEVEL), true);

  const rng = createSeededRng(44);
  const lockedWorld = createInitialWorld(
    1440,
    900,
    { upgrades: { flow: 0, value: 0, fresh: 0, power: 2, rarity: 4, pins: 0, spikeBonus: 0, streak: 0, bounty: 0, fever: 0 } },
    rng
  );
  lockedWorld.bossTimer = 0.01;
  const lockedStep = stepWorld(lockedWorld, 0.04, rng, true);
  assert.equal(lockedStep.bossSpawned, false);

  const bossWorld = createInitialWorld(
    1440,
    900,
    { upgrades: { flow: 0, value: 0, fresh: 0, power: 2, rarity: 5, pins: 0, spikeBonus: 0, streak: 0, bounty: 0, fever: 0 } },
    rng
  );
  bossWorld.bubbles = [];
  bossWorld.spawnTimer = 99;
  bossWorld.bossTimer = 0.01;

  const arrival = stepWorld(bossWorld, 0.04, rng, true);
  assert.equal(arrival.bossSpawned, true);
  assert.ok(arrival.soundEvents.some((e) => e.type === 'bossArrival'));

  const boss = bossWorld.bubbles.find((b) => b.kind === 'boss');
  assert.ok(boss, 'Boss bubble should be spawned');
  assert.ok(boss.radius <= 32, 'Boss bubble should stay compact');
  assert.ok(boss.vy < 26, 'Boss bubble should drift slower than ordinary bubbles');
  assert.ok(boss.maxHp >= 16, 'Boss bubble should require many hits');
  assert.ok(boss.baseValue >= 100, 'Boss jackpot should be large');

  // Shatter the boss manually and verify bossShatter sound event
  const directBoss = createBossBubble(bossWorld, rng);
  directBoss.x = 600;
  directBoss.y = 450;
  directBoss.hp = 1;
  bossWorld.bubbles = [directBoss];
  const shatter = popBubbleAt(bossWorld, 600, 450, rng);
  assert.equal(shatter.wasBoss, true);
  assert.equal(shatter.popped, true);
  assert.ok(shatter.soundEvents.some((e) => e.type === 'bossShatter'));
  assert.ok(bossWorld.hitStopTimer > 0, 'Boss shatter should trigger micro hit-stop');
  assert.ok(bossWorld.shakeIntensity > 0, 'Boss shatter should trigger subtle screen shake');
});

test('Fresh Catch rewards low manual pops, ignores passive Sky Spikes, and empty clicks spawn tap ripples', () => {
  assert.equal(getFreshCatchMultiplier(800, 900, 0, true), 1);
  assert.equal(getFreshCatchMultiplier(800, 900, 10, false), 1);
  const lowMult = getFreshCatchMultiplier(820, 900, 10, true);
  const highMult = getFreshCatchMultiplier(200, 900, 10, true);
  assert.ok(lowMult > 2.2, `Low manual pop should earn big bonus (got ${lowMult})`);
  assert.equal(highMult, 1, 'High sky pop should remain baseline 1x');

  const rng = createSeededRng(17);
  const world = createInitialWorld(
    1440,
    900,
    { upgrades: { flow: 0, value: 0, fresh: 10, power: 0, rarity: 0, pins: 0, spikeBonus: 0, streak: 0, bounty: 0, fever: 0 } },
    rng
  );
  world.bubbles = [
    makeBubble(1, 300, 820, { baseValue: 10 }),
    makeBubble(2, 600, 200, { baseValue: 10 }),
  ];

  const lowPop = popBubbleAt(world, 300, 820, rng);
  const highPop = popBubbleAt(world, 600, 200, rng);
  assert.ok(lowPop.valueEarned > highPop.valueEarned * 2);

  // Empty-sky click spawns a subtle tap ripple
  world.rings.forEach((r) => {
    r.active = false;
  });
  const miss = popBubbleAt(world, 1000, 500, rng);
  assert.equal(miss.hit, false);
  assert.ok(world.rings.some((r) => r.active), 'empty-sky tap should spawn a subtle water ripple');
});

test('reworked Rapid sweeps bubbles inside its aura, enforces click cooldown, and fires multi-beams', () => {
  const rng = createSeededRng(88);
  const world = createInitialWorld(
    1440,
    900,
    { pops: 10000, totalPopped: 10000, modes: { tap: 0, rapid: 1, chain: 0 }, equippedMode: 'rapid' },
    rng
  );
  world.spawnTimer = 99;

  const lv1Reach = getRapidReach(1);
  assert.ok(getRapidFireRate(1) <= 2.2, 'Rapid Lv 1 should start calm');
  assert.ok(getRapidFireRate(20) >= 24, 'Rapid Lv 20 should be a blistering fire storm');
  assert.equal(getRapidBeams(1), 1);
  assert.equal(getRapidBeams(14), 3);
  assert.ok(lv1Reach >= 44);

  world.bubbles = [
    makeBubble(1, 500 + 35, 450, { radius: 24, baseValue: 2 }),
    makeBubble(2, 500 - 30, 450, { radius: 24, baseValue: 2 }),
  ];
  setRapidPointer(world, true, 500, 450);

  const step = stepWorld(world, 0.04, rng, true);
  assert.equal(step.rapidFired, true);
  assert.equal(step.poppedCount, 1);
  assert.equal(world.bubbles.length, 1);

  const cooldownBefore = world.rapid.cooldown;
  assert.ok(cooldownBefore > 0);
  const nearMiss = popBubbleAt(world, 500 - 30, 450, rng);
  assert.equal(nearMiss.hit, false, 'Rapid auto-lock must respect fire cooldown');
  const directTap = popBubbleAt(world, 500 + 35, 450, rng);
  assert.equal(directTap.popped, true, 'Tapping right on a bubble always pops it');
  assert.equal(world.rapid.cooldown, cooldownBefore, 'A direct tap leaves the fire timer alone');

  world.modes.rapid = 14;
  world.rapid.cooldown = 0;
  world.bubbles = [
    makeBubble(10, 500, 450, { radius: 24 }),
    makeBubble(11, 540, 450, { radius: 24 }),
    makeBubble(12, 460, 450, { radius: 24 }),
  ];
  const volley = popBubbleAt(world, 500, 450, rng);
  assert.equal(volley.hit, true);
  assert.equal(volley.popped, true);
  assert.equal(world.bubbles.length, 0, 'Lv 14 Rapid click should pop all 3 bubbles in one volley');
});

test('endgame Chain forks into parallel prism lightning branches across the sky', () => {
  const rng = createSeededRng(19);
  assert.equal(getChainBranches(1), 1);
  assert.equal(getChainBranches(6), 2);
  assert.equal(getChainBranches(13), 3);

  const world = createInitialWorld(
    1440,
    900,
    { pops: 500, totalPopped: 500, modes: { tap: 0, rapid: 0, chain: 8 }, equippedMode: 'chain' },
    rng
  );
  world.spawnTimer = 99;
  world.bubbles = [
    makeBubble(1, 500, 450, { baseValue: 1 }),
    makeBubble(2, 620, 440, { baseValue: 2 }),
    makeBubble(3, 380, 440, { baseValue: 2 }),
    makeBubble(4, 740, 430, { baseValue: 3 }),
    makeBubble(5, 260, 430, { baseValue: 3 }),
  ];

  popBubbleAt(world, 500, 450, rng);
  let poppedByChain = 0;
  let sawChainHop = false;
  for (let i = 0; i < 20; i++) {
    const step = stepWorld(world, 0.04, rng, true);
    if (step.chainHopped) sawChainHop = true;
    poppedByChain += step.poppedCount;
  }
  assert.equal(sawChainHop, true);
  assert.equal(poppedByChain, 4);
  assert.equal(world.bubbles.length, 0);
});

test('enableActivePlay=false prevents Chain, Rapid, Spikes, and Bosses from acting on title screen', () => {
  const rng = createSeededRng(31);
  const world = createInitialWorld(
    1440,
    900,
    {
      upgrades: { flow: 0, value: 0, fresh: 0, power: 0, rarity: 5, pins: 10, spikeBonus: 0, streak: 0, bounty: 0, fever: 0 },
      modes: { tap: 0, rapid: 1, chain: 8 },
      equippedMode: 'chain',
    },
    rng
  );
  world.spawnTimer = 99;
  world.bossTimer = 0.01;
  const spike = world.pins[3];
  world.bubbles = [
    makeBubble(1, 500, 450),
    makeBubble(2, 560, 450),
    makeBubble(3, spike.x, spike.y + 10, { vy: 80 }),
  ];

  popBubbleAt(world, 500, 450, rng);

  const beforePops = world.pops;
  for (let i = 0; i < 12; i++) {
    const step = stepWorld(world, 0.03, rng, false);
    assert.equal(step.poppedCount, 0);
    assert.equal(step.bossSpawned, false);
    assert.equal(step.soundEvents.length, 0);
  }
  assert.equal(world.pops, beforePops);
});

test('reducedMotion preserves full spawnTimer and Rapid cooldown speed', () => {
  const rng = createSeededRng(50);
  const a = createInitialWorld(
    1440,
    900,
    { modes: { tap: 0, rapid: 5, chain: 0 }, equippedMode: 'rapid' },
    rng
  );
  const b = createInitialWorld(
    1440,
    900,
    { modes: { tap: 0, rapid: 5, chain: 0 }, equippedMode: 'rapid' },
    createSeededRng(50)
  );
  a.spawnTimer = 1.0;
  b.spawnTimer = 1.0;
  a.rapid.cooldown = 0.5;
  b.rapid.cooldown = 0.5;

  stepWorld(a, 0.04, rng, true, false);
  stepWorld(b, 0.04, createSeededRng(50), true, true);

  assert.equal(b.spawnTimer, a.spawnTimer);
  assert.equal(b.rapid.cooldown, a.rapid.cooldown);
});

test('buyPassiveUpgrade, buyOrUpgradeMode, equipMode, and resetWorldProgress work cleanly', () => {
  const rng = createSeededRng(99);
  const flowCost = getUpgradeCost('flow', 0);
  const rapidCost = getUpgradeCost('rapid', 0);
  const world = createInitialWorld(
    1440,
    900,
    { pops: flowCost + rapidCost + 50, totalPopped: 500 },
    rng
  );

  assert.equal(equipMode(world, 'rapid'), false, 'cannot equip locked mode');

  const flowBuy = buyPassiveUpgrade(world, 'flow');
  assert.equal(flowBuy.purchased, true);
  assert.equal(world.upgrades.flow, 1);

  const rapidBuy = buyOrUpgradeMode(world, 'rapid');
  assert.equal(rapidBuy.purchased, true);
  assert.equal(world.modes.rapid, 1);
  assert.equal(world.equippedMode, 'rapid');

  assert.equal(equipMode(world, 'tap'), true);
  assert.equal(world.equippedMode, 'tap');

  world.bubbles.push(makeBubble(999, 500, 400, { kind: 'boss', hp: 50, baseValue: 500 }));
  world.droplets[0].active = true;
  world.rings[0].active = true;
  world.cues[0].active = true;
  world.rapid.cooldown = 0.8;

  const afterReset = resetWorldProgress(world, rng);
  assert.equal(afterReset.pops, 0);
  assert.equal(afterReset.totalPopped, 0);
  assert.equal(afterReset.level, 1);
  assert.equal(afterReset.equippedMode, 'tap');
  assert.equal(world.rapid.cooldown, 0);
  assert.equal(world.droplets[0].active, false);
  assert.equal(world.rings[0].active, false);
  assert.equal(world.cues[0].active, false);
  assert.ok(world.bubbles.length >= 4 && world.bubbles.length <= 8, 'starter bubbles should be re-seeded');
  assert.ok(world.bubbles.every((b) => b.id !== 999), 'old endgame bubbles must be cleared');
});

function createSpikeWorld(pins: number, power = 0, spikeBonus = 0) {
  const rng = createSeededRng(55);
  const world = createInitialWorld(
    1440,
    900,
    { upgrades: { flow: 0, value: 0, fresh: 0, power, rarity: 0, pins, spikeBonus, streak: 0, bounty: 0, fever: 0 } },
    rng
  );
  world.spawnTimer = 99;
  world.bubbles = [];
  return { world, rng };
}

test('Every Sky Spikes level adds spikes or faster regrowth, and they sit below the HUD', () => {
  assert.equal(getSpikeCount(0), 0);
  assert.equal(getSpikeCount(1), 1);
  assert.equal(getSpikeCount(20), 6);
  for (let lv = 1; lv < 20; lv++) {
    assert.ok(getSpikeRegrowSeconds(lv + 1) < getSpikeRegrowSeconds(lv));
  }
  const { world } = createSpikeWorld(20);
  assert.ok(world.pins.every((s) => s.baseY - s.reach >= 90));
});

test('A Sky Spike glides under a rising bubble, spends one tip to pop it, then regrows the tip', () => {
  const { world, rng } = createSpikeWorld(1);
  const spike = world.pins[0];
  world.bubbles = [makeBubble(1, spike.x + 150, spike.y + 260, { radius: 28, vy: 60 })];
  let popped = 0;
  for (let i = 0; i < 200 && popped === 0; i++) popped += stepWorld(world, 0.03, rng, true).poppedCount;
  assert.equal(popped, 1);
  assert.equal(spike.tips.filter((t) => t < 1).length, 1);

  for (let i = 0; i < 140; i++) stepWorld(world, 0.03, rng, true);
  assert.ok(spike.tips.every((t) => t === 1));
});

test('Blunt Sky Spikes let bubbles slide past and never trap them', () => {
  const { world, rng } = createSpikeWorld(16);
  for (const spike of world.pins) spike.tips.fill(-1000);
  for (let i = 0; i < 20; i++) {
    world.bubbles.push(makeBubble(100 + i, 120 + i * 62, 340, { radius: 18 + (i % 3) * 6, vy: 85 }));
  }
  let popped = 0;
  for (let i = 0; i < 180; i++) popped += stepWorld(world, 0.03, rng, true).poppedCount;
  assert.equal(popped, 0);
  assert.equal(world.bubbles.length, 0);
});

test("The player's pops regrow used-up tips on the bluntest Sky Spike", () => {
  const { world, rng } = createSpikeWorld(10);
  world.pins[0].tips = [0, 1, 1, 1];
  world.pins[1].tips = [0, 0, 1, 1];
  const before = world.pins[1].tips.reduce((a, b) => a + b);
  world.bubbles = [makeBubble(1, 700, 600)];
  popBubbleAt(world, 700, 600, rng);
  assert.ok(world.pins[1].tips.reduce((a, b) => a + b) > before);
  assert.deepEqual(world.pins[0].tips, [0, 1, 1, 1]);
});

test('Spike Bonus pays only on tips turned gold by hand pops, and gold wears off', () => {
  const earnFromSpike = (seconds: number, popByHand: boolean) => {
    const { world, rng } = createSpikeWorld(1, 0, 15);
    if (popByHand) {
      world.bubbles = [makeBubble(1, 700, 700)];
      popBubbleAt(world, 700, 700, rng);
    }
    world.bubbles = [];
    for (let t = 0; t < seconds; t += 0.05) stepWorld(world, 0.05, rng, true);
    const spike = world.pins[0];
    world.bubbles = [makeBubble(2, spike.x, spike.y + 20, { baseValue: 10 })];
    let earned = 0;
    for (let i = 0; i < 10; i++) earned += stepWorld(world, 0.03, rng, true).valueEarned;
    return earned;
  };
  assert.equal(earnFromSpike(0, true), 120);
  assert.equal(earnFromSpike(0, false), 10);
  assert.equal(earnFromSpike(2.5, true), 10);
});

test('Rapid turns tips gold at a limited rate, other styles on every pop', () => {
  const goldAfterThreePops = (mode: 'tap' | 'rapid') => {
    const { world, rng } = createSpikeWorld(10, 0, 5);
    world.modes.rapid = 1;
    world.equippedMode = mode;
    for (let i = 0; i < 3; i++) {
      world.bubbles = [makeBubble(i, 700, 700)];
      popBubbleAt(world, 700, 700, rng);
    }
    return world.pins.flatMap((s) => s.goldTips).filter((left) => left > 0).length;
  };
  assert.equal(goldAfterThreePops('tap'), 3);
  assert.equal(goldAfterThreePops('rapid'), 1);
});

test('A gold tip bursts nearby bubbles but leaves bosses alone', () => {
  const { world, rng } = createSpikeWorld(1, 0, 1);
  const spike = world.pins[0];
  spike.goldTips.fill(2);
  const boss = makeBubble(9, spike.x, spike.y + 110, { kind: 'boss', hp: 50, vy: 0 });
  world.bubbles = [
    makeBubble(1, spike.x, spike.y + 20, { vy: 0 }),
    makeBubble(2, spike.x + 100, spike.y, { vy: 0 }),
    makeBubble(3, spike.x - 100, spike.y, { vy: 0 }),
    makeBubble(4, spike.x + 400, spike.y, { vy: 0 }),
    boss,
  ];
  stepWorld(world, 0.01, rng, true);
  assert.deepEqual(world.bubbles.map((b) => b.id), [4, 9]);
  assert.equal(boss.hp, 50);
});

test('higher-value spectrum bubbles remain smaller', () => {
  const rng = createSeededRng(101);
  const world = createInitialWorld(
    1440,
    900,
    { upgrades: { flow: 0, value: 0, fresh: 0, power: 0, rarity: 10, pins: 0, spikeBonus: 0, streak: 0, bounty: 0, fever: 0 } },
    rng
  );
  let commonSum = 0;
  let commonCount = 0;
  let rareSum = 0;
  let rareCount = 0;
  for (let i = 0; i < 160; i++) {
    const b = createBubble(world, rng);
    if (b.kind !== 'normal') continue;
    if (b.rarity === 0) {
      commonSum += b.radius;
      commonCount++;
    } else if (b.rarity >= 0.45) {
      rareSum += b.radius;
      rareCount++;
    }
  }
  assert.ok(commonCount > 5 && rareCount > 5);
  assert.ok(rareSum / rareCount < commonSum / commonCount - 7);
});

test('computeProgressState and loadSavedGame sanitize Infinity, NaN, prototype keys, and migrate v1/v4 saves', () => {
  const infState = computeProgressState(
    Infinity,
    Infinity,
    { flow: 0, value: 0, fresh: 0, power: 0, rarity: 0, pins: 0, spikeBonus: 0, streak: 0, bounty: 0, fever: 0 },
    { tap: 0, rapid: 0, chain: 0 },
    'tap'
  );
  assert.equal(infState.pops, 0);
  assert.equal(infState.totalPopped, 0);
  assert.equal(infState.level, 1);
  assert.ok(Number.isFinite(infState.ratio));

  withMockLocalStorage(
    {
      [STORAGE_KEY]: JSON.stringify({
        pops: 'Infinity',
        totalPopped: 'NaN',
        upgrades: { flow: 999, value: -5 },
        modes: { tap: 0, rapid: 2, chain: 0 },
        equippedMode: 'toString',
      }),
    },
    () => {
      const loaded = loadSavedGame();
      assert.equal(loaded.pops, 0);
      assert.equal(loaded.totalPopped, 0);
      assert.equal(loaded.upgrades.flow, 30);
      assert.equal(loaded.upgrades.value, 0);
      assert.equal(loaded.modes.rapid, 2);
      assert.equal(loaded.equippedMode, 'tap');
    }
  );

  withMockLocalStorage(
    {
      [LEGACY_STORAGE_V4]: JSON.stringify({
        pops: 120,
        totalPopped: 80,
        upgrades: { pins: 4, spikeBonus: 0, streak: 0, bounty: 0, fever: 0 },
        modes: { splash: 3 },
        equippedMode: 'ricochet',
      }),
    },
    () => {
      const loaded = loadSavedGame();
      // Splash is gone: its three levels cost 680 + 1210 + 2155
      assert.equal(loaded.pops, 120 + 4045);
      assert.equal(loaded.totalPopped, 120 + 4045);
      assert.equal(loaded.upgrades.pins, 4);
      assert.equal('splash' in loaded.modes, false);
      assert.equal(loaded.equippedMode, 'tap');
    }
  );

  withMockLocalStorage({ [LEGACY_STORAGE_V1]: '250' }, () => {
    const loaded = loadSavedGame();
    assert.equal(loaded.pops, 250);
    assert.equal(loaded.totalPopped, 250);
    assert.equal(loaded.equippedMode, 'tap');
  });
});

test('resizeWorld clamps bubble positions and re-syncs Sky Spikes', () => {
  const rng = createSeededRng(23);
  const world = createInitialWorld(
    1440,
    900,
    { upgrades: { flow: 0, value: 0, fresh: 0, power: 0, rarity: 0, pins: 6, spikeBonus: 0, streak: 0, bounty: 0, fever: 0 } },
    rng
  );
  world.bubbles = [makeBubble(1, 1400, 400, { radius: 30 })];

  resizeWorld(world, 400, 700);
  assert.equal(world.width, 400);
  assert.equal(world.height, 700);
  assert.ok(world.bubbles[0].x <= 400 - 25.5 && world.bubbles[0].x >= 25.5);
  assert.equal(world.pins.length, 3);
  assert.ok(world.pins.every((s) => s.baseX > 0 && s.baseX < 400));

  world.bubbles = [makeBubble(2, 200, 600)];
  resizeWorld(world, 700, 350);
  assert.equal(world.bubbles[0].y, 300, 'Rotating keeps bubbles at the same relative height');
});

test('Chain and Rapid never hit bubbles still below the screen', () => {
  for (const mode of ['chain', 'rapid'] as const) {
    const rng = createSeededRng(9);
    const world = createInitialWorld(
      400,
      700,
      { modes: { tap: 0, rapid: 20, chain: 20 }, equippedMode: mode },
      rng
    );
    world.spawnTimer = 99;
    world.bubbles = [
      makeBubble(1, 200, 650, { vy: 0 }),
      makeBubble(2, 240, 760, { vy: 0 }),
      makeBubble(3, 250, 600, { vy: 0 }),
    ];
    popBubbleAt(world, 200, 650, rng);
    for (let i = 0; i < 60; i++) stepWorld(world, 1 / 60, rng, true);
    assert.deepEqual(world.bubbles.map((b) => b.id), [2], mode);
  }
});

test('a crystal surviving a Sky Spike plays the deflect sound', () => {
  const rng = createSeededRng(4);
  const world = createInitialWorld(
    800,
    700,
    { upgrades: { flow: 0, value: 0, fresh: 0, power: 0, rarity: 0, pins: 1, spikeBonus: 0, streak: 0, bounty: 0, fever: 0 } },
    rng
  );
  world.bubbles = [makeBubble(1, world.pins[0].x, world.pins[0].y, { hp: 50 })];
  const step = stepWorld(world, 1 / 60, rng, true);
  assert.equal(step.pinDeflected, true);
  assert.deepEqual(step.soundEvents, [{ type: 'pinDeflect' }]);
});

test('formatCompactNumber never prints 1000K or 1000M', () => {
  assert.equal(formatCompactNumber(999_499), '999K');
  assert.equal(formatCompactNumber(999_500), '1M');
  assert.equal(formatCompactNumber(999_999), '1M');
  assert.equal(formatCompactNumber(999_499_999), '999M');
  assert.equal(formatCompactNumber(999_500_000), '1B');
});

test('adoptSavedProgress takes upgrades from another tab and keeps unsaved pops', () => {
  const world = createInitialWorld(800, 700, { pops: 1005, totalPopped: 1005 });
  const snap = adoptSavedProgress(
    world,
    {
      pops: 978,
      totalPopped: 1000,
      upgrades: { flow: 0, value: 1, fresh: 0, power: 0, rarity: 0, pins: 2, spikeBonus: 0, streak: 0, bounty: 0, fever: 0 },
      modes: { tap: 0, rapid: 0, chain: 0 },
      equippedMode: 'tap',
    },
    5
  );
  assert.equal(snap.pops, 983);
  assert.equal(snap.totalPopped, 1005);
  assert.equal(snap.upgrades.value, 1);
  assert.equal(world.pins.length, getSpikeCount(2));
});

test('a damaged save is restored from the backup', () => {
  const store = new Map<string, string>();
  const g = globalThis as { window?: unknown };
  const originalWindow = g.window;
  g.window = {
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
    },
  };
  try {
    const data = loadSavedGame();
    saveGame({ ...data, pops: 500, totalPopped: 900 });
    saveGame({ ...data, pops: 510, totalPopped: 910 });
    store.set(STORAGE_KEY, '{"pops":5');
    assert.equal(loadSavedGame().totalPopped, 900);
    // Saving over a damaged save must not replace the good backup with it
    saveGame({ ...data, pops: 520, totalPopped: 920 });
    store.set(STORAGE_KEY, 'oops');
    assert.equal(loadSavedGame().totalPopped, 900);
  } finally {
    g.window = originalWindow;
  }
});

function createBoostWorld(upgrades: { streak?: number; bounty?: number; fever?: number }, rarity = 0) {
  const rng = createSeededRng(77);
  const world = createInitialWorld(
    1440,
    900,
    {
      upgrades: {
        flow: 0,
        value: 0,
        fresh: 0,
        power: 0,
        rarity,
        pins: 0,
        spikeBonus: 0,
        streak: 0,
        bounty: 0,
        fever: 0,
        ...upgrades,
      },
    },
    rng
  );
  world.spawnTimer = 99;
  world.bubbles = [];
  /** Places one plain bubble and pops it, returning the payout */
  const popOne = (): number => {
    world.bubbles = [];
    const b = createBubble(world, rng, 450);
    b.kind = 'normal';
    b.hp = 1;
    b.maxHp = 1;
    b.baseValue = 100;
    world.bubbles.push(b);
    return popBubbleAt(world, b.x, b.y, rng).valueEarned;
  };
  return { world, rng, popOne };
}

test('Pop Streak raises income with hits in a row, survives a miss, and drains when idle', () => {
  const { world, rng, popOne } = createBoostWorld({ streak: 20 });
  for (let i = 0; i < STREAK_FULL_HITS; i++) popOne();
  assert.equal(popOne(), 150);

  world.bubbles = [];
  popBubbleAt(world, 700, 450, rng);
  assert.ok(world.streakHits > 30 && world.streakHits < 40, 'a miss costs about a third');

  for (let i = 0; i < 120; i++) stepWorld(world, 1 / 60, rng);
  assert.ok(world.streakHits > 30, 'a short pause keeps the streak');
  for (let i = 0; i < 180; i++) stepWorld(world, 1 / 60, rng);
  assert.equal(world.streakHits, 0);
  assert.equal(popOne() < 103, true);
});

test('Streak and Fever do nothing until they are bought', () => {
  const { world, popOne } = createBoostWorld({});
  for (let i = 0; i < 400; i++) assert.equal(popOne(), 100);
  assert.equal(world.feverMeter, 0);
  assert.equal(getIncomeBoost(world), 1);
});

test('Bubble Fever starts when its meter fills, multiplies pops, then ends', () => {
  const { world, rng, popOne } = createBoostWorld({ fever: 5 });
  world.feverMeter = FEVER_METER_FULL - 0.5;
  assert.equal(popOne(), Math.round(100 * getFeverMultiplier(5)));
  assert.equal(world.feverLeft, getFeverSeconds(5));
  assert.equal(world.feverMeter, 0);

  for (let i = 0; i < getFeverSeconds(5) * 60 + 2; i++) stepWorld(world, 1 / 60, rng);
  assert.equal(world.feverLeft, 0);
  assert.equal(popOne(), 100);
});

test('Boss Bounty pays seconds of recent income, more for tougher bosses, and never less than before', () => {
  const kill = (bounty: number, income: number, hpScale: number): number => {
    const { world, rng } = createBoostWorld({ bounty }, 5);
    const boss = createBossBubble(world, rng);
    boss.y = 450;
    boss.maxHp *= hpScale;
    boss.hp = 1;
    world.bubbles = [boss];
    world.recentIncome = income;
    return popBubbleAt(world, boss.x, boss.y, rng).valueEarned;
  };
  const plain = kill(0, 1000, 1);
  assert.equal(kill(10, 0, 1), plain);
  assert.equal(kill(10, 1000, 1), 10_000);
  assert.equal(kill(10, 1000, 4), 40_000);
});

test('Saves from before the new upgrades load with them at level 0', () => {
  const save = parseRawSave(
    JSON.stringify({ pops: 5, totalPopped: 9, upgrades: { flow: 3, pins: 2 }, modes: {}, equippedMode: 'tap' })
  );
  assert.equal(save?.upgrades.flow, 3);
  assert.equal(save?.upgrades.streak, 0);
  assert.equal(save?.upgrades.fever, 0);
  assert.equal(save?.upgrades.bounty, 0);
});

function createTitanWorld(rapid: number) {
  const rng = createSeededRng(77);
  const world = createInitialWorld(
    390,
    844,
    {
      upgrades: { flow: 0, value: 0, fresh: 0, power: 10, rarity: 10, pins: 0, spikeBonus: 0, streak: 0, bounty: 0, fever: 0 },
      modes: { tap: 0, rapid, chain: 5 },
    },
    rng
  );
  world.bubbles = [];
  world.spawnTimer = 9999;
  world.bossTimer = 9999;
  return { world, rng };
}

test('Titans arrive once enough has been popped, even without Rapid', () => {
  const early = createTitanWorld(0);
  early.world.titanTimer = 0.01;
  early.world.totalPopped = TITAN_UNLOCK_TOTAL_POPS - 1;
  stepWorld(early.world, 0.04, early.rng, true);
  assert.equal(early.world.bubbles.length, 0);
  early.world.totalPopped = TITAN_UNLOCK_TOTAL_POPS;
  stepWorld(early.world, 0.04, early.rng, true);
  assert.ok(early.world.bubbles.some((b) => b.titan));
});

test('Titan health holds still early on, then grows', () => {
  assert.equal(getTitanHp(0, 0), TITAN_STARTING_HP);
  assert.equal(getTitanHp(6, 4), TITAN_STARTING_HP);
  assert.ok(getTitanHp(12, 11) > TITAN_STARTING_HP);
});

test('An escaping Titan pays a little for the damage done, and nothing if untouched', () => {
  const escape = (damageShare: number) => {
    const { world, rng } = createTitanWorld(0);
    const titan = createTitanBubble(world, rng);
    titan.hp = Math.round(titan.maxHp * (1 - damageShare));
    titan.y = -titan.radius * 1.2 - 7.9;
    world.bubbles.push(titan);
    const res = stepWorld(world, 0.05, rng, true);
    assert.equal(world.bubbles.length, 0);
    assert.equal(world.pops, res.valueEarned);
    return { earned: res.valueEarned, jackpot: getBubblePayout(titan, 0) };
  };
  assert.equal(escape(0).earned, 0);
  const half = escape(0.5);
  assert.ok(half.earned > 0 && half.earned < half.jackpot * 0.2);
});

test('Titans drift slower and take far more hits than the regular boss', () => {
  const { world, rng } = createTitanWorld(3);
  world.bubbles.push(createBossBubble(world, rng));
  world.totalPopped = TITAN_UNLOCK_TOTAL_POPS;
  world.titanTimer = 0.01;
  assert.equal(stepWorld(world, 0.04, rng, true).bossSpawned, true);
  const mini = world.bubbles.find((b) => b.kind === 'boss' && !b.titan)!;
  const titan = world.bubbles.find((b) => b.titan)!;
  assert.equal(titan.kind, 'boss');
  assert.ok(titan.vy < mini.vy * 0.7, 'Titan should be much slower');
  assert.ok(titan.maxHp > mini.maxHp * 8, 'Titan should be much tougher');
});

test('Holding Rapid shatters a Titan before it escapes and pays seconds of income', () => {
  const { world, rng } = createTitanWorld(4);
  world.recentIncome = 1e6;
  const titan = createTitanBubble(world, rng);
  world.bubbles.push(titan);
  equipMode(world, 'rapid');
  let earned = 0;
  for (let t = 0; t < 70 && titan.hp > 0; t += 0.05) {
    setRapidPointer(world, true, titan.x, titan.y);
    earned += stepWorld(world, 0.05, rng, true).valueEarned;
  }
  assert.ok(titan.hp <= 0, 'Titan should shatter');
  assert.ok(earned >= 25e6, 'payout should use income from when the Titan arrived');
});

test('Rapid stays locked on a boss in reach when a bubble is closer to the finger', () => {
  const { world, rng } = createTitanWorld(1);
  const titan = createTitanBubble(world, rng);
  titan.x = titan.baseX = 200;
  titan.y = 400;
  const near = makeBubble(500, 225, 400);
  world.bubbles.push(titan, near);
  equipMode(world, 'rapid');
  setRapidPointer(world, true, 225, 400);
  stepWorld(world, 0.02, rng, true);
  assert.ok(titan.hp < titan.maxHp);
  assert.ok(world.bubbles.includes(near));
});

test('parseColor supports 3-digit and 6-digit hex and rejects invalid hex', () => {
  assert.deepEqual(parseColor('#fff'), { r: 1, g: 1, b: 1, a: 1 });
  assert.deepEqual(parseColor('#000'), { r: 0, g: 0, b: 0, a: 1 });
  assert.deepEqual(parseColor('#0af'), { r: 0, g: 170 / 255, b: 1, a: 1 });
  assert.deepEqual(parseColor('#123456'), {
    r: 0x12 / 255,
    g: 0x34 / 255,
    b: 0x56 / 255,
    a: 1,
  });
  assert.throws(() => parseColor('#12345'));
  assert.throws(() => parseColor('#xyz'));
});

test('adoptSavedProgress clears active Fever, Streak, and recentIncome on a reset save', () => {
  const { world } = createBoostWorld({ streak: 10, fever: 5 });
  world.pops = 5000;
  world.totalPopped = 5000;
  world.feverLeft = 4;
  world.feverMeter = 120;
  world.streakHits = 30;
  world.streakIdle = 1.2;
  world.recentIncome = 900;

  adoptSavedProgress(
    world,
    {
      pops: 0,
      totalPopped: 0,
      upgrades: { flow: 0, value: 0, fresh: 0, power: 0, rarity: 0, pins: 0, spikeBonus: 0, streak: 0, bounty: 0, fever: 0 },
      modes: { tap: 0, rapid: 0, chain: 0 },
      equippedMode: 'tap',
    },
    0
  );

  assert.equal(world.feverLeft, 0);
  assert.equal(world.feverMeter, 0);
  assert.equal(world.streakHits, 0);
  assert.equal(world.streakIdle, 0);
  assert.equal(world.recentIncome, 0);
});

test('summarizeRun handles zero-duration sample windows without Infinity or NaN', () => {
  const line = summarizeRun({
    name: 'ZeroSpan',
    samples: [
      { at: 1000, waitMs: 1, simMs: 1, drawMs: 1, presentMs: 1, bubbles: 5, droplets: 2, screen: null },
      { at: 1000, waitMs: 1, simMs: 1, drawMs: 1, presentMs: 1, bubbles: 5, droplets: 2, screen: null },
    ],
  });
  assert.equal(line, 'ZeroSpan: too few frames');
});

test('everything counts as maxed only when every upgrade and style is at its top level', () => {
  const world = createInitialWorld(400, 800);
  for (const id of PASSIVE_UPGRADE_ORDER) world.upgrades[id] = getUpgradeConfig(id).maxLevel;
  for (const id of EQUIP_MODE_ORDER) world.modes[id] = getUpgradeConfig(id).maxLevel;
  assert.equal(isEverythingMaxed(world.upgrades, world.modes), true);

  for (const id of PASSIVE_UPGRADE_ORDER) {
    const upgrades = { ...world.upgrades, [id]: world.upgrades[id] - 1 };
    assert.equal(isEverythingMaxed(upgrades, world.modes), false, id);
  }
  for (const id of EQUIP_MODE_ORDER) {
    const modes = { ...world.modes, [id]: world.modes[id] - 1 };
    assert.equal(isEverythingMaxed(world.upgrades, modes), false, id);
  }
});

test('Every Rapid level lands more shots than the last, at 60 and 120 FPS', () => {
  for (const fps of [60, 120]) {
    let previous = 0;
    for (let level = 1; level <= 20; level++) {
      const { world, rng } = createTitanWorld(level);
      const titan = createTitanBubble(world, rng);
      titan.hp = titan.maxHp = 1e9;
      titan.x = titan.baseX = 200;
      titan.y = 700;
      titan.vy = 0;
      world.bubbles.push(titan);
      equipMode(world, 'rapid');
      setRapidPointer(world, true, 200, 700);
      let volleys = 0;
      for (let i = 0; i < fps * 20; i++) {
        volleys += stepWorld(world, 1 / fps, rng, true).soundEvents.filter(
          (e) => e.type === 'mode' && e.mode === 'rapid'
        ).length;
      }
      assert.ok(volleys > previous, `Lv ${level} at ${fps} FPS fired ${volleys}, before ${previous}`);
      assert.ok(Math.abs(volleys / 20 - getRapidFireRate(level)) < 0.2);
      previous = volleys;
    }
  }
});

test('A tap where a boss and a bubble overlap hits the boss, which is drawn on top', () => {
  const { world, rng } = createTitanWorld(1);
  const titan = createTitanBubble(world, rng);
  titan.x = 200;
  titan.y = 400;
  world.bubbles.push(titan, makeBubble(600, 205, 402));
  assert.equal(world.bubbles[findTopmostBubbleIndexAt(world, 204, 402)], titan);
  assert.equal(world.bubbles[findTopmostBubbleIndexAt(world, 249, 402)].id, 600);
});

function createShellWorld(mode: EquipModeId, bubbles: Bubble[]) {
  const world = createInitialWorld(390, 844, {
    pops: 0,
    totalPopped: 0,
    upgrades: { flow: 0, value: 0, fresh: 0, power: 0, rarity: 0, pins: 1, spikeBonus: 0, streak: 5, bounty: 0, fever: 0 },
    modes: { tap: 0, rapid: 5, chain: 5 },
    equippedMode: mode,
  });
  world.spawnTimer = 999;
  world.bubbles = bubbles;
  return world;
}

function makeShellBubble(id: number, x: number, y: number): Bubble {
  return { ...makeBubble(id, x, y, { baseValue: 10 }), shell: { openAt: 0.45, phase: 0, openFor: 0 } };
}

test('a closed shell shrugs off taps, Chain, Rapid and spikes', () => {
  for (const mode of ['tap', 'rapid', 'chain'] as const) {
    const shell = makeShellBubble(1, 200, 600);
    const world = createShellWorld(mode, [shell, makeBubble(2, 120, 600)]);
    world.streakHits = 10;
    if (mode !== 'rapid') {
      const blocked = popBubbleAt(world, 200, 600);
      assert.equal(blocked.valueEarned, 0);
      assert.equal(world.streakHits, 10, 'a bounced tap leaves the streak alone');
    }
    popBubbleAt(world, 120, 600);
    if (mode === 'rapid') setRapidPointer(world, true, 200, 600);
    for (let i = 0; i < 60; i++) stepWorld(world, 1 / 60);
    assert.deepEqual(world.bubbles.map((b) => b.id), [1], mode);
    assert.equal(shell.hp, 1);
  }

  const spiked = createShellWorld('tap', []);
  const pin = spiked.pins[0];
  spiked.bubbles = [{ ...makeShellBubble(1, pin.x, pin.y), shell: { openAt: 0, phase: 0, openFor: 0 } }];
  stepWorld(spiked, 1 / 60);
  assert.equal(spiked.bubbles.length, 1);
  assert.ok(pin.tips.every((tip) => tip === 1), 'a closed shell never uses up a spike tip');
});

test('a shell opens on its way up, and then the bubble pops for its full value', () => {
  const shell = makeShellBubble(1, 200, 844 * 0.45 + 20);
  const world = createShellWorld('tap', [shell]);
  let opened = 0;
  for (let i = 0; i < 60; i++) {
    opened += stepWorld(world, 1 / 60).soundEvents.filter((e) => e.type === 'shellOpen').length;
  }
  assert.equal(opened, 1);
  const res = popBubbleAt(world, shell.x, shell.y);
  assert.equal(res.popped, true);
  assert.ok(res.valueEarned >= 10);
});

test('a shell opening behind the title screen makes no sound', () => {
  const shell = makeShellBubble(1, 200, 844 * 0.45 + 20);
  const world = createShellWorld('tap', [shell]);
  for (let i = 0; i < 60; i++) {
    assert.equal(stepWorld(world, 1 / 60, Math.random, false).soundEvents.length, 0);
  }
  assert.ok(shell.shell && shell.shell.openFor > 0);
});

test('a tap goes through a closed shell to a bubble underneath', () => {
  const world = createShellWorld('tap', [makeBubble(1, 200, 600), makeShellBubble(2, 200, 600)]);
  assert.equal(popBubbleAt(world, 200, 600).popped, true);
  assert.deepEqual(world.bubbles.map((b) => b.id), [2]);
});

test('swift and shell bubbles wait for their upgrades, and swift ones outrun the crowd', () => {
  const rng = createSeededRng(7);
  const early = createInitialWorld(390, 844, undefined, rng);
  const late = createInitialWorld(390, 844, undefined, rng);
  late.upgrades = { ...late.upgrades, flow: 30, rarity: 25 };
  const spawn = (world: typeof late) => Array.from({ length: 1500 }, () => createBubble(world, rng));
  assert.ok(spawn(early).every((b) => !b.swift && !b.shell));
  const spawned = spawn(late);
  const swift = spawned.filter((b) => b.swift);
  const shells = spawned.filter((b) => b.shell);
  assert.ok(swift.length > 60 && swift.length < 220, `${swift.length} swift`);
  assert.ok(shells.length > 12 && shells.length < 60, `${shells.length} shells`);

  const racer = { ...makeBubble(1, 100, 800), swift: true };
  const plain = makeBubble(2, 300, 800);
  const world = createShellWorld('tap', [racer, plain]);
  for (let i = 0; i < 60; i++) stepWorld(world, 1 / 60);
  assert.ok(800 - racer.y > 3 * (800 - plain.y));
});

test('The popper switch goes round the poppers the player owns and skips the rest', () => {
  assert.equal(getNextMode({ tap: 0, rapid: 0, chain: 0 }, 'tap'), 'tap');
  assert.equal(getNextMode({ tap: 0, rapid: 0, chain: 2 }, 'tap'), 'chain');
  assert.equal(getNextMode({ tap: 0, rapid: 1, chain: 2 }, 'tap'), 'rapid');
  assert.equal(getNextMode({ tap: 0, rapid: 1, chain: 2 }, 'rapid'), 'chain');
  assert.equal(getNextMode({ tap: 0, rapid: 1, chain: 2 }, 'chain'), 'tap');
});

test('A save with Splash in use still loads, with Chain in hand if the player owns it', () => {
  const save = { pops: 10, totalPopped: 5000, upgrades: {}, equippedMode: 'splash' };
  const withChain = parseRawSave(JSON.stringify({ ...save, modes: { splash: 1, chain: 4 } }));
  assert.equal(withChain?.equippedMode, 'chain');
  assert.equal(withChain?.pops, 690);
  assert.equal(withChain?.totalPopped, 5000);
  const without = parseRawSave(JSON.stringify({ ...save, modes: { splash: 1 } }));
  assert.equal(without?.equippedMode, 'tap');
});

/** Lands taps on plain bubbles at a steady pace, returning what the last one paid */
function tapSteadily(world: ReturnType<typeof createInitialWorld>, rng: () => number, tapsPerSecond: number, seconds: number): number {
  let last = 0;
  for (let i = 0; i < tapsPerSecond * seconds; i++) {
    for (let k = 0; k < 10; k++) stepWorld(world, 1 / tapsPerSecond / 10, rng, true);
    world.spawnTimer = 99;
    world.bubbles = [makeBubble(5000 + i, 200, 400, { baseValue: 1000 })];
    last = popBubbleAt(world, 200, 400, rng).valueEarned;
  }
  return last;
}

test('Tap pays by effort: fast tapping earns the full multiplier, slow tapping little of it', () => {
  const play = (tap: number, pace: number) => {
    const rng = createSeededRng(70);
    const world = createInitialWorld(400, 800, { modes: { tap, rapid: 0, chain: 5 } }, rng);
    return { world, rng, paid: tapSteadily(world, rng, pace, 12) };
  };
  assert.equal(play(0, 8).paid, 1000, 'no multiplier before the first level');
  assert.equal(play(10, 8).paid, 1000 * getTapMaxMultiplier(10));
  assert.ok(play(10, 1).paid < 1000 * getTapMaxMultiplier(10) * 0.4);

  const { world, rng } = play(10, 8);
  equipMode(world, 'chain');
  world.bubbles = [makeBubble(9000, 200, 400, { baseValue: 1000 })];
  assert.equal(popBubbleAt(world, 200, 400, rng).valueEarned, 1000, 'only Tap gets the multiplier');
  for (let i = 0; i < 600; i++) stepWorld(world, 1 / 60, rng, true);
  assert.ok(world.tapPace < 0.2, 'the pace fades once the tapping stops');
});

test('Buying a Tap level keeps the popper in use', () => {
  const world = createInitialWorld(400, 800, {
    pops: 1e6,
    totalPopped: 1e6,
    modes: { tap: 0, rapid: 0, chain: 3 },
    equippedMode: 'chain',
  });
  assert.equal(buyOrUpgradeMode(world, 'tap').purchased, true);
  assert.equal(world.modes.tap, 1);
  assert.equal(world.equippedMode, 'chain');
});

test('Boss jackpots leave the Tap multiplier out', () => {
  const pay = (tap: number) => {
    const rng = createSeededRng(71);
    const world = createInitialWorld(400, 800, { modes: { tap, rapid: 0, chain: 0 } }, rng);
    world.tapPace = 10;
    world.bubbles = [makeBubble(1, 200, 400, { kind: 'boss', baseValue: 500 })];
    return popBubbleAt(world, 200, 400, rng).valueEarned;
  };
  assert.equal(pay(20), pay(0));
});

test('Later jumps in a chain pay more than earlier ones', () => {
  const { world, rng } = createTitanWorld(0);
  world.upgrades.rarity = 0;
  world.modes.chain = 5;
  world.titanTimer = 9999;
  world.bubbles = [0, 1, 2, 3].map((i) => makeBubble(700 + i, 60 + i * 80, 400, { baseValue: 1000, vy: 0 }));
  equipMode(world, 'chain');
  const paid = [popBubbleAt(world, 60, 400, rng).valueEarned];
  for (let i = 0; i < 120; i++) {
    const earned = stepWorld(world, 1 / 60, rng, true).valueEarned;
    if (earned > 0) paid.push(earned);
  }
  assert.equal(paid.length, 4);
  for (let i = 1; i < paid.length; i++) assert.ok(paid[i] > paid[i - 1], paid.join());
});

test('Pop numbers are ranked against recent pops, however large income gets', () => {
  const shares = [1, 1e6].map((scale) => {
    const rng = createSeededRng(81);
    const world = createInitialWorld(400, 800, {}, rng);
    const seen = [0, 0, 0];
    for (let i = 0; i < 2000; i++) {
      const cursor = world.cueCursor;
      world.cues.forEach((c) => (c.active = false));
      spawnPayoutCue(world, 200, 400, 30, Math.round((10 + rng() * 990) * scale), false);
      seen[world.cues[cursor].level] += 1;
    }
    return seen.map((n) => n / 2000);
  });
  for (const [small, big, biggest] of shares) {
    assert.ok(small > 0.74 && small < 0.86, `small ${small}`);
    assert.ok(big > biggest && biggest > 0.01, `big ${big}, biggest ${biggest}`);
  }
});

test('Equal payouts all stay ordinary, and big numbers are not cut short by small ones', () => {
  const rng = createSeededRng(82);
  const world = createInitialWorld(400, 800, {}, rng);
  for (let i = 0; i < 60; i++) spawnPayoutCue(world, 200, 400, 30, 5, false);
  assert.ok(world.cues.every((c) => c.level === 0));
  spawnPayoutCue(world, 200, 400, 30, 500, false);
  for (let i = 0; i < 100; i++) spawnPayoutCue(world, 200, 400, 30, 5, false);
  const big = world.cues.filter((c) => c.level === 2);
  assert.equal(big.length, 1);
  assert.equal(big[0].text, '+500');
});

test('Sky Spikes stay below the Upgrades button in the top right corner', () => {
  // Bottom edge of the button on each layout, plus the largest upward bob
  for (const [width, height, buttonBottom] of [[360, 640, 158], [390, 844, 158], [844, 390, 136]]) {
    const world = createInitialWorld(width, height, undefined, () => 0.5);
    world.upgrades.pins = 20;
    resizeWorld(world, width, height);
    for (const spike of world.pins) {
      assert.ok(spike.baseY - spike.reach >= buttonBottom - 5, `${width}x${height} spike at ${spike.baseY}`);
    }
  }
});

test('rotating the screen keeps a Titan on schedule', () => {
  const world = createInitialWorld(390, 844, undefined, () => 0.5);
  const titan = createTitanBubble(world, () => 0.5);
  world.bubbles = [titan];
  const secondsLeft = titan.y / titan.vy;
  resizeWorld(world, 844, 390);
  assert.ok(Math.abs(titan.y / titan.vy - secondsLeft) < 0.01);
});
