import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createPwaController,
  type DocumentLike,
  type PwaStateSnapshot,
  type SwContainerLike,
  type SwRegistrationLike,
  type SwWorkerLike,
  type WindowLike,
} from './pwaManager';

function createEmitter() {
  const listeners = new Map<string, Set<EventListener>>();
  return {
    addEventListener(type: string, fn: EventListener) {
      let set = listeners.get(type);
      if (!set) {
        set = new Set();
        listeners.set(type, set);
      }
      set.add(fn);
    },
    removeEventListener(type: string, fn: EventListener) {
      listeners.get(type)?.delete(fn);
    },
    emit(type: string, event?: Event) {
      const set = listeners.get(type);
      if (!set) return;
      for (const fn of set) {
        fn(event ?? ({ type, preventDefault: () => {} } as Event));
      }
    },
  };
}

function createMockHarness(opts?: { hasController?: boolean; standalone?: boolean }) {
  let time = 100_000;
  let updateCalls = 0;
  let reloadCalls = 0;
  let registerArgs: { url: string; options?: { scope?: string; updateViaCache?: string } } | null =
    null;
  let intervalCb: (() => void) | null = null;
  let cleared = false;
  const postedMessages: Array<{ type: string }> = [];

  const winEmitter = createEmitter();
  const docEmitter = createEmitter();
  const swEmitter = createEmitter();
  const regEmitter = createEmitter();
  const workerEmitter = createEmitter();

  const mockWorker: SwWorkerLike = {
    state: 'installing',
    postMessage(msg) {
      postedMessages.push(msg);
    },
    addEventListener(type, fn) {
      workerEmitter.addEventListener(type, fn as EventListener);
    },
    removeEventListener(type, fn) {
      workerEmitter.removeEventListener(type, fn as EventListener);
    },
  };

  const registration: SwRegistrationLike = {
    waiting: null,
    installing: null,
    async update() {
      updateCalls += 1;
    },
    addEventListener(type, fn) {
      regEmitter.addEventListener(type, fn as EventListener);
    },
    removeEventListener(type, fn) {
      regEmitter.removeEventListener(type, fn as EventListener);
    },
  };

  const swContainer: SwContainerLike = {
    controller: opts?.hasController === false ? null : ({ state: 'activated' } as SwWorkerLike),
    async register(url, options) {
      registerArgs = { url, options };
      return registration;
    },
    addEventListener(type, fn) {
      swEmitter.addEventListener(type, fn as EventListener);
    },
    removeEventListener(type, fn) {
      swEmitter.removeEventListener(type, fn as EventListener);
    },
  };

  const doc: DocumentLike = {
    hidden: false,
    addEventListener: docEmitter.addEventListener,
    removeEventListener: docEmitter.removeEventListener,
  };

  const win: WindowLike = {
    addEventListener: winEmitter.addEventListener,
    removeEventListener: winEmitter.removeEventListener,
    setInterval(handler) {
      intervalCb = handler;
      return 1 as unknown as ReturnType<typeof setInterval>;
    },
    clearInterval() {
      cleared = true;
      intervalCb = null;
    },
    reload() {
      reloadCalls += 1;
    },
    matchMedia() {
      return { matches: Boolean(opts?.standalone) };
    },
  };

  return {
    swContainer,
    registration,
    mockWorker,
    doc,
    win,
    advance(ms: number) {
      time += ms;
    },
    now: () => time,
    tickInterval() {
      intervalCb?.();
    },
    emitVisibility(hidden: boolean) {
      doc.hidden = hidden;
      docEmitter.emit('visibilitychange');
    },
    emitFocus() {
      winEmitter.emit('focus');
    },
    emitOnline() {
      winEmitter.emit('online');
    },
    emitUpdateFound() {
      registration.installing = mockWorker;
      regEmitter.emit('updatefound');
    },
    setWorkerState(state: string) {
      mockWorker.state = state;
      if (state === 'installed') {
        registration.waiting = mockWorker;
        registration.installing = null;
      }
      workerEmitter.emit('statechange');
    },
    emitControllerChange() {
      swEmitter.emit('controllerchange');
    },
    emitBeforeInstallPrompt(outcome: 'accepted' | 'dismissed' = 'accepted') {
      let prevented = false;
      let prompted = false;
      const ev = {
        type: 'beforeinstallprompt',
        preventDefault: () => {
          prevented = true;
        },
        prompt: async () => {
          prompted = true;
        },
        userChoice: Promise.resolve({ outcome, platform: 'web' }),
      };
      winEmitter.emit('beforeinstallprompt', ev as unknown as Event);
      return {
        wasPrevented: () => prevented,
        wasPrompted: () => prompted,
      };
    },
    getUpdateCalls: () => updateCalls,
    getReloadCalls: () => reloadCalls,
    getRegisterArgs: () => registerArgs,
    getPostedMessages: () => postedMessages,
    wasCleared: () => cleared,
  };
}

async function flushMicrotasks() {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

test('registers service worker with updateViaCache: none and polls only while visible', async () => {
  const h = createMockHarness();
  const states: PwaStateSnapshot[] = [];
  const ctrl = createPwaController({
    enableServiceWorker: true,
    serviceWorker: h.swContainer,
    win: h.win,
    doc: h.doc,
    now: h.now,
    pollIntervalMs: 60_000,
    focusThrottleMs: 10_000,
    onStateChange: (s) => states.push(s),
  });

  await flushMicrotasks();
  assert.deepEqual(h.getRegisterArgs(), {
    url: './sw.js',
    options: { scope: './', updateViaCache: 'none' },
  });
  assert.equal(h.getUpdateCalls(), 1);
  assert.equal(ctrl.getState().status, 'up-to-date');

  // Focus within throttle window should NOT trigger extra update check
  h.advance(3_000);
  h.emitFocus();
  await flushMicrotasks();
  assert.equal(h.getUpdateCalls(), 1);

  // Focus after throttle window triggers check
  h.advance(10_000);
  h.emitFocus();
  await flushMicrotasks();
  assert.equal(h.getUpdateCalls(), 2);

  // Polling while hidden should NOT check
  h.advance(60_000);
  h.emitVisibility(true);
  h.tickInterval();
  await flushMicrotasks();
  assert.equal(h.getUpdateCalls(), 2);

  // Becoming visible triggers check immediately
  h.emitVisibility(false);
  await flushMicrotasks();
  assert.equal(h.getUpdateCalls(), 3);

  // Coming back online triggers forced check even inside throttle window
  h.advance(1_000);
  h.emitOnline();
  await flushMicrotasks();
  assert.equal(h.getUpdateCalls(), 4);

  ctrl.cleanup();
  assert.equal(h.wasCleared(), true);
  assert.ok(states.some((s) => s.status === 'checking'));
});

test('detects waiting update, runs beforeReload hook, sends SKIP_WAITING, and reloads once', async () => {
  const h = createMockHarness({ hasController: true });
  const ctrl = createPwaController({
    enableServiceWorker: true,
    serviceWorker: h.swContainer,
    win: h.win,
    doc: h.doc,
    now: h.now,
  });

  await flushMicrotasks();
  assert.equal(ctrl.getState().status, 'up-to-date');

  h.emitUpdateFound();
  h.setWorkerState('installed');
  assert.equal(ctrl.getState().status, 'update-ready');

  let savedBeforeReload = false;
  ctrl.applyUpdate(() => {
    savedBeforeReload = true;
  });

  assert.equal(savedBeforeReload, true);
  assert.deepEqual(h.getPostedMessages(), [{ type: 'SKIP_WAITING' }]);
  assert.equal(ctrl.getState().status, 'updating');
  assert.equal(h.getReloadCalls(), 0);

  // Reload triggers once on controllerchange even if fired twice
  h.emitControllerChange();
  h.emitControllerChange();
  assert.equal(h.getReloadCalls(), 1);

  ctrl.cleanup();
});

test('handles beforeinstallprompt and manual checkForUpdates', async () => {
  const h = createMockHarness({ hasController: true });
  const ctrl = createPwaController({
    enableServiceWorker: true,
    serviceWorker: h.swContainer,
    win: h.win,
    doc: h.doc,
    now: h.now,
  });

  await flushMicrotasks();
  assert.equal(ctrl.getState().canInstall, false);

  const installEv = h.emitBeforeInstallPrompt();
  assert.equal(installEv.wasPrevented(), true);
  assert.equal(ctrl.getState().canInstall, true);

  const accepted = await ctrl.promptInstall();
  assert.equal(accepted, true);
  assert.equal(installEv.wasPrompted(), true);
  assert.equal(ctrl.getState().canInstall, false);
  assert.equal(ctrl.getState().installed, true);

  // Manual check reports up-to-date
  const res1 = await ctrl.checkForUpdates();
  assert.equal(res1, 'up-to-date');

  // If a worker is already waiting, manual check reports update-ready
  h.registration.waiting = h.mockWorker;
  const res2 = await ctrl.checkForUpdates();
  assert.equal(res2, 'update-ready');

  ctrl.cleanup();
});

test('knows when the game is already installed, and when an install was turned down', async () => {
  const app = createMockHarness({ standalone: true });
  const appCtrl = createPwaController({ serviceWorker: null, win: app.win, doc: app.doc });
  assert.equal(appCtrl.getState().installed, true);
  appCtrl.cleanup();

  const tab = createMockHarness();
  const tabCtrl = createPwaController({ serviceWorker: null, win: tab.win, doc: tab.doc });
  tab.emitBeforeInstallPrompt('dismissed');
  assert.equal(await tabCtrl.promptInstall(), false);
  assert.deepEqual(tabCtrl.getState(), {
    status: 'unsupported',
    canInstall: false,
    installed: false,
  });
  tabCtrl.cleanup();
});
