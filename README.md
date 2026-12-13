# MetaOCaml Stage-O-Vision
*"Today is the shadow of tomorrow. Today is the present future of yesterday." — Quasimoto*

A VS Code extension for syntax highlighting MetaOCaml files (`.meta.ml`). Color code by its stage relative to your cursor to suffer your meta language meta programs from all new **Stage Perspectives**!
> **NOTE**: This project is a concept demo. So, although it would be nice if it helps you write, debug, or understand some piece of MetaOCaml code, please understand this project is limited in the quality assurances and scope it can offer

![](https://raw.githubusercontent.com/SturgeonInc/metaocaml-stageovision/master/media/demo.gif)

By default, the stage perspective is set based on the expression under your cursor. You can also set the perspective from the status bar item, the Command Palette (`MetaOCaml: Stage perspective …`), or `Ctrl+Alt+Up` / `Ctrl+Alt+Down`.

### CSP? *See* SP!!
Cross stage persistent variables have a whole wardrobe of outfits for the occasion(s)

![](https://raw.githubusercontent.com/SturgeonInc/metaocaml-stageovision/master/media/csp.gif)

### Enough of that wibbly wobbly timey wimey nonsense!
![](https://raw.githubusercontent.com/SturgeonInc/metaocaml-stageovision/master/media/error.gif)

### "No thanks, just the regular for me, please."
For those with only the most austerely vanilla tastes, Stage-O-Vision's **Stage Perspectives** may be disabled to leave behind regular syntax highlighting for MetaOCaml.
![](https://raw.githubusercontent.com/SturgeonInc/metaocaml-stageovision/master/media/no-sov.png)


## Building, Installing

Requires `make`, the `tree-sitter` CLI, `node`, and `npm`.

Clone directory, Run `make`, right click on generated `.vsix` file, and select Install.

Alternatively, try `make demo` to check out the extension without installing it. It'll open a VSCode extension developer window on the example dir.

## Additional Notes
- This extension only offers syntax highlighting and a few error diagnostics for mismatched variable bind/use-times and quote/splice levels. There's no LSP server here
- This extension depends heavily on semantic syntax highlighting, so make sure your VSCode theme supports it
- I've tried to keep it so that bold is reserved for "incoming from the past", and italics for "sending to the future." But I recognize this may conflict with your theme's use of bold or italics, unfortunately
- To avoid conflicting with normal OCaml extensions, this extension only claims `.meta.ml` files, if you want it to activate on other files you'll have to manually enable/change it
- There's highlighting for Codelib functions like `run` and `genlet`, but it's purely syntactic
- You can turn on bracket colorization for the `.<` and `>.` quasi-quotation marks by adding them to `colorizedBracketPairs` in `language-configuration.json` and then building + force-reinstalling. This is off by default because when combined with the rest of the highlighting offered by this extension I felt that it actually made things *less* clear, as it overrides other highlighting rules

## AI Disclosure
This project made *heavy* use of generative AI