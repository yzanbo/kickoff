import { Pencil } from "lucide-react";
import { IconButton } from "@/foundation/ui/kit/IconButton";
import { MenuItem } from "@/foundation/ui/kit/PopupMenu";

/**
 * draw.io の図の「編集」（開いたノート・ファイルのタブの見出し。図を出していて書けるときだけ置く）。押すと編集画面、もう一度押すと見るだけの図に戻る。
 * 戻しても書きかけは文書に残る（見るだけの図にも書きかけを出し、⌘S で保存・離れるときに聞くのはほかの書きかけと同じ）
 */
export function DrawioEditToggle({ editing, onChange }: { editing: boolean; onChange: (editing: boolean) => void }) {
  return (
    <IconButton
      icon={Pencil}
      active={editing}
      aria-pressed={editing}
      label={editing ? "編集をやめる" : "図を編集"}
      title={editing ? "編集をやめて、見るだけの図に戻します（保存していない書きかけは残ります）" : "draw.io の編集画面で図を直します（直すと未保存になり、保存のボタン・キーで保存）"}
      onClick={() => onChange(!editing)}
    />
  );
}

/** 狭くて見出しに入らないときの「…」のメニューの「図を編集」（DrawioEditToggle と同じ操作。チェックの印で編集画面かを出す） */
export function DrawioEditMenuItem({ editing, onChange }: { editing: boolean; onChange: (editing: boolean) => void }) {
  return (
    <MenuItem checked={editing} onSelect={() => onChange(!editing)}>
      <Pencil size={14} aria-hidden /> 図を編集
    </MenuItem>
  );
}
