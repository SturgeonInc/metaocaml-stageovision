# MetaOCaml stage-perspective highlighting: design

*Written by Claude from the 2026-12-08 conversation with the user; decisions marked "user" were made by the user, "Claude's call" are proposals the user can overturn.*

## 1. Intent

A VS Code extension for BER MetaOCaml (installed here: opam switch `5.3.0+BER`, N153). It has two parts:

1. **Normal highlighting** of MetaOCaml files: OCaml syntax plus the staging constructs `.< e >.` (quote) and `.~e` (escape).
2. **Stage perspective**, a per-buffer mode. When it is set to stage N, every piece of code is colored according to its stage relative to N (§5.4).

**Why:** the user wants to explore whether seeing code "from one stage's point of view" helps reading staged programs. The user may later turn it into a daily tool for their own MetaOCaml work or a teaching aid (user). So this version must be small, but its parser and analysis must be sound enough to build on.

## 2. Goals, non-goals, anti-goals

**Goals**
- MetaOCaml files get normal OCaml-like highlighting, with the staging delimiters highlighted.
- Stage perspective with off / N, switched per buffer, plus an optional follow-cursor mode.
- Cross-stage persistent (CSP) variables are visibly marked (§5.5).
- Works with any theme, including ones that do not enable semantic highlighting (the user's theme, One Monokai, does not).

**Non-goals (this version)**
- Type information, hover, completion or diagnostics beyond the staging check in §5.6. There is no language server.
- `.mli` files, the old `.!` run syntax, and editors other than VS Code.
- Publishing to the Marketplace. Local install from a `.vsix` or the dev host is enough.

**Anti-goals**
- Taking over plain `.ml` files: the OCaml extension must keep working for ordinary OCaml.
- Chasing perfect OCaml scoping. CSP detection may be approximate (§5.5) as long as it never marks something wrong in the common cases. Do not keep reworking it beyond that.

## 3. Constraints (checked on 2026-12-08)

- **Semantic tokens** are drawn on top of grammar colors. A provider can fire `onDidChangeSemanticTokens` to be asked again, which is what makes switching work. Tokens cannot span lines. (Sources: VS Code semantic highlight guide; `vscode.d.ts` lines 4398–4410.)
- **Decoration colors** (`ThemeColor`) can only name workbench colors, not syntax-token colors (`vscode.d.ts`:915). So stage coloring must use semantic tokens, and decorations are only for marks such as underlines.
- **Semantic highlighting must be on.** VS Code's default lets the theme decide, and One Monokai leaves it off. The spike showed VS Code then never calls the provider.
- **File associations:** user `files.associations` win over extension ones. Within each, exact filename beats the longest glob, which beats the longest extension (VS Code `languagesAssociations.ts`). So `.meta.ml` beats the OCaml extension's `.ml`.
- **Compiler:** `metaocamlc -c x.meta.ml` works, but `x.mlq` needs `-impl` (tested). How dune treats a `.meta.ml` module name is unchecked.
- **The OCaml extension (ocamllsp)** reports syntax errors on staging operators (the user's test). MetaOCaml files must therefore not be given the `ocaml` language id.

## 4. Approaches considered

- **A: hand-written TypeScript analyzer.** Quick to start, but approximate on hard OCaml and likely to be rewritten if the project grows.
- **B: tree-sitter-ocaml extended with MetaOCaml syntax, compiled to WebAssembly, loaded with `web-tree-sitter`.** Chosen (user). It is a real OCaml parse that recovers from errors and can be changed through a small grammar file. The Makefile it needs is fine with the user.
- **C: an OCaml helper using MetaOCaml's own typechecker.** It knows CSP exactly, but it needs the file to typecheck and an opam install.

**The spike (`spike/`, throwaway) confirmed B:**
- Extending the upstream grammar with `grammar(base, …)` generates with no conflicts. The sample programs, all checked with `metaocaml`, parse with no errors, and `.~f .~x` parses as `(.~f) (.~x)`.
- The WASM file loads in the extension host, and switching perspective repaints `.mlq` buffers correctly by eye (user).

**Base highlighting** (user, option 1): a TextMate grammar adapted from the OCaml extension, not tree-sitter's `highlights.scm` mapped to semantic tokens. Colors then appear immediately, look like OCaml under every theme, and the stage mode stays an overlay.

## 5. Design

### 5.1 Files and language
- Language id `metaocaml`, alias "MetaOCaml", extension `.meta.ml` (user).
- Language configuration (comments, brackets, auto-closing) copied from the OCaml extension's `languages/` config, with `.<`/`>.` added as brackets.

### 5.2 TextMate grammar
- Start from `syntaxes/ocaml.json` in `ocamllabs.ocaml-platform` 2.4.0 (installed under `~/.vscode/extensions/`). Its license is ISC per `LICENSE.txt`, while `package.json` says MIT; both are permissive. Keep the copyright notice in a `THIRD_PARTY_NOTICES` file.
- Rename the scopes to `source.metaocaml`. Add a `staging` rule ahead of `operators` that matches `.<`, `>.` and `.~`, scoped `keyword.operator.staging.metaocaml`. Upstream's `mlx.json` uses the same copy-and-extend pattern.

### 5.3 Parser
- `grammar/grammar.js` extends tree-sitter-ocaml **v0.24.2**, which is vendored by a pinned git clone or submodule. The Makefile fetches it.
- New nodes:
  - `quote_expression`: `'.<' body:_sequence_expression '>.'`, where `>.` has a lexical precedence so it beats the relational-operator token.
  - `escape_expression`: `prec('prefix', '.~' expression:_simple_expression)`.
  - Both are added to `_simple_expression`. `!.` and `Runcode.run` need nothing new.
- `src/scanner.c` is upstream's with `tree_sitter_ocaml_` renamed to `tree_sitter_metaocaml_` (sed in the Makefile).
- Grammar tests go in `grammar/test/corpus/` (tree-sitter corpus format) and cover nesting, escape extent, `>.>.` without spaces, and staging inside `match`, tuples and lists.

### 5.4 Stage analysis and coloring
- **Stage of a token:** top level is 0. The body of a quote is one stage higher. The operand of an escape is one stage lower. ~~The delimiters `.<`, `>.` and `.~` belong to the outer stage.~~ *(Updated by Claude, 2026-12-08, to match the code.)* The delimiters sit at the outer stage but also border the inner one: for the cursor (follow mode) they count as the inner stage, and at perspective N the delimiters *around* stage-N code (a quote whose body is N, an escape whose operand is N) fade like earlier code. Delimiters inside stage-N code keep normal colors. *(Updated by Claude, 2026-12-12, at the user's request.)* Escapes whose operand is N no longer fade: they keep the operator color, like interpolation in a string. The `.<` and `>.` of a quote at stage N (body N+1) are a code literal: semantic token `stageQuote` (supertype `string`, scope `string.quoted`), not italic; bold (a decoration) only with `metaocaml.stage.boldQuote`, off by default.
- **Perspective N** (semantic tokens):
  - stage = N: no token, so the grammar colors show.
  - stage > N: token type `stageLater`, plus an italic decoration (updated by Claude, 2026-12-08).
  - stage < N: token type `stageEarlier`.
  - Comments keep their own color.
  - *(Updated by Claude, 2026-12-08, to match the code.)* **Splices into stage N** (`.~e` at stage N): the `.~`, and the earlier-stage code of its operand, are one `stageSplice` token per line run (a subtype of `macro`), plus a bold decoration. Stage-N code built inside the splice keeps its normal look; a comment inside it breaks the run.
- **Custom token types** (Claude's call) are declared in `semanticTokenTypes`, each mapped via `semanticTokenScopes` to a scope every theme colors: `stageLater` → `string.quoted`, `stageEarlier` → `comment`, ~~`stageCsp` → `constant.language`~~. *(Updated by Claude, 2026-12-08, to match the code.)* `stageSplice` → `entity.name.function.preprocessor` (superType `macro`). CSP uses are not a custom type but the standard `variable` with the modifiers `readonly` and `crossStage` (our own modifier), so themes' `variable.readonly` rules apply and `*.crossStage` targets them alone. This gives the theme's string, comment and constant colors without hard-coding them, and users can restyle via `editor.semanticTokenColorCustomizations`.
- **Earlier-stage style** setting `metaocaml.stage.earlierStyle`: `comment` (default) or `plain`. `plain` uses a decoration with `ThemeColor('editor.foreground')` instead of a token, giving the "solid white" option from `idea.txt`.
- **Forcing semantic highlighting on:** contribute `configurationDefaults` `{"[metaocaml]": {"editor.semanticHighlighting.enabled": true}}`. The builder must verify this setting accepts a language-specific default. If it does not, show a one-time prompt offering to enable it.

### 5.5 Cross-stage persistence (CSP)
- **What MetaOCaml actually CSPs** (observed with N153 on 2026-12-08 by printing generated code; the user recalled the rule from the "BER MetaOCaml: 10 years later" paper, which Claude has not read):
  - Identifiers from **other compilation units** are never CSP'd. They appear by name: `.< List.map succ [1] >.` prints as `.<Stdlib.List.map Stdlib.succ [1]>.`.
  - **Same-file top-level** values *are* CSP'd: `.< square 3 >.` prints as `.<csp_square_1 3>.`, with a "hardly serializable CSPs" warning. So are **same-file submodule members**: `M.g` becomes `csp_g_3`.
  - **Local** bindings are CSP'd: a local `int` is inlined as a literal, and a local function becomes `csp_f_2`.
- **Definition used:** an occurrence of a value name that resolves, within this file, to a binder at a lower stage than the occurrence. This covers plain identifiers, and `M.x` where `M` is a `module M = struct … end` defined earlier in this file.
- **Binders:** top-level and local `let` / `let rec` (including `and`), same-file module members (one level of `module M = struct … end` at least), `fun` / `function` parameters, `match` / `try` case patterns, `for` loop variables, `let open` (no new value binders, so skip it), and `as` patterns. *(Updated by Claude, 2026-12-08, to match the code.)* Also method parameters, `object (self)`, and user-defined operators (`let ( +++ ) …`, used as `(+++)`, infix or prefix; N153 CSPs them: `.<csp_+++_1 1 2>.`). Binding and indexing operators are not resolved. Class parameters, class-level `let`s and `val`s shadow outer names but are never reported: inside the object N153 treats them as instance variables, which it rejects inside brackets ("Objects (Texp_instvar) is not yet supported within brackets", checked 2026-12-08). Resolution is lexical: the nearest enclosing binder wins, respecting `let rec` vs `let`. Upstream `queries/locals.scm` may be a useful starting point (not yet read).
- **Unresolved names** (anything from another compilation unit, such as `List.map` or `Stdlib`, or names brought in by `open` / `include` of such modules) are never CSP. This matches MetaOCaml's behaviour above. Names brought in by `open` / `include` of a same-file module may be left unresolved in this version (builder's call).
- **Display** (user):
  - At the occurrence's own stage as perspective: ~~token type `stageCsp` (constant color)~~ *(Updated by Claude, 2026-12-08, to match the code.)* token `variable` + `readonly` + `crossStage` (the theme's color for `variable.readonly`, if it has one), plus a ~~solid~~ dotted underline decoration *(updated by Claude, 2026-12-09, at the user's request: dotted in both views; they differ by color and the binding view's italics)*.
  - At the binder's stage as perspective, or (updated by Claude, 2026-12-08) with the perspective off: normal color plus a dotted underline decoration (Claude's call; style setting `metaocaml.csp.bindingStageStyle`: `dottedUnderline` | `italic` | `none`). *(Updated by Claude, 2026-12-09, at the user's request.)* New default `dottedUnderlineItalic`: dotted underline plus italics, since the use sits in later-stage code, which is italic.
  - ~~At any other perspective: colored like its stage.~~ At any other perspective: colored like its stage, except between the two stages (below).
  - *(Updated by Claude, 2026-12-12, at the user's request.)* The two marks are split by direction, for binder stage b, use stage u and perspective n. **Received** (b < n ≤ u): the `variable` + `readonly` + `crossStage` token, shown **bold** (matching the splice bold: both come from an earlier stage), with **no underline**. **Sent on** (b ≤ n < u, or perspective off): no token, so no color of its own, plus the `bindingStageStyle` mark (dotted underline and italics by default). For b < n < u both apply: constant color, bold, italic, dotted underline. This replaces the use-stage dotted underline above. Reason: N153 re-CSPs a value passing through a middle stage. `let f = fun (x : int) -> x + 1` with `.<.<f>.>.` builds `.<.< csp_f_1 >.>.`, and running that builds `.<csp_csp_f_1_2>.` (checked 2026-12-12; an `int` is inlined as a literal at both steps).

### 5.6 Staging check
An escape whose operand would fall below stage 0 (an escape outside any quote) gets an error diagnostic: "escape outside a quote". Together with the stage error below, these are the only diagnostics.

A resolved variable used at a *lower* stage than its binder (`.< fun x -> .~x >.`) is a stage error, and MetaOCaml rejects it. ~~Flagging it is not part of this version (Claude's call). Such an occurrence is just colored by its stage. It is a cheap later addition once §5.5's resolution exists.~~ User countermand: since tracking CSP presumably already requires keeping track of variable stages, add another error diagnostic for this. If faulty assumption fallback to claude call.

### 5.7 Perspective state and UI
- **State is per buffer** (user): a `Map<uri, Off | N>`, starting from the `metaocaml.stage.default` setting (§5.7, Follow cursor), dropped when the document closes.
- **The status bar item** is shown only when the active editor is `metaocaml` (user). It reads `Stage-O-Vision: off` / `Stage-O-Vision: N` / `Stage-O-Vision: N (follow)`. Clicking it opens a quick pick: Off, 0 … maxStage in the file, and a toggle for follow cursor (Claude's call; this gives the reset the user asked for).
- **Commands:** `metaocaml.stage.up`, `.down`, `.off` (reset), `.pick`, `.toggleFollow`. Default keys apply only when `editorLangId == metaocaml`. The builder should pick bindings free in VS Code on Linux, since the spike's Ctrl+Alt+Up/Down may clash.
- **Follow cursor:** the command toggles it per buffer. The initial state of a new buffer comes from the setting `metaocaml.stage.default` = `off` | `manual` (stage 0) | `followCursor` (default), which encodes Stage-O-Vision ::= Off | On(follow cursor ::= off | on); changed 2026-12-12 from the boolean `metaocaml.stage.followCursor`. On a selection change, the perspective becomes the stage of the token under the cursor; it repaints only when the stage changes.

### 5.8 Build and layout
- Repository root holds the real extension (`package.json`, `src/`, `syntaxes/`, `grammar/`, `Makefile`). `spike/` stays as reference and is deleted once the real version works.
- **Makefile targets:**
  - `grammar` (fetch upstream, generate, `tree-sitter build --wasm`)
  - `build` (TypeScript, bundled with esbuild so `web-tree-sitter` and the `.wasm` ship in the `.vsix`)
  - `test`
  - `check-examples` (compile `examples/*.meta.ml` with `metaocamlc`)
  - `package` (`vsce package`)
  - `run` (dev host)
- Re-parse the whole buffer on each change (cached by document version). Incremental parsing is left until files are big enough to need it.

## 6. Testing
- Grammar: `tree-sitter test` on the corpus.
- Analysis: unit tests (Node, no VS Code) that run the stage and CSP analysis on `examples/` and compare against expected per-token stage and CSP annotations, for example the `text^stage` rendering the spike used.
- Examples: every file in `examples/` must compile with `metaocamlc` (ground truth that the test inputs are real MetaOCaml).
- Manual: a checklist in the dev host covering perspectives 0–2, follow cursor, per-buffer independence, the status item hiding on non-MetaOCaml files, and One Monokai.

## 7. Left to the builder
- The exact quick-pick layout, command titles and key bindings.
- How CSP resolution is structured (own walker or `locals.scm`), within §5.5's rules.
- esbuild configuration, the test runner, and whether upstream is a submodule or a Makefile clone.
- Checking whether the `configurationDefaults` language override works (§5.4), and the fallback if not.

## 8. Open, not blocking
- dune's handling of `.meta.ml` module names.
- A grammar-only multi-dot suffix such as `.meta.ocaml` was rejected, because the compiler needs `.ml`.
