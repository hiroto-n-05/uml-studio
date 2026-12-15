import { useEffect, useState } from 'react';
import { confirmDiscard, fitAll } from '../actions';
import { driveConfigured } from '../config';
import type { DriveFileMeta } from '../io/drive';
import { listDriveFiles, openDriveFile, resolveConflict } from '../io/sync';
import { setPrefs, usePrefs } from '../store/prefs';
import { store, useApp } from '../store/store';
import { Modal } from './Menu';

export function DriveOpenDialog({ onClose }: { onClose: () => void }) {
  const [files, setFiles] = useState<DriveFileMeta[] | null>(null);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let alive = true;
    void listDriveFiles().then((f) => {
      if (!alive) return;
      setFiles(f);
      setLoading(false);
      if (f === null) onClose();
    });
    return () => {
      alive = false;
    };
  }, [onClose]);
  return (
    <Modal title="Google Drive から開く" onClose={onClose}>
      {loading && <p>読み込み中…</p>}
      {files && files.length === 0 && <p>このアプリで Drive に保存した図はまだありません。</p>}
      {files && files.length > 0 && (
        <ul className="file-list">
          {files.map((f) => (
            <li key={f.id}>
              <button
                onClick={async () => {
                  if (!confirmDiscard()) return;
                  onClose();
                  await openDriveFile(f.id);
                  requestAnimationFrame(fitAll);
                }}
              >
                <span className="file-name">{f.name.replace(/\.uml\.json$/, '')}</span>
                <span className="file-date">{new Date(f.modifiedTime).toLocaleString('ja-JP')}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <p className="note">Drive の「UML Studio」フォルダに保存されています。このアプリで作ったファイルだけが表示されます。</p>
    </Modal>
  );
}

export function ConflictDialog() {
  const status = useApp((s) => s.syncStatus);
  const [dismissed, setDismissed] = useState(false);
  useEffect(() => {
    if (status !== 'conflict') setDismissed(false);
  }, [status]);
  if (status !== 'conflict' || dismissed) return null;
  return (
    <Modal title="Drive のファイルが別の端末で更新されています" onClose={() => setDismissed(true)}>
      <p>この図は、開いたあとに別の端末（または別のタブ）で Drive に保存されています。どちらを残すか選んでください。</p>
      <div className="choice-list">
        <button className="btn" onClick={() => void resolveConflict('overwrite')}>
          <strong>この端末の内容で上書きする</strong>
          <small>別の端末で保存した内容は失われます</small>
        </button>
        <button className="btn" onClick={() => void resolveConflict('loadRemote')}>
          <strong>Drive の内容を読み込む</strong>
          <small>この端末での未保存の変更は失われます</small>
        </button>
        <button className="btn" onClick={() => void resolveConflict('saveCopy')}>
          <strong>この端末の内容を別の名前で保存する</strong>
          <small>「（コピー）」を付けた新しいファイルとして Drive に保存します</small>
        </button>
      </div>
    </Modal>
  );
}

export function SettingsDialog({ onClose }: { onClose: () => void }) {
  const prefs = usePrefs();
  const d = useApp((s) => s.diagram);
  return (
    <Modal title="設定" onClose={onClose}>
      <div className="settings">
        <label className="check">
          <input type="checkbox" checked={d.settings.showReadOnly} onChange={(e) => store.commit({ ...d, settings: { ...d.settings, showReadOnly: e.target.checked } })} />
          final を <code>{'{readOnly}'}</code> で表示する（この図の設定）
        </label>
        <label className="check">
          <input type="checkbox" checked={prefs.snapToGrid} onChange={(e) => setPrefs({ snapToGrid: e.target.checked })} />
          グリッドに吸着する
        </label>
        <label className="inline">
          新しく作る線の形
          <select value={prefs.lineStyle} onChange={(e) => setPrefs({ lineStyle: e.target.value === 'straight' ? 'straight' : 'orthogonal' })}>
            <option value="orthogonal">直角に折れる線</option>
            <option value="straight">斜めの直線</option>
          </select>
        </label>
        <label className="inline">
          PNG の解像度
          <select value={prefs.exportScale} onChange={(e) => setPrefs({ exportScale: Number(e.target.value) as 2 | 3 | 4 })}>
            <option value={2}>2倍</option>
            <option value={3}>3倍（おすすめ）</option>
            <option value={4}>4倍</option>
          </select>
        </label>
        {!driveConfigured() && <p className="note">Google Drive 連携は、まだ設定されていません（docs/setup-google-drive.md を参照）。</p>}
      </div>
    </Modal>
  );
}

export function HelpDialog({ onClose }: { onClose: () => void }) {
  return (
    <Modal title="使い方" onClose={onClose} wide>
      <div className="help">
        <h3>作図</h3>
        <ul>
          <li>
            <b>クラスの追加</b>：ツールバーの「＋ クラス」から種類を選びます。<code>Frame</code> や <code>Runnable</code> など標準ライブラリのクラスは、メニュー下側の「標準ライブラリ」から追加すると、名前だけの箱になります。
          </li>
          <li>
            <b>編集</b>：クラスを選ぶと編集パネルが開きます（スマホは「編集」ボタン、またはダブルタップ）。
          </li>
          <li>
            <b>関係（矢印）</b>：矢印ボタンで種類を選び、<b>始点 → 終点</b>のクラスの順にクリックします。
            <br />
            汎化・実現は「子 → 親」、依存・関連は「使う側 → 使われる側」、集約・コンポジションは「部品 → 全体」です。関連は「線だけ」と「矢印付き」の2つのボタンがあり、作った後でも編集画面で切り替えられます。
          </li>
          <li>
            <b>線の調整</b>：関係を選ぶと、端の ● で接続位置を、中央の ■ で折れ曲がる位置を変えられます。編集画面の「線の形」で、直角の線と斜めの直線を切り替えられます（範囲選択すれば、まとめて切り替えられます）。
          </li>
          <li>
            <b>幅の変更</b>：クラスを選び、右端の取っ手をドラッグします。長いメソッドは引数の区切りで折り返します。
          </li>
        </ul>
        <h3>画面の操作</h3>
        <table>
          <tbody>
            <tr>
              <th>PC</th>
              <td>ホイールで拡大縮小。背景をドラッグで範囲選択。右ドラッグ・中ドラッグ・Space＋ドラッグでスクロール。</td>
            </tr>
            <tr>
              <th>スマホ</th>
              <td>ピンチで拡大縮小。背景を1本指または2本指でドラッグしてスクロール。複数選択は「複数選択」ボタンを使います。</td>
            </tr>
          </tbody>
        </table>
        <h3>キーボード（PC）</h3>
        <table>
          <tbody>
            <tr>
              <th>Ctrl+Z / Ctrl+Shift+Z（Ctrl+Y）</th>
              <td>元に戻す／やり直す</td>
            </tr>
            <tr>
              <th>Delete / Backspace</th>
              <td>削除</td>
            </tr>
            <tr>
              <th>Ctrl+C / Ctrl+V / Ctrl+D</th>
              <td>コピー／貼り付け／複製</td>
            </tr>
            <tr>
              <th>Ctrl+S</th>
              <td>保存（Drive と同期中は Drive に保存）</td>
            </tr>
            <tr>
              <th>Ctrl+A</th>
              <td>すべて選択</td>
            </tr>
            <tr>
              <th>矢印キー</th>
              <td>選択したクラスを少し動かす（Shift で大きく）</td>
            </tr>
            <tr>
              <th>Esc</th>
              <td>関係の作成をやめる／選択を解除</td>
            </tr>
          </tbody>
        </table>
        <h3>保存と受け渡し</h3>
        <ul>
          <li>編集内容はブラウザ内に自動で保存されます。</li>
          <li>「Drive に保存」すると、以後の変更は自動で Google Drive に保存され、別の端末から「Drive から開く」で続きを編集できます。</li>
          <li>「ファイルに保存」で <code>○○.uml.json</code> として保存し、別の端末の「ファイルを開く」で開くこともできます。</li>
        </ul>
        <p className="note">
          <a href={`${import.meta.env.BASE_URL}privacy.html`} target="_blank" rel="noopener">
            プライバシーポリシー
          </a>
        </p>
      </div>
    </Modal>
  );
}
