// Stage analysis (spec §5.4): top level is stage 0, a quote body is one higher,
// an escape operand one lower. The delimiters .< >. .~ sit at the outer stage but
// also border the inner one: their leaves carry both, and for the cursor they
// belong to the inner stage.
import type { Node } from 'web-tree-sitter';

/** 0-based line and UTF-16 column, as VS Code counts them. */
export interface Pos { line: number; character: number }
export interface Span { start: Pos; end: Pos }
export interface StagedLeaf extends Span {
  stage: number;
  text: string;
  /** For the delimiters .< >. .~ only: the stage on their inner side. */
  inner?: number;
}
/** `stage` is the inner stage: the quote body's, or the escape operand's. */
export interface StageRegion extends Span { stage: number; kind: 'quote' | 'escape' }
export interface StageDiagnostic extends Span { message: string }
export interface StageInfo {
  leaves: StagedLeaf[];
  /** Whole quotes and escapes, delimiters included, at their inner stage; in pre-order (outer before inner). */
  regions: StageRegion[];
  maxStage: number;
  escapeErrors: StageDiagnostic[];
  /** Comments, which have no leaves: the overlay must not paint across them. */
  comments: Span[];
}

export function spanOf(node: Node): Span {
  return {
    start: { line: node.startPosition.row, character: node.startPosition.column },
    end: { line: node.endPosition.row, character: node.endPosition.column },
  };
}

/** Stage of `child`, given that its parent `parent` is at `stage`. */
export function childStage(parent: Node, child: Node, stage: number): number {
  if (parent.type === 'quote_expression' && isField(parent, 'body', child)) return stage + 1;
  if (parent.type === 'escape_expression' && isField(parent, 'expression', child)) return stage - 1;
  return stage;
}

function isField(parent: Node, field: string, child: Node): boolean {
  const f = parent.childForFieldName(field);
  return f !== null && f.id === child.id;
}

export function analyzeStages(root: Node): StageInfo {
  const out: StageInfo = { leaves: [], regions: [], maxStage: 0, escapeErrors: [], comments: [] };
  const visit = (n: Node, stage: number, inError: boolean, inner?: number) => {
    inError ||= n.isError;
    if (n.type === 'comment') { out.comments.push(spanOf(n)); return; }
    if (n.childCount === 0) {
      if (n.startIndex === n.endIndex) return;
      out.leaves.push({ ...spanOf(n), stage, text: n.text, ...(inner === undefined ? {} : { inner }) });
      if (stage > out.maxStage) out.maxStage = stage;
      return;
    }
    if (n.type === 'quote_expression') out.regions.push({ ...spanOf(n), stage: stage + 1, kind: 'quote' });
    if (n.type === 'escape_expression') {
      if (n.childForFieldName('expression')) out.regions.push({ ...spanOf(n), stage: stage - 1, kind: 'escape' });
      if (stage <= 0 && !inError) out.escapeErrors.push({ ...spanOf(n), message: 'escape outside a quote' });
    }
    for (const c of n.children) if (c) visit(c, childStage(n, c, stage), inError, delimiterInner(n, c, stage));
  };
  visit(root, 0, false);
  return out;
}

/** The inner stage if `child` is a staging delimiter of `parent`, which is at `stage`. */
function delimiterInner(parent: Node, child: Node, stage: number): number | undefined {
  if (parent.type === 'quote_expression' && (child.type === '.<' || child.type === '>.')) return stage + 1;
  if (parent.type === 'escape_expression' && child.type === '.~') return stage - 1;
  return undefined;
}

/** Document order on positions, for sorting. */
export const comparePos = (a: Pos, b: Pos): number => a.line - b.line || a.character - b.character;
/** `a` is at or before `b`. */
export const before = (a: Pos, b: Pos): boolean => comparePos(a, b) <= 0;

/** Stage at a cursor position: the innermost region containing it (ends inclusive), else 0. */
export function stageAt(info: Pick<StageInfo, 'regions'>, pos: Pos): number {
  let stage = 0;
  for (const r of info.regions) if (before(r.start, pos) && before(pos, r.end)) stage = r.stage;
  return stage;
}
