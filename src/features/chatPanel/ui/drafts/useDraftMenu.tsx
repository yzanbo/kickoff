import { useState, type MouseEvent, type ReactNode, type RefObject } from "react";
import { PopupMenu } from "@/foundation/ui/kit/PopupMenu";
import { useContextMenu } from "@/foundation/ui/kit/useContextMenu";
import { useRenameFocus } from "@/foundation/ui/kit/useRenameFocus";
import { DraftMenuItems, DraftSplitItems, DraftTitleInput } from "./DraftMenuItems";
import { openDraft, type PlacedDraft } from "./panelDrafts";

/**
 * 送る前の新しいチャット（下書き）の右クリックのメニューと、名前をその場で変える入力欄（サイドバーの行・ボードのカードで共通）。
 * 項目はパネルのタブと同じ DraftMenuItems で、チャットの行・カードの右クリック（ChatMenu）と同じ並びで「右に分けて開く」「下に分けて開く」も置く。
 * 名前を変えている間（nameInput がある間）は、呼ぶ側が押す・ドラッグを付けない（入力欄の文字を選べるように）
 */
export function useDraftMenu(draft: PlacedDraft): {
  /** 行・カードの onContextMenu に付ける */
  open: (e: MouseEvent) => void;
  /** 名前を変え始める（メニューの「名前を変更」と、行・カードのキー・ダブルクリック） */
  rename: () => void;
  /** 名前を変えている間の入力欄（ほかは null） */
  nameInput: ReactNode;
  /** 名前を変え終えたらピントを戻す、行・カードのボタンの ref */
  item: RefObject<HTMLButtonElement | null>;
  /** 開いているメニュー（閉じていれば null） */
  menu: ReactNode;
} {
  const { menu, open, close } = useContextMenu();
  const [renaming, setRenaming] = useState(false);
  const item = useRenameFocus<HTMLButtonElement>(renaming);
  const rename = () => setRenaming(true);
  return {
    open,
    rename,
    nameInput: renaming ? <DraftTitleInput draft={draft} onDone={() => setRenaming(false)} /> : null,
    item,
    menu: menu && (
      <PopupMenu at={menu.at} label="下書きの操作" onClose={close}>
        <DraftMenuItems draft={draft} onOpen={() => openDraft(draft)} onRename={rename} onClose={close} before={<DraftSplitItems draft={draft} />} />
      </PopupMenu>
    ),
  };
}
