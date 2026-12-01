import { describe, it, expect, beforeEach, vi } from 'vitest';
import * as Y from 'yjs';
import { YjsStore, type ObjectChanges, toTableObject } from './YjsStore';
import {
  createObject,
  moveObjects,
  selectObjects,
  setObjectsLocked,
  unselectObjects,
  clearAllSelections,
  exhaustCards,
  flipCards,
  stackObjects,
  unstackCard,
  shuffleStack,
  attachCards,
  detachCard,
  detachAllCards,
  resetTable,
  adjustCounter,
  createDiscardZoneForStack,
  setCardFaceUp,
  discardCardToZone,
  isDiscardPile,
} from './YjsActions';
import type { GameAssets } from '../content';
import {
  ObjectKind,
  type AttachmentData,
  toCardEntries,
  type StackObject,
  type TableObject,
  parseSortKeyPrefix,
} from '@cardtable2/shared';

describe('YjsActions - createObject', () => {
  let store: YjsStore;

  beforeEach(() => {
    store = new YjsStore('test-table');
  });

  describe('Basic Object Creation', () => {
    it('creates a stack object with required fields', () => {
      const id = createObject(store, {
        kind: ObjectKind.Stack,
        pos: { x: 100, y: 200, r: 0 },
        cards: toCardEntries(['card-1', 'card-2']),
        faceUp: true,
      });

      expect(id).toBeDefined();
      expect(typeof id).toBe('string');
      expect(id.length).toBeGreaterThan(0);

      const obj = toTableObject(store.getObjectYMap(id)!);
      expect(obj).not.toBeNull();
      expect(obj?._kind).toBe(ObjectKind.Stack);
      expect(obj?._pos).toEqual({ x: 100, y: 200, r: 0 });
      expect(obj?._locked).toBe(false);
      expect(obj?._selectedBy).toBeNull();
      expect(obj?._containerId).toBeNull();

      // Stack-specific fields (type narrowing)
      if (
        obj &&
        obj._kind === ObjectKind.Stack &&
        '_cards' in obj &&
        '_faceUp' in obj
      ) {
        expect(obj._cards).toEqual(toCardEntries(['card-1', 'card-2']));
        expect(obj._faceUp).toBe(true);
      }
    });

    it('creates a token object', () => {
      const id = createObject(store, {
        kind: ObjectKind.Token,
        pos: { x: 50, y: 75, r: 45 },
        meta: { color: 'red', value: 5 },
      });

      const obj = toTableObject(store.getObjectYMap(id)!);
      expect(obj).not.toBeNull();
      expect(obj?._kind).toBe(ObjectKind.Token);
      expect(obj?._pos).toEqual({ x: 50, y: 75, r: 45 });
      expect(obj?._meta).toEqual({ color: 'red', value: 5 });
    });

    it('creates a zone object', () => {
      const id = createObject(store, {
        kind: ObjectKind.Zone,
        pos: { x: 0, y: 0, r: 0 },
        meta: { width: 500, height: 300 },
      });

      const obj = toTableObject(store.getObjectYMap(id)!);
      expect(obj).not.toBeNull();
      expect(obj?._kind).toBe(ObjectKind.Zone);
      expect(obj?._meta).toEqual({ width: 500, height: 300 });
    });
  });

  describe('Default Values', () => {
    it('uses default values when optional fields are not provided', () => {
      const id = createObject(store, {
        kind: ObjectKind.Token,
        pos: { x: 0, y: 0, r: 0 },
      });

      const obj = toTableObject(store.getObjectYMap(id)!);
      expect(obj?._locked).toBe(false);
      expect(obj?._selectedBy).toBeNull();
      expect(obj?._containerId).toBeNull();
      expect(obj?._meta).toEqual({});
    });

    it('uses default faceUp=true for stacks when not provided', () => {
      const id = createObject(store, {
        kind: ObjectKind.Stack,
        pos: { x: 0, y: 0, r: 0 },
      });

      const obj = toTableObject(store.getObjectYMap(id)!);
      if (
        obj &&
        obj._kind === ObjectKind.Stack &&
        '_cards' in obj &&
        '_faceUp' in obj
      ) {
        expect(obj._faceUp).toBe(true);
      }
    });

    it('uses empty array for cards when not provided', () => {
      const id = createObject(store, {
        kind: ObjectKind.Stack,
        pos: { x: 0, y: 0, r: 0 },
      });

      const obj = toTableObject(store.getObjectYMap(id)!);
      if (
        obj &&
        obj._kind === ObjectKind.Stack &&
        '_cards' in obj &&
        '_faceUp' in obj
      ) {
        expect(obj._cards).toEqual([]);
      }
    });
  });

  describe('Optional Fields', () => {
    it('allows setting locked=true', () => {
      const id = createObject(store, {
        kind: ObjectKind.Token,
        pos: { x: 0, y: 0, r: 0 },
        locked: true,
      });

      const obj = toTableObject(store.getObjectYMap(id)!);
      expect(obj?._locked).toBe(true);
    });

    it('allows setting containerId', () => {
      const id = createObject(store, {
        kind: ObjectKind.Token,
        pos: { x: 0, y: 0, r: 0 },
        containerId: 'zone-1',
      });

      const obj = toTableObject(store.getObjectYMap(id)!);
      expect(obj?._containerId).toBe('zone-1');
    });

    it('allows setting custom metadata', () => {
      const id = createObject(store, {
        kind: ObjectKind.Token,
        pos: { x: 0, y: 0, r: 0 },
        meta: { health: 10, defense: 5, name: 'Guard' },
      });

      const obj = toTableObject(store.getObjectYMap(id)!);
      expect(obj?._meta).toEqual({ health: 10, defense: 5, name: 'Guard' });
    });

    it('allows setting faceUp=false for stacks', () => {
      const id = createObject(store, {
        kind: ObjectKind.Stack,
        pos: { x: 0, y: 0, r: 0 },
        faceUp: false,
      });

      const obj = toTableObject(store.getObjectYMap(id)!);
      if (
        obj &&
        obj._kind === ObjectKind.Stack &&
        '_cards' in obj &&
        '_faceUp' in obj
      ) {
        expect(obj._faceUp).toBe(false);
      }
    });
  });

  describe('SortKey Generation', () => {
    it('generates a sortKey for the first object', () => {
      const id = createObject(store, {
        kind: ObjectKind.Token,
        pos: { x: 0, y: 0, r: 0 },
      });

      const obj = toTableObject(store.getObjectYMap(id)!);
      expect(obj?._sortKey).toBeDefined();
      expect(typeof obj?._sortKey).toBe('string');
    });

    it('generates sortKeys that place newer objects on top', () => {
      const id1 = createObject(store, {
        kind: ObjectKind.Token,
        pos: { x: 0, y: 0, r: 0 },
      });

      const id2 = createObject(store, {
        kind: ObjectKind.Token,
        pos: { x: 10, y: 10, r: 0 },
      });

      const id3 = createObject(store, {
        kind: ObjectKind.Token,
        pos: { x: 20, y: 20, r: 0 },
      });

      const obj1 = toTableObject(store.getObjectYMap(id1)!) as
        | TableObject
        | undefined;
      const obj2 = toTableObject(store.getObjectYMap(id2)!) as
        | TableObject
        | undefined;
      const obj3 = toTableObject(store.getObjectYMap(id3)!) as
        | TableObject
        | undefined;

      // Higher sortKey = on top (lexicographic comparison for strings)
      expect(obj2!._sortKey > obj1!._sortKey).toBe(true);
      expect(obj3!._sortKey > obj2!._sortKey).toBe(true);
    });

    it('generates sortKeys in fractional indexing format', () => {
      const id = createObject(store, {
        kind: ObjectKind.Token,
        pos: { x: 0, y: 0, r: 0 },
      });

      const obj = toTableObject(store.getObjectYMap(id)!);
      // Should be zero-padded 6-digit format (e.g., "000001")
      expect(obj?._sortKey).toMatch(/^\d{6}$/);
    });
  });

  describe('Multiple Object Types', () => {
    it('creates multiple objects of different kinds', () => {
      const stackId = createObject(store, {
        kind: ObjectKind.Stack,
        pos: { x: 0, y: 0, r: 0 },
        cards: toCardEntries(['card-1']),
      });

      const tokenId = createObject(store, {
        kind: ObjectKind.Token,
        pos: { x: 100, y: 100, r: 0 },
      });

      const zoneId = createObject(store, {
        kind: ObjectKind.Zone,
        pos: { x: 200, y: 200, r: 0 },
      });

      expect(store.objects.size).toBe(3);

      const stack = toTableObject(store.getObjectYMap(stackId)!) as
        | TableObject
        | undefined;
      const token = toTableObject(store.getObjectYMap(tokenId)!) as
        | TableObject
        | undefined;
      const zone = toTableObject(store.getObjectYMap(zoneId)!) as
        | TableObject
        | undefined;

      expect(stack?._kind).toBe(ObjectKind.Stack);
      expect(token?._kind).toBe(ObjectKind.Token);
      expect(zone?._kind).toBe(ObjectKind.Zone);
    });
  });

  describe('Counter Meta (ct-c7c)', () => {
    it('populates the full CounterMeta template + instance fields with defaults', () => {
      const id = createObject(store, {
        kind: ObjectKind.Counter,
        pos: { x: 10, y: 20, r: 0 },
      });

      const obj = toTableObject(store.getObjectYMap(id)!);
      expect(obj._kind).toBe(ObjectKind.Counter);
      expect(obj._meta).toEqual({
        type: 'generic',
        typeId: 'generic',
        color: 0xf39c12,
        min: 0,
        max: 99,
        startingValue: 0,
        currentValue: 0,
      });
    });

    it('lets caller override individual CounterMeta fields and derives currentValue from startingValue', () => {
      const id = createObject(store, {
        kind: ObjectKind.Counter,
        pos: { x: 0, y: 0, r: 0 },
        meta: { startingValue: 3, color: 0x123456 },
      });

      const obj = toTableObject(store.getObjectYMap(id)!);
      expect(obj._meta.startingValue).toBe(3);
      expect(obj._meta.currentValue).toBe(3); // follows startingValue
      expect(obj._meta.color).toBe(0x123456);
      // Other fields keep defaults
      expect(obj._meta.type).toBe('generic');
      expect(obj._meta.typeId).toBe('generic');
      expect(obj._meta.min).toBe(0);
      expect(obj._meta.max).toBe(99);
    });

    it('allows currentValue override independently of startingValue', () => {
      const id = createObject(store, {
        kind: ObjectKind.Counter,
        pos: { x: 0, y: 0, r: 0 },
        meta: { startingValue: 5, currentValue: 12 },
      });

      const obj = toTableObject(store.getObjectYMap(id)!);
      expect(obj._meta.startingValue).toBe(5);
      expect(obj._meta.currentValue).toBe(12);
    });

    it('captures plugin-defined type with typeId provenance', () => {
      const id = createObject(store, {
        kind: ObjectKind.Counter,
        pos: { x: 0, y: 0, r: 0 },
        meta: {
          type: 'threat',
          typeId: 'threat',
          text: 'THR',
          min: 0,
          max: 50,
          startingValue: 0,
        },
      });

      const obj = toTableObject(store.getObjectYMap(id)!);
      expect(obj._meta.type).toBe('threat');
      expect(obj._meta.typeId).toBe('threat');
      expect(obj._meta.text).toBe('THR');
      expect(obj._meta.max).toBe(50);
    });

    it('retains typeId when other fields diverge from the template', () => {
      // Simulates a plugin-typed counter whose currentValue and color have
      // since drifted from the type def; typeId still records its origin.
      const id = createObject(store, {
        kind: ObjectKind.Counter,
        pos: { x: 0, y: 0, r: 0 },
        meta: {
          type: 'threat',
          typeId: 'threat',
          color: 0xaa0000, // diverges from type-def default
          currentValue: 42, // diverges from startingValue
        },
      });

      const obj = toTableObject(store.getObjectYMap(id)!);
      expect(obj._meta.typeId).toBe('threat');
      expect(obj._meta.color).toBe(0xaa0000);
      expect(obj._meta.currentValue).toBe(42);
    });

    it('only includes optional text and img when explicitly provided', () => {
      const idWithoutOptionals = createObject(store, {
        kind: ObjectKind.Counter,
        pos: { x: 0, y: 0, r: 0 },
      });
      const objWithoutOptionals = toTableObject(
        store.getObjectYMap(idWithoutOptionals)!,
      );
      expect(objWithoutOptionals._meta).not.toHaveProperty('text');
      expect(objWithoutOptionals._meta).not.toHaveProperty('img');

      const idWithOptionals = createObject(store, {
        kind: ObjectKind.Counter,
        pos: { x: 0, y: 0, r: 0 },
        meta: { text: 'HP', img: 'https://example.com/heart.png' },
      });
      const objWithOptionals = toTableObject(
        store.getObjectYMap(idWithOptionals)!,
      );
      expect(objWithOptionals._meta.text).toBe('HP');
      expect(objWithOptionals._meta.img).toBe('https://example.com/heart.png');
    });

    it('round-trips all CounterMeta fields through the Y.Map (cross-client sync surface)', () => {
      // Two Y.Docs sharing state via Yjs updates is the closest unit-level
      // analogue to multi-client sync; if the meta blob round-trips through
      // an update payload, the same fields reach remote peers.
      const sourceId = createObject(store, {
        kind: ObjectKind.Counter,
        pos: { x: 0, y: 0, r: 0 },
        meta: {
          type: 'threat',
          typeId: 'threat',
          color: 0xff8800,
          text: 'THR',
          img: 'https://example.com/threat.png',
          min: 0,
          max: 25,
          startingValue: 5,
          currentValue: 17,
        },
      });

      // Capture state via the same conversion path used by the renderer.
      const sourceObj = toTableObject(store.getObjectYMap(sourceId)!);

      // Apply the underlying Y.Doc's encoded state to a fresh store; this
      // mirrors what the HocuspocusProvider does on a remote peer.
      const encoded = Y.encodeStateAsUpdate(store.getDoc());

      const peerStore = new YjsStore('peer-table');
      Y.applyUpdate(peerStore.getDoc(), encoded);

      const peerObj = toTableObject(peerStore.getObjectYMap(sourceId)!);

      expect(peerObj._meta).toEqual(sourceObj._meta);
      expect(peerObj._meta.typeId).toBe('threat');
      expect(peerObj._meta.currentValue).toBe(17);
    });
  });

  describe('Store Integration', () => {
    it('object is persisted in YjsStore', () => {
      const id = createObject(store, {
        kind: ObjectKind.Token,
        pos: { x: 0, y: 0, r: 0 },
      });

      // Verify object exists in store
      const allObjects = store.objects;
      expect(allObjects.has(id)).toBe(true);
    });

    it('notifies observers when object is created', async () => {
      const callback = vi.fn();
      store.onObjectsChange(callback);

      const id = createObject(store, {
        kind: ObjectKind.Token,
        pos: { x: 0, y: 0, r: 0 },
      });

      // Wait for Yjs to trigger observers
      await new Promise((resolve) => setTimeout(resolve, 10));

      expect(callback).toHaveBeenCalled();

      // Verify the callback received change information
      const changes = callback.mock.calls[0]?.[0] as ObjectChanges | undefined;
      expect(changes).toBeDefined();
      expect(changes).toHaveProperty('added');
      expect(changes).toHaveProperty('updated');
      expect(changes).toHaveProperty('removed');

      if (changes) {
        expect(changes.added).toHaveLength(1);
        expect(changes.added[0]?.id).toBe(id);
      }
    });
  });
});

describe('YjsActions - moveObjects', () => {
  let store: YjsStore;

  beforeEach(() => {
    store = new YjsStore('test-table');
  });

  describe('Single Object Movement', () => {
    it('updates position of a single object', () => {
      const id = createObject(store, {
        kind: ObjectKind.Token,
        pos: { x: 100, y: 200, r: 0 },
      });

      moveObjects(store, [{ id, pos: { x: 150, y: 250, r: 45 } }]);

      const obj = toTableObject(store.getObjectYMap(id)!);
      expect(obj?._pos).toEqual({ x: 150, y: 250, r: 45 });
    });

    it('preserves all other object properties when moving', () => {
      const id = createObject(store, {
        kind: ObjectKind.Token,
        pos: { x: 0, y: 0, r: 0 },
        meta: { color: 'red', value: 5 },
        locked: true,
      });

      moveObjects(store, [{ id, pos: { x: 100, y: 100, r: 90 } }]);

      const obj = toTableObject(store.getObjectYMap(id)!);
      expect(obj?._kind).toBe(ObjectKind.Token);
      expect(obj?._meta).toEqual({ color: 'red', value: 5 });
      expect(obj?._locked).toBe(true);
      expect(obj?._pos).toEqual({ x: 100, y: 100, r: 90 });
    });

    it('handles rotation changes', () => {
      const id = createObject(store, {
        kind: ObjectKind.Token,
        pos: { x: 50, y: 50, r: 0 },
      });

      moveObjects(store, [{ id, pos: { x: 50, y: 50, r: 180 } }]);

      const obj = toTableObject(store.getObjectYMap(id)!);
      expect(obj?._pos.r).toBe(180);
      expect(obj?._pos.x).toBe(50);
      expect(obj?._pos.y).toBe(50);
    });
  });

  describe('Multiple Object Movement', () => {
    it('moves multiple objects in a single transaction', () => {
      const id1 = createObject(store, {
        kind: ObjectKind.Token,
        pos: { x: 0, y: 0, r: 0 },
      });
      const id2 = createObject(store, {
        kind: ObjectKind.Token,
        pos: { x: 10, y: 10, r: 0 },
      });
      const id3 = createObject(store, {
        kind: ObjectKind.Token,
        pos: { x: 20, y: 20, r: 0 },
      });

      moveObjects(store, [
        { id: id1, pos: { x: 100, y: 100, r: 0 } },
        { id: id2, pos: { x: 200, y: 200, r: 0 } },
        { id: id3, pos: { x: 300, y: 300, r: 0 } },
      ]);

      const obj1 = toTableObject(store.getObjectYMap(id1)!) as
        | TableObject
        | undefined;
      const obj2 = toTableObject(store.getObjectYMap(id2)!) as
        | TableObject
        | undefined;
      const obj3 = toTableObject(store.getObjectYMap(id3)!) as
        | TableObject
        | undefined;

      expect(obj1?._pos).toEqual({ x: 100, y: 100, r: 0 });
      expect(obj2?._pos).toEqual({ x: 200, y: 200, r: 0 });
      expect(obj3?._pos).toEqual({ x: 300, y: 300, r: 0 });
    });

    it('handles partial batch updates correctly', () => {
      const id1 = createObject(store, {
        kind: ObjectKind.Token,
        pos: { x: 0, y: 0, r: 0 },
      });
      const id2 = createObject(store, {
        kind: ObjectKind.Token,
        pos: { x: 10, y: 10, r: 0 },
      });

      // Only move id1, leave id2 unchanged
      moveObjects(store, [{ id: id1, pos: { x: 500, y: 500, r: 0 } }]);

      const obj1 = toTableObject(store.getObjectYMap(id1)!) as
        | TableObject
        | undefined;
      const obj2 = toTableObject(store.getObjectYMap(id2)!) as
        | TableObject
        | undefined;

      expect(obj1?._pos).toEqual({ x: 500, y: 500, r: 0 });
      expect(obj2?._pos).toEqual({ x: 10, y: 10, r: 0 }); // Unchanged
    });
  });

  describe('Stack-Specific Movement', () => {
    it('preserves stack-specific properties when moving', () => {
      const id = createObject(store, {
        kind: ObjectKind.Stack,
        pos: { x: 0, y: 0, r: 0 },
        cards: toCardEntries(['card-1', 'card-2', 'card-3']),
        faceUp: false,
      });

      moveObjects(store, [{ id, pos: { x: 250, y: 350, r: 0 } }]);

      const obj = toTableObject(store.getObjectYMap(id)!);
      expect(obj?._pos).toEqual({ x: 250, y: 350, r: 0 });

      if (
        obj &&
        obj._kind === ObjectKind.Stack &&
        '_cards' in obj &&
        '_faceUp' in obj
      ) {
        expect(obj._cards).toEqual(
          toCardEntries(['card-1', 'card-2', 'card-3']),
        );
        expect(obj._faceUp).toBe(false);
      }
    });
  });

  describe('Edge Cases', () => {
    it('warns when trying to move non-existent object', () => {
      const consoleWarnSpy = vi
        .spyOn(console, 'warn')
        .mockImplementation(() => {});

      moveObjects(store, [
        { id: 'non-existent-id', pos: { x: 100, y: 100, r: 0 } },
      ]);

      expect(consoleWarnSpy).toHaveBeenCalledWith(
        '[moveObjects] Object non-existent-id not found',
      );

      consoleWarnSpy.mockRestore();
    });

    it('handles empty updates array', () => {
      const id = createObject(store, {
        kind: ObjectKind.Token,
        pos: { x: 0, y: 0, r: 0 },
      });

      // Should not throw
      moveObjects(store, []);

      const obj = toTableObject(store.getObjectYMap(id)!);
      expect(obj?._pos).toEqual({ x: 0, y: 0, r: 0 }); // Unchanged
    });

    it('handles mix of valid and invalid object IDs', () => {
      const validId = createObject(store, {
        kind: ObjectKind.Token,
        pos: { x: 0, y: 0, r: 0 },
      });

      const consoleWarnSpy = vi
        .spyOn(console, 'warn')
        .mockImplementation(() => {});

      moveObjects(store, [
        { id: validId, pos: { x: 100, y: 100, r: 0 } },
        { id: 'invalid-id', pos: { x: 200, y: 200, r: 0 } },
      ]);

      // Valid object should be moved
      const obj = toTableObject(store.getObjectYMap(validId)!) as
        | TableObject
        | undefined;
      expect(obj?._pos).toEqual({ x: 100, y: 100, r: 0 });

      // Should warn about invalid ID
      expect(consoleWarnSpy).toHaveBeenCalledWith(
        '[moveObjects] Object invalid-id not found',
      );

      consoleWarnSpy.mockRestore();
    });
  });

  describe('Discard pile membership (_containerId)', () => {
    function makeZoneWithPile(): { zone: string; pile: string } {
      const temp = createObject(store, {
        kind: ObjectKind.Stack,
        pos: { x: 0, y: 0, r: 0 },
        cards: toCardEntries(['temp']),
        faceUp: false,
      });
      const zone = createDiscardZoneForStack(store, temp)!;
      store.deleteObject(temp);
      const pile = createObject(store, {
        kind: ObjectKind.Stack,
        pos: { x: 0, y: 0, r: 0 },
        cards: [{ code: 'top', homeZone: zone }],
        faceUp: true,
      });
      store.getObjectYMap(pile)!.set('_containerId', zone);
      return { zone, pile };
    }

    it('keeps _containerId when the container moves in the same batch', () => {
      const { zone, pile } = makeZoneWithPile();

      moveObjects(store, [
        { id: zone, pos: { x: 300, y: 400, r: 0 } },
        { id: pile, pos: { x: 300, y: 400, r: 0 } },
      ]);

      expect(store.getObjectYMap(pile)!.get('_containerId')).toBe(zone);
    });

    it('clears _containerId when the pile moves without its container', () => {
      const { zone, pile } = makeZoneWithPile();

      moveObjects(store, [{ id: pile, pos: { x: 300, y: 400, r: 0 } }]);

      expect(store.getObjectYMap(zone)).toBeDefined();
      expect(store.getObjectYMap(pile)!.get('_containerId')).toBeNull();
    });

    it('discard after a zone+pile move merges into the moved pile', () => {
      const { zone, pile } = makeZoneWithPile();
      const dest = { x: 300, y: 400, r: 0 };
      moveObjects(store, [
        { id: zone, pos: dest },
        { id: pile, pos: dest },
      ]);

      const card = createObject(store, {
        kind: ObjectKind.Stack,
        pos: { x: 50, y: 50, r: 0 },
        cards: [{ code: 'next', homeZone: zone }],
        faceUp: false,
      });
      expect(discardCardToZone(store, card).result).toBe('routed');

      const piles: string[] = [];
      store.forEachObject((yMap, id) => {
        if (yMap.get('_containerId') === zone) piles.push(id);
      });
      expect(piles).toEqual([pile]);
      const pileYMap = store.getObjectYMap(pile)!;
      expect(pileYMap.get('_pos')).toEqual(dest);
      expect(pileYMap.get('_cards')).toHaveLength(2);
    });
  });

  describe('Store Integration', () => {
    it('triggers observer callbacks when objects are moved', async () => {
      const id = createObject(store, {
        kind: ObjectKind.Token,
        pos: { x: 0, y: 0, r: 0 },
      });

      // Wait for create event to clear
      await new Promise((resolve) => setTimeout(resolve, 10));

      const callback = vi.fn();
      store.onObjectsChange(callback);

      moveObjects(store, [{ id, pos: { x: 100, y: 100, r: 0 } }]);

      // Wait for Yjs to trigger observers
      await new Promise((resolve) => setTimeout(resolve, 10));

      expect(callback).toHaveBeenCalled();

      const changes = callback.mock.calls[0]?.[0] as ObjectChanges | undefined;
      expect(changes).toBeDefined();

      if (changes) {
        expect(changes.updated).toHaveLength(1);
        expect(changes.updated[0]?.id).toBe(id);
        expect(changes.updated[0]?.yMap.get('_pos')).toEqual({
          x: 100,
          y: 100,
          r: 0,
        });
      }
    });

    it('uses single transaction for atomic updates', async () => {
      const id1 = createObject(store, {
        kind: ObjectKind.Token,
        pos: { x: 0, y: 0, r: 0 },
      });
      const id2 = createObject(store, {
        kind: ObjectKind.Token,
        pos: { x: 10, y: 10, r: 0 },
      });

      // Wait for create events
      await new Promise((resolve) => setTimeout(resolve, 10));

      const callback = vi.fn();
      store.onObjectsChange(callback);

      moveObjects(store, [
        { id: id1, pos: { x: 100, y: 100, r: 0 } },
        { id: id2, pos: { x: 200, y: 200, r: 0 } },
      ]);

      // Wait for Yjs to trigger observers
      await new Promise((resolve) => setTimeout(resolve, 10));

      // Should be called once with both updates (atomic transaction)
      expect(callback).toHaveBeenCalledTimes(1);

      const changes = callback.mock.calls[0]?.[0] as ObjectChanges | undefined;
      expect(changes).toBeDefined();

      if (changes) {
        expect(changes.updated).toHaveLength(2);
      }
    });
  });
});

describe('YjsActions - Selection Ownership (M3-T3)', () => {
  let store: YjsStore;
  let actorId: string;

  beforeEach(() => {
    store = new YjsStore('test-table');
    actorId = store.getActorId();
  });

  describe('selectObjects', () => {
    it('selects objects and sets _selectedBy field', () => {
      const id = createObject(store, {
        kind: ObjectKind.Token,
        pos: { x: 0, y: 0, r: 0 },
      });

      const result = selectObjects(store, [id], actorId);

      expect(result.selected).toEqual([id]);
      expect(result.failed).toEqual([]);

      const obj = toTableObject(store.getObjectYMap(id)!);
      expect(obj?._selectedBy).toBe(actorId);
    });

    it('selects multiple objects at once', () => {
      const id1 = createObject(store, {
        kind: ObjectKind.Token,
        pos: { x: 0, y: 0, r: 0 },
      });
      const id2 = createObject(store, {
        kind: ObjectKind.Token,
        pos: { x: 10, y: 10, r: 0 },
      });

      const result = selectObjects(store, [id1, id2], actorId);

      expect(result.selected).toEqual([id1, id2]);
      expect(result.failed).toEqual([]);

      const obj1 = toTableObject(store.getObjectYMap(id1)!) as
        | TableObject
        | undefined;
      const obj2 = toTableObject(store.getObjectYMap(id2)!) as
        | TableObject
        | undefined;
      expect(obj1?._selectedBy).toBe(actorId);
      expect(obj2?._selectedBy).toBe(actorId);
    });

    it('fails to select objects already owned by another actor', () => {
      const id = createObject(store, {
        kind: ObjectKind.Token,
        pos: { x: 0, y: 0, r: 0 },
      });

      // First actor selects
      const actor1 = 'actor-1';
      selectObjects(store, [id], actor1);

      // Second actor tries to select
      const actor2 = 'actor-2';
      const result = selectObjects(store, [id], actor2);

      expect(result.selected).toEqual([]);
      expect(result.failed).toEqual([id]);

      // Should still be owned by first actor
      const obj = toTableObject(store.getObjectYMap(id)!);
      expect(obj?._selectedBy).toBe(actor1);
    });

    it('allows same actor to re-select already selected object', () => {
      const id = createObject(store, {
        kind: ObjectKind.Token,
        pos: { x: 0, y: 0, r: 0 },
      });

      selectObjects(store, [id], actorId);
      const result = selectObjects(store, [id], actorId);

      // Should succeed (already owned by same actor)
      expect(result.selected).toEqual([]);
      expect(result.failed).toEqual([]);

      const obj = toTableObject(store.getObjectYMap(id)!);
      expect(obj?._selectedBy).toBe(actorId);
    });

    it('selects locked objects (lock only blocks dragging)', () => {
      const id = createObject(store, {
        kind: ObjectKind.Token,
        pos: { x: 0, y: 0, r: 0 },
        locked: true,
      });

      const result = selectObjects(store, [id], actorId);

      expect(result.selected).toEqual([id]);
      expect(result.failed).toEqual([]);

      const obj = toTableObject(store.getObjectYMap(id)!);
      expect(obj?._selectedBy).toBe(actorId);
      expect(obj?._locked).toBe(true);
    });

    it('handles partial selection (mix of valid and invalid)', () => {
      const id1 = createObject(store, {
        kind: ObjectKind.Token,
        pos: { x: 0, y: 0, r: 0 },
      });
      const id2 = createObject(store, {
        kind: ObjectKind.Token,
        pos: { x: 10, y: 10, r: 0 },
      });
      selectObjects(store, [id2], 'other-actor');

      const result = selectObjects(store, [id1, id2], actorId);

      expect(result.selected).toEqual([id1]);
      expect(result.failed).toEqual([id2]);

      const obj1 = toTableObject(store.getObjectYMap(id1)!) as
        | TableObject
        | undefined;
      const obj2 = toTableObject(store.getObjectYMap(id2)!) as
        | TableObject
        | undefined;
      expect(obj1?._selectedBy).toBe(actorId);
      expect(obj2?._selectedBy).toBe('other-actor');
    });

    it('warns when trying to select non-existent object', () => {
      const consoleWarnSpy = vi
        .spyOn(console, 'warn')
        .mockImplementation(() => {});

      const result = selectObjects(store, ['non-existent'], actorId);

      expect(result.selected).toEqual([]);
      expect(result.failed).toEqual(['non-existent']);
      expect(consoleWarnSpy).toHaveBeenCalledWith(
        '[selectObjects] Object non-existent not found',
      );

      consoleWarnSpy.mockRestore();
    });
  });

  describe('unselectObjects', () => {
    it('unselects objects owned by actor', () => {
      const id = createObject(store, {
        kind: ObjectKind.Token,
        pos: { x: 0, y: 0, r: 0 },
      });

      selectObjects(store, [id], actorId);
      const result = unselectObjects(store, [id], actorId);

      expect(result).toEqual([id]);

      const obj = toTableObject(store.getObjectYMap(id)!);
      expect(obj?._selectedBy).toBeNull();
    });

    it('unselects multiple objects at once', () => {
      const id1 = createObject(store, {
        kind: ObjectKind.Token,
        pos: { x: 0, y: 0, r: 0 },
      });
      const id2 = createObject(store, {
        kind: ObjectKind.Token,
        pos: { x: 10, y: 10, r: 0 },
      });

      selectObjects(store, [id1, id2], actorId);
      const result = unselectObjects(store, [id1, id2], actorId);

      expect(result).toEqual([id1, id2]);

      const obj1 = toTableObject(store.getObjectYMap(id1)!) as
        | TableObject
        | undefined;
      const obj2 = toTableObject(store.getObjectYMap(id2)!) as
        | TableObject
        | undefined;
      expect(obj1?._selectedBy).toBeNull();
      expect(obj2?._selectedBy).toBeNull();
    });

    it('fails to unselect objects owned by another actor', () => {
      const id = createObject(store, {
        kind: ObjectKind.Token,
        pos: { x: 0, y: 0, r: 0 },
      });

      const actor1 = 'actor-1';
      selectObjects(store, [id], actor1);

      const actor2 = 'actor-2';
      const consoleWarnSpy = vi
        .spyOn(console, 'warn')
        .mockImplementation(() => {});

      const result = unselectObjects(store, [id], actor2);

      expect(result).toEqual([]);
      expect(consoleWarnSpy).toHaveBeenCalled();

      const obj = toTableObject(store.getObjectYMap(id)!);
      expect(obj?._selectedBy).toBe(actor1); // Still owned by actor1

      consoleWarnSpy.mockRestore();
    });

    it('handles unselecting already unselected objects', () => {
      const id = createObject(store, {
        kind: ObjectKind.Token,
        pos: { x: 0, y: 0, r: 0 },
      });

      const consoleWarnSpy = vi
        .spyOn(console, 'warn')
        .mockImplementation(() => {});

      const result = unselectObjects(store, [id], actorId);

      expect(result).toEqual([]);
      expect(consoleWarnSpy).toHaveBeenCalled();

      consoleWarnSpy.mockRestore();
    });

    it('warns when trying to unselect non-existent object', () => {
      const consoleWarnSpy = vi
        .spyOn(console, 'warn')
        .mockImplementation(() => {});

      const result = unselectObjects(store, ['non-existent'], actorId);

      expect(result).toEqual([]);
      expect(consoleWarnSpy).toHaveBeenCalledWith(
        '[unselectObjects] Object non-existent not found',
      );

      consoleWarnSpy.mockRestore();
    });
  });

  describe('clearAllSelections', () => {
    it('clears all selections in the store', () => {
      const id1 = createObject(store, {
        kind: ObjectKind.Token,
        pos: { x: 0, y: 0, r: 0 },
      });
      const id2 = createObject(store, {
        kind: ObjectKind.Token,
        pos: { x: 10, y: 10, r: 0 },
      });

      selectObjects(store, [id1, id2], actorId);

      const cleared = clearAllSelections(store);

      expect(cleared).toBe(2);

      const obj1 = toTableObject(store.getObjectYMap(id1)!) as
        | TableObject
        | undefined;
      const obj2 = toTableObject(store.getObjectYMap(id2)!) as
        | TableObject
        | undefined;
      expect(obj1?._selectedBy).toBeNull();
      expect(obj2?._selectedBy).toBeNull();
    });

    it('clears selections from multiple actors', () => {
      const id1 = createObject(store, {
        kind: ObjectKind.Token,
        pos: { x: 0, y: 0, r: 0 },
      });
      const id2 = createObject(store, {
        kind: ObjectKind.Token,
        pos: { x: 10, y: 10, r: 0 },
      });

      selectObjects(store, [id1], 'actor-1');
      selectObjects(store, [id2], 'actor-2');

      const cleared = clearAllSelections(store);

      expect(cleared).toBe(2);

      const obj1 = toTableObject(store.getObjectYMap(id1)!) as
        | TableObject
        | undefined;
      const obj2 = toTableObject(store.getObjectYMap(id2)!) as
        | TableObject
        | undefined;
      expect(obj1?._selectedBy).toBeNull();
      expect(obj2?._selectedBy).toBeNull();
    });

    it('returns 0 when no selections to clear', () => {
      createObject(store, {
        kind: ObjectKind.Token,
        pos: { x: 0, y: 0, r: 0 },
      });

      const cleared = clearAllSelections(store);

      expect(cleared).toBe(0);
    });

    it('only clears selected objects, not all objects', () => {
      const id1 = createObject(store, {
        kind: ObjectKind.Token,
        pos: { x: 0, y: 0, r: 0 },
      });
      // Create second object (not selected)
      createObject(store, {
        kind: ObjectKind.Token,
        pos: { x: 10, y: 10, r: 0 },
      });

      selectObjects(store, [id1], actorId);

      const cleared = clearAllSelections(store);

      expect(cleared).toBe(1);
      expect(store.objects.size).toBe(2); // Both objects still exist
    });

    it('throws error when excludeDragging option is used', () => {
      const id = createObject(store, {
        kind: ObjectKind.Token,
        pos: { x: 0, y: 0, r: 0 },
      });

      selectObjects(store, [id], actorId);

      expect(() => {
        clearAllSelections(store, { excludeDragging: true });
      }).toThrow('excludeDragging option is not implemented yet');
    });
  });
});

describe('YjsActions - setObjectsLocked', () => {
  let store: YjsStore;

  beforeEach(() => {
    store = new YjsStore('test-table');
  });

  const makeToken = (x: number): string =>
    createObject(store, {
      kind: ObjectKind.Token,
      pos: { x, y: 0, r: 0 },
    });

  it('locks all ids in one transaction and unlocks them', () => {
    const ids = [makeToken(0), makeToken(10)];
    const afterTransaction = vi.fn();
    store.getDoc().on('afterTransaction', afterTransaction);

    setObjectsLocked(store, ids, true);

    expect(afterTransaction).toHaveBeenCalledTimes(1);
    ids.forEach((id) => {
      expect(toTableObject(store.getObjectYMap(id)!)?._locked).toBe(true);
    });

    setObjectsLocked(store, ids, false);

    ids.forEach((id) => {
      expect(toTableObject(store.getObjectYMap(id)!)?._locked).toBe(false);
    });
  });

  it('skips unknown ids without throwing', () => {
    const id = makeToken(0);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    expect(() => setObjectsLocked(store, ['missing', id], true)).not.toThrow();

    expect(warn).toHaveBeenCalledWith(
      '[setObjectsLocked] Object missing not found',
    );
    expect(toTableObject(store.getObjectYMap(id)!)?._locked).toBe(true);
    warn.mockRestore();
  });
});

describe('YjsActions - exhaustCards (M3.5-T2)', () => {
  let store: YjsStore;

  beforeEach(() => {
    store = new YjsStore('test-table');
  });

  describe('Basic Exhaust/Ready Toggle', () => {
    it('exhausts a card (rotates to 90°)', () => {
      const id = createObject(store, {
        kind: ObjectKind.Stack,
        pos: { x: 100, y: 200, r: 0 },
      });

      const result = exhaustCards(store, [id]);

      expect(result).toEqual([id]);

      const obj = toTableObject(store.getObjectYMap(id)!);
      expect(obj?._pos.r).toBe(90);
    });

    it('readies an exhausted card (rotates back to 0°)', () => {
      const id = createObject(store, {
        kind: ObjectKind.Stack,
        pos: { x: 100, y: 200, r: 90 },
      });

      const result = exhaustCards(store, [id]);

      expect(result).toEqual([id]);

      const obj = toTableObject(store.getObjectYMap(id)!);
      expect(obj?._pos.r).toBe(0);
    });

    it('toggles multiple times correctly', () => {
      const id = createObject(store, {
        kind: ObjectKind.Stack,
        pos: { x: 100, y: 200, r: 0 },
      });

      // Exhaust
      exhaustCards(store, [id]);
      expect(toTableObject(store.getObjectYMap(id)!)?._pos.r).toBe(90);

      // Ready
      exhaustCards(store, [id]);
      expect(toTableObject(store.getObjectYMap(id)!)?._pos.r).toBe(0);

      // Exhaust again
      exhaustCards(store, [id]);
      expect(toTableObject(store.getObjectYMap(id)!)?._pos.r).toBe(90);
    });
  });

  describe('Multiple Objects', () => {
    it('exhausts multiple stacks in one transaction', () => {
      const id1 = createObject(store, {
        kind: ObjectKind.Stack,
        pos: { x: 0, y: 0, r: 0 },
      });
      const id2 = createObject(store, {
        kind: ObjectKind.Stack,
        pos: { x: 10, y: 10, r: 0 },
      });

      const result = exhaustCards(store, [id1, id2]);

      expect(result).toEqual([id1, id2]);
      expect(toTableObject(store.getObjectYMap(id1)!)?._pos.r).toBe(90);
      expect(toTableObject(store.getObjectYMap(id2)!)?._pos.r).toBe(90);
    });

    it('readies every stack when the selection is mixed', () => {
      const id1 = createObject(store, {
        kind: ObjectKind.Stack,
        pos: { x: 0, y: 0, r: 0 }, // Ready
      });
      const id2 = createObject(store, {
        kind: ObjectKind.Stack,
        pos: { x: 10, y: 10, r: 90 }, // Exhausted
      });

      const result = exhaustCards(store, [id1, id2]);

      expect(result).toEqual([id1, id2]);
      expect(toTableObject(store.getObjectYMap(id1)!)?._pos.r).toBe(0);
      expect(toTableObject(store.getObjectYMap(id2)!)?._pos.r).toBe(0);
    });

    it('exhausts every stack when all are ready', () => {
      const id1 = createObject(store, {
        kind: ObjectKind.Stack,
        pos: { x: 0, y: 0, r: 0 },
      });
      const id2 = createObject(store, {
        kind: ObjectKind.Stack,
        pos: { x: 10, y: 10, r: 0 },
      });

      exhaustCards(store, [id1, id2]);

      expect(toTableObject(store.getObjectYMap(id1)!)?._pos.r).toBe(90);
      expect(toTableObject(store.getObjectYMap(id2)!)?._pos.r).toBe(90);
    });

    it('readies every stack when all are exhausted', () => {
      const id1 = createObject(store, {
        kind: ObjectKind.Stack,
        pos: { x: 0, y: 0, r: 90 },
      });
      const id2 = createObject(store, {
        kind: ObjectKind.Stack,
        pos: { x: 10, y: 10, r: 90 },
      });

      exhaustCards(store, [id1, id2]);

      expect(toTableObject(store.getObjectYMap(id1)!)?._pos.r).toBe(0);
      expect(toTableObject(store.getObjectYMap(id2)!)?._pos.r).toBe(0);
    });

    it('ignores an exhausted non-stack when deciding the direction', () => {
      const stackId = createObject(store, {
        kind: ObjectKind.Stack,
        pos: { x: 0, y: 0, r: 0 },
      });
      const tokenId = createObject(store, {
        kind: ObjectKind.Token,
        pos: { x: 10, y: 10, r: 90 },
      });

      exhaustCards(store, [stackId, tokenId]);

      expect(toTableObject(store.getObjectYMap(stackId)!)?._pos.r).toBe(90);
      expect(toTableObject(store.getObjectYMap(tokenId)!)?._pos.r).toBe(90);
    });
  });

  describe('Object Type Filtering', () => {
    it('only affects stacks, skips tokens', () => {
      const stackId = createObject(store, {
        kind: ObjectKind.Stack,
        pos: { x: 0, y: 0, r: 0 },
      });
      const tokenId = createObject(store, {
        kind: ObjectKind.Token,
        pos: { x: 10, y: 10, r: 0 },
      });

      const result = exhaustCards(store, [stackId, tokenId]);

      expect(result).toEqual([stackId]); // Only stack affected
      expect(toTableObject(store.getObjectYMap(stackId)!)?._pos.r).toBe(90);
      expect(toTableObject(store.getObjectYMap(tokenId)!)?._pos.r).toBe(0); // Unchanged
    });

    it('skips zones', () => {
      const zoneId = createObject(store, {
        kind: ObjectKind.Zone,
        pos: { x: 0, y: 0, r: 0 },
      });

      const result = exhaustCards(store, [zoneId]);

      expect(result).toEqual([]);
      expect(toTableObject(store.getObjectYMap(zoneId)!)?._pos.r).toBe(0); // Unchanged
    });
  });

  describe('Floating Point Tolerance', () => {
    it('treats 90.05° as exhausted (within tolerance)', () => {
      const id = createObject(store, {
        kind: ObjectKind.Stack,
        pos: { x: 0, y: 0, r: 90.05 },
      });

      const result = exhaustCards(store, [id]);

      expect(result).toEqual([id]);
      expect(toTableObject(store.getObjectYMap(id)!)?._pos.r).toBe(0); // Readied
    });

    it('treats 89.95° as exhausted (within tolerance)', () => {
      const id = createObject(store, {
        kind: ObjectKind.Stack,
        pos: { x: 0, y: 0, r: 89.95 },
      });

      const result = exhaustCards(store, [id]);

      expect(result).toEqual([id]);
      expect(toTableObject(store.getObjectYMap(id)!)?._pos.r).toBe(0); // Readied
    });

    it('treats 45° as ready (not exhausted)', () => {
      const id = createObject(store, {
        kind: ObjectKind.Stack,
        pos: { x: 0, y: 0, r: 45 },
      });

      const result = exhaustCards(store, [id]);

      expect(result).toEqual([id]);
      expect(toTableObject(store.getObjectYMap(id)!)?._pos.r).toBe(90); // Exhausted
    });

    it('normalizes rotation to prevent drift', () => {
      const id = createObject(store, {
        kind: ObjectKind.Stack,
        pos: { x: 0, y: 0, r: 0 },
      });

      // Exhaust
      exhaustCards(store, [id]);
      const rotation1 = toTableObject(store.getObjectYMap(id)!)?._pos.r;
      expect(rotation1).toBe(90);

      // Ready
      exhaustCards(store, [id]);
      const rotation2 = toTableObject(store.getObjectYMap(id)!)?._pos.r;
      expect(rotation2).toBe(0);

      // Verify exact values (no drift)
      expect(typeof rotation1).toBe('number');
      expect(typeof rotation2).toBe('number');
    });
  });

  describe('Edge Cases', () => {
    it('warns when object not found', () => {
      const consoleWarnSpy = vi
        .spyOn(console, 'warn')
        .mockImplementation(() => {});

      const result = exhaustCards(store, ['non-existent']);

      expect(result).toEqual([]);
      expect(consoleWarnSpy).toHaveBeenCalledWith(
        '[exhaustCards] Object non-existent not found',
      );

      consoleWarnSpy.mockRestore();
    });

    it('handles empty array', () => {
      const result = exhaustCards(store, []);

      expect(result).toEqual([]);
    });

    it('handles mix of valid and invalid IDs', () => {
      const validId = createObject(store, {
        kind: ObjectKind.Stack,
        pos: { x: 0, y: 0, r: 0 },
      });

      const consoleWarnSpy = vi
        .spyOn(console, 'warn')
        .mockImplementation(() => {});

      const result = exhaustCards(store, [validId, 'invalid']);

      expect(result).toEqual([validId]);
      expect(toTableObject(store.getObjectYMap(validId)!)?._pos.r).toBe(90);
      expect(consoleWarnSpy).toHaveBeenCalledWith(
        '[exhaustCards] Object invalid not found',
      );

      consoleWarnSpy.mockRestore();
    });
  });

  describe('Position Preservation', () => {
    it('preserves x and y position when exhausting', () => {
      const id = createObject(store, {
        kind: ObjectKind.Stack,
        pos: { x: 123, y: 456, r: 0 },
      });

      exhaustCards(store, [id]);

      const obj = toTableObject(store.getObjectYMap(id)!);
      expect(obj?._pos).toEqual({ x: 123, y: 456, r: 90 });
    });

    it('preserves all other object properties', () => {
      const id = createObject(store, {
        kind: ObjectKind.Stack,
        pos: { x: 100, y: 200, r: 0 },
        cards: toCardEntries(['card-1', 'card-2']),
        faceUp: false,
        meta: { deckName: 'Player 1' },
        locked: false,
      });

      exhaustCards(store, [id]);

      const obj = toTableObject(store.getObjectYMap(id)!);
      expect(obj?._kind).toBe(ObjectKind.Stack);
      expect(obj?._pos.x).toBe(100);
      expect(obj?._pos.y).toBe(200);
      expect(obj?._pos.r).toBe(90);
      expect(obj?._meta).toEqual({ deckName: 'Player 1' });
      expect(obj?._locked).toBe(false);

      if (
        obj &&
        obj._kind === ObjectKind.Stack &&
        '_cards' in obj &&
        '_faceUp' in obj
      ) {
        expect(obj._cards).toEqual(toCardEntries(['card-1', 'card-2']));
        expect(obj._faceUp).toBe(false);
      }
    });
  });
});

describe('YjsActions - flipCards (M3.5-T1)', () => {
  let store: YjsStore;

  beforeEach(() => {
    store = new YjsStore('test-table');
  });

  describe('Basic Flip Toggle', () => {
    it('flips a stack from face up to face down', () => {
      const id = createObject(store, {
        kind: ObjectKind.Stack,
        pos: { x: 100, y: 200, r: 0 },
        faceUp: true,
      });

      const result = flipCards(store, [id]);

      expect(result).toEqual([id]);

      const obj = toTableObject(store.getObjectYMap(id)!);
      if (obj && obj._kind === ObjectKind.Stack && '_faceUp' in obj) {
        expect(obj._faceUp).toBe(false);
      }
    });

    it('flips a stack from face down to face up', () => {
      const id = createObject(store, {
        kind: ObjectKind.Stack,
        pos: { x: 100, y: 200, r: 0 },
        faceUp: false,
      });

      const result = flipCards(store, [id]);

      expect(result).toEqual([id]);

      const obj = toTableObject(store.getObjectYMap(id)!);
      if (obj && obj._kind === ObjectKind.Stack && '_faceUp' in obj) {
        expect(obj._faceUp).toBe(true);
      }
    });

    it('toggles multiple times correctly', () => {
      const id = createObject(store, {
        kind: ObjectKind.Stack,
        pos: { x: 100, y: 200, r: 0 },
        faceUp: true,
      });

      // Flip to face down
      flipCards(store, [id]);
      let obj = toTableObject(store.getObjectYMap(id)!);
      if (obj && obj._kind === ObjectKind.Stack && '_faceUp' in obj) {
        expect(obj._faceUp).toBe(false);
      }

      // Flip to face up
      flipCards(store, [id]);
      obj = toTableObject(store.getObjectYMap(id)!);
      if (obj && obj._kind === ObjectKind.Stack && '_faceUp' in obj) {
        expect(obj._faceUp).toBe(true);
      }
    });
  });

  describe('Multiple Objects', () => {
    it('flips multiple stacks and tokens', () => {
      const stack1 = createObject(store, {
        kind: ObjectKind.Stack,
        pos: { x: 0, y: 0, r: 0 },
        faceUp: true,
      });
      const stack2 = createObject(store, {
        kind: ObjectKind.Stack,
        pos: { x: 10, y: 10, r: 0 },
        faceUp: false,
      });
      const token = createObject(store, {
        kind: ObjectKind.Token,
        pos: { x: 20, y: 20, r: 0 },
        faceUp: true,
      });

      const result = flipCards(store, [stack1, stack2, token]);

      expect(result).toEqual([stack1, stack2, token]);

      const obj1 = toTableObject(store.getObjectYMap(stack1)!) as
        | TableObject
        | undefined;
      const obj2 = toTableObject(store.getObjectYMap(stack2)!) as
        | TableObject
        | undefined;
      const obj3 = toTableObject(store.getObjectYMap(token)!) as
        | TableObject
        | undefined;

      if (obj1 && obj1._kind === ObjectKind.Stack && '_faceUp' in obj1) {
        expect(obj1._faceUp).toBe(false);
      }
      if (obj2 && obj2._kind === ObjectKind.Stack && '_faceUp' in obj2) {
        expect(obj2._faceUp).toBe(true);
      }
      if (obj3 && obj3._kind === ObjectKind.Token && '_faceUp' in obj3) {
        expect(obj3._faceUp).toBe(false);
      }
    });
  });

  describe('Object Type Filtering', () => {
    it('affects stacks and tokens, skips zones', () => {
      const stackId = createObject(store, {
        kind: ObjectKind.Stack,
        pos: { x: 0, y: 0, r: 0 },
        faceUp: true,
      });
      const tokenId = createObject(store, {
        kind: ObjectKind.Token,
        pos: { x: 10, y: 10, r: 0 },
        faceUp: true,
      });
      const zoneId = createObject(store, {
        kind: ObjectKind.Zone,
        pos: { x: 20, y: 20, r: 0 },
      });

      const result = flipCards(store, [stackId, tokenId, zoneId]);

      expect(result).toEqual([stackId, tokenId]); // Zone skipped
    });
  });

  describe('Edge Cases', () => {
    it('warns when object not found', () => {
      const consoleWarnSpy = vi
        .spyOn(console, 'warn')
        .mockImplementation(() => {});

      const result = flipCards(store, ['non-existent']);

      expect(result).toEqual([]);
      expect(consoleWarnSpy).toHaveBeenCalledWith(
        '[flipCards] Object non-existent not found',
      );

      consoleWarnSpy.mockRestore();
    });

    it('handles empty array', () => {
      const result = flipCards(store, []);

      expect(result).toEqual([]);
    });
  });

  describe('Property Preservation', () => {
    it('preserves all other object properties when flipping', () => {
      const id = createObject(store, {
        kind: ObjectKind.Stack,
        pos: { x: 100, y: 200, r: 45 },
        cards: toCardEntries(['card-1', 'card-2']),
        faceUp: true,
        meta: { deckName: 'Player 1' },
      });

      flipCards(store, [id]);

      const obj = toTableObject(store.getObjectYMap(id)!);
      expect(obj?._kind).toBe(ObjectKind.Stack);
      expect(obj?._pos).toEqual({ x: 100, y: 200, r: 45 });
      expect(obj?._meta).toEqual({ deckName: 'Player 1' });

      if (
        obj &&
        obj._kind === ObjectKind.Stack &&
        '_cards' in obj &&
        '_faceUp' in obj
      ) {
        expect(obj._cards).toEqual(toCardEntries(['card-2', 'card-1'])); // Card order reversed on flip
        expect(obj._faceUp).toBe(false);
      }
    });
  });

  describe('Stack Card Order', () => {
    it('reverses card order when flipping a stack', () => {
      const id = createObject(store, {
        kind: ObjectKind.Stack,
        pos: { x: 100, y: 200, r: 0 },
        cards: toCardEntries(['card-1', 'card-2', 'card-3']),
        faceUp: true,
      });

      flipCards(store, [id]);

      const obj = toTableObject(store.getObjectYMap(id)!);
      if (
        obj &&
        obj._kind === ObjectKind.Stack &&
        '_cards' in obj &&
        '_faceUp' in obj
      ) {
        expect(obj._cards).toEqual(
          toCardEntries(['card-3', 'card-2', 'card-1']),
        ); // Reversed
        expect(obj._faceUp).toBe(false);
      }
    });

    it('swaps top and bottom cards on flip', () => {
      const id = createObject(store, {
        kind: ObjectKind.Stack,
        pos: { x: 100, y: 200, r: 0 },
        cards: toCardEntries([
          'top-card',
          'middle-1',
          'middle-2',
          'bottom-card',
        ]),
        faceUp: true,
      });

      flipCards(store, [id]);

      const obj = toTableObject(store.getObjectYMap(id)!);
      if (obj && obj._kind === ObjectKind.Stack) {
        const stackObj = obj as StackObject;
        expect(stackObj._cards[0].code).toBe('bottom-card'); // Was at bottom, now at top
        expect(stackObj._cards[stackObj._cards.length - 1].code).toBe(
          'top-card',
        ); // Was at top, now at bottom
      }
    });

    it('reverses card order on each flip', () => {
      const id = createObject(store, {
        kind: ObjectKind.Stack,
        pos: { x: 100, y: 200, r: 0 },
        cards: toCardEntries(['card-1', 'card-2', 'card-3']),
        faceUp: true,
      });

      // First flip: face down, cards reversed
      flipCards(store, [id]);
      let obj = toTableObject(store.getObjectYMap(id)!);
      if (obj && obj._kind === ObjectKind.Stack && '_cards' in obj) {
        expect(obj._cards).toEqual(
          toCardEntries(['card-3', 'card-2', 'card-1']),
        );
      }

      // Second flip: face up, cards reversed again (back to original)
      flipCards(store, [id]);
      obj = toTableObject(store.getObjectYMap(id)!);
      if (obj && obj._kind === ObjectKind.Stack && '_cards' in obj) {
        expect(obj._cards).toEqual(
          toCardEntries(['card-1', 'card-2', 'card-3']),
        );
      }
    });

    it('handles single-card stacks', () => {
      const id = createObject(store, {
        kind: ObjectKind.Stack,
        pos: { x: 100, y: 200, r: 0 },
        cards: toCardEntries(['only-card']),
        faceUp: true,
      });

      flipCards(store, [id]);

      const obj = toTableObject(store.getObjectYMap(id)!);
      if (obj && obj._kind === ObjectKind.Stack && '_cards' in obj) {
        expect(obj._cards).toEqual(toCardEntries(['only-card'])); // Single card stays same
      }
    });

    it('handles empty card arrays', () => {
      const id = createObject(store, {
        kind: ObjectKind.Stack,
        pos: { x: 100, y: 200, r: 0 },
        cards: toCardEntries([]),
        faceUp: true,
      });

      flipCards(store, [id]);

      const obj = toTableObject(store.getObjectYMap(id)!);
      if (obj && obj._kind === ObjectKind.Stack && '_cards' in obj) {
        expect(obj._cards).toEqual([]); // Empty stays empty
      }
    });
  });
});

describe('YjsActions - stackObjects (M3.5-T3)', () => {
  let store: YjsStore;

  beforeEach(() => {
    store = new YjsStore('test-table');
  });

  describe('Basic Stack Merging', () => {
    it('merges two stacks with target cards at bottom, source cards on top', () => {
      // Create target stack with 2 cards
      const targetId = createObject(store, {
        kind: ObjectKind.Stack,
        pos: { x: 100, y: 100, r: 0 },
        cards: toCardEntries(['target-1', 'target-2']),
        faceUp: true,
      });

      // Create source stack with 2 cards
      const sourceId = createObject(store, {
        kind: ObjectKind.Stack,
        pos: { x: 200, y: 200, r: 0 },
        cards: toCardEntries(['source-1', 'source-2']),
        faceUp: true,
      });

      const result = stackObjects(store, [sourceId], targetId);

      expect(result).toEqual([sourceId]);

      // Verify target stack has merged cards in correct order
      // Source cards on top (indices 0-1), target cards at bottom (indices 2-3)
      const targetObj = toTableObject(store.getObjectYMap(targetId)!);
      if (
        targetObj &&
        targetObj._kind === ObjectKind.Stack &&
        '_cards' in targetObj
      ) {
        expect(targetObj._cards).toEqual(
          toCardEntries(['source-1', 'source-2', 'target-1', 'target-2']),
        );
      }

      // Verify source stack was deleted
      expect(store.getObjectYMap(sourceId)).toBeUndefined();
    });

    it('merges multiple stacks (3+)', () => {
      // Create target stack
      const targetId = createObject(store, {
        kind: ObjectKind.Stack,
        pos: { x: 100, y: 100, r: 0 },
        cards: toCardEntries(['target-1']),
        faceUp: true,
      });

      // Create source stacks
      const source1 = createObject(store, {
        kind: ObjectKind.Stack,
        pos: { x: 200, y: 200, r: 0 },
        cards: toCardEntries(['source1-1', 'source1-2']),
        faceUp: true,
      });

      const source2 = createObject(store, {
        kind: ObjectKind.Stack,
        pos: { x: 300, y: 300, r: 0 },
        cards: toCardEntries(['source2-1']),
        faceUp: true,
      });

      const source3 = createObject(store, {
        kind: ObjectKind.Stack,
        pos: { x: 400, y: 400, r: 0 },
        cards: toCardEntries(['source3-1', 'source3-2', 'source3-3']),
        faceUp: true,
      });

      const result = stackObjects(store, [source1, source2, source3], targetId);

      expect(result).toEqual([source1, source2, source3]);

      // Verify target stack has all cards (sources on top, target at bottom)
      const targetObj = toTableObject(store.getObjectYMap(targetId)!);
      if (
        targetObj &&
        targetObj._kind === ObjectKind.Stack &&
        '_cards' in targetObj
      ) {
        expect(targetObj._cards).toEqual(
          toCardEntries([
            'source1-1',
            'source1-2',
            'source2-1',
            'source3-1',
            'source3-2',
            'source3-3',
            'target-1',
          ]),
        );
      }

      // Verify all source stacks were deleted
      expect(store.getObjectYMap(source1)).toBeUndefined();
      expect(store.getObjectYMap(source2)).toBeUndefined();
      expect(store.getObjectYMap(source3)).toBeUndefined();
    });

    it('uses first id as target when targetId not provided', () => {
      const stack1 = createObject(store, {
        kind: ObjectKind.Stack,
        pos: { x: 100, y: 100, r: 0 },
        cards: toCardEntries(['stack1-1', 'stack1-2']),
        faceUp: true,
      });

      const stack2 = createObject(store, {
        kind: ObjectKind.Stack,
        pos: { x: 200, y: 200, r: 0 },
        cards: toCardEntries(['stack2-1']),
        faceUp: true,
      });

      const stack3 = createObject(store, {
        kind: ObjectKind.Stack,
        pos: { x: 300, y: 300, r: 0 },
        cards: toCardEntries(['stack3-1']),
        faceUp: true,
      });

      // No targetId provided - should use first id (stack1)
      const result = stackObjects(store, [stack1, stack2, stack3]);

      expect(result).toEqual([stack2, stack3]);

      // Verify stack1 is the target and has merged cards (sources on top)
      const stack1Obj = toTableObject(store.getObjectYMap(stack1)!);
      if (
        stack1Obj &&
        stack1Obj._kind === ObjectKind.Stack &&
        '_cards' in stack1Obj
      ) {
        expect(stack1Obj._cards).toEqual(
          toCardEntries(['stack2-1', 'stack3-1', 'stack1-1', 'stack1-2']),
        );
      }

      // Verify stack2 and stack3 were deleted
      expect(store.getObjectYMap(stack2)).toBeUndefined();
      expect(store.getObjectYMap(stack3)).toBeUndefined();
    });
  });

  describe('Target State Wins', () => {
    it('merged stack adopts target _faceUp state', () => {
      const targetId = createObject(store, {
        kind: ObjectKind.Stack,
        pos: { x: 100, y: 100, r: 0 },
        cards: toCardEntries(['target-1']),
        faceUp: false, // Face down
      });

      const sourceId = createObject(store, {
        kind: ObjectKind.Stack,
        pos: { x: 200, y: 200, r: 0 },
        cards: toCardEntries(['source-1']),
        faceUp: true, // Face up (different from target)
      });

      stackObjects(store, [sourceId], targetId);

      const targetObj = toTableObject(store.getObjectYMap(targetId)!);
      if (
        targetObj &&
        targetObj._kind === ObjectKind.Stack &&
        '_faceUp' in targetObj
      ) {
        expect(targetObj._faceUp).toBe(false); // Should still be face down
      }
    });

    it('merged stack preserves target rotation (exhausted state)', () => {
      const targetId = createObject(store, {
        kind: ObjectKind.Stack,
        pos: { x: 100, y: 100, r: 90 }, // Exhausted
        cards: toCardEntries(['target-1']),
        faceUp: true,
      });

      const sourceId = createObject(store, {
        kind: ObjectKind.Stack,
        pos: { x: 200, y: 200, r: 0 }, // Ready (different from target)
        cards: toCardEntries(['source-1']),
        faceUp: true,
      });

      stackObjects(store, [sourceId], targetId);

      const targetObj = toTableObject(store.getObjectYMap(targetId)!);
      expect(targetObj?._pos.r).toBe(90); // Should still be exhausted
    });

    it('merged stack preserves target position', () => {
      const targetId = createObject(store, {
        kind: ObjectKind.Stack,
        pos: { x: 123, y: 456, r: 45 },
        cards: toCardEntries(['target-1']),
        faceUp: true,
      });

      const sourceId = createObject(store, {
        kind: ObjectKind.Stack,
        pos: { x: 789, y: 101, r: 0 },
        cards: toCardEntries(['source-1']),
        faceUp: true,
      });

      stackObjects(store, [sourceId], targetId);

      const targetObj = toTableObject(store.getObjectYMap(targetId)!);
      expect(targetObj?._pos).toEqual({ x: 123, y: 456, r: 45 });
    });
  });

  describe('Error Handling', () => {
    it('throws error when targetId appears in ids array', () => {
      const targetId = createObject(store, {
        kind: ObjectKind.Stack,
        pos: { x: 100, y: 100, r: 0 },
        cards: toCardEntries(['target-1']),
        faceUp: true,
      });

      expect(() => {
        stackObjects(store, [targetId], targetId);
      }).toThrow('targetId cannot appear in ids array');
    });

    it('throws error when ids array is empty and no targetId', () => {
      expect(() => {
        stackObjects(store, []);
      }).toThrow('No target stack specified and ids array is empty');
    });

    it('throws error when target stack not found', () => {
      const sourceId = createObject(store, {
        kind: ObjectKind.Stack,
        pos: { x: 100, y: 100, r: 0 },
        cards: toCardEntries(['source-1']),
        faceUp: true,
      });

      expect(() => {
        stackObjects(store, [sourceId], 'non-existent-target');
      }).toThrow('Target stack non-existent-target not found');
    });

    it('throws error when target is not a stack', () => {
      const tokenId = createObject(store, {
        kind: ObjectKind.Token,
        pos: { x: 100, y: 100, r: 0 },
      });

      const sourceId = createObject(store, {
        kind: ObjectKind.Stack,
        pos: { x: 200, y: 200, r: 0 },
        cards: toCardEntries(['source-1']),
        faceUp: true,
      });

      expect(() => {
        stackObjects(store, [sourceId], tokenId);
      }).toThrow(/Target .* is not a stack/);
    });

    it('warns and skips non-existent source stacks', () => {
      const targetId = createObject(store, {
        kind: ObjectKind.Stack,
        pos: { x: 100, y: 100, r: 0 },
        cards: toCardEntries(['target-1']),
        faceUp: true,
      });

      const validSourceId = createObject(store, {
        kind: ObjectKind.Stack,
        pos: { x: 200, y: 200, r: 0 },
        cards: toCardEntries(['source-1']),
        faceUp: true,
      });

      const consoleWarnSpy = vi
        .spyOn(console, 'warn')
        .mockImplementation(() => {});

      const result = stackObjects(
        store,
        [validSourceId, 'non-existent'],
        targetId,
      );

      expect(result).toEqual([validSourceId]);
      expect(consoleWarnSpy).toHaveBeenCalledWith(
        '[stackObjects] Source stack non-existent not found, skipping',
      );

      consoleWarnSpy.mockRestore();
    });

    it('warns and skips non-stack source objects', () => {
      const targetId = createObject(store, {
        kind: ObjectKind.Stack,
        pos: { x: 100, y: 100, r: 0 },
        cards: toCardEntries(['target-1']),
        faceUp: true,
      });

      const tokenId = createObject(store, {
        kind: ObjectKind.Token,
        pos: { x: 200, y: 200, r: 0 },
      });

      const consoleWarnSpy = vi
        .spyOn(console, 'warn')
        .mockImplementation(() => {});

      const result = stackObjects(store, [tokenId], targetId);

      expect(result).toEqual([]);
      expect(consoleWarnSpy).toHaveBeenCalledWith(
        expect.stringContaining('is not a stack'),
      );

      consoleWarnSpy.mockRestore();
    });

    it('returns empty array when no valid source stacks', () => {
      const targetId = createObject(store, {
        kind: ObjectKind.Stack,
        pos: { x: 100, y: 100, r: 0 },
        cards: toCardEntries(['target-1']),
        faceUp: true,
      });

      const consoleWarnSpy = vi
        .spyOn(console, 'warn')
        .mockImplementation(() => {});

      const result = stackObjects(store, ['non-existent'], targetId);

      expect(result).toEqual([]);
      expect(consoleWarnSpy).toHaveBeenCalledWith(
        '[stackObjects] No valid source stacks to merge',
      );

      consoleWarnSpy.mockRestore();
    });
  });

  describe('Edge Cases', () => {
    it('handles empty source stack (no cards)', () => {
      const targetId = createObject(store, {
        kind: ObjectKind.Stack,
        pos: { x: 100, y: 100, r: 0 },
        cards: toCardEntries(['target-1']),
        faceUp: true,
      });

      const emptySourceId = createObject(store, {
        kind: ObjectKind.Stack,
        pos: { x: 200, y: 200, r: 0 },
        cards: toCardEntries([]), // Empty
        faceUp: true,
      });

      const result = stackObjects(store, [emptySourceId], targetId);

      // Empty sources should be skipped (no cards to add)
      expect(result).toEqual([]);

      const targetObj = toTableObject(store.getObjectYMap(targetId)!);
      if (
        targetObj &&
        targetObj._kind === ObjectKind.Stack &&
        '_cards' in targetObj
      ) {
        expect(targetObj._cards).toEqual(toCardEntries(['target-1'])); // Unchanged
      }
    });

    it('handles target with many cards', () => {
      const manyCards = Array.from({ length: 100 }, (_, i) => `card-${i}`);
      const targetId = createObject(store, {
        kind: ObjectKind.Stack,
        pos: { x: 100, y: 100, r: 0 },
        cards: toCardEntries(manyCards),
        faceUp: true,
      });

      const sourceId = createObject(store, {
        kind: ObjectKind.Stack,
        pos: { x: 200, y: 200, r: 0 },
        cards: toCardEntries(['source-1', 'source-2']),
        faceUp: true,
      });

      stackObjects(store, [sourceId], targetId);

      const targetObj = toTableObject(store.getObjectYMap(targetId)!);
      if (
        targetObj &&
        targetObj._kind === ObjectKind.Stack &&
        '_cards' in targetObj
      ) {
        const cards = (targetObj as { _cards: string[] })._cards;
        expect(cards.length).toBe(102);
        // Source cards should be on top (at beginning of array)
        expect(cards.slice(0, 2)).toEqual(
          toCardEntries(['source-1', 'source-2']),
        );
        // Last 2 target cards should be at the end
        expect(cards.slice(-2)).toEqual(toCardEntries(['card-98', 'card-99']));
      }
    });
  });

  describe('Transaction Atomicity', () => {
    it('uses single transaction for atomic merge', async () => {
      const targetId = createObject(store, {
        kind: ObjectKind.Stack,
        pos: { x: 100, y: 100, r: 0 },
        cards: toCardEntries(['target-1']),
        faceUp: true,
      });

      const source1 = createObject(store, {
        kind: ObjectKind.Stack,
        pos: { x: 200, y: 200, r: 0 },
        cards: toCardEntries(['source1-1']),
        faceUp: true,
      });

      const source2 = createObject(store, {
        kind: ObjectKind.Stack,
        pos: { x: 300, y: 300, r: 0 },
        cards: toCardEntries(['source2-1']),
        faceUp: true,
      });

      // Wait for create events
      await new Promise((resolve) => setTimeout(resolve, 10));

      const callback = vi.fn();
      store.onObjectsChange(callback);

      stackObjects(store, [source1, source2], targetId);

      // Wait for Yjs to trigger observers
      await new Promise((resolve) => setTimeout(resolve, 10));

      // Should be called once with all changes (atomic transaction)
      expect(callback).toHaveBeenCalledTimes(1);
    });
  });

  describe('Attachments (tokens, statuses, modifiers)', () => {
    function makeStack(
      code: string,
      attachments?: AttachmentData,
      extraMeta: Record<string, unknown> = {},
    ): string {
      return createObject(store, {
        kind: ObjectKind.Stack,
        pos: { x: 0, y: 0, r: 0 },
        cards: toCardEntries([code]),
        faceUp: true,
        meta: attachments ? { ...extraMeta, attachments } : extraMeta,
      });
    }

    function attachmentsOf(id: string): AttachmentData | undefined {
      return store.getObjectYMap(id)!.get('_meta')?.attachments as
        | AttachmentData
        | undefined;
    }

    it('carries the source tokens to a target with none', () => {
      const target = makeStack('t');
      const source = makeStack('s', { tokens: { damage: 2 } });

      stackObjects(store, [source], target);

      expect(attachmentsOf(target)).toEqual({ tokens: { damage: 2 } });
    });

    it('leaves the target tokens alone when the source has none', () => {
      const target = makeStack('t', { tokens: { damage: 2 } });
      const source = makeStack('s');

      stackObjects(store, [source], target);

      expect(attachmentsOf(target)).toEqual({ tokens: { damage: 2 } });
    });

    it('sums both sides by default', () => {
      const target = makeStack('t', { tokens: { damage: 2 } });
      const source = makeStack('s', { tokens: { damage: 3, threat: 1 } });

      stackObjects(store, [source], target);

      expect(attachmentsOf(target)).toEqual({
        tokens: { damage: 5, threat: 1 },
      });
    });

    it("keeps only the target's with 'target'", () => {
      const target = makeStack('t', { tokens: { damage: 2 } });
      const source = makeStack('s', { tokens: { threat: 1 } });

      stackObjects(store, [source], target, 'target');

      expect(attachmentsOf(target)).toEqual({ tokens: { damage: 2 } });
    });

    it("keeps only the source's with 'source'", () => {
      const target = makeStack('t', { tokens: { damage: 2 } });
      const source = makeStack('s', { tokens: { threat: 1 } });

      stackObjects(store, [source], target, 'source');

      expect(attachmentsOf(target)).toEqual({ tokens: { threat: 1 } });
    });

    it("sums the two sources with 'source'", () => {
      const target = makeStack('t', { tokens: { damage: 9 } });
      const source1 = makeStack('s1', { tokens: { threat: 1 } });
      const source2 = makeStack('s2', { tokens: { threat: 2, damage: 1 } });

      stackObjects(store, [source1, source2], target, 'source');

      expect(attachmentsOf(target)).toEqual({
        tokens: { threat: 3, damage: 1 },
      });
    });

    it("removes the attachments key when 'source' leaves nothing", () => {
      const target = makeStack('t', { tokens: { damage: 2 } });
      const source = makeStack('s');

      stackObjects(store, [source], target, 'source');

      expect(
        Object.keys(store.getObjectYMap(target)!.get('_meta')!),
      ).not.toContain('attachments');
    });

    it('sums countable statuses using the store status types', () => {
      store.setGameAssets({
        statusTypes: {
          poison: { name: 'Poison', image: 'p.png', countable: true },
          stunned: { name: 'Stunned', image: 's.png' },
        },
      } as unknown as GameAssets);
      const target = makeStack('t', { status: { poison: 1, stunned: 1 } });
      const source = makeStack('s', { status: { poison: 2, stunned: 1 } });

      stackObjects(store, [source], target);

      expect(attachmentsOf(target)).toEqual({
        status: { poison: 3, stunned: 1 },
      });
    });

    it('preserves other target _meta keys', () => {
      const target = makeStack(
        't',
        { tokens: { damage: 1 } },
        { note: 'keep' },
      );
      const source = makeStack('s', { tokens: { damage: 1 } });

      stackObjects(store, [source], target);

      const meta = store.getObjectYMap(target)!.get('_meta');
      expect(meta?.note).toBe('keep');
      expect(meta?.attachments).toEqual({ tokens: { damage: 2 } });
    });

    it('applies the merge in one transaction', async () => {
      const target = makeStack('t', { tokens: { damage: 1 } });
      const source = makeStack('s', { tokens: { damage: 1 } });
      await new Promise((resolve) => setTimeout(resolve, 10));

      const callback = vi.fn();
      store.onObjectsChange(callback);
      stackObjects(store, [source], target);
      await new Promise((resolve) => setTimeout(resolve, 10));

      expect(callback).toHaveBeenCalledTimes(1);
    });
  });
});

describe('YjsActions - isDiscardPile', () => {
  let store: YjsStore;

  beforeEach(() => {
    store = new YjsStore('test-is-discard-pile');
  });

  function makeStack(containerId: string | null): string {
    const id = createObject(store, {
      kind: ObjectKind.Stack,
      pos: { x: 0, y: 0, r: 0 },
      cards: toCardEntries(['a']),
      faceUp: true,
    });
    store.getObjectYMap(id)!.set('_containerId', containerId);
    return id;
  }

  it('is true for a stack in a discard zone', () => {
    const seed = makeStack(null);
    const zoneId = createDiscardZoneForStack(store, seed)!;
    expect(isDiscardPile(store, makeStack(zoneId))).toBe(true);
  });

  it('is false with no container', () => {
    expect(isDiscardPile(store, makeStack(null))).toBe(false);
  });

  it('is false in a non-discard zone', () => {
    const zoneId = createObject(store, {
      kind: ObjectKind.Zone,
      pos: { x: 0, y: 0, r: 0 },
    });
    expect(isDiscardPile(store, makeStack(zoneId))).toBe(false);
  });

  it('is false when the container no longer exists', () => {
    expect(isDiscardPile(store, makeStack('gone'))).toBe(false);
  });
});

describe('YjsActions - unstackCard', () => {
  let store: YjsStore;

  beforeEach(() => {
    store = new YjsStore('test-table');
  });

  describe('Basic Unstacking', () => {
    it('extracts top card from multi-card stack', () => {
      // Create source stack with 3 cards
      const sourceId = createObject(store, {
        kind: ObjectKind.Stack,
        pos: { x: 100, y: 200, r: 0 },
        cards: toCardEntries(['card-1', 'card-2', 'card-3']),
        faceUp: true,
      });

      // Unstack top card
      const newStackId = unstackCard(store, sourceId, { x: 150, y: 250, r: 0 });

      expect(newStackId).not.toBeNull();
      expect(typeof newStackId).toBe('string');

      // Verify new stack has only the top card
      const newStack = toTableObject(store.getObjectYMap(newStackId!)!);
      expect(newStack?._kind).toBe(ObjectKind.Stack);
      expect(newStack?._pos.x).toBe(150);
      expect(newStack?._pos.y).toBe(250);
      if (
        newStack &&
        newStack._kind === ObjectKind.Stack &&
        '_cards' in newStack
      ) {
        expect(newStack._cards).toEqual(toCardEntries(['card-1']));
      }

      // Verify source stack has remaining cards
      const sourceStack = toTableObject(store.getObjectYMap(sourceId)!);
      expect(sourceStack).not.toBeNull();
      if (
        sourceStack &&
        sourceStack._kind === ObjectKind.Stack &&
        '_cards' in sourceStack
      ) {
        expect(sourceStack._cards).toEqual(toCardEntries(['card-2', 'card-3']));
      }
    });

    it('extracts last card and deletes source stack', () => {
      // Create source stack with 1 card
      const sourceId = createObject(store, {
        kind: ObjectKind.Stack,
        pos: { x: 100, y: 200, r: 0 },
        cards: toCardEntries(['only-card']),
        faceUp: true,
      });

      // Unstack the only card
      const newStackId = unstackCard(store, sourceId, { x: 150, y: 250, r: 0 });

      expect(newStackId).not.toBeNull();

      // Verify new stack exists with the card
      const newStack = toTableObject(store.getObjectYMap(newStackId!)!);
      expect(newStack?._kind).toBe(ObjectKind.Stack);
      if (
        newStack &&
        newStack._kind === ObjectKind.Stack &&
        '_cards' in newStack
      ) {
        expect(newStack._cards).toEqual(toCardEntries(['only-card']));
      }

      // Verify source stack was deleted
      const sourceStack = store.getObjectYMap(sourceId);
      expect(sourceStack).toBeUndefined();
    });

    it('inherits face-up state from source stack', () => {
      // Create face-down source stack
      const sourceId = createObject(store, {
        kind: ObjectKind.Stack,
        pos: { x: 100, y: 200, r: 0 },
        cards: toCardEntries(['card-1', 'card-2']),
        faceUp: false,
      });

      // Unstack top card
      const newStackId = unstackCard(store, sourceId, { x: 150, y: 250, r: 0 });

      // Verify new stack is face-down
      const newStack = toTableObject(store.getObjectYMap(newStackId!)!);
      if (
        newStack &&
        newStack._kind === ObjectKind.Stack &&
        '_faceUp' in newStack
      ) {
        expect(newStack._faceUp).toBe(false);
      }
    });

    it('inherits rotation from source stack', () => {
      // Create exhausted (rotated) source stack
      const sourceId = createObject(store, {
        kind: ObjectKind.Stack,
        pos: { x: 100, y: 200, r: 90 },
        cards: toCardEntries(['card-1', 'card-2']),
        faceUp: true,
      });

      // Unstack top card (requested position has r: 0, but should inherit r: 90)
      const newStackId = unstackCard(store, sourceId, { x: 150, y: 250, r: 0 });

      // Verify new stack has inherited rotation
      const newStack = toTableObject(store.getObjectYMap(newStackId!)!);
      expect(newStack?._pos.r).toBe(90);
    });
  });

  describe('Error Handling', () => {
    it('returns null if stack not found', () => {
      const result = unstackCard(store, 'non-existent', {
        x: 150,
        y: 250,
        r: 0,
      });

      expect(result).toBeNull();
    });

    it('returns null if object is not a stack', () => {
      // Create a token (not a stack)
      const tokenId = createObject(store, {
        kind: ObjectKind.Token,
        pos: { x: 100, y: 200, r: 0 },
        meta: { color: 'red' },
      });

      const result = unstackCard(store, tokenId, { x: 150, y: 250, r: 0 });

      expect(result).toBeNull();
    });
  });

  describe('Transaction Atomicity', () => {
    it('executes unstack in single transaction', async () => {
      const sourceId = createObject(store, {
        kind: ObjectKind.Stack,
        pos: { x: 100, y: 200, r: 0 },
        cards: toCardEntries(['card-1', 'card-2']),
        faceUp: true,
      });

      // Wait for create event
      await new Promise((resolve) => setTimeout(resolve, 10));

      const callback = vi.fn();
      store.onObjectsChange(callback);

      unstackCard(store, sourceId, { x: 150, y: 250, r: 0 });

      // Wait for Yjs to trigger observers
      await new Promise((resolve) => setTimeout(resolve, 10));

      // Should be called once with all changes (atomic transaction)
      expect(callback).toHaveBeenCalledTimes(1);
    });
  });

  describe('Z-Order', () => {
    it('creates new stack on top of existing objects', () => {
      // Create source stack
      const sourceId = createObject(store, {
        kind: ObjectKind.Stack,
        pos: { x: 100, y: 200, r: 0 },
        cards: toCardEntries(['card-1', 'card-2']),
        faceUp: true,
      });

      // Get source sortKey
      const sourceStack = toTableObject(store.getObjectYMap(sourceId)!);
      const sourceSortKey = sourceStack?._sortKey;

      // Unstack
      const newStackId = unstackCard(store, sourceId, { x: 150, y: 250, r: 0 });

      // New stack should have higher sortKey
      const newStack = toTableObject(store.getObjectYMap(newStackId!)!);
      const newSortKey = newStack?._sortKey;

      expect(newSortKey).toBeDefined();
      expect(sourceSortKey).toBeDefined();
      if (newSortKey && sourceSortKey) {
        expect(newSortKey > sourceSortKey).toBe(true);
      }
    });
  });
});

describe('shuffleStack', () => {
  let store: YjsStore;

  beforeEach(() => {
    store = new YjsStore('test-shuffle-table');
  });

  it('should randomize card order in stack', () => {
    const stackId = createObject(store, {
      kind: ObjectKind.Stack,
      pos: { x: 0, y: 0, r: 0 },
      cards: toCardEntries(['card-1', 'card-2', 'card-3', 'card-4', 'card-5']),
    });

    const originalCards = [
      ...store
        .getObjectYMap(stackId)!
        .get('_cards')!
        .map((e) => e.code),
    ];

    // Shuffle multiple times to ensure randomness
    let shuffledCount = 0;
    for (let i = 0; i < 10; i++) {
      const success = shuffleStack(store, stackId);
      expect(success).toBe(true);

      const cards = store
        .getObjectYMap(stackId)!
        .get('_cards')!
        .map((e) => e.code);

      // Verify same cards exist
      expect(cards.length).toBe(originalCards.length);
      expect([...cards].sort()).toEqual([...originalCards].sort());

      // Count how many times order changed
      if (cards.some((card, idx) => card !== originalCards[idx])) {
        shuffledCount++;
      }
    }

    // Statistically, at least 8 of 10 shuffles should change order
    expect(shuffledCount).toBeGreaterThanOrEqual(8);
  });

  it('should preserve all cards during shuffle', () => {
    const stackId = createObject(store, {
      kind: ObjectKind.Stack,
      pos: { x: 0, y: 0, r: 0 },
      cards: toCardEntries(['card-a', 'card-b', 'card-c']),
    });

    const originalCards = new Set(
      store
        .getObjectYMap(stackId)!
        .get('_cards')!
        .map((e) => e.code),
    );
    shuffleStack(store, stackId);
    const shuffledCards = new Set(
      store
        .getObjectYMap(stackId)!
        .get('_cards')!
        .map((e) => e.code),
    );

    expect(shuffledCards).toEqual(originalCards);
  });

  it('should return false for non-existent stack', () => {
    const success = shuffleStack(store, 'non-existent');
    expect(success).toBe(false);
  });

  it('should return false for stack with fewer than 2 cards', () => {
    const stackId = createObject(store, {
      kind: ObjectKind.Stack,
      pos: { x: 0, y: 0, r: 0 },
      cards: toCardEntries(['single-card']),
    });

    const success = shuffleStack(store, stackId);
    expect(success).toBe(false);
  });

  it('should return false for empty stack', () => {
    const stackId = createObject(store, {
      kind: ObjectKind.Stack,
      pos: { x: 0, y: 0, r: 0 },
      cards: toCardEntries([]),
    });

    const success = shuffleStack(store, stackId);
    expect(success).toBe(false);
  });

  it('should return false for non-stack objects', () => {
    const tokenId = createObject(store, {
      kind: ObjectKind.Token,
      pos: { x: 0, y: 0, r: 0 },
    });

    const success = shuffleStack(store, tokenId);
    expect(success).toBe(false);
  });

  it('should use single Yjs transaction', () => {
    const stackId = createObject(store, {
      kind: ObjectKind.Stack,
      pos: { x: 0, y: 0, r: 0 },
      cards: toCardEntries(['card-1', 'card-2', 'card-3']),
    });

    // Track Yjs updates
    let updateCount = 0;
    store.getDoc().on('update', () => updateCount++);

    shuffleStack(store, stackId);

    // Should trigger exactly one update (single transaction)
    expect(updateCount).toBe(1);
  });

  it('should preserve all stack properties except _cards during shuffle', () => {
    // Create stack with various properties
    const stackId = createObject(store, {
      kind: ObjectKind.Stack,
      pos: { x: 100, y: 200, r: 90 }, // Exhausted (rotated)
      cards: toCardEntries(['card-1', 'card-2', 'card-3']),
      faceUp: false,
      locked: false,
      meta: { deckName: 'Player 1', customProp: 'value' },
    });

    // Select the stack
    const actorId = store.getActorId();
    selectObjects(store, [stackId], actorId);

    // Capture original state
    const originalObj = toTableObject(store.getObjectYMap(stackId)!);
    const originalCards =
      originalObj && originalObj._kind === ObjectKind.Stack
        ? [...(originalObj as StackObject)._cards]
        : [];

    // Shuffle
    const success = shuffleStack(store, stackId);
    expect(success).toBe(true);

    // Verify: Only _cards changed, everything else preserved
    const shuffledObj = toTableObject(store.getObjectYMap(stackId)!);

    expect(shuffledObj?._pos).toEqual({ x: 100, y: 200, r: 90 });
    expect(shuffledObj?._locked).toBe(false);
    expect(shuffledObj?._selectedBy).toBe(actorId);
    expect(shuffledObj?._meta).toEqual({
      deckName: 'Player 1',
      customProp: 'value',
    });
    expect(shuffledObj?._kind).toBe(ObjectKind.Stack);

    // Verify: Stack-specific properties and cards
    if (shuffledObj && shuffledObj._kind === ObjectKind.Stack) {
      const stackObj = shuffledObj as StackObject;
      expect(stackObj._faceUp).toBe(false);
      const shuffledCards = stackObj._cards;
      expect(shuffledCards.length).toBe(3);
      expect(new Set(shuffledCards)).toEqual(new Set(originalCards));
    }
  });

  it('should handle rapid consecutive shuffles', () => {
    const stackId = createObject(store, {
      kind: ObjectKind.Stack,
      pos: { x: 0, y: 0, r: 0 },
      cards: toCardEntries(['card-1', 'card-2', 'card-3', 'card-4', 'card-5']),
    });

    // Rapidly shuffle 3 times
    const result1 = shuffleStack(store, stackId);
    const result2 = shuffleStack(store, stackId);
    const result3 = shuffleStack(store, stackId);

    // All should succeed
    expect(result1).toBe(true);
    expect(result2).toBe(true);
    expect(result3).toBe(true);

    // Verify: Cards are still valid (all present, no duplicates)
    const cards = store
      .getObjectYMap(stackId)!
      .get('_cards')!
      .map((e) => e.code);
    expect(new Set(cards).size).toBe(5); // No duplicates
    expect(cards.length).toBe(5); // All cards present
    expect(cards).toContain('card-1');
    expect(cards).toContain('card-2');
    expect(cards).toContain('card-3');
    expect(cards).toContain('card-4');
    expect(cards).toContain('card-5');
  });
});

describe('Concurrent Operations', () => {
  let store: YjsStore;

  beforeEach(() => {
    store = new YjsStore('test-concurrent-table');
  });

  describe('stackObjects race conditions', () => {
    it('handles concurrent stack operations on same objects', () => {
      // Create three stacks
      const stack1 = createObject(store, {
        kind: ObjectKind.Stack,
        pos: { x: 100, y: 100, r: 0 },
        cards: toCardEntries(['card-1']),
        faceUp: true,
      });
      const stack2 = createObject(store, {
        kind: ObjectKind.Stack,
        pos: { x: 200, y: 100, r: 0 },
        cards: toCardEntries(['card-2']),
        faceUp: true,
      });
      const stack3 = createObject(store, {
        kind: ObjectKind.Stack,
        pos: { x: 300, y: 100, r: 0 },
        cards: toCardEntries(['card-3']),
        faceUp: true,
      });

      // Simulate two actors trying to stack same objects concurrently
      // Actor 1: stack1 + stack2 -> stack1
      // Actor 2: stack2 + stack3 -> stack2
      // One should succeed, one should fail (stack2 gets deleted by first operation)

      // Use separate transactions to simulate concurrent operations
      let actor1Success = false;
      let actor2Success = false;

      try {
        store.getDoc().transact(() => {
          stackObjects(store, [stack2], stack1);
        });
        actor1Success = true;
      } catch {
        // Expected: might fail if stack2 already deleted
      }

      try {
        store.getDoc().transact(() => {
          stackObjects(store, [stack3], stack2);
        });
        actor2Success = true;
      } catch {
        // Expected: might fail if stack2 already deleted
      }

      // Verify: At least one operation should succeed
      // If both succeed, it means operations didn't conflict
      // If one fails, it's because stack2 was deleted
      expect(actor1Success || actor2Success).toBe(true);

      // Verify stack integrity: deleted stacks should not exist
      if (actor1Success) {
        expect(store.getObjectYMap(stack2)).toBeUndefined();
      }
      if (actor2Success) {
        expect(store.getObjectYMap(stack3)).toBeUndefined();
      }
    });

    it('handles stack operation on object being deleted', async () => {
      // Create two stacks
      const stack1 = createObject(store, {
        kind: ObjectKind.Stack,
        pos: { x: 100, y: 100, r: 0 },
        cards: toCardEntries(['card-1']),
        faceUp: true,
      });
      const stack2 = createObject(store, {
        kind: ObjectKind.Stack,
        pos: { x: 200, y: 100, r: 0 },
        cards: toCardEntries(['card-2']),
        faceUp: true,
      });

      // Wait for objects to be created
      await new Promise((resolve) => setTimeout(resolve, 10));

      // Simulate concurrent operations:
      // Actor 1: Delete stack2
      // Actor 2: Stack stack2 onto stack1
      let deleteSuccess = false;

      try {
        store.getDoc().transact(() => {
          store.deleteObject(stack2);
        });
        deleteSuccess = true;
      } catch {
        // Unexpected
      }

      try {
        store.getDoc().transact(() => {
          stackObjects(store, [stack2], stack1);
        });
        // Stack operation may succeed or fail depending on timing
      } catch {
        // Expected: stack2 no longer exists
      }

      // Delete should always succeed
      expect(deleteSuccess).toBe(true);

      // Stack2 should be deleted regardless of stack operation outcome
      // Note: Current implementation doesn't validate existence before transaction
      // so this test documents current behavior
      expect(store.getObjectYMap(stack2)).toBeUndefined();
    });
  });

  describe('unstackCard race conditions', () => {
    it('handles concurrent unstack operations on same stack', async () => {
      // Create stack with 3 cards
      const stackId = createObject(store, {
        kind: ObjectKind.Stack,
        pos: { x: 100, y: 100, r: 0 },
        cards: toCardEntries(['card-1', 'card-2', 'card-3']),
        faceUp: true,
      });

      // Wait for object to be created
      await new Promise((resolve) => setTimeout(resolve, 10));

      // Simulate two actors unstacking concurrently
      // First unstack (should succeed)
      const newStack1 = unstackCard(store, stackId, { x: 200, y: 100, r: 0 });

      // Second unstack (should also succeed - different top card now)
      const newStack2 = unstackCard(store, stackId, { x: 300, y: 100, r: 0 });

      // Both operations should succeed
      expect(newStack1).not.toBeNull();
      expect(newStack2).not.toBeNull();

      // Verify first new stack has card-1 (was top)
      const stack1Obj = toTableObject(store.getObjectYMap(newStack1!)!);
      if (stack1Obj && stack1Obj._kind === ObjectKind.Stack) {
        expect((stack1Obj as StackObject)._cards).toEqual(
          toCardEntries(['card-1']),
        );
      }

      // Verify second new stack has card-2 (became top after first unstack)
      const stack2Obj = toTableObject(store.getObjectYMap(newStack2!)!);
      if (stack2Obj && stack2Obj._kind === ObjectKind.Stack) {
        expect((stack2Obj as StackObject)._cards).toEqual(
          toCardEntries(['card-2']),
        );
      }

      // Verify source stack still exists with 1 card remaining
      const sourceObj = toTableObject(store.getObjectYMap(stackId)!);
      expect(sourceObj).toBeDefined();
      if (sourceObj && sourceObj._kind === ObjectKind.Stack) {
        expect((sourceObj as StackObject)._cards).toEqual(
          toCardEntries(['card-3']),
        );
      }
    });

    it('handles unstack on stack being deleted', async () => {
      // Create stack with 2 cards
      const stackId = createObject(store, {
        kind: ObjectKind.Stack,
        pos: { x: 100, y: 100, r: 0 },
        cards: toCardEntries(['card-1', 'card-2']),
        faceUp: true,
      });

      // Wait for object to be created
      await new Promise((resolve) => setTimeout(resolve, 10));

      // Delete the stack
      store.deleteObject(stackId);

      // Try to unstack (should fail gracefully)
      const result = unstackCard(store, stackId, { x: 200, y: 100, r: 0 });

      // Should return null (stack not found)
      expect(result).toBeNull();
    });
  });
});

describe('parseSortKeyPrefix', () => {
  it('parses zero-padded 6-digit format', () => {
    expect(parseSortKeyPrefix('000042')).toBe(42);
    expect(parseSortKeyPrefix('001000')).toBe(1000);
    expect(parseSortKeyPrefix('000001')).toBe(1);
  });

  it('parses zero-padded format with sub-key segments', () => {
    expect(parseSortKeyPrefix('000042|999999')).toBe(42);
    expect(parseSortKeyPrefix('000042|000003|000002')).toBe(42);
  });

  it('parses legacy base-36 format', () => {
    expect(parseSortKeyPrefix('rs')).toBe(parseInt('rs', 36));
    expect(parseSortKeyPrefix('a')).toBe(10);
  });

  it('returns 0 for empty or invalid input', () => {
    expect(parseSortKeyPrefix('')).toBe(0);
  });
});

describe('YjsActions - attachCards', () => {
  let store: YjsStore;

  beforeEach(() => {
    store = new YjsStore(`test-room-attach-${Date.now()}`);
  });

  describe('SortKey Assignment', () => {
    it('assigns parent-on-top sortKeys by default', () => {
      const parentId = createObject(store, {
        kind: ObjectKind.Stack,
        pos: { x: 0, y: 0, r: 0 },
        cards: toCardEntries(['parent-card']),
        faceUp: true,
      });
      const childId = createObject(store, {
        kind: ObjectKind.Stack,
        pos: { x: 50, y: 50, r: 0 },
        cards: toCardEntries(['child-card']),
        faceUp: true,
      });

      attachCards(store, [childId], parentId);

      const parentObj = toTableObject(store.getObjectYMap(parentId)!);
      const childObj = toTableObject(store.getObjectYMap(childId)!);

      // Parent should have highest sub-key (999999)
      expect(parentObj._sortKey).toMatch(/^\d{6}\|999999$/);
      // Child should have lower sub-key
      expect(childObj._sortKey).toMatch(/^\d{6}\|\d{6}$/);
      // Parent renders on top (higher sortKey)
      expect(parentObj._sortKey > childObj._sortKey).toBe(true);
    });

    it('assigns children-on-top sortKeys when parentOnTop is false', () => {
      const parentId = createObject(store, {
        kind: ObjectKind.Stack,
        pos: { x: 0, y: 0, r: 0 },
        cards: toCardEntries(['parent-card']),
        faceUp: true,
      });
      const childId = createObject(store, {
        kind: ObjectKind.Stack,
        pos: { x: 50, y: 50, r: 0 },
        cards: toCardEntries(['child-card']),
        faceUp: true,
      });

      const layout = {
        direction: 'bottom' as const,
        revealFraction: 0.25,
        parentOnTop: false,
      };
      attachCards(store, [childId], parentId, layout);

      const parentObj = toTableObject(store.getObjectYMap(parentId)!);
      const childObj = toTableObject(store.getObjectYMap(childId)!);

      // Child renders on top (higher sortKey)
      expect(childObj._sortKey > parentObj._sortKey).toBe(true);
    });

    it('assigns unique sortKeys to multiple children', () => {
      const parentId = createObject(store, {
        kind: ObjectKind.Stack,
        pos: { x: 0, y: 0, r: 0 },
        cards: toCardEntries(['parent-card']),
        faceUp: true,
      });
      const child1Id = createObject(store, {
        kind: ObjectKind.Stack,
        pos: { x: 50, y: 50, r: 0 },
        cards: toCardEntries(['child-1']),
        faceUp: true,
      });
      const child2Id = createObject(store, {
        kind: ObjectKind.Stack,
        pos: { x: 100, y: 100, r: 0 },
        cards: toCardEntries(['child-2']),
        faceUp: true,
      });

      attachCards(store, [child1Id, child2Id], parentId);

      const child1Obj = toTableObject(store.getObjectYMap(child1Id)!);
      const child2Obj = toTableObject(store.getObjectYMap(child2Id)!);

      // Children must have different sortKeys
      expect(child1Obj._sortKey).not.toBe(child2Obj._sortKey);
    });
  });

  describe('dangling attachment cleanup', () => {
    it('filters out dangling IDs from existing _attachedCardIds when attaching', () => {
      const parentId = createObject(store, {
        kind: ObjectKind.Stack,
        pos: { x: 0, y: 0, r: 0 },
        cards: toCardEntries(['parent-card']),
        faceUp: true,
      });
      const child1Id = createObject(store, {
        kind: ObjectKind.Stack,
        pos: { x: 50, y: 50, r: 0 },
        cards: toCardEntries(['child-1']),
        faceUp: true,
      });
      const newChildId = createObject(store, {
        kind: ObjectKind.Stack,
        pos: { x: 100, y: 100, r: 0 },
        cards: toCardEntries(['new-child']),
        faceUp: true,
      });

      // Attach child1 normally
      attachCards(store, [child1Id], parentId);

      // Manually inject a dangling ID into the parent's attachment list
      const parentYMap = store.getObjectYMap(parentId)!;
      const currentIds = parentYMap.get('_attachedCardIds') as string[];
      parentYMap.set('_attachedCardIds', [...currentIds, 'deleted-object-id']);

      // Now attach another child — the dangling ID should be filtered out
      attachCards(store, [newChildId], parentId);

      const parentObj = toTableObject(parentYMap);
      const attachedIds = (parentObj as { _attachedCardIds?: string[] })
        ._attachedCardIds;

      // Should contain child1 and newChild, but NOT the dangling ID
      expect(attachedIds).toContain(child1Id);
      expect(attachedIds).toContain(newChildId);
      expect(attachedIds).not.toContain('deleted-object-id');
    });

    it('computes correct fan positions without dangling IDs', () => {
      const parentId = createObject(store, {
        kind: ObjectKind.Stack,
        pos: { x: 0, y: 0, r: 0 },
        cards: toCardEntries(['parent-card']),
        faceUp: true,
      });
      const childId = createObject(store, {
        kind: ObjectKind.Stack,
        pos: { x: 50, y: 50, r: 0 },
        cards: toCardEntries(['child']),
        faceUp: true,
      });

      // Inject a dangling ID before attaching
      const parentYMap = store.getObjectYMap(parentId)!;
      parentYMap.set('_attachedCardIds', ['dangling-1', 'dangling-2']);

      // Attach a real child
      attachCards(store, [childId], parentId);

      const parentObj = toTableObject(parentYMap);
      const attachedIds = (parentObj as { _attachedCardIds?: string[] })
        ._attachedCardIds;

      // Only the real child should be in the list
      expect(attachedIds).toHaveLength(1);
      expect(attachedIds).toContain(childId);
    });
  });

  describe('detachCard sortKeys', () => {
    it('gives detached card a fresh base sortKey', () => {
      const parentId = createObject(store, {
        kind: ObjectKind.Stack,
        pos: { x: 0, y: 0, r: 0 },
        cards: toCardEntries(['parent-card']),
        faceUp: true,
      });
      const childId = createObject(store, {
        kind: ObjectKind.Stack,
        pos: { x: 50, y: 50, r: 0 },
        cards: toCardEntries(['child-card']),
        faceUp: true,
      });

      attachCards(store, [childId], parentId);
      detachCard(store, childId);

      const childObj = toTableObject(store.getObjectYMap(childId)!);
      // After detach, sortKey should be a base key (no sub-segments)
      expect(childObj._sortKey).toMatch(/^\d{6}$/);
    });

    it('detached card sortKey does not collide with parent', () => {
      const parentId = createObject(store, {
        kind: ObjectKind.Stack,
        pos: { x: 0, y: 0, r: 0 },
        cards: toCardEntries(['parent-card']),
        faceUp: true,
      });
      const childId = createObject(store, {
        kind: ObjectKind.Stack,
        pos: { x: 50, y: 50, r: 0 },
        cards: toCardEntries(['child-card']),
        faceUp: true,
      });

      attachCards(store, [childId], parentId);
      detachCard(store, childId);

      const parentObj = toTableObject(store.getObjectYMap(parentId)!);
      const childObj = toTableObject(store.getObjectYMap(childId)!);

      // Detached card must have a different sortKey than the parent
      expect(childObj._sortKey).not.toBe(parentObj._sortKey);
    });

    it('detached card sortKey is above all existing objects', () => {
      // Create a bystander with a high sortKey to ensure detach doesn't collide
      const bystanderId = createObject(store, {
        kind: ObjectKind.Stack,
        pos: { x: 200, y: 200, r: 0 },
        cards: toCardEntries(['bystander']),
        faceUp: true,
      });
      const parentId = createObject(store, {
        kind: ObjectKind.Stack,
        pos: { x: 0, y: 0, r: 0 },
        cards: toCardEntries(['parent-card']),
        faceUp: true,
      });
      const childId = createObject(store, {
        kind: ObjectKind.Stack,
        pos: { x: 50, y: 50, r: 0 },
        cards: toCardEntries(['child-card']),
        faceUp: true,
      });

      attachCards(store, [childId], parentId);
      detachCard(store, childId);

      const bystanderObj = toTableObject(store.getObjectYMap(bystanderId)!);
      const childObj = toTableObject(store.getObjectYMap(childId)!);

      // Detached card should sort above all existing objects
      expect(childObj._sortKey > bystanderObj._sortKey).toBe(true);
    });
  });

  describe('detachAllCards sortKeys', () => {
    it('gives each detached child a unique sortKey', () => {
      const parentId = createObject(store, {
        kind: ObjectKind.Stack,
        pos: { x: 0, y: 0, r: 0 },
        cards: toCardEntries(['parent-card']),
        faceUp: true,
      });
      const child1Id = createObject(store, {
        kind: ObjectKind.Stack,
        pos: { x: 50, y: 50, r: 0 },
        cards: toCardEntries(['child-1']),
        faceUp: true,
      });
      const child2Id = createObject(store, {
        kind: ObjectKind.Stack,
        pos: { x: 100, y: 100, r: 0 },
        cards: toCardEntries(['child-2']),
        faceUp: true,
      });

      attachCards(store, [child1Id, child2Id], parentId);
      detachAllCards(store, parentId);

      const child1Obj = toTableObject(store.getObjectYMap(child1Id)!);
      const child2Obj = toTableObject(store.getObjectYMap(child2Id)!);

      // Each child must have a unique base key
      expect(child1Obj._sortKey).toMatch(/^\d{6}$/);
      expect(child2Obj._sortKey).toMatch(/^\d{6}$/);
      expect(child1Obj._sortKey).not.toBe(child2Obj._sortKey);
    });

    it('detached children sortKeys are above all existing objects', () => {
      // Create a bystander with a high sortKey
      const bystanderId = createObject(store, {
        kind: ObjectKind.Stack,
        pos: { x: 200, y: 200, r: 0 },
        cards: toCardEntries(['bystander']),
        faceUp: true,
      });
      const parentId = createObject(store, {
        kind: ObjectKind.Stack,
        pos: { x: 0, y: 0, r: 0 },
        cards: toCardEntries(['parent-card']),
        faceUp: true,
      });
      const child1Id = createObject(store, {
        kind: ObjectKind.Stack,
        pos: { x: 50, y: 50, r: 0 },
        cards: toCardEntries(['child-1']),
        faceUp: true,
      });
      const child2Id = createObject(store, {
        kind: ObjectKind.Stack,
        pos: { x: 100, y: 100, r: 0 },
        cards: toCardEntries(['child-2']),
        faceUp: true,
      });

      attachCards(store, [child1Id, child2Id], parentId);
      detachAllCards(store, parentId);

      const bystanderObj = toTableObject(store.getObjectYMap(bystanderId)!);
      const child1Obj = toTableObject(store.getObjectYMap(child1Id)!);
      const child2Obj = toTableObject(store.getObjectYMap(child2Id)!);

      // Both detached children should sort above all existing objects
      expect(child1Obj._sortKey > bystanderObj._sortKey).toBe(true);
      expect(child2Obj._sortKey > bystanderObj._sortKey).toBe(true);
    });
  });
});

// ============================================================================
// resetTable Tests
// ============================================================================

describe('YjsActions - resetTable', () => {
  let store: YjsStore;

  beforeEach(() => {
    store = new YjsStore('test-reset-table');
  });

  it('clears placed objects', () => {
    const stackId = createObject(store, {
      kind: ObjectKind.Stack,
      pos: { x: 0, y: 0, r: 0 },
      cards: toCardEntries(['card-1']),
      faceUp: true,
    });

    expect(store.getObjectYMap(stackId)).toBeDefined();
    expect(store.objects.size).toBeGreaterThan(0);

    resetTable(store);

    expect(store.objects.size).toBe(0);
  });

  it('clears loadedScenario metadata', () => {
    store.metadata.set('loadedScenario', {
      type: 'plugin',
      pluginId: 'test-plugin',
      scenarioFile: 'scenario-1.json',
      loadedAt: 1234,
      scenarioName: 'Test',
    });

    expect(store.metadata.get('loadedScenario')).toBeDefined();

    resetTable(store);

    expect(store.metadata.get('loadedScenario')).toBeUndefined();
  });

  it('preserves pluginId metadata (the table is still bound to the plugin)', () => {
    store.metadata.set('pluginId', 'test-plugin');
    store.metadata.set('loadedScenario', {
      type: 'plugin',
      pluginId: 'test-plugin',
      scenarioFile: 'scenario-1.json',
      loadedAt: 1234,
      scenarioName: 'Test',
    });

    resetTable(store);

    // pluginId is the table's identity for its plugin — must survive reset.
    expect(store.metadata.get('pluginId')).toBe('test-plugin');
  });

  it('preserves store.gameAssets (still valid for the bound plugin)', () => {
    const assets = {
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
    };
    store.setGameAssets(assets);
    expect(store.getGameAssets()).toBe(assets);

    resetTable(store);

    // gameAssets stay loaded — no reason to invalidate the renderer's caches.
    expect(store.getGameAssets()).toBe(assets);
  });
});

describe('YjsActions - adjustCounter (ct-d2p)', () => {
  let store: YjsStore;

  beforeEach(() => {
    store = new YjsStore('test-table-counter-adjust');
  });

  function makeCounter(meta: Record<string, unknown> = {}): string {
    return createObject(store, {
      kind: ObjectKind.Counter,
      pos: { x: 0, y: 0, r: 0 },
      meta,
    });
  }

  function readCounterMeta(id: string): Record<string, unknown> {
    const obj = toTableObject(store.getObjectYMap(id)!);
    return obj?._meta ?? {};
  }

  it('increments currentValue by a positive delta', () => {
    const id = makeCounter({ startingValue: 3 });
    const result = adjustCounter(store, id, 1);
    expect(result).toEqual({ newValue: 4, clamped: false });
    expect(readCounterMeta(id).currentValue).toBe(4);
  });

  it('decrements currentValue by a negative delta', () => {
    const id = makeCounter({ startingValue: 5 });
    const result = adjustCounter(store, id, -2);
    expect(result).toEqual({ newValue: 3, clamped: false });
    expect(readCounterMeta(id).currentValue).toBe(3);
  });

  it('clamps at max boundary and reports clamped=true with no value change', () => {
    const id = makeCounter({ startingValue: 99, max: 99 });
    const result = adjustCounter(store, id, 1);
    expect(result).toEqual({ newValue: 99, clamped: true });
    expect(readCounterMeta(id).currentValue).toBe(99);
  });

  it('clamps at min boundary and reports clamped=true with no value change', () => {
    const id = makeCounter({ startingValue: 0, min: 0 });
    const result = adjustCounter(store, id, -1);
    expect(result).toEqual({ newValue: 0, clamped: true });
    expect(readCounterMeta(id).currentValue).toBe(0);
  });

  it('clamps a multi-step delta to the boundary (still reports the new clamped value)', () => {
    const id = makeCounter({ startingValue: 5, max: 7 });
    const result = adjustCounter(store, id, 10);
    // We started at 5, requested +10, clamped to 7. The "clamped" flag in
    // the result type is reserved for "no movement at all" boundary taps;
    // a delta that moved the value but was capped is still reported as
    // clamped=false because the consumer doesn't need to flash.
    expect(result).toEqual({ newValue: 7, clamped: false });
    expect(readCounterMeta(id).currentValue).toBe(7);
  });

  it('returns null for non-Counter kinds', () => {
    const id = createObject(store, {
      kind: ObjectKind.Token,
      pos: { x: 0, y: 0, r: 0 },
    });
    const result = adjustCounter(store, id, 1);
    expect(result).toBeNull();
  });

  it('returns null for missing object', () => {
    const result = adjustCounter(store, 'no-such-id', 1);
    expect(result).toBeNull();
  });

  it('preserves all other meta fields when writing the new currentValue', () => {
    const id = makeCounter({
      color: 0xabcdef,
      text: 'HP',
      min: -5,
      max: 10,
      startingValue: 3,
    });
    adjustCounter(store, id, 2);
    const meta = readCounterMeta(id);
    expect(meta).toMatchObject({
      type: 'generic',
      typeId: 'generic',
      color: 0xabcdef,
      text: 'HP',
      min: -5,
      max: 10,
      startingValue: 3,
      currentValue: 5,
    });
  });
});

describe('createDiscardZoneForStack', () => {
  let store: YjsStore;

  beforeEach(() => {
    store = new YjsStore('test-discard-zone-table');
  });

  it('returns null for a missing stack id', () => {
    const result = createDiscardZoneForStack(store, 'nonexistent');
    expect(result).toBeNull();
  });

  it('returns null when the id is not a stack', () => {
    const zoneId = createObject(store, {
      kind: ObjectKind.Zone,
      pos: { x: 0, y: 0, r: 0 },
    });

    const result = createDiscardZoneForStack(store, zoneId);
    expect(result).toBeNull();
  });

  it('creates a Zone object with _meta.isDiscardZone true', () => {
    const stackId = createObject(store, {
      kind: ObjectKind.Stack,
      pos: { x: 100, y: 100, r: 0 },
      cards: toCardEntries(['card-1', 'card-2']),
      faceUp: true,
    });

    const newZoneId = createDiscardZoneForStack(store, stackId);
    expect(newZoneId).not.toBeNull();

    const zoneYMap = store.getObjectYMap(newZoneId!);
    expect(zoneYMap).toBeDefined();
    expect(zoneYMap!.get('_kind')).toBe(ObjectKind.Zone);

    const meta = zoneYMap!.get('_meta') as Record<string, unknown>;
    expect(meta.isDiscardZone).toBe(true);
  });

  it('tags every card in the stack with homeZone = the new zone id', () => {
    const stackId = createObject(store, {
      kind: ObjectKind.Stack,
      pos: { x: 0, y: 0, r: 0 },
      cards: toCardEntries(['card-a', 'card-b', 'card-c', 'card-d', 'card-e']),
      faceUp: true,
    });

    const newZoneId = createDiscardZoneForStack(store, stackId);
    expect(newZoneId).not.toBeNull();

    expect(store.getObjectYMap(stackId)!.get('_cards')).toEqual(
      ['card-a', 'card-b', 'card-c', 'card-d', 'card-e'].map((code) => ({
        code,
        homeZone: newZoneId,
      })),
    );
  });

  it('retags cards that already have a home (newest zone wins)', () => {
    const stackId = createObject(store, {
      kind: ObjectKind.Stack,
      pos: { x: 0, y: 0, r: 0 },
      cards: toCardEntries(['card-1', 'card-2']),
      faceUp: true,
    });

    const first = createDiscardZoneForStack(store, stackId)!;
    const second = createDiscardZoneForStack(store, stackId)!;

    expect(second).not.toBe(first);
    expect(
      store
        .getObjectYMap(stackId)!
        .get('_cards')!
        .map((e) => e.homeZone),
    ).toEqual([second, second]);
  });

  it('places the zone immediately to the right of the source stack', () => {
    const stackId = createObject(store, {
      kind: ObjectKind.Stack,
      pos: { x: 200, y: 300, r: 0 },
      cards: toCardEntries(['card-1']),
      faceUp: true,
    });

    const newZoneId = createDiscardZoneForStack(store, stackId);
    expect(newZoneId).not.toBeNull();

    const zoneYMap = store.getObjectYMap(newZoneId!)!;
    const zonePos = zoneYMap.get('_pos') as { x: number; y: number; r: number };

    // Zone center = stack center + CARD_WIDTH/2 + gap + DISCARD_ZONE_WIDTH/2
    // CARD_WIDTH=63, gap=8, DISCARD_ZONE_WIDTH=71 → offset=75
    expect(zonePos.x).toBe(275);
    expect(zonePos.y).toBe(300);
    expect(zonePos.r).toBe(0);
  });

  it('creates a discard zone with card-sized dimensions in meta', () => {
    const stackId = createObject(store, {
      kind: ObjectKind.Stack,
      pos: { x: 0, y: 0, r: 0 },
      cards: toCardEntries(['card-1']),
      faceUp: true,
    });

    const newZoneId = createDiscardZoneForStack(store, stackId);
    expect(newZoneId).not.toBeNull();

    const meta = store.getObjectYMap(newZoneId!)!.get('_meta') as Record<
      string,
      unknown
    >;
    // CARD_WIDTH=63+8=71, CARD_HEIGHT=88+8=96
    expect(meta.width).toBe(71);
    expect(meta.height).toBe(96);
  });

  it('creates a zone and leaves an empty stack empty', () => {
    const stackId = createObject(store, {
      kind: ObjectKind.Stack,
      pos: { x: 0, y: 0, r: 0 },
      cards: toCardEntries([]),
      faceUp: true,
    });

    const newZoneId = createDiscardZoneForStack(store, stackId);
    expect(newZoneId).not.toBeNull();
    expect(store.getObjectYMap(stackId)!.get('_cards')).toEqual([]);
  });
});

describe('setCardFaceUp', () => {
  let store: YjsStore;

  beforeEach(() => {
    store = new YjsStore('test-setcardface-table');
  });

  it('sets a face-down stack to face-up', () => {
    const id = createObject(store, {
      kind: ObjectKind.Stack,
      pos: { x: 0, y: 0, r: 0 },
      cards: toCardEntries(['card-1']),
      faceUp: false,
    });

    const result = setCardFaceUp(store, id, true);
    expect(result).toBe(true);
    expect(store.getObjectYMap(id)!.get('_faceUp')).toBe(true);
  });

  it('sets a face-up stack to face-down', () => {
    const id = createObject(store, {
      kind: ObjectKind.Stack,
      pos: { x: 0, y: 0, r: 0 },
      cards: toCardEntries(['card-1']),
      faceUp: true,
    });

    const result = setCardFaceUp(store, id, false);
    expect(result).toBe(true);
    expect(store.getObjectYMap(id)!.get('_faceUp')).toBe(false);
  });

  it('is idempotent: calling twice with same value leaves state unchanged', () => {
    const id = createObject(store, {
      kind: ObjectKind.Stack,
      pos: { x: 0, y: 0, r: 0 },
      cards: toCardEntries(['card-1']),
      faceUp: false,
    });

    setCardFaceUp(store, id, true);
    setCardFaceUp(store, id, true);
    expect(store.getObjectYMap(id)!.get('_faceUp')).toBe(true);
  });

  it('returns false for a missing object', () => {
    expect(setCardFaceUp(store, 'nonexistent', true)).toBe(false);
  });

  it('returns false for a non-Stack object', () => {
    const id = createObject(store, {
      kind: ObjectKind.Zone,
      pos: { x: 0, y: 0, r: 0 },
    });
    expect(setCardFaceUp(store, id, true)).toBe(false);
  });
});

describe('discardCardToZone', () => {
  let store: YjsStore;

  beforeEach(() => {
    store = new YjsStore('test-discardcard-table');
  });

  function setupSourceAndZone(cards: string[], faceUp = false) {
    const stackId = createObject(store, {
      kind: ObjectKind.Stack,
      pos: { x: 100, y: 100, r: 0 },
      cards: toCardEntries(cards),
      faceUp,
    });
    const zoneId = createDiscardZoneForStack(store, stackId)!;
    return { stackId, zoneId };
  }

  it('returns no-home and moves nothing for an untagged card', () => {
    const orphanStackId = createObject(store, {
      kind: ObjectKind.Stack,
      pos: { x: 0, y: 0, r: 0 },
      cards: toCardEntries(['orphan-card', 'other']),
      faceUp: false,
    });
    expect(discardCardToZone(store, orphanStackId).result).toBe('no-home');
    expect(store.getObjectYMap(orphanStackId)!.get('_cards')).toEqual(
      toCardEntries(['orphan-card', 'other']),
    );
  });

  it('returns no-home and moves nothing when the tagged zone was deleted', () => {
    const { stackId, zoneId } = setupSourceAndZone(['card-1', 'card-2']);
    store.deleteObject(zoneId);

    expect(discardCardToZone(store, stackId).result).toBe('no-home');
    expect(
      store
        .getObjectYMap(stackId)!
        .get('_cards')!
        .map((e) => e.code),
    ).toEqual(['card-1', 'card-2']);
  });

  it('returns no-home when the tagged object is not a discard zone', () => {
    const plainZone = createObject(store, {
      kind: ObjectKind.Zone,
      pos: { x: 0, y: 0, r: 0 },
    });
    const stackId = createObject(store, {
      kind: ObjectKind.Stack,
      pos: { x: 0, y: 0, r: 0 },
      cards: [{ code: 'card-1', homeZone: plainZone }],
      faceUp: false,
    });
    expect(discardCardToZone(store, stackId).result).toBe('no-home');
  });

  it('returns invalid for a stack id that does not exist', () => {
    setupSourceAndZone(['card-1']);
    expect(discardCardToZone(store, 'no-such-stack').result).toBe('invalid');
  });

  it('the discarded card keeps its homeZone tag in the pile', () => {
    const { stackId, zoneId } = setupSourceAndZone(['card-1']);
    expect(discardCardToZone(store, stackId).result).toBe('routed');

    const pileId = store.filterObjects(
      (yMap) => yMap.get('_containerId') === zoneId,
    )[0];
    expect(store.getObjectYMap(pileId)!.get('_cards')).toEqual([
      { code: 'card-1', homeZone: zoneId },
    ]);
  });

  it('routes two cards sharing a code to their own origin zones (split and merge)', () => {
    const originA = createObject(store, {
      kind: ObjectKind.Stack,
      pos: { x: 0, y: 0, r: 0 },
      cards: toCardEntries(['dup', 'a-only']),
      faceUp: true,
    });
    const originB = createObject(store, {
      kind: ObjectKind.Stack,
      pos: { x: 0, y: 400, r: 0 },
      cards: toCardEntries(['dup', 'b-only']),
      faceUp: true,
    });
    const zoneA = createDiscardZoneForStack(store, originA)!;
    const zoneB = createDiscardZoneForStack(store, originB)!;

    // Split one 'dup' off each origin and merge both into a third stack
    const splitA = unstackCard(store, originA, { x: 900, y: 0, r: 0 })!;
    const splitB = unstackCard(store, originB, { x: 900, y: 400, r: 0 })!;
    const mixed = stackObjects(store, [splitB], splitA);
    expect(mixed).toBeDefined();
    const mixedCards = store.getObjectYMap(splitA)!.get('_cards')!;
    expect(new Set(mixedCards.map((e) => e.homeZone))).toEqual(
      new Set([zoneA, zoneB]),
    );

    const firstHome = mixedCards[0].homeZone;
    const secondHome = mixedCards[1].homeZone;
    expect(discardCardToZone(store, splitA).result).toBe('routed');
    expect(discardCardToZone(store, splitA).result).toBe('routed');

    const pileCodes = (zoneId: string) =>
      store
        .filterObjects((yMap) => yMap.get('_containerId') === zoneId)
        .flatMap((id) => store.getObjectYMap(id)!.get('_cards')!)
        .map((e) => `${e.code}@${e.homeZone}`);
    expect(pileCodes(firstHome!)).toEqual([`dup@${firstHome}`]);
    expect(pileCodes(secondHome!)).toEqual([`dup@${secondHome}`]);
  });

  it('merging a tagged card into a stack with its own zone does not retag it', () => {
    const deckA = createObject(store, {
      kind: ObjectKind.Stack,
      pos: { x: 0, y: 0, r: 0 },
      cards: toCardEntries(['a-card']),
      faceUp: true,
    });
    const deckB = createObject(store, {
      kind: ObjectKind.Stack,
      pos: { x: 0, y: 400, r: 0 },
      cards: toCardEntries(['b-card']),
      faceUp: true,
    });
    const zoneA = createDiscardZoneForStack(store, deckA)!;
    createDiscardZoneForStack(store, deckB);

    stackObjects(store, [deckA], deckB);

    expect(store.getObjectYMap(deckB)!.get('_cards')!).toContainEqual({
      code: 'a-card',
      homeZone: zoneA,
    });
  });

  it('encounter case: card tagged by zone A merged into shuffled deck B still discards to A; B cards go to B', () => {
    const deckA = createObject(store, {
      kind: ObjectKind.Stack,
      pos: { x: 0, y: 0, r: 0 },
      cards: toCardEntries(['a-card']),
      faceUp: false,
    });
    const deckB = createObject(store, {
      kind: ObjectKind.Stack,
      pos: { x: 0, y: 400, r: 0 },
      cards: toCardEntries(['b1', 'b2', 'b3']),
      faceUp: false,
    });
    const zoneA = createDiscardZoneForStack(store, deckA)!;
    const zoneB = createDiscardZoneForStack(store, deckB)!;

    stackObjects(store, [deckA], deckB);
    shuffleStack(store, deckB);

    const discarded: Record<string, string> = {};
    for (let i = 0; i < 4; i++) {
      const top = store.getObjectYMap(deckB)!.get('_cards')![0];
      expect(discardCardToZone(store, deckB).result).toBe('routed');
      discarded[top.code] = top.homeZone!;
    }

    expect(discarded).toEqual({
      'a-card': zoneA,
      b1: zoneB,
      b2: zoneB,
      b3: zoneB,
    });
    const zoneOf = (code: string, zoneId: string) =>
      store
        .filterObjects((yMap) => yMap.get('_containerId') === zoneId)
        .flatMap((id) => store.getObjectYMap(id)!.get('_cards')!)
        .some((e) => e.code === code);
    expect(zoneOf('a-card', zoneA)).toBe(true);
    expect(zoneOf('a-card', zoneB)).toBe(false);
    expect(zoneOf('b1', zoneB)).toBe(true);
  });

  it('routes a single-card stack to an empty zone (new pile path)', () => {
    const { stackId, zoneId } = setupSourceAndZone(['card-1']);

    const result = discardCardToZone(store, stackId);
    expect(result.result).toBe('routed');

    // Original stack should be gone (or at least card-1 is in the zone)
    void stackId;

    // There must be a Stack with _containerId === zoneId
    const pileIds = store.filterObjects(
      (yMap) =>
        yMap.get('_kind') === ObjectKind.Stack &&
        yMap.get('_containerId') === zoneId,
    );
    expect(pileIds.length).toBe(1);

    const pileYMap = store.getObjectYMap(pileIds[0])!;
    const cards = pileYMap.get('_cards')!.map((e) => e.code);
    expect(cards).toContain('card-1');
    expect(pileYMap.get('_faceUp')).toBe(true);
  });

  it('face-down card lands face-up in the zone', () => {
    const { stackId, zoneId } = setupSourceAndZone(['card-face-down'], false);

    discardCardToZone(store, stackId);

    const pileIds = store.filterObjects(
      (yMap) =>
        yMap.get('_kind') === ObjectKind.Stack &&
        yMap.get('_containerId') === zoneId,
    );
    expect(pileIds.length).toBe(1);
    expect(store.getObjectYMap(pileIds[0])!.get('_faceUp')).toBe(true);
  });

  it('second discard merges onto the existing pile (merge path)', () => {
    const { stackId, zoneId } = setupSourceAndZone(['card-1', 'card-2']);

    discardCardToZone(store, stackId);

    // Now 'card-2' is top of the source stack; create a second stack for it
    // Actually card-2 is in the original source stack still. But card-1 was top.
    // The source stack now has card-2 as its sole remaining card (if it was 2-card).
    // Discard card-2 — it should merge onto the existing pile.
    discardCardToZone(store, stackId);

    const pileIds = store.filterObjects(
      (yMap) =>
        yMap.get('_kind') === ObjectKind.Stack &&
        yMap.get('_containerId') === zoneId,
    );
    expect(pileIds.length).toBe(1);

    const cards = store
      .getObjectYMap(pileIds[0])!
      .get('_cards')!
      .map((e) => e.code);
    expect(cards).toContain('card-1');
    expect(cards).toContain('card-2');
    expect(cards.length).toBe(2);
  });

  it('discard → drag out → discard re-routes to pile (not flip)', () => {
    // Reproduce the "X just flips" bug: after discard then drag-out, pressing X
    // should re-discard (move card back to pile), not merely set _faceUp=true.
    const { stackId, zoneId } = setupSourceAndZone(['card-1']);

    // First discard: card-1 moves to zone, gets _containerId=zoneId
    expect(discardCardToZone(store, stackId).result).toBe('routed');

    // Pile exists in zone
    const pileAfterDiscard = store.filterObjects(
      (yMap) =>
        yMap.get('_kind') === ObjectKind.Stack &&
        yMap.get('_containerId') === zoneId,
    );
    expect(pileAfterDiscard.length).toBe(1);
    const pileId = pileAfterDiscard[0];

    // Simulate drag-out: user moves the pile stack to a new position via moveObjects.
    // This must clear _containerId so the card is no longer "in" the zone.
    moveObjects(store, [{ id: pileId, pos: { x: 300, y: 300, r: 0 } }]);

    // After drag-out, _containerId must be cleared
    expect(store.getObjectYMap(pileId)!.get('_containerId')).toBeNull();

    // No pile should exist in zone after drag-out
    const pileAfterDragOut = store.filterObjects(
      (yMap) =>
        yMap.get('_kind') === ObjectKind.Stack &&
        yMap.get('_containerId') === zoneId,
    );
    expect(pileAfterDragOut.length).toBe(0);

    // Second discard: must re-route to zone, NOT just flip the card in place
    expect(discardCardToZone(store, pileId).result).toBe('routed');

    const pileAfterRediscard = store.filterObjects(
      (yMap) =>
        yMap.get('_kind') === ObjectKind.Stack &&
        yMap.get('_containerId') === zoneId,
    );
    expect(pileAfterRediscard.length).toBe(1);
    const cards = store
      .getObjectYMap(pileAfterRediscard[0])!
      .get('_cards')!
      .map((e) => e.code);
    expect(cards).toContain('card-1');
    // Card must be face-up after discard
    expect(store.getObjectYMap(pileAfterRediscard[0])!.get('_faceUp')).toBe(
      true,
    );

    // stackId was a single-card stack; after discard the stack itself becomes the pile
    void stackId;
  });

  it('moveObjects clears _containerId on moved objects', () => {
    // Unit test for the _containerId-clear side-effect in moveObjects.
    const { stackId, zoneId } = setupSourceAndZone(['card-1']);
    discardCardToZone(store, stackId);

    // card-1's stack (which may be the original stackId or a new pile id) should have _containerId
    const pileIds = store.filterObjects(
      (yMap) =>
        yMap.get('_kind') === ObjectKind.Stack &&
        yMap.get('_containerId') === zoneId,
    );
    expect(pileIds.length).toBe(1);
    const pileId = pileIds[0];

    moveObjects(store, [{ id: pileId, pos: { x: 999, y: 999, r: 0 } }]);
    expect(store.getObjectYMap(pileId)!.get('_containerId')).toBeNull();
    void stackId;
  });

  it('card extracted from a foreign stack routes to home zone', () => {
    // source stack defines zone membership
    const sourceId = createObject(store, {
      kind: ObjectKind.Stack,
      pos: { x: 0, y: 0, r: 0 },
      cards: toCardEntries(['card-member']),
      faceUp: true,
    });
    const zoneId = createDiscardZoneForStack(store, sourceId)!;

    // Move the tagged card into a different stack (foreign stack)
    const foreignStackId = createObject(store, {
      kind: ObjectKind.Stack,
      pos: { x: 500, y: 500, r: 0 },
      cards: [
        { code: 'card-member', homeZone: zoneId },
        ...toCardEntries(['other-card']),
      ],
      faceUp: false,
    });
    // Delete the original source stack (card-member is now in foreign)
    store.deleteObject(sourceId);

    const result = discardCardToZone(store, foreignStackId);
    expect(result.result).toBe('routed');

    // Foreign stack should be smaller (card-member extracted)
    const foreignYMap = store.getObjectYMap(foreignStackId);
    if (foreignYMap) {
      const remainingCards = foreignYMap.get('_cards')!.map((e) => e.code);
      expect(remainingCards).toEqual(['other-card']);
    }

    // card-member is now in the zone's pile
    const pileIds = store.filterObjects(
      (yMap) =>
        yMap.get('_kind') === ObjectKind.Stack &&
        yMap.get('_containerId') === zoneId,
    );
    expect(pileIds.length).toBe(1);
    const cards = store
      .getObjectYMap(pileIds[0])!
      .get('_cards')!
      .map((e) => e.code);
    expect(cards).toContain('card-member');
    expect(store.getObjectYMap(pileIds[0])!.get('_faceUp')).toBe(true);
  });
});
