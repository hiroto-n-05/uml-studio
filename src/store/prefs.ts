import { useSyncExternalStore } from 'react';
import type { LineStyle } from '../model/types';

/** 端末ごとの設定（図のファイルには含めない） */
export interface Prefs {
  snapToGrid: boolean;
  exportScale: 2 | 3 | 4;
  /** 新しく作る関係の線の形 */
  lineStyle: LineStyle;
}

const KEY = 'uml-studio:prefs';
const defaults: Prefs = { snapToGrid: true, exportScale: 3, lineStyle: 'orthogonal' };

function load(): Prefs {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return defaults;
    const o = JSON.parse(raw);
    return {
      snapToGrid: typeof o.snapToGrid === 'boolean' ? o.snapToGrid : defaults.snapToGrid,
      exportScale: [2, 3, 4].includes(o.exportScale) ? o.exportScale : defaults.exportScale,
      lineStyle: o.lineStyle === 'straight' ? 'straight' : 'orthogonal',
    };
  } catch {
    return defaults;
  }
}

let prefs: Prefs = typeof localStorage !== 'undefined' ? load() : defaults;
const listeners = new Set<() => void>();

export const getPrefs = (): Prefs => prefs;

export function setPrefs(patch: Partial<Prefs>): void {
  prefs = { ...prefs, ...patch };
  try {
    localStorage.setItem(KEY, JSON.stringify(prefs));
  } catch {
    // 無視
  }
  listeners.forEach((l) => l());
}

export function usePrefs(): Prefs {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => prefs,
  );
}
