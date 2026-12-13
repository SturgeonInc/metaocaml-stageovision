import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { analyzeText } from '../src/analysis.ts';
import { computeOverlay } from '../src/overlay.ts';
import type { Overlay, OverlayOptions, OverlayToken } from '../src/overlay.ts';
import { getParser } from './helpers.ts';

const comment: OverlayOptions = { earlierStyle: 'comment' };

async function overlay(text: string, n: number | undefined, opts = comment): Promise<Overlay> {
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
  assert.equal(tokenAt(text, o, '.<')?.type, 'stageQuote');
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
  const use = tokenAt(text, at1, 'k', 2);
  assert.equal(use?.type, 'variable');
  assert.deepEqual(use?.modifiers, ['readonly', 'crossStage']);
  const at0 = await overlay(text, 0);
  assert.equal(tokenAt(text, at0, 'k', 2), undefined);
  const k = text.lastIndexOf('k');
  assert.deepEqual(at0.bindingMarks, [{ start: { line: 0, character: k }, end: { line: 0, character: k + 1 } }]);
});

test('csp received at its use stage, binding mark when off', async () => {
  const text = 'let add_k k = .< fun y -> y + k >.';
  const k = text.lastIndexOf('k');
  const span = { start: { line: 0, character: k }, end: { line: 0, character: k + 1 } };
  assert.deepEqual((await overlay(text, 1)).useMarks, [span]);
  assert.deepEqual((await overlay(text, 0)).useMarks, []);
  const off = await overlay(text, undefined);
  assert.deepEqual([off.tokens, off.useMarks, off.plain, off.spliceMarks], [[], [], [], []]);
  assert.deepEqual(off.bindingMarks, [span]);
});

test('csp passing through a middle stage is both received and sent', async () => {
  // examples/nested.meta.ml: o is bound at stage 0 and used at stage 2.
  const text = 'let o = 1\nlet oo = .<.<o>.>.';
  const c = text.split('\n')[1]!.indexOf('o>');
  const span = { start: { line: 1, character: c }, end: { line: 1, character: c + 1 } };
  const marks = async (n: number) => {
    const o = await overlay(text, n);
    return { use: o.useMarks, binding: o.bindingMarks, type: tokenAt(text, o, 'o>')?.type };
  };
  // Stage 0 only sends: no token, so no color of its own.
  assert.deepEqual(await marks(0), { use: [], binding: [span], type: undefined });
  // Stage 1 receives o's value and sends it on.
  assert.deepEqual(await marks(1), { use: [span], binding: [span], type: 'variable' });
  // Stage 2 only receives.
  assert.deepEqual(await marks(2), { use: [span], binding: [], type: 'variable' });
});

test('quotes around perspective-stage code fade; quotes at it look like strings', async () => {
  const text = 'let t = .< .< 1 >. >.';
  const at2 = await overlay(text, 2);
  for (const [d, i] of [['.<', 0], ['.<', 1], ['>.', 0], ['>.', 1]] as const) {
    assert.equal(tokenAt(text, at2, d, i)?.type, 'stageEarlier', `${d}#${i}`);
  }
  const at1 = await overlay(text, 1);
  assert.equal(tokenAt(text, at1, '.<', 0)?.type, 'stageEarlier');
  assert.equal(tokenAt(text, at1, '.<', 1)?.type, 'stageQuote');
  assert.equal(tokenAt(text, at1, '>.', 0)?.type, 'stageQuote');
  assert.equal(tokenAt(text, at1, '>.', 1)?.type, 'stageEarlier');
  const at0 = await overlay(text, 0);
  assert.equal(tokenAt(text, at0, '.<', 0)?.type, 'stageQuote');
  assert.equal(tokenAt(text, at0, '>.', 1)?.type, 'stageQuote');
  assert.equal(tokenAt(text, at0, '.<', 1)?.type, 'stageLater');
  // An escape back to stage 0 inside a stage-0 quote is like string interpolation: it keeps
  // the grammar's operator color (no token), and so does its operand.
  const esc = 'let p x = .< .~x + 1 >.';
  const e0 = await overlay(esc, 0);
  assert.equal(tokenAt(esc, e0, '.~'), undefined);
  assert.equal(tokenAt(esc, e0, 'x', 1), undefined);
  assert.equal(tokenAt(esc, e0, '.<')?.type, 'stageQuote');
  // Seen from stage 1, the same quote fades and the escape is a splice.
  const e1 = await overlay(esc, 1);
  assert.equal(tokenAt(esc, e1, '.<')?.type, 'stageEarlier');
  assert.equal(tokenAt(esc, e1, '.~')?.type, 'stageSplice');
});

/** Whether column `c` on line 0 lies in a splice mark. */
const inSplice = (o: Overlay, c: number) => o.spliceMarks.some(s => s.start.character <= c && c < s.end.character);

test('splice into the perspective: splice style, not greyed', async () => {
  const text = 'let p x = .< 1 + .~(f x) >.';
  const o = await overlay(text, 1);
  const at = (needle: string) => text.indexOf(needle);
  for (const t of ['.~', '(', 'f', 'x)', ')']) {
    assert.equal(tokenAt(text, o, t)?.type, t === '.~' ? 'stageSplice' : undefined, t);
    assert.ok(inSplice(o, at(t)) && !o.plain.some(s => s.start.character === at(t)), t);
  }
  assert.equal(tokenAt(text, o, 'let')?.type, 'stageEarlier');
  assert.deepEqual(o.spliceMarks, [{ start: { line: 0, character: at('.~') }, end: { line: 0, character: at(' >.') } }]);
  // The whole run is one macro-colored token.
  assert.deepEqual(o.tokens.filter(t => t.type === 'stageSplice'),
    [{ line: 0, character: at('.~'), length: at(' >.') - at('.~'), type: 'stageSplice' }]);
  assert.deepEqual((await overlay(text, 0)).spliceMarks, []);
});

test('splice: quoted code inside keeps its color; inner splice only one stage down', async () => {
  const text = 'let q = .< .< .~(g .<y>.) >. >.';
  const at2 = await overlay(text, 2);
  assert.equal(tokenAt(text, at2, 'y'), undefined);
  assert.ok(!inSplice(at2, text.indexOf('y')));
  assert.deepEqual(at2.spliceMarks.map(s => text.slice(s.start.character, s.end.character)), ['.~(g .<', '>.)']);
  const deep = 'let d x = .< .< .~(.~x) >. >.';
  const o = await overlay(deep, 2);
  assert.deepEqual(o.spliceMarks.map(s => [s.start.character, s.end.character]),
    [[deep.indexOf('.~'), deep.indexOf(' >.')]]);
  const o1 = await overlay(deep, 1);
  assert.deepEqual(o1.spliceMarks.map(s => [s.start.character, s.end.character]),
    [[deep.indexOf('.~x'), deep.indexOf('.~x') + 3]]);
});

test('splice: perspective-stage code inside is not spliced', async () => {
  const text = 'let m a = .< fun b -> .< b + .~(.< .~a + 1 >.) >. >.';
  const o = await overlay(text, 2);
  const at = (needle: string) => text.indexOf(needle);
  // The quote around the stage-2 code is part of the splice too: only `+ 1` stands out.
  assert.deepEqual(o.spliceMarks.map(s => text.slice(s.start.character, s.end.character)), ['.~(.< .~a', '>.)']);
  assert.ok(!inSplice(o, at('+ 1')));
  assert.ok(inSplice(o, at('.< .~a')));
});

test('csp from stage 1 to 2', async () => {
  const text = 'let q = .< fun b -> .< b >. >.';
  const o = await overlay(text, 2);
  assert.equal(tokenAt(text, o, 'b', 1)?.type, 'variable');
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
  for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.meta.ml'))) {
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

test('splice: a comment inside is not painted', async () => {
  const text = 'let p x = .< 1 + .~((* hi *) f x) >.';
  const o = await overlay(text, 1);
  assert.ok(!inSplice(o, text.indexOf('hi')));
  assert.deepEqual(o.spliceMarks.map(s => text.slice(s.start.character, s.end.character)), ['.~(', 'f x)']);
});

test('csp operator is marked on the operator', async () => {
  const text = 'let ( +++ ) a b = a + b\nlet q = .< 1 +++ 2 >.';
  const o = await overlay(text, 1);
  const c = text.split('\n')[1]!.indexOf('+++');
  assert.deepEqual(o.useMarks, [{ start: { line: 1, character: c }, end: { line: 1, character: c + 3 } }]);
});
