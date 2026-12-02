import { driveConfigured } from '../config';
import { parseDiagram, safeFileName, serializeDiagram } from '../model/serialize';
import type { Diagram } from '../model/types';
import { store } from '../store/store';
import * as drive from './drive';
import { forgetFileHandle } from './file';

const SYNC_DELAY = 2500;
let timer: number | null = null;
let running = false;

const fileNameOf = (d: Diagram) => `${safeFileName(d.name)}.uml.json`;

function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/** 変更後、少し待ってから Drive に保存する */
export function scheduleSync(): void {
  const s = store.get();
  if (!s.drive) return;
  if (s.syncStatus !== 'conflict') store.set({ syncStatus: 'pending' });
  if (timer !== null) clearTimeout(timer);
  timer = window.setTimeout(() => {
    timer = null;
    void syncNow(false);
  }, SYNC_DELAY);
}

/**
 * Drive に保存する。
 * interactive = true のときは、必要ならログイン画面を出す（ボタン操作から呼ぶ）。
 */
export async function syncNow(interactive: boolean): Promise<void> {
  const s = store.get();
  if (!s.drive || running) return;
  if (s.syncStatus === 'conflict' && !interactive) return;
  if (!s.driveDirty) {
    store.set({ syncStatus: 'saved' });
    return;
  }
  if (!navigator.onLine) {
    store.set({ syncStatus: 'offline' });
    return;
  }
  if (!drive.hasValidToken()) {
    if (!interactive) {
      store.set({ syncStatus: 'needsLogin' });
      return;
    }
    try {
      await drive.signIn();
    } catch (e) {
      store.set({ syncStatus: 'needsLogin' });
      store.showToast(errorMessage(e));
      return;
    }
  }
  running = true;
  const link = s.drive;
  const snapshot = s.diagram;
  store.set({ syncStatus: 'saving' });
  try {
    const meta = await drive.getMeta(link.fileId);
    if (meta.modifiedTime !== link.modifiedTime) {
      store.set({ syncStatus: 'conflict' });
      return;
    }
    const res = await drive.updateFile(link.fileId, fileNameOf(snapshot), serializeDiagram(snapshot));
    const changed = store.get().diagram !== snapshot;
    store.set({
      drive: { fileId: link.fileId, modifiedTime: res.modifiedTime },
      driveDirty: changed,
      syncStatus: changed ? 'pending' : 'saved',
    });
    if (changed) scheduleSync();
  } catch (e) {
    handleError(e);
  } finally {
    running = false;
  }
}

function handleError(e: unknown): void {
  if (e instanceof drive.DriveAuthError) {
    store.set({ syncStatus: 'needsLogin' });
  } else if (e instanceof drive.DriveNotFoundError) {
    store.set({ drive: null, syncStatus: 'none' });
    store.showToast(`${e.message} 図は端末内に残っています。必要なら「Drive に保存」し直してください。`);
  } else if (!navigator.onLine) {
    store.set({ syncStatus: 'offline' });
  } else {
    store.set({ syncStatus: 'error' });
    store.showToast(errorMessage(e));
  }
}

/** 他の端末で更新されていないか確認し、未保存の変更がなければ最新の内容を読み込む */
export async function checkRemote(): Promise<void> {
  const s = store.get();
  if (!s.drive || running || !navigator.onLine || !drive.hasValidToken()) return;
  if (s.syncStatus === 'conflict') return;
  running = true;
  try {
    const meta = await drive.getMeta(s.drive.fileId);
    if (meta.modifiedTime === s.drive.modifiedTime) return;
    if (store.get().driveDirty) {
      store.set({ syncStatus: 'conflict' });
      return;
    }
    const d = parseDiagram(await drive.download(meta.id));
    store.replaceDiagram(d, { drive: { fileId: meta.id, modifiedTime: meta.modifiedTime } });
    store.showToast('Drive から最新の内容を読み込みました。');
  } catch (e) {
    handleError(e);
  } finally {
    running = false;
  }
}

async function ensureLogin(): Promise<boolean> {
  if (drive.hasValidToken()) return true;
  try {
    await drive.signIn();
    return true;
  } catch (e) {
    store.showToast(errorMessage(e));
    return false;
  }
}

/** いまの図を Drive に新しいファイルとして保存し、以後は自動で同期する */
export async function saveToDriveAsNew(nameSuffix = ''): Promise<void> {
  if (!(await ensureLogin())) return;
  const s = store.get();
  const d = nameSuffix ? { ...s.diagram, name: s.diagram.name + nameSuffix } : s.diagram;
  store.set({ syncStatus: 'saving' });
  try {
    const meta = await drive.createFile(fileNameOf(d), serializeDiagram(d));
    forgetFileHandle();
    const changed = store.get().diagram !== s.diagram;
    if (nameSuffix) store.commit({ ...store.get().diagram, name: d.name });
    store.set({ drive: { fileId: meta.id, modifiedTime: meta.modifiedTime }, driveDirty: changed || !!nameSuffix, syncStatus: 'saved' });
    if (changed || nameSuffix) scheduleSync();
    store.showToast('Google Drive の「UML Studio」フォルダに保存しました。以後の変更は自動で保存されます。');
  } catch (e) {
    handleError(e);
  }
}

export async function listDriveFiles(): Promise<drive.DriveFileMeta[] | null> {
  if (!(await ensureLogin())) return null;
  try {
    return await drive.listFiles();
  } catch (e) {
    handleError(e);
    return null;
  }
}

export async function openDriveFile(id: string): Promise<void> {
  if (!(await ensureLogin())) return;
  try {
    const meta = await drive.getMeta(id);
    const d = parseDiagram(await drive.download(id));
    forgetFileHandle();
    store.replaceDiagram(d, { drive: { fileId: id, modifiedTime: meta.modifiedTime } });
  } catch (e) {
    handleError(e);
  }
}

/** 競合したときの解決方法 */
export async function resolveConflict(choice: 'overwrite' | 'loadRemote' | 'saveCopy'): Promise<void> {
  const s = store.get();
  if (!s.drive) return;
  if (!(await ensureLogin())) return;
  try {
    if (choice === 'overwrite') {
      const meta = await drive.getMeta(s.drive.fileId);
      store.set({ drive: { fileId: meta.id, modifiedTime: meta.modifiedTime }, driveDirty: true, syncStatus: 'pending' });
      await syncNow(true);
    } else if (choice === 'loadRemote') {
      const meta = await drive.getMeta(s.drive.fileId);
      const d = parseDiagram(await drive.download(meta.id));
      store.replaceDiagram(d, { drive: { fileId: meta.id, modifiedTime: meta.modifiedTime } });
    } else {
      store.set({ drive: null, syncStatus: 'none' });
      await saveToDriveAsNew('（コピー）');
    }
  } catch (e) {
    handleError(e);
  }
}

/** Drive との連携を解除する（図は端末内に残る） */
export function unlinkDrive(): void {
  store.set({ drive: null, driveDirty: false, syncStatus: 'none' });
}

export async function signOutDrive(): Promise<void> {
  await drive.signOut();
  unlinkDrive();
  store.showToast('Google からログアウトしました。');
}

export function initSync(): void {
  if (!driveConfigured()) return;
  store.onDiagramChange = scheduleSync;
  window.addEventListener('online', () => {
    void syncNow(false).then(checkRemote);
  });
  window.addEventListener('offline', () => {
    if (store.get().drive) store.set({ syncStatus: 'offline' });
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void checkRemote();
    else store.flushAutosave();
  });
  const s = store.get();
  if (s.drive) {
    if (!drive.hasValidToken()) store.set({ syncStatus: 'needsLogin' });
    else if (s.driveDirty) void syncNow(false);
    else void checkRemote();
  }
}
