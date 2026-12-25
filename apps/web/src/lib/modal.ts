import { useEffect, useRef } from 'react';

/**
 * For a <dialog> that's on the page only while it's open: shows it as a modal (the rest of the
 * page can't be reached, Escape closes it and fires its onClose), and when it goes, puts focus
 * back where it was. Give the dialog the returned ref.
 */
export function useModal() {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    const before = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (!dialog.open) dialog.showModal();
    return () => {
      if (dialog.open) dialog.close();
      if (before?.isConnected) before.focus();
    };
  }, []);
  return ref;
}

/**
 * Closes a modal dialog on a tap beside it: one that starts and ends there, so a slider dragged
 * past the edge doesn't count. (`closedby="any"` does this, but not in Safari.) Undone by what's
 * returned.
 */
export function closesOutside(dialog: HTMLDialogElement): () => void {
  const outside = (e: MouseEvent) => {
    const box = dialog.getBoundingClientRect();
    return (
      e.target === dialog &&
      (e.clientX < box.left ||
        e.clientX > box.right ||
        e.clientY < box.top ||
        e.clientY > box.bottom)
    );
  };
  let pressed = false;
  const down = (e: PointerEvent) => {
    pressed = outside(e);
  };
  const click = (e: MouseEvent) => {
    if (pressed && outside(e)) dialog.close();
    pressed = false;
  };
  dialog.addEventListener('pointerdown', down);
  dialog.addEventListener('click', click);
  return () => {
    dialog.removeEventListener('pointerdown', down);
    dialog.removeEventListener('click', click);
  };
}
