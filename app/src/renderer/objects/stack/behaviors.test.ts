import { describe, it, expect, vi, beforeEach, type Mock } from 'vitest';
import { StackBehaviors } from './behaviors';
import {
  ObjectKind,
  toCardEntries,
  type StackObject,
} from '@cardtable2/shared';
import type { RenderContext } from '../types';
import { Text, Container, type TextOptions } from 'pixi.js';
import type { TextureLoader } from '../../services/TextureLoader';

// Helper to create test stack objects with all required properties
function createTestStack(overrides?: Partial<StackObject>): StackObject {
  return {
    _kind: ObjectKind.Stack,
    _pos: { x: 0, y: 0, r: 0 },
    _containerId: null,
    _sortKey: '0',
    _locked: false,
    _selectedBy: null,
    _meta: {},
    _cards: toCardEntries(['card1']),
    _faceUp: true,
    ...overrides,
  };
}

describe('Stack Behaviors - Visual Rendering', () => {
  let mockContext: RenderContext;
  let mockCreateText: Mock<(options: TextOptions) => Text>;
  let mockCreateKindLabel: Mock<(text: string) => Text>;
  let mockScaleStrokeWidth: Mock<(baseWidth: number) => number>;

  beforeEach(() => {
    mockCreateText = vi.fn((options: TextOptions) => {
      const text = new Text({ ...options });
      text.resolution = 6; // Simulated zoom-aware resolution
      return text;
    });

    mockCreateKindLabel = vi.fn((textString: string) => {
      const text = new Text({
        text: textString,
        style: {
          fontSize: 24,
          fill: 0xffffff,
          stroke: { color: 0x000000, width: 2 },
        },
      });
      text.anchor.set(0.5);
      return text;
    });

    mockScaleStrokeWidth = vi.fn((baseWidth: number) => {
      // Simulate sqrt counter-scaling at 4x zoom
      // baseWidth / sqrt(4) = baseWidth / 2
      return Math.max(0.5, baseWidth / 2);
    });

    mockContext = {
      isSelected: false,
      isHovered: false,
      isDragging: false,
      dragActionPreview: null,
      isStackTarget: false,
      isAttachTarget: false,
      cameraScale: 4.0,
      createText: mockCreateText,
      createKindLabel: mockCreateKindLabel,
      scaleStrokeWidth: mockScaleStrokeWidth,
    };
  });

  describe('Drag action preview label', () => {
    it.each(['stack', 'attach'] as const)(
      'draws the %s label below the card so it cannot overprint a zone label above',
      (preview) => {
        const container = StackBehaviors.render(createTestStack(), {
          ...mockContext,
          dragActionPreview: preview,
        });

        const label = container.children.find(
          (c): c is Text =>
            c instanceof Text &&
            c.text === (preview === 'stack' ? 'Stack' : 'Attach'),
        );
        expect(label).toBeDefined();
        expect(label!.anchor.y).toBe(0);
        expect(label!.y).toBeGreaterThan(44);
      },
    );
  });

  describe('3D Effect Rendering', () => {
    it('renders 3D offset rectangle for stacks with 2+ cards', () => {
      const stack = createTestStack({
        _cards: toCardEntries(['card1', 'card2']),
      });

      const container = StackBehaviors.render(stack, mockContext);

      expect(container).toBeInstanceOf(Container);
      // 3D effect uses counter-scaled stroke width
      expect(mockScaleStrokeWidth).toHaveBeenCalledWith(1);
    });

    it('does not render 3D effect for single-card stacks', () => {
      const singleStack = createTestStack();

      const container = StackBehaviors.render(singleStack, mockContext);

      expect(container).toBeInstanceOf(Container);
      // Single card should call scaleStrokeWidth only once (for main border)
      // Not twice (would include 3D effect)
      const strokeCalls = mockScaleStrokeWidth.mock.calls.length;
      expect(strokeCalls).toBe(1); // Only main card border
    });

    it('3D effect stroke width counter-scales with zoom', () => {
      const stack = createTestStack({
        _cards: toCardEntries(['card1', 'card2']),
      });

      StackBehaviors.render(stack, mockContext);

      // 3D effect should use 1px base width, counter-scaled
      expect(mockScaleStrokeWidth).toHaveBeenCalledWith(1);
    });
  });

  describe('Count Badge Rendering', () => {
    it('renders count badge for stacks with 2+ cards', () => {
      const stack = createTestStack({
        _cards: toCardEntries(['card1', 'card2']),
      });

      StackBehaviors.render(stack, mockContext);

      // Count badge should create text showing "2"
      expect(mockCreateText).toHaveBeenCalledWith(
        expect.objectContaining({
          text: '2',
        }),
      );
    });

    it('does not render count badge for single-card stacks', () => {
      const singleStack = createTestStack();
      // Mock gameAssets and textureLoader so fallback text is shown
      const gameAssets: RenderContext['gameAssets'] = {
        packs: [],
        cards: {
          card1: {
            name: '',
            type: 'player',
            face: '/api/card-image/pack1/card1-face.jpg',
          },
        },
        cardTypes: {
          player: { back: '/api/card-image/pack1/player-back.jpg' },
        },
        cardSets: {},
        tokens: {},
        counters: {},
        mats: {},
        tokenTypes: {},
        statusTypes: {},
        modifierStats: {},
        iconTypes: {},
      };
      const textureLoader: Partial<RenderContext['textureLoader']> = {
        load: vi.fn(),
        get: vi.fn(() => undefined),
        has: vi.fn(() => false),
        shouldShowFallback: vi.fn(() => true),
        isSlowLoading: vi.fn(() => false),
        hasFailed: vi.fn(() => false),
      };
      const contextWithAssets = {
        ...mockContext,
        gameAssets,
        textureLoader: textureLoader as TextureLoader,
      };

      StackBehaviors.render(singleStack, contextWithAssets);

      // Count badge text should not be created for single cards
      // But card code text IS created for placeholders via createKindLabel
      expect(mockCreateKindLabel).toHaveBeenCalledOnce();
      expect(mockCreateKindLabel).toHaveBeenCalledWith('card1');
      expect(mockCreateText).not.toHaveBeenCalled();
    });

    it('count badge text uses zoom-aware resolution', () => {
      const stack = createTestStack({
        _cards: toCardEntries(['card1', 'card2']),
      });

      StackBehaviors.render(stack, mockContext);

      // Verify createText was called (not new Text())
      expect(mockCreateText).toHaveBeenCalled();

      // Verify it was called with text options
      const call = mockCreateText.mock.calls[0];
      expect(call[0]).toHaveProperty('text');
      expect(call[0]).toHaveProperty('style');
    });

    it('count badge displays correct count for large stacks', () => {
      const largeStack = createTestStack({ _cards: Array(52).fill('card') });

      StackBehaviors.render(largeStack, mockContext);

      expect(mockCreateText).toHaveBeenCalledWith(
        expect.objectContaining({
          text: '52',
        }),
      );
    });

    it('count badge has counter-scaled stroke width', () => {
      const stack = createTestStack({
        _cards: toCardEntries(['card1', 'card2']),
      });

      StackBehaviors.render(stack, mockContext);

      // Badge should use 1px base width for its border
      expect(mockScaleStrokeWidth).toHaveBeenCalledWith(1);
    });
  });

  describe('Unstack Handle Rendering', () => {
    it('renders unstack handle for stacks with 2+ cards', () => {
      const stack = createTestStack({
        _cards: toCardEntries(['card1', 'card2']),
      });

      const container = StackBehaviors.render(stack, mockContext);

      // Unstack handle should be rendered as a Graphics child (icon graphics)
      // The container should have children (base graphic + badge text + icon graphics)
      expect(container.children.length).toBeGreaterThan(0);
    });

    it('does not render unstack handle for single-card stacks', () => {
      const singleStack = createTestStack();
      // Mock gameAssets and textureLoader so fallback text is shown
      const gameAssets: RenderContext['gameAssets'] = {
        packs: [],
        cards: {
          card1: {
            name: '',
            type: 'player',
            face: '/api/card-image/pack1/card1-face.jpg',
          },
        },
        cardTypes: {
          player: { back: '/api/card-image/pack1/player-back.jpg' },
        },
        cardSets: {},
        tokens: {},
        counters: {},
        mats: {},
        tokenTypes: {},
        statusTypes: {},
        modifierStats: {},
        iconTypes: {},
      };
      const textureLoader: Partial<RenderContext['textureLoader']> = {
        load: vi.fn(),
        get: vi.fn(() => undefined),
        has: vi.fn(() => false),
        shouldShowFallback: vi.fn(() => true),
        isSlowLoading: vi.fn(() => false),
        hasFailed: vi.fn(() => false),
      };
      const contextWithAssets = {
        ...mockContext,
        gameAssets,
        textureLoader: textureLoader as TextureLoader,
      };

      StackBehaviors.render(singleStack, contextWithAssets);

      // Unstack handle text should not be created for single cards
      // But card code text IS created for placeholders via createKindLabel
      expect(mockCreateKindLabel).toHaveBeenCalledOnce();
      expect(mockCreateKindLabel).toHaveBeenCalledWith('card1');
      expect(mockCreateText).not.toHaveBeenCalled();
    });

    it('unstack handle uses zoom-aware stroke scaling', () => {
      const stack = createTestStack({
        _cards: toCardEntries(['card1', 'card2']),
      });

      StackBehaviors.render(stack, mockContext);

      // Verify scaleStrokeWidth was called for the icon strokes
      // The icon has multiple stroke calls (box outline + arrow lines)
      expect(mockScaleStrokeWidth).toHaveBeenCalled();
    });
  });

  describe('Main Card Border', () => {
    it('uses counter-scaled stroke width for unselected cards', () => {
      const stack = createTestStack();

      StackBehaviors.render(stack, {
        ...mockContext,
        isSelected: false,
      });

      // Unselected: 2px base width
      expect(mockScaleStrokeWidth).toHaveBeenCalledWith(2);
    });

    it('uses thicker counter-scaled stroke width for selected cards', () => {
      const stack = createTestStack();

      StackBehaviors.render(stack, {
        ...mockContext,
        isSelected: true,
      });

      // Selected: 4px base width
      expect(mockScaleStrokeWidth).toHaveBeenCalledWith(4);
    });
  });

  describe('Face-Down State Rendering', () => {
    it('renders diagonal line pattern for face-down stacks', () => {
      const faceDownStack = createTestStack({ _faceUp: false });

      StackBehaviors.render(faceDownStack, mockContext);

      // Face-down pattern uses 2px base width for diagonal lines
      expect(mockScaleStrokeWidth).toHaveBeenCalledWith(2);
    });

    it('does not render diagonal pattern for face-up stacks', () => {
      const faceUpStack = createTestStack({ _faceUp: true });

      StackBehaviors.render(faceUpStack, mockContext);

      // Only one stroke call (main border), not two (would include face-down lines)
      const strokeCalls = mockScaleStrokeWidth.mock.calls.filter(
        (call: [number]) => call[0] === 2,
      );
      expect(strokeCalls.length).toBe(1); // Only main border
    });

    it('face-down pattern strokes counter-scale with zoom', () => {
      const faceDownStack = createTestStack({ _faceUp: false });

      StackBehaviors.render(faceDownStack, mockContext);

      // Pattern lines should use scaleStrokeWidth helper
      expect(mockScaleStrokeWidth).toHaveBeenCalledWith(2);
    });
  });

  describe('Complex Scenarios', () => {
    it('renders all visual elements for multi-card face-down stack', () => {
      const complexStack = createTestStack({
        _cards: toCardEntries(['card1', 'card2', 'card3']),
        _faceUp: false,
      });
      // Mock gameAssets and textureLoader so fallback text is shown
      const gameAssets: RenderContext['gameAssets'] = {
        packs: [],
        cards: {
          card1: {
            name: '',
            type: 'player',
            face: '/api/card-image/pack1/card1-face.jpg',
          },
        },
        cardTypes: {
          player: { back: '/api/card-image/pack1/player-back.jpg' },
        },
        cardSets: {},
        tokens: {},
        counters: {},
        mats: {},
        tokenTypes: {},
        statusTypes: {},
        modifierStats: {},
        iconTypes: {},
      };
      const textureLoader: Partial<RenderContext['textureLoader']> = {
        load: vi.fn(),
        get: vi.fn(() => undefined),
        has: vi.fn(() => false),
        shouldShowFallback: vi.fn(() => true),
        isSlowLoading: vi.fn(() => false),
        hasFailed: vi.fn(() => false),
      };
      const contextWithAssets = {
        ...mockContext,
        gameAssets,
        textureLoader: textureLoader as TextureLoader,
      };

      mockScaleStrokeWidth.mockClear();
      mockCreateText.mockClear();

      StackBehaviors.render(complexStack, contextWithAssets);

      // Should call scaleStrokeWidth for:
      // 1. 3D effect border (1px)
      // 2. Main card border (2px)
      // 3. Face-down pattern (2px)
      // 4. Badge border (1px)
      // Note: Icon strokes use fixed width (1.5px), not scaled
      expect(mockScaleStrokeWidth).toHaveBeenCalledTimes(4);

      // Should call createKindLabel for:
      // 1. Card code text ("card1") on placeholder
      expect(mockCreateKindLabel).toHaveBeenCalledOnce();
      expect(mockCreateKindLabel).toHaveBeenCalledWith('card1');

      // Should call createText for:
      // 1. Count badge ("3")
      // Note: Unstack handle now uses Graphics instead of text
      expect(mockCreateText).toHaveBeenCalledOnce();
    });

    it('renders minimal visuals for single face-up card', () => {
      const minimalStack = createTestStack({ _faceUp: true });
      // Mock gameAssets and textureLoader so fallback text is shown
      const gameAssets: RenderContext['gameAssets'] = {
        packs: [],
        cards: {
          card1: {
            name: '',
            type: 'player',
            face: '/api/card-image/pack1/card1-face.jpg',
          },
        },
        cardTypes: {
          player: { back: '/api/card-image/pack1/player-back.jpg' },
        },
        cardSets: {},
        tokens: {},
        counters: {},
        mats: {},
        tokenTypes: {},
        statusTypes: {},
        modifierStats: {},
        iconTypes: {},
      };
      const textureLoader: Partial<RenderContext['textureLoader']> = {
        load: vi.fn(),
        get: vi.fn(() => undefined),
        has: vi.fn(() => false),
        shouldShowFallback: vi.fn(() => true),
        isSlowLoading: vi.fn(() => false),
        hasFailed: vi.fn(() => false),
      };
      const contextWithAssets = {
        ...mockContext,
        gameAssets,
        textureLoader: textureLoader as TextureLoader,
      };

      mockScaleStrokeWidth.mockClear();
      mockCreateText.mockClear();
      mockCreateKindLabel.mockClear();

      StackBehaviors.render(minimalStack, contextWithAssets);

      // Should only call scaleStrokeWidth once (main border)
      expect(mockScaleStrokeWidth).toHaveBeenCalledTimes(1);

      // Card code text should be created for placeholder via createKindLabel
      expect(mockCreateKindLabel).toHaveBeenCalledOnce();
      expect(mockCreateKindLabel).toHaveBeenCalledWith('card1');
      expect(mockCreateText).not.toHaveBeenCalled();
    });
  });

  describe('getBounds', () => {
    it('returns correct bounds for stack', () => {
      const stack = createTestStack({ _pos: { x: 100, y: 200, r: 0 } });

      const bounds = StackBehaviors.getBounds(stack);

      // STACK_WIDTH = 63, STACK_HEIGHT = 88
      expect(bounds).toEqual({
        minX: 100 - 63 / 2,
        minY: 200 - 88 / 2,
        maxX: 100 + 63 / 2,
        maxY: 200 + 88 / 2,
      });
    });
  });

  describe('getShadowConfig', () => {
    it('returns correct shadow config for stack', () => {
      const stack = createTestStack();

      const shadowConfig = StackBehaviors.getShadowConfig(stack);

      expect(shadowConfig).toEqual({
        width: 63,
        height: 88,
        shape: 'rect',
        borderRadius: 12,
      });
    });
  });

  describe('Image Loading', () => {
    let mockTextureLoader: {
      load: Mock<(url: string) => Promise<{ width: number; height: number }>>;
      get: Mock<(url: string) => { width: number; height: number } | undefined>;
      has: Mock<(url: string) => boolean>;
      shouldShowFallback: Mock<(url: string) => boolean>;
      isSlowLoading: Mock<(url: string) => boolean>;
      hasFailed: Mock<(url: string) => boolean>;
    };
    let mockTexture: { width: number; height: number };
    let mockOnTextureLoaded: Mock<(url: string) => void>;

    beforeEach(() => {
      mockTexture = { width: 300, height: 420 };
      mockTextureLoader = {
        load: vi.fn().mockResolvedValue(mockTexture),
        get: vi.fn(),
        has: vi.fn(),
        shouldShowFallback: vi.fn(() => false),
        isSlowLoading: vi.fn(() => false),
        hasFailed: vi.fn(() => false),
      };
      mockOnTextureLoaded = vi.fn();

      mockContext = {
        objectId: 'stack-1',
        isSelected: false,
        isHovered: false,
        isDragging: false,
        dragActionPreview: null,
        isStackTarget: false,
        isAttachTarget: false,
        cameraScale: 1,
        createText: mockCreateText,
        createKindLabel: mockCreateKindLabel,
        scaleStrokeWidth: mockScaleStrokeWidth,
        gameAssets: {
          packs: [],
          cards: {
            'card-1': {
              name: '',
              face: '/api/card-image/pack1/card-1-face.jpg',
              back: '/api/card-image/pack1/card-1-back.jpg',
              type: 'player',
            },
          },
          cardTypes: {
            player: {
              back: '/api/card-image/pack1/player-back.jpg',
            },
          },
          cardSets: {},
          tokens: {},
          counters: {},
          mats: {},
          tokenTypes: {},
          statusTypes: {},
          modifierStats: {},
          iconTypes: {},
        },
        textureLoader: mockTextureLoader as unknown as TextureLoader,
        onTextureLoaded: mockOnTextureLoaded,
      };
    });

    it('should render sprite when texture is cached (face-up)', () => {
      // Arrange
      const stack = createTestStack({
        _cards: toCardEntries(['card-1']),
        _faceUp: true,
      });
      mockTextureLoader.get.mockReturnValue(mockTexture);

      // Act
      const visual = StackBehaviors.render(stack, mockContext);

      // Assert
      expect(visual).toBeInstanceOf(Container);
      expect(mockTextureLoader.get).toHaveBeenCalledWith(
        '/api/card-image/pack1/card-1-face.jpg',
      );
      expect(mockTextureLoader.load).not.toHaveBeenCalled(); // Should use cached texture
    });

    it('should render sprite when texture is cached (face-down with card back)', () => {
      // Arrange
      const stack = createTestStack({
        _cards: toCardEntries(['card-1']),
        _faceUp: false,
      });
      mockTextureLoader.get.mockReturnValue(mockTexture);

      // Act
      const visual = StackBehaviors.render(stack, mockContext);

      // Assert
      expect(visual).toBeInstanceOf(Container);
      expect(mockTextureLoader.get).toHaveBeenCalledWith(
        '/api/card-image/pack1/card-1-back.jpg',
      );
    });

    it('should render sprite when texture is cached (face-down with type back)', () => {
      // Arrange
      const stack = createTestStack({
        _cards: toCardEntries(['card-1']),
        _faceUp: false,
      });
      // Create new context with card back removed to test type fallback
      const contextWithoutCardBack = {
        ...mockContext,
        gameAssets: {
          ...mockContext.gameAssets!,
          cards: {
            'card-1': {
              name: '',
              face: '/api/card-image/pack1/card-1-face.jpg',
              type: 'player',
            },
          },
        },
      } as RenderContext;
      mockTextureLoader.get.mockReturnValue(mockTexture);

      // Act
      const visual = StackBehaviors.render(stack, contextWithoutCardBack);

      // Assert
      expect(visual).toBeInstanceOf(Container);
      expect(mockTextureLoader.get).toHaveBeenCalledWith(
        '/api/card-image/pack1/player-back.jpg',
      );
    });

    it('should render placeholder when texture not cached', () => {
      // Arrange
      const stack = createTestStack({
        _cards: toCardEntries(['card-1']),
        _faceUp: true,
      });
      mockTextureLoader.get.mockReturnValue(undefined); // Not cached

      // Act
      const visual = StackBehaviors.render(stack, mockContext);

      // Assert
      expect(visual).toBeInstanceOf(Container);
      expect(mockTextureLoader.get).toHaveBeenCalledWith(
        '/api/card-image/pack1/card-1-face.jpg',
      );
      // Visual should still be created with placeholder graphics
      expect(visual.children.length).toBeGreaterThan(0);
    });

    it('should trigger async load when texture not cached', () => {
      // Arrange
      const stack = createTestStack({
        _cards: toCardEntries(['card-1']),
        _faceUp: true,
      });
      mockTextureLoader.get.mockReturnValue(undefined);

      // Act
      StackBehaviors.render(stack, mockContext);

      // Assert
      expect(mockTextureLoader.load).toHaveBeenCalledWith(
        '/api/card-image/pack1/card-1-face.jpg',
      );
    });

    it('should call onTextureLoaded callback when texture loads', async () => {
      // Arrange
      const stack = createTestStack({
        _cards: toCardEntries(['card-1']),
        _faceUp: true,
      });
      mockTextureLoader.get.mockReturnValue(undefined);

      // Act
      StackBehaviors.render(stack, mockContext);

      // Wait for async texture load to complete
      await vi.waitFor(() => {
        expect(mockOnTextureLoaded).toHaveBeenCalledWith(
          '/api/card-image/pack1/card-1-face.jpg',
        );
      });
    });

    it('should handle missing gameAssets gracefully', () => {
      // Arrange
      const stack = createTestStack({
        _cards: toCardEntries(['card-1']),
        _faceUp: true,
      });
      const contextWithoutAssets = {
        ...mockContext,
        gameAssets: undefined,
      } as RenderContext;

      // Act
      const visual = StackBehaviors.render(stack, contextWithoutAssets);

      // Assert - Should render placeholder without crashing
      expect(visual).toBeInstanceOf(Container);
      expect(mockTextureLoader.get).not.toHaveBeenCalled();
      expect(mockTextureLoader.load).not.toHaveBeenCalled();
    });

    it('should handle missing card definition gracefully', () => {
      // Arrange
      const stack = createTestStack({
        _cards: toCardEntries(['unknown-card']),
        _faceUp: true,
      });

      // Act
      const visual = StackBehaviors.render(stack, mockContext);

      // Assert - Should render placeholder without crashing
      expect(visual).toBeInstanceOf(Container);
      expect(mockTextureLoader.get).not.toHaveBeenCalled();
      expect(mockTextureLoader.load).not.toHaveBeenCalled();
    });

    it('should handle texture load failure gracefully', async () => {
      // Arrange
      const stack = createTestStack({
        _cards: toCardEntries(['card-1']),
        _faceUp: true,
      });
      mockTextureLoader.get.mockReturnValue(undefined);
      mockTextureLoader.load.mockRejectedValue(new Error('Network error'));

      // Act
      StackBehaviors.render(stack, mockContext);

      // Wait for async operation
      await new Promise((resolve) => setTimeout(resolve, 10));

      // Assert - Should call onTextureLoaded on error to trigger re-render with fallback text
      expect(mockOnTextureLoaded).toHaveBeenCalledWith(
        '/api/card-image/pack1/card-1-face.jpg',
      );
    });

    it('should not trigger load if no textureLoader provided', () => {
      // Arrange
      const stack = createTestStack({
        _cards: toCardEntries(['card-1']),
        _faceUp: true,
      });
      const contextWithoutLoader = {
        ...mockContext,
        textureLoader: undefined,
      } as RenderContext;

      // Act
      const visual = StackBehaviors.render(stack, contextWithoutLoader);

      // Assert
      expect(visual).toBeInstanceOf(Container);
      expect(mockTextureLoader.load).not.toHaveBeenCalled();
    });

    it('should not trigger load if no onTextureLoaded callback provided', () => {
      // Arrange
      const stack = createTestStack({
        _cards: toCardEntries(['card-1']),
        _faceUp: true,
      });
      const contextWithoutCallback = {
        ...mockContext,
        onTextureLoaded: undefined,
      } as RenderContext;
      mockTextureLoader.get.mockReturnValue(undefined);

      // Act
      const visual = StackBehaviors.render(stack, contextWithoutCallback);

      // Assert
      expect(visual).toBeInstanceOf(Container);
      expect(mockTextureLoader.load).not.toHaveBeenCalled();
    });

    it('should handle empty cards array', () => {
      // Arrange
      const stack = createTestStack({
        _cards: toCardEntries([]),
        _faceUp: true,
      });

      // Act
      const visual = StackBehaviors.render(stack, mockContext);

      // Assert - Should render placeholder without crashing
      expect(visual).toBeInstanceOf(Container);
      expect(mockTextureLoader.get).not.toHaveBeenCalled();
    });

    it('should handle missing back image gracefully', () => {
      // Arrange
      const stack = createTestStack({
        _cards: toCardEntries(['card-1']),
        _faceUp: false,
      });
      // Create context without back images
      const contextWithoutBacks = {
        ...mockContext,
        gameAssets: {
          ...mockContext.gameAssets!,
          cards: {
            'card-1': {
              name: '',
              face: '/api/card-image/pack1/card-1-face.jpg',
              type: 'player',
            },
          },
          cardTypes: {},
        },
      } as RenderContext;

      // Act
      const visual = StackBehaviors.render(stack, contextWithoutBacks);

      // Assert - Should render placeholder
      expect(visual).toBeInstanceOf(Container);
      expect(mockTextureLoader.get).not.toHaveBeenCalled();
      expect(mockTextureLoader.load).not.toHaveBeenCalled();
    });
  });

  describe('capabilities', () => {
    it('has correct capability flags', () => {
      expect(StackBehaviors.capabilities).toEqual({
        canFlip: true,
        canRotate: true,
        canStack: true,
        canUnstack: true,
        canLock: true,
      });
    });
  });

  describe('Attachment Rendering', () => {
    let mockTextureLoader: {
      load: ReturnType<typeof vi.fn>;
      get: ReturnType<typeof vi.fn>;
      has: ReturnType<typeof vi.fn>;
      shouldShowFallback: ReturnType<typeof vi.fn>;
      isSlowLoading: ReturnType<typeof vi.fn>;
      hasFailed: ReturnType<typeof vi.fn>;
    };
    let mockOnTextureLoaded: ReturnType<typeof vi.fn>;
    let contextWithAssets: RenderContext;
    let mockTexture: { width: number; height: number };

    // Override createText for attachment tests to avoid PixiJS canvas measurement.
    // The modifier renderer reads text.width to size the bar background, which
    // triggers CanvasTextMetrics in a real Text object and fails without a canvas.
    const attachmentCreateText = vi.fn((options: TextOptions) => {
      const text = new Text({ ...options });
      text.resolution = 6;
      // Provide a fixed width so renderModifiers can measure the bar
      Object.defineProperty(text, 'width', { value: 40, writable: true });
      return text;
    });

    beforeEach(() => {
      attachmentCreateText.mockClear();
      mockTexture = { width: 64, height: 64 };
      mockOnTextureLoaded = vi.fn();
      mockTextureLoader = {
        load: vi.fn().mockResolvedValue(mockTexture),
        get: vi.fn(),
        has: vi.fn(() => false),
        shouldShowFallback: vi.fn(() => false),
        isSlowLoading: vi.fn(() => false),
        hasFailed: vi.fn(() => false),
      };

      contextWithAssets = {
        ...mockContext,
        createText: attachmentCreateText,
        objectId: 'stack-1',
        gameAssets: {
          packs: [],
          cards: {
            card1: {
              name: '',
              type: 'player',
              face: '/card1-face.jpg',
            },
          },
          cardTypes: {
            player: { back: '/player-back.jpg' },
          },
          cardSets: {},
          tokens: {},
          counters: {},
          mats: {},
          tokenTypes: {
            damage: { name: 'Damage', image: '/tokens/damage.png' },
            threat: { name: 'Threat', image: '/tokens/threat.png' },
          },
          statusTypes: {
            stunned: {
              name: 'Stunned',
              image: '/status/stunned.png',
              width: 48,
              height: 12,
            },
            confused: {
              name: 'Confused',
              image: '/status/confused.png',
              countable: true,
            },
          },
          modifierStats: {
            THW: {
              code: 'THW',
              name: 'Thwart',
              positiveColor: 0x4caf50,
              negativeColor: 0xf44336,
            },
          },
          iconTypes: {
            retaliate: {
              name: 'Retaliate',
              image: '/icons/retaliate.png',
            },
          },
        },
        textureLoader: mockTextureLoader as unknown as TextureLoader,
        onTextureLoaded: mockOnTextureLoaded,
      } as RenderContext;
    });

    it('should not render attachments when no _meta present', () => {
      const stack = createTestStack({ _meta: {} });

      const container = StackBehaviors.render(stack, contextWithAssets);

      // Should still render the card, just no attachment containers
      expect(container).toBeInstanceOf(Container);
    });

    it('should not render attachments when _meta.attachments is undefined', () => {
      const stack = createTestStack({ _meta: {} });

      const container = StackBehaviors.render(stack, contextWithAssets);

      expect(container).toBeInstanceOf(Container);
    });

    it('should not render attachments in minimal mode', () => {
      const stack = createTestStack({
        _meta: { attachments: { tokens: { damage: 3 } } },
      });

      const minimalContext = {
        ...contextWithAssets,
        minimal: true,
      } as RenderContext;

      mockTextureLoader.get.mockReturnValue(mockTexture);

      StackBehaviors.render(stack, minimalContext);

      // In minimal mode, no token text should be created
      // Only the card placeholder text would be created via createKindLabel
      const createTextCalls = attachmentCreateText.mock.calls;
      const tokenCountCalls = createTextCalls.filter(
        (call: unknown[]) => (call[0] as Record<string, unknown>).text === '3',
      );
      expect(tokenCountCalls.length).toBe(0);
    });

    describe('Token Rendering', () => {
      it('should render tokens with cached textures', () => {
        const stack = createTestStack({
          _meta: { attachments: { tokens: { damage: 3 } } },
        });

        mockTextureLoader.get.mockReturnValue(mockTexture);

        StackBehaviors.render(stack, contextWithAssets);

        // Token count text should be created
        expect(attachmentCreateText).toHaveBeenCalledWith(
          expect.objectContaining({
            text: '3',
          }),
        );
      });

      it('should start async load when token texture not cached', () => {
        const stack = createTestStack({
          _meta: { attachments: { tokens: { damage: 1 } } },
        });

        mockTextureLoader.get.mockReturnValue(undefined);

        StackBehaviors.render(stack, contextWithAssets);

        expect(mockTextureLoader.load).toHaveBeenCalledWith(
          '/tokens/damage.png',
        );
      });

      it('should skip tokens with count 0 or less', () => {
        const stack = createTestStack({
          _meta: { attachments: { tokens: { damage: 0, threat: 2 } } },
        });

        mockTextureLoader.get.mockReturnValue(mockTexture);

        StackBehaviors.render(stack, contextWithAssets);

        // Only threat count text should appear
        const createTextCalls = attachmentCreateText.mock.calls.filter(
          (call: unknown[]) =>
            (call[0] as Record<string, unknown>).text === '0' ||
            (call[0] as Record<string, unknown>).text === '2',
        );
        expect(createTextCalls.length).toBe(1);
        expect((createTextCalls[0][0] as Record<string, unknown>).text).toBe(
          '2',
        );
      });

      it('should render multiple token types', () => {
        const stack = createTestStack({
          _meta: { attachments: { tokens: { damage: 5, threat: 3 } } },
        });

        mockTextureLoader.get.mockReturnValue(mockTexture);

        StackBehaviors.render(stack, contextWithAssets);

        // Both token counts should appear
        const texts = attachmentCreateText.mock.calls.map(
          (call: unknown[]) => (call[0] as Record<string, unknown>).text,
        );
        expect(texts).toContain('5');
        expect(texts).toContain('3');
      });
    });

    describe('Status Rendering', () => {
      it('should render status effects with cached textures', () => {
        const stack = createTestStack({
          _meta: { attachments: { status: { stunned: 1 } } },
        });

        const statusTexture = { width: 400, height: 100 };
        mockTextureLoader.get.mockImplementation((url: string) =>
          url.includes('stunned') ? statusTexture : undefined,
        );

        const container = StackBehaviors.render(stack, contextWithAssets);

        // Should have a status container child
        const statusChild = container.children.find(
          (c: { label: string }) => c.label === 'status-stunned',
        );
        expect(statusChild).toBeDefined();
      });

      it('should start async load when status texture not cached', () => {
        const stack = createTestStack({
          _meta: { attachments: { status: { stunned: 1 } } },
        });

        mockTextureLoader.get.mockReturnValue(undefined);

        StackBehaviors.render(stack, contextWithAssets);

        expect(mockTextureLoader.load).toHaveBeenCalledWith(
          '/status/stunned.png',
        );
      });

      it('should show count overlay for countable status with count > 1', () => {
        const stack = createTestStack({
          _meta: { attachments: { status: { confused: 3 } } },
        });

        const statusTexture = { width: 400, height: 100 };
        mockTextureLoader.get.mockImplementation((url: string) =>
          url.includes('confused') ? statusTexture : undefined,
        );

        StackBehaviors.render(stack, contextWithAssets);

        // Count text "3" should be created for countable status
        expect(attachmentCreateText).toHaveBeenCalledWith(
          expect.objectContaining({
            text: '3',
          }),
        );
      });

      it('should not show count overlay for countable status with count = 1', () => {
        const stack = createTestStack({
          _meta: { attachments: { status: { confused: 1 } } },
        });

        const statusTexture = { width: 400, height: 100 };
        mockTextureLoader.get.mockImplementation((url: string) =>
          url.includes('confused') ? statusTexture : undefined,
        );

        attachmentCreateText.mockClear();
        StackBehaviors.render(stack, contextWithAssets);

        // No count text should be created when count is 1
        const countCalls = attachmentCreateText.mock.calls.filter(
          (call: unknown[]) =>
            (call[0] as Record<string, unknown>).text === '1',
        );
        expect(countCalls.length).toBe(0);
      });

      it('should not show count overlay for non-countable status', () => {
        const stack = createTestStack({
          _meta: { attachments: { status: { stunned: 1 } } },
        });

        const statusTexture = { width: 400, height: 100 };
        mockTextureLoader.get.mockImplementation((url: string) =>
          url.includes('stunned') ? statusTexture : undefined,
        );

        attachmentCreateText.mockClear();
        StackBehaviors.render(stack, contextWithAssets);

        // No count text should be created for non-countable
        const countCalls = attachmentCreateText.mock.calls.filter(
          (call: unknown[]) =>
            (call[0] as Record<string, unknown>).text === '1',
        );
        expect(countCalls.length).toBe(0);
      });

      it('should skip status effects with count 0 or less', () => {
        const stack = createTestStack({
          _meta: { attachments: { status: { stunned: 0 } } },
        });

        mockTextureLoader.get.mockReturnValue({ width: 400, height: 100 });

        const container = StackBehaviors.render(stack, contextWithAssets);

        const statusChild = container.children.find(
          (c: { label: string }) => c.label === 'status-stunned',
        );
        expect(statusChild).toBeUndefined();
      });
    });

    describe('Modifier Rendering', () => {
      it('should render modifier bars with text', () => {
        const stack = createTestStack({
          _meta: { attachments: { modifiers: { THW: 2 } } },
        });

        StackBehaviors.render(stack, contextWithAssets);

        // Modifier text should contain stat code and value
        const modTextCalls = attachmentCreateText.mock.calls.filter(
          (call: unknown[]) =>
            String((call[0] as Record<string, unknown>).text).includes('THW'),
        );
        expect(modTextCalls.length).toBeGreaterThan(0);
      });

      it('should render positive modifier with up arrow', () => {
        const stack = createTestStack({
          _meta: { attachments: { modifiers: { THW: 1 } } },
        });

        StackBehaviors.render(stack, contextWithAssets);

        const modCall = attachmentCreateText.mock.calls.find(
          (call: unknown[]) =>
            String((call[0] as Record<string, unknown>).text).includes('THW'),
        );
        expect(modCall).toBeDefined();
        expect((modCall![0] as Record<string, unknown>).text).toContain('▲');
        expect((modCall![0] as Record<string, unknown>).text).toContain('+1');
      });

      it('should render negative modifier with down arrow', () => {
        const stack = createTestStack({
          _meta: { attachments: { modifiers: { THW: -2 } } },
        });

        StackBehaviors.render(stack, contextWithAssets);

        const modCall = attachmentCreateText.mock.calls.find(
          (call: unknown[]) =>
            String((call[0] as Record<string, unknown>).text).includes('THW'),
        );
        expect(modCall).toBeDefined();
        expect((modCall![0] as Record<string, unknown>).text).toContain('▼');
        expect((modCall![0] as Record<string, unknown>).text).toContain('-2');
      });

      it('should skip modifiers with value 0', () => {
        const stack = createTestStack({
          _meta: { attachments: { modifiers: { THW: 0 } } },
        });

        attachmentCreateText.mockClear();
        StackBehaviors.render(stack, contextWithAssets);

        const modCalls = attachmentCreateText.mock.calls.filter(
          (call: unknown[]) =>
            String((call[0] as Record<string, unknown>).text).includes('THW'),
        );
        expect(modCalls.length).toBe(0);
      });
    });

    describe('Counter-Rotation', () => {
      it('should apply counter-rotation when card is exhausted (90 degrees)', () => {
        const stack = createTestStack({
          _pos: { x: 0, y: 0, r: 90 },
          _meta: { attachments: { tokens: { damage: 1 } } },
        });

        mockTextureLoader.get.mockReturnValue(mockTexture);

        const container = StackBehaviors.render(stack, contextWithAssets);

        // Find the token container
        const tokenContainer = container.children.find(
          (c: { label: string }) => c.label === 'token-damage',
        );
        expect(tokenContainer).toBeDefined();
        // Counter-rotation = -90deg in radians = -PI/2
        expect(tokenContainer!.rotation).toBeCloseTo(-Math.PI / 2, 5);
      });

      it('should not apply counter-rotation when card is not rotated', () => {
        const stack = createTestStack({
          _pos: { x: 0, y: 0, r: 0 },
          _meta: { attachments: { tokens: { damage: 1 } } },
        });

        mockTextureLoader.get.mockReturnValue(mockTexture);

        const container = StackBehaviors.render(stack, contextWithAssets);

        const tokenContainer = container.children.find(
          (c: { label: string }) => c.label === 'token-damage',
        );
        expect(tokenContainer).toBeDefined();
        expect(tokenContainer!.rotation).toBeCloseTo(0, 5);
      });

      it('should apply counter-rotation to modifier containers', () => {
        const stack = createTestStack({
          _pos: { x: 0, y: 0, r: 90 },
          _meta: { attachments: { modifiers: { THW: 1 } } },
        });

        const container = StackBehaviors.render(stack, contextWithAssets);

        const modContainer = container.children.find(
          (c: { label: string }) => c.label === 'modifier-THW',
        );
        expect(modContainer).toBeDefined();
        expect(modContainer!.rotation).toBeCloseTo(-Math.PI / 2, 5);
      });

      it('should apply counter-rotation to status containers', () => {
        const stack = createTestStack({
          _pos: { x: 0, y: 0, r: 90 },
          _meta: { attachments: { status: { stunned: 1 } } },
        });

        const statusTexture = { width: 400, height: 100 };
        mockTextureLoader.get.mockImplementation((url: string) =>
          url.includes('stunned') ? statusTexture : undefined,
        );

        const container = StackBehaviors.render(stack, contextWithAssets);

        const statusContainer = container.children.find(
          (c: { label: string }) => c.label === 'status-stunned',
        );
        expect(statusContainer).toBeDefined();
        expect(statusContainer!.rotation).toBeCloseTo(-Math.PI / 2, 5);
      });

      it('should apply counter-rotation to badge text on multi-card stacks', () => {
        const stack = createTestStack({
          _pos: { x: 0, y: 0, r: 90 },
          _cards: toCardEntries(['card1', 'card2']),
        });

        StackBehaviors.render(stack, contextWithAssets);

        // Badge text should have counter-rotation
        const textCalls = attachmentCreateText.mock.calls;
        expect(textCalls.length).toBeGreaterThan(0);
        // The badge text instance should have rotation set
        const badgeText = attachmentCreateText.mock.results[0].value as {
          rotation: number;
        };
        expect(badgeText.rotation).toBeCloseTo(-Math.PI / 2, 5);
      });
    });

    describe('Plugin-Defined Ordering', () => {
      it('should render tokens in plugin definition order', () => {
        // In gameAssets, damage is defined before threat
        const stack = createTestStack({
          _meta: {
            attachments: {
              tokens: { threat: 2, damage: 5 },
            },
          },
        });

        mockTextureLoader.get.mockReturnValue(mockTexture);

        const container = StackBehaviors.render(stack, contextWithAssets);

        // Find token containers by order in children
        const tokenContainers = container.children.filter(
          (c: { label: string }) => c.label?.startsWith('token-'),
        );
        expect(tokenContainers.length).toBe(2);
        expect(tokenContainers[0].label).toBe('token-damage');
        expect(tokenContainers[1].label).toBe('token-threat');
      });

      it('should render status effects in plugin definition order', () => {
        // In gameAssets, stunned is defined before confused
        const stack = createTestStack({
          _meta: {
            attachments: {
              status: { confused: 1, stunned: 1 },
            },
          },
        });

        const statusTexture = { width: 400, height: 100 };
        mockTextureLoader.get.mockReturnValue(statusTexture);

        const container = StackBehaviors.render(stack, contextWithAssets);

        const statusContainers = container.children.filter(
          (c: { label: string }) => c.label?.startsWith('status-'),
        );
        expect(statusContainers.length).toBe(2);
        expect(statusContainers[0].label).toBe('status-stunned');
        expect(statusContainers[1].label).toBe('status-confused');
      });
    });

    describe('Combined Attachments', () => {
      it('should render tokens and modifiers together', () => {
        const stack = createTestStack({
          _meta: {
            attachments: {
              tokens: { damage: 3 },
              modifiers: { THW: 1 },
            },
          },
        });

        mockTextureLoader.get.mockReturnValue(mockTexture);

        const container = StackBehaviors.render(stack, contextWithAssets);

        // Both token and modifier elements should be present
        const tokenContainer = container.children.find(
          (c: { label: string }) => c.label === 'token-damage',
        );
        const modContainer = container.children.find(
          (c: { label: string }) => c.label === 'modifier-THW',
        );
        expect(tokenContainer).toBeDefined();
        expect(modContainer).toBeDefined();
      });

      it('should render all attachment types together', () => {
        const stack = createTestStack({
          _meta: {
            attachments: {
              tokens: { damage: 3 },
              status: { stunned: 1 },
              modifiers: { THW: 1 },
            },
          },
        });

        const statusTexture = { width: 400, height: 100 };
        mockTextureLoader.get.mockImplementation((url: string) => {
          if (url.includes('status') || url.includes('stunned'))
            return statusTexture;
          return mockTexture;
        });

        const container = StackBehaviors.render(stack, contextWithAssets);

        const tokenContainer = container.children.find(
          (c: { label: string }) => c.label === 'token-damage',
        );
        const statusContainer = container.children.find(
          (c: { label: string }) => c.label === 'status-stunned',
        );
        const modContainer = container.children.find(
          (c: { label: string }) => c.label === 'modifier-THW',
        );
        expect(tokenContainer).toBeDefined();
        expect(statusContainer).toBeDefined();
        expect(modContainer).toBeDefined();
      });
    });
  });

  // =========================================================================
  // ct-vxu regression: don't re-attempt load() once a URL has failed
  // =========================================================================
  // Bug: when a card image 404s, the renderer's catch fires onTextureLoaded,
  // which redrawVisual triggers a re-render, which hits the same load() path,
  // which (past TextureLoader's retry limit) throws synchronously, which
  // re-fires the catch, which fires onTextureLoaded again — infinite loop,
  // browser locks. Fix: skip the load() call when textureLoader.hasFailed(url)
  // is already true. These tests pin the guard so it can't regress silently.
  describe('ct-vxu: failed-URL guard prevents render-load loop', () => {
    function makeAssets(): RenderContext['gameAssets'] {
      return {
        packs: [],
        cards: {
          card1: {
            name: '',
            type: 'player',
            face: '/api/card-image/pack1/card1-face.jpg',
          },
        },
        cardTypes: {
          player: { back: '/api/card-image/pack1/player-back.jpg' },
        },
        cardSets: {},
        tokens: {},
        counters: {},
        mats: {},
        tokenTypes: {},
        statusTypes: {},
        modifierStats: {},
        iconTypes: {},
      };
    }

    it('does not call load() when textureLoader.hasFailed returns true (main card path)', () => {
      const loadMock = vi.fn(() =>
        Promise.reject(new Error('should not be called')),
      );
      const textureLoader: Partial<RenderContext['textureLoader']> = {
        load: loadMock,
        get: vi.fn(() => undefined),
        has: vi.fn(() => false),
        shouldShowFallback: vi.fn(() => true),
        isSlowLoading: vi.fn(() => false),
        hasFailed: vi.fn(() => true),
      };
      const ctx = {
        ...mockContext,
        gameAssets: makeAssets(),
        textureLoader: textureLoader as TextureLoader,
        onTextureLoaded: vi.fn(),
      } as RenderContext;

      const stack = createTestStack({
        _cards: toCardEntries(['card1']),
        _faceUp: true,
      });

      // Render many times — like the redrawVisual cascade would.
      for (let i = 0; i < 50; i++) {
        StackBehaviors.render(stack, ctx);
      }

      expect(loadMock).not.toHaveBeenCalled();
      expect(textureLoader.hasFailed).toHaveBeenCalled();
    });

    it('calls load() exactly once across renders, when hasFailed flips to true after first failure', () => {
      const loadMock = vi.fn(() => Promise.reject(new Error('boom')));
      let hasFailedReturn = false;
      const textureLoader: Partial<RenderContext['textureLoader']> = {
        load: loadMock,
        get: vi.fn(() => undefined),
        has: vi.fn(() => false),
        shouldShowFallback: vi.fn(() => false),
        isSlowLoading: vi.fn(() => false),
        hasFailed: vi.fn(() => hasFailedReturn),
      };
      const ctx = {
        ...mockContext,
        gameAssets: makeAssets(),
        textureLoader: textureLoader as TextureLoader,
        onTextureLoaded: vi.fn(),
      } as RenderContext;

      const stack = createTestStack({
        _cards: toCardEntries(['card1']),
        _faceUp: true,
      });

      // First render kicks off load().
      StackBehaviors.render(stack, ctx);
      expect(loadMock).toHaveBeenCalledTimes(1);

      // Simulate the load having failed: failedUrls now records this URL,
      // so hasFailed() flips to true. Subsequent renders must NOT call load.
      hasFailedReturn = true;
      for (let i = 0; i < 50; i++) {
        StackBehaviors.render(stack, ctx);
      }

      expect(loadMock).toHaveBeenCalledTimes(1);
    });

    it('does not call load() for status/token/icon images when hasFailed is true', () => {
      const loadMock = vi.fn(() =>
        Promise.reject(new Error('should not be called')),
      );
      const textureLoader: Partial<RenderContext['textureLoader']> = {
        load: loadMock,
        get: vi.fn(() => undefined),
        has: vi.fn(() => false),
        shouldShowFallback: vi.fn(() => false),
        isSlowLoading: vi.fn(() => false),
        hasFailed: vi.fn(() => true),
      };
      const ctx = {
        ...mockContext,
        gameAssets: {
          packs: [],
          cards: {
            card1: {
              name: '',
              type: 'player',
              face: '/api/card-image/pack1/card1-face.jpg',
            },
          },
          cardTypes: {
            player: { back: '/api/card-image/pack1/player-back.jpg' },
          },
          cardSets: {},
          tokens: {},
          counters: {},
          mats: {},
          tokenTypes: {
            damage: { name: 'Damage', image: '/tokens/damage.png' },
          },
          statusTypes: {
            stunned: { name: 'Stunned', image: '/status/stunned.png' },
          },
          modifierStats: {},
          iconTypes: {
            attack: { name: 'Attack', image: '/icons/attack.png' },
          },
        },
        textureLoader: textureLoader as TextureLoader,
        onTextureLoaded: vi.fn(),
      } as RenderContext;

      const stack = createTestStack({
        _cards: toCardEntries(['card1']),
        _faceUp: true,
        _meta: {
          card1: {
            tokens: { damage: 1 },
            statuses: ['stunned'],
            icons: ['attack'],
          },
        },
      });

      for (let i = 0; i < 20; i++) {
        StackBehaviors.render(stack, ctx);
      }

      expect(loadMock).not.toHaveBeenCalled();
    });
  });
});
