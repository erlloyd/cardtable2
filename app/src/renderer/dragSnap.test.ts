import { describe, it, expect } from 'vitest';
import type { TableObject } from '@cardtable2/shared';
import { ObjectKind } from '@cardtable2/shared';
import { SceneManager } from './SceneManager';
import { computeDragSnap, computeGhostSnap } from './dragSnap';

function obj(
  kind: ObjectKind,
  x: number,
  y: number,
  extra: Record<string, unknown> = {},
): TableObject {
  return {
    _kind: kind,
    _containerId: null,
    _pos: { x, y, r: 0 },
    _sortKey: '0|a',
    _locked: false,
    _selectedBy: null,
    _meta: {},
    ...extra,
  };
}

function scene(entries: Array<[string, TableObject]>): SceneManager {
  const sm = new SceneManager();
  for (const [id, o] of entries) sm.addObject(id, o);
  return sm;
}

function moveAll(sm: SceneManager, dx: number, dy: number): string[] {
  const ids = [...sm.getAllObjects().keys()];
  for (const id of ids) {
    const o = sm.getObject(id)!;
    o._pos.x += dx;
    o._pos.y += dy;
  }
  return ids;
}

function posOf(m: Map<string, { x: number; y: number }>, id: string) {
  const p = m.get(id)!;
  return { x: p.x, y: p.y };
}

describe('computeDragSnap', () => {
  it('moves a zone block rigidly with the zone', () => {
    const sm = scene([
      [
        'z',
        obj(ObjectKind.Zone, 75, 0, {
          _meta: { width: 71, height: 96, isDiscardZone: true },
        }),
      ],
      [
        'p',
        obj(ObjectKind.Stack, 75, 0, {
          _containerId: 'z',
          _attachedCardIds: ['a'],
        }),
      ],
      ['a', obj(ObjectKind.Stack, 75, 22, { _attachedToId: 'p' })],
      ['t', obj(ObjectKind.Token, 80, 10)],
    ]);
    const ids = moveAll(sm, 13, -187);

    const snapped = computeDragSnap(ids, sm);

    expect(posOf(snapped, 'z')).toEqual({ x: 100, y: -200 });
    expect(posOf(snapped, 'p')).toEqual({ x: 100, y: -200 });
    expect(posOf(snapped, 'a')).toEqual({ x: 100, y: -178 });
    expect(posOf(snapped, 't')).toEqual({ x: 105, y: -190 });
  });

  it('nested zone contents follow the outermost zone delta', () => {
    const sm = scene([
      [
        'P',
        obj(ObjectKind.Zone, 0, 300, { _meta: { width: 300, height: 200 } }),
      ],
      [
        'dz',
        obj(ObjectKind.Zone, 80, 300, { _meta: { width: 71, height: 96 } }),
      ],
      ['dp', obj(ObjectKind.Stack, 80, 300, { _containerId: 'dz' })],
    ]);
    const ids = moveAll(sm, 13, 37);

    const snapped = computeDragSnap(ids, sm);

    // P at 13,337 snaps to 0,300 (delta -13,-37); dz and dp follow P, not dz's own snap
    expect(posOf(snapped, 'P')).toEqual({ x: 0, y: 300 });
    expect(posOf(snapped, 'dz')).toEqual({ x: 80, y: 300 });
    expect(posOf(snapped, 'dp')).toEqual({ x: 80, y: 300 });
  });

  it('keeps an attached card under its parent', () => {
    const sm = scene([
      ['p', obj(ObjectKind.Stack, 30, -208, { _attachedCardIds: ['a'] })],
      ['a', obj(ObjectKind.Stack, 30, -186, { _attachedToId: 'p' })],
    ]);

    const snapped = computeDragSnap(['p', 'a'], sm);

    expect(posOf(snapped, 'p')).toEqual({ x: 0, y: -200 });
    expect(posOf(snapped, 'a')).toEqual({ x: 0, y: -178 });
  });

  it('draws no ghost for an attached card whose parent is dragged', () => {
    const sm = scene([
      ['p', obj(ObjectKind.Stack, 30, -208, { _attachedCardIds: ['a'] })],
      ['a', obj(ObjectKind.Stack, 30, -186, { _attachedToId: 'p' })],
      ['s', obj(ObjectKind.Stack, 300, 10)],
    ]);

    const ghosts = computeGhostSnap(['p', 'a', 's'], sm);

    expect([...ghosts.keys()].sort()).toEqual(['p', 's']);
    expect(posOf(ghosts, 'p')).toEqual({ x: 0, y: -200 });
  });

  it('still gives unrelated stacks distinct grid points', () => {
    const sm = scene([
      ['s1', obj(ObjectKind.Stack, 10, 10)],
      ['s2', obj(ObjectKind.Stack, 20, 20)],
    ]);

    const snapped = computeDragSnap(['s1', 's2'], sm);

    expect(posOf(snapped, 's1')).toEqual({ x: 0, y: 0 });
    expect(posOf(snapped, 's2')).not.toEqual({ x: 0, y: 0 });
  });
});
