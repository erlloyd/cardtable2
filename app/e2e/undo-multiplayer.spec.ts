/**
 * E2E for ct-thd.3.4: Cmd/Ctrl+Z toasts when a peer changed what the newest
 * undo step touched, and leaves the peer's change in place on both clients.
 *
 * Two browser contexts share one table through the Hocuspocus server (same
 * shape as multiplayer-join.spec.ts). Pages made with `browser.newContext()`
 * bypass the auto-clear fixture, so player B joining never wipes A's seed.
 */

import type { Page } from '@playwright/test';
import { test, expect } from './_fixtures';

interface Point {
  x: number;
  y: number;
}

interface StoreObject {
  _pos: { x: number; y: number; r: number };
}

interface PageTestStore {
  getAllObjects: () => Map<string, StoreObject>;
  waitForReady: () => Promise<void>;
}

interface PageCtTest {
  drag: (from: Point, to: Point, opts?: { steps?: number }) => Promise<void>;
  probeObjects: (limit?: number) => Array<{ id: string; world: Point }>;
}

interface PageGlobals {
  __TEST_STORE__?: PageTestStore;
  __ctTest?: PageCtTest;
}

async function openTable(page: Page, url: string): Promise<void> {
  await page.goto(url);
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
    { timeout: 15000 },
  );
}

async function cardX(page: Page): Promise<number> {
  return page.evaluate(() => {
    const g = globalThis as unknown as PageGlobals;
    const [obj] = Array.from(g.__TEST_STORE__!.getAllObjects().values());
    return obj._pos.x;
  });
}

async function dragCardBy(page: Page, dx: number): Promise<void> {
  await page.evaluate(async (delta) => {
    const g = globalThis as unknown as PageGlobals;
    const from = g.__ctTest!.probeObjects(1)[0].world;
    await g.__ctTest!.drag(from, { x: from.x + delta, y: from.y });
  }, dx);
}

test.describe('Undo dropped by a peer change (ct-thd.3.4)', () => {
  test('A undo after B moved the same card keeps B position and toasts A', async ({
    browser,
  }, testInfo) => {
    const tableId = `undo-mp-${testInfo.testId.replace(/[^a-z0-9]/gi, '-')}-${Date.now()}`;

    const ctxA = await browser.newContext();
    const pageA = await ctxA.newPage();
    await openTable(pageA, `/table/${tableId}?seed=single-card`);

    const ctxB = await browser.newContext();
    const pageB = await ctxB.newPage();
    await openTable(pageB, `/table/${tableId}`);

    const original = await cardX(pageA);
    await expect.poll(() => cardX(pageB)).toBe(original);

    // A drags +200; B sees it, then drags the same card to +400.
    await dragCardBy(pageA, 200);
    await expect.poll(() => cardX(pageB)).toBeGreaterThan(original + 150);
    const afterA = await cardX(pageB);

    await dragCardBy(pageB, 200);
    await expect.poll(() => cardX(pageB)).toBeGreaterThan(afterA + 150);
    const bSpot = await cardX(pageB);
    await expect.poll(() => cardX(pageA)).toBe(bSpot);

    // A undoes: the step is dropped because B changed the same field.
    await pageA.bringToFront();
    await pageA.keyboard.press('ControlOrMeta+z');

    await expect(
      pageA
        .getByRole('status')
        .filter({ hasText: "Can't undo - another player changed that." }),
    ).toBeVisible();
    expect(await cardX(pageA)).toBe(bSpot);
    expect(await cardX(pageB)).toBe(bSpot);

    await ctxA.close();
    await ctxB.close();
  });
});
