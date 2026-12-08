import * as THREE from 'three';

export interface CameraBounds {
  minWx: number;
  maxWx: number;
  minWy: number;
  maxWy: number;
}

const DEFAULT_YAW = 0.42;
const DEFAULT_PITCH = 0.78;

export interface PrimaryDragHooks {
  shouldCapture: () => boolean;
  onStart: (screenX: number, screenY: number) => void;
  onMove: (screenX: number, screenY: number) => void;
  onEnd: (screenX: number, screenY: number) => void;
  onCancel: () => void;
}

/**
 * Tactile 3D Perspective Diorama Camera:
 * - 1-finger drag / Left-mouse drag: smooth inertial ground-plane pan aligned with camera yaw
 * - 2-finger pinch / Wheel: smooth distance zoom
 * - 2-finger twist / Right-mouse drag / Shift+drag / Q & E: smooth 360° 3D orbit rotation & pitch tilt
 * - Clean tap (< 9 px drag): fires onTap(screenX, screenY) for 3D raycast picking & water splashes
 */
export class DioramaCamera {
  readonly threeCamera: THREE.PerspectiveCamera;

  targetX = 0;
  targetZ = 0;
  distance = 24;
  yaw = DEFAULT_YAW;
  pitch = DEFAULT_PITCH;

  readonly minDistance = 10.5;
  readonly maxDistance = 220;
  readonly minPitch = 0.44;
  readonly maxPitch = 1.18;

  private vx = 0;
  private vz = 0;
  private recenterTarget: { x: number; z: number; distance: number; yaw: number; pitch: number } | null = null;

  private readonly pointers = new Map<number, { x: number; y: number; button: number }>();
  private dragOrigin: { x: number; y: number } | null = null;
  private dragMoved = false;
  private orbitMode = false;
  private capturingToolDrag = false;
  private lastPinchDist = 0;
  private lastPinchAngle = 0;
  private lastPinchMidX = 0;
  private lastPinchMidY = 0;
  private readonly keysHeld = new Set<string>();

  private readonly onTapCallback: (screenX: number, screenY: number) => void;
  private readonly onInteractCallback: () => void;
  private primaryDragHooks: PrimaryDragHooks | null = null;

  private readonly raycaster = new THREE.Raycaster();
  private readonly ndcScratch = new THREE.Vector2();
  private readonly projScratch = new THREE.Vector3();
  private readonly groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private readonly hitScratch = new THREE.Vector3();

  constructor(
    canvas: HTMLElement,
    onTap: (screenX: number, screenY: number) => void,
    onFirstInteract: () => void,
  ) {
    this.onTapCallback = onTap;
    this.onInteractCallback = onFirstInteract;

    const aspect =
      typeof window !== 'undefined' && window.innerHeight > 0
        ? window.innerWidth / window.innerHeight
        : 16 / 9;
    this.threeCamera = new THREE.PerspectiveCamera(34, aspect, 0.5, 950);

    if (typeof window !== 'undefined' && window.innerWidth < 520) {
      this.distance = 28.5;
    }

    canvas.addEventListener('pointerdown', this.onPointerDown);
    canvas.addEventListener('pointermove', this.onPointerMove);
    canvas.addEventListener('pointerup', this.onPointerUp);
    canvas.addEventListener('pointercancel', this.onPointerUp);
    canvas.addEventListener('wheel', this.onWheel, { passive: false });
    canvas.addEventListener('contextmenu', this.onContextMenu);
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);

    this.syncCameraTransform();
  }

  setPrimaryDragHooks(hooks: PrimaryDragHooks | null): void {
    this.primaryDragHooks = hooks;
  }

  /** Normalized compatibility zoom metric (used for hit-slop scaling) */
  get zoom(): number {
    return 24 / Math.max(8, this.distance);
  }

  private readonly onContextMenu = (e: Event): void => {
    e.preventDefault();
  };

  private readonly onKeyDown = (e: KeyboardEvent): void => {
    if (document.activeElement && ['INPUT', 'TEXTAREA'].includes(document.activeElement.tagName)) return;
    this.keysHeld.add(e.key.toLowerCase());
  };

  private readonly onKeyUp = (e: KeyboardEvent): void => {
    this.keysHeld.delete(e.key.toLowerCase());
  };

  private readonly onPointerDown = (e: PointerEvent): void => {
    this.onInteractCallback();
    this.recenterTarget = null;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, button: e.button });

    if (this.pointers.size === 1) {
      this.dragOrigin = { x: e.clientX, y: e.clientY };
      this.dragMoved = false;
      this.orbitMode = e.button === 2 || e.shiftKey;
      this.vx = 0;
      this.vz = 0;
      if (!this.orbitMode && e.button === 0 && this.primaryDragHooks?.shouldCapture()) {
        this.capturingToolDrag = true;
        this.primaryDragHooks.onStart(e.clientX, e.clientY);
      } else {
        this.capturingToolDrag = false;
      }
    } else if (this.pointers.size === 2) {
      if (this.capturingToolDrag) {
        this.capturingToolDrag = false;
        this.primaryDragHooks?.onCancel();
      }
      this.dragMoved = true;
      const pts = Array.from(this.pointers.values());
      const a = pts[0];
      const b = pts[1];
      if (a && b) {
        this.lastPinchDist = Math.hypot(a.x - b.x, a.y - b.y);
        this.lastPinchAngle = Math.atan2(b.y - a.y, b.x - a.x);
        this.lastPinchMidX = (a.x + b.x) * 0.5;
        this.lastPinchMidY = (a.y + b.y) * 0.5;
      }
    }
  };

  private readonly onPointerMove = (e: PointerEvent): void => {
    const prev = this.pointers.get(e.pointerId);
    if (!prev) return;
    const dx = e.clientX - prev.x;
    const dy = e.clientY - prev.y;
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, button: prev.button });

    if (this.pointers.size === 1) {
      if (this.dragOrigin && Math.hypot(e.clientX - this.dragOrigin.x, e.clientY - this.dragOrigin.y) > 9) {
        this.dragMoved = true;
      }
      if (this.capturingToolDrag) {
        this.primaryDragHooks?.onMove(e.clientX, e.clientY);
        return;
      }
      if (this.dragMoved) {
        if (this.orbitMode || e.shiftKey || this.distance > 96) {
          this.yaw -= dx * 0.0065;
          const minP = this.distance > 96 ? -0.95 : this.minPitch;
          const maxP = this.distance > 96 ? 1.25 : this.maxPitch;
          this.pitch = Math.max(minP, Math.min(maxP, this.pitch + dy * 0.005));
        } else {
          // Ground-plane pan aligned with camera yaw
          const panScale = this.distance * 0.00145;
          const cosY = Math.cos(this.yaw);
          const sinY = Math.sin(this.yaw);
          const rightX = cosY;
          const rightZ = -sinY;
          const fwdX = -sinY;
          const fwdZ = -cosY;

          const moveX = (-dx * rightX + dy * fwdX) * panScale;
          const moveZ = (-dx * rightZ + dy * fwdZ) * panScale;
          this.targetX += moveX;
          this.targetZ += moveZ;
          this.vx = moveX * 0.72 + this.vx * 0.28;
          this.vz = moveZ * 0.72 + this.vz * 0.28;
        }
      }
    } else if (this.pointers.size === 2) {
      const pts = Array.from(this.pointers.values());
      const a = pts[0];
      const b = pts[1];
      if (a && b) {
        const dist = Math.hypot(a.x - b.x, a.y - b.y);
        const angle = Math.atan2(b.y - a.y, b.x - a.x);
        const midX = (a.x + b.x) * 0.5;
        const midY = (a.y + b.y) * 0.5;

        if (this.lastPinchDist > 12) {
          const factor = this.lastPinchDist / Math.max(12, dist);
          this.distance = Math.max(this.minDistance, Math.min(this.maxDistance, this.distance * factor));

          // 2-finger pan so mobile players can still move camera smoothly while drawing walls with 1 finger
          const mdx = midX - this.lastPinchMidX;
          const mdy = midY - this.lastPinchMidY;
          if (Math.hypot(mdx, mdy) < 90) {
            const panScale = this.distance * 0.00135;
            const cosY = Math.cos(this.yaw);
            const sinY = Math.sin(this.yaw);
            this.targetX += (-mdx * cosY + mdy * -sinY) * panScale;
            this.targetZ += (-mdx * -sinY + mdy * -cosY) * panScale;
          }
        }

        let dAng = angle - this.lastPinchAngle;
        if (dAng > Math.PI) dAng -= Math.PI * 2;
        if (dAng < -Math.PI) dAng += Math.PI * 2;
        if (Math.abs(dAng) < 0.35) {
          this.yaw -= dAng * 0.9;
        }

        this.lastPinchDist = dist;
        this.lastPinchAngle = angle;
        this.lastPinchMidX = midX;
        this.lastPinchMidY = midY;
      }
    }
  };

  private readonly onPointerUp = (e: PointerEvent): void => {
    const wasSingle = this.pointers.size === 1;
    const wasRight = this.orbitMode;
    const wasToolDrag = this.capturingToolDrag;
    this.pointers.delete(e.pointerId);
    if (wasToolDrag && this.pointers.size === 0) {
      this.capturingToolDrag = false;
      if (e.type === 'pointerup') {
        this.primaryDragHooks?.onEnd(e.clientX, e.clientY);
      } else {
        this.primaryDragHooks?.onCancel();
      }
    } else if (wasSingle && !this.dragMoved && !wasRight && e.type === 'pointerup') {
      this.onTapCallback(e.clientX, e.clientY);
    }
    if (this.pointers.size < 2) {
      this.lastPinchDist = 0;
    }
    if (this.pointers.size === 0) {
      this.orbitMode = false;
      this.capturingToolDrag = false;
    }
  };

  private readonly onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    this.onInteractCallback();
    this.recenterTarget = null;
    const factor = e.deltaY < 0 ? 0.87 : 1.15;
    this.distance = Math.max(this.minDistance, Math.min(this.maxDistance, this.distance * factor));
    if (this.distance < 85 && this.pitch < this.minPitch) {
      this.pitch = this.minPitch;
    }
  };

  private lastAspect = 0;

  setAspect(width: number, height: number): void {
    if (height <= 0) return;
    const next = width / height;
    if (Math.abs(next - this.lastAspect) < 0.0005) return;
    this.lastAspect = next;
    this.threeCamera.aspect = next;
    this.threeCamera.updateProjectionMatrix();
  }

  orbitBy(deltaYaw: number, deltaPitch = 0): void {
    this.recenterTarget = null;
    this.yaw += deltaYaw;
    this.pitch = Math.max(this.minPitch, Math.min(this.maxPitch, this.pitch + deltaPitch));
  }

  /** Normalized 0..1 altitude blend into JordGlob orbital space view. */
  getSpaceBlend(): number {
    if (this.distance <= 52) return 0;
    if (this.distance >= 84) return 1;
    const t = (this.distance - 52) / (84 - 52);
    return t * t * (3 - 2 * t);
  }

  isInSpace(): boolean {
    return this.distance >= 74;
  }

  toggleSpaceOrbit(wx?: number, wy?: number): boolean {
    this.vx = 0;
    this.vz = 0;
    if (this.distance >= 90) {
      const groundDist = typeof window !== 'undefined' && window.innerWidth < 520 ? 28.5 : 24;
      this.recenterTarget = {
        x: wx ?? this.targetX,
        z: wy ?? this.targetZ,
        distance: groundDist,
        yaw: DEFAULT_YAW,
        pitch: DEFAULT_PITCH,
      };
      return false;
    }
    this.recenterTarget = {
      x: wx ?? this.targetX,
      z: wy ?? this.targetZ,
      distance: 168,
      yaw: this.yaw + 0.35,
      pitch: 0.42,
    };
    return true;
  }

  recenterOn(wx: number, wy: number, targetDistance?: number): void {
    this.vx = 0;
    this.vz = 0;
    const defaultDist = typeof window !== 'undefined' && window.innerWidth < 520 ? 28.5 : 24;
    this.recenterTarget = {
      x: wx,
      z: wy,
      distance: targetDistance ?? defaultDist,
      yaw: DEFAULT_YAW,
      pitch: DEFAULT_PITCH,
    };
  }

  getWorldFocus(): { wx: number; wy: number } {
    return { wx: this.targetX, wy: this.targetZ };
  }

  getVisibleWorldBounds(_viewportW: number, _viewportH: number): CameraBounds {
    const span = Math.ceil(this.distance * 0.92 + 12);
    return {
      minWx: Math.floor(this.targetX - span),
      maxWx: Math.ceil(this.targetX + span),
      minWy: Math.floor(this.targetZ - span),
      maxWy: Math.ceil(this.targetZ + span),
    };
  }

  projectWorldToScreen(
    wx: number,
    wy: number,
    wz: number,
    viewportW: number,
    viewportH: number,
  ): { sx: number; sy: number; inFront: boolean } {
    this.projScratch.set(wx, wy, wz);
    this.projScratch.project(this.threeCamera);
    return {
      sx: (this.projScratch.x * 0.5 + 0.5) * viewportW,
      sy: (-this.projScratch.y * 0.5 + 0.5) * viewportH,
      inFront: this.projScratch.z < 1.0,
    };
  }

  screenToGroundWorld(
    screenX: number,
    screenY: number,
    viewportW: number,
    viewportH: number,
    planeY = 0,
  ): { wx: number; wy: number } {
    this.ndcScratch.set((screenX / Math.max(1, viewportW)) * 2 - 1, -(screenY / Math.max(1, viewportH)) * 2 + 1);
    this.raycaster.setFromCamera(this.ndcScratch, this.threeCamera);
    this.groundPlane.constant = -planeY;
    const hit = this.raycaster.ray.intersectPlane(this.groundPlane, this.hitScratch);
    if (!hit) {
      return { wx: this.targetX, wy: this.targetZ };
    }
    return { wx: hit.x, wy: hit.z };
  }

  update(dtSec: number): void {
    const frameScale = Math.min(2.5, dtSec * 60);

    // Optional keyboard orbit Q/E and WASD pan for desktop exploration
    if (this.keysHeld.size > 0) {
      this.recenterTarget = null;
      if (this.keysHeld.has('q')) this.yaw += 0.025 * frameScale;
      if (this.keysHeld.has('e')) this.yaw -= 0.025 * frameScale;
    }

    if (this.recenterTarget) {
      const k = 1 - Math.pow(0.84, frameScale);
      this.targetX += (this.recenterTarget.x - this.targetX) * k;
      this.targetZ += (this.recenterTarget.z - this.targetZ) * k;
      this.distance += (this.recenterTarget.distance - this.distance) * k;
      this.yaw += (this.recenterTarget.yaw - this.yaw) * k;
      this.pitch += (this.recenterTarget.pitch - this.pitch) * k;
      if (
        Math.abs(this.targetX - this.recenterTarget.x) < 0.05 &&
        Math.abs(this.targetZ - this.recenterTarget.z) < 0.05 &&
        Math.abs(this.distance - this.recenterTarget.distance) < 0.1
      ) {
        this.targetX = this.recenterTarget.x;
        this.targetZ = this.recenterTarget.z;
        this.distance = this.recenterTarget.distance;
        this.yaw = this.recenterTarget.yaw;
        this.pitch = this.recenterTarget.pitch;
        this.recenterTarget = null;
      }
    } else if (this.pointers.size === 0) {
      if (Math.hypot(this.vx, this.vz) > 0.004) {
        this.targetX += this.vx * frameScale;
        this.targetZ += this.vz * frameScale;
        const damping = Math.pow(0.90, frameScale);
        this.vx *= damping;
        this.vz *= damping;
      } else {
        this.vx = 0;
        this.vz = 0;
      }
    }

    this.syncCameraTransform();
  }

  syncCameraTransform(): void {
    const spaceBlend = this.getSpaceBlend();
    const lookY = 0.25 * (1 - spaceBlend) - 36 * spaceBlend;
    const horiz = Math.cos(this.pitch) * this.distance;
    const camY = lookY + Math.sin(this.pitch) * this.distance;
    const camX = this.targetX + Math.sin(this.yaw) * horiz;
    const camZ = this.targetZ + Math.cos(this.yaw) * horiz;

    this.threeCamera.position.set(camX, camY, camZ);
    this.threeCamera.lookAt(this.targetX, lookY, this.targetZ);
    this.threeCamera.updateMatrixWorld();
  }
}
