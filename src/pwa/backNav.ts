export type NavView = 'title' | 'playing' | 'drawer' | 'paused';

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
  let ignoreNextPop = false;
  let disposed = false;

  if (hist) {
    hist.replaceState({ aeroNavDepth: 0, view: 'title' } satisfies AeroHistoryState, '');
    if (options.initialView !== 'title') {
      stack.push(options.initialView);
      hist.pushState(
        { aeroNavDepth: stack.length - 1, view: options.initialView } satisfies AeroHistoryState,
        ''
      );
    }
  } else if (options.initialView !== 'title') {
    stack.push(options.initialView);
  }

  const push = (view: NavView) => {
    if (disposed) return;
    if (stack[stack.length - 1] === view) return;
    stack.push(view);
    hist?.pushState({ aeroNavDepth: stack.length - 1, view } satisfies AeroHistoryState, '');
  };

  const popTo = (targetView: NavView) => {
    if (disposed) return;
    const targetIdx = stack.lastIndexOf(targetView);
    if (targetIdx === -1) {
      push(targetView);
      return;
    }
    const steps = stack.length - 1 - targetIdx;
    if (steps <= 0) return;

    stack = stack.slice(0, targetIdx + 1);
    if (hist) {
      ignoreNextPop = true;
      hist.go(-steps);
    }
  };

  const onPopState: EventListener = (event) => {
    if (disposed) return;
    if (ignoreNextPop) {
      ignoreNextPop = false;
      return;
    }
    const state = (event as PopStateEvent).state;
    const depth = readAeroDepth(state) ?? 0;
    const clampedDepth = Math.max(0, Math.min(stack.length - 1, depth));
    stack = stack.slice(0, clampedDepth + 1);
    const currentView = stack[stack.length - 1] ?? 'title';
    options.onNavigate(currentView);
  };

  win?.addEventListener('popstate', onPopState);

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
