import type { ReactNode } from 'react';
import type { RelationKind } from '../model/types';

const S = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, strokeLinejoin: 'round' as const, strokeLinecap: 'round' as const };

export function RelationIcon({ kind, navigable = false }: { kind: RelationKind; navigable?: boolean }): ReactNode {
  const dashed = kind === 'realization' || kind === 'dependency';
  const line = <line x1={3} y1={12} x2={kind === 'generalization' || kind === 'realization' ? 19 : kind === 'aggregation' || kind === 'composition' ? 17 : 26} y2={12} {...S} strokeDasharray={dashed ? '3 2.5' : undefined} />;
  let marker: ReactNode = null;
  switch (kind) {
    case 'generalization':
    case 'realization':
      marker = <polygon points="19,6.5 27,12 19,17.5" {...S} />;
      break;
    case 'dependency':
      marker = <polyline points="21,7.5 27,12 21,16.5" {...S} />;
      break;
    case 'aggregation':
      marker = <polygon points="17,12 22,8.5 27,12 22,15.5" {...S} />;
      break;
    case 'composition':
      marker = <polygon points="17,12 22,8.5 27,12 22,15.5" {...S} fill="currentColor" />;
      break;
    case 'association':
      marker = navigable ? <polyline points="21,7.5 27,12 21,16.5" {...S} /> : null;
  }
  return (
    <svg width={30} height={24} viewBox="0 0 30 24" aria-hidden>
      {line}
      {marker}
    </svg>
  );
}

const icon = (d: ReactNode) => (
  <svg width={20} height={20} viewBox="0 0 24 24" aria-hidden {...S} strokeWidth={1.8}>
    {d}
  </svg>
);

export const Icons = {
  menu: icon(
    <>
      <line x1={4} y1={6} x2={20} y2={6} />
      <line x1={4} y1={12} x2={20} y2={12} />
      <line x1={4} y1={18} x2={20} y2={18} />
    </>,
  ),
  undo: icon(<path d="M9 7 4 12l5 5M4 12h11a5 5 0 0 1 0 10h-3" transform="translate(0 -3)" />),
  redo: icon(<path d="m15 7 5 5-5 5M20 12H9a5 5 0 0 0 0 10h3" transform="translate(0 -3)" />),
  pointer: icon(<path d="M6 3l12 9-5.5 1.2L15 19l-2.4 1.1-2.6-5.7L6 18z" />),
  addClass: icon(
    <>
      <rect x={3} y={4} width={13} height={16} rx={1} />
      <line x1={3} y1={9} x2={16} y2={9} />
      <line x1={3} y1={14} x2={16} y2={14} />
      <line x1={20} y1={8} x2={20} y2={16} />
      <line x1={16.5} y1={12} x2={23.5} y2={12} />
    </>,
  ),
  trash: icon(<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6" />),
  copy: icon(
    <>
      <rect x={8} y={8} width={12} height={12} rx={1.5} />
      <path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3" />
    </>,
  ),
  fit: icon(<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />),
  image: icon(
    <>
      <rect x={3} y={4} width={18} height={16} rx={1.5} />
      <circle cx={9} cy={10} r={2} />
      <path d="m21 16-5-5-9 9" />
    </>,
  ),
  multi: icon(
    <>
      <rect x={3} y={3} width={8} height={8} rx={1} />
      <rect x={13} y={13} width={8} height={8} rx={1} />
      <path d="M14 4h6v6M4 14v6h6" strokeDasharray="2 2" />
    </>,
  ),
  edit: icon(<path d="M4 20h4L19 9l-4-4L4 16zM13 7l4 4" />),
  help: icon(
    <>
      <circle cx={12} cy={12} r={9} />
      <path d="M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.7.3-1 .9-1 1.7M12 17h.01" />
    </>,
  ),
  cloud: icon(<path d="M7 18h10a4 4 0 0 0 .5-8 6 6 0 0 0-11.5 1.5A3.3 3.3 0 0 0 7 18z" />),
};
