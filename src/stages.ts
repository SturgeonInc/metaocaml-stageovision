// Stage analysis (spec §5.4): top level is stage 0, a quote body is one higher,
// an escape operand one lower; the delimiters .< >. .~ keep the outer stage.
import type { Node } from 'web-tree-sitter';

/** 0-based line and UTF-16 column, as VS Code counts them. */
export interface Pos { line: number; character: number }
export interface Span { start: Pos; end: Pos }
export interface StagedLeaf extends Span { stage: number; text: string }
export interface StageRegion extends Span { stage: number }
export interface StageDiagnostic extends Span { message: string }
export interface StageInfo {
  leaves: StagedLeaf[];
  /** Quote interiors and escape operands, in pre-order (outer before inner). */
  regions: StageRegion[];
  maxStage: number;
  escapeErrors: StageDiagnostic[];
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
  const out: StageInfo = { leaves: [], regions: [], maxStage: 0, escapeErrors: [] };
  const visit = (n: Node, stage: number, inError: boolean) => {
    inError ||= n.isError;
    if (n.childCount === 0) {
      if (n.type === 'comment' || n.startIndex === n.endIndex) return;
      out.leaves.push({ ...spanOf(n), stage, text: n.text });
      if (stage > out.maxStage) out.maxStage = stage;
      return;
    }
    if (n.type === 'comment') return;
    if (n.type === 'quote_expression') out.regions.push({ ...quoteInterior(n), stage: stage + 1 });
    if (n.type === 'escape_expression') {
      const operand = n.childForFieldName('expression');
      if (operand) out.regions.push({ ...spanOf(operand), stage: stage - 1 });
      if (stage <= 0 && !inError) out.escapeErrors.push({ ...spanOf(n), message: 'escape outside a quote' });
    }
    for (const c of n.children) if (c) visit(c, childStage(n, c, stage), inError);
  };
  visit(root, 0, false);
  return out;
}

/** From the end of `.<` to the start of `>.` (or the node's end if `>.` is missing). */
function quoteInterior(n: Node): Span {
  const whole = spanOf(n);
  const open = n.child(0);
  const close = n.child(n.childCount - 1);
  return {
    start: open && open.type === '.<' ? spanOf(open).end : whole.start,
    end: close && close.type === '>.' && !close.isMissing ? spanOf(close).start : whole.end,
  };
}

const before = (a: Pos, b: Pos) => a.line < b.line || (a.line === b.line && a.character <= b.character);

/** Stage at a cursor position: the innermost region containing it, else 0. */
export function stageAt(info: Pick<StageInfo, 'regions'>, pos: Pos): number {
  let stage = 0;
  for (const r of info.regions) if (before(r.start, pos) && before(pos, r.end)) stage = r.stage;
  return stage;
}
