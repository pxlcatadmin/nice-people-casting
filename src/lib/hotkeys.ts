/**
 * Single-key shortcuts (s to shortlist, arrows to move between people) must
 * not fire while someone is typing, using a menu, or looking at a dialog.
 *
 *   function onKeyDown(e: KeyboardEvent) {
 *     if (shouldIgnoreHotkey(e)) return;
 *     ...
 *   }
 */
export function shouldIgnoreHotkey(e: KeyboardEvent): boolean {
  if (e.defaultPrevented || e.isComposing) return true;
  if (e.metaKey || e.ctrlKey || e.altKey) return true;

  const target = e.target;
  if (target instanceof Element) {
    if (target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="menu"]')) {
      return true;
    }
    if (target instanceof HTMLElement && target.isContentEditable) return true;
  }

  if (typeof document !== "undefined" && document.querySelector('[aria-modal="true"]')) return true;
  return false;
}
