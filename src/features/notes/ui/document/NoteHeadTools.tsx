import { CodeXml, Eye, Save, Table, Workflow, type LucideIcon } from "lucide-react";
import type { NoteKind } from "@shared/notes/kinds";
import type { DocumentStatus } from "@/foundation/ui/document/documentState";
import { keyHints, useCommandKeys, withKey } from "@/foundation/ui/commands";
import { IconButton } from "@/foundation/ui/kit/IconButton";
import { documentKeys } from "@/foundation/ui/kit/keys";
import { Tag } from "@/foundation/ui/kit/Tag";
import { Segmented } from "@/foundation/ui/kit/Segmented";
import { cx } from "@/foundation/ui/lib/cx";

/** 表示を切り替えられる種類（ノートの Markdown・HTML と CSV・TSV・draw.io の図） */
export type NoteViewKind = NoteKind | "csv" | "drawio";

/** 整えて見せる側のアイコン（ふつうは目。CSV の表は表の印、draw.io の図は図の印） */
const PREVIEW_ICONS: Partial<Record<NoteViewKind, LucideIcon>> = { csv: Table, drawio: Workflow };

/** 表示の切り替えの説明（種類ごと。preview = 整えて見せる / edit = 中身をそのまま） */
const VIEW_LABELS: Record<NoteViewKind, { preview: string; edit: string }> = {
  markdown: {
    preview: "Markdown で表示（見出し・太字・リストなどを整えて見せる。カーソルのある行だけ記号を見せる）",
    edit: "そのまま表示（Markdown の記号もそのまま見せる）",
  },
  html: {
    preview: "ページで表示（HTML と CSS を描いた見た目。ここでは書けない）",
    edit: "ソースを表示（HTML と CSS をそのまま書く）",
  },
  csv: {
    preview: "表で表示（1 行目を見出しにした表。ここでは書けない）",
    edit: "元の文字を表示（区切りの文字のまま書く）",
  },
  drawio: {
    preview: "図で表示（見るだけ。見出しの「図を編集」で draw.io の編集画面にして直せる）",
    edit: "元の文字を表示（XML のまま書く）",
  },
};

/** 保存の様子の文（見出しの右。未保存のときは、描くときに保存のキーを添える） */
const SAVE_LABELS: Record<DocumentStatus, string> = {
  loading: "",
  saved: "保存済み",
  dirty: "未保存",
  saving: "保存中…",
  conflict: "ほかで変わりました",
  error: "保存できませんでした",
};

/** 見出しの保存の様子（題名だけ変えていても未保存）と、保存のボタン（読めるときだけ。shown = 読み終えた） */
export function NoteSaveState({ status, titleChanged, shown, savable, onSave }: { status: DocumentStatus; titleChanged: boolean; shown: boolean; savable: boolean; onSave: () => void }) {
  const unsaved = status === "dirty" || status === "conflict" || status === "error" || titleChanged;
  const shownStatus = titleChanged && status === "saved" ? "dirty" : status;
  // 未保存の文に添える保存のキー（なければ添えない。ボタンは command で説明と読み上げに添える）
  const saveKey = useCommandKeys(documentKeys.save);
  return (
    <>
      <span className={cx("note-save-state", unsaved && "warn")} role="status">
        {shown && (shownStatus === "dirty" ? withKey(SAVE_LABELS.dirty, keyHints([[saveKey, "保存"]])) : SAVE_LABELS[shownStatus])}
      </span>
      {savable && <IconButton icon={Save} label="保存" command={documentKeys.save} disabled={(status === "saved" && !titleChanged) || status === "saving"} onClick={onSave} />}
    </>
  );
}

/**
 * 表示の切り替えの 2 つの選択肢（見出しの切り替えと、狭いときの「…」のメニューで同じ）。label は説明まで含めた名前、
 * name は「（」の前の短い名前（メニューの項目の文）、整えて見せる側のアイコンは PREVIEW_ICONS、記号のままはソースの </>
 */
export function noteViewOptions(kind: NoteViewKind): { value: "preview" | "edit"; label: string; name: string; icon: LucideIcon }[] {
  const option = (value: "preview" | "edit", icon: LucideIcon) => ({ value, label: VIEW_LABELS[kind][value], name: VIEW_LABELS[kind][value].split("（")[0], icon });
  return [option("preview", PREVIEW_ICONS[kind] ?? Eye), option("edit", CodeXml)];
}

/** 見出しの表示の切り替え（アイコンだけ。名前と説明は乗せたときに出す） */
export function NoteViewToggle({ kind, value, onChange }: { kind: NoteViewKind; value: "preview" | "edit"; onChange: (next: "preview" | "edit") => void }) {
  return (
    <Segmented
      look="toggle"
      label="ノートの表示"
      value={value}
      onChange={onChange}
      options={noteViewOptions(kind).map(({ value, label, icon }) => ({ value, label, icon, iconOnly: true }))}
    />
  );
}

/** 見るだけのファイル（隠しファイル・保存すると消える部品のある Excel）の印（保存の様子の代わりに出す。tip はなぜ見るだけか） */
export function NoteReadOnlyTag({ tip = "隠しファイル（「.」で始まる名前）は、ここでは書き換えられません。直すときは既定のアプリで開いてください" }: { tip?: string }) {
  return (
    <Tag className="note-read-only small" data-tip={tip}>
      見るだけ
    </Tag>
  );
}
