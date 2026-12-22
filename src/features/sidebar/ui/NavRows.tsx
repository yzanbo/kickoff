import { Search, type LucideIcon } from "lucide-react";
import { KeyHint, useCommandKeyProps, useCommandShortcut } from "@/foundation/ui/commands";
import { cx } from "@/foundation/ui/lib/cx";
import { CheckItem } from "@/foundation/ui/kit/menuParts";
import { PopupMenu } from "@/foundation/ui/kit/PopupMenu";
import { useContextMenu } from "@/foundation/ui/kit/useContextMenu";
import { href, useRoute, type AllViewId } from "@/foundation/ui/navigation/router";
import { ChatExpiryRow, useHasChatExpiry } from "@/features/chatExpiry/ui";
import { allViewCommandId, resolveAllView } from "@/features/projects/ui";
import { NewChatButton } from "./NewChatButton";
import { NAV_ROWS_SHOWN_LABEL, useNavRowsShown } from "./useNavRowsShown";

interface Props {
  newChatProject: number | undefined;
  onNewChat: () => void;
  onSearch: () => void;
  /** サイドバーが開いているか（閉じても部品は残る） */
  open: boolean;
}

/**
 * 左のサイドバーの上の行。どの行からも、右クリックで設定の「表示」と同じチェックを開ける。
 * 最後の行を隠したときも、開いているメニューの中で表示に戻せるようにする。
 * もうすぐ消えるチャットの行は、あるときだけ、いちばん下に出す（出入りでほかの行の場所を動かさない。チェックでは隠せない）
 */
export function NavRows({ newChatProject, onNewChat, onSearch, open }: Props) {
  const { newChatShown, allViewRows, searchShown, toggles } = useNavRowsShown();
  const hasExpiry = useHasChatExpiry();
  const menu = useContextMenu();
  const route = useRoute();
  // 知らない・このウィンドウで使えない画面の URL は全プロジェクトを出すので、出している画面の行を選んでいる地にする
  const current = route.name === "allView" ? resolveAllView(route.id)?.id : undefined;
  // 検索の行のキーは行の中のバッジで見せているので、読み上げにだけ添える
  const searchKeys = useCommandShortcut("palette.open")?.aria ?? undefined;
  return (
    <>
      {(newChatShown || allViewRows.length > 0 || searchShown || hasExpiry) && (
        <div className="nav-rows" onContextMenu={(e) => menu.open(e)}>
          {newChatShown && <NewChatButton projectId={newChatProject} onClick={onNewChat} />}
          {allViewRows.map(({ id, label, icon }) => <AllViewRow key={id} id={id} label={label} icon={icon} active={id === current} />)}
          {searchShown && (
            <button className="nav-row" aria-keyshortcuts={searchKeys} onClick={onSearch}>
              <Search size={15} /> 検索 <KeyHint command="palette.open" />
            </button>
          )}
          <ChatExpiryRow open={open} />
        </div>
      )}
      {/* 入れ物の外に置く（メニューは portal でも React のイベントは親へ伝わるので、メニューの中の右クリックで開き直さないように） */}
      {menu.menu && (
        <PopupMenu at={menu.menu.at} label={NAV_ROWS_SHOWN_LABEL} onClose={menu.close}>
          <div className="menu-label">{NAV_ROWS_SHOWN_LABEL}</div>
          {toggles.map((t) => (
            <CheckItem key={t.key} label={t.label} checked={t.shown} onSelect={() => t.setShown(!t.shown)} />
          ))}
        </PopupMenu>
      )}
    </>
  );
}

/** 「全」の行 1 つ（⌘K の「〜を開く」と同じ。その項目にキーを付けていれば、乗せたときの説明と読み上げに添える） */
function AllViewRow({ id, label, icon: Icon, active }: { id: AllViewId; label: string; icon: LucideIcon; active: boolean }) {
  const keyProps = useCommandKeyProps(allViewCommandId(id));
  return (
    <a className={cx("nav-row", active && "active")} href={href({ name: "allView", id })} {...keyProps}>
      <Icon size={15} /> {label}
    </a>
  );
}
