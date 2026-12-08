# MetaOCaml Stage-O-Vision: build and test entry points.
GRAMMAR  := grammar
UPSTREAM := $(GRAMMAR)/upstream
UPSTREAM_TAG := v0.24.2
WASM     := $(GRAMMAR)/tree-sitter-metaocaml.wasm

.PHONY: grammar test test-grammar clean

grammar: $(WASM)

$(UPSTREAM):
	git clone --quiet --depth 1 --branch $(UPSTREAM_TAG) https://github.com/tree-sitter/tree-sitter-ocaml $@

# Upstream's external scanner, with its symbols renamed for the new grammar name
# and its header include rewritten to resolve from grammar/src/.
$(GRAMMAR)/src/scanner.c: | $(UPSTREAM)
	mkdir -p $(dir $@)
	sed -e 's/tree_sitter_ocaml_/tree_sitter_metaocaml_/g' \
	    -e 's|"../../../common/scanner.h"|"../upstream/common/scanner.h"|' \
	    $(UPSTREAM)/grammars/ocaml/src/scanner.c > $@

$(GRAMMAR)/src/parser.c: $(GRAMMAR)/grammar.js | $(UPSTREAM)
	cd $(GRAMMAR) && tree-sitter generate

$(WASM): $(GRAMMAR)/src/parser.c $(GRAMMAR)/src/scanner.c
	cd $(GRAMMAR) && tree-sitter build --wasm -o tree-sitter-metaocaml.wasm .

test: test-grammar test-ts

test-grammar: $(GRAMMAR)/src/parser.c $(GRAMMAR)/src/scanner.c
	cd $(GRAMMAR) && tree-sitter test

clean:
	rm -rf $(GRAMMAR)/src $(WASM) dist _build

# --- TypeScript ---
node_modules: package.json
	npm install && touch node_modules

.PHONY: test-ts
test-ts: node_modules $(WASM)
	npx tsc -p .
	node --test test/
