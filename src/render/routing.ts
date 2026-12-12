import type { Relation, RelationKind, RouteOverride, Side } from '../model/types';

export interface Point {
  x: number;
  y: number;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface RoutedRelation {
  id: string;
  points: Point[];
  sourceSide: Side;
  targetSide: Side;
  /** 中央の線分の向き（ドラッグで動かせる座標軸）。動かせる線分がなければ null */
  midAxis: 'x' | 'y' | null;
  mid: number | null;
}

const SIDES: Side[] = ['top', 'right', 'bottom', 'left'];
/** 箱から最初に出る線の最短の長さ */
const STUB = 16;
const MIN_GAP = 10;
const BEND_COST = 24;
const CROSS_COST = 3000;
const PORT_MARGIN = 8;

export const isVertical = (s: Side): boolean => s === 'top' || s === 'bottom';

export function sideDir(s: Side): Point {
  switch (s) {
    case 'top':
      return { x: 0, y: -1 };
    case 'bottom':
      return { x: 0, y: 1 };
    case 'left':
      return { x: -1, y: 0 };
    case 'right':
      return { x: 1, y: 0 };
  }
}

export function portPoint(r: Rect, s: Side, pos: number): Point {
  switch (s) {
    case 'top':
      return { x: r.x + r.w * pos, y: r.y };
    case 'bottom':
      return { x: r.x + r.w * pos, y: r.y + r.h };
    case 'left':
      return { x: r.x, y: r.y + r.h * pos };
    case 'right':
      return { x: r.x + r.w, y: r.y + r.h * pos };
  }
}

/** 点に最も近い箱の辺と、その辺上の位置（0〜1）を求める */
export function nearestSide(r: Rect, p: Point): { side: Side; pos: number } {
  const clamp = (v: number) => Math.min(1, Math.max(0, v));
  const cands: { side: Side; d: number; pos: number }[] = [
    { side: 'top', d: Math.abs(p.y - r.y), pos: clamp((p.x - r.x) / r.w) },
    { side: 'bottom', d: Math.abs(p.y - (r.y + r.h)), pos: clamp((p.x - r.x) / r.w) },
    { side: 'left', d: Math.abs(p.x - r.x), pos: clamp((p.y - r.y) / r.h) },
    { side: 'right', d: Math.abs(p.x - (r.x + r.w)), pos: clamp((p.y - r.y) / r.h) },
  ];
  // 箱の外側にある場合は、外側方向の辺を優先する
  if (p.y < r.y) cands[0].d -= 1e3;
  if (p.y > r.y + r.h) cands[1].d -= 1e3;
  if (p.x < r.x) cands[2].d -= 1e3;
  if (p.x > r.x + r.w) cands[3].d -= 1e3;
  cands.sort((a, b) => a.d - b.d);
  return { side: cands[0].side, pos: cands[0].pos };
}

/** 重複した点と、一直線上の途中の点を取り除く */
export function simplify(pts: Point[]): Point[] {
  const out: Point[] = [];
  for (const p of pts) {
    const q = out[out.length - 1];
    if (q && Math.abs(q.x - p.x) < 0.01 && Math.abs(q.y - p.y) < 0.01) continue;
    out.push({ x: p.x, y: p.y });
  }
  let changed = true;
  while (changed) {
    changed = false;
    for (let i = 1; i < out.length - 1; i++) {
      const a = out[i - 1];
      const b = out[i];
      const c = out[i + 1];
      const colX = Math.abs(a.x - b.x) < 0.01 && Math.abs(b.x - c.x) < 0.01;
      const colY = Math.abs(a.y - b.y) < 0.01 && Math.abs(b.y - c.y) < 0.01;
      if (colX || colY) {
        out.splice(i, 1);
        changed = true;
        break;
      }
    }
  }
  return out;
}

interface Candidate {
  points: Point[];
  midAxis: 'x' | 'y' | null;
  mid: number | null;
}

const add = (p: Point, d: Point, k: number): Point => ({ x: p.x + d.x * k, y: p.y + d.y * k });

/** 2つの接続点を直角の線で結ぶ経路の候補を作る */
export function buildCandidates(p1: Point, s1: Side, p2: Point, s2: Side, mid?: number): Candidate[] {
  const d1 = sideDir(s1);
  const d2 = sideDir(s2);
  const v1 = isVertical(s1);
  const v2 = isVertical(s2);
  const out: Candidate[] = [];

  if (v1 === v2) {
    // 同じ向きの辺どうし：中央に1本の線分を置く（Z字・コ字）
    const ax = v1 ? 'y' : 'x';
    const c1 = v1 ? p1.y : p1.x;
    const c2 = v1 ? p2.y : p2.x;
    const k1 = v1 ? d1.y : d1.x;
    const k2 = v1 ? d2.y : d2.x;
    const at = (m: number): Point[] =>
      v1
        ? [p1, { x: p1.x, y: m }, { x: p2.x, y: m }, p2]
        : [p1, { x: m, y: p1.y }, { x: m, y: p2.y }, p2];
    const facing = k1 > 0 && k2 < 0 ? c2 - c1 >= MIN_GAP * 2 : k1 < 0 && k2 > 0 ? c1 - c2 >= MIN_GAP * 2 : false;
    if (facing) {
      const lo = Math.min(c1 + k1 * MIN_GAP, c2 + k2 * MIN_GAP);
      const hi = Math.max(c1 + k1 * MIN_GAP, c2 + k2 * MIN_GAP);
      const m = mid === undefined ? (c1 + c2) / 2 : Math.min(hi, Math.max(lo, mid));
      out.push({ points: at(m), midAxis: ax, mid: m });
    } else if (k1 === k2) {
      const edge = k1 > 0 ? Math.max(c1, c2) + STUB : Math.min(c1, c2) - STUB;
      const m = mid === undefined ? edge : k1 > 0 ? Math.max(edge - STUB + MIN_GAP, mid) : Math.min(edge + STUB - MIN_GAP, mid);
      out.push({ points: at(m), midAxis: ax, mid: m });
    } else {
      // 向かい合っていない逆向きの辺：横（縦）方向の中央線分でS字に回り込む
      const a = add(p1, d1, STUB);
      const b = add(p2, d2, STUB);
      const oc1 = v1 ? p1.x : p1.y;
      const oc2 = v1 ? p2.x : p2.y;
      const m = mid === undefined ? (oc1 + oc2) / 2 : mid;
      const pts = v1
        ? [p1, a, { x: m, y: a.y }, { x: m, y: b.y }, b, p2]
        : [p1, a, { x: a.x, y: m }, { x: b.x, y: m }, b, p2];
      out.push({ points: pts, midAxis: v1 ? 'x' : 'y', mid: m });
    }
    return out;
  }

  // 縦と横の辺：L字で結べるならL字にする
  const corner = v1 ? { x: p1.x, y: p2.y } : { x: p2.x, y: p1.y };
  const toCorner = v1 ? (corner.y - p1.y) * d1.y : (corner.x - p1.x) * d1.x;
  const fromCorner = v2 ? (corner.y - p2.y) * d2.y : (corner.x - p2.x) * d2.x;
  if (toCorner >= MIN_GAP && fromCorner >= MIN_GAP) {
    out.push({ points: [p1, corner, p2], midAxis: null, mid: null });
  }
  const a = add(p1, d1, STUB);
  const b = add(p2, d2, STUB);
  out.push({ points: [p1, a, { x: b.x, y: a.y }, b, p2], midAxis: null, mid: null });
  out.push({ points: [p1, a, { x: a.x, y: b.y }, b, p2], midAxis: null, mid: null });
  return out;
}

function segmentHitsRect(a: Point, b: Point, r: Rect): boolean {
  const e = 0.5;
  const x1 = r.x + e;
  const y1 = r.y + e;
  const x2 = r.x + r.w - e;
  const y2 = r.y + r.h - e;
  if (Math.abs(a.y - b.y) < 0.01) {
    const lo = Math.min(a.x, b.x);
    const hi = Math.max(a.x, b.x);
    return a.y > y1 && a.y < y2 && hi > x1 && lo < x2;
  }
  const lo = Math.min(a.y, b.y);
  const hi = Math.max(a.y, b.y);
  return a.x > x1 && a.x < x2 && hi > y1 && lo < y2;
}

function pathScore(pts: Point[], rects: Rect[]): number {
  let len = 0;
  let cross = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    len += Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
    for (const r of rects) if (segmentHitsRect(a, b, r)) cross++;
    // 直前の線分を逆戻りする経路は避ける
    if (i > 0) {
      const p = pts[i - 1];
      const dot = (a.x - p.x) * (b.x - a.x) + (a.y - p.y) * (b.y - a.y);
      if (dot < 0) cross++;
    }
  }
  return len + (pts.length - 2) * BEND_COST + cross * CROSS_COST;
}

function kindPenalty(kind: RelationKind, s1: Side, s2: Side): number {
  // 継承・実現は「子の上辺 → 親の下辺」を優先する
  if (kind === 'generalization' || kind === 'realization') {
    return (s1 === 'top' ? 0 : 30) + (s2 === 'bottom' ? 0 : 30);
  }
  return 0;
}

function bestCandidate(cands: Candidate[], rects: Rect[]): { c: Candidate; score: number } {
  let best: { c: Candidate; score: number } | null = null;
  for (const c of cands) {
    const pts = simplify(c.points);
    const score = pathScore(pts, rects);
    if (!best || score < best.score) best = { c: { ...c, points: pts }, score };
  }
  return best!;
}

/** 向かい合う辺の範囲が重なるとき、まっすぐ結べる位置（両端の 0〜1）を返す */
function alignedPos(ra: Rect, s1: Side, rb: Rect, s2: Side): [number, number] | null {
  const faces =
    (s1 === 'top' && s2 === 'bottom' && rb.y + rb.h <= ra.y - MIN_GAP) ||
    (s1 === 'bottom' && s2 === 'top' && rb.y >= ra.y + ra.h + MIN_GAP) ||
    (s1 === 'left' && s2 === 'right' && rb.x + rb.w <= ra.x - MIN_GAP) ||
    (s1 === 'right' && s2 === 'left' && rb.x >= ra.x + ra.w + MIN_GAP);
  if (!faces) return null;
  const v = isVertical(s1);
  const [alo, ahi] = v ? [ra.x, ra.x + ra.w] : [ra.y, ra.y + ra.h];
  const [blo, bhi] = v ? [rb.x, rb.x + rb.w] : [rb.y, rb.y + rb.h];
  const a = Math.max(alo, blo) + PORT_MARGIN;
  const b = Math.min(ahi, bhi) - PORT_MARGIN;
  if (a > b) return null;
  const c = (a + b) / 2;
  return [(c - alo) / (ahi - alo), (c - blo) / (bhi - blo)];
}

interface EndInfo {
  relId: string;
  end: 'source' | 'target';
  classId: string;
  otherClassId: string;
  side: Side;
  pos: number | null;
  fixedPos: boolean;
}

/** 箱の中心から点 toward へ向かう線が、箱の枠と交わる点と辺 */
function borderToward(r: Rect, toward: Point): { p: Point; side: Side } {
  const c = { x: r.x + r.w / 2, y: r.y + r.h / 2 };
  const dx = toward.x - c.x;
  const dy = toward.y - c.y;
  if (dx === 0 && dy === 0) return { p: { x: c.x, y: r.y }, side: 'top' };
  const tx = dx === 0 ? Infinity : r.w / 2 / Math.abs(dx);
  const ty = dy === 0 ? Infinity : r.h / 2 / Math.abs(dy);
  const t = Math.min(tx, ty);
  const side: Side = tx < ty ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'bottom' : 'top';
  return { p: { x: c.x + dx * t, y: c.y + dy * t }, side };
}

/** 斜めの直線で結ぶ。接続位置を手動で指定していればそこを使う */
export function routeStraight(ra: Rect, rb: Rect, o: RouteOverride | null): RoutedRelation & { id: '' } {
  const ca = { x: ra.x + ra.w / 2, y: ra.y + ra.h / 2 };
  const cb = { x: rb.x + rb.w / 2, y: rb.y + rb.h / 2 };
  const fixedA = o?.sourceSide && o.sourcePos !== undefined ? portPoint(ra, o.sourceSide, o.sourcePos) : null;
  const fixedB = o?.targetSide && o.targetPos !== undefined ? portPoint(rb, o.targetSide, o.targetPos) : null;
  const a = fixedA ? { p: fixedA, side: o!.sourceSide! } : borderToward(ra, fixedB ?? cb);
  const b = fixedB ? { p: fixedB, side: o!.targetSide! } : borderToward(rb, fixedA ?? ca);
  return { id: '', points: [a.p, b.p], sourceSide: a.side, targetSide: b.side, midAxis: null, mid: null };
}

/** すべての関係の経路を計算する */
export function routeAll(rects: Map<string, Rect>, relations: Relation[]): Map<string, RoutedRelation> {
  const allRects = [...rects.values()];
  const result = new Map<string, RoutedRelation>();
  const usable = relations.filter((r) => rects.has(r.source) && rects.has(r.target) && r.source !== r.target);
  for (const rel of usable) {
    if (rel.lineStyle !== 'straight') continue;
    result.set(rel.id, { ...routeStraight(rects.get(rel.source)!, rects.get(rel.target)!, rel.route), id: rel.id });
  }
  // 以降は直角の線だけを扱う
  const valid = usable.filter((r) => r.lineStyle !== 'straight');

  // 1. 辺を決める（接続点は辺の中央と仮定）
  const chosen = new Map<string, { s1: Side; s2: Side }>();
  for (const rel of valid) {
    const ra = rects.get(rel.source)!;
    const rb = rects.get(rel.target)!;
    const o: RouteOverride = rel.route ?? {};
    const sides1 = o.sourceSide ? [o.sourceSide] : SIDES;
    const sides2 = o.targetSide ? [o.targetSide] : SIDES;
    let best: { s1: Side; s2: Side; score: number } | null = null;
    for (const s1 of sides1) {
      for (const s2 of sides2) {
        // 向かい合う辺で範囲が重なるなら、まっすぐな線になる位置で評価する
        const al = o.sourcePos === undefined && o.targetPos === undefined ? alignedPos(ra, s1, rb, s2) : null;
        const p1 = portPoint(ra, s1, o.sourcePos ?? al?.[0] ?? 0.5);
        const p2 = portPoint(rb, s2, o.targetPos ?? al?.[1] ?? 0.5);
        const { score } = bestCandidate(buildCandidates(p1, s1, p2, s2), allRects);
        const total = score + kindPenalty(rel.kind, s1, s2);
        if (!best || total < best.score) best = { s1, s2, score: total };
      }
    }
    chosen.set(rel.id, { s1: best!.s1, s2: best!.s2 });
  }

  // 2. 同じ辺につながる線の接続位置を決める
  const ends = new Map<string, EndInfo>();
  const groups = new Map<string, EndInfo[]>();
  for (const rel of valid) {
    const { s1, s2 } = chosen.get(rel.id)!;
    const o = rel.route ?? {};
    const list: EndInfo[] = [
      { relId: rel.id, end: 'source', classId: rel.source, otherClassId: rel.target, side: s1, pos: o.sourcePos ?? null, fixedPos: o.sourcePos !== undefined },
      { relId: rel.id, end: 'target', classId: rel.target, otherClassId: rel.source, side: s2, pos: o.targetPos ?? null, fixedPos: o.targetPos !== undefined },
    ];
    for (const e of list) {
      ends.set(`${e.relId}:${e.end}`, e);
      const key = `${e.classId}:${e.side}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key)!.push(e);
    }
  }
  const center = (id: string) => {
    const r = rects.get(id)!;
    return { x: r.x + r.w / 2, y: r.y + r.h / 2 };
  };
  for (const g of groups.values()) {
    if (g.length < 2) continue;
    const vert = isVertical(g[0].side);
    g.sort((a, b) => {
      const ca = center(a.otherClassId);
      const cb = center(b.otherClassId);
      const d = vert ? ca.x - cb.x : ca.y - cb.y;
      return d !== 0 ? d : a.relId.localeCompare(b.relId);
    });
    // まずは、相手とまっすぐつながる位置を試す
    const [lo, hi] = vert ? [rects.get(g[0].classId)!.x, rects.get(g[0].classId)!.x + rects.get(g[0].classId)!.w] : [rects.get(g[0].classId)!.y, rects.get(g[0].classId)!.y + rects.get(g[0].classId)!.h];
    const desired = g.map((e, i) => {
      if (e.fixedPos && e.pos !== null) return lo + (hi - lo) * e.pos;
      const o = ends.get(`${e.relId}:${e.end === 'source' ? 'target' : 'source'}`)!;
      const og = groups.get(`${o.classId}:${o.side}`)!;
      if (og.length === 1 && !o.fixedPos) {
        const al = alignedPos(rects.get(e.classId)!, e.side, rects.get(o.classId)!, o.side);
        if (al) return lo + (hi - lo) * al[0];
      }
      return lo + ((hi - lo) * (i + 1)) / (g.length + 1);
    });
    const ok = desired.every((v, i) => v >= lo + PORT_MARGIN && v <= hi - PORT_MARGIN && (i === 0 || v - desired[i - 1] >= 16));
    g.forEach((e, i) => {
      if (!e.fixedPos) e.pos = ok ? (desired[i] - lo) / (hi - lo) : (i + 1) / (g.length + 1);
    });
  }
  const other = (e: EndInfo) => ends.get(`${e.relId}:${e.end === 'source' ? 'target' : 'source'}`)!;
  const groupSize = (e: EndInfo) => groups.get(`${e.classId}:${e.side}`)!.length;
  const facing = (a: EndInfo, b: EndInfo): boolean => {
    const ra = rects.get(a.classId)!;
    const rb = rects.get(b.classId)!;
    if (a.side === 'top' && b.side === 'bottom') return rb.y + rb.h <= ra.y;
    if (a.side === 'bottom' && b.side === 'top') return rb.y >= ra.y + ra.h;
    if (a.side === 'left' && b.side === 'right') return rb.x + rb.w <= ra.x;
    if (a.side === 'right' && b.side === 'left') return rb.x >= ra.x + ra.w;
    return false;
  };
  const range = (e: EndInfo): [number, number] => {
    const r = rects.get(e.classId)!;
    return isVertical(e.side) ? [r.x, r.x + r.w] : [r.y, r.y + r.h];
  };
  const toPos = (e: EndInfo, coord: number) => {
    const [lo, hi] = range(e);
    return (coord - lo) / (hi - lo);
  };
  for (const e of ends.values()) {
    if (e.pos !== null) continue;
    const o = other(e);
    const [lo, hi] = range(e);
    if (facing(e, o)) {
      if (o.pos !== null && (groupSize(o) > 1 || o.fixedPos)) {
        const p = portPoint(rects.get(o.classId)!, o.side, o.pos);
        const c = isVertical(e.side) ? p.x : p.y;
        e.pos = c >= lo + PORT_MARGIN && c <= hi - PORT_MARGIN ? toPos(e, c) : 0.5;
      } else if (o.pos === null && groupSize(o) === 1) {
        const [olo, ohi] = range(o);
        const a = Math.max(lo, olo) + PORT_MARGIN;
        const b = Math.min(hi, ohi) - PORT_MARGIN;
        if (a <= b) {
          const c = (a + b) / 2;
          e.pos = toPos(e, c);
          o.pos = toPos(o, c);
        } else {
          e.pos = 0.5;
        }
      } else {
        e.pos = 0.5;
      }
    } else {
      e.pos = 0.5;
    }
  }

  // 3. 経路を作る
  for (const rel of valid) {
    const ra = rects.get(rel.source)!;
    const rb = rects.get(rel.target)!;
    const e1 = ends.get(`${rel.id}:source`)!;
    const e2 = ends.get(`${rel.id}:target`)!;
    const p1 = portPoint(ra, e1.side, e1.pos ?? 0.5);
    const p2 = portPoint(rb, e2.side, e2.pos ?? 0.5);
    const { c } = bestCandidate(buildCandidates(p1, e1.side, p2, e2.side, rel.route?.mid), allRects);
    result.set(rel.id, {
      id: rel.id,
      points: c.points,
      sourceSide: e1.side,
      targetSide: e2.side,
      midAxis: c.midAxis,
      mid: c.mid,
    });
  }
  return result;
}

/** 経路のうち、ドラッグで動かせる中央の線分を探す */
export function findMidSegment(r: RoutedRelation): { a: Point; b: Point } | null {
  if (r.midAxis === null || r.mid === null) return null;
  const pts = r.points;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    if (r.midAxis === 'y' && Math.abs(a.y - b.y) < 0.01 && Math.abs(a.y - r.mid) < 0.5 && Math.abs(a.x - b.x) > 0.01) return { a, b };
    if (r.midAxis === 'x' && Math.abs(a.x - b.x) < 0.01 && Math.abs(a.x - r.mid) < 0.5 && Math.abs(a.y - b.y) > 0.01) return { a, b };
  }
  return null;
}
