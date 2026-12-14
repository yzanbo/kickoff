// 編集の部品への外からの書き換え（後からの書き込み。⌘Z の履歴に入れず、見るだけの部品にも通す）と、再生している発言の行の印
import { Annotation, StateEffect, StateField, Transaction, type Extension } from "@codemirror/state";
import { Decoration, EditorView, type DecorationSet } from "@codemirror/view";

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
