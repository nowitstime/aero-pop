import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createBackNavController,
  type HistoryLike,
  type NavView,
  type PopStateWindowLike,
} from './backNav';

function createMockHistory() {
  const entries: unknown[] = [null];
  let idx = 0;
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
      const target = Math.max(0, Math.min(entries.length - 1, idx + delta));
      if (target === idx) return;
      idx = target;
      popHandler?.({ type: 'popstate', state: entries[idx] } as unknown as Event);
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
