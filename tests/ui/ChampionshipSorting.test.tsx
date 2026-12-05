// @vitest-environment jsdom
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { ChampionshipDashboard } from '../../src/ui/screens/championship-dashboard/ChampionshipDashboard';
import { productionChampionshipProvider } from '../../src/adapters';

vi.mock('../../src/ui/components/charts/SeriesChart', () => ({ SeriesChart: () => <div /> }));
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

const order = () => within(screen.getByRole('list', { name: 'Sorting order' })).getAllByRole('listitem').map(row => row.querySelector('.sorting-identity strong')?.textContent);

it('animates actual algorithm steps, supports pause, step, speed and replay, and preserves practice mode when switching algorithms', () => {
  vi.useFakeTimers();
  const { unmount } = render(<ChampionshipDashboard provider={productionChampionshipProvider} onRace={() => {}} />);
  fireEvent.click(screen.getByRole('button', { name: 'Try practice racers' }));
  expect(order()).toEqual(['Racer 8', 'Racer 3', 'Racer 6', 'Racer 1', 'Racer 5', 'Racer 7', 'Racer 2', 'Racer 4']);
  fireEvent.change(screen.getByLabelText('Sorting speed'), { target: { value: '2' } });
  fireEvent.click(screen.getByRole('button', { name: 'Play sorting' }));
  act(() => vi.advanceTimersByTime(500));
  expect(screen.getByText('Step 1 / 4')).toBeInTheDocument();
  expect(order()[0]).toBe('Racer 3');
  fireEvent.click(screen.getByRole('button', { name: 'Pause sorting' }));
  const paused = order();
  act(() => vi.advanceTimersByTime(2000));
  expect(order()).toEqual(paused);
  fireEvent.click(screen.getByRole('button', { name: 'Previous step' }));
  expect(order()[0]).toBe('Racer 8');
  fireEvent.click(screen.getByRole('button', { name: 'Next step' }));
  expect(order()[0]).toBe('Racer 3');
  for (const name of ['Quick Sort', 'Heap Sort', 'Merge Sort']) {
    fireEvent.click(screen.getByRole('button', { name, exact: true }));
    expect(order()).toHaveLength(8);
    const timeline = screen.getByLabelText('Sorting timeline');
    fireEvent.change(timeline, { target: { value: timeline.getAttribute('max') } });
    expect(order()).toEqual(['Racer 4', 'Racer 2', 'Racer 7', 'Racer 5', 'Racer 1', 'Racer 6', 'Racer 3', 'Racer 8']);
    expect(screen.getByText('Sorting complete')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Next step' })).toBeDisabled();
  }
  fireEvent.click(screen.getByRole('button', { name: 'Replay sorting' }));
  expect(order()[0]).toBe('Racer 8');
  fireEvent.click(screen.getByRole('button', { name: 'Reset sorting' }));
  expect(order()).toEqual(['Racer 8', 'Racer 3', 'Racer 6', 'Racer 1', 'Racer 5', 'Racer 7', 'Racer 2', 'Racer 4']);
  expect(screen.getByRole('button', { name: 'Play sorting' })).toBeInTheDocument();
  unmount();
  act(() => vi.advanceTimersByTime(5000));
});

it('starts with reversed season ranking and resets playback after scoring updates', () => {
  let notify = () => {};
  const provider = { ...productionChampionshipProvider, subscribe: (listener: () => void) => { notify = listener; return () => {}; } };
  const trace = vi.spyOn(provider, 'getSortingTrace');
  render(<ChampionshipDashboard provider={provider} onRace={() => {}} />);
  expect(trace).toHaveBeenCalledWith('merge');
  expect(order()).toEqual(['Metric Shadow', 'Shortcut Phantom', 'Main Apex', 'You']);
  fireEvent.click(screen.getByRole('button', { name: 'Next step' }));
  const original = provider.getRanking;
  provider.getRanking = method => original(method).map(entry => ({ ...entry, points: entry.racerId === 2 ? 25 : 0 }));
  act(() => notify());
  expect(screen.getByText('Starting order')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Previous step' })).toBeDisabled();
});
