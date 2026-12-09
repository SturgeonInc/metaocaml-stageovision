import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyzeStages, stageAt } from '../src/stages.ts';
import type { StageInfo, StagedLeaf } from '../src/stages.ts';
import { parse } from './helpers.ts';

async function info(text: string): Promise<StageInfo> {
  return analyzeStages((await parse(text)).rootNode);
}
const render = (i: StageInfo) => i.leaves.map(l => `${l.text}^${l.stage}`).join(' ');
function leaf(i: StageInfo, text: string, nth = 0): StagedLeaf {
  const found = i.leaves.filter(l => l.text === text)[nth];
  assert.ok(found, `no leaf ${text} #${nth}`);
  return found;
}

test('power', async () => {
  assert.equal(render(await info('let p x = .< .~x * 2 >.')),
    'let^0 p^0 x^0 =^0 .<^0 .~^1 x^0 *^1 2^1 >.^0');
});

test('nested', async () => {
  const i = await info('let d x = .< .< .~(.~x) >. >.');
  assert.equal(leaf(i, 'x', 1).stage, 0);
  assert.equal(leaf(i, '.~', 0).stage, 2);
  assert.equal(leaf(i, '.~', 1).stage, 1);
  assert.equal(i.maxStage, 2);
});

test('comment omitted', async () => {
  const i = await info('let c = .< (* hi *) 1 >.');
  assert.ok(!i.leaves.some(l => l.text.includes('hi')));
});

test('escape outside quote', async () => {
  const i = await info('let e = .~x');
  assert.equal(i.escapeErrors.length, 1);
  assert.equal(i.escapeErrors[0]!.message, 'escape outside a quote');
  assert.equal(leaf(i, 'x').stage, -1);
  assert.equal(i.maxStage, 0);
});

test('utf16 columns', async () => {
  const text = 'let s = "é🙂" let q = .< 1 >.';
  const i = await info(text);
  const q = leaf(i, '.<');
  assert.deepEqual(q.start, { line: 0, character: text.indexOf('.<') });
  assert.deepEqual(q.end, { line: 0, character: text.indexOf('.<') + 2 });
});

test('stageAt in whitespace', async () => {
  const text = 'let q = .<   1 >.';
  const i = await info(text);
  assert.equal(stageAt(i, { line: 0, character: text.indexOf('.<') + 3 }), 1);
  assert.equal(stageAt(i, { line: 0, character: 0 }), 0);
  assert.equal(stageAt(i, { line: 0, character: text.indexOf('>.') + 1 }), 1);
});

test('stageAt on delimiters is the inner stage', async () => {
  const text = 'let q x = .< 1 + .~x >. + 0';
  const i = await info(text);
  assert.equal(stageAt(i, { line: 0, character: text.indexOf('.<') }), 1);
  assert.equal(stageAt(i, { line: 0, character: text.indexOf('.<') + 1 }), 1);
  assert.equal(stageAt(i, { line: 0, character: text.indexOf('.~') + 1 }), 0);
  assert.equal(stageAt(i, { line: 0, character: text.indexOf('+ 0') }), 0);
  assert.equal(leaf(i, '.<').inner, 1);
  assert.equal(leaf(i, '.~').inner, 0);
  assert.equal(leaf(i, '1').inner, undefined);
});

test('broken input', async () => {
  for (const text of ['let q = .< 1 +', 'let r = .~']) {
    const i = await info(text);
    assert.ok(i.leaves.length > 0, text);
  }
});

test('no escape error inside ERROR', async () => {
  // Half-typed quote: tree-sitter puts the escape under an ERROR node.
  const text = 'let q = .< (.~x';
  const t = await parse(text);
  assert.equal(t.rootNode.child(1)?.type, 'ERROR');
  const i = analyzeStages(t.rootNode);
  assert.ok(i.leaves.length > 0);
  assert.equal(i.escapeErrors.length, 0);
});
