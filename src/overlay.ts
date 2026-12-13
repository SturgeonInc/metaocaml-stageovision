// Perspective overlay (spec §5.4, §5.5 Display): what to paint for perspective n.
import type { Analysis } from './analysis.ts';
import { before } from './stages.ts';
import type { Pos, Span, StagedLeaf } from './stages.ts';

/**
 * Legend order for the semantic tokens provider. CSP uses at their own stage are the
 * standard `variable` type, so themes give them their readonly (constant) color.
 */
export const TOKEN_TYPES = ['stageLater', 'stageEarlier', 'variable', 'stageSplice', 'stageQuote'] as const;
export type TokenType = typeof TOKEN_TYPES[number];
/**
 * Legend order for modifiers: bit i of a token's modifier set is TOKEN_MODIFIERS[i].
 * `crossStage` is our own modifier, so users can restyle CSP uses alone (`*.crossStage`).
 */
export const TOKEN_MODIFIERS = ['readonly', 'crossStage'] as const;
export type TokenModifier = typeof TOKEN_MODIFIERS[number];
/** A CSP use carries every modifier we declare. */
const CSP_MODIFIERS: readonly TokenModifier[] = TOKEN_MODIFIERS;

export interface OverlayToken {
  line: number; character: number; length: number; type: TokenType;
  /** Absent means none. */
  modifiers?: readonly TokenModifier[];
}
export interface Overlay {
  tokens: OverlayToken[];
  /** Earlier-stage code to paint in the editor foreground (earlierStyle 'plain'). */
  plain: Span[];
  /**
   * CSP uses whose value stage n sends on to a later stage (binder stage <= n < use stage),
   * or every CSP use with the perspective off: no color of their own, plus the
   * `bindingStageStyle` mark (dotted underline and italics by default).
   */
  bindingMarks: Span[];
  /**
   * CSP uses whose value stage n has received from an earlier stage (binder stage < n <= use
   * stage): `variable.readonly` color, shown bold like spliced code (both come from earlier stages).
   * Between the two stages a use is in both lists.
   */
  useMarks: Span[];
  /** Splices into stage n (escapes at stage n): runs of earlier-stage leaves, one piece per line, shown bold; each run is also a stageSplice token (macro color). */
  spliceMarks: Span[];
}
export interface OverlayOptions { earlierStyle: 'comment' | 'plain' }

/** Leaves and resolutions are matched by start position. */
const key = (s: Span) => `${s.start.line}:${s.start.character}`;
/** Just the span of a leaf or region, without its other fields. */
const bare = (s: Span): Span => ({ start: s.start, end: s.end });
const within = (inner: Span, outer: Span) => before(outer.start, inner.start) && before(inner.end, outer.end);

/** The piece of `s` on each line it covers, as columns [from, to). */
function* linePieces(s: Span, lineLength: (line: number) => number) {
  for (let line = s.start.line; line <= s.end.line; line++) {
    const from = line === s.start.line ? s.start.character : 0;
    const to = Math.min(line === s.end.line ? s.end.character : Infinity, lineLength(line));
    yield { line, from, to };
  }
}

/**
 * Stage relation of a leaf to perspective n. A delimiter spans its outer and inner stage.
 * Seen from n, a quote at n (`.<` `>.` around stage n+1 code) is a code literal, colored like
 * a string ('quote'), and an escape from it back to n (`.~` around stage-n code) is like string
 * interpolation: an operator ('same'). The quote around stage-n code fades like earlier code,
 * so the stage-n code reads as standalone. Any other delimiter has both its stages on the same
 * side of n (they differ by one and neither is n), so its outer stage decides.
 */
function relation(leaf: StagedLeaf, n: number): 'earlier' | 'same' | 'later' | 'quote' {
  if (leaf.inner !== undefined && leaf.text !== '.~') {
    if (leaf.inner === n) return 'earlier';
    if (leaf.stage === n) return 'quote';
  }
  if (leaf.inner === n) return 'same';
  return leaf.stage < n ? 'earlier' : leaf.stage > n ? 'later' : 'same';
}

/** `n` undefined means the perspective is off: only CSP uses are marked, as from their binder's stage. */
export function computeOverlay(
  a: Analysis, n: number | undefined, opts: OverlayOptions, lineLength: (line: number) => number,
): Overlay {
  const out: Overlay = { tokens: [], plain: [], bindingMarks: [], useMarks: [], spliceMarks: [] };
  const csp = new Map(a.csp.map(r => [key(r), r]));
  if (n === undefined) {
    for (const leaf of a.leaves) if (csp.has(key(leaf))) out.bindingMarks.push(bare(leaf));
    return out;
  }

  const push = (s: Span, type: TokenType) => {
    for (const { line, from, to } of linePieces(s, lineLength)) {
      if (to > from) out.tokens.push({ line, character: from, length: to - from, type, ...(type === 'variable' && { modifiers: CSP_MODIFIERS }) });
    }
  };

  // Escapes whose operand is spliced into stage-n code. A leaf belongs to the splice if it
  // is earlier code inside it, or the splice's own `.~` (which, at stage n, is not earlier).
  const splices = a.regions.filter(r => r.kind === 'escape' && r.stage === n - 1);
  const isSpliced = (leaf: StagedLeaf) =>
    splices.some(sp => within(leaf, sp) && (relation(leaf, n) === 'earlier' || key(leaf) === key(sp)));
  // The current run of spliced leaves on one line; any other leaf, a comment, or a new line ends it.
  let run: Span | undefined;
  const commentBetween = (from: Pos, to: Pos) => a.comments.some(c => before(from, c.start) && before(c.end, to));
  const flush = () => {
    if (run) {
      out.spliceMarks.push(run);
      push(run, 'stageSplice');
    }
    run = undefined;
  };

  for (const leaf of a.leaves) {
    const spliced = isSpliced(leaf);
    if (!spliced) flush();
    const r = csp.get(key(leaf));
    // A CSP use sits at or above n here, so it is never spliced earlier code.
    const receives = r !== undefined && r.binderStage < n && n <= r.stage;
    const sends = r !== undefined && r.binderStage <= n && n < r.stage;
    if (receives || sends) {
      if (receives) {
        out.useMarks.push(bare(leaf));
        push(leaf, 'variable');
      }
      if (sends) out.bindingMarks.push(bare(leaf));
    } else if (spliced) {
      // Earlier code spliced in, and the splice's own `.~`: the splice style, nothing else.
      for (const { line, from, to } of linePieces(leaf, lineLength)) {
        if (run && run.end.line === line && !commentBetween(run.end, { line, character: from })) {
          run = { start: run.start, end: { line, character: to } };
        }
        else { flush(); run = { start: { line, character: from }, end: { line, character: to } }; }
      }
    } else {
      const rel = relation(leaf, n);
      if (rel === 'later') push(leaf, 'stageLater');
      else if (rel === 'quote') push(leaf, 'stageQuote');
      else if (rel === 'earlier') {
        if (opts.earlierStyle === 'plain') out.plain.push(bare(leaf));
        else push(leaf, 'stageEarlier');
      }
    }
  }
  flush();
  // Splice tokens are pushed when their run ends, after later leaves' tokens: restore document order.
  out.tokens.sort((x, y) => x.line - y.line || x.character - y.character);
  return out;
}
