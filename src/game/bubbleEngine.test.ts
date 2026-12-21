import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buyOrUpgradeMode,
  buyPassiveUpgrade,
  computeProgressState,
  createBubble,
  createInitialWorld,
  equipMode,
  formatCompactNumber,
  getChainBranches,
  getCrystalHpRange,
  getPopDamage,
  getRapidBeams,
  getRapidFireRate,
  getRapidReach,
  getTargetBubbleCount,
  getUpgradeConfig,
  getUpgradeCost,
  getValueMultiplier,
  hasSplashEcho,
  LEGACY_STORAGE_V1,
  LEGACY_STORAGE_V4,
  loadSavedGame,
  popBubbleAt,
  resetWorldProgress,
  resizeWorld,
  setRapidPointer,
  stepWorld,
  STORAGE_KEY,
  type Bubble,
} from './bubbleEngine';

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
  opts?: { baseValue?: number; hp?: number; radius?: number; vy?: number }
): Bubble {
  const hp = opts?.hp ?? 1;
  return {
    id,
    x,
    y,
    baseX: x,
    radius: opts?.radius ?? 36,
    vx: 0,
    vy: opts?.vy ?? 45,
    pinGlances: 0,
    pinImmuneTimer: 0,
    swayAmp: 0,
    swaySpeed: 0,
    swayPhase: 0,
    wobbleSpeed: 1,
    wobblePhase: 0,
    rarity: (opts?.baseValue ?? 1) > 1 ? 0.5 : 0,
    baseValue: opts?.baseValue ?? 1,
    hp,
    maxHp: hp,
    hitFlash: 0,
    hitSquash: 0,
    crackSeed: 0.5,
    hueStart: 196,
    hueSpan: 50,
    colorSpeed: 1,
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

test('slower calm start scales to high level caps and huge endgame power', () => {
  const startCount = getTargetBubbleCount(1440, 900, 0);
  const endCount = getTargetBubbleCount(1440, 900, 30);
  assert.ok(startCount <= 8, 'game should start calm and unhurried');
  assert.ok(endCount >= 75, 'endgame Flow Lv 30 should flood the sky with bubbles');

  assert.equal(getUpgradeConfig('flow').maxLevel, 30);
  assert.equal(getUpgradeConfig('value').maxLevel, 30);
  assert.equal(getUpgradeConfig('power').maxLevel, 25);
  assert.equal(getUpgradeConfig('pins').maxLevel, 20);
  assert.equal(getUpgradeConfig('chain').maxLevel, 20);

  assert.equal(getValueMultiplier(0), 1);
  assert.ok(getValueMultiplier(30) > 300, 'Lv 30 Value multiplier should be huge');
  assert.ok(getPopDamage(25) >= 60, 'Lv 25 Pop Power should crush endgame crystals');

  assert.equal(formatCompactNumber(950), '950');
  assert.equal(formatCompactNumber(12400), '12.4K');
  assert.equal(formatCompactNumber(2450000), '2.45M');
  assert.equal(formatCompactNumber(Infinity), '0');
  assert.equal(formatCompactNumber(Number.NaN), '0');
});

test('Crystal-Core HP scales above Pop Power at all levels including Lv 12 and Lv 25', () => {
  for (const powerLv of [0, 6, 12, 18, 25]) {
    const dmg = getPopDamage(powerLv);
    const { minHp, maxHp } = getCrystalHpRange(powerLv, powerLv + 1);
    assert.ok(minHp > dmg, `Power Lv ${powerLv}: minHp (${minHp}) must exceed dmg (${dmg})`);
    assert.ok(maxHp > minHp, `Power Lv ${powerLv}: maxHp (${maxHp}) must exceed minHp (${minHp})`);
  }

  // Verify multi-hit cracking emits glassClink with increasing damageRatio then crystalShatter
  const rng = createSeededRng(7);
  const world = createInitialWorld(1440, 900, { upgrades: { flow: 0, value: 0, power: 0, rarity: 0, pins: 0 } }, rng);
  world.bubbles = [makeBubble(1, 500, 400, { hp: 3, baseValue: 10 })];

  const hit1 = popBubbleAt(world, 500, 400, rng);
  assert.equal(hit1.crackedOnly, true);
  const clink1 = hit1.soundEvents.find((e) => e.type === 'glassClink');
  assert.ok(clink1 && clink1.type === 'glassClink');
  assert.ok(Math.abs(clink1.damageRatio - 1 / 3) < 0.01);

  const hit2 = popBubbleAt(world, 500, 400, rng);
  assert.equal(hit2.crackedOnly, true);
  const clink2 = hit2.soundEvents.find((e) => e.type === 'glassClink');
  assert.ok(clink2 && clink2.type === 'glassClink');
  assert.ok(clink2.damageRatio > clink1.damageRatio);

  const hit3 = popBubbleAt(world, 500, 400, rng);
  assert.equal(hit3.popped, true);
  assert.equal(hit3.wasCrystal, true);
  assert.ok(hit3.soundEvents.some((e) => e.type === 'crystalShatter'));
});

test('reworked Rapid sweeps bubbles inside its aura, enforces click cooldown, and fires multi-beams', () => {
  const rng = createSeededRng(88);
  const world = createInitialWorld(
    1440,
    900,
    { pops: 10000, totalPopped: 10000, modes: { rapid: 1, splash: 0, chain: 0 }, equippedMode: 'rapid' },
    rng
  );
  world.spawnTimer = 99;

  const lv1Reach = getRapidReach(1);
  assert.ok(getRapidFireRate(1) <= 2.2, 'Rapid Lv 1 should start calm');
  assert.ok(getRapidFireRate(20) >= 24, 'Rapid Lv 20 should be a blistering fire storm');
  assert.equal(getRapidBeams(1), 1);
  assert.equal(getRapidBeams(14), 3);
  assert.ok(lv1Reach >= 44);

  // Aura auto-lock on hold
  world.bubbles = [
    makeBubble(1, 500 + 35, 450, { radius: 24, baseValue: 2 }),
    makeBubble(2, 500 - 30, 450, { radius: 24, baseValue: 2 }),
  ];
  setRapidPointer(world, true, 500, 450);

  const step = stepWorld(world, 0.04, rng, true);
  assert.equal(step.rapidFired, true);
  assert.equal(step.poppedCount, 1);
  assert.equal(world.bubbles.length, 1);

  // Spam-clicking while cooldown is active must be blocked
  const spamClick = popBubbleAt(world, 500 - 30, 450, rng);
  assert.equal(spamClick.hit, false, 'Rapid click must respect fire cooldown');

  // At Lv 14, a single click fires up to 3 distinct beams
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
    { pops: 500, totalPopped: 500, modes: { rapid: 0, splash: 0, chain: 8 }, equippedMode: 'chain' },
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

test('Splash wave damages nearby bubbles, stays visible after exhausting hits, and spawns echo at Lv 8+', () => {
  assert.equal(hasSplashEcho(7), false);
  assert.equal(hasSplashEcho(8), true);

  const rng = createSeededRng(12);
  const world = createInitialWorld(
    1440,
    900,
    { modes: { rapid: 0, splash: 8, chain: 0 }, equippedMode: 'splash' },
    rng
  );
  world.spawnTimer = 99;
  world.bubbles = [
    makeBubble(1, 500, 450),
    makeBubble(2, 540, 450),
    makeBubble(3, 460, 450),
  ];

  const pop = popBubbleAt(world, 500, 450, rng);
  assert.equal(pop.popped, true);
  assert.ok(pop.soundEvents.some((e) => e.type === 'mode' && e.mode === 'splash'));

  const activeWaves = world.waves.filter((w) => w.active);
  assert.equal(activeWaves.length, 2, 'Splash Lv 8+ should spawn primary wave and echo wave');

  // Exhaust hits on primary wave manually and verify it stays active visually until maxRadius
  activeWaves[0].hitsRemaining = 0;
  stepWorld(world, 0.02, rng, true);
  assert.equal(activeWaves[0].active, true, 'wave must finish expanding visually after hits exhausted');

  for (let i = 0; i < 25; i++) {
    stepWorld(world, 0.04, rng, true);
  }
  assert.equal(world.bubbles.length, 0);
});

test('enableActivePlay=false prevents Splash, Chain, Rapid, and Pins from popping on title screen', () => {
  const rng = createSeededRng(31);
  const world = createInitialWorld(
    1440,
    900,
    {
      upgrades: { flow: 0, value: 0, power: 0, rarity: 0, pins: 10 },
      modes: { rapid: 1, splash: 1, chain: 8 },
      equippedMode: 'chain',
    },
    rng
  );
  world.spawnTimer = 99;
  const pin = world.pins[3];
  pin.swayAmp = 0;
  world.bubbles = [
    makeBubble(1, 500, 450),
    makeBubble(2, 560, 450),
    makeBubble(3, pin.x, 60, { vy: 80 }),
  ];

  popBubbleAt(world, 500, 450, rng); // queues chain hop
  world.waves[0].active = true;
  world.waves[0].delay = 0;
  world.waves[0].x = 560;
  world.waves[0].y = 450;
  world.waves[0].radius = 10;
  world.waves[0].maxRadius = 150;
  world.waves[0].speed = 300;
  world.waves[0].damage = 1;
  world.waves[0].hitsRemaining = 3;
  world.waves[0].hitIds = [];

  const beforePops = world.pops;
  for (let i = 0; i < 12; i++) {
    const step = stepWorld(world, 0.03, rng, false);
    assert.equal(step.poppedCount, 0);
    assert.equal(step.soundEvents.length, 0);
  }
  assert.equal(world.pops, beforePops);
});

test('reducedMotion preserves full spawnTimer and Rapid cooldown speed', () => {
  const rng = createSeededRng(50);
  const a = createInitialWorld(1440, 900, { modes: { rapid: 5, splash: 0, chain: 0 }, equippedMode: 'rapid' }, rng);
  const b = createInitialWorld(1440, 900, { modes: { rapid: 5, splash: 0, chain: 0 }, equippedMode: 'rapid' }, createSeededRng(50));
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
  const world = createInitialWorld(1440, 900, { pops: flowCost + rapidCost + 50, totalPopped: 500 }, rng);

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

  // Add active visual effects & huge crystal, then reset
  world.bubbles.push(makeBubble(999, 500, 400, { hp: 50, baseValue: 500 }));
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

test('Ceiling Spikes pop direct tip hits and NEVER trap bubbles even with dense spikes', () => {
  const rng = createSeededRng(55);
  const world = createInitialWorld(
    1440,
    900,
    { pops: 0, totalPopped: 0, upgrades: { flow: 0, value: 0, power: 0, rarity: 0, pins: 16 } },
    rng
  );
  world.spawnTimer = 99;

  const pin = world.pins[4];
  pin.swayAmp = 0;
  world.bubbles = [makeBubble(1, pin.x, 68, { radius: 34, vy: 80 })];
  let popped = 0;
  for (let i = 0; i < 10; i++) {
    popped += stepWorld(world, 0.03, rng, true).poppedCount;
  }
  assert.equal(popped, 1, 'direct tip alignment should pop cleanly');

  world.bubbles = [];
  for (let i = 0; i < 20; i++) {
    world.bubbles.push(
      makeBubble(100 + i, 120 + i * 62, 75, { radius: 18 + (i % 3) * 6, vy: 55 })
    );
  }
  for (let frame = 0; frame < 90; frame++) {
    stepWorld(world, 0.03, rng, true);
  }
  assert.equal(world.bubbles.length, 0, 'zero bubbles may ever get stuck under dense Ceiling Spikes');
});

test('higher-value spectrum bubbles remain smaller', () => {
  const rng = createSeededRng(101);
  const world = createInitialWorld(
    1440,
    900,
    { upgrades: { flow: 0, value: 0, power: 0, rarity: 10, pins: 0 } },
    rng
  );
  let commonSum = 0;
  let commonCount = 0;
  let rareSum = 0;
  let rareCount = 0;
  for (let i = 0; i < 160; i++) {
    const b = createBubble(world, rng);
    if (b.maxHp > 1) continue;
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
    { flow: 0, value: 0, power: 0, rarity: 0, pins: 0 },
    { rapid: 0, splash: 0, chain: 0 },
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
        modes: { rapid: 2, splash: 0, chain: 0 },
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
        upgrades: { pins: 4 },
        modes: { splash: 3 },
        equippedMode: 'ricochet',
      }),
    },
    () => {
      const loaded = loadSavedGame();
      assert.equal(loaded.pops, 120);
      assert.equal(loaded.totalPopped, 120);
      assert.equal(loaded.upgrades.pins, 4);
      assert.equal(loaded.modes.splash, 3);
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

test('resizeWorld clamps bubble positions and re-syncs ceiling pins', () => {
  const rng = createSeededRng(23);
  const world = createInitialWorld(
    1440,
    900,
    { upgrades: { flow: 0, value: 0, power: 0, rarity: 0, pins: 6 } },
    rng
  );
  world.bubbles = [makeBubble(1, 1400, 400, { radius: 30 })];

  resizeWorld(world, 400, 700);
  assert.equal(world.width, 400);
  assert.equal(world.height, 700);
  assert.ok(world.bubbles[0].x <= 400 - 25.5 && world.bubbles[0].x >= 25.5);
  assert.equal(world.pins.length, 6);
  assert.ok(world.pins.every((p) => p.baseX > 0 && p.baseX < 400));
});
