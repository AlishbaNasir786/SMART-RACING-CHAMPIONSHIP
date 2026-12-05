// @vitest-environment jsdom
import { StrictMode } from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BackgroundMusic } from '../../src/ui/components/common/BackgroundMusic';
import { App } from '../../src/app/App';

function fixture(play = vi.fn(async () => {})) {
  const players: FakeAudio[] = [];
  class FakeAudio extends EventTarget {
    loop = false; volume = 1; preload = ''; currentTime = 0;
    play = play; pause = vi.fn(); load = vi.fn();
    removeAttribute = vi.fn();
    constructor(readonly src: string) { super(); players.push(this); }
  }
  vi.stubGlobal('Audio', FakeAudio);
  return { players, play };
}
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('continuous app music', () => {
  it('pauses during racing and resumes from the same position without overriding mute', async () => {
    const { players, play } = fixture();
    const { rerender } = render(<BackgroundMusic />);
    await screen.findByRole('button', { name: 'Mute background music' });
    fireEvent.change(screen.getByRole('slider', { name: 'Music volume' }), { target: { value: '60' } });
    players[0].currentTime = 88;
    rerender(<BackgroundMusic raceActive />);
    expect(players[0].pause).toHaveBeenCalledOnce();
    expect(screen.getByText('Music paused')).toBeInTheDocument();
    fireEvent.pointerDown(document.body);
    fireEvent.change(screen.getByRole('slider', { name: 'Music volume' }), { target: { value: '80' } });
    expect(play).toHaveBeenCalledOnce();
    expect(players[0].currentTime).toBe(88);
    rerender(<BackgroundMusic />);
    await waitFor(() => expect(play).toHaveBeenCalledTimes(2));
    expect(players[0].volume).toBe(0.8);
    expect(players[0].currentTime).toBe(88);
    fireEvent.click(screen.getByRole('button', { name: 'Mute background music' }));
    rerender(<BackgroundMusic raceActive />);
    rerender(<BackgroundMusic />);
    expect(play).toHaveBeenCalledTimes(2);
    expect(screen.getByRole('button', { name: 'Enable background music' })).toBeInTheDocument();
  });
  it('does not start during commentary or allow a late play request to override a race pause', async () => {
    let resolve: () => void = () => {};
    const play = vi.fn(() => new Promise<void>(done => { resolve = done; }));
    const { players } = fixture(play);
    const { rerender } = render(<BackgroundMusic />);
    players[0].currentTime = 36;
    rerender(<BackgroundMusic raceActive />);
    await act(async () => { resolve(); });
    expect(players[0].pause).toHaveBeenCalledTimes(2);
    fireEvent.pointerDown(document.body);
    expect(play).toHaveBeenCalledOnce();
    rerender(<BackgroundMusic />);
    expect(play).toHaveBeenCalledTimes(2);
    expect(players[0].currentTime).toBe(36);
    await act(async () => { resolve(); });
  });
  it('plays the complete original asset from the beginning and enables native looping', async () => {
    const { players, play } = fixture();
    render(<BackgroundMusic />);
    await screen.findByRole('button', { name: 'Mute background music' });
    expect(play).toHaveBeenCalledOnce();
    expect(players[0]).toMatchObject({ src: '/audio/main.mp3', loop: true, volume: 0.18, currentTime: 0 });
    fireEvent.pointerDown(document.body); fireEvent.keyDown(document.body, { key: 'a' });
    expect(play).toHaveBeenCalledOnce();
  });
  it('adjusts volume without rewinding or unmuting and preserves the level on resume', async () => {
    const { players, play } = fixture();
    render(<BackgroundMusic />);
    await screen.findByRole('button', { name: 'Mute background music' });
    players[0].currentTime = 85;
    const slider = screen.getByRole('slider', { name: 'Music volume' });
    fireEvent.change(slider, { target: { value: '65' } });
    expect(players[0].volume).toBe(0.65);
    expect(players[0].currentTime).toBe(85);
    expect(play).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole('button', { name: 'Mute background music' }));
    fireEvent.change(slider, { target: { value: '0' } });
    expect(players[0].volume).toBe(0);
    expect(screen.getByRole('button', { name: 'Enable background music' })).toBeInTheDocument();
    fireEvent.change(slider, { target: { value: '100' } });
    expect(players[0].volume).toBe(1);
    fireEvent.click(screen.getByRole('button', { name: 'Enable background music' }));
    await screen.findByRole('button', { name: 'Mute background music' });
    expect(players[0].volume).toBe(1);
    expect(players[0].currentTime).toBe(85);
    expect(players).toHaveLength(1);
  });
  it('retries blocked autoplay on the first interaction without restarting navigation', async () => {
    HTMLDialogElement.prototype.close = () => {};
    const play = vi.fn(async () => {}).mockRejectedValueOnce(new DOMException('Gesture required', 'NotAllowedError'));
    const { players } = fixture(play);
    render(<App />);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Start background music' })).toHaveAttribute('title', 'Click or press a key to start music'));
    fireEvent.pointerDown(document.body);
    await screen.findByRole('button', { name: 'Mute background music' });
    players[0].currentTime = 75;
    fireEvent.change(screen.getByRole('slider', { name: 'Music volume' }), { target: { value: '42' } });
    const navigation = within(screen.getByRole('navigation', { name: 'Main navigation' }));
    fireEvent.click(navigation.getByRole('button', { name: /Track Explorer/ }));
    fireEvent.click(navigation.getByRole('button', { name: /Algorithm Lab/ }));
    expect(players).toHaveLength(1);
    expect(players[0].currentTime).toBe(75);
    expect(players[0].volume).toBe(0.42);
    expect(play).toHaveBeenCalledTimes(2);
    expect(players[0].pause).not.toHaveBeenCalled();
  });
  it('starts through its own button without immediately muting and resumes at the same position', async () => {
    const play = vi.fn(async () => {}).mockRejectedValueOnce(new DOMException('Gesture required', 'NotAllowedError'));
    const { players } = fixture(play);
    render(<BackgroundMusic />);
    const start = await screen.findByRole('button', { name: 'Start background music' });
    await act(async () => {});
    fireEvent.pointerDown(start); fireEvent.click(start);
    await screen.findByRole('button', { name: 'Mute background music' });
    expect(play).toHaveBeenCalledTimes(2);
    players[0].currentTime = 44;
    fireEvent.click(screen.getByRole('button', { name: 'Mute background music' }));
    expect(players[0].pause).toHaveBeenCalledOnce();
    fireEvent.pointerDown(document.body);
    expect(play).toHaveBeenCalledTimes(2);
    fireEvent.click(screen.getByRole('button', { name: 'Enable background music' }));
    await screen.findByRole('button', { name: 'Mute background music' });
    expect(players[0].currentTime).toBe(44);
  });
  it('allows keyboard unlock and releases the player and gesture listeners on unmount', async () => {
    const play = vi.fn(async () => {}).mockRejectedValueOnce(new DOMException('Gesture required', 'NotAllowedError'));
    const { players } = fixture(play);
    const { unmount } = render(<BackgroundMusic />);
    await act(async () => {});
    fireEvent.keyDown(document.body, { key: 'Enter' });
    await screen.findByRole('button', { name: 'Mute background music' });
    unmount();
    expect(players[0].pause).toHaveBeenCalledOnce();
    expect(players[0].removeAttribute).toHaveBeenCalledWith('src');
    expect(players[0].load).toHaveBeenCalledOnce();
    fireEvent.pointerDown(document.body);
    expect(play).toHaveBeenCalledTimes(2);
  });
  it('cleans up the first StrictMode player even when its play request resolves late', async () => {
    const resolve: (() => void)[] = [];
    const play = vi.fn(() => new Promise<void>(done => { resolve.push(done); }));
    const { players } = fixture(play);
    const { unmount } = render(<StrictMode><BackgroundMusic /></StrictMode>);
    expect(players).toHaveLength(2);
    expect(players[0].pause).toHaveBeenCalled();
    await act(async () => { resolve[0](); resolve[1](); });
    expect(players[0].pause).toHaveBeenCalledTimes(2);
    await screen.findByRole('button', { name: 'Mute background music' });
    unmount();
    expect(players[1].pause).toHaveBeenCalled();
  });
  it('offers a retry when the media asset cannot be loaded', async () => {
    const { players } = fixture();
    render(<BackgroundMusic />);
    await screen.findByRole('button', { name: 'Mute background music' });
    act(() => { players[0].dispatchEvent(new Event('error')); });
    fireEvent.click(screen.getByRole('button', { name: 'Retry background music' }));
    await screen.findByRole('button', { name: 'Mute background music' });
    expect(players[0].load).toHaveBeenCalledOnce();
  });
});
