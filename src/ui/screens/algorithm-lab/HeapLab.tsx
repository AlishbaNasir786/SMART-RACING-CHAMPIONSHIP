import { AlgorithmWorkbench } from './AlgorithmWorkbench';
import { previewTrack } from '../../fixtures/preview-track';
import type { TrackMapData } from '../../components/map/map-model';
export function HeapLab({ showLabels = true, track = previewTrack }: { showLabels?: boolean; track?: TrackMapData }) {
  return <AlgorithmWorkbench track={track} showLabels={showLabels} initialAlgorithm="min-heap" />;
}
