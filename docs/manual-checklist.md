# Manual checklist: MetaOCaml Stage-O-Vision

*Written by Claude, 2026-12-08. Run `make run`: it builds and opens a VS Code development window on `examples/`. Theme: One Monokai, with no user setting for `editor.semanticHighlighting.enabled`.*

1. **Base colors.** Open `power.meta.ml`. The status bar's language mode says MetaOCaml. Code has OCaml-like colors, and `.<`, `>.` and `.~` are colored as operators.
2. **Semantic highlighting is forced on.** Click the status item `Stage-O-Vision: off` and choose Stage 0. The quote bodies take the theme's string color. If nothing changes, the `[metaocaml]` configuration default is not taking effect: tell Claude, and a fallback prompt will be added.
3. **Perspectives.** In `nested.meta.ml`, step through stages 0, 1 and 2 (status item, or **MetaOCaml: Stage perspective up/down** in the Command Palette). At each stage: code at that stage has normal colors, later stages have the string color, earlier stages the comment color. Compare with `test/golden/nested.txt`.
4. **CSP.** In `csp.meta.ml` at Stage 1, `f`, `n`, `square` and `g` in `.< f n + square 2 + M.g 0 >.` have the constant color; `List.map` and `succ` do not. At Stage 0 those four names have normal colors with a dotted underline.
5. **Follow cursor.** Choose **Follow cursor** in the status item's menu. Moving the cursor into and out of a quote switches the stage, and the status item shows `(follow)`. Whitespace inside a quote counts as inside.
6. **Per buffer.** With two `.meta.ml` tabs open, set different stages; switching tabs keeps each one's stage. Close a tab and reopen it: it starts at `off`.
7. **Only MetaOCaml.** On a non-MetaOCaml file (e.g. `README` or a `.ml` file), the status item disappears and the MetaOCaml commands are not in the Command Palette.
8. **Diagnostics.** Open `test/fixtures/invalid/escape_outside.meta.ml` and `stage_error.meta.ml`. Each shows one error squiggle: "escape outside a quote" and "`x` is bound at stage 1 but used at stage 0".
9. **Settings apply live.** Change `metaocaml.stage.earlierStyle` to `plain` (earlier stages turn to the plain foreground color) and `metaocaml.csp.bindingStageStyle` to `italic` and then `none`, without reloading.
10. **Keys.** Ctrl+Alt+Up and Ctrl+Alt+Down step the stage in a MetaOCaml editor. In **Preferences: Open Keyboard Shortcuts**, search `ctrl+alt+up` and check that nothing else claims it in editors.
