import { createCell, useCell } from "@/foundation/ui/store";
import { MenuItem, PopupMenu } from "@/foundation/ui/kit/PopupMenu";
import { MenuSeparator } from "@/foundation/ui/kit/menuParts";
import { copyClipboardText } from "@/foundation/ui/kit/ClipboardItems";
import { webLinkOf } from "@shared/foundation/linkTarget";
import { linkContext, openLink, type LinkRequest } from "./linkOpen";
import { destinationChoices, menuItemLabel, usualDestination, type BrowserEnv, type LinkDestination } from "./linkDestination";

/** 右クリックのメニューから開く頼み（開き先はメニューで選ぶ。⌘ は使わない） */
type LinkMenuRequest = Omit<LinkRequest, "pick" | "invert">;

/** 開いているリンクのメニュー（置く場所・頼み・読み直した URL・開いたときの開き先の様子） */
interface OpenLinkMenu {
  at: { x: number; y: number };
  req: LinkMenuRequest;
  url: string;
  env: BrowserEnv;
  usual: LinkDestination;
}

const openMenu = createCell<OpenLinkMenu | null>(null);

/**
 * リンクの右クリックのメニューを at に開く（http・https でなければ開かない）。まわりのメニュー（返答のメニューなど）は呼ぶ側が止める
 * （右クリックの知らせの stopPropagation。useLinkOpener の menu）
 */
export async function showLinkMenu(at: { x: number; y: number }, req: LinkMenuRequest): Promise<void> {
  const url = webLinkOf(req.url);
  if (url === null) return;
  const { settings, env } = await linkContext(req.projectId);
  openMenu.set({ at, req, url, env, usual: usualDestination(settings, false, env) });
}

/**
 * リンクの右クリックのメニュー（ウィンドウに 1 つ。AppShell が置く）: Kickoff のブラウザで開く → 区切り → 既定のブラウザ（名前）・入っているブラウザで開く →
 * 区切り → リンクをコピー。いつもの開き先に「いつもの」と添える。開く項目は左クリックと同じ確認を通し、その開き先を選んだ状態で出す（覚えない）。
 * コピーは読み直した URL を確かめずに入れる
 */
export function LinkMenuHost() {
  const menu = useCell(openMenu);
  if (!menu) return null;
  return (
    <PopupMenu at={menu.at} label="リンク" onClose={() => openMenu.set(null)}>
      {destinationChoices(menu.env).map((c) => [
        c.separator && <MenuSeparator key={`${c.value}-line`} />,
        <MenuItem key={c.value} onSelect={() => void openLink({ ...menu.req, pick: c.value })}>
          {menuItemLabel(c.value, menu.env.defaultName)}
          {c.value === menu.usual && <span className="menu-key">いつもの</span>}
        </MenuItem>,
      ])}
      <MenuSeparator />
      <MenuItem onSelect={() => void copyClipboardText(menu.url)}>リンクをコピー</MenuItem>
    </PopupMenu>
  );
}
