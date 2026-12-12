# MetaOCaml Stage-O-Vision
### Amaze your friends!

A VS Code extension for syntax highlighting MetaOCaml files (`.meta.ml`). Color code by its stage relative to your cursor to suffer your meta language meta programs from all new **Stage Perspectives**!

* **Today's quasi-quotes will be tomorrow's programs**
* How did that variable get here? Ask me yesterday **Yesterday's programs are today's macros**
* **CSP? See SP!!** -- cross stage persistent variables have been lovingly underlined. In the present they appear normal, but wait- what's that? Oh! Oh my!! It appears that in the future they have become... as constants!
* Oh, and enough of that wibbly wobbly timey wimey nonsense! [Stage errors]


## Buttons and Dials
[keybinds]

Change the perspective from the status bar item, the Command Palette (`MetaOCaml: Stage perspective …`) or Ctrl+Alt+Up / Ctrl+Alt+Down. "Follow cursor" sets it to the stage under the cursor; a delimiter counts as its inner stage. The setting `metaocaml.stage.default` (Settings → Extensions → MetaOCaml Stage-O-Vision) picks the state of newly opened buffers: Off, Manual (stage 0) or Follow cursor (the default).

## No thanks, just the regular for me please.
For those luddites with only the most austerely vanilla tastes, Stage-O-Vision's **Stage Perspectives** may be disabled to leave behind regular syntax highlighting for MetaOCaml.

## Build if you must, run if you can
- `make test`: grammar corpus, type check, unit and golden tests, and a `metaocamlc` check that `examples/` compile and `examples/invalid/` are rejected.
- `make build`, `make package` (`.vsix`), `make demo` (development window on `examples/`).
- Manual checks: `docs/manual-checklist.md`. Design: `docs/superpowers/specs/`.

## Notes
- Stage colors are semantic tokens (`stageLater`, `stageEarlier`, `stageSplice`), mapped to theme scopes; CSP uses at their own stage are standard `variable` tokens with the `readonly` and `crossStage` modifiers, so they take the theme's constant color (target them alone with `*.crossStage`); restyle them with `editor.semanticTokenColorCustomizations`. The extension turns `editor.semanticHighlighting.enabled` on for MetaOCaml files
- Code at stage N: normal colors. Later stages: the theme's string color, in italics. Earlier stages: the comment color (setting `metaocaml.stage.earlierStyle`).
- Staging delimiters around stage-N code (a quote whose body is N, an escape whose operand is N) fade like earlier code, so the stage-N code reads as standalone. Delimiters inside stage-N code keep normal colors.
- **Splices into stage N** (`.~e` at stage N): the earlier-stage code is shown bold in the theme's macro color (semantic token `stageSplice`, a subtype of `macro`, falling back to the `entity.name.function.preprocessor` scope; restyle it with `editor.semanticTokenColorCustomizations`). Stage-N code built inside the splice, such as the `+ 1` in `.~(.< .~a + 1 >.)`, keeps its normal look; the quote around it takes the splice style. Comments inside a splice keep their comment color.
- Cross-stage persistent (CSP) variables used at stage N get the theme's `variable.readonly` color and a dotted underline. User-defined operators count too (`( +++ )`, used as `(+++)`, `a +++ b` or `!!a`); binding operators (`let*`) and indexing operators (`.%()`) are not resolved.
- CSP variables seen from the stage they are bound at, or with the perspective off, get a dotted underline and italics (`metaocaml.csp.bindingStageStyle`). The italics match the later-stage code around them: the variable's value goes into the generated code.
- Errors: an escape outside any quote, and a variable used at a lower stage than it is bound at.
- Objects: method parameters and `self` count as ordinary binders. Class parameters, class-level `let`s and `val`s hide outer names of the same name but are never marked, since MetaOCaml (N153) rejects instance variables inside quotes.
