import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as Y from 'yjs';
import { YjsStore } from './YjsStore';
import {
  createObject,
  moveObjects,
  flipCards,
  stackObjects,
  unstackCard,
  shuffleStack,
  attachCards,
  adjustCounter,
  selectObjects,
  unselectObjects,
  clearAllSelections,
  resetTable,
} from './YjsActions';
import { drawCardsToHand } from './YjsDrawActions';
import { moveCardToHand } from './YjsHandActions';
import { UNTRACKED_ORIGIN } from './undo';
import { loadScenarioContent } from '../content/loadScenarioHelper';
import type { LoadedContent, LoadedScenarioMetadata } from '../content';
import { applySeed } from '../dev/seeds';
import { ObjectKind, toCardEntries } from '@cardtable2/shared';
import type { StackObject, TableObject } from '@cardtable2/shared';

// Both HocuspocusProvider and IndexeddbPersistence apply incoming updates with
// themselves (a non-null object) as the transaction origin.
class FakeProvider {}
class FakePersistence {}

class Link {
  paused = false;
  private queueAB: Uint8Array[] = [];
  private queueBA: Uint8Array[] = [];
  private intoA = new FakeProvider();
  private intoB = new FakeProvider();
  private a: YjsStore;
  private b: YjsStore;
  constructor(a: YjsStore, b: YjsStore) {
    this.a = a;
    this.b = b;
    Y.applyUpdate(b.getDoc(), Y.encodeStateAsUpdate(a.getDoc()), this.intoB);
    Y.applyUpdate(a.getDoc(), Y.encodeStateAsUpdate(b.getDoc()), this.intoA);
    a.getDoc().on('update', (u: Uint8Array, origin: unknown) => {
      if (origin === this.intoA) return;
      this.queueAB.push(u);
      if (!this.paused) this.flush();
    });
    b.getDoc().on('update', (u: Uint8Array, origin: unknown) => {
      if (origin === this.intoB) return;
      this.queueBA.push(u);
      if (!this.paused) this.flush();
    });
  }
  flush() {
    const ab = this.queueAB.splice(0);
    const ba = this.queueBA.splice(0);
    for (const u of ab) Y.applyUpdate(this.b.getDoc(), u, this.intoB);
    for (const u of ba) Y.applyUpdate(this.a.getDoc(), u, this.intoA);
  }
}

const pos = (x: number, y: number) => ({ x, y, r: 0 });

function makeStack(store: YjsStore, codes: string[], x = 0, y = 0): string {
  return createObject(store, {
    kind: ObjectKind.Stack,
    pos: pos(x, y),
    cards: toCardEntries(codes),
    faceUp: true,
  });
}

const getPos = (s: YjsStore, id: string) => s.getObjectYMap(id)?.get('_pos');
const codes = (s: YjsStore, id: string) =>
  (s.getObjectYMap(id)?.get('_cards') ?? []).map((c) => c.code);
const faceUp = (s: YjsStore, id: string) => s.getObjectYMap(id)?.get('_faceUp');
const meta = (s: YjsStore, id: string) => s.getObjectYMap(id)?.get('_meta');

function addToken(store: YjsStore, id: string, type: string) {
  const yMap = store.getObjectYMap(id);
  if (!yMap) throw new Error('missing');
  store.getDoc().transact(() => {
    const m = (yMap.get('_meta') as Record<string, unknown>) || {};
    const att = (m.attachments as { tokens?: Record<string, number> }) || {};
    const tokens = { ...(att.tokens || {}) };
    tokens[type] = (tokens[type] || 0) + 1;
    yMap.set('_meta', { ...m, attachments: { ...att, tokens } });
  });
}
function addStatus(store: YjsStore, id: string, status: string) {
  const yMap = store.getObjectYMap(id);
  if (!yMap) throw new Error('missing');
  store.getDoc().transact(() => {
    const m = (yMap.get('_meta') as Record<string, unknown>) || {};
    const att = (m.attachments as Record<string, unknown>) || {};
    yMap.set('_meta', { ...m, attachments: { ...att, status: [status] } });
  });
}

/** Seed objects without leaving undo steps. */
function seeded<T>(store: YjsStore, fn: () => T): T {
  let out!: T;
  store.getDoc().transact(() => {
    out = fn();
  }, UNTRACKED_ORIGIN);
  return out;
}

function undoCount(s: YjsStore): number {
  let n = 0;
  while (s.undo()) n++;
  return n;
}

describe('undo - solo', () => {
  let s: YjsStore;
  beforeEach(() => {
    s = new YjsStore('t');
  });

  it('S1 move: one undo restores, one redo re-applies', () => {
    const id = seeded(s, () => makeStack(s, ['a'], 10, 10));
    expect(s.canUndo()).toBe(false);
    moveObjects(s, [{ id, pos: pos(500, 500) }]);
    expect(s.canUndo()).toBe(true);
    expect(s.undo()).toBe(true);
    expect(getPos(s, id)).toEqual(pos(10, 10));
    expect(s.canRedo()).toBe(true);
    expect(s.redo()).toBe(true);
    expect(getPos(s, id)).toEqual(pos(500, 500));
  });

  it('S2 flip', () => {
    const id = seeded(s, () => makeStack(s, ['a']));
    flipCards(s, [id]);
    expect(faceUp(s, id)).toBe(false);
    s.undo();
    expect(faceUp(s, id)).toBe(true);
    s.redo();
    expect(faceUp(s, id)).toBe(false);
  });

  it('S3 stack (merge deletes source): undo restores source under the same id', () => {
    const [src, tgt] = seeded(s, () => [
      makeStack(s, ['a', 'b'], 0, 0),
      makeStack(s, ['c'], 200, 0),
    ]);
    stackObjects(s, [src], tgt);
    expect(s.getObjectYMap(src)).toBeUndefined();
    s.undo();
    expect(codes(s, src)).toEqual(['a', 'b']);
    expect(codes(s, tgt)).toEqual(['c']);
    expect(getPos(s, src)).toEqual(pos(0, 0));
    s.redo();
    expect(s.getObjectYMap(src)).toBeUndefined();
    expect(codes(s, tgt).sort()).toEqual(['a', 'b', 'c']);
  });

  it('S4 unstack: undo removes new stack and restores source cards', () => {
    const id = seeded(s, () => makeStack(s, ['a', 'b', 'c']));
    const newId = unstackCard(s, id, pos(300, 0)) as string;
    s.undo();
    expect(s.getObjectYMap(newId)).toBeUndefined();
    expect(codes(s, id)).toEqual(['a', 'b', 'c']);
    s.redo();
    expect(s.getObjectYMap(newId)).toBeDefined();
  });

  it('S5 shuffle: undo restores order, redo restores the shuffled order', () => {
    const order = Array.from({ length: 20 }, (_, i) => `c${i}`);
    const id = seeded(s, () => makeStack(s, order));
    shuffleStack(s, id);
    const shuffled = codes(s, id);
    s.undo();
    expect(codes(s, id)).toEqual(order);
    s.redo();
    expect(codes(s, id)).toEqual(shuffled);
  });

  it('S6 create: undo removes, redo re-creates under the same id', () => {
    const id = makeStack(s, ['a'], 5, 5);
    s.undo();
    expect(s.getObjectYMap(id)).toBeUndefined();
    s.redo();
    expect(codes(s, id)).toEqual(['a']);
    expect(getPos(s, id)).toEqual(pos(5, 5));
  });

  it('S7 delete: undo restores every field under the same id', () => {
    const id = seeded(s, () => makeStack(s, ['a', 'b'], 7, 8));
    const before = s.toJSON()[id];
    s.deleteObject(id);
    s.undo();
    expect(s.toJSON()[id]).toEqual(before);
  });

  it('S8 attach: undo detaches and restores the source stack', () => {
    const [card, tgt] = seeded(s, () => [
      makeStack(s, ['a'], 0, 0),
      makeStack(s, ['b'], 300, 0),
    ]);
    const before = s.toJSON();
    expect(attachCards(s, [card], tgt).length).toBe(1);
    s.undo();
    expect(s.toJSON()).toEqual(before);
  });

  it('S9 counter adjust and token add each undo in one press', () => {
    const [ctr, card] = seeded(s, () => [
      createObject(s, { kind: ObjectKind.Counter, pos: pos(0, 0) }),
      makeStack(s, ['a']),
    ]);
    const v0 = meta(s, ctr)?.currentValue;
    adjustCounter(s, ctr, 3);
    addToken(s, card, 'damage');
    s.undo();
    expect(meta(s, card)?.attachments).toBeUndefined();
    expect(meta(s, ctr)?.currentValue).not.toBe(v0);
    s.undo();
    expect(meta(s, ctr)?.currentValue).toBe(v0);
    expect(s.canUndo()).toBe(false);
  });

  it('S10 draw to hand (hands map in scope): undo returns card to deck', () => {
    const id = seeded(s, () => makeStack(s, ['a', 'b', 'c']));
    const hand = seeded(s, () => s.createHand('me'));
    drawCardsToHand(s, id, 1, hand);
    moveCardToHand(s, id, 0, hand);
    expect(s.getHandCards(hand).map((c) => c.code)).toEqual(['a', 'b']);
    s.undo();
    s.undo();
    expect(s.getHandCards(hand)).toEqual([]);
    expect(codes(s, id)).toEqual(['a', 'b', 'c']);
  });

  it('S11 selection never creates a step; undo after select+move keeps the selection', () => {
    const id = seeded(s, () => makeStack(s, ['a'], 0, 0));
    selectObjects(s, [id], s.getActorId());
    expect(s.canUndo()).toBe(false);
    moveObjects(s, [{ id, pos: pos(100, 100) }]);
    s.undo();
    expect(getPos(s, id)).toEqual(pos(0, 0));
    expect(s.getObjectYMap(id)?.get('_selectedBy')).toBe(s.getActorId());
    unselectObjects(s, [id], s.getActorId());
    clearAllSelections(s);
    expect(s.canUndo()).toBe(false);
  });

  it('S12 captureTimeout 0: two quick actions are two steps', () => {
    const id = seeded(s, () => makeStack(s, ['a']));
    flipCards(s, [id]);
    flipCards(s, [id]);
    expect(undoCount(s)).toBe(2);
  });

  it('S14 delete-after-modify: two undos restore both', () => {
    const id = seeded(s, () => makeStack(s, ['a'], 0, 0));
    moveObjects(s, [{ id, pos: pos(50, 50) }]);
    s.deleteObject(id);
    s.undo();
    expect(getPos(s, id)).toEqual(pos(50, 50));
    s.undo();
    expect(getPos(s, id)).toEqual(pos(0, 0));
  });

  it('stale-selection cleanup is untracked', () => {
    const id = seeded(s, () => makeStack(s, ['a']));
    seeded(s, () => s.getObjectYMap(id)?.set('_selectedBy', 'ghost'));
    s['clearStaleSelections']();
    expect(s.getObjectYMap(id)?.get('_selectedBy')).toBeNull();
    expect(s.canUndo()).toBe(false);
  });
});

describe('undo - table reset / scene load', () => {
  let s: YjsStore;
  beforeEach(() => {
    s = new YjsStore('t');
  });

  it('S15 resetTable is one tracked step: one undo restores every object', () => {
    seeded(s, () => {
      makeStack(s, ['a'], 0, 0);
      makeStack(s, ['b', 'c'], 100, 0);
      createObject(s, { kind: ObjectKind.Counter, pos: pos(0, 100) });
    });
    const before = s.toJSON();
    resetTable(s);
    expect(Object.keys(s.toJSON()).length).toBe(0);
    s.undo();
    expect(s.toJSON()).toEqual(before);
  });

  it('S16 untracked scene clear after a user move: undo is a no-op', () => {
    const id = seeded(s, () => makeStack(s, ['a'], 0, 0));
    moveObjects(s, [{ id, pos: pos(50, 0) }]);
    s.getDoc().transact(() => s.clearAllObjects(), UNTRACKED_ORIGIN);
    expect(s.undo()).toBe(false);
    expect(Object.keys(s.toJSON()).length).toBe(0);
  });

  describe('scenario load and seeds', () => {
    beforeEach(() => {
      vi.useFakeTimers();
      vi.spyOn(console, 'log').mockImplementation(() => {});
    });
    afterEach(() => {
      vi.restoreAllMocks();
      vi.useRealTimers();
    });

    it('loading a scenario leaves canUndo() false and drops earlier history', () => {
      const old = seeded(s, () => makeStack(s, ['z']));
      moveObjects(s, [{ id: old, pos: pos(9, 9) }]);
      expect(s.canUndo()).toBe(true);

      const obj: StackObject = {
        _kind: ObjectKind.Stack,
        _containerId: 'table',
        _pos: pos(0, 0),
        _sortKey: '1.0',
        _locked: false,
        _selectedBy: null,
        _meta: {},
        _cards: toCardEntries(['CARD001']),
        _faceUp: true,
      };
      const content = {
        scenario: {
          schema: 'ct-scenario@2',
          id: 'sc',
          name: 'Sc',
          version: '1.0.0',
          packs: [],
        },
        content: {
          packs: [],
          cardTypes: {},
          cards: {},
          cardSets: {},
          tokens: {},
          counters: {},
          mats: {},
          tokenTypes: {},
          statusTypes: {},
          modifierStats: {},
          iconTypes: {},
        },
        objects: new Map<string, TableObject>([['obj1', obj]]),
      } as LoadedContent;
      const metadata: LoadedScenarioMetadata = {
        type: 'plugin',
        pluginId: 'p',
        scenarioFile: 's.json',
        loadedAt: 0,
        scenarioName: 'Sc',
      };
      loadScenarioContent(s, content, metadata, '[t]');
      vi.runAllTimers();
      expect(s.getObjectYMap('obj1')).toBeDefined();
      expect(s.canUndo()).toBe(false);
    });

    it('seeding a dev table leaves canUndo() false', () => {
      expect(applySeed(s, 'single-card').applied).toBe(true);
      expect(s.objects.size).toBeGreaterThan(0);
      expect(s.canUndo()).toBe(false);
    });
  });
});

describe('undo - gesture grouping', () => {
  let s: YjsStore;
  beforeEach(() => {
    s = new YjsStore('t');
  });

  it('G1 pointerdown select + drop moveObjects = one step', () => {
    const id = seeded(s, () => makeStack(s, ['a'], 0, 0));
    selectObjects(s, [id], s.getActorId());
    moveObjects(s, [{ id, pos: pos(400, 0) }]);
    s.undo();
    expect(getPos(s, id)).toEqual(pos(0, 0));
    expect(s.canUndo()).toBe(false);
  });

  it('G3 unstack + move inside begin/endUndoGroup = one step', () => {
    const id = seeded(s, () => makeStack(s, ['a', 'b'], 0, 0));
    s.beginUndoGroup();
    const n = unstackCard(s, id, pos(5, 5)) as string;
    moveObjects(s, [{ id: n, pos: pos(400, 0) }]);
    s.endUndoGroup();
    flipCards(s, [id]);
    s.undo();
    s.undo();
    expect(s.canUndo()).toBe(false);
    expect(s.getObjectYMap(n)).toBeUndefined();
    expect(codes(s, id)).toEqual(['a', 'b']);
  });

  it('groups nest: only the outermost end closes the group', () => {
    const id = seeded(s, () => makeStack(s, ['a']));
    s.beginUndoGroup();
    s.beginUndoGroup();
    flipCards(s, [id]);
    s.endUndoGroup();
    moveObjects(s, [{ id, pos: pos(1, 1) }]);
    s.endUndoGroup();
    expect(undoCount(s)).toBe(1);
    expect(faceUp(s, id)).toBe(true);
    expect(getPos(s, id)).toEqual(pos(0, 0));
  });

  it('endUndoGroup with no open group is a harmless no-op', () => {
    const id = seeded(s, () => makeStack(s, ['a']));
    s.endUndoGroup();
    s.endUndoGroup();
    flipCards(s, [id]);
    flipCards(s, [id]);
    expect(undoCount(s)).toBe(2);
    s.beginUndoGroup();
    flipCards(s, [id]);
    s.endUndoGroup();
    flipCards(s, [id]);
    expect(undoCount(s)).toBe(2);
  });

  it('clearUndoHistory empties both stacks', () => {
    const id = seeded(s, () => makeStack(s, ['a']));
    flipCards(s, [id]);
    s.undo();
    expect(s.canRedo()).toBe(true);
    s.clearUndoHistory();
    expect(s.canUndo()).toBe(false);
    expect(s.canRedo()).toBe(false);
  });

  it('subscribers see canUndo() true after undoing one of three steps', () => {
    const id = seeded(s, () => makeStack(s, ['a']));
    moveObjects(s, [{ id, pos: { x: 1, y: 0, r: 0 } }]);
    moveObjects(s, [{ id, pos: { x: 2, y: 0, r: 0 } }]);
    moveObjects(s, [{ id, pos: { x: 3, y: 0, r: 0 } }]);
    const seen: Array<{ canUndo: boolean; canRedo: boolean }> = [];
    s.onUndoStateChange(() =>
      seen.push({ canUndo: s.canUndo(), canRedo: s.canRedo() }),
    );

    expect(s.undo()).toBe(true);

    const last = seen[seen.length - 1];
    expect(last).toEqual({ canUndo: true, canRedo: true });
  });

  it('onUndoStateChange fires on add/pop/clear and unsubscribes', () => {
    const id = seeded(s, () => makeStack(s, ['a']));
    const cb = vi.fn();
    const off = s.onUndoStateChange(cb);
    flipCards(s, [id]);
    expect(cb).toHaveBeenCalledTimes(1);
    s.undo();
    expect(cb.mock.calls.length).toBeGreaterThanOrEqual(2);
    const n = cb.mock.calls.length;
    s.clearUndoHistory();
    expect(cb.mock.calls.length).toBeGreaterThan(n);
    off();
    const m = cb.mock.calls.length;
    flipCards(s, [id]);
    expect(cb.mock.calls.length).toBe(m);
  });
});

describe('undo - multiplayer (two docs, provider-origin sync)', () => {
  let a: YjsStore;
  let b: YjsStore;

  beforeEach(() => {
    a = new YjsStore('a');
    b = new YjsStore('b');
    new Link(a, b);
  });

  it('M1 remote edits never enter the local stack', () => {
    const id = seeded(b, () => makeStack(b, ['a', 'b', 'c']));
    moveObjects(b, [{ id, pos: pos(1, 1) }]);
    flipCards(b, [id]);
    shuffleStack(b, id);
    expect(undoCount(b)).toBe(3);
    expect(a.canUndo()).toBe(false);
  });

  it('M2 IndexedDB-like replay (persistence origin) never enters the stack', () => {
    const other = new YjsStore('other');
    seeded(other, () => makeStack(other, ['x']));
    Y.applyUpdate(
      a.getDoc(),
      Y.encodeStateAsUpdate(other.getDoc()),
      new FakePersistence(),
    );
    expect(Object.keys(a.toJSON()).length).toBeGreaterThan(0);
    expect(a.canUndo()).toBe(false);
  });

  it('M3 A moves, B moves same card, A undoes: B position preserved, no-op', () => {
    const id = seeded(a, () => makeStack(a, ['a'], 0, 0));
    moveObjects(a, [{ id, pos: pos(100, 0) }]);
    moveObjects(b, [{ id, pos: pos(200, 0) }]);
    expect(a.undo()).toBe(false);
    expect(getPos(a, id)).toEqual(pos(200, 0));
    expect(getPos(b, id)).toEqual(pos(200, 0));
  });

  it('M4b newest-step-only: a peer-overwritten newest step is a no-op, the older step stays undoable', () => {
    const [x, y] = seeded(a, () => [makeStack(a, ['x']), makeStack(a, ['y'])]);
    flipCards(a, [x]);
    moveObjects(a, [{ id: y, pos: pos(100, 0) }]);
    moveObjects(b, [{ id: y, pos: pos(200, 0) }]);
    expect(a.undo()).toBe(false);
    expect(faceUp(a, x)).toBe(false);
    expect(a.canUndo()).toBe(true);
    expect(a.undo()).toBe(true);
    expect(faceUp(a, x)).toBe(true);
    a.redo();
    expect(faceUp(a, x)).toBe(false);
  });

  it('M5 A shuffles, B draws from that deck, A undoes: shuffle NOT undone, B draw preserved', () => {
    const order = Array.from({ length: 10 }, (_, i) => `c${i}`);
    const id = seeded(a, () => makeStack(a, order));
    const hand = seeded(b, () => b.createHand('b'));
    shuffleStack(a, id);
    const shuffled = codes(a, id);
    drawCardsToHand(b, id, 1, hand);
    expect(a.undo()).toBe(false);
    expect(codes(a, id)).toEqual(shuffled.slice(1));
    expect(b.getHandCards(hand).map((c) => c.code)).toEqual([shuffled[0]]);
  });

  it('M6 A deletes, A undoes: object restored on both peers under the same id', () => {
    const id = seeded(a, () => makeStack(a, ['a', 'b'], 3, 4));
    const before = a.toJSON()[id];
    a.deleteObject(id);
    expect(b.getObjectYMap(id)).toBeUndefined();
    a.undo();
    expect(a.toJSON()[id]).toEqual(before);
    expect(b.toJSON()[id]).toEqual(before);
  });

  it('M7 different top-level keys: A moves, B flips, A undoes -> move reverted, flip kept', () => {
    const id = seeded(a, () => makeStack(a, ['a'], 0, 0));
    moveObjects(a, [{ id, pos: pos(100, 0) }]);
    flipCards(b, [id]);
    a.undo();
    expect(getPos(b, id)).toEqual(pos(0, 0));
    expect(faceUp(b, id)).toBe(false);
  });

  it('M8 same plain-JSON key (_meta): A adds token, B adds status, A undo is a no-op', () => {
    const id = seeded(a, () => makeStack(a, ['a']));
    addToken(a, id, 'damage');
    addStatus(b, id, 'stunned');
    expect(a.undo()).toBe(false);
    expect(meta(b, id)?.attachments).toEqual({
      tokens: { damage: 1 },
      status: ['stunned'],
    });
  });

  it('M10 A undoes a delete while B concurrently moved it: object not resurrected position-less, undo is inapplicable', () => {
    const pa = new YjsStore('pa');
    const pb = new YjsStore('pb');
    const plink = new Link(pa, pb);
    const id = seeded(pa, () => makeStack(pa, ['a'], 0, 0));
    plink.paused = true;
    pa.deleteObject(id);
    moveObjects(pb, [{ id, pos: pos(999, 0) }]);
    plink.flush();
    plink.paused = false;
    expect(pb.getObjectYMap(id)).toBeUndefined();

    expect(pa.undo()).toBe(false);
    expect(pa.getObjectYMap(id)).toBeUndefined();
    expect(pb.getObjectYMap(id)).toBeUndefined();
    expect(pa.canUndo()).toBe(false);
    expect(pa.canRedo()).toBe(false);
  });

  it('M10b conflicted delete-step also leaves its other deletions undone-then-reverted', () => {
    const pa = new YjsStore('pa');
    const pb = new YjsStore('pb');
    const plink = new Link(pa, pb);
    const [x, y] = seeded(pa, () => [
      makeStack(pa, ['x']),
      makeStack(pa, ['y']),
    ]);
    plink.paused = true;
    pa.beginUndoGroup();
    pa.deleteObject(x);
    pa.deleteObject(y);
    pa.endUndoGroup();
    moveObjects(pb, [{ id: x, pos: pos(999, 0) }]);
    plink.flush();
    plink.paused = false;

    expect(pa.undo()).toBe(false);
    expect(pa.getObjectYMap(x)).toBeUndefined();
    expect(pa.getObjectYMap(y)).toBeUndefined();
    expect(pb.getObjectYMap(y)).toBeUndefined();
  });

  it("M10c dropped partial-object undo keeps the user's earlier redo entry", () => {
    const pa = new YjsStore('pa');
    const pb = new YjsStore('pb');
    const plink = new Link(pa, pb);
    const [x, y] = seeded(pa, () => [
      makeStack(pa, ['x'], 0, 0),
      makeStack(pa, ['y'], 0, 0),
    ]);
    plink.paused = true;
    pa.deleteObject(x);
    moveObjects(pa, [{ id: y, pos: pos(50, 0) }]);
    expect(pa.undo()).toBe(true);
    expect(getPos(pa, y)).toEqual(pos(0, 0));
    expect(pa.canRedo()).toBe(true);
    moveObjects(pb, [{ id: x, pos: pos(999, 0) }]);
    plink.flush();
    plink.paused = false;

    expect(pa.undo()).toBe(false);
    expect(pa.getObjectYMap(x)).toBeUndefined();
    expect(pa.canRedo()).toBe(true);
    expect(pa.redo()).toBe(true);
    expect(getPos(pa, y)).toEqual(pos(50, 0));
  });

  it('M12 redo after peer edit: A moves, A undoes, B moves, A redo -> no-op (B kept)', () => {
    const id = seeded(a, () => makeStack(a, ['a'], 0, 0));
    moveObjects(a, [{ id, pos: pos(100, 0) }]);
    a.undo();
    moveObjects(b, [{ id, pos: pos(300, 0) }]);
    a.redo();
    expect(getPos(a, id)).toEqual(pos(300, 0));
  });
});
