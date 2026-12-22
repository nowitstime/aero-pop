/**
 * Playtest simulator: scripted players play the real game engine at 60 steps per second.
 *
 *   npm run playtest                     full run-throughs for every player and screen
 *   npm run playtest -- marginal         what one more purchase is worth, per upgrade, by stage
 *   npm run playtest -- modes            income of each popper style, by stage
 *   npm run playtest -- titan            Titan kills and income for each way of handling them
 *
 * Unlike simulateBalance.ts, which estimates income from formulas, this measures what
 * stepWorld / popBubbleAt really pay out, so missed taps, escapes and supply limits count.
 */
import {
  getSplashRadius,
  getUpgradeConfig,
  getUpgradeCost,
  isUpgradeMaxed,
  PASSIVE_UPGRADE_ORDER,
} from '../src/game/balance';
import {
  buyOrUpgradeMode,
  buyPassiveUpgrade,
  createInitialWorld,
  equipMode,
  isShellClosed,
  popBubbleAt,
  setRapidPointer,
  stepWorld,
} from '../src/game/simulation';
import type {
  AnyUpgradeId,
  Bubble,
  BubbleWorld,
  EquipModeId,
  Rng,
  SavedGameData,
  UnlockableModeId,
} from '../src/game/types';

export const DT = 1 / 60;
export const MODE_IDS: UnlockableModeId[] = ['rapid', 'splash', 'chain'];
export const ALL_IDS: AnyUpgradeId[] = [...PASSIVE_UPGRADE_ORDER, ...MODE_IDS];
export const TOTAL_LEVELS = ALL_IDS.reduce((sum, id) => sum + getUpgradeConfig(id).maxLevel, 0);

export const SCREENS = {
  phone: { width: 390, height: 844 },
  desktop: { width: 1440, height: 900 },
};
export type ScreenId = keyof typeof SCREENS;

export interface Player {
  name: string;
  /** Most taps per second they can sustain */
  tapsPerSec: number;
  /** Standard deviation of aim error, px */
  aimError: number;
  /** Finger / cursor travel speed, px per second */
  moveSpeed: number;
  /** Goes for valuable, low and clustered bubbles; otherwise takes what is near, drawn to colour, crystals and bosses */
  picksTargets: boolean;
  /** Seconds between looks at the shop */
  shopEvery: number;
}

export const PLAYERS: Record<string, Player> = {
  relaxed: { name: 'relaxed', tapsPerSec: 0.6, aimError: 14, moveSpeed: 500, picksTargets: false, shopEvery: 20 },
  casual: { name: 'casual', tapsPerSec: 1.5, aimError: 14, moveSpeed: 900, picksTargets: false, shopEvery: 10 },
  active: { name: 'active', tapsPerSec: 3, aimError: 10, moveSpeed: 1500, picksTargets: true, shopEvery: 5 },
  expert: { name: 'expert', tapsPerSec: 5, aimError: 7, moveSpeed: 2400, picksTargets: true, shopEvery: 2 },
};

export function makeRng(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function gaussian(rng: Rng): number {
  return Math.sqrt(-2 * Math.log(1 - rng())) * Math.cos(2 * Math.PI * rng());
}

export function levelOf(world: BubbleWorld, id: AnyUpgradeId): number {
  return id in world.modes
    ? world.modes[id as UnlockableModeId]
    : world.upgrades[id as keyof typeof world.upgrades];
}

export function buy(world: BubbleWorld, id: AnyUpgradeId): boolean {
  return id in world.modes
    ? buyOrUpgradeMode(world, id as UnlockableModeId).purchased
    : buyPassiveUpgrade(world, id as keyof typeof world.upgrades).purchased;
}

/**
 * ignore: never aims at a Titan. fight: goes for it with the style in use.
 * swap: switches to Rapid for the fight, then back.
 */
export type TitanPlan = 'ignore' | 'fight' | 'swap';

export interface Tally {
  earned: number;
  popped: number;
  taps: number;
  misses: number;
  /** Seconds a tap was ready but nothing was on screen to tap */
  starvedSec: number;
  crystals: number;
  bossesSeen: number;
  bossesKilled: number;
  titansSeen: number;
  titansKilled: number;
}

/** One scripted pair of hands playing one world. */
export class Hands {
  private x: number;
  private y: number;
  private cooldown = 0;
  private targetId = -1;
  readonly tally: Tally = {
    earned: 0, popped: 0, taps: 0, misses: 0, starvedSec: 0, crystals: 0, bossesSeen: 0, bossesKilled: 0,
    titansSeen: 0, titansKilled: 0,
  };

  private titan: Bubble | undefined;
  private readonly usualMode: EquipModeId;

  constructor(
    readonly world: BubbleWorld,
    readonly player: Player,
    readonly rng: Rng,
    readonly titanPlan?: TitanPlan
  ) {
    this.usualMode = world.equippedMode;
    this.x = world.width / 2;
    this.y = world.height / 2;
  }

  private onScreen(b: Bubble): boolean {
    return b.y > 0 && b.y < this.world.height;
  }

  private score(b: Bubble): number {
    const { world, player } = this;
    const dist = Math.hypot(b.x - this.x, b.y - this.y);
    const seconds = Math.max(1 / player.tapsPerSec, dist / player.moveSpeed);
    if (!player.picksTargets) {
      const special = b.kind === 'normal' ? 1 + b.rarity : 3;
      return (special * (0.6 + this.rng() * 0.8)) / (0.4 + seconds);
    }

    let value = b.baseValue;
    if (world.upgrades.fresh > 0) value *= 0.5 + b.y / world.height;
    if (world.equippedMode === 'splash') {
      const reach = getSplashRadius(world.modes.splash);
      for (const other of world.bubbles) {
        if (other !== b && Math.hypot(other.x - b.x, other.y - b.y) < reach) value += other.baseValue;
      }
    }
    return value / seconds;
  }

  private chooseTarget(): Bubble | undefined {
    // Without a set plan, players take on Titans only while Rapid is in hand
    const fights = this.titanPlan ? this.titanPlan !== 'ignore' : this.world.equippedMode === 'rapid';
    if (fights && this.titan && this.onScreen(this.titan)) return this.titan;
    const current = this.world.bubbles.find((b) => b.id === this.targetId);
    if (current && current.maxHp > 1 && this.onScreen(current)) return current;
    let best: Bubble | undefined;
    let bestScore = -1;
    for (const b of this.world.bubbles) {
      if (!this.onScreen(b) || b.titan || isShellClosed(b)) continue;
      const s = this.score(b);
      if (s > bestScore) {
        bestScore = s;
        best = b;
      }
    }
    this.targetId = best ? best.id : -1;
    return best;
  }

  step(): void {
    const { world, player, rng, tally } = this;
    this.cooldown -= DT;

    const titan = world.bubbles.find((b) => b.titan);
    if (titan && titan !== this.titan) tally.titansSeen += 1;
    if (this.titan && !titan && this.titan.hp <= 0) tally.titansKilled += 1;
    this.titan = titan;
    if (this.titanPlan === 'swap') {
      equipMode(world, titan && this.onScreen(titan) ? 'rapid' : this.usualMode);
    }

    if (this.cooldown <= 0) this.tap();
    // With Rapid the finger stays down where it last tapped, so it auto-fires between taps.
    setRapidPointer(world, world.equippedMode === 'rapid', this.x, this.y);

    const before = world.totalPopped;
    const res = stepWorld(world, DT, rng, true);
    tally.earned += world.totalPopped - before;
    tally.popped += res.poppedCount;
    if (res.bossSpawned) tally.bossesSeen += 1;
    if (res.bossShattered) tally.bossesKilled += 1;
    if (res.crystalShattered) tally.crystals += 1;
  }

  private tap(): void {
    const { world, player, rng, tally } = this;
    const target = this.chooseTarget();
    if (!target) {
      tally.starvedSec += DT;
      return;
    }
    const dist = Math.hypot(target.x - this.x, target.y - this.y);
    this.x = target.x + gaussian(rng) * player.aimError;
    this.y = target.y + gaussian(rng) * player.aimError;
    this.cooldown = Math.max((0.8 + rng() * 0.4) / player.tapsPerSec, dist / player.moveSpeed);

    const res = popBubbleAt(world, this.x, this.y, rng);
    tally.taps += 1;
    if (!res.hit) tally.misses += 1;
    tally.earned += res.valueEarned;
    if (res.popped) {
      tally.popped += 1;
      if (res.wasBoss) tally.bossesKilled += 1;
      else if (res.wasCrystal) tally.crystals += 1;
    }
  }
}

export type ShopStyle = 'cheapest' | 'focused';

/**
 * cheapest: buys the lowest price it can afford, upgrading only the style in use.
 * focused: puts everything into Value and Flow plus the style in use, others at a tenth of the price.
 */
function shop(world: BubbleWorld, style: ShopStyle): AnyUpgradeId | undefined {
  const open = ALL_IDS.filter((id) => !isUpgradeMaxed(id, levelOf(world, id)));
  const inUse = open.filter(
    (id) => !(id in world.modes) || levelOf(world, id) === 0 || id === world.equippedMode
  );
  const pool = inUse.length > 0 ? inUse : open;
  const weight = (id: AnyUpgradeId) =>
    style === 'focused' && !['value', 'flow', 'rarity', world.equippedMode].includes(id) ? 10 : 1;
  const wanted = pool
    .map((id) => ({ id, cost: getUpgradeCost(id, levelOf(world, id)) }))
    .sort((a, b) => a.cost * weight(a.id) - b.cost * weight(b.id));
  const pick = style === 'cheapest' ? wanted[0] : wanted.find((w) => w.cost <= world.pops);
  return pick && pick.cost <= world.pops && buy(world, pick.id) ? pick.id : undefined;
}

export interface RunResult {
  player: string;
  screen: ScreenId;
  /** Minutes at which each milestone was first reached */
  at: Record<string, number>;
  /** Longest wait between purchases, minutes, split by first 10 min / rest */
  longestWaitEarly: number;
  longestWaitLate: number;
  finishedMin: number | null;
  windows: Array<Tally & { fromMin: number; toMin: number; levels: number; bought: number }>;
}

const emptyTally = (): Tally => ({
  earned: 0, popped: 0, taps: 0, misses: 0, starvedSec: 0, crystals: 0, bossesSeen: 0, bossesKilled: 0,
  titansSeen: 0, titansKilled: 0,
});

export function playThrough(
  player: Player,
  screen: ScreenId,
  seed: number,
  style: ShopStyle = 'cheapest',
  maxMin = 240
): RunResult {
  const rng = makeRng(seed);
  const world = createInitialWorld(SCREENS[screen].width, SCREENS[screen].height, undefined, rng);
  const hands = new Hands(world, player, rng);
  const edges = [0, 1, 3, 5, 10, 15, 20, 30, 45, 60, 90, 120, 180, 240];
  const result: RunResult = {
    player: player.name, screen, at: {}, longestWaitEarly: 0, longestWaitLate: 0, finishedMin: null, windows: [],
  };
  let nextShop = player.shopEvery;
  let lastBuy = 0;
  let levels = 0;
  let windowBought = 0;
  let mark = { ...hands.tally };
  const reach = (tag: string, min: number) => {
    if (!(tag in result.at)) result.at[tag] = min;
  };

  for (let i = 1, w = 1; i <= maxMin * 3600; i++) {
    hands.step();
    const sec = i * DT;
    const min = sec / 60;

    if (sec >= nextShop) {
      nextShop = sec + player.shopEvery;
      for (let id = shop(world, style); id; id = shop(world, style)) {
        const wait = min - lastBuy;
        if (min <= 10) result.longestWaitEarly = Math.max(result.longestWaitEarly, wait);
        else result.longestWaitLate = Math.max(result.longestWaitLate, wait);
        lastBuy = min;
        levels += 1;
        windowBought += 1;
        reach('first buy', min);
        const lv = levelOf(world, id);
        if (lv === 1) reach(id, min);
        if (id === 'rarity' && lv === 3) reach('crystals', min);
        if (id === 'rarity' && lv === 5) reach('bosses', min);
        for (const pct of [25, 50, 75, 90]) {
          if (levels >= (TOTAL_LEVELS * pct) / 100) reach(`${pct}%`, min);
        }
      }
    }

    const done = levels >= TOTAL_LEVELS;
    if (min >= edges[w] - 1e-9 || done) {
      const win = emptyTally();
      for (const k of Object.keys(win) as Array<keyof Tally>) win[k] = hands.tally[k] - mark[k];
      result.windows.push({ ...win, fromMin: edges[w - 1], toMin: min, levels, bought: windowBought });
      mark = { ...hands.tally };
      windowBought = 0;
      w += 1;
    }
    if (done) {
      result.finishedMin = min;
      break;
    }
  }
  return result;
}

/** A save at a given stage: what a cheapest-first player owns once they have spent `budget`. */
export function saveAtBudget(budget: number, mode: EquipModeId): SavedGameData {
  const upgrades = { flow: 0, value: 0, fresh: 0, power: 0, rarity: 0, pins: 0, streak: 0, bounty: 0, fever: 0 };
  const modes = { rapid: 0, splash: 0, chain: 0 };
  const save: SavedGameData = { pops: 0, totalPopped: budget, upgrades, modes, equippedMode: mode };
  let left = budget;
  for (;;) {
    let best: { cost: number; id: AnyUpgradeId } | undefined;
    // Style upgrades are priced once here and shared, so styles are compared at equal levels.
    for (const id of [...PASSIVE_UPGRADE_ORDER, 'splash' as const]) {
      const lv = id === 'splash' ? modes.splash : upgrades[id];
      if (isUpgradeMaxed(id, lv)) continue;
      const cost = getUpgradeCost(id, lv);
      if (!best || cost < best.cost) best = { cost, id };
    }
    if (!best || best.cost > left) break;
    left -= best.cost;
    if (best.id === 'splash') {
      modes.rapid += 1;
      modes.splash += 1;
      modes.chain += 1;
    } else {
      upgrades[best.id as keyof typeof upgrades] += 1;
    }
  }
  if (mode !== 'tap' && modes[mode] === 0) save.equippedMode = 'tap';
  return save;
}

/** Average income and activity from a frozen set of upgrades. */
export function measure(
  save: SavedGameData,
  player: Player,
  screen: ScreenId,
  seconds: number,
  seed: number,
  titanPlan?: TitanPlan
): Tally {
  const rng = makeRng(seed);
  const world = createInitialWorld(SCREENS[screen].width, SCREENS[screen].height, save, rng);
  equipMode(world, save.equippedMode);
  const hands = new Hands(world, player, rng, titanPlan);
  for (let i = 0; i < 20 / DT; i++) hands.step();
  const start = { ...hands.tally };
  for (let i = 0; i < seconds / DT; i++) hands.step();
  const out = emptyTally();
  for (const k of Object.keys(out) as Array<keyof Tally>) out[k] = (hands.tally[k] - start[k]) / seconds;
  return out;
}

export const median = (xs: number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const STAGE_BUDGETS = [500, 5_000, 50_000, 1_000_000, 20_000_000, 500_000_000];

function reportRuns(style: ShopStyle, seeds: number): void {
  const tags = [
    'first buy', 'fresh', 'pins', 'crystals', 'rapid', 'bosses', 'splash', 'chain', '25%', '50%', '75%', '90%',
  ];
  for (const screen of Object.keys(SCREENS) as ScreenId[]) {
    for (const player of Object.values(PLAYERS)) {
      const runs = Array.from({ length: seeds }, (_, i) => playThrough(player, screen, i + 1, style));
      const done = runs.map((r) => r.finishedMin ?? Infinity);
      console.log(`\n=== ${player.name} on ${screen}, ${style} shopping, ${seeds} runs ===`);
      console.log(
        '  minutes: ' +
          tags.map((t) => `${t} ${median(runs.map((r) => r.at[t] ?? Infinity)).toFixed(1)}`).join(' | ')
      );
      console.log(
        `  everything bought: ${median(done).toFixed(1)} min (${Math.min(...done).toFixed(1)}-${Math.max(...done).toFixed(1)})` +
          `, longest wait for a purchase: ${median(runs.map((r) => r.longestWaitEarly)).toFixed(1)} min in first 10, ` +
          `${median(runs.map((r) => r.longestWaitLate)).toFixed(1)} after`
      );
      for (const w of runs[0].windows) {
        const s = (w.toMin - w.fromMin) * 60;
        console.log(
          `  ${w.fromMin}-${w.toMin.toFixed(1)} min`.padEnd(16) +
            `income ${(w.earned / s).toFixed(1).padStart(10)}/s  pops ${(w.popped / s).toFixed(1).padStart(5)}/s` +
            `  buys ${((w.bought / s) * 60).toFixed(1).padStart(5)}/min  nothing to tap ${((100 * w.starvedSec) / s).toFixed(0).padStart(3)}%` +
            `  bosses ${w.bossesKilled}/${w.bossesSeen}`
        );
      }
    }
  }
}

function reportModes(): void {
  for (const screen of Object.keys(SCREENS) as ScreenId[]) {
    for (const player of [PLAYERS.casual, PLAYERS.active]) {
      console.log(`\n=== income per second by style: ${player.name} on ${screen} ===`);
      for (const budget of STAGE_BUDGETS) {
        const cells = (['tap', ...MODE_IDS] as EquipModeId[]).map((mode) => {
          const t = [1, 2, 3, 4].map((s) => measure(saveAtBudget(budget, mode), player, screen, 600, s));
          return `${mode} ${mean(t.map((x) => x.earned)).toFixed(1)} (${mean(t.map((x) => x.popped)).toFixed(1)} pops)`;
        });
        const lv = saveAtBudget(budget, 'chain').modes.chain;
        console.log(`  spent ${budget.toLocaleString()} (styles Lv ${lv}): ${cells.join(' | ')}`);
      }
    }
  }
}

function reportTitan(): void {
  const plans: Array<[string, EquipModeId, TitanPlan]> = [
    ['chain, ignoring it', 'chain', 'ignore'],
    ['chain, tapping it', 'chain', 'fight'],
    ['splash, tapping it', 'splash', 'fight'],
    ['chain, Rapid for it', 'chain', 'swap'],
    ['Rapid throughout', 'rapid', 'fight'],
  ];
  for (const screen of Object.keys(SCREENS) as ScreenId[]) {
    for (const player of [PLAYERS.relaxed, PLAYERS.casual, PLAYERS.active]) {
      console.log(`\n=== Titans: ${player.name} on ${screen}, income/s and Titans shattered ===`);
      for (const budget of STAGE_BUDGETS.filter((b) => b >= 50_000)) {
        const cells = plans.map(([label, mode, plan]) => {
          const t = [1, 2, 3].map((s) => measure(saveAtBudget(budget, mode), player, screen, 900, s, plan));
          const seen = mean(t.map((x) => x.titansSeen)) * 900;
          const killed = mean(t.map((x) => x.titansKilled)) * 900;
          return `${label} ${mean(t.map((x) => x.earned)).toFixed(0)} (${killed.toFixed(1)}/${seen.toFixed(1)})`;
        });
        console.log(`  spent ${budget.toLocaleString()}: ${cells.join(' | ')}`);
      }
    }
  }
}

function reportMarginal(): void {
  const screen: ScreenId = 'phone';
  const player = PLAYERS.active;
  const run = (save: SavedGameData) =>
    mean([1, 2, 3, 4, 5, 6].map((s) => measure(save, player, screen, 600, s).earned));
  console.log(`\n=== seconds until +2 levels pay for themselves: ${player.name} on ${screen}, chain equipped ===`);
  for (const budget of STAGE_BUDGETS) {
    const save = saveAtBudget(budget, 'chain');
    const base = run(save);
    const cells: string[] = [];
    for (const id of [...PASSIVE_UPGRADE_ORDER, 'chain' as const]) {
      const lv = id === 'chain' ? save.modes.chain : save.upgrades[id];
      if (lv + 2 > getUpgradeConfig(id).maxLevel || (id === 'chain' && lv === 0)) {
        cells.push(`${id} -`);
        continue;
      }
      const cost = getUpgradeCost(id, lv) + getUpgradeCost(id, lv + 1);
      const next = structuredClone(save);
      if (id === 'chain') next.modes.chain += 2;
      else next.upgrades[id] += 2;
      const gain = run(next) / base - 1;
      cells.push(
        `${id} Lv${lv} ${gain >= 0 ? '+' : ''}${(gain * 100).toFixed(0)}% ` +
          (gain > 0.01 ? `${(cost / (gain * base)).toFixed(0)}s` : 'never')
      );
    }
    console.log(`  spent ${budget.toLocaleString()}, ${base.toFixed(1)}/s: ${cells.join(' | ')}`);
  }
}

if (process.argv[1]?.endsWith('playtest.ts')) {
  const what = process.argv[2] ?? 'runs';
  if (what === 'modes') reportModes();
  else if (what === 'marginal') reportMarginal();
  else if (what === 'titan') reportTitan();
  else reportRuns(process.argv[3] === 'focused' ? 'focused' : 'cheapest', 5);
}
