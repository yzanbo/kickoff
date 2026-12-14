// ショートカットの一覧のまとまり 1 つの枠（見出しと行の並び）: キーの登録の一覧・ほかのアプリの上でも効くキー・エディタの専用のキーで同じ形にする
import type { ReactNode } from "react";

export function ShortcutGroup({
  label,
  title,
  editor = false,
  rows,
  children,
}: {
  /** 読み上げの名前（見出しの文と同じ） */
  label: string;
  /** 見出しの中身（省けば label。探した文字の印・開閉のボタンを入れるとき） */
  title?: ReactNode;
  /** エディタの専用のキーのまとまり（畳める・見るだけ） */
  editor?: boolean;
  /** 行（li）の並び。undefined なら行の並びを置かない（畳んでいる・説明だけのまとまり） */
  rows?: ReactNode;
  /** 行の並びの下に置くもの */
  children?: ReactNode;
}) {
  return (
    <section className={editor ? "shortcut-group shortcut-editor-group" : "shortcut-group"} aria-label={label}>
      <h3 className="shortcut-group-title">{title ?? label}</h3>
      {rows !== undefined && <ul className="shortcut-rows">{rows}</ul>}
      {children}
    </section>
  );
}
