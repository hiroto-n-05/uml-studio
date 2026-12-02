import { useEffect, useRef, useState, type ReactNode } from 'react';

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
  const ref = useRef<HTMLDivElement>(null);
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
      <button className={`tb-btn ${open ? 'active' : ''}`} onClick={() => setOpen(!open)} title={title} aria-haspopup="menu" aria-expanded={open}>
        {button}
      </button>
      {open && (
        <div className={`menu ${align}`} role="menu">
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
