import { useCallback, useRef, useState } from 'react';
import type { RaceViewState } from '../adapters/race-view';
import { DEFAULT_RACE_VOLUME } from '../audio/mix-config';
import { useRaceTrack } from './useRaceTrack';

/** MP3-only racing audio; no synthesized engines, effects or WebAudio context. */
export function useRaceAudio(state: RaceViewState | null, playing: boolean) {
  const userMuted = useRef(false);
  const [enabled, setEnabled] = useState(false);
  const [volume, setVolume] = useState(DEFAULT_RACE_VOLUME);
  const { unlock, error } = useRaceTrack(state, playing, enabled, volume);
  const toggle = useCallback(async () => {
    if (enabled) { userMuted.current = true; setEnabled(false); }
    else { userMuted.current = false; unlock(); setEnabled(true); }
  }, [enabled, unlock]);
  const enableForRace = useCallback(async () => {
    if (!userMuted.current) { unlock(); setEnabled(true); }
  }, [unlock]);
  return { enabled, volume, setVolume, toggle, enableForRace, error, loading: false };
}
