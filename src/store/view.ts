import { useSyncExternalStore } from 'react';
import type { Rect } from '../render/routing';

/** キャンバスの表示位置と倍率 */
export interface View {
  x: number;
  y: number;
  zoom: number;
}

export const MIN_ZOOM = 0.2;
export const MAX_ZOOM = 4;

let view: View = { x: 40, y: 40, zoom: 1 };
let size = { w: 800, h: 600 };
const listeners = new Set<() => void>();

export const getView = (): View => view;

export function setView(v: View): void {
  view = { ...v, zoom: Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, v.zoom)) };
  listeners.forEach((l) => l());
}

export function setCanvasSize(w: number, h: number): void {
  size = { w, h };
}

export const getCanvasSize = () => size;

export function useView(): View {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => view,
  );
}

/** 画面上の点を中心に拡大縮小する */
export function zoomAt(sx: number, sy: number, factor: number): void {
  const z = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, view.zoom * factor));
  const k = z / view.zoom;
  setView({ x: sx - (sx - view.x) * k, y: sy - (sy - view.y) * k, zoom: z });
}

/** 範囲全体が見えるように表示を合わせる */
export function fitTo(b: Rect | null, maxZoom = 1.5): void {
  if (!b) {
    setView({ x: 40, y: 40, zoom: 1 });
    return;
  }
  const pad = 40;
  const z = Math.min(maxZoom, (size.w - pad * 2) / Math.max(b.w, 1), (size.h - pad * 2) / Math.max(b.h, 1));
  const zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z));
  setView({ x: (size.w - b.w * zoom) / 2 - b.x * zoom, y: (size.h - b.h * zoom) / 2 - b.y * zoom, zoom });
}

/** 画面中央のキャンバス座標 */
export function viewCenter(): { x: number; y: number } {
  return { x: (size.w / 2 - view.x) / view.zoom, y: (size.h / 2 - view.y) / view.zoom };
}
