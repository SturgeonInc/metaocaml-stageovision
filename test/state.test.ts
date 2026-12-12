import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clampStage, initialState, PerspectiveStore, statusText, stepDown, stepUp } from '../src/state.ts';

test('independent buffers', () => {
  const s = new PerspectiveStore(() => 'off');
  s.set('a', { stage: 2 });
  assert.deepEqual(s.get('a'), { stage: 2, follow: false });
  assert.deepEqual(s.get('b'), { stage: undefined, follow: false });
});

test('default mode from setting', () => {
  assert.deepEqual(new PerspectiveStore(() => 'followCursor').get('a'), { stage: undefined, follow: true });
  assert.deepEqual(new PerspectiveStore(() => 'manual').get('a'), { stage: 0, follow: false });
  assert.deepEqual(new PerspectiveStore(() => 'off').get('a'), { stage: undefined, follow: false });
});

test('initialState covers the three modes', () => {
  assert.deepEqual(initialState('off'), { stage: undefined, follow: false });
  assert.deepEqual(initialState('manual'), { stage: 0, follow: false });
  assert.deepEqual(initialState('followCursor'), { stage: undefined, follow: true });
});

test('set reports change', () => {
  const s = new PerspectiveStore(() => 'off');
  assert.equal(s.set('a', { stage: 1 }), true);
  assert.equal(s.set('a', { stage: 1 }), false);
  assert.equal(s.set('a', { follow: true }), true);
});

test('delete resets', () => {
  const s = new PerspectiveStore(() => 'off');
  s.set('a', { stage: 3, follow: true });
  s.delete('a');
  assert.deepEqual(s.get('a'), { stage: undefined, follow: false });
});

test('statusText', () => {
  assert.equal(statusText({ stage: undefined, follow: false }), 'Stage-O-Vision: off');
  assert.equal(statusText({ stage: undefined, follow: true }), 'Stage-O-Vision: off');
  assert.equal(statusText({ stage: 2, follow: false }), 'Stage-O-Vision: 2');
  assert.equal(statusText({ stage: 2, follow: true }), 'Stage-O-Vision: 2 (follow)');
});

test('stepUp clamps', () => {
  assert.equal(stepUp({ stage: 2, follow: false }, 2), 2);
  assert.equal(stepUp({ stage: 1, follow: false }, 2), 2);
  assert.equal(stepUp({ stage: undefined, follow: false }, 0), 0);
  assert.equal(stepUp({ stage: 5, follow: false }, 1), 1); // max stage dropped after an edit
});

test('stepDown floors', () => {
  assert.equal(stepDown({ stage: 0, follow: false }), 0);
  assert.equal(stepDown({ stage: 2, follow: false }), 1);
  assert.equal(stepDown({ stage: undefined, follow: false }), undefined);
});

test('clampStage after an edit lowers the max', () => {
  assert.equal(clampStage({ stage: 3, follow: false }, 1), 1);
  assert.equal(clampStage({ stage: 1, follow: false }, 2), 1);
  assert.equal(clampStage({ stage: undefined, follow: false }, 0), undefined);
});
