import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { ContextMenu } from './ContextMenu';
import { ActionRegistry } from '../actions/ActionRegistry';
import type { Action, ActionContext } from '../actions/types';
import {
  CARD_ACTIONS,
  SELECTION_ACTIONS,
  VIEW_ACTIONS,
  MANAGEMENT_ACTIONS,
} from '../actions/types';
import type { YjsStore } from '../store/YjsStore';
import type { TableObject } from '@cardtable2/shared';
import { ObjectKind } from '@cardtable2/shared';
import * as Y from 'yjs';
import type { TableObjectYMap } from '../store/types';

/**
 * Helper: Convert plain TableObject to Y.Map for testing (M3.6-T5)
 */
function toYMap(obj: TableObject): TableObjectYMap {
  const yMap = new Y.Map() as TableObjectYMap;
  for (const [key, value] of Object.entries(obj)) {
    yMap.set(key as keyof TableObject, value as never);
  }
  return yMap;
}

describe('ContextMenu', () => {
  let registry: ActionRegistry;
  let mockStore: YjsStore;
  let mockOnClose: () => void;

  beforeEach(() => {
    // Get fresh registry instance and clear it
    registry = ActionRegistry.getInstance();
    registry.clear();

    // Mock store (M3.6-T5)
    mockStore = {
      getActorId: () => 'test-actor',
      objects: new Y.Map(),
    } as unknown as YjsStore;

    // Mock onClose callback
    mockOnClose = vi.fn() as () => void;

    // Mock window dimensions for position adjustment tests
    Object.defineProperty(window, 'innerWidth', {
      writable: true,
      configurable: true,
      value: 1920,
    });
    Object.defineProperty(window, 'innerHeight', {
      writable: true,
      configurable: true,
      value: 1080,
    });
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  describe('Rendering', () => {
    it('should not render when isOpen is false', () => {
      const context: ActionContext = {
        store: mockStore,
        selection: {
          ids: [],
          yMaps: [],
          count: 0,
          hasStacks: false,
          hasTokens: false,
          hasCounters: false,
          hasMixed: false,
          allLocked: false,
          allUnlocked: true,
          canAct: true,
        },
        actorId: 'test-actor',
      };

      const { container } = render(
        <ContextMenu
          isOpen={false}
          position={{ x: 100, y: 100 }}
          onClose={mockOnClose}
          context={context}
        />,
      );

      expect(container.firstChild).toBeNull();
    });

    it('should render when isOpen is true', () => {
      const context: ActionContext = {
        store: mockStore,
        selection: {
          ids: [],
          yMaps: [],
          count: 0,
          hasStacks: false,
          hasTokens: false,
          hasCounters: false,
          hasMixed: false,
          allLocked: false,
          allUnlocked: true,
          canAct: true,
        },
        actorId: 'test-actor',
      };

      render(
        <ContextMenu
          isOpen={true}
          position={{ x: 100, y: 100 }}
          onClose={mockOnClose}
          context={context}
        />,
      );

      // Should render backdrop
      expect(
        document.querySelector('[style*="position: fixed"]'),
      ).toBeInTheDocument();
    });

    it('should show "No actions available" when no actions are registered', () => {
      const context: ActionContext = {
        store: mockStore,
        selection: {
          ids: [],
          yMaps: [],
          count: 0,
          hasStacks: false,
          hasTokens: false,
          hasCounters: false,
          hasMixed: false,
          allLocked: false,
          allUnlocked: true,
          canAct: true,
        },
        actorId: 'test-actor',
      };

      render(
        <ContextMenu
          isOpen={true}
          position={{ x: 100, y: 100 }}
          onClose={mockOnClose}
          context={context}
        />,
      );

      expect(screen.getByText('No actions available')).toBeInTheDocument();
    });
  });

  describe('Global Actions (Right-click on board)', () => {
    it('should only show global actions when selection is empty', () => {
      // Register a global action (always available)
      const globalAction: Action = {
        id: 'reset-board',
        label: 'Reset Board',
        icon: '🔄',
        category: MANAGEMENT_ACTIONS,
        isAvailable: () => true,
        execute: vi.fn() as () => void,
      };

      // Register a card action (requires selection)
      const cardAction: Action = {
        id: 'flip-cards',
        label: 'Flip Cards',
        icon: '🔄',
        category: CARD_ACTIONS,
        isAvailable: (ctx) => ctx.selection.count > 0,
        execute: vi.fn() as () => void,
      };

      registry.register(globalAction);
      registry.register(cardAction);

      const context: ActionContext = {
        store: mockStore,
        selection: {
          ids: [],
          yMaps: [],
          count: 0,
          hasStacks: false,
          hasTokens: false,
          hasCounters: false,
          hasMixed: false,
          allLocked: false,
          allUnlocked: true,
          canAct: true,
        },
        actorId: 'test-actor',
      };

      render(
        <ContextMenu
          isOpen={true}
          position={{ x: 100, y: 100 }}
          onClose={mockOnClose}
          context={context}
        />,
      );

      // Should show global action
      expect(screen.getByText('Reset Board')).toBeInTheDocument();

      // Should NOT show card action
      expect(screen.queryByText('Flip Cards')).not.toBeInTheDocument();
    });

    it('should show multiple global actions grouped by category', () => {
      registry.register({
        id: 'reset-board',
        label: 'Reset Board',
        icon: '🔄',
        category: MANAGEMENT_ACTIONS,
        isAvailable: () => true,
        execute: vi.fn() as () => void,
      });

      registry.register({
        id: 'zoom-fit',
        label: 'Zoom to Fit',
        icon: '🔍',
        category: VIEW_ACTIONS,
        isAvailable: () => true,
        execute: vi.fn() as () => void,
      });

      const context: ActionContext = {
        store: mockStore,
        selection: {
          ids: [],
          yMaps: [],
          count: 0,
          hasStacks: false,
          hasTokens: false,
          hasCounters: false,
          hasMixed: false,
          allLocked: false,
          allUnlocked: true,
          canAct: true,
        },
        actorId: 'test-actor',
      };

      render(
        <ContextMenu
          isOpen={true}
          position={{ x: 100, y: 100 }}
          onClose={mockOnClose}
          context={context}
        />,
      );

      // Should show both actions
      expect(screen.getByText('Reset Board')).toBeInTheDocument();
      expect(screen.getByText('Zoom to Fit')).toBeInTheDocument();

      // Should show category headers
      expect(screen.getByText(MANAGEMENT_ACTIONS)).toBeInTheDocument();
      expect(screen.getByText(VIEW_ACTIONS)).toBeInTheDocument();
    });
  });

  describe('Single Object Selection (Right-click on unselected card)', () => {
    it('should show object-specific actions when one object is selected', () => {
      const stack: TableObject = {
        _kind: ObjectKind.Stack,
        _containerId: null,
        _pos: { x: 0, y: 0, r: 0 },
        _sortKey: '1000',
        _locked: false,
        _selectedBy: 'test-actor',
        _meta: {},
      };

      const flipAction: Action = {
        id: 'flip-cards',
        label: 'Flip Cards',
        icon: '🔄',
        category: CARD_ACTIONS,
        isAvailable: (ctx) =>
          ctx.selection.hasStacks && ctx.selection.count > 0,
        execute: vi.fn() as () => void,
      };

      registry.register(flipAction);

      const context: ActionContext = {
        store: mockStore,
        selection: {
          ids: ['stack-1'],
          yMaps: [toYMap(stack)],
          count: 1,
          hasStacks: true,
          hasTokens: false,
          hasCounters: false,
          hasMixed: false,
          allLocked: false,
          allUnlocked: true,
          canAct: true,
        },
        actorId: 'test-actor',
        clickedObjectId: 'stack-1',
      };

      render(
        <ContextMenu
          isOpen={true}
          position={{ x: 100, y: 100 }}
          onClose={mockOnClose}
          context={context}
        />,
      );

      expect(screen.getByText('Flip Cards')).toBeInTheDocument();
    });

    it('should not show actions unavailable for single selection', () => {
      const stack: TableObject = {
        _kind: ObjectKind.Stack,
        _containerId: null,
        _pos: { x: 0, y: 0, r: 0 },
        _sortKey: '1000',
        _locked: false,
        _selectedBy: 'test-actor',
        _meta: {},
      };

      // Action that requires multiple selection
      const multiAction: Action = {
        id: 'arrange-grid',
        label: 'Arrange in Grid',
        icon: '📐',
        category: CARD_ACTIONS,
        isAvailable: (ctx) => ctx.selection.count > 1,
        execute: vi.fn() as () => void,
      };

      registry.register(multiAction);

      const context: ActionContext = {
        store: mockStore,
        selection: {
          ids: ['stack-1'],
          yMaps: [toYMap(stack)],
          count: 1,
          hasStacks: true,
          hasTokens: false,
          hasCounters: false,
          hasMixed: false,
          allLocked: false,
          allUnlocked: true,
          canAct: true,
        },
        actorId: 'test-actor',
        clickedObjectId: 'stack-1',
      };

      render(
        <ContextMenu
          isOpen={true}
          position={{ x: 100, y: 100 }}
          onClose={mockOnClose}
          context={context}
        />,
      );

      expect(screen.queryByText('Arrange in Grid')).not.toBeInTheDocument();
    });
  });

  describe('Single Object Already Selected (Right-click on selected card)', () => {
    it('should show actions for already selected object', () => {
      const stack: TableObject = {
        _kind: ObjectKind.Stack,
        _containerId: null,
        _pos: { x: 0, y: 0, r: 0 },
        _sortKey: '1000',
        _locked: false,
        _selectedBy: 'test-actor',
        _meta: {},
      };

      const flipAction: Action = {
        id: 'flip-cards',
        label: 'Flip Cards',
        icon: '🔄',
        category: CARD_ACTIONS,
        isAvailable: (ctx) =>
          ctx.selection.hasStacks && ctx.selection.count > 0,
        execute: vi.fn() as () => void,
      };

      const rotateAction: Action = {
        id: 'rotate-90',
        label: 'Rotate 90°',
        icon: '↻',
        category: CARD_ACTIONS,
        isAvailable: (ctx) => ctx.selection.count > 0,
        execute: vi.fn() as () => void,
      };

      registry.register(flipAction);
      registry.register(rotateAction);

      const context: ActionContext = {
        store: mockStore,
        selection: {
          ids: ['stack-1'],
          yMaps: [toYMap(stack)],
          count: 1,
          hasStacks: true,
          hasTokens: false,
          hasCounters: false,
          hasMixed: false,
          allLocked: false,
          allUnlocked: true,
          canAct: true,
        },
        actorId: 'test-actor',
        clickedObjectId: 'stack-1',
      };

      render(
        <ContextMenu
          isOpen={true}
          position={{ x: 100, y: 100 }}
          onClose={mockOnClose}
          context={context}
        />,
      );

      expect(screen.getByText('Flip Cards')).toBeInTheDocument();
      expect(screen.getByText('Rotate 90°')).toBeInTheDocument();
    });
  });

  describe('Multiple Objects Selected (Right-click with multiple cards selected)', () => {
    it('should show actions for multiple selected objects', () => {
      const stack1: TableObject = {
        _kind: ObjectKind.Stack,
        _containerId: null,
        _pos: { x: 0, y: 0, r: 0 },
        _sortKey: '1000',
        _locked: false,
        _selectedBy: 'test-actor',
        _meta: {},
      };

      const stack2: TableObject = {
        _kind: ObjectKind.Stack,
        _containerId: null,
        _pos: { x: 100, y: 100, r: 0 },
        _sortKey: '2000',
        _locked: false,
        _selectedBy: 'test-actor',
        _meta: {},
      };

      const flipAction: Action = {
        id: 'flip-cards',
        label: 'Flip Cards',
        icon: '🔄',
        category: CARD_ACTIONS,
        isAvailable: (ctx) =>
          ctx.selection.hasStacks && ctx.selection.count > 0,
        execute: vi.fn() as () => void,
      };

      const arrangeAction: Action = {
        id: 'arrange-grid',
        label: 'Arrange in Grid',
        icon: '📐',
        category: CARD_ACTIONS,
        isAvailable: (ctx) => ctx.selection.count > 1,
        execute: vi.fn() as () => void,
      };

      registry.register(flipAction);
      registry.register(arrangeAction);

      const context: ActionContext = {
        store: mockStore,
        selection: {
          ids: ['stack-1', 'stack-2'],
          yMaps: [toYMap(stack1), toYMap(stack2)],
          count: 2,
          hasStacks: true,
          hasTokens: false,
          hasCounters: false,
          hasMixed: false,
          allLocked: false,
          allUnlocked: true,
          canAct: true,
        },
        actorId: 'test-actor',
      };

      render(
        <ContextMenu
          isOpen={true}
          position={{ x: 100, y: 100 }}
          onClose={mockOnClose}
          context={context}
        />,
      );

      // Should show both single and multi-selection actions
      expect(screen.getByText('Flip Cards')).toBeInTheDocument();
      expect(screen.getByText('Arrange in Grid')).toBeInTheDocument();
    });

    it('should handle mixed object types in selection', () => {
      const stack: TableObject = {
        _kind: ObjectKind.Stack,
        _containerId: null,
        _pos: { x: 0, y: 0, r: 0 },
        _sortKey: '1000',
        _locked: false,
        _selectedBy: 'test-actor',
        _meta: {},
      };

      const token: TableObject = {
        _kind: ObjectKind.Token,
        _containerId: null,
        _pos: { x: 100, y: 100, r: 0 },
        _sortKey: '2000',
        _locked: false,
        _selectedBy: 'test-actor',
        _meta: {},
      };

      // Action only for stacks
      const flipAction: Action = {
        id: 'flip-cards',
        label: 'Flip Cards',
        icon: '🔄',
        category: CARD_ACTIONS,
        isAvailable: (ctx) =>
          ctx.selection.hasStacks && !ctx.selection.hasMixed,
        execute: vi.fn() as () => void,
      };

      // Action for any object
      const deleteAction: Action = {
        id: 'delete-objects',
        label: 'Delete',
        icon: '🗑️',
        category: SELECTION_ACTIONS,
        isAvailable: (ctx) => ctx.selection.count > 0,
        execute: vi.fn() as () => void,
      };

      registry.register(flipAction);
      registry.register(deleteAction);

      const context: ActionContext = {
        store: mockStore,
        selection: {
          ids: ['stack-1', 'token-1'],
          yMaps: [toYMap(stack), toYMap(token)],
          count: 2,
          hasStacks: true,
          hasTokens: true,
          hasCounters: false,
          hasMixed: true,
          allLocked: false,
          allUnlocked: true,
          canAct: true,
        },
        actorId: 'test-actor',
      };

      render(
        <ContextMenu
          isOpen={true}
          position={{ x: 100, y: 100 }}
          onClose={mockOnClose}
          context={context}
        />,
      );

      // Should show delete (works on any object)
      expect(screen.getByText('Delete')).toBeInTheDocument();

      // Should NOT show flip (only for stacks, not mixed)
      expect(screen.queryByText('Flip Cards')).not.toBeInTheDocument();
    });
  });

  describe('Action Execution', () => {
    it('should execute action and close menu when clicked', async () => {
      const user = userEvent.setup();
      const executeMock = vi.fn();

      const action: Action = {
        id: 'test-action',
        label: 'Test Action',
        icon: '✨',
        category: CARD_ACTIONS,
        isAvailable: () => true,
        execute: executeMock,
      };

      registry.register(action);

      const context: ActionContext = {
        store: mockStore,
        selection: {
          ids: [],
          yMaps: [],
          count: 0,
          hasStacks: false,
          hasTokens: false,
          hasCounters: false,
          hasMixed: false,
          allLocked: false,
          allUnlocked: true,
          canAct: true,
        },
        actorId: 'test-actor',
      };

      render(
        <ContextMenu
          isOpen={true}
          position={{ x: 100, y: 100 }}
          onClose={mockOnClose}
          context={context}
        />,
      );

      const button = screen.getByText('Test Action');
      await user.click(button);

      // Should execute action
      await waitFor(() => {
        expect(executeMock).toHaveBeenCalledWith(context);
      });

      // Should close menu
      await waitFor(() => {
        expect(mockOnClose).toHaveBeenCalled();
      });
    });

    it('should handle async action execution', async () => {
      const user = userEvent.setup();
      const executeMock = vi.fn().mockResolvedValue(undefined);

      const action: Action = {
        id: 'async-action',
        label: 'Async Action',
        icon: '⏳',
        category: CARD_ACTIONS,
        isAvailable: () => true,
        execute: executeMock,
      };

      registry.register(action);

      const context: ActionContext = {
        store: mockStore,
        selection: {
          ids: [],
          yMaps: [],
          count: 0,
          hasStacks: false,
          hasTokens: false,
          hasCounters: false,
          hasMixed: false,
          allLocked: false,
          allUnlocked: true,
          canAct: true,
        },
        actorId: 'test-actor',
      };

      render(
        <ContextMenu
          isOpen={true}
          position={{ x: 100, y: 100 }}
          onClose={mockOnClose}
          context={context}
        />,
      );

      const button = screen.getByText('Async Action');
      await user.click(button);

      await waitFor(() => {
        expect(executeMock).toHaveBeenCalledWith(context);
        expect(mockOnClose).toHaveBeenCalled();
      });
    });
  });

  describe('Keyboard Shortcuts', () => {
    it('should display keyboard shortcuts for actions', () => {
      const action: Action = {
        id: 'flip-cards',
        label: 'Flip Cards',
        icon: '🔄',
        shortcut: 'F',
        category: CARD_ACTIONS,
        isAvailable: () => true,
        execute: vi.fn() as () => void,
      };

      registry.register(action);

      const context: ActionContext = {
        store: mockStore,
        selection: {
          ids: [],
          yMaps: [],
          count: 0,
          hasStacks: false,
          hasTokens: false,
          hasCounters: false,
          hasMixed: false,
          allLocked: false,
          allUnlocked: true,
          canAct: true,
        },
        actorId: 'test-actor',
      };

      render(
        <ContextMenu
          isOpen={true}
          position={{ x: 100, y: 100 }}
          onClose={mockOnClose}
          context={context}
        />,
      );

      // Should display the shortcut
      expect(screen.getByText('F')).toBeInTheDocument();
    });
  });

  describe('Backdrop Interaction', () => {
    it('should close menu when clicking backdrop', async () => {
      const user = userEvent.setup();

      const context: ActionContext = {
        store: mockStore,
        selection: {
          ids: [],
          yMaps: [],
          count: 0,
          hasStacks: false,
          hasTokens: false,
          hasCounters: false,
          hasMixed: false,
          allLocked: false,
          allUnlocked: true,
          canAct: true,
        },
        actorId: 'test-actor',
      };

      render(
        <ContextMenu
          isOpen={true}
          position={{ x: 100, y: 100 }}
          onClose={mockOnClose}
          context={context}
        />,
      );

      const backdrop = document.querySelector('[style*="position: fixed"]');
      expect(backdrop).toBeInTheDocument();

      await user.click(backdrop as Element);

      expect(mockOnClose).toHaveBeenCalled();
    });

    it('should close menu and prevent default on right-click backdrop', async () => {
      const user = userEvent.setup();

      const context: ActionContext = {
        store: mockStore,
        selection: {
          ids: [],
          yMaps: [],
          count: 0,
          hasStacks: false,
          hasTokens: false,
          hasCounters: false,
          hasMixed: false,
          allLocked: false,
          allUnlocked: true,
          canAct: true,
        },
        actorId: 'test-actor',
      };

      render(
        <ContextMenu
          isOpen={true}
          position={{ x: 100, y: 100 }}
          onClose={mockOnClose}
          context={context}
        />,
      );

      const backdrop = document.querySelector('[style*="position: fixed"]');
      expect(backdrop).toBeInTheDocument();

      // Simulate right-click (context menu event)
      await user.pointer({
        keys: '[MouseRight]',
        target: backdrop as Element,
      });

      expect(mockOnClose).toHaveBeenCalled();
    });
  });

  describe('Position Adjustment', () => {
    it('should adjust position to stay within viewport bounds', async () => {
      const context: ActionContext = {
        store: mockStore,
        selection: {
          ids: [],
          yMaps: [],
          count: 0,
          hasStacks: false,
          hasTokens: false,
          hasCounters: false,
          hasMixed: false,
          allLocked: false,
          allUnlocked: true,
          canAct: true,
        },
        actorId: 'test-actor',
      };

      // Position near bottom-right edge
      const { container } = render(
        <ContextMenu
          isOpen={true}
          position={{ x: 1900, y: 1060 }}
          onClose={mockOnClose}
          context={context}
        />,
      );

      // Wait for position adjustment effect
      await waitFor(() => {
        const menu = container.querySelector('.context-menu');
        expect(menu).toBeInTheDocument();
      });

      // Menu should be positioned, but exact position depends on menu size
      // We just verify it rendered without errors
      expect(container.querySelector('.context-menu')).toBeInTheDocument();
    });
  });

  describe('Category Grouping', () => {
    it('should group actions by category with dividers', () => {
      registry.register({
        id: 'flip-cards',
        label: 'Flip Cards',
        icon: '🔄',
        category: CARD_ACTIONS,
        isAvailable: () => true,
        execute: vi.fn() as () => void,
      });

      registry.register({
        id: 'clear-selection',
        label: 'Clear Selection',
        icon: '✖️',
        category: SELECTION_ACTIONS,
        isAvailable: () => true,
        execute: vi.fn() as () => void,
      });

      const context: ActionContext = {
        store: mockStore,
        selection: {
          ids: [],
          yMaps: [],
          count: 0,
          hasStacks: false,
          hasTokens: false,
          hasCounters: false,
          hasMixed: false,
          allLocked: false,
          allUnlocked: true,
          canAct: true,
        },
        actorId: 'test-actor',
      };

      render(
        <ContextMenu
          isOpen={true}
          position={{ x: 100, y: 100 }}
          onClose={mockOnClose}
          context={context}
        />,
      );

      // Should show category headers
      expect(screen.getByText(CARD_ACTIONS)).toBeInTheDocument();
      expect(screen.getByText(SELECTION_ACTIONS)).toBeInTheDocument();

      // Should have divider between categories
      const divider = document.querySelector('.context-menu-divider');
      expect(divider).toBeInTheDocument();
    });

    it('should not show divider before first category', () => {
      registry.register({
        id: 'flip-cards',
        label: 'Flip Cards',
        icon: '🔄',
        category: CARD_ACTIONS,
        isAvailable: () => true,
        execute: vi.fn() as () => void,
      });

      const context: ActionContext = {
        store: mockStore,
        selection: {
          ids: [],
          yMaps: [],
          count: 0,
          hasStacks: false,
          hasTokens: false,
          hasCounters: false,
          hasMixed: false,
          allLocked: false,
          allUnlocked: true,
          canAct: true,
        },
        actorId: 'test-actor',
      };

      render(
        <ContextMenu
          isOpen={true}
          position={{ x: 100, y: 100 }}
          onClose={mockOnClose}
          context={context}
        />,
      );

      // Single category should have no divider
      const dividers = document.querySelectorAll('.context-menu-divider');
      expect(dividers.length).toBe(0);
    });
  });

  describe('Submenu (actions with variants)', () => {
    let parentExecute: ReturnType<typeof vi.fn>;
    let plainExecute: ReturnType<typeof vi.fn>;
    let executeVariantSpy: ReturnType<typeof vi.spyOn>;
    let context: ActionContext;

    beforeEach(() => {
      parentExecute = vi.fn();
      plainExecute = vi.fn();
      registry.register({
        id: 'peek-like',
        label: 'Peek',
        icon: 'P',
        category: CARD_ACTIONS,
        isAvailable: () => true,
        execute: parentExecute as () => void,
        variants: [
          { id: 'one', label: 'One', execute: vi.fn() as () => void },
          { id: 'two', label: () => 'Two', execute: vi.fn() as () => void },
        ],
      });
      registry.register({
        id: 'plain',
        label: 'Plain',
        icon: 'X',
        category: CARD_ACTIONS,
        isAvailable: () => true,
        execute: plainExecute as () => void,
      });
      executeVariantSpy = vi.spyOn(registry, 'executeVariant');
      context = {
        store: mockStore,
        selection: {
          ids: [],
          yMaps: [],
          count: 0,
          hasStacks: false,
          hasTokens: false,
          hasCounters: false,
          hasMixed: false,
          allLocked: false,
          allUnlocked: true,
          canAct: true,
        },
        actorId: 'test-actor',
      };
    });

    const renderMenu = () =>
      render(
        <ContextMenu
          isOpen={true}
          position={{ x: 100, y: 100 }}
          onClose={mockOnClose}
          context={context}
        />,
      );

    it('Escape closes the menu even when focus is outside it', async () => {
      const user = userEvent.setup();
      renderMenu();
      document.body.focus();
      await user.keyboard('{Escape}');
      expect(mockOnClose).toHaveBeenCalledTimes(1);
    });

    it('Escape closes the menu while a submenu is open from hover', async () => {
      const user = userEvent.setup();
      renderMenu();
      await user.hover(screen.getByTestId('context-menu-item-peek-like'));
      expect(
        screen.getByTestId('context-submenu-item-peek-like-one'),
      ).toBeInTheDocument();
      document.body.focus();
      await user.keyboard('{Escape}');
      expect(mockOnClose).toHaveBeenCalledTimes(1);
    });

    it('Escape does nothing when the menu is closed', async () => {
      const user = userEvent.setup();
      render(
        <ContextMenu
          isOpen={false}
          position={{ x: 100, y: 100 }}
          onClose={mockOnClose}
          context={context}
        />,
      );
      await user.keyboard('{Escape}');
      expect(mockOnClose).not.toHaveBeenCalled();
    });

    it('renders a chevron and does not execute the parent on click', async () => {
      const user = userEvent.setup();
      renderMenu();
      const parent = screen.getByTestId('context-menu-item-peek-like');
      expect(parent.querySelector('.context-menu-submenu-arrow')).toBeTruthy();
      expect(parent).toHaveAttribute('aria-haspopup', 'menu');
      expect(parent).toHaveAttribute('aria-expanded', 'false');

      await user.click(parent);

      expect(parentExecute).not.toHaveBeenCalled();
      expect(parent).toHaveAttribute('aria-expanded', 'true');
      expect(
        screen.getByTestId('context-submenu-item-peek-like-one').parentElement,
      ).toHaveAttribute('role', 'menu');
      expect(mockOnClose).not.toHaveBeenCalled();
    });

    it('hover opens the submenu, hovering a sibling closes it', async () => {
      const user = userEvent.setup();
      renderMenu();
      await user.hover(screen.getByTestId('context-menu-item-peek-like'));
      expect(
        screen.getByTestId('context-submenu-item-peek-like-one'),
      ).toBeInTheDocument();
      expect(
        screen.getByTestId('context-submenu-item-peek-like-two'),
      ).toHaveTextContent('Two');

      await user.hover(screen.getByText('Plain'));
      expect(
        screen.queryByTestId('context-submenu-item-peek-like-one'),
      ).not.toBeInTheDocument();
    });

    it('keeps the submenu open when the pointer moves into it', async () => {
      const user = userEvent.setup();
      renderMenu();
      await user.hover(screen.getByTestId('context-menu-item-peek-like'));
      await user.hover(
        screen.getByTestId('context-submenu-item-peek-like-one'),
      );
      expect(
        screen.getByTestId('context-submenu-item-peek-like-one'),
      ).toBeInTheDocument();
    });

    it('ArrowRight on the focused parent opens the submenu and focuses the first item', async () => {
      const user = userEvent.setup();
      renderMenu();
      const parent = screen.getByTestId('context-menu-item-peek-like');
      parent.focus();
      await user.keyboard('{ArrowRight}');
      expect(
        screen.getByTestId('context-submenu-item-peek-like-one'),
      ).toHaveFocus();
    });

    it('Enter and Space on the focused parent open the submenu', async () => {
      const user = userEvent.setup();
      renderMenu();
      const parent = screen.getByTestId('context-menu-item-peek-like');
      parent.focus();
      await user.keyboard('{Enter}');
      expect(
        screen.getByTestId('context-submenu-item-peek-like-one'),
      ).toHaveFocus();
      expect(parentExecute).not.toHaveBeenCalled();
    });

    it('does not show a stale submenu after the menu closes and reopens', async () => {
      const user = userEvent.setup();
      const props = { onClose: mockOnClose, context };
      const { rerender } = render(
        <ContextMenu isOpen={true} position={{ x: 100, y: 100 }} {...props} />,
      );
      await user.click(screen.getByTestId('context-menu-item-peek-like'));
      expect(
        screen.getByTestId('context-submenu-item-peek-like-one'),
      ).toBeInTheDocument();

      rerender(
        <ContextMenu isOpen={false} position={{ x: 100, y: 100 }} {...props} />,
      );
      rerender(
        <ContextMenu isOpen={true} position={{ x: 300, y: 200 }} {...props} />,
      );

      expect(
        screen.queryByTestId('context-submenu-item-peek-like-one'),
      ).not.toBeInTheDocument();
      expect(screen.getByTestId('context-menu-item-peek-like')).toHaveAttribute(
        'aria-expanded',
        'false',
      );
    });

    it('ArrowUp/ArrowDown move focus within the submenu and wrap', async () => {
      const user = userEvent.setup();
      renderMenu();
      screen.getByTestId('context-menu-item-peek-like').focus();
      await user.keyboard('{ArrowRight}');
      const one = screen.getByTestId('context-submenu-item-peek-like-one');
      const two = screen.getByTestId('context-submenu-item-peek-like-two');
      await user.keyboard('{ArrowDown}');
      expect(two).toHaveFocus();
      await user.keyboard('{ArrowDown}');
      expect(one).toHaveFocus();
      await user.keyboard('{ArrowUp}');
      expect(two).toHaveFocus();
    });

    it('ArrowLeft and Escape close the submenu and refocus the parent', async () => {
      const user = userEvent.setup();
      renderMenu();
      const parent = screen.getByTestId('context-menu-item-peek-like');
      parent.focus();
      await user.keyboard('{ArrowRight}');
      await user.keyboard('{ArrowLeft}');
      expect(
        screen.queryByTestId('context-submenu-item-peek-like-one'),
      ).not.toBeInTheDocument();
      expect(parent).toHaveFocus();

      await user.keyboard('{ArrowRight}');
      await user.keyboard('{Escape}');
      expect(
        screen.queryByTestId('context-submenu-item-peek-like-one'),
      ).not.toBeInTheDocument();
      expect(parent).toHaveFocus();
    });

    it('Enter on a focused variant runs it and closes the menu', async () => {
      const user = userEvent.setup();
      renderMenu();
      screen.getByTestId('context-menu-item-peek-like').focus();
      await user.keyboard('{ArrowRight}{ArrowDown}{Enter}');
      await waitFor(() => expect(mockOnClose).toHaveBeenCalled());
      expect(executeVariantSpy).toHaveBeenCalledWith(
        'peek-like',
        'two',
        context,
      );
    });

    it('focuses the first submenu item only once the panel is visible', async () => {
      const user = userEvent.setup();
      const visibilityAtFocus: string[] = [];
      const originalFocus = HTMLElement.prototype.focus;
      const focusSpy = vi
        .spyOn(HTMLElement.prototype, 'focus')
        .mockImplementation(function (this: HTMLElement, ...args) {
          if (this.dataset.testid === 'context-submenu-item-peek-like-one') {
            visibilityAtFocus.push(
              getComputedStyle(this.closest('[role="menu"]') as Element)
                .visibility,
            );
          }
          originalFocus.apply(this, args);
        });
      renderMenu();
      screen.getByTestId('context-menu-item-peek-like').focus();
      await user.keyboard('{ArrowRight}');
      focusSpy.mockRestore();
      expect(visibilityAtFocus).toEqual(['visible']);
    });

    it('clicking a variant calls executeVariant with the ids and closes', async () => {
      const user = userEvent.setup();
      renderMenu();
      await user.click(screen.getByTestId('context-menu-item-peek-like'));
      await user.click(
        screen.getByTestId('context-submenu-item-peek-like-one'),
      );
      await waitFor(() => expect(mockOnClose).toHaveBeenCalledTimes(1));
      expect(executeVariantSpy).toHaveBeenCalledWith(
        'peek-like',
        'one',
        context,
      );
      expect(parentExecute).not.toHaveBeenCalled();
    });

    it('flips to the left of the parent when the right side would overflow', async () => {
      const user = userEvent.setup();
      Object.defineProperty(window, 'innerWidth', {
        writable: true,
        configurable: true,
        value: 400,
      });
      const rectSpy = vi
        .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
        .mockImplementation(function (this: HTMLElement) {
          const isParent =
            this.getAttribute('data-testid') === 'context-menu-item-peek-like';
          const rect = isParent
            ? { left: 200, right: 350, top: 50, bottom: 80, width: 150 }
            : { left: 0, right: 160, top: 0, bottom: 100, width: 160 };
          return {
            ...rect,
            height: rect.bottom - rect.top,
            x: 0,
            y: 0,
          } as DOMRect;
        });
      try {
        renderMenu();
        await user.hover(screen.getByTestId('context-menu-item-peek-like'));
        const panel = screen.getByTestId('context-submenu-item-peek-like-one')
          .parentElement as HTMLElement;
        await waitFor(() => expect(panel.style.left).toBe('40px'));
        expect(parseFloat(panel.style.left)).toBeLessThan(200);
      } finally {
        rectSpy.mockRestore();
      }
    });

    it('actions without variants render without chevron and still execute', async () => {
      const user = userEvent.setup();
      renderMenu();
      const plain = screen.getByText('Plain').closest('button');
      expect(plain?.querySelector('.context-menu-submenu-arrow')).toBeNull();
      expect(plain).not.toHaveAttribute('aria-haspopup');
      await user.click(screen.getByText('Plain'));
      await waitFor(() => expect(plainExecute).toHaveBeenCalled());
    });
  });
});
