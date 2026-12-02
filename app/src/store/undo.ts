/**
 * Origin for local Y.Doc writes that must never become undo steps (selection,
 * stale-selection cleanup, scenario load, dev seeding). Every other local
 * write, i.e. a doc.transact with no origin, is undoable by default.
 */
export const UNTRACKED_ORIGIN = 'untracked';

/** Keys every live object carries; an object missing one is unrenderable. */
export const REQUIRED_OBJECT_KEYS = [
  '_kind',
  '_containerId',
  '_pos',
  '_sortKey',
  '_locked',
  '_selectedBy',
  '_meta',
] as const;
