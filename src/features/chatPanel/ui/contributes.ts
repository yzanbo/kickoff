// chatPanel が拡張点に出すもの（app/renderer/registry.ts が入れる）: チャットのタブの種類 5 つ、欄 3 つ（チャットのパネル・右の欄・別ウィンドウ）、新しいチャットとチャットの別ウィンドウの行き先と、「AI に渡す」の「新しいチャットで始める」、プロジェクトの画面のチャット、⌘N、その場所だけで効くキー（右の欄の検索）、右の欄の開閉
import { settingsItems } from "@/features/settings/ui";
import { openTargets } from "@/foundation/ui/navigation/open";
import { handOffTargets } from "@/features/attachments/ui";
import { panelSurfaces, panelTabs } from "@/features/panel/ui";
import { CHAT_SURFACES } from "./chatSurfaces";
import { CHAT_TAB_KINDS } from "./chatTabKinds";
import { newChatHandOff } from "./handOffTarget";
import { chatWindowTarget, newChatTarget } from "./openTargets";
import { newProjectAfters, projectViews } from "@/features/projects/ui";
import { moveDraftAfterNewProject } from "./drafts/panelDrafts";
import { chatsView } from "./board/chatsView";
import { popoutKinds } from "@/foundation/ui/navigation/popout";
import { chatPopout, chatsPopout, subagentPopout } from "./popoutKinds";
import { commands, keyItems } from "@/foundation/ui/commands";
import { appHosts, openAppDialog } from "@/foundation/ui/shell/points";
import { chatPanelHosts } from "./appHosts";
import { chatPanelDisplayItems } from "./settings/appSettings";
import { chatPanelKeys } from "./keys";
import { shownChatHost, toggleSideCommand } from "./shownChat";
import { newChatInWindow } from "./popout/newChatInWindow";

export const contributes = [
  ...CHAT_TAB_KINDS.map((k) => panelTabs.item(k)),
  ...CHAT_SURFACES.map((s) => panelSurfaces.item(s)),
  openTargets.item(newChatTarget),
  openTargets.item(chatWindowTarget),
  handOffTargets.item(newChatHandOff),
  projectViews.item(chatsView),
  newProjectAfters.item(moveDraftAfterNewProject),
  popoutKinds.item(subagentPopout),
  popoutKinds.item(chatPopout),
  popoutKinds.item(chatsPopout),
  // ⌘T はブラウザの「新しいタブ」と同じ手の動き。./appHosts.ts が、開いている（なければサイドバーで選んでいる）プロジェクトで始める（プロジェクトがなければ案内）。
  // 別ウィンドウでは、チャットの別ウィンドウならそのウィンドウの新しいタブ、ほかは本体のウィンドウを前に出して本体で
  commands.item({
    id: "chat.new",
    title: "新しいチャット",
    keys: ["mod+n", "mod+t"],
    windows: "both",
    fromPopout: "main",
    run: (ctx) => (ctx.window === "popout" ? newChatInWindow.run() : openAppDialog("newChat")),
  }),
  ...keyItems(chatPanelKeys),
  // 右の欄の開閉と、chat のチャットに効く操作（子チャットを作成・名前を変更・アーカイブ）の相手 = いま見ているチャット（どれも既定のキーはない）
  toggleSideCommand,
  appHosts.item(shownChatHost),
  // 設定の「表示」の欄
  ...chatPanelDisplayItems.map((i) => settingsItems.item(i)),
  // アプリの根に置く物（新しいチャットの頼み・⌘⇧A・下書きの片付け・別ウィンドウからのパネルの操作）
  ...chatPanelHosts.map((h) => appHosts.item(h)),
];
