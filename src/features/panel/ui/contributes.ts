// panel が拡張点に出すもの（app/renderer/registry.ts が入れる）: ⌘W ピントのあるタブを閉じる（アプリのメニューの「ファイル」にも置く）・
// ⌘} / ⌘{ 次・前のタブ・⇧⌘T 閉じたタブを開き直す・タブを別ウィンドウで開く・⌘\ ピントのあるペインを右に分ける・その場所だけで効くキー（欄を閉じる）
import { commands, keyItems } from "@/foundation/ui/commands";
import { appMenuItems } from "@/foundation/ui/shell/appMenu";
import { panelKeys } from "./keys";
import { focusedPanelKey } from "./panelHost";
import { splitShownTab } from "./state/actions";
import { closeFocusedTabOrWindow } from "./state/closeTabs";
import { reopenClosedTab } from "./state/closedTabs";
import { popOutFocusedTab } from "./tabs/popOutTab";
import { showNeighborTab } from "./tabs/neighborTab";

export const contributes = [
  commands.item({
    id: "panel.closeTab",
    title: "タブを閉じる",
    // × と同じに閉じる（書きかけ・チャットの閉じ方を聞く）。ピントがタブの外・ダイアログやメニューが開いているときは何もしない。
    // 本体のウィンドウは閉じない（タブのない別ウィンドウは ✕ と同じに閉じる。ウィンドウを閉じるのはアプリのメニューの ⇧⌘W）
    keys: "mod+w",
    windows: "both",
    run: () => closeFocusedTabOrWindow(),
  }),
  // ブラウザのページ・図などにピントがあっても、ページより先に受ける（ページに取られるとタブを閉じられなくなるため）
  appMenuItems.item({ id: "panel.closeTab", place: "file", order: 10, first: true }),
  // ⇧⌘] / ⇧⌘[ は出る文字（} / {）で書く。キーの位置（code:BracketRight）では、JIS 配列で ] でなく [ のキーになるため
  commands.item({ id: "panel.nextTab", title: "次のタブ", keys: "mod+}", windows: "both", run: () => showNeighborTab(1) }),
  commands.item({ id: "panel.previousTab", title: "前のタブ", keys: "mod+{", windows: "both", run: () => showNeighborTab(-1) }),
  // ピントのある欄で、×・⌘W・タブのメニューで閉じたタブを、閉じた順の逆に元の位置へ（このウィンドウの中だけ覚える）
  commands.item({ id: "panel.reopenClosedTab", title: "閉じたタブを開き直す", keys: "shift+mod+t", windows: "both", run: () => reopenClosedTab() }),
  // ピントのある欄で見ているタブを、タブの右クリックの「別ウィンドウで開く」と同じに開く（既定のキーはない）
  commands.item({ id: "panel.popOutTab", title: "タブを別ウィンドウで開く", windows: "both", run: () => popOutFocusedTab() }),
  commands.item({
    id: "panel.splitRight",
    title: "ピントのあるペインを右に分ける",
    // ピントのあるいちばん内側の欄だけ（下のパネルはそちらにピントがあるときだけ）。キーの位置で見る
    keys: "mod+code:Backslash",
    windows: "both",
    evenIfHandled: true,
    run: () => {
      const key = focusedPanelKey();
      if (key === undefined) return false;
      splitShownTab(key, "row");
    },
  }),
  ...keyItems(panelKeys),
];
