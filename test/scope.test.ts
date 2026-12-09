import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveNames } from '../src/scope.ts';
import type { Resolution } from '../src/scope.ts';
import { parse } from './helpers.ts';

async function resolve(text: string): Promise<Resolution[]> {
  return resolveNames((await parse(text)).rootNode);
}
async function triples(text: string): Promise<[string, number, number][]> {
  return (await resolve(text)).map(r => [r.name, r.stage, r.binderStage]);
}
const has = (ts: [string, number, number][], t: [string, number, number]) =>
  ts.some(x => x[0] === t[0] && x[1] === t[1] && x[2] === t[2]);

test('top-level CSP', async () => {
  assert.ok(has(await triples('let square x = x * x\nlet q = .< square 3 >.'), ['square', 1, 0]));
});

test('local CSP', async () => {
  const ts = await triples('let add_k k = .< fun y -> y + k >.');
  assert.ok(has(ts, ['k', 1, 0]));
  assert.ok(has(ts, ['y', 1, 1]));
});

test('external unresolved', async () => {
  const ts = await triples('let q = .< List.map succ [1] >.');
  assert.ok(!ts.some(t => t[0] === 'map' || t[0] === 'succ'));
});

test('submodule member', async () => {
  assert.ok(has(await triples('module M = struct let g y = y end\nlet q = .< M.g 1 >.'), ['g', 1, 0]));
});

test('submodule members do not leak', async () => {
  const ts = await triples('module M = struct let g y = y end\nlet q = .< g 1 >.');
  assert.ok(!ts.some(t => t[0] === 'g'));
});

test('same-file open', async () => {
  assert.ok(has(await triples('module M = struct let g y = y end\nlet q = let open M in .< g 1 >.'), ['g', 1, 0]));
  assert.ok(has(await triples('module M = struct let g y = y end\nopen M\nlet q = .< g 1 >.'), ['g', 1, 0]));
  assert.ok(has(await triples('module M = struct let g y = y end\nlet q = .< M.(g 1) >.'), ['g', 1, 0]));
});

test('shadowing', async () => {
  const ts = await triples('let x = 1 let q = .< fun x -> x >.');
  assert.ok(has(ts, ['x', 1, 1]));
  assert.ok(!has(ts, ['x', 1, 0]));
});

test('non-rec self', async () => {
  const rs = await resolve('let x = 1\nlet x = x + 1');
  const use = rs.find(r => r.name === 'x' && r.start.line === 1);
  assert.equal(use?.binder.start.line, 0);
});

test('rec self', async () => {
  const rs = await resolve('let f n = n\nlet rec f n = f n');
  const use = rs.find(r => r.name === 'f' && r.start.line === 1);
  assert.equal(use?.binder.start.line, 1);
});

test('stage error', async () => {
  assert.ok(has(await triples('let q = .< fun x -> .~x >.'), ['x', 0, 1]));
});

test('match, for, alias', async () => {
  const ts = await triples('let f a = .< match a with Some (b as c) -> b + c | None -> 0 >.');
  assert.ok(has(ts, ['b', 1, 1]));
  assert.ok(has(ts, ['c', 1, 1]));
  assert.ok(has(ts, ['a', 1, 0]));
  assert.ok(has(await triples('let () = for i = 0 to 3 do ignore i done'), ['i', 0, 0]));
});

test('labeled and optional params', async () => {
  const ts = await triples('let f ~l ?(o = 1) () = l + o');
  assert.ok(has(ts, ['l', 0, 0]));
  assert.ok(has(ts, ['o', 0, 0]));
});

test('optional default sees earlier params only', async () => {
  const rs = await resolve('let o = 5\nlet f a ?(o = a) () = o');
  assert.ok(rs.some(r => r.name === 'a' && r.start.line === 1));
  const body = rs.filter(r => r.name === 'o').at(-1);
  assert.equal(body?.binder.start.line, 1);
});

test('let in, and tuple pattern', async () => {
  const ts = await triples('let f () = let (p, q) = (1, 2) in .< p + q >.');
  assert.ok(has(ts, ['p', 1, 0]));
  assert.ok(has(ts, ['q', 1, 0]));
});

test('try handler binds', async () => {
  assert.ok(has(await triples('let f () = try 1 with Failure m -> String.length m'), ['m', 0, 0]));
});

test('no resolution inside ERROR', async () => {
  const text = 'let x = 1\nlet q = .< (x +';
  const t = await parse(text);
  const rs = resolveNames(t.rootNode);
  const errorLines = new Set<number>();
  for (const c of t.rootNode.children) if (c?.type === 'ERROR') errorLines.add(c.startPosition.row);
  for (const r of rs) assert.ok(!errorLines.has(r.start.line) || r.start.line === 0);
});

test('punned labeled argument', async () => {
  assert.ok(has(await triples('let g ~x = x\nlet f x = .< g ~x >.'), ['x', 1, 0]));
});

test('punned record field in a pattern binds', async () => {
  const ts = await triples('type r = { x : int }\nlet x = 5\nlet q = .< fun { x } -> x >.');
  assert.ok(has(ts, ['x', 1, 1]));
  assert.ok(!has(ts, ['x', 1, 0]));
  assert.ok(has(await triples('type r = { x : int; y : int }\nlet f { x = a; y } = a + y'), ['y', 0, 0]));
});

// Checked with N153: method parameters and `self` are CSP'd into a quote; instance
// variables (`val`, and class parameters seen inside the object) are rejected there.
test('method parameters bind', async () => {
  const ts = await triples('let k = 1\nlet o = object method m k = .< k + 1 >. end');
  assert.deepEqual(ts.filter(t => t[0] === 'k'), [['k', 1, 0]]);
  const [r] = (await resolve('let k = 1\nlet o = object method m k = .< k >. end')).filter(r => r.name === 'k');
  assert.equal(r?.binder.start.line, 1);
});

test('self binds', async () => {
  assert.ok(has(await triples('let o = object (self) method s = .< self >. end'), ['self', 1, 0]));
});

test('instance variables and class parameters shadow but are not reported', async () => {
  for (const text of [
    'let v = 1\nlet o = object val v = 2 method m = .< v >. end',
    'let j = 1\nclass c j = object method n = .< j >. end',
    'let j = 1\nclass c = fun j -> object method n = .< j >. end',
    'let w = 1\nclass d = let w = 2 in object method n = .< w >. end',
  ]) assert.deepEqual(await triples(text), [], text);
});

// Checked with N153: `.< (+++) 1 2 >.` prints as `.<csp_+++_1 1 2>.`.
test('user-defined operators resolve, in every use form', async () => {
  const text = 'let ( +++ ) a b = a + b\nlet ( !! ) x = x\nlet q = .< (+++) 1 (1 +++ !!2) >.';
  const rs = await resolve(text);
  const ops = rs.filter(r => r.name === '+++' || r.name === '!!');
  assert.deepEqual(ops.map(r => [r.name, r.stage, r.binderStage]), [['+++', 1, 0], ['+++', 1, 0], ['!!', 1, 0]]);
  // The span is the operator itself, not its parentheses.
  const lines = text.split('\n');
  assert.deepEqual(ops.map(r => lines[r.start.line]!.slice(r.start.character, r.end.character)), ['+++', '+++', '!!']);
  // Built-in operators stay unresolved.
  assert.ok(!rs.some(r => r.name === '+'));
});

test('operator bound in a quote, used in an escape: stage error', async () => {
  assert.ok(has(await triples('let q = .< let ( +++ ) a b = a in .~(f (1 +++ 2)) >.'), ['+++', 0, 1]));
});
