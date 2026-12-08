// Shared test setup: one parser for the whole run, loaded from the built grammar.
import path from 'node:path';
import type { Parser, Tree } from 'web-tree-sitter';
import type { Analysis } from '../src/analysis.ts';
import { createParser } from '../src/parser.ts';

const root = path.resolve(import.meta.dirname, '..');
let cached: Promise<Parser> | undefined;

export function getParser(): Promise<Parser> {
  return cached ??= createParser(
    path.join(root, 'grammar', 'tree-sitter-metaocaml.wasm'),
    path.join(root, 'node_modules', 'web-tree-sitter'),
  );
}

export async function parse(text: string): Promise<Tree> {
  const tree = (await getParser()).parse(text);
  if (!tree) throw new Error('parse returned null');
  return tree;
}

/** One line per source line: each leaf as text^stage, CSP leaves with {csp:B}, stage errors with {err:B}. */
export function renderGolden(text: string, a: Analysis): string {
  const key = (l: { start: { line: number; character: number } }) => `${l.start.line}:${l.start.character}`;
  const marks = new Map<string, string>();
  for (const r of a.csp) marks.set(key(r), `{csp:${r.binderStage}}`);
  for (const r of a.stageErrors) marks.set(key(r), `{err:${r.binderStage}}`);
  const lines: string[][] = text.split('\n').map(() => []);
  for (const l of a.leaves) {
    lines[l.start.line]!.push(`${l.text.replaceAll('\n', '⏎')}^${l.stage}${marks.get(key(l)) ?? ''}`);
  }
  return lines.map(ws => ws.join(' ')).join('\n');
}
