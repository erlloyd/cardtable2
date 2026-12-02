/**
 * E2E tests for Cmd/Ctrl+Z undo and Cmd/Ctrl+Shift+Z redo (ct-thd.2).
 *
 * Strategy:
 * - Seed `single-card` via the URL (seeding is untracked, so it is not undoable)
 * - Drive the pointer with __ctTest.probeObjects/drag in world coordinates
 * - Press the real shortcuts with ControlOrMeta
 * - Read _pos / _selectedBy back from __TEST_STORE__
 */

import type { Page } from '@playwright/test';
import { test, expect, skipNextAutoClear } from './_fixtures';

interface Point {
  x: number;
  y: number;
}

interface StoreObject {
  _pos: { x: number; y: number; r: number };
  _selectedBy: string | null;
}

interface PageTestStore {
  getAllObjects: () => Map<string, StoreObject>;
  getActorId: () => string;
}

interface PageCtTest {
  click: (pt: Point) => void;
  drag: (from: Point, to: Point, opts?: { steps?: number }) => Promise<void>;
  probeObjects: (limit?: number) => Array<{ id: string; world: Point }>;
}

interface PageGlobals {
  __TEST_STORE__?: PageTestStore;
  __ctTest?: PageCtTest;
}

async function openSeededTable(page: Page): Promise<void> {
  // The seed populates the store at mount; the fixture's auto-clear would race it.
  skipNextAutoClear(page);
  await page.goto(`/table/undo-${Date.now()}?seed=single-card`);
  const canvas = page.getByTestId('board-canvas');
  await expect(canvas).toBeVisible({ timeout: 10000 });
  await expect(canvas).toHaveAttribute('data-canvas-initialized', 'true', {
    timeout: 10000,
  });
  await page.waitForFunction(
    () => {
      const g = globalThis as unknown as PageGlobals;
      return (
        Boolean(g.__ctTest) && g.__TEST_STORE__!.getAllObjects().size === 1
      );
    },
    { timeout: 10000 },
  );
}

async function cardPos(page: Page): Promise<Point> {
  return page.evaluate(() => {
    const g = globalThis as unknown as PageGlobals;
    const [obj] = Array.from(g.__TEST_STORE__!.getAllObjects().values());
    return { x: obj._pos.x, y: obj._pos.y };
  });
}

async function cardCount(page: Page): Promise<number> {
  return page.evaluate(
    () =>
      (globalThis as unknown as PageGlobals).__TEST_STORE__!.getAllObjects()
        .size,
  );
}

async function cardWorldPos(page: Page): Promise<Point> {
  return page.evaluate(() => {
    const g = globalThis as unknown as PageGlobals;
    return g.__ctTest!.probeObjects(1)[0].world;
  });
}

test.describe('Undo / redo shortcuts', () => {
  test('Cmd/Ctrl+Z undoes a drag and Cmd/Ctrl+Shift+Z redoes it', async ({
    page,
  }) => {
    await openSeededTable(page);

    const world = await cardWorldPos(page);
    const original = await cardPos(page);

    await page.evaluate(async (from) => {
      const g = globalThis as unknown as PageGlobals;
      await g.__ctTest!.drag(from, { x: from.x + 300, y: from.y });
    }, world);

    await expect
      .poll(async () => (await cardPos(page)).x)
      .toBeGreaterThan(original.x + 250);
    const dropped = await cardPos(page);
    expect(dropped.x).toBeCloseTo(original.x + 300, -1);

    await page.keyboard.press('ControlOrMeta+z');
    await expect.poll(() => cardPos(page)).toEqual(original);

    await page.keyboard.press('ControlOrMeta+Shift+z');
    await expect.poll(() => cardPos(page)).toEqual(dropped);
  });

  test('Cmd/Ctrl+Z right after load keeps the seeded card', async ({
    page,
  }) => {
    await openSeededTable(page);

    await page.keyboard.press('ControlOrMeta+z');

    // Give an (incorrect) undo time to land before asserting nothing changed.
    await page.waitForTimeout(300);
    expect(await cardCount(page)).toBe(1);
  });

  test('Cmd/Ctrl+Z after a plain select leaves position and selection alone', async ({
    page,
  }) => {
    await openSeededTable(page);

    const world = await cardWorldPos(page);
    const original = await cardPos(page);

    await page.evaluate(async (pt) => {
      const g = globalThis as unknown as PageGlobals;
      g.__ctTest!.click(pt);
    }, world);

    const actorId = await page.evaluate(() =>
      (globalThis as unknown as PageGlobals).__TEST_STORE__!.getActorId(),
    );
    const selectedBy = () =>
      page.evaluate(() => {
        const g = globalThis as unknown as PageGlobals;
        const [obj] = Array.from(g.__TEST_STORE__!.getAllObjects().values());
        return obj._selectedBy;
      });
    await expect.poll(selectedBy).toBe(actorId);

    await page.keyboard.press('ControlOrMeta+z');
    await page.waitForTimeout(300);

    expect(await cardPos(page)).toEqual(original);
    expect(await selectedBy()).toBe(actorId);
  });

  test('selection action handle follows the card back after undo and again after redo', async ({
    page,
  }) => {
    await openSeededTable(page);
    const handle = page.getByTestId('action-handle');
    const handleCenter = async (): Promise<Point> => {
      const box = await handle.boundingBox();
      if (!box) throw new Error('action handle not visible');
      return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    };

    const world = await cardWorldPos(page);
    const original = await cardPos(page);

    await page.evaluate(async (pt) => {
      const g = globalThis as unknown as PageGlobals;
      g.__ctTest!.click(pt);
    }, world);
    await expect(handle).toBeVisible();
    const initial = await handleCenter();

    await page.evaluate(async (from) => {
      const g = globalThis as unknown as PageGlobals;
      await g.__ctTest!.drag(from, { x: from.x + 300, y: from.y });
    }, world);
    await expect
      .poll(async () => (await cardPos(page)).x)
      .toBeGreaterThan(original.x + 250);
    await expect
      .poll(async () => (await handleCenter()).x)
      .toBeGreaterThan(initial.x + 100);
    const dragged = await handleCenter();

    await page.keyboard.press('ControlOrMeta+z');
    await expect.poll(() => cardPos(page)).toEqual(original);
    await expect
      .poll(async () => Math.abs((await handleCenter()).x - initial.x))
      .toBeLessThan(3);
    expect(Math.abs((await handleCenter()).y - initial.y)).toBeLessThan(3);

    await page.keyboard.press('ControlOrMeta+Shift+z');
    await expect
      .poll(async () => Math.abs((await handleCenter()).x - dragged.x))
      .toBeLessThan(3);
  });

  test('Undo and Redo buttons track availability and run the actions', async ({
    page,
  }) => {
    await openSeededTable(page);
    const undoButton = page.getByRole('button', { name: 'Undo' });
    const redoButton = page.getByRole('button', { name: 'Redo' });

    await expect(undoButton).toBeDisabled();
    await expect(redoButton).toBeDisabled();

    const world = await cardWorldPos(page);
    const original = await cardPos(page);
    await page.evaluate(async (from) => {
      const g = globalThis as unknown as PageGlobals;
      await g.__ctTest!.drag(from, { x: from.x + 300, y: from.y });
    }, world);
    await expect
      .poll(async () => (await cardPos(page)).x)
      .toBeGreaterThan(original.x + 250);
    const dropped = await cardPos(page);

    await expect(undoButton).toBeEnabled();
    await undoButton.click();
    await expect.poll(() => cardPos(page)).toEqual(original);
    await expect(redoButton).toBeEnabled();

    await redoButton.click();
    await expect.poll(() => cardPos(page)).toEqual(dropped);
  });
});
