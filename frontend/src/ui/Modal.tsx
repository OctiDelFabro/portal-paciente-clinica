import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

type Props = {
  title: string;
  onClose: () => void;
  children: ReactNode;
  closeLabel?: string;
  /** Hide the built-in close button (children provide their own actions). */
  hideActions?: boolean;
  wide?: boolean;
};

export function Modal({ title, onClose, children, closeLabel = 'Entendido', hideActions = false, wide = false }: Props) {
  const closeRef = useRef<HTMLButtonElement>(null);
  // Always call the latest onClose without re-subscribing on every parent render.
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  // Focus once, when the dialog opens: refocusing on every render would steal focus from fields.
  useEffect(() => {
    closeRef.current?.focus();
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  // Portaled to <body>: a transformed or overflow-clipped ancestor would otherwise trap the dialog.
  return createPortal(
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onCloseRef.current()}>
      <div className={`modal${wide ? ' modal--wide' : ''}`} role="dialog" aria-modal="true" aria-labelledby="modal-title">
        <h2 id="modal-title" className="modal__title">
          {title}
        </h2>
        <div className="modal__body">{children}</div>
        {hideActions ? null : (
          <div className="modal__actions">
            <button ref={closeRef} type="button" className="btn btn--primary" onClick={() => onCloseRef.current()}>
              {closeLabel}
            </button>
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
