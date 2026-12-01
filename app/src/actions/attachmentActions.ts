/**
 * Attachment Actions - Dynamic generation based on loaded game assets
 *
 * This module generates add/remove actions for tokens, status effects, and modifiers
 * based on the types defined in the currently loaded asset pack(s).
 *
 * The core system has no hardcoded game-specific types - everything is plugin-driven.
 */

import {
  ObjectKind,
  type AttachmentData,
  type GameAssets,
  type StatusTypeDef,
} from '@cardtable2/shared';
import type { TableObjectYMap } from '../store/types';
import type { ActionRegistry } from './ActionRegistry';
import { ATTACHMENT_OBJECT_NOT_FOUND } from '../constants/errorIds';
import { CARD_ACTIONS } from './types';
import type { ActionContext } from './types';
import {
  CLEARABLE_ATTACHMENT_KEYS,
  clearAttachmentKeys,
  type ClearableAttachmentKey,
} from '../store/attachmentClear';

const SET_TOKENS_ACTION_ID = 'set-tokens';

const CLEAR_ACTION_IDS = [
  'clear-tokens',
  'clear-statuses',
  'clear-modifiers',
  'clear-attachments',
];

/**
 * Generate and register all attachment actions based on loaded game assets
 * This is called whenever a new scenario/content is loaded
 */
export function registerAttachmentActions(
  registry: ActionRegistry,
  gameAssets: GameAssets | null,
): void {
  // Clear any previously registered attachment actions first,
  // even if gameAssets is null (e.g., table reset)
  clearAttachmentActions(registry);

  if (!gameAssets) return;

  // Generate token actions (index determines keyboard shortcut slot: Cmd+1, Cmd+2, etc.)
  if (gameAssets.tokenTypes) {
    let slotIndex = 0;
    for (const [typeCode, tokenDef] of Object.entries(gameAssets.tokenTypes)) {
      registerTokenActions(registry, typeCode, tokenDef.name, slotIndex);
      slotIndex++;
    }
  }

  // Generate status actions (add + remove per type; countable statuses increment, non-countable toggle)
  if (gameAssets.statusTypes) {
    for (const [typeCode, statusDef] of Object.entries(
      gameAssets.statusTypes,
    )) {
      registerStatusActions(registry, typeCode, statusDef);
    }
  }

  // Generate modifier actions
  if (gameAssets.modifierStats) {
    for (const [statCode] of Object.entries(gameAssets.modifierStats)) {
      registerModifierActions(registry, statCode);
    }
  }

  const hasTokens = hasEntries(gameAssets.tokenTypes);
  const hasStatuses = hasEntries(gameAssets.statusTypes);
  const hasModifiers = hasEntries(gameAssets.modifierStats);

  if (hasTokens) {
    registry.register({
      id: SET_TOKENS_ACTION_ID,
      label: 'Set Tokens…',
      shortLabel: 'Set Tokens',
      icon: '🔢',
      category: CARD_ACTIONS,
      isAvailable: (ctx) =>
        ctx.selection.count === 1 &&
        ctx.selection.hasStacks &&
        ctx.onOpenSetTokensDialog !== undefined,
      execute: (ctx) => ctx.onOpenSetTokensDialog?.(ctx.selection.ids[0]),
    });
    registerClearAction(registry, 'clear-tokens', 'Clear All Tokens', [
      'tokens',
    ]);
  }
  if (hasStatuses) {
    registerClearAction(registry, 'clear-statuses', 'Clear All Statuses', [
      'status',
    ]);
  }
  if (hasModifiers) {
    registerClearAction(registry, 'clear-modifiers', 'Clear All Modifiers', [
      'modifiers',
    ]);
  }
  if (hasTokens || hasStatuses || hasModifiers) {
    registerClearAction(
      registry,
      'clear-attachments',
      'Clear Tokens, Statuses & Modifiers',
      CLEARABLE_ATTACHMENT_KEYS,
      'Shift+0',
    );
  }
}

function hasEntries(types: object | undefined): boolean {
  return types !== undefined && Object.keys(types).length > 0;
}

function hasNonZero(counts: Record<string, number> | undefined): boolean {
  return Object.values(counts ?? {}).some((count) => count !== 0);
}

function registerClearAction(
  registry: ActionRegistry,
  id: string,
  label: string,
  keys: ReadonlyArray<ClearableAttachmentKey>,
  shortcut?: string,
): void {
  const getAttachments = (
    ctx: ActionContext,
    stackId: string,
  ): AttachmentData | undefined => {
    const meta: Record<string, unknown> | undefined = ctx.store
      .getObjectYMap(stackId)
      ?.get('_meta');
    return meta?.attachments as AttachmentData | undefined;
  };

  const hasSomethingToClear = (attachments: AttachmentData | undefined) =>
    keys.some((key) => hasNonZero(attachments?.[key]));

  registry.register({
    id,
    label,
    icon: '🧹',
    shortcut,
    category: CARD_ACTIONS,
    isAvailable: (ctx) =>
      ctx.selection.ids.some((stackId) =>
        hasSomethingToClear(getAttachments(ctx, stackId)),
      ),
    execute: (ctx) => {
      ctx.store.getDoc().transact(() => {
        for (const stackId of ctx.selection.ids) {
          const yMap = ctx.store.getObjectYMap(stackId);
          if (!yMap) {
            logObjectNotFound(id, stackId);
            continue;
          }

          const meta: Record<string, unknown> | undefined = yMap.get('_meta');
          if (!meta) continue;

          const next = clearAttachmentKeys(meta, keys);
          if (next !== meta) {
            yMap.set('_meta', next);
          }
        }
      });
    },
  });
}

/**
 * Clear all attachment-related actions
 * Called before regenerating actions for new content, and on table unmount
 */
export function clearAttachmentActions(registry: ActionRegistry): void {
  // Get all registered action IDs
  const allActions = registry.getAllActions();

  // Remove actions that start with attachment prefixes
  for (const action of allActions) {
    if (
      action.id.startsWith('add-token-') ||
      action.id.startsWith('remove-token-') ||
      action.id.startsWith('add-status-') ||
      action.id.startsWith('remove-status-') ||
      action.id.startsWith('modify-') ||
      action.id === SET_TOKENS_ACTION_ID ||
      CLEAR_ACTION_IDS.includes(action.id)
    ) {
      registry.unregister(action.id);
    }
  }
}

function logObjectNotFound(actionId: string, stackId: string): void {
  console.error('[AttachmentActions] Object not found in store', {
    errorId: ATTACHMENT_OBJECT_NOT_FOUND,
    actionId,
    stackId,
  });
}

type SelectedStack = { id: string; yMap: TableObjectYMap };

function getSelectedStacks(ctx: ActionContext): SelectedStack[] {
  const stacks: SelectedStack[] = [];
  for (const id of ctx.selection.ids) {
    const yMap = ctx.store.getObjectYMap(id);
    if (yMap?.get('_kind') === ObjectKind.Stack) stacks.push({ id, yMap });
  }
  return stacks;
}

function getAttachments(yMap: TableObjectYMap): AttachmentData | undefined {
  const meta: Record<string, unknown> | undefined = yMap.get('_meta');
  return meta?.attachments as AttachmentData | undefined;
}

function anySelectedStack(
  ctx: ActionContext,
  predicate: (attachments: AttachmentData | undefined) => boolean,
): boolean {
  return (
    ctx.selection.hasStacks &&
    getSelectedStacks(ctx).some(({ yMap }) => predicate(getAttachments(yMap)))
  );
}

/**
 * Apply an attachment update to every selected stack in one transaction.
 * `update` returns the same object to leave a stack untouched.
 */
function updateSelectedStacks(
  ctx: ActionContext,
  actionId: string,
  update: (attachments: AttachmentData) => AttachmentData,
): void {
  const targets: SelectedStack[] = [];
  for (const id of ctx.selection.ids) {
    const yMap = ctx.store.getObjectYMap(id);
    if (!yMap) {
      logObjectNotFound(actionId, id);
    } else if (yMap.get('_kind') === ObjectKind.Stack) {
      targets.push({ id, yMap });
    }
  }
  if (targets.length === 0) return;

  ctx.store.getDoc().transact(() => {
    for (const { yMap } of targets) {
      const meta: Record<string, unknown> = yMap.get('_meta') ?? {};
      const attachments = (meta.attachments as AttachmentData) ?? {};
      const next = update(attachments);
      if (next !== attachments) {
        yMap.set('_meta', { ...meta, attachments: next });
      }
    }
  });
}

function decrementCount(
  counts: Record<string, number> | undefined,
  key: string,
): Record<string, number> | undefined {
  const current = counts?.[key] ?? 0;
  if (current <= 0) return undefined;
  const next = { ...counts };
  if (current > 1) {
    next[key] = current - 1;
  } else {
    delete next[key];
  }
  return next;
}

/**
 * Register add/remove actions for a specific token type
 */
function registerTokenActions(
  registry: ActionRegistry,
  typeCode: string,
  typeName: string,
  slotIndex: number,
): void {
  // Keyboard shortcut slot: Cmd+1 to Cmd+9 for add, Shift+1 to Shift+9 for remove
  const slotNumber = slotIndex + 1; // 1-based
  const addShortcut = slotNumber <= 9 ? `Cmd+${slotNumber}` : undefined;
  const removeShortcut = slotNumber <= 9 ? `Shift+${slotNumber}` : undefined;

  registry.register({
    id: `add-token-${typeCode}`,
    label: `Add ${typeName} Token`,
    icon: '🎯',
    shortcut: addShortcut,
    category: CARD_ACTIONS,
    isAvailable: (ctx) => anySelectedStack(ctx, () => true),
    execute: (ctx) => {
      updateSelectedStacks(ctx, `attachment-${typeCode}`, (attachments) => ({
        ...attachments,
        tokens: {
          ...attachments.tokens,
          [typeCode]: (attachments.tokens?.[typeCode] ?? 0) + 1,
        },
      }));
    },
  });

  registry.register({
    id: `remove-token-${typeCode}`,
    label: `Remove ${typeName} Token`,
    icon: '➖',
    shortcut: removeShortcut,
    category: CARD_ACTIONS,
    isAvailable: (ctx) =>
      anySelectedStack(ctx, (a) => (a?.tokens?.[typeCode] ?? 0) > 0),
    execute: (ctx) => {
      updateSelectedStacks(ctx, `attachment-${typeCode}`, (attachments) => {
        const tokens = decrementCount(attachments.tokens, typeCode);
        return tokens ? { ...attachments, tokens } : attachments;
      });
    },
  });
}

/**
 * Register add/remove actions for a specific status type.
 * Countable statuses work like tokens (increment/decrement).
 * Non-countable statuses toggle on/off (count clamped to 0 or 1).
 */
function registerStatusActions(
  registry: ActionRegistry,
  typeCode: string,
  statusDef: StatusTypeDef,
): void {
  const typeName = statusDef.name;
  const countable = statusDef.countable ?? false;

  registry.register({
    id: `add-status-${typeCode}`,
    label: `Add ${typeName}`,
    icon: '⚡',
    category: CARD_ACTIONS,
    isAvailable: (ctx) =>
      // Non-countable: available while some selected stack lacks it
      anySelectedStack(
        ctx,
        (a) => countable || (a?.status?.[typeCode] ?? 0) < 1,
      ),
    execute: (ctx) => {
      updateSelectedStacks(ctx, `attachment-${typeCode}`, (attachments) => {
        const current = attachments.status?.[typeCode] ?? 0;
        if (!countable && current >= 1) return attachments;
        return {
          ...attachments,
          status: { ...attachments.status, [typeCode]: current + 1 },
        };
      });
    },
  });

  registry.register({
    id: `remove-status-${typeCode}`,
    label: `Remove ${typeName}`,
    icon: '❌',
    category: CARD_ACTIONS,
    isAvailable: (ctx) =>
      anySelectedStack(ctx, (a) => (a?.status?.[typeCode] ?? 0) > 0),
    execute: (ctx) => {
      updateSelectedStacks(ctx, `attachment-${typeCode}`, (attachments) => {
        const status = decrementCount(attachments.status, typeCode);
        return status ? { ...attachments, status } : attachments;
      });
    },
  });
}

/**
 * Register increment/decrement actions for a specific stat modifier
 */
function registerModifierActions(
  registry: ActionRegistry,
  statCode: string,
): void {
  registry.register({
    id: `modify-${statCode.toLowerCase()}-plus`,
    label: `Modify ${statCode} +1`,
    icon: '📈',
    category: CARD_ACTIONS,
    isAvailable: (ctx) => anySelectedStack(ctx, () => true),
    execute: (ctx) => {
      updateSelectedStacks(ctx, `modify-${statCode}-plus`, (attachments) => ({
        ...attachments,
        modifiers: {
          ...attachments.modifiers,
          [statCode]: (attachments.modifiers?.[statCode] ?? 0) + 1,
        },
      }));
    },
  });

  // Modifiers can legitimately go negative, so minus is always available
  registry.register({
    id: `modify-${statCode.toLowerCase()}-minus`,
    label: `Modify ${statCode} -1`,
    icon: '📉',
    category: CARD_ACTIONS,
    isAvailable: (ctx) => anySelectedStack(ctx, () => true),
    execute: (ctx) => {
      updateSelectedStacks(ctx, `modify-${statCode}-minus`, (attachments) => {
        const modifiers = { ...attachments.modifiers };
        const next = (modifiers[statCode] ?? 0) - 1;
        if (next === 0) {
          delete modifiers[statCode];
        } else {
          modifiers[statCode] = next;
        }
        return { ...attachments, modifiers };
      });
    },
  });
}
