# MetaOCaml Stage-O-Vision

*Written by Claude, 2026-12-08.*

A VS Code extension for BER MetaOCaml files (`.meta.ml`): OCaml-like highlighting, plus a per-buffer **stage perspective** that colors code by its stage relative to a chosen stage N.

## What you see at stage N
- Code at stage N: normal colors. Later stages: the theme's string color, in italics. Earlier stages: the comment color (setting `metaocaml.stage.earlierStyle`).
- Staging delimiters around stage-N code (a quote whose body is N, an escape whose operand is N) fade like earlier code, so the stage-N code reads as standalone. Delimiters inside stage-N code keep normal colors.
- **Splices into stage N** (`.~e` at stage N): the earlier-stage code is shown bold in the theme's macro color (semantic token `stageSplice`, a subtype of `macro`, falling back to the `entity.name.function.preprocessor` scope; restyle it with `editor.semanticTokenColorCustomizations`). Stage-N code built inside the splice, such as the `+ 1` in `.~(.< .~a + 1 >.)`, keeps its normal look; the quote around it takes the splice style. Comments inside a splice keep their comment color.
- Cross-stage persistent (CSP) variables used at stage N get the theme's `variable.readonly` color and a dotted underline. User-defined operators count too (`( +++ )`, used as `(+++)`, `a +++ b` or `!!a`); binding operators (`let*`) and indexing operators (`.%()`) are not resolved.
- CSP variables seen from the stage they are bound at, or with the perspective off, get a dotted underline and italics (`metaocaml.csp.bindingStageStyle`). The italics match the later-stage code around them: the variable's value goes into the generated code.
- Errors: an escape outside any quote, and a variable used at a lower stage than it is bound at.
- Objects: method parameters and `self` count as ordinary binders. Class parameters, class-level `let`s and `val`s hide outer names of the same name but are never marked, since MetaOCaml (N153) rejects instance variables inside quotes.

Change the perspective from the status bar item, the Command Palette (`MetaOCaml: Stage perspective …`) or Ctrl+Alt+Up / Ctrl+Alt+Down. "Follow cursor" (on by default, `metaocaml.stage.followCursor`) sets it to the stage under the cursor; a delimiter counts as its inner stage.

## Build and run
- `make test`: grammar corpus, type check, unit and golden tests, and a `metaocamlc` check that `examples/` compile and `examples/invalid/` are rejected.
- `make build`, `make package` (`.vsix`), `make run` (development window on `examples/`).
- Manual checks: `docs/manual-checklist.md`. Design: `docs/superpowers/specs/`.

## Notes
- **Bracket pair colorization is off for MetaOCaml** (`"colorizedBracketPairs": []` in `language-configuration.json`). Bracket colors are decorations, which paint over semantic-token colors, so with it on, parentheses and `.<`/`>.` kept their rainbow colors instead of their stage colors (for example, a yellow `()` at stage 1). Emptying the list fixes it (confirmed by the user, 2026-12-08); the cost is no rainbow brackets in MetaOCaml files.
- Stage colors are semantic tokens (`stageLater`, `stageEarlier`, `stageSplice`), mapped to theme scopes; CSP uses at their own stage are standard `variable` tokens with the `readonly` and `crossStage` modifiers, so they take the theme's constant color (target them alone with `*.crossStage`); restyle them with `editor.semanticTokenColorCustomizations`. The extension turns `editor.semanticHighlighting.enabled` on for MetaOCaml files.
