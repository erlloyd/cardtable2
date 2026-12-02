import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ObjectKind, toCardEntries } from '@cardtable2/shared';
import type { AttachmentData, RendererToMainMessage } from '@cardtable2/shared';
import { YjsStore } from '../../store/YjsStore';
import { UNTRACKED_ORIGIN } from '../../store/undo';
import {
  attachCards,
  createDiscardZoneForStack,
  createObject,
} from '../../store/YjsActions';
import { BoardMessageBus, type BoardHandlerContext } from './BoardMessageBus';

describe('BoardMessageBus stack-objects', () => {
  let store: YjsStore;
  let requestMergeChoice: ReturnType<typeof vi.fn>;
  let ctx: BoardHandlerContext;
  const bus = new BoardMessageBus();

  beforeEach(() => {
    store = new YjsStore('test-bus');
    requestMergeChoice = vi.fn();
    ctx = {
      store,
      requestMergeChoice,
      addMessage: vi.fn(),
    } as unknown as BoardHandlerContext;
  });

  function makeStack(code: string, attachments?: AttachmentData): string {
    return createObject(store, {
      kind: ObjectKind.Stack,
      pos: { x: 0, y: 0, r: 0 },
      cards: toCardEntries([code]),
      faceUp: true,
      meta: attachments ? { attachments } : {},
    });
  }

  function drop(ids: string[], targetId: string): Promise<void> {
    return bus.handleMessage({ type: 'stack-objects', ids, targetId }, ctx);
  }

  function attachmentsOf(id: string): AttachmentData | undefined {
    return store.getObjectYMap(id)?.get('_meta')?.attachments as
      | AttachmentData
      | undefined;
  }

  it('asks when both sides have attachments and leaves the store alone', async () => {
    const target = makeStack('t', { tokens: { damage: 1 } });
    const source = makeStack('s', { tokens: { damage: 2 } });

    await drop([source], target);

    expect(requestMergeChoice).toHaveBeenCalledExactlyOnceWith(
      [source],
      target,
    );
    expect(store.getObjectYMap(source)).toBeDefined();
    expect(attachmentsOf(target)).toEqual({ tokens: { damage: 1 } });
  });

  it('merges immediately when only the dragged side has attachments', async () => {
    const target = makeStack('t');
    const source = makeStack('s', { tokens: { damage: 2 } });

    await drop([source], target);

    expect(requestMergeChoice).not.toHaveBeenCalled();
    expect(store.getObjectYMap(source)).toBeUndefined();
    expect(attachmentsOf(target)).toEqual({ tokens: { damage: 2 } });
  });

  it('merges immediately when only the target has attachments', async () => {
    const target = makeStack('t', { tokens: { damage: 1 } });
    const source = makeStack('s');

    await drop([source], target);

    expect(requestMergeChoice).not.toHaveBeenCalled();
    expect(store.getObjectYMap(source)).toBeUndefined();
    expect(attachmentsOf(target)).toEqual({ tokens: { damage: 1 } });
  });

  describe('onto a discard pile', () => {
    function makePile(attachments?: AttachmentData): string {
      const seed = makeStack('seed');
      const zoneId = createDiscardZoneForStack(store, seed)!;
      store.deleteObject(seed);
      const pile = makeStack('pile', attachments);
      store.getObjectYMap(pile)!.set('_containerId', zoneId);
      return pile;
    }

    it('merges without asking and the pile gains nothing', async () => {
      const pile = makePile();
      const source = makeStack('s', { tokens: { damage: 2 } });

      await drop([source], pile);

      expect(requestMergeChoice).not.toHaveBeenCalled();
      expect(store.getObjectYMap(source)).toBeUndefined();
      expect(attachmentsOf(pile)).toBeUndefined();
    });

    it('does not ask even when the pile has attachments', async () => {
      const pile = makePile({ tokens: { damage: 1 } });
      const source = makeStack('s', { tokens: { damage: 2 } });

      await drop([source], pile);

      expect(requestMergeChoice).not.toHaveBeenCalled();
      expect(store.getObjectYMap(source)).toBeUndefined();
      expect(attachmentsOf(pile)).toEqual({ tokens: { damage: 1 } });
    });
  });
});

describe('BoardMessageBus objects-moved', () => {
  const bus = new BoardMessageBus();

  it('applies the dropped x/y and keeps the stored rotation', async () => {
    const store = new YjsStore('test-bus-moved');
    const ctx = {
      store,
      addMessage: vi.fn(),
    } as unknown as BoardHandlerContext;
    const id = createObject(store, {
      kind: ObjectKind.Stack,
      pos: { x: 0, y: 0, r: 0 },
      cards: toCardEntries(['a']),
      faceUp: true,
    });
    store.getObjectYMap(id)!.set('_pos', { x: 0, y: 0, r: 90 });

    await bus.handleMessage(
      {
        type: 'objects-moved',
        updates: [{ id, pos: { x: 150, y: 20, r: 0 } }],
      },
      ctx,
    );

    expect(store.getObjectYMap(id)!.get('_pos')).toEqual({
      x: 150,
      y: 20,
      r: 90,
    });
  });
});

describe('BoardMessageBus drag gesture undo grouping', () => {
  let store: YjsStore;
  let bus: BoardMessageBus;
  let ctx: BoardHandlerContext;

  beforeEach(() => {
    store = new YjsStore('test-bus-undo');
    bus = new BoardMessageBus();
    ctx = {
      store,
      addMessage: vi.fn(),
      setIsCameraActive: vi.fn(),
      setHoveredObject: vi.fn(),
      setIsWaitingForCoords: vi.fn(),
      renderer: { sendMessage: vi.fn() },
    } as unknown as BoardHandlerContext;
  });

  function seed<T>(fn: () => T): T {
    let out!: T;
    store.getDoc().transact(() => {
      out = fn();
    }, UNTRACKED_ORIGIN);
    return out;
  }

  function makeStack(codes: string[], x = 0): string {
    return createObject(store, {
      kind: ObjectKind.Stack,
      pos: { x, y: 0, r: 0 },
      cards: toCardEntries(codes),
      faceUp: true,
    });
  }

  function send(message: RendererToMainMessage): Promise<void> {
    return bus.handleMessage(message, ctx);
  }

  function move(id: string, x: number): Promise<void> {
    return send({
      type: 'objects-moved',
      updates: [{ id, pos: { x, y: 0, r: 0 } }],
    });
  }

  function undoCount(): number {
    let n = 0;
    while (store.undo()) n++;
    return n;
  }

  function cardCount(id: string): number {
    return store.getObjectYMap(id)!.get('_cards')?.length ?? 0;
  }

  it('top card off a deck: unstack + drop is one step that restores the deck', async () => {
    const deck = seed(() => makeStack(['a', 'b', 'c']));

    await send({
      type: 'unstack-card',
      stackId: deck,
      pos: { x: 10, y: 0, r: 0 },
    });
    const ids = Object.keys(store.toJSON()).filter((id) => id !== deck);
    expect(ids).toHaveLength(1);
    await send({ type: 'object-drag-started' });
    await move(ids[0], 300);
    await send({ type: 'object-drag-ended' });

    expect(store.undo()).toBe(true);
    expect(store.getObjectYMap(ids[0])).toBeUndefined();
    expect(cardCount(deck)).toBe(3);
    expect(store.canUndo()).toBe(false);
  });

  it('attached card dragged off: detach + drop is one step', async () => {
    const parent = seed(() => makeStack(['p']));
    const child = seed(() => makeStack(['c'], 200));
    seed(() => attachCards(store, [child], parent));
    expect(store.getObjectYMap(child)!.get('_attachedToId')).toBe(parent);

    await send({ type: 'detach-card', cardId: child });
    await send({ type: 'object-drag-started' });
    await move(child, 400);
    await send({ type: 'object-drag-ended' });

    expect(undoCount()).toBe(1);
    expect(store.getObjectYMap(child)!.get('_attachedToId')).toBe(parent);
  });

  it('plain drag is still one step, and the next action is its own step', async () => {
    const id = seed(() => makeStack(['a']));
    await send({ type: 'object-drag-started' });
    await move(id, 100);
    await send({ type: 'object-drag-ended' });
    await move(id, 200);
    await move(id, 300);

    expect(undoCount()).toBe(3);
  });

  it('drag-started after an unstack joins the open group, not a second one', async () => {
    const id = seed(() => makeStack(['a', 'b']));
    await send({
      type: 'unstack-card',
      stackId: id,
      pos: { x: 10, y: 0, r: 0 },
    });
    await send({ type: 'object-drag-started' });
    await send({ type: 'object-drag-ended' });
    await move(id, 100);

    expect(undoCount()).toBe(2);
  });

  it('a store write made by onBoardDragEnd (drop to hand) joins the drag step', async () => {
    const id = seed(() => makeStack(['a']));
    ctx.onBoardDragEnd = () => {
      store.createHand('Hand 1');
    };
    await send({ type: 'object-drag-started' });
    await move(id, 100);
    await send({ type: 'object-drag-ended' });

    expect(undoCount()).toBe(1);
    expect(store.getObjectYMap(id)!.get('_pos')?.x).toBe(0);
    expect(store.getHandIds()).toHaveLength(0);
  });

  describe('abort paths close the group', () => {
    it('unstack timeout error', async () => {
      const deck = seed(() => makeStack(['a', 'b']));
      await send({
        type: 'unstack-card',
        stackId: deck,
        pos: { x: 10, y: 0, r: 0 },
      });
      await send({
        type: 'error',
        error: 'Unstack operation timed out',
        context: 'pointer-unstack',
      });
      await move(deck, 100);
      await move(deck, 200);

      expect(undoCount()).toBe(3);
    });

    it('unstack that returns no new stack', async () => {
      const id = seed(() => makeStack(['a']));
      await send({
        type: 'unstack-card',
        stackId: 'missing',
        pos: { x: 10, y: 0, r: 0 },
      });
      await move(id, 100);
      await move(id, 200);

      expect(undoCount()).toBe(2);
    });

    it('unstack with an invalid position', async () => {
      const id = seed(() => makeStack(['a', 'b']));
      await send({
        type: 'unstack-card',
        stackId: id,
        pos: { x: NaN, y: 0, r: 0 },
      });
      await move(id, 100);
      await move(id, 200);

      expect(undoCount()).toBe(2);
    });

    it('unstack that throws', async () => {
      const id = seed(() => makeStack(['a', 'b']));
      vi.spyOn(store, 'getObjectYMap').mockImplementationOnce(() => {
        throw new Error('boom');
      });
      vi.spyOn(console, 'error').mockImplementation(() => {});
      await send({
        type: 'unstack-card',
        stackId: id,
        pos: { x: 10, y: 0, r: 0 },
      });
      vi.restoreAllMocks();
      await move(id, 100);
      await move(id, 200);

      expect(undoCount()).toBe(2);
    });

    it('a repeated object-drag-ended is harmless', async () => {
      const id = seed(() => makeStack(['a']));
      await send({ type: 'object-drag-started' });
      await move(id, 100);
      await send({ type: 'object-drag-ended' });
      await send({ type: 'object-drag-ended' });
      await move(id, 200);

      expect(undoCount()).toBe(2);
    });
  });
});
