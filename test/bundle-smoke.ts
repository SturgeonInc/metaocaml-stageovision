// Run by `make build`: bundled exactly like the extension (CJS), it must load both
// WASM files from dist/ and analyze a CSP example. Catches bundling mistakes that
// the ESM unit tests cannot see.
import path from 'node:path';
import { createParser } from '../src/parser.ts';
import { analyzeText } from '../src/analysis.ts';

const dist = path.resolve(process.argv[2] ?? 'dist');
createParser(path.join(dist, 'tree-sitter-metaocaml.wasm'), dist).then(p => {
  const a = analyzeText(p, 'let k = 1\nlet q = .< k >.');
  if (a.maxStage !== 1 || a.csp.map(r => r.name).join() !== 'k') throw new Error(`unexpected analysis: ${JSON.stringify(a)}`);
  console.log('bundle smoke test: ok');
}).catch(e => { console.error(e); process.exit(1); });
