import "./SqlEditor.unlayered.css";
import "./SqlEditor.css";
import { autocompletion, completionKeymap } from "@codemirror/autocomplete";
import { MySQL, PostgreSQL, SQLite, sql, type SQLNamespace } from "@codemirror/lang-sql";
import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { Prec } from "@codemirror/state";
import { EditorView, keymap, placeholder } from "@codemirror/view";
import { tags } from "@lezer/highlight";
import type { MutableRefObject } from "react";
import type { DbEngine } from "@shared/database/types";
import { placesOf, useCommandKeys } from "@/foundation/ui/commands";
import { baseExtensions } from "@/foundation/ui/kit/codemirror/baseExtensions";
import { entryBinding } from "@/foundation/ui/kit/codemirror/entryBinding";
import { useCodeMirror } from "@/foundation/ui/code/useCodeMirror";
import { useLatest } from "@/foundation/ui/hooks/useLatest";
import { databaseKeys } from "@/features/database/ui/keys";
import { runTargetMark } from "./sqlRunMark";

/** SQL の色分け（アプリの色の変数で、ダークでもライトでも読める色に） */
const sqlHighlight = HighlightStyle.define([
  { tag: tags.keyword, color: "var(--accent-fg)" },
  { tag: [tags.string, tags.special(tags.string)], color: "var(--ok)" },
  { tag: [tags.number, tags.bool, tags.null], color: "var(--warn)" },
  { tag: [tags.comment, tags.lineComment, tags.blockComment], color: "var(--muted)", fontStyle: "italic" },
  { tag: [tags.typeName, tags.standard(tags.name)], color: "var(--info)" },
  { tag: tags.operator, color: "var(--fg-muted, var(--muted))" },
]);

const DIALECTS = { sqlite: SQLite, postgres: PostgreSQL, mysql: MySQL } as const;

/** 外から編集の部品を動かす API（流す文を決めるため、文と選んだ範囲・カーソルを読む） */
export interface SqlEditorHandle {
  text: () => string;
  /** 選んでいる範囲（なければ null）とカーソルの位置 */
  selection: () => { from: number; to: number; empty: boolean };
  focus: () => void;
  /** 文の終わりに空行を挟んで足し、そこを選ぶ（流すキーでそのまま流せる。履歴から入れる）。⌘Z で戻せる */
  append: (text: string) => void;
}

/**
 * SQL のタブの入力欄（CodeMirror ＋ テーブル名・列名の補完）。流すキー（databaseKeys.run。既定 ⌘Enter）で onRun、すべて流すキー（databaseKeys.runAll。既定 ⇧⌘Enter）で onRunAll
 * （どちらも入力欄にピントがあるとき）。⌘F で検索の欄。
 * schema は補完に使うテーブル → 列の名前（届いたら差し替える）。initialValue は作ったときだけ読む
 */
export function SqlEditor({
  engine,
  initialValue,
  schema,
  onChange,
  onRun,
  onRunAll,
  handleRef,
}: {
  engine: DbEngine;
  initialValue: string;
  schema: SQLNamespace | undefined;
  onChange: (text: string) => void;
  onRun: () => void;
  onRunAll: () => void;
  handleRef: MutableRefObject<SqlEditorHandle | null>;
}) {
  // 押したときの処理は最新のものを呼ぶ（作り直さない）
  const handlers = useLatest({ onRun, onRunAll });
  const language = sql({ dialect: DIALECTS[engine], schema, upperCaseKeywords: false });
  // 薄い文に添える流すキー（いまのキー。なければその部分を省く）
  const runKey = useCommandKeys(databaseKeys.run);
  const runAllKey = useCommandKeys(databaseKeys.runAll);
  const hint = `SQL を書いて${runKey ? ` ${runKey} で` : ""}流します${runAllKey ? `（${runAllKey} ですべての文）` : ""}`;

  const { host } = useCodeMirror({
    initialValue,
    onChange,
    // 補完のテーブル・列が届いたら・薄い文のキーが変わったら差し替える
    dynamic: [language, placeholder(hint)],
    dynamicDeps: [engine, schema, hint],
    extensions: () => [
      // 補完の選び方のキーを、共通のキー（Enter の改行など）より先に
      keymap.of(completionKeymap),
      baseExtensions({ findPlaceholder: "この SQL を検索", places: placesOf(databaseKeys.run) }),
      syntaxHighlighting(sqlHighlight),
      // 流すキーで流れる文の行の左に緑の線
      runTargetMark(engine),
      autocompletion({ activateOnTyping: true }),
      // 押したときのいまのキーで判定する（キーの名前で登録しない）。共通のキー（⌘Enter の空行など）より先に
      Prec.highest(
        keymap.of([
          entryBinding(databaseKeys.run, () => (handlers.current.onRun(), true)),
          entryBinding(databaseKeys.runAll, () => (handlers.current.onRunAll(), true)),
        ]),
      ),
      EditorView.lineWrapping,
    ],
    onCreate: (editor) => {
      handleRef.current = {
        text: () => editor.state.doc.toString(),
        selection: () => {
          const r = editor.state.selection.main;
          return { from: r.from, to: r.to, empty: r.empty };
        },
        focus: () => editor.focus(),
        append: (text) => {
          const doc = editor.state.doc.toString();
          const sep = doc.trim() === "" ? "" : doc.endsWith("\n\n") ? "" : doc.endsWith("\n") ? "\n" : "\n\n";
          const from = doc.trim() === "" ? 0 : doc.length + sep.length;
          editor.dispatch({
            changes: doc.trim() === "" ? { from: 0, to: doc.length, insert: text } : { from: doc.length, insert: sep + text },
            selection: { anchor: from, head: from + text.length },
            scrollIntoView: true,
          });
          editor.focus();
        },
      };
      return () => {
        handleRef.current = null;
      };
    },
  });

  return <div ref={host} className="db-sql-editor" />;
}
