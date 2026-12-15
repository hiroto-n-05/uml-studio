import type { ClassKind, ClassNode, Diagram, LineStyle, Relation, RelationKind } from './types';
import { cloneClass, newClass, newRelation } from './factory';

export function updateClass(d: Diagram, id: string, fn: (c: ClassNode) => ClassNode): Diagram {
  return { ...d, classes: d.classes.map((c) => (c.id === id ? fn(c) : c)) };
}

export function updateRelation(d: Diagram, id: string, fn: (r: Relation) => Relation): Diagram {
  return { ...d, relations: d.relations.map((r) => (r.id === id ? fn(r) : r)) };
}

export function moveClasses(d: Diagram, ids: Set<string>, origin: Map<string, { x: number; y: number }>, dx: number, dy: number): Diagram {
  return {
    ...d,
    classes: d.classes.map((c) => {
      const o = origin.get(c.id);
      return ids.has(c.id) && o ? { ...c, x: o.x + dx, y: o.y + dy } : c;
    }),
  };
}

/** 既存のクラス名と重ならない名前を作る */
export function uniqueName(d: Diagram, base: string): string {
  const names = new Set(d.classes.map((c) => c.name));
  if (!names.has(base)) return base;
  for (let i = 2; ; i++) if (!names.has(`${base}${i}`)) return `${base}${i}`;
}

const DEFAULT_NAMES: Record<ClassKind, string> = {
  class: 'NewClass',
  abstract: 'AbstractClass',
  interface: 'NewInterface',
  externalClass: 'Object',
  externalInterface: 'Runnable',
};

export function addClass(d: Diagram, kind: ClassKind, x: number, y: number): { diagram: Diagram; id: string } {
  const c = newClass(kind, x, y, uniqueName(d, DEFAULT_NAMES[kind]));
  return { diagram: { ...d, classes: [...d.classes, c] }, id: c.id };
}

export function deleteItems(d: Diagram, classIds: string[], relationIds: string[]): Diagram {
  const cs = new Set(classIds);
  const rs = new Set(relationIds);
  return {
    ...d,
    classes: d.classes.filter((c) => !cs.has(c.id)),
    relations: d.relations.filter((r) => !rs.has(r.id) && !cs.has(r.source) && !cs.has(r.target)),
  };
}

export function duplicateClasses(d: Diagram, ids: string[], offset = 30): { diagram: Diagram; ids: string[] } {
  const set = new Set(ids);
  const copies = d.classes.filter((c) => set.has(c.id)).map((c) => cloneClass(c, offset, offset));
  return { diagram: { ...d, classes: [...d.classes, ...copies] }, ids: copies.map((c) => c.id) };
}

export function pasteClasses(d: Diagram, items: ClassNode[], offset: number): { diagram: Diagram; ids: string[] } {
  const copies = items.map((c) => cloneClass(c, offset, offset));
  return { diagram: { ...d, classes: [...d.classes, ...copies] }, ids: copies.map((c) => c.id) };
}

export function addRelation(
  d: Diagram,
  kind: RelationKind,
  source: string,
  target: string,
  lineStyle: LineStyle = 'orthogonal',
  navigable = false,
): { diagram: Diagram; id: string } | null {
  if (source === target) return null;
  const r = { ...newRelation(kind, source, target), lineStyle };
  r.navigable = kind === 'association' && navigable;
  return { diagram: { ...d, relations: [...d.relations, r] }, id: r.id };
}

/** 選んだ線の形をまとめて変える（手動の調整は元に戻す） */
export function setLineStyle(d: Diagram, ids: string[], lineStyle: LineStyle): Diagram {
  const set = new Set(ids);
  return { ...d, relations: d.relations.map((r) => (set.has(r.id) && r.lineStyle !== lineStyle ? { ...r, lineStyle, route: null } : r)) };
}

export function reverseRelation(r: Relation): Relation {
  return {
    ...r,
    source: r.target,
    target: r.source,
    sourceMultiplicity: r.targetMultiplicity,
    targetMultiplicity: r.sourceMultiplicity,
    sourceRole: r.targetRole,
    targetRole: r.sourceRole,
    route: null,
  };
}

/** クラス名を変えたとき、コンストラクタの名前も合わせる */
export function renameClass(c: ClassNode, name: string): ClassNode {
  return {
    ...c,
    name,
    methods: c.methods.map((m) => (m.kind === 'constructor' ? { ...m, name } : m)),
  };
}

/** 種類を変えたときの調整（インターフェースのメソッドは抽象にする） */
export function changeKind(c: ClassNode, kind: ClassKind): ClassNode {
  const toInterface = kind === 'interface' && c.kind !== 'interface';
  return {
    ...c,
    kind,
    methods: toInterface ? c.methods.map((m) => (m.kind === 'method' ? { ...m, isAbstract: true } : m)) : c.methods,
  };
}

export function moveItem<T>(list: T[], from: number, to: number): T[] {
  if (from === to || from < 0 || to < 0 || from >= list.length || to >= list.length) return list;
  const out = list.slice();
  const [it] = out.splice(from, 1);
  out.splice(to, 0, it);
  return out;
}
