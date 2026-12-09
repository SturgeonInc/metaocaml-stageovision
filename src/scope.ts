// Lexical name resolution with stages (spec §5.5). Only occurrences that resolve to a
// binder in this file are reported; names from other compilation units stay unresolved.
import type { Node } from 'web-tree-sitter';
import { childStage, comparePos, spanOf } from './stages.ts';
import type { Span } from './stages.ts';

export interface Resolution extends Span { name: string; stage: number; binderStage: number; binder: Span }

/**
 * `opaque`: the name shadows outer binders but its uses are not reported. Used for
 * instance variables (`val`, and class parameters and class-level `let`s, which the
 * object sees as instance variables): N153 rejects them inside brackets, so they are
 * neither CSP nor ordinary stage errors.
 */
interface Binder { stage: number; span: Span; opaque?: true }
type Members = Map<string, Binder>;
interface Env { vars: Members; mods: Map<string, Members>; parent: Env | undefined }

const extend = (parent: Env | undefined, vars: Members = new Map(), mods = new Map<string, Members>()): Env =>
  ({ vars, mods, parent });

function lookupVar(env: Env | undefined, name: string): Binder | undefined {
  for (let e = env; e; e = e.parent) { const b = e.vars.get(name); if (b) return b; }
  return undefined;
}
function lookupMod(env: Env | undefined, name: string): Members | undefined {
  for (let e = env; e; e = e.parent) { const m = e.mods.get(name); if (m) return m; }
  return undefined;
}

/** A same-file module named by a one-segment module path, if any. */
function sameFileModule(path: Node | null, env: Env): Members | undefined {
  if (!path || path.type !== 'module_path' || path.namedChildCount !== 1) return undefined;
  const name = path.namedChild(0);
  return name?.type === 'module_name' ? lookupMod(env, name.text) : undefined;
}

const named = (n: Node) => n.namedChildren.filter((c): c is Node => c !== null);
/** The operator inside `( +++ )`: operators are bound and looked up by their own text, without the parentheses. */
const operatorIn = (n: Node | undefined) => (n?.type === 'parenthesized_operator' ? named(n)[0] : undefined);

export function resolveNames(root: Node): Resolution[] {
  const out: Resolution[] = [];

  const occurrence = (nameNode: Node, binder: Binder | undefined, stage: number) => {
    if (binder && !binder.opaque) out.push({ ...spanOf(nameNode), name: nameNode.text, stage, binderStage: binder.stage, binder: binder.span });
  };

  /** Binders introduced by a pattern (value_pattern anywhere below it). */
  const patternBinders = (pat: Node | null, stage: number, into: Members = new Map(), opaque = false): Members => {
    if (!pat) return into;
    const bind = (name: Node) => into.set(name.text, { stage, span: spanOf(name), ...(opaque && { opaque: true as const }) });
    if (pat.type === 'value_pattern' || pat.type === 'value_name' || pat.type === 'instance_variable_name') {
      bind(pat);
      return into;
    }
    const op = operatorIn(pat);
    if (op) { bind(op); return into; }
    if (pat.type === 'field_pattern' && !pat.childForFieldName('pattern')) {
      // A punned field { x } (or { M.x }) binds x.
      const field = named(pat).find(c => c.type === 'field_path');
      const name = field && named(field).filter(c => c.type === 'field_name').at(-1);
      if (name) bind(name);
      return into;
    }
    for (const c of named(pat)) patternBinders(c, stage, into, opaque);
    return into;
  };

  /**
   * Walks the parameters and body of a let_binding, or of anything shaped like one
   * (fun_expression, method_definition, class_binding, class_function); parameters
   * scope over later ones.
   */
  const walkBinding = (b: Node, env: Env, stage: number, opaque = false) => {
    for (const c of named(b)) {
      if (c.type !== 'parameter') continue;
      const dflt = c.childForFieldName('default');
      if (dflt) walk(dflt, env, stage);
      env = extend(env, patternBinders(c.childForFieldName('pattern'), stage, new Map(), opaque));
    }
    const body = b.childForFieldName('body');
    if (body) walk(body, env, stage);
  };

  /** Walks a value_definition and returns the scope after it. */
  const bindDefinition = (def: Node, env: Env, stage: number, opaque = false): Env => {
    const isRec = def.children.some(c => c?.type === 'rec');
    const bindings = named(def).filter(c => c.type === 'let_binding');
    const vars: Members = new Map();
    for (const b of bindings) patternBinders(b.childForFieldName('pattern'), stage, vars, opaque);
    const after = extend(env, vars);
    for (const b of bindings) walkBinding(b, isRec ? after : env, stage);
    return after;
  };

  /** Walks structure items in order; returns the members this level defines. */
  const walkItems = (n: Node, env: Env, stage: number): Members => {
    const members: Members = new Map();
    for (const item of named(n)) {
      if (item.type === 'value_definition') {
        env = bindDefinition(item, env, stage);
        for (const [k, v] of env.vars) members.set(k, v);
      } else if (item.type === 'module_definition') {
        const mods = new Map<string, Members>();
        for (const mb of named(item).filter(c => c.type === 'module_binding')) {
          const name = named(mb).find(c => c.type === 'module_name');
          const body = mb.childForFieldName('body');
          let table: Members | undefined;
          if (body?.type === 'structure') table = walkItems(body, env, stage);
          else if (body) { table = sameFileModule(body, env); walk(body, env, stage); }
          if (name && table) mods.set(name.text, table);
        }
        env = extend(env, new Map(), mods);
      } else if (item.type === 'open_module' || item.type === 'include_module') {
        const table = sameFileModule(item.childForFieldName('module'), env);
        if (table) {
          env = extend(env, new Map(table));
          if (item.type === 'include_module') for (const [k, v] of table) members.set(k, v);
        }
      } else {
        walk(item, env, stage);
      }
    }
    return members;
  };

  const walk = (n: Node, env: Env, stage: number): void => {
    switch (n.type) {
      case 'ERROR':
      case 'comment':
        return;
      case 'compilation_unit':
      case 'structure':
        walkItems(n, extend(env), stage);
        return;
      case 'value_path': {
        const name = named(n).find(c => c.type === 'value_name')
          ?? operatorIn(named(n).find(c => c.type === 'parenthesized_operator'));
        if (!name) return;
        const path = named(n).find(c => c.type === 'module_path') ?? null;
        if (!path) occurrence(name, lookupVar(env, name.text), stage);
        else occurrence(name, sameFileModule(path, env)?.get(name.text), stage);
        return;
      }
      case 'infix_expression':
      case 'prefix_expression': {
        // `a +++ b`, `!!a`: the operator is a use; built-in ones stay unresolved. Then walk the operands.
        const op = n.childForFieldName('operator');
        if (op) occurrence(op, lookupVar(env, op.text), stage);
        break;
      }
      case 'labeled_argument': {
        const expr = n.childForFieldName('expression');
        if (expr) { walk(expr, env, stage); return; }
        const label = named(n).find(c => c.type === 'label_name');
        if (label) occurrence(label, lookupVar(env, label.text), stage); // ~x means ~x:x
        return;
      }
      case 'let_expression':
      case 'let_class_expression': {
        // In a class expression, the object sees a `let` as an instance variable.
        const opaque = n.type === 'let_class_expression';
        let inner = env;
        for (const c of named(n)) if (c.type === 'value_definition') inner = bindDefinition(c, inner, stage, opaque);
        const body = n.childForFieldName('body');
        if (body) walk(body, inner, stage);
        return;
      }
      case 'fun_expression':
      case 'method_definition':
        walkBinding(n, env, stage);
        return;
      case 'class_binding':
      case 'class_function':
        // Class parameters: the object sees them as instance variables.
        walkBinding(n, env, stage, true);
        return;
      case 'object_expression': {
        // `self` and every `val` scope over the methods; a `val`'s own body sees neither.
        const self = n.childForFieldName('self');
        const fields = named(n).filter(c => c.id !== self?.id);
        const vals = fields.filter(c => c.type === 'instance_variable_definition');
        const inner = extend(env, patternBinders(self, stage));
        for (const v of vals) patternBinders(named(v).find(c => c.type === 'instance_variable_name') ?? null, stage, inner.vars, true);
        for (const c of fields) walk(c, vals.includes(c) ? env : inner, stage);
        return;
      }
      case 'match_case': {
        const inner = extend(env, patternBinders(n.childForFieldName('pattern'), stage));
        for (const c of named(n)) if (c.type === 'guard') walk(c, inner, stage);
        const body = n.childForFieldName('body');
        if (body) walk(body, inner, stage);
        return;
      }
      case 'for_expression': {
        for (const f of ['from', 'to']) { const e = n.childForFieldName(f); if (e) walk(e, env, stage); }
        const inner = extend(env, patternBinders(n.childForFieldName('name'), stage));
        for (const c of named(n)) if (c.type === 'do_clause') walk(c, inner, stage);
        return;
      }
      case 'let_open_expression': {
        const open = named(n).find(c => c.type === 'open_module');
        const table = sameFileModule(open?.childForFieldName('module') ?? null, env);
        const body = n.childForFieldName('body');
        if (body) walk(body, table ? extend(env, new Map(table)) : env, stage);
        return;
      }
      case 'local_open_expression': {
        const table = sameFileModule(named(n).find(c => c.type === 'module_path') ?? null, env);
        const inner = table ? extend(env, new Map(table)) : env;
        for (const c of named(n)) if (c.type !== 'module_path') walk(c, inner, stage);
        return;
      }
    }
    for (const c of n.children) if (c) walk(c, env, childStage(n, c, stage));
  };

  walk(root, extend(undefined), 0);
  return out.sort((a, b) => comparePos(a.start, b.start));
}
