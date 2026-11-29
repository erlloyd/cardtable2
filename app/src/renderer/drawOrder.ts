import type { Container } from 'pixi.js';

/**
 * Move a zone visual to the back of its container (zones always draw under
 * every non-zone object).
 */
export function sendToBack(visual: Container): void {
  visual.parent?.setChildIndex(visual, 0);
}

/**
 * Put a non-zone visual just above the highest sibling that sorts below it.
 *
 * `sortKeyOf` returns a sibling's sort key, or null for siblings that must not
 * take part (zones, which sit at the back, and anything still mid-drag).
 * With no lower sibling the visual goes above the leading zones.
 */
export function placeBySortKey(
  visual: Container,
  sortKey: string,
  sortKeyOf: (sibling: Container) => string | null,
): void {
  const container = visual.parent;
  if (!container) return;
  const siblings = container.children.filter((c) => c !== visual);
  let index = 0;
  siblings.forEach((sibling, i) => {
    const key = sortKeyOf(sibling);
    if (key === null) {
      if (i === index) index = i + 1;
    } else if (key < sortKey) {
      index = i + 1;
    }
  });
  container.setChildIndex(visual, index);
}
