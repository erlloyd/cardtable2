import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { ObjectKind, toCardEntries } from '@cardtable2/shared';
import type { GameAssets, TableObject } from '@cardtable2/shared';
import { YjsStore } from './YjsStore';
import {
  createObject,
  setStackTokenCounts,
  stackObjects,
  createDiscardZoneForStack,
} from './YjsActions';
import { ActionRegistry } from '../actions/ActionRegistry';
import { buildActionContext } from '../actions/buildActionContext';
import { registerDefaultActions } from '../actions/registerDefaultActions';
import { registerAttachmentActions } from '../actions/attachmentActions';
import { registerHandActions } from '../actions/handActions';
import { addObjectsAt } from '../content/loadHandler';
import type { ActionContext } from '../actions/types';

vi.mock('../toast/toastStore', () => ({ showToast: vi.fn() }));

const gameAssets: GameAssets = {
  packs: [],
  cards: {},
  cardTypes: {},
  cardSets: {},
  tokens: {},
  counters: {},
  mats: {},
  tokenTypes: { damage: { name: 'Damage', image: '/damage.png' } },
  statusTypes: { stunned: { name: 'Stunned', image: '/stunned.png' } },
  modifierStats: {
    ATK: {
      code: 'ATK',
      name: 'Attack',
      positiveColor: 0x4caf50,
      negativeColor: 0xf44336,
    },
  },
  iconTypes: {},
};

const pos = (x: number, y: number) => ({ x, y, r: 0 });

describe('undo: one user command is one undo step', () => {
  let store: YjsStore;
  let registry: ActionRegistry;
  let cleanups: Array<() => void>;

  beforeEach(() => {
    store = new YjsStore(`undo-commands-${Math.random()}`);
    registry = ActionRegistry.getInstance();
    registry.clear();
    cleanups = [registerDefaultActions(), registerHandActions(registry)];
    registerAttachmentActions(registry, gameAssets);
  });

  afterEach(() => {
    cleanups.forEach((c) => c());
    registry.clear();
  });

  // Key order is not part of the state: undoing a delete re-inserts the object
  // and its fields in a different order.
  const sortKeys = (_key: string, value: unknown): unknown =>
    value instanceof Object && !Array.isArray(value)
      ? Object.fromEntries(
          Object.entries(value).sort(([a], [b]) => a.localeCompare(b)),
        )
      : value;
  const snap = () => JSON.stringify(store.toJSON(), sortKeys);
  const hands = () =>
    JSON.stringify(
      store.getHandIds().map((id) => [id, store.getHandCards(id)]),
    );
  const state = () => snap() + hands();

  function makeStack(codes: string[], x = 0, y = 0): string {
    return createObject(store, {
      kind: ObjectKind.Stack,
      pos: pos(x, y),
      cards: toCardEntries(codes),
      faceUp: true,
    });
  }

  function ctxFor(ids: string[], extra: Partial<ActionContext> = {}) {
    const selected = ids.map((id) => {
      const yMap = store.getObjectYMap(id);
      if (!yMap) throw new Error(`missing ${id}`);
      return { id, yMap };
    });
    const ctx = buildActionContext(store, selected);
    if (!ctx) throw new Error('no ctx');
    return { ...ctx, ...extra };
  }

  async function run(actionId: string, ctx: ActionContext) {
    await registry.execute(actionId, ctx);
  }

  /** Runs `act`, then proves: it changed state, one undo restores the exact
   * prior state and empties the stack, and one redo restores the result. */
  async function expectOneStep(act: () => void | Promise<void>) {
    store.clearUndoHistory();
    const before = state();
    await act();
    const after = state();
    expect(after).not.toBe(before);
    expect(store.canUndo()).toBe(true);
    store.undo();
    expect(state()).toBe(before);
    expect(store.canUndo()).toBe(false);
    expect(store.canRedo()).toBe(true);
    store.redo();
    expect(state()).toBe(after);
    expect(store.canRedo()).toBe(false);
  }

  describe('ct-thd.3.2 multi-transaction commands', () => {
    it('deck import of 3 stacks is one step', async () => {
      const objects = new Map<string, TableObject>();
      for (const id of ['d1', 'd2', 'd3']) {
        objects.set(id, {
          _kind: ObjectKind.Stack,
          _containerId: null,
          _pos: pos(0, 0),
          _sortKey: '000001',
          _locked: false,
          _selectedBy: null,
          _meta: {},
          _cards: toCardEntries([id]),
          _faceUp: true,
        } as TableObject);
      }
      await expectOneStep(() => addObjectsAt(store, objects, { x: 10, y: 20 }));
      store.undo();
      expect(store.objects.size).toBe(0);
    });

    it('shuffle on a multi-selection is one step', async () => {
      const ids = [
        makeStack(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'], 0, 0),
        makeStack(['i', 'j', 'k', 'l', 'm', 'n', 'o', 'p'], 200, 0),
        makeStack(['q', 'r', 's', 't', 'u', 'v', 'w', 'x'], 400, 0),
      ];
      await expectOneStep(() => run('shuffle-stack', ctxFor(ids)));
    });

    it('discard on a multi-selection is one step', async () => {
      const deck = makeStack(['d1', 'd2']);
      createDiscardZoneForStack(store, deck);
      const a = makeStack(['a'], 300, 0);
      const b = makeStack(['b'], 400, 0);
      for (const id of [a, b]) {
        const zoneCards = store.getObjectYMap(deck)?.get('_cards') ?? [];
        store.getObjectYMap(id)?.set('_cards', zoneCards.slice(0, 1));
      }
      await expectOneStep(() => run('discard-card', ctxFor([a, b])));
    });

    it('reset to test scene is one step', async () => {
      makeStack(['a']);
      await expectOneStep(() => run('reset-to-test-scene', ctxFor([])));
    });

    it('first draw to hand (auto-creates the hand) is one step', async () => {
      const stack = makeStack(['a', 'b']);
      await expectOneStep(() => run('draw-to-hand', ctxFor([stack])));
    });
  });

  describe('ct-thd.3.6 parallel-initiative actions', () => {
    it('Set Tokens form write (setStackTokenCounts) undoes and redoes', async () => {
      const stack = makeStack(['a']);
      await expectOneStep(() => {
        setStackTokenCounts(store, stack, { damage: 3 });
      });
    });

    it('add-token on a multi-selection is one step', async () => {
      const ids = [makeStack(['a']), makeStack(['b'], 200, 0)];
      await expectOneStep(() => run('add-token-damage', ctxFor(ids)));
    });

    it('remove-token on a multi-selection is one step', async () => {
      const ids = [makeStack(['a']), makeStack(['b'], 200, 0)];
      for (const id of ids) setStackTokenCounts(store, id, { damage: 2 });
      await expectOneStep(() => run('remove-token-damage', ctxFor(ids)));
    });

    it('add-status on a multi-selection is one step', async () => {
      const ids = [makeStack(['a']), makeStack(['b'], 200, 0)];
      await expectOneStep(() => run('add-status-stunned', ctxFor(ids)));
    });

    it('modifier +1 on a multi-selection is one step', async () => {
      const ids = [makeStack(['a']), makeStack(['b'], 200, 0)];
      await expectOneStep(() => run('modify-atk-plus', ctxFor(ids)));
    });

    it('clear-attachments on a multi-selection is one step', async () => {
      const ids = [makeStack(['a']), makeStack(['b'], 200, 0)];
      for (const id of ids) setStackTokenCounts(store, id, { damage: 2 });
      await expectOneStep(() => run('clear-attachments', ctxFor(ids)));
    });

    it('E readies a mixed selection in one step', async () => {
      const ids = [makeStack(['a']), makeStack(['b'], 200, 0)];
      await run('exhaust-cards', ctxFor([ids[0]]));
      store.clearUndoHistory();
      await expectOneStep(() => run('exhaust-cards', ctxFor(ids)));
    });

    it('draw N to hand (number prefix) is one step', async () => {
      const hand = store.createHand('H');
      const stack = makeStack(['a', 'b', 'c', 'd']);
      await expectOneStep(() =>
        run(
          'draw-to-hand',
          ctxFor([stack], { numericPrefix: 3, activeHandId: hand }),
        ),
      );
    });

    it('draw N to table (number prefix) is one step', async () => {
      const stack = makeStack(['a', 'b', 'c', 'd']);
      await expectOneStep(() =>
        run('draw-to-table', ctxFor([stack], { numericPrefix: 3 })),
      );
    });

    it('keep-tokens-on-merge (stackObjects attachments=merge) is one step', async () => {
      const target = makeStack(['a']);
      const source = makeStack(['b'], 200, 0);
      setStackTokenCounts(store, target, { damage: 1 });
      setStackTokenCounts(store, source, { damage: 2 });
      await expectOneStep(() => {
        stackObjects(store, [source], target, 'merge');
      });
    });
  });
});
