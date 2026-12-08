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

test: test-grammar test-ts check-examples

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

# --- Extension bundle, package, dev host ---
# The bundle is .cjs because package.json says "type": "module" (for the tests).
# web-tree-sitter is aliased to its CJS build: its ESM build needs import.meta.url.
ESBUILD := npx esbuild --bundle --platform=node --format=cjs --log-level=warning \
  --alias:web-tree-sitter=./node_modules/web-tree-sitter/web-tree-sitter.cjs
.PHONY: build package run
build: node_modules $(WASM)
	npx tsc -p .
	mkdir -p dist _build
	$(ESBUILD) src/extension.ts --external:vscode --outfile=dist/extension.cjs --sourcemap
	cp $(WASM) node_modules/web-tree-sitter/web-tree-sitter.wasm dist/
	$(ESBUILD) test/bundle-smoke.ts --outfile=_build/bundle-smoke.cjs
	node _build/bundle-smoke.cjs dist

package: build
	npx vsce package --skip-license --allow-missing-repository

run: build
	code --extensionDevelopmentPath=$(CURDIR) $(CURDIR)/examples

# --- Examples are real MetaOCaml; invalid fixtures must be rejected ---
.PHONY: check-examples
check-examples:
	@mkdir -p _build/examples _build/invalid
	@set -e; for f in examples/*.meta.ml; do \
	  cp $$f _build/examples/; \
	  (cd _build/examples && metaocamlc -c $$(basename $$f)) || { echo "FAIL: $$f does not compile"; exit 1; }; \
	  echo "ok: $$f compiles"; \
	done
	@set -e; for f in test/fixtures/invalid/*.meta.ml; do \
	  cp $$f _build/invalid/; \
	  if (cd _build/invalid && metaocamlc -c $$(basename $$f) 2>/dev/null); then echo "FAIL: $$f compiled"; exit 1; fi; \
	  echo "ok: $$f rejected"; \
	done
