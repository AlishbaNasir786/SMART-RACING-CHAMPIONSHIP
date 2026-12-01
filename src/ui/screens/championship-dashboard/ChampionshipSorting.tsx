import { useEffect, useMemo, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import type { ChampionshipProvider, RankingMethod } from '../../adapters/championship-view';
import { championshipSortingTrace, sortingPracticeRacers } from '../../adapters/championship-sorting';
import './championship-sorting.css';

const descriptions: Record<RankingMethod, string> = {
  merge: 'Merge Sort combines sorted groups into larger groups until the whole standings list is ordered.',
  quick: 'Quick Sort chooses a pivot and partitions racers into better, equal and worse groups, then sorts the remaining groups.',
  heap: 'Heap Sort builds a heap with the worst racer at its root, then places that racer at the end and rebuilds the remaining heap.',
};
const names: Record<RankingMethod, string> = { merge: 'Merge Sort', quick: 'Quick Sort', heap: 'Heap Sort' };

export function ChampionshipSorting({ source, method, onMethodChange, practice, onPracticeChange }: {
  source: ChampionshipProvider; method: RankingMethod; onMethodChange: (method: RankingMethod) => void;
  practice: boolean; onPracticeChange: (practice: boolean) => void;
}) {
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const reducedMotion = useReducedMotion();
  const reading = useMemo(() => {
    try {
      const trace = practice ? championshipSortingTrace(sortingPracticeRacers, method) : source.getSortingTrace?.(method);
      return { trace, error: trace ? '' : 'Sorting steps are unavailable from this standings provider.' };
    } catch (error) {
      return { trace: undefined, error: error instanceof Error ? error.message : 'Sorting steps are unavailable.' };
    }
  }, [source, method, practice]);
  const last = Math.max(0, (reading.trace?.frames.length ?? 1) - 1);
  const frame = reading.trace?.frames[Math.min(index, last)];

  useEffect(() => {
    if (!playing || index >= last) return;
    const timer = window.setTimeout(() => {
      setIndex(index + 1);
      if (index + 1 >= last) setPlaying(false);
    }, 1000 / speed);
    return () => window.clearTimeout(timer);
  }, [playing, index, last, speed]);

  const move = (next: number) => { setPlaying(false); setIndex(Math.max(0, Math.min(last, next))); };
  const maxPoints = Math.max(1, ...frame?.entries.map(entry => entry.points) ?? []);

  return <section className="panel championship-sorting" aria-label="Live championship sorting">
    <div className="panel-heading"><div><p className="eyebrow">WATCH THE ALGORITHM</p><h2>Live sorting</h2><p>{descriptions[method]}</p></div><span className="tag muted-tag">{practice ? 'Practice racers' : 'Season standings'}</span></div>
    <div className="sorting-toolbar">
      <div className="sorting-methods" role="group" aria-label="Sorting algorithm">{(['merge', 'quick', 'heap'] as const).map(value => <button key={value} className="button secondary" aria-pressed={method === value} onClick={() => onMethodChange(value)}>{names[value]}</button>)}</div>
      <button className="text-button" onClick={() => { setPlaying(false); setIndex(0); onPracticeChange(!practice); }}>{practice ? 'Use season standings' : 'Try practice racers'}</button>
    </div>
    <p className="sorting-context">{practice ? 'Eight example racers with mixed points and ties. This demonstration does not change your championship.' : 'Actual season totals, starting in racer registration order. New championship results reset this view.'} These are recorded algorithm operations played at a readable speed.</p>
    {!practice && frame?.entries.length !== 0 && frame?.entries.every(entry => entry.points === 0) && <p className="sorting-context">All points are zero so far. Racer ID decides the order. Try practice racers to see more movement.</p>}
    {reading.error ? <p className="sorting-context" role="status">{reading.error}</p> : frame && <>
      <div className="sorting-status" role="status"><strong>{frame.phase}</strong><span>Step {index} / {last}</span><span>{frame.comparisons} comparisons</span></div>
      <p className="sorting-legend">Highlighted racers changed places in this step. Bar length shows points; ties also use wins, position sum, best lap, then racer ID.</p>
      {frame.entries.length === 0 ? <p className="sorting-context">No racers to sort yet. Try the practice racers.</p> : <ol className="sorting-racers" aria-label="Sorting order">
        {frame.entries.map((entry, position) => <motion.li layout={reducedMotion ? false : 'position'} transition={{ duration: 0.3 / speed }} key={entry.racerId} className={frame.activeIds.includes(entry.racerId) ? 'sorting-racer moved' : 'sorting-racer'}>
          <span className="sorting-place">{position + 1}</span><div className="sorting-identity"><strong><span className="racer-swatch" style={{ background: entry.color }} />{entry.name}</strong><small>{entry.wins} wins · position sum {entry.sumOfPositions} · best lap {entry.fastestLap === null ? '—' : `${entry.fastestLap}s`} · ID {entry.racerId}</small></div>
          <div className="sorting-bar" aria-hidden="true"><i style={{ width: `${entry.points / maxPoints * 100}%`, background: entry.color }} /></div><strong className="sorting-points">{entry.points} pts</strong>
        </motion.li>)}
      </ol>}
      <div className="sorting-controls">
        <button className="button primary" disabled={!last} onClick={() => { if (playing) setPlaying(false); else { if (index === last) setIndex(0); setPlaying(true); } }}>{playing ? 'Pause sorting' : index === last ? 'Replay sorting' : 'Play sorting'}</button>
        <button className="button secondary" disabled={index === 0} onClick={() => move(index - 1)}>Previous step</button>
        <button className="button secondary" disabled={index === last} onClick={() => move(index + 1)}>Next step</button>
        <button className="text-button" disabled={index === 0 && !playing} onClick={() => move(0)}>Reset sorting</button>
        <label>Sorting speed<select value={speed} onChange={event => setSpeed(Number(event.target.value))}><option value={0.5}>0.5×</option><option value={1}>1×</option><option value={2}>2×</option></select></label>
      </div>
      <label className="sorting-timeline">Sorting timeline<input type="range" min={0} max={last} value={index} disabled={!last} onChange={event => move(Number(event.target.value))} /></label>
    </>}
  </section>;
}
