import { MODE_CONFIGS, PASSIVE_UPGRADE_CONFIGS } from './balance';
import type { EquipModeId, ModeLevels, SavedGameData, UpgradeLevels } from './types';

export const LEGACY_STORAGE_V1 = 'aero_pop_total_v1';
export const LEGACY_STORAGE_V2 = 'aero_pop_save_v2';
export const LEGACY_STORAGE_V3 = 'aero_pop_save_v3';
export const LEGACY_STORAGE_V4 = 'aero_pop_save_v4';
export const STORAGE_KEY = 'aero_pop_save_v5';

export function sanitizeNonNegInt(value: unknown, max?: number): number {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return 0;
  const floored = Math.floor(n);
  return max !== undefined ? Math.min(max, floored) : floored;
}

function isUnlockableMode(value: unknown): value is 'rapid' | 'splash' | 'chain' {
  return value === 'rapid' || value === 'splash' || value === 'chain';
}

function parseSavedPayload(parsed: {
  pops?: unknown;
  totalPopped?: unknown;
  upgrades?: Partial<Record<keyof UpgradeLevels, unknown>>;
  modes?: Partial<Record<keyof ModeLevels, unknown>>;
  equippedMode?: unknown;
}): SavedGameData {
  const modes: ModeLevels = {
    rapid: sanitizeNonNegInt(parsed.modes?.rapid, MODE_CONFIGS.rapid.maxLevel),
    splash: sanitizeNonNegInt(parsed.modes?.splash, MODE_CONFIGS.splash.maxLevel),
    chain: sanitizeNonNegInt(parsed.modes?.chain, MODE_CONFIGS.chain.maxLevel),
  };

  const eq = parsed.equippedMode;
  const validEq: EquipModeId =
    eq === 'tap' || (isUnlockableMode(eq) && modes[eq] > 0) ? eq : 'tap';

  const pops = sanitizeNonNegInt(parsed.pops);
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
    },
    modes,
    equippedMode: validEq,
  };
}

export function loadSavedGame(): SavedGameData {
  const fallback: SavedGameData = {
    pops: 0,
    totalPopped: 0,
    upgrades: { flow: 0, value: 0, fresh: 0, power: 0, rarity: 0, pins: 0 },
    modes: { rapid: 0, splash: 0, chain: 0 },
    equippedMode: 'tap',
  };

  try {
    if (typeof window === 'undefined' || !window.localStorage) return fallback;
    const rawV5 = window.localStorage.getItem(STORAGE_KEY);
    if (rawV5) {
      const parsed = JSON.parse(rawV5);
      if (parsed && typeof parsed === 'object') {
        return parseSavedPayload(parsed);
      }
      return fallback;
    }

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
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    // Ignore storage restrictions
  }
}
