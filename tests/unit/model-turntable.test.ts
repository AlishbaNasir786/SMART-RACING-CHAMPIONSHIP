import { afterEach, describe, expect, it, vi } from 'vitest';
import { startModelTurntable } from '../../src/ui/adapters/model-turntable';
import type { ModelCamera, ModelViewerApi } from '../../src/ui/adapters/sketchfab-viewer';

afterEach(() => vi.unstubAllGlobals());

function fixture() {
  let callback: FrameRequestCallback = () => {};
  const cancel = vi.fn();
  vi.stubGlobal('requestAnimationFrame', vi.fn((next: FrameRequestCallback) => { callback = next; return 1; }));
  vi.stubGlobal('cancelAnimationFrame', cancel);
  let camera: ModelCamera = { position: [12, 3, 7], target: [2, 3, 1] };
  const getCameraLookAt = vi.fn((done: (error: unknown, value: ModelCamera) => void) => done(null, camera));
  const setCameraLookAt = vi.fn((position: number[], target: number[], _: number, done?: () => void) => { camera = { position, target }; done?.(); });
  const api = { getCameraLookAt, setCameraLookAt } as unknown as ModelViewerApi;
  const started = performance.now();
  return { api, cancel, getCameraLookAt, setCameraLookAt, tick: (ms: number) => callback(started + ms), camera: () => camera };
}

describe('3D car turntable', () => {
  it('moves horizontally through a full revolution, keeping camera height, radius and target', () => {
    const view = fixture();
    const stop = startModelTurntable(view.api);
    for (let step = 1; step <= 120; step++) view.tick(step * 50);
    expect(view.camera().position[0]).toBeCloseTo(2, 1);
    expect(view.camera().position[1]).toBeCloseTo(13, 1);
    expect(view.camera().position[2]).toBe(7);
    expect(view.camera().target).toEqual([2, 3, 1]);
    for (let step = 121; step <= 480; step++) view.tick(step * 50);
    expect(view.camera().position[0]).toBeCloseTo(12, 1);
    expect(view.camera().position[1]).toBeCloseTo(3, 1);
    const calls = view.setCameraLookAt.mock.calls.length;
    stop(); view.tick(24050);
    expect(view.setCameraLookAt).toHaveBeenCalledTimes(calls);
    expect(view.cancel).toHaveBeenCalled();
  });

  it('ignores late camera replies after the viewer is hidden or unmounted', () => {
    const view = fixture();
    let reply: ((error: unknown, value: ModelCamera) => void) | undefined;
    view.getCameraLookAt.mockImplementation(done => { reply = done; });
    const stop = startModelTurntable(view.api);
    view.tick(50); view.tick(100);
    expect(view.getCameraLookAt).toHaveBeenCalledOnce();
    stop(); reply?.(null, { position: [10, 0, 4], target: [0, 0, 0] });
    expect(view.setCameraLookAt).not.toHaveBeenCalled();
  });
});
