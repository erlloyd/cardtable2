import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as Y from 'yjs';
import { ObjectKind, toCardEntries } from '@cardtable2/shared';
import { YjsStore } from '../store/YjsStore';
import { createObject, moveObjects } from '../store/YjsActions';
import { UNTRACKED_ORIGIN } from '../store/undo';
import { dismissToast, getToasts } from '../toast/toastStore';
import { ActionRegistry } from './ActionRegistry';
import { registerDefaultActions } from './registerDefaultActions';
import { buildActionContext } from './buildActionContext';

// Providers apply remote updates with themselves as the transaction origin,
// which is what keeps remote edits out of the local undo stack.
class FakeProvider {}

/** Instant two-way sync between two stores, applied with provider origins. */
function link(a: YjsStore, b: YjsStore): void {
  const intoA = new FakeProvider();
  const intoB = new FakeProvider();
  Y.applyUpdate(b.getDoc(), Y.encodeStateAsUpdate(a.getDoc()), intoB);
  Y.applyUpdate(a.getDoc(), Y.encodeStateAsUpdate(b.getDoc()), intoA);
  a.getDoc().on('update', (u: Uint8Array, origin: unknown) => {
    if (origin !== intoA) Y.applyUpdate(b.getDoc(), u, intoB);
  });
  b.getDoc().on('update', (u: Uint8Array, origin: unknown) => {
    if (origin !== intoB) Y.applyUpdate(a.getDoc(), u, intoA);
  });
}

const pos = (x: number) => ({ x, y: 0, r: 0 });

describe('undo action toast (ct-thd.3.4)', () => {
  let a: YjsStore;
  let b: YjsStore;
  let id: string;
  let unregister: () => void;

  beforeEach(() => {
    a = new YjsStore('a');
    b = new YjsStore('b');
    link(a, b);
    unregister = registerDefaultActions();
    a.getDoc().transact(() => {
      id = createObject(a, {
        kind: ObjectKind.Stack,
        pos: pos(0),
        cards: toCardEntries(['x']),
        faceUp: true,
      });
    }, UNTRACKED_ORIGIN);
  });

  afterEach(() => {
    unregister();
    ActionRegistry.getInstance().clear();
    for (const t of getToasts()) dismissToast(t.id);
  });

  const runUndo = () => {
    const ctx = buildActionContext(a, []);
    if (!ctx) throw new Error('no context');
    return ActionRegistry.getInstance().execute('undo', ctx);
  };

  it('toasts when a peer changed what the newest step touched', async () => {
    moveObjects(a, [{ id, pos: pos(200) }]);
    moveObjects(b, [{ id, pos: pos(400) }]);

    await runUndo();

    expect(a.getObjectYMap(id)?.get('_pos')).toEqual(pos(400));
    expect(getToasts().map((t) => t.message)).toEqual([
      "Can't undo - another player changed that.",
    ]);
  });

  it('does not toast on a successful undo', async () => {
    moveObjects(a, [{ id, pos: pos(200) }]);

    await runUndo();

    expect(a.getObjectYMap(id)?.get('_pos')).toEqual(pos(0));
    expect(getToasts()).toEqual([]);
  });
});
