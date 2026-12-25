import { type ReactNode, useEffect, useRef } from 'react';
import { closesOutside } from '../lib/modal.ts';

/**
 * A sheet over a place, for a look or a choice (nothing typed in it to lose): Escape, a tap
 * beside it, or `close` puts it away.
 */
export function Sheet({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: (close: () => void) => ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!dialog.current) return;
    dialog.current.showModal();
    if (document.pointerLockElement) document.exitPointerLock();
    return closesOutside(dialog.current);
  }, []);
  return (
    <dialog ref={dialog} className="ats-sheet" onClose={onClose} aria-label={title}>
      <div className="ats-stack space-travel">
        <h2>{title}</h2>
        {children(() => dialog.current?.close())}
      </div>
    </dialog>
  );
}
