import type { StackObject, TableObject } from '@cardtable2/shared';
import { ObjectKind } from '@cardtable2/shared';
import type { SceneManager } from './SceneManager';
import { snapMultipleToGrid } from '../utils/gridSnap';
import { getZoneBox } from './objects/zone/utils';

type Pos = { x: number; y: number; r: number };

function zoneContainsPoint(zone: TableObject, obj: TableObject): boolean {
  const box = getZoneBox(zone);
  return (
    obj._pos.x >= box.left &&
    obj._pos.x <= box.right &&
    obj._pos.y >= box.top &&
    obj._pos.y <= box.bottom
  );
}

function zoneContainsZone(outer: TableObject, inner: TableObject): boolean {
  const box = getZoneBox(outer);
  const innerBox = getZoneBox(inner);
  return (
    innerBox.left >= box.left &&
    innerBox.right <= box.right &&
    innerBox.top >= box.top &&
    innerBox.bottom <= box.bottom
  );
}

/**
 * Snapped positions for a drag set. Rigid groups snap as one: only group
 * leaders get grid points (collision-free among leaders); every follower
 * moves by its leader's snap delta so relative offsets are preserved.
 *
 * Leader of an object: the dragged parent's leader if it is an attached stack,
 * else the outermost dragged zone it rests in, else itself.
 */
export function computeDragSnap(
  draggedIds: string[],
  sceneManager: SceneManager,
): Map<string, Pos> {
  const dragged = new Map<string, TableObject>();
  for (const id of draggedIds) {
    const obj = sceneManager.getObject(id);
    if (obj) dragged.set(id, obj);
  }
  const zones = [...dragged].filter(([, o]) => o._kind === ObjectKind.Zone);

  const leaderOf = (id: string, depth = 0): string => {
    const obj = dragged.get(id);
    if (!obj || depth > dragged.size) return id;
    const parentId =
      obj._kind === ObjectKind.Stack
        ? (obj as StackObject)._attachedToId
        : undefined;
    if (parentId && dragged.has(parentId)) {
      return leaderOf(parentId, depth + 1);
    }

    const isZone = obj._kind === ObjectKind.Zone;
    const containing = zones.filter(
      ([zid, zone]) =>
        zid !== id &&
        (isZone ? zoneContainsZone(zone, obj) : zoneContainsPoint(zone, obj)),
    );
    const outermost = containing.find(
      ([zid, zone]) =>
        !zones.some(
          ([otherId, other]) =>
            otherId !== zid && zoneContainsZone(other, zone),
        ),
    );
    return outermost ? outermost[0] : id;
  };

  const leaderIds = new Map<string, string>();
  for (const id of dragged.keys()) leaderIds.set(id, leaderOf(id));

  // A leader that is itself a follower (mutually containing zones) snaps alone.
  const isLeader = (id: string) => leaderIds.get(id) === id;
  const toSnap = [...dragged]
    .filter(([id]) => isLeader(id) || !isLeader(leaderIds.get(id)!))
    .map(([id, obj]) => ({ id, pos: obj._pos }));
  const snappedLeaders = snapMultipleToGrid(toSnap, true);

  const result = new Map<string, Pos>();
  for (const [id, obj] of dragged) {
    const direct = snappedLeaders.get(id);
    if (direct) {
      result.set(id, direct);
      continue;
    }
    const leaderId = leaderIds.get(id)!;
    const leaderSnapped = snappedLeaders.get(leaderId)!;
    const leaderCurrent = dragged.get(leaderId)!._pos;
    result.set(id, {
      x: obj._pos.x + (leaderSnapped.x - leaderCurrent.x),
      y: obj._pos.y + (leaderSnapped.y - leaderCurrent.y),
      r: obj._pos.r,
    });
  }
  return result;
}

/**
 * Snapped positions to draw ghosts for: the drop positions minus any dragged
 * stack attached to a dragged parent (it fans under the parent's ghost).
 */
export function computeGhostSnap(
  draggedIds: string[],
  sceneManager: SceneManager,
): Map<string, Pos> {
  const dragged = new Set(draggedIds);
  const ghosts = computeDragSnap(draggedIds, sceneManager);
  for (const id of dragged) {
    const obj = sceneManager.getObject(id);
    if (obj?._kind !== ObjectKind.Stack) continue;
    const parentId = (obj as StackObject)._attachedToId;
    if (parentId && dragged.has(parentId)) ghosts.delete(id);
  }
  return ghosts;
}
