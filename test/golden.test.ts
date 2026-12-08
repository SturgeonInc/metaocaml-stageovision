// Expected per-token stages and CSP marks for examples/. Regenerate with UPDATE_GOLDEN=1,
// then review every changed line by hand before committing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { analyzeText } from '../src/analysis.ts';
import { getParser, renderGolden } from './helpers.ts';

const root = path.resolve(import.meta.dirname, '..');
const examples = fs.readdirSync(path.join(root, 'examples')).filter(f => f.endsWith('.meta.ml'));

for (const f of examples) {
  test(`golden ${f}`, async () => {
    const text = fs.readFileSync(path.join(root, 'examples', f), 'utf8');
    const actual = renderGolden(text, analyzeText(await getParser(), text));
    const goldenPath = path.join(root, 'test', 'golden', f.replace(/\.meta\.ml$/, '.txt'));
    if (process.env.UPDATE_GOLDEN) fs.writeFileSync(goldenPath, actual);
    assert.equal(actual, fs.readFileSync(goldenPath, 'utf8'));
  });
}
