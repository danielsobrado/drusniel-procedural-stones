import { LAB_CONFIG } from '../config/labConfig';
import { createStarterProject } from './StarterProject';
import {
  createDefaultProject,
  normalizeProject,
  type ProjectState
} from './ProjectState';
import type { StoneStageKind } from '../stones/StoneStages';

export type StateChangeReason =
  | 'project'
  | 'stone'
  | 'source'
  | 'stages'
  | 'selection'
  | 'mode'
  | 'viewport'
  | 'cluster'
  | 'formation'
  | 'field'
  | 'floor'
  | 'light'
  | 'surface'
  | 'sculpt'
  | 'walk'
  | 'arena'
  | 'mined'
  | 'splats';

/** A project with its own history, set aside for comparison. */
export interface ProjectSlot {
  readonly project: ProjectState;
  readonly undo: readonly ProjectState[];
  readonly redo: readonly ProjectState[];
}

export type StateListener = (state: ProjectState, reason: StateChangeReason) => void;

/**
 * Same pattern as the texture lab: a cloned project snapshot, reasoned
 * notifications, undo/redo with one step per slider drag, and a
 * debounced localStorage autosave.
 */
export class AppState {
  private project: ProjectState;
  private readonly listeners = new Set<StateListener>();
  private undoStack: ProjectState[] = [];
  private redoStack: ProjectState[] = [];
  private pendingHistoryBase: ProjectState | null = null;
  private autosaveTimer: number | null = null;

  public constructor() {
    this.project = this.restoreAutosave() ?? createStarterProject();
  }

  public get state(): ProjectState {
    return this.project;
  }

  public subscribe(listener: StateListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  public canUndo(): boolean {
    return this.undoStack.length > 0 || this.pendingHistoryBase !== null;
  }

  public canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  public undo(): boolean {
    this.flushHistory();
    const previous = this.undoStack.pop();
    if (previous === undefined) {
      return false;
    }
    this.redoStack.push(structuredClone(this.project));
    this.project = this.keepTools(previous);
    this.emit('project');
    return true;
  }

  public redo(): boolean {
    this.flushHistory();
    const next = this.redoStack.pop();
    if (next === undefined) {
      return false;
    }
    this.undoStack.push(structuredClone(this.project));
    this.project = this.keepTools(next);
    this.emit('project');
    return true;
  }

  /**
   * Apply a mutation. Coalesced edits share one undo entry with the committed
   * edit that follows them, so a drag stays a single step however long it takes.
   */
  public update(
    reason: StateChangeReason,
    mutate: (draft: ProjectState) => void,
    options: { coalesce?: boolean } = {}
  ): void {
    if (this.pendingHistoryBase === null) {
      this.pendingHistoryBase = structuredClone(this.project);
    }
    const draft = structuredClone(this.project);
    mutate(draft);
    this.project = normalizeProject(draft);
    if (options.coalesce !== true) {
      this.flushHistory();
    }
    this.emit(reason);
  }

  public replaceProject(raw: unknown): void {
    this.flushHistory();
    this.undoStack.push(structuredClone(this.project));
    this.redoStack.length = 0;
    this.project = normalizeProject(raw);
    this.emit('project');
  }

  /** Apply a change to tools or the view, which undo passes over. */
  public adjust(reason: StateChangeReason, mutate: (draft: ProjectState) => void): void {
    this.flushHistory();
    const draft = structuredClone(this.project);
    mutate(draft);
    this.project = normalizeProject(draft);
    this.emit(reason);
  }

  /** History restores the work, not the brush in hand or the way it is viewed. */
  private keepTools(restored: ProjectState): ProjectState {
    const { sculpt, brush, turntable, wireframe, views } = this.project;
    return {
      ...restored,
      sculpt,
      brush: { ...brush, resolution: restored.brush.resolution },
      turntable,
      wireframe,
      views
    };
  }

  /** A copy of the present state to compare against, with an empty history. */
  public park(): ProjectSlot {
    this.flushHistory();
    return { project: structuredClone(this.project), undo: [], redo: [] };
  }

  /** Bring a parked project on stage and return the one it replaces. */
  public exchange(slot: ProjectSlot): ProjectSlot {
    this.flushHistory();
    const parked = { project: this.project, undo: this.undoStack, redo: this.redoStack };
    this.project = slot.project;
    this.undoStack = [...slot.undo];
    this.redoStack = [...slot.redo];
    this.emit('project');
    return parked;
  }

  public resetProject(): void {
    this.replaceProject(createDefaultProject());
  }

  public selectStage(kind: StoneStageKind | null): void {
    if (this.project.selectedStageKind === kind) {
      return;
    }
    this.project.selectedStageKind = kind;
    this.emit('selection');
  }

  private flushHistory(): void {
    const base = this.pendingHistoryBase;
    if (base === null) {
      return;
    }
    this.pendingHistoryBase = null;
    if (JSON.stringify(base) === JSON.stringify(this.project)) {
      return;
    }
    this.undoStack.push(base);
    this.redoStack.length = 0;
    if (this.undoStack.length > LAB_CONFIG.app.historyLimit) {
      this.undoStack.shift();
    }
  }

  private emit(reason: StateChangeReason): void {
    for (const listener of this.listeners) {
      listener(this.project, reason);
    }
    this.scheduleAutosave();
  }

  private scheduleAutosave(): void {
    if (this.autosaveTimer !== null) {
      window.clearTimeout(this.autosaveTimer);
    }
    this.autosaveTimer = window.setTimeout(() => {
      try {
        window.localStorage.setItem(
          LAB_CONFIG.app.autosaveKey,
          JSON.stringify(this.project)
        );
      } catch {
        // Storage may be unavailable; autosave is best-effort.
      }
    }, LAB_CONFIG.app.autosaveDelayMs);
  }

  private restoreAutosave(): ProjectState | null {
    try {
      const raw = window.localStorage.getItem(LAB_CONFIG.app.autosaveKey);
      if (raw === null) {
        return null;
      }
      return normalizeProject(JSON.parse(raw));
    } catch {
      return null;
    }
  }
}
