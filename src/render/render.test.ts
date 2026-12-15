import { describe, expect, it } from 'vitest';
import { emptyDiagram, newField, newMethod, newParam, newRelation } from '../model/factory';
import { parseDiagram, serializeDiagram } from '../model/serialize';
import type { ClassNode, Diagram } from '../model/types';
import { fieldText, layoutClass, methodText, wrapMethod } from './layout';
import { approxMeasure } from './measure';
import { addRelation } from '../model/ops';
import { markerFor } from './scene';
import { routeAll, simplify, type Rect } from './routing';
import { buildScene } from './scene';

function cls(id: string, x: number, y: number, extra: Partial<ClassNode> = {}): ClassNode {
  return { id, kind: 'class', name: id, x, y, width: null, fields: [], methods: [], ...extra };
}

describe('メンバの表記', () => {
  it('static final のフィールド', () => {
    const f = { ...newField(), visibility: '+' as const, name: 'HEIGHT', type: 'int', initialValue: '60', isStatic: true, isFinal: true };
    expect(fieldText(f, { showReadOnly: true })).toBe('+ HEIGHT : int = 60 {readOnly}');
    expect(fieldText(f, { showReadOnly: false })).toBe('+ HEIGHT : int = 60');
  });
  it('メソッドとコンストラクタ', () => {
    const m = { ...newMethod(), name: 'update', params: [{ ...newParam(), name: 'o', type: 'Observable' }, { ...newParam(), name: 'arg', type: 'Object' }] };
    expect(methodText(m, 'X')).toBe('+ update(o : Observable, arg : Object) : void');
    const c = { ...m, kind: 'constructor' as const, params: [{ ...newParam(), name: 't', type: 'TimeTick' }] };
    expect(methodText(c, 'DigitalClock')).toBe('+ DigitalClock(t : TimeTick)');
  });
  it('引数の区切りで折り返し、続きは ( の後ろにそろえる', () => {
    const m = {
      ...newMethod(),
      kind: 'constructor' as const,
      params: ['width', 'height', 'depth'].map((n) => ({ ...newParam(), name: n, type: 'int' })),
    };
    const { lines, indent } = wrapMethod(m, 'ElectronicDevice', 200, approxMeasure, false);
    expect(lines.length).toBeGreaterThan(1);
    expect(lines[0].startsWith('+ ElectronicDevice(width : int,')).toBe(true);
    expect(lines[lines.length - 1].endsWith(')')).toBe(true);
    expect(indent).toBe(approxMeasure('+ ElectronicDevice('));
  });
});

describe('クラスの箱', () => {
  it('空の区画も表示する', () => {
    const l = layoutClass(cls('A', 0, 0), { showReadOnly: true }, approxMeasure);
    expect(l.dividers.length).toBe(2);
  });
  it('外部クラスは名前だけ', () => {
    const l = layoutClass(cls('Frame', 0, 0, { kind: 'externalClass' }), { showReadOnly: true }, approxMeasure);
    expect(l.dividers.length).toBe(0);
    expect(l.lines.length).toBe(1);
  });
  it('インターフェースは <<interface>> と斜体の名前', () => {
    const l = layoutClass(cls('Runnable', 0, 0, { kind: 'interface' }), { showReadOnly: true }, approxMeasure);
    expect(l.lines[0].text).toBe('<<interface>>');
    expect(l.lines[1].italic).toBe(true);
  });
  it('手動の幅は最小幅より小さくならない', () => {
    const m = { ...newMethod(), params: [{ ...newParam(), name: 'aaaaaaaa', type: 'String' }] };
    const l = layoutClass(cls('A', 0, 0, { width: 10, methods: [m] }), { showReadOnly: true }, approxMeasure);
    expect(l.width).toBe(l.minWidth);
  });
});

describe('直角の経路', () => {
  const isOrthogonal = (pts: { x: number; y: number }[]) =>
    pts.every((p, i) => i === 0 || Math.abs(p.x - pts[i - 1].x) < 0.01 || Math.abs(p.y - pts[i - 1].y) < 0.01);

  it('真上の親へは、子の上辺から親の下辺へまっすぐつなぐ', () => {
    const rects = new Map<string, Rect>([
      ['parent', { x: 0, y: 0, w: 200, h: 100 }],
      ['child', { x: 20, y: 200, w: 160, h: 80 }],
    ]);
    const r = routeAll(rects, [{ ...newRelation('generalization', 'child', 'parent'), id: 'r' }]).get('r')!;
    expect(r.sourceSide).toBe('top');
    expect(r.targetSide).toBe('bottom');
    expect(r.points.length).toBe(2);
    expect(r.points[0].x).toBe(r.points[1].x);
  });

  it('2つの親を持つ子は、三角を別々にして、それぞれまっすぐつなぐ（図1の形）', () => {
    const rects = new Map<string, Rect>([
      ['iface', { x: 0, y: 140, w: 220, h: 70 }],
      ['device', { x: 300, y: 0, w: 280, h: 230 }],
      ['console', { x: 100, y: 300, w: 380, h: 110 }],
    ]);
    const rels = [
      { ...newRelation('realization', 'console', 'iface'), id: 'r1' },
      { ...newRelation('generalization', 'console', 'device'), id: 'r2' },
    ];
    const res = routeAll(rects, rels);
    const r1 = res.get('r1')!;
    const r2 = res.get('r2')!;
    for (const r of [r1, r2]) {
      expect(r.sourceSide).toBe('top');
      expect(r.targetSide).toBe('bottom');
      expect(r.points.length).toBe(2);
    }
    expect(r1.points[0].x).toBeLessThan(r2.points[0].x);
  });

  it('横に並んだクラスは横の辺でまっすぐつなぐ（図7の依存の形）', () => {
    const rects = new Map<string, Rect>([
      ['a', { x: 0, y: 0, w: 100, h: 60 }],
      ['b', { x: 300, y: 20, w: 100, h: 200 }],
    ]);
    const r = routeAll(rects, [{ ...newRelation('dependency', 'a', 'b'), id: 'r' }]).get('r')!;
    expect(r.sourceSide).toBe('right');
    expect(r.targetSide).toBe('left');
    expect(r.points.length).toBe(2);
  });

  it('重ならない位置にあるクラスは L 字でつなぐ', () => {
    const rects = new Map<string, Rect>([
      ['a', { x: 0, y: 0, w: 100, h: 60 }],
      ['b', { x: 300, y: 100, w: 100, h: 200 }],
    ]);
    const r = routeAll(rects, [{ ...newRelation('dependency', 'a', 'b'), id: 'r' }]).get('r')!;
    expect(r.points.length).toBe(3);
    expect(isOrthogonal(r.points)).toBe(true);
  });

  it('間にある箱を避ける', () => {
    const rects = new Map<string, Rect>([
      ['a', { x: 0, y: 0, w: 100, h: 60 }],
      ['wall', { x: 0, y: 120, w: 100, h: 60 }],
      ['b', { x: 0, y: 260, w: 100, h: 60 }],
    ]);
    const r = routeAll(rects, [{ ...newRelation('association', 'a', 'b'), id: 'r' }]).get('r')!;
    const wall = rects.get('wall')!;
    for (let i = 0; i < r.points.length - 1; i++) {
      const p = r.points[i];
      const q = r.points[i + 1];
      const insideX = Math.min(p.x, q.x) < wall.x + wall.w && Math.max(p.x, q.x) > wall.x;
      const insideY = Math.min(p.y, q.y) < wall.y + wall.h && Math.max(p.y, q.y) > wall.y;
      const vertical = Math.abs(p.x - q.x) < 0.01;
      const horizontal = Math.abs(p.y - q.y) < 0.01;
      const crosses = (vertical && p.x > wall.x && p.x < wall.x + wall.w && insideY) || (horizontal && p.y > wall.y && p.y < wall.y + wall.h && insideX);
      expect(crosses).toBe(false);
    }
    expect(isOrthogonal(r.points)).toBe(true);
  });

  it('手動で指定した中央の位置を使う', () => {
    const rects = new Map<string, Rect>([
      ['p', { x: 0, y: 0, w: 100, h: 50 }],
      ['c', { x: 200, y: 200, w: 100, h: 50 }],
    ]);
    const rel = { ...newRelation('generalization', 'c', 'p'), id: 'r', route: { sourceSide: 'top' as const, targetSide: 'bottom' as const, mid: 120 } };
    const r = routeAll(rects, [rel]).get('r')!;
    expect(r.points.some((p) => p.y === 120)).toBe(true);
  });

  it('斜めの線は、箱の中心どうしを結ぶ向きで枠から枠へ引く', () => {
    const rects = new Map<string, Rect>([
      ['main', { x: 100, y: 0, w: 200, h: 100 }],
      ['left', { x: 0, y: 300, w: 100, h: 60 }],
    ]);
    const rel = { ...newRelation('dependency', 'main', 'left'), id: 'r', lineStyle: 'straight' as const };
    const r = routeAll(rects, [rel]).get('r')!;
    expect(r.points.length).toBe(2);
    expect(r.sourceSide).toBe('bottom');
    expect(r.targetSide).toBe('top');
    expect(r.points[0].y).toBe(100);
    expect(r.points[1].y).toBe(300);
    // 斜めになっている
    expect(r.points[0].x).not.toBe(r.points[1].x);
  });

  it('斜めの線は、直角の線の接続位置の割り振りに影響しない', () => {
    const rects = new Map<string, Rect>([
      ['p', { x: 0, y: 0, w: 200, h: 100 }],
      ['c', { x: 0, y: 300, w: 200, h: 100 }],
      ['x', { x: 400, y: 300, w: 100, h: 100 }],
    ]);
    const res = routeAll(rects, [
      { ...newRelation('generalization', 'c', 'p'), id: 'g' },
      { ...newRelation('dependency', 'x', 'p'), id: 'd', lineStyle: 'straight' as const },
    ]);
    expect(res.get('g')!.points.length).toBe(2);
    expect(res.get('g')!.points[0].x).toBe(res.get('g')!.points[1].x);
  });

  it('一直線上の点は取り除く', () => {
    expect(simplify([{ x: 0, y: 0 }, { x: 0, y: 5 }, { x: 0, y: 10 }, { x: 5, y: 10 }])).toEqual([
      { x: 0, y: 0 },
      { x: 0, y: 10 },
      { x: 5, y: 10 },
    ]);
  });
});

describe('保存形式', () => {
  it('保存して読み込むと同じ図になる', () => {
    const d: Diagram = { ...emptyDiagram('テスト'), classes: [cls('A', 0, 0), cls('B', 100, 200, { width: 150 })] };
    d.relations = [{ ...newRelation('composition', 'A', 'B'), route: { mid: 50 } }];
    expect(parseDiagram(serializeDiagram(d))).toEqual(d);
  });
  it('別の形式は読み込まない', () => {
    expect(() => parseDiagram('{"foo":1}')).toThrow();
    expect(() => parseDiagram('not json')).toThrow();
  });
  it('線の形を保存・読み込みでき、古いファイルは直角になる', () => {
    const d = { ...emptyDiagram(), classes: [cls('A', 0, 0), cls('B', 0, 200)], relations: [{ ...newRelation('dependency', 'A', 'B'), lineStyle: 'straight' as const }] };
    expect(parseDiagram(JSON.stringify(d)).relations[0].lineStyle).toBe('straight');
    const old = JSON.parse(JSON.stringify(d));
    delete old.relations[0].lineStyle;
    expect(parseDiagram(JSON.stringify(old)).relations[0].lineStyle).toBe('orthogonal');
  });

  it('存在しないクラスへの関係は捨てる', () => {
    const d = { ...emptyDiagram(), classes: [cls('A', 0, 0)], relations: [newRelation('dependency', 'A', 'ZZZ')] };
    expect(parseDiagram(JSON.stringify(d)).relations.length).toBe(0);
  });
});

describe('図全体', () => {
  it('記号の分だけ線を短くする', () => {
    const d: Diagram = { ...emptyDiagram(), classes: [cls('P', 0, 0), cls('C', 0, 200)], relations: [{ ...newRelation('generalization', 'C', 'P'), id: 'r' }] };
    const s = buildScene(d, approxMeasure);
    const shape = s.relations[0];
    const tip = shape.route.points[shape.route.points.length - 1];
    const end = shape.linePoints[shape.linePoints.length - 1];
    expect(end.y - tip.y).toBeCloseTo(13);
    expect(shape.markerPoints.length).toBe(3);
  });
});

describe('関連の矢印', () => {
  it('線だけ／矢印付きを選んで作れる', () => {
    const d = emptyDiagram();
    const plain = addRelation(d, 'association', 'a', 'b');
    const nav = addRelation(d, 'association', 'a', 'b', 'orthogonal', true);
    const r0 = plain!.diagram.relations[0];
    const r1 = nav!.diagram.relations[0];
    expect(r0.navigable).toBe(false);
    expect(r1.navigable).toBe(true);
    expect(markerFor(r0.kind, r0.navigable)).toBe(null);
    expect(markerFor(r1.kind, r1.navigable)).toBe('arrow');
    // 関連以外では矢印の指定は無視する
    expect(addRelation(d, 'aggregation', 'a', 'b', 'orthogonal', true)!.diagram.relations[0].navigable).toBe(false);
  });
});
