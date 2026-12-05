import { useCallback, useState } from 'react';
import { App } from './App';
import {
  productionPresetProvider,
  productionChampionshipProvider,
  pythonRaceSetupProvider,
  productionLabAlgorithms,
  initializeBackend,
} from '../adapters';
import '../ui/styles/index.css';
import '../ui/styles/racing-theme.css';

import { useAsyncValue } from '../ui/hooks/useAsyncValue';
export function BackendApp() {
  const [attempt, setAttempt] = useState(0);
  const connect = useCallback(async () => { void attempt; await initializeBackend(); return true; }, [attempt]);
  const status = useAsyncValue(connect);
  if (status.loading) return <main className="panel"><h1>Starting championship...</h1><p>Connecting to the Python engine.</p></main>;
  if (status.error) return <main className="panel" role="alert"><h1>Backend unavailable</h1><p>{status.error}</p><button onClick={() => setAttempt(value => value + 1)}>Retry connection</button></main>;
  return (
    <App
      presetProvider={productionPresetProvider}
      championshipProvider={productionChampionshipProvider}
      raceSetupProvider={pythonRaceSetupProvider}
      labAlgorithms={productionLabAlgorithms}
    />
  );
}
