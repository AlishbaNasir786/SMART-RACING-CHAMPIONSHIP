import type { RaceViewState, RacerView } from '../../adapters/race-view';

/** Draw supplied engine plans; parallel colored strokes keep shared roads visible. */
export function drawRouteOverlay(ctx: CanvasRenderingContext2D, state: RaceViewState, focusId: number, mini = false) {
  const vertices = new Map(state.track.vertices.map(vertex => [vertex.id, vertex]));
  const cars = [...state.cars].sort((a, b) => a.id - b.id);
  const activePlans = cars.filter(car => car.status !== 'finished' && car.status !== 'dnf')
    .map(car => new Set(car.plannedEdges?.map(id => id.replace(/~rev$/, ''))));
  ctx.save();
  cars.forEach((car: RacerView, index) => {
    if (car.status === 'finished' || car.status === 'dnf') return;
    const edges = new Set(car.plannedEdges?.map(id => id.replace(/~rev$/, '')));
    ctx.strokeStyle = car.color;
    ctx.globalAlpha = mini || car.id === focusId ? 1 : 0.7;
    ctx.lineWidth = mini ? 5 : car.id === focusId ? 3.5 : 2.5;
    ctx.setLineDash(car.id === focusId || mini ? [] : [8, 5]);
    for (const road of state.track.roads) {
      if (!edges.has(road.id)) continue;
      // Leave shared roads neutral so alternative routes stand out.
      if (activePlans.length > 1 && activePlans.every(plan => plan.has(road.id))) continue;
      const a = vertices.get(road.from), b = vertices.get(road.to);
      if (!a || !b) continue;
      const angle = Math.atan2(b.y - a.y, b.x - a.x);
      const offset = (index - (cars.length - 1) / 2) * (mini ? 5 : 4);
      const dx = -Math.sin(angle) * offset, dy = Math.cos(angle) * offset;
      ctx.beginPath(); ctx.moveTo(a.x + dx, a.y + dy); ctx.lineTo(b.x + dx, b.y + dy); ctx.stroke();
    }
  });
  ctx.restore();
}
