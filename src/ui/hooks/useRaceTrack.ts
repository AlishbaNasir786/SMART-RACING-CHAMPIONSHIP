import { useCallback, useEffect, useRef, useState } from 'react';
import { RaceTrack } from '../audio/RaceTrack';
import type { RaceViewState } from '../adapters/race-view';

export function useRaceTrack(state: RaceViewState | null, playing: boolean, enabled: boolean, volume: number) {
  const track = useRef<RaceTrack | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    const current = new RaceTrack(new Audio(`${import.meta.env.BASE_URL}audio/race.mp3`), setError);
    track.current = current;
    return () => { current.dispose(); if (track.current === current) track.current = null; };
  }, []);
  useEffect(() => { track.current?.update(state, playing, enabled, volume); }, [state, playing, enabled, volume]);
  const unlock = useCallback(() => { track.current?.unlock(); }, []);
  return { unlock, error };
}
