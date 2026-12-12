import type {
  ClassKind,
  ClassNode,
  Diagram,
  Field,
  Method,
  Param,
  Relation,
  RelationKind,
  RouteOverride,
  Side,
  Visibility,
} from './types';
import { newId } from './factory';

const VIS: Visibility[] = ['+', '-', '#', '~'];
const KINDS: ClassKind[] = ['class', 'abstract', 'interface', 'externalClass', 'externalInterface'];
const REL_KINDS: RelationKind[] = [
  'generalization',
  'realization',
  'dependency',
  'association',
  'aggregation',
  'composition',
];
const SIDES: Side[] = ['top', 'right', 'bottom', 'left'];

export function serializeDiagram(d: Diagram): string {
  return JSON.stringify(d, null, 2);
}

export class DiagramParseError extends Error {}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown, d = ''): string => (typeof v === 'string' ? v : d);
const num = (v: unknown, d = 0): number => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const bool = (v: unknown, d = false): boolean => (typeof v === 'boolean' ? v : d);
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
function pick<T extends string>(v: unknown, list: readonly T[], d: T): T {
  return list.includes(v as T) ? (v as T) : d;
}

function parseField(v: unknown): Field {
  const o = isObj(v) ? v : {};
  return {
    id: str(o.id) || newId('f'),
    visibility: pick(o.visibility, VIS, '-'),
    name: str(o.name),
    type: str(o.type),
    initialValue: str(o.initialValue),
    isStatic: bool(o.isStatic),
    isFinal: bool(o.isFinal),
  };
}

function parseParam(v: unknown): Param {
  const o = isObj(v) ? v : {};
  return { id: str(o.id) || newId('p'), name: str(o.name), type: str(o.type) };
}

function parseMethod(v: unknown): Method {
  const o = isObj(v) ? v : {};
  return {
    id: str(o.id) || newId('m'),
    visibility: pick(o.visibility, VIS, '+'),
    kind: o.kind === 'constructor' ? 'constructor' : 'method',
    name: str(o.name),
    params: arr(o.params).map(parseParam),
    returnType: str(o.returnType),
    isAbstract: bool(o.isAbstract),
    isStatic: bool(o.isStatic),
  };
}

function parseClass(v: unknown): ClassNode {
  const o = isObj(v) ? v : {};
  const w = o.width;
  return {
    id: str(o.id) || newId('c'),
    kind: pick(o.kind, KINDS, 'class'),
    name: str(o.name, 'Class'),
    x: num(o.x),
    y: num(o.y),
    width: typeof w === 'number' && Number.isFinite(w) && w > 0 ? w : null,
    fields: arr(o.fields).map(parseField),
    methods: arr(o.methods).map(parseMethod),
  };
}

function parseRoute(v: unknown): RouteOverride | null {
  if (!isObj(v)) return null;
  const r: RouteOverride = {};
  if (SIDES.includes(v.sourceSide as Side)) r.sourceSide = v.sourceSide as Side;
  if (SIDES.includes(v.targetSide as Side)) r.targetSide = v.targetSide as Side;
  if (typeof v.sourcePos === 'number') r.sourcePos = Math.min(1, Math.max(0, v.sourcePos));
  if (typeof v.targetPos === 'number') r.targetPos = Math.min(1, Math.max(0, v.targetPos));
  if (typeof v.mid === 'number' && Number.isFinite(v.mid)) r.mid = v.mid;
  return Object.keys(r).length ? r : null;
}

function parseRelation(v: unknown): Relation | null {
  if (!isObj(v)) return null;
  const source = str(v.source);
  const target = str(v.target);
  if (!source || !target) return null;
  return {
    id: str(v.id) || newId('r'),
    kind: pick(v.kind, REL_KINDS, 'association'),
    source,
    target,
    navigable: bool(v.navigable),
    sourceMultiplicity: str(v.sourceMultiplicity),
    targetMultiplicity: str(v.targetMultiplicity),
    sourceRole: str(v.sourceRole),
    targetRole: str(v.targetRole),
    route: parseRoute(v.route),
    lineStyle: v.lineStyle === 'straight' ? 'straight' : 'orthogonal',
  };
}

/** 保存ファイルの JSON を読み込む。形式が違う場合は DiagramParseError を投げる */
export function parseDiagram(text: string): Diagram {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new DiagramParseError('ファイルの内容を読み取れませんでした（JSON 形式ではありません）。');
  }
  if (!isObj(raw) || raw.format !== 'uml-studio') {
    throw new DiagramParseError('UML Studio で保存したファイルではありません。');
  }
  const version = num(raw.version, 1);
  if (version > 1) {
    throw new DiagramParseError(
      'このファイルは新しい版の UML Studio で保存されています。ページを再読み込みして最新版にしてください。',
    );
  }
  const classes = arr(raw.classes).map(parseClass);
  const ids = new Set(classes.map((c) => c.id));
  const relations = arr(raw.relations)
    .map(parseRelation)
    .filter((r): r is Relation => !!r && ids.has(r.source) && ids.has(r.target) && r.source !== r.target);
  const settings = isObj(raw.settings) ? raw.settings : {};
  return {
    format: 'uml-studio',
    version: 1,
    name: str(raw.name, '無題の図') || '無題の図',
    classes,
    relations,
    settings: { showReadOnly: bool(settings.showReadOnly, true) },
  };
}

/** ファイル名に使えない文字を取り除く */
export function safeFileName(name: string): string {
  const s = name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim();
  return s || 'diagram';
}
