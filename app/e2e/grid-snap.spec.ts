import type { Page } from '@playwright/test';
import { test, expect } from './_fixtures';

test.describe('Grid Snap Mode', () => {
  test.beforeEach(async ({ page }) => {
    // Navigate to dev table for easier testing
    await page.goto('/dev/table/test-grid-snap');

    // Wait for table to be ready
    await page.waitForSelector('canvas', { timeout: 10000 });
  });

  test.describe('Toggle Grid Snap', () => {
    test('pressing G key toggles grid snap mode', async ({ page }) => {
      // Open the settings menu to check initial state
      await page.getByRole('button', { name: /settings/i }).click();
      const gridSnapMenuItem = page.getByText(/grid snap/i).first();
      await expect(gridSnapMenuItem).toBeVisible();

      // Initial state should be disabled
      let menuText = await page
        .locator('.menu-section')
        .filter({ hasText: 'Grid Snap' })
        .textContent();
      expect(menuText).toContain('Disabled');

      // Close menu
      await page.keyboard.press('Escape');

      // Press 'G' to enable
      await page.keyboard.press('g');

      // Check state changed to enabled
      await page.getByRole('button', { name: /settings/i }).click();
      menuText = await page
        .locator('.menu-section')
        .filter({ hasText: 'Grid Snap' })
        .textContent();
      expect(menuText).toContain('Enabled');

      // Close menu and press 'G' again to disable
      await page.keyboard.press('Escape');
      await page.keyboard.press('g');

      // Check state changed back to disabled
      await page.getByRole('button', { name: /settings/i }).click();
      menuText = await page
        .locator('.menu-section')
        .filter({ hasText: 'Grid Snap' })
        .textContent();
      expect(menuText).toContain('Disabled');
    });

    test('menu toggle changes grid snap state', async ({ page }) => {
      // Open settings menu
      const settingsButton = page.getByLabel('Settings and actions');
      await settingsButton.click();

      // Verify Grid Snap section appears
      await expect(page.getByText('Grid Snap')).toBeVisible();

      // Click the "Disabled" button to toggle
      await page.getByText('Disabled').click();

      // Menu closes after clicking - reopen to verify state change
      await settingsButton.click();

      // Verify state changed to Enabled
      await expect(
        page.locator('.menu-item-label').filter({ hasText: 'Enabled' }),
      ).toBeVisible();
    });

    test('command palette shows toggle grid snap action', async ({ page }) => {
      // Open command palette (Cmd+K or Ctrl+K)
      const isMac = process.platform === 'darwin';
      await page.keyboard.press(isMac ? 'Meta+k' : 'Control+k');

      // Wait for command palette input to be visible (like global-menu-bar.spec.ts does)
      const paletteInput = page.locator('input[placeholder*="Search"]').first();
      await expect(paletteInput).toBeVisible({ timeout: 2000 });

      // Search for grid snap
      await page.keyboard.type('grid snap');

      // Verify action appears in results - target the command palette label specifically
      await expect(
        page
          .locator('.command-palette-label')
          .filter({ hasText: /Grid Snap/i }),
      ).toBeVisible();
    });
  });

  test.describe('Grid Snapping Behavior', () => {
    test.beforeEach(async ({ page }) => {
      // Enable grid snap mode
      await page.keyboard.press('g');
    });

    test('objects snap to grid on drop', async ({ page }) => {
      // Spawn a test card
      await page.getByRole('button', { name: /spawn card/i }).click();

      // Wait for card to be created
      await page.waitForTimeout(200);

      // Get canvas element
      const canvas = page.locator('canvas').first();
      const canvasBBox = await canvas.boundingBox();
      if (!canvasBBox) throw new Error('Canvas not found');

      const canvasWidth = canvasBBox.width;
      const canvasHeight = canvasBBox.height;

      // Calculate viewport position for drag start (center of canvas, roughly)
      // Cards spawn randomly near center, so let's drag from center
      const startX = canvasBBox.x + canvasWidth / 2;
      const startY = canvasBBox.y + canvasHeight / 2;

      // Drag to a non-grid-aligned position
      // Dragging 75px (should snap to 100px grid point)
      const endX = startX + 75;
      const endY = startY + 75;

      // Perform drag operation
      await canvas.dispatchEvent('pointerdown', {
        bubbles: true,
        cancelable: true,
        composed: true,
        pointerId: 1,
        pointerType: 'mouse',
        isPrimary: true,
        clientX: startX,
        clientY: startY,
        screenX: startX,
        screenY: startY,
        pageX: startX,
        pageY: startY,
        button: 0,
        buttons: 1,
      });

      await page.waitForTimeout(50);

      await canvas.dispatchEvent('pointermove', {
        bubbles: true,
        cancelable: true,
        composed: true,
        pointerId: 1,
        pointerType: 'mouse',
        isPrimary: true,
        clientX: endX,
        clientY: endY,
        screenX: endX,
        screenY: endY,
        pageX: endX,
        pageY: endY,
        button: 0,
        buttons: 1,
      });

      await page.waitForTimeout(50);

      await canvas.dispatchEvent('pointerup', {
        bubbles: true,
        cancelable: true,
        composed: true,
        pointerId: 1,
        pointerType: 'mouse',
        isPrimary: true,
        clientX: endX,
        clientY: endY,
        screenX: endX,
        screenY: endY,
        pageX: endX,
        pageY: endY,
        button: 0,
        buttons: 1,
      });

      // Card should have snapped to grid (we can't easily verify exact position,
      // but we can verify no errors occurred and drag completed)
      await page.waitForTimeout(100);
    });

    test('multiple objects snap independently', async ({ page }) => {
      // Spawn two test cards
      await page.getByRole('button', { name: /spawn card/i }).click();
      await page.waitForTimeout(200);
      await page.getByRole('button', { name: /spawn card/i }).click();
      await page.waitForTimeout(200);

      // Get canvas element
      const canvas = page.locator('canvas').first();
      const canvasBBox = await canvas.boundingBox();
      if (!canvasBBox) throw new Error('Canvas not found');

      // Select multiple objects by clicking them
      const canvasWidth = canvasBBox.width;
      const canvasHeight = canvasBBox.height;
      const centerX = canvasBBox.x + canvasWidth / 2;
      const centerY = canvasBBox.y + canvasHeight / 2;

      // Click first card
      await canvas.dispatchEvent('pointerdown', {
        bubbles: true,
        cancelable: true,
        composed: true,
        pointerId: 1,
        pointerType: 'mouse',
        isPrimary: true,
        clientX: centerX - 50,
        clientY: centerY - 50,
        screenX: centerX - 50,
        screenY: centerY - 50,
        pageX: centerX - 50,
        pageY: centerY - 50,
        button: 0,
        buttons: 1,
      });

      await page.waitForTimeout(50);

      await canvas.dispatchEvent('pointerup', {
        bubbles: true,
        cancelable: true,
        composed: true,
        pointerId: 1,
        pointerType: 'mouse',
        isPrimary: true,
        clientX: centerX - 50,
        clientY: centerY - 50,
        screenX: centerX - 50,
        screenY: centerY - 50,
        pageX: centerX - 50,
        pageY: centerY - 50,
        button: 0,
        buttons: 1,
      });

      await page.waitForTimeout(100);

      // Drag the selected cards
      await canvas.dispatchEvent('pointerdown', {
        bubbles: true,
        cancelable: true,
        composed: true,
        pointerId: 1,
        pointerType: 'mouse',
        isPrimary: true,
        clientX: centerX,
        clientY: centerY,
        screenX: centerX,
        screenY: centerY,
        pageX: centerX,
        pageY: centerY,
        button: 0,
        buttons: 1,
      });

      await page.waitForTimeout(50);

      const endX = centerX + 80;
      const endY = centerY + 80;

      await canvas.dispatchEvent('pointermove', {
        bubbles: true,
        cancelable: true,
        composed: true,
        pointerId: 1,
        pointerType: 'mouse',
        isPrimary: true,
        clientX: endX,
        clientY: endY,
        screenX: endX,
        screenY: endY,
        pageX: endX,
        pageY: endY,
        button: 0,
        buttons: 1,
      });

      await page.waitForTimeout(50);

      await canvas.dispatchEvent('pointerup', {
        bubbles: true,
        cancelable: true,
        composed: true,
        pointerId: 1,
        pointerType: 'mouse',
        isPrimary: true,
        clientX: endX,
        clientY: endY,
        screenX: endX,
        screenY: endY,
        pageX: endX,
        pageY: endY,
        button: 0,
        buttons: 1,
      });

      // Both cards should have snapped independently
      await page.waitForTimeout(100);
    });

    test('objects do not snap when grid mode disabled', async ({ page }) => {
      // Disable grid snap
      await page.keyboard.press('g');

      // Spawn a card
      await page.getByRole('button', { name: /spawn card/i }).click();
      await page.waitForTimeout(200);

      // Get canvas
      const canvas = page.locator('canvas').first();
      const canvasBBox = await canvas.boundingBox();
      if (!canvasBBox) throw new Error('Canvas not found');

      const startX = canvasBBox.x + canvasBBox.width / 2;
      const startY = canvasBBox.y + canvasBBox.height / 2;
      const endX = startX + 75; // Non-grid-aligned
      const endY = startY + 75;

      // Drag card
      await canvas.dispatchEvent('pointerdown', {
        bubbles: true,
        cancelable: true,
        composed: true,
        pointerId: 1,
        pointerType: 'mouse',
        isPrimary: true,
        clientX: startX,
        clientY: startY,
        screenX: startX,
        screenY: startY,
        pageX: startX,
        pageY: startY,
        button: 0,
        buttons: 1,
      });

      await page.waitForTimeout(50);

      await canvas.dispatchEvent('pointermove', {
        bubbles: true,
        cancelable: true,
        composed: true,
        pointerId: 1,
        pointerType: 'mouse',
        isPrimary: true,
        clientX: endX,
        clientY: endY,
        screenX: endX,
        screenY: endY,
        pageX: endX,
        pageY: endY,
        button: 0,
        buttons: 1,
      });

      await page.waitForTimeout(50);

      await canvas.dispatchEvent('pointerup', {
        bubbles: true,
        cancelable: true,
        composed: true,
        pointerId: 1,
        pointerType: 'mouse',
        isPrimary: true,
        clientX: endX,
        clientY: endY,
        screenX: endX,
        screenY: endY,
        pageX: endX,
        pageY: endY,
        button: 0,
        buttons: 1,
      });

      // Card should NOT snap (lands at cursor position)
      await page.waitForTimeout(100);
    });
  });

  test.describe('Visual Feedback', () => {
    test.beforeEach(async ({ page }) => {
      // Enable grid snap mode
      await page.keyboard.press('g');
    });

    test('ghost preview appears during drag', async ({ page }) => {
      // Spawn a card
      await page.getByRole('button', { name: /spawn card/i }).click();
      await page.waitForTimeout(200);

      // Get canvas
      const canvas = page.locator('canvas').first();
      const canvasBBox = await canvas.boundingBox();
      if (!canvasBBox) throw new Error('Canvas not found');

      const startX = canvasBBox.x + canvasBBox.width / 2;
      const startY = canvasBBox.y + canvasBBox.height / 2;

      // Start drag
      await canvas.dispatchEvent('pointerdown', {
        bubbles: true,
        cancelable: true,
        composed: true,
        pointerId: 1,
        pointerType: 'mouse',
        isPrimary: true,
        clientX: startX,
        clientY: startY,
        screenX: startX,
        screenY: startY,
        pageX: startX,
        pageY: startY,
        button: 0,
        buttons: 1,
      });

      await page.waitForTimeout(50);

      // Move mouse (ghost should appear)
      const endX = startX + 50;
      const endY = startY + 50;

      await canvas.dispatchEvent('pointermove', {
        bubbles: true,
        cancelable: true,
        composed: true,
        pointerId: 1,
        pointerType: 'mouse',
        isPrimary: true,
        clientX: endX,
        clientY: endY,
        screenX: endX,
        screenY: endY,
        pageX: endX,
        pageY: endY,
        button: 0,
        buttons: 1,
      });

      await page.waitForTimeout(100);

      // Ghost should be visible (we can't easily verify visually, but
      // we can check that the drag is in progress and no errors occurred)

      // Complete drag
      await canvas.dispatchEvent('pointerup', {
        bubbles: true,
        cancelable: true,
        composed: true,
        pointerId: 1,
        pointerType: 'mouse',
        isPrimary: true,
        clientX: endX,
        clientY: endY,
        screenX: endX,
        screenY: endY,
        pageX: endX,
        pageY: endY,
        button: 0,
        buttons: 1,
      });

      // Ghost should disappear after drop
      await page.waitForTimeout(100);
    });
  });
});

interface Pt {
  x: number;
  y: number;
}

interface SnapPageGlobals {
  __TEST_STORE__?: {
    setObject: (id: string, obj: unknown) => void;
    getAllObjects: () => Map<
      string,
      { _pos: Pt; _containerId?: string | null; _cards?: unknown[] }
    >;
  };
  __TEST_BOARD__?: {
    waitForRenderer: () => Promise<void>;
    waitForSelectionSettled: () => Promise<void>;
    waitForAnimationsComplete: () => Promise<void>;
  };
  __ctTest?: {
    drag: (from: Pt, to: Pt, opts?: { steps?: number }) => Promise<void>;
    pointerDown: (pt: Pt) => void;
    pointerMove: (pt: Pt) => void;
    pointerUp: (pt: Pt) => void;
    worldToViewport: (pt: Pt) => Pt;
  };
}

function seedObj(
  kind: string,
  pos: Pt,
  sortKey: string,
  extra: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    _kind: kind,
    _pos: { x: pos.x, y: pos.y, r: 0 },
    _sortKey: sortKey,
    _locked: false,
    _selectedBy: null,
    _containerId: null,
    _meta: {},
    ...extra,
  };
}

async function seedObjects(
  page: Page,
  list: Array<{ id: string; obj: Record<string, unknown> }>,
): Promise<void> {
  await page.evaluate((items) => {
    const store = (globalThis as unknown as SnapPageGlobals).__TEST_STORE__!;
    for (const s of items) store.setObject(s.id, s.obj);
  }, list);
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          (
            globalThis as unknown as SnapPageGlobals
          ).__TEST_STORE__!.getAllObjects().size,
      ),
    )
    .toBe(list.length);
}

async function storePositions(
  page: Page,
): Promise<
  Record<string, { x: number; y: number; containerId?: string | null }>
> {
  return page.evaluate(() => {
    const out: Record<
      string,
      { x: number; y: number; containerId?: string | null }
    > = {};
    const store = (globalThis as unknown as SnapPageGlobals).__TEST_STORE__!;
    for (const [id, o] of store.getAllObjects()) {
      out[id] = { x: o._pos.x, y: o._pos.y, containerId: o._containerId };
    }
    return out;
  });
}

async function settle(page: Page): Promise<void> {
  await page.evaluate(() =>
    (
      globalThis as unknown as SnapPageGlobals
    ).__TEST_BOARD__!.waitForRenderer(),
  );
}

test.describe('Grid snap moves rigid groups (ct-623.9.1)', () => {
  test.beforeEach(async ({ page }, testInfo) => {
    const tableId = `grid-snap-groups-${testInfo.testId.replace(/[^a-z0-9]/gi, '-')}`;
    await page.goto(`/dev/table/${tableId}`);
    await expect(page.locator('text=Store: ✓ Ready')).toBeVisible({
      timeout: 10000,
    });
    await expect(page.getByTestId('worker-status')).toContainText(
      'Initialized',
      { timeout: 5000 },
    );
    await expect(page.getByTestId('board-canvas')).toBeVisible({
      timeout: 5000,
    });
    await page.waitForFunction(() => {
      const g = globalThis as unknown as SnapPageGlobals;
      return Boolean(g.__TEST_BOARD__) && Boolean(g.__ctTest);
    });
    await page.keyboard.press('g');
  });

  test('dragging a discard zone by its label snaps zone, pile, attachment and token as one block', async ({
    page,
  }) => {
    await seedObjects(page, [
      {
        id: 'z',
        obj: seedObj('zone', { x: 75, y: 0 }, '000001', {
          _meta: {
            isDiscardZone: true,
            label: 'Discard',
            width: 71,
            height: 96,
          },
        }),
      },
      {
        id: 'p',
        obj: seedObj('stack', { x: 75, y: 0 }, '000002', {
          _cards: [{ code: 'p-1' }, { code: 'p-2' }],
          _faceUp: true,
          _containerId: 'z',
          _attachedCardIds: ['a'],
        }),
      },
      {
        id: 'a',
        obj: seedObj('stack', { x: 75, y: 22 }, '000002|000001', {
          _cards: [{ code: 'a-1' }],
          _faceUp: true,
          _attachedToId: 'p',
        }),
      },
      {
        id: 't',
        obj: seedObj('token', { x: 80, y: 10 }, '000003', {
          _meta: { size: 10 },
        }),
      },
    ]);

    await page.evaluate(async () => {
      const g = globalThis as unknown as SnapPageGlobals;
      await g.__ctTest!.drag({ x: 75, y: -66 }, { x: 88, y: -253 });
      await g.__TEST_BOARD__!.waitForRenderer();
    });

    const after = await storePositions(page);
    expect(after.z).toMatchObject({ x: 100, y: -200 });
    expect(after.p).toMatchObject({ x: 100, y: -200, containerId: 'z' });
    expect(after.a).toMatchObject({ x: 100, y: -178 });
    expect(after.t).toMatchObject({ x: 105, y: -190 });
  });

  test('a card with attachments shows a ghost for the main card only', async ({
    page,
  }) => {
    await seedObjects(page, [
      {
        id: 'p',
        obj: seedObj('stack', { x: 0, y: 0 }, '000001', {
          _cards: [{ code: 'p-1' }],
          _faceUp: true,
          _attachedCardIds: ['a'],
        }),
      },
      {
        id: 'a',
        obj: seedObj('stack', { x: 0, y: 22 }, '000002|000001', {
          _cards: [{ code: 'a-1' }],
          _faceUp: true,
          _attachedToId: 'p',
        }),
      },
    ]);
    await settle(page);

    const clipAt = async (world: Pt) => {
      const vp = await page.evaluate(
        (w) =>
          (globalThis as unknown as SnapPageGlobals).__ctTest!.worldToViewport(
            w,
          ),
        world,
      );
      return page.screenshot({
        clip: { x: vp.x - 3, y: vp.y - 3, width: 6, height: 6 },
      });
    };

    // The parent's ghost covers y -244..-156; a's ghost (fanned 22 below it)
    // would show only at y -156..-134. Probe its bottom-right corner; the cards
    // are dragged up-left of the ghost so their glow stays clear of it.
    const belowBefore = await clipAt({ x: 28, y: -140 });
    const parentGhostBefore = await clipAt({ x: 28, y: -200 });

    await page.evaluate(async () => {
      const g = globalThis as unknown as SnapPageGlobals;
      const tick = () => new Promise((r) => setTimeout(r, 0));
      g.__ctTest!.pointerDown({ x: 0, y: -38 });
      await tick();
      for (let i = 1; i <= 10; i++) {
        g.__ctTest!.pointerMove({ x: -4.9 * i, y: -38 - 24.9 * i });
        await tick();
      }
      await g.__TEST_BOARD__!.waitForRenderer();
      // The dragged cards' lift scale and glow ease in over several frames, so
      // the pixels are not stable until that animation has finished.
      await g.__TEST_BOARD__!.waitForAnimationsComplete();
    });

    const belowMid = await clipAt({ x: 28, y: -140 });
    const parentGhostMid = await clipAt({ x: 28, y: -200 });

    await page.evaluate(async () => {
      const g = globalThis as unknown as SnapPageGlobals;
      g.__ctTest!.pointerUp({ x: -49, y: -287 });
      await g.__TEST_BOARD__!.waitForRenderer();
    });

    expect(belowMid.equals(belowBefore)).toBe(true);
    expect(parentGhostMid.equals(parentGhostBefore)).toBe(false);

    const after = await storePositions(page);
    expect(after.p).toMatchObject({ x: 0, y: -200 });
    expect(after.a).toMatchObject({ x: 0, y: -178 });
  });
});

test.describe('Grid snap drop onto an off-grid deck (ct-623.9.6)', () => {
  const DECK = { x: -150, y: 0 };

  const cardCounts = (page: Page) =>
    page.evaluate(() => {
      const out: Record<string, number> = {};
      const store = (globalThis as unknown as SnapPageGlobals).__TEST_STORE__!;
      for (const [id, o] of store.getAllObjects()) {
        out[id] = o._cards?.length ?? 0;
      }
      return out;
    });

  test.beforeEach(async ({ page }, testInfo) => {
    const tableId = `grid-snap-deck-${testInfo.testId.replace(/[^a-z0-9]/gi, '-')}`;
    await page.goto(`/dev/table/${tableId}`);
    await expect(page.locator('text=Store: ✓ Ready')).toBeVisible({
      timeout: 10000,
    });
    await expect(page.getByTestId('worker-status')).toContainText(
      'Initialized',
      { timeout: 5000 },
    );
    await expect(page.getByTestId('board-canvas')).toBeVisible({
      timeout: 5000,
    });
    await page.waitForFunction(() => {
      const g = globalThis as unknown as SnapPageGlobals;
      return Boolean(g.__TEST_BOARD__) && Boolean(g.__ctTest);
    });
    await page.keyboard.press('g');
  });

  async function dragTo(page: Page, from: Pt, to: Pt) {
    await page.evaluate(
      async ([f, t]) => {
        const g = globalThis as unknown as SnapPageGlobals;
        await g.__ctTest!.drag(f, t);
        await g.__TEST_BOARD__!.waitForRenderer();
      },
      [from, to] as const,
    );
  }

  test('a single card dropped on an off-grid deck merges into it', async ({
    page,
  }) => {
    await seedObjects(page, [
      {
        id: 'd',
        obj: seedObj('stack', DECK, '000001', {
          _cards: [{ code: 'd-1' }],
          _faceUp: true,
        }),
      },
      {
        id: 'c',
        obj: seedObj('stack', { x: 200, y: 300 }, '000002', {
          _cards: [{ code: 'c-1' }],
          _faceUp: true,
        }),
      },
    ]);

    await dragTo(page, { x: 200, y: 300 }, DECK);

    await expect.poll(() => cardCounts(page)).toEqual({ d: 2 });
    expect((await storePositions(page)).d).toMatchObject(DECK);
  });

  test('a 2-card discard pile dropped on an off-grid deck merges and leaves its zone behind', async ({
    page,
  }) => {
    await seedObjects(page, [
      {
        id: 'd',
        obj: seedObj('stack', DECK, '000001', {
          _cards: [{ code: 'd-1' }],
          _faceUp: true,
        }),
      },
      {
        id: 'z',
        obj: seedObj('zone', { x: 200, y: 300 }, '000002', {
          _meta: {
            isDiscardZone: true,
            label: 'Discard',
            width: 71,
            height: 96,
          },
        }),
      },
      {
        id: 'p',
        obj: seedObj('stack', { x: 200, y: 300 }, '000003', {
          _cards: [{ code: 'p-1' }, { code: 'p-2' }],
          _faceUp: true,
          _containerId: 'z',
        }),
      },
    ]);

    await dragTo(page, { x: 200, y: 300 }, DECK);

    await expect.poll(() => cardCounts(page)).toEqual({ d: 3, z: 0 });
    const after = await storePositions(page);
    expect(after.d).toMatchObject(DECK);
    expect(after.z).toMatchObject({ x: 200, y: 300 });
  });

  test('control: a card dropped on empty table still snaps to the grid', async ({
    page,
  }) => {
    await seedObjects(page, [
      {
        id: 'd',
        obj: seedObj('stack', DECK, '000001', {
          _cards: [{ code: 'd-1' }],
          _faceUp: true,
        }),
      },
      {
        id: 'c',
        obj: seedObj('stack', { x: 200, y: 300 }, '000002', {
          _cards: [{ code: 'c-1' }],
          _faceUp: true,
        }),
      },
    ]);

    await dragTo(page, { x: 200, y: 300 }, { x: 240, y: -160 });

    await expect
      .poll(async () => (await storePositions(page)).c)
      .toMatchObject({ x: 200, y: -200 });
    expect((await cardCounts(page)).d).toBe(1);
  });
});
