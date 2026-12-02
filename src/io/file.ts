import type { Diagram } from '../model/types';
import { parseDiagram, safeFileName, serializeDiagram } from '../model/serialize';

// File System Access API（PC の Chrome / Edge で使える）の最小限の型
interface FsWritable {
  write(data: Blob | string): Promise<void>;
  close(): Promise<void>;
}
export interface FsFileHandle {
  name: string;
  getFile(): Promise<File>;
  createWritable(): Promise<FsWritable>;
}
interface FsPickerWindow {
  showSaveFilePicker?: (opts: unknown) => Promise<FsFileHandle>;
  showOpenFilePicker?: (opts: unknown) => Promise<FsFileHandle[]>;
}
const fsWin = (): FsPickerWindow => window as unknown as FsPickerWindow;

export const supportsFsAccess = (): boolean => typeof fsWin().showSaveFilePicker === 'function';

export const diagramFileName = (d: Diagram): string => `${safeFileName(d.name)}.uml.json`;

const JSON_TYPES = [{ description: 'UML Studio の図', accept: { 'application/json': ['.json'] } }];

/** いま開いているファイル（上書き保存用） */
let currentHandle: FsFileHandle | null = null;

export function forgetFileHandle(): void {
  currentHandle = null;
}

export function hasFileHandle(): boolean {
  return currentHandle !== null;
}

function isAbort(e: unknown): boolean {
  return e instanceof DOMException && e.name === 'AbortError';
}

export function downloadBlob(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/**
 * ファイルに保存する。
 * 戻り値：保存できたら true、キャンセルされたら false
 */
export async function saveDiagramFile(d: Diagram, saveAs: boolean): Promise<boolean> {
  const text = serializeDiagram(d);
  const blob = new Blob([text], { type: 'application/json' });
  if (supportsFsAccess()) {
    try {
      if (!currentHandle || saveAs) {
        currentHandle = await fsWin().showSaveFilePicker!({ suggestedName: diagramFileName(d), types: JSON_TYPES });
      }
      const w = await currentHandle.createWritable();
      await w.write(blob);
      await w.close();
      return true;
    } catch (e) {
      if (isAbort(e)) return false;
      throw e;
    }
  }
  downloadBlob(blob, diagramFileName(d));
  return true;
}

/** スマホの共有機能でファイルを渡す。使えない場合は false */
export async function shareBlob(blob: Blob, name: string, type: string): Promise<boolean> {
  const file = new File([blob], name, { type });
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
  if (!nav.canShare || !nav.canShare({ files: [file] })) return false;
  try {
    await navigator.share({ files: [file], title: name });
  } catch (e) {
    if (!isAbort(e)) throw e;
  }
  return true;
}

export function canShareFiles(): boolean {
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
  if (!nav.canShare) return false;
  try {
    return nav.canShare({ files: [new File(['{}'], 'a.json', { type: 'application/json' })] });
  } catch {
    return false;
  }
}

function pickWithInput(): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,application/json';
    input.onchange = () => resolve(input.files?.[0] ?? null);
    input.addEventListener('cancel', () => resolve(null));
    input.click();
  });
}

/** ファイルを選んで図を読み込む。キャンセルされたら null */
export async function openDiagramFile(): Promise<Diagram | null> {
  if (typeof fsWin().showOpenFilePicker === 'function') {
    try {
      const [h] = await fsWin().showOpenFilePicker!({ types: JSON_TYPES, multiple: false });
      const d = parseDiagram(await (await h.getFile()).text());
      currentHandle = h;
      return d;
    } catch (e) {
      if (isAbort(e)) return null;
      throw e;
    }
  }
  const f = await pickWithInput();
  if (!f) return null;
  const d = parseDiagram(await f.text());
  currentHandle = null;
  return d;
}
