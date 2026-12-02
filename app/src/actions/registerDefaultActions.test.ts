/**
 * Action-registration smoke tests for ct-8gf.5 (+ ct-8vh course-correction).
 *
 * What this file pins down:
 *  1. The hardcoded `load-scenario` and `load-marvelchampions-rhino` actions
 *     are gone — `getAction()` returns `undefined` for both ids.
 *  2. The generic `load` action routes selection through `onOpenLoadPicker`.
 *  3. The dynamic `load-<type>` actions produced by
 *     {@link registerLoadablesActions} cover every loadable type the host
 *     surfaces, including `counter`. Per ct-8vh the counter type is no
 *     longer special-cased: the loadables registry's UI view always
 *     includes a counter entry (synthetic Generic + any plugin-declared
 *     typed counters), so `load-counter` is registered through the regular
 *     per-type path and routes through the picker.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ObjectKind,
  toCardEntries,
  type CardEntry,
  type LoadableEntry,
} from '@cardtable2/shared';
import { YjsStore } from '../store/YjsStore';
import {
  attachCards,
  createDiscardZoneForStack,
  createObject,
  discardCardToZone,
} from '../store/YjsActions';
import { moveCardToHand } from '../store/YjsHandActions';
import { ActionRegistry } from './ActionRegistry';
import { buildActionContext } from './buildActionContext';
import {
  registerDefaultActions,
  registerLoadablesActions,
  unregisterLoadablesActions,
} from './registerDefaultActions';
import {
  clearAttachmentActions,
  registerAttachmentActions,
} from './attachmentActions';
import { registerHandActions } from './handActions';
import type { ActionContext } from './types';
import { showToast } from '../toast/toastStore';

vi.mock('../toast/toastStore', () => ({ showToast: vi.fn() }));

function makeContext(overrides: Partial<ActionContext> = {}): ActionContext {
  return {
    store: {} as YjsStore,
    selection: {
      ids: [],
      yMaps: [],
      count: 0,
      hasStacks: false,
      hasTokens: false,
      hasCounters: false,
      hasMixed: false,
      allLocked: false,
      allUnlocked: true,
      canAct: true,
    },
    actorId: 'test',
    ...overrides,
  };
}

describe('registerDefaultActions cleanup (ct-ajw.42)', () => {
  beforeEach(() => {
    ActionRegistry.getInstance().clear();
  });

  afterEach(() => {
    ActionRegistry.getInstance().clear();
    vi.restoreAllMocks();
  });

  it('register -> cleanup -> register leaves no duplicates and no warning', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const registry = ActionRegistry.getInstance();

    const cleanup = registerDefaultActions();
    const registeredCount = registry.size;
    expect(registeredCount).toBeGreaterThan(0);

    cleanup();
    expect(registry.size).toBe(0);

    registerDefaultActions();
    expect(registry.size).toBe(registeredCount);
    expect(warn).not.toHaveBeenCalled();
  });

  it('cleanup leaves unrelated actions registered', () => {
    const registry = ActionRegistry.getInstance();
    registry.register({
      id: 'unrelated',
      label: 'Unrelated',
      icon: '?',
      category: 'Global Actions',
      isAvailable: () => true,
      execute: () => {},
    });

    registerDefaultActions()();

    expect(registry.getAction('unrelated')).toBeDefined();
    expect(registry.size).toBe(1);
  });

  it('cleanup unregisters only its own ids; attachment actions are owned by the route (ct-ajw.61)', () => {
    const registry = ActionRegistry.getInstance();
    const cleanup = registerDefaultActions();

    registerAttachmentActions(registry, {
      packs: [],
      cards: {},
      cardTypes: {},
      cardSets: {},
      tokens: {},
      counters: {},
      mats: {},
      tokenTypes: { damage: { name: 'Damage', image: '/tokens/damage.png' } },
      statusTypes: {},
      modifierStats: {},
      iconTypes: {},
    });
    expect(registry.getAction('add-token-damage')).toBeDefined();

    cleanup();

    expect(registry.getAction('add-token-damage')).toBeDefined();
    clearAttachmentActions(registry);
    expect(registry.size).toBe(0);
  });

  it('registerHandActions cleanup removes the draw actions without a duplicate warning', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const registry = ActionRegistry.getInstance();
    const ids = [
      'draw-to-hand',
      'draw-to-table',
      'draw-all-to-hand',
      'draw-all-to-table',
    ];

    registerHandActions(registry)();
    for (const id of ids) expect(registry.getAction(id)).toBeUndefined();

    registerHandActions(registry);
    for (const id of ids) expect(registry.getAction(id)).toBeDefined();
    expect(warn).not.toHaveBeenCalled();
  });
});

describe('registerDefaultActions / load actions', () => {
  beforeEach(() => {
    ActionRegistry.getInstance().clear();
    registerDefaultActions();
  });

  afterEach(() => {
    ActionRegistry.getInstance().clear();
  });

  it('removes the legacy load-scenario action', () => {
    expect(
      ActionRegistry.getInstance().getAction('load-scenario'),
    ).toBeUndefined();
  });

  it('removes the legacy load-marvelchampions-rhino action', () => {
    expect(
      ActionRegistry.getInstance().getAction('load-marvelchampions-rhino'),
    ).toBeUndefined();
  });

  it('does not register the stub menu actions or the Say Hello debug action', () => {
    const registry = ActionRegistry.getInstance();
    const removedIds = [
      'stack-cards',
      'unstack-cards',
      'peek-card',
      'reveal-card',
      'duplicate-object',
      'delete-object',
      'test-hello',
    ];
    for (const id of removedIds) expect(registry.getAction(id)).toBeUndefined();
  });

  it('registers the generic Load… action', () => {
    const action = ActionRegistry.getInstance().getAction('load');
    expect(action).toBeDefined();
    expect(action?.label).toBe('Load…');
  });

  it('Load… is unavailable without onOpenLoadPicker', () => {
    const action = ActionRegistry.getInstance().getAction('load');
    expect(action?.isAvailable(makeContext())).toBe(false);
  });

  it('Load… execute dispatches onOpenLoadPicker with no preset', () => {
    const action = ActionRegistry.getInstance().getAction('load');
    const onOpenLoadPicker = vi.fn();
    const ctx = makeContext({ onOpenLoadPicker });
    expect(action?.isAvailable(ctx)).toBe(true);
    void action?.execute(ctx);
    // Optional-chained call passes no arguments — `presetType` is undefined
    // by omission, which the picker treats as "two-step mode".
    expect(onOpenLoadPicker).toHaveBeenCalledTimes(1);
    expect(onOpenLoadPicker.mock.calls[0]).toEqual([]);
  });

  // ct-8vh: load-counter is no longer registered by registerDefaultActions
  // (the always-available built-in is gone). It comes from
  // registerLoadablesActions like every other per-type Load action — and the
  // counter loadable entry is guaranteed by the loadablesRegistry UI view's
  // synthetic Generic injection, so in real route flow it's always present.
  it('does NOT register load-counter from registerDefaultActions alone (ct-8vh)', () => {
    expect(
      ActionRegistry.getInstance().getAction('load-counter'),
    ).toBeUndefined();
  });
});

describe('registerLoadablesActions / per-type Load <X>… actions', () => {
  beforeEach(() => {
    ActionRegistry.getInstance().clear();
    registerDefaultActions();
  });

  afterEach(() => {
    ActionRegistry.getInstance().clear();
  });

  const loadables: LoadableEntry[] = [
    {
      type: 'scenario',
      label: 'Scenario',
      mode: 'replace',
      source: { kind: 'static', items: [] },
    },
    {
      type: 'card',
      label: 'Card',
      mode: 'additive',
      source: { kind: 'static', items: [] },
    },
  ];

  it('registers id `load-<type>` per loadable entry', () => {
    registerLoadablesActions(loadables);
    expect(
      ActionRegistry.getInstance().getAction('load-scenario'),
    ).toBeDefined();
    expect(ActionRegistry.getInstance().getAction('load-card')).toBeDefined();
  });

  it('the per-type label is "Load <label>…"', () => {
    registerLoadablesActions(loadables);
    const a = ActionRegistry.getInstance().getAction('load-scenario');
    expect(a?.label).toBe('Load Scenario…');
  });

  it('execute calls onOpenLoadPicker with the entry type as preset', () => {
    registerLoadablesActions(loadables);
    const action = ActionRegistry.getInstance().getAction('load-card');
    const onOpenLoadPicker = vi.fn();
    const ctx = makeContext({ onOpenLoadPicker });
    void action?.execute(ctx);
    expect(onOpenLoadPicker).toHaveBeenCalledWith('card');
  });

  it('unregisterLoadablesActions strips per-type entries but leaves builtins', () => {
    registerLoadablesActions(loadables);
    unregisterLoadablesActions();
    expect(
      ActionRegistry.getInstance().getAction('load-scenario'),
    ).toBeUndefined();
    expect(ActionRegistry.getInstance().getAction('load-card')).toBeUndefined();
    // The generic Load… action stays.
    expect(ActionRegistry.getInstance().getAction('load')).toBeDefined();
  });

  it('does not register the legacy load-components action (ct-qbn)', () => {
    expect(
      ActionRegistry.getInstance().getAction('load-components'),
    ).toBeUndefined();
  });

  // Course-correction on ct-73z (ct-8vh): the `Load Counter…` action is no
  // longer registered unconditionally by registerDefaultActions; it lives in
  // registerLoadablesActions like every other per-type Load action. The
  // counter entry is always present in the loadables view (via the
  // loadablesRegistry's synthetic Generic injection), so `load-counter` is
  // still always registered in practice — but through the regular per-type
  // path, routing through the picker (Generic + plugin-declared typed
  // counters), not a direct generic-spawn.
  it('registers load-counter when a counter LoadableEntry is supplied', () => {
    const withCounter: LoadableEntry[] = [
      ...loadables,
      {
        type: 'counter',
        label: 'Counter',
        mode: 'additive',
        source: { kind: 'static', items: [] },
      },
    ];
    registerLoadablesActions(withCounter);
    const action = ActionRegistry.getInstance().getAction('load-counter');
    expect(action).toBeDefined();
    expect(action?.label).toBe('Load Counter…');
  });

  it('load-counter routes through onOpenLoadPicker("counter"), not a direct spawn', () => {
    const withCounter: LoadableEntry[] = [
      ...loadables,
      {
        type: 'counter',
        label: 'Counter',
        mode: 'additive',
        source: { kind: 'static', items: [] },
      },
    ];
    registerLoadablesActions(withCounter);
    const action = ActionRegistry.getInstance().getAction('load-counter');
    const onOpenLoadPicker = vi.fn();
    const ctx = makeContext({ onOpenLoadPicker });
    expect(action?.isAvailable(ctx)).toBe(true);
    void action?.execute(ctx);
    expect(onOpenLoadPicker).toHaveBeenCalledWith('counter');
  });

  it('load-counter is removed by unregisterLoadablesActions (dynamic, not built-in)', () => {
    const withCounter: LoadableEntry[] = [
      ...loadables,
      {
        type: 'counter',
        label: 'Counter',
        mode: 'additive',
        source: { kind: 'static', items: [] },
      },
    ];
    registerLoadablesActions(withCounter);
    unregisterLoadablesActions();
    expect(
      ActionRegistry.getInstance().getAction('load-counter'),
    ).toBeUndefined();
  });
});

describe('Counter increment/decrement actions (ct-d2p)', () => {
  beforeEach(() => {
    ActionRegistry.getInstance().clear();
    registerDefaultActions();
  });

  afterEach(() => {
    ActionRegistry.getInstance().clear();
  });

  function counterContext(
    overrides: Partial<ActionContext> = {},
  ): ActionContext {
    return makeContext({
      selection: {
        ids: ['counter-1'],
        yMaps: [],
        count: 1,
        hasStacks: false,
        hasTokens: false,
        hasCounters: true,
        hasMixed: false,
        allLocked: false,
        allUnlocked: true,
        canAct: true,
      },
      ...overrides,
    });
  }

  it('registers a counter-increment action bound to the "=" key (the unshifted form of "+")', () => {
    const action = ActionRegistry.getInstance().getAction('counter-increment');
    expect(action).toBeDefined();
    expect(action?.shortcut).toBe('=');
  });

  it('registers a counter-decrement action bound to "-"', () => {
    const action = ActionRegistry.getInstance().getAction('counter-decrement');
    expect(action).toBeDefined();
    expect(action?.shortcut).toBe('-');
  });

  it('increment is available when exactly one Counter is selected', () => {
    const action = ActionRegistry.getInstance().getAction('counter-increment');
    expect(action?.isAvailable(counterContext())).toBe(true);
  });

  it('increment is NOT available when selection is empty', () => {
    const action = ActionRegistry.getInstance().getAction('counter-increment');
    expect(action?.isAvailable(makeContext())).toBe(false);
  });

  it('increment is NOT available when selection contains 2+ counters', () => {
    const action = ActionRegistry.getInstance().getAction('counter-increment');
    expect(
      action?.isAvailable(
        counterContext({
          selection: {
            ids: ['counter-1', 'counter-2'],
            yMaps: [],
            count: 2,
            hasStacks: false,
            hasTokens: false,
            hasCounters: true,
            hasMixed: false,
            allLocked: false,
            allUnlocked: true,
            canAct: true,
          },
        }),
      ),
    ).toBe(false);
  });

  it('increment is NOT available for mixed selections', () => {
    const action = ActionRegistry.getInstance().getAction('counter-increment');
    expect(
      action?.isAvailable(
        counterContext({
          selection: {
            ids: ['counter-1', 'stack-1'],
            yMaps: [],
            count: 2,
            hasStacks: true,
            hasTokens: false,
            hasCounters: true,
            hasMixed: true,
            allLocked: false,
            allUnlocked: true,
            canAct: true,
          },
        }),
      ),
    ).toBe(false);
  });

  it('increment is NOT available when the sole selected object is not a counter', () => {
    const action = ActionRegistry.getInstance().getAction('counter-increment');
    expect(
      action?.isAvailable(
        counterContext({
          selection: {
            ids: ['stack-1'],
            yMaps: [],
            count: 1,
            hasStacks: true,
            hasTokens: false,
            hasCounters: false,
            hasMixed: false,
            allLocked: false,
            allUnlocked: true,
            canAct: true,
          },
        }),
      ),
    ).toBe(false);
  });
});

describe('discard-card action (ct-1mv.6)', () => {
  let store: YjsStore;

  function stackWith(cards: CardEntry[]): string {
    return createObject(store, {
      kind: ObjectKind.Stack,
      pos: { x: 0, y: 0, r: 0 },
      cards,
      faceUp: false,
    });
  }

  function ctxFor(ids: string[]): ActionContext {
    return makeContext({
      store,
      selection: {
        ids,
        yMaps: ids.map((id) => store.getObjectYMap(id)!),
        count: ids.length,
        hasStacks: true,
        hasTokens: false,
        hasCounters: false,
        hasMixed: false,
        allLocked: false,
        allUnlocked: true,
        canAct: true,
      },
    });
  }

  beforeEach(() => {
    ActionRegistry.getInstance().clear();
    registerDefaultActions();
    vi.mocked(showToast).mockClear();
    store = new YjsStore('test-discard-action');
  });

  afterEach(() => {
    ActionRegistry.getInstance().clear();
    vi.restoreAllMocks();
  });

  it('is available for an untagged stack', () => {
    const id = stackWith(toCardEntries(['untagged']));
    const action = ActionRegistry.getInstance().getAction('discard-card');
    expect(action?.isAvailable(ctxFor([id]))).toBe(true);
  });

  it('toasts once with the count for untagged stacks and moves nothing', () => {
    const a = stackWith(toCardEntries(['x']));
    const b = stackWith(toCardEntries(['y']));
    const action = ActionRegistry.getInstance().getAction('discard-card');

    void action?.execute(ctxFor([a, b]));

    expect(showToast).toHaveBeenCalledTimes(1);
    expect(vi.mocked(showToast).mock.calls[0][0]).toContain(
      '2 cards have no discard zone',
    );
    expect(vi.mocked(showToast).mock.calls[0][1]).toBe('info');
    expect(store.getObjectYMap(a)!.get('_cards')).toEqual(toCardEntries(['x']));
  });

  it('mixed selection routes tagged stacks and toasts once for the rest', () => {
    const tagged = stackWith(toCardEntries(['t']));
    const zoneId = createDiscardZoneForStack(store, tagged)!;
    const untagged = stackWith(toCardEntries(['u']));
    const action = ActionRegistry.getInstance().getAction('discard-card');

    void action?.execute(ctxFor([tagged, untagged]));

    expect(showToast).toHaveBeenCalledTimes(1);
    expect(vi.mocked(showToast).mock.calls[0][0]).toContain(
      '1 card has no discard zone',
    );
    expect(store.getObjectYMap(tagged)!.get('_containerId')).toBe(zoneId);
  });

  describe('hovered hand card', () => {
    function handCtx(handId: string, index: number | null, ids: string[] = []) {
      return {
        ...ctxFor(ids),
        activeHandId: handId,
        getHoveredHandCardIndex: () => index,
      };
    }

    function taggedHandCard(): { zoneId: string; handId: string } {
      const source = stackWith(toCardEntries(['deck-card']));
      const zoneId = createDiscardZoneForStack(store, source)!;
      const handId = store.createHand('Hand');
      moveCardToHand(store, source, 0, handId);
      return { zoneId, handId };
    }

    const action = () => ActionRegistry.getInstance().getAction('discard-card');

    it('is available with an empty selection and discards the hovered card', () => {
      const { zoneId, handId } = taggedHandCard();
      const ctx = handCtx(handId, 0);

      expect(action()?.isAvailable(ctx)).toBe(true);
      void action()?.execute(ctx);

      expect(store.getHandCards(handId)).toEqual([]);
      let inZone = 0;
      store.forEachObject((ymap) => {
        if (ymap.get('_containerId') === zoneId) inZone++;
      });
      expect(inZone).toBe(1);
    });

    it('discards only the hand card when a table stack is selected', () => {
      const { handId } = taggedHandCard();
      const selected = stackWith(toCardEntries(['a', 'b']));
      createDiscardZoneForStack(store, selected);

      void action()?.execute(handCtx(handId, 0, [selected]));

      expect(store.getHandCards(handId)).toEqual([]);
      expect(store.getObjectYMap(selected)!.get('_cards')).toHaveLength(2);
    });

    it('toasts once and keeps the card when it has no home zone', () => {
      const handId = store.createHand('Hand');
      store.addCardToHand(handId, { code: 'plain' });

      void action()?.execute(handCtx(handId, 0));

      expect(showToast).toHaveBeenCalledTimes(1);
      expect(vi.mocked(showToast).mock.calls[0][0]).toContain(
        '1 card has no discard zone',
      );
      expect(store.getHandCards(handId)).toEqual(toCardEntries(['plain']));
    });

    it('is unavailable with a null hover and no selection', () => {
      const handId = store.createHand('Hand');
      expect(action()?.isAvailable(handCtx(handId, null))).toBe(false);
    });
  });

  describe('stranded attached cards', () => {
    function hostWithNoHomeAttached(count: number): {
      host: string;
      attached: string[];
    } {
      const temp = stackWith(toCardEntries(['t']));
      const zoneId = createDiscardZoneForStack(store, temp)!;
      const host = createObject(store, {
        kind: ObjectKind.Stack,
        pos: { x: 100, y: 100, r: 0 },
        cards: [{ code: 'host', homeZone: zoneId }],
        faceUp: false,
      });
      const attached = Array.from({ length: count }, (_, i) =>
        stackWith(toCardEntries([`att${i}`])),
      );
      attachCards(store, attached, host);
      return { host, attached };
    }

    function toastMessage(): string {
      expect(showToast).toHaveBeenCalledTimes(1);
      return vi.mocked(showToast).mock.calls[0][0];
    }

    it('counts one no-home attached card', () => {
      const { host } = hostWithNoHomeAttached(1);

      void ActionRegistry.getInstance()
        .getAction('discard-card')
        ?.execute(ctxFor([host]));

      expect(toastMessage()).toContain('1 card has no discard zone');
    });

    it('counts two no-home attached cards', () => {
      const { host } = hostWithNoHomeAttached(2);

      void ActionRegistry.getInstance()
        .getAction('discard-card')
        ?.execute(ctxFor([host]));

      expect(toastMessage()).toContain('2 cards have no discard zone');
    });

    it('counts a stranded card once when it is also selected', () => {
      const { host, attached } = hostWithNoHomeAttached(1);

      void ActionRegistry.getInstance()
        .getAction('discard-card')
        ?.execute(ctxFor([host, attached[0]]));

      expect(toastMessage()).toContain('1 card has no discard zone');
    });

    it('counts only the host when the host has no home', () => {
      const host = stackWith(toCardEntries(['host']));
      const attached = stackWith(toCardEntries(['att']));
      attachCards(store, [attached], host);

      void ActionRegistry.getInstance()
        .getAction('discard-card')
        ?.execute(ctxFor([host]));

      expect(toastMessage()).toContain('1 card has no discard zone');
      expect(store.getObjectYMap(attached)!.get('_attachedToId')).toBe(host);
    });
  });

  it('does not toast when every stack routes', () => {
    const tagged = stackWith(toCardEntries(['t']));
    createDiscardZoneForStack(store, tagged);

    void ActionRegistry.getInstance()
      .getAction('discard-card')
      ?.execute(ctxFor([tagged]));

    expect(showToast).not.toHaveBeenCalled();
  });
});

describe('set-discard-zone and clear-discard-zone actions (ct-sz2.2)', () => {
  let store: YjsStore;

  function stackWith(cards: CardEntry[]): string {
    return createObject(store, {
      kind: ObjectKind.Stack,
      pos: { x: 0, y: 0, r: 0 },
      cards,
      faceUp: false,
    });
  }

  function zone(label = 'Discard'): string {
    return createObject(store, {
      kind: ObjectKind.Zone,
      pos: { x: 0, y: 0, r: 0 },
      meta: { label, isDiscardZone: true, width: 100, height: 100 },
    });
  }

  function ctxFor(ids: string[]): ActionContext {
    return makeContext({
      store,
      selection: {
        ids,
        yMaps: ids.map((id) => store.getObjectYMap(id)!),
        count: ids.length,
        hasStacks: true,
        hasTokens: false,
        hasCounters: false,
        hasMixed: ids.length > 1,
        allLocked: false,
        allUnlocked: true,
        canAct: true,
      },
    });
  }

  function action(id: string) {
    return ActionRegistry.getInstance().getAction(id)!;
  }

  beforeEach(() => {
    ActionRegistry.getInstance().clear();
    registerDefaultActions();
    store = new YjsStore('test-set-clear-discard-zone');
  });

  afterEach(() => {
    ActionRegistry.getInstance().clear();
    vi.restoreAllMocks();
  });

  describe('set-discard-zone', () => {
    it('is available with one zone and a stack holding an untagged card', () => {
      const z = zone();
      const s = stackWith(toCardEntries(['a']));
      expect(action('set-discard-zone').isAvailable(ctxFor([s, z]))).toBe(true);
    });

    it('is unavailable with zero zones selected', () => {
      const s = stackWith(toCardEntries(['a']));
      expect(action('set-discard-zone').isAvailable(ctxFor([s]))).toBe(false);
    });

    it('is unavailable with two zones selected', () => {
      const s = stackWith(toCardEntries(['a']));
      expect(
        action('set-discard-zone').isAvailable(ctxFor([s, zone(), zone()])),
      ).toBe(false);
    });

    it('is unavailable with one zone and no stack', () => {
      expect(action('set-discard-zone').isAvailable(ctxFor([zone()]))).toBe(
        false,
      );
    });

    it('is unavailable when every card already has a valid home', () => {
      const z = zone();
      const other = zone();
      const s = stackWith([{ code: 'a', homeZone: other }]);
      expect(action('set-discard-zone').isAvailable(ctxFor([s, z]))).toBe(
        false,
      );
    });

    it('names the selected zone in its label', () => {
      const z = zone('Encounter Discard');
      const s = stackWith(toCardEntries(['a']));
      const label = action('set-discard-zone').label as (
        ctx: ActionContext,
      ) => string;
      expect(label(ctxFor([s, z]))).toBe('Set Discard Zone: Encounter Discard');
    });

    it('execute tags untagged cards so discard routes to the zone', () => {
      const z = zone();
      const s = stackWith(toCardEntries(['a']));
      void action('set-discard-zone').execute(ctxFor([s, z]));
      expect(store.getObjectYMap(s)!.get('_cards')).toEqual([
        { code: 'a', homeZone: z },
      ]);
      expect(discardCardToZone(store, s).result).toBe('routed');
      expect(store.getObjectYMap(s)!.get('_containerId')).toBe(z);
    });
  });

  describe('clear-discard-zone', () => {
    it('is unavailable for an untagged stack and an empty selection', () => {
      const s = stackWith(toCardEntries(['a']));
      expect(action('clear-discard-zone').isAvailable(ctxFor([s]))).toBe(false);
      expect(action('clear-discard-zone').isAvailable(ctxFor([]))).toBe(false);
    });

    it('is available when any selected stack has a tag, even a dead one', () => {
      const dead = stackWith([{ code: 'a', homeZone: 'gone' }]);
      const plain = stackWith(toCardEntries(['b']));
      expect(
        action('clear-discard-zone').isAvailable(ctxFor([plain, dead])),
      ).toBe(true);
    });

    it('execute strips tags, ignores a selected zone, and leaves discard with no home', () => {
      const z = zone();
      const s = stackWith([{ code: 'a', homeZone: z }]);
      void action('clear-discard-zone').execute(ctxFor([s, z]));
      expect(store.getObjectYMap(s)!.get('_cards')).toEqual([{ code: 'a' }]);
      expect(store.getObjectYMap(z)!.get('_kind')).toBe(ObjectKind.Zone);
      expect(discardCardToZone(store, s).result).toBe('no-home');
    });
  });
});

describe('lock-object / unlock-object actions', () => {
  let store: YjsStore;

  function stack(): string {
    return createObject(store, {
      kind: ObjectKind.Stack,
      pos: { x: 0, y: 0, r: 0 },
      cards: toCardEntries(['a']),
      faceUp: false,
    });
  }

  function ctxFor(ids: string[]): ActionContext {
    const ctx = buildActionContext(
      store,
      ids.map((id) => ({ id, yMap: store.getObjectYMap(id)! })),
    );
    if (!ctx) throw new Error('no context');
    return ctx;
  }

  function action(id: string) {
    const a = ActionRegistry.getInstance().getAction(id);
    if (!a) throw new Error(`${id} not registered`);
    return a;
  }

  beforeEach(() => {
    ActionRegistry.getInstance().clear();
    registerDefaultActions();
    store = new YjsStore('test-lock-actions');
  });

  afterEach(() => {
    ActionRegistry.getInstance().clear();
    vi.restoreAllMocks();
  });

  it('registers L and Shift+L shortcuts', () => {
    expect(action('lock-object').shortcut).toBe('L');
    expect(action('unlock-object').shortcut).toBe('Shift+L');
  });

  it('lock is available for an unlocked selection, unlock is not', () => {
    const id = stack();
    expect(action('lock-object').isAvailable(ctxFor([id]))).toBe(true);
    expect(action('unlock-object').isAvailable(ctxFor([id]))).toBe(false);
  });

  it('unlock is available for a locked selection, lock is not', () => {
    const id = stack();
    void action('lock-object').execute(ctxFor([id]));
    expect(action('lock-object').isAvailable(ctxFor([id]))).toBe(false);
    expect(action('unlock-object').isAvailable(ctxFor([id]))).toBe(true);
  });

  it('a mixed selection offers both; L locks all, Shift+L unlocks all', () => {
    const ids = [stack(), stack(), stack()];
    void action('lock-object').execute(ctxFor([ids[0]]));
    const mixed = ctxFor(ids);
    expect(action('lock-object').isAvailable(mixed)).toBe(true);
    expect(action('unlock-object').isAvailable(mixed)).toBe(true);

    void action('lock-object').execute(mixed);
    for (const id of ids) {
      expect(store.getObjectYMap(id)!.get('_locked')).toBe(true);
    }

    void action('unlock-object').execute(ctxFor([ids[1]]));
    void action('unlock-object').execute(ctxFor(ids));
    for (const id of ids) {
      expect(store.getObjectYMap(id)!.get('_locked')).toBe(false);
    }
  });

  it('labels count the selection like Shuffle, with distinct icons', () => {
    const ids = [stack(), stack(), stack()];
    const lock = action('lock-object');
    const unlock = action('unlock-object');
    const label = (a: typeof lock, c: ActionContext) =>
      typeof a.label === 'function' ? a.label(c) : a.label;

    expect(label(lock, ctxFor([ids[0]]))).toBe('Lock Object');
    expect(label(lock, ctxFor(ids))).toBe('Lock 3 Objects');
    expect(label(unlock, ctxFor([ids[0]]))).toBe('Unlock Object');
    expect(label(unlock, ctxFor(ids))).toBe('Unlock 3 Objects');
    expect(lock.icon).not.toBe(unlock.icon);
  });

  it('neither is available with an empty selection', () => {
    expect(action('lock-object').isAvailable(ctxFor([]))).toBe(false);
    expect(action('unlock-object').isAvailable(ctxFor([]))).toBe(false);
  });

  it('lock sets _locked on every selected object; unlock clears it', () => {
    const ids = [stack(), stack()];
    void action('lock-object').execute(ctxFor(ids));
    for (const id of ids) {
      expect(store.getObjectYMap(id)!.get('_locked')).toBe(true);
    }
    void action('unlock-object').execute(ctxFor(ids));
    for (const id of ids) {
      expect(store.getObjectYMap(id)!.get('_locked')).toBe(false);
    }
  });
});

describe('undo / redo actions', () => {
  let store: YjsStore;

  function action(id: string) {
    const a = ActionRegistry.getInstance().getAction(id);
    if (!a) throw new Error(`${id} not registered`);
    return a;
  }

  beforeEach(() => {
    ActionRegistry.getInstance().clear();
    registerDefaultActions();
    store = new YjsStore('test-undo-actions');
  });

  afterEach(() => {
    ActionRegistry.getInstance().clear();
    vi.restoreAllMocks();
  });

  it('registers Cmd+Z and Cmd+Shift+Z shortcuts', () => {
    expect(action('undo').shortcut).toBe('Cmd+Z');
    expect(action('redo').shortcut).toBe('Cmd+Shift+Z');
  });

  it('isAvailable follows canUndo/canRedo with no selection', () => {
    const ctx = makeContext({ store });
    expect(action('undo').isAvailable(ctx)).toBe(false);
    expect(action('redo').isAvailable(ctx)).toBe(false);

    const id = createObject(store, {
      kind: ObjectKind.Stack,
      pos: { x: 0, y: 0, r: 0 },
      cards: toCardEntries(['a']),
      faceUp: false,
    });
    expect(action('undo').isAvailable(ctx)).toBe(true);
    expect(action('redo').isAvailable(ctx)).toBe(false);

    void action('undo').execute(ctx);
    expect(store.getObjectYMap(id)).toBeUndefined();
    expect(action('undo').isAvailable(ctx)).toBe(false);
    expect(action('redo').isAvailable(ctx)).toBe(true);

    void action('redo').execute(ctx);
    expect(store.getObjectYMap(id)).toBeDefined();
  });
});
