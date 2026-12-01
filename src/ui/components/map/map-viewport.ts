import type { TrackMapData } from './map-model';
import { mapVertexName } from './map-model';
import { layoutMapWatermarks } from './map-watermarks';

/** Include visible node labels, not the coordinate origin, in the fitted bounds. */
export function mapViewport(track: TrackMapData, labels: boolean, zoom: number, aspect = 920 / 540) {
  const boxes = track.vertices.map(vertex => {
    const labelled = labels;
    const halfWidth = Math.max(24, labelled ? Math.max(vertex.label.length, mapVertexName(vertex).length) * 5 + 6 : 24);
    return { left: vertex.x - halfWidth, right: vertex.x + halfWidth, top: vertex.y - 26, bottom: vertex.y + (labelled ? 46 : 26) };
  });
  if (labels) boxes.push(...layoutMapWatermarks(track).map(mark => mark.box));
  const left = boxes.length ? Math.min(...boxes.map(box => box.left)) : 0;
  const right = boxes.length ? Math.max(...boxes.map(box => box.right)) : 1;
  const top = boxes.length ? Math.min(...boxes.map(box => box.top)) : 0;
  const bottom = boxes.length ? Math.max(...boxes.map(box => box.bottom)) : 1;
  const fitWidth = Math.max(right - left + 64, (bottom - top + 64) * aspect);
  const width = fitWidth / zoom, height = width / aspect;
  const cx = (left + right) / 2, cy = (top + bottom) / 2;
  return { x: cx - width / 2, y: cy - height / 2, width, height, cx, cy };
}
