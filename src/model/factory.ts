import type {
  ClassKind,
  ClassNode,
  Diagram,
  Field,
  Method,
  Param,
  Relation,
  RelationKind,
} from './types';

let counter = 0;
export function newId(prefix: string): string {
  counter = (counter + 1) % 1e6;
  return `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}${counter.toString(36)}`;
}

export function emptyDiagram(name = '無題の図'): Diagram {
  return {
    format: 'uml-studio',
    version: 1,
    name,
    classes: [],
    relations: [],
    settings: { showReadOnly: true },
  };
}

export function newClass(kind: ClassKind, x: number, y: number, name: string): ClassNode {
  return { id: newId('c'), kind, name, x, y, width: null, fields: [], methods: [] };
}

export function newField(): Field {
  return {
    id: newId('f'),
    visibility: '-',
    name: 'field',
    type: 'int',
    initialValue: '',
    isStatic: false,
    isFinal: false,
  };
}

export function newMethod(isAbstract = false): Method {
  return {
    id: newId('m'),
    visibility: '+',
    kind: 'method',
    name: 'method',
    params: [],
    returnType: 'void',
    isAbstract,
    isStatic: false,
  };
}

export function newConstructor(className: string): Method {
  return {
    id: newId('m'),
    visibility: '+',
    kind: 'constructor',
    name: className,
    params: [],
    returnType: '',
    isAbstract: false,
    isStatic: false,
  };
}

export function newParam(): Param {
  return { id: newId('p'), name: 'arg', type: 'int' };
}

export function newRelation(kind: RelationKind, source: string, target: string): Relation {
  return {
    id: newId('r'),
    kind,
    source,
    target,
    navigable: false,
    sourceMultiplicity: '',
    targetMultiplicity: '',
    sourceRole: '',
    targetRole: '',
    route: null,
    lineStyle: 'orthogonal',
  };
}

/** クラスを複製する（ID を振り直す） */
export function cloneClass(c: ClassNode, dx: number, dy: number): ClassNode {
  return {
    ...c,
    id: newId('c'),
    x: c.x + dx,
    y: c.y + dy,
    fields: c.fields.map((f) => ({ ...f, id: newId('f') })),
    methods: c.methods.map((m) => ({
      ...m,
      id: newId('m'),
      params: m.params.map((p) => ({ ...p, id: newId('p') })),
    })),
  };
}
