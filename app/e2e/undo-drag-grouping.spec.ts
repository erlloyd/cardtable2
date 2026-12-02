/**
 * E2E for ct-thd.3.1: one drag gesture is one undo step even when the gesture
 * writes before the drag starts (unstack-card / detach-card) and again on drop.
 *
 * Undo is triggered through the store because the Cmd+Z action is a separate
 * track; this spec only covers gesture grouping.
 */

import type { Page } from '@playwright/test';
import { test, expect, skipNextAutoClear } from './_fixtures';

interface Pos {
  x: number;
  y: number;
  r: number;
}

interface StoreObject {
  _pos: Pos;
  _cards?: unknown[];
  _attachedToId?: string;
}

interface PageGlobals {
  __TEST_STORE__?: {
    getAllObjects: () => Map<string, StoreObject>;
    getObjectYMap: (
      id: string,
    ) => { get: (key: string) => unknown } | undefined;
    undo: () => boolean;
    canUndo: () => boolean;
    clearUndoHistory: () => void;
  };
  __ctDevTools?: { setAttachmentDirection: (dir: string) => void };
  __ctTest?: {
    click: (pt: { x: number; y: number }) => void;
    pointerDown: (pt: { x: number; y: number }) => void;
    pointerMove: (pt: { x: number; y: number }) => void;
    pointerUp: (pt: { x: number; y: number }) => void;
    drag: (
      from: { x: number; y: number },
      to: { x: number; y: number },
      opts?: {
        steps?: number;
        stepDelayMs?: number;
        modifiers?: { altKey?: boolean };
      },
    ) => Promise<void>;
  };
}

// Unstack handle centre relative to the stack centre: STACK_WIDTH / 2 -
// STACK_BADGE_SIZE / 2 and -STACK_HEIGHT / 2 + STACK_BADGE_SIZE / 2.
const HANDLE_OFFSET = { x: 22.5, y: -35 };
const DRAG_DX = 300;

async function openTable(page: Page, prefix: string): Promise<void> {
  const tableId = `${prefix}-${test.info().testId.replace(/[^a-z0-9]/gi, '-')}`;
  skipNextAutoClear(page);
  await page.goto(`/table/${tableId}?seed=stack-of-5`);

  const canvas = page.getByTestId('board-canvas');
  await expect(canvas).toBeVisible({ timeout: 10000 });
  await expect(canvas).toHaveAttribute('data-canvas-initialized', 'true', {
    timeout: 10000,
  });
  await page.waitForFunction(
    () => {
      const g = globalThis as unknown as PageGlobals;
      return (
        Boolean(g.__ctTest) && g.__TEST_STORE__?.getAllObjects().size === 1
      );
    },
    { timeout: 10000 },
  );
}

async function objectCount(page: Page): Promise<number> {
  return page.evaluate(
    () =>
      (globalThis as unknown as PageGlobals).__TEST_STORE__!.getAllObjects()
        .size,
  );
}

// Moves after the unstack are ignored until the new stack exists, so the
// gesture is paced: cross the drag slop, wait for the split, then travel.
async function dragTopCardOff(page: Page): Promise<void> {
  const move = (
    pt: { x: number; y: number },
    kind: 'pointerMove' | 'pointerUp',
  ) =>
    page.evaluate(
      ({ pt: p, kind: k }) =>
        (globalThis as unknown as PageGlobals).__ctTest![k](p),
      { pt, kind },
    );
  const { x, y } = HANDLE_OFFSET;
  await page.evaluate(
    (pt) => (globalThis as unknown as PageGlobals).__ctTest!.pointerDown(pt),
    HANDLE_OFFSET,
  );
  await move({ x: x + 40, y }, 'pointerMove');
  await expect.poll(() => objectCount(page), { timeout: 5000 }).toBe(2);
  await page.waitForTimeout(100);
  await move({ x: x + DRAG_DX / 2, y }, 'pointerMove');
  await move({ x: x + DRAG_DX, y }, 'pointerMove');
  await move({ x: x + DRAG_DX, y }, 'pointerUp');
  await expect
    .poll(
      () =>
        page.evaluate(() =>
          Array.from(
            (globalThis as unknown as PageGlobals)
              .__TEST_STORE__!.getAllObjects()
              .values(),
          ).some((o) => o._pos.x > 300),
        ),
      { timeout: 5000 },
    )
    .toBe(true);
}

test('dragging the top card off a deck is one undo step', async ({ page }) => {
  await openTable(page, 'undo-drag');

  await dragTopCardOff(page);
  await expect.poll(() => objectCount(page), { timeout: 5000 }).toBe(2);

  await page.evaluate(() =>
    (globalThis as unknown as PageGlobals).__TEST_STORE__!.undo(),
  );

  expect(await objectCount(page)).toBe(1);
  const cards = await page.evaluate(() => {
    const [obj] = Array.from(
      (globalThis as unknown as PageGlobals)
        .__TEST_STORE__!.getAllObjects()
        .values(),
    );
    return obj._cards?.length;
  });
  expect(cards).toBe(5);
  expect(
    await page.evaluate(() =>
      (globalThis as unknown as PageGlobals).__TEST_STORE__!.canUndo(),
    ),
  ).toBe(false);
});

test('dragging an attached card off its parent is one undo step', async ({
  page,
}) => {
  await openTable(page, 'undo-detach');

  // Real attach path: split a second card out, then alt-drag it onto the deck.
  await page.evaluate(() =>
    (globalThis as unknown as PageGlobals).__ctDevTools!.setAttachmentDirection(
      'top-right',
    ),
  );
  await dragTopCardOff(page);
  await expect.poll(() => objectCount(page), { timeout: 5000 }).toBe(2);

  const ids = await page.evaluate(() => {
    const entries = Array.from(
      (globalThis as unknown as PageGlobals)
        .__TEST_STORE__!.getAllObjects()
        .entries(),
    );
    const single = entries.find(([, o]) => o._cards?.length === 1)!;
    const deck = entries.find(([, o]) => o._cards?.length === 4)!;
    return { child: single[0], childPos: single[1]._pos, deck: deck[0] };
  });
  await page.evaluate(
    ({ from }) => (globalThis as unknown as PageGlobals).__ctTest!.click(from),
    { from: ids.childPos },
  );
  await page.evaluate(
    ({ from }) =>
      (globalThis as unknown as PageGlobals).__ctTest!.drag(
        from,
        { x: 0, y: 0 },
        { steps: 10, stepDelayMs: 20, modifiers: { altKey: true } },
      ),
    { from: ids.childPos },
  );
  await expect
    .poll(
      () =>
        page.evaluate(
          (id) =>
            (globalThis as unknown as PageGlobals)
              .__TEST_STORE__!.getObjectYMap(id)
              ?.get('_attachedToId'),
          ids.child,
        ),
      { timeout: 5000 },
    )
    .toBe(ids.deck);

  await page.evaluate(() =>
    (globalThis as unknown as PageGlobals).__TEST_STORE__!.clearUndoHistory(),
  );

  // Drag the revealed top-right strip of the attached card (offset from the
  // child centre: right of the parent's edge and above its top edge).
  const grab = await page.evaluate((id) => {
    const child = (globalThis as unknown as PageGlobals)
      .__TEST_STORE__!.getAllObjects()
      .get(id)!;
    return { x: child._pos.x + 20, y: child._pos.y - 30, pos: child._pos };
  }, ids.child);
  await page.evaluate(
    ({ from, dx }) =>
      (globalThis as unknown as PageGlobals).__ctTest!.drag(
        { x: from.x, y: from.y },
        { x: from.x + dx, y: from.y + 200 },
        { steps: 10, stepDelayMs: 20 },
      ),
    { from: grab, dx: DRAG_DX },
  );
  await expect
    .poll(
      () =>
        page.evaluate(
          (id) =>
            (globalThis as unknown as PageGlobals)
              .__TEST_STORE__!.getObjectYMap(id)
              ?.get('_attachedToId') ?? null,
          ids.child,
        ),
      { timeout: 5000 },
    )
    .toBeNull();
  // The detach lands when the drag starts; the drop position is written when
  // the renderer's drag-ended message is handled, which lags the pointer-up
  // under load. Undo before it lands splits the gesture, so wait for the drop.
  await expect
    .poll(
      () =>
        page.evaluate(
          (id) =>
            (globalThis as unknown as PageGlobals)
              .__TEST_STORE__!.getAllObjects()
              .get(id)!._pos.x,
          ids.child,
        ),
      { timeout: 5000 },
    )
    .toBe(grab.pos.x + DRAG_DX);

  await page.evaluate(() =>
    (globalThis as unknown as PageGlobals).__TEST_STORE__!.undo(),
  );

  const after = await page.evaluate((id) => {
    const store = (globalThis as unknown as PageGlobals).__TEST_STORE__!;
    return {
      attachedTo: store.getObjectYMap(id)?.get('_attachedToId'),
      canUndo: store.canUndo(),
    };
  }, ids.child);
  expect(after.attachedTo).toBe(ids.deck);
  expect(after.canUndo).toBe(false);
});

test('a plain drag is one undo step', async ({ page }) => {
  await openTable(page, 'undo-plain');

  await page.evaluate(
    ({ dx }) =>
      (globalThis as unknown as PageGlobals).__ctTest!.drag(
        { x: 0, y: 0 },
        { x: dx, y: 0 },
        { steps: 10, stepDelayMs: 20 },
      ),
    { dx: DRAG_DX },
  );
  await expect
    .poll(
      () =>
        page.evaluate(
          () =>
            Array.from(
              (globalThis as unknown as PageGlobals)
                .__TEST_STORE__!.getAllObjects()
                .values(),
            )[0]._pos.x,
        ),
      { timeout: 5000 },
    )
    .toBe(DRAG_DX);

  await page.evaluate(() =>
    (globalThis as unknown as PageGlobals).__TEST_STORE__!.undo(),
  );

  const after = await page.evaluate(() => {
    const store = (globalThis as unknown as PageGlobals).__TEST_STORE__!;
    return {
      x: Array.from(store.getAllObjects().values())[0]._pos.x,
      canUndo: store.canUndo(),
    };
  });
  expect(after.x).toBe(0);
  expect(after.canUndo).toBe(false);
});
