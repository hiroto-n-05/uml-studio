import { emptyDiagram } from './model/factory';
import { addClass, deleteItems, duplicateClasses, pasteClasses } from './model/ops';
import { DiagramParseError, safeFileName } from './model/serialize';
import type { ClassKind, ClassNode } from './model/types';
import { canShareFiles, downloadBlob, forgetFileHandle, openDiagramFile, saveDiagramFile, shareBlob } from './io/file';
import { syncNow } from './io/sync';
import { measureText } from './render/measure';
import { buildScene, sceneBounds } from './render/scene';
import { getPrefs } from './store/prefs';
import { store } from './store/store';
import { fitTo, viewCenter } from './store/view';

const GRID = 10;
const snap = (v: number) => Math.round(v / GRID) * GRID;

function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/** 未保存の変更があれば確認する */
export function confirmDiscard(): boolean {
  const s = store.get();
  const unsaved = s.drive ? s.driveDirty : s.dirty && s.diagram.classes.length > 0;
  if (!unsaved) return true;
  return window.confirm(
    s.drive
      ? 'Drive にまだ保存されていない変更があります。破棄して続けますか？'
      : '保存していない変更があります。破棄して続けますか？\n（「キャンセル」を押して、先に保存できます）',
  );
}

export function fitAll(): void {
  const scene = buildScene(store.get().diagram, measureText);
  fitTo(sceneBounds(scene));
}

export function newDiagram(): void {
  if (!confirmDiscard()) return;
  forgetFileHandle();
  store.replaceDiagram(emptyDiagram());
  fitTo(null);
}

export async function openFile(): Promise<void> {
  if (!confirmDiscard()) return;
  try {
    const d = await openDiagramFile();
    if (!d) return;
    store.replaceDiagram(d);
    requestAnimationFrame(fitAll);
  } catch (e) {
    store.showToast(e instanceof DiagramParseError ? e.message : `ファイルを開けませんでした：${errorMessage(e)}`);
  }
}

export async function saveFile(saveAs = false): Promise<void> {
  try {
    const ok = await saveDiagramFile(store.get().diagram, saveAs);
    if (ok) {
      store.set({ dirty: false });
      store.showToast('ファイルに保存しました。');
    }
  } catch (e) {
    store.showToast(`保存できませんでした：${errorMessage(e)}`);
  }
}

/** Ctrl+S：Drive と同期中なら Drive に、そうでなければファイルに保存する */
export async function quickSave(): Promise<void> {
  if (store.get().drive) {
    await syncNow(true);
    if (store.get().syncStatus === 'saved') store.showToast('Drive に保存しました。');
  } else {
    await saveFile(false);
  }
}

export async function shareFile(): Promise<void> {
  const d = store.get().diagram;
  const blob = new Blob([JSON.stringify(d, null, 2)], { type: 'application/json' });
  try {
    const ok = await shareBlob(blob, `${safeFileName(d.name)}.uml.json`, 'application/json');
    if (!ok) store.showToast('この端末では共有機能を使えません。「ファイルに保存」を使ってください。');
  } catch (e) {
    store.showToast(`共有できませんでした：${errorMessage(e)}`);
  }
}

async function makePng(): Promise<Blob | null> {
  const d = store.get().diagram;
  if (d.classes.length === 0) {
    store.showToast('図が空です。');
    return null;
  }
  const { diagramToPng } = await import('./io/png');
  return diagramToPng(d, getPrefs().exportScale);
}

export async function exportPng(): Promise<void> {
  try {
    const blob = await makePng();
    if (blob) downloadBlob(blob, `${safeFileName(store.get().diagram.name)}.png`);
  } catch (e) {
    store.showToast(`PNG を作成できませんでした：${errorMessage(e)}`);
  }
}

export async function sharePng(): Promise<void> {
  try {
    const blob = await makePng();
    if (!blob) return;
    const ok = await shareBlob(blob, `${safeFileName(store.get().diagram.name)}.png`, 'image/png');
    if (!ok) downloadBlob(blob, `${safeFileName(store.get().diagram.name)}.png`);
  } catch (e) {
    store.showToast(`PNG を共有できませんでした：${errorMessage(e)}`);
  }
}

export const canCopyPng = (): boolean =>
  typeof ClipboardItem !== 'undefined' && !!navigator.clipboard && typeof navigator.clipboard.write === 'function';

export const canShare = canShareFiles;

export async function copyPng(): Promise<void> {
  try {
    if (store.get().diagram.classes.length === 0) {
      store.showToast('図が空です。');
      return;
    }
    // Safari 対策として、Blob の Promise をそのまま渡す
    const item = new ClipboardItem({
      'image/png': makePng().then((b) => {
        if (!b) throw new Error('empty');
        return b;
      }),
    });
    await navigator.clipboard.write([item]);
    store.showToast('PNG をコピーしました。Word に貼り付けられます。');
  } catch (e) {
    store.showToast(`コピーできませんでした：${errorMessage(e)}`);
  }
}

/** 画面中央付近の空いている場所にクラスを追加する */
export function addClassAtCenter(kind: ClassKind): void {
  const s = store.get();
  const c = viewCenter();
  const rects = [...buildScene(s.diagram, measureText).rects.values()];
  const W = 160;
  const H = 90;
  const gap = 20;
  const free = (x: number, y: number) =>
    rects.every((r) => x + W + gap <= r.x || r.x + r.w + gap <= x || y + H + gap <= r.y || r.y + r.h + gap <= y);
  const x0 = snap(c.x - W / 2);
  const y0 = snap(c.y - H / 2);
  let pos = { x: x0, y: y0 };
  // 中心から外側へ順に空き場所を探す
  search: for (let ring = 0; ring < 40; ring++) {
    for (let i = -ring; i <= ring; i++) {
      for (const [dx, dy] of [[i, -ring], [i, ring], [-ring, i], [ring, i]]) {
        const x = x0 + dx * 40;
        const y = y0 + dy * 40;
        if (free(x, y)) {
          pos = { x, y };
          break search;
        }
      }
    }
  }
  const { diagram, id } = addClass(s.diagram, kind, pos.x, pos.y);
  store.commit(diagram);
  store.set({ selection: { classes: [id], relations: [] }, tool: 'select', pendingSource: null });
}

export function deleteSelection(): void {
  const s = store.get();
  const { classes, relations } = s.selection;
  if (classes.length === 0 && relations.length === 0) return;
  store.commit(deleteItems(s.diagram, classes, relations));
  store.select({ classes: [], relations: [] });
}

export function duplicateSelection(): void {
  const s = store.get();
  if (s.selection.classes.length === 0) return;
  const { diagram, ids } = duplicateClasses(s.diagram, s.selection.classes);
  store.commit(diagram);
  store.select({ classes: ids, relations: [] });
}

let clipboard: ClassNode[] = [];
let pasteCount = 0;

export function copySelection(): void {
  const s = store.get();
  const set = new Set(s.selection.classes);
  clipboard = s.diagram.classes.filter((c) => set.has(c.id));
  pasteCount = 0;
}

export function pasteClipboard(): void {
  if (clipboard.length === 0) return;
  pasteCount++;
  const { diagram, ids } = pasteClasses(store.get().diagram, clipboard, 30 * pasteCount);
  store.commit(diagram);
  store.select({ classes: ids, relations: [] });
}

export function selectAll(): void {
  const d = store.get().diagram;
  store.select({ classes: d.classes.map((c) => c.id), relations: d.relations.map((r) => r.id) });
}

export function nudgeSelection(dx: number, dy: number): void {
  const s = store.get();
  if (s.selection.classes.length === 0) return;
  const set = new Set(s.selection.classes);
  store.commit(
    { ...s.diagram, classes: s.diagram.classes.map((c) => (set.has(c.id) ? { ...c, x: c.x + dx, y: c.y + dy } : c)) },
    'nudge',
  );
}

export function cancelTool(): void {
  const s = store.get();
  if (s.tool !== 'select' || s.pendingSource) {
    store.set({ tool: 'select', pendingSource: null });
  } else {
    store.select({ classes: [], relations: [] });
  }
}
