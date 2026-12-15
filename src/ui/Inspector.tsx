import { useRef, useState, type ReactNode, type PointerEvent as RPointerEvent } from 'react';
import { deleteSelection, duplicateSelection } from '../actions';
import { newConstructor, newField, newMethod, newParam } from '../model/factory';
import { changeKind, moveItem, renameClass, reverseRelation, setLineStyle, updateClass, updateRelation } from '../model/ops';
import {
  CLASS_KIND_LABELS,
  LIBRARY_CLASS_NAMES,
  LIBRARY_INTERFACE_NAMES,
  RELATION_LABELS,
  VISIBILITY_LABELS,
  hasEndLabels,
  isExternal,
  type ClassKind,
  type ClassNode,
  type Field,
  type LineStyle,
  type Method,
  type Relation,
  type RelationKind,
  type Visibility,
} from '../model/types';
import type { Scene } from '../render/scene';
import { store, useApp } from '../store/store';
import { RelationIcon } from './icons';

const VIS_LIST: Visibility[] = ['+', '-', '#', '~'];

function commitClass(id: string, fn: (c: ClassNode) => ClassNode, key?: string) {
  store.commit(updateClass(store.get().diagram, id, fn), key);
}
function commitRelation(id: string, fn: (r: Relation) => Relation, key?: string) {
  store.commit(updateRelation(store.get().diagram, id, fn), key);
}

/** ドラッグで並べ替えるための取っ手 */
function useReorder(count: number, onMove: (from: number, to: number) => void) {
  const listRef = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState<{ from: number; over: number } | null>(null);
  const handleProps = (index: number) => ({
    onPointerDown: (e: RPointerEvent<HTMLElement>) => {
      e.preventDefault();
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      setDragging({ from: index, over: index });
    },
    onPointerMove: (e: RPointerEvent<HTMLElement>) => {
      if (!dragging || !listRef.current) return;
      const rows = [...listRef.current.querySelectorAll<HTMLElement>(':scope > [data-row]')];
      let over = rows.length - 1;
      for (let i = 0; i < rows.length; i++) {
        const r = rows[i].getBoundingClientRect();
        if (e.clientY < r.top + r.height / 2) {
          over = i;
          break;
        }
      }
      over = Math.max(0, Math.min(count - 1, over));
      if (over !== dragging.over) setDragging({ ...dragging, over });
    },
    onPointerUp: () => {
      if (dragging && dragging.from !== dragging.over) onMove(dragging.from, dragging.over);
      setDragging(null);
    },
    onPointerCancel: () => setDragging(null),
  });
  return { listRef, dragging, handleProps };
}

function DragHandle(props: ReturnType<ReturnType<typeof useReorder>['handleProps']>) {
  return (
    <span className="drag-handle" title="ドラッグで並べ替え" {...props}>
      ⋮⋮
    </span>
  );
}

function VisSelect({ value, onChange }: { value: Visibility; onChange: (v: Visibility) => void }) {
  return (
    <select className="vis" value={value} onChange={(e) => onChange(e.target.value as Visibility)} title="可視性">
      {VIS_LIST.map((v) => (
        <option key={v} value={v}>
          {VISIBILITY_LABELS[v]}
        </option>
      ))}
    </select>
  );
}

function Check({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="check">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
}

function FieldRow({ c, f, index, handle, dragOver }: { c: ClassNode; f: Field; index: number; handle: ReturnType<ReturnType<typeof useReorder>['handleProps']>; dragOver: boolean }) {
  const [open, setOpen] = useState(false);
  const set = (patch: Partial<Field>, key?: string) =>
    commitClass(c.id, (k) => ({ ...k, fields: k.fields.map((x) => (x.id === f.id ? { ...x, ...patch } : x)) }), key);
  return (
    <div className={`member ${dragOver ? 'drag-over' : ''}`} data-row>
      <div className="member-main">
        <DragHandle {...handle} />
        <VisSelect value={f.visibility} onChange={(v) => set({ visibility: v })} />
        <input className="name" value={f.name} placeholder="名前" onChange={(e) => set({ name: e.target.value }, `f-name:${f.id}`)} aria-label="フィールド名" />
        <span className="colon">:</span>
        <input className="type" value={f.type} placeholder="型" onChange={(e) => set({ type: e.target.value }, `f-type:${f.id}`)} aria-label="型" />
        <button className={`icon-btn small ${open || f.isStatic || f.isFinal || f.initialValue ? 'active' : ''}`} onClick={() => setOpen(!open)} title="詳細">
          {open ? '▴' : '▾'}
        </button>
        <button className="icon-btn small danger" onClick={() => commitClass(c.id, (k) => ({ ...k, fields: k.fields.filter((x) => x.id !== f.id) }))} title="削除">
          ✕
        </button>
      </div>
      {open && (
        <div className="member-detail">
          <label className="inline">
            初期値
            <input value={f.initialValue} placeholder="なし" onChange={(e) => set({ initialValue: e.target.value }, `f-init:${f.id}`)} />
          </label>
          <div className="checks">
            <Check label="static（下線）" checked={f.isStatic} onChange={(v) => set({ isStatic: v })} />
            <Check label="final（{readOnly}）" checked={f.isFinal} onChange={(v) => set({ isFinal: v })} />
          </div>
          <div className="row-moves">
            <button className="btn small" disabled={index === 0} onClick={() => commitClass(c.id, (k) => ({ ...k, fields: moveItem(k.fields, index, index - 1) }))}>
              ↑ 上へ
            </button>
            <button className="btn small" disabled={index === c.fields.length - 1} onClick={() => commitClass(c.id, (k) => ({ ...k, fields: moveItem(k.fields, index, index + 1) }))}>
              ↓ 下へ
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function MethodRow({ c, m, index, handle, dragOver }: { c: ClassNode; m: Method; index: number; handle: ReturnType<ReturnType<typeof useReorder>['handleProps']>; dragOver: boolean }) {
  const [open, setOpen] = useState(false);
  const set = (patch: Partial<Method>, key?: string) =>
    commitClass(c.id, (k) => ({ ...k, methods: k.methods.map((x) => (x.id === m.id ? { ...x, ...patch } : x)) }), key);
  const ctor = m.kind === 'constructor';
  const paramReorder = useReorder(m.params.length, (from, to) => set({ params: moveItem(m.params, from, to) }));
  const signature = `(${m.params.map((p) => p.name + (p.type ? ' : ' + p.type : '')).join(', ')})`;
  return (
    <div className={`member ${dragOver ? 'drag-over' : ''}`} data-row>
      <div className="member-main">
        <DragHandle {...handle} />
        <VisSelect value={m.visibility} onChange={(v) => set({ visibility: v })} />
        {ctor ? (
          <span className="name ctor-name" title="コンストラクタ名はクラス名と同じになります">
            {c.name}
          </span>
        ) : (
          <input className="name" value={m.name} placeholder="名前" onChange={(e) => set({ name: e.target.value }, `m-name:${m.id}`)} aria-label="メソッド名" />
        )}
        {!ctor && (
          <>
            <span className="colon">:</span>
            <input className="type" value={m.returnType} placeholder="戻り値" onChange={(e) => set({ returnType: e.target.value }, `m-ret:${m.id}`)} aria-label="戻り値の型" />
          </>
        )}
        <button className={`icon-btn small ${open ? 'active' : ''}`} onClick={() => setOpen(!open)} title="引数・詳細">
          {open ? '▴' : '▾'}
        </button>
        <button className="icon-btn small danger" onClick={() => commitClass(c.id, (k) => ({ ...k, methods: k.methods.filter((x) => x.id !== m.id) }))} title="削除">
          ✕
        </button>
      </div>
      {!open && (
        <div className="member-sub" onClick={() => setOpen(true)}>
          {ctor ? 'コンストラクタ ' : ''}
          {signature}
          {m.isAbstract ? '  abstract' : ''}
          {m.isStatic ? '  static' : ''}
        </div>
      )}
      {open && (
        <div className="member-detail">
          <div className="detail-title">引数</div>
          <div className="params" ref={paramReorder.listRef}>
            {m.params.map((p, i) => (
              <div className={`param ${paramReorder.dragging?.over === i && paramReorder.dragging.from !== i ? 'drag-over' : ''}`} key={p.id} data-row>
                <DragHandle {...paramReorder.handleProps(i)} />
                <input className="name" value={p.name} placeholder="名前" onChange={(e) => set({ params: m.params.map((x) => (x.id === p.id ? { ...x, name: e.target.value } : x)) }, `p-name:${p.id}`)} aria-label="引数名" />
                <span className="colon">:</span>
                <input className="type" value={p.type} placeholder="型" onChange={(e) => set({ params: m.params.map((x) => (x.id === p.id ? { ...x, type: e.target.value } : x)) }, `p-type:${p.id}`)} aria-label="引数の型" />
                <button className="icon-btn small danger" onClick={() => set({ params: m.params.filter((x) => x.id !== p.id) })} title="引数を削除">
                  ✕
                </button>
              </div>
            ))}
          </div>
          <button className="btn small" onClick={() => set({ params: [...m.params, newParam()] })}>
            ＋ 引数を追加
          </button>
          <div className="checks">
            {!ctor && <Check label="abstract（斜体）" checked={m.isAbstract} onChange={(v) => set({ isAbstract: v })} />}
            {!ctor && <Check label="static（下線）" checked={m.isStatic} onChange={(v) => set({ isStatic: v })} />}
            <label className="check">
              種別
              <select value={m.kind} onChange={(e) => set(e.target.value === 'constructor' ? { kind: 'constructor', name: c.name, isAbstract: false, isStatic: false } : { kind: 'method', returnType: m.returnType || 'void' })}>
                <option value="method">メソッド</option>
                <option value="constructor">コンストラクタ</option>
              </select>
            </label>
          </div>
          <div className="row-moves">
            <button className="btn small" disabled={index === 0} onClick={() => commitClass(c.id, (k) => ({ ...k, methods: moveItem(k.methods, index, index - 1) }))}>
              ↑ 上へ
            </button>
            <button className="btn small" disabled={index === c.methods.length - 1} onClick={() => commitClass(c.id, (k) => ({ ...k, methods: moveItem(k.methods, index, index + 1) }))}>
              ↓ 下へ
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function ClassEditor({ c }: { c: ClassNode }) {
  const fieldsR = useReorder(c.fields.length, (from, to) => commitClass(c.id, (k) => ({ ...k, fields: moveItem(k.fields, from, to) })));
  const methodsR = useReorder(c.methods.length, (from, to) => commitClass(c.id, (k) => ({ ...k, methods: moveItem(k.methods, from, to) })));
  const external = isExternal(c.kind);
  return (
    <div className="inspector-body">
      <label className="block">
        クラス名
        <input
          value={c.name}
          onChange={(e) => commitClass(c.id, (k) => renameClass(k, e.target.value), `c-name:${c.id}`)}
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          list={external ? 'library-names' : undefined}
        />
      </label>
      {external && (
        <datalist id="library-names">
          {(c.kind === 'externalInterface' ? LIBRARY_INTERFACE_NAMES : LIBRARY_CLASS_NAMES).map((n) => (
            <option key={n} value={n} />
          ))}
        </datalist>
      )}
      <label className="block">
        種類
        <select value={c.kind} onChange={(e) => commitClass(c.id, (k) => changeKind(k, e.target.value as ClassKind))}>
          {(Object.keys(CLASS_KIND_LABELS) as ClassKind[]).map((k) => (
            <option key={k} value={k}>
              {CLASS_KIND_LABELS[k]}
            </option>
          ))}
        </select>
      </label>
      {external ? (
        <p className="note">標準ライブラリのクラスは、名前だけの箱で描きます（フィールド欄・メソッド欄なし）。クラス名の欄をタップすると、よく使う名前の候補が出ます。</p>
      ) : (
        <>
          <section>
            <h3>フィールド</h3>
            <div ref={fieldsR.listRef}>
              {c.fields.map((f, i) => (
                <FieldRow key={f.id} c={c} f={f} index={i} handle={fieldsR.handleProps(i)} dragOver={fieldsR.dragging?.over === i && fieldsR.dragging.from !== i} />
              ))}
            </div>
            <button className="btn small" onClick={() => commitClass(c.id, (k) => ({ ...k, fields: [...k.fields, newField()] }))}>
              ＋ フィールドを追加
            </button>
          </section>
          <section>
            <h3>メソッド</h3>
            <div ref={methodsR.listRef}>
              {c.methods.map((m, i) => (
                <MethodRow key={m.id} c={c} m={m} index={i} handle={methodsR.handleProps(i)} dragOver={methodsR.dragging?.over === i && methodsR.dragging.from !== i} />
              ))}
            </div>
            <div className="btn-row">
              <button className="btn small" onClick={() => commitClass(c.id, (k) => ({ ...k, methods: [...k.methods, newConstructor(k.name)] }))}>
                ＋ コンストラクタ
              </button>
              <button className="btn small" onClick={() => commitClass(c.id, (k) => ({ ...k, methods: [...k.methods, newMethod(k.kind === 'interface')] }))}>
                ＋ メソッドを追加
              </button>
            </div>
          </section>
        </>
      )}
      <section>
        <h3>幅</h3>
        {c.width === null ? (
          <p className="note">自動（内容に合わせる）。箱の右端の取っ手をドラッグすると幅を狭められ、長いメソッドは引数の区切りで折り返します。</p>
        ) : (
          <div className="btn-row">
            <span className="note">手動：{Math.round(c.width)}px</span>
            <button className="btn small" onClick={() => commitClass(c.id, (k) => ({ ...k, width: null }))}>
              自動幅に戻す
            </button>
          </div>
        )}
      </section>
      <div className="btn-row footer-actions">
        <button className="btn" onClick={duplicateSelection}>
          複製
        </button>
        <button className="btn danger" onClick={deleteSelection}>
          削除
        </button>
      </div>
    </div>
  );
}

const DIRECTION_HELP: Record<RelationKind, [string, string]> = {
  generalization: ['子クラス', '親クラス'],
  realization: ['実装するクラス', 'インターフェース'],
  dependency: ['使う側', '使われる側'],
  association: ['持つ側', '持たれる側'],
  aggregation: ['部品', '全体（◇の側）'],
  composition: ['部品', '全体（◆の側）'],
};

const MULTIPLICITIES = ['1', '0..1', '0..*', '1..*', '*'];

function RelationEditor({ r, names }: { r: Relation; names: Map<string, string> }) {
  const [a, b] = DIRECTION_HELP[r.kind];
  return (
    <div className="inspector-body">
      <label className="block">
        関係の種類
        <select value={r.kind} onChange={(e) => commitRelation(r.id, (x) => ({ ...x, kind: e.target.value as RelationKind }))}>
          {(Object.keys(RELATION_LABELS) as RelationKind[]).map((k) => (
            <option key={k} value={k}>
              {RELATION_LABELS[k]}
            </option>
          ))}
        </select>
      </label>
      <div className="direction">
        <div>
          <small>{a}</small>
          <strong>{names.get(r.source)}</strong>
        </div>
        <span className="arrow">→</span>
        <div>
          <small>{b}</small>
          <strong>{names.get(r.target)}</strong>
        </div>
      </div>
      <button className="btn small" onClick={() => commitRelation(r.id, reverseRelation)}>
        ⇄ 向きを反転
      </button>
      {r.kind === 'association' && (
        <section>
          <h3>関連の線</h3>
          <div className="seg" role="radiogroup" aria-label="関連の線">
            {[false, true].map((nav) => (
              <button
                key={String(nav)}
                role="radio"
                aria-checked={r.navigable === nav}
                className={`seg-btn ${r.navigable === nav ? 'active' : ''}`}
                onClick={() => commitRelation(r.id, (x) => ({ ...x, navigable: nav }))}
              >
                <RelationIcon kind="association" navigable={nav} />
                {nav ? '矢印付き' : '線だけ'}
              </button>
            ))}
          </div>
          {r.navigable && <p className="note">矢印は「{names.get(r.target)}」側に付きます。逆にしたいときは「向きを反転」を押します。</p>}
        </section>
      )}
      {hasEndLabels(r.kind) && (
        <section>
          <h3>多重度・ロール名（空欄なら表示しない）</h3>
          <datalist id="multiplicities">
            {MULTIPLICITIES.map((m) => (
              <option key={m} value={m} />
            ))}
          </datalist>
          <div className="end-grid">
            <span />
            <small>多重度</small>
            <small>ロール名</small>
            <strong>{names.get(r.source)}側</strong>
            <input list="multiplicities" value={r.sourceMultiplicity} onChange={(e) => commitRelation(r.id, (x) => ({ ...x, sourceMultiplicity: e.target.value }), `sm:${r.id}`)} />
            <input value={r.sourceRole} onChange={(e) => commitRelation(r.id, (x) => ({ ...x, sourceRole: e.target.value }), `sr:${r.id}`)} />
            <strong>{names.get(r.target)}側</strong>
            <input list="multiplicities" value={r.targetMultiplicity} onChange={(e) => commitRelation(r.id, (x) => ({ ...x, targetMultiplicity: e.target.value }), `tm:${r.id}`)} />
            <input value={r.targetRole} onChange={(e) => commitRelation(r.id, (x) => ({ ...x, targetRole: e.target.value }), `tr:${r.id}`)} />
          </div>
        </section>
      )}
      <section>
        <h3>線の形</h3>
        <div className="seg" role="radiogroup" aria-label="線の形">
          {(['orthogonal', 'straight'] as LineStyle[]).map((ls) => (
            <button
              key={ls}
              role="radio"
              aria-checked={r.lineStyle === ls}
              className={`seg-btn ${r.lineStyle === ls ? 'active' : ''}`}
              onClick={() => store.commit(setLineStyle(store.get().diagram, [r.id], ls))}
            >
              {ls === 'orthogonal' ? '直角' : '斜め（直線）'}
            </button>
          ))}
        </div>
        {r.route ? (
          <div className="btn-row">
            <span className="note">手動で調整済み</span>
            <button className="btn small" onClick={() => commitRelation(r.id, (x) => ({ ...x, route: null }))}>
              自動に戻す
            </button>
          </div>
        ) : (
          <p className="note">
            {r.lineStyle === 'straight'
              ? '自動（箱の中心どうしを結ぶ向き）。線の端（●）をドラッグすると接続位置を変えられます。'
              : '自動。線の端（●）をドラッグすると接続位置を、中央の■をドラッグすると折れ曲がる位置を変えられます。'}
          </p>
        )}
      </section>
      <div className="btn-row footer-actions">
        <button className="btn danger" onClick={deleteSelection}>
          削除
        </button>
      </div>
    </div>
  );
}

function DiagramEditor() {
  const d = useApp((s) => s.diagram);
  return (
    <div className="inspector-body">
      <label className="block">
        図の名前（保存するファイル名になります）
        <input value={d.name} onChange={(e) => store.commit({ ...d, name: e.target.value }, 'diagram-name')} />
      </label>
      <div className="checks">
        <Check label="final を {readOnly} で表示する" checked={d.settings.showReadOnly} onChange={(v) => store.commit({ ...d, settings: { ...d.settings, showReadOnly: v } })} />
      </div>
      <div className="hint">
        <h3>使い方</h3>
        <ol>
          <li>「＋ クラス」でクラスを追加し、ここでフィールドとメソッドを入力します。</li>
          <li>上の矢印ボタンで関係の種類を選び、始点 → 終点のクラスの順にクリックします。</li>
          <li>「PNG」で背景が透明な画像を保存・コピーして、Word に貼り付けます。</li>
        </ol>
      </div>
    </div>
  );
}

export function Inspector({ scene }: { scene: Scene }): ReactNode {
  const diagram = useApp((s) => s.diagram);
  const selection = useApp((s) => s.selection);
  void scene;
  if (selection.classes.length === 1 && selection.relations.length === 0) {
    const c = diagram.classes.find((k) => k.id === selection.classes[0]);
    if (c) return <ClassEditor key={c.id} c={c} />;
  }
  if (selection.relations.length === 1 && selection.classes.length === 0) {
    const r = diagram.relations.find((k) => k.id === selection.relations[0]);
    if (r) return <RelationEditor key={r.id} r={r} names={new Map(diagram.classes.map((c) => [c.id, c.name]))} />;
  }
  if (selection.classes.length + selection.relations.length > 1) {
    return (
      <div className="inspector-body">
        <p>
          クラス {selection.classes.length} 個、関係 {selection.relations.length} 本を選択中です。ドラッグでまとめて移動できます。
        </p>
        {selection.relations.length > 0 && (
          <div className="btn-row">
            <span className="note">選んだ線の形：</span>
            <button className="btn small" onClick={() => store.commit(setLineStyle(store.get().diagram, selection.relations, 'orthogonal'))}>
              すべて直角に
            </button>
            <button className="btn small" onClick={() => store.commit(setLineStyle(store.get().diagram, selection.relations, 'straight'))}>
              すべて斜めに
            </button>
          </div>
        )}
        <div className="btn-row footer-actions">
          {selection.classes.length > 0 && (
            <button className="btn" onClick={duplicateSelection}>
              複製
            </button>
          )}
          <button className="btn danger" onClick={deleteSelection}>
            削除
          </button>
        </div>
      </div>
    );
  }
  return <DiagramEditor />;
}

export function inspectorTitle(diagramSel: { classes: string[]; relations: string[] }): string {
  if (diagramSel.classes.length === 1 && diagramSel.relations.length === 0) return 'クラスの編集';
  if (diagramSel.relations.length === 1 && diagramSel.classes.length === 0) return '関係の編集';
  if (diagramSel.classes.length + diagramSel.relations.length > 1) return '複数選択';
  return '図の設定';
}
