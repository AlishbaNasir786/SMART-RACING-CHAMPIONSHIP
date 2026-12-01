import type { LabTrace } from './algorithm-lab';

export function traceViewDescription(trace: LabTrace): string {
  if (trace.track) return trace.algorithmId === 'backtracking'
    ? 'Circuit placement: node roles change as assignments are tried and undone.'
    : 'Circuit trace: inspect the active node, explored vertices and selected roads.';
  if (trace.family === 'ranking') return 'Ranking trace: bars show racer order and points. Ties use the full championship comparator shown in the table.';
  if (trace.family === 'resources') return 'Resource trace: inspect item choices and the budget. These JSON items are independent of circuit vertices.';
  if (trace.family === 'events') return 'Queue trace: inspect scheduled times and event status. Circuit effects are available in Event simulation.';
  return trace.algorithmId === 'min-heap' ? 'Heap trace: parent–child links show heap storage order, with the minimum at the root.' : 'Input trace: inspect the recorded data and decisions at each step.';
}

