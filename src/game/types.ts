export type PassiveUpgradeId =
  | 'flow'
  | 'value'
  | 'fresh'
  | 'power'
  | 'rarity'
  | 'pins'
  | 'spikeBonus'
  | 'streak'
  | 'bounty'
  | 'fever';
export type EquipModeId = 'tap' | 'rapid' | 'chain';
export type AnyUpgradeId = PassiveUpgradeId | EquipModeId;
export type BubbleKind = 'normal' | 'crystal' | 'boss';

export interface UpgradeLevels {
  flow: number;
  value: number;
  fresh: number;
  power: number;
  rarity: number;
  pins: number;
  spikeBonus: number;
  streak: number;
  bounty: number;
  fever: number;
}

export interface ModeLevels {
  /** Tap needs no unlocking: at 0 it works, without its multiplier */
  tap: number;
  rapid: number;
  chain: number;
}

export interface UpgradeConfig {
  id: AnyUpgradeId;
  name: string;
  baseCost: number;
  growth: number;
  maxLevel: number;
}

export interface Bubble {
  id: number;
  kind: BubbleKind;
  x: number;
  y: number;
  baseX: number;
  radius: number;
  vx: number;
  vy: number;
  /** Brief grace timer preventing repeated hits or stalling near spikes */
  pinImmuneTimer: number;
  swayAmp: number;
  swaySpeed: number;
  swayPhase: number;
  wobbleSpeed: number;
  wobblePhase: number;
  /** 0 = classic clear aqua glass; > 0..1 = continuous spectrum rarity */
  rarity: number;
  /** Base pop payout before global Value multiplier */
  baseValue: number;
  /** Multi-health Crystal-Core / Boss bubble stats (normal bubbles have hp = maxHp = 1) */
  hp: number;
  maxHp: number;
  hitFlash: number;
  hitSquash: number;
  crackSeed: number;
  hueStart: number;
  hueSpan: number;
  colorSpeed: number;
  colorPhase: number;
  age: number;
  scaleIn: number;
  /** Set on Titans: much slower, much tougher bosses meant for Rapid fire */
  titan?: {
    /** Player's recent income when it appeared, so a long fight never shrinks its payout */
    arrivalIncome: number;
  };
  /** Rises much faster than the crowd */
  swift?: boolean;
  /** Shell bubble: worth extra, but nothing can hurt it until the shell opens */
  shell?: BubbleShell;
}

export interface BubbleShell {
  /** Share of the screen height, from the top, where the shell opens */
  openAt: number;
  /** Position in the current pulse, in radians; pulses speed up as opening gets close */
  phase: number;
  /** Seconds since the shell opened, 0 while it is still closed */
  openFor: number;
}

export interface SkySpike {
  id: number;
  /** Center of the lane this spike patrols */
  baseX: number;
  baseY: number;
  laneHalf: number;
  x: number;
  y: number;
  /** Current sideways glide speed */
  vx: number;
  reach: number;
  angle: number;
  spinSpeed: number;
  spinBoost: number;
  bobAmp: number;
  bobSpeed: number;
  bobPhase: number;
  /** Springy vertical recoil offset and its speed */
  recoil: number;
  recoilV: number;
  /** Growth of each tip: 1 = sharp and ready to pierce, below 1 = still regrowing */
  tips: number[];
  /** Seconds each tip stays gold after the player's own pops; gold tips pay the Spike Bonus */
  goldTips: number[];
  flash: number;
}

export interface PendingChainHop {
  active: boolean;
  delay: number;
  hopInterval: number;
  fromX: number;
  fromY: number;
  hopsLeft: number;
  maxJump: number;
  damage: number;
  visitedIds: number[];
  hue: number;
}

export interface ChainArc {
  active: boolean;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  life: number;
  maxLife: number;
  hue: number;
}

export interface RapidBeam {
  active: boolean;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  life: number;
  maxLife: number;
  hue: number;
}

export interface DropletParticle {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  life: number;
  maxLife: number;
  hue: number;
  /** Curved sliver of bubble film instead of a round droplet */
  shard: boolean;
}

export interface PopRing {
  active: boolean;
  x: number;
  y: number;
  startRadius: number;
  maxRadius: number;
  life: number;
  maxLife: number;
  hue: number;
  isShockwave: boolean;
  /** Radius of the bubble that burst here (0 = plain ripple with no swell or flash) */
  burstRadius: number;
  /** True when the burst bubble was clear glass, so its swell uses the clear sprite */
  burstClear: boolean;
}

export interface FloatingCue {
  active: boolean;
  x: number;
  y: number;
  vy: number;
  life: number;
  maxLife: number;
  text: string;
  /** How the payout ranks against recent pops: 0 ordinary, 1 big, 2 among the very biggest */
  level: number;
  isBoss: boolean;
}

export interface RapidPointerState {
  held: boolean;
  x: number;
  y: number;
  cooldown: number;
  fireFlash: number;
}

export interface ProgressState {
  pops: number;
  totalPopped: number;
  level: number;
  popsInLevel: number;
  levelTarget: number;
  ratio: number;
  upgrades: UpgradeLevels;
  modes: ModeLevels;
  equippedMode: EquipModeId;
}

export type SoundEvent =
  | { type: 'pop'; radius: number; rarity: number; passive: boolean }
  | { type: 'crystalShatter' }
  | { type: 'bossArrival' }
  | { type: 'bossShatter' }
  | { type: 'glassClink'; damageRatio: number }
  | { type: 'pinDeflect' }
  | { type: 'shellBlock' }
  | { type: 'shellOpen' }
  | { type: 'mode'; mode: 'rapid' | 'chain' }
  | { type: 'tierComplete' }
  | { type: 'feverStart' };

export interface PopResult {
  hit: boolean;
  popped: boolean;
  crackedOnly: boolean;
  wasCrystal: boolean;
  wasBoss: boolean;
  bubbleRadius?: number;
  valueEarned: number;
  rarity: number;
  leveledUp: boolean;
  triggeredEffect: EquipModeId;
  soundEvents: SoundEvent[];
  progress: ProgressState;
}

export interface StepResult {
  poppedCount: number;
  crackedCount: number;
  crystalShattered: boolean;
  bossSpawned: boolean;
  bossShattered: boolean;
  chainHopped: boolean;
  rapidFired: boolean;
  pinDeflected: boolean;
  valueEarned: number;
  highestRarity: number;
  leveledUp: boolean;
  soundEvents: SoundEvent[];
  progress: ProgressState;
}

export interface BuyUpgradeResult {
  purchased: boolean;
  cost: number;
  newLevel: number;
  progress: ProgressState;
}

export interface SavedGameData {
  pops: number;
  totalPopped: number;
  upgrades: UpgradeLevels;
  modes: ModeLevels;
  equippedMode: EquipModeId;
}

export interface BubbleWorld {
  width: number;
  height: number;
  nextId: number;
  time: number;
  spawnTimer: number;
  bossTimer: number;
  titanTimer: number;
  hitStopTimer: number;
  shakeIntensity: number;
  pops: number;
  totalPopped: number;
  cachedLevel: number;
  cachedTotalPopped: number;
  upgrades: UpgradeLevels;
  modes: ModeLevels;
  equippedMode: EquipModeId;
  rapid: RapidPointerState;
  /** Pop Streak: hits in a row, up to STREAK_FULL_HITS (fractional while Rapid auto-fires) */
  streakHits: number;
  /** Seconds since the last hit that counted toward the streak */
  streakIdle: number;
  /** Recent hits per second by hand with Tap equipped. Sets the Tap multiplier. */
  tapPace: number;
  /** Bubble Fever meter, 0..FEVER_METER_FULL */
  feverMeter: number;
  /** Seconds of Bubble Fever left, 0 when it is not running */
  feverLeft: number;
  /** Recent income per second before Streak and Fever, without boss payouts. Sets Boss Bounty. */
  recentIncome: number;
  pins: SkySpike[];
  /** Seconds until Rapid may turn another tip gold */
  rapidGoldCooldown: number;
  bubbles: Bubble[];
  chainQueue: PendingChainHop[];
  chainQueueCursor: number;
  arcs: ChainArc[];
  arcCursor: number;
  rapidBeams: RapidBeam[];
  rapidBeamCursor: number;
  droplets: DropletParticle[];
  dropletCursor: number;
  rings: PopRing[];
  ringCursor: number;
  cues: FloatingCue[];
  cueCursor: number;
  /** The latest pop payouts (bosses left out), which new ones are ranked against */
  recentPayouts: number[];
  recentPayoutCursor: number;
}

export type Rng = () => number;
