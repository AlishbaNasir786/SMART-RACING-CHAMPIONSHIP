import type { LabStep, LabTrace } from '../../adapters/algorithm-lab';

export function TraceVisualization({ trace, step }: { trace: LabTrace; step: LabStep }) {
  const table = step.table;
  if (trace.algorithmId === 'min-heap' && step.array) {
    const nodes = step.array.slice(0, 63);
    const levels = nodes.length ? Math.floor(Math.log2(nodes.length)) + 1 : 1;
    const width = Math.max(480, 2 ** (levels - 1) * 50), height = levels * 80 + 30;
    const point = (index: number) => {
      const depth = Math.floor(Math.log2(index + 1));
      return { x: width * (index - 2 ** depth + 1.5) / 2 ** depth, y: depth * 80 + 40 };
    };
    return <section className="trace-visual" aria-label="Heap visualization"><h3>Heap tree</h3><p>The array index determines each parent and its two children.</p>
      {nodes.length ? <div className="trace-heap-scroll"><svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="group" aria-label="Heap tree">
        {nodes.slice(1).map((_, offset) => { const index = offset + 1, a = point(Math.floor((index - 1) / 2)), b = point(index); return <line key={index} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="#777784" strokeWidth="2" />; })}
        {nodes.map((item, index) => { const { x, y } = point(index); return <g key={index} role="img" aria-label={`Index ${index}, value ${item.value}`}><circle cx={x} cy={y} r="22" fill={item.active ? '#6e2933' : '#30303b'} stroke={item.active ? '#ff8996' : '#aaaabc'} /><text x={x} y={y + 4} textAnchor="middle" fill="#fff" fontSize="12">{item.value}</text><text x={x} y={y + 36} textAnchor="middle" fill="#bcbcca" fontSize="10">[{index}]</text></g>; })}
      </svg></div> : <p>Empty heap.</p>}
      {step.array.length > 63 && <p>Showing the first 63 nodes; the full array is below.</p>}
      <div className="trace-array" role="group" aria-label="Algorithm array state">{step.array.map((item, index) => <div key={index} className={item.active ? 'active-array-item' : ''}><small>[{index}]</small><strong>{item.value}</strong></div>)}</div>
    </section>;
  }
  if (trace.family === 'ranking') {
    const id = table?.columns.indexOf('ID') ?? -1, points = table?.columns.indexOf('Points') ?? -1;
    const entries = (step.array ?? (id >= 0 && points >= 0 ? table!.rows.map(row => ({ label: String(row[id]), value: Number(row[points]) })) : [])).filter(item => Number.isFinite(item.value));
    const max = Math.max(1, ...entries.map(item => Math.abs(item.value)));
    return <section className="trace-visual" aria-label="Ranking visualization"><h3>{trace.algorithmId === 'top-k' ? 'Top-k candidates' : 'Racer order'}</h3><ol className="trace-ranking" aria-label="Ranking order">{entries.map((item, index) => <li key={index}><span>{index + 1}. Racer {item.label}</span><div><i style={{ width: `${Math.max(1, Math.abs(item.value) / max * 100)}%` }} /></div><strong>{item.value} pts</strong></li>)}</ol>{!entries.length && <p>No racers in this snapshot.</p>}</section>;
  }
  if (trace.family === 'resources' && table) {
    if (table.columns[0] === 'Budget') {
      const max = Math.max(1, ...table.rows.map(row => Number(row[1])));
      return <section className="trace-visual" aria-label="DP budget visualization"><h3>Best benefit by budget</h3><p>Completed row {step.counters.itemsConsidered}. Each cell shows the best benefit at that budget.</p><div className="trace-dp-grid">{table.rows.map((row, index) => <div key={index} style={{ backgroundColor: `rgba(239,51,64,${0.1 + Number(row[1]) / max * 0.65})` }} title={`Budget ${row[0]}: best benefit ${row[1]}`}><small>B {row[0]}</small><strong>{row[1]}</strong></div>)}</div></section>;
    }
    if (!['ID', 'Cost', 'Benefit'].every(column => table.columns.includes(column))) return null;
    const cost = Number(step.state?.totalCost ?? step.state?.cost ?? 0), budget = Number(trace.inputs.budget);
    return <section className="trace-visual" aria-label="Resource choices"><h3>Item selection</h3>{Number.isFinite(budget) && budget > 0 && <><label>Budget used: {cost} / {budget}<meter min={0} max={budget} value={Math.max(0, Math.min(budget, cost))} /></label></>}
      <div className="trace-resource-cards">{table.rows.map((row, index) => {
        const status = String(row[3] ?? 'Candidate'), chosen = status === 'Yes' || status === 'Selected', decision = table.columns[3] === 'Selected' || table.columns[3] === 'Decision';
        return <article key={index} className={chosen ? 'selected-resource' : ''}><strong>{row[0]}</strong><span>Cost {row[1]} · benefit {row[2]}</span><b>{decision ? status : 'Candidate'}</b></article>;
      })}</div></section>;
  }
  if (trace.family === 'events' && table) {
    const maxTime = Math.max(1, ...table.rows.map(row => Number(row[1])));
    return <section className="trace-visual" aria-label="Event timeline"><h3>Event timeline</h3><p>Time increases from left to right. Events at the same time use priority, then insertion sequence.</p><ol className="trace-event-timeline">{table.rows.map((row, index) => <li key={index} className={`event-${row[4]}`}><span>{row[0]}<small>Priority {row[2]} · sequence {row[3]}</small></span><div><i style={{ left: `${Number(row[1]) / maxTime * 90}%` }} /></div><time>{row[1]}s</time><b>{row[4]}</b></li>)}</ol>{!table.rows.length && <p>No scheduled events.</p>}</section>;
  }
  if (step.array) return <div className="trace-array" role="group" aria-label="Algorithm array state">{step.array.map((item, index) => <div key={index}><small>{item.label}</small><strong>{item.value}</strong></div>)}</div>;
  return null;
}
