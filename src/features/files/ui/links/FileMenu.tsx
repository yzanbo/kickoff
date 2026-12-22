import { AppWindow, SquareArrowOutUpRight, type LucideIcon } from "lucide-react";
import type { Placement } from "@/foundation/ui/lib/floating";
import { MenuItem, PopupMenu } from "@/foundation/ui/kit/PopupMenu";
import type { FileRef } from "./fileRefs";
import type { FileOpenItem } from "./linkPlace";
import { PathMenuItems } from "@/features/files/ui/PathMenuItems";

/** 開き方の項目の印 */
const PLACE_ICONS: Record<FileOpenItem["place"], LucideIcon> = { scope: AppWindow, toolPanel: SquareArrowOutUpRight, window: AppWindow };

/**
 * チャットの中のファイルの右クリックのメニュー（返答のチップ・ターンの変更カードの行・ツールの行・変更のファイルの見出しで共通）:
 * 開き方（items = fileOpenItems）/ 外のアプリとパスのコピー（土台の PathMenuItems。ファイルの木・検索の結果と同じ）。root は作業場所のフォルダ
 */
export function FileMenu({ at, file, root, items, onClose }: { at: Placement; file: FileRef; root: string; items: FileOpenItem[]; onClose: () => void }) {
  return (
    <PopupMenu at={at} label={file.path} onClose={onClose}>
      <div className="menu-label">{file.path}</div>
      {items.map(({ place, label, open }) => {
        const Icon = PLACE_ICONS[place];
        return (
          <MenuItem key={place} onSelect={() => open(file)}>
            <Icon size={14} /> {label}
          </MenuItem>
        );
      })}
      {items.length > 0 && <div className="menu-separator" role="separator" />}
      <PathMenuItems root={root} paths={[file.path]} line={file.line} />
    </PopupMenu>
  );
}
