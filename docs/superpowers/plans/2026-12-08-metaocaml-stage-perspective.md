# MetaOCaml Stage-O-Vision Implementation Plan

*Written by Claude on 2026-12-08 from the design doc below.*

> **Note (Claude, 2026-12-08, after execution):** this plan is the record of what was built first; later changes are not edited in. Since then: the `stageCsp` token type was replaced by the standard `variable` type with modifiers `readonly` and `crossStage`; a `stageSplice` token type (superType `macro`) and bold, italic and use-stage underline decorations were added; delimiters carry their inner stage; class and object binders were added to name resolution. The design doc (§5.4, §5.5) and `README.md` describe the current behaviour.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A VS Code extension that highlights BER MetaOCaml `.meta.ml` files and adds a per-buffer "stage N perspective" overlay with CSP marks and two staging diagnostics.

**Architecture:** A TextMate grammar (adapted from the OCaml Platform extension) gives base colors. A tree-sitter-ocaml v0.24.2 extension, compiled to WASM and loaded with `web-tree-sitter`, gives a syntax tree. Pure TypeScript modules (no `vscode` import) compute stages, name resolution and the overlay. A thin `extension.ts` wires them to semantic tokens, decorations, diagnostics and a status item.

**Tech Stack:** tree-sitter CLI 0.27.2, `web-tree-sitter` 0.27.2, TypeScript (typecheck only, `noEmit`), Node 26 built-in test runner with native type stripping, esbuild, `@vscode/vsce`, `vscode-textmate` + `vscode-oniguruma` (grammar test only), BER MetaOCaml N153 (`metaocamlc`).

**Spec:** `docs/superpowers/specs/2026-12-08-metaocaml-stage-perspective-design.md`

## Global Constraints

- Language id `metaocaml`, alias "MetaOCaml", extension `.meta.ml` only. Never contribute to the `ocaml` language or `.ml`.
- Upstream grammar: tree-sitter-ocaml **v0.24.2**, fetched by the Makefile (shallow clone into `grammar/upstream/`, gitignored).
- `web-tree-sitter` version must equal the tree-sitter CLI version (0.27.2), or the WASM ABI may not load.
- Token types exactly `stageLater` → `string.quoted`, `stageEarlier` → `comment`, `stageCsp` → `constant.language`.
- Settings exactly: `metaocaml.stage.earlierStyle` (`comment` | `plain`, default `comment`), `metaocaml.stage.followCursor` (boolean, default `false`), `metaocaml.csp.bindingStageStyle` (`dottedUnderline` | `italic` | `none`, default `dottedUnderline`).
- Commands exactly: `metaocaml.stage.up`, `metaocaml.stage.down`, `metaocaml.stage.off`, `metaocaml.stage.pick`, `metaocaml.stage.toggleFollow`.
- Status text exactly: `Stage-O-Vision: off`, `Stage-O-Vision: N`, `Stage-O-Vision: N (follow)`.
- Diagnostics: "escape outside a quote", and the stage error for a variable used below its binder's stage (§5.6, user countermand). No other diagnostics.
- Positions passed between modules are 0-based line and **UTF-16** column (VS Code's convention), never tree-sitter byte columns.
- Pure modules (`src/stages.ts`, `src/scope.ts`, `src/analysis.ts`, `src/overlay.ts`, `src/state.ts`, `src/parser.ts`) must not import `vscode`, so `node --test` can load them.
- TypeScript source must be erasable syntax only (no `enum`, `namespace`, parameter properties), relative imports end in `.ts`, type-only imports use `import type`. That is what lets Node run the tests with no transpiler.
- `spike/` is left untouched. Deleting it is a separate decision for the user after the manual checklist passes.

## Review Focus

1. **Non-ASCII text before a token on the same line** (an accented string or comment, then a quote): overlay tokens must start at the right UTF-16 column. Pinned in Task 2 (`utf16 columns`).
2. **Half-typed code** (an unclosed `.<`, a dangling `.~`, a syntax error mid-edit): analysis must not throw, must still return leaves, and must not emit diagnostics from inside `ERROR` nodes. Pinned in Task 2 (`broken input`) and Task 3 (`no resolution inside ERROR`).
3. **Shadowing** (`let x = 1 in .< fun x -> x >.`, `let x = x + 1` without `rec`): the inner `x` is not CSP, and a non-recursive binding does not see itself. Pinned in Task 3.
4. **Multi-line leaves inside a quote** (a string or quoted string over several lines): one token per line, none past the line end; comments get no token at all. Pinned in Task 5.
5. **Perspective after an edit lowers the file's max stage**, and **follow cursor in whitespace or a comment**: `up` clamps to `maxStage`, and `stageAt` uses the innermost enclosing region, not the nearest leaf. Pinned in Task 2 (`stageAt in whitespace`) and Task 6 (`stepUp clamps`).

---

## File structure

```
Makefile                         all build/test entry points
package.json                     extension manifest + npm scripts + devDeps
tsconfig.json                    typecheck only (noEmit, allowImportingTsExtensions)
.vscodeignore                    keep the .vsix to dist/, syntaxes/, language-configuration.json, notices
language-configuration.json      from ocaml-platform 2.4.0 languages/ocaml.json + .< >.
syntaxes/metaocaml.tmLanguage.json   from ocaml-platform 2.4.0 syntaxes/ocaml.json + staging rule
THIRD_PARTY_NOTICES              ocaml-platform (ISC) and tree-sitter-ocaml (MIT) notices
grammar/grammar.js               MetaOCaml extension of upstream (from spike)
grammar/tree-sitter.json
grammar/test/corpus/staging.txt  tree-sitter corpus tests
grammar/upstream/                (gitignored) pinned clone
grammar/src/                     (gitignored) generated parser.c, sed-renamed scanner.c
src/parser.ts                    load web-tree-sitter + the language
src/stages.ts                    stage walk: leaves, regions, escape errors
src/scope.ts                     lexical name resolution with stages
src/analysis.ts                  combine into Analysis; CSP + stage-error split
src/overlay.ts                   Analysis × perspective → tokens and decoration ranges
src/state.ts                     per-buffer perspective store, status text, stepping
src/extension.ts                 VS Code wiring only
test/*.test.ts                   node --test
test/helpers.ts                  shared parser setup + golden rendering
test/golden/*.txt                expected renderings of examples/
test/fixtures/invalid/*.meta.ml  inputs that must NOT compile (stage errors)
examples/*.meta.ml               real MetaOCaml; all compile with metaocamlc
dist/                            (gitignored) esbuild output + both .wasm files
```

---

### Task 1: Grammar build and corpus tests

**Files:**
- Create: `Makefile` (targets `grammar`, `test-grammar`, `clean`; later tasks add more)
- Create: `grammar/grammar.js` (copy of `spike/grammar/grammar.js`, header comment updated, require path `./upstream/grammars/ocaml/grammar.js`)
- Create: `grammar/tree-sitter.json` (from spike; `file-types: ["meta.ml"]`, description "MetaOCaml")
- Create: `grammar/test/corpus/staging.txt`
- Modify: `.gitignore` (add `grammar/upstream/`, `grammar/src/`, `grammar/*.wasm`, `dist/`, `_build/`)

**Interfaces:**
- Produces: `grammar/tree-sitter-metaocaml.wasm`; node types `quote_expression` (field `body`), `escape_expression` (field `expression`).

- [ ] **Step 1: Write the corpus tests** in `grammar/test/corpus/staging.txt` (tree-sitter corpus format). One case each, with the expected S-expression written by hand (fields included):
  - `nested quotes`: `let two = .< .< 1 >. >.` → `quote_expression` whose `body` is a `quote_expression`.
  - `escape extent`: `let app f x = .< .~f .~x >.` → `application_expression` with `function: (escape_expression)` and `argument: (escape_expression)`.
  - `close without space`: `let t = .<.<1>.>.` parses as two nested quotes, no `ERROR`.
  - `escape of escape`: `let d x = .< .< .~(.~x) >. >.`.
  - `staging in match, tuple, list`: `.< match .~a with Some v -> v | None -> 0 >.`, `.< (.~a, .~b) >.`, `.< [ .~a; 2 ] >.`.
  - `relational operator still works`: `let b = x > y` → `infix_expression` with `rel_operator`, no `quote_expression`.
- [ ] **Step 2: Write the Makefile `grammar` and `test-grammar` targets.**
  - `grammar/upstream`: `git clone --depth 1 --branch v0.24.2 https://github.com/tree-sitter/tree-sitter-ocaml grammar/upstream`.
  - `grammar/src/scanner.c`: `sed 's/tree_sitter_ocaml_/tree_sitter_metaocaml_/g' grammar/upstream/grammars/ocaml/src/scanner.c` (it includes `../../../common/scanner.h`; rewrite that include path so it resolves from `grammar/src/`, and check the result compiles).
  - `grammar/src/parser.c`: `cd grammar && tree-sitter generate`.
  - `grammar/tree-sitter-metaocaml.wasm`: `cd grammar && tree-sitter build --wasm -o tree-sitter-metaocaml.wasm .`
  - `test-grammar`: `cd grammar && tree-sitter test`.
- [ ] **Step 3: Run** `make grammar test-grammar`. Expected: generate reports no conflicts, WASM is written, all corpus cases pass. If a hand-written expected tree is wrong in a way that matches the spike's observed parse, fix the expectation and say so in the commit message.
- [ ] **Step 4: Commit** `git add Makefile .gitignore grammar/grammar.js grammar/tree-sitter.json grammar/test && git commit -m "Add MetaOCaml tree-sitter grammar build and corpus tests"`

### Task 2: TypeScript project, parser loader, stage analysis

**Files:**
- Create: `package.json` (devDeps: `typescript`, `@types/node`, `@types/vscode@1.90.0`, `esbuild`, `@vscode/vsce`, `vscode-textmate`, `vscode-oniguruma`; dep: `web-tree-sitter@0.27.2`; scripts `typecheck: tsc -p .`, `test: node --test test/`)
- Create: `tsconfig.json` (`module`/`moduleResolution` `nodenext`, `target es2022`, `strict`, `noEmit`, `allowImportingTsExtensions`, `verbatimModuleSyntax`, `erasableSyntaxOnly`, `include: ["src", "test"]`)
- Create: `src/parser.ts`, `src/stages.ts`, `test/helpers.ts`, `test/stages.test.ts`
- Modify: `Makefile` (add `node_modules`, `test-ts` = typecheck + `node --test test/`; `test` = `test-grammar test-ts`)

**Interfaces:**
- Produces (`src/parser.ts`): `createParser(grammarWasm: string, runtimeDir: string): Promise<Parser>`, where `runtimeDir` holds `web-tree-sitter.wasm`.
- Produces (`src/stages.ts`):
  ```ts
  export interface Pos { line: number; character: number }  // 0-based, UTF-16
  export interface Span { start: Pos; end: Pos }
  export interface StagedLeaf extends Span { stage: number; text: string }
  export interface StageRegion extends Span { stage: number }
  export interface StageDiagnostic extends Span { message: string }
  export interface StageInfo { leaves: StagedLeaf[]; regions: StageRegion[]; maxStage: number; escapeErrors: StageDiagnostic[] }
  export function spanOf(node: Node): Span
  export function childStage(parent: Node, child: Node, stage: number): number
  export function analyzeStages(root: Node): StageInfo
  export function stageAt(info: Pick<StageInfo, 'regions'>, pos: Pos): number
  ```
- Produces (`test/helpers.ts`): `getParser(): Promise<Parser>` (cached; loads `grammar/tree-sitter-metaocaml.wasm` and `node_modules/web-tree-sitter`), `parse(text: string): Promise<Tree>`.

Rules (spec §5.4): top level is stage 0; a quote's `body` is +1; an escape's `expression` is −1; delimiters `.<`, `>.`, `.~` keep the outer stage. `comment` leaves are omitted. `regions` holds one entry per quote body and escape operand, in pre-order. `maxStage` is the highest leaf stage, at least 0. An escape reached at stage 0 yields one `escapeErrors` entry with the message `escape outside a quote`, spanning the whole escape node, unless the escape is inside an `ERROR` node. Its operand's leaves keep the raw stage −1.

- [ ] **Step 1: Write the failing tests** in `test/stages.test.ts`. Use a helper `render(info)` that joins leaves as `text^stage` separated by spaces.
  - `power`: `let p x = .< .~x * 2 >.` renders `let^0 p^0 x^0 =^0 .<^0 .~^1 x^0 *^1 2^1 >.^0`.
  - `nested`: `let d x = .< .< .~(.~x) >. >.` gives `x` stage 0 and the inner `.~` stage 1; `maxStage` is 2.
  - `comment omitted`: `.< (* hi *) 1 >.` has no leaf with text containing `hi`.
  - `escape outside quote`: `let e = .~x` gives `escapeErrors.length === 1`, message `escape outside a quote`, and `x` has stage −1.
  - `utf16 columns`: `let s = "é" let q = .< 1 >.` on one line: the `.<` leaf's `start.character` equals the JS string index of `.<` in the source (`text.indexOf('.<')`).
  - `stageAt in whitespace`: for `let q = .<   1 >.`, `stageAt` at the column between `.<` and `1` is 1, and at column 0 is 0.
  - `broken input`: `let q = .< 1 +` and `let r = .~` both return without throwing, with at least one leaf.
- [ ] **Step 2: Run** `make test-ts`. Expected: FAIL (modules do not exist).
- [ ] **Step 3: Implement** `src/parser.ts` and `src/stages.ts`. Convert tree-sitter positions to UTF-16 columns in `spanOf`. Check first, with the `utf16 columns` test, whether `web-tree-sitter` 0.27.2 already reports UTF-16 columns for string input. If it does, `spanOf` copies them. If not, convert through `startIndex`/`endIndex` and a line-start table.
- [ ] **Step 4: Run** `make test-ts`. Expected: all pass, `tsc` clean.
- [ ] **Step 5: Commit** `git add package.json package-lock.json tsconfig.json Makefile src/parser.ts src/stages.ts test/helpers.ts test/stages.test.ts && git commit -m "Add stage analysis over the tree-sitter parse"`

### Task 3: Lexical name resolution

**Files:**
- Create: `src/scope.ts`, `test/scope.test.ts`

**Interfaces:**
- Consumes: `childStage`, `spanOf`, `Span` from `src/stages.ts`.
- Produces:
  ```ts
  export interface Resolution extends Span { name: string; stage: number; binderStage: number; binder: Span }
  export function resolveNames(root: Node): Resolution[]  // resolved occurrences only, document order
  ```

Rules (spec §5.5, "Binders"): one walk carrying `(scope, stage)`, where the stage changes only through `childStage`. A scope is a chain of `Map<string, {stage, span}>`.
- Occurrences: the `value_name` child of a `value_path`. With a `module_path` of exactly one `module_name` that names a same-file module, look the name up in that module's member table. With any other `module_path`, leave it unresolved. Unresolved names are dropped.
- Pattern binders: every `value_pattern` under a pattern, plus a `value_name` that is the direct `pattern` field of a `let_binding`. Do not descend into a parameter's `default:` expression when collecting binders. Walk it as an expression in the scope of the earlier parameters.
- `compilation_unit` and `structure`: items are sequential. Each `value_definition` extends the scope for the later items.
- `value_definition`: if it has a `rec` child, all its `let_binding`s' names are in scope in every binding's parameters and body. Otherwise each body sees only the outer scope. In both cases the names are in scope after the definition, and in `let_expression`'s `body`.
- `let_binding` / `fun_expression`: `parameter` binders are visible in later parameters and in `body`.
- `match_case` (under `match_expression`, `function_expression`, `try_expression`): pattern binders are visible in the guard and the body.
- `for_expression`: `name` is visible in the `do_clause` only.
- `module_definition` → `module_binding` with a `structure` body: walk the structure in the current scope, record its top-level binders as the member table of `module_name`, and do not add them to the outer scope.
- `open_module`, `let_open_expression` and `local_open_expression` of a same-file module add its member table to the scope for the rest of the structure or the opened body. Opening any other module adds nothing.
- Do not resolve anything inside an `ERROR` node.

- [ ] **Step 1: Write the failing tests** in `test/scope.test.ts`, asserting `[name, stage, binderStage]` triples (helper `triples(text)`):
  - `top-level CSP`: `let square x = x * x\nlet q = .< square 3 >.` contains `['square', 1, 0]`.
  - `local CSP`: `let add_k k = .< fun y -> y + k >.` contains `['k', 1, 0]` and `['y', 1, 1]`.
  - `external unresolved`: `let q = .< List.map succ [1] >.` has no triple with `map` or `succ`.
  - `submodule member`: `module M = struct let g y = y end\nlet q = .< M.g 1 >.` contains `['g', 1, 0]`.
  - `same-file open`: `module M = struct let g y = y end\nlet q = let open M in .< g 1 >.` contains `['g', 1, 0]`.
  - `shadowing`: `let x = 1 let q = .< fun x -> x >.` contains `['x', 1, 1]` and not `['x', 1, 0]`.
  - `non-rec self`: `let x = 1 let x = x + 1` has the second line's RHS `x` resolving to a binder on line 0 (compare `binder.start.line`).
  - `rec self`: `let rec f n = f n` resolves the body's `f` to the binder of the same `let`.
  - `stage error`: `let q = .< fun x -> .~x >.` contains `['x', 0, 1]`.
  - `match, for, alias`: `.< match a with Some (b as c) -> b + c | None -> 0 >.` resolves `b` and `c` at stage 1 with binderStage 1. `for i = 0 to 3 do ignore i done` resolves `i`.
  - `labeled and optional params`: `let f ~l ?(o = 1) () = l + o` resolves `l` and `o`.
  - `no resolution inside ERROR`: `let x = 1 let q = .< x +` gives no triple for that `x` if it sits inside an `ERROR` node. If tree-sitter recovers without an `ERROR` around it, the test asserts only that the call does not throw.
- [ ] **Step 2: Run** `make test-ts`. Expected: the scope tests FAIL.
- [ ] **Step 3: Implement** `resolveNames` in `src/scope.ts` following the rules above. Upstream `queries/locals.scm` only lists `value_pattern` definitions and `let_binding`/`fun_expression`/`match_case`/`for_expression` scopes. It gives no ordering, `rec` or module rules, so write an explicit walker rather than a query.
- [ ] **Step 4: Run** `make test-ts`. Expected: all pass.
- [ ] **Step 5: Commit** `git add src/scope.ts test/scope.test.ts && git commit -m "Resolve value names with binder stages"`

### Task 4: Combined analysis, examples, goldens

**Files:**
- Create: `src/analysis.ts`, `test/analysis.test.ts`, `test/golden.test.ts`, `test/golden/*.txt`
- Create: `examples/power.meta.ml`, `examples/nested.meta.ml`, `examples/escape_extent.meta.ml` (from `spike/examples/*.ml`), `examples/csp.meta.ml` (new, below)
- Create: `test/fixtures/invalid/stage_error.meta.ml`, `test/fixtures/invalid/escape_outside.meta.ml`
- Modify: `Makefile` (add `check-examples`; `test` also runs it)

**Interfaces:**
- Consumes: `analyzeStages`, `StageInfo`, `StageDiagnostic`, `Pos` from Task 2; `resolveNames`, `Resolution` from Task 3.
- Produces:
  ```ts
  export interface Analysis extends StageInfo { csp: Resolution[]; diagnostics: StageDiagnostic[] }
  export function analyze(root: Node): Analysis
  export function analyzeText(parser: Parser, text: string): Analysis  // parses, analyzes, deletes the tree
  ```
  `csp` = resolutions with `stage > binderStage`. `diagnostics` = `escapeErrors` plus, for each resolution with `stage < binderStage`, a diagnostic on the occurrence with message ``\`NAME\` is bound at stage B but used at stage S``.
- Produces (`test/helpers.ts`, added): `renderGolden(text: string, a: Analysis): string`. One output line per source line; each leaf is written `text^stage`; a CSP leaf adds `{csp:B}` and a stage-error leaf adds `{err:B}`; comment-only and blank lines are kept empty.

- [ ] **Step 1: Write `examples/csp.meta.ml`.** It covers a same-file top-level function used in a quote, a local `int` and a local function used in a quote, a submodule member (`M.g`), `List.map succ` (not CSP), and shadowing (`fun x -> x` inside a quote with an outer `x`). Write the two invalid fixtures: `.< fun x -> .~x >.` and a top-level `.~x`.
- [ ] **Step 2: Add the `check-examples` target**: compile each `examples/*.meta.ml` with `metaocamlc -c` into `_build/examples/`. It must also assert that each `test/fixtures/invalid/*.meta.ml` **fails** to compile. Run `make check-examples`. Expected: the examples compile (warnings allowed, including "hardly serializable CSPs") and the invalid fixtures are rejected.
- [ ] **Step 3: Ground-truth the CSP expectations**: run `metaocaml` on a copy of `csp.meta.ml` that prints each quote (`Format.printf "%a" Codelib.print_code`). Record which names print as `csp_*` in a comment at the top of `csp.meta.ml`.
- [ ] **Step 4: Write the failing tests.**
  - `test/analysis.test.ts`: the two invalid fixtures give one diagnostic each, with the exact messages `escape outside a quote` and ``\`x\` is bound at stage 1 but used at stage 0``. Every example has zero diagnostics.
  - `test/golden.test.ts`: for each example, `renderGolden` equals `test/golden/<name>.txt`. With `UPDATE_GOLDEN=1`, it writes the file instead.
- [ ] **Step 5: Implement `src/analysis.ts`.** Run `UPDATE_GOLDEN=1 make test-ts`, then **read every golden file line by line** against §5.4/§5.5. In particular, the `{csp:…}` marks must match the names recorded in step 3 exactly. Fix code, not goldens, on any mismatch.
- [ ] **Step 6: Run** `make test`. Expected: grammar, typecheck, unit, golden and example checks all pass.
- [ ] **Step 7: Commit** `git add src/analysis.ts test examples Makefile && git commit -m "Combine stage and scope analysis; add examples and goldens"`

### Task 5: Overlay computation

**Files:**
- Create: `src/overlay.ts`, `test/overlay.test.ts`

**Interfaces:**
- Consumes: `Analysis` (Task 4), `Span` (Task 2).
- Produces:
  ```ts
  export type TokenType = 'stageLater' | 'stageEarlier' | 'stageCsp'
  export const TOKEN_TYPES: readonly TokenType[]  // ['stageLater','stageEarlier','stageCsp'], legend order
  export interface OverlayToken { line: number; character: number; length: number; type: TokenType }
  export interface Overlay { tokens: OverlayToken[]; plain: Span[]; bindingMarks: Span[] }
  export interface OverlayOptions { earlierStyle: 'comment' | 'plain' }
  export function computeOverlay(a: Analysis, n: number, opts: OverlayOptions, lineLength: (line: number) => number): Overlay
  ```

Rules (spec §5.4, §5.5 Display), per leaf at stage `s`, with perspective `n`:
- If the leaf is a CSP occurrence with `stage === n`: emit token `stageCsp`.
- Else, if the leaf is a CSP occurrence with `binderStage === n`: no token; add its span to `bindingMarks`.
- Else if `s === n`: nothing. If `s > n`: `stageLater`. If `s < n`: `stageEarlier` when `earlierStyle === 'comment'`, otherwise add the span to `plain` and emit no token.
- A multi-line leaf becomes one token per line, clipped to `lineLength(line)`. Empty pieces are dropped. Tokens come out sorted by (line, character).

- [ ] **Step 1: Write the failing tests** in `test/overlay.test.ts` (use `analyzeText` with `getParser()`):
  - `n=0 colors quote body later`: in `let p x = .< x + 1 >.`, `+` and `1` are `stageLater`, `.<` has no token.
  - `n=1 colors outer earlier`: same source, `let` is `stageEarlier`; with `earlierStyle: 'plain'` it is in `plain` and has no token.
  - `csp at use stage`: `let add_k k = .< fun y -> y + k >.` at n=1: the `k` in the body is `stageCsp`. At n=0 it has no token and its span is in `bindingMarks`. In `nested` with n=2, a stage-1-bound name used at stage 2 is `stageCsp`.
  - `multi-line string`: a quote containing `"a\nbb"` at n=0 gives two tokens for the string pieces, each with `character + length <= lineLength(line)`.
  - `comment gets nothing`: `.< (* c *) 1 >.` at n=0 has no token on the comment's columns.
  - `sorted`: tokens are strictly increasing in (line, character) for every example file at n=0,1,2.
- [ ] **Step 2: Run** `make test-ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `computeOverlay`.
- [ ] **Step 4: Run** `make test-ts`. Expected: all pass.
- [ ] **Step 5: Commit** `git add src/overlay.ts test/overlay.test.ts && git commit -m "Compute perspective overlay tokens and marks"`

### Task 6: Per-buffer perspective state

**Files:**
- Create: `src/state.ts`, `test/state.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export interface BufferState { stage: number | undefined; follow: boolean }  // stage undefined = off
  export class PerspectiveStore {
    constructor(defaultFollow: () => boolean)
    get(uri: string): BufferState          // creates the default on first access
    set(uri: string, patch: Partial<BufferState>): boolean  // true iff something changed
    delete(uri: string): void
  }
  export function statusText(s: BufferState): string
  export function stepUp(s: BufferState, maxStage: number): number   // off → 0; else min(stage + 1, maxStage)
  export function stepDown(s: BufferState): number | undefined       // off stays off; else max(0, stage - 1)
  ```
  `statusText`: `Stage-O-Vision: off` (stage undefined, whatever `follow` is), `Stage-O-Vision: 2`, `Stage-O-Vision: 2 (follow)`.

- [ ] **Step 1: Write the failing tests**: `independent buffers` (setting uri A leaves uri B at default); `default follow from setting` (`new PerspectiveStore(() => true).get('a').follow === true`); `set reports change` (the same value twice returns `false` the second time); `delete resets`; `statusText` (all three strings exactly); `stepUp clamps` (`stepUp({stage: 2, follow: false}, 2) === 2`, `stepUp({stage: undefined, …}, 0) === 0`); `stepDown floors` (0 → 0, off → undefined).
- [ ] **Step 2: Run** `make test-ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `src/state.ts`.
- [ ] **Step 4: Run** `make test-ts`. Expected: all pass.
- [ ] **Step 5: Commit** `git add src/state.ts test/state.test.ts && git commit -m "Add per-buffer perspective state"`

### Task 7: Language contributions and TextMate grammar

**Files:**
- Create: `syntaxes/metaocaml.tmLanguage.json`, `language-configuration.json`, `THIRD_PARTY_NOTICES`, `test/textmate.test.ts`
- Modify: `package.json` (`contributes.languages`, `contributes.grammars`)

**Interfaces:**
- Produces: scope name `source.metaocaml`; staging scope `keyword.operator.staging.metaocaml`.

- [ ] **Step 1: Write the failing test** `test/textmate.test.ts`. It loads the grammar with `vscode-textmate` + `vscode-oniguruma` (the onig WASM from `node_modules/vscode-oniguruma/release/onig.wasm`) and tokenizes `let p x = .< .~x * 2 >.>.`. Assertions: `.<`, `.~` and both `>.` carry `keyword.operator.staging.metaocaml`; `let` carries a `keyword` scope; `2` carries `constant.numeric`.
- [ ] **Step 2: Run** `make test-ts`. Expected: FAIL (no grammar file).
- [ ] **Step 3: Create the grammar** from `~/.vscode/extensions/ocamllabs.ocaml-platform-2.4.0/syntaxes/ocaml.json`. Set `scopeName` to `source.metaocaml` and `name` to `MetaOCaml`, and rewrite any `source.ocaml` self-include. Leave the `.ocaml` suffixes on token names, to keep the diff from upstream small. Add repository rule `staging` with match `\.<|>\.|\.~`, and include `#staging` in top-level `patterns` directly before `#operators`. Check whether other rules (e.g. inside `modules` or `bindings`) include `#operators` directly; if they do, add `#staging` ahead there as well.
- [ ] **Step 4: Create `language-configuration.json`** from `languages/ocaml.json`. Add `[".<", ">."]` to `brackets` and `{ "open": ".<", "close": ">." }` to `autoClosingPairs` (with `notIn: ["string", "comment"]`). Create `THIRD_PARTY_NOTICES` with the ocaml-platform `LICENSE.txt` text (ISC; note that its `package.json` says MIT) and tree-sitter-ocaml's `LICENSE` (MIT, shipped compiled inside the WASM).
- [ ] **Step 5: Add to `package.json`**: `languages: [{ id: "metaocaml", aliases: ["MetaOCaml"], extensions: [".meta.ml"], configuration: "./language-configuration.json" }]`, `grammars: [{ language: "metaocaml", scopeName: "source.metaocaml", path: "./syntaxes/metaocaml.tmLanguage.json" }]`.
- [ ] **Step 6: Run** `make test-ts`. Expected: all pass.
- [ ] **Step 7: Commit** `git add syntaxes language-configuration.json THIRD_PARTY_NOTICES package.json test/textmate.test.ts && git commit -m "Add MetaOCaml language and TextMate grammar"`

### Task 8: Extension wiring, build, package

**Files:**
- Create: `src/extension.ts`, `.vscodeignore`, `docs/manual-checklist.md`
- Modify: `package.json` (`main: ./dist/extension.js`, `engines.vscode ^1.90.0`, `activationEvents: ["onLanguage:metaocaml"]`, `contributes.{semanticTokenTypes, semanticTokenScopes, configurationDefaults, configuration, commands}`), `Makefile` (`build`, `package`, `run`)

**Interfaces:**
- Consumes: `createParser` (Task 2); `analyzeText`, `Analysis` (Task 4); `computeOverlay`, `TOKEN_TYPES` (Task 5); `PerspectiveStore`, `statusText`, `stepUp`, `stepDown` (Task 6); `stageAt` (Task 2).

Wiring decisions:
- **Analysis cache:** `Map<uri, {version, analysis}>`, re-parsed on version change. Entries are dropped, together with the store entry and the diagnostics, on `onDidCloseTextDocument`.
- **Semantic tokens:** one `DocumentSemanticTokensProvider` for `{ language: 'metaocaml' }` with legend `TOKEN_TYPES`. When the buffer is off it returns an empty build. An `EventEmitter` backs `onDidChangeSemanticTokens` and fires on any perspective or setting change.
- **Decorations:** two types. `plain` uses `color: new ThemeColor('editor.foreground')`. `bindingMarks` takes its style from `metaocaml.csp.bindingStageStyle` (`dottedUnderline` → `textDecoration: 'underline dotted'`, `italic` → `fontStyle: 'italic'`, `none` → nothing applied). Both are recreated on configuration change. They are applied to every visible editor of a `metaocaml` document on perspective change, document change and `onDidChangeVisibleTextEditors`.
- **Diagnostics:** one `DiagnosticCollection('metaocaml')`, severity Error, source `metaocaml`. It is updated on open and change.
- **Status item:** visible only while the active editor's language is `metaocaml`. Text from `statusText`; command `metaocaml.stage.pick`.
- **Quick pick:** items `Off`, `Stage 0` … `Stage maxStage`, and `Follow cursor: on|off` (toggles). The current choice is marked with `$(check)`.
- **Commands:** `up` → `stepUp`; `down` → `stepDown`; `off` → stage undefined and follow false; `pick` → quick pick; `toggleFollow` → flip `follow`, and if it is now on, set the stage to `stageAt` at the cursor.
- **Follow:** on `onDidChangeTextEditorSelection` for a `metaocaml` document with `follow` on, set the stage to `stageAt(analysis, active)`. Fire repaint only if `set` returned true.
- **Keys:** none in this version (user, 2026-12-08). The status item and the Command Palette cover every command; users can bind keys themselves.
- **Contributions:** `semanticTokenTypes` for the three ids (with descriptions). `semanticTokenScopes: [{ language: "metaocaml", scopes: { stageLater: ["string.quoted"], stageEarlier: ["comment"], stageCsp: ["constant.language"] } }]`. `configurationDefaults: { "[metaocaml]": { "editor.semanticHighlighting.enabled": true } }`. The three settings from Global Constraints. Command titles under category `MetaOCaml`.
- **Build:** `esbuild src/extension.ts --bundle --platform=node --format=cjs --external:vscode --outfile=dist/extension.js --sourcemap`, then copy `grammar/tree-sitter-metaocaml.wasm` and `node_modules/web-tree-sitter/web-tree-sitter.wasm` into `dist/`. At runtime, call `createParser(path.join(ctx.extensionPath,'dist','tree-sitter-metaocaml.wasm'), path.join(ctx.extensionPath,'dist'))`.
- **Package:** `npx vsce package --skip-license --allow-missing-repository` (no LICENSE chosen yet). `.vscodeignore` excludes everything except `dist/**`, `syntaxes/**`, `language-configuration.json`, `package.json`, `THIRD_PARTY_NOTICES`.
- **Run:** `code --extensionDevelopmentPath=$(CURDIR) $(CURDIR)/examples`.

- [ ] **Step 1: Implement** `src/extension.ts` and the `package.json` contributions per the decisions above.
- [ ] **Step 2: Add Makefile** `build`, `package`, `run`. Run `make test build package`. Expected: tests pass, `dist/` holds `extension.js` and both `.wasm` files, and a `.vsix` is written. `unzip -l *.vsix` lists only the allowed files plus the manifest.
- [ ] **Step 3: Write `docs/manual-checklist.md`** (each item says what to look for):
  1. `examples/power.meta.ml` opens as MetaOCaml with OCaml-like colors and highlighted `.<` `>.` `.~`, under One Monokai, with no user setting for semantic highlighting. If the overlay does not paint, the `configurationDefaults` override is not taking effect. Add the fallback: a one-time prompt offering to set `"[metaocaml]": {"editor.semanticHighlighting.enabled": true}` in user settings.
  2. Perspectives 0, 1, 2 on `nested.meta.ml` match the golden stages.
  3. `csp.meta.ml`: CSP names in the constant color at their use stage, underlined at their binder stage; `List.map` never marked.
  4. Follow cursor: moving into and out of a quote switches the stage. The status item shows `(follow)`.
  5. Two `.meta.ml` tabs keep separate perspectives; closing and reopening one resets it to off.
  6. The status item disappears on a non-MetaOCaml file, and a plain `.ml` file is still handled by the OCaml extension when it is enabled.
  7. The invalid fixtures show their two error squiggles with the exact messages.
  8. `earlierStyle: plain` and the three `bindingStageStyle` values apply live, without a reload.
  9. Every command runs from the Command Palette under the `MetaOCaml` category.
- [ ] **Step 4: Ask the user to run** `make run` and go through the checklist (Claude cannot see the dev host). Fix what fails. Re-run `make test` after each fix.
- [ ] **Step 5: Commit** `git add src/extension.ts package.json package-lock.json Makefile .vscodeignore docs/manual-checklist.md && git commit -m "Wire stage perspective into VS Code; build and package"`
