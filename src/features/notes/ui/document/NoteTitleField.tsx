import { noteExtensionOf } from "@shared/notes/kinds";
import { keyHints, matchKeyOf, useCommandKeys, withKey } from "@/foundation/ui/commands";
import { documentKeys, fieldKeys } from "@/foundation/ui/kit/keys";
import { notesKeys } from "@/features/notes/ui/keys";
import { parentOf } from "@/features/notes/ui/notePaths";
import type { useNoteEditMenu } from "./useNoteEditMenu";

const TITLE_MAX = 120; // 題名の欄に書ける長さ（文字）

/**
 * 開いたノートの見出しの題名の欄（すぐ後ろに拡張子を続け、ファイル名と同じに見せる。その後ろにフォルダ）。いつでも書き換えられる欄
 * （押せばそのままキャレットが入る。入力の画面に切り替えない）で、保存のキー（document.save。⌘S）と題名の欄で保存するキー（notes.titleSave。Enter）で
 * onSave（本文を保存してから名前を変える）、名前を変えている欄のやめるキー（field.cancel。Esc）で元の題名に戻す。
 * 右クリックは本文と同じメニュー（切り取り・貼り付けはこの欄に効く。何も選んでいなければ、コピーは題名の全体）。
 * readOnly は名前を変えられないファイル（隠しファイル。コアも「.」で始まる名前の操作を断る）で、選んでコピーだけできる
 */
export function NoteTitleField({
  path,
  title,
  savedTitle,
  onTitle,
  onSave,
  editMenu,
  readOnly = false,
}: {
  path: string;
  title: string;
  savedTitle: string;
  onTitle: (next: string) => void;
  onSave: () => void;
  editMenu: Pick<ReturnType<typeof useNoteEditMenu>, "openFor">;
  readOnly?: boolean;
}) {
  const extension = noteExtensionOf(path);
  const folder = parentOf(path);
  // 説明に添える保存のキー（なければ添えない）
  const saveKey = useCommandKeys(documentKeys.save);
  return (
    <div className="note-head-title">
      <input
        className="note-title"
        value={title}
        maxLength={TITLE_MAX}
        spellCheck={false}
        readOnly={readOnly}
        aria-label={readOnly ? "ファイルの名前（隠しファイルは名前を変えられません）" : withKey("ノートの名前", keyHints([[saveKey, "保存"]]))}
        title={readOnly || !saveKey ? path : `${path}（書き換えて ${saveKey} で名前を変える）`}
        onChange={(e) => onTitle(e.target.value)}
        onContextMenu={(e) => {
          e.preventDefault();
          const input = e.currentTarget;
          const start = input.selectionStart ?? input.value.length;
          const end = input.selectionEnd ?? start;
          const value = input.value;
          editMenu.openFor(
            { x: e.clientX, y: e.clientY },
            {
              text: value.slice(start, end),
              copyAll: value,
              insert: readOnly ? null : (text) => {
                onTitle((value.slice(0, start) + text.replace(/\s*\n\s*/g, " ") + value.slice(end)).slice(0, TITLE_MAX));
                input.focus();
              },
            },
          );
        }}
        onKeyDown={(e) => {
          if (readOnly) return;
          if (matchKeyOf(e, documentKeys.save) || matchKeyOf(e, notesKeys.titleSave)) {
            e.preventDefault();
            onSave();
          } else if (title !== savedTitle && matchKeyOf(e, fieldKeys.cancel)) {
            // 元の題名に戻す（右の欄を閉じるキーには渡さない。題名を変えていなければ渡す）
            e.preventDefault();
            e.stopPropagation();
            onTitle(savedTitle);
          }
        }}
      />
      {extension && <span className="note-title-ext">{extension}</span>}
      {folder && <span className="note-head-folder">{folder}</span>}
    </div>
  );
}
