import type { Diagram, Relation, RelationKind, Side } from '../model/types';
import { hasEndLabels } from '../model/types';
import { layoutClass, type ClassLayout } from './layout';
import type { Measure } from './measure';
import { routeAll, sideDir, type Point, type Rect, type RoutedRelation } from './routing';

export const LABEL_FONT_SIZE = 12;

export type MarkerKind = 'triangle' | 'arrow' | 'diamond' | 'filledDiamond' | null;

export interface EndLabel {
  text: string;
  x: number;
  y: number;
  anchor: 'start' | 'end';
  width: number;
}

export interface RelationShape {
  relation: Relation;
  route: RoutedRelation;
  /** 線として描く点（記号の部分だけ短くしたもの） */
  linePoints: Point[];
  dashed: boolean;
  marker: MarkerKind;
  /** 記号の多角形（矢じりは折れ線） */
  markerPoints: Point[];
  labels: EndLabel[];
}

export interface Scene {
  layouts: Map<string, ClassLayout>;
  rects: Map<string, Rect>;
  relations: RelationShape[];
}

export function markerFor(kind: RelationKind, navigable: boolean): MarkerKind {
  switch (kind) {
    case 'generalization':
    case 'realization':
      return 'triangle';
    case 'dependency':
      return 'arrow';
    case 'association':
      return navigable ? 'arrow' : null;
    case 'aggregation':
      return 'diamond';
    case 'composition':
      return 'filledDiamond';
  }
}

export const isDashed = (k: RelationKind): boolean => k === 'realization' || k === 'dependency';

const TRI_LEN = 13;
const TRI_HALF = 7.5;
const ARROW_LEN = 11;
const ARROW_HALF = 5.5;
const DIA_LEN = 18;
const DIA_HALF = 6;

function markerGeometry(marker: MarkerKind, tip: Point, prev: Point): { points: Point[]; lineEnd: Point } {
  const len = Math.hypot(tip.x - prev.x, tip.y - prev.y) || 1;
  const u = { x: (tip.x - prev.x) / len, y: (tip.y - prev.y) / len };
  const n = { x: -u.y, y: u.x };
  const at = (along: number, across: number): Point => ({
    x: tip.x - u.x * along + n.x * across,
    y: tip.y - u.y * along + n.y * across,
  });
  switch (marker) {
    case 'triangle':
      return { points: [tip, at(TRI_LEN, TRI_HALF), at(TRI_LEN, -TRI_HALF)], lineEnd: at(TRI_LEN, 0) };
    case 'arrow':
      return { points: [at(ARROW_LEN, ARROW_HALF), tip, at(ARROW_LEN, -ARROW_HALF)], lineEnd: tip };
    case 'diamond':
    case 'filledDiamond':
      return {
        points: [tip, at(DIA_LEN / 2, DIA_HALF), at(DIA_LEN, 0), at(DIA_LEN / 2, -DIA_HALF)],
        lineEnd: at(DIA_LEN, 0),
      };
    default:
      return { points: [], lineEnd: tip };
  }
}

function endLabels(p: Point, side: Side, multiplicity: string, role: string, measure: Measure): EndLabel[] {
  const out: EndLabel[] = [];
  const style = undefined;
  const w = (t: string) => measure(t, style) * (LABEL_FONT_SIZE / 13);
  const across = 12;
  const d = sideDir(side);
  if (side === 'top' || side === 'bottom') {
    const y = side === 'top' ? p.y - 5 : p.y + 15;
    if (multiplicity) out.push({ text: multiplicity, x: p.x + across, y, anchor: 'start', width: w(multiplicity) });
    if (role) out.push({ text: role, x: p.x - across, y, anchor: 'end', width: w(role) });
  } else {
    const x = p.x + d.x * 6;
    const anchor = side === 'right' ? 'start' : 'end';
    if (multiplicity) out.push({ text: multiplicity, x, y: p.y - across + 1, anchor, width: w(multiplicity) });
    if (role) out.push({ text: role, x, y: p.y + across + 10, anchor, width: w(role) });
  }
  return out;
}

export function buildScene(d: Diagram, measure: Measure): Scene {
  const layouts = new Map<string, ClassLayout>();
  const rects = new Map<string, Rect>();
  for (const c of d.classes) {
    const l = layoutClass(c, d.settings, measure);
    layouts.set(c.id, l);
    rects.set(c.id, { x: c.x, y: c.y, w: l.width, h: l.height });
  }
  const routes = routeAll(rects, d.relations);
  const relations: RelationShape[] = [];
  for (const rel of d.relations) {
    const route = routes.get(rel.id);
    if (!route) continue;
    const pts = route.points;
    const marker = markerFor(rel.kind, rel.navigable);
    const tip = pts[pts.length - 1];
    const prev = pts[pts.length - 2] ?? pts[0];
    const geo = markerGeometry(marker, tip, prev);
    const linePoints = pts.slice(0, -1).concat([geo.lineEnd]);
    const labels = hasEndLabels(rel.kind)
      ? [
          ...endLabels(pts[0], route.sourceSide, rel.sourceMultiplicity.trim(), rel.sourceRole.trim(), measure),
          ...endLabels(tip, route.targetSide, rel.targetMultiplicity.trim(), rel.targetRole.trim(), measure),
        ]
      : [];
    relations.push({
      relation: rel,
      route,
      linePoints,
      dashed: isDashed(rel.kind),
      marker,
      markerPoints: geo.points,
      labels,
    });
  }
  return { layouts, rects, relations };
}

/** 図全体を囲む範囲 */
export function sceneBounds(scene: Scene): Rect | null {
  let x1 = Infinity;
  let y1 = Infinity;
  let x2 = -Infinity;
  let y2 = -Infinity;
  const addPt = (x: number, y: number) => {
    x1 = Math.min(x1, x);
    y1 = Math.min(y1, y);
    x2 = Math.max(x2, x);
    y2 = Math.max(y2, y);
  };
  for (const r of scene.rects.values()) {
    addPt(r.x, r.y);
    addPt(r.x + r.w, r.y + r.h);
  }
  for (const s of scene.relations) {
    for (const p of s.route.points) addPt(p.x, p.y);
    for (const p of s.markerPoints) addPt(p.x, p.y);
    for (const l of s.labels) {
      const lx = l.anchor === 'start' ? l.x : l.x - l.width;
      addPt(lx, l.y - LABEL_FONT_SIZE);
      addPt(lx + l.width, l.y + 3);
    }
  }
  if (!Number.isFinite(x1)) return null;
  return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
}
