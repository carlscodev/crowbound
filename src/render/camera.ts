import { TILE_H, TILE_W } from '../core/constants.ts';

export interface CameraBounds {
  minWx: number;
  maxWx: number;
  minWy: number;
  maxWy: number;
}

/**
 * Smooth inertial touch pan, two-finger pinch-to-zoom, mouse wheel & drag camera.
 */
export class DioramaCamera {
  x = 0; // Local world pixels
  y = 0;
  zoom = 1.05;
  readonly minZoom = 0.52;
  readonly maxZoom = 2.05;

  private vx = 0;
  private vy = 0;
  private recenterTarget: { x: number; y: number; zoom: number } | null = null;

  private readonly pointers = new Map<number, { x: number; y: number }>();
  private dragOrigin: { x: number; y: number } | null = null;
  private dragMoved = false;
  private lastPinchDist = 0;

  private readonly onTapCallback: (screenX: number, screenY: number) => void;
  private readonly onInteractCallback: () => void;

  constructor(
    canvas: HTMLElement,
    onTap: (screenX: number, screenY: number) => void,
    onFirstInteract: () => void,
  ) {
    this.onTapCallback = onTap;
    this.onInteractCallback = onFirstInteract;

    // Slightly closer framing on narrow mobile screens
    if (typeof window !== 'undefined' && window.innerWidth < 520) {
      this.zoom = 0.92;
    }

    canvas.addEventListener('pointerdown', this.onPointerDown);
    canvas.addEventListener('pointermove', this.onPointerMove);
    canvas.addEventListener('pointerup', this.onPointerUp);
    canvas.addEventListener('pointercancel', this.onPointerUp);
    canvas.addEventListener('wheel', this.onWheel, { passive: false });
  }

  private readonly onPointerDown = (e: PointerEvent): void => {
    this.onInteractCallback();
    this.recenterTarget = null;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (this.pointers.size === 1) {
      this.dragOrigin = { x: e.clientX, y: e.clientY };
      this.dragMoved = false;
      this.vx = 0;
      this.vy = 0;
    } else if (this.pointers.size === 2) {
      this.dragMoved = true;
      const pts = Array.from(this.pointers.values());
      const a = pts[0];
      const b = pts[1];
      if (a && b) {
        this.lastPinchDist = Math.hypot(a.x - b.x, a.y - b.y);
      }
    }
  };

  private readonly onPointerMove = (e: PointerEvent): void => {
    const prev = this.pointers.get(e.pointerId);
    if (!prev) return;
    const dx = e.clientX - prev.x;
    const dy = e.clientY - prev.y;
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (this.pointers.size === 1) {
      if (this.dragOrigin && Math.hypot(e.clientX - this.dragOrigin.x, e.clientY - this.dragOrigin.y) > 9) {
        this.dragMoved = true;
      }
      if (this.dragMoved) {
        const moveX = -dx / this.zoom;
        const moveY = -dy / this.zoom;
        this.x += moveX;
        this.y += moveY;
        this.vx = moveX * 0.72 + this.vx * 0.28;
        this.vy = moveY * 0.72 + this.vy * 0.28;
      }
    } else if (this.pointers.size === 2) {
      const pts = Array.from(this.pointers.values());
      const a = pts[0];
      const b = pts[1];
      if (a && b) {
        const dist = Math.hypot(a.x - b.x, a.y - b.y);
        if (this.lastPinchDist > 10) {
          const factor = dist / this.lastPinchDist;
          this.zoom = Math.max(this.minZoom, Math.min(this.maxZoom, this.zoom * factor));
        }
        this.lastPinchDist = dist;
      }
    }
  };

  private readonly onPointerUp = (e: PointerEvent): void => {
    const wasSingle = this.pointers.size === 1;
    this.pointers.delete(e.pointerId);
    if (wasSingle && !this.dragMoved && e.type === 'pointerup') {
      this.onTapCallback(e.clientX, e.clientY);
    }
    if (this.pointers.size < 2) {
      this.lastPinchDist = 0;
    }
  };

  private readonly onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    this.onInteractCallback();
    this.recenterTarget = null;
    const factor = e.deltaY < 0 ? 1.09 : 0.92;
    this.zoom = Math.max(this.minZoom, Math.min(this.maxZoom, this.zoom * factor));
  };

  recenterOn(wx: number, wy: number, targetZoom?: number): void {
    this.vx = 0;
    this.vy = 0;
    this.recenterTarget = {
      x: wx * TILE_W,
      y: wy * TILE_H,
      zoom: targetZoom ?? (typeof window !== 'undefined' && window.innerWidth < 520 ? 0.95 : 1.08),
    };
  }

  getWorldFocus(): { wx: number; wy: number } {
    return { wx: this.x / TILE_W, wy: this.y / TILE_H };
  }

  getVisibleWorldBounds(viewportW: number, viewportH: number): CameraBounds {
    const halfW = (viewportW * 0.5) / this.zoom + TILE_W * 2.5;
    const halfH = (viewportH * 0.5) / this.zoom + TILE_H * 3.5;
    return {
      minWx: Math.floor((this.x - halfW) / TILE_W),
      maxWx: Math.ceil((this.x + halfW) / TILE_W),
      minWy: Math.floor((this.y - halfH) / TILE_H),
      maxWy: Math.ceil((this.y + halfH) / TILE_H),
    };
  }

  update(dtSec: number): void {
    const frameScale = Math.min(2.5, dtSec * 60);
    if (this.recenterTarget) {
      const k = 1 - Math.pow(0.84, frameScale);
      this.x += (this.recenterTarget.x - this.x) * k;
      this.y += (this.recenterTarget.y - this.y) * k;
      this.zoom += (this.recenterTarget.zoom - this.zoom) * k;
      if (
        Math.abs(this.x - this.recenterTarget.x) < 0.8 &&
        Math.abs(this.y - this.recenterTarget.y) < 0.8
      ) {
        this.x = this.recenterTarget.x;
        this.y = this.recenterTarget.y;
        this.recenterTarget = null;
      }
      return;
    }

    if (this.pointers.size === 0) {
      if (Math.hypot(this.vx, this.vy) > 0.08) {
        this.x += this.vx * frameScale;
        this.y += this.vy * frameScale;
        const damping = Math.pow(0.91, frameScale);
        this.vx *= damping;
        this.vy *= damping;
      } else {
        this.vx = 0;
        this.vy = 0;
      }
    }
  }
}
