// ショートカットの一覧のいちばん下に畳んで載せる、エディタの専用のキー（ファイルのエディタ・ノートと SQL の欄。変えられない）と、ターミナルの説明の行。
// 初めは畳み、見出しを押すと開く。探しているときは畳んだ中も探し、合った行のあるまとまりを開いて出す。読み込みは節を開いたときに裏で（useEditorKeyLists）
import "./EditorKeyGroups.css";
import { ChevronDown, ChevronRight } from "lucide-react";
import { useEffect, useState } from "react";
import type { Command, KeyEntry, KeyOverrides } from "@/foundation/ui/commands";
import { Highlight } from "@/foundation/ui/kit/Highlight";
import type { ShortcutSearchTarget, TextMarks } from "@shared/settings/shortcutQuery";
import { editorKeyLists } from "../points";
import { editorKeyRowsOf, type LoadedEditorKeys } from "./editorKeysModel";
import { KeyTags } from "./ShortcutTags";

/** 登録されたエディタのキーを、節を開いたときに裏で読み込む（読み込むまでは null。読めなかったエディタは rows が null） */
export function useEditorKeyLists(): readonly LoadedEditorKeys[] | null {
  const [loaded, setLoaded] = useState<readonly LoadedEditorKeys[] | null>(null);
  useEffect(() => {
    let alive = true;
    void Promise.all(
      editorKeyLists.items().map((list) =>
        list.load().then(
          (rows) => ({ list, rows }),
          () => ({ list, rows: null }),
        ),
      ),
    ).then((next) => {
      if (alive) setLoaded(next);
    });
    return () => {
      alive = false;
    };
  }, []);
  return loaded;
}

/**
 * when を持つどこでも効く操作が、エディタの中で走るか（エディタの入力の要素と同じ、文字を打つ欄で押したことにして when に聞く。
 * 選ぶのをやめる Esc のように、文字を打つ欄ではエディタに任せる操作がある）
 */
export function runsInEditor(command: Command): boolean {
  if (!command.when) return true;
  const event = new KeyboardEvent("keydown");
  Object.defineProperty(event, "target", { value: document.createElement("textarea") });
  return command.when({ window: "main", route: null, projectId: null, event });
}

/** 絞り込みで合ったキーのチップの番号 → 合った部分 */
const foundChipsOf = (keys: readonly TextMarks[]): ReadonlyMap<number, TextMarks> => new Map(keys.flatMap((marks, i) => (marks.length > 0 ? [[i, marks] as const] : [])));

export function EditorKeyGroups({
  loaded,
  entries,
  overrides,
  query,
  target,
}: {
  loaded: readonly LoadedEditorKeys[] | null;
  entries: readonly KeyEntry[];
  overrides: KeyOverrides;
  query: string;
  target: ShortcutSearchTarget;
}) {
  // 開いたまとまり（覚えない。開くたびに畳む）
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());
  const searching = query.trim() !== "";
  const lists = loaded ?? editorKeyLists.items().map((list) => ({ list, rows: [] }));
  const toggle = (id: string) => setOpened((prev) => (prev.has(id) ? new Set([...prev].filter((x) => x !== id)) : new Set([...prev, id])));

  return (
    <>
      {lists.map((item) => {
        const rows = editorKeyRowsOf(item, entries, overrides, query, target, runsInEditor);
        if (searching && rows.length === 0) return null;
        const open = searching || opened.has(item.list.id);
        const count = loaded === null ? "読み込み中…" : item.rows === null ? "読み込めませんでした" : String(searching ? rows.length : item.rows.length);
        return (
          <section key={item.list.id} className="shortcut-group shortcut-editor-group" aria-label={item.list.label}>
            <h3 className="shortcut-group-title">
              <button type="button" className="shortcut-editor-toggle" aria-expanded={open} disabled={searching} onClick={() => toggle(item.list.id)}>
                {open ? <ChevronDown size={13} aria-hidden /> : <ChevronRight size={13} aria-hidden />}
                {item.list.label}（{count}）
                <span className="muted small">エディタの専用のキー・変えられない</span>
              </button>
            </h3>
            {open && (
              <ul className="shortcut-rows">
                {rows.map(({ row, chips, note, found }) => (
                  <li key={row.id} className="shortcut-row">
                    <span className="shortcut-row-name">
                      <span className="shortcut-row-title">
                        <Highlight text={row.title} marks={found?.title ?? []} />
                      </span>
                    </span>
                    <span className="shortcut-row-keys">
                      <KeyTags chips={chips} found={found ? foundChipsOf(found.keys) : undefined} />
                    </span>
                    {note && <span className="shortcut-row-note">{note}</span>}
                  </li>
                ))}
              </ul>
            )}
          </section>
        );
      })}
      {!searching && (
        <section className="shortcut-group shortcut-editor-group" aria-label="ターミナル">
          <h3 className="shortcut-group-title">ターミナル</h3>
          <p className="muted small shortcut-terminal-note">
            ターミナルの中のキーは、中で動かすシェル・コマンドで変わるので載せていません。⌘ のないキーはシェルへ送り、⌘ のキーは Kickoff が先に受けます。
          </p>
        </section>
      )}
    </>
  );
}
