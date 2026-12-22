import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createBackNavController,
  type HistoryLike,
  type NavView,
  type PopStateWindowLike,
} from './backNav';

function createMockHistory(options: { async?: boolean; entries?: unknown[] } = {}) {
  const entries: unknown[] = options.entries ?? [null];
  let idx = entries.length - 1;
  const pending: (() => void)[] = [];
  let popHandler: EventListener | null = null;
  let goCalls = 0;

  const history: HistoryLike = {
    get state() {
      return entries[idx];
    },
    replaceState(data) {
      entries[idx] = data;
    },
    pushState(data) {
      entries.splice(idx + 1);
      entries.push(data);
      idx = entries.length - 1;
    },
    go(delta = 0) {
      goCalls += 1;
      const traverse = () => {
        const target = Math.max(0, Math.min(entries.length - 1, idx + delta));
        if (target === idx) return;
        idx = target;
        popHandler?.({ type: 'popstate', state: entries[idx] } as unknown as Event);
      };
      // Real browsers finish go() later
      if (options.async) pending.push(traverse);
      else traverse();
    },
  };

  const win: PopStateWindowLike = {
    addEventListener(type, listener) {
      if (type === 'popstate') popHandler = listener;
    },
    removeEventListener(type) {
      if (type === 'popstate') popHandler = null;
    },
  };

  return {
    history,
    win,
    pressBack() {
      if (idx > 0) {
        idx -= 1;
        popHandler?.({ type: 'popstate', state: entries[idx] } as unknown as Event);
      }
    },
    settle() {
      while (pending.length > 0) pending.shift()?.();
    },
    getIndex: () => idx,
    getLength: () => entries.length,
    getGoCalls: () => goCalls,
  };
}

test('Android Back navigates Drawer -> Playing -> Title and Pause -> Drawer -> Playing -> Title', () => {
  const mock = createMockHistory();
  const navigated: NavView[] = [];
  const nav = createBackNavController({
    initialView: 'title',
    onNavigate: (v) => navigated.push(v),
    history: mock.history,
    win: mock.win,
  });

  assert.deepEqual(nav.getStack(), ['title']);

  nav.push('playing');
  nav.push('drawer');
  assert.deepEqual(nav.getStack(), ['title', 'playing', 'drawer']);

  // Back closes drawer -> playing
  mock.pressBack();
  assert.deepEqual(nav.getStack(), ['title', 'playing']);
  assert.equal(navigated.at(-1), 'playing');

  // Back from playing -> title
  mock.pressBack();
  assert.deepEqual(nav.getStack(), ['title']);
  assert.equal(navigated.at(-1), 'title');

  // Nested path: Playing -> Drawer -> Pause
  nav.push('playing');
  nav.push('drawer');
  nav.push('paused');
  mock.pressBack();
  assert.equal(navigated.at(-1), 'drawer');
  mock.pressBack();
  assert.equal(navigated.at(-1), 'playing');
  mock.pressBack();
  assert.equal(navigated.at(-1), 'title');

  nav.cleanup();
});

test('in-app popTo syncs history without firing redundant onNavigate callbacks', () => {
  const mock = createMockHistory();
  const navigated: NavView[] = [];
  const nav = createBackNavController({
    initialView: 'title',
    onNavigate: (v) => navigated.push(v),
    history: mock.history,
    win: mock.win,
  });

  nav.push('playing');
  nav.push('drawer');
  nav.push('paused');

  nav.popTo('title');
  assert.deepEqual(nav.getStack(), ['title']);
  assert.equal(mock.getIndex(), 0);
  assert.equal(mock.getGoCalls(), 1);
  assert.equal(navigated.length, 0, 'in-app navigation should not trigger popstate callback');

  nav.cleanup();
});

test('initialView playing (?autostart=1) still supports Back returning to title', () => {
  const mock = createMockHistory();
  const navigated: NavView[] = [];
  const nav = createBackNavController({
    initialView: 'playing',
    onNavigate: (v) => navigated.push(v),
    history: mock.history,
    win: mock.win,
  });

  assert.deepEqual(nav.getStack(), ['title', 'playing']);
  mock.pressBack();
  assert.deepEqual(nav.getStack(), ['title']);
  assert.deepEqual(navigated, ['title']);

  nav.cleanup();
});

test('pausing while the drawer is still closing keeps Back pointed at the game', () => {
  const mock = createMockHistory({ async: true });
  const navigated: NavView[] = [];
  const nav = createBackNavController({
    initialView: 'title',
    onNavigate: (v) => navigated.push(v),
    history: mock.history,
    win: mock.win,
  });

  nav.push('playing');
  nav.push('drawer');
  nav.popTo('playing');
  nav.push('paused');
  mock.settle();
  assert.deepEqual(nav.getStack(), ['title', 'playing', 'paused']);
  assert.equal(mock.getIndex(), 2);
  assert.deepEqual(navigated, []);

  mock.pressBack();
  assert.deepEqual(navigated, ['playing']);
  nav.cleanup();
});

test('reloading mid-game rewinds history so one Back leaves the title screen', () => {
  const mock = createMockHistory({
    async: true,
    entries: [
      { aeroNavDepth: 0, view: 'title' },
      { aeroNavDepth: 1, view: 'playing' },
      { aeroNavDepth: 2, view: 'drawer' },
    ],
  });
  const navigated: NavView[] = [];
  const nav = createBackNavController({
    initialView: 'title',
    onNavigate: (v) => navigated.push(v),
    history: mock.history,
    win: mock.win,
  });

  nav.push('playing');
  mock.settle();
  assert.equal(mock.getIndex(), 1);
  assert.equal(mock.getLength(), 2);
  assert.deepEqual(navigated, []);
  nav.cleanup();
});
