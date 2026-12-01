/**
 * E2E coverage for dismissing the board context menu with Escape (ct-623.7.6).
 *
 * The menu opens from a canvas right-click, so keyboard focus is not inside it
 * and Headless UI's own Escape handling never fires. Only a browser run shows
 * the key reaching the menu.
 *
 * Strategy:
 * - `/table/:id` route (the context menu does not exist on `/dev/table`).
 * - A deck is seeded through `__TEST_STORE__` and right-clicked with the real
 *   mouse; Escape and L are real key presses.
 * - The lock result is read back from the store.
 */

import type { Page } from '@playwright/test';
import { test, expect } from './_fixtures';

const DECK_ID = 'e2e-escape-deck';
const DECK_POS = { x: 0, y: -150 };

interface StoreObject {
  _locked: boolean;
}

interface PageGlobals {
  __TEST_STORE__?: {
    setObject: (id: string, obj: unknown) => void;
    getAllObjects: () => Map<string, StoreObject>;
  };
  __ctTest?: {
    worldToViewport: (pt: { x: number; y: number }) => {
      x: number;
      y: number;
    };
  };
}

const openMenu = (page: Page) => page.locator('.context-menu').first();
const peekRow = (page: Page) =>
  page.getByTestId('context-menu-item-peek-stack');
const peekSubmenuItem = (page: Page) =>
  page.locator('[data-testid^="context-submenu-item-peek-stack-"]').first();

async function openTable(page: Page, testId: string): Promise<void> {
  await page.goto(`/table/escape-${testId.replace(/[^a-z0-9]/gi, '-')}`);
  const canvas = page.getByTestId('board-canvas');
  await expect(canvas).toBeVisible({ timeout: 10000 });
  await expect(canvas).toHaveAttribute('data-canvas-initialized', 'true', {
    timeout: 10000,
  });
  await page.waitForFunction(
    () => Boolean((globalThis as unknown as PageGlobals).__ctTest),
    { timeout: 10000 },
  );
  await page.evaluate(
    ({ id, pos }) => {
      (globalThis as unknown as PageGlobals).__TEST_STORE__!.setObject(id, {
        _kind: 'stack',
        _pos: { x: pos.x, y: pos.y, r: 0 },
        _sortKey: id,
        _locked: false,
        _selectedBy: null,
        _containerId: null,
        _meta: {},
        _cards: [{ code: '000001' }, { code: '000002' }, { code: '000003' }],
        _faceUp: false,
      });
    },
    { id: DECK_ID, pos: DECK_POS },
  );
}

async function rightClickDeck(page: Page): Promise<void> {
  const pos = await page.evaluate(
    (p) => (globalThis as unknown as PageGlobals).__ctTest!.worldToViewport(p),
    DECK_POS,
  );
  // A just-seeded object may not be hit-testable yet; retry the right-click.
  await expect(async () => {
    await page.mouse.click(pos.x, pos.y, { button: 'right' });
    await expect(openMenu(page)).toBeVisible({ timeout: 1500 });
  }).toPass({ timeout: 10000 });
}

test.describe('Escape closes the context menu', () => {
  test('Escape dismisses the menu and a following L does not act through it', async ({
    page,
  }, testInfo) => {
    await openTable(page, testInfo.testId);
    await rightClickDeck(page);

    await page.keyboard.press('Escape');
    await expect(openMenu(page)).toHaveCount(0);

    // The right-click selected the deck; L now acts as a plain shortcut.
    await page.keyboard.press('l');
    await expect
      .poll(() =>
        page.evaluate(
          (id) =>
            (globalThis as unknown as PageGlobals)
              .__TEST_STORE__!.getAllObjects()
              .get(id)?._locked,
          DECK_ID,
        ),
      )
      .toBe(true);
    await expect(openMenu(page)).toHaveCount(0);
  });

  test('Escape dismisses the menu while the Peek submenu is open', async ({
    page,
  }, testInfo) => {
    await openTable(page, testInfo.testId);
    await rightClickDeck(page);

    await peekRow(page).hover();
    await expect(peekSubmenuItem(page)).toBeVisible();

    await page.keyboard.press('Escape');
    await expect(openMenu(page)).toHaveCount(0);
    await expect(peekSubmenuItem(page)).toHaveCount(0);
  });
});
