# SPIKE build: grammar -> parser.c -> wasm -> extension
GRAMMAR := grammar
EXT     := ext
WASM    := $(GRAMMAR)/tree-sitter-metaocaml.wasm

.PHONY: all parse run clean
all: $(EXT)/tree-sitter-metaocaml.wasm $(EXT)/out/extension.js

$(GRAMMAR)/src/parser.c: $(GRAMMAR)/grammar.js
	cd $(GRAMMAR) && tree-sitter generate

$(WASM): $(GRAMMAR)/src/parser.c $(GRAMMAR)/src/scanner.c
	cd $(GRAMMAR) && tree-sitter build --wasm -o tree-sitter-metaocaml.wasm .

$(EXT)/tree-sitter-metaocaml.wasm: $(WASM)
	cp $< $@

$(EXT)/out/extension.js: $(EXT)/src/extension.ts $(EXT)/node_modules
	cd $(EXT) && npx tsc -p .

$(EXT)/node_modules: $(EXT)/package.json
	cd $(EXT) && npm install && touch node_modules

parse: $(GRAMMAR)/src/parser.c
	cd $(GRAMMAR) && for f in ../examples/*.ml; do tree-sitter parse -q $$f && echo "$$f: clean"; done

run: all
	code --extensionDevelopmentPath=$(CURDIR)/$(EXT) $(CURDIR)/examples

clean:
	rm -rf $(EXT)/out $(EXT)/tree-sitter-metaocaml.wasm $(WASM)
