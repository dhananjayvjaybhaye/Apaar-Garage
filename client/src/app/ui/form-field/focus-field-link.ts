export function focusFieldLink(event: MouseEvent) {
  const anchor = event.currentTarget as HTMLAnchorElement;
  const control = anchor.ownerDocument.getElementById(anchor.hash.slice(1));
  if (!control) return;
  event.preventDefault();
  for (let parent = control.parentElement; parent; parent = parent.parentElement) {
    if (parent instanceof HTMLDetailsElement) parent.open = true;
  }
  control.focus({ preventScroll: true });
  control.scrollIntoView?.({ block: 'center' });
}
