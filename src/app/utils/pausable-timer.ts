interface PausableTimerBase {
  running: boolean;
  registerCallback(this: void, callback: (this: void) => void): void;
  unregisterCallback(this: void, callback: (this: void) => void): void;
  unregisterAllCallbacks(this: void): void;
}

interface PausableTimerPaused extends PausableTimerBase {
  running: false;
  resume(): void;
}

interface PausableTimerRunning extends PausableTimerBase {
  running: true;
  pause(): void;
}

type PausableTimer = PausableTimerPaused | PausableTimerRunning;

interface CreatePausableTimerOptions {
  getNextDuration(this: void): number;
}

export function createPausableTimer(options: CreatePausableTimerOptions): PausableTimer {
  const { getNextDuration } = options;

  let remainingDurationIfPaused = getNextDuration();
  let nextDeadlineIfRunning = NaN;
  let timeoutIfRunning = NaN;

  const callbacks: (() => void)[] = [];
  const setNextTimeout = () => {
    const duration = remainingDurationIfPaused || getNextDuration();
    remainingDurationIfPaused = NaN;
    timeoutIfRunning = window.setTimeout(() => {
      for (const callback of callbacks) {
        callback();
      }

      setNextTimeout();
    }, duration);
    nextDeadlineIfRunning = Date.now() + duration;
  };
  const resume = () => {
    if (Number.isFinite(nextDeadlineIfRunning)) {
      return;
    }

    setNextTimeout();
  };

  const pause = () => {
    const pausedTime = Date.now();
    if (Number.isFinite(remainingDurationIfPaused)) {
      return;
    }

    clearTimeout(timeoutIfRunning);
    timeoutIfRunning = NaN;
    remainingDurationIfPaused = Math.max(0, nextDeadlineIfRunning - pausedTime);
    nextDeadlineIfRunning = NaN;
  };

  return {
    get running() {
      return Number.isFinite(nextDeadlineIfRunning);
    },
    pause,
    resume,
    registerCallback(callback: (this: void) => void) {
      callbacks.push(callback);
    },
    unregisterCallback(callback: (this: void) => void) {
      const idx = callbacks.indexOf(callback);
      if (idx > -1) {
        callbacks.splice(idx, 1);
      }
    },
    unregisterAllCallbacks() {
      callbacks.splice(0, callbacks.length);
    },
  };
}
