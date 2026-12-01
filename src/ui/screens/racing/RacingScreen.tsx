import { RaceSession } from './RaceSession';
import { lazy, Suspense } from 'react';
import type { RaceDriver, RaceViewState } from '../../adapters/race-view';
import type { RaceSetupProvider, RaceSetupRequest } from '../../adapters/race-setup';
import type { TrackMapData } from '../../components/map/map-model';
import { demoSetupProvider } from '../../fixtures/demo-setup-provider';
import { CarSelection } from './CarSelection';
import { getCarProfile, type CarId } from '../../../core/cars';
const RaceSetup = lazy(() => import('./RaceSetup').then((module) => ({ default: module.RaceSetup })));

interface RacingScreenProps {
  mode: 'quick' | 'championship';
  onExplore: () => void;
  driver?: RaceDriver | null;
  showLabels?: boolean;
  setupProvider?: RaceSetupProvider;
  onPrepared?: (driver: RaceDriver, request: RaceSetupRequest) => void;
  onExploreCircuit?: (track: TrackMapData) => void;
  onExitPreview?: () => void;
  onViewResults?: () => void;
  onComplete?: (state: RaceViewState) => void;
  onRestart?: () => void;
  canChangeSetup?: boolean;
  onRaceAudioActive?: (active: boolean) => void;
  carId?: CarId;
  onSelectCar?: (id: CarId) => void;
  onChangeCar?: () => void;
}

export function RacingScreen({ mode, onExplore, driver, showLabels = true, setupProvider = demoSetupProvider, onPrepared = () => {}, onExploreCircuit, onExitPreview, onViewResults = () => {}, onComplete, onRestart, canChangeSetup = false, onRaceAudioActive, carId, onSelectCar, onChangeCar }: RacingScreenProps) {
  if (!driver && onSelectCar && !carId) return <CarSelection mode={mode} onConfirm={onSelectCar} />;
  const car = carId ? getCarProfile(carId) : undefined;
  return <>
    <div className="page-heading"><div><p className="eyebrow">RACE CONTROL</p><h1>{mode === 'quick' ? 'Quick Race' : 'Championship'}<span className="heading-dot">.</span></h1><p>Take your line. Time the boost. Race to the flag.</p></div>{driver && (canChangeSetup || driver.kind === 'replay' || driver.kind === 'demo') ? <button className="text-button" onClick={onExitPreview}>{driver.kind === 'demo' ? 'Leave driving demo' : driver.kind === 'replay' ? 'Exit display preview' : 'Change race setup'}</button> : <span className="tag muted-tag">{driver ? 'Engine connected' : 'Driving demo available'}</span>}</div>
    {!driver && car && <div className="selected-car-strip" style={{ borderLeftColor: car.color }}><img src={`/cars/${car.id === 'ferrari-sf24' ? 'ferrari' : car.id === 'mclaren-mcl38' ? 'mclaren' : 'red-bull-racing'}.png`} alt="" /><div><strong>{car.team} {car.model}</strong><small>{Math.round(car.speed * 3.6)} km/h base speed · {car.acceleration} m/s² acceleration</small></div><button className="button secondary" onClick={onChangeCar}>Change car</button></div>}
    {driver ? <RaceSession driver={driver} showLabels={showLabels} onViewResults={onViewResults} onComplete={onComplete} onRestart={onRestart} onRaceAudioActive={onRaceAudioActive} /> : <Suspense fallback={<p className="lab-message" role="status">Loading race setup...</p>}><RaceSetup carId={carId} mode={mode} provider={setupProvider} showLabels={showLabels} onPrepared={onPrepared} onExplore={onExploreCircuit ?? (() => onExplore())} /></Suspense>}
  </>;
}
