import type { RaceViewState } from '../adapters/race-view';

/** Stream the supplied MP3 without decoding the entire recording into memory. */
export class RaceTrack {
  private wanted = false;
  private pending = false;
  private disposed = false;
  private volume = 0.2;
  private phase: RaceViewState['phase'] | undefined;
  private clock = -Infinity;

  constructor(private readonly audio: HTMLAudioElement, private readonly failed: (message: string) => void) {
    audio.loop = true; audio.preload = 'metadata'; audio.volume = 0;
    audio.addEventListener('error', this.onError);
  }
  private onError = () => { if (!this.disposed) this.failed('Could not load race.mp3. Try enabling race sound again.'); };

  /** Called directly by Start/Resume/Enable sound to unlock this media element. */
  unlock(): void { if (!this.disposed) void this.play(); }

  private async play(): Promise<void> {
    if (this.disposed || this.pending) return;
    this.pending = true;
    try {
      await this.audio.play();
      if (this.disposed || !this.wanted) this.audio.pause();
      else this.failed('');
    } catch (error) {
      if (!this.disposed && this.wanted && !(error instanceof DOMException && error.name === 'AbortError')) {
        this.failed('Race music could not start. Click Enable sound to retry.');
      }
    } finally { this.pending = false; }
  }

  update(state: RaceViewState | null, playing: boolean, enabled: boolean, volume: number): void {
    if (this.disposed) return;
    const phase = state?.phase;
    const reset = phase !== this.phase && (phase === 'ready' || phase === 'countdown' || phase === 'finished')
      || Boolean(state && state.clock < this.clock);
    if (reset) { this.audio.pause(); this.audio.currentTime = 0; }
    if (phase === 'running' && this.phase !== 'running') this.audio.currentTime = 0;
    this.phase = phase;
    this.clock = state?.clock ?? -Infinity;
    const player = state?.cars.find(car => car.isHuman);
    const active = playing && enabled && phase === 'running' && !player?.refueling
      && player?.status !== 'finished' && player?.status !== 'dnf';
    this.volume = Math.max(0, Math.min(1, volume / 100));
    this.audio.volume = active ? this.volume : 0;
    if (active !== this.wanted || reset) {
      this.wanted = active;
      if (active) void this.play();
      else this.audio.pause();
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true; this.wanted = false;
    this.audio.removeEventListener('error', this.onError);
    this.audio.pause(); this.audio.removeAttribute('src'); this.audio.load();
  }
}
