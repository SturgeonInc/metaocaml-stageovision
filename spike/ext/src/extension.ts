// SPIKE (throwaway): stage-perspective highlighting for MetaOCaml.
// Parse with the tree-sitter-metaocaml WASM grammar, compute each leaf's stage
// (enclosing quotes minus escapes), and emit semantic tokens relative to the
// current perspective N:  stage > N -> `string`,  stage < N -> `comment`,
// stage == N -> no token (TextMate/OCaml colors show through).
import * as path from 'path';
import * as vscode from 'vscode';
import { Parser, Language, Node } from 'web-tree-sitter';

const LEGEND = new vscode.SemanticTokensLegend(['string', 'comment'], []);
const T_STRING = 0;
const T_COMMENT = 1;

interface Leaf { sl: number; sc: number; el: number; ec: number; stage: number; text: string }

let parser: Parser | undefined;
let perspective: number | undefined = undefined; // undefined = mode off
let follow = false;
const leafCache = new Map<string, { version: number; leaves: Leaf[] }>();
const changed = new vscode.EventEmitter<void>();
let status: vscode.StatusBarItem;
const out = vscode.window.createOutputChannel('MetaOCaml stage spike');

function isOurs(doc: vscode.TextDocument): boolean {
  return doc.languageId === 'ocaml' || doc.languageId === 'metaocaml';
}

// Walk the tree, assigning a stage to every leaf token.
function collectLeaves(root: Node): Leaf[] {
  const leaves: Leaf[] = [];
  const visit = (n: Node, stage: number) => {
    if (n.childCount === 0) {
      if (n.type === 'comment') return; // keep comments in their own color
      leaves.push({
        sl: n.startPosition.row, sc: n.startPosition.column,
        el: n.endPosition.row, ec: n.endPosition.column, stage, text: n.text,
      });
      return;
    }
    if (n.type === 'quote_expression') {
      const body = n.childForFieldName('body');
      for (const c of n.children) visit(c!, c!.equals(body!) ? stage + 1 : stage);
      return;
    }
    if (n.type === 'escape_expression') {
      const e = n.childForFieldName('expression');
      for (const c of n.children) visit(c!, c!.equals(e!) ? stage - 1 : stage);
      return;
    }
    for (const c of n.children) visit(c!, stage);
  };
  visit(root, 0);
  return leaves;
}

function leavesFor(doc: vscode.TextDocument): Leaf[] {
  const key = doc.uri.toString();
  const hit = leafCache.get(key);
  if (hit && hit.version === doc.version) return hit.leaves;
  const t0 = Date.now();
  const tree = parser!.parse(doc.getText());
  if (!tree) return [];
  const leaves = collectLeaves(tree.rootNode);
  if (tree.rootNode.hasError) out.appendLine(`${doc.fileName}: parse has ERROR nodes`);
  tree.delete();
  out.appendLine(`${path.basename(doc.fileName)} v${doc.version}: parsed ${leaves.length} leaves in ${Date.now() - t0} ms`);
  leafCache.set(key, { version: doc.version, leaves });
  return leaves;
}

const provider: vscode.DocumentSemanticTokensProvider = {
  onDidChangeSemanticTokens: changed.event,
  provideDocumentSemanticTokens(doc) {
    out.appendLine(`provide tokens: ${path.basename(doc.fileName)} [${doc.languageId}] perspective=${perspective}`);
    const b = new vscode.SemanticTokensBuilder(LEGEND);
    if (perspective === undefined || !parser) return b.build();
    const N = perspective;
    for (const l of leavesFor(doc)) {
      if (l.stage === N) continue;
      const type = l.stage > N ? T_STRING : T_COMMENT;
      // Tokens cannot span lines: split multi-line leaves.
      for (let line = l.sl; line <= l.el; line++) {
        const start = line === l.sl ? l.sc : 0;
        const end = line === l.el ? l.ec : doc.lineAt(line).text.length;
        if (end > start) b.push(line, start, end - start, type, 0);
      }
    }
    return b.build();
  },
};

function stageAt(doc: vscode.TextDocument, pos: vscode.Position): number | undefined {
  let best: Leaf | undefined;
  for (const l of leavesFor(doc)) {
    const afterStart = l.sl < pos.line || (l.sl === pos.line && l.sc <= pos.character);
    if (!afterStart) break;
    best = l; // last leaf starting at or before the cursor
  }
  return best?.stage;
}

function refresh() {
  if (perspective === undefined) status.text = '$(layers) Stage: off';
  else status.text = `$(layers) Stage ${perspective}${follow ? ' (follow)' : ''}`;
  changed.fire();
}

function setPerspective(n: number | undefined) {
  if (n === perspective) return;
  perspective = n;
  refresh();
}

export async function activate(ctx: vscode.ExtensionContext) {
  const tsDir = path.join(ctx.extensionPath, 'node_modules', 'web-tree-sitter');
  await Parser.init({ locateFile: (name: string) => path.join(tsDir, name) });
  const lang = await Language.load(path.join(ctx.extensionPath, 'tree-sitter-metaocaml.wasm'));
  parser = new Parser();
  parser.setLanguage(lang);
  out.appendLine('tree-sitter-metaocaml loaded');

  status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 100);
  status.command = 'metaocamlStage.up';
  status.show();
  refresh();

  ctx.subscriptions.push(
    vscode.languages.registerDocumentSemanticTokensProvider(
      [{ language: 'ocaml' }, { language: 'metaocaml' }], provider, LEGEND),
    vscode.commands.registerCommand('metaocamlStage.up', () => setPerspective((perspective ?? -1) + 1)),
    vscode.commands.registerCommand('metaocamlStage.down', () =>
      setPerspective(perspective === undefined ? undefined : Math.max(0, perspective - 1))),
    vscode.commands.registerCommand('metaocamlStage.off', () => { follow = false; setPerspective(undefined); }),
    vscode.commands.registerCommand('metaocamlStage.followCursor', () => {
      follow = !follow;
      if (follow && perspective === undefined) perspective = 0;
      refresh();
    }),
    vscode.window.onDidChangeTextEditorSelection(e => {
      if (!follow || !isOurs(e.textEditor.document)) return;
      const s = stageAt(e.textEditor.document, e.selections[0].active);
      if (s !== undefined) setPerspective(s);
    }),
    vscode.workspace.onDidCloseTextDocument(d => leafCache.delete(d.uri.toString())),
    status, out, changed,
  );
}

export function deactivate() {}
