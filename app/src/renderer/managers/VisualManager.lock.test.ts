import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  Application,
  CanvasTextMetrics,
  Container,
  RoundedRectangle,
  Text,
  TextStyle,
} from 'pixi.js';
import type { Graphics } from 'pixi.js';
import { ObjectKind } from '@cardtable2/shared';
import type { TableObject } from '@cardtable2/shared';
import { getBehaviors } from '../objects';
import {
  ZONE_LABEL_GAP,
  ZONE_LABEL_HIT_HEIGHT,
} from '../objects/zone/constants';
import {
  STACK_BADGE_SIZE,
  STACK_HEIGHT,
  STACK_WIDTH,
} from '../objects/stack/constants';
import { VisualManager } from './VisualManager';
import type { SceneManager } from '../SceneManager';
import { RenderMode } from '../IRendererAdapter';

function makeObject(kind: ObjectKind, locked: boolean): TableObject {
  return {
    _kind: kind,
    _containerId: null,
    _pos: { x: 100, y: 50, r: 0 },
    _sortKey: '1',
    _locked: locked,
    _selectedBy: null,
    _meta: {},
    ...(kind === ObjectKind.Stack
      ? { _cards: ['c1'], _faceUp: true }
      : kind === ObjectKind.Token
        ? { _faceUp: true }
        : {}),
  };
}

function hasBadge(visual: Container): boolean {
  return visual.children.some((c) => c.label === 'lock-badge');
}

describe('VisualManager - lock badge', () => {
  let visualManager: VisualManager;
  let objects: Map<string, TableObject>;
  let sceneManager: SceneManager;

  beforeEach(() => {
    // jsdom has no canvas 2D context; give Text a fixed measured size
    vi.spyOn(CanvasTextMetrics, 'measureText').mockReturnValue({
      text: 'Zone',
      style: new TextStyle(),
      width: 60,
      height: 20,
      lines: ['Zone'],
      lineWidths: [60],
      lineHeight: 20,
      maxLineWidth: 60,
      fontProperties: { ascent: 16, descent: 4, fontSize: 20 },
    });
    visualManager = new VisualManager();
    visualManager.initialize(new Application(), RenderMode.Worker);
    objects = new Map();
    sceneManager = {
      getObject: (id: string) => objects.get(id),
      getAllObjects: () => objects,
    } as unknown as SceneManager;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  function setup(id: string, kind: ObjectKind, locked: boolean): Container {
    const obj = makeObject(kind, locked);
    objects.set(id, obj);
    const visual = visualManager.createObjectVisual(id, obj);
    visualManager.addVisual(id, visual);
    return visual;
  }

  it('shows the badge on a locked stack but not an unlocked one', () => {
    const locked = setup('s1', ObjectKind.Stack, true);
    const unlocked = setup('s2', ObjectKind.Stack, false);
    expect(hasBadge(locked)).toBe(true);
    expect(hasBadge(unlocked)).toBe(false);
  });

  it('shows the badge when a locked object is added to the scene (reload path)', () => {
    const world = new Container();
    const addLocked = (id: string, kind: ObjectKind, locked: boolean) => {
      const obj = makeObject(kind, locked);
      objects.set(id, obj);
      const sm = {
        addObject: vi.fn(),
        getObject: (oid: string) => objects.get(oid),
        getAllObjects: () => objects,
      } as unknown as SceneManager;
      visualManager.addObject(id, obj, sm, world);
      return visualManager.getVisual(id)!;
    };
    expect(hasBadge(addLocked('s1', ObjectKind.Stack, true))).toBe(true);
    expect(hasBadge(addLocked('z1', ObjectKind.Zone, true))).toBe(true);
    expect(hasBadge(addLocked('s2', ObjectKind.Stack, false))).toBe(false);
  });

  it('adds and removes the badge as _locked changes on an existing object', () => {
    const visual = setup('s1', ObjectKind.Stack, false);
    expect(hasBadge(visual)).toBe(false);

    objects.get('s1')!._locked = true;
    visualManager.updateVisualForObjectChange('s1', sceneManager);
    expect(hasBadge(visual)).toBe(true);

    objects.get('s1')!._locked = false;
    visualManager.updateVisualForObjectChange('s1', sceneManager);
    expect(hasBadge(visual)).toBe(false);
  });

  it('shows the badge on a locked zone and a locked token', () => {
    const zone = setup('z1', ObjectKind.Zone, true);
    const token = setup('t1', ObjectKind.Token, true);
    expect(hasBadge(zone)).toBe(true);
    expect(hasBadge(token)).toBe(true);

    objects.get('z1')!._locked = false;
    visualManager.updateVisualForObjectChange('z1', sceneManager);
    expect(hasBadge(zone)).toBe(false);
  });

  it('places a zone badge right of its label, above the box, centred on the label', () => {
    const zone = setup('z1', ObjectKind.Zone, true);
    const badge = zone.children.find((c) => c.label === 'lock-badge')!;
    const b = badge.getLocalBounds();
    const labelText = zone
      .getChildAt(0)
      .children.find((c) => c instanceof Text);
    expect(labelText).toBeDefined();
    const l = labelText!.getBounds();
    const zoneObj = objects.get('z1')!;
    const boxTop =
      getBehaviors(ObjectKind.Zone).getBounds(zoneObj).minY +
      ZONE_LABEL_GAP +
      ZONE_LABEL_HIT_HEIGHT -
      zoneObj._pos.y;
    expect(b.maxY).toBeLessThanOrEqual(boxTop);
    expect(b.minX).toBeGreaterThanOrEqual(l.maxX);
    const labelCy = (l.minY + l.maxY) / 2;
    expect((b.minY + b.maxY) / 2).toBeCloseTo(labelCy, 0);
  });

  it('draws a square padlock body with the arch on top (taller than wide)', () => {
    for (const kind of [ObjectKind.Stack, ObjectKind.Zone]) {
      const visual = setup(`sq-${kind}`, kind, true);
      const badge = visual.children.find(
        (c) => c.label === 'lock-badge',
      ) as Graphics;
      const bodies = badge.context.instructions.flatMap((i) =>
        i.action === 'fill' && 'path' in i.data
          ? i.data.path.shapePath.shapePrimitives
              .map((p) => p.shape)
              .filter((s) => s instanceof RoundedRectangle)
          : [],
      );
      expect(bodies).toHaveLength(1);
      expect(bodies[0].width).toBeGreaterThan(0);
      expect(bodies[0].width).toBe(bodies[0].height);
      const b = badge.getLocalBounds();
      expect(b.height).toBeGreaterThan(b.width);
    }
  });

  it('puts the padlock below the unstack handle on a 2+ card stack', () => {
    const obj = makeObject(ObjectKind.Stack, true);
    (obj as unknown as { _cards: string[] })._cards = ['c1', 'c2'];
    objects.set('s2', obj);
    const visual = visualManager.createObjectVisual('s2', obj);
    const b = visual.children
      .find((c) => c.label === 'lock-badge')!
      .getLocalBounds();
    const handleBottom = -STACK_HEIGHT / 2 + STACK_BADGE_SIZE;
    expect(b.minY).toBeGreaterThanOrEqual(handleBottom);
    expect(b.maxX).toBeLessThanOrEqual(STACK_WIDTH / 2);
  });

  it('keeps a stack badge in the top-right corner of its bounds', () => {
    const stack = setup('s1', ObjectKind.Stack, true);
    const b = stack.children
      .find((c) => c.label === 'lock-badge')!
      .getLocalBounds();
    const obj = objects.get('s1')!;
    const bounds = getBehaviors(ObjectKind.Stack).getBounds(obj);
    expect(b.maxX).toBeLessThanOrEqual(bounds.maxX - obj._pos.x);
    expect(b.minY).toBeGreaterThanOrEqual(bounds.minY - obj._pos.y);
  });
});
