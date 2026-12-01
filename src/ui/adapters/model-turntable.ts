import type { ModelViewerApi } from './sketchfab-viewer';

/** Orbit around Sketchfab's vertical Z axis, one revolution every 24 seconds.
 * Read the current camera so zoom/pan still work. Only one API update can be
 * pending; hidden/unmounted viewers cancel the loop and ignore late replies. */
export function startModelTurntable(api: ModelViewerApi): () => void {
  let stopped = false;
  let pending = false;
  let previous = performance.now();
  let frameId = 0;
  const frame = (now: number) => {
    if (stopped) return;
    frameId = requestAnimationFrame(frame);
    if (pending || now - previous < 1000 / 30) return;
    const angle = Math.min(now - previous, 100) * 2 * Math.PI / 24000;
    previous = now;
    pending = true;
    api.getCameraLookAt((error, camera) => {
      if (stopped) return;
      if (error) { pending = false; return; }
      const [x, y, z] = camera.position;
      const [tx, ty] = camera.target;
      const dx = x - tx, dy = y - ty;
      api.setCameraLookAt([
        tx + dx * Math.cos(angle) - dy * Math.sin(angle),
        ty + dx * Math.sin(angle) + dy * Math.cos(angle),
        z,
      ], camera.target, 0, () => { pending = false; });
    });
  };
  frameId = requestAnimationFrame(frame);
  return () => { stopped = true; cancelAnimationFrame(frameId); };
}
