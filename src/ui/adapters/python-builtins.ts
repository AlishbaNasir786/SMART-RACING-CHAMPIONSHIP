/** UI field definitions. Execution always goes to the Python API. */
import catalogue from '../../data/lab-catalogue.json';
import type { LabAlgorithm } from './algorithm-lab';
import { pythonLabAlgorithm } from './python-lab';
export const builtinLabAlgorithms: readonly LabAlgorithm[] = (catalogue as unknown as LabAlgorithm[])
  .filter(algorithm => ['bfs', 'dfs', 'min-heap', 'event-queue'].includes(algorithm.id)).map(pythonLabAlgorithm);
