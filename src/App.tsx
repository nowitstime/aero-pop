import React, { useCallback, useEffect, useRef, useState } from 'react';
import vistaBackdropSrc from './assets/images/frutiger_aero_serene_sky_1797851340880.jpg';
import { AeroHud } from './components/AeroHud';
import { AeroPauseModal } from './components/AeroPauseModal';
import { AeroTitleOverlay } from './components/AeroTitleOverlay';
import { FpsCounter } from './components/FpsCounter';
import { PerfReportDialog, PerfStatus } from './components/PerfPanel';
import { PopperSwitch } from './components/PopperSwitch';
import { ThankYouModal } from './components/ThankYouModal';
import { UpgradeDrawer } from './components/UpgradeDrawer';
import {
  adoptSavedProgress,
  buyOrUpgradeMode,
  buyPassiveUpgrade,
  computeProgressState,
  createInitialWorld,
  equipMode,
  findTopmostBubbleIndexAt,
  getNextMode,
  getWorldSnapshot,
  isEverythingMaxed,
  loadMuted,
  loadSavedGame,
  loadShowFps,
  loadThanked,
  parseRawSave,
  popBubbleAt,
  readRawSave,
  resetWorldProgress,
  resizeWorld,
  saveGame,
  saveMuted,
  saveShowFps,
  saveThanked,
  STORAGE_KEY,
  setRapidPointer,
  stepWorld,
  type BubbleWorld,
  type EquipModeId,
  type PassiveUpgradeId,
  type ProgressState,
  type SavedGameData,
} from './game/bubbleEngine';
import { renderBubbleWorld } from './game/bubbleRenderer';
import { createFrameClock, type FrameClock } from './game/frameClock';
import { countDroplets, createPlayHistory, createSpeedTest, type SpeedTest } from './game/perfSession';
import { AeroSoundEngine } from './game/soundEngine';
import {
  createPwaController,
  type PwaController,
  type PwaStateSnapshot,
} from './pwa/pwaManager';
import {
  createBackNavController,
  type BackNavController,
  type NavView,
} from './pwa/backNav';

type GameState = 'title' | 'playing' | 'paused';

const SAVE_FLUSH_INTERVAL_MS = 1000;
const PROGRESS_SYNC_INTERVAL_MS = 100;

function getInitialGameState(): GameState {
  if (typeof window === 'undefined') return 'title';
  const params = new URLSearchParams(window.location.search);
  return params.get('autostart') === '1' ? 'playing' : 'title';
}

/** Opening the game with ?thanks=1 shows the thank-you without maxing everything first */
function isThanksPreview(): boolean {
  return (
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('thanks') === '1'
  );
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

export default function App() {
  const [initialSave] = useState<SavedGameData>(loadSavedGame);
  const initialSaveRef = useRef<SavedGameData>(initialSave);

  const [gameState, setGameState] = useState<GameState>(getInitialGameState);
  const [progress, setProgress] = useState<ProgressState>(() =>
    computeProgressState(
      initialSave.pops,
      initialSave.totalPopped,
      initialSave.upgrades,
      initialSave.modes,
      initialSave.equippedMode
    )
  );
  const [worldSize, setWorldSize] = useState<{ width: number; height: number }>(() => ({
    width: typeof window !== 'undefined' ? Math.max(320, window.innerWidth) : 1440,
    height: typeof window !== 'undefined' ? Math.max(320, window.innerHeight) : 900,
  }));
  const [pulseKey, setPulseKey] = useState(0);
  const [muted, setMuted] = useState(loadMuted);
  const [showFps, setShowFps] = useState(loadShowFps);
  const [perfSession, setPerfSession] = useState<SpeedTest | null>(null);
  const [perfReport, setPerfReport] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [thanked, setThanked] = useState(loadThanked);
  const [thanksPreview, setThanksPreview] = useState(isThanksPreview);
  const [thanksOpen, setThanksOpen] = useState(false);
  const [isHoveringBubble, setIsHoveringBubble] = useState(false);
  const [bgFailed, setBgFailed] = useState(false);
  const [pwaState, setPwaState] = useState<PwaStateSnapshot>({
    status: 'idle',
    canInstall: false,
    installed: false,
  });

  const gameStateRef = useRef<GameState>(gameState);
  gameStateRef.current = gameState;

  const drawerOpenRef = useRef(drawerOpen);
  drawerOpenRef.current = drawerOpen;

  const thanksOpenRef = useRef(thanksOpen);
  thanksOpenRef.current = thanksOpen;

  const [playHistory] = useState(createPlayHistory);
  const clockRef = useRef<FrameClock | null>(null);
  const perfSessionRef = useRef(perfSession);
  perfSessionRef.current = perfSession;

  const perfReportRef = useRef<string | null>(perfReport);
  perfReportRef.current = perfReport;

  const canvasHostRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const worldRef = useRef<BubbleWorld | null>(null);
  const soundRef = useRef<AeroSoundEngine | null>(null);
  const hoveredIdRef = useRef<number | null>(null);
  const pointerPosRef = useRef<{ x: number; y: number } | null>(null);
  const activePointerIdRef = useRef<number | null>(null);
  /** Every finger holding Rapid and where it is, oldest first. The active one aims. */
  const heldPointersRef = useRef(new Map<number, { x: number; y: number }>());
  const mutedRef = useRef(muted);
  mutedRef.current = muted;
  const saveDirtyRef = useRef(false);
  /** Pops were earned that the HUD has not shown yet */
  const progressDirtyRef = useRef(false);
  /** Last save this tab read or wrote, used to notice saves made by other tabs */
  const [initialRawSave] = useState(readRawSave);
  const knownRawSaveRef = useRef<string | null>(initialRawSave);
  const savedTotalRef = useRef(initialSave.totalPopped);
  const lastSaveTimeRef = useRef(0);
  const lastProgressSyncRef = useRef(0);
  const restartLoopRef = useRef<(() => void) | null>(null);
  const pwaRef = useRef<PwaController | null>(null);
  const backNavRef = useRef<BackNavController | null>(null);

  useEffect(() => {
    const engine = new AeroSoundEngine();
    engine.setMuted(mutedRef.current);
    soundRef.current = engine;
    return () => {
      engine.dispose();
      soundRef.current = null;
    };
  }, []);

  useEffect(() => {
    const controller = createPwaController({
      enableServiceWorker: import.meta.env.PROD,
      onStateChange: (next) => setPwaState(next),
    });
    pwaRef.current = controller;
    setPwaState(controller.getState());
    return () => {
      controller.cleanup();
      pwaRef.current = null;
    };
  }, []);

  useEffect(() => {
    document.body.dataset.state = gameState;
    if (gameState !== 'paused') {
      restartLoopRef.current?.();
    }
  }, [gameState]);

  // Take on progress saved by another tab so this one never overwrites it with older data
  const syncFromOtherTabs = useCallback((world: BubbleWorld | null = worldRef.current) => {
    if (!world) return;
    const raw = readRawSave();
    if (raw === knownRawSaveRef.current) return;
    knownRawSaveRef.current = raw;
    const saved = parseRawSave(raw);
    if (!saved) return;
    const unsavedEarned = Math.max(0, world.totalPopped - savedTotalRef.current);
    const nextProgress = adoptSavedProgress(world, saved, unsavedEarned);
    savedTotalRef.current = saved.totalPopped;
    if (unsavedEarned > 0) saveDirtyRef.current = true;
    setProgress(nextProgress);
  }, []);

  const flushSave = useCallback((world: BubbleWorld | null = worldRef.current, skipSync = false) => {
    if (!world) return;
    if (!skipSync) syncFromOtherTabs(world);
    saveDirtyRef.current = false;
    lastSaveTimeRef.current = performance.now();
    saveGame({
      pops: world.pops,
      totalPopped: world.totalPopped,
      upgrades: world.upgrades,
      modes: world.modes,
      equippedMode: world.equippedMode,
    });
    knownRawSaveRef.current = readRawSave();
    savedTotalRef.current = world.totalPopped;
  }, [syncFromOtherTabs]);

  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === STORAGE_KEY) syncFromOtherTabs();
    };
    const onReturn = () => {
      if (!document.hidden) syncFromOtherTabs();
    };
    window.addEventListener('storage', onStorage);
    window.addEventListener('focus', onReturn);
    window.addEventListener('pageshow', onReturn);
    document.addEventListener('visibilitychange', onReturn);
    return () => {
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('focus', onReturn);
      window.removeEventListener('pageshow', onReturn);
      document.removeEventListener('visibilitychange', onReturn);
    };
  }, [syncFromOtherTabs]);

  const handleInstallApp = useCallback(() => {
    soundRef.current?.unlock();
    soundRef.current?.playUiClick();
    void pwaRef.current?.promptInstall();
  }, []);

  const handleCheckForUpdates = useCallback(() => {
    soundRef.current?.unlock();
    soundRef.current?.playUiClick();
    void pwaRef.current?.checkForUpdates();
  }, []);

  const handleApplyUpdate = useCallback(() => {
    soundRef.current?.unlock();
    soundRef.current?.playUiClick();
    pwaRef.current?.applyUpdate(() => {
      if (worldRef.current) {
        flushSave(worldRef.current);
      }
    });
  }, [flushSave]);

  // Automatically apply waiting updates on the Title Screen so reopening the PWA lands on the latest build
  useEffect(() => {
    if (gameState === 'title' && pwaState.status === 'update-ready') {
      pwaRef.current?.applyUpdate(() => {
        if (worldRef.current) {
          flushSave(worldRef.current);
        }
      });
    }
  }, [gameState, pwaState.status, flushSave]);

  const releaseRapid = useCallback(() => {
    activePointerIdRef.current = null;
    heldPointersRef.current.clear();
    if (worldRef.current) {
      setRapidPointer(worldRef.current, false);
    }
  }, []);

  /** A finger left the screen: Rapid goes on with the last one still down, if any */
  const liftPointer = useCallback(
    (pointerId: number) => {
      const held = heldPointersRef.current;
      held.delete(pointerId);
      if (activePointerIdRef.current !== null && pointerId !== activePointerIdRef.current) return;
      const next = [...held].pop();
      const world = worldRef.current;
      if (!next || !world) {
        releaseRapid();
        return;
      }
      const [nextId, at] = next;
      activePointerIdRef.current = nextId;
      setRapidPointer(world, true, at.x, at.y);
    },
    [releaseRapid]
  );

  const handleStart = useCallback(() => {
    soundRef.current?.unlock();
    soundRef.current?.playUiClick();
    document.body.dataset.state = 'playing';
    setDrawerOpen(false);
    setGameState('playing');
    backNavRef.current?.push('playing');
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    canvasRef.current?.focus();
  }, []);

  const handleTogglePause = useCallback(() => {
    soundRef.current?.unlock();
    soundRef.current?.playUiClick();
    releaseRapid();
    if (saveDirtyRef.current) {
      flushSave();
    }
    if (gameStateRef.current === 'playing') {
      setGameState('paused');
      backNavRef.current?.push('paused');
    } else if (gameStateRef.current === 'paused') {
      const target: NavView = drawerOpenRef.current ? 'drawer' : 'playing';
      setGameState('playing');
      backNavRef.current?.popTo(target);
    }
  }, [flushSave, releaseRapid]);

  const handleToggleMute = useCallback(() => {
    const next = !mutedRef.current;
    mutedRef.current = next;
    setMuted(next);
    saveMuted(next);
    soundRef.current?.setMuted(next);
    if (!next) {
      soundRef.current?.unlock();
      soundRef.current?.playUiClick();
    }
  }, []);

  const handleStartSpeedTest = useCallback(() => {
    const world = worldRef.current;
    if (!world || gameStateRef.current !== 'paused') return;
    setPerfReport(null);
    setPerfSession(createSpeedTest(world.width, world.height));
    handleTogglePause();
  }, [handleTogglePause]);

  const handleShowPlayReport = useCallback(() => {
    const world = worldRef.current;
    const clock = clockRef.current;
    if (!world || !clock) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const panel = `Upgrades panel ${drawerOpenRef.current ? 'open' : 'closed'}`;
    setPerfReport(`${playHistory.getReport(world, clock, dpr)}\n${panel}`);
  }, [playHistory]);

  // Pausing or leaving the game drops an unfinished test
  useEffect(() => {
    if (gameState !== 'playing') setPerfSession(null);
  }, [gameState]);

  useEffect(() => {
    if (!perfSession) return;
    return () => perfSession.dispose();
  }, [perfSession]);

  const handleToggleFps = useCallback(() => {
    soundRef.current?.unlock();
    soundRef.current?.playUiClick();
    const next = !showFps;
    setShowFps(next);
    saveShowFps(next);
  }, [showFps]);

  const handleToggleDrawer = useCallback(() => {
    soundRef.current?.unlock();
    soundRef.current?.playUiClick();
    if (drawerOpenRef.current) {
      setDrawerOpen(false);
      backNavRef.current?.popTo('playing');
    } else {
      setDrawerOpen(true);
      backNavRef.current?.push('drawer');
    }
  }, []);

  const handleBuyPassive = useCallback(
    (id: PassiveUpgradeId) => {
      const world = worldRef.current;
      if (!world || gameStateRef.current !== 'playing') return;
      syncFromOtherTabs(world);
      const result = buyPassiveUpgrade(world, id);
      if (!result.purchased) return;

      flushSave(world, true);
      lastProgressSyncRef.current = performance.now();
      setProgress(result.progress);
      soundRef.current?.playUpgradePurchase();
    },
    [flushSave, syncFromOtherTabs]
  );

  const handleSelectOrUnlockMode = useCallback(
    (id: EquipModeId) => {
      const world = worldRef.current;
      if (!world || gameStateRef.current !== 'playing') return;
      syncFromOtherTabs(world);

      if (id === 'tap' || world.modes[id] > 0) {
        if (world.equippedMode === id) return;
        if (equipMode(world, id)) {
          releaseRapid();
          flushSave(world, true);
          lastProgressSyncRef.current = performance.now();
          setProgress(getWorldSnapshot(world));
          soundRef.current?.playUiClick();
        }
        return;
      }

      const result = buyOrUpgradeMode(world, id);
      if (!result.purchased) return;
      flushSave(world, true);
      lastProgressSyncRef.current = performance.now();
      setProgress(result.progress);
      soundRef.current?.playUpgradePurchase();
    },
    [flushSave, releaseRapid, syncFromOtherTabs]
  );

  const handleCycleMode = useCallback(() => {
    const world = worldRef.current;
    if (!world) return;
    soundRef.current?.unlock();
    handleSelectOrUnlockMode(getNextMode(world.modes, world.equippedMode));
  }, [handleSelectOrUnlockMode]);

  const handleUpgradeMode = useCallback(
    (id: EquipModeId) => {
      const world = worldRef.current;
      if (!world || gameStateRef.current !== 'playing') return;
      syncFromOtherTabs(world);
      const result = buyOrUpgradeMode(world, id);
      if (!result.purchased) return;

      flushSave(world, true);
      lastProgressSyncRef.current = performance.now();
      setProgress(result.progress);
      soundRef.current?.playUpgradePurchase();
    },
    [flushSave, syncFromOtherTabs]
  );

  const handleReset = useCallback(() => {
    soundRef.current?.unlock();
    soundRef.current?.playUiClick();
    releaseRapid();
    hoveredIdRef.current = null;
    setIsHoveringBubble(false);
    setDrawerOpen(false);
    const world = worldRef.current;
    if (world) {
      syncFromOtherTabs(world);
      const nextProgress = resetWorldProgress(world);
      flushSave(world, true);
      lastProgressSyncRef.current = performance.now();
      setProgress(nextProgress);
      setPulseKey(0);
    }
    setGameState('playing');
    backNavRef.current?.popTo('playing');
  }, [flushSave, releaseRapid, syncFromOtherTabs]);

  const handleReturnToTitle = useCallback(() => {
    soundRef.current?.unlock();
    soundRef.current?.playUiClick();
    hoveredIdRef.current = null;
    releaseRapid();
    if (saveDirtyRef.current) {
      flushSave();
    }
    setIsHoveringBubble(false);
    setDrawerOpen(false);
    setGameState('title');
    backNavRef.current?.popTo('title');
  }, [flushSave, releaseRapid]);

  // Android hardware / gesture Back button stack:
  // Thank-you -> Drawer/Playing, Drawer -> Playing, Pause -> Drawer/Playing, Playing -> Title, Title -> exit app naturally
  useEffect(() => {
    const nav = createBackNavController({
      initialView: gameStateRef.current === 'playing' ? 'playing' : 'title',
      onNavigate: (view) => {
        releaseRapid();
        setPerfReport(null);
        setThanksOpen(false);
        if (view === 'title') {
          if (saveDirtyRef.current) flushSave();
          hoveredIdRef.current = null;
          setIsHoveringBubble(false);
          setDrawerOpen(false);
          setGameState('title');
        } else if (view === 'playing') {
          setDrawerOpen(false);
          setGameState('playing');
        } else if (view === 'drawer') {
          setDrawerOpen(true);
          setGameState('playing');
        } else if (view === 'paused') {
          setGameState('paused');
        }
      },
    });
    backNavRef.current = nav;
    return () => {
      nav.cleanup();
      backNavRef.current = null;
    };
  }, [flushSave, releaseRapid]);

  // Thank the player once when the last upgrade is maxed. A reset arms it again for the next run.
  const everythingMaxed = isEverythingMaxed(progress.upgrades, progress.modes);
  useEffect(() => {
    if (!everythingMaxed && thanked) {
      setThanked(false);
      saveThanked(false);
    }
  }, [everythingMaxed, thanked]);

  useEffect(() => {
    if (gameState !== 'playing' || perfSession || thanksOpen) return;
    if (thanksPreview) {
      setThanksPreview(false);
    } else if (everythingMaxed && !thanked) {
      setThanked(true);
      saveThanked(true);
    } else {
      return;
    }
    releaseRapid();
    pointerPosRef.current = null;
    setThanksOpen(true);
    backNavRef.current?.push('thanks');
    soundRef.current?.playTierComplete();
  }, [everythingMaxed, gameState, perfSession, releaseRapid, thanked, thanksOpen, thanksPreview]);

  const handleCloseThanks = useCallback(() => {
    soundRef.current?.unlock();
    soundRef.current?.playUiClick();
    setThanksOpen(false);
    backNavRef.current?.popTo(drawerOpenRef.current ? 'drawer' : 'playing');
  }, []);

  // Global keyboard shortcuts, pointer release safety & save flushing
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      if (isEditableElement(e.target)) return;
      if (perfSessionRef.current) return;

      const key = e.key;
      if (perfReportRef.current !== null) {
        if (key === 'Escape') {
          e.preventDefault();
          setPerfReport(null);
        }
        return;
      }
      if (thanksOpenRef.current) {
        if (key === 'Escape') {
          e.preventDefault();
          handleCloseThanks();
        }
        return;
      }
      soundRef.current?.unlock();

      if (gameStateRef.current === 'title' && (key === 'Enter' || key === ' ')) {
        // Let a focused button (Install, Play) handle its own key press
        if (e.target instanceof Element && e.target.closest('button')) return;
        e.preventDefault();
        handleStart();
        return;
      }

      if (key === 'm' || key === 'M') {
        e.preventDefault();
        handleToggleMute();
        return;
      }

      if (key === 'p' || key === 'P' || key === 'Escape') {
        if (gameStateRef.current === 'playing' || gameStateRef.current === 'paused') {
          e.preventDefault();
          handleTogglePause();
        }
        return;
      }

      if (gameStateRef.current === 'playing') {
        if (key === 'u' || key === 'U') {
          e.preventDefault();
          handleToggleDrawer();
        } else if (key === 's' || key === 'S') handleCycleMode();
        else if (key === '1') handleBuyPassive('flow');
        else if (key === '2') handleBuyPassive('value');
        else if (key === '3') handleBuyPassive('fresh');
        else if (key === '4') handleBuyPassive('power');
        else if (key === '5') handleBuyPassive('rarity');
        else if (key === '6') handleBuyPassive('pins');
        else if (key === '8') handleBuyPassive('streak');
        else if (key === '9') handleBuyPassive('bounty');
        else if (key === '0') handleBuyPassive('fever');
        else if (key === '-') handleBuyPassive('spikeBonus');
        else if (key === '7') {
          const eq = worldRef.current?.equippedMode;
          if (eq) handleUpgradeMode(eq);
        } else if (key === 'q' || key === 'Q') handleSelectOrUnlockMode('tap');
        else if (key === 'w' || key === 'W') handleSelectOrUnlockMode('rapid');
        else if (key === 'r' || key === 'R') handleSelectOrUnlockMode('chain');
      }
    };

    const onGlobalPointerUp = (e: PointerEvent) => {
      // Browsers count lifting a finger, not touching down, as permission to turn sound back on
      soundRef.current?.unlock();
      liftPointer(e.pointerId);
    };

    const onBlurOrHide = () => {
      pointerPosRef.current = null;
      hoveredIdRef.current = null;
      releaseRapid();
      setIsHoveringBubble(false);
      if (saveDirtyRef.current) {
        flushSave();
      }
    };

    const onVisibilityChange = () => {
      // Both ways, since a few last frames may still come in after hiding
      playHistory.pause();
      if (document.hidden) {
        onBlurOrHide();
      }
    };

    const onPageHide = () => {
      if (saveDirtyRef.current) {
        flushSave();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('pointerup', onGlobalPointerUp);
    window.addEventListener('pointercancel', onGlobalPointerUp);
    window.addEventListener('blur', onBlurOrHide);
    window.addEventListener('pagehide', onPageHide);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('pointerup', onGlobalPointerUp);
      window.removeEventListener('pointercancel', onGlobalPointerUp);
      window.removeEventListener('blur', onBlurOrHide);
      window.removeEventListener('pagehide', onPageHide);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [
    handleStart,
    handleCloseThanks,
    handleToggleMute,
    handleTogglePause,
    handleToggleDrawer,
    handleBuyPassive,
    handleSelectOrUnlockMode,
    handleCycleMode,
    handleUpgradeMode,
    liftPointer,
    releaseRapid,
    flushSave,
    playHistory,
  ]);

  // Mount isolated Canvas2D simulation loop once (stops cleanly while paused)
  useEffect(() => {
    const host = canvasHostRef.current;
    const canvas = canvasRef.current;
    if (!host || !canvas) return;
    const clock = createFrameClock(
      canvas,
      (now) => frame(now),
      () => flushSave(),
      () => redrawIfPaused()
    );
    if (!clock) return;
    clockRef.current = clock;
    const { ctx } = clock;

    const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    let reducedMotion = reducedMotionQuery.matches;
    const onMotionChange = (ev: MediaQueryListEvent) => {
      reducedMotion = ev.matches;
    };
    reducedMotionQuery.addEventListener?.('change', onMotionChange);

    let dpr = Math.min(window.devicePixelRatio || 1, 2);
    const initialRect = host.getBoundingClientRect();
    const initW = Math.max(320, Math.round(initialRect.width || window.innerWidth));
    const initH = Math.max(320, Math.round(initialRect.height || window.innerHeight));

    const world = createInitialWorld(initW, initH, initialSaveRef.current);
    worldRef.current = world;

    const draw = (hoveredBubbleId: number | null, pointerPos: { x: number; y: number } | null) => {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      renderBubbleWorld(ctx, world, { hoveredBubbleId, pointerPos, reducedMotion });
      const drawDone = performance.now();
      clock.present();
      return drawDone;
    };

    const redrawIfPaused = () => {
      if (gameStateRef.current === 'paused') draw(null, null);
    };

    const syncCanvasSize = (width: number, height: number) => {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.max(320, Math.round(width));
      const h = Math.max(320, Math.round(height));
      clock.resize(Math.round(w * dpr), Math.round(h * dpr));
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      resizeWorld(world, w, h);
      if (perfSessionRef.current) {
        perfSessionRef.current.resize(w, h);
      }
      setWorldSize((prev) => (prev.width === w && prev.height === h ? prev : { width: w, height: h }));
      // Resizing clears the canvas after this frame was drawn, so draw again or the sky flashes empty
      if (!perfSessionRef.current) {
        const isPlaying = gameStateRef.current === 'playing';
        draw(isPlaying ? hoveredIdRef.current : null, isPlaying ? pointerPosRef.current : null);
      }
    };

    syncCanvasSize(initW, initH);

    const resizeObserver = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      syncCanvasSize(entry.contentRect.width, entry.contentRect.height);
    });
    resizeObserver.observe(host);

    let looping = false;
    let lastTimestamp = performance.now();
    let metaSyncTimer = 0;

    const syncCanvasDataAttributes = () => {
      canvas.dataset.bubbleCount = String(world.bubbles.length);
      canvas.dataset.pinCount = String(world.pins.length);
      canvas.dataset.equippedMode = world.equippedMode;
      let sample = '';
      for (let i = world.bubbles.length - 1; i >= 0; i--) {
        const b = world.bubbles[i];
        if (b.y > 140 && b.y < world.height - 170 && b.x > 60 && b.x < world.width - 60) {
          sample = `${Math.round(b.x)},${Math.round(b.y)}`;
          break;
        }
      }
      canvas.dataset.sampleBubble = sample;
    };

    syncCanvasDataAttributes();

    const finishPerf = (report: string) => {
      perfSessionRef.current = null;
      setPerfSession(null);
      releaseRapid();
      if (saveDirtyRef.current) {
        flushSave(world);
      }
      setPerfReport(`${report}\nUpgrades panel ${drawerOpenRef.current ? 'open' : 'closed'}`);
      setGameState('paused');
      backNavRef.current?.push('paused');
    };

    const frame = (now: number) => {
      const workStart = performance.now();
      const rawDt = (now - lastTimestamp) / 1000;
      lastTimestamp = now;

      if (gameStateRef.current === 'paused') {
        looping = false;
        clock.stop();
        if (progressDirtyRef.current) {
          progressDirtyRef.current = false;
          setProgress(getWorldSnapshot(world));
        }
        draw(null, null);
        return;
      }

      const perf = perfSessionRef.current;
      if (perf) {
        const report = perf.frame(now, clock, dpr);
        if (report) finishPerf(report);
        return;
      }

      const stepRes = stepWorld(
        world,
        rawDt,
        Math.random,
        gameStateRef.current === 'playing',
        reducedMotion
      );

      if (stepRes.soundEvents.length > 0) {
        soundRef.current?.playEvents(stepRes.soundEvents);
      }

      // A boss that gets away can pay without anything popping
      if (stepRes.poppedCount > 0 || stepRes.valueEarned > 0) {
        saveDirtyRef.current = true;
        progressDirtyRef.current = true;
      }
      const celebrate = stepRes.leveledUp || stepRes.bossShattered;
      if (celebrate) setPulseKey((k) => k + 1);
      // Throttled, but a skipped update stays pending until a later frame shows it
      if (
        celebrate ||
        (progressDirtyRef.current &&
          now - lastProgressSyncRef.current >= PROGRESS_SYNC_INTERVAL_MS)
      ) {
        progressDirtyRef.current = false;
        lastProgressSyncRef.current = now;
        setProgress(stepRes.progress);
      }

      if (gameStateRef.current === 'playing' && pointerPosRef.current) {
        const idx = findTopmostBubbleIndexAt(
          world,
          pointerPosRef.current.x,
          pointerPosRef.current.y
        );
        const nextHoverId = idx >= 0 ? world.bubbles[idx].id : null;
        if (nextHoverId !== hoveredIdRef.current) {
          hoveredIdRef.current = nextHoverId;
          setIsHoveringBubble(nextHoverId !== null);
        }
      } else if (hoveredIdRef.current !== null) {
        hoveredIdRef.current = null;
        setIsHoveringBubble(false);
      }

      const isPlaying = gameStateRef.current === 'playing';
      const simDone = performance.now();
      const drawDone = draw(
        isPlaying ? hoveredIdRef.current : null,
        isPlaying ? pointerPosRef.current : null
      );

      if (isPlaying) {
        playHistory.add({
          at: now,
          waitMs: workStart - now,
          simMs: simDone - workStart,
          drawMs: drawDone - simDone,
          presentMs: performance.now() - drawDone,
          bubbles: world.bubbles.length,
          droplets: countDroplets(world),
          screen: clock.getScreenCounts(),
        });
      }

      // Storage can be slow, so it waits until the picture is on its way to the screen
      if (saveDirtyRef.current && now - lastSaveTimeRef.current >= SAVE_FLUSH_INTERVAL_MS) {
        flushSave(world);
      }

      metaSyncTimer += Math.min(rawDt, 0.05);
      if (metaSyncTimer >= 0.2) {
        metaSyncTimer = 0;
        syncCanvasDataAttributes();
      }
    };

    const startLoop = () => {
      if (looping) return;
      looping = true;
      lastTimestamp = performance.now();
      playHistory.pause();
      clock.start();
    };

    restartLoopRef.current = startLoop;
    startLoop();

    return () => {
      restartLoopRef.current = null;
      clockRef.current = null;
      clock.dispose();
      if (saveDirtyRef.current) {
        flushSave(world);
      }
      resizeObserver.disconnect();
      reducedMotionQuery.removeEventListener?.('change', onMotionChange);
    };
  }, [flushSave, playHistory, releaseRapid]);

  const getCanvasPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    return {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
    };
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (gameStateRef.current !== 'playing') return;
    const pt = getCanvasPoint(e);
    if (!pt) return;
    if (heldPointersRef.current.has(e.pointerId)) heldPointersRef.current.set(e.pointerId, pt);
    if (activePointerIdRef.current !== null && e.pointerId !== activePointerIdRef.current) return;
    pointerPosRef.current = pt;
    const world = worldRef.current;
    if (world && world.rapid.held) {
      setRapidPointer(world, true, pt.x, pt.y);
    }
  };

  const handleCanvasPointerLeave = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (activePointerIdRef.current !== null && e.pointerId === activePointerIdRef.current) {
      return;
    }
    pointerPosRef.current = null;
    if (hoveredIdRef.current !== null) {
      hoveredIdRef.current = null;
      setIsHoveringBubble(false);
    }
  };

  const handleCanvasPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore if capture was already lost
      }
    }
    liftPointer(e.pointerId);
  };

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (gameStateRef.current !== 'playing') return;
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const world = worldRef.current;
    const pt = getCanvasPoint(e);
    if (!world || !pt) return;

    soundRef.current?.unlock();
    pointerPosRef.current = pt;

    const isRapidActive = world.equippedMode === 'rapid' && world.modes.rapid > 0;
    if (isRapidActive) {
      activePointerIdRef.current = e.pointerId;
      heldPointersRef.current.set(e.pointerId, pt);
      try {
        e.currentTarget.setPointerCapture?.(e.pointerId);
      } catch {
        // Ignore unsupported capture environments
      }
      setRapidPointer(world, true, pt.x, pt.y);
    }

    const result = popBubbleAt(world, pt.x, pt.y);
    if (!result.hit) return;

    if (result.soundEvents.length > 0) {
      soundRef.current?.playEvents(result.soundEvents);
    }

    if (result.crackedOnly) {
      return;
    }

    saveDirtyRef.current = true;
    const now = performance.now();
    if (result.leveledUp || result.wasBoss) {
      setPulseKey((k) => k + 1);
      flushSave(world);
    } else if (now - lastSaveTimeRef.current >= SAVE_FLUSH_INTERVAL_MS) {
      flushSave(world);
    }
    lastProgressSyncRef.current = now;
    setProgress(result.progress);
  };

  return (
    <main className="relative h-[100dvh] w-screen overflow-hidden select-none">
      {/* Layer 0: Calmer sunlit Frutiger Aero sky & minimalist hills vista */}
      <div
        className="fixed inset-0 z-0"
        style={{
          background:
            'linear-gradient(180deg, #85ccfd 0%, #63d4ff 48%, #b9f5ff 78%, #96ce3b 88%, #85c339 100%)',
        }}
        aria-hidden="true"
      >
        {!bgFailed && (
          <img
            src={vistaBackdropSrc}
            alt="Serene Frutiger Aero sky and minimalist green hills"
            referrerPolicy="no-referrer"
            draggable={false}
            onError={() => setBgFailed(true)}
            className="h-full w-full object-cover object-center"
          />
        )}
        <div
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              'radial-gradient(ellipse at 52% 24%, rgba(255, 255, 255, 0.14) 0%, rgba(168, 238, 255, 0.03) 58%, rgba(8, 76, 130, 0.12) 100%)',
          }}
        />
        <div
          className="pointer-events-none absolute inset-x-0 top-0 h-12"
          style={{
            background:
              'linear-gradient(180deg, rgba(133, 204, 253, 0.92) 0%, rgba(133, 204, 253, 0.35) 52%, rgba(133, 204, 253, 0) 100%)',
          }}
        />
        <div
          className="pointer-events-none absolute inset-x-0 bottom-0 h-12"
          style={{
            background:
              'linear-gradient(0deg, rgba(133, 195, 57, 0.92) 0%, rgba(133, 195, 57, 0.35) 52%, rgba(133, 195, 57, 0) 100%)',
          }}
        />
      </div>

      {/* Layer 1: Isolated interactive glassy bubble & ceiling-pin physics canvas */}
      <div ref={canvasHostRef} className="fixed inset-0 z-10">
        <canvas
          ref={canvasRef}
          tabIndex={0}
          data-testid="bubble-canvas"
          aria-label="Floating glassy bubbles playfield"
          onPointerMove={handleCanvasPointerMove}
          onPointerLeave={handleCanvasPointerLeave}
          onPointerDown={handleCanvasPointerDown}
          onPointerUp={handleCanvasPointerUp}
          onPointerCancel={handleCanvasPointerUp}
          className={`block h-full w-full touch-none outline-none ${
            gameState === 'playing' && progress.equippedMode === 'rapid'
              ? 'cursor-crosshair'
              : gameState === 'playing' && isHoveringBubble
                ? 'cursor-pointer'
                : 'cursor-default'
          }`}
        />
      </div>

      {/* Layer 2: Game Shell Overlays */}
      {gameState === 'title' && (
        <AeroTitleOverlay
          savedPopped={progress.totalPopped}
          installed={pwaState.installed}
          canInstall={pwaState.canInstall}
          onStart={handleStart}
          onInstall={handleInstallApp}
        />
      )}

      {gameState !== 'title' && (
        <>
          <AeroHud
            worldRef={worldRef}
            progress={progress}
            pulseKey={pulseKey}
            muted={muted}
            paused={gameState === 'paused'}
            onToggleMute={handleToggleMute}
            onTogglePause={handleTogglePause}
          />
          <PopperSwitch progress={progress} hidden={drawerOpen} onCycle={handleCycleMode} />
          <UpgradeDrawer
            progress={progress}
            worldSize={worldSize}
            open={drawerOpen}
            onToggleOpen={handleToggleDrawer}
            onBuyPassive={handleBuyPassive}
            onUpgradeMode={handleUpgradeMode}
          />
        </>
      )}

      {gameState !== 'title' && pwaState.status === 'update-ready' && (
        <button
          type="button"
          data-testid="pwa-update-toast"
          onClick={handleApplyUpdate}
          style={{ bottom: 'calc(env(safe-area-inset-bottom, 0px) + 1rem)' }}
          className="liquid-glass-tray fixed left-4 z-30 flex cursor-pointer items-center gap-2 rounded-full px-4 py-2 text-xs font-semibold text-[#054678] transition-transform duration-150 hover:-translate-y-0.5 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0878c8]"
        >
          <span className="h-2 w-2 rounded-full bg-[#24c668]" aria-hidden="true" />
          <span>Update ready · Reload</span>
        </button>
      )}

      {gameState === 'paused' && perfReport === null && (
        <AeroPauseModal
          progress={progress}
          buildId={__APP_BUILD_ID__}
          updateStatus={pwaState.status}
          showFps={showFps}
          onToggleFps={handleToggleFps}
          onStartSpeedTest={handleStartSpeedTest}
          onShowPlayReport={handleShowPlayReport}
          onResume={handleTogglePause}
          onReset={handleReset}
          onTitle={handleReturnToTitle}
          onCheckForUpdates={handleCheckForUpdates}
          onApplyUpdate={handleApplyUpdate}
        />
      )}

      {thanksOpen && <ThankYouModal onClose={handleCloseThanks} />}

      {showFps && <FpsCounter />}
      {perfSession && <PerfStatus session={perfSession} />}
      {perfReport !== null && (
        <PerfReportDialog report={perfReport} onClose={() => setPerfReport(null)} />
      )}
    </main>
  );
}
