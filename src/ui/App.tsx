import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  addClassAtCenter,
  canCopyPng,
  canShare,
  cancelTool,
  copyPng,
  copySelection,
  deleteSelection,
  duplicateSelection,
  exportPng,
  fitAll,
  newDiagram,
  nudgeSelection,
  openFile,
  pasteClipboard,
  quickSave,
  saveFile,
  selectAll,
  shareFile,
  sharePng,
} from '../actions';
import { driveConfigured } from '../config';
import { hasValidToken, wasSignedIn } from '../io/drive';
import { saveToDriveAsNew, signOutDrive, syncNow, checkRemote, unlinkDrive } from '../io/sync';
import { supportsFsAccess } from '../io/file';
import { CLASS_KIND_LABELS, type ClassKind, type RelationKind } from '../model/types';
import { loadDiagramFonts, measureText } from '../render/measure';
import { buildScene } from '../render/scene';
import { TOOL_LABELS, store, toolKind, useApp, type RelationTool, type SyncStatus } from '../store/store';
import { Canvas } from './Canvas';
import { ConflictDialog, DriveOpenDialog, HelpDialog, SettingsDialog } from './Dialogs';
import { Icons, RelationIcon } from './icons';
import { Inspector, inspectorTitle } from './Inspector';
import { Menu, type MenuEntry } from './Menu';

const RELATION_TOOLS: RelationTool[] = ['generalization', 'realization', 'dependency', 'association', 'navAssociation', 'aggregation', 'composition'];

function toolHintText(tool: RelationTool, picking: boolean): string {
  const k: RelationKind = toolKind(tool);
  if (picking) return `${TOOL_LABELS[tool]}：終点のクラスを選んでください`;
  const [from, to] =
    k === 'generalization' ? ['子', '親'] : k === 'realization' ? ['子', 'インターフェース'] : k === 'aggregation' || k === 'composition' ? ['部品', '全体'] : ['使う側', '使われる側'];
  return `${TOOL_LABELS[tool]}：始点のクラスを選んでください（${from} → ${to}）`;
}
const CLASS_KINDS: ClassKind[] = ['class', 'abstract', 'interface'];

function useNarrow(): boolean {
  const q = '(max-width: 760px)';
  const [narrow, setNarrow] = useState(() => window.matchMedia(q).matches);
  useEffect(() => {
    const m = window.matchMedia(q);
    const on = () => setNarrow(m.matches);
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, []);
  return narrow;
}

const SYNC_TEXT: Record<SyncStatus, string> = {
  none: '',
  saved: 'Drive に保存済み',
  saving: '保存中…',
  pending: '未保存の変更あり',
  offline: 'オフライン（あとで保存）',
  needsLogin: 'ログインが必要',
  conflict: '別の端末で更新あり',
  error: '保存に失敗',
};

function SyncIndicator() {
  const status = useApp((s) => s.syncStatus);
  const linked = useApp((s) => !!s.drive);
  if (!linked || status === 'none') return null;
  const action =
    status === 'needsLogin' ? (
      <button className="link-btn" onClick={() => void syncNow(true).then(checkRemote)}>
        ログイン
      </button>
    ) : status === 'error' ? (
      <button className="link-btn" onClick={() => void syncNow(true)}>
        再試行
      </button>
    ) : null;
  return (
    <span className={`sync sync-${status}`} title="Google Drive との同期状態">
      {Icons.cloud}
      <span className="sync-text">{SYNC_TEXT[status]}</span>
      {action}
    </span>
  );
}

export function App() {
  const diagram = useApp((s) => s.diagram);
  const selection = useApp((s) => s.selection);
  const tool = useApp((s) => s.tool);
  const pendingSource = useApp((s) => s.pendingSource);
  const canUndo = useApp((s) => s.past.length > 0);
  const canRedo = useApp((s) => s.future.length > 0);
  const toast = useApp((s) => s.toast);
  const multiSelect = useApp((s) => s.multiSelect);
  const driveLinked = useApp((s) => !!s.drive);
  const narrow = useNarrow();
  const [fontsReady, setFontsReady] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [dialog, setDialog] = useState<null | 'driveOpen' | 'settings' | 'help'>(null);
  const closeDialog = useCallback(() => setDialog(null), []);

  useEffect(() => {
    void loadDiagramFonts().finally(() => {
      setFontsReady(true);
      requestAnimationFrame(fitAll);
    });
  }, []);

  const scene = useMemo(() => buildScene(diagram, measureText), [diagram, fontsReady]);

  const hasSelection = selection.classes.length + selection.relations.length > 0;
  useEffect(() => {
    if (!hasSelection) setSheetOpen(false);
  }, [hasSelection]);

  // キーボードショートカット
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      const typing = t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement || t.isContentEditable;
      const mod = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();
      if (mod && k === 's') {
        e.preventDefault();
        void quickSave();
        return;
      }
      if (typing) return;
      if (mod && k === 'z' && !e.shiftKey) {
        e.preventDefault();
        store.undo();
      } else if (mod && (k === 'y' || (k === 'z' && e.shiftKey))) {
        e.preventDefault();
        store.redo();
      } else if (mod && k === 'c') {
        copySelection();
      } else if (mod && k === 'v') {
        e.preventDefault();
        pasteClipboard();
      } else if (mod && k === 'd') {
        e.preventDefault();
        duplicateSelection();
      } else if (mod && k === 'a') {
        e.preventDefault();
        selectAll();
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        deleteSelection();
      } else if (e.key === 'Escape') {
        cancelTool();
      } else if (e.key.startsWith('Arrow') && store.get().selection.classes.length > 0) {
        e.preventDefault();
        const step = e.shiftKey ? 10 : 1;
        const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
        const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
        nudgeSelection(dx, dy);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const drive = driveConfigured();
  const fileMenu: MenuEntry[] = [
    { label: '新規作成', onSelect: newDiagram },
    { label: 'ファイルを開く…', onSelect: () => void openFile() },
    { label: 'ファイルに保存', hint: driveLinked ? undefined : 'Ctrl+S', onSelect: () => void saveFile(false) },
    { label: '名前を付けてファイルに保存…', onSelect: () => void saveFile(true), hidden: !supportsFsAccess() },
    { label: 'ファイルを共有…', onSelect: () => void shareFile(), hidden: !canShare() },
    'separator',
    { heading: 'Google Drive' },
    { label: 'Drive から開く…', onSelect: () => setDialog('driveOpen'), disabled: !drive },
    { label: driveLinked ? 'Drive に今すぐ保存' : 'Drive に保存（以後は自動保存）', hint: driveLinked ? 'Ctrl+S' : undefined, onSelect: () => void (driveLinked ? syncNow(true) : saveToDriveAsNew()), disabled: !drive },
    { label: 'Drive との同期をやめる', onSelect: unlinkDrive, hidden: !driveLinked },
    { label: 'Google からログアウト', onSelect: () => void signOutDrive(), hidden: !drive || !(hasValidToken() || wasSignedIn()), danger: true },
    'separator',
    { label: '設定…', onSelect: () => setDialog('settings') },
    { label: '使い方…', onSelect: () => setDialog('help') },
  ];
  const pngMenu: MenuEntry[] = [
    { label: 'PNG を保存', onSelect: () => void exportPng() },
    { label: 'PNG をコピー（Word に貼り付け）', onSelect: () => void copyPng(), hidden: !canCopyPng() || narrow },
    { label: 'PNG を共有…', onSelect: () => void sharePng(), hidden: !canShare() },
  ];
  const addMenu: MenuEntry[] = [
    ...CLASS_KINDS.map((k) => ({ label: CLASS_KIND_LABELS[k], onSelect: () => addClassAtCenter(k) })),
    'separator',
    { heading: '標準ライブラリ（名前だけの箱）' },
    { label: 'クラス（Frame、Thread など）', onSelect: () => addClassAtCenter('externalClass') },
    { label: 'インターフェース（Runnable など）', onSelect: () => addClassAtCenter('externalInterface') },
  ];

  const toolHint = tool !== 'select' ? toolHintText(tool, !!pendingSource) : null;

  const tools = (
    <div className="tools" role="toolbar" aria-label="作図ツール">
      <Menu
        button={
          <>
            {Icons.addClass}
            <span className="tb-label">クラス</span>
          </>
        }
        title="クラスを追加"
        items={addMenu}
      />
      <span className="tb-sep" />
      <button className={`tb-btn ${tool === 'select' ? 'active' : ''}`} onClick={() => store.set({ tool: 'select', pendingSource: null })} title="選択">
        {Icons.pointer}
      </button>
      {RELATION_TOOLS.map((k) => (
        <button
          key={k}
          className={`tb-btn rel ${tool === k ? 'active' : ''}`}
          onClick={() => store.set({ tool: tool === k ? 'select' : k, pendingSource: null })}
          title={TOOL_LABELS[k]}
          aria-label={TOOL_LABELS[k]}
        >
          <RelationIcon kind={toolKind(k)} navigable={k === 'navAssociation'} />
        </button>
      ))}
      <span className="tb-sep" />
      {narrow && (
        <button className={`tb-btn ${multiSelect ? 'active' : ''}`} onClick={() => store.set({ multiSelect: !multiSelect })} title="複数選択">
          {Icons.multi}
        </button>
      )}
      <button className="tb-btn" onClick={duplicateSelection} disabled={selection.classes.length === 0} title="複製（Ctrl+D）">
        {Icons.copy}
      </button>
      <button className="tb-btn" onClick={deleteSelection} disabled={!hasSelection} title="削除（Delete）">
        {Icons.trash}
      </button>
      <button className="tb-btn" onClick={fitAll} title="全体を表示">
        {Icons.fit}
      </button>
    </div>
  );

  return (
    <div className={`app ${narrow ? 'narrow' : ''}`}>
      <header className="topbar">
        <Menu button={Icons.menu} title="メニュー" items={fileMenu} />
        <input className="doc-name" value={diagram.name} onChange={(e) => store.commit({ ...diagram, name: e.target.value }, 'diagram-name')} aria-label="図の名前" />
        <SyncIndicator />
        <span className="spacer" />
        <button className="tb-btn" onClick={() => store.undo()} disabled={!canUndo} title="元に戻す（Ctrl+Z）">
          {Icons.undo}
        </button>
        <button className="tb-btn" onClick={() => store.redo()} disabled={!canRedo} title="やり直す（Ctrl+Shift+Z）">
          {Icons.redo}
        </button>
        {!narrow && tools}
        <Menu
          button={
            <>
              {Icons.image}
              <span className="tb-label">PNG</span>
            </>
          }
          title="PNG 出力"
          items={pngMenu}
          align="right"
          className="png-menu"
        />
        {!narrow && (
          <button className="tb-btn" onClick={() => setDialog('help')} title="使い方">
            {Icons.help}
          </button>
        )}
      </header>

      <div className="main">
        <div className="canvas-wrap">
          <Canvas scene={scene} onOpenEditor={() => setSheetOpen(true)} />
          {toolHint && <div className="tool-hint">{toolHint}</div>}
          {diagram.classes.length === 0 && (
            <div className="empty-hint">
              <p>「＋ クラス」からクラスを追加して作図を始めましょう。</p>
              <button className="btn primary" onClick={() => addClassAtCenter('class')}>
                ＋ クラスを追加
              </button>
            </div>
          )}
          {narrow && hasSelection && !sheetOpen && tool === 'select' && (
            <button className="fab" onClick={() => setSheetOpen(true)}>
              {Icons.edit} 編集
            </button>
          )}
        </div>
        {!narrow && (
          <aside className="inspector">
            <h2>{inspectorTitle(selection)}</h2>
            <Inspector scene={scene} />
          </aside>
        )}
      </div>

      {narrow && <nav className="bottombar">{tools}</nav>}

      {narrow && sheetOpen && hasSelection && (
        <div className="sheet">
          <div className="sheet-head">
            <h2>{inspectorTitle(selection)}</h2>
            <button className="btn small" onClick={() => setSheetOpen(false)}>
              閉じる
            </button>
          </div>
          <div className="sheet-body">
            <Inspector scene={scene} />
          </div>
        </div>
      )}

      {dialog === 'driveOpen' && <DriveOpenDialog onClose={closeDialog} />}
      {dialog === 'settings' && <SettingsDialog onClose={closeDialog} />}
      {dialog === 'help' && <HelpDialog onClose={closeDialog} />}
      <ConflictDialog />
      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}
