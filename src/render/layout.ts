import type { ClassNode, DiagramSettings, Field, Method } from '../model/types';
import { isExternal, isInterfaceKind } from '../model/types';
import type { Measure } from './measure';

export const LINE_H = 17;
export const PAD_X = 6;
export const PAD_Y = 3;
export const EMPTY_COMPARTMENT_H = 10;
export const MIN_WIDTH = 90;
export const MIN_EXTERNAL_WIDTH = 70;

/** 箱の中の1行 */
export interface TextLine {
  text: string;
  /** 箱の左端からの位置 */
  x: number;
  /** 箱の上端からのベースライン位置 */
  y: number;
  italic: boolean;
  underline: boolean;
  /** 中央揃え（クラス名） */
  center: boolean;
  /** 対応するメンバの ID（クラス名の行は undefined） */
  memberId?: string;
  width: number;
}

export interface ClassLayout {
  width: number;
  height: number;
  lines: TextLine[];
  /** 区画の区切り線の y 座標（箱の上端からの位置） */
  dividers: number[];
  /** 手動で狭められる最小幅 */
  minWidth: number;
  /** 自動で決めた場合の幅 */
  naturalWidth: number;
}

export function fieldText(f: Field, settings: DiagramSettings): string {
  let s = `${f.visibility} ${f.name}`;
  if (f.type.trim()) s += ` : ${f.type.trim()}`;
  if (f.initialValue.trim()) s += ` = ${f.initialValue.trim()}`;
  if (f.isFinal && settings.showReadOnly) s += ' {readOnly}';
  return s;
}

/** メソッドを、折り返し可能な区切りごとの断片に分ける */
export function methodChunks(m: Method, className: string): { head: string; params: string[]; tail: string } {
  const name = m.kind === 'constructor' ? className : m.name;
  const head = `${m.visibility} ${name}(`;
  const params = m.params.map((p, i) => {
    const t = p.type.trim() ? `${p.name} : ${p.type.trim()}` : p.name;
    return i < m.params.length - 1 ? `${t}, ` : t;
  });
  let tail = ')';
  if (m.kind === 'method' && m.returnType.trim()) tail += ` : ${m.returnType.trim()}`;
  return { head, params, tail };
}

export function methodText(m: Method, className: string): string {
  const { head, params, tail } = methodChunks(m, className);
  return head + params.join('') + tail;
}

/** 指定した幅に収まるように、引数の区切りで折り返す */
export function wrapMethod(
  m: Method,
  className: string,
  available: number,
  measure: Measure,
  italic: boolean,
): { lines: string[]; indent: number } {
  const { head, params, tail } = methodChunks(m, className);
  const style = { italic };
  const indent = measure(head, style);
  const full = head + params.join('') + tail;
  if (measure(full, style) <= available || params.length === 0) {
    return { lines: [full], indent };
  }
  // 最後の断片に閉じ括弧と戻り値を付ける
  const pieces = params.slice();
  pieces[pieces.length - 1] += tail;
  const lines: string[] = [];
  let current = head;
  let first = true;
  for (const p of pieces) {
    const candidate = current + p;
    const limit = first ? available : available - indent;
    const curEmpty = first ? current === head : current === '';
    if (measure(candidate.trimEnd(), style) <= limit || curEmpty) {
      current = candidate;
    } else {
      lines.push(current.trimEnd());
      first = false;
      current = p;
    }
  }
  lines.push(current.trimEnd());
  return { lines, indent };
}

/** 折り返しを最大限行ったときに必要な幅 */
function methodMinWidth(m: Method, className: string, measure: Measure, italic: boolean): number {
  const { head, params, tail } = methodChunks(m, className);
  const style = { italic };
  if (params.length === 0) return measure(head + tail, style);
  const indent = measure(head, style);
  const pieces = params.slice();
  pieces[pieces.length - 1] += tail;
  let w = measure((head + pieces[0]).trimEnd(), style);
  for (let i = 1; i < pieces.length; i++) {
    w = Math.max(w, indent + measure(pieces[i].trimEnd(), style));
  }
  return w;
}

export function layoutClass(c: ClassNode, settings: DiagramSettings, measure: Measure): ClassLayout {
  const lines: TextLine[] = [];
  const dividers: number[] = [];
  const external = isExternal(c.kind);
  const nameItalic = c.kind === 'abstract' || isInterfaceKind(c.kind);
  const stereotype = isInterfaceKind(c.kind) ? '<<interface>>' : null;

  // 必要な幅を計算する
  const nameW = Math.max(
    measure(c.name, { italic: nameItalic }),
    stereotype ? measure(stereotype) : 0,
  );
  let natural = nameW;
  let minW = nameW;
  if (!external) {
    for (const f of c.fields) {
      const w = measure(fieldText(f, settings));
      natural = Math.max(natural, w);
      minW = Math.max(minW, w);
    }
    for (const m of c.methods) {
      natural = Math.max(natural, measure(methodText(m, c.name), { italic: m.isAbstract }));
      minW = Math.max(minW, methodMinWidth(m, c.name, measure, m.isAbstract));
    }
  }
  const floor = external ? MIN_EXTERNAL_WIDTH : MIN_WIDTH;
  const naturalWidth = Math.max(floor, Math.ceil(natural + PAD_X * 2 + 2));
  const minWidth = Math.max(floor, Math.ceil(minW + PAD_X * 2 + 2));
  const width = c.width === null ? naturalWidth : Math.max(minWidth, Math.round(c.width));
  const available = width - PAD_X * 2;

  // 名前の区画
  let y = PAD_Y;
  const baseline = (top: number) => top + LINE_H - 4.5;
  if (stereotype) {
    lines.push({ text: stereotype, x: width / 2, y: baseline(y), italic: false, underline: false, center: true, width: measure(stereotype) });
    y += LINE_H;
  }
  lines.push({
    text: c.name,
    x: width / 2,
    y: baseline(y),
    italic: nameItalic,
    underline: false,
    center: true,
    width: measure(c.name, { italic: nameItalic }),
  });
  y += LINE_H + PAD_Y;

  if (external) {
    return { width, height: Math.round(y), lines, dividers, minWidth, naturalWidth };
  }

  // フィールドの区画
  dividers.push(y);
  if (c.fields.length === 0) {
    y += EMPTY_COMPARTMENT_H;
  } else {
    y += PAD_Y;
    for (const f of c.fields) {
      const text = fieldText(f, settings);
      lines.push({ text, x: PAD_X, y: baseline(y), italic: false, underline: f.isStatic, center: false, memberId: f.id, width: measure(text) });
      y += LINE_H;
    }
    y += PAD_Y;
  }

  // メソッドの区画
  dividers.push(y);
  if (c.methods.length === 0) {
    y += EMPTY_COMPARTMENT_H;
  } else {
    y += PAD_Y;
    for (const m of c.methods) {
      const italic = m.isAbstract;
      const { lines: wrapped, indent } = wrapMethod(m, c.name, available, measure, italic);
      wrapped.forEach((text, i) => {
        const x = i === 0 ? PAD_X : PAD_X + indent;
        lines.push({ text, x, y: baseline(y), italic, underline: m.isStatic, center: false, memberId: m.id, width: measure(text, { italic }) });
        y += LINE_H;
      });
    }
    y += PAD_Y;
  }

  return { width, height: Math.round(y), lines, dividers, minWidth, naturalWidth };
}
