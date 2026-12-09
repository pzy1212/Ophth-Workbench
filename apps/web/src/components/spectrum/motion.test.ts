import { afterEach, expect, it, vi } from "vitest";

import { tween } from "./motion";

afterEach(() => vi.unstubAllGlobals());

it.each([60, 120])("advances on every %i Hz frame with the same elapsed duration", (hz) => {
  const frames: FrameRequestCallback[] = [];
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => frames.push(callback));
  const update = vi.fn();
  const done = vi.fn();
  const duration = 100;
  const frameCount = duration * hz / 1000;

  tween({ duration, update, done });
  for (let frame = 0; frame <= frameCount; frame += 1) {
    const tick = frames.shift();
    expect(tick).toBeDefined();
    tick!(frame * duration / frameCount);
  }

  expect(update).toHaveBeenCalledTimes(frameCount + 1);
  expect(update).toHaveBeenNthCalledWith(frameCount / 2 + 1, 0.5, 0.5);
  expect(update).toHaveBeenLastCalledWith(1, 1);
  expect(done).toHaveBeenCalledOnce();
  expect(frames).toHaveLength(0);
});
