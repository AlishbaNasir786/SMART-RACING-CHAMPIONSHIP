import { useCallback, useEffect, useRef, useState } from 'react';
import type { RaceDriver, RaceViewState } from '../adapters/race-view';

function readDriver(driver: RaceDriver): { state: RaceViewState | null; error: string | null } {
  try { return { state: driver.getState(), error: null }; }
  catch (error) { return { state: null, error: error instanceof Error ? error.message : 'Race state unavailable.' }; }
}

/** One owned animation loop; simulation rules stay inside the injected driver. */
export function useRaceController(driver: RaceDriver) {
  const [reading, setReading] = useState(() => readDriver(driver));
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const controlVersion = useRef(0);

  useEffect(() => {
    const pauseWhenHidden = () => { if (document.hidden) { controlVersion.current++; setPlaying(false); } };
    document.addEventListener('visibilitychange', pauseWhenHidden);
    return () => document.removeEventListener('visibilitychange', pauseWhenHidden);
  }, []);

  const fail = useCallback((error: unknown) => {
    setPlaying(false);
    setReading(previous => ({ ...previous, error: error instanceof Error ? error.message : 'Race update failed.' }));
  }, []);

  const perform = useCallback((action: () => void | Promise<void>, after?: () => void) => {
    const complete = () => {
      setReading(readDriver(driver));
      after?.();
    };
    try {
      const update = action();
      if (update instanceof Promise) {
        void update.then(complete, fail);
      } else complete();
    } catch (error) { fail(error); }
  }, [driver, fail]);

  useEffect(() => {
    if (!playing) return;
    let request = 0;
    let last: number | undefined;
    let disposed = false;
    const tick = (timestamp: number) => {
      if (disposed) return;
      const dt = last === undefined ? 0 : Math.min(0.1, Math.max(0, (timestamp - last) / 1000));
      last = timestamp;
      const complete = () => {
        if (disposed) return;
        const next = readDriver(driver);
        setReading(next);
        if (next.error || next.state?.phase === 'finished') { setPlaying(false); return; }
        request = requestAnimationFrame(tick);
      };
      try {
        const update = driver.step(dt * speed);
        if (update instanceof Promise) {
          void update.then(complete, error => { if (!disposed) fail(error); });
        } else complete();
      } catch (error) { fail(error); }
    };
    request = requestAnimationFrame(tick);
    return () => { disposed = true; cancelAnimationFrame(request); };
  }, [driver, playing, speed, fail]);

  return {
    ...reading, playing, speed, setSpeed,
    play: () => {
      const version = ++controlVersion.current;
      perform(() => driver.start(), () => {
        if (controlVersion.current !== version) return;
        const next = readDriver(driver);
        setPlaying(next.error === null && (next.state?.phase === 'running' || next.state?.phase === 'countdown'));
      });
    },
    pause: () => { controlVersion.current++; setPlaying(false); },
    restart: () => { controlVersion.current++; setPlaying(false); perform(() => driver.restart()); },
    seek: (seconds: number) => { controlVersion.current++; setPlaying(false); perform(() => driver.seek?.(seconds)); },
    activateNitro: () => perform(() => driver.activateNitro?.()),
  };
}
