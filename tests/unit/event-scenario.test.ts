import { describe, expect, it } from 'vitest';
import { createEventScenario } from '../../src/ui/fixtures/event-scenario';
import { productionRaceSetupProvider } from '../../src/adapters';
import type { TrackMapData } from '../../src/ui/components/map/map-model';

describe('selected-circuit event sandbox', () => {
  it('uses valid targets and actual costs on each supplied circuit without mutating it', () => {
    const circuits = [...productionRaceSetupProvider.circuits];
    const generated = productionRaceSetupProvider.generateCircuit!(321);
    for (const circuit of [...circuits, generated]) {
      const track = circuit.track, original = structuredClone(track);
      const scenario = createEventScenario(track);
      expect(scenario.snapshot().track.name).toBe(track.name);
      expect(scenario.eventTypeCount).toBe(6);
      for (const { effect } of scenario.schedule) {
        if ('edgeId' in effect) {
          const road = track.roads.find(road => road.id === effect.edgeId);
          expect(road).toBeDefined();
          if (effect.type === 'shortcut') expect(road?.shortcut).toBe(true);
        } else {
          expect(track.vertices.find(vertex => vertex.id === effect.vertexId)?.kind).toBe(effect.type === 'fuel-availability' ? 'fuel' : 'nitro');
        }
      }
      const target = track.roads.find(road => road.id === scenario.targets.oilRoadId)!;
      expect(scenario.snapshot().road?.difficulty).toBe(target.routing?.difficulty ?? 2);
      const batches = scenario.processor.advanceTo(5);
      expect(batches.flatMap(batch => batch.events).every(event => event.outcome === 'applied')).toBe(true);
      expect(scenario.snapshot().track.roads.find(road => road.id === scenario.targets.blockageRoadId)?.status).toBe('blocked');
      expect(scenario.snapshot().stationActive).toBe(false);
      expect(track).toEqual(original);
    }
  });
  it('omits unsupported services and handles a track with no roads', () => {
    const track: TrackMapData = { name: 'One vertex', vertices: [{ id: 99, x: 0, y: 0, label: 'Start', kind: 'start' }], roads: [] };
    const scenario = createEventScenario(track);
    expect(scenario.schedule).toEqual([]);
    expect(scenario.eventTypeCount).toBe(0);
    expect(scenario.snapshot().road).toBeUndefined();
    expect(() => scenario.processor.advanceTo(100)).not.toThrow();
    expect(scenario.snapshot().time).toBe(100);
  });
});
