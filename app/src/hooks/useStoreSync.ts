import { useEffect } from 'react';
import type { IRendererAdapter } from '../renderer/IRendererAdapter';
import type { YjsStore, ObjectChanges } from '../store/YjsStore';
import { toTableObject } from '../store/YjsStore';
import { getSelectedObjectIds } from '../store/YjsSelectors';

/**
 * Hook for synchronizing store changes to renderer (M3.6-T5)
 *
 * Subscribes to store.onObjectsChange() and forwards added/updated/removed objects to renderer.
 * Only activates when both renderer and isSynced are ready.
 *
 * PERFORMANCE NOTE:
 * - Y.Maps must be converted to plain objects via .toJSON() at the worker boundary
 * - This happens on every object add/update (e.g., 500 conversions at drag end)
 * - This is LESS FREQUENT than the old hot path we eliminated:
 *   * OLD: Selection queries at 30Hz during drag = 15,000 conversions/sec
 *   * NEW: Sync at drag end = 500 conversions once
 * - The real performance win is eliminating .toJSON() from:
 *   * Selection queries (getObjectsSelectedBy)
 *   * Action context building (buildActionContext)
 *   * Selector execution (areAllSelectedStacksExhausted, etc.)
 *   * Route state updates
 *
 * FUTURE OPTIMIZATION:
 * - Could eliminate redundant sync-back: renderer already has correct positions after drag
 * - Could use incremental position-only updates instead of full object sync
 * - Main-thread rendering mode could pass Y.Map references directly (no serialization)
 *
 * @param renderer - Renderer instance
 * @param store - Yjs store instance
 * @param isSynced - Whether initial sync is complete
 */
export function useStoreSync(
  renderer: IRendererAdapter | null,
  store: YjsStore,
  isSynced: boolean,
): void {
  useEffect(() => {
    // Only subscribe after renderer is initialized and synced
    if (!isSynced || !renderer) {
      return;
    }

    console.log('[useStoreSync] Subscribing to store changes');

    const unsubscribe = store.onObjectsChange((changes: ObjectChanges) => {
      // Forward added objects (batched) (M3.6-T5)
      // Convert Y.Maps to plain objects for worker serialization
      if (changes.added.length > 0) {
        console.log(
          `[useStoreSync] Forwarding ${changes.added.length} added object(s)`,
        );
        renderer.sendMessage({
          type: 'objects-added',
          objects: changes.added.map(({ id, yMap }) => ({
            id,
            obj: toTableObject(yMap),
          })),
        });
      }

      // Forward updated objects (batched) (M3.6-T5)
      // Convert Y.Maps to plain objects for worker serialization
      if (changes.updated.length > 0) {
        console.log(
          `[useStoreSync] Forwarding ${changes.updated.length} updated object(s)`,
        );
        renderer.sendMessage({
          type: 'objects-updated',
          objects: changes.updated.map(({ id, yMap }) => ({
            id,
            obj: toTableObject(yMap),
          })),
        });
      }

      // The action handle is positioned from renderer-computed screen coords, which
      // are only pushed on selection/pan/zoom/drag-end. A store move of a selected
      // object (undo/redo, remote peer) must refresh them or the handle goes stale.
      if (changes.updated.length > 0) {
        const selectedIds = getSelectedObjectIds(store);
        if (
          selectedIds.length > 0 &&
          changes.updated.some(({ id }) => selectedIds.includes(id))
        ) {
          renderer.sendMessage({
            type: 'request-screen-coords',
            ids: selectedIds,
          });
        }
      }

      // Forward removed objects (batched)
      if (changes.removed.length > 0) {
        console.log(
          `[useStoreSync] Forwarding ${changes.removed.length} removed object(s)`,
        );
        renderer.sendMessage({
          type: 'objects-removed',
          ids: changes.removed,
        });
      }
    });

    return () => {
      console.log('[useStoreSync] Unsubscribing from store changes');
      unsubscribe();
    };
  }, [isSynced, renderer, store]);
}
