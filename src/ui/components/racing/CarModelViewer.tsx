import { useEffect, useRef, useState } from 'react';
import type { CarId } from '../../../core/cars';
import { disposeModelViewer, loadModelViewer } from '../../adapters/sketchfab-viewer';
import type { ModelCamera, ModelViewerApi } from '../../adapters/sketchfab-viewer';
import { startModelTurntable } from '../../adapters/model-turntable';

/** Public embeds retain the artists' models, materials and viewer controls. */
const CAR_MODELS = {
  'ferrari-sf24': { uid: 'eccf78a17c0548a7bc44e1f2ea227a99', title: 'Ferrari SF-24', author: 'Project 212' },
  'mclaren-mcl38': { uid: 'ccc051d7204843918443de4069c77472', title: 'McLaren MCL38', author: 'Project 212' },
  'redbull-rb20': { uid: '2b81733c08c847a58ed531566688a464', title: 'Red Bull RB20', author: 'bachlamanh406' },
} as const;

export function CarModelViewer({ carId, active = true }: { carId: CarId; active?: boolean }) {
  const model = CAR_MODELS[carId];
  const container = useRef<HTMLDivElement>(null);
  const iframe = useRef<HTMLIFrameElement>(null);
  const contactShadow = useRef<HTMLDivElement>(null);
  const apiRef = useRef<ModelViewerApi | null>(null);
  const initialCamera = useRef<ModelCamera | null>(null);
  const activeRef = useRef(active);
  const [revision, setRevision] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const [fullscreenError, setFullscreenError] = useState('');
  const source = `https://sketchfab.com/3d-models/${model.uid}`;
  const reload = () => { setLoaded(false); setFailed(false); setRevision(value => value + 1); };

  useEffect(() => { activeRef.current = active; if (active) apiRef.current?.start(); else if (loaded) apiRef.current?.stop(); }, [active, loaded]);
  useEffect(() => {
    if (active && loaded && apiRef.current) return startModelTurntable(apiRef.current);
  }, [active, loaded]);
  useEffect(() => {
    const api = apiRef.current;
    if (!active || !loaded || carId !== 'redbull-rb20' || !api?.getWorldToScreenCoordinates) return;
    let disposed = false;
    let pending = false;
    const update = () => {
      if (pending) return;
      pending = true;
      // The RB20 author disabled ground shadows. Project a soft contact patch
      // on its published ground plane; it follows orbit, pan and zoom.
      const world = [[0.186, -0.044, 0.034], [1.036, -0.044, 0.034], [0.186, 0.266, 0.034]];
      const points: number[][] = [];
      world.forEach((point, index) => api.getWorldToScreenCoordinates?.(point, result => {
        if (disposed) return;
        points[index] = result.canvasCoord;
        if (points.filter(Boolean).length !== 3) return;
        pending = false;
        const [center, x, y] = points;
        if (contactShadow.current && points.every(p => p.every(Number.isFinite))) {
          contactShadow.current.style.transform = `matrix(${x[0] - center[0]},${x[1] - center[1]},${y[0] - center[0]},${y[1] - center[1]},${center[0]},${center[1]})`;
        }
      }));
    };
    update();
    const timer = window.setInterval(update, 100);
    return () => { disposed = true; window.clearInterval(timer); };
  }, [active, loaded, carId]);
  useEffect(() => {
    let disposed = false;
    let cleanup = () => {};
    apiRef.current = null; initialCamera.current = null;
    void loadModelViewer().then(Viewer => {
      if (disposed || !iframe.current) return;
      const client = new Viewer('1.12.1', iframe.current);
      cleanup = () => disposeModelViewer(client);
      client.init(model.uid, {
        autostart: 1, autospin: 0, camera: 0, preload: 1, transparent: 0, ui_theme: 'dark', ui_infos: 0, ui_stop: 0, ui_hint: 0, dnt: 1,
        success(api) {
          if (disposed) return;
          apiRef.current = api;
          api.addEventListener('viewerready', () => {
            if (disposed) return;
            api.setBackground({ uid: '51af6a870cce449eb75b0345feebaebb' }, () => {
              if (disposed) return;
              // camera: 0 skips the opening animation, so the orbit starts
              // from the author's fully framed view rather than mid-transition.
              api.getCameraLookAt((error, camera) => {
                if (disposed) return;
                if (!error) {
                  // Keep the viewing angle and target, with 5% more distance.
                  const position = camera.position.map((value, axis) => camera.target[axis] + (value - camera.target[axis]) * 1.05);
                  initialCamera.current = { position, target: camera.target };
                  api.setCameraLookAt(position, camera.target, 0);
                }
                setLoaded(true);
                if (!activeRef.current) api.stop();
              });
            });
          });
          api.start();
        },
        error() { if (!disposed) setFailed(true); },
      });
    }).catch(() => { if (!disposed) setFailed(true); });
    return () => { disposed = true; apiRef.current?.stop(); apiRef.current = null; cleanup(); };
  }, [carId, model, revision]);

  return <div className={`car-model-viewer ${active ? 'is-active' : ''}`} ref={container} aria-hidden={!active} inert={!active}>
    <div className="car-model-studio" aria-hidden="true"><div className="car-model-studio-lights" /><div className="car-model-studio-floor" /></div>
    <iframe ref={iframe} key={revision} className={`car-model-frame ${loaded ? 'is-ready' : ''}`} title={`Interactive 3D ${model.title}`} allow="autoplay; fullscreen; xr-spatial-tracking" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" onError={() => { setLoaded(false); setFailed(true); }} />
    <div className="car-model-atmosphere" aria-hidden="true" />
    {loaded && carId === 'redbull-rb20' && <div className="car-model-ground-shadow" aria-hidden="true"><div ref={contactShadow} /></div>}
    {!loaded && <div className="car-model-loading" role="status"><span className="car-model-spinner" aria-hidden="true" /><span>{failed ? 'The 3D viewer could not load.' : 'Loading interactive 3D...'}</span>{failed && <button className="button secondary" onClick={reload}>Reload model</button>}</div>}
    <div className="car-model-tools"><span>360° AUTO ROTATION <b> / </b> SCROLL OR PINCH TO ZOOM</span><div><button disabled={!loaded} onClick={() => {
      const camera = initialCamera.current;
      if (camera) apiRef.current?.setCameraLookAt(camera.position, camera.target, 0);
    }} aria-label="Reset 3D view">Reset view</button><button onClick={() => {
      setFullscreenError('');
      if (!container.current?.requestFullscreen) { setFullscreenError('Use the fullscreen control inside the 3D viewer.'); return; }
      void container.current.requestFullscreen().catch(() => setFullscreenError('Use the fullscreen control inside the 3D viewer.'));
    }} aria-label="View 3D car fullscreen">Fullscreen ↗</button></div></div>
    <div className="car-model-attribution"><a href={source} target="_blank" rel="noreferrer">{model.title}</a><span> by {model.author} / Sketchfab · Internet required</span>{fullscreenError && <span role="status">{fullscreenError}</span>}</div>
  </div>;
}
