import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as RPointerEvent } from 'react';
import { addRelation, moveClasses, updateClass, updateRelation } from '../model/ops';
import type { Diagram, RouteOverride, Side } from '../model/types';
import { ClassGraphic, RelationGraphic, pointsAttr } from '../render/SceneSvg';
import { findMidSegment, nearestSide, type Point, type Rect } from '../render/routing';
import type { Scene } from '../render/scene';
import { getPrefs } from '../store/prefs';
import { store, toolKind, useApp } from '../store/store';
import { getView, setCanvasSize, setView, useView, zoomAt } from '../store/view';

const GRID = 10;
const GUIDE_THRESHOLD = 6;
const TAP_SLOP = 4;

type Drag =
  | { type: 'move'; ids: Set<string>; origin: Map<string, Point>; start: Point; before: Diagram; moved: boolean; primary: string; reselect: string | null }
  | { type: 'marquee'; start: Point; additive: boolean; base: { classes: string[]; relations: string[] } }
  | { type: 'pan'; startScreen: Point; startView: { x: number; y: number }; moved: boolean; clearOnTap: boolean }
  | { type: 'resize'; id: string; startX: number; startWidth: number; minWidth: number; before: Diagram }
  | { type: 'end'; relId: string; which: 'source' | 'target'; before: Diagram }
  | { type: 'mid'; relId: string; axis: 'x' | 'y'; before: Diagram }
  | { type: 'pinch'; startDist: number; startMid: Point; startView: { x: number; y: number; zoom: number } };

interface Guide {
  axis: 'x' | 'y';
  at: number;
  from: number;
  to: number;
}

const snapv = (v: number) => Math.round(v / GRID) * GRID;

function posOnSide(r: Rect, side: Side, p: Point): number {
  const v = side === 'top' || side === 'bottom' ? (p.x - r.x) / r.w : (p.y - r.y) / r.h;
  return Math.min(1, Math.max(0, v));
}

interface Props {
  scene: Scene;
  onOpenEditor: () => void;
}

export function Canvas({ scene, onOpenEditor }: Props) {
  const diagram = useApp((s) => s.diagram);
  const selection = useApp((s) => s.selection);
  const tool = useApp((s) => s.tool);
  const pendingSource = useApp((s) => s.pendingSource);
  const multiSelect = useApp((s) => s.multiSelect);
  const view = useView();
  const svgRef = useRef<SVGSVGElement>(null);
  const dragRef = useRef<Drag | null>(null);
  const pointers = useRef(new Map<number, Point>());
  const spaceDown = useRef(false);
  const lastTap = useRef<{ id: string; at: number } | null>(null);
  const [marquee, setMarquee] = useState<Rect | null>(null);
  const [guides, setGuides] = useState<Guide[]>([]);
  const [size, setSize] = useState({ w: 800, h: 600 });

  useLayoutEffect(() => {
    const el = svgRef.current!;
    const ro = new ResizeObserver(() => {
      const r = el.getBoundingClientRect();
      setSize({ w: r.width, h: r.height });
      setCanvasSize(r.width, r.height);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.code === 'Space' && !(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement)) spaceDown.current = true;
    };
    const up = (e: KeyboardEvent) => {
      if (e.code === 'Space') spaceDown.current = false;
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
    };
  }, []);

  // ホイールで拡大縮小（passive: false にするため手動で登録）
  useEffect(() => {
    const el = svgRef.current!;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
      zoomAt(e.clientX - r.left, e.clientY - r.top, Math.exp(-dy * (e.ctrlKey ? 0.01 : 0.0015)));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  const toScreen = (e: { clientX: number; clientY: number }): Point => {
    const r = svgRef.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const toWorld = (e: { clientX: number; clientY: number }): Point => {
    const s = toScreen(e);
    const v = getView();
    return { x: (s.x - v.x) / v.zoom, y: (s.y - v.y) / v.zoom };
  };

  const hitTarget = (e: RPointerEvent): { kind: string; id: string; extra?: string } | null => {
    const el = (e.target as Element).closest('[data-hit]');
    if (!el) return null;
    return { kind: el.getAttribute('data-hit')!, id: el.getAttribute('data-id') ?? '', extra: el.getAttribute('data-extra') ?? undefined };
  };

  /** 2本指の操作を始める */
  const startPinch = () => {
    const pts = [...pointers.current.values()];
    if (pts.length < 2) return;
    const d = dragRef.current;
    if (d && (d.type === 'move' || d.type === 'resize' || d.type === 'end' || d.type === 'mid')) {
      // 1本目の指で動かしていたものは元に戻す
      store.preview(d.before);
    }
    const [a, b] = pts;
    dragRef.current = {
      type: 'pinch',
      startDist: Math.hypot(a.x - b.x, a.y - b.y) || 1,
      startMid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
      startView: { ...getView() },
    };
    setMarquee(null);
    setGuides([]);
  };

  const onPointerDown = (e: RPointerEvent<SVGSVGElement>) => {
    svgRef.current!.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, toScreen(e));
    if (pointers.current.size >= 2) {
      startPinch();
      return;
    }
    const s = store.get();
    const w = toWorld(e);
    const hit = hitTarget(e);
    const isTouch = e.pointerType === 'touch';
    const panButton = e.button === 1 || e.button === 2 || spaceDown.current;

    if (panButton || (!hit && isTouch && !s.multiSelect && s.tool === 'select')) {
      const v = getView();
      dragRef.current = { type: 'pan', startScreen: toScreen(e), startView: { x: v.x, y: v.y }, moved: false, clearOnTap: !panButton };
      return;
    }

    // 関係を作るモード
    if (s.tool !== 'select') {
      if (hit?.kind === 'class') {
        if (!s.pendingSource) {
          store.set({ pendingSource: hit.id });
        } else if (s.pendingSource !== hit.id) {
          const res = addRelation(s.diagram, toolKind(s.tool), s.pendingSource, hit.id, getPrefs().lineStyle, s.tool === 'navAssociation');
          if (res) {
            store.commit(res.diagram);
            store.set({ tool: 'select', pendingSource: null, selection: { classes: [], relations: [res.id] } });
          }
        }
      } else {
        store.set({ tool: 'select', pendingSource: null });
      }
      return;
    }

    if (hit?.kind === 'resize') {
      const c = s.diagram.classes.find((k) => k.id === hit.id)!;
      const l = scene.layouts.get(hit.id)!;
      dragRef.current = { type: 'resize', id: hit.id, startX: w.x, startWidth: c.width ?? l.width, minWidth: l.minWidth, before: s.diagram };
      return;
    }
    if (hit?.kind === 'end' || hit?.kind === 'mid') {
      const shape = scene.relations.find((r) => r.relation.id === hit.id);
      if (!shape) return;
      // 動かしていない側の接続位置を固定する
      const rel = shape.relation;
      const pts = shape.route.points;
      const ra = scene.rects.get(rel.source)!;
      const rb = scene.rects.get(rel.target)!;
      const frozen: RouteOverride = {
        sourceSide: shape.route.sourceSide,
        sourcePos: posOnSide(ra, shape.route.sourceSide, pts[0]),
        targetSide: shape.route.targetSide,
        targetPos: posOnSide(rb, shape.route.targetSide, pts[pts.length - 1]),
        mid: shape.route.mid ?? undefined,
      };
      const before = s.diagram;
      store.preview(updateRelation(s.diagram, rel.id, (r) => ({ ...r, route: frozen })));
      dragRef.current =
        hit.kind === 'end'
          ? { type: 'end', relId: rel.id, which: hit.extra as 'source' | 'target', before }
          : { type: 'mid', relId: rel.id, axis: shape.route.midAxis!, before };
      return;
    }
    if (hit?.kind === 'class') {
      const additive = e.shiftKey || e.ctrlKey || e.metaKey || s.multiSelect;
      let classes = s.selection.classes;
      let relations = s.selection.relations;
      let reselect: string | null = null;
      if (additive) {
        if (classes.includes(hit.id)) {
          classes = classes.filter((id) => id !== hit.id);
          store.select({ classes, relations });
          return;
        }
        classes = [...classes, hit.id];
      } else if (!classes.includes(hit.id)) {
        classes = [hit.id];
        relations = [];
      } else {
        reselect = hit.id;
      }
      store.select({ classes, relations });
      const ids = new Set(classes);
      const origin = new Map<string, Point>();
      for (const c of s.diagram.classes) if (ids.has(c.id)) origin.set(c.id, { x: c.x, y: c.y });
      dragRef.current = { type: 'move', ids, origin, start: w, before: s.diagram, moved: false, primary: hit.id, reselect };
      // ダブルクリック・ダブルタップで編集画面を開く
      const now = Date.now();
      if (lastTap.current && lastTap.current.id === hit.id && now - lastTap.current.at < 350) onOpenEditor();
      lastTap.current = { id: hit.id, at: now };
      return;
    }
    if (hit?.kind === 'relation') {
      const additive = e.shiftKey || e.ctrlKey || e.metaKey || s.multiSelect;
      const rels = additive
        ? s.selection.relations.includes(hit.id)
          ? s.selection.relations.filter((id) => id !== hit.id)
          : [...s.selection.relations, hit.id]
        : [hit.id];
      store.select({ classes: additive ? s.selection.classes : [], relations: rels });
      const now = Date.now();
      if (lastTap.current && lastTap.current.id === hit.id && now - lastTap.current.at < 350) onOpenEditor();
      lastTap.current = { id: hit.id, at: now };
      return;
    }
    // 背景：範囲選択
    const additive = e.shiftKey || e.ctrlKey || e.metaKey || s.multiSelect;
    const base = additive ? s.selection : { classes: [], relations: [] };
    if (!additive) store.select(base);
    dragRef.current = { type: 'marquee', start: w, additive, base };
  };

  const onPointerMove = (e: RPointerEvent<SVGSVGElement>) => {
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, toScreen(e));
    const d = dragRef.current;
    if (!d) return;
    const w = toWorld(e);
    const s = store.get();
    switch (d.type) {
      case 'pinch': {
        const pts = [...pointers.current.values()];
        if (pts.length < 2) return;
        const [a, b] = pts;
        const dist = Math.hypot(a.x - b.x, a.y - b.y);
        const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        const z = Math.min(4, Math.max(0.2, d.startView.zoom * (dist / d.startDist)));
        const k = z / d.startView.zoom;
        setView({
          x: mid.x - (d.startMid.x - d.startView.x) * k,
          y: mid.y - (d.startMid.y - d.startView.y) * k,
          zoom: z,
        });
        return;
      }
      case 'pan': {
        const sc = toScreen(e);
        const dx = sc.x - d.startScreen.x;
        const dy = sc.y - d.startScreen.y;
        if (Math.abs(dx) + Math.abs(dy) > TAP_SLOP) d.moved = true;
        setView({ ...getView(), x: d.startView.x + dx, y: d.startView.y + dy });
        return;
      }
      case 'move': {
        let dx = w.x - d.start.x;
        let dy = w.y - d.start.y;
        const zoom = getView().zoom;
        if (!d.moved && Math.hypot(dx, dy) * zoom < TAP_SLOP) return;
        d.moved = true;
        const o = d.origin.get(d.primary)!;
        const r = scene.rects.get(d.primary)!;
        if (getPrefs().snapToGrid) {
          dx = snapv(o.x + dx) - o.x;
          dy = snapv(o.y + dy) - o.y;
        }
        // 整列ガイド
        const th = GUIDE_THRESHOLD / zoom;
        const nx = o.x + dx;
        const ny = o.y + dy;
        const xs = [nx, nx + r.w / 2, nx + r.w];
        const ys = [ny, ny + r.h / 2, ny + r.h];
        let bestX: { diff: number; at: number; other: Rect } | null = null;
        let bestY: { diff: number; at: number; other: Rect } | null = null;
        for (const [id, rr] of scene.rects) {
          if (d.ids.has(id)) continue;
          const oxs = [rr.x, rr.x + rr.w / 2, rr.x + rr.w];
          const oys = [rr.y, rr.y + rr.h / 2, rr.y + rr.h];
          for (let i = 0; i < 3; i++) {
            const diffX = oxs[i] - xs[i];
            if (Math.abs(diffX) <= th && (!bestX || Math.abs(diffX) < Math.abs(bestX.diff))) bestX = { diff: diffX, at: oxs[i], other: rr };
            const diffY = oys[i] - ys[i];
            if (Math.abs(diffY) <= th && (!bestY || Math.abs(diffY) < Math.abs(bestY.diff))) bestY = { diff: diffY, at: oys[i], other: rr };
          }
        }
        const g: Guide[] = [];
        if (bestX) {
          dx += bestX.diff;
          const top = Math.min(ny + dy, bestX.other.y);
          const bottom = Math.max(ny + dy + r.h, bestX.other.y + bestX.other.h);
          g.push({ axis: 'x', at: bestX.at, from: top - 10, to: bottom + 10 });
        }
        if (bestY) {
          dy += bestY.diff;
          const left = Math.min(nx + dx, bestY.other.x);
          const right = Math.max(nx + dx + r.w, bestY.other.x + bestY.other.w);
          g.push({ axis: 'y', at: bestY.at, from: left - 10, to: right + 10 });
        }
        setGuides(g);
        store.preview(moveClasses(d.before, d.ids, d.origin, dx, dy));
        return;
      }
      case 'marquee': {
        const r: Rect = {
          x: Math.min(d.start.x, w.x),
          y: Math.min(d.start.y, w.y),
          w: Math.abs(w.x - d.start.x),
          h: Math.abs(w.y - d.start.y),
        };
        setMarquee(r);
        const inside = (b: Rect) => b.x >= r.x && b.y >= r.y && b.x + b.w <= r.x + r.w && b.y + b.h <= r.y + r.h;
        const cls = [...scene.rects].filter(([, b]) => inside(b)).map(([id]) => id);
        const set = new Set(cls);
        const rels = s.diagram.relations.filter((rel) => set.has(rel.source) && set.has(rel.target)).map((rel) => rel.id);
        store.select({
          classes: [...new Set([...d.base.classes, ...cls])],
          relations: [...new Set([...d.base.relations, ...rels])],
        });
        return;
      }
      case 'resize': {
        let width = d.startWidth + (w.x - d.startX);
        if (getPrefs().snapToGrid) width = snapv(width);
        width = Math.max(d.minWidth, width);
        store.preview(updateClass(d.before, d.id, (c) => ({ ...c, width })));
        return;
      }
      case 'end': {
        const rel = s.diagram.relations.find((r) => r.id === d.relId);
        if (!rel) return;
        const classId = d.which === 'source' ? rel.source : rel.target;
        const rect = scene.rects.get(classId)!;
        const { side, pos } = nearestSide(rect, w);
        const q = Math.round(pos * 20) / 20;
        const route: RouteOverride =
          d.which === 'source'
            ? { ...rel.route, sourceSide: side, sourcePos: q, mid: undefined }
            : { ...rel.route, targetSide: side, targetPos: q, mid: undefined };
        store.preview(updateRelation(s.diagram, d.relId, (r) => ({ ...r, route })));
        return;
      }
      case 'mid': {
        const v = d.axis === 'y' ? w.y : w.x;
        const mid = getPrefs().snapToGrid ? Math.round(v / 5) * 5 : v;
        store.preview(updateRelation(s.diagram, d.relId, (r) => ({ ...r, route: { ...r.route, mid } })));
        return;
      }
    }
  };

  const onPointerUp = (e: RPointerEvent<SVGSVGElement>) => {
    pointers.current.delete(e.pointerId);
    const d = dragRef.current;
    if (!d) return;
    if (d.type === 'pinch') {
      if (pointers.current.size === 0) dragRef.current = null;
      return;
    }
    dragRef.current = null;
    switch (d.type) {
      case 'pan':
        if (!d.moved && d.clearOnTap) store.select({ classes: [], relations: [] });
        break;
      case 'move':
        setGuides([]);
        if (d.moved) store.commitFrom(d.before);
        else if (d.reselect) store.select({ classes: [d.reselect], relations: [] });
        break;
      case 'marquee':
        setMarquee(null);
        break;
      case 'resize':
      case 'end':
      case 'mid':
        store.commitFrom(d.before);
        break;
    }
  };

  const onPointerCancel = (e: RPointerEvent<SVGSVGElement>) => {
    pointers.current.delete(e.pointerId);
    const d = dragRef.current;
    if (d && (d.type === 'move' || d.type === 'resize' || d.type === 'end' || d.type === 'mid')) store.preview(d.before);
    dragRef.current = null;
    setMarquee(null);
    setGuides([]);
  };

  const selClasses = new Set(selection.classes);
  const selRelations = new Set(selection.relations);
  const z = view.zoom;
  const singleRel = selection.relations.length === 1 && selection.classes.length === 0 ? scene.relations.find((r) => r.relation.id === selection.relations[0]) : undefined;
  const singleClass = selection.classes.length === 1 && selection.relations.length === 0 ? selection.classes[0] : null;

  // 見えている範囲（グリッド描画用）
  const vx = -view.x / z;
  const vy = -view.y / z;
  const vw = size.w / z;
  const vh = size.h / z;

  return (
    <svg
      ref={svgRef}
      className={`canvas ${tool !== 'select' ? 'tool-relation' : ''}`}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
      onContextMenu={(e) => e.preventDefault()}
    >
      <defs>
        <pattern id="grid" width={GRID} height={GRID} patternUnits="userSpaceOnUse">
          <circle cx={0.5} cy={0.5} r={0.6 / Math.max(z, 0.5)} className="grid-dot" />
        </pattern>
        <pattern id="grid5" width={GRID * 5} height={GRID * 5} patternUnits="userSpaceOnUse">
          <circle cx={0.5} cy={0.5} r={1.1 / Math.max(z, 0.5)} className="grid-dot strong" />
        </pattern>
      </defs>
      <g transform={`translate(${view.x},${view.y}) scale(${z})`}>
        {z >= 0.5 && <rect x={vx} y={vy} width={vw} height={vh} fill="url(#grid)" />}
        <rect x={vx} y={vy} width={vw} height={vh} fill="url(#grid5)" />

        {scene.relations.map((shape) => {
          const id = shape.relation.id;
          const selected = selRelations.has(id);
          return (
            <g key={id}>
              {selected && <polyline points={pointsAttr(shape.route.points)} className="sel-relation" strokeWidth={6 / z} />}
              <RelationGraphic shape={shape} />
              <polyline data-hit="relation" data-id={id} points={pointsAttr(shape.route.points)} className="hit-line" strokeWidth={Math.max(12 / z, 8)} />
            </g>
          );
        })}

        {diagram.classes.map((c) => {
          const r = scene.rects.get(c.id)!;
          const selected = selClasses.has(c.id);
          return (
            <g key={c.id}>
              <ClassGraphic scene={scene} id={c.id} />
              <rect data-hit="class" data-id={c.id} x={r.x} y={r.y} width={r.w} height={r.h} className="hit-box" />
              {selected && <rect x={r.x - 3 / z} y={r.y - 3 / z} width={r.w + 6 / z} height={r.h + 6 / z} className="sel-box" strokeWidth={2 / z} />}
              {pendingSource === c.id && <rect x={r.x - 4 / z} y={r.y - 4 / z} width={r.w + 8 / z} height={r.h + 8 / z} className="pending-box" strokeWidth={2.5 / z} />}
            </g>
          );
        })}

        {singleClass && tool === 'select' && (() => {
          const r = scene.rects.get(singleClass);
          if (!r) return null;
          const hw = 10 / z;
          const hh = Math.min(r.h - 4, 28 / z);
          return (
            <rect
              data-hit="resize"
              data-id={singleClass}
              x={r.x + r.w - hw / 2}
              y={r.y + r.h / 2 - hh / 2}
              width={hw}
              height={hh}
              rx={3 / z}
              className="resize-handle"
              strokeWidth={1 / z}
            >
              <title>ドラッグで幅を変更</title>
            </rect>
          );
        })()}

        {singleRel && tool === 'select' && (() => {
          const pts = singleRel.route.points;
          const id = singleRel.relation.id;
          const rad = 6 / z;
          const mid = findMidSegment(singleRel.route);
          return (
            <g>
              <circle data-hit="end" data-id={id} data-extra="source" cx={pts[0].x} cy={pts[0].y} r={rad} className="end-handle" strokeWidth={1.5 / z} />
              <circle data-hit="end" data-id={id} data-extra="target" cx={pts[pts.length - 1].x} cy={pts[pts.length - 1].y} r={rad} className="end-handle" strokeWidth={1.5 / z} />
              {mid && (
                <rect
                  data-hit="mid"
                  data-id={id}
                  x={(mid.a.x + mid.b.x) / 2 - rad}
                  y={(mid.a.y + mid.b.y) / 2 - rad}
                  width={rad * 2}
                  height={rad * 2}
                  className={`mid-handle ${singleRel.route.midAxis === 'y' ? 'ns' : 'ew'}`}
                  strokeWidth={1.5 / z}
                />
              )}
            </g>
          );
        })()}

        {guides.map((g, i) =>
          g.axis === 'x' ? (
            <line key={i} x1={g.at} y1={g.from} x2={g.at} y2={g.to} className="guide" strokeWidth={1 / z} />
          ) : (
            <line key={i} x1={g.from} y1={g.at} x2={g.to} y2={g.at} className="guide" strokeWidth={1 / z} />
          ),
        )}
        {marquee && <rect x={marquee.x} y={marquee.y} width={marquee.w} height={marquee.h} className="marquee" strokeWidth={1 / z} />}
      </g>
      {multiSelect && (
        <text x={12} y={size.h - 12} className="canvas-hint">
          複数選択モード
        </text>
      )}
    </svg>
  );
}
