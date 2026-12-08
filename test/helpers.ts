// Shared test setup: one parser for the whole run, loaded from the built grammar.
import path from 'node:path';
import type { Parser, Tree } from 'web-tree-sitter';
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
