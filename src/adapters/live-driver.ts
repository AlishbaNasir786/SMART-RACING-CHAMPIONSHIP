import { getCarProfile, type CarId } from '../core/cars';
import type { RaceEnginePort } from './python-race';
import type { RaceDriver, RaceViewState, RacerView } from '../ui/adapters/race-view';
import type { TrackMapData } from '../ui/components/map/map-model';
import { formulaPowertrain } from '../ui/adapters/formula-powertrain';
import { racerPaints } from '../ui/styles/palette';
import { toTrackMapData } from './map-data';
export class LiveEngineDriver implements RaceDriver {
  readonly kind = 'live' as const;
  private readonly engine: RaceEnginePort;
  private readonly track: TrackMapData;
  readonly runtime = 'python' as const;
  private readonly gears = new Map<number, number>();
  private readonly paints = new Map<number, string>();

  constructor(engine: RaceEnginePort, track: TrackMapData, private readonly carId?: CarId) {
    this.engine = engine;
    this.track = track;
    const cars = engine.getState().cars;
    const human = cars.find(car => car.isHuman);
    const humanColor = carId ? getCarProfile(carId).color : racerPaints[0];
    if (human) this.paints.set(human.id, humanColor);
    const available = racerPaints.filter(color => color !== humanColor);
    cars.filter(car => !car.isHuman).forEach((car, index) => {
      this.paints.set(car.id, available[index] ?? `hsl(${(index * 137 + 60) % 360} 75% 65%)`);
    });
  }

  start(): void | Promise<void> { return this.engine.start(); }

  step(seconds: number): void | Promise<void> {
    return this.engine.step(seconds);
  }

  restart(): void | Promise<void> {
    this.gears.clear();
    return this.engine.restart();
  }

  activateNitro(): void | Promise<void> {
    const update = this.engine.activateNitro();
    if (update instanceof Promise) return update.then(() => {});
  }

  dispose(): void { this.engine.dispose?.(); }
  chooseRefuel(stationId: number, refuel: boolean): void | Promise<void> {
    return this.engine.chooseRefuel?.(stationId, refuel);
  }

  getState(): RaceViewState {
    const s = this.engine.getState();

    const carViews: RacerView[] = s.cars.map((c) => {
      const idNum = c.id;
      const profile = this.carId ? getCarProfile(c.isHuman ? this.carId : c.strategy === 'shortcut' ? 'mclaren-mcl38' : c.strategy === 'shortest-distance' ? 'ferrari-sf24' : 'redbull-rb20') : undefined;
      const speedKph = c.speed * 3.6;
      const powertrain = formulaPowertrain(speedKph, this.gears.get(c.id) ?? 0, c.braking);
      this.gears.set(c.id, powertrain.gear);
      return {
        id: idNum,
        label: c.isHuman ? `A* (${c.preset})` : c.strategy === 'shortcut' ? 'Dijkstra (Shortcuts)'
          : c.strategy === 'shortest-distance' ? 'Dijkstra (Distance)' : 'Fixed Route',
        plannedEdges: c.status === 'finished' || c.status === 'dnf' ? [] : c.upcomingEdgeIds ?? c.routeEdgeIds.slice(c.routeIndex),
        routeHistory: c.routeHistory,
        routeChanges: c.routeChanges,
        routingLabel: c.strategy === 'main-route' ? 'Fixed main route / Dijkstra detours'
          : c.strategy === 'shortcut' ? 'Shortcut priority / Dijkstra (Speed)'
          : c.strategy === 'shortest-distance' ? 'Dijkstra / shortest distance'
          : `A* / ${c.preset}`,
        color: this.paints.get(idNum) ?? racerPaints[0],
        carModel: profile?.model, secondaryColor: profile?.secondary,
        location: { edge: c.edgeId, progress: c.reverse ? 1 - c.progress : c.progress, reverse: c.reverse },
        isHuman: c.isHuman,
        position: c.position,
        status: c.status,
        statusReason: c.reason,
        fuel: c.fuel,
        fuelCapacity: c.fuelCapacity,
        nitro: c.nitro,
        nitroCapacity: c.nitroCapacity,
        lap: c.completedLaps,
        checkpoint: c.checkpoint,
        speedKph: Math.round(speedKph),
        gear: powertrain.gear,
        rpm: powertrain.rpm,
        braking: c.braking,
        boosting: c.nitroUntil > s.clock,
        refueling: c.status !== 'dnf' && c.status !== 'finished' && c.stoppingUntil > s.clock,
        refuelRemaining: c.status !== 'dnf' && c.status !== 'finished' ? Math.max(0, c.stoppingUntil - s.clock) : 0,
        finishTime: c.finishTime,
      };
    });

    const liveTrack = toTrackMapData(this.track.name, s.vertices, s.edges);
    return {
      phase: s.phase,
      pendingRefuel: s.pendingRefuel,
      countdown: s.countdown,
      clock: s.clock,
      totalLaps: s.totalLaps,
      checkpointCount: s.checkpointCount,
      track: { ...this.track, ...liveTrack,
        roads: liveTrack.roads.map(road => ({ ...road,
          closureProgress: s.roadblocks.find(block => block.edgeId === road.id)?.progress })) },
      cars: s.phase === 'finished' ? carViews.sort((a, b) => a.position - b.position) : carViews,
      events: s.events.map(event => {
        const racer = s.cars.find(car => event.message.startsWith(`${car.name}:`));
        const label = carViews.find(car => car.id === racer?.id)?.label;
        return label && racer ? { ...event, message: label + event.message.slice(racer.name.length) } : event;
      }),
      routeEdges: s.routeEdges,
    };
  }
}
