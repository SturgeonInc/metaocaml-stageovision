// Combines stage analysis and name resolution (spec §5.4–§5.6).
import type { Node, Parser } from 'web-tree-sitter';
import { analyzeStages } from './stages.ts';
import type { StageDiagnostic, StageInfo } from './stages.ts';
import { resolveNames } from './scope.ts';
import type { Resolution } from './scope.ts';

export interface Analysis extends StageInfo {
  /** Uses above their binder's stage: cross-stage persistent. */
  csp: Resolution[];
  /** Uses below their binder's stage: MetaOCaml rejects these. */
  stageErrors: Resolution[];
  /** Escape errors and stage errors, in document order. */
  diagnostics: StageDiagnostic[];
}

export function analyze(root: Node): Analysis {
  const info = analyzeStages(root);
  const resolutions = resolveNames(root);
  const csp = resolutions.filter(r => r.stage > r.binderStage);
  // Below stage 0 the "escape outside a quote" error already covers the problem.
  const stageErrors = resolutions.filter(r => r.stage < r.binderStage && r.stage >= 0);
  const diagnostics: StageDiagnostic[] = [
    ...info.escapeErrors,
    ...stageErrors.map(r => ({
      start: r.start,
      end: r.end,
      message: `\`${r.name}\` is bound at stage ${r.binderStage} but used at stage ${r.stage}`,
    })),
  ].sort((a, b) => a.start.line - b.start.line || a.start.character - b.start.character);
  return { ...info, csp, stageErrors, diagnostics };
}

export function analyzeText(parser: Parser, text: string): Analysis {
  const tree = parser.parse(text);
  if (!tree) throw new Error('tree-sitter returned no tree');
  try {
    return analyze(tree.rootNode);
  } finally {
    tree.delete();
  }
}
