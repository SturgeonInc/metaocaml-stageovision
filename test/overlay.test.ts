import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { analyzeText } from '../src/analysis.ts';
import { computeOverlay } from '../src/overlay.ts';
import type { Overlay, OverlayOptions, OverlayToken } from '../src/overlay.ts';
import { getParser } from './helpers.ts';

const comment: OverlayOptions = { earlierStyle: 'comment' };

async function overlay(text: string, n: number, opts = comment): Promise<Overlay> {
  const lines = text.split('\n');
  return computeOverlay(analyzeText(await getParser(), text), n, opts, l => lines[l]!.length);
}
/** The token starting at the nth occurrence of `needle` in `text`, if any. */
function tokenAt(text: string, o: Overlay, needle: string, nth = 0): OverlayToken | undefined {
  let idx = -1;
  for (let i = 0; i <= nth; i++) idx = text.indexOf(needle, idx + 1);
  const before = text.slice(0, idx);
  const line = before.split('\n').length - 1;
  const character = idx - (before.lastIndexOf('\n') + 1);
  return o.tokens.find(t => t.line === line && t.character === character);
}

test('n=0 colors quote body later', async () => {
  const text = 'let p x = .< x + 1 >.';
  const o = await overlay(text, 0);
  assert.equal(tokenAt(text, o, '+')?.type, 'stageLater');
  assert.equal(tokenAt(text, o, '1')?.type, 'stageLater');
  assert.equal(tokenAt(text, o, '.<'), undefined);
});

test('n=1 colors outer earlier', async () => {
  const text = 'let p x = .< x + 1 >.';
  assert.equal(tokenAt(text, await overlay(text, 1), 'let')?.type, 'stageEarlier');
  const plain = await overlay(text, 1, { earlierStyle: 'plain' });
  assert.equal(tokenAt(text, plain, 'let'), undefined);
  assert.ok(plain.plain.some(s => s.start.line === 0 && s.start.character === 0));
  assert.ok(!plain.tokens.some(t => t.type === 'stageEarlier'));
});

test('csp at use stage', async () => {
  const text = 'let add_k k = .< fun y -> y + k >.';
  const at1 = await overlay(text, 1);
  assert.equal(tokenAt(text, at1, 'k', 2)?.type, 'stageCsp');
  const at0 = await overlay(text, 0);
  assert.equal(tokenAt(text, at0, 'k', 2), undefined);
  const k = text.lastIndexOf('k');
  assert.deepEqual(at0.bindingMarks, [{ start: { line: 0, character: k }, end: { line: 0, character: k + 1 } }]);
});

test('csp from stage 1 to 2', async () => {
  const text = 'let q = .< fun b -> .< b >. >.';
  const o = await overlay(text, 2);
  assert.equal(tokenAt(text, o, 'b', 1)?.type, 'stageCsp');
  assert.equal((await overlay(text, 1)).bindingMarks.length, 1);
});

test('multi-line string', async () => {
  const text = 'let q = .< "a\nbb" >.';
  const lines = text.split('\n');
  const o = await overlay(text, 0);
  const pieces = o.tokens.filter(t => t.type === 'stageLater');
  assert.ok(pieces.some(t => t.line === 0) && pieces.some(t => t.line === 1));
  for (const t of o.tokens) assert.ok(t.length > 0 && t.character + t.length <= lines[t.line]!.length);
});

test('comment gets nothing', async () => {
  const text = 'let q = .< (* c *) 1 >.';
  const o = await overlay(text, 0);
  const [from, to] = [text.indexOf('(*'), text.indexOf('*)') + 2];
  assert.ok(!o.tokens.some(t => t.character < to && t.character + t.length > from));
});

test('sorted', async () => {
  const dir = path.resolve(import.meta.dirname, '..', 'examples');
  for (const f of fs.readdirSync(dir)) {
    const text = fs.readFileSync(path.join(dir, f), 'utf8');
    for (const n of [0, 1, 2]) {
      const ts = (await overlay(text, n)).tokens;
      for (let i = 1; i < ts.length; i++) {
        const [a, b] = [ts[i - 1]!, ts[i]!];
        assert.ok(a.line < b.line || (a.line === b.line && a.character + a.length <= b.character), `${f} n=${n} #${i}`);
      }
    }
  }
});
