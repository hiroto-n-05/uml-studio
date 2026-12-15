import { useSyncExternalStore } from 'react';
import { RELATION_LABELS, type Diagram, type RelationKind } from '../model/types';
import { emptyDiagram } from '../model/factory';
import { parseDiagram, serializeDiagram } from '../model/serialize';

/** 'navAssociation' は「矢印付きの関連」を作るツール */
export type RelationTool = RelationKind | 'navAssociation';
export type Tool = 'select' | RelationTool;

export const TOOL_LABELS: Record<RelationTool, string> = {
  ...RELATION_LABELS,
  association: '関連（線だけ）',
  navAssociation: '関連（矢印付き）',
};

/** ツールが作る関係の種類 */
export const toolKind = (t: RelationTool): RelationKind => (t === 'navAssociation' ? 'association' : t);

export type SyncStatus = 'none' | 'saved' | 'saving' | 'pending' | 'offline' | 'needsLogin' | 'conflict' | 'error';

export interface DriveLink {
  fileId: string;
  /** 最後に読み書きしたときの Drive 上の更新日時 */
  modifiedTime: string;
}

export interface Selection {
  classes: string[];
  relations: string[];
}

export interface AppState {
  diagram: Diagram;
  selection: Selection;
  tool: Tool;
  /** 関係を作るときに選んだ始点 */
  pendingSource: string | null;
  /** タッチ操作で複数選択するモード */
  multiSelect: boolean;
  past: Diagram[];
  future: Diagram[];
  /** ファイルとして保存してから変更があるか */
  dirty: boolean;
  drive: DriveLink | null;
  /** Drive に未保存の変更があるか */
  driveDirty: boolean;
  syncStatus: SyncStatus;
  toast: string | null;
}

const AUTOSAVE_KEY = 'uml-studio:autosave';
const HISTORY_LIMIT = 100;
const COALESCE_MS = 1200;

type Listener = () => void;

function loadAutosave(): Partial<AppState> {
  try {
    const raw = localStorage.getItem(AUTOSAVE_KEY);
    if (!raw) return {};
    const o = JSON.parse(raw) as { diagram: string; dirty?: boolean; drive?: DriveLink | null; driveDirty?: boolean };
    return {
      diagram: parseDiagram(o.diagram),
      dirty: !!o.dirty,
      drive: o.drive ?? null,
      driveDirty: !!o.driveDirty,
    };
  } catch {
    return {};
  }
}

class Store {
  private state: AppState;
  private listeners = new Set<Listener>();
  private lastCoalesce: { key: string; at: number } | null = null;
  private saveTimer: number | null = null;
  /** 図が変更されたときに呼ばれる（Drive 同期用） */
  onDiagramChange: (() => void) | null = null;

  constructor() {
    const saved = typeof localStorage !== 'undefined' ? loadAutosave() : {};
    this.state = {
      diagram: saved.diagram ?? emptyDiagram(),
      selection: { classes: [], relations: [] },
      tool: 'select',
      pendingSource: null,
      multiSelect: false,
      past: [],
      future: [],
      dirty: saved.dirty ?? false,
      drive: saved.drive ?? null,
      driveDirty: saved.driveDirty ?? false,
      syncStatus: saved.drive ? (saved.driveDirty ? 'pending' : 'saved') : 'none',
      toast: null,
    };
  }

  get = (): AppState => this.state;

  subscribe = (l: Listener): (() => void) => {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  };

  set(patch: Partial<AppState>): void {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach((l) => l());
    if ('diagram' in patch || 'drive' in patch || 'driveDirty' in patch || 'dirty' in patch) this.scheduleAutosave();
  }

  private scheduleAutosave(): void {
    if (this.saveTimer !== null) return;
    this.saveTimer = window.setTimeout(() => {
      this.saveTimer = null;
      this.flushAutosave();
    }, 400);
  }

  flushAutosave(): void {
    try {
      const s = this.state;
      localStorage.setItem(
        AUTOSAVE_KEY,
        JSON.stringify({ diagram: serializeDiagram(s.diagram), dirty: s.dirty, drive: s.drive, driveDirty: s.driveDirty }),
      );
    } catch {
      // 保存領域が使えない環境では何もしない
    }
  }

  /**
   * 図を変更して履歴に積む。
   * coalesceKey が直前と同じで短時間の場合は、1つの操作としてまとめる（文字入力など）。
   */
  commit(next: Diagram, coalesceKey?: string): void {
    const s = this.state;
    if (next === s.diagram) return;
    const now = Date.now();
    const merge =
      coalesceKey !== undefined &&
      this.lastCoalesce !== null &&
      this.lastCoalesce.key === coalesceKey &&
      now - this.lastCoalesce.at < COALESCE_MS;
    this.lastCoalesce = coalesceKey !== undefined ? { key: coalesceKey, at: now } : null;
    const past = merge ? s.past : [...s.past, s.diagram].slice(-HISTORY_LIMIT);
    this.set({ diagram: next, past, future: [], dirty: true, driveDirty: s.drive ? true : s.driveDirty });
    this.onDiagramChange?.();
  }

  /** 履歴に積まずに図を差し替える（ドラッグ中など） */
  preview(next: Diagram): void {
    this.set({ diagram: next });
  }

  /** ドラッグ前の状態を履歴に積む */
  commitFrom(before: Diagram): void {
    const s = this.state;
    if (before === s.diagram) return;
    this.lastCoalesce = null;
    this.set({ past: [...s.past, before].slice(-HISTORY_LIMIT), future: [], dirty: true, driveDirty: s.drive ? true : s.driveDirty });
    this.onDiagramChange?.();
  }

  undo(): void {
    const s = this.state;
    const prev = s.past[s.past.length - 1];
    if (!prev) return;
    this.lastCoalesce = null;
    this.set({
      diagram: prev,
      past: s.past.slice(0, -1),
      future: [s.diagram, ...s.future],
      selection: pruneSelection(s.selection, prev),
      dirty: true,
      driveDirty: s.drive ? true : s.driveDirty,
    });
    this.onDiagramChange?.();
  }

  redo(): void {
    const s = this.state;
    const next = s.future[0];
    if (!next) return;
    this.lastCoalesce = null;
    this.set({
      diagram: next,
      past: [...s.past, s.diagram],
      future: s.future.slice(1),
      selection: pruneSelection(s.selection, next),
      dirty: true,
      driveDirty: s.drive ? true : s.driveDirty,
    });
    this.onDiagramChange?.();
  }

  /** 別の図に切り替える（新規作成・ファイルを開く） */
  replaceDiagram(d: Diagram, opts: { drive?: DriveLink | null; dirty?: boolean } = {}): void {
    this.lastCoalesce = null;
    this.set({
      diagram: d,
      past: [],
      future: [],
      selection: { classes: [], relations: [] },
      tool: 'select',
      pendingSource: null,
      dirty: opts.dirty ?? false,
      drive: opts.drive ?? null,
      driveDirty: false,
      syncStatus: opts.drive ? 'saved' : 'none',
    });
  }

  select(sel: Selection): void {
    this.set({ selection: sel });
  }

  showToast(msg: string): void {
    this.set({ toast: msg });
    window.setTimeout(() => {
      if (this.state.toast === msg) this.set({ toast: null });
    }, 3000);
  }
}

function pruneSelection(sel: Selection, d: Diagram): Selection {
  const cs = new Set(d.classes.map((c) => c.id));
  const rs = new Set(d.relations.map((r) => r.id));
  return { classes: sel.classes.filter((id) => cs.has(id)), relations: sel.relations.filter((id) => rs.has(id)) };
}

export const store = new Store();

export function useApp<T>(selector: (s: AppState) => T): T {
  return useSyncExternalStore(store.subscribe, () => selector(store.get()));
}
