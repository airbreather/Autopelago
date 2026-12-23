import { expect, test, vi } from 'vitest';
import { createPausableTimer } from './pausable-timer';

vi.useFakeTimers();

test('typical usage', () => {
  const timer = createPausableTimer({
    getNextDuration: vi.fn()
      .mockImplementationOnce(() => 5)
      .mockImplementationOnce(() => 10),
  });
  expect(timer.running).toBeFalsy();
  const callback = vi.fn();
  timer.registerCallback(callback);
  vi.advanceTimersByTime(8675309);
  expect(callback).not.toHaveBeenCalled();
  if (!timer.running) {
    timer.resume();
  }
  expect(callback).not.toHaveBeenCalled();
  vi.advanceTimersByTime(4);
  expect(callback).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1);
  expect(callback).toHaveBeenCalled();
  callback.mockReset();
  vi.advanceTimersByTime(9);
  expect(callback).not.toHaveBeenCalled();
  if (timer.running) {
    timer.pause();
  }
  vi.advanceTimersByTime(9001);
  expect(callback).not.toHaveBeenCalled();
  if (!timer.running) {
    timer.resume();
  }
  expect(callback).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1);
  expect(callback).toHaveBeenCalled();
});

test('multiple callbacks', () => {
  const timer = createPausableTimer({ getNextDuration: () => 1 });
  const callback = vi.fn();
  timer.registerCallback(callback);
  timer.registerCallback(callback);
  if (!timer.running) {
    timer.resume();
  }
  vi.advanceTimersByTime(1);
  expect(callback).callCount(2); // it's registered twice so it gets called twice
  callback.mockReset();
  timer.registerCallback(callback);
  vi.advanceTimersByTime(1);
  expect(callback).callCount(3); // thrice!
  callback.mockReset();
  timer.unregisterCallback(callback);
  vi.advanceTimersByTime(1);
  expect(callback).callCount(2); // back to twice
  callback.mockReset();
  timer.unregisterAllCallbacks();
  vi.advanceTimersByTime(1);
  expect(callback).not.toHaveBeenCalled();
});
