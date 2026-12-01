import { describe, expect, it } from 'vitest';
import { layoutMapWatermarks } from '../../src/ui/components/map/map-watermarks';
import { mapViewport } from '../../src/ui/components/map/map-viewport';
import type { TrackMapData } from '../../src/ui/components/map/map-model';

describe('readable map watermarks', () => {
  it('places markers clear of intersecting tracks and includes them in the fitted view', () => {
    const track: TrackMapData = { name: 'Crossing', vertices: [
      { id: 0, x: 0, y: 0, kind: 'start', label: 'Start' },
      { id: 1, x: 240, y: 0, kind: 'checkpoint', checkpointOrder: 1, label: 'Checkpoint 1' },
      { id: 100, x: 0, y: 240, kind: 'intersection', label: 'Junction 100' },
    ], roads: [
      { id: 'horizontal', from: 0, to: 1, status: 'open' },
      { id: 'vertical', from: 0, to: 100, status: 'open' },
    ] };
    const markers = layoutMapWatermarks(track);
    const view = mapViewport(track, true, 1);
    expect(markers.map(marker => marker.text)).toEqual(['START', 'CP1', 'J100']);
    for (const { box } of markers) {
      expect(box.right < -30 || box.left > 270 || box.bottom < -30 || box.top > 30).toBe(true);
      expect(box.right < -30 || box.left > 30 || box.bottom < -30 || box.top > 270).toBe(true);
      expect(box.left).toBeGreaterThan(view.x);
      expect(box.right).toBeLessThan(view.x + view.width);
      expect(box.top).toBeGreaterThan(view.y);
      expect(box.bottom).toBeLessThan(view.y + view.height);
    }
  });
});
