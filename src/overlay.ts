// Perspective overlay (spec §5.4, §5.5 Display): what to paint for perspective n.
import type { Analysis } from './analysis.ts';
import type { Span } from './stages.ts';

export type TokenType = 'stageLater' | 'stageEarlier' | 'stageCsp';
/** Legend order for the semantic tokens provider. */
export const TOKEN_TYPES: readonly TokenType[] = ['stageLater', 'stageEarlier', 'stageCsp'];

export interface OverlayToken { line: number; character: number; length: number; type: TokenType }
export interface Overlay {
  tokens: OverlayToken[];
  /** Earlier-stage code to paint in the editor foreground (earlierStyle 'plain'). */
  plain: Span[];
  /** CSP uses seen from their binder's stage: normal color plus a mark. */
  bindingMarks: Span[];
}
export interface OverlayOptions { earlierStyle: 'comment' | 'plain' }

const key = (s: Span) => `${s.start.line}:${s.start.character}`;

export function computeOverlay(
  a: Analysis, n: number, opts: OverlayOptions, lineLength: (line: number) => number,
): Overlay {
  const out: Overlay = { tokens: [], plain: [], bindingMarks: [] };
  const csp = new Map(a.csp.map(r => [key(r), r]));
  for (const leaf of a.leaves) {
    const r = csp.get(key(leaf));
    let type: TokenType | undefined;
    if (r && r.stage === n) type = 'stageCsp';
    else if (r && r.binderStage === n) { out.bindingMarks.push({ start: leaf.start, end: leaf.end }); continue; }
    else if (leaf.stage > n) type = 'stageLater';
    else if (leaf.stage < n) {
      if (opts.earlierStyle === 'plain') { out.plain.push({ start: leaf.start, end: leaf.end }); continue; }
      type = 'stageEarlier';
    }
    if (!type) continue;
    // Semantic tokens cannot span lines: one token per line piece.
    for (let line = leaf.start.line; line <= leaf.end.line; line++) {
      const from = line === leaf.start.line ? leaf.start.character : 0;
      const to = Math.min(line === leaf.end.line ? leaf.end.character : Infinity, lineLength(line));
      if (to > from) out.tokens.push({ line, character: from, length: to - from, type });
    }
  }
  return out;
}
