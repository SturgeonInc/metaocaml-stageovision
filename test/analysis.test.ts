import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { analyzeText } from '../src/analysis.ts';
import { getParser } from './helpers.ts';

const root = path.resolve(import.meta.dirname, '..');
const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8');

test('escape outside a quote fixture', async () => {
  const a = analyzeText(await getParser(), read('examples/invalid/escape_outside.meta.ml'));
  assert.deepEqual(a.diagnostics.map(d => d.message), ['escape outside a quote']);
});

test('stage error fixture', async () => {
  const a = analyzeText(await getParser(), read('examples/invalid/stage_error.meta.ml'));
  assert.deepEqual(a.diagnostics.map(d => d.message), ['`x` is bound at stage 1 but used at stage 0']);
  assert.equal(a.diagnostics[0]!.start.line, 1);
});

test('nested stage error example', async () => {
  const a = analyzeText(await getParser(), read('examples/invalid/stage_error_nested.meta.ml'));
  assert.deepEqual(a.diagnostics.map(d => d.message), ['`y` is bound at stage 2 but used at stage 1']);
});

test('csp excludes same-stage and stage-error uses', async () => {
  const a = analyzeText(await getParser(), 'let k = 1\nlet q = .< fun x -> x + k + .~x >.');
  assert.deepEqual(a.csp.map(r => r.name), ['k']);
  assert.deepEqual(a.stageErrors.map(r => r.name), ['x']);
});

test('examples have no diagnostics', async () => {
  for (const f of fs.readdirSync(path.join(root, 'examples')).filter(f => f.endsWith('.meta.ml'))) {
    const a = analyzeText(await getParser(), read(`examples/${f}`));
    assert.deepEqual(a.diagnostics, [], f);
  }
});

test('record pun in a match is not a stage error', async () => {
  const text = 'type r = { x : int }\nlet lift n = .< n >.\nlet g c = .< fun x -> x + .~(match c with { x } -> lift x) >.';
  assert.deepEqual(analyzeText(await getParser(), text).diagnostics, []);
});
