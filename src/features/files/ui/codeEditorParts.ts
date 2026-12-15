// 編集の部品（CodeEditor）の補助: 作ったエディタへの付け足し（attach…）と、Git との違いの色の線の飾り・選んでいる所の読み方
import * as monaco from "./monacoEditor";
import { placesOf, registerKeyPlaces, subscribeKeyOverrides, type KeyEntry, type KeyOverrides } from "@/foundation/ui/commands";
import { registerCodeEdit, registerCodeSelection, type CodeSelection } from "@/foundation/ui/code/codeSelection";
import { quickDiff, type QuickDiffHunk } from "@/foundation/ui/diff/quickDiff";
import { documentKeys } from "@/foundation/ui/kit/keys";
import type { BlameLines } from "./filesGit";
import { filesKeys } from "./keys";
import { monacoKeybindings } from "./monacoKeys";
import { syncMonacoFindOptions } from "./monacoFindOptions";

/** 打つのが止まってから、Git との違いの色の線を付け直すまでの時間 */
const QUICK_DIFF_DELAY_MS = 200;

/** 付け足しが読むもの（いまの値は関数で読む。部品を作り直さずに変わる） */
export interface AttachContext {
  /** 部品の入れ物 */
  host: HTMLDivElement;
  /** 差分の編集か（差分そのものが出ているので、Git との違いの色の線は付けない） */
  diffing: boolean;
  /** 保存した中身（ここから変えたら未保存。行の変更の記録は、これと同じ間だけ出す） */
  saved(): string;
  /** Git との違いの色の線の元の中身（null なら出さない） */
  quickBase(): string | null;
  /** 行ごとの変更の記録（null なら出さない） */
  blame(): BlameLines | null;
  /** 保存のキー（documentKeys.save。既定 ⌘S） */
  save(content: string): void;
  /** 折り返しを切り替えるキー（filesKeys.toggleWrap。既定 ⌥Z） */
  toggleWrap(): void;
  /** 検索の欄に渡すエディタ（外したら null） */
  showFind(editor: monaco.editor.IStandaloneCodeEditor | null): void;
  /** 読むだけか（管理者の設定など。書き換え方を登録せず、保存キーも流さない） */
  readOnly: boolean;
  /** AI に渡す引用用の文を差し替える関数（秘密を伏せたい画面だけ渡す。コピーは元の文のまま） */
  transformQuoteCode?: (code: string, fromLine: number, toLine: number) => string;
  /** 付け直す関数を入れる（テーマ・元の中身・記録が変わったとき。外したら null） */
  setRefresh(kind: "quickDiff" | "blame", refresh: (() => void) | null): void;
}

/** 外せるもの（Monaco の IDisposable と同じ形） */
interface Disposable {
  dispose(): void;
}

/** 作ったエディタへの付け足し 1 つ（返したものを片付けで dispose する） */
export type EditorAttachment = (editor: monaco.editor.IStandaloneCodeEditor, model: monaco.editor.ITextModel, ctx: AttachContext) => Disposable;

const disposable = (dispose: () => void): Disposable => ({ dispose });

/** その項目のいまのキーを、Monaco のキーにする（monacoKeybindings に Monaco の KeyMod・KeyCode を渡す。直せないキーは省く。描く中では useKeyOverrides の値を渡す） */
export const editorKeybindings = (entry: KeyEntry, overrides?: KeyOverrides): number[] => monacoKeybindings(entry, { KeyMod: monaco.KeyMod, KeyCode: monaco.KeyCode }, overrides);

/** Git との違いの色の線（打つのが止まったら付け直す） */
export const attachQuickDiff: EditorAttachment = (editor, model, ctx) => {
  const decorations = editor.createDecorationsCollection();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const paint = () => {
    const base = ctx.quickBase();
    decorations.set(base === null || ctx.diffing ? [] : quickDiffDecorations(quickDiff(base, model.getValue())));
  };
  ctx.setRefresh("quickDiff", paint);
  paint();
  const sub = model.onDidChangeContent(() => {
    clearTimeout(timer);
    timer = setTimeout(paint, QUICK_DIFF_DELAY_MS);
  });
  return disposable(() => {
    clearTimeout(timer);
    sub.dispose();
    ctx.setRefresh("quickDiff", null);
  });
};

/** いまの行の変更の記録（行の終わりのあとに薄い字で足す。カーソルはそこに止まらない。未保存の間は出さない） */
export const attachBlame: EditorAttachment = (editor, model, ctx) => {
  const decorations = editor.createDecorationsCollection();
  const paint = () => {
    const position = editor.getPosition();
    const commit = position && model.getValue() === ctx.saved() ? (ctx.blame()?.at(position.lineNumber, model.getLineCount()) ?? null) : null;
    if (!position || !commit) return decorations.clear();
    const column = model.getLineMaxColumn(position.lineNumber);
    decorations.set([
      {
        range: { startLineNumber: position.lineNumber, startColumn: column, endLineNumber: position.lineNumber, endColumn: column },
        options: {
          // 幅のない範囲の差し込みの文字は、showIfCollapsed がないと描かれない
          showIfCollapsed: true,
          after: { content: `\u2003${commit.label}`, inlineClassName: "blame-inline", cursorStops: monaco.editor.InjectedTextCursorStops.None },
          hoverMessage: { value: commit.hover },
        },
      },
    ]);
  };
  ctx.setRefresh("blame", paint);
  paint();
  const cursorSub = editor.onDidChangeCursorPosition(paint);
  const contentSub = model.onDidChangeContent(paint);
  return disposable(() => {
    cursorSub.dispose();
    contentSub.dispose();
    ctx.setRefresh("blame", null);
  });
};

/** エディタごとの保存と折り返しの切り替え */
interface EditorKeyActions {
  save(): void;
  toggleWrap(): void;
}
/** 入れ物（.code-editor）ごとの EditorKeyActions（キーを受けた登録が、ピントのあるエディタへ渡すため） */
const keyActions = new WeakMap<Element, EditorKeyActions>();
/** キーの登録の id をエディタごとに分ける数 */
let keyCommandCount = 0;

/**
 * 保存（documentKeys.save）と折り返しの切り替え（filesKeys.toggleWrap。VS Code と同じキー）を、その項目のいまのキーで Monaco に登録する。
 * Monaco のキーの登録は全部のエディタで 1 か所に入り、どのエディタで押しても最後に登録したものが受けるので、受けたらピントのあるエディタへ渡す。
 * editor.addCommand の登録はエディタを閉じても外れない（閉じたエディタが受け続ける）ので、外せる登録にしてエディタと一緒に外す。
 * Monaco は登録したときのキーで受けるので、利用者がキーを変えたらキーの登録だけを付け直す
 */
export const attachSaveKeys: EditorAttachment = (editor, _model, ctx) => {
  const own: EditorKeyActions = { save: () => { if (!ctx.readOnly) ctx.save(editor.getValue()); }, toggleWrap: () => ctx.toggleWrap() };
  keyActions.set(ctx.host, own);
  // ピントのあるエディタ（検索の欄・差分の左も入れ物の中。見つからなければこのエディタ）
  const focused = () => keyActions.get(document.activeElement?.closest(".code-editor") ?? ctx.host) ?? own;
  const id = `kickoff.editorKeys${++keyCommandCount}`;
  const registrations = [
    monaco.editor.addCommand({ id: `${id}.save`, run: () => focused().save() }),
    monaco.editor.addCommand({ id: `${id}.toggleWrap`, run: () => focused().toggleWrap() }),
  ];
  const bindKeys = () =>
    monaco.editor.addKeybindingRules([
      ...editorKeybindings(documentKeys.save).map((keybinding) => ({ keybinding, command: `${id}.save` })),
      ...editorKeybindings(filesKeys.toggleWrap).map((keybinding) => ({ keybinding, command: `${id}.toggleWrap` })),
    ]);
  let keys = bindKeys();
  const unsubscribe = subscribeKeyOverrides(() => {
    keys.dispose();
    keys = bindKeys();
  });
  return disposable(() => {
    unsubscribe();
    keys.dispose();
    for (const registration of registrations) registration.dispose();
    if (keyActions.get(ctx.host) === own) keyActions.delete(ctx.host);
  });
};

/** Kickoff がファイルのエディタに足したキー（保存・検索・置換・折り返し）の場所。ほかの Monaco の既定のキーより、どこでも効くキーを先にする（commands の keyPlaces.ts） */
const EDITOR_KEY_PLACES = [...new Set([filesKeys.find, filesKeys.findReplace, filesKeys.toggleWrap].flatMap(placesOf))];

/** 入れ物を、エディタの中のキーの振り分けに登録する（差分の両側も入れ物の中） */
export const attachKeyPlaces: EditorAttachment = (_editor, _model, ctx) => disposable(registerKeyPlaces(ctx.host, EDITOR_KEY_PLACES));

/** 選んでいる所の読み方と書き換え方を入れ物に登録する（選んだ行をチャットに足す・右クリックの切り取りと貼り付け。codeSelection.ts） */
export const attachSelection: EditorAttachment = (editor, _model, ctx) => {
  const unread = registerCodeSelection(ctx.host, () => readSelection(editor, ctx.transformQuoteCode));
  const unedit = ctx.readOnly ? null : registerCodeEdit(ctx.host, (text) => replaceSelections(editor, text));
  return disposable(() => {
    unedit?.();
    unread();
  });
};

/** 選んでいる所（複数のカーソルならそれぞれ）を text に置き換え、元に戻すで 1 回に戻せるようにする。メニューを閉じたあとも打ち続けられるようピントを戻す */
function replaceSelections(editor: monaco.editor.IStandaloneCodeEditor, text: string) {
  const selections = editor.getSelections();
  if (!selections) return;
  editor.pushUndoStop();
  editor.executeEdits("contextMenu", selections.map((range) => ({ range, text, forceMoveMarkers: true })));
  editor.pushUndoStop();
  editor.focus();
}

/** 検索の欄（ほかの検索の欄と同じ部品 MonacoFindBar。「Aa」「ab」「.*」はほかの検索の欄と同じ値にそろえる） */
export const attachFind: EditorAttachment = (editor, _model, ctx) => {
  ctx.showFind(editor);
  const unsync = syncMonacoFindOptions(editor);
  return disposable(() => {
    ctx.showFind(null);
    unsync();
  });
};

/** 違いの種類ごとの色（右端の概要の印。行の横の色の線は CSS の .quick-diff-*） */
const QUICK_DIFF_COLORS: Record<QuickDiffHunk["kind"], string> = { added: "--ok", modified: "--info", deleted: "--ng" };

/** Git との違いの色の線（行番号の横の色の線と、右端の概要の印） */
export function quickDiffDecorations(hunks: QuickDiffHunk[]): monaco.editor.IModelDeltaDecoration[] {
  const style = getComputedStyle(document.documentElement);
  return hunks.map((h) => {
    // 消した所は、直前の行の下の端に印（先頭を消したときは 1 行目の上の端）
    const start = Math.max(h.start, 1);
    const end = Math.max(h.end, 1);
    const top = h.kind === "deleted" && h.start === 0 ? " top" : "";
    return {
      range: { startLineNumber: start, startColumn: 1, endLineNumber: end, endColumn: 1 },
      options: {
        isWholeLine: true,
        linesDecorationsClassName: `quick-diff quick-diff-${h.kind}${top}`,
        overviewRuler: { color: style.getPropertyValue(QUICK_DIFF_COLORS[h.kind]).trim(), position: monaco.editor.OverviewRulerLane.Left },
      },
    };
  });
}

/** 選んでいる所（行・文・画面の位置。選んでいなければ null） */
export function readSelection(
  editor: monaco.editor.ICodeEditor,
  transformQuoteCode?: (code: string, fromLine: number, toLine: number) => string,
): CodeSelection | null {
  const model = editor.getModel();
  const selection = editor.getSelection();
  const node = editor.getDomNode();
  if (!model || !selection || selection.isEmpty() || !node) return null;
  // 行の終わりから選び始めた・次の行の頭で選び終えたときは、その行を含めない（行ごと選んだときの形）
  const first = selection.startLineNumber;
  const from = selection.startColumn === model.getLineMaxColumn(first) && selection.endLineNumber > first ? first + 1 : first;
  const to = selection.endColumn === 1 && selection.endLineNumber > from ? selection.endLineNumber - 1 : selection.endLineNumber;
  const box = node.getBoundingClientRect();
  const start = editor.getScrolledVisiblePosition(selection.getStartPosition());
  const end = editor.getScrolledVisiblePosition(selection.getEndPosition());
  const left = Math.min(start?.left ?? 0, end?.left ?? 0);
  const code = model.getValueInRange({ startLineNumber: from, startColumn: 1, endLineNumber: to, endColumn: model.getLineMaxColumn(to) });
  return {
    from,
    to,
    text: model.getValueInRange(selection),
    code,
    ...(transformQuoteCode ? { aiCode: transformQuoteCode(code, from, to) } : {}),
    // 選び始めが上へ隠れていれば、部品の上の端に出す
    rect: { left: box.left + left, top: box.top + Math.max(0, Math.min(start?.top ?? 0, box.height)), width: Math.abs((end?.left ?? left) - (start?.left ?? left)) },
  };
}
