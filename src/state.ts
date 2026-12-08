// Per-buffer perspective state (spec §5.7). Keyed by document URI string.

/** `stage` undefined means the perspective is off. */
export interface BufferState { stage: number | undefined; follow: boolean }

export class PerspectiveStore {
  private readonly states = new Map<string, BufferState>();
  private readonly defaultFollow: () => boolean;

  constructor(defaultFollow: () => boolean) {
    this.defaultFollow = defaultFollow;
  }

  get(uri: string): BufferState {
    let s = this.states.get(uri);
    if (!s) {
      s = { stage: undefined, follow: this.defaultFollow() };
      this.states.set(uri, s);
    }
    return { ...s };
  }

  /** Returns true iff something changed. */
  set(uri: string, patch: Partial<BufferState>): boolean {
    const old = this.get(uri);
    const next = { ...old, ...patch };
    if (next.stage === old.stage && next.follow === old.follow) return false;
    this.states.set(uri, next);
    return true;
  }

  delete(uri: string): void {
    this.states.delete(uri);
  }
}

export function statusText(s: BufferState): string {
  if (s.stage === undefined) return 'Stage-O-Vision: off';
  return `Stage-O-Vision: ${s.stage}${s.follow ? ' (follow)' : ''}`;
}

export function stepUp(s: BufferState, maxStage: number): number {
  return s.stage === undefined ? 0 : Math.min(s.stage + 1, maxStage);
}

/** The stage to keep after an edit changed the file's max stage. */
export function clampStage(s: BufferState, maxStage: number): number | undefined {
  return s.stage === undefined ? undefined : Math.min(s.stage, maxStage);
}

export function stepDown(s: BufferState): number | undefined {
  return s.stage === undefined ? undefined : Math.max(0, s.stage - 1);
}
