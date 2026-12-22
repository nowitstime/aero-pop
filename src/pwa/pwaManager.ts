export type PwaUpdateStatus =
  | 'idle'
  | 'checking'
  | 'up-to-date'
  | 'update-ready'
  | 'updating'
  | 'unsupported';

export interface PwaStateSnapshot {
  status: PwaUpdateStatus;
  canInstall: boolean;
  /** Running as the installed app, or installed from this page */
  installed: boolean;
}

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export interface SwWorkerLike {
  state: string;
  postMessage: (message: { type: string }) => void;
  addEventListener: (type: string, listener: () => void) => void;
  removeEventListener?: (type: string, listener: () => void) => void;
}

export interface SwRegistrationLike {
  waiting: SwWorkerLike | null;
  installing: SwWorkerLike | null;
  update: () => Promise<void>;
  addEventListener: (type: string, listener: () => void) => void;
  removeEventListener?: (type: string, listener: () => void) => void;
}

export interface SwContainerLike {
  controller: SwWorkerLike | null;
  register: (
    scriptUrl: string,
    options?: { scope?: string; updateViaCache?: 'imports' | 'all' | 'none' }
  ) => Promise<SwRegistrationLike>;
  addEventListener: (type: string, listener: () => void) => void;
  removeEventListener: (type: string, listener: () => void) => void;
}

export type IntervalHandle = ReturnType<typeof setInterval> | number;

export interface WindowLike {
  addEventListener: (type: string, listener: EventListener) => void;
  removeEventListener: (type: string, listener: EventListener) => void;
  setInterval: (handler: () => void, ms: number) => IntervalHandle;
  clearInterval: (id: IntervalHandle) => void;
  reload: () => void;
  matchMedia?: (query: string) => { matches: boolean };
}

export interface DocumentLike {
  hidden: boolean;
  addEventListener: (type: string, listener: EventListener) => void;
  removeEventListener: (type: string, listener: EventListener) => void;
}

export interface PwaControllerOptions {
  enableServiceWorker?: boolean;
  swUrl?: string;
  scope?: string;
  pollIntervalMs?: number;
  focusThrottleMs?: number;
  now?: () => number;
  onStateChange?: (state: PwaStateSnapshot) => void;
  serviceWorker?: SwContainerLike | null;
  win?: WindowLike | null;
  doc?: DocumentLike | null;
}

export interface PwaController {
  getState: () => PwaStateSnapshot;
  checkForUpdates: () => Promise<PwaUpdateStatus>;
  applyUpdate: (beforeReload?: () => void) => void;
  promptInstall: () => Promise<boolean>;
  cleanup: () => void;
}

export const DEFAULT_POLL_INTERVAL_MS = 60_000;
export const DEFAULT_FOCUS_THROTTLE_MS = 10_000;

function createDefaultWindowAdapter(): WindowLike | null {
  if (typeof window === 'undefined') return null;
  return {
    addEventListener: (type, listener) => window.addEventListener(type, listener),
    removeEventListener: (type, listener) => window.removeEventListener(type, listener),
    setInterval: (handler, ms) => window.setInterval(handler, ms),
    clearInterval: (id) => window.clearInterval(id as number),
    reload: () => window.location.reload(),
    matchMedia: typeof window.matchMedia === 'function' ? (q) => window.matchMedia(q) : undefined,
  };
}

export function createPwaController(options: PwaControllerOptions = {}): PwaController {
  const enableServiceWorker = options.enableServiceWorker ?? false;
  const swUrl = options.swUrl ?? './sw.js';
  const scope = options.scope ?? './';
  const pollIntervalMs = options.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS;
  const focusThrottleMs = options.focusThrottleMs ?? DEFAULT_FOCUS_THROTTLE_MS;
  const now = options.now ?? (() => Date.now());
  const win = options.win !== undefined ? options.win : createDefaultWindowAdapter();
  const doc = options.doc !== undefined ? options.doc : typeof document !== 'undefined' ? document : null;
  const swContainer =
    options.serviceWorker !== undefined
      ? options.serviceWorker
      : typeof navigator !== 'undefined' && 'serviceWorker' in navigator
        ? (navigator.serviceWorker as unknown as SwContainerLike)
        : null;

  let status: PwaUpdateStatus = enableServiceWorker && swContainer ? 'idle' : 'unsupported';
  let deferredPrompt: BeforeInstallPromptEvent | null = null;
  let installed = Boolean(win?.matchMedia?.('(display-mode: standalone)').matches);
  let registration: SwRegistrationLike | null = null;
  let trackedInstalling: SwWorkerLike | null = null;
  let disposed = false;
  let reloading = false;
  let lastCheckAt = 0;
  let pendingCheck: Promise<PwaUpdateStatus> | null = null;
  let intervalId: IntervalHandle | null = null;

  const getState = (): PwaStateSnapshot => ({
    status,
    canInstall: deferredPrompt !== null && !installed,
    installed,
  });

  const emit = () => {
    if (!disposed) {
      options.onStateChange?.(getState());
    }
  };

  const setStatus = (next: PwaUpdateStatus) => {
    if (status === next) return;
    status = next;
    emit();
  };

  const markUpdateReadyIfWaiting = (reg: SwRegistrationLike | null): boolean => {
    if (reg?.waiting && swContainer?.controller) {
      setStatus('update-ready');
      return true;
    }
    return false;
  };

  const detachInstallingListener = () => {
    if (trackedInstalling && onInstallingStateChange) {
      trackedInstalling.removeEventListener?.('statechange', onInstallingStateChange);
    }
    trackedInstalling = null;
  };

  const onInstallingStateChange = () => {
    const worker = trackedInstalling;
    if (!worker || disposed) return;
    if (worker.state === 'installed') {
      if (swContainer?.controller) {
        setStatus('update-ready');
      } else {
        setStatus('up-to-date');
      }
      detachInstallingListener();
    } else if (worker.state === 'redundant') {
      detachInstallingListener();
    }
  };

  const onUpdateFound = () => {
    if (!registration || disposed) return;
    const installing = registration.installing;
    if (!installing) return;
    detachInstallingListener();
    trackedInstalling = installing;
    installing.addEventListener('statechange', onInstallingStateChange);
  };

  const onControllerChange = () => {
    if (disposed || reloading) return;
    if (status === 'updating') {
      reloading = true;
      win?.reload();
    }
  };

  const runUpdateCheck = async (force: boolean): Promise<PwaUpdateStatus> => {
    if (disposed || !enableServiceWorker || !swContainer) {
      return 'unsupported';
    }
    if (status === 'update-ready' || status === 'updating') {
      return status;
    }
    if (pendingCheck) {
      return pendingCheck;
    }

    const currentTime = now();
    if (!force && currentTime - lastCheckAt < focusThrottleMs) {
      return status;
    }
    lastCheckAt = currentTime;

    pendingCheck = (async () => {
      try {
        if (!registration) {
          registration = await swContainer.register(swUrl, {
            scope,
            updateViaCache: 'none',
          });
          if (disposed) return status;
          registration.addEventListener('updatefound', onUpdateFound);
          if (registration.installing) {
            onUpdateFound();
          }
        }

        if (markUpdateReadyIfWaiting(registration)) {
          return status;
        }

        setStatus('checking');
        await registration.update();
        if (disposed) return status;

        if (markUpdateReadyIfWaiting(registration)) {
          return status;
        }

        if (registration.installing) {
          onUpdateFound();
          return status;
        }

        setStatus('up-to-date');
        return status;
      } catch {
        if (!disposed && status === 'checking') {
          setStatus('idle');
        }
        return status;
      } finally {
        pendingCheck = null;
      }
    })();

    return pendingCheck;
  };

  const checkForUpdates = () => runUpdateCheck(true);

  const applyUpdate = (beforeReload?: () => void) => {
    if (disposed || reloading) return;
    beforeReload?.();

    const waiting = registration?.waiting;
    if (waiting) {
      setStatus('updating');
      waiting.postMessage({ type: 'SKIP_WAITING' });
      return;
    }

    reloading = true;
    win?.reload();
  };

  const onBeforeInstallPrompt: EventListener = (event) => {
    event.preventDefault();
    deferredPrompt = event as BeforeInstallPromptEvent;
    emit();
  };

  const onAppInstalled: EventListener = () => {
    deferredPrompt = null;
    installed = true;
    emit();
  };

  const onVisibilityChange: EventListener = () => {
    if (doc && !doc.hidden) {
      void runUpdateCheck(false);
    }
  };

  const onFocus: EventListener = () => {
    if (!doc?.hidden) {
      void runUpdateCheck(false);
    }
  };

  const onOnline: EventListener = () => {
    void runUpdateCheck(true);
  };

  const promptInstall = async (): Promise<boolean> => {
    const promptEvent = deferredPrompt;
    if (!promptEvent) return false;
    deferredPrompt = null;
    emit();
    try {
      await promptEvent.prompt();
      const choice = await promptEvent.userChoice;
      const accepted = choice.outcome === 'accepted';
      if (accepted) {
        installed = true;
        emit();
      }
      return accepted;
    } catch {
      return false;
    }
  };

  if (win) {
    win.addEventListener('beforeinstallprompt', onBeforeInstallPrompt);
    win.addEventListener('appinstalled', onAppInstalled);
  }

  if (enableServiceWorker && swContainer && win) {
    swContainer.addEventListener('controllerchange', onControllerChange);
    doc?.addEventListener('visibilitychange', onVisibilityChange);
    win.addEventListener('focus', onFocus);
    win.addEventListener('online', onOnline);

    intervalId = win.setInterval(() => {
      if (!doc?.hidden) {
        void runUpdateCheck(false);
      }
    }, pollIntervalMs);

    void runUpdateCheck(true);
  }

  const cleanup = () => {
    disposed = true;
    if (intervalId !== null && win) {
      win.clearInterval(intervalId);
      intervalId = null;
    }
    detachInstallingListener();
    registration?.removeEventListener?.('updatefound', onUpdateFound);
    swContainer?.removeEventListener('controllerchange', onControllerChange);
    doc?.removeEventListener('visibilitychange', onVisibilityChange);
    if (win) {
      win.removeEventListener('beforeinstallprompt', onBeforeInstallPrompt);
      win.removeEventListener('appinstalled', onAppInstalled);
      win.removeEventListener('focus', onFocus);
      win.removeEventListener('online', onOnline);
    }
  };

  return {
    getState,
    checkForUpdates,
    applyUpdate,
    promptInstall,
    cleanup,
  };
}
