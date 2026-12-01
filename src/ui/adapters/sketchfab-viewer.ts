export interface ModelCamera { position: number[]; target: number[] }
export interface ModelViewerApi {
  start(callback?: () => void): void;
  stop(callback?: () => void): void;
  addEventListener(event: 'viewerready', callback: () => void): void;
  setBackground(options: { uid?: string; color?: number[]; transparent?: boolean }, callback?: () => void): void;
  getWorldToScreenCoordinates?(world: number[], callback: (point: { canvasCoord: number[] }) => void): void;
  getCameraLookAt(callback: (error: unknown, camera: ModelCamera) => void): void;
  setCameraLookAt(position: number[], target: number[], seconds: number, callback?: (error?: unknown) => void): void;
}
interface ViewerOptions {
  autostart: number; autospin: number; camera: number; preload: number; ui_theme: string; ui_infos: number;
  ui_stop: number; ui_hint: number; dnt: number; transparent: number;
  success: (api: ModelViewerApi) => void; error: () => void;
}
export interface ModelViewerClient {
  init(uid: string, options: ViewerOptions): void;
  // The pinned official SDK has no public destroy method. Remove its message
  // listeners when an iframe is removed, rather than retaining detached frames.
  _initializeAPIEmbedBinded?: (event: MessageEvent) => void;
  _client?: { _serverReceiveMessageBinded?: (event: MessageEvent) => void };
}
type ViewerConstructor = new (version: string, iframe: HTMLIFrameElement) => ModelViewerClient;
type ViewerWindow = Window & { Sketchfab?: ViewerConstructor; sketchfabAPIinstances?: (ModelViewerClient | undefined)[] };
let sdkPromise: Promise<ViewerConstructor> | undefined;

export function loadModelViewer(): Promise<ViewerConstructor> {
  const host = window as ViewerWindow;
  if (host.Sketchfab) return Promise.resolve(host.Sketchfab);
  if (!sdkPromise) sdkPromise = new Promise<ViewerConstructor>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://static.sketchfab.com/api/sketchfab-viewer-1.12.1.js';
    script.async = true;
    script.onload = () => host.Sketchfab ? resolve(host.Sketchfab) : reject(new Error('3D viewer SDK unavailable.'));
    script.onerror = () => { script.remove(); reject(new Error('Could not connect to the 3D viewer.')); };
    document.head.append(script);
  }).catch(error => { sdkPromise = undefined; throw error; });
  return sdkPromise;
}

export function disposeModelViewer(client: ModelViewerClient): void {
  if (client._initializeAPIEmbedBinded) window.removeEventListener('message', client._initializeAPIEmbedBinded);
  if (client._client?._serverReceiveMessageBinded) window.removeEventListener('message', client._client._serverReceiveMessageBinded);
  const instances = (window as ViewerWindow).sketchfabAPIinstances;
  const index = instances?.indexOf(client) ?? -1;
  // IDs are allocated from array length by the SDK; preserve that length.
  if (instances && index >= 0) instances[index] = undefined;
}
