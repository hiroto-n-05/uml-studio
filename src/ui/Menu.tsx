import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';

export interface MenuItem {
  label: string;
  hint?: string;
  onSelect: () => void;
  disabled?: boolean;
  hidden?: boolean;
  danger?: boolean;
}

export type MenuEntry = MenuItem | 'separator' | { heading: string };

export function Menu({
  button,
  title,
  items,
  align = 'left',
  className = '',
}: {
  button: ReactNode;
  title: string;
  items: MenuEntry[];
  align?: 'left' | 'right';
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<CSSProperties>({});
  const ref = useRef<HTMLDivElement>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  /** 画面内に収まるように、ボタンの位置からメニューの表示位置を決める */
  const toggle = () => {
    if (open) {
      setOpen(false);
      return;
    }
    const r = btnRef.current!.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const width = Math.min(260, vw - 16);
    const left = align === 'left' ? Math.max(8, Math.min(r.left, vw - width - 8)) : Math.max(8, Math.min(r.right - width, vw - width - 8));
    const below = vh - r.bottom;
    const style: CSSProperties = { left, width };
    if (below < 240 && r.top > below) {
      style.bottom = vh - r.top + 4;
      style.maxHeight = r.top - 12;
    } else {
      style.top = r.bottom + 4;
      style.maxHeight = below - 12;
    }
    setPos(style);
    setOpen(true);
  };
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('pointerdown', close);
    window.addEventListener('keydown', esc);
    return () => {
      window.removeEventListener('pointerdown', close);
      window.removeEventListener('keydown', esc);
    };
  }, [open]);
  const visible = items.filter((i) => i === 'separator' || 'heading' in i || !i.hidden);
  return (
    <div className={`menu-wrap ${className}`} ref={ref}>
      <button ref={btnRef} className={`tb-btn ${open ? 'active' : ''}`} onClick={toggle} title={title} aria-haspopup="menu" aria-expanded={open}>
        {button}
      </button>
      {open && (
        <div className="menu" role="menu" style={pos}>
          {visible.map((it, i) => {
            if (it === 'separator') return <div key={i} className="menu-sep" />;
            if ('heading' in it)
              return (
                <div key={i} className="menu-heading">
                  {it.heading}
                </div>
              );
            return (
              <button
                key={i}
                role="menuitem"
                className={`menu-item ${it.danger ? 'danger' : ''}`}
                disabled={it.disabled}
                onClick={() => {
                  setOpen(false);
                  it.onSelect();
                }}
              >
                <span>{it.label}</span>
                {it.hint && <kbd>{it.hint}</kbd>}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [onClose]);
  return (
    <div className="modal-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal ${wide ? 'wide' : ''}`} role="dialog" aria-modal aria-label={title}>
        <div className="modal-head">
          <h2>{title}</h2>
          <button className="icon-btn" onClick={onClose} aria-label="閉じる">
            ✕
          </button>
        </div>
        <div className="modal-body">{children}</div>
      </div>
    </div>
  );
}
