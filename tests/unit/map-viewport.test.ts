import { describe, expect, it } from 'vitest';
import { mapViewport } from '../../src/ui/components/map/map-viewport';
import { previewTrack } from '../../src/ui/fixtures/preview-track';

describe('map fitting', () => {
  it('centers a distant circuit on its actual geometry and includes its full labels', () => {
    const track = { ...previewTrack, vertices: previewTrack.vertices.map(vertex => ({ ...vertex, x: vertex.x + 10000, y: vertex.y - 20000, label: 'A long fuel station label at the circuit boundary' })) };
    const fitted = mapViewport(track, true, 1);
    expect(fitted.x).toBeGreaterThan(9000);
    expect(fitted.y + fitted.height).toBeLessThan(-18000);
    for (const vertex of track.vertices) {
      const halfWidth = vertex.kind === 'checkpoint' ? 24 : vertex.label.length * 5 + 6;
      expect(vertex.x - halfWidth).toBeGreaterThan(fitted.x);
      expect(vertex.x + halfWidth).toBeLessThan(fitted.x + fitted.width);
      expect(vertex.y + 46).toBeLessThan(fitted.y + fitted.height);
    }
  });
  it('adapts to a narrow viewport and keeps the center stable when zooming', () => {
    const fit = mapViewport(previewTrack, true, 1, 0.75);
    const zoom = mapViewport(previewTrack, true, 1.8, 0.75);
    expect(fit.width / fit.height).toBeCloseTo(0.75);
    expect(zoom.cx).toBe(fit.cx); expect(zoom.cy).toBe(fit.cy);
    expect(zoom.width).toBeCloseTo(fit.width / 1.8);
  });
});
