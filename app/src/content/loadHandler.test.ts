/**
 * Unit tests for the picker selection handler (ct-8gf.5).
 *
 * Scope: pure routing logic. The scenario-load arm is exercised by mocking
 * the scenario-fetch helpers; the additive arms by spying on `createObject`
 * and asserting the position came from the placement primitive.
 *
 * Network-touching code paths (loadPlugin / loadPluginAssets / etc.) are
 * mocked at the module boundary so this remains a pure unit test.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  GameAssets,
  LoadableEntry,
  LoadableProviderSource,
  TableObject,
} from '@cardtable2/shared';
import {
  COUNTER_LOADABLE_TYPE,
  ObjectKind,
  toCardEntries,
} from '@cardtable2/shared';
import {
  handleLoadSelection,
  readProviderLabels,
  setDeckInputProvider,
  type DeckInputProvider,
} from './loadHandler';
import type * as ContentIndex from './index';
import * as YjsActions from '../store/YjsActions';
import * as DeckImportEngine from './DeckImportEngine';
import { showToast } from '../toast/toastStore';
import { clearLoadableEntries, setLoadableEntries } from './loadablesRegistry';
import { COUNTER_TYPE_GENERIC } from '../renderer/objects/counter/constants';
import type { YjsStore } from '../store/YjsStore';
import type { ViewportState } from '../utils/viewportPlacement';

// Mock the scenario-load module so we don't hit real plugin network paths.
vi.mock('./index', async () => {
  const actual = await vi.importActual<typeof ContentIndex>('./index');
  return {
    ...actual,
    loadPlugin: vi.fn((pluginId: string) =>
      Promise.resolve({
        registry: { id: pluginId, baseUrl: '/test/' },
        manifest: {
          id: pluginId,
          name: 'Test',
          version: '1.0.0',
          assets: [],
        },
      }),
    ),
    loadPluginAssets: vi.fn(() => Promise.resolve(makeAssets())),
    loadScenarioFromPlugin: vi.fn(
      (_pluginId: string, scenarioFile: string, content: GameAssets) =>
        Promise.resolve({
          scenario: { name: `scenario:${scenarioFile}`, packs: [] },
          content,
          objects: new Map<string, TableObject>(),
        }),
    ),
  };
});

vi.mock('../toast/toastStore', () => ({ showToast: vi.fn() }));

vi.mock('./loadScenarioHelper', () => ({
  loadScenarioContent: vi.fn(),
}));

function makeAssets(overrides: Partial<GameAssets> = {}): GameAssets {
  return {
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
    ...overrides,
  };
}

function makeStore(opts: {
  pluginId?: string;
  gameAssets?: GameAssets | null;
}): YjsStore {
  const metadataMap = new Map<string, unknown>();
  if (opts.pluginId) metadataMap.set('pluginId', opts.pluginId);
  return {
    metadata: {
      get: (key: string) => metadataMap.get(key),
      set: (key: string, value: unknown) => metadataMap.set(key, value),
      delete: (key: string) => metadataMap.delete(key),
    },
    getGameAssets: () => opts.gameAssets ?? null,
    setGameAssets: vi.fn(),
    setObject: vi.fn(),
    forEachObject: vi.fn(),
    clearAllObjects: vi.fn(),
    getDoc: () => ({ transact: (fn: () => void) => fn() }),
  } as unknown as YjsStore;
}

const NEUTRAL_VIEWPORT: ViewportState = {
  cameraX: 0,
  cameraY: 0,
  cameraScale: 1,
  viewportWidth: 1000,
  viewportHeight: 800,
  devicePixelRatio: 1,
};

const getViewportState = () => Promise.resolve(NEUTRAL_VIEWPORT);

beforeEach(() => {
  vi.spyOn(YjsActions, 'createObject').mockReturnValue('mock-id');
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('handleLoadSelection — replace + scenario', () => {
  const scenarioEntry: LoadableEntry = {
    type: 'scenario',
    label: 'Scenario',
    mode: 'replace',
    source: { kind: 'static', items: [] },
  };

  it('routes scenario items through loadScenarioByFile', async () => {
    const store = makeStore({
      pluginId: 'testgame',
      gameAssets: makeAssets(),
    });
    const item = {
      typeId: 's1',
      label: 'Test',
      data: { file: 'testgame-basic.json' },
    };
    await handleLoadSelection(scenarioEntry, item, {
      store,
      getViewportState,
    });
    const helper = await import('./loadScenarioHelper');
    expect(helper.loadScenarioContent).toHaveBeenCalledTimes(1);
  });

  it('clears existing objects before loading the new scenario (ct-5ee)', async () => {
    const store = makeStore({
      pluginId: 'testgame',
      gameAssets: makeAssets(),
    });
    const helper = await import('./loadScenarioHelper');
    // Reset accumulated call history from sibling tests in this file (the
    // helper mock is module-level, set up via vi.mock at the top).
    vi.mocked(helper.loadScenarioContent).mockClear();
    // Track the call order between clearAllObjects and loadScenarioContent.
    const callOrder: string[] = [];
    vi.mocked(store.clearAllObjects).mockImplementation(() => {
      callOrder.push('clearAllObjects');
    });
    vi.mocked(helper.loadScenarioContent).mockImplementation(() => {
      callOrder.push('loadScenarioContent');
    });

    await handleLoadSelection(
      scenarioEntry,
      { typeId: 's1', label: 'Test', data: { file: 'testgame-basic.json' } },
      { store, getViewportState },
    );

    expect(store.clearAllObjects).toHaveBeenCalledTimes(1);
    expect(helper.loadScenarioContent).toHaveBeenCalledTimes(1);
    expect(callOrder).toEqual(['clearAllObjects', 'loadScenarioContent']);
  });

  it('warns and no-ops when item is null', async () => {
    const store = makeStore({ pluginId: 'p' });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await handleLoadSelection(scenarioEntry, null, { store, getViewportState });
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('null item'));
  });

  it('warns when scenario item is missing the `file` field', async () => {
    const store = makeStore({ pluginId: 'p' });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await handleLoadSelection(
      scenarioEntry,
      { typeId: 'x', label: 'x', data: {} },
      { store, getViewportState },
    );
    expect(warn).toHaveBeenCalled();
  });
});

describe('handleLoadSelection — replace + non-scenario', () => {
  it('warns + toasts on unsupported replace types', async () => {
    const entry: LoadableEntry = {
      type: 'deck',
      label: 'Deck',
      mode: 'replace',
      source: { kind: 'static', items: [] },
    };
    const store = makeStore({ pluginId: 'p', gameAssets: makeAssets() });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await handleLoadSelection(
      entry,
      { typeId: 'x', label: 'x', data: {} },
      { store, getViewportState },
    );
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('Replace mode is only supported'),
    );
    expect(showToast).toHaveBeenCalledWith(
      expect.stringContaining('replace mode is not yet supported'),
      'error',
    );
  });
});

describe('handleLoadSelection — additive + card', () => {
  const cardEntry: LoadableEntry = {
    type: 'card',
    label: 'Card',
    mode: 'additive',
    source: { kind: 'asset-pack-derived', derivation: 'all-cards' },
  };

  it('creates a stack-of-1 with the chosen card code', async () => {
    const store = makeStore({
      pluginId: 'p',
      gameAssets: makeAssets({
        cards: { '01001': { name: '', face: 'a.png', type: 'player' } },
      }),
    });
    await handleLoadSelection(
      cardEntry,
      { typeId: '01001', label: '01001', data: { code: '01001' } },
      { store, getViewportState },
    );
    expect(YjsActions.createObject).toHaveBeenCalledTimes(1);
    const opts = vi.mocked(YjsActions.createObject).mock.calls[0][1];
    expect(opts.kind).toBe(ObjectKind.Stack);
    expect(opts.cards).toEqual(toCardEntries(['01001']));
    // viewport center is (500,400) before jitter; jitter is bounded by
    // DEFAULT_JITTER_RADIUS (50). Using the placement primitive directly
    // ensures we landed within (500±50, 400±50).
    const pos = opts.pos;
    expect(pos.x).toBeGreaterThanOrEqual(450);
    expect(pos.x).toBeLessThanOrEqual(550);
    expect(pos.y).toBeGreaterThanOrEqual(350);
    expect(pos.y).toBeLessThanOrEqual(450);
    expect(pos.r).toBe(0);
  });

  it('warns when gameAssets are not loaded', async () => {
    const store = makeStore({ pluginId: 'p', gameAssets: null });
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    await handleLoadSelection(
      cardEntry,
      { typeId: '01001', label: 'x', data: { code: '01001' } },
      { store, getViewportState },
    );
    expect(YjsActions.createObject).not.toHaveBeenCalled();
    expect(err).toHaveBeenCalled();
  });

  it('scales placement by devicePixelRatio so canvas-pixel world coords match across DPRs (ct-rde)', async () => {
    // The handler now sources viewport state in CSS pixels and multiplies
    // the placement back by DPR before storing. Two displays with the
    // same CSS layout but different DPR should land objects at the same
    // canvas-pixel world coordinate (modulo jitter).
    const store = makeStore({
      pluginId: 'p',
      gameAssets: makeAssets({
        cards: { '01001': { name: '', face: 'a.png', type: 'player' } },
      }),
    });
    const cssViewport = {
      cameraX: 500, // CSS pixels
      cameraY: 400,
      cameraScale: 1,
      viewportWidth: 1000,
      viewportHeight: 800,
    };
    // viewport center in world space is (0, 0) with this layout.
    // After DPR multiply: dpr=1 → (0±50, 0±50); dpr=2 → also (0±50, 0±50)
    // because the CSS center is (0,0) and 0×anything = 0.
    // So pick a non-centered camera so the multiplication actually matters.
    const offCenter = {
      ...cssViewport,
      cameraX: 100, // CSS, so world center = (500-100)/1 = 400
    };
    const dpr1: () => Promise<
      typeof offCenter & { devicePixelRatio: number }
    > = () => Promise.resolve({ ...offCenter, devicePixelRatio: 1 });
    const dpr2: () => Promise<
      typeof offCenter & { devicePixelRatio: number }
    > = () => Promise.resolve({ ...offCenter, devicePixelRatio: 2 });

    await handleLoadSelection(
      cardEntry,
      { typeId: '01001', label: '01001', data: { code: '01001' } },
      { store, getViewportState: dpr1 },
    );
    await handleLoadSelection(
      cardEntry,
      { typeId: '01001', label: '01001', data: { code: '01001' } },
      { store, getViewportState: dpr2 },
    );

    const calls = vi.mocked(YjsActions.createObject).mock.calls;
    const dpr1Pos = calls[0][1].pos;
    const dpr2Pos = calls[1][1].pos;

    // CSS world center is 400. dpr=1 → ~400±50; dpr=2 → ~800±100 (both
    // jitter and offset double). The renderer interprets both in
    // canvas-pixel world space, so the visual lands in the same on-screen
    // location (the canvas at dpr=2 has 2× the pixels along each axis).
    expect(dpr1Pos.x).toBeGreaterThanOrEqual(350);
    expect(dpr1Pos.x).toBeLessThanOrEqual(450);
    expect(dpr2Pos.x).toBeGreaterThanOrEqual(700);
    expect(dpr2Pos.x).toBeLessThanOrEqual(900);
  });
});

describe('handleLoadSelection — additive + card-set', () => {
  it('expands cardSet entries (with counts) into a multi-card stack', async () => {
    const store = makeStore({
      pluginId: 'p',
      gameAssets: makeAssets({
        cardSets: {
          'encounter-basic': ['01001', { code: '01002', count: 2 }, '01003'],
        },
      }),
    });
    const entry: LoadableEntry = {
      type: 'encounter-set',
      label: 'Encounter',
      mode: 'additive',
      source: { kind: 'asset-pack-derived', derivation: 'all-card-sets' },
    };
    await handleLoadSelection(
      entry,
      {
        typeId: 'encounter-basic',
        label: 'encounter-basic',
        data: { setName: 'encounter-basic' },
      },
      { store, getViewportState },
    );
    const opts = vi.mocked(YjsActions.createObject).mock.calls[0][1];
    expect(opts.cards).toEqual(
      toCardEntries(['01001', '01002', '01002', '01003']),
    );
  });

  it('also accepts the static-shape `cardSet` field', async () => {
    const store = makeStore({
      pluginId: 'p',
      gameAssets: makeAssets({
        cardSets: { 'encounter-basic': ['01025', '01026'] },
      }),
    });
    const entry: LoadableEntry = {
      type: 'encounter-set',
      label: 'Encounter',
      mode: 'additive',
      source: { kind: 'static', items: [] },
    };
    await handleLoadSelection(
      entry,
      {
        typeId: 'encounter-basic',
        label: 'Encounter Basic',
        data: { cardSet: 'encounter-basic' },
      },
      { store, getViewportState },
    );
    const opts = vi.mocked(YjsActions.createObject).mock.calls[0][1];
    expect(opts.cards).toEqual(toCardEntries(['01025', '01026']));
  });

  it('warns when the cardSet is missing from gameAssets', async () => {
    const store = makeStore({ pluginId: 'p', gameAssets: makeAssets() });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const entry: LoadableEntry = {
      type: 'encounter-set',
      label: 'Encounter',
      mode: 'additive',
      source: { kind: 'static', items: [] },
    };
    await handleLoadSelection(
      entry,
      { typeId: 'x', label: 'x', data: { cardSet: 'unknown' } },
      { store, getViewportState },
    );
    expect(YjsActions.createObject).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalled();
  });
});

describe('handleLoadSelection — additive + counter (ct-8vh)', () => {
  const counterEntry: LoadableEntry = {
    type: COUNTER_LOADABLE_TYPE,
    label: 'Counter',
    mode: 'additive',
    source: { kind: 'static', items: [] },
  };

  afterEach(() => {
    clearLoadableEntries();
  });

  it('spawns a Generic counter when typeId === "generic" (synthetic injection)', async () => {
    // Empty registry — synthetic Generic is the only counter available.
    clearLoadableEntries();
    const store = makeStore({ pluginId: 'p', gameAssets: null });
    await handleLoadSelection(
      counterEntry,
      {
        typeId: COUNTER_TYPE_GENERIC,
        label: 'Generic',
        data: {
          color: 0xf39c12,
          min: 0,
          max: 99,
          startingValue: 0,
        },
      },
      { store, getViewportState },
    );
    expect(YjsActions.createObject).toHaveBeenCalledTimes(1);
    const opts = vi.mocked(YjsActions.createObject).mock.calls[0][1];
    expect(opts.kind).toBe(ObjectKind.Counter);
    expect(opts.meta).toMatchObject({
      type: COUNTER_TYPE_GENERIC,
      typeId: COUNTER_TYPE_GENERIC,
    });
  });

  it('spawns a typed counter when the picker selects a plugin-declared type', async () => {
    // Populate the registry with a plugin-declared counter type.
    const pluginEntries: LoadableEntry[] = [
      {
        type: COUNTER_LOADABLE_TYPE,
        label: 'Counter',
        mode: 'additive',
        source: {
          kind: 'static',
          items: [
            {
              typeId: 'damage',
              label: 'Damage',
              data: {
                color: 0xff0000,
                text: 'DMG',
                min: 0,
                max: 99,
                startingValue: 0,
              },
            },
          ],
        },
      },
    ];
    setLoadableEntries(pluginEntries, makeAssets());

    const store = makeStore({ pluginId: 'p', gameAssets: null });
    await handleLoadSelection(
      counterEntry,
      {
        typeId: 'damage',
        label: 'Damage',
        data: {
          color: 0xff0000,
          text: 'DMG',
          min: 0,
          max: 99,
          startingValue: 0,
        },
      },
      { store, getViewportState },
    );
    const opts = vi.mocked(YjsActions.createObject).mock.calls[0][1];
    expect(opts.kind).toBe(ObjectKind.Counter);
    expect(opts.meta).toMatchObject({
      type: 'damage',
      typeId: 'damage',
      color: 0xff0000,
      text: 'DMG',
      min: 0,
      max: 99,
      startingValue: 0,
    });
  });

  it('places the counter at viewport center (no jitter)', async () => {
    clearLoadableEntries();
    const store = makeStore({ pluginId: 'p', gameAssets: null });
    await handleLoadSelection(
      counterEntry,
      {
        typeId: COUNTER_TYPE_GENERIC,
        label: 'Generic',
        data: {},
      },
      { store, getViewportState },
    );
    const opts = vi.mocked(YjsActions.createObject).mock.calls[0][1];
    // viewport center for NEUTRAL_VIEWPORT (1000x800, dpr=1) is (500, 400).
    expect(opts.pos).toEqual({ x: 500, y: 400, r: 0 });
  });

  it('does NOT require gameAssets to spawn a counter (skips the gameAssets gate)', async () => {
    clearLoadableEntries();
    // gameAssets explicitly null — card branch would error here; counter
    // branch must succeed.
    const store = makeStore({ pluginId: 'p', gameAssets: null });
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    await handleLoadSelection(
      counterEntry,
      {
        typeId: COUNTER_TYPE_GENERIC,
        label: 'Generic',
        data: {},
      },
      { store, getViewportState },
    );
    expect(YjsActions.createObject).toHaveBeenCalledTimes(1);
    expect(err).not.toHaveBeenCalled();
  });

  it('warns and skips when the picker fires a typeId the registry does not know', async () => {
    clearLoadableEntries();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const store = makeStore({ pluginId: 'p', gameAssets: null });
    await handleLoadSelection(
      counterEntry,
      { typeId: 'phantom', label: 'Phantom', data: {} },
      { store, getViewportState },
    );
    expect(YjsActions.createObject).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('typeId not found'),
      expect.anything(),
    );
  });
});

describe('readProviderLabels', () => {
  it('returns labels when both required fields are present', () => {
    const source: LoadableProviderSource = {
      kind: 'provider',
      module: 'deckImport.js',
      config: {
        labels: { siteName: 'TestDB', inputPlaceholder: 'Enter deck ID' },
      },
    };
    expect(readProviderLabels(source)).toEqual({
      siteName: 'TestDB',
      inputPlaceholder: 'Enter deck ID',
    });
  });

  it('returns null when labels are missing', () => {
    expect(
      readProviderLabels({
        kind: 'provider',
        module: 'p.js',
      }),
    ).toBeNull();
    expect(
      readProviderLabels({
        kind: 'provider',
        module: 'p.js',
        config: {},
      }),
    ).toBeNull();
  });

  it('returns null when one of the required label fields is empty', () => {
    expect(
      readProviderLabels({
        kind: 'provider',
        module: 'p.js',
        config: { labels: { siteName: '', inputPlaceholder: 'x' } },
      }),
    ).toBeNull();
  });
});

describe('handleLoadSelection — additive + provider', () => {
  const providerEntry: LoadableEntry = {
    type: 'deck',
    label: 'Deck',
    mode: 'additive',
    source: {
      kind: 'provider',
      module: 'deckImport.js',
      config: {
        apiEndpoints: { public: 'https://x/{deckId}' },
        labels: { siteName: 'TestDB', inputPlaceholder: 'Enter deck ID' },
      },
    },
  };

  let restoreProvider: DeckInputProvider | null = null;

  afterEach(() => {
    if (restoreProvider) {
      setDeckInputProvider(restoreProvider);
      restoreProvider = null;
    }
  });

  it('reads labels, prompts the user, runs importFromApi, and offsets objects to viewport center', async () => {
    const store = makeStore({ pluginId: 'p', gameAssets: makeAssets() });
    restoreProvider = setDeckInputProvider(() =>
      Promise.resolve({ deckId: '12345', isPrivate: false }),
    );
    const importSpy = vi
      .spyOn(DeckImportEngine, 'importFromApi')
      .mockResolvedValue({
        objectCount: 1,
        objects: new Map<string, TableObject>([
          [
            'cs-1',
            {
              _kind: ObjectKind.Stack,
              _containerId: null,
              _pos: { x: 10, y: 20, r: 0 },
              _sortKey: '000001',
              _locked: false,
              _selectedBy: null,
              _meta: {},
              _cards: toCardEntries(['01001']),
              _faceUp: true,
            } as TableObject,
          ],
        ]),
      });

    await handleLoadSelection(providerEntry, null, {
      store,
      getViewportState,
    });

    expect(importSpy).toHaveBeenCalledTimes(1);
    const call = importSpy.mock.calls[0][0];
    expect(call.deckId).toBe('12345');
    expect(call.source.module).toBe('deckImport.js');
    expect(call.source.config?.apiEndpoints?.public).toBe('https://x/{deckId}');

    // setObject should be called once with the translated position. Center
    // (500, 400), jitter ≤ 50 → final lands at (~510, ~420) ± jitter range.
    expect(store.setObject).toHaveBeenCalledTimes(1);
    const setCall = vi.mocked(store.setObject).mock.calls[0];
    const placedObj = setCall[1];
    expect(placedObj._pos.x).toBeGreaterThanOrEqual(460);
    expect(placedObj._pos.x).toBeLessThanOrEqual(560);
    expect(placedObj._pos.y).toBeGreaterThanOrEqual(370);
    expect(placedObj._pos.y).toBeLessThanOrEqual(470);
  });

  it('aborts when the user cancels the prompt', async () => {
    const store = makeStore({ pluginId: 'p', gameAssets: makeAssets() });
    restoreProvider = setDeckInputProvider(() => Promise.resolve(null));
    const importSpy = vi.spyOn(DeckImportEngine, 'importFromApi');

    await handleLoadSelection(providerEntry, null, {
      store,
      getViewportState,
    });

    expect(importSpy).not.toHaveBeenCalled();
    expect(store.setObject).not.toHaveBeenCalled();
  });

  it('toasts and bails when provider config is invalid', async () => {
    const store = makeStore({ pluginId: 'p', gameAssets: makeAssets() });
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    const badEntry: LoadableEntry = {
      type: 'deck',
      label: 'Deck',
      mode: 'additive',
      source: { kind: 'provider', module: 'deckImport.js' },
    };

    await handleLoadSelection(badEntry, null, { store, getViewportState });

    expect(err).toHaveBeenCalledWith(
      expect.stringContaining('Provider source missing'),
      expect.anything(),
    );
    expect(showToast).toHaveBeenCalledWith(
      '"Deck" provider config is missing apiEndpoints or labels.',
      'error',
    );
  });

  it('toasts when importFromApi returns an error', async () => {
    const store = makeStore({ pluginId: 'p', gameAssets: makeAssets() });
    restoreProvider = setDeckInputProvider(() =>
      Promise.resolve({ deckId: '999', isPrivate: false }),
    );
    vi.spyOn(DeckImportEngine, 'importFromApi').mockResolvedValue({
      error: 'API returned 404',
    });
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});

    await handleLoadSelection(providerEntry, null, {
      store,
      getViewportState,
    });

    expect(store.setObject).not.toHaveBeenCalled();
    expect(err).toHaveBeenCalledWith(
      expect.stringContaining('Provider import failed'),
      expect.anything(),
    );
    expect(showToast).toHaveBeenCalledWith(
      'Failed to import deck: API returned 404',
      'error',
    );
  });
});
