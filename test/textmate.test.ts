// Tokenizes with the same TextMate engine VS Code uses, to check the base grammar.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vsctm from 'vscode-textmate';
import oniguruma from 'vscode-oniguruma';

const root = path.resolve(import.meta.dirname, '..');
const grammarPath = path.join(root, 'syntaxes', 'metaocaml.tmLanguage.json');

async function tokenize(line: string): Promise<{ text: string; scopes: string[] }[]> {
  const wasm = fs.readFileSync(path.join(root, 'node_modules', 'vscode-oniguruma', 'release', 'onig.wasm'));
  await oniguruma.loadWASM(wasm.buffer.slice(wasm.byteOffset, wasm.byteOffset + wasm.byteLength) as ArrayBuffer);
  const registry = new vsctm.Registry({
    onigLib: Promise.resolve({
      createOnigScanner: (patterns: string[]) => new oniguruma.OnigScanner(patterns),
      createOnigString: (s: string) => new oniguruma.OnigString(s),
    }),
    loadGrammar: async (scope: string) =>
      scope === 'source.metaocaml' ? vsctm.parseRawGrammar(fs.readFileSync(grammarPath, 'utf8'), grammarPath) : null,
  });
  const grammar = await registry.loadGrammar('source.metaocaml');
  assert.ok(grammar);
  const { tokens } = grammar.tokenizeLine(line, vsctm.INITIAL);
  return tokens.map(t => ({ text: line.slice(t.startIndex, t.endIndex), scopes: t.scopes }));
}

test('staging delimiters and OCaml basics', async () => {
  const toks = await tokenize('let p x = .< .~x * 2 >.>.');
  const scopesOf = (text: string) => toks.filter(t => t.text === text).map(t => t.scopes);
  const staging = 'keyword.operator.staging.metaocaml';
  assert.ok(scopesOf('.<')[0]?.includes(staging), JSON.stringify(toks));
  assert.ok(scopesOf('.~')[0]?.includes(staging), JSON.stringify(toks));
  const closes = scopesOf('>.');
  assert.equal(closes.length, 2, JSON.stringify(toks));
  for (const c of closes) assert.ok(c.includes(staging));
  assert.ok(scopesOf('let')[0]?.some(s => s.startsWith('keyword')));
  assert.ok(scopesOf('2')[0]?.some(s => s.startsWith('constant.numeric')));
  assert.equal(toks[0]?.scopes[0], 'source.metaocaml');
});
