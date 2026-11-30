import type { StackObject } from '@cardtable2/shared';
import { ObjectKind, DRAG_SENTINEL_KEY } from '@cardtable2/shared';
import type { Container } from 'pixi.js';
import type { SceneManager } from '../SceneManager';
import type { SelectionManager } from './SelectionManager';
import { sendToBack, placeBySortKey } from '../drawOrder';
import { isDiscardZone, getZoneBox } from '../objects/zone/utils';

/**
 * Drag state for multi-object dragging.
 */
interface DragState {
  draggedObjectId: string;
  dragStartWorldX: number;
  dragStartWorldY: number;
  draggedObjectsStartPositions: Map<string, { x: number; y: number }>;
  currentDragGestureId: string | null;
}

/**
 * DragManager - Handles object dragging logic.
 *
 * Manages:
 * - Single object dragging
 * - Multi-object dragging (all selected objects move together)
 * - Drag start detection (after exceeding slop threshold)
 * - Z-order management (dragged objects move to top)
 * - Spatial index updates (deferred until drag ends for performance)
 * - Drag awareness for multiplayer (gesture IDs)
 *
 * Extracted from RendererCore (Phase 1 - Hybrid Architecture Refactor).
 */
export class DragManager {
  private isObjectDragging = false;
  private isPhantomDragging = false;
  private dragState: DragState | null = null;
  private isUnstackDrag = false; // Track if this is an unstack operation
  private waitingForUnstackSource: string | null = null; // Source stack ID when waiting for unstack response
  private unstackTimeoutId: NodeJS.Timeout | null = null; // Timeout for unstack operations
  // Pre-drag x/y of objects dropped at a new position, until the store shows another position
  private dropHolds = new Map<string, { x: number; y: number }>();
  // Ids that joined the drag only because a discard pile pulled its zone, with
  // the sort key they had before the drag (restored if the drop merges the pile)
  private pileCarried = new Map<string, string>();

  /**
   * Check if currently dragging an object.
   */
  isDragging(): boolean {
    return this.isObjectDragging || this.isPhantomDragging;
  }

  setPhantomDragActive(active: boolean): void {
    this.isPhantomDragging = active;
  }

  /**
   * Get the currently dragged object ID.
   */
  getDraggedObjectId(): string | null {
    return this.dragState?.draggedObjectId || null;
  }

  /**
   * Get the current drag gesture ID (for multiplayer awareness).
   */
  getDragGestureId(): string | null {
    return this.dragState?.currentDragGestureId || null;
  }

  /**
   * Get all dragged object IDs (primary + secondaries).
   */
  getDraggedObjectIds(): string[] {
    if (!this.dragState) return [];
    return Array.from(this.dragState.draggedObjectsStartPositions.keys());
  }

  /**
   * Ids dragged only because a 2+ card discard pile pulled its zone (the zone,
   * what rests in it, and cards attached to those). Empty otherwise.
   */
  getPileCarriedIds(): ReadonlySet<string> {
    return new Set(this.pileCarried.keys());
  }

  /**
   * Put every pile-carried object back at its drag-start position, sort key and
   * visual, and take it out of the drag. Used when the pile merges into a stack
   * on drop: only the pile goes, the zone and its contents stay where they were.
   */
  revertPileCarried(
    sceneManager: SceneManager,
    objectVisuals: Map<string, Container>,
  ): void {
    if (!this.dragState) return;
    const reverted: string[] = [];
    for (const [id, sortKey] of this.pileCarried) {
      const startPos = this.dragState.draggedObjectsStartPositions.get(id);
      const obj = sceneManager.getObject(id);
      if (!startPos || !obj) continue;
      obj._pos.x = startPos.x;
      obj._pos.y = startPos.y;
      obj._sortKey = sortKey;
      const visual = objectVisuals.get(id);
      if (visual) {
        visual.x = startPos.x;
        visual.y = startPos.y;
      }
      sceneManager.updateObject(id, obj);
      this.dragState.draggedObjectsStartPositions.delete(id);
      reverted.push(id);
    }
    this.pileCarried.clear();
    this.restoreDrawOrder(reverted, sceneManager, objectVisuals);
  }

  /**
   * Drag start raised the reverted visuals to the top of the container and no
   * store write follows to undo it, so put them back: zones at the back, the
   * rest above the highest sibling with a lower sort key.
   */
  private restoreDrawOrder(
    ids: string[],
    sceneManager: SceneManager,
    objectVisuals: Map<string, Container>,
  ): void {
    const dragged = this.dragState?.draggedObjectsStartPositions;
    const keyByVisual = new Map<Container, string>();
    for (const [id, visual] of objectVisuals) {
      const obj = sceneManager.getObject(id);
      if (!obj || obj._kind === ObjectKind.Zone || dragged?.has(id)) continue;
      keyByVisual.set(visual, obj._sortKey);
    }
    const sortKeyOf = (sibling: Container) => keyByVisual.get(sibling) ?? null;

    const revertedObjs = ids.flatMap((id) => {
      const obj = sceneManager.getObject(id);
      const visual = objectVisuals.get(id);
      return obj && visual ? [{ obj, visual }] : [];
    });
    for (const { obj, visual } of revertedObjs) {
      if (obj._kind === ObjectKind.Zone) sendToBack(visual);
    }
    revertedObjs
      .filter(({ obj }) => obj._kind !== ObjectKind.Zone)
      .sort((a, b) => (a.obj._sortKey < b.obj._sortKey ? -1 : 1))
      .forEach(({ obj, visual }) => {
        placeBySortKey(visual, obj._sortKey, sortKeyOf);
        keyByVisual.set(visual, obj._sortKey);
      });
  }

  /**
   * Prepare for potential object drag (pointer down on object).
   */
  prepareObjectDrag(objectId: string, worldX: number, worldY: number): void {
    this.dragState = {
      draggedObjectId: objectId,
      dragStartWorldX: worldX,
      dragStartWorldY: worldY,
      draggedObjectsStartPositions: new Map(),
      currentDragGestureId: null,
    };
    this.isObjectDragging = false;
    this.isUnstackDrag = false;
  }

  /**
   * Prepare for potential unstack drag (pointer down on unstack handle).
   */
  prepareUnstackDrag(stackId: string, worldX: number, worldY: number): void {
    this.dragState = {
      draggedObjectId: stackId,
      dragStartWorldX: worldX,
      dragStartWorldY: worldY,
      draggedObjectsStartPositions: new Map(),
      currentDragGestureId: null,
    };
    this.isObjectDragging = false;
    this.isUnstackDrag = true;
  }

  /**
   * Check if this is an unstack drag operation.
   */
  isUnstackDragActive(): boolean {
    return this.isUnstackDrag;
  }

  /**
   * Mark that we're waiting for a new stack to be created from an unstack operation.
   * Sets a 2-second timeout to prevent indefinite waiting.
   * @param sourceStackId - The ID of the source stack that was unstacked
   * @param onTimeout - Callback to invoke if the timeout expires
   */
  setWaitingForUnstackResponse(
    sourceStackId: string,
    onTimeout: () => void,
  ): void {
    this.waitingForUnstackSource = sourceStackId;

    // Clear any existing timeout
    if (this.unstackTimeoutId !== null) {
      clearTimeout(this.unstackTimeoutId);
    }

    // Set a 2-second timeout for the unstack operation
    this.unstackTimeoutId = setTimeout(() => {
      if (this.waitingForUnstackSource === sourceStackId) {
        console.error('[DragManager] Unstack operation timed out', {
          stackId: sourceStackId,
          timeoutMs: 2000,
        });
        this.clearUnstackWaiting();
        onTimeout();
      }
    }, 2000);
  }

  /**
   * Check if we're waiting for an unstack response and if this is the source stack.
   * @param stackId - Stack ID to check
   * @returns True if we're waiting for an unstack from this source
   */
  isWaitingForUnstackFrom(stackId: string): boolean {
    return this.waitingForUnstackSource === stackId;
  }

  /**
   * Get the source stack ID we're waiting for unstack from (if any).
   */
  getUnstackSourceId(): string | null {
    return this.waitingForUnstackSource;
  }

  /**
   * Clear waiting-for-unstack state and cancel any pending timeout.
   */
  clearUnstackWaiting(): void {
    this.waitingForUnstackSource = null;

    // Clear the timeout if it exists
    if (this.unstackTimeoutId !== null) {
      clearTimeout(this.unstackTimeoutId);
      this.unstackTimeoutId = null;
    }
  }

  /**
   * Start object dragging (after exceeding slop threshold).
   * Determines which objects to drag based on selection state.
   *
   * @returns Array of object IDs that will be dragged
   */
  startObjectDrag(
    sceneManager: SceneManager,
    selectionManager: SelectionManager,
    modifiers?: { metaKey?: boolean; ctrlKey?: boolean },
  ): string[] {
    if (!this.dragState) return [];

    this.isObjectDragging = true;

    // Generate unique gesture ID for drag awareness (M5-T1)
    this.dragState.currentDragGestureId = `drag-${Date.now()}-${Math.random().toString(36).slice(2, 11)}`;

    // Determine which objects to drag
    const objectsToDrag = new Set<string>();
    const isDraggedObjectSelected = selectionManager.isSelected(
      this.dragState.draggedObjectId,
    );
    const isMultiSelectModifier = modifiers?.metaKey || modifiers?.ctrlKey;

    if (isDraggedObjectSelected) {
      // Dragging a selected object - drag all selected objects
      for (const id of selectionManager.getSelectedIds()) {
        objectsToDrag.add(id);
      }
    } else {
      // Dragging an unselected object
      if (isMultiSelectModifier) {
        // With modifier: add to selection and drag all
        for (const id of selectionManager.getSelectedIds()) {
          objectsToDrag.add(id);
        }
        objectsToDrag.add(this.dragState.draggedObjectId);
      } else {
        // Without modifier: drag only this object
        objectsToDrag.add(this.dragState.draggedObjectId);
      }
    }

    // A discard pile of 2+ cards pulls its zone along (a lone card drags out
    // alone). The zone expansion below then carries everything else resting in it.
    const actorId = selectionManager.getActorId();
    this.pileCarried.clear();
    const beforePilePull = new Set(objectsToDrag);
    let pilePulledZone = false;
    for (const id of [...objectsToDrag]) {
      const pile = sceneManager.getObject(id);
      if (pile?._kind !== ObjectKind.Stack || !pile._containerId) continue;
      if (pile._locked) continue;
      if ((pile as StackObject)._cards.length < 2) continue;
      const zone = sceneManager.getObject(pile._containerId);
      if (zone?._kind !== ObjectKind.Zone || !isDiscardZone(zone)) continue;
      // A locked zone stays put; the pile then drags out alone.
      if (zone._locked) continue;
      if (zone._selectedBy && zone._selectedBy !== actorId) continue;
      objectsToDrag.add(pile._containerId);
      pilePulledZone = true;
    }

    // Dragging a zone carries what rests in it (and zones nested in it).
    // Attached children are skipped here: they arrive via the expansion below.
    // A locked zone carries nothing.
    const zoneWorklist = [...objectsToDrag].filter((id) => {
      const obj = sceneManager.getObject(id);
      return obj?._kind === ObjectKind.Zone && !obj._locked;
    });
    const gathered = new Set<string>();
    for (let i = 0; i < zoneWorklist.length; i++) {
      const zone = sceneManager.getObject(zoneWorklist[i]);
      if (!zone) continue;
      const box = getZoneBox(zone);
      for (const [id, candidate] of sceneManager.getAllObjects()) {
        if (objectsToDrag.has(id)) continue;
        if (
          candidate._kind === ObjectKind.Stack &&
          (candidate as StackObject)._attachedToId
        ) {
          continue;
        }
        if (candidate._selectedBy && candidate._selectedBy !== actorId) {
          continue;
        }
        if (candidate._kind === ObjectKind.Zone) {
          const inner = getZoneBox(candidate);
          if (
            inner.left < box.left ||
            inner.right > box.right ||
            inner.top < box.top ||
            inner.bottom > box.bottom
          ) {
            continue;
          }
          if (!candidate._locked) zoneWorklist.push(id);
        } else if (
          candidate._pos.x < box.left ||
          candidate._pos.x > box.right ||
          candidate._pos.y < box.top ||
          candidate._pos.y > box.bottom
        ) {
          continue;
        }
        objectsToDrag.add(id);
        gathered.add(id);
      }
    }

    // A locked zone keeps its contents: anything gathered whose position (or,
    // for a zone, whose box) lies inside a gathered locked zone stays with it.
    // Explicitly selected objects are never in `gathered`, so they still drag.
    const lockedBoxes = [...gathered]
      .map((id) => sceneManager.getObject(id))
      .filter((obj) => obj?._kind === ObjectKind.Zone && obj._locked)
      .map((zone) => getZoneBox(zone!));
    for (const id of gathered) {
      const obj = sceneManager.getObject(id);
      if (!obj) continue;
      const box = obj._kind === ObjectKind.Zone ? getZoneBox(obj) : undefined;
      const keptByLockedZone = lockedBoxes.some((locked) =>
        box
          ? box.left >= locked.left &&
            box.right <= locked.right &&
            box.top >= locked.top &&
            box.bottom <= locked.bottom
          : obj._pos.x >= locked.left &&
            obj._pos.x <= locked.right &&
            obj._pos.y >= locked.top &&
            obj._pos.y <= locked.bottom,
      );
      if (keptByLockedZone) objectsToDrag.delete(id);
    }

    // Locked objects stay put. An attached child rides with its unlocked
    // parent (moveObjects repositions it anyway), so it keeps its place.
    const lockedToDrop = [...objectsToDrag].filter((id) => {
      const obj = sceneManager.getObject(id);
      if (!obj?._locked) return false;
      const parentId =
        obj._kind === ObjectKind.Stack
          ? (obj as StackObject)._attachedToId
          : undefined;
      if (!parentId || !objectsToDrag.has(parentId)) return true;
      return !!sceneManager.getObject(parentId)?._locked;
    });
    for (const id of lockedToDrop) {
      objectsToDrag.delete(id);
    }

    // Include attached cards as secondaries when dragging a parent
    // This ensures attached cards move with their parent during drag
    const attachedToInclude: string[] = [];
    for (const objectId of objectsToDrag) {
      const obj = sceneManager.getObject(objectId);
      if (obj && obj._kind === ObjectKind.Stack) {
        const stackObj = obj as StackObject;
        if (stackObj._attachedCardIds && stackObj._attachedCardIds.length > 0) {
          for (const attachedId of stackObj._attachedCardIds) {
            if (!objectsToDrag.has(attachedId)) {
              attachedToInclude.push(attachedId);
            }
          }
        }
      }
    }
    for (const id of attachedToInclude) {
      objectsToDrag.add(id);
    }

    if (pilePulledZone) {
      const carried = new Set(
        [...objectsToDrag].filter((id) => !beforePilePull.has(id)),
      );
      for (const id of attachedToInclude) {
        const parentId = (sceneManager.getObject(id) as StackObject | undefined)
          ?._attachedToId;
        if (parentId && carried.has(parentId)) carried.add(id);
      }
      for (const id of carried) {
        const obj = sceneManager.getObject(id);
        if (obj) this.pileCarried.set(id, obj._sortKey);
      }
    }

    // Save initial positions of all objects to drag
    this.dragState.draggedObjectsStartPositions.clear();
    for (const objectId of objectsToDrag) {
      const obj = sceneManager.getObject(objectId);
      if (obj) {
        this.dragState.draggedObjectsStartPositions.set(objectId, {
          x: obj._pos.x,
          y: obj._pos.y,
        });
      }
    }

    // Update z-order for all dragged objects
    this.updateDraggedObjectsZOrder(sceneManager, objectsToDrag);

    // Remove dragged objects from spatial index so stale bboxes don't block
    // hit-tests on objects underneath. Re-added in endObjectDrag via updateObject().
    sceneManager.removeSpatialEntries(objectsToDrag);

    return Array.from(objectsToDrag);
  }

  /**
   * Update positions of all dragged objects.
   */
  updateDragPositions(
    worldX: number,
    worldY: number,
    sceneManager: SceneManager,
    objectVisuals: Map<string, Container>,
  ): void {
    if (!this.dragState || !this.isObjectDragging) return;

    // Calculate drag delta from the primary dragged object's start position
    const deltaX = worldX - this.dragState.dragStartWorldX;
    const deltaY = worldY - this.dragState.dragStartWorldY;

    // Update all dragged objects' positions based on delta
    for (const objectId of this.dragState.draggedObjectsStartPositions.keys()) {
      const startPos =
        this.dragState.draggedObjectsStartPositions.get(objectId);
      const obj = sceneManager.getObject(objectId);

      if (startPos && obj) {
        // Update object position in memory (relative to start position)
        obj._pos.x = startPos.x + deltaX;
        obj._pos.y = startPos.y + deltaY;

        // Update visual position immediately for smooth rendering
        const visual = objectVisuals.get(objectId);
        if (visual) {
          visual.x = obj._pos.x;
          visual.y = obj._pos.y;
        }
      }
    }
  }

  /**
   * Get drag state update for multiplayer awareness.
   */
  getDragStateUpdate(sceneManager: SceneManager): {
    gid: string;
    primaryId: string;
    pos: { x: number; y: number; r: number };
    secondaryOffsets?: Record<string, { dx: number; dy: number; dr: number }>;
  } | null {
    if (
      !this.dragState ||
      !this.isObjectDragging ||
      !this.dragState.currentDragGestureId
    ) {
      return null;
    }

    const primaryObj = sceneManager.getObject(this.dragState.draggedObjectId);
    if (!primaryObj) return null;

    // Calculate relative offsets for secondary objects (if dragging multiple)
    const secondaryOffsets: Record<
      string,
      { dx: number; dy: number; dr: number }
    > = {};
    let hasSecondary = false;

    for (const [id] of this.dragState.draggedObjectsStartPositions) {
      if (id !== this.dragState.draggedObjectId) {
        const secondaryObj = sceneManager.getObject(id);
        if (secondaryObj) {
          secondaryOffsets[id] = {
            dx: secondaryObj._pos.x - primaryObj._pos.x,
            dy: secondaryObj._pos.y - primaryObj._pos.y,
            dr: secondaryObj._pos.r - primaryObj._pos.r,
          };
          hasSecondary = true;
        }
      }
    }

    return {
      gid: this.dragState.currentDragGestureId,
      primaryId: this.dragState.draggedObjectId,
      pos: {
        x: primaryObj._pos.x,
        y: primaryObj._pos.y,
        r: primaryObj._pos.r,
      },
      secondaryOffsets: hasSecondary ? secondaryOffsets : undefined,
    };
  }

  /**
   * End object dragging and finalize positions.
   * @returns Position updates for all dragged objects
   */
  endObjectDrag(
    sceneManager: SceneManager,
  ): Array<{ id: string; pos: { x: number; y: number; r: number } }> {
    if (!this.dragState || !this.isObjectDragging) return [];

    const positionUpdates: Array<{
      id: string;
      pos: { x: number; y: number; r: number };
    }> = [];

    // Update SceneManager spatial index for all dragged cards now that drag is complete
    // (deferred from pointer move for performance)
    for (const [objectId, startPos] of this.dragState
      .draggedObjectsStartPositions) {
      const obj = sceneManager.getObject(objectId);
      if (obj) {
        sceneManager.updateObject(objectId, obj);
        positionUpdates.push({ id: objectId, pos: obj._pos });
        if (obj._pos.x !== startPos.x || obj._pos.y !== startPos.y) {
          this.dropHolds.set(objectId, startPos);
        } else {
          this.dropHolds.delete(objectId);
        }
      }
    }

    // Clear drag state
    this.isObjectDragging = false;
    this.isUnstackDrag = false;
    this.dragState = null;
    this.pileCarried.clear();

    return positionUpdates;
  }

  /**
   * True while a dropped object still receives the position it had before the
   * drag (an update produced before the main thread applied the move). Any
   * other position ends the hold.
   */
  isPreMoveLeftover(id: string, x: number, y: number): boolean {
    const hold = this.dropHolds.get(id);
    if (!hold) return false;
    if (hold.x === x && hold.y === y) return true;
    this.dropHolds.delete(id);
    return false;
  }

  clearDropHolds(): void {
    this.dropHolds.clear();
  }

  /**
   * Full reset of ALL DragManager state.
   * Called on scene clear, object removal, or gesture abort.
   */
  resetAll(): void {
    this.resetDragPrep();
    this.clearDropHolds();
    this.clearUnstackWaiting();
  }

  /**
   * Update z-order for all dragged objects (move to top).
   */
  private updateDraggedObjectsZOrder(
    _sceneManager: SceneManager,
    objectsToDrag: Set<string>,
  ): void {
    // Use DRAG_SENTINEL_KEY as base key — guaranteed above all normal objects.
    // moveObjects assigns proper keys on drag end, so this is temporary.
    const dragBaseKey = DRAG_SENTINEL_KEY;

    for (const objectId of objectsToDrag) {
      const obj = _sceneManager.getObject(objectId);
      if (!obj) continue;

      // Preserve attachment sub-key structure: replace the base prefix, keep sub-keys
      const segments = obj._sortKey.split('|');
      if (segments.length > 1) {
        obj._sortKey = [dragBaseKey, ...segments.slice(1)].join('|');
      } else {
        obj._sortKey = dragBaseKey;
      }
    }
  }

  /**
   * Reset drag preparation state only.
   * Called when drag prep needs to be abandoned but async operations continue.
   * Example: After sending unstack-card, clear prep for source stack.
   *
   * Does NOT clear waitingForUnstackSource — that state must survive
   * between the unstack request and the async objects-added response.
   * Use resetAll() to fully reset including unstack waiting.
   */
  resetDragPrep(): void {
    this.isObjectDragging = false;
    this.isPhantomDragging = false;
    this.dragState = null;
    this.isUnstackDrag = false;
    this.pileCarried.clear();
  }
}
