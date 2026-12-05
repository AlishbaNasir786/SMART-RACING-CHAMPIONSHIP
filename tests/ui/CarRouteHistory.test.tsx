// @vitest-environment jsdom
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { productionRaceSetupProvider } from '../../src/adapters';
import { CarRouteHistory } from '../../src/ui/components/racing/CarRouteHistory';

const makeDriver = async (eventsEnabled = false) => productionRaceSetupProvider.createRace({ resourcePlanId: 'dp',
  circuitId: 'circuit-route-divide', mode: 'quick', laps: 2, initialNitro: 3, eventsEnabled,
});

describe('per-car route evidence', () => {
  it('shows all four cars without claiming a planned road has already been travelled', async () => {
    const driver = await makeDriver();
    const { rerender } = render(<CarRouteHistory state={driver.getState()} />);
    expect(screen.getAllByRole('article')).toHaveLength(4);
    expect(screen.getAllByText('Has not left the start.')).toHaveLength(4);
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
    await driver.start(); await driver.step(4);
    rerender(<CarRouteHistory state={driver.getState()} />);
    for (const car of driver.getState().cars) {
      const card = within(screen.getByRole('article', { name: `${car.label} route history` }));
      const travelled = card.getByLabelText('Path taken');
      expect(travelled).toHaveTextContent('Lap 1: Start / Finish → Checkpoint 1 (in progress)');
      expect(card.queryByRole('list')).not.toBeInTheDocument();
    }
  });

  it('retains blockage details and actual detour movements after a road reopens, then clears on restart', async () => {
    const random = vi.spyOn(Math, 'random').mockReturnValue(42 / 0x100000000);
    try {
      const driver = await makeDriver(true);
      await driver.start();
      while (driver.getState().clock < 65) {
        await driver.step(5);
        const pending = driver.getState().pendingRefuel;
        if (pending) await driver.chooseRefuel?.(pending.stationId, pending.eligible);
      }
      const state = driver.getState();
      const car = state.cars.find(car => car.routeChanges?.length)!;
      expect(car).toBeDefined();
      const { rerender } = render(<CarRouteHistory state={state} />);
      const card = within(screen.getByRole('article', { name: `${car.label} route history` }));
      expect(card.getByLabelText('Alternative 1 taken')).toHaveTextContent('→');
      expect(card.getByText('Original')).toBeInTheDocument();
      expect(card.getByText('Planned detour')).toBeInTheDocument();
      expect(card.getByText(/Blocked:/)).toHaveTextContent(car.routeChanges![0].blockedEdges[0]);
      expect(card.getByLabelText('Path taken')).toHaveTextContent('↩');
      expect(card.queryByRole('list')).not.toBeInTheDocument();
      await driver.restart();
      rerender(<CarRouteHistory state={driver.getState()} />);
      expect(screen.queryByLabelText(/Alternative \d+ taken/)).not.toBeInTheDocument();
      expect(screen.getAllByText('Has not left the start.')).toHaveLength(4);
    } finally { random.mockRestore(); }
  });
});
