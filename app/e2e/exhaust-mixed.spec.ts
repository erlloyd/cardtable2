/**
 * E2E for ct-ojt.1: E on a mixed selection (one exhausted, one ready) readies
 * every card; pressing E again exhausts every card.
 */

import { test, expect, skipNextAutoClear } from './_fixtures';

interface Pos {
  x: number;
  y: number;
  r: number;
}

interface PageGlobals {
  __TEST_STORE__?: {
    getAllObjects: () => Map<
      string,
      { _pos: Pos; _selectedBy?: string | null }
    >;
  };
  __ctTest?: {
    click: (
      pt: { x: number; y: number },
      opts?: { modifiers?: { metaKey?: boolean } },
    ) => void;
  };
}

test('E on a mixed selection readies all, then exhausts all', async ({
  page,
}) => {
  const tableId = `exhaust-mixed-${test.info().testId.replace(/[^a-z0-9]/gi, '-')}`;
  // The seed populates the store at mount; the fixture's auto-clear would race it.
  skipNextAutoClear(page);
  await page.goto(`/table/${tableId}?seed=two-stacks`);

  const canvas = page.getByTestId('board-canvas');
  await expect(canvas).toBeVisible({ timeout: 10000 });
  await expect(canvas).toHaveAttribute('data-canvas-initialized', 'true', {
    timeout: 10000,
  });
  await page.waitForFunction(
    () => {
      const g = globalThis as unknown as PageGlobals;
      return (
        Boolean(g.__ctTest) && g.__TEST_STORE__?.getAllObjects().size === 2
      );
    },
    { timeout: 10000 },
  );

  const stacks = await page.evaluate(() => {
    const g = globalThis as unknown as PageGlobals;
    return Array.from(g.__TEST_STORE__!.getAllObjects().entries())
      .map(([id, obj]) => ({ id, pos: obj._pos }))
      .sort((a, b) => a.pos.x - b.pos.x);
  });
  const [first, second] = stacks;

  const readRotations = (): Promise<number[]> =>
    page.evaluate(
      (ids) =>
        ids.map(
          (id) =>
            (globalThis as unknown as PageGlobals)
              .__TEST_STORE__!.getAllObjects()
              .get(id)!._pos.r,
        ),
      [first.id, second.id],
    );

  const pressE = (): Promise<void> =>
    page.evaluate(() => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'e',
          code: 'KeyE',
          bubbles: true,
          cancelable: true,
        }),
      );
    });

  // Select and exhaust the first stack only.
  await page.evaluate((pos) => {
    (globalThis as unknown as PageGlobals).__ctTest!.click(pos);
  }, first.pos);
  await page.waitForFunction(
    (id) =>
      Boolean(
        (globalThis as unknown as PageGlobals)
          .__TEST_STORE__!.getAllObjects()
          .get(id)?._selectedBy,
      ),
    first.id,
    { timeout: 5000 },
  );
  await pressE();
  await expect.poll(readRotations, { timeout: 5000 }).toEqual([90, 0]);

  // Add the second (ready) stack to the selection: mixed selection.
  await page.evaluate((pos) => {
    (globalThis as unknown as PageGlobals).__ctTest!.click(pos, {
      modifiers: { metaKey: true },
    });
  }, second.pos);
  await page.waitForFunction(
    (id) =>
      Boolean(
        (globalThis as unknown as PageGlobals)
          .__TEST_STORE__!.getAllObjects()
          .get(id)?._selectedBy,
      ),
    second.id,
    { timeout: 5000 },
  );

  await pressE();
  await expect.poll(readRotations, { timeout: 5000 }).toEqual([0, 0]);

  await pressE();
  await expect.poll(readRotations, { timeout: 5000 }).toEqual([90, 90]);
});
