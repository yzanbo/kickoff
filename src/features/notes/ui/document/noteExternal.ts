// 編集の部品への外からの書き換え（後からの書き込み・ほかで変わったファイルの読み直し。⌘Z の履歴に入れず、見るだけの部品にも通す）と、再生している発言の行の印
import { Annotation, StateEffect, StateField, Transaction, type Extension } from "@codemirror/state";
import { Decoration, EditorView, type DecorationSet, type ViewUpdate } from "@codemirror/view";
import { inPlaceChanges } from "./inPlaceChanges";

/** 外からの書き換えの印（見るだけの部品の書き換えの止めを通す） */
export const externalEdit = Annotation.define<boolean>();

/**
 * 中身を next に置き換える（前と後ろの同じ所を残し、間だけを変える。カーソル・選んだ範囲・利用者の ⌘Z の履歴は、変えた所の外ならそのまま）。
 * ⌘Z の履歴に入れない（利用者の ⌘Z で後からの書き込みを消さない）
 */
export function replaceQuietly(view: EditorView, next: string): void {
  const now = view.state.doc.toString();
  if (now === next) return;
  let head = 0;
  const max = Math.min(now.length, next.length);
  while (head < max && now.charCodeAt(head) === next.charCodeAt(head)) head++;
  let tail = 0;
  while (tail < max - head && now.charCodeAt(now.length - 1 - tail) === next.charCodeAt(next.length - 1 - tail)) tail++;
  view.dispatch({
    changes: { from: head, to: now.length - tail, insert: next.slice(head, next.length - tail) },
    annotations: [Transaction.addToHistory.of(false), externalEdit.of(true)],
  });
}

/** ファイルを読み直した中身への差し替えの印（文書はもうその中身を持っているので、書いたことにしない） */
const reloaded = Annotation.define<boolean>();

/** ファイルを読み直した差し替えだけの変化か */
export const isReload = (u: ViewUpdate) => u.transactions.every((tr) => !tr.docChanged || tr.annotation(reloaded) === true);

/**
 * ほかで変わったファイルの中身 next にする。読んでいた位置・カーソル・選んだ範囲を、変わった所の外なら保つ（書き換え方は inPlaceChanges）。⌘Z の履歴には入れない。
 * 末尾まで送っていると CodeMirror は末尾に付いていくので、いまの位置をはっきり渡す（録音の後からの書き込みは付いていってよいので、replaceQuietly のまま）
 */
export function replaceInPlace(view: EditorView, next: string): void {
  const { state } = view;
  const now = state.doc.toString();
  // 部品の中の改行はいつも LF（CRLF のファイルを、全部の行が違うと数えない）
  const text = state.toText(next).toString();
  if (now === text) return;
  const changes = state.changes(inPlaceChanges(now, text));
  // 隠れている間（HTML のページ・CSV の表を見ている間）は位置を測れない
  const place = view.scrollDOM.clientHeight > 0 ? view.scrollSnapshot().map(changes) : undefined;
  view.dispatch({
    changes,
    // 表のセルを開いていたら、動いたあとの位置のセルを選び直す（行が足されても、別の行のセルに書かない）
    selection: state.selection.map(changes),
    effects: place ?? [],
    annotations: [Transaction.addToHistory.of(false), externalEdit.of(true), reloaded.of(true)],
  });
}

/** 再生している発言の行（1 から。null は印を外す） */
const setPlayingLine = StateEffect.define<number | null>();
const playingMark = Decoration.line({ class: "note-playing-line" });

const playingLineField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(marks, tr) {
    let next = marks.map(tr.changes);
    for (const e of tr.effects) {
      if (!e.is(setPlayingLine)) continue;
      const line = e.value;
      next = line === null || line > tr.state.doc.lines ? Decoration.none : Decoration.set([playingMark.range(tr.state.doc.line(line).from)]);
    }
    return next;
  },
  provide: (field) => EditorView.decorations.from(field),
});

/** 再生している行の印（Markdown 表示・そのまま表示のどちらでも出す） */
export const playingLine: Extension = playingLineField;

/** 再生している行に印を付ける。follow なら、その行が見えるように送る（本文にピントがある＝書いている間は送らない） */
export function markPlayingLine(view: EditorView, line: number | null, follow: boolean): void {
  const effects: StateEffect<unknown>[] = [setPlayingLine.of(line)];
  if (line !== null && follow && !view.hasFocus && line <= view.state.doc.lines) effects.push(EditorView.scrollIntoView(view.state.doc.line(line).from, { y: "center" }));
  view.dispatch({ effects });
}
