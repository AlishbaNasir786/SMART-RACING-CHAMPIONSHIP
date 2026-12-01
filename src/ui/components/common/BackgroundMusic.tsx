import { useEffect, useRef, useState } from 'react';

/** Lives outside screen navigation so the complete music plays continuously. */
export function BackgroundMusic({ raceActive = false }: { raceActive?: boolean }) {
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(18);
  const [status, setStatus] = useState<'starting' | 'playing' | 'blocked' | 'error'>('starting');
  const intentMuted = useRef(false);
  const player = useRef<HTMLAudioElement | null>(null);
  const start = useRef<() => void>(() => {});
  const previouslyRacing = useRef(false);

  useEffect(() => {
    const audio = new Audio(`${import.meta.env.BASE_URL}audio/main.mp3`);
    audio.loop = true; audio.volume = 0.18; audio.preload = 'auto';
    player.current = audio;
    let disposed = false, pending = false;
    const removeUnlock = () => {
      document.removeEventListener('pointerdown', unlock, true);
      document.removeEventListener('keydown', unlock, true);
    };
    const attempt = async () => {
      if (disposed || intentMuted.current || pending) return;
      pending = true;
      try {
        await audio.play();
        if (disposed || intentMuted.current) audio.pause();
        else { setStatus('playing'); removeUnlock(); }
      } catch (error) {
        if (!disposed && !intentMuted.current) {
          setStatus(error instanceof DOMException && error.name === 'NotAllowedError' ? 'blocked' : 'error');
        }
      } finally { pending = false; }
    };
    function unlock(event: Event) {
      // The control handles its own click; do not start and immediately mute it.
      if (event.target instanceof Element && event.target.closest('[data-background-music-control]')) return;
      void attempt();
    }
    const failed = () => { if (!disposed) { setStatus('error'); removeUnlock(); } };
    audio.addEventListener('error', failed);
    document.addEventListener('pointerdown', unlock, true);
    document.addEventListener('keydown', unlock, true);
    start.current = () => { void attempt(); };
    if (!intentMuted.current) void attempt();
    return () => {
      disposed = true; removeUnlock(); audio.removeEventListener('error', failed);
      audio.pause(); audio.removeAttribute('src'); audio.load();
      if (player.current === audio) player.current = null;
    };
  }, []);

  useEffect(() => {
    const audio = player.current;
    if (!audio) return;
    const target = raceActive ? 0 : volume / 100;
    const transition = previouslyRacing.current !== raceActive;
    previouslyRacing.current = raceActive;
    if (!transition) { audio.volume = target; return; }
    const from = audio.volume, began = Date.now();
    const timer = window.setInterval(() => {
      const progress = Math.min(1, (Date.now() - began) / 800);
      audio.volume = from + (target - from) * progress;
      if (progress === 1) window.clearInterval(timer);
    }, 40);
    return () => window.clearInterval(timer);
  }, [volume, raceActive]);

  const label = muted ? 'Enable background music' : status === 'playing' ? 'Mute background music'
    : status === 'error' ? 'Retry background music' : 'Start background music';
  return <div className="app-music"><button className="text-button" data-background-music-control aria-label={label}
    title={status === 'blocked' && !muted ? 'Click or press a key to start music' : label}
    onClick={() => {
      if (!muted && status === 'playing') {
        intentMuted.current = true; setMuted(true); player.current?.pause();
      } else {
        intentMuted.current = false; setMuted(false);
        if (status === 'error') player.current?.load();
        start.current();
      }
    }}>{muted ? 'Music off' : status === 'playing' ? raceActive ? 'Music faded' : 'Music on' : status === 'error' ? 'Retry music' : 'Play music'}</button>
    <button className="app-music-restart" type="button" data-background-music-control aria-label="Restart background music" title="Restart song" onClick={() => {
      const audio = player.current;
      if (!audio) return;
      if (status === 'error') audio.load();
      audio.currentTime = 0;
      intentMuted.current = false; setMuted(false);
      start.current();
    }}><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 10a9 9 0 1 1 1.6 7M3 4v6h6" /></svg></button>
    <input aria-label="Music volume" title="Music volume" type="range" min="0" max="100" step="1" value={volume} onChange={event => setVolume(Number(event.target.value))} />
    <span className="app-music-volume" aria-hidden="true">{volume}%</span></div>;
}
