import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  render,
  screen,
  fireEvent,
  waitFor,
  act,
} from '@testing-library/react';
import { GlobalMenuBar } from './GlobalMenuBar';
import { YjsStore } from '../store/YjsStore';
import { createObject, moveObjects } from '../store/YjsActions';
import { UNTRACKED_ORIGIN } from '../store/undo';
import { ActionRegistry } from '../actions/ActionRegistry';
import { registerDefaultActions } from '../actions/registerDefaultActions';
import { buildActionContext } from '../actions/buildActionContext';
import { ObjectKind, toCardEntries } from '@cardtable2/shared';

describe('GlobalMenuBar', () => {
  let onInteractionModeChange: (mode: 'pan' | 'select') => void;
  let onCommandPaletteOpen: () => void;

  beforeEach(() => {
    onInteractionModeChange = vi.fn();
    onCommandPaletteOpen = vi.fn();
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  describe('rendering', () => {
    it('should render Command Palette button', () => {
      render(
        <GlobalMenuBar
          interactionMode="pan"
          onInteractionModeChange={onInteractionModeChange}
          onCommandPaletteOpen={onCommandPaletteOpen}
        />,
      );

      expect(screen.getByLabelText('Open command palette')).toBeInTheDocument();
    });

    it('should render Settings button', () => {
      render(
        <GlobalMenuBar
          interactionMode="pan"
          onInteractionModeChange={onInteractionModeChange}
          onCommandPaletteOpen={onCommandPaletteOpen}
        />,
      );

      expect(screen.getByLabelText('Settings and actions')).toBeInTheDocument();
    });
  });

  describe('command palette integration', () => {
    it('should call onCommandPaletteOpen when button clicked', () => {
      render(
        <GlobalMenuBar
          interactionMode="pan"
          onInteractionModeChange={onInteractionModeChange}
          onCommandPaletteOpen={onCommandPaletteOpen}
        />,
      );

      const commandButton = screen.getByLabelText('Open command palette');
      fireEvent.click(commandButton);

      expect(onCommandPaletteOpen).toHaveBeenCalledTimes(1);
    });
  });

  describe('settings menu', () => {
    it('should open settings menu when settings button clicked', async () => {
      render(
        <GlobalMenuBar
          interactionMode="pan"
          onInteractionModeChange={onInteractionModeChange}
          onCommandPaletteOpen={onCommandPaletteOpen}
        />,
      );

      const settingsButton = screen.getByLabelText('Settings and actions');
      fireEvent.click(settingsButton);

      // Wait for menu to appear
      await waitFor(() => {
        expect(screen.getByText('Interaction Mode')).toBeInTheDocument();
      });
    });

    it('should show Pan and Select options in settings menu', async () => {
      render(
        <GlobalMenuBar
          interactionMode="pan"
          onInteractionModeChange={onInteractionModeChange}
          onCommandPaletteOpen={onCommandPaletteOpen}
        />,
      );

      const settingsButton = screen.getByLabelText('Settings and actions');
      fireEvent.click(settingsButton);

      await waitFor(() => {
        expect(screen.getByText('Pan')).toBeInTheDocument();
        expect(screen.getByText('Select')).toBeInTheDocument();
      });
    });

    it('should show checkmark on active mode in settings menu', async () => {
      render(
        <GlobalMenuBar
          interactionMode="pan"
          onInteractionModeChange={onInteractionModeChange}
          onCommandPaletteOpen={onCommandPaletteOpen}
        />,
      );

      const settingsButton = screen.getByLabelText('Settings and actions');
      fireEvent.click(settingsButton);

      await waitFor(() => {
        const panButton = screen.getByText('Pan').closest('button');
        expect(panButton).toHaveTextContent('✓');
      });
    });

    it('should call onInteractionModeChange when mode clicked in menu', async () => {
      render(
        <GlobalMenuBar
          interactionMode="pan"
          onInteractionModeChange={onInteractionModeChange}
          onCommandPaletteOpen={onCommandPaletteOpen}
        />,
      );

      const settingsButton = screen.getByLabelText('Settings and actions');
      fireEvent.click(settingsButton);

      await waitFor(() => {
        expect(screen.getByText('Select')).toBeInTheDocument();
      });

      const selectButton = screen.getByText('Select').closest('button');
      if (selectButton) {
        fireEvent.click(selectButton);
      }

      expect(onInteractionModeChange).toHaveBeenCalledWith('select');
    });
  });

  describe('keyboard shortcuts', () => {
    it('should switch to select mode when V key pressed', () => {
      render(
        <GlobalMenuBar
          interactionMode="pan"
          onInteractionModeChange={onInteractionModeChange}
          onCommandPaletteOpen={onCommandPaletteOpen}
        />,
      );

      fireEvent.keyDown(window, { key: 'v' });

      expect(onInteractionModeChange).toHaveBeenCalledWith('select');
    });

    it('should switch to select mode when uppercase V pressed', () => {
      render(
        <GlobalMenuBar
          interactionMode="pan"
          onInteractionModeChange={onInteractionModeChange}
          onCommandPaletteOpen={onCommandPaletteOpen}
        />,
      );

      fireEvent.keyDown(window, { key: 'V' });

      expect(onInteractionModeChange).toHaveBeenCalledWith('select');
    });

    it('should temporarily switch to pan mode when Space pressed', () => {
      render(
        <GlobalMenuBar
          interactionMode="select"
          onInteractionModeChange={onInteractionModeChange}
          onCommandPaletteOpen={onCommandPaletteOpen}
        />,
      );

      fireEvent.keyDown(window, { key: ' ' });

      expect(onInteractionModeChange).toHaveBeenCalledWith('pan');
    });

    it('should return to previous mode when Space released', () => {
      render(
        <GlobalMenuBar
          interactionMode="select"
          onInteractionModeChange={onInteractionModeChange}
          onCommandPaletteOpen={onCommandPaletteOpen}
        />,
      );

      fireEvent.keyDown(window, { key: ' ' });
      expect(onInteractionModeChange).toHaveBeenCalledWith('pan');

      vi.clearAllMocks();

      fireEvent.keyUp(window, { key: ' ' });
      expect(onInteractionModeChange).toHaveBeenCalledWith('select');
    });

    it('should not trigger shortcuts when typing in input', () => {
      render(
        <GlobalMenuBar
          interactionMode="pan"
          onInteractionModeChange={onInteractionModeChange}
          onCommandPaletteOpen={onCommandPaletteOpen}
        />,
      );

      const input = document.createElement('input');
      document.body.appendChild(input);

      fireEvent.keyDown(input, { key: 'v' });

      expect(onInteractionModeChange).not.toHaveBeenCalled();

      document.body.removeChild(input);
    });

    it('should not trigger shortcuts when typing in textarea', () => {
      render(
        <GlobalMenuBar
          interactionMode="pan"
          onInteractionModeChange={onInteractionModeChange}
          onCommandPaletteOpen={onCommandPaletteOpen}
        />,
      );

      const textarea = document.createElement('textarea');
      document.body.appendChild(textarea);

      fireEvent.keyDown(textarea, { key: ' ' });

      expect(onInteractionModeChange).not.toHaveBeenCalled();

      document.body.removeChild(textarea);
    });
  });

  describe('undo / redo', () => {
    let store: YjsStore;
    let unregister: () => void;
    let id: string;

    const renderBar = () => {
      const actionContext = buildActionContext(store, []);
      render(
        <GlobalMenuBar
          actionContext={actionContext}
          interactionMode="pan"
          onInteractionModeChange={onInteractionModeChange}
          onCommandPaletteOpen={onCommandPaletteOpen}
        />,
      );
    };

    beforeEach(() => {
      store = new YjsStore('menu-bar-test');
      unregister = registerDefaultActions();
      store.getDoc().transact(() => {
        id = createObject(store, {
          kind: ObjectKind.Stack,
          pos: { x: 0, y: 0, r: 0 },
          cards: toCardEntries(['a']),
          faceUp: true,
        });
      }, UNTRACKED_ORIGIN);
    });

    afterEach(() => {
      unregister();
      ActionRegistry.getInstance().clear();
      vi.unstubAllGlobals();
    });

    it('disables both buttons when there is nothing to undo or redo', () => {
      renderBar();
      expect(screen.getByLabelText('Undo')).toBeDisabled();
      expect(screen.getByLabelText('Redo')).toBeDisabled();
    });

    it('undo and redo buttons run the actions and track availability', async () => {
      renderBar();
      act(() => {
        moveObjects(store, [{ id, pos: { x: 50, y: 0, r: 0 } }]);
      });
      expect(screen.getByLabelText('Undo')).toBeEnabled();
      expect(screen.getByLabelText('Redo')).toBeDisabled();

      fireEvent.click(screen.getByLabelText('Undo'));
      await waitFor(() => expect(screen.getByLabelText('Redo')).toBeEnabled());
      expect(store.getObjectYMap(id)?.get('_pos')).toEqual({
        x: 0,
        y: 0,
        r: 0,
      });
      expect(screen.getByLabelText('Undo')).toBeDisabled();

      fireEvent.click(screen.getByLabelText('Redo'));
      await waitFor(() => expect(screen.getByLabelText('Undo')).toBeEnabled());
      expect(store.getObjectYMap(id)?.get('_pos')).toEqual({
        x: 50,
        y: 0,
        r: 0,
      });
    });

    it('Ctrl+Y redoes off-Mac', async () => {
      vi.stubGlobal('navigator', { platform: 'Win32' });
      renderBar();
      act(() => {
        moveObjects(store, [{ id, pos: { x: 50, y: 0, r: 0 } }]);
        store.undo();
      });
      fireEvent.keyDown(window, { key: 'y', ctrlKey: true });
      await waitFor(() =>
        expect(store.getObjectYMap(id)?.get('_pos')).toEqual({
          x: 50,
          y: 0,
          r: 0,
        }),
      );
    });

    it('Ctrl+Y in a contentEditable element does not redo', async () => {
      vi.stubGlobal('navigator', { platform: 'Win32' });
      renderBar();
      act(() => {
        moveObjects(store, [{ id, pos: { x: 50, y: 0, r: 0 } }]);
        store.undo();
      });
      const editable = document.createElement('div');
      // jsdom does not implement isContentEditable
      Object.defineProperty(editable, 'isContentEditable', { value: true });
      document.body.appendChild(editable);
      fireEvent.keyDown(editable, { key: 'y', ctrlKey: true });
      await new Promise((r) => setTimeout(r, 20));
      expect(store.canRedo()).toBe(true);
      editable.remove();
    });

    it('Ctrl+Y does nothing on Mac', async () => {
      vi.stubGlobal('navigator', { platform: 'MacIntel' });
      renderBar();
      act(() => {
        moveObjects(store, [{ id, pos: { x: 50, y: 0, r: 0 } }]);
        store.undo();
      });
      fireEvent.keyDown(window, { key: 'y', ctrlKey: true });
      await new Promise((r) => setTimeout(r, 20));
      expect(store.canRedo()).toBe(true);
    });
  });
});
