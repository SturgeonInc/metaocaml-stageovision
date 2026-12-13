// VS Code wiring only: the logic lives in the pure modules next to this file.
import path from 'node:path';
import * as vscode from 'vscode';
import type { Parser } from 'web-tree-sitter';
import { createParser } from './parser.ts';
import { analyzeText } from './analysis.ts';
import type { Analysis } from './analysis.ts';
import { computeOverlay, TOKEN_MODIFIERS, TOKEN_TYPES } from './overlay.ts';
import type { Overlay, TokenType } from './overlay.ts';
import { stageAt } from './stages.ts';
import type { Span } from './stages.ts';
import { clampStage, PerspectiveStore, type StageMode, statusText, stepDown, stepUp } from './state.ts';

const LANG = 'metaocaml';
const LEGEND = new vscode.SemanticTokensLegend([...TOKEN_TYPES], [...TOKEN_MODIFIERS]);

const isOurs = (doc: vscode.TextDocument) => doc.languageId === LANG;
const config = () => vscode.workspace.getConfiguration('metaocaml');
const toRange = (s: Span) => new vscode.Range(s.start.line, s.start.character, s.end.line, s.end.character);

export async function activate(ctx: vscode.ExtensionContext): Promise<void> {
  const dist = path.join(ctx.extensionPath, 'dist');
  let parser: Parser | undefined;
  const cache = new Map<string, { version: number; analysis: Analysis }>();
  const store = new PerspectiveStore(() => config().get<StageMode>('stage.default', 'followCursor'));
  const tokensChanged = new vscode.EventEmitter<void>();
  const diagnostics = vscode.languages.createDiagnosticCollection(LANG);
  const status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 100);
  status.command = 'metaocaml.stage.pick';
  status.tooltip = 'MetaOCaml stage perspective: click to choose';

  const plainDeco = vscode.window.createTextEditorDecorationType({ color: new vscode.ThemeColor('editor.foreground') });
  // A CSP value received from an earlier stage is bold, like spliced code; its color comes from
  // the `variable` + `readonly` semantic token. Only values sent on are underlined (markDeco).
  const useDeco = vscode.window.createTextEditorDecorationType({ fontWeight: 'bold' });
  // Later-stage code (the string-colored stageLater tokens) is also italic: semantic token
  // scopes give it a color only, so the font style comes from a decoration.
  const laterDeco = vscode.window.createTextEditorDecorationType({ fontStyle: 'italic' });
  // Splice color comes from the stageSplice semantic token (macro); only the weight is a decoration.
  const spliceDeco = vscode.window.createTextEditorDecorationType({ fontWeight: 'bold' });
  // With metaocaml.stage.boldQuote, the .< >. of a quote at the perspective stage (string-colored
  // stageQuote tokens) are bold, to tell them apart from the brackets of quotes nested inside.
  const quoteDeco = vscode.window.createTextEditorDecorationType({ fontWeight: 'bold' });
  let markDeco = createMarkDecoration();
  function createMarkDecoration(): vscode.TextEditorDecorationType {
    // A CSP use whose value is sent on sits in later-stage code, which is italic too.
    switch (config().get<string>('csp.bindingStageStyle', 'dottedUnderlineItalic')) {
      case 'dottedUnderline': return vscode.window.createTextEditorDecorationType({ textDecoration: 'underline dotted' });
      case 'italic': return vscode.window.createTextEditorDecorationType({ fontStyle: 'italic' });
      case 'none': return vscode.window.createTextEditorDecorationType({});
      default: return vscode.window.createTextEditorDecorationType({ textDecoration: 'underline dotted', fontStyle: 'italic' });
    }
  }

  function analysisFor(doc: vscode.TextDocument): Analysis | undefined {
    if (!parser) return undefined;
    const key = doc.uri.toString();
    const hit = cache.get(key);
    if (hit && hit.version === doc.version) return hit.analysis;
    const analysis = analyzeText(parser, doc.getText());
    cache.set(key, { version: doc.version, analysis });
    return analysis;
  }

  function overlayFor(doc: vscode.TextDocument): Overlay | undefined {
    const { stage } = store.get(doc.uri.toString());
    const analysis = analysisFor(doc);
    if (!analysis) return undefined;
    const earlierStyle = config().get<'comment' | 'plain'>('stage.earlierStyle', 'comment');
    return computeOverlay(analysis, stage, { earlierStyle }, line => doc.lineAt(line).text.length);
  }

  function paint(editor: vscode.TextEditor): void {
    if (!isOurs(editor.document)) return;
    const o = overlayFor(editor.document);
    editor.setDecorations(plainDeco, o ? o.plain.map(toRange) : []);
    editor.setDecorations(markDeco, o ? o.bindingMarks.map(toRange) : []);
    editor.setDecorations(useDeco, o ? o.useMarks.map(toRange) : []);
    editor.setDecorations(spliceDeco, o ? o.spliceMarks.map(toRange) : []);
    const rangesOf = (type: TokenType) => o ? o.tokens.filter(t => t.type === type)
      .map(t => new vscode.Range(t.line, t.character, t.line, t.character + t.length)) : [];
    editor.setDecorations(laterDeco, rangesOf('stageLater'));
    editor.setDecorations(quoteDeco, config().get<boolean>('stage.boldQuote', false) ? rangesOf('stageQuote') : []);
  }

  function updateStatus(): void {
    const editor = vscode.window.activeTextEditor;
    if (!editor || !isOurs(editor.document)) { status.hide(); return; }
    status.text = `$(layers) ${statusText(store.get(editor.document.uri.toString()))}`;
    status.show();
  }

  function repaint(): void {
    tokensChanged.fire();
    vscode.window.visibleTextEditors.forEach(paint);
    updateStatus();
  }

  function updateDiagnostics(doc: vscode.TextDocument): void {
    const analysis = isOurs(doc) ? analysisFor(doc) : undefined;
    if (!analysis) return;
    diagnostics.set(doc.uri, analysis.diagnostics.map(d => {
      const diag = new vscode.Diagnostic(toRange(d), d.message, vscode.DiagnosticSeverity.Error);
      diag.source = LANG;
      return diag;
    }));
  }

  /** Runs `f` on the active MetaOCaml editor's buffer, then repaints if the state changed. */
  function withActive(f: (uri: string, editor: vscode.TextEditor) => boolean): void {
    const editor = vscode.window.activeTextEditor;
    if (!editor || !isOurs(editor.document)) return;
    if (f(editor.document.uri.toString(), editor)) repaint();
  }

  const cursorStage = (editor: vscode.TextEditor): number => {
    const analysis = analysisFor(editor.document);
    const p = editor.selection.active;
    return analysis ? stageAt(analysis, { line: p.line, character: p.character }) : 0;
  };

  /** Sets following buffers to the stage under the cursor (a new buffer starts with no stage). */
  function syncFollow(editors: readonly vscode.TextEditor[]): boolean {
    let changed = false;
    for (const ed of editors) {
      const uri = ed.document.uri.toString();
      if (isOurs(ed.document) && store.get(uri).follow) changed = store.set(uri, { stage: cursorStage(ed) }) || changed;
    }
    return changed;
  }

  const provider: vscode.DocumentSemanticTokensProvider = {
    onDidChangeSemanticTokens: tokensChanged.event,
    provideDocumentSemanticTokens(doc) {
      const builder = new vscode.SemanticTokensBuilder(LEGEND);
      for (const t of overlayFor(doc)?.tokens ?? []) {
        const mods = (t.modifiers ?? []).reduce((bits, m) => bits | (1 << TOKEN_MODIFIERS.indexOf(m)), 0);
        builder.push(t.line, t.character, t.length, TOKEN_TYPES.indexOf(t.type), mods);
      }
      return builder.build();
    },
  };

  async function pick(): Promise<void> {
    const editor = vscode.window.activeTextEditor;
    if (!editor || !isOurs(editor.document)) return;
    const uri = editor.document.uri.toString();
    const s = store.get(uri);
    const max = analysisFor(editor.document)?.maxStage ?? 0;
    type Item = vscode.QuickPickItem & { stage?: number | undefined; toggle?: true };
    const mark = (on: boolean) => (on ? '$(check) ' : '');
    const items: Item[] = [
      { label: `${mark(s.stage === undefined)}Off`, stage: undefined },
      ...Array.from({ length: max + 1 }, (_, i): Item => ({ label: `${mark(s.stage === i)}Stage ${i}`, stage: i })),
      { label: '', kind: vscode.QuickPickItemKind.Separator },
      { label: `${mark(s.follow)}Follow cursor: ${s.follow ? 'on' : 'off'}`, toggle: true },
    ];
    const choice = await vscode.window.showQuickPick(items, { title: 'Stage-O-Vision perspective' });
    if (!choice) return;
    if (choice.toggle) { await vscode.commands.executeCommand('metaocaml.stage.toggleFollow'); return; }
    if (store.set(uri, { stage: choice.stage, ...(choice.stage === undefined ? { follow: false } : {}) })) repaint();
  }

  ctx.subscriptions.push(
    vscode.languages.registerDocumentSemanticTokensProvider({ language: LANG }, provider, LEGEND),
    vscode.commands.registerCommand('metaocaml.stage.up', () =>
      withActive((uri, editor) => store.set(uri, { stage: stepUp(store.get(uri), analysisFor(editor.document)?.maxStage ?? 0) }))),
    vscode.commands.registerCommand('metaocaml.stage.down', () =>
      withActive(uri => store.set(uri, { stage: stepDown(store.get(uri)) }))),
    vscode.commands.registerCommand('metaocaml.stage.off', () =>
      withActive(uri => store.set(uri, { stage: undefined, follow: false }))),
    vscode.commands.registerCommand('metaocaml.stage.pick', pick),
    vscode.commands.registerCommand('metaocaml.stage.toggleFollow', () =>
      withActive((uri, editor) => {
        const follow = !store.get(uri).follow;
        return store.set(uri, follow ? { follow, stage: cursorStage(editor) } : { follow });
      })),
    vscode.window.onDidChangeTextEditorSelection(e => {
      if (!isOurs(e.textEditor.document) || !store.get(e.textEditor.document.uri.toString()).follow) return;
      if (store.set(e.textEditor.document.uri.toString(), { stage: cursorStage(e.textEditor) })) repaint();
    }),
    vscode.window.onDidChangeActiveTextEditor(updateStatus),
    vscode.window.onDidChangeVisibleTextEditors(editors => { if (syncFollow(editors)) repaint(); else editors.forEach(paint); }),
    vscode.workspace.onDidOpenTextDocument(updateDiagnostics),
    vscode.workspace.onDidChangeTextDocument(e => {
      if (!isOurs(e.document)) return;
      updateDiagnostics(e.document);
      const uri = e.document.uri.toString();
      const max = analysisFor(e.document)?.maxStage;
      if (max !== undefined && store.set(uri, { stage: clampStage(store.get(uri), max) })) { repaint(); return; }
      vscode.window.visibleTextEditors.filter(ed => ed.document === e.document).forEach(paint);
    }),
    vscode.workspace.onDidCloseTextDocument(doc => {
      const key = doc.uri.toString();
      cache.delete(key);
      store.delete(key);
      diagnostics.delete(doc.uri);
    }),
    vscode.workspace.onDidChangeConfiguration(e => {
      if (!e.affectsConfiguration('metaocaml')) return;
      if (e.affectsConfiguration('metaocaml.csp.bindingStageStyle')) {
        markDeco.dispose();
        markDeco = createMarkDecoration();
      }
      repaint();
    }),
    { dispose: () => markDeco.dispose() },
    plainDeco, useDeco, laterDeco, spliceDeco, quoteDeco, tokensChanged, diagnostics, status,
  );

  parser = await createParser(path.join(dist, 'tree-sitter-metaocaml.wasm'), dist);
  vscode.workspace.textDocuments.forEach(updateDiagnostics);
  syncFollow(vscode.window.visibleTextEditors);
  repaint();
}

export function deactivate(): void {}
