/// <reference types="tree-sitter-cli/dsl" />
// MetaOCaml = tree-sitter-ocaml + brackets .< e >. and escapes .~e   (SPIKE)
const OCaml = require('./upstream/grammars/ocaml/grammar.js');

module.exports = grammar(OCaml, {
  name: 'metaocaml',

  rules: {
    _simple_expression: ($, previous) => choice(
      previous,
      $.quote_expression,
      $.escape_expression,
    ),

    // .< e >.   — e is one stage higher than the context
    quote_expression: $ => seq(
      '.<',
      field('body', $._sequence_expression),
      token(prec(10, '>.')),
    ),

    // .~e   — e is one stage lower; binds like a prefix operator
    escape_expression: $ => prec('prefix', seq(
      '.~',
      field('expression', $._simple_expression),
    )),
  },
});
