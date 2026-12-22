import { MODE_CONFIGS, PASSIVE_UPGRADE_CONFIGS } from './balance';
import type { EquipModeId, ModeLevels, SavedGameData, UpgradeLevels } from './types';

export const LEGACY_STORAGE_V1 = 'aero_pop_total_v1';
export const LEGACY_STORAGE_V2 = 'aero_pop_save_v2';
export const LEGACY_STORAGE_V3 = 'aero_pop_save_v3';
export const LEGACY_STORAGE_V4 = 'aero_pop_save_v4';
export const STORAGE_KEY = 'aero_pop_save_v5';
export const BACKUP_KEY = 'aero_pop_save_v5_backup';
export const MUTED_KEY = 'aero_pop_muted';
export const SHOW_FPS_KEY = 'aero_pop_show_fps';
export const THANKED_KEY = 'aero_pop_thanked';

export function sanitizeNonNegInt(value: unknown, max?: number): number {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return 0;
  const floored = Math.floor(n);
  return max !== undefined ? Math.min(max, floored) : floored;
}

function isUnlockableMode(value: unknown): value is 'rapid' | 'chain' {
  return value === 'rapid' || value === 'chain';
}

/** Pops an old save spent on Splash, a popper style that was removed from the game */
function getSplashRefund(splashLevel: number): number {
  let refund = 0;
  for (let lv = 0; lv < splashLevel; lv++) refund += Math.round(680 * Math.pow(1.78, lv));
  return refund;
}

function parseSavedPayload(parsed: {
  pops?: unknown;
  totalPopped?: unknown;
  upgrades?: Partial<Record<keyof UpgradeLevels, unknown>>;
  modes?: Partial<Record<keyof ModeLevels | 'splash', unknown>>;
  equippedMode?: unknown;
}): SavedGameData {
  const modes: ModeLevels = {
    tap: sanitizeNonNegInt(parsed.modes?.tap, MODE_CONFIGS.tap.maxLevel),
    rapid: sanitizeNonNegInt(parsed.modes?.rapid, MODE_CONFIGS.rapid.maxLevel),
    chain: sanitizeNonNegInt(parsed.modes?.chain, MODE_CONFIGS.chain.maxLevel),
  };

  // Splash players carry on with Chain, the closest style, when they own it
  const eq = parsed.equippedMode === 'splash' ? 'chain' : parsed.equippedMode;
  const validEq: EquipModeId =
    eq === 'tap' || (isUnlockableMode(eq) && modes[eq] > 0) ? eq : 'tap';

  const pops =
    sanitizeNonNegInt(parsed.pops) + getSplashRefund(sanitizeNonNegInt(parsed.modes?.splash, 20));
  const rawTotal = sanitizeNonNegInt(parsed.totalPopped);

  return {
    pops,
    totalPopped: Math.max(pops, rawTotal),
    upgrades: {
      flow: sanitizeNonNegInt(parsed.upgrades?.flow, PASSIVE_UPGRADE_CONFIGS.flow.maxLevel),
      value: sanitizeNonNegInt(parsed.upgrades?.value, PASSIVE_UPGRADE_CONFIGS.value.maxLevel),
      fresh: sanitizeNonNegInt(parsed.upgrades?.fresh, PASSIVE_UPGRADE_CONFIGS.fresh.maxLevel),
      power: sanitizeNonNegInt(parsed.upgrades?.power, PASSIVE_UPGRADE_CONFIGS.power.maxLevel),
      rarity: sanitizeNonNegInt(parsed.upgrades?.rarity, PASSIVE_UPGRADE_CONFIGS.rarity.maxLevel),
      pins: sanitizeNonNegInt(parsed.upgrades?.pins, PASSIVE_UPGRADE_CONFIGS.pins.maxLevel),
      spikeBonus: sanitizeNonNegInt(
        parsed.upgrades?.spikeBonus,
        PASSIVE_UPGRADE_CONFIGS.spikeBonus.maxLevel
      ),
      streak: sanitizeNonNegInt(parsed.upgrades?.streak, PASSIVE_UPGRADE_CONFIGS.streak.maxLevel),
      bounty: sanitizeNonNegInt(parsed.upgrades?.bounty, PASSIVE_UPGRADE_CONFIGS.bounty.maxLevel),
      fever: sanitizeNonNegInt(parsed.upgrades?.fever, PASSIVE_UPGRADE_CONFIGS.fever.maxLevel),
    },
    modes,
    equippedMode: validEq,
  };
}

/** Parses a raw save, returning null when it is missing or damaged */
export function parseRawSave(raw: string | null): SavedGameData | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    return parseSavedPayload(parsed);
  } catch {
    return null;
  }
}

export function readRawSave(): string | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    return window.localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

export function loadMuted(): boolean {
  try {
    return typeof window !== 'undefined' && window.localStorage?.getItem(MUTED_KEY) === '1';
  } catch {
    return false;
  }
}

export function saveMuted(muted: boolean): void {
  try {
    if (typeof window === 'undefined') return;
    window.localStorage?.setItem(MUTED_KEY, muted ? '1' : '0');
  } catch {
    // Ignore storage restrictions
  }
}

export function loadShowFps(): boolean {
  try {
    return typeof window !== 'undefined' && window.localStorage?.getItem(SHOW_FPS_KEY) === '1';
  } catch {
    return false;
  }
}

export function saveShowFps(show: boolean): void {
  try {
    if (typeof window === 'undefined') return;
    window.localStorage?.setItem(SHOW_FPS_KEY, show ? '1' : '0');
  } catch {
    // Ignore storage restrictions
  }
}

/** Whether the thank-you for maxing everything has been shown for this run */
export function loadThanked(): boolean {
  try {
    return typeof window !== 'undefined' && window.localStorage?.getItem(THANKED_KEY) === '1';
  } catch {
    return false;
  }
}

export function saveThanked(thanked: boolean): void {
  try {
    if (typeof window === 'undefined') return;
    window.localStorage?.setItem(THANKED_KEY, thanked ? '1' : '0');
  } catch {
    // Ignore storage restrictions
  }
}

export function loadSavedGame(): SavedGameData {
  const fallback: SavedGameData = {
    pops: 0,
    totalPopped: 0,
    upgrades: { flow: 0, value: 0, fresh: 0, power: 0, rarity: 0, pins: 0, spikeBonus: 0, streak: 0, bounty: 0, fever: 0 },
    modes: { tap: 0, rapid: 0, chain: 0 },
    equippedMode: 'tap',
  };

  try {
    if (typeof window === 'undefined' || !window.localStorage) return fallback;
    // A damaged save falls back to the previous good one, then to older formats
    const current =
      parseRawSave(window.localStorage.getItem(STORAGE_KEY)) ??
      parseRawSave(window.localStorage.getItem(BACKUP_KEY));
    if (current) return current;

    // Smoothly migrate v4/v3/v2 saves (gracefully retiring ricochet/turret)
    const rawOld =
      window.localStorage.getItem(LEGACY_STORAGE_V4) ||
      window.localStorage.getItem(LEGACY_STORAGE_V3) ||
      window.localStorage.getItem(LEGACY_STORAGE_V2);
    if (rawOld) {
      const parsed = JSON.parse(rawOld);
      if (parsed && typeof parsed === 'object') {
        return parseSavedPayload(parsed);
      }
      return fallback;
    }

    const legacyV1 = window.localStorage.getItem(LEGACY_STORAGE_V1);
    if (legacyV1) {
      const parsedLegacy = sanitizeNonNegInt(Number.parseInt(legacyV1, 10));
      if (parsedLegacy > 0) {
        return { ...fallback, pops: parsedLegacy, totalPopped: parsedLegacy };
      }
    }
    return fallback;
  } catch {
    return fallback;
  }
}

export function saveGame(data: SavedGameData): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    const previous = window.localStorage.getItem(STORAGE_KEY);
    if (previous && parseRawSave(previous)) {
      window.localStorage.setItem(BACKUP_KEY, previous);
    }
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    // Ignore storage restrictions
  }
}
