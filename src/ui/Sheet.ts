const HALF = 0.46;
const FLICK = 0.45;
const DISMISS = 0.24;
const FULL = 0.72;
const SLOP = 5;

/** Sizes a bottom sheet: closed, half or full height, dragged by its handle. */
export class Sheet {
  private drag: { readonly id: number; readonly from: number; readonly height: number } | null = null;
  private dragged = false;
  private last = { y: 0, at: 0, speed: 0 };

  public constructor(
    private readonly shell: HTMLElement,
    handles: Iterable<HTMLElement>,
    private readonly onDismiss: () => void
  ) {
    for (const handle of handles) {
      handle.addEventListener('pointerdown', (event) => this.begin(event, handle));
      handle.addEventListener('pointermove', (event) => this.move(event));
      handle.addEventListener('pointerup', (event) => this.end(event));
      handle.addEventListener('pointercancel', (event) => this.end(event));
      handle.addEventListener('click', () => {
        if (!this.dragged) {
          this.set(this.isFull ? 'half' : 'full');
        }
      });
    }
    this.set('half');
  }

  public set(size: 'half' | 'full'): void {
    this.shell.dataset.sheetSize = size;
    this.shell.style.setProperty('--sheet-share', String(size === 'half' ? HALF : 1));
  }

  private get isFull(): boolean {
    return this.shell.dataset.sheetSize === 'full';
  }

  private begin(event: PointerEvent, handle: HTMLElement): void {
    const sheet = handle.closest<HTMLElement>('.sheet');
    if (sheet === null || !event.isPrimary) {
      return;
    }
    handle.setPointerCapture(event.pointerId);
    this.dragged = false;
    this.drag = { id: event.pointerId, from: event.clientY, height: sheet.clientHeight };
    this.last = { y: event.clientY, at: event.timeStamp, speed: 0 };
  }

  private move(event: PointerEvent): void {
    if (this.drag === null || this.drag.id !== event.pointerId) {
      return;
    }
    const elapsed = Math.max(1, event.timeStamp - this.last.at);
    this.last = {
      y: event.clientY,
      at: event.timeStamp,
      speed: (event.clientY - this.last.y) / elapsed
    };
    this.dragged ||= Math.abs(event.clientY - this.drag.from) > SLOP;
    if (!this.dragged) {
      return;
    }
    this.shell.classList.add('is-sheet-dragging');
    this.shell.style.setProperty('--sheet-share', String(this.shareAt(event.clientY)));
  }

  private end(event: PointerEvent): void {
    if (this.drag === null || this.drag.id !== event.pointerId) {
      return;
    }
    const share = this.shareAt(event.clientY);
    this.drag = null;
    this.shell.classList.remove('is-sheet-dragging');
    if (!this.dragged) {
      return;
    }
    const { speed } = this.last;
    if (share < DISMISS || (speed > FLICK && share <= HALF)) {
      this.set('half');
      this.onDismiss();
    } else {
      this.set((share > FULL && speed < FLICK) || speed < -FLICK ? 'full' : 'half');
    }
  }

  private shareAt(y: number): number {
    if (this.drag === null) {
      return HALF;
    }
    const room = this.shell.clientHeight;
    return Math.min(1, Math.max(0.05, (this.drag.height + this.drag.from - y) / room));
  }
}
