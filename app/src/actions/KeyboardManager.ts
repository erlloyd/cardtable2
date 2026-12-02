import type { ActionRegistry } from './ActionRegistry';
import { KEYBOARD_ACTION_EXECUTE_FAILED } from '../constants/errorIds';
import type { ActionContext } from './types';

/**
 * Reserved browser shortcuts that should not be intercepted
 */
const RESERVED_SHORTCUTS = new Set([
  'F5', // Reload
  'Ctrl+R', // Reload
  'Cmd+R', // Reload (Mac)
  'Ctrl+T', // New tab
  'Cmd+T', // New tab (Mac)
  'Ctrl+W', // Close tab
  'Cmd+W', // Close tab (Mac)
  'Ctrl+N', // New window
  'Cmd+N', // New window (Mac)
  'Ctrl+Shift+T', // Reopen closed tab
  'Cmd+Shift+T', // Reopen closed tab (Mac)
  'F12', // Dev tools
]);

const PREFIX_TIMEOUT_MS = 2000;

const MODIFIER_KEYS = new Set(['Shift', 'Control', 'Alt', 'Meta']);

/**
 * True when a key event target is a text-entry element (input, textarea,
 * select, contentEditable), where shortcuts must not fire.
 */
export function isTypingTarget(target: EventTarget | null): boolean {
  // Events dispatched on window/document have no tagName.
  if (!(target instanceof HTMLElement)) {
    return false;
  }

  const tagName = target.tagName.toLowerCase();

  return (
    tagName === 'input' ||
    tagName === 'textarea' ||
    tagName === 'select' ||
    target.isContentEditable
  );
}

/**
 * Manages keyboard shortcuts for actions.
 * Handles shortcut registration, conflict detection, and cross-platform normalization.
 */
export class KeyboardManager {
  private shortcuts: Map<string, string> = new Map(); // normalized shortcut → actionId
  private actionRegistry: ActionRegistry;
  private prefix = '';
  private prefixTimeout: ReturnType<typeof setTimeout> | null = null;
  private onPrefixChange: ((prefix: string) => void) | null = null;

  constructor(actionRegistry: ActionRegistry) {
    this.actionRegistry = actionRegistry;
  }

  /**
   * Register a keyboard shortcut for an action
   * @param shortcut Shortcut string (e.g., 'F', 'Cmd+K', 'Shift+R')
   * @param actionId Action ID to execute
   * @param options Options for registration
   */
  public registerShortcut(
    shortcut: string,
    actionId: string,
    options?: { override?: boolean },
  ): void {
    const normalized = this.normalizeShortcut(shortcut);

    // Check if reserved
    if (RESERVED_SHORTCUTS.has(normalized)) {
      console.warn(
        `[KeyboardManager] Shortcut "${shortcut}" is reserved and cannot be registered`,
      );
      return;
    }

    // Check for conflicts
    if (this.shortcuts.has(normalized) && !options?.override) {
      const existingActionId = this.shortcuts.get(normalized);
      console.warn(
        `[KeyboardManager] Shortcut "${shortcut}" is already registered for action "${existingActionId}". Use override option to replace.`,
      );
      return;
    }

    this.shortcuts.set(normalized, actionId);
  }

  /**
   * Unregister a keyboard shortcut
   * @param shortcut Shortcut string to unregister
   */
  public unregisterShortcut(shortcut: string): void {
    const normalized = this.normalizeShortcut(shortcut);
    this.shortcuts.delete(normalized);
  }

  /**
   * Handle a keyboard event and execute the associated action if found.
   *
   * Resolves shortcuts dynamically from the action registry so that
   * actions registered after initialization (e.g., attachment actions
   * loaded with a plugin) are always available.
   *
   * @param event KeyboardEvent from the browser
   * @param context ActionContext for executing the action
   * @returns true if the event was handled, false otherwise
   */
  public handleKeyEvent(event: KeyboardEvent, context: ActionContext): boolean {
    // Don't handle shortcuts when typing in input fields
    if (this.isTypingContext(event)) {
      return false;
    }

    const hasModifier =
      event.ctrlKey || event.metaKey || event.altKey || event.shiftKey;
    const digit = /^Digit(\d)$/.exec(event.code)?.[1];
    if (digit && !hasModifier && (digit !== '0' || this.prefix !== '')) {
      this.setPrefix(this.prefix + digit);
      this.prefixTimeout = setTimeout(() => {
        this.clearPrefix();
      }, PREFIX_TIMEOUT_MS);
      event.preventDefault();
      return true;
    }

    // Pressing a modifier on the way to a shortcut must not wipe the number
    if (MODIFIER_KEYS.has(event.key)) {
      return false;
    }

    const numericPrefix = this.prefix === '' ? undefined : Number(this.prefix);
    this.clearPrefix();

    const normalized = this.normalizeKeyEvent(event);

    // Check pre-registered shortcuts first
    let actionId = this.shortcuts.get(normalized);

    // Fall back to scanning all registered actions for a matching shortcut.
    // This handles dynamically registered actions (e.g., plugin attachment actions).
    if (!actionId) {
      const allActions = this.actionRegistry.getAllActions();
      for (const action of allActions) {
        if (
          action.shortcut &&
          this.normalizeShortcut(action.shortcut) === normalized
        ) {
          actionId = action.id;
          break;
        }
      }
    }

    if (!actionId) {
      return false;
    }

    // Get the action from the registry
    const action = this.actionRegistry.getAction(actionId);
    if (!action) {
      console.warn(
        `[KeyboardManager] Action "${actionId}" not found in registry`,
      );
      return false;
    }

    if (event.repeat && action.noRepeat) {
      event.preventDefault();
      return true;
    }

    // Check if action is available in current context
    if (!action.isAvailable(context)) {
      return false;
    }

    // Prevent default browser behavior
    event.preventDefault();
    event.stopPropagation();

    // Execute the action
    const executeContext =
      numericPrefix === undefined ? context : { ...context, numericPrefix };
    this.actionRegistry
      .execute(actionId, executeContext)
      .catch((error: unknown) => {
        const message = error instanceof Error ? error.message : String(error);
        console.error('[KeyboardManager] Action execution failed', {
          errorId: KEYBOARD_ACTION_EXECUTE_FAILED,
          actionId,
          error: message,
        });
      });

    return true;
  }

  /**
   * Subscribe to changes of the pending number prefix (e.g. the 3 in "3D")
   */
  public setOnPrefixChange(callback: (prefix: string) => void): void {
    this.onPrefixChange = callback;
  }

  /**
   * Discard the pending number prefix and cancel its expiry timer
   */
  public clearPrefix(): void {
    this.setPrefix('');
  }

  private setPrefix(prefix: string): void {
    if (this.prefixTimeout !== null) {
      clearTimeout(this.prefixTimeout);
      this.prefixTimeout = null;
    }
    if (prefix === this.prefix) return;
    this.prefix = prefix;
    this.onPrefixChange?.(prefix);
  }

  /**
   * Get a display-friendly version of a shortcut
   * @param shortcut Shortcut string (e.g., 'Cmd+K')
   * @returns Display string (e.g., '⌘K')
   */
  public getShortcutDisplay(shortcut: string): string {
    const isMac =
      typeof navigator !== 'undefined' &&
      /Mac|iPhone|iPad|iPod/.test(navigator.platform);

    return shortcut
      .replace(/Cmd/g, isMac ? '⌘' : 'Ctrl')
      .replace(/Alt/g, isMac ? '⌥' : 'Alt')
      .replace(/Shift/g, isMac ? '⇧' : 'Shift')
      .replace(/\+/g, '');
  }

  /**
   * Normalize a shortcut string for consistent comparison
   * Handles cross-platform differences (Cmd on Mac, Ctrl on Windows/Linux)
   */
  private normalizeShortcut(shortcut: string): string {
    const isMac =
      typeof navigator !== 'undefined' &&
      /Mac|iPhone|iPad|iPod/.test(navigator.platform);

    // Split into parts and normalize
    const parts = shortcut
      .split('+')
      .map((p) => p.trim())
      .map((p) => {
        // Normalize Cmd/Ctrl based on platform
        if (p === 'Cmd' || p === 'Meta') {
          return isMac ? 'Cmd' : 'Ctrl';
        }
        if (p === 'Ctrl' || p === 'Control') {
          return 'Ctrl';
        }
        // Normalize other modifiers
        if (p === 'Alt' || p === 'Option') return 'Alt';
        if (p === 'Shift') return 'Shift';
        // Normalize key to uppercase
        return p.toUpperCase();
      });

    // Sort modifiers for consistent order: Ctrl/Cmd, Alt, Shift, Key
    const modifiers: string[] = [];
    let key = '';

    for (const part of parts) {
      if (part === 'Ctrl' || part === 'Cmd') {
        modifiers.unshift(part); // Ctrl/Cmd first
      } else if (part === 'Alt') {
        modifiers.push(part);
      } else if (part === 'Shift') {
        modifiers.push(part);
      } else {
        key = part;
      }
    }

    return [...modifiers, key].join('+');
  }

  /**
   * Normalize a KeyboardEvent into a shortcut string
   */
  private normalizeKeyEvent(event: KeyboardEvent): string {
    const parts: string[] = [];
    const isMac =
      typeof navigator !== 'undefined' &&
      /Mac|iPhone|iPad|iPod/.test(navigator.platform);

    // Add modifiers in consistent order
    // Handle both Ctrl and Meta (Cmd on Mac, Windows key on PC)
    if (event.ctrlKey || event.metaKey) {
      // On Mac, metaKey is Cmd. On non-Mac, normalize metaKey to Ctrl for consistency
      parts.push(isMac && event.metaKey ? 'Cmd' : 'Ctrl');
    }
    if (event.altKey) {
      parts.push('Alt');
    }
    if (event.shiftKey) {
      parts.push('Shift');
    }

    // Add the key — use event.code for digit keys since Shift changes
    // event.key to symbols (e.g., Shift+1 → '!' on US keyboards)
    const digitMatch = /^Digit(\d)$/.exec(event.code);
    let key = digitMatch ? digitMatch[1] : event.key.toUpperCase();

    // Normalize special keys
    if (key === ' ') key = 'SPACE';
    if (key === 'ESCAPE') key = 'ESC';

    parts.push(key);

    return parts.join('+');
  }

  /**
   * Check if the user is typing in an input field
   */
  private isTypingContext(event: KeyboardEvent): boolean {
    return isTypingTarget(event.target);
  }

  /**
   * Get all registered shortcuts (for debugging)
   */
  public getAllShortcuts(): Map<string, string> {
    return new Map(this.shortcuts);
  }

  /**
   * Clear all registered shortcuts
   */
  public clear(): void {
    this.shortcuts.clear();
  }
}
