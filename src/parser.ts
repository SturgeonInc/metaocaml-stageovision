// Loads web-tree-sitter and the MetaOCaml grammar. No vscode import: tests use it too.
import path from 'node:path';
import { Language, Parser } from 'web-tree-sitter';

/** `runtimeDir` must contain `web-tree-sitter.wasm`. */
export async function createParser(grammarWasm: string, runtimeDir: string): Promise<Parser> {
  await Parser.init({ locateFile: (name: string) => path.join(runtimeDir, name) });
  const parser = new Parser();
  parser.setLanguage(await Language.load(grammarWasm));
  return parser;
}
