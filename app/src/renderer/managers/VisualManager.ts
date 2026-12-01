import { Container, Graphics, BlurFilter, Text } from 'pixi.js';
import type { TextOptions, Application } from 'pixi.js';
import type { TableObject, GameAssets } from '@cardtable2/shared';
import { ObjectKind } from '@cardtable2/shared';
import { getBehaviors } from '../objects';
import type { CounterZoneState, RenderContext } from '../objects/types';
import { createScaleStrokeWidth } from '../handlers/objects';
import type { TextureLoader } from '../services/TextureLoader';
import {
  STACK_WIDTH,
  STACK_HEIGHT,
  STACK_BADGE_SIZE,
} from '../objects/stack/constants';
import { getCardCount } from '../objects/stack/utils';
import { getTokenSize } from '../objects/token/utils';
import { getMatSize } from '../objects/mat/utils';
import { getCounterDimensions } from '../objects/counter/utils';
import { COUNTER_CLAMP_FLASH_DURATION_MS } from '../objects/counter/constants';
import type { SceneManager } from '../SceneManager';
import type { SelectionManager } from './SelectionManager';
import type { CounterZone, HoverManager } from './HoverManager';
import { RenderMode } from '../IRendererAdapter';

// Letter spacing keeps the 2px label stroke from closing gaps between glyphs
const KIND_LABEL_FONT_SIZE = 16;
const KIND_LABEL_LETTER_SPACING = 1;

// Padlock badge for locked objects (world units)
// The BODY is square (LOCK_BADGE_BODY_SIZE wide and tall); the shackle arch
// sits centred on top, so the whole icon is taller than wide.
// Width: body + 0.5 body stroke each side. Height: half the shackle-outline
// overhang + shackle radius + leg + body + 0.5 body stroke.
const LOCK_BADGE_BODY_SIZE = 9;
const LOCK_BADGE_SHACKLE_R = 3;
const LOCK_BADGE_SHACKLE_LEG = 1; // straight legs below the arch
const LOCK_BADGE_SHACKLE_OUTLINE = 4;
const LOCK_BADGE_W = LOCK_BADGE_BODY_SIZE + 1;
const LOCK_BADGE_H =
  LOCK_BADGE_SHACKLE_OUTLINE / 2 +
  LOCK_BADGE_SHACKLE_R +
  LOCK_BADGE_SHACKLE_LEG +
  LOCK_BADGE_BODY_SIZE +
  0.5;
const LOCK_BADGE_INSET = 2;
const LOCK_BADGE_HANDLE_GAP = 2;
const LOCK_BADGE_LABEL_GAP = 4;
const LOCK_BADGE_FILL = 0x1f2937;
const LOCK_BADGE_STROKE = 0xf9fafb;

/**
 * VisualManager - Manages visual effects and object rendering.
 *
 * Handles:
 * - Object visual creation (Container + Graphics)
 * - Shadow rendering (hover and drag shadows)
 * - Highlight rendering (selection borders)
 * - Scale animations (hover effects)
 * - Blur filter caching for performance
 *
 * Visual feedback states:
 * - Hover: 1.05x scale, black shadow
 * - Drag: 1.05x scale, blue shadow (worker mode only)
 * - Selection: Red 4px border
 *
 * Extracted from RendererCore (Phase 1 - Hybrid Architecture Refactor).
 */
export class VisualManager {
  private objectVisuals: Map<string, Container & { targetScale?: number }> =
    new Map();
  private app: Application | null = null;
  private renderMode: RenderMode = RenderMode.Worker;
  private cameraScale: number = 1.0;
  private gameAssets: GameAssets | null = null;
  private textureLoader: TextureLoader | null = null;
  private animationManager: { isShuffling: (id: string) => boolean } | null =
    null;

  // Animation state
  private hoverAnimationActive = false;

  // Cached blur filters for performance (M2-T5 optimization)
  private hoverBlurFilter: BlurFilter | null = null;
  private dragBlurFilter: BlurFilter | null = null;

  // Text resolution for zoom quality
  private textResolutionMultiplier: number = 1.0;

  // Track current stack target for clearing
  private currentStackTargetId: string | null = null;

  // Track current attach target for clearing
  private currentAttachTargetId: string | null = null;

  // Track current drag action preview state (shown on dragged card)
  private currentDragActionObjectId: string | null = null;
  private currentDragActionPreview: 'stack' | 'attach' | null = null;

  // Track objects hidden due to remote awareness drag (only show ghost)
  private hiddenObjectIds: Set<string> = new Set();

  // ct-d2p: Counter clamp-flash state. Maps counter object IDs to the
  // setTimeout handle that clears the flash; presence of an entry implies
  // the flash overlay should be drawn on the next render.
  private counterClampFlashes: Map<string, ReturnType<typeof setTimeout>> =
    new Map();

  /**
   * Initialize with app reference.
   */
  initialize(app: Application, renderMode: RenderMode): void {
    this.app = app;
    this.renderMode = renderMode;
  }

  /**
   * Set the current camera scale (for zoom-aware shadows and stroke widths).
   * Scales with zoom level to maintain consistent visual appearance.
   */
  setCameraScale(scale: number): void {
    if (!Number.isFinite(scale) || scale <= 0) {
      console.error('[VisualManager] Invalid camera scale:', scale);
      return; // Don't update with invalid value
    }
    this.cameraScale = scale;
  }

  /**
   * Set the game assets for texture loading.
   * Called when assets are loaded or updated.
   *
   * If sceneManager, selection, and hover are provided, automatically re-renders
   * all objects so they can load their images (cards, tokens, etc.)
   */
  setGameAssets(
    assets: GameAssets | null,
    sceneManager?: SceneManager,
    selection?: SelectionManager,
    hover?: HoverManager,
  ): void {
    this.gameAssets = assets;

    // Re-render all objects if scene context is available
    // (any object type might need images from gameAssets)
    if (sceneManager && selection && hover && assets) {
      this.regenerateVisuals(sceneManager, selection, hover);
    }
  }

  /**
   * Regenerate all visuals that match the filter.
   * Used when a global property changes (zoom, gameAssets, etc.)
   *
   * @param sceneManager - Scene manager for object lookup
   * @param selection - Selection manager for determining selected state
   * @param hover - Hover manager for determining hovered state
   * @param filter - Optional filter to limit which objects to regenerate (default: all)
   */
  regenerateVisuals(
    sceneManager: SceneManager,
    selection: SelectionManager,
    hover: HoverManager,
    filter?: (obj: TableObject) => boolean,
  ): void {
    for (const [objectId, obj] of sceneManager.getAllObjects()) {
      // Skip if doesn't match filter
      if (filter && !filter(obj)) {
        continue;
      }

      const isSelected = selection.isSelected(objectId);
      const isHovered = hover.getHoveredObjectId() === objectId;

      this.updateVisualForObjectChange(objectId, sceneManager, {
        isSelected,
        isHovered,
      });
    }
  }

  /**
   * Set the texture loader service.
   * Called during initialization.
   */
  setTextureLoader(loader: TextureLoader): void {
    this.textureLoader = loader;
  }

  /**
   * Set the animation manager for shuffle detection.
   * Called during initialization.
   */
  setAnimationManager(manager: { isShuffling: (id: string) => boolean }): void {
    this.animationManager = manager;
  }

  /**
   * Set text resolution multiplier for dynamic zoom quality.
   * Scales text resolution with zoom level to maintain sharpness (higher when
   * zoomed in, lower when zoomed out).
   */
  setTextResolutionMultiplier(multiplier: number): void {
    if (!Number.isFinite(multiplier) || multiplier <= 0) {
      console.error(
        '[VisualManager] Invalid text resolution multiplier (must be > 0):',
        multiplier,
      );
      return; // Don't update with invalid value
    }
    this.textResolutionMultiplier = multiplier;
  }

  /**
   * Get the current text resolution multiplier.
   */
  getTextResolutionMultiplier(): number {
    return this.textResolutionMultiplier;
  }

  /**
   * Create a visual representation for a TableObject.
   * Note: This method is legacy and doesn't support texture loading callbacks.
   * Use redrawVisual for full functionality.
   */
  createObjectVisual(objectId: string, obj: TableObject): Container {
    const container = new Container();

    // Create base shape using behaviors
    // Note: No sceneManager available, so texture loading won't trigger re-renders
    const behaviors = getBehaviors(obj._kind);
    const shapeGraphic = behaviors.render(
      obj,
      this.buildRenderContext({
        objectId,
        isSelected: false,
        isStackTarget: false,
        // No onTextureLoaded callback - this method doesn't support it
      }),
    );
    container.addChild(shapeGraphic);

    if (obj._locked) {
      container.addChild(this.createLockBadge(obj, shapeGraphic));
    }

    // Object behaviors handle their own text rendering via ctx.createKindLabel()

    return container;
  }

  /**
   * Padlock badge for a locked object, drawn at the top-right corner of its
   * bounds (relative to the visual origin at _pos). Fixed world size.
   * A zone's badge sits just right of its label, above the box, vertically
   * centred on the label (the rendered label Text in `rendered`).
   * Only the redraw/create paths call this; minimal (ghost/preview) renders
   * go straight to behaviors.render and never get a badge.
   */
  private createLockBadge(obj: TableObject, rendered: Container): Graphics {
    const bounds = getBehaviors(obj._kind).getBounds(obj);
    const label =
      obj._kind === ObjectKind.Zone
        ? rendered.children.find((c): c is Text => c instanceof Text)
        : undefined;
    let cx: number;
    let cy: number;
    if (label) {
      cx =
        label.x +
        label.width * (1 - label.anchor.x) +
        LOCK_BADGE_LABEL_GAP +
        LOCK_BADGE_W / 2;
      cy = label.y + label.height * (0.5 - label.anchor.y);
    } else {
      cx = bounds.maxX - obj._pos.x - LOCK_BADGE_W / 2 - LOCK_BADGE_INSET;
      // A multi-card stack has the unstack handle flush in the top-right
      // corner; park the padlock just below it.
      const belowHandle =
        obj._kind === ObjectKind.Stack && getCardCount(obj) >= 2
          ? STACK_BADGE_SIZE + LOCK_BADGE_HANDLE_GAP - LOCK_BADGE_INSET
          : 0;
      cy =
        bounds.minY -
        obj._pos.y +
        LOCK_BADGE_H / 2 +
        LOCK_BADGE_INSET +
        belowHandle;
    }

    // Stroked bounds span cy ± H/2; the shackle outline overhangs the arc
    // top by half its width.
    const top = cy - LOCK_BADGE_H / 2 + LOCK_BADGE_SHACKLE_OUTLINE / 2;
    const arcCy = top + LOCK_BADGE_SHACKLE_R;
    const bodyTop = arcCy + LOCK_BADGE_SHACKLE_LEG;
    const shackle = (g: Graphics) => {
      g.moveTo(cx - LOCK_BADGE_SHACKLE_R, bodyTop)
        .lineTo(cx - LOCK_BADGE_SHACKLE_R, arcCy)
        .arc(cx, arcCy, LOCK_BADGE_SHACKLE_R, Math.PI, 0)
        .lineTo(cx + LOCK_BADGE_SHACKLE_R, bodyTop);
    };
    const badge = new Graphics();
    badge.label = 'lock-badge';
    // Shackle: light core inside a dark outline, so both legs stay visible
    // on light and dark backgrounds (the stack handle behind it is dark)
    shackle(badge);
    badge.stroke({
      color: LOCK_BADGE_FILL,
      width: LOCK_BADGE_SHACKLE_OUTLINE,
    });
    shackle(badge);
    badge.stroke({ color: LOCK_BADGE_STROKE, width: 2 });
    // Body
    badge
      .roundRect(
        cx - LOCK_BADGE_BODY_SIZE / 2,
        bodyTop,
        LOCK_BADGE_BODY_SIZE,
        LOCK_BADGE_BODY_SIZE,
        1.5,
      )
      .fill({ color: LOCK_BADGE_FILL })
      .stroke({ color: LOCK_BADGE_STROKE, width: 1 });
    // Keyhole
    badge
      .circle(cx, bodyTop + LOCK_BADGE_BODY_SIZE / 2, 1.4)
      .fill({ color: LOCK_BADGE_STROKE });
    return badge;
  }

  /**
   * Add a visual to the tracking map.
   */
  addVisual(
    objectId: string,
    visual: Container & { targetScale?: number },
  ): void {
    this.objectVisuals.set(objectId, visual);
  }

  /**
   * Get a visual from the tracking map.
   */
  getVisual(
    objectId: string,
  ): (Container & { targetScale?: number }) | undefined {
    return this.objectVisuals.get(objectId);
  }

  /**
   * Remove a visual from tracking.
   */
  removeVisual(objectId: string): void {
    this.objectVisuals.delete(objectId);
  }

  /**
   * Get all visuals.
   */
  getAllVisuals(): Map<string, Container & { targetScale?: number }> {
    return this.objectVisuals;
  }

  /**
   * Add a new object to the scene.
   * Creates visual representation, adds to scene manager and world container.
   *
   * @param objectId - ID of the object to add
   * @param obj - TableObject data
   * @param sceneManager - Scene manager for hit-testing
   * @param worldContainer - PixiJS container to add visual to
   */
  addObject(
    objectId: string,
    obj: TableObject,
    sceneManager: SceneManager,
    worldContainer: Container,
  ): void {
    // Skip if visual already exists
    if (this.objectVisuals.get(objectId) !== undefined) {
      console.warn(
        `[VisualManager] Visual for object ${objectId} already exists`,
      );
      return;
    }

    // Add to scene manager for hit-testing
    sceneManager.addObject(objectId, obj);

    // Create visual representation (just the shape, no shadows/labels)
    const visual = new Container();
    visual.label = objectId;

    // Create base shape with texture loading support
    const shapeGraphic = this.createBaseShapeGraphic(
      objectId,
      obj,
      false, // isSelected
      false, // isStackTarget
      sceneManager,
    );
    visual.addChild(shapeGraphic);

    if (obj._locked) {
      visual.addChild(this.createLockBadge(obj, shapeGraphic));
    }

    // Position the visual
    visual.x = obj._pos.x;
    visual.y = obj._pos.y;
    visual.rotation = (obj._pos.r * Math.PI) / 180; // Convert degrees to radians

    // Store visual reference
    this.objectVisuals.set(objectId, visual);

    // Add to world container
    worldContainer.addChild(visual);

    // Zones must always render below all non-zone objects.
    // Move zone visuals to the back of the container immediately after adding.
    if (obj._kind === ObjectKind.Zone) {
      worldContainer.setChildIndex(visual, 0);
    }
  }

  /**
   * Remove an object from the scene.
   * Destroys visual and removes from scene manager.
   *
   * @param objectId - ID of the object to remove
   * @param sceneManager - Scene manager to remove from
   * @param worldContainer - PixiJS container to remove visual from
   */
  removeObject(
    objectId: string,
    sceneManager: SceneManager,
    worldContainer: Container,
  ): void {
    const visual = this.objectVisuals.get(objectId);
    if (visual) {
      worldContainer.removeChild(visual);
      visual.destroy();
    }

    this.objectVisuals.delete(objectId);
    sceneManager.removeObject(objectId);
  }

  /**
   * Update visual feedback for an object (hover state and selection border).
   */
  updateVisualFeedback(
    objectId: string,
    isHovered: boolean,
    isSelected: boolean,
    sceneManager: SceneManager,
  ): void {
    const visual = this.objectVisuals.get(objectId);
    if (!visual) return;

    // Store target scale on the visual object
    visual.targetScale = isHovered ? 1.05 : 1.0;

    // Start hover animation if not already running
    if (!this.hoverAnimationActive) {
      this.startHoverAnimation();
    }

    // Redraw the visual with current hover state
    this.redrawVisual(objectId, sceneManager, { isHovered, isSelected });
  }

  /**
   * Update drag visual feedback for an object.
   */
  updateDragFeedback(
    objectId: string,
    isDragging: boolean,
    isSelected: boolean,
    sceneManager: SceneManager,
  ): void {
    const visual = this.objectVisuals.get(objectId);
    if (!visual) return;

    // Store target scale on the visual object
    visual.targetScale = isDragging ? 1.05 : 1.0;

    // Start hover animation if not already running (reuses same animation system)
    if (!this.hoverAnimationActive) {
      this.startHoverAnimation();
    }

    // Redraw the visual with current drag state
    this.redrawVisual(objectId, sceneManager, { isDragging, isSelected });
  }

  /**
   * Update stack target visual feedback - highlights a stack as a valid drop target.
   */
  updateStackTargetFeedback(
    objectId: string,
    isStackTarget: boolean,
    isSelected: boolean,
    sceneManager: SceneManager,
  ): void {
    // Clear previous stack target feedback if it's different from the new one
    if (this.currentStackTargetId && this.currentStackTargetId !== objectId) {
      const prevIsSelected =
        sceneManager.getObject(this.currentStackTargetId)?._selectedBy !== null;
      this.redrawVisual(this.currentStackTargetId, sceneManager, {
        isStackTarget: false,
        isSelected: prevIsSelected,
      });
    }

    // Update current stack target ID
    this.currentStackTargetId = isStackTarget ? objectId : null;

    // Apply feedback to new stack target (if objectId is valid)
    if (objectId && isStackTarget) {
      const visual = this.objectVisuals.get(objectId);
      if (!visual) return;

      // Redraw the visual with stack target state
      this.redrawVisual(objectId, sceneManager, { isStackTarget, isSelected });
    }
  }

  /**
   * Update attach target visual feedback - highlights a stack as a valid attach drop target.
   */
  updateAttachTargetFeedback(
    objectId: string,
    isAttachTarget: boolean,
    isSelected: boolean,
    sceneManager: SceneManager,
  ): void {
    // Clear previous attach target feedback if it's different from the new one
    if (this.currentAttachTargetId && this.currentAttachTargetId !== objectId) {
      const prevIsSelected =
        sceneManager.getObject(this.currentAttachTargetId)?._selectedBy !==
        null;
      this.redrawVisual(this.currentAttachTargetId, sceneManager, {
        isAttachTarget: false,
        isSelected: prevIsSelected,
      });
    }

    // Update current attach target ID
    this.currentAttachTargetId = isAttachTarget ? objectId : null;

    // Apply feedback to new attach target (if objectId is valid)
    if (objectId && isAttachTarget) {
      const visual = this.objectVisuals.get(objectId);
      if (!visual) return;

      // Redraw the visual with attach target state
      this.redrawVisual(objectId, sceneManager, { isAttachTarget, isSelected });
    }
  }

  /**
   * Update drag action preview on the dragged card.
   * Shows a label ("Stack" or "Attach") above the dragged card to preview what will happen on drop.
   */
  updateDragActionPreview(
    objectId: string,
    dragActionPreview: 'stack' | 'attach' | null,
    sceneManager: SceneManager,
  ): void {
    // Skip if nothing changed
    if (
      this.currentDragActionObjectId === objectId &&
      this.currentDragActionPreview === dragActionPreview
    ) {
      return;
    }

    // Clear previous drag action preview if on a different object
    if (
      this.currentDragActionObjectId &&
      this.currentDragActionObjectId !== objectId
    ) {
      this.redrawVisual(this.currentDragActionObjectId, sceneManager, {
        isDragging: true,
        dragActionPreview: null,
      });
    }

    this.currentDragActionObjectId = dragActionPreview ? objectId : null;
    this.currentDragActionPreview = dragActionPreview;

    if (objectId) {
      this.redrawVisual(objectId, sceneManager, {
        isDragging: true,
        dragActionPreview,
      });
    }
  }

  /**
   * Update object visual when object data changes (e.g., _faceUp, _meta).
   * Forces a full re-render to reflect updated properties.
   */
  updateVisualForObjectChange(
    objectId: string,
    sceneManager: SceneManager,
    options?: {
      isHovered?: boolean;
      isDragging?: boolean;
      isSelected?: boolean;
      counterZoneState?: CounterZoneState;
      preservePosition?: boolean;
      preserveScale?: boolean;
    },
  ): void {
    this.redrawVisual(objectId, sceneManager, options);
  }

  /**
   * Redraw a counter to reflect a change in its hovered sub-zone (ct-d2p).
   * The zone state is supplied explicitly rather than read from HoverManager
   * to keep this manager free of upward dependencies.
   */
  updateCounterZoneFeedback(
    objectId: string,
    hoveredZone: CounterZone,
    isSelected: boolean,
    isHovered: boolean,
    sceneManager: SceneManager,
  ): void {
    const visual = this.objectVisuals.get(objectId);
    if (!visual) return;
    const clampFlash = this.counterClampFlashes.has(objectId);
    this.redrawVisual(objectId, sceneManager, {
      isSelected,
      isHovered,
      counterZoneState: { hoveredZone, clampFlash },
    });
  }

  /**
   * Flash a counter's pill body to signal a clamped (min/max) tap (ct-d2p).
   *
   * Triggers an immediate redraw with the flash overlay, then schedules a
   * second redraw to clear it after `COUNTER_CLAMP_FLASH_DURATION_MS`.
   * Calling again while a flash is active resets the timer so consecutive
   * taps don't truncate the visual.
   */
  flashCounterClamp(
    objectId: string,
    hoveredZone: CounterZone,
    isSelected: boolean,
    isHovered: boolean,
    sceneManager: SceneManager,
  ): void {
    const visual = this.objectVisuals.get(objectId);
    if (!visual) return;

    // Reset any in-flight flash for this object so the duration restarts.
    const existing = this.counterClampFlashes.get(objectId);
    if (existing !== undefined) {
      clearTimeout(existing);
    }

    const timer = setTimeout(() => {
      this.counterClampFlashes.delete(objectId);
      // Re-check the object still exists; it may have been removed during
      // the flash window. We pass the latest hover state we know about;
      // callers that need a stricter refresh can call
      // updateCounterZoneFeedback after the flash.
      if (
        this.objectVisuals.has(objectId) &&
        sceneManager.getObject(objectId)
      ) {
        this.redrawVisual(objectId, sceneManager, {
          isSelected,
          isHovered,
          counterZoneState: { hoveredZone, clampFlash: false },
        });
        if (this.app) {
          this.app.renderer.render(this.app.stage);
        }
      }
    }, COUNTER_CLAMP_FLASH_DURATION_MS);
    this.counterClampFlashes.set(objectId, timer);

    this.redrawVisual(objectId, sceneManager, {
      isSelected,
      isHovered,
      counterZoneState: { hoveredZone, clampFlash: true },
    });
  }

  /**
   * Hide an object (typically because remote user is dragging it - only ghost should show).
   */
  hideObject(objectId: string): void {
    this.hiddenObjectIds.add(objectId);
    const visual = this.objectVisuals.get(objectId);
    if (visual) {
      visual.alpha = 0;
    }
  }

  /**
   * Show a previously hidden object.
   */
  showObject(objectId: string): void {
    this.hiddenObjectIds.delete(objectId);
    const visual = this.objectVisuals.get(objectId);
    if (visual) {
      visual.alpha = 1;
    }
  }

  /**
   * Check if an object is hidden.
   */
  isHidden(objectId: string): boolean {
    return this.hiddenObjectIds.has(objectId);
  }

  /**
   * Redraw an object's visual representation.
   * @param objectId - ID of the object to redraw
   * @param sceneManager - Scene manager for accessing object data
   * @param options - Visual state options
   * @param options.isHovered - Whether the object is hovered (black shadow)
   * @param options.isDragging - Whether the object is being dragged (blue shadow)
   * @param options.isSelected - Whether the object is selected (red border)
   * @param options.isStackTarget - Whether the object is a valid stack drop target (green border)
   * @param options.preservePosition - If true, restore visual position after redraw (for transient states like drag)
   * @param options.preserveScale - If true, restore visual scale after redraw (for animations like flip)
   */
  private redrawVisual(
    objectId: string,
    sceneManager: SceneManager,
    options?: {
      isHovered?: boolean;
      isDragging?: boolean;
      isSelected?: boolean;
      dragActionPreview?: 'stack' | 'attach' | null;
      isStackTarget?: boolean;
      isAttachTarget?: boolean;
      counterZoneState?: CounterZoneState;
      preservePosition?: boolean;
      preserveScale?: boolean;
    },
  ): void {
    // Destructure with defaults
    const {
      isHovered = false,
      isDragging = false,
      isSelected = false,
      dragActionPreview = null,
      isStackTarget = false,
      isAttachTarget = false,
      counterZoneState,
      preservePosition = false,
      preserveScale = false,
    } = options ?? {};

    const visual = this.objectVisuals.get(objectId);
    if (!visual) {
      console.error(
        '[VisualManager] Attempted to redraw visual that does not exist',
        {
          objectId,
          hasObject: !!sceneManager.getObject(objectId),
          totalVisuals: this.objectVisuals.size,
          context: 'redrawVisual',
        },
      );
      return;
    }

    const obj = sceneManager.getObject(objectId);
    if (!obj) {
      console.error(
        '[VisualManager] Attempted to redraw object that no longer exists in scene',
        {
          objectId,
          hasVisual: true, // We know visual exists from above
          totalObjects: sceneManager.getAllObjects().size,
          context: 'redrawVisual',
        },
      );
      return;
    }

    // Preserve position and scale if requested (for transient states like drag/animation)
    const preservedX = preservePosition ? visual.x : undefined;
    const preservedY = preservePosition ? visual.y : undefined;
    const preservedRotation = preservePosition ? visual.rotation : undefined;
    const preservedScaleX = preserveScale ? visual.scale.x : 1;
    const preservedScaleY = preserveScale ? visual.scale.y : 1;

    // Clear existing children
    visual.removeChildren();

    // Apply shadow for both hover and drag states (M2-T4, M2-T5)
    // For drag, only apply shadow in worker mode (performance optimization for main-thread mode)
    const shouldShowShadow =
      isHovered || (isDragging && this.renderMode === RenderMode.Worker);
    if (shouldShowShadow) {
      // Create shadow graphic with blur filter
      const shadowGraphic = new Graphics();
      const shadowPadding = 8;

      // Get shadow config from behaviors
      const behaviors = getBehaviors(obj._kind);
      const shadowConfig = behaviors.getShadowConfig(obj);

      if (shadowConfig.shape === 'circle') {
        // Circular shadow for round objects
        shadowGraphic.circle(0, 0, shadowConfig.width / 2 + shadowPadding);
      } else {
        // Rectangular shadow for cards and zones
        shadowGraphic.roundRect(
          -shadowConfig.width / 2 - shadowPadding,
          -shadowConfig.height / 2 - shadowPadding,
          shadowConfig.width + shadowPadding * 2,
          shadowConfig.height + shadowPadding * 2,
          shadowConfig.borderRadius,
        );
      }

      // Use different shadow colors: black for hover, blue for drag
      const shadowColor = isDragging ? 0x3b82f6 : 0x000000; // Blue for drag, black for hover
      shadowGraphic.fill({ color: shadowColor, alpha: 0.3 });

      // Reuse cached blur filters instead of creating new ones every time (performance optimization)
      // Scale blur strength by camera scale to maintain consistent appearance at all zoom levels
      const currentStrength = 16 * this.cameraScale;

      if (isDragging) {
        // Use/create drag blur filter
        if (!this.dragBlurFilter) {
          this.dragBlurFilter = new BlurFilter({
            strength: currentStrength,
            quality: 4, // Lower quality for drag (performance)
          });
        } else {
          this.dragBlurFilter.strength = currentStrength;
        }
        shadowGraphic.filters = [this.dragBlurFilter];
      } else {
        // Use/create hover blur filter
        if (!this.hoverBlurFilter) {
          this.hoverBlurFilter = new BlurFilter({
            strength: currentStrength,
            quality: 8, // Medium quality for hover (balance)
          });
        } else {
          this.hoverBlurFilter.strength = currentStrength;
        }
        shadowGraphic.filters = [this.hoverBlurFilter];
      }

      visual.addChild(shadowGraphic);
    }

    // Create and add the base shape graphic
    const shapeGraphic = this.createBaseShapeGraphic(
      objectId,
      obj,
      isSelected,
      isStackTarget,
      sceneManager,
      isAttachTarget,
      dragActionPreview,
      isHovered,
      counterZoneState,
    );
    visual.addChild(shapeGraphic);

    if (obj._locked) {
      visual.addChild(this.createLockBadge(obj, shapeGraphic));
    }

    // Object behaviors handle their own text rendering via ctx.createKindLabel()

    // Restore preserved position if requested (for transient states like drag/animation)
    if (preservePosition && preservedX !== undefined) {
      visual.x = preservedX;
      visual.y = preservedY!;
      visual.rotation = preservedRotation!;
    }

    // Restore scale if requested (for animations like flip that modify scaleX/Y)
    if (preserveScale) {
      visual.scale.set(preservedScaleX, preservedScaleY);
    }

    // Hide object if marked as hidden (remote awareness ghost is showing it)
    if (this.isHidden(objectId)) {
      visual.alpha = 0;
    }
  }

  /**
   * Create base shape graphic for an object based on its kind.
   * Does NOT include text label or shadow.
   */
  /**
   * Helper: Build RenderContext from VisualManager's internal state
   */
  private buildRenderContext(
    overrides: Partial<RenderContext> = {},
  ): RenderContext {
    const ctx = {
      objectId: overrides.objectId,
      isSelected: overrides.isSelected ?? false,
      isHovered: overrides.isHovered ?? false,
      isDragging: overrides.isDragging ?? false,
      dragActionPreview: overrides.dragActionPreview ?? null,
      isStackTarget: overrides.isStackTarget ?? false,
      isAttachTarget: overrides.isAttachTarget ?? false,
      minimal: overrides.minimal,
      cameraScale: overrides.cameraScale ?? this.cameraScale,
      createText: overrides.createText ?? this.createText.bind(this),
      createKindLabel:
        overrides.createKindLabel ?? this.createKindLabel.bind(this),
      scaleStrokeWidth:
        overrides.scaleStrokeWidth ??
        createScaleStrokeWidth(this.cameraScale, 'VisualManager'),
      gameAssets: overrides.gameAssets ?? this.gameAssets,
      textureLoader: overrides.textureLoader ?? this.textureLoader ?? undefined,
      onTextureLoaded: overrides.onTextureLoaded,
      counterZoneState: overrides.counterZoneState,
    };

    return ctx;
  }

  /**
   * Create base shape graphic for an object based on its kind.
   * Does NOT include text label or shadow.
   */
  private createBaseShapeGraphic(
    objectId: string,
    obj: TableObject,
    isSelected: boolean,
    isStackTarget: boolean,
    sceneManager: SceneManager,
    isAttachTarget: boolean = false,
    dragActionPreview: 'stack' | 'attach' | null = null,
    isHovered: boolean = false,
    counterZoneState?: CounterZoneState,
  ): Container {
    const behaviors = getBehaviors(obj._kind);
    return behaviors.render(
      obj,
      this.buildRenderContext({
        objectId,
        isSelected,
        isHovered,
        isStackTarget,
        isAttachTarget,
        dragActionPreview,
        counterZoneState,
        onTextureLoaded: (_url: string) => {
          // Skip re-render if shuffle animation is in progress (would destroy ghost rectangles)
          if (this.animationManager?.isShuffling(objectId)) {
            return;
          }

          // Re-render this object when its texture finishes loading
          this.redrawVisual(objectId, sceneManager, {
            isSelected,
            isStackTarget,
          });

          // Trigger a render to display the newly loaded texture
          // Use queueMicrotask to defer until after current event handler completes
          // This prevents interference with pointer event processing
          if (this.app) {
            queueMicrotask(() => {
              if (this.app) {
                this.app.renderer.render(this.app.stage);
              }
            });
          }
        },
      }),
    );
  }

  /**
   * Create text with automatic zoom-aware resolution.
   * Use this instead of `new Text()` to ensure text stays sharp at all zoom levels.
   *
   * Resolution scaling: baseResolution (3x) × textResolutionMultiplier
   * At 2x zoom: 3 × 2 = 6x resolution (maintains sharpness)
   *
   * WARNING: If you pass a `resolution` option, it will be OVERRIDDEN by the
   * zoom-aware resolution calculation. Let this helper manage resolution automatically.
   */
  createText(options: TextOptions): Text {
    // Validate text resolution multiplier
    if (
      !Number.isFinite(this.textResolutionMultiplier) ||
      this.textResolutionMultiplier <= 0
    ) {
      console.error(
        '[VisualManager] Invalid textResolutionMultiplier in createText:',
        {
          textResolutionMultiplier: this.textResolutionMultiplier,
          textContent: options.text,
        },
      );
      // Fall back to base resolution
      return new Text({
        ...options,
        resolution: 3, // Base resolution
      });
    }

    // Apply default base resolution (3x for crisp rendering)
    const baseResolution = 3;
    const zoomAwareResolution = baseResolution * this.textResolutionMultiplier;

    // Clamp resolution to reasonable limits to prevent memory issues
    // At 10x zoom: 3 × 10 = 30x resolution (maximum)
    const maxResolution = 30;
    const clampedResolution = Math.min(zoomAwareResolution, maxResolution);

    if (zoomAwareResolution !== clampedResolution) {
      console.warn('[VisualManager] Text resolution clamped to maximum:', {
        requested: zoomAwareResolution,
        clamped: clampedResolution,
        textResolutionMultiplier: this.textResolutionMultiplier,
      });
    }

    try {
      return new Text({
        ...options,
        resolution: clampedResolution,
      });
    } catch (error) {
      console.error('[VisualManager] Failed to create Text object:', {
        options,
        resolution: clampedResolution,
        error: error instanceof Error ? error.message : String(error),
      });
      // Return minimal fallback text
      return new Text({ text: '?', resolution: 3 });
    }
  }

  /**
   * Create a text label showing the object's kind.
   *
   * This method is public to allow object behaviors to create consistent
   * kind labels during rendering (e.g., "counter", "token", "zone").
   * The RenderContext provides access to this method via visualManager.
   *
   * @param kind - The object kind to display (e.g., "counter", "token")
   * @returns A centered PixiJS Text object ready to be added to a container
   *
   * @remarks
   * - Uses lower base resolution (2x vs 3x) for performance since labels
   *   are larger and less critical for visual quality than card text
   * - Text is automatically centered (anchor 0.5) and positioned at y=0
   * - Resolution is automatically scaled by textResolutionMultiplier
   * - Style: Arial 16px with 1px letter spacing, white fill, black stroke, center-aligned
   *
   * @example
   * ```typescript
   * const label = context.visualManager.createKindLabel('counter');
   * container.addChild(label);
   * ```
   */
  createKindLabel(kind: string): Text {
    // Validate text resolution multiplier
    if (
      !Number.isFinite(this.textResolutionMultiplier) ||
      this.textResolutionMultiplier <= 0
    ) {
      console.error(
        '[VisualManager] Invalid textResolutionMultiplier in createKindLabel:',
        {
          textResolutionMultiplier: this.textResolutionMultiplier,
          kind,
        },
      );
      // Fall back to base resolution
      const kindText = new Text({
        text: kind,
        style: {
          fontFamily: 'Arial',
          fontSize: KIND_LABEL_FONT_SIZE,
          letterSpacing: KIND_LABEL_LETTER_SPACING,
          fill: 0xffffff,
          stroke: { color: 0x000000, width: 2 },
          align: 'center',
        },
        resolution: 2, // Base resolution
      });
      kindText.anchor.set(0.5);
      kindText.y = 0;
      return kindText;
    }

    // Use lower base resolution for labels (2x instead of 3x)
    const baseResolution = 2;
    const textResolution = baseResolution * this.textResolutionMultiplier;

    // Clamp resolution to reasonable limits
    const maxResolution = 20; // Lower than createText since labels are less critical
    const clampedResolution = Math.min(textResolution, maxResolution);

    const kindText = new Text({
      text: kind,
      style: {
        fontFamily: 'Arial',
        fontSize: KIND_LABEL_FONT_SIZE,
        letterSpacing: KIND_LABEL_LETTER_SPACING,
        fill: 0xffffff, // White text
        stroke: { color: 0x000000, width: 2 }, // Black outline for readability
        align: 'center',
      },
      resolution: clampedResolution,
    });
    kindText.anchor.set(0.5); // Center the text
    kindText.y = 0; // Center vertically in the object

    return kindText;
  }

  /**
   * Start smooth hover animation using ticker (M2-T4).
   */
  private startHoverAnimation(): void {
    if (!this.app || this.hoverAnimationActive) {
      return;
    }

    this.hoverAnimationActive = true;

    const hoverTicker = () => {
      if (!this.app) {
        this.hoverAnimationActive = false;
        return;
      }

      let hasActiveAnimation = false;

      // Animate all visuals towards their target scale
      for (const [, visual] of this.objectVisuals) {
        const targetScale = visual.targetScale ?? 1.0;
        const currentScale = visual.scale.x;

        // Lerp towards target (smooth easing)
        const lerpFactor = 0.25; // Higher = faster animation
        const newScale =
          currentScale + (targetScale - currentScale) * lerpFactor;

        // Only update if there's a meaningful difference
        if (Math.abs(newScale - currentScale) > 0.001) {
          visual.scale.set(newScale);
          hasActiveAnimation = true;
        } else if (Math.abs(targetScale - currentScale) > 0.001) {
          // Snap to target if very close
          visual.scale.set(targetScale);
        }
      }

      // Render if animation is active
      if (hasActiveAnimation) {
        this.app.renderer.render(this.app.stage);
      } else {
        // Stop ticker when all animations complete
        this.app.ticker.remove(hoverTicker);
        this.hoverAnimationActive = false;

        // CRITICAL: Only stop the ticker if there are no other listeners
        // Other managers (like AnimationManager) may have active animations
        // Check listener count: if count <= 1, it's just the Application's auto-render listener
        if (this.app.ticker.started && this.app.ticker.count <= 1) {
          this.app.ticker.stop();
        }
      }
    };

    this.app.ticker.add(hoverTicker);

    // CRITICAL: With autoStart: false (for iOS stability), we must manually start the ticker
    if (!this.app.ticker.started) {
      this.app.ticker.start();
    }
  }

  /**
   * Calculate screen coordinates for objects (M3.5.1-T6).
   */
  calculateScreenCoords(
    ids: string[],
    sceneManager: SceneManager,
    devicePixelRatio: number,
  ): Array<{
    id: string;
    x: number;
    y: number;
    width: number;
    height: number;
  }> {
    const screenCoords: Array<{
      id: string;
      x: number;
      y: number;
      width: number;
      height: number;
    }> = [];

    for (const id of ids) {
      const visual = this.objectVisuals.get(id);
      const obj = sceneManager.getObject(id);

      if (visual && obj) {
        // Use PixiJS toGlobal() to convert visual's position to canvas coordinates
        const canvasPos = visual.toGlobal({ x: 0, y: 0 });

        // Convert to DOM coordinates (divide by devicePixelRatio)
        const domX = canvasPos.x / devicePixelRatio;
        const domY = canvasPos.y / devicePixelRatio;

        // Calculate dimensions based on object type
        let width = 0;
        let height = 0;

        if (obj._kind === ObjectKind.Stack) {
          width = (STACK_WIDTH * this.cameraScale) / devicePixelRatio;
          height = (STACK_HEIGHT * this.cameraScale) / devicePixelRatio;
        } else if (
          obj._kind === ObjectKind.Zone &&
          obj._meta?.width &&
          obj._meta?.height
        ) {
          width =
            ((obj._meta.width as number) * this.cameraScale) / devicePixelRatio;
          height =
            ((obj._meta.height as number) * this.cameraScale) /
            devicePixelRatio;
        } else if (obj._kind === ObjectKind.Token) {
          const radius =
            (getTokenSize(obj) * this.cameraScale) / devicePixelRatio;
          width = radius * 2;
          height = radius * 2;
        } else if (obj._kind === ObjectKind.Mat) {
          const radius =
            (getMatSize(obj) * this.cameraScale) / devicePixelRatio;
          width = radius * 2;
          height = radius * 2;
        } else if (obj._kind === ObjectKind.Counter) {
          const dims = getCounterDimensions(obj);
          width = (dims.width * this.cameraScale) / devicePixelRatio;
          height = (dims.height * this.cameraScale) / devicePixelRatio;
        }

        screenCoords.push({
          id,
          x: domX,
          y: domY,
          width,
          height,
        });
      }
    }

    return screenCoords;
  }

  /**
   * Whether the hover/drag scale lerp is still running. It advances once per
   * ticker frame, so how long it takes depends on frame rate.
   */
  isScaleAnimating(): boolean {
    return this.hoverAnimationActive;
  }

  /**
   * Request a render (convenience method).
   */
  requestRender(): void {
    if (this.app) {
      this.app.renderer.render(this.app.stage);
    }
  }

  /**
   * Clear all visuals.
   */
  clear(worldContainer: Container): void {
    // Remove all visuals from world container and destroy them
    for (const [, visual] of this.objectVisuals) {
      worldContainer.removeChild(visual);
      visual.destroy();
    }

    this.objectVisuals.clear();
    this.currentStackTargetId = null;
    this.currentAttachTargetId = null;
    this.currentDragActionObjectId = null;
    this.currentDragActionPreview = null;
  }
}
