export type NavView = 'title' | 'playing' | 'drawer' | 'paused' | 'thanks';

export interface HistoryLike {
  state: unknown;
  replaceState: (data: unknown, unused: string, url?: string | URL | null) => void;
  pushState: (data: unknown, unused: string, url?: string | URL | null) => void;
  go: (delta?: number) => void;
}

export interface PopStateWindowLike {
  addEventListener: (type: string, listener: EventListener) => void;
  removeEventListener: (type: string, listener: EventListener) => void;
}

export interface BackNavOptions {
  initialView: NavView;
  onNavigate: (view: NavView) => void;
  history?: HistoryLike | null;
  win?: PopStateWindowLike | null;
}

export interface BackNavController {
  getStack: () => NavView[];
  push: (view: NavView) => void;
  popTo: (targetView: NavView) => void;
  cleanup: () => void;
}

interface AeroHistoryState {
  aeroNavDepth: number;
  view: NavView;
}

function readAeroDepth(state: unknown): number | null {
  if (!state || typeof state !== 'object') return null;
  const depth = (state as Partial<AeroHistoryState>).aeroNavDepth;
  return typeof depth === 'number' && Number.isInteger(depth) && depth >= 0 ? depth : null;
}

export function createBackNavController(options: BackNavOptions): BackNavController {
  const hist =
    options.history !== undefined
      ? options.history
      : typeof window !== 'undefined'
        ? window.history
        : null;
  const win =
    options.win !== undefined
      ? options.win
      : typeof window !== 'undefined'
        ? window
        : null;

  // Logical navigation stack rooted at 'title' so pressing Android Back always steps back cleanly
  let stack: NavView[] = ['title'];
  if (options.initialView !== 'title') stack.push(options.initialView);

  // What the browser history really holds. history.go() finishes later, so the two can differ
  // briefly; syncHistory() brings history back in line with the stack one traversal at a time.
  // A null entry is left over from before a reload and always gets rewound.
  let entries: (NavView | null)[] = ['title'];
  let traversing = false;
  let disposed = false;

  const syncHistory = () => {
    if (!hist || disposed || traversing) return;
    let shared = 1;
    while (
      shared < stack.length &&
      shared < entries.length &&
      stack[shared] === entries[shared]
    ) {
      shared += 1;
    }
    const extra = entries.length - shared;
    if (extra > 0) {
      traversing = true;
      hist.go(-extra);
      return;
    }
    for (let i = shared; i < stack.length; i++) {
      entries.push(stack[i]);
      hist.pushState({ aeroNavDepth: i, view: stack[i] } satisfies AeroHistoryState, '');
    }
  };

  const push = (view: NavView) => {
    if (disposed) return;
    if (stack[stack.length - 1] === view) return;
    stack.push(view);
    syncHistory();
  };

  const popTo = (targetView: NavView) => {
    if (disposed) return;
    const targetIdx = stack.lastIndexOf(targetView);
    if (targetIdx === -1) {
      push(targetView);
      return;
    }
    stack = stack.slice(0, targetIdx + 1);
    syncHistory();
  };

  const onPopState: EventListener = (event) => {
    if (disposed) return;
    const depth = readAeroDepth((event as PopStateEvent).state) ?? 0;
    const wentForward = depth >= entries.length;
    while (entries.length <= depth) entries.push(null);
    entries = entries.slice(0, depth + 1);

    if (traversing || wentForward) {
      // Our own rewind finished, or Forward reopened a closed view: keep the current view
      traversing = false;
      syncHistory();
      return;
    }

    stack = stack.slice(0, Math.min(stack.length, depth + 1));
    options.onNavigate(stack[stack.length - 1] ?? 'title');
  };

  win?.addEventListener('popstate', onPopState);

  if (hist) {
    // After a mid-game reload the page sits on a deeper entry; rewind so one Back exits the title
    const depthBeforeReload = readAeroDepth(hist.state) ?? 0;
    if (depthBeforeReload === 0) {
      hist.replaceState({ aeroNavDepth: 0, view: 'title' } satisfies AeroHistoryState, '');
    }
    for (let i = 0; i < depthBeforeReload; i++) entries.push(null);
    syncHistory();
  }

  return {
    getStack: () => [...stack],
    push,
    popTo,
    cleanup: () => {
      disposed = true;
      win?.removeEventListener('popstate', onPopState);
    },
  };
}
