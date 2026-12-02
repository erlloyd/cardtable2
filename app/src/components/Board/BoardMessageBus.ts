import { MessageHandlerRegistry } from '../../messaging/MessageHandlerRegistry';
import type {
  AttachmentData,
  RendererToMainMessage,
  TableObject,
} from '@cardtable2/shared';
import type { ViewportState } from '../../utils/viewportPlacement';
import { isValidPosition } from '@cardtable2/shared';
import type { IRendererAdapter } from '../../renderer/IRendererAdapter';
import type { YjsStore } from '../../store/YjsStore';
import { toTableObject } from '../../store/YjsStore';
import {
  moveObjects,
  selectObjects,
  unselectObjects,
  stackObjects,
  unstackCard,
  attachCards,
  detachCard,
  adjustCounter,
  isDiscardPile,
} from '../../store/YjsActions';
import { hasAttachments } from '../../store/attachmentMerge';
import { getSelectedObjectIds } from '../../store/YjsSelectors';
import { resolveEffectiveAttachmentLayout } from '../../store/attachmentLayout';
import { dbg } from '../../dev/dbg';

export interface BoardHandlerContext {
  // Core dependencies
  renderer: IRendererAdapter;
  store: YjsStore;

  // State setters
  setIsReady: (ready: boolean) => void;
  setIsCanvasInitialized: (initialized: boolean) => void;
  setIsSynced: (synced: boolean) => void;
  setDebugCoords: (
    coords: Array<{
      id: string;
      x: number;
      y: number;
      width: number;
      height: number;
    }> | null,
  ) => void;
  setIsCameraActive: (active: boolean) => void;
  setIsWaitingForCoords: (waiting: boolean) => void;
  setAwarenessHz: (hz: number) => void;
  setCursorStyle: (style: 'default' | 'pointer' | 'grab' | 'grabbing') => void;
  setHoveredObject: (
    objectId: string | null,
    isFaceUp: boolean,
    cardScreenWidth?: number,
    cardScreenHeight?: number,
  ) => void;
  showCardPreviewModal: (objectId: string) => void;
  addMessage: (msg: string) => void;
  requestMergeChoice: (ids: string[], targetId: string) => void;

  // Refs
  flushCallbacks: React.RefObject<Array<() => void>>;
  selectionSettledCallbacks: React.RefObject<Array<() => void>>;
  animationStateCallbacks: React.RefObject<
    Array<(isAnimating: boolean) => void>
  >;
  viewportStateCallbacks: React.RefObject<
    Array<(state: ViewportState) => void>
  >;
  // Drag callbacks for hand panel coordination
  onBoardDragStart?: () => void;
  onBoardDragEnd?: () => void;
  onPhantomDragFeedback?: (feedback: {
    worldX: number;
    worldY: number;
    snapPos?: { x: number; y: number };
    stackTargetId?: string;
  }) => void;
}

/**
 * Message bus for handling renderer-to-main messages
 *
 * Replaces the 228-line switch statement in Board component.
 * Routes messages to appropriate handlers using MessageHandlerRegistry.
 */
export class BoardMessageBus {
  private registry = new MessageHandlerRegistry<
    RendererToMainMessage,
    BoardHandlerContext
  >();

  // The renderer's unstack/detach write lands before object-drag-started and the
  // drop after it, so one drag gesture spans several messages. The store's group
  // is depth-counted, so this flag keeps the bus to a single open per gesture.
  private gestureGroupOpen = false;

  constructor() {
    this.registerHandlers();
  }

  private openGestureGroup(ctx: BoardHandlerContext): void {
    if (this.gestureGroupOpen) return;
    this.gestureGroupOpen = true;
    ctx.store.beginUndoGroup();
  }

  private closeGestureGroup(ctx: BoardHandlerContext): void {
    if (!this.gestureGroupOpen) return;
    this.gestureGroupOpen = false;
    ctx.store.endUndoGroup();
  }

  private registerHandlers(): void {
    // Lifecycle
    this.registry.register('ready', (_msg, ctx) => {
      ctx.setIsReady(true);
      ctx.addMessage('Worker is ready');
    });

    this.registry.register('initialized', (_msg, ctx) => {
      ctx.setIsCanvasInitialized(true);
      ctx.addMessage('Canvas initialized');

      // Send initial sync of all objects from store (M3.6-T5)
      // Convert Y.Maps to plain objects for renderer (worker needs serializable data)
      const objectsArray: Array<{ id: string; obj: TableObject }> = [];
      ctx.store.forEachObject((yMap, id) => {
        objectsArray.push({
          id,
          obj: toTableObject(yMap), // Convert Y.Map to plain object
        });
      });

      console.log(
        `[BoardMessageBus] Syncing ${objectsArray.length} objects to renderer`,
      );
      ctx.renderer.sendMessage({
        type: 'sync-objects',
        objects: objectsArray,
      });
      ctx.setIsSynced(true);
    });

    // Object state
    this.registry.register('objects-moved', (msg, ctx) => {
      console.log(`[BoardMessageBus] ${msg.updates.length} object(s) moved`);
      // A drag never changes rotation, but the message carries the renderer's
      // copy of it, which can predate a rotation saved since (e.g. exhaust).
      const updates = msg.updates.map(({ id, pos }) => {
        const storedPos = ctx.store.getObjectYMap(id)?.get('_pos');
        return { id, pos: storedPos ? { ...pos, r: storedPos.r } : pos };
      });
      moveObjects(
        ctx.store,
        updates,
        resolveEffectiveAttachmentLayout(ctx.store),
      );
    });

    this.registry.register('stack-objects', (msg, ctx) => {
      console.log(
        `[BoardMessageBus] Stacking ${msg.ids.length} object(s) onto ${msg.targetId}`,
      );
      try {
        // Dropping onto a discard pile never carries attachments to the pile
        if (isDiscardPile(ctx.store, msg.targetId)) {
          stackObjects(ctx.store, msg.ids, msg.targetId, 'target');
          return;
        }

        const attachmentsOf = (id: string) =>
          ctx.store.getObjectYMap(id)?.get('_meta')?.attachments as
            | AttachmentData
            | undefined;
        if (
          hasAttachments(attachmentsOf(msg.targetId)) &&
          msg.ids.some((id) => hasAttachments(attachmentsOf(id)))
        ) {
          ctx.requestMergeChoice(msg.ids, msg.targetId);
          return;
        }

        // Perform the stack operation (deletes source stacks)
        // Don't manually unselect - the renderer will clean up when objects are removed
        const deletedIds = stackObjects(ctx.store, msg.ids, msg.targetId);
        console.log(
          `[BoardMessageBus] Successfully stacked. Deleted ${deletedIds.length} source stack(s)`,
        );
      } catch (error) {
        console.error(
          '[BoardMessageBus] Stack operation failed - User attempted to merge stacks but operation failed.',
          {
            sourceIds: msg.ids,
            targetId: msg.targetId,
            error:
              error instanceof Error
                ? { message: error.message, stack: error.stack }
                : error,
          },
        );
        // User feedback: Notify about failure
        ctx.addMessage(
          '❌ Failed to merge stacks. Target may have been modified.',
        );
      }
    });

    this.registry.register('unstack-card', (msg, ctx) => {
      console.log(
        `[BoardMessageBus] Unstacking top card from ${msg.stackId} to (${msg.pos.x}, ${msg.pos.y})`,
      );

      // The new stack's drag-started and drop follow; they join this step
      this.openGestureGroup(ctx);

      // Validate position data before attempting operation
      if (!isValidPosition(msg.pos)) {
        console.error(
          '[BoardMessageBus] Invalid position in unstack-card message',
          {
            stackId: msg.stackId,
            pos: msg.pos,
          },
        );
        ctx.addMessage('❌ Cannot unstack: Invalid position data');
        this.closeGestureGroup(ctx);
        return;
      }

      try {
        // Perform the unstack operation
        const newStackId = unstackCard(ctx.store, msg.stackId, msg.pos);
        if (newStackId) {
          console.log(
            `[BoardMessageBus] Successfully unstacked. Created new stack ${newStackId}`,
          );
        } else {
          console.warn(
            '[BoardMessageBus] Unstack operation failed - Stack may not exist or operation returned null.',
            {
              stackId: msg.stackId,
              targetPosition: msg.pos,
            },
          );
          // User feedback: Explain why operation failed
          ctx.addMessage('⚠️ Cannot unstack: Stack not found or has no cards');
          this.closeGestureGroup(ctx);
        }
      } catch (error) {
        console.error(
          '[BoardMessageBus] Unstack operation failed - User attempted to extract card from stack but operation failed.',
          {
            stackId: msg.stackId,
            targetPosition: msg.pos,
            error:
              error instanceof Error
                ? { message: error.message, stack: error.stack }
                : error,
          },
        );
        // User feedback: Generic error message for exceptions
        ctx.addMessage('❌ Failed to unstack card. Please try again.');
        this.closeGestureGroup(ctx);
      }
    });

    this.registry.register('attach-cards', (msg, ctx) => {
      console.log(
        `[BoardMessageBus] Attaching ${msg.ids.length} card(s) to ${msg.targetId}`,
      );
      try {
        const attached = attachCards(
          ctx.store,
          msg.ids,
          msg.targetId,
          resolveEffectiveAttachmentLayout(ctx.store),
        );
        if (attached.length === 0) {
          ctx.addMessage(
            'No cards were attached. Target may have been modified.',
          );
        } else {
          console.log(
            `[BoardMessageBus] Successfully attached ${attached.length} card(s)`,
          );
        }
      } catch (error) {
        console.error('[BoardMessageBus] Attach operation failed', {
          sourceIds: msg.ids,
          targetId: msg.targetId,
          error:
            error instanceof Error
              ? { message: error.message, stack: error.stack }
              : error,
        });
        ctx.addMessage('Failed to attach cards.');
      }
    });

    this.registry.register('detach-card', (msg, ctx) => {
      console.log(`[BoardMessageBus] Detaching card ${msg.cardId}`);
      // The renderer sends object-drag-started right after, so the group always closes on drag-ended
      this.openGestureGroup(ctx);
      try {
        const success = detachCard(
          ctx.store,
          msg.cardId,
          resolveEffectiveAttachmentLayout(ctx.store),
        );
        if (success) {
          console.log(
            `[BoardMessageBus] Successfully detached card ${msg.cardId}`,
          );
        } else {
          console.warn(
            '[BoardMessageBus] Detach failed - card may not be attached',
            { cardId: msg.cardId },
          );
        }
      } catch (error) {
        console.error('[BoardMessageBus] Detach operation failed', {
          cardId: msg.cardId,
          error:
            error instanceof Error
              ? { message: error.message, stack: error.stack }
              : error,
        });
        ctx.addMessage('Failed to detach card.');
      }
    });

    // ct-d2p: Counter +/- zone tap from the renderer.
    this.registry.register('counter-adjust', (msg, ctx) => {
      try {
        const result = adjustCounter(ctx.store, msg.id, msg.delta);
        if (!result) {
          console.warn(
            '[BoardMessageBus] counter-adjust ignored: counter not found',
            { id: msg.id, delta: msg.delta },
          );
        }
      } catch (error) {
        console.error('[BoardMessageBus] Counter adjust failed', {
          id: msg.id,
          delta: msg.delta,
          error:
            error instanceof Error
              ? { message: error.message, stack: error.stack }
              : error,
        });
      }
    });

    this.registry.register('objects-selected', (msg, ctx) => {
      console.log(`[BoardMessageBus] ${msg.ids.length} object(s) selected`);

      // Store screen coordinates
      ctx.setDebugCoords(msg.screenCoords.length > 0 ? msg.screenCoords : null);

      // Update store with selection ownership
      const result = selectObjects(ctx.store, msg.ids, ctx.store.getActorId());
      if (result.failed.length > 0) {
        console.warn(
          `[BoardMessageBus] Failed to select ${result.failed.length} object(s):`,
          result.failed,
        );
      }

      // Trigger selection settled callbacks
      if (ctx.selectionSettledCallbacks.current.length > 0) {
        const callbacks = ctx.selectionSettledCallbacks.current;
        ctx.selectionSettledCallbacks.current = [];
        callbacks.forEach((cb) => cb());
      }
    });

    this.registry.register('objects-unselected', (msg, ctx) => {
      console.log(`[BoardMessageBus] ${msg.ids.length} object(s) unselected`);

      // Clear debug overlay coordinates
      ctx.setDebugCoords(null);

      // Release selection ownership
      unselectObjects(ctx.store, msg.ids, ctx.store.getActorId());

      // Trigger selection settled callbacks
      if (ctx.selectionSettledCallbacks.current.length > 0) {
        const callbacks = ctx.selectionSettledCallbacks.current;
        ctx.selectionSettledCallbacks.current = [];
        callbacks.forEach((cb) => cb());
      }
    });

    // Camera operations
    this.registry.register('pan-started', (_msg, ctx) => {
      ctx.setIsCameraActive(true);
    });

    this.registry.register('pan-ended', (_msg, ctx) => {
      ctx.setIsCameraActive(false);
      const selectedIds = getSelectedObjectIds(ctx.store);
      if (selectedIds.length > 0) {
        ctx.setIsWaitingForCoords(true);
        ctx.renderer.sendMessage({
          type: 'request-screen-coords',
          ids: selectedIds,
        });
      }
    });

    this.registry.register('zoom-started', (_msg, ctx) => {
      ctx.setIsCameraActive(true);
    });

    this.registry.register('zoom-ended', (_msg, ctx) => {
      ctx.setIsCameraActive(false);
      const selectedIds = getSelectedObjectIds(ctx.store);
      if (selectedIds.length > 0) {
        ctx.setIsWaitingForCoords(true);
        ctx.renderer.sendMessage({
          type: 'request-screen-coords',
          ids: selectedIds,
        });
      }
    });

    this.registry.register('object-drag-started', (_msg, ctx) => {
      this.openGestureGroup(ctx);
      ctx.setIsCameraActive(true);
      // Hide card preview during drag
      ctx.setHoveredObject(null, false);
      ctx.onBoardDragStart?.();
    });

    this.registry.register('object-drag-ended', (_msg, ctx) => {
      try {
        ctx.setIsCameraActive(false);
        const selectedIds = getSelectedObjectIds(ctx.store);
        if (selectedIds.length > 0) {
          ctx.setIsWaitingForCoords(true);
          ctx.renderer.sendMessage({
            type: 'request-screen-coords',
            ids: selectedIds,
          });
        }
        // Preview reappears on the next pointermove: the renderer resets its hover
        // state at drag end, so that move re-emits object-hovered.
        // Runs before the group closes: a drop onto the hand panel writes to the
        // store here and must land in the drag's single undo step.
        ctx.onBoardDragEnd?.();
      } finally {
        this.closeGestureGroup(ctx);
      }
    });

    this.registry.register('phantom-drag-feedback', (msg, ctx) => {
      ctx.onPhantomDragFeedback?.(msg);
    });

    this.registry.register('screen-coords', (msg, ctx) => {
      ctx.setDebugCoords(msg.screenCoords.length > 0 ? msg.screenCoords : null);
      ctx.setIsWaitingForCoords(false);
    });

    this.registry.register('viewport-state', (msg, ctx) => {
      const callbacks = ctx.viewportStateCallbacks.current;
      ctx.viewportStateCallbacks.current = [];
      const state: ViewportState = {
        cameraX: msg.cameraX,
        cameraY: msg.cameraY,
        cameraScale: msg.cameraScale,
        viewportWidth: msg.viewportWidth,
        viewportHeight: msg.viewportHeight,
        devicePixelRatio: msg.devicePixelRatio,
      };
      for (const cb of callbacks) cb(state);
    });

    // Awareness
    this.registry.register('cursor-position', (msg, ctx) => {
      ctx.store.setCursor(msg.x, msg.y);
    });

    this.registry.register('drag-state-update', (msg, ctx) => {
      ctx.store.setDragState(
        msg.gid,
        msg.primaryId,
        msg.pos,
        msg.secondaryOffsets,
      );
    });

    this.registry.register('drag-state-clear', (_msg, ctx) => {
      ctx.store.clearDragState();
    });

    this.registry.register('awareness-update-rate', (msg, ctx) => {
      ctx.setAwarenessHz(msg.hz);
    });

    // Testing/Debug
    this.registry.register('flushed', (_msg, ctx) => {
      console.log('[BoardMessageBus] Received "flushed" message');
      const callbacks = ctx.flushCallbacks.current;
      ctx.flushCallbacks.current = [];
      callbacks.forEach((cb) => cb());
    });

    this.registry.register('animation-state', (msg, ctx) => {
      console.log('[BoardMessageBus] Received "animation-state" message:', {
        isAnimating: msg.isAnimating,
        visualId: msg.visualId,
        animationType: msg.animationType,
      });
      const callbacks = ctx.animationStateCallbacks.current;
      ctx.animationStateCallbacks.current = [];
      callbacks.forEach((cb) => cb(msg.isAnimating));
    });

    this.registry.register('pong', (msg, ctx) => {
      ctx.addMessage(`Worker: ${msg.data}`);
    });

    this.registry.register('echo-response', (msg, ctx) => {
      ctx.addMessage(`Echo: ${msg.data}`);
    });

    this.registry.register('cursor-style', (msg, ctx) => {
      ctx.setCursorStyle(msg.style);
    });

    this.registry.register('object-hovered', (msg, ctx) => {
      dbg(
        'hover',
        'BoardMessageBus received object-hovered:',
        'objectId=',
        msg.objectId,
        'isFaceUp=',
        msg.isFaceUp,
      );
      ctx.setHoveredObject(
        msg.objectId,
        msg.isFaceUp,
        msg.cardScreenWidth,
        msg.cardScreenHeight,
      );
    });

    this.registry.register('show-card-preview-modal', (msg, ctx) => {
      console.log(
        '[BoardMessageBus] Received show-card-preview-modal:',
        msg.objectId,
      );
      ctx.showCardPreviewModal(msg.objectId);
    });

    this.registry.register('error', (msg, ctx) => {
      // DragManager's 2s unstack timeout: no new stack, so no drag-ended will come
      if (msg.context === 'pointer-unstack') this.closeGestureGroup(ctx);
      ctx.addMessage(`Error: ${msg.error}`);
    });

    this.registry.register('animation-complete', (_msg, ctx) => {
      ctx.addMessage('Animation completed!');
    });
  }

  async handleMessage(
    message: RendererToMainMessage,
    context: BoardHandlerContext,
  ): Promise<void> {
    await this.registry.handle(message, context);
  }
}
