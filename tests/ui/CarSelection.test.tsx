// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { CarSelection } from '../../src/ui/screens/racing/CarSelection';
import { App } from '../../src/app/App';
import { demoSetupProvider } from '../../src/ui/fixtures/demo-setup-provider';

const viewerMocks = vi.hoisted(() => ({
  init: vi.fn(),
  setBackground: vi.fn((_: unknown, done?: () => void) => done?.()),
  setCameraLookAt: vi.fn(), start: vi.fn(), stop: vi.fn(),
  getWorldToScreenCoordinates: vi.fn((world: number[], done: (point: { canvasCoord: number[] }) => void) => done({ canvasCoord: [world[0] * 100 + 300, world[1] * 100 + 200] })),
}));
vi.mock('../../src/ui/adapters/sketchfab-viewer', () => ({
  disposeModelViewer: vi.fn(),
  loadModelViewer: async () => class {
    constructor(_: string, private iframe: HTMLIFrameElement) {}
    init(uid: string, options: { success: (api: unknown) => void }) {
      viewerMocks.init(uid);
      this.iframe.src = `https://sketchfab.com/models/${uid}/embed`;
      options.success({ ...viewerMocks,
        addEventListener: (_: string, ready: () => void) => queueMicrotask(ready),
        getCameraLookAt: (done: (error: unknown, camera: unknown) => void) => done(null, { position: [1, 2, 3], target: [0, 0, 0] }),
      });
    }
  },
}));

beforeAll(() => {
  HTMLDialogElement.prototype.close = vi.fn();
  HTMLDialogElement.prototype.showModal = vi.fn();
});

describe('Formula garage', () => {
  it('retains loaded iframes and selection across screens and setup, stopping hidden viewers', async () => {
    render(<App />);
    const nav = within(screen.getByRole('navigation'));
    const initializations = viewerMocks.init.mock.calls.length;
    fireEvent.click(nav.getByRole('button', { name: /Race/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Select McLaren MCL38' }));
    const viewer = screen.getByTitle('Interactive 3D McLaren MCL38');
    await waitFor(() => expect(viewer).toHaveClass('is-ready'));
    expect(viewerMocks.init).toHaveBeenCalledTimes(initializations + 3);
    const stops = viewerMocks.stop.mock.calls.length;
    fireEvent.click(nav.getByRole('button', { name: /Overview/ }));
    expect(viewer).toBeInTheDocument();
    expect(viewer.closest('.garage')).not.toBeVisible();
    expect(viewerMocks.stop.mock.calls.length).toBeGreaterThan(stops);
    expect(screen.queryByRole('button', { name: 'Reset 3D view' })).not.toBeInTheDocument();
    fireEvent.click(nav.getByRole('button', { name: /Race/ }));
    expect(screen.getByTitle('Interactive 3D McLaren MCL38')).toBe(viewer);
    expect(viewer).toHaveClass('is-ready');
    expect(screen.getByRole('button', { name: 'Select McLaren MCL38' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByRole('button', { name: /Continue to race setup/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Change car' }));
    expect(screen.getByTitle('Interactive 3D McLaren MCL38')).toBe(viewer);
    expect(viewer).toBeVisible();
    expect(viewerMocks.init).toHaveBeenCalledTimes(initializations + 3);
  });

  it('preloads all chassis over the studio, preserves viewers and resets the camera without reloading', async () => {
    const confirm = vi.fn();
    render(<CarSelection mode="quick" onConfirm={confirm} />);
    expect(screen.getByRole('button', { name: 'Select Ferrari SF-24' })).toHaveAttribute('aria-pressed', 'true');
    const ferrari = screen.getByTitle('Interactive 3D Ferrari SF-24');
    expect(screen.queryByAltText(/studio preview/)).not.toBeInTheDocument();
    expect(document.querySelector('.car-model-viewer img')).not.toBeInTheDocument();
    expect(screen.getByTitle('Interactive 3D McLaren MCL38')).toBeInTheDocument();
    expect(screen.getByTitle('Interactive 3D Red Bull RB20')).toBeInTheDocument();
    await waitFor(() => expect(ferrari).toHaveAttribute('src', expect.stringContaining('eccf78a17c0548a7bc44e1f2ea227a99/embed')));
    fireEvent.click(screen.getByRole('button', { name: 'Select McLaren MCL38' }));
    expect(screen.getByRole('button', { name: 'Select McLaren MCL38' })).toHaveAttribute('aria-pressed', 'true');
    const viewer = screen.getByTitle('Interactive 3D McLaren MCL38');
    await waitFor(() => expect(viewer).toHaveClass('is-ready'));
    expect(viewer).toHaveAttribute('src', expect.stringContaining('ccc051d7204843918443de4069c77472/embed'));
    expect(viewerMocks.setBackground).toHaveBeenCalledWith({ uid: '51af6a870cce449eb75b0345feebaebb' }, expect.any(Function));
    fireEvent.click(screen.getByRole('button', { name: 'Reset 3D view' }));
    expect(screen.getByTitle('Interactive 3D McLaren MCL38')).toBe(viewer);
    expect(viewerMocks.setCameraLookAt).toHaveBeenCalledWith([1.05, 2.1, 3.1500000000000004], [0, 0, 0], 0);
    expect(screen.getByRole('meter', { name: 'Acceleration' })).toHaveAttribute('value', '16');
    fireEvent.click(screen.getByRole('button', { name: /Continue to race setup/ }));
    expect(confirm).toHaveBeenCalledWith('mclaren-mcl38');
    fireEvent.click(screen.getByRole('button', { name: 'Next car' }));
    expect(screen.getByRole('button', { name: 'Select Red Bull RB20' })).toHaveAttribute('aria-pressed', 'true');
    await waitFor(() => expect(viewerMocks.getWorldToScreenCoordinates).toHaveBeenCalled());
    expect(viewerMocks.setBackground).toHaveBeenLastCalledWith({ uid: '51af6a870cce449eb75b0345feebaebb' }, expect.any(Function));
    expect(document.querySelector('.car-model-ground-shadow > div')).toHaveStyle({ transform: 'matrix(85,0,0,31,318.6,195.6)' });
    fireEvent.click(screen.getByRole('button', { name: 'Next car' }));
    expect(screen.getByRole('button', { name: 'Select Ferrari SF-24' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTitle('Interactive 3D Ferrari SF-24')).toBe(ferrari);
    expect(viewerMocks.stop).toHaveBeenCalled();
  });

  it('passes the chosen chassis into preparation and preserves it when navigating', async () => {
    const createRace = vi.fn(demoSetupProvider.createRace);
    render(<App raceSetupProvider={{ ...demoSetupProvider, createRace }} />);
    const nav = within(screen.getByRole('navigation'));
    fireEvent.click(nav.getByRole('button', { name: /Race/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Select McLaren MCL38' }));
    fireEvent.click(screen.getByRole('button', { name: /Continue to race setup/ }));
    expect(await screen.findByRole('button', { name: 'Change car' })).toBeInTheDocument();
    fireEvent.click(nav.getByRole('button', { name: /Overview/ }));
    fireEvent.click(nav.getByRole('button', { name: /Race/ }));
    expect(screen.getByText('McLaren MCL38', { selector: '.selected-car-strip strong' })).toBeInTheDocument();
    fireEvent.click(await screen.findByLabelText('Select Optimal (DP)'));
    fireEvent.click(screen.getByRole('button', { name: 'Prepare race' }));
    await waitFor(() => expect(createRace).toHaveBeenCalledOnce());
    expect(createRace.mock.calls[0][0]).toMatchObject({ carId: 'mclaren-mcl38' });
    const driver = await createRace.mock.results[0].value;
    expect(driver.getState().cars.find(car => car.isHuman)).toMatchObject({ carModel: 'MCL38', color: '#ff8700' });
    await driver.restart();
    expect(driver.getState().cars.find(car => car.isHuman)?.carModel).toBe('MCL38');
  });
});
