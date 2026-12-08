// terminal が拡張点に出すもの（app/renderer/registry.ts が入れる）: ターミナルのタブの種類（と AI に返す説明）とフッターの欄・⌃` / ⌘J・⌃⇧`・キーの宣言
import { settingsSections } from "@/features/settings/ui";
import { panelSurfaces, panelTabs } from "@/features/panel/ui";
import { terminalTabKind } from "./terminalTabKind";
import { bottomSurface } from "./bottom/bottomSurface";
import { popoutKinds } from "@/foundation/ui/navigation/popout";
import { terminalPopout } from "./popoutKinds";
import { commands, keyItems } from "@/foundation/ui/commands";
import { bottomNewTerminals, bottomToggles } from "./bottom/useBottomPanel";
import { terminalSection } from "./settings/appSettings";
import { describeTab, userViewTabs } from "@/features/userView/ui";
import { appHosts } from "@/foundation/ui/shell/points";
import { stoppedTabsHost } from "./stoppedTabs";
import { terminalKeys } from "./keys";

export const contributes = [
  panelTabs.item(terminalTabKind),
  userViewTabs.item(describeTab("terminal", (t) => ({ kind: "terminal", label: t.title ?? t.label, project_id: t.projectId }))),
  panelSurfaces.item(bottomSurface),
  popoutKinds.item(terminalPopout),
  // ワークツリーを消して止めたシェルのタブを閉じる（どのウィンドウでも）
  appHosts.item(stoppedTabsHost),
  // ⌃` はキーの位置で見る。ターミナルの中でも効くよう capture フェーズで受ける
  commands.item({
    id: "terminal.toggleBottom",
    title: "ターミナルの開閉",
    keys: ["ctrl+code:Backquote", "mod+j"],
    capture: true,
    run: () => bottomToggles.run(),
  }),
  // ⌃⇧`（VS Code と同じ）。⇧ で「~」が出るので、⌃` と同じくキーの位置で書く
  commands.item({
    id: "terminal.new",
    title: "新しいターミナル",
    keys: "ctrl+shift+code:Backquote",
    capture: true,
    // 別ウィンドウで押したら、本体のウィンドウを前に出して、下のパネルに開く
    fromPopout: "main",
    run: () => bottomNewTerminals.run(),
  }),
  ...keyItems(terminalKeys),
  // アプリの設定の節・欄
  settingsSections.item(terminalSection),
];
