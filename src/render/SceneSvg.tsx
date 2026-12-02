import type { ReactNode } from 'react';
import type { Diagram } from '../model/types';
import { FONT_SIZE, FONT_STACK } from './measure';
import { LABEL_FONT_SIZE, type RelationShape, type Scene } from './scene';
import type { Point } from './routing';

const INK = '#000';

export const pointsAttr = (pts: Point[]): string => pts.map((p) => `${p.x},${p.y}`).join(' ');

export function RelationGraphic({ shape }: { shape: RelationShape }): ReactNode {
  const { marker, markerPoints } = shape;
  return (
    <g>
      <polyline
        points={pointsAttr(shape.linePoints)}
        fill="none"
        stroke={INK}
        strokeWidth={1}
        strokeDasharray={shape.dashed ? '6 4' : undefined}
        strokeLinejoin="miter"
      />
      {marker === 'arrow' && (
        <polyline points={pointsAttr(markerPoints)} fill="none" stroke={INK} strokeWidth={1} strokeLinejoin="miter" />
      )}
      {(marker === 'triangle' || marker === 'diamond' || marker === 'filledDiamond') && (
        <polygon
          points={pointsAttr(markerPoints)}
          fill={marker === 'filledDiamond' ? INK : '#fff'}
          stroke={INK}
          strokeWidth={1}
          strokeLinejoin="miter"
        />
      )}
      {shape.labels.map((l, i) => (
        <text
          key={i}
          x={l.x}
          y={l.y}
          textAnchor={l.anchor}
          fontFamily={FONT_STACK}
          fontSize={LABEL_FONT_SIZE}
          fill={INK}
        >
          {l.text}
        </text>
      ))}
    </g>
  );
}

export function ClassGraphic({
  scene,
  id,
}: {
  scene: Scene;
  id: string;
}): ReactNode {
  const l = scene.layouts.get(id)!;
  const r = scene.rects.get(id)!;
  return (
    <g transform={`translate(${r.x},${r.y})`}>
      <rect x={0} y={0} width={l.width} height={l.height} fill="#fff" stroke={INK} strokeWidth={1} />
      {l.dividers.map((y, i) => (
        <line key={i} x1={0} y1={y} x2={l.width} y2={y} stroke={INK} strokeWidth={1} />
      ))}
      {l.lines.map((t, i) => (
        <g key={i}>
          <text
            x={t.x}
            y={t.y}
            textAnchor={t.center ? 'middle' : 'start'}
            fontFamily={FONT_STACK}
            fontSize={FONT_SIZE}
            fontStyle={t.italic ? 'italic' : undefined}
            fill={INK}
          >
            {t.text}
          </text>
          {t.underline && (
            <line
              x1={t.center ? t.x - t.width / 2 : t.x}
              y1={t.y + 2}
              x2={t.center ? t.x + t.width / 2 : t.x + t.width}
              y2={t.y + 2}
              stroke={INK}
              strokeWidth={0.9}
            />
          )}
        </g>
      ))}
    </g>
  );
}

/** 図そのもの（編集用の表示を含まない）。PNG 出力にも使う */
export function DiagramGraphic({ diagram, scene }: { diagram: Diagram; scene: Scene }): ReactNode {
  return (
    <g>
      {scene.relations.map((s) => (
        <RelationGraphic key={s.relation.id} shape={s} />
      ))}
      {diagram.classes.map((c) => (
        <ClassGraphic key={c.id} scene={scene} id={c.id} />
      ))}
    </g>
  );
}
