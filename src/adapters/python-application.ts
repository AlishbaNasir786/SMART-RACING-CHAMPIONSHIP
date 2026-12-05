/** Presentation adapters for authoritative Python application services. */
import bootstrap from '../data/bootstrap.json';
import catalogue from '../data/lab-catalogue.json';
import { backendRequest } from './backend';
import { PythonRaceEngine } from './python-race';
import { LiveEngineDriver } from './live-driver';
import type { RaceReply } from '../shared/race-contracts';
import type { LabAlgorithm } from '../ui/adapters/algorithm-lab';
import { pythonLabAlgorithm } from '../ui/adapters/python-lab';
import type { ChampionshipProvider, ChampionshipSortingTrace, StandingView, ResultView, RankingMethod } from '../ui/adapters/championship-view';
import type { RaceSetupProvider, CircuitChoice, ResourceAdvice } from '../ui/adapters/race-setup';
import type { PresetProvider, PresetRouteView } from '../ui/adapters/preset-view';
import { mapDataToCoreGraph } from '../ui/adapters/core-track';
interface SeasonSnapshot {
  complete: boolean; nextCircuitId: string | null;
  races: { id: string; name: string; results: ResultView[] }[];
  rankings: Record<RankingMethod, StandingView[]>; traces: Record<RankingMethod, ChampionshipSortingTrace>;
  practiceTraces: Record<RankingMethod, ChampionshipSortingTrace>; topK: Record<string, StandingView[]>;
  pointsHistory: { race: string; [series: string]: number | string }[];
}
interface Bootstrap { circuits: CircuitChoice[]; championship: SeasonSnapshot }
// Generated initial display snapshot; never an algorithm fallback.
let cached = bootstrap as unknown as Bootstrap;
const listeners = new Set<() => void>();
function updateSeason(value: unknown) { cached = { ...cached, championship: value as SeasonSnapshot }; for (const listener of listeners) listener(); }
export async function initializeBackend(signal?: AbortSignal): Promise<void> {
  cached = await backendRequest<Bootstrap>({ action: 'bootstrap' }, signal);
  for (const listener of listeners) listener();
}
export const productionPresetProvider: PresetProvider = {
  compare({ source, target, track }) { return backendRequest<PresetRouteView[]>({ action: 'compare', source, target, ...mapDataToCoreGraph(track) }); },
};
export const productionChampionshipProvider: ChampionshipProvider = {
  kind: 'live', humanRacerId: 1,
  get complete() { return cached.championship.complete; }, get races() { return cached.championship.races; },
  get pointsHistory() { return cached.championship.pointsHistory; },
  getRanking: method => cached.championship.rankings[method], getSortingTrace: method => cached.championship.traces[method],
  getPracticeSortingTrace: method => cached.championship.practiceTraces[method],
  getTopK: k => cached.championship.topK[String(Math.max(0, Math.min(cached.championship.rankings.merge.length, Math.floor(k))))] ?? [],
  async reset() { updateSeason(await backendRequest({ action: 'reset-season' })); },
  subscribe(listener) { listeners.add(listener); return () => { listeners.delete(listener); }; },
};
export const pythonRaceSetupProvider: RaceSetupProvider = {
  get circuits() { return cached.circuits; }, defaultQuickCircuitId: 'circuit-route-divide',
  get championshipCircuitId() { return cached.championship.nextCircuitId ?? undefined; },
  get championshipComplete() { return cached.championship.complete; },
  async generateCircuit(seed) {
    const circuit = await backendRequest<CircuitChoice>({ action: 'generate', seed });
    cached = { ...cached, circuits: [...cached.circuits.filter(item => item.id !== circuit.id), circuit] }; return circuit;
  },
  getRecommendations(request) { return backendRequest<ResourceAdvice>({ action: 'advice', request }); },
  async createRace(request, signal) {
    const reply = await backendRequest<RaceReply>({ action: 'prepare', request }, signal);
    const circuit = cached.circuits.find(item => item.id === request.circuitId);
    if (!circuit) throw new Error('The prepared circuit is not in the current catalogue.');
    return new LiveEngineDriver(PythonRaceEngine.fromReply(reply, updateSeason), circuit.track, request.carId);
  },
};
export const productionRaceSetupProvider = pythonRaceSetupProvider;
export const productionLabAlgorithms: readonly LabAlgorithm[] = (catalogue as unknown as LabAlgorithm[])
  .filter(algorithm => !['bfs', 'dfs', 'min-heap', 'event-queue'].includes(algorithm.id)).map(pythonLabAlgorithm);
