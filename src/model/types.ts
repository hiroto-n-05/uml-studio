/** 可視性：+ public / - private / # protected / ~ package */
export type Visibility = '+' | '-' | '#' | '~';

export type ClassKind =
  | 'class'
  | 'abstract'
  | 'interface'
  | 'externalClass'
  | 'externalInterface';

export interface Field {
  id: string;
  visibility: Visibility;
  name: string;
  type: string;
  initialValue: string;
  isStatic: boolean;
  isFinal: boolean;
}

export interface Param {
  id: string;
  name: string;
  type: string;
}

export interface Method {
  id: string;
  visibility: Visibility;
  kind: 'method' | 'constructor';
  name: string;
  params: Param[];
  returnType: string;
  isAbstract: boolean;
  isStatic: boolean;
}

export interface ClassNode {
  id: string;
  kind: ClassKind;
  name: string;
  x: number;
  y: number;
  /** 手動で指定した幅。null のときは内容に合わせて自動で決める */
  width: number | null;
  fields: Field[];
  methods: Method[];
}

export type RelationKind =
  | 'generalization'
  | 'realization'
  | 'dependency'
  | 'association'
  | 'aggregation'
  | 'composition';

export type Side = 'top' | 'right' | 'bottom' | 'left';

/** 手動で調整した経路。未指定の項目は自動で決める */
export interface RouteOverride {
  sourceSide?: Side;
  /** 辺上の位置（0〜1） */
  sourcePos?: number;
  targetSide?: Side;
  targetPos?: number;
  /** 中央の線分の座標（縦→横→縦なら y、横→縦→横なら x） */
  mid?: number;
}

/** 線の形：直角に折れる線／斜めの直線 */
export type LineStyle = 'orthogonal' | 'straight';

export interface Relation {
  id: string;
  kind: RelationKind;
  /** 汎化・実現は子、依存・関連は使う側、集約・コンポジションは部品 */
  source: string;
  /** 汎化・実現は親、依存・関連は使われる側、集約・コンポジションは全体 */
  target: string;
  /** 関連のときだけ使う：参照先に矢じりを付けるか */
  navigable: boolean;
  sourceMultiplicity: string;
  targetMultiplicity: string;
  sourceRole: string;
  targetRole: string;
  route: RouteOverride | null;
  lineStyle: LineStyle;
}

export interface DiagramSettings {
  /** final を {readOnly} で表示するか */
  showReadOnly: boolean;
}

export interface Diagram {
  format: 'uml-studio';
  version: 1;
  name: string;
  classes: ClassNode[];
  relations: Relation[];
  settings: DiagramSettings;
}

export const RELATION_LABELS: Record<RelationKind, string> = {
  generalization: '汎化（継承）',
  realization: '実現（implements）',
  dependency: '依存',
  association: '関連',
  aggregation: '集約',
  composition: 'コンポジション',
};

export const CLASS_KIND_LABELS: Record<ClassKind, string> = {
  class: 'クラス',
  abstract: '抽象クラス',
  interface: 'インターフェース',
  externalClass: '標準ライブラリのクラス（名前だけ）',
  externalInterface: '標準ライブラリのインターフェース（名前だけ）',
};

export const VISIBILITY_LABELS: Record<Visibility, string> = {
  '+': '+ public',
  '-': '- private',
  '#': '# protected',
  '~': '~ package',
};

/** 名前の入力候補（Java の講義でよく使う標準ライブラリ） */
export const LIBRARY_CLASS_NAMES = [
  'Object', 'String', 'Thread', 'Exception', 'RuntimeException',
  'Frame', 'Panel', 'Canvas', 'Applet', 'JFrame', 'JPanel', 'JButton',
  'Observable', 'WindowAdapter', 'MouseAdapter', 'KeyAdapter',
  'ArrayList', 'HashMap', 'Random', 'Scanner',
];
export const LIBRARY_INTERFACE_NAMES = [
  'Runnable', 'Observer', 'Comparable', 'Comparator', 'Iterable', 'Cloneable', 'Serializable',
  'ActionListener', 'MouseListener', 'MouseMotionListener', 'KeyListener', 'WindowListener',
  'List', 'Map', 'Collection',
];

export function isExternal(kind: ClassKind): boolean {
  return kind === 'externalClass' || kind === 'externalInterface';
}

export function isInterfaceKind(kind: ClassKind): boolean {
  return kind === 'interface' || kind === 'externalInterface';
}

/** 多重度・ロール名を付けられる関係か */
export function hasEndLabels(kind: RelationKind): boolean {
  return kind === 'association' || kind === 'aggregation' || kind === 'composition';
}
